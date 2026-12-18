import { describe, expect, it } from "vitest";
import {
  decodeJargonSpans,
  filterSpansForThreshold,
  MetaspaceBpeTokenizer,
  type TokenizerJson,
} from "../src/lib/glosstrigger";
import {
  aggregateTelemetry,
  estimateAudioCostUsd,
  estimateTokenCostUsd,
} from "../src/lib/pricing";
import { parseGeminiSseLine } from "../src/lib/providers/gemini";
import { migratePipelineConfig } from "../src/lib/storage";
import { extractTermsMock } from "../src/lib/providers/mock";
import { parseOpenAISseLine } from "../src/lib/providers/openai";
import { detectEffectiveLang, parseCloudTriggerJson } from "../src/lib/providers/prompts";
import { tokenizeStreamingSteps } from "../src/lib/providers/simulator";
import { levelFromThreshold, normalizePhraseKey } from "../src/types";

describe("OpenAI & Gemini SSE parsers", () => {
  it("parses OpenAI streaming delta, usage, and [DONE]", () => {
    expect(
      parseOpenAISseLine('data: {"choices":[{"delta":{"content":"KV cache "}}]}'),
    ).toEqual({ delta: "KV cache ", inputTokens: undefined, outputTokens: undefined });

    expect(
      parseOpenAISseLine('data: {"choices":[],"usage":{"prompt_tokens":142,"completion_tokens":28}}'),
    ).toEqual({ delta: undefined, inputTokens: 142, outputTokens: 28 });

    expect(parseOpenAISseLine("data: [DONE]")).toEqual({ done: true });
    expect(parseOpenAISseLine(": keep-alive")).toEqual({});
  });

  it("parses Gemini alt=sse streaming chunks & usageMetadata", () => {
    expect(
      parseGeminiSseLine(
        'data: {"candidates":[{"content":{"parts":[{"text":"internal thought","thought":true},{"text":"缓存注意力键值"}]}}],"usageMetadata":{"promptTokenCount":120,"candidatesTokenCount":14}}',
      ),
    ).toEqual({
      delta: "缓存注意力键值",
      inputTokens: 120,
      outputTokens: 14,
    });
    expect(parseGeminiSseLine("event: message")).toEqual({});

    const migrated = migratePipelineConfig({
      asrProvider: "gemini",
      asrModel: "gemini-2.5-flash-lite",
      triggerProvider: "gemini",
      triggerModel: "gemini-2.5-flash",
      glosserProvider: "gemini",
      glosserModel: "gemini-2.5-flash-lite",
    });
    expect(migrated.asrModel).toBe("gemini-3.5-flash-lite");
    expect(migrated.triggerModel).toBe("gemini-3.5-flash-lite");
    expect(migrated.glosserModel).toBe("gemini-3.5-flash-lite");
  });
});

describe("Prompt helpers & cloud JSON trigger parser", () => {
  it("detects bilingual effective language cleanly", () => {
    expect(detectEffectiveLang("ZH", "Pure English sentence")).toBe("ZH");
    expect(detectEffectiveLang("EN", "纯中文技术句子")).toBe("EN");
    expect(detectEffectiveLang("AUTO", "我们把 KV cache 做了一个 INT4 quantization。")).toBe("ZH");
    expect(detectEffectiveLang("AUTO", "We use speculative decoding to cut tail latency.")).toBe("EN");
  });

  it("extracts verbatim non-overlapping spans from fenced JSON", () => {
    const utt = "这个 distributed lock 导致了明显的 tail latency，咖啡厅 yield 很稳。";
    const raw =
      '```json\n{"domain":"tech","spans":[{"phrase":"distributed lock","depth":0.74},{"phrase":"tail latency","depth":0.78}]}\n```';
    const parsed = parseCloudTriggerJson(raw, utt);
    expect(parsed.domain).toBe("tech");
    expect(parsed.spans.map((s) => s.phrase)).toEqual(["distributed lock", "tail latency"]);
    expect(utt.slice(parsed.spans[0].start, parsed.spans[0].end)).toBe("distributed lock");
    expect(utt.slice(parsed.spans[1].start, parsed.spans[1].end)).toBe("tail latency");
  });
});

