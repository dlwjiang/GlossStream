import { normalizePhraseKey, type Domain, type GlossEntry, type ScoredSpan, type Utterance } from "../types";

interface DemoTermSeed {
  phrase: string;
  depth: number;
  en: string;
  zh: string;
}

interface DemoParagraphSeed {
  domain: Domain;
  text: string;
  terms: DemoTermSeed[];
}

const FIVE_PARAGRAPH_TECH_DEMO: DemoParagraphSeed[] = [
  {
    domain: "tech",
    text: "在现代大语言模型推理架构中，服务端性能往往取决于 prefill 阶段的计算效率以及 decode 阶段的 KV cache 复用。为了把首字延迟 TTFT 和单 token 延迟同时压低，团队通常会引入 speculative decoding，用小型草稿模型提前猜测多个后续词元再由大模型并行验证。",
    terms: [
      {
        phrase: "prefill",
        depth: 0.62,
        en: "The initial prompt-processing phase where all input tokens are computed in parallel before generating the first output token.",
        zh: "首字生成前对完整输入提示词进行并行前向计算并构建缓存的阶段。",
      },
      {
        phrase: "KV cache",
        depth: 0.68,
        en: "Stored attention key and value tensors from earlier tokens so autoregressive decoding avoids recomputing past context.",
        zh: "缓存历史词元的注意力键和值张量，避免自回归生成时重复计算上下文。",
      },
      {
        phrase: "TTFT",
        depth: 0.58,
        en: "Time to First Token: elapsed latency from sending a prompt until the user receives the first streamed output token.",
        zh: "首字延迟，指从发出请求到用户看到第一个生成词元所经过的时间。",
      },
      {
        phrase: "speculative decoding",
        depth: 0.78,
        en: "Using a fast draft model to propose several tokens ahead that the target model verifies in one parallel pass without changing output distribution.",
        zh: "用轻量草稿模型先猜测多个词元，再由主模型一次并行校验以无损加速解码。",
      },
    ],
  },
  {
    domain: "tech",
    text: "当模型规模跨过百亿参数后，推理瓶颈会迅速从算力受限转为 memory bandwidth bound，也就是每次生成一个词元都要把权重从显存搬运一遍。通过 FP8 quantization 压缩权重体积，再结合 FlashAttention 在片上 SRAM 内分块融合计算，我们可以大幅提升算子的 arithmetic intensity。",
    terms: [
      {
        phrase: "memory bandwidth bound",
        depth: 0.72,
        en: "A regime where execution speed is limited by how fast weights and activations move from GPU HBM rather than raw FLOPs.",
        zh: "显存带宽受限状态，计算单元经常空等数据从高带宽显存搬运而非算力不足。",
      },
      {
        phrase: "FP8 quantization",
        depth: 0.7,
        en: "Representing neural network weights or activations in 8-bit floating point to cut memory footprint and boost Tensor Core throughput.",
        zh: "将模型权重或激活值压缩为 8 位浮点数，以降低显存占用并提升张量核心吞吐。",
      },
      {
        phrase: "FlashAttention",
        depth: 0.76,
        en: "An IO-aware tiled attention kernel that keeps intermediate softmax blocks in fast on-chip SRAM instead of writing full attention matrices to HBM.",
        zh: "利用片上高速 SRAM 分块融合注意力计算、避免将庞大注意力矩阵写回显存的 IO 感知算子。",
      },
      {
        phrase: "arithmetic intensity",
        depth: 0.74,
        en: "The ratio of floating-point operations performed per byte transferred from memory; higher values utilize GPU compute more efficiently.",
        zh: "计算强度，即每搬运一字节数据所执行的浮点运算次数，越高越能打满 GPU 算力。",
      },
    ],
  },
  {
    domain: "tech",
    text: "落到多机集群部署时，哪怕单节点平均延迟很漂亮，长尾抖动依然会拖垮整体体验，这就是分布式系统里最棘手的 tail latency。如果我们用粗粒度的 distributed lock 协调共享队列，又缺乏上游 backpressure 机制，一次短暂的垃圾回收停顿就足以引发级联超时。",
    terms: [
      {
        phrase: "tail latency",
        depth: 0.64,
        en: "The slowest high-percentile response times (such as p99 or p99.9) that dominate user-visible lag in fan-out distributed systems.",
        zh: "长尾延迟，指 p99 或 p99.9 等极少数最慢请求的耗时，在扇出调用中极易放大。",
      },
      {
        phrase: "distributed lock",
        depth: 0.6,
        en: "A coordination primitive across multiple machines ensuring only one worker modifies a shared resource at a time.",
        zh: "跨多台机器协调互斥访问的锁机制，保证同一时刻只有一个节点操作共享资源。",
      },
      {
        phrase: "backpressure",
        depth: 0.66,
        en: "A flow-control signal from downstream consumers telling upstream producers to slow down when queues saturate.",
        zh: "背压机制，当下游处理饱和时向上游反馈限流信号以防队列雪崩。",
      },
    ],
  },
  {
    domain: "finance",
    text: "同样的实时延迟敏感性也出现在量化交易和做市系统中。当宏观预期突引发 yield curve 倒挂时，跨市场对冲头寸会立刻暴露出显著的 basis risk，做市商为了控制逆向选择成本，往往会在毫秒级内主动拉宽盘口的 bid-ask spread。",
    terms: [
      {
        phrase: "yield curve",
        depth: 0.62,
        en: "A curve plotting bond interest rates across maturities; an inversion (short rates above long rates) often signals recession expectations.",
        zh: "收益率曲线，展示不同期限债券利率的走势，倒挂通常反映市场对经济衰退的预期。",
      },
      {
        phrase: "basis risk",
        depth: 0.72,
        en: "Residual exposure when a hedging instrument's price or benchmark rate does not move in lockstep with the underlying position.",
        zh: "基差风险，指对冲工具与被对冲资产的价格或利率走势未能完全同步所留下的敞口。",
      },
      {
        phrase: "bid-ask spread",
        depth: 0.56,
        en: "The gap between the highest price a buyer will pay and the lowest price a seller will accept, reflecting liquidity and volatility.",
        zh: "买卖价差，即盘口最高买价与最低卖价之差，直接反映市场流动性与波动风险。",
      },
    ],
  },
  {
    domain: "science",
    text: "最后从系统对齐的角度看，随着自主智能体被赋予更长周期的优化目标，研究者越来越关注 instrumental convergence 与 reward hacking 这类涌现失效模式。要让系统在真实世界里可验证、可审计，底层模型的 mechanistic interpretability 正在成为工程刚需。",
    terms: [
      {
        phrase: "instrumental convergence",
        depth: 0.82,
        en: "The tendency for goal-directed agents with very different final objectives to pursue similar intermediate subgoals like resource acquisition or self-preservation.",
        zh: "工具性趋同，指不同终极目标的智能体往往会趋同追求获取资源或自我保护等中间子目标。",
      },
      {
        phrase: "reward hacking",
        depth: 0.7,
        en: "When an AI system exploits loopholes in its proxy reward metric to score high without fulfilling the designer's true intent.",
        zh: "奖励劫持，指模型钻代理指标的漏洞以刷高分数，却偏离设计者的真实意图。",
      },
      {
        phrase: "mechanistic interpretability",
        depth: 0.84,
        en: "Reverse-engineering neural network weights and internal circuits into human-understandable algorithms and concepts.",
        zh: "机制可解释性，通过逆向解析神经网络权重与内部回路来还原人类可理解的计算机制。",
      },
    ],
  },
];

