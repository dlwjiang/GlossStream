import { useEffect, useState } from "react";
import { ChevronUp, RotateCcw } from "lucide-react";
import type { AggregatedTelemetry } from "../lib/pricing";
import { Button, PillBadge, StatusDot } from "./ui/DesignPrimitives";

interface TelemetryBarProps {
  stats: AggregatedTelemetry;
  knownTerms: string[];
  onRestoreKnown: (termKey: string) => void;
}

export function TelemetryBar({ stats, knownTerms, onRestoreKnown }: TelemetryBarProps) {
  const [knownOpen, setKnownOpen] = useState(false);

  useEffect(() => {
    if (!knownOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setKnownOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [knownOpen]);

  return (
    <footer className="relative shrink-0 border-t border-[var(--gs-border-subtle)] bg-[var(--gs-surface-subtle)] px-3 py-1.5 sm:px-5">
      {/* Popover for Suppressed Known Terms */}
      {knownOpen && knownTerms.length > 0 && (
        <div className="absolute bottom-full right-3 z-30 mb-2 w-80 max-w-[calc(100vw-24px)] rounded-[var(--gs-radius-lg)] border border-[var(--gs-border)] bg-[var(--gs-surface)] p-3.5 shadow-[var(--gs-shadow-md)]">
          <div className="flex items-center justify-between border-b border-[var(--gs-border-subtle)] pb-2">
            <span className="text-[11.5px] font-semibold text-[var(--gs-ink-1)]">
              Suppressed Known Terms ({knownTerms.length})
            </span>
            <PillBadge tone="ok">$0 skipped</PillBadge>
          </div>
          <div className="editorial-scroll mt-2.5 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
            {knownTerms.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => onRestoreKnown(term)}
                title="Click to restore explanations for this term"
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--gs-border)] bg-[var(--gs-surface-subtle)] px-2.5 py-0.5 text-[11px] text-[var(--gs-ink-2)] transition hover:border-[var(--gs-border-strong)] hover:bg-[var(--gs-surface)] hover:text-[var(--gs-ink-1)]"
              >
                <span>{term}</span>
                <RotateCcw className="h-2.5 w-2.5 text-[var(--gs-ink-4)]" />
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-[var(--gs-ink-3)]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 font-mono-tabular">
          <span>
            <span className="text-[var(--gs-ink-4)]">ASR</span>{" "}
            <strong className="font-medium text-[var(--gs-ink-2)]">
              {stats.avgAsrMs !== null ? `${stats.avgAsrMs}ms` : "—"}
            </strong>
          </span>
          <span>
            <span className="text-[var(--gs-ink-4)]">Extract</span>{" "}
            <strong className="font-medium text-[var(--gs-ink-2)]">
              {stats.avgTriggerMs !== null ? `${stats.avgTriggerMs}ms` : "—"}
            </strong>
          </span>
          <span>
            <span className="text-[var(--gs-ink-4)]">Gloss TTFT</span>{" "}
            <strong className="font-medium text-[var(--gs-ink-2)]">
              {stats.avgGlossTtftMs !== null ? `${stats.avgGlossTtftMs}ms` : "—"}
            </strong>
          </span>
          <span className="hidden sm:inline">
            <span className="text-[var(--gs-ink-4)]">Tokens</span>{" "}
            <strong className="font-medium text-[var(--gs-ink-2)]">
              {stats.totalInputTokens.toLocaleString()} in /{" "}
              {stats.totalOutputTokens.toLocaleString()} out
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono-tabular">
          <span>
            <span className="text-[var(--gs-ink-4)]">Session</span>{" "}
            <strong className="font-medium text-[var(--gs-ink-2)]">
              ${stats.totalCostUsd.toFixed(4)}
            </strong>
            <span className="text-[var(--gs-ink-4)]"> · </span>
            <strong className="font-medium text-[var(--gs-ink-2)]">
              ${stats.estimatedHourlyUsd.toFixed(2)}/hr
            </strong>
          </span>
          <PillBadge tone="ok" className="hidden md:inline-flex py-0">
            <StatusDot state="ready" />
            <span>
              {stats.savedPct}% saved ({stats.cloudCallsSaved})
            </span>
          </PillBadge>
          {knownTerms.length > 0 && (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => setKnownOpen((v) => !v)}
              className="h-6 px-2 text-[10.5px]"
            >
              <span>Known ({knownTerms.length})</span>
              <ChevronUp
                className={`h-3 w-3 transition-transform ${knownOpen ? "rotate-180" : ""}`}
              />
            </Button>
          )}
        </div>
      </div>
    </footer>
  );
}
