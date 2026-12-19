import { DOMAINS, type Domain, type ModelLoadProgress, type ScoredSpan } from "../types";

export const DEFAULT_HF_BASE =
  "https://huggingface.co/dlwj/glosstrigger-v2/resolve/main";
export const DEFAULT_ONNX_URL = `${DEFAULT_HF_BASE}/glosstrigger_v2_int8.onnx`;
export const DEFAULT_TOKENIZER_URL = `${DEFAULT_HF_BASE}/tokenizer.json`;

const UTF8_ENC = new TextEncoder();
const UTF8_DEC = new TextDecoder("utf-8", { fatal: false, ignoreBOM: true });

// =============================================================================
// 1. 16 MB CHUNKED INDEXEDDB CACHE (Browser-safe, graceful no-op in Node)
// =============================================================================
export class ChunkedIdbCache {
  private readonly dbName: string;
  private readonly chunkBytes: number;
  private dbPromise: Promise<IDBDatabase | null> | null = null;

  constructor(dbName = "glosstrigger_v2_onnx_cache", chunkBytes = 16 * 1024 * 1024) {
    this.dbName = dbName;
    this.chunkBytes = chunkBytes;
  }

  private open(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve) => {
        try {
          const req = indexedDB.open(this.dbName, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
            if (!db.objectStoreNames.contains("chunks")) db.createObjectStore("chunks");
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }
    return this.dbPromise;
  }

  private chunkKey(key: string, idx: number, gen: string): string {
    return `${key}::${gen}::${idx}`;
  }

  async get(
    key: string,
    onProgress?: (p: { stage: "cache"; loaded: number; total: number }) => void,
  ): Promise<Uint8Array | null> {
    const db = await this.open();
    if (!db) return null;
    try {
      const meta = await new Promise<{ totalBytes: number; numChunks: number; gen: string } | null>(
        (resolve) => {
          const tx = db.transaction("meta", "readonly");
          const req = tx.objectStore("meta").get(key);
          req.onsuccess = () => resolve((req.result as { totalBytes: number; numChunks: number; gen: string }) || null);
          req.onerror = () => resolve(null);
        },
      );
      if (!meta || !meta.totalBytes || !meta.numChunks) return null;
      const out = new Uint8Array(meta.totalBytes);
      let off = 0;
      for (let i = 0; i < meta.numChunks; i++) {
        const chunk = await new Promise<Uint8Array | ArrayBuffer | null>((resolve) => {
          const tx = db.transaction("chunks", "readonly");
          const req = tx.objectStore("chunks").get(this.chunkKey(key, i, meta.gen));
          req.onsuccess = () => resolve((req.result as Uint8Array | ArrayBuffer) || null);
          req.onerror = () => resolve(null);
        });
        if (!chunk) return null;
        const u8 = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
        if (off + u8.byteLength > meta.totalBytes) return null;
        out.set(u8, off);
        off += u8.byteLength;
        onProgress?.({ stage: "cache", loaded: off, total: meta.totalBytes });
      }
      return off === meta.totalBytes ? out : null;
    } catch {
      return null;
    }
  }

  async put(key: string, bytes: Uint8Array): Promise<boolean> {
    const db = await this.open();
    if (!db) return false;
    try {
      const numChunks = Math.ceil(bytes.byteLength / this.chunkBytes);
      const gen = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      for (let i = 0; i < numChunks; i++) {
        const slice = bytes.slice(
          i * this.chunkBytes,
          Math.min(bytes.byteLength, (i + 1) * this.chunkBytes),
        );
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction("chunks", "readwrite");
          tx.objectStore("chunks").put(slice, this.chunkKey(key, i, gen));
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error || new Error("IDB chunk write aborted"));
        });
      }
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("meta", "readwrite");
        tx.objectStore("meta").put(
          { totalBytes: bytes.byteLength, numChunks, gen, savedAt: Date.now() },
          key,
        );
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error("IDB meta write aborted"));
      });
      return true;
    } catch {
      return false;
    }
  }
}

// =============================================================================
// 2. METASPACE BPE TOKENIZER (Exact UTF-16 char offsets for mmBERT / Gemma-2)
// =============================================================================
interface HeapEntry {
  rank: number;
  idx: number;
  verA: number;
  verB: number;
}

