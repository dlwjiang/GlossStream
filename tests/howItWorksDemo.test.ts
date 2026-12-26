import { describe, expect, it } from "vitest";
import { DEMO_STEPS, INITIAL_DEMO_STATE, demoExample, demoReducer } from "../src/lib/howItWorksDemo";

describe("self-paced listening walkthrough", () => {
  it("starts from speech alone and advances only on request", () => {
    let state = INITIAL_DEMO_STATE;
    expect(demoExample(state)).toBeUndefined();
    for (const step of DEMO_STEPS) {
      expect(state.step).toBe(step.id);
      state = demoReducer(state, { type: "NEXT" });
    }
    expect(state).toEqual(INITIAL_DEMO_STATE);
  });

  it("keeps the quick cue shorter than the note in each language", () => {
    const glance = demoExample({ step: "glance", simpler: false })!;
    const note = demoExample({ step: "hold", simpler: false })!;
    expect(glance.en.split(" ").length).toBeLessThanOrEqual(8);
    expect(glance.zh.length).toBeLessThanOrEqual(18);
    expect(glance.en.length).toBeLessThan(note.en.length);
    expect(glance.zh.length).toBeLessThan(note.zh.length);
  });

  it("lets people ask for a recap directly without going through the definition", () => {
    const state = demoReducer(INITIAL_DEMO_STATE, { type: "SELECT", step: "recap" });
    expect(demoExample(state)!.en).toContain("give up");
    expect(demoExample(state)!.zh).toContain("放弃");
  });

  it("only simplifies held explanations and keeps the full note recoverable", () => {
    expect(demoReducer(INITIAL_DEMO_STATE, { type: "SIMPLER" })).toBe(INITIAL_DEMO_STATE);
    const held = demoReducer(INITIAL_DEMO_STATE, { type: "SELECT", step: "hold" });
    const simple = demoReducer(held, { type: "SIMPLER" });
    expect(demoExample(simple)!.en.length).toBeLessThan(demoExample(held)!.en.length);
    expect(demoReducer(simple, { type: "SIMPLER" })).toEqual(held);
  });

  it("clears the simpler view when returning to live speech", () => {
    const state = demoReducer({ step: "hold", simpler: true }, { type: "SELECT", step: "listen" });
    expect(state).toEqual(INITIAL_DEMO_STATE);
  });
});
