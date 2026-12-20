// Two User Timing marks for `bun run bench`: open started, first page bitmap drawn.
let painted = true;

export function markOpen() {
  performance.clearMarks("quire:open");
  performance.clearMarks("quire:first-page");
  performance.mark("quire:open");
  painted = false;
}

export function markPaint() {
  if (painted) return;
  painted = true;
  performance.mark("quire:first-page");
}
