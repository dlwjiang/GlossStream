import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getGlossColor } from "../lib/glossColors";
import { translatedTitle, readNote } from "../lib/listener";
import {
  computeSpatialCallouts,
  groupUtterancesIntoParagraphs,
  type CalloutAnchorInput,
  type RectBox,
  type SpatialLayoutResult,
} from "../lib/spatialCallouts";
import { normalizePhraseKey, type GlossEntry, type LangPref, type Utterance } from "../types";

interface SpatialStageProps {
  utterances: Utterance[];
  glosses: GlossEntry[];
  phraseColorMap: Map<string, number>;
  displayLang: LangPref;
  live?: {
    following: boolean;
    onFollowingChange: (following: boolean) => void;
    onOpen: (note: GlossEntry) => void;
    activeKey?: string;
    holding: boolean;
  };
}

function joinSeparator(prevText: string, nextText: string): string {
  if (!prevText || !nextText || /\s$/.test(prevText) || /^\s/.test(nextText)) return "";
  if (/^[,.;:!?，。；：！？、]/.test(nextText)) return "";
  const cjk = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/;
  return cjk.test(prevText.slice(-1)) && cjk.test(nextText[0]) ? "" : " ";
}

function relativeRect(rect: DOMRect, origin: DOMRect): RectBox {
  return {
    left: rect.left - origin.left,
    right: rect.right - origin.left,
    top: rect.top - origin.top,
    bottom: rect.bottom - origin.top,
  };
}

/** Scroll only the selected pane. A jump must never move the enclosing dialog or page. */
function reveal(pane: HTMLElement, target: HTMLElement) {
  const bounds = pane.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  if (rect.top >= bounds.top && rect.bottom <= bounds.bottom) return;
  const inset = Math.max(0, (pane.clientHeight - rect.height) / 2);
  pane.scrollTop += rect.top - bounds.top - inset;
}

