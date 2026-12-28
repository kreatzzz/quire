// Every everyday tool: its icon, its name and what it runs. The Tools sheet and the home screen show it.
import { Droplet, FileDiff, FileImage, FileOutput, FileText, Files, Hash, Images, Lock, LockOpen, Merge, ScanText, Shrink, Signature, Split, SquareX, type LucideIcon } from "lucide-react";
import { extractPages, openCombine, openOptimize, openSplit } from "../organize/actions";
import { setUI } from "../markup/ui";
import { openSigning } from "../signing/state";
import { set } from "../store";
import { chooseTool } from "../ui/Dock";
import { exportText, openPictures, openTool, removePassword, withDocument } from "./actions";

export interface Tool {
  label: string;
  detail: string;
  words: string; // what else people call it
  icon: LucideIcon;
  run: () => unknown;
}

const doc = (fn: () => unknown) => () => withDocument(fn);

export const TOOLS = {
  combine: { label: "Combine", detail: "Several PDFs into one", words: "merge join add append", icon: Merge, run: openCombine },
  split: { label: "Split", detail: "One PDF into several", words: "separate divide cut ranges", icon: Split, run: doc(openSplit) },
  arrange: { label: "Arrange", detail: "Reorder, rotate or delete pages", words: "organize organise move remove turn", icon: Files, run: doc(() => set({ panel: "pages" })) },
  extract: { label: "Extract page", detail: "This page as a new PDF", words: "take copy", icon: FileOutput, run: doc(() => extractPages()) },
  pictures: { label: "Pictures to PDF", detail: "Photos and scans into one file", words: "images jpg jpeg png convert", icon: Images, run: () => openPictures() },
  export: { label: "Pages to pictures", detail: "A PNG or JPG of each page", words: "images jpeg convert export", icon: FileImage, run: () => openTool("export") },
  text: { label: "Save text", detail: "The words, as a text file", words: "txt extract convert export", icon: FileText, run: doc(exportText) },
  recognize: { label: "Recognize text", detail: "Make a scan searchable", words: "ocr recognise read", icon: ScanText, run: doc(() => setUI({ ocr: true })) },
  numbers: { label: "Page numbers", detail: "On every page", words: "numbering add footer header", icon: Hash, run: () => openTool("numbers") },
  watermark: { label: "Watermark", detail: "Text across every page", words: "draft confidential stamp add", icon: Droplet, run: () => openTool("watermark") },
  sign: { label: "Sign", detail: "With a digital ID", words: "signature certificate", icon: Signature, run: doc(() => openSigning("sign")) },
  compare: { label: "Compare", detail: "What changed between versions", words: "difference diff", icon: FileDiff, run: doc(() => import("../compare/run").then((m) => m.compareWith())) },
  reduce: { label: "Reduce size", detail: "A smaller copy", words: "compress shrink optimize optimise smaller", icon: Shrink, run: doc(openOptimize) },
  protect: { label: "Add password", detail: "A copy only you can open", words: "protect lock encrypt secure", icon: Lock, run: () => openTool("protect") },
  unprotect: { label: "Remove password", detail: "A copy that opens freely", words: "unlock decrypt unprotect", icon: LockOpen, run: doc(removePassword) },
  redact: { label: "Redact", detail: "Remove words for good", words: "black out hide censor", icon: SquareX, run: doc(() => chooseTool("redact")) },
} satisfies Record<string, Tool>;

// Every word typed has to start a word of the tool's name, description or other names.
export function matches(t: Tool, query: string): boolean {
  const words = `${t.label} ${t.detail} ${t.words}`.toLowerCase().split(/[^a-z0-9]+/);
  return query.toLowerCase().trim().split(/\s+/).every((q) => words.some((w) => w.startsWith(q)));
}

export function ToolButton({ tool: { label, detail, icon: Icon }, onClick, dim, picked }: { tool: Omit<Tool, "words" | "run">; onClick: () => void; dim?: boolean; picked?: boolean }) {
  return (
    <button
      type="button"
      title={detail}
      disabled={dim}
      onClick={onClick}
      className={`flex h-[74px] min-w-0 flex-col items-center justify-center gap-2 rounded-[14px] px-1 transition-[background-color,opacity,transform] enabled:hover:bg-surface-2 enabled:active:scale-[0.97] ${dim ? "opacity-20" : ""} ${picked ? "bg-surface-2" : ""}`}
    >
      <Icon size={22} strokeWidth={1.5} className="shrink-0 text-accent" />
      <span className="max-w-full truncate text-[12.5px] text-ink">{label}</span>
    </button>
  );
}
