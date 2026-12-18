export interface SimulatedTalk {
  id: string;
  title: string;
  subtitle: string;
  utterances: string[];
}

export const SIMULATED_TALKS: SimulatedTalk[] = [
  {
    id: "ai-infra",
    title: "AI Infra & Browser Edge",
    subtitle: "EN/ZH code-switched systems talk",
    utterances: [
      "大家下午好，我们先花三十秒看一下今天线上推理延迟优化的整体脉络。",
      "我们把 KV cache 做了一个 INT4 quantization，配合 speculative decoding 把 TTFT 压到了 100 毫秒以内。",
      "在多卡部署阶段，我们引入了 PagedAttention 和 continuous batching，显著降低了长上下文的 prefill 开销。",
      "这个微服务架构最大的坑是下游没有做 backpressure，流量一上来 message queue 就 OOM 了。",
      "排查完内核态的 FlashAttention 和 HBM 带宽瓶颈后，整体吞吐量提升了接近三倍。",
    ],
  },
  {
    id: "hard-polysemy",
    title: "Polysemy Stress Test (Café Yield)",
    subtitle: "Same-sentence tech jargon + everyday traps",
    utterances: [
      "这个 distributed lock 在高并发下导致了明显的 tail latency，不过楼下咖啡厅今天的 yield 倒是很稳定，排队很快。",
      "今天美债 yield curve 再次出现倒挂，不过乡下果园今年的苹果 yield 却创了新高。",
      "我们把 KV cache 压缩到了 INT4，顺便把办公室抽屉里的零食 cache 也清理了一下。",
      "The desk added a delta-neutral collar to hedge gamma exposure, while the gardener trimmed the boxwood hedge outside.",
      "这季度 B2B SaaS 的 net dollar retention 涨到了 128%，不过周末去古城参观时护城河 moat 的夜景真美。",
    ],
  },
  {
    id: "macro-finance",
    title: "Fixed Income & Quant Desk",
    subtitle: "Rates, volatility & credit talk",
    utterances: [
      "我们先复盘一下本周美债市场波动，看看机构是怎么管理利率风险的。",
      "这笔利率互换存在明显的 basis risk 和久期错配，做市商在波动率飙升时迅速拉宽了 bid-ask spread。",
      "Before closing the leveraged buyout, we stress-tested EBITDA covenants and modeled downside refinancing sensitivity.",
      "这只可转债的 credit spread 和 convexity 都很吸引人，但组合仍然需要通过利率期货做 dynamic hedging。",
    ],
  },
  {
    id: "biotech-rd",
    title: "RNA Therapeutics & BioTech",
    subtitle: "CRISPR, LNP & structural biology",
    utterances: [
      "我们用 CRISPR-Cas9 敲除了目标基因，随后在单细胞测序 scRNA-seq 中观察到了明显的通路变化。",
      "We encapsulated the siRNA payload inside ionizable LNP nanoparticles to improve hepatic transduction efficiency.",
      "这个小分子抑制剂精准结合在蛋白的 allosteric site，在临床前 pharmacokinetic assay 中展现出优异的半衰期。",
    ],
  },
];

/**
 * Splits bilingual EN/ZH text into realistic live-ASR speaking chunks so partial
 * streaming updates arrive every ~240ms before finalizing each utterance.
 */
export function tokenizeStreamingSteps(text: string): string[] {
  const tokens = text.match(/[A-Za-z0-9][A-Za-z0-9\-+/.'%]*|\s+|[\u4e00-\u9fff]{1,3}|[^\sA-Za-z0-9\u4e00-\u9fff]/g) ?? [text];
  const steps: string[] = [];
  let acc = "";
  let sinceEmit = 0;
  for (let i = 0; i < tokens.length; i++) {
    acc += tokens[i];
    if (tokens[i].trim().length > 0) sinceEmit += 1;
    if (sinceEmit >= 3 || i === tokens.length - 1) {
      steps.push(acc.trim());
      sinceEmit = 0;
    }
  }
  return steps.length ? steps : [text];
}

export class LiveTalkSimulator {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  start(
    talk: SimulatedTalk,
    callbacks: {
      onPartial: (utteranceId: string, text: string) => void;
      onFinal: (utteranceId: string, text: string) => void;
      onComplete: () => void;
    },
    stepDelayMs = 260,
  ): void {
    this.stop();
    this.stopped = false;
    let uIdx = 0;
    let sIdx = 0;
    let curId = `sim_${Date.now()}_0`;
    let steps = tokenizeStreamingSteps(talk.utterances[0] ?? "");

    const tick = () => {
      if (this.stopped) return;
      if (uIdx >= talk.utterances.length) {
        callbacks.onComplete();
        return;
      }
      const txt = steps[sIdx];
      const isLastStep = sIdx >= steps.length - 1;
      if (isLastStep) {
        callbacks.onFinal(curId, txt);
        uIdx += 1;
        if (uIdx >= talk.utterances.length) {
          callbacks.onComplete();
          return;
        }
        curId = `sim_${Date.now()}_${uIdx}`;
        steps = tokenizeStreamingSteps(talk.utterances[uIdx]);
        sIdx = 0;
        this.timer = setTimeout(tick, 950);
      } else {
        callbacks.onPartial(curId, txt);
        sIdx += 1;
        this.timer = setTimeout(tick, stepDelayMs);
      }
    };

    this.timer = setTimeout(tick, 120);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
