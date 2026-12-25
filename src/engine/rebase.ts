// A copy of the open document, made without writing the open one out.
// MuPDF can write an edited document once. After that undo brings back removed edits, and a second
// incremental save leaves out what the first wrote. So changes are put onto a fresh copy of the
// file as opened, and only the copy is written.
import * as mupdf from "mupdf";

const raw = (o: mupdf.PDFObject) => o.readRawStream();

function sameStream(a: mupdf.PDFObject, b: mupdf.PDFObject): boolean {
  const [x, y] = [raw(a), raw(b)];
  const [p, q] = [x.asUint8Array(), y.asUint8Array()];
  let i = p.length === q.length ? 0 : -1;
  while (i >= 0 && i < p.length) i = p[i] === q[i] ? i + 1 : -1;
  x.destroy();
  y.destroy();
  return i >= 0;
}

// `o`, from another document with the same object numbers, as an object of `to`.
function convert(o: mupdf.PDFObject, to: mupdf.PDFDocument): mupdf.PDFObject {
  if (o.isIndirect()) return to.newIndirect(o.asIndirect());
  if (o.isArray()) {
    const out = to.newArray();
    o.forEach((v) => void out.push(convert(v, to)));
    return out;
  }
  if (o.isDictionary()) {
    const out = to.newDictionary();
    o.forEach((v, k) => void out.put(String(k), convert(v, to)));
    return out;
  }
  if (o.isBoolean()) return to.newBoolean(o.asBoolean());
  if (o.isInteger()) return to.newInteger(o.asNumber());
  if (o.isReal()) return to.newReal(o.asNumber());
  if (o.isName()) return to.newName(o.asName());
  if (o.isString()) return to.newByteString(o.asByteString());
  return to.newNull();
}

// Every object of `from` that differs from `onto`, the same file as opened, is copied to it.
export function rebase(from: mupdf.PDFDocument, onto: mupdf.PDFDocument) {
  const before = onto.countObjects();
  const count = from.countObjects();
  while (onto.countObjects() < count) onto.createObject();
  for (let n = 1; n < count; n++) {
    const now = from.newIndirect(n).resolve();
    if (n >= before && now.isDictionary() && ["XRef", "ObjStm"].includes(now.get("Type").toString().slice(1))) continue;
    const ref = onto.newIndirect(n);
    const was = ref.resolve();
    const [a, b] = [from.newIndirect(n), ref];
    if (now.toString(true, true) === was.toString(true, true) && a.isStream() === b.isStream() && (!a.isStream() || sameStream(a, b))) continue;
    if (now.isNull()) {
      onto.deleteObject(n);
      continue;
    }
    ref.writeObject(convert(now, onto));
    if (a.isStream()) ref.writeRawStream(raw(a));
  }
  const info = from.getTrailer().get("Info");
  if (info.isIndirect()) onto.getTrailer().put("Info", onto.newIndirect(info.asIndirect()));
}
