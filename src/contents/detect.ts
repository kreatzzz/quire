// Works out a table of contents from a document's text when it has no bookmarks: from its
// printed contents page if there is one, otherwise from its headings. Pure functions over
// text lines, so the headless checks run them too. When unsure, they return nothing.
import type { OutlineNode, PageLines, Rect, TextLine } from "../engine/types";

interface Entry {
  title: string;
  page: number;
  y?: number;
  level: number;
}

const MAX_TITLE = 160;
const MIN_ENTRIES = 3;

// Letters only, so "2.1 Sources" in a contents list equals "Sources" on its page.
const key = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[^\p{L}]/gu, "");
const mode = <T>(items: Iterable<[T, number]>): [T, number] | undefined => {
  const sum = new Map<T, number>();
  for (const [v, n] of items) sum.set(v, (sum.get(v) ?? 0) + n);
  return [...sum].reduce<[T, number] | undefined>((a, b) => (a && a[1] >= b[1] ? a : b), undefined);
};
const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by;

function tree(entries: Entry[]): OutlineNode[] {
  const root: OutlineNode[] = [];
  const open: { level: number; children: OutlineNode[] }[] = [{ level: -1, children: root }];
  for (const { title, page, y, level } of entries) {
    while (open.at(-1)!.level >= level) open.pop();
    const node: OutlineNode = { title, page, y, children: [] };
    open.at(-1)!.children.push(node);
    open.push({ level, children: node.children });
  }
  return root;
}

// How deep a number says a heading is: "2" 0, "2.1" 1, "A.3.2" 2. -1 without one.
function depth(title: string): number {
  const m = /^(?:(?:chapter|part|section|appendix|annex|kapitel|chapitre|capítulo|capitolo|глава|раздел)\s+)?(\d{1,2}|[A-Z]|[IVX]{1,5})((?:\.\d{1,3})*)[.:)]?\s+\S/iu.exec(title);
  if (!m || (/^[a-z]/.test(title))) return -1;
  const parts = m[2] ? m[2].split(".").length - 1 : 0;
  // A lone capital is only a number when punctuated: "A. Scope", not "A history".
  return !parts && /^[A-Z]\s/.test(title) ? -1 : parts;
}

// ---------- printed contents page ----------

const TITLE = /^(table of contents?|contents?|brief contents|inhalt(sverzeichnis)?|sommaire|table des matières|índice|contenido|indice|sommario|sumário|inhoud(sopgave)?|spis treści|содержание|оглавление|зміст|目录|目錄|目次|차례|목차|içindekiler|mục lục|विषय[- ]?सूची|المحتويات|فهرس)$/iu;
const OTHER_LIST = /^(list of )?(figures|tables|illustrations|abbreviations|acronyms|exhibits|abbildungsverzeichnis|tabellenverzeichnis)\b/i;
const LEADER = /\s*(?:[.·•…_‥]\s?){3,}.*$/u;
const NUMBER = /^(?:(.*?)[\s.·•…_‥]+)?((?:[A-Z\d]{1,2}[-–])?\d{1,4}|[ivxl]{1,7})$/u;

export interface Row {
  title: string;
  printed: string;
  x: number;
  y: number;
  top: number;
  mid: number; // middle of the last line, to find its link
  page: number; // the contents page it is on
}

