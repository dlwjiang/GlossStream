import { useReducer } from "react";
import { ArrowDown, ArrowRight, ChevronRight, RotateCcw } from "lucide-react";
import { DEMO_STEPS, INITIAL_DEMO_STATE, demoExample, demoReducer } from "../lib/howItWorksDemo";
import type { LangPref } from "../types";
import { Button, ModalShell } from "./ui/DesignPrimitives";

interface HowItWorksModalProps {
  isOpen: boolean;
  language: LangPref;
  onClose: () => void;
}

export function HowItWorksModal({ isOpen, ...props }: HowItWorksModalProps) {
  return isOpen ? <Walkthrough {...props} /> : null;
}

function Walkthrough({ onClose, language }: Omit<HowItWorksModalProps, "isOpen">) {
  const [state, dispatch] = useReducer(demoReducer, INITIAL_DEMO_STATE);
  const { step, simpler } = state;
  const { hint } = DEMO_STEPS.find(s => s.id === step)!;
  const text = demoExample(state);
  const hold = () => dispatch({ type: "SELECT", step: "hold" });
  const recap = () => dispatch({ type: "SELECT", step: "recap" });
  const example = text && (
    <span>
      <span className="listen-caption">{step === "recap" ? "Catch me up" : "Tail latency"}</span>
      {language !== "ZH" && <span lang="en" className="block">{text.en}</span>}
      {language !== "EN" && <span lang="zh" className="block">{text.zh}</span>}
    </span>
  );

  return (
    <ModalShell
      isOpen
      onClose={onClose}
      titleId="how-it-works-title"
      title="How GlossStream works"
      subtitle="Try Focus here. This example runs on your device."
      bodyClassName="px-4 py-4 sm:px-7"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <Button variant="primary" onClick={() => dispatch({ type: "NEXT" })}>
            {step === "recap" ? "Start over" : "Next"} <ArrowRight size={15} />
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm leading-relaxed">
        By default, <strong>Cards</strong> links phrases to notes and <strong>Both</strong> shows English and Chinese together.
        Choose <strong>Focus</strong> for one brief cue at a time.
      </p>
      <nav className="grid grid-cols-2 gap-1 sm:grid-cols-4" aria-label="Walkthrough">
        {DEMO_STEPS.map((s, i) => (
          <Button key={s.id} onClick={() => dispatch({ type: "SELECT", step: s.id })}
            variant="ghost" active={step === s.id} aria-current={step === s.id ? "step" : undefined}>
            {i + 1} · {s.label}
          </Button>
        ))}
      </nav>
      <div className="my-4 space-y-3 rounded-2xl border border-[var(--gs-border)] bg-[var(--gs-canvas)] p-4 sm:p-6">
        <p className="text-lg leading-relaxed">
          “Our average checkout time looked great. But when we checked{" "}
          {step === "listen" ? "tail latency" : (
            <button className={step === "recap" ? "listen-term" : "listen-term is-current"} onClick={hold}>
              tail latency
            </button>
          )}, some people waited a full minute.{step === "recap" && " They gave up before paying."}”
        </p>
        {step === "glance" ? (
          <button className="listen-cue" onClick={hold}>{example}<ChevronRight size={16} /></button>
        ) : text && (
          <div className="listen-details space-y-3">
            {example}
            <div className="flex flex-wrap gap-2">
              {step === "hold" && (
                <Button size="sm" onClick={() => dispatch({ type: "SIMPLER" })}>
                  {simpler ? "Full note" : "Simpler"}
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => dispatch({ type: "SELECT", step: "listen" })}>
                Back to live <ArrowDown size={13} />
              </Button>
            </div>
          </div>
        )}
        {step !== "recap" && <Button onClick={recap}><RotateCcw size={14} /> Catch me up</Button>}
      </div>
      <p role="status" className="text-[15px] leading-relaxed">{hint}</p>
      {step === "listen" && (
        <p className="mt-3 text-sm leading-relaxed">
          <strong>Try a conversation</strong> plays the original 25-passage talk.
          Choose <strong>Load full transcript instantly</strong> on the welcome screen or under <strong>Samples</strong> after input stops.
        </p>
      )}
      <p className="mt-3 text-[13px] leading-relaxed text-[var(--gs-ink-muted)]">
        Adjust cue timing for Focus and Room display in Settings. Room display hides personal controls and notes.
        In a live session, cloud help sends an excerpt to the selected provider.
      </p>
    </ModalShell>
  );
}
