import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type MutableRefObject,
  type ReactNode,
  type WheelEvent,
} from "react";
import {
  ArrowDown,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FileText,
  Keyboard,
  Layers,
  Mic,
  X,
} from "lucide-react";
import { BrandMark } from "./BrandMark";
import { LiveWaveformBar, type LiveAudioSignal } from "./LiveWaveformBar";
import { Button, HairlineDivider, PillBadge, StatusDot } from "./ui/DesignPrimitives";
import { getGlossColor } from "../lib/glossColors";
import { filterSpansForThreshold } from "../lib/glosstrigger";
import { parseBilingualGloss } from "../lib/providers/prompts";
import {
  computeAppearCharFrame,
  scheduleUtteranceWaveBirths,
  WAVE_APPEAR_DURATION_MS,
} from "../lib/textWave";
import {
  computeLiveAttention,
  computeScrollViewportFade,
  computeSpatialCallouts,
  groupUtterancesIntoParagraphs,
  stepInterpolatedPlacements,
  type CalloutAnchorInput,
  type InterpolatedPlacementState,
  type RectBox,
  type SpatialCalloutPlacement,
  type SpatialLayoutResult,
} from "../lib/spatialCallouts";
import {
  CATCH_SENSITIVITY_PRESETS,
  getMetaPromptPreset,
  normalizePhraseKey,
  sensitivityFromThreshold,
  type Domain,
  type GlossEntry,
  type LangPref,
  type MetaPromptConfig,
  type ScoredSpan,
  type Utterance,
} from "../types";

interface SpatialStageProps {
  utterances: Utterance[];
  glosses: GlossEntry[];
  threshold: number;
  knownTerms: string[];
  knownKeys: Set<string>;
  filteredSpanCount?: number;
  phraseColorMap: Map<string, number>;
  focusedPhraseKey: string | null;
  activePhraseKey: string | null;
  metaPrompt: MetaPromptConfig;
  displayLang: LangPref;
  isMicActive: boolean;
  isDemoStreaming: boolean;
  audioSignalRef: MutableRefObject<LiveAudioSignal>;
  onShowAllTerms?: () => void;
  onToggleMic: () => void;
  onLoadTechDemo: () => void;
  onSelectPhrase: (phraseKey: string) => void;
  onHoverPhrase: (phraseKey: string | null) => void;
  onSubmitText: (text: string) => void;
}

const DOMAIN_DOT: Record<Domain, string> = {
  tech: "bg-sky-600",
  finance: "bg-emerald-600",
  science: "bg-violet-600",
  business: "bg-amber-600",
  everyday: "bg-[var(--gs-ink-4)]",
};

const QUICK_TEST_SENTENCES: { label: string; text: string }[] = [
  {
    label: "AI Infra",
    text: "我们把 KV cache 做了一个 INT4 quantization，配合 speculative decoding 把 TTFT 压到了 100 毫秒以内。",
  },
  {
    label: "L2 Idioms",
    text: "Don't take this opportunity for granted — if we cut corners now, we'll end up 画蛇添足 and have to start from scratch.",
  },
  {
    label: "Finance",
    text: "这笔利率互换存在明显的 basis risk 和久期错配，做市商在 yield curve 倒挂时迅速拉宽了 bid-ask spread。",
  },
  {
    label: "Polysemy",
    text: "这个 distributed lock 在高并发下导致了明显的 tail latency，不过楼下咖啡厅今天的 yield 倒是很稳定，排队很快。",
  },
];

