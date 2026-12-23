// Headless checks for text recognition and contents detection.
// cd fixtures && uv run make_reading_fixtures.py; then: bun scripts/reading-check.ts [name filter]
// OCR=real with a scanned book's name (scan-report, scan-book-parts…) reads it all and finds its contents.
// OCR=real runs the real engine on the scans. Recognition is slow, so
// pass a filter to run one part: OCR=real bun scripts/reading-check.ts columns
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { findContents } from "../src/contents/find";
import type { TextWord } from "../src/engine/markup";
import type { DocInfo, LinkInfo, OutlineNode } from "../src/engine/types";
import { PARAMS, readPage } from "../src/ocr/page";
import { toPage, type Turn } from "../src/ocr/words";
import { arrayBuffer, loadWorker } from "./harness";
import { readAll } from "./ocr-pool";

const DIR = "fixtures/out/reading";
const filter = process.argv[2] ?? "";
const call = await loadWorker();
const open = (name: string) => call<{ info: DocInfo }>("open", arrayBuffer(readFileSync(`${DIR}/${name}.pdf`)));
type Probe = { text: string; x: number; y: number };
const truth = JSON.parse(readFileSync(`${DIR}/truth.json`, "utf8")) as {
  scans: Record<string, { pages: string[]; probe: Probe | null }>;
  contents: Record<string, { title: string; page: number; level: number }[]>;
};

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`);
  if (!ok) failed++;
}

// Share of the true words read, in order: 1 - (word edits needed / true words).
function accuracy(want: string, got: string) {
  const words = (s: string) => s.replace(/[‘’]/g, "'").split(/\s+/).filter(Boolean);
  const [a, b] = [words(want), words(got)];
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  a.forEach((w, i) => {
    const next = [i + 1];
    b.forEach((v, j) => next.push(Math.min(row[j + 1] + 1, next[j] + 1, row[j] + (w === v ? 0 : 1))));
    row = next;
  });
  return Math.max(0, 1 - row[b.length] / a.length);
}
async function distance(p: Probe) {
  const [hit] = await call<{ quads: number[][] }[]>("search", p.text, 0, 1);
  if (!hit) return Infinity;
  const q = hit.quads[0];
  return Math.hypot((q[0] + q[2] + q[4] + q[6]) / 4 - p.x, (q[1] + q[3] + q[5] + q[7]) / 4 - p.y);
}

// How a document's contents compare with the true list.
type Flat = { title: string; page: number; level: number; y?: number };
const flat = (nodes: OutlineNode[], level = 0): Flat[] => nodes.flatMap((n) => [{ title: n.title, page: n.page, level, y: n.y }, ...flat(n.children, level + 1)]);
const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}]/gu, "");
async function find(info: DocInfo, live = () => true) {
  return findContents({
    labels: info.pages.map((p) => p.label),
    textLines: (from, count) => call("textLines", from, count),
    links: async (page) => (await call<{ links: LinkInfo[] }>("pageExtras", page)).links,
    live,
  });
}
function compare(name: string, got: Flat[]) {
  const want = truth.contents[name];
  const right = want.filter((w) => got.some((g) => letters(g.title) === letters(w.title) && g.page === w.page && g.level === w.level)).length;
  // Recognised text may lose an entry; it must not invent any.
  const enough = name.startsWith("scan-") ? right >= want.length * 0.8 : right === want.length;
  check(`contents of ${name}`, enough && got.length <= want.length, `${right} of ${want.length} right, ${got.length - right} wrong`);
  if (!enough || got.length > want.length) console.log(got.map((g) => `  ${"  ".repeat(g.level)}${g.title} → ${g.page + 1}`).join("\n"));
}

// ---------- text layer ----------

if (!filter) {
  await open("scan-clean");
  check("a scan is a picture of text", (await call<number[]>("scannedPages", 0, 1)).length === 1);
  await open("scan-header");
  check("so is a scan with a typed header", (await call<number[]>("scannedPages", 0, 1)).length === 1);
  await open("letter");
  check("a typed letter is not", (await call<number[]>("scannedPages", 0, 1)).length === 0);

  const leaders = async (page: number) => (await call<{ leaders: number }>("ocrImage", page, 300 / 72, 0)).leaders;
  await open("scan-book");
  check("dotted leaders are found on a contents page", (await leaders(2)) === 15 && (await leaders(5)) === 0);
  await open("scan-noisy");
  check("and not in paper grain", (await leaders(0)) === 0);

  // Every script goes in and comes out; words keep their spaces, Chinese has none.
  const line = (y: number, words: string[], space = true): TextWord[] =>
    words.map((t, k) => ({ t, box: [72 + k * 90, y, 150 + k * 90, y + 14], space: space && k < words.length - 1 }));
  await open("scan-clean");
  await call("addTextLayer", 0, [
    ...line(100, ["Портовое", "управление"]),
    ...line(140, ["नमस्ते", "दुनिया"]),
    ...line(180, ["港口", "管理"], false),
    ...line(220, ["العالم", "مرحبا"]), // as seen, left to right
    ...line(260, ["Zażółć", "gęślą", "Ωμέγα"]),
  ]);
  await call("open", arrayBuffer(await call<Uint8Array>("save", false)));
  const text = await call<string>("pageText", 0);
  for (const s of ["Портовое управление", "नमस्ते दुनिया", "港口管理", "مرحبا العالم", "Zażółć gęślą Ωμέγα"]) check(`text layer keeps “${s}”`, text.includes(s));
  if (failed) console.log(JSON.stringify(text));
  for (const s of ["управление", "दुनिया", "管理", "مرحبا"]) check(`and finds “${s}”`, (await call<unknown[]>("search", s, 0, 1)).length === 1);
  const again = await call<Uint8Array>("save", false);
  check("the layer stays small", again.length < readFileSync(`${DIR}/scan-clean.pdf`).length + 25_000, `${again.length} bytes`);

  // Words measured on a turned, straightened picture land where they are on the page.
  for (const [turn, x, y] of [[0, 100, 200], [90, 642, 100], [180, 495, 642], [270, 200, 495]] as [Turn, number, number][]) {
    await open("scan-clean");
    await call("addTextLayer", 0, [{ t: "marker", box: [x - 30, y - 6, x + 30, y + 6] }], toPage(turn, 0, 595, 842));
    const d = await distance({ text: "marker", x: 100, y: 200 });
    check(`a page turned ${turn}° maps back`, d < 3, `${d.toFixed(1)} pt off`);
  }
  await open("scan-clean");
  await call("addTextLayer", 0, [{ t: "one", box: [72, 100, 100, 112] }]);
  const h = await call<{ canUndo: boolean; dirty: boolean }>("history");
  check("recognising leaves the document unedited", !h.canUndo && !h.dirty);
  await call("addTextLayer", 0, [{ t: "two", box: [72, 100, 100, 112] }]);
  check("reading again replaces the text", (await call<string>("pageText", 0)).trim() === "two");
  check("a read page is no longer a picture of text", (await call<number[]>("scannedPages", 0, 1)).length === 0);
  await call("clearTextLayers");
  // A redaction takes the words with it, from the saved file too; a signed file stays as it was.
  await call("addTextLayer", 0, [{ t: "secret", box: [72, 100, 130, 112] }]);
  await call("addRedactRect", 0, [70, 98, 140, 114]);
  await call("applyRedactions");
  check("redacting forgets the recognised words", !(await call<string>("pageText", 0)).includes("secret"));
  const signed = readFileSync("fixtures/out/signed.pdf");
  await call("open", arrayBuffer(signed));
  await call("addTextLayer", 0, [{ t: "extra", box: [72, 700, 130, 712] }]);
  check("a signed file is saved without them", Buffer.compare(Buffer.from(await call<Uint8Array>("save", false)).subarray(0, signed.length), signed) === 0);
  await open("scan-clean");
  await call("addTextLayer", 0, [{ t: "two", box: [72, 100, 100, 112] }]);
  await call("clearTextLayers");
  check("until its text is cleared", (await call<string>("pageText", 0)).trim() === "" && (await call<number[]>("scannedPages", 0, 1)).length === 1);
}

// ---------- real recognition ----------

const LANG: Record<string, string> = { "scan-russian": "rus" };
const FLOOR: Record<string, number> = { "scan-noisy": 0.95 };
if (process.env.OCR === "real") {
  const { createWorker } = await import("tesseract.js");
  for (const [name, { pages, probe }] of Object.entries(truth.scans).filter(([n]) => n.includes(filter) && !(n in truth.contents))) {
    const lang = LANG[name] ?? "eng";
    // English is the model that ships with Quire.
    const from = lang === "eng" ? { langPath: "public/ocr", cacheMethod: "none" } : { cachePath: process.env.TESS ?? tmpdir(), langPath: `https://cdn.jsdelivr.net/npm/@tesseract.js-data/${lang}/4.0.0_best_int` };
    const worker = await createWorker(lang, 1, from);
    await worker.setParameters(PARAMS as never);
    const r = await open(name);
    const start = performance.now();
    let turn: Turn = 0;
    let score = 0;
    for (const [i, want] of pages.slice(0, 3).entries()) {
      const read = await readPage((image, options) => worker.recognize(Buffer.from(image), options, { blocks: true }) as never, (scale, t) => call("ocrImage", i, scale, t), r.info.pages[i], turn);
      turn = read.turn;
      await call("addTextLayer", i, read.words, read.matrix);
      score += accuracy(want, await call<string>("pageText", i)) / Math.min(3, pages.length);
    }
    const off = probe ? await distance(probe) : 0;
    const secs = (performance.now() - start) / 1000 / Math.min(3, pages.length);
    check(`${name} reads`, score >= (FLOOR[name] ?? 0.97) && off < 4, `${(score * 100).toFixed(1)}% of words, “${probe?.text ?? ""}” ${off.toFixed(1)} pt off, ${secs.toFixed(1)} s a page`);
    await worker.terminate();
  }
  // Contents from recognised text: every page is needed, so ask for these by name.
  for (const name of Object.keys(truth.contents).filter((n) => n.startsWith("scan-") && n === filter)) await scannedContents(name);
}

