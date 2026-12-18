import { useState } from "react";
import { ChevronUp, RotateCcw } from "lucide-react";
import type { AggregatedTelemetry } from "../lib/pricing";

interface TelemetryBarProps {
  stats: AggregatedTelemetry;
  knownTerms: string[];
  onRestoreKnown: (termKey: string) => void;
}

export function TelemetryBar({ stats, knownTerms, onRestoreKnown }: TelemetryBarProps) {
  const [knownOpen, setKnownOpen] = useState(false);

  return (
    <footer className="relative shrink-0 border-t border-[#e7e5e0] bg-[#fcfbf9] px-3 py-1.5 sm:px-4">
      {/* Popover for Suppressed Known Terms */}
      {knownOpen && knownTerms.length > 0 && (
        <div className="absolute bottom-full right-3 z-30 mb-1.5 w-80 max-w-[calc(100vw-24px)] rounded-xl border border-[#dedad2] bg-white p-3 shadow-[0_8px_28px_rgba(0,0,0,0.10)]">
          <div className="flex items-center justify-between border-b border-[#f0eee9] pb-1.5">
            <span className="text-[11px] font-semibold text-zinc-700">
              Suppressed Known Terms ({knownTerms.length})
            </span>
            <span className="font-mono-tabular text-[10px] text-emerald-700">$0 skipped</span>
          </div>
          <div className="mt-2 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
            {knownTerms.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => onRestoreKnown(term)}
                title="Click to restore explanations for this term"
                className="inline-flex items-center gap-1 rounded-full border border-[#e2dfd8] bg-[#faf9f6] px-2 py-0.5 text-[11px] text-zinc-700 transition hover:border-zinc-400 hover:bg-white hover:text-zinc-950"
              >
                <span>{term}</span>
                <RotateCcw className="h-2.5 w-2.5 text-zinc-400" />
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-zinc-500">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 font-mono-tabular">
          <span>
            <span className="text-zinc-400">ASR</span>{" "}
            <strong className="font-medium text-zinc-700">
              {stats.avgAsrMs !== null ? `${stats.avgAsrMs}ms` : "—"}
            </strong>
          </span>
          <span>
            <span className="text-zinc-400">Trigger</span>{" "}
            <strong className="font-medium text-zinc-700">
              {stats.avgTriggerMs !== null ? `${stats.avgTriggerMs}ms` : "—"}
            </strong>
          </span>
          <span>
            <span className="text-zinc-400">Gloss TTFT</span>{" "}
            <strong className="font-medium text-zinc-700">
              {stats.avgGlossTtftMs !== null ? `${stats.avgGlossTtftMs}ms` : "—"}
            </strong>
          </span>
          <span className="hidden sm:inline">
            <span className="text-zinc-400">Tokens</span>{" "}
            <strong className="font-medium text-zinc-700">
              {stats.totalInputTokens.toLocaleString()} in /{" "}
              {stats.totalOutputTokens.toLocaleString()} out
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono-tabular">
          <span>
            <span className="text-zinc-400">Session</span>{" "}
            <strong className="font-medium text-zinc-700">${stats.totalCostUsd.toFixed(4)}</strong>
            <span className="text-zinc-400"> · </span>
            <strong className="font-medium text-zinc-700">
              ${stats.estimatedHourlyUsd.toFixed(2)}/hr
            </strong>
          </span>
          <span className="hidden items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] text-emerald-800 md:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            <span>
              {stats.savedPct}% saved ({stats.cloudCallsSaved})
            </span>
          </span>
          {knownTerms.length > 0 && (
            <button
              type="button"
              onClick={() => setKnownOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-[#e2dfd8] bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-600 transition hover:border-zinc-400 hover:text-zinc-900"
            >
              <span>Known ({knownTerms.length})</span>
              <ChevronUp
                className={`h-3 w-3 transition-transform ${knownOpen ? "rotate-180" : ""}`}
              />
            </button>
          )}
        </div>
      </div>
    </footer>
  );
}
