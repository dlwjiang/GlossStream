export type Domain = "tech" | "finance" | "science" | "business" | "everyday";
export type AudienceLevel = "L1" | "L2" | "L3";
export type CueFrequency = "essential" | "balanced" | "frequent" | "off";

export interface ListenerCue {
  kind: "meaning" | "reference" | "reason" | "comparison" | "significance";
  en: string;
  zh: string;
}
export type LangPref = "AUTO" | "ZH" | "EN";
export type ListeningView = "cards" | "focus";

export type GlossModeId =
  | "technical"
  | "language-learning"
  | "academic"
  | "business"
  | "custom";

export interface MetaPromptConfig {
  modeId: GlossModeId;
  customPrompt: string;
}

export interface DecisionLevelSpec {
  label: "none" | "L1" | "L2" | "L3";
  description: string;
}

export interface MetaPromptPreset {
  id: GlossModeId;
  name: string;
  shortLabel: string;
  tagline: string;
  /** Guides Stage 2 (trigger / decisions / 1-pass) on WHAT phrases to catch */
  extractionDirective: string;
  /** Guides Stage 3 (glosser / 1-pass) on HOW to explain each phrase */
  explanationDirective: string;
  /** 4-level scoring rubric for OpenAI /v1/decisions (Type 1) */
  decisionInstruction: string;
  decisionLevels: readonly DecisionLevelSpec[];
  /** Hint shown in the custom meta-prompt textarea */
  placeholder: string;
  /** Example sentence for quick one-click testing in this mode */
  sampleUtterance: string;
}

