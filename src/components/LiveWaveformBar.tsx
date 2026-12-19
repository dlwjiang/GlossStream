import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { Square } from "lucide-react";

export interface LiveAudioSignal {
  analyser: AnalyserNode | null;
  rms: number;
  isSpeaking: boolean;
}

/**
 * Perceptual log-compressed meter mapping raw mic RMS [0, 1] -> [0, 1]
 * so ambient room hum stays at a quiet baseline while soft and loud speech
 * both read clearly without flat-topping.
 */
export function normalizeAudioLevel(rms: number, noiseFloor = 0.003): number {
  if (!Number.isFinite(rms) || rms <= noiseFloor) return 0;
  const adjusted = Math.max(0, rms - noiseFloor);
  const compressed = Math.log1p(adjusted * 48) / Math.log1p(14);
  return Math.max(0, Math.min(1, compressed));
}

/**
 * Samples a circular ring buffer at a fractional delay (in steps behind `headIdx`)
 * using linear interpolation so staggered timeline motion glides cleanly at 60/120fps.
 */
export function sampleRingInterpolated(
  ring: Float32Array,
  headIdx: number,
  delaySteps: number,
): number {
  const len = ring.length;
  if (len === 0) return 0;
  const clampedDelay = Math.max(0, Math.min(len - 2, delaySteps));
  const i0 = Math.floor(clampedDelay);
  const frac = clampedDelay - i0;
  const idx0 = (((headIdx - i0) % len) + len) % len;
  const idx1 = (((headIdx - i0 - 1) % len) + len) % len;
  return ring[idx0] * (1 - frac) + ring[idx1] * frac;
}

/**
 * Computes the live vertical target height [0, 1] for a bar at `distFromHead`
 * by combining:
 *  1) A staggered-delay timeline envelope (your speech propagating right-to-left)
 *  2) Real-time multi-band vocal FFT / harmonic wave motion so bars actively animate up & down
 *  3) Subtle organic breathing motion while listening so the meter always feels alive
 */
export function computeLiveBarTarget(params: {
  delayedAmp: number;
  liveAmp: number;
  bandEnergy: number;
  distFromHead: number;
  visibleBars: number;
  phaseRad: number;
  isVoiced: boolean;
}): number {
  const { delayedAmp, liveAmp, bandEnergy, distFromHead, visibleBars, phaseRad, isVoiced } = params;
  const normPos = visibleBars > 1 ? distFromHead / (visibleBars - 1) : 0;

  // Traveling harmonic ripple gives bars organic up-and-down movement instead of frozen steps
  const waveA = Math.sin(phaseRad * 1.35 - distFromHead * 0.42);
  const waveB = Math.cos(phaseRad * 0.72 + distFromHead * 0.23);
  const harmonic = 0.5 + 0.5 * (0.65 * waveA + 0.35 * waveB); // [0, 1]

  // Leading bars respond immediately to live voice + FFT bands; trailing bars carry staggered timeline
  const headWeight = Math.exp(-distFromHead / 8.5);
  const staggeredCore = delayedAmp * (0.78 + 0.32 * harmonic);
  const liveBurst = liveAmp * (0.55 + 0.65 * bandEnergy) * headWeight;
  // Subtle real-time spectral dance across the whole bar when speaking
  const globalLivePulse = liveAmp * bandEnergy * 0.22 * (1 - normPos * 0.55);

  let target = Math.max(staggeredCore, liveBurst) + globalLivePulse;

  // Soft idle breathing ripple when mic is listening quietly
  const idleBreath = (0.045 + 0.045 * harmonic) * (isVoiced ? 0.4 : 1);
  target = Math.max(target, idleBreath);

  return Math.max(0, Math.min(1, target));
}

interface LiveWaveformBarProps {
  isActive: boolean;
  signalRef: MutableRefObject<LiveAudioSignal>;
  onStop?: () => void;
  className?: string;
}

const RING_SIZE = 320; // ~5.3s at 60Hz timeline clock
const CLOCK_STEP_MS = 1000 / 60;
const STAGGER_STEPS_PER_BAR = 1.85; // ~31ms staggered delay per bar -> fluid wave across width
const BAR_WIDTH = 4;
const BAR_GAP = 4;
const BAR_STEP = BAR_WIDTH + BAR_GAP;

