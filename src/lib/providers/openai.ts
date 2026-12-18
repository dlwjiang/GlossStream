import type { AudienceLevel, Domain, LangPref, TriggerResult } from "../../types";
import {
  buildGlossUserPrompt,
  GLOSSER_SYSTEM_PROMPT,
  parseCloudTriggerJson,
  TRIGGER_SYSTEM_PROMPT,
} from "./prompts";

export interface StreamGlossParams {
  phrase: string;
  context: string;
  domain: Domain;
  level: AudienceLevel;
  lang: LangPref;
  model: string;
  apiKey: string;
  baseUrl?: string;
  signal?: AbortSignal;
  onToken: (delta: string, fullText: string) => void;
}

export interface StreamGlossResult {
  text: string;
  ttftMs: number;
  totalMs: number;
  inputTokens: number;
  outputTokens: number;
}

function normalizeBaseUrl(baseUrl?: string): string {
  const b = (baseUrl || "https://api.openai.com/v1").trim().replace(/\/+$/, "");
  return b;
}

function buildAuthHeaders(apiKey: string, baseUrl: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  } else if (baseUrl.includes("api.openai.com")) {
    throw new Error("OpenAI API key required (open API Keys to add your key or use Zero-Key Demo).");
  }
  return headers;
}

/** Pure SSE line parser for OpenAI Chat Completions stream chunks (unit-tested). */
export function parseOpenAISseLine(line: string): {
  delta?: string;
  done?: boolean;
  inputTokens?: number;
  outputTokens?: number;
} {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return {};
  const payload = trimmed.slice(5).trim();
  if (payload === "[DONE]") return { done: true };
  try {
    const obj = JSON.parse(payload) as {
      choices?: { delta?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const delta = obj.choices?.[0]?.delta?.content;
    const inputTokens = obj.usage?.prompt_tokens;
    const outputTokens = obj.usage?.completion_tokens;
    return {
      delta: typeof delta === "string" && delta.length > 0 ? delta : undefined,
      inputTokens,
      outputTokens,
    };
  } catch {
    return {};
  }
}

/**
 * Build a Chat Completions request body that stays fast & valid across GPT-6 / GPT-5.4 / o-series
 * (which require `max_completion_tokens`, default to reasoning unless `reasoning_effort: "none"`,
 * and reject custom `temperature`) as well as older OpenAI-compatible models.
 */
export function buildOpenAIChatBody(params: {
  model: string;
  messages: { role: "system" | "user" | "assistant"; content: string }[];
  stream?: boolean;
  jsonObject?: boolean;
  maxOutputTokens: number;
  temperature?: number;
}): Record<string, unknown> {
  const isNextGenReasoning = /^gpt-[5-9]|^o[1-9]/i.test(params.model);
  const body: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
  };
  if (params.stream) {
    body.stream = true;
    body.stream_options = { include_usage: true };
  }
  if (params.jsonObject) {
    body.response_format = { type: "json_object" };
  }
  if (isNextGenReasoning) {
    // Disable thinking tokens so gpt-6-luna / gpt-5.4-nano stream the first token immediately
    if (/^gpt-[5-9]/i.test(params.model)) {
      body.reasoning_effort = "none";
    }
    body.max_completion_tokens = params.maxOutputTokens;
  } else {
    body.max_tokens = params.maxOutputTokens;
    if (params.temperature !== undefined) {
      body.temperature = params.temperature;
    }
  }
  return body;
}

export async function transcribeOpenAI(params: {
  audioBlob: Blob;
  filename?: string;
  model: string;
  apiKey: string;
  baseUrl?: string;
  signal?: AbortSignal;
}): Promise<{ text: string; latencyMs: number }> {
  const t0 = performance.now();
  const base = normalizeBaseUrl(params.baseUrl);
  const headers = buildAuthHeaders(params.apiKey, base);

  // `gpt-live-transcribe` is WebSocket-only; use `gpt-transcribe` for REST chunks / uploaded files.
  const restModel = params.model === "gpt-live-transcribe" ? "gpt-transcribe" : params.model;

  const form = new FormData();
  form.append("file", params.audioBlob, params.filename ?? "chunk.wav");
  form.append("model", restModel);
  form.append(
    "prompt",
    "Bilingual Mandarin Chinese and English technical talk with code-switching (e.g. KV cache, INT4, FlashAttention, yield curve, EBITDA, CRISPR).",
  );

  const res = await fetch(`${base}/audio/transcriptions`, {
    method: "POST",
    headers,
    body: form,
    signal: params.signal,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`OpenAI Transcribe ${res.status}: ${errText.slice(0, 220)}`);
  }
  const data = (await res.json()) as { text?: string };
  return {
    text: (data.text ?? "").trim(),
    latencyMs: Number((performance.now() - t0).toFixed(1)),
  };
}

export async function extractTermsOpenAI(params: {
  text: string;
  model: string;
  apiKey: string;
  baseUrl?: string;
  signal?: AbortSignal;
}): Promise<TriggerResult> {
  const t0 = performance.now();
  const base = normalizeBaseUrl(params.baseUrl);
  const headers = {
    ...buildAuthHeaders(params.apiKey, base),
    "Content-Type": "application/json",
  };

  const body = buildOpenAIChatBody({
    model: params.model,
    jsonObject: true,
    maxOutputTokens: 260,
    temperature: 0,
    messages: [
      { role: "system", content: TRIGGER_SYSTEM_PROMPT },
      { role: "user", content: params.text },
    ],
  });

  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: params.signal,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`OpenAI Trigger ${res.status}: ${errText.slice(0, 220)}`);
  }
  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const content = data.choices?.[0]?.message?.content ?? "{}";
  const parsed = parseCloudTriggerJson(content, params.text);
  return {
    spans: parsed.spans,
    domain: parsed.domain,
    latencyMs: Number((performance.now() - t0).toFixed(1)),
    provider: "openai",
    model: params.model,
    inputTokens: data.usage?.prompt_tokens ?? Math.ceil(params.text.length / 3) + 120,
    outputTokens: data.usage?.completion_tokens ?? Math.ceil(content.length / 4),
    savedCloudCall: false,
  };
}

