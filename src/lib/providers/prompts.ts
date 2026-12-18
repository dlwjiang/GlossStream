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

// =============================================================================
// SINGLE-PASS STREAMING EXTRACT + BILINGUAL GLOSS (NDJSON over Responses / Gemini)
// =============================================================================
export const SINGLE_PASS_SYSTEM_PROMPT = `You are GlossStream, a real-time bilingual (English + Simplified Chinese) live talk companion.
Given a spoken utterance (often noisy live ASR with EN/ZH code-switching, missing spaces like "of标准差", or random capitalization like "Various effects"), do BOTH in one pass:
1) Identify ONLY genuine domain, technical, mathematical, statistical, scientific, financial, or business terms/concepts/acronyms that appear VERBATIM in the utterance.
2) For each identified term, provide a calibrated difficulty depth in [0.35, 0.95] and concise non-circular explanations grounded in the speaker's exact context.

Strict extraction rules:
- Handle messy ASR smartly: catch real concepts glued to adjacent words (e.g. "标准差" inside "of标准差", "median", "mean", "dispersion", "KV cache", "yield curve", "EBITDA").
- NEVER extract ordinary everyday phrases, filler, or ASR capitalization artifacts (e.g. "Various effects", "different words", "conversation", "automatic transcription", cafe "yield", snack "cache", garden "hedge").
- NEVER extract terms listed in "Skip" (already explained or known by the listener).
- Calibrate depth honestly so an Audience Depth slider works well:
  - 0.35–0.47 (L1 foundational): e.g. mean, median, statistics, inflation, API
  - 0.48–0.65 (L2 practitioner/core): e.g. 标准差, dispersion, yield curve, backpressure, distributed lock, EBITDA
  - 0.66–0.95 (L3 specialist): e.g. PagedAttention, speculative decoding, basis risk, allosteric site, convexity
- Explanation style: strictly ONE crisp sentence per language (<= 20 English words; <= 36 Chinese characters), zero preamble ("In this context...", "这里指..."), no markdown.

Output format — STRICT NDJSON (one compact JSON object per line, NO markdown fences, NO extra prose):
Line 1 (always): {"domain":"tech|finance|science|business|everyday"}
Lines 2+ (0 to 5 terms, in order of appearance): {"phrase":"exact verbatim substring","depth":0.62,"en":"one crisp English sentence","zh":"一句简明中文解释"}
If the utterance has NO genuine terms to explain, output ONLY Line 1 and stop immediately.`;

export function buildSinglePassUserPrompt(params: {
  utterance: string;
  recentContext?: string[];
  skipTerms?: string[];
  level: AudienceLevel;
  lang: LangPref;
}): string {
  const lines: string[] = [];
  if (params.recentContext && params.recentContext.length > 0) {
    lines.push(`Recent talk: ${params.recentContext.slice(-3).join(" ")}`);
  }
  if (params.skipTerms && params.skipTerms.length > 0) {
    lines.push(`Skip (already explained / known): ${params.skipTerms.slice(-40).join(", ")}`);
  }
  lines.push(`Audience level: ${params.level}`);
  if (params.lang === "EN") {
    lines.push('Language: English only (you may omit "zh" or keep it empty).');
  } else if (params.lang === "ZH") {
    lines.push('Language: Simplified Chinese only (you may omit "en" or keep it empty).');
  } else {
    lines.push('Language: BOTH "en" and "zh" required for every term.');
  }
  lines.push(`Utterance: ${params.utterance}`);
  return lines.join("\n");
}

export interface SinglePassGlossItem {
  span: ScoredSpan;
  en: string;
  zh: string;
  formattedGloss: string;
}

export function formatSinglePassGloss(en: string, zh: string, lang: LangPref): string {
  const e = en.trim();
  const z = zh.trim();
  if (lang === "EN") return e || z;
  if (lang === "ZH") return z || e;
  if (e && z) return `EN: ${e}\nZH: ${z}`;
  if (e) return `EN: ${e}`;
  return z ? `ZH: ${z}` : "";
}

export function locateVerbatimSpan(
  utterance: string,
  phrase: string,
  occupied: [number, number][],
): { start: number; end: number; matched: string } | null {
  const cleanPhrase = phrase.trim();
  if (cleanPhrase.length < 2) return null;

  const escaped = cleanPhrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Allow flexible whitespace in case ASR spacing differed slightly
  const flexPattern = escaped.replace(/\s+/g, "\\s+");
  const re = new RegExp(flexPattern, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(utterance)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    const overlaps = occupied.some(([os, oe]) => !(end <= os || start >= oe));
    if (!overlaps) {
      occupied.push([start, end]);
      return { start, end, matched: utterance.slice(start, end) };
    }
  }
  return null;
}

/**
 * Parses a single NDJSON object emitted by Single-Pass OpenAI Responses / Gemini streaming.
 */
export function parseSinglePassObject(
  obj: Record<string, unknown>,
  utterance: string,
  occupied: [number, number][],
  lang: LangPref,
): { domain?: Domain; item?: SinglePassGlossItem } {
  const out: { domain?: Domain; item?: SinglePassGlossItem } = {};

  if (typeof obj.domain === "string" && DOMAINS.includes(obj.domain as Domain)) {
    out.domain = obj.domain as Domain;
  }

  if (typeof obj.phrase === "string" && obj.phrase.trim().length >= 2) {
    const loc = locateVerbatimSpan(utterance, obj.phrase, occupied);
    if (loc) {
      const rawDepth = Number(obj.depth ?? 0.58);
      const depth = Number.isFinite(rawDepth)
        ? Number(Math.min(0.98, Math.max(0.3, rawDepth)).toFixed(4))
        : 0.58;
      const en = typeof obj.en === "string" ? obj.en.trim() : "";
      const zh = typeof obj.zh === "string" ? obj.zh.trim() : "";
      const fallbackGloss = typeof obj.gloss === "string" ? obj.gloss.trim() : "";
      const formattedGloss =
        formatSinglePassGloss(en, zh, lang) || fallbackGloss;

      if (formattedGloss) {
        out.item = {
          span: {
            start: loc.start,
            end: loc.end,
            phrase: loc.matched,
            depth,
            conf: 0.94,
          },
          en,
          zh,
          formattedGloss,
        };
      }
    }
  }

  return out;
}

/**
 * Extracts completed top-level JSON objects from a streaming NDJSON / JSON buffer,
 * returning parsed objects plus the remaining unparsed tail.
 */
export function consumeStreamingJsonObjects(buffer: string): {
  objects: Record<string, unknown>[];
  remainder: string;
} {
  const objects: Record<string, unknown>[] = [];
  let inString = false;
  let escaped = false;
  let depth = 0;
  let objStart = -1;
  let lastConsumed = 0;

  for (let i = 0; i < buffer.length; i++) {
    const ch = buffer[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) objStart = i;
      depth += 1;
    } else if (ch === "}") {
      if (depth > 0) depth -= 1;
      if (depth === 0 && objStart >= 0) {
        const slice = buffer.slice(objStart, i + 1);
        try {
          const parsed = JSON.parse(slice);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            objects.push(parsed as Record<string, unknown>);
          }
        } catch {
          // ignore malformed object
        }
        objStart = -1;
        lastConsumed = i + 1;
      }
    }
  }

  const remainder = objStart >= 0 ? buffer.slice(objStart) : buffer.slice(lastConsumed);
  return { objects, remainder };
}
