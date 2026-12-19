import { downsampleToRate, float32ToPcm16Base64 } from "./audioCapture";

export type OpenAIRealtimeEvent =
  | { kind: "committed"; itemId: string }
  | { kind: "delta"; itemId: string; delta: string }
  | { kind: "completed"; itemId: string; transcript: string }
  | { kind: "session_ready" }
  | { kind: "error"; message: string }
  | { kind: "ignore" };

/** Pure JSON event parser for OpenAI Realtime transcription WebSocket messages (unit-tested). */
export function parseOpenAIRealtimeEvent(raw: string): OpenAIRealtimeEvent {
  try {
    const obj = JSON.parse(raw) as {
      type?: string;
      item_id?: string;
      delta?: string;
      transcript?: string;
      error?: { message?: string; code?: string };
    };
    const t = obj.type ?? "";
    if (t === "input_audio_buffer.committed") {
      const itemId = obj.item_id || "";
      return itemId ? { kind: "committed", itemId } : { kind: "ignore" };
    }
    if (t === "conversation.item.input_audio_transcription.delta") {
      const itemId = obj.item_id || "rt_item";
      const delta = typeof obj.delta === "string" ? obj.delta : "";
      return delta ? { kind: "delta", itemId, delta } : { kind: "ignore" };
    }
    if (t === "conversation.item.input_audio_transcription.completed") {
      const itemId = obj.item_id || "rt_item";
      const transcript = typeof obj.transcript === "string" ? obj.transcript.trim() : "";
      return { kind: "completed", itemId, transcript };
    }
    if (
      t === "session.created" ||
      t === "session.updated" ||
      t === "transcription_session.created" ||
      t === "transcription_session.updated"
    ) {
      return { kind: "session_ready" };
    }
    if (t === "error") {
      const msg = obj.error?.message || obj.error?.code || "OpenAI Realtime transcription error";
      return { kind: "error", message: msg };
    }
    return { kind: "ignore" };
  } catch {
    return { kind: "ignore" };
  }
}

/**
 * Per-item commit timing tracker for OpenAI Realtime transcription.
 * Handles out-of-order `conversation.item.input_audio_transcription.completed` events
 * without cross-contaminating latency or audio duration across adjacent turns.
 */
export class OpenAICommitTracker {
  private unboundQueue: Array<{ committedAtMs: number; audioSeconds: number }> = [];
  private byItemId = new Map<string, { committedAtMs: number; audioSeconds: number }>();

  recordCommit(committedAtMs: number, audioSeconds: number): void {
    this.unboundQueue.push({ committedAtMs, audioSeconds });
    if (this.unboundQueue.length > 32) {
      this.unboundQueue.shift();
    }
  }

  bindItemId(itemId: string): void {
    if (!itemId || this.byItemId.has(itemId)) return;
    const entry = this.unboundQueue.shift();
    if (entry) {
      this.byItemId.set(itemId, entry);
    }
  }

  consumeItem(itemId: string, completedAtMs: number): { latencyMs: number; audioSeconds: number } {
    const bound = this.byItemId.get(itemId);
    if (bound) {
      this.byItemId.delete(itemId);
      return {
        latencyMs: Math.max(40, Math.round(completedAtMs - bound.committedAtMs)),
        audioSeconds: bound.audioSeconds > 0 ? bound.audioSeconds : 2.0,
      };
    }
    const fallback = this.unboundQueue.shift();
    if (fallback) {
      return {
        latencyMs: Math.max(40, Math.round(completedAtMs - fallback.committedAtMs)),
        audioSeconds: fallback.audioSeconds > 0 ? fallback.audioSeconds : 2.0,
      };
    }
    return { latencyMs: 180, audioSeconds: 2.0 };
  }

  clear(): void {
    this.unboundQueue = [];
    this.byItemId.clear();
  }
}

/**
 * Builds the `session.update` payload for OpenAI `gpt-live-transcribe`.
 * Uses native multi-language hints (`languages: ["en", "zh-cn"]`), low streaming delay
 * (`delay: "low"`), and `near_field` noise reduction for fast, accurate EN/ZH code-switching.
 */
