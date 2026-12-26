import {
  isDiscourseTrigger,
  type ApiKeys,
  type AsrProvider,
  type AudienceLevel,
  type Concept,
  type GlossEntry,
  type LangPref,
  type MetaPromptConfig,
  type PipelineConfig,
  type TelemetryEvent,
  type TelemetryTotals,
  type TranscriptSegmentStatus,
  type Utterance,
} from "../types";
import {
  applyDiscourseConceptPlan,
  createConceptRegistry,
  initConceptGloss,
  normalizeConceptKey,
  projectRegistryToStageState,
  reconcileSegmentRevision,
  setSegmentsScanning,
  updateConceptGloss,
  type ConceptRegistryState,
  type ProjectedStageState,
} from "./conceptRegistry";
import {
  accumulateTelemetryEvent,
  createTelemetryTotals,
  estimateAudioCostUsd,
  estimateTokenCostUsd,
} from "./pricing";
import {
  extractDiscourseConceptsGemini,
  extractDiscourseConceptsOpenAI,
  type DiscourseExtractionResult,
} from "./providers/discourseExtractor";
import { streamGlossGemini } from "./providers/gemini";
import { streamGlossMock } from "./providers/mock";
import { streamGlossOpenAI } from "./providers/openai";
import { parseBilingualGloss } from "./providers/prompts";
import {
  buildOverlappingWindow,
  createTranscriptDocument,
  upsertTranscriptSegment,
  type OverlappingWindow,
  type TranscriptDocumentState,
} from "./transcriptDocument";

export interface ControllerSnapshot extends ProjectedStageState {
  doc: TranscriptDocumentState;
  registry: ConceptRegistryState;
  telemetryEvents: TelemetryEvent[];
  telemetryTotals: TelemetryTotals;
}

export type ExtractConceptsFn = (params: {
  window: OverlappingWindow;
  existingConcepts: readonly Concept[];
  knownTerms: readonly string[];
  level?: AudienceLevel;
  metaPrompt: MetaPromptConfig;
  config: PipelineConfig;
  apiKeys: ApiKeys;
  signal: AbortSignal;
}) => Promise<DiscourseExtractionResult>;

export type StreamConceptGlossFn = (params: {
  concept: Concept;
  context: string;
  config: PipelineConfig;
  apiKeys: ApiKeys;
  threshold: number;
  level?: AudienceLevel;
  lang: LangPref;
  metaPrompt: MetaPromptConfig;
  signal: AbortSignal;
  onDelta: (delta: string) => void;
  onDone: (meta: {
    text?: string;
    ttftMs: number;
    totalMs: number;
    inputTokens?: number;
    outputTokens?: number;
  }) => void;
  onError: (msg: string) => void;
}) => Promise<void>;

export interface PipelineControllerOptions {
  config: PipelineConfig;
  apiKeys: ApiKeys;
  threshold: number;
  /** How to explain an idea, independent of the threshold for showing notes. */
  level?: AudienceLevel;
  lang: LangPref;
  knownTerms: string[];
  metaPrompt: MetaPromptConfig;
  /** Coalescing interval for interim live speech scans in ms (default 1350ms) */
  interimCadenceMs?: number;
  /** Minimum non-whitespace characters before scanning an active interim segment (default 12) */
  minInterimChars?: number;
  /** Injectable extractor for deterministic unit/replay testing */
  extractConceptsFn?: ExtractConceptsFn;
  /** Injectable glosser for deterministic unit/replay testing */
  streamGlossFn?: StreamConceptGlossFn;
  onStateChange?: (snapshot: ControllerSnapshot) => void;
  onTelemetryEvent?: (event: TelemetryEvent) => void;
  onError?: (msg: string) => void;
}

export interface IngestSegmentInput {
  id: string;
  rawText: string;
  status: TranscriptSegmentStatus;
  nowMs?: number;
  audioSeconds?: number;
  asrLatencyMs?: number;
  asrProvider?: AsrProvider;
  /** Skip interim debounce and scan immediately (e.g. typed input or finalized segment) */
  immediate?: boolean;
}

const defaultExtractConcepts: ExtractConceptsFn = async (params) => {
  if (params.config.triggerProvider === "gemini-discourse") {
    return extractDiscourseConceptsGemini({
      window: params.window,
      existingConcepts: params.existingConcepts,
      knownTerms: params.knownTerms,
      level: params.level,
      metaPrompt: params.metaPrompt,
      model: params.config.triggerModel,
      apiKey: params.apiKeys.geminiApiKey,
      baseUrl: params.apiKeys.geminiBaseUrl,
      signal: params.signal,
    });
  }
  return extractDiscourseConceptsOpenAI({
    window: params.window,
    existingConcepts: params.existingConcepts,
    knownTerms: params.knownTerms,
    level: params.level,
    metaPrompt: params.metaPrompt,
    model: params.config.triggerModel,
    apiKey: params.apiKeys.openaiApiKey,
    baseUrl: params.apiKeys.openaiBaseUrl,
    signal: params.signal,
  });
};

