// Word-level comparison of two documents. The picked file is the older
// version; changes are reported against the open (newer) document.
import type { Word } from "../engine/markup";
import type { Rect } from "../engine/types";

export interface Change {
  page: number; // page of the open document this change sits on
  added: string; // words only in the open document
  removed: string; // words only in the other one
  boxes: Rect[]; // added words on `page`; for a pure deletion, a caret where the words were
}

export interface Comparison {
  changes: Change[];
  pagesA: number; // open document
  pagesB: number; // the other file
  identical: boolean;
}

type Op = { k: "=" | "+" | "-"; a?: number; b?: number };

// Myers' O(ND) diff on two token arrays. Returns null past `maxD` edits.
export function myers(a: string[], b: string[], maxD = 1500): Op[] | null {
  // Trim common ends first: most revisions touch little.
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const A = a.slice(pre, a.length - suf);
  const B = b.slice(pre, b.length - suf);
  const N = A.length;
  const M = B.length;
  const max = Math.min(N + M, maxD);
  const off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = N + M === 0;
  for (let d = 0; d <= max && !found; d++) {
    trace.push(v.slice(off - d, off + d + 1)); // frontier before step d, k in [-d, d]
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < N && y < M && A[x] === B[y]) x++, y++;
      v[off + k] = x;
      if (x >= N && y >= M) {
        found = true;
        break;
      }
    }
  }
  if (!found) return null;
  // Walk back through the saved frontiers.
  const ops: Op[] = [];
  let x = N;
  let y = M;
  for (let d = trace.length - 1; d > 0 && (x > 0 || y > 0); d--) {
    const vd = trace[d];
    const k = x - y;
    const at = (kk: number) => vd[kk + d];
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const px = at(prevK);
    const py = px - prevK;
    while (x > px && y > py) ops.push({ k: "=", a: pre + --x, b: pre + --y });
    if (x === px) ops.push({ k: "-", b: pre + --y });
    else ops.push({ k: "+", a: pre + --x });
  }
  while (x > 0 && y > 0) ops.push({ k: "=", a: pre + --x, b: pre + --y });
  ops.reverse();
  const head: Op[] = Array.from({ length: pre }, (_, i) => ({ k: "=", a: i, b: i }));
  const tail: Op[] = Array.from({ length: suf }, (_, i) => ({ k: "=", a: a.length - suf + i, b: b.length - suf + i }));
  return [...head, ...ops, ...tail];
}

const norm = (t: string) => t.normalize("NFKC").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');

// `a` is the open document's pages, `b` the other file's.
export function compare(a: Word[][], b: Word[][]): Comparison {
  const flat = (pages: Word[][]) => pages.flatMap((ws, page) => ws.map((w) => ({ ...w, page, n: norm(w.t) })));
  const A = flat(a);
  const B = flat(b);
  let ops = myers(A.map((w) => w.n), B.map((w) => w.n));
  // Too different for one pass: compare page by page instead.
  if (!ops) {
    ops = [];
    let ao = 0;
    let bo = 0;
    for (let p = 0; p < Math.max(a.length, b.length); p++) {
      const pa = a[p] ?? [];
      const pb = b[p] ?? [];
      const sub = myers(pa.map((w) => norm(w.t)), pb.map((w) => norm(w.t)), Infinity)!;
      for (const o of sub) ops.push({ k: o.k, a: o.a === undefined ? undefined : o.a + ao, b: o.b === undefined ? undefined : o.b + bo });
      ao += pa.length;
      bo += pb.length;
    }
  }

  const changes: Change[] = [];
  let lastA = -1; // index in A of the last word both share, to place deletions
  let cur: { added: number[]; removed: number[]; anchor: number } | null = null;
  const flush = () => {
    if (!cur) return;
    const { added, removed, anchor } = cur;
    cur = null;
    // Added words can span pages: one change per page they touch.
    if (added.length) {
      const byPage = new Map<number, number[]>();
      for (const i of added) byPage.set(A[i].page, [...(byPage.get(A[i].page) ?? []), i]);
      let first = true;
      for (const [page, ids] of byPage) {
        changes.push({ page, added: ids.map((i) => A[i].t).join(" "), removed: first ? removed.map((i) => B[i].t).join(" ") : "", boxes: lineBoxes(ids.map((i) => A[i].box)) });
        first = false;
      }
    } else {
      const w = A[anchor] ?? A[anchor + 1] ?? A[A.length - 1];
      const page = w?.page ?? 0;
      // A thin caret just after the word before the deletion.
      const box: Rect = w ? (A[anchor] ? [w.box[2], w.box[1], w.box[2] + 1.5, w.box[3]] : [w.box[0] - 1.5, w.box[1], w.box[0], w.box[3]]) : [0, 0, 0, 0];
      changes.push({ page, added: "", removed: removed.map((i) => B[i].t).join(" "), boxes: w ? [box] : [] });
    }
  };
  for (const o of ops) {
    if (o.k === "=") {
      flush();
      lastA = o.a!;
      continue;
    }
    cur ??= { added: [], removed: [], anchor: lastA };
    if (o.k === "+") cur.added.push(o.a!);
    else cur.removed.push(o.b!);
  }
  flush();
  changes.sort((x, y) => x.page - y.page || (x.boxes[0]?.[1] ?? 0) - (y.boxes[0]?.[1] ?? 0));
  return { changes, pagesA: a.length, pagesB: b.length, identical: changes.length === 0 };
}

// Merge word boxes that sit on one line into a single box per line run.
function lineBoxes(boxes: Rect[]): Rect[] {
  const out: Rect[] = [];
  for (const b of boxes) {
    const l = out[out.length - 1];
    const sameLine = l && Math.abs((l[1] + l[3]) / 2 - (b[1] + b[3]) / 2) < (l[3] - l[1]) / 2 && b[0] >= l[0] - 1;
    if (sameLine) out[out.length - 1] = [Math.min(l[0], b[0]), Math.min(l[1], b[1]), Math.max(l[2], b[2]), Math.max(l[3], b[3])];
    else out.push([...b] as Rect);
  }
  return out;
}
