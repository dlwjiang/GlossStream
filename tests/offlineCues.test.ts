import { describe, expect, it, vi } from "vitest";
import {
  buildLongTechDemo,
  computeDemoChunkDelayMs,
  DemoTalkStreamer,
  LONG_TECH_DEMO_PARAGRAPHS,
  splitBilingualTextIntoChunks,
} from "../src/lib/demoFixtures";
import { offlineCue } from "../src/lib/offlineCues";
import {
  extractTermsMock,
  mergeOfflineSpans,
  offlineDefinition,
  offlineLabels,
  streamGlossMock,
} from "../src/lib/providers/mock";
import { parseBilingualGloss } from "../src/lib/providers/prompts";
import { SIMULATED_TALKS } from "../src/lib/providers/simulator";
import { sampleOptions } from "../src/lib/sampleOptions";
import { getMetaPromptPreset, META_PROMPT_PRESETS, type ListenerCue } from "../src/types";

function expectBriefCue(cue: ListenerCue) {
  expect(cue.en).toMatch(/[a-z]/i);
  expect(cue.en.split(/\s+/).length).toBeLessThanOrEqual(8);
  expect(cue.zh).toMatch(/\p{Script=Han}/u);
  expect([...cue.zh].length).toBeLessThanOrEqual(18);
}

