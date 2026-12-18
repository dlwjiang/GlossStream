import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowRight } from "lucide-react";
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
import { PixelListener, PixelScanner, PixelSurprise } from "./PixelCreatures";

interface TranscriptPaneProps {
  utterances: Utterance[];
  threshold: number;
  knownKeys: Set<string>;
  phraseColorMap: Map<string, number>;
  activePhraseKey: string | null;
  newlyCaughtKeys: Set<string>;
  liveFx: boolean;
  metaPrompt: MetaPromptConfig;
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
  newlyCaughtKeys: Set<string>,
  liveFx: boolean,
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
    const isJustCaught = liveFx && newlyCaughtKeys.has(key);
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
        title={`#${seqNum} ${sp.phrase} · depth ${sp.depth.toFixed(2)} · conf ${sp.conf.toFixed(2)}`}
        style={{
          backgroundColor: isActive ? color.bgFocus : color.bg,
          borderBottom: `1.5px solid ${isActive ? color.ring : color.border}`,
          boxShadow: isActive ? `0 0 0 1.5px ${color.ring}` : undefined,
        }}
        className={`relative mx-[1px] inline-flex items-baseline gap-1 rounded-[4px] px-1.5 py-[1px] text-left font-medium text-zinc-950 transition hover:brightness-95 ${
          isJustCaught ? "phrase-catch-pop" : ""
        }`}
      >
        {isJustCaught && (
          <span className="pointer-events-none absolute -top-4 left-1/2 z-20">
            <PixelSurprise size={16} />
          </span>
        )}
        <span
          className="font-mono-tabular text-[10px] font-semibold leading-none select-none"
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
  newlyCaughtKeys,
  liveFx,
  metaPrompt,
  onSelectPhrase,
  onHoverPhrase,
  onSubmitText,
}: TranscriptPaneProps) {
  const [draft, setDraft] = useState("");
  const [isAutoScrollLocked, setIsAutoScrollLocked] = useState(true);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const activePreset = getMetaPromptPreset(metaPrompt.modeId);
  const latestUtt = utterances.length > 0 ? utterances[utterances.length - 1] : null;
  const hasLivePartial = utterances.some((u) => u.isPartial);
  const hasActiveScanning = utterances.some((u) => u.isScanning);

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
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#f0eee9] px-4 py-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Live Transcript
          </span>
          {latestUtt && (
            <span className="inline-flex items-center gap-1 font-mono-tabular text-[10px] text-zinc-400">
              <span className={`inline-block h-1.5 w-1.5 rounded-full ${DOMAIN_DOT[latestUtt.domain]}`} />
              <span className="uppercase">{latestUtt.domain}</span>
            </span>
          )}
          {hasActiveScanning && (
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 font-mono-tabular text-[10px] font-medium text-indigo-700">
              {liveFx ? (
                <PixelScanner size={14} />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 animate-pulse" />
              )}
              <span>scanning</span>
            </span>
          )}
          {hasLivePartial && !hasActiveScanning && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 font-mono-tabular text-[10px] font-medium text-amber-700">
              {liveFx ? (
                <PixelListener size={14} />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
              )}
              <span>listening</span>
            </span>
          )}
        </div>
        <span className="font-mono-tabular text-[10px] text-zinc-400">
          {latestUtt?.triggerLatencyMs !== undefined
            ? `${
                latestUtt.triggerProvider === "glosstrigger-v2"
                  ? "local"
                  : latestUtt.triggerProvider === "openai-decisions"
                    ? "decisions"
                    : latestUtt.triggerProvider === "openai-responses"
                      ? "responses"
                      : latestUtt.triggerProvider === "gemini-singlepass"
                        ? "gemini 1-pass"
                        : latestUtt.triggerProvider
              } · ${latestUtt.triggerLatencyMs} ms`
            : `${utterances.length} segs`}
        </span>
      </div>

      {/* Continuous Paragraph Transcript — fills 100% available height */}
      <div
        ref={scrollRef}
        data-transcript-stage="true"
        onScroll={handleScroll}
        className="editorial-scroll relative flex-1 min-h-0 overflow-y-auto px-4 py-4 pb-8 space-y-3.5"
      >
        {utterances.length === 0 ? (
          <div className="flex h-full min-h-[240px] flex-col items-center justify-center text-center px-4">
            {liveFx && (
              <div className="mb-2.5 flex items-center gap-3 opacity-85">
                <PixelListener size={24} />
                <PixelScanner size={26} />
              </div>
            )}
            <p className="text-sm font-medium text-zinc-700">
              Press <span className="font-semibold text-zinc-950">Start Mic</span> or test a sample below.
            </p>
            <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-zinc-400">
              Spoken EN/ZH code-switching flows here — watch the pixel scanner analyze clauses and toss key concepts into the bilingual board.
            </p>
          </div>
        ) : (
          paragraphs.map((group, pIdx) => (
            <p
              key={group[0].id ?? pIdx}
              className="text-[14px] leading-[1.9] text-zinc-700 break-words"
            >
              {group.map((utt, uIdx) => {
                const visibleSpans = filterSpansForThreshold(utt.spans, threshold, knownKeys);
                const sep = uIdx > 0 ? joinSeparator(group[uIdx - 1].text, utt.text) : "";
                const showScanning = Boolean(utt.isScanning);
                return (
                  <span key={utt.id}>
                    {sep}
                    <span
                      className={
                        showScanning && liveFx
                          ? "transcript-scanning-clause text-zinc-900"
                          : utt.isPartial
                            ? "text-zinc-500"
                            : undefined
                      }
                    >
                      {renderHighlightedText(
                        utt.id,
                        utt.text,
                        visibleSpans,
                        phraseColorMap,
                        activePhraseKey,
                        newlyCaughtKeys,
                        liveFx,
                        onSelectPhrase,
                        onHoverPhrase,
                      )}
                      {showScanning && liveFx && (
                        <span
                          className="ml-1 inline-flex items-center gap-1 rounded-full bg-indigo-100/90 px-1.5 py-0.5 align-middle font-mono-tabular text-[10px] font-medium text-indigo-800"
                          title="Stage 2 scanner analyzing this clause..."
                        >
                          <PixelScanner size={16} />
                          <span>analyzing</span>
                        </span>
                      )}
                      {utt.isPartial && (
                        liveFx ? (
                          <span className="ml-1 inline-flex items-center align-middle">
                            <PixelListener size={16} />
                          </span>
                        ) : (
                          <span className="ml-0.5 inline-block h-3.5 w-0.5 align-middle bg-zinc-400 animate-pulse" />
                        )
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
          className="absolute bottom-[92px] right-4 z-10 inline-flex items-center gap-1 rounded-full bg-zinc-900/90 px-3 py-1 text-[11px] font-medium text-white shadow-md backdrop-blur-xs transition hover:bg-zinc-900"
        >
          <ArrowDown className="h-3 w-3" />
          <span>Jump to live</span>
        </button>
      )}

      {/* Slim Docked Input + Mode-Aware Quick Tests */}
      <div className="shrink-0 border-t border-[#f0eee9] bg-[#fcfbf9] px-3 py-2.5">
        <form onSubmit={handleSubmit} className="flex gap-1.5">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Type or paste an EN / 中文 sentence..."
            className="min-w-0 flex-1 rounded-md border border-[#e2dfd8] bg-white px-2.5 py-1.5 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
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
              className="rounded-full border border-[#e7e5e0] bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-600 transition hover:border-zinc-400 hover:bg-zinc-100 hover:text-zinc-900"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
