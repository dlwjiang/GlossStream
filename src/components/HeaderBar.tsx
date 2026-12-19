import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Mic,
  MicOff,
  SlidersHorizontal,
  Sparkles,
  Trash2,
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
import { BrandLockup } from "./BrandMark";
import {
  Button,
  HairlineDivider,
  SegmentedControl,
  StatusDot,
  type SegmentedOption,
} from "./ui/DesignPrimitives";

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
  displayLang: LangPref;
  onDisplayLangChange: (next: LangPref) => void;
  isMicActive: boolean;
  micLevel: number;
  hasContent: boolean;
  onToggleMic: () => void;
  onClear: () => void;
  onOpenKeys: () => void;
  onOpenHowItWorks: () => void;
}

const DISPLAY_LANG_OPTIONS: readonly SegmentedOption<LangPref>[] = [
  { value: "AUTO", label: "Both", title: "Show English & 中文 definitions together" },
  { value: "EN", label: "EN", title: "Show English definitions only" },
  { value: "ZH", label: "中文", title: "Show Chinese definitions only" },
];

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
  displayLang,
  onDisplayLangChange,
  isMicActive,
  micLevel,
  hasContent,
  onToggleMic,
  onClear,
  onOpenKeys,
  onOpenHowItWorks,
}: HeaderBarProps) {
  const hasOpenAI =
    Boolean(keys.openaiApiKey.trim()) || !keys.openaiBaseUrl.includes("api.openai.com");
  const hasGemini =
    Boolean(keys.geminiApiKey.trim()) || !keys.geminiBaseUrl.includes("googleapis.com");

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
          config.triggerProvider === "openai-discourse" ||
          config.triggerProvider === "openai-responses" ||
          config.triggerProvider === "openai-decisions"
        ? hasOpenAI
          ? "ready"
          : "warn"
        : config.triggerProvider === "gemini" ||
            config.triggerProvider === "gemini-discourse" ||
            config.triggerProvider === "gemini-singlepass"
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
    config.triggerProvider === "openai-discourse" ||
    config.triggerProvider === "gemini-discourse"
      ? `Discourse · ${config.triggerModel}`
      : config.triggerProvider === "openai-decisions"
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
  const isCustomEmpty = metaPrompt.modeId === "custom" && !hasCustomPrompt;
  const activeSensitivity = sensitivityFromThreshold(threshold);

  const depthOptions: SegmentedOption<string>[] = CATCH_SENSITIVITY_PRESETS.map((preset) => ({
    value: preset.id,
    label: preset.id === "deep" ? "Rare" : preset.label,
    title: preset.description,
  }));

  const handleDepthSelect = (presetId: string) => {
    const found = CATCH_SENSITIVITY_PRESETS.find((p) => p.id === presetId);
    if (found) onThresholdChange(found.threshold);
  };

  return (
    <header className="shrink-0 border-b border-[var(--gs-border-subtle)] bg-[var(--gs-surface)]/92 px-3 py-2 backdrop-blur-md sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Left: Brand Lockup + Mic Transport + Listening Mode */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          <BrandLockup />

          <HairlineDivider className="hidden sm:inline-block mx-0.5" />

          <Button
            variant={isMicActive ? "live" : "primary"}
            size="sm"
            onClick={onToggleMic}
            title={isMicActive ? "Stop live microphone" : "Start live bilingual microphone"}
          >
            {isMicActive ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            <span>{isMicActive ? "Stop Mic" : "Start Mic"}</span>
            {isMicActive && (
              <span
                className="inline-block h-1.5 w-1.5 rounded-full bg-white/95 transition-transform"
                style={{ transform: `scale(${0.85 + Math.min(0.85, micLevel * 12)})` }}
              />
            )}
          </Button>

          <Button
            variant="secondary"
            size="sm"
            active={metaPromptOpen}
            data-metaprompt-toggle="true"
            onClick={onToggleMetaPrompt}
            title="Tune extraction & explanation meta-prompt"
          >
            <Sparkles className="h-3.5 w-3.5 opacity-75" />
            <span>{activeMode.shortLabel}</span>
            {isCustomEmpty && (
              <span
                className={`text-[10px] font-medium ${
                  metaPromptOpen ? "text-amber-300" : "text-[var(--gs-warn)]"
                }`}
                title="Custom prompt is empty — using Technical defaults"
              >
                (default)
              </span>
            )}
            {hasCustomPrompt && (
              <span
                className={`inline-block h-1.5 w-1.5 rounded-full ${
                  metaPromptOpen ? "bg-[#E07A58]" : "bg-[var(--gs-accent)]"
                }`}
                title="Custom meta-prompt active"
              />
            )}
            <ChevronDown className="h-3 w-3 opacity-55" />
          </Button>
        </div>

        {/* Center: Unified Depth + Language Segmented Controls */}
        <div className="hidden items-center gap-2.5 md:flex">
          <div className="flex items-center gap-1.5">
            <span className="hidden font-mono-tabular text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--gs-ink-4)] xl:inline">
              Depth
            </span>
            <SegmentedControl
              ariaLabel="Term depth filter"
              options={depthOptions}
              value={activeSensitivity}
              onChange={handleDepthSelect}
              size="xs"
            />
          </div>

          <HairlineDivider />

          <div className="flex items-center gap-1.5">
            <span className="hidden font-mono-tabular text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--gs-ink-4)] xl:inline">
              Notes
            </span>
            <SegmentedControl
              ariaLabel="Gloss display language"
              options={DISPLAY_LANG_OPTIONS}
              value={displayLang}
              onChange={onDisplayLangChange}
              size="xs"
            />
          </div>
        </div>

        {/* Right: How It Works + Pipeline + API Keys + Clear */}
        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={onOpenHowItWorks}
            title="See how GlossStream listens, merges concepts, and manages live attention"
          >
            <BookOpen className="h-3.5 w-3.5 text-[var(--gs-ink-3)]" />
            <span className="hidden sm:inline">How it works</span>
          </Button>

          <Button
            variant="secondary"
            size="sm"
            active={pipelineOpen}
            onClick={onTogglePipeline}
            title="Configure ASR, Discourse Extractor, Glosser, Simulator & Audio Upload"
          >
            <StatusDot state={overallState} />
            <SlidersHorizontal className="h-3 w-3 opacity-70" />
            <span className="hidden font-mono-tabular text-[11px] sm:inline">
              {pipelineSummary}
            </span>
            {pipelineOpen ? (
              <ChevronUp className="h-3 w-3 opacity-55" />
            ) : (
              <ChevronDown className="h-3 w-3 opacity-55" />
            )}
          </Button>

          <Button
            variant="secondary"
            size="sm"
            onClick={onOpenKeys}
            title="Manage OpenAI & Google Gemini API keys"
          >
            <KeyRound className="h-3.5 w-3.5 text-[var(--gs-ink-3)]" />
            <span className="hidden sm:inline">Keys</span>
            <span className="font-mono-tabular text-[10px] text-[var(--gs-ink-3)]">
              {[hasOpenAI ? "OAI" : null, hasGemini ? "GEM" : null].filter(Boolean).join("+") ||
                "none"}
            </span>
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={onClear}
            disabled={!hasContent}
            title="Clear transcript & glosses"
            className="px-2"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">Clear</span>
          </Button>
        </div>
      </div>
    </header>
  );
}
