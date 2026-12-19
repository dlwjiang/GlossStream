interface BrandMarkProps {
  /** Pixel size of the square emblem */
  size?: number;
  /** "ink" = dark archival seal (header/favicon), "paper" = warm paper seal (hero/modal) */
  variant?: "ink" | "paper";
  className?: string;
}

/**
 * GlossStream (语注流) geometric emblem:
 * Three speech-stream lines on the left (top receding, center focal, bottom subtle),
 * anchored by an editorial cinnabar focal node whose S-curve marginalia tether
 * reaches into the right margin to illuminate a gloss card.
 */
export function BrandMark({ size = 24, variant = "ink", className }: BrandMarkProps) {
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
        <>
          <rect x="1" y="1" width="30" height="30" rx="8" fill="#181715" />
          <rect
            x="1.75"
            y="1.75"
            width="28.5"
            height="28.5"
            rx="7.25"
            stroke="#F6F4EE"
            strokeOpacity="0.14"
            strokeWidth="1"
          />
          <line
            x1="6.75"
            y1="10.5"
            x2="15.25"
            y2="10.5"
            stroke="#F6F4EE"
            strokeOpacity="0.34"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <line
            x1="6.75"
            y1="16"
            x2="14.25"
            y2="16"
            stroke="#F6F4EE"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <line
            x1="6.75"
            y1="21.5"
            x2="11.75"
            y2="21.5"
            stroke="#F6F4EE"
            strokeOpacity="0.22"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <path
            d="M 16.4 16 C 19.8 16, 19.6 11.5, 22.8 11.5"
            stroke="#E07A58"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <circle cx="15.8" cy="16" r="2.25" fill="#D45732" />
          <rect x="21.8" y="9.25" width="4.6" height="4.6" rx="1.4" fill="#F6F4EE" />
        </>
      ) : (
        <>
          <rect x="1" y="1" width="30" height="30" rx="8" fill="#FFFFFF" />
          <rect
            x="1.5"
            y="1.5"
            width="29"
            height="29"
            rx="7.5"
            stroke="#DFD9CE"
            strokeWidth="1"
          />
          <line
            x1="6.75"
            y1="10.5"
            x2="15.25"
            y2="10.5"
            stroke="#181715"
            strokeOpacity="0.24"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <line
            x1="6.75"
            y1="16"
            x2="14.25"
            y2="16"
            stroke="#181715"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <line
            x1="6.75"
            y1="21.5"
            x2="11.75"
            y2="21.5"
            stroke="#181715"
            strokeOpacity="0.16"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <path
            d="M 16.4 16 C 19.8 16, 19.6 11.5, 22.8 11.5"
            stroke="#B84A27"
            strokeOpacity="0.78"
            strokeWidth="1.45"
            strokeLinecap="round"
          />
          <circle cx="15.8" cy="16" r="2.25" fill="#B84A27" />
          <rect
            x="21.8"
            y="9.25"
            width="4.6"
            height="4.6"
            rx="1.4"
            fill="#F6F4EE"
            stroke="#181715"
            strokeWidth="1.35"
          />
        </>
      )}
    </svg>
  );
}

export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2 select-none">
      <BrandMark size={compact ? 22 : 24} variant="ink" className="shrink-0 shadow-xs rounded-[6px]" />
      <div className="flex items-baseline gap-1.5">
        <span className="font-editorial text-[21px] leading-none tracking-[-0.015em] text-[var(--gs-ink-1)]">
          GlossStream
        </span>
        {!compact && (
          <>
            <span
              aria-hidden="true"
              className="hidden h-3 w-px bg-[var(--gs-border)] sm:inline-block self-center"
            />
            <span className="hidden text-[11.5px] font-normal tracking-[0.04em] text-[var(--gs-ink-3)] sm:inline">
              语注流
            </span>
          </>
        )}
      </div>
    </div>
  );
}
