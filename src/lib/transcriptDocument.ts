import type { AsrProvider, ConceptMention, TranscriptSegment, TranscriptSegmentStatus } from "../types";
import { foldTraditionalToSimplified } from "./providers/prompts";

export interface TranscriptDocumentState {
  segments: TranscriptSegment[];
}

export function createTranscriptDocument(): TranscriptDocumentState {
  return { segments: [] };
}

export interface UpsertSegmentParams {
  id: string;
  rawText: string;
  status: TranscriptSegmentStatus;
  nowMs?: number;
  audioDurationMs?: number;
  asrLatencyMs?: number;
  asrProvider?: AsrProvider;
}

/**
 * Versioned segment upsert:
 * - Preserves chronological order.
 * - Increments `revision` whenever `rawText` or `status` changes.
 * - Never mutates segments in place (pure state transition for deterministic replay/testing).
 */
export function upsertTranscriptSegment(
  doc: TranscriptDocumentState,
  params: UpsertSegmentParams,
): { doc: TranscriptDocumentState; segment: TranscriptSegment; changed: boolean } {
  const now = params.nowMs ?? Date.now();
  const displayText = params.rawText;
  const idx = doc.segments.findIndex((s) => s.id === params.id);

  if (idx >= 0) {
    const existing = doc.segments[idx];
    const textChanged = existing.rawText !== params.rawText;
    const statusChanged = existing.status !== params.status;
    const latencyChanged =
      params.asrLatencyMs !== undefined && params.asrLatencyMs !== existing.asrLatencyMs;

    if (!textChanged && !statusChanged && !latencyChanged) {
      return { doc, segment: existing, changed: false };
    }

    const updated: TranscriptSegment = {
      ...existing,
      revision: textChanged || statusChanged ? existing.revision + 1 : existing.revision,
      rawText: params.rawText,
      displayText,
      status: params.status,
      audioEndMs:
        params.audioDurationMs !== undefined
          ? existing.audioStartMs + Math.max(0, params.audioDurationMs)
          : Math.max(existing.audioEndMs, now),
      updatedAt: now,
      asrLatencyMs: params.asrLatencyMs ?? existing.asrLatencyMs,
      asrProvider: params.asrProvider ?? existing.asrProvider,
    };
    const nextSegments = doc.segments.slice();
    nextSegments[idx] = updated;
    return { doc: { segments: nextSegments }, segment: updated, changed: true };
  }

  const prev = doc.segments[doc.segments.length - 1];
  const audioStartMs = prev ? Math.max(prev.audioEndMs, now - (params.audioDurationMs ?? 0)) : now;
  const audioEndMs =
    params.audioDurationMs !== undefined
      ? audioStartMs + Math.max(0, params.audioDurationMs)
      : now;

  const created: TranscriptSegment = {
    id: params.id,
    revision: 1,
    rawText: params.rawText,
    displayText,
    status: params.status,
    audioStartMs,
    audioEndMs,
    createdAt: now,
    updatedAt: now,
    asrLatencyMs: params.asrLatencyMs,
    asrProvider: params.asrProvider,
  };

  return {
    doc: { segments: [...doc.segments, created] },
    segment: created,
    changed: true,
  };
}

export function getSegmentById(
  doc: TranscriptDocumentState,
  id: string,
): TranscriptSegment | undefined {
  return doc.segments.find((s) => s.id === id);
}

export interface OverlappingWindow {
  /** Earlier finalized segments kept for discourse/topic context (read-only) */
  contextSegments: TranscriptSegment[];
  /** Recent finalized + active interim segments eligible for concept extraction & revision */
  revisableSegments: TranscriptSegment[];
  /** Ordered union: contextSegments followed by revisableSegments */
  allWindowSegments: TranscriptSegment[];
  revisableSegmentIds: Set<string>;
  /** Exact segmentId -> revision at snapshot time for safe async reconciliation */
  snapshotRevisions: Map<string, number>;
  /** Deterministic fingerprint of revisable content (avoids redundant extraction calls) */
  fingerprint: string;
}

