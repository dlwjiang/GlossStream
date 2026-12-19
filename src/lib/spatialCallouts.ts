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
 * Builds a crisp cubic Bezier leader line from a highlighted phrase in the centered text
 * to the inner edge of its surrounding annotation card.
 *
 * - Phrases near the outer edge of the center text exit horizontally straight into the gutter.
 * - Mid-line phrases exit vertically from their top or bottom edge into the line-spacing gap
 *   before sweeping out to the card, avoiding slashing through adjacent letters.
 */
export function buildConnectorPath(params: {
  anchorRect: RectBox;
  cardRect: RectBox;
  centerRect: RectBox;
  side: "left" | "right";
}): CalloutConnector {
  const { anchorRect, cardRect, centerRect, side } = params;
  const anchorCx = (anchorRect.left + anchorRect.right) / 2;
  const anchorCy = (anchorRect.top + anchorRect.bottom) / 2;

  const endX = side === "left" ? cardRect.right : cardRect.left;
  const portPad = Math.min(24, Math.max(12, (cardRect.bottom - cardRect.top) * 0.24));
  const endY = clamp(anchorCy, cardRect.top + portPad, cardRect.bottom - portPad);

  if (side === "left") {
    const edgeDist = anchorRect.left - centerRect.left;
    if (edgeDist <= 54) {
      const startX = anchorRect.left - 2;
      const startY = anchorCy;
      const dx = Math.max(24, startX - endX);
      const cp1x = startX - dx * 0.44;
      const cp1y = startY;
      const cp2x = endX + dx * 0.44;
      const cp2y = endY;
      return {
        startX,
        startY,
        endX,
        endY,
        pathD: `M ${startX.toFixed(1)} ${startY.toFixed(1)} C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${endX.toFixed(1)} ${endY.toFixed(1)}`,
      };
    }

    const goUp = endY <= anchorCy;
    const dir = goUp ? -1 : 1;
    const startX = anchorCx;
    const startY = goUp ? anchorRect.top - 1 : anchorRect.bottom + 1;
    const verticalLift = clamp(Math.abs(endY - startY) * 0.46, 18, 40);
    const horizontalReach = clamp((startX - endX) * 0.34, 28, 86);
    const cp1x = startX;
    const cp1y = startY + dir * verticalLift;
    const cp2x = endX + horizontalReach;
    const cp2y = endY;
    return {
      startX,
      startY,
      endX,
      endY,
      pathD: `M ${startX.toFixed(1)} ${startY.toFixed(1)} C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${endX.toFixed(1)} ${endY.toFixed(1)}`,
    };
  }

  // Right side mirror
  const edgeDist = centerRect.right - anchorRect.right;
  if (edgeDist <= 54) {
    const startX = anchorRect.right + 2;
    const startY = anchorCy;
    const dx = Math.max(24, endX - startX);
    const cp1x = startX + dx * 0.44;
    const cp1y = startY;
    const cp2x = endX - dx * 0.44;
    const cp2y = endY;
    return {
      startX,
      startY,
      endX,
      endY,
      pathD: `M ${startX.toFixed(1)} ${startY.toFixed(1)} C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${endX.toFixed(1)} ${endY.toFixed(1)}`,
    };
  }

  const goUp = endY <= anchorCy;
  const dir = goUp ? -1 : 1;
  const startX = anchorCx;
  const startY = goUp ? anchorRect.top - 1 : anchorRect.bottom + 1;
  const verticalLift = clamp(Math.abs(endY - startY) * 0.46, 18, 40);
  const horizontalReach = clamp((endX - startX) * 0.34, 28, 86);
  const cp1x = startX;
  const cp1y = startY + dir * verticalLift;
  const cp2x = endX - horizontalReach;
  const cp2y = endY;
  return {
    startX,
    startY,
    endX,
    endY,
    pathD: `M ${startX.toFixed(1)} ${startY.toFixed(1)} C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${endX.toFixed(1)} ${endY.toFixed(1)}`,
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
}): SpatialLayoutResult {
  const {
    stageWidth,
    stageHeight,
    centerRect,
    items,
    topInset = 50,
    bottomInset = 104,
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
  // 2) Cards whose source phrase is currently visible in the centered transcript (newest first)
  // 3) Most recent remaining cards
  const prioritized = [...items].sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    const aVis = a.anchorRect !== null;
    const bVis = b.anchorRect !== null;
    if (aVis !== bVis) return aVis ? -1 : 1;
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