class BpeMinHeap {
  private readonly data: HeapEntry[] = [];
  get size(): number {
    return this.data.length;
  }
  push(rank: number, idx: number, verA: number, verB: number): void {
    const d = this.data;
    d.push({ rank, idx, verA, verB });
    let i = d.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (d[p].rank < d[i].rank || (d[p].rank === d[i].rank && d[p].idx <= d[i].idx)) break;
      const tmp = d[p];
      d[p] = d[i];
      d[i] = tmp;
      i = p;
    }
  }
  pop(): HeapEntry {
    const d = this.data;
    const top = d[0];
    const last = d.pop()!;
    if (d.length > 0) {
      d[0] = last;
      let i = 0;
      const n = d.length;
      while (true) {
        const l = (i << 1) + 1;
        const r = l + 1;
        let best = i;
        if (l < n && (d[l].rank < d[best].rank || (d[l].rank === d[best].rank && d[l].idx < d[best].idx))) {
          best = l;
        }
        if (r < n && (d[r].rank < d[best].rank || (d[r].rank === d[best].rank && d[r].idx < d[best].idx))) {
          best = r;
        }
        if (best === i) break;
        const tmp = d[i];
        d[i] = d[best];
        d[best] = tmp;
        i = best;
      }
    }
    return top;
  }
}

export interface TokenizerJson {
  model: {
    vocab: Record<string, number>;
    merges?: (string | [string, string])[];
    byte_fallback?: boolean;
  };
  added_tokens?: { id: number; content: string; special?: boolean }[];
  pre_tokenizer?: {
    replacement?: string;
    add_prefix_space?: boolean;
    split?: boolean;
  };
}

export interface EncodedUtterance {
  text: string;
  inputIds: number[];
  offsets: [number, number][];
}

export class MetaspaceBpeTokenizer {
  private readonly vocab: Record<string, number>;
  readonly padId: number;
  readonly eosId: number;
  readonly bosId: number;
  readonly unkId: number;
  private readonly byteFallback: boolean;
  private readonly replacement: string;
  private readonly addPrefixSpace: boolean;
  private readonly splitMetaspace: boolean;
  private readonly bpeRanks: Map<string, number>;
  private readonly byteTokNames: string[];

  constructor(tokJson: TokenizerJson) {
    this.vocab = { ...tokJson.model.vocab };
    for (const at of tokJson.added_tokens ?? []) {
      if (typeof at.content === "string" && typeof at.id === "number" && !(at.content in this.vocab)) {
        this.vocab[at.content] = at.id;
      }
    }
    this.padId = this.vocab["<pad>"] ?? 0;
    this.eosId = this.vocab["<eos>"] ?? 1;
    this.bosId = this.vocab["<bos>"] ?? 2;
    this.unkId = this.vocab["<unk>"] ?? 3;
    this.byteFallback = Boolean(tokJson.model.byte_fallback ?? true);

    const pt = tokJson.pre_tokenizer ?? {};
    this.replacement = pt.replacement || "▁";
    this.addPrefixSpace = pt.add_prefix_space !== undefined ? Boolean(pt.add_prefix_space) : true;
    this.splitMetaspace = pt.split !== undefined ? Boolean(pt.split) : true;

    this.bpeRanks = new Map<string, number>();
    const merges = tokJson.model.merges ?? [];
    for (let i = 0; i < merges.length; i++) {
      const m = merges[i];
      let a: string;
      let b: string;
      if (Array.isArray(m)) {
        a = m[0];
        b = m[1];
      } else {
        const sp = m.indexOf(" ");
        a = m.slice(0, sp);
        b = m.slice(sp + 1);
      }
      this.bpeRanks.set(`${a}\u0000${b}`, i);
    }

    this.byteTokNames = new Array<string>(256);
    for (let b = 0; b < 256; b++) {
      this.byteTokNames[b] = `<0x${b.toString(16).toUpperCase().padStart(2, "0")}>`;
    }
  }

