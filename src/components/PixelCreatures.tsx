/**
 * Crisp inline pixel-art SVG sprites (12x12 / 14x14 grid, shapeRendering="crispEdges")
 * that visualize the live 3-stage GlossStream pipeline:
 *   1. PixelListener  — listens to live ASR deltas at the active transcript cursor
 *   2. PixelScanner   — scans an in-flight transcript clause with a bobbing magnifying glass
 *   3. PixelSurprise  — golden pixel "!" burst the moment a key phrase is caught
 *   4. PixelScribe    — animated quill-wielding owl-creature explaining a gloss card
 *   5. PixelSpark     — celebratory sparkle when an explanation lands/completes
 */

interface SpriteProps {
  className?: string;
  size?: number;
}

/** Cute warm-amber ear-perked pixel buddy for active live ASR speech */
export function PixelListener({ className = "", size = 18 }: SpriteProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 14 14"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={`inline-block align-middle pixel-bob ${className}`}
    >
      {/* Tiny sound wave ticks */}
      <rect x="11" y="4" width="1" height="2" fill="#f59e0b" className="pixel-pulse-fast" />
      <rect x="13" y="3" width="1" height="4" fill="#fbbf24" className="pixel-pulse-slow" />
      {/* Ears */}
      <rect x="2" y="2" width="2" height="2" fill="#d97706" />
      <rect x="7" y="2" width="2" height="2" fill="#d97706" />
      {/* Body */}
      <rect x="2" y="4" width="7" height="6" fill="#f59e0b" />
      <rect x="1" y="5" width="9" height="4" fill="#f59e0b" />
      {/* Highlight */}
      <rect x="3" y="4" width="2" height="1" fill="#fde68a" />
      {/* Eyes */}
      <rect x="3" y="6" width="1" height="2" fill="#18181b" />
      <rect x="7" y="6" width="1" height="2" fill="#18181b" />
      {/* Cheeks */}
      <rect x="2" y="8" width="1" height="1" fill="#fb7185" />
      <rect x="8" y="8" width="1" height="1" fill="#fb7185" />
      {/* Feet */}
      <rect x="3" y="10" width="2" height="1" fill="#b45309" />
      <rect x="6" y="10" width="2" height="1" fill="#b45309" />
    </svg>
  );
}

/** Indigo detective pixel buddy holding a magnifying glass while scanning a clause */
export function PixelScanner({
  className = "",
  size = 20,
  isActive = true,
}: SpriteProps & { isActive?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 14"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={`inline-block align-middle ${isActive ? "pixel-scan-hop" : ""} ${className}`}
    >
      {/* Antenna */}
      <rect x="5" y="1" width="1" height="2" fill="#4f46e5" />
      <rect
        x="5"
        y="0"
        width="1"
        height="1"
        fill="#f59e0b"
        className={isActive ? "pixel-pulse-fast" : undefined}
      />
      {/* Head / Body */}
      <rect x="2" y="3" width="7" height="7" fill="#4f46e5" />
      <rect x="1" y="4" width="9" height="5" fill="#4f46e5" />
      {/* Visor / Face */}
      <rect x="3" y="5" width="5" height="3" fill="#e0e7ff" />
      {/* Looking eyes (looking toward magnifying glass) */}
      <rect x="4" y="6" width="1" height="1" fill="#1e1b4b" />
      <rect x="7" y="6" width="1" height="1" fill="#1e1b4b" />
      {/* Feet */}
      <rect x="3" y="10" width="2" height="1" fill="#312e81" />
      <rect x="6" y="10" width="2" height="1" fill="#312e81" />
      {/* Magnifying glass held on the right */}
      <g className={isActive ? "pixel-lens-search" : undefined}>
        <rect x="11" y="4" width="3" height="1" fill="#d97706" />
        <rect x="11" y="7" width="3" height="1" fill="#d97706" />
        <rect x="10" y="5" width="1" height="2" fill="#d97706" />
        <rect x="14" y="5" width="1" height="2" fill="#d97706" />
        <rect x="11" y="5" width="3" height="2" fill="#fef3c7" />
        <rect x="11" y="5" width="1" height="1" fill="#ffffff" />
        {/* Handle */}
        <rect x="10" y="8" width="1" height="1" fill="#92400e" />
        <rect x="9" y="9" width="1" height="2" fill="#92400e" />
      </g>
    </svg>
  );
}

