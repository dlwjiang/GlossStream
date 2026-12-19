import { describe, expect, it } from "vitest";
import {
  applyDiscourseConceptPlan,
  createConceptRegistry,
  normalizeConceptKey,
  projectRegistryToStageState,
  reconcileSegmentRevision,
} from "../src/lib/conceptRegistry";
import {
  PipelineController,
  replayTranscriptEvents,
  type ExtractConceptsFn,
  type StreamConceptGlossFn,
  type TranscriptReplayEvent,
} from "../src/lib/pipelineController";
import {
  accumulateTelemetryEvent,
  aggregateTelemetry,
  createTelemetryTotals,
} from "../src/lib/pricing";
import {
  buildDiscourseExtractorSystemPrompt,
  buildDiscourseExtractorUserPrompt,
  buildGeminiDiscourseRequestBody,
  buildOpenAIDiscourseRequestBody,
  parseDiscourseConceptPlan,
  parseDiscourseConceptPlanStrict,
  type DiscourseConceptPlan,
} from "../src/lib/providers/discourseExtractor";
import {
  appendVerbatimTranscriptDelta,
  applyGeminiLiveEvent,
  buildGeminiLiveSetupPayload,
  createGeminiLiveBuffer,
  parseGeminiLiveServerMessage,
  renderGeminiLiveBuffer,
} from "../src/lib/providers/geminiLive";
import {
  buildOpenAIRealtimeSessionUpdate,
  OpenAICommitTracker,
  parseOpenAIRealtimeEvent,
} from "../src/lib/providers/openaiRealtime";
import {
  computeLiveAttention,
  computeSpatialCallouts,
  type CalloutAnchorInput,
} from "../src/lib/spatialCallouts";
import { migratePipelineConfig } from "../src/lib/storage";
import {
  buildOverlappingWindow,
  createTranscriptDocument,
  hasValidAnchorBoundaries,
  resolveEvidenceAnchor,
  upsertTranscriptSegment,
} from "../src/lib/transcriptDocument";
import {
  COMBO_PRESETS,
  DEFAULT_META_PROMPT,
  extractVocabularyHints,
  type ApiKeys,
  type PipelineConfig,
  type TelemetryEvent,
} from "../src/types";

const EMPTY_KEYS: ApiKeys = {
  openaiApiKey: "",
  geminiApiKey: "",
  openaiBaseUrl: "https://api.openai.com/v1",
  geminiBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
};

const DISCOURSE_CONFIG: PipelineConfig =
  COMBO_PRESETS.find((p) => p.id === "gemini-live-discourse")?.config ?? {
    asrProvider: "gemini",
    asrModel: "gemini-transcribe-live-1",
    triggerProvider: "openai-discourse",
    triggerModel: "gpt-6-luna",
    glosserProvider: "openai",
    glosserModel: "gpt-6-luna",
  };

describe("Architecture E — Gemini Live Protocol & Subword Continuity", () => {
  it("distinguishes interimInputTranscription, inputTranscription, and goAway frames", () => {
    const interimEv = parseGeminiLiveServerMessage(
      JSON.stringify({
        serverContent: { interimInputTranscription: { text: "我们讨论关键" } },
      }),
    );
    expect(interimEv).toEqual({ kind: "interim", text: "我们讨论关键" });

    const finalEv = parseGeminiLiveServerMessage(
      JSON.stringify({
        serverContent: {
          inputTranscription: { text: "我们讨论关机键", finished: true },
        },
      }),
    );
    expect(finalEv).toEqual({ kind: "transcript", text: "我们讨论关机键", isFinal: true });

    const goAwayEv = parseGeminiLiveServerMessage(
      JSON.stringify({ goAway: { timeLeft: "30s" } }),
    );
    expect(goAwayEv).toEqual({ kind: "go_away" });
  });

  it("joins BPE subword continuations verbatim without injecting spaces (fixes Self-pr eservation bug)", () => {
    expect(appendVerbatimTranscriptDelta("Self-pr", "eservation自我保存")).toBe(
      "Self-preservation自我保存",
    );
    expect(appendVerbatimTranscriptDelta("instrumental ", "goals")).toBe("instrumental goals");
    expect(appendVerbatimTranscriptDelta("dead.", "Next")).toBe("dead. Next");
  });

  it("replaces speculative interim revisions cleanly without prefix duplication", () => {
    let buf = createGeminiLiveBuffer();
    buf = applyGeminiLiveEvent(buf, { kind: "interim", text: "我们讨论关键" }).next;
    expect(renderGeminiLiveBuffer(buf)).toBe("我们讨论关键");

    // Speculative correction replaces interim instead of concatenating
    buf = applyGeminiLiveEvent(buf, { kind: "interim", text: "我们讨论关机键" }).next;
    expect(renderGeminiLiveBuffer(buf)).toBe("我们讨论关机键");

    // Finalized subword deltas join cleanly without mid-word space injection
    buf = applyGeminiLiveEvent(buf, { kind: "transcript", text: "Self-pr", isFinal: false }).next;
    buf = applyGeminiLiveEvent(buf, {
      kind: "transcript",
      text: "eservation自我保存",
      isFinal: false,
    }).next;
    expect(renderGeminiLiveBuffer(buf)).toBe("Self-preservation自我保存");
  });

  it("wires vocabulary hints into Gemini Live setup payload when provided", () => {
    const plain = buildGeminiLiveSetupPayload("gemini-transcribe-live-1");
    expect(
      (plain.setup as { inputAudioTranscription?: { phraseHints?: string[] } })
        .inputAudioTranscription?.phraseHints,
    ).toBeUndefined();

    const hinted = buildGeminiLiveSetupPayload(
      "gemini-transcribe-live-1",
      ["en-US", "zh-CN"],
      ["instrumental convergence", "goal-content integrity"],
    );
    expect(
      (hinted.setup as { inputAudioTranscription?: { phraseHints?: string[] } })
        .inputAudioTranscription?.phraseHints,
    ).toEqual(["instrumental convergence", "goal-content integrity"]);
  });
});

describe("Architecture E — OpenAI Realtime Commit Tracking & Vocabulary Hints", () => {
  it("tracks per-item latency and audio duration across out-of-order completions", () => {
    const tracker = new OpenAICommitTracker();
    tracker.recordCommit(1000, 3.2);
    tracker.bindItemId("item_1");
    tracker.recordCommit(2500, 1.8);
    tracker.bindItemId("item_2");

    // item_2 completes BEFORE item_1
    const res2 = tracker.consumeItem("item_2", 2850);
    expect(res2.latencyMs).toBe(350);
    expect(res2.audioSeconds).toBeCloseTo(1.8, 2);

    const res1 = tracker.consumeItem("item_1", 3100);
    expect(res1.latencyMs).toBe(2100);
    expect(res1.audioSeconds).toBeCloseTo(3.2, 2);
  });

  it("parses input_audio_buffer.committed events and appends vocabulary hints to session.update", () => {
    const ev = parseOpenAIRealtimeEvent(
      JSON.stringify({
        type: "input_audio_buffer.committed",
        item_id: "item_abc",
      }),
    );
    expect(ev).toEqual({ kind: "committed", itemId: "item_abc" });

    const hints = extractVocabularyHints({
      modeId: "technical",
      customPrompt: "Talk about `Stuart Russell`, `instrumental convergence`, and 目标完整性",
    });
    expect(hints).toContain("Stuart Russell");
    expect(hints).toContain("instrumental convergence");

    const payload = buildOpenAIRealtimeSessionUpdate("gpt-live-transcribe", false, hints);
    const prompt = (
      payload.session as { audio: { input: { transcription: { prompt: string } } } }
    ).audio.input.transcription.prompt;
    expect(prompt).toContain("Domain terms:");
    expect(prompt).toContain("Stuart Russell");
  });
});