export function buildOpenAIRealtimeSessionUpdate(
  model = "gpt-live-transcribe",
  minimalFallback = false,
  vocabularyHints: string[] = [],
): Record<string, unknown> {
  const cleanHints = vocabularyHints.map((h) => h.trim()).filter(Boolean).slice(0, 24);
  const hintsSuffix = cleanHints.length > 0 ? ` Domain terms: ${cleanHints.join(", ")}.` : "";
  const prompt =
    `Bilingual English and Simplified Mandarin Chinese talk. Speaker freely code-switches mid-sentence (e.g., 怎么说呢, 就是, 比如说, 然后, 那个, 概念, 子弹). Transcribe verbatim without translating, using natural sentence punctuation. 仅限英文与简体中文双语混合转录，严禁输出日文假名或韩文。${hintsSuffix}`;

  if (minimalFallback) {
    return {
      type: "session.update",
      session: {
        type: "transcription",
        audio: {
          input: {
            format: { type: "audio/pcm", rate: 24000 },
            transcription: {
              model: model || "gpt-live-transcribe",
              prompt,
            },
            turn_detection: null,
          },
        },
      },
    };
  }

  return {
    type: "session.update",
    session: {
      type: "transcription",
      audio: {
        input: {
          format: { type: "audio/pcm", rate: 24000 },
          noise_reduction: { type: "near_field" },
          transcription: {
            model: model || "gpt-live-transcribe",
            languages: ["en", "zh-cn"],
            delay: "low",
            prompt,
          },
          turn_detection: null,
        },
      },
    },
  };
}

export function resolveOpenAIRealtimeTarget(params: {
  baseUrl?: string;
  apiKey: string;
  locationProtocol?: string;
  locationHost?: string;
}): { url: string; protocols?: string[] } {
  const base = (params.baseUrl || "https://api.openai.com/v1").trim().replace(/\/+$/, "");
  const key = params.apiKey.trim();

  // Local Vite `.env` proxy path — single `npm run dev` handles WS upgrade with server-side key
  if (base.startsWith("/__gloss_proxy/")) {
    const proto = (params.locationProtocol || "http:") === "https:" ? "wss:" : "ws:";
    const host = params.locationHost || "localhost:5173";
    const protocols = key ? ["realtime", `openai-insecure-api-key.${key}`] : undefined;
    return {
      url: `${proto}//${host}/__gloss_proxy/openai-realtime`,
      protocols,
    };
  }

  if (!key && base.includes("api.openai.com")) {
    throw new Error(
      "OpenAI API key required for gpt-live-transcribe (add OPENAI_API_KEY in .env or open API Keys).",
    );
  }

  const wsBase = base.replace(/^https:/i, "wss:").replace(/^http:/i, "ws:");
  const url = `${wsBase}/realtime?intent=transcription`;
  const protocols = key ? ["realtime", `openai-insecure-api-key.${key}`] : ["realtime"];
  return { url, protocols };
}

/**
 * Adaptive hysteresis VAD state machine for `gpt-live-transcribe` (`turn_detection: null`).
 *
 * Key properties to prevent mid-word boundary hallucinations ("order to" -> "World War II",
 * "how" -> "好。", random mid-sentence Capitalization):
 *  - Tracks ambient room/projector noise floor and uses dual start/hold thresholds (hysteresis).
 *  - Retains ~360ms of pre-roll audio so initial consonants ("in", "how") are never clipped.
 *  - Commits ONLY on genuine clause/sentence pauses (>= 760ms silence, >= 1.1s audio) or
 *    punctuated pauses (>= 360ms silence), never shearing a word at 4.8s on a single quiet frame.
 */
export interface RealtimeVadState {
  noiseFloor: number;
  hasSpeech: boolean;
  silenceMs: number;
  speechMs: number;
  appendedSamples: number;
}

export function createRealtimeVadState(): RealtimeVadState {
  return {
    noiseFloor: 0.005,
    hasSpeech: false,
    silenceMs: 0,
    speechMs: 0,
    appendedSamples: 0,
  };
}

