import { useStore } from "../store";
import { useUI } from "./ui";

// Page overlays that never touch the document: compare changes and the words being read aloud.
export function PageMarks({ index, scale }: { index: number; scale: number }) {
  const tab = useStore((s) => s.activeTab);
  const compare = useUI((u) => (tab === null ? undefined : u.compare[tab]));
  const spoken = useUI((u) => (u.spoken?.page === index ? u.spoken.boxes : null));
  const changes = compare?.result.changes;
  const current = compare ? changes![compare.current] : undefined;
  const box = (r: number[]) => ({ left: r[0] * scale - 1, top: r[1] * scale - 1, width: (r[2] - r[0]) * scale + 2, height: (r[3] - r[1]) * scale + 2 });
  return (
    <>
      {changes?.map((c, k) =>
        c.page === index
          ? c.boxes.map((r, j) => (
              <div
                key={`c${k}-${j}`}
                className={`pointer-events-none absolute rounded-[2px] ${c.added ? "bg-ok/25 mix-blend-multiply" : "bg-bad"} ${c === current ? "ring-2 ring-accent" : ""}`}
                style={box(r)}
              />
            ))
          : null,
      )}
      {spoken?.map((r, k) => (
        <div key={`s${k}`} className="pointer-events-none absolute rounded-[3px] bg-accent/20 mix-blend-multiply transition-[left,top,width,height] duration-100" style={box(r)} />
      ))}
    </>
  );
}
