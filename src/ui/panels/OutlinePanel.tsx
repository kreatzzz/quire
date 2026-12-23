import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { engine } from "../../engine/client";
import type { OutlineNode } from "../../engine/types";
import { RecognizeOffer, useReading } from "../../ocr/Offer";
import { get, set, useStore, viewer } from "../../store";
import { PanelHeader } from "./PanelHeader";

function Node({ node, depth, active }: { node: OutlineNode; depth: number; active: OutlineNode | null }) {
  const [open, setOpen] = useState(depth === 0 && node.children.length < 12);
  const is = node === active;
  return (
    <li>
      <div
        className={`group flex items-center rounded-[8px] pr-2 transition-colors ${is ? "bg-accent/12 font-medium text-accent" : "text-ink hover:bg-surface-2"}`}
        style={{ paddingLeft: 4 + depth * 14 }}
      >
        {node.children.length > 0 ? (
          <button
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? "Collapse" : "Expand"}
            className="grid size-6 shrink-0 place-items-center text-ink-3 hover:text-ink"
          >
            <ChevronRight size={13} className={`transition-transform duration-220 ${open ? "rotate-90" : ""}`} />
          </button>
        ) : (
          <span className="size-6 shrink-0" />
        )}
        <button onClick={() => node.page >= 0 && viewer.scrollTo(node.page, node.y)} className="flex min-w-0 flex-1 items-baseline gap-2 py-1.5 text-left">
          <span className={`flex-1 truncate text-[12.5px] ${depth === 0 ? "font-medium" : ""}`}>{node.title}</span>
          {node.page >= 0 && <span className="tabular shrink-0 text-[11px] text-ink-3">{node.page + 1}</span>}
        </button>
      </div>
      {open && node.children.length > 0 && (
        <ul>
          {node.children.map((c, i) => (
            <Node key={i} node={c} depth={depth + 1} active={active} />
          ))}
        </ul>
      )}
    </li>
  );
}

// The deepest entry at or before the place being read.
function findActive(nodes: OutlineNode[], page: number, y: number): OutlineNode | null {
  let best: OutlineNode | null = null;
  const walk = (list: OutlineNode[]) => {
    for (const n of list) {
      const reached = n.page >= 0 && (n.page < page || (n.page === page && (n.y ?? 0) <= y));
      if (reached && (!best || n.page > best.page || (n.page === best.page && (n.y ?? 0) >= (best.y ?? 0)))) best = n;
      walk(n.children);
    }
  };
  walk(nodes);
  return best;
}

// Follows scrolling, but renders only when another entry becomes the active one.
function useActive(nodes: OutlineNode[]) {
  const page = useStore((s) => s.page);
  const [active, setActive] = useState<OutlineNode | null>(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      setActive(findActive(nodes, get().page, viewer.place()?.y ?? 0));
    };
    const onScroll = () => (frame ||= requestAnimationFrame(update));
    update();
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, [nodes, page]);
  return active;
}

// Without bookmarks, look for contents in the page text, but only while this panel is open.
function useFound(needed: boolean) {
  const found = useStore((s) => s.found);
  const rev = useStore((s) => s.textRev);
  const info = useStore((s) => s.info);
  const wanted = needed && found?.rev !== rev;
  useEffect(() => {
    if (!wanted || !info) return;
    const tab = get().activeTab;
    let stopped = false;
    const live = () => !stopped && get().activeTab === tab;
    void import("../../contents/find")
      .then(({ findContents }) =>
        findContents({
          labels: info.pages.map((p) => p.label),
          textLines: (from, count) => engine.textLines(from, count),
          links: async (page) => (await engine.pageExtras(page)).links,
          live,
        }),
      )
      .catch(() => ({ nodes: [], scanned: false })) // not a PDF, or damaged text
      .then((f) => {
        if (!f || !live()) return;
        // While a scan is being read, a look that finds nothing yet doesn't replace a list.
        const before = get().found;
        set({ found: { ...(f.nodes.length || !before ? f : before), rev } });
      });
    return () => {
      stopped = true;
    };
  }, [wanted, info, rev]);
  return found;
}

const NONE: OutlineNode[] = [];
const quiet = "px-5 pb-3 text-[12.5px] leading-snug text-ink-2";

export function OutlinePanel() {
  const own = useStore((s) => s.info?.outline ?? NONE);
  // The panel stays mounted while it fades out.
  const open = useStore((s) => s.panel === "outline" && s.status === "ready");
  const found = useFound(open && !own.length);
  const outline = own.length ? own : (found?.nodes ?? NONE);
  const active = useActive(outline);
  const reading = useReading();
  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="Contents" />
      {outline.length ? (
        <>
          {own.length ? null : <p className={quiet}>This document has no bookmarks. These were found in its text.{reading ? ` ${reading}` : ""}</p>}
          <ul className="scroll-quiet flex-1 overflow-y-auto px-2 pb-4">
            {outline.map((n, i) => (
              <Node key={i} node={n} depth={0} active={active} />
            ))}
          </ul>
        </>
      ) : found?.scanned || reading ? (
        <RecognizeOffer>The pages are pictures of text, so there are no headings to list yet.</RecognizeOffer>
      ) : (
        <p className={quiet} role="status">
          {found ? "This document has no table of contents." : "Looking for headings…"}
        </p>
      )}
    </div>
  );
}