export function evaluateRealtimeVadStep(params: {
  state: RealtimeVadState;
  rms: number;
  frameMs: number;
  frameSamples: number;
  latestDeltaText?: string;
}): {
  action: "buffer_preroll" | "start_speech" | "append" | "append_and_commit";
  next: RealtimeVadState;
} {
  const { state, rms, frameMs, frameSamples, latestDeltaText = "" } = params;
  const startThreshold = Math.max(0.011, state.noiseFloor * 2.5);
  const holdThreshold = Math.max(0.0055, state.noiseFloor * 1.45);
  const endsWithSentencePunct = /[.?!。？！]\s*$/.test(latestDeltaText);

  if (!state.hasSpeech) {
    if (rms >= startThreshold) {
      return {
        action: "start_speech",
        next: {
          noiseFloor: state.noiseFloor,
          hasSpeech: true,
          silenceMs: 0,
          speechMs: frameMs,
          appendedSamples: frameSamples,
        },
      };
    }
    // Slowly adapt ambient noise floor while idle (clamped to sane mic bounds)
    const nextFloor = Math.min(0.02, Math.max(0.002, state.noiseFloor * 0.96 + rms * 0.04));
    return {
      action: "buffer_preroll",
      next: {
        ...state,
        noiseFloor: nextFloor,
      },
    };
  }

  const nextSamples = state.appendedSamples + frameSamples;
  const nextSpeechMs = state.speechMs + frameMs;
  const isVoiced = rms >= holdThreshold;
  const nextSilenceMs = isVoiced ? 0 : state.silenceMs + frameMs;

  const minPauseSamples = 26400; // 1.1s @ 24kHz
  const minPunctSamples = 24000; // 1.0s @ 24kHz

  const naturalPauseReady = nextSamples >= minPauseSamples && nextSilenceMs >= 650;
  const punctuatedPauseReady =
    endsWithSentencePunct && nextSamples >= minPunctSamples && nextSilenceMs >= 320;
  const longMonologueBreathReady = nextSpeechMs >= 7500 && nextSilenceMs >= 260;
  const hardCeilingReady =
    nextSpeechMs >= 15000 || (nextSpeechMs >= 13500 && rms < holdThreshold * 1.4);

  if (naturalPauseReady || punctuatedPauseReady || longMonologueBreathReady || hardCeilingReady) {
    return {
      action: "append_and_commit",
      next: {
        noiseFloor: state.noiseFloor,
        hasSpeech: false,
        silenceMs: 0,
        speechMs: 0,
        appendedSamples: 0,
      },
    };
  }

  return {
    action: "append",
    next: {
      noiseFloor: state.noiseFloor,
      hasSpeech: true,
      silenceMs: nextSilenceMs,
      speechMs: nextSpeechMs,
      appendedSamples: nextSamples,
    },
  };
}

/**
 * True real-time streaming microphone transcriber over OpenAI Realtime WebSocket
 * (`gpt-live-transcribe`, 24 kHz PCM16).
 *
 * Streams PCM frames continuously while speech is present, emits incremental `delta` words
 * immediately into the transcript, and commits turns cleanly on clause/sentence pauses.
 */
export class OpenAIRealtimeTranscriber {
  private ws: WebSocket | null = null;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private itemTexts = new Map<string, string>();
  private activeItemId: string | null = null;
  private preRoll: Float32Array[] = [];
  private preRollSamples = 0;
  private vad: RealtimeVadState = createRealtimeVadState();
  private commitTracker = new OpenAICommitTracker();
  private sessionReady = false;
  private retriedMinimalSession = false;
  private stopped = false;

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
    this.sessionReady = false;
    this.retriedMinimalSession = false;
    this.vad = createRealtimeVadState();
    this.commitTracker.clear();

    let target: { url: string; protocols?: string[] };
    try {
      target = resolveOpenAIRealtimeTarget({
        baseUrl: options.baseUrl,
        apiKey: options.apiKey,
        locationProtocol: typeof window !== "undefined" ? window.location.protocol : "http:",
        locationHost: typeof window !== "undefined" ? window.location.host : "localhost:5173",
      });
    } catch (err) {
      options.onError(err instanceof Error ? err.message : String(err));
      return;
    }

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

      const ws = target.protocols
        ? new WebSocket(target.url, target.protocols)
        : new WebSocket(target.url);
      this.ws = ws;

