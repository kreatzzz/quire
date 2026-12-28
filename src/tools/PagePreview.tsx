// The current page in small, with what a tool would add drawn over it. Each choice moves it there.
import { useEffect, useRef, useState } from "react";
import { engine } from "../engine/client";
import { useStore } from "../store";
import { schedule } from "../viewer/scheduler";
import type { NumberSpec } from "./engine";

const BOX = { w: 200, h: 170 };
export interface PreviewPage {
  w: number;
  h: number;
  scale: number; // pixels per point
}

export function PagePreview({ children }: { children: (page: PreviewPage, index: number) => React.ReactNode }) {
  const index = useStore((s) => s.page);
  const { width: w, height: h } = useStore((s) => s.info!.pages[s.page]);
  const paper = useStore((s) => s.paper);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  const scale = Math.min(BOX.w / w, BOX.h / h);

  useEffect(
    () =>
      schedule("tool-preview", async () => {
        const bmp = await engine.render(index, scale * devicePixelRatio, null);
        const c = canvas.current;
        if (!c) return bmp.close();
        c.width = bmp.width;
        c.height = bmp.height;
        c.getContext("2d")!.drawImage(bmp, 0, 0);
        bmp.close();
        setDrawn(true);
      }),
    [index, scale],
  );

  return (
    <div aria-hidden className="mx-auto mt-4 shrink-0 overflow-hidden rounded-[3px] shadow-paper [@media(max-height:640px)]:hidden" style={{ width: w * scale, height: h * scale }}>
      <div className={`relative size-full overflow-hidden bg-white ${paper === "night" ? "paper-night" : ""}`}>
        <canvas ref={canvas} className={`block size-full transition-opacity duration-220 ${drawn ? "" : "opacity-0"}`} />
        {children({ w, h, scale }, index)}
      </div>
    </div>
  );
}

// Moves a mark along one axis by the free space around it: the frame goes a share of the page, the mark the same share of itself back.
const SHARE = { left: 0, center: 50, right: 100, top: 0, bottom: 100 };

// Drawn larger than life: at this size a real page number would be a speck.
export function NumberMark({ spec, index, count }: { spec: NumberSpec; index: number; count: number }) {
  const n = spec.start + index;
  const text = spec.format === "n" ? `${n}` : spec.format === "page" ? `Page ${n}` : `${n} of ${spec.start + count - 1}`;
  const [x, y] = [SHARE[spec.align], SHARE[spec.vertical]];
  return (
    <div className="absolute inset-1.5 transition-transform duration-300" style={{ transform: `translate(${x}%, ${y}%)` }}>
      <span
        className={`tabular absolute top-0 left-0 rounded-[4px] bg-accent px-1 text-[9px] leading-[14px] font-medium whitespace-nowrap text-accent-ink transition-[transform,opacity] duration-300 ${spec.skipFirst && index === 0 ? "opacity-0" : ""}`}
        style={{ transform: `translate(${-x}%, ${-y}%)` }}
      >
        {text}
      </span>
    </div>
  );
}

const FONT = "Helvetica, Arial, sans-serif";
const DRAWN = 40; // the size the text is laid out at; a scale brings it to the page's
let ruler: CanvasRenderingContext2D | null = null;
function em(text: string): number {
  ruler ??= document.createElement("canvas").getContext("2d")!;
  ruler.font = `bold 100px ${FONT}`;
  return ruler.measureText(text).width / 100;
}

// Same size and angle as addWatermark in engine.ts.
export function WatermarkMark({ page: { w, h, scale }, text, diagonal, opacity }: { page: PreviewPage; text: string; diagonal: boolean; opacity: number }) {
  const size = Math.min((diagonal ? 0.65 * Math.hypot(w, h) : 0.75 * w) / (em(text) || 1), 0.2 * Math.min(w, h));
  return (
    <div
      className="absolute inset-0 grid place-items-center transition-[transform,opacity] duration-300"
      style={{ opacity, transform: `rotate(${diagonal ? -Math.atan2(h, w) : 0}rad)` }}
    >
      {/* Keyed by its text, so typing resizes it at once and only the direction animates. */}
      <span
        key={text}
        className="absolute leading-none font-bold whitespace-nowrap text-[#737373] transition-transform duration-300"
        style={{ font: `bold ${DRAWN}px/1 ${FONT}`, letterSpacing: 0, transform: `scale(${(size * scale) / DRAWN})` }}
      >
        {text}
      </span>
    </div>
  );
}
