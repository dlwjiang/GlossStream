import { offlineLabels } from "./termLabels";
import { normalizePhraseKey, type Domain, type GlossEntry, type ListenerCue, type ScoredSpan, type Utterance } from "../types";

interface DemoTermSeed {
  phrase: string;
  // Script-specific meanings must stay separate from the general speech dictionary.
  canonicalEn?: string;
  canonicalZh?: string;
  depth: number;
  en: string;
  zh: string;
  /** Only the term that helps the audience follow this passage gets a live cue. */
  cue?: ListenerCue;
}

interface DemoParagraphSeed {
  domain: Domain;
  text: string;
  terms: DemoTermSeed[];
}

export type DemoScript = "intro-en" | "intro-zh" | "long";

type Bilingual = { en: string; zh: string };

// Pair each sentence with a recap of only what the listener knows at that point.
export const INTRO_DEMO_PARAGRAPHS: {
  sentences: (Bilingual & { recap: Bilingual })[];
  terms: (Omit<DemoTermSeed, "phrase"> & { phrase: Bilingual })[];
}[] = [
  {
    sentences: [
      {
        en: "Imagine your online store tracks checkout times, including tail latency.",
        zh: "假设你负责一家网店的结账流程，正在关注长尾延迟。",
        recap: { en: "The store is looking at how long its slowest checkouts take.", zh: "这家网店在看结账最慢的顾客要等多久。" },
      },
      {
        en: "The dashboard shows an average wait of just over a second.",
        zh: "团队的监控面板显示，顾客从点击付款到看到结果，平均等待时间只有一秒多。",
        recap: { en: "The average checkout takes a little over one second.", zh: "结账的平均等待时间只有一秒多。" },
      },
      {
        en: "Yet one shopper says she waited eleven seconds for the page to confirm her payment.",
        zh: "可有位顾客说，她按下付款按钮以后，等了整整十一秒才看到支付成功的提示。",
        recap: { en: "One shopper reports an eleven-second wait despite an average close to one second.", zh: "平均只等一秒多，可一位顾客说她等了十一秒。" },
      },
    ],
    terms: [
      {
        phrase: { en: "tail latency", zh: "长尾延迟" },
        depth: 0.64,
        cue: { kind: "meaning", en: "How long the slowest checkouts take.", zh: "结账最慢的顾客要等多久。" },
        en: "Sort the checkout times from shortest to longest. The longest waits sit at the tail of that list.",
        zh: "把结账用时从短到长排好，排在末尾的就是等待最久的那些订单。",
      },
      {
        phrase: { en: "average wait", zh: "平均等待时间" },
        depth: 0.42,
        en: "Add up all the waiting times and divide by the number of checkouts.",
        zh: "把每笔订单的等待时间加起来，再除以订单总数。",
      },
    ],
  },
  {
    sentences: [
      {
        en: "How could both numbers be right?",
        zh: "听上去有点矛盾，这两个数字怎么会都对呢？",
        recap: { en: "The average covers many orders. One shopper waited eleven seconds.", zh: "平均值算的是许多笔订单，而这位顾客等了十一秒。" },
      },
      {
        en: "Picture a hundred shoppers.",
        zh: "我们来算一笔账，假设正好有一百位顾客付款。",
        recap: { en: "The speaker uses a hundred imaginary checkouts to explore the gap.", zh: "讲者用一百位顾客结账的例子来解释差距。" },
      },
      {
        en: "Ninety-nine wait one second each and one waits eleven.",
        zh: "九十九个人各等一秒，还有一个人等了十一秒。",
        recap: { en: "In this example, just one shopper out of a hundred waits longer than a second.", zh: "这个例子里，一百人中只有一人等了超过一秒。" },
      },
      {
        en: "Those ten extra seconds add just a tenth of a second to the average.",
        zh: "多出来的十秒分摊给一百个人，平均值只增加了零点一秒。",
        recap: { en: "One eleven-second wait lifts the average for a hundred shoppers from one second to 1.1 seconds.", zh: "一人等了十一秒，一百人的平均用时只从一秒升到一点一秒。" },
      },
    ],
    terms: [
      {
        phrase: { en: "both numbers", zh: "这两个数字" },
        depth: 0.42,
        cue: { kind: "reference", en: "The average and her eleven-second wait.", zh: "平均一秒多，她却等了十一秒。" },
        en: "The dashboard combines many checkouts. The shopper is describing just her own.",
        zh: "面板上是许多笔订单的平均用时，顾客讲的是她自己那一笔。",
      },
      {
        phrase: { en: "a tenth of a second", zh: "零点一秒" },
        depth: 0.42,
        en: "Dividing ten extra seconds by a hundred shoppers gives 0.1 seconds per shopper.",
        zh: "把多等的十秒除以一百人，每人平均多等零点一秒。",
      },
    ],
  },
  {
    sentences: [
      {
        en: "So what happens if we only watch the average?",
        zh: "那么，如果我们只看平均值，又会漏掉什么呢？",
        recap: { en: "One shopper’s long wait barely moved the average.", zh: "一位顾客等了很久，平均值却几乎没变。" },
      },
      {
        en: "We might celebrate a faster checkout while the slowest waits barely change.",
        zh: "团队可能正为结账变快而高兴，等得最久的顾客却几乎没有感到变化。",
        recap: { en: "Average checkout time can improve while the longest waits stay much the same.", zh: "平均用时可能缩短，最久的等待却几乎没变。" },
      },
      {
        en: "Alongside the average, count how many shoppers wait longer than five seconds.",
        zh: "所以除了看平均用时，还可以数一数，有多少位顾客等了超过五秒。",
        recap: { en: "The speaker suggests tracking waits over five seconds alongside the average.", zh: "讲者建议同时看平均用时和等待超过五秒的人数。" },
      },
    ],
    terms: [
      {
        phrase: { en: "only watch the average", zh: "只看平均值" },
        depth: 0.42,
        cue: { kind: "significance", en: "Long waits might escape the team’s notice.", zh: "团队可能漏掉少数人的漫长等待。" },
        en: "A single average hides how much waiting times vary from one shopper to another.",
        zh: "一个平均值无法显示不同顾客的等待时间究竟相差多少。",
      },
    ],
  },
];