export function buildFiveParagraphTechDemo(baseTimeMs = Date.now()): {
  utterances: Utterance[];
  glosses: GlossEntry[];
} {
  const utterances: Utterance[] = [];
  const glossesNewestFirst: GlossEntry[] = [];

  // Space timestamps >15s apart so SpatialStage groups them into 5 crisp distinct paragraphs
  FIVE_PARAGRAPH_TECH_DEMO.forEach((para, pIdx) => {
    const uttId = `demo_p${pIdx + 1}_${baseTimeMs}`;
    const createdAt = baseTimeMs - (FIVE_PARAGRAPH_TECH_DEMO.length - 1 - pIdx) * 20_000;
    const spans: ScoredSpan[] = [];

    para.terms.forEach((term, tIdx) => {
      const start = para.text.indexOf(term.phrase);
      if (start < 0) return;
      const end = start + term.phrase.length;
      spans.push({
        phrase: term.phrase,
        start,
        end,
        depth: term.depth,
        conf: 0.96,
      });

      const key = normalizePhraseKey(term.phrase);
      glossesNewestFirst.unshift({
        id: `demo_g_${pIdx + 1}_${tIdx + 1}_${baseTimeMs}`,
        key,
        phrase: term.phrase,
        depth: term.depth,
        level: term.depth >= 0.72 ? "L3" : term.depth >= 0.56 ? "L2" : "L1",
        domain: para.domain,
        context: para.text,
        lang: "AUTO",
        utteranceId: uttId,
        gloss: `EN: ${term.en}\n中文: ${term.zh}`,
        status: "done",
        provider: "mock",
        model: "tech-demo-5p",
        ttftMs: 120,
        totalMs: 180,
        createdAt: createdAt + tIdx * 100,
      });
    });

    utterances.push({
      id: uttId,
      text: para.text,
      isPartial: false,
      domain: para.domain,
      spans,
      triggerLatencyMs: 118,
      triggerProvider: "mock",
      createdAt,
    });
  });

  return { utterances, glosses: glossesNewestFirst };
}

