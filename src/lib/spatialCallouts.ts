import { normalizePhraseKey, type GlossEntry, type Utterance } from "../types";

export interface RectBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface CalloutAnchorInput {
  id: string;
  key: string;
  /** Highlighted phrase rect in stage-local coordinates (null if scrolled off-screen or not yet rendered) */
  anchorRect: RectBox | null;
  /** Measured or estimated card height in px */
  cardHeight: number;
  /** 0 = newest, higher = older */
  recencyIdx: number;
  /** True when the user is hovering or has clicked/pinned this phrase */
  isPinned: boolean;
  /** Optional discourse salience score (central = 1.0, supporting = 0.65, incidental = 0.2) */
  salienceScore?: number;
  /** Remembered side from previous layout pass to avoid jittery left/right flipping */
  previousSide?: "left" | "right";
}

export interface CalloutConnector {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  pathD: string;
}

export interface SpatialCalloutPlacement {
  id: string;
  key: string;
  side: "left" | "right";
  x: number;
  y: number;
  width: number;
  height: number;
  connector: CalloutConnector | null;
}

export interface SpatialLayoutResult {
  /** True when viewport has enough horizontal margin around the center body for floating callouts */
  spatialMode: boolean;
  cardWidth: number;
  placements: SpatialCalloutPlacement[];
  /** Keys of glosses that did not fit simultaneously in the surrounding wings */
  overflowKeys: string[];
}

const OUTER_PAD = 18;
const INNER_GAP = 34;
const CARD_GAP = 14;
const MIN_SPATIAL_CARD_WIDTH = 215;
const MAX_SPATIAL_CARD_WIDTH = 336;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export interface LiveAttentionVisuals {
  /** Combined 0..1 focal + recency salience score (1 = peak live attention) */
  salience: number;
  /** Smooth card opacity (approaches 0 at the top fade horizon) */
  cardOpacity: number;
  /** Subtle Star-Wars-like receding scale (1.015 at focal line -> 0.94 near top) */
  cardScale: number;
  /** Saturation multiplier so older cards softly recede into the warm paper canvas */
  cardSaturation: number;
  /** Smooth SVG leader-line opacity */
  tetherOpacity: number;
  /** Smooth SVG leader-line stroke width */
  tetherWidth: number;
}

/**
 * Computes continuous live-attention visual parameters (opacity, scale, saturation, tether weight)
 * for a callout card and its connector based on vertical proximity to the mid-center focal horizon
 * and recency. Keeps audience attention locked on what was *just* said while older concepts smoothly
 * soften, recede, and dissolve upward.
 */
export function computeLiveAttention(params: {
  cardTop: number;
  cardHeight: number;
  anchorMidY?: number | null;
  stageHeight: number;
  focalHorizonY?: number;
  recencyIdx: number;
  isActive?: boolean;
  isStreaming?: boolean;
  hasAnyActive?: boolean;
}): LiveAttentionVisuals {
  const {
    cardTop,
    cardHeight,
    anchorMidY,
    stageHeight,
    recencyIdx,
    isActive = false,
    isStreaming = false,
    hasAnyActive = false,
  } = params;

  if (isActive) {
    return {
      salience: 1,
      cardOpacity: 1,
      cardScale: 1.015,
      cardSaturation: 1,
      tetherOpacity: 0.9,
      tetherWidth: 1.85,
    };
  }

  const H = Math.max(240, stageHeight);
  const focalY = params.focalHorizonY ?? H * 0.56;
  const topExitY = Math.min(58, H * 0.08);
  const focalBandTop = focalY * 0.74;
  const cardMidY = cardTop + cardHeight * 0.5;
  const refY =
    anchorMidY !== undefined && anchorMidY !== null
      ? 0.62 * anchorMidY + 0.38 * cardMidY
      : cardMidY;

  // Smooth upward fade envelope matching the Star-Wars-style upper gradient crawl
  const topEnvelope = smoothstep(topExitY, topExitY + H * 0.28, refY);
  // Vertical proximity to the mid-center focal horizon
  const verticalFocus = smoothstep(topExitY, focalBandTop, refY);

  // Recency emphasis: newest 1-2 concepts & actively streaming cards command peak contrast
  let recencyFocus =
    recencyIdx <= 0
      ? 1.0
      : recencyIdx === 1
        ? 0.92
        : Math.max(0.32, 0.84 - (recencyIdx - 1) * 0.13);
  if (isStreaming) {
    recencyFocus = Math.max(recencyFocus, 0.98);
  }

  const combined = clamp(0.56 * verticalFocus + 0.44 * recencyFocus, 0, 1);
  const salience = clamp(combined * (0.25 + 0.75 * topEnvelope), 0, 1);

  const dimMultiplier = hasAnyActive ? 0.5 : 1;
  const cardOpacity = clamp((0.26 + 0.74 * combined) * topEnvelope * dimMultiplier, 0, 1);
  const cardScale = 0.935 + 0.08 * salience;
  const cardSaturation = 0.38 + 0.62 * salience;
  const tetherOpacity = clamp(
    (hasAnyActive ? 0.1 : 0.14 + 0.58 * combined) * topEnvelope,
    0,
    0.85,
  );
  const tetherWidth = 0.9 + 0.62 * salience;

  return {
    salience,
    cardOpacity,
    cardScale,
    cardSaturation,
    tetherOpacity,
    tetherWidth,
  };
}

