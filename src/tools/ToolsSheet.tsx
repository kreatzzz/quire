// "Tools": every everyday tool in one place. Typing dims the ones that don't match, so nothing moves.
import { Search } from "lucide-react";
import { useState } from "react";
import { closeSheet } from "../organize/Host";
import { Sheet, sheetTitle } from "../organize/Sheet";
import { matches, ToolButton, TOOLS as T, type Tool } from "./catalog";

const GROUPS: [string, Tool[]][] = [
  ["Pages", [T.combine, T.split, T.arrange, T.extract]],
  ["Convert", [T.pictures, T.export, T.text, T.recognize]],
  ["Add", [T.numbers, T.watermark, T.sign, T.compare]],
  ["Protect and shrink", [T.reduce, T.protect, T.unprotect, T.redact]],
];
const ALL = GROUPS.flatMap(([, tools]) => tools);

export default function ToolsSheet() {
  const [query, setQuery] = useState("");
  const found = query.trim() ? ALL.filter((t) => matches(t, query)) : null;
  // Enter runs the first match, by name before description.
  const first = found?.find((t) => t.label.toLowerCase().startsWith(query.trim().toLowerCase())) ?? found?.[0];
  const choose = (t: Tool) => {
    closeSheet();
    void t.run();
  };

  return (
    <Sheet label="Tools" width={560} onClose={closeSheet} onSubmit={() => first && choose(first)}>
      <div className="flex items-center justify-between gap-4">
        <h2 className={sheetTitle}>Tools</h2>
        <label className="flex h-8 w-[220px] min-w-0 items-center gap-2 rounded-full bg-surface-2 px-3 focus-within:ring-2 focus-within:ring-accent/50">
          <Search size={14} strokeWidth={1.75} className="shrink-0 text-ink-3" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tools"
            aria-label="Search tools"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3"
            style={{ userSelect: "text" }}
          />
        </label>
      </div>
      <div className="scroll-quiet -mx-2 mt-2 overflow-y-auto">
        {GROUPS.map(([title, tools]) => (
          <section key={title} aria-label={title} className="mt-2">
            <h3 className="px-2 pb-1 text-[12px] font-medium text-ink-3">{title}</h3>
            <div className="grid grid-cols-4 gap-1 max-[520px]:grid-cols-2">
              {tools.map((t) => (
                <ToolButton key={t.label} tool={t} dim={!!found && !found.includes(t)} picked={t === first} onClick={() => choose(t)} />
              ))}
            </div>
          </section>
        ))}
      </div>
      <p role="status" className="mt-3 min-h-[18px] truncate text-center text-[12px] text-ink-3">
        {!found ? "Your files stay on this device." : first ? `${first.label} · ${first.detail}` : "No tool matches"}
      </p>
    </Sheet>
  );
}
