import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { getGlossColor } from "../lib/glossColors";
import {
  assignWorkersToTargets,
  createPhysicalWorker,
  stepPhysicalWorker,
  type PhysicalWorker,
  type WorkerPhase,
  type WorkerTarget,
} from "../lib/workerPhysics";
import type { ThrowAnimationEvent } from "../types";
import {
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

interface BandEntry {
  uttId: string;
  bands: BoxRect[];
  visible: boolean;
  firstSeenMs: number;
  fadeStartMs: number | null;
}

interface RimEntry {
  glossId: string;
  rect: BoxRect;
  visible: boolean;
  firstSeenMs: number;
  fadeStartMs: number | null;
}

interface CaughtHaloAnchor {
  key: string;
  rect: BoxRect;
}

interface PointAnchor {
  id: string;
  x: number;
  y: number;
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
  bands: Array<{ uttId: string; bands: BoxRect[]; visible: boolean }>;
  rims: Array<{ glossId: string; rect: BoxRect; visible: boolean }>;
  caughtHalos: CaughtHaloAnchor[];
  sparks: PointAnchor[];
}

export interface ProjectorFxOverlayProps {
  enabled: boolean;
  scanningUttIds: string[];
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

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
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
  bands: [],
  rims: [],
  caughtHalos: [],
  sparks: [],
};

const BAND_MIN_HOLD_MS = 580;
const BAND_FADE_MS = 360;
const RIM_MIN_HOLD_MS = 650;
const RIM_FADE_MS = 380;

/**
 * Transparent Overhead-Projector Animation Layer with Persistent Physical Workers.
 *
 * Rides cleanly on top of the app (`pointer-events-none fixed inset-0 z-40`) so the
 * transcript text and gloss cards underneath have ZERO layout shift or inline clutter.
 *
 * Instead of teleporting critters in and out of existence on fast API calls, a small
 * persistent crew (1 Scout on Transcript + 2 Scribes on Gloss Board) always occupies
 * physical space: resting calmly on their home perches when idle, gliding smoothly
 * through 2D spacetime to active clauses/cards with critically-damped physics, holding
 * natural minimum work beats, and gliding home when finished.
 */
export function ProjectorFxOverlay({
  enabled,
  scanningUttIds,
  newlyCaughtKeys,
  activeScribeGlossIds,
  streamingGlossIds,
  finishedSparkGlossIds,
  throwEvents,
  onThrowComplete,
}: ProjectorFxOverlayProps) {
  const [snap, setSnap] = useState<OverlaySnapshot>(EMPTY_SNAPSHOT);
  const [flights, setFlights] = useState<ActiveFlight[]>([]);
  const [workersReady, setWorkersReady] = useState(false);
  const [workerPhases, setWorkerPhases] = useState<Record<string, WorkerPhase>>({
    "scout-1": "home",
    "scribe-1": "home",
    "scribe-2": "home",
  });

  // Persistent physical worker instances (object permanence across the entire session)
  const scoutsRef = useRef<PhysicalWorker[]>([createPhysicalWorker("scout-1", "scanner")]);
  const scribesRef = useRef<PhysicalWorker[]>([
    createPhysicalWorker("scribe-1", "scribe"),
    createPhysicalWorker("scribe-2", "scribe"),
  ]);

  // Direct DOM refs updated at 60/120fps in rAF (zero React re-renders per motion frame)
  const workerNodeRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const workerSpriteRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Smooth fade-hold registries so projector highlight bands & card rims never hard-flicker
  const bandRegistryRef = useRef<Map<string, BandEntry>>(new Map());
  const rimRegistryRef = useRef<Map<string, RimEntry>>(new Map());
  const scheduledThrowIdsRef = useRef<Set<string>>(new Set());

  // Latest prop snapshots for the persistent rAF physics loop
  const propsRef = useRef({
    scanningUttIds,
    newlyCaughtKeys,
    activeScribeGlossIds,
    streamingGlossIds,
    finishedSparkGlossIds,
  });
  propsRef.current = {
    scanningUttIds,
    newlyCaughtKeys,
    activeScribeGlossIds,
    streamingGlossIds,
    finishedSparkGlossIds,
  };

  const syncDomAndAssignments = useCallback((nowMs: number) => {
    const {
      scanningUttIds: curScanning,
      newlyCaughtKeys: curCaught,
      activeScribeGlossIds: curScribes,
      finishedSparkGlossIds: curSparks,
    } = propsRef.current;

    const transcriptEl = document.querySelector('[data-transcript-stage="true"]');
    const glossEl = document.querySelector('[data-gloss-landing="true"]');
    const transcriptClip = transcriptEl ? toBoxRect(transcriptEl.getBoundingClientRect()) : null;
    const glossClip = glossEl ? toBoxRect(glossEl.getBoundingClientRect()) : null;

    // 1) Measure scanning clauses & maintain smooth-fade band registry
    const activeScanSet = new Set(curScanning);
    const scoutTargets: WorkerTarget[] = [];
    if (transcriptClip) {
      for (const uttId of curScanning) {
        const el = document.querySelector(`[data-utt-clause="${escapeAttr(uttId)}"]`);
        if (!el) continue;
        const rawBands = measureClauseLineRects(el);
        if (rawBands.length === 0) continue;

        const relBands = rawBands.map((b) => ({
          left: b.left - transcriptClip.left - 3,
          top: b.top - transcriptClip.top - 1,
          width: b.width + 6,
          height: b.height + 2,
        }));

        const existing = bandRegistryRef.current.get(uttId);
        if (existing) {
          existing.bands = relBands;
          existing.visible = true;
          existing.fadeStartMs = null;
        } else {
          bandRegistryRef.current.set(uttId, {
            uttId,
            bands: relBands,
            visible: true,
            firstSeenMs: nowMs,
            fadeStartMs: null,
          });
        }

        // Target Scout to the last visible line of the clause (where live rolling clauses grow)
        const lead = rawBands[rawBands.length - 1];
        const targetX = clamp(
          lead.left + 6,
          transcriptClip.left + 12,
          transcriptClip.left + transcriptClip.width - 42,
        );
        const targetY = clamp(
          lead.top - 22,
          transcriptClip.top + 8,
          transcriptClip.top + transcriptClip.height - 28,
        );
        scoutTargets.push({
          id: uttId,
          x: targetX,
          y: targetY,
          spanWidth: Math.min(110, Math.max(0, lead.width - 36)),
        });
      }
    }

    // Smoothly fade out finished bands after minimum calm hold
    const renderedBands: OverlaySnapshot["bands"] = [];
    for (const [uttId, entry] of bandRegistryRef.current.entries()) {
      if (!activeScanSet.has(uttId)) {
        const elapsed = nowMs - entry.firstSeenMs;
        if (elapsed >= BAND_MIN_HOLD_MS) {
          entry.visible = false;
          if (entry.fadeStartMs === null) entry.fadeStartMs = nowMs;
          if (nowMs - entry.fadeStartMs >= BAND_FADE_MS) {
            bandRegistryRef.current.delete(uttId);
            continue;
          }
        }
      }
      renderedBands.push({ uttId, bands: entry.bands, visible: entry.visible });
    }

    // Assign persistent Scout on Transcript pane (home perch at bottom-right of transcript viewport)
    if (transcriptClip && transcriptClip.width > 60 && transcriptClip.height > 60) {
      assignWorkersToTargets({
        workers: scoutsRef.current,
        targets: scoutTargets,
        homes: [
          {
            x: transcriptClip.left + transcriptClip.width - 36,
            y: transcriptClip.top + transcriptClip.height - 28,
          },
        ],
        nowMs,
        minDwellMs: 850,
      });
    }

    // 2) Measure active gloss cards & maintain smooth-fade rim registry + Scribe targets
    const activeScribeSet = new Set(curScribes);
    const scribeTargets: WorkerTarget[] = [];
    if (glossClip) {
      for (const glossId of curScribes) {
        const el = document.querySelector(`[data-gloss-id="${escapeAttr(glossId)}"]`);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;

        const relRect: BoxRect = {
          left: r.left - glossClip.left,
          top: r.top - glossClip.top,
          width: r.width,
          height: r.height,
        };
        const existing = rimRegistryRef.current.get(glossId);
        if (existing) {
          existing.rect = relRect;
          existing.visible = true;
          existing.fadeStartMs = null;
        } else {
          rimRegistryRef.current.set(glossId, {
            glossId,
            rect: relRect,
            visible: true,
            firstSeenMs: nowMs,
            fadeStartMs: null,
          });
        }

        // Only send a Scribe if the card is inside the visible Gloss viewport
        if (r.bottom > glossClip.top + 8 && r.top < glossClip.top + glossClip.height - 8) {
          scribeTargets.push({
            id: glossId,
            x: clamp(
              r.right - 34,
              glossClip.left + 20,
              glossClip.left + glossClip.width - 28,
            ),
            y: clamp(
              r.top - 12,
              glossClip.top + 6,
              glossClip.top + glossClip.height - 28,
            ),
          });
        }
      }
    }

    const renderedRims: OverlaySnapshot["rims"] = [];
    for (const [glossId, entry] of rimRegistryRef.current.entries()) {
      if (!activeScribeSet.has(glossId)) {
        const elapsed = nowMs - entry.firstSeenMs;
        if (elapsed >= RIM_MIN_HOLD_MS) {
          entry.visible = false;
          if (entry.fadeStartMs === null) entry.fadeStartMs = nowMs;
          if (nowMs - entry.fadeStartMs >= RIM_FADE_MS) {
            rimRegistryRef.current.delete(glossId);
            continue;
          }
        }
      }
      renderedRims.push({ glossId, rect: entry.rect, visible: entry.visible });
    }

    // Assign persistent Scribes on Gloss Board (home perches side-by-side in bottom-right corner)
    if (glossClip && glossClip.width > 80 && glossClip.height > 60) {
      assignWorkersToTargets({
        workers: scribesRef.current,
        targets: scribeTargets,
        homes: [
          {
            x: glossClip.left + glossClip.width - 36,
            y: glossClip.top + glossClip.height - 28,
          },
          {
            x: glossClip.left + glossClip.width - 66,
            y: glossClip.top + glossClip.height - 28,
          },
        ],
        nowMs,
        minDwellMs: 950,
      });
    }

    if (
      scoutsRef.current[0].initialized &&
      scribesRef.current[0].initialized
    ) {
      setWorkersReady(true);
    }

    // 3) Newly caught phrases -> translucent golden halo + popping "!"
    const caughtHalos: CaughtHaloAnchor[] = [];
    if (transcriptClip) {
      for (const key of curCaught) {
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

    // 4) Just-finished gloss cards -> brief golden sparkle on card rim
    const sparks: PointAnchor[] = [];
    if (glossClip) {
      for (const glossId of curSparks) {
        if (activeScribeSet.has(glossId)) continue;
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
      bands: renderedBands,
      rims: renderedRims,
      caughtHalos,
      sparks,
    });
  }, []);

  // Re-measure immediately whenever scanning/scribing/catch props change
  useEffect(() => {
    if (!enabled) {
      setSnap(EMPTY_SNAPSHOT);
      bandRegistryRef.current.clear();
      rimRegistryRef.current.clear();
      return;
    }
    syncDomAndAssignments(performance.now());
  }, [
    enabled,
    scanningUttIds,
    newlyCaughtKeys,
    activeScribeGlossIds,
    finishedSparkGlossIds,
    syncDomAndAssignments,
  ]);

  // Continuous 60/120fps physical spacetime loop for the persistent workers
  useEffect(() => {
    if (!enabled) return;

    let rafId = 0;
    let lastFrameMs = performance.now();
    let lastMeasureMs = 0;
    let lastPhaseSnapshot = "";

    const tick = (nowMs: number) => {
      const dtSec = (nowMs - lastFrameMs) / 1000;
      lastFrameMs = nowMs;

      // Refresh DOM anchors & assignments at ~11Hz (plus immediate sync on scroll/resize/props)
      if (nowMs - lastMeasureMs >= 90) {
        lastMeasureMs = nowMs;
        syncDomAndAssignments(nowMs);
      }

      const allWorkers = [...scoutsRef.current, ...scribesRef.current];
      const nextPhases: Record<string, WorkerPhase> = {};
      let phaseKey = "";

      for (const w of allWorkers) {
        stepPhysicalWorker(w, dtSec, nowMs);
        nextPhases[w.id] = w.phase;
        phaseKey += `${w.id}:${w.phase};`;

        // Write GPU transform directly to DOM ref — zero React render cost!
        const outer = workerNodeRefs.current[w.id];
        if (outer && w.initialized) {
          outer.style.transform = `translate3d(${w.x.toFixed(1)}px, ${w.y.toFixed(1)}px, 0)`;
        }
        const inner = workerSpriteRefs.current[w.id];
        if (inner && w.initialized) {
          inner.style.transform = `scaleX(${w.facing}) rotate(${w.tiltDeg.toFixed(1)}deg)`;
        }
      }

      if (phaseKey !== lastPhaseSnapshot) {
        lastPhaseSnapshot = phaseKey;
        setWorkerPhases(nextPhases);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const onScrollOrResize = () => {
      syncDomAndAssignments(performance.now());
    };
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [enabled, syncDomAndAssignments]);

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

  const scoutPhase = workerPhases["scout-1"] ?? "home";
  const scribe1Phase = workerPhases["scribe-1"] ?? "home";
  const scribe2Phase = workerPhases["scribe-2"] ?? "home";

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
    >
      {/* Transcript Pane Overhead-Projector Sheet (smoothly fading bands & catch halos) */}
      {snap.transcriptClip && (snap.bands.length > 0 || snap.caughtHalos.length > 0) && (
        <div
          className="fixed overflow-hidden"
          style={{
            left: `${snap.transcriptClip.left}px`,
            top: `${snap.transcriptClip.top}px`,
            width: `${snap.transcriptClip.width}px`,
            height: `${snap.transcriptClip.height}px`,
          }}
        >
          {snap.bands.map((entry) => (
            <div
              key={entry.uttId}
              className="projector-fade-surface"
              style={{ opacity: entry.visible ? 1 : 0 }}
            >
              {entry.bands.map((band, idx) => (
                <div
                  key={`${entry.uttId}_b_${idx}`}
                  className="projector-highlight-band absolute"
                  style={{
                    left: `${band.left}px`,
                    top: `${band.top}px`,
                    width: `${band.width}px`,
                    height: `${band.height}px`,
                  }}
                />
              ))}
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

      {/* Gloss Board Overhead-Projector Sheet (smoothly fading card rims & sparkles) */}
      {snap.glossClip && (snap.rims.length > 0 || snap.sparks.length > 0) && (
        <div
          className="fixed overflow-hidden"
          style={{
            left: `${snap.glossClip.left}px`,
            top: `${snap.glossClip.top}px`,
            width: `${snap.glossClip.width}px`,
            height: `${snap.glossClip.height}px`,
          }}
        >
          {snap.rims.map((rim) => (
            <div
              key={`rim_${rim.glossId}`}
              className="projector-fade-surface absolute rounded-xl border border-emerald-600/28 bg-emerald-400/[0.018]"
              style={{
                left: `${rim.rect.left}px`,
                top: `${rim.rect.top}px`,
                width: `${rim.rect.width}px`,
                height: `${rim.rect.height}px`,
                opacity: rim.visible ? 1 : 0,
              }}
            />
          ))}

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

      {/* Persistent Physical Workers (object permanence: rest on home perch, travel through spacetime, never pop in/out) */}
      {workersReady && (
        <>
          {/* Persistent Transcript Scout */}
          {(() => {
            const scout = scoutsRef.current[0];
            return (
              <div
                ref={(el) => {
                  workerNodeRefs.current["scout-1"] = el;
                }}
                className="fixed left-0 top-0 will-change-transform transition-opacity duration-300"
                style={{
                  transform: `translate3d(${scout.x.toFixed(1)}px, ${scout.y.toFixed(1)}px, 0)`,
                  opacity: scoutPhase === "home" ? 0.42 : 1,
                }}
              >
                <div className="relative flex flex-col items-center">
                  <div
                    ref={(el) => {
                      workerSpriteRefs.current["scout-1"] = el;
                    }}
                    className="will-change-transform"
                    style={{
                      transform: `scaleX(${scout.facing}) rotate(${scout.tiltDeg.toFixed(1)}deg)`,
                    }}
                  >
                    <PixelScanner size={22} isActive={scoutPhase !== "home"} />
                  </div>
                  <span
                    className={`mt-[1px] h-[3px] rounded-full bg-zinc-900/15 transition-all duration-300 ${
                      scoutPhase === "traveling" || scoutPhase === "returning"
                        ? "w-3 opacity-45"
                        : "w-4 opacity-80"
                    }`}
                  />
                </div>
              </div>
            );
          })()}

          {/* Persistent Gloss Board Scribes (2 parallel workers perched calmly at bottom-right when idle) */}
          {(
            [
              { idx: 0, id: "scribe-1", phase: scribe1Phase },
              { idx: 1, id: "scribe-2", phase: scribe2Phase },
            ] as const
          ).map(({ idx, id, phase }) => {
            const scribe = scribesRef.current[idx];
            const isWorking = phase === "working";
            const isMoving = phase === "traveling" || phase === "returning";
            const isActivelyStreaming =
              isWorking && scribe.assignedId !== null && streamingGlossIds.has(scribe.assignedId);
            return (
              <div
                key={id}
                ref={(el) => {
                  workerNodeRefs.current[id] = el;
                }}
                className="fixed left-0 top-0 will-change-transform transition-opacity duration-300"
                style={{
                  transform: `translate3d(${scribe.x.toFixed(1)}px, ${scribe.y.toFixed(1)}px, 0)`,
                  opacity: phase === "home" ? 0.42 : 1,
                }}
              >
                <div className="relative flex items-center gap-1">
                  <svg
                    width="26"
                    height="10"
                    viewBox="0 0 34 12"
                    fill="none"
                    className={`overflow-visible -ml-7 transition-opacity duration-300 ${
                      isActivelyStreaming ? "opacity-90" : "opacity-0"
                    }`}
                  >
                    <path
                      d="M2 8 C 7 2, 12 10, 17 5 C 22 1, 27 9, 32 4"
                      stroke="#059669"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      className="projector-scribble-path"
                    />
                  </svg>
                  <div className="flex flex-col items-center">
                    <div
                      ref={(el) => {
                        workerSpriteRefs.current[id] = el;
                      }}
                      className="will-change-transform"
                      style={{
                        transform: `scaleX(${scribe.facing}) rotate(${scribe.tiltDeg.toFixed(1)}deg)`,
                      }}
                    >
                      <PixelScribe size={21} isWriting={isActivelyStreaming || isMoving} />
                    </div>
                    <span
                      className={`mt-[1px] h-[3px] rounded-full bg-zinc-900/15 transition-all duration-300 ${
                        isMoving ? "w-3 opacity-45" : "w-4 opacity-80"
                      }`}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </>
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