describe("Architecture E — Versioned TranscriptDocument & Strict Word-Boundary Anchoring", () => {
  it("strictly rejects mid-word Latin slices while allowing glued EN/CJK boundaries", () => {
    const text = "Self-preservation自我保存 terminal goal of标准差 标准差";

    // Reject broken mid-word Latin slices!
    expect(resolveEvidenceAnchor(text, "eservation")).toBeNull();
    expect(resolveEvidenceAnchor(text, "eservation自我保存")).toBeNull();
    expect(resolveEvidenceAnchor(text, "Self-pr")).toBeNull();
    expect(resolveEvidenceAnchor(text, "terminal go")).toBeNull();

    // Accept valid whole-word EN + glued CJK boundaries
    const sp = resolveEvidenceAnchor(text, "Self-preservation");
    expect(sp).not.toBeNull();
    expect(sp?.surface).toBe("Self-preservation");
    expect(text.slice(sp!.start, sp!.end)).toBe("Self-preservation");

    const tg = resolveEvidenceAnchor(text, "terminal goal");
    expect(tg?.surface).toBe("terminal goal");

    const std = resolveEvidenceAnchor(text, "標準差"); // Traditional quote matched against Simplified text
    expect(std).not.toBeNull();
    expect(std?.surface).toBe("标准差");

    expect(hasValidAnchorBoundaries("Self-preservation", 7, 17)).toBe(false); // "eservation"
    expect(hasValidAnchorBoundaries("Self-preservation", 5, 17)).toBe(false); // hyphen-split "preservation"
    expect(hasValidAnchorBoundaries("Self-preservation", 0, 17)).toBe(true);
  });

  it("builds overlapping discourse windows without destructive scannedOffset shearing", () => {
    let doc = createTranscriptDocument();
    const base = 1_700_000_000_000;
    doc = upsertTranscriptSegment(doc, {
      id: "seg_1",
      rawText: "Stuart Russell 有句名言，you can't fetch coffee if you're dead.",
      status: "final",
      nowMs: base,
    }).doc;
    doc = upsertTranscriptSegment(doc, {
      id: "seg_2",
      rawText: "它的唯一 terminal goal 就是给我端咖啡，它会顺着导出四个 instrumental goals。",
      status: "final",
      nowMs: base + 6000,
    }).doc;
    doc = upsertTranscriptSegment(doc, {
      id: "seg_3",
      rawText: "Go content integrity，目标完整性。",
      status: "interim",
      nowMs: base + 12000,
    }).doc;

    const win = buildOverlappingWindow(doc.segments);
    expect(win.allWindowSegments.map((s) => s.id)).toEqual(["seg_1", "seg_2", "seg_3"]);
    expect(win.revisableSegmentIds.has("seg_3")).toBe(true);
    expect(win.revisableSegmentIds.has("seg_2")).toBe(true);
    expect(win.snapshotRevisions.get("seg_3")).toBe(1);
    expect(win.fingerprint).toContain("seg_3@1");
  });

  it("re-anchors spans across prefix-shortening ASR revisions and withdraws vanished concepts", () => {
    let doc = createTranscriptDocument();
    const t0 = 1_700_000_000_000;
    const up1 = upsertTranscriptSegment(doc, {
      id: "seg_rev",
      rawText: "Uh so basically terminal goal means coffee and phantom widget",
      status: "interim",
      nowMs: t0,
    });
    doc = up1.doc;

    let reg = createConceptRegistry();
    const plan: DiscourseConceptPlan = {
      domain: "tech",
      concepts: [
        {
          existingId: null,
          canonicalEn: "terminal goal",
          canonicalZh: "终极目标",
          primaryEvidence: { segmentId: "seg_rev", quote: "terminal goal" },
          otherEvidence: [],
          difficulty: "L2",
          salience: "central",
        },
        {
          existingId: null,
          canonicalEn: "phantom widget",
          canonicalZh: "幻影组件",
          primaryEvidence: { segmentId: "seg_rev", quote: "phantom widget" },
          otherEvidence: [],
          difficulty: "L2",
          salience: "supporting",
        },
      ],
    };

    const applied = applyDiscourseConceptPlan(reg, doc, plan, {
      revisableSegmentIds: new Set(["seg_rev"]),
      knownKeys: new Set(),
      nowMs: t0 + 100,
    });
    reg = applied.state;
    expect(reg.concepts.filter((c) => c.status !== "withdrawn")).toHaveLength(2);

    // ASR revises seg_rev: prefix shortens ("Uh so basically " disappears) AND "phantom widget" is corrected away!
    const up2 = upsertTranscriptSegment(doc, {
      id: "seg_rev",
      rawText: "Terminal goal means fetching coffee.",
      status: "final",
      nowMs: t0 + 500,
    });
    doc = up2.doc;

    const rec = reconcileSegmentRevision(reg, up2.segment, t0 + 500);
    reg = rec.state;
    expect(rec.withdrawnConceptIds).toHaveLength(1);

    const projected = projectRegistryToStageState({
      doc,
      registry: reg,
      threshold: 0.34,
      lang: "AUTO",
      knownKeys: new Set(),
    });
    expect(projected.glosses).toHaveLength(1);
    expect(projected.glosses[0].canonicalEn).toBe("terminal goal");
    expect(projected.utterances[0].spans).toHaveLength(1);
    const sp = projected.utterances[0].spans[0];
    expect(projected.utterances[0].text.slice(sp.start, sp.end)).toBe("Terminal goal");
  });
});

describe("Architecture E — Structured Outputs Builders & Parser", () => {
  it("builds stateless OpenAI /v1/responses request with strict JSON schema and reasoning none", () => {
    let doc = createTranscriptDocument();
    doc = upsertTranscriptSegment(doc, {
      id: "seg_1",
      rawText: "今天聊 instrumental convergence。",
      status: "final",
      nowMs: 1_700_000_000_000,
    }).doc;
    const win = buildOverlappingWindow(doc.segments);

    const systemPrompt = buildDiscourseExtractorSystemPrompt(DEFAULT_META_PROMPT);
    const userPrompt = buildDiscourseExtractorUserPrompt({
      window: win,
      existingConcepts: [],
      knownTerms: [],
    });

    const oaiBody = buildOpenAIDiscourseRequestBody({
      model: "gpt-6-luna",
      systemPrompt,
      userPrompt,
    });
    expect(oaiBody.store).toBe(false);
    expect(oaiBody.reasoning).toEqual({ effort: "none" });
    expect((oaiBody.text as { format: { type: string; strict: boolean } }).format.type).toBe(
      "json_schema",
    );
    expect((oaiBody.text as { format: { strict: boolean } }).format.strict).toBe(true);

    const gemBody = buildGeminiDiscourseRequestBody({
      model: "gemini-3.6-flash",
      systemPrompt,
      userPrompt,
    });
    const genCfg = gemBody.generationConfig as {
      responseMimeType: string;
      thinkingConfig?: { thinkingLevel: string };
    };
    expect(genCfg.responseMimeType).toBe("application/json");
    expect(genCfg.thinkingConfig?.thinkingLevel).toBe("MINIMAL");
  });

  it("parses strict JSON, fenced JSON, explicit abstention, and ignores malformed candidates", () => {
    const abstained = parseDiscourseConceptPlan(JSON.stringify({ domain: "tech", concepts: [] }));
    expect(abstained.domain).toBe("tech");
    expect(abstained.concepts).toEqual([]);

    const fenced = parseDiscourseConceptPlan(
      '```json\n{"domain":"tech","concepts":[{"existingId":null,"canonicalEn":"terminal goal","canonicalZh":"终极目标","primaryEvidence":{"segmentId":"s1","quote":"terminal goal"},"otherEvidence":[],"difficulty":"L2","salience":"central"},{"bad":"entry"}]}\n```',
    );
    expect(fenced.concepts).toHaveLength(1);
    expect(fenced.concepts[0].canonicalEn).toBe("terminal goal");
  });
});

