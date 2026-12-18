import { useEffect, useRef, useState } from "react";
import { Check, Columns2, Rows3 } from "lucide-react";
import { getGlossColor } from "../lib/glossColors";
import { parseBilingualGloss } from "../lib/providers/prompts";
import { getMetaPromptPreset, type GlossEntry, type MetaPromptConfig } from "../types";
import { PixelScribe, PixelSpark } from "./PixelCreatures";

interface GlossMarginPaneProps {
  glosses: GlossEntry[];
  threshold: number;
  knownTerms: string[];
  phraseColorMap: Map<string, number>;
  focusedPhraseKey: string | null;
  activePhraseKey: string | null;
  freshGlossIds: Set<string>;
  justFinishedGlossIds: Set<string>;
  liveFx: boolean;
  metaPrompt: MetaPromptConfig;
  onMarkKnown: (phrase: string) => void;
  onSelectPhrase: (phraseKey: string) => void;
  onHoverPhrase: (phraseKey: string | null) => void;
}

export function GlossMarginPane({
  glosses,
  threshold,
  knownTerms,
  phraseColorMap,
  focusedPhraseKey,
  activePhraseKey,
  freshGlossIds,
  justFinishedGlossIds,
  liveFx,
  metaPrompt,
  onMarkKnown,
  onSelectPhrase,
  onHoverPhrase,
}: GlossMarginPaneProps) {
  const [layoutMode, setLayoutMode] = useState<"grid" | "stream">("grid");
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const activePreset = getMetaPromptPreset(metaPrompt.modeId);

  const visibleGlosses = glosses.filter(
    (g) => g.depth >= threshold && !knownTerms.includes(g.key),
  );
  const hiddenByDepthCount = glosses.filter(
    (g) => g.depth < threshold && !knownTerms.includes(g.key),
  ).length;
  const activeExplainingCount = visibleGlosses.filter(
    (g) => g.status === "streaming" || freshGlossIds.has(g.id),
  ).length;

  // Smoothly bring a clicked transcript phrase's gloss card into view
  useEffect(() => {
    if (!focusedPhraseKey) return;
    const node = cardRefs.current.get(focusedPhraseKey);
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [focusedPhraseKey]);

  return (
    <aside className="flex h-full min-h-0 flex-col bg-[#f7f6f2]">
      {/* Slim Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#e7e5e0] bg-[#faf9f6] px-4 py-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Bilingual Glosses
          </span>
          <span className="font-mono-tabular text-[10px] text-zinc-400">EN · 中文</span>
          <span className="hidden rounded-full border border-[#e5e2db] bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-600 sm:inline">
            {activePreset.shortLabel}
            {metaPrompt.customPrompt.trim() ? " + Custom" : ""}
          </span>
          {activeExplainingCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-mono-tabular text-[10px] font-medium text-emerald-700">
              {liveFx ? (
                <PixelScribe size={14} isWriting />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              )}
              <span>{activeExplainingCount} explaining</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono-tabular text-[11px] text-zinc-500">
            {visibleGlosses.length} shown
            {hiddenByDepthCount > 0 ? ` · ${hiddenByDepthCount} filtered` : ""}
          </span>

          {/* Grid vs Stream density toggle */}
          <div
            className="hidden xl:inline-flex items-center rounded-md border border-[#e2dfd8] bg-white p-0.5"
            title="Switch between 2-column ambient grid and 1-column reading stream"
          >
            <button
              type="button"
              onClick={() => setLayoutMode("grid")}
              aria-label="2-column grid layout"
              className={`rounded p-1 transition ${
                layoutMode === "grid"
                  ? "bg-zinc-900 text-white"
                  : "text-zinc-400 hover:text-zinc-700"
              }`}
            >
              <Columns2 className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode("stream")}
              aria-label="Single-column stream layout"
              className={`rounded p-1 transition ${
                layoutMode === "stream"
                  ? "bg-zinc-900 text-white"
                  : "text-zinc-400 hover:text-zinc-700"
              }`}
            >
              <Rows3 className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Full-Height Ambient Card Board */}
      <div
        data-gloss-landing="true"
        className="editorial-scroll flex-1 min-h-0 overflow-y-auto p-3 sm:p-4"
      >
        {visibleGlosses.length === 0 ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center px-6">
            {liveFx && (
              <div className="mb-2.5 opacity-85">
                <PixelScribe size={28} isWriting={false} />
              </div>
            )}
            <p className="text-sm font-medium text-zinc-700">
              Bilingual glosses (EN + 中文) appear here in real time.
            </p>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-500">
              Caught concepts fly straight from the transcript onto this board, where the pixel
              scribe writes live bilingual explanations. Tune what gets caught via{" "}
              <span className="font-medium text-zinc-700">{activePreset.shortLabel}</span> in the
              top bar.
            </p>
          </div>
        ) : (
          <div
            className={
              layoutMode === "grid"
                ? "grid grid-cols-1 gap-2.5 xl:grid-cols-2 2xl:grid-cols-3 content-start"
                : "mx-auto flex max-w-3xl flex-col gap-2.5"
            }
          >
            {visibleGlosses.map((entry, idx) => {
              const colorIdx = phraseColorMap.get(entry.key) ?? idx;
              const seqNum = colorIdx + 1;
              const color = getGlossColor(colorIdx);
              const isActive = activePhraseKey === entry.key;
              const isLatest = idx === 0;
              const isStreaming = entry.status === "streaming";
              const isFreshWriting = liveFx && (isStreaming || freshGlossIds.has(entry.id));
              const isJustFinished = liveFx && justFinishedGlossIds.has(entry.id);
              const parsed = parseBilingualGloss(entry.gloss);
              const showBilingual = parsed.isBilingual;
              const streamingCaret = (
                <span className="ml-0.5 inline-block h-3.5 w-1 align-middle bg-emerald-600 animate-pulse" />
              );

              return (
                <article
                  key={entry.id}
                  data-gloss-card={entry.key}
                  ref={(el) => {
                    if (el) cardRefs.current.set(entry.key, el);
                    else cardRefs.current.delete(entry.key);
                  }}
                  onClick={() => onSelectPhrase(entry.key)}
                  onMouseEnter={() => onHoverPhrase(entry.key)}
                  onMouseLeave={() => onHoverPhrase(null)}
                  title={`${entry.provider} · ${entry.model}${
                    entry.ttftMs !== undefined ? ` · TTFT ${entry.ttftMs} ms` : ""
                  }${entry.totalMs !== undefined ? ` · total ${entry.totalMs} ms` : ""}`}
                  style={
                    isActive
                      ? {
                          borderColor: color.ring,
                          boxShadow: `0 0 0 1.5px ${color.ring}`,
                        }
                      : isFreshWriting
                        ? {
                            borderColor: color.border,
                            boxShadow: `0 2px 12px rgba(0,0,0,0.04)`,
                          }
                        : undefined
                  }
                  className={`gloss-arrive group cursor-pointer rounded-xl border bg-white px-3.5 py-3 transition ${
                    isActive
                      ? "bg-[#fffefb]"
                      : "border-[#e7e5e0] hover:border-zinc-300 shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
                  }`}
                >
                  {/* Card Header: Dual-Coded Sequence Badge + Color-Matched Term + Live Scribe + Know Button */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span
                        className="inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 font-mono-tabular text-[10px] font-bold leading-none shrink-0"
                        style={{
                          backgroundColor: color.bgFocus,
                          color: color.dot,
                        }}
                      >
                        {seqNum}
                      </span>

                      <h3
                        className="rounded-[4px] px-1.5 py-0.5 text-[14px] font-semibold leading-snug tracking-tight text-zinc-950"
                        style={{
                          backgroundColor: isActive ? color.bgFocus : color.bg,
                          borderBottom: `1.5px solid ${color.border}`,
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

                      {isFreshWriting ? (
                        <span
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-1.5 py-0.5 font-mono-tabular text-[9px] font-semibold text-emerald-700"
                          title="Pixel scribe explaining this term live"
                        >
                          <PixelScribe size={16} isWriting />
                          <span>{isStreaming ? "writing" : "caught"}</span>
                        </span>
                      ) : isJustFinished ? (
                        <span className="inline-flex items-center">
                          <PixelSpark size={14} />
                        </span>
                      ) : isLatest ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-1.5 py-0.5 font-mono-tabular text-[9px] font-semibold uppercase tracking-wide text-zinc-600">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isStreaming ? "bg-amber-500 animate-pulse" : "bg-emerald-500"
                            }`}
                          />
                          {isStreaming ? "live" : "new"}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="font-mono-tabular text-[10px] text-zinc-400">
                        {entry.level}
                        {entry.ttftMs !== undefined ? ` · ${Math.round(entry.ttftMs)}ms` : ""}
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onMarkKnown(entry.phrase);
                        }}
                        title="I know this — suppress in future utterances"
                        className="inline-flex items-center gap-1 rounded-md border border-[#e7e5e0] bg-[#faf9f6] px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 transition hover:border-zinc-400 hover:bg-white hover:text-zinc-900"
                      >
                        <Check className="h-3 w-3" />
                        <span className="hidden sm:inline">Know</span>
                      </button>
                    </div>
                  </div>

                  {/* Bilingual Body: High-contrast EN + 中文 for <1.5s peripheral glance */}
                  <div className="mt-2.5">
                    {entry.status === "error" ? (
                      <p className="text-[13px] leading-relaxed text-rose-600">
                        {entry.errorMessage ?? "Gloss request failed."}
                      </p>
                    ) : !entry.gloss ? (
                      <div className="flex items-center gap-1.5 text-[13px] text-zinc-400">
                        {liveFx && <PixelScribe size={15} isWriting />}
                        <span>Drafting bilingual explanation...</span>
                      </div>
                    ) : showBilingual ? (
                      <div className="space-y-1.5">
                        {(parsed.en || isStreaming) && (
                          <div className="flex items-baseline gap-2">
                            <span className="w-6 shrink-0 font-mono-tabular text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                              EN
                            </span>
                            <p className="flex-1 text-[13.5px] leading-[1.52] text-zinc-900">
                              {parsed.en}
                              {isStreaming && !parsed.zh && streamingCaret}
                            </p>
                          </div>
                        )}
                        {parsed.zh ? (
                          <div className="flex items-baseline gap-2 border-t border-[#f2f0eb] pt-1.5">
                            <span className="w-6 shrink-0 font-mono-tabular text-[10px] font-semibold text-zinc-400">
                              中文
                            </span>
                            <p className="flex-1 text-[13.5px] leading-[1.55] text-zinc-700">
                              {parsed.zh}
                              {isStreaming && streamingCaret}
                            </p>
                          </div>
                        ) : isStreaming ? (
                          <div className="flex items-baseline gap-2 border-t border-[#f2f0eb] pt-1.5">
                            <span className="w-6 shrink-0 font-mono-tabular text-[10px] font-semibold text-zinc-400">
                              中文
                            </span>
                            <p className="flex-1 text-[12px] text-zinc-400">...</p>
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-[13.5px] leading-[1.55] text-zinc-800">
                        {entry.gloss}
                        {isStreaming && streamingCaret}
                      </p>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
