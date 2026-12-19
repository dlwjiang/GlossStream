import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { getGlossColor } from "../lib/glossColors";
import type { ThrowAnimationEvent } from "../types";
import {
  PixelListener,
  PixelScanner,
  PixelScribe,
  PixelSpark,
  PixelSurprise,
} from "./PixelCreatures";

interface BoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface ScanningOverlayAnchor {
  uttId: string;
  bands: BoxRect[];
  critterX: number;
  critterY: number;
  glideDx: number;
}

interface PointAnchor {
  id: string;
  x: number;
  y: number;
}

interface CaughtHaloAnchor {
  key: string;
  rect: BoxRect;
}

interface ScribeOverlayAnchor {
  glossId: string;
  cardRect: BoxRect;
  isStreaming: boolean;
}

interface ActiveFlight {
  event: ThrowAnimationEvent;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
  peakY: number;
  delayMs: number;
}

interface OverlaySnapshot {
  transcriptClip: BoxRect | null;
  glossClip: BoxRect | null;
  scanners: ScanningOverlayAnchor[];
  listeners: PointAnchor[];
  caughtHalos: CaughtHaloAnchor[];
  scribes: ScribeOverlayAnchor[];
  sparks: PointAnchor[];
}

export interface ProjectorFxOverlayProps {
  enabled: boolean;
  scanningUttIds: string[];
  partialUttIds: string[];
  newlyCaughtKeys: string[];
  activeScribeGlossIds: string[];
  streamingGlossIds: Set<string>;
  finishedSparkGlossIds: string[];
  throwEvents: ThrowAnimationEvent[];
  onThrowComplete: (id: string) => void;
}