export const META_PROMPT_PRESETS: readonly MetaPromptPreset[] = [
  {
    id: "technical",
    name: "Technical & Ideas",
    shortLabel: "Technical",
    tagline: "Tech, AI, science, philosophy, finance & named concepts",
    extractionDirective:
      "Extract genuine domain terms, technical/scientific/AI/finance/philosophical concepts, named movements or frameworks (e.g. effective altruism, instrumental convergence, doomer-adjacent, standard deviation, KV cache), and acronyms — INCLUDING obvious spoken ASR homophones/mishears of real concepts (e.g. 'Instrumental conversions' -> instrumental convergence, 'tumor adjacent' -> doomer-adjacent, '有sell他人主义' -> 有效利他主义). Ignore only filler and non-technical homonyms (e.g. cafe 'yield').",
    explanationDirective:
      "Explain the concept non-circularly in the speaker's exact context. If the phrase is an ASR homophone/mishear, name the intended term first and explain the intended concept clearly. Calibrate depth: L1 = plain intuition, L2 = practitioner definition & practical role, L3 = mechanism, tradeoff, or specialist nuance.",
    decisionInstruction:
      'In this utterance, rate whether "{phrase}" is a standalone domain concept, technical/scholarly term, named movement/idea, or spoken ASR mishear of one worth explaining.',
    decisionLevels: [
      {
        label: "none",
        description:
          "Everyday conversational word, filler (um/like/actually/interesting), partial fragment of a multi-word concept here, or unintelligible noise with no real concept behind it",
      },
      {
        label: "L1",
        description:
          "Broadly useful domain concept, movement, acronym, or term general listeners benefit from seeing glossed (AI, effective altruism, statistics, mean, median, API)",
      },
      {
        label: "L2",
        description:
          "Core practitioner, technical, or intellectual concept — including recognizable ASR mishears of one (instrumental convergence, effective altruist, doomer-adjacent / 'tumor adjacent', 有效利他主义 / '有sell他人主义', 标准差, yield curve, distributed lock)",
      },
      {
        label: "L3",
        description:
          "Specialist jargon, niche formalism, or advanced mechanism (PagedAttention, speculative decoding, basis risk, allosteric site)",
      },
    ],
    placeholder:
      'Optional tuning, e.g. "I am a backend engineer at a biotech talk — skip CS terms, explain every biology/chemistry term."',
    sampleUtterance:
      "我们把 KV cache 做了一个 INT4 quantization，配合 speculative decoding 把 TTFT 压到了 100 毫秒以内。",
  },
  {
    id: "language-learning",
    name: "Language Learning (L2)",
    shortLabel: "Language L2",
    tagline: "Idioms, phrasal verbs, collocations & native nuance",
    extractionDirective:
      "Extract non-basic vocabulary (B1–C2 / HSK 4–6), idioms, Chengyu (成语), phrasal verbs (e.g. 'take for granted', 'cut corners', 'figure out'), natural collocations, slang, or culturally nuanced expressions (including recognizable ASR mishears of them) that a second-language learner may miss in fast speech. Skip basic A1/A2 words and pure filler.",
    explanationDirective:
      "Explain the natural contextual meaning, register/tone (casual, formal, idiomatic), and literal-vs-idiomatic sense when helpful. If the target phrase is Chinese, include brief pinyin in parentheses after the term or inside the English line so learners can pronounce it.",
    decisionInstruction:
      'In this utterance, rate whether "{phrase}" is a useful non-basic vocabulary word, phrasal verb, collocation, or idiom (or spoken ASR mishear of one) worth glossing for a second-language learner.',
    decisionLevels: [
      {
        label: "none",
        description:
          "Basic A1/A2 everyday word, pronoun/filler, or partial fragment of a multi-word idiom here",
      },
      {
        label: "L1",
        description:
          "Useful B1/B2 vocabulary, common phrasal verb, or everyday expression (figure out, come up with, take advantage of, 理所当然)",
      },
      {
        label: "L2",
        description:
          "C1/C2 idiom, nuanced collocation, Chengyu, or native phrasing (take for granted, cut corners, silver lining, 画蛇添足, 潜移默化)",
      },
      {
        label: "L3",
        description:
          "Rare literary expression, subtle cultural allusion, slang, or tricky false friend",
      },
    ],
    placeholder:
      'Optional tuning, e.g. "I am an intermediate Mandarin speaker (HSK 4) — focus on Chinese idioms & spoken collocations with pinyin, skip basic English."',
    sampleUtterance:
      "Don't take this opportunity for granted — if we cut corners now, we'll end up 画蛇添足 and have to start from scratch.",
  },
  {
    id: "academic",
    name: "Academic / Lecture",
    shortLabel: "Academic",
    tagline: "Theorems, methods, frameworks & scholarly terms",
    extractionDirective:
      "Extract scholarly concepts, named theorems/laws, statistical or experimental methods, historical/philosophical frameworks, and discipline-specific vocabulary introduced in lectures or seminars.",
    explanationDirective:
      "Give a crisp conceptual definition and clarify its theoretical or methodological role in the lecturer's argument, contrasting with closely related terms when helpful.",
    decisionInstruction:
      'In this lecture utterance, rate whether "{phrase}" is an academic concept, named method, or scholarly term worth defining.',
    decisionLevels: [
      {
        label: "none",
        description:
          "Everyday conversational word, lecture filler, partial fragment of a full term here, or ASR noise",
      },
      {
        label: "L1",
        description:
          "Introductory undergrad concept or common method (hypothesis, correlation, standard deviation, regression)",
      },
      {
        label: "L2",
        description:
          "Upper-division theory, method, or framework (confounding variable, Bayesian inference, Hegelian dialectic, 边际效用)",
      },
      {
        label: "L3",
        description:
          "Graduate/research-level theorem, specialized mechanism, or niche formalism (ergodic theorem, heteroskedasticity, epigenetics)",
      },
    ],
    placeholder:
      'Optional tuning, e.g. "Focus on econometrics & causal inference terminology; mention intuition and formula role."',
    sampleUtterance:
      "When an omitted confounding variable introduces endogeneity, OLS estimates become biased unless we use an instrumental variable.",
  },
  {
    id: "business",
    name: "Business / Executive",
    shortLabel: "Business",
    tagline: "Strategy, finance, GTM, product & ops acronyms",
    extractionDirective:
      "Extract executive, financial, go-to-market, legal, and product strategy terms, metrics, and corporate acronyms (e.g. EBITDA, NRR, ARR, CAC payback, moat, unit economics, 护城河, 现金流折现). Ignore generic meeting filler.",
    explanationDirective:
      "Explain what the metric, acronym, or strategic term means in plain business terms and why it matters to decisions or outcomes in this sentence.",
    decisionInstruction:
      'In this utterance, rate whether "{phrase}" is a business, strategy, finance, or GTM term/acronym worth clarifying.',
    decisionLevels: [
      {
        label: "none",
        description:
          "Ordinary meeting word, filler, partial piece of a multi-word business term here, or ASR noise",
      },
      {
        label: "L1",
        description:
          "Common business/product term (ARR, churn, gross margin, roadmap, conversion rate)",
      },
      {
        label: "L2",
        description:
          "Core finance/GTM/ops metric or concept (NRR, CAC payback, EBITDA, unit economics, cohort retention, 护城河)",
      },
      {
        label: "L3",
        description:
          "Specialized corporate finance, M&A, or regulatory term (liquidation preference, accretion/dilution, basis risk, clawback)",
      },
    ],
    placeholder:
      'Optional tuning, e.g. "Expand every SaaS & finance acronym and explain its P&L impact in plain language."',
    sampleUtterance:
      "Even with strong top-line ARR growth, our CAC payback slipped past 18 months and net dollar retention compressed our gross margin.",
  },
  {
    id: "custom",
    name: "Custom Meta-Prompt",
    shortLabel: "Custom",
    tagline: "Your own extraction & glossing instructions",
    extractionDirective:
      "Follow the user's Custom Meta-Prompt closely when deciding which concepts, domain/technical terms, or expressions to extract. If the custom prompt mainly specifies tone or audience style without narrowing topics, still extract genuine domain/technical concepts and non-basic terms worth explaining.",
    explanationDirective:
      "Follow the user's Custom Meta-Prompt closely for tone, focus, and explanation style while staying concise (one crisp sentence per language).",
    decisionInstruction:
      'Rate whether "{phrase}" in this utterance is a meaningful concept, technical/domain term, or expression worth glossing under the user guidance.',
    decisionLevels: [
      {
        label: "none",
        description:
          "Everyday conversational word, filler, partial fragment of a multi-word term here, or explicitly excluded by the user's guidance",
      },
      {
        label: "L1",
        description:
          "Broadly useful concept, domain term, or expression fitting the user's guidance (worth glossing for general listeners)",
      },
      {
        label: "L2",
        description:
          "Core technical/domain term, idiom, or key concept matching the user's guidance",
      },
      {
        label: "L3",
        description:
          "High-priority, specialist, nuanced, or advanced term matching the user's guidance",
      },
    ],
    placeholder:
      'Describe exactly what to catch and how to explain it — e.g. "Catch legal contract clauses & M&A terms, and explain the practical risk for a founder in EN + 中文."',
    sampleUtterance:
      "The term sheet includes a 2x participating liquidation preference and full-ratchet anti-dilution protection.",
  },
] as const;

