// How the entries of a printed contents page nest: parts, chapters, sections. Numbers say it
// best, then indents. Recognised text loses and misreads numbers ("Ill" for III), so each is
// checked against the ones around it.

export interface Entry {
  title: string;
  x: number; // left edge
  loose: boolean; // stands without a page number, as part titles often do
}

const WORDS = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|first|second|third|fourth|fifth";
const PART = `(?:part|book|unit|volume|teil|partie|parte|deel|część|часть|раздел)\\s+(?:${WORDS}|[ivxl1|]{1,6}|\\d{1,2}|[a-f])`;
export const PART_LABEL = new RegExp(`^${PART}\\s*[.:–—-]?$`, "iu"); // "PART ONE" on its own line
const PART_TITLE = new RegExp(`^${PART}\\s*[.:–—-]?\\s+(?=\\S)`, "iu");
const CHAPTER = new RegExp(`^(?:chapter|ch\\.|kapitel|chapitre|capítulo|capitolo|hoofdstuk|rozdział|глава)\\s+(?:${WORDS}|[ivxl]{1,6}|\\d{1,3})\\s*[.:–—-]?\\s+(?=\\S)`, "iu");
const DECIMAL = /^(?:\d{1,3}|[A-Z])((?:\.\d{1,3})+)[.:)]?\s+(?=\S)/u;
const ARABIC = /^(\d{1,3})[.:)]?\s+(?=\S)/u;
const LETTER = /^[A-Z][.:)]\s+(?=\S)/u;
const ROMAN = /^([IVXl1|]{1,6})[.:)]?\s+(?=\S)/u;
// Belongs to the whole book, not to the last part.
export const OUTSIDE = /^(foreword|preface|prologue|acknowledge?ments?|author'?s? note|dedication|about|abbreviations|list of|epilogue|afterword|appendi(x|ces)|annex|glossary|notes|endnotes|bibliography|references|further reading|credits|(subject |name )?index|vorwort|anhang|glossar|literatur|register|avant-propos|annexes?|glossaire|bibliographie|prólogo|apéndice|glosario|bibliografía|índice)\b/iu;

const roman = (n: number) => ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX"][n];
const near = (a: number, b: number) => Math.abs(a - b) <= 6;
export const capitals = (t: string) => t.length > 3 && t === t.toUpperCase() && t !== t.toLowerCase();

// The title without its number or label.
export const bare = (t: string) => {
  for (const lead of [PART_TITLE, CHAPTER, DECIMAL, ARABIC, LETTER, ROMAN]) if (lead.test(t)) return t.replace(lead, "");
  return t;
};

// Left edges in groups, leftmost first.
function indents(xs: number[]): number[] {
  const out: number[] = [];
  let last = -Infinity;
  for (const x of xs.toSorted((a, b) => a - b)) {
    if (x - last > 6) out.push(x);
    last = x;
  }
  return out;
}
const rankOf = (groups: number[], x: number) => Math.max(0, groups.findLastIndex((g) => g <= x + 1));
const median = (xs: number[]) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)];

type Kind = "part" | "chapter" | "sub" | "plain";