function escapeAttr(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function joinSeparator(prevText: string, nextText: string): string {
  const prev = prevText.trimEnd();
  const next = nextText.trimStart();
  if (!prev || !next) return "";
  const lastChar = prev[prev.length - 1];
  const firstChar = next[0];
  const lastIsCjk = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(lastChar);
  const firstIsCjk = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(firstChar);
  const firstIsPunct = /^[,.;:!?，。；：！？、]/.test(firstChar);
  if (firstIsPunct || (lastIsCjk && firstIsCjk)) return "";
  return " ";
}

interface WaveRenderContext {
  births: readonly number[];
  nowMs: number;
  reducedMotion: boolean;
}

function renderWaveSlice(
  utteranceId: string,
  slice: string,
  sliceStartOffset: number,
  wave: WaveRenderContext,
): ReactNode {
  if (!slice) return null;
  if (wave.reducedMotion) {
    return slice;
  }

  // Fast path: when every char in this slice has finished rising, return plain native text
  const lastIdx = sliceStartOffset + slice.length - 1;
  const lastBirth = wave.births[lastIdx] ?? 0;
  if (wave.nowMs - lastBirth >= WAVE_APPEAR_DURATION_MS) {
    return slice;
  }

  // Tokenize into spaces, contiguous Latin/digit words (to prevent mid-word wrap), and single CJK/other chars
  const units =
    slice.match(/\s+|[A-Za-z0-9][A-Za-z0-9._'-]*|[\s\S]/g) ?? [slice];

  const out: ReactNode[] = [];
  let plainBuf = "";
  let localOffset = 0;

  const flushPlain = (keySuffix: number) => {
    if (plainBuf) {
      out.push(<span key={`${utteranceId}_pl_${sliceStartOffset}_${keySuffix}`}>{plainBuf}</span>);
      plainBuf = "";
    }
  };

  const evalChar = (ch: string, absIdx: number) => {
    const birthAt = wave.births[absIdx] ?? wave.nowMs;
    return computeAppearCharFrame(ch, birthAt, wave.nowMs, absIdx);
  };

  for (const unit of units) {
    const unitStart = sliceStartOffset + localOffset;
    localOffset += unit.length;

    // Preserve spaces natively so line wrapping stays identical to plain prose
    if (/^\s+$/.test(unit)) {
      plainBuf += unit;
      continue;
    }

    if (unit.length === 1) {
      const frame = evalChar(unit, unitStart);
      if (frame.settled && !frame.hidden) {
        plainBuf += unit;
      } else {
        flushPlain(unitStart);
        out.push(
          <span
            key={`${utteranceId}_c_${unitStart}`}
            className="wave-char-clip"
            aria-hidden={frame.hidden ? "true" : undefined}
          >
            <span
              className="wave-char-rise"
              style={{
                transform: `translate3d(0, ${frame.yPercent}%, 0)`,
                opacity: frame.opacity,
              }}
            >
              {frame.displayChar}
            </span>
          </span>,
        );
      }
      continue;
    }

    // Multi-char Latin word: evaluate per character, keeping the word non-breaking while any char is active
    const frames = Array.from(unit, (ch, ci) => evalChar(ch, unitStart + ci));
    const allSettled = frames.every((f) => f.settled && !f.hidden);
    if (allSettled) {
      plainBuf += unit;
      continue;
    }

    flushPlain(unitStart);
    out.push(
      <span key={`${utteranceId}_wd_${unitStart}`} className="inline-block whitespace-nowrap">
        {frames.map((frame, ci) => {
          const ch = unit[ci];
          if (frame.settled && !frame.hidden) {
            return ch;
          }
          return (
            <span
              key={ci}
              className="wave-char-clip"
              aria-hidden={frame.hidden ? "true" : undefined}
            >
              <span
                className="wave-char-rise"
                style={{
                  transform: `translate3d(0, ${frame.yPercent}%, 0)`,
                  opacity: frame.opacity,
                }}
              >
                {frame.displayChar}
              </span>
            </span>
          );
        })}
      </span>,
    );
  }

  flushPlain(sliceStartOffset + slice.length);
  return out;
}

function renderSoftGlossText(text: string, prefix: string): ReactNode {
  const parts =
    text.match(
      /[A-Za-z0-9][A-Za-z0-9._'-]*\s*|[\u4e00-\u9fff]{1,2}|[^\sA-Za-z0-9\u4e00-\u9fff]+\s*|\s+/g,
    ) ?? [text];
  let offset = 0;
  return parts.map((part) => {
    const start = offset;
    offset += part.length;
    return (
      <span key={`${prefix}_${start}`} className="gloss-token-in">
        {part}
      </span>
    );
  });
}

function renderHighlightedText(
  utteranceId: string,
  text: string,
  spans: ScoredSpan[],
  wave: WaveRenderContext,
  phraseColorMap: Map<string, number>,
  activePhraseKey: string | null,
  onSelectPhrase: (key: string) => void,
  onHoverPhrase: (key: string | null) => void,
) {
  if (spans.length === 0) {
    return renderWaveSlice(utteranceId, text, 0, wave);
  }
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const nodes: ReactNode[] = [];
  let cursor = 0;

  for (const sp of sorted) {
    if (sp.start < cursor || sp.end > text.length) continue;
    if (sp.start > cursor) {
      nodes.push(
        <span key={`t_${cursor}`}>
          {renderWaveSlice(utteranceId, text.slice(cursor, sp.start), cursor, wave)}
        </span>,
      );
    }
    const key = sp.conceptKey ?? normalizePhraseKey(sp.phrase);
    const colorIdx = phraseColorMap.get(key) ?? 0;
    const seqNum = colorIdx + 1;
    const color = getGlossColor(colorIdx);
    const isActive = activePhraseKey === key;

    nodes.push(
      <button
        key={`s_${sp.start}_${sp.end}`}
        type="button"
        data-phrase-key={key}
        data-utt-span={`${utteranceId}:${key}`}
        onClick={() => onSelectPhrase(key)}
        onMouseEnter={() => onHoverPhrase(key)}
        onMouseLeave={() => onHoverPhrase(null)}
        title={`#${seqNum} ${sp.canonicalPhrase ?? sp.phrase} — click to focus annotation`}
        style={
          {
            "--hl-line": isActive ? color.dot : color.border,
            "--hl-bg": isActive ? color.bgFocus : color.bg,
            "--hl-hover": color.bgHover,
          } as CSSProperties
        }
        className="highlight-underline-sweep mx-[1px] inline cursor-pointer rounded-[3px] px-[3px] py-[1px] text-left font-semibold text-[var(--gs-ink-1)] transition-colors duration-150"
      >
        {renderWaveSlice(utteranceId, text.slice(sp.start, sp.end), sp.start, wave)}
      </button>,
    );
    cursor = sp.end;
  }

  if (cursor < text.length) {
    nodes.push(
      <span key={`tail_${cursor}`}>
        {renderWaveSlice(utteranceId, text.slice(cursor), cursor, wave)}
      </span>,
    );
  }
  return nodes;
}

function GlossCalloutBody({
  entry,
  seqNum,
  colorIdx,
  isActive,
  isLatest,
  displayLang,
}: {
  entry: GlossEntry;
  seqNum: number;
  colorIdx: number;
  isActive: boolean;
  isLatest: boolean;
  displayLang: LangPref;
}) {
  const color = getGlossColor(colorIdx);
  const isStreaming = entry.status === "streaming";
  const parsed = parseBilingualGloss(entry.gloss);
  const hasBilingual = parsed.isBilingual;
  const showBoth = displayLang === "AUTO";
  const showEnOnly = displayLang === "EN";
  const showZhOnly = displayLang === "ZH";

  const singleLangText = showEnOnly
    ? parsed.en || (!hasBilingual ? entry.gloss : "")
    : parsed.zh || (!hasBilingual ? entry.gloss : "");

  const streamingCaret = (
    <span className="ml-1 inline-block h-3 w-[2px] align-middle bg-[var(--gs-accent)]/75 animate-pulse" />
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-[4px] px-1 font-mono-tabular text-[10px] font-semibold leading-none"
          style={{
            backgroundColor: isActive ? color.bgFocus : color.bg,
            color: color.dot,
            border: `1px solid ${color.border}`,
          }}
        >
          {seqNum}
        </span>

        <h3
          className="text-[14.5px] font-semibold leading-snug tracking-[-0.015em] text-[var(--gs-ink-1)]"
          style={{ borderBottom: `1.5px solid ${color.border}` }}
        >
          {entry.phrase}
        </h3>

        {entry.canonicalEn &&
          entry.canonicalZh &&
          entry.canonicalZh !== entry.phrase && (
            <span className="text-[12.5px] font-normal text-[var(--gs-ink-3)]">
              {entry.canonicalZh}
            </span>
          )}

        {!entry.canonicalZh && entry.canonicalPhrase && (
          <span
            title={`ASR heard "${entry.phrase}" — interpreted as ${entry.canonicalPhrase}`}
            className="text-[12px] font-normal text-[var(--gs-ink-3)]"
          >
            → {entry.canonicalPhrase}
          </span>
        )}

        {(isLatest || isStreaming) && (
          <span className="ml-auto inline-flex items-center gap-1 font-mono-tabular text-[9.5px] font-medium uppercase tracking-[0.07em] text-[var(--gs-ink-3)]">
            <StatusDot state={isStreaming ? "loading" : "ready"} />
            {isStreaming ? "live" : "new"}
          </span>
        )}
      </div>

      {entry.status === "error" ? (
        <p className="mt-2 text-xs leading-relaxed text-[var(--gs-live)]">
          {entry.errorMessage ?? "Gloss request failed."}
        </p>
      ) : !entry.gloss ? (
        <div className="mt-2.5 flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--gs-border-strong)]" />
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--gs-border-strong)] [animation-delay:120ms]" />
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--gs-border-strong)] [animation-delay:240ms]" />
        </div>
      ) : showBoth && hasBilingual ? (
        <div className="mt-2 space-y-1.5">
          {parsed.en && (
            <div className="grid grid-cols-[24px_1fr] items-baseline gap-1.5">
              <span className="font-mono-tabular text-[9.5px] font-medium uppercase tracking-[0.06em] text-[var(--gs-ink-4)]">
                EN
              </span>
              <p className="text-[13px] leading-[1.48] tracking-[-0.004em] text-[var(--gs-ink-1)]">
                {renderSoftGlossText(parsed.en, `${entry.id}_en`)}
                {isStreaming && !parsed.zh && streamingCaret}
              </p>
            </div>
          )}
          {parsed.zh && (
            <div
              className={`grid grid-cols-[24px_1fr] items-baseline gap-1.5 ${
                parsed.en ? "border-t border-[var(--gs-border-subtle)] pt-1.5" : ""
              }`}
            >
              <span className="font-mono-tabular text-[9.5px] font-medium tracking-[0.03em] text-[var(--gs-ink-4)]">
                中文
              </span>
              <p className="text-[13px] leading-[1.52] text-[var(--gs-ink-2)]">
                {renderSoftGlossText(parsed.zh, `${entry.id}_zh`)}
                {isStreaming && streamingCaret}
              </p>
            </div>
          )}
        </div>
      ) : (showEnOnly || showZhOnly) && singleLangText ? (
        <p className="mt-2 text-[13.5px] leading-[1.52] tracking-[-0.004em] text-[var(--gs-ink-1)]">
          {renderSoftGlossText(singleLangText, `${entry.id}_s`)}
          {isStreaming && streamingCaret}
        </p>
      ) : (
        <p className="mt-2 text-[13px] leading-[1.5] text-[var(--gs-ink-1)]">
          {renderSoftGlossText(entry.gloss, `${entry.id}_raw`)}
          {isStreaming && streamingCaret}
        </p>
      )}
    </>
  );
}

const EMPTY_LAYOUT: SpatialLayoutResult = {
  spatialMode: true,
  cardWidth: 280,
  placements: [],
  overflowKeys: [],
};

interface FadingCallout {
  id: string;
  placement: SpatialCalloutPlacement;
  entry: GlossEntry;
  seqNum: number;
  colorIdx: number;
  exitOpacity: number;
  exitScale: number;
}

