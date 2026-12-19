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
    <aside className="flex h-full min-h-0 flex-col bg-[#f5f4f0]">
      {/* Board Header with instant Both / EN / 中文 toggle */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#e6e3db] bg-[#faf9f6] px-5 py-2">
        <div className="flex items-center gap-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-zinc-500">
            Live Glosses
          </span>
          <span
            className={`hidden rounded-full border px-2 py-0.5 text-[11px] font-medium sm:inline ${
              isCustomEmpty
                ? "border-amber-200/90 bg-amber-50/80 text-amber-800"
                : "border-[#e4e1d8] bg-white text-zinc-600"
            }`}
          >
            {modeBadgeLabel}
          </span>
          <span className="font-mono-tabular text-[11px] text-zinc-400">
            {visibleGlosses.length} shown
          </span>
          {hiddenByDepthCount > 0 &&
            (onShowAllTerms ? (
              <button
                type="button"
                onClick={onShowAllTerms}
                title={`Currently filtering with "${activeFilterPreset.label}" — click to show all caught terms`}
                className="rounded-full border border-amber-300/90 bg-amber-50 px-2.5 py-0.5 font-mono-tabular text-[11px] font-medium text-amber-900 transition hover:bg-amber-100"
              >
                {hiddenByDepthCount} filtered · Show all
              </button>
            ) : (
              <span className="font-mono-tabular text-[11px] text-zinc-400">
                · {hiddenByDepthCount} filtered
              </span>
            ))}
        </div>

        <div className="flex items-center gap-2">
          {/* Instant Both / EN / 中文 Display Switcher */}
          <div
            role="group"
            aria-label="Gloss display language"
            title="Switch displayed card language instantly across all existing and incoming cards"
            className="inline-flex items-center rounded-lg border border-[#e0ddd4] bg-[#f1efe9] p-0.5 text-[11px]"
          >
            {DISPLAY_LANG_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onDisplayLangChange(opt.id)}
                className={`rounded-md px-2.5 py-0.5 font-medium transition ${
                  displayLang === opt.id
                    ? "bg-zinc-900 text-white shadow-xs"
                    : "text-zinc-600 hover:text-zinc-950"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Stage (1-col focused cards) vs 2-Col (wide display grid) */}
          <div
            className="hidden xl:inline-flex items-center rounded-lg border border-[#e0ddd4] bg-white p-0.5"
            title="Switch between 1-column reading stack and 2-column grid"
          >
            <button
              type="button"
              onClick={() => setLayoutMode("stage")}
              aria-label="Single-column layout"
              className={`rounded-md p-1 transition ${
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
              aria-label="2-column grid layout"
              className={`rounded-md p-1 transition ${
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

      {/* Full-Height Gloss Card Board */}
      <div
        data-gloss-landing="true"
        className="editorial-scroll flex-1 min-h-0 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5"
      >
        {visibleGlosses.length === 0 ? (
          hiddenByDepthCount > 0 ? (
            <div className="flex h-full min-h-[260px] flex-col items-center justify-center px-6 text-center">
              <p className="text-base font-semibold tracking-tight text-zinc-900">
                {hiddenByDepthCount} caught {hiddenByDepthCount === 1 ? "term is" : "terms are"}{" "}
                hidden by the <span className="font-semibold">{activeFilterPreset.label}</span> filter.
              </p>
              <p className="mt-1.5 max-w-md text-sm leading-relaxed text-zinc-500">
                The transcript already detected {hiddenByDepthCount === 1 ? "this concept" : "these concepts"},
                but your top-bar filter is set to{" "}
                <span className="font-medium text-zinc-800">{activeFilterPreset.label}</span>.
              </p>
              {onShowAllTerms && (
                <button
                  type="button"
                  onClick={onShowAllTerms}
                  className="mt-4 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-zinc-800"
                >
                  Show all {hiddenByDepthCount} caught {hiddenByDepthCount === 1 ? "term" : "terms"}
                </button>
              )}
            </div>
          ) : (
            <div className="flex h-full min-h-[260px] flex-col items-center justify-center px-6 text-center">
              <p className="text-base font-medium tracking-tight text-zinc-800">
                Live concept annotations appear here.
              </p>
              <p className="mt-1.5 max-w-md text-sm leading-relaxed text-zinc-500">
                Each term stays keyed by index and tint to the live transcript on the left.
                Switch <span className="font-medium text-zinc-800">Both / EN / 中文</span> above
                anytime without re-querying.
              </p>
            </div>
          )
        ) : (
          <div
            className={
              isStage
                ? "mx-auto flex max-w-4xl flex-col gap-3"
                : "grid grid-cols-1 gap-3 xl:grid-cols-2 content-start"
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
                <span className="ml-1 inline-block h-3.5 w-[2px] align-middle bg-zinc-400 animate-pulse" />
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
                          boxShadow: `0 0 0 1px ${color.ring}`,
                        }
                      : undefined
                  }
                  className={`gloss-arrive group cursor-pointer rounded-xl border bg-white transition-colors ${
                    isStage ? "px-5 py-4 sm:px-6 sm:py-[18px]" : "px-4 py-3.5"
                  } ${
                    isActive
                      ? "bg-[#fffefb]"
                      : isLatest
                        ? "border-zinc-300/90 shadow-[0_2px_12px_rgba(24,24,27,0.05)]"
                        : "border-[#e5e2da] hover:border-zinc-300"
                  }`}
                >
                  {/* Card Header: Crisp mineral index tag + understated editorial heading */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[5px] px-1.5 font-mono-tabular text-[11px] font-semibold leading-none"
                      style={{
                        backgroundColor: isActive ? color.bgFocus : color.bg,
                        color: color.dot,
                        border: `1px solid ${color.border}`,
                      }}
                    >
                      {seqNum}
                    </span>

                    <h3
                      className={`font-semibold leading-snug tracking-[-0.015em] text-zinc-950 ${
                        isStage
                          ? "text-[17px] xl:text-[18.5px]"
                          : "text-[15.5px] xl:text-[16.5px]"
                      }`}
                      style={{
                        borderBottom: `1.5px solid ${color.border}`,
                      }}
                    >
                      {entry.phrase}
                    </h3>

                    {entry.canonicalPhrase && (
                      <span
                        title={`ASR heard "${entry.phrase}" — interpreted as ${entry.canonicalPhrase}`}
                        className={`font-normal text-zinc-500 ${
                          isStage ? "text-sm" : "text-[13px]"
                        }`}
                      >
                        → {entry.canonicalPhrase}
                      </span>
                    )}

                    {isLatest && (
                      <span className="ml-auto inline-flex items-center gap-1.5 font-mono-tabular text-[10px] font-medium uppercase tracking-[0.08em] text-zinc-400">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isStreaming ? "bg-amber-500 animate-pulse" : "bg-emerald-600"
                          }`}
                        />
                        {isStreaming ? "Live" : "New"}
                      </span>
                    )}
                  </div>

                  {/* Explanation Body: High contrast, calm editorial proportions */}
                  <div className={isStage ? "mt-2.5" : "mt-2"}>
                    {entry.status === "error" ? (
                      <p className="text-sm leading-relaxed text-rose-700">
                        {entry.errorMessage ?? "Gloss request failed."}
                      </p>
                    ) : !entry.gloss ? (
                      <p className="text-sm text-zinc-400">
                        {showZhOnly
                          ? "正在生成中文解释..."
                          : showEnOnly
                            ? "Drafting explanation..."
                            : "Drafting bilingual explanation..."}
                      </p>
                    ) : showBoth && hasBilingual ? (
                      <div className={isStage ? "space-y-2.5" : "space-y-2"}>
                        {(parsed.en || isStreaming) && (
                          <div className="flex items-baseline gap-2.5">
                            <span className="w-7 shrink-0 font-mono-tabular text-[10px] font-medium uppercase tracking-[0.08em] text-zinc-400">
                              EN
                            </span>
                            <p
                              className={`flex-1 font-normal text-zinc-900 ${
                                isStage
                                  ? "text-[15px] xl:text-[16px] leading-[1.58]"
                                  : "text-[14px] xl:text-[14.5px] leading-[1.55]"
                              }`}
                            >
                              {parsed.en}
                              {isStreaming && !parsed.zh && streamingCaret}
                            </p>
                          </div>
                        )}
                        {parsed.zh ? (
                          <div className="flex items-baseline gap-2.5 border-t border-[#f0eee8] pt-2.5">
                            <span className="w-7 shrink-0 font-mono-tabular text-[10px] font-medium text-zinc-400">
                              中文
                            </span>
                            <p
                              className={`flex-1 text-zinc-700 ${
                                isStage
                                  ? "text-[15px] xl:text-[16px] leading-[1.65]"
                                  : "text-[14px] xl:text-[14.5px] leading-[1.62]"
                              }`}
                            >
                              {parsed.zh}
                              {isStreaming && streamingCaret}
                            </p>
                          </div>
                        ) : isStreaming ? (
                          <div className="flex items-baseline gap-2.5 border-t border-[#f0eee8] pt-2.5">
                            <span className="w-7 shrink-0 font-mono-tabular text-[10px] font-medium text-zinc-400">
                              中文
                            </span>
                            <p className="flex-1 text-sm text-zinc-400">...</p>
                          </div>
                        ) : null}
                      </div>
                    ) : showEnOnly || showZhOnly ? (
                      <p
                        className={`font-normal text-zinc-900 ${
                          isStage
                            ? "text-[16px] xl:text-[17.5px] leading-[1.6]"
                            : "text-[14.5px] xl:text-[15.5px] leading-[1.58]"
                        }`}
                      >
                        {singleLangText ? (
                          <>
                            {singleLangText}
                            {isStreaming && streamingCaret}
                          </>
                        ) : isStreaming ? (
                          <span className="text-zinc-400">
                            {showZhOnly ? "正在生成中文解释..." : "Drafting explanation..."}
                          </span>
                        ) : (
                          // Fallback if a legacy monolingual card only had the other language
                          parsed.en || parsed.zh || entry.gloss
                        )}
                      </p>
                    ) : (
                      <p
                        className={`font-normal text-zinc-900 ${
                          isStage
                            ? "text-[15.5px] xl:text-[16.5px] leading-[1.6]"
                            : "text-[14px] xl:text-[15px] leading-[1.58]"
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
