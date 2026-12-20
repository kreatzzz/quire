import type { RGB } from "../engine/types";

export const MARKUP_COLORS: { name: string; rgb: RGB }[] = [
  { name: "Yellow", rgb: [1, 0.82, 0.2] },
  { name: "Green", rgb: [0.52, 0.85, 0.45] },
  { name: "Blue", rgb: [0.45, 0.72, 1] },
  { name: "Pink", rgb: [1, 0.52, 0.72] },
  { name: "Vermilion", rgb: [0.93, 0.38, 0.2] },
];

export const INK_COLORS: { name: string; rgb: RGB }[] = [
  { name: "Ink blue", rgb: [0.11, 0.2, 0.55] },
  { name: "Black", rgb: [0.1, 0.1, 0.1] },
  { name: "Red", rgb: [0.82, 0.18, 0.16] },
  { name: "Green", rgb: [0.12, 0.5, 0.3] },
];

export const sameRGB = (a: RGB | null, b: RGB) => !!a && a.every((v, i) => Math.abs(v - b[i]) < 0.02);
