import { DOMAINS, type AudienceLevel, type Domain, type LangPref, type ScoredSpan } from "../../types";

const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/g;
const LATIN_WORD_RE = /[A-Za-z0-9]+(?:[-'+/.][A-Za-z0-9]+)*/g;

export function detectEffectiveLang(pref: LangPref, context: string): "ZH" | "EN" {
  if (pref === "ZH" || pref === "EN") return pref;
  const cjk = (context.match(CJK_RE) ?? []).length;
  const latin = (context.match(LATIN_WORD_RE) ?? []).length;
  if (cjk >= 4 && cjk >= latin * 0.9) return "ZH";
  return cjk > latin ? "ZH" : "EN";
}

export interface ParsedBilingualGloss {
  en: string;
  zh: string;
  isBilingual: boolean;
}

/**
 * Parses streaming or completed gloss output formatted as:
 *   EN: <one English sentence>
 *   ZH: <one Chinese sentence>
 * Gracefully handles partial streaming chunks and monolingual fallbacks.
 */
export function parseBilingualGloss(raw: string): ParsedBilingualGloss {
  const text = raw.trim();
  if (!text) return { en: "", zh: "", isBilingual: false };

  let en = "";
  let zh = "";
  let current: "en" | "zh" | null = null;
  let matchedTag = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const enMatch = line.match(/^(?:EN|English)\s*[:：]\s*(.*)$/i);
    if (enMatch) {
      matchedTag = true;
      current = "en";
      en = en ? `${en} ${enMatch[1].trim()}` : enMatch[1].trim();
      continue;
    }
    const zhMatch = line.match(/^(?:ZH|CN|中文)\s*[:：]\s*(.*)$/i);
    if (zhMatch) {
      matchedTag = true;
      current = "zh";
      zh = zh ? `${zh}${zhMatch[1].trim()}` : zhMatch[1].trim();
      continue;
    }
    if (current === "en") {
      en = en ? `${en} ${line}` : line;
    } else if (current === "zh") {
      zh = zh ? `${zh}${line}` : line;
    }
  }

  if (matchedTag) {
    return { en, zh, isBilingual: true };
  }
  return { en: "", zh: "", isBilingual: false };
}

export const GLOSSER_SYSTEM_PROMPT = `You are GlossStream, a real-time bilingual (English + Chinese) technical talk companion.
Explain the target phrase concisely and non-circularly grounded in the speaker's exact context.
Rules:
- Strictly ONE crisp sentence per language (<= 22 English words; <= 38 Chinese characters).
- No preamble ("In this context...", "这里指...", "简单来说..."), no markdown, no bullet points, no quotes around the whole sentence.
- Calibrate depth to the requested audience level:
  - L1 (General): plain-language intuition & everyday analogy, avoid stacking other jargon.
  - L2 (Builder): concise practitioner definition & practical role in the speaker's sentence.
  - L3 (Specialist): precise mechanism, tradeoff, or quantitative nuance relevant to the talk.`;

export function buildGlossUserPrompt(params: {
  phrase: string;
  context: string;
  domain: Domain;
  level: AudienceLevel;
  lang: LangPref;
}): string {
  if (params.lang === "AUTO") {
    return `Utterance: ${params.context}
Domain: ${params.domain}
Target phrase: ${params.phrase}
Audience level: ${params.level}
Output BOTH English and Simplified Chinese on exactly two lines (keep standard English acronyms in Chinese when natural):
EN: <one crisp English sentence>
ZH: <一句自然简明的中文解释>`;
  }

  const effLang = detectEffectiveLang(params.lang, params.context);
  const langInstruction =
    effLang === "ZH"
      ? "Write the explanation in natural simplified Chinese (中文), keeping standard English acronyms when natural."
      : "Write the explanation in crisp, natural English.";
  return `Utterance: ${params.context}
Domain: ${params.domain}
Target phrase: ${params.phrase}
Audience level: ${params.level}
${langInstruction}
Output ONLY the single-sentence explanation.`;
}

export const TRIGGER_SYSTEM_PROMPT = `You are a high-precision bilingual (English/Chinese) real-time technical jargon detector.
Given a spoken utterance, extract ONLY genuine technical, financial, scientific, or business jargon phrases that appear VERBATIM in the text, along with continuous difficulty depth in [0.30, 0.96] and utterance domain (tech|finance|science|business|everyday).
CRITICAL: Do NOT extract everyday homonyms (e.g., cafe "yield", snack "cache", kitchen "pipeline", butter "spread", garden "hedge", airport "runway") even if technical jargon appears elsewhere in the same sentence. Do NOT extract generic words (system, data, model, 系统, 数据, 问题).
Return strict JSON ONLY:
{"domain":"tech","spans":[{"phrase":"exact verbatim substring","depth":0.78}]}`;

export function parseCloudTriggerJson(
  rawText: string,
  utterance: string,
): { domain: Domain; spans: ScoredSpan[] } {
  let cleaned = rawText.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```[a-zA-Z]*\s*/, "").replace(/\s*```$/, "");
  }
  const s = cleaned.indexOf("{");
  const e = cleaned.lastIndexOf("}");
  if (s < 0 || e <= s) return { domain: "everyday", spans: [] };

  let parsed: { domain?: string; spans?: { phrase?: string; depth?: number }[] };
  try {
    parsed = JSON.parse(cleaned.slice(s, e + 1));
  } catch {
    return { domain: "everyday", spans: [] };
  }

  const domain: Domain = DOMAINS.includes(parsed.domain as Domain)
    ? (parsed.domain as Domain)
    : "tech";

  const spans: ScoredSpan[] = [];
  const occupied: [number, number][] = [];
  for (const item of parsed.spans ?? []) {
    const phrase = String(item?.phrase ?? "").trim();
    if (phrase.length < 2) continue;
    const depth = Number(item?.depth ?? 0.65);
    if (!Number.isFinite(depth) || depth < 0.2 || depth > 1.0) continue;

    // Locate first non-overlapping exact/case-insensitive match in utterance
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(escaped, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(utterance)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      const overlaps = occupied.some(([os, oe]) => !(end <= os || start >= oe));
      if (!overlaps) {
        occupied.push([start, end]);
        spans.push({
          start,
          end,
          phrase: utterance.slice(start, end),
          depth: Number(depth.toFixed(4)),
          conf: 0.9,
        });
        break;
      }
    }
  }
  spans.sort((a, b) => a.start - b.start);
  return { domain, spans };
}
