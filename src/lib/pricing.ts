import type { TelemetryEvent, TelemetryTotals } from "../types";

export interface ModelPricing {
  /** USD per 1M input tokens */
  inputPerMillion?: number;
  /** USD per 1M output tokens */
  outputPerMillion?: number;
  /** USD per minute of audio */
  audioPerMinute?: number;
}

/**
 * Transparent reference pricing table (USD) for live session burn-rate estimation.
 * Local GlossTrigger-v2 ONNX, Web Speech, Simulator, and Offline Mock are $0.
 */
export const PRICING_TABLE: Record<string, ModelPricing> = {
  // Local / free
  "glosstrigger-v2-int8": { inputPerMillion: 0, outputPerMillion: 0 },
  "builtin-talks": { audioPerMinute: 0 },
  "zh-CN": { audioPerMinute: 0 },
  "en-US": { audioPerMinute: 0 },
  "heuristic-demo": { inputPerMillion: 0, outputPerMillion: 0 },
  "offline-sse-demo": { inputPerMillion: 0, outputPerMillion: 0 },

  // OpenAI Audio (Dec 2026 current + legacy fallback)
  "gpt-live-transcribe": { audioPerMinute: 0.017 },
  "gpt-transcribe": { audioPerMinute: 0.0045 },
  "gpt-4o-mini-transcribe": { audioPerMinute: 0.003 },
  "gpt-4o-transcribe": { audioPerMinute: 0.006 },
  "whisper-1": { audioPerMinute: 0.006 },

  // OpenAI Text (Dec 2026 current + legacy fallback)
  "gpt-6-luna": { inputPerMillion: 0.1, outputPerMillion: 0.5 },
  "gpt-5.4-nano": { inputPerMillion: 0.2, outputPerMillion: 1.25 },
  "gpt-5.4-mini": { inputPerMillion: 0.4, outputPerMillion: 2.0 },
  "gpt-4.1-nano": { inputPerMillion: 0.1, outputPerMillion: 0.4 },
  "gpt-4.1-mini": { inputPerMillion: 0.4, outputPerMillion: 1.6 },
  "gpt-4o-mini": { inputPerMillion: 0.15, outputPerMillion: 0.6 },
  "gpt-5-mini": { inputPerMillion: 0.25, outputPerMillion: 2.0 },

  // Google Gemini (Dec 2026 live audio + text)
  "gemini-transcribe-live-1": { audioPerMinute: 0.006 },
  "gemini-3.5-flash-lite": { inputPerMillion: 0.3, outputPerMillion: 2.5, audioPerMinute: 0.004 },
  "gemini-3.6-flash": { inputPerMillion: 0.75, outputPerMillion: 3.75, audioPerMinute: 0.006 },
  "gemini-3.8-flash": { inputPerMillion: 0.75, outputPerMillion: 3.75, audioPerMinute: 0.006 },
  "gemini-3.5-flash": { inputPerMillion: 0.5, outputPerMillion: 3.0, audioPerMinute: 0.005 },
  "gemini-3-flash-preview": { inputPerMillion: 0.5, outputPerMillion: 3.0, audioPerMinute: 0.005 },
  "gemini-2.5-flash-lite": { inputPerMillion: 0.1, outputPerMillion: 0.4, audioPerMinute: 0.0018 },
  "gemini-2.5-flash": { inputPerMillion: 0.3, outputPerMillion: 2.5, audioPerMinute: 0.0045 },
  "gemini-2.5-pro": { inputPerMillion: 1.25, outputPerMillion: 10.0 },
};

export function estimateTokenCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
): number {
  const p = PRICING_TABLE[model];
  if (!p) return 0;
  const inCost = ((p.inputPerMillion ?? 0) * Math.max(0, inputTokens)) / 1_000_000;
  const outCost = ((p.outputPerMillion ?? 0) * Math.max(0, outputTokens)) / 1_000_000;
  return inCost + outCost;
}

export function estimateAudioCostUsd(model: string, audioSeconds: number): number {
  const p = PRICING_TABLE[model];
  if (!p || !p.audioPerMinute) return 0;
  return (p.audioPerMinute * Math.max(0, audioSeconds)) / 60;
}