async function scannedContents(name: string) {
  const { info } = await open(name);
  const start = performance.now();
  await readAll(call, info.pages);
  console.log(`${name}: ${info.pageCount} pages in ${((performance.now() - start) / 1000).toFixed(1)} s`);
  compare(name, flat((await find(info))!.nodes));
}

// ---------- contents ----------

if (!filter) {
  for (const name of Object.keys(truth.contents).filter((n) => !n.startsWith("scan-"))) {
    const { info } = await open(name);
    const got = flat((await find(info))!.nodes);
    compare(name, got);
    if (got.length) check("and every entry knows its height on the page", got.every((g) => g.y !== undefined));
  }
  const { info } = await open("scan-clean");
  const r = (await find(info))!;
  check("a scan has no contents, and says why", !r.nodes.length && r.scanned);
  let asked = 0;
  const report = await open("report-headings");
  check("stops when another document shows", (await find(report.info, () => ++asked < 1)) === null && asked === 1);
  const marks = (await open("bookmarks-one-page")).info.outline;
  check("bookmarks keep their height", marks.map((m) => Math.round(m.y ?? 0)).join() === "84,304,524", marks.map((m) => m.y).join());
}

console.log(failed ? `\n${failed} check(s) failed` : "\nall reading checks passed");
process.exit(failed ? 1 : 0);
