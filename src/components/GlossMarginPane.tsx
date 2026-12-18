import { useState } from "react";
import { Check, ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import { getGlossColor } from "../lib/glossColors";
import { parseBilingualGloss } from "../lib/providers/prompts";
import type { GlossEntry } from "../types";

interface GlossMarginPaneProps {
  glosses: GlossEntry[];
  threshold: number;
  knownTerms: string[];
  phraseColorMap: Map<string, number>;
  focusedPhraseKey: string | null;
  onMarkKnown: (phrase: string) => void;
  onRestoreKnown: (termKey: string) => void;
  onSelectPhrase: (phraseKey: string) => void;
}

export function GlossMarginPane({
  glosses,
  threshold,
  knownTerms,
  phraseColorMap,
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
      <div className="flex items-center justify-between border-b border-[#f0eee9] px-4 py-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Bilingual Glosses
          </span>
          <span className="font-mono-tabular text-[10px] text-zinc-400">EN · 中文</span>
        </div>
        <span className="font-mono-tabular text-[11px] text-zinc-400">
          {visibleGlosses.length} shown
          {hiddenByDepthCount > 0 ? ` · ${hiddenByDepthCount} filtered` : ""}
        </span>
      </div>

      {/* Cards list */}
      <div className="min-h-[360px] max-h-[64vh] overflow-y-auto p-3.5 space-y-2.5">
        {visibleGlosses.length === 0 ? (
          <div className="flex min-h-[300px] flex-col items-center justify-center text-center px-5 py-10">
            <p className="text-sm font-medium text-zinc-700">
              Bilingual contextual glosses (EN + 中文) stream here in real time.
            </p>
            <p className="mt-2 max-w-sm text-xs leading-relaxed text-zinc-500">
              Slide <span className="font-medium text-zinc-700">Audience Depth</span> anytime for
              &lt;1 ms re-filtering, or click <span className="font-medium text-zinc-700">I know this</span>{" "}
              to suppress terms you already know.
            </p>
          </div>
        ) : (
          visibleGlosses.map((entry, idx) => {
            const isFocused = focusedPhraseKey === entry.key;
            const color = getGlossColor(phraseColorMap.get(entry.key) ?? idx);
            const parsed = parseBilingualGloss(entry.gloss);
            const showBilingual = parsed.isBilingual;
            const streamingCaret = (
              <span className="ml-0.5 inline-block h-3.5 w-1 align-middle bg-zinc-500 animate-pulse" />
            );

            return (
              <div
                key={entry.id}
                onClick={() => onSelectPhrase(entry.key)}
                style={isFocused ? { borderColor: color.ring } : undefined}
                className={`cursor-pointer rounded-lg border p-3.5 transition ${
                  isFocused
                    ? "bg-[#faf8f3]"
                    : "border-[#ece9e2] bg-[#fcfbf9] hover:border-zinc-300 hover:bg-white"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="inline-block h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: color.dot }}
                    />
                    <h3
                      className="rounded-[4px] px-1.5 py-0.5 text-sm font-semibold tracking-tight text-zinc-900"
                      style={{
                        backgroundColor: isFocused ? color.bgFocus : color.bg,
                        borderBottom: `1px solid ${color.border}`,
                      }}
                    >
                      {entry.phrase}
                    </h3>
                    {entry.canonicalPhrase && (
                      <span
                        title={`ASR heard "${entry.phrase}" — interpreted as ${entry.canonicalPhrase}`}
                        className="text-xs font-semibold text-zinc-700"
                      >
                        → {entry.canonicalPhrase}
                      </span>
                    )}
                    <span className="font-mono-tabular text-[10px] text-zinc-400">
                      {entry.domain} · d={entry.depth.toFixed(2)} · {entry.level}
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

                {/* Gloss Body: Bilingual (EN + 中文) or single-language */}
                <div className="mt-2">
                  {entry.status === "error" ? (
                    <p className="text-[13px] leading-relaxed text-rose-600">
                      {entry.errorMessage ?? "Gloss request failed."}
                    </p>
                  ) : !entry.gloss ? (
                    <p className="text-[13px] text-zinc-400">Streaming bilingual explanation...</p>
                  ) : showBilingual ? (
                    <div className="space-y-1.5">
                      {(parsed.en || entry.status === "streaming") && (
                        <div className="flex items-baseline gap-2">
                          <span className="w-6 shrink-0 font-mono-tabular text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                            EN
                          </span>
                          <p className="flex-1 text-[13px] leading-relaxed text-zinc-800">
                            {parsed.en}
                            {entry.status === "streaming" && !parsed.zh && streamingCaret}
                          </p>
                        </div>
                      )}
                      {parsed.zh ? (
                        <div className="flex items-baseline gap-2 border-t border-[#f2f0eb] pt-1.5">
                          <span className="w-6 shrink-0 font-mono-tabular text-[10px] font-medium text-zinc-400">
                            中文
                          </span>
                          <p className="flex-1 text-[13px] leading-relaxed text-zinc-700">
                            {parsed.zh}
                            {entry.status === "streaming" && streamingCaret}
                          </p>
                        </div>
                      ) : entry.status === "streaming" ? (
                        <div className="flex items-baseline gap-2 border-t border-[#f2f0eb] pt-1.5">
                          <span className="w-6 shrink-0 font-mono-tabular text-[10px] font-medium text-zinc-400">
                            中文
                          </span>
                          <p className="flex-1 text-[12px] text-zinc-400">...</p>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-[13px] leading-relaxed text-zinc-700">
                      {entry.gloss}
                      {entry.status === "streaming" && streamingCaret}
                    </p>
                  )}
                </div>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#f0eee9] pt-1.5 font-mono-tabular text-[10px] text-zinc-400">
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