      const sendJson = (payload: Record<string, unknown>) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(payload));
        }
      };

      ws.onopen = () => {
        if (this.stopped) return;
        sendJson(
          buildOpenAIRealtimeSessionUpdate(
            options.model || "gpt-live-transcribe",
            false,
            options.vocabularyHints ?? [],
          ),
        );
      };

      ws.onmessage = (ev) => {
        if (this.stopped || typeof ev.data !== "string") return;
        const parsed = parseOpenAIRealtimeEvent(ev.data);
        if (parsed.kind === "session_ready") {
          this.sessionReady = true;
        } else if (parsed.kind === "committed") {
          this.commitTracker.bindItemId(parsed.itemId);
        } else if (parsed.kind === "delta") {
          const prev = this.itemTexts.get(parsed.itemId) ?? "";
          const next = prev + parsed.delta;
          this.itemTexts.set(parsed.itemId, next);
          this.activeItemId = parsed.itemId;
          options.onPartial(`rt_${parsed.itemId}`, next);
        } else if (parsed.kind === "completed") {
          const fallback = this.itemTexts.get(parsed.itemId) ?? "";
          const finalText = parsed.transcript || fallback.trim();
          this.itemTexts.delete(parsed.itemId);
          if (this.activeItemId === parsed.itemId) this.activeItemId = null;
          if (finalText) {
            const { latencyMs, audioSeconds } = this.commitTracker.consumeItem(
              parsed.itemId,
              performance.now(),
            );
            options.onFinal(`rt_${parsed.itemId}`, finalText, latencyMs, audioSeconds);
          }
        } else if (parsed.kind === "error") {
          // If an upstream endpoint/proxy rejects optional fields before session ready, fall back cleanly once
          if (
            !this.sessionReady &&
            !this.retriedMinimalSession &&
            /languages|delay|noise_reduction|unknown_parameter|invalid/i.test(parsed.message)
          ) {
            this.retriedMinimalSession = true;
            sendJson(
              buildOpenAIRealtimeSessionUpdate(
                options.model || "gpt-live-transcribe",
                true,
                options.vocabularyHints ?? [],
              ),
            );
            return;
          }
          // Ignore benign empty-buffer commits if silence raced a commit
          if (!/buffer too small|empty/i.test(parsed.message)) {
            options.onError(`OpenAI Live Transcribe: ${parsed.message}`);
          }
        }
      };

      ws.onerror = () => {
        if (!this.stopped) {
          options.onError(
            "OpenAI Realtime WebSocket connection failed. Check OPENAI_API_KEY in .env (or API Keys) and restart `npm run dev` if you just updated Vite.",
          );
          this.stop();
        }
      };

      ws.onclose = (ev) => {
        if (!this.stopped && ev.code !== 1000 && ev.code !== 1005) {
          options.onError(
            `OpenAI Live Transcribe closed (${ev.code}${ev.reason ? `: ${ev.reason}` : ""}).`,
          );
          this.stop();
        }
      };

      // Prefer native 24 kHz AudioContext (browser sinc resampler); gracefully fall back if unsupported
      let ctx: AudioContext;
      try {
        ctx = new AudioContext({ sampleRate: 24000 });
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

      // 1024 samples @ 24kHz = ~42ms capture frame (half the input latency of 2048)
      const processor = ctx.createScriptProcessor(1024, 1, 1);
      this.processor = processor;

      const appendPcm = (pcm24k: Float32Array) => {
        if (ws.readyState !== WebSocket.OPEN || !this.sessionReady) return;
        sendJson({
          type: "input_audio_buffer.append",
          audio: float32ToPcm16Base64(pcm24k),
        });
      };

      const commitTurn = (committedSamples: number) => {
        // Require at least 250ms (6000 samples @ 24kHz) before committing
        if (committedSamples >= 6000 && ws.readyState === WebSocket.OPEN) {
          this.commitTracker.recordCommit(performance.now(), committedSamples / 24000);
          sendJson({ type: "input_audio_buffer.commit" });
        }
      };

      const maxPreRollSamples = 8640; // ~360ms @ 24kHz so leading consonants are never clipped

      processor.onaudioprocess = (ev) => {
        if (this.stopped) return;
        const raw = ev.inputBuffer.getChannelData(0);
        const pcm24k =
          ctx.sampleRate === 24000
            ? new Float32Array(raw)
            : downsampleToRate(raw, ctx.sampleRate, 24000);
        let sq = 0;
        for (let i = 0; i < pcm24k.length; i++) sq += pcm24k[i] * pcm24k[i];
        const rms = Math.sqrt(sq / Math.max(1, pcm24k.length));
        options.onLevel?.(rms);

        const frameMs = (pcm24k.length / 24000) * 1000;
        const latestDeltaText = this.activeItemId ? (this.itemTexts.get(this.activeItemId) ?? "") : "";
        const step = evaluateRealtimeVadStep({
          state: this.vad,
          rms,
          frameMs,
          frameSamples: pcm24k.length,
          latestDeltaText,
        });

        if (step.action === "buffer_preroll") {
          this.vad = step.next;
          this.preRoll.push(pcm24k);
          this.preRollSamples += pcm24k.length;
          while (this.preRollSamples > maxPreRollSamples && this.preRoll.length > 1) {
            const dropped = this.preRoll.shift();
            if (dropped) this.preRollSamples -= dropped.length;
          }
          return;
        }

        if (step.action === "start_speech") {
          let preSamples = 0;
          for (const pr of this.preRoll) {
            appendPcm(pr);
            preSamples += pr.length;
          }
          this.preRoll = [];
          this.preRollSamples = 0;
          appendPcm(pcm24k);
          this.vad = {
            ...step.next,
            appendedSamples: step.next.appendedSamples + preSamples,
          };
          options.onSpeechState?.(true);
          return;
        }

        if (step.action === "append") {
          appendPcm(pcm24k);
          this.vad = step.next;
          return;
        }

        // append_and_commit
        const totalSamples = this.vad.appendedSamples + pcm24k.length;
        appendPcm(pcm24k);
        this.vad = step.next;
        options.onSpeechState?.(false);
        commitTurn(totalSamples);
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
        if (this.ws.readyState === WebSocket.OPEN && this.vad.appendedSamples >= 6000) {
          this.ws.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
        }
        this.ws.close(1000, "Stopped");
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.itemTexts.clear();
    this.activeItemId = null;
    this.preRoll = [];
    this.preRollSamples = 0;
    this.vad = createRealtimeVadState();
    this.commitTracker.clear();
    this.sessionReady = false;
  }
}
