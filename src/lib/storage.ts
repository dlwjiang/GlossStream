import {
  ASR_MODELS,
  COMBO_PRESETS,
  DEFAULT_META_PROMPT,
  GLOSSER_MODELS,
  META_PROMPT_PRESETS,
  TRIGGER_MODELS,
  type ApiKeys,
  type AudienceLevel,
  type CueFrequency,
  type GlossModeId,
  type LangPref,
  type ListeningView,
  type MetaPromptConfig,
  type PipelineConfig,
} from "../types";

const KEYS_STORAGE = "glossstream_v2_api_keys";
const CONFIG_STORAGE = "glossstream_v2_pipeline_config";
const KNOWN_STORAGE = "glossstream_v2_known_terms";
const PREFS_STORAGE = "glossstream_v2_prefs";
const META_PROMPT_STORAGE = "glossstream_v2_meta_prompt";
const CURRENT_CONFIG_VERSION = 3;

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
  "gemini-2.5-pro": "gemini-3.6-flash",
  "gemini-3.5-flash": "gemini-3.6-flash",
  "gemini-3-flash-preview": "gemini-3.6-flash",
};

const DEPRECATED_OPENAI_ASR_MAP: Record<string, string> = {
  "gpt-4o-mini-transcribe": "gpt-live-transcribe",
  "gpt-4o-transcribe": "gpt-live-transcribe",
  "whisper-1": "gpt-transcribe",
};

const DEPRECATED_OPENAI_TEXT_MAP: Record<string, string> = {
  "gpt-4.1-nano": "gpt-6-luna",
  "gpt-4o-mini": "gpt-6-luna",
  "gpt-4.1-mini": "gpt-5.4-nano",
  "gpt-5-mini": "gpt-5.4-mini",
};

export function migratePipelineConfig(
  cfg: PipelineConfig,
  configVersion?: number,
): PipelineConfig {
  const asrProvider = cfg.asrProvider in ASR_MODELS ? cfg.asrProvider : DEFAULT_PIPELINE_CONFIG.asrProvider;
  let triggerProvider =
    cfg.triggerProvider in TRIGGER_MODELS
      ? cfg.triggerProvider
      : DEFAULT_PIPELINE_CONFIG.triggerProvider;
  let glosserProvider =
    cfg.glosserProvider in GLOSSER_MODELS
      ? cfg.glosserProvider
      : DEFAULT_PIPELINE_CONFIG.glosserProvider;

  // v3 migration (Architecture E): upgrade browsers still holding a pre-Architecture-E
  // saved legacy trigger (rolling-slice single-pass / responses / decisions) to the new
  // overlapping Discourse Concept Extractor once. Subsequent deliberate user picks are preserved.
  if ((configVersion ?? 1) < CURRENT_CONFIG_VERSION) {
    if (
      triggerProvider === "openai-responses" ||
      triggerProvider === "openai-decisions" ||
      triggerProvider === "openai"
    ) {
      triggerProvider = "openai-discourse";
      if (glosserProvider === "mock") glosserProvider = "openai";
    } else if (triggerProvider === "gemini-singlepass" || triggerProvider === "gemini") {
      triggerProvider = "gemini-discourse";
      if (glosserProvider === "mock") glosserProvider = "gemini";
    }
  }

  const mappedAsrModel =
    asrProvider === "gemini"
      ? (DEPRECATED_GEMINI_MODEL_MAP[cfg.asrModel] ?? cfg.asrModel)
      : asrProvider === "openai"
        ? (DEPRECATED_OPENAI_ASR_MAP[cfg.asrModel] ?? cfg.asrModel)
        : cfg.asrModel;

  const mappedTriggerModel =
    triggerProvider === "gemini" ||
    triggerProvider === "gemini-singlepass" ||
    triggerProvider === "gemini-discourse"
      ? (DEPRECATED_GEMINI_MODEL_MAP[cfg.triggerModel] ?? cfg.triggerModel)
      : triggerProvider === "openai" ||
          triggerProvider === "openai-responses" ||
          triggerProvider === "openai-decisions" ||
          triggerProvider === "openai-discourse"
        ? (DEPRECATED_OPENAI_TEXT_MAP[cfg.triggerModel] ?? cfg.triggerModel)
        : cfg.triggerModel;

  const mappedGlosserModel =
    glosserProvider === "gemini"
      ? (DEPRECATED_GEMINI_MODEL_MAP[cfg.glosserModel] ?? cfg.glosserModel)
      : glosserProvider === "openai"
        ? (DEPRECATED_OPENAI_TEXT_MAP[cfg.glosserModel] ?? cfg.glosserModel)
        : cfg.glosserModel;

  const asrModel = ASR_MODELS[asrProvider].some((m) => m.value === mappedAsrModel)
    ? mappedAsrModel
    : ASR_MODELS[asrProvider][0].value;
  const triggerModel = TRIGGER_MODELS[triggerProvider].some((m) => m.value === mappedTriggerModel)
    ? mappedTriggerModel
    : TRIGGER_MODELS[triggerProvider][0].value;
  const glosserModel = GLOSSER_MODELS[glosserProvider].some((m) => m.value === mappedGlosserModel)
    ? mappedGlosserModel
    : GLOSSER_MODELS[glosserProvider][0].value;

  return {
    asrProvider,
    asrModel,
    triggerProvider,
    triggerModel,
    glosserProvider,
    glosserModel,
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
    const parsed = JSON.parse(raw) as Partial<PipelineConfig> & { configVersion?: number };
    const migrated = migratePipelineConfig(
      { ...DEFAULT_PIPELINE_CONFIG, ...parsed },
      parsed.configVersion,
    );
    if ((parsed.configVersion ?? 1) < CURRENT_CONFIG_VERSION) {
      savePipelineConfig(migrated);
    }
    return migrated;
  } catch {
    return { ...DEFAULT_PIPELINE_CONFIG };
  }
}

