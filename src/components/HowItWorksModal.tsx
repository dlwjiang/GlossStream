import { useEffect } from "react";
import { X } from "lucide-react";

interface HowItWorksModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PIPELINE_STEPS = [
  {
    index: "01",
    tag: "Live Bilingual ASR",
    title: "Continuous English & 中文 listening without mid-word breaks",
    body: "Streams speech directly into a versioned live transcript while feeding active domain vocabulary hints back to the recognizer — so phrases like instrumental convergence never get sliced in half or lose characters mid-word.",
    dot: "bg-sky-600",
  },
  {
    index: "02",
    tag: "Overlapping Discourse Window",
    title: "Reads conversation context, not isolated chunks",
    body: "Instead of forcing every short fragment to highlight something, the extractor reads recent context alongside the latest lines. It abstains on everyday filler, separates technical difficulty from importance, and repairs ASR homophones in context.",
    dot: "bg-violet-600",
  },
  {
    index: "03",
    tag: "Unified Concept Registry",
    title: "One concept = one color = one bilingual card",
    body: "Merges English and Chinese translations, aliases, and minor ASR slips into a single canonical identity. If the speaker corrects themselves or ASR revises a draft word, provisional highlights retract and in-flight streams cancel cleanly.",
    dot: "bg-emerald-600",
  },
  {
    index: "04",
    tag: "Live Attention Stage",
    title: "Built for a live audience, not a static article",
    body: "What was just said anchors at mid-center with calm blank space below. Older speech, leader lines, and cards crawl smoothly upward, softening in contrast and scale until they dissolve — while hovering or clicking any card brings it back to 100% focus.",
    dot: "bg-amber-600",
  },
];

const BEFORE_AFTER_ROWS = [
  {
    dimension: "Slicing",
    before: "Independent mini-chunks split words and lost cross-sentence context.",
    after: "Overlapping discourse window preserves full phrases and topic thread.",
  },
  {
    dimension: "Noise & Duplicates",
    before: "Common words triggered cards; EN & 中文 versions spawned separate cards.",
    after: "Abstains on filler; merges bilingual equivalents into one color & card.",
  },
  {
    dimension: "Live Revisions",
    before: "Draft mistakes and ASR mishearings froze permanently on screen.",
    after: "Provisional matches re-anchor, repair typos, or retract automatically.",
  },
  {
    dimension: "Screen Attention",
    before: "Full-height wall of equal-contrast cards competed for the viewer's eye.",
    after: "Mid-center focal horizon with blank lower half and gradual upward fade.",
  },
];

export function HowItWorksModal({ isOpen, onClose }: HowItWorksModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="how-it-works-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#e3e0d7] bg-[#f7f6f2] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#e5e2da] bg-white px-6 py-4">
          <div>
            <p className="font-mono-tabular text-[10px] font-medium uppercase tracking-[0.12em] text-zinc-400">
              Architecture · GlossStream 语注流
            </p>
            <h2
              id="how-it-works-title"
              className="mt-1 font-editorial text-[26px] leading-tight tracking-tight text-zinc-950"
            >
              How GlossStream works in real time
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close How it works"
            className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="editorial-scroll flex-1 space-y-6 overflow-y-auto px-6 py-5">
          <p className="text-[13.5px] leading-relaxed text-zinc-600">
            GlossStream listens to live bilingual talks (English &amp; 中文) and surfaces concise,
            connected definitions right beside the words being spoken — designed for an audience
            watching in real time rather than reading a post-hoc transcript.
          </p>

          {/* 4-Stage Pipeline Grid */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {PIPELINE_STEPS.map((step) => (
              <div
                key={step.index}
                className="rounded-xl border border-[#e5e2da] bg-white px-4 py-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[10.5px] font-medium uppercase tracking-[0.06em] text-zinc-500">
                    <span className={`inline-block h-1.5 w-1.5 rounded-full ${step.dot}`} />
                    {step.tag}
                  </span>
                  <span className="font-mono-tabular text-[11px] font-semibold text-zinc-300">
                    {step.index}
                  </span>
                </div>
                <h3 className="mt-2 text-[13.5px] font-semibold leading-snug text-zinc-950">
                  {step.title}
                </h3>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-zinc-600">{step.body}</p>
              </div>
            ))}
          </div>

          {/* Before vs After Summary */}
          <div className="overflow-hidden rounded-xl border border-[#e5e2da] bg-white">
            <div className="border-b border-[#efede7] px-4 py-2.5">
              <h3 className="font-mono-tabular text-[10.5px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
                What changed: Before vs. Now
              </h3>
            </div>
            <div className="divide-y divide-[#efede7]">
              {BEFORE_AFTER_ROWS.map((row) => (
                <div
                  key={row.dimension}
                  className="grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-[120px_1fr_1fr] sm:gap-3"
                >
                  <div className="font-mono-tabular text-[11px] font-semibold text-zinc-800">
                    {row.dimension}
                  </div>
                  <div className="text-[12px] leading-relaxed text-zinc-500">
                    <span className="mr-1 font-mono-tabular text-[10px] uppercase text-zinc-400">
                      Before:
                    </span>
                    {row.before}
                  </div>
                  <div className="text-[12px] leading-relaxed text-zinc-900">
                    <span className="mr-1 font-mono-tabular text-[10px] uppercase text-emerald-700">
                      Now:
                    </span>
                    {row.after}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Live Stage Controls Hint */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e5e2da] bg-[#faf9f5] px-4 py-3 text-[12px] text-zinc-600">
            <span>
              <strong className="font-medium text-zinc-900">Tip:</strong> Hover or click any fading
              card to bring it back to full contrast, or open{" "}
              <span className="font-mono-tabular text-[11px] text-zinc-800">+N earlier</span> in the
              top-left to review retired concepts.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-[#e5e2da] bg-white px-6 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-zinc-900 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-zinc-800"
          >
            Back to stage
          </button>
        </div>
      </div>
    </div>
  );
}