describe("Architecture E — Regression Case #1: Stuart Russell Coffee-Fetching Talk Replay", () => {
  /**
   * Mock structured discourse extractor simulating a clean LLM extractor receiving overlapping
   * discourse windows from the user's real Stuart Russell talk screenshot.
   */
  const createStuartRussellExtractor = (): {
    fn: ExtractConceptsFn;
    calls: Array<{ segIds: string[]; existingCount: number }>;
  } => {
    const calls: Array<{ segIds: string[]; existingCount: number }> = [];
    const fn: ExtractConceptsFn = async ({ window, existingConcepts }) => {
      calls.push({
        segIds: window.allWindowSegments.map((s) => s.id),
        existingCount: existingConcepts.length,
      });

      const concepts: DiscourseConceptPlan["concepts"] = [];
      const byId = new Map(window.allWindowSegments.map((s) => [s.id, s.rawText]));
      const findExisting = (key: string): string | null =>
        existingConcepts.find((c) => c.canonicalKey === normalizeConceptKey(key))?.id ?? null;

      const s1 = byId.get("seg_1") ?? "";
      if (s1.includes("Stuart Russell")) {
        concepts.push({
          existingId: findExisting("Stuart Russell"),
          canonicalEn: "Stuart Russell",
          canonicalZh: "斯图尔特·罗素",
          primaryEvidence: { segmentId: "seg_1", quote: "Stuart Russell" },
          otherEvidence: [],
          difficulty: "L2",
          salience: "supporting",
        });
      }
      if (s1.includes("terminal goal")) {
        concepts.push({
          existingId: findExisting("terminal goal"),
          canonicalEn: "terminal goal",
          canonicalZh: "终极目标",
          primaryEvidence: { segmentId: "seg_1", quote: "terminal goal" },
          otherEvidence: [],
          difficulty: "L2",
          salience: "central",
        });
      }
      if (s1.includes("instrumental goals")) {
        concepts.push({
          existingId: findExisting("instrumental goals"),
          canonicalEn: "instrumental goals",
          canonicalZh: "工具性目标",
          primaryEvidence: { segmentId: "seg_1", quote: "instrumental goals" },
          otherEvidence: [],
          difficulty: "L2",
          salience: "central",
        });
      }
      if (s1.includes("Self-preservation")) {
        concepts.push({
          existingId: findExisting("Self-preservation"),
          canonicalEn: "Self-preservation",
          canonicalZh: "自我保存",
          primaryEvidence: { segmentId: "seg_1", quote: "Self-preservation" },
          otherEvidence: s1.includes("自我保存")
            ? [{ segmentId: "seg_1", quote: "自我保存", role: "translation" }]
            : [],
          difficulty: "L2",
          salience: "central",
        });
      }
      // Deliberately omit ASR noise "导出四" (explicit abstention!)

      const s2 = byId.get("seg_2") ?? "";
      if (s2.includes("目标完整性") || s2.includes("Go content integrity")) {
        concepts.push({
          existingId: findExisting("Goal-content integrity"),
          canonicalEn: "Goal-content integrity",
          canonicalZh: "目标完整性",
          primaryEvidence: s2.includes("目标完整性")
            ? { segmentId: "seg_2", quote: "目标完整性" }
            : { segmentId: "seg_2", quote: "Go content integrity" },
          otherEvidence:
            s2.includes("Go content integrity") && s2.includes("目标完整性")
              ? [{ segmentId: "seg_2", quote: "Go content integrity", role: "corrupted" }]
              : [],
          difficulty: "L2",
          salience: "central",
        });
      }

      const s3 = byId.get("seg_3") ?? "";
      if (s3.includes("resource acquisition")) {
        concepts.push({
          existingId: findExisting("resource acquisition"),
          canonicalEn: "resource acquisition",
          canonicalZh: "资源获取",
          primaryEvidence: { segmentId: "seg_3", quote: "resource acquisition" },
          otherEvidence: s3.includes("资源获取")
            ? [{ segmentId: "seg_3", quote: "资源获取", role: "translation" }]
            : [],
          difficulty: "L2",
          salience: "central",
        });
      }
      if (s3.includes("compute")) {
        concepts.push({
          existingId: findExisting("compute"),
          canonicalEn: "compute",
          canonicalZh: "算力",
          primaryEvidence: { segmentId: "seg_3", quote: "compute" },
          otherEvidence: [],
          difficulty: "L2",
          salience: "supporting",
        });
      }
      if (s3.includes("Cognitive enhancement")) {
        concepts.push({
          existingId: findExisting("Cognitive enhancement"),
          canonicalEn: "Cognitive enhancement",
          canonicalZh: "认知增强",
          primaryEvidence: { segmentId: "seg_3", quote: "Cognitive enhancement" },
          otherEvidence: s3.includes("认知增强")
            ? [{ segmentId: "seg_3", quote: "认知增强", role: "translation" }]
            : [],
          difficulty: "L2",
          salience: "central",
        });
      }
      // Deliberately mark "能源" as incidental (must be dropped by registry!) and abstain on "Send"
      if (s3.includes("能源")) {
        concepts.push({
          existingId: null,
          canonicalEn: "energy",
          canonicalZh: "能源",
          primaryEvidence: { segmentId: "seg_3", quote: "能源" },
          otherEvidence: [],
          difficulty: "L1",
          salience: "incidental",
        });
      }

      return {
        plan: { domain: "tech", concepts },
        latencyMs: 95,
        provider: "openai-discourse",
        model: "gpt-6-luna",
        inputTokens: 320,
        outputTokens: 110,
      };
    };

    return { fn, calls };
  };

  it("Level 2 replay: produces exact 8 canonical concepts, 0 bilingual duplicates, 0 noise cards, 0 broken spans", async () => {
    const { fn: extractFn } = createStuartRussellExtractor();
    const glossedConcepts: string[] = [];

    const mockGlossFn: StreamConceptGlossFn = async ({ concept, onDelta, onDone }) => {
      glossedConcepts.push(concept.canonicalEn || concept.canonicalZh);
      const text = `EN: ${concept.canonicalEn} explained.\nZH: ${concept.canonicalZh}解释。`;
      onDelta(text);
      onDone({ text, ttftMs: 40, totalMs: 120, inputTokens: 120, outputTokens: 45 });
    };

    const controller = new PipelineController({
      config: DISCOURSE_CONFIG,
      apiKeys: EMPTY_KEYS,
      threshold: 0.34,
      lang: "AUTO",
      knownTerms: [],
      metaPrompt: DEFAULT_META_PROMPT,
      interimCadenceMs: 0,
      extractConceptsFn: extractFn,
      streamGlossFn: mockGlossFn,
    });

    // Level 2: realistic streaming interim -> subword completion -> ASR revision -> final events
    const events: TranscriptReplayEvent[] = [
      {
        atMs: 0,
        segmentId: "seg_1",
        rawText:
          "Stuart Russell 有句名言，you can't fetch coffee if you're dead. 它的唯一 terminal goal 就是给我端咖啡它会顺着导出四个 instrumental goals Self-pr",
        status: "interim",
        immediate: true,
      },
      {
        atMs: 900,
        segmentId: "seg_1",
        rawText:
          "Stuart Russell 有句名言，you can't fetch coffee if you're dead. 它的唯一 terminal goal 就是给我端咖啡它会顺着导出四个 instrumental goals Self-preservation自我保存",
        status: "final",
        audioSeconds: 6.2,
        asrLatencyMs: 240,
      },
      {
        atMs: 5000,
        segmentId: "seg_2",
        rawText: "所以呢就disable the off switch。Go content integrity，目标完整性。",
        status: "final",
        audioSeconds: 4.5,
        asrLatencyMs: 210,
      },
      {
        atMs: 10000,
        segmentId: "seg_3",
        rawText:
          "Send resource acquisition 资源获取 更多的钱 compute 和能源，意味着咖啡供应链更稳。Cognitive enhancement 认知增强 变得更聪明。",
        status: "final",
        audioSeconds: 5.8,
        asrLatencyMs: 260,
      },
    ];

    const snap = await replayTranscriptEvents(controller, events);

    // 8 true concepts: Stuart Russell, terminal goal, instrumental goals, Self-preservation,
    // Goal-content integrity, resource acquisition, compute, Cognitive enhancement
    const canonicalNames = snap.glosses.map((g) => g.canonicalEn).sort();
    expect(canonicalNames).toEqual([
      "Cognitive enhancement",
      "Goal-content integrity",
      "Self-preservation",
      "Stuart Russell",
      "compute",
      "instrumental goals",
      "resource acquisition",
      "terminal goal",
    ]);

    // 1 concept = 1 card = 1 primary highlight (zero double highlights for 自我保存 / 资源获取 / 认知增强 / Go content integrity)
    const allSpans = snap.utterances.flatMap((u) => u.spans);
    expect(allSpans).toHaveLength(8);
    expect(snap.glosses).toHaveLength(8);

    // Zero noise cards (no "Send", no "导出四", no incidental "能源")
    const allSurfaces = allSpans.map((s) => s.phrase);
    expect(allSurfaces).not.toContain("Send");
    expect(allSurfaces).not.toContain("导出四");
    expect(allSurfaces).not.toContain("能源");
    expect(allSurfaces).not.toContain("自我保存");
    expect(allSurfaces).not.toContain("资源获取");
    expect(allSurfaces).not.toContain("认知增强");

    // Contextual ASR recovery: Goal-content integrity anchored on clean 目标完整性, with corrupted alias stored
    const gci = snap.glosses.find((g) => g.canonicalEn === "Goal-content integrity");
    expect(gci?.canonicalZh).toBe("目标完整性");
    expect(gci?.aliases).toContain("Go content integrity");

    // Every span matches the exact verbatim text slice in its utterance
    for (const utt of snap.utterances) {
      for (const sp of utt.spans) {
        expect(utt.text.slice(sp.start, sp.end)).toBe(sp.phrase);
      }
    }

    // Stage 3 glosser called AT MOST ONCE per accepted concept (never for incidental/noise/duplicates)
    expect(glossedConcepts.sort()).toEqual(canonicalNames);
  });

  it("cancels in-flight Stage 3 gloss atomically when ASR revises away a proposed concept", async () => {
    let glossAborted = false;
    let releaseGloss: (() => void) | null = null;

    const extractFn: ExtractConceptsFn = async ({ window }) => {
      const text = window.allWindowSegments[0]?.rawText ?? "";
      if (text.includes("hallucinated jargon")) {
        return {
          plan: {
            domain: "tech",
            concepts: [
              {
                existingId: null,
                canonicalEn: "hallucinated jargon",
                canonicalZh: "幻觉术语",
                primaryEvidence: { segmentId: "seg_1", quote: "hallucinated jargon" },
                otherEvidence: [],
                difficulty: "L2",
                salience: "central",
              },
            ],
          },
          latencyMs: 50,
          provider: "openai-discourse",
          model: "gpt-6-luna",
        };
      }
      return {
        plan: { domain: "tech", concepts: [] },
        latencyMs: 50,
        provider: "openai-discourse",
        model: "gpt-6-luna",
      };
    };

    const streamGlossFn: StreamConceptGlossFn = async ({ signal, onDone }) => {
      await new Promise<void>((resolve) => {
        releaseGloss = resolve;
        signal.addEventListener("abort", () => {
          glossAborted = true;
          resolve();
        });
      });
      if (!signal.aborted) {
        onDone({ text: "EN: x\nZH: y", ttftMs: 10, totalMs: 20 });
      }
    };

    const controller = new PipelineController({
      config: DISCOURSE_CONFIG,
      apiKeys: EMPTY_KEYS,
      threshold: 0.34,
      lang: "AUTO",
      knownTerms: [],
      metaPrompt: DEFAULT_META_PROMPT,
      interimCadenceMs: 0,
      extractConceptsFn: extractFn,
      streamGlossFn,
    });

    // Step 1: Interim segment proposes "hallucinated jargon" and starts Stage 3 SSE glossing
    controller.ingestSegment({
      id: "seg_1",
      rawText: "We discuss hallucinated jargon here",
      status: "interim",
      immediate: true,
    });

    // Give microtasks a tick so extraction finishes and launches Stage 3 gloss
    await new Promise((r) => setTimeout(r, 10));
    expect(controller.getSnapshot().glosses).toHaveLength(1);
    expect(glossAborted).toBe(false);

    // Step 2: ASR revises seg_1 and removes "hallucinated jargon" -> instant withdrawal + SSE abort!
    controller.ingestSegment({
      id: "seg_1",
      rawText: "We discuss everyday coffee here",
      status: "final",
      immediate: true,
    });
    await controller.flush();

    expect(glossAborted).toBe(true);
    expect(controller.getSnapshot().glosses).toHaveLength(0);
    expect(controller.getSnapshot().utterances[0].spans).toHaveLength(0);
    if (releaseGloss) (releaseGloss as () => void)();
  });

  it("coalesces rapid interim bursts with bounded concurrency = 1 and never drops the final revision", async () => {
    let activeCalls = 0;
    let maxConcurrent = 0;
    const seenTexts: string[] = [];

    const extractFn: ExtractConceptsFn = async ({ window }) => {
      activeCalls += 1;
      maxConcurrent = Math.max(maxConcurrent, activeCalls);
      const text = window.allWindowSegments.map((s) => s.rawText).join(" ");
      seenTexts.push(text);
      await new Promise((r) => setTimeout(r, 18));
      activeCalls -= 1;
      return {
        plan: { domain: "tech", concepts: [] },
        latencyMs: 18,
        provider: "openai-discourse",
        model: "gpt-6-luna",
      };
    };

    const controller = new PipelineController({
      config: DISCOURSE_CONFIG,
      apiKeys: EMPTY_KEYS,
      threshold: 0.34,
      lang: "AUTO",
      knownTerms: [],
      metaPrompt: DEFAULT_META_PROMPT,
      interimCadenceMs: 0,
      extractConceptsFn: extractFn,
      streamGlossFn: async ({ onDone }) => onDone({ text: "", ttftMs: 1, totalMs: 2 }),
    });

    // Rapid burst of 5 interim updates + 1 final update while the first extraction is in flight
    controller.ingestSegment({ id: "s1", rawText: "First draft of sentence", status: "interim", immediate: true });
    controller.ingestSegment({ id: "s1", rawText: "Second draft of sentence", status: "interim", immediate: true });
    controller.ingestSegment({ id: "s1", rawText: "Third draft of sentence", status: "interim", immediate: true });
    controller.ingestSegment({ id: "s1", rawText: "Fourth draft of sentence", status: "interim", immediate: true });
    controller.ingestSegment({ id: "s1", rawText: "Final authoritative sentence!", status: "final", immediate: true });

    await controller.flush();

    expect(maxConcurrent).toBe(1);
    expect(seenTexts.length).toBeLessThan(5);
    expect(seenTexts[seenTexts.length - 1]).toBe("Final authoritative sentence!");
  });
});

