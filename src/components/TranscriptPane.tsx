import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowRight } from "lucide-react";
import { getGlossColor } from "../lib/glossColors";
import { filterSpansForThreshold } from "../lib/glosstrigger";
import { normalizePhraseKey, type Domain, type ScoredSpan, type Utterance } from "../types";

interface TranscriptPaneProps {
  utterances: Utterance[];
  threshold: number;
  knownKeys: Set<string>;
  phraseColorMap: Map<string, number>;
  focusedPhraseKey: string | null;
  onSelectPhrase: (phraseKey: string) => void;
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
    label: "Polysemy Trap",
    text: "这个 distributed lock 在高并发下导致了明显的 tail latency，不过楼下咖啡厅今天的 yield 倒是很稳定，排队很快。",
  },
  {
    label: "Finance",
    text: "这笔利率互换存在明显的 basis risk 和久期错配，做市商在 yield curve 倒挂时迅速拉宽了 bid-ask spread。",
  },
  {
    label: "BioTech",
    text: "我们用 CRISPR-Cas9 敲除了目标基因，这个小分子精准结合在蛋白的 allosteric site。",
  },
];

function joinSeparator(prevText: string, nextText: string): string {
  const trimmedPrev = prevText.trimEnd();
  const trimmedNext = nextText.trimStart();
  if (!trimmedPrev || !trimmedNext) return "";
  const lastChar = trimmedPrev[trimmedPrev.length - 1];
  const firstChar = trimmedNext[0];
  // Avoid redundant space between two CJK characters/punctuation
  const isCjk = (ch: string) => /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/.test(ch);
  if (isCjk(lastChar) && isCjk(firstChar)) return "";
  return " ";
}

function renderHighlightedText(
  text: string,
  spans: ScoredSpan[],
  phraseColorMap: Map<string, number>,
  focusedPhraseKey: string | null,
  onSelectPhrase: (key: string) => void,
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
    const isFocused = focusedPhraseKey === key;
    const color = getGlossColor(phraseColorMap.get(key) ?? i);
    nodes.push(
      <button
        key={`s_${i}_${sp.start}`}
        type="button"
        onClick={() => onSelectPhrase(key)}
        title={`${sp.phrase} · depth ${sp.depth.toFixed(2)} · conf ${sp.conf.toFixed(2)}`}
        style={{
          backgroundColor: isFocused ? color.bgFocus : color.bg,
          borderBottom: isFocused ? `1px solid ${color.ring}` : `1px solid ${color.border}`,
          boxShadow: isFocused ? `0 0 0 1px ${color.ring}` : undefined,
        }}
        className="inline rounded-[3px] px-1 py-0 text-left font-medium text-zinc-900 transition hover:brightness-95"
      >
        {text.slice(sp.start, sp.end)}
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
  focusedPhraseKey,
  onSelectPhrase,
  onSubmitText,
}: TranscriptPaneProps) {
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const latestUtt = utterances.length > 0 ? utterances[utterances.length - 1] : null;
  const hasLivePartial = utterances.some((u) => u.isPartial);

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

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [utterances]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    onSubmitText(cleaned);
    setDraft("");
  };

  return (
    <section className="flex flex-col rounded-xl border border-[#e7e5e0] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      {/* Pane Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#f0eee9] px-3.5 py-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Transcript
          </span>
          {latestUtt && (
            <span className="inline-flex items-center gap-1 font-mono-tabular text-[10px] text-zinc-400">
              <span className={`inline-block h-1.5 w-1.5 rounded-full ${DOMAIN_DOT[latestUtt.domain]}`} />
              <span className="uppercase">{latestUtt.domain}</span>
            </span>
          )}
          {hasLivePartial && (
            <span className="inline-flex items-center gap-1 font-mono-tabular text-[10px] text-amber-700">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
              <span>live</span>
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
                      ? "responses 1-pass"
                      : latestUtt.triggerProvider === "gemini-singlepass"
                        ? "gemini 1-pass"
                        : latestUtt.triggerProvider
              } · ${latestUtt.triggerLatencyMs} ms`
            : `${utterances.length} segs`}
        </span>
      </div>

      {/* Continuous Paragraph Transcript */}
      <div
        ref={scrollRef}
        className="min-h-[300px] max-h-[52vh] overflow-y-auto px-3.5 py-3 space-y-2.5"
      >
        {utterances.length === 0 ? (
          <div className="flex min-h-[260px] flex-col items-center justify-center text-center px-3 py-6">
            <p className="text-xs font-medium text-zinc-700">
              Start your mic, simulate a talk, or try a test below.
            </p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
              Live speech flows here as a compact paragraph with detected key phrases highlighted.
            </p>
          </div>
        ) : (
          paragraphs.map((group, pIdx) => (
            <p
              key={group[0].id ?? pIdx}
              className="text-[12.5px] leading-[1.7] text-zinc-600 break-words"
            >
              {group.map((utt, uIdx) => {
                const visibleSpans = filterSpansForThreshold(utt.spans, threshold, knownKeys);
                const sep = uIdx > 0 ? joinSeparator(group[uIdx - 1].text, utt.text) : "";
                return (
                  <span
                    key={utt.id}
                    className={utt.isPartial ? "text-zinc-500" : undefined}
                  >
                    {sep}
                    {renderHighlightedText(
                      utt.text,
                      visibleSpans,
                      phraseColorMap,
                      focusedPhraseKey,
                      onSelectPhrase,
                    )}
                    {utt.isPartial && (
                      <span className="ml-0.5 inline-block h-3 w-0.5 align-middle bg-zinc-400 animate-pulse" />
                    )}
                  </span>
                );
              })}
            </p>
          ))
        )}
      </div>

      {/* Compact Manual Input + Quick Tests */}
      <div className="border-t border-[#f0eee9] bg-[#fcfbf9] p-2.5 rounded-b-xl">
        <form onSubmit={handleSubmit} className="flex gap-1.5">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Type / paste EN/ZH sentence..."
            className="min-w-0 flex-1 rounded-md border border-[#e2dfd8] bg-white px-2.5 py-1.5 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            aria-label="Analyze sentence"
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-white transition hover:bg-zinc-800 disabled:opacity-40"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </form>

        <div className="mt-2 flex flex-wrap gap-1">
          {QUICK_TEST_SENTENCES.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => onSubmitText(item.text)}
              className="rounded-full border border-[#e7e5e0] bg-white px-2 py-0.5 text-[10px] text-zinc-600 transition hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
