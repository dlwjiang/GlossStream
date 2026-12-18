import { useEffect, useRef, useState } from "react";
import { Columns2, Rows3 } from "lucide-react";
import { getGlossColor } from "../lib/glossColors";
import { parseBilingualGloss } from "../lib/providers/prompts";
import {
  CATCH_SENSITIVITY_PRESETS,
  getMetaPromptPreset,
  sensitivityFromThreshold,
  type GlossEntry,
  type LangPref,
  type MetaPromptConfig,
} from "../types";

interface GlossMarginPaneProps {
  glosses: GlossEntry[];
  threshold: number;
  knownTerms: string[];
  filteredSpanCount?: number;
  phraseColorMap: Map<string, number>;
  focusedPhraseKey: string | null;
  activePhraseKey: string | null;
  metaPrompt: MetaPromptConfig;
  displayLang: LangPref;
  onDisplayLangChange: (next: LangPref) => void;
  onShowAllTerms?: () => void;
  onSelectPhrase: (phraseKey: string) => void;
  onHoverPhrase: (phraseKey: string | null) => void;
}

const DISPLAY_LANG_OPTIONS: { id: LangPref; label: string }[] = [
  { id: "AUTO", label: "Both" },
  { id: "EN", label: "EN" },
  { id: "ZH", label: "中文" },
];