export function savePipelineConfig(cfg: PipelineConfig): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      CONFIG_STORAGE,
      JSON.stringify({ ...cfg, configVersion: CURRENT_CONFIG_VERSION }),
    );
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

export function migrateStoredThreshold(threshold: unknown, prefsVersion?: number): number {
  if (typeof threshold !== "number" || !Number.isFinite(threshold)) return 0.34;
  // v2 migration: rescue users stuck on the old 0.42 default OR the misleading "Deep" (0.68)
  // button that silently hid ~95% of gpt-6-luna L1/L2 concepts (depths 0.44–0.62).
  if ((prefsVersion ?? 1) < 2) {
    if (Math.abs(threshold - 0.42) < 0.005 || threshold >= 0.65) {
      return 0.34;
    }
    if (Math.abs(threshold - 0.5) < 0.005) {
      return 0.48;
    }
  }
  return threshold;
}

interface ListeningPreferences {
  view: ListeningView;
  frequency: CueFrequency;
  level: AudienceLevel;
  lang: LangPref;
}

export function parseListeningPreferences(raw: unknown): ListeningPreferences {
  const data = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const { frequency, level, lang } = data;
  const prior = migrateStoredThreshold(data.threshold, typeof data.v === "number" ? data.v : undefined);
  return {
    // Keep an explicit opt-out quiet when upgrading from the cue-only view.
    view: data.view === "focus" || (data.view !== "cards" && frequency === "off") ? "focus" : "cards",
    frequency: frequency === "off" || frequency === "frequent" || frequency === "essential" || frequency === "balanced"
      ? frequency : prior >= 0.55 ? "essential" : "balanced",
    level: level === "L2" || level === "L3" ? level : "L1",
    lang: lang === "ZH" || lang === "EN" ? lang : "AUTO",
  };
}

export function loadPrefs(): ListeningPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE);
    return parseListeningPreferences(raw ? JSON.parse(raw) : null);
  } catch {
    return parseListeningPreferences(null);
  }
}

export function savePrefs(prefs: ListeningPreferences): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFS_STORAGE, JSON.stringify({ v: 4, ...prefs }));
  } catch {
    // Continue with in-memory preferences if storage is unavailable.
  }
}

export function loadMetaPrompt(): MetaPromptConfig {
  if (typeof window === "undefined") return { ...DEFAULT_META_PROMPT };
  try {
    const raw = window.localStorage.getItem(META_PROMPT_STORAGE);
    if (!raw) return { ...DEFAULT_META_PROMPT };
    const parsed = JSON.parse(raw) as Partial<MetaPromptConfig>;
    const validMode = META_PROMPT_PRESETS.some((p) => p.id === parsed.modeId)
      ? (parsed.modeId as GlossModeId)
      : DEFAULT_META_PROMPT.modeId;
    return {
      modeId: validMode,
      customPrompt: typeof parsed.customPrompt === "string" ? parsed.customPrompt : "",
    };
  } catch {
    return { ...DEFAULT_META_PROMPT };
  }
}

export function saveMetaPrompt(meta: MetaPromptConfig): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(META_PROMPT_STORAGE, JSON.stringify(meta));
  } catch {
    // ignore
  }
}