  private encodePiece(pieceSyms: { text: string; start: number; end: number }[]) {
    const n = pieceSyms.length;
    if (n === 0) return [];
    if (n === 1) {
      const s = pieceSyms[0];
      return [{ id: this.vocab[s.text] ?? this.unkId, start: s.start, end: s.end }];
    }
    const texts = new Array<string>(n);
    const starts = new Int32Array(n);
    const ends = new Int32Array(n);
    const prev = new Int32Array(n);
    const next = new Int32Array(n);
    const alive = new Uint8Array(n);
    const ver = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      texts[i] = pieceSyms[i].text;
      starts[i] = pieceSyms[i].start;
      ends[i] = pieceSyms[i].end;
      prev[i] = i - 1;
      next[i] = i + 1 < n ? i + 1 : -1;
      alive[i] = 1;
      ver[i] = 0;
    }
    const heap = new BpeMinHeap();
    for (let i = 0; i < n - 1; i++) {
      const r = this.bpeRanks.get(`${texts[i]}\u0000${texts[i + 1]}`);
      if (r !== undefined) heap.push(r, i, 0, 0);
    }
    while (heap.size > 0) {
      const top = heap.pop();
      const i = top.idx;
      if (!alive[i] || ver[i] !== top.verA) continue;
      const j = next[i];
      if (j < 0 || !alive[j] || ver[j] !== top.verB) continue;
      texts[i] = texts[i] + texts[j];
      ends[i] = ends[j];
      ver[i] += 1;
      alive[j] = 0;
      const nj = next[j];
      next[i] = nj;
      if (nj >= 0) prev[nj] = i;
      const pi = prev[i];
      if (pi >= 0) {
        const rp = this.bpeRanks.get(`${texts[pi]}\u0000${texts[i]}`);
        if (rp !== undefined) heap.push(rp, pi, ver[pi], ver[i]);
      }
      if (nj >= 0) {
        const rn = this.bpeRanks.get(`${texts[i]}\u0000${texts[nj]}`);
        if (rn !== undefined) heap.push(rn, i, ver[i], ver[nj]);
      }
    }
    const out: { id: number; start: number; end: number }[] = [];
    let cur = 0;
    while (cur >= 0) {
      if (alive[cur]) out.push({ id: this.vocab[texts[cur]] ?? this.unkId, start: starts[cur], end: ends[cur] });
      cur = next[cur];
    }
    return out;
  }

  encodeWithOffsets(rawText: string, maxLen = 192): EncodedUtterance {
    const text = rawText || "";
    const ids: number[] = [this.bosId];
    const offsets: [number, number][] = [[0, 0]];
    const limit = Math.max(2, maxLen - 1);
    if (!text.length) {
      ids.push(this.eosId);
      offsets.push([0, 0]);
      return { text, inputIds: ids, offsets };
    }
    const rep = this.replacement;
    const pieces: { text: string; start: number; end: number }[][] = [];
    let curPiece: { text: string; start: number; end: number }[] = [];

    const pushCharSyms = (ch: string, c0: number, c1: number) => {
      if (ch in this.vocab) {
        curPiece.push({ text: ch, start: c0, end: c1 });
      } else if (this.byteFallback) {
        const bytes = UTF8_ENC.encode(ch);
        for (let bi = 0; bi < bytes.length; bi++) {
          const bName = this.byteTokNames[bytes[bi]];
          curPiece.push({ text: bName in this.vocab ? bName : "<unk>", start: c0, end: c1 });
        }
      } else {
        curPiece.push({ text: "<unk>", start: c0, end: c1 });
      }
    };

    const firstChar = text[0];
    if (this.addPrefixSpace && firstChar !== " " && firstChar !== rep) {
      curPiece.push({ text: rep, start: 0, end: 0 });
    }
    let idx = 0;
    while (idx < text.length) {
      const cp = text.codePointAt(idx)!;
      const step = cp > 0xffff ? 2 : 1;
      const ch = text.slice(idx, idx + step);
      const isSp = ch === " " || ch === rep;
      if (isSp) {
        if (this.splitMetaspace && curPiece.length > 0) {
          pieces.push(curPiece);
          curPiece = [];
        }
        curPiece.push({ text: rep, start: idx, end: idx + step });
      } else {
        pushCharSyms(ch, idx, idx + step);
      }
      idx += step;
    }
    if (curPiece.length > 0) pieces.push(curPiece);

    for (const p of pieces) {
      const toks = this.encodePiece(p);
      for (const tk of toks) {
        if (ids.length >= limit) break;
        ids.push(tk.id);
        offsets.push([tk.start, tk.end]);
      }
      if (ids.length >= limit) break;
    }
    ids.push(this.eosId);
    offsets.push([0, 0]);
    return { text, inputIds: ids, offsets };
  }
}

