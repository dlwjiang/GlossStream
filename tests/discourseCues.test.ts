import { describe, expect, it } from "vitest";
import {
  PipelineController,
  type ExtractConceptsFn,
  type PipelineControllerOptions,
} from "../src/lib/pipelineController";
import {
  buildDiscourseExtractorSystemPrompt,
  CONCEPT_EXTRACTION_SCHEMA,
  GEMINI_CONCEPT_EXTRACTION_SCHEMA,
  parseDiscourseConceptPlanStrict,
  type DiscourseConceptCandidate,
  type DiscourseExtractionResult,
} from "../src/lib/providers/discourseExtractor";
import { buildGlossUserPrompt, parseBilingualGloss } from "../src/lib/providers/prompts";
import { DEFAULT_API_KEYS } from "../src/lib/storage";
import { COMBO_PRESETS, DEFAULT_META_PROMPT, type ListenerCue } from "../src/types";

const cue: ListenerCue = {
  kind: "comparison",
  en: "The average hides the slowest requests",
  zh: "平均值掩盖了最慢的请求",
};

const comparison: DiscourseConceptCandidate = {
  existingId: null,
  canonicalEn: "Average vs slowest requests",
  canonicalZh: "平均耗时与最慢请求",
  primaryEvidence: { segmentId: "s1", quote: "that gap in response times" },
  otherEvidence: [],
  difficulty: "L1",
  salience: "central",
  cue,
};

const source = {
  id: "s1",
  rawText: "Most requests are fast, a few take seconds. Look at that gap in response times.",
  status: "final" as const,
};

function result(...concepts: DiscourseConceptCandidate[]): DiscourseExtractionResult {
  return {
    plan: { domain: "tech", concepts },
    latencyMs: 5,
    model: "test",
    provider: "openai-discourse",
  };
}

function controller(extractConceptsFn: ExtractConceptsFn, options: Partial<PipelineControllerOptions> = {}) {
  return new PipelineController({
    config: COMBO_PRESETS.find((p) => p.id === "openai-live-discourse")!.config,
    apiKeys: DEFAULT_API_KEYS,
    lang: "ZH",
    threshold: 0.58,
    knownTerms: [],
    metaPrompt: DEFAULT_META_PROMPT,
    interimCadenceMs: 0,
    extractConceptsFn,
    streamGlossFn: async ({ onDone }) => {
      onDone({ text: "ZH: 具体解释。\nEN: More detail.", ttftMs: 1, totalMs: 2 });
    },
    ...options,
  });
}