export interface ScrollViewportFade {
  visible: boolean;
  /** 0..1 visibility factor ramping smoothly across the top gradient fade zone */
  opacity: number;
}

/**
 * Evaluates whether a highlighted phrase inside the upward-scrolling transcript is visible
 * below the top gradient fade exit line and computes its smooth opacity ramp (0..1) inside
 * the top fade zone so SVG tethers soften naturally as text scrolls out the top.
 */
export function computeScrollViewportFade(params: {
  anchorTop: number;
  anchorBottom: number;
  viewportTop: number;
  viewportBottom: number;
}): ScrollViewportFade {
  const { anchorTop, anchorBottom, viewportTop, viewportBottom } = params;
  const viewportH = Math.max(1, viewportBottom - viewportTop);
  const topExitY = viewportTop + Math.min(64, viewportH * 0.09);
  const fadeFullY = viewportTop + Math.min(320, viewportH * 0.46);
  const anchorMidY = (anchorTop + anchorBottom) * 0.5;

  if (anchorMidY < topExitY || anchorTop > viewportBottom - 4) {
    return { visible: false, opacity: 0 };
  }

  if (anchorMidY >= fadeFullY) {
    return { visible: true, opacity: 1 };
  }

  const opacity = smoothstep(topExitY, fadeFullY, anchorMidY);
  return { visible: true, opacity };
}

/**
 * Resolves vertical positions for a single side column so cards sit as close as possible
 * to their target anchor `desiredY` with mathematically guaranteed zero vertical overlap
 * inside `[minY, maxY]`.
 */
export function resolveColumnVerticalPositions(
  items: { desiredY: number; height: number }[],
  minY: number,
  maxY: number,
  gap = CARD_GAP,
): number[] {
  const n = items.length;
  if (n === 0) return [];

  const ys = items.map((it) => clamp(it.desiredY, minY, Math.max(minY, maxY - it.height)));

  // Pass 1: push downward to eliminate overlaps from top to bottom
  ys[0] = Math.max(minY, ys[0]);
  for (let i = 1; i < n; i++) {
    const minAllowed = ys[i - 1] + items[i - 1].height + gap;
    if (ys[i] < minAllowed) {
      ys[i] = minAllowed;
    }
  }

  // Pass 2: pull upward if bottom card overflows maxY
  const lastBottom = ys[n - 1] + items[n - 1].height;
  if (lastBottom > maxY) {
    ys[n - 1] = maxY - items[n - 1].height;
    for (let i = n - 2; i >= 0; i--) {
      const maxAllowed = ys[i + 1] - items[i].height - gap;
      if (ys[i] > maxAllowed) {
        ys[i] = maxAllowed;
      }
    }
  }

  // Pass 3: guard top boundary
  if (ys[0] < minY) {
    ys[0] = minY;
    for (let i = 1; i < n; i++) {
      const minAllowed = ys[i - 1] + items[i - 1].height + gap;
      if (ys[i] < minAllowed) {
        ys[i] = minAllowed;
      }
    }
  }

  return ys;
}