const defaultStreamConceptGloss: StreamConceptGlossFn = async (params) => {
  const { concept, context, config, apiKeys, level = "L1", metaPrompt, signal } = params;
  // Present the canonical bilingual concept cleanly so Stage 3 explains the true concept (never rationalizes a typo)
  const canonicalPhrase =
    concept.canonicalEn && concept.canonicalZh
      ? `${concept.canonicalEn} (${concept.canonicalZh})`
      : concept.canonicalEn || concept.canonicalZh;

  // Always request bilingual (EN + ZH) so Both / EN / 中文 toggle switches cards instantaneously (<1ms)
  const bilingualLang: LangPref = "AUTO";

  try {
    let result: {
      text: string;
      ttftMs: number;
      totalMs: number;
      inputTokens: number;
      outputTokens: number;
    };

    if (config.glosserProvider === "gemini") {
      result = await streamGlossGemini({
        phrase: canonicalPhrase,
        context,
        domain: concept.domain,
        level,
        lang: bilingualLang,
        preferredLang: params.lang,
        metaPrompt,
        model: config.glosserModel,
        apiKey: apiKeys.geminiApiKey,
        baseUrl: apiKeys.geminiBaseUrl,
        signal,
        onToken: (delta) => params.onDelta(delta),
      });
    } else if (config.glosserProvider === "openai") {
      result = await streamGlossOpenAI({
        phrase: canonicalPhrase,
        context,
        domain: concept.domain,
        level,
        lang: bilingualLang,
        preferredLang: params.lang,
        metaPrompt,
        model: config.glosserModel,
        apiKey: apiKeys.openaiApiKey,
        baseUrl: apiKeys.openaiBaseUrl,
        signal,
        onToken: (delta) => params.onDelta(delta),
      });
    } else {
      result = await streamGlossMock({
        phrase: concept.canonicalEn || concept.canonicalZh,
        context,
        domain: concept.domain,
        level,
        lang: bilingualLang,
        preferredLang: params.lang,
        metaPrompt,
        model: config.glosserModel,
        apiKey: "",
        signal,
        onToken: (delta) => params.onDelta(delta),
      });
    }

    if (signal.aborted) return;
    params.onDone({
      text: result.text,
      ttftMs: result.ttftMs,
      totalMs: result.totalMs,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
    });
  } catch (err) {
    if (signal.aborted) return;
    params.onError(err instanceof Error ? err.message : String(err));
  }
};

/**
 * Authoritative semantic pipeline controller for Architecture E.
 *
 * Owns:
 * - Versioned TranscriptDocument
 * - Authoritative Bilingual ConceptRegistry (1 Concept = 1 identity = 1 color = 1 card)
 * - Bounded-concurrency coalescing discourse scheduler (never drops trailing updates, never piles up)
 * - Concept-keyed Stage 3 bilingual SSE glossing with atomic cancellation on withdrawal
 * - Accurate cumulative telemetry totals (independent of rolling 240-event latency ring buffer)
 */
export class PipelineController {
  private doc: TranscriptDocumentState = createTranscriptDocument();
  private registry: ConceptRegistryState = createConceptRegistry();
  private telemetryEvents: TelemetryEvent[] = [];
  private telemetryTotals: TelemetryTotals = createTelemetryTotals();

  private config: PipelineConfig;
  private apiKeys: ApiKeys;
  private threshold: number;
  private level: AudienceLevel;
  private lang: LangPref;
  private knownTerms: string[];
  private knownKeys: Set<string>;
  private metaPrompt: MetaPromptConfig;

  private readonly interimCadenceMs: number;
  private readonly minInterimChars: number;
  private readonly extractConceptsFn: ExtractConceptsFn;
  private readonly streamGlossFn: StreamConceptGlossFn;
  private readonly onStateChange?: (snapshot: ControllerSnapshot) => void;
  private readonly onTelemetryEvent?: (event: TelemetryEvent) => void;
  private readonly onError?: (msg: string) => void;

