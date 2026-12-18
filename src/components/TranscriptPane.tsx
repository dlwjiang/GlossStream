import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MutableRefObject,
} from "react";
import { ArrowDown, ArrowRight, ChevronDown, ChevronUp, Keyboard } from "lucide-react";
import { LiveWaveformBar, type LiveAudioSignal } from "./LiveWaveformBar";
import { getGlossColor } from "../lib/glossColors";
import { filterSpansForThreshold } from "../lib/glosstrigger";
import {
  getMetaPromptPreset,
  normalizePhraseKey,
  type Domain,
  type MetaPromptConfig,
  type ScoredSpan,
  type Utterance,
} from "../types";

interface TranscriptPaneProps {
  utterances: Utterance[];
  threshold: number;
  knownKeys: Set<string>;
  phraseColorMap: Map<string, number>;
  activePhraseKey: string | null;
  metaPrompt: MetaPromptConfig;
  isMicActive: boolean;
  audioSignalRef: MutableRefObject<LiveAudioSignal>;
  onSelectPhrase: (phraseKey: string) => void;
  onHoverPhrase: (phraseKey: string | null) => void;
  onSubmitText: (text: string) => void;
}

const DOMAIN_DOT: Record<Domain, string> = {
  tech: "bg-sky-600",
  finance: "bg-emerald-600",
  science: "bg-violet-600",
  business: "bg-amber-600",
  everyday: "bg-zinc-400",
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

function joinSeparator(prevText: string, nextText: string): string {
  const trimmedPrev = prevText.trimEnd();
  const trimmedNext = nextText.trimStart();
  if (!trimmedPrev || !trimmedNext) return "";
  const lastChar = trimmedPrev[trimmedPrev.length - 1];
  const firstChar = trimmedNext[0];
  const isCjk = (ch: string) => /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/.test(ch);
  if (isCjk(lastChar) && isCjk(firstChar)) return "";
  return " ";
}

function renderHighlightedText(
  utteranceId: string,
  text: string,
  spans: ScoredSpan[],
  phraseColorMap: Map<string, number>,
  activePhraseKey: string | null,
  onSelectPhrase: (key: string) => void,
  onHoverPhrase: (key: string | null) => void,
) {
  if (!spans.length) return <span>{text}</span>;

  const nodes: React.ReactNode[] = [];
  let cursor = 0;

  for (let i = 0; i < spans.length; i++) {
    const sp = spans[i];
    if (sp.start > cursor) {
      nodes.push(<span key={`t_${i}`}>{text.slice(cursor, sp.start)}</span>);
    }
    const key = normalizePhraseKey(sp.phrase);
    const colorIdx = phraseColorMap.get(key) ?? i;
    const seqNum = colorIdx + 1;
    const isActive = activePhraseKey === key;
    const color = getGlossColor(colorIdx);

    nodes.push(
      <button
        key={`s_${i}_${sp.start}`}
        type="button"
        data-utt-span={`${utteranceId}:${key}`}
        data-phrase-key={key}
        onClick={() => onSelectPhrase(key)}
        onMouseEnter={() => onHoverPhrase(key)}
        onMouseLeave={() => onHoverPhrase(null)}
        title={`#${seqNum} ${sp.phrase}`}
        style={{
          backgroundColor: isActive ? color.bgFocus : color.bg,
          borderBottom: `2px solid ${isActive ? color.ring : color.border}`,
          boxShadow: isActive ? `0 0 0 2px ${color.ring}` : undefined,
        }}
        className="mx-[1.5px] inline-flex items-baseline gap-1.5 rounded-[5px] px-2 py-[1px] text-left font-semibold text-zinc-950 transition hover:brightness-95"
      >
        <span
          className="font-mono-tabular text-xs font-bold leading-none select-none"
          style={{ color: color.dot }}
        >
          {seqNum}
        </span>
        <span>{text.slice(sp.start, sp.end)}</span>
      </button>,
    );
    cursor = sp.end;
  }

  if (cursor < text.length) {
    nodes.push(<span key="tail">{text.slice(cursor)}</span>);
  }
  return nodes;
}

export function TranscriptPane({
  utterances,
  threshold,
  knownKeys,
  phraseColorMap,
  activePhraseKey,
  metaPrompt,
  isMicActive,
  audioSignalRef,
  onSelectPhrase,
  onHoverPhrase,
  onSubmitText,
}: TranscriptPaneProps) {
  const [draft, setDraft] = useState("");
  const [isAutoScrollLocked, setIsAutoScrollLocked] = useState(true);
  const [inputDockOpen, setInputDockOpen] = useState(true);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Auto-collapse manual test input while live mic is active so stage captions fill 100% height
  useEffect(() => {
    if (isMicActive) {
      setInputDockOpen(false);
    }
  }, [isMicActive]);

  const activePreset = getMetaPromptPreset(metaPrompt.modeId);
  const latestUtt = utterances.length > 0 ? utterances[utterances.length - 1] : null;
  // Keep header domain & latency anchored to the latest analyzed utterance (ignore empty filler like "Um,")
  const latestSubstantiveUtt = useMemo(() => {
    for (let i = utterances.length - 1; i >= 0; i--) {
      const u = utterances[i];
      if ((u.triggerLatencyMs ?? 0) > 0 || u.spans.length > 0) return u;
    }
    return latestUtt;
  }, [utterances, latestUtt]);

  // Group continuous utterances into clean paragraphs (new paragraph after >15s pause)
  const paragraphs = useMemo(() => {
    const groups: Utterance[][] = [];
    for (const utt of utterances) {
      const currentGroup = groups[groups.length - 1];
      if (!currentGroup) {
        groups.push([utt]);
        continue;
      }
      const prev = currentGroup[currentGroup.length - 1];
      const gapMs = utt.createdAt - prev.createdAt;
      if (gapMs > 15_000) {
        groups.push([utt]);
      } else {
        currentGroup.push(utt);
      }
    }
    return groups;
  }, [utterances]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsAutoScrollLocked(distanceFromBottom < 48);
  }, []);

  const jumpToLive = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    setIsAutoScrollLocked(true);
  }, []);

  useEffect(() => {
    if (!isAutoScrollLocked) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [utterances, isAutoScrollLocked]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    onSubmitText(cleaned);
    setDraft("");
    setIsAutoScrollLocked(true);
  };

  const quickPills = useMemo(() => {
    const pills: { label: string; text: string }[] = [
      { label: `${activePreset.shortLabel} Sample`, text: activePreset.sampleUtterance },
    ];
    for (const item of QUICK_TEST_SENTENCES) {
      if (item.text !== activePreset.sampleUtterance) {
        pills.push(item);
      }
    }
    return pills.slice(0, 4);
  }, [activePreset]);

  return (
    <section className="relative flex h-full min-h-0 flex-col bg-white lg:border-r lg:border-[#e7e5e0]">
      {/* Slim Pane Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#e5e2da] bg-[#faf9f6] px-5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-zinc-700">
            Live Transcript
          </span>
          {latestSubstantiveUtt && (
            <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] font-medium text-zinc-500">
              <span
                className={`inline-block h-2 w-2 rounded-full ${DOMAIN_DOT[latestSubstantiveUtt.domain]}`}
              />
              <span className="uppercase">{latestSubstantiveUtt.domain}</span>
            </span>
          )}
        </div>
        <span className="font-mono-tabular text-[11px] text-zinc-500">
          {latestSubstantiveUtt?.triggerLatencyMs !== undefined
            ? `${
                latestSubstantiveUtt.triggerProvider === "glosstrigger-v2"
                  ? "local"
                  : latestSubstantiveUtt.triggerProvider === "openai-decisions"
                    ? "decisions"
                    : latestSubstantiveUtt.triggerProvider === "openai-responses"
                      ? "responses"
                      : latestSubstantiveUtt.triggerProvider === "gemini-singlepass"
                        ? "gemini 1-pass"
                        : latestSubstantiveUtt.triggerProvider
              } · ${latestSubstantiveUtt.triggerLatencyMs} ms`
            : `${utterances.length} segs`}
        </span>
      </div>

      {/* Continuous Paragraph Transcript — audience-scale caption type; FX ride on ProjectorFxOverlay */}
      <div
        ref={scrollRef}
        data-transcript-stage="true"
        onScroll={handleScroll}
        className="editorial-scroll relative flex-1 min-h-0 overflow-y-auto px-5 py-5 pb-10 space-y-4"
      >
        {utterances.length === 0 ? (
          <div className="flex h-full min-h-[240px] flex-col items-center justify-center text-center px-4">
            <p className="text-lg font-semibold text-zinc-800">
              Press <span className="font-bold text-zinc-950">Start Mic</span> or test a sample below.
            </p>
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-zinc-500">
              Spoken EN/ZH speech flows continuously here with color- and number-matched phrase highlights.
            </p>
          </div>
        ) : (
          paragraphs.map((group, pIdx) => (
            <p
              key={group[0].id ?? pIdx}
              className="text-[17px] xl:text-[19px] leading-[1.82] text-zinc-900 break-words"
            >
              {group.map((utt, uIdx) => {
                const visibleSpans = filterSpansForThreshold(utt.spans, threshold, knownKeys);
                const sep = uIdx > 0 ? joinSeparator(group[uIdx - 1].text, utt.text) : "";
                return (
                  <span key={utt.id}>
                    {sep}
                    <span
                      data-utt-clause={utt.id}
                      className={utt.isPartial ? "text-zinc-500" : undefined}
                    >
                      {renderHighlightedText(
                        utt.id,
                        utt.text,
                        visibleSpans,
                        phraseColorMap,
                        activePhraseKey,
                        onSelectPhrase,
                        onHoverPhrase,
                      )}
                      {utt.isPartial && (
                        <span
                          data-utt-partial-tail={utt.id}
                          className="ml-0.5 inline-block h-4 w-0.5 align-middle bg-zinc-400 animate-pulse"
                        />
                      )}
                    </span>
                  </span>
                );
              })}
            </p>
          ))
        )}
      </div>

      {/* Jump-to-live floating pill when user scrolled up */}
      {!isAutoScrollLocked && utterances.length > 0 && (
        <button
          type="button"
          onClick={jumpToLive}
          className={`absolute right-4 z-10 inline-flex items-center gap-1 rounded-full bg-zinc-900/90 px-3 py-1.5 text-xs font-medium text-white shadow-md backdrop-blur-xs transition hover:bg-zinc-900 ${
            inputDockOpen
              ? isMicActive
                ? "bottom-[188px]"
                : "bottom-[100px]"
              : isMicActive
                ? "bottom-[132px]"
                : "bottom-[46px]"
          }`}
        >
          <ArrowDown className="h-3.5 w-3.5" />
          <span>Jump to live</span>
        </button>
      )}

      {/* Real-Time Audio Waveform Strip (visible whenever live mic is active) */}
      <LiveWaveformBar isActive={isMicActive} signalRef={audioSignalRef} />

      {/* Collapsible Manual Input + Quick Tests (auto-collapses during live mic for full-stage captions) */}
      <div className="shrink-0 border-t border-[#e7e4dc] bg-[#faf9f6]">
        <button
          type="button"
          onClick={() => setInputDockOpen((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-1.5 text-[11px] font-medium text-zinc-500 transition hover:bg-[#f2f0ea] hover:text-zinc-800"
        >
          <span className="inline-flex items-center gap-1.5">
            <Keyboard className="h-3.5 w-3.5" />
            <span>Type / Test Samples</span>
          </span>
          {inputDockOpen ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5" />
          )}
        </button>

        {inputDockOpen && (
          <div className="border-t border-[#efede7] px-3.5 py-2.5">
            <form onSubmit={handleSubmit} className="flex gap-1.5">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Type or paste an EN / 中文 sentence..."
                className="min-w-0 flex-1 rounded-md border border-[#dcd8ce] bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                aria-label="Analyze sentence"
                className="inline-flex shrink-0 items-center justify-center rounded-md bg-zinc-900 px-2.5 py-1.5 text-white transition hover:bg-zinc-800 disabled:opacity-35"
              >
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </form>

            <div className="mt-2 flex flex-wrap gap-1">
              {quickPills.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onSubmitText(item.text)}
                  className="rounded-full border border-[#e2dfd8] bg-white px-2.5 py-0.5 text-[11px] font-medium text-zinc-600 transition hover:border-zinc-400 hover:bg-zinc-100 hover:text-zinc-950"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