describe("MetaspaceBpeTokenizer & decodeJargonSpans", () => {
  const miniTokJson: TokenizerJson = {
    model: {
      vocab: {
        "<pad>": 0,
        "<eos>": 1,
        "<bos>": 2,
        "<unk>": 3,
        "▁": 4,
        K: 5,
        V: 6,
        "▁K": 7,
        "▁KV": 8,
        c: 9,
        a: 10,
        h: 11,
        e: 12,
        "▁cache": 13,
        "▁c": 14,
        "▁ca": 15,
        "▁cac": 16,
        "▁cach": 17,
        "用": 18,
      },
      merges: [
        ["▁", "K"],
        ["▁K", "V"],
        ["▁", "c"],
        ["▁c", "a"],
        ["▁ca", "c"],
        ["▁cac", "h"],
        ["▁cach", "e"],
      ],
      byte_fallback: false,
    },
    pre_tokenizer: { replacement: "▁", add_prefix_space: true, split: true },
  };

  it("computes exact UTF-16 character offsets across EN/ZH tokens", () => {
    const tok = new MetaspaceBpeTokenizer(miniTokJson);
    const enc = tok.encodeWithOffsets("KV cache 用");
    expect(enc.inputIds[0]).toBe(2); // <bos>
    expect(enc.inputIds[enc.inputIds.length - 1]).toBe(1); // <eos>
    expect(enc.inputIds).toContain(8); // ▁KV
    expect(enc.inputIds).toContain(13); // ▁cache
    const kvIdx = enc.inputIds.indexOf(8);
    expect("KV cache 用".slice(enc.offsets[kvIdx][0], enc.offsets[kvIdx][1])).toBe("KV");
  });

  it("decodes BIO + depth logits into spans and supports <1ms threshold + known-term filtering", () => {
    const text = "用 KV cache 提速";
    const offsets: [number, number][] = [
      [0, 0], // bos
      [0, 1], // 用
      [1, 4], // " KV"
      [4, 10], // " cache"
      [10, 13], // " 提速"
      [0, 0], // eos
    ];
    // [O, B, I] logits per token
    const bioLogits = new Float32Array([
      5, -5, -5,
      5, -5, -5,
      -5, 5, -5, // B on KV
      -5, -5, 5, // I on cache
      5, -5, -5,
      5, -5, -5,
    ]);
    // sigmoid(1.386) ~= 0.80
    const depthLogits = new Float32Array([-3, -3, 1.386, 1.386, -3, -3]);
    const spans = decodeJargonSpans(text, offsets, bioLogits, depthLogits, 0.0, 0.4);
    expect(spans).toHaveLength(1);
    expect(spans[0].phrase).toBe("KV cache");
    expect(spans[0].depth).toBeGreaterThan(0.75);

    expect(filterSpansForThreshold(spans, 0.7)).toHaveLength(1);
    expect(filterSpansForThreshold(spans, 0.85)).toHaveLength(0);
    expect(filterSpansForThreshold(spans, 0.4, new Set(["kv cache"]))).toHaveLength(0);
  });
});

describe("Pricing, telemetry, simulator & mock trigger", () => {
  it("computes accurate USD cost and saved-call percentage", () => {
    expect(estimateTokenCostUsd("glosstrigger-v2-int8", 1000, 100)).toBe(0);
    expect(estimateTokenCostUsd("gemini-2.5-flash-lite", 1_000_000, 1_000_000)).toBeCloseTo(0.5, 6);
    expect(estimateAudioCostUsd("gpt-4o-mini-transcribe", 60)).toBeCloseTo(0.003, 6);

    const t0 = 1_000_000;
    const agg = aggregateTelemetry(
      [
        { kind: "asr", provider: "openai", model: "gpt-4o-mini-transcribe", latencyMs: 320, costUsd: 0.0002, timestamp: t0 + 1000 },
        { kind: "trigger", provider: "glosstrigger-v2", model: "glosstrigger-v2-int8", latencyMs: 9, costUsd: 0, savedCall: true, timestamp: t0 + 1010 },
        { kind: "gloss", provider: "gemini", model: "gemini-2.5-flash-lite", latencyMs: 420, ttftMs: 185, inputTokens: 160, outputTokens: 32, costUsd: 0.00003, savedCall: false, timestamp: t0 + 1430 },
      ],
      t0,
      t0 + 60_000,
    );
    expect(agg.avgAsrMs).toBe(320);
    expect(agg.avgTriggerMs).toBe(9);
    expect(agg.avgGlossTtftMs).toBe(185);
    expect(agg.savedPct).toBe(100);
    expect(agg.totalInputTokens).toBe(160);
    expect(agg.totalOutputTokens).toBe(32);
  });

  it("tokenizes bilingual utterances into progressive streaming prefixes", () => {
    const steps = tokenizeStreamingSteps("我们把 KV cache 做了一个 INT4 quantization。");
    expect(steps.length).toBeGreaterThanOrEqual(2);
    expect(steps[steps.length - 1]).toContain("INT4 quantization");
  });

  it("extracts mock spans cleanly without flagging cafe yield", () => {
    const res = extractTermsMock(
      "这个 distributed lock 导致了明显的 tail latency，不过楼下咖啡厅今天的 yield 倒是很稳定。",
    );
    expect(res.spans.map((s) => s.phrase.toLowerCase())).toEqual([
      "distributed lock",
      "tail latency",
    ]);
    expect(levelFromThreshold(0.42)).toBe("L1");
    expect(levelFromThreshold(0.56)).toBe("L2");
    expect(levelFromThreshold(0.75)).toBe("L3");
    expect(normalizePhraseKey("  KV   Cache ")).toBe("kv cache");
  });
});
