import { ArrowDown, ArrowUp, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { search, stepHit } from "../../actions";
import { engine } from "../../engine/client";
import { set, useStore, viewer } from "../../store";
import { RecognizeOffer } from "../../ocr/Offer";
import { PanelHeader } from "./PanelHeader";

const PREVIEW_LIMIT = 300;

function Mark({ text, query }: { text: string; query: string }) {
  const i = text.toLowerCase().indexOf(query.toLowerCase());
  if (i < 0 || !query) return <>{text}</>;
  // Trim long lines so the match sits near the start.
  const start = Math.max(0, i - 28);
  return (
    <>
      {start > 0 && "…"}
      {text.slice(start, i)}
      <mark className="rounded-[3px] bg-[#ffd60a]/60 px-px text-ink">{text.slice(i, i + query.length)}</mark>
      {text.slice(i + query.length)}
    </>
  );
}

export function SearchPanel() {
  const query = useStore((s) => s.query);
  const hits = useStore((s) => s.hits);
  const hit = useStore((s) => s.hit);
  const searching = useStore((s) => s.searching);
  const scans = useStore((s) => s.scans === true);
  const labels = useStore((s) => s.info?.pages);
  const [draft, setDraft] = useState(query);
  const [contexts, setContexts] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);

  // Debounced search as you type.
  useEffect(() => {
    if (draft === query) return;
    const t = setTimeout(() => void search(draft), 180);
    return () => clearTimeout(t);
  }, [draft, query]);

  useEffect(() => {
    const want = hits.slice(contexts.length, PREVIEW_LIMIT);
    if (!want.length) {
      if (!hits.length && contexts.length) setContexts([]);
      return;
    }
    let live = true;
    engine.hitContexts(want).then((c) => live && setContexts((prev) => [...prev, ...c]));
    return () => {
      live = false;
    };
  }, [hits, contexts.length]);

  useEffect(() => setContexts([]), [query]);
  useEffect(() => {
    const focus = () => input.current?.select();
    focus();
    window.addEventListener("quire:find", focus);
    return () => window.removeEventListener("quire:find", focus);
  }, []);

  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="Find">
        <span className="tabular pr-1 text-[11.5px] text-ink-3">
          {query ? (hits.length ? `${hit + 1} / ${hits.length}${searching ? "+" : ""}` : searching ? "…" : "No matches") : ""}
        </span>
        <button aria-label="Previous match" title="Previous  Shift+Enter" onClick={() => stepHit(-1)} className="grid size-7 place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink">
          <ArrowUp size={14} />
        </button>
        <button aria-label="Next match" title="Next  Enter" onClick={() => stepHit(1)} className="grid size-7 place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink">
          <ArrowDown size={14} />
        </button>
      </PanelHeader>
      <div className="px-3 pb-2">
        <label className="flex h-9 items-center gap-2 rounded-[10px] bg-surface-2 px-2.5 ring-accent/50 focus-within:ring-2">
          <Search size={14} className="shrink-0 text-ink-3" />
          <input
            ref={input}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // Save, Tools and other ⌘/Ctrl shortcuts still reach the app; the ones that edit text stay here.
              if (!(e.metaKey || e.ctrlKey) || /^[acvxyz]$/i.test(e.key)) e.stopPropagation();
              if (e.key === "Enter") {
                if (draft !== query) void search(draft);
                else stepHit(e.shiftKey ? -1 : 1);
              }
              if (e.key === "Escape") set({ panel: null });
            }}
            placeholder="Search document"
            spellCheck={false}
            className="w-full bg-transparent text-[13px] outline-none placeholder:text-ink-3"
            style={{ userSelect: "text" }}
          />
        </label>
        {searching && <div className="relative mt-2 h-px overflow-hidden bg-line"><div className="absolute inset-y-0 w-1/3 animate-[sweep_1s_linear_infinite] bg-accent" style={{ transform: "translateX(-100%)" }} /></div>}
      </div>
      {query && scans && !searching ? (
        <RecognizeOffer>{hits.length ? "Some pages are pictures of text, so matches on them are missing." : "Some pages are pictures of text, which Find can’t see."}</RecognizeOffer>
      ) : null}
      <ol className="scroll-quiet flex-1 overflow-y-auto px-2 pb-4">
        {hits.slice(0, PREVIEW_LIMIT).map((h, i) => (
          <li key={i}>
            <button
              onClick={() => {
                set({ hit: i });
                viewer.scrollTo(h.page, h.quads[0][1] - 80);
              }}
              className={`flex w-full gap-2.5 rounded-[10px] px-2 py-1.5 text-left transition-colors ${i === hit ? "bg-surface-3" : "hover:bg-surface-2"}`}
            >
              <span className="tabular w-7 shrink-0 pt-px text-right text-[11px] text-ink-3">{labels?.[h.page].label}</span>
              <span className="line-clamp-2 text-[12.5px] leading-snug text-ink-2">
                {contexts[i] !== undefined ? <Mark text={contexts[i]} query={query} /> : <span className="text-ink-3">…</span>}
              </span>
            </button>
          </li>
        ))}
        {hits.length > PREVIEW_LIMIT && (
          <li className="px-2 py-2 text-[11.5px] text-ink-3">{hits.length - PREVIEW_LIMIT} more. Use Enter to step through them.</li>
        )}
      </ol>
    </div>
  );
}
