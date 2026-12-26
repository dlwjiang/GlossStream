import { beforeAll, describe, expect, it, vi } from "vitest";
import { DemoTalkStreamer } from "../src/lib/demoFixtures";
import { CueScheduler, type PresentedCue } from "../src/lib/listener";
import type { CueFrequency, GlossEntry, Utterance } from "../src/types";

interface Frame {
  at: number;
  speech: Utterance[];
  notes: GlossEntry[];
  offered?: string;
}

// Record one run, including every detail delta. The demo's createdAt values
// predate playback, so capture arrival times from the actual timer callbacks.
function recordTalk(): Frame[] {
  vi.useFakeTimers();
  const demo = new DemoTalkStreamer();
  const frames: Frame[] = [];
  let speech: Utterance[] = [];
  let notes: GlossEntry[] = [];
  const record = (offered?: string) => {
    frames.push({ at: Date.now(), speech, notes, offered });
  };
  try {
    demo.start({
      onUtteranceUpdate(u) {
        speech = [...speech.filter((old) => old.id !== u.id), u];
        record();
      },
      onTermCaught(_id, _span, entry) {
        notes = [entry, ...notes.filter((old) => old.id !== entry.id)];
        record(entry.cue ? entry.id : undefined);
      },
      onGlossDelta(id, gloss) {
        notes = notes.map((n) => n.id === id ? { ...n, gloss } : n);
        record();
      },
      onGlossDone(id) {
        notes = notes.map((n) => n.id === id ? { ...n, status: "done" } : n);
        record();
      },
      onComplete: record,
    });
    vi.runAllTimers();
    expect(demo.isRunning).toBe(false);
    return frames;
  } finally {
    demo.stop();
    vi.useRealTimers();
  }
}

describe("Full listening demo replay", () => {
  let frames: Frame[];
  beforeAll(() => {
    frames = recordTalk();
  });

  const rates: { rate: CueFrequency; minGap: number; min: number; max: number }[] = [
    { rate: "essential", minGap: 20_000, min: 12, max: 21 },
    { rate: "balanced", minGap: 12_000, min: 22, max: 25 },
    { rate: "frequent", minGap: 5_000, min: 22, max: 25 },
    { rate: "off", minGap: 0, min: 0, max: 0 },
  ];

  it.each(rates)("paces $rate cues over 25 passages and retains the full notes", ({ rate, minGap, min, max }) => {
    const scheduler = new CueScheduler();
    const shown: PresentedCue[] = [];
    for (const f of frames) {
      const current = scheduler.update(f.speech, f.notes, rate, false, f.at);
      if (!current || current.id === shown.at(-1)?.id) continue;
      expect(current.id).toBe(f.offered);
      expect(current.shownAt).toBe(f.at);
      if (shown.length) expect(current.shownAt - shown.at(-1)!.shownAt).toBeGreaterThanOrEqual(minGap);
      shown.push(current);
    }
    const last = frames.at(-1)!;
    expect(last.speech).toHaveLength(25);
    expect(last.notes.filter((n) => n.status === "done")).toHaveLength(97);
    const duration = last.at - frames[0].at;
    expect(duration).toBeGreaterThan(6 * 60_000);
    expect(duration).toBeLessThan(12 * 60_000);
    expect(shown.length).toBeGreaterThanOrEqual(min);
    expect(shown.length).toBeLessThanOrEqual(max);
    expect(new Set(shown.map((c) => c.id)).size).toBe(shown.length);
    expect(scheduler.stats).toMatchObject({ shown: shown.length, skipped: 25 - shown.length });
  });

  it.each(["holding a note", "switching cues off"])("discards arrivals while %s and resumes on fresh speech", (mode) => {
    const scheduler = new CueScheduler();
    const [first, second, third, fourth] = frames.filter((f) => f.offered);
    const rate = mode === "holding a note" ? "frequent" : "off";
    const held = mode === "holding a note";
    for (const f of frames) {
      if (f.at > fourth.at) break;
      const muted = f.at > first.at && f.at <= third.at;
      const current = scheduler.update(f.speech, f.notes, muted ? rate : "frequent", muted && held, f.at);
      if (f === first || f === fourth) expect(current?.id).toBe(f.offered);
      if (f === second || f === third) expect(current).toBeNull();
      if (f === third) {
        // Resume immediately while the skipped quote is still fresh and visible.
        expect(scheduler.update(f.speech, f.notes, "frequent", false, f.at)).toBeNull();
      }
    }
    expect(scheduler.stats).toMatchObject({ shown: 2, skipped: 2 });
  });
});