// Pieces on one baseline, left to right.
function rowsOf(lines: TextLine[]): TextLine[][] {
  const rows: TextLine[][] = [];
  for (const l of lines.toSorted((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const row = rows.at(-1);
    if (row && near(row[0].y, l.y, l.size * 0.5)) row.push(l);
    else rows.push([l]);
  }
  for (const r of rows) r.sort((a, b) => a.x0 - b.x0);
  return rows;
}

const roman = (s: string) => {
  const v: Record<string, number> = { i: 1, v: 5, x: 10, l: 50 };
  return [...s].reduce((n, c, k) => n + (v[c] < (v[s[k + 1]] ?? 0) ? -v[c] : v[c]), 0);
};
// Sort value: front matter first, then pages; "3-12" is chapter 3, page 12.
const rank = (p: string) => {
  if (/^[ivxl]+$/.test(p)) return roman(p) - 1000;
  const [a, b] = p.split(/[-–]/);
  return b === undefined ? Number(a) : (Number.parseInt(a, 36) || 0) * 1000 + Number(b);
};

// A contents page set in two columns is read one column after the other.
function contentsRows(p: PageLines, page: number, first: boolean): Row[] {
  const whole = columnRows(p, page, first);
  const mid = p.width / 2;
  if (p.lines.filter((l) => l.x0 < mid - 12 && l.x1 > mid + 12).length > p.lines.length * 0.1) return whole;
  const titled = first && p.lines.some((l) => TITLE.test(l.t));
  const [left, right] = [p.lines.filter((l) => l.x0 < mid - 12), p.lines.filter((l) => l.x0 >= mid - 12)].map((lines) => columnRows({ ...p, lines }, page, first && !titled));
  return left.length >= 5 && right.length >= 5 ? [...left, ...right] : whole;
}

function columnRows(p: PageLines, page: number, first: boolean): Row[] {
  const rows = rowsOf(p.lines);
  const heading = rows.findIndex((r) => TITLE.test(r.map((l) => l.t).join(" ").replace(/[:.]$/, "")));
  if (first && heading < 0 && !p.lines.some((l) => LEADER.test(l.t))) return [];
  const matched: (Row & { right: number; dots: boolean; at: number })[] = [];
  const body: TextLine[][] = [];
  for (const r of rows.slice(heading + 1)) {
    const text = r.map((l) => l.t).join(" ");
    if (OTHER_LIST.test(text) && !NUMBER.test(text)) break;
    body.push(r);
    const m = NUMBER.exec(text);
    if (!m || TITLE.test(m[1] ?? "")) continue; // "Contents ix" is the page's own header
    const dots = LEADER.test(m[1] ?? "") || /[.·…_‥]{3}/.test(text);
    matched.push({ title: (m[1] ?? "").replace(LEADER, "").trim(), printed: m[2], x: r[0].x0, y: r[0].y, top: r[0].top, mid: r[0].top + r[0].size * 0.6, page, right: r.at(-1)!.x1, dots, at: body.length - 1 });
  }
  // Page numbers line up on the right, or follow a numbered title directly.
  const edge = mode(matched.map((m) => [Math.round(m.right / 4), 1]));
  const kept = matched.filter((m) => edge && (near(m.right / 4, edge[0], 1.6) || depth(m.title) > 0));
  const out: Row[] = [];
  let used = 0;
  let last = -1;
  for (const m of kept) {
    // A long title wraps: only its last line has the number.
    let { title, x, top } = m;
    for (let k = m.at - 1; k > last; k--) {
      const r = body[k];
      const above = body[k + 1][0];
      const start = Math.min(...body.map((b) => b[0].x0));
      const wide = r.at(-1)!.x1 - start > (m.right - start) * 0.6;
      if (!wide || above.y - r[0].y > above.size * 1.7) break;
      title = `${r.map((l) => l.t).join(" ")} ${title}`;
      [x, top] = [r[0].x0, r[0].top];
      used++;
    }
    last = m.at;
    used++;
    if (/\p{L}{2}/u.test(title) && title.length <= MAX_TITLE) out.push({ title, printed: m.printed, x, y: m.y, top, mid: m.mid, page });
  }
  const dotted = kept.filter((m) => m.dots).length > kept.length / 2;
  const enough = heading >= 0 ? 0.4 : dotted || !first ? 0.6 : 2;
  return used >= body.length * enough ? out : [];
}

// The rows of the printed contents, over as many pages as it runs. Empty when there is none.
export function printedContents(pages: PageLines[]): Row[] {
  const limit = Math.min(pages.length, Math.max(12, Math.min(40, pages.length * 0.15)));
  for (let i = 0; i < limit; i++) {
    let rows = contentsRows(pages[i], i, true);
    if (!rows.length) continue;
    for (let k = i + 1; k < pages.length; k++) {
      const more = contentsRows(pages[k], k, false);
      if (!more.length || rank(more[0].printed) < rank(rows.at(-1)!.printed)) break;
      rows = rows.concat(more);
    }
    rows = rows.filter((r) => !/^(figure|fig\.|table|exhibit)\s+[\dA-Z]/i.test(r.title));
    const falls = rows.filter((r, k) => k > 0 && rank(r.printed) < rank(rows[k - 1].printed)).length;
    if (rows.length >= MIN_ENTRIES && falls <= rows.length * 0.1) return rows;
  }
  return [];
}

export interface PageLink {
  page: number; // the page the link is on
  rect: Rect;
  to: number;
  toY?: number;
}

// The link whose middle is closest to this height, among those that start near `x` or cover it.
function linkAt(links: PageLink[], page: number, x: number, y: number): PageLink | undefined {
  const off = (l: PageLink) => Math.abs((l.rect[1] + l.rect[3]) / 2 - y);
  const here = links.filter((l) => l.page === page && l.rect[0] < x + 60 && l.rect[2] > x && off(l) < Math.max(6, (l.rect[3] - l.rect[1]) / 2));
  return here.reduce<PageLink | undefined>((a, b) => (a && off(a) <= off(b) ? a : b), undefined);
}

// Finds the real page of every row: by its link, its page label, the number printed on the
// page, or its title. `labels` are the document's own page labels.
export function resolveContents(rows: Row[], pages: PageLines[], links: PageLink[], labels: string[]): OutlineNode[] {
  const own = new Set(rows.map((r) => r.page));
  const after = Math.max(...own);
  // Where each title appears as a line of its own.
  const wanted = new Set(rows.map((r) => key(r.title)));
  const seen = new Map<string, { page: number; y: number }[]>();
  const offsets: [number, number][] = [];
  const printedAs = new Map<string, number>();
  pages.forEach((p, i) => {
    for (const l of p.lines) {
      const k = key(l.t);
      if (!own.has(i) && wanted.has(k)) seen.set(k, [...(seen.get(k) ?? []), { page: i, y: l.top }]);
      if (l.y > p.height * 0.11 && l.y < p.height * 0.89) continue;
      const n = /^(?:page\s+)?[-–—\s]*((?:[A-Z\d]{1,2}[-–])?\d{1,4}|[ivxl]{1,7})[-–—\s]*$/i.exec(l.t) ?? /^(\d{1,4})\s+\p{L}/u.exec(l.t) ?? /\p{L}\D*\s(\d{1,4})$/u.exec(l.t);
      if (!n) continue;
      if (/^\d+$/.test(n[1])) offsets.push([i - Number(n[1]), 1]);
      else printedAs.set(n[1], printedAs.get(n[1]) ?? i);
    }
  });
  const places = (r: Row) => seen.get(key(r.title)) ?? [];
  for (const r of rows) if (/^\d+$/.test(r.printed)) for (const at of places(r)) offsets.push([at.page - Number(r.printed), 1]);
  // Ways to turn a printed number into a page. Page labels are sometimes wrong and printed
  // numbers sometimes missing, so use the way that leads to the most titles.
  const label = new Map(labels.map((l, i) => [l, i]));
  const offset = mode(offsets);
  const ways = [
    (n: string) => (offset && offset[1] > 1 && /^\d+$/.test(n) ? Number(n) + offset[0] : printedAs.get(n)),
    (n: string) => label.get(n),
    (n: string) => printedAs.get(n),
  ].map((find) => ({ find, right: rows.filter((r) => places(r).some((s) => s.page === find(r.printed))).length }));
  const { find } = ways.reduce((a, b) => (b.right > a.right ? b : a));

  let sure = 0;
  const entries: Entry[] = [];
  const indents: number[] = [];
  for (const r of rows) if (!indents.some((x) => near(x, r.x, 6))) indents.push(r.x);
  indents.sort((a, b) => a - b);
  const numbered = rows.filter((r) => depth(r.title) >= 0).length > rows.length * 0.6;
  for (const r of rows) {
    const link = linkAt(links, r.page, r.x, r.mid);
    const at = link?.to ?? find(r.printed);
    const k = key(r.title);
    let hit = at === undefined ? places(r).find((s) => s.page > after) : places(r).find((s) => near(s.page, at, link ? 0 : 1));
    // A title that wraps on its page, or that was misread slightly.
    if (!hit && at !== undefined && k.length > 5) {
      const l = pages[at]?.lines.find((l) => l.t.length > 5 && similar(key(l.t), k));
      if (l) hit = { page: at, y: l.top };
    }
    const page = hit?.page ?? at;
    if (page === undefined || page < 0 || page >= pages.length) continue;
    if (hit || link) sure++;
    const byIndent = indents.findIndex((x) => near(x, r.x, 6));
    const level = Math.min(indents.length > 1 ? byIndent : numbered ? Math.max(0, depth(r.title)) : 0, 4);
    entries.push({ title: r.title, page, y: hit?.y ?? link?.toY, level });
  }
  const good = entries.length >= MIN_ENTRIES && entries.length >= rows.length * 0.7 && sure >= entries.length * 0.4;
  return good ? tree(entries) : [];
}

// A contents page made of links with no page numbers, as web pages printed to PDF have.
export function linkedContents(pages: PageLines[], links: PageLink[]): OutlineNode[] {
  const entries: Entry[] = [];
  scan: for (const page of new Set(links.map((l) => l.page))) {
    for (const row of rowsOf(pages[page].lines)) {
      const link = linkAt(links, page, row[0].x0, row[0].top + row[0].size * 0.6);
      const title = row.map((l) => l.t).join(" ").replace(LEADER, "");
      if (!link || key(title).length < 2 || title.length > MAX_TITLE || TITLE.test(title)) continue;
      // Links that jump back are references in the text: the list is over.
      if (link.to < (entries.at(-1)?.page ?? 0)) break scan;
      entries.push({ title, page: link.to, y: link.toY, level: Math.max(0, depth(title)) });
    }
  }
  return entries.length >= MIN_ENTRIES ? tree(entries) : [];
}
export const isContentsPage = (p: PageLines) => p.lines.some((l) => TITLE.test(l.t.replace(/[:.]$/, "")));

// Same start, or nearly the same letter pairs.
function similar(a: string, b: string): boolean {
  if (a.length < 5) return false;
  if (b.startsWith(a) && a.length > b.length * 0.4) return true;
  const pairs = (s: string) => new Set(Array.from({ length: s.length - 1 }, (_, k) => s.slice(k, k + 2)));
  const [x, y] = [pairs(a), pairs(b)];
  let both = 0;
  for (const p of x) if (y.has(p)) both++;
  return (2 * both) / (x.size + y.size) > 0.75;
}

// ---------- headings ----------

const FRONT = /^(abstract|summary|executive summary|preface|foreword|acknowledge?ments?|introduction|about|copyright)/i;

interface Heading extends TextLine {
  page: number;
  style: string;
  depth: number;
}

// The size half the text is smaller than.
function middle(chars: [number, number][]): number {
  let left = chars.reduce((n, c) => n + c[1], 0) / 2;
  return chars.toSorted((a, b) => a[0] - b[0]).find((c) => (left -= c[1]) <= 0)?.[0] ?? 0;
}

// Reads like a title: not a sentence, a lead-in, a list item or a line that breaks off.
const isTitle = ({ t }: Heading) =>
  t.length <= MAX_TITLE &&
  /\p{L}{2}|[\u3040-\u9fff]/u.test(t) &&
  !/^(figure|fig\.|table|note|exhibit)\b|^[a-z][.)]?\s|^[•·▪◦–—-]/iu.test(t.replace(/^[A-Z][.)]?\s/, "")) &&
  !/^\p{Ll}/u.test(t) &&
  !/([.,;:–-]|\b(and|or|of|the|a|an|to|for|in|with|if))$/i.test(t.replace(/\b(etc|inc|co)\.$/i, "")) &&
  !/\p{Ll}{2}[.;]\s/u.test(t) &&
  !LEADER.test(t) &&
  !TITLE.test(t);

