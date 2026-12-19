import { describe, expect, it } from "vitest";
import {
  decodeJargonSpans,
  filterSpansForThreshold,
  MetaspaceBpeTokenizer,
  type TokenizerJson,
} from "../src/lib/glosstrigger";
import {
  aggregateTelemetry,
  estimateAudioCostUsd,
  estimateTokenCostUsd,
} from "../src/lib/pricing";
import { parseGeminiSseLine } from "../src/lib/providers/gemini";
import { migratePipelineConfig, migrateStoredThreshold } from "../src/lib/storage";
import { extractTermsMock } from "../src/lib/providers/mock";
import {
  buildOpenAIChatBody,
  buildOpenAIResponsesBody,
  parseOpenAIResponsesSseLine,
  parseOpenAISseLine,
} from "../src/lib/providers/openai";
import {
  buildOpenAIDecisionsBody,
  parseOpenAIDecisionsResponse,
  proposeDecisionCandidates,
} from "../src/lib/providers/openaiDecisions";
import {
  computeLiveBarTarget,
  normalizeAudioLevel,
  sampleRingInterpolated,
} from "../src/components/LiveWaveformBar";
import { tokenizeForWave } from "../src/components/TranscriptPane";
import {
  computeAppearCharFrame,
  computeDisappearCharFrame,
  morphGlyph,
  scheduleUtteranceWaveBirths,
  WAVE_APPEAR_DURATION_MS,
  WAVE_DISAPPEAR_TOTAL_MS,
} from "../src/lib/textWave";
import { downsampleToRate } from "../src/lib/providers/audioCapture";
import {
  buildOpenAIRealtimeSessionUpdate,
  createRealtimeVadState,
  evaluateRealtimeVadStep,
  parseOpenAIRealtimeEvent,
  resolveOpenAIRealtimeTarget,
} from "../src/lib/providers/openaiRealtime";
import {
  buildGeminiLiveSetupPayload,
  mergeLiveTranscriptChunk,
  parseGeminiLiveServerMessage,
  resolveGeminiLiveTarget,
} from "../src/lib/providers/geminiLive";
import {
  extractReadyRollingClause,
  relocateAndMergeSpans,
} from "../src/lib/rollingScanner";
import {
  assignWorkersToTargets,
  createPhysicalWorker,
  nearestWallX,
  stepPhysicalWorker,
} from "../src/lib/workerPhysics";
import {
  buildConnectorPath,
  computeScrollViewportFade,
  computeSpatialCallouts,
  groupUtterancesIntoParagraphs,
  resolveColumnVerticalPositions,
  selectPresentWindow,
  stepInterpolatedPlacements,
} from "../src/lib/spatialCallouts";
import {
  buildFiveParagraphTechDemo,
  buildLongTechDemo,
  computeDemoChunkDelayMs,
  splitBilingualTextIntoChunks,
} from "../src/lib/demoFixtures";
import {
  buildGlosserSystemPrompt,
  buildGlossUserPrompt,
  buildSinglePassSystemPrompt,
  buildSinglePassUserPrompt,
  buildTriggerSystemPrompt,
  consumeStreamingJsonObjects,
  detectEffectiveLang,
  foldTraditionalToSimplified,
  parseBilingualGloss,
  parseCloudTriggerJson,
  parseSinglePassObject,
  resolveMetaPrompt,
} from "../src/lib/providers/prompts";
import { tokenizeStreamingSteps } from "../src/lib/providers/simulator";
import { levelFromThreshold, normalizePhraseKey, sensitivityFromThreshold } from "../src/types";

