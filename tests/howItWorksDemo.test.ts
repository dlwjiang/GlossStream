import { describe, expect, it } from "vitest";
import {
  createInitialDemoState,
  DEMO_STEPS,
  DEMO_TOTAL_MS,
  demoReducer,
  deriveDemoScene,
  stepForElapsedMs,
} from "../src/lib/howItWorksDemo";

describe("howItWorksDemo state machine", () => {
  it("initializes playing at step 01 by default and paused at settled step 04 for reduced motion", () => {
    const normal = createInitialDemoState(false);
    expect(normal.step).toBe("listen");
    expect(normal.playing).toBe(true);
    expect(normal.elapsedMs).toBeGreaterThan(0);
    expect(stepForElapsedMs(normal.elapsedMs)).toBe("listen");

    const reduced = createInitialDemoState(true);
    expect(reduced.step).toBe("focus");
    expect(reduced.playing).toBe(false);
    expect(reduced.elapsedMs).toBe(DEMO_TOTAL_MS);
    const scene = deriveDemoScene(reduced.elapsedMs);
    expect(scene.inFocusStage).toBe(true);
    expect(scene.repaired).toBe(true);
    expect(scene.mergedBilingual).toBe(true);
    expect(scene.showSecondConcept).toBe(true);
  });

  it("advances cleanly across all four steps via TICK and stops at DEMO_TOTAL_MS", () => {
    let state = createInitialDemoState(false);
    state = demoReducer(state, { type: "TICK", deltaMs: 2200 });
    expect(state.step).toBe("context");
    expect(state.playing).toBe(true);

    state = demoReducer(state, { type: "TICK", deltaMs: 3000 });
    expect(state.step).toBe("merge");
    expect(state.playing).toBe(true);

    state = demoReducer(state, { type: "TICK", deltaMs: 4000 });
    expect(state.step).toBe("focus");
    expect(state.playing).toBe(true);

    state = demoReducer(state, { type: "TICK", deltaMs: 5000 });
    expect(state.elapsedMs).toBe(DEMO_TOTAL_MS);
    expect(state.step).toBe("focus");
    expect(state.playing).toBe(false);

    // Subsequent ticks while paused are no-ops
    const afterPausedTick = demoReducer(state, { type: "TICK", deltaMs: 1000 });
    expect(afterPausedTick).toBe(state);
  });

  it("keeps stepForElapsedMs(state.elapsedMs) === state.step when jumping to every step", () => {
    const start = createInitialDemoState(false);
    for (const meta of DEMO_STEPS) {
      const next = demoReducer(start, { type: "SELECT_STEP", step: meta.id });
      expect(next.step).toBe(meta.id);
      expect(next.playing).toBe(false);
      expect(stepForElapsedMs(next.elapsedMs)).toBe(meta.id);
      const scene = deriveDemoScene(next.elapsedMs);
      expect(scene.step).toBe(meta.id);
    }
  });

  it("exposes expected visual milestones at each settled step", () => {
    const start = createInitialDemoState(false);

    const listenState = demoReducer(start, { type: "SELECT_STEP", step: "listen" });
    const listenScene = deriveDemoScene(listenState.elapsedMs);
    expect(listenScene.listenRevealRatio).toBe(1);
    expect(listenScene.showContextWindows).toBe(false);
    expect(listenScene.repaired).toBe(false);

    const contextState = demoReducer(start, { type: "SELECT_STEP", step: "context" });
    const contextScene = deriveDemoScene(contextState.elapsedMs);
    expect(contextScene.showContextWindows).toBe(true);
    expect(contextScene.showWindowB).toBe(true);
    expect(contextScene.repaired).toBe(false);

    // Mid-step 03 shows the ASR slip ("conversion") before repair
    const preRepairScene = deriveDemoScene(5800);
    expect(preRepairScene.step).toBe("merge");
    expect(preRepairScene.showAsrSlip).toBe(true);
    expect(preRepairScene.repaired).toBe(false);

    const mergeState = demoReducer(start, { type: "SELECT_STEP", step: "merge" });
    const mergeScene = deriveDemoScene(mergeState.elapsedMs);
    expect(mergeScene.showAsrSlip).toBe(false);
    expect(mergeScene.repaired).toBe(true);
    expect(mergeScene.mergedBilingual).toBe(true);
    expect(mergeScene.inFocusStage).toBe(false);

    const focusState = demoReducer(start, { type: "SELECT_STEP", step: "focus" });
    const focusScene = deriveDemoScene(focusState.elapsedMs);
    expect(focusScene.inFocusStage).toBe(true);
    expect(focusScene.showSecondConcept).toBe(true);
  });

  it("clamps STEP_BY at boundaries and supports TOGGLE_PLAY, REPLAY, hover, and pin", () => {
    let state = createInitialDemoState(false);
    state = demoReducer(state, { type: "STEP_BY", delta: -1 });
    expect(state.step).toBe("listen");
    expect(state.playing).toBe(false);

    state = demoReducer(state, { type: "STEP_BY", delta: 1 });
    expect(state.step).toBe("context");
    state = demoReducer(state, { type: "STEP_BY", delta: 1 });
    expect(state.step).toBe("merge");
    state = demoReducer(state, { type: "STEP_BY", delta: 1 });
    expect(state.step).toBe("focus");
    state = demoReducer(state, { type: "STEP_BY", delta: 1 });
    expect(state.step).toBe("focus");

    // Hover and pin toggles
    state = demoReducer(state, { type: "HOVER_CONCEPT", conceptId: "c1" });
    expect(state.hoveredConcept).toBe("c1");
    state = demoReducer(state, { type: "TOGGLE_PIN", conceptId: "c1" });
    expect(state.pinnedConcept).toBe("c1");
    state = demoReducer(state, { type: "TOGGLE_PIN", conceptId: "c1" });
    expect(state.pinnedConcept).toBeNull();

    // TOGGLE_PLAY at finished end restarts from listen
    state = demoReducer(state, { type: "TOGGLE_PLAY" });
    expect(state.step).toBe("listen");
    expect(state.playing).toBe(true);
    expect(state.elapsedMs).toBe(350);

    // Pause then REPLAY
    state = demoReducer(state, { type: "TOGGLE_PLAY" });
    expect(state.playing).toBe(false);
    state = demoReducer(state, { type: "REPLAY" });
    expect(state.step).toBe("listen");
    expect(state.playing).toBe(true);
    expect(state.hoveredConcept).toBeNull();
    expect(state.pinnedConcept).toBeNull();
  });
});
