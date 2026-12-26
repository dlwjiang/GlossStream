import { useEffect, useRef } from "react";
import { Play, RotateCcw, X } from "lucide-react";
import {
  getMetaPromptPreset,
  META_PROMPT_PRESETS,
  type GlossModeId,
  type MetaPromptConfig,
} from "../types";
import { Button } from "./ui/DesignPrimitives";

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
      className="absolute left-3 right-3 top-[62px] z-40 mx-auto max-h-[calc(100dvh-76px)] overflow-y-auto max-w-3xl rounded-[var(--gs-radius-modal)] border border-[var(--gs-border)] bg-[var(--gs-surface)] p-5 shadow-[var(--gs-shadow-lg)] sm:left-4 sm:right-auto sm:w-[660px]"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-editorial text-[22px] leading-tight tracking-[-0.015em] text-[var(--gs-ink-1)]">
            Listening Mode &amp; Prompt Steering
          </h2>
          <p className="mt-1 text-[12.5px] text-[var(--gs-ink-muted)]">
            Steers both{" "}
            <span className="font-medium text-[var(--gs-ink-1)]">what phrases get caught</span>{" "}
            and{" "}
            <span className="font-medium text-[var(--gs-ink-1)]">how they are explained</span>.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Listening Mode panel"
          className="cursor-pointer rounded-[var(--gs-radius-sm)] p-1.5 text-[var(--gs-ink-muted)] transition hover:bg-[var(--gs-surface-muted)] hover:text-[var(--gs-ink-1)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Mode Preset Cards */}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {META_PROMPT_PRESETS.map((preset) => {
          const isSelected = preset.id === metaPrompt.modeId;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => selectMode(preset.id)}
              className={`cursor-pointer rounded-[var(--gs-radius-card)] border px-2.5 py-2 text-left transition ${
                isSelected
                  ? "border-[var(--gs-ink-1)] bg-[var(--gs-ink-1)] text-white shadow-[var(--gs-shadow-xs)]"
                  : "border-[var(--gs-border)] bg-[var(--gs-surface-subtle)] text-[var(--gs-ink-1)] hover:border-[var(--gs-border-strong)] hover:bg-[var(--gs-surface-muted)]/60"
              }`}
            >
              <div className="text-[12.5px] font-semibold leading-tight">{preset.shortLabel}</div>
              <div
                className={`mt-0.5 line-clamp-2 text-[11px] leading-snug ${
                  isSelected ? "text-white/80" : "text-[var(--gs-ink-muted)]"
                }`}
              >
                {preset.tagline}
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Preset Rubric Preview */}
      <div className="mt-3.5 rounded-[var(--gs-radius-card)] border border-[var(--gs-border-subtle)] bg-[var(--gs-surface-subtle)] px-3.5 py-2.5 text-[12px] leading-relaxed text-[var(--gs-ink-2)]">
        <div>
          <span className="font-semibold text-[var(--gs-ink-1)]">Catching: </span>
          {activePreset.extractionDirective}
        </div>
        <div className="mt-1">
          <span className="font-semibold text-[var(--gs-ink-1)]">Explaining: </span>
          {activePreset.explanationDirective}
        </div>
      </div>

      {/* Custom Meta-Prompt Override / Steering */}
      <div className="mt-3.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor="meta-prompt-textarea"
            className="text-[12px] font-medium text-[var(--gs-ink-2)]"
          >
            Custom guidance {metaPrompt.modeId === "custom" ? "(Required)" : "(Optional)"}
          </label>
          {metaPrompt.customPrompt.trim() && (
            <button
              type="button"
              onClick={() => onChange({ ...metaPrompt, customPrompt: "" })}
              className="inline-flex cursor-pointer items-center gap-1 text-[12px] text-[var(--gs-ink-muted)] transition hover:text-[var(--gs-ink-1)]"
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
          className="mt-1.5 w-full resize-none rounded-[var(--gs-radius-control)] border border-[var(--gs-border)] bg-[var(--gs-surface)] px-3 py-2 text-[13px] leading-relaxed text-[var(--gs-ink-1)] placeholder:text-[var(--gs-ink-3)] focus:border-[var(--gs-border-strong)] focus:outline-none"
        />
        {metaPrompt.modeId === "custom" && !metaPrompt.customPrompt.trim() && (
          <p className="mt-1.5 text-[12px] text-[var(--gs-warn)]">
            Custom prompt is empty — using{" "}
            <span className="font-semibold">Technical &amp; Ideas</span> defaults until you enter
            guidance above.
          </p>
        )}
      </div>

      {/* Footer Actions */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gs-border-subtle)] pt-3">
        <Button
          variant="secondary"
          size="xs"
          onClick={() => {
            onTestSample(activePreset.sampleUtterance);
            onClose();
          }}
        >
          <Play className="h-3 w-3" />
          <span>Test with {activePreset.shortLabel} sample</span>
        </Button>

        <div className="flex items-center gap-3">
          <span className="text-[12px] text-[var(--gs-ink-muted)]">
            Applies live to next utterance
          </span>
          <Button variant="primary" size="xs" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
