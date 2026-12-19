import { downsampleToRate, float32ToPcm16Base64 } from "./audioCapture";

export type GeminiLiveEvent =
  | { kind: "setup_complete" }
  | { kind: "interim"; text: string }
  | { kind: "transcript"; text: string; isFinal: boolean }
  | { kind: "turn_complete" }
  | { kind: "go_away" }
  | { kind: "error"; message: string }
  | { kind: "ignore" };

export function resolveGeminiLiveTarget(params: {
  baseUrl?: string;
  apiKey: string;
  locationProtocol?: string;
  locationHost?: string;
}): string {
  const base = (params.baseUrl || "https://generativelanguage.googleapis.com/v1beta")
    .trim()
    .replace(/\/+$/, "");
  const key = params.apiKey.trim();

  if (base.startsWith("/__gloss_proxy/")) {
    const proto = (params.locationProtocol || "http:") === "https:" ? "wss:" : "ws:";
    const host = params.locationHost || "localhost:5173";
    return key
      ? `${proto}//${host}/__gloss_proxy/gemini-live?key=${encodeURIComponent(key)}`
      : `${proto}//${host}/__gloss_proxy/gemini-live`;
  }

  if (!key) {
    throw new Error(
      "Gemini API key required for gemini-transcribe-live-1 (add GEMINI_API_KEY in .env or open API Keys).",
    );
  }

  const hostUrl = base
    .replace(/\/v1beta$/i, "")
    .replace(/^https:/i, "wss:")
    .replace(/^http:/i, "ws:");
  return `${hostUrl}/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(key)}`;
}

export function buildGeminiLiveSetupPayload(
  model = "gemini-transcribe-live-1",
  languageCodes: string[] = ["en-US", "zh-CN"],
  vocabularyHints: string[] = [],
): Record<string, unknown> {
  const normalizedModel = model.startsWith("models/") ? model : `models/${model}`;
  const inputAudioTranscription: Record<string, unknown> = {};
  if (languageCodes.length > 0) {
    inputAudioTranscription.languageCodes = languageCodes;
  }
  const cleanHints = vocabularyHints.map((h) => h.trim()).filter(Boolean).slice(0, 64);
  if (cleanHints.length > 0) {
    inputAudioTranscription.phraseHints = cleanHints;
  }
  return {
    setup: {
      model: normalizedModel,
      generationConfig: {
        responseModalities: ["TEXT"],
      },
      inputAudioTranscription,
    },
  };
}

/** Pure JSON frame parser for Gemini Live (`BidiGenerateContent`) transcription responses. */
export function parseGeminiLiveServerMessage(raw: string): GeminiLiveEvent {
  try {
    const obj = JSON.parse(raw) as {
      setupComplete?: unknown;
      goAway?: unknown;
      error?: { message?: string };
      serverContent?: {
        turnComplete?: boolean;
        generationComplete?: boolean;
        interimInputTranscription?: { text?: string };
        inputTranscription?: { text?: string; finished?: boolean };
        modelTurn?: { parts?: Array<{ text?: string }> };
      };
    };

    if (obj.setupComplete !== undefined) {
      return { kind: "setup_complete" };
    }
    if (obj.goAway !== undefined) {
      return { kind: "go_away" };
    }
    if (obj.error?.message) {
      return { kind: "error", message: obj.error.message };
    }
    const sc = obj.serverContent;
    if (!sc) return { kind: "ignore" };

    // Speculative replacement frame (distinct from finalized inputTranscription)
    const interimText =
      typeof sc.interimInputTranscription?.text === "string"
        ? sc.interimInputTranscription.text
        : "";
    if (interimText && !sc.inputTranscription?.text) {
      return {
        kind: "interim",
        text: interimText,
      };
    }

    const inputText =
      typeof sc.inputTranscription?.text === "string" ? sc.inputTranscription.text : "";
    if (inputText) {
      return {
        kind: "transcript",
        text: inputText,
        isFinal: Boolean(sc.turnComplete || sc.inputTranscription?.finished),
      };
    }

    const partsText = (sc.modelTurn?.parts ?? [])
      .map((p) => (typeof p.text === "string" ? p.text : ""))
      .join("");
    if (partsText) {
      return {
        kind: "transcript",
        text: partsText,
        isFinal: Boolean(sc.turnComplete || sc.generationComplete),
      };
    }

    if (sc.turnComplete) {
      return { kind: "turn_complete" };
    }
    return { kind: "ignore" };
  } catch {
    return { kind: "ignore" };
  }
}

