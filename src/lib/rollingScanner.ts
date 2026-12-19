import type { ScoredSpan } from "../types";

export interface RollingClauseSlice {
  start: number;
  end: number;
  text: string;
  reason: "punctuation" | "rolling_window" | "final";
}

function countNonSpaceChars(s: string): number {
  return s.replace(/\s+/g, "").length;
}

/**
 * Decoupled continuous rolling clause extractor ("transparent background scanner").
 *
 * Instead of blocking Stage 2/3 on ASR silence commits, this inspects live partial speech
 * as words stream in and emits clean, non-overlapping clause slices as soon as either:
 *  1) A clause/sentence punctuation boundary arrives with >= 10 non-space chars, OR
 *  2) Continuous unpunctuated speech accumulates >= 26 non-space chars past a safe word/CJK
 *     boundary (leaving a 4-char tail so in-flight words are never cut in half) and >= 700ms
 *     has elapsed since the previous rolling scan.
 *  3) The utterance finalizes (`isFinal: true`), flushing any remaining unscanned tail.
 */
export function extractReadyRollingClause(params: {
  fullText: string;
  scannedOffset: number;
  lastScanAtMs: number;
  nowMs: number;
  isFinal: boolean;
}): RollingClauseSlice | null {
  const { fullText, scannedOffset, lastScanAtMs, nowMs, isFinal } = params;
  if (!fullText || scannedOffset >= fullText.length) return null;

  const unscanned = fullText.slice(scannedOffset);
  const leadingWsMatch = /^\s+/.exec(unscanned);
  const leadSkip = leadingWsMatch ? leadingWsMatch[0].length : 0;
  const contentStart = scannedOffset + leadSkip;
  const body = fullText.slice(contentStart);
  if (!body) return null;

  if (isFinal) {
    const trimmed = body.trimEnd();
    if (countNonSpaceChars(trimmed) < 2) return null;
    return {
      start: contentStart,
      end: contentStart + trimmed.length,
      text: trimmed,
      reason: "final",
    };
  }

  // 1) Fast path: clause punctuation boundary (comma, period, question, CJK punctuation, em-dash)
  const punctRe = /[,.;:?!，。！？；：、—]/g;
  let lastPunctEnd = -1;
  let m: RegExpExecArray | null;
  while ((m = punctRe.exec(body)) !== null) {
    const endIdx = m.index + m[0].length;
    const nextChar = body[endIdx] ?? "";
    // Avoid splitting inside decimal numbers like "3.14" or domain names like "v1.0"
    const prevChar = m.index > 0 ? body[m.index - 1] : "";
    if ((m[0] === "." || m[0] === ",") && /\d/.test(prevChar) && /\d/.test(nextChar)) {
      continue;
    }
    lastPunctEnd = endIdx;
  }

  if (lastPunctEnd > 0) {
    const candidate = body.slice(0, lastPunctEnd).trimEnd();
    if (countNonSpaceChars(candidate) >= 10) {
      return {
        start: contentStart,
        end: contentStart + candidate.length,
        text: candidate,
        reason: "punctuation",
      };
    }
  }

  // 2) Continuous monologue without punctuation: emit a rolling chunk at a safe word/CJK boundary
  if (nowMs - lastScanAtMs < 700) return null;
  // Leave a 4-char live safety buffer behind the ASR cursor so half-spoken Latin words aren't sliced
  const safeLimit = body.length - 4;
  if (safeLimit < 20) return null;

  let cutIdx = -1;
  for (let i = safeLimit; i >= 12; i--) {
    const ch = body[i];
    const prev = body[i - 1];
    if (/\s/.test(ch)) {
      cutIdx = i;
      break;
    }
    if (/[\u4e00-\u9fff]/.test(prev)) {
      cutIdx = i;
      break;
    }
  }

  if (cutIdx <= 0) return null;
  const rollingCandidate = body.slice(0, cutIdx).trimEnd();
  if (countNonSpaceChars(rollingCandidate) < 26) return null;

  return {
    start: contentStart,
    end: contentStart + rollingCandidate.length,
    text: rollingCandidate,
    reason: "rolling_window",
  };
}

/**
 * Relocates spans extracted from an async rolling clause slice back onto the live utterance text
 * (tolerant of minor ASR prefix/whitespace edits while the call was in flight) and merges them
 * cleanly with any already-attached spans without overlaps or duplicates.
 */
export function relocateAndMergeSpans(
  currentText: string,
  existingSpans: ScoredSpan[],
  sliceStart: number,
  newSliceSpans: ScoredSpan[],
): ScoredSpan[] {
  if (newSliceSpans.length === 0) return existingSpans;

  const merged: ScoredSpan[] = [...existingSpans];
  const overlapsExisting = (start: number, end: number) =>
    merged.some((s) => !(end <= s.start || start >= s.end));

  for (const sp of newSliceSpans) {
    const phrase = sp.phrase;
    if (!phrase) continue;
    const expectedStart = sliceStart + sp.start;
    let absStart = -1;

    if (currentText.slice(expectedStart, expectedStart + phrase.length) === phrase) {
      absStart = expectedStart;
    } else {
      const winStart = Math.max(0, expectedStart - 28);
      const winEnd = Math.min(currentText.length, expectedStart + phrase.length + 28);
      const windowSlice = currentText.slice(winStart, winEnd);
      const exactIdx = windowSlice.indexOf(phrase);
      if (exactIdx >= 0) {
        absStart = winStart + exactIdx;
      } else {
        const lowerIdx = windowSlice.toLowerCase().indexOf(phrase.toLowerCase());
        if (lowerIdx >= 0) {
          absStart = winStart + lowerIdx;
        }
      }
    }

    if (absStart < 0) continue;
    const absEnd = absStart + phrase.length;
    if (overlapsExisting(absStart, absEnd)) continue;

    merged.push({
      ...sp,
      start: absStart,
      end: absEnd,
      phrase: currentText.slice(absStart, absEnd),
    });
  }

  return merged.sort((a, b) => a.start - b.start);
}
