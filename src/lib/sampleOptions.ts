import { getMetaPromptPreset, type GlossModeId, type LangPref } from "../types";

const quickSamples = [
  { label: "AI Infra", text: getMetaPromptPreset("technical").sampleUtterance },
  { label: "L2 Idioms", text: getMetaPromptPreset("language-learning").sampleUtterance },
  {
    label: "Finance",
    text: "这笔利率互换存在明显的 basis risk 和久期错配，做市商在 yield curve 倒挂时迅速拉宽了 bid-ask spread。",
  },
  {
    label: "Polysemy",
    text: "这个 distributed lock 在高并发下导致了明显的 tail latency，不过楼下咖啡厅今天的 yield 倒是很稳定，排队很快。",
  },
];

export function sampleOptions(language: LangPref, modeId: GlossModeId) {
  const mode = getMetaPromptPreset(modeId);
  return {
    conversation: "long",
    short: language === "ZH" ? "intro-zh" : "intro-en",
    sentences: [
      { label: `${mode.shortLabel} Sample`, text: mode.sampleUtterance },
      ...quickSamples.filter(sample => sample.text !== mode.sampleUtterance),
    ],
  } as const;
}
