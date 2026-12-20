// Crop mode: a rectangle drawn on the page itself, kept in page points so zoom
// can change underneath it. Applies to this page or all pages, as one undo step.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Rect } from "../engine/types";
import { useStore } from "../store";
import { Segmented } from "../ui/IconButton";
import { cropPages } from "./actions";
import { primaryButton, quietButton, sheetButton } from "./Sheet";
import { setOrg } from "./state";

const MIN = 24; // pt
type Edge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const HANDLES: { edge: Edge; style: React.CSSProperties; cursor: string }[] = [
  { edge: "nw", style: { left: -5, top: -5 }, cursor: "nwse-resize" },
  { edge: "n", style: { left: "50%", top: -5, marginLeft: -5 }, cursor: "ns-resize" },
  { edge: "ne", style: { right: -5, top: -5 }, cursor: "nesw-resize" },
  { edge: "e", style: { right: -5, top: "50%", marginTop: -5 }, cursor: "ew-resize" },
  { edge: "se", style: { right: -5, bottom: -5 }, cursor: "nwse-resize" },
  { edge: "s", style: { left: "50%", bottom: -5, marginLeft: -5 }, cursor: "ns-resize" },
  { edge: "sw", style: { left: -5, bottom: -5 }, cursor: "nesw-resize" },
  { edge: "w", style: { left: -5, top: "50%", marginTop: -5 }, cursor: "ew-resize" },
];

const done = () => setOrg({ crop: null });

export default function CropOverlay({ page }: { page: number }) {
  const size = useStore((s) => s.info?.pages[page]);
  const count = useStore((s) => s.info?.pageCount ?? 0);
  useStore((s) => s.zoom); // re-measure the page when zoom changes
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [scope, setScope] = useState<"page" | "all">("page");
  const w = size?.width ?? 1;
  const h = size?.height ?? 1;
  const [rect, setRect] = useState<Rect>(() => [w * 0.08, h * 0.08, w * 0.92, h * 0.92]);
  const rectRef = useRef(rect);
  rectRef.current = rect;

  // Pages mount as they scroll into view; find (and re-find) this one.
  useEffect(() => {
    const find = () => setHost(document.querySelector<HTMLElement>(`[data-page="${page}"]`));
    find();
    const t = setInterval(find, 300);
    return () => clearInterval(t);
  }, [page]);

  const apply = (r: Rect | null) => {
    done();
    void cropPages(scope === "all" ? Array.from({ length: count }, (_, i) => i) : [page], r);
  };

  // Enter crops, Escape leaves; ahead of the app's own keys.
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      if (e.key === "Escape") done();
      else if (e.key === "Enter") applyRef.current(rectRef.current);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, []);

  if (!size) return null;
  const scale = host ? host.clientWidth / w : 1;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

  // Drag a handle, the box itself, or the page outside the box to draw a new one.
  const drag = (e: React.PointerEvent, mode: Edge | "move" | "new") => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const box = host!.getBoundingClientRect();
    const pt = (ev: PointerEvent | React.PointerEvent): [number, number] => [clamp((ev.clientX - box.left) / scale, 0, w), clamp((ev.clientY - box.top) / scale, 0, h)];
    const start = pt(e);
    const r0 = rectRef.current;
    const move = (ev: PointerEvent) => {
      const [x, y] = pt(ev);
      let [x0, y0, x1, y1] = r0;
      if (mode === "new") [x0, y0, x1, y1] = [Math.min(start[0], x), Math.min(start[1], y), Math.max(start[0], x), Math.max(start[1], y)];
      else if (mode === "move") {
        const dx = clamp(x - start[0], -r0[0], w - r0[2]);
        const dy = clamp(y - start[1], -r0[1], h - r0[3]);
        [x0, y0, x1, y1] = [r0[0] + dx, r0[1] + dy, r0[2] + dx, r0[3] + dy];
      } else {
        if (mode.includes("w")) x0 = Math.min(x, x1 - MIN);
        if (mode.includes("e")) x1 = Math.max(x, x0 + MIN);
        if (mode.includes("n")) y0 = Math.min(y, y1 - MIN);
        if (mode.includes("s")) y1 = Math.max(y, y0 + MIN);
      }
      setRect([x0, y0, x1, y1]);
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      // A click without a drag leaves a sliver; keep the old box instead.
      const r = rectRef.current;
      if (r[2] - r[0] < MIN || r[3] - r[1] < MIN) setRect(r0);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  const [x0, y0, x1, y1] = rect;
  // Centre the bar on the page area, like the Dock, not on the window.
  const area = host?.closest(".overflow-auto")?.getBoundingClientRect();
  const barX = area ? area.left + area.width / 2 : window.innerWidth / 2;
  return (
    <>
      {host &&
        createPortal(
          <div className="absolute inset-0 z-20 cursor-crosshair overflow-hidden" style={{ touchAction: "none" }} onPointerDown={(e) => drag(e, "new")}>
            <div
              className="absolute cursor-move outline outline-1 outline-white/90"
              style={{ left: x0 * scale, top: y0 * scale, width: (x1 - x0) * scale, height: (y1 - y0) * scale, boxShadow: "0 0 0 1px rgb(0 0 0 / 0.25), 0 0 0 9999px rgb(0 0 0 / 0.4)" }}
              onPointerDown={(e) => drag(e, "move")}
            >
              {HANDLES.map((k) => (
                <span
                  key={k.edge}
                  className="absolute size-2.5 rounded-full bg-white shadow-[0_0_0_0.5px_rgb(0_0_0/0.3),0_1px_3px_rgb(0_0_0/0.3)]"
                  style={{ ...k.style, cursor: k.cursor }}
                  onPointerDown={(e) => drag(e, k.edge)}
                />
              ))}
            </div>
          </div>,
          host,
        )}
      <div role="toolbar" aria-label="Crop" className="glass animate-rise fixed top-[64px] z-40 flex -translate-x-1/2 items-center gap-2 rounded-full py-1.5 pr-1.5 pl-4"
        style={{ left: barX }}
      >
        <span className="tabular text-[12.5px] whitespace-nowrap text-ink-2">
          {Math.round(x1 - x0)} × {Math.round(y1 - y0)} pt
        </span>
        <div className="w-[168px]">
          <Segmented
            label="Crop"
            value={scope}
            onChange={setScope}
            options={[
              { id: "page", label: "This page" },
              { id: "all", label: "All pages" },
            ]}
          />
        </div>
        <button onClick={() => apply(null)} className={`${sheetButton} text-ink hover:bg-surface-2`}>
          Remove crop
        </button>
        <button onClick={done} className={quietButton}>
          Cancel
        </button>
        <button onClick={() => apply(rect)} className={primaryButton}>
          Crop
        </button>
      </div>
    </>
  );
}
