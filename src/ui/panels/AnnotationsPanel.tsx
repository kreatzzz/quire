import { Highlighter, MessageSquare, PenTool, SquareX, Strikethrough, Underline, Type, Shapes } from "lucide-react";
import { useEffect, useState } from "react";
import { applyRedactions } from "../../actions";
import { engine } from "../../engine/client";
import type { AnnotInfo } from "../../engine/types";
import { set, useStore, viewer } from "../../store";
import { rgbCss } from "../../viewer/geometry";
import { PanelHeader } from "./PanelHeader";

const ICONS: Partial<Record<AnnotInfo["kind"], typeof Highlighter>> = {
  Highlight: Highlighter,
  Underline: Underline,
  StrikeOut: Strikethrough,
  Squiggly: Underline,
  Text: MessageSquare,
  Ink: PenTool,
  FreeText: Type,
  Redact: SquareX,
};

const NAMES: Partial<Record<AnnotInfo["kind"], string>> = {
  Highlight: "Highlight",
  Underline: "Underline",
  StrikeOut: "Strike-out",
  Text: "Note",
  Ink: "Drawing",
  FreeText: "Text",
  Redact: "Marked for redaction",
};

export function AnnotationsPanel() {
  const docRev = useStore((s) => s.docRev);
  const pageRev = useStore((s) => s.pageRev);
  const labels = useStore((s) => s.info?.pages);
  const [list, setList] = useState<AnnotInfo[] | null>(null);

  useEffect(() => {
    let live = true;
    engine.annotations().then((l) => live && setList(l));
    return () => {
      live = false;
    };
  }, [docRev, pageRev]);

  const redactions = list?.filter((a) => a.kind === "Redact").length ?? 0;
  const pages = [...new Set(list?.map((a) => a.page))];

  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="Comments & marks">
        <span className="tabular pr-1.5 text-[11.5px] text-ink-3">{list?.length ?? ""}</span>
      </PanelHeader>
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
      <div className="scroll-quiet flex-1 overflow-y-auto px-2 pb-4">
        {list && list.length === 0 && (
          <p className="px-2 py-6 text-center text-[12.5px] leading-relaxed text-ink-3">
            No comments yet. Select text to highlight it, or press <span className="text-ink-2">C</span> to drop a note.
          </p>
        )}
        {pages.map((p) => (
          <section key={p} className="pb-1">
            <h3 className="tabular px-2 pt-2 pb-1 text-[11px] font-medium tracking-wide text-ink-3 uppercase">Page {labels?.[p].label}</h3>
            {list!
              .filter((a) => a.page === p)
              .map((a) => {
                const Icon = ICONS[a.kind] ?? Shapes;
                return (
                  <button
                    key={a.index}
                    onClick={() => {
                      viewer.scrollTo(a.page, a.rect[1]);
                      set({ selected: { page: a.page, index: a.index }, tool: "select" });
                    }}
                    className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-surface-2"
                  >
                    <span className="mt-px grid size-5 shrink-0 place-items-center rounded-[5px]" style={{ background: a.color ? rgbCss(a.color) : "var(--surface-3)" }}>
                      <Icon size={12} strokeWidth={2} className="text-black/70" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12.5px] text-ink">{NAMES[a.kind] ?? a.kind}</span>
                      {a.contents && <span className="line-clamp-2 text-[12px] leading-snug text-ink-3">{a.contents}</span>}
                    </span>
                  </button>
                );
              })}
          </section>
        ))}
      </div>
    </div>
  );
}
