// Read aloud with the browser's speechSynthesis. One utterance per sentence:
// short utterances keep Chrome from cutting off, let voice and speed changes
// apply quickly, and give a sentence to highlight when a voice reports no word
// boundaries. Reading continues onto the next page.
import { useSyncExternalStore } from "react";
import { engine } from "../engine/client";
import type { Word } from "../engine/markup";
import type { Rect } from "../engine/types";
import { quadBox } from "../viewer/geometry";
import { get, viewer } from "../store";
import { setUI } from "../markup/ui";

interface Reader {
  playing: boolean;
  paused: boolean;
  voice: string; // voiceURI, "" = system default
  rate: number;
}

const PREF = "quire:speech";
let st: Reader = (() => {
  try {
    const p = JSON.parse(localStorage.getItem(PREF) ?? "{}") as Partial<Reader>;
    return { playing: false, paused: false, voice: p.voice ?? "", rate: p.rate ?? 1 };
  } catch {
    return { playing: false, paused: false, voice: "", rate: 1 };
  }
})();
const listeners = new Set<() => void>();
function update(p: Partial<Reader>) {
  st = { ...st, ...p };
  if ("voice" in p || "rate" in p) localStorage.setItem(PREF, JSON.stringify({ voice: st.voice, rate: st.rate }));
  for (const l of listeners) l();
}
export function useReader<T>(sel: (r: Reader) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => sel(st),
  );
}

interface Sentence {
  text: string;
  words: { start: number; box: Rect }[];
}

const synth = () => window.speechSynthesis;
let run = 0; // bumps on stop / restart so stale callbacks do nothing
let queue: Sentence[] = [];
let at = 0;
let page = 0;
let continuous = true; // a selection reads once; a page reads on

function sentences(words: Word[]): Sentence[] {
  const out: Sentence[] = [];
  let cur: Sentence = { text: "", words: [] };
  for (const w of words) {
    if (cur.text) cur.text += " ";
    cur.words.push({ start: cur.text.length, box: w.box });
    cur.text += w.t;
    if (/[.!?…]["”’)]*$/.test(w.t) || cur.words.length > 60) {
      out.push(cur);
      cur = { text: "", words: [] };
    }
  }
  if (cur.words.length) out.push(cur);
  return out;
}

// Merge a sentence's word boxes into one box per line, for the fallback highlight.
function lines(boxes: Rect[]): Rect[] {
  const out: Rect[] = [];
  for (const b of boxes) {
    const l = out[out.length - 1];
    if (l && Math.abs(l[1] - b[1]) < (b[3] - b[1]) / 2) out[out.length - 1] = [Math.min(l[0], b[0]), Math.min(l[1], b[1]), Math.max(l[2], b[2]), Math.max(l[3], b[3])];
    else out.push([...b] as Rect);
  }
  return out;
}

function speakNext(token: number) {
  if (token !== run) return;
  const s = queue[at];
  if (!s) {
    if (continuous && page + 1 < (get().info?.pageCount ?? 0)) return void loadPage(page + 1, token);
    return stop();
  }
  const u = new SpeechSynthesisUtterance(s.text);
  u.rate = st.rate;
  const voice = synth().getVoices().find((v) => v.voiceURI === st.voice);
  if (voice) {
    u.voice = voice;
    u.lang = voice.lang;
  }
  let sawBoundary = false;
  u.onstart = () => token === run && !sawBoundary && setUI({ spoken: { page, boxes: lines(s.words.map((w) => w.box)) } });
  u.onboundary = (e) => {
    if (token !== run || e.name !== "word") return;
    sawBoundary = true;
    let w = s.words[0];
    for (const x of s.words) if (x.start <= e.charIndex) w = x;
    setUI({ spoken: { page, boxes: [w.box] } });
  };
  u.onend = () => {
    if (token !== run) return;
    at++;
    speakNext(token);
  };
  u.onerror = (e) => {
    if (token === run && e.error !== "interrupted" && e.error !== "canceled") stop();
  };
  synth().speak(u);
}

async function loadPage(i: number, token: number, filter?: Rect[]) {
  page = i;
  let words = await engine.pageWords(i);
  if (token !== run) return;
  if (filter) words = words.filter((w) => filter.some((r) => (w.box[0] + w.box[2]) / 2 >= r[0] && (w.box[0] + w.box[2]) / 2 <= r[2] && (w.box[1] + w.box[3]) / 2 >= r[1] && (w.box[1] + w.box[3]) / 2 <= r[3]));
  queue = sentences(words);
  at = 0;
  if (!filter && get().page !== i) viewer.scrollTo(i);
  speakNext(token);
}

export function start() {
  if (!("speechSynthesis" in window)) return false;
  stop();
  const token = ++run;
  const sel = get().textSel;
  continuous = !sel?.quads.length;
  update({ playing: true, paused: false });
  setUI({ reading: true });
  void loadPage(sel?.quads.length ? sel.page : get().page, token, sel?.quads.length ? sel.quads.map(quadBox) : undefined);
  return true;
}

export function togglePause() {
  if (!st.playing) return start();
  if (st.paused) synth().resume();
  else synth().pause();
  update({ paused: !st.paused });
}

export function stop() {
  run++;
  synth()?.cancel();
  update({ playing: false, paused: false });
  setUI({ spoken: null });
}

// Voice or speed changed mid-read: say the current sentence again with the new settings.
export function configure(p: Partial<Pick<Reader, "voice" | "rate">>) {
  update(p);
  if (!st.playing) return;
  const token = ++run;
  synth().cancel();
  update({ paused: false });
  speakNext(token);
}

export function close() {
  stop();
  setUI({ reading: false });
}