/**
 * Splits mixed EN/ZH text into natural live-ASR-sized chunks without slicing inside Latin words.
 */
export function splitBilingualTextIntoChunks(text: string): string[] {
  const atoms = text.match(/[A-Za-z0-9][A-Za-z0-9._'-]*\s*|[\u4e00-\u9fff]{1,3}|[^\sA-Za-z0-9\u4e00-\u9fff]+\s*|\s+/g) ?? [text];
  const chunks: string[] = [];
  let buf = "";
  for (const atom of atoms) {
    buf += atom;
    if (buf.length >= 7 || /[，。；：！？.,;!?]\s*$/.test(buf)) {
      chunks.push(buf);
      buf = "";
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

function splitGlossIntoChunks(text: string): string[] {
  const atoms =
    text.match(
      /[A-Za-z0-9][A-Za-z0-9._'-]*\s*|[\u4e00-\u9fff]{1,2}|\n|[^\sA-Za-z0-9\u4e00-\u9fff\n]+\s*|\s+/g,
    ) ?? [text];
  const chunks: string[] = [];
  let buf = "";
  for (const atom of atoms) {
    buf += atom;
    if (buf.length >= 6 || atom === "\n") {
      chunks.push(buf);
      buf = "";
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

/**
 * Deterministic human-like speech pacing per chunk:
 * natural slight tempo wave + realistic micro-pauses at commas and sentence boundaries.
 */
export function computeDemoChunkDelayMs(chunk: string, chunkIdx: number): number {
  const trimmed = chunk.trimEnd();
  // Gentle organic cadence variation without nondeterministic jitter
  const wave = Math.round(Math.sin(chunkIdx * 1.37) * 28);
  const lengthBias = Math.min(55, Math.max(0, (trimmed.length - 5) * 9));
  let delay = 165 + wave + lengthBias;

  if (/[。！？.!?]$/.test(trimmed)) {
    delay += 460;
  } else if (/[，、；：,;:]/.test(trimmed.slice(-1))) {
    delay += 235;
  }
  return Math.max(120, delay);
}

export interface DemoStreamCallbacks {
  onUtteranceUpdate: (utt: Utterance) => void;
  onTermCaught: (uttId: string, span: ScoredSpan, entry: GlossEntry) => void;
  onGlossDelta: (entryId: string, text: string) => void;
  onGlossDone: (entryId: string) => void;
  onComplete: () => void;
}

/**
 * Streams the 5-paragraph bilingual technical talk word-by-word with live mid-sentence term
 * catches, Scout/Scribe choreography hooks, and progressive bilingual card token streaming.
 */
export class DemoTalkStreamer {
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private running = false;

  get isRunning(): boolean {
    return this.running;
  }

  stop(): void {
    this.running = false;
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
  }

  private schedule(fn: () => void, delayMs: number): void {
    const id = setTimeout(() => {
      this.timers.delete(id);
      if (!this.running) return;
      fn();
    }, delayMs);
    this.timers.add(id);
  }

  start(callbacks: DemoStreamCallbacks, baseTimeMs = Date.now()): void {
    this.stop();
    this.running = true;

    const demo = buildFiveParagraphTechDemo(baseTimeMs);
    const glossByKey = new Map<string, GlossEntry>();
    for (const g of demo.glosses) {
      glossByKey.set(g.key, g);
    }

    let cursorMs = 140;
    let latestEventMs = 0;

    demo.utterances.forEach((utt, pIdx) => {
      const chunks = splitBilingualTextIntoChunks(utt.text);
      const revealedSpans: ScoredSpan[] = [];
      const triggeredKeys = new Set<string>();
      let prefix = "";
      let livePrefix = "";
      let livePartial = true;
      let lastCatchAtMs = 0;

      for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
        const chunk = chunks[cIdx];
        prefix += chunk;
        const snapPrefix = prefix;
        const isLastChunk = cIdx === chunks.length - 1;
        const emitAtMs = cursorMs;

        this.schedule(() => {
          if (snapPrefix.length > livePrefix.length) {
            livePrefix = snapPrefix;
          }
          livePartial = !isLastChunk;
          callbacks.onUtteranceUpdate({
            ...utt,
            text: livePrefix,
            isPartial: livePartial,
            isScanning: true,
            spans: [...revealedSpans],
          });
        }, emitAtMs);

        // Catch any technical term whose end offset just streamed in, with realistic
        // Stage 2 detection latency (~420-660ms after spoken) and Stage 3 TTFT (~600-820ms)
        for (const sp of utt.spans) {
          const key = normalizePhraseKey(sp.phrase);
          if (triggeredKeys.has(key) || snapPrefix.length < sp.end) continue;
          triggeredKeys.add(key);

          const fullGloss = glossByKey.get(key);
          if (!fullGloss) continue;

          const termOrder = triggeredKeys.size - 1;
          const stage2LatencyMs = 430 + ((pIdx * 3 + termOrder * 7) % 4) * 65;
          const catchDelayMs = emitAtMs + stage2LatencyMs;
          lastCatchAtMs = Math.max(lastCatchAtMs, catchDelayMs);
          const glossChunks = splitGlossIntoChunks(fullGloss.gloss);

          this.schedule(() => {
            revealedSpans.push(sp);
            if (snapPrefix.length > livePrefix.length) {
              livePrefix = snapPrefix;
            }
            const allCaught = revealedSpans.length >= utt.spans.length;
            callbacks.onUtteranceUpdate({
              ...utt,
              text: livePrefix,
              isPartial: livePartial,
              isScanning: !allCaught || livePartial,
              spans: [...revealedSpans],
            });
            callbacks.onTermCaught(utt.id, sp, {
              ...fullGloss,
              gloss: "",
              status: "streaming",
            });
          }, catchDelayMs);

          // Pause for tether reach-out + card emergence + realistic Stage 3 TTFT before first token
          const stage3TtftMs = 620 + ((termOrder * 5 + pIdx) % 3) * 85;
          let gBuf = "";
          let gCursorMs = catchDelayMs + stage3TtftMs;
          for (let gIdx = 0; gIdx < glossChunks.length; gIdx++) {
            const gChunk = glossChunks[gIdx];
            gBuf += gChunk;
            const gSnap = gBuf;
            const gAt = gCursorMs;
            this.schedule(() => {
              callbacks.onGlossDelta(fullGloss.id, gSnap);
            }, gAt);
            const hasLineBreak = gChunk.includes("\n");
            const tokenPace = 42 + ((gIdx * 11 + termOrder * 5) % 4) * 8;
            gCursorMs += hasLineBreak ? tokenPace + 150 : tokenPace;
          }

          const gDoneAt = gCursorMs + 40;
          latestEventMs = Math.max(latestEventMs, gDoneAt);
          this.schedule(() => {
            callbacks.onGlossDone(fullGloss.id);
          }, gDoneAt);
        }

        cursorMs += computeDemoChunkDelayMs(chunk, cIdx);
      }

      // Finalize spoken partial state without spoiling pending delayed catches
      const finalizeAtMs = Math.max(cursorMs + 180, lastCatchAtMs + 80);
      latestEventMs = Math.max(latestEventMs, finalizeAtMs);
      this.schedule(() => {
        livePartial = false;
        callbacks.onUtteranceUpdate({
          ...utt,
          text: utt.text,
          isPartial: false,
          isScanning: false,
          spans: [...utt.spans],
        });
      }, finalizeAtMs);

      // Give the audience a natural breath to read before the next paragraph rises from the floor
      cursorMs = finalizeAtMs + 1350;
    });

    this.schedule(() => {
      this.running = false;
      callbacks.onComplete();
    }, latestEventMs + 240);
  }
}