// Each entry's level, and its title with a misread numeral put right.
export function levels(entries: Entry[]): { title: string; level: number }[] {
  const titles = entries.map((e) => e.title);
  const kinds = titles.map((t): Kind => (PART_TITLE.test(t) ? "part" : CHAPTER.test(t) || ARABIC.test(t) ? "chapter" : DECIMAL.test(t) ? "sub" : "plain"));
  const count = (k: Kind) => kinds.filter((v) => v === k).length;

  // Roman numerals number the parts when they count up from I, whatever they were read as.
  if (!count("part")) {
    const at: number[] = [];
    const missed: number[] = [];
    let chapter = 0;
    titles.forEach((t, i) => {
      const read = ROMAN.exec(t)?.[1];
      const seen = read?.replace(/[l1|]/g, "I");
      const digits = ARABIC.exec(t)?.[1];
      // A "1" where chapter 1 is due is chapter 1; after a chapter 1 it could still be part I.
      const due = digits !== undefined && Number(digits) === chapter + 1 && !(digits === "1" && titles.slice(i + 1, i + 4).some((o) => /^1[.:)]?\s/.test(o)));
      if (seen && !due) {
        const next = at.length + missed.length + 1;
        if (seen === roman(next)) return void at.push(i);
        if (seen === roman(next + 1)) return void (missed.push(next), at.push(i));
      }
      if (digits !== undefined) chapter = Number(digits);
    });
    if (at.length > 1 && titles.length > at.length) {
      at.forEach((i) => {
        kinds[i] = "part";
        titles[i] = titles[i].replace(ROMAN, (m, n: string) => m.replace(n, n.replace(/[l1|]/g, "I")));
      });
    }
  }

  // Numbers that went missing: an entry set like a title, just where the count has a gap.
  const numbered = (i: number) => (kinds[i] === "chapter" ? Number(ARABIC.exec(titles[i])?.[1] ?? NaN) : NaN);
  const chapters = titles.map((_, i) => i).filter((i) => numbered(i) > 0);
  const chapterX = chapters.length ? median(chapters.map((i) => entries[i].x)) : 0;
  const plainX = (i: number) => kinds[i] === "plain" && !entries[i].loose && entries[i].x > chapterX + 6;
  // Sections start further in than chapter titles do, so the leftmost of the rest are titles.
  const inner = indents(titles.map((_, i) => i).filter(plainX).map((i) => entries[i].x));
  chapters.forEach((i, k) => {
    const next = chapters[k + 1];
    if (next === undefined || numbered(next) !== numbered(i) + 2 || inner.length < 2) return;
    const lost = titles.findIndex((_, j) => j > i && j < next && plainX(j) && near(entries[j].x, inner[0]));
    if (lost < 0) return;
    kinds[lost] = "chapter";
    titles[lost] = `${numbered(i) + 1}${/^\d+([.:)])/.exec(titles[i])?.[1] ?? ""} ${titles[lost]}`;
  });
  const partNumber = (i: number) => (kinds[i] === "part" ? Array.from({ length: 20 }, (_, n) => roman(n + 1)).indexOf(ROMAN.exec(titles[i])?.[1] ?? "") + 1 : 0);
  const parts = titles.map((_, i) => i).filter((i) => partNumber(i) > 0);
  parts.forEach((i, k) => {
    const next = parts[k + 1];
    if (next === undefined || partNumber(next) !== partNumber(i) + 2 || inner.length < 2) return;
    const lost = titles.findIndex((_, j) => j > i && j < next && plainX(j) && near(entries[j].x, inner[0]));
    if (lost < 0) return;
    kinds[lost] = "part";
    titles[lost] = `${roman(partNumber(i) + 1)} ${titles[lost]}`;
  });

  // Titles without a page number between entries that have one name what follows them.
  if (!count("part")) entries.forEach((e, i) => e.loose && kinds[i] === "plain" && i < entries.length - 1 && (kinds[i] = "part"));

  const firstPart = kinds.indexOf("part");
  const hasChapters = count("chapter") > 0;
  // Where nothing is numbered, indents alone tell.
  const base = indents(entries.filter((e, i) => kinds[i] === "plain" && !e.loose && (!hasChapters || e.x > chapterX + 6)).map((e) => e.x));
  return titles.map((title, i) => {
    const top = firstPart >= 0 && i > firstPart ? 1 : 0; // the level of a chapter here
    const { x } = entries[i];
    const outside = OUTSIDE.test(bare(title));
    let level = 0;
    if (kinds[i] === "part") level = 0;
    else if (kinds[i] === "chapter") level = top;
    else if (kinds[i] === "sub") level = top + DECIMAL.exec(title)![1].split(".").length - 1;
    else if (hasChapters && x > chapterX + 6) level = top + 1 + rankOf(base, x);
    else if (outside) level = 0;
    else level = hasChapters ? top : top + rankOf(base, x);
    return { title, level: Math.min(level, 5) };
  });
}
