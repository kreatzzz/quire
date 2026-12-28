// "Pictures to PDF": order the pictures, choose the paper, then make one document in a new tab.
import { useState } from "react";
import { addFiles, FileOrder } from "../organize/FileOrder";
import { pickPictures } from "../organize/files";
import { closeSheet } from "../organize/Host";
import { primaryButton, quietButton, Sheet, sheetButton, sheetTitle, WorkLabel } from "../organize/Sheet";
import { Segmented } from "../ui/IconButton";
import { picturesToPdf } from "./actions";
import type { PaperSize } from "./engine";

const PAPER: { id: PaperSize; label: string }[] = [
  { id: "a4", label: "A4" },
  { id: "letter", label: "Letter" },
  { id: "picture", label: "No margins" },
];

export default function PicturesSheet({ initial }: { initial: File[] }) {
  const [files, setFiles] = useState(initial);
  const [size, setSize] = useState<PaperSize>(() => (/-(US|CA)$/.test(navigator.language) ? "letter" : "a4"));
  const [busy, setBusy] = useState(false);

  const make = async () => {
    setBusy(true);
    if (await picturesToPdf(files, size)) closeSheet();
    setBusy(false);
  };

  return (
    <Sheet label="Pictures to PDF" width={400} onClose={closeSheet} onSubmit={() => void make()}>
      <h2 className={sheetTitle}>Pictures to PDF</h2>
      <p className="mt-1 text-[13px] text-ink-2">One picture per page. Drag to set the order.</p>
      <FileOrder files={files} onChange={setFiles} />
      <div className="mt-4">
        <Segmented label="Paper" value={size} options={PAPER} onChange={setSize} />
      </div>
      <div className="mt-5 flex items-center gap-2">
        <button
          type="button"
          onClick={async () => {
            const more = await pickPictures();
            setFiles((f) => addFiles(f, more));
          }}
          className={`${sheetButton} mr-auto pl-0 text-accent`}
        >
          Add pictures…
        </button>
        <button type="button" onClick={closeSheet} className={quietButton}>
          Cancel
        </button>
        <button autoFocus disabled={busy || !files.length} className={primaryButton}>
          <WorkLabel working={busy} idle="Make PDF" busy="Making…" />
        </button>
      </div>
    </Sheet>
  );
}