describe("OpenAI & Gemini SSE parsers", () => {
  it("parses OpenAI streaming delta, usage, and [DONE]", () => {
    expect(
      parseOpenAISseLine('data: {"choices":[{"delta":{"content":"KV cache "}}]}'),
    ).toEqual({ delta: "KV cache ", inputTokens: undefined, outputTokens: undefined });

    expect(
      parseOpenAISseLine('data: {"choices":[],"usage":{"prompt_tokens":142,"completion_tokens":28}}'),
    ).toEqual({ delta: undefined, inputTokens: 142, outputTokens: 28 });

    expect(parseOpenAISseLine("data: [DONE]")).toEqual({ done: true });
    expect(parseOpenAISseLine(": keep-alive")).toEqual({});
  });

  it("parses Gemini alt=sse streaming chunks & usageMetadata", () => {
    expect(
      parseGeminiSseLine(
        'data: {"candidates":[{"content":{"parts":[{"text":"internal thought","thought":true},{"text":"缓存注意力键值"}]}}],"usageMetadata":{"promptTokenCount":120,"candidatesTokenCount":14}}',
      ),
    ).toEqual({
      delta: "缓存注意力键值",
      inputTokens: 120,
      outputTokens: 14,
    });
    expect(parseGeminiSseLine("event: message")).toEqual({});

    const migrated = migratePipelineConfig({
      asrProvider: "gemini",
      asrModel: "gemini-2.5-flash-lite",
      triggerProvider: "gemini",
      triggerModel: "gemini-2.5-flash",
      glosserProvider: "gemini",
      glosserModel: "gemini-2.5-flash-lite",
    });
    expect(migrated.asrModel).toBe("gemini-3.5-flash-lite");
    expect(migrated.triggerModel).toBe("gemini-3.5-flash-lite");
    expect(migrated.glosserModel).toBe("gemini-3.5-flash-lite");

    const migratedOpenAI = migratePipelineConfig({
      asrProvider: "openai",
      asrModel: "gpt-4o-mini-transcribe",
      triggerProvider: "openai",
      triggerModel: "gpt-4.1-nano",
      glosserProvider: "openai",
      glosserModel: "gpt-4.1-mini",
    });
    expect(migratedOpenAI.asrModel).toBe("gpt-live-transcribe");
    expect(migratedOpenAI.triggerModel).toBe("gpt-6-luna");
    expect(migratedOpenAI.glosserModel).toBe("gpt-5.4-nano");
  });

  it("builds low-TTFT reasoning_effort=none bodies for GPT-6 / GPT-5.4 and parses OpenAI Realtime WS events", () => {
    const lunaBody = buildOpenAIChatBody({
      model: "gpt-6-luna",
      stream: true,
      maxOutputTokens: 140,
      temperature: 0.2,
      messages: [{ role: "user", content: "Explain KV cache" }],
    });
    expect(lunaBody.reasoning_effort).toBe("none");
    expect(lunaBody.max_completion_tokens).toBe(140);
    expect(lunaBody.max_tokens).toBeUndefined();
    expect(lunaBody.temperature).toBeUndefined();

    expect(
      parseOpenAIRealtimeEvent(
        JSON.stringify({
          type: "conversation.item.input_audio_transcription.delta",
          item_id: "item_1",
          delta: "KV cache ",
        }),
      ),
    ).toEqual({ kind: "delta", itemId: "item_1", delta: "KV cache " });

    expect(
      parseOpenAIRealtimeEvent(
        JSON.stringify({
          type: "conversation.item.input_audio_transcription.completed",
          item_id: "item_1",
          transcript: "我们把 KV cache 量化到 INT4。",
        }),
      ),
    ).toEqual({
      kind: "completed",
      itemId: "item_1",
      transcript: "我们把 KV cache 量化到 INT4。",
    });

    expect(
      parseOpenAIRealtimeEvent(
        JSON.stringify({ type: "error", error: { message: "Invalid API key" } }),
      ),
    ).toEqual({ kind: "error", message: "Invalid API key" });

    expect(
      resolveOpenAIRealtimeTarget({
        baseUrl: "/__gloss_proxy/openai/v1",
        apiKey: "",
        locationProtocol: "http:",
        locationHost: "localhost:5173",
      }),
    ).toEqual({ url: "ws://localhost:5173/__gloss_proxy/openai-realtime", protocols: undefined });

    expect(
      resolveOpenAIRealtimeTarget({
        baseUrl: "https://api.openai.com/v1",
        apiKey: "sk-test",
      }),
    ).toEqual({
      url: "wss://api.openai.com/v1/realtime?intent=transcription",
      protocols: ["realtime", "openai-insecure-api-key.sk-test"],
    });

    // Native 2026 gpt-live-transcribe session config (languages[], delay=low, near_field noise reduction)
    const fullUpdate = buildOpenAIRealtimeSessionUpdate("gpt-live-transcribe", false) as {
      type: string;
      session: {
        audio: {
          input: {
            noise_reduction?: { type: string };
            transcription: {
              model: string;
              languages?: string[];
              delay?: string;
              language?: string;
            };
            turn_detection: null;
          };
        };
      };
    };
    expect(fullUpdate.type).toBe("session.update");
    expect(fullUpdate.session.audio.input.noise_reduction).toEqual({ type: "near_field" });
    expect(fullUpdate.session.audio.input.transcription.languages).toEqual(["en", "zh-cn"]);
    expect(fullUpdate.session.audio.input.transcription.language).toBeUndefined();
    expect(fullUpdate.session.audio.input.transcription.delay).toBe("low");
    expect(fullUpdate.session.audio.input.turn_detection).toBeNull();

    const fallbackUpdate = buildOpenAIRealtimeSessionUpdate("gpt-live-transcribe", true) as {
      session: { audio: { input: { noise_reduction?: unknown; transcription: { languages?: unknown; delay?: unknown } } } };
    };
    expect(fallbackUpdate.session.audio.input.noise_reduction).toBeUndefined();
    expect(fallbackUpdate.session.audio.input.transcription.languages).toBeUndefined();
    expect(fallbackUpdate.session.audio.input.transcription.delay).toBeUndefined();
  });

  it("builds Gemini Live (gemini-transcribe-live-1) WS targets, setup payloads, and transcript chunk merges", () => {
    expect(
      resolveGeminiLiveTarget({
        baseUrl: "/__gloss_proxy/gemini/v1beta",
        apiKey: "",
        locationProtocol: "http:",
        locationHost: "localhost:5173",
      }),
    ).toBe("ws://localhost:5173/__gloss_proxy/gemini-live");

    expect(
      resolveGeminiLiveTarget({
        baseUrl: "https://generativelanguage.googleapis.com/v1beta",
        apiKey: "AIza-test",
      }),
    ).toBe(
      "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=AIza-test",
    );

    const setup = buildGeminiLiveSetupPayload("gemini-transcribe-live-1") as {
      setup: {
        model: string;
        generationConfig: { responseModalities: string[] };
        inputAudioTranscription: { languageCodes?: string[] };
      };
    };
    expect(setup.setup.model).toBe("models/gemini-transcribe-live-1");
    expect(setup.setup.generationConfig.responseModalities).toEqual(["TEXT"]);
    expect(setup.setup.inputAudioTranscription).toEqual({ languageCodes: ["en-US", "zh-CN"] });

    expect(parseGeminiLiveServerMessage(JSON.stringify({ setupComplete: {} }))).toEqual({
      kind: "setup_complete",
    });
    expect(
      parseGeminiLiveServerMessage(
        JSON.stringify({
          serverContent: { inputTranscription: { text: "ergodicity 就是", finished: false } },
        }),
      ),
    ).toEqual({ kind: "transcript", text: "ergodicity 就是", isFinal: false });
    expect(
      parseGeminiLiveServerMessage(
        JSON.stringify({
          serverContent: {
            modelTurn: { parts: [{ text: "basis risk " }, { text: "和久期错配" }] },
            turnComplete: true,
          },
        }),
      ),
    ).toEqual({ kind: "transcript", text: "basis risk 和久期错配", isFinal: true });
    expect(
      parseGeminiLiveServerMessage(JSON.stringify({ serverContent: { turnComplete: true } })),
    ).toEqual({ kind: "turn_complete" });
    expect(
      parseGeminiLiveServerMessage(JSON.stringify({ error: { message: "Bad key" } })),
    ).toEqual({ kind: "error", message: "Bad key" });

    // Cumulative replacement vs delta append vs CJK spacing
    expect(mergeLiveTranscriptChunk("So ergodicity", "So ergodicity is like")).toBe(
      "So ergodicity is like",
    );
    expect(mergeLiveTranscriptChunk("So ergodicity", "is like")).toBe("So ergodicity is like");
    expect(mergeLiveTranscriptChunk("我们看", "标准差")).toBe("我们看标准差");
    expect(mergeLiveTranscriptChunk("KV cache", "KV cache")).toBe("KV cache");
  });

  it("extracts continuous non-blocking rolling clauses and relocates async spans onto growing live text", () => {
    // 1) Punctuation boundary triggers immediately once >= 10 non-space chars arrive
    const s1 = extractReadyRollingClause({
      fullText: "Okay,",
      scannedOffset: 0,
      lastScanAtMs: 0,
      nowMs: 1000,
      isFinal: false,
    });
    expect(s1).toBeNull(); // too short to burn a cloud call

    // Ignores decimal points like "3.14"
    const decimal = extractReadyRollingClause({
      fullText: "Pi is roughly 3.14159",
      scannedOffset: 0,
      lastScanAtMs: 900,
      nowMs: 1000,
      isFinal: false,
    });
    expect(decimal).toBeNull();

    const punc = extractReadyRollingClause({
      fullText: "Today we discuss ergodicity, and how Russian Roulette differs",
      scannedOffset: 0,
      lastScanAtMs: 0,
      nowMs: 1000,
      isFinal: false,
    });
    expect(punc).toEqual({
      start: 0,
      end: 28,
      text: "Today we discuss ergodicity,",
      reason: "punctuation",
    });

    // 2) Unpunctuated continuous monologue slices cleanly at a safe boundary leaving a 4-char tail
    const mono =
      "So instrumental convergence comes out of effective altruism and AI alignment research";
    const rolling = extractReadyRollingClause({
      fullText: mono,
      scannedOffset: 0,
      lastScanAtMs: 0,
      nowMs: 2000,
      isFinal: false,
    });
    expect(rolling?.reason).toBe("rolling_window");
    expect(rolling?.start).toBe(0);
    expect(rolling!.end).toBeLessThanOrEqual(mono.length - 4);
    expect(mono.slice(rolling!.start, rolling!.end)).toBe(rolling!.text);

    // 3) Final flushes only the remaining unscanned tail
    const tail = extractReadyRollingClause({
      fullText: mono,
      scannedOffset: rolling!.end,
      lastScanAtMs: 2000,
      nowMs: 2300,
      isFinal: true,
    });
    expect(tail?.reason).toBe("final");
    expect(tail?.text).toBe(mono.slice(rolling!.end).trim());

    // 4) Async span relocation handles exact offsets, shifted ASR revisions, and overlap deduplication
    const liveParagraph =
      "Well, today we discuss ergodicity, and also basis risk in interest rate swaps.";
    const initialSpans = relocateAndMergeSpans(liveParagraph, [], 0, [
      { phrase: "ergodicity", start: 17, end: 27, depth: 0.72, conf: 0.9 },
    ]);
    expect(initialSpans).toHaveLength(1);
    expect(liveParagraph.slice(initialSpans[0].start, initialSpans[0].end)).toBe("ergodicity");

    const merged = relocateAndMergeSpans(liveParagraph, initialSpans, 35, [
      { phrase: "basis risk", start: 9, end: 19, depth: 0.78, conf: 0.92 },
      // Overlapping duplicate should be ignored
      { phrase: "ergodicity", start: -12, end: -2, depth: 0.6, conf: 0.8 },
    ]);
    expect(merged.map((s) => s.phrase)).toEqual(["ergodicity", "basis risk"]);
    for (const sp of merged) {
      expect(liveParagraph.slice(sp.start, sp.end)).toBe(sp.phrase);
    }
  });

  it("holds continuous speech across quiet syllables and commits only on real pauses (adaptive VAD + fractional resampler)", () => {
    // 44.1kHz -> 24kHz constant signal preserves amplitude without sample-count jitter
    const dc44k = new Float32Array(441).fill(0.5);
    const down24k = downsampleToRate(dc44k, 44100, 24000);
    expect(down24k.length).toBe(240);
    for (let i = 0; i < down24k.length; i++) {
      expect(down24k[i]).toBeCloseTo(0.5, 5);
    }

    let state = createRealtimeVadState();
    const frameMs = 40;
    const frameSamples = 960; // 40ms @ 24kHz

    // Idle room hum buffers pre-roll and adapts noise floor
    for (let i = 0; i < 5; i++) {
      const r = evaluateRealtimeVadStep({ state, rms: 0.004, frameMs, frameSamples });
      expect(r.action).toBe("buffer_preroll");
      state = r.next;
    }

    // Speech onset triggers start_speech
    const onset = evaluateRealtimeVadStep({ state, rms: 0.03, frameMs, frameSamples });
    expect(onset.action).toBe("start_speech");
    state = onset.next;

    // 5 seconds of speech including soft consonant dips (0.008) & brief 400ms hesitation MUST NOT chop mid-sentence
    for (let i = 0; i < 115; i++) {
      const rms = i % 15 === 0 ? 0.008 : 0.025;
      const r = evaluateRealtimeVadStep({ state, rms, frameMs, frameSamples });
      expect(r.action).toBe("append");
      state = r.next;
    }
    // 400ms (10 frames) brief mid-clause pause does NOT commit prematurely
    for (let i = 0; i < 10; i++) {
      const r = evaluateRealtimeVadStep({ state, rms: 0.002, frameMs, frameSamples });
      expect(r.action).toBe("append");
      state = r.next;
    }

    // Continuing silence past 760ms commits cleanly on the real sentence pause
    let committed = false;
    for (let i = 0; i < 12; i++) {
      const r = evaluateRealtimeVadStep({ state, rms: 0.002, frameMs, frameSamples });
      state = r.next;
      if (r.action === "append_and_commit") {
        committed = true;
        break;
      }
    }
    expect(committed).toBe(true);
    expect(state.hasSpeech).toBe(false);

    // When live delta already ends with sentence punctuation, 360ms pause commits cleanly
    state = createRealtimeVadState();
    state = evaluateRealtimeVadStep({ state, rms: 0.03, frameMs, frameSamples }).next;
    for (let i = 0; i < 26; i++) {
      state = evaluateRealtimeVadStep({ state, rms: 0.025, frameMs, frameSamples }).next;
    }
    let punctCommitted = false;
    for (let i = 0; i < 10; i++) {
      const r = evaluateRealtimeVadStep({
        state,
        rms: 0.002,
        frameMs,
        frameSamples,
        latestDeltaText: "Make more paperclips.",
      });
      state = r.next;
      if (r.action === "append_and_commit") {
        punctCommitted = true;
        break;
      }
    }
    expect(punctCommitted).toBe(true);

    // Perceptual audio waveform meter suppresses room hum and rises monotonically across speech levels
    expect(normalizeAudioLevel(0)).toBe(0);
    expect(normalizeAudioLevel(0.002)).toBe(0);
    const soft = normalizeAudioLevel(0.015);
    const medium = normalizeAudioLevel(0.05);
    const loud = normalizeAudioLevel(0.22);
    expect(soft).toBeGreaterThan(0.1);
    expect(medium).toBeGreaterThan(soft);
    expect(loud).toBeGreaterThan(medium);
    expect(normalizeAudioLevel(2.5)).toBeLessThanOrEqual(1);

    // Sub-frame staggered ring-buffer interpolation & live vertical wave targets
    const ring = new Float32Array([0.1, 0.3, 0.7, 0.9]);
    expect(sampleRingInterpolated(ring, 3, 0)).toBeCloseTo(0.9, 5);
    expect(sampleRingInterpolated(ring, 3, 0.5)).toBeCloseTo(0.8, 5);
    expect(sampleRingInterpolated(ring, 3, 1.5)).toBeCloseTo(0.5, 5);
    const liveHead = computeLiveBarTarget({
      delayedAmp: 0.2,
      liveAmp: 0.8,
      bandEnergy: 0.9,
      distFromHead: 0,
      visibleBars: 48,
      phaseRad: 1.2,
      isVoiced: true,
    });
    const idleBar = computeLiveBarTarget({
      delayedAmp: 0,
      liveAmp: 0,
      bandEnergy: 0,
      distFromHead: 20,
      visibleBars: 48,
      phaseRad: 1.2,
      isVoiced: false,
    });
    expect(liveHead).toBeGreaterThan(0.7);
    expect(idleBar).toBeGreaterThan(0.03);
    expect(idleBar).toBeLessThan(0.12);
  });
});

