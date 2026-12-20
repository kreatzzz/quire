import { memo, useEffect, useRef, useState } from "react";
import { engine } from "../../engine/client";
import { useStore, viewer } from "../../store";
import { schedule } from "../../viewer/scheduler";
import { PanelHeader } from "./PanelHeader";

const THUMB_W = 112;

const Thumb = memo(function Thumb({ index, w, h, label, active }: { index: number; w: number; h: number; label: string; active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLButtonElement>(null);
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
    <button
      ref={wrap}
      onClick={() => viewer.scrollTo(index)}
      className="group flex flex-col items-center gap-1.5 rounded-lg p-2 outline-none"
      aria-label={`Page ${label}`}
      aria-current={active ? "page" : undefined}
    >
      <div
        className={`relative overflow-hidden rounded-[3px] bg-white transition-shadow duration-150 ${
          active ? "shadow-[0_0_0_2px_var(--accent)]" : "shadow-paper group-hover:shadow-[0_0_0_2px_var(--line-strong)]"
        }`}
        style={{ width: THUMB_W, height }}
      >
        <canvas ref={ref} className={`block h-full w-full ${paper === "night" ? "paper-night" : ""}`} />
        <div className="paper-tint" data-paper={paper} />
      </div>
      <span className={`tabular text-[11px] ${active ? "font-medium text-accent" : "text-ink-3"}`}>{label}</span>
    </button>
  );
});

export function PagesPanel() {
  const info = useStore((s) => s.info)!;
  const page = useStore((s) => s.page);
  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="Pages">
        <span className="tabular pr-1.5 text-[11.5px] text-ink-3">{info.pageCount}</span>
      </PanelHeader>
      <div className="scroll-quiet grid flex-1 grid-cols-2 content-start gap-x-1 overflow-y-auto px-2 pb-4">
        {info.pages.map((p, i) => (
          <Thumb key={i} index={i} w={p.width} h={p.height} label={p.label} active={i === page} />
        ))}
      </div>
    </div>
  );
}
