import { Ellipsis } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { engine } from "../../engine/client";
import { deletePages, lastMove, movePages, rotatePages } from "../../organize/actions";
import { documentItems, PageMenu, pageItems } from "../../organize/PageMenu";
import { getOrg, setOrg, useOrg } from "../../organize/state";
import { get, useStore, viewer } from "../../store";
import { schedule } from "../../viewer/scheduler";
import { IconButton } from "../IconButton";
import { PanelHeader } from "./PanelHeader";

const THUMB_W = 112;
const SPRING = "cubic-bezier(0.32, 0.72, 0, 1)";

const Thumb = memo(function Thumb({
  index,
  w,
  h,
  label,
  active,
  selected,
  lifted,
}: {
  index: number;
  w: number;
  h: number;
  label: string;
  active: boolean;
  selected: boolean;
  lifted: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const rev = useStore((s) => (s.pageRev[index] ?? 0) + s.docRev * 100000);
  const paper = useStore((s) => s.paper);
  const height = Math.round((h / w) * THUMB_W);

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { rootMargin: "300px" });
    io.observe(wrap.current!);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!seen) return;
    return schedule(`thumb:${index}`, async () => {
      const bmp = await engine.render(index, (THUMB_W * devicePixelRatio) / w, null);
      const c = ref.current;
      if (!c) return bmp.close();
      c.width = bmp.width;
      c.height = bmp.height;
      c.getContext("2d")!.drawImage(bmp, 0, 0);
      bmp.close();
    });
  }, [seen, index, w, rev]);

  useEffect(() => {
    if (active) wrap.current?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <div
      ref={wrap}
      data-index={index}
      role="option"
      aria-selected={selected}
      aria-current={active ? "page" : undefined}
      aria-label={`Page ${label}`}
      className={`flex flex-col items-center gap-1.5 rounded-[12px] p-2 transition-[background-color,opacity] duration-150 ${selected ? "bg-accent/12" : ""} ${
        lifted ? "opacity-35" : ""
      }`}
    >
      <div
        data-thumb
        className={`relative overflow-hidden rounded-[3px] bg-white transition-shadow duration-150 ${
          active ? "shadow-[0_0_0_2px_var(--accent)]" : "shadow-paper hover:shadow-[0_0_0_2px_var(--line-strong)]"
        }`}
        style={{ width: THUMB_W, height }}
      >
        <canvas ref={ref} className={`block h-full w-full ${paper === "night" ? "paper-night" : ""}`} />
        <div className="paper-tint" data-paper={paper} />
      </div>
      <span className={`tabular text-[11px] ${active || selected ? "font-medium text-accent" : "text-ink-3"}`}>{label}</span>
    </div>
  );
});

let nextKey = 1;
const freshKeys = (n: number) => Array.from({ length: n }, () => nextKey++);

interface Drag {
  pages: number[];
  x: number;
  y: number;
  to: number | null; // insertion index, or null when outside the grid
  ghost: string; // data URL of the first dragged thumbnail
  ratio: number;
}

