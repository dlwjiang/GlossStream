#!/usr/bin/env node
/**
 * Real Node ONNX Runtime verification for GlossTrigger-v2 (dlwj/glosstrigger-v2).
 * Downloads (or reads local cache of) glosstrigger_v2_int8.onnx, tokenizer.json,
 * and wasm_parity_vectors.json, runs real ORT inference, asserts cosine parity >= 0.999,
 * checks the flagship cafe "yield" same-sentence polysemy case, and reports latency.
 */
import fs from "node:fs";
import path from "node:path";
import ort from "onnxruntime-node";

const HF_BASE =
  process.env.GLOSSTRIGGER_HF_BASE ||
  "https://huggingface.co/dlwj/glosstrigger-v2/resolve/main";
const CACHE_DIR = path.resolve(process.cwd(), ".cache/glosstrigger-v2");
const DOMAINS = ["tech", "finance", "science", "business", "everyday"];
const TRIM_PUNCT = new Set(",.;:()[]\"'，。！？；：、（）《》【】".split(""));

async function fetchOrCache(filename) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const localPath = path.join(CACHE_DIR, filename);
  if (fs.existsSync(localPath) && !process.env.FORCE_REFRESH) {
    return fs.readFileSync(localPath);
  }
  const url = `${HF_BASE}/${filename}`;
  console.log(`[fetch] ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(localPath, buf);
  return buf;
}

function cosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) + 1e-12);
}

function sigmoid(x) {
  return x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x));
}

function softmax3(a, b, c) {
  const m = Math.max(a, b, c);
  const ea = Math.exp(a - m);
  const eb = Math.exp(b - m);
  const ec = Math.exp(c - m);
  const s = ea + eb + ec;
  return [ea / s, eb / s, ec / s];
}

function isAsciiAlnum(ch) {
  const c = ch.charCodeAt(0);
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
}
function isAsciiWord(ch) {
  return isAsciiAlnum(ch) || "-+_/'".includes(ch);
}

// Minimal standalone Metaspace BPE matching src/lib/glosstrigger.ts
class MetaspaceBpe {
  constructor(tokJson) {
    this.vocab = { ...tokJson.model.vocab };
    for (const at of tokJson.added_tokens || []) {
      if (typeof at.content === "string" && !(at.content in this.vocab)) this.vocab[at.content] = at.id;
    }
    this.eosId = this.vocab["<eos>"] ?? 1;
    this.bosId = this.vocab["<bos>"] ?? 2;
    this.unkId = this.vocab["<unk>"] ?? 3;
    this.byteFallback = Boolean(tokJson.model.byte_fallback ?? true);
    const pt = tokJson.pre_tokenizer || {};
    this.rep = pt.replacement || "▁";
    this.addPrefix = pt.add_prefix_space !== undefined ? Boolean(pt.add_prefix_space) : true;
    this.splitMeta = pt.split !== undefined ? Boolean(pt.split) : true;
    this.ranks = new Map();
    const merges = tokJson.model.merges || [];
    for (let i = 0; i < merges.length; i++) {
      const m = merges[i];
      const [a, b] = Array.isArray(m) ? m : m.split(" ");
      this.ranks.set(`${a}\u0000${b}`, i);
    }
    this.byteNames = Array.from({ length: 256 }, (_, b) => `<0x${b.toString(16).toUpperCase().padStart(2, "0")}>`);
    this.enc = new TextEncoder();
  }

  encodePiece(syms) {
    const items = syms.map((s) => ({ ...s }));
    while (items.length > 1) {
      let bestRank = Infinity;
      let bestIdx = -1;
      for (let i = 0; i < items.length - 1; i++) {
        const r = this.ranks.get(`${items[i].text}\u0000${items[i + 1].text}`);
        if (r !== undefined && r < bestRank) {
          bestRank = r;
          bestIdx = i;
        }
      }
      if (bestIdx < 0) break;
      items[bestIdx] = {
        text: items[bestIdx].text + items[bestIdx + 1].text,
        start: items[bestIdx].start,
        end: items[bestIdx + 1].end,
      };
      items.splice(bestIdx + 1, 1);
    }
    return items.map((it) => ({
      id: this.vocab[it.text] ?? this.unkId,
      start: it.start,
      end: it.end,
    }));
  }

  encodeWithOffsets(text, maxLen = 192) {
    const ids = [this.bosId];
    const offsets = [[0, 0]];
    const pieces = [];
    let cur = [];
    const pushChar = (ch, c0, c1) => {
      if (ch in this.vocab) {
        cur.push({ text: ch, start: c0, end: c1 });
      } else if (this.byteFallback) {
        for (const b of this.enc.encode(ch)) {
          const bn = this.byteNames[b];
          cur.push({ text: bn in this.vocab ? bn : "<unk>", start: c0, end: c1 });
        }
      } else {
        cur.push({ text: "<unk>", start: c0, end: c1 });
      }
    };
    if (this.addPrefix && text.length && text[0] !== " " && text[0] !== this.rep) {
      cur.push({ text: this.rep, start: 0, end: 0 });
    }
    for (let idx = 0; idx < text.length; ) {
      const cp = text.codePointAt(idx);
      const step = cp > 0xffff ? 2 : 1;
      const ch = text.slice(idx, idx + step);
      if (ch === " " || ch === this.rep) {
        if (this.splitMeta && cur.length) {
          pieces.push(cur);
          cur = [];
        }
        cur.push({ text: this.rep, start: idx, end: idx + step });
      } else {
        pushChar(ch, idx, idx + step);
      }
      idx += step;
    }
    if (cur.length) pieces.push(cur);
    for (const p of pieces) {
      for (const tk of this.encodePiece(p)) {
        if (ids.length >= maxLen - 1) break;
        ids.push(tk.id);
        offsets.push([tk.start, tk.end]);
      }
    }
    ids.push(this.eosId);
    offsets.push([0, 0]);
    return { inputIds: ids, offsets };
  }
}

function decodeSpans(text, offsets, bio, depth, minDepth = 0.42, minBioProb = 0.4) {
  const nTok = Math.min(offsets.length, Math.floor(bio.length / 3), depth.length);
  const tokSpans = [];
  let curStart = null;
  for (let i = 0; i < nTok; i++) {
    const [c0, c1] = offsets[i];
    if (c1 <= c0) {
      if (curStart !== null) {
        tokSpans.push([curStart, i]);
        curStart = null;
      }
      continue;
    }
    const [, pB, pI] = softmax3(bio[i * 3], bio[i * 3 + 1], bio[i * 3 + 2]);
    if (pB + pI >= minBioProb) {
      if (pB >= pI || curStart === null) {
        if (curStart !== null) tokSpans.push([curStart, i]);
        curStart = i;
      }
    } else if (curStart !== null) {
      tokSpans.push([curStart, i]);
      curStart = null;
    }
  }
  if (curStart !== null) tokSpans.push([curStart, nTok]);

  const out = [];
  for (const [ts, te] of tokSpans) {
    let c0 = offsets[ts][0];
    let c1 = offsets[te - 1][1];
    while (c0 < c1 && (/\s/.test(text[c0]) || TRIM_PUNCT.has(text[c0]))) c0++;
    while (c1 > c0 && (/\s/.test(text[c1 - 1]) || TRIM_PUNCT.has(text[c1 - 1]))) c1--;
    if (c0 > 0 && isAsciiAlnum(text[c0])) while (c0 > 0 && isAsciiWord(text[c0 - 1])) c0--;
    if (c1 > 0 && c1 < text.length && isAsciiAlnum(text[c1 - 1]))
      while (c1 < text.length && isAsciiWord(text[c1])) c1++;
    const phrase = text.slice(c0, c1).trim();
    if (phrase.length < 2) continue;
    let dSum = 0;
    let cnt = 0;
    for (let k = ts; k < te; k++) {
      if (offsets[k][1] > offsets[k][0]) {
        dSum += sigmoid(depth[k]);
        cnt++;
      }
    }
    const dVal = dSum / Math.max(1, cnt);
    if (dVal >= minDepth) out.push({ start: c0, end: c1, phrase, depth: Number(dVal.toFixed(4)) });
  }
  return out;
}

async function main() {
  const onnxBuf = await fetchOrCache("glosstrigger_v2_int8.onnx");
  const tokBuf = await fetchOrCache("tokenizer.json");
  const parityBuf = await fetchOrCache("wasm_parity_vectors.json");

  const sizeMb = (onnxBuf.byteLength / (1024 * 1024)).toFixed(2);
  console.log(`[model] glosstrigger_v2_int8.onnx = ${sizeMb} MB`);
  if (onnxBuf.byteLength > 45 * 1024 * 1024) {
    throw new Error(`Model exceeds 45 MB budget (${sizeMb} MB)`);
  }

  const tokenizer = new MetaspaceBpe(JSON.parse(tokBuf.toString("utf8")));
  const parity = JSON.parse(parityBuf.toString("utf8"));
  const session = await ort.InferenceSession.create(onnxBuf, {
    executionProviders: ["cpu"],
    graphOptimizationLevel: "all",
  });

  let minBioCos = 1.0;
  let minDepthCos = 1.0;
  let minDomCos = 1.0;
  const latencies = [];

  for (const vec of parity) {
    const enc = tokenizer.encodeWithOffsets(vec.text, 192);
    if (vec.input_ids && JSON.stringify(enc.inputIds) !== JSON.stringify(vec.input_ids)) {
      throw new Error(
        `Tokenizer ID mismatch for "${vec.text.slice(0, 40)}": got ${enc.inputIds.slice(0, 12)} vs ${vec.input_ids.slice(0, 12)}`,
      );
    }
    const ids = BigInt64Array.from(enc.inputIds.map(BigInt));
    const t0 = performance.now();
    const out = await session.run({
      input_ids: new ort.Tensor("int64", ids, [1, enc.inputIds.length]),
    });
    latencies.push(performance.now() - t0);

    if (vec.bio_logits) {
      const flatRef = vec.bio_logits.flat();
      minBioCos = Math.min(minBioCos, cosine(out.bio_logits.data, flatRef));
    }
    if (vec.depth_logits) {
      minDepthCos = Math.min(minDepthCos, cosine(out.depth_logits.data, vec.depth_logits));
    }
    if (vec.domain_logits) {
      minDomCos = Math.min(minDomCos, cosine(out.domain_logits.data, vec.domain_logits));
    }
  }

  const avgMs = latencies.reduce((a, b) => a + b, 0) / Math.max(1, latencies.length);
  console.log(
    `[parity] vectors=${parity.length} minBioCos=${minBioCos.toFixed(6)} minDepthCos=${minDepthCos.toFixed(6)} minDomCos=${minDomCos.toFixed(6)} avgLatency=${avgMs.toFixed(2)}ms`,
  );
  if (Math.min(minBioCos, minDepthCos, minDomCos) < 0.999) {
    throw new Error("Parity cosine fell below 0.999!");
  }

  // Flagship same-sentence polysemy test: cafe "yield" MUST be suppressed!
  const cafeText =
    "这个 distributed lock 在高并发下导致了明显的 tail latency，不过楼下咖啡厅今天的 yield 倒是很稳定，排队很快。";
  const enc = tokenizer.encodeWithOffsets(cafeText, 192);
  const t0 = performance.now();
  const out = await session.run({
    input_ids: new ort.Tensor("int64", BigInt64Array.from(enc.inputIds.map(BigInt)), [1, enc.inputIds.length]),
  });
  const cafeMs = performance.now() - t0;
  const spans = decodeSpans(cafeText, enc.offsets, out.bio_logits.data, out.depth_logits.data, 0.42, 0.4);
  const domIdx = Array.from(out.domain_logits.data).reduce(
    (best, v, idx, arr) => (v > arr[best] ? idx : best),
    0,
  );
  console.log(`[cafe-polysemy] domain=${DOMAINS[domIdx]} latency=${cafeMs.toFixed(2)}ms spans=${JSON.stringify(spans)}`);

  const phrases = spans.map((s) => s.phrase.toLowerCase());
  const hasLock = phrases.some((p) => p.includes("distributed lock"));
  const hasTail = phrases.some((p) => p.includes("tail latency"));
  const hasYieldTrap = phrases.some((p) => p.includes("yield"));
  if (!hasLock || !hasTail || hasYieldTrap) {
    throw new Error(
      `Cafe polysemy check failed! hasLock=${hasLock} hasTail=${hasTail} hasYieldTrap=${hasYieldTrap}`,
    );
  }
  console.log("[PASS] GlossTrigger-v2 Node ORT verification passed all gates.");
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});
