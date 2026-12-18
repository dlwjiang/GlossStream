import { useEffect, useRef, useState, type CSSProperties } from "react";
import { getGlossColor } from "../lib/glossColors";
import type { ThrowAnimationEvent } from "../types";
import { PixelSpark } from "./PixelCreatures";

interface ActiveFlight {
  event: ThrowAnimationEvent;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
  peakY: number;
  delayMs: number;
}

interface FlyingConceptOverlayProps {
  events: ThrowAnimationEvent[];
  enabled: boolean;
  onComplete: (id: string) => void;
}

function escapeAttr(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function FlyingConceptOverlay({
  events,
  enabled,
  onComplete,
}: FlyingConceptOverlayProps) {
  const [flights, setFlights] = useState<ActiveFlight[]>([]);
  const scheduledIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!enabled || events.length === 0) return;

    const fresh = events.filter((ev) => !scheduledIdsRef.current.has(ev.id));
    if (fresh.length === 0) return;

    const rafId = window.requestAnimationFrame(() => {
      const nextFlights: ActiveFlight[] = [];

      fresh.forEach((ev, batchIdx) => {
        if (scheduledIdsRef.current.has(ev.id)) return;
        scheduledIdsRef.current.add(ev.id);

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
          scheduledIdsRef.current.delete(ev.id);
          onComplete(ev.id);
          return;
        }

        const sRect = sourceEl.getBoundingClientRect();
        const tRect = targetEl.getBoundingClientRect();

        // Start from the center of the detected phrase in the transcript
        const startX = sRect.left + Math.min(sRect.width / 2, 110);
        const startY = sRect.top + sRect.height / 2;

        // Aim for the upper-left badge zone of the target card / landing slot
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
            scheduledIdsRef.current.delete(fl.event.id);
            setFlights((prev) => prev.filter((item) => item.event.id !== fl.event.id));
            onComplete(fl.event.id);
          }, 640 + fl.delayMs);
        }
      }
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [events, enabled, onComplete]);

  if (!enabled || flights.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-50 overflow-hidden"
    >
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
                  backgroundColor: color.bgFocus,
                  borderColor: color.ring,
                  boxShadow: `0 6px 18px rgba(0,0,0,0.12), 0 0 0 1.5px ${color.ring}`,
                }}
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold text-zinc-950 whitespace-nowrap"
              >
                <span
                  className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-white/85 px-1 font-mono-tabular text-[9px] font-bold"
                  style={{ color: color.dot }}
                >
                  {seqNum}
                </span>
                <span>{fl.event.phrase}</span>
                <PixelSpark size={12} />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
