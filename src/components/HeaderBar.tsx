import { KeyRound } from "lucide-react";
import {
  isSinglePassTrigger,
  type ApiKeys,
  type ModelLoadProgress,
  type PipelineConfig,
} from "../types";

interface HeaderBarProps {
  config: PipelineConfig;
  keys: ApiKeys;
  modelProgress: ModelLoadProgress;
  onOpenKeys: () => void;
}

function StatusDot({ state }: { state: "ready" | "loading" | "warn" | "idle" }) {
  const cls =
    state === "ready"
      ? "bg-emerald-500"
      : state === "loading"
        ? "bg-amber-500 animate-pulse"
        : state === "warn"
          ? "bg-rose-500"
          : "bg-zinc-300";
  return <span className={`inline-block h-2 w-2 rounded-full ${cls}`} />;
}

export function HeaderBar({ config, keys, modelProgress, onOpenKeys }: HeaderBarProps) {
  const hasOpenAI = Boolean(keys.openaiApiKey.trim()) || !keys.openaiBaseUrl.includes("api.openai.com");
  const hasGemini = Boolean(keys.geminiApiKey.trim()) || !keys.geminiBaseUrl.includes("googleapis.com");

  const asrState: "ready" | "warn" =
    config.asrProvider === "openai"
      ? hasOpenAI
        ? "ready"
        : "warn"
      : config.asrProvider === "gemini"
        ? hasGemini
          ? "ready"
          : "warn"
        : "ready";

  const singlePass = isSinglePassTrigger(config.triggerProvider);

  const triggerState: "ready" | "loading" | "warn" | "idle" =
    config.triggerProvider === "glosstrigger-v2"
      ? modelProgress.status === "ready"
        ? "ready"
        : modelProgress.status === "loading"
          ? "loading"
          : modelProgress.status === "error"
            ? "warn"
            : "idle"
      : config.triggerProvider === "openai" ||
          config.triggerProvider === "openai-responses" ||
          config.triggerProvider === "openai-decisions"
        ? hasOpenAI
          ? "ready"
          : "warn"
        : config.triggerProvider === "gemini" || config.triggerProvider === "gemini-singlepass"
          ? hasGemini
            ? "ready"
            : "warn"
          : "ready";

  const glosserState: "ready" | "warn" =
    config.glosserProvider === "openai"
      ? hasOpenAI
        ? "ready"
        : "warn"
      : config.glosserProvider === "gemini"
        ? hasGemini
          ? "ready"
          : "warn"
        : "ready";

  const triggerLabel =
    config.triggerProvider === "glosstrigger-v2"
      ? modelProgress.status === "ready"
        ? `GlossTrigger-v2 · ${modelProgress.provider ?? "wasm"}`
        : modelProgress.status === "loading"
          ? `Loading ONNX${
              modelProgress.totalBytes
                ? ` ${Math.round(((modelProgress.loadedBytes ?? 0) / modelProgress.totalBytes) * 100)}%`
                : "..."
            }`
          : "GlossTrigger-v2 · not loaded"
      : config.triggerProvider === "openai-decisions"
        ? `Decisions · ${config.triggerModel}`
        : config.triggerProvider === "openai-responses"
          ? `Responses 1-Pass · ${config.triggerModel}`
        : config.triggerProvider === "gemini-singlepass"
          ? `Gemini 1-Pass · ${config.triggerModel}`
          : `${config.triggerProvider} · ${config.triggerModel}`;

  return (
    <header className="flex flex-wrap items-center justify-between gap-4 pb-4">
      <div className="flex items-baseline gap-3">
        <h1 className="font-editorial text-3xl tracking-tight text-zinc-900">
          GlossStream <span className="text-xl text-zinc-500">语注流</span>
        </h1>
        <span className="hidden text-xs text-zinc-500 sm:inline">
          Hybrid real-time bilingual companion · Local GlossTrigger-v2 + OpenAI / Gemini
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 rounded-full border border-[#e7e5e0] bg-white px-2.5 py-1 text-[11px] font-mono-tabular text-zinc-600">
          <StatusDot state={asrState} />
          <span>ASR: {config.asrProvider}</span>
        </div>
        <div className="flex items-center gap-1.5 rounded-full border border-[#e7e5e0] bg-white px-2.5 py-1 text-[11px] font-mono-tabular text-zinc-600">
          <StatusDot state={triggerState} />
          <span>{triggerLabel}</span>
        </div>
        {!singlePass && (
          <div className="flex items-center gap-1.5 rounded-full border border-[#e7e5e0] bg-white px-2.5 py-1 text-[11px] font-mono-tabular text-zinc-600">
            <StatusDot state={glosserState} />
            <span>Gloss: {config.glosserProvider}</span>
          </div>
        )}
        <button
          type="button"
          onClick={onOpenKeys}
          className="inline-flex items-center gap-1.5 rounded-full border border-zinc-300 bg-white px-3 py-1 text-xs font-medium text-zinc-800 transition hover:border-zinc-400 hover:bg-zinc-50"
        >
          <KeyRound className="h-3.5 w-3.5 text-zinc-600" />
          <span>API Keys</span>
          <span className="font-mono-tabular text-[10px] text-zinc-500">
            {[hasOpenAI ? "OAI" : null, hasGemini ? "GEM" : null]
              .filter(Boolean)
              .join("+") || "none"}
          </span>
        </button>
      </div>
    </header>
  );
}