export interface OverlappingWindowOptions {
  /** Total discourse context horizon in ms (default 28s) */
  contextWindowMs?: number;
  /** Revisable tail horizon in ms (default 8s) */
  revisableWindowMs?: number;
  /** Minimum number of recent non-empty segments kept in revisable tail (default 2) */
  minRevisableSegments?: number;
  /** Maximum number of recent segments kept in revisable tail (default 4) */
  maxRevisableSegments?: number;
  /** Soft character cap on the total window text sent to the extractor (default 1500) */
  maxWindowChars?: number;
  /**
   * Optional set of finalized segment IDs that have not yet been extracted at their
   * latest revision. When an unprocessed final segment falls behind the normal tail,
   * the window chronologically drains a bounded batch starting at the earliest
   * unprocessed final segment so zero finalized turns are ever skipped under backlogs.
   */
  unprocessedFinalIds?: ReadonlySet<string>;
}

/**
 * Builds an overlapping discourse window over versioned transcript segments.
 *
 * Unlike destructive `scannedOffset` slicing, segments remain intact and the trailing
 * ~8s (at least the active interim + latest finalized neighbor) stays revisable so
 * concepts that straddle clause boundaries or clarify via bilingual appositives
 * (`Go content integrity, 目标完整性`) are seen together as one discourse unit.
 */
export function buildOverlappingWindow(
  segments: TranscriptSegment[],
  options: OverlappingWindowOptions = {},
): OverlappingWindow {
  const nonEmpty = segments.filter((s) => s.rawText.trim().length > 0);
  if (nonEmpty.length === 0) {
    return {
      contextSegments: [],
      revisableSegments: [],
      allWindowSegments: [],
      revisableSegmentIds: new Set(),
      snapshotRevisions: new Map(),
      fingerprint: "",
    };
  }

  const contextWindowMs = options.contextWindowMs ?? 28_000;
  const revisableWindowMs = options.revisableWindowMs ?? 8_000;
  const minRevisableSegments = options.minRevisableSegments ?? 2;
  const maxRevisableSegments = options.maxRevisableSegments ?? 4;
  const maxWindowChars = options.maxWindowChars ?? 1500;

  const buildWindowFromEnd = (
    effectiveEndIdx: number,
    forceBatchStartIdx: number | null,
  ): { allWindowSegments: TranscriptSegment[]; revisableStartIdx: number } => {
    const latest = nonEmpty[effectiveEndIdx];
    const anchorTime = latest.updatedAt;

    // Walk backward from effectiveEndIdx to select revisable tail + older context
    const windowRev: TranscriptSegment[] = [];
    let charBudget = 0;
    for (let i = effectiveEndIdx; i >= 0; i--) {
      const seg = nonEmpty[i];
      const ageMs = Math.max(0, anchorTime - seg.updatedAt);
      const len = seg.rawText.length;
      const mustKeepForDrain = forceBatchStartIdx !== null && i >= forceBatchStartIdx;
      if (!mustKeepForDrain && windowRev.length >= minRevisableSegments && ageMs > contextWindowMs) {
        break;
      }
      if (!mustKeepForDrain && windowRev.length >= 1 && charBudget + len > maxWindowChars) {
        break;
      }
      windowRev.push(seg);
      charBudget += len + 16;
    }
    const allWindowSegments = windowRev.reverse();
    const windowOffsetInNonEmpty = effectiveEndIdx - allWindowSegments.length + 1;

    // Partition into revisable tail (either forced backlog batch or newest revisable segments)
    let revisableStartIdx = allWindowSegments.length;
    if (forceBatchStartIdx !== null) {
      revisableStartIdx = Math.max(0, forceBatchStartIdx - windowOffsetInNonEmpty);
    } else {
      for (let i = allWindowSegments.length - 1; i >= 0; i--) {
        const seg = allWindowSegments[i];
        const tailCount = allWindowSegments.length - i;
        const ageMs = Math.max(0, anchorTime - seg.updatedAt);
        const isUnprocessedFinal = Boolean(options.unprocessedFinalIds?.has(seg.id));
        const mustInclude =
          tailCount <= minRevisableSegments ||
          seg.status === "interim" ||
          (tailCount <= maxRevisableSegments && (ageMs <= revisableWindowMs || isUnprocessedFinal));
        if (mustInclude) {
          revisableStartIdx = i;
        } else {
          break;
        }
      }
    }
    return { allWindowSegments, revisableStartIdx };
  };

  let { allWindowSegments, revisableStartIdx } = buildWindowFromEnd(nonEmpty.length - 1, null);

  // Guarantee chronological progress on any unprocessed finalized segment excluded from the
  // normal tail by count, character budget, or context-age window.
  if (options.unprocessedFinalIds && options.unprocessedFinalIds.size > 0) {
    const earliestUnprocessedIdx = nonEmpty.findIndex((s) =>
      options.unprocessedFinalIds!.has(s.id),
    );
    if (earliestUnprocessedIdx >= 0) {
      const earliestId = nonEmpty[earliestUnprocessedIdx].id;
      const inNormalRevisable = allWindowSegments
        .slice(revisableStartIdx)
        .some((s) => s.id === earliestId);
      if (!inNormalRevisable) {
        // Pack earliestUnprocessedIdx plus as many subsequent segments as fit maxRevisableSegments & maxWindowChars
        let batchEndIdx = earliestUnprocessedIdx;
        let batchChars = nonEmpty[earliestUnprocessedIdx].rawText.length + 16;
        while (
          batchEndIdx + 1 < nonEmpty.length &&
          batchEndIdx + 1 - earliestUnprocessedIdx < maxRevisableSegments
        ) {
          const nextLen = nonEmpty[batchEndIdx + 1].rawText.length + 16;
          if (batchChars + nextLen > maxWindowChars) break;
          batchEndIdx += 1;
          batchChars += nextLen;
        }
        const drained = buildWindowFromEnd(batchEndIdx, earliestUnprocessedIdx);
        allWindowSegments = drained.allWindowSegments;
        revisableStartIdx = drained.revisableStartIdx;
      }
    }
  }

  const contextSegments = allWindowSegments.slice(0, revisableStartIdx);
  const revisableSegments = allWindowSegments.slice(revisableStartIdx);
  const revisableSegmentIds = new Set(revisableSegments.map((s) => s.id));
  const snapshotRevisions = new Map<string, number>();
  for (const seg of allWindowSegments) {
    snapshotRevisions.set(seg.id, seg.revision);
  }

  const fingerprint = revisableSegments
    .map((s) => `${s.id}@${s.revision}:${s.status}:${s.rawText.length}`)
    .join("|");

  return {
    contextSegments,
    revisableSegments,
    allWindowSegments,
    revisableSegmentIds,
    snapshotRevisions,
    fingerprint,
  };
}