/** Crisp golden pixel "!" surprise pop when a key phrase is discovered */
export function PixelSurprise({ className = "", size = 18 }: SpriteProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 12 12"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={`pointer-events-none pixel-surprise-pop ${className}`}
    >
      {/* Sparkle rays */}
      <rect x="1" y="2" width="1" height="1" fill="#f59e0b" />
      <rect x="10" y="2" width="1" height="1" fill="#f59e0b" />
      <rect x="2" y="7" width="1" height="1" fill="#fbbf24" />
      <rect x="9" y="7" width="1" height="1" fill="#fbbf24" />
      {/* Bold exclamation mark with warm dark outline */}
      <rect x="5" y="1" width="2" height="6" fill="#d97706" />
      <rect x="5" y="2" width="2" height="4" fill="#fbbf24" />
      <rect x="5" y="9" width="2" height="2" fill="#d97706" />
      <rect x="5" y="9" width="1" height="1" fill="#fef08a" />
    </svg>
  );
}

/** Emerald scholar owl-sprite actively scribbling an explanation on a live gloss card */
export function PixelScribe({
  className = "",
  size = 20,
  isWriting = true,
}: SpriteProps & { isWriting?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 14"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={`inline-block align-middle ${isWriting ? "pixel-scribe-bob" : ""} ${className}`}
    >
      {/* Little scholar tufts */}
      <rect x="2" y="2" width="2" height="1" fill="#047857" />
      <rect x="7" y="2" width="2" height="1" fill="#047857" />
      {/* Body */}
      <rect x="2" y="3" width="7" height="7" fill="#059669" />
      <rect x="1" y="4" width="9" height="5" fill="#059669" />
      {/* Cream belly */}
      <rect x="3" y="7" width="5" height="3" fill="#d1fae5" />
      {/* Big owl eyes */}
      <rect x="2" y="4" width="2" height="2" fill="#ffffff" />
      <rect x="7" y="4" width="2" height="2" fill="#ffffff" />
      <rect x="3" y="5" width="1" height="1" fill="#18181b" />
      <rect x="7" y="5" width="1" height="1" fill="#18181b" />
      {/* Tiny beak */}
      <rect x="5" y="6" width="1" height="1" fill="#f59e0b" />
      {/* Feet */}
      <rect x="3" y="10" width="2" height="1" fill="#d97706" />
      <rect x="6" y="10" width="2" height="1" fill="#d97706" />
      {/* Animated writing quill on right */}
      <g className={isWriting ? "pixel-quill-write" : ""}>
        <rect x="13" y="2" width="2" height="2" fill="#fef3c7" />
        <rect x="12" y="4" width="2" height="2" fill="#fde68a" />
        <rect x="11" y="6" width="2" height="2" fill="#f59e0b" />
        <rect x="10" y="8" width="1" height="2" fill="#78350f" />
        <rect x="10" y="10" width="1" height="1" fill="#18181b" />
      </g>
    </svg>
  );
}

/** Tiny celebratory pixel sparkle on concept landing / gloss completion */
export function PixelSpark({ className = "", size = 14 }: SpriteProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 10 10"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={`inline-block align-middle pixel-spark-burst ${className}`}
    >
      <rect x="4" y="1" width="2" height="2" fill="#f59e0b" />
      <rect x="4" y="7" width="2" height="2" fill="#f59e0b" />
      <rect x="1" y="4" width="2" height="2" fill="#fbbf24" />
      <rect x="7" y="4" width="2" height="2" fill="#fbbf24" />
      <rect x="4" y="4" width="2" height="2" fill="#fef08a" />
    </svg>
  );
}
