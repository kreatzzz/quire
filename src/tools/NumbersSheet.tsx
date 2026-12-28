// "Page numbers": how they read and where they go.
import { useState } from "react";
import { closeSheet } from "../organize/Host";
import { primaryButton, quietButton, Sheet, sheetField, sheetTitle } from "../organize/Sheet";
import { useStore } from "../store";
import { Segmented } from "../ui/IconButton";
import { addPageNumbers } from "./actions";
import { NumberMark, PagePreview } from "./PagePreview";
import type { NumberSpec } from "./engine";

export default function NumbersSheet() {
  const count = useStore((s) => s.info!.pageCount);
  const [spec, setSpec] = useState<NumberSpec>({ format: "n", vertical: "bottom", align: "center", start: 1, skipFirst: false });
  const patch = (p: Partial<NumberSpec>) => setSpec((s) => ({ ...s, ...p }));
  const last = spec.start + count - 1;

  return (
    <Sheet
      label="Page numbers"
      width={380}
      onClose={closeSheet}
      onSubmit={() => {
        closeSheet();
        void addPageNumbers(spec);
      }}
    >
      <h2 className={sheetTitle}>Page numbers</h2>
      <p className="mt-1 text-[13px] text-ink-2">Added to the pages themselves. You can undo it.</p>
      <PagePreview>{(_, index) => <NumberMark spec={spec} index={index} count={count} />}</PagePreview>
      <div className="mt-4 flex flex-col gap-2">
        <Segmented
          label="Style"
          value={spec.format}
          options={[
            { id: "n", label: `${spec.start}` },
            { id: "page", label: `Page ${spec.start}` },
            { id: "of", label: `${spec.start} of ${last}` },
          ]}
          onChange={(format) => patch({ format })}
        />
        <Segmented
          label="Top or bottom"
          value={spec.vertical}
          options={[
            { id: "top", label: "Top" },
            { id: "bottom", label: "Bottom" },
          ]}
          onChange={(vertical) => patch({ vertical })}
        />
        <Segmented
          label="Side"
          value={spec.align}
          options={[
            { id: "left", label: "Left" },
            { id: "center", label: "Centre" },
            { id: "right", label: "Right" },
          ]}
          onChange={(align) => patch({ align })}
        />
      </div>
      <div className="mt-3 flex items-center justify-between text-[13px] text-ink">
        <label className="flex items-center gap-2">
          Start at
          <input
            type="number"
            min={0}
            max={99999}
            value={spec.start}
            onChange={(e) => patch({ start: Math.max(0, Math.min(99999, Math.floor(Number(e.target.value)) || 0)) })}
            className={`${sheetField} tabular w-20 text-right`}
            style={{ userSelect: "text" }}
          />
        </label>
        {count > 1 && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={spec.skipFirst} onChange={(e) => patch({ skipFirst: e.target.checked })} className="size-4 accent-[var(--accent)]" />
            Not on the first page
          </label>
        )}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={closeSheet} className={quietButton}>
          Cancel
        </button>
        <button autoFocus className={primaryButton}>
          Add
        </button>
      </div>
    </Sheet>
  );
}