export const LONG_TECH_DEMO_PARAGRAPHS: DemoParagraphSeed[] = [
  // 1. LLM Inference Architecture
  {
    domain: "tech",
    text: "在现代大语言模型推理架构中，服务端性能往往取决于 prefill 阶段的计算效率以及 decode 阶段的 KV cache 复用。为了把首字延迟 TTFT 和单 token 延迟同时压低，团队通常会引入 speculative decoding，用小型草稿模型提前猜测多个后续词元再由大模型并行验证。",
    terms: [
      {
        phrase: "prefill",
        cue: { kind: "meaning", en: "The model reads the prompt before replying.", zh: "模型先读完输入，再开始回答。" },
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
  // 2. GPU Memory & Kernel Fusion
  {
    domain: "tech",
    text: "当模型规模跨过百亿参数后，推理瓶颈会迅速从算力受限转为 memory bandwidth bound，也就是每次生成一个词元都要把权重从显存搬运一遍。通过 FP8 quantization 压缩权重体积，再结合 FlashAttention 在片上 SRAM 内分块融合计算，我们可以大幅提升算子的 arithmetic intensity。",
    terms: [
      {
        phrase: "memory bandwidth bound",
        cue: { kind: "comparison", en: "Moving data takes longer than computing.", zh: "搬运数据比计算更耗时。" },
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
        canonicalZh: "分块注意力算法",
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
  // 3. Distributed Systems & Latency
  {
    domain: "tech",
    text: "落到多机集群部署时，哪怕单节点平均延迟很漂亮，长尾抖动依然会拖垮整体体验，这就是分布式系统里最棘手的 tail latency。如果我们用粗粒度的 distributed lock 协调共享队列，又缺乏上游 backpressure 机制，一次短暂的垃圾回收停顿就足以引发级联超时。",
    terms: [
      {
        phrase: "tail latency",
        cue: { kind: "significance", en: "Averages can hide the slowest requests.", zh: "平均值可能掩盖最慢的请求。" },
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
  // 4. Quantitative Finance & Market Making
  {
    domain: "finance",
    text: "同样的实时延迟敏感性也出现在量化交易和做市系统中。当宏观预期突然引发 yield curve 倒挂时，跨市场对冲头寸会立刻暴露出显著的 basis risk，做市商为了控制逆向选择成本，往往会在毫秒级内主动拉宽盘口的 bid-ask spread。",
    terms: [
      {
        phrase: "yield curve",
        depth: 0.62,
        en: "A curve plotting bond interest rates across maturities; an inversion (short rates above long rates) often signals recession expectations.",
        zh: "收益率曲线，展示不同期限债券利率的走势，倒挂通常反映市场对经济衰退的预期。",
      },
      {
        phrase: "basis risk",
        cue: { kind: "reason", en: "The hedge can move out of sync.", zh: "对冲工具和资产的价格可能不同步。" },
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
  // 5. AI Alignment & Interpretability
  {
    domain: "science",
    text: "从系统对齐的角度看，随着自主智能体被赋予更长周期的优化目标，研究者越来越关注 instrumental convergence 与 reward hacking 这类涌现失效模式。要让系统在真实世界里可验证、可审计，底层模型的 mechanistic interpretability 正在成为工程刚需。",
    terms: [
      {
        phrase: "instrumental convergence",
        cue: { kind: "meaning", en: "Different goals can favor the same tactics.", zh: "目标不同，手段却可能相同。" },
        depth: 0.82,
        en: "Two AIs with different goals might both seek more resources or try to stay running.",
        zh: "哪怕两个 AI 的目标不同，它们也可能都想获得更多资源，或避免被关掉。",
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
  // 6. Sparse Scaling & Mixture of Experts
  {
    domain: "tech",
    text: "回到前沿模型的稀疏扩展路线，如今主流架构几乎都转向了 Mixture of Experts，让每个词元只激活少数子网络。但一旦路由分布倾斜，就会出现热点卡拥堵，所以训练时必须加入辅助的 load balancing loss，并在部署期用 expert parallelism 配合高效的 all-to-all communication 隐藏跨卡开销。",
    terms: [
      {
        phrase: "Mixture of Experts",
        depth: 0.66,
        en: "A sparse neural architecture where a gating router sends each token to only a small subset of specialized feed-forward subnetworks.",
        zh: "混合专家架构，通过门控路由让每个词元只激活少数子网络，以低激活算力撬动超大参数量。",
      },
      {
        phrase: "load balancing loss",
        cue: { kind: "reason", en: "Spreading work keeps individual chips from overloading.", zh: "分散任务，避免个别芯片过载。" },
        depth: 0.74,
        en: "An auxiliary training penalty that encourages the router to distribute tokens evenly across all experts instead of collapsing onto a few.",
        zh: "负载均衡损失，用于在训练中惩罚路由倾斜，防止流量过度集中在少数专家导致路由坍塌。",
      },
      {
        phrase: "expert parallelism",
        depth: 0.76,
        en: "Sharding distinct MoE experts across separate GPUs so each device stores and computes only its assigned subset of experts.",
        zh: "专家并行，将不同专家模块拆分到多张 GPU 上各自存储和计算以突破单卡显存限制。",
      },
      {
        phrase: "all-to-all communication",
        depth: 0.72,
        en: "A collective networking pattern where every GPU exchanges distinct token payloads with every other GPU in the group.",
        zh: "全对全通信，集群中每张卡都要与其余所有卡互相交换不同的词元分片数据。",
      },
    ],
  },
  // 7. Post-Training & Reasoning RL
  {
    domain: "science",
    text: "预训练赋予了模型广博的知识底座，而真正让推理能力跃迁的往往是后训练阶段的强化学习。传统流程依赖人工偏好标注的 RLHF 和独立训练的 reward model，为了防止策略漂移过远还要约束 KL divergence；而近年的 GRPO 直接在同组采样中做相对优势归一化，省掉了庞大的价值网络。",
    terms: [
      {
        phrase: "RLHF",
        depth: 0.58,
        en: "Reinforcement Learning from Human Feedback: aligning model outputs with human preferences by optimizing against a learned preference signal.",
        zh: "基于人类反馈的强化学习，通过人类偏好信号微调模型使其输出更符合预期。",
      },
      {
        phrase: "reward model",
        depth: 0.62,
        en: "A neural scorer trained on pairwise human rankings to predict how helpful or accurate a candidate model response is.",
        zh: "奖励模型，根据人类偏好对比数据训练出的打分器，用来评估生成回答的质量。",
      },
      {
        phrase: "KL divergence",
        cue: { kind: "meaning", en: "It measures drift from the original model.", zh: "衡量新模型偏离原模型有多远。" },
        depth: 0.74,
        en: "Kullback–Leibler divergence: a measure of how much one probability distribution diverges from a reference distribution, used to regularize RL updates.",
        zh: "KL 散度，衡量更新后的策略分布相对参考模型偏离程度的统计距离，用来防止模式崩塌。",
      },
      {
        phrase: "GRPO",
        depth: 0.8,
        en: "Group Relative Policy Optimization: an RL algorithm that normalizes rewards across a group of sampled completions instead of training a separate critic.",
        zh: "群组相对策略优化，通过对同一提示词下多条采样结果的组内相对打分来估计优势，无需独立价值网络。",
      },
    ],
  },
  // 8. Long-Context & Attention Engineering
  {
    domain: "tech",
    text: "当上下文窗口拉长到百万词元级别，位置编码外推与显存占用立刻成为双刃剑。工程上普遍采用 RoPE 旋转位置编码配合 Grouped-Query Attention 来压缩键值头数量，并在多卡之间通过 ring attention 流水线传递键值块；即便如此，长序列检索中依然要警惕隐蔽的 context rot 现象。",
    terms: [
      {
        phrase: "RoPE",
        canonicalZh: "旋转位置编码",
        depth: 0.72,
        en: "Rotary Position Embedding: encodes token positions by rotating query and key vectors in 2D subspaces so attention naturally captures relative distance.",
        zh: "旋转位置编码，通过对查询与键向量施加复数旋转来在注意力点积中自然引入相对位置信息。",
      },
      {
        phrase: "Grouped-Query Attention",
        cue: { kind: "reason", en: "Sharing cached data saves memory.", zh: "多组查询共用缓存，节省显存。" },
        depth: 0.74,
        en: "An attention variant where multiple query heads share a smaller set of key and value heads, sharply reducing cache memory with minimal quality loss.",
        zh: "分组查询注意力，让多个查询头共享更少的键值头，在几乎不损精度的前提下大幅压缩缓存体积。",
      },
      {
        phrase: "ring attention",
        depth: 0.78,
        en: "Distributing very long sequences across devices arranged in a logical ring, overlapping key-value block transfers with local attention computation.",
        zh: "环形注意力，将超长序列切分到逻辑环上的多张显卡，让块间通信与本地注意力计算完全重叠。",
      },
      {
        phrase: "context rot",
        depth: 0.68,
        en: "The gradual degradation in reasoning and retrieval accuracy as a prompt fills up with noisy or distantly separated tokens.",
        zh: "上下文衰减，指输入窗口不断拉长并堆积冗余信息后，模型精准检索与推理能力明显滑坡的现象。",
      },
    ],
  },
  // 9. Datacenter Fabrics & Parallel Training
  {
    domain: "tech",
    text: "把视角下沉到万卡训练集群的物理互连，节点内依靠高带宽 NVLink 支撑细粒度的 tensor parallelism，跨节点则通过无损的 InfiniBand 承载梯度同步。如果流水线切分不均，大量显卡会在前向与反向交界处陷入空转，形成吞噬算力利用率的 pipeline bubble。",
    terms: [
      {
        phrase: "NVLink",
        canonicalZh: "英伟达高速互连",
        depth: 0.62,
        en: "NVIDIA's high-speed direct GPU-to-GPU interconnect offering vastly higher bandwidth and lower latency than PCIe.",
        zh: "英伟达高速 GPU 直连总线，带宽与延迟远优于传统 PCIe，用于机内多卡高速通信。",
      },
      {
        phrase: "tensor parallelism",
        cue: { kind: "meaning", en: "Multiple chips share one layer’s calculations.", zh: "多块显卡分担同一层的计算。" },
        depth: 0.7,
        en: "Splitting individual layer weight matrices across multiple GPUs so each matrix multiplication executes collaboratively in parallel.",
        zh: "张量并行，将单个神经网络层的权重矩阵切分到多张卡上协同完成矩阵乘法。",
      },
      {
        phrase: "InfiniBand",
        canonicalZh: "高速互连网络",
        depth: 0.66,
        en: "A low-latency, RDMA-capable datacenter networking standard built for tightly coupled HPC and AI training clusters.",
        zh: "无限带宽高速网络标准，支持原生 RDMA 与极低延迟，是大型 AI 训练集群跨节点互连的主力。",
      },
      {
        phrase: "pipeline bubble",
        depth: 0.74,
        en: "Idle GPU time spent waiting for upstream or downstream microbatches during pipeline-parallel training stages.",
        zh: "流水线气泡，指流水线并行中各阶段显卡等待前后微批次数据而产生的空闲算力浪费。",
      },
    ],
  },
  // 10. Storage Engines & Databases
  {
    domain: "tech",
    text: "不仅 AI 集群如此，现代云原生数据库同样在 IO 路径上做极致权衡。高吞吐写入引擎常用顺序追加的 LSM-tree 搭配崩溃恢复所需的 WAL 日志，但后台多层合并不可避免地带来 write amplification；而在并发读取侧，则通过 MVCC 让读写事务互不阻塞。",
    terms: [
      {
        phrase: "LSM-tree",
        depth: 0.72,
        en: "Log-Structured Merge-tree: a storage structure that buffers writes in memory and flushes sorted immutable files sequentially to disk.",
        zh: "日志结构合并树，将随机写转为内存缓冲加磁盘顺序追加的存储引擎结构，适合写密集场景。",
      },
      {
        phrase: "WAL",
        canonicalZh: "预写式日志",
        cue: { kind: "reason", en: "Logging changes first enables recovery after crashes.", zh: "先记下改动，崩溃后能恢复。" },
        depth: 0.62,
        en: "Write-Ahead Log: an append-only durability log recording changes before data pages are updated so crashes can replay cleanly.",
        zh: "预写式日志，在修改正式数据页前先顺序落盘变更记录，确保宕机后能无损恢复。",
      },
      {
        phrase: "write amplification",
        depth: 0.7,
        en: "The ratio of total physical bytes written to storage versus logical bytes written by the application, often elevated by compaction.",
        zh: "写放大，指底层闪存或磁盘实际写入量远高于应用逻辑写入量的现象，常见于后台压缩合并。",
      },
      {
        phrase: "MVCC",
        depth: 0.72,
        en: "Multi-Version Concurrency Control: keeping multiple timestamped row snapshots so readers never block writers and vice versa.",
        zh: "多版本并发控制，通过保留数据行的多个历史快照实现读写事务并行而不互相加锁阻塞。",
      },
    ],
  },
  // 11. Distributed Consensus & Replication
  {
    domain: "tech",
    text: "当数据需要跨可用区容灾复制时，共识协议就成了系统的生命线。工程团队偏爱状态机清晰的 Raft 协议，每次提交都要求获得多数派 quorum 的确认才能对外保证严格的 linearizability；一旦跨机房链路发生非对称分区，心跳机制必须严防双主同时写入的 split-brain 灾难。",
    terms: [
      {
        phrase: "Raft",
        canonicalZh: "共识算法",
        depth: 0.64,
        en: "A leader-based distributed consensus algorithm designed for understandability, separating leader election from log replication.",
        zh: "一种以易理解著称的主从式分布式共识算法，将选主与日志复制解耦以保证集群一致。",
      },
      {
        phrase: "quorum",
        canonicalZh: "法定人数",
        cue: { kind: "meaning", en: "In Raft, a majority must agree.", zh: "这里需要多数节点同意。" },
        depth: 0.62,
        en: "The minimum majority of nodes required to agree on a read or write so any two quorums intersect at least one up-to-date node.",
        zh: "法定多数派，读写操作必须获得超过半数节点确认，确保任意两次多数派必然存在交集。",
      },
      {
        phrase: "linearizability",
        depth: 0.78,
        en: "The strongest single-object consistency model: every operation appears to take effect atomically at one point between its call and return.",
        zh: "线性一致性，最强的单对象一致性模型，保证所有并发读写看起来像按真实时间顺序原子生效。",
      },
      {
        phrase: "split-brain",
        canonicalZh: "脑裂",
        depth: 0.66,
        en: "A failure mode where a network partition causes two sub-clusters to each believe they are the sole active leader, risking data divergence.",
        zh: "脑裂现象，网络分区导致集群分裂为两个互不连通的子群并同时自认为主节点，极易破坏数据一致。",
      },
    ],
  },
  // 12. Modern Transport & Networking
  {
    domain: "tech",
    text: "把数据从服务端稳定送到用户终端，传输层协议的演进同样立竿见影。基于 UDP 的 QUIC 彻底消除了 TCP 在单连接多流复用下的 head-of-line blocking，并能灵活切换更敏锐的 congestion control 算法；而在内核收发路径上，采用 zero-copy 绕过冗余内存拷贝能直接省下可观的 CPU 周期。",
    terms: [
      {
        phrase: "QUIC",
        canonicalZh: "快速传输协议",
        depth: 0.6,
        en: "A UDP-based encrypted transport protocol powering HTTP/3 with faster handshakes, connection migration, and independent stream multiplexing.",
        zh: "基于 UDP 的现代加密传输协议，支撑 HTTP/3，具备快速建连、连接迁移和独立多路复用特性。",
      },
      {
        phrase: "head-of-line blocking",
        cue: { kind: "meaning", en: "One lost packet can stall unrelated streams.", zh: "丢一个包，别的数据流也得等。" },
        depth: 0.68,
        en: "A stall where a single lost packet holds up delivery of all subsequent packets or streams waiting behind it in an ordered queue.",
        zh: "队头阻塞，指单个数据包丢失导致排在其后的所有独立数据流都被迫停滞等待重传。",
      },
      {
        phrase: "congestion control",
        depth: 0.62,
        en: "Algorithms that dynamically pace packet transmission rates to saturate link capacity without collapsing network queues.",
        zh: "拥塞控制，动态调节发包速率以充分利用链路带宽同时避免路由器队列溢出丢包。",
      },
      {
        phrase: "zero-copy",
        depth: 0.66,
        en: "Transferring data directly between kernel buffers and network/storage devices without copying bytes through user-space memory.",
        zh: "零拷贝技术，让数据在内核缓冲区与网卡或磁盘间直接流转，免去多余的用户态内存复制。",
      },
    ],
  },
  // 13. Low-Level Systems & CPU Microarchitecture
  {
    domain: "tech",
    text: "在单机极致性能优化里，算法复杂度往往只是起点，真正拉开十倍差距的是对硬件微架构的敬畏。把数据结构按连续内存排布可以最大化 cache locality，再辅以 SIMD 向量化指令一次吞吐多组数据；同时要小心不可预测的条件跳转触发 branch misprediction，在高频并发队列中则常借助 lock-free 原子操作消除线程切换。",
    terms: [
      {
        phrase: "cache locality",
        cue: { kind: "reason", en: "Nearby data often arrives together, saving time.", zh: "相邻数据常被一起读入，省时间。" },
        depth: 0.64,
        en: "Organizing memory access patterns so consecutive reads hit fast L1/L2 CPU cache lines instead of stalling on main RAM.",
        zh: "缓存局部性，通过连续紧凑的数据布局让访存尽量命中高速 CPU 缓存，避免回源主内存。",
      },
      {
        phrase: "SIMD",
        depth: 0.66,
        en: "Single Instruction, Multiple Data: CPU vector instructions that apply one arithmetic operation across multiple values simultaneously.",
        zh: "单指令多数据流，利用 CPU 宽向量寄存器用一条指令同时对多组数值执行并行运算。",
      },
      {
        phrase: "branch misprediction",
        depth: 0.72,
        en: "A pipeline flush penalty when the CPU guesses the wrong outcome of an if-branch and must discard speculatively executed instructions.",
        zh: "分支预测失败，CPU 猜错条件跳转方向后不得不清空已预执行的流水线指令，造成显著周期损耗。",
      },
      {
        phrase: "lock-free",
        canonicalZh: "无锁并发",
        depth: 0.7,
        en: "Concurrent data structures using atomic compare-and-swap primitives so at least one thread always makes progress without mutex blocking.",
        zh: "无锁并发，借助原子 CAS 指令而非互斥锁协调多线程，保证至少一个线程持续推进不陷入阻塞。",
      },
    ],
  },
  // 14. Applied Cryptography & Security
  {
    domain: "science",
    text: "性能之外，隐私与密码学边界正成为跨机构协作的前提。现代安全通信普遍采用基于 elliptic curve 的密钥交换并启用 forward secrecy，确保即便长期私钥泄露也无法解密历史流量；而在多方验证场景，zero-knowledge proof 允许证明方在不暴露原始数据的前提下自证清白，不过硬件实现仍须警惕功耗与时序泄露构成的 side-channel attack。",
    terms: [
      {
        phrase: "elliptic curve",
        canonicalZh: "椭圆曲线",
        depth: 0.68,
        en: "Algebraic curve mathematics enabling compact public-key cryptography with equivalent security to much larger RSA keys.",
        zh: "椭圆曲线密码学，利用曲线上离散对数难题，用更短密钥长度即可达到与大位数 RSA 同等的安全强度。",
      },
      {
        phrase: "forward secrecy",
        cue: { kind: "significance", en: "Leaked long-term keys can’t decrypt earlier messages.", zh: "长期密钥日后泄露，旧消息仍保密。" },
        depth: 0.7,
        en: "A property of key-exchange protocols using ephemeral session keys so compromising a server's long-term key cannot decrypt past traffic.",
        zh: "前向保密，每次会话使用临时密钥协商，即使服务器长期私钥日后泄露也无法破解历史通信。",
      },
      {
        phrase: "zero-knowledge proof",
        depth: 0.72,
        en: "A cryptographic protocol letting a prover convince a verifier that a statement is true without revealing any underlying secret.",
        zh: "零知识证明，允许证明者在不透露任何原始隐私数据的前提下向验证者证实某命题成立。",
      },
      {
        phrase: "side-channel attack",
        depth: 0.68,
        en: "Extracting cryptographic secrets by observing physical leakage such as timing variations, power draw, or cache behavior rather than breaking math.",
        zh: "侧信道攻击，不直接破解数学算法，而是通过观测耗时、功耗或缓存痕迹等物理泄露窃取密钥。",
      },
    ],
  },
  // 15. Derivatives & Market Microstructure
  {
    domain: "finance",
    text: "再回到衍生品定价与高频微观结构，期权做市商的核心日常是在不断跳动的 order book 里动态维护中性敞口。当标的剧烈波动导致市场推高 implied volatility 时，交易台必须持续执行 delta hedging 保持方向中性；如果大量看涨期权集中在关键行权价附近，被动回补头寸甚至会反过来点燃猛烈的 gamma squeeze。",
    terms: [
      {
        phrase: "order book",
        depth: 0.56,
        en: "The live electronic ledger of resting buy and sell limit orders organized by price level inside an exchange.",
        zh: "订单簿，交易所内按价格档位实时撮合展示所有未成交买单与卖单的电子盘口。",
      },
      {
        phrase: "implied volatility",
        depth: 0.68,
        en: "The market's forward-looking expectation of asset price swings backed out from current option prices.",
        zh: "隐含波动率，从当前期权市场价格反推出来的投资者对未来资产波动幅度的预期。",
      },
      {
        phrase: "delta hedging",
        cue: { kind: "reason", en: "Offsetting trades reduce sensitivity to price moves.", zh: "用反向交易减小价格波动的影响。" },
        depth: 0.72,
        en: "Continuously buying or selling the underlying asset to neutralize directional price risk on an options portfolio.",
        zh: "德尔塔对冲，通过动态买卖标的资产来抵消期权组合对价格涨跌的一阶方向性风险。",
      },
      {
        phrase: "gamma squeeze",
        depth: 0.76,
        en: "A self-reinforcing price surge triggered when rising stock prices force option dealers to buy ever more shares to stay delta-hedged.",
        zh: "伽马挤压，标的快速上涨迫使期权做市商不断追买现货以维持对冲，进而引发价格自我强化暴涨。",
      },
    ],
  },
  // 16. Risk, Probability & Capital Allocation
  {
    domain: "finance",
    text: "在更长维度的资金配置里，很多看似精妙的模型之所以在黑天鹅事件中爆仓，是因为混淆了集合平均与时间平均，忽略了真实复利世界的 ergodicity 破缺。光看历史回测里漂亮的 Sharpe ratio 远远不够，面对真实金融序列的 fat tail 分布，仓位管理往往需要比理论 Kelly criterion 更保守的折扣系数。",
    terms: [
      {
        phrase: "ergodicity",
        cue: { kind: "comparison", en: "One investor’s returns can differ from group averages.", zh: "群体平均未必代表个人长期收益。" },
        depth: 0.8,
        en: "The property where a single path's long-run time average equals the ensemble average across many parallel actors; multiplicative wealth breaks it.",
        zh: "遍历性，指单个个体长期时间平均等于大量样本横截面平均的性质，在复利博弈中往往并不成立。",
      },
      {
        phrase: "Sharpe ratio",
        depth: 0.6,
        en: "Risk-adjusted return measured as excess return above the risk-free rate divided by return standard deviation.",
        zh: "夏普比率，用超越无风险利率的超额收益除以波动率，用来衡量单位风险换取的回报效率。",
      },
      {
        phrase: "fat tail",
        canonicalZh: "肥尾",
        depth: 0.64,
        en: "A probability distribution where extreme outlier events occur far more frequently than predicted by a standard normal bell curve.",
        zh: "肥尾分布，指极端暴涨暴跌事件发生的概率远高于经典正态分布所预估的统计特征。",
      },
      {
        phrase: "Kelly criterion",
        depth: 0.74,
        en: "A formula specifying the optimal fraction of capital to wager on a favorable bet to maximize long-term logarithmic wealth growth.",
        zh: "凯利公式，计算在胜率与赔率已知时能最大化长期复利增长率的最优下注仓位比例。",
      },
    ],
  },
  // 17. Audio DSP & Real-Time Speech
  {
    domain: "science",
    text: "回到我们每天打交道的实时语音与声学信号处理，原始麦克风波形进入管线前必须先满足 Nyquist frequency 采样约束以免高频混叠。随后系统通过短时 Fast Fourier Transform 提取频谱并映射到更贴合人耳听觉的 mel spectrogram，同时在前端依靠低延迟的 voice activity detection 精准区分人声与环境底噪。",
    terms: [
      {
        phrase: "Nyquist frequency",
        cue: { kind: "meaning", en: "Half the sampling rate marks the limit.", zh: "采样率的一半是可还原频率的上限。" },
        depth: 0.68,
        en: "Half the sampling rate of a discrete signal—the highest frequency that can be accurately captured without aliasing distortion.",
        zh: "奈奎斯特频率，等于采样率的一半，是数字采样系统在不产生频率混叠前提下可还原的最高频率。",
      },
      {
        phrase: "Fast Fourier Transform",
        depth: 0.64,
        en: "An O(N log N) algorithm converting a time-domain waveform into its constituent frequency spectrum.",
        zh: "快速傅里叶变换，以极高效率将时域波形分解为各频率分量强度的经典信号处理算法。",
      },
      {
        phrase: "mel spectrogram",
        depth: 0.7,
        en: "A time-frequency audio representation whose frequency axis is warped to the perceptual Mel scale matching human pitch sensitivity.",
        zh: "梅尔频谱图，将频率轴映射到符合人耳非线性听觉感知的梅尔刻度上的时频声学特征图。",
      },
      {
        phrase: "voice activity detection",
        depth: 0.58,
        en: "A lightweight signal classifier that detects speech segments versus silence or background noise in real-time audio streams.",
        zh: "语音端点检测，实时判别音频流中哪些片段属于有效人声、哪些属于静音或环境背景噪声。",
      },
    ],
  },
  // 18. Real-Time Graphics & Rendering
  {
    domain: "tech",
    text: "实时图形渲染管线同样是算力、内存与物理真实感的精密平衡。要在单帧 16 毫秒内跑通全局光照与实时 ray tracing，引擎必须把百万级三角面片组织进高效的 bounding volume hierarchy 加速求交，并精细调优寄存器开销以提高 GPU 的 shader occupancy；对于玉石与皮肤这类半透明材质，还得模拟逼真的 subsurface scattering 效果。",
    terms: [
      {
        phrase: "ray tracing",
        depth: 0.58,
        en: "Rendering physically accurate lighting, reflections, and shadows by simulating light rays bouncing through a 3D scene.",
        zh: "光线追踪，通过模拟真实光线在三维场景中的反射、折射与遮挡来生成照片级光影。",
      },
      {
        phrase: "bounding volume hierarchy",
        cue: { kind: "reason", en: "Grouping objects lets rays skip whole regions.", zh: "物体分组后，可跳过整片区域。" },
        depth: 0.74,
        en: "A tree of nested bounding boxes enclosing scene geometry so ray-intersection tests skip entire empty regions in logarithmic time.",
        zh: "层次包围盒，用树状嵌套外框组织场景几何体，让光线求交测试能以对数复杂度跳过无关区域。",
      },
      {
        phrase: "shader occupancy",
        depth: 0.76,
        en: "The ratio of active warps executing on a GPU multiprocessor to its hardware maximum, critical for hiding memory latency.",
        zh: "着色器占用率，指 GPU 计算单元上活跃线程束占硬件上限的比例，直接影响隐藏访存延迟的能力。",
      },
      {
        phrase: "subsurface scattering",
        depth: 0.72,
        en: "Light penetrating a translucent surface like skin, wax, or jade, scattering internally before exiting at a different point.",
        zh: "次表面散射，光线穿透皮肤或玉石表面后在材质内部多次散射再从邻近位置射出的柔和透光效应。",
      },
    ],
  },
  // 19. Robotics & Control Systems
  {
    domain: "science",
    text: "把人工智能从屏幕带入物理实体，具身机器人面临着更严苛的闭环控制挑战。底层关节伺服依然离不开稳健的 PID controller 与多传感器融合的 Kalman filter，机械臂轨迹规划则需要实时求解高自由度的 inverse kinematics；而当前端到端策略落地最大的绊脚石，往往是从仿真环境迁移到真机时的 sim-to-real gap。",
    terms: [
      {
        phrase: "PID controller",
        depth: 0.62,
        en: "Proportional-Integral-Derivative feedback loop that continuously adjusts control output from current error, accumulated error, and rate of change.",
        zh: "比例-积分-微分控制器，结合当前误差、历史累积误差和变化趋势实时调节执行机构的经典闭环控制算法。",
      },
      {
        phrase: "Kalman filter",
        depth: 0.7,
        en: "A recursive Bayesian estimator that fuses noisy sensor measurements with a motion model to infer the optimal hidden physical state.",
        zh: "卡尔曼滤波器，将带噪传感器读数与运动学预测模型递归融合以估计最优隐藏物理状态的算法。",
      },
      {
        phrase: "inverse kinematics",
        cue: { kind: "meaning", en: "Find joint angles that reach the target.", zh: "从目标位置反推关节角度。" },
        depth: 0.72,
        en: "Computing the exact joint angles a robotic arm must adopt so its end-effector reaches a desired 3D position and orientation.",
        zh: "逆运动学，根据机械臂末端目标三维位姿反推出各个关节所需旋转角度的几何求解问题。",
      },
      {
        phrase: "sim-to-real gap",
        depth: 0.66,
        en: "The performance drop when a policy trained in a physics simulator encounters unmodeled friction, lighting, or latency in the real world.",
        zh: "虚实迁移鸿沟，指在物理仿真器中训练好的策略部署到真实机器人上时因摩擦与光照差异导致的性能滑坡。",
      },
    ],
  },
  // 20. Generative Vision & Diffusion Models
  {
    domain: "science",
    text: "在视觉与视频生成领域，过去几年从像素空间扩散迅速演进到压缩表征上的 latent space 生成，大幅降低了高分辨率采样成本。新一代模型纷纷采用轨迹更笔直的 flow matching 替代传统曲折的 denoising score matching 路径，并在推理期调节 classifier-free guidance 权重来精细拿捏提示词遵循度与画面多样性。",
    terms: [
      {
        phrase: "latent space",
        cue: { kind: "reason", en: "Compact representations make image generation cheaper.", zh: "先压缩图像信息，生成时更省算力。" },
        depth: 0.6,
        en: "A compact, lower-dimensional learned representation produced by an autoencoder where generative models operate much faster than raw pixels.",
        zh: "潜在空间，由自编码器压缩出的低维紧凑特征空间，让生成模型无需在庞大原始像素上直接运算。",
      },
      {
        phrase: "flow matching",
        depth: 0.78,
        en: "A generative training objective that learns straight continuous velocity fields transporting noise directly to data in fewer sampling steps.",
        zh: "流匹配，通过学习从噪声直达真实数据的平直速度场来大幅减少扩散采样步数的生成建模方法。",
      },
      {
        phrase: "denoising score matching",
        depth: 0.8,
        en: "Training a neural network to estimate the gradient of log data density by learning to remove Gaussian noise across scales.",
        zh: "去噪分数匹配，通过让网络学习去除不同强度高斯噪声来估计数据分布对数梯度的扩散训练理论。",
      },
      {
        phrase: "classifier-free guidance",
        depth: 0.74,
        en: "Steering generation closer to a text prompt by extrapolating between conditional and unconditional model predictions without an external classifier.",
        zh: "无分类器引导，通过外推条件预测与无条件预测的差值来强化文本贴合度而无需额外分类器。",
      },
    ],
  },
  // 21. Silicon Architecture & Semiconductor Yield
  {
    domain: "tech",
    text: "支撑上述所有算力奇迹的底层硅片设计，同样在物理极限边缘精打细算。AI 加速器普遍利用规整的 systolic array 在极低控制开销下完成脉动矩阵乘加，并在芯片旁通过硅中介层紧贴堆叠超高带宽的 HBM3e 内存；设计团队一边用 clock gating 精细关停闲置电路降功耗，一边竭力提升先进制程的 wafer yield 控制单颗成本。",
    terms: [
      {
        phrase: "systolic array",
        depth: 0.72,
        en: "A rigid grid of tightly coupled arithmetic cells that rhythmically pump weights and activations through neighbors for ultra-efficient matrix math.",
        zh: "脉动阵列，由大量规则互连的乘加单元组成，让数据像脉搏一样在相邻单元间流动复用以极低功耗做矩阵运算。",
      },
      {
        phrase: "HBM3e",
        depth: 0.64,
        en: "Extended third-generation High Bandwidth Memory: vertically stacked DRAM dies connected via wide interposers for multi-terabyte-per-second GPU bandwidth.",
        zh: "增强版第三代高带宽内存，通过垂直堆叠存储芯片与宽位宽中介层为 AI 芯片提供每秒数 TB 级带宽。",
      },
      {
        phrase: "clock gating",
        cue: { kind: "reason", en: "Pausing clocks on idle circuits saves power.", zh: "暂停空闲电路的时钟，节省电力。" },
        depth: 0.7,
        en: "A hardware power-saving technique that shuts off the clock signal to idle logic blocks so their transistors stop switching.",
        zh: "时钟门控，在电路模块空闲时自动关断时钟脉冲以停止晶体管翻转，从而显著降低芯片动态功耗。",
      },
      {
        phrase: "wafer yield",
        depth: 0.64,
        en: "The percentage of defect-free working chips harvested from a fabricated silicon wafer, directly governing unit economics.",
        zh: "晶圆良率，指单张硅晶圆上最终能通过测试的完好芯片比例，是决定先进制程芯片单价的核心指标。",
      },
    ],
  },
  // 22. Production Reliability & Observability
  {
    domain: "tech",
    text: "当百万级用户真正涌入线上服务，可靠性工程决定了一切技术成果能否稳健兑现。微服务网关会为脆弱下游配置自动熔断的 circuit breaker，排障团队依靠全链路上下文贯通的 distributed tracing 秒级定位慢查询；成熟的工程组织还会主动开展 chaos engineering 故障演练，并用可量化的 SLO error budget 平衡发版速度与稳定性。",
    terms: [
      {
        phrase: "circuit breaker",
        canonicalZh: "熔断器模式",
        cue: { kind: "reason", en: "Pause requests so struggling services can recover.", zh: "暂停请求，给过载的服务恢复时间。" },
        depth: 0.6,
        en: "A resilience pattern that temporarily trips open and fails fast when a downstream dependency errors out, preventing cascading overload.",
        zh: "熔断器模式，当下游依赖故障率飙升时快速切断调用并返回降级结果，避免拖垮整条调用链。",
      },
      {
        phrase: "distributed tracing",
        depth: 0.62,
        en: "Propagating a correlation ID across microservices to reconstruct the exact end-to-end latency breakdown of a single request.",
        zh: "分布式链路追踪，通过透传全局追踪编号还原单次请求跨越数十个微服务时的完整耗时明细。",
      },
      {
        phrase: "chaos engineering",
        depth: 0.64,
        en: "Deliberately injecting controlled faults like latency or node kills into production-like systems to uncover weaknesses before real outages.",
        zh: "混沌工程，有控地主动向系统注入延迟、断网或节点宕机等故障，提前暴露并修复脆弱环节。",
      },
      {
        phrase: "SLO error budget",
        depth: 0.66,
        en: "The allowable downtime or failure quota derived from a Service Level Objective (e.g., 0.1% for 99.9%), governing how aggressively teams can ship.",
        zh: "服务目标错误预算，由可用性指标换算出的可容忍故障配额，用来量化权衡新功能发布节奏与系统稳健。",
      },
    ],
  },
  // 23. Computational Biology & Structural Proteomics
  {
    domain: "science",
    text: "AI 与工程方法的跨界融合，在结构生物学与药物研发中同样掀起范式转移。预测蛋白质三维构象的模型常借助进化同源信息构建 multiple sequence alignment，精准定位局部折叠出的 alpha helix 等二级结构，并与高分辨 Cryo-EM 冷冻电镜实验相互印证；找到隐蔽的 allosteric site 更是设计高选择性小分子药物的关键突破口。",
    terms: [
      {
        phrase: "multiple sequence alignment",
        depth: 0.74,
        en: "Aligning homologous protein or DNA sequences across species to reveal evolutionarily conserved residues and co-evolving structural contacts.",
        zh: "多序列比对，将不同物种的同源蛋白序列对齐，从中挖掘进化保守位点与空间共进化接触线索。",
      },
      {
        phrase: "alpha helix",
        cue: { kind: "comparison", en: "The protein chain coils like a spring.", zh: "蛋白链像弹簧一样盘绕。" },
        depth: 0.62,
        en: "A common right-handed spiral secondary structure in proteins stabilized by regular backbone hydrogen bonds.",
        zh: "阿尔法螺旋，蛋白质中最常见的右手螺旋二级结构，由主链间规律排列的氢键维持稳定。",
      },
      {
        phrase: "Cryo-EM",
        depth: 0.7,
        en: "Cryogenic Electron Microscopy: imaging flash-frozen biomolecules at near-atomic resolution without needing to grow crystals.",
        zh: "冷冻电镜技术，将生物大分子极速冷冻后用电子束直接成像，无需结晶即可解析近原子级三维结构。",
      },
      {
        phrase: "allosteric site",
        depth: 0.78,
        en: "A regulatory pocket on a protein distant from its active site where ligand binding alters the protein's shape and biological activity.",
        zh: "变构位点，蛋白质上远离催化活性中心的调控口袋，小分子结合后可远程改变蛋白构象与活性。",
      },
    ],
  },
  // 24. Game Theory & Mechanism Design
  {
    domain: "business",
    text: "如果把视野从技术系统拓宽到平台生态与激励机制设计，博弈论提供了极锋利的解剖刀。市场平台若信息不对称极易滑向劣币驱逐良币的 adverse selection，企业治理中也长期存在委托人与执行者目标错位的 principal-agent problem；优秀的拍卖系统会借用次价密封的 Vickrey auction 机制，让如实出价成为每个参与者的占优策略并收敛到稳态的 Nash equilibrium。",
    terms: [
      {
        phrase: "adverse selection",
        cue: { kind: "reason", en: "Hidden quality can drive good sellers away.", zh: "质量难辨，优质卖家可能退出。" },
        depth: 0.66,
        en: "A market breakdown caused by asymmetric information where higher-risk or lower-quality participants disproportionately self-select into transactions.",
        zh: "逆向选择，交易前因信息不对称导致高风险或低质量参与者更容易成交，从而把优质供给挤出市场。",
      },
      {
        phrase: "principal-agent problem",
        depth: 0.68,
        en: "Incentive conflict when an agent acting on behalf of a principal prioritizes their own interests over the principal's true objectives.",
        zh: "委托-代理问题，代理人与委托人利益目标不完全一致时，代理人倾向于追求自身私利而非委托人最优。",
      },
      {
        phrase: "Vickrey auction",
        depth: 0.74,
        en: "A sealed-bid second-price auction where the highest bidder wins but pays the second-highest bid, making truthful valuation optimal.",
        zh: "维克里拍卖，最高出价者中标但只需支付第二高出价的密封拍卖机制，能激励各方如实报价。",
      },
      {
        phrase: "Nash equilibrium",
        depth: 0.64,
        en: "A strategic state in a game where no player can improve their payoff by unilaterally changing their own strategy.",
        zh: "纳什均衡，博弈中所有参与者在给定他人策略下都无法靠单方面改变自身策略而获益的稳定状态。",
      },
    ],
  },
  // 25. Information Theory & Compression
  {
    domain: "science",
    text: "兜了一大圈，无论是大模型词元预测、通信信道编码还是科学规律提炼，底层竟然都回到了信息论的同一座灯塔。任何信源的无损压缩下界都由 Shannon entropy 严格锚定，工程上可以用贴近理论极限的 arithmetic coding 逼近比特下界；面对有损媒体则要在 rate-distortion tradeoff 上寻找最优甜点，而理解智能本身，本质上正是在寻找数据背后最短的 Kolmogorov complexity 描述。",
    terms: [
      {
        phrase: "Shannon entropy",
        cue: { kind: "significance", en: "Predictable messages need fewer bits on average.", zh: "越容易预测，平均所需比特越少。" },
        depth: 0.68,
        en: "The expected average information content (in bits) per symbol of a random source, setting the fundamental lower bound for lossless compression.",
        zh: "香农熵，衡量随机信源平均每个符号包含的信息量，划定了无损压缩不可逾越的理论下界。",
      },
      {
        phrase: "arithmetic coding",
        depth: 0.74,
        en: "An entropy coding method that maps an entire message to a single fractional interval, beating Huffman coding by representing fractional bits.",
        zh: "算术编码，将整段消息映射到零到一之间的单个小数区间，支持分数比特编码从而更贴近熵极限。",
      },
      {
        phrase: "rate-distortion tradeoff",
        depth: 0.76,
        en: "The fundamental curve linking bitrate budget to minimum achievable reconstruction error in lossy compression.",
        zh: "率失真权衡，刻画有损压缩中码率预算与最低可达到的重建误差之间的最优边界曲线。",
      },
      {
        phrase: "Kolmogorov complexity",
        depth: 0.82,
        en: "The length of the shortest computer program capable of reproducing a given object or dataset—a formal measure of true algorithmic simplicity.",
        zh: "柯尔莫哥洛夫复杂度，能够生成某段数据的最短计算机程序长度，是衡量事物本质规律简洁度的理论尺度。",
      },
    ],
  },
];

function buildDemoFromSeeds(
  seeds: DemoParagraphSeed[],
  modelTag: string,
  baseTimeMs = Date.now(),
): {
  utterances: Utterance[];
  glosses: GlossEntry[];
} {
  const utterances: Utterance[] = [];
  const glossesNewestFirst: GlossEntry[] = [];

  // Space timestamps >15s apart so SpatialStage groups them into crisp distinct paragraphs
  seeds.forEach((para, pIdx) => {
    const uttId = `demo_p${pIdx + 1}_${baseTimeMs}`;
    const createdAt = baseTimeMs - (seeds.length - 1 - pIdx) * 20_000;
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
        ...(term.canonicalZh
          ? { canonicalEn: term.canonicalEn ?? term.phrase, canonicalZh: term.canonicalZh }
          : offlineLabels(term.phrase)),
        depth: term.depth,
        level: term.depth >= 0.72 ? "L3" : term.depth >= 0.56 ? "L2" : "L1",
        domain: para.domain,
        context: para.text,
        lang: "AUTO",
        utteranceId: uttId,
        cue: term.cue,
        gloss: `EN: ${term.en}\n中文: ${term.zh}`,
        status: "done",
        provider: "mock",
        model: modelTag,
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

export function buildLongTechDemo(baseTimeMs = Date.now()): {
  utterances: Utterance[];
  glosses: GlossEntry[];
} {
  return buildDemoFromSeeds(LONG_TECH_DEMO_PARAGRAPHS, "tech-demo-25p", baseTimeMs);
}

export function buildDemo(script: DemoScript, baseTimeMs = Date.now()) {
  if (script === "long") return buildLongTechDemo(baseTimeMs);
  const lang = script === "intro-zh" ? "zh" : "en";
  const seeds = INTRO_DEMO_PARAGRAPHS.map<DemoParagraphSeed>(({ sentences, terms }) => ({
    domain: "tech",
    text: sentences.map(s => s[lang]).join(lang === "en" ? " " : ""),
    terms: terms.map(term => ({
      ...term, phrase: term.phrase[lang], canonicalEn: term.phrase.en, canonicalZh: term.phrase.zh,
    })),
  }));
  return buildDemoFromSeeds(seeds, script, baseTimeMs);
}

export function buildFiveParagraphTechDemo(baseTimeMs = Date.now()): {
  utterances: Utterance[];
  glosses: GlossEntry[];
} {
  return buildDemoFromSeeds(LONG_TECH_DEMO_PARAGRAPHS.slice(0, 5), "tech-demo-5p", baseTimeMs);
}

/**
 * Emit one English word or a few Chinese characters per update. Attach punctuation
 * to the preceding chunk so the pause follows the complete phrase.
 */
export function splitBilingualTextIntoChunks(text: string): string[] {
  return text.match(
    /(?:[A-Za-z0-9][A-Za-z0-9._'-]*|[\u4e00-\u9fff]{1,3}|\S)[，。；：！？、.,;!?]*\s*|\s+/gu,
  ) ?? [text];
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
 * Demo playback target of roughly 15–25 seconds per scripted paragraph.
 * Count spoken units and allow a breath at each phrase boundary.
 */
export function computeDemoChunkDelayMs(chunk: string, chunkIdx: number): number {
  const trimmed = chunk.trimEnd();
  // Gentle organic cadence variation without nondeterministic jitter
  const wave = Math.round(Math.sin(chunkIdx * 1.37) * 28);
  const hanzi = trimmed.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const words = trimmed.match(/[A-Za-z0-9][A-Za-z0-9._'-]*/g)?.length ?? 0;
  let delay = 150 * hanzi + 360 * words + wave;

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
 * Stream the selected script with staggered term detection and bilingual notes.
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

  start(callbacks: DemoStreamCallbacks, baseTimeMs = Date.now(), script: DemoScript = "long"): void {
    this.stop();
    this.running = true;

    const demo = buildDemo(script, baseTimeMs);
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
              context: livePrefix,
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

      // Give the audience a natural breath before the next paragraph streams in
      cursorMs = finalizeAtMs + 1150;
    });

    this.schedule(() => {
      this.running = false;
      callbacks.onComplete();
    }, latestEventMs + 240);
  }
}
