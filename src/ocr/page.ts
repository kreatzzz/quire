// Reads one page: straightens it, turns it upright and returns its words in page space.
// The headless checks run this too, so it must not touch the DOM.
import type { Matrix, PagePicture, TextWord } from "../engine/markup";
import { CONTENTS } from "../contents/title";
import { toPage, toPageWords, type OcrLine, type Turn } from "./words";

// Set once per worker.
export const PARAMS = {
  // Find columns and blocks. The API's default treats the page as one block and reads across columns.
  tessedit_pageseg_mode: "3",
  // Sauvola: a threshold per neighbourhood, so shadows and faded areas stay readable.
  thresholding_method: "2",
  user_defined_dpi: "250",
};

interface Recognized {
  data: { confidence: number; blocks: { paragraphs: { lines: OcrLine[] }[] }[] | null; rotateRadians?: number | null };
}
export interface ReadOptions {
  tessedit_pageseg_mode?: string;
  rotateAuto?: boolean;
  rectangle?: { left: number; top: number; width: number; height: number };
}
export type Recognize = (image: Uint8Array, options: ReadOptions) => Promise<Recognized>;
// The page's picture, turned clockwise by `turn`.
type Raster = (scale: number, turn: Turn) => Promise<PagePicture>;

export interface PageText {
  words: TextWord[];
  matrix: Matrix; // from the words' upright space to the page
  turn: Turn;
}

const ROWS = "6";
const POOR = 70; // mean confidence; upright scans score 80 to 96, turned ones 35 to 50
const TURNS: Turn[] = [0, 90, 180, 270];

// `turn` is a first guess: the last page's, since a stack is usually scanned one way round.
export async function readPage(recognize: Recognize, raster: Raster, size: { width: number; height: number }, turn: Turn = 0): Promise<PageText> {
  // 250 dpi reads as well as 300 for all but small print, and quicker. Huge pages are capped
  // to stay within memory.
  const cap = Math.sqrt(24e6 / (size.width * size.height));
  let scale = Math.min(250 / 72, cap);
  const read = async (t: Turn) => {
    const { file, leaders } = await raster(scale, t);
    // Contents pages and price lists go row by row, or the numbers become a column of their own
    // and are misread. Without dotted leaders, that shows only once the page has been read.
    const rows = async () => (await recognize(file, { rotateAuto: true, tessedit_pageseg_mode: ROWS })).data;
    if (leaders >= 5) return rows();
    const { data } = await recognize(file, { rotateAuto: true });
    if (!isList(linesOf(data))) return data;
    const again = await rows();
    return again.confidence > data.confidence - 10 ? again : data;
  };
  let data = await read(turn);
  if (data.confidence < POOR) {
    // Perhaps the page is on its side or upside down: compare all four ways, using the middle
    // of the page at 150 dpi to keep it quick.
    let best = { turn, letters: 20 };
    for (const t of [turn, ...TURNS.filter((t) => t !== turn)]) {
      const small = scale * 0.6;
      const [w, h] = (t % 180 ? [size.height, size.width] : [size.width, size.height]).map((v) => Math.floor(v * small));
      const rectangle = { left: Math.floor(w * 0.2), top: Math.floor(h * 0.2), width: Math.floor(w * 0.6), height: Math.floor(h * 0.6) };
      const n = letters((await recognize((await raster(small, t)).file, { rectangle })).data);
      // Tesseract can follow sideways lines a little, so another way must be clearly better.
      if (n > best.letters * (best.turn === turn && t !== turn ? 1.5 : 1)) best = { turn: t, letters: n };
    }
    if (best.turn !== turn) data = await read((turn = best.turn));
    // Small print can read far better a size larger.
    const larger = Math.min(300 / 72, cap);
    if (data.confidence < POOR && larger > scale) {
      const first = { data, scale };
      scale = larger;
      data = await read(turn);
      if (data.confidence < first.data.confidence) ({ data, scale } = first);
    }
  }
  return { words: toPageWords(linesOf(data), scale), matrix: toPage(turn, data.rotateRadians ?? 0, size.width, size.height), turn };
}

const linesOf = (d: Recognized["data"]) => (d.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
// A contents page, by its title or by the numbers at the end of its lines.
function isList(lines: OcrLine[]): boolean {
  const text = lines.map((l) => l.words.map((w) => w.text).join(" ").trim());
  if (text.slice(0, 6).some((t) => CONTENTS.test(t))) return true;
  const numbered = text.filter((t) => t.length < 90 && /(^|\s)\d{1,4}$/.test(t)).length;
  return numbered >= 6 && numbered > text.length * 0.35;
}
// How much was read with confidence. A mean alone can favour a page with three lucky words.
const letters = (d: Recognized["data"]) =>
  linesOf(d).reduce((sum, l) => l.words.reduce((s, w) => s + (w.confidence >= 70 ? w.text.length : 0), sum), 0);
