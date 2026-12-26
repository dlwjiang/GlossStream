import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  CircleHelp,
  KeyRound,
  Mic,
  MicOff,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import {
  getMetaPromptPreset,
  isSinglePassTrigger,
  type AudienceLevel,
  type CueFrequency,
  type ApiKeys,
  type LangPref,
  type ListeningView,
  type MetaPromptConfig,
  type ModelLoadProgress,
  type PipelineConfig,
} from "../types";
import { BrandLockup, BrandMark } from "./BrandMark";
import { inputDestinations } from "../lib/listener";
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
  frequency: CueFrequency;
  view: ListeningView;
  onViewChange: (view: ListeningView) => void;
  onFrequencyChange: (next: CueFrequency) => void;
  level: AudienceLevel;
  onLevelChange: (next: AudienceLevel) => void;
  onShowRoom: () => void;
  displayLang: LangPref;
  onDisplayLangChange: (next: LangPref) => void;
  isMicActive: boolean;
  micLevel: number;
  micBlocked: boolean;
  hasContent: boolean;
  onToggleMic: () => void;
  onClear: () => void;
  onOpenKeys: () => void;
  onOpenHowItWorks: () => void;
}

const CUE_OPTIONS: readonly SegmentedOption<CueFrequency>[] = [
  { value: "off", label: "Off", title: "No automatic cues. Notes are still generated." },
  { value: "essential", label: "Essential", title: "Prioritize key connections, at most once every 20 seconds" },
  { value: "balanced", label: "Balanced", title: "At most once every 12 seconds" },
  { value: "frequent", label: "More", title: "Up to once every 5 seconds when useful" },
];

const VIEW_OPTIONS: readonly SegmentedOption<ListeningView>[] = [
  { value: "cards", label: "Cards", title: "Keep translations beside the transcript" },
  { value: "focus", label: "Focus", title: "Follow the transcript with one brief cue at a time" },
];