function escapeAttr(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function toBoxRect(r: DOMRect): BoxRect {
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/**
 * Extracts clean line-by-line rects for an inline clause node using Range.getClientRects(),
 * merging fragments that share the same visual line so multi-line wrapped clauses get
 * crisp translucent overhead-projector highlighter bands.
 */
function measureClauseLineRects(el: Element): BoxRect[] {
  const range = document.createRange();
  range.selectNodeContents(el);
  const raw = Array.from(range.getClientRects()).filter(
    (r) => r.width >= 3 && r.height >= 6,
  );
  if (raw.length === 0) {
    const fallback = el.getBoundingClientRect();
    return fallback.width >= 3 && fallback.height >= 6 ? [toBoxRect(fallback)] : [];
  }

  const lines: BoxRect[] = [];
  for (const r of raw) {
    const existing = lines.find((line) => Math.abs(line.top - r.top) <= 6);
    if (existing) {
      const minLeft = Math.min(existing.left, r.left);
      const maxRight = Math.max(existing.left + existing.width, r.right);
      const minTop = Math.min(existing.top, r.top);
      const maxBottom = Math.max(existing.top + existing.height, r.bottom);
      existing.left = minLeft;
      existing.top = minTop;
      existing.width = maxRight - minLeft;
      existing.height = maxBottom - minTop;
    } else {
      lines.push(toBoxRect(r));
    }
  }
  return lines;
}

const EMPTY_SNAPSHOT: OverlaySnapshot = {
  transcriptClip: null,
  glossClip: null,
  scanners: [],
  listeners: [],
  caughtHalos: [],
  scribes: [],
  sparks: [],
};

/**
 * Transparent Overhead-Projector Animation Layer.
 *
 * Rides cleanly on top of the app (`pointer-events-none fixed inset-0 z-40`) so the
 * transcript text and gloss cards underneath have ZERO layout shift or inline clutter.
 * Critters highlight, scan, scribble, pop "!", and toss concept chips purely on this
 * translucent acetate layer.
 */
export function ProjectorFxOverlay({
  enabled,
  scanningUttIds,
  partialUttIds,
  newlyCaughtKeys,
  activeScribeGlossIds,
  streamingGlossIds,
  finishedSparkGlossIds,
  throwEvents,
  onThrowComplete,
}: ProjectorFxOverlayProps) {
  const [snap, setSnap] = useState<OverlaySnapshot>(EMPTY_SNAPSHOT);
  const [flights, setFlights] = useState<ActiveFlight[]>([]);
  const scheduledThrowIdsRef = useRef<Set<string>>(new Set());

  const hasActiveAnchors =
    scanningUttIds.length > 0 ||
    partialUttIds.length > 0 ||
    newlyCaughtKeys.length > 0 ||
    activeScribeGlossIds.length > 0 ||
    finishedSparkGlossIds.length > 0;

  const measureAll = useCallback(() => {
    if (!enabled || !hasActiveAnchors) {
      setSnap(EMPTY_SNAPSHOT);
      return;
    }

    const transcriptEl = document.querySelector('[data-transcript-stage="true"]');
    const glossEl = document.querySelector('[data-gloss-landing="true"]');
    const transcriptClip = transcriptEl ? toBoxRect(transcriptEl.getBoundingClientRect()) : null;
    const glossClip = glossEl ? toBoxRect(glossEl.getBoundingClientRect()) : null;

    // 1) Scanning clauses -> line-by-line projector highlighter bands + gliding Pixel Scanner
    const scanners: ScanningOverlayAnchor[] = [];
    if (transcriptClip) {
      for (const uttId of scanningUttIds) {
        const el = document.querySelector(`[data-utt-clause="${escapeAttr(uttId)}"]`);
        if (!el) continue;
        const bands = measureClauseLineRects(el);
        if (bands.length === 0) continue;
        const lead = bands[0];
        const glideDx = Math.min(96, Math.max(16, lead.width - 28));
        scanners.push({
          uttId,
          bands: bands.map((b) => ({
            left: b.left - transcriptClip.left - 3,
            top: b.top - transcriptClip.top - 1,
            width: b.width + 6,
            height: b.height + 2,
          })),
          critterX: lead.left - transcriptClip.left + 4,
          critterY: Math.max(2, lead.top - transcriptClip.top - 22),
          glideDx,
        });
      }
    }

    // 2) Live partial ASR tail -> floating Pixel Listener beside active speech cursor
    const listeners: PointAnchor[] = [];
    if (transcriptClip) {
      for (const uttId of partialUttIds) {
        // Don't double-stack listener on a clause that is already scanning
        if (scanningUttIds.includes(uttId)) continue;
        const el = document.querySelector(`[data-utt-partial-tail="${escapeAttr(uttId)}"]`);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        listeners.push({
          id: uttId,
          x: Math.min(transcriptClip.width - 26, Math.max(6, r.right - transcriptClip.left + 6)),
          y: r.top - transcriptClip.top - 4,
        });
      }
    }

    // 3) Newly caught phrases -> translucent golden halo + popping "!" above phrase
    const caughtHalos: CaughtHaloAnchor[] = [];
    if (transcriptClip) {
      for (const key of newlyCaughtKeys) {
        const matches = document.querySelectorAll(`[data-phrase-key="${escapeAttr(key)}"]`);
        const el = matches.length > 0 ? matches[matches.length - 1] : null;
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        caughtHalos.push({
          key,
          rect: {
            left: r.left - transcriptClip.left,
            top: r.top - transcriptClip.top,
            width: r.width,
            height: r.height,
          },
        });
      }
    }

    // 4) Active streaming / freshly landed gloss cards -> Pixel Scribe perched on card corner + scribble SVG
    const scribes: ScribeOverlayAnchor[] = [];
    if (glossClip) {
      for (const glossId of activeScribeGlossIds) {
        const el = document.querySelector(`[data-gloss-id="${escapeAttr(glossId)}"]`);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        scribes.push({
          glossId,
          cardRect: {
            left: r.left - glossClip.left,
            top: r.top - glossClip.top,
            width: r.width,
            height: r.height,
          },
          isStreaming: streamingGlossIds.has(glossId),
        });
      }
    }

    // 5) Just-finished gloss cards -> brief golden sparkle burst on card rim
    const sparks: PointAnchor[] = [];
    if (glossClip) {
      for (const glossId of finishedSparkGlossIds) {
        if (activeScribeGlossIds.includes(glossId)) continue;
        const el = document.querySelector(`[data-gloss-id="${escapeAttr(glossId)}"]`);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        sparks.push({
          id: glossId,
          x: r.right - glossClip.left - 18,
          y: Math.max(4, r.top - glossClip.top - 6),
        });
      }
    }

    setSnap({
      transcriptClip,
      glossClip,
      scanners,
      listeners,
      caughtHalos,
      scribes,
      sparks,
    });
  }, [
    enabled,
    hasActiveAnchors,
    scanningUttIds,
    partialUttIds,
    newlyCaughtKeys,
    activeScribeGlossIds,
    streamingGlossIds,
    finishedSparkGlossIds,
  ]);

  // Keep projector overlay synced to scrolling, resizing, and dynamic text growth ONLY while active
  useEffect(() => {
    if (!enabled || !hasActiveAnchors) {
      setSnap(EMPTY_SNAPSHOT);
      return;
    }

    measureAll();
    const intervalId = window.setInterval(measureAll, 90);
    const onScrollOrResize = () => measureAll();
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [enabled, hasActiveAnchors, measureAll]);

  // Launch parabolic concept tosses from exact Transcript phrase rect -> Gloss board landing rect
  useEffect(() => {
    if (!enabled || throwEvents.length === 0) return;

    const fresh = throwEvents.filter((ev) => !scheduledThrowIdsRef.current.has(ev.id));
    if (fresh.length === 0) return;

    const rafId = window.requestAnimationFrame(() => {
      const nextFlights: ActiveFlight[] = [];

      fresh.forEach((ev, batchIdx) => {
        if (scheduledThrowIdsRef.current.has(ev.id)) return;
        scheduledThrowIdsRef.current.add(ev.id);

        const safeUtt = escapeAttr(ev.utteranceId);
        const safeKey = escapeAttr(ev.key);

        const sourceEl =
          document.querySelector(`[data-utt-span="${safeUtt}:${safeKey}"]`) ??
          document.querySelector(`[data-phrase-key="${safeKey}"]`) ??
          document.querySelector('[data-transcript-stage="true"]');

        const targetEl =
          document.querySelector(`[data-gloss-card="${safeKey}"]`) ??
          document.querySelector('[data-gloss-landing="true"]');

        if (!sourceEl || !targetEl) {
          scheduledThrowIdsRef.current.delete(ev.id);
          onThrowComplete(ev.id);
          return;
        }

        const sRect = sourceEl.getBoundingClientRect();
        const tRect = targetEl.getBoundingClientRect();

        const startX = sRect.left + Math.min(sRect.width / 2, 110);
        const startY = sRect.top + sRect.height / 2;
        const endX = tRect.left + Math.min(84, tRect.width * 0.25);
        const endY = tRect.top + Math.min(28, tRect.height * 0.35);

        const dx = endX - startX;
        const dy = endY - startY;
        const peakY = Math.min(0, dy) - Math.min(95, Math.max(46, Math.abs(dx) * 0.16));

        nextFlights.push({
          event: ev,
          startX,
          startY,
          dx,
          dy,
          peakY,
          delayMs: batchIdx * 90,
        });
      });

      if (nextFlights.length > 0) {
        setFlights((prev) => [...prev, ...nextFlights]);
        for (const fl of nextFlights) {
          window.setTimeout(() => {
            scheduledThrowIdsRef.current.delete(fl.event.id);
            setFlights((prev) => prev.filter((item) => item.event.id !== fl.event.id));
            onThrowComplete(fl.event.id);
          }, 640 + fl.delayMs);
        }
      }
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [throwEvents, enabled, onThrowComplete]);

  if (!enabled) return null;
  const hasAnythingToRender =
    flights.length > 0 ||
    snap.scanners.length > 0 ||
    snap.listeners.length > 0 ||
    snap.caughtHalos.length > 0 ||
    snap.scribes.length > 0 ||
    snap.sparks.length > 0;
  if (!hasAnythingToRender) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
    >
      {/* Transcript Pane Overhead-Projector Sheet (clipped to transcript viewport) */}
      {snap.transcriptClip &&
        (snap.scanners.length > 0 || snap.listeners.length > 0 || snap.caughtHalos.length > 0) && (
          <div
            className="fixed overflow-hidden"
            style={{
              left: `${snap.transcriptClip.left}px`,
              top: `${snap.transcriptClip.top}px`,
              width: `${snap.transcriptClip.width}px`,
              height: `${snap.transcriptClip.height}px`,
            }}
          >
            {/* Translucent line-by-line projector highlighter bands + gliding Pixel Scanner */}
            {snap.scanners.map((sc) => (
              <div key={sc.uttId}>
                {sc.bands.map((band, idx) => (
                  <div
                    key={`${sc.uttId}_b_${idx}`}
                    className="projector-highlight-band absolute"
                    style={{
                      left: `${band.left}px`,
                      top: `${band.top}px`,
                      width: `${band.width}px`,
                      height: `${band.height}px`,
                    }}
                  />
                ))}
                <div
                  className="projector-scanner-glide absolute flex items-center gap-1"
                  style={
                    {
                      left: `${sc.critterX}px`,
                      top: `${sc.critterY}px`,
                      "--scan-glide-x": `${sc.glideDx}px`,
                    } as CSSProperties
                  }
                >
                  <PixelScanner size={22} />
                  <span className="rounded-md bg-zinc-900/85 px-1.5 py-[1px] font-mono-tabular text-[10px] font-medium tracking-tight text-white shadow-xs">
                    scanning
                  </span>
                </div>
              </div>
            ))}

            {/* Floating Pixel Listener beside live speech cursor */}
            {snap.listeners.map((pt) => (
              <div
                key={`lst_${pt.id}`}
                className="absolute"
                style={{ left: `${pt.x}px`, top: `${pt.y}px` }}
              >
                <PixelListener size={22} />
              </div>
            ))}

            {/* Translucent golden catch ring + popping "!" above newly detected phrases */}
            {snap.caughtHalos.map((halo) => (
              <div
                key={`halo_${halo.key}`}
                className="absolute"
                style={{
                  left: `${halo.rect.left - 3}px`,
                  top: `${halo.rect.top - 2}px`,
                  width: `${halo.rect.width + 6}px`,
                  height: `${halo.rect.height + 4}px`,
                }}
              >
                <div className="projector-catch-halo h-full w-full rounded-[4px] border border-amber-500/45 bg-amber-300/10" />
                <div className="absolute -top-6 left-1/2">
                  <PixelSurprise size={20} />
                </div>
              </div>
            ))}
          </div>
        )}

      {/* Gloss Board Overhead-Projector Sheet (clipped to gloss board viewport) */}
      {snap.glossClip && (snap.scribes.length > 0 || snap.sparks.length > 0) && (
        <div
          className="fixed overflow-hidden"
          style={{
            left: `${snap.glossClip.left}px`,
            top: `${snap.glossClip.top}px`,
            width: `${snap.glossClip.width}px`,
            height: `${snap.glossClip.height}px`,
          }}
        >
          {/* Pixel Scribe owl perched on active card rim + translucent projector scribble stroke */}
          {snap.scribes.map((sc) => {
            const topPos = Math.max(2, sc.cardRect.top - 13);
            const rightPos = Math.max(8, sc.cardRect.left + sc.cardRect.width - 122);
            return (
              <div key={`scr_${sc.glossId}`}>
                {/* Subtle translucent acetate rim highlight along card perimeter */}
                <div
                  className="absolute rounded-xl border border-emerald-600/30 bg-emerald-400/[0.02]"
                  style={{
                    left: `${sc.cardRect.left}px`,
                    top: `${sc.cardRect.top}px`,
                    width: `${sc.cardRect.width}px`,
                    height: `${sc.cardRect.height}px`,
                  }}
                />
                {/* Perched Pixel Scribe + animated projector scribble squiggle */}
                <div
                  className="absolute flex items-center gap-1.5"
                  style={{
                    left: `${rightPos}px`,
                    top: `${topPos}px`,
                  }}
                >
                  <svg
                    width="34"
                    height="12"
                    viewBox="0 0 34 12"
                    fill="none"
                    className="overflow-visible"
                  >
                    <path
                      d="M2 8 C 7 2, 12 10, 17 5 C 22 1, 27 9, 32 4"
                      stroke="#059669"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      className="projector-scribble-path"
                    />
                  </svg>
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/90 bg-white/95 px-2 py-0.5 shadow-xs backdrop-blur-[1px]">
                    <PixelScribe size={18} isWriting />
                    <span className="font-mono-tabular text-[10px] font-medium text-zinc-700">
                      {sc.isStreaming ? "writing" : "noted"}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Brief golden sparkle burst when a card finishes writing */}
          {snap.sparks.map((pt) => (
            <div
              key={`spk_${pt.id}`}
              className="absolute"
              style={{ left: `${pt.x}px`, top: `${pt.y}px` }}
            >
              <PixelSpark size={18} />
            </div>
          ))}
        </div>
      )}

      {/* Unclipped Full-Viewport Parabolic Flying Concept Parcels (Transcript -> Gloss Board) */}
      {flights.map((fl) => {
        const color = getGlossColor(fl.event.colorIdx);
        const seqNum = fl.event.colorIdx + 1;
        const xStyle = {
          left: `${fl.startX}px`,
          top: `${fl.startY}px`,
          "--throw-dx": `${fl.dx}px`,
          animationDelay: `${fl.delayMs}ms`,
        } as CSSProperties;
        const yStyle = {
          "--throw-dy": `${fl.dy}px`,
          "--throw-peak-y": `${fl.peakY}px`,
          animationDelay: `${fl.delayMs}ms`,
        } as CSSProperties;

        return (
          <div
            key={fl.event.id}
            style={xStyle}
            className="flying-concept-x fixed -translate-x-1/2 -translate-y-1/2"
          >
            <div style={yStyle} className="flying-concept-y">
              <div
                style={{
                  borderColor: color.border,
                  boxShadow: "0 8px 20px rgba(24,24,27,0.12)",
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border bg-white/95 px-2.5 py-1 text-xs font-medium text-zinc-900 whitespace-nowrap"
              >
                <span
                  className="inline-flex h-4 min-w-4 items-center justify-center rounded-[4px] px-1 font-mono-tabular text-[10px] font-semibold leading-none"
                  style={{
                    backgroundColor: color.bg,
                    color: color.dot,
                    border: `1px solid ${color.border}`,
                  }}
                >
                  {seqNum}
                </span>
                <span>{fl.event.phrase}</span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
