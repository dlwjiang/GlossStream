import {
  DOMAINS,
  type Domain,
  type MetaPromptConfig,
  type ScoredSpan,
  type TriggerResult,
} from "../../types";
import { resolveMetaPrompt } from "./prompts";

export interface DecisionCandidate {
  start: number;
  end: number;
  phrase: string;
  wordCount: number;
  isCjk: boolean;
  isHybrid?: boolean;
}

const EN_STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "if", "then", "else", "when", "while", "where",
  "which", "what", "who", "whom", "whose", "why", "how", "that", "this", "these", "those",
  "i", "me", "my", "mine", "we", "us", "our", "ours", "you", "your", "yours", "he", "him",
  "his", "she", "her", "hers", "it", "its", "they", "them", "their", "theirs",
  "am", "is", "are", "was", "were", "be", "been", "being", "have", "has", "had", "having",
  "do", "does", "did", "doing", "will", "would", "shall", "should", "can", "could", "may",
  "might", "must", "not", "no", "nor", "yes", "so", "as", "at", "by", "for", "from", "in",
  "into", "of", "off", "on", "onto", "out", "over", "per", "to", "under", "up", "upon",
  "with", "within", "without", "about", "above", "across", "after", "against", "along",
  "among", "around", "before", "behind", "below", "beneath", "beside", "between", "beyond",
  "during", "except", "inside", "near", "outside", "through", "throughout", "toward",
  "towards", "via", "just", "very", "too", "also", "still", "even", "now", "here", "there",
  "again", "already", "always", "never", "often", "sometimes", "usually", "really", "quite",
  "pretty", "actually", "basically", "literally", "maybe", "perhaps", "probably",
  "some", "any", "many", "much", "more", "most", "few", "little", "less", "least", "other",
  "another", "such", "own", "same", "different", "every", "each", "either", "neither",
  "both", "all", "half", "several", "various", "certain", "single",
  "hey", "hi", "hello", "ok", "okay", "um", "uh", "ah", "oh", "well", "like", "yeah", "yep",
  "thanks", "thank", "please", "sorry", "today", "tomorrow", "yesterday", "everyone",
  "someone", "anyone", "something", "anything", "nothing", "everything", "thing", "things",
  "stuff", "way", "ways", "kind", "sort", "lot", "lots", "bit", "time", "times", "day",
  "going", "gonna", "want", "wanna", "need", "let", "lets", "make", "made", "making",
  "get", "gets", "got", "getting", "give", "gives", "gave", "giving", "take", "takes",
  "took", "taking", "put", "come", "comes", "came", "coming", "go", "goes", "went",
  "see", "sees", "saw", "seen", "look", "looks", "know", "knows", "knew", "think", "thinks",
  "say", "says", "said", "saying", "tell", "told", "talk", "talks", "talked", "talking",
  "speak", "speaks", "spoke", "speaking", "call", "called", "calling", "mean", "means",
  "meant", "meaning", "use", "uses", "used", "using", "try", "tried", "trying", "start",
  "started", "starting", "keep", "kept", "show", "display", "word", "words", "concept",
  "conversation", "english", "chinese", "translate", "normally", "ideally", "away",
  "measure", "choosing", "field",
]);

// Keep "mean" when it appears in a math/stats context! Wait — "mean" IS a stats term!
EN_STOPWORDS.delete("mean");

const ZH_STOPWORDS = new Set([
  "的", "了", "在", "是", "我", "我们", "你", "你们", "他", "他们", "她", "它", "这", "这个",
  "这些", "那", "那个", "那些", "和", "与", "或", "或者", "以及", "也", "都", "就", "才",
  "把", "被", "给", "让", "从", "到", "对", "对于", "关于", "很", "非常", "比较", "挺",
  "但是", "不过", "可是", "然而", "因为", "所以", "如果", "虽然", "然后", "接着", "另外",
  "今天", "现在", "刚才", "这里", "那里", "可以", "可能", "应该", "需要", "一个", "一种",
  "一些", "一下", "一点", "做", "用", "说", "讲", "看", "去", "来", "里", "中", "上", "下",
  "不", "没有", "不是", "不会", "倒", "倒是", "呢", "吗", "吧", "啊", "呀", "哦", "嗯",
  "已经", "正在", "通过", "进行", "导致", "存在", "明显", "迅速", "稳定", "很快", "精准",
  "目标", "楼下", "排队", "其实", "就是", "还是", "而且", "并且", "什么", "怎么", "为什么",
  "大家", "各位", "观众", "不用",
]);

