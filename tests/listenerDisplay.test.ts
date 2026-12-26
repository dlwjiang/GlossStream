import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ListeningStage } from "../src/components/ListeningStage";
import { buildDemo } from "../src/lib/demoFixtures";
import { anchoredNotes, translatedTitle } from "../src/lib/listener";
import { DEFAULT_API_KEYS, DEFAULT_PIPELINE_CONFIG } from "../src/lib/storage";
import { DEFAULT_META_PROMPT } from "../src/types";

const intro = buildDemo("intro-en", 1);
const average = intro.glosses.find(n => n.phrase === "average wait")!;
const speech = intro.utterances.find(u => u.id === average.utteranceId)!;
const noop = () => {};

function render(overrides: Partial<ComponentProps<typeof ListeningStage>> = {}) {
  return renderToStaticMarkup(createElement(ListeningStage, {
    utterances: [speech], glosses: [average], knownKeys: new Set<string>(), phraseColorMap: new Map(),
    config: DEFAULT_PIPELINE_CONFIG, apiKeys: DEFAULT_API_KEYS, metaPrompt: DEFAULT_META_PROMPT,
    view: "cards", frequency: "off", language: "AUTO", demo: true, room: false, obscured: false,
    isMicActive: false, isDemoStreaming: false, isSimulating: false, isUploading: false,
    onDemo: noop, onLoadFullTranscript: noop, onSubmitText: noop, onSample: noop, onOpenPipeline: noop,
    onToggleSimulate: noop, onKnown: noop, onTelemetry: noop, onCueStats: noop, ...overrides,
  }));
}

describe("listener display", () => {
  it("shows a bilingual definition even when there is no timed cue and frequency is off", () => {
    expect(average.cue).toBeUndefined();
    const cards = render();
    expect(cards).toContain('data-gloss-card="average wait"');
    expect(cards).toContain("average wait · 平均等待时间");
    expect(cards).toContain("Add up all the waiting times");
    expect(cards).toContain("把每笔订单的等待时间加起来");
    expect(cards).toContain("Load full transcript instantly");
    expect(render({ language: "ZH" })).not.toContain("Add up all the waiting times");
    expect(render({ language: "EN" })).not.toContain("把每笔订单的等待时间加起来");
  });

  it("leaves deliberate quiet modes and hidden terms alone", () => {
    const focus = render({ view: "focus" });
    expect(focus).toContain("Open explanation");
    expect(focus).not.toContain("data-gloss-card");
    expect(render({ room: true })).not.toContain("Open explanation");
    expect(render({ room: true })).not.toContain("data-gloss-card");
    expect(render({ knownKeys: new Set([average.key]) })).not.toContain("data-gloss-card");
  });

  it("gives every scripted term a bilingual title in both directions", () => {
    for (const script of ["long", "intro-en", "intro-zh"] as const) {
      for (const term of buildDemo(script, 0).glosses) {
        expect(translatedTitle(term, "AUTO"), term.phrase).toMatch(/[a-z].* · .*\p{Script=Han}/iu);
        expect(translatedTitle(term, "ZH"), term.phrase).toMatch(/\p{Script=Han}.* · .*[a-z]/iu);
      }
    }
  });

  it("retracts tentative translations, and can recover the same glossary entry in a new turn", () => {
    const partial = { ...speech, isPartial: true };
    const note = intro.glosses.find(n => n.phrase === "tail latency")!;
    const live = { demo: false, isMicActive: true, utterances: [partial], glosses: [note] };
    const preview = render(live);
    expect(preview).toContain("Checking speech");
    expect(preview).toContain("data-gloss-card");
    expect(render({ ...live, view: "focus" })).not.toContain("Open explanation");
    const revised = { ...speech, text: "You can wait here." };
    expect(render({ ...live, utterances: [revised] })).not.toContain("data-gloss-card");
    const latest = { ...speech, id: "next" };
    const turns = [revised, latest];
    const restored = anchoredNotes(turns, [note], new Set());
    expect(restored).toMatchObject([{ utteranceId: "next", context: latest.text }]);
    expect(render({ ...live, utterances: turns })).not.toContain("Checking speech");
    expect(anchoredNotes(turns, [average], new Set())).toEqual([]); // Only in the scripted talk.
    expect(anchoredNotes(turns, [{ ...note, provider: "openai" }], new Set())).toEqual([]);
  });
});
