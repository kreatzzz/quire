// "Pages to pictures": which pages, which format, how sharp.
import { useRef, useState } from "react";
import { closeSheet } from "../organize/Host";
import { primaryButton, quietButton, Sheet, sheetField, sheetTitle, WorkLabel } from "../organize/Sheet";
import { parseRanges } from "../organize/ranges";
import { targetPages } from "../organize/state";
import { useStore } from "../store";
import { Segmented } from "../ui/IconButton";
import { exportPictures } from "./actions";
import type { PictureFormat } from "./engine";

type Which = "all" | "these" | "ranges";

export default function ExportSheet() {
  const count = useStore((s) => s.info!.pageCount);
  const [these] = useState(targetPages);
  const [which, setWhich] = useState<Which>("all");
  const [ranges, setRanges] = useState("");
  const [format, setFormat] = useState<PictureFormat>("png");
  const [dpi, setDpi] = useState<"150" | "300">("150");
  const [done, setDone] = useState<number | null>(null);
  const live = useRef(true);

  const parsed = which === "ranges" ? parseRanges(ranges, count) : null;
  const problem = typeof parsed === "string" ? parsed : null;
  const pages =
    which === "all" ? Array.from({ length: count }, (_, i) => i) : which === "these" ? these : Array.isArray(parsed) ? [...new Set(parsed.flatMap((p) => p.pages))].sort((a, b) => a - b) : [];

  const close = () => {
    live.current = false; // stops after the picture being made
    closeSheet();
  };
  const save = async () => {
    if (problem || done !== null) return;
    setDone(0);
    const ok = await exportPictures(pages, Number(dpi), format, (n) => {
      setDone(n);
      return live.current;
    });
    if (ok && live.current) closeSheet();
    setDone(null);
  };

  return (
    <Sheet label="Pages to pictures" width={380} onClose={close} onSubmit={() => void save()}>
      <h2 className={sheetTitle}>Pages to pictures</h2>
      <p className="mt-1 text-[13px] text-ink-2">Save each page as a picture.</p>
      <div data-parts className="mt-4 flex flex-col gap-2">
        <Segmented
          label="Pages"
          value={which}
          options={[
            { id: "all", label: "All pages" },
            { id: "these", label: these.length > 1 ? `${these.length} selected` : "This page" },
            { id: "ranges", label: "Ranges" },
          ]}
          onChange={setWhich}
        />
        {which === "ranges" && (
          <input autoFocus value={ranges} onChange={(e) => setRanges(e.target.value)} placeholder="1-3, 7" aria-label="Page ranges" className={sheetField} style={{ userSelect: "text" }} />
        )}
        <Segmented
          label="Format"
          value={format}
          options={[
            { id: "png", label: "PNG" },
            { id: "jpg", label: "JPG" },
          ]}
          onChange={setFormat}
        />
        <Segmented
          label="Sharpness"
          value={dpi}
          options={[
            { id: "150", label: "For screens" },
            { id: "300", label: "For printing" },
          ]}
          onChange={setDpi}
        />
      </div>
      <p role="status" className={`mt-3 min-h-[18px] text-[12px] ${problem ? "text-warn-text" : "text-ink-3"}`}>
        <span key={problem ? "problem" : done !== null ? "saving" : "note"} className="animate-fade">
          {problem ?? (done !== null ? `Saved ${done} of ${pages.length}…` : pages.length === 1 ? "Makes 1 picture" : `Makes ${pages.length} pictures in a folder you choose`)}
        </span>
      </p>
      {done !== null && pages.length > 1 && (
        <div role="progressbar" aria-label="Pictures saved" aria-valuemax={pages.length} aria-valuenow={done} className="mt-2 h-[3px] shrink-0 overflow-hidden rounded-full bg-surface-3">
          <div className="h-full origin-left rounded-full bg-accent transition-transform duration-300" style={{ transform: `scaleX(${done / pages.length})` }} />
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={close} className={quietButton}>
          <WorkLabel working={done !== null} idle="Cancel" busy="Stop" />
        </button>
        <button disabled={done !== null || !!problem} className={primaryButton}>
          <WorkLabel working={done !== null} idle="Save…" busy="Saving…" />
        </button>
      </div>
    </Sheet>
  );
}