export function SpatialStage({
  utterances,
  glosses,
  threshold,
  knownTerms,
  knownKeys,
  filteredSpanCount,
  phraseColorMap,
  focusedPhraseKey,
  activePhraseKey,
  metaPrompt,
  displayLang,
  isMicActive,
  isDemoStreaming,
  audioSignalRef,
  onShowAllTerms,
  onToggleMic,
  onLoadTechDemo,
  onSelectPhrase,
  onHoverPhrase,
  onSubmitText,
}: SpatialStageProps) {
  const [draft, setDraft] = useState("");
  const [isAutoScrollLocked, setIsAutoScrollLocked] = useState(true);
  const [inputDockOpen, setInputDockOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [layout, setLayout] = useState<SpatialLayoutResult>(EMPTY_LAYOUT);
  const [fadingCallouts, setFadingCallouts] = useState<FadingCallout[]>([]);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const centerColRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const proseRef = useRef<HTMLDivElement | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const cardRoRef = useRef<ResizeObserver | null>(null);
  const sideMemoryRef = useRef<Map<string, "left" | "right">>(new Map());
  const anchorFadeOpacityRef = useRef<Map<string, number>>(new Map());
  const anchorMidYMapRef = useRef<Map<string, number>>(new Map());
  const stageHeightRef = useRef<number>(800);
  const charBirthsByUttRef = useRef<Map<string, number[]>>(new Map());
  const waveRafRef = useRef<number | null>(null);
  const [waveNow, setWaveNow] = useState<number>(() => performance.now());
  const scrollRafRef = useRef<number | null>(null);
  const lastScrollFrameAtRef = useRef<number>(0);
  const virtualScrollTopRef = useRef<number>(0);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const lastProgrammaticScrollTopRef = useRef<number>(0);
  const isAutoScrollLockedRef = useRef<boolean>(true);
  const rafLoopRef = useRef<number | null>(null);
  const lastFrameAtRef = useRef<number>(0);
  const animUntilRef = useRef<number>(0);
  const interpolatedMapRef = useRef<Map<string, InterpolatedPlacementState>>(new Map());
  const lastActiveCalloutsRef = useRef<Map<string, FadingCallout>>(new Map());
  const fadeTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const visibleGlosses = useMemo(
    () => glosses.filter((g) => g.depth >= threshold && !knownTerms.includes(g.key)),
    [glosses, threshold, knownTerms],
  );

  const visibleGlossByKey = useMemo(() => {
    const m = new Map<string, GlossEntry>();
    for (const g of visibleGlosses) m.set(g.key, g);
    return m;
  }, [visibleGlosses]);

  const visibleGlossIndexByKey = useMemo(() => {
    const m = new Map<string, number>();
    for (let i = 0; i < visibleGlosses.length; i++) {
      m.set(visibleGlosses[i].key, i);
    }
    return m;
  }, [visibleGlosses]);

  // Group continuous utterances into clean editorial paragraphs (all retained in the scrolling column)
  const paragraphs = useMemo(() => groupUtterancesIntoParagraphs(utterances), [utterances]);

  const placedKeySet = useMemo(
    () => new Set(layout.placements.map((p) => p.key)),
    [layout.placements],
  );

  const hiddenByDepthCount =
    filteredSpanCount ??
    glosses.filter((g) => g.depth < threshold && !knownTerms.includes(g.key)).length;

  const activePreset = getMetaPromptPreset(metaPrompt.modeId);
  const activeFilterPreset =
    CATCH_SENSITIVITY_PRESETS.find((p) => p.id === sensitivityFromThreshold(threshold)) ??
    CATCH_SENSITIVITY_PRESETS[0];

  const latestUtt = utterances.length > 0 ? utterances[utterances.length - 1] : null;
  const latestSubstantiveUtt = useMemo(() => {
    for (let i = utterances.length - 1; i >= 0; i--) {
      const u = utterances[i];
      if ((u.triggerLatencyMs ?? 0) > 0 || u.spans.length > 0) return u;
    }
    return latestUtt;
  }, [utterances, latestUtt]);

  const quickPills = useMemo(() => {
    const pills: { label: string; text: string }[] = [
      { label: `${activePreset.shortLabel} Sample`, text: activePreset.sampleUtterance },
    ];
    for (const item of QUICK_TEST_SENTENCES) {
      if (item.text !== activePreset.sampleUtterance) pills.push(item);
    }
    return pills.slice(0, 4);
  }, [activePreset]);

  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  // Synchronously stamp birth times for any newly arrived characters so the very first paint
  // begins at y=72%, opacity=0 (zero flash before the acxIntro baseline-rise wave starts)
  const renderNowMs = Math.max(waveNow, performance.now());
  if (utterances.length > 0) {
    const birthMap = charBirthsByUttRef.current;
    for (const u of utterances) {
      const prev = birthMap.get(u.id);
      if (!prev || prev.length !== u.text.length) {
        birthMap.set(u.id, scheduleUtteranceWaveBirths(prev, u.text.length, renderNowMs));
      }
    }
  }

  // Drive smooth ~36fps rAF ticker ONLY while any visible character is actively rising in
  useEffect(() => {
    if (utterances.length === 0) {
      charBirthsByUttRef.current.clear();
      anchorFadeOpacityRef.current.clear();
      anchorMidYMapRef.current.clear();
      sideMemoryRef.current.clear();
      interpolatedMapRef.current.clear();
      lastActiveCalloutsRef.current.clear();
      animUntilRef.current = 0;
      if (waveRafRef.current !== null) {
        window.cancelAnimationFrame(waveRafRef.current);
        waveRafRef.current = null;
      }
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
      for (const tid of fadeTimersRef.current) clearTimeout(tid);
      fadeTimersRef.current.clear();
      setFadingCallouts([]);
      return;
    }

    if (reducedMotion) return;

    let maxEndAt = 0;
    const birthMap = charBirthsByUttRef.current;
    for (let i = utterances.length - 1; i >= Math.max(0, utterances.length - 6); i--) {
      const births = birthMap.get(utterances[i].id);
      if (births && births.length > 0) {
        maxEndAt = Math.max(
          maxEndAt,
          births[births.length - 1] + WAVE_APPEAR_DURATION_MS + 32,
        );
      }
    }

    if (maxEndAt <= performance.now()) return;

    if (waveRafRef.current !== null) {
      window.cancelAnimationFrame(waveRafRef.current);
      waveRafRef.current = null;
    }

    let lastBucket = -1;
    const stepWave = (now: number) => {
      if (now >= maxEndAt) {
        waveRafRef.current = null;
        setWaveNow(maxEndAt + 16);
        return;
      }
      const bucket = Math.floor(now / 28);
      if (bucket !== lastBucket) {
        lastBucket = bucket;
        setWaveNow(now);
      }
      waveRafRef.current = window.requestAnimationFrame(stepWave);
    };

    waveRafRef.current = window.requestAnimationFrame(stepWave);
    return () => {
      if (waveRafRef.current !== null) {
        window.cancelAnimationFrame(waveRafRef.current);
        waveRafRef.current = null;
      }
    };
  }, [utterances, reducedMotion]);

  useEffect(() => {
    return () => {
      for (const tid of fadeTimersRef.current) clearTimeout(tid);
      fadeTimersRef.current.clear();
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, []);

  // Spawn smooth fade-out ghosts whenever an active callout scrolls past the top fade or leaves wings
  useEffect(() => {
    if (utterances.length === 0 || !layout.spatialMode) return;

    const currentKeys = new Set(layout.placements.map((p) => p.key));
    const newlyExited: FadingCallout[] = [];
    for (const [key, prevItem] of lastActiveCalloutsRef.current.entries()) {
      if (!currentKeys.has(key) && visibleGlossByKey.has(key) && prevItem.exitOpacity >= 0.06) {
        newlyExited.push(prevItem);
      }
    }

    if (newlyExited.length > 0) {
      const batchIds = new Set(newlyExited.map((item) => item.id));
      setFadingCallouts((prev) => [
        ...prev.filter((item) => !batchIds.has(item.id) && !currentKeys.has(item.entry.key)),
        ...newlyExited,
      ]);
      const tid = setTimeout(() => {
        fadeTimersRef.current.delete(tid);
        setFadingCallouts((prev) => prev.filter((item) => !batchIds.has(item.id)));
      }, 680);
      fadeTimersRef.current.add(tid);
    } else if (currentKeys.size > 0) {
      // If a retired term scrolls back into view before finishing its fade, drop its ghost immediately
      setFadingCallouts((prev) =>
        prev.some((item) => currentKeys.has(item.entry.key))
          ? prev.filter((item) => !currentKeys.has(item.entry.key))
          : prev,
      );
    }

    const nextActive = new Map<string, FadingCallout>();
    for (const p of layout.placements) {
      const entry = visibleGlossByKey.get(p.key);
      if (!entry) continue;
      const colorIdx = phraseColorMap.get(entry.key) ?? 0;
      const recencyIdx = visibleGlossIndexByKey.get(p.key) ?? 0;
      const attn = computeLiveAttention({
        cardTop: p.y,
        cardHeight: p.height,
        anchorMidY: anchorMidYMapRef.current.get(p.key) ?? null,
        stageHeight: stageHeightRef.current,
        recencyIdx,
        isStreaming: entry.status === "streaming",
      });
      nextActive.set(p.key, {
        id: entry.id,
        placement: p,
        entry,
        seqNum: colorIdx + 1,
        colorIdx,
        exitOpacity: attn.cardOpacity,
        exitScale: attn.cardScale,
      });
    }
    lastActiveCalloutsRef.current = nextActive;
  }, [
    layout.placements,
    layout.spatialMode,
    phraseColorMap,
    visibleGlossByKey,
    visibleGlossIndexByKey,
    utterances.length,
  ]);

  // Auto-collapse manual test input when live mic turns on
  useEffect(() => {
    if (isMicActive) setInputDockOpen(false);
  }, [isMicActive]);

  // Close archive drawer on Escape
  useEffect(() => {
    if (!archiveOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setArchiveOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [archiveOpen]);

  useEffect(() => {
    isAutoScrollLockedRef.current = isAutoScrollLocked;
  }, [isAutoScrollLocked]);

  // Scroll transcript to bring a focused/clicked phrase into view
  useEffect(() => {
    if (!focusedPhraseKey || !scrollRef.current) return;
    const matches = scrollRef.current.querySelectorAll(
      `[data-phrase-key="${escapeAttr(focusedPhraseKey)}"]`,
    );
    const target = matches.length > 0 ? matches[matches.length - 1] : null;
    if (target && typeof target.scrollIntoView === "function") {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [focusedPhraseKey]);

  // Step one frame of damped card interpolation + live DOM tether tracking; returns whether settled
  const stepLayoutFrame = useCallback(
    (nowMs: number): boolean => {
      const stageEl = stageRef.current;
      const centerEl = centerColRef.current;
      const scrollEl = scrollRef.current;
      if (!stageEl || !centerEl || !scrollEl) return true;

      const stageRect = stageEl.getBoundingClientRect();
      if (stageRect.width < 100 || stageRect.height < 100) return true;
      stageHeightRef.current = stageRect.height;

      const cRect = centerEl.getBoundingClientRect();
      const sRect = scrollEl.getBoundingClientRect();
      const dockH = dockRef.current ? dockRef.current.getBoundingClientRect().height : 56;

      const centerRect: RectBox = {
        left: cRect.left - stageRect.left,
        top: cRect.top - stageRect.top,
        right: cRect.right - stageRect.left,
        bottom: cRect.bottom - stageRect.top,
      };

      const estimatedCardH = displayLang === "AUTO" ? 124 : 88;
      const targetAnchors = new Map<string, RectBox | null>();
      const nextFadeOpacities = new Map<string, number>();
      const nextAnchorMidYs = new Map<string, number>();

      const items: CalloutAnchorInput[] = [];
      for (let idx = 0; idx < visibleGlosses.length; idx++) {
        const g = visibleGlosses[idx];
        const isPinned = g.key === activePhraseKey || g.key === focusedPhraseKey;
        const matches = scrollEl.querySelectorAll(`[data-phrase-key="${escapeAttr(g.key)}"]`);
        let anchorRect: RectBox | null = null;
        let anchorOpacity = 1;

        // Prefer the latest occurrence currently visible below the top gradient fade exit line
        for (let i = matches.length - 1; i >= 0; i--) {
          const r = matches[i].getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) continue;
          const fade = computeScrollViewportFade({
            anchorTop: r.top,
            anchorBottom: r.bottom,
            viewportTop: sRect.top,
            viewportBottom: sRect.bottom,
          });
          if (fade.visible) {
            anchorRect = {
              left: r.left - stageRect.left,
              top: r.top - stageRect.top,
              right: r.right - stageRect.left,
              bottom: r.bottom - stageRect.top,
            };
            anchorOpacity = fade.opacity;
            break;
          }
        }

        if (!anchorRect && !isPinned) continue;

        targetAnchors.set(g.key, anchorRect);
        nextFadeOpacities.set(g.key, anchorRect ? anchorOpacity : 1);
        if (anchorRect) {
          nextAnchorMidYs.set(g.key, (anchorRect.top + anchorRect.bottom) * 0.5);
        }

        const cardNode = cardRefs.current.get(g.key);
        const measuredH = cardNode ? cardNode.getBoundingClientRect().height : 0;

        items.push({
          id: g.id,
          key: g.key,
          anchorRect,
          cardHeight: measuredH > 32 ? measuredH : estimatedCardH,
          recencyIdx: idx,
          isPinned,
          salienceScore: g.salienceScore,
          previousSide: sideMemoryRef.current.get(g.key),
        });
      }
      anchorFadeOpacityRef.current = nextFadeOpacities;
      anchorMidYMapRef.current = nextAnchorMidYs;

      const midCenterFloorInset = Math.round(stageRect.height * 0.34);
      const targetLayout = computeSpatialCallouts({
        stageWidth: stageRect.width,
        stageHeight: stageRect.height,
        centerRect,
        items,
        topInset: 48,
        bottomInset: Math.max(Math.round(dockH) + 28, midCenterFloorInset),
        maxPlacements: 6,
      });

      for (const p of targetLayout.placements) {
        sideMemoryRef.current.set(p.key, p.side);
      }

      if (!targetLayout.spatialMode) {
        interpolatedMapRef.current.clear();
        setLayout(targetLayout);
        return true;
      }

      const dtMs = lastFrameAtRef.current > 0 ? nowMs - lastFrameAtRef.current : 16;
      lastFrameAtRef.current = nowMs;

      const stepped = stepInterpolatedPlacements({
        current: interpolatedMapRef.current,
        targets: targetLayout.placements,
        targetAnchors,
        centerRect,
        dtMs,
        speed: 7.4,
      });
      interpolatedMapRef.current = stepped.nextMap;

      setLayout({
        ...targetLayout,
        placements: stepped.placements,
      });

      return stepped.settled;
    },
    [visibleGlosses, displayLang, activePhraseKey, focusedPhraseKey],
  );

  const stepLayoutFrameRef = useRef(stepLayoutFrame);
  stepLayoutFrameRef.current = stepLayoutFrame;

  const kickLayoutAnimation = useCallback((minDurationMs = 0) => {
    const now = performance.now();
    if (minDurationMs > 0) {
      animUntilRef.current = Math.max(animUntilRef.current, now + minDurationMs);
    }
    if (rafLoopRef.current !== null) return;
    lastFrameAtRef.current = now;
    const tick = (frameNow: number) => {
      rafLoopRef.current = null;
      const settled = stepLayoutFrameRef.current(frameNow);
      if (!settled || frameNow < animUntilRef.current) {
        rafLoopRef.current = window.requestAnimationFrame(tick);
      } else {
        lastFrameAtRef.current = 0;
      }
    };
    rafLoopRef.current = window.requestAnimationFrame(tick);
  }, []);

  // Smoothly glide the transcript upward as new lines and paragraphs grow at the bottom
  const kickSmoothAutoScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !isAutoScrollLockedRef.current) return;
    const target = Math.max(0, el.scrollHeight - el.clientHeight);
    if (target <= el.scrollTop + 0.5) return;

    if (reducedMotion) {
      lastProgrammaticScrollTopRef.current = target;
      isProgrammaticScrollRef.current = true;
      el.scrollTop = target;
      kickLayoutAnimation(140);
      return;
    }

    if (scrollRafRef.current !== null) return;
    virtualScrollTopRef.current = el.scrollTop;
    lastScrollFrameAtRef.current = performance.now();

    const stepAutoScroll = (now: number) => {
      scrollRafRef.current = null;
      const scroller = scrollRef.current;
      if (!scroller || !isAutoScrollLockedRef.current) {
        lastScrollFrameAtRef.current = 0;
        return;
      }
      const nextTarget = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const diff = nextTarget - virtualScrollTopRef.current;
      if (diff <= 0.75) {
        virtualScrollTopRef.current = nextTarget;
        lastProgrammaticScrollTopRef.current = nextTarget;
        isProgrammaticScrollRef.current = true;
        scroller.scrollTop = nextTarget;
        lastScrollFrameAtRef.current = 0;
        kickLayoutAnimation(180);
        return;
      }
      const dtMs = lastScrollFrameAtRef.current > 0 ? now - lastScrollFrameAtRef.current : 16;
      lastScrollFrameAtRef.current = now;
      const dtSec = Math.min(0.05, Math.max(0.004, dtMs / 1000));
      const alpha = 1 - Math.exp(-dtSec * 5.2);
      const stepPx = Math.max(0.55, diff * alpha);
      const nextTop = Math.min(nextTarget, virtualScrollTopRef.current + stepPx);
      virtualScrollTopRef.current = nextTop;
      lastProgrammaticScrollTopRef.current = nextTop;
      isProgrammaticScrollRef.current = true;
      scroller.scrollTop = nextTop;
      kickLayoutAnimation(140);
      scrollRafRef.current = window.requestAnimationFrame(stepAutoScroll);
    };

    scrollRafRef.current = window.requestAnimationFrame(stepAutoScroll);
  }, [kickLayoutAnimation, reducedMotion]);

  // Recompute & smoothly interpolate on content, gloss streaming, displayLang, or focus/hover changes
  useLayoutEffect(() => {
    kickSmoothAutoScroll();
    kickLayoutAnimation(220);
  }, [
    utterances,
    visibleGlosses,
    displayLang,
    activePhraseKey,
    focusedPhraseKey,
    isMicActive,
    inputDockOpen,
    kickSmoothAutoScroll,
    kickLayoutAnimation,
  ]);

  // Keep layout & leader lines synced on resize of stage, center column, prose, dock, or streaming cards
  useEffect(() => {
    const onResize = () => {
      kickSmoothAutoScroll();
      kickLayoutAnimation(260);
    };
    const ro = new ResizeObserver(onResize);
    cardRoRef.current = ro;
    if (stageRef.current) ro.observe(stageRef.current);
    if (centerColRef.current) ro.observe(centerColRef.current);
    if (proseRef.current) ro.observe(proseRef.current);
    if (dockRef.current) ro.observe(dockRef.current);
    for (const node of cardRefs.current.values()) {
      ro.observe(node);
    }

    window.addEventListener("resize", onResize);
    return () => {
      cardRoRef.current = null;
      ro.disconnect();
      window.removeEventListener("resize", onResize);
      if (rafLoopRef.current !== null) {
        window.cancelAnimationFrame(rafLoopRef.current);
        rafLoopRef.current = null;
      }
    };
  }, [kickLayoutAnimation, kickSmoothAutoScroll, utterances.length]);

  const handleWheel = useCallback((e: WheelEvent<HTMLDivElement>) => {
    if (e.deltaY < 0) {
      // User intentionally scrolled upward — immediately release auto-scroll lock so we never fight them
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
      isAutoScrollLockedRef.current = false;
      setIsAutoScrollLocked(false);
    }
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (el) {
      const wasProgrammatic =
        isProgrammaticScrollRef.current &&
        Math.abs(el.scrollTop - lastProgrammaticScrollTopRef.current) <= 2.5;
      if (wasProgrammatic) {
        isProgrammaticScrollRef.current = false;
      } else {
        const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        const nearBottom = distanceFromBottom < 40;
        isAutoScrollLockedRef.current = nearBottom;
        setIsAutoScrollLocked(nearBottom);
        if (!nearBottom && scrollRafRef.current !== null) {
          window.cancelAnimationFrame(scrollRafRef.current);
          scrollRafRef.current = null;
        }
      }
    }
    kickLayoutAnimation(180);
  }, [kickLayoutAnimation]);

  const jumpToLive = useCallback(() => {
    isAutoScrollLockedRef.current = true;
    setIsAutoScrollLocked(true);
    kickSmoothAutoScroll();
  }, [kickSmoothAutoScroll]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    onSubmitText(cleaned);
    setDraft("");
    setIsAutoScrollLocked(true);
  };

  const triggerLabel =
    latestSubstantiveUtt?.triggerProvider === "openai-discourse" ||
    latestSubstantiveUtt?.triggerProvider === "gemini-discourse"
      ? "discourse"
      : latestSubstantiveUtt?.triggerProvider === "glosstrigger-v2"
        ? "local"
        : latestSubstantiveUtt?.triggerProvider === "openai-decisions"
          ? "decisions"
          : latestSubstantiveUtt?.triggerProvider === "openai-responses"
            ? "responses"
            : latestSubstantiveUtt?.triggerProvider === "gemini-singlepass"
              ? "gemini 1-pass"
              : latestSubstantiveUtt?.triggerProvider;

  const hasAnyActive = activePhraseKey !== null && placedKeySet.has(activePhraseKey);
  const shownNoteCount = layout.spatialMode ? layout.placements.length : visibleGlosses.length;
  const earlierCount = layout.spatialMode
    ? Math.max(0, visibleGlosses.length - layout.placements.length)
    : 0;

  return (
    <section
      ref={stageRef}
      data-gloss-landing="true"
      className="gs-stage-paper relative flex flex-1 min-h-0 flex-col overflow-hidden"
    >
      {/* Live-Only Top-Left Status HUD (hidden on empty state for pure archival paper) */}
      {utterances.length > 0 && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2 px-4 py-2.5 sm:px-5">
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            {latestSubstantiveUtt && (
              <PillBadge tone="neutral" className="bg-[var(--gs-surface)]/88 backdrop-blur-xs">
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${DOMAIN_DOT[latestSubstantiveUtt.domain]}`}
                />
                <span className="uppercase">{latestSubstantiveUtt.domain}</span>
                {latestSubstantiveUtt.triggerLatencyMs !== undefined && (
                  <span className="text-[var(--gs-ink-3)]">
                    · {triggerLabel} {latestSubstantiveUtt.triggerLatencyMs} ms
                  </span>
                )}
              </PillBadge>
            )}

            {shownNoteCount > 0 && (
              <span className="font-mono-tabular text-[10.5px] text-[var(--gs-ink-3)]">
                {shownNoteCount} {shownNoteCount === 1 ? "note" : "notes"}
              </span>
            )}

            {hiddenByDepthCount > 0 && onShowAllTerms && (
              <button
                type="button"
                onClick={onShowAllTerms}
                title={`Currently filtering with "${activeFilterPreset.label}" — click to show all caught terms`}
                className="cursor-pointer rounded-full border border-[var(--gs-warn-border)] bg-[var(--gs-warn-soft)]/95 px-2.5 py-0.5 font-mono-tabular text-[10.5px] font-medium text-[var(--gs-warn)] backdrop-blur-xs transition hover:brightness-95"
              >
                {hiddenByDepthCount} filtered · Show all
              </button>
            )}

            {earlierCount > 0 && (
              <button
                type="button"
                onClick={() => setArchiveOpen(true)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--gs-border)] bg-[var(--gs-surface)]/92 px-2.5 py-0.5 font-mono-tabular text-[10.5px] font-medium text-[var(--gs-ink-2)] backdrop-blur-xs transition hover:border-[var(--gs-border-strong)] hover:text-[var(--gs-ink-1)]"
              >
                <Layers className="h-3 w-3 opacity-70" />
                <span>+{earlierCount} earlier</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* SVG Leader-Line Layer connecting highlighted words to surrounding callout cards (renders behind text) */}
      {layout.spatialMode && (layout.placements.length > 0 || fadingCallouts.length > 0) && (
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible"
        >
          {fadingCallouts.map((fc) => {
            if (!fc.placement.connector) return null;
            const color = getGlossColor(fc.colorIdx);
            return (
              <g key={`fade_conn_${fc.id}`} style={{ opacity: fc.exitOpacity }}>
                <g className="connector-fade-out">
                  <path
                    pathLength={1}
                    d={fc.placement.connector.pathD}
                    fill="none"
                    stroke={color.border}
                    strokeWidth={1.05}
                    strokeLinecap="round"
                    className="connector-retract"
                  />
                  <circle
                    cx={fc.placement.connector.startX}
                    cy={fc.placement.connector.startY}
                    r={2.1}
                    fill={color.border}
                  />
                  <circle
                    cx={fc.placement.connector.endX}
                    cy={fc.placement.connector.endY}
                    r={2.1}
                    fill={color.border}
                  />
                </g>
              </g>
            );
          })}

          {layout.placements.map((p) => {
            if (!p.connector) return null;
            const entry = visibleGlossByKey.get(p.key);
            const colorIdx = phraseColorMap.get(p.key) ?? 0;
            const color = getGlossColor(colorIdx);
            const isActive = activePhraseKey === p.key;
            const recencyIdx = visibleGlossIndexByKey.get(p.key) ?? 0;
            const attn = computeLiveAttention({
              cardTop: p.y,
              cardHeight: p.height,
              anchorMidY: anchorMidYMapRef.current.get(p.key) ?? null,
              stageHeight: stageHeightRef.current,
              recencyIdx,
              isActive,
              isStreaming: entry?.status === "streaming",
              hasAnyActive,
            });
            const topFade = anchorFadeOpacityRef.current.get(p.key) ?? 1;
            const lineOpacity = isActive
              ? attn.tetherOpacity
              : Math.min(attn.tetherOpacity, attn.tetherOpacity * (0.28 + 0.72 * topFade));
            const strokeColor =
              isActive || attn.salience > 0.84 ? color.dot : color.border;
            const dotRadius = isActive ? 3.1 : 1.7 + 0.9 * attn.salience;

            return (
              <g
                key={`conn_${p.id}`}
                style={{
                  opacity: lineOpacity,
                  transition: "opacity 220ms ease",
                }}
              >
                <path
                  pathLength={1}
                  d={p.connector.pathD}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={attn.tetherWidth}
                  strokeLinecap="round"
                  className="tether-draw-stroke"
                />
                <circle
                  cx={p.connector.startX}
                  cy={p.connector.startY}
                  r={dotRadius}
                  fill={strokeColor}
                  className="tether-dot-origin"
                />
                <circle
                  cx={p.connector.endX}
                  cy={p.connector.endY}
                  r={dotRadius}
                  fill={strokeColor}
                  className="tether-dot-tip"
                />
              </g>
            );
          })}
        </svg>
      )}

      {/* Smoothly fading callouts whose phrases just scrolled past the top fade */}
      {layout.spatialMode &&
        fadingCallouts.map((fc) => (
          <article
            key={`fade_card_${fc.id}`}
            aria-hidden="true"
            style={{
              width: `${fc.placement.width}px`,
              transform: `translate3d(${fc.placement.x}px, ${fc.placement.y}px, 0) scale(${fc.exitScale.toFixed(3)})`,
              transformOrigin: fc.placement.side === "left" ? "right center" : "left center",
              opacity: fc.exitOpacity,
            }}
            className="pointer-events-none absolute left-0 top-0 z-20"
          >
            <div className="callout-fade-out rounded-[var(--gs-radius-lg)] border border-[var(--gs-border)] bg-[var(--gs-surface)]/95 px-4 py-3 backdrop-blur-xs">
              <GlossCalloutBody
                entry={fc.entry}
                seqNum={fc.seqNum}
                colorIdx={fc.colorIdx}
                isActive={false}
                isLatest={false}
                displayLang={displayLang}
              />
            </div>
          </article>
        ))}

      {/* Surrounding Floating Callout Cards (Left & Right Wings on wide screens) */}
      {layout.spatialMode &&
        layout.placements.map((p) => {
          const entry = visibleGlossByKey.get(p.key);
          if (!entry) return null;
          const colorIdx = phraseColorMap.get(entry.key) ?? 0;
          const seqNum = colorIdx + 1;
          const color = getGlossColor(colorIdx);
          const isActive = activePhraseKey === entry.key;
          const recencyIdx = visibleGlossIndexByKey.get(entry.key) ?? 0;
          const isLatest = recencyIdx === 0;
          const attn = computeLiveAttention({
            cardTop: p.y,
            cardHeight: p.height,
            anchorMidY: anchorMidYMapRef.current.get(entry.key) ?? null,
            stageHeight: stageHeightRef.current,
            recencyIdx,
            isActive,
            isStreaming: entry.status === "streaming",
            hasAnyActive,
          });
          const isFocal = isActive || attn.salience >= 0.78;
          const shadowAlpha = (0.015 + 0.055 * attn.salience).toFixed(3);
          const shadowBlur = Math.round(4 + 14 * attn.salience);

          const emergeCls = p.side === "left" ? "callout-emerge-left" : "callout-emerge-right";

          return (
            <article
              key={entry.id}
              data-gloss-id={entry.id}
              data-gloss-card={entry.key}
              ref={(el) => {
                const prev = cardRefs.current.get(entry.key);
                if (prev && prev !== el) {
                  cardRoRef.current?.unobserve(prev);
                }
                if (el) {
                  cardRefs.current.set(entry.key, el);
                  cardRoRef.current?.observe(el);
                } else {
                  cardRefs.current.delete(entry.key);
                }
              }}
              onClick={() => onSelectPhrase(entry.key)}
              onMouseEnter={() => onHoverPhrase(entry.key)}
              onMouseLeave={() => onHoverPhrase(null)}
              style={{
                width: `${p.width}px`,
                transform: `translate3d(${p.x}px, ${p.y}px, 0) scale(${attn.cardScale.toFixed(3)})`,
                transformOrigin: p.side === "left" ? "right center" : "left center",
                opacity: attn.cardOpacity,
                filter:
                  attn.cardSaturation < 0.98
                    ? `saturate(${attn.cardSaturation.toFixed(2)})`
                    : undefined,
                transition: "opacity 240ms ease, filter 280ms ease",
              }}
              className={`absolute left-0 top-0 cursor-pointer ${isActive ? "z-40" : "z-30"}`}
            >
              <div
                style={{
                  borderColor: isActive ? color.ring : undefined,
                  boxShadow: isActive
                    ? `0 8px 24px rgba(24,24,27,0.10), 0 0 0 1px ${color.ring}`
                    : `0 2px ${shadowBlur}px rgba(24,24,27,${shadowAlpha})`,
                }}
                className={`${emergeCls} rounded-[var(--gs-radius-lg)] border px-4 py-3 backdrop-blur-xs transition-[border-color,box-shadow,background-color] duration-200 ${
                  isActive
                    ? "bg-[var(--gs-surface)]"
                    : isFocal
                      ? "border-[var(--gs-border-strong)]/85 bg-[var(--gs-surface)]"
                      : "border-[var(--gs-border)]/85 bg-[var(--gs-surface-subtle)]/92 hover:border-[var(--gs-border-strong)]"
                }`}
              >
                <GlossCalloutBody
                  entry={entry}
                  seqNum={seqNum}
                  colorIdx={colorIdx}
                  isActive={isActive}
                  isLatest={isLatest}
                  displayLang={displayLang}
                />
              </div>
            </article>
          );
        })}

      {/* Full-Height Centered Scrolling Speech Body with Top Gradient Fade (renders above tethers) */}
      <div className="pointer-events-none relative z-20 flex flex-1 min-h-0 flex-col items-center px-4 pt-0 pb-1">
        <div
          ref={centerColRef}
          className="pointer-events-auto relative flex w-full max-w-[520px] xl:max-w-[580px] 2xl:max-w-[620px] flex-1 min-h-0 flex-col"
        >
          {/* Whisper-quiet focal horizon registration marks when live */}
          {utterances.length > 0 && (
            <>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -left-2.5 top-[54%] hidden h-px w-2.5 bg-[var(--gs-border-strong)]/60 sm:block"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -right-2.5 top-[54%] hidden h-px w-2.5 bg-[var(--gs-border-strong)]/60 sm:block"
              />
            </>
          )}

          <div
            ref={scrollRef}
            data-transcript-stage="true"
            onScroll={handleScroll}
            onWheel={handleWheel}
            className="editorial-scroll-quiet transcript-top-fade flex flex-1 min-h-0 flex-col overflow-y-auto px-5 sm:px-7"
          >
            {utterances.length === 0 ? (
              <div className="my-auto flex flex-col items-center pb-[12vh] pt-8 text-center">
                <BrandMark
                  size={44}
                  variant="paper"
                  className="mb-4 rounded-[11px] shadow-[var(--gs-shadow-sm)]"
                />
                <p className="font-mono-tabular text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--gs-ink-3)]">
                  Live Bilingual Marginalia
                </p>
                <h1 className="mt-2 font-editorial text-[32px] sm:text-[38px] leading-[1.12] tracking-[-0.02em] text-[var(--gs-ink-1)]">
                  Speak freely in English &amp; 中文.
                </h1>
                <p className="mt-3 max-w-[420px] text-[13.5px] leading-[1.6] text-[var(--gs-ink-3)]">
                  What was just said stays anchored at mid-center while bilingual notes fan out
                  beside it — older speech and cards softly recede upward as the talk moves on.
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                  <Button
                    variant={isMicActive ? "live" : "primary"}
                    size="md"
                    onClick={onToggleMic}
                  >
                    <Mic className="h-3.5 w-3.5" />
                    <span>{isMicActive ? "Stop Listening" : "Start Listening"}</span>
                  </Button>
                  <Button
                    variant={isDemoStreaming ? "danger-soft" : "secondary"}
                    size="md"
                    onClick={onLoadTechDemo}
                    title="Stream a 25-paragraph bilingual technical talk live with connected annotations (no API required)"
                  >
                    <FileText className="h-3.5 w-3.5 opacity-80" />
                    <span>{isDemoStreaming ? "Stop 25¶ Stream" : "Stream 25¶ Tech Demo"}</span>
                  </Button>
                </div>

                <div className="mt-7 flex w-full max-w-[380px] flex-col items-center gap-2.5">
                  <div className="flex w-full items-center gap-3">
                    <HairlineDivider orientation="horizontal" />
                    <span className="shrink-0 font-mono-tabular text-[10px] uppercase tracking-[0.1em] text-[var(--gs-ink-4)]">
                      Or try a sample
                    </span>
                    <HairlineDivider orientation="horizontal" />
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {quickPills.slice(0, 3).map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => onSubmitText(item.text)}
                        className="cursor-pointer rounded-full border border-[var(--gs-border)] bg-[var(--gs-surface)]/85 px-3 py-1 text-[11.5px] font-medium text-[var(--gs-ink-2)] transition hover:border-[var(--gs-border-strong)] hover:bg-[var(--gs-surface)] hover:text-[var(--gs-ink-1)]"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div
                ref={proseRef}
                className="flex min-h-full flex-col justify-end pt-[32vh] pb-[38vh]"
              >
                {paragraphs.map((group, pIdx) => {
                  const isLast = pIdx === paragraphs.length - 1;
                  const paraId = group[0]?.id ?? `para_${pIdx}`;

                  return (
                    <p
                      key={paraId}
                      className={`${isLast ? "mb-0 text-[var(--gs-ink-1)]" : "mb-5 text-[var(--gs-ink-2)]"} text-[17.5px] xl:text-[19px] leading-[2.05] tracking-[-0.008em] break-words transition-colors duration-300`}
                    >
                      {group.map((utt, uIdx) => {
                        const visibleSpans = filterSpansForThreshold(
                          utt.spans,
                          threshold,
                          knownKeys,
                        );
                        const births = charBirthsByUttRef.current.get(utt.id) ?? [];
                        const sep =
                          uIdx > 0 ? joinSeparator(group[uIdx - 1].text, utt.text) : "";
                        return (
                          <span key={utt.id}>
                            {sep}
                            <span
                              data-utt-clause={utt.id}
                              className={utt.isPartial ? "text-[var(--gs-ink-3)]" : undefined}
                            >
                              {renderHighlightedText(
                                utt.id,
                                utt.text,
                                visibleSpans,
                                {
                                  births,
                                  nowMs: renderNowMs,
                                  reducedMotion,
                                },
                                phraseColorMap,
                                activePhraseKey,
                                onSelectPhrase,
                                onHoverPhrase,
                              )}
                              {utt.isPartial && (
                                <span
                                  data-utt-partial-tail={utt.id}
                                  className="ml-0.5 inline-block h-4 w-[1.5px] align-middle bg-[var(--gs-accent)]/70 animate-pulse"
                                />
                              )}
                            </span>
                          </span>
                        );
                      })}
                    </p>
                  );
                })}
              </div>
            )}
          </div>

          {/* Jump-to-live floating pill when user scrolls up */}
          {!isAutoScrollLocked && utterances.length > 0 && (
            <button
              type="button"
              onClick={jumpToLive}
              className="absolute bottom-3 left-1/2 z-30 -translate-x-1/2 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--gs-ink-1)]/92 px-3.5 py-1.5 text-[11.5px] font-medium text-white shadow-[var(--gs-shadow-md)] backdrop-blur-xs transition hover:bg-[var(--gs-ink-1)]"
            >
              <ArrowDown className="h-3.5 w-3.5" />
              <span>Jump to live</span>
            </button>
          )}
        </div>
      </div>

      {/* Narrow-Viewport Fallback Shelf (< 960px where left/right wings don't fit) */}
      {!layout.spatialMode && visibleGlosses.length > 0 && (
        <div className="editorial-scroll relative z-20 max-h-[34vh] shrink-0 overflow-y-auto border-t border-[var(--gs-border)] bg-[var(--gs-surface-subtle)] px-4 py-3">
          <div className="mx-auto grid max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
            {visibleGlosses.map((entry, idx) => {
              const colorIdx = phraseColorMap.get(entry.key) ?? idx;
              const seqNum = colorIdx + 1;
              const color = getGlossColor(colorIdx);
              const isActive = activePhraseKey === entry.key;
              return (
                <article
                  key={entry.id}
                  data-gloss-id={entry.id}
                  data-gloss-card={entry.key}
                  onClick={() => onSelectPhrase(entry.key)}
                  onMouseEnter={() => onHoverPhrase(entry.key)}
                  onMouseLeave={() => onHoverPhrase(null)}
                  style={
                    isActive
                      ? { borderColor: color.ring, boxShadow: `0 0 0 1px ${color.ring}` }
                      : undefined
                  }
                  className="cursor-pointer rounded-[var(--gs-radius-lg)] border border-[var(--gs-border)] bg-[var(--gs-surface)] px-3.5 py-2.5 transition hover:border-[var(--gs-border-strong)]"
                >
                  <GlossCalloutBody
                    entry={entry}
                    seqNum={seqNum}
                    colorIdx={colorIdx}
                    isActive={isActive}
                    isLatest={idx === 0}
                    displayLang={displayLang}
                  />
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Centered Bottom Audio Waveform & Adaptive Dock */}
      <div
        ref={dockRef}
        className="relative z-30 shrink-0 px-4 pb-3 pt-1"
      >
        <div className="mx-auto flex w-full max-w-[520px] xl:max-w-[580px] 2xl:max-w-[620px] flex-col gap-1.5">
          <LiveWaveformBar
            isActive={isMicActive}
            signalRef={audioSignalRef}
            onStop={onToggleMic}
            className="flex items-center gap-3 rounded-[var(--gs-radius-lg)] border border-[var(--gs-border)] bg-[var(--gs-surface)]/95 px-3.5 py-2 shadow-[var(--gs-shadow-sm)] backdrop-blur-xs"
          />

          {utterances.length === 0 && !isMicActive ? (
            /* Serene minimal input bar on empty state — zero duplicate Start Mic / Demo buttons */
            <form
              onSubmit={handleSubmit}
              className="flex items-center gap-2 rounded-[var(--gs-radius-lg)] border border-[var(--gs-border)] bg-[var(--gs-surface)]/92 px-3 py-1.5 shadow-[var(--gs-shadow-xs)] backdrop-blur-xs transition focus-within:border-[var(--gs-border-strong)]"
            >
              <Keyboard className="h-3.5 w-3.5 shrink-0 text-[var(--gs-ink-4)]" />
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Type or paste an English / 中文 sentence to test live…"
                className="min-w-0 flex-1 bg-transparent py-0.5 text-[12.5px] text-[var(--gs-ink-1)] placeholder:text-[var(--gs-ink-4)] focus:outline-none"
              />
              <Button
                type="submit"
                variant="primary"
                size="xs"
                disabled={!draft.trim()}
                aria-label="Analyze sentence"
              >
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </form>
          ) : (
            <div className="rounded-[var(--gs-radius-lg)] border border-[var(--gs-border)] bg-[var(--gs-surface)]/92 shadow-[var(--gs-shadow-xs)] backdrop-blur-xs">
              <div className="flex items-center justify-between gap-2 px-3 py-1.5">
                <button
                  type="button"
                  onClick={() => setInputDockOpen((v) => !v)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-[var(--gs-radius-sm)] px-1 py-0.5 text-[11px] font-medium text-[var(--gs-ink-3)] transition hover:bg-[var(--gs-surface-muted)]/70 hover:text-[var(--gs-ink-1)]"
                >
                  <Keyboard className="h-3.5 w-3.5 shrink-0" />
                  <span>Type / Test Samples</span>
                  {inputDockOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  ) : (
                    <ChevronUp className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  )}
                </button>

                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    variant={isDemoStreaming ? "danger-soft" : "secondary"}
                    size="xs"
                    onClick={onLoadTechDemo}
                    title={
                      isDemoStreaming
                        ? "Stop streaming the 25-paragraph technical demo"
                        : "Stream 25 paragraphs of bilingual technical text live with connected annotations"
                    }
                  >
                    {isDemoStreaming ? (
                      <StatusDot state="live" />
                    ) : (
                      <FileText className="h-3 w-3 opacity-75" />
                    )}
                    <span>{isDemoStreaming ? "Stop Demo" : "Stream 25¶ Demo"}</span>
                  </Button>

                  {!isMicActive && (
                    <Button
                      variant="primary"
                      size="xs"
                      onClick={onToggleMic}
                      aria-label="Start microphone"
                      title="Start live microphone"
                    >
                      <Mic className="h-3 w-3" />
                      <span>Start Mic</span>
                    </Button>
                  )}
                </div>
              </div>

              {inputDockOpen && (
                <div className="border-t border-[var(--gs-border-subtle)] px-3 py-2.5">
                  <form onSubmit={handleSubmit} className="flex gap-1.5">
                    <input
                      type="text"
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      placeholder="Type or paste an EN / 中文 sentence..."
                      className="min-w-0 flex-1 rounded-[var(--gs-radius-sm)] border border-[var(--gs-border)] bg-[var(--gs-surface)] px-2.5 py-1.5 text-xs text-[var(--gs-ink-1)] placeholder:text-[var(--gs-ink-4)] focus:border-[var(--gs-border-strong)] focus:outline-none"
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="xs"
                      disabled={!draft.trim()}
                      aria-label="Analyze sentence"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </form>

                  <div className="mt-2 flex flex-wrap gap-1">
                    {quickPills.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => onSubmitText(item.text)}
                        className="cursor-pointer rounded-full border border-[var(--gs-border)] bg-[var(--gs-surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--gs-ink-2)] transition hover:border-[var(--gs-border-strong)] hover:bg-[var(--gs-surface-subtle)] hover:text-[var(--gs-ink-1)]"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Lightweight Slide-Over Archive for Earlier Annotations in Long Talks */}
      {archiveOpen && (
        <div
          onClick={() => setArchiveOpen(false)}
          className="fixed inset-0 z-50 flex justify-end bg-[#181715]/24 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-sm flex-col border-l border-[var(--gs-border)] bg-[var(--gs-canvas)] shadow-[var(--gs-shadow-lg)]"
            role="dialog"
            aria-modal="true"
            aria-label="All session annotations"
          >
            <div className="flex items-start justify-between border-b border-[var(--gs-border-subtle)] bg-[var(--gs-surface)] px-5 py-4">
              <div>
                <p className="font-mono-tabular text-[10px] font-medium uppercase tracking-[0.12em] text-[var(--gs-ink-3)]">
                  Archive · {visibleGlosses.length} {visibleGlosses.length === 1 ? "note" : "notes"}
                </p>
                <h2 className="mt-0.5 font-editorial text-[22px] leading-tight tracking-[-0.015em] text-[var(--gs-ink-1)]">
                  Session Annotations
                </h2>
                <p className="mt-0.5 text-[11.5px] text-[var(--gs-ink-3)]">
                  Click any note to jump back to where it was spoken.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setArchiveOpen(false)}
                aria-label="Close annotations drawer"
                className="cursor-pointer rounded-[var(--gs-radius-sm)] p-1.5 text-[var(--gs-ink-3)] transition hover:bg-[var(--gs-surface-muted)] hover:text-[var(--gs-ink-1)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="editorial-scroll flex-1 space-y-2.5 overflow-y-auto p-4">
              {visibleGlosses.map((entry, idx) => {
                const colorIdx = phraseColorMap.get(entry.key) ?? idx;
                const seqNum = colorIdx + 1;
                const isActive = activePhraseKey === entry.key;
                return (
                  <article
                    key={`arch_${entry.id}`}
                    onClick={() => {
                      onSelectPhrase(entry.key);
                      setArchiveOpen(false);
                    }}
                    className="cursor-pointer rounded-[var(--gs-radius-lg)] border border-[var(--gs-border)] bg-[var(--gs-surface)] px-3.5 py-2.5 transition hover:border-[var(--gs-border-strong)]"
                  >
                    <GlossCalloutBody
                      entry={entry}
                      seqNum={seqNum}
                      colorIdx={colorIdx}
                      isActive={isActive}
                      isLatest={idx === 0}
                      displayLang={displayLang}
                    />
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