describe("Discourse listener cues", () => {
  it("supports abstention and the same answer kinds in both provider schemas", () => {
    const openai = CONCEPT_EXTRACTION_SCHEMA.properties.concepts.items;
    const gemini = GEMINI_CONCEPT_EXTRACTION_SCHEMA.properties.concepts.items;
    expect(openai.required).toContain("cue");
    expect(openai.properties.cue.anyOf[1].type).toBe("null");
    expect(gemini.properties.cue.nullable).toBe(true);
    expect(gemini.properties.cue.properties.kind.enum).toEqual(
      openai.properties.cue.anyOf[0].properties.kind.enum,
    );
    const prompt = buildDiscourseExtractorSystemPrompt(DEFAULT_META_PROMPT, "L3");
    expect(prompt).toContain("specialist audience");
    expect(prompt).toContain("speaker already explains");
  });

  it("keeps full notes and at most one valid short bilingual cue per plan", () => {
    const parse = (...cues: unknown[]) => parseDiscourseConceptPlanStrict(JSON.stringify({
      domain: "tech",
      concepts: cues.map((item) => ({ ...comparison, cue: item })),
    })).concepts;
    const parsed = parse(null, undefined, cue, cue);
    expect(parsed).toHaveLength(4);
    expect(parsed.map((c) => c.cue)).toEqual([undefined, undefined, cue, undefined]);
    const invalid = parse(
      { ...cue, kind: "guess" },
      { ...cue, en: "This is a long sentence with more than eight words" },
      { ...cue, en: "Missing context" },
      { ...cue, zh: "字".repeat(19) },
      { ...cue, zh: "" },
    );
    expect(invalid).toHaveLength(5);
    expect(invalid.every((c) => !c.cue)).toBe(true);
  });

  it("can highlight an implicit question while preserving the original quote on repeat", async () => {
    const c = controller(async ({ window }) => {
      const segmentId = window.revisableSegments.at(-1)!.id;
      return result({
        ...comparison,
        primaryEvidence: { ...comparison.primaryEvidence, segmentId },
        cue: segmentId === "s1" ? cue : { ...cue, en: "An unrelated interpretation of this gap" },
      });
    });
    c.ingestSegment({ ...source, status: "interim" });
    await c.flush();
    expect(c.getSnapshot().glosses[0]).toMatchObject({ cue, provisional: true });
    c.ingestSegment(source);
    await c.flush();
    c.ingestSegment({ ...source, id: "s2" });
    await c.flush();
    const { glosses, utterances } = c.getSnapshot();
    expect(glosses).toHaveLength(1);
    expect(glosses[0]).toMatchObject({ cue, utteranceId: "s1", provisional: false });
    expect(utterances[0].spans[0].phrase).toBe(comparison.primaryEvidence.quote);
    expect(utterances[1].spans[0].conceptKey).toBe(glosses[0].key);
  });

  it("never delivers a cue based solely on a translation when the primary quote is missing", async () => {
    const c = controller(async () => result({
      ...comparison,
      otherEvidence: [{ segmentId: "s1", quote: "平均耗时与最慢请求", role: "translation" }],
    }));
    c.ingestSegment({ ...source, rawText: "这里说的是平均耗时与最慢请求。" });
    await c.flush();
    expect(c.getSnapshot().glosses).toHaveLength(1);
    expect(c.getSnapshot().glosses[0].cue).toBeUndefined();
  });

  for (const status of ["interim", "final"] as const) {
    it(`discards late ${status} cues when revised speech now explains the same quote`, async () => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const seen: ListenerCue[] = [];
      const c = controller(async ({ window }) => {
        if (window.revisableSegments[0].revision === 1) {
          await gate;
          return result(comparison);
        }
        return result({ ...comparison, cue: undefined });
      }, {
        onStateChange: ({ glosses }) => {
          for (const g of glosses) if (g.cue) seen.push(g.cue);
        },
      });
      c.ingestSegment({ ...source, status });
      c.ingestSegment({ ...source, rawText: source.rawText + " The average hides outliers." });
      release();
      await c.flush();
      expect(seen).toEqual([]);
      expect(c.getSnapshot().glosses[0]).toMatchObject({ provisional: false, status: "done" });
    });
  }

  it("keeps the generated detail level independent from filtering and later level changes", async () => {
    const levels: string[] = [];
    const c = controller(async ({ level, window }) => {
      levels.push(`extract ${level}`);
      return window.revisableSegments.at(-1)?.id === "s1" ? result(comparison) : result({
        ...comparison,
        canonicalEn: "Tail latency",
        canonicalZh: "长尾延迟",
        primaryEvidence: { segmentId: "s2", quote: "tail latency" },
        cue: undefined,
      });
    }, {
      streamGlossFn: async ({ level, lang, onDone }) => {
        levels.push(`detail ${level} ${lang}`);
        onDone({ text: "ZH: 详细解释。\nEN: Detailed explanation.", ttftMs: 1, totalMs: 2 });
      },
    });
    c.ingestSegment(source);
    await c.flush();
    c.updateOptions({ threshold: 0.34, level: "L3" });
    c.ingestSegment({ ...source, id: "s2", rawText: "Now consider tail latency." });
    await c.flush();
    expect(levels).toEqual(["extract L1", "detail L1 ZH", "extract L3", "detail L3 ZH"]);
    const glosses = c.getSnapshot().glosses;
    expect(glosses.find((g) => g.utteranceId === "s1")?.level).toBe("L1");
    expect(glosses.find((g) => g.utteranceId === "s2")?.level).toBe("L3");
  });

  it("requests the preferred language first while keeping both detail translations", () => {
    const prompt = buildGlossUserPrompt({
      context: source.rawText,
      phrase: comparison.canonicalEn,
      level: "L1",
      domain: "tech",
      lang: "AUTO",
      preferredLang: "ZH",
    });
    expect(prompt.indexOf("ZH:")).toBeLessThan(prompt.indexOf("EN:"));
    expect(parseBilingualGloss("ZH: 详细解释。\nEN: More detail.")).toMatchObject({
      en: "More detail.",
      zh: "详细解释。",
    });
  });
});