describe("Architecture E — Cumulative Telemetry & Salience-Ranked Spatial Callouts", () => {
  it("retains exact cumulative cost and token totals past the 240-event rolling ring buffer", () => {
    let totals = createTelemetryTotals();
    const ring: TelemetryEvent[] = [];
    const startMs = 1_700_000_000_000;

    for (let i = 0; i < 300; i++) {
      const ev: TelemetryEvent = {
        kind: "trigger",
        provider: "openai-discourse",
        model: "gpt-6-luna",
        latencyMs: 100,
        inputTokens: 100,
        outputTokens: 50,
        costUsd: 0.001,
        timestamp: startMs + i * 1000,
      };
      totals = accumulateTelemetryEvent(totals, ev);
      ring.push(ev);
      if (ring.length > 240) ring.shift();
    }

    const stats = aggregateTelemetry(ring, startMs, startMs + 300_000, totals);
    expect(stats.totalCostUsd).toBeCloseTo(0.3, 6);
    expect(stats.totalInputTokens).toBe(30_000);
    expect(stats.totalOutputTokens).toBe(15_000);
    expect(totals.totalEvents).toBe(300);
  });

  it("prioritizes central salience callouts over supporting callouts when viewport space overflows", () => {
    const items: CalloutAnchorInput[] = [];
    // Create 10 anchors in a tight 480px viewport (fits ~4 cards total)
    // Make items 0..5 supporting (newer) and items 6..9 central (older)
    for (let i = 0; i < 10; i++) {
      const isCentral = i >= 6;
      const top = 120 + i * 32;
      items.push({
        id: `gl_${i}`,
        key: isCentral ? `central_${i}` : `supporting_${i}`,
        anchorRect: { left: 540, right: 740, top, bottom: top + 24 },
        cardHeight: 112,
        recencyIdx: i,
        isPinned: false,
        salienceScore: isCentral ? 1.0 : 0.65,
      });
    }

    const layout = computeSpatialCallouts({
      stageWidth: 1280,
      stageHeight: 480,
      centerRect: { left: 360, right: 920, top: 80, bottom: 420 },
      items,
      topInset: 50,
      bottomInset: 50,
    });

    const visibleKeys = layout.placements.map((it) => it.key);
    expect(visibleKeys.length).toBeGreaterThanOrEqual(4);
    // All 4 central concepts MUST win slots ahead of supporting concepts even though supporting ones were newer!
    expect(visibleKeys).toContain("central_6");
    expect(visibleKeys).toContain("central_7");
    expect(visibleKeys).toContain("central_8");
    expect(visibleKeys).toContain("central_9");
  });
});

