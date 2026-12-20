import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { updateAnnot } from "../actions";
import { engine } from "../engine/client";
import type { Comment, ReviewState } from "../engine/markup";
import type { AnnotInfo, Rect } from "../engine/types";
import { deleteThread, reply, resizeAnnot, setStatus, styleAnnot } from "../markup/actions";
import { WidthPicker } from "../markup/MarkupMenu";
import { ago, KIND_NAMES, STATES, threads } from "../markup/threads";
import { set, useStore } from "../store";
import { INK_COLORS, MARKUP_COLORS, sameRGB } from "../ui/palette";
import { rgbCss } from "./geometry";

const STROKED = new Set(["Square", "Circle", "Line", "Ink"]);
const RESIZABLE = new Set(["Square", "Circle", "FreeText", "Stamp"]);
const SIZES = [10, 12, 14, 18, 24, 32];

export function AnnotPopover({ annot, scale }: { annot: AnnotInfo; scale: number }) {
  const [text, setText] = useState(annot.contents);
  const [draft, setDraft] = useState("");
  const [detail, setDetail] = useState<Comment[] | null>(null);
  const [resize, setResize] = useState<Rect | null>(null);
  const rev = useStore((s) => (s.pageRev[annot.page] ?? 0) + s.docRev * 100000);
  const [x0, y0, x1, y1] = resize ?? annot.rect;
  const isText = annot.kind === "FreeText";
  const colors = STROKED.has(annot.kind) || isText ? INK_COLORS : MARKUP_COLORS;
  const canColor = annot.kind !== "Redact" && annot.kind !== "Stamp";

  // Thread fields (replies, status, width, size) come from the worker.
  useEffect(() => {
    let live = true;
    engine.pageComments(annot.page).then((l) => live && setDetail(l));
    return () => {
      live = false;
    };
  }, [annot.page, rev]);
  const self = detail?.find((c) => c.index === annot.index);
  const thread = self && detail ? threads(detail).find((t) => t.root.obj === self.obj) : undefined;

  // Commit on blur and on close: removing a focused field fires no blur event.
  const latest = useRef({ text, annot });
  latest.current = { text, annot };
  const committed = useRef(annot.contents);
  const commit = () => {
    const { text, annot } = latest.current;
    if (text === committed.current) return;
    committed.current = text;
    if (annot.kind === "FreeText") void styleAnnot(annot.page, annot.index, { contents: text });
    else void updateAnnot(annot.page, annot.index, { contents: text });
  };
  useEffect(() => commit, []); // eslint-disable-line react-hooks/exhaustive-deps

  const send = () => {
    const t = draft;
    setDraft("");
    void reply(annot.page, annot.index, t);
  };

  // Bottom-right handle: drag to resize, previewed live, committed on release.
  const startResize = (e: React.PointerEvent) => {
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const [sx, sy] = [e.clientX, e.clientY];
    const r = annot.rect;
    let next: Rect = r;
    const move = (ev: PointerEvent) => {
      next = [r[0], r[1], Math.max(r[0] + 12, r[2] + (ev.clientX - sx) / scale), Math.max(r[1] + 8, r[3] + (ev.clientY - sy) / scale)];
      setResize(next);
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      setResize(null);
      if (next !== r) void resizeAnnot(annot.page, annot.index, next);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  return (
    <>
      {/* Selection outline */}
      <div
        className="pointer-events-none absolute rounded-[3px] ring-2 ring-accent ring-offset-2 ring-offset-transparent"
        style={{ left: x0 * scale, top: y0 * scale, width: (x1 - x0) * scale, height: (y1 - y0) * scale }}
      />
      {RESIZABLE.has(annot.kind) ? (
        <div
          role="slider"
          aria-label="Resize"
          aria-valuenow={Math.round(x1 - x0)}
          onPointerDown={startResize}
          className="absolute z-30 size-3 cursor-nwse-resize rounded-full border-2 border-white bg-accent shadow-[0_1px_3px_rgb(0_0_0/0.3)]"
          style={{ left: x1 * scale - 2, top: y1 * scale - 2 }}
        />
      ) : null}
      {resize ? null : (
        <div
          className="glass animate-rise absolute z-30 w-64 rounded-[16px] p-2"
          style={{ left: Math.max(0, x0 * scale), top: y1 * scale + 10 }}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Escape") set({ selected: null });
            e.stopPropagation();
          }}
        >
          <div className="flex items-center justify-between px-1 pb-1.5">
            <span className="text-[11px] font-medium tracking-wide text-ink-3 uppercase">{KIND_NAMES[annot.kind] ?? annot.kind}</span>
            <div className="flex items-center gap-1">
              {canColor &&
                colors.map((c) => (
                  <button
                    key={c.name}
                    title={c.name}
                    aria-label={c.name}
                    onClick={() => void (isText ? styleAnnot(annot.page, annot.index, { color: c.rgb }) : updateAnnot(annot.page, annot.index, { color: c.rgb }))}
                    className={`size-4 rounded-full ring-offset-1 ring-offset-surface transition-transform hover:scale-110 ${sameRGB(annot.color, c.rgb) ? "ring-2 ring-ink-2" : ""}`}
                    style={{ background: rgbCss(c.rgb) }}
                  />
                ))}
              <button
                title="Delete"
                aria-label="Delete annotation"
                onClick={() => void deleteThread(annot.page, annot.index)}
                className="ml-1 grid size-7 place-items-center rounded-md text-ink-3 hover:bg-bad/10 hover:text-bad"
              >
                <Trash2 size={14} strokeWidth={1.75} />
              </button>
            </div>
          </div>
          {STROKED.has(annot.kind) && self?.width !== undefined ? (
            <div className="flex items-center justify-between px-1 pb-1.5 text-[12px] text-ink-2">
              Line
              <WidthPicker value={self.width} onChange={(w) => void styleAnnot(annot.page, annot.index, { width: w })} />
            </div>
          ) : null}
          {isText && self?.fontSize ? (
            <div className="flex items-center justify-between px-1 pb-1.5 text-[12px] text-ink-2">
              Size
              <select
                aria-label="Text size"
                value={Math.round(self.fontSize)}
                onChange={(e) => void styleAnnot(annot.page, annot.index, { fontSize: Number(e.target.value) })}
                className="tabular h-7 rounded-[8px] bg-surface-2 px-1.5 text-[12.5px] font-medium text-ink outline-none"
              >
                {[...new Set([...SIZES, Math.round(self.fontSize)])].sort((a, b) => a - b).map((s) => (
                  <option key={s} value={s}>
                    {s} pt
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <textarea
            autoFocus={(annot.kind === "Text" && !annot.contents) || (isText && annot.contents === "Text")}
            onFocus={(e) => isText && annot.contents === "Text" && e.currentTarget.select()}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            placeholder={annot.kind === "Redact" ? "Reason (optional)" : isText ? "Text" : "Add a comment…"}
            rows={isText ? 2 : 3}
            className="block w-full resize-none rounded-lg bg-surface-2 px-2.5 py-2 text-[13px] text-ink outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-line-strong"
            style={{ userSelect: "text" }}
          />
          {annot.author && (
            <p className="px-1 pt-1.5 text-[11px] text-ink-3">
              {annot.author}
              {self?.created ? ` · ${ago(self.created)}` : ""}
            </p>
          )}
          {thread?.replies.map((r) => (
            <div key={r.obj} className="mt-1.5 border-t border-line px-1 pt-1.5">
              <p className="text-[11px] text-ink-3">
                <span className="font-medium text-ink-2">{r.author || "Reply"}</span> · {ago(r.created ?? r.modified)}
              </p>
              <p className="text-[12.5px] whitespace-pre-wrap text-ink" style={{ userSelect: "text" }}>
                {r.contents}
              </p>
            </div>
          ))}
          {annot.kind !== "Redact" ? (
            <>
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && draft.trim() && send()}
                placeholder="Reply…"
                aria-label="Reply"
                className="mt-1.5 block h-8 w-full rounded-lg bg-surface-2 px-2.5 text-[13px] text-ink outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-line-strong"
                style={{ userSelect: "text" }}
              />
              <div className="flex items-center justify-between px-1 pt-1.5 text-[11.5px]">
                <span className={thread?.status ? (thread.status.state === "Rejected" ? "text-bad" : "text-ink-2") : "text-ink-3"}>
                  {thread?.status ? `${thread.status.state}${thread.status.author ? ` by ${thread.status.author}` : ""}` : "No status"}
                </span>
                <select
                  aria-label="Set status"
                  value=""
                  onChange={(e) => void setStatus(annot.page, annot.index, e.target.value as ReviewState)}
                  className="h-6 rounded-md bg-transparent text-[11.5px] font-medium text-accent outline-none hover:bg-surface-2"
                >
                  <option value="" disabled>
                    Mark as…
                  </option>
                  {STATES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                  {thread?.status ? <option value="None">No status</option> : null}
                </select>
              </div>
            </>
          ) : null}
        </div>
      )}
    </>
  );
}
