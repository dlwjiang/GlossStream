import { Button, ModalShell } from "./ui/DesignPrimitives";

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
    dot: "bg-[var(--gs-accent)]",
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

function FocalStageDiagram() {
  return (
    <div className="overflow-hidden rounded-[var(--gs-radius-lg)] border border-[var(--gs-border)] bg-[var(--gs-surface)] p-4">
      <div className="flex items-center justify-between gap-2 pb-2.5">
        <span className="font-mono-tabular text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--gs-ink-3)]">
          Stage Ergonomics · Mid-Center Focal Horizon
        </span>
        <span className="font-mono-tabular text-[10px] text-[var(--gs-ink-4)]">
          Top recedes · Center holds Now · Bottom stays calm
        </span>
      </div>
      <svg
        viewBox="0 0 600 176"
        className="h-auto w-full rounded-[var(--gs-radius-md)] border border-[var(--gs-border-subtle)] bg-[var(--gs-canvas)]"
        role="img"
        aria-label="Diagram of GlossStream mid-center focal horizon with receding top speech, live center band, and calm blank lower half"
      >
        {/* Top Receding Band */}
        <rect x="0" y="0" width="600" height="58" fill="#F6F4EE" />
        <text x="16" y="20" fill="#A0998E" fontSize="9" fontFamily="JetBrains Mono, monospace">
          RECEDING HISTORY
        </text>
        {/* Faded top prose lines */}
        <rect x="210" y="16" width="160" height="6" rx="3" fill="#181715" fillOpacity="0.14" />
        <rect x="210" y="30" width="178" height="6" rx="3" fill="#181715" fillOpacity="0.22" />
        <rect x="210" y="44" width="146" height="6" rx="3" fill="#181715" fillOpacity="0.32" />
        {/* Faded wing card */}
        <rect
          x="44"
          y="26"
          width="118"
          height="26"
          rx="6"
          fill="#FFFFFF"
          fillOpacity="0.55"
          stroke="#DFD9CE"
          strokeOpacity="0.6"
        />
        <rect x="54" y="34" width="52" height="4" rx="2" fill="#181715" fillOpacity="0.28" />
        <rect x="54" y="42" width="84" height="3.5" rx="1.75" fill="#181715" fillOpacity="0.16" />
        <path
          d="M 210 33 C 184 33, 182 39, 162 39"
          fill="none"
          stroke="#C8BFAE"
          strokeWidth="1"
          strokeOpacity="0.55"
        />

        {/* Mid-Center NOW Focal Horizon */}
        <line
          x1="0"
          y1="62"
          x2="600"
          y2="62"
          stroke="#DFD9CE"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <rect x="0" y="62" width="600" height="58" fill="#FFFFFF" fillOpacity="0.6" />
        <line
          x1="0"
          y1="120"
          x2="600"
          y2="120"
          stroke="#DFD9CE"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <circle cx="20" cy="80" r="3" fill="#B84A27" />
        <text x="29" y="83" fill="#B84A27" fontSize="9.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
          NOW · FOCAL BAND
        </text>
        {/* Active live speech lines */}
        <rect x="210" y="75" width="70" height="7" rx="3.5" fill="#181715" />
        <rect x="286" y="72" width="76" height="13" rx="3" fill="#B84A27" fillOpacity="0.14" />
        <line x1="286" y1="85" x2="362" y2="85" stroke="#B84A27" strokeWidth="1.75" />
        <rect x="292" y="75.5" width="64" height="6" rx="3" fill="#181715" />
        <rect x="210" y="96" width="164" height="7" rx="3.5" fill="#181715" fillOpacity="0.88" />
        {/* Active crisp leader + right wing card */}
        <path
          d="M 362 85 C 396 85, 404 90, 434 90"
          fill="none"
          stroke="#B84A27"
          strokeWidth="1.6"
        />
        <circle cx="362" cy="85" r="2.6" fill="#B84A27" />
        <circle cx="434" cy="90" r="2.6" fill="#B84A27" />
        <rect
          x="434"
          y="71"
          width="136"
          height="38"
          rx="8"
          fill="#FFFFFF"
          stroke="#C8BFAE"
          strokeWidth="1.2"
        />
        <rect x="444" y="81" width="66" height="5.5" rx="2.5" fill="#181715" />
        <rect x="444" y="92" width="110" height="4" rx="2" fill="#4E4A44" fillOpacity="0.65" />
        <rect x="444" y="99" width="84" height="4" rx="2" fill="#7D766C" fillOpacity="0.55" />

        {/* Calm Lower Half */}
        <text x="208" y="152" fill="#A0998E" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
          INTENTIONAL BLANK SPACE BELOW · ZERO EYE HUNTING
        </text>
      </svg>
    </div>
  );
}

