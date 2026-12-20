import { PenLine, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { setWidget } from "../actions";
import type { AnnotInfo, WidgetInfo } from "../engine/types";
import { set, useStore } from "../store";
import { loadSignature, placeSignature } from "./signature";

// Form fields. MuPDF draws each field's appearance; these controls sit on top
// to take input, and stay invisible until focused so the PDF's own look shows.

function TextField({ w, page, scale }: { w: WidgetInfo; page: number; scale: number }) {
  const [value, setValue] = useState(w.value);
  const [focused, setFocused] = useState(false);
  const h = (w.rect[3] - w.rect[1]) * scale;
  const style = {
    left: w.rect[0] * scale,
    top: w.rect[1] * scale,
    width: (w.rect[2] - w.rect[0]) * scale,
    height: h,
    fontSize: Math.max(9, Math.min(h * 0.62, 14 * scale)),
  };
  const commit = () => {
    setFocused(false);
    if (value !== w.value) void setWidget(page, w.index, value);
  };
  const cls = `absolute rounded-[2px] px-[0.3em] outline-none transition-colors ${
    focused ? "bg-white text-black ring-2 ring-accent" : "bg-[#5b8def]/10 text-transparent caret-transparent hover:bg-[#5b8def]/18"
  }`;
  const common = {
    value,
    disabled: w.readOnly,
    title: w.name,
    "aria-label": w.name,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValue(e.target.value),
    onFocus: () => setFocused(true),
    onBlur: commit,
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    style: { ...style, userSelect: "text" as const },
  };
  return w.multiline ? (
    <textarea {...common} className={`${cls} resize-none py-[0.2em]`} />
  ) : (
    <input
      {...common}
      className={cls}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        e.stopPropagation();
      }}
    />
  );
}

const overlaps = (a: number[], b: number[]) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export function FormLayer({ index, scale, widgets, annots }: { index: number; scale: number; widgets: WidgetInfo[]; annots: AnnotInfo[] }) {
  const tool = useStore((s) => s.tool);
  if (!widgets.length || (tool !== "select" && tool !== "sign")) return null;

  return (
    <>
      {widgets.map((w) => {
        const style = {
          left: w.rect[0] * scale,
          top: w.rect[1] * scale,
          width: (w.rect[2] - w.rect[0]) * scale,
          height: (w.rect[3] - w.rect[1]) * scale,
        };
        const stop = (e: React.PointerEvent) => e.stopPropagation();
        switch (w.kind) {
          case "text":
            return <TextField key={`${w.index}:${w.value}`} w={w} page={index} scale={scale} />;
          case "checkbox":
          case "radio":
            return (
              <button
                key={w.index}
                aria-label={w.name}
                title={w.name}
                disabled={w.readOnly}
                onPointerDown={stop}
                onClick={() => void setWidget(index, w.index, null)}
                className="absolute rounded-[2px] bg-[#5b8def]/10 hover:bg-[#5b8def]/20"
                style={style}
              />
            );
          case "combo":
          case "list":
            return (
              <select
                key={w.index}
                aria-label={w.name}
                value={w.value}
                disabled={w.readOnly}
                onPointerDown={stop}
                onChange={(e) => void setWidget(index, w.index, e.target.value)}
                className="absolute cursor-pointer opacity-0"
                style={style}
              >
                {w.options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            );
          case "signature":
            // A drawn signature already sits in this field.
            if (!w.signed && annots.some((a) => a.kind === "Ink" && overlaps(a.rect, w.rect))) return null;
            return w.signed ? (
              <button
                key={w.index}
                title="Show signature details"
                onPointerDown={stop}
                onClick={() => set({ panel: "signatures" })}
                className="group absolute rounded-[3px] hover:bg-ok/10 hover:ring-1 hover:ring-ok/50"
                style={style}
              >
                <ShieldCheck size={14} className="absolute top-1 right-1 text-ok opacity-0 transition-opacity group-hover:opacity-100" />
              </button>
            ) : (
              <button
                key={w.index}
                onPointerDown={stop}
                onClick={() => {
                  const sig = loadSignature();
                  if (!sig) return set({ signaturePad: true });
                  const [x0, y0, x1, y1] = w.rect;
                  const pad = Math.min(x1 - x0, y1 - y0) * 0.12;
                  void placeSignature(index, sig, [x0 + pad, y0 + pad, x1 - pad, y1 - pad]);
                }}
                className="absolute flex items-center justify-center gap-1.5 rounded-[3px] border border-dashed border-accent/70 bg-accent/5 text-[11px] font-medium text-accent hover:bg-accent/10"
                style={style}
              >
                <PenLine size={13} /> Sign here
              </button>
            );
          default:
            return null;
        }
      })}
    </>
  );
}