/** Live and review views use the same measured anchors and collision handling. */
export function SpatialStage({
  utterances,
  glosses,
  phraseColorMap,
  displayLang,
  live,
}: SpatialStageProps) {
  const id = useId();
  const stageRef = useRef<HTMLElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const proseRef = useRef<HTMLDivElement>(null);
  const shelfRef = useRef<HTMLDivElement>(null);
  const cards = useRef(new Map<string, HTMLButtonElement>());
  const sides = useRef(new Map<string, "left" | "right">());
  const [selected, setSelected] = useState<HTMLButtonElement | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const selectedKey = live ? live.activeKey : selected?.dataset.phraseKey;
  const activeKey = hoveredKey ?? selectedKey;
  const [layout, setLayout] = useState<SpatialLayoutResult>({
    spatialMode: false, cardWidth: 0, placements: [], overflowKeys: [],
  });

  const paragraphs = useMemo(() => groupUtterancesIntoParagraphs(utterances), [utterances]);
  const notes = useMemo(() => {
    const byKey = new Map<string, {
      entry: GlossEntry;
      title: string;
      text: ReturnType<typeof readNote>;
      color: ReturnType<typeof getGlossColor>;
      index: number;
      cardId: string;
    }>();
    glosses.forEach((entry, i) => {
      const index = phraseColorMap.get(entry.key) ?? i;
      byKey.set(entry.key, {
        entry,
        title: translatedTitle(entry, displayLang),
        text: readNote(entry, displayLang),
        color: getGlossColor(index),
        index,
        cardId: id + "-note-" + i,
      });
    });
    return byKey;
  }, [displayLang, glosses, id, phraseColorMap]);

  const following = live?.following;
  useLayoutEffect(() => {
    const transcript = transcriptRef.current;
    if (!transcript || following === false) return;
    transcript.scrollTop = transcript.scrollHeight;
    if (following) {
      const observer = new ResizeObserver(() => { transcript.scrollTop = transcript.scrollHeight; });
      observer.observe(transcript);
      if (proseRef.current) observer.observe(proseRef.current);
      return () => observer.disconnect();
    }
    // Search and saved-only filters may put every matching term well above the end.
    const matches = transcript.querySelectorAll<HTMLButtonElement>("[data-phrase-key]");
    if (matches.length) reveal(transcript, matches[matches.length - 1]);
  }, [following]);

  useLayoutEffect(() => {
    const el = transcriptRef.current;
    if (following && el) el.scrollTop = el.scrollHeight;
  }, [following, paragraphs, layout.spatialMode, live?.holding]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    const transcript = transcriptRef.current;
    if (!stage || !transcript) return;

    // Regenerate the index on transcription and note revisions. Measure only the
    // visible mentions for placement, and prefer the latest occurrence in live mode.
    const anchors = layout.spatialMode
      ? Array.from(transcript.querySelectorAll<HTMLButtonElement>("[data-phrase-key]"))
      : [];
    const measure = () => {
      const bounds = stage.getBoundingClientRect();
      const viewport = transcript.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const centerRect = relativeRect(viewport, bounds);
      const visible = new Map<string, RectBox | null>();
      for (const anchor of anchors) {
        const key = anchor.dataset.phraseKey!;
        const rect = anchor.getBoundingClientRect();
        const mid = (rect.top + rect.bottom) / 2;
        if (mid < viewport.top || mid > viewport.bottom) continue;
        // A repeated term connects to the occurrence the reader actually chose.
        if (following !== undefined) {
          visible.delete(key);
          visible.set(key, relativeRect(rect, bounds));
        } else if (!visible.has(key) || anchor === selected) {
          visible.set(key, relativeRect(rect, bounds));
        }
      }

      // A long sentence can push its only technical phrase just above the viewport.
      // Keep its translation while that turn is current, without a misleading line.
      if (following && !visible.size && anchors.length) {
        const last = anchors[anchors.length - 1];
        if (last.closest("[data-utt-clause]")?.getAttribute("data-utt-clause") === utterances.at(-1)?.id) {
          visible.set(last.dataset.phraseKey!, null);
        }
      }
      const items: CalloutAnchorInput[] = [];
      for (const [key, anchorRect] of visible) {
        const note = notes.get(key);
        const card = cards.current.get(key);
        if (!note || !card) continue;
        items.push({
          key,
          id: note.entry.id,
          anchorRect,
          cardHeight: card.offsetHeight,
          recencyIdx: visible.size - items.length - 1,
          isPinned: key === activeKey,
          salienceScore: note.entry.salienceScore,
          previousSide: sides.current.get(key),
        });
      }
      const next = computeSpatialCallouts({
        stageWidth: bounds.width,
        stageHeight: bounds.height,
        centerRect,
        items,
        topInset: 16,
        bottomInset: 16,
        maxPlacements: following === undefined ? 6 : 4,
      });
      for (const item of next.placements) sides.current.set(item.key, item.side);
      setLayout(prev => !prev.spatialMode && !next.spatialMode ? prev : next);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    observer.observe(transcript);
    if (proseRef.current) observer.observe(proseRef.current);
    if (layout.spatialMode) {
      for (const card of cards.current.values()) observer.observe(card);
      transcript.addEventListener("scroll", measure, { passive: true });
    }
    return () => {
      observer.disconnect();
      transcript.removeEventListener("scroll", measure);
    };
  }, [notes, utterances, paragraphs, selected, activeKey, following, layout.spatialMode, layout.cardWidth]);

  function selectPhrase(anchor: HTMLButtonElement) {
    const key = anchor.dataset.phraseKey!;
    if (live) {
      const note = notes.get(key);
      if (note) live.onOpen(note.entry);
      return;
    }
    setSelected(anchor);
    if (transcriptRef.current) reveal(transcriptRef.current, anchor);
    const card = cards.current.get(key);
    if (!layout.spatialMode && shelfRef.current && card) reveal(shelfRef.current, card);
  }

  function selectNote(key: string) {
    if (live) {
      const note = notes.get(key);
      if (note) live.onOpen(note.entry);
      return;
    }
    const pane = transcriptRef.current;
    if (!pane) return;
    const bounds = pane.getBoundingClientRect();
    const center = (bounds.top + bounds.bottom) / 2;
    let closest: HTMLButtonElement | undefined;
    let distance = Infinity;
    for (const el of pane.querySelectorAll<HTMLButtonElement>("[data-phrase-key]")) {
      if (el.dataset.phraseKey !== key) continue;
      const rect = el.getBoundingClientRect();
      const delta = Math.abs((rect.top + rect.bottom) / 2 - center);
      if (delta < distance) {
        closest = el;
        distance = delta;
      }
    }
    if (closest) {
      setSelected(closest);
      reveal(pane, closest);
    }
  }

  function renderText(utterance: Utterance) {
    const { text, spans } = utterance;
    const parts: ReactNode[] = [];
    let cursor = 0;
    for (const span of [...spans].sort((a, b) => a.start - b.start)) {
      const key = span.conceptKey ?? normalizePhraseKey(span.phrase);
      const note = notes.get(key);
      if (!note || span.start < cursor || span.end > text.length || span.end <= span.start) continue;
      const surface = text.slice(span.start, span.end);
      if (surface !== span.phrase) continue;
      const active = key === activeKey;
      if (span.start > cursor) parts.push(text.slice(cursor, span.start));
      parts.push(
        <button
          key={span.start}
          type="button"
          data-phrase-key={key}
          data-utt-span={utterance.id + ":" + key}
          aria-describedby={note.cardId}
          aria-pressed={key === selectedKey}
          title={note.title}
          onClick={(e) => selectPhrase(e.currentTarget)}
          onMouseEnter={() => setHoveredKey(key)}
          onMouseLeave={() => setHoveredKey(null)}
          className="inline max-w-full cursor-pointer rounded-[3px] text-left [font:inherit] [letter-spacing:inherit] [overflow-wrap:anywhere]"
          style={{
            backgroundColor: active ? note.color.bgFocus : note.color.bg,
            boxShadow: "inset 0 -2px " + (active ? note.color.dot : note.color.border),
          }}
        >
          {surface}
        </button>,
      );
      cursor = span.end;
    }
    if (cursor < text.length) parts.push(text.slice(cursor));
    return parts;
  }

  const placements = new Map(layout.placements.map((item) => [item.key, item]));
  return (
    <section ref={stageRef} data-live-cards={!!live} className="gs-stage-paper relative flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      {layout.spatialMode && (
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
          {layout.placements.map(({ key, connector }) => {
            const color = notes.get(key)?.color;
            if (!connector || !color) return null;
            const active = activeKey === key;
            const ink = active ? color.dot : color.border;
            return (
              <g key={key} fill={ink}>
                <path d={connector.pathD} fill="none" stroke={ink} strokeWidth={active ? 2 : 1.25} />
                <circle cx={connector.startX} cy={connector.startY} r={active ? 3 : 2} />
                <circle cx={connector.endX} cy={connector.endY} r={active ? 3 : 2} />
              </g>
            );
          })}
        </svg>
      )}

      <div
        ref={transcriptRef}
        data-transcript-stage="true"
        aria-label="Transcript"
        role="region"
        onScroll={live ? e => {
          const { scrollTop, clientHeight, scrollHeight } = e.currentTarget;
          live.onFollowingChange(scrollHeight - clientHeight - scrollTop <= 10);
        } : undefined}
        tabIndex={0}
        className="editorial-scroll relative mx-auto min-h-0 w-full max-w-[520px] flex-1 overflow-y-auto overscroll-contain px-5 sm:px-7 xl:max-w-[580px] 2xl:max-w-[620px]"
      >
        <div ref={proseRef} className={live ? "spatial-live-copy space-y-5" : "space-y-5 py-8"}>
          {paragraphs.map((group) => (
            <p key={group[0].id} className="text-[19px] leading-[1.92] tracking-[-0.008em] break-words text-[var(--gs-ink-1)] xl:text-[20px]">
              {group.map((utterance, i) => (
                <span key={utterance.id} data-utt-clause={utterance.id}>
                  {i > 0 && joinSeparator(group[i - 1].text, utterance.text)}
                  {renderText(utterance)}
                </span>
              ))}
            </p>
          ))}
        </div>
      </div>

      {/* Keep unplaced cards measurable at their true column width, so clicking an
          overflow phrase can swap in its note without guessing the height. */}
      {notes.size > 0 && (layout.spatialMode || !live?.holding) && (
        <div
          ref={shelfRef}
          aria-label="Term translations"
          role="region"
          className={layout.spatialMode ? "contents" :
            "editorial-scroll grid max-h-[36%] shrink-0 grid-cols-1 gap-2.5 overflow-y-auto overscroll-contain border-t border-[var(--gs-border)] bg-[var(--gs-surface-subtle)] p-3 sm:grid-cols-2"}
        >
          {Array.from(notes, ([key, { entry, title, text, index, color, cardId }]) => {
            const position = placements.get(key);
            const active = key === activeKey;
            const hidden = layout.spatialMode && !position;
            return (
              <button
                key={key}
                id={cardId}
                ref={(node) => {
                  if (node) cards.current.set(key, node);
                  else cards.current.delete(key);
                }}
                type="button"
                tabIndex={hidden ? -1 : 0}
                aria-pressed={key === selectedKey}
                data-gloss-id={entry.id}
                data-gloss-card={key}
                onClick={() => selectNote(key)}
                onMouseEnter={() => setHoveredKey(key)}
                onMouseLeave={() => setHoveredKey(null)}
                className={"cursor-pointer rounded-[var(--gs-radius-card)] border bg-[var(--gs-surface)] p-4 text-left [overflow-wrap:anywhere] " +
                  (layout.spatialMode ? "absolute max-h-[calc(100%-32px)] overflow-y-auto" : "")}
                style={{
                  visibility: hidden ? "hidden" : undefined,
                  top: position?.y,
                  left: position?.x,
                  width: layout.spatialMode ? layout.cardWidth : undefined,
                  borderColor: active ? color.ring : "var(--gs-border)",
                  boxShadow: active ? "var(--gs-shadow-md)" : "var(--gs-shadow-xs)",
                }}
              >
                <span className="flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[5px] px-1 font-mono-tabular text-[12px] font-semibold whitespace-nowrap"
                    style={{ backgroundColor: color.bg, color: color.dot }}
                  >
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0 text-[15px] leading-snug font-semibold text-balance text-[var(--gs-ink-1)]">
                    {title}
                  </span>
                </span>
                {entry.provisional && <span className="mt-1 block text-xs text-[var(--gs-ink-muted)]">Checking speech…</span>}
                {text.en && <span lang="en" className="mt-2 block text-[15px] leading-relaxed">{text.en}</span>}
                {text.zh && <span lang="zh-Hans" className="mt-2 block text-[15px] leading-relaxed">{text.zh}</span>}
                {!text.en && !text.zh && (
                  <span className="mt-2 block text-sm text-[var(--gs-ink-muted)]">
                    {entry.status === "error" ? "Couldn’t load this explanation. Check your provider settings." :
                      entry.cue ? <>
                        {displayLang !== "ZH" && <span lang="en" className="block">{entry.cue.en}</span>}
                        {displayLang !== "EN" && <span lang="zh" className="block">{entry.cue.zh}</span>}
                      </> :
                      entry.status === "streaming" ? (displayLang === "ZH" ? "正在生成释义…" : "Preparing explanation…") :
                      displayLang === "ZH" ? "暂无中文释义。" : "No explanation available."}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
