import { afterEach, describe, expect, it, vi } from "vitest";
import { MicWaveformTap, VadMicChunker } from "../src/lib/providers/audioCapture";
import { WebSpeechStreamer } from "../src/lib/providers/webspeech";
import { inputDestinations, speechLocale } from "../src/lib/listener";
import { DEFAULT_PIPELINE_CONFIG } from "../src/lib/storage";

describe("audio boundaries", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses the browser's language for the simulator mic and honors explicit speech settings", () => {
    expect(speechLocale(DEFAULT_PIPELINE_CONFIG, "en-GB")).toBe("en-US");
    expect(speechLocale(DEFAULT_PIPELINE_CONFIG, "zh-Hans-CN")).toBe("zh-CN");
    expect(speechLocale({ ...DEFAULT_PIPELINE_CONFIG, asrProvider: "webspeech", asrModel: "zh-CN" }, "en")).toBe("zh-CN");
  });

  it("releases the second audio stream if the waveform tap fails to open", async () => {
    const stop = vi.fn();
    const onAnalyser = vi.fn();
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] });
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    vi.stubGlobal("AudioContext", class { constructor() { throw new Error("unavailable"); } });
    await new MicWaveformTap().start(onAnalyser);
    expect(stop).toHaveBeenCalledOnce();
    expect(onAnalyser).not.toHaveBeenCalled();
  });

  it("releases a mic granted after stop, before any processing or callbacks", async () => {
    const stop = vi.fn();
    const onError = vi.fn();
    const onChunk = vi.fn();
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] });
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    const mic = new VadMicChunker();
    const starting = mic.start({ onError, onChunk });
    mic.stop();
    await starting;
    expect(stop).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    expect(onChunk).not.toHaveBeenCalled();
  });

  it("does not hide Web Speech startup failures or restart after stop", () => {
    const onError = vi.fn();
    const stop = vi.fn();
    const start = vi.fn().mockImplementation(() => { throw new Error("denied"); });
    class Recognition {
      start = start;
      stop = stop;
    }
    vi.stubGlobal("window", { SpeechRecognition: Recognition });
    const mic = new WebSpeechStreamer();
    mic.start({ lang: "en-US", onError, onInterim: vi.fn(), onFinal: vi.fn() });
    expect(onError).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledOnce();
    expect(start).toHaveBeenCalledOnce();
  });

  it("distinguishes browser speech recognition from local and mixed cloud text processing", () => {
    expect(inputDestinations(DEFAULT_PIPELINE_CONFIG)).toEqual({ audio: "browser speech recognition", text: "" });
    expect(inputDestinations({ ...DEFAULT_PIPELINE_CONFIG, asrProvider: "gemini",
      triggerProvider: "openai-discourse", glosserProvider: "mock" })).toEqual({ audio: "Gemini", text: "OpenAI" });
    expect(inputDestinations({ ...DEFAULT_PIPELINE_CONFIG,
      triggerProvider: "gemini", glosserProvider: "openai" }).text).toBe("OpenAI and Gemini");
  });
});