export function PagesPanel() {
  const info = useStore((s) => s.info)!;
  const page = useStore((s) => s.page);
  const selection = useOrg((s) => s.selection);
  const grid = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; pages: number[] | null } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const selected = new Set(selection);

  // Stable keys follow pages through moves, so thumbnails glide to their new places.
  const [keyed, setKeyed] = useState(() => ({ info, keys: freshKeys(info.pageCount), moved: false }));
  let keys = keyed.keys;
  if (keyed.info !== info) {
    const map = lastMove?.info === info ? lastMove.map : null;
    keys = map ? map.map((o) => (o < 0 ? nextKey++ : keyed.keys[o])) : [...keyed.keys.slice(0, info.pageCount), ...freshKeys(Math.max(0, info.pageCount - keyed.keys.length))];
    setKeyed({ info, keys, moved: !!map });
  }

  // FLIP: start each moved thumbnail where it was and let it spring home.
  const nodes = useRef(new Map<number, { x: number; y: number }>());
  useLayoutEffect(() => {
    const g = grid.current!;
    const view = { top: g.scrollTop - 400, bottom: g.scrollTop + g.clientHeight + 400 };
    const next = new Map<number, { x: number; y: number }>();
    g.querySelectorAll<HTMLElement>("[data-key]").forEach((el) => {
      const k = Number(el.dataset.key);
      const p = { x: el.offsetLeft, y: el.offsetTop };
      next.set(k, p);
      if (!keyed.moved) return;
      const old = nodes.current.get(k);
      const near = (y: number) => y > view.top && y < view.bottom;
      if (!old) {
        if (near(p.y)) el.animate([{ opacity: 0, transform: "scale(0.9)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: SPRING });
      } else if ((old.x !== p.x || old.y !== p.y) && (near(old.y) || near(p.y))) {
        el.animate([{ transform: `translate(${old.x - p.x}px, ${old.y - p.y}px)` }, { transform: "none" }], { duration: 380, easing: SPRING });
      }
    });
    nodes.current = next;
  }, [keyed]);

  const select = useCallback((i: number, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    const { selection: sel, anchor } = getOrg();
    if (e.shiftKey && anchor !== null) {
      const [a, b] = anchor < i ? [anchor, i] : [i, anchor];
      setOrg({ selection: Array.from({ length: b - a + 1 }, (_, k) => a + k) });
    } else if (e.metaKey || e.ctrlKey) {
      const next = sel.includes(i) ? sel.filter((x) => x !== i) : [...sel, i].sort((a, b) => a - b);
      setOrg({ selection: next, anchor: i });
    } else {
      setOrg({ selection: [i], anchor: i });
      viewer.scrollTo(i);
    }
  }, []);

  const indexAt = (t: EventTarget | null) => {
    const el = (t as HTMLElement | null)?.closest<HTMLElement>("[data-index]");
    return el ? Number(el.dataset.index) : null;
  };

  // Insertion index for a pointer position: before or after the thumbnail under it.
  const dropIndex = (x: number, y: number): number | null => {
    const g = grid.current!;
    const r = g.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
    let best: { i: number; d: number; after: boolean } | null = null;
    g.querySelectorAll<HTMLElement>("[data-index]").forEach((el) => {
      const b = el.getBoundingClientRect();
      const cx = b.left + b.width / 2;
      const cy = b.top + b.height / 2;
      const d = Math.abs(cy - y) * 4 + Math.abs(cx - x);
      if (!best || d < best.d) best = { i: Number(el.dataset.index), d, after: x > cx };
    });
    const b = best as { i: number; after: boolean } | null;
    return b ? b.i + (b.after ? 1 : 0) : null;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const i = indexAt(e.target);
    if (i === null || e.button !== 0) return;
    grid.current!.focus({ preventScroll: true });
    const start = { x: e.clientX, y: e.clientY };
    const el = e.currentTarget as HTMLElement;
    let dragging: Drag | null = null;
    let scroll = 0;
    const id = e.pointerId;

    const move = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;
        el.setPointerCapture(id);
        // Dragging an unselected page drags just that page.
        if (!getOrg().selection.includes(i)) setOrg({ selection: [i], anchor: i });
        const canvas = el.querySelector<HTMLCanvasElement>(`[data-index="${i}"] canvas`);
        let ghost = "";
        try {
          ghost = canvas?.toDataURL("image/png") ?? "";
        } catch {
          /* an empty canvas */
        }
        const p = info.pages[i];
        dragging = { pages: getOrg().selection, x: 0, y: 0, to: null, ghost, ratio: p.height / p.width };
      }
      dragging = { ...dragging, x: ev.clientX, y: ev.clientY, to: dropIndex(ev.clientX, ev.clientY) };
      setDrag(dragging);
      // Scroll the panel while holding near its top or bottom edge.
      const r = grid.current!.getBoundingClientRect();
      const edge = ev.clientY < r.top + 40 ? -1 : ev.clientY > r.bottom - 40 ? 1 : 0;
      cancelAnimationFrame(scroll);
      if (edge) {
        const tick = () => {
          grid.current!.scrollTop += edge * 8;
          scroll = requestAnimationFrame(tick);
        };
        scroll = requestAnimationFrame(tick);
      }
    };
    const up = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      cancelAnimationFrame(scroll);
      setDrag(null);
      if (!dragging) return select(i, ev);
      const to = dropIndex(ev.clientX, ev.clientY);
      if (to !== null && ev.type === "pointerup") void movePages(dragging.pages, to);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const i = indexAt(e.target);
    if (i === null) return;
    if (!getOrg().selection.includes(i)) setOrg({ selection: [i], anchor: i });
    setMenu({ x: e.clientX, y: e.clientY, pages: getOrg().selection });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const mod = e.metaKey || e.ctrlKey;
    const sel = getOrg().selection;
    const k = e.key.toLowerCase();
    const n = info.pageCount;
    const handled = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (mod && k === "a") {
      handled();
      setOrg({ selection: Array.from({ length: n }, (_, i) => i), anchor: 0 });
    } else if ((k === "delete" || k === "backspace") && sel.length) {
      handled();
      void deletePages(sel);
    } else if (mod && (k === "[" || k === "]") && sel.length) {
      handled();
      void rotatePages(k === "]" ? 90 : -90, sel);
    } else if (k === "escape" && sel.length) {
      handled();
      setOrg({ selection: [], anchor: null });
    } else if (["arrowleft", "arrowright", "arrowup", "arrowdown"].includes(k)) {
      // Arrows move through the two-column grid; Shift extends the selection.
      handled();
      const from = sel.length ? (getOrg().anchor === sel[0] ? sel[sel.length - 1] : sel[0]) : get().page;
      const step = { arrowleft: -1, arrowright: 1, arrowup: -2, arrowdown: 2 }[k as "arrowleft"]!;
      const to = Math.max(0, Math.min(n - 1, from + step));
      if (e.shiftKey && getOrg().anchor !== null) select(to, { shiftKey: true, metaKey: false, ctrlKey: false });
      else select(to, { shiftKey: false, metaKey: false, ctrlKey: false });
    }
  };

  // The insertion marker sits in the gap before thumbnail `to` (or after the last).
  const marker = (() => {
    if (!drag || drag.to === null || !grid.current) return null;
    const cells = grid.current.querySelectorAll<HTMLElement>("[data-index]");
    const before = cells[drag.to] as HTMLElement | undefined;
    const ref = before ?? (cells[cells.length - 1] as HTMLElement | undefined);
    if (!ref) return null;
    const thumb = ref.querySelector<HTMLElement>("[data-thumb]")!;
    const x = before ? ref.offsetLeft : ref.offsetLeft + ref.offsetWidth;
    return { x: x - 1.5, y: ref.offsetTop + thumb.offsetTop, h: thumb.offsetHeight };
  })();

  const closeMenu = useCallback(() => setMenu(null), []);
  const count = selection.length;

  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="Pages">
        <span className="tabular pr-0.5 text-[11.5px] text-ink-3">{count > 1 ? `${count} of ${info.pageCount} selected` : info.pageCount}</span>
        <IconButton
          icon={Ellipsis}
          label="Page actions"
          size="sm"
          className="rounded-full"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({ x: r.left, y: r.bottom + 6, pages: null });
          }}
        />
      </PanelHeader>
      <div
        ref={grid}
        role="listbox"
        aria-label="Pages"
        aria-multiselectable
        tabIndex={0}
        onPointerDown={onPointerDown}
        onContextMenu={onContextMenu}
        onKeyDown={onKeyDown}
        className="scroll-quiet relative grid flex-1 grid-cols-2 content-start gap-x-1 overflow-y-auto px-2 pb-4 outline-none"
        style={{ touchAction: drag ? "none" : undefined }}
      >
        {info.pages.map((p, i) => (
          <div key={keys[i]} data-key={keys[i]}>
            <Thumb index={i} w={p.width} h={p.height} label={p.label} active={i === page} selected={selected.has(i)} lifted={!!drag && selected.has(i)} />
          </div>
        ))}
        {marker && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-0 left-0 w-[3px] rounded-full bg-accent transition-transform duration-200 ease-spring"
            style={{ height: marker.h, transform: `translate(${marker.x}px, ${marker.y}px)` }}
          />
        )}
      </div>
      {drag && (
        // The lifted pages follow the pointer, stacked when there are several.
        <div className="pointer-events-none fixed z-50" style={{ left: drag.x - 36, top: drag.y - 24 }}>
          {drag.pages.length > 1 && <div className="absolute top-1 left-1 rounded-[3px] bg-white shadow-float" style={{ width: 72, height: 72 * drag.ratio }} />}
          <div className="relative rounded-[3px] bg-white shadow-float" style={{ width: 72, height: 72 * drag.ratio, rotate: "-2deg" }}>
            {drag.ghost && <img src={drag.ghost} alt="" className="block h-full w-full rounded-[3px]" />}
          </div>
          {drag.pages.length > 1 && <span className="glass tabular absolute -bottom-3 left-1/2 -translate-x-1/2 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-ink">{drag.pages.length} pages</span>}
        </div>
      )}
      {menu && <PageMenu at={menu} items={menu.pages ? pageItems(menu.pages) : [...pageItems(getOrg().selection.length ? getOrg().selection : [page]), ...documentItems]} onClose={closeMenu} />}
    </div>
  );
}
