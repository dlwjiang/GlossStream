import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  computeLiveBarTarget,
  createMicrophoneReader,
  LiveWaveformBar,
  normalizeAudioLevel,
  type LiveAudioSignal,
} from "../src/components/LiveWaveformBar";

const empty: LiveAudioSignal = { analyser: null, rms: 0, isSpeaking: false };

describe("Persistent microphone feedback", () => {
  it("renders for active microphones in both listening and room views", () => {
    const signalRef = { current: empty };
    for (const room of [false, true]) {
      const render = (isActive: boolean) => renderToStaticMarkup(
        createElement(LiveWaveformBar, { signalRef, isActive, room }),
      );
      expect(render(true)).toContain("<canvas");
      expect(render(false)).toBe("");
    }
  });

  it("reads real Web Speech tap audio without transcription or provider callbacks", () => {
    const read = createMicrophoneReader();
    let samples = [0.25, -0.25, 0.25, -0.25];
    const analyser = {
      context: { state: "running" },
      fftSize: samples.length,
      getFloatTimeDomainData: (out: Float32Array) => out.set(samples),
    } as unknown as AnalyserNode;
    expect(read({ ...empty, analyser }, 100)).toBeCloseTo(0.25);
    samples = samples.map(() => 0);
    expect(read({ ...empty, analyser, isSpeaking: true }, 140)).toBe(0);
  });

  it("centers unsigned browser samples at 128", () => {
    const read = createMicrophoneReader();
    const analyser = {
      context: { state: "running" },
      fftSize: 2,
      getByteTimeDomainData: (out: Uint8Array) => out.set([96, 160]),
    } as unknown as AnalyserNode;
    expect(read({ ...empty, analyser }, 100)).toBeCloseTo(0.25);
  });

  it("falls back to fresh provider frames if the tap is suspended or closes", () => {
    const read = createMicrophoneReader();
    for (const state of ["suspended", "closed", "running"]) {
      const analyser = {
        context: { state },
        fftSize: 2,
        getFloatTimeDomainData() { throw new Error("tap lost"); },
      } as unknown as AnalyserNode;
      const frame = { ...empty, analyser, rms: 0.06, rmsAt: 100 };
      expect(read(frame, 250)).toBe(0.06);
      expect(read(frame, 680)).toBeNull();
    }
  });

  it("distinguishes measured silence from missing or invalid input", () => {
    const read = createMicrophoneReader();
    expect(read({ ...empty, isSpeaking: true }, 100)).toBeNull();
    expect(read({ ...empty, rmsAt: 90 }, 100)).toBe(0);
    expect(read({ ...empty, rms: 0.12, rmsAt: 90 }, 100)).toBe(0.12);
    expect(read({ ...empty, rms: NaN, rmsAt: 90 }, 100)).toBeNull();
    expect(read({ ...empty, rms: -1, rmsAt: 90 }, 100)).toBeNull();
  });

  it("keeps the silent guide still even if voice flags or time change", () => {
    expect(normalizeAudioLevel(0)).toBe(0);
    const quiet = { liveAmp: 0, delayedAmp: 0, distFromHead: 0 };
    expect(computeLiveBarTarget({ ...quiet, isVoiced: true, phaseRad: 9 }))
      .toBe(computeLiveBarTarget({ ...quiet, isVoiced: false, phaseRad: 0 }));
    expect(computeLiveBarTarget({ ...quiet, liveAmp: 0.8 })).toBe(0.8);
    expect(computeLiveBarTarget({ ...quiet, liveAmp: 0.8, distFromHead: 10 }))
      .toBe(computeLiveBarTarget(quiet));
  });
});
