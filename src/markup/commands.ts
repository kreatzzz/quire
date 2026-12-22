import type { Command } from "../ui/commands";
import { chooseTool } from "../ui/Dock";
import { setMarkupPrefs } from "./prefs";
import { STAMPS } from "./stamps";
import { getUI, setUI } from "./ui";
import { readAloud } from "./Host";
import { exportXFDF, importXFDF } from "./actions";

// Palette entries for markup, comments, OCR, compare and read aloud. Heavy code loads on run.
export function markupCommands(): Command[] {
  const reading = getUI().reading;
  return [
    ...STAMPS.map((s) => ({
      id: `stamp-${s.id}`,
      title: `Stamp: ${s.title}${s.id === "reviewed" ? " (date and name)" : ""}`,
      group: "Tools",
      needsDoc: true,
      run: () => {
        setMarkupPrefs({ stamp: s.id });
        chooseTool("stamp");
      },
    })),
    { id: "xfdf-export", title: "Export comments (XFDF)…", group: "File", needsDoc: true, run: () => void exportXFDF() },
    { id: "xfdf-import", title: "Import comments (XFDF)…", group: "File", needsDoc: true, run: importXFDF },
    { id: "ocr", title: "Recognize text…", group: "Edit", needsDoc: true, run: () => setUI({ ocr: "page" }) },
    { id: "compare", title: "Compare with…", group: "File", needsDoc: true, run: () => void import("../compare/run").then((m) => m.compareWith()) },
    {
      id: "read-aloud",
      title: reading ? "Pause or resume reading" : "Read aloud (page or selection)",
      group: "View",
      shortcut: "Alt+R",
      needsDoc: true,
      run: () => (reading ? void import("../speech/reader").then((r) => r.togglePause()) : void readAloud()),
    },
    ...(reading ? [{ id: "stop-reading", title: "Stop reading", group: "View", run: () => void import("../speech/reader").then((r) => r.close()) }] : []),
  ];
}