  private epoch = 0;
  private inFlightExtraction = false;
  private dirty = false;
  private pendingImmediate = false;
  private lastExtractedFingerprint = "";
  private lastExtractionStartMs = 0;
  private processedFinalRevisions = new Map<string, number>();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private extractionAbort: AbortController | null = null;
  private glossAborts = new Map<string, AbortController>();
  private activeGlossPromises = new Set<Promise<void>>();
  private extractionIdleResolvers: Array<() => void> = [];

  constructor(options: PipelineControllerOptions) {
    this.config = options.config;
    this.apiKeys = options.apiKeys;
    this.threshold = options.threshold;
    this.level = options.level ?? "L1";
    this.lang = options.lang;
    this.knownTerms = [...options.knownTerms];
    this.knownKeys = new Set(options.knownTerms.map(normalizeConceptKey).filter(Boolean));
    this.metaPrompt = options.metaPrompt;
    this.interimCadenceMs = options.interimCadenceMs ?? 1350;
    this.minInterimChars = options.minInterimChars ?? 12;
    this.extractConceptsFn = options.extractConceptsFn ?? defaultExtractConcepts;
    this.streamGlossFn = options.streamGlossFn ?? defaultStreamConceptGloss;
    this.onStateChange = options.onStateChange;
    this.onTelemetryEvent = options.onTelemetryEvent;
    this.onError = options.onError;
  }

  /**
   * Cancels any queued debounce timer, in-flight extraction, and active Stage 3 gloss streams
   * without erasing the accumulated document or concepts. Used when leaving discourse mode
   * or switching trigger providers so stale runs cannot fire under a mismatched config.
   */
  cancelPendingWork(): void {
    this.epoch += 1;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.extractionAbort?.abort();
    this.extractionAbort = null;
    for (const ac of this.glossAborts.values()) ac.abort();
    this.glossAborts.clear();
    this.inFlightExtraction = false;
    this.dirty = false;
    this.pendingImmediate = false;
    // Clear incomplete (pending/streaming) gloss placeholders so interrupted cards can cleanly resume
    const hasIncompleteGloss = this.registry.concepts.some(
      (c) => c.gloss && (c.gloss.status === "pending" || c.gloss.status === "streaming"),
    );
    if (hasIncompleteGloss) {
      this.registry = {
        ...this.registry,
        concepts: this.registry.concepts.map((c) =>
          c.gloss && (c.gloss.status === "pending" || c.gloss.status === "streaming")
            ? { ...c, gloss: undefined }
            : c,
        ),
      };
    }
    const scanningIds = Object.entries(this.registry.segmentMeta)
      .filter(([, meta]) => meta.isScanning)
      .map(([id]) => id);
    if (scanningIds.length > 0) {
      this.registry = setSegmentsScanning(this.registry, scanningIds, false);
    }
    this.checkIdleResolvers();
  }

  /**
   * Launches Stage 3 bilingual glossing for any visible, non-withdrawn concept currently
   * missing a completed gloss (e.g. interrupted by a discourse-provider switch, or imported
   * from a legacy pipeline span that was previously below the sensitivity threshold).
   */
  private ensureVisibleConceptGlosses(fallbackContext?: string): boolean {
    if (!isDiscourseTrigger(this.config.triggerProvider)) return false;
    const segById = new Map(this.doc.segments.map((s) => [s.id, s]));
    const defaultCtx =
      fallbackContext ??
      this.doc.segments
        .slice(-4)
        .map((s) => s.rawText)
        .join(" ")
        .trim();
    let launchedAny = false;
    const runEpoch = this.epoch;
    for (const concept of this.registry.concepts) {
      if (concept.status === "withdrawn" || concept.gloss) continue;
      if (concept.depth < this.threshold) continue;
      const keysToCheck = [concept.canonicalEn, concept.canonicalZh, ...concept.aliases];
      if (
        keysToCheck.some((k) => {
          const nk = normalizeConceptKey(k);
          return nk && this.knownKeys.has(nk);
        })
      ) {
        continue;
      }
      const primary =
        concept.mentions.find((m) => m.id === concept.primaryMentionId) ?? concept.mentions[0];
      const primarySeg = primary ? segById.get(primary.segmentId) : undefined;
      if (!primary || !primarySeg) continue;
      this.launchConceptGloss(concept.id, primarySeg.rawText || defaultCtx, runEpoch);
      launchedAny = true;
    }
    return launchedAny;
  }

