import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { speechNodes } from "../src/components/ListeningStage";
import { CueScheduler, readNote } from "../src/lib/listener";
import { parseListeningPreferences } from "../src/lib/storage";
import type { GlossEntry, ListenerCue, Utterance } from "../src/types";

function turn(phrase = "latency", after = "", kind: ListenerCue["kind"] = "meaning") {
  const text = phrase + after;
  const speech: Utterance = {
    id: phrase, text, isPartial: false, domain: "tech", createdAt: 0,
    spans: [{ start: 0, end: phrase.length, phrase, conf: 1, depth: 0.6 }],
  };
  const note: GlossEntry = {
    id: phrase, key: phrase.toLowerCase(), phrase, utteranceId: speech.id,
    context: text, domain: "tech", depth: 0.6, level: "L1", lang: "AUTO",
    status: "done", provider: "mock", createdAt: 0, model: "sample",
    gloss: "EN: A delay\nZH: 延迟",
    cue: { kind, en: "The time before a response arrives.", zh: "响应前的等待时间。" },
  };
  return { speech, note };
}

describe("live listening", () => {
  it.each([["off", 0], ["essential", 3], ["balanced", 5], ["frequent", 12]] as const)(
    "limits a burst of 60 separate offers in one minute on %s", (frequency, expected) => {
      const scheduler = new CueScheduler();
      const transcript: Utterance[] = [];
      const notes: GlossEntry[] = [];
      for (let i = 0; i < 60; i++) {
        const { speech, note } = turn("phrase " + i);
        transcript.push(speech);
        notes.push(note);
        scheduler.update(transcript, notes, frequency, false, i * 1000);
      }
      expect(scheduler.stats).toMatchObject({ shown: expected, skipped: 60 - expected });
    },
  );

  it("lets the speaker take over a definition when a revised phrase explains itself", () => {
    const { speech, note } = turn();
    const s = new CueScheduler();
    expect(s.update([speech], [note], "balanced", false, 0)?.id).toBe(note.id);
    speech.text += ", which means the wait before a response arrives.";
    expect(s.update([speech], [note], "balanced", false, 500)).toBeNull();
  });

  it("chooses the central connection, and never queues the other arrivals", () => {
    const { speech, note } = turn();
    const next = turn("tail", "", "significance");
    const s = new CueScheduler();
    const turns = [speech, next.speech];
    const notes: GlossEntry[] = [{ ...note, salience: "central" }, { ...next.note, salience: "central" }];
    expect(s.update(turns, notes, "balanced", false, 0)?.id).toBe("tail");
    expect(s.update(turns, notes, "balanced", false, 8_999)?.id).toBe("tail");
    expect(s.update(turns, notes, "balanced", false, 9_000)).toBeNull();
    expect(s.update(turns, notes, "balanced", false, 14_000)).toBeNull();
    expect(s.stats).toMatchObject({ shown: 1, skipped: 1 });
  });

  it("keeps a proposed cue silent until it is confirmed, then retracts corrected text immediately", () => {
    const { speech, note } = turn();
    const s = new CueScheduler();
    expect(s.update([speech], [{ ...note, provisional: true }], "balanced", false, 0)).toBeNull();
    expect(s.update([speech], [note], "balanced", false, 300)?.id).toBe(note.id);
    expect(s.update([{ ...speech, text: "lateness" }], [note], "balanced", false, 301)).toBeNull();
    expect(s.stats.medianMs).toBe(300);
  });

  it("skips late arrivals after hundreds of interim revisions and times a corrected suffix separately", () => {
    const { speech, note } = turn();
    const s = new CueScheduler();
    for (let i = 0; i <= 200; i++) {
      s.update([{ ...speech, text: speech.text + ".".repeat(i) }], [], "balanced", false, 50 * i);
    }
    expect(s.update([speech], [note], "balanced", false, 10_100)).toBeNull();
    const corrected = turn("lateness");
    corrected.speech.id = corrected.note.utteranceId = speech.id;
    s.update([corrected.speech], [note], "balanced", false, 10_200);
    expect(s.update([corrected.speech], [corrected.note], "balanced", false, 10_500)?.id).toBe("lateness");
    expect(s.stats).toEqual({ shown: 1, skipped: 1, medianMs: 300, p90Ms: 300 });
  });

  it("measures from the last word of each phrase, respecting the minimum spacing", () => {
    const s = new CueScheduler();
    for (const [i, delay] of [100, 900, 500].entries()) {
      const { speech, note } = turn("concept " + i);
      const t = i * 15_000;
      s.update([{ ...speech, text: "concept" }], [], "balanced", false, t);
      s.update([speech], [], "balanced", false, t + 200);
      s.update([speech], [note], "balanced", false, t + 200 + delay);
    }
    expect(s.stats).toEqual({ shown: 3, skipped: 0, medianMs: 500, p90Ms: 900 });
  });

  it.each([", which means waiting.", "，也就是等待。", " — in other words, a delay."])(
    "doesn't repeat a speaker's own explanation %s", after => {
      const { speech, note } = turn("latency", after);
      expect(new CueScheduler().update([speech], [note], "frequent", false, 0)).toBeNull();
    },
  );

  it("never shows ungrounded, incidental or excess supporting definitions", () => {
    const { speech, note } = turn();
    const s = new CueScheduler();
    expect(s.update([{ ...speech, spans: [] }], [note], "frequent", false, 0)).toBeNull();
    expect(s.update([speech], [{ ...note, id: "b", salience: "incidental" }], "frequent", false, 0)).toBeNull();
    expect(s.update([speech], [{ ...note, id: "c", salience: "supporting" }], "essential", false, 0)).toBeNull();
  });

  it.each([true, false])("renders source glyphs exactly even with invalid spans, partial=%s", isPartial => {
    const { speech, note } = turn("INT4", " 增加了 3.5% — or did it?");
    speech.isPartial = isPartial;
    speech.spans.push({ ...speech.spans[0], start: 6, end: 10 });
    const nodes = (room: boolean, active?: string) =>
      renderToStaticMarkup(speechNodes(speech, new Map([[note.key, note]]), active, room, () => {}));
    const markup = nodes(false);
    expect(markup.replace(/<[^>]*>/g, "")).toBe(speech.text);
    expect(markup.match(/<button/g)).toHaveLength(1);
    expect(nodes(true)).toBe(speech.text);
    expect(nodes(true, note.key)).not.toContain("<button");
    expect(nodes(true, note.key)).toContain("is-current");
  });
});