export function HowItWorksModal({ isOpen, onClose }: HowItWorksModalProps) {
  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      titleId="how-it-works-title"
      showBrandMark
      eyebrow="Architecture · GlossStream 语注流"
      title="How GlossStream works in real time"
      subtitle="Live bilingual marginalia designed for an audience following a speaker in real time."
      footer={
        <>
          <span className="font-mono-tabular text-[10.5px] text-[var(--gs-ink-3)]">
            Hover or click any receding card to restore 100% focus
          </span>
          <Button variant="primary" size="sm" onClick={onClose}>
            Back to stage
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <FocalStageDiagram />

        {/* 4-Stage Pipeline Grid */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {PIPELINE_STEPS.map((step) => (
            <div
              key={step.index}
              className="rounded-[var(--gs-radius-lg)] border border-[var(--gs-border)] bg-[var(--gs-surface)] px-4 py-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[10px] font-medium uppercase tracking-[0.07em] text-[var(--gs-ink-3)]">
                  <span className={`inline-block h-1.5 w-1.5 rounded-full ${step.dot}`} />
                  {step.tag}
                </span>
                <span className="font-mono-tabular text-[10.5px] font-semibold text-[var(--gs-ink-4)]">
                  {step.index}
                </span>
              </div>
              <h3 className="mt-2 text-[13.5px] font-semibold leading-snug tracking-[-0.01em] text-[var(--gs-ink-1)]">
                {step.title}
              </h3>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--gs-ink-2)]">
                {step.body}
              </p>
            </div>
          ))}
        </div>

        {/* Before vs After Summary */}
        <div className="overflow-hidden rounded-[var(--gs-radius-lg)] border border-[var(--gs-border)] bg-[var(--gs-surface)]">
          <div className="border-b border-[var(--gs-border-subtle)] bg-[var(--gs-surface-subtle)] px-4 py-2.5">
            <h3 className="font-mono-tabular text-[10px] font-semibold uppercase tracking-[0.09em] text-[var(--gs-ink-3)]">
              What changed: Before vs. Now
            </h3>
          </div>
          <div className="divide-y divide-[var(--gs-border-subtle)]">
            {BEFORE_AFTER_ROWS.map((row) => (
              <div
                key={row.dimension}
                className="grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-[124px_1fr_1fr] sm:gap-3"
              >
                <div className="font-mono-tabular text-[11px] font-semibold text-[var(--gs-ink-1)]">
                  {row.dimension}
                </div>
                <div className="text-[12px] leading-relaxed text-[var(--gs-ink-3)]">
                  <span className="mr-1 font-mono-tabular text-[10px] uppercase text-[var(--gs-ink-4)]">
                    Before:
                  </span>
                  {row.before}
                </div>
                <div className="text-[12px] leading-relaxed text-[var(--gs-ink-1)]">
                  <span className="mr-1 font-mono-tabular text-[10px] font-medium uppercase text-[var(--gs-ok)]">
                    Now:
                  </span>
                  {row.after}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Live Stage Tip */}
        <div className="rounded-[var(--gs-radius-lg)] border border-[var(--gs-border-subtle)] bg-[var(--gs-surface-subtle)] px-4 py-3 text-[12px] text-[var(--gs-ink-2)]">
          <strong className="font-semibold text-[var(--gs-ink-1)]">Tip:</strong> Use{" "}
          <span className="font-mono-tabular text-[11px] text-[var(--gs-ink-1)]">
            Both / EN / 中文
          </span>{" "}
          in the top bar to switch card languages instantaneously (&lt;1 ms) without re-querying any
          model, or click{" "}
          <span className="font-mono-tabular text-[11px] text-[var(--gs-ink-1)]">+N earlier</span>{" "}
          in the top-left to review retired notes.
        </div>
      </div>
    </ModalShell>
  );
}
