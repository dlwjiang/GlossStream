export type Domain = "tech" | "finance" | "science" | "business" | "everyday";
export type AudienceLevel = "L1" | "L2" | "L3";
export type LangPref = "AUTO" | "ZH" | "EN";

export type AsrProvider = "simulator" | "webspeech" | "openai" | "gemini";
export type TriggerProvider = "glosstrigger-v2" | "openai" | "gemini" | "mock";
export type GlosserProvider = "gemini" | "openai" | "mock";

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
  domain: Domain;
  spans: ScoredSpan[];
  createdAt: number;
  asrLatencyMs?: number;
  triggerLatencyMs?: number;
  triggerProvider?: TriggerProvider;
}

export interface GlossEntry {
  id: string;
  key: string;
  phrase: string;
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
    { value: "zh-CN", label: "Web Speech (zh-CN / Mixed)" },
    { value: "en-US", label: "Web Speech (en-US)" },
  ],
  openai: [
    { value: "gpt-4o-mini-transcribe", label: "gpt-4o-mini-transcribe ($0.003/min)" },
    { value: "gpt-4o-transcribe", label: "gpt-4o-transcribe ($0.006/min)" },
    { value: "whisper-1", label: "whisper-1 ($0.006/min)" },
  ],
  gemini: [
    { value: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (Fast Audio)" },
    { value: "gemini-3.5-flash", label: "gemini-3.5-flash (Audio)" },
  ],
};

export const TRIGGER_MODELS: Record<TriggerProvider, { value: string; label: string }[]> = {
  "glosstrigger-v2": [
    { value: "glosstrigger-v2-int8", label: "GlossTrigger-v2 Local ONNX ($0, ~10ms)" },
  ],
  openai: [
    { value: "gpt-4.1-nano", label: "gpt-4.1-nano" },
    { value: "gpt-4.1-mini", label: "gpt-4.1-mini" },
    { value: "gpt-4o-mini", label: "gpt-4o-mini" },
  ],
  gemini: [
    { value: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite" },
    { value: "gemini-3.5-flash", label: "gemini-3.5-flash" },
  ],
  mock: [{ value: "heuristic-demo", label: "Offline Heuristic Demo ($0)" }],
};

export const GLOSSER_MODELS: Record<GlosserProvider, { value: string; label: string }[]> = {
  gemini: [
    { value: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (Fast SSE)" },
    { value: "gemini-3.5-flash", label: "gemini-3.5-flash (SSE)" },
    { value: "gemini-3-flash-preview", label: "gemini-3-flash-preview (SSE)" },
  ],
  openai: [
    { value: "gpt-4.1-nano", label: "gpt-4.1-nano (Fast SSE)" },
    { value: "gpt-4.1-mini", label: "gpt-4.1-mini (SSE)" },
    { value: "gpt-4o-mini", label: "gpt-4o-mini (SSE)" },
    { value: "gpt-5-mini", label: "gpt-5-mini (SSE)" },
  ],
  mock: [{ value: "offline-sse-demo", label: "Offline Demo Stream ($0)" }],
};

export const COMBO_PRESETS: ComboPreset[] = [
  {
    id: "recommended-realtime",
    name: "Fast Live Mic (Hybrid)",
    tagline: "Web Speech (~150ms interim) + Local GlossTrigger-v2 ($0) + Gemini 3.5 Flash-Lite SSE",
    config: {
      asrProvider: "webspeech",
      asrModel: "zh-CN",
      triggerProvider: "glosstrigger-v2",
      triggerModel: "glosstrigger-v2-int8",
      glosserProvider: "gemini",
      glosserModel: "gemini-3.5-flash-lite",
    },
  },
  {
    id: "recommended-hybrid",
    name: "OpenAI Audio + Gemini",
    tagline: "OpenAI Transcribe + Local GlossTrigger-v2 ($0) + Gemini 3.5 Flash-Lite SSE",
    config: {
      asrProvider: "openai",
      asrModel: "gpt-4o-mini-transcribe",
      triggerProvider: "glosstrigger-v2",
      triggerModel: "glosstrigger-v2-int8",
      glosserProvider: "gemini",
      glosserModel: "gemini-3.5-flash-lite",
    },
  },
  {
    id: "all-openai-hybrid",
    name: "All-OpenAI Hybrid",
    tagline: "Web Speech + Local GlossTrigger-v2 ($0) + OpenAI 4.1-nano SSE",
    config: {
      asrProvider: "webspeech",
      asrModel: "zh-CN",
      triggerProvider: "glosstrigger-v2",
      triggerModel: "glosstrigger-v2-int8",
      glosserProvider: "openai",
      glosserModel: "gpt-4.1-nano",
    },
  },
  {
    id: "pure-gemini-ab",
    name: "Pure Gemini A/B",
    tagline: "Gemini Audio + Gemini Trigger + Gemini 3.5 Flash-Lite (compare vs local trigger)",
    config: {
      asrProvider: "gemini",
      asrModel: "gemini-3.5-flash-lite",
      triggerProvider: "gemini",
      triggerModel: "gemini-3.5-flash-lite",
      glosserProvider: "gemini",
      glosserModel: "gemini-3.5-flash-lite",
    },
  },
  {
    id: "pure-openai-ab",
    name: "Pure OpenAI A/B",
    tagline: "OpenAI Transcribe + OpenAI Trigger + OpenAI 4.1-mini (full cloud baseline)",
    config: {
      asrProvider: "openai",
      asrModel: "gpt-4o-mini-transcribe",
      triggerProvider: "openai",
      triggerModel: "gpt-4.1-nano",
      glosserProvider: "openai",
      glosserModel: "gpt-4.1-mini",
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

export function levelFromThreshold(threshold: number): AudienceLevel {
  if (threshold < 0.48) return "L1";
  if (threshold < 0.66) return "L2";
  return "L3";
}

export function normalizePhraseKey(phrase: string): string {
  return phrase.trim().toLowerCase().replace(/\s+/g, " ");
}