const ZH_EDGE_PARTICLES = new Set([
  "的", "了", "在", "是", "和", "与", "或", "把", "被", "给", "让", "对", "为", "于", "中",
  "里", "上", "下", "很", "都", "就", "也", "又", "再", "不", "没", "吗", "呢", "吧", "啊",
  "个", "种", "这", "那",
]);

// Phrasal-verb base verbs and particles allowed inside 2–3 word idiomatic candidates
// when in Language Learning (or Custom) mode (e.g. "give up", "come up with", "take for granted").
const PHRASAL_VERBS = new Set([
  "get", "gets", "got", "getting",
  "give", "gives", "gave", "giving",
  "take", "takes", "took", "taking",
  "make", "made", "making",
  "come", "comes", "came", "coming",
  "go", "goes", "went", "going",
  "look", "looks", "looked", "looking",
  "put", "puts", "putting",
  "keep", "keeps", "kept", "keeping",
  "call", "calls", "called", "calling",
  "turn", "turns", "turned", "turning",
  "run", "runs", "ran", "running",
  "set", "sets", "setting",
  "cut", "cuts", "cutting",
  "break", "breaks", "broke", "broken",
  "bring", "brings", "brought",
  "hold", "holds", "held",
  "pick", "picks", "picked",
  "pull", "pulls", "pulled",
  "figure", "figures", "figured",
  "work", "works", "worked",
  "start", "starts", "started",
  "end", "ends", "ended",
]);

const PHRASAL_PARTICLES = new Set([
  "up", "out", "off", "in", "on", "over", "down", "back", "away",
  "through", "around", "into", "for", "with", "from", "to", "by", "about",
]);

function isPureNumber(s: string): boolean {
  return /^\d+(?:[.,]\d+)?$/.test(s);
}

function segmentChineseRun(run: string, runStart: number): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const seg = new Intl.Segmenter("zh-CN", { granularity: "word" });
    for (const part of seg.segment(run)) {
      if (!part.segment.trim()) continue;
      out.push({
        start: runStart + part.index,
        end: runStart + part.index + part.segment.length,
        text: part.segment,
      });
    }
    return out;
  }
  out.push({ start: runStart, end: runStart + run.length, text: run });
  return out;
}

/**
 * Extracts compact, high-recall bilingual (EN + ZH) candidate spans from a spoken utterance
 * in <0.5 ms so OpenAI's Decisions API (`POST /v1/decisions`, gpt-6-luna) can batch-score all
 * of them in a single ~150-300 ms, 0-output-token pass.
 */