describe("listener preferences", () => {
  it("keeps language and familiarity independent of frequency", () => {
    expect(parseListeningPreferences({})).toEqual({ view: "cards", frequency: "balanced", lang: "AUTO", level: "L1" });
    expect(parseListeningPreferences(null)).toMatchObject({ lang: "AUTO", view: "cards" });
    expect(parseListeningPreferences({ threshold: 0.68 })).toMatchObject({ frequency: "balanced" });
    expect(parseListeningPreferences({ v: 2, threshold: 0.58 })).toMatchObject({ frequency: "essential" });
    expect(parseListeningPreferences({ threshold: 0.56, lang: "AUTO" })).toEqual({
      frequency: "essential", lang: "AUTO", level: "L1", view: "cards",
    });
    expect(parseListeningPreferences({ level: "L3", frequency: "off", lang: "EN" })).toEqual({
      frequency: "off", level: "L3", lang: "EN", view: "focus",
    });
    expect(parseListeningPreferences({ view: "cards", frequency: "off", lang: "ZH" }))
      .toMatchObject({ view: "cards", lang: "ZH" });
  });

  it("never displays a half-written note or silently substitutes the wrong language", () => {
    const { note } = turn();
    expect(readNote(note, "ZH")).toEqual({ en: "", zh: "延迟" });
    expect(readNote({ ...note, status: "streaming" }, "AUTO")).toEqual({ en: "", zh: "" });
    expect(readNote({ ...note, gloss: "EN: A delay" }, "ZH")).toEqual({ en: "", zh: "" });
    expect(readNote({ ...note, gloss: "延迟" }, "EN")).toEqual({ en: "", zh: "" });
  });
});