// =============================================================================
// 3. BIT-EXACT SPAN + CONTINUOUS DEPTH DECODER (Parity with train_glosstrigger_v2.py)
// =============================================================================
const TRIM_PUNCT = new Set(",.;:()[]\"'，。！？；：、（）《》【】".split(""));

function sigmoid(x: number): number {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1.0 / (1.0 + z);
  }
  const z = Math.exp(x);
  return z / (1.0 + z);
}

function softmax3(a: number, b: number, c: number): [number, number, number] {
  const m = Math.max(a, b, c);
  const ea = Math.exp(a - m);
  const eb = Math.exp(b - m);
  const ec = Math.exp(c - m);
  const s = ea + eb + ec;
  return [ea / s, eb / s, ec / s];
}

function isAsciiAlnum(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
}

function isAsciiWord(ch: string): boolean {
  return isAsciiAlnum(ch) || "-+_/'".includes(ch);
}

export function decodeJargonSpans(
  text: string,
  offsets: [number, number][],
  bioLogits: Float32Array | number[],
  depthLogits: Float32Array | number[],
  minDepth = 0.0,
  minBioProb = 0.4,
): ScoredSpan[] {
  const nTok = Math.min(offsets.length, Math.floor(bioLogits.length / 3), depthLogits.length);
  const spansTok: [number, number][] = [];
  let curStart: number | null = null;

  for (let i = 0; i < nTok; i++) {
    const [c0, c1] = offsets[i];
    if (c1 <= c0) {
      if (curStart !== null) {
        spansTok.push([curStart, i]);
        curStart = null;
      }
      continue;
    }
    const base = i * 3;
    const [, pB, pI] = softmax3(bioLogits[base], bioLogits[base + 1], bioLogits[base + 2]);
    const pSpan = pB + pI;
    if (pSpan >= minBioProb) {
      if (pB >= pI || curStart === null) {
        if (curStart !== null) spansTok.push([curStart, i]);
        curStart = i;
      }
    } else if (curStart !== null) {
      spansTok.push([curStart, i]);
      curStart = null;
    }
  }
  if (curStart !== null) spansTok.push([curStart, nTok]);

  const out: ScoredSpan[] = [];
  const nTxt = text.length;
  for (const [ts, te] of spansTok) {
    let c0 = offsets[ts][0];
    let c1 = offsets[te - 1][1];
    while (c0 < c1 && (/\s/.test(text[c0]) || TRIM_PUNCT.has(text[c0]))) c0++;
    while (c1 > c0 && (/\s/.test(text[c1 - 1]) || TRIM_PUNCT.has(text[c1 - 1]))) c1--;
    if (c0 > 0 && c0 < nTxt && isAsciiAlnum(text[c0])) {
      while (c0 > 0 && isAsciiWord(text[c0 - 1])) c0--;
    }
    if (c1 > 0 && c1 < nTxt && isAsciiAlnum(text[c1 - 1])) {
      while (c1 < nTxt && isAsciiWord(text[c1])) c1++;
    }
    if (c1 <= c0) continue;
    const phrase = text.slice(c0, c1).trim();
    if (phrase.length < 2) continue;

    let dSum = 0;
    let cSum = 0;
    let cnt = 0;
    for (let k = ts; k < te; k++) {
      if (offsets[k][1] > offsets[k][0]) {
        dSum += sigmoid(depthLogits[k]);
        const b3 = k * 3;
        const [pO] = softmax3(bioLogits[b3], bioLogits[b3 + 1], bioLogits[b3 + 2]);
        cSum += 1 - pO;
        cnt += 1;
      }
    }
    if (!cnt) continue;
    const dVal = dSum / cnt;
    const confVal = cSum / cnt;
    if (dVal < minDepth) continue;
    out.push({
      start: c0,
      end: c1,
      phrase,
      depth: Number(dVal.toFixed(4)),
      conf: Number(confVal.toFixed(4)),
    });
  }

  out.sort((a, b) => a.start - b.start || b.depth * b.conf - a.depth * a.conf);
  const dedup: ScoredSpan[] = [];
  for (const sp of out) {
    const prev = dedup[dedup.length - 1];
    if (prev && sp.start < prev.end) {
      if (sp.depth * sp.conf > prev.depth * prev.conf) {
        dedup[dedup.length - 1] = sp;
      }
    } else {
      dedup.push(sp);
    }
  }
  return dedup;
}

