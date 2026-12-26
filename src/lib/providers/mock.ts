import { normalizePhraseKey, type Domain, type ScoredSpan, type TriggerResult } from "../../types";
import type { StreamGlossParams, StreamGlossResult } from "./openai";
import { detectEffectiveLang } from "./prompts";
import { offlineCue, offlineDemoTerm } from "../offlineCues";
import { offlineLabels } from "../termLabels";

export { offlineLabels };

const DEMO_GLOSSES: Record<string, { zh: string; en: string }> = {
  "take this opportunity for granted": {
    en: "You assume the chance will always be there, so you may forget to value it.",
    zh: "觉得这样的机会总会有，就可能忘了珍惜。",
  },
  "cut corners": {
    en: "You save time or money by skipping a step that matters, like testing a product.",
    zh: "为了省时省钱，把必要的步骤省掉了，比如产品没测试就交付。",
  },
  "spoil something by overdoing it": {
    en: "画蛇添足 (huà shé tiān zú) literally means drawing legs on a snake. An extra step spoils the result.",
    zh: "蛇本来没有脚，添了脚反而画错了。比喻多做一步，反倒坏了事。",
  },
  "start from scratch": {
    en: "If the first draft is unusable, you open a blank page and begin again.",
    zh: "比如初稿完全用不上，只好重新打开一张白纸，从头写起。",
  },
  "confounding variable": {
    en: "Hot days can bring more swimmers and more ice cream sales. Leave out the weather and one may seem to cause the other.",
    zh: "天热时，游泳的人和冰淇淋销量都会增加。忽略气温，就容易把两者误当成因果关系。",
  },
  "instrumental variable": {
    en: "Researchers look for an outside factor that changes the suspected cause without affecting the result any other way.",
    zh: "研究者借助一个外部因素，它能改变待研究的原因，却不会通过其他途径影响结果。",
  },
  "term sheet": {
    en: "A short list of the terms both sides are discussing, such as the investment amount and who gets paid first.",
    zh: "双方商谈时列出的交易要点，比如投资金额和分配资金时谁先拿到钱。",
  },
  "gross margin": {
    en: "If a product sells for $10 and costs $6 to make, $4 remains. That is a gross margin of 40%.",
    zh: "一件商品卖十元，生产成本六元，毛利四元，毛利率就是四成。",
  },
  "cac payback": {
    en: "An 18-month payback means it takes a year and a half to earn back what it cost to win a customer.",
    zh: "回收期十八个月，就是要用一年半才能赚回争取一位新客户花的钱。",
  },
  "interest rate swap": {
    en: "Two parties trade interest payments. For example, one pays a fixed rate and the other pays a rate that changes.",
    zh: "双方交换利息付款方式。比如一方按固定利率付息，另一方按浮动利率付息。",
  },
  "kv cache": {
    zh: "模型把前文的计算结果存起来，生成下一个词时就能直接用。",
    en: "The model saves calculations from earlier words so it can reuse them when writing the next word.",
  },
  "int4 quantization": {
    zh: "用四位整数近似表示原来的数值，省下显存，但可能损失一些精度。",
    en: "Storing numbers as four-bit integers saves memory but can lose some precision.",
  },
  "speculative decoding": {
    zh: "先快速猜出接下来几个词，再由主模型一次检查，加快生成速度。",
    en: "A fast draft guesses the next few words. The main model checks them together to save time.",
  },
  ttft: {
    zh: "从发出请求到看到回答开头，要等多久。",
    en: "Time to first token measures how long you wait for the reply to begin.",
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
    zh: "几台服务器共用一把锁。拿到锁的那台才能修改数据，其他机器先等一等。",
    en: "Several servers share a lock. Only the one holding it can change the data while the others wait.",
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
    zh: "只看期初那批客户，把增购、降级和退订都算进去，看他们现在贡献的收入是原来的百分之几。",
    en: "Compare revenue from the same group of customers over time, including upgrades, downgrades and cancellations.",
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
  { re: /\b(?:take\s+this\s+opportunity\s+for\s+granted|cut\s+corners|start\s+from\s+scratch)\b|画蛇添足/gi, depth: 0.68, domain: "everyday" },
  { re: /\b(?:confounding|instrumental)\s+variable\b|混杂变量|工具变量/gi, depth: 0.76, domain: "science" },
  { re: /\b(?:term\s+sheet|gross\s+margin)\b|投资条款清单|毛利率/gi, depth: 0.68, domain: "business" },
  { re: /\b(?:instrumental\s+convergence|reward\s+hacking|mechanistic\s+interpretability)\b/gi, depth: 0.82, domain: "science" },
  { re: /工具性趋同|工具趋同|奖励劫持|机制可解释性/g, depth: 0.82, domain: "science" },
  { re: /\b(?:KV\s+cache|INT4\s+quantization|speculative\s+decoding|PagedAttention|continuous\s+batching|distributed\s+lock|tail\s+latency|FlashAttention|backpressure|message\s+queue|TTFT|HBM|OOM|prefill|WebGPU|zk-SNARK|INT4)\b/gi, depth: 0.78, domain: "tech" },
  { re: /微服务架构|幂等性|零知识证明|算子融合|键值缓存|四位整数量化|推测解码|首字延迟|分布式锁|长尾延迟|尾延迟/g, depth: 0.62, domain: "tech" },
  { re: /\b(?:yield\s+curve|delta-neutral|gamma\s+exposure|basis\s+risk|bid-ask\s+spread|credit\s+spread|convexity|leveraged\s+buyout|EBITDA|dynamic\s+hedging|covenants)\b/gi, depth: 0.76, domain: "finance" },
  { re: /利率互换|久期错配|做市商|可转债/g, depth: 0.72, domain: "finance" },
  { re: /\b(?:CRISPR-Cas9|scRNA-seq|allosteric\s+site|pharmacokinetic|transduction\s+efficiency|siRNA|mRNA|LNP|assay|CAR-T)\b/gi, depth: 0.8, domain: "science" },
  { re: /\b(?:net\s+dollar\s+retention|B2B\s+SaaS|unit\s+economics|CAC\s+payback|LTV\/CAC|ARR)\b/gi, depth: 0.68, domain: "business" },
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

// The local model can return just "convergence", or a whole clause. In
// offline mode the full glossary phrase is the part we can actually explain.
// Keep the model's judgment for isolated words like "convexity" and "assay".
const distinctiveTerms = new Set([
  "int4", "ttft", "pagedattention", "flashattention", "webgpu", "zk-snark",
  "ebitda", "ltv/cac", "crispr-cas9", "scrna-seq", "sirna", "mrna", "car-t",
]);

export function mergeOfflineSpans(text: string, spans: ScoredSpan[]): ScoredSpan[] {
  const matches = extractTermsMock(text).spans.filter(({ phrase }) =>
    /[\s\p{Script=Han}]/u.test(phrase) || distinctiveTerms.has(normalizePhraseKey(phrase)),
  );
  if (!matches.length) return spans;
  const merged = spans.filter(span =>
    !matches.some(match => match.start < span.end && span.start < match.end),
  );
  for (const match of matches) {
    const exact = spans.find(span => span.start === match.start && span.end === match.end);
    merged.push(exact ?? match);
  }
  return merged.sort((a, b) => a.start - b.start);
}

export function offlineDefinition(phrase: string) {
  const key = normalizePhraseKey(offlineLabels(phrase)?.canonicalEn ?? phrase);
  if (Object.hasOwn(DEMO_GLOSSES, key)) return DEMO_GLOSSES[key];
  const term = offlineDemoTerm(phrase);
  return term ? { en: term.en, zh: term.zh } : offlineCue(phrase);
}

export async function streamGlossMock(params: StreamGlossParams): Promise<StreamGlossResult> {
  params.signal?.throwIfAborted();
  const t0 = performance.now();
  const hit = offlineDefinition(params.phrase);
  const zhText = hit?.zh ?? "暂无离线释义。可以查看原文了解语境。";
  const enText = hit?.en ?? "No offline definition available. See the source transcript for context.";

  let finalStr: string;
  if (params.lang === "AUTO") {
    finalStr = params.preferredLang === "ZH"
      ? `ZH: ${zhText}\nEN: ${enText}`
      : `EN: ${enText}\nZH: ${zhText}`;
  } else {
    const effLang = detectEffectiveLang(params.lang, params.context);
    finalStr = effLang === "ZH" ? zhText : enText;
  }

  // Both languages are already available. Only scripted playback simulates latency.
  params.onToken(finalStr, finalStr);
  const totalMs = Number((performance.now() - t0).toFixed(1));
  return {
    text: finalStr,
    ttftMs: totalMs,
    totalMs,
    inputTokens: 0,
    outputTokens: 0,
  };
}