describe("Prompt helpers & cloud JSON trigger parser", () => {
  it("detects bilingual effective language cleanly", () => {
    expect(detectEffectiveLang("ZH", "Pure English sentence")).toBe("ZH");
    expect(detectEffectiveLang("EN", "纯中文技术句子")).toBe("EN");
    expect(detectEffectiveLang("AUTO", "我们把 KV cache 做了一个 INT4 quantization。")).toBe("ZH");
    expect(detectEffectiveLang("AUTO", "We use speculative decoding to cut tail latency.")).toBe("EN");

    const bilingualPrompt = buildGlossUserPrompt({
      phrase: "KV cache",
      context: "我们把 KV cache 做了一个 INT4 quantization。",
      domain: "tech",
      level: "L1",
      lang: "AUTO",
    });
    expect(bilingualPrompt).toContain("EN:");
    expect(bilingualPrompt).toContain("ZH:");

    expect(
      parseBilingualGloss(
        "EN: Cached attention key/value tensors from prior tokens.\nZH: 推理时缓存历史词元的键值向量以加速解码。",
      ),
    ).toEqual({
      en: "Cached attention key/value tensors from prior tokens.",
      zh: "推理时缓存历史词元的键值向量以加速解码。",
      isBilingual: true,
    });

    // Partial streaming state (EN streaming before ZH arrives)
    expect(parseBilingualGloss("EN: Cached attention key/value")).toEqual({
      en: "Cached attention key/value",
      zh: "",
      isBilingual: true,
    });

    // Monolingual fallback
    expect(parseBilingualGloss("Plain single-language explanation.")).toEqual({
      en: "",
      zh: "",
      isBilingual: false,
    });
  });

  it("extracts verbatim non-overlapping spans from fenced JSON", () => {
    const utt = "这个 distributed lock 导致了明显的 tail latency，咖啡厅 yield 很稳。";
    const raw =
      '```json\n{"domain":"tech","spans":[{"phrase":"distributed lock","depth":0.74},{"phrase":"tail latency","depth":0.78}]}\n```';
    const parsed = parseCloudTriggerJson(raw, utt);
    expect(parsed.domain).toBe("tech");
    expect(parsed.spans.map((s) => s.phrase)).toEqual(["distributed lock", "tail latency"]);
    expect(utt.slice(parsed.spans[0].start, parsed.spans[0].end)).toBe("distributed lock");
    expect(utt.slice(parsed.spans[1].start, parsed.spans[1].end)).toBe("tail latency");
  });

  it("parses OpenAI Responses API SSE events and builds stateful low-TTFT request bodies", () => {
    const body = buildOpenAIResponsesBody({
      model: "gpt-5.4-nano",
      instructions: "System prompt",
      input: "Utterance: test",
      maxOutputTokens: 420,
      previousResponseId: "resp_abc123",
    });
    expect(body.model).toBe("gpt-5.4-nano");
    expect(body.stream).toBe(true);
    expect(body.store).toBe(true);
    expect(body.previous_response_id).toBe("resp_abc123");
    expect(body.reasoning).toEqual({ effort: "none" });
    expect(body.max_output_tokens).toBe(420);

    expect(
      parseOpenAIResponsesSseLine(
        'data: {"type":"response.created","response":{"id":"resp_001"}}',
      ),
    ).toEqual({ responseId: "resp_001" });

    expect(
      parseOpenAIResponsesSseLine(
        'data: {"type":"response.output_text.delta","delta":"{\\"domain\\":\\"science\\"}\\n"}',
      ),
    ).toEqual({ delta: '{"domain":"science"}\n' });

    expect(
      parseOpenAIResponsesSseLine(
        'data: {"type":"response.completed","response":{"id":"resp_001","usage":{"input_tokens":210,"output_tokens":95}}}',
      ),
    ).toEqual({ done: true, responseId: "resp_001", inputTokens: 210, outputTokens: 95 });

    expect(
      parseOpenAIResponsesSseLine(
        'data: {"type":"response.failed","response":{"error":{"message":"Context expired"}}}',
      ),
    ).toEqual({ done: true, errorMessage: "Context expired" });
  });

  it("incrementally streams NDJSON single-pass glosses and catches glued EN/ZH ASR terms", () => {
    const noisyAsr =
      "Hey everyone, concept of标准差 and median The mean and dispersion of Various effects.";
    const prompt = buildSinglePassUserPrompt({
      utterance: noisyAsr,
      recentContext: ["Today we cover basic probability."],
      skipTerms: ["statistics"],
      level: "L1",
      lang: "AUTO",
    });
    expect(prompt).toContain("Recent talk:");
    expect(prompt).toContain("Skip");
    expect(prompt).toContain("BOTH");

    const chunks = [
      '{"domain":"sci',
      'ence"}\n{"phrase":"标准差","depth":0.52,"en":"How far values spread around the average.","zh":"衡量数据偏离平均值的离散程度。"}\n{"phrase":"medi',
      'an","depth":0.40,"en":"The middle value in a sorted dataset.","zh":"排序后位于正中间的数值。"}\n{"phrase":"mean","depth":0.38,"en":"Arithmetic average of all values.","zh":"所有数值的算术平均数。"}\n{"phrase":"dispersion","depth":0.49,"en":"How widely values are spread out.","zh":"数据分布的离散范围。"}',
    ];

    let buf = "";
    const occupied: [number, number][] = [];
    const domains: string[] = [];
    const items: ReturnType<typeof parseSinglePassObject>["item"][] = [];

    for (const c of chunks) {
      buf += c;
      const { objects, remainder } = consumeStreamingJsonObjects(buf);
      buf = remainder;
      for (const obj of objects) {
        const parsed = parseSinglePassObject(obj, noisyAsr, occupied, "AUTO");
        if (parsed.domain) domains.push(parsed.domain);
        if (parsed.item) items.push(parsed.item);
      }
    }

    expect(domains).toEqual(["science"]);
    expect(items.map((it) => it?.span.phrase)).toEqual([
      "标准差",
      "median",
      "mean",
      "dispersion",
    ]);
    // Verify exact UTF-16 verbatim slices even when glued ("of标准差")
    for (const it of items) {
      expect(it).toBeDefined();
      if (!it) continue;
      expect(noisyAsr.slice(it.span.start, it.span.end)).toBe(it.span.phrase);
      expect(it.formattedGloss).toContain("EN: ");
      expect(it.formattedGloss).toContain("\nZH: ");
    }

    const migratedSinglePass = migratePipelineConfig(
      {
        asrProvider: "openai",
        asrModel: "gpt-live-transcribe",
        triggerProvider: "openai-responses",
        triggerModel: "gpt-4.1-mini",
        glosserProvider: "openai",
        glosserModel: "gpt-5.4-nano",
      },
      3,
    );
    expect(migratedSinglePass.triggerProvider).toBe("openai-responses");
    expect(migratedSinglePass.triggerModel).toBe("gpt-5.4-nano");
  });

  it("matches Traditional/Simplified variants 1-to-1 and preserves ASR homophone canonical corrections", () => {
    const tradSample = "another concept called 標準差 and the观众危机分, which is a field in math.";
    expect(foldTraditionalToSimplified(tradSample).length).toBe(tradSample.length);
    expect(foldTraditionalToSimplified("標準差與微積分")).toBe("标准差与微积分");

    const occupied: [number, number][] = [];
    // Model returns Simplified "标准差" even though ASR wrote Traditional "標準差"
    const sd = parseSinglePassObject(
      {
        phrase: "标准差",
        depth: 0.52,
        en: "Measures how spread out values are around the mean.",
        zh: "衡量数据相对平均值的离散程度。",
      },
      tradSample,
      occupied,
      "AUTO",
    );
    expect(sd.item?.span.phrase).toBe("標準差");
    expect(tradSample.slice(sd.item!.span.start, sd.item!.span.end)).toBe("標準差");
    expect(sd.item?.canonicalPhrase).toBeUndefined();

    // ASR homophone "危机分" -> canonical "微积分 (Calculus)"
    const calc = parseSinglePassObject(
      {
        phrase: "危机分",
        canonical: "微积分 (Calculus)",
        depth: 0.48,
        en: "Branch of mathematics studying continuous change via derivatives and integrals.",
        zh: "通过导数与积分研究函数连续变化的数学分支。",
      },
      tradSample,
      occupied,
      "AUTO",
    );
    expect(calc.item?.span.phrase).toBe("危机分");
    expect(tradSample.slice(calc.item!.span.start, calc.item!.span.end)).toBe("危机分");
    expect(calc.item?.canonicalPhrase).toBe("微积分 (Calculus)");
  });

  it("proposes bilingual EN/ZH candidates, builds valid /v1/decisions bodies, and resolves overlaps cleanly", () => {
    const sample =
      "Hey everyone, concept of标准差 and standard deviation, median, mean, and dispersion of Various effects.";
    const cands = proposeDecisionCandidates(sample);
    const phrases = cands.map((c) => c.phrase);
    expect(phrases).toContain("标准差");
    expect(phrases).toContain("standard deviation");
    expect(phrases).toContain("median");
    expect(phrases).toContain("mean");
    expect(phrases).toContain("dispersion");

    const body = buildOpenAIDecisionsBody({ text: sample, candidates: cands, model: "gpt-6-luna" });
    expect(body.model).toBe("gpt-6-luna");
    expect(Array.isArray(body.questions)).toBe(true);
    const qs = body.questions as Array<{ name: string; type: string; levels?: Array<{ label: string }> }>;
    expect(qs[0].name).toBe("domain");
    expect(qs[0].type).toBe("choice");
    expect(qs[1].type).toBe("score");
    expect(qs[1].levels?.[0].label).toBe("none");

    // Simulate real /v1/decisions probabilities (including overlapping "standard" + "standard deviation")
    const answers = [
      { type: "choice", name: "domain", choice: "science" },
      ...cands.map((c, idx) => {
        if (c.phrase === "标准差" || c.phrase === "standard deviation" || c.phrase === "dispersion") {
          return {
            type: "score",
            name: `c_${idx}`,
            score: 1.64,
            probabilities: [
              { value: 0, label: "none", probability: 0.05 },
              { value: 1, label: "L1", probability: 0.27 },
              { value: 2, label: "L2", probability: 0.66 },
              { value: 3, label: "L3", probability: 0.02 },
            ],
          };
        }
        if (c.phrase === "standard" || c.phrase === "deviation") {
          // Lower-confidence sub-word overlapping "standard deviation"
          return {
            type: "score",
            name: `c_${idx}`,
            score: 1.0,
            probabilities: [
              { value: 0, label: "none", probability: 0.35 },
              { value: 1, label: "L1", probability: 0.55 },
              { value: 2, label: "L2", probability: 0.1 },
              { value: 3, label: "L3", probability: 0.0 },
            ],
          };
        }
        if (c.phrase === "median" || c.phrase === "mean") {
          return {
            type: "score",
            name: `c_${idx}`,
            score: 0.92,
            probabilities: [
              { value: 0, label: "none", probability: 0.12 },
              { value: 1, label: "L1", probability: 0.84 },
              { value: 2, label: "L2", probability: 0.03 },
              { value: 3, label: "L3", probability: 0.01 },
            ],
          };
        }
        return {
          type: "score",
          name: `c_${idx}`,
          score: 0.11,
          probabilities: [
            { value: 0, label: "none", probability: 0.9 },
            { value: 1, label: "L1", probability: 0.09 },
            { value: 2, label: "L2", probability: 0.01 },
            { value: 3, label: "L3", probability: 0.0 },
          ],
        };
      }),
    ];

    const parsed = parseOpenAIDecisionsResponse(
      { model: "gpt-6-luna", answers, usage: { input_tokens: 920, output_tokens: 0 } },
      cands,
    );
    expect(parsed.domain).toBe("science");
    expect(parsed.outputTokens).toBe(0);
    // "standard deviation" must win over partial "standard" / "deviation"; "Various effects" rejected
    expect(parsed.spans.map((s) => s.phrase)).toEqual([
      "标准差",
      "standard deviation",
      "median",
      "mean",
      "dispersion",
    ]);
    // Verify L1 terms land in L1 depth zone (<0.48) and L2 terms land in L2 zone (>=0.50)
    const meanSpan = parsed.spans.find((s) => s.phrase === "mean")!;
    const sdSpan = parsed.spans.find((s) => s.phrase === "标准差")!;
    expect(meanSpan.depth).toBeLessThan(0.48);
    expect(sdSpan.depth).toBeGreaterThan(0.5);
  });

  it("adapts prompts, Decisions rubrics, and phrasal-verb candidates for Meta-Prompt modes", () => {
    const l2Meta = {
      modeId: "language-learning" as const,
      customPrompt: "Include pinyin for Chinese idioms and focus on spoken idioms.",
    };
    const resolved = resolveMetaPrompt(l2Meta);
    expect(resolved.preset.id).toBe("language-learning");

    const glosserSys = buildGlosserSystemPrompt(l2Meta);
    const triggerSys = buildTriggerSystemPrompt(l2Meta);
    const singlePassSys = buildSinglePassSystemPrompt(l2Meta);
    expect(glosserSys).toContain("Language Learning (L2)");
    expect(glosserSys).toContain("pinyin");
    expect(triggerSys).toContain("phrasal verbs");
    expect(triggerSys).toContain("Include pinyin for Chinese idioms");
    expect(singlePassSys).toContain("Include pinyin for Chinese idioms");

    // In Language Learning mode, phrasal verbs & multi-word idioms must be proposed as candidates
    const l2Sentence =
      "We shouldn't give up or cut corners, and never take for granted what we come up with — avoid 画蛇添足.";
    const l2Cands = proposeDecisionCandidates(l2Sentence, 40, l2Meta);
    const l2Phrases = l2Cands.map((c) => c.phrase.toLowerCase());
    expect(l2Phrases).toContain("give up");
    expect(l2Phrases).toContain("cut corners");
    expect(l2Phrases).toContain("take for granted");
    expect(l2Phrases).toContain("come up with");
    expect(l2Phrases).toContain("画蛇添足");

    const l2Body = buildOpenAIDecisionsBody({
      text: l2Sentence,
      candidates: l2Cands,
      model: "gpt-6-luna",
      metaPrompt: l2Meta,
    });
    const qs = l2Body.questions as Array<{
      name: string;
      instructions: string;
      levels?: Array<{ label: string; description: string }>;
    }>;
    expect(qs[1].instructions).toContain("second-language learner");
    expect(qs[1].instructions).toContain("Include pinyin for Chinese idioms");
    expect(qs[1].levels?.[1].description).toContain("B1/B2");

    // Empty Custom mode must safely fall back to Technical & Ideas so Decisions never gets a blank rubric
    const emptyCustom = { modeId: "custom" as const, customPrompt: "   " };
    const resolvedEmpty = resolveMetaPrompt(emptyCustom);
    expect(resolvedEmpty.preset.id).toBe("technical");
    expect(resolvedEmpty.fellBackFromEmptyCustom).toBe(true);

    const financeUtt =
      "这笔利率互换存在明显的 basis risk 和久期错配，做市商在 yield curve 倒挂时迅速拉宽了 bid-ask spread。";
    const finCands = proposeDecisionCandidates(financeUtt, 44, emptyCustom);
    const finPhrases = finCands.map((c) => c.phrase);
    expect(finPhrases).toContain("basis risk");
    expect(finPhrases).toContain("yield curve");
    expect(finPhrases).toContain("bid-ask spread");
    expect(finPhrases).toContain("利率互换");
    expect(finPhrases).toContain("久期错配");
    expect(finPhrases).toContain("做市商");
    for (const c of finCands) {
      expect(financeUtt.slice(c.start, c.end)).toBe(c.phrase);
    }

    const emptyCustomBody = buildOpenAIDecisionsBody({
      text: financeUtt,
      candidates: finCands,
      model: "gpt-6-luna",
      metaPrompt: emptyCustom,
    });
    const emptyQs = emptyCustomBody.questions as Array<{
      name: string;
      instructions: string;
      levels?: Array<{ label: string; description: string }>;
    }>;
    expect(emptyQs[1].instructions).toContain("standalone domain concept");
    expect(emptyQs[1].instructions).not.toContain("Following the user guidance");

    // Short style-only Custom prompt stays in Custom mode while preserving concrete concept/term anchors
    const shortCustom = { modeId: "custom" as const, customPrompt: "explain simply for a general crowd" };
    const resolvedShort = resolveMetaPrompt(shortCustom);
    expect(resolvedShort.preset.id).toBe("custom");
    expect(resolvedShort.fellBackFromEmptyCustom).toBe(false);
    const shortBody = buildOpenAIDecisionsBody({
      text: financeUtt,
      candidates: finCands,
      model: "gpt-6-luna",
      metaPrompt: shortCustom,
    });
    const shortQs = shortBody.questions as Array<{
      name: string;
      instructions: string;
      levels?: Array<{ label: string; description: string }>;
    }>;
    expect(shortQs[1].instructions).toContain("technical/domain term");
    expect(shortQs[1].instructions).toContain("explain simply for a general crowd");
    expect(shortQs[1].levels?.[2].description).toContain("Core technical/domain term");
  });

  it("proposes mixed CJK+Latin ASR hybrids, passes prior context to Decisions/Glosser, and preserves broad recall", () => {
    const noisySpeech =
      "So the instrumental convergence is an idea that comes out of the effective Altruist or 有sell他人主义 School of thought. Which is sort of tumor adjacent in that they want to prevent AI from destroying the world.";
    const cands = proposeDecisionCandidates(noisySpeech);
    const phrases = cands.map((c) => c.phrase);
    expect(phrases).toContain("instrumental convergence");
    expect(phrases).toContain("effective Altruist");
    expect(phrases).toContain("有sell他人主义");
    expect(phrases).toContain("tumor adjacent");
    for (const c of cands) {
      expect(noisySpeech.slice(c.start, c.end)).toBe(c.phrase);
    }

    const body = buildOpenAIDecisionsBody({
      text: "Which is sort of tumor adjacent.",
      candidates: proposeDecisionCandidates("Which is sort of tumor adjacent."),
      recentContext: ["The instrumental convergence comes out of the effective Altruist movement."],
    });
    expect(String(body.input)).toContain("Prior talk context:");
    expect(String(body.input)).toContain("effective Altruist");

    const glossPrompt = buildGlossUserPrompt({
      phrase: "tumor adjacent",
      context: "Which is sort of tumor adjacent.",
      recentContext: ["The instrumental convergence comes out of the effective Altruist movement."],
      domain: "tech",
      level: "L1",
      lang: "AUTO",
    });
    expect(glossPrompt).toContain("Prior talk:");

    // Borderline real concept (pTerm = 0.45) and hybrid ASR mishear ("有sell他人主义") must be retained
    const answers = [
      { type: "choice", name: "domain", choice: "tech" },
      ...cands.map((c, idx) => {
        if (c.phrase === "有sell他人主义" || c.phrase === "effective Altruist" || c.phrase === "tumor adjacent") {
          return {
            type: "score",
            name: `c_${idx}`,
            probabilities: [
              { value: 0, label: "none", probability: 0.52 },
              { value: 1, label: "L1", probability: 0.18 },
              { value: 2, label: "L2", probability: 0.28 },
              { value: 3, label: "L3", probability: 0.02 },
            ],
          };
        }
        if (c.phrase === "sell") {
          return {
            type: "score",
            name: `c_${idx}`,
            probabilities: [
              { value: 0, label: "none", probability: 0.55 },
              { value: 1, label: "L1", probability: 0.40 },
              { value: 2, label: "L2", probability: 0.05 },
              { value: 3, label: "L3", probability: 0.0 },
            ],
          };
        }
        return {
          type: "score",
          name: `c_${idx}`,
          probabilities: [
            { value: 0, label: "none", probability: 0.92 },
            { value: 1, label: "L1", probability: 0.06 },
            { value: 2, label: "L2", probability: 0.02 },
            { value: 3, label: "L3", probability: 0.0 },
          ],
        };
      }),
    ];
    const parsed = parseOpenAIDecisionsResponse({ model: "gpt-6-luna", answers }, cands);
    const caught = parsed.spans.map((s) => s.phrase);
    expect(caught).toContain("effective Altruist");
    expect(caught).toContain("有sell他人主义");
    expect(caught).toContain("tumor adjacent");
    expect(caught).not.toContain("sell");

    // Long spoken paragraph preserves CamelCase proper nouns & concepts within maxCandidates=44
    const eaMonologue =
      "All righty then, so we're going to start. Talking now and then we're going to speak about some topics you may or may not know about So, today we're going to talk about a concept called effective altruism. Effective altruism is an interesting School of thought that basically believes that AI will kill everyone. Yeah, well kill everyone. It's part of the doomer Grouping led by Eliza Yudkowsky. So You may have heard of him, he runs a blog called LessWrong And yeah";
    const eaCands = proposeDecisionCandidates(eaMonologue, 44);
    const eaPhrases = eaCands.map((c) => c.phrase);
    expect(eaPhrases).toContain("effective altruism");
    expect(eaPhrases).toContain("AI");
    expect(eaPhrases).toContain("doomer");
    expect(eaPhrases).toContain("Eliza Yudkowsky");
    expect(eaPhrases).toContain("LessWrong");
    for (const c of eaCands) {
      expect(eaMonologue.slice(c.start, c.end)).toBe(c.phrase);
    }

    // Stored threshold migration rescues legacy "Deep" (0.68) & 0.42 traps while preserving v2 choices
    expect(migrateStoredThreshold(0.68, undefined)).toBe(0.34);
    expect(migrateStoredThreshold(0.42, 1)).toBe(0.34);
    expect(migrateStoredThreshold(0.5, 1)).toBe(0.48);
    expect(migrateStoredThreshold(0.58, 2)).toBe(0.58);
    expect(migrateStoredThreshold(0.48, 2)).toBe(0.48);
    expect(sensitivityFromThreshold(0.34)).toBe("broad");
    expect(sensitivityFromThreshold(0.48)).toBe("balanced");
    expect(sensitivityFromThreshold(0.58)).toBe("deep");
  });
});

