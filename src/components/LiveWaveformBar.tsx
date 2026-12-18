import { useEffect, useRef, useState, type MutableRefObject } from "react";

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

interface LiveWaveformBarProps {
  isActive: boolean;
  signalRef: MutableRefObject<LiveAudioSignal>;
}

const MAX_BARS = 140;
const BAR_WIDTH = 4;
const BAR_GAP = 3;
const BAR_STEP = BAR_WIDTH + BAR_GAP;
const SAMPLE_INTERVAL_MS = 38; // ~26 bars/sec -> ~3–5s scrolling speech window

export function LiveWaveformBar({ isActive, signalRef }: LiveWaveformBarProps) {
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

    // Circular/scrolling history of normalized bar amplitudes & voiced flags
    const historyAmp: number[] = new Array(MAX_BARS).fill(0);
    const historyVoiced: boolean[] = new Array(MAX_BARS).fill(false);
    let timeData: Uint8Array<ArrayBuffer> | null = null;
    let smoothedLevel = 0;
    let lastPushTs = performance.now();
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
      const sig = signalRef.current;
      let rawRms = sig.rms;

      // Prefer 60fps direct Web Audio time-domain sampling when AnalyserNode is attached
      if (sig.analyser) {
        const len = sig.analyser.fftSize;
        if (!timeData || timeData.length !== len) {
          timeData = new Uint8Array(new ArrayBuffer(len));
        }
        sig.analyser.getByteTimeDomainData(timeData);
        let sq = 0;
        for (let i = 0; i < len; i++) {
          const v = (timeData[i] - 128) / 128;
          sq += v * v;
        }
        const analyserRms = Math.sqrt(sq / Math.max(1, len));
        rawRms = Math.max(analyserRms, sig.rms * 0.65);
      }

      const targetLevel = normalizeAudioLevel(rawRms);
      // Fast attack, smooth release for organic vocal contour
      const alpha = targetLevel > smoothedLevel ? 0.45 : 0.22;
      smoothedLevel = smoothedLevel + (targetLevel - smoothedLevel) * alpha;

      const currentlyVoiced = sig.isSpeaking || targetLevel >= 0.14;
      if (currentlyVoiced) {
        speakingHoldUntil = now + 280;
      }
      const isVoiced = now <= speakingHoldUntil;
      if (isVoiced !== lastSpeakingState) {
        lastSpeakingState = isVoiced;
        setSpeakingLabel(isVoiced);
      }

      // Advance scrolling history on a steady timebase (guard against background-tab time jumps)
      if (now - lastPushTs > SAMPLE_INTERVAL_MS * 10) {
        lastPushTs = now - SAMPLE_INTERVAL_MS;
      }
      while (now - lastPushTs >= SAMPLE_INTERVAL_MS) {
        lastPushTs += SAMPLE_INTERVAL_MS;
        historyAmp.shift();
        historyAmp.push(smoothedLevel);
        historyVoiced.shift();
        historyVoiced.push(isVoiced);
      }

      // Render crisp centered mirrored pill bars
      ctx.clearRect(0, 0, cssWidth, cssHeight);
      const midY = cssHeight / 2;
      const maxBarH = Math.max(16, cssHeight - 8);

      // Subtle hairline center guide
      ctx.fillStyle = "rgba(161, 161, 170, 0.22)";
      ctx.fillRect(0, Math.round(midY) - 0.5, cssWidth, 1);

      const visibleBars = Math.min(MAX_BARS, Math.floor((cssWidth - 4) / BAR_STEP));
      const startIdx = MAX_BARS - visibleBars;
      const rightEdgeX = cssWidth - 2;

      for (let i = 0; i < visibleBars; i++) {
        const histIdx = startIdx + i;
        // Blend live smoothedLevel into the very latest bar so motion stays 60fps smooth
        const amp = histIdx === MAX_BARS - 1 ? smoothedLevel : historyAmp[histIdx];
        const voiced = histIdx === MAX_BARS - 1 ? isVoiced : historyVoiced[histIdx];

        const barH = Math.max(4, Math.round(4 + amp * (maxBarH - 4)));
        const x = rightEdgeX - (visibleBars - i) * BAR_STEP;
        const y = midY - barH / 2;
        const r = Math.min(BAR_WIDTH / 2, barH / 2);

        // Fade oldest left edge gently into the paper background
        const edgeFade = i < 10 ? 0.2 + (i / 10) * 0.8 : 1;
        const distFromHead = visibleBars - 1 - i;

        if (!voiced && amp < 0.08) {
          ctx.fillStyle = `rgba(161, 161, 170, ${(0.42 * edgeFade).toFixed(3)})`;
        } else if (distFromHead < 8 && isVoiced) {
          // Live active leading edge in crisp rose-crimson
          const headMix = 1 - distFromHead / 8;
          const alphaVal = (0.72 + headMix * 0.28) * edgeFade;
          ctx.fillStyle = `rgba(225, 29, 72, ${alphaVal.toFixed(3)})`;
        } else {
          // Recent spoken history in clean editorial ink
          const alphaVal = (0.55 + amp * 0.4) * edgeFade;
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
      className="flex shrink-0 items-center gap-3 border-t border-[#e5e2da] bg-[#faf9f6] px-4 py-2.5"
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
    </div>
  );
}
