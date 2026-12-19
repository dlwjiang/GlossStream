import { useRef } from "react";
import { Cpu, Play, Square, Upload, X } from "lucide-react";
import {
  ASR_MODELS,
  CATCH_SENSITIVITY_PRESETS,
  COMBO_PRESETS,
  GLOSSER_MODELS,
  isSinglePassTrigger,
  sensitivityFromThreshold,
  TRIGGER_MODELS,
  type AsrProvider,
  type GlosserProvider,
  type LangPref,
  type ModelLoadProgress,
  type PipelineConfig,
  type TriggerProvider,
} from "../types";
import { SIMULATED_TALKS } from "../lib/providers/simulator";
import { Button, SegmentedControl, type SegmentedOption } from "./ui/DesignPrimitives";

interface PipelineToolbarProps {
  config: PipelineConfig;
  onConfigChange: (next: PipelineConfig) => void;
  threshold: number;
  onThresholdChange: (next: number) => void;
  displayLang: LangPref;
  onDisplayLangChange: (next: LangPref) => void;
  selectedTalkId: string;
  onSelectTalkId: (id: string) => void;
  isSimulating: boolean;
  onToggleSimulate: () => void;
  onAudioFile: (file: File) => void;
  modelProgress: ModelLoadProgress;
  onLoadLocalModel: () => void;
  refilterMs: number;
  onClose: () => void;
}

const MOBILE_LANG_OPTIONS: readonly SegmentedOption<LangPref>[] = [
  { value: "AUTO", label: "Both" },
  { value: "EN", label: "EN" },
  { value: "ZH", label: "中文" },
];

const SELECT_CLASS =
  "rounded-[var(--gs-radius-sm)] border border-[var(--gs-border)] bg-[var(--gs-surface-subtle)] px-2 py-1 text-[12px] text-[var(--gs-ink-1)] focus:border-[var(--gs-border-strong)] focus:bg-[var(--gs-surface)] focus:outline-none";

