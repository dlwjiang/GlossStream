import { useState, type FormEvent } from "react";
import { ArrowRight } from "lucide-react";
import { filterSpansForThreshold } from "../lib/glosstrigger";
import { normalizePhraseKey, type Domain, type ScoredSpan, type Utterance } from "../types";

interface TranscriptPaneProps {
  utterances: Utterance[];
  threshold: number;
  knownKeys: Set<string>;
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
    label: "AI Infra (KV cache / INT4)",
    text: "我们把 KV cache 做了一个 INT4 quantization，配合 speculative decoding 把 TTFT 压到了 100 毫秒以内。",
  },
  {
    label: "Polysemy (Café Yield Trap)",
    text: "这个 distributed lock 在高并发下导致了明显的 tail latency，不过楼下咖啡厅今天的 yield 倒是很稳定，排队很快。",
  },
  {
    label: "Finance (Yield curve / Basis risk)",
    text: "这笔利率互换存在明显的 basis risk 和久期错配，做市商在 yield curve 倒挂时迅速拉宽了 bid-ask spread。",
  },
  {
    label: "BioTech (CRISPR / Allosteric)",
    text: "我们用 CRISPR-Cas9 敲除了目标基因，这个小分子精准结合在蛋白的 allosteric site。",
  },
];

function renderHighlightedText(
  text: string,
  spans: ScoredSpan[],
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
    nodes.push(
      <button
        key={`s_${i}_${sp.start}`}
        type="button"
        onClick={() => onSelectPhrase(key)}
        title={`${sp.phrase} · depth ${sp.depth.toFixed(2)} · conf ${sp.conf.toFixed(2)}`}
        className={`inline rounded px-1 py-0.5 text-left transition ${
          isFocused
            ? "bg-amber-200/90 text-zinc-950 ring-1 ring-amber-500/70"
            : "bg-amber-100/80 text-zinc-900 border-b border-amber-400/70 hover:bg-amber-200/70"
        }`}
      >
        <span>{text.slice(sp.start, sp.end)}</span>
        <sup className="ml-0.5 font-mono-tabular text-[9px] text-amber-800/80">
          {sp.depth.toFixed(2)}
        </sup>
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
  focusedPhraseKey,
  onSelectPhrase,
  onSubmitText,
}: TranscriptPaneProps) {
  const [draft, setDraft] = useState("");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    onSubmitText(cleaned);
    setDraft("");
  };

  return (
    <section className="flex flex-col rounded-xl border border-[#e7e5e0] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      {/* Manual utterance input + quick test pills */}
      <div className="border-b border-[#f0eee9] p-3.5">
        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Or type / paste any EN/ZH code-switched talk sentence and press Enter..."
            className="flex-1 rounded-lg border border-[#e2dfd8] bg-[#fcfbf9] px-3 py-2 text-sm text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-500 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-40"
          >
            <span>Analyze</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </form>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {QUICK_TEST_SENTENCES.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => onSubmitText(item.text)}
              className="rounded-full border border-[#e7e5e0] bg-[#faf9f6] px-2.5 py-1 text-[11px] text-zinc-600 transition hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Pane Header */}
      <div className="flex items-center justify-between border-b border-[#f0eee9] px-4 py-2.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
          Live Transcript
        </span>
        <span className="font-mono-tabular text-[11px] text-zinc-400">
          {utterances.length} {utterances.length === 1 ? "utterance" : "utterances"}
        </span>
      </div>

      {/* Transcript Stream */}
      <div className="min-h-[360px] max-h-[60vh] overflow-y-auto divide-y divide-[#f2f0eb] px-4">
        {utterances.length === 0 ? (
          <div className="flex min-h-[320px] flex-col items-center justify-center text-center px-6 py-10">
            <p className="text-sm font-medium text-zinc-700">
              Press <span className="font-semibold text-zinc-900">Simulate Talk</span>, click a quick test above, or start your microphone.
            </p>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-zinc-500">
              Try <span className="font-medium text-zinc-700">Polysemy (Café Yield Trap)</span> to watch{" "}
              <code className="rounded bg-zinc-100 px-1 py-0.5 text-[11px]">GlossTrigger-v2</code> highlight{" "}
              <em>distributed lock</em> &amp; <em>tail latency</em> while suppressing the café <em>yield</em> trap at $0.
            </p>
          </div>
        ) : (
          utterances.map((utt) => {
            const visibleSpans = filterSpansForThreshold(utt.spans, threshold, knownKeys);
            return (
              <article key={utt.id} className="py-3.5">
                <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                  <div className="flex items-center gap-2 font-mono-tabular">
                    <span className={`inline-block h-1.5 w-1.5 rounded-full ${DOMAIN_DOT[utt.domain]}`} />
                    <span className="uppercase tracking-wider text-zinc-500">{utt.domain}</span>
                    {utt.isPartial && (
                      <span className="inline-flex items-center gap-1 text-amber-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                        <span>live</span>
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 font-mono-tabular">
                    {utt.triggerLatencyMs !== undefined && (
                      <span>
                        {utt.triggerProvider === "glosstrigger-v2" ? "local" : utt.triggerProvider} ·{" "}
                        {utt.triggerLatencyMs} ms
                      </span>
                    )}
                    <span>{visibleSpans.length} active</span>
                  </div>
                </div>

                <p className="text-[15px] leading-7 text-zinc-800">
                  {renderHighlightedText(utt.text, visibleSpans, focusedPhraseKey, onSelectPhrase)}
                  {utt.isPartial && (
                    <span className="ml-1 inline-block h-4 w-0.5 align-middle bg-zinc-400 animate-pulse" />
                  )}
                </p>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
