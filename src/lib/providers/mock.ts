import type { Domain, ScoredSpan, TriggerResult } from "../../types";
import type { StreamGlossParams, StreamGlossResult } from "./openai";
import { detectEffectiveLang } from "./prompts";
import { offlineCue } from "../offlineCues";

const DEMO_GLOSSES: Record<string, { zh: string; en: string }> = {
  "kv cache": {
    zh: "大语言模型推理时缓存历史词元的键值向量，避免每生成一个新词都重复计算全部上文。",
    en: "Cached attention key/value tensors from prior tokens so autoregressive decoding skips recomputing the whole prompt.",
  },
  "int4 quantization": {
    zh: "将模型权重压缩为 4 位整数表示，用极小精度损失换取显存减半与更高推理吞吐。",
    en: "Compressing neural network weights to 4-bit integers to slash memory bandwidth and accelerate inference.",
  },
  "speculative decoding": {
    zh: "先用极小草稿模型快速猜出多个后续词元，再由大模型单次并行验证，在不改输出分布下提速。",
    en: "Drafting multiple tokens cheaply with a tiny model and verifying them in parallel with the target model for lossless speedup.",
  },
  ttft: {
    zh: "首字延迟（Time To First Token），指发出请求到屏幕吐出第一个生成词元的等待时间。",
    en: "Time To First Token — the latency from sending a prompt until the first generated token streams back.",
  },
  pagedattention: {
    zh: "借鉴操作系统虚拟内存分页机制管理 KV cache，消除显存碎片并大幅提升并发批处理能力。",
    en: "An OS-inspired virtual paging scheme for KV cache blocks that eliminates GPU memory fragmentation during serving.",
  },
  "continuous batching": {
    zh: "在每个解码步动态插入新请求并移出已完成序列，避免整批请求等待最长回复而浪费算力。",
    en: "Iteration-level scheduling that swaps completed sequences out and new requests in at every token step.",
  },
  prefill: {
    zh: "模型并行处理整段输入提示词并构建初始 KV cache 的计算密集型阶段。",
    en: "The compute-bound initial pass that processes all prompt tokens in parallel to build the starting KV cache.",
  },
  backpressure: {
    zh: "当下游消费速度跟不上上游生产时向上传递限流信号，防止队列积压引发雪崩或内存溢出。",
    en: "A flow-control signal from an overloaded consumer telling upstream producers to slow down before buffers overflow.",
  },
  oom: {
    zh: "内存溢出（Out Of Memory），进程申请内存超出上限被系统强制终止的故障状态。",
    en: "Out Of Memory — a fatal failure when a process exhausts available RAM or GPU VRAM and gets terminated.",
  },
  flashattention: {
    zh: "通过分块计算把注意力留在 GPU 高速片上 SRAM 内完成，大幅减少读写高带宽显存的瓶颈。",
    en: "An IO-aware tiled attention algorithm that keeps intermediates in fast on-chip SRAM to cut HBM traffic.",
  },
  hbm: {
    zh: "高带宽显存（High Bandwidth Memory），通过 3D 堆叠芯片为 AI 加速器提供极高内存吞吐。",
    en: "High Bandwidth Memory — 3D-stacked DRAM delivering extreme memory throughput for modern GPUs.",
  },
  "distributed lock": {
    zh: "跨多台服务器协调共享资源互斥访问的同步机制，防止并发写入导致数据竞争与状态错乱。",
    en: "A cross-node coordination primitive ensuring only one service instance mutates a shared resource at a time.",
  },
  "tail latency": {
    zh: "最慢那极少数请求（如 p99）所经历的高延迟，在高并发扇出调用中往往决定整体体验。",
    en: "The high latency experienced by the slowest fraction of requests (e.g. p99), which dominates user experience at scale.",
  },
  "yield curve": {
    zh: "不同到期期限债券收益率连成的曲线，当短期利率高于长期利率时称为倒挂，常预示衰退风险。",
    en: "A plot of bond yields across maturities whose inversion often signals expected economic slowdown.",
  },
  "delta-neutral": {
    zh: "通过配平头寸使组合对标的资产小幅价格涨跌几乎不敏感，只赚取波动率或时间价值收益。",
    en: "A hedged portfolio balanced so small directional moves in the underlying asset leave total value unchanged.",
  },
  "gamma exposure": {
    zh: "期权组合的 Delta 随标的价格变动而加速变化的风险敞口，在剧烈波动时会放大对冲成本。",
    en: "Sensitivity of a portfolio's delta to underlying price swings, which accelerates hedging needs in volatile markets.",
  },
  "net dollar retention": {
    zh: "衡量老客户在扣除流失后通过增购与升级带来的年度净收入留存率，超过 100% 代表内生扩张。",
    en: "The share of recurring revenue kept from existing customers after upgrades and churn; above 100% signals organic expansion.",
  },
  "basis risk": {
    zh: "用于对冲的衍生品价格与被对冲现货资产价格变动不完全同步所带来的残留风险。",
    en: "Residual mismatch risk when a hedging instrument's price does not move in lockstep with the underlying exposure.",
  },
  "bid-ask spread": {
    zh: "市场上买方最高出价与卖方最低要价之间的差额，直接反映流动性松紧与即时交易成本。",
    en: "The gap between the highest buyer bid and lowest seller ask, reflecting market liquidity and trading cost.",
  },
  ebitda: {
    zh: "息税折旧摊销前利润，用于衡量剔除资本结构与会计折旧影响后的核心经营现金盈利能力。",
    en: "Earnings before interest, taxes, depreciation, and amortization — a proxy for core operating cash profitability.",
  },
  convexity: {
    zh: "衡量债券价格对利率变动的二阶曲率敏感度，正凸性意味着利率下降时涨幅大于上升时跌幅。",
    en: "The curvature of a bond's price-yield relationship, giving extra upside when rates fall versus downside when they rise.",
  },
  "crispr-cas9": {
    zh: "一种由向导 RNA 精准定位并由 Cas9 酶切割特定 DNA 序列的可编程基因编辑工具。",
    en: "A programmable gene-editing system using guide RNA to direct the Cas9 enzyme to cut targeted DNA sequences.",
  },
  "scrna-seq": {
    zh: "单细胞 RNA 测序技术，可在单个细胞分辨率上测量基因表达谱以识别异质细胞亚群。",
    en: "Single-cell RNA sequencing that profiles gene expression cell by cell to uncover distinct cellular subpopulations.",
  },
  lnp: {
    zh: "脂质纳米颗粒，包裹并保护易降解的 mRNA/siRNA 药物使其安全穿越细胞膜进入靶细胞。",
    en: "Lipid nanoparticles that protect fragile RNA payloads and deliver them safely across cell membranes.",
  },
  "allosteric site": {
    zh: "蛋白质上位于活性催化位点之外的调控结合口袋，小分子结合后可通过变构效应开启或抑制酶活。",
    en: "A regulatory binding pocket separate from an enzyme's active site that modulates protein activity via shape change.",
  },
};