/**
 * Joins verbatim streaming BPE deltas without splitting English subword continuations
 * (e.g. `"Self-pr"` + `"eservation自我保存"` -> `"Self-preservation自我保存"`).
 * Only inserts a space after ASCII sentence punctuation when the next chunk lacks one.
 */
export function appendVerbatimTranscriptDelta(prev: string, incoming: string): string {
  if (!incoming) return prev;
  if (!prev) return incoming;
  const trimmedPrev = prev.trimStart();
  const trimmedIn = incoming.trimStart();
  // Cumulative replacement (incoming starts with our existing prefix)
  if (trimmedIn.length >= trimmedPrev.length && trimmedIn.startsWith(trimmedPrev)) {
    return incoming;
  }
  // Exact duplicate tail
  if (prev.endsWith(incoming)) {
    return prev;
  }
  // Never inject a space between two Latin letters (preserves BPE subword pieces like "Self-pr" + "eservation").
  // Insert a space only after ASCII punctuation when followed by an alphanumeric char without whitespace.
  const needsSpaceAfterPunct =
    /[.,!?;:]$/.test(prev) && /^[A-Za-z0-9]/.test(incoming) && !/^\s/.test(incoming);
  return needsSpaceAfterPunct ? `${prev} ${incoming}` : `${prev}${incoming}`;
}

export interface GeminiLiveTranscriptBuffer {
  /** Committed verbatim text received via `inputTranscription` / `modelTurn` */
  committedText: string;
  /** Latest speculative tail received via `interimInputTranscription` (replaced in place) */
  interimText: string;
}

export function createGeminiLiveBuffer(): GeminiLiveTranscriptBuffer {
  return { committedText: "", interimText: "" };
}

export function renderGeminiLiveBuffer(buf: GeminiLiveTranscriptBuffer): string {
  if (!buf.interimText) return buf.committedText;
  if (!buf.committedText) return buf.interimText;
  // If interim already echoes committed prefix, treat it as full speculative replacement
  const trimmedCommitted = buf.committedText.trimStart();
  const trimmedInterim = buf.interimText.trimStart();
  if (trimmedInterim.startsWith(trimmedCommitted)) {
    return buf.interimText;
  }
  return appendVerbatimTranscriptDelta(buf.committedText, buf.interimText);
}

/**
 * Pure state transition for Gemini Live protocol frames:
 * - `interim` replaces speculative `interimText` cleanly without duplicating revisions.
 * - `transcript` appends verbatim to `committedText` (preserving subword continuations) and clears `interimText`.
 */
export function applyGeminiLiveEvent(
  buf: GeminiLiveTranscriptBuffer,
  ev: GeminiLiveEvent,
): { next: GeminiLiveTranscriptBuffer; displayText: string; shouldFinalize: boolean } {
  if (ev.kind === "interim") {
    const next: GeminiLiveTranscriptBuffer = {
      committedText: buf.committedText,
      interimText: ev.text,
    };
    return { next, displayText: renderGeminiLiveBuffer(next), shouldFinalize: false };
  }
  if (ev.kind === "transcript") {
    const next: GeminiLiveTranscriptBuffer = {
      committedText: appendVerbatimTranscriptDelta(buf.committedText, ev.text),
      interimText: "",
    };
    return { next, displayText: renderGeminiLiveBuffer(next), shouldFinalize: ev.isFinal };
  }
  if (ev.kind === "turn_complete") {
    return { next: buf, displayText: renderGeminiLiveBuffer(buf), shouldFinalize: true };
  }
  return { next: buf, displayText: renderGeminiLiveBuffer(buf), shouldFinalize: false };
}

/**
 * Merges an incoming live transcription piece into the current utterance buffer,
 * handling both delta-append chunks and cumulative prefix replacements gracefully.
 */
export function mergeLiveTranscriptChunk(prev: string, incoming: string): string {
  if (!incoming) return prev;
  if (!prev) return incoming;
  const trimmedPrev = prev.trimStart();
  const trimmedIn = incoming.trimStart();
  // Cumulative replacement (incoming starts with our existing prefix)
  if (trimmedIn.length >= trimmedPrev.length && trimmedIn.startsWith(trimmedPrev)) {
    return incoming;
  }
  // Exact duplicate tail
  if (prev.endsWith(incoming)) {
    return prev;
  }
  // Delta append: preserve exact spacing from server without breaking CJK
  const needsSpace =
    /[A-Za-z0-9.,!?;:]$/.test(prev) &&
    /^[A-Za-z0-9]/.test(incoming) &&
    !/\s$/.test(prev) &&
    !/^\s/.test(incoming);
  return needsSpace ? `${prev} ${incoming}` : `${prev}${incoming}`;
}

