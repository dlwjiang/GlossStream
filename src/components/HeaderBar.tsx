import {
  ChevronDown,
  ChevronUp,
  KeyRound,
  Mic,
  MicOff,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import {
  CATCH_SENSITIVITY_PRESETS,
  getMetaPromptPreset,
  isSinglePassTrigger,
  sensitivityFromThreshold,
  type ApiKeys,
  type LangPref,
  type MetaPromptConfig,
  type ModelLoadProgress,
  type PipelineConfig,
} from "../types";

interface HeaderBarProps {
  config: PipelineConfig;
  keys: ApiKeys;
  modelProgress: ModelLoadProgress;
  metaPrompt: MetaPromptConfig;
  metaPromptOpen: boolean;
  onToggleMetaPrompt: () => void;
  pipelineOpen: boolean;
  onTogglePipeline: () => void;
  threshold: number;
  onThresholdChange: (next: number) => void;
  lang: LangPref;
  onLangChange: (next: LangPref) => void;
  isMicActive: boolean;
  micLevel: number;
  onToggleMic: () => void;
  liveFx: boolean;
  onToggleLiveFx: () => void;
  onClear: () => void;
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
  return <span className={`inline-block h-1.5 w-1.5 rounded-full ${cls}`} />;
}

export function HeaderBar({
  config,
  keys,
  modelProgress,
  metaPrompt,
  metaPromptOpen,
  onToggleMetaPrompt,
  pipelineOpen,
  onTogglePipeline,
  threshold,
  onThresholdChange,
  lang,
  onLangChange,
  isMicActive,
  micLevel,
  onToggleMic,
  liveFx,
  onToggleLiveFx,
  onClear,
  onOpenKeys,
}: HeaderBarProps) {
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

  const overallState: "ready" | "loading" | "warn" | "idle" =
    asrState === "warn" || triggerState === "warn" || (!singlePass && glosserState === "warn")
      ? "warn"
      : triggerState === "loading"
        ? "loading"
        : triggerState === "idle"
          ? "idle"
          : "ready";

  const pipelineSummary =
    config.triggerProvider === "openai-decisions"
      ? `Decisions · ${config.glosserProvider === "openai" ? config.glosserModel : config.glosserProvider}`
      : config.triggerProvider === "openai-responses"
        ? `Responses 1-Pass`
        : config.triggerProvider === "gemini-singlepass"
          ? `Gemini 1-Pass`
          : config.triggerProvider === "glosstrigger-v2"
            ? `ONNX · ${config.glosserProvider}`
            : `${config.triggerProvider} · ${config.glosserProvider}`;

  const activeMode = getMetaPromptPreset(metaPrompt.modeId);
  const hasCustomPrompt = metaPrompt.customPrompt.trim().length > 0;
  const activeSensitivity = sensitivityFromThreshold(threshold);

  return (
    <header className="shrink-0 border-b border-[#e7e5e0] bg-white px-3 py-1.5 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Left: Brand + Live Mic + Meta-Prompt Mode */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          <div className="flex items-baseline gap-1.5 pr-1">
            <h1 className="font-editorial text-[22px] leading-none tracking-tight text-zinc-900">
              GlossStream
            </h1>
            <span className="hidden text-xs text-zinc-400 sm:inline">语注流</span>
          </div>

          <button
            type="button"
            onClick={onToggleMic}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
              isMicActive
                ? "bg-rose-600 text-white hover:bg-rose-700"
                : "bg-zinc-900 text-white hover:bg-zinc-800"
            }`}
          >
            {isMicActive ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            <span>{isMicActive ? "Stop Mic" : "Start Mic"}</span>
            {isMicActive && (
              <span
                className="inline-block h-2 w-2 rounded-full bg-white transition-transform"
                style={{ transform: `scale(${0.85 + Math.min(0.8, micLevel * 12)})` }}
              />
            )}
          </button>

          <button
            type="button"
            data-metaprompt-toggle="true"
            onClick={onToggleMetaPrompt}
            title="Tune extraction & explanation meta-prompt"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              metaPromptOpen
                ? "border-zinc-900 bg-zinc-900 text-white"
                : "border-[#e2dfd8] bg-[#faf9f6] text-zinc-800 hover:border-zinc-400 hover:bg-white"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 opacity-80" />
            <span>{activeMode.shortLabel}</span>
            {hasCustomPrompt && (
              <span
                className={`inline-block h-1.5 w-1.5 rounded-full ${
                  metaPromptOpen ? "bg-amber-300" : "bg-amber-500"
                }`}
                title="Custom meta-prompt active"
              />
            )}
            <ChevronDown className="h-3 w-3 opacity-60" />
          </button>
        </div>

        {/* Center: Catch Sensitivity (Broad / Balanced / Deep) + Output Language */}
        <div className="flex items-center gap-2.5">
          <div
            className="hidden items-center gap-1.5 md:flex"
            title="How aggressively to catch terms: Broad catches everything helpful, Balanced focuses on core concepts, Deep shows only rare specialist jargon"
          >
            <span className="hidden text-[10px] font-medium uppercase tracking-wider text-zinc-400 xl:inline">
              Catch
            </span>
            <div className="inline-flex rounded-lg border border-[#e2dfd8] bg-[#faf9f6] p-0.5 text-[11px]">
              {CATCH_SENSITIVITY_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.description}
                  onClick={() => onThresholdChange(preset.threshold)}
                  className={`rounded-md px-2 py-0.5 font-medium transition ${
                    activeSensitivity === preset.id
                      ? "bg-white text-zinc-900 shadow-xs"
                      : "text-zinc-500 hover:text-zinc-800"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="inline-flex rounded-lg border border-[#e2dfd8] bg-[#faf9f6] p-0.5 text-[11px]">
            {(["AUTO", "ZH", "EN"] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => onLangChange(opt)}
                className={`rounded-md px-2 py-0.5 font-medium transition ${
                  lang === opt
                    ? "bg-white text-zinc-900 shadow-xs"
                    : "text-zinc-500 hover:text-zinc-800"
                }`}
              >
                {opt === "AUTO" ? "EN/中文" : opt === "ZH" ? "中文" : "EN"}
              </button>
            ))}
          </div>
        </div>

        {/* Right: Pipeline Drawer Toggle + API Keys + Clear */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onTogglePipeline}
            title="Configure ASR, Decisions / Trigger, Glosser, Simulator & Audio Upload"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              pipelineOpen
                ? "border-zinc-900 bg-zinc-900 text-white"
                : "border-[#e2dfd8] bg-white text-zinc-700 hover:border-zinc-400 hover:bg-[#faf9f6]"
            }`}
          >
            <StatusDot state={overallState} />
            <SlidersHorizontal className="h-3 w-3 opacity-75" />
            <span className="hidden font-mono-tabular text-[11px] sm:inline">
              {pipelineSummary}
            </span>
            {pipelineOpen ? (
              <ChevronUp className="h-3 w-3 opacity-60" />
            ) : (
              <ChevronDown className="h-3 w-3 opacity-60" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleLiveFx}
            title={
              liveFx
                ? "Live pixel animations ON (click to switch to quiet editorial mode)"
                : "Live pixel animations OFF (click to enable scanner, throw & scribe FX)"
            }
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
              liveFx
                ? "border-amber-300 bg-amber-50/90 text-amber-900 hover:bg-amber-100/80"
                : "border-[#e2dfd8] bg-white text-zinc-400 hover:border-zinc-400 hover:text-zinc-700"
            }`}
          >
            <Wand2 className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">Live FX</span>
          </button>

          <button
            type="button"
            onClick={onOpenKeys}
            className="inline-flex items-center gap-1 rounded-lg border border-[#e2dfd8] bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-400 hover:bg-[#faf9f6]"
          >
            <KeyRound className="h-3.5 w-3.5 text-zinc-500" />
            <span className="hidden sm:inline">Keys</span>
            <span className="font-mono-tabular text-[10px] text-zinc-400">
              {[hasOpenAI ? "OAI" : null, hasGemini ? "GEM" : null].filter(Boolean).join("+") ||
                "none"}
            </span>
          </button>

          <button
            type="button"
            onClick={onClear}
            title="Clear transcript & glosses"
            className="inline-flex items-center gap-1 rounded-lg border border-[#e2dfd8] bg-white px-2 py-1.5 text-xs text-zinc-500 transition hover:border-zinc-400 hover:bg-[#faf9f6] hover:text-zinc-900"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Clear</span>
          </button>
        </div>
      </div>
    </header>
  );
}
