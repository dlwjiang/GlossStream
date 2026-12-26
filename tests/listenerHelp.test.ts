import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildFiveParagraphTechDemo, LONG_TECH_DEMO_PARAGRAPHS } from "../src/lib/demoFixtures";
import { demoRecap } from "../src/lib/demoRecaps";
import { buildHelpContext, requestListenerHelp } from "../src/lib/listenerHelp";
import { estimateTokenCostUsd } from "../src/lib/pricing";
import type { GlosserProvider, Utterance } from "../src/types";

function speech(text: string, isPartial = false): Utterance {
  return { id: text, text, isPartial, domain: "tech", spans: [], createdAt: 0 };
}

describe("listener context", () => {
  it("keeps the latest complete thought across language switches and live revisions", () => {
    const first = speech("We can reuse work");
    const live = speech("所以省时间。Now version 3.5 may", true);
    expect(buildHelpContext([first, live])).toBe("We can reuse work\n所以省时间。");
    expect(buildHelpContext([first, speech("version 3.5 may", true)])).toBe(first.text);
    expect(buildHelpContext([speech("He said “that's faster.” So", true)])).toBe("He said “that's faster.”");
  });

  it("uses interim words when nothing is final and ignores empty input", () => {
    expect(buildHelpContext([speech("Just starting", true)])).toBe("Just starting");
    expect(buildHelpContext([speech("   ")])).toBe("");
    expect(buildHelpContext([])).toBe("");
  });

  it("limits the snapshot to recent speech and preserves the latest words", () => {
    const recent = ["one", "two", "three", "four"].map((text) => speech(text));
    expect(buildHelpContext([speech("old history"), ...recent])).toBe("one\ntwo\nthree\nfour");
    const long = buildHelpContext([speech("old " + "字".repeat(900) + "结论。")]);
    expect(long.length).toBeLessThanOrEqual(720);
    expect(long.endsWith("结论。")).toBe(true);
  });
});

type Request = Parameters<typeof requestListenerHelp>[0];

function options(provider: GlosserProvider = "mock"): Request {
  return {
    context: "The model reuses work. This speeds up each word.",
    lang: "AUTO",
    config: {
      asrProvider: "simulator",
      asrModel: "builtin-talks",
      triggerProvider: "mock",
      triggerModel: "heuristic-demo",
      glosserProvider: provider,
      glosserModel: provider === "gemini" ? "gemini-3.5-flash-lite" : "gpt-6-luna",
    },
    apiKeys: {
      openaiApiKey: "",
      geminiApiKey: "",
      openaiBaseUrl: "/test/openai",
      geminiBaseUrl: "/test/gemini",
    },
    signal: new AbortController().signal,
    onTelemetry: vi.fn(),
  };
}

function sse(...data: unknown[]): Response {
  return new Response(data.map((event) => "data: " + JSON.stringify(event) + "\n\n").join(""));
}