export interface AggregatedTelemetry {
  avgAsrMs: number | null;
  avgTriggerMs: number | null;
  avgGlossTtftMs: number | null;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  estimatedHourlyUsd: number;
  triggerEvaluations: number;
  cloudCallsSaved: number;
  savedPct: number;
}

export function createTelemetryTotals(): TelemetryTotals {
  return {
    totalEvents: 0,
    totalCostUsd: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalAudioSeconds: 0,
    asrCostUsd: 0,
    triggerCostUsd: 0,
    glosserCostUsd: 0,
  };
}

export function accumulateTelemetryEvent(
  totals: TelemetryTotals,
  ev: TelemetryEvent,
): TelemetryTotals {
  return {
    totalEvents: totals.totalEvents + 1,
    totalCostUsd: totals.totalCostUsd + ev.costUsd,
    totalInputTokens: totals.totalInputTokens + (ev.inputTokens ?? 0),
    totalOutputTokens: totals.totalOutputTokens + (ev.outputTokens ?? 0),
    totalAudioSeconds: totals.totalAudioSeconds + (ev.audioSeconds ?? 0),
    asrCostUsd: totals.asrCostUsd + (ev.kind === "asr" ? ev.costUsd : 0),
    triggerCostUsd: totals.triggerCostUsd + (ev.kind === "trigger" ? ev.costUsd : 0),
    glosserCostUsd: totals.glosserCostUsd + (ev.kind === "gloss" ? ev.costUsd : 0),
  };
}

export function aggregateTelemetry(
  events: TelemetryEvent[],
  sessionStartedAt: number,
  nowMs: number = Date.now(),
  cumulativeTotals?: TelemetryTotals,
): AggregatedTelemetry {
  const asrLat: number[] = [];
  const trigLat: number[] = [];
  const glossTtft: number[] = [];
  let rollingInputTokens = 0;
  let rollingOutputTokens = 0;
  let rollingCostUsd = 0;
  let triggerEvaluations = 0;
  let cloudCallsSaved = 0;

  for (const ev of events) {
    rollingCostUsd += ev.costUsd;
    rollingInputTokens += ev.inputTokens ?? 0;
    rollingOutputTokens += ev.outputTokens ?? 0;
    if (ev.kind === "asr") {
      asrLat.push(ev.latencyMs);
    } else if (ev.kind === "trigger") {
      trigLat.push(ev.latencyMs);
      triggerEvaluations += 1;
      if (ev.savedCall) cloudCallsSaved += 1;
    } else if (ev.kind === "gloss") {
      if (ev.ttftMs !== undefined) glossTtft.push(ev.ttftMs);
      if (ev.savedCall) cloudCallsSaved += 1;
    }
  }

  const totalCostUsd = cumulativeTotals ? cumulativeTotals.totalCostUsd : rollingCostUsd;
  const totalInputTokens = cumulativeTotals
    ? cumulativeTotals.totalInputTokens
    : rollingInputTokens;
  const totalOutputTokens = cumulativeTotals
    ? cumulativeTotals.totalOutputTokens
    : rollingOutputTokens;

  const avg = (arr: number[]) =>
    arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null;

  // Extrapolate burn rate smoothly after at least 15s of active session
  const elapsedSec = Math.max(15, (nowMs - sessionStartedAt) / 1000);
  const estimatedHourlyUsd = (totalCostUsd / elapsedSec) * 3600;
  const totalTriggerAndSkipped =
    triggerEvaluations + events.filter((e) => e.kind === "gloss" && e.savedCall).length;
  const savedPct =
    totalTriggerAndSkipped > 0
      ? Math.round((cloudCallsSaved / totalTriggerAndSkipped) * 100)
      : 0;

  return {
    avgAsrMs: avg(asrLat),
    avgTriggerMs: avg(trigLat),
    avgGlossTtftMs: avg(glossTtft),
    totalInputTokens,
    totalOutputTokens,
    totalCostUsd,
    estimatedHourlyUsd,
    triggerEvaluations,
    cloudCallsSaved,
    savedPct,
  };
}
