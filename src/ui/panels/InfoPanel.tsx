import { Check, X } from "lucide-react";
import { parsePdfDate } from "../../engine/pdfDate";
import { useStore } from "../../store";
import { fmtDate } from "../sigStatus";
import { PanelHeader } from "./PanelHeader";

const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

// Common page sizes, in points.
const SIZES: [string, number, number][] = [
  ["A4", 595, 842],
  ["Letter", 612, 792],
  ["Legal", 612, 1008],
  ["A3", 842, 1191],
  ["A5", 420, 595],
];

function sizeName(w: number, h: number) {
  const [a, b] = [Math.min(w, h), Math.max(w, h)];
  const hit = SIZES.find(([, x, y]) => Math.abs(x - a) < 3 && Math.abs(y - b) < 3);
  const mm = `${Math.round((w / 72) * 25.4)} × ${Math.round((h / 72) * 25.4)} mm`;
  return hit ? `${hit[0]} · ${mm}` : mm;
}

const PERMS: [string, string][] = [
  ["print", "Print"],
  ["copy", "Copy text"],
  ["annotate", "Comment"],
  ["form", "Fill forms"],
  ["edit", "Edit"],
];

export function InfoPanel() {
  const info = useStore((s) => s.info)!;
  const name = useStore((s) => s.fileName);
  const page = useStore((s) => s.page);
  const m = info.meta;
  const p = info.pages[page];
  const rows: [string, string | undefined][] = [
    ["Title", m.Title],
    ["Author", m.Author],
    ["Subject", m.Subject],
    ["Keywords", m.Keywords],
    ["Created", m.Created && fmtDate(parsePdfDate(m.Created))],
    ["Modified", m.Modified && fmtDate(parsePdfDate(m.Modified))],
    ["Application", m.Creator],
    ["PDF producer", m.Producer],
    ["Format", m.Format],
    ["Encryption", m.Encryption && m.Encryption !== "None" ? m.Encryption : undefined],
    ["Pages", String(info.pageCount)],
    ["Page size", sizeName(p.width, p.height)],
    ["Revisions", info.versions > 1 ? String(info.versions) : undefined],
    ["File size", bytes(Number(m["File size"]))],
  ];

  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="Document" />
      <div className="scroll-quiet flex-1 overflow-y-auto px-4 pb-4">
        <p className="pb-3 text-[13px] font-medium break-words text-ink" style={{ userSelect: "text" }}>
          {name}
        </p>
        <dl className="grid grid-cols-[92px_1fr] gap-x-3 gap-y-2 text-[12px]" style={{ userSelect: "text" }}>
          {rows
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-ink-3">{k}</dt>
                <dd className="break-words text-ink-2">{v}</dd>
              </div>
            ))}
        </dl>
        <h3 className="pt-5 pb-2 text-[11px] font-medium tracking-wide text-ink-3 uppercase">Permissions</h3>
        <ul className="grid grid-cols-2 gap-1.5">
          {PERMS.map(([k, label]) => {
            const ok = info.permissions[k];
            return (
              <li key={k} className="flex items-center gap-1.5 text-[12px] text-ink-2">
                {ok ? <Check size={13} className="text-ok" /> : <X size={13} className="text-bad" />}
                {label}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