  updateOptions(patch: {
    config?: PipelineConfig;
    apiKeys?: ApiKeys;
    threshold?: number;
    level?: AudienceLevel;
    lang?: LangPref;
    knownTerms?: string[];
    metaPrompt?: MetaPromptConfig;
  }): void {
    let shouldEmit = false;
    let shouldResumeMissingGlosses = false;
    if (patch.config) {
      const prevTrigger = this.config.triggerProvider;
      const nextTrigger = patch.config.triggerProvider;
      const switchingAwayFromDiscourse =
        isDiscourseTrigger(prevTrigger) && !isDiscourseTrigger(nextTrigger);
      const changingTriggerProvider = prevTrigger !== nextTrigger;
      if (switchingAwayFromDiscourse || changingTriggerProvider) {
        this.cancelPendingWork();
        if (isDiscourseTrigger(nextTrigger)) {
          shouldResumeMissingGlosses = true;
          shouldEmit = true;
        }
      }
      this.config = patch.config;
    }
    if (patch.apiKeys) this.apiKeys = patch.apiKeys;
    if (patch.level !== undefined) this.level = patch.level;
    if (patch.threshold !== undefined && patch.threshold !== this.threshold) {
      const lowered = patch.threshold < this.threshold;
      this.threshold = patch.threshold;
      shouldEmit = true;
      if (lowered) shouldResumeMissingGlosses = true;
    }
    if (patch.lang !== undefined && patch.lang !== this.lang) {
      this.lang = patch.lang;
      shouldEmit = true;
    }
    if (patch.knownTerms) {
      this.knownTerms = [...patch.knownTerms];
      this.knownKeys = new Set(patch.knownTerms.map(normalizeConceptKey).filter(Boolean));
      shouldEmit = true;
      shouldResumeMissingGlosses = true;
    }
    if (patch.metaPrompt) this.metaPrompt = patch.metaPrompt;
    if (shouldResumeMissingGlosses && isDiscourseTrigger(this.config.triggerProvider)) {
      if (this.ensureVisibleConceptGlosses()) {
        shouldEmit = true;
      }
    }
    if (shouldEmit && isDiscourseTrigger(this.config.triggerProvider)) {
      this.emit();
    }
  }