/**
 * Builds a Tufte-style whisper-thin horizontal-tangent S-curve directly from the highlighted
 * word's underline edge to the inner edge of its surrounding annotation card.
 *
 * Starting flush at the word's baseline/underline (`anchorRect.bottom - 1`) lets the hairline
 * extend seamlessly out of the Style-09 underline and glide cleanly along baseline whitespace
 * behind adjacent glyphs before curving into the margin card.
 */
export function buildConnectorPath(params: {
  anchorRect: RectBox;
  cardRect: RectBox;
  centerRect: RectBox;
  side: "left" | "right";
}): CalloutConnector {
  const { anchorRect, cardRect, side } = params;

  const startX = side === "left" ? anchorRect.left : anchorRect.right;
  const startY = anchorRect.bottom - 1;

  const endX = side === "left" ? cardRect.right : cardRect.left;
  const portPad = Math.min(24, Math.max(14, (cardRect.bottom - cardRect.top) * 0.24));
  const endY = clamp(startY, cardRect.top + portPad, cardRect.bottom - portPad);
  const midX = (startX + endX) / 2;

  return {
    startX,
    startY,
    endX,
    endY,
    pathD: `M ${startX.toFixed(1)} ${startY.toFixed(1)} C ${midX.toFixed(1)} ${startY.toFixed(1)}, ${midX.toFixed(1)} ${endY.toFixed(1)}, ${endX.toFixed(1)} ${endY.toFixed(1)}`,
  };
}

/**
 * Computes non-overlapping left/right surrounding annotation placements and curved SVG leader
 * lines around a horizontally & vertically centered transcript body.
 */