export function filterSpansForThreshold(
  spans: ScoredSpan[],
  threshold: number,
  knownKeys?: Set<string>,
): ScoredSpan[] {
  return spans.filter((sp) => {
    if (sp.depth < threshold) return false;
    if (knownKeys) {
      if (sp.conceptKey && knownKeys.has(sp.conceptKey)) return false;
      if (knownKeys.has(sp.phrase.trim().toLowerCase().replace(/\s+/g, " "))) {
        return false;
      }
    }
    return true;
  });
}

// =============================================================================
// 4. GLOSSTRIGGER-V2 BROWSER ONNX ENGINE (onnxruntime-web@1.31.1, serialized)
// =============================================================================
interface OrtModuleLike {
  env?: { wasm?: { numThreads?: number } };
  Tensor: new (type: string, data: BigInt64Array, dims: number[]) => unknown;
  InferenceSession: {
    create(
      buffer: Uint8Array,
      options: { executionProviders: string[]; graphOptimizationLevel: string },
    ): Promise<{
      run(feeds: Record<string, unknown>): Promise<
        Record<string, { data: Float32Array | number[] }>
      >;
    }>;
  };
}

async function fetchBytesWithProgress(
  url: string,
  cache: ChunkedIdbCache,
  cacheKey: string,
  onProgress?: (p: ModelLoadProgress) => void,
): Promise<Uint8Array> {
  const cached = await cache.get(cacheKey, ({ loaded, total }) => {
    onProgress?.({ status: "loading", stage: "cache", loadedBytes: loaded, totalBytes: total });
  });
  if (cached) return cached;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const total = Number(res.headers.get("content-length")) || 0;
  let bytes: Uint8Array;
  if (onProgress && res.body && total > 0) {
    const reader = res.body.getReader();
    const buf = new Uint8Array(total);
    let loaded = 0;
    let overflow: Uint8Array[] | null = null;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!overflow && loaded + value.byteLength <= buf.byteLength) {
        buf.set(value, loaded);
      } else {
        if (!overflow) overflow = [buf.subarray(0, loaded)];
        overflow.push(value);
      }
      loaded += value.byteLength;
      onProgress({ status: "loading", stage: "download", loadedBytes: loaded, totalBytes: total });
    }
    if (overflow) {
      bytes = new Uint8Array(loaded);
      let off = 0;
      for (const c of overflow) {
        bytes.set(c, off);
        off += c.byteLength;
      }
    } else {
      bytes = loaded === buf.byteLength ? buf : buf.slice(0, loaded);
    }
  } else {
    bytes = new Uint8Array(await res.arrayBuffer());
  }
  await cache.put(cacheKey, bytes);
  return bytes;
}

export class GlossTriggerV2Engine {
  private ort: OrtModuleLike | null = null;
  private session: Awaited<ReturnType<OrtModuleLike["InferenceSession"]["create"]>> | null = null;
  private tokenizer: MetaspaceBpeTokenizer | null = null;
  private readonly cache = new ChunkedIdbCache();
  private loadPromise: Promise<void> | null = null;
  private ortQueue: Promise<unknown> = Promise.resolve();
  provider: "webgpu" | "wasm" | "cpu" | null = null;

  get isReady(): boolean {
    return Boolean(this.session && this.tokenizer);
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.ortQueue.then(fn, fn);
    this.ortQueue = next.catch(() => undefined);
    return next;
  }