describe("offline listener cues", () => {
  it("offers a complete bilingual explanation in every quick sample with or without local model hits", () => {
    for (const mode of META_PROMPT_PRESETS) {
      for (const { label, text } of sampleOptions("AUTO", mode.id).sentences) {
        for (const spans of [extractTermsMock(text).spans, mergeOfflineSpans(text, [])]) {
          expect(spans.length, label).toBeGreaterThan(0);
          for (const { start, end, phrase } of spans) {
            expect(text.slice(start, end)).toBe(phrase);
            expect(offlineLabels(phrase)?.canonicalEn, phrase).toMatch(/[a-z]/i);
            expect(offlineLabels(phrase)?.canonicalZh, phrase).toMatch(/\p{Script=Han}/u);
            expect(offlineDefinition(phrase)?.en, phrase).toMatch(/[a-z]/i);
            expect(offlineDefinition(phrase)?.zh, phrase).toMatch(/\p{Script=Han}/u);
            expect(offlineCue(phrase), phrase).toBeDefined();
            expectBriefCue(offlineCue(phrase)!);
          }
        }
      }
    }
  });

  it("shows complete idioms for the language sample and avoids generic words", () => {
    const text = getMetaPromptPreset("language-learning").sampleUtterance;
    expect(mergeOfflineSpans(text, []).map(span => span.phrase)).toEqual([
      "take this opportunity for granted", "cut corners", "画蛇添足", "start from scratch",
    ]);
    expect(offlineDefinition("画蛇添足")?.en).toContain("huà shé tiān zú");
    expect(mergeOfflineSpans("Take this opportunity to cut paper and start again.", [])).toEqual([]);
  });

  it("fills in complete phrases around model hits without overlap or changing model scores", () => {
    const text = "🎙️ Alpha then instrumental convergence, KV  cache 还有工具性趋同。";
    const model = (phrase: string) => ({
      phrase, start: text.indexOf(phrase), end: text.indexOf(phrase) + phrase.length,
      depth: 0.59, conf: 0.96,
    });
    const original = [model("Alpha"), model("convergence"), model("KV  cache")];
    const merged = mergeOfflineSpans(text, original);
    expect(merged.map(s => s.phrase)).toEqual([
      "Alpha", "instrumental convergence", "KV  cache", "工具性趋同",
    ]);
    expect(merged[0]).toBe(original[0]);
    expect(merged[2]).toBe(original[2]);
    expect(original[1].phrase).toBe("convergence");
    expect(mergeOfflineSpans(text, merged)).toEqual(merged);
    for (const [i, span] of merged.entries()) {
      expect(text.slice(span.start, span.end)).toBe(span.phrase);
      if (i) expect(merged[i - 1].end).toBeLessThanOrEqual(span.start);
    }
    expect(mergeOfflineSpans(text, [model(text)]).map(s => s.phrase)).toEqual([
      "instrumental convergence", "KV  cache", "工具性趋同",
    ]);
  });

  it("keeps ambiguous single words suppressed unless the model selected them", () => {
    const text = "convexity, assay, yield, cache, hedge, quorum, prefill, ARR";
    const chosen = { phrase: "convexity", start: 0, end: 9, depth: 0.72, conf: 0.8 };
    expect(mergeOfflineSpans(text, [])).toEqual([]);
    expect(mergeOfflineSpans(text, [chosen])).toEqual([chosen]);
    expect(mergeOfflineSpans("TTFT and FlashAttention", []).map(s => s.phrase)).toEqual([
      "TTFT", "FlashAttention",
    ]);
  });

  it("matches complete detected phrases, keeping ambiguous words and unknown keys quiet", () => {
    expect(offlineCue("  KV   Cache ")).toEqual(offlineCue("kv cache"));
    expect(offlineCue("yield curve")?.kind).toBe("comparison");
    for (const phrase of ["yield", "cache", "hedge", "snack cache", "constructor", "__proto__"]) {
      expect(offlineCue(phrase)).toBeUndefined();
      expect(offlineDefinition(phrase)).toBeUndefined();
      expect(offlineLabels(phrase)).toBeUndefined();
    }
  });

  it("keeps both names and the original speech span for each alias of instrumental convergence", () => {
    const text = "这是Instrumental  Convergence（工具性趋同），也叫工具趋同。";
    const { spans, domain } = extractTermsMock(text);
    expect(domain).toBe("science");
    expect(spans.map(span => span.phrase)).toEqual([
      "Instrumental  Convergence", "工具性趋同", "工具趋同",
    ]);
    const demo = LONG_TECH_DEMO_PARAGRAPHS.flatMap(p => p.terms)
      .find(term => term.phrase === "instrumental convergence")!;
    for (const { phrase, start, end } of spans) {
      expect(text.slice(start, end)).toBe(phrase);
      expect(offlineLabels(phrase)).toEqual({
        canonicalEn: "instrumental convergence", canonicalZh: "工具性趋同",
      });
      expect(offlineDefinition(phrase)).toEqual({ en: demo.en, zh: demo.zh });
      expect(offlineCue(phrase)).toEqual(demo.cue);
      expectBriefCue(offlineCue(phrase)!);
    }
  });

  it("delivers both languages immediately with the requested language first", async () => {
    const onToken = vi.fn();
    const note = streamGlossMock({
      phrase: "工具趋同", context: "今天聊工具趋同。", domain: "science",
      level: "L1", lang: "AUTO", preferredLang: "ZH", model: "mock", apiKey: "", onToken,
    });
    expect(onToken).toHaveBeenCalledOnce();
    const { text } = await note;
    expect(onToken).toHaveBeenCalledWith(text, text);
    expect(text).toMatch(/^ZH: \p{Script=Han}.+\nEN: [A-Za-z]/u);
    expect(parseBilingualGloss(text)).toEqual({
      ...offlineDefinition("instrumental convergence"), isBilingual: true,
    });
  });

  it("finds definitions from either language without inventing extra cues", () => {
    const { spans } = extractTermsMock("reward hacking 奖励劫持 和 mechanistic interpretability 机制可解释性");
    expect(spans.map(span => span.phrase)).toEqual([
      "reward hacking", "奖励劫持", "mechanistic interpretability", "机制可解释性",
    ]);
    for (const [en, zh] of [
      ["reward hacking", "奖励劫持"],
      ["mechanistic interpretability", "机制可解释性"],
      ["Kalman filter", "卡尔曼滤波器"],
    ]) {
      expect(offlineLabels(zh)).toEqual({ canonicalEn: en, canonicalZh: zh });
      expect(offlineDefinition(zh)?.zh).toContain(zh);
      expect(offlineDefinition(zh)).toEqual(offlineDefinition(en));
      expect(offlineCue(zh)).toBeUndefined();
    }
    expect(offlineDefinition("长尾延迟")).toEqual(offlineDefinition("tail latency"));
    expect(offlineCue("zero-knowledge proof")).toEqual(offlineCue("零知识证明"));
  });

  it("does not turn fragments, ambiguous demo words or ASR guesses into translations", () => {
    for (const phrase of [
      "instrumental", "convergence", "instrumental conversions", "instrumental convergences",
      "preinstrumental convergence", "工具性", "趋同", "rope", "raft", "quorum", "circuit breaker",
    ]) {
      expect(extractTermsMock(phrase).spans).toEqual([]);
      expect(offlineLabels(phrase)).toBeUndefined();
      expect(offlineDefinition(phrase)).toBeUndefined();
      expect(offlineCue(phrase)).toBeUndefined();
    }
  });

  it("has a short bilingual cue for every mock detection in the talk simulator", () => {
    for (const talk of SIMULATED_TALKS) {
      const spans = talk.utterances.flatMap((text) => extractTermsMock(text).spans);
      expect(spans.length).toBeGreaterThan(0);
      for (const { phrase } of spans) {
        const cue = offlineCue(phrase);
        expect(cue, phrase).toBeDefined();
        expectBriefCue(cue!);
      }
    }
  });

  it("reserves one cue per spoken passage and keeps other terms available as notes", () => {
    const { utterances, glosses } = buildLongTechDemo();
    for (const { id, text } of utterances) {
      const notes = glosses.filter((entry) => entry.utteranceId === id);
      const withCue = notes.filter((entry) => entry.cue);
      expect(withCue).toHaveLength(1);
      expectBriefCue(withCue[0].cue!);
      expect(text).toContain(withCue[0].phrase);
      expect(notes.length).toBeGreaterThan(withCue.length);
      const chunks = splitBilingualTextIntoChunks(text);
      const playbackMs = chunks.reduce(
        (sum, chunk, i) => sum + computeDemoChunkDelayMs(chunk, i), 0,
      );
      expect(playbackMs).toBeGreaterThanOrEqual(15_000);
      expect(playbackMs).toBeLessThanOrEqual(25_000);
    }
  });

  it("attaches only words already heard when a note arrives mid-sentence", () => {
    vi.useFakeTimers();
    const demo = new DemoTalkStreamer();
    let heard = "";
    const caught: string[] = [];
    try {
      demo.start({
        onUtteranceUpdate: (utterance) => { heard = utterance.text; },
        onTermCaught: (_id, span, entry) => {
          expect(entry.context).toBe(heard);
          expect(heard.slice(span.start, span.end)).toBe(entry.phrase);
          if (entry.cue) caught.push(entry.phrase);
        },
        onGlossDelta: vi.fn(),
        onGlossDone: vi.fn(),
        onComplete: vi.fn(),
      });
      vi.advanceTimersByTime(10_000);
      expect(caught).toEqual(["prefill"]);
      expect(heard).not.toContain("speculative decoding");
    } finally {
      demo.stop();
      vi.useRealTimers();
    }
  });
});
