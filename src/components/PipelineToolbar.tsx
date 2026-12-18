import { useRef } from "react";
import { Cpu, Mic, MicOff, Play, Square, Trash2, Upload } from "lucide-react";
import {
  ASR_MODELS,
  COMBO_PRESETS,
  GLOSSER_MODELS,
  isSinglePassTrigger,
  levelFromThreshold,
  TRIGGER_MODELS,
  type AsrProvider,
  type GlosserProvider,
  type LangPref,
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
  lang: LangPref;
  onLangChange: (next: LangPref) => void;
  selectedTalkId: string;
  onSelectTalkId: (id: string) => void;
  isSimulating: boolean;
  onToggleSimulate: () => void;
  isMicActive: boolean;
  micLevel: number;
  onToggleMic: () => void;
  onAudioFile: (file: File) => void;
  onClear: () => void;
  modelProgress: ModelLoadProgress;
  onLoadLocalModel: () => void;
  refilterMs: number;
}

export function PipelineToolbar({
  config,
  onConfigChange,
  threshold,
  onThresholdChange,
  lang,
  onLangChange,
  selectedTalkId,
  onSelectTalkId,
  isSimulating,
  onToggleSimulate,
  isMicActive,
  micLevel,
  onToggleMic,
  onAudioFile,
  onClear,
  modelProgress,
  onLoadLocalModel,
  refilterMs,
}: PipelineToolbarProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const level = levelFromThreshold(threshold);
  const levelLabel = level === "L1" ? "L1 General" : level === "L2" ? "L2 Builder" : "L3 Specialist";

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
    <section className="rounded-xl border border-[#e7e5e0] bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      {/* Row 1: One-Click Combo Presets */}
      <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-[#f0eee9]">
        <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400 mr-1">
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
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                isActive
                  ? "bg-zinc-900 text-white"
                  : "border border-[#e7e5e0] bg-[#faf9f6] text-zinc-700 hover:border-zinc-300 hover:bg-zinc-100"
              }`}
            >
              {preset.name}
            </button>
          );
        })}
      </div>

      {/* Row 2: Per-Module Provider & Model Toggles */}
      <div className="grid grid-cols-1 gap-3 py-3 border-b border-[#f0eee9] md:grid-cols-3">
        {/* Stage 1: ASR */}
        <div className="rounded-lg border border-[#efede8] bg-[#fcfbf9] p-2.5">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              1 · Speech / Input
            </span>
            <span className="font-mono-tabular text-[10px] text-zinc-400">ASR</span>
          </div>
          <div className="flex gap-1.5">
            <select
              aria-label="ASR Provider"
              value={config.asrProvider}
              onChange={(e) => setAsrProvider(e.target.value as AsrProvider)}
              className="w-[42%] rounded-md border border-[#e2dfd8] bg-white px-2 py-1.5 text-xs font-medium text-zinc-800 focus:border-zinc-500 focus:outline-none"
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
              className="w-[58%] rounded-md border border-[#e2dfd8] bg-white px-2 py-1.5 text-xs text-zinc-700 focus:border-zinc-500 focus:outline-none"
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
        <div className="rounded-lg border border-[#efede8] bg-[#fcfbf9] p-2.5">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              {singlePassActive ? "2 · 1-Pass Extract + Gloss" : "2 · Phrase Trigger & Depth"}
            </span>
            <span className="font-mono-tabular text-[10px] text-emerald-700">
              {config.triggerProvider === "openai-decisions"
                ? "Type 1 · 0 Out Tok"
                : config.triggerProvider === "openai-responses"
                  ? "Stateful Responses API"
                  : config.triggerProvider === "gemini-singlepass"
                    ? "1-Pass SSE Stream"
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
              className="w-[45%] rounded-md border border-[#e2dfd8] bg-white px-2 py-1.5 text-xs font-medium text-zinc-800 focus:border-zinc-500 focus:outline-none"
            >
              <option value="openai-decisions">OpenAI Decisions (Type 1)</option>
              <option value="openai-responses">OpenAI Responses (1-Pass)</option>
              <option value="gemini-singlepass">Gemini (1-Pass)</option>
              <option value="glosstrigger-v2">GlossTrigger-v2</option>
              <option value="openai">OpenAI (Chat Trigger)</option>
              <option value="gemini">Gemini (Chat Trigger)</option>
              <option value="mock">Offline Demo</option>
            </select>
            <select
              aria-label="Trigger Model"
              value={config.triggerModel}
              onChange={(e) => setTriggerModel(e.target.value)}
              className="w-[55%] rounded-md border border-[#e2dfd8] bg-white px-2 py-1.5 text-xs text-zinc-700 focus:border-zinc-500 focus:outline-none"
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
          className={`rounded-lg border border-[#efede8] bg-[#fcfbf9] p-2.5 transition ${
            singlePassActive ? "opacity-55" : ""
          }`}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              3 · 1-Sentence Glosser
            </span>
            <span className="font-mono-tabular text-[10px] text-zinc-400">
              {singlePassActive ? "Unified in Stage 2" : "SSE Stream"}
            </span>
          </div>
          {singlePassActive ? (
            <div className="flex items-center h-[30px] rounded-md border border-dashed border-[#e2dfd8] bg-white/70 px-2.5 text-[11px] text-zinc-500">
              Handled in 1 streaming pass by Stage 2
            </div>
          ) : (
            <div className="flex gap-1.5">
              <select
                aria-label="Glosser Provider"
                value={config.glosserProvider}
                onChange={(e) => setGlosserProvider(e.target.value as GlosserProvider)}
                className="w-[42%] rounded-md border border-[#e2dfd8] bg-white px-2 py-1.5 text-xs font-medium text-zinc-800 focus:border-zinc-500 focus:outline-none"
              >
                <option value="gemini">Gemini</option>
                <option value="openai">OpenAI</option>
                <option value="mock">Offline Demo</option>
              </select>
              <select
                aria-label="Glosser Model"
                value={config.glosserModel}
                onChange={(e) => onConfigChange({ ...config, glosserModel: e.target.value })}
                className="w-[58%] rounded-md border border-[#e2dfd8] bg-white px-2 py-1.5 text-xs text-zinc-700 focus:border-zinc-500 focus:outline-none"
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

      {/* Row 3: Live Controls + <1ms Audience Depth Slider + Language Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          {config.triggerProvider === "glosstrigger-v2" && modelProgress.status !== "ready" && (
            <button
              type="button"
              disabled={modelProgress.status === "loading"}
              onClick={onLoadLocalModel}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-50"
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>
                {modelProgress.status === "loading" ? "Loading GlossTrigger-v2..." : "Load Local ONNX"}
              </span>
            </button>
          )}

          {/* Simulated Live Talk picker + button */}
          <div className="inline-flex items-center rounded-lg border border-[#e2dfd8] bg-[#faf9f6] p-0.5">
            <select
              aria-label="Simulated Talk"
              value={selectedTalkId}
              onChange={(e) => onSelectTalkId(e.target.value)}
              className="bg-transparent px-2 py-1 text-xs text-zinc-700 focus:outline-none"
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
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                isSimulating
                  ? "bg-rose-600 text-white hover:bg-rose-700"
                  : "bg-zinc-900 text-white hover:bg-zinc-800"
              }`}
            >
              {isSimulating ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              <span>{isSimulating ? "Stop" : "Simulate Talk"}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleMic}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              isMicActive
                ? "border-rose-300 bg-rose-50 text-rose-700"
                : "border-[#e2dfd8] bg-white text-zinc-800 hover:bg-zinc-50"
            }`}
          >
            {isMicActive ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            <span>{isMicActive ? "Stop Mic" : "Start Mic"}</span>
            {isMicActive && (
              <span
                className="inline-block h-2 w-2 rounded-full bg-rose-500 transition-transform"
                style={{ transform: `scale(${1 + Math.min(1, micLevel * 14)})` }}
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e2dfd8] bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50"
          >
            <Upload className="h-3.5 w-3.5" />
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
            onClick={onClear}
            className="inline-flex items-center gap-1 rounded-lg border border-[#e2dfd8] bg-white px-2.5 py-1.5 text-xs text-zinc-600 transition hover:bg-zinc-50"
            title="Clear transcript & margin"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
        </div>

        {/* Audience Depth Slider (<1ms live re-filter) + Language Toggle */}
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex flex-col min-w-[230px]">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-zinc-700">Audience Depth</span>
              <span className="font-mono-tabular text-zinc-500">
                {levelLabel} · d ≥ {threshold.toFixed(2)} · {refilterMs.toFixed(1)} ms
              </span>
            </div>
            <input
              type="range"
              aria-label="Audience Depth Threshold"
              min={0.3}
              max={0.85}
              step={0.02}
              value={threshold}
              onChange={(e) => onThresholdChange(parseFloat(e.target.value))}
              className="mt-1 h-1.5 w-full cursor-pointer accent-zinc-900"
            />
            <div className="flex justify-between text-[10px] text-zinc-400">
              <span>L1 General</span>
              <span>L2 Builder</span>
              <span>L3 Specialist</span>
            </div>
          </div>

          <div className="inline-flex rounded-lg border border-[#e2dfd8] bg-[#faf9f6] p-0.5 text-xs">
            {(["AUTO", "ZH", "EN"] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => onLangChange(opt)}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  lang === opt
                    ? "bg-white text-zinc-900 shadow-xs"
                    : "text-zinc-500 hover:text-zinc-800"
                }`}
              >
                {opt === "AUTO" ? "EN / 中文" : opt === "ZH" ? "中文" : "EN"}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
