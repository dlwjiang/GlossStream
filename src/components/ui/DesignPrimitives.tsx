import { forwardRef, useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { X } from "lucide-react";
import { BrandMark } from "../BrandMark";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "live" | "danger-soft";
export type ButtonSize = "xs" | "sm" | "md";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  active?: boolean;
}

const BUTTON_SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: "h-7 px-2.5 text-[12px] gap-1.5 rounded-[var(--gs-radius-sm)]",
  sm: "h-[34px] px-3 text-[13px] gap-1.5 rounded-[var(--gs-radius-control)]",
  md: "h-9 px-4 text-[13px] gap-2 rounded-[var(--gs-radius-control)]",
};

const BUTTON_VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--gs-ink-1)] text-white border border-transparent shadow-[var(--gs-shadow-xs)] hover:bg-[#2c2a27]",
  secondary:
    "bg-[var(--gs-surface)] text-[var(--gs-ink-1)] border border-[var(--gs-border)] hover:border-[var(--gs-border-strong)] hover:bg-[var(--gs-surface-subtle)]",
  ghost:
    "bg-transparent text-[var(--gs-ink-2)] border border-transparent hover:bg-[var(--gs-surface-muted)]/75 hover:text-[var(--gs-ink-1)]",
  live:
    "bg-[var(--gs-live)] text-white border border-transparent shadow-[var(--gs-shadow-xs)] hover:bg-[var(--gs-live-hover)]",
  "danger-soft":
    "bg-[var(--gs-live-soft)] text-[var(--gs-live)] border border-[var(--gs-live-border)] hover:bg-[#fbe3e1]",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "secondary",
    size = "sm",
    active = false,
    className = "",
    type = "button",
    ...rest
  },
  ref,
) {
  // Neutral recessed selected state for open dropdowns/toggles so solid ink stays
  // strictly reserved for the single primary action per context.
  const variantCls = active
    ? "bg-[var(--gs-surface-muted)] text-[var(--gs-ink-1)] border border-[var(--gs-border-strong)]"
    : BUTTON_VARIANT_CLASSES[variant];

  return (
    <button
      ref={ref}
      type={type}
      data-active={active ? "true" : undefined}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center font-medium leading-none tracking-[-0.006em] transition-[background-color,border-color,color] duration-150 disabled:pointer-events-none disabled:opacity-40 ${BUTTON_SIZE_CLASSES[size]} ${variantCls} ${className}`}
      {...rest}
    />
  );
});

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
  size?: "sm" | "md";
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    label,
    active = false,
    size = "sm",
    className = "",
    type = "button",
    ...rest
  },
  ref,
) {
  const dim = size === "sm" ? "h-[34px] w-[34px]" : "h-9 w-9";
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={rest.title ?? label}
      data-active={active ? "true" : undefined}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[var(--gs-radius-control)] border transition-[background-color,border-color,color] duration-150 disabled:pointer-events-none disabled:opacity-40 ${dim} ${
        active
          ? "border-[var(--gs-border-strong)] bg-[var(--gs-surface-muted)] text-[var(--gs-ink-1)]"
          : "border-transparent bg-transparent text-[var(--gs-ink-2)] hover:bg-[var(--gs-surface-muted)]/75 hover:text-[var(--gs-ink-1)]"
      } ${className}`}
      {...rest}
    />
  );
});

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  title?: string;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  size?: "xs" | "sm";
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = "sm",
  className = "",
}: SegmentedControlProps<T>) {
  const trackHeight = size === "xs" ? "h-[30px]" : "h-[34px]";
  const itemCls =
    size === "xs"
      ? "h-[24px] px-2.5 text-[12px]"
      : "h-[28px] px-2.5 text-[12.5px]";

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`inline-flex items-center rounded-[var(--gs-radius-control)] bg-[var(--gs-surface-muted)]/90 p-[3px] ${trackHeight} ${className}`}
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={selected}
            title={opt.title}
            onClick={() => onChange(opt.value)}
            className={`inline-flex cursor-pointer items-center justify-center rounded-[var(--gs-radius-sm)] font-medium leading-none transition-[background-color,color,box-shadow] duration-150 ${itemCls} ${
              selected
                ? "bg-[var(--gs-surface)] text-[var(--gs-ink-1)] shadow-[var(--gs-shadow-xs)]"
                : "text-[var(--gs-ink-muted)] hover:text-[var(--gs-ink-1)]"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function StatusDot({
  state,
  label,
  className = "",
}: {
  state: "ready" | "loading" | "warn" | "live" | "idle";
  label?: string;
  className?: string;
}) {
  const cls =
    state === "ready"
      ? "bg-[var(--gs-ok)]"
      : state === "loading"
        ? "bg-[var(--gs-warn)] animate-pulse"
        : state === "warn"
          ? "bg-[var(--gs-live)]"
          : state === "live"
            ? "bg-[var(--gs-live)] animate-pulse"
            : "bg-[var(--gs-ink-4)]";
  return (
    <span
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${cls} ${className}`}
    />
  );
}

