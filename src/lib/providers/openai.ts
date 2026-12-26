import type { AudienceLevel, Domain, LangPref, ListenerCue, MetaPromptConfig, TriggerResult } from "../../types";
import {
  buildGlosserSystemPrompt,
  buildGlossUserPrompt,
  buildSinglePassSystemPrompt,
  buildSinglePassUserPrompt,
  buildTriggerSystemPrompt,
  consumeStreamingJsonObjects,
  parseCloudTriggerJson,
  parseGlossWithCue,
  parseSinglePassObject,
  type SinglePassGlossItem,
} from "./prompts";

export interface StreamGlossParams {
  /** Opt in to a single structured note + cue response for legacy phrase triggers. */
  includeCue?: boolean;
  preferredLang?: LangPref;
  promptOverride?: { system: string; user: string };
  phrase: string;
  context: string;
  recentContext?: string[];
  domain: Domain;
  level: AudienceLevel;
  lang: LangPref;
  metaPrompt?: MetaPromptConfig;
  model: string;
  apiKey: string;
  baseUrl?: string;
  signal?: AbortSignal;
  onToken: (delta: string, fullText: string) => void;
}

export interface StreamGlossResult {
  text: string;
  cue?: ListenerCue;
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

export function isOpenAIReasoningModel(model: string): boolean {
  return /^gpt-[5-9]|^o[1-9]/i.test(model);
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
  const isNextGenReasoning = isOpenAIReasoningModel(params.model);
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
    "Strictly English and Simplified Mandarin Chinese ONLY (never output Japanese hiragana/katakana or Korean). 简体中文与英文混合的技术与学术演讲，包含数学、统计、AI、金融与科学术语，例如：怎么说呢、标准差、微积分、回归分析、KV cache、quantization、yield curve、EBITDA、CRISPR。",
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
  metaPrompt?: MetaPromptConfig;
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
      { role: "system", content: buildTriggerSystemPrompt(params.metaPrompt) },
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
  const includeCue = Boolean(params.includeCue && !params.promptOverride);
  const base = normalizeBaseUrl(params.baseUrl);
  const headers = {
    ...buildAuthHeaders(params.apiKey, base),
    "Content-Type": "application/json",
  };

  const body = buildOpenAIChatBody({
    model: params.model,
    stream: true,
    jsonObject: includeCue,
    maxOutputTokens: 220,
    temperature: 0.2,
    messages: [
      { role: "system", content: params.promptOverride?.system ?? buildGlosserSystemPrompt(params.metaPrompt) },
      {
        role: "user",
        content: params.promptOverride?.user ?? buildGlossUserPrompt(params),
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
    buffer += done ? "\n" : dec.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const ev = parseOpenAISseLine(line);
      if (ev.inputTokens !== undefined) inputTokens = ev.inputTokens;
      if (ev.outputTokens !== undefined) outputTokens = ev.outputTokens;
      if (ev.delta) {
        if (!ttftMs) ttftMs = Number((performance.now() - t0).toFixed(1));
        fullText += ev.delta;
        if (!includeCue) params.onToken(ev.delta, fullText);
      }
      if (ev.done) break;
    }
    if (done) break;
  }

  const totalMs = Number((performance.now() - t0).toFixed(1));
  const note = includeCue ? parseGlossWithCue(fullText, params.lang) : { text: fullText.trim() };
  if (includeCue && !params.signal?.aborted) params.onToken(note.text, note.text);
  return {
    ...note,
    ttftMs: ttftMs || totalMs,
    totalMs,
    inputTokens: inputTokens || Math.ceil((params.context.length + params.phrase.length) / 3) + 140,
    outputTokens: outputTokens || Math.max(12, Math.ceil(fullText.length / 3)),
  };
}

// =============================================================================
// SINGLE-PASS OPENAI RESPONSES API (/v1/responses, stateful previous_response_id)
// =============================================================================
export interface SinglePassParams {
  utterance: string;
  recentContext?: string[];
  skipTerms?: string[];
  level: AudienceLevel;
  lang: LangPref;
  metaPrompt?: MetaPromptConfig;
  model: string;
  apiKey: string;
  baseUrl?: string;
  previousResponseId?: string | null;
  signal?: AbortSignal;
  onDomain?: (domain: Domain) => void;
  onItem?: (item: SinglePassGlossItem, meta: { ttftMs: number; elapsedMs: number }) => void;
}

export interface SinglePassResult {
  responseId?: string;
  domain: Domain;
  items: SinglePassGlossItem[];
  ttftMs: number;
  totalMs: number;
  inputTokens: number;
  outputTokens: number;
}

/** Pure SSE line parser for OpenAI Responses API (/v1/responses stream=true). */
export function parseOpenAIResponsesSseLine(line: string): {
  delta?: string;
  responseId?: string;
  done?: boolean;
  inputTokens?: number;
  outputTokens?: number;
  errorMessage?: string;
} {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return {};
  const payload = trimmed.slice(5).trim();
  if (!payload || payload === "[DONE]") return { done: payload === "[DONE]" };
  try {
    const obj = JSON.parse(payload) as {
      type?: string;
      delta?: string;
      response?: {
        id?: string;
        usage?: { input_tokens?: number; output_tokens?: number };
        error?: { message?: string };
      };
      error?: { message?: string };
    };
    if (obj.type === "response.output_text.delta" && typeof obj.delta === "string") {
      return { delta: obj.delta };
    }
    if (obj.type === "response.created" && obj.response?.id) {
      return { responseId: obj.response.id };
    }
    if (obj.type === "response.completed") {
      return {
        done: true,
        responseId: obj.response?.id,
        inputTokens: obj.response?.usage?.input_tokens,
        outputTokens: obj.response?.usage?.output_tokens,
      };
    }
    if (obj.type === "response.failed" || obj.type === "error") {
      return {
        done: true,
        errorMessage: obj.response?.error?.message || obj.error?.message || "OpenAI Responses stream failed",
      };
    }
    return {};
  } catch {
    return {};
  }
}

export function buildOpenAIResponsesBody(params: {
  model: string;
  instructions: string;
  input: string;
  maxOutputTokens: number;
  previousResponseId?: string | null;
}): Record<string, unknown> {
  const isNextGenReasoning = /^gpt-[5-9]|^o[1-9]/i.test(params.model);
  const body: Record<string, unknown> = {
    model: params.model,
    instructions: params.instructions,
    input: params.input,
    stream: true,
    store: true,
    max_output_tokens: params.maxOutputTokens,
  };
  if (params.previousResponseId) {
    body.previous_response_id = params.previousResponseId;
  }
  if (isNextGenReasoning) {
    if (/^gpt-[5-9]/i.test(params.model)) {
      body.reasoning = { effort: "none" };
    }
  } else {
    body.temperature = 0.1;
  }
  return body;
}

export async function streamSinglePassOpenAIResponses(
  params: SinglePassParams,
): Promise<SinglePassResult> {
  const t0 = performance.now();
  const base = normalizeBaseUrl(params.baseUrl);
  const headers = {
    ...buildAuthHeaders(params.apiKey, base),
    "Content-Type": "application/json",
  };

  const makeRequest = async (prevId: string | null | undefined) => {
    const input = buildSinglePassUserPrompt({
      utterance: params.utterance,
      // When chaining via previous_response_id, OpenAI already has prior turns; include recentContext only on fresh threads
      recentContext: prevId ? undefined : params.recentContext,
      skipTerms: params.skipTerms,
      level: params.level,
      lang: params.lang,
    });
    const body = buildOpenAIResponsesBody({
      model: params.model,
      instructions: buildSinglePassSystemPrompt(params.metaPrompt),
      input,
      maxOutputTokens: 520,
      previousResponseId: prevId,
    });
    return fetch(`${base}/responses`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: params.signal,
    });
  };

  let res = await makeRequest(params.previousResponseId);
  if (!res.ok && params.previousResponseId && (res.status === 400 || res.status === 404)) {
    // Graceful recovery if a chained previous_response_id expired or mismatched
    res = await makeRequest(null);
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`OpenAI Responses ${res.status}: ${errText.slice(0, 240)}`);
  }
  if (!res.body) throw new Error("OpenAI Responses returned empty body");

  const reader = res.body.getReader();
  const dec = new TextDecoder("utf-8");
  let sseBuf = "";
  let textBuf = "";
  let rawOutputLen = 0;
  let responseId: string | undefined;
  let domain: Domain = "tech";
  let ttftMs = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  const occupied: [number, number][] = [];
  const items: SinglePassGlossItem[] = [];

  const handleObjects = (objs: Record<string, unknown>[]) => {
    const nowMs = Number((performance.now() - t0).toFixed(1));
    for (const obj of objs) {
      const parsed = parseSinglePassObject(
        obj, params.utterance, occupied, params.lang, !items.some((item) => item.cue),
      );
      if (parsed.domain) {
        domain = parsed.domain;
        params.onDomain?.(domain);
      }
      if (parsed.item) {
        items.push(parsed.item);
        params.onItem?.(parsed.item, {
          ttftMs: ttftMs || nowMs,
          elapsedMs: nowMs,
        });
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    sseBuf += dec.decode(value, { stream: true });
    const lines = sseBuf.split("\n");
    sseBuf = lines.pop() ?? "";
    for (const line of lines) {
      const ev = parseOpenAIResponsesSseLine(line);
      if (ev.errorMessage) throw new Error(ev.errorMessage);
      if (ev.responseId) responseId = ev.responseId;
      if (ev.inputTokens !== undefined) inputTokens = ev.inputTokens;
      if (ev.outputTokens !== undefined) outputTokens = ev.outputTokens;
      if (ev.delta) {
        if (!ttftMs) ttftMs = Number((performance.now() - t0).toFixed(1));
        rawOutputLen += ev.delta.length;
        textBuf += ev.delta;
        const { objects, remainder } = consumeStreamingJsonObjects(textBuf);
        textBuf = remainder;
        if (objects.length > 0) handleObjects(objects);
      }
    }
  }

  // Flush any trailing SSE line / buffered JSON
  if (sseBuf.trim()) {
    const ev = parseOpenAIResponsesSseLine(sseBuf);
    if (ev.responseId) responseId = ev.responseId;
    if (ev.inputTokens !== undefined) inputTokens = ev.inputTokens;
    if (ev.outputTokens !== undefined) outputTokens = ev.outputTokens;
    if (ev.delta) textBuf += ev.delta;
  }
  if (textBuf.trim()) {
    const { objects } = consumeStreamingJsonObjects(textBuf);
    if (objects.length > 0) handleObjects(objects);
  }

  const totalMs = Number((performance.now() - t0).toFixed(1));
  return {
    responseId,
    domain,
    items,
    ttftMs: ttftMs || totalMs,
    totalMs,
    inputTokens: inputTokens || Math.ceil(params.utterance.length / 3) + 220,
    outputTokens: outputTokens || Math.max(8, Math.ceil(rawOutputLen / 3)),
  };
}
