import { useEffect, useRef, useState } from "react";
import { addMarkup, addNote, addInk, addRedactRect } from "../actions";
import { engine } from "../engine/client";
import type { Point, Rect } from "../engine/types";
import { get, set, useStore, viewer } from "../store";
import { inRect, rgbCss } from "./geometry";
import type { Extras } from "./PageView";
import { SelectionBar } from "./SelectionBar";
import { loadSignature, placeSignature, SIGNATURE_WIDTH, signatureStrokes } from "./signature";
import { addShape, addStamp, addTextBox, moveAnnot } from "../markup/actions";
import { clearHint, hintIfScan, RecognizeHint } from "../ocr/Offer";
import { MarkupGhost, MOVABLE } from "../markup/MarkupGhost";

const CURSORS: Record<string, string> = {
  select: "cursor-text",
  highlight: "cursor-text",
  note: "cursor-copy",
  draw: "cursor-crosshair",
  sign: "cursor-none",
  redact: "cursor-crosshair",
  rect: "cursor-crosshair",
  ellipse: "cursor-crosshair",
  line: "cursor-crosshair",
  arrow: "cursor-crosshair",
  textbox: "cursor-crosshair",
  stamp: "cursor-none",
};

const pathOf = (pts: Point[], s: number) => pts.map(([x, y], i) => `${i ? "L" : "M"}${(x * s).toFixed(1)} ${(y * s).toFixed(1)}`).join("");