const DEMO_PATTERN_LIST: { re: RegExp; depth: number; domain: Domain }[] = [
  { re: /\b(?:KV cache|INT4 quantization|speculative decoding|PagedAttention|continuous batching|distributed lock|tail latency|FlashAttention|backpressure|message queue|TTFT|HBM|OOM|prefill|WebGPU|zk-SNARK|INT4)\b/gi, depth: 0.78, domain: "tech" },
  { re: /微服务架构|幂等性|零知识证明|算子融合/g, depth: 0.62, domain: "tech" },
  { re: /\b(?:yield curve|delta-neutral|gamma exposure|basis risk|bid-ask spread|credit spread|convexity|leveraged buyout|EBITDA|dynamic hedging|covenants)\b/gi, depth: 0.76, domain: "finance" },
  { re: /利率互换|久期错配|做市商|可转债/g, depth: 0.72, domain: "finance" },
  { re: /\b(?:CRISPR-Cas9|scRNA-seq|allosteric site|pharmacokinetic|transduction efficiency|siRNA|mRNA|LNP|assay|CAR-T)\b/gi, depth: 0.8, domain: "science" },
  { re: /\b(?:net dollar retention|B2B SaaS|unit economics|CAC payback|LTV\/CAC|ARR)\b/gi, depth: 0.68, domain: "business" },
];

export function extractTermsMock(text: string): TriggerResult {
  const t0 = performance.now();
  const spans: ScoredSpan[] = [];
  const occupied: [number, number][] = [];
  const domVotes: Record<Domain, number> = {
    tech: 0,
    finance: 0,
    science: 0,
    business: 0,
    everyday: 0,
  };

  for (const rule of DEMO_PATTERN_LIST) {
    rule.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.re.exec(text)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (occupied.some(([os, oe]) => !(end <= os || start >= oe))) continue;
      occupied.push([start, end]);
      domVotes[rule.domain] += 1;
      spans.push({
        start,
        end,
        phrase: m[0],
        depth: rule.depth,
        conf: 0.88,
      });
    }
  }
  spans.sort((a, b) => a.start - b.start);
  let domain: Domain = "everyday";
  let best = 0;
  for (const d of ["tech", "finance", "science", "business"] as const) {
    if (domVotes[d] > best) {
      best = domVotes[d];
      domain = d;
    }
  }
  return {
    spans,
    domain,
    latencyMs: Number((performance.now() - t0).toFixed(1)),
    provider: "mock",
    model: "heuristic-demo",
    savedCloudCall: true,
  };
}

export function offlineDefinition(phrase: string) {
  const key = phrase.trim().toLowerCase();
  return Object.hasOwn(DEMO_GLOSSES, key) ? DEMO_GLOSSES[key] : offlineCue(phrase);
}

export async function streamGlossMock(params: StreamGlossParams): Promise<StreamGlossResult> {
  const t0 = performance.now();
  const hit = offlineDefinition(params.phrase);
  const zhText = hit?.zh ?? "暂无离线释义。可以查看原文了解语境。";
  const enText = hit?.en ?? "No offline definition available. See the source transcript for context.";

  let finalStr: string;
  let step: number;
  if (params.lang === "AUTO") {
    finalStr = params.preferredLang === "ZH"
      ? `ZH: ${zhText}\nEN: ${enText}`
      : `EN: ${enText}\nZH: ${zhText}`;
    step = 6;
  } else {
    const effLang = detectEffectiveLang(params.lang, params.context);
    finalStr = effLang === "ZH" ? zhText : enText;
    step = effLang === "ZH" ? 3 : 6;
  }

  // Stream in tiny chunks to exercise real SSE UI responsiveness
  let built = "";
  let ttftMs = 0;
  for (let i = 0; i < finalStr.length; i += step) {
    if (params.signal?.aborted) break;
    await new Promise((r) => setTimeout(r, 12));
    const delta = finalStr.slice(i, i + step);
    if (!ttftMs) ttftMs = Number((performance.now() - t0).toFixed(1));
    built += delta;
    params.onToken(delta, built);
  }
  const totalMs = Number((performance.now() - t0).toFixed(1));
  return {
    text: built || finalStr,
    ttftMs: ttftMs || totalMs,
    totalMs,
    inputTokens: 0,
    outputTokens: 0,
  };
}
