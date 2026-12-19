import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiKeyModal } from "./components/ApiKeyModal";
import { HeaderBar } from "./components/HeaderBar";
import { HowItWorksModal } from "./components/HowItWorksModal";
import { MetaPromptPanel } from "./components/MetaPromptPanel";
import { PipelineToolbar } from "./components/PipelineToolbar";
import { SpatialStage } from "./components/SpatialStage";
import { TelemetryBar } from "./components/TelemetryBar";
import { type LiveAudioSignal } from "./components/LiveWaveformBar";
import { normalizeConceptKey } from "./lib/conceptRegistry";
import { DemoTalkStreamer } from "./lib/demoFixtures";
import { filterSpansForThreshold, sharedGlossTriggerEngine } from "./lib/glosstrigger";
import { PipelineController } from "./lib/pipelineController";
import {
  accumulateTelemetryEvent,
  aggregateTelemetry,
  createTelemetryTotals,
  estimateAudioCostUsd,
  estimateTokenCostUsd,
} from "./lib/pricing";
import { decodeAudioFileToWavChunks, MicWaveformTap, VadMicChunker } from "./lib/providers/audioCapture";
import {
  extractTermsGemini,
  streamGlossGemini,
  streamSinglePassGemini,
  transcribeGemini,
} from "./lib/providers/gemini";
import { GeminiLiveTranscriber } from "./lib/providers/geminiLive";
import { extractTermsMock, streamGlossMock } from "./lib/providers/mock";
import {
  extractTermsOpenAI,
  streamGlossOpenAI,
  streamSinglePassOpenAIResponses,
  transcribeOpenAI,
} from "./lib/providers/openai";
import { extractTermsOpenAIDecisions } from "./lib/providers/openaiDecisions";
import type { SinglePassGlossItem } from "./lib/providers/prompts";
import { OpenAIRealtimeTranscriber } from "./lib/providers/openaiRealtime";
import { LiveTalkSimulator, SIMULATED_TALKS } from "./lib/providers/simulator";
import { WebSpeechStreamer } from "./lib/providers/webspeech";
import { extractReadyRollingClause, relocateAndMergeSpans } from "./lib/rollingScanner";
import {
  DEFAULT_API_KEYS,
  loadApiKeys,
  loadKnownTerms,
  loadMetaPrompt,
  loadPipelineConfig,
  loadPrefs,
  saveApiKeys,
  saveKnownTerms,
  saveMetaPrompt,
  savePipelineConfig,
  savePrefs,
} from "./lib/storage";
import {
  COMBO_PRESETS,
  extractVocabularyHints,
  isDiscourseTrigger,
  isSinglePassTrigger,
  levelFromThreshold,
  normalizePhraseKey,
  type ApiKeys,
  type GlossEntry,
  type LangPref,
  type MetaPromptConfig,
  type ModelLoadProgress,
  type PipelineConfig,
  type ScoredSpan,
  type TelemetryEvent,
  type TelemetryTotals,
  type TriggerResult,
  type Utterance,
} from "./types";