export function computeSpatialCallouts(params: {
  stageWidth: number;
  stageHeight: number;
  centerRect: RectBox;
  items: CalloutAnchorInput[];
  topInset?: number;
  bottomInset?: number;
  /** Optional cap on simultaneous visible callouts for calm live-stage density */
  maxPlacements?: number;
}): SpatialLayoutResult {
  const {
    stageWidth,
    stageHeight,
    centerRect,
    items,
    topInset = 50,
    bottomInset = 104,
    maxPlacements,
  } = params;

  const leftGutter = centerRect.left - OUTER_PAD - INNER_GAP;
  const rightGutter = stageWidth - centerRect.right - OUTER_PAD - INNER_GAP;
  const minGutter = Math.min(leftGutter, rightGutter);

  if (stageWidth < 960 || minGutter < MIN_SPATIAL_CARD_WIDTH) {
    return {
      spatialMode: false,
      cardWidth: 0,
      placements: [],
      overflowKeys: [],
    };
  }

  const cardWidth = Math.round(clamp(minGutter, MIN_SPATIAL_CARD_WIDTH, MAX_SPATIAL_CARD_WIDTH));
  const leftX = Math.round(Math.max(OUTER_PAD, centerRect.left - INNER_GAP - cardWidth));
  const rightX = Math.round(Math.min(stageWidth - OUTER_PAD - cardWidth, centerRect.right + INNER_GAP));
  const minY = topInset;
  const maxY = Math.max(minY + 120, stageHeight - bottomInset);
  const availableH = maxY - minY;
  const centerMidX = (centerRect.left + centerRect.right) / 2;
  const centerMidY = (centerRect.top + centerRect.bottom) / 2;

  // Priority admission:
  // 1) Hovered / clicked pinned card
  // 2) Cards whose source phrase is currently visible in the centered transcript
  // 3) Higher discourse salience (central concepts outrank supporting concepts for scarce screen space)
  // 4) Most recent remaining cards
  const prioritized = [...items].sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    const aVis = a.anchorRect !== null;
    const bVis = b.anchorRect !== null;
    if (aVis !== bVis) return aVis ? -1 : 1;
    const aSal = a.salienceScore ?? 0.65;
    const bSal = b.salienceScore ?? 0.65;
    if (Math.abs(aSal - bSal) > 0.05) return bSal - aSal;
    return a.recencyIdx - b.recencyIdx;
  });

  const leftBucket: CalloutAnchorInput[] = [];
  const rightBucket: CalloutAnchorInput[] = [];
  let leftUsedH = 0;
  let rightUsedH = 0;
  const overflowKeys: string[] = [];

  const fitsIn = (usedH: number, count: number, cardH: number): boolean => {
    const added = (count > 0 ? CARD_GAP : 0) + cardH;
    return usedH + added <= availableH;
  };

  for (const item of prioritized) {
    if (
      maxPlacements !== undefined &&
      leftBucket.length + rightBucket.length >= maxPlacements
    ) {
      overflowKeys.push(item.key);
      continue;
    }
    const h = Math.max(68, item.cardHeight);
    let preferred: "left" | "right";
    if (item.previousSide) {
      preferred = item.previousSide;
    } else if (item.anchorRect) {
      const cx = (item.anchorRect.left + item.anchorRect.right) / 2;
      if (cx < centerMidX - 28) preferred = "left";
      else if (cx > centerMidX + 28) preferred = "right";
      else preferred = leftUsedH <= rightUsedH ? "left" : "right";
    } else {
      preferred = leftUsedH <= rightUsedH ? "left" : "right";
    }

    const canLeft = fitsIn(leftUsedH, leftBucket.length, h);
    const canRight = fitsIn(rightUsedH, rightBucket.length, h);

    if (preferred === "left") {
      if (canLeft) {
        leftUsedH += (leftBucket.length > 0 ? CARD_GAP : 0) + h;
        leftBucket.push(item);
      } else if (canRight) {
        rightUsedH += (rightBucket.length > 0 ? CARD_GAP : 0) + h;
        rightBucket.push(item);
      } else {
        overflowKeys.push(item.key);
      }
    } else {
      if (canRight) {
        rightUsedH += (rightBucket.length > 0 ? CARD_GAP : 0) + h;
        rightBucket.push(item);
      } else if (canLeft) {
        leftUsedH += (leftBucket.length > 0 ? CARD_GAP : 0) + h;
        leftBucket.push(item);
      } else {
        overflowKeys.push(item.key);
      }
    }
  }

  const placeColumn = (
    bucket: CalloutAnchorInput[],
    side: "left" | "right",
    x: number,
  ): SpatialCalloutPlacement[] => {
    const sorted = [...bucket].sort((a, b) => {
      const ay = a.anchorRect
        ? (a.anchorRect.top + a.anchorRect.bottom) / 2
        : centerMidY + a.recencyIdx * 12;
      const by = b.anchorRect
        ? (b.anchorRect.top + b.anchorRect.bottom) / 2
        : centerMidY + b.recencyIdx * 12;
      if (Math.abs(ay - by) > 6) return ay - by;
      // Tie-break words on the same line to prevent leader-line crossings
      if (a.anchorRect && b.anchorRect) {
        return side === "left"
          ? b.anchorRect.left - a.anchorRect.left
          : a.anchorRect.left - b.anchorRect.left;
      }
      return a.recencyIdx - b.recencyIdx;
    });

    const desiredItems = sorted.map((it) => {
      const h = Math.max(68, it.cardHeight);
      const anchorCy = it.anchorRect
        ? (it.anchorRect.top + it.anchorRect.bottom) / 2
        : centerMidY;
      return {
        item: it,
        height: h,
        desiredY: anchorCy - h / 2,
      };
    });

    const resolvedYs = resolveColumnVerticalPositions(desiredItems, minY, maxY, CARD_GAP);

    return desiredItems.map((entry, idx) => {
      const y = Math.round(resolvedYs[idx]);
      const cardRect: RectBox = {
        left: x,
        top: y,
        right: x + cardWidth,
        bottom: y + entry.height,
      };
      const connector = entry.item.anchorRect
        ? buildConnectorPath({
            anchorRect: entry.item.anchorRect,
            cardRect,
            centerRect,
            side,
          })
        : null;
      return {
        id: entry.item.id,
        key: entry.item.key,
        side,
        x,
        y,
        width: cardWidth,
        height: entry.height,
        connector,
      };
    });
  };

  const placements = [
    ...placeColumn(leftBucket, "left", leftX),
    ...placeColumn(rightBucket, "right", rightX),
  ];

  return {
    spatialMode: true,
    cardWidth,
    placements,
    overflowKeys,
  };
}