export function LiveWaveformBar({
  isActive,
  signalRef,
  onStop,
  className,
}: LiveWaveformBarProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [speakingLabel, setSpeakingLabel] = useState(false);

  useEffect(() => {
    if (!isActive) {
      setSpeakingLabel(false);
      return;
    }

    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // 60Hz circular timeline buffers for sub-frame staggered delay interpolation
    const ampRing = new Float32Array(RING_SIZE);
    const voicedRing = new Float32Array(RING_SIZE);
    let headIdx = 0;

    // Per-bar smoothed visual heights for snappy spring-damped vertical animation
    let barHeights = new Float32Array(128);
    let timeData: Uint8Array<ArrayBuffer> | null = null;
    let freqData: Uint8Array<ArrayBuffer> | null = null;

    let smoothedLevel = 0;
    let lastFrameTs = performance.now();
    let clockAccumMs = 0;
    let phaseRad = 0;
    let lastSpeakingState = false;
    let speakingHoldUntil = 0;
    let rafId = 0;

    let cssWidth = Math.max(120, container.clientWidth);
    let cssHeight = Math.max(56, container.clientHeight);

    const syncCanvasSize = () => {
      const rect = container.getBoundingClientRect();
      cssWidth = Math.max(120, Math.floor(rect.width));
      cssHeight = Math.max(56, Math.floor(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(cssWidth * dpr);
      canvas.height = Math.floor(cssHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    syncCanvasSize();
    const ro = new ResizeObserver(syncCanvasSize);
    ro.observe(container);

    const drawFrame = (now: number) => {
      const dtMs = Math.min(50, Math.max(1, now - lastFrameTs));
      lastFrameTs = now;
      phaseRad += dtMs * 0.0052; // ~0.83 Hz smooth wave phase

      const sig = signalRef.current;
      let rawRms = sig.rms;
      let hasFreq = false;

      // Read 60/120fps direct Web Audio time-domain & vocal frequency spectrum when available
      if (sig.analyser) {
        const timeLen = sig.analyser.fftSize;
        if (!timeData || timeData.length !== timeLen) {
          timeData = new Uint8Array(new ArrayBuffer(timeLen));
        }
        sig.analyser.getByteTimeDomainData(timeData);
        let sq = 0;
        for (let i = 0; i < timeLen; i++) {
          const v = (timeData[i] - 128) / 128;
          sq += v * v;
        }
        const analyserRms = Math.sqrt(sq / Math.max(1, timeLen));
        rawRms = Math.max(analyserRms, sig.rms * 0.65);

        const freqLen = sig.analyser.frequencyBinCount;
        if (!freqData || freqData.length !== freqLen) {
          freqData = new Uint8Array(new ArrayBuffer(freqLen));
        }
        sig.analyser.getByteFrequencyData(freqData);
        hasFreq = freqLen > 8;
      }

      const targetLevel = normalizeAudioLevel(rawRms);
      // Frame-rate-independent attack/release envelope
      const rateScale = dtMs / CLOCK_STEP_MS;
      const envAlpha = 1 - Math.pow(1 - (targetLevel > smoothedLevel ? 0.48 : 0.2), rateScale);
      smoothedLevel = smoothedLevel + (targetLevel - smoothedLevel) * envAlpha;

      const currentlyVoiced = sig.isSpeaking || targetLevel >= 0.13;
      if (currentlyVoiced) {
        speakingHoldUntil = now + 280;
      }
      const isVoiced = now <= speakingHoldUntil;
      if (isVoiced !== lastSpeakingState) {
        lastSpeakingState = isVoiced;
        setSpeakingLabel(isVoiced);
      }

      // Advance fixed 60Hz timeline clock; keep fractional remainder for silky sub-frame stagger
      clockAccumMs += dtMs;
      if (clockAccumMs > CLOCK_STEP_MS * 10) {
        clockAccumMs = CLOCK_STEP_MS;
      }
      while (clockAccumMs >= CLOCK_STEP_MS) {
        clockAccumMs -= CLOCK_STEP_MS;
        headIdx = (headIdx + 1) % RING_SIZE;
        ampRing[headIdx] = smoothedLevel;
        voicedRing[headIdx] = isVoiced ? 1 : 0;
      }
      const subFrac = clockAccumMs / CLOCK_STEP_MS;

      // Render crisp centered mirrored live pill bars
      ctx.clearRect(0, 0, cssWidth, cssHeight);
      const midY = cssHeight / 2;
      const maxBarH = Math.max(20, cssHeight - 8);

      // Subtle hairline center guide
      ctx.fillStyle = "rgba(161, 161, 170, 0.2)";
      ctx.fillRect(0, Math.round(midY) - 0.5, cssWidth, 1);

      const visibleBars = Math.max(12, Math.min(128, Math.floor((cssWidth - 4) / BAR_STEP)));
      if (barHeights.length < visibleBars) {
        barHeights = new Float32Array(visibleBars);
      }
      const rightEdgeX = cssWidth - 2;

      // Frame-rate-independent per-bar vertical responsiveness (snappy attack, smooth decay)
      const attackAlpha = 1 - Math.pow(1 - 0.42, rateScale);
      const decayAlpha = 1 - Math.pow(1 - 0.19, rateScale);

      for (let i = 0; i < visibleBars; i++) {
        const distFromHead = visibleBars - 1 - i;
        const delaySteps = distFromHead * STAGGER_STEPS_PER_BAR + subFrac;

        const delayedAmp =
          distFromHead === 0
            ? smoothedLevel
            : sampleRingInterpolated(ampRing, headIdx, delaySteps);
        const delayedVoiced =
          distFromHead === 0
            ? isVoiced
              ? 1
              : 0
            : sampleRingInterpolated(voicedRing, headIdx, delaySteps);

        // Map bar index into folded vocal frequency range (~80Hz–4kHz, bins 1..40)
        let bandEnergy = 0.5 + 0.5 * Math.sin(phaseRad * 1.7 + i * 0.55);
        if (hasFreq && freqData) {
          const maxVocalBin = Math.min(freqData.length - 1, 42);
          const folded = Math.abs(((i * 3) % (maxVocalBin * 2)) - maxVocalBin);
          const bin = Math.max(1, Math.min(maxVocalBin, folded));
          const rawBin = (freqData[bin] + freqData[Math.max(1, bin - 1)] * 0.5) / (255 * 1.5);
          bandEnergy = Math.min(1, Math.pow(rawBin, 0.78) * 1.35);
        }

        const barTarget = computeLiveBarTarget({
          delayedAmp,
          liveAmp: smoothedLevel,
          bandEnergy,
          distFromHead,
          visibleBars,
          phaseRad,
          isVoiced,
        });

        const prevH = barHeights[i];
        const nextH =
          prevH + (barTarget - prevH) * (barTarget > prevH ? attackAlpha : decayAlpha);
        barHeights[i] = nextH;

        const barH = Math.max(4, Math.round(4 + nextH * (maxBarH - 4)));
        const x = rightEdgeX - (visibleBars - i) * BAR_STEP;
        const y = midY - barH / 2;
        const r = Math.min(BAR_WIDTH / 2, barH / 2);

        // Gentle left-edge fade so the staggered timeline dissolves cleanly into the paper
        const edgeFade = i < 8 ? 0.22 + (i / 8) * 0.78 : 1;
        const headGlow = Math.exp(-distFromHead / 7.5);
        const energy = Math.max(delayedAmp, nextH * 0.7);

        if (delayedVoiced < 0.15 && energy < 0.11 && (!isVoiced || headGlow < 0.25)) {
          ctx.fillStyle = `rgba(161, 161, 170, ${((0.36 + nextH * 0.45) * edgeFade).toFixed(3)})`;
        } else if (headGlow > 0.22 && (isVoiced || delayedVoiced > 0.35)) {
          // Live leading wave in crisp rose-crimson blending smoothly into editorial ink
          const redMix = Math.min(1, headGlow * 1.15);
          const rCh = Math.round(39 + (225 - 39) * redMix);
          const gCh = Math.round(39 + (29 - 39) * redMix);
          const bCh = Math.round(42 + (72 - 42) * redMix);
          const alphaVal = (0.64 + nextH * 0.34) * edgeFade;
          ctx.fillStyle = `rgba(${rCh}, ${gCh}, ${bCh}, ${alphaVal.toFixed(3)})`;
        } else {
          // Staggered spoken wave in clean editorial charcoal ink
          const alphaVal = (0.48 + nextH * 0.44) * edgeFade;
          ctx.fillStyle = `rgba(39, 39, 42, ${alphaVal.toFixed(3)})`;
        }

        ctx.beginPath();
        ctx.roundRect(x, y, BAR_WIDTH, barH, r);
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(drawFrame);
    };

    rafId = window.requestAnimationFrame(drawFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [isActive, signalRef]);

  if (!isActive) return null;

  return (
    <div
      aria-label="Live microphone waveform"
      className={
        className ??
        "flex shrink-0 items-center gap-3 border-t border-[#e5e2da] bg-[#faf9f6] px-4 py-2.5"
      }
    >
      <div className="flex shrink-0 items-center gap-1.5">
        <span
          className={`inline-block h-2 w-2 rounded-full transition-colors ${
            speakingLabel ? "bg-rose-600 animate-pulse" : "bg-emerald-500"
          }`}
        />
        <span className="font-mono-tabular text-[10px] font-bold uppercase tracking-wider text-zinc-600 w-[64px]">
          {speakingLabel ? "Speaking" : "Listening"}
        </span>
      </div>

      <div ref={containerRef} className="relative h-14 sm:h-16 min-w-0 flex-1 overflow-hidden">
        <canvas ref={canvasRef} className="block h-full w-full" />
      </div>

      {onStop && (
        <button
          type="button"
          onClick={onStop}
          aria-label="Stop microphone"
          title="Stop microphone"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-700 active:scale-[0.98]"
        >
          <Square className="h-3 w-3 fill-current" />
          <span>Stop</span>
        </button>
      )}
    </div>
  );
}
