import { COMBO_PRESETS, type ApiKeys, type LangPref, type PipelineConfig } from "../types";

const KEYS_STORAGE = "glossstream_v2_api_keys";
const CONFIG_STORAGE = "glossstream_v2_pipeline_config";
const KNOWN_STORAGE = "glossstream_v2_known_terms";
const PREFS_STORAGE = "glossstream_v2_prefs";

export const DEFAULT_API_KEYS: ApiKeys = {
  openaiApiKey: "",
  geminiApiKey: "",
  openaiBaseUrl: "https://api.openai.com/v1",
  geminiBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
};

const ZERO_KEY_PRESET =
  COMBO_PRESETS.find((p) => p.id === "zero-key-demo")?.config ?? COMBO_PRESETS[COMBO_PRESETS.length - 1].config;

export const DEFAULT_PIPELINE_CONFIG: PipelineConfig = {
  ...ZERO_KEY_PRESET,
};

const DEPRECATED_GEMINI_MODEL_MAP: Record<string, string> = {
  "gemini-2.5-flash-lite": "gemini-3.5-flash-lite",
  "gemini-2.5-flash": "gemini-3.5-flash-lite",
  "gemini-2.5-pro": "gemini-3.5-flash",
};

export function migratePipelineConfig(cfg: PipelineConfig): PipelineConfig {
  return {
    ...cfg,
    asrModel:
      cfg.asrProvider === "gemini"
        ? (DEPRECATED_GEMINI_MODEL_MAP[cfg.asrModel] ?? cfg.asrModel)
        : cfg.asrModel,
    triggerModel:
      cfg.triggerProvider === "gemini"
        ? (DEPRECATED_GEMINI_MODEL_MAP[cfg.triggerModel] ?? cfg.triggerModel)
        : cfg.triggerModel,
    glosserModel:
      cfg.glosserProvider === "gemini"
        ? (DEPRECATED_GEMINI_MODEL_MAP[cfg.glosserModel] ?? cfg.glosserModel)
        : cfg.glosserModel,
  };
}

export function loadApiKeys(): ApiKeys {
  if (typeof window === "undefined") return { ...DEFAULT_API_KEYS };
  try {
    const raw = window.localStorage.getItem(KEYS_STORAGE);
    if (!raw) return { ...DEFAULT_API_KEYS };
    const parsed = JSON.parse(raw) as Partial<ApiKeys>;
    return { ...DEFAULT_API_KEYS, ...parsed };
  } catch {
    return { ...DEFAULT_API_KEYS };
  }
}

export function saveApiKeys(keys: ApiKeys): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEYS_STORAGE, JSON.stringify(keys));
  } catch {
    // ignore storage quota errors
  }
}

export function loadPipelineConfig(): PipelineConfig {
  if (typeof window === "undefined") return { ...DEFAULT_PIPELINE_CONFIG };
  try {
    const raw = window.localStorage.getItem(CONFIG_STORAGE);
    if (!raw) return { ...DEFAULT_PIPELINE_CONFIG };
    const parsed = JSON.parse(raw) as Partial<PipelineConfig>;
    return migratePipelineConfig({ ...DEFAULT_PIPELINE_CONFIG, ...parsed });
  } catch {
    return { ...DEFAULT_PIPELINE_CONFIG };
  }
}

export function savePipelineConfig(cfg: PipelineConfig): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CONFIG_STORAGE, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

export function loadKnownTerms(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KNOWN_STORAGE);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function saveKnownTerms(terms: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KNOWN_STORAGE, JSON.stringify(terms));
  } catch {
    // ignore
  }
}

export function loadPrefs(): { threshold: number; lang: LangPref } {
  if (typeof window === "undefined") return { threshold: 0.42, lang: "AUTO" };
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE);
    if (!raw) return { threshold: 0.42, lang: "AUTO" };
    const parsed = JSON.parse(raw) as { threshold?: number; lang?: LangPref };
    return {
      threshold: typeof parsed.threshold === "number" ? parsed.threshold : 0.42,
      lang: parsed.lang === "ZH" || parsed.lang === "EN" ? parsed.lang : "AUTO",
    };
  } catch {
    return { threshold: 0.42, lang: "AUTO" };
  }
}

export function savePrefs(prefs: { threshold: number; lang: LangPref }): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFS_STORAGE, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}
