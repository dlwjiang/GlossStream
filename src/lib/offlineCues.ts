import { normalizePhraseKey, type ListenerCue } from "../types";
import { LONG_TECH_DEMO_PARAGRAPHS } from "./demoFixtures";
import { offlineLabels } from "./termLabels";

const demoByName = new Map(LONG_TECH_DEMO_PARAGRAPHS.flatMap(
  ({ terms }) => terms.map(term => [term.phrase, term] as const),
));

export function offlineDemoTerm(phrase: string) {
  const pair = offlineLabels(phrase);
  return pair && demoByName.get(pair.canonicalEn);
}

// These lines explain an already detected term. They never trigger on substrings
// of the transcript, where words such as "yield" or "cache" can change meaning.
const cues: Record<string, ListenerCue> = {
  "take this opportunity for granted": { kind: "meaning", en: "Assume this chance will always be there.", zh: "以为这样的机会总会有。" },
  "cut corners": { kind: "meaning", en: "Skip important steps to save time.", zh: "为省事，跳过必要步骤。" },
  "画蛇添足": { kind: "meaning", en: "Adding too much can spoil good work.", zh: "多此一举，反而把事弄糟。" },
  "start from scratch": { kind: "meaning", en: "Begin again with nothing to build on.", zh: "没有现成基础，从头开始。" },
  "confounding variable": { kind: "reason", en: "One factor can influence both things.", zh: "同一个因素可能同时影响两者。" },
  "instrumental variable": { kind: "meaning", en: "An outside influence helps isolate a cause.", zh: "借助外部变化来判断因果。" },
  "term sheet": { kind: "meaning", en: "The main points of a proposed deal.", zh: "双方正在商谈的交易要点。" },
  "gross margin": { kind: "meaning", en: "Revenue share left after direct product costs.", zh: "扣除产品直接成本后的收入占比。" },
  "kv cache": { kind: "reason", en: "Reusing earlier work speeds up generation.", zh: "复用之前的计算，生成更快。" },
  "int4": { kind: "meaning", en: "Each integer takes just four bits.", zh: "每个整数只占四个比特。" },
  "int4 quantization": { kind: "reason", en: "Fewer bits save memory but reduce precision.", zh: "位数减少，节省内存但精度降低。" },
  "speculative decoding": { kind: "meaning", en: "Guess several words, then check them together.", zh: "先猜后面几个词，再一起验证。" },
  "ttft": { kind: "meaning", en: "The wait before the first word appears.", zh: "从发出请求到看到首字的时间。" },
  "pagedattention": { kind: "reason", en: "Small memory blocks reduce wasted space.", zh: "用小块内存，减少空间浪费。" },
  "continuous batching": { kind: "meaning", en: "New requests fill slots as others finish.", zh: "一个请求完成，新请求立刻补位。" },
  "prefill": { kind: "meaning", en: "The model reads the prompt before replying.", zh: "模型先读入提示词，再开始回答。" },
  "backpressure": { kind: "reason", en: "Busy receivers ask senders to slow down.", zh: "接收方忙不过来，就让发送方减速。" },
  "message queue": { kind: "meaning", en: "Messages wait here until workers are ready.", zh: "消息先排队，等服务有空再处理。" },
  "oom": { kind: "meaning", en: "The program ran out of memory.", zh: "程序的可用内存耗尽了。" },
  "flashattention": { kind: "reason", en: "Keeping calculations nearby reduces memory traffic.", zh: "在芯片内计算，减少数据搬运。" },
  "hbm": { kind: "meaning", en: "Memory that moves lots of data quickly.", zh: "能快速传输大量数据的内存。" },
  "distributed lock": { kind: "meaning", en: "Different machines take turns accessing shared data.", zh: "多台机器轮流访问同一份数据。" },
  "tail latency": { kind: "significance", en: "Averages can hide the slowest requests.", zh: "平均值可能掩盖最慢的请求。" },
  "webgpu": { kind: "meaning", en: "Web apps can use the graphics processor.", zh: "网页应用也能使用显卡。" },
  "zk-snark": { kind: "meaning", en: "A compact proof that keeps inputs private.", zh: "用简短证明保护输入隐私。" },
  "微服务架构": { kind: "meaning", en: "Small independent services form one application.", zh: "多个独立的小服务组成一个应用。" },
  "幂等性": { kind: "meaning", en: "Repeating the operation has the same effect.", zh: "重复操作和做一次效果相同。" },
  "零知识证明": { kind: "meaning", en: "Prove a claim without revealing the secret.", zh: "证明说法成立，同时保守秘密。" },
  "算子融合": { kind: "reason", en: "Combining steps cuts intermediate data transfers.", zh: "合并计算步骤，减少中间数据搬运。" },

  "yield curve": { kind: "comparison", en: "Compare bond yields across different repayment dates.", zh: "比较不同到期期限的债券收益率。" },
  "delta-neutral": { kind: "meaning", en: "Small price moves have little immediate effect.", zh: "价格小幅涨跌时，持仓价值变化小。" },
  "gamma exposure": { kind: "meaning", en: "Price moves change the position’s sensitivity.", zh: "价格变化也会改变持仓的敏感度。" },
  "basis risk": { kind: "reason", en: "The hedge and asset can diverge.", zh: "对冲工具和资产的价格可能不同步。" },
  "bid-ask spread": { kind: "comparison", en: "Highest buying price versus lowest selling price.", zh: "最高买价和最低卖价之间的差额。" },
  "credit spread": { kind: "meaning", en: "Extra yield for taking on credit risk.", zh: "承担信用风险换来的额外收益率。" },
  "convexity": { kind: "meaning", en: "Bond prices respond unevenly to yield changes.", zh: "收益率同幅涨跌，债券价格反应不同。" },
  "leveraged buyout": { kind: "meaning", en: "Buying a company largely with borrowed money.", zh: "主要靠借钱收购一家公司。" },
  "ebitda": { kind: "meaning", en: "Earnings before interest, taxes, depreciation and amortization.", zh: "扣除利息、税、折旧和摊销前的利润。" },
  "dynamic hedging": { kind: "reason", en: "Adjust protection as market conditions change.", zh: "随市场变化调整对冲头寸。" },
  "covenants": { kind: "meaning", en: "Conditions the borrower agrees to meet.", zh: "借款人承诺遵守的条件。" },
  "利率互换": { kind: "meaning", en: "Two parties exchange interest payment streams.", zh: "双方交换各自要付的利息。" },
  "久期错配": { kind: "reason", en: "Interest rates affect the two sides differently.", zh: "两边对利率变化的敏感度不同。" },
  "做市商": { kind: "meaning", en: "Traders who quote both buying and selling prices.", zh: "同时报出买价和卖价的交易商。" },
  "可转债": { kind: "meaning", en: "A bond exchangeable for company shares.", zh: "可按约定换成股票的债券。" },

  "net dollar retention": { kind: "significance", en: "Above 100% means existing customer revenue grew.", zh: "超过100%，老客户贡献更多收入。" },
  "b2b saas": { kind: "meaning", en: "Companies subscribe to software delivered online.", zh: "企业订阅在线软件服务。" },
  "unit economics": { kind: "meaning", en: "Revenue and costs for one customer or sale.", zh: "看单个客户或单笔交易的收入成本。" },
  "cac payback": { kind: "meaning", en: "Time to recover the cost of acquiring customers.", zh: "赚回获客成本需要多久。" },
  "ltv/cac": { kind: "comparison", en: "Compare lifetime customer value with acquisition cost.", zh: "比较客户终身价值和获客成本。" },
  "arr": { kind: "meaning", en: "Recurring revenue expressed as a yearly amount.", zh: "将经常性收入折算成一年的金额。" },

  "crispr-cas9": { kind: "meaning", en: "A tool for editing genetic material.", zh: "一种编辑遗传物质的工具。" },
  "scrna-seq": { kind: "meaning", en: "Shows which genes are active in individual cells.", zh: "看单个细胞中哪些基因活跃。" },
  "allosteric site": { kind: "meaning", en: "A separate control point on a protein.", zh: "蛋白质上另一个调节功能的位置。" },
  "pharmacokinetic": { kind: "meaning", en: "How the body handles a drug over time.", zh: "药物进入人体后的变化过程。" },
  "transduction efficiency": { kind: "meaning", en: "How effectively genetic material reaches cells.", zh: "遗传物质进入细胞的效率。" },
  "sirna": { kind: "meaning", en: "Short RNA that reduces gene expression.", zh: "能降低基因表达的短链核糖核酸。" },
  "mrna": { kind: "meaning", en: "Carries the instructions for making proteins.", zh: "传递制造蛋白质所需的信息。" },
  "lnp": { kind: "meaning", en: "Tiny fat-based particles that carry fragile cargo.", zh: "包裹易损物质的微小脂质颗粒。" },
  "assay": { kind: "meaning", en: "A test that measures a specific property.", zh: "测量某项特性的实验。" },
  "car-t": { kind: "meaning", en: "Immune cells modified to recognize specific targets.", zh: "经过改造、能识别特定目标的免疫细胞。" },
};

export function offlineCue(phrase: string): ListenerCue | undefined {
  const pair = offlineLabels(phrase);
  const key = normalizePhraseKey(pair?.canonicalEn ?? phrase);
  if (Object.hasOwn(cues, key)) return cues[key];
  if (pair && Object.hasOwn(cues, pair.canonicalZh)) return cues[pair.canonicalZh];
  return offlineDemoTerm(phrase)?.cue;
}