export function proposeDecisionCandidates(
  text: string,
  maxCandidates = 44,
  metaPrompt?: MetaPromptConfig,
): DecisionCandidate[] {
  const { preset } = resolveMetaPrompt(metaPrompt);
  const includePhrasalCompounds = preset.id === "language-learning" || preset.id === "custom";
  const raw: DecisionCandidate[] = [];

  // 0) Glued mixed CJK + Latin ASR hybrids / code-switched terms (e.g. "有sell他人主义", "INT4量化", "AI安全")
  const hybridRe =
    /[\u4e00-\u9fff]{1,4}[A-Za-z0-9]{1,12}[\u4e00-\u9fff]{1,6}|[A-Za-z0-9]{2,10}[\u4e00-\u9fff]{2,5}|[\u4e00-\u9fff]{2,5}[A-Za-z0-9]{2,10}/g;
  let hm: RegExpExecArray | null;
  while ((hm = hybridRe.exec(text)) !== null) {
    const chunk = hm[0];
    let trimStart = 0;
    let trimEnd = chunk.length;
    while (trimStart < trimEnd && ZH_EDGE_PARTICLES.has(chunk[trimStart])) trimStart++;
    while (trimEnd > trimStart && ZH_EDGE_PARTICLES.has(chunk[trimEnd - 1])) trimEnd--;
    const cleaned = chunk.slice(trimStart, trimEnd);
    const hasCjk = /[\u4e00-\u9fff]/.test(cleaned);
    const hasLatin = /[A-Za-z0-9]/.test(cleaned);
    // Avoid catching casual English preposition glued to CJK like "of标准差" or "the观众"
    const leadingLatin = cleaned.match(/^[A-Za-z]+/)?.[0]?.toLowerCase();
    const isStopPrefix = leadingLatin ? EN_STOPWORDS.has(leadingLatin) : false;
    if (hasCjk && hasLatin && !isStopPrefix && cleaned.length >= 3 && cleaned.length <= 14) {
      raw.push({
        start: hm.index + trimStart,
        end: hm.index + trimEnd,
        phrase: cleaned,
        wordCount: 2,
        isCjk: true,
        isHybrid: true,
      });
    }
  }

  // 1) English / Latin / Acronym tokens + adjacent 2-gram & 3-gram compounds
  const enTokens: { start: number; end: number; text: string; lower: string; isStop: boolean }[] = [];
  const enRe = /[A-Za-z0-9][A-Za-z0-9\-/+.]*[A-Za-z0-9]|[A-Za-z]{2,}/g;
  let m: RegExpExecArray | null;
  while ((m = enRe.exec(text)) !== null) {
    const tok = m[0];
    const lower = tok.toLowerCase();
    const isStop = EN_STOPWORDS.has(lower) || isPureNumber(tok);
    enTokens.push({ start: m.index, end: m.index + tok.length, text: tok, lower, isStop });
    if (!isStop && tok.length >= 2) {
      raw.push({
        start: m.index,
        end: m.index + tok.length,
        phrase: tok,
        wordCount: 1,
        isCjk: false,
      });
    }
  }

  for (let i = 0; i < enTokens.length; i++) {
    const t0 = enTokens[i];
    const t0AllowedStart =
      !t0.isStop ||
      /^[A-Z0-9]{2,}$/.test(t0.text) ||
      (includePhrasalCompounds && PHRASAL_VERBS.has(t0.lower));
    if (!t0AllowedStart) continue;

    // 2-word adjacent phrases (separated only by spaces/hyphens)
    if (i + 1 < enTokens.length) {
      const t1 = enTokens[i + 1];
      const gap01 = text.slice(t0.end, t1.start);
      const t1IsParticle = includePhrasalCompounds && PHRASAL_PARTICLES.has(t1.lower);
      const valid2Gram =
        /^[ \t-]{1,2}$/.test(gap01) &&
        !(isPureNumber(t0.text) && isPureNumber(t1.text)) &&
        ((!t0.isStop && !t1.isStop) ||
          (includePhrasalCompounds && PHRASAL_VERBS.has(t0.lower) && (t1IsParticle || !t1.isStop)));

      if (valid2Gram) {
        raw.push({
          start: t0.start,
          end: t1.end,
          phrase: text.slice(t0.start, t1.end),
          wordCount: 2,
          isCjk: false,
        });
      }

      // 3-word adjacent phrases (e.g. "Monte Carlo tree", or idioms like "take for granted" / "come up with" / "start from scratch")
      if (/^[ \t-]{1,2}$/.test(gap01) && i + 2 < enTokens.length) {
        const t2 = enTokens[i + 2];
        const gap12 = text.slice(t1.end, t2.start);
        const t2IsParticle = includePhrasalCompounds && PHRASAL_PARTICLES.has(t2.lower);
        const valid3Gram =
          /^[ \t-]{1,2}$/.test(gap12) &&
          ((!t0.isStop && !t1.isStop && !t2.isStop) ||
            (includePhrasalCompounds &&
              (PHRASAL_VERBS.has(t0.lower) || !t0.isStop) &&
              (t1IsParticle || !t1.isStop) &&
              (!t2.isStop || (t1IsParticle && t2IsParticle))));

        if (valid3Gram) {
          raw.push({
            start: t0.start,
            end: t2.end,
            phrase: text.slice(t0.start, t2.end),
            wordCount: 3,
            isCjk: false,
          });
        }
      }
    }
  }

  // 2) Chinese / CJK runs segmented via Intl.Segmenter + 2-segment compounds
  const cjkRe = /[\u4e00-\u9fff]+/g;
  while ((m = cjkRe.exec(text)) !== null) {
    const run = m[0];
    const runStart = m.index;
    const segs = segmentChineseRun(run, runStart);

    for (let i = 0; i < segs.length; i++) {
      const s0 = segs[i];
      const s0Stop = ZH_STOPWORDS.has(s0.text);
      if (!s0Stop && s0.text.length >= 2) {
        raw.push({
          start: s0.start,
          end: s0.end,
          phrase: s0.text,
          wordCount: 1,
          isCjk: true,
        });
      }
      if (i + 1 < segs.length) {
        const s1 = segs[i + 1];
        const s1Stop = ZH_STOPWORDS.has(s1.text);
        const combinedLen = s0.text.length + s1.text.length;
        if (!s0Stop && !s1Stop && combinedLen >= 2 && combinedLen <= 7) {
          raw.push({
            start: s0.start,
            end: s1.end,
            phrase: text.slice(s0.start, s1.end),
            wordCount: 2,
            isCjk: true,
          });
        }
        // 3-segment CJK compounds (e.g. 有效利他主义, 自然语言处理, 边际效用递减)
        if (i + 2 < segs.length) {
          const s2 = segs[i + 2];
          const s2Stop = ZH_STOPWORDS.has(s2.text);
          const triLen = combinedLen + s2.text.length;
          if (!s0Stop && !s2Stop && triLen >= 3 && triLen <= 7) {
            raw.push({
              start: s0.start,
              end: s2.end,
              phrase: text.slice(s0.start, s2.end),
              wordCount: 3,
              isCjk: true,
            });
          }
        }
      }
    }

    // Also keep compact whole CJK chunks (length 2..6 after stripping edge particles),
    // catching glued ASR phrases like "of标准差", Traditional "標準差", or "他人主义" even if over-segmented.
    let trimStart = 0;
    let trimEnd = run.length;
    while (trimStart < trimEnd && ZH_EDGE_PARTICLES.has(run[trimStart])) trimStart++;
    while (trimEnd > trimStart && ZH_EDGE_PARTICLES.has(run[trimEnd - 1])) trimEnd--;
    const trimmedLen = trimEnd - trimStart;
    if (trimmedLen >= 2 && trimmedLen <= 6) {
      const chunk = run.slice(trimStart, trimEnd);
      if (!ZH_STOPWORDS.has(chunk)) {
        raw.push({
          start: runStart + trimStart,
          end: runStart + trimEnd,
          phrase: chunk,
          wordCount: trimmedLen >= 4 ? 2 : 1,
          isCjk: true,
        });
      }
    }
  }

  // Deduplicate by lowercase phrase (preserve first span occurrence)
  const seen = new Set<string>();
  const deduped: DecisionCandidate[] = [];
  for (const cand of raw) {
    const key = cand.phrase.trim().toLowerCase().replace(/\s+/g, " ");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(cand);
  }

  if (deduped.length <= maxCandidates) {
    return deduped;
  }

  // If utterance is very long, prioritize multi-word phrases, technical/CamelCase shapes, and CJK terms
  const priority = (c: DecisionCandidate): number => {
    let p = 0;
    if (c.wordCount >= 2) p += 3;
    if (c.isCjk) p += 2;
    if (/[A-Z]{2,}|[a-z][A-Z]|[0-9]|-/.test(c.phrase)) p += 2;
    if (c.phrase.length >= 6) p += 1;
    return p;
  };
  return deduped
    .slice()
    .sort((a, b) => priority(b) - priority(a) || a.start - b.start)
    .slice(0, maxCandidates)
    .sort((a, b) => a.start - b.start);
}