export interface RenderedParagraph {
  id: string;
  utterances: Utterance[];
  /** True for the paragraph that just aged past the present window and is fading/collapsing out */
  isFadingOut: boolean;
}

export interface PresentWindowResult {
  /** Active paragraphs plus at most 1 just-expired paragraph kept mounted briefly for smooth fade/collapse */
  renderedParagraphs: RenderedParagraph[];
  /** Glosses tied to the active present paragraphs (by utteranceId or re-mentioned span key) */
  presentGlosses: GlossEntry[];
  /** Older glosses outside the active present window (still browsable in the archive drawer) */
  retiredGlosses: GlossEntry[];
  /** Count of paragraphs older than the present window */
  hiddenParagraphCount: number;
}

const PARAGRAPH_GAP_MS = 12_000;
const PARAGRAPH_MAX_VISUAL_WEIGHT = 220;

export function visualTextWeight(text: string): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    // CJK Unified Ideographs & full-width punctuation take ~2x horizontal width of Latin chars
    const isWide =
      (code >= 0x3400 && code <= 0x9fff) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef);
    w += isWide ? 2 : 1;
  }
  return w;
}

/**
 * Groups live utterances into readable editorial paragraphs.
 * Starts a new paragraph after a natural pause (>12s) OR once a finalized paragraph
 * reaches comfortable reading length (~220 weighted characters) during continuous speech.
 */
export function groupUtterancesIntoParagraphs(utterances: Utterance[]): Utterance[][] {
  const groups: Utterance[][] = [];
  let currentWeight = 0;

  for (const utt of utterances) {
    const currentGroup = groups[groups.length - 1];
    if (!currentGroup) {
      groups.push([utt]);
      currentWeight = visualTextWeight(utt.text);
      continue;
    }

    const prev = currentGroup[currentGroup.length - 1];
    const hasPauseGap = utt.createdAt - prev.createdAt > PARAGRAPH_GAP_MS;
    const hitLengthBreak = !prev.isPartial && currentWeight >= PARAGRAPH_MAX_VISUAL_WEIGHT;

    if (hasPauseGap || hitLengthBreak) {
      groups.push([utt]);
      currentWeight = visualTextWeight(utt.text);
    } else {
      currentGroup.push(utt);
      currentWeight += visualTextWeight(utt.text) + 1;
    }
  }

  return groups;
}

/**
 * Keeps the spatial stage focused on a real-time present window of the most recent
 * `maxPresentParagraphs` (default 2) paragraphs and their associated explanations.
 * Retains 1 just-expired paragraph in `renderedParagraphs` with `isFadingOut: true`
 * so the UI can smoothly dissolve and collapse it without layout jumps.
 */
