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
 * 12 editorial pastel highlight swatches ordered for maximum hue separation
 * between consecutive indices (index % 12) on warm-paper (#f7f6f2 / #ffffff).
 */
export const GLOSS_HIGHLIGHT_PALETTE: readonly GlossColorToken[] = [
  {
    name: "amber",
    bg: "rgba(254, 243, 199, 0.92)",
    bgHover: "rgba(253, 230, 138, 0.90)",
    bgFocus: "#fde68a",
    border: "rgba(217, 119, 6, 0.72)",
    ring: "rgba(217, 119, 6, 0.78)",
    dot: "#d97706",
  },
  {
    name: "sky",
    bg: "rgba(224, 242, 254, 0.92)",
    bgHover: "rgba(186, 230, 253, 0.90)",
    bgFocus: "#bae6fd",
    border: "rgba(2, 132, 199, 0.72)",
    ring: "rgba(2, 132, 199, 0.78)",
    dot: "#0284c7",
  },
  {
    name: "rose",
    bg: "rgba(255, 228, 230, 0.92)",
    bgHover: "rgba(254, 205, 211, 0.90)",
    bgFocus: "#fecdd3",
    border: "rgba(225, 29, 72, 0.68)",
    ring: "rgba(225, 29, 72, 0.75)",
    dot: "#e11d48",
  },
  {
    name: "emerald",
    bg: "rgba(209, 250, 229, 0.92)",
    bgHover: "rgba(167, 243, 208, 0.90)",
    bgFocus: "#a7f3d0",
    border: "rgba(5, 150, 105, 0.72)",
    ring: "rgba(5, 150, 105, 0.78)",
    dot: "#059669",
  },
  {
    name: "violet",
    bg: "rgba(237, 233, 254, 0.92)",
    bgHover: "rgba(221, 214, 254, 0.90)",
    bgFocus: "#ddd6fe",
    border: "rgba(124, 58, 237, 0.68)",
    ring: "rgba(124, 58, 237, 0.75)",
    dot: "#7c3aed",
  },
  {
    name: "orange",
    bg: "rgba(255, 237, 213, 0.92)",
    bgHover: "rgba(254, 215, 170, 0.90)",
    bgFocus: "#fed7aa",
    border: "rgba(234, 88, 12, 0.70)",
    ring: "rgba(234, 88, 12, 0.78)",
    dot: "#ea580c",
  },
  {
    name: "teal",
    bg: "rgba(204, 251, 241, 0.92)",
    bgHover: "rgba(153, 246, 228, 0.90)",
    bgFocus: "#99f6e4",
    border: "rgba(13, 148, 136, 0.72)",
    ring: "rgba(13, 148, 136, 0.78)",
    dot: "#0d9488",
  },
  {
    name: "fuchsia",
    bg: "rgba(250, 232, 255, 0.92)",
    bgHover: "rgba(245, 208, 254, 0.90)",
    bgFocus: "#f5d0fe",
    border: "rgba(192, 38, 211, 0.66)",
    ring: "rgba(192, 38, 211, 0.74)",
    dot: "#c026d3",
  },
  {
    name: "lime",
    bg: "rgba(236, 252, 203, 0.94)",
    bgHover: "rgba(217, 249, 157, 0.92)",
    bgFocus: "#d9f99d",
    border: "rgba(101, 163, 13, 0.72)",
    ring: "rgba(101, 163, 13, 0.78)",
    dot: "#65a30d",
  },
  {
    name: "indigo",
    bg: "rgba(224, 231, 255, 0.92)",
    bgHover: "rgba(199, 210, 254, 0.90)",
    bgFocus: "#c7d2fe",
    border: "rgba(79, 70, 229, 0.68)",
    ring: "rgba(79, 70, 229, 0.75)",
    dot: "#4f46e5",
  },
  {
    name: "coral",
    bg: "rgba(254, 226, 226, 0.92)",
    bgHover: "rgba(254, 202, 202, 0.90)",
    bgFocus: "#fecaca",
    border: "rgba(220, 38, 38, 0.68)",
    ring: "rgba(220, 38, 38, 0.75)",
    dot: "#dc2626",
  },
  {
    name: "gold",
    bg: "rgba(254, 249, 195, 0.95)",
    bgHover: "rgba(254, 240, 138, 0.92)",
    bgFocus: "#fef08a",
    border: "rgba(202, 138, 4, 0.72)",
    ring: "rgba(202, 138, 4, 0.78)",
    dot: "#ca8a04",
  },
];

export function getGlossColor(colorIndex: number): GlossColorToken {
  const n = GLOSS_HIGHLIGHT_PALETTE.length;
  const idx = ((colorIndex % n) + n) % n;
  return GLOSS_HIGHLIGHT_PALETTE[idx];
}
