export interface GlossColorToken {
  name: string;
  bg: string;
  bgHover: string;
  bgFocus: string;
  border: string;
  ring: string;
  dot: string;
}

/**
 * 12 refined editorial mineral-ink swatches tuned for warm paper (#f5f4f0 / #ffffff):
 * whisper-light translucent washes (14–20%) paired with crisp, legible ink underlines
 * and numbered index accents so 12 concepts stay effortlessly distinguishable without
 * feeling loud or cartoonish.
 */
export const GLOSS_HIGHLIGHT_PALETTE: readonly GlossColorToken[] = [
  {
    name: "ochre",
    bg: "rgba(217, 119, 6, 0.13)",
    bgHover: "rgba(217, 119, 6, 0.22)",
    bgFocus: "rgba(217, 119, 6, 0.27)",
    border: "rgba(180, 83, 9, 0.65)",
    ring: "rgba(180, 83, 9, 0.72)",
    dot: "#9a4a0c",
  },
  {
    name: "cerulean",
    bg: "rgba(2, 132, 199, 0.12)",
    bgHover: "rgba(2, 132, 199, 0.21)",
    bgFocus: "rgba(2, 132, 199, 0.26)",
    border: "rgba(3, 105, 161, 0.65)",
    ring: "rgba(3, 105, 161, 0.72)",
    dot: "#075985",
  },
  {
    name: "crimson",
    bg: "rgba(190, 18, 60, 0.11)",
    bgHover: "rgba(190, 18, 60, 0.20)",
    bgFocus: "rgba(190, 18, 60, 0.25)",
    border: "rgba(159, 18, 57, 0.62)",
    ring: "rgba(159, 18, 57, 0.70)",
    dot: "#9f1239",
  },
  {
    name: "sage",
    bg: "rgba(5, 150, 105, 0.12)",
    bgHover: "rgba(5, 150, 105, 0.21)",
    bgFocus: "rgba(5, 150, 105, 0.26)",
    border: "rgba(4, 120, 87, 0.62)",
    ring: "rgba(4, 120, 87, 0.70)",
    dot: "#065f46",
  },
  {
    name: "plum",
    bg: "rgba(124, 58, 237, 0.11)",
    bgHover: "rgba(124, 58, 237, 0.20)",
    bgFocus: "rgba(124, 58, 237, 0.25)",
    border: "rgba(109, 40, 217, 0.62)",
    ring: "rgba(109, 40, 217, 0.70)",
    dot: "#5b21b6",
  },
  {
    name: "terracotta",
    bg: "rgba(234, 88, 12, 0.12)",
    bgHover: "rgba(234, 88, 12, 0.21)",
    bgFocus: "rgba(234, 88, 12, 0.26)",
    border: "rgba(194, 65, 12, 0.65)",
    ring: "rgba(194, 65, 12, 0.72)",
    dot: "#9a3412",
  },
  {
    name: "teal",
    bg: "rgba(13, 148, 136, 0.12)",
    bgHover: "rgba(13, 148, 136, 0.21)",
    bgFocus: "rgba(13, 148, 136, 0.26)",
    border: "rgba(15, 118, 110, 0.64)",
    ring: "rgba(15, 118, 110, 0.72)",
    dot: "#115e59",
  },
  {
    name: "orchid",
    bg: "rgba(192, 38, 211, 0.11)",
    bgHover: "rgba(192, 38, 211, 0.20)",
    bgFocus: "rgba(192, 38, 211, 0.24)",
    border: "rgba(162, 28, 175, 0.60)",
    ring: "rgba(162, 28, 175, 0.68)",
    dot: "#86198f",
  },
  {
    name: "olive",
    bg: "rgba(101, 163, 13, 0.13)",
    bgHover: "rgba(101, 163, 13, 0.22)",
    bgFocus: "rgba(101, 163, 13, 0.27)",
    border: "rgba(77, 124, 15, 0.64)",
    ring: "rgba(77, 124, 15, 0.72)",
    dot: "#3f6212",
  },
  {
    name: "cobalt",
    bg: "rgba(79, 70, 229, 0.11)",
    bgHover: "rgba(79, 70, 229, 0.20)",
    bgFocus: "rgba(79, 70, 229, 0.25)",
    border: "rgba(67, 56, 202, 0.62)",
    ring: "rgba(67, 56, 202, 0.70)",
    dot: "#3730a3",
  },
  {
    name: "vermilion",
    bg: "rgba(220, 38, 38, 0.11)",
    bgHover: "rgba(220, 38, 38, 0.19)",
    bgFocus: "rgba(220, 38, 38, 0.24)",
    border: "rgba(185, 28, 28, 0.62)",
    ring: "rgba(185, 28, 28, 0.70)",
    dot: "#991b1b",
  },
  {
    name: "saffron",
    bg: "rgba(202, 138, 4, 0.14)",
    bgHover: "rgba(202, 138, 4, 0.23)",
    bgFocus: "rgba(202, 138, 4, 0.28)",
    border: "rgba(161, 98, 7, 0.65)",
    ring: "rgba(161, 98, 7, 0.72)",
    dot: "#854d0e",
  },
];

export function getGlossColor(colorIndex: number): GlossColorToken {
  const n = GLOSS_HIGHLIGHT_PALETTE.length;
  const idx = ((colorIndex % n) + n) % n;
  return GLOSS_HIGHLIGHT_PALETTE[idx];
}
