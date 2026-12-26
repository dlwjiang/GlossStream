import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { Mic, Square } from "lucide-react";
import { Button } from "./ui/DesignPrimitives";

export interface LiveAudioSignal {
  analyser: AnalyserNode | null;
  rms: number;
  /** Time of the last provider audio frame, on the performance.now() clock. */
  rmsAt?: number;
  isSpeaking: boolean;
}

/** Compress peaks while preserving differences between soft and loud speech. */
export function normalizeAudioLevel(rms: number, noiseFloor = 0.003): number {
  if (!Number.isFinite(rms) || rms <= noiseFloor) return 0;
  return Math.min(1, Math.log1p((rms - noiseFloor) * 48) / Math.log1p(14));
}

/**
 * Browser speech recognition has no level callbacks. Read the Web Audio tap
 * directly. For providers with audio frames, use a recent RMS as a fallback.
 * null means there is no measurement. Zero means we measured silence.
 */
export function createMicrophoneReader() {
  let samples = new Float32Array(0);
  let bytes = new Uint8Array(0);

  return ({ analyser, rms, rmsAt }: LiveAudioSignal, now: number): number | null => {
    if (analyser && analyser.context.state === "running") {
      try {
        const size = analyser.fftSize;
        let sum = 0;
        if (typeof analyser.getFloatTimeDomainData === "function") {
          if (samples.length !== size) samples = new Float32Array(size);
          analyser.getFloatTimeDomainData(samples);
          for (const sample of samples) sum += sample * sample;
        } else {
          if (bytes.length !== size) bytes = new Uint8Array(size);
          analyser.getByteTimeDomainData(bytes);
          for (const byte of bytes) sum += ((byte - 128) / 128) ** 2;
        }
        const measured = Math.sqrt(sum / size);
        if (Number.isFinite(measured)) return measured;
      } catch {
        // A stream can close between frames. Keep checking for a new source.
      }
    }
    if (rmsAt !== undefined && now >= rmsAt && now - rmsAt <= 500 && Number.isFinite(rms) && rms >= 0) {
      return rms;
    }
    return null;
  };
}

/** Sample the same short audio history at any display width. */
export function sampleRingInterpolated(
  ring: Float32Array,
  headIdx: number,
  delaySteps: number,
): number {
  const len = ring.length;
  if (len === 0) return 0;
  const delay = Math.max(0, Math.min(len - 1, delaySteps));
  const steps = Math.floor(delay);
  const frac = delay - steps;
  const index = (headIdx - steps + len) % len;
  return ring[index] * (1 - frac) + ring[(index + len - 1) % len] * frac;
}

// The neutral guide is always the same thickness. Neither the speech flag
// nor a timer can produce movement or color in the absence of audio.
const GUIDE = 0.05;
export function computeLiveBarTarget(params: {
  delayedAmp: number;
  liveAmp: number;
  distFromHead: number;
  visibleBars?: number;
  bandEnergy?: number;
  phaseRad?: number;
  isVoiced?: boolean;
}): number {
  const amplitude = params.distFromHead === 0 ? params.liveAmp : params.delayedAmp;
  return Math.min(1, Math.max(GUIDE, amplitude));
}

interface LiveWaveformBarProps {
  isActive: boolean;
  signalRef: MutableRefObject<LiveAudioSignal>;
  room?: boolean;
  onStop?: () => void;
  className?: string;
}

type MeterState = "Starting mic…" | "Meter unavailable" | "Listening" | "Audio detected";
const STEP_MS = 40;
const HISTORY_SIZE = 64;

export function LiveWaveformBar({
  isActive,
  signalRef,
  room = false,
  onStop,
  className,
}: LiveWaveformBarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState<MeterState>("Starting mic…");

  useEffect(() => {
    if (!isActive) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const read = createMicrophoneReader();
    const history = new Float32Array(HISTORY_SIZE);
    const startedAt = performance.now();
    let head = 0;
    let lastTick = startedAt - STEP_MS;
    let lastSound = -Infinity;
    let state: MeterState = "Starting mic…";
    let rafId = 0;
    let width = 0;
    let height = 0;
    setStatus(state);

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    observer?.observe(canvas);
    if (!observer) window.addEventListener("resize", resize);

    const draw = (level: number) => {
      if (!ctx || !width || !height) return;
      ctx.clearRect(0, 0, width, height);
      const guide = height * GUIDE;
      ctx.fillStyle = "#c5beb2";
      ctx.fillRect(0, (height - guide) / 2, width, guide);
      if (reduced?.matches) {
        // Show the current level in place without scrolling the waveform.
        ctx.fillStyle = "#c8372d";
        ctx.fillRect(0, height / 2 - 2, width * level, 4);
        return;
      }

      const bars = Math.max(2, Math.min(160, Math.floor(width / 5)));
      const spacing = width / bars;
      for (let i = 0; i < bars; i++) {
        const delayedAmp = sampleRingInterpolated(history, head, i * (HISTORY_SIZE - 1) / (bars - 1));
        const target = computeLiveBarTarget({ liveAmp: level, delayedAmp, distFromHead: i });
        if (target === GUIDE) continue;
        const h = Math.round(height * target);
        ctx.fillStyle = i < 5 ? "#c8372d" : "#4a4640";
        ctx.fillRect(width - (i + 0.8) * spacing, (height - h) / 2, spacing * 0.6, h);
      }
    };

    const frame = () => {
      rafId = window.requestAnimationFrame(frame);
      const now = performance.now();
      const elapsed = now - lastTick;
      if (elapsed < STEP_MS) return;
      // Never replay the previous waveform after a background-tab pause.
      if (elapsed > 250) history.fill(0);
      lastTick = now - (elapsed % STEP_MS);
      const rms = read(signalRef.current, now);
      const level = normalizeAudioLevel(rms ?? 0);
      if (level >= 0.12) lastSound = now;
      const next: MeterState = rms === null
        ? now - startedAt < 2000 ? "Starting mic…" : "Meter unavailable"
        : now - lastSound < 400 ? "Audio detected" : "Listening";
      if (next !== state) {
        state = next;
        setStatus(next);
      }
      head = (head + 1) % HISTORY_SIZE;
      history[head] = level;
      draw(level);
    };
    frame();

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      if (!observer) window.removeEventListener("resize", resize);
    };
  }, [isActive, signalRef]);

  if (!isActive) return null;

  return (
    <div
      role="group"
      aria-label="Live microphone waveform"
      className={className ?? "shrink-0 border-b border-[var(--gs-border-subtle)] px-[clamp(18px,4.6vw,46px)] py-1"}
    >
      <div className={"mx-auto flex w-full items-center gap-3 " + (room
        ? "max-w-[min(79vw,1320px)] text-base"
        : "max-w-[690px] text-xs")}>
        <span className="flex shrink-0 items-center gap-1.5 font-medium text-[var(--gs-ink-2)]">
          <Mic className="size-[1.2em] text-[var(--gs-live)]" aria-hidden="true" />
          <span className="grid">
            <span aria-hidden="true" className="invisible col-start-1 row-start-1">Meter unavailable</span>
            <span className="col-start-1 row-start-1">{status}</span>
          </span>
        </span>
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className={"block min-w-0 flex-1 " + (room ? "h-8" : "h-6")}
        />
        {onStop && (
          <Button variant="live" size="sm" onClick={onStop} aria-label="Stop microphone" title="Stop microphone">
            <Square className="h-3 w-3 fill-current" />
            Stop
          </Button>
        )}
      </div>
    </div>
  );
}
