import { Eraser } from "lucide-react";
import { useRef, useState } from "react";
import type { Point } from "../engine/types";
import { set, toast, useStore } from "../store";
import { saveSignature } from "../viewer/signature";

const W = 460;
const H = 180;

// Draw once; the signature is kept on this device and placed with the Sign tool.
export function SignaturePad() {
  const open = useStore((s) => s.signaturePad);
  if (!open) return null;
  return <Pad />;
}

function Pad() {
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const ref = useRef<SVGSVGElement>(null);
  const close = () => set({ signaturePad: false });

  const pt = (e: { clientX: number; clientY: number }): Point => {
    const r = ref.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };

  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const stroke: Point[] = [pt(e)];
    setStrokes((s) => [...s, stroke]);
    const move = (ev: PointerEvent) => {
      for (const c of ev.getCoalescedEvents?.() ?? [ev]) stroke.push(pt(c));
      setStrokes((s) => [...s]);
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  const done = () => {
    const pts = strokes.flat();
    if (pts.length < 4) return;
    // Crop to the ink and normalize to a 1-wide box.
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs);
    const y0 = Math.min(...ys);
    const w = Math.max(1, Math.max(...xs) - x0);
    const h = Math.max(1, Math.max(...ys) - y0);
    saveSignature({ strokes: strokes.map((s) => s.map(([x, y]) => [(x - x0) / w, (y - y0) / w] as Point)), aspect: h / w });
    set({ signaturePad: false, tool: "sign" });
    toast("Signature saved. Click where it should go.", "ok");
  };

  return (
    <div className="scrim fixed inset-0 z-50 grid place-items-center bg-black/20" onPointerDown={close}>
      <div role="dialog" aria-label="Draw your signature" className="glass animate-rise w-[500px] max-w-[calc(100vw-32px)] rounded-[22px] p-5" onPointerDown={(e) => e.stopPropagation()}>
        <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">Your signature</h2>
        <p className="mt-1 text-[12.5px] leading-snug text-ink-2">Draw it once. It stays on this device and is placed as ink, not as a certificate-based digital signature.</p>
        <div className="relative mt-4 overflow-hidden rounded-[14px] bg-white shadow-[0_0_0_0.5px_rgb(0_0_0/0.1)]">
          <svg
            ref={ref}
            viewBox={`0 0 ${W} ${H}`}
            className="block aspect-[460/180] w-full cursor-crosshair touch-none"
            onPointerDown={down}
          >
            <line x1="28" x2={W - 28} y1={H - 44} y2={H - 44} stroke="#d9d4c8" strokeDasharray="4 5" />
            {strokes.map((s, i) => (
              <path
                key={i}
                d={s.map(([x, y], k) => `${k ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("")}
                fill="none"
                stroke="#141f52"
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </svg>
          {!strokes.length && <span className="pointer-events-none absolute inset-x-0 bottom-[30%] text-center text-[12px] text-[#a8a194]">Sign above the line</span>}
        </div>
        <div className="mt-4 flex items-center gap-2">
          <button onClick={() => setStrokes([])} className="flex items-center gap-1.5 rounded-[9px] px-2.5 py-1.5 text-[13px] text-accent hover:bg-accent/10">
            <Eraser size={14} /> Clear
          </button>
          <div className="flex-1" />
          <button onClick={close} className="rounded-[9px] bg-surface-2 px-3.5 py-1.5 text-[13px] font-medium text-ink hover:bg-surface-3">
            Cancel
          </button>
          <button
            onClick={done}
            disabled={strokes.flat().length < 4}
            className="rounded-[9px] bg-accent px-3.5 py-1.5 text-[13px] font-medium text-accent-ink transition-transform active:scale-[0.97] disabled:opacity-40"
          >
            Use signature
          </button>
        </div>
      </div>
    </div>
  );
}