export const DEFAULT_META_PROMPT: MetaPromptConfig = {
  modeId: "technical",
  customPrompt: "",
};

export function getMetaPromptPreset(modeId: GlossModeId): MetaPromptPreset {
  return META_PROMPT_PRESETS.find((p) => p.id === modeId) ?? META_PROMPT_PRESETS[0];
}

export type AsrProvider = "simulator" | "webspeech" | "openai" | "gemini";
export type TriggerProvider =
  | "openai-discourse"
  | "gemini-discourse"
  | "openai-decisions"
  | "openai-responses"
  | "gemini-singlepass"
  | "glosstrigger-v2"
  | "openai"
  | "gemini"
  | "mock";
export type GlosserProvider = "gemini" | "openai" | "mock";

export function isSinglePassTrigger(provider: TriggerProvider): boolean {
  return provider === "openai-responses" || provider === "gemini-singlepass";
}

export function isDiscourseTrigger(provider: TriggerProvider): boolean {
  return provider === "openai-discourse" || provider === "gemini-discourse";
}

export type TranscriptSegmentStatus = "interim" | "final";

/** Versioned transcript segment owned by TranscriptDocument (never mutated blindly). */
export interface TranscriptSegment {
  id: string;
  revision: number;
  rawText: string;
  displayText: string;
  status: TranscriptSegmentStatus;
  audioStartMs: number;
  audioEndMs: number;
  createdAt: number;
  updatedAt: number;
  asrLatencyMs?: number;
  asrProvider?: AsrProvider;
}

