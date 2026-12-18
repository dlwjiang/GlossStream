import type { AggregatedTelemetry } from "../lib/pricing";

interface TelemetryBarProps {
  stats: AggregatedTelemetry;
}

export function TelemetryBar({ stats }: TelemetryBarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-xl border border-[#e7e5e0] bg-white px-4 py-2 text-xs text-zinc-600">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono-tabular">
        <span>
          <span className="text-zinc-400">ASR</span>{" "}
          <strong className="font-medium text-zinc-800">
            {stats.avgAsrMs !== null ? `${stats.avgAsrMs} ms` : "—"}
          </strong>
        </span>
        <span>
          <span className="text-zinc-400">Trigger</span>{" "}
          <strong className="font-medium text-zinc-800">
            {stats.avgTriggerMs !== null ? `${stats.avgTriggerMs} ms` : "—"}
          </strong>
        </span>
        <span>
          <span className="text-zinc-400">Gloss TTFT</span>{" "}
          <strong className="font-medium text-zinc-800">
            {stats.avgGlossTtftMs !== null ? `${stats.avgGlossTtftMs} ms` : "—"}
          </strong>
        </span>
        <span>
          <span className="text-zinc-400">Tokens</span>{" "}
          <strong className="font-medium text-zinc-800">
            {stats.totalInputTokens.toLocaleString()} in / {stats.totalOutputTokens.toLocaleString()} out
          </strong>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono-tabular">
        <span>
          <span className="text-zinc-400">Session</span>{" "}
          <strong className="font-medium text-zinc-800">${stats.totalCostUsd.toFixed(4)}</strong>
          <span className="text-zinc-400"> · est </span>
          <strong className="font-medium text-zinc-800">${stats.estimatedHourlyUsd.toFixed(2)}/hr</strong>
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] text-emerald-800">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          <span>
            {stats.savedPct}% cloud calls saved ({stats.cloudCallsSaved})
          </span>
        </span>
      </div>
    </div>
  );
}
