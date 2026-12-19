/**
 * Character-level baseline-rise & baseline-sink wave choreography inspired by
 * dj.theory-a.com/acxIntro's TextMorph engine.
 *
 * Key invariants:
 * 1. Every incoming character receives an immutable birth timestamp so React re-renders
 *    (layout ticks, tether updates, subsequent chunks) never abort an in-flight wave.
 * 2. Characters emerge smoothly up out of a clipped baseline with a subtle typographic
 *    neighbor-glyph settle, then drop back to plain native text nodes once settled.
 * 3. When a paragraph ages past the present window (`isFadingOut`), a reverse left-to-right
 *    wave dissolves its characters back down beneath the baseline before the row collapses.
 */

export const WAVE_APPEAR_DURATION_MS = 460;
export const WAVE_CHAR_STAGGER_MS = 26;
export const WAVE_MAX_BURST_SPREAD_MS = 540;
export const WAVE_MAX_QUEUE_LAG_MS = 140;

export const WAVE_DISAPPEAR_SPREAD_MS = 340;
export const WAVE_DISAPPEAR_CHAR_MS = 360;
export const WAVE_DISAPPEAR_TOTAL_MS = WAVE_DISAPPEAR_SPREAD_MS + WAVE_DISAPPEAR_CHAR_MS;

const LATIN_NEIGHBORS: Record<string, string> = {
  a: "eoau",
  b: "hdkl",
  c: "oeas",
  d: "btlh",
  e: "aoiu",
  f: "tlir",
  g: "qpyj",
  h: "bknl",
  i: "letr",
  j: "iygl",
  k: "hbtd",
  l: "tifd",
  m: "nwru",
  n: "mruv",
  o: "eacu",
  p: "qgbh",
  q: "pgob",
  r: "nsvt",
  s: "crea",
  t: "fldr",
  u: "nvoe",
  v: "uwrn",
  w: "mvun",
  x: "scvr",
  y: "vuig",
  z: "scer",
};

const ZH_MORPH_POOL =
  "思辨理知观象道言义实真明度界律势合流变静动心意物形序法境微深远近自然生机本源脉络清晰温和长久";

const DIGIT_OFFSETS = [-2, -1, 1, 2];

/**
 * Returns a visually harmonic neighbor glyph for subtle typographic settling
 * (exact letter-shape family for Latin, quiet editorial Hanzi for CJK).
 * Preserves whitespace and punctuation by returning null.
 */
export function morphGlyph(ch: string, seed: number): string | null {
  if (!ch || /^\s+$/.test(ch)) return null;

  const lower = ch.toLowerCase();
  const latinChoices = LATIN_NEIGHBORS[lower];
  if (latinChoices) {
    const pick = latinChoices[((0x9e3779b1 * seed) >>> 0) % latinChoices.length];
    return ch !== lower ? pick.toUpperCase() : pick;
  }

  if (/^[0-9]$/.test(ch)) {
    const digit = ch.charCodeAt(0) - 48;
    const delta = DIGIT_OFFSETS[((0x9e3779b1 * seed) >>> 0) % DIGIT_OFFSETS.length];
    return String((digit + delta + 10) % 10);
  }

  if (/^[\u4e00-\u9fff]$/.test(ch)) {
    const base = (7 * ch.charCodeAt(0)) % ZH_MORPH_POOL.length;
    const step = ((0x9e3779b1 * seed) >>> 0) % 4;
    const pick = ZH_MORPH_POOL[(base + step) % ZH_MORPH_POOL.length];
    return pick === ch ? ZH_MORPH_POOL[(base + step + 1) % ZH_MORPH_POOL.length] : pick;
  }

  return null;
}

/**
 * Schedules immutable per-character wave birth timestamps as an utterance grows.
 * Already-scheduled characters keep their exact birth timestamp so in-flight animations
 * never restart or get killed by re-renders.
 */