export type ConceptMentionRole = "primary" | "translation" | "repeat" | "corrupted";
export type ConceptDifficulty = "L1" | "L2" | "L3";
export type ConceptSalience = "central" | "supporting" | "incidental";
export type ConceptStatus = "proposed" | "confirmed" | "withdrawn";

export interface ConceptMention {
  id: string;
  conceptId: string;
  segmentId: string;
  revision: number;
  start: number;
  end: number;
  surface: string;
  role: ConceptMentionRole;
}

export interface ConceptGloss {
  level?: AudienceLevel;
  en: string;
  zh: string;
  formatted: string;
  status: "pending" | "streaming" | "done" | "error";
  errorMessage?: string;
  provider: GlosserProvider;
  model: string;
  ttftMs?: number;
  totalMs?: number;
  inputTokens?: number;
  outputTokens?: number;
}

/** First-class semantic entity: one Concept = one canonical identity = one color = one card. */
export interface Concept {
  cue?: ListenerCue;
  id: string;
  canonicalKey: string;
  canonicalEn: string;
  canonicalZh: string;
  aliases: string[];
  domain: Domain;
  mentions: ConceptMention[];
  primaryMentionId: string | null;
  difficulty: ConceptDifficulty;
  depth: number;
  salience: ConceptSalience;
  salienceScore: number;
  status: ConceptStatus;
  gloss?: ConceptGloss;
  createdAt: number;
  updatedAt: number;
}

export interface TelemetryTotals {
  totalEvents: number;
  totalCostUsd: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalAudioSeconds: number;
  asrCostUsd: number;
  triggerCostUsd: number;
  glosserCostUsd: number;
}

export function depthFromDifficulty(difficulty: ConceptDifficulty): number {
  if (difficulty === "L3") return 0.86;
  if (difficulty === "L2") return 0.64;
  return 0.42;
}

export function salienceScoreFromSalience(salience: ConceptSalience): number {
  if (salience === "central") return 1.0;
  if (salience === "supporting") return 0.65;
  return 0.2;
}