describe("MetaspaceBpeTokenizer & decodeJargonSpans", () => {
  const miniTokJson: TokenizerJson = {
    model: {
      vocab: {
        "<pad>": 0,
        "<eos>": 1,
        "<bos>": 2,
        "<unk>": 3,
        "▁": 4,
        K: 5,
        V: 6,
        "▁K": 7,
        "▁KV": 8,
        c: 9,
        a: 10,
        h: 11,
        e: 12,
        "▁cache": 13,
        "▁c": 14,
        "▁ca": 15,
        "▁cac": 16,
        "▁cach": 17,
        "用": 18,
      },
      merges: [
        ["▁", "K"],
        ["▁K", "V"],
        ["▁", "c"],
        ["▁c", "a"],
        ["▁ca", "c"],
        ["▁cac", "h"],
        ["▁cach", "e"],
      ],
      byte_fallback: false,
    },
    pre_tokenizer: { replacement: "▁", add_prefix_space: true, split: true },
  };

  it("computes exact UTF-16 character offsets across EN/ZH tokens", () => {
    const tok = new MetaspaceBpeTokenizer(miniTokJson);
    const enc = tok.encodeWithOffsets("KV cache 用");
    expect(enc.inputIds[0]).toBe(2); // <bos>
    expect(enc.inputIds[enc.inputIds.length - 1]).toBe(1); // <eos>
    expect(enc.inputIds).toContain(8); // ▁KV
    expect(enc.inputIds).toContain(13); // ▁cache
    const kvIdx = enc.inputIds.indexOf(8);
    expect("KV cache 用".slice(enc.offsets[kvIdx][0], enc.offsets[kvIdx][1])).toBe("KV");
  });

  it("decodes BIO + depth logits into spans and supports <1ms threshold + known-term filtering", () => {
    const text = "用 KV cache 提速";
    const offsets: [number, number][] = [
      [0, 0], // bos
      [0, 1], // 用
      [1, 4], // " KV"
      [4, 10], // " cache"
      [10, 13], // " 提速"
      [0, 0], // eos
    ];
    // [O, B, I] logits per token
    const bioLogits = new Float32Array([
      5, -5, -5,
      5, -5, -5,
      -5, 5, -5, // B on KV
      -5, -5, 5, // I on cache
      5, -5, -5,
      5, -5, -5,
    ]);
    // sigmoid(1.386) ~= 0.80
    const depthLogits = new Float32Array([-3, -3, 1.386, 1.386, -3, -3]);
    const spans = decodeJargonSpans(text, offsets, bioLogits, depthLogits, 0.0, 0.4);
    expect(spans).toHaveLength(1);
    expect(spans[0].phrase).toBe("KV cache");
    expect(spans[0].depth).toBeGreaterThan(0.75);

    expect(filterSpansForThreshold(spans, 0.7)).toHaveLength(1);
    expect(filterSpansForThreshold(spans, 0.85)).toHaveLength(0);
    expect(filterSpansForThreshold(spans, 0.4, new Set(["kv cache"]))).toHaveLength(0);
  });
});