export function buildOpenAIDecisionsBody(params: {
  text: string;
  candidates: DecisionCandidate[];
  model?: string;
  metaPrompt?: MetaPromptConfig;
  recentContext?: string[];
}): Record<string, unknown> {
  const { preset, customPrompt } = resolveMetaPrompt(params.metaPrompt);
  const customSuffix = customPrompt ? ` User guidance: ${customPrompt.slice(0, 260)}` : "";
  const levels = preset.decisionLevels.map((lv) => ({
    label: lv.label,
    description: lv.description,
  }));

  const priorLines = (params.recentContext ?? []).filter((s) => s.trim().length > 0).slice(-2);
  const inputText =
    priorLines.length > 0
      ? `Prior talk context: ${priorLines.join(" ")}\nCurrent utterance: ${params.text}`
      : params.text;

  return {
    model: params.model || "gpt-6-luna",
    input: inputText,
    questions: [
      {
        name: "domain",
        type: "choice",
        instructions: "Which domain best fits this spoken utterance?",
        choices: [
          { value: "tech", description: "Software, AI, systems, computing" },
          { value: "finance", description: "Markets, investing, economics" },
          { value: "science", description: "Math, statistics, physics, biology, philosophy" },
          { value: "business", description: "Management, product, strategy" },
          { value: "everyday", description: "Casual everyday conversation" },
        ],
      },
      ...params.candidates.map((cand, idx) => ({
        name: `c_${idx}`,
        type: "score",
        instructions: `${preset.decisionInstruction.replace("{phrase}", cand.phrase)}${customSuffix}`,
        levels,
      })),
    ],
  };
}