export function selectPresentWindow(params: {
  paragraphs: Utterance[][];
  visibleGlosses: GlossEntry[];
  maxPresentParagraphs?: number;
}): PresentWindowResult {
  const { paragraphs, visibleGlosses, maxPresentParagraphs = 2 } = params;
  const maxPresent = Math.max(1, maxPresentParagraphs);

  const activeStartIdx = Math.max(0, paragraphs.length - maxPresent);
  const renderStartIdx = Math.max(0, paragraphs.length - (maxPresent + 1));

  const renderedParagraphs: RenderedParagraph[] = paragraphs
    .slice(renderStartIdx)
    .map((group, offset) => {
      const absIdx = renderStartIdx + offset;
      return {
        id: group[0]?.id ?? `para_${absIdx}`,
        utterances: group,
        isFadingOut: absIdx < activeStartIdx,
      };
    });

  const presentUttIds = new Set<string>();
  const presentSpanKeys = new Set<string>();
  for (let i = activeStartIdx; i < paragraphs.length; i++) {
    for (const utt of paragraphs[i]) {
      presentUttIds.add(utt.id);
      for (const sp of utt.spans) {
        const key = sp.conceptKey ?? normalizePhraseKey(sp.phrase);
        if (key) presentSpanKeys.add(key);
      }
    }
  }

  const presentGlosses: GlossEntry[] = [];
  const retiredGlosses: GlossEntry[] = [];
  for (const g of visibleGlosses) {
    if (presentUttIds.has(g.utteranceId) || presentSpanKeys.has(g.key)) {
      presentGlosses.push(g);
    } else {
      retiredGlosses.push(g);
    }
  }

  return {
    renderedParagraphs,
    presentGlosses,
    retiredGlosses,
    hiddenParagraphCount: activeStartIdx,
  };
}

export interface InterpolatedPlacementState {
  id: string;
  key: string;
  side: "left" | "right";
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Exponentially eases floating callout cards toward their target layout coordinates while
 * recomputing each curved SVG tether every frame from the live word anchor to the live
 * interpolated card edge — guaranteeing zero visual detachment between tethers and cards.
 */
export function stepInterpolatedPlacements(params: {
  current: Map<string, InterpolatedPlacementState>;
  targets: SpatialCalloutPlacement[];
  targetAnchors: Map<string, RectBox | null>;
  centerRect: RectBox;
  dtMs: number;
  speed?: number;
}): {
  nextMap: Map<string, InterpolatedPlacementState>;
  placements: SpatialCalloutPlacement[];
  settled: boolean;
} {
  const { current, targets, targetAnchors, centerRect, dtMs, speed = 8.8 } = params;
  const dtSec = clamp(dtMs, 4, 48) / 1000;
  const alpha = 1 - Math.exp(-dtSec * speed);
  const SNAP_EPS = 0.35;

  const nextMap = new Map<string, InterpolatedPlacementState>();
  let settled = true;

  const placements: SpatialCalloutPlacement[] = targets.map((target) => {
    const prev = current.get(target.key);
    let x = target.x;
    let y = target.y;
    let width = target.width;
    let height = target.height;

    if (prev && prev.side === target.side) {
      const dx = target.x - prev.x;
      const dy = target.y - prev.y;
      const dw = target.width - prev.width;
      const dh = target.height - prev.height;

      if (Math.abs(dx) > SNAP_EPS) {
        x = prev.x + dx * alpha;
        settled = false;
      }
      if (Math.abs(dy) > SNAP_EPS) {
        y = prev.y + dy * alpha;
        settled = false;
      }
      if (Math.abs(dw) > SNAP_EPS) {
        width = prev.width + dw * alpha;
        settled = false;
      }
      if (Math.abs(dh) > SNAP_EPS) {
        height = prev.height + dh * alpha;
        settled = false;
      }
    }

    nextMap.set(target.key, {
      id: target.id,
      key: target.key,
      side: target.side,
      x,
      y,
      width,
      height,
    });

    const anchorRect = targetAnchors.get(target.key) ?? null;
    const cardRect: RectBox = {
      left: x,
      top: y,
      right: x + width,
      bottom: y + height,
    };
    const connector = anchorRect
      ? buildConnectorPath({
          anchorRect,
          cardRect,
          centerRect,
          side: target.side,
        })
      : null;

    return {
      id: target.id,
      key: target.key,
      side: target.side,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      width: Math.round(width * 10) / 10,
      height: Math.round(height * 10) / 10,
      connector,
    };
  });

  return { nextMap, placements, settled };
}