  /**
   * Hydrates finalized transcript utterances, gloss cards, and colors produced by a legacy
   * pipeline mode into the controller so switching modes preserves full session history.
   */
  seedExternalHistory(
    utterances: readonly Utterance[],
    glosses: readonly GlossEntry[],
    phraseColorMap?: ReadonlyMap<string, number>,
  ): void {
    this.cancelPendingWork();
    this.lastExtractedFingerprint = "";
    this.doc = createTranscriptDocument();
    this.registry = createConceptRegistry();
    this.processedFinalRevisions.clear();

    const colorMap: Record<string, number> = {};
    let nextColor = 0;
    if (phraseColorMap) {
      for (const [k, idx] of phraseColorMap.entries()) {
        colorMap[k] = idx;
        if (idx >= nextColor) nextColor = idx + 1;
      }
    }

    const segById = new Map<string, { id: string; text: string; revision: number }>();
    for (const utt of utterances) {
      const up = upsertTranscriptSegment(this.doc, {
        id: utt.id,
        rawText: utt.text,
        status: utt.isPartial ? "interim" : "final",
        nowMs: utt.createdAt,
        asrLatencyMs: utt.asrLatencyMs,
      });
      this.doc = up.doc;
      if (!utt.isPartial) {
        this.processedFinalRevisions.set(up.segment.id, up.segment.revision);
      }
      segById.set(up.segment.id, {
        id: up.segment.id,
        text: up.segment.rawText,
        revision: up.segment.revision,
      });
    }

    const glossByKey = new Map<string, GlossEntry>();
    for (const g of glosses) {
      const k = normalizeConceptKey(g.key || g.phrase);
      if (k && !glossByKey.has(k)) glossByKey.set(k, g);
    }

    const concepts: Concept[] = [];
    const byCanonicalKey: Record<string, string> = {};
    const byAliasKey: Record<string, string> = {};
    let seq = 1;

    for (const utt of utterances) {
      const seg = segById.get(utt.id);
      if (!seg) continue;
      for (const sp of utt.spans) {
        const key = sp.conceptKey || normalizeConceptKey(sp.phrase);
        if (!key) continue;
        const g = glossByKey.get(key) ?? glossByKey.get(normalizeConceptKey(sp.phrase));
        const existingId = byCanonicalKey[key];
        if (existingId) {
          const existing = concepts.find((c) => c.id === existingId);
          if (existing && !existing.mentions.some((m) => m.segmentId === seg.id && m.start === sp.start)) {
            existing.mentions.push({
              id: `m_${existing.id}_${existing.mentions.length + 1}`,
              conceptId: existing.id,
              segmentId: seg.id,
              revision: seg.revision,
              start: sp.start,
              end: sp.end,
              surface: sp.phrase,
              role: "repeat",
            });
          }
          continue;
        }
        const conceptId = `c_${seq++}`;
        const mentionId = `m_${conceptId}_1`;
        const canonicalEn = g?.canonicalEn ?? (/[A-Za-z]/.test(g?.phrase ?? sp.phrase) ? (g?.phrase ?? sp.phrase) : "");
        const canonicalZh = g?.canonicalZh ?? (/[\u4e00-\u9fff]/.test(g?.phrase ?? sp.phrase) ? (g?.phrase ?? sp.phrase) : "");
        const parsedGloss = g?.gloss ? parseBilingualGloss(g.gloss) : null;
        if (colorMap[key] === undefined) {
          colorMap[key] = nextColor++;
        }
        const concept: Concept = {
          id: conceptId,
          canonicalKey: key,
          canonicalEn: canonicalEn || sp.phrase,
          canonicalZh,
          aliases: g?.aliases ? [...g.aliases] : [sp.phrase],
          mentions: [
            {
              id: mentionId,
              conceptId,
              segmentId: seg.id,
              revision: seg.revision,
              start: sp.start,
              end: sp.end,
              surface: sp.phrase,
              role: "primary",
            },
          ],
          primaryMentionId: mentionId,
          domain: g?.domain ?? utt.domain,
          difficulty: sp.depth >= 0.78 ? "L3" : sp.depth >= 0.55 ? "L2" : "L1",
          depth: g?.depth ?? sp.depth,
          salience: sp.salience ?? g?.salience ?? "supporting",
          salienceScore: sp.salienceScore ?? g?.salienceScore ?? 0.65,
          status: "confirmed",
          gloss: g
            ? {
                level: g.level,
                en: parsedGloss?.en ?? "",
                zh: parsedGloss?.zh ?? "",
                formatted: g.gloss,
                status: g.status === "error" ? "error" : g.status === "done" ? "done" : "done",
                errorMessage: g.errorMessage,
                provider: g.provider,
                model: g.model,
                ttftMs: g.ttftMs,
                totalMs: g.totalMs,
                inputTokens: g.inputTokens,
                outputTokens: g.outputTokens,
              }
            : undefined,
          createdAt: g?.createdAt ?? utt.createdAt,
          updatedAt: g?.createdAt ?? utt.createdAt,
        };
        concepts.push(concept);
        byCanonicalKey[key] = conceptId;
        const surfNorm = normalizeConceptKey(sp.phrase);
        if (surfNorm) byAliasKey[surfNorm] = conceptId;
      }
    }

      this.registry = {
        concepts,
        byCanonicalKey,
        byAliasKey,
        domain: utterances[utterances.length - 1]?.domain ?? "tech",
        segmentMeta: {},
        colorIndexByKey: colorMap,
        nextColorIndex: nextColor,
        nextConceptSeq: seq,
      };
      this.ensureVisibleConceptGlosses();
    }

  getSnapshot(): ControllerSnapshot {
    const projected = projectRegistryToStageState({
      doc: this.doc,
      registry: this.registry,
      threshold: this.threshold,
      level: this.level,
      lang: this.lang,
      knownKeys: this.knownKeys,
    });
    return {
      ...projected,
      doc: this.doc,
      registry: this.registry,
      telemetryEvents: this.telemetryEvents,
      telemetryTotals: this.telemetryTotals,
    };
  }

  recordTelemetry(ev: TelemetryEvent): void {
    this.telemetryTotals = accumulateTelemetryEvent(this.telemetryTotals, ev);
    this.telemetryEvents = [...this.telemetryEvents.slice(-240), ev];
    this.onTelemetryEvent?.(ev);
  }

  private emit(): void {
    this.onStateChange?.(this.getSnapshot());
  }

  private abortGlossForConcepts(conceptIds: readonly string[]): void {
    for (const id of conceptIds) {
      const ac = this.glossAborts.get(id);
      if (ac) {
        ac.abort();
        this.glossAborts.delete(id);
      }
    }
  }

  private checkIdleResolvers(): void {
    if (!this.inFlightExtraction && !this.dirty && !this.debounceTimer && this.activeGlossPromises.size === 0) {
      const resolvers = this.extractionIdleResolvers.splice(0);
      for (const r of resolvers) r();
    }
  }