/** Extracts lightweight domain vocabulary hints from a user's custom meta-prompt for ASR biasing. */
export function extractVocabularyHints(metaPrompt?: MetaPromptConfig): string[] {
  const raw = metaPrompt?.customPrompt?.trim() ?? "";
  if (!raw) return [];
  const hints = new Set<string>();
  const quoted = raw.match(/[`"“「《]([^`"”」》]{2,48})[`"”」》]/g) ?? [];
  for (const q of quoted) {
    const clean = q.replace(/^[`"“「《]|[`"”」》]$/g, "").trim();
    if (clean.length >= 2) hints.add(clean);
  }
  const tokens = raw.match(/\b[A-Z][A-Za-z0-9_-]{2,24}\b|\b[A-Z]{2,8}\b/g) ?? [];
  for (const t of tokens) {
    if (!/^(THE|AND|FOR|WITH|ONLY|SKIP|ALL|NOT|BUT|ARE|YOU|USE)$/.test(t)) {
      hints.add(t);
    }
  }
  return Array.from(hints).slice(0, 24);
}

export interface PipelineConfig {
  asrProvider: AsrProvider;
  asrModel: string;
  triggerProvider: TriggerProvider;
  triggerModel: string;
  glosserProvider: GlosserProvider;
  glosserModel: string;
}

export interface ApiKeys {
  openaiApiKey: string;
  geminiApiKey: string;
  openaiBaseUrl: string;
  geminiBaseUrl: string;
}

export interface ScoredSpan {
  start: number;
  end: number;
  phrase: string;
  depth: number;
  conf: number;
  /** Canonical concept key when backed by Architecture E ConceptRegistry */
  conceptKey?: string;
  /** Canonical concept title (e.g. "Goal-content integrity") when surface differs */
  canonicalPhrase?: string;
  salience?: ConceptSalience;
  salienceScore?: number;
}

export interface TriggerResult {
  spans: ScoredSpan[];
  domain: Domain;
  latencyMs: number;
  provider: TriggerProvider;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  /** True when evaluated locally at $0 without invoking a cloud LLM */
  savedCloudCall: boolean;
}

export interface Utterance {
  id: string;
  text: string;
  isPartial: boolean;
  /** True while Stage 2 (Decisions / Trigger / 1-Pass) is actively scanning this clause */
  isScanning?: boolean;
  domain: Domain;
  spans: ScoredSpan[];
  createdAt: number;
  asrLatencyMs?: number;
  triggerLatencyMs?: number;
  triggerProvider?: TriggerProvider;
}

export interface ThrowAnimationEvent {
  id: string;
  utteranceId: string;
  phrase: string;
  key: string;
  colorIdx: number;
  createdAt: number;
}

export interface GlossEntry {
  cue?: ListenerCue;
  provisional?: boolean;
  id: string;
  key: string;
  phrase: string;
  /** Optional corrected canonical term when `phrase` came from an ASR homophone/typo (e.g. 危机分 → 微积分). */
  canonicalPhrase?: string;
  /** Canonical English & Simplified Chinese names when backed by ConceptRegistry */
  canonicalEn?: string;
  canonicalZh?: string;
  aliases?: string[];
  salience?: ConceptSalience;
  salienceScore?: number;
  context: string;
  utteranceId: string;
  domain: Domain;
  depth: number;
  level: AudienceLevel;
  lang: LangPref;
  gloss: string;
  status: "streaming" | "done" | "error";
  errorMessage?: string;
  provider: GlosserProvider;
  model: string;
  ttftMs?: number;
  totalMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  createdAt: number;
}

export interface TelemetryEvent {
  kind: "asr" | "trigger" | "gloss";
  provider: string;
  model: string;
  latencyMs: number;
  ttftMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  audioSeconds?: number;
  costUsd: number;
  savedCall?: boolean;
  timestamp: number;
}

export interface ModelLoadProgress {
  status: "idle" | "loading" | "ready" | "error";
  provider?: "webgpu" | "wasm" | "cpu";
  loadedBytes?: number;
  totalBytes?: number;
  stage?: "cache" | "download" | "init";
  message?: string;
}

export interface ComboPreset {
  id: string;
  name: string;
  tagline: string;
  config: PipelineConfig;
}

export const DOMAINS: readonly Domain[] = [
  "tech",
  "finance",
  "science",
  "business",
  "everyday",
] as const;

export const ASR_MODELS: Record<AsrProvider, { value: string; label: string }[]> = {
  simulator: [{ value: "builtin-talks", label: "Built-in Live Talks (4 talks)" }],
  webspeech: [
    { value: "zh-CN", label: "Web Speech (zh-CN / Mixed · $0)" },
    { value: "en-US", label: "Web Speech (en-US · $0)" },
  ],
  openai: [
    { value: "gpt-live-transcribe", label: "gpt-live-transcribe (Live WS · $0.017/m)" },
    { value: "gpt-transcribe", label: "gpt-transcribe (REST chunks · $0.0045/m)" },
  ],
  gemini: [
    { value: "gemini-transcribe-live-1", label: "gemini-transcribe-live-1 (Live WS · EN/ZH)" },
    { value: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (REST Audio)" },
    { value: "gemini-3.6-flash", label: "gemini-3.6-flash (REST Audio)" },
  ],
};

export const TRIGGER_MODELS: Record<TriggerProvider, { value: string; label: string }[]> = {
  "openai-discourse": [
    { value: "gpt-6-luna", label: "gpt-6-luna (Discourse Concept Extractor · Recommended)" },
    { value: "gpt-5.4-nano", label: "gpt-5.4-nano (Discourse Concept Extractor · Fast)" },
    { value: "gpt-5.4-mini", label: "gpt-5.4-mini (Discourse Concept Extractor · Quality)" },
  ],
  "gemini-discourse": [
    { value: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (Discourse Concept Extractor)" },
    { value: "gemini-3.6-flash", label: "gemini-3.6-flash (Discourse Concept Extractor · Quality)" },
  ],
  "openai-decisions": [
    { value: "gpt-6-luna", label: "gpt-6-luna (Legacy Decisions API)" },
  ],
  "openai-responses": [
    { value: "gpt-5.4-nano", label: "gpt-5.4-nano (1-Pass Responses · Best)" },
    { value: "gpt-6-luna", label: "gpt-6-luna (1-Pass Responses · Fastest)" },
    { value: "gpt-5.4-mini", label: "gpt-5.4-mini (1-Pass Responses · Quality)" },
  ],
  "gemini-singlepass": [
    { value: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (1-Pass Stream)" },
    { value: "gemini-3.6-flash", label: "gemini-3.6-flash (1-Pass Stream)" },
    { value: "gemini-3.8-flash", label: "gemini-3.8-flash (1-Pass Quality)" },
  ],
  "glosstrigger-v2": [
    { value: "glosstrigger-v2-int8", label: "GlossTrigger-v2 Local ONNX ($0, ~10ms)" },
  ],
  openai: [
    { value: "gpt-6-luna", label: "gpt-6-luna (Fast · $0.10/1M)" },
    { value: "gpt-5.4-nano", label: "gpt-5.4-nano ($0.20/1M)" },
    { value: "gpt-5.4-mini", label: "gpt-5.4-mini" },
  ],
  gemini: [
    { value: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (Fast)" },
    { value: "gemini-3.6-flash", label: "gemini-3.6-flash" },
  ],
  mock: [{ value: "heuristic-demo", label: "Offline Heuristic Demo ($0)" }],
};

export const GLOSSER_MODELS: Record<GlosserProvider, { value: string; label: string }[]> = {
  gemini: [
    { value: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (Fastest SSE)" },
    { value: "gemini-3.6-flash", label: "gemini-3.6-flash (SSE)" },
    { value: "gemini-3.8-flash", label: "gemini-3.8-flash (Quality SSE)" },
  ],
  openai: [
    { value: "gpt-6-luna", label: "gpt-6-luna (Cheapest SSE · $0.10/1M)" },
    { value: "gpt-5.4-nano", label: "gpt-5.4-nano (Fast SSE)" },
    { value: "gpt-5.4-mini", label: "gpt-5.4-mini (Quality SSE)" },
  ],
  mock: [{ value: "offline-sse-demo", label: "Offline Demo Stream ($0)" }],
};

export const COMBO_PRESETS: ComboPreset[] = [
  {
    id: "gemini-live-discourse",
    name: "Gemini Live + Discourse Luna",
    tagline:
      "gemini-transcribe-live-1 WS (EN/ZH) + overlapping GPT-6 Luna structured concept extractor + bilingual SSE gloss",
    config: {
      asrProvider: "gemini",
      asrModel: "gemini-transcribe-live-1",
      triggerProvider: "openai-discourse",
      triggerModel: "gpt-6-luna",
      glosserProvider: "openai",
      glosserModel: "gpt-6-luna",
    },
  },
  {
    id: "openai-live-discourse",
    name: "OpenAI Live + Discourse Luna",
    tagline:
      "gpt-live-transcribe WS + overlapping GPT-6 Luna structured concept extractor + bilingual SSE gloss",
    config: {
      asrProvider: "openai",
      asrModel: "gpt-live-transcribe",
      triggerProvider: "openai-discourse",
      triggerModel: "gpt-6-luna",
      glosserProvider: "openai",
      glosserModel: "gpt-6-luna",
    },
  },
  {
    id: "gemini-all-discourse",
    name: "Gemini Live + Discourse Flash-Lite",
    tagline:
      "gemini-transcribe-live-1 WS + overlapping Gemini 3.5 Flash-Lite structured concept extractor + bilingual SSE gloss",
    config: {
      asrProvider: "gemini",
      asrModel: "gemini-transcribe-live-1",
      triggerProvider: "gemini-discourse",
      triggerModel: "gemini-3.5-flash-lite",
      glosserProvider: "gemini",
      glosserModel: "gemini-3.5-flash-lite",
    },
  },
  {
    id: "openai-responses-realtime",
    name: "OpenAI Responses (1-Pass)",
    tagline:
      "gpt-live-transcribe WS + stateful OpenAI /v1/responses (gpt-5.4-nano) extracting & streaming bilingual EN/ZH glosses in 1 call",
    config: {
      asrProvider: "openai",
      asrModel: "gpt-live-transcribe",
      triggerProvider: "openai-responses",
      triggerModel: "gpt-5.4-nano",
      glosserProvider: "openai",
      glosserModel: "gpt-5.4-nano",
    },
  },
  {
    id: "openai-live-hybrid",
    name: "Local ONNX + Luna",
    tagline: "gpt-live-transcribe WebSocket + Local GlossTrigger-v2 ($0) + gpt-6-luna SSE",
    config: {
      asrProvider: "openai",
      asrModel: "gpt-live-transcribe",
      triggerProvider: "glosstrigger-v2",
      triggerModel: "glosstrigger-v2-int8",
      glosserProvider: "openai",
      glosserModel: "gpt-6-luna",
    },
  },
  {
    id: "zero-key-demo",
    name: "Zero-Key Demo",
    tagline: "Live Talk Simulator + Local GlossTrigger-v2 + Offline Demo Glosser (no API keys)",
    config: {
      asrProvider: "simulator",
      asrModel: "builtin-talks",
      triggerProvider: "glosstrigger-v2",
      triggerModel: "glosstrigger-v2-int8",
      glosserProvider: "mock",
      glosserModel: "offline-sse-demo",
    },
  },
];

export type CatchSensitivityId = "broad" | "balanced" | "deep";

export const CATCH_SENSITIVITY_PRESETS: readonly {
  id: CatchSensitivityId;
  label: string;
  description: string;
  threshold: number;
}[] = [
  {
    id: "broad",
    label: "All",
    description: "Show every caught concept, domain term, acronym, idiom & ASR repair",
    threshold: 0.34,
  },
  {
    id: "balanced",
    label: "Core",
    description: "Skip basic L1 terms; keep core practitioner & domain concepts",
    threshold: 0.48,
  },
  {
    id: "deep",
    label: "Rare Only",
    description: "Hide everyday & intermediate terms; show only advanced L2+–L3 jargon",
    threshold: 0.58,
  },
] as const;

export function sensitivityFromThreshold(threshold: number): CatchSensitivityId {
  if (threshold < 0.44) return "broad";
  if (threshold < 0.55) return "balanced";
  return "deep";
}

export function levelFromThreshold(threshold: number): AudienceLevel {
  if (threshold < 0.46) return "L1";
  if (threshold < 0.57) return "L2";
  return "L3";
}

export function normalizePhraseKey(phrase: string): string {
  return phrase.trim().toLowerCase().replace(/\s+/g, " ");
}
