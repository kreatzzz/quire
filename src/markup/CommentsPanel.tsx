import { useEffect, useMemo, useState } from "react";
import { applyRedactions } from "../actions";
import { engine } from "../engine/client";
import type { Comment } from "../engine/markup";
import { exportXFDF, importXFDF } from "./actions";
import { setMarkupPrefs, useMarkupPrefs } from "./prefs";
import { ago, KIND_NAMES, threads, type Thread } from "./threads";
import { set, useStore, viewer } from "../store";
import { rgbCss } from "../viewer/geometry";
import { PanelHeader } from "../ui/panels/PanelHeader";

const filterSelect = "h-7 max-w-[50%] truncate rounded-[8px] bg-surface-2 px-2 text-[12px] font-medium text-ink outline-none focus:ring-2 focus:ring-accent/40";
const quiet = "text-[12px] font-medium text-accent hover:underline";

function ThreadRow({ t, onOpen }: { t: Thread; onOpen: () => void }) {
  const a = t.root;
  return (
    <button onClick={onOpen} className="flex w-full items-stretch gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-surface-2">
      {/* The annotation's own colour, as a thin bar */}
      <span className="w-[3px] shrink-0 rounded-full" style={{ background: a.color ? rgbCss(a.color) : "var(--surface-3)" }} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-1.5 text-[12.5px]">
          <span className="font-medium text-ink">{KIND_NAMES[a.kind] ?? a.kind}</span>
          {a.author ? <span className="truncate text-ink-3">{a.author}</span> : null}
          <span className="tabular ml-auto shrink-0 text-[11px] text-ink-3">{ago(a.created ?? a.modified)}</span>
        </span>
        {a.contents ? <span className="line-clamp-2 text-[12px] leading-snug text-ink-2">{a.contents}</span> : null}
        {t.status ? (
          <span className={`block text-[11.5px] ${t.status.state === "Rejected" ? "text-bad" : "text-ink-2"}`}>
            {t.status.state}
            {t.status.author ? ` by ${t.status.author}` : ""}
          </span>
        ) : null}
        {t.replies.map((r) => (
          <span key={r.obj} className="mt-0.5 line-clamp-2 border-l border-line-strong pl-2 text-[12px] leading-snug text-ink-2">
            <span className="font-medium text-ink">{r.author || "Reply"}</span> {r.contents}
          </span>
        ))}
      </span>
    </button>
  );
}

// Loaded on first open (src/ui/panels/AnnotationsPanel.tsx).
export default function CommentsPanel() {
  const docRev = useStore((s) => s.docRev);
  const pageRev = useStore((s) => s.pageRev);
  const labels = useStore((s) => s.info?.pages);
  const author = useMarkupPrefs((p) => p.author);
  const [list, setList] = useState<Comment[] | null>(null);
  const [kind, setKind] = useState("");
  const [who, setWho] = useState<string | null>(null); // null = everyone

  useEffect(() => {
    let live = true;
    engine.comments().then((l) => live && setList(l));
    return () => {
      live = false;
    };
  }, [docRev, pageRev]);

  const all = useMemo(() => (list ? threads(list) : []), [list]);
  const kinds = [...new Set(all.map((t) => t.root.kind))];
  // Anyone who wrote the comment or a reply counts as taking part.
  const authors = [...new Set(all.flatMap((t) => [t.root.author, ...t.replies.map((r) => r.author)]))].sort();
  const shown = all.filter((t) => (!kind || t.root.kind === kind) && (who === null || t.root.author === who || t.replies.some((r) => r.author === who)));
  const redactions = all.filter((t) => t.root.kind === "Redact").length;
  const pages = [...new Set(shown.map((t) => t.root.page))].sort((a, b) => a - b);

  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="Comments & marks">
        <span className="tabular pr-1.5 text-[11.5px] text-ink-3">{list ? shown.length : ""}</span>
      </PanelHeader>
      {kinds.length > 1 || authors.length > 1 ? (
        <div className="flex gap-1.5 px-4 pb-2">
          {kinds.length > 1 ? (
            <select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value)} className={filterSelect}>
              <option value="">All types</option>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {KIND_NAMES[k] ?? k}
                </option>
              ))}
            </select>
          ) : null}
          {authors.length > 1 ? (
            <select aria-label="Author" value={who ?? "\u0000"} onChange={(e) => setWho(e.target.value === "\u0000" ? null : e.target.value)} className={filterSelect}>
              <option value={"\u0000"}>Everyone</option>
              {authors.map((a) => (
                <option key={a} value={a}>
                  {a || "No name"}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      ) : null}
      {redactions > 0 && (
        <div className="mx-3 mb-2 rounded-[14px] bg-bad/[0.08] p-3">
          <p className="text-[12.5px] font-medium text-ink">
            {redactions} area{redactions > 1 ? "s" : ""} marked for redaction
          </p>
          <p className="mt-0.5 text-[11.5px] leading-snug text-ink-3">
            Applying permanently removes the text, images and drawings underneath. Save afterwards to keep the result.
          </p>
          <button
            onClick={() => void applyRedactions()}
            className="mt-2 rounded-md bg-bad px-2.5 py-1 text-[12px] font-medium text-white transition-transform hover:brightness-110 active:scale-[0.97]"
          >
            Apply redactions
          </button>
        </div>
      )}
      <div className="scroll-quiet flex-1 overflow-y-auto px-2 pb-2">
        {list && all.length === 0 && (
          <p className="px-2 py-6 text-center text-[12.5px] leading-relaxed text-ink-3">
            No comments yet. Select text to highlight it, or press <span className="text-ink-2">T</span> to drop a note.
          </p>
        )}
        {list && all.length > 0 && shown.length === 0 && <p className="px-2 py-6 text-center text-[12.5px] text-ink-3">Nothing matches these filters.</p>}
        {pages.map((p) => (
          <section key={p} className="pb-1">
            <h3 className="tabular px-2 pt-2 pb-1 text-[11px] font-medium tracking-wide text-ink-3 uppercase">Page {labels?.[p]?.label ?? p + 1}</h3>
            {shown
              .filter((t) => t.root.page === p)
              .map((t) => (
                <ThreadRow
                  key={t.root.obj}
                  t={t}
                  onOpen={() => {
                    viewer.scrollTo(t.root.page, t.root.rect[1] - 80);
                    set({ selected: { page: t.root.page, index: t.root.index }, tool: "select" });
                  }}
                />
              ))}
          </section>
        ))}
      </div>
      <footer className="flex flex-col gap-1.5 border-t border-line px-4 py-3">
        <label className="flex items-center gap-2 text-[12px] text-ink-2">
          Your name
          <input
            value={author}
            onChange={(e) => setMarkupPrefs({ author: e.target.value })}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Shown on your comments"
            className="h-7 min-w-0 flex-1 rounded-[8px] bg-surface-2 px-2 text-[12.5px] text-ink outline-none placeholder:text-ink-3 focus:ring-2 focus:ring-accent/40"
            style={{ userSelect: "text" }}
          />
        </label>
        <div className="flex gap-4">
          <button onClick={importXFDF} className={quiet}>
            Import XFDF…
          </button>
          {all.length ? (
            <button onClick={() => void exportXFDF()} className={quiet}>
              Export XFDF…
            </button>
          ) : null}
        </div>
      </footer>
    </div>
  );
}
