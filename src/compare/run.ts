// "Compare with…": pick the older version, diff it against the open document,
// show the Compare panel. Nothing is written to either file.
import { engine } from "../engine/client";
import { get, set, toast, viewer } from "../store";
import { getUI, setUI } from "../markup/ui";
import { compare } from "./diff";

export function compareWith() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "application/pdf,.pdf";
  input.onchange = async () => {
    const file = input.files?.[0];
    const tab = get().activeTab;
    if (!file || tab === null) return;
    toast(`Comparing with “${file.name}”…`);
    try {
      const [a, b] = await Promise.all([engine.docWords(), engine.otherWords(await file.arrayBuffer())]);
      if (get().activeTab !== tab) return;
      const result = compare(a, b);
      setUI((u) => ({ compare: { ...u.compare, [tab]: { name: file.name, result, current: 0 } } }));
      set({ panel: "compare" });
      toast(result.identical ? "No text differences" : `${result.changes.length} change${result.changes.length > 1 ? "s" : ""} found`, result.identical ? "ok" : undefined);
      if (result.changes[0]) goToChange(0);
    } catch (e) {
      toast(`Couldn't compare: ${e instanceof Error ? e.message : e}`, "warn");
    }
  };
  input.click();
}

export function goToChange(i: number) {
  const tab = get().activeTab;
  const c = tab === null ? undefined : getUI().compare[tab];
  if (!c || !c.result.changes.length) return;
  const n = (i + c.result.changes.length) % c.result.changes.length;
  setUI((u) => ({ compare: { ...u.compare, [tab!]: { ...c, current: n } } }));
  const ch = c.result.changes[n];
  viewer.scrollTo(ch.page, (ch.boxes[0]?.[1] ?? 0) - 120);
}

export function endCompare() {
  const tab = get().activeTab;
  if (tab === null) return;
  setUI((u) => {
    const compare = { ...u.compare };
    delete compare[tab];
    return { compare };
  });
  if (get().panel === "compare") set({ panel: null });
}
