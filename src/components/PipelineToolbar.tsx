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
  type ModelLoadProgress,
  type PipelineConfig,
  type TriggerProvider,
} from "../types";
import { SIMULATED_TALKS } from "../lib/providers/simulator";

interface PipelineToolbarProps {
  config: PipelineConfig;
  onConfigChange: (next: PipelineConfig) => void;
  threshold: number;
  onThresholdChange: (next: number) => void;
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

export function PipelineToolbar({
  config,
  onConfigChange,
  threshold,
  onThresholdChange,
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
    <section className="shrink-0 border-b border-[#e5e2db] bg-[#fcfbf9] px-3 py-3 sm:px-4 shadow-[0_6px_20px_rgba(0,0,0,0.05)]">
      {/* Row 1: One-Click Presets + Simulator + Audio Upload */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#efede8]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mr-1">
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
                className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                  isActive
                    ? "bg-zinc-900 text-white"
                    : "border border-[#e2dfd8] bg-white text-zinc-700 hover:border-zinc-400 hover:bg-zinc-50"
                }`}
              >
                {preset.name}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {config.triggerProvider === "glosstrigger-v2" && modelProgress.status !== "ready" && (
            <button
              type="button"
              disabled={modelProgress.status === "loading"}
              onClick={onLoadLocalModel}
              className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-zinc-800 disabled:opacity-50"
            >
              <Cpu className="h-3 w-3" />
              <span>
                {modelProgress.status === "loading" ? "Loading ONNX..." : "Load Local ONNX"}
              </span>
            </button>
          )}

          {/* Simulated Live Talk picker + button */}
          <div className="inline-flex items-center rounded-md border border-[#e2dfd8] bg-white p-0.5">
            <select
              aria-label="Simulated Talk"
              value={selectedTalkId}
              onChange={(e) => onSelectTalkId(e.target.value)}
              className="bg-transparent px-1.5 py-0.5 text-[11px] text-zinc-700 focus:outline-none"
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
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition ${
                isSimulating
                  ? "bg-rose-600 text-white hover:bg-rose-700"
                  : "bg-zinc-900 text-white hover:bg-zinc-800"
              }`}
            >
              {isSimulating ? <Square className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
              <span>{isSimulating ? "Stop" : "Simulate"}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-md border border-[#e2dfd8] bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 transition hover:border-zinc-400 hover:bg-zinc-50"
          >
            <Upload className="h-3 w-3" />
            <span>Drop Audio</span>
          </button>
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
            className="rounded-md p-1 text-zinc-400 transition hover:bg-zinc-200/70 hover:text-zinc-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Row 2: Per-Module Provider & Model Toggles */}
      <div className="grid grid-cols-1 gap-2.5 pt-2.5 md:grid-cols-3">
        {/* Stage 1: ASR */}
        <div className="rounded-lg border border-[#e7e5e0] bg-white p-2">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              1 · Speech / Input
            </span>
            <span className="font-mono-tabular text-[10px] text-zinc-400">ASR</span>
          </div>
          <div className="flex gap-1.5">
            <select
              aria-label="ASR Provider"
              value={config.asrProvider}
              onChange={(e) => setAsrProvider(e.target.value as AsrProvider)}
              className="w-[42%] rounded-md border border-[#e2dfd8] bg-[#faf9f6] px-2 py-1 text-xs font-medium text-zinc-800 focus:border-zinc-500 focus:outline-none"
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
              className="w-[58%] rounded-md border border-[#e2dfd8] bg-[#faf9f6] px-2 py-1 text-xs text-zinc-700 focus:border-zinc-500 focus:outline-none"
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
        <div className="rounded-lg border border-[#e7e5e0] bg-white p-2">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              {singlePassActive ? "2 · 1-Pass Extract + Gloss" : "2 · Phrase Trigger & Depth"}
            </span>
            <span className="font-mono-tabular text-[10px] text-emerald-700">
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
              className="w-[46%] rounded-md border border-[#e2dfd8] bg-[#faf9f6] px-2 py-1 text-xs font-medium text-zinc-800 focus:border-zinc-500 focus:outline-none"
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
              className="w-[54%] rounded-md border border-[#e2dfd8] bg-[#faf9f6] px-2 py-1 text-xs text-zinc-700 focus:border-zinc-500 focus:outline-none"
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
          className={`rounded-lg border border-[#e7e5e0] bg-white p-2 transition ${
            singlePassActive ? "opacity-55" : ""
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              3 · Bilingual Glosser
            </span>
            <span className="font-mono-tabular text-[10px] text-zinc-400">
              {singlePassActive ? "Unified in Stage 2" : "SSE Stream"}
            </span>
          </div>
          {singlePassActive ? (
            <div className="flex items-center h-[28px] rounded-md border border-dashed border-[#e2dfd8] bg-[#faf9f6] px-2 text-[11px] text-zinc-500">
              Handled in 1 streaming pass by Stage 2
            </div>
          ) : (
            <div className="flex gap-1.5">
              <select
                aria-label="Glosser Provider"
                value={config.glosserProvider}
                onChange={(e) => setGlosserProvider(e.target.value as GlosserProvider)}
                className="w-[42%] rounded-md border border-[#e2dfd8] bg-[#faf9f6] px-2 py-1 text-xs font-medium text-zinc-800 focus:border-zinc-500 focus:outline-none"
              >
                <option value="openai">OpenAI</option>
                <option value="gemini">Gemini</option>
                <option value="mock">Offline Demo</option>
              </select>
              <select
                aria-label="Glosser Model"
                value={config.glosserModel}
                onChange={(e) => onConfigChange({ ...config, glosserModel: e.target.value })}
                className="w-[58%] rounded-md border border-[#e2dfd8] bg-[#faf9f6] px-2 py-1 text-xs text-zinc-700 focus:border-zinc-500 focus:outline-none"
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

      {/* Mobile-only Term Filter control */}
      <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-[#efede8] pt-2 md:hidden">
        <span className="text-[11px] font-medium text-zinc-700">
          Show Terms ({refilterMs.toFixed(1)} ms)
        </span>
        <div className="inline-flex rounded-lg border border-[#e2dfd8] bg-[#faf9f6] p-0.5 text-[11px]">
          {CATCH_SENSITIVITY_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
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
    </section>
  );
}