export function PipelineToolbar({
  config,
  onConfigChange,
  threshold,
  onThresholdChange,
  displayLang,
  onDisplayLangChange,
  selectedTalkId,
  onSelectTalkId,
  isSimulating,
  onToggleSimulate,
  onAudioFile,
  modelProgress,
  onLoadLocalModel,
  refilterMs,
  onClose,
}: PipelineToolbarProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const activeSensitivity = sensitivityFromThreshold(threshold);

  const depthOptions: SegmentedOption<string>[] = CATCH_SENSITIVITY_PRESETS.map((p) => ({
    value: p.id,
    label: p.label,
    title: p.description,
  }));

  const activePresetId =
    COMBO_PRESETS.find(
      (p) =>
        p.config.asrProvider === config.asrProvider &&
        p.config.asrModel === config.asrModel &&
        p.config.triggerProvider === config.triggerProvider &&
        p.config.triggerModel === config.triggerModel &&
        p.config.glosserProvider === config.glosserProvider &&
        p.config.glosserModel === config.glosserModel,
    )?.id ?? null;

  const setAsrProvider = (asrProvider: AsrProvider) => {
    onConfigChange({
      ...config,
      asrProvider,
      asrModel: ASR_MODELS[asrProvider][0].value,
    });
  };

  const setTriggerProvider = (triggerProvider: TriggerProvider) => {
    const nextTriggerModel = TRIGGER_MODELS[triggerProvider][0].value;
    if (triggerProvider === "openai-responses") {
      onConfigChange({
        ...config,
        triggerProvider,
        triggerModel: nextTriggerModel,
        glosserProvider: "openai",
        glosserModel: nextTriggerModel,
      });
      return;
    }
    if (triggerProvider === "gemini-singlepass") {
      onConfigChange({
        ...config,
        triggerProvider,
        triggerModel: nextTriggerModel,
        glosserProvider: "gemini",
        glosserModel: nextTriggerModel,
      });
      return;
    }
    onConfigChange({
      ...config,
      triggerProvider,
      triggerModel: nextTriggerModel,
    });
  };

  const setTriggerModel = (triggerModel: string) => {
    if (isSinglePassTrigger(config.triggerProvider)) {
      const glosserProvider: GlosserProvider =
        config.triggerProvider === "openai-responses" ? "openai" : "gemini";
      const validGlosserModel = GLOSSER_MODELS[glosserProvider].some(
        (m) => m.value === triggerModel,
      )
        ? triggerModel
        : GLOSSER_MODELS[glosserProvider][0].value;
      onConfigChange({
        ...config,
        triggerModel,
        glosserProvider,
        glosserModel: validGlosserModel,
      });
      return;
    }
    onConfigChange({ ...config, triggerModel });
  };

  const singlePassActive = isSinglePassTrigger(config.triggerProvider);

  const setGlosserProvider = (glosserProvider: GlosserProvider) => {
    onConfigChange({
      ...config,
      glosserProvider,
      glosserModel: GLOSSER_MODELS[glosserProvider][0].value,
    });
  };

  return (
    <section className="shrink-0 border-b border-[var(--gs-border)] bg-[var(--gs-surface-subtle)] px-3 py-3 shadow-[var(--gs-shadow-sm)] sm:px-5">
      {/* Row 1: One-Click Presets + Simulator + Audio Upload */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gs-border-subtle)] pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 font-mono-tabular text-[10px] font-semibold uppercase tracking-[0.09em] text-[var(--gs-ink-3)]">
            Presets
          </span>
          {COMBO_PRESETS.map((preset) => {
            const isActive = preset.id === activePresetId;
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.tagline}
                onClick={() => onConfigChange({ ...preset.config })}
                className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                  isActive
                    ? "bg-[var(--gs-ink-1)] text-white shadow-[var(--gs-shadow-xs)]"
                    : "border border-[var(--gs-border)] bg-[var(--gs-surface)] text-[var(--gs-ink-2)] hover:border-[var(--gs-border-strong)] hover:text-[var(--gs-ink-1)]"
                }`}
              >
                {preset.name}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {config.triggerProvider === "glosstrigger-v2" && modelProgress.status !== "ready" && (
            <Button
              variant="primary"
              size="xs"
              disabled={modelProgress.status === "loading"}
              onClick={onLoadLocalModel}
            >
              <Cpu className="h-3 w-3" />
              <span>
                {modelProgress.status === "loading" ? "Loading ONNX..." : "Load Local ONNX"}
              </span>
            </Button>
          )}

          {/* Simulated Live Talk picker + button */}
          <div className="inline-flex h-7 items-center rounded-[var(--gs-radius-sm)] border border-[var(--gs-border)] bg-[var(--gs-surface)] p-0.5">
            <select
              aria-label="Simulated Talk"
              value={selectedTalkId}
              onChange={(e) => onSelectTalkId(e.target.value)}
              className="bg-transparent px-1.5 text-[11px] text-[var(--gs-ink-2)] focus:outline-none"
            >
              {SIMULATED_TALKS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onToggleSimulate}
              className={`inline-flex h-full cursor-pointer items-center gap-1 rounded-[4px] px-2 text-[11px] font-medium transition ${
                isSimulating
                  ? "bg-[var(--gs-live)] text-white hover:bg-[var(--gs-live-hover)]"
                  : "bg-[var(--gs-ink-1)] text-white hover:bg-[#2c2a27]"
              }`}
            >
              {isSimulating ? <Square className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
              <span>{isSimulating ? "Stop" : "Simulate"}</span>
            </button>
          </div>

          <Button variant="secondary" size="xs" onClick={() => fileRef.current?.click()}>
            <Upload className="h-3 w-3" />
            <span>Drop Audio</span>
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="audio/*,video/mp4"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onAudioFile(f);
              e.target.value = "";
            }}
          />

          <button
            type="button"
            onClick={onClose}
            aria-label="Collapse Pipeline panel"
            className="cursor-pointer rounded-[var(--gs-radius-sm)] p-1 text-[var(--gs-ink-3)] transition hover:bg-[var(--gs-surface-muted)] hover:text-[var(--gs-ink-1)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Row 2: Per-Module Provider & Model Toggles */}
      <div className="grid grid-cols-1 gap-2.5 pt-2.5 md:grid-cols-3">
        {/* Stage 1: ASR */}
        <div className="rounded-[var(--gs-radius-md)] border border-[var(--gs-border)] bg-[var(--gs-surface)] p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-mono-tabular text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--gs-ink-3)]">
              1 · Speech / Input
            </span>
            <span className="font-mono-tabular text-[10px] text-[var(--gs-ink-4)]">ASR</span>
          </div>
          <div className="flex gap-1.5">
            <select
              aria-label="ASR Provider"
              value={config.asrProvider}
              onChange={(e) => setAsrProvider(e.target.value as AsrProvider)}
              className={`w-[42%] font-medium ${SELECT_CLASS}`}
            >
              <option value="simulator">Simulator</option>
              <option value="webspeech">Web Speech</option>
              <option value="openai">OpenAI</option>
              <option value="gemini">Gemini</option>
            </select>
            <select
              aria-label="ASR Model"
              value={config.asrModel}
              onChange={(e) => onConfigChange({ ...config, asrModel: e.target.value })}
              className={`w-[58%] ${SELECT_CLASS}`}
            >
              {ASR_MODELS[config.asrProvider].map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Stage 2: Trigger (or Unified 1-Pass) */}
        <div className="rounded-[var(--gs-radius-md)] border border-[var(--gs-border)] bg-[var(--gs-surface)] p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-mono-tabular text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--gs-ink-3)]">
              {singlePassActive ? "2 · 1-Pass Extract + Gloss" : "2 · Phrase Trigger & Depth"}
            </span>
            <span className="font-mono-tabular text-[10px] font-medium text-[var(--gs-ok)]">
              {config.triggerProvider === "openai-discourse" ||
              config.triggerProvider === "gemini-discourse"
                ? "Overlapping Window"
                : config.triggerProvider === "openai-decisions"
                  ? "Legacy Decisions"
                  : config.triggerProvider === "openai-responses"
                    ? "Stateful Responses"
                    : config.triggerProvider === "gemini-singlepass"
                      ? "1-Pass SSE"
                      : config.triggerProvider === "glosstrigger-v2"
                        ? "$0 Local ONNX"
                        : "Cloud A/B"}
            </span>
          </div>
          <div className="flex gap-1.5">
            <select
              aria-label="Trigger Provider"
              value={config.triggerProvider}
              onChange={(e) => setTriggerProvider(e.target.value as TriggerProvider)}
              className={`w-[46%] font-medium ${SELECT_CLASS}`}
            >
              <option value="openai-discourse">OpenAI Discourse (Recommended)</option>
              <option value="gemini-discourse">Gemini Discourse</option>
              <option value="openai-responses">OpenAI Responses (1-Pass)</option>
              <option value="gemini-singlepass">Gemini (1-Pass)</option>
              <option value="glosstrigger-v2">GlossTrigger-v2 (Offline)</option>
              <option value="openai-decisions">OpenAI Decisions (Legacy)</option>
              <option value="openai">OpenAI (Chat Trigger)</option>
              <option value="gemini">Gemini (Chat Trigger)</option>
              <option value="mock">Offline Demo</option>
            </select>
            <select
              aria-label="Trigger Model"
              value={config.triggerModel}
              onChange={(e) => setTriggerModel(e.target.value)}
              className={`w-[54%] ${SELECT_CLASS}`}
            >
              {TRIGGER_MODELS[config.triggerProvider].map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Stage 3: Glosser */}
        <div
          className={`rounded-[var(--gs-radius-md)] border border-[var(--gs-border)] bg-[var(--gs-surface)] p-2.5 transition ${
            singlePassActive ? "opacity-60" : ""
          }`}
        >
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-mono-tabular text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--gs-ink-3)]">
              3 · Bilingual Glosser
            </span>
            <span className="font-mono-tabular text-[10px] text-[var(--gs-ink-4)]">
              {singlePassActive ? "Unified in Stage 2" : "SSE Stream"}
            </span>
          </div>
          {singlePassActive ? (
            <div className="flex h-[28px] items-center rounded-[var(--gs-radius-sm)] border border-dashed border-[var(--gs-border)] bg-[var(--gs-surface-subtle)] px-2 text-[11px] text-[var(--gs-ink-3)]">
              Handled in 1 streaming pass by Stage 2
            </div>
          ) : (
            <div className="flex gap-1.5">
              <select
                aria-label="Glosser Provider"
                value={config.glosserProvider}
                onChange={(e) => setGlosserProvider(e.target.value as GlosserProvider)}
                className={`w-[42%] font-medium ${SELECT_CLASS}`}
              >
                <option value="openai">OpenAI</option>
                <option value="gemini">Gemini</option>
                <option value="mock">Offline Demo</option>
              </select>
              <select
                aria-label="Glosser Model"
                value={config.glosserModel}
                onChange={(e) => onConfigChange({ ...config, glosserModel: e.target.value })}
                className={`w-[58%] ${SELECT_CLASS}`}
              >
                {GLOSSER_MODELS[config.glosserProvider].map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Mobile-only Depth + Notes Language controls */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--gs-border-subtle)] pt-2.5 md:hidden">
        <div className="flex items-center gap-2">
          <span className="font-mono-tabular text-[10.5px] font-medium text-[var(--gs-ink-3)]">
            Depth ({refilterMs.toFixed(1)} ms)
          </span>
          <SegmentedControl
            size="xs"
            ariaLabel="Filter term difficulty"
            options={depthOptions}
            value={activeSensitivity}
            onChange={(id) => {
              const preset = CATCH_SENSITIVITY_PRESETS.find((p) => p.id === id);
              if (preset) onThresholdChange(preset.threshold);
            }}
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono-tabular text-[10.5px] font-medium text-[var(--gs-ink-3)]">
            Notes
          </span>
          <SegmentedControl
            size="xs"
            ariaLabel="Annotation language"
            options={MOBILE_LANG_OPTIONS}
            value={displayLang}
            onChange={onDisplayLangChange}
          />
        </div>
      </div>
    </section>
  );
}