  async load(
    options: {
      onnxUrl?: string;
      tokenizerUrl?: string;
      ortModule?: OrtModuleLike;
      onnxBytes?: Uint8Array;
      tokenizerJson?: TokenizerJson;
      onProgress?: (p: ModelLoadProgress) => void;
    } = {},
  ): Promise<void> {
    if (this.isReady) return;
    if (this.loadPromise) return this.loadPromise;

    this.loadPromise = (async () => {
      try {
        options.onProgress?.({ status: "loading", stage: "download", message: "Loading GlossTrigger-v2..." });
        const ortMod =
          options.ortModule ?? ((await import("onnxruntime-web")) as unknown as OrtModuleLike);
        this.ort = ortMod;

        if (typeof window !== "undefined" && ortMod.env?.wasm) {
          ortMod.env.wasm.numThreads = window.crossOriginIsolated
            ? Math.min(4, navigator.hardwareConcurrency || 4)
            : 1;
        }

        const tokJson =
          options.tokenizerJson ??
          JSON.parse(
            UTF8_DEC.decode(
              await fetchBytesWithProgress(
                options.tokenizerUrl ?? DEFAULT_TOKENIZER_URL,
                this.cache,
                "glosstrigger_v2_tokenizer_v1",
              ),
            ),
          );
        this.tokenizer = new MetaspaceBpeTokenizer(tokJson as TokenizerJson);

        const modelBytes =
          options.onnxBytes ??
          (await fetchBytesWithProgress(
            options.onnxUrl ?? DEFAULT_ONNX_URL,
            this.cache,
            "glosstrigger_v2_int8_v1",
            options.onProgress,
          ));

        options.onProgress?.({ status: "loading", stage: "init", message: "Initializing WebGPU/WASM session..." });
        const isBrowser = typeof window !== "undefined";
        const hasGpu = typeof navigator !== "undefined" && Boolean((navigator as { gpu?: unknown }).gpu);

        if (hasGpu) {
          try {
            this.session = await ortMod.InferenceSession.create(modelBytes, {
              executionProviders: ["webgpu"],
              graphOptimizationLevel: "all",
            });
            this.provider = "webgpu";
          } catch {
            // Fall through to WASM cleanly
          }
        }
        if (!this.session) {
          if (isBrowser) {
            this.session = await ortMod.InferenceSession.create(modelBytes, {
              executionProviders: ["wasm"],
              graphOptimizationLevel: "all",
            });
            this.provider = "wasm";
          } else {
            this.session = await ortMod.InferenceSession.create(modelBytes, {
              executionProviders: ["cpu"],
              graphOptimizationLevel: "all",
            });
            this.provider = "cpu";
          }
        }
        // Warm up once so the first live spoken utterance doesn't pay WebGPU/WASM JIT compile lag
        try {
          const warmupIds = new BigInt64Array([2n, 10n, 1n]);
          await this.session.run({ input_ids: new ortMod.Tensor("int64", warmupIds, [1, 3]) });
        } catch {
          // ignore warmup errors
        }
        options.onProgress?.({ status: "ready", provider: this.provider ?? "wasm" });
      } catch (err) {
        this.loadPromise = null;
        const msg = err instanceof Error ? err.message : String(err);
        options.onProgress?.({ status: "error", message: msg });
        throw err;
      }
    })();

    return this.loadPromise;
  }

  async score(
    text: string,
    minDepth = 0.0,
    minBioProb = 0.4,
  ): Promise<{ spans: ScoredSpan[]; domain: Domain; latencyMs: number }> {
    if (!this.session || !this.tokenizer || !this.ort) {
      throw new Error("GlossTriggerV2Engine not loaded yet");
    }
    const trimmed = text.trim();
    if (!trimmed) {
      return { spans: [], domain: "everyday", latencyMs: 0 };
    }
    return this.enqueue(async () => {
      const t0 = performance.now();
      const { inputIds, offsets } = this.tokenizer!.encodeWithOffsets(trimmed, 192);
      const bigIds = new BigInt64Array(inputIds.length);
      for (let i = 0; i < inputIds.length; i++) bigIds[i] = BigInt(inputIds[i]);
      const feed = {
        input_ids: new this.ort!.Tensor("int64", bigIds, [1, inputIds.length]),
      };
      const out = await this.session!.run(feed);
      const bio = out.bio_logits.data;
      const depth = out.depth_logits.data;
      const dom = out.domain_logits.data;

      let bestDomIdx = 0;
      let bestDomVal = -Infinity;
      for (let i = 0; i < Math.min(DOMAINS.length, dom.length); i++) {
        if (dom[i] > bestDomVal) {
          bestDomVal = dom[i];
          bestDomIdx = i;
        }
      }
      const spans = decodeJargonSpans(trimmed, offsets, bio, depth, minDepth, minBioProb);
      const latencyMs = Number((performance.now() - t0).toFixed(1));
      return { spans, domain: DOMAINS[bestDomIdx] ?? "tech", latencyMs };
    });
  }
}

export const sharedGlossTriggerEngine = new GlossTriggerV2Engine();
