import type { Domain, MetaPromptConfig, TriggerResult } from "../../types";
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
import type { SinglePassParams, SinglePassResult, StreamGlossParams, StreamGlossResult } from "./openai";

function normalizeGeminiBase(baseUrl?: string): string {
  return (baseUrl || "https://generativelanguage.googleapis.com/v1beta").trim().replace(/\/+$/, "");
}

function buildGeminiUrl(baseUrl: string, path: string, apiKey: string, extraQuery = ""): string {
  const key = apiKey.trim();
  if (!key && baseUrl.includes("googleapis.com")) {
    throw new Error("Gemini API key required (open API Keys to add your key or use Zero-Key Demo).");
  }
  const params = new URLSearchParams(extraQuery);
  if (key) params.set("key", key);
  const qs = params.toString();
  return `${baseUrl}${path}${qs ? `?${qs}` : ""}`;
}

function buildGeminiGenerationConfig(
  model: string,
  opts: { maxOutputTokens: number; temperature?: number; responseMimeType?: string },
): Record<string, unknown> {
  const cfg: Record<string, unknown> = {
    maxOutputTokens: opts.maxOutputTokens,
  };
  if (opts.responseMimeType) cfg.responseMimeType = opts.responseMimeType;
  // Gemini 3 / 3.5 Flash-Lite: force MINIMAL thinking for lowest TTFT and avoid unsupported custom temperature
  if (model.startsWith("gemini-3")) {
    cfg.thinkingConfig = { thinkingLevel: "MINIMAL" };
  } else if (opts.temperature !== undefined) {
    cfg.temperature = opts.temperature;
  }
  return cfg;
}

/** Pure SSE line parser for Gemini streamGenerateContent?alt=sse chunks (unit-tested). */
export function parseGeminiSseLine(line: string): {
  delta?: string;
  inputTokens?: number;
  outputTokens?: number;
} {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return {};
  const payload = trimmed.slice(5).trim();
  if (!payload || payload === "[DONE]") return {};
  try {
    const obj = JSON.parse(payload) as {
      candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const parts = obj.candidates?.[0]?.content?.parts ?? [];
    const delta = parts
      .filter((p) => !p.thought)
      .map((p) => p.text ?? "")
      .join("");
    return {
      delta: delta.length > 0 ? delta : undefined,
      inputTokens: obj.usageMetadata?.promptTokenCount,
      outputTokens: obj.usageMetadata?.candidatesTokenCount,
    };
  } catch {
    return {};
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    binary += String.fromCharCode(...buf.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function transcribeGemini(params: {
  audioBlob: Blob;
  mimeType?: string;
  model: string;
  apiKey: string;
  baseUrl?: string;
  signal?: AbortSignal;
}): Promise<{ text: string; latencyMs: number; inputTokens?: number; outputTokens?: number }> {
  const t0 = performance.now();
  const base = normalizeGeminiBase(params.baseUrl);
  const url = buildGeminiUrl(base, `/models/${encodeURIComponent(params.model)}:generateContent`, params.apiKey);
  const audioB64 = await blobToBase64(params.audioBlob);

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: params.signal,
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            {
              text: "Transcribe this spoken audio verbatim in English and Simplified Mandarin Chinese ONLY (never output Japanese hiragana/katakana, Korean, or other scripts). Preserve exact EN/ZH code-switching and technical terms (e.g. KV cache, INT4, FlashAttention, yield curve, 怎么说呢). Output ONLY the transcript text with natural punctuation, or empty string if silent.",
            },
            {
              inlineData: {
                mimeType: params.mimeType || params.audioBlob.type || "audio/wav",
                data: audioB64,
              },
            },
          ],
        },
      ],
      generationConfig: buildGeminiGenerationConfig(params.model, {
        temperature: 0,
        maxOutputTokens: 256,
      }),
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Gemini Audio ${res.status}: ${errText.slice(0, 220)}`);
  }
  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };
  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("")
    .trim();
  return {
    text,
    latencyMs: Number((performance.now() - t0).toFixed(1)),
    inputTokens: data.usageMetadata?.promptTokenCount,
    outputTokens: data.usageMetadata?.candidatesTokenCount,
  };
}

export async function extractTermsGemini(params: {
  text: string;
  model: string;
  apiKey: string;
  baseUrl?: string;
  metaPrompt?: MetaPromptConfig;
  signal?: AbortSignal;
}): Promise<TriggerResult> {
  const t0 = performance.now();
  const base = normalizeGeminiBase(params.baseUrl);
  const url = buildGeminiUrl(base, `/models/${encodeURIComponent(params.model)}:generateContent`, params.apiKey);

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: params.signal,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: buildTriggerSystemPrompt(params.metaPrompt) }] },
      contents: [{ role: "user", parts: [{ text: params.text }] }],
      generationConfig: buildGeminiGenerationConfig(params.model, {
        temperature: 0,
        responseMimeType: "application/json",
        maxOutputTokens: 320,
      }),
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Gemini Trigger ${res.status}: ${errText.slice(0, 220)}`);
  }
  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };
  const content = (data.candidates?.[0]?.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("");
  const parsed = parseCloudTriggerJson(content, params.text);
  return {
    spans: parsed.spans,
    domain: parsed.domain,
    latencyMs: Number((performance.now() - t0).toFixed(1)),
    provider: "gemini",
    model: params.model,
    inputTokens: data.usageMetadata?.promptTokenCount ?? Math.ceil(params.text.length / 3) + 120,
    outputTokens: data.usageMetadata?.candidatesTokenCount ?? Math.ceil(content.length / 4),
    savedCloudCall: false,
  };
}

