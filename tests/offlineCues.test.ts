import { describe, expect, it, vi } from "vitest";
import {
  buildLongTechDemo,
  computeDemoChunkDelayMs,
  DemoTalkStreamer,
  splitBilingualTextIntoChunks,
} from "../src/lib/demoFixtures";
import { offlineCue } from "../src/lib/offlineCues";
import { extractTermsMock, offlineDefinition } from "../src/lib/providers/mock";
import { SIMULATED_TALKS } from "../src/lib/providers/simulator";
import type { ListenerCue } from "../src/types";

function expectBriefCue(cue: ListenerCue) {
  expect(cue.en).toMatch(/[a-z]/i);
  expect(cue.en.split(/\s+/).length).toBeLessThanOrEqual(8);
  expect(cue.zh).toMatch(/\p{Script=Han}/u);
  expect([...cue.zh].length).toBeLessThanOrEqual(18);
}

describe("offline listener cues", () => {
  it("matches complete detected phrases, keeping ambiguous words and unknown keys quiet", () => {
    expect(offlineCue("  KV   Cache ")).toEqual(offlineCue("kv cache"));
    expect(offlineCue("yield curve")?.kind).toBe("comparison");
    for (const phrase of ["yield", "cache", "hedge", "snack cache", "constructor", "__proto__"]) {
      expect(offlineCue(phrase)).toBeUndefined();
      expect(offlineDefinition(phrase)).toBeUndefined();
    }
  });

  it("has a short bilingual cue for every mock detection in the talk simulator", () => {
    for (const talk of SIMULATED_TALKS) {
      const spans = talk.utterances.flatMap((text) => extractTermsMock(text).spans);
      expect(spans.length).toBeGreaterThan(0);
      for (const { phrase } of spans) {
        const cue = offlineCue(phrase);
        expect(cue, phrase).toBeDefined();
        expectBriefCue(cue!);
      }
    }
  });

  it("reserves one cue per spoken passage and keeps other terms available as notes", () => {
    const { utterances, glosses } = buildLongTechDemo();
    for (const { id, text } of utterances) {
      const notes = glosses.filter((entry) => entry.utteranceId === id);
      const withCue = notes.filter((entry) => entry.cue);
      expect(withCue).toHaveLength(1);
      expectBriefCue(withCue[0].cue!);
      expect(text).toContain(withCue[0].phrase);
      expect(notes.length).toBeGreaterThan(withCue.length);
      const chunks = splitBilingualTextIntoChunks(text);
      const playbackMs = chunks.reduce(
        (sum, chunk, i) => sum + computeDemoChunkDelayMs(chunk, i), 0,
      );
      expect(playbackMs).toBeGreaterThanOrEqual(15_000);
      expect(playbackMs).toBeLessThanOrEqual(25_000);
    }
  });

  it("attaches only words already heard when a note arrives mid-sentence", () => {
    vi.useFakeTimers();
    const demo = new DemoTalkStreamer();
    let heard = "";
    const caught: string[] = [];
    try {
      demo.start({
        onUtteranceUpdate: (utterance) => { heard = utterance.text; },
        onTermCaught: (_id, span, entry) => {
          expect(entry.context).toBe(heard);
          expect(heard.slice(span.start, span.end)).toBe(entry.phrase);
          if (entry.cue) caught.push(entry.phrase);
        },
        onGlossDelta: vi.fn(),
        onGlossDone: vi.fn(),
        onComplete: vi.fn(),
      });
      vi.advanceTimersByTime(10_000);
      expect(caught).toEqual(["prefill"]);
      expect(heard).not.toContain("speculative decoding");
    } finally {
      demo.stop();
      vi.useRealTimers();
    }
  });
});
