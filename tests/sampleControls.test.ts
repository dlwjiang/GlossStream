import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SampleControls } from "../src/components/SampleControls";
import { sampleOptions } from "../src/lib/sampleOptions";
import { DEFAULT_META_PROMPT, META_PROMPT_PRESETS } from "../src/types";

function controls(compact: boolean, textDestination = "") {
  return renderToStaticMarkup(createElement(SampleControls, {
    language: "EN", metaPrompt: DEFAULT_META_PROMPT, compact, textDestination,
    onDemo: () => {}, onLoadFullTranscript: () => {}, onSubmitText: () => {},
  }));
}

describe("sample controls", () => {
  it("keeps the original conversation primary for every language", () => {
    for (const language of ["EN", "ZH", "AUTO"] as const) {
      const options = sampleOptions(language, "technical");
      expect(options.conversation).toBe("long");
      expect(options.short).toBe(language === "ZH" ? "intro-zh" : "intro-en");
    }
  });

  it("offers the current mode first and preserves all four original test sentences exactly once", () => {
    for (const mode of META_PROMPT_PRESETS) {
      const { sentences } = sampleOptions("EN", mode.id);
      expect(sentences[0]).toEqual({ label: mode.shortLabel + " Sample", text: mode.sampleUtterance });
      for (const phrase of ["INT4 quantization", "take this opportunity for granted", "basis risk", "咖啡厅"]) {
        expect(sentences.filter(s => s.text.includes(phrase))).toHaveLength(1);
      }
    }
  });

  it("shows the welcome options and explains where sentence text goes", () => {
    const markup = controls(false, "OpenAI and Gemini");
    expect(markup).toContain("Try a conversation");
    expect(markup).toContain("25 passages · 中英");
    expect(markup).toContain("Short demo · ~45s");
    expect(markup).toContain("Load full transcript instantly");
    expect(markup).toContain("Sample sentences go to OpenAI and Gemini.");
    for (const label of ["Technical Sample", "L2 Idioms", "Finance", "Polysemy"]) {
      expect(markup).toContain(label);
    }
    expect(markup).not.toContain("popover=");
    expect(controls(false)).toContain("Sample sentences stay on this device.");
  });

  it("keeps the conversation directly available in the dock and tucks alternatives into Samples", () => {
    const [dock, panel] = controls(true, "Gemini").split('popover="auto"');
    expect(dock).toContain("Try a conversation");
    expect(dock).toMatch(/popovertarget=/i);
    expect(dock).toContain("Samples");
    expect(dock).not.toContain("Short demo");
    expect(panel).toContain("Short demo");
    expect(panel).toContain("Load full transcript instantly");
    expect(panel).toContain("Sample sentences go to Gemini.");
    expect(panel).toContain("Polysemy");
  });
});
