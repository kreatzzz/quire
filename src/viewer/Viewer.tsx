import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DocInfo } from "../engine/types";
import { get, set, useStore, viewer, type Layout as Mode } from "../store";
import { MOVE, reduced, scrolling } from "../ui/motion";
import { useInset } from "../ui/Sidebar";
import { PX_PER_PT } from "./geometry";
import { PageView } from "./PageView";

const GAP = 16;
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 16;

export const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

interface Pad {
  top: number;
  bottom: number;
  x: number;
}
const PAD: Pad = { top: 64, bottom: 112, x: 32 };
const PAD_PRESENT: Pad = { top: 0, bottom: 0, x: 0 };

// Rows of page indices. Book view puts the cover on its own, like a printed book.
export function buildRows(count: number, mode: Mode): number[][] {
  const rows: number[][] = [];
  let i = 0;
  if (mode === "book" && count > 0) rows.push([i++]);
  while (i < count) {
    if (mode === "single") rows.push([i++]);
    else {
      rows.push(i + 1 < count ? [i, i + 1] : [i]);
      i += 2;
    }
  }
  return rows;
}

interface Geometry {
  rowOf: number[];
  shown: number[]; // row indices laid out: all of them, or one when paging
  rowTops: number[]; // per shown row
  tops: number[]; // per page, NaN when its row isn't shown
  spanW: number; // widest row, px
  slotW: number; // widest page, px: one side of a spread
  height: number;
}

function layoutPages(info: DocInfo, scale: number, rows: number[][], only: number | null, pad: Pad, spread: boolean): Geometry {
  const rowOf: number[] = [];
  rows.forEach((r, k) => r.forEach((p) => (rowOf[p] = k)));
  const tops = new Array<number>(info.pageCount).fill(NaN);
  const px = (pt: number) => Math.round(pt * scale);
  const slotW = Math.max(...info.pages.map((p) => px(p.width)));
  const shown = only === null ? rows.map((_, k) => k) : [only];
  const rowTops: number[] = [];
  let y = pad.top;
  let spanW = 0;
  for (const k of shown) {
    const row = rows[k];
    const h = Math.max(...row.map((p) => px(info.pages[p].height)));
    rowTops.push(y);
    for (const p of row) tops[p] = y + Math.round((h - px(info.pages[p].height)) / 2);
    spanW = Math.max(spanW, spread ? slotW * 2 + GAP : px(info.pages[row[0]].width));
    y += h + GAP;
  }
  return { rowOf, shown, rowTops, tops, spanW, slotW, height: y - GAP + pad.bottom };
}

