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

/**
 * Fractional area-weighted boxcar resampler (anti-aliased, zero sample-count jitter
 * at non-integer ratios like 44.1 kHz -> 24 kHz or 44.1 kHz -> 16 kHz).
 */
export function downsampleToRate(
  input: Float32Array,
  inputRate: number,
  targetRate: number,
): Float32Array {
  if (inputRate === targetRate || input.length === 0) return input;
  const ratio = inputRate / targetRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);

  if (ratio <= 1) {
    // Linear interpolation for upsampling
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = input[Math.min(idx, input.length - 1)];
      const b = input[Math.min(idx + 1, input.length - 1)];
      out[i] = a + (b - a) * frac;
    }
    return out;
  }

  for (let i = 0; i < outLen; i++) {
    const startF = i * ratio;
    const endF = Math.min(input.length, (i + 1) * ratio);
    const firstIdx = Math.floor(startF);
    const lastIdx = Math.min(input.length - 1, Math.floor(endF));

    if (firstIdx === lastIdx) {
      out[i] = input[firstIdx];
      continue;
    }

    let acc = 0;
    let weightSum = 0;

    // Leading partial sample
    const leadWeight = firstIdx + 1 - startF;
    acc += input[firstIdx] * leadWeight;
    weightSum += leadWeight;

    // Full interior samples
    for (let j = firstIdx + 1; j < lastIdx; j++) {
      acc += input[j];
      weightSum += 1;
    }

    // Trailing partial sample
    const trailWeight = endF - lastIdx;
    if (trailWeight > 0) {
      acc += input[lastIdx] * trailWeight;
      weightSum += trailWeight;
    }

    out[i] = weightSum > 0 ? acc / weightSum : input[firstIdx];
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
  private captureId = 0;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private chunks: Float32Array[] = [];
  private preRoll: Float32Array[] = [];
  private totalSamples = 0;
  private hasSpeech = false;
  private silenceMs = 0;

  async start(options: {
    onChunk: (wavBlob: Blob, durationSec: number) => void;
    onLevel?: (rms: number) => void;
    onSpeechState?: (isSpeaking: boolean) => void;
    onAnalyser?: (analyser: AnalyserNode) => void;
    onError: (msg: string) => void;
    minChunkSec?: number;
    maxChunkSec?: number;
    pauseMs?: number;
  }): Promise<void> {
    this.stop();
    const captureId = this.captureId;
    const minSamples = (options.minChunkSec ?? 1.2) * 16000;
    const maxSamples = (options.maxChunkSec ?? 8.0) * 16000;
    const pauseLimit = options.pauseMs ?? 680;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (captureId !== this.captureId) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      this.stream = stream;
      const ctx = new AudioContext();
      this.ctx = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      this.analyser = analyser;
      options.onAnalyser?.(analyser);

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
          if (!this.hasSpeech) options.onSpeechState?.(true);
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
            options.onSpeechState?.(false);
            flush();
          }
        }
      };

      const zeroGain = ctx.createGain();
      zeroGain.gain.value = 0;
      source.connect(processor);
      processor.connect(zeroGain);
      zeroGain.connect(ctx.destination);
    } catch (err) {
      if (captureId !== this.captureId) return;
      options.onError(err instanceof Error ? err.message : "Microphone permission denied.");
      this.stop();
    }
  }

  stop(): void {
    this.captureId++;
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
    this.chunks = [];
    this.preRoll = [];
    this.totalSamples = 0;
    this.hasSpeech = false;
    this.silenceMs = 0;
  }
}

/**
 * Lightweight passive mic AnalyserNode tap used alongside Web Speech API so the
 * live waveform visualizer works across every microphone ASR provider.
 */
export class MicWaveformTap {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stopped = false;

  async start(onAnalyser: (analyser: AnalyserNode) => void): Promise<void> {
    this.stop();
    this.stopped = false;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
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
      const ctx = new AudioContext();
      this.ctx = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      this.analyser = analyser;
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
      onAnalyser(analyser);
    } catch {
      // Release any acquired stream if the meter fails. Recognition can continue.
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
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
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
