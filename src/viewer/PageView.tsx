import { memo, useEffect, useMemo, useRef, useState } from "react";
import { engine } from "../engine/client";
import { markPaint } from "../perf";
import type { AnnotInfo, LinkInfo, WidgetInfo } from "../engine/types";
import { useStore } from "../store";
import { AnnotPopover } from "./AnnotPopover";
import { FormLayer } from "./FormLayer";
import { quadBox } from "./geometry";
import { Interaction } from "./Interaction";
import { PageMarks } from "../markup/PageMarks";
import { schedule } from "./scheduler";

// Above this many pixels per page we render a low-res base plus a sharp tile
// for the visible region, instead of one enormous bitmap.
const MAX_PIXELS = 10_000_000;

export interface Extras {
  links: LinkInfo[];
  annots: AnnotInfo[];
  widgets: WidgetInfo[];
}

interface Props {
  index: number;
  left: number;
  top: number;
  width: number;
  height: number;
  scale: number;
  region: { x0: number; y0: number; x1: number; y1: number };
}

function draw(canvas: HTMLCanvasElement | null, bmp: ImageBitmap) {
  if (!canvas) return bmp.close();
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0);
  bmp.close();
  markPaint();
}

export const PageView = memo(function PageView({ index, left, top, width, height, scale, region }: Props) {
  const base = useRef<HTMLCanvasElement>(null);
  const tile = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [tileBox, setTileBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [extras, setExtras] = useState<Extras>({ links: [], annots: [], widgets: [] });
  const rev = useStore((s) => (s.pageRev[index] ?? 0) + s.docRev * 100000);
  const paper = useStore((s) => s.paper);
  const night = paper === "night" ? "paper-night" : "";
  const hits = useStore((s) => s.hits);
  const activeHit = useStore((s) => s.hits[s.hit]);
  const textSel = useStore((s) => (s.textSel?.page === index ? s.textSel : null));
  const selected = useStore((s) => (s.selected?.page === index ? s.selected.index : null));

  const dpr = window.devicePixelRatio || 1;
  const wantScale = scale * dpr;
  const ptArea = (width / scale) * (height / scale);
  const baseScale = Math.min(wantScale, Math.sqrt(MAX_PIXELS / ptArea));
  const needsTile = wantScale > baseScale * 1.05;

  // Base render. While zooming, the old bitmap stretches until the new one lands.
  const hasBitmap = useRef(false);
  useEffect(() => {
    let cancel = () => {};
    const timer = setTimeout(
      () => {
        cancel = schedule(`base:${index}`, async () => {
          draw(base.current, await engine.render(index, baseScale, null));
          hasBitmap.current = true;
          setReady(true);
        });
      },
      hasBitmap.current ? 140 : 0,
    );
    return () => {
      clearTimeout(timer);
      cancel();
    };
  }, [index, baseScale, rev]);

  // Detail tile for deep zoom, re-rendered when the visible slice settles.
  const { x0, y0, x1, y1 } = region;
  useEffect(() => {
    if (!needsTile || x1 <= x0 || y1 <= y0) {
      setTileBox(null);
      return;
    }
    let cancel = () => {};
    const timer = setTimeout(() => {
      // Pad the tile so small scrolls don't expose the blurry base.
      const pad = 160;
      const box = {
        x: Math.max(0, x0 - pad),
        y: Math.max(0, y0 - pad),
        w: Math.min(width, x1 + pad) - Math.max(0, x0 - pad),
        h: Math.min(height, y1 + pad) - Math.max(0, y0 - pad),
      };
      cancel = schedule(`tile:${index}`, async () => {
        const bmp = await engine.render(index, wantScale, [box.x * dpr, box.y * dpr, (box.x + box.w) * dpr, (box.y + box.h) * dpr]);
        draw(tile.current, bmp);
        setTileBox(box);
      });
    }, 160);
    return () => {
      clearTimeout(timer);
      cancel();
    };
    // Region coordinates are rounded to keep tiny scrolls from re-rendering.
  }, [index, needsTile, wantScale, Math.round(x0 / 64), Math.round(y0 / 64), Math.round(x1 / 64), Math.round(y1 / 64), rev, width, height, dpr]);

  useEffect(() => {
    let live = true;
    engine.pageExtras(index).then((x) => live && setExtras(x));
    return () => {
      live = false;
    };
  }, [index, rev]);

  const pageHits = useMemo(() => hits.filter((h) => h.page === index), [hits, index]);
  const sx = scale;

  return (
    <div
      className={`absolute shadow-paper ${paper === "night" ? "bg-[#1e1e1e]" : "bg-white"}`}
      // No paint containment: popovers may spill past the page edge.
      style={{ left, top, width, height, contain: "size layout style", zIndex: selected !== null || textSel ? 5 : undefined }}
      data-page={index}
    >
      <canvas ref={base} className={`absolute inset-0 h-full w-full ${night}`} />
      <canvas
        ref={tile}
        className={`absolute ${night}`}
        style={needsTile && tileBox ? { left: tileBox.x, top: tileBox.y, width: tileBox.w, height: tileBox.h } : { display: "none" }}
      />
      <div className="paper-tint" data-paper={paper} />
      {!ready && <div className="absolute inset-0 animate-pulse bg-surface-2" />}

      {/* Search hits */}
      {pageHits.map((h, k) =>
        h.quads.map((q, j) => {
          const [a, b, c, d] = quadBox(q);
          const active = activeHit === h;
          return (
            <div
              key={`${k}-${j}`}
              className={`pointer-events-none absolute rounded-[2px] mix-blend-multiply ${active ? "bg-[#ff9f0a]/70 ring-2 ring-[#ff9f0a]" : "bg-[#ffd60a]/50"}`}
              style={{ left: a * sx - 1, top: b * sx - 1, width: (c - a) * sx + 2, height: (d - b) * sx + 2 }}
            />
          );
        }),
      )}

      {/* Text selection */}
      {textSel?.quads.map((q, k) => {
        const [a, b, c, d] = quadBox(q);
        return (
          <div
            key={k}
            className="pointer-events-none absolute bg-accent/25 mix-blend-multiply"
            style={{ left: a * sx, top: b * sx, width: (c - a) * sx, height: (d - b) * sx }}
          />
        );
      })}

      <PageMarks index={index} scale={scale} />
      <Interaction index={index} scale={scale} extras={extras} />
      <FormLayer index={index} scale={scale} widgets={extras.widgets} annots={extras.annots} />

      {selected !== null && extras.annots.find((a) => a.index === selected) && (
        <AnnotPopover key={selected} annot={extras.annots.find((a) => a.index === selected)!} scale={scale} />
      )}
    </div>
  );
});
