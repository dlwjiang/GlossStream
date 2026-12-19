interface BrandMarkProps {
  /** Pixel size of the square emblem */
  size?: number;
  /**
   * "mark"  = freestanding architectural ribbon (header / editorial default)
   * "ink"   = obsidian archival tile (app icon / favicon)
   * "paper" = warm white tile with 1px hairline border
   */
  variant?: "mark" | "ink" | "paper";
  className?: string;
}

/**
 * GlossStream (语注流) geometric mark — inspired by Swiss typographic diagrams:
 * A single bold speech stream enters from the left and rises into the primary
 * transcript track, while a parallel cinnabar gloss ribbon branches cleanly
 * downward across an intentional negative-space cleft. Two bold forms only,
 * engineered for instant legibility from 16px favicons up to display scale.
 */
export function BrandMark({ size = 26, variant = "mark", className }: BrandMarkProps) {
  if (variant === "mark") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <path
          d="M 2 14.5 L 8.2 14.5 C 12.8 14.5 13.8 6.5 19.2 6.5 L 30 6.5 L 30 10.5 L 21.2 10.5 C 15.8 10.5 14.8 18.5 10.2 18.5 L 2 18.5 Z"
          fill="#181715"
        />
        <path
          d="M 13.8 19.0 C 16.6 18.9 17.6 21.5 21.2 21.5 L 30 21.5 L 30 25.5 L 20.0 25.5 C 16.2 25.5 15.6 20.7 13.2 19.8 C 12.6 19.55 12.9 19.0 13.8 19.0 Z"
          fill="#B84A27"
        />
      </svg>
    );
  }

  const isInk = variant === "ink";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {isInk ? (
        <rect x="1" y="1" width="30" height="30" rx="8" fill="#181715" />
      ) : (
        <rect
          x="1.5"
          y="1.5"
          width="29"
          height="29"
          rx="7.5"
          fill="#FFFFFF"
          stroke="#DFD9CE"
          strokeWidth="1"
        />
      )}
      <path
        d="M 5 14.5 L 10.0 14.5 C 13.8 14.5 14.6 7.8 19.0 7.8 L 27 7.8 L 27 11.4 L 20.4 11.4 C 16.2 11.4 15.4 18.1 11.6 18.1 L 5 18.1 Z"
        fill={isInk ? "#F6F4EE" : "#181715"}
      />
      <path
        d="M 15.1 19.4 C 17.4 19.3 18.4 20.9 21.1 20.9 L 27 20.9 L 27 24.5 L 20.0 24.5 C 16.9 24.5 16.3 20.8 14.5 20.1 C 14.0 19.9 14.2 19.4 15.1 19.4 Z"
        fill={isInk ? "#DF5F36" : "#B84A27"}
      />
    </svg>
  );
}

export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <BrandMark size={compact ? 22 : 26} variant="mark" className="shrink-0" />
      <div className="flex items-baseline gap-2">
        <span className="font-editorial text-[24px] leading-none tracking-[-0.015em] text-[var(--gs-ink-1)]">
          GlossStream
        </span>
        {!compact && (
          <span className="hidden text-[12px] font-medium tracking-[0.04em] text-[var(--gs-ink-muted)] xl:inline">
            语注流
          </span>
        )}
      </div>
    </div>
  );
}
