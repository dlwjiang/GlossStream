// A small, self-paced sample. No transport, transcript mutation or real saved notes.
export const DEMO_STEPS = [
  { id: "listen", label: "Listen", hint: "Follow the speaker. When something needs context, a short cue can appear just below the transcript." },
  { id: "glance", label: "Glance", hint: "Tap the cue or the underlined phrase to keep its explanation open. Choose Off to read at your own pace." },
  { id: "hold", label: "Read more", hint: "The talk continues while you read. Try Simpler for everyday language. Save keeps a note in this session. I know this hides it until you restore it from Known." },
  { id: "recap", label: "Catch up", hint: "Use Catch me up whenever you lose the thread, even if nothing is underlined. You can see the speaker’s words under Source transcript." },
] as const;

export type DemoStepId = typeof DEMO_STEPS[number]["id"];

export interface DemoState {
  step: DemoStepId;
  simpler: boolean;
}

export const INITIAL_DEMO_STATE: DemoState = { step: "listen", simpler: false };

type DemoAction =
  | { type: "SELECT"; step: DemoStepId }
  | { type: "NEXT" }
  | { type: "SIMPLER" };

export function demoReducer(state: DemoState, action: DemoAction): DemoState {
  switch (action.type) {
    case "SELECT":
      return { step: action.step, simpler: false };
    case "NEXT": {
      const index = DEMO_STEPS.findIndex(s => s.id === state.step);
      return { step: DEMO_STEPS[(index + 1) % DEMO_STEPS.length].id, simpler: false };
    }
    case "SIMPLER":
      return state.step === "hold" ? { ...state, simpler: !state.simpler } : state;
  }
}

export function demoExample({ step, simpler }: DemoState) {
  if (step === "listen") return;
  if (step === "recap") return {
    en: "Most orders were quick, but a few slow ones made customers give up.",
    zh: "大多数订单很快，但少数订单太慢，顾客就放弃了。",
  };
  if (step === "glance") return {
    en: "The average hides the slowest orders.",
    zh: "平均值掩盖了最慢的订单。",
  };
  return simpler ? {
    en: "How long the unluckiest customers wait.",
    zh: "等得最久的顾客要等多久。",
  } : {
    en: "Tail latency measures how long the slowest fraction of requests take, even when typical requests are fast.",
    zh: "尾延迟衡量最慢的那部分请求需要多长时间，即使大多数请求很快。",
  };
}