interface DecisionAnswerRaw {
  type?: string;
  name?: string;
  choice?: string;
  score?: number;
  confidence?: number;
  probabilities?: Array<{ value?: string | number; label?: string; probability?: number }>;
}

export interface DecisionsApiResponseRaw {
  model?: string;
  answers?: DecisionAnswerRaw[];
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    total_tokens?: number;
  };
}

export function parseOpenAIDecisionsResponse(
  data: DecisionsApiResponseRaw,
  candidates: DecisionCandidate[],
): { domain: Domain; spans: ScoredSpan[]; inputTokens: number; outputTokens: number } {
  const answers = Array.isArray(data.answers) ? data.answers : [];
  const answerMap = new Map<string, DecisionAnswerRaw>();
  for (const ans of answers) {
    if (ans.name) answerMap.set(ans.name, ans);
  }

  const rawDomain = answerMap.get("domain")?.choice;
  const domain: Domain = DOMAINS.includes(rawDomain as Domain) ? (rawDomain as Domain) : "tech";

  const scored: Array<{
    cand: DecisionCandidate;
    pTerm: number;
    depth: number;
    rank: number;
  }> = [];

  for (let idx = 0; idx < candidates.length; idx++) {
    const cand = candidates[idx];
    const ans = answerMap.get(`c_${idx}`);
    if (!ans) continue;

    let pNone = 1;
    let pL1 = 0;
    let pL2 = 0;
    let pL3 = 0;

    if (Array.isArray(ans.probabilities) && ans.probabilities.length > 0) {
      pNone = 0;
      for (const p of ans.probabilities) {
        const prob = typeof p.probability === "number" ? p.probability : 0;
        const lbl = String(p.label ?? p.value ?? "").toLowerCase();
        if (lbl === "none" || lbl === "0") pNone += prob;
        else if (lbl === "l1" || lbl === "1") pL1 += prob;
        else if (lbl === "l2" || lbl === "2") pL2 += prob;
        else if (lbl === "l3" || lbl === "3") pL3 += prob;
      }
    } else if (typeof ans.score === "number") {
      // Fallback if probabilities array is omitted
      const s = Math.max(0, Math.min(3, ans.score));
      pNone = s < 0.65 ? 1 : 0;
      pL1 = s >= 0.65 && s < 1.5 ? 1 : 0;
      pL2 = s >= 1.5 && s < 2.35 ? 1 : 0;
      pL3 = s >= 2.35 ? 1 : 0;
    }

    const pTerm = Math.max(0, Math.min(1, pL1 + pL2 + pL3));
    if (pTerm < 0.38 || pNone > 0.62) continue;

    // Conditional expected difficulty mapped cleanly onto Broad/L1 (0.44), Balanced/L2 (0.62), Deep/L3 (0.85)
    const depth = (pL1 * 0.44 + pL2 * 0.62 + pL3 * 0.85) / Math.max(1e-6, pTerm);
    const compoundBonus = cand.wordCount >= 2 ? 0.16 : 0;
    const hybridBonus = cand.isHybrid ? 0.14 : 0;
    const lenBonus = Math.min(0.08, cand.phrase.length * 0.005);
    const rank = pTerm + compoundBonus + hybridBonus + lenBonus;

    scored.push({
      cand,
      pTerm,
      depth: Number(Math.min(0.95, Math.max(0.35, depth)).toFixed(4)),
      rank,
    });
  }

  // Resolve overlapping spans: prefer complete multi-word / higher-confidence terms
  scored.sort((a, b) => b.rank - a.rank || b.cand.phrase.length - a.cand.phrase.length);
  const occupied: [number, number][] = [];
  const spans: ScoredSpan[] = [];
  for (const item of scored) {
    const { start, end, phrase } = item.cand;
    const overlaps = occupied.some(([os, oe]) => !(end <= os || start >= oe));
    if (overlaps) continue;
    occupied.push([start, end]);
    spans.push({
      start,
      end,
      phrase,
      depth: item.depth,
      conf: Number(item.pTerm.toFixed(4)),
    });
  }
  spans.sort((a, b) => a.start - b.start);

  return {
    domain,
    spans,
    inputTokens: data.usage?.input_tokens ?? data.usage?.total_tokens ?? 0,
    outputTokens: data.usage?.output_tokens ?? 0,
  };
}