// =============================================================================
// STRICT WORD-BOUNDARY EVIDENCE ANCHOR RESOLVER
// =============================================================================

function isLatinWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9]/.test(ch);
}

/**
 * Enforces strict Latin word boundaries whenever a span starts or ends with a Latin/digit char.
 *
 * - Rejects mid-word Latin slices like `eservation` inside `Self-preservation`
 *   or `terminal go` inside `terminal goal`.
 * - Permits glued bilingual code-switching like `of标准差` (`标准差` starts with CJK)
 *   and `Self-preservation自我保存` (`Self-preservation` ends at a CJK char, not Latin).
 */
export function hasValidAnchorBoundaries(text: string, start: number, end: number): boolean {
  if (start < 0 || end <= start || end > text.length) return false;
  const first = text[start];
  const last = text[end - 1];
  if (isLatinWordChar(first)) {
    if (start > 0 && isLatinWordChar(text[start - 1])) {
      return false;
    }
    // Reject splitting inside a hyphenated compound word (e.g. "preservation" inside "Self-preservation")
    if (start >= 2 && text[start - 1] === "-" && isLatinWordChar(text[start - 2])) {
      return false;
    }
  }
  if (isLatinWordChar(last)) {
    if (end < text.length && isLatinWordChar(text[end])) {
      return false;
    }
    if (end + 1 < text.length && text[end] === "-" && isLatinWordChar(text[end + 1])) {
      return false;
    }
  }
  return true;
}

export interface EvidenceAnchor {
  start: number;
  end: number;
  surface: string;
}

function overlapsAny(start: number, end: number, occupied?: readonly [number, number][]): boolean {
  if (!occupied || occupied.length === 0) return false;
  return occupied.some(([os, oe]) => start < oe && end > os);
}

function findAllOccurrences(
  haystack: string,
  needle: string,
  originalText: string,
): Array<{ start: number; end: number }> {
  const hits: Array<{ start: number; end: number }> = [];
  if (!needle) return hits;
  let from = 0;
  while (from <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, from);
    if (idx < 0) break;
    const end = idx + needle.length;
    if (hasValidAnchorBoundaries(originalText, idx, end)) {
      hits.push({ start: idx, end });
    }
    from = idx + 1;
  }
  return hits;
}

/**
 * Collapses runs of whitespace while maintaining an exact index map back to `text` UTF-16 offsets.
 */
