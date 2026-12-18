/**
 * Real-time microphone capture with lightweight energy-based VAD chunking (16 kHz mono WAV)
 * plus dropped audio-file chunking so both OpenAI Transcribe and Gemini Audio work smoothly.
 */

export function encodePcm16Wav(samples: Float32Array, sampleRate = 16000): Blob {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export function downsampleToRate(
  input: Float32Array,
  inputRate: number,
  targetRate: number,
): Float32Array {
  if (inputRate === targetRate) return input;
  const ratio = inputRate / targetRate;
  const outLen = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    const count = Math.max(1, end - start);
    for (let j = start; j < end; j++) sum += input[j];
    out[i] = sum / count;
  }
  return out;
}

export function downsampleTo16k(input: Float32Array, inputRate: number): Float32Array {
  return downsampleToRate(input, inputRate, 16000);
}

/** Encode normalized Float32 [-1, 1] mono samples into base64 little-endian PCM16 bytes. */
export function float32ToPcm16Base64(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export class VadMicChunker {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private chunks: Float32Array[] = [];
  private preRoll: Float32Array[] = [];
  private totalSamples = 0;
  private hasSpeech = false;
  private silenceMs = 0;

  async start(options: {
    onChunk: (wavBlob: Blob, durationSec: number) => void;
    onLevel?: (rms: number) => void;
    onError: (msg: string) => void;
    minChunkSec?: number;
    maxChunkSec?: number;
    pauseMs?: number;
  }): Promise<void> {
    this.stop();
    const minSamples = (options.minChunkSec ?? 0.7) * 16000;
    const maxSamples = (options.maxChunkSec ?? 2.2) * 16000;
    const pauseLimit = options.pauseMs ?? 380;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.stream = stream;
      const ctx = new AudioContext();
      this.ctx = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      this.processor = processor;

      const flush = () => {
        if (!this.hasSpeech || this.totalSamples < 4800) {
          this.chunks = [];
          this.totalSamples = 0;
          this.hasSpeech = false;
          this.silenceMs = 0;
          return;
        }
        const merged = new Float32Array(this.totalSamples);
        let off = 0;
        for (const c of this.chunks) {
          merged.set(c, off);
          off += c.length;
        }
        const durSec = merged.length / 16000;
        this.chunks = [];
        this.totalSamples = 0;
        this.hasSpeech = false;
        this.silenceMs = 0;
        options.onChunk(encodePcm16Wav(merged, 16000), durSec);
      };

      processor.onaudioprocess = (ev) => {
        const raw = ev.inputBuffer.getChannelData(0);
        const pcm16k = downsampleTo16k(raw, ctx.sampleRate);
        let sq = 0;
        for (let i = 0; i < pcm16k.length; i++) sq += pcm16k[i] * pcm16k[i];
        const rms = Math.sqrt(sq / Math.max(1, pcm16k.length));
        options.onLevel?.(rms);

        const frameMs = (pcm16k.length / 16000) * 1000;
        if (rms > 0.008) {
          if (!this.hasSpeech && this.preRoll.length > 0) {
            for (const pr of this.preRoll) {
              this.chunks.push(pr);
              this.totalSamples += pr.length;
            }
            this.preRoll = [];
          }
          this.hasSpeech = true;
          this.silenceMs = 0;
        } else if (this.hasSpeech) {
          this.silenceMs += frameMs;
        } else {
          this.preRoll.push(pcm16k);
          if (this.preRoll.length > 2) this.preRoll.shift();
        }

        if (this.hasSpeech) {
          this.chunks.push(pcm16k);
          this.totalSamples += pcm16k.length;
          if (this.totalSamples >= maxSamples || (this.totalSamples >= minSamples && this.silenceMs >= pauseLimit)) {
            flush();
          }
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
    this.chunks = [];
    this.preRoll = [];
    this.totalSamples = 0;
    this.hasSpeech = false;
    this.silenceMs = 0;
  }
}

export async function decodeAudioFileToWavChunks(
  file: File,
  chunkSec = 8,
): Promise<{ blob: Blob; durationSec: number }[]> {
  const arr = await file.arrayBuffer();
  const ctx = new AudioContext();
  try {
    const audioBuf = await ctx.decodeAudioData(arr);
    const mono = new Float32Array(audioBuf.length);
    for (let ch = 0; ch < audioBuf.numberOfChannels; ch++) {
      const data = audioBuf.getChannelData(ch);
      for (let i = 0; i < mono.length; i++) mono[i] += data[i] / audioBuf.numberOfChannels;
    }
    const pcm16k = downsampleTo16k(mono, audioBuf.sampleRate);
    const step = chunkSec * 16000;
    const out: { blob: Blob; durationSec: number }[] = [];
    for (let start = 0; start < pcm16k.length; start += step) {
      const slice = pcm16k.subarray(start, Math.min(pcm16k.length, start + step));
      if (slice.length < 3200) continue;
      out.push({ blob: encodePcm16Wav(slice, 16000), durationSec: slice.length / 16000 });
    }
    return out;
  } finally {
    await ctx.close();
  }
}