describe("private listener help", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const demo = buildFiveParagraphTechDemo(0);
  const entry = demo.glosses.find((item) => item.phrase === "prefill")!;

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock.mockReset());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("never contacts a provider for empty or offline requests, even when keys are present", async () => {
    const offline = options();
    offline.apiKeys.openaiApiKey = "unused-test-value";
    expect(await requestListenerHelp(offline)).toEqual({
      en: "", zh: "", excerpt: "This speeds up each word.",
    });
    expect(await requestListenerHelp({ ...offline, entry, lang: "ZH" })).toEqual({
      en: "", zh: entry.cue!.zh,
    });
    const cache = demo.glosses.find((item) => item.phrase === "KV cache")!;
    expect(await requestListenerHelp({ ...offline, entry: cache, lang: "EN" })).toEqual({
      en: expect.stringMatching(/work/i), zh: "",
    });
    await requestListenerHelp({ ...options("openai"), context: "" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(offline.onTelemetry).not.toHaveBeenCalled();
  });

  it("bases recaps on the last completed point without revealing the next one", async () => {
    const full = demo.utterances[0].text;
    const prefix = full.slice(0, full.indexOf("prefill"));
    const partial = await requestListenerHelp({ ...options(), context: prefix });
    expect(partial).toEqual({ en: "", zh: "", excerpt: prefix.trim() });
    const early = await requestListenerHelp({ ...options(), context: prefix + "prefill" });
    expect(early.en).toContain("prompt");
    expect(early.en).not.toMatch(/reus|draft/i);
    const first = await requestListenerHelp({ ...options(), context: full.slice(0, full.indexOf("。") + 1) });
    expect(first.en).toContain("reusing");
    expect(first.en).not.toContain("draft");
    const complete = await requestListenerHelp({ ...options(), context: full });
    expect(complete.en).toContain("draft");
    expect(demoRecap("Other scenario, prefill")).toBeUndefined();
  });

  it("offers short local recaps at every demo sentence boundary", () => {
    for (const { text } of LONG_TECH_DEMO_PARAGRAPHS) {
      for (const m of text.matchAll(/。/g)) {
        const recap = demoRecap(text.slice(0, m.index! + 1));
        expect(recap).toBeDefined();
        expect(recap!.en.split(/\s+/).length).toBeLessThanOrEqual(18);
        expect([...recap!.zh].length).toBeLessThanOrEqual(36);
      }
    }
  });

  it("keeps a selected phrase and closing punctuation together in offline excerpts", async () => {
    const phrase = "虚拟样本";
    const unknown = { ...entry, phrase, cue: undefined };
    const context = "先看数据。他说：“这是虚拟样本。”然后呢？";
    const answer = await requestListenerHelp({ ...options(), context, entry: unknown });
    expect(answer.excerpt).toBe("他说：“这是虚拟样本。”");
    const long = await requestListenerHelp({
      ...options(), context: "Fallback " + phrase + " interrupted".repeat(30), entry: unknown,
    });
    expect(long.excerpt).toContain(phrase);
    expect(long.excerpt!.length).toBeLessThanOrEqual(160);
  });

  it("quotes the speaker if the full note is already identical to the local simplification", async () => {
    const context = "We started with prefill. Then we moved on.";
    const same = { ...entry, gloss: "EN: " + entry.cue!.en + "\nZH: " + entry.cue!.zh };
    const result = await requestListenerHelp({ ...options(), context, entry: same });
    expect(result.excerpt).toBe("We started with prefill.");
  });

  it("buffers OpenAI deltas and sends the captured talk only as quoted data", async () => {
    fetchMock.mockResolvedValueOnce(sse(
      { choices: [{ delta: { content: "EN: Reusing work" } }] },
      { choices: [{ delta: { content: " saves time.\nZH: 复用能省时间。" } }] },
      { usage: { prompt_tokens: 57, completion_tokens: 19 } },
    ));
    const request = options("openai");
    expect(await requestListenerHelp(request)).toEqual({
      en: "Reusing work saves time.", zh: "复用能省时间。",
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/test/openai/chat/completions");
    expect(init?.signal).toBe(request.signal);
    const { messages } = JSON.parse(String(init?.body));
    expect(messages[0].content).toContain("speaker's latest point");
    expect(JSON.parse(messages[1].content)).toEqual({ transcript: request.context });
    expect(request.onTelemetry).toHaveBeenCalledTimes(1);
    expect(request.onTelemetry).toHaveBeenCalledWith(expect.objectContaining({
      kind: "gloss", provider: "openai", inputTokens: 57, outputTokens: 19,
      costUsd: estimateTokenCostUsd(request.config.glosserModel, 57, 19),
    }));
  });

  it("uses the selected phrase and language for Simpler without sending the entry's stored paragraph", async () => {
    fetchMock.mockResolvedValueOnce(sse({
      candidates: [{ content: { parts: [{ text: "ZH: 模型先读懂提问。" }] } }],
    }));
    const context = "In prefill, the model processes your question.";
    expect(await requestListenerHelp({ ...options("gemini"), context, lang: "ZH", entry })).toEqual({
      en: "", zh: "模型先读懂提问。",
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/test/gemini/models/");
    const { contents, systemInstruction } = JSON.parse(String(init?.body));
    expect(systemInstruction.parts[0].text).toContain("only Simplified Chinese");
    expect(JSON.parse(contents[0].parts[0].text)).toEqual({
      transcript: context, phrase: entry.phrase, previousExplanation: entry.gloss,
    });
  });

  it("falls back to actual words when a model abstains, answers in the wrong language or overruns", async () => {
    for (const content of ["SKIP", "ZH: 太慢了。", "EN: " + "perhaps ".repeat(19) + "not."]) {
      fetchMock.mockResolvedValueOnce(sse({ choices: [{ delta: { content } }] }));
      const answer = await requestListenerHelp({ ...options("openai"), lang: "EN" });
      expect(answer).toEqual({ en: "", zh: "", excerpt: "This speeds up each word." });
    }
  });

  it("honors cancellation before a request and after the transport returns", async () => {
    const controller = new AbortController();
    const request = { ...options("openai"), signal: controller.signal };
    fetchMock.mockImplementationOnce(async () => {
      controller.abort();
      return sse({ choices: [{ delta: { content: "EN: Stale request." } }] });
    });
    await expect(requestListenerHelp(request)).rejects.toMatchObject({ name: "AbortError" });
    await expect(requestListenerHelp(request)).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(request.onTelemetry).not.toHaveBeenCalled();
  });
});