export async function extractTermsOpenAIDecisions(params: {
  text: string;
  model?: string;
  apiKey: string;
  baseUrl?: string;
  metaPrompt?: MetaPromptConfig;
  recentContext?: string[];
  signal?: AbortSignal;
}): Promise<TriggerResult> {
  const t0 = performance.now();
  const model = params.model || "gpt-6-luna";
  const candidates = proposeDecisionCandidates(params.text, 44, params.metaPrompt);

  if (candidates.length === 0) {
    return {
      spans: [],
      domain: "everyday",
      latencyMs: Number((performance.now() - t0).toFixed(1)),
      provider: "openai-decisions",
      model,
      inputTokens: 0,
      outputTokens: 0,
      savedCloudCall: true,
    };
  }

  const base = (params.baseUrl || "https://api.openai.com/v1").trim().replace(/\/+$/, "");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (params.apiKey.trim()) {
    headers.Authorization = `Bearer ${params.apiKey.trim()}`;
  } else if (base.includes("api.openai.com")) {
    throw new Error(
      "OpenAI API key required for Decisions API (add OPENAI_API_KEY in .env or open API Keys).",
    );
  }

  const body = buildOpenAIDecisionsBody({
    text: params.text,
    candidates,
    model,
    metaPrompt: params.metaPrompt,
    recentContext: params.recentContext,
  });

  const res = await fetch(`${base}/decisions`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: params.signal,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`OpenAI Decisions ${res.status}: ${errText.slice(0, 240)}`);
  }

  const data = (await res.json()) as DecisionsApiResponseRaw;
  const parsed = parseOpenAIDecisionsResponse(data, candidates);

  return {
    spans: parsed.spans,
    domain: parsed.domain,
    latencyMs: Number((performance.now() - t0).toFixed(1)),
    provider: "openai-decisions",
    model,
    inputTokens: parsed.inputTokens || candidates.length * 90 + 120,
    outputTokens: parsed.outputTokens,
    savedCloudCall: false,
  };
}
