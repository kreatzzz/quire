import type { Matrix, TextWord } from "../engine/markup";

// Tesseract boxes are in image pixels; the page was rendered at `scale` px per point.
type Box = { x0: number; y0: number; x1: number; y1: number };
export interface OcrLine {
  bbox: Box;
  baseline?: Box;
  rowAttributes?: { rowHeight: number };
  words: { text: string; bbox: Box; confidence: number }[];
}

// Chinese and Japanese are written without spaces, but Tesseract splits them into words.
const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/;
export const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;

// Each word keeps its own x-range but takes its height from the line: a word like "was"
// has no ascenders, so its own box would make the invisible text far too small.
export const toPageWords = (lines: OcrLine[], scale: number): TextWord[] =>
  lines.flatMap((l) => {
    const words = l.words.filter((w) => w.text.trim() && w.confidence >= 20);
    // Specks and pictures come out as lines of guesses.
    if (words.reduce((sum, w) => sum + w.confidence, 0) < words.length * 40) return [];
    // Tesseract lists right-to-left words in reading order; the layer is written left to right.
    if (words.some((w) => RTL.test(w.text))) words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
    const { bbox, baseline: b } = l;
    // Ascender to descender. The box is shorter when a line has neither.
    const box = bbox.y1 - bbox.y0;
    const height = Math.min(Math.max(l.rowAttributes?.rowHeight ?? box, box), box * 1.6);
    return words.map((w, k): TextWord => {
      const x = (w.bbox.x0 + w.bbox.x1) / 2;
      const base = b && b.x1 > b.x0 ? b.y0 + ((b.y1 - b.y0) * (x - b.x0)) / (b.x1 - b.x0) : bbox.y1 - height * DESCENT;
      const next = words[k + 1];
      const t = w.text.trim();
      return {
        t,
        box: [w.bbox.x0 / scale, (base - height * (1 - DESCENT)) / scale, w.bbox.x1 / scale, (base + height * DESCENT) / scale],
        space: !!next && !(UNSPACED.test(t.at(-1)!) && UNSPACED.test(next.text.trim()[0])),
      };
    });
  });
// The share of a line's height below its baseline: 0.207 / (0.718 + 0.207) em, as in Helvetica.
const DESCENT = 0.224;

export type Turn = 0 | 90 | 180 | 270;

// Maps the straightened picture's points back to the page. The picture was the page turned
// clockwise by `turn`, then rotated about its centre by `skew` radians (clockwise).
export function toPage(turn: Turn, skew: number, width: number, height: number): Matrix {
  const [w, h] = turn % 180 ? [height, width] : [width, height];
  const [c, s] = [Math.cos(skew), Math.sin(skew)];
  const [cx, cy] = [w / 2, h / 2];
  // Undo the skew: rotate by -skew about the centre.
  const m: Matrix = [c, -s, s, c, cx - c * cx - s * cy, cy + s * cx - c * cy];
  // Undo the turn.
  const back = ([x, y]: [number, number]): [number, number] =>
    turn === 90 ? [y, height - x] : turn === 180 ? [width - x, height - y] : turn === 270 ? [width - y, x] : [x, y];
  const [ox, oy] = back([m[4], m[5]]);
  const [ax, ay] = back([m[4] + m[0], m[5] + m[1]]);
  const [bx, by] = back([m[4] + m[2], m[5] + m[3]]);
  return [ax - ox, ay - oy, bx - ox, by - oy, ox, oy];
}
