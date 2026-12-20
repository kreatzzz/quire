import { ChevronRight } from "lucide-react";
import { useState } from "react";
import type { OutlineNode } from "../../engine/types";
import { useStore, viewer } from "../../store";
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
            <ChevronRight size={13} className={`transition-transform duration-150 ${open ? "rotate-90" : ""}`} />
          </button>
        ) : (
          <span className="size-6 shrink-0" />
        )}
        <button onClick={() => node.page >= 0 && viewer.scrollTo(node.page)} className="flex min-w-0 flex-1 items-baseline gap-2 py-1.5 text-left">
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

// The deepest entry at or before the current page.
function findActive(nodes: OutlineNode[], page: number): OutlineNode | null {
  let best: OutlineNode | null = null;
  const walk = (list: OutlineNode[]) => {
    for (const n of list) {
      if (n.page >= 0 && n.page <= page && (!best || n.page >= best.page)) best = n;
      walk(n.children);
    }
  };
  walk(nodes);
  return best;
}

const NONE: OutlineNode[] = [];

export function OutlinePanel() {
  const outline = useStore((s) => s.info?.outline ?? NONE);
  const page = useStore((s) => s.page);
  const active = findActive(outline, page);
  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="Contents" />
      {outline.length ? (
        <ul className="scroll-quiet flex-1 overflow-y-auto px-2 pb-4">
          {outline.map((n, i) => (
            <Node key={i} node={n} depth={0} active={active} />
          ))}
        </ul>
      ) : (
        <p className="px-4 py-6 text-center text-[12.5px] text-ink-3">This document has no table of contents.</p>
      )}
    </div>
  );
}