export type BadgeTone = "neutral" | "ok" | "warn" | "accent" | "live";

const BADGE_TONE_CLASSES: Record<BadgeTone, string> = {
  neutral:
    "border-[var(--gs-border)] bg-[var(--gs-surface)] text-[var(--gs-ink-2)]",
  ok: "border-[var(--gs-ok-border)] bg-[var(--gs-ok-soft)] text-[var(--gs-ok)]",
  warn: "border-[var(--gs-warn-border)] bg-[var(--gs-warn-soft)] text-[var(--gs-warn)]",
  accent:
    "border-[var(--gs-accent-border)] bg-[var(--gs-accent-soft)] text-[var(--gs-accent)]",
  live: "border-[var(--gs-live-border)] bg-[var(--gs-live-soft)] text-[var(--gs-live)]",
};

export function PillBadge({
  tone = "neutral",
  className = "",
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono-tabular text-[11px] font-medium leading-tight ${BADGE_TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function HairlineDivider({
  orientation = "vertical",
  className = "",
}: {
  orientation?: "vertical" | "horizontal";
  className?: string;
}) {
  return orientation === "vertical" ? (
    <span
      aria-hidden="true"
      className={`inline-block h-4 w-px shrink-0 bg-[var(--gs-border)] ${className}`}
    />
  ) : (
    <div aria-hidden="true" className={`h-px w-full bg-[var(--gs-border-subtle)] ${className}`} />
  );
}

interface ModalShellProps {
  isOpen: boolean;
  onClose: () => void;
  titleId: string;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  showBrandMark?: boolean;
  maxWidthClass?: string;
  bodyClassName?: string;
  footer?: ReactNode;
  children: ReactNode;
}

export function ModalShell({
  isOpen,
  onClose,
  titleId,
  eyebrow,
  title,
  subtitle,
  showBrandMark = false,
  maxWidthClass = "max-w-2xl",
  bodyClassName = "px-6 py-5 sm:px-7",
  footer,
  children,
}: ModalShellProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    // Move focus into dialog container cleanly once on open
    const frame = window.requestAnimationFrame(() => {
      dialogRef.current?.focus();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const dialog = dialogRef.current;
        const focusables = dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) {
          e.preventDefault();
          dialog.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (e.shiftKey) {
          if (active === first || active === dialog || !dialog.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || !dialog.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181715]/32 p-4 sm:p-6 backdrop-blur-[3px]"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[90dvh] w-full ${maxWidthClass} flex-col overflow-hidden rounded-[var(--gs-radius-modal)] border border-[var(--gs-border)] bg-[var(--gs-surface)] shadow-[var(--gs-shadow-lg)] focus:outline-none`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--gs-border-subtle)] bg-[var(--gs-surface)] px-6 py-4 sm:px-7">
          <div className="flex items-start gap-3">
            {showBrandMark && (
              <BrandMark size={26} variant="mark" className="mt-1 shrink-0" />
            )}
            <div>
              {eyebrow && (
                <p className="font-mono-tabular text-[11px] font-medium uppercase tracking-[0.1em] text-[var(--gs-ink-muted)]">
                  {eyebrow}
                </p>
              )}
              <h2
                id={titleId}
                className={`${eyebrow ? "mt-0.5" : ""} font-editorial text-[28px] sm:text-[30px] leading-[1.15] tracking-[-0.015em] text-[var(--gs-ink-1)]`}
              >
                {title}
              </h2>
              {subtitle && (
                <p className="mt-1 text-[13px] leading-relaxed text-[var(--gs-ink-muted)]">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="cursor-pointer rounded-[var(--gs-radius-control)] p-1.5 text-[var(--gs-ink-muted)] transition hover:bg-[var(--gs-surface-muted)] hover:text-[var(--gs-ink-1)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className={`editorial-scroll flex-1 overflow-y-auto ${bodyClassName}`}>{children}</div>

        {footer && (
          <div className="flex items-center justify-between gap-3 border-t border-[var(--gs-border-subtle)] bg-[var(--gs-surface)] px-6 py-3.5 sm:px-7">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
