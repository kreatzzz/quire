// Reads scanned documents in the background, starting with the page on screen and the front
// pages, where the contents are. Loaded after start-up (main.tsx); nothing waits for it.
import { documentBytes, isLocked, search } from "../actions";
import { engine } from "../engine/client";
import type { DocInfo } from "../engine/types";
import { getUI, setUI, type Recognition } from "../markup/ui";
import { get, set, subscribe, toast } from "../store";
import { LANGS, startRecognizers, type Recognizers } from "./ocr";
import { readPage } from "./page";
import { fileKey, savedPages, savePage } from "./saved";
import type { Turn } from "./words";

const [AUTO_KEY, LANG_KEY] = ["quire:auto-ocr", "quire:ocr-lang"];
const FRONT = 24; // pages that usually hold the contents and the first page numbers
const IDLE = 30_000; // then the recognisers close, to give their memory back

export const autoRead = () => localStorage.getItem(AUTO_KEY) !== "off";
export const language = () => localStorage.getItem(LANG_KEY) ?? "eng";

export function setAutoRead(on: boolean) {
  localStorage.setItem(AUTO_KEY, on ? "on" : "off");
  void start(on);
}
export async function setLanguage(code: string) {
  localStorage.setItem(LANG_KEY, code);
  run++;
  await engine.clearTextLayers();
  textGrew();
  void start(true);
}
export const readNow = () => void start(true);
export function stop() {
  run++;
  const tab = get().activeTab;
  if (tab !== null) report(tab, { state: "off" });
}

function report(tab: number, patch: Partial<Recognition>) {
  setUI((u) => ({ recognition: { ...u.recognition, [tab]: { ...(u.recognition[tab] ?? { state: "off", done: 0, total: 0 }), ...patch } } }));
}

// Find and Contents look again, and keep what they show until they have something better.
let ownRev = -1;
function textGrew() {
  set((s) => ({ textRev: (ownRev = s.textRev + 1) }));
}

let recognizers: Promise<Recognizers> | null = null;
let closing = 0;
async function useRecognizers(lang: string): Promise<Recognizers> {
  clearTimeout(closing);
  const now = await recognizers?.catch(() => null);
  if (now?.lang === lang) return now;
  now?.close();
  recognizers = startRecognizers(lang);
  recognizers.catch(() => (recognizers = null));
  return recognizers;
}
function release() {
  clearTimeout(closing);
  closing = window.setTimeout(() => {
    void recognizers?.then((r) => r.close());
    recognizers = null;
  }, IDLE);
}

let run = 0; // goes up when the document shown, its pages or its language change
const opened = new Map<number, DocInfo>(); // each tab's document as first shown
const edited = new Set<number>(); // tabs whose pages no longer match the file they came from

async function start(asked = false) {
  const token = ++run;
  const { activeTab: tab, status, info, revision } = get();
  if (tab === null || status !== "ready" || !info) return;
  if (!opened.has(tab)) opened.set(tab, info);
  if (opened.get(tab) !== info) edited.add(tab);
  const live = () => run === token && get().activeTab === tab;
  await new Promise((r) => setTimeout(r, asked ? 0 : 300)); // the first page draws before this
  if (!live()) return;

  // Most documents have no scans: look at the first pages and a spread of the others.
  const count = info.pageCount;
  const step = Math.max(1, Math.floor(count / 24));
  const sample = new Set([...Array(Math.min(8, count)).keys(), ...Array.from({ length: Math.ceil(count / step) }, (_, k) => k * step)]);
  let scan = asked;
  for (const i of sample) {
    if (scan) break;
    scan = (await engine.scannedPages(i, 1)).length > 0;
    if (!live()) return;
  }
  if (!scan) return void (getUI().recognition[tab] && report(tab, { state: "done" }));

  const lang = language();
  const pending = new Set(Array(count).keys());
  // Text from a password-protected file isn't kept on disk.
  const bytes = edited.has(tab) || revision || isLocked() ? null : documentBytes();
  const key = bytes ? await fileKey(bytes, lang).catch(() => null) : null;
  const saved = key ? await savedPages(key) : [];
  if (!live()) return;
  for (const [i, text] of saved) if (pending.delete(i) && i < count) await engine.addTextLayer(i, text.words, text.matrix);
  if (!live()) return;
  if (saved.length) textGrew();
  if (!pending.size) return report(tab, { state: "done" });
  if (!asked && !autoRead()) return report(tab, { state: "off" });

  report(tab, { state: "starting", done: count - pending.size, total: count });
  let all: Recognizers["all"];
  try {
    ({ all } = await useRecognizers(lang));
  } catch (e) {
    console.warn("Text recognition couldn't start", e);
    if (live()) report(tab, { state: "off" });
    return toast(lang === "eng" ? "Couldn't start text recognition" : `Couldn't download ${LANGS.find((l) => l.code === lang)?.name ?? lang}`, "warn");
  }
  if (!live()) return release();
  report(tab, { state: "reading" });

  const next = () => {
    const { page } = get();
    const first = [page, page + 1].find((i) => pending.has(i));
    const list = first === undefined ? [...pending] : [];
    const i = first ?? (list[0] < FRONT ? list[0] : (list.find((p) => p > page) ?? list[0]));
    pending.delete(i);
    return i as number | undefined;
  };
  let turn: Turn = 0;
  let read = 0;
  let look = Math.min(8, pending.size); // when Contents looks again, ever less often
  await Promise.all(
    all.map(async (recognize) => {
      for (let i = next(); i !== undefined && live(); i = next()) {
        const at = i;
        try {
          const [picture] = await engine.scannedPages(at, 1);
          if (!live()) return;
          if (picture !== undefined) {
            const text = await readPage(recognize, (scale, t) => (live() ? engine.ocrImage(at, scale, t) : Promise.reject(new Error("stopped"))), info.pages[at], turn);
            if (key) void savePage(key, at, text);
            if (!live()) return;
            if (text.words.length) turn = text.turn;
            await engine.addTextLayer(at, text.words, text.matrix);
          }
        } catch (e) {
          if (!live()) return;
          console.warn(`Page ${at + 1} couldn't be read`, e);
        }
        if (!live()) return;
        read++;
        report(tab, { done: count - pending.size });
        if (read >= look) {
          look = Math.ceil(read * 1.5);
          textGrew();
        }
      }
    }),
  );
  release();
  if (!live()) return;
  textGrew();
  report(tab, { state: "done", done: count });
  // A search made meanwhile missed the pages read after it.
  set({ scans: null });
  if (get().query) void search(get().query, false);
}

let shown: unknown[] = [];
function watch() {
  const { activeTab, status, info, textRev, tabs } = get();
  const now = [activeTab, status, info, textRev === ownRev ? shown[3] : textRev];
  if (now.every((v, i) => v === shown[i])) return;
  // The text changed under us (redaction, undo): what was saved for the file no longer fits.
  if (now.slice(0, 3).every((v, i) => v === shown[i]) && activeTab !== null) edited.add(activeTab);
  shown = now;
  for (const tab of opened.keys()) if (!tabs.some((t) => t.id === tab)) opened.delete(tab), edited.delete(tab);
  void start();
}
subscribe(watch);
watch();