export function scheduleUtteranceWaveBirths(
  prevBirths: readonly number[] | undefined,
  textLength: number,
  nowMs: number,
): number[] {
  const prevLen = prevBirths ? prevBirths.length : 0;
  if (textLength <= 0) return [];
  if (prevLen === textLength && prevBirths) {
    return prevBirths as number[];
  }
  if (textLength < prevLen && prevBirths) {
    return prevBirths.slice(0, textLength);
  }

  const next = prevBirths ? prevBirths.slice() : [];
  const added = textLength - prevLen;
  const stepMs =
    added > 1
      ? Math.min(WAVE_CHAR_STAGGER_MS, WAVE_MAX_BURST_SPREAD_MS / Math.max(1, added - 1))
      : WAVE_CHAR_STAGGER_MS;

  const lastPrev = prevLen > 0 ? next[prevLen - 1] : -Infinity;
  const baseStart =
    prevLen > 0
      ? Math.min(nowMs + WAVE_MAX_QUEUE_LAG_MS, Math.max(nowMs, lastPrev + stepMs))
      : nowMs;

  for (let i = 0; i < added; i++) {
    next.push(baseStart + i * stepMs);
  }
  return next;
}

export interface WaveCharFrame {
  /** True when the character should render as plain native text (no clip/transform wrapper) */
  settled: boolean;
  /** True when the character is completely invisible (waiting to emerge or fully dissolved) */
  hidden: boolean;
  displayChar: string;
  /** Vertical translate percentage inside the baseline clip (0 = resting, >0 = below baseline) */
  yPercent: number;
  opacity: number;
}

/**
 * Computes a single character's appear-wave visual frame at `nowMs`.
 */
export function computeAppearCharFrame(
  ch: string,
  birthAt: number,
  nowMs: number,
  charIndex: number,
): WaveCharFrame {
  if (/^\s+$/.test(ch)) {
    return { settled: true, hidden: false, displayChar: ch, yPercent: 0, opacity: 1 };
  }

  const elapsed = nowMs - birthAt;
  if (elapsed >= WAVE_APPEAR_DURATION_MS) {
    return { settled: true, hidden: false, displayChar: ch, yPercent: 0, opacity: 1 };
  }
  if (elapsed <= 0) {
    return { settled: false, hidden: true, displayChar: ch, yPercent: 72, opacity: 0 };
  }

  const t = elapsed / WAVE_APPEAR_DURATION_MS;
  const eased = 1 - Math.pow(1 - t, 2.35);
  const yPercent = Math.round(72 * (1 - eased));
  const opacity = Number((0.18 + 0.82 * eased).toFixed(2));
  const tick = Math.floor(elapsed / 44);
  const displayChar =
    eased > 0.62 ? ch : (morphGlyph(ch, 13 * charIndex + 5 * tick) ?? ch);

  return { settled: false, hidden: false, displayChar, yPercent, opacity };
}

/**
 * Computes a single character's disappear-wave visual frame at `nowMs`.
 * Characters dissolve left-to-right across the paragraph and sink cleanly beneath the baseline.
 */
export function computeDisappearCharFrame(
  ch: string,
  charIndex: number,
  totalChars: number,
  fadeStartAt: number,
  nowMs: number,
): WaveCharFrame {
  if (/^\s+$/.test(ch)) {
    const done = nowMs - fadeStartAt >= WAVE_DISAPPEAR_TOTAL_MS;
    return { settled: !done, hidden: done, displayChar: ch, yPercent: 0, opacity: done ? 0 : 1 };
  }

  const ratio = totalChars > 1 ? charIndex / (totalChars - 1) : 0;
  const charStart = fadeStartAt + ratio * WAVE_DISAPPEAR_SPREAD_MS;
  const elapsed = nowMs - charStart;

  if (elapsed <= 0) {
    return { settled: true, hidden: false, displayChar: ch, yPercent: 0, opacity: 1 };
  }
  if (elapsed >= WAVE_DISAPPEAR_CHAR_MS) {
    return { settled: false, hidden: true, displayChar: ch, yPercent: 78, opacity: 0 };
  }

  const t = elapsed / WAVE_DISAPPEAR_CHAR_MS;
  const eased = t * t;
  const yPercent = Math.round(78 * eased);
  const opacity = Number((1 - eased).toFixed(2));
  const tick = Math.floor(elapsed / 44);
  const displayChar =
    eased < 0.2 ? ch : (morphGlyph(ch, 17 * charIndex + 5 * tick) ?? ch);

  return { settled: false, hidden: false, displayChar, yPercent, opacity };
}