const half = (n: number) => Math.round(n * 2) / 2;

export function headings(pages: PageLines[]): OutlineNode[] {
  if (pages.length < MIN_ENTRIES) return []; // a letter or a form doesn't need contents
  const chars = pages.flatMap((p) => p.lines.map((l): [number, number] => [half(l.size), l.t.length]));
  const total = chars.reduce((n, c) => n + c[1], 0);
  const usual = mode(chars);
  if (!usual) return [];
  // Recognised text has no single body size: every line is measured from the picture and is a
  // little off. Then the middle size is the body, and headings are grouped more loosely.
  const exact = new Map<number, number>();
  for (const p of pages) for (const l of p.lines) exact.set(Math.round(l.size * 10), (exact.get(Math.round(l.size * 10)) ?? 0) + l.t.length);
  const common = [...exact.values()].sort((a, b) => b - a).slice(0, 3);
  const loose = common.reduce((a, b) => a + b, 0) < total * 0.6;
  const body = loose ? middle(chars) : usual[0];
  const isBody = (size: number) => (loose ? near(size, body, body * 0.12) : half(size) === body);
  // Heading sizes, largest first; a new group starts where the size clearly drops.
  const groups = new Map<number, number>();
  let last = Infinity;
  for (const size of [...new Set(chars.map((c) => c[0]))].sort((a, b) => b - a)) {
    groups.set(size, last / size > (loose ? 1.13 : 1.001) ? size : groups.get(last)!);
    last = size;
  }
  const boldBody = pages.reduce((n, p) => n + p.lines.reduce((m, l) => m + (l.bold && isBody(l.size) ? l.t.length : 0), 0), 0) > total * 0.4;

  // Running headers and footers: the same words at the same height on several pages.
  // Near the edges their page number changes from page to page.
  const place = (l: TextLine, p: PageLines) => `${l.y < p.height * 0.1 || l.y > p.height * 0.9 ? key(l.t) : l.t}@${Math.round(l.y / 4)}`;
  const repeats = new Map<string, number>();
  for (const p of pages) for (const k of new Set(p.lines.map((l) => place(l, p)))) repeats.set(k, (repeats.get(k) ?? 0) + 1);

  const found: Heading[] = [];
  pages.forEach((p, page) => {
    const rows = rowsOf(p.lines);
    const rowOf = new Map(rows.flatMap((r) => r.map((l) => [l, r] as const)));
    // Where columns start: left edges shared by many lines.
    const edges = new Map<number, number>();
    for (const l of p.lines) edges.set(Math.round(l.x0 / 4), (edges.get(Math.round(l.x0 / 4)) ?? 0) + 1);
    const starts = [...edges].filter(([, n]) => n > p.lines.length * 0.12).map(([x]) => x * 4);
    const column = (l: TextLine) => starts.filter((x) => x <= l.x0 + 6).length;
    let prev: { l: TextLine; h: Heading } | null = null;
    p.lines.forEach((l, k) => {
      const big = l.size >= body * 1.12;
      const strong = l.bold && !boldBody && l.size >= body * 0.95;
      const before = p.lines[k - 1];
      const after = p.lines[k + 1];
      // In plain text (typewriter, recognised scans), a number and space around it have to do.
      const alone = (o?: TextLine) => !o || Math.abs(o.y - l.y) > l.size * 1.6;
      const plain = depth(l.t) >= 1 && l.size >= body * 0.95 && l.t.length < 80 && alone(before) && alone(after);
      const style = `${groups.get(half(l.size))}${l.bold ? "b" : ""}`;
      if (!(big || strong || plain) || (repeats.get(place(l, p)) ?? 0) > 2) return void (prev = null);
      if (l.y < p.height * 0.04 || l.y > p.height * 0.95) return void (prev = null);
      // Other text on the same line: a table row or a form, unless it is the other column.
      const row = rowOf.get(l)!.filter((o) => column(o) === column(l));
      const number = row.length === 2 && row[0] !== l && /^[\dA-Z]{1,2}(\.\d+)*\.?$/.test(row[0].t) ? row[0] : null;
      if (row.length > 1 && !number) return void (prev = null);
      // A heading over two lines is one entry.
      if (prev && prev.h.style === style && l.y - prev.l.y < l.size * 1.7 && l.y > prev.l.y && depth(l.t) < 0) {
        prev.h.t += ` ${l.t}`;
        return void (prev = { l, h: prev.h });
      }
      const t = number ? `${number.t} ${l.t}` : l.t;
      const h: Heading = { ...l, t, page, style, depth: depth(t) };
      found.push(h);
      prev = { l, h };
    });
  });

  const good = found.filter(isTitle);
  // Drop styles used for running text, tables or lead-ins rather than headings.
  const styles = new Map<string, Heading[]>();
  for (const h of good) styles.set(h.style, [...(styles.get(h.style) ?? []), h]);
  for (const [s, list] of styles) {
    const tried = found.filter((h) => h.style === s).length;
    if (list.length > pages.length * 5 || list.length < tried * 0.6 || list.reduce((n, h) => n + h.t.length, 0) > total * 0.12) styles.delete(s);
  }
  // Styles seen only on the first page belong to its title and cover.
  for (const [s, list] of styles) if (styles.size > 1 && list.every((h) => h.page === 0)) styles.delete(s);
  const order = [...styles.keys()].sort((a, b) => Number.parseFloat(b) - Number.parseFloat(a) || (b.endsWith("b") ? 1 : -1));

  let kept = good.filter((h) => styles.has(h.style));
  if (kept.length < MIN_ENTRIES || new Set(kept.map((h) => h.page)).size < 2) return [];
  // Sizes rank the levels; numbers, where headings have them, are more exact.
  const numbered = kept.filter((h) => h.depth >= 0).length > kept.length * 0.5;
  // Before "1 Introduction" come the authors and the like; keep only the usual front matter.
  if (numbered) {
    const first = kept.findIndex((h) => h.depth >= 0);
    kept = kept.filter((h, k) => k >= first || FRONT.test(h.t));
  }
  const level = new Map(
    order.map((s, k) => {
      const deep = numbered ? mode(styles.get(s)!.filter((h) => h.depth >= 0).map((h) => [h.depth, 1])) : undefined;
      return [s, deep?.[0] ?? Math.min(k, 3)];
    }),
  );
  return tree(kept.map((h) => ({ title: h.t, page: h.page, y: h.top, level: numbered && h.depth >= 0 ? h.depth : level.get(h.style)! })));
}
