import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { deleteAnnot, updateAnnot } from "../actions";
import type { AnnotInfo } from "../engine/types";
import { set } from "../store";
import { INK_COLORS, MARKUP_COLORS, sameRGB } from "../ui/palette";
import { rgbCss } from "./geometry";

const LABEL: Record<string, string> = {
  Highlight: "Highlight",
  Underline: "Underline",
  StrikeOut: "Strike-out",
  Squiggly: "Squiggle",
  Text: "Note",
  Ink: "Drawing",
  FreeText: "Text box",
  Redact: "Redaction mark",
  Square: "Rectangle",
  Circle: "Ellipse",
  Line: "Line",
  Stamp: "Stamp",
};

export function AnnotPopover({ annot, scale }: { annot: AnnotInfo; scale: number }) {
  const [text, setText] = useState(annot.contents);
  const [x0, y0, x1, y1] = annot.rect;
  const colors = annot.kind === "Ink" ? INK_COLORS : MARKUP_COLORS;
  const canColor = annot.kind !== "Redact" && annot.kind !== "Stamp";

  // Commit on blur and on close: removing a focused field fires no blur event.
  const latest = useRef({ text, annot });
  latest.current = { text, annot };
  const committed = useRef(annot.contents);
  const commit = () => {
    const { text, annot } = latest.current;
    if (text === committed.current) return;
    committed.current = text;
    void updateAnnot(annot.page, annot.index, { contents: text });
  };
  useEffect(() => commit, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {/* Selection outline */}
      <div
        className="pointer-events-none absolute rounded-[3px] ring-2 ring-accent ring-offset-2 ring-offset-transparent"
        style={{ left: x0 * scale, top: y0 * scale, width: (x1 - x0) * scale, height: (y1 - y0) * scale }}
      />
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
          <span className="text-[11px] font-medium tracking-wide text-ink-3 uppercase">{LABEL[annot.kind] ?? annot.kind}</span>
          <div className="flex items-center gap-1">
            {canColor &&
              colors.map((c) => (
                <button
                  key={c.name}
                  title={c.name}
                  aria-label={c.name}
                  onClick={() => void updateAnnot(annot.page, annot.index, { color: c.rgb })}
                  className={`size-4 rounded-full ring-offset-1 ring-offset-surface transition-transform hover:scale-110 ${sameRGB(annot.color, c.rgb) ? "ring-2 ring-ink-2" : ""}`}
                  style={{ background: rgbCss(c.rgb) }}
                />
              ))}
            <button
              title="Delete"
              aria-label="Delete annotation"
              onClick={() => void deleteAnnot(annot.page, annot.index)}
              className="ml-1 grid size-7 place-items-center rounded-md text-ink-3 hover:bg-bad/10 hover:text-bad"
            >
              <Trash2 size={14} strokeWidth={1.75} />
            </button>
          </div>
        </div>
        <textarea
          autoFocus={annot.kind === "Text" && !annot.contents}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          placeholder={annot.kind === "Redact" ? "Reason (optional)" : "Add a comment…"}
          rows={3}
          className="block w-full resize-none rounded-lg bg-surface-2 px-2.5 py-2 text-[13px] text-ink outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-line-strong"
          style={{ userSelect: "text" }}
        />
        {annot.author && <p className="px-1 pt-1.5 text-[11px] text-ink-3">{annot.author}</p>}
      </div>
    </>
  );
}