/**
 * Continuous streaming microphone transcriber over Google Gemini Live WebSocket
 * (`gemini-transcribe-live-1`, 16 kHz PCM16).
 *
 * Streams raw PCM audio continuously with zero client-side silence gating or manual commits —
 * speech flows straight into the model while the background scanner extracts concepts in parallel.
 */
export class GeminiLiveTranscriber {
  private ws: WebSocket | null = null;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private setupReady = false;
  private setupFallbackLevel = 0;
  private stopped = false;
  private currentUttId = "";
  private buffer: GeminiLiveTranscriptBuffer = createGeminiLiveBuffer();
  private lastTranscriptMs = 0;
  private streamedAudioSec = 0;
  private idleFinalizeTimer: ReturnType<typeof setTimeout> | null = null;

  async start(options: {
    model: string;
    apiKey: string;
    baseUrl?: string;
    vocabularyHints?: string[];
    onPartial: (utteranceId: string, fullText: string) => void;
    onFinal: (
      utteranceId: string,
      transcript: string,
      latencyMs: number,
      audioSeconds: number,
    ) => void;
    onLevel?: (rms: number) => void;
    onSpeechState?: (isSpeaking: boolean) => void;
    onAnalyser?: (analyser: AnalyserNode) => void;
    onError: (msg: string) => void;
  }): Promise<void> {
    this.stop();
    this.stopped = false;
    this.setupReady = false;
    this.setupFallbackLevel = 0;
    this.currentUttId = `glive_${Date.now()}`;
    this.buffer = createGeminiLiveBuffer();
    this.lastTranscriptMs = 0;
    this.streamedAudioSec = 0;

    let targetUrl: string;
    try {
      targetUrl = resolveGeminiLiveTarget({
        baseUrl: options.baseUrl,
        apiKey: options.apiKey,
        locationProtocol: typeof window !== "undefined" ? window.location.protocol : "http:",
        locationHost: typeof window !== "undefined" ? window.location.host : "localhost:5173",
      });
    } catch (err) {
      options.onError(err instanceof Error ? err.message : String(err));
      return;
    }

    const finalizeCurrentTurn = () => {
      if (this.idleFinalizeTimer) {
        clearTimeout(this.idleFinalizeTimer);
        this.idleFinalizeTimer = null;
      }
      const text = renderGeminiLiveBuffer(this.buffer).trim();
      if (!text) return;
      const uttId = this.currentUttId;
      const latencyMs =
        this.lastTranscriptMs > 0
          ? Math.max(40, Math.round(performance.now() - this.lastTranscriptMs))
          : 160;
      const audioSec = Math.max(0.5, this.streamedAudioSec);
      this.currentUttId = `glive_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      this.buffer = createGeminiLiveBuffer();
      this.streamedAudioSec = 0;
      options.onFinal(uttId, text, latencyMs, audioSec);
    };

    const scheduleIdleFinalize = () => {
      if (this.idleFinalizeTimer) clearTimeout(this.idleFinalizeTimer);
      // After a real 1.6s pause with no new words, close the segment cleanly so next topic starts fresh
      this.idleFinalizeTimer = setTimeout(() => {
        if (!this.stopped && renderGeminiLiveBuffer(this.buffer).trim().length > 0) {
          finalizeCurrentTurn();
        }
      }, 1600);
    };

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (this.stopped) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      this.stream = stream;

      const ws = new WebSocket(targetUrl);
      this.ws = ws;

      const sendJson = (payload: Record<string, unknown>) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(payload));
        }
      };

      ws.onopen = () => {
        if (this.stopped) return;
        sendJson(
          buildGeminiLiveSetupPayload(
            options.model || "gemini-transcribe-live-1",
            ["en-US", "zh-CN"],
            options.vocabularyHints ?? [],
          ),
        );
      };

      ws.onmessage = async (ev) => {
        if (this.stopped) return;
        let raw = "";
        if (typeof ev.data === "string") {
          raw = ev.data;
        } else if (ev.data instanceof Blob) {
          raw = await ev.data.text();
        } else if (ev.data instanceof ArrayBuffer) {
          raw = new TextDecoder().decode(ev.data);
        }
        if (!raw) return;

        const parsed = parseGeminiLiveServerMessage(raw);
        if (parsed.kind === "setup_complete") {
          this.setupReady = true;
        } else if (parsed.kind === "interim" || parsed.kind === "transcript") {
          this.lastTranscriptMs = performance.now();
          const res = applyGeminiLiveEvent(this.buffer, parsed);
          this.buffer = res.next;
          if (res.displayText) {
            options.onPartial(this.currentUttId, res.displayText);
          }
          if (res.shouldFinalize) {
            finalizeCurrentTurn();
          } else {
            scheduleIdleFinalize();
          }
        } else if (parsed.kind === "turn_complete") {
          finalizeCurrentTurn();
        } else if (parsed.kind === "go_away") {
          finalizeCurrentTurn();
          options.onError(
            "Gemini Live session reached its 10-minute server limit. Toggle Mic to start a fresh session.",
          );
          this.stop();
        } else if (parsed.kind === "error") {
          if (!this.setupReady && this.setupFallbackLevel === 0 && (options.vocabularyHints?.length ?? 0) > 0) {
            this.setupFallbackLevel = 1;
            sendJson(
              buildGeminiLiveSetupPayload(options.model || "gemini-transcribe-live-1", [
                "en-US",
                "zh-CN",
              ]),
            );
          } else if (!this.setupReady && this.setupFallbackLevel < 2) {
            this.setupFallbackLevel = 2;
            sendJson(buildGeminiLiveSetupPayload(options.model || "gemini-transcribe-live-1", []));
          } else {
            options.onError(`Gemini Live Transcribe: ${parsed.message}`);
          }
        }
      };

      ws.onerror = () => {
        if (!this.stopped) {
          options.onError(
            "Gemini Live WebSocket connection failed. Check GEMINI_API_KEY in .env (or API Keys) and restart `npm run dev` if you just updated Vite.",
          );
          this.stop();
        }
      };

      ws.onclose = (ev) => {
        if (!this.stopped && ev.code !== 1000 && ev.code !== 1005) {
          options.onError(
            `Gemini Live Transcribe closed (${ev.code}${ev.reason ? `: ${ev.reason}` : ""}).`,
          );
          this.stop();
        }
      };

      // Gemini Live expects 16 kHz little-endian PCM16
      let ctx: AudioContext;
      try {
        ctx = new AudioContext({ sampleRate: 16000 });
      } catch {
        ctx = new AudioContext();
      }
      this.ctx = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      this.analyser = analyser;
      options.onAnalyser?.(analyser);

      // 1024 samples @ 16kHz = 64ms streaming frames
      const processor = ctx.createScriptProcessor(1024, 1, 1);
      this.processor = processor;

      processor.onaudioprocess = (ev) => {
        if (this.stopped) return;
        const raw = ev.inputBuffer.getChannelData(0);
        const pcm16k =
          ctx.sampleRate === 16000
            ? new Float32Array(raw)
            : downsampleToRate(raw, ctx.sampleRate, 16000);

        let sq = 0;
        for (let i = 0; i < pcm16k.length; i++) sq += pcm16k[i] * pcm16k[i];
        const rms = Math.sqrt(sq / Math.max(1, pcm16k.length));
        options.onLevel?.(rms);
        options.onSpeechState?.(rms >= 0.011);

        if (ws.readyState === WebSocket.OPEN && this.setupReady) {
          this.streamedAudioSec += pcm16k.length / 16000;
          sendJson({
            realtimeInput: {
              mediaChunks: [
                {
                  mimeType: "audio/pcm;rate=16000",
                  data: float32ToPcm16Base64(pcm16k),
                },
              ],
            },
          });
        }
      };

      const zeroGain = ctx.createGain();
      zeroGain.gain.value = 0;
      source.connect(processor);
      processor.connect(zeroGain);
      zeroGain.connect(ctx.destination);
    } catch (err) {
      options.onError(err instanceof Error ? err.message : "Microphone permission denied.");
      this.stop();
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.idleFinalizeTimer) {
      clearTimeout(this.idleFinalizeTimer);
      this.idleFinalizeTimer = null;
    }
    try {
      this.analyser?.disconnect();
    } catch {
      // ignore
    }
    this.analyser = null;
    try {
      this.processor?.disconnect();
    } catch {
      // ignore
    }
    this.processor = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, "Stopped");
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.setupReady = false;
    this.buffer = createGeminiLiveBuffer();
    this.streamedAudioSec = 0;
  }
}