export function Interaction({ index, scale, extras }: { index: number; scale: number; extras: Extras }) {
  const tool = useStore((s) => s.tool);
  const ink = useStore((s) => s.ink);
  const hasSel = useStore((s) => s.textSel?.page === index && s.textSel.quads.length > 0);
  const ref = useRef<HTMLDivElement>(null);
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const [box, setBox] = useState<Rect | null>(null);
  const [ghost, setGhost] = useState<Point | null>(null);
  const [hoverLink, setHoverLink] = useState(false);
  // A shape being drawn (two corners) or an annotation being dragged (its rect plus offset).
  const [drag, setDrag] = useState<{ a: Point; b: Point } | null>(null);
  const [moving, setMoving] = useState<{ rect: Rect; dx: number; dy: number } | null>(null);
  const commitTimer = useRef(0);
  // Pointer events don't report click counts reliably, so count them here.
  const lastDown = useRef({ t: 0, x: 0, y: 0, n: 0 });

  const pt = (e: { clientX: number; clientY: number }): Point => {
    const r = ref.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale];
  };

  // Ink strokes collect for a moment so a handwritten word becomes one annotation.
  const pending = useRef<Point[][]>([]);
  const commitInk = () => {
    const s = pending.current;
    pending.current = [];
    if (s.length) void addInk(index, s, get().ink, 1.6).then(() => setStrokes([]));
  };
  useEffect(() => () => clearTimeout(commitTimer.current), []);

  const hitLink = (p: Point) => extras.links.find((l) => inRect(l.rect, p[0], p[1]));
  const hitAnnot = (p: Point) =>
    [...extras.annots].reverse().find((a) => !a.hidden && inRect(a.rect, p[0], p[1], a.kind === "Text" ? 4 : 1));

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || tool === "hand") return;
    const el = ref.current!;
    const start = pt(e);
    e.stopPropagation();
    clearHint();

    if (tool === "note") {
      void addNote(index, start);
      return;
    }
    if (tool === "sign") {
      const sig = loadSignature();
      if (!sig) return set({ signaturePad: true });
      const w = SIGNATURE_WIDTH;
      const h = w * sig.aspect;
      void placeSignature(index, sig, [start[0] - w / 2, start[1] - h / 2, start[0] + w / 2, start[1] + h / 2]);
      set({ tool: "select" });
      return;
    }

    if (tool === "textbox") return void addTextBox(index, start);
    if (tool === "stamp") return void addStamp(index, start);

    el.setPointerCapture(e.pointerId);

    if (tool === "rect" || tool === "ellipse" || tool === "line" || tool === "arrow") {
      const kind = ({ rect: "Square", ellipse: "Circle", line: "Line", arrow: "Arrow" } as const)[tool];
      const move = (ev: PointerEvent) => setDrag({ a: start, b: pt(ev) });
      const up = (ev: PointerEvent) => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        setDrag(null);
        let end = pt(ev);
        // A click without a drag makes a default-sized shape, as in Preview.
        if (Math.hypot(end[0] - start[0], end[1] - start[1]) * scale < 4) end = kind === "Line" || kind === "Arrow" ? [start[0] + 96, start[1]] : [start[0] + 96, start[1] + 64];
        void addShape(index, kind, start, end);
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      return;
    }

    // Shapes, notes, stamps, text boxes and drawings move by dragging them.
    const grab = tool === "select" ? hitAnnot(start) : undefined;
    if (grab && MOVABLE.has(grab.kind)) {
      let d: Point = [0, 0];
      const move = (ev: PointerEvent) => {
        const p = pt(ev);
        d = [p[0] - start[0], p[1] - start[1]];
        if (Math.hypot(d[0], d[1]) * scale >= 3) setMoving({ rect: grab.rect, dx: d[0], dy: d[1] });
      };
      const up = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        setMoving(null);
        set({ selected: { page: index, index: grab.index }, textSel: null });
        if (Math.hypot(d[0], d[1]) * scale >= 3) void moveAnnot(index, grab.index, d[0], d[1]);
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      return;
    }

    if (tool === "draw") {
      clearTimeout(commitTimer.current);
      const stroke: Point[] = [start];
      pending.current.push(stroke);
      setStrokes([...pending.current]);
      const move = (ev: PointerEvent) => {
        for (const c of ev.getCoalescedEvents?.() ?? [ev]) stroke.push(pt(c));
        setStrokes([...pending.current]);
      };
      const up = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        commitTimer.current = window.setTimeout(commitInk, 700);
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      return;
    }

    if (tool === "redact") {
      const move = (ev: PointerEvent) => {
        const p = pt(ev);
        setBox([Math.min(start[0], p[0]), Math.min(start[1], p[1]), Math.max(start[0], p[0]), Math.max(start[1], p[1])]);
      };
      const up = (ev: PointerEvent) => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        const p = pt(ev);
        const r: Rect = [Math.min(start[0], p[0]), Math.min(start[1], p[1]), Math.max(start[0], p[0]), Math.max(start[1], p[1])];
        setBox(null);
        if (r[2] - r[0] > 3 && r[3] - r[1] > 3) void addRedactRect(index, r);
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      return;
    }

    // select / highlight: text selection, or a click on a link or annotation.
    const ld = lastDown.current;
    const n = e.timeStamp - ld.t < 450 && Math.hypot(e.clientX - ld.x, e.clientY - ld.y) < 5 ? ld.n + 1 : 1;
    lastDown.current = { t: e.timeStamp, x: e.clientX, y: e.clientY, n };
    const mode = n >= 3 ? "lines" : n === 2 ? "words" : "chars";
    set({ textSel: null, selected: null });
    let moved = mode !== "chars";
    let inflight = false;
    let latest: Point = start;
    const update = async () => {
      if (inflight) return;
      inflight = true;
      const b = latest;
      const sel = await engine.selection(index, start, b, mode);
      inflight = false;
      set({ textSel: { page: index, ...sel } });
      if (b !== latest) void update();
    };
    if (moved) void update();
    const move = (ev: PointerEvent) => {
      const p = pt(ev);
      if (!moved && Math.hypot(p[0] - start[0], p[1] - start[1]) * scale < 3) return;
      moved = true;
      latest = p;
      void update();
    };
    const up = async () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      if (!moved) {
        const annot = hitAnnot(start);
        if (annot) return set({ selected: { page: index, index: annot.index } });
        const link = hitLink(start);
        if (link?.uri) window.open(link.uri, "_blank", "noopener,noreferrer");
        else if (link && link.page !== undefined) viewer.scrollTo(link.page, link.y);
        return;
      }
      // Let the last selection request land before acting on it.
      while (inflight) await new Promise((r) => setTimeout(r, 16));
      const sel = get().textSel;
      if (!sel?.quads.length) void hintIfScan(index, latest[1]);
      if (tool === "highlight" && sel?.page === index && sel.quads.length) {
        set({ textSel: null });
        await addMarkup(index, "Highlight", sel.quads);
      }
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (tool === "sign" || tool === "stamp") setGhost(pt(e));
    else if (tool === "select") setHoverLink(!!hitLink(pt(e)) || !!hitAnnot(pt(e)));
  };

  const sig = tool === "sign" ? loadSignature() : null;

  return (
    <div
      ref={ref}
      className={`absolute inset-0 touch-none ${tool === "hand" ? "pointer-events-none" : ""} ${hoverLink ? "cursor-pointer" : (CURSORS[tool] ?? "")}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerLeave={() => setGhost(null)}
    >
      {(strokes.length > 0 || (sig && ghost)) && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          {strokes.map((s, k) => (
            <path key={k} d={pathOf(s, scale)} fill="none" stroke={rgbCss(ink)} strokeWidth={1.6 * scale} strokeLinecap="round" strokeLinejoin="round" />
          ))}
          {sig &&
            ghost &&
            signatureStrokes(sig, [
              ghost[0] - SIGNATURE_WIDTH / 2,
              ghost[1] - (SIGNATURE_WIDTH * sig.aspect) / 2,
              ghost[0] + SIGNATURE_WIDTH / 2,
              ghost[1] + (SIGNATURE_WIDTH * sig.aspect) / 2,
            ]).map((s, k) => (
              <path key={k} d={pathOf(s, scale)} fill="none" stroke="rgb(20 31 82 / 0.55)" strokeWidth={1.4 * scale} strokeLinecap="round" />
            ))}
        </svg>
      )}
      <MarkupGhost tool={tool} scale={scale} drag={drag} moving={moving} at={tool === "stamp" ? ghost : null} />
      {box && (
        <div
          className="pointer-events-none absolute border border-bad bg-bad/15"
          style={{ left: box[0] * scale, top: box[1] * scale, width: (box[2] - box[0]) * scale, height: (box[3] - box[1]) * scale }}
        />
      )}
      <RecognizeHint index={index} scale={scale} />
      {hasSel && tool === "select" && <SelectionBar index={index} scale={scale} />}
    </div>
  );
}
