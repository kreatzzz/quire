// Wipes dotted leaders ("Sources ........ 12") from a grey page picture, in place, and returns
// how many there were. Tesseract reads them as long nonsense words that swallow the title and
// the page number.

const RUN = 8; // shorter rows do little harm, and broken letters can look like them
const GRAIN = 8000; // a full contents page has about 4,000 dots; more is paper grain

export function eraseLeaders(px: Uint8Array | Uint8ClampedArray, w: number, h: number, scale: number): number {
  const max = Math.max(4, 2.4 * scale); // a dot is at most about 2.4 pt across
  const reach = 14 * scale; // and the next one at most 14 pt away
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const dots: { x: number; y: number; box: [number, number, number, number] }[] = [];
  for (let start = 0; start < px.length; start++) {
    if (seen[start] || px[start] > 140) continue;
    // Flood one connected blob and measure it.
    let [x0, y0, x1, y1, n] = [w, h, 0, 0, 0];
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w;
      const y = (p - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      n++;
      for (const q of [x > 0 ? p - 1 : p, x < w - 1 ? p + 1 : p, p - w, p + w]) {
        if (q >= 0 && q < px.length && !seen[q] && px[q] <= 140) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    if (n > 2 && x1 - x0 < max && y1 - y0 < max) dots.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, box: [x0, y0, x1, y1] });
  }

  if (dots.length > GRAIN) return 0;

  // Only paper between two dots: full stops and the dots of i's have letters between them.
  const clear = (a: (typeof dots)[number], b: (typeof dots)[number]) => {
    const y = Math.round((a.y + b.y) / 2);
    for (const row of [y - 2, y, y + 2]) for (let x = a.box[2] + 2; x < b.box[0] - 1; x++) if (px[row * w + x] <= 140) return false;
    return true;
  };

  // Follow each dot to the nearest one on its right at the same height; even steps make a leader.
  dots.sort((a, b) => a.x - b.x);
  const used = new Set<number>();
  let leaders = 0;
  for (let i = 0; i < dots.length; i++) {
    if (used.has(i)) continue;
    const run = [i];
    let step = 0;
    for (let j = i + 1; j < dots.length; j++) {
      const last = dots[run.at(-1)!];
      const dx = dots[j].x - last.x;
      if (dx > (step ? step * 1.35 : reach)) break;
      if (used.has(j) || dx < 2 || Math.abs(dots[j].y - last.y) > max * 0.4 || (step && dx < step * 0.7)) continue;
      if (!clear(last, dots[j])) break;
      step = step ? (step + dx) / 2 : dx;
      run.push(j);
    }
    if (run.length < RUN) continue;
    leaders++;
    for (const k of run) {
      used.add(k);
      const [x0, y0, x1, y1] = dots[k].box;
      // Paint with the paper just around the dot, blurred edge included.
      const paper = px[Math.max(0, y0 - 4) * w + Math.round(dots[k].x)];
      for (let y = Math.max(0, y0 - 2); y <= Math.min(h - 1, y1 + 2); y++) px.fill(paper, y * w + Math.max(0, x0 - 2), y * w + Math.min(w, x1 + 3));
    }
  }
  return leaders;
}
