import { downsampleToRate, float32ToPcm16Base64 } from "./audioCapture";

export type OpenAIRealtimeEvent =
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
 * True real-time streaming microphone transcriber over OpenAI Realtime WebSocket
 * (`gpt-live-transcribe`, 24 kHz PCM16).
 *
 * Streams PCM frames continuously while speech is present, emits incremental `delta` words
 * immediately into the transcript + GlossTrigger-v2, and commits turns on brief pauses.
 */
export class OpenAIRealtimeTranscriber {
  private ws: WebSocket | null = null;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private itemTexts = new Map<string, string>();
  private preRoll: Float32Array[] = [];
  private hasSpeech = false;
  private silenceMs = 0;
  private appendedSamples = 0;
  private speechStartMs = 0;
  private lastCommitMs = 0;
  private lastCommitAudioSec = 0;
  private sessionReady = false;
  private stopped = false;

  async start(options: {
    model: string;
    apiKey: string;
    baseUrl?: string;
    onPartial: (utteranceId: string, fullText: string) => void;
    onFinal: (
      utteranceId: string,
      transcript: string,
      latencyMs: number,
      audioSeconds: number,
    ) => void;
    onLevel?: (rms: number) => void;
    onError: (msg: string) => void;
  }): Promise<void> {
    this.stop();
    this.stopped = false;
    this.sessionReady = false;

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
        sendJson({
          type: "session.update",
          session: {
            type: "transcription",
            audio: {
              input: {
                format: { type: "audio/pcm", rate: 24000 },
                transcription: {
                  model: options.model || "gpt-live-transcribe",
                  prompt:
                    "简体中文与英文混合的技术与学术演讲，包含数学、统计、AI、金融与科学术语，例如：标准差、微积分、回归分析、KV cache、quantization、yield curve、EBITDA、CRISPR。",
                },
                turn_detection: null,
              },
            },
          },
        });
      };

      ws.onmessage = (ev) => {
        if (this.stopped || typeof ev.data !== "string") return;
        const parsed = parseOpenAIRealtimeEvent(ev.data);
        if (parsed.kind === "session_ready") {
          this.sessionReady = true;
        } else if (parsed.kind === "delta") {
          const prev = this.itemTexts.get(parsed.itemId) ?? "";
          const next = prev + parsed.delta;
          this.itemTexts.set(parsed.itemId, next);
          options.onPartial(`rt_${parsed.itemId}`, next);
        } else if (parsed.kind === "completed") {
          const fallback = this.itemTexts.get(parsed.itemId) ?? "";
          const finalText = parsed.transcript || fallback.trim();
          this.itemTexts.delete(parsed.itemId);
          if (finalText) {
            const lat =
              this.lastCommitMs > 0
                ? Math.max(40, Math.round(performance.now() - this.lastCommitMs))
                : 180;
            const audioSec = this.lastCommitAudioSec > 0 ? this.lastCommitAudioSec : 1.5;
            this.lastCommitAudioSec = 0;
            options.onFinal(`rt_${parsed.itemId}`, finalText, lat, audioSec);
          }
        } else if (parsed.kind === "error") {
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

      const ctx = new AudioContext();
      this.ctx = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(2048, 1, 1);
      this.processor = processor;

      const appendPcm = (pcm24k: Float32Array) => {
        if (ws.readyState !== WebSocket.OPEN || !this.sessionReady) return;
        sendJson({
          type: "input_audio_buffer.append",
          audio: float32ToPcm16Base64(pcm24k),
        });
        this.appendedSamples += pcm24k.length;
      };

      const commitTurn = () => {
        // Require at least 250ms (6000 samples @ 24kHz) before committing
        if (this.appendedSamples >= 6000 && ws.readyState === WebSocket.OPEN) {
          this.lastCommitMs = performance.now();
          this.lastCommitAudioSec = this.appendedSamples / 24000;
          sendJson({ type: "input_audio_buffer.commit" });
        }
        this.appendedSamples = 0;
        this.hasSpeech = false;
        this.silenceMs = 0;
        this.speechStartMs = 0;
      };

      processor.onaudioprocess = (ev) => {
        if (this.stopped) return;
        const raw = ev.inputBuffer.getChannelData(0);
        const pcm24k = downsampleToRate(raw, ctx.sampleRate, 24000);
        let sq = 0;
        for (let i = 0; i < pcm24k.length; i++) sq += pcm24k[i] * pcm24k[i];
        const rms = Math.sqrt(sq / Math.max(1, pcm24k.length));
        options.onLevel?.(rms);

        const frameMs = (pcm24k.length / 24000) * 1000;
        if (rms > 0.008) {
          if (!this.hasSpeech) {
            this.hasSpeech = true;
            this.speechStartMs = performance.now();
            this.silenceMs = 0;
            for (const pr of this.preRoll) appendPcm(pr);
            this.preRoll = [];
          } else {
            this.silenceMs = 0;
          }
          appendPcm(pcm24k);
          const elapsedSpeechMs = performance.now() - this.speechStartMs;
          // Prefer committing on a natural dip/pause rather than chopping mid-syllable at 3.8s
          if (elapsedSpeechMs >= 7000 || (elapsedSpeechMs >= 4800 && rms < 0.018)) {
            commitTurn();
          }
        } else if (this.hasSpeech) {
          this.silenceMs += frameMs;
          appendPcm(pcm24k);
          if (this.silenceMs >= 420 && this.appendedSamples >= 10800) {
            commitTurn();
          }
        } else {
          this.preRoll.push(pcm24k);
          if (this.preRoll.length > 3) this.preRoll.shift();
        }
      };

      source.connect(processor);
      processor.connect(ctx.destination);
    } catch (err) {
      options.onError(err instanceof Error ? err.message : "Microphone permission denied.");
      this.stop();
    }
  }

  stop(): void {
    this.stopped = true;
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
        if (this.ws.readyState === WebSocket.OPEN && this.appendedSamples >= 6000) {
          this.ws.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
        }
        this.ws.close(1000, "Stopped");
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.itemTexts.clear();
    this.preRoll = [];
    this.hasSpeech = false;
    this.silenceMs = 0;
    this.appendedSamples = 0;
    this.speechStartMs = 0;
    this.sessionReady = false;
  }
}