  /** Awaits completion of all scheduled extractions and in-flight Stage 3 gloss streams (useful for tests/replay). */
  flush(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
      this.dirty = true;
      this.pendingImmediate = true;
      void this.pumpExtraction();
    }
    if (!this.inFlightExtraction && !this.dirty && !this.debounceTimer && this.activeGlossPromises.size === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.extractionIdleResolvers.push(resolve);
    });
  }

  reset(): void {
    this.epoch += 1;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.extractionAbort?.abort();
    this.extractionAbort = null;
    for (const ac of this.glossAborts.values()) ac.abort();
    this.glossAborts.clear();
    this.inFlightExtraction = false;
    this.dirty = false;
    this.pendingImmediate = false;
    this.lastExtractedFingerprint = "";
    this.lastExtractionStartMs = 0;
    this.processedFinalRevisions.clear();
    this.doc = createTranscriptDocument();
    this.registry = createConceptRegistry();
    this.telemetryEvents = [];
    this.telemetryTotals = createTelemetryTotals();
    this.emit();
    this.checkIdleResolvers();
  }

  /**
   * Primary ingestion entry point for streaming interim deltas, finalized turns, and typed text.
   */
  ingestSegment(input: IngestSegmentInput): void {
    const now = input.nowMs ?? Date.now();
    const audioDurationMs =
      input.audioSeconds !== undefined ? Math.round(input.audioSeconds * 1000) : undefined;

    const up = upsertTranscriptSegment(this.doc, {
      id: input.id,
      rawText: input.rawText,
      status: input.status,
      nowMs: now,
      audioDurationMs,
      asrLatencyMs: input.asrLatencyMs,
      asrProvider: input.asrProvider ?? this.config.asrProvider,
    });
    this.doc = up.doc;

    if (input.status === "final" && input.audioSeconds && input.audioSeconds > 0) {
      this.recordTelemetry({
        kind: "asr",
        provider: input.asrProvider ?? this.config.asrProvider,
        model: this.config.asrModel,
        latencyMs: input.asrLatencyMs ?? 0,
        audioSeconds: input.audioSeconds,
        costUsd: estimateAudioCostUsd(this.config.asrModel, input.audioSeconds),
        timestamp: now,
      });
    }

    // Immediately re-anchor existing concepts on this segment revision (zero highlight drift!)
    const reconciled = reconcileSegmentRevision(this.registry, up.segment, now);
    this.registry = reconciled.state;
    if (reconciled.withdrawnConceptIds.length > 0) {
      this.abortGlossForConcepts(reconciled.withdrawnConceptIds);
    }

    this.emit();

    const trimmedNonSpace = input.rawText.replace(/\s+/g, "");
    if (!trimmedNonSpace) return;

    const shouldRunNow = Boolean(input.immediate || input.status === "final");
    if (!shouldRunNow && trimmedNonSpace.length < this.minInterimChars) {
      return;
    }

    this.scheduleExtraction(shouldRunNow);
  }

  private scheduleExtraction(immediate: boolean): void {
    this.dirty = true;
    if (immediate) this.pendingImmediate = true;

    if (this.inFlightExtraction) {
      // Bounded concurrency = 1; current completion will immediately pick up the trailing dirty state
      return;
    }

    const elapsedSinceLast = Date.now() - this.lastExtractionStartMs;
    if (immediate || this.interimCadenceMs <= 0 || elapsedSinceLast >= this.interimCadenceMs) {
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
      void this.pumpExtraction();
      return;
    }

    if (!this.debounceTimer) {
      const waitMs = Math.max(40, this.interimCadenceMs - elapsedSinceLast);
      this.debounceTimer = setTimeout(() => {
        this.debounceTimer = null;
        void this.pumpExtraction();
      }, waitMs);
    }
  }

  private getUnprocessedFinalIds(): Set<string> {
    const pending = new Set<string>();
    for (const seg of this.doc.segments) {
      if (seg.status !== "final" || !seg.rawText.trim()) continue;
      if (this.processedFinalRevisions.get(seg.id) !== seg.revision) {
        pending.add(seg.id);
      }
    }
    return pending;
  }

  private async pumpExtraction(): Promise<void> {
    if (this.inFlightExtraction || !this.dirty) {
      this.checkIdleResolvers();
      return;
    }

    if (!isDiscourseTrigger(this.config.triggerProvider)) {
      this.dirty = false;
      this.pendingImmediate = false;
      this.checkIdleResolvers();
      return;
    }

    const unprocessedFinals = this.getUnprocessedFinalIds();
    const window = buildOverlappingWindow(this.doc.segments, {
      unprocessedFinalIds: unprocessedFinals,
    });
    if (window.revisableSegments.length === 0 || window.fingerprint === this.lastExtractedFingerprint) {
      this.dirty = false;
      this.pendingImmediate = false;
      this.checkIdleResolvers();
      return;
    }

    const runEpoch = this.epoch;
    const runConfig = this.config;
    const runApiKeys = this.apiKeys;
    this.dirty = false;
    this.pendingImmediate = false;
    this.inFlightExtraction = true;
    this.lastExtractedFingerprint = window.fingerprint;
    this.lastExtractionStartMs = Date.now();

    const ac = new AbortController();
    this.extractionAbort = ac;

    // Capture the exact segment statuses seen by the extractor so a returning interim plan
    // cannot prematurely confirm concepts after ASR finalizes the segment mid-flight.
    const extractedSegmentStatuses = new Map<string, TranscriptSegmentStatus>();
    for (const seg of window.revisableSegments) {
      extractedSegmentStatuses.set(seg.id, seg.status);
    }

    this.registry = setSegmentsScanning(this.registry, window.revisableSegmentIds, true);
    this.emit();

    try {
      const result = await this.extractConceptsFn({
        window,
        existingConcepts: this.registry.concepts,
        knownTerms: this.knownTerms,
        level: this.level,
        metaPrompt: this.metaPrompt,
        config: runConfig,
        apiKeys: runApiKeys,
        signal: ac.signal,
      });

      if (runEpoch !== this.epoch || ac.signal.aborted || !isDiscourseTrigger(this.config.triggerProvider)) {
        return;
      }

      // Mark finalized segments covered in this revisable batch as processed at their snapshot revision
      for (const seg of window.revisableSegments) {
        if (seg.status === "final") {
          const snapRev = window.snapshotRevisions.get(seg.id) ?? seg.revision;
          const prevProcessed = this.processedFinalRevisions.get(seg.id) ?? 0;
          if (snapRev > prevProcessed) {
            this.processedFinalRevisions.set(seg.id, snapRev);
          }
        }
      }

      const applied = applyDiscourseConceptPlan(this.registry, this.doc, result.plan, {
        revisableSegmentIds: window.revisableSegmentIds,
        extractedSegmentStatuses,
        extractedSegmentRevisions: window.snapshotRevisions,
        knownKeys: this.knownKeys,
        triggerLatencyMs: result.latencyMs,
        triggerProvider: result.provider,
        nowMs: Date.now(),
      });

      this.registry = applied.state;
      if (applied.withdrawnConceptIds.length > 0) {
        this.abortGlossForConcepts(applied.withdrawnConceptIds);
      }

      this.recordTelemetry({
        kind: "trigger",
        provider: result.provider,
        model: result.model,
        latencyMs: result.latencyMs,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        costUsd: estimateTokenCostUsd(
          result.model,
          result.inputTokens ?? 0,
          result.outputTokens ?? 0,
        ),
        savedCall: false,
        timestamp: Date.now(),
      });

      // Launch Stage 3 bilingual glossing for newly accepted concepts + any visible concepts missing a gloss
      const windowContext = window.allWindowSegments.map((s) => s.rawText).join(" ").trim();
      for (const conceptId of applied.newlyAcceptedConceptIds) {
        this.launchConceptGloss(conceptId, windowContext, runEpoch);
      }
      this.ensureVisibleConceptGlosses(windowContext);

      // If backlog final segments remain beyond this batch, schedule immediate drain!
      if (this.getUnprocessedFinalIds().size > 0) {
        this.dirty = true;
        this.pendingImmediate = true;
      }

      this.emit();
    } catch (err) {
      if (runEpoch === this.epoch && !ac.signal.aborted) {
        // Clear fingerprint on failure/truncation so this window is eligible for retry
        this.lastExtractedFingerprint = "";
        this.registry = setSegmentsScanning(this.registry, window.revisableSegmentIds, false);
        this.emit();
        this.onError?.(err instanceof Error ? err.message : String(err));
      }
    } finally {
      const isCurrentRun = runEpoch === this.epoch && this.extractionAbort === ac;
      if (isCurrentRun) {
        this.extractionAbort = null;
        this.inFlightExtraction = false;
        if (this.dirty) {
          if (this.pendingImmediate || this.interimCadenceMs <= 0) {
            void this.pumpExtraction();
          } else {
            this.scheduleExtraction(false);
          }
        } else {
          this.checkIdleResolvers();
        }
      }
    }
  }

  private launchConceptGloss(conceptId: string, windowContext: string, runEpoch: number): void {
    const concept = this.registry.concepts.find((c) => c.id === conceptId);
    if (!concept || concept.status === "withdrawn" || concept.gloss) return;

    // Snapshot glosser provider/model at launch time so mid-stream config changes
    // never misattribute cost or model metadata on completion.
    const launchedConfig: PipelineConfig = { ...this.config };
    const launchedProvider = launchedConfig.glosserProvider;
    const launchedModel = launchedConfig.glosserModel;
    const level = this.level;

    const ac = new AbortController();
    this.glossAborts.set(conceptId, ac);
    this.registry = initConceptGloss(
      this.registry,
      conceptId,
      launchedProvider,
      launchedModel,
      level,
    );

    const p = this.streamGlossFn({
      concept,
      context: windowContext,
      config: launchedConfig,
      apiKeys: this.apiKeys,
      threshold: this.threshold,
      level,
      lang: this.lang,
      metaPrompt: this.metaPrompt,
      signal: ac.signal,
      onDelta: (delta) => {
        if (runEpoch !== this.epoch || ac.signal.aborted) return;
        this.registry = updateConceptGloss(this.registry, conceptId, (prev) => {
          const nextFormatted = (prev?.formatted ?? "") + delta;
          const parsed = parseBilingualGloss(nextFormatted);
          return {
            level,
            en: parsed.en,
            zh: parsed.zh,
            formatted: nextFormatted,
            status: "streaming",
            provider: prev?.provider ?? launchedProvider,
            model: prev?.model ?? launchedModel,
          };
        });
        this.emit();
      },
      onDone: (meta) => {
        if (runEpoch !== this.epoch || ac.signal.aborted) return;
        this.glossAborts.delete(conceptId);
        this.registry = updateConceptGloss(this.registry, conceptId, (prev) => {
          const finalFormatted = prev?.formatted || meta.text || "";
          const parsed = parseBilingualGloss(finalFormatted);
          return {
            level,
            en: parsed.en || prev?.en || "",
            zh: parsed.zh || prev?.zh || "",
            formatted: finalFormatted,
            status: "done",
            provider: prev?.provider ?? launchedProvider,
            model: prev?.model ?? launchedModel,
            ttftMs: meta.ttftMs,
            totalMs: meta.totalMs,
            inputTokens: meta.inputTokens,
            outputTokens: meta.outputTokens,
          };
        });
        this.recordTelemetry({
          kind: "gloss",
          provider: launchedProvider,
          model: launchedModel,
          latencyMs: meta.totalMs,
          ttftMs: meta.ttftMs,
          inputTokens: meta.inputTokens,
          outputTokens: meta.outputTokens,
          costUsd: estimateTokenCostUsd(
            launchedModel,
            meta.inputTokens ?? 0,
            meta.outputTokens ?? 0,
          ),
          timestamp: Date.now(),
        });
        this.emit();
      },
      onError: (msg) => {
        if (runEpoch !== this.epoch || ac.signal.aborted) return;
        this.glossAborts.delete(conceptId);
        this.registry = updateConceptGloss(this.registry, conceptId, (prev) => ({
          level,
          en: prev?.en ?? "",
          zh: prev?.zh ?? "",
          formatted: prev?.formatted ?? "",
          status: "error",
          errorMessage: msg,
          provider: prev?.provider ?? launchedProvider,
          model: prev?.model ?? launchedModel,
        }));
        this.emit();
      },
    }).finally(() => {
      this.activeGlossPromises.delete(p);
      this.checkIdleResolvers();
    });

    this.activeGlossPromises.add(p);
  }
}

export interface TranscriptReplayEvent {
  atMs: number;
  segmentId: string;
  rawText: string;
  status: TranscriptSegmentStatus;
  audioSeconds?: number;
  asrLatencyMs?: number;
  immediate?: boolean;
}

/**
 * Deterministically replays a recorded stream of ASR interim/final events through a real
 * PipelineController instance (Level 1 & Level 2 regression harness).
 */
export async function replayTranscriptEvents(
  controller: PipelineController,
  events: readonly TranscriptReplayEvent[],
  baseTimeMs = 1_700_000_000_000,
): Promise<ControllerSnapshot> {
  for (const ev of events) {
    controller.ingestSegment({
      id: ev.segmentId,
      rawText: ev.rawText,
      status: ev.status,
      nowMs: baseTimeMs + ev.atMs,
      audioSeconds: ev.audioSeconds,
      asrLatencyMs: ev.asrLatencyMs,
      immediate: ev.immediate ?? ev.status === "final",
    });
    if (ev.status === "final" || ev.immediate) {
      await controller.flush();
    }
  }
  await controller.flush();
  return controller.getSnapshot();
}
