// Edits must never be lost quietly: what counts as unsaved, what signing includes, and copies of
// password-protected files. `bun scripts/save-check.ts`
import { readFileSync } from "node:fs";
import * as mupdf from "mupdf";

type Msg = { id: number; ok: boolean; value?: unknown; error?: string };
const replies = new Map<number, (m: Msg) => void>();
const g = globalThis as unknown as Record<string, unknown>;
g.self = { postMessage: (m: Msg) => replies.get(m.id)?.(m), onmessage: null };
g.ImageBitmap = class {};
await import("../src/engine/worker.ts");
const self = g.self as { onmessage: (e: { data: unknown }) => Promise<void> };
let id = 0;
const call = <T>(method: string, ...args: unknown[]) =>
  new Promise<T>((resolve, reject) => {
    const n = ++id;
    replies.set(n, (m) => (m.ok ? resolve(m.value as T) : reject(new Error(m.error))));
    void self.onmessage({ data: { id: n, method, args } });
  });
const ab = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

let failed = 0;
const check = (label: string, ok: boolean) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}`);
  if (!ok) failed++;
};
const dirty = async () => (await call<{ dirty: boolean }>("history")).dirty;
const note = (text: string) => call("addNote", 0, [300, 300], text, "Tester");
const notes = (b: Uint8Array) => {
  const d = new mupdf.PDFDocument(b);
  const n = d.loadPage(0).getAnnotations().filter((a) => a.getType() === "Text").length;
  d.destroy();
  return n;
};
const sample = ab(readFileSync("fixtures/out/sample.pdf"));

await call("open", sample.slice(0));
check("a document just opened is unedited", !(await dirty()));
await note("one");
check("a note is an edit", await dirty());
await call("undo");
check("undoing the only edit leaves nothing to save", !(await dirty()));
await call("redo");
await note("two");
await call("save", false); // printing makes a copy the same way
check("printing doesn't count as saving", await dirty());
await call("undo");
check("still unsaved after printing and undoing one of two edits", await dirty());
await call("save", true);
check("a flattened copy doesn't count as saving", await dirty());
await note("three");
const saved = await call<Uint8Array>("save", false);
await call("markSaved");
check("saving counts", !(await dirty()));
check("the saved file has both notes", notes(saved) === 2);
await call("undo");
check("undoing past the save is unsaved", await dirty());
await call("redo");
check("redoing back to it is saved", !(await dirty()));
await call("undo");
await note("instead");
check("a different edit after undoing is unsaved", await dirty());

await call("open", sample.slice(0), undefined, true);
check("new bytes from signing start unsaved", await dirty());
await note("x");
await call("undo");
check("and stay unsaved after undoing", await dirty());

// Signing after printing must cover the edits.
await call("open", sample.slice(0));
await note("signed over");
await call("save", false);
const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
const cert = await call<string>("createCertificate", pair.publicKey, pair.privateKey, { name: "Ada" });
const { tbs } = await call<{ tbs: Uint8Array }>("signPrepare", { chain: [cert], keyAlg: "EC", name: "Ada" });
const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, tbs as Uint8Array<ArrayBuffer>));
check("a signature made after printing includes the edits", notes(await call<Uint8Array>("signFinish", signature)) === 1);

// Password-protected: copies stay readable, and stay protected.
const plain = new mupdf.PDFDocument(new Uint8Array(sample.slice(0)));
const locked = plain.saveToBuffer("encrypt=aes-256,user-password=sesame,owner-password=sesame").asUint8Array().slice();
const length = (b: Uint8Array) => {
  const d = new mupdf.PDFDocument(b);
  const needs = d.needsPassword();
  d.authenticatePassword("sesame");
  const n = d.loadPage(0).toStructuredText().asText().trim().length;
  d.destroy();
  return { needs, n };
};
check("the file asks for its password", (await call<{ kind: string }>("open", ab(locked))).kind === "password");
await call("authenticate", "wrong");
await call("authenticate", "sesame");
await note("locked");
const want = length(locked).n;
for (const [what, data] of [
  ["flattened", await call<Uint8Array>("save", true)],
  ["saved", await call<Uint8Array>("save", false)],
  ["reduced", (await call<{ data: Uint8Array }>("optimize")).data],
] as const) {
  const { needs, n } = length(data);
  check(`a ${what} copy keeps its text (${n} of ${want}) and password`, n >= want && want > 0 && needs);
}
// Redacted content must be gone from the file itself, however often it is saved.
await call("open", sample.slice(0));
await note("before");
await call("save", false);
const words = (await call<string>("pageText", 0)).trim();
await call("addRedactRect", 0, [0, 0, 2000, 2000]);
const redactions = async () => (await call<{ kind: string }[]>("comments")).filter((c) => c.kind === "Redact").length;
const marked = await redactions();
await call("applyRedactions");
check("applied redactions leave the list of marks", marked === 1 && (await redactions()) === 0);
for (const time of ["first", "second"]) {
  const out = await call<Uint8Array>("save", false);
  const d = new mupdf.PDFDocument(out);
  const text = d.loadPage(0).toStructuredText().asText().trim();
  const appended = Buffer.from(out).subarray(0, sample.byteLength).equals(Buffer.from(sample));
  check(`redacted text is gone from the ${time} saved file`, words.length > 0 && !text && !appended);
  d.destroy();
}

// Pages moved and removed.
await call("open", ab(readFileSync("fixtures/out/long.pdf")));
const total = (await call<{ info: { pageCount: number } }>("deletePages", [0, 2])).info.pageCount;
await call("save", false);
await call("rotatePages", [0], 90);
const paged = new mupdf.PDFDocument(await call<Uint8Array>("save", false));
check(`removed and turned pages are saved (${paged.countPages()} pages)`, paged.countPages() === total && !paged.wasRepaired() && String(paged.findPage(0).getInheritable("Rotate")) === "90");

// Any order of edits, undos, prints and saves, against a plain list of what should be there:
// the page and every file written have exactly those marks, files open without repair, and
// signed bytes and signatures stay as they were.
let seed = 7;
const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
const marks = (d: mupdf.PDFDocument) => {
  const all = d.loadPage(0).getAnnotations();
  return [...all.filter((a) => a.getType() === "Text").map((a) => a.getContents()), ...all.filter((a) => a.getType() === "Ink").map(() => "ink")].sort().join();
};
for (const name of ["sample", "signed", "two-signatures", "quire-signed", "scanned"]) {
  const file = readFileSync(`fixtures/out/${name}.pdf`);
  let bad = "";
  for (let round = 0; round < 10 && !bad; round++) {
    await call("open", ab(file));
    const did: string[] = [];
    let steps: string[] = [];
    let at = 0;
    for (let step = 0; step < 16 && !bad; step++) {
      const what = ["note", "note", "undo", "undo", "redo", "save", "save", "flatten", "ink"][random(9)];
      did.push(what);
      if (what === "note" || what === "ink") {
        const text = what === "ink" ? "ink" : `n${step}`;
        if (what === "note") await note(text);
        else await call("addInk", 0, [[[100, 400], [150, 420]]], [0, 0, 0.5], 1.5);
        steps = [...steps.slice(0, at++), text];
      } else if (what === "undo") {
        await call("undo");
        at = Math.max(0, at - 1);
      } else if (what === "redo") {
        await call("redo");
        at = Math.min(steps.length, at + 1);
      } else if (what === "flatten") await call("save", true);
      const want = steps.slice(0, at).sort().join();
      const shown = (await call<{ kind: string; contents: string }[]>("annotations")).filter((a) => ["Text", "Note", "Ink"].includes(a.kind)).length;
      if (shown !== at) bad = `${shown} marks on the page, expected ${at}`;
      if (what !== "save") continue;
      const out = await call<Uint8Array>("save", false);
      const d = new mupdf.PDFDocument(out);
      if (d.wasRepaired()) bad ||= "damaged file";
      if (marks(d) !== want) bad ||= `file has [${marks(d)}], expected [${want}]`;
      if (/sign/.test(name) && !file.equals(out.subarray(0, file.length))) bad ||= "signed bytes changed";
      d.destroy();
    }
    if (/sign/.test(name) && !bad) {
      await note("last");
      await call("open", ab(await call<Uint8Array>("save", false)));
      const sigs = await call<{ integrity: string }[]>("signatures", []);
      if (!sigs.length || sigs.some((s) => s.integrity !== "intact")) bad = `signatures: ${sigs.map((s) => s.integrity)}`;
    }
    if (bad) bad += ` after ${did.join(", ")}`;
  }
  check(`${name}: random edits, undos and saves${bad ? `: ${bad}` : ""}`, !bad);
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
