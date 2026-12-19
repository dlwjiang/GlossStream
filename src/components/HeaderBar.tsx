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
    <header className="relative z-40 shrink-0 border-b border-[var(--gs-border-subtle)] bg-[var(--gs-surface)] px-4 sm:px-6">
      <div className="grid h-[var(--gs-header-height)] grid-cols-[1fr_auto] items-center gap-3 md:grid-cols-[1fr_auto_1fr]">
        {/* Left: Brand Identity + Restrained Listening Mode */}
        <div className="flex min-w-0 items-center gap-3">
          <BrandLockup />

          <HairlineDivider className="hidden sm:inline-block" />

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
            className="hidden sm:inline-flex px-2.5 text-[var(--gs-ink-1)]"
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

        {/* Center: Reading Preferences (Depth + Notes Language) */}
        <div className="hidden items-center gap-2.5 md:flex">
          <SegmentedControl
            ariaLabel="Term depth filter"
            options={depthOptions}
            value={activeSensitivity}
            onChange={handleDepthSelect}
            size="sm"
          />
          <SegmentedControl
            ariaLabel="Gloss display language"
            options={DISPLAY_LANG_OPTIONS}
            value={displayLang}
            onChange={onDisplayLangChange}
            size="sm"
          />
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
            title="See how GlossStream works"
            className="px-2.5"
          >
            <CircleHelp className="h-4 w-4 text-[var(--gs-ink-muted)]" />
            <span className="hidden lg:inline">How it works</span>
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
              className="px-2.5"
            >
              <SlidersHorizontal className="h-4 w-4 text-[var(--gs-ink-2)]" />
              <StatusDot state={overallState} label={statusLabel} />
            </Button>

            {settingsOpen && (
              <div
                id="gs-settings-menu"
                className="absolute right-0 top-full z-50 mt-2 w-72 rounded-[var(--gs-radius-card)] border border-[var(--gs-border)] bg-[var(--gs-surface)] p-2 shadow-[var(--gs-shadow-md)]"
              >
                {/* Mobile-only Listening Mode + Reading Preferences (single visible instance on <md) */}
                <div className="space-y-2.5 border-b border-[var(--gs-border-subtle)] px-2 pb-3 pt-1.5 md:hidden">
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
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-[var(--gs-ink-muted)]">
                      Depth
                    </span>
                    <SegmentedControl
                      size="xs"
                      ariaLabel="Term depth filter"
                      options={depthOptions}
                      value={activeSensitivity}
                      onChange={handleDepthSelect}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-[var(--gs-ink-muted)]">
                      Notes
                    </span>
                    <SegmentedControl
                      size="xs"
                      ariaLabel="Gloss display language"
                      options={DISPLAY_LANG_OPTIONS}
                      value={displayLang}
                      onChange={onDisplayLangChange}
                    />
                  </div>
                </div>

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
            title={isMicActive ? "Stop live microphone" : "Start live bilingual microphone"}
            className="h-[36px] px-3.5"
          >
            {isMicActive ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            <span>{isMicActive ? "Stop Mic" : "Start Mic"}</span>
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