export function App() {
  const [config, setConfig] = useState<PipelineConfig>(() => loadPipelineConfig());
  const [keys, setKeys] = useState<ApiKeys>(() => loadApiKeys());
  const [envProxy, setEnvProxy] = useState<{ openai: boolean; gemini: boolean }>({
    openai: false,
    gemini: false,
  });
  const [knownTerms, setKnownTerms] = useState<string[]>(() => loadKnownTerms());
  const [metaPrompt, setMetaPrompt] = useState<MetaPromptConfig>(() => loadMetaPrompt());
  const initialPrefs = useMemo(() => loadPrefs(), []);
  const [threshold, setThreshold] = useState<number>(initialPrefs.threshold);
  const [lang, setLang] = useState<LangPref>(initialPrefs.lang);
  const [refilterMs, setRefilterMs] = useState<number>(0);

  const [keysOpen, setKeysOpen] = useState(false);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const [pipelineOpen, setPipelineOpen] = useState(false);
  const [metaPromptOpen, setMetaPromptOpen] = useState(false);
  const [selectedTalkId, setSelectedTalkId] = useState<string>(SIMULATED_TALKS[0].id);
  const [isSimulating, setIsSimulating] = useState(false);
  const [isDemoStreaming, setIsDemoStreaming] = useState(false);
  const [displaySource, setDisplaySource] = useState<"live" | "demo">("live");
  const [isMicActive, setIsMicActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const [modelProgress, setModelProgress] = useState<ModelLoadProgress>({ status: "idle" });
  const [utterances, setUtterances] = useState<Utterance[]>([]);
  const [glosses, setGlosses] = useState<GlossEntry[]>([]);
  const [focusedPhraseKey, setFocusedPhraseKey] = useState<string | null>(null);
  const [hoveredPhraseKey, setHoveredPhraseKey] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetryEvent[]>([]);
  const [telemetryTotals, setTelemetryTotals] = useState<TelemetryTotals>(() =>
    createTelemetryTotals(),
  );
  const [discourseColorMap, setDiscourseColorMap] = useState<Map<string, number>>(() => new Map());
  const sessionStartedRef = useRef<number>(Date.now());

  const effectiveKeys = useMemo<ApiKeys>(() => {
    const next = { ...keys };
    if (
      !next.openaiApiKey.trim() &&
      next.openaiBaseUrl === DEFAULT_API_KEYS.openaiBaseUrl &&
      envProxy.openai
    ) {
      next.openaiBaseUrl = "/__gloss_proxy/openai/v1";
    }
    if (
      !next.geminiApiKey.trim() &&
      next.geminiBaseUrl === DEFAULT_API_KEYS.geminiBaseUrl &&
      envProxy.gemini
    ) {
      next.geminiBaseUrl = "/__gloss_proxy/gemini/v1beta";
    }
    return next;
  }, [keys, envProxy]);

  // Mutable refs for async callbacks so streaming loops always read fresh settings
  const configRef = useRef(config);
  const keysRef = useRef(effectiveKeys);
  const thresholdRef = useRef(threshold);
  const metaPromptRef = useRef(metaPrompt);
  const knownSetRef = useRef<Set<string>>(new Set(knownTerms));
  const glossedKeysRef = useRef<Set<string>>(new Set());
  const phraseColorIndexRef = useRef<Map<string, number>>(new Map());
  const activeAbortRef = useRef<Set<AbortController>>(new Set());

  const simRef = useRef<LiveTalkSimulator | null>(null);
  const demoStreamerRef = useRef<DemoTalkStreamer | null>(null);
  const displaySourceRef = useRef<"live" | "demo">("live");
  const utterancesRef = useRef<Utterance[]>(utterances);
  const glossesRef = useRef<GlossEntry[]>(glosses);
  const discourseColorMapRef = useRef<Map<string, number>>(discourseColorMap);
  const prevTriggerProviderRef = useRef(config.triggerProvider);
  const controllerRef = useRef<PipelineController | null>(null);
  const webSpeechRef = useRef<WebSpeechStreamer | null>(null);
  const micChunkerRef = useRef<VadMicChunker | null>(null);
  const realtimeAsrRef = useRef<OpenAIRealtimeTranscriber | null>(null);
  const geminiLiveAsrRef = useRef<GeminiLiveTranscriber | null>(null);
  const waveformTapRef = useRef<MicWaveformTap | null>(null);
  const audioSignalRef = useRef<LiveAudioSignal>({ analyser: null, rms: 0, isSpeaking: false });
  const partialTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestPartialSeqRef = useRef<Map<string, number>>(new Map());
  const rollingScanStateRef = useRef<
    Map<
      string,
      { scannedOffset: number; lastScanAtMs: number; inFlightCount: number; finalizedContext: boolean }
    >
  >(new Map());
  const openaiResponseIdRef = useRef<string | null>(null);
  const singlePassQueueRef = useRef<Promise<void>>(Promise.resolve());
  const recentUtterancesRef = useRef<string[]>([]);

  useEffect(() => {
    displaySourceRef.current = displaySource;
  }, [displaySource]);

  useEffect(() => {
    utterancesRef.current = utterances;
  }, [utterances]);

  useEffect(() => {
    glossesRef.current = glosses;
  }, [glosses]);

  useEffect(() => {
    discourseColorMapRef.current = discourseColorMap;
  }, [discourseColorMap]);

  // Instantiate Architecture E PipelineController once and keep options synced
  if (!controllerRef.current) {
    controllerRef.current = new PipelineController({
      config,
      apiKeys: effectiveKeys,
      threshold,
      lang,
      knownTerms,
      metaPrompt,
      onStateChange: (snapshot) => {
        if (
          !isDiscourseTrigger(configRef.current.triggerProvider) ||
          displaySourceRef.current === "demo"
        ) {
          return;
        }
        setUtterances(snapshot.utterances);
        setGlosses(snapshot.glosses);
        setDiscourseColorMap(snapshot.phraseColorMap);
      },
      onTelemetryEvent: (ev) => {
        setTelemetry((prev) => [...prev.slice(-240), ev]);
        setTelemetryTotals((prev) => accumulateTelemetryEvent(prev, ev));
      },
      onError: (msg) => {
        setBannerError(msg);
      },
    });
  }

  // Synchronize shared session history cleanly when switching between legacy and discourse modes
  useEffect(() => {
    const prevTrigger = prevTriggerProviderRef.current;
    const nextTrigger = config.triggerProvider;
    prevTriggerProviderRef.current = nextTrigger;
    const wasDiscourse = isDiscourseTrigger(prevTrigger);
    const nowDiscourse = isDiscourseTrigger(nextTrigger);

    if (wasDiscourse && !nowDiscourse) {
      // Leaving discourse mode: cancel pending work and carry colors + glossed keys into legacy refs
      controllerRef.current?.cancelPendingWork();
      for (const [k, idx] of discourseColorMapRef.current.entries()) {
        if (!phraseColorIndexRef.current.has(k)) {
          phraseColorIndexRef.current.set(k, idx);
        }
      }
      for (const g of glossesRef.current) {
        if (g.key) glossedKeysRef.current.add(g.key);
        const normPhrase = normalizePhraseKey(g.phrase);
        if (normPhrase) glossedKeysRef.current.add(normPhrase);
      }
    } else if (!wasDiscourse && nowDiscourse && displaySourceRef.current === "live") {
      // Entering discourse mode: hydrate existing live session history so nothing is discarded
      if (utterancesRef.current.length > 0 && controllerRef.current) {
        controllerRef.current.seedExternalHistory(
          utterancesRef.current,
          glossesRef.current,
          phraseColorIndexRef.current,
        );
        setDiscourseColorMap(controllerRef.current.getSnapshot().phraseColorMap);
      }
    }
  }, [config.triggerProvider]);

  useEffect(() => {
    controllerRef.current?.updateOptions({
      config,
      apiKeys: effectiveKeys,
      threshold,
      lang,
      knownTerms,
      metaPrompt,
    });
  }, [config, effectiveKeys, threshold, lang, knownTerms, metaPrompt]);

  useEffect(() => {
    configRef.current = config;
    savePipelineConfig(config);
  }, [config]);

  // Reset stateful OpenAI Responses chain when switching trigger provider, model, or meta-prompt
  useEffect(() => {
    openaiResponseIdRef.current = null;
  }, [config.triggerProvider, config.triggerModel, metaPrompt.modeId, metaPrompt.customPrompt]);

  useEffect(() => {
    metaPromptRef.current = metaPrompt;
    saveMetaPrompt(metaPrompt);
  }, [metaPrompt]);

  useEffect(() => {
    keysRef.current = effectiveKeys;
  }, [effectiveKeys]);

  useEffect(() => {
    saveApiKeys(keys);
  }, [keys]);

  // Auto-detect keys loaded from .env by `npm run dev` (built-in Vite proxy — zero second terminal)
  useEffect(() => {
    let cancelled = false;
    void fetch("/__gloss_proxy/health")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { openaiConfigured?: boolean; geminiConfigured?: boolean } | null) => {
        if (cancelled || !data) return;
        const oai = Boolean(data.openaiConfigured);
        const gem = Boolean(data.geminiConfigured);
        setEnvProxy({ openai: oai, gemini: gem });
        // If user is still on initial Zero-Key Demo mock glosser, auto-upgrade to best Architecture E preset
        setConfig((prev) => {
          if (prev.glosserProvider !== "mock") return prev;
          const gemLiveDiscourse = COMBO_PRESETS.find(
            (p) => p.id === "gemini-live-discourse",
          )?.config;
          const oaiLiveDiscourse = COMBO_PRESETS.find(
            (p) => p.id === "openai-live-discourse",
          )?.config;
          const gemAllDiscourse = COMBO_PRESETS.find(
            (p) => p.id === "gemini-all-discourse",
          )?.config;
          if (oai && gem && gemLiveDiscourse) return { ...gemLiveDiscourse };
          if (oai && oaiLiveDiscourse) return { ...oaiLiveDiscourse };
          if (gem && gemAllDiscourse) return { ...gemAllDiscourse };
          return prev;
        });
      })
      .catch(() => {
        // Static deployment without Vite dev proxy: ignore silently
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    knownSetRef.current = new Set(knownTerms);
    saveKnownTerms(knownTerms);
  }, [knownTerms]);

  useEffect(() => {
    thresholdRef.current = threshold;
    savePrefs({ threshold, lang, liveFx: false });
  }, [threshold, lang]);

  const recordTelemetry = useCallback((ev: Omit<TelemetryEvent, "timestamp">) => {
    const stamped: TelemetryEvent = { ...ev, timestamp: Date.now() };
    setTelemetry((prev) => [...prev.slice(-240), stamped]);
    setTelemetryTotals((prev) => accumulateTelemetryEvent(prev, stamped));
  }, []);

  const loadLocalModel = useCallback(async () => {
    setBannerError(null);
    try {
      await sharedGlossTriggerEngine.load({
        onProgress: (p) => setModelProgress(p),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setBannerError(
        `GlossTrigger-v2 load failed (${msg}). You can switch Stage 2 to OpenAI, Gemini, or Offline Demo while offline.`,
      );
    }
  }, []);

  // Auto-load local ONNX when selected on first mount if not yet loaded
  useEffect(() => {
    if (config.triggerProvider === "glosstrigger-v2" && modelProgress.status === "idle") {
      void loadLocalModel();
    }
  }, [config.triggerProvider, modelProgress.status, loadLocalModel]);

  const runStage2Trigger = useCallback(
    async (text: string, recentContext?: string[]): Promise<TriggerResult> => {
      const cfg = configRef.current;
      const k = keysRef.current;

      if (cfg.triggerProvider === "glosstrigger-v2") {
        if (!sharedGlossTriggerEngine.isReady) {
          // Graceful fallback to offline heuristic if user starts talking before ONNX finishes downloading
          return extractTermsMock(text);
        }
        const res = await sharedGlossTriggerEngine.score(text, 0.0, 0.4);
        return {
          spans: res.spans,
          domain: res.domain,
          latencyMs: res.latencyMs,
          provider: "glosstrigger-v2",
          model: cfg.triggerModel,
          savedCloudCall: true,
        };
      }

      if (cfg.triggerProvider === "mock") {
        return extractTermsMock(text);
      }

      const ac = new AbortController();
      activeAbortRef.current.add(ac);
      try {
        if (cfg.triggerProvider === "openai-decisions") {
          return await extractTermsOpenAIDecisions({
            text,
            model: cfg.triggerModel,
            apiKey: k.openaiApiKey,
            baseUrl: k.openaiBaseUrl,
            metaPrompt: metaPromptRef.current,
            recentContext,
            signal: ac.signal,
          });
        }
        if (cfg.triggerProvider === "openai") {
          return await extractTermsOpenAI({
            text,
            model: cfg.triggerModel,
            apiKey: k.openaiApiKey,
            baseUrl: k.openaiBaseUrl,
            metaPrompt: metaPromptRef.current,
            signal: ac.signal,
          });
        }
        return await extractTermsGemini({
          text,
          model: cfg.triggerModel,
          apiKey: k.geminiApiKey,
          baseUrl: k.geminiBaseUrl,
          metaPrompt: metaPromptRef.current,
          signal: ac.signal,
        });
      } finally {
        activeAbortRef.current.delete(ac);
      }
    },
    [],
  );

  const triggerGlossForSpan = useCallback(
    async (
      utteranceId: string,
      context: string,
      domain: Utterance["domain"],
      span: ScoredSpan,
      recentContext?: string[],
    ) => {
      const key = normalizePhraseKey(span.phrase);
      if (knownSetRef.current.has(key)) {
        recordTelemetry({
          kind: "gloss",
          provider: configRef.current.glosserProvider,
          model: configRef.current.glosserModel,
          latencyMs: 0,
          costUsd: 0,
          savedCall: true,
        });
        return;
      }
      if (glossedKeysRef.current.has(key)) return;
      glossedKeysRef.current.add(key);

      const cfg = configRef.current;
      const k = keysRef.current;
      const level = levelFromThreshold(thresholdRef.current);
      // Always request bilingual (EN + ZH) from Stage 3 so the Gloss Board's Both / EN / 中文 toggle
      // switches existing and incoming cards instantaneously (<1ms) without re-fetching.
      const currentLang: LangPref = "AUTO";
      const entryId = `gl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      const initialEntry: GlossEntry = {
        id: entryId,
        key,
        phrase: span.phrase,
        context,
        utteranceId,
        domain,
        depth: span.depth,
        level,
        lang: currentLang,
        gloss: "",
        status: "streaming",
        provider: cfg.glosserProvider,
        model: cfg.glosserModel,
        createdAt: Date.now(),
      };
      setGlosses((prev) => [initialEntry, ...prev]);

      const ac = new AbortController();
      activeAbortRef.current.add(ac);
      try {
        const streamFn =
          cfg.glosserProvider === "openai"
            ? streamGlossOpenAI
            : cfg.glosserProvider === "gemini"
              ? streamGlossGemini
              : streamGlossMock;

        const apiKey =
          cfg.glosserProvider === "openai"
            ? k.openaiApiKey
            : cfg.glosserProvider === "gemini"
              ? k.geminiApiKey
              : "";
        const baseUrl =
          cfg.glosserProvider === "openai"
            ? k.openaiBaseUrl
            : cfg.glosserProvider === "gemini"
              ? k.geminiBaseUrl
              : undefined;

        const result = await streamFn({
          phrase: span.phrase,
          context,
          recentContext,
          domain,
          level,
          lang: currentLang,
          metaPrompt: metaPromptRef.current,
          model: cfg.glosserModel,
          apiKey,
          baseUrl,
          signal: ac.signal,
          onToken: (_delta, fullText) => {
            setGlosses((prev) =>
              prev.map((g) => (g.id === entryId ? { ...g, gloss: fullText } : g)),
            );
          },
        });

        setGlosses((prev) =>
          prev.map((g) =>
            g.id === entryId
              ? {
                  ...g,
                  gloss: result.text || g.gloss,
                  status: "done",
                  ttftMs: result.ttftMs,
                  totalMs: result.totalMs,
                  inputTokens: result.inputTokens,
                  outputTokens: result.outputTokens,
                }
              : g,
          ),
        );

        recordTelemetry({
          kind: "gloss",
          provider: cfg.glosserProvider,
          model: cfg.glosserModel,
          latencyMs: result.totalMs,
          ttftMs: result.ttftMs,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          costUsd: estimateTokenCostUsd(cfg.glosserModel, result.inputTokens, result.outputTokens),
          savedCall: false,
        });
      } catch (err) {
        if (ac.signal.aborted) return;
        const msg = err instanceof Error ? err.message : String(err);
        glossedKeysRef.current.delete(key);
        setGlosses((prev) =>
          prev.map((g) =>
            g.id === entryId ? { ...g, status: "error", errorMessage: msg } : g,
          ),
        );
      } finally {
        activeAbortRef.current.delete(ac);
      }
    },
    [recordTelemetry],
  );

  const processUtterance = useCallback(
    async (utteranceId: string, text: string, isPartial: boolean, asrLatencyMs?: number) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      setBannerError(null);

      // Any live/simulated/typed input exits demo display mode cleanly
      if (displaySourceRef.current === "demo") {
        demoStreamerRef.current?.stop();
        displaySourceRef.current = "live";
        setDisplaySource("live");
        setIsDemoStreaming(false);
        setUtterances([]);
        setGlosses([]);
        setDiscourseColorMap(new Map());
        glossedKeysRef.current.clear();
        phraseColorIndexRef.current.clear();
        rollingScanStateRef.current.clear();
        controllerRef.current?.reset();
      }

      const triggerProvider = configRef.current.triggerProvider;

      // Architecture E — Versioned TranscriptDocument + Overlapping Discourse Concept Extractor + ConceptRegistry
      if (isDiscourseTrigger(triggerProvider)) {
        controllerRef.current?.ingestSegment({
          id: utteranceId,
          rawText: cleaned,
          status: isPartial ? "interim" : "final",
          asrLatencyMs,
          asrProvider: configRef.current.asrProvider,
          immediate: !isPartial,
        });
        return;
      }

      const isLocalTrigger =
        triggerProvider === "glosstrigger-v2" || triggerProvider === "mock";

      // Immediately reflect utterance text so transcript feels instant (never wipe existing spans)
      setUtterances((prev) => {
        const exists = prev.some((u) => u.id === utteranceId);
        if (exists) {
          return prev.map((u) =>
            u.id === utteranceId
              ? {
                  ...u,
                  text: cleaned,
                  isPartial,
                  isScanning: isLocalTrigger ? !isPartial : u.isScanning,
                }
              : u,
          );
        }
        return [
          ...prev,
          {
            id: utteranceId,
            text: cleaned,
            isPartial,
            isScanning: isLocalTrigger ? !isPartial : false,
            domain: "tech",
            spans: [],
            createdAt: Date.now(),
            asrLatencyMs,
          },
        ];
      });

      // Path 1 — Ultra-fast local ONNX (`glosstrigger-v2`) or Offline Demo (`mock`): score full text live
      if (isLocalTrigger) {
        const seq = (latestPartialSeqRef.current.get(utteranceId) ?? 0) + 1;
        latestPartialSeqRef.current.set(utteranceId, seq);

        const recentContextSnapshot = recentUtterancesRef.current.slice(-3);
        if (!isPartial) {
          recentUtterancesRef.current = [...recentUtterancesRef.current.slice(-4), cleaned];
        }

        try {
          const trig = await runStage2Trigger(cleaned, recentContextSnapshot);
          if (isPartial && latestPartialSeqRef.current.get(utteranceId) !== seq) {
            return;
          }

          setUtterances((prev) =>
            prev.map((u) =>
              u.id === utteranceId
                ? {
                    ...u,
                    text: cleaned,
                    isPartial,
                    isScanning: false,
                    domain: trig.domain,
                    spans: trig.spans,
                    triggerLatencyMs: trig.latencyMs,
                    triggerProvider: trig.provider,
                  }
                : u,
            ),
          );

          if (!isPartial || trig.provider === "glosstrigger-v2") {
            recordTelemetry({
              kind: "trigger",
              provider: trig.provider,
              model: trig.model,
              latencyMs: trig.latencyMs,
              inputTokens: trig.inputTokens ?? 0,
              outputTokens: trig.outputTokens ?? 0,
              costUsd: estimateTokenCostUsd(
                trig.model,
                trig.inputTokens ?? 0,
                trig.outputTokens ?? 0,
              ),
              savedCall: trig.savedCloudCall,
            });
          }

          const activeSpans = filterSpansForThreshold(
            trig.spans,
            thresholdRef.current,
            knownSetRef.current,
          );
          for (const sp of activeSpans) {
            if (!isPartial) {
              void triggerGlossForSpan(utteranceId, cleaned, trig.domain, sp, recentContextSnapshot);
            } else if (
              trig.provider === "glosstrigger-v2" &&
              sp.end <= cleaned.length - 4 &&
              sp.conf >= 0.55
            ) {
              void triggerGlossForSpan(utteranceId, cleaned, trig.domain, sp, recentContextSnapshot);
            }
          }
        } catch (err) {
          setUtterances((prev) =>
            prev.map((u) => (u.id === utteranceId ? { ...u, isScanning: false } : u)),
          );
          const msg = err instanceof Error ? err.message : String(err);
          setBannerError(msg);
        }
        return;
      }

      // Path 2 — Decoupled Continuous Background Rolling Scanner ("transparent agents layer")
      // Never blocks on silence: slices completed clauses while the speaker is still talking and
      // runs Stage 2 + Stage 3 streams in parallel, snapping spans verbatim onto the live text.
      let scanState = rollingScanStateRef.current.get(utteranceId);
      if (!scanState) {
        scanState = {
          scannedOffset: 0,
          lastScanAtMs: 0,
          inFlightCount: 0,
          finalizedContext: false,
        };
        rollingScanStateRef.current.set(utteranceId, scanState);
      }
      scanState.scannedOffset = Math.min(scanState.scannedOffset, cleaned.length);

      const nowMs = Date.now();
      const slice = extractReadyRollingClause({
        fullText: cleaned,
        scannedOffset: scanState.scannedOffset,
        lastScanAtMs: scanState.lastScanAtMs,
        nowMs,
        isFinal: !isPartial,
      });

      const priorTalkContext = recentUtterancesRef.current.slice(-2);
      if (!isPartial && !scanState.finalizedContext) {
        scanState.finalizedContext = true;
        recentUtterancesRef.current = [...recentUtterancesRef.current.slice(-4), cleaned];
      }

      if (!slice) {
        if (!isPartial && scanState.inFlightCount === 0) {
          rollingScanStateRef.current.delete(utteranceId);
          setUtterances((prev) =>
            prev.map((u) => (u.id === utteranceId && u.isScanning ? { ...u, isScanning: false } : u)),
          );
        }
        return;
      }

      // Synchronously advance cursor before any await so concurrent partials never double-scan
      scanState.scannedOffset = slice.end;
      scanState.lastScanAtMs = nowMs;
      scanState.inFlightCount += 1;

      setUtterances((prev) =>
        prev.map((u) => (u.id === utteranceId ? { ...u, isScanning: true } : u)),
      );

      const prefixText = cleaned.slice(0, slice.start).trim();
      const clauseContext = prefixText ? [...priorTalkContext, prefixText] : priorTalkContext;

      const finishScanSlot = () => {
        const st = rollingScanStateRef.current.get(utteranceId);
        if (!st) {
          setUtterances((prev) =>
            prev.map((u) => (u.id === utteranceId ? { ...u, isScanning: false } : u)),
          );
          return;
        }
        st.inFlightCount = Math.max(0, st.inFlightCount - 1);
        const stillScanning = st.inFlightCount > 0;
        if (!stillScanning && st.finalizedContext) {
          rollingScanStateRef.current.delete(utteranceId);
        }
        setUtterances((prev) =>
          prev.map((u) => (u.id === utteranceId ? { ...u, isScanning: stillScanning } : u)),
        );
      };

      // Branch 2A — Single-Pass Streaming Mode (OpenAI /v1/responses OR Gemini Single-Pass)
      if (isSinglePassTrigger(triggerProvider)) {
        const runSinglePass = async () => {
          const cfg = configRef.current;
          if (!isSinglePassTrigger(cfg.triggerProvider)) {
            finishScanSlot();
            return;
          }
          const k = keysRef.current;
          const level = levelFromThreshold(thresholdRef.current);
          const currentLang: LangPref = "AUTO";
          const ac = new AbortController();
          activeAbortRef.current.add(ac);

          const skipTerms = Array.from(
            new Set([...knownSetRef.current, ...glossedKeysRef.current]),
          );

          let currentDomain: Utterance["domain"] = "tech";
          const glosserProvider: "openai" | "gemini" =
            cfg.triggerProvider === "openai-responses" ? "openai" : "gemini";

          const onDomain = (d: Utterance["domain"]) => {
            currentDomain = d;
            setUtterances((prev) =>
              prev.map((u) => (u.id === utteranceId ? { ...u, domain: d } : u)),
            );
          };

          const onItem = (
            item: SinglePassGlossItem,
            meta: { ttftMs: number; elapsedMs: number },
          ) => {
            const key = normalizePhraseKey(item.span.phrase);
            const canonicalKey = item.canonicalPhrase
              ? normalizePhraseKey(item.canonicalPhrase)
              : null;
            if (
              knownSetRef.current.has(key) ||
              (canonicalKey !== null && knownSetRef.current.has(canonicalKey))
            ) {
              recordTelemetry({
                kind: "gloss",
                provider: glosserProvider,
                model: cfg.triggerModel,
                latencyMs: 0,
                costUsd: 0,
                savedCall: true,
              });
              return;
            }

            // Snap verbatim span back onto the live growing paragraph without wiping prior spans
            setUtterances((prev) =>
              prev.map((u) => {
                if (u.id !== utteranceId) return u;
                const mergedSpans = relocateAndMergeSpans(u.text, u.spans, slice.start, [item.span]);
                return {
                  ...u,
                  domain: currentDomain,
                  spans: mergedSpans,
                  triggerProvider: cfg.triggerProvider,
                };
              }),
            );

            if (
              glossedKeysRef.current.has(key) ||
              (canonicalKey !== null && glossedKeysRef.current.has(canonicalKey))
            ) {
              return;
            }
            glossedKeysRef.current.add(key);
            if (canonicalKey) glossedKeysRef.current.add(canonicalKey);

            const entryId = `gl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            const entry: GlossEntry = {
              id: entryId,
              key,
              phrase: item.span.phrase,
              canonicalPhrase: item.canonicalPhrase,
              context: slice.text,
              utteranceId,
              domain: currentDomain,
              depth: item.span.depth,
              level,
              lang: currentLang,
              gloss: item.formattedGloss,
              status: "done",
              provider: glosserProvider,
              model: cfg.triggerModel,
              ttftMs: meta.ttftMs,
              totalMs: meta.elapsedMs,
              createdAt: Date.now(),
            };
            setGlosses((prev) => [entry, ...prev]);
          };

          try {
            const res =
              cfg.triggerProvider === "openai-responses"
                ? await streamSinglePassOpenAIResponses({
                    utterance: slice.text,
                    recentContext: clauseContext,
                    skipTerms,
                    level,
                    lang: currentLang,
                    metaPrompt: metaPromptRef.current,
                    model: cfg.triggerModel,
                    apiKey: k.openaiApiKey,
                    baseUrl: k.openaiBaseUrl,
                    previousResponseId: openaiResponseIdRef.current,
                    signal: ac.signal,
                    onDomain,
                    onItem,
                  })
                : await streamSinglePassGemini({
                    utterance: slice.text,
                    recentContext: clauseContext,
                    skipTerms,
                    level,
                    lang: currentLang,
                    metaPrompt: metaPromptRef.current,
                    model: cfg.triggerModel,
                    apiKey: k.geminiApiKey,
                    baseUrl: k.geminiBaseUrl,
                    signal: ac.signal,
                    onDomain,
                    onItem,
                  });

            if (cfg.triggerProvider === "openai-responses" && res.responseId) {
              openaiResponseIdRef.current = res.responseId;
            }

            setUtterances((prev) =>
              prev.map((u) =>
                u.id === utteranceId
                  ? {
                      ...u,
                      domain: res.domain,
                      triggerLatencyMs: res.ttftMs,
                      triggerProvider: cfg.triggerProvider,
                    }
                  : u,
              ),
            );

            const callCostUsd = estimateTokenCostUsd(
              cfg.triggerModel,
              res.inputTokens,
              res.outputTokens,
            );
            recordTelemetry({
              kind: "trigger",
              provider: cfg.triggerProvider,
              model: cfg.triggerModel,
              latencyMs: res.totalMs,
              ttftMs: res.ttftMs,
              inputTokens: res.inputTokens,
              outputTokens: res.outputTokens,
              costUsd: callCostUsd,
              savedCall: false,
            });
            if (res.items.length > 0) {
              recordTelemetry({
                kind: "gloss",
                provider: glosserProvider,
                model: cfg.triggerModel,
                latencyMs: res.totalMs,
                ttftMs: res.ttftMs,
                costUsd: 0,
                savedCall: false,
              });
            }
          } catch (err) {
            if (ac.signal.aborted) return;
            const msg = err instanceof Error ? err.message : String(err);
            setBannerError(msg);
          } finally {
            activeAbortRef.current.delete(ac);
            finishScanSlot();
          }
        };

        if (triggerProvider === "openai-responses") {
          // Chain OpenAI stateful previous_response_id in order (now firing mid-sentence on rolling clauses)
          singlePassQueueRef.current = singlePassQueueRef.current.then(runSinglePass, runSinglePass);
        } else {
          // Gemini Single-Pass is stateless — fire every rolling clause completely in parallel!
          void runSinglePass();
        }
        return;
      }

      // Branch 2B — 3-Stage Parallel (`openai-decisions`, `openai`, `gemini`): fire clause immediately
      try {
        const trig = await runStage2Trigger(slice.text, clauseContext);

        setUtterances((prev) =>
          prev.map((u) =>
            u.id === utteranceId
              ? {
                  ...u,
                  domain: trig.domain,
                  spans: relocateAndMergeSpans(u.text, u.spans, slice.start, trig.spans),
                  triggerLatencyMs: trig.latencyMs,
                  triggerProvider: trig.provider,
                }
              : u,
          ),
        );

        recordTelemetry({
          kind: "trigger",
          provider: trig.provider,
          model: trig.model,
          latencyMs: trig.latencyMs,
          inputTokens: trig.inputTokens ?? 0,
          outputTokens: trig.outputTokens ?? 0,
          costUsd: estimateTokenCostUsd(
            trig.model,
            trig.inputTokens ?? 0,
            trig.outputTokens ?? 0,
          ),
          savedCall: trig.savedCloudCall,
        });

        const activeSpans = filterSpansForThreshold(
          trig.spans,
          thresholdRef.current,
          knownSetRef.current,
        );
        for (const sp of activeSpans) {
          void triggerGlossForSpan(utteranceId, slice.text, trig.domain, sp, clauseContext);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setBannerError(msg);
      } finally {
        finishScanSlot();
      }
    },
    [recordTelemetry, runStage2Trigger, triggerGlossForSpan],
  );

  const handleThresholdChange = useCallback(
    (nextThreshold: number) => {
      const t0 = performance.now();
      setThreshold(nextThreshold);
      thresholdRef.current = nextThreshold;

      // Discourse mode projects accepted concepts instantaneously via PipelineController;
      // legacy non-single-pass modes trigger Stage 3 glossing for spans crossing the lowered threshold.
      if (isDiscourseTrigger(configRef.current.triggerProvider)) {
        controllerRef.current?.updateOptions({ threshold: nextThreshold });
      } else if (!isSinglePassTrigger(configRef.current.triggerProvider)) {
        for (const utt of utterances) {
          const newlyVisible = filterSpansForThreshold(utt.spans, nextThreshold, knownSetRef.current);
          for (const sp of newlyVisible) {
            if (!glossedKeysRef.current.has(normalizePhraseKey(sp.phrase))) {
              void triggerGlossForSpan(utt.id, utt.text, utt.domain, sp);
            }
          }
        }
      }
      setRefilterMs(Math.max(0.1, Number((performance.now() - t0).toFixed(2))));
    },
    [triggerGlossForSpan, utterances],
  );

  const handleToggleSimulate = useCallback(() => {
    if (isSimulating) {
      simRef.current?.stop();
      setIsSimulating(false);
      return;
    }
    const talk = SIMULATED_TALKS.find((t) => t.id === selectedTalkId) ?? SIMULATED_TALKS[0];
    if (!simRef.current) simRef.current = new LiveTalkSimulator();
    setIsSimulating(true);
    setBannerError(null);

    simRef.current.start(talk, {
      onPartial: (id, txt) => {
        if (partialTimerRef.current) clearTimeout(partialTimerRef.current);
        partialTimerRef.current = setTimeout(() => {
          void processUtterance(id, txt, true);
        }, 30);
      },
      onFinal: (id, txt) => {
        if (partialTimerRef.current) clearTimeout(partialTimerRef.current);
        void processUtterance(id, txt, false);
      },
      onComplete: () => {
        setIsSimulating(false);
      },
    });
  }, [isSimulating, processUtterance, selectedTalkId]);

  const transcribeAudioChunk = useCallback(
    async (wavBlob: Blob, durationSec: number) => {
      const cfg = configRef.current;
      const k = keysRef.current;
      const useGemini = cfg.asrProvider === "gemini";
      const restGeminiModel =
        cfg.asrProvider === "gemini" && cfg.asrModel !== "gemini-transcribe-live-1"
          ? cfg.asrModel
          : "gemini-3.5-flash-lite";
      const restOpenAIModel =
        cfg.asrProvider === "openai" && cfg.asrModel !== "gpt-live-transcribe"
          ? cfg.asrModel
          : "gpt-transcribe";
      const asrModel = useGemini ? restGeminiModel : restOpenAIModel;

      try {
        if (useGemini) {
          const res = await transcribeGemini({
            audioBlob: wavBlob,
            mimeType: "audio/wav",
            model: asrModel,
            apiKey: k.geminiApiKey,
            baseUrl: k.geminiBaseUrl,
          });
          recordTelemetry({
            kind: "asr",
            provider: "gemini",
            model: asrModel,
            latencyMs: res.latencyMs,
            audioSeconds: durationSec,
            inputTokens: res.inputTokens,
            outputTokens: res.outputTokens,
            costUsd: estimateAudioCostUsd(asrModel, durationSec),
          });
          if (res.text) {
            void processUtterance(`asr_${Date.now()}`, res.text, false, res.latencyMs);
          }
        } else {
          const res = await transcribeOpenAI({
            audioBlob: wavBlob,
            filename: "chunk.wav",
            model: asrModel,
            apiKey: k.openaiApiKey,
            baseUrl: k.openaiBaseUrl,
          });
          recordTelemetry({
            kind: "asr",
            provider: "openai",
            model: asrModel,
            latencyMs: res.latencyMs,
            audioSeconds: durationSec,
            costUsd: estimateAudioCostUsd(asrModel, durationSec),
          });
          if (res.text) {
            void processUtterance(`asr_${Date.now()}`, res.text, false, res.latencyMs);
          }
        }
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : String(err));
      }
    },
    [processUtterance, recordTelemetry],
  );

  const handleToggleMic = useCallback(async () => {
    const resetAudioSignal = () => {
      audioSignalRef.current = { analyser: null, rms: 0, isSpeaking: false };
      setMicLevel(0);
    };

    if (isMicActive) {
      webSpeechRef.current?.stop();
      micChunkerRef.current?.stop();
      realtimeAsrRef.current?.stop();
      geminiLiveAsrRef.current?.stop();
      waveformTapRef.current?.stop();
      setIsMicActive(false);
      resetAudioSignal();
      return;
    }

    demoStreamerRef.current?.stop();
    if (displaySourceRef.current === "demo") {
      displaySourceRef.current = "live";
      setDisplaySource("live");
      setUtterances([]);
      setGlosses([]);
      setDiscourseColorMap(new Map());
      glossedKeysRef.current.clear();
      phraseColorIndexRef.current.clear();
      rollingScanStateRef.current.clear();
      controllerRef.current?.reset();
    }
    setIsDemoStreaming(false);
    setBannerError(null);
    resetAudioSignal();
    const cfg = configRef.current;
    const k = keysRef.current;

    if (cfg.asrProvider === "webspeech" || cfg.asrProvider === "simulator") {
      if (!webSpeechRef.current) webSpeechRef.current = new WebSpeechStreamer();
      if (!waveformTapRef.current) waveformTapRef.current = new MicWaveformTap();
      const interimIdRef = { current: `ws_${Date.now()}` };
      setIsMicActive(true);
      void waveformTapRef.current.start((analyser) => {
        audioSignalRef.current.analyser = analyser;
      });
      webSpeechRef.current.start({
        lang: cfg.asrProvider === "webspeech" ? cfg.asrModel : "zh-CN",
        onInterim: (txt) => {
          const id = interimIdRef.current;
          if (partialTimerRef.current) clearTimeout(partialTimerRef.current);
          partialTimerRef.current = setTimeout(() => {
            void processUtterance(id, txt, true);
          }, 80);
        },
        onFinal: (txt) => {
          if (partialTimerRef.current) clearTimeout(partialTimerRef.current);
          const id = interimIdRef.current;
          interimIdRef.current = `ws_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          void processUtterance(id, txt, false);
        },
        onError: (msg) => {
          setBannerError(msg);
          waveformTapRef.current?.stop();
          setIsMicActive(false);
          resetAudioSignal();
        },
      });
      return;
    }

    // True real-time WebSocket streaming ASR (`gpt-live-transcribe`, 24 kHz PCM16)
    if (cfg.asrProvider === "openai" && cfg.asrModel === "gpt-live-transcribe") {
      if (!realtimeAsrRef.current) realtimeAsrRef.current = new OpenAIRealtimeTranscriber();
      setIsMicActive(true);
      await realtimeAsrRef.current.start({
        model: cfg.asrModel,
        apiKey: k.openaiApiKey,
        baseUrl: k.openaiBaseUrl,
        vocabularyHints: extractVocabularyHints(metaPromptRef.current),
        onAnalyser: (analyser) => {
          audioSignalRef.current.analyser = analyser;
        },
        onSpeechState: (speaking) => {
          audioSignalRef.current.isSpeaking = speaking;
        },
        onLevel: (rms) => {
          audioSignalRef.current.rms = rms;
          setMicLevel(rms);
        },
        onPartial: (id, txt) => {
          if (partialTimerRef.current) clearTimeout(partialTimerRef.current);
          partialTimerRef.current = setTimeout(() => {
            void processUtterance(id, txt, true);
          }, 24);
        },
        onFinal: (id, txt, latencyMs, audioSeconds) => {
          if (partialTimerRef.current) clearTimeout(partialTimerRef.current);
          recordTelemetry({
            kind: "asr",
            provider: "openai",
            model: cfg.asrModel,
            latencyMs,
            audioSeconds,
            costUsd: estimateAudioCostUsd(cfg.asrModel, audioSeconds),
          });
          void processUtterance(id, txt, false, latencyMs);
        },
        onError: (msg) => {
          setBannerError(msg);
          setIsMicActive(false);
          resetAudioSignal();
        },
      });
      return;
    }

    // True continuous WebSocket streaming ASR (`gemini-transcribe-live-1`, 16 kHz PCM16, zero client-side silence gating)
    if (cfg.asrProvider === "gemini" && cfg.asrModel === "gemini-transcribe-live-1") {
      if (!geminiLiveAsrRef.current) geminiLiveAsrRef.current = new GeminiLiveTranscriber();
      setIsMicActive(true);
      await geminiLiveAsrRef.current.start({
        model: cfg.asrModel,
        apiKey: k.geminiApiKey,
        baseUrl: k.geminiBaseUrl,
        vocabularyHints: extractVocabularyHints(metaPromptRef.current),
        onAnalyser: (analyser) => {
          audioSignalRef.current.analyser = analyser;
        },
        onSpeechState: (speaking) => {
          audioSignalRef.current.isSpeaking = speaking;
        },
        onLevel: (rms) => {
          audioSignalRef.current.rms = rms;
          setMicLevel(rms);
        },
        onPartial: (id, txt) => {
          if (partialTimerRef.current) clearTimeout(partialTimerRef.current);
          partialTimerRef.current = setTimeout(() => {
            void processUtterance(id, txt, true);
          }, 24);
        },
        onFinal: (id, txt, latencyMs, audioSeconds) => {
          if (partialTimerRef.current) clearTimeout(partialTimerRef.current);
          recordTelemetry({
            kind: "asr",
            provider: "gemini",
            model: cfg.asrModel,
            latencyMs,
            audioSeconds,
            costUsd: estimateAudioCostUsd(cfg.asrModel, audioSeconds),
          });
          void processUtterance(id, txt, false, latencyMs);
        },
        onError: (msg) => {
          setBannerError(msg);
          setIsMicActive(false);
          resetAudioSignal();
        },
      });
      return;
    }

    if (!micChunkerRef.current) micChunkerRef.current = new VadMicChunker();
    setIsMicActive(true);
    await micChunkerRef.current.start({
      onAnalyser: (analyser) => {
        audioSignalRef.current.analyser = analyser;
      },
      onSpeechState: (speaking) => {
        audioSignalRef.current.isSpeaking = speaking;
      },
      onLevel: (rms) => {
        audioSignalRef.current.rms = rms;
        setMicLevel(rms);
      },
      onChunk: (wavBlob, durationSec) => {
        void transcribeAudioChunk(wavBlob, durationSec);
      },
      onError: (msg) => {
        setBannerError(msg);
        setIsMicActive(false);
        resetAudioSignal();
      },
    });
  }, [isMicActive, processUtterance, recordTelemetry, transcribeAudioChunk]);

  const handleAudioFile = useCallback(
    async (file: File) => {
      setBannerError(null);
      if (configRef.current.asrProvider !== "openai" && configRef.current.asrProvider !== "gemini") {
        setBannerError(
          "Switch Stage 1 (Speech / Input) to OpenAI or Gemini with an API key to transcribe uploaded audio files.",
        );
        return;
      }
      try {
        const chunks = await decodeAudioFileToWavChunks(file, 8);
        for (const c of chunks) {
          await transcribeAudioChunk(c.blob, c.durationSec);
        }
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : "Failed to decode audio file.");
      }
    },
    [transcribeAudioChunk],
  );

  const handleClear = useCallback(() => {
    simRef.current?.stop();
    demoStreamerRef.current?.stop();
    webSpeechRef.current?.stop();
    micChunkerRef.current?.stop();
    realtimeAsrRef.current?.stop();
    geminiLiveAsrRef.current?.stop();
    waveformTapRef.current?.stop();
    audioSignalRef.current = { analyser: null, rms: 0, isSpeaking: false };
    setMicLevel(0);
    for (const ac of activeAbortRef.current) ac.abort();
    activeAbortRef.current.clear();
    controllerRef.current?.reset();
    displaySourceRef.current = "live";
    setDisplaySource("live");
    setIsSimulating(false);
    setIsDemoStreaming(false);
    setIsMicActive(false);
    setUtterances([]);
    setGlosses([]);
    setDiscourseColorMap(new Map());
    setFocusedPhraseKey(null);
    setHoveredPhraseKey(null);
    glossedKeysRef.current.clear();
    phraseColorIndexRef.current.clear();
    rollingScanStateRef.current.clear();
    openaiResponseIdRef.current = null;
    recentUtterancesRef.current = [];
    singlePassQueueRef.current = Promise.resolve();
    setTelemetry([]);
    setTelemetryTotals(createTelemetryTotals());
    sessionStartedRef.current = Date.now();
    setBannerError(null);
  }, []);

  const handleLoadTechDemo = useCallback(() => {
    if (isDemoStreaming) {
      demoStreamerRef.current?.stop();
      setIsDemoStreaming(false);
      setUtterances((prev) =>
        prev.map((u) => (u.isPartial || u.isScanning ? { ...u, isPartial: false, isScanning: false } : u)),
      );
      return;
    }

    simRef.current?.stop();
    demoStreamerRef.current?.stop();
    for (const ac of activeAbortRef.current) ac.abort();
    activeAbortRef.current.clear();
    displaySourceRef.current = "demo";
    setDisplaySource("demo");
    controllerRef.current?.reset();
    setIsSimulating(false);
    setBannerError(null);
    setFocusedPhraseKey(null);
    setHoveredPhraseKey(null);
    glossedKeysRef.current.clear();
    phraseColorIndexRef.current.clear();
    rollingScanStateRef.current.clear();
    setDiscourseColorMap(new Map());
    setUtterances([]);
    setGlosses([]);

    if (!demoStreamerRef.current) {
      demoStreamerRef.current = new DemoTalkStreamer();
    }
    setIsDemoStreaming(true);

    demoStreamerRef.current.start({
      onUtteranceUpdate: (utt) => {
        setUtterances((prev) => {
          const idx = prev.findIndex((u) => u.id === utt.id);
          if (idx < 0) return [...prev, utt];
          const next = [...prev];
          next[idx] = utt;
          return next;
        });
      },
      onTermCaught: (_uttId, _span, entry) => {
        glossedKeysRef.current.add(entry.key);
        setGlosses((prev) => [entry, ...prev.filter((g) => g.id !== entry.id)]);
      },
      onGlossDelta: (entryId, text) => {
        setGlosses((prev) =>
          prev.map((g) => (g.id === entryId ? { ...g, gloss: text, status: "streaming" } : g)),
        );
      },
      onGlossDone: (entryId) => {
        setGlosses((prev) =>
          prev.map((g) => (g.id === entryId ? { ...g, status: "done" } : g)),
        );
      },
      onComplete: () => {
        setIsDemoStreaming(false);
      },
    });
  }, [isDemoStreaming]);

  const handleRestoreKnown = useCallback((termKey: string) => {
    setKnownTerms((prev) => prev.filter((k) => k !== termKey));
  }, []);

  useEffect(() => {
    return () => {
      simRef.current?.stop();
      demoStreamerRef.current?.stop();
      webSpeechRef.current?.stop();
      micChunkerRef.current?.stop();
      realtimeAsrRef.current?.stop();
      geminiLiveAsrRef.current?.stop();
      waveformTapRef.current?.stop();
      controllerRef.current?.reset();
      for (const ac of activeAbortRef.current) ac.abort();
    };
  }, []);

  const knownSet = useMemo(() => {
    const set = new Set<string>();
    for (const term of knownTerms) {
      const norm = normalizePhraseKey(term);
      if (norm) set.add(norm);
      const folded = normalizeConceptKey(term);
      if (folded) set.add(folded);
    }
    return set;
  }, [knownTerms]);
  const filteredByDepthCount = useMemo(() => {
    const visibleKeys = new Set<string>();
    const hiddenKeys = new Set<string>();
    for (const g of glosses) {
      if (knownSet.has(g.key)) continue;
      if (g.depth >= threshold) visibleKeys.add(g.key);
      else hiddenKeys.add(g.key);
    }
    for (const utt of utterances) {
      for (const sp of utt.spans) {
        const key = sp.conceptKey ?? normalizePhraseKey(sp.phrase);
        if (!key || knownSet.has(key)) continue;
        if (sp.depth >= threshold) visibleKeys.add(key);
        else hiddenKeys.add(key);
      }
    }
    let count = 0;
    for (const k of hiddenKeys) {
      if (!visibleKeys.has(k)) count += 1;
    }
    return count;
  }, [glosses, utterances, threshold, knownSet]);
  const phraseColorMap = useMemo(() => {
    if (isDiscourseTrigger(config.triggerProvider) && displaySource === "live") {
      return discourseColorMap;
    }
    const map = new Map<string, number>(phraseColorIndexRef.current);
    let nextIdx = map.size;
    for (const utt of utterances) {
      for (const sp of utt.spans) {
        const key = sp.conceptKey ?? normalizePhraseKey(sp.phrase);
        if (key && !map.has(key)) {
          map.set(key, nextIdx);
          phraseColorIndexRef.current.set(key, nextIdx);
          nextIdx += 1;
        }
      }
    }
    // Include any remaining gloss entries (oldest-first so sequence stays chronological)
    for (let i = glosses.length - 1; i >= 0; i--) {
      const key = glosses[i].key;
      if (key && !map.has(key)) {
        map.set(key, nextIdx);
        phraseColorIndexRef.current.set(key, nextIdx);
        nextIdx += 1;
      }
    }
    return map;
  }, [config.triggerProvider, displaySource, discourseColorMap, utterances, glosses]);
  const stats = useMemo(
    () => aggregateTelemetry(telemetry, sessionStartedRef.current, Date.now(), telemetryTotals),
    [telemetry, telemetryTotals],
  );

  const activePhraseKey = hoveredPhraseKey ?? focusedPhraseKey;

  return (
    <div className="relative flex min-h-dvh w-screen flex-col bg-[var(--gs-canvas)] text-[var(--gs-ink-1)] lg:h-dvh lg:overflow-hidden">
      {/* Slim Top Command Bar (52px) */}
      <HeaderBar
        config={config}
        keys={effectiveKeys}
        modelProgress={modelProgress}
        metaPrompt={metaPrompt}
        metaPromptOpen={metaPromptOpen}
        onToggleMetaPrompt={() => {
          setMetaPromptOpen((v) => !v);
          setPipelineOpen(false);
        }}
        pipelineOpen={pipelineOpen}
        onTogglePipeline={() => {
          setPipelineOpen((v) => !v);
          setMetaPromptOpen(false);
        }}
        threshold={threshold}
        onThresholdChange={handleThresholdChange}
        displayLang={lang}
        onDisplayLangChange={setLang}
        isMicActive={isMicActive}
        micLevel={micLevel}
        hasContent={utterances.length > 0 || glosses.length > 0}
        onToggleMic={() => void handleToggleMic()}
        onClear={handleClear}
        onOpenKeys={() => setKeysOpen(true)}
        onOpenHowItWorks={() => setHowItWorksOpen(true)}
      />

      {/* Floating Meta-Prompt Mode & Custom Prompt Popover */}
      <MetaPromptPanel
        isOpen={metaPromptOpen}
        metaPrompt={metaPrompt}
        onChange={setMetaPrompt}
        onTestSample={(sample) => void processUtterance(`sample_${Date.now()}`, sample, false)}
        onClose={() => setMetaPromptOpen(false)}
      />

      {/* Collapsible Pipeline / Presets / Simulator / Audio Drawer (0px during live listening) */}
      {pipelineOpen && (
        <PipelineToolbar
          config={config}
          onConfigChange={setConfig}
          threshold={threshold}
          onThresholdChange={handleThresholdChange}
          displayLang={lang}
          onDisplayLangChange={setLang}
          selectedTalkId={selectedTalkId}
          onSelectTalkId={setSelectedTalkId}
          isSimulating={isSimulating}
          onToggleSimulate={handleToggleSimulate}
          onAudioFile={(f) => void handleAudioFile(f)}
          modelProgress={modelProgress}
          onLoadLocalModel={() => void loadLocalModel()}
          refilterMs={refilterMs}
          onClose={() => setPipelineOpen(false)}
        />
      )}

      {/* Slim transient banners (only shown when actively loading ONNX or on error) */}
      {modelProgress.status === "loading" && modelProgress.totalBytes ? (
        <div className="shrink-0 border-b border-[var(--gs-border)] bg-[var(--gs-surface)] px-4 py-1.5 text-[11px] text-[var(--gs-ink-2)]">
          <div className="flex items-center justify-between font-mono-tabular">
            <span>
              {modelProgress.stage === "cache"
                ? "Loading GlossTrigger-v2 from IndexedDB cache..."
                : "Downloading GlossTrigger-v2 INT8 ONNX from Hugging Face..."}
            </span>
            <span>
              {((modelProgress.loadedBytes ?? 0) / 1048576).toFixed(1)} /{" "}
              {(modelProgress.totalBytes / 1048576).toFixed(1)} MB
            </span>
          </div>
          <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[var(--gs-surface-muted)]">
            <div
              className="h-full rounded-full bg-[var(--gs-ink-1)] transition-all"
              style={{
                width: `${Math.min(
                  100,
                  Math.round(((modelProgress.loadedBytes ?? 0) / modelProgress.totalBytes) * 100),
                )}%`,
              }}
            />
          </div>
        </div>
      ) : null}

      {bannerError && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--gs-live-border)] bg-[var(--gs-live-soft)] px-4 py-1.5 text-[12px] text-[var(--gs-live)]">
          <span>{bannerError}</span>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            className="shrink-0 cursor-pointer font-medium text-[var(--gs-live)] hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Unified Centered Spatial Canvas with Connected Surrounding Annotations */}
      <main className="flex flex-1 min-h-0 flex-col">
        <SpatialStage
          utterances={utterances}
          glosses={glosses}
          threshold={threshold}
          knownTerms={knownTerms}
          knownKeys={knownSet}
          filteredSpanCount={filteredByDepthCount}
          phraseColorMap={phraseColorMap}
          focusedPhraseKey={focusedPhraseKey}
          activePhraseKey={activePhraseKey}
          metaPrompt={metaPrompt}
          displayLang={lang}
          isMicActive={isMicActive}
          isDemoStreaming={isDemoStreaming}
          audioSignalRef={audioSignalRef}
          onShowAllTerms={() => handleThresholdChange(0.34)}
          onToggleMic={() => void handleToggleMic()}
          onLoadTechDemo={handleLoadTechDemo}
          onSelectPhrase={(key) => setFocusedPhraseKey((prev) => (prev === key ? null : key))}
          onHoverPhrase={setHoveredPhraseKey}
          onSubmitText={(txt) => void processUtterance(`txt_${Date.now()}`, txt, false)}
        />
      </main>

      {/* Quiet Fixed-Height 36px Status & Telemetry Strip */}
      <TelemetryBar
        stats={stats}
        knownTerms={knownTerms}
        onRestoreKnown={handleRestoreKnown}
        isMicActive={isMicActive}
        isStreaming={isDemoStreaming || isSimulating}
      />

      <ApiKeyModal
        key={keysOpen ? "open" : "closed"}
        isOpen={keysOpen}
        keys={keys}
        envProxy={envProxy}
        onSave={setKeys}
        onClose={() => setKeysOpen(false)}
      />

      <HowItWorksModal isOpen={howItWorksOpen} onClose={() => setHowItWorksOpen(false)} />
    </div>
  );
}
export default App;