describe("Architecture E — Staff Review Regression Suite (P1/P2 Fixes)", () => {
  it("keeps interim concepts retractable after ASR finalization until final discourse extraction confirms or drops them", async () => {
    let abortedCount = 0;
    let extractCall = 0;

    const extractFn: ExtractConceptsFn = async ({ window }) => {
      extractCall += 1;
      const seg = window.allWindowSegments.find((s) => s.id === "s1");
      if (extractCall === 1) {
        // Interim pass erroneously proposes "Send"
        return {
          plan: {
            domain: "tech",
            concepts: [
              {
                existingId: null,
                canonicalEn: "Send",
                canonicalZh: "发送",
                primaryEvidence: { segmentId: "s1", quote: "Send" },
                otherEvidence: [],
                difficulty: "L2",
                salience: "supporting",
              },
            ],
          },
          latencyMs: 5,
          provider: "openai-discourse",
          model: "gpt-6-luna",
        };
      }
      // Final discourse pass realizes "Send" is ASR noise for "Third" and omits it, keeping "resource acquisition"
      return {
        plan: {
          domain: "tech",
          concepts:
            seg && seg.rawText.includes("resource acquisition")
              ? [
                  {
                    existingId: null,
                    canonicalEn: "resource acquisition",
                    canonicalZh: "资源获取",
                    primaryEvidence: { segmentId: "s1", quote: "resource acquisition" },
                    otherEvidence: [],
                    difficulty: "L2",
                    salience: "central",
                  },
                ]
              : [],
        },
        latencyMs: 5,
        provider: "openai-discourse",
        model: "gpt-6-luna",
      };
    };

    let resolveSlowGloss: (() => void) | undefined;
    const streamGlossFn: StreamConceptGlossFn = async ({ concept, signal, onDone }) => {
      if (concept.canonicalEn === "Send") {
        await new Promise<void>((resolve) => {
          resolveSlowGloss = resolve;
          signal.addEventListener("abort", () => {
            abortedCount += 1;
            resolve();
          });
        });
        return;
      }
      onDone({
        text: "EN: Acquiring resources.\n中文：获取资源。",
        ttftMs: 2,
        totalMs: 4,
      });
    };

    const controller = new PipelineController({
      config: DISCOURSE_CONFIG,
      apiKeys: EMPTY_KEYS,
      threshold: 0.34,
      lang: "AUTO",
      knownTerms: [],
      metaPrompt: DEFAULT_META_PROMPT,
      interimCadenceMs: 0,
      extractConceptsFn: extractFn,
      streamGlossFn,
    });

    // 1. Interim segment triggers extraction #1 ("Send" proposed, gloss starts streaming)
    controller.ingestSegment({
      id: "s1",
      rawText: "Send resource acquisition means more compute",
      status: "interim",
      immediate: true,
    });
    // Let extraction #1 complete so "Send" is proposed and glossing is in flight
    await new Promise((r) => setTimeout(r, 15));
    expect(controller.getSnapshot().glosses.some((g) => g.phrase.includes("Send"))).toBe(true);

    // 2. ASR finalizes s1 WITHOUT changing the word "Send" — must NOT auto-confirm "Send"!
    controller.ingestSegment({
      id: "s1",
      rawText: "Send resource acquisition means more compute.",
      status: "final",
      immediate: true,
    });

    await controller.flush();
    if (resolveSlowGloss) (resolveSlowGloss as () => void)();

    const snap = controller.getSnapshot();
    expect(abortedCount).toBe(1);
    expect(snap.glosses.map((g) => g.canonicalEn)).toEqual(["resource acquisition"]);
    expect(snap.utterances[0].spans.map((sp) => sp.phrase)).toEqual(["resource acquisition"]);
  });

  it("cancels queued/in-flight discourse work immediately when switching away from discourse mode", async () => {
    const calledProviders: string[] = [];
    let abortedInFlight = false;
    const extractFn: ExtractConceptsFn = async ({ config, signal }) => {
      calledProviders.push(config.triggerProvider);
      await new Promise<void>((resolve) => {
        signal.addEventListener("abort", () => {
          abortedInFlight = true;
          resolve();
        });
      });
      return {
        plan: { domain: "tech", concepts: [] },
        latencyMs: 5,
        provider: "openai-discourse",
        model: config.triggerModel,
      };
    };

    const controller = new PipelineController({
      config: DISCOURSE_CONFIG,
      apiKeys: EMPTY_KEYS,
      threshold: 0.34,
      lang: "AUTO",
      knownTerms: [],
      metaPrompt: DEFAULT_META_PROMPT,
      interimCadenceMs: 500, // Debounced interim
      extractConceptsFn: extractFn,
      streamGlossFn: async ({ onDone }) => onDone({ text: "", ttftMs: 1, totalMs: 2 }),
    });

    // First interim starts in-flight extraction; second queues a follow-up update
    controller.ingestSegment({
      id: "s1",
      rawText: "Today we talk about instrumental convergence",
      status: "interim",
    });
    controller.ingestSegment({
      id: "s1",
      rawText: "Today we talk about instrumental convergence and reward hacking",
      status: "interim",
    });

    // Switch immediately to legacy non-discourse mode
    controller.updateOptions({
      config: { ...DISCOURSE_CONFIG, triggerProvider: "mock", triggerModel: "mock-trigger" },
    });

    await controller.flush();
    expect(abortedInFlight).toBe(true);
    expect(calledProviders).toEqual(["openai-discourse"]); // Queued follow-up never fired with "mock"
  });

  it("drains a backlog of 6+ finalized segments chronologically without dropping any finalized turn", async () => {
    const processedRevisableIds = new Set<string>();
    const gateFirst = { release: () => {} };
    let callCount = 0;

    const extractFn: ExtractConceptsFn = async ({ window }) => {
      callCount += 1;
      for (const seg of window.revisableSegments) {
        processedRevisableIds.add(seg.id);
      }
      if (callCount === 1) {
        await new Promise<void>((resolve) => {
          gateFirst.release = resolve;
        });
      }
      return {
        plan: { domain: "tech", concepts: [] },
        latencyMs: 5,
        provider: "openai-discourse",
        model: "gpt-6-luna",
      };
    };

    const controller = new PipelineController({
      config: DISCOURSE_CONFIG,
      apiKeys: EMPTY_KEYS,
      threshold: 0.34,
      lang: "AUTO",
      knownTerms: [],
      metaPrompt: DEFAULT_META_PROMPT,
      interimCadenceMs: 0,
      extractConceptsFn: extractFn,
      streamGlossFn: async ({ onDone }) => onDone({ text: "", ttftMs: 1, totalMs: 2 }),
    });

    // Segment 1 starts extraction #1 and blocks
    controller.ingestSegment({ id: "s1", rawText: "Turn one about terminal goals.", status: "final", immediate: true });
    await new Promise((r) => setTimeout(r, 10));

    // While extraction #1 is in flight, 5 more final segments arrive (exceeding single-window revisable cap of 2)
    controller.ingestSegment({ id: "s2", rawText: "Turn two about self-preservation.", status: "final", immediate: true });
    controller.ingestSegment({ id: "s3", rawText: "Turn three about goal-content integrity.", status: "final", immediate: true });
    controller.ingestSegment({ id: "s4", rawText: "Turn four about resource acquisition.", status: "final", immediate: true });
    controller.ingestSegment({ id: "s5", rawText: "Turn five about cognitive enhancement.", status: "final", immediate: true });
    controller.ingestSegment({ id: "s6", rawText: "Turn six about mechanistic interpretability.", status: "final", immediate: true });

    gateFirst.release();
    await controller.flush();

    expect(Array.from(processedRevisableIds).sort()).toEqual(["s1", "s2", "s3", "s4", "s5", "s6"]);
    expect(callCount).toBeGreaterThanOrEqual(3);
  });

  it("prevents a stale aborted extraction from clearing inFlightExtraction after reset()", async () => {
    let activeCalls = 0;
    let maxConcurrent = 0;
    const gateFirst = { release: () => {} };
    const gateSecond = { release: () => {} };
    let callCount = 0;

    const extractFn: ExtractConceptsFn = async () => {
      callCount += 1;
      const myCall = callCount;
      activeCalls += 1;
      maxConcurrent = Math.max(maxConcurrent, activeCalls);
      try {
        if (myCall === 1) {
          // Deliberately ignore abort signal to simulate a provider fetch that settles slightly after abort
          await new Promise<void>((resolve) => {
            gateFirst.release = resolve;
          });
        } else if (myCall === 2) {
          await new Promise<void>((resolve) => {
            gateSecond.release = resolve;
          });
        }
        return {
          plan: { domain: "tech", concepts: [] },
          latencyMs: 5,
          provider: "openai-discourse",
          model: "gpt-6-luna",
        };
      } finally {
        activeCalls -= 1;
      }
    };

    const controller = new PipelineController({
      config: DISCOURSE_CONFIG,
      apiKeys: EMPTY_KEYS,
      threshold: 0.34,
      lang: "AUTO",
      knownTerms: [],
      metaPrompt: DEFAULT_META_PROMPT,
      interimCadenceMs: 0,
      extractConceptsFn: extractFn,
      streamGlossFn: async ({ onDone }) => onDone({ text: "", ttftMs: 1, totalMs: 2 }),
    });

    // Start slow extraction #1
    controller.ingestSegment({ id: "old_1", rawText: "Old session sentence.", status: "final", immediate: true });
    await new Promise((r) => setTimeout(r, 10));

    // Reset session and start extraction #2
    controller.reset();
    controller.ingestSegment({ id: "new_1", rawText: "New session sentence.", status: "final", immediate: true });
    await new Promise((r) => setTimeout(r, 10));

    // Settle stale extraction #1 BEFORE extraction #2 finishes
    gateFirst.release();
    await new Promise((r) => setTimeout(r, 10));

    // Enqueue a third update while extraction #2 is still in flight — must NOT run concurrently with #2!
    controller.ingestSegment({ id: "new_2", rawText: "Second new sentence.", status: "final", immediate: true });
    await new Promise((r) => setTimeout(r, 10));
    expect(callCount).toBe(2); // #3 stayed coalesced because extraction #2's inFlightExtraction was preserved!

    gateSecond.release();
    await controller.flush();
    expect(callCount).toBe(3);
    expect(maxConcurrent).toBeLessThanOrEqual(2); // At most stale #1 + active #2; never #2 + #3 together
  });

  it("rejects concepts whose primary evidence points only to a read-only context segment outside revisableSegmentIds", () => {
    let doc = createTranscriptDocument();
    const t0 = 1_700_000_000_000;
    doc = upsertTranscriptSegment(doc, {
      id: "ctx_1",
      rawText: "Earlier we mentioned basis risk.",
      status: "final",
      nowMs: t0,
    }).doc;
    doc = upsertTranscriptSegment(doc, {
      id: "rev_1",
      rawText: "Now we just say hello everyone.",
      status: "final",
      nowMs: t0 + 1000,
    }).doc;

    const reg = createConceptRegistry();
    const applied = applyDiscourseConceptPlan(
      reg,
      doc,
      {
        domain: "finance",
        concepts: [
          {
            existingId: null,
            canonicalEn: "basis risk",
            canonicalZh: "基差风险",
            primaryEvidence: { segmentId: "ctx_1", quote: "basis risk" },
            otherEvidence: [],
            difficulty: "L2",
            salience: "central",
          },
        ],
      },
      {
        revisableSegmentIds: new Set(["rev_1"]),
        knownKeys: new Set(),
        nowMs: t0 + 1100,
      },
    );

    expect(applied.newlyAcceptedConceptIds).toEqual([]);
    expect(applied.state.concepts).toEqual([]);
  });

  it("distinguishes truncated JSON errors from valid explicit abstention in parseDiscourseConceptPlanStrict", () => {
    const empty = parseDiscourseConceptPlanStrict('{"domain":"tech","concepts":[]}');
    expect(empty.domain).toBe("tech");
    expect(empty.concepts).toEqual([]);

    expect(() =>
      parseDiscourseConceptPlanStrict('{"domain":"tech","concepts":[{"canonicalEn":"terminal goal"'),
    ).toThrow(/truncated or malformed JSON/i);
  });

  it("hydrates existing legacy session utterances, glosses, and colors cleanly via seedExternalHistory", async () => {
    const controller = new PipelineController({
      config: DISCOURSE_CONFIG,
      apiKeys: EMPTY_KEYS,
      threshold: 0.34,
      lang: "AUTO",
      knownTerms: [],
      metaPrompt: DEFAULT_META_PROMPT,
      interimCadenceMs: 0,
      extractConceptsFn: async ({ window }) => ({
        plan: {
          domain: "finance",
          concepts: window.revisableSegments.some((s) => s.id === "new_seg")
            ? [
                {
                  existingId: null,
                  canonicalEn: "yield curve",
                  canonicalZh: "收益率曲线",
                  primaryEvidence: { segmentId: "new_seg", quote: "yield curve" },
                  otherEvidence: [],
                  difficulty: "L2",
                  salience: "central",
                },
              ]
            : [],
        },
        latencyMs: 5,
        provider: "openai-discourse",
        model: "gpt-6-luna",
      }),
      streamGlossFn: async ({ onDone }) =>
        onDone({ text: "EN: Bond yield plot.\n中文：债券收益率曲线。", ttftMs: 2, totalMs: 4 }),
    });

    const legacyColors = new Map<string, number>([["basis risk", 3]]);
    controller.seedExternalHistory(
      [
        {
          id: "legacy_1",
          text: "First we covered basis risk.",
          spans: [{ phrase: "basis risk", start: 17, end: 27, depth: 0.72, conf: 0.9, conceptKey: "basis risk" }],
          domain: "finance",
          createdAt: 1_700_000_000_000,
          isPartial: false,
        },
      ],
      [
        {
          id: "gl_legacy_1",
          utteranceId: "legacy_1",
          key: "basis risk",
          phrase: "basis risk",
          context: "First we covered basis risk.",
          domain: "finance",
          depth: 0.72,
          level: "L2",
          lang: "AUTO",
          gloss: "EN: Hedge mismatch risk.\n中文：对冲错配风险。",
          status: "done",
          provider: "openai",
          model: "gpt-6-luna",
          createdAt: 1_700_000_000_000,
        },
      ],
      legacyColors,
    );

    // Ingest a new discourse turn on top of seeded legacy history
    controller.ingestSegment({
      id: "new_seg",
      rawText: "Next let us examine the yield curve.",
      status: "final",
      immediate: true,
    });
    await controller.flush();

    const snap = controller.getSnapshot();
    expect(snap.utterances.map((u) => u.id)).toEqual(["legacy_1", "new_seg"]);
    expect(snap.glosses.map((g) => g.canonicalEn)).toEqual(["yield curve", "basis risk"]);
    expect(snap.phraseColorMap.get("basis risk")).toBe(3);
    expect(snap.phraseColorMap.get("yield curve")).not.toBe(3);
  });

  it("prevents a stale interim extraction returning after ASR finalization from prematurely confirming a concept", async () => {
    const gateInterim = { release: () => {} };
    let callNum = 0;

    const extractFn: ExtractConceptsFn = async ({ window }) => {
      callNum += 1;
      if (callNum === 1) {
        // Extractor saw interim segment and stalls while ASR finalizes it
        expect(window.revisableSegments[0].status).toBe("interim");
        await new Promise<void>((r) => {
          gateInterim.release = r;
        });
        return {
          plan: {
            domain: "tech",
            concepts: [
              {
                existingId: null,
                canonicalEn: "Send",
                canonicalZh: "发送",
                primaryEvidence: { segmentId: "s1", quote: "Send" },
                otherEvidence: [],
                difficulty: "L2",
                salience: "supporting",
              },
            ],
          },
          latencyMs: 5,
          provider: "openai-discourse",
          model: "gpt-6-luna",
        };
      }
      // Second extraction sees final segment and omits "Send"
      expect(window.revisableSegments[0].status).toBe("final");
      return {
        plan: { domain: "tech", concepts: [] },
        latencyMs: 5,
        provider: "openai-discourse",
        model: "gpt-6-luna",
      };
    };

    const controller = new PipelineController({
      config: DISCOURSE_CONFIG,
      apiKeys: EMPTY_KEYS,
      threshold: 0.34,
      lang: "AUTO",
      knownTerms: [],
      metaPrompt: DEFAULT_META_PROMPT,
      interimCadenceMs: 0,
      extractConceptsFn: extractFn,
      streamGlossFn: async ({ onDone }) => onDone({ text: "EN: x\n中文：y", ttftMs: 1, totalMs: 2 }),
    });

    controller.ingestSegment({ id: "s1", rawText: "Send resource acquisition", status: "interim", immediate: true });
    await new Promise((r) => setTimeout(r, 10));

    // ASR finalizes while interim extraction #1 is still in flight
    controller.ingestSegment({ id: "s1", rawText: "Send resource acquisition.", status: "final", immediate: true });
    gateInterim.release();
    await controller.flush();

    expect(callNum).toBe(2);
    expect(controller.getSnapshot().glosses).toEqual([]);
  });

  it("allows a final concept ('machine learning') to replace an overlapping provisional proposal ('learning')", () => {
    let doc = createTranscriptDocument();
    const t0 = 1_700_000_000_000;
    doc = upsertTranscriptSegment(doc, {
      id: "s1",
      rawText: "Modern machine learning relies on gradient descent.",
      status: "interim",
      nowMs: t0,
    }).doc;

    let reg = createConceptRegistry();
    reg = applyDiscourseConceptPlan(
      reg,
      doc,
      {
        domain: "tech",
        concepts: [
          {
            existingId: null,
            canonicalEn: "learning",
            canonicalZh: "学习",
            primaryEvidence: { segmentId: "s1", quote: "learning" },
            otherEvidence: [],
            difficulty: "L2",
            salience: "supporting",
          },
        ],
      },
      {
        revisableSegmentIds: new Set(["s1"]),
        extractedSegmentStatuses: new Map([["s1", "interim"]]),
        knownKeys: new Set(),
        nowMs: t0 + 50,
      },
    ).state;

    // Now segment finalizes and final plan proposes "machine learning" overlapping "learning"
    doc = upsertTranscriptSegment(doc, {
      id: "s1",
      rawText: "Modern machine learning relies on gradient descent.",
      status: "final",
      nowMs: t0 + 100,
    }).doc;

    const appliedFinal = applyDiscourseConceptPlan(
      reg,
      doc,
      {
        domain: "tech",
        concepts: [
          {
            existingId: null,
            canonicalEn: "machine learning",
            canonicalZh: "机器学习",
            primaryEvidence: { segmentId: "s1", quote: "machine learning" },
            otherEvidence: [],
            difficulty: "L2",
            salience: "central",
          },
        ],
      },
      {
        revisableSegmentIds: new Set(["s1"]),
        extractedSegmentStatuses: new Map([["s1", "final"]]),
        knownKeys: new Set(),
        nowMs: t0 + 150,
      },
    );

    expect(appliedFinal.withdrawnConceptIds).toHaveLength(1);
    const projected = projectRegistryToStageState({
      doc,
      registry: appliedFinal.state,
      threshold: 0.34,
      lang: "AUTO",
      knownKeys: new Set(),
    });
    expect(projected.glosses.map((g) => g.canonicalEn)).toEqual(["machine learning"]);
    expect(projected.utterances[0].spans.map((sp) => sp.phrase)).toEqual(["machine learning"]);
  });

  it("drains two 900-char pending final segments exceeding the 1500-char window budget without stranding the earlier one", async () => {
    const processedIds = new Set<string>();
    const gateFirst = { release: () => {} };
    let calls = 0;

    const extractFn: ExtractConceptsFn = async ({ window }) => {
      calls += 1;
      for (const s of window.revisableSegments) processedIds.add(s.id);
      if (calls === 1) {
        await new Promise<void>((r) => {
          gateFirst.release = r;
        });
      }
      return {
        plan: { domain: "tech", concepts: [] },
        latencyMs: 5,
        provider: "openai-discourse",
        model: "gpt-6-luna",
      };
    };

    const controller = new PipelineController({
      config: DISCOURSE_CONFIG,
      apiKeys: EMPTY_KEYS,
      threshold: 0.34,
      lang: "AUTO",
      knownTerms: [],
      metaPrompt: DEFAULT_META_PROMPT,
      interimCadenceMs: 0,
      extractConceptsFn: extractFn,
      streamGlossFn: async ({ onDone }) => onDone({ text: "", ttftMs: 1, totalMs: 2 }),
    });

    const filler = "alpha beta gamma delta epsilon ".repeat(30); // ~930 chars
    controller.ingestSegment({ id: "s0", rawText: "Opening intro.", status: "final", immediate: true });
    await new Promise((r) => setTimeout(r, 10));

    // Two >900-char finalized segments arrive while s0 is in flight (combined >1800 > 1500 char budget)
    controller.ingestSegment({ id: "long_1", rawText: `Long one ${filler}`, status: "final", immediate: true });
    controller.ingestSegment({ id: "long_2", rawText: `Long two ${filler}`, status: "final", immediate: true });

    gateFirst.release();
    await controller.flush();

    expect(Array.from(processedIds).sort()).toEqual(["long_1", "long_2", "s0"]);
  });

  it("resumes interrupted glosses when switching discourse providers and generates missing glosses when lowering threshold after legacy import", async () => {
    let glossLaunches = 0;
    const gateFirstGloss = { release: () => {} };

    const streamGlossFn: StreamConceptGlossFn = async ({ concept, signal, onDone }) => {
      glossLaunches += 1;
      const myLaunch = glossLaunches;
      if (myLaunch === 1) {
        await new Promise<void>((resolve) => {
          gateFirstGloss.release = resolve;
          signal.addEventListener("abort", () => resolve());
        });
        if (signal.aborted) return;
      }
      onDone({
        text: `EN: ${concept.canonicalEn} explained.\n中文：${concept.canonicalZh || concept.canonicalEn} 解释。`,
        ttftMs: 2,
        totalMs: 4,
      });
    };

    const controller = new PipelineController({
      config: DISCOURSE_CONFIG,
      apiKeys: EMPTY_KEYS,
      threshold: 0.34,
      lang: "AUTO",
      knownTerms: [],
      metaPrompt: DEFAULT_META_PROMPT,
      interimCadenceMs: 0,
      extractConceptsFn: async () => ({
        plan: {
          domain: "tech",
          concepts: [
            {
              existingId: null,
              canonicalEn: "terminal goal",
              canonicalZh: "终极目标",
              primaryEvidence: { segmentId: "s1", quote: "terminal goal" },
              otherEvidence: [],
              difficulty: "L2",
              salience: "central",
            },
          ],
        },
        latencyMs: 5,
        provider: "openai-discourse",
        model: "gpt-6-luna",
      }),
      streamGlossFn,
    });

    // 1. Start extraction + slow streaming gloss
    controller.ingestSegment({ id: "s1", rawText: "Define terminal goal.", status: "final", immediate: true });
    await new Promise((r) => setTimeout(r, 15));
    expect(glossLaunches).toBe(1);

    // 2. Switch from openai-discourse to gemini-discourse while gloss #1 is still streaming
    controller.updateOptions({
      config: { ...DISCOURSE_CONFIG, triggerProvider: "gemini-discourse", triggerModel: "gemini-3.6-flash" },
    });
    gateFirstGloss.release();
    await controller.flush();

    // Interrupted gloss MUST have resumed cleanly and finished ("done"), not stayed stuck!
    expect(glossLaunches).toBe(2);
    expect(controller.getSnapshot().glosses[0].status).toBe("done");

    // 3. Seed legacy history with a scored span that had NO gloss (because it was below old threshold 0.8)
    controller.updateOptions({ threshold: 0.8 });
    controller.seedExternalHistory(
      [
        {
          id: "leg_1",
          text: "Discuss reward hacking briefly.",
          spans: [{ phrase: "reward hacking", start: 8, end: 22, depth: 0.65, conf: 0.9, conceptKey: "reward hacking" }],
          domain: "tech",
          createdAt: 1_700_000_000_000,
          isPartial: false,
        },
      ],
      [],
    );
    // Above threshold: not yet glossed
    expect(glossLaunches).toBe(2);

    // Lower threshold to reveal the imported concept — must automatically trigger glossing!
    controller.updateOptions({ threshold: 0.5 });
    await controller.flush();
    expect(glossLaunches).toBe(3);
    const snap = controller.getSnapshot();
    expect(snap.glosses).toHaveLength(1);
    expect(snap.glosses[0].status).toBe("done");
    expect(snap.glosses[0].gloss).toContain("reward hacking");
  });

  it("highlights an established concept when it reappears as primaryEvidence in a later segment", () => {
    let doc = createTranscriptDocument();
    const t0 = 1_700_000_000_000;
    doc = upsertTranscriptSegment(doc, {
      id: "seg_1",
      rawText: "First we define terminal goal.",
      status: "final",
      nowMs: t0,
    }).doc;
    doc = upsertTranscriptSegment(doc, {
      id: "seg_5",
      rawText: "Later we revisit terminal goal again.",
      status: "final",
      nowMs: t0 + 20_000,
    }).doc;

    let reg = createConceptRegistry();
    reg = applyDiscourseConceptPlan(
      reg,
      doc,
      {
        domain: "tech",
        concepts: [
          {
            existingId: null,
            canonicalEn: "terminal goal",
            canonicalZh: "终极目标",
            primaryEvidence: { segmentId: "seg_1", quote: "terminal goal" },
            otherEvidence: [],
            difficulty: "L2",
            salience: "central",
          },
        ],
      },
      { revisableSegmentIds: new Set(["seg_1"]), knownKeys: new Set(), nowMs: t0 + 10 },
    ).state;

    const existingId = reg.concepts[0].id;
    // Later window no longer contains seg_1, so extractor supplies seg_5 as primaryEvidence
    reg = applyDiscourseConceptPlan(
      reg,
      doc,
      {
        domain: "tech",
        concepts: [
          {
            existingId,
            canonicalEn: "terminal goal",
            canonicalZh: "终极目标",
            primaryEvidence: { segmentId: "seg_5", quote: "terminal goal" },
            otherEvidence: [],
            difficulty: "L2",
            salience: "central",
          },
        ],
      },
      { revisableSegmentIds: new Set(["seg_5"]), knownKeys: new Set(), nowMs: t0 + 20_100 },
    ).state;

    const projected = projectRegistryToStageState({
      doc,
      registry: reg,
      threshold: 0.34,
      lang: "AUTO",
      knownKeys: new Set(),
    });
    expect(projected.glosses).toHaveLength(1);
    expect(projected.utterances[0].spans.map((s) => s.phrase)).toEqual(["terminal goal"]);
    expect(projected.utterances[1].spans.map((s) => s.phrase)).toEqual(["terminal goal"]);
  });

  it("attributes completed gloss telemetry and cost to the glosser model that launched the request", async () => {
    const gateGloss = { release: () => {} };
    const events: TelemetryEvent[] = [];

    const controller = new PipelineController({
      config: { ...DISCOURSE_CONFIG, glosserProvider: "openai", glosserModel: "gpt-6-luna" },
      apiKeys: EMPTY_KEYS,
      threshold: 0.34,
      lang: "AUTO",
      knownTerms: [],
      metaPrompt: DEFAULT_META_PROMPT,
      interimCadenceMs: 0,
      extractConceptsFn: async () => ({
        plan: {
          domain: "tech",
          concepts: [
            {
              existingId: null,
              canonicalEn: "basis risk",
              canonicalZh: "基差风险",
              primaryEvidence: { segmentId: "s1", quote: "basis risk" },
              otherEvidence: [],
              difficulty: "L2",
              salience: "central",
            },
          ],
        },
        latencyMs: 5,
        provider: "openai-discourse",
        model: "gpt-6-luna",
      }),
      streamGlossFn: async ({ onDone }) => {
        await new Promise<void>((r) => {
          gateGloss.release = r;
        });
        onDone({
          text: "EN: Hedge mismatch.\n中文：对冲错配。",
          ttftMs: 10,
          totalMs: 40,
          inputTokens: 100,
          outputTokens: 50,
        });
      },
      onTelemetryEvent: (ev) => events.push(ev),
    });

    controller.ingestSegment({ id: "s1", rawText: "Watch out for basis risk.", status: "final", immediate: true });
    await new Promise((r) => setTimeout(r, 15));

    // User switches ONLY the glosser provider/model while the gloss is still in flight
    controller.updateOptions({
      config: { ...DISCOURSE_CONFIG, glosserProvider: "gemini", glosserModel: "gemini-3.6-flash" },
    });

    gateGloss.release();
    await controller.flush();

    const glossEv = events.find((e) => e.kind === "gloss");
    expect(glossEv).toBeDefined();
    expect(glossEv?.provider).toBe("openai");
    expect(glossEv?.model).toBe("gpt-6-luna");
  });

  it("auto-migrates pre-v3 saved localStorage legacy triggers to Architecture E while preserving explicit v3 selections", () => {
    const legacyOai = migratePipelineConfig(
      {
        asrProvider: "gemini",
        asrModel: "gemini-transcribe-live-1",
        triggerProvider: "openai-responses",
        triggerModel: "gpt-5.4-nano",
        glosserProvider: "openai",
        glosserModel: "gpt-6-luna",
      },
      undefined,
    );
    expect(legacyOai.triggerProvider).toBe("openai-discourse");

    const legacyGem = migratePipelineConfig(
      {
        asrProvider: "gemini",
        asrModel: "gemini-transcribe-live-1",
        triggerProvider: "gemini-singlepass",
        triggerModel: "gemini-3.5-flash-lite",
        glosserProvider: "gemini",
        glosserModel: "gemini-3.5-flash-lite",
      },
      2,
    );
    expect(legacyGem.triggerProvider).toBe("gemini-discourse");

    // Deliberate v3 selection of a legacy trigger is respected
    const explicitV3 = migratePipelineConfig(
      {
        asrProvider: "openai",
        asrModel: "gpt-live-transcribe",
        triggerProvider: "openai-responses",
        triggerModel: "gpt-5.4-nano",
        glosserProvider: "openai",
        glosserModel: "gpt-5.4-nano",
      },
      3,
    );
    expect(explicitV3.triggerProvider).toBe("openai-responses");
  });
});