// Last shown row whose top is above `y`, as an index into `shown`.
function rowAt(rowTops: number[], y: number) {
  let lo = 0;
  let hi = rowTops.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (rowTops[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function Viewer({ info }: { info: DocInfo }) {
  const ref = useRef<HTMLDivElement>(null);
  const zoom = useStore((s) => s.zoom);
  const fit = useStore((s) => s.fit);
  const tool = useStore((s) => s.tool);
  const presenting = useStore((s) => s.presenting);
  const mode = useStore((s) => s.layout);
  const continuous = useStore((s) => s.continuous) && !presenting;
  const page = useStore((s) => s.page);
  const jump = useStore((s) => s.jump);
  const inset = useInset();
  const [box, setBox] = useState({ w: 0, h: 0 });
  // The scroller spans the window, so pages pass under the panel; they lay out beside it.
  const size = { w: box.w && Math.max(1, box.w - inset), h: box.h };
  const [view, setView] = useState({ top: 0, bottom: 0, left: 0, right: 0 });
  // Zooming keeps the point under the cursor fixed; this holds it until layout.
  const anchor = useRef<{ page: number; fx: number; fy: number; cx: number; cy: number } | null>(null);
  // Where to land after paging to another row when not scrolling continuously.
  const landing = useRef<"top" | "bottom" | number>("top");
  // A tab being shown again brings its back/forward history and exact scroll.
  const restore = useRef(get().restore);
  const history = useRef<{ back: number[]; fwd: number[] }>({ back: restore.current?.back ?? [], fwd: restore.current?.fwd ?? [] });

  const pad = presenting ? PAD_PRESENT : PAD;
  const spread = mode !== "single";
  const scale = zoom * PX_PER_PT;
  const rows = useMemo(() => buildRows(info.pageCount, mode), [info.pageCount, mode]);
  const rowOfPage = useMemo(() => {
    const r: number[] = [];
    rows.forEach((row, k) => row.forEach((p) => (r[p] = k)));
    return r;
  }, [rows]);
  const only = continuous ? null : (rowOfPage[page] ?? 0);
  const geo = useMemo(() => layoutPages(info, scale, rows, only, pad, spread), [info, scale, rows, only, pad, spread]);
  const contentW = Math.max(size.w, geo.spanW + pad.x * 2);

  // Horizontal position of each page: single pages centre, spreads share a gutter.
  const leftOf = useCallback(
    (p: number) => {
      const w = Math.round(info.pages[p].width * scale);
      if (!spread) return Math.max(pad.x, Math.round((contentW - w) / 2));
      const center = Math.round(Math.max(contentW / 2, pad.x + geo.slotW + GAP / 2));
      const row = rows[geo.rowOf[p]];
      const rightSlot = row.length === 2 ? row[1] === p : mode === "book" && p === 0;
      return rightSlot ? center + GAP / 2 : center - GAP / 2 - w;
    },
    [info, scale, spread, contentW, pad, geo, rows, mode],
  );

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setView({ top: el.scrollTop, bottom: el.scrollTop + el.clientHeight, left: el.scrollLeft - inset, right: el.scrollLeft - inset + el.clientWidth });
    if (only !== null) return; // paging: the page is whichever row is shown
    const p = rows[geo.shown[rowAt(geo.rowTops, el.scrollTop + el.clientHeight * 0.4)]][0];
    if (p !== get().page) set({ page: p });
  }, [geo, rows, only, inset]);

  useLayoutEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Switching layout, or reopening a recent file, keeps a page in view. Fit modes
  // re-zoom a render later, so the page is held across layouts for a moment.
  // Declared before the measuring effect so it scrolls before the page is re-read.
  const keep = useRef<number | null>(null);
  const hold = useCallback((p: number) => {
    keep.current = p;
    setTimeout(() => keep.current === p && (keep.current = null), 400);
  }, []);
  const viewKey = `${mode}:${continuous}`;
  const lastViewKey = useRef(viewKey);
  useLayoutEffect(() => {
    if (lastViewKey.current !== viewKey) {
      lastViewKey.current = viewKey;
      hold(get().page);
    }
    if (keep.current !== null && only === null) ref.current!.scrollTop = geo.tops[keep.current] - pad.top + 12;
  }, [viewKey, only, geo, pad, hold]);

  // Restore the zoom anchor after the new layout is in the DOM.
  useLayoutEffect(() => {
    const el = ref.current!;
    const a = anchor.current;
    if (a && !Number.isNaN(geo.tops[a.page])) {
      anchor.current = null;
      const p = info.pages[a.page];
      el.scrollTop = geo.tops[a.page] + a.fy * p.height * scale - a.cy;
      el.scrollLeft = inset + leftOf(a.page) + a.fx * p.width * scale - a.cx;
    }
    measure();
  }, [geo, scale, info, measure, leftOf, inset]);

  // Paging: land at the top (or the bottom, going backwards) of the new row.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || only === null) return;
    const to = landing.current;
    el.scrollTop = to === "top" ? 0 : to === "bottom" ? el.scrollHeight : to;
    landing.current = "top";
  }, [only]);

  const go = useCallback(
    (target: number, y?: number, record = true) => {
      const el = ref.current;
      if (!el || target < 0 || target >= info.pageCount) return;
      const cur = get().page;
      if (record && Math.abs(target - cur) > 1) {
        history.current.back.push(cur);
        history.current.fwd = [];
      }
      const s = get().zoom * PX_PER_PT;
      if (!continuous) {
        const top = y ? Math.max(0, pad.top + y * s - el.clientHeight * 0.3) : 0;
        if (rowOfPage[target] !== rowOfPage[cur]) {
          landing.current = y ? top : "top";
          set({ page: target });
        } else el.scrollTo({ top, behavior: scrolling() });
        return;
      }
      const g = layoutPages(info, s, rows, null, pad, spread);
      const top = g.tops[target] + (y ? y * s : 0) - (y ? el.clientHeight * 0.3 : pad.top - 12);
      el.scrollTo({ top, behavior: Math.abs(el.scrollTop - top) < el.clientHeight * 3 ? scrolling() : "auto" });
    },
    [info, rows, rowOfPage, continuous, pad, spread],
  );

  // Step a whole row (a spread) at a time: keys, wheel paging, presentation clicks.
  const flip = useCallback(
    (dir: 1 | -1) => {
      const k = (rowOfPage[get().page] ?? 0) + dir;
      if (k < 0 || k >= rows.length) return;
      if (continuous) return go(rows[k][0], undefined, false);
      landing.current = dir > 0 ? "top" : "bottom";
      set({ page: rows[k][0] });
    },
    [rows, rowOfPage, continuous, go],
  );

  // Panels, keys and search call these to move the view.
  useEffect(() => {
    viewer.scrollTo = (p, y) => go(p, y);
    viewer.flip = flip;
    viewer.back = () => {
      const h = history.current;
      const p = h.back.pop();
      if (p === undefined) return;
      h.fwd.push(get().page);
      go(p, undefined, false);
    };
    viewer.forward = () => {
      const h = history.current;
      const p = h.fwd.pop();
      if (p === undefined) return;
      h.back.push(get().page);
      go(p, undefined, false);
    };
    viewer.scrollBy = (dy) => {
      const el = ref.current;
      if (!el) return;
      if (presenting) return flip(dy > 0 ? 1 : -1);
      const atEnd = dy > 0 ? el.scrollTop + el.clientHeight >= el.scrollHeight - 2 : el.scrollTop <= 0;
      if (!continuous && atEnd) return flip(dy > 0 ? 1 : -1);
      el.scrollBy({ top: dy, behavior: Math.abs(dy) > 100 ? scrolling() : "auto" });
    };
  }, [go, flip, continuous, presenting]);

  // Remember where in the page the viewport sits before a zoom change.
  const anchorAt = useCallback(
    (cx: number, cy: number) => {
      const el = ref.current!;
      const y = el.scrollTop + cy;
      const page = rows[geo.shown[rowAt(geo.rowTops, y)]][0];
      const p = info.pages[page];
      anchor.current = {
        page,
        fx: (el.scrollLeft + cx - inset - leftOf(page)) / (p.width * scale),
        fy: (y - geo.tops[page]) / (p.height * scale),
        cx,
        cy,
      };
    },
    [geo, rows, info, scale, leftOf, inset],
  );

  // Ctrl/Cmd + wheel (and trackpad pinch) zooms around the cursor. Without
  // continuous scrolling, wheeling past an edge turns the page.
  const wheelLock = useRef(0);
  useEffect(() => {
    const el = ref.current!;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const r = el.getBoundingClientRect();
        anchorAt(e.clientX - r.left, e.clientY - r.top);
        const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025));
        set((s) => ({ zoom: clampZoom(s.zoom * factor), fit: null }));
        return;
      }
      if (continuous || Math.abs(e.deltaY) < 4) return;
      const down = e.deltaY > 0;
      const atEdge = down ? el.scrollTop + el.clientHeight >= el.scrollHeight - 2 : el.scrollTop <= 0;
      if (!atEdge) return;
      e.preventDefault();
      if (performance.now() < wheelLock.current) return;
      wheelLock.current = performance.now() + 450;
      flip(down ? 1 : -1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [anchorAt, continuous, flip]);

  // Keyboard zoom anchors on the viewport center.
  useEffect(() => {
    viewer.anchorCenter = () => {
      const el = ref.current;
      if (el) anchorAt((inset + el.clientWidth) / 2, el.clientHeight / 2);
    };
  }, [anchorAt, inset]);

  // Contents asks this to mark the entry being read. Same reading line as `measure`.
  useEffect(() => {
    viewer.place = () => {
      const el = ref.current;
      const page = get().page;
      return el ? { page, y: (el.scrollTop + el.clientHeight * 0.4 - (geo.tops[page] ?? 0)) / scale } : null;
    };
  }, [geo, scale]);

  // Leaving a tab saves where the viewer is; showing it again puts it back.
  useEffect(() => {
    viewer.snap = () => {
      const el = ref.current;
      return el ? { top: el.scrollTop, left: el.scrollLeft, ...history.current } : null;
    };
    return () => {
      viewer.place = () => null;
      viewer.snap = () => null;
    };
  }, []);
  useLayoutEffect(() => {
    const r = restore.current;
    if (!r || !size.w) return;
    restore.current = null;
    set({ restore: null });
    ref.current!.scrollTop = r.top;
    ref.current!.scrollLeft = r.left;
  }, [size.w]);

  // Restoring a recent file: jump once the viewer can measure.
  useLayoutEffect(() => {
    if (jump === null || !size.w) return;
    set({ jump: null });
    hold(jump);
    if (only === null) ref.current!.scrollTop = geo.tops[jump] - pad.top + 12;
  }, [jump, size.w, hold, only, geo, pad]);

  // Fit modes recompute zoom whenever the viewport, layout or document changes.
  // Before paint, and after the effects above have settled scroll and held pages.
  const effFit = presenting ? "page" : fit;
  useLayoutEffect(() => {
    if (!effFit || !size.w) return;
    const widest = Math.max(...info.pages.map((p) => p.width));
    const span = spread ? widest * 2 + GAP / PX_PER_PT : widest;
    const row = rows[rowOfPage[get().page] ?? 0];
    const rowH = Math.max(...row.map((p) => info.pages[p].height));
    const byWidth = (size.w - pad.x * 2) / (span * PX_PER_PT);
    const byPage = Math.min(byWidth, (size.h - pad.top - (presenting ? 0 : 72)) / (rowH * PX_PER_PT));
    const next = clampZoom(effFit === "width" ? Math.min(byWidth, 4) : byPage);
    if (next === get().zoom) return;
    // A panel or window resize shouldn't move the reader; layout switches hold their own page.
    // At the very top, staying put keeps the top of the first page in view.
    if (keep.current === null && ref.current!.scrollTop > 0) anchorAt(inset + size.w / 2, size.h / 2);
    set({ zoom: next });
  }, [effFit, size.w, size.h, info, spread, rows, rowOfPage, pad, presenting, inset, anchorAt]);

  // Opening a side panel re-centres and re-zooms the pages in one step. Then they
  // glide there from where they were: one transform, no layout or drawing per frame.
  const content = useRef<HTMLDivElement>(null);
  const place = (p: number) => ({
    x: leftOf(p) + (info.pages[p].width * scale) / 2,
    y: geo.tops[p],
    ox: inset - ref.current!.scrollLeft,
    oy: -ref.current!.scrollTop,
    scale,
  });
  const now = useRef(place);
  const was = useRef({ inset, presenting, page, at: null as ReturnType<typeof place> | null });
  useLayoutEffect(() => {
    now.current = place;
    const old = was.current;
    was.current = { inset, presenting, page, at: place(page) };
    if (old.inset === inset || old.presenting || presenting || !old.at || reduced()) return;
    const el = content.current!;
    // Where the page is on screen, counting a glide that is still running.
    const m = new DOMMatrix(getComputedStyle(el).transform);
    const { x, y, ox, oy, scale: s0 } = old.at;
    // A microtask waits for the fit zoom, which renders again before the paint.
    queueMicrotask(() => {
      const to = now.current(old.page);
      const k = (m.a * s0) / to.scale;
      const tx = ox + m.a * x + m.e - to.ox - k * to.x;
      const ty = oy + m.a * y + m.f - to.oy - k * to.y;
      if (Number.isNaN(ty)) return;
      el.getAnimations().forEach((a) => a.cancel());
      el.animate({ transform: [`translate(${tx}px, ${ty}px) scale(${k})`, "none"] }, MOVE);
    });
  });

  // Hand tool: drag the canvas. Middle-drag works with any tool.
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button === 0 && tool !== "hand") {
      // Pages stop their own clicks, so this is a click on the bare canvas.
      if (get().textSel || get().selected) set({ textSel: null, selected: null });
      return;
    }
    if (!(tool === "hand" || e.button === 1)) return;
    e.preventDefault();
    const el = ref.current!;
    const start = { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop };
    el.setPointerCapture(e.pointerId);
    el.dataset.dragging = "true";
    const move = (ev: PointerEvent) => {
      el.scrollLeft = start.l - (ev.clientX - start.x);
      el.scrollTop = start.t - (ev.clientY - start.y);
    };
    const up = () => {
      delete el.dataset.dragging;
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  const visible: number[] = [];
  // Wait for the first measurement (and fit zoom) before rendering pages.
  if (size.w) {
    const a = rowAt(geo.rowTops, view.top - size.h * 0.5);
    const b = rowAt(geo.rowTops, view.bottom + size.h * 0.5);
    for (let k = a; k <= b; k++) visible.push(...rows[geo.shown[k]]);
  }

  return (
    <div
      ref={ref}
      onScroll={measure}
      onPointerDown={onPointerDown}
      className={`scroll-quiet absolute inset-0 overflow-auto ${presenting ? "bg-black" : ""} ${tool === "hand" ? "cursor-grab data-[dragging]:cursor-grabbing" : ""}`}
      style={{ overflowAnchor: "none" }}
    >
      <div ref={content} className="relative origin-top-left" style={{ marginLeft: inset, width: contentW, height: presenting ? size.h : geo.height }}>
        {visible.map((i) => {
          const p = info.pages[i];
          const w = Math.round(p.width * scale);
          const h = Math.round(p.height * scale);
          const left = leftOf(i);
          // In presentation the slide is centred vertically on black.
          const top = presenting ? Math.max(0, Math.round((size.h - h) / 2)) : geo.tops[i];
          // The slice of this page inside the viewport, in page px.
          const region = {
            x0: Math.max(0, view.left - left),
            y0: Math.max(0, view.top - top),
            x1: Math.min(w, view.right - left),
            y1: Math.min(h, view.bottom - top),
          };
          return <PageView key={i} index={i} left={left} top={top} width={w} height={h} scale={scale} region={region} />;
        })}
      </div>
      {presenting && (
        // Clicks advance slides; right-click goes back. Sits above the pages.
        <div
          className="fixed inset-0 z-10"
          onPointerDown={(e) => {
            e.stopPropagation();
            flip(e.button === 2 ? -1 : 1);
          }}
          onContextMenu={(e) => e.preventDefault()}
        />
      )}
    </div>
  );
}
