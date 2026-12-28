// "Combine files…": order the picked PDFs, then make one document in a new tab.
import { useState } from "react";
import { combineFiles } from "./actions";
import { addFiles, FileOrder } from "./FileOrder";
import { pickPdfs } from "./files";
import { closeSheet } from "./Host";
import { primaryButton, quietButton, Sheet, sheetButton, sheetTitle, WorkLabel } from "./Sheet";

export default function CombineSheet({ initial }: { initial: File[] }) {
  const [files, setFiles] = useState(initial);
  const [busy, setBusy] = useState(false);

  const combine = async () => {
    setBusy(true);
    if (await combineFiles(files)) closeSheet();
    setBusy(false);
  };

  return (
    <Sheet label="Combine files" width={400} onClose={closeSheet} onSubmit={() => void combine()}>
      <h2 className={sheetTitle}>Combine files</h2>
      <p className="mt-1 text-[13px] text-ink-2">Drag to set the order. The result opens in a new tab.</p>
      <FileOrder files={files} onChange={setFiles} />
      <div className="mt-5 flex items-center gap-2">
        <button
          type="button"
          onClick={async () => {
            const more = await pickPdfs(true);
            setFiles((f) => addFiles(f, more));
          }}
          className={`${sheetButton} mr-auto pl-0 text-accent`}
        >
          Add files…
        </button>
        <button type="button" onClick={closeSheet} className={quietButton}>
          Cancel
        </button>
        <button autoFocus disabled={busy || files.length < 2} className={primaryButton}>
          <WorkLabel working={busy} idle="Combine" busy="Combining…" />
        </button>
      </div>
    </Sheet>
  );
}
