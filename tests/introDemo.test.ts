import { describe, expect, it, vi } from "vitest";
import { buildDemo, buildLongTechDemo, DemoTalkStreamer } from "../src/lib/demoFixtures";
import { demoRecap } from "../src/lib/demoRecaps";
import { CueScheduler } from "../src/lib/listener";
import { buildHelpContext } from "../src/lib/listenerHelp";
import type { GlossEntry, Utterance } from "../src/types";

it("keeps the original technical demo available", () => {
  expect(buildDemo("long", 123)).toEqual(buildLongTechDemo(123));
});

for (const script of ["intro-en", "intro-zh"] as const) {
  describe(script, () => {
    const { utterances, glosses } = buildDemo(script, 0);

    it("pairs the listener’s spoken language with bilingual help and optional notes", () => {
      expect(utterances).toHaveLength(3);
      expect(glosses.some(g => !g.cue)).toBe(true);
      for (const { text, spans } of utterances) {
        expect(/\p{Script=Han}/u.test(text)).toBe(script === "intro-zh");
        for (const span of spans) expect(text.slice(span.start, span.end)).toBe(span.phrase);
      }
      for (const { cue, gloss } of glosses) {
        expect(gloss).toMatch(/^EN: .+\n中文: .+/);
        if (!cue) continue;
        expect(cue.en.split(/\s+/).length).toBeGreaterThanOrEqual(5);
        expect(cue.en.split(/\s+/).length).toBeLessThanOrEqual(8);
        expect([...cue.zh].length).toBeLessThanOrEqual(18);
      }
    });

    it("updates the recap only when a sentence completes", () => {
      const previous: Utterance[] = [];
      let last: ReturnType<typeof demoRecap>;
      for (const utterance of utterances) {
        for (const stop of utterance.text.matchAll(/[。！？.?!]/g)) {
          const recapAt = (end: number) => demoRecap(buildHelpContext([
            ...previous, { ...utterance, text: utterance.text.slice(0, end), isPartial: true },
          ]));
          expect(recapAt(stop.index!)).toEqual(last);
          const recap = recapAt(stop.index! + 1);
          expect(recap?.en).toMatch(/[a-z]/i);
          expect(recap?.zh).toMatch(/\p{Script=Han}/u);
          expect(recap).not.toEqual(last);
          last = recap;
        }
        previous.push(utterance);
      }
      const first = utterances[0].text.match(/^.*?[.。]/)![0];
      expect(demoRecap(first)?.en).not.toMatch(/eleven|average|hundred|five/);
      expect(demoRecap(first)?.zh).not.toMatch(/十一|平均|一百|五秒/);
    });

    it("presents three spaced cues at the default frequency and exposes only heard speech", () => {
      vi.useFakeTimers();
      vi.setSystemTime(0);
      const player = new DemoTalkStreamer();
      const scheduler = new CueScheduler();
      const speech = new Map<string, Utterance>();
      const notes: GlossEntry[] = [];
      const shown = new Map<string, number>();
      let duration = 0;
      function update() {
        const cue = scheduler.update([...speech.values()], notes, "balanced", false, Date.now());
        if (cue) shown.set(cue.cue.kind, cue.shownAt);
      }
      try {
        player.start({
          onUtteranceUpdate: u => {
            speech.set(u.id, u);
            update();
          },
          onTermCaught: (id, span, entry) => {
            expect(entry.context).toBe(speech.get(id)?.text);
            expect(entry.context.slice(span.start, span.end)).toBe(entry.phrase);
            notes.unshift(entry);
            update();
          },
          onGlossDelta: vi.fn(),
          onGlossDone: vi.fn(),
          onComplete: () => { duration = Date.now(); },
        }, 0, script);
        vi.runAllTimers();
        expect([...shown.keys()]).toEqual(["meaning", "reference", "significance"]);
        const [first, second, third] = shown.values();
        expect(first).toBeLessThanOrEqual(5_000);
        expect(second - first).toBeGreaterThanOrEqual(12_000);
        expect(third - second).toBeGreaterThanOrEqual(12_000);
        expect(duration).toBeGreaterThanOrEqual(40_000);
        expect(duration).toBeLessThanOrEqual(50_000);
      } finally {
        player.stop();
        vi.useRealTimers();
      }
    });
  });
}