const LEVEL_OPTIONS: readonly SegmentedOption<AudienceLevel>[] = [
  { value: "L1", label: "Plain" },
  { value: "L2", label: "Practical" },
  { value: "L3", label: "Expert" },
];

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
  frequency,
  view,
  onViewChange,
  onFrequencyChange,
  level,
  onLevelChange,
  onShowRoom,
  displayLang,
  onDisplayLangChange,
  isMicActive,
  micLevel,
  micBlocked,
  hasContent,
  onToggleMic,
  onClear,
  onOpenKeys,
  onOpenHowItWorks,
}: HeaderBarProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsWrapRef = useRef<HTMLDivElement | null>(null);
  const settingsBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSettingsOpen(false);
        settingsBtnRef.current?.focus();
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (settingsWrapRef.current && !settingsWrapRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [settingsOpen]);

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

  const statusLabel =
    overallState === "warn"
      ? "API key needed"
      : overallState === "loading"
        ? "Loading model"
        : overallState === "ready"
          ? "Ready"
          : "Idle";

  const pipelineSummary =
    config.triggerProvider === "openai-discourse" ||
    config.triggerProvider === "gemini-discourse"
      ? `Discourse · ${config.triggerModel}`
      : config.triggerProvider === "openai-decisions"
        ? `Decisions · ${config.glosserProvider === "openai" ? config.glosserModel : config.glosserProvider}`
        : config.triggerProvider === "openai-responses"
          ? "Responses 1-Pass"
          : config.triggerProvider === "gemini-singlepass"
            ? "Gemini 1-Pass"
            : config.triggerProvider === "glosstrigger-v2"
              ? `ONNX · ${config.glosserProvider}`
              : `${config.triggerProvider} · ${config.glosserProvider}`;

  const configuredProviders = [
    hasOpenAI ? "OpenAI" : null,
    hasGemini ? "Gemini" : null,
  ]
    .filter(Boolean)
    .join(" + ");

  const activeMode = getMetaPromptPreset(metaPrompt.modeId);
  const hasCustomPrompt = metaPrompt.customPrompt.trim().length > 0;
  const isCustomEmpty = metaPrompt.modeId === "custom" && !hasCustomPrompt;
  const viewControl = (
    <SegmentedControl ariaLabel="Listening view" options={VIEW_OPTIONS}
      value={view} onChange={onViewChange} size="sm" />
  );
  const frequencyControl = (
    <SegmentedControl
      ariaLabel="Automatic cue frequency"
      options={CUE_OPTIONS}
      value={frequency}
      onChange={onFrequencyChange}
      size="sm"
    />
  );
  const languageControl = (
    <SegmentedControl
      ariaLabel="Explanation language"
      options={DISPLAY_LANG_OPTIONS}
      value={displayLang}
      onChange={onDisplayLangChange}
      size="sm"
    />
  );

  return (
    <header className="relative z-40 shrink-0 border-b border-[var(--gs-border-subtle)] bg-[var(--gs-surface)] px-4 sm:px-6">
      <div className="grid h-[var(--gs-header-height)] grid-cols-[1fr_auto] items-center gap-3 lg:grid-cols-[1fr_auto_1fr]">
        {/* Left: Brand Identity + Restrained Listening Mode */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="hidden min-[370px]:block"><BrandLockup /></div>
          <div className="min-[370px]:hidden" aria-label="GlossStream"><BrandMark size={26} /></div>

          <div className="hidden items-center gap-2 sm:flex">
          <HairlineDivider />

          <Button
            variant="ghost"
            size="sm"
            active={metaPromptOpen}
            data-metaprompt-toggle="true"
            onClick={() => {
              setSettingsOpen(false);
              onToggleMetaPrompt();
            }}
            aria-expanded={metaPromptOpen}
            title="Tune listening mode & explanation prompt"
            className="px-2.5 text-[var(--gs-ink-1)]"
          >
            <span>{activeMode.shortLabel}</span>
            {isCustomEmpty && (
              <span
                className="text-[11px] font-normal text-[var(--gs-warn)]"
                title="Custom prompt is empty — using Technical defaults"
              >
                (default)
              </span>
            )}
            {hasCustomPrompt && (
              <span
                aria-hidden="true"
                className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--gs-accent)]"
                title="Custom meta-prompt active"
              />
            )}
            <ChevronDown className="h-3.5 w-3.5 text-[var(--gs-ink-3)]" />
          </Button>
          </div>
        </div>

        <div className="hidden items-center gap-2.5 lg:flex">
          {viewControl}
          <HairlineDivider />
          {languageControl}
        </div>

        {/* Right: How It Works + Unified Settings Menu + Single Primary Mic CTA */}
        <div className="flex items-center justify-end gap-1.5 sm:gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSettingsOpen(false);
              onOpenHowItWorks();
            }}
            aria-label="How it works"
            title="See how GlossStream works"
            className="max-[440px]:!px-1 px-2.5"
          >
            <CircleHelp className="h-4 w-4 text-[var(--gs-ink-muted)]" />
            <span className="hidden xl:inline">How it works</span>
          </Button>

          {/* Unified Settings & Session Popover */}
          <div ref={settingsWrapRef} className="relative">
            <Button
              ref={settingsBtnRef}
              variant="ghost"
              size="sm"
              active={settingsOpen || pipelineOpen}
              onClick={() => setSettingsOpen((v) => !v)}
              aria-expanded={settingsOpen}
              aria-controls="gs-settings-menu"
              aria-label={`Settings (${statusLabel})`}
              title={`Settings · ${pipelineSummary} (${statusLabel})`}
              className="max-[440px]:!px-1 px-2.5"
            >
              <SlidersHorizontal className="h-4 w-4 text-[var(--gs-ink-2)]" />
              <StatusDot state={overallState} label={statusLabel} />
            </Button>

            {settingsOpen && (
              <div
                id="gs-settings-menu"
                className="fixed right-3 top-[var(--gs-header-height)] z-50 mt-1.5 max-h-[calc(100dvh-82px)] overflow-y-auto w-[min(340px,calc(100vw-24px))] sm:right-6 rounded-[var(--gs-radius-card)] border border-[var(--gs-border)] bg-[var(--gs-surface)] p-2 shadow-[var(--gs-shadow-md)]"
              >
                <div className="space-y-2.5 border-b border-[var(--gs-border-subtle)] px-2 pb-3 pt-1.5">
                  <div className="flex items-center justify-between gap-2 sm:hidden">
                    <span className="text-[12px] font-medium text-[var(--gs-ink-muted)]">Mode</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsOpen(false);
                        onToggleMetaPrompt();
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--gs-radius-sm)] border border-[var(--gs-border)] bg-[var(--gs-surface-subtle)] px-2.5 py-1 text-[12px] font-medium text-[var(--gs-ink-1)]"
                    >
                      <span>{activeMode.shortLabel}</span>
                      <ChevronDown className="h-3 w-3 text-[var(--gs-ink-3)]" />
                    </button>
                  </div>
                  <div className="space-y-1 lg:hidden">
                    <p className="text-[12px] font-medium">Listening view</p>
                    {viewControl}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 lg:hidden">
                    <span className="text-[12px] font-medium">Explanations</span>
                    {languageControl}
                  </div>
                  <div className="space-y-1">
                    <p className="text-[12px] font-medium">Cues in Focus and Room display</p>
                    {frequencyControl}
                  </div>
                  <div className="space-y-1">
                    <p className="text-[12px] font-medium">Explanation style</p>
                    <SegmentedControl
                      size="sm"
                      ariaLabel="Explanation style"
                      options={LEVEL_OPTIONS}
                      value={level}
                      onChange={onLevelChange}
                    />
                    <p className="text-[12px] leading-relaxed text-[var(--gs-ink-muted)]">
                      Applies to new AI notes. Live cues stay brief.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { setSettingsOpen(false); onShowRoom(); }}
                  className="my-1 w-full cursor-pointer rounded-lg px-2 py-2 text-left text-[13px] hover:bg-[var(--gs-surface-subtle)]"
                >
                  <span className="block font-medium">Room display</span>
                  <span className="text-[12px] text-[var(--gs-ink-muted)]">Large captions and cues. Hides personal controls.</span>
                </button>

                {/* Configuration Actions */}
                <div className="space-y-0.5 py-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      onTogglePipeline();
                    }}
                    className="flex w-full cursor-pointer items-start justify-between gap-3 rounded-[var(--gs-radius-control)] px-2.5 py-2 text-left transition hover:bg-[var(--gs-surface-subtle)]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--gs-ink-1)]">
                        <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--gs-ink-muted)]" />
                        <span>{pipelineOpen ? "Hide pipeline drawer" : "Pipeline & models"}</span>
                      </div>
                      <p className="mt-0.5 truncate pl-5.5 font-mono-tabular text-[11px] text-[var(--gs-ink-muted)]">
                        {pipelineSummary}
                      </p>
                    </div>
                    <StatusDot state={overallState} className="mt-1.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      onOpenKeys();
                    }}
                    className="flex w-full cursor-pointer items-start justify-between gap-3 rounded-[var(--gs-radius-control)] px-2.5 py-2 text-left transition hover:bg-[var(--gs-surface-subtle)]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--gs-ink-1)]">
                        <KeyRound className="h-3.5 w-3.5 text-[var(--gs-ink-muted)]" />
                        <span>API keys</span>
                      </div>
                      <p className="mt-0.5 truncate pl-5.5 text-[12px] text-[var(--gs-ink-muted)]">
                        {configuredProviders || "No providers configured"}
                      </p>
                    </div>
                    <StatusDot
                      state={hasOpenAI || hasGemini ? "ready" : "warn"}
                      className="mt-1.5"
                    />
                  </button>
                </div>

                {/* Session Action (cleanly separated from configuration) */}
                <div className="mt-1 border-t border-[var(--gs-border-subtle)] pt-1">
                  <button
                    type="button"
                    disabled={!hasContent}
                    onClick={() => {
                      setSettingsOpen(false);
                      onClear();
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--gs-radius-control)] px-2.5 py-2 text-left text-[13px] font-medium text-[var(--gs-ink-2)] transition hover:bg-[var(--gs-live-soft)] hover:text-[var(--gs-live)] disabled:pointer-events-none disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear session</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <Button
            variant={isMicActive ? "live" : "primary"}
            size="md"
            onClick={onToggleMic}
            disabled={!isMicActive && micBlocked}
            title={isMicActive ? "Stop live microphone" : micBlocked
              ? "Stop the current input before using the microphone" : "Start microphone with " + inputDestinations(config).audio}
            className="h-[36px] px-2.5 sm:px-3.5"
          >
            {isMicActive ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            <span>{isMicActive ? "Stop" : "Start"}<span className="hidden min-[480px]:inline"> Mic</span></span>
            {isMicActive && (
              <span
                aria-hidden="true"
                className="inline-block h-1.5 w-1.5 rounded-full bg-white/95 transition-transform"
                style={{ transform: `scale(${0.85 + Math.min(0.85, micLevel * 12)})` }}
              />
            )}
          </Button>
        </div>
      </div>
    </header>
  );
}
