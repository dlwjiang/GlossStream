import {
  depthFromDifficulty,
  normalizePhraseKey,
  salienceScoreFromSalience,
  type AudienceLevel,
  type Concept,
  type ConceptGloss,
  type ConceptMention,
  type ConceptSalience,
  type Domain,
  type GlossEntry,
  type GlosserProvider,
  type LangPref,
  type ScoredSpan,
  type TranscriptSegment,
  type TriggerProvider,
  type Utterance,
} from "../types";
import type { DiscourseConceptPlan } from "./providers/discourseExtractor";
import { foldTraditionalToSimplified } from "./providers/prompts";
import {
  reconcileMentionAgainstSegment,
  resolveEvidenceAnchor,
  type TranscriptDocumentState,
} from "./transcriptDocument";

export interface SegmentMeta {
  domain?: Domain;
  triggerLatencyMs?: number;
  triggerProvider?: TriggerProvider;
  isScanning?: boolean;
}

export interface ConceptRegistryState {
  concepts: Concept[];
  byCanonicalKey: Record<string, string>;
  byAliasKey: Record<string, string>;
  domain: Domain;
  segmentMeta: Record<string, SegmentMeta>;
  colorIndexByKey: Record<string, number>;
  nextColorIndex: number;
  nextConceptSeq: number;
}

export function createConceptRegistry(): ConceptRegistryState {
  return {
    concepts: [],
    byCanonicalKey: {},
    byAliasKey: {},
    domain: "everyday",
    segmentMeta: {},
    colorIndexByKey: {},
    nextColorIndex: 0,
    nextConceptSeq: 1,
  };
}

/**
 * Canonical concept key normalization:
 * lowercases, trims, collapses whitespace, and folds Traditional -> Simplified Chinese
 * so `標準差` and `标准差` share one semantic identity.
 */
export function normalizeConceptKey(text: string): string {
  return normalizePhraseKey(foldTraditionalToSimplified(text));
}

function pickPrimaryMention(mentions: readonly ConceptMention[]): ConceptMention | null {
  if (mentions.length === 0) return null;
  const rank = (m: ConceptMention): number => {
    if (m.role === "primary") return 3;
    if (m.role === "repeat") return 2;
    if (m.role === "translation") return 1;
    return 0; // corrupted
  };
  let best = mentions[0];
  for (let i = 1; i < mentions.length; i++) {
    const cand = mentions[i];
    if (rank(cand) > rank(best)) {
      best = cand;
    }
  }
  return best;
}

function higherSalience(a: ConceptSalience, b: ConceptSalience): ConceptSalience {
  return salienceScoreFromSalience(b) > salienceScoreFromSalience(a) ? b : a;
}

function isKnownConcept(
  knownKeys: Set<string>,
  canonicalEn: string,
  canonicalZh: string,
  aliases: readonly string[],
): boolean {
  if (knownKeys.size === 0) return false;
  const checks = [canonicalEn, canonicalZh, ...aliases];
  for (const item of checks) {
    if (!item) continue;
    if (knownKeys.has(normalizePhraseKey(item)) || knownKeys.has(normalizeConceptKey(item))) {
      return true;
    }
  }
  return false;
}

function findMatchingConcept(
  state: ConceptRegistryState,
  params: {
    existingId: string | null;
    canonicalEn: string;
    canonicalZh: string;
    anchoredSurfaces: readonly string[];
  },
): Concept | undefined {
  const byId = (id: string | undefined) =>
    id ? state.concepts.find((c) => c.id === id && c.status !== "withdrawn") : undefined;

  if (params.existingId) {
    const direct = byId(params.existingId);
    if (direct) return direct;
  }

  const keysToCheck = [
    params.canonicalEn,
    params.canonicalZh,
    ...params.anchoredSurfaces,
  ]
    .map(normalizeConceptKey)
    .filter(Boolean);

  for (const k of keysToCheck) {
    const hit = byId(state.byCanonicalKey[k]) ?? byId(state.byAliasKey[k]);
    if (hit) return hit;
  }

  return undefined;
}