export function GlossMarginPane({
  glosses,
  threshold,
  knownTerms,
  filteredSpanCount,
  phraseColorMap,
  focusedPhraseKey,
  activePhraseKey,
  metaPrompt,
  displayLang,
  onDisplayLangChange,
  onShowAllTerms,
  onSelectPhrase,
  onHoverPhrase,
}: GlossMarginPaneProps) {
  // Default to single-column "stage" cards sized for an auditorium/room projector
  const [layoutMode, setLayoutMode] = useState<"stage" | "two-col">("stage");
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const activePreset = getMetaPromptPreset(metaPrompt.modeId);
  const activeFilterPreset =
    CATCH_SENSITIVITY_PRESETS.find((p) => p.id === sensitivityFromThreshold(threshold)) ??
    CATCH_SENSITIVITY_PRESETS[0];
  const hasCustomText = metaPrompt.customPrompt.trim().length > 0;
  const isCustomEmpty = metaPrompt.modeId === "custom" && !hasCustomText;
  const modeBadgeLabel =
    metaPrompt.modeId === "custom"
      ? hasCustomText
        ? "Custom"
        : "Technical · Custom empty"
      : hasCustomText
        ? `${activePreset.shortLabel} + Custom`
        : activePreset.shortLabel;

  const visibleGlosses = glosses.filter(
    (g) => g.depth >= threshold && !knownTerms.includes(g.key),
  );
  const hiddenByDepthCount =
    filteredSpanCount ??
    glosses.filter((g) => g.depth < threshold && !knownTerms.includes(g.key)).length;

  // Smoothly bring a clicked transcript phrase's gloss card into view
  useEffect(() => {
    if (!focusedPhraseKey) return;
    const node = cardRefs.current.get(focusedPhraseKey);
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [focusedPhraseKey]);

  const isStage = layoutMode === "stage";

  return (
    <aside className="flex h-full min-h-0 flex-col bg-[#f2f0ea]">
      {/* Projector Board Header with instant Both / EN / 中文 toggle */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#dedad0] bg-[#faf9f6] px-5 py-2.5">
        <div className="flex items-center gap-2.5">
          <span className="text-xs font-bold uppercase tracking-wider text-zinc-700">
            Live Glosses
          </span>
          <span
            className={`hidden rounded-full border px-2.5 py-0.5 text-[11px] font-medium sm:inline ${
              isCustomEmpty
                ? "border-amber-200 bg-amber-50/80 text-amber-800"
                : "border-[#ddd9ce] bg-white text-zinc-700"
            }`}
          >
            {modeBadgeLabel}
          </span>
          <span className="font-mono-tabular text-xs text-zinc-500">
            {visibleGlosses.length} shown
          </span>
          {hiddenByDepthCount > 0 &&
            (onShowAllTerms ? (
              <button
                type="button"
                onClick={onShowAllTerms}
                title={`Currently filtering with "${activeFilterPreset.label}" — click to show all caught terms`}
                className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-amber-900 transition hover:bg-amber-100"
              >
                {hiddenByDepthCount} filtered · Show all
              </button>
            ) : (
              <span className="font-mono-tabular text-xs text-zinc-500">
                · {hiddenByDepthCount} filtered
              </span>
            ))}
        </div>

        <div className="flex items-center gap-2.5">
          {/* Instant Both / EN / 中文 Audience Display Switcher */}
          <div
            role="group"
            aria-label="Gloss display language"
            title="Switch displayed card language instantly across all existing and incoming cards"
            className="inline-flex items-center rounded-lg border border-[#d6d2c7] bg-[#f2f0ea] p-0.5 text-xs"
          >
            {DISPLAY_LANG_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onDisplayLangChange(opt.id)}
                className={`rounded-md px-3 py-1 font-semibold transition ${
                  displayLang === opt.id
                    ? "bg-zinc-900 text-white shadow-xs"
                    : "text-zinc-600 hover:text-zinc-950"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Stage (1-col large projector cards) vs 2-Col (wide 4K wall) */}
          <div
            className="hidden xl:inline-flex items-center rounded-lg border border-[#d6d2c7] bg-white p-0.5"
            title="Switch between large 1-column stage cards (best for rooms) and 2-column grid (wide 4K walls)"
          >
            <button
              type="button"
              onClick={() => setLayoutMode("stage")}
              aria-label="Single-column stage layout"
              className={`rounded-md p-1.5 transition ${
                isStage
                  ? "bg-zinc-900 text-white"
                  : "text-zinc-400 hover:text-zinc-700"
              }`}
            >
              <Rows3 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode("two-col")}
              aria-label="2-column wall layout"
              className={`rounded-md p-1.5 transition ${
                !isStage
                  ? "bg-zinc-900 text-white"
                  : "text-zinc-400 hover:text-zinc-700"
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Full-Height Audience Stage Card Board */}
      <div
        data-gloss-landing="true"
        className="editorial-scroll flex-1 min-h-0 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5"
      >
        {visibleGlosses.length === 0 ? (
          hiddenByDepthCount > 0 ? (
            <div className="flex h-full min-h-[280px] flex-col items-center justify-center text-center px-6">
              <p className="text-xl font-semibold tracking-tight text-zinc-900">
                {hiddenByDepthCount} caught {hiddenByDepthCount === 1 ? "term is" : "terms are"}{" "}
                hidden by the <span className="font-bold">{activeFilterPreset.label}</span> filter.
              </p>
              <p className="mt-2 max-w-xl text-base leading-relaxed text-zinc-600">
                The transcript already detected {hiddenByDepthCount === 1 ? "this concept" : "these concepts"},
                but your top-bar filter is set to{" "}
                <span className="font-semibold text-zinc-900">{activeFilterPreset.label}</span>.
              </p>
              {onShowAllTerms && (
                <button
                  type="button"
                  onClick={onShowAllTerms}
                  className="mt-5 rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800"
                >
                  Show all {hiddenByDepthCount} caught {hiddenByDepthCount === 1 ? "term" : "terms"}
                </button>
              )}
            </div>
          ) : (
            <div className="flex h-full min-h-[280px] flex-col items-center justify-center text-center px-6">
              <p className="text-xl font-semibold tracking-tight text-zinc-800">
                Live explanations appear here in room-scale type.
              </p>
              <p className="mt-2 max-w-xl text-base leading-relaxed text-zinc-600">
                Each concept stays matched by number and color to the live transcript on the left.
                Use <span className="font-semibold text-zinc-900">Both / EN / 中文</span> above anytime
                to switch languages live for the room.
              </p>
            </div>
          )
        ) : (
          <div
            className={
              isStage
                ? "mx-auto flex max-w-5xl flex-col gap-4"
                : "grid grid-cols-1 gap-4 xl:grid-cols-2 content-start"
            }
          >
            {visibleGlosses.map((entry, idx) => {
              const colorIdx = phraseColorMap.get(entry.key) ?? idx;
              const seqNum = colorIdx + 1;
              const color = getGlossColor(colorIdx);
              const isActive = activePhraseKey === entry.key;
              const isLatest = idx === 0;
              const isStreaming = entry.status === "streaming";
              const parsed = parseBilingualGloss(entry.gloss);
              const hasBilingual = parsed.isBilingual;
              const streamingCaret = (
                <span className="ml-1 inline-block h-5 w-1.5 align-middle bg-zinc-400 animate-pulse" />
              );

              const showBoth = displayLang === "AUTO";
              const showEnOnly = displayLang === "EN";
              const showZhOnly = displayLang === "ZH";

              const singleLangText = showEnOnly
                ? parsed.en || (!hasBilingual ? entry.gloss : "")
                : parsed.zh || (!hasBilingual ? entry.gloss : "");

              return (
                <article
                  key={entry.id}
                  data-gloss-id={entry.id}
                  data-gloss-card={entry.key}
                  ref={(el) => {
                    if (el) cardRefs.current.set(entry.key, el);
                    else cardRefs.current.delete(entry.key);
                  }}
                  onClick={() => onSelectPhrase(entry.key)}
                  onMouseEnter={() => onHoverPhrase(entry.key)}
                  onMouseLeave={() => onHoverPhrase(null)}
                  style={
                    isActive
                      ? {
                          borderColor: color.ring,
                          boxShadow: `0 0 0 2px ${color.ring}`,
                        }
                      : undefined
                  }
                  className={`gloss-arrive group cursor-pointer rounded-2xl border bg-white transition ${
                    isStage ? "px-6 py-5 sm:px-7 sm:py-6" : "px-5 py-4"
                  } ${
                    isActive
                      ? "bg-[#fffefb]"
                      : isLatest
                        ? "border-zinc-900/20 shadow-[0_6px_22px_rgba(24,24,27,0.07)]"
                        : "border-[#d8d4ca] hover:border-zinc-400 shadow-[0_1px_4px_rgba(24,24,27,0.03)]"
                  }`}
                >
                  {/* Card Header: High-contrast sequence badge + term pill (zero single-user chrome) */}
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className={`inline-flex items-center justify-center rounded-full font-mono-tabular font-bold leading-none shrink-0 ${
                        isStage ? "h-8 min-w-8 px-2 text-sm" : "h-7 min-w-7 px-1.5 text-xs"
                      }`}
                      style={{
                        backgroundColor: color.bgFocus,
                        color: color.dot,
                      }}
                    >
                      {seqNum}
                    </span>

                    <h3
                      className={`rounded-md font-bold leading-tight tracking-tight text-zinc-950 ${
                        isStage
                          ? "px-2.5 py-0.5 text-[22px] xl:text-[26px]"
                          : "px-2 py-0.5 text-[18px] xl:text-[20px]"
                      }`}
                      style={{
                        backgroundColor: isActive ? color.bgFocus : color.bg,
                        borderBottom: `2px solid ${color.border}`,
                      }}
                    >
                      {entry.phrase}
                    </h3>

                    {entry.canonicalPhrase && (
                      <span
                        title={`ASR heard "${entry.phrase}" — interpreted as ${entry.canonicalPhrase}`}
                        className={`font-semibold text-zinc-700 ${
                          isStage ? "text-lg xl:text-xl" : "text-sm xl:text-base"
                        }`}
                      >
                        → {entry.canonicalPhrase}
                      </span>
                    )}

                    {isLatest && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-100 px-2.5 py-0.5 font-mono-tabular text-[11px] font-bold uppercase tracking-wider text-zinc-700">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            isStreaming ? "bg-amber-500 animate-pulse" : "bg-emerald-600"
                          }`}
                        />
                        {isStreaming ? "Live" : "New"}
                      </span>
                    )}
                  </div>

                  {/* Projector-Sized Explanation Body */}
                  <div className={isStage ? "mt-3.5" : "mt-2.5"}>
                    {entry.status === "error" ? (
                      <p className="text-base leading-relaxed font-medium text-rose-700">
                        {entry.errorMessage ?? "Gloss request failed."}
                      </p>
                    ) : !entry.gloss ? (
                      <p
                        className={`text-zinc-500 ${
                          isStage ? "text-lg xl:text-xl" : "text-base"
                        }`}
                      >
                        {showZhOnly
                          ? "正在生成中文解释..."
                          : showEnOnly
                            ? "Drafting explanation..."
                            : "Drafting bilingual explanation..."}
                      </p>
                    ) : showBoth && hasBilingual ? (
                      <div className={isStage ? "space-y-3" : "space-y-2"}>
                        {(parsed.en || isStreaming) && (
                          <div className="flex items-baseline gap-3">
                            <span className="w-8 shrink-0 font-mono-tabular text-xs font-bold uppercase tracking-wider text-zinc-500">
                              EN
                            </span>
                            <p
                              className={`flex-1 font-medium text-zinc-950 ${
                                isStage
                                  ? "text-[19px] xl:text-[22px] leading-[1.45]"
                                  : "text-[16px] xl:text-[18px] leading-[1.48]"
                              }`}
                            >
                              {parsed.en}
                              {isStreaming && !parsed.zh && streamingCaret}
                            </p>
                          </div>
                        )}
                        {parsed.zh ? (
                          <div className="flex items-baseline gap-3 border-t border-[#ece9e1] pt-3">
                            <span className="w-8 shrink-0 font-mono-tabular text-xs font-bold text-zinc-500">
                              中文
                            </span>
                            <p
                              className={`flex-1 text-zinc-800 ${
                                isStage
                                  ? "text-[19px] xl:text-[22px] leading-[1.52]"
                                  : "text-[16px] xl:text-[18px] leading-[1.52]"
                              }`}
                            >
                              {parsed.zh}
                              {isStreaming && streamingCaret}
                            </p>
                          </div>
                        ) : isStreaming ? (
                          <div className="flex items-baseline gap-3 border-t border-[#ece9e1] pt-3">
                            <span className="w-8 shrink-0 font-mono-tabular text-xs font-bold text-zinc-500">
                              中文
                            </span>
                            <p className="flex-1 text-base text-zinc-400">...</p>
                          </div>
                        ) : null}
                      </div>
                    ) : showEnOnly || showZhOnly ? (
                      <p
                        className={`font-medium text-zinc-950 ${
                          isStage
                            ? "text-[21px] xl:text-[25px] leading-[1.46]"
                            : "text-[17px] xl:text-[19px] leading-[1.48]"
                        }`}
                      >
                        {singleLangText ? (
                          <>
                            {singleLangText}
                            {isStreaming && streamingCaret}
                          </>
                        ) : isStreaming ? (
                          <span className="text-zinc-500">
                            {showZhOnly ? "正在生成中文解释..." : "Drafting explanation..."}
                          </span>
                        ) : (
                          // Fallback if a legacy monolingual card only had the other language
                          parsed.en || parsed.zh || entry.gloss
                        )}
                      </p>
                    ) : (
                      <p
                        className={`font-medium text-zinc-950 ${
                          isStage
                            ? "text-[20px] xl:text-[23px] leading-[1.48]"
                            : "text-[16px] xl:text-[18px] leading-[1.5]"
                        }`}
                      >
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
