import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { streamGlossGemini, streamSinglePassGemini } from "../src/lib/providers/gemini";
import { streamGlossOpenAI, streamSinglePassOpenAIResponses } from "../src/lib/providers/openai";
import { parseGlossWithCue } from "../src/lib/providers/prompts";

const cue = {
  kind: "reason",
  en: "Stored results save work on later requests.",
  zh: "复用之前的结果，减少重复计算。",
};
const detail = { en: "A cache stores results for reuse.", zh: "缓存存储结果以便复用。" };
const note = "EN: " + detail.en + "\nZH: " + detail.zh;
const request = {
  phrase: "cache",
  context: "Our cache cut response time.",
  lang: "AUTO",
  preferredLang: "ZH",
  level: "L1",
  domain: "tech",
  baseUrl: "/test",
  model: "test",
  apiKey: "",
} as const;

// Deliberately omit the final newline and split within JSON keys.
function stream(provider: string, chunks: string[], singlePass = false) {
  return new Response(chunks.map((delta) => {
    const event = provider === "gemini"
      ? { candidates: [{ content: { parts: [{ text: delta }] } }] }
      : singlePass
        ? { type: "response.output_text.delta", delta }
        : { choices: [{ delta: { content: delta } }] };
    return "data: " + JSON.stringify(event);
  }).join("\n\n"));
}

describe("Legacy cloud listener cues", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock.mockReset());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps plain notes on abstention, missing cues, invalid cues and text-only endpoints", () => {
    for (const value of [null, undefined, { ...cue, zh: "" }, { ...cue, kind: "speculation" }]) {
      const parsed = parseGlossWithCue(JSON.stringify({ ...detail, cue: value }), "AUTO");
      expect(parsed.text).toBe(note);
      expect(parsed.cue).toBeUndefined();
    }
    expect(parseGlossWithCue(note, "AUTO")).toEqual({ text: note });
    expect(parseGlossWithCue(detail.en, "EN")).toEqual({ text: detail.en });
    expect(() => parseGlossWithCue('EN: text\nCUE: invalid', "AUTO")).toThrow();
    expect(() => parseGlossWithCue('{"cue":null}', "AUTO")).toThrow();
  });

  for (const provider of ["openai", "gemini"] as const) {
    const gloss = provider === "openai" ? streamGlossOpenAI : streamGlossGemini;
    const singlePass = provider === "openai" ? streamSinglePassOpenAIResponses : streamSinglePassGemini;

    it(`returns a separate cue from one ${provider} request without emitting metadata`, async () => {
      const raw = JSON.stringify({ cue, ...detail });
      fetchMock.mockResolvedValueOnce(stream(provider, [raw.slice(0, 3), raw.slice(3)]));
      const onToken = vi.fn();
      const result = await gloss({ ...request, includeCue: true, onToken });
      expect(result).toMatchObject({ text: note, cue });
      expect(onToken.mock.calls).toEqual([[note, note]]);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
      if (provider === "openai") expect(body.response_format.type).toBe("json_object");
      else expect(body.generationConfig.responseMimeType).toBe("application/json");
    });

    it(`never streams a truncated ${provider} object as note text`, async () => {
      fetchMock.mockResolvedValueOnce(stream(provider, ['{"en":"Fast",', '"cue":{"kind":"']));
      const onToken = vi.fn();
      await expect(gloss({ ...request, includeCue: true, onToken })).rejects.toThrow(/incomplete/i);
      expect(onToken).not.toHaveBeenCalled();
    });

    it(`preserves ${provider} text streaming and private help overrides`, async () => {
      for (const includeCue of [false, true]) {
        fetchMock.mockResolvedValueOnce(stream(provider, ["EN: A", " note."]));
        const onToken = vi.fn();
        const promptOverride = includeCue ? { system: "Private help", user: "Explain" } : undefined;
        const response = await gloss({ ...request, includeCue, promptOverride, onToken });
        expect(response.text).toBe("EN: A note.");
        expect(response.cue).toBeUndefined();
        expect(onToken.mock.calls).toEqual([["EN: A", "EN: A"], [" note.", "EN: A note."]]);
      }
      const body = String(fetchMock.mock.calls[1][1]?.body);
      expect(body).toContain("Private help");
      expect(body).not.toMatch(/response_format|responseMimeType/);
    });

    it(`allows only one cue across the anchored notes of a ${provider} single pass`, async () => {
      const rows = ["absent", "cache", "prefill"].map((phrase) => JSON.stringify({ phrase, ...detail, cue }));
      fetchMock.mockResolvedValueOnce(stream(provider, rows, true));
      const result = await singlePass({ ...request, utterance: "cache and prefill" });
      expect(result.items.map((item) => item.span.phrase)).toEqual(["cache", "prefill"]);
      expect(result.items.map((item) => item.cue)).toEqual([cue, undefined]);
      expect(result.items.map((item) => item.formattedGloss)).toEqual([note, note]);
    });
  }
});