describe("Pricing, telemetry, simulator & mock trigger", () => {
  it("computes accurate USD cost and saved-call percentage", () => {
    expect(estimateTokenCostUsd("glosstrigger-v2-int8", 1000, 100)).toBe(0);
    expect(estimateTokenCostUsd("gpt-6-luna", 1_000_000, 1_000_000)).toBeCloseTo(0.6, 6);
    expect(estimateTokenCostUsd("gemini-3.5-flash-lite", 1_000_000, 1_000_000)).toBeCloseTo(2.8, 6);
    expect(estimateAudioCostUsd("gpt-live-transcribe", 60)).toBeCloseTo(0.017, 6);
    expect(estimateAudioCostUsd("gpt-transcribe", 60)).toBeCloseTo(0.0045, 6);

    const t0 = 1_000_000;
    const agg = aggregateTelemetry(
      [
        { kind: "asr", provider: "openai", model: "gpt-4o-mini-transcribe", latencyMs: 320, costUsd: 0.0002, timestamp: t0 + 1000 },
        { kind: "trigger", provider: "glosstrigger-v2", model: "glosstrigger-v2-int8", latencyMs: 9, costUsd: 0, savedCall: true, timestamp: t0 + 1010 },
        { kind: "gloss", provider: "gemini", model: "gemini-2.5-flash-lite", latencyMs: 420, ttftMs: 185, inputTokens: 160, outputTokens: 32, costUsd: 0.00003, savedCall: false, timestamp: t0 + 1430 },
      ],
      t0,
      t0 + 60_000,
    );
    expect(agg.avgAsrMs).toBe(320);
    expect(agg.avgTriggerMs).toBe(9);
    expect(agg.avgGlossTtftMs).toBe(185);
    expect(agg.savedPct).toBe(100);
    expect(agg.totalInputTokens).toBe(160);
    expect(agg.totalOutputTokens).toBe(32);
  });

  it("tokenizes bilingual utterances into progressive streaming prefixes and word-wave tokens", () => {
    const steps = tokenizeStreamingSteps("我们把 KV cache 做了一个 INT4 quantization。");
    expect(steps.length).toBeGreaterThanOrEqual(2);
    expect(steps[steps.length - 1]).toContain("INT4 quantization");

    expect(tokenizeForWave("")).toEqual([]);
    const sample = "So ergodicity is 怎么说呢，like Russian Roulette，用一个枪。";
    const base = 12;
    const waveTokens = tokenizeForWave(sample, base);
    expect(waveTokens.map((t) => t.text).join("")).toBe(sample);
    for (const tok of waveTokens) {
      expect(sample.slice(tok.start - base, tok.end - base)).toBe(tok.text);
    }
    expect(waveTokens.filter((t) => t.isSpace).length).toBeGreaterThanOrEqual(5);
    const nonSpace = waveTokens.filter((t) => !t.isSpace).map((t) => t.text);
    expect(nonSpace).toEqual([
      "So",
      "ergodicity",
      "is",
      "怎",
      "么",
      "说",
      "呢，",
      "like",
      "Russian",
      "Roulette，",
      "用",
      "一",
      "个",
      "枪。",
    ]);
  });

  it("extracts mock spans cleanly without flagging cafe yield", () => {
    const res = extractTermsMock(
      "这个 distributed lock 导致了明显的 tail latency，不过楼下咖啡厅今天的 yield 倒是很稳定。",
    );
    expect(res.spans.map((s) => s.phrase.toLowerCase())).toEqual([
      "distributed lock",
      "tail latency",
    ]);
    expect(levelFromThreshold(0.42)).toBe("L1");
    expect(levelFromThreshold(0.56)).toBe("L2");
    expect(levelFromThreshold(0.75)).toBe("L3");
    expect(normalizePhraseKey("  KV   Cache ")).toBe("kv cache");
  });

  it("uses Pac-Man side-wall portals for fast arrival, vertical warps, and clean wall exits", () => {
    const bounds = { width: 500, height: 640 };
    expect(nearestWallX(120, bounds.width)).toEqual({ wall: "left", x: -28 });
    expect(nearestWallX(340, bounds.width)).toEqual({ wall: "right", x: 510 });
    expect(nearestWallX(120, bounds.width, true)).toEqual({ wall: "right", x: 510 });

    const workers = [createPhysicalWorker("scout-1", "scanner")];
    expect(workers[0].phase).toBe("in_wall");

    // Dispatch to an active clause on the left side at (48, 160):
    // Scout emerges from the left wall at exact height y=160 and dashes onto the target in ~150ms
    assignWorkersToTargets({
      workers,
      targets: [{ id: "utt_1", x: 48, y: 160, spanWidth: 80 }],
      bounds,
      nowMs: 1000,
      minDwellMs: 480,
    });
    expect(workers[0].phase).toBe("entering");
    expect(workers[0].x).toBe(-28);
    expect(workers[0].y).toBe(160);
    expect(workers[0].assignedId).toBe("utt_1");

    // Step 1 frame (16ms): moves smoothly rightward out of the left wall (never teleports)
    stepPhysicalWorker(workers[0], 0.016, 1016, bounds, 480);
    expect(workers[0].x).toBeGreaterThan(-28);
    expect(workers[0].x).toBeLessThan(48);

    // Even if the fast cloud API finishes 180ms later, worker holds its calm dwell
    assignWorkersToTargets({ workers, targets: [], bounds, nowMs: 1180, minDwellMs: 480 });
    expect(workers[0].assignedId).toBe("utt_1");

    // Simulate ~220ms total -> Scout arrives quickly and starts working on the phrase
    let now = 1016;
    for (let i = 0; i < 14; i++) {
      now += 16;
      stepPhysicalWorker(workers[0], 0.016, now, bounds, 480);
    }
    expect(workers[0].phase).toBe("working");
    expect(Math.hypot(workers[0].x - 48, workers[0].y - 160)).toBeLessThan(60);

    // Urgent phrase catch far below (y=500, |dy| > 230): triggers Pac-Man wall warp
    assignWorkersToTargets({
      workers,
      targets: [{ id: "catch_1", x: 430, y: 500, urgent: true }],
      bounds,
      nowMs: 1300,
      minDwellMs: 480,
    });
    expect(workers[0].phase).toBe("exiting");
    expect(workers[0].warpTarget?.id).toBe("catch_1");

    // Re-calling assign while warping must preserve the warp cleanly
    assignWorkersToTargets({
      workers,
      targets: [{ id: "catch_1", x: 430, y: 500, urgent: true }],
      bounds,
      nowMs: 1320,
      minDwellMs: 480,
    });
    expect(workers[0].phase).toBe("exiting");
    expect(workers[0].warpTarget?.id).toBe("catch_1");

    // Step through wall exit -> Scout warps through wall and emerges at right wall y=500 -> working
    now = 1320;
    for (let i = 0; i < 45; i++) {
      now += 16;
      stepPhysicalWorker(workers[0], 0.016, now, bounds, 480);
    }
    expect(workers[0].assignedId).toBe("catch_1");
    expect(workers[0].phase).toBe("working");
    expect(Math.hypot(workers[0].x - 430, workers[0].y - 500)).toBeLessThan(20);

    // After minimum dwell elapses with no active jobs, Scout zips back into the nearest side wall
    assignWorkersToTargets({ workers, targets: [], bounds, nowMs: 2800, minDwellMs: 480 });
    expect(workers[0].phase).toBe("exiting");
    now = 2800;
    for (let i = 0; i < 45; i++) {
      now += 16;
      stepPhysicalWorker(workers[0], 0.016, now, bounds, 480);
    }
    expect(workers[0].phase).toBe("in_wall");
  });

  it("lays out connected surrounding callouts around centered text without vertical overlap", () => {
    const centerRect = { left: 450, top: 240, right: 990, bottom: 520 };
    const result = computeSpatialCallouts({
      stageWidth: 1440,
      stageHeight: 820,
      centerRect,
      items: [
        {
          id: "g1",
          key: "ergodicity",
          anchorRect: { left: 470, top: 320, right: 570, bottom: 348 },
          cardHeight: 116,
          recencyIdx: 0,
          isPinned: false,
        },
        {
          id: "g2",
          key: "basis risk",
          anchorRect: { left: 490, top: 356, right: 590, bottom: 384 },
          cardHeight: 116,
          recencyIdx: 1,
          isPinned: false,
        },
        {
          id: "g3",
          key: "yield curve",
          anchorRect: { left: 860, top: 356, right: 965, bottom: 384 },
          cardHeight: 116,
          recencyIdx: 2,
          isPinned: false,
        },
      ],
    });

    expect(result.spatialMode).toBe(true);
    expect(result.placements).toHaveLength(3);
    expect(result.overflowKeys).toEqual([]);

    const leftCards = result.placements.filter((p) => p.side === "left").sort((a, b) => a.y - b.y);
    const rightCards = result.placements.filter((p) => p.side === "right");
    expect(leftCards).toHaveLength(2);
    expect(rightCards).toHaveLength(1);

    // Zero vertical overlap between stacked left-wing cards
    expect(leftCards[1].y).toBeGreaterThanOrEqual(leftCards[0].y + leftCards[0].height + 12);
    // Cards sit outside the centered text column on their respective wings
    expect(leftCards[0].x + leftCards[0].width).toBeLessThan(centerRect.left);
    expect(rightCards[0].x).toBeGreaterThan(centerRect.right);

    // Every anchored card has a valid cubic Bezier leader line connecting phrase -> card edge
    for (const p of result.placements) {
      expect(p.connector).not.toBeNull();
      expect(p.connector?.pathD).toMatch(/^M .+ C .+$/);
    }

    // Tufte-style S-curve anchors directly to the word's facing underline edge (left/right, bottom - 1)
    const rightConn = buildConnectorPath({
      anchorRect: { left: 660, top: 340, right: 760, bottom: 368 },
      cardRect: { left: 1024, top: 200, right: 1320, bottom: 316 },
      centerRect,
      side: "right",
    });
    expect(rightConn.startX).toBe(760);
    expect(rightConn.startY).toBe(367);
    expect(rightConn.endX).toBe(1024);

    const leftConn = buildConnectorPath({
      anchorRect: { left: 520, top: 340, right: 620, bottom: 368 },
      cardRect: { left: 120, top: 200, right: 400, bottom: 316 },
      centerRect,
      side: "left",
    });
    expect(leftConn.startX).toBe(520);
    expect(leftConn.startY).toBe(367);
    expect(leftConn.endX).toBe(400);

    // 1D column relaxation guarantees bounds and spacing even under tight vertical packing
    const ys = resolveColumnVerticalPositions(
      [
        { desiredY: 200, height: 100 },
        { desiredY: 210, height: 100 },
        { desiredY: 220, height: 100 },
      ],
      50,
      460,
      12,
    );
    expect(ys[0]).toBeGreaterThanOrEqual(50);
    expect(ys[1]).toBeGreaterThanOrEqual(ys[0] + 112);
    expect(ys[2]).toBeGreaterThanOrEqual(ys[1] + 112);
    expect(ys[2] + 100).toBeLessThanOrEqual(460);

    // Narrow viewport gracefully switches off spatial mode
    const narrow = computeSpatialCallouts({
      stageWidth: 760,
      stageHeight: 700,
      centerRect: { left: 100, top: 100, right: 660, bottom: 400 },
      items: [],
    });
    expect(narrow.spatialMode).toBe(false);

    // 5-paragraph technical visual demo has exact UTF-16 span offsets and bilingual glosses
    const demo = buildFiveParagraphTechDemo(1_700_000_000_000);
    expect(demo.utterances).toHaveLength(5);
    expect(demo.glosses.length).toBeGreaterThanOrEqual(15);
    for (const utt of demo.utterances) {
      expect(utt.spans.length).toBeGreaterThanOrEqual(3);
      expect(splitBilingualTextIntoChunks(utt.text).join("")).toBe(utt.text);
      for (const sp of utt.spans) {
        expect(utt.text.slice(sp.start, sp.end)).toBe(sp.phrase);
      }
    }
    for (const g of demo.glosses) {
      expect(g.gloss).toContain("EN:");
      expect(g.gloss).toContain("中文:");
    }

    // 25-paragraph (5x longer) streaming demo has exact UTF-16 offsets, unique term keys, and bilingual glosses
    const longDemo = buildLongTechDemo(1_700_000_000_000);
    expect(longDemo.utterances).toHaveLength(25);
    expect(longDemo.glosses.length).toBeGreaterThanOrEqual(90);
    expect(groupUtterancesIntoParagraphs(longDemo.utterances)).toHaveLength(25);
    const seenLongKeys = new Set<string>();
    for (const utt of longDemo.utterances) {
      expect(utt.spans.length).toBeGreaterThanOrEqual(3);
      expect(splitBilingualTextIntoChunks(utt.text).join("")).toBe(utt.text);
      for (const sp of utt.spans) {
        expect(utt.text.slice(sp.start, sp.end)).toBe(sp.phrase);
      }
    }
    for (const g of longDemo.glosses) {
      expect(g.gloss).toContain("EN:");
      expect(g.gloss).toContain("中文:");
      expect(seenLongKeys.has(g.key)).toBe(false);
      seenLongKeys.add(g.key);
    }

    // Scroll viewport top-fade helper cleanly ramps opacity across the top gradient band and hides exited terms
    const vpTop = 100;
    const vpBottom = 800; // 700px tall scroll stage
    expect(
      computeScrollViewportFade({ anchorTop: 420, anchorBottom: 452, viewportTop: vpTop, viewportBottom: vpBottom }),
    ).toEqual({ visible: true, opacity: 1 });
    const midFade = computeScrollViewportFade({
      anchorTop: 190,
      anchorBottom: 222,
      viewportTop: vpTop,
      viewportBottom: vpBottom,
    });
    expect(midFade.visible).toBe(true);
    expect(midFade.opacity).toBeGreaterThan(0);
    expect(midFade.opacity).toBeLessThan(1);
    expect(
      computeScrollViewportFade({ anchorTop: 108, anchorBottom: 138, viewportTop: vpTop, viewportBottom: vpBottom }),
    ).toEqual({ visible: false, opacity: 0 });
    expect(
      computeScrollViewportFade({ anchorTop: 810, anchorBottom: 840, viewportTop: vpTop, viewportBottom: vpBottom }),
    ).toEqual({ visible: false, opacity: 0 });

    // 5-paragraph demo groups cleanly into 5 separate paragraphs and present window keeps only last 2 active
    const demoParagraphs = groupUtterancesIntoParagraphs(demo.utterances);
    expect(demoParagraphs).toHaveLength(5);

    const win5 = selectPresentWindow({
      paragraphs: demoParagraphs,
      visibleGlosses: demo.glosses,
      maxPresentParagraphs: 2,
    });
    expect(win5.hiddenParagraphCount).toBe(3);
    expect(win5.renderedParagraphs).toHaveLength(3); // P3 fading out + P4 & P5 active
    expect(win5.renderedParagraphs[0].isFadingOut).toBe(true);
    expect(win5.renderedParagraphs[1].isFadingOut).toBe(false);
    expect(win5.renderedParagraphs[2].isFadingOut).toBe(false);

    // Every present gloss belongs to P4 or P5; P1-P3 glosses retire cleanly into archive
    const activeIds = new Set([demo.utterances[3].id, demo.utterances[4].id]);
    expect(win5.presentGlosses.length).toBeGreaterThan(0);
    expect(win5.retiredGlosses.length).toBeGreaterThan(0);
    expect(win5.presentGlosses.every((g) => activeIds.has(g.utteranceId))).toBe(true);
    expect(win5.retiredGlosses.every((g) => !activeIds.has(g.utteranceId))).toBe(true);

    // Continuous finalized speech without a 12s pause still breaks into paragraphs once visual weight >= 220
    const longSentence =
      "We scale prefill throughput using FlashAttention and KV cache compression while avoiding tail latency spikes across every GPU shard.";
    const continuousUtts = [
      {
        id: "u1",
        text: `${longSentence} ${longSentence}`,
        isPartial: false,
        domain: "tech" as const,
        spans: [{ phrase: "KV cache", start: 49, end: 57, depth: 0.72, conf: 0.9 }],
        createdAt: 1000,
      },
      {
        id: "u2",
        text: `${longSentence} ${longSentence}`,
        isPartial: false,
        domain: "tech" as const,
        spans: [{ phrase: "FlashAttention", start: 30, end: 44, depth: 0.74, conf: 0.9 }],
        createdAt: 2000,
      },
      {
        id: "u3",
        text: "Now we revisit KV cache eviction policies during long-context decoding.",
        isPartial: false,
        domain: "tech" as const,
        spans: [{ phrase: "KV cache", start: 15, end: 23, depth: 0.72, conf: 0.9 }],
        createdAt: 3000,
      },
    ];
    const continuousParas = groupUtterancesIntoParagraphs(continuousUtts);
    expect(continuousParas).toHaveLength(3);

    // Re-mentioned term from P1 ("KV cache") stays live in P3 instead of retiring
    const rementionWin = selectPresentWindow({
      paragraphs: continuousParas,
      visibleGlosses: [
        {
          id: "g_kv",
          key: "kv cache",
          phrase: "KV cache",
          context: continuousUtts[0].text,
          utteranceId: "u1",
          domain: "tech",
          depth: 0.72,
          level: "L1",
          lang: "AUTO",
          gloss: "EN: Cached attention states.\n中文: 缓存注意力键值。",
          status: "done",
          provider: "mock",
          model: "mock",
          createdAt: 1000,
        },
        {
          id: "g_old",
          key: "only in p1",
          phrase: "only in p1",
          context: continuousUtts[0].text,
          utteranceId: "u1",
          domain: "tech",
          depth: 0.72,
          level: "L1",
          lang: "AUTO",
          gloss: "EN: Old term.\n中文: 旧术语。",
          status: "done",
          provider: "mock",
          model: "mock",
          createdAt: 1000,
        },
      ],
      maxPresentParagraphs: 2,
    });
    expect(rementionWin.presentGlosses.map((g) => g.key)).toEqual(["kv cache"]);
    expect(rementionWin.retiredGlosses.map((g) => g.key)).toEqual(["only in p1"]);

    // Demo chunk pacing adds natural clause and sentence breaths
    const plainDelay = computeDemoChunkDelayMs("服务端性能", 1);
    const commaDelay = computeDemoChunkDelayMs("服务端性能，", 1);
    const periodDelay = computeDemoChunkDelayMs("服务端性能。", 1);
    expect(plainDelay).toBeGreaterThanOrEqual(120);
    expect(commaDelay).toBeGreaterThan(plainDelay + 150);
    expect(periodDelay).toBeGreaterThan(commaDelay + 150);

    // Damped card + tether interpolation smoothly eases toward target and locks tether endX/endY to live card edge
    const anchorA = { left: 490, top: 340, right: 590, bottom: 368 };
    const startMap = new Map([
      [
        "kv cache",
        { id: "g1", key: "kv cache", side: "left" as const, x: 120, y: 120, width: 280, height: 110 },
      ],
    ]);
    const targetPlacement = {
      id: "g1",
      key: "kv cache",
      side: "left" as const,
      x: 120,
      y: 320,
      width: 280,
      height: 110,
      connector: null,
    };
    const anchorsMap = new Map<string, typeof anchorA | null>([["kv cache", anchorA]]);
    const midStep = stepInterpolatedPlacements({
      current: startMap,
      targets: [targetPlacement],
      targetAnchors: anchorsMap,
      centerRect,
      dtMs: 16,
    });
    expect(midStep.settled).toBe(false);
    expect(midStep.placements[0].y).toBeGreaterThan(120);
    expect(midStep.placements[0].y).toBeLessThan(320);
    expect(midStep.placements[0].connector).not.toBeNull();
    // Tether endX stays locked to the interpolated card's right edge (x + width)
    expect(midStep.placements[0].connector?.endX).toBeCloseTo(120 + 280, 0);

    // After repeated frames, damped motion settles cleanly to exact target
    let curMap = midStep.nextMap;
    let lastSettled = false;
    let finalY = midStep.placements[0].y;
    for (let f = 0; f < 60; f++) {
      const s = stepInterpolatedPlacements({
        current: curMap,
        targets: [targetPlacement],
        targetAnchors: anchorsMap,
        centerRect,
        dtMs: 16,
      });
      curMap = s.nextMap;
      lastSettled = s.settled;
      finalY = s.placements[0].y;
    }
    expect(lastSettled).toBe(true);
    expect(finalY).toBeCloseTo(320, 1);
  });

  it("drives acxIntro-style character appear/disappear waves with immutable birth timestamps", () => {
    // Harmonic glyph morphing preserves case/digits/CJK and skips whitespace/punctuation
    expect(morphGlyph("a", 7)).toMatch(/^[eoau]$/);
    expect(morphGlyph("A", 7)).toMatch(/^[EOAU]$/);
    expect(morphGlyph("5", 3)).toMatch(/^[0-9]$/);
    expect(morphGlyph("数", 5)).toMatch(/^[\u4e00-\u9fff]$/);
    expect(morphGlyph(" ", 5)).toBeNull();
    expect(morphGlyph("。", 5)).toBeNull();

    // Immutable birth schedule across progressive chunk growth
    const births1 = scheduleUtteranceWaveBirths(undefined, 5, 1000);
    expect(births1).toHaveLength(5);
    expect(births1[0]).toBe(1000);
    expect(births1[4]).toBeGreaterThan(births1[0]);

    const births2 = scheduleUtteranceWaveBirths(births1, 10, 1180);
    expect(births2.slice(0, 5)).toEqual(births1); // Earlier chars never reset or abort
    expect(births2[5]).toBeGreaterThanOrEqual(1180);
    expect(births2[9]).toBeGreaterThan(births2[5]);

    // Appear wave: hidden before birth -> rising with baseline clip -> settled plain glyph
    const pending = computeAppearCharFrame("量", births1[3], 1000, 3);
    expect(pending.hidden).toBe(true);
    expect(pending.opacity).toBe(0);
    expect(pending.yPercent).toBeGreaterThan(50);

    const midRise = computeAppearCharFrame("量", births1[0], 1000 + 140, 0);
    expect(midRise.settled).toBe(false);
    expect(midRise.hidden).toBe(false);
    expect(midRise.yPercent).toBeGreaterThan(0);
    expect(midRise.yPercent).toBeLessThan(72);
    expect(midRise.opacity).toBeGreaterThan(0.2);

    const doneAppear = computeAppearCharFrame(
      "量",
      births1[0],
      1000 + WAVE_APPEAR_DURATION_MS + 10,
      0,
    );
    expect(doneAppear.settled).toBe(true);
    expect(doneAppear.yPercent).toBe(0);
    expect(doneAppear.opacity).toBe(1);
    expect(doneAppear.displayChar).toBe("量");

    // Disappear wave: left chars sink before right chars, then vanish cleanly
    const fadeStart = 5000;
    const earlyLeft = computeDisappearCharFrame("同", 0, 20, fadeStart, fadeStart + 180);
    const earlyRight = computeDisappearCharFrame("刚", 19, 20, fadeStart, fadeStart + 180);
    expect(earlyLeft.settled).toBe(false);
    expect(earlyLeft.yPercent).toBeGreaterThan(0);
    expect(earlyRight.settled).toBe(true); // Wave hasn't reached right end yet

    const fullyGone = computeDisappearCharFrame(
      "刚",
      19,
      20,
      fadeStart,
      fadeStart + WAVE_DISAPPEAR_TOTAL_MS + 10,
    );
    expect(fullyGone.hidden).toBe(true);
    expect(fullyGone.opacity).toBe(0);
  });
});
