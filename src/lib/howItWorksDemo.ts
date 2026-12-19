export type DemoStepId = "listen" | "context" | "merge" | "focus";

export interface DemoStepMeta {
  id: DemoStepId;
  index: string;
  label: string;
  startMs: number;
  endMs: number;
  caption: string;
}

export const DEMO_STEPS: readonly DemoStepMeta[] = [
  {
    id: "listen",
    index: "01",
    label: "Listen",
    startMs: 0,
    endMs: 2600,
    caption: "English and 中文 appear continuously as you speak.",
  },
  {
    id: "context",
    index: "02",
    label: "Context",
    startMs: 2600,
    endMs: 5400,
    caption: "Overlapping context windows read full thoughts and skip everyday filler.",
  },
  {
    id: "merge",
    index: "03",
    label: "Merge & repair",
    startMs: 5400,
    endMs: 8800,
    caption: "Misheard words repair in place — and both languages converge into one card.",
  },
  {
    id: "focus",
    index: "04",
    label: "Focus",
    startMs: 8800,
    endMs: 12000,
    caption: "The latest thought anchors at mid-center. Hover or click any earlier note to bring it back.",
  },
] as const;

export const DEMO_TOTAL_MS = DEMO_STEPS[DEMO_STEPS.length - 1].endMs;

export interface DemoState {
  step: DemoStepId;
  playing: boolean;
  elapsedMs: number;
  hoveredConcept: string | null;
  pinnedConcept: string | null;
}

export type DemoAction =
  | { type: "TICK"; deltaMs: number }
  | { type: "SELECT_STEP"; step: DemoStepId }
  | { type: "STEP_BY"; delta: -1 | 1 }
  | { type: "TOGGLE_PLAY" }
  | { type: "REPLAY" }
  | { type: "RESET_OPEN"; reducedMotion: boolean }
  | { type: "HOVER_CONCEPT"; conceptId: string | null }
  | { type: "TOGGLE_PIN"; conceptId: string };

export function stepForElapsedMs(elapsedMs: number): DemoStepId {
  const clamped = Math.max(0, Math.min(DEMO_TOTAL_MS, elapsedMs));
  for (let i = DEMO_STEPS.length - 1; i >= 0; i--) {
    if (clamped >= DEMO_STEPS[i].startMs) {
      return DEMO_STEPS[i].id;
    }
  }
  return "listen";
}

export function getStepMeta(step: DemoStepId): DemoStepMeta {
  return DEMO_STEPS.find((s) => s.id === step) ?? DEMO_STEPS[0];
}

export function getStepIndex(step: DemoStepId): number {
  const idx = DEMO_STEPS.findIndex((s) => s.id === step);
  return idx >= 0 ? idx : 0;
}

function settledElapsedForStep(meta: DemoStepMeta): number {
  return meta.id === "focus" ? DEMO_TOTAL_MS : Math.max(meta.startMs, meta.endMs - 1);
}

export function createInitialDemoState(reducedMotion = false): DemoState {
  if (reducedMotion) {
    return {
      step: "focus",
      playing: false,
      elapsedMs: DEMO_TOTAL_MS,
      hoveredConcept: null,
      pinnedConcept: null,
    };
  }
  return {
    step: "listen",
    playing: true,
    // Start slightly into step 01 so the modal opens with meaningful speech visible immediately
    elapsedMs: 650,
    hoveredConcept: null,
    pinnedConcept: null,
  };
}

export function demoReducer(state: DemoState, action: DemoAction): DemoState {
  switch (action.type) {
    case "RESET_OPEN":
      return createInitialDemoState(action.reducedMotion);

    case "TICK": {
      if (!state.playing) return state;
      const nextElapsed = Math.min(DEMO_TOTAL_MS, state.elapsedMs + Math.max(0, action.deltaMs));
      const finished = nextElapsed >= DEMO_TOTAL_MS;
      return {
        ...state,
        elapsedMs: nextElapsed,
        step: stepForElapsedMs(nextElapsed),
        playing: !finished,
      };
    }

    case "SELECT_STEP": {
      const meta = getStepMeta(action.step);
      // Jumping directly to a step lands at its complete visual state (staying strictly inside that step's window) and pauses
      return {
        ...state,
        step: meta.id,
        elapsedMs: settledElapsedForStep(meta),
        playing: false,
      };
    }

    case "STEP_BY": {
      const idx = getStepIndex(state.step);
      const nextIdx = Math.max(0, Math.min(DEMO_STEPS.length - 1, idx + action.delta));
      const meta = DEMO_STEPS[nextIdx];
      return {
        ...state,
        step: meta.id,
        elapsedMs: settledElapsedForStep(meta),
        playing: false,
      };
    }

    case "TOGGLE_PLAY": {
      if (!state.playing && state.elapsedMs >= DEMO_TOTAL_MS) {
        return {
          ...state,
          step: "listen",
          elapsedMs: 350,
          playing: true,
          pinnedConcept: null,
        };
      }
      return {
        ...state,
        playing: !state.playing,
      };
    }

    case "REPLAY":
      return {
        step: "listen",
        playing: true,
        elapsedMs: 350,
        hoveredConcept: null,
        pinnedConcept: null,
      };

    case "HOVER_CONCEPT":
      return {
        ...state,
        hoveredConcept: action.conceptId,
      };

    case "TOGGLE_PIN":
      return {
        ...state,
        pinnedConcept: state.pinnedConcept === action.conceptId ? null : action.conceptId,
      };

    default:
      return state;
  }
}

export interface DemoSceneSnapshot {
  step: DemoStepId;
  stepIndex: number;
  /** 0..1 progress within the current step */
  stepProgress: number;
  /** How many tokens of lines 1..3 are visible during Listen */
  listenRevealRatio: number;
  /** Whether overlapping context windows A & B are visible */
  showContextWindows: boolean;
  /** Whether Window B has emerged over shared overlap */
  showWindowB: boolean;
  /** Whether the ASR slip ("conversion") is currently highlighted before repair */
  showAsrSlip: boolean;
  /** Whether "conversion" has repaired in-place to "convergence" */
  repaired: boolean;
  /** Whether both English & 中文 phrases share one color + converge into Card 01 */
  mergedBilingual: boolean;
  /** Whether the miniature has transitioned into the live focal horizon stage */
  inFocusStage: boolean;
  /** Whether the second live concept ("mechanistic interpretability") has arrived at mid-center */
  showSecondConcept: boolean;
}

export function deriveDemoScene(elapsedMs: number): DemoSceneSnapshot {
  const step = stepForElapsedMs(elapsedMs);
  const meta = getStepMeta(step);
  const span = Math.max(1, meta.endMs - meta.startMs);
  const stepProgress = Math.max(0, Math.min(1, (elapsedMs - meta.startMs) / span));

  const listenRevealRatio = elapsedMs < 2600 ? Math.max(0.24, Math.min(1, elapsedMs / 2250)) : 1;
  const showContextWindows = step === "context";
  const showWindowB = step === "context" && elapsedMs >= 3400;
  const showAsrSlip = step === "merge" && elapsedMs < 6550;
  const repaired = elapsedMs >= 6550;
  const mergedBilingual = elapsedMs >= 7150;
  const inFocusStage = step === "focus";
  const showSecondConcept = step === "focus" && elapsedMs >= 9450;

  return {
    step,
    stepIndex: getStepIndex(step),
    stepProgress,
    listenRevealRatio,
    showContextWindows,
    showWindowB,
    showAsrSlip,
    repaired,
    mergedBilingual,
    inFocusStage,
    showSecondConcept,
  };
}
