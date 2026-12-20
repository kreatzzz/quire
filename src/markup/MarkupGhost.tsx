import type { AnnotKind, Point, Rect } from "../engine/types";
import type { Tool } from "../store";
import { rgbCss } from "../viewer/geometry";
import { markupPrefs, useMarkupPrefs } from "./prefs";
import { STAMPS } from "./stamps";

// Kinds that drag to move. Text markup stays put so dragging over it still selects text.
export const MOVABLE = new Set<AnnotKind>(["Square", "Circle", "Line", "FreeText", "Stamp", "Ink", "Text"]);

interface Props {
  tool: Tool;
  scale: number;
  drag: { a: Point; b: Point } | null;
  moving: { rect: Rect; dx: number; dy: number } | null;
  at: Point | null; // stamp preview position
}

// Live previews while drawing a shape, moving an annotation or placing a stamp.
export function MarkupGhost({ tool, scale, drag, moving, at }: Props) {
  const stampId = useMarkupPrefs((p) => p.stamp);
  const s = scale;
  if (drag) {
    const { stroke, width } = markupPrefs();
    const [x0, y0] = [Math.min(drag.a[0], drag.b[0]) * s, Math.min(drag.a[1], drag.b[1]) * s];
    const [w, h] = [Math.abs(drag.b[0] - drag.a[0]) * s, Math.abs(drag.b[1] - drag.a[1]) * s];
    const line = { x1: drag.a[0] * s, y1: drag.a[1] * s, x2: drag.b[0] * s, y2: drag.b[1] * s };
    const head = Math.max(8, width * 4) * s;
    const ang = Math.atan2(line.y2 - line.y1, line.x2 - line.x1);
    const wing = (d: number) => `${line.x2 - head * Math.cos(ang + d)},${line.y2 - head * Math.sin(ang + d)}`;
    const common = { fill: "none", stroke: rgbCss(stroke), strokeWidth: width * s, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
    return (
      <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
        {tool === "rect" ? <rect x={x0} y={y0} width={w} height={h} {...common} /> : null}
        {tool === "ellipse" ? <ellipse cx={x0 + w / 2} cy={y0 + h / 2} rx={w / 2} ry={h / 2} {...common} /> : null}
        {tool === "line" || tool === "arrow" ? <line {...line} {...common} /> : null}
        {tool === "arrow" ? <polyline points={`${wing(0.45)} ${line.x2},${line.y2} ${wing(-0.45)}`} {...common} /> : null}
      </svg>
    );
  }
  if (moving) {
    const [x0, y0, x1, y1] = moving.rect;
    return (
      <div
        className="pointer-events-none absolute rounded-[3px] border-[1.5px] border-dashed border-accent bg-accent/5"
        style={{ left: (x0 + moving.dx) * s, top: (y0 + moving.dy) * s, width: (x1 - x0) * s, height: (y1 - y0) * s }}
      />
    );
  }
  if (at && tool === "stamp") {
    const st = STAMPS.find((x) => x.id === stampId) ?? STAMPS[0];
    return (
      <div
        className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-[6px] border-2 px-[11px] font-bold whitespace-nowrap uppercase opacity-70"
        style={{ left: at[0] * s, top: at[1] * s, color: rgbCss(st.color), borderColor: rgbCss(st.color), fontSize: 15 * s, lineHeight: `${25 * s}px`, letterSpacing: 1.2 * s, fontFamily: "Helvetica, Arial, sans-serif" }}
      >
        {st.title}
      </div>
    );
  }
  return null;
}