describe("Live Attention Stage — Focal Horizon, Salience Interpolation & Calm Card Bounds", () => {
  it("gives peak opacity, scale, saturation, and tether weight to cards near mid-center and smoothly dissolves older cards upward", () => {
    const stageHeight = 820;

    const focalNewest = computeLiveAttention({
      cardTop: 370,
      cardHeight: 110,
      anchorMidY: 430,
      stageHeight,
      recencyIdx: 0,
    });

    const midOlder = computeLiveAttention({
      cardTop: 200,
      cardHeight: 110,
      anchorMidY: 240,
      stageHeight,
      recencyIdx: 3,
    });

    const nearTopExit = computeLiveAttention({
      cardTop: 52,
      cardHeight: 110,
      anchorMidY: 74,
      stageHeight,
      recencyIdx: 5,
    });

    const hoveredOld = computeLiveAttention({
      cardTop: 52,
      cardHeight: 110,
      anchorMidY: 74,
      stageHeight,
      recencyIdx: 5,
      isActive: true,
    });

    expect(focalNewest.cardOpacity).toBeGreaterThan(0.95);
    expect(focalNewest.cardScale).toBeGreaterThan(1.0);
    expect(focalNewest.cardSaturation).toBeGreaterThan(0.95);
    expect(focalNewest.tetherOpacity).toBeGreaterThan(0.6);

    // Monotonic smooth attenuation as cards recede upward
    expect(midOlder.cardOpacity).toBeLessThan(focalNewest.cardOpacity);
    expect(midOlder.cardOpacity).toBeGreaterThan(nearTopExit.cardOpacity);
    expect(midOlder.cardScale).toBeLessThan(focalNewest.cardScale);
    expect(midOlder.cardSaturation).toBeLessThan(focalNewest.cardSaturation);
    expect(midOlder.tetherWidth).toBeLessThan(focalNewest.tetherWidth);

    // Near top exit dissolves smoothly toward 0
    expect(nearTopExit.cardOpacity).toBeLessThan(0.2);
    expect(nearTopExit.tetherOpacity).toBeLessThan(0.15);

    // Hovering / clicking any visible receding card lifts it back to 100% focus
    expect(hoveredOld.cardOpacity).toBe(1);
    expect(hoveredOld.cardSaturation).toBe(1);
    expect(hoveredOld.tetherOpacity).toBeGreaterThan(0.8);
  });

  it("enforces maxPlacements density cap and keeps all placed cards above the mid-center blank floor", () => {
    const stageHeight = 820;
    const bottomInset = Math.round(stageHeight * 0.34); // 279px blank lower third
    const maxY = stageHeight - bottomInset;

    const items: CalloutAnchorInput[] = Array.from({ length: 10 }, (_, i) => ({
      id: `gl_${i}`,
      key: `term_${i}`,
      anchorRect: {
        left: 520,
        right: 760,
        top: 120 + i * 40,
        bottom: 146 + i * 40,
      },
      cardHeight: 108,
      recencyIdx: i,
      isPinned: false,
      salienceScore: 1.0,
    }));

    const layout = computeSpatialCallouts({
      stageWidth: 1440,
      stageHeight,
      centerRect: { left: 420, right: 1020, top: 60, bottom: 720 },
      items,
      topInset: 48,
      bottomInset,
      maxPlacements: 6,
    });

    expect(layout.spatialMode).toBe(true);
    expect(layout.placements.length).toBeLessThanOrEqual(6);
    expect(layout.overflowKeys.length).toBeGreaterThanOrEqual(4);
    for (const p of layout.placements) {
      expect(p.y + p.height).toBeLessThanOrEqual(maxY + 1);
    }
  });
});