export async function streamGlossGemini(params: StreamGlossParams): Promise<StreamGlossResult> {
  const t0 = performance.now();
  const includeCue = Boolean(params.includeCue && !params.promptOverride);
  const base = normalizeGeminiBase(params.baseUrl);
  const url = buildGeminiUrl(
    base,
    `/models/${encodeURIComponent(params.model)}:streamGenerateContent`,
    params.apiKey,
    "alt=sse",
  );

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: params.signal,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: params.promptOverride?.system ?? buildGlosserSystemPrompt(params.metaPrompt) }] },
      contents: [
        {
          role: "user",
          parts: [
            {
              text: params.promptOverride?.user ?? buildGlossUserPrompt(params),
            },
          ],
        },
      ],
      generationConfig: buildGeminiGenerationConfig(params.model, {
        temperature: 0.2,
        maxOutputTokens: 220,
        responseMimeType: includeCue ? "application/json" : undefined,
      }),
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Gemini Stream ${res.status}: ${errText.slice(0, 220)}`);
  }
  if (!res.body) throw new Error("Gemini stream returned empty body");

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
      const ev = parseGeminiSseLine(line);
      if (ev.inputTokens !== undefined) inputTokens = ev.inputTokens;
      if (ev.outputTokens !== undefined) outputTokens = ev.outputTokens;
      if (ev.delta) {
        if (!ttftMs) ttftMs = Number((performance.now() - t0).toFixed(1));
        fullText += ev.delta;
        if (!includeCue) params.onToken(ev.delta, fullText);
      }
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

export async function streamSinglePassGemini(
  params: SinglePassParams,
): Promise<SinglePassResult> {
  const t0 = performance.now();
  const base = normalizeGeminiBase(params.baseUrl);
  const url = buildGeminiUrl(
    base,
    `/models/${encodeURIComponent(params.model)}:streamGenerateContent`,
    params.apiKey,
    "alt=sse",
  );

  const userPrompt = buildSinglePassUserPrompt({
    utterance: params.utterance,
    recentContext: params.recentContext,
    skipTerms: params.skipTerms,
    level: params.level,
    lang: params.lang,
  });

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: params.signal,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: buildSinglePassSystemPrompt(params.metaPrompt) }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: buildGeminiGenerationConfig(params.model, {
        temperature: 0.1,
        maxOutputTokens: 580,
      }),
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Gemini Single-Pass ${res.status}: ${errText.slice(0, 240)}`);
  }
  if (!res.body) throw new Error("Gemini Single-Pass returned empty body");

  const reader = res.body.getReader();
  const dec = new TextDecoder("utf-8");
  let sseBuf = "";
  let textBuf = "";
  let rawOutputLen = 0;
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
    sseBuf += done ? "\n" : dec.decode(value, { stream: true });
    const lines = sseBuf.split("\n");
    sseBuf = lines.pop() ?? "";
    for (const line of lines) {
      const ev = parseGeminiSseLine(line);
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
    if (done) break;
  }

  if (textBuf.trim()) {
    const { objects } = consumeStreamingJsonObjects(textBuf);
    if (objects.length > 0) handleObjects(objects);
  }

  const totalMs = Number((performance.now() - t0).toFixed(1));
  return {
    domain,
    items,
    ttftMs: ttftMs || totalMs,
    totalMs,
    inputTokens: inputTokens || Math.ceil(params.utterance.length / 3) + 220,
    outputTokens: outputTokens || Math.max(8, Math.ceil(rawOutputLen / 3)),
  };
}
