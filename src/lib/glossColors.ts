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
 * 12 high-legibility highlight swatches tuned for overhead/auditorium projectors
 * on warm-paper (#f2f0ea / #ffffff): strong hue separation across index % 12,
 * washout-resistant fills/borders under ambient room light, and high-contrast badge ink.
 */
export const GLOSS_HIGHLIGHT_PALETTE: readonly GlossColorToken[] = [
  {
    name: "amber",
    bg: "rgba(253, 230, 138, 0.72)",
    bgHover: "rgba(252, 211, 77, 0.85)",
    bgFocus: "#fcd34d",
    border: "rgba(180, 83, 9, 0.85)",
    ring: "rgba(180, 83, 9, 0.90)",
    dot: "#b45309",
  },
  {
    name: "sky",
    bg: "rgba(186, 230, 253, 0.78)",
    bgHover: "rgba(125, 211, 252, 0.85)",
    bgFocus: "#7dd3fc",
    border: "rgba(3, 105, 161, 0.85)",
    ring: "rgba(3, 105, 161, 0.90)",
    dot: "#0369a1",
  },
  {
    name: "rose",
    bg: "rgba(254, 205, 211, 0.78)",
    bgHover: "rgba(253, 164, 175, 0.85)",
    bgFocus: "#fda4af",
    border: "rgba(190, 18, 60, 0.82)",
    ring: "rgba(190, 18, 60, 0.88)",
    dot: "#be123c",
  },
  {
    name: "emerald",
    bg: "rgba(167, 243, 208, 0.76)",
    bgHover: "rgba(110, 231, 183, 0.84)",
    bgFocus: "#6ee7b7",
    border: "rgba(4, 120, 87, 0.85)",
    ring: "rgba(4, 120, 87, 0.90)",
    dot: "#047857",
  },
  {
    name: "violet",
    bg: "rgba(221, 214, 254, 0.80)",
    bgHover: "rgba(196, 181, 253, 0.88)",
    bgFocus: "#c4b5fd",
    border: "rgba(109, 40, 217, 0.82)",
    ring: "rgba(109, 40, 217, 0.88)",
    dot: "#6d28d9",
  },
  {
    name: "orange",
    bg: "rgba(254, 215, 170, 0.82)",
    bgHover: "rgba(253, 186, 116, 0.88)",
    bgFocus: "#fdba74",
    border: "rgba(194, 65, 12, 0.85)",
    ring: "rgba(194, 65, 12, 0.90)",
    dot: "#c2410c",
  },
  {
    name: "teal",
    bg: "rgba(153, 246, 228, 0.76)",
    bgHover: "rgba(94, 234, 212, 0.84)",
    bgFocus: "#5eead4",
    border: "rgba(15, 118, 110, 0.85)",
    ring: "rgba(15, 118, 110, 0.90)",
    dot: "#0f766e",
  },
  {
    name: "fuchsia",
    bg: "rgba(245, 208, 254, 0.80)",
    bgHover: "rgba(240, 171, 252, 0.88)",
    bgFocus: "#f0abfc",
    border: "rgba(162, 28, 175, 0.82)",
    ring: "rgba(162, 28, 175, 0.88)",
    dot: "#a21caf",
  },
  {
    name: "lime",
    bg: "rgba(217, 249, 157, 0.82)",
    bgHover: "rgba(190, 242, 100, 0.88)",
    bgFocus: "#bef264",
    border: "rgba(77, 124, 15, 0.85)",
    ring: "rgba(77, 124, 15, 0.90)",
    dot: "#4d7c0f",
  },
  {
    name: "indigo",
    bg: "rgba(199, 210, 254, 0.80)",
    bgHover: "rgba(165, 180, 252, 0.88)",
    bgFocus: "#a5b4fc",
    border: "rgba(67, 56, 202, 0.82)",
    ring: "rgba(67, 56, 202, 0.88)",
    dot: "#4338ca",
  },
  {
    name: "coral",
    bg: "rgba(254, 202, 202, 0.80)",
    bgHover: "rgba(252, 165, 165, 0.88)",
    bgFocus: "#fca5a5",
    border: "rgba(185, 28, 28, 0.82)",
    ring: "rgba(185, 28, 28, 0.88)",
    dot: "#b91c1c",
  },
  {
    name: "gold",
    bg: "rgba(254, 240, 138, 0.82)",
    bgHover: "rgba(253, 224, 71, 0.88)",
    bgFocus: "#fde047",
    border: "rgba(161, 98, 7, 0.85)",
    ring: "rgba(161, 98, 7, 0.90)",
    dot: "#a16207",
  },
];

export function getGlossColor(colorIndex: number): GlossColorToken {
  const n = GLOSS_HIGHLIGHT_PALETTE.length;
  const idx = ((colorIndex % n) + n) % n;
  return GLOSS_HIGHLIGHT_PALETTE[idx];
}
