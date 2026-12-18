export type Domain = "tech" | "finance" | "science" | "business" | "everyday";
export type AudienceLevel = "L1" | "L2" | "L3";
export type LangPref = "AUTO" | "ZH" | "EN";

export type AsrProvider = "simulator" | "webspeech" | "openai" | "gemini";
export type TriggerProvider =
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
  /** Optional corrected canonical term when `phrase` came from an ASR homophone/typo (e.g. 危机分 → 微积分). */
  canonicalPhrase?: string;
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
    { value: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (Fast Audio)" },
    { value: "gemini-3.6-flash", label: "gemini-3.6-flash (Audio)" },
  ],
};

export const TRIGGER_MODELS: Record<TriggerProvider, { value: string; label: string }[]> = {
  "openai-decisions": [
    { value: "gpt-6-luna", label: "gpt-6-luna (Decisions API · 0 out tok)" },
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
    id: "openai-decisions-luna",
    name: "Decisions + Luna (3-Stage)",
    tagline:
      "gpt-live-transcribe WS + OpenAI /v1/decisions (gpt-6-luna, 0 output tokens) + gpt-6-luna bilingual SSE glosser",
    config: {
      asrProvider: "openai",
      asrModel: "gpt-live-transcribe",
      triggerProvider: "openai-decisions",
      triggerModel: "gpt-6-luna",
      glosserProvider: "openai",
      glosserModel: "gpt-6-luna",
    },
  },
  {
    id: "openai-decisions-gemini",
    name: "Decisions + Gemini (3-Stage)",
    tagline:
      "gpt-live-transcribe WS + OpenAI /v1/decisions (gpt-6-luna, 0 output tokens) + Gemini 3.5 Flash-Lite bilingual SSE glosser",
    config: {
      asrProvider: "openai",
      asrModel: "gpt-live-transcribe",
      triggerProvider: "openai-decisions",
      triggerModel: "gpt-6-luna",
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
    id: "gemini-singlepass-realtime",
    name: "Gemini (1-Pass)",
    tagline:
      "Web Speech ($0) + Gemini 3.5 Flash-Lite single-pass streaming extract + bilingual EN/ZH gloss",
    config: {
      asrProvider: "webspeech",
      asrModel: "zh-CN",
      triggerProvider: "gemini-singlepass",
      triggerModel: "gemini-3.5-flash-lite",
      glosserProvider: "gemini",
      glosserModel: "gemini-3.5-flash-lite",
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

export function levelFromThreshold(threshold: number): AudienceLevel {
  if (threshold < 0.48) return "L1";
  if (threshold < 0.66) return "L2";
  return "L3";
}

export function normalizePhraseKey(phrase: string): string {
  return phrase.trim().toLowerCase().replace(/\s+/g, " ");
}