function collapseWhitespaceWithMap(text: string): { collapsed: string; map: number[] } {
  let collapsed = "";
  const map: number[] = [];
  let inSpace = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      if (!inSpace && collapsed.length > 0) {
        collapsed += " ";
        map.push(i);
        inSpace = true;
      }
    } else {
      collapsed += ch;
      map.push(i);
      inSpace = false;
    }
  }
  return { collapsed, map };
}

/**
 * Resolves a model-quoted evidence string to exact UTF-16 offsets in `segmentText`.
 * Returns `null` if the quote cannot be verbatim-anchored with valid word boundaries.
 */
export function resolveEvidenceAnchor(
  segmentText: string,
  quote: string,
  options: {
    occupied?: readonly [number, number][];
    preferredStart?: number;
  } = {},
): EvidenceAnchor | null {
  const cleanQuote = quote.trim();
  if (!cleanQuote || !segmentText) return null;

  const pickBest = (candidates: Array<{ start: number; end: number }>): EvidenceAnchor | null => {
    if (candidates.length === 0) return null;
    const free = candidates.filter((c) => !overlapsAny(c.start, c.end, options.occupied));
    const pool = free.length > 0 ? free : candidates;
    if (free.length === 0 && options.occupied && options.occupied.length > 0) {
      return null;
    }
    if (options.preferredStart !== undefined && pool.length > 1) {
      pool.sort(
        (a, b) =>
          Math.abs(a.start - options.preferredStart!) - Math.abs(b.start - options.preferredStart!),
      );
    }
    const chosen = pool[0];
    return {
      start: chosen.start,
      end: chosen.end,
      surface: segmentText.slice(chosen.start, chosen.end),
    };
  };

  // Pass 1: exact UTF-16 substring
  const exact = pickBest(findAllOccurrences(segmentText, cleanQuote, segmentText));
  if (exact) return exact;

  // Pass 2: case-insensitive match
  const lowerText = segmentText.toLowerCase();
  const lowerQuote = cleanQuote.toLowerCase();
  const ci = pickBest(findAllOccurrences(lowerText, lowerQuote, segmentText));
  if (ci) return ci;

  // Pass 3: 1-to-1 Traditional/Simplified Chinese folding + case-insensitive
  const foldedText = foldTraditionalToSimplified(segmentText).toLowerCase();
  const foldedQuote = foldTraditionalToSimplified(cleanQuote).toLowerCase();
  if (foldedText.length === segmentText.length && foldedQuote.length === cleanQuote.length) {
    const folded = pickBest(findAllOccurrences(foldedText, foldedQuote, segmentText));
    if (folded) return folded;
  }

  // Pass 4: flexible whitespace normalization mapped back to exact UTF-16 offsets
  const { collapsed: colText, map } = collapseWhitespaceWithMap(foldedText);
  const colQuote = foldedQuote.replace(/\s+/g, " ").trim();
  if (colQuote) {
    const wsHits: Array<{ start: number; end: number }> = [];
    let from = 0;
    while (from <= colText.length - colQuote.length) {
      const idx = colText.indexOf(colQuote, from);
      if (idx < 0) break;
      const start = map[idx];
      const end = map[idx + colQuote.length - 1] + 1;
      if (start !== undefined && end !== undefined && hasValidAnchorBoundaries(segmentText, start, end)) {
        wsHits.push({ start, end });
      }
      from = idx + 1;
    }
    const wsMatch = pickBest(wsHits);
    if (wsMatch) return wsMatch;
  }

  return null;
}

/**
 * Re-anchors an existing mention when its parent segment revises to a newer revision.
 * Never trusts stale integer offsets; returns null if the evidence text disappeared.
 */
export function reconcileMentionAgainstSegment(
  mention: ConceptMention,
  segment: TranscriptSegment,
): ConceptMention | null {
  if (mention.segmentId !== segment.id) return mention;
  if (
    mention.revision === segment.revision &&
    segment.rawText.slice(mention.start, mention.end) === mention.surface &&
    hasValidAnchorBoundaries(segment.rawText, mention.start, mention.end)
  ) {
    return mention;
  }
  const anchor = resolveEvidenceAnchor(segment.rawText, mention.surface, {
    preferredStart: mention.start,
  });
  if (!anchor) return null;
  return {
    ...mention,
    revision: segment.revision,
    start: anchor.start,
    end: anchor.end,
    surface: anchor.surface,
  };
}
