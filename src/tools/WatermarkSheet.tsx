// "Watermark": a line of text across every page.
import { useState } from "react";
import { closeSheet } from "../organize/Host";
import { primaryButton, quietButton, Sheet, sheetField, sheetTitle } from "../organize/Sheet";
import { Segmented } from "../ui/IconButton";
import { addWatermark } from "./actions";
import { PagePreview, WatermarkMark } from "./PagePreview";

const STRENGTH = { light: 0.15, medium: 0.3, strong: 0.5 };
// Letters the PDF standard fonts have. Anything else would come out as "?".
const DRAWABLE = /^[\u0020-\u007e\u00a0-\u00ff\u20ac\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u2122]*$/;

export default function WatermarkSheet() {
  const [text, setText] = useState("");
  const [diagonal, setDiagonal] = useState(true);
  const [strength, setStrength] = useState<keyof typeof STRENGTH>("light");
  const drawable = DRAWABLE.test(text);
  const ok = !!text.trim() && drawable;

  return (
    <Sheet
      label="Watermark"
      onClose={closeSheet}
      onSubmit={() => {
        if (!ok) return;
        closeSheet();
        void addWatermark({ text: text.trim(), diagonal, opacity: STRENGTH[strength] });
      }}
    >
      <h2 className={sheetTitle}>Watermark</h2>
      <p className="mt-1 text-[13px] text-ink-2">Text across every page. You can undo it.</p>
      <PagePreview>{(page) => <WatermarkMark page={page} text={drawable ? text.trim() || "Confidential" : ""} diagonal={diagonal} opacity={STRENGTH[strength]} />}</PagePreview>
      <div className="mt-4 flex flex-col gap-2">
        <input autoFocus maxLength={60} value={text} onChange={(e) => setText(e.target.value)} placeholder="Confidential" aria-label="Watermark text" className={sheetField} style={{ userSelect: "text" }} />
        <Segmented
          label="Direction"
          value={diagonal ? "diagonal" : "straight"}
          options={[
            { id: "diagonal", label: "Diagonal" },
            { id: "straight", label: "Straight" },
          ]}
          onChange={(v) => setDiagonal(v === "diagonal")}
        />
        <Segmented
          label="Strength"
          value={strength}
          options={[
            { id: "light", label: "Light" },
            { id: "medium", label: "Medium" },
            { id: "strong", label: "Strong" },
          ]}
          onChange={setStrength}
        />
      </div>
      <p className="mt-3 min-h-[18px] text-[12px] text-warn-text">{!drawable && <span className="animate-fade">Watermarks can only use Latin letters for now.</span>}</p>
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" onClick={closeSheet} className={quietButton}>
          Cancel
        </button>
        <button disabled={!ok} className={primaryButton}>
          Add
        </button>
      </div>
    </Sheet>
  );
}
