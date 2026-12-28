// A compact, text-only menu of page actions. Opened by right-clicking thumbnails
// or from the Pages panel header. Portalled: blurred surfaces never nest.
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { openTools } from "../tools/actions";
import { isMac, MOD } from "../ui/IconButton";
import {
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

type Item = { label: string; hint?: string; run: () => void } | "-";

export function pageItems(pages: number[]): Item[] {
  const n = pages.length;
  const last = Math.max(...pages);
  const many = n > 1 ? ` ${n} pages` : "";
  return [
    { label: "Rotate left", hint: `${MOD}[`, run: () => void rotatePages(-90, pages) },
    { label: "Rotate right", hint: `${MOD}]`, run: () => void rotatePages(90, pages) },
    "-",
    { label: `Duplicate${many}`, run: () => void duplicatePages(pages) },
    { label: `Extract${many} to new tab`, run: () => void extractPages(pages) },
    ...(n === 1 ? [{ label: "Crop…", run: () => startCrop(pages[0]) }] : []),
    "-",
    { label: "Insert blank page", run: () => void insertBlank(last) },
    { label: "Insert pages from file…", run: () => void insertFromFile(last) },
    "-",
    { label: `Delete${many}`, hint: isMac ? "⌫" : "Del", run: () => void deletePages(pages) },
  ];
}

export const documentItems: Item[] = [
  "-",
  { label: "Combine files…", run: () => void openCombine() },
  { label: "Split document…", run: openSplit },
  { label: "Reduce file size…", run: openOptimize },
  { label: "All tools…", run: openTools },
];

export function PageMenu({ at, items, onClose }: { at: { x: number; y: number }; items: Item[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const away = (e: Event) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", onClose);
    window.addEventListener("resize", onClose);
    // Focus the menu, not its first row, so nothing looks chosen until the pointer or arrows move.
    ref.current?.focus();
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  // Keep the menu on screen; it grows from the corner nearest the pointer.
  const W = 232;
  const H = items.reduce((h, it) => h + (it === "-" ? 9 : 30), 12);
  const left = Math.min(at.x, window.innerWidth - W - 8);
  const top = at.y + H > window.innerHeight - 8 ? Math.max(8, at.y - H) : at.y;

  const onKeyDown = (e: React.KeyboardEvent) => {
    const rows = [...ref.current!.querySelectorAll<HTMLElement>("[role=menuitem]")];
    const i = rows.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      rows[(i + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length]?.focus();
    }
    e.stopPropagation();
  };

  return createPortal(
    <div
      ref={ref}
      role="menu"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      className={`glass animate-rise fixed z-50 rounded-[16px] p-1.5 outline-none ${top < at.y ? "origin-bottom-left" : "origin-top-left"}`}
      style={{ left, top, width: W }}
    >
      {items.map((it, k) =>
        it === "-" ? (
          k > 0 && <div key={k} className="mx-2.5 my-1 h-px bg-line" />
        ) : (
          <button
            key={it.label}
            role="menuitem"
            onClick={() => {
              onClose();
              it.run();
            }}
            className="flex h-[30px] w-full items-center justify-between rounded-[10px] px-2.5 text-left text-[13px] text-ink outline-none hover:bg-accent hover:text-accent-ink focus-visible:bg-accent focus-visible:text-accent-ink"
          >
            {it.label}
            {it.hint && <span className="text-[12px] opacity-60">{it.hint}</span>}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}
