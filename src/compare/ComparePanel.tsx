import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useStore } from "../store";
import { useUI } from "../markup/ui";
import { IconButton } from "../ui/IconButton";
import { PanelHeader } from "../ui/panels/PanelHeader";
import { compareWith, endCompare, goToChange } from "./run";

export default function ComparePanel() {
  const tab = useStore((s) => s.activeTab);
  const labels = useStore((s) => s.info?.pages);
  const c = useUI((u) => (tab === null ? undefined : u.compare[tab]));

  if (!c) {
    return (
      <div className="flex h-full flex-col">
        <PanelHeader title="Compare" />
        <p className="px-5 text-[12.5px] leading-relaxed text-ink-3">Compare this document with an earlier version to see what changed, word by word.</p>
        <button onClick={compareWith} className="mx-5 mt-3 self-start text-[13px] font-medium text-accent hover:underline">
          Choose a PDF…
        </button>
      </div>
    );
  }

  const { result, current, name } = c;
  const extra = result.pagesA - result.pagesB;
  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="Compare">
        <IconButton icon={ChevronUp} label="Previous change" size="sm" className="rounded-full" disabled={!result.changes.length} onClick={() => goToChange(current - 1)} />
        <IconButton icon={ChevronDown} label="Next change" size="sm" className="rounded-full" disabled={!result.changes.length} onClick={() => goToChange(current + 1)} />
        <IconButton icon={X} label="End comparison" size="sm" className="rounded-full" onClick={endCompare} />
      </PanelHeader>
      <div className="px-5 pb-3 text-[12px] text-ink-3">
        <p className="truncate">
          Earlier version: <span className="text-ink-2">{name}</span>
        </p>
        <p className="tabular">
          {result.identical ? "The text is the same." : `${result.changes.length} change${result.changes.length > 1 ? "s" : ""}`}
          {extra ? ` · this document has ${Math.abs(extra)} ${extra > 0 ? "more" : "fewer"} page${Math.abs(extra) > 1 ? "s" : ""}` : ""}
        </p>
      </div>
      <div className="scroll-quiet flex-1 overflow-y-auto px-2 pb-4">
        {result.changes.map((ch, i) => {
          const first = i === 0 || result.changes[i - 1].page !== ch.page;
          return (
            <div key={i}>
              {first ? <h3 className="tabular px-2 pt-2 pb-1 text-[11px] font-medium tracking-wide text-ink-3 uppercase">Page {labels?.[ch.page]?.label ?? ch.page + 1}</h3> : null}
              <button
                onClick={() => goToChange(i)}
                aria-current={i === current}
                className={`block w-full rounded-md px-2 py-1.5 text-left text-[12.5px] leading-snug ${i === current ? "bg-accent/12" : "hover:bg-surface-2"}`}
              >
                {ch.removed ? <span className="line-clamp-3 text-bad line-through decoration-bad/60">{ch.removed}</span> : null}
                {ch.added ? <span className="line-clamp-3 text-ok">{ch.added}</span> : null}
              </button>
            </div>
          );
        })}
      </div>
      <p className="px-5 pb-4 text-[11.5px] leading-snug text-ink-3">Added words are tinted green on the page; a red mark shows where words were removed. Pages are not changed.</p>
    </div>
  );
}
