import { useId, useRef } from "react";
import { ChevronUp, Play } from "lucide-react";
import type { LangPref, MetaPromptConfig } from "../types";
import type { DemoScript } from "../lib/demoFixtures";
import { sampleOptions } from "../lib/sampleOptions";
import { Button } from "./ui/DesignPrimitives";

interface SampleControlsProps {
  language: LangPref;
  metaPrompt: MetaPromptConfig;
  onDemo: (script: DemoScript) => void;
  onLoadFullTranscript: () => void;
  onSubmitText: (text: string) => void;
  compact?: boolean;
  textDestination: string;
}

export function SampleControls({
  language, metaPrompt, onDemo, onLoadFullTranscript, onSubmitText, compact = false, textDestination,
}: SampleControlsProps) {
  const { conversation, short, sentences } = sampleOptions(language, metaPrompt.modeId);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const detail = "Original talk · 25 passages · 中英";
  const start = (
    <Button variant={compact ? "secondary" : "primary"} size={compact ? "sm" : "md"}
      title={detail} aria-describedby={compact ? undefined : id + "-detail"}
      onClick={() => onDemo(conversation)}>
      <Play size={14} aria-hidden /> Try a conversation
    </Button>
  );
  const shortDemo = (
    <Button variant="secondary" size={compact ? "sm" : "md"}
      title={short === "intro-zh" ? "结账时的等待时间" : "Checkout delays"}
      onClick={() => { panel.current?.hidePopover?.(); onDemo(short); }}>
      Short demo · ~45s
    </Button>
  );
  const full = (
    <button type="button" className="cursor-pointer py-1 text-sm text-[var(--gs-ink-2)] underline underline-offset-4 hover:text-[var(--gs-ink-1)]"
      onClick={() => { panel.current?.hidePopover?.(); onLoadFullTranscript(); }}>
      Load full transcript instantly
    </button>
  );
  const samples = (
    <div role="group" aria-label="Sample sentences" aria-describedby={id + "-routing"}>
      <p id={id + "-routing"} className="mb-2 text-[13px] leading-snug text-[var(--gs-ink-muted)]">
        {textDestination ? `Sample sentences go to ${textDestination}.` : "Sample sentences stay on this device."}
      </p>
      <div className="flex flex-wrap justify-center gap-1.5">
        {sentences.map(sample => (
          <Button key={sample.label} title={sample.text} className="rounded-full!"
            onClick={() => { panel.current?.hidePopover?.(); onSubmitText(sample.text); }}>
            {sample.label}
          </Button>
        ))}
      </div>
    </div>
  );

  if (compact) return (
    <>
      {start}
      <Button variant="ghost" popoverTarget={id}>
        Samples <ChevronUp size={14} aria-hidden />
      </Button>
      <div id={id} ref={panel} popover="auto" aria-label="Conversation samples"
        className="fixed top-auto right-[max(1rem,calc(50%-21.5rem))] bottom-[min(7rem,30dvh)] left-auto m-0 max-h-[65dvh] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-[var(--gs-radius-card)] border border-[var(--gs-border)] bg-[var(--gs-surface)] p-4 text-center text-[var(--gs-ink-1)] shadow-[var(--gs-shadow-md)]">
        {shortDemo}
        <div className="mt-2">{full}</div>
        <div className="mt-3 border-t border-[var(--gs-border-subtle)] pt-3">{samples}</div>
      </div>
    </>
  );

  return (
    <div className="flex w-full flex-col items-center gap-2 text-center">
      <div className="flex flex-wrap justify-center gap-3 text-[13px] text-[var(--gs-ink-muted)]">
        <div>
          {start}
          <p id={id + "-detail"} className="mt-1.5">{detail}</p>
        </div>
        <div>
          {shortDemo}
          <p className="mt-1.5">{short === "intro-zh" ? "结账等待 · 中文" : "Checkout delays · English"}</p>
        </div>
      </div>
      {full}
      <div className="mt-2">{samples}</div>
    </div>
  );
}
