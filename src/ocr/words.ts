import type { Word } from "../engine/markup";

// Tesseract boxes are in image pixels; the page was rendered at `scale` px per point.
type Box = { x0: number; y0: number; x1: number; y1: number };
export interface OcrLine {
  bbox: Box;
  words: { text: string; bbox: Box; confidence: number }[];
}

// Each word keeps its own x-range but takes its line's y-range: a word like "was"
// has no ascenders, so its own box would make the invisible text far too small.
export const toPageWords = (lines: OcrLine[], scale: number): Word[] =>
  lines.flatMap((l) =>
    l.words
      .filter((w) => w.text.trim() && w.confidence >= 20)
      .map((w) => ({ t: w.text.trim(), box: [w.bbox.x0 / scale, l.bbox.y0 / scale, w.bbox.x1 / scale, l.bbox.y1 / scale] as Word["box"] })),
  );
