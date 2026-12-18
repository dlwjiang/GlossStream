import { useEffect, useRef } from "react";
import { Play, RotateCcw, Sparkles, X } from "lucide-react";
import {
  getMetaPromptPreset,
  META_PROMPT_PRESETS,
  type GlossModeId,
  type MetaPromptConfig,
} from "../types";

interface MetaPromptPanelProps {
  isOpen: boolean;
  metaPrompt: MetaPromptConfig;
  onChange: (next: MetaPromptConfig) => void;
  onTestSample: (sampleUtterance: string) => void;
  onClose: () => void;
}

export function MetaPromptPanel({
  isOpen,
  metaPrompt,
  onChange,
  onTestSample,
  onClose,
}: MetaPromptPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const activePreset = getMetaPromptPreset(metaPrompt.modeId);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onPointerDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        // Ignore clicks on the toggle button itself (handled by HeaderBar)
        const target = e.target as HTMLElement | null;
        if (target?.closest("[data-metaprompt-toggle]")) return;
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const selectMode = (modeId: GlossModeId) => {
    onChange({ ...metaPrompt, modeId });
  };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Glossing Meta-Prompt Tuning"
      className="absolute left-3 right-3 top-[54px] z-40 mx-auto max-w-3xl rounded-xl border border-[#dedad2] bg-white p-4 shadow-[0_12px_36px_rgba(0,0,0,0.10)] sm:left-4 sm:right-auto sm:w-[660px]"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-zinc-700" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-800">
              Meta-Prompt &amp; Listening Mode
            </h2>
          </div>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            Steers both <span className="font-medium text-zinc-700">what phrases get caught</span>{" "}
            (Decisions / Trigger) and{" "}
            <span className="font-medium text-zinc-700">how they are explained</span> (Bilingual Glosser).
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Meta-Prompt panel"
          className="rounded-md p-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Mode Preset Cards */}
      <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
        {META_PROMPT_PRESETS.map((preset) => {
          const isSelected = preset.id === metaPrompt.modeId;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => selectMode(preset.id)}
              className={`rounded-lg border px-2.5 py-2 text-left transition ${
                isSelected
                  ? "border-zinc-900 bg-zinc-900 text-white"
                  : "border-[#e7e5e0] bg-[#faf9f6] text-zinc-800 hover:border-zinc-300 hover:bg-zinc-100"
              }`}
            >
              <div className="text-xs font-semibold leading-tight">{preset.shortLabel}</div>
              <div
                className={`mt-0.5 line-clamp-2 text-[10px] leading-snug ${
                  isSelected ? "text-zinc-300" : "text-zinc-500"
                }`}
              >
                {preset.tagline}
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Preset Rubric Preview */}
      <div className="mt-3 rounded-lg border border-[#efede8] bg-[#fcfbf9] px-3 py-2 text-[11px] leading-relaxed text-zinc-600">
        <div>
          <span className="font-semibold text-zinc-800">Catching: </span>
          {activePreset.extractionDirective}
        </div>
        <div className="mt-1">
          <span className="font-semibold text-zinc-800">Explaining: </span>
          {activePreset.explanationDirective}
        </div>
      </div>

      {/* Custom Meta-Prompt Override / Steering */}
      <div className="mt-3">
        <div className="flex items-center justify-between">
          <label
            htmlFor="meta-prompt-textarea"
            className="text-[11px] font-semibold uppercase tracking-wider text-zinc-600"
          >
            Custom Meta-Prompt {metaPrompt.modeId === "custom" ? "(Required)" : "(Optional Steering)"}
          </label>
          {metaPrompt.customPrompt.trim() && (
            <button
              type="button"
              onClick={() => onChange({ ...metaPrompt, customPrompt: "" })}
              className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-900"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Clear custom text</span>
            </button>
          )}
        </div>
        <textarea
          id="meta-prompt-textarea"
          rows={3}
          value={metaPrompt.customPrompt}
          onChange={(e) => onChange({ ...metaPrompt, customPrompt: e.target.value })}
          placeholder={activePreset.placeholder}
          className="mt-1.5 w-full resize-none rounded-lg border border-[#e2dfd8] bg-white px-3 py-2 text-xs leading-relaxed text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-600 focus:outline-none"
        />
        {metaPrompt.modeId === "custom" && !metaPrompt.customPrompt.trim() && (
          <p className="mt-1.5 text-[11px] text-amber-700">
            Custom prompt is empty — using <span className="font-semibold">Technical &amp; Ideas</span>{" "}
            defaults until you enter guidance above.
          </p>
        )}
      </div>

      {/* Footer Actions */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#f0eee9] pt-2.5">
        <button
          type="button"
          onClick={() => {
            onTestSample(activePreset.sampleUtterance);
            onClose();
          }}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#e2dfd8] bg-[#faf9f6] px-2.5 py-1 text-xs font-medium text-zinc-700 transition hover:border-zinc-400 hover:bg-zinc-100 hover:text-zinc-900"
        >
          <Play className="h-3 w-3" />
          <span>Test with {activePreset.shortLabel} sample</span>
        </button>

        <div className="flex items-center gap-2">
          <span className="font-mono-tabular text-[10px] text-zinc-400">
            Applies live to next utterance
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-zinc-900 px-3 py-1 text-xs font-medium text-white transition hover:bg-zinc-800"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
