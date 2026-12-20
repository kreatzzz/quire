// Command palette entries for the page organizer. They act on the selected
// thumbnails while the Pages panel is open, otherwise on the current page.
import { get } from "../store";
import type { Command } from "../ui/commands";
import { MOD } from "../ui/IconButton";
import {
  cropPages,
  deletePages,
  duplicatePages,
  extractPages,
  insertBlank,
  insertFromFile,
  openCombine,
  openOptimize,
  openSplit,
  rotatePages,
  startCrop,
} from "./actions";
import { targetPages } from "./state";

export function organizeCommands(): Command[] {
  const n = targetPages().length;
  const what = n > 1 ? `${n} selected pages` : "page";
  const all = () => Array.from({ length: get().info?.pageCount ?? 0 }, (_, i) => i);
  const group = "Pages";
  return [
    { id: "rotate-left", title: `Rotate ${what} left`, group, shortcut: `${MOD}[`, needsDoc: true, run: () => void rotatePages(-90) },
    { id: "rotate-right", title: `Rotate ${what} right`, group, shortcut: `${MOD}]`, needsDoc: true, run: () => void rotatePages(90) },
    { id: "rotate-all", title: "Rotate all pages right", group, needsDoc: true, run: () => void rotatePages(90, all()) },
    { id: "delete-pages", title: `Delete ${what}`, group, needsDoc: true, run: () => void deletePages() },
    { id: "duplicate-pages", title: `Duplicate ${what}`, group, needsDoc: true, run: () => void duplicatePages() },
    { id: "extract-pages", title: `Extract ${what} to new tab`, group, needsDoc: true, run: () => void extractPages() },
    { id: "insert-blank", title: "Insert blank page after this one", group, needsDoc: true, run: () => void insertBlank() },
    { id: "insert-file", title: "Insert pages from file…", group, needsDoc: true, run: () => void insertFromFile() },
    { id: "crop", title: "Crop page…", group, needsDoc: true, run: () => startCrop() },
    { id: "uncrop-all", title: "Remove crop from all pages", group, needsDoc: true, run: () => void cropPages(all(), null) },
    { id: "combine", title: "Combine files…", group: "File", run: () => void openCombine() },
    { id: "split", title: "Split document…", group: "File", needsDoc: true, run: openSplit },
    { id: "optimize", title: "Reduce file size…", group: "File", needsDoc: true, run: openOptimize },
  ];
}
