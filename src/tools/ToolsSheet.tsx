// "Tools": every everyday tool in one place, in words. A tool that needs a document asks for one.
import { closeSheet } from "../organize/Host";
import { extractPages, openCombine, openOptimize, openSplit } from "../organize/actions";
import { Sheet, sheetTitle } from "../organize/Sheet";
import { setUI } from "../markup/ui";
import { openSigning } from "../signing/state";
import { set, useStore } from "../store";
import { chooseTool } from "../ui/Dock";
import { exportText, openPictures, openTool, removePassword, withDocument } from "./actions";

type Tool = [title: string, detail: string, run: () => unknown];
const pagesPanel = () => set({ panel: "pages" });

const GROUPS: [string, Tool[]][] = [
  [
    "Pages",
    [
      ["Combine", "Several PDFs into one", openCombine],
      ["Split", "One PDF into several", () => withDocument(openSplit)],
      ["Arrange", "Reorder, rotate or delete pages", () => withDocument(pagesPanel)],
      ["Extract page", "This page as a new PDF", () => withDocument(() => extractPages())],
    ],
  ],
  [
    "Convert",
    [
      ["Pictures to PDF", "Photos and scans into one file", () => openPictures()],
      ["Pages to pictures", "PNG or JPG for each page", () => openTool("export")],
      ["Save text", "The words, as a text file", () => withDocument(exportText)],
      ["Recognize text", "Make a scan searchable", () => withDocument(() => setUI({ ocr: true }))],
    ],
  ],
  [
    "Add",
    [
      ["Page numbers", "On every page", () => openTool("numbers")],
      ["Watermark", "Text across every page", () => openTool("watermark")],
      ["Sign", "With a digital ID", () => withDocument(() => openSigning("sign"))],
      ["Compare", "What changed between versions", () => withDocument(() => import("../compare/run").then((m) => m.compareWith()))],
    ],
  ],
  [
    "Protect and shrink",
    [
      ["Reduce size", "A smaller copy", () => withDocument(openOptimize)],
      ["Add a password", "A copy only you can open", () => openTool("protect")],
      ["Remove password", "A copy that opens freely", () => withDocument(removePassword)],
      ["Redact", "Remove words for good", () => withDocument(() => chooseTool("redact"))],
    ],
  ],
];

export default function ToolsSheet() {
  const name = useStore((s) => (s.status === "ready" ? s.fileName : null));
  return (
    <Sheet label="Tools" width={560} onClose={closeSheet}>
      <h2 className={sheetTitle}>Tools</h2>
      <p className="mt-1 truncate text-[13px] text-ink-2">{name ? `For “${name}”. Nothing leaves this device.` : "Choose one, then a file. Nothing leaves this device."}</p>
      <div className="scroll-quiet -mx-2 mt-3 overflow-y-auto">
        {GROUPS.map(([title, tools]) => (
          <section key={title} className="mt-2">
            <h3 className="px-2 pb-0.5 text-[12px] font-medium text-ink-3">{title}</h3>
            <div className="grid grid-cols-2">
              {tools.map(([label, detail, run]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    closeSheet();
                    void run();
                  }}
                  className="rounded-[9px] px-2 py-1.5 text-left transition-colors hover:bg-surface-2 active:bg-surface-3"
                >
                  <span className="block text-[13.5px] text-ink">{label}</span>
                  <span className="block truncate text-[12px] text-ink-2">{detail}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Sheet>
  );
}