export async function streamGlossOpenAI(params: StreamGlossParams): Promise<StreamGlossResult> {
  const t0 = performance.now();
  const base = normalizeBaseUrl(params.baseUrl);
  const headers = {
    ...buildAuthHeaders(params.apiKey, base),
    "Content-Type": "application/json",
  };

  const body = buildOpenAIChatBody({
    model: params.model,
    stream: true,
    maxOutputTokens: 140,
    temperature: 0.2,
    messages: [
      { role: "system", content: GLOSSER_SYSTEM_PROMPT },
      {
        role: "user",
        content: buildGlossUserPrompt({
          phrase: params.phrase,
          context: params.context,
          domain: params.domain,
          level: params.level,
          lang: params.lang,
        }),
      },
    ],
  });

  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: params.signal,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`OpenAI Stream ${res.status}: ${errText.slice(0, 220)}`);
  }
  if (!res.body) throw new Error("OpenAI stream returned empty body");

  const reader = res.body.getReader();
  const dec = new TextDecoder("utf-8");
  let buffer = "";
  let fullText = "";
  let ttftMs = 0;
  let inputTokens = 0;
  let outputTokens = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += dec.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const ev = parseOpenAISseLine(line);
      if (ev.inputTokens !== undefined) inputTokens = ev.inputTokens;
      if (ev.outputTokens !== undefined) outputTokens = ev.outputTokens;
      if (ev.delta) {
        if (!ttftMs) ttftMs = Number((performance.now() - t0).toFixed(1));
        fullText += ev.delta;
        params.onToken(ev.delta, fullText);
      }
      if (ev.done) break;
    }
  }

  const totalMs = Number((performance.now() - t0).toFixed(1));
  return {
    text: fullText.trim(),
    ttftMs: ttftMs || totalMs,
    totalMs,
    inputTokens: inputTokens || Math.ceil((params.context.length + params.phrase.length) / 3) + 140,
    outputTokens: outputTokens || Math.max(12, Math.ceil(fullText.length / 3)),
  };
}
