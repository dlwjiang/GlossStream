import { useState } from "react";
import { Check, ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import type { Domain, GlossEntry } from "../types";

interface GlossMarginPaneProps {
  glosses: GlossEntry[];
  threshold: number;
  knownTerms: string[];
  focusedPhraseKey: string | null;
  onMarkKnown: (phrase: string) => void;
  onRestoreKnown: (termKey: string) => void;
  onSelectPhrase: (phraseKey: string) => void;
}

const DOMAIN_DOT: Record<Domain, string> = {
  tech: "bg-sky-600",
  finance: "bg-emerald-600",
  science: "bg-violet-600",
  business: "bg-amber-600",
  everyday: "bg-zinc-400",
};

export function GlossMarginPane({
  glosses,
  threshold,
  knownTerms,
  focusedPhraseKey,
  onMarkKnown,
  onRestoreKnown,
  onSelectPhrase,
}: GlossMarginPaneProps) {
  const [knownOpen, setKnownOpen] = useState(false);

  const visibleGlosses = glosses.filter(
    (g) => g.depth >= threshold && !knownTerms.includes(g.key),
  );
  const hiddenByDepthCount = glosses.filter(
    (g) => g.depth < threshold && !knownTerms.includes(g.key),
  ).length;

  return (
    <aside className="flex flex-col rounded-xl border border-[#e7e5e0] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#f0eee9] px-4 py-2.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
          Margin Glosses
        </span>
        <span className="font-mono-tabular text-[11px] text-zinc-400">
          {visibleGlosses.length} shown
          {hiddenByDepthCount > 0 ? ` · ${hiddenByDepthCount} filtered` : ""}
        </span>
      </div>

      {/* Cards list */}
      <div className="min-h-[360px] max-h-[60vh] overflow-y-auto p-3.5 space-y-2.5">
        {visibleGlosses.length === 0 ? (
          <div className="flex min-h-[300px] flex-col items-center justify-center text-center px-5 py-10">
            <p className="text-sm font-medium text-zinc-700">
              One-sentence contextual glosses appear here in real time.
            </p>
            <p className="mt-2 max-w-xs text-xs leading-relaxed text-zinc-500">
              Slide <span className="font-medium text-zinc-700">Audience Depth</span> anytime for
              &lt;1 ms re-filtering, or click <span className="font-medium text-zinc-700">I know this</span>{" "}
              to suppress terms you never want explained again.
            </p>
          </div>
        ) : (
          visibleGlosses.map((entry) => {
            const isFocused = focusedPhraseKey === entry.key;
            return (
              <div
                key={entry.id}
                onClick={() => onSelectPhrase(entry.key)}
                className={`cursor-pointer rounded-lg border p-3 transition ${
                  isFocused
                    ? "border-zinc-400 bg-[#faf8f3]"
                    : "border-[#ece9e2] bg-[#fcfbf9] hover:border-zinc-300 hover:bg-white"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`inline-block h-1.5 w-1.5 rounded-full ${DOMAIN_DOT[entry.domain]}`} />
                    <h3 className="text-sm font-semibold tracking-tight text-zinc-900">
                      {entry.phrase}
                    </h3>
                    <span className="font-mono-tabular text-[10px] text-zinc-400">
                      d={entry.depth.toFixed(2)} · {entry.level}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onMarkKnown(entry.phrase);
                    }}
                    title="Suppress this term in future utterances"
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#e5e2db] bg-white px-2 py-0.5 text-[11px] text-zinc-500 transition hover:border-zinc-400 hover:text-zinc-900"
                  >
                    <Check className="h-3 w-3" />
                    <span>I know this</span>
                  </button>
                </div>

                <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-700">
                  {entry.status === "error" ? (
                    <span className="text-rose-600">{entry.errorMessage ?? "Gloss request failed."}</span>
                  ) : entry.gloss ? (
                    <>
                      {entry.gloss}
                      {entry.status === "streaming" && (
                        <span className="ml-0.5 inline-block h-3.5 w-1 align-middle bg-zinc-500 animate-pulse" />
                      )}
                    </>
                  ) : (
                    <span className="text-zinc-400">Streaming explanation...</span>
                  )}
                </p>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#f0eee9] pt-1.5 font-mono-tabular text-[10px] text-zinc-400">
                  <span>
                    {entry.provider} · {entry.model}
                  </span>
                  <span>
                    {entry.ttftMs !== undefined ? `TTFT ${entry.ttftMs} ms` : "waiting"}
                    {entry.totalMs !== undefined ? ` · ${entry.totalMs} ms` : ""}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Collapsible Known Terms Drawer */}
      {knownTerms.length > 0 && (
        <div className="border-t border-[#f0eee9] px-4 py-2.5">
          <button
            type="button"
            onClick={() => setKnownOpen((v) => !v)}
            className="flex w-full items-center justify-between text-xs text-zinc-600 hover:text-zinc-900"
          >
            <span className="inline-flex items-center gap-1.5 font-medium">
              {knownOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              <span>Known terms suppressed ({knownTerms.length})</span>
            </span>
            <span className="font-mono-tabular text-[10px] text-emerald-700">$0 skipped</span>
          </button>

          {knownOpen && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {knownTerms.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => onRestoreKnown(term)}
                  title="Click to restore explanations for this term"
                  className="inline-flex items-center gap-1 rounded-full border border-[#e2dfd8] bg-[#faf9f6] px-2.5 py-0.5 text-[11px] text-zinc-600 transition hover:border-zinc-400 hover:bg-white hover:text-zinc-900"
                >
                  <span>{term}</span>
                  <RotateCcw className="h-2.5 w-2.5 text-zinc-400" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