/**
 * Re-anchors all mentions tied to a revised TranscriptSegment.
 * - Updates UTF-16 offsets verbatim against the new segment revision (never trusts stale offsets).
 * - Atomically marks any concept with zero surviving valid mentions as `"withdrawn"`.
 */
export function reconcileSegmentRevision(
  state: ConceptRegistryState,
  segment: TranscriptSegment,
  nowMs = Date.now(),
): { state: ConceptRegistryState; withdrawnConceptIds: string[] } {
  let changed = false;
  const withdrawnConceptIds: string[] = [];

  const nextConcepts = state.concepts.map((concept) => {
    if (concept.status === "withdrawn") return concept;
    const touchesSegment = concept.mentions.some((m) => m.segmentId === segment.id);
    if (!touchesSegment) return concept;

    const surviving: ConceptMention[] = [];
    let mentionsMutated = false;

    for (const m of concept.mentions) {
      if (m.segmentId !== segment.id) {
        surviving.push(m);
        continue;
      }
      const reanchored = reconcileMentionAgainstSegment(m, segment);
      if (!reanchored) {
        mentionsMutated = true;
      } else {
        if (
          reanchored.start !== m.start ||
          reanchored.end !== m.end ||
          reanchored.revision !== m.revision ||
          reanchored.surface !== m.surface
        ) {
          mentionsMutated = true;
        }
        surviving.push(reanchored);
      }
    }

    if (!mentionsMutated) return concept;
    changed = true;

    if (surviving.length === 0) {
      withdrawnConceptIds.push(concept.id);
      return {
        ...concept,
        cue: undefined,
        mentions: [],
        primaryMentionId: null,
        status: "withdrawn" as const,
        updatedAt: nowMs,
      };
    }

    const stillHasPrimary =
      concept.primaryMentionId !== null &&
      surviving.some((m) => m.id === concept.primaryMentionId);
    const nextPrimary = stillHasPrimary
      ? concept.primaryMentionId
      : (pickPrimaryMention(surviving)?.id ?? null);

    return {
      ...concept,
      // A changed repeat must not erase a confirmed cue anchored to another segment.
      cue: concept.mentions.some((m) => m.id === concept.primaryMentionId && m.segmentId === segment.id)
        ? undefined
        : concept.cue,
      mentions: surviving,
      primaryMentionId: nextPrimary,
      // Keep provisional ("proposed") concepts retractable until the finalized discourse
      // extraction actually confirms them (prevents incidental interim hits from sticking).
      status: concept.status,
      updatedAt: nowMs,
    };
  });

  if (!changed) {
    return { state, withdrawnConceptIds };
  }

  return {
    state: {
      ...state,
      concepts: nextConcepts,
    },
    withdrawnConceptIds,
  };
}

export function setSegmentsScanning(
  state: ConceptRegistryState,
  segmentIds: Iterable<string>,
  isScanning: boolean,
): ConceptRegistryState {
  const nextMeta = { ...state.segmentMeta };
  for (const id of segmentIds) {
    nextMeta[id] = { ...(nextMeta[id] ?? {}), isScanning };
  }
  return { ...state, segmentMeta: nextMeta };
}

export interface ApplyPlanOptions {
  revisableSegmentIds: Set<string>;
  /**
   * Segment statuses at the time the extractor snapshot was captured.
   * Ensures a stale interim extraction that returns after ASR finalization
   * cannot prematurely confirm (or finalize-withdraw) concepts before the
   * final discourse pass runs.
   */
  extractedSegmentStatuses?: ReadonlyMap<string, "interim" | "final">;
  /** An anchor may still match after the surrounding sentence changes meaning. */
  extractedSegmentRevisions?: ReadonlyMap<string, number>;
  knownKeys: Set<string>;
  triggerLatencyMs?: number;
  triggerProvider?: TriggerProvider;
  nowMs?: number;
  allowIncidental?: boolean;
}

