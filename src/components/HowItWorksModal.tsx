import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { getGlossColor } from "../lib/glossColors";
import {
  createInitialDemoState,
  DEMO_STEPS,
  DEMO_TOTAL_MS,
  demoReducer,
  deriveDemoScene,
  getStepMeta,
  type DemoStepId,
} from "../lib/howItWorksDemo";
import { Button, ModalShell } from "./ui/DesignPrimitives";

interface HowItWorksModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface DemoConnectorLine {
  id: string;
  conceptId: string;
  d: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  stroke: string;
  muted: boolean;
}

const LISTEN_TOKENS = [
  { line: 0, text: "Different " },
  { line: 0, text: "agents " },
  { line: 0, text: "may " },
  { line: 0, text: "have " },
  { line: 0, text: "different " },
  { line: 0, text: "goals." },
  { line: 1, text: "But " },
  { line: 1, text: "they " },
  { line: 1, text: "exhibit " },
  { line: 1, text: "instrumental " },
  { line: 1, text: "conversion." },
  { line: 2, text: "这就" },
  { line: 2, text: "是所" },
  { line: 2, text: "谓的" },
  { line: 2, text: "工具性" },
  { line: 2, text: "趋同。" },
] as const;

const WAVE_BAR_WEIGHTS = [
  0.22, 0.34, 0.56, 0.44, 0.78, 0.92, 0.64, 0.42, 0.68, 0.85, 0.54, 0.36, 0.74, 0.9, 0.6, 0.38,
  0.5, 0.72, 0.46, 0.28, 0.36, 0.58, 0.4, 0.24,
];

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function cubicConnectorPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(28, Math.abs(x2 - x1) * 0.46);
  const c1x = x1 + (x2 >= x1 ? dx : -dx);
  const c2x = x2 - (x2 >= x1 ? dx : -dx);
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${c1x.toFixed(1)} ${y1.toFixed(1)}, ${c2x.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

export function HowItWorksModal({ isOpen, onClose }: HowItWorksModalProps) {
  const [state, dispatch] = useReducer(demoReducer, false, createInitialDemoState);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const enAnchorRef = useRef<HTMLButtonElement | null>(null);
  const zhAnchorRef = useRef<HTMLButtonElement | null>(null);
  const secondAnchorRef = useRef<HTMLButtonElement | null>(null);
  const card1Ref = useRef<HTMLButtonElement | null>(null);
  const card2Ref = useRef<HTMLButtonElement | null>(null);
  const [connectors, setConnectors] = useState<DemoConnectorLine[]>([]);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const color1 = getGlossColor(1); // cerulean
  const color2 = getGlossColor(5); // terracotta

  // Reset demonstration cleanly whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    dispatch({ type: "RESET_OPEN", reducedMotion: prefersReducedMotion() });
  }, [isOpen]);

  // Deterministic playback loop (local only — zero network or session side effects)
  useEffect(() => {
    if (!isOpen || !state.playing) return;
    let rafId = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(80, Math.max(0, now - lastTs));
      lastTs = now;
      dispatch({ type: "TICK", deltaMs: dt });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, state.playing]);

  // Arrow-key navigation between steps while dialog is open
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        dispatch({ type: "STEP_BY", delta: 1 });
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        dispatch({ type: "STEP_BY", delta: -1 });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  const scene = deriveDemoScene(state.elapsedMs);
  const stepMeta = getStepMeta(scene.step);
  const activeConcept = state.hoveredConcept ?? state.pinnedConcept;

  const measureConnectors = useCallback(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;
    const stageRect = stageEl.getBoundingClientRect();
    if (stageRect.width < 10 || stageRect.height < 10) return;

    setStageSize({ w: stageRect.width, h: stageRect.height });

    // On narrow mobile layouts cards stack below rather than beside; hide horizontal leaders there
    if (stageRect.width < 600) {
      setConnectors([]);
      return;
    }

    const nextLines: DemoConnectorLine[] = [];

    const addLine = (
      id: string,
      conceptId: string,
      anchorEl: HTMLElement | null,
      cardEl: HTMLElement | null,
      stroke: string,
      muted: boolean,
    ) => {
      if (!anchorEl || !cardEl) return;
      const aRect = anchorEl.getBoundingClientRect();
      const cRect = cardEl.getBoundingClientRect();
      if (aRect.width === 0 || cRect.width === 0) return;

      const startX = aRect.right - stageRect.left + 3;
      const startY = aRect.top + aRect.height * 0.55 - stageRect.top;
      const endX = cRect.left - stageRect.left - 2;
      const endY = cRect.top + Math.min(28, cRect.height * 0.36) - stageRect.top;

      if (endX - startX < 12) return;

      nextLines.push({
        id,
        conceptId,
        d: cubicConnectorPath(startX, startY, endX, endY),
        startX,
        startY,
        endX,
        endY,
        stroke,
        muted,
      });
    };

    if (scene.mergedBilingual) {
      const card1Muted = scene.inFocusStage && scene.showSecondConcept && activeConcept !== "c1";
      addLine("c1-en", "c1", enAnchorRef.current, card1Ref.current, color1.border, card1Muted);
      addLine("c1-zh", "c1", zhAnchorRef.current, card1Ref.current, color1.border, card1Muted);
    }

    if (scene.showSecondConcept) {
      const card2Muted = activeConcept === "c1";
      addLine("c2-en", "c2", secondAnchorRef.current, card2Ref.current, color2.border, card2Muted);
    }

    setConnectors(nextLines);
  }, [
    scene.mergedBilingual,
    scene.inFocusStage,
    scene.showSecondConcept,
    activeConcept,
    color1.border,
    color2.border,
  ]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    measureConnectors();
    const timer = window.setTimeout(measureConnectors, 260);
    return () => window.clearTimeout(timer);
  }, [isOpen, scene.step, scene.mergedBilingual, scene.showSecondConcept, measureConnectors]);

  useEffect(() => {
    if (!isOpen || !stageRef.current || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measureConnectors());
    ro.observe(stageRef.current);
    return () => ro.disconnect();
  }, [isOpen, measureConnectors]);

  // Visible text during Step 01 Listen
  const visibleTokenCount = Math.max(
    4,
    Math.round(scene.listenRevealRatio * LISTEN_TOKENS.length),
  );
  const lineText = (lineIdx: number) =>
    LISTEN_TOKENS.filter((t, i) => t.line === lineIdx && i < visibleTokenCount)
      .map((t) => t.text)
      .join("");

  const c1Emphasized = activeConcept === "c1";
  const c2Emphasized = activeConcept === "c2";
  const c1Softened = scene.inFocusStage && scene.showSecondConcept && !c1Emphasized;
  const c2Softened = c1Emphasized;

  const phraseStyle = (
    color: ReturnType<typeof getGlossColor>,
    highlighted: boolean,
    emphasized: boolean,
  ): CSSProperties =>
    highlighted
      ? {
          backgroundColor: emphasized ? color.bgFocus : color.bg,
          borderBottom: `1.5px solid ${color.border}`,
        }
      : {};

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      titleId="how-it-works-title"
      title="How GlossStream works"
      subtitle="Follow one bilingual idea from speech to spatial explanation."
      maxWidthClass="max-w-[920px]"
      bodyClassName="px-6 py-5 sm:px-7"
      footer={
        <>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => dispatch({ type: "REPLAY" })}
              title="Replay the demonstration from step 1"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Replay</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => dispatch({ type: "TOGGLE_PLAY" })}
              title={state.playing ? "Pause demonstration" : "Resume demonstration"}
            >
              {state.playing ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  <span>{state.elapsedMs >= DEMO_TOTAL_MS ? "Play again" : "Play"}</span>
                </>
              )}
            </Button>
          </div>
          <Button variant="primary" size="sm" onClick={onClose}>
            Back to stage
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Stepper navigation bar */}
        <nav
          aria-label="How GlossStream works steps"
          className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 sm:gap-2"
        >
          {DEMO_STEPS.map((stepItem, idx) => {
            const isCurrent = scene.step === stepItem.id;
            const isComplete = state.elapsedMs >= stepItem.endMs;
            const fillPct = isComplete
              ? 100
              : isCurrent
                ? Math.round(scene.stepProgress * 100)
                : 0;

            return (
              <button
                key={stepItem.id}
                type="button"
                aria-current={isCurrent ? "step" : undefined}
                onClick={() => dispatch({ type: "SELECT_STEP", step: stepItem.id as DemoStepId })}
                className={`group relative flex cursor-pointer flex-col gap-2 rounded-[var(--gs-radius-control)] border px-3 py-2 text-left transition-colors duration-150 ${
                  isCurrent
                    ? "border-[var(--gs-border-strong)] bg-[var(--gs-surface)] text-[var(--gs-ink-1)]"
                    : "border-transparent bg-transparent text-[var(--gs-ink-muted)] hover:bg-[var(--gs-surface-muted)]/60 hover:text-[var(--gs-ink-1)]"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`font-mono-tabular text-[11px] font-medium ${
                      isCurrent ? "text-[var(--gs-accent)]" : "text-[var(--gs-ink-3)]"
                    }`}
                  >
                    {stepItem.index}
                  </span>
                  <span className="truncate text-[13px] font-medium">{stepItem.label}</span>
                </div>
                <div className="h-[2px] w-full overflow-hidden rounded-full bg-[var(--gs-border-subtle)]">
                  <div
                    className="h-full rounded-full transition-[width] duration-150"
                    style={{
                      width: `${fillPct}%`,
                      backgroundColor:
                        idx <= scene.stepIndex ? "var(--gs-ink-1)" : "transparent",
                    }}
                  />
                </div>
              </button>
            );
          })}
        </nav>

        {/* Continuous Warm Paper Miniature Live Stage */}
        <div
          ref={stageRef}
          className="gs-stage-paper relative min-h-[340px] overflow-hidden rounded-[var(--gs-radius-card)] border border-[var(--gs-border)] px-5 py-6 sm:min-h-[368px] sm:px-7 sm:py-7"
        >
          {/* Subtle focal-horizon registration ticks during Step 04 Focus */}
          {scene.inFocusStage && (
            <>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-[60%] h-px w-3 bg-[var(--gs-border-strong)]"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-[60%] h-px w-3 bg-[var(--gs-border-strong)]"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-6 top-3.5 font-mono-tabular text-[11px] text-[var(--gs-ink-3)] opacity-75"
              >
                Earlier speech softens upward
              </span>
            </>
          )}

          {/* Measured SVG Leader Layer (behind text & cards, connecting exact words to cards) */}
          {stageSize.w > 0 && connectors.length > 0 && (
            <svg
              width={stageSize.w}
              height={stageSize.h}
              viewBox={`0 0 ${stageSize.w} ${stageSize.h}`}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-0 overflow-visible"
            >
              {connectors.map((line) => {
                const highlighted = activeConcept === line.conceptId;
                const opacity = highlighted ? 0.95 : line.muted ? 0.24 : 0.62;
                return (
                  <g
                    key={line.id}
                    style={{
                      opacity,
                      transition: "opacity 180ms ease",
                    }}
                  >
                    <circle cx={line.startX} cy={line.startY} r={2.4} fill={line.stroke} />
                    <path
                      d={line.d}
                      fill="none"
                      stroke={line.stroke}
                      strokeWidth={highlighted ? 1.8 : 1.25}
                      strokeLinecap="round"
                    />
                    <circle cx={line.endX} cy={line.endY} r={2.2} fill={line.stroke} />
                  </g>
                );
              })}
            </svg>
          )}

          {/* Two-column miniature: Spoken Transcript (left) + Spatial Marginalia Cards (right) */}
          <div className="relative z-10 grid grid-cols-1 items-start gap-6 md:grid-cols-[minmax(0,1.15fr)_minmax(248px,0.85fr)] md:gap-10">
            {/* Transcript Column */}
            <div className="flex min-h-[270px] flex-col justify-center">
              {/* Block 1: Earlier lines (Lines 1-3) */}
              <div
                className="relative space-y-2.5 text-[18px] leading-[1.78] tracking-[-0.008em] text-[var(--gs-ink-1)] transition-[opacity,transform] duration-300 sm:text-[19px]"
                style={{
                  opacity: c1Softened ? 0.42 : 1,
                  transform: scene.inFocusStage ? "translateY(-10px)" : "translateY(0)",
                }}
              >
                {/* Overlapping Discourse Window A (Step 02 Context) */}
                {scene.showContextWindows && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-x-3 -top-2.5 bottom-[30%] rounded-[10px] border border-[var(--gs-border-strong)]/80 bg-[var(--gs-surface)]/45 transition-opacity duration-200"
                  >
                    <span className="absolute -top-2.5 left-2.5 bg-[var(--gs-canvas)] px-1.5 font-mono-tabular text-[11px] font-medium text-[var(--gs-ink-muted)]">
                      Window A
                    </span>
                  </div>
                )}

                {/* Overlapping Discourse Window B (Step 02 Context) */}
                {scene.showWindowB && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-x-2 top-[30%] -bottom-2.5 rounded-[10px] border border-[var(--gs-accent)]/55 bg-[var(--gs-accent-soft)]/55 transition-opacity duration-200"
                  >
                    <span className="absolute -bottom-2.5 right-2.5 bg-[var(--gs-canvas)] px-1.5 font-mono-tabular text-[11px] font-medium text-[var(--gs-accent)]">
                      Window B · Shared overlap
                    </span>
                  </div>
                )}

                {scene.step === "listen" ? (
                  <>
                    <p className="relative z-10 min-h-[1.7em]">
                      {lineText(0)}
                      {visibleTokenCount <= 6 && (
                        <span className="ml-0.5 inline-block h-[1em] w-[1.5px] translate-y-[2px] bg-[var(--gs-accent)] align-baseline" />
                      )}
                    </p>
                    {visibleTokenCount > 6 && (
                      <p className="relative z-10 min-h-[1.7em]">
                        {lineText(1)}
                        {visibleTokenCount <= 11 && (
                          <span className="ml-0.5 inline-block h-[1em] w-[1.5px] translate-y-[2px] bg-[var(--gs-accent)] align-baseline" />
                        )}
                      </p>
                    )}
                    {visibleTokenCount > 11 && (
                      <p className="relative z-10 min-h-[1.7em]">
                        {lineText(2)}
                        <span className="ml-0.5 inline-block h-[1em] w-[1.5px] translate-y-[2px] bg-[var(--gs-accent)] align-baseline" />
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <p className="relative z-10">Different agents may have different goals.</p>
                    <p className="relative z-10">
                      But they exhibit{" "}
                      {scene.showAsrSlip ? (
                        <span className="inline-flex items-baseline gap-1.5">
                          <span className="rounded-[4px] bg-[var(--gs-warn-soft)] px-1 text-[var(--gs-warn)] line-through decoration-[var(--gs-warn)]/70">
                            instrumental conversion
                          </span>
                          <span className="font-mono-tabular text-[11px] font-medium text-[var(--gs-warn)]">
                            ASR slip
                          </span>
                        </span>
                      ) : scene.repaired ? (
                        <button
                          ref={enAnchorRef}
                          type="button"
                          onMouseEnter={() =>
                            scene.mergedBilingual &&
                            dispatch({ type: "HOVER_CONCEPT", conceptId: "c1" })
                          }
                          onMouseLeave={() =>
                            dispatch({ type: "HOVER_CONCEPT", conceptId: null })
                          }
                          onFocus={() =>
                            scene.mergedBilingual &&
                            dispatch({ type: "HOVER_CONCEPT", conceptId: "c1" })
                          }
                          onBlur={() => dispatch({ type: "HOVER_CONCEPT", conceptId: null })}
                          onClick={() =>
                            scene.mergedBilingual &&
                            dispatch({ type: "TOGGLE_PIN", conceptId: "c1" })
                          }
                          style={phraseStyle(color1, scene.mergedBilingual, c1Emphasized)}
                          className={`inline rounded-[4px] px-1 py-0.5 text-left font-medium text-[var(--gs-ink-1)] transition-colors duration-150 ${
                            scene.mergedBilingual ? "cursor-pointer" : "cursor-default"
                          }`}
                        >
                          instrumental convergence
                        </button>
                      ) : (
                        <span>instrumental conversion</span>
                      )}
                      .
                    </p>
                    <p className="relative z-10">
                      这就是所谓的
                      {scene.mergedBilingual ? (
                        <button
                          ref={zhAnchorRef}
                          type="button"
                          onMouseEnter={() =>
                            dispatch({ type: "HOVER_CONCEPT", conceptId: "c1" })
                          }
                          onMouseLeave={() =>
                            dispatch({ type: "HOVER_CONCEPT", conceptId: null })
                          }
                          onFocus={() =>
                            dispatch({ type: "HOVER_CONCEPT", conceptId: "c1" })
                          }
                          onBlur={() => dispatch({ type: "HOVER_CONCEPT", conceptId: null })}
                          onClick={() => dispatch({ type: "TOGGLE_PIN", conceptId: "c1" })}
                          style={phraseStyle(color1, true, c1Emphasized)}
                          className="inline cursor-pointer rounded-[4px] px-1 py-0.5 text-left font-medium text-[var(--gs-ink-1)] transition-colors duration-150"
                        >
                          工具性趋同
                        </button>
                      ) : (
                        <span>工具性趋同</span>
                      )}
                      。
                    </p>
                  </>
                )}
              </div>

              {/* Block 2: Newest sentence anchoring at mid-center in Step 04 Focus */}
              {scene.inFocusStage && (
                <div
                  className="mt-5 border-t border-[var(--gs-border-subtle)] pt-4 text-[19px] leading-[1.75] tracking-[-0.008em] text-[var(--gs-ink-1)] transition-opacity duration-200 sm:text-[20px]"
                  style={{ opacity: c2Softened ? 0.55 : 1 }}
                >
                  <p>
                    To keep systems auditable, researchers study{" "}
                    {scene.showSecondConcept ? (
                      <button
                        ref={secondAnchorRef}
                        type="button"
                        onMouseEnter={() =>
                          dispatch({ type: "HOVER_CONCEPT", conceptId: "c2" })
                        }
                        onMouseLeave={() =>
                          dispatch({ type: "HOVER_CONCEPT", conceptId: null })
                        }
                        onFocus={() =>
                          dispatch({ type: "HOVER_CONCEPT", conceptId: "c2" })
                        }
                        onBlur={() => dispatch({ type: "HOVER_CONCEPT", conceptId: null })}
                        onClick={() => dispatch({ type: "TOGGLE_PIN", conceptId: "c2" })}
                        style={phraseStyle(color2, true, c2Emphasized)}
                        className="inline cursor-pointer rounded-[4px] px-1 py-0.5 text-left font-medium text-[var(--gs-ink-1)] transition-colors duration-150"
                      >
                        mechanistic interpretability
                      </button>
                    ) : (
                      <span>mechanistic interpretability</span>
                    )}
                    .
                  </p>
                </div>
              )}

              {/* Subtle simulated waveform during Step 01 Listen */}
              {scene.step === "listen" && (
                <div
                  aria-hidden="true"
                  className="mt-7 flex h-7 items-center gap-[3px] opacity-65"
                >
                  {WAVE_BAR_WEIGHTS.map((weight, i) => {
                    const phase = state.elapsedMs / 190 + i * 0.6;
                    const liveAmp = state.playing
                      ? 0.35 + 0.65 * Math.abs(Math.sin(phase))
                      : 0.5;
                    const hPct = Math.max(16, Math.round(weight * liveAmp * 100));
                    return (
                      <span
                        key={i}
                        className="w-[2.5px] rounded-full bg-[var(--gs-ink-2)]"
                        style={{ height: `${hPct}%` }}
                      />
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Margin: Real Bilingual Gloss Callout Cards */}
            <div className="flex flex-col justify-center gap-3.5">
              {scene.mergedBilingual && (
                <button
                  ref={card1Ref}
                  type="button"
                  onMouseEnter={() => dispatch({ type: "HOVER_CONCEPT", conceptId: "c1" })}
                  onMouseLeave={() => dispatch({ type: "HOVER_CONCEPT", conceptId: null })}
                  onFocus={() => dispatch({ type: "HOVER_CONCEPT", conceptId: "c1" })}
                  onBlur={() => dispatch({ type: "HOVER_CONCEPT", conceptId: null })}
                  onClick={() => dispatch({ type: "TOGGLE_PIN", conceptId: "c1" })}
                  aria-pressed={state.pinnedConcept === "c1"}
                  style={{
                    opacity: c1Softened ? 0.56 : 1,
                    borderColor: c1Emphasized ? color1.ring : "var(--gs-border)",
                    boxShadow: c1Emphasized
                      ? `0 0 0 1px ${color1.ring}, var(--gs-shadow-sm)`
                      : c1Softened
                        ? "none"
                        : "var(--gs-shadow-xs)",
                  }}
                  className={`w-full cursor-pointer rounded-[var(--gs-radius-card)] border p-4 text-left transition-[opacity,background-color,border-color,box-shadow] duration-200 ${
                    c1Softened && !c1Emphasized
                      ? "bg-[var(--gs-surface-subtle)]"
                      : "bg-[var(--gs-surface)]"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[5px] px-1 font-mono-tabular text-[11px] font-semibold"
                      style={{ backgroundColor: color1.bg, color: color1.dot }}
                    >
                      01
                    </span>
                    <div className="min-w-0">
                      <div className="text-[15px] font-semibold leading-[1.35] text-[var(--gs-ink-1)]">
                        Instrumental convergence
                      </div>
                      <div className="mt-0.5 text-[13px] text-[var(--gs-ink-muted)]">
                        工具性趋同
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 space-y-1.5 text-[13.5px] leading-[1.52] text-[var(--gs-ink-2)]">
                    <p>Agents with different goals pursue the same intermediate steps.</p>
                    <p className="text-[var(--gs-ink-muted)]">
                      目标不同的智能体，往往会采取相同的中间行动。
                    </p>
                  </div>
                </button>
              )}

              {scene.showSecondConcept && (
                <button
                  ref={card2Ref}
                  type="button"
                  onMouseEnter={() => dispatch({ type: "HOVER_CONCEPT", conceptId: "c2" })}
                  onMouseLeave={() => dispatch({ type: "HOVER_CONCEPT", conceptId: null })}
                  onFocus={() => dispatch({ type: "HOVER_CONCEPT", conceptId: "c2" })}
                  onBlur={() => dispatch({ type: "HOVER_CONCEPT", conceptId: null })}
                  onClick={() => dispatch({ type: "TOGGLE_PIN", conceptId: "c2" })}
                  aria-pressed={state.pinnedConcept === "c2"}
                  style={{
                    opacity: c2Softened ? 0.56 : 1,
                    borderColor: c2Emphasized ? color2.ring : "var(--gs-border)",
                    boxShadow: c2Emphasized
                      ? `0 0 0 1px ${color2.ring}, var(--gs-shadow-sm)`
                      : "var(--gs-shadow-sm)",
                  }}
                  className="w-full cursor-pointer rounded-[var(--gs-radius-card)] border bg-[var(--gs-surface)] p-4 text-left transition-[opacity,border-color,box-shadow] duration-200"
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[5px] px-1 font-mono-tabular text-[11px] font-semibold"
                      style={{ backgroundColor: color2.bg, color: color2.dot }}
                    >
                      02
                    </span>
                    <div className="min-w-0">
                      <div className="text-[15px] font-semibold leading-[1.35] text-[var(--gs-ink-1)]">
                        Mechanistic interpretability
                      </div>
                      <div className="mt-0.5 text-[13px] text-[var(--gs-ink-muted)]">
                        机制可解释性
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 space-y-1.5 text-[13.5px] leading-[1.52] text-[var(--gs-ink-2)]">
                    <p>Reverse-engineering neural weights into human-readable circuits.</p>
                    <p className="text-[var(--gs-ink-muted)]">
                      逆向解析神经网络内部回路，还原人类可理解的计算机制。
                    </p>
                  </div>
                </button>
              )}

              {!scene.mergedBilingual && (
                <div className="hidden rounded-[var(--gs-radius-card)] border border-dashed border-[var(--gs-border)] px-4 py-5 text-center md:block">
                  <p className="text-[12.5px] text-[var(--gs-ink-muted)]">
                    {scene.step === "listen"
                      ? "Listening for unfamiliar concepts…"
                      : scene.step === "context"
                        ? "Evaluating phrases across both context windows…"
                        : "Repairing provisional ASR phrasing…"}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Single crisp step caption (≥13px) */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <p className="text-[14px] font-medium text-[var(--gs-ink-1)]">{stepMeta.caption}</p>
          <span className="font-mono-tabular text-[11px] text-[var(--gs-ink-3)]">
            Use ← → keys to step
          </span>
        </div>
      </div>
    </ModalShell>
  );
}
