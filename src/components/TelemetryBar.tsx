import { useEffect, useRef, useState } from "react";
import { ChevronUp, RotateCcw } from "lucide-react";
import type { CueStats } from "../lib/listener";
import type { AggregatedTelemetry } from "../lib/pricing";
import { StatusDot } from "./ui/DesignPrimitives";

interface TelemetryBarProps {
  stats: AggregatedTelemetry;
  cues: CueStats;
  knownTerms: string[];
  onRestoreKnown: (termKey: string) => void;
  isMicActive?: boolean;
  isStreaming?: boolean;
}

export function TelemetryBar({
  stats,
  cues,
  knownTerms,
  onRestoreKnown,
  isMicActive = false,
  isStreaming = false,
}: TelemetryBarProps) {
  const [openMenu, setOpenMenu] = useState<"known" | "stats" | null>(null);
  const footerRef = useRef<HTMLElement | null>(null);
  const knownBtnRef = useRef<HTMLButtonElement | null>(null);
  const statsBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        const trigger = openMenu === "known" ? knownBtnRef.current : statsBtnRef.current;
        setOpenMenu(null);
        trigger?.focus();
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (footerRef.current && !footerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [openMenu]);

  const statusText = isMicActive ? "Listening" : isStreaming ? "Streaming" : "Ready";
  const statusDotState: "live" | "ready" | "idle" = isMicActive
    ? "live"
    : isStreaming
      ? "ready"
      : "idle";

  const primaryLatencyLabel =
    stats.avgAsrMs !== null
      ? { label: "ASR", value: `${stats.avgAsrMs} ms` }
      : stats.avgTriggerMs !== null
        ? { label: "Extract", value: `${stats.avgTriggerMs} ms` }
        : stats.avgGlossTtftMs !== null
          ? { label: "First token", value: `${stats.avgGlossTtftMs} ms` }
          : null;

  const hasBaseline =
    stats.totalInputTokens > 0 ||
    stats.totalOutputTokens > 0 ||
    stats.cloudCallsSaved > 0 ||
    stats.totalCostUsd > 0;

  return (
    <footer
      ref={footerRef}
      className="relative shrink-0 border-t border-[var(--gs-border-subtle)] bg-[var(--gs-surface-subtle)] px-4 sm:px-6"
    >
      {/* Popover: Suppressed Known Terms */}
      {openMenu === "known" && knownTerms.length > 0 && (
        <div
          id="gs-known-popover"
          role="region"
          aria-label="Suppressed known terms"
          className="absolute bottom-full right-4 z-40 mb-2 w-80 max-w-[calc(100vw-32px)] rounded-[var(--gs-radius-card)] border border-[var(--gs-border)] bg-[var(--gs-surface)] p-4 shadow-[var(--gs-shadow-md)] sm:right-6"
        >
          <div className="flex items-center justify-between border-b border-[var(--gs-border-subtle)] pb-2">
            <span className="text-[13px] font-medium text-[var(--gs-ink-1)]">
              Known terms ({knownTerms.length})
            </span>
            <span className="text-[12px] text-[var(--gs-ink-muted)]">Click to restore</span>
          </div>
          <div className="editorial-scroll mt-3 flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
            {knownTerms.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => onRestoreKnown(term)}
                title="Restore explanations for this term"
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--gs-border)] bg-[var(--gs-surface-subtle)] px-2.5 py-1 text-[12px] text-[var(--gs-ink-2)] transition hover:border-[var(--gs-border-strong)] hover:bg-[var(--gs-surface)] hover:text-[var(--gs-ink-1)]"
              >
                <span>{term}</span>
                <RotateCcw className="h-3 w-3 text-[var(--gs-ink-3)]" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Popover: On-Demand Telemetry Details */}
      {openMenu === "stats" && (
        <div
          id="gs-stats-popover"
          role="region"
          aria-label="Session telemetry details"
          className="absolute bottom-full right-4 z-40 mb-2 w-[520px] max-h-[75dvh] overflow-y-auto max-w-[calc(100vw-32px)] rounded-[var(--gs-radius-card)] border border-[var(--gs-border)] bg-[var(--gs-surface)] p-4 shadow-[var(--gs-shadow-md)] sm:right-6"
        >
          <div className="mb-4 border-b border-[var(--gs-border-subtle)] pb-3 text-[12px] text-[var(--gs-ink-muted)]">
            <p className="font-medium text-[var(--gs-ink-1)]">Timed cues in Focus and Room display</p>
            <p className="mt-1">{cues.shown} shown · {cues.skipped} skipped</p>
            {cues.medianMs !== null && (
              <p>From phrase in transcript to cue selection · median {cues.medianMs} ms · p90 {cues.p90Ms} ms</p>
            )}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <p className="text-[12px] font-medium text-[var(--gs-ink-1)]">Performance</p>
              <dl className="mt-2 space-y-1.5 text-[12px]">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[var(--gs-ink-muted)]">ASR</dt>
                  <dd className="font-mono-tabular text-[var(--gs-ink-1)]">
                    {stats.avgAsrMs !== null ? `${stats.avgAsrMs} ms` : "—"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[var(--gs-ink-muted)]">Extraction</dt>
                  <dd className="font-mono-tabular text-[var(--gs-ink-1)]">
                    {stats.avgTriggerMs !== null ? `${stats.avgTriggerMs} ms` : "—"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[var(--gs-ink-muted)]">First token</dt>
                  <dd className="font-mono-tabular text-[var(--gs-ink-1)]">
                    {stats.avgGlossTtftMs !== null ? `${stats.avgGlossTtftMs} ms` : "—"}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="sm:border-l sm:border-[var(--gs-border-subtle)] sm:pl-4">
              <p className="text-[12px] font-medium text-[var(--gs-ink-1)]">Usage</p>
              <dl className="mt-2 space-y-1.5 text-[12px]">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[var(--gs-ink-muted)]">Input</dt>
                  <dd className="font-mono-tabular text-[var(--gs-ink-1)]">
                    {stats.totalInputTokens.toLocaleString()}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[var(--gs-ink-muted)]">Output</dt>
                  <dd className="font-mono-tabular text-[var(--gs-ink-1)]">
                    {stats.totalOutputTokens.toLocaleString()}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[var(--gs-ink-muted)]">Hourly</dt>
                  <dd className="font-mono-tabular text-[var(--gs-ink-1)]">
                    ${stats.estimatedHourlyUsd.toFixed(2)}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="sm:border-l sm:border-[var(--gs-border-subtle)] sm:pl-4">
              <p className="text-[12px] font-medium text-[var(--gs-ink-1)]">Efficiency</p>
              <dl className="mt-2 space-y-1.5 text-[12px]">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[var(--gs-ink-muted)]">Calls saved</dt>
                  <dd className="font-mono-tabular text-[var(--gs-ink-1)]">
                    {stats.cloudCallsSaved}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[var(--gs-ink-muted)]">Saved</dt>
                  <dd className="font-mono-tabular text-[var(--gs-ink-1)]">
                    {hasBaseline ? `${stats.savedPct}%` : "—"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[var(--gs-ink-muted)]">Known terms</dt>
                  <dd className="font-mono-tabular text-[var(--gs-ink-1)]">{knownTerms.length}</dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      )}

      {/* Quiet Fixed-Height 36px Status Strip */}
      <div className="flex h-[var(--gs-footer-height)] items-center justify-between gap-4 overflow-hidden text-[12px] text-[var(--gs-ink-muted)]">
        <div className="flex min-w-0 items-center gap-4">
          <span className="inline-flex items-center gap-2 font-medium text-[var(--gs-ink-2)]">
            <StatusDot state={statusDotState} />
            <span>{statusText}</span>
          </span>

          {primaryLatencyLabel && (
            <span className="hidden items-center gap-1.5 sm:inline-flex">
              <span>{primaryLatencyLabel.label}</span>
              <span className="font-mono-tabular text-[11px] font-medium text-[var(--gs-ink-1)]">
                {primaryLatencyLabel.value}
              </span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-4">
          <span className="hidden items-center gap-1.5 sm:inline-flex">
            <span>Session</span>
            <span className="font-mono-tabular text-[11px] font-medium text-[var(--gs-ink-1)]">
              ${stats.totalCostUsd.toFixed(4)}
            </span>
          </span>

          {knownTerms.length > 0 && (
            <button
              ref={knownBtnRef}
              type="button"
              aria-expanded={openMenu === "known"}
              aria-controls="gs-known-popover"
              onClick={() => setOpenMenu((m) => (m === "known" ? null : "known"))}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-[var(--gs-radius-sm)] px-1.5 py-0.5 text-[12px] font-medium transition hover:text-[var(--gs-ink-1)] ${
                openMenu === "known"
                  ? "bg-[var(--gs-surface-muted)] text-[var(--gs-ink-1)]"
                  : "text-[var(--gs-ink-2)]"
              }`}
            >
              <span>Known</span>
              <span className="font-mono-tabular text-[11px]">{knownTerms.length}</span>
            </button>
          )}

          <button
            ref={statsBtnRef}
            type="button"
            aria-expanded={openMenu === "stats"}
            aria-controls="gs-stats-popover"
            onClick={() => setOpenMenu((m) => (m === "stats" ? null : "stats"))}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-[var(--gs-radius-sm)] px-1.5 py-0.5 text-[12px] font-medium transition hover:text-[var(--gs-ink-1)] ${
              openMenu === "stats"
                ? "bg-[var(--gs-surface-muted)] text-[var(--gs-ink-1)]"
                : "text-[var(--gs-ink-2)]"
            }`}
          >
            <span>Stats</span>
            <ChevronUp
              className={`h-3.5 w-3.5 transition-transform duration-150 ${
                openMenu === "stats" ? "rotate-180" : ""
              }`}
            />
          </button>
        </div>
      </div>
    </footer>
  );
}