export interface ApplyPlanResult {
  state: ConceptRegistryState;
  newlyAcceptedConceptIds: string[];
  withdrawnConceptIds: string[];
}

/**
 * Applies a structured DiscourseConceptPlan atomically to the ConceptRegistry.
 *
 * Guarantees:
 * - Every mention is verbatim-anchored on CURRENT segment text with strict Latin word boundaries.
 * - Bilingual appositives & ASR repairs merge into ONE Concept identity (1 color, 1 card).
 * - Unanchored, incidental, or known-term candidates are dropped before publication.
 * - Two distinct concepts never claim overlapping UTF-16 ranges in the same segment.
 */
export function applyDiscourseConceptPlan(
  state: ConceptRegistryState,
  doc: TranscriptDocumentState,
  plan: DiscourseConceptPlan,
  options: ApplyPlanOptions,
): ApplyPlanResult {
  const now = options.nowMs ?? Date.now();
  const allowIncidental = options.allowIncidental ?? false;
  const segById = new Map<string, TranscriptSegment>();
  for (const seg of doc.segments) segById.set(seg.id, seg);

  // A confirmed cue stays with its original evidence. Proposals need fresh support.
  const nextConcepts: Concept[] = state.concepts.map((c) => ({
    ...c,
    cue: c.status === "confirmed" ? c.cue : undefined,
    mentions: [...c.mentions],
    aliases: [...c.aliases],
  }));
  const nextByCanonicalKey = { ...state.byCanonicalKey };
  const nextByAliasKey = { ...state.byAliasKey };
  const nextColorIndexByKey = { ...state.colorIndexByKey };
  let nextColorIndex = state.nextColorIndex;
  let nextConceptSeq = state.nextConceptSeq;

  const nextSegmentMeta = { ...state.segmentMeta };
  for (const segId of options.revisableSegmentIds) {
    nextSegmentMeta[segId] = {
      ...(nextSegmentMeta[segId] ?? {}),
      domain: plan.domain,
      triggerLatencyMs: options.triggerLatencyMs,
      triggerProvider: options.triggerProvider,
      isScanning: false,
    };
  }

  // Track occupied [start, end] spans per segment keyed by conceptId so distinct concepts never collide.
  // Do NOT pre-reserve merely "proposed" mentions inside revisableSegmentIds: incoming final/refined
  // candidates (e.g. "machine learning" superseding provisional "learning") must be allowed to claim
  // those ranges, after which superseded provisional mentions are cleanly reconciled/withdrawn below.
  const occupiedBySeg = new Map<string, Array<{ start: number; end: number; conceptId: string }>>();
  const recordOccupied = (segId: string, start: number, end: number, conceptId: string) => {
    const arr = occupiedBySeg.get(segId) ?? [];
    arr.push({ start, end, conceptId });
    occupiedBySeg.set(segId, arr);
  };
  for (const c of nextConcepts) {
    if (c.status === "withdrawn") continue;
    for (const m of c.mentions) {
      if (c.status === "proposed" && options.revisableSegmentIds.has(m.segmentId)) {
        continue;
      }
      recordOccupied(m.segmentId, m.start, m.end, c.id);
    }
  }

  const getOccupiedForOtherConcepts = (segId: string, selfId: string | null): [number, number][] => {
    const arr = occupiedBySeg.get(segId) ?? [];
    return arr.filter((x) => x.conceptId !== selfId).map((x) => [x.start, x.end]);
  };

  const newlyAcceptedConceptIds: string[] = [];
  const touchedConceptIds = new Set<string>();
  const matchesSnapshot = (seg: TranscriptSegment) =>
    (!options.extractedSegmentStatuses || options.extractedSegmentStatuses.get(seg.id) === seg.status) &&
    (!options.extractedSegmentRevisions || options.extractedSegmentRevisions.get(seg.id) === seg.revision);
  let cueTaken = false;

  for (const cand of plan.concepts) {
    if (cand.salience === "incidental" && !allowIncidental) continue;

    // Resolve all evidence quotes against CURRENT segments in doc
    const evidenceSpecs: Array<{
      segmentId: string;
      quote: string;
      role: ConceptMention["role"];
    }> = [
      {
        segmentId: cand.primaryEvidence.segmentId,
        quote: cand.primaryEvidence.quote,
        role: "primary",
      },
      ...cand.otherEvidence.map((oe) => ({
        segmentId: oe.segmentId,
        quote: oe.quote,
        role: oe.role,
      })),
    ];

    // Pre-match existing concept using existingId / canonical names / raw quotes
    const workingStateForLookup: ConceptRegistryState = {
      ...state,
      concepts: nextConcepts,
      byCanonicalKey: nextByCanonicalKey,
      byAliasKey: nextByAliasKey,
    };
    const matched = findMatchingConcept(workingStateForLookup, {
      existingId: cand.existingId,
      canonicalEn: cand.canonicalEn,
      canonicalZh: cand.canonicalZh,
      anchoredSurfaces: evidenceSpecs.map((e) => e.quote),
    });

    const targetId = matched?.id ?? null;
    const anchoredMentions: Array<{
      segment: TranscriptSegment;
      start: number;
      end: number;
      surface: string;
      role: ConceptMention["role"];
    }> = [];

    const localOccupiedBySeg = new Map<string, [number, number][]>();

    for (const spec of evidenceSpecs) {
      // Strictly restrict new evidence anchors to the active revisable window so
      // read-only context segments cannot spawn duplicate highlights or paid glosses.
      if (!options.revisableSegmentIds.has(spec.segmentId)) continue;
      const seg = segById.get(spec.segmentId);
      if (!seg || !seg.rawText.trim()) continue;
      const otherOcc = getOccupiedForOtherConcepts(seg.id, targetId);
      const localOcc = localOccupiedBySeg.get(seg.id) ?? [];
      const anchor = resolveEvidenceAnchor(seg.rawText, spec.quote, {
        occupied: [...otherOcc, ...localOcc],
      });
      if (!anchor) continue;
      anchoredMentions.push({
        segment: seg,
        start: anchor.start,
        end: anchor.end,
        surface: anchor.surface,
        role: spec.role,
      });
      localOcc.push([anchor.start, anchor.end]);
      localOccupiedBySeg.set(seg.id, localOcc);
    }

    // Strict atomicity: never publish a concept without at least one valid anchored mention!
    if (anchoredMentions.length === 0) continue;
    // Brand-new concepts must have primary evidence inside the revisable window
    if (!matched && !options.revisableSegmentIds.has(cand.primaryEvidence.segmentId)) {
      continue;
    }

    const allSurfaces = anchoredMentions.map((m) => m.surface);
    if (isKnownConcept(options.knownKeys, cand.canonicalEn, cand.canonicalZh, allSurfaces)) {
      continue;
    }

    const hasFinalEvidence = anchoredMentions.some(
      (m) => m.segment.status === "final" && matchesSnapshot(m.segment),
    );

    // A translation can support an archived note but cannot stand in for the
    // primary quote. Only a new concept or its exact proposal may receive a cue.
    const primary = anchoredMentions.find((m) => m.role === "primary");
    const proposal = matched?.mentions.find((m) => m.id === matched.primaryMentionId);
    const sameProposal = matched?.status === "proposed" && proposal && primary &&
      proposal.segmentId === primary.segment.id &&
      proposal.start === primary.start && proposal.end === primary.end;
    const cue =
      !cueTaken &&
      cand.salience !== "incidental" &&
      primary &&
      matchesSnapshot(primary.segment) &&
      (!hasFinalEvidence || primary.segment.status === "final") &&
      (!matched || sameProposal)
        ? cand.cue
        : undefined;
    if (cue) cueTaken = true;

    if (matched) {
      touchedConceptIds.add(matched.id);
      if (cue) matched.cue = cue;
      if (!matched.canonicalEn && cand.canonicalEn) matched.canonicalEn = cand.canonicalEn;
      if (!matched.canonicalZh && cand.canonicalZh) matched.canonicalZh = cand.canonicalZh;
      matched.salience = higherSalience(matched.salience, cand.salience);
      matched.salienceScore = salienceScoreFromSalience(matched.salience);
      if (depthFromDifficulty(cand.difficulty) > matched.depth) {
        matched.difficulty = cand.difficulty;
        matched.depth = depthFromDifficulty(cand.difficulty);
      }
      if (hasFinalEvidence) {
        matched.status = "confirmed";
      }

      const aliasSet = new Set(matched.aliases);
      for (const a of [cand.canonicalEn, cand.canonicalZh, ...allSurfaces]) {
        const trimmed = a.trim();
        if (trimmed) {
          aliasSet.add(trimmed);
          const k = normalizeConceptKey(trimmed);
          if (k) nextByAliasKey[k] = matched.id;
        }
      }
      matched.aliases = Array.from(aliasSet);

      const existingPrimary = matched.mentions.find((m) => m.id === matched.primaryMentionId);
      for (const am of anchoredMentions) {
        const duplicate = matched.mentions.some(
          (existing) =>
            existing.segmentId === am.segment.id &&
            existing.start === am.start &&
            existing.end === am.end,
        );
        if (!duplicate) {
          // When an established concept reappears in a later segment after its original segment
          // left the revisable window, the extractor must supply it as primaryEvidence; store
          // distinct-segment reappearances as "repeat" so projection highlights & follows them.
          const resolvedRole: ConceptMention["role"] =
            am.role === "primary" &&
            existingPrimary &&
            existingPrimary.role !== "corrupted" &&
            existingPrimary.segmentId !== am.segment.id
              ? "repeat"
              : am.role;
          const newMention: ConceptMention = {
            id: `m_${matched.id}_${matched.mentions.length + 1}_${am.segment.id}`,
            conceptId: matched.id,
            segmentId: am.segment.id,
            revision: am.segment.revision,
            start: am.start,
            end: am.end,
            surface: am.surface,
            role: resolvedRole,
          };
          matched.mentions.push(newMention);
          recordOccupied(am.segment.id, am.start, am.end, matched.id);
        }
      }

      // Also re-record this concept's existing mentions in occupiedBySeg so subsequent candidates
      // in this same plan don't collide with it.
      for (const m of matched.mentions) {
        if (options.revisableSegmentIds.has(m.segmentId)) {
          recordOccupied(m.segmentId, m.start, m.end, matched.id);
        }
      }

      const bestPrimary = pickPrimaryMention(matched.mentions);
      if (bestPrimary) {
        // Upgrade primary mention if current primary is corrupted/missing and a clean primary arrived
        const currentPrimary = matched.mentions.find((m) => m.id === matched.primaryMentionId);
        if (!currentPrimary || (currentPrimary.role === "corrupted" && bestPrimary.role !== "corrupted")) {
          matched.primaryMentionId = bestPrimary.id;
        }
      }
      matched.updatedAt = now;
      continue;
    }

    // Create brand-new Concept identity
    const conceptId = `c_${nextConceptSeq++}`;
    const canonicalKey =
      normalizeConceptKey(cand.canonicalEn) ||
      normalizeConceptKey(cand.canonicalZh) ||
      normalizeConceptKey(anchoredMentions[0].surface);

    if (!canonicalKey) continue;

    const mentions: ConceptMention[] = anchoredMentions.map((am, idx) => ({
      id: `m_${conceptId}_${idx + 1}_${am.segment.id}`,
      conceptId,
      segmentId: am.segment.id,
      revision: am.segment.revision,
      start: am.start,
      end: am.end,
      surface: am.surface,
      role: am.role,
    }));

    for (const m of mentions) {
      recordOccupied(m.segmentId, m.start, m.end, conceptId);
    }

    const aliases = Array.from(
      new Set(
        [cand.canonicalEn, cand.canonicalZh, ...allSurfaces]
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    );

    const primaryMention = pickPrimaryMention(mentions);
    const concept: Concept = {
      id: conceptId,
      cue,
      canonicalKey,
      canonicalEn: cand.canonicalEn,
      canonicalZh: cand.canonicalZh,
      aliases,
      domain: plan.domain,
      mentions,
      primaryMentionId: primaryMention?.id ?? null,
      difficulty: cand.difficulty,
      depth: depthFromDifficulty(cand.difficulty),
      salience: cand.salience,
      salienceScore: salienceScoreFromSalience(cand.salience),
      status: hasFinalEvidence ? "confirmed" : "proposed",
      createdAt: now,
      updatedAt: now,
    };

    nextConcepts.push(concept);
    touchedConceptIds.add(conceptId);
    newlyAcceptedConceptIds.push(conceptId);

    nextByCanonicalKey[canonicalKey] = conceptId;
    const zhKey = normalizeConceptKey(cand.canonicalZh);
    if (zhKey) nextByCanonicalKey[zhKey] = conceptId;
    for (const a of aliases) {
      const ak = normalizeConceptKey(a);
      if (ak) nextByAliasKey[ak] = conceptId;
    }
    if (nextColorIndexByKey[canonicalKey] === undefined) {
      nextColorIndexByKey[canonicalKey] = nextColorIndex++;
    }
  }

  // Reconcile untouched "proposed" concepts in the revisable window:
  // 1) Withdraw any proposed mention superseded/overlapped by a newly accepted/updated mention.
  // 2) If a proposed concept lived exclusively inside revisable segments that were EXTRACTED AS FINAL
  //    and the latest finalized plan no longer supports it, withdraw it cleanly.
  const withdrawnConceptIds: string[] = [];
  for (const c of nextConcepts) {
    if (c.status !== "proposed" || touchedConceptIds.has(c.id)) continue;

    // Strip any proposed mentions inside revisableSegmentIds that now overlap another concept's range
    const remainingMentions = c.mentions.filter((m) => {
      if (!options.revisableSegmentIds.has(m.segmentId)) return true;
      const others = getOccupiedForOtherConcepts(m.segmentId, c.id);
      return !others.some(([s, e]) => m.start < e && s < m.end);
    });
    if (remainingMentions.length === 0) {
      c.mentions = [];
      c.primaryMentionId = null;
      c.status = "withdrawn";
      c.updatedAt = now;
      withdrawnConceptIds.push(c.id);
      continue;
    }
    if (remainingMentions.length !== c.mentions.length) {
      c.mentions = remainingMentions;
      if (!remainingMentions.some((m) => m.id === c.primaryMentionId)) {
        c.primaryMentionId = pickPrimaryMention(remainingMentions)?.id ?? null;
      }
      c.updatedAt = now;
    }

    const allInRevisableFinal =
      c.mentions.length > 0 &&
      c.mentions.every((m) => {
        if (!options.revisableSegmentIds.has(m.segmentId)) return false;
        const seg = segById.get(m.segmentId);
        return seg?.status === "final" && matchesSnapshot(seg);
      });
    if (allInRevisableFinal) {
      c.status = "withdrawn";
      c.updatedAt = now;
      withdrawnConceptIds.push(c.id);
    }
  }

  return {
    state: {
      concepts: nextConcepts,
      byCanonicalKey: nextByCanonicalKey,
      byAliasKey: nextByAliasKey,
      domain: plan.domain !== "everyday" || state.domain === "everyday" ? plan.domain : state.domain,
      segmentMeta: nextSegmentMeta,
      colorIndexByKey: nextColorIndexByKey,
      nextColorIndex,
      nextConceptSeq,
    },
    newlyAcceptedConceptIds,
    withdrawnConceptIds,
  };
}

// =============================================================================
// GLOSS LIFECYCLE UPDATES (KEYED BY CONCEPT ID)
// =============================================================================

export function updateConceptGloss(
  state: ConceptRegistryState,
  conceptId: string,
  updater: (prev: ConceptGloss | undefined) => ConceptGloss,
): ConceptRegistryState {
  let changed = false;
  const nextConcepts = state.concepts.map((c) => {
    if (c.id !== conceptId) return c;
    changed = true;
    return {
      ...c,
      gloss: updater(c.gloss),
    };
  });
  return changed ? { ...state, concepts: nextConcepts } : state;
}

export function initConceptGloss(
  state: ConceptRegistryState,
  conceptId: string,
  provider: GlosserProvider,
  model: string,
  level: AudienceLevel = "L1",
): ConceptRegistryState {
  return updateConceptGloss(state, conceptId, () => ({
    level,
    en: "",
    zh: "",
    formatted: "",
    status: "streaming",
    provider,
    model,
  }));
}

// =============================================================================
// DETERMINISTIC UI PROJECTION (ConceptRegistry + TranscriptDocument -> Stage)
// =============================================================================

export interface ProjectedStageState {
  utterances: Utterance[];
  glosses: GlossEntry[];
  phraseColorMap: Map<string, number>;
}

/**
 * Projects the authoritative TranscriptDocument + ConceptRegistry into the exact
 * `Utterance[]`, `GlossEntry[]`, and `phraseColorMap` expected by `SpatialStage`.
 *
 * Invariants:
 * - Every rendered `ScoredSpan` is guaranteed verbatim (`seg.rawText.slice(start, end) === phrase`).
 * - Every Concept emits ONE primary highlight (preventing bilingual twin clutter like highlighting
 *   both `resource acquisition` and `资源获取`, or `Cognitive enhancement` and `认知增强`),
 *   plus optional non-overlapping `repeat` mentions in later segments.
 * - Withdrawn concepts produce zero highlights and zero cards atomically.
 * - Every `ScoredSpan.conceptKey` matches its `GlossEntry.key` and `phraseColorMap` key.
 */
export function projectRegistryToStageState(params: {
  doc: TranscriptDocumentState;
  registry: ConceptRegistryState;
  threshold: number;
  level?: AudienceLevel;
  lang: LangPref;
  knownKeys: Set<string>;
}): ProjectedStageState {
  const { doc, registry, lang, knownKeys } = params;
  const segById = new Map<string, TranscriptSegment>();
  for (const s of doc.segments) segById.set(s.id, s);

  const spansBySeg = new Map<string, ScoredSpan[]>();
  const glosses: GlossEntry[] = [];

  for (const concept of registry.concepts) {
    if (concept.status === "withdrawn") continue;
    if (isKnownConcept(knownKeys, concept.canonicalEn, concept.canonicalZh, concept.aliases)) {
      continue;
    }

    const primary =
      concept.mentions.find((m) => m.id === concept.primaryMentionId) ??
      pickPrimaryMention(concept.mentions);
    if (!primary) continue;

    const primarySeg = segById.get(primary.segmentId);
    if (!primarySeg) continue;
    if (primarySeg.rawText.slice(primary.start, primary.end) !== primary.surface) continue;

    // Emit the concept's primary mention plus any distinct-segment repeat/primary reappearances
    const mentionsToHighlight: ConceptMention[] = [primary];
    const seenSegs = new Set<string>([primary.segmentId]);
    for (const m of concept.mentions) {
      if (m.id === primary.id) continue;
      if (m.role !== "repeat" && m.role !== "primary") continue;
      if (seenSegs.has(m.segmentId)) continue;
      const seg = segById.get(m.segmentId);
      if (!seg || seg.rawText.slice(m.start, m.end) !== m.surface) continue;
      mentionsToHighlight.push(m);
      seenSegs.add(m.segmentId);
    }

    const displayTitle = concept.canonicalEn || concept.canonicalZh || primary.surface;
    for (const m of mentionsToHighlight) {
      const list = spansBySeg.get(m.segmentId) ?? [];
      list.push({
        start: m.start,
        end: m.end,
        phrase: m.surface,
        depth: concept.depth,
        conf: concept.status === "confirmed" ? 0.95 : 0.82,
        conceptKey: concept.canonicalKey,
        canonicalPhrase: displayTitle,
        salience: concept.salience,
        salienceScore: concept.salienceScore,
      });
      spansBySeg.set(m.segmentId, list);
    }

    const g = concept.gloss;
    const surfaceNorm = normalizeConceptKey(primary.surface);
    const titleNorm = normalizeConceptKey(displayTitle);
    const zhNorm = normalizeConceptKey(concept.canonicalZh);
    const showLegacyRepairHint =
      surfaceNorm !== titleNorm && surfaceNorm !== zhNorm && !concept.canonicalZh
        ? displayTitle
        : undefined;

    glosses.push({
      id: `gloss_${concept.id}`,
      cue: concept.cue,
      provisional: concept.status === "proposed" || primarySeg.status === "interim",
      key: concept.canonicalKey,
      phrase: displayTitle,
      canonicalPhrase: showLegacyRepairHint,
      canonicalEn: concept.canonicalEn || undefined,
      canonicalZh: concept.canonicalZh || undefined,
      aliases: concept.aliases,
      salience: concept.salience,
      salienceScore: concept.salienceScore,
      context: primarySeg.rawText,
      utteranceId: primary.segmentId,
      domain: concept.domain,
      depth: concept.depth,
      level: g?.level ?? params.level ?? "L1",
      lang,
      gloss: g?.formatted ?? "",
      status: g?.status === "error" ? "error" : g?.status === "done" ? "done" : "streaming",
      errorMessage: g?.errorMessage,
      provider: g?.provider ?? "openai",
      model: g?.model ?? "gpt-6-luna",
      ttftMs: g?.ttftMs,
      totalMs: g?.totalMs,
      inputTokens: g?.inputTokens,
      outputTokens: g?.outputTokens,
      createdAt: concept.createdAt,
    });
  }

  // Sort spans cleanly per segment and guard against any overlap
  const utterances: Utterance[] = doc.segments.map((seg) => {
    const rawSpans = (spansBySeg.get(seg.id) ?? []).sort(
      (a, b) => a.start - b.start || (b.salienceScore ?? 0) - (a.salienceScore ?? 0),
    );
    const cleanSpans: ScoredSpan[] = [];
    for (const sp of rawSpans) {
      const prev = cleanSpans[cleanSpans.length - 1];
      if (!prev || sp.start >= prev.end) {
        cleanSpans.push(sp);
      }
    }
    const meta = registry.segmentMeta[seg.id];
    return {
      id: seg.id,
      text: seg.displayText,
      isPartial: seg.status === "interim",
      isScanning: meta?.isScanning ?? false,
      domain: meta?.domain ?? registry.domain,
      spans: cleanSpans,
      createdAt: seg.createdAt,
      asrLatencyMs: seg.asrLatencyMs,
      triggerLatencyMs: meta?.triggerLatencyMs,
      triggerProvider: meta?.triggerProvider,
    };
  });

  // Newest concepts first (matching SpatialStage recencyIdx = 0 for newest)
  glosses.sort((a, b) => b.createdAt - a.createdAt);

  const phraseColorMap = new Map<string, number>();
  for (const [k, idx] of Object.entries(registry.colorIndexByKey)) {
    phraseColorMap.set(k, idx);
  }

  return {
    utterances,
    glosses,
    phraseColorMap,
  };
}
