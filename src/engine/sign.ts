// PAdES signing (baseline B-B, optionally B-T). MuPDF.js has no signing API,
// so this builds the signature itself:
//   1. add the signature dictionary, field, widget and appearance to a copy of
//      the document and save it as an incremental update, with a zero-filled
//      /Contents placeholder and a dummy /ByteRange;
//   2. patch /ByteRange to cover everything except /Contents and hash it;
//   3. hand the signed attributes to the Signer (on the main thread, where the
//      private key or a future smart-card bridge lives);
//   4. assemble the CMS SignedData (ETSI.CAdES.detached, signing-certificate-v2),
//      optionally timestamp it (RFC 3161), and write it into the placeholder.
// Earlier revisions are never touched, so existing signatures stay valid.

import * as asn1js from "asn1js";
import * as mupdf from "mupdf";
import * as pkijs from "pkijs";
import { netFetch } from "./net";
import { ab, fromBase64, OID, parseCert } from "./pki";
import type { Point, SignSpec } from "./types";

interface Prepared {
  out: Uint8Array;
  start: number; // offset of '<' of /Contents
  end: number; // offset just after '>'
  signerInfo: pkijs.SignerInfo;
  certs: pkijs.Certificate[];
  tsaUrl?: string;
}

let prepared: Prepared | null = null;

const enc = new TextEncoder();
const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

// PDF date with the local offset: D:20261220103000+01'00'
function pdfDate(d = new Date()): string {
  const p = (n: number) => String(Math.abs(n)).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  return `D:${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${off >= 0 ? "+" : "-"}${p(Math.trunc(off / 60))}'${p(off % 60)}'`;
}

function humanDate(d = new Date()): string {
  const p = (n: number) => String(Math.abs(n)).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())} ${off >= 0 ? "+" : "-"}${p(Math.trunc(off / 60))}:${p(off % 60)}`;
}

// WinAnsi-ish literal string for the base-14 Helvetica.
const pdfText = (s: string) => "(" + s.replace(/[^\x20-\x7e\xa0-\xff]/g, "?").replace(/[\\()]/g, (m) => "\\" + m) + ")";

function findField(doc: mupdf.PDFDocument, name: string): mupdf.PDFObject | null {
  const full = (f: mupdf.PDFObject) => {
    const parts: string[] = [];
    for (let cur = f, i = 0; i < 12 && !cur.isNull(); i++, cur = cur.get("Parent")) {
      const t = cur.get("T");
      if (t.isString()) parts.unshift(t.asString());
    }
    return parts.join(".");
  };
  let hit: mupdf.PDFObject | null = null;
  const walk = (arr: mupdf.PDFObject, depth: number) => {
    for (let i = 0; arr.isArray() && i < arr.length && !hit && depth < 12; i++) {
      const f = arr.get(i);
      if (f.get("FT").isName() && f.get("FT").asName() === "Sig" && full(f) === name) hit = f;
      else walk(f.get("Kids"), depth + 1);
    }
  };
  walk(doc.getTrailer().get("Root", "AcroForm", "Fields"), 0);
  return hit;
}

function fieldNames(doc: mupdf.PDFDocument): Set<string> {
  const names = new Set<string>();
  const walk = (arr: mupdf.PDFObject, depth: number) => {
    for (let i = 0; arr.isArray() && i < arr.length && depth < 12; i++) {
      const t = arr.get(i).get("T");
      if (t.isString()) names.add(t.asString());
      walk(arr.get(i).get("Kids"), depth + 1);
    }
  };
  walk(doc.getTrailer().get("Root", "AcroForm", "Fields"), 0);
  return names;
}

function hasSignedField(doc: mupdf.PDFDocument): boolean {
  let found = false;
  const walk = (arr: mupdf.PDFObject, depth: number) => {
    for (let i = 0; arr.isArray() && i < arr.length && depth < 12; i++) {
      const f = arr.get(i);
      if (f.get("V").isDictionary() && f.get("V").get("ByteRange").isArray()) found = true;
      walk(f.get("Kids"), depth + 1);
    }
  };
  walk(doc.getTrailer().get("Root", "AcroForm", "Fields"), 0);
  return found;
}

// Text lines and optional ink, laid out in a w × h box (PDF units, y up).
function appearance(w: number, h: number, spec: SignSpec, font: mupdf.Font): string {
  const pad = Math.min(4, w * 0.04, h * 0.08);
  const ops: string[] = [];
  let tx = pad;
  let tw = w - pad * 2;
  const th = h - pad * 2;

  if (spec.ink) {
    // Ink on the left when the box is wide, otherwise above the text.
    const side = w > h * 1.8;
    const [rx, ry, rw, rh] = side ? [pad, pad, w * 0.45 - pad, th] : [pad, h * 0.45, tw, h * 0.55 - pad];
    const s = Math.min(rw, rh / spec.ink.aspect);
    const ox = rx + (rw - s) / 2;
    const oy = ry + rh - (rh - s * spec.ink.aspect) / 2;
    ops.push("q 0.08 0.12 0.32 RG 1 J 1 j", `${Math.max(0.8, s / 110).toFixed(2)} w`);
    for (const stroke of spec.ink.strokes) {
      stroke.forEach(([x, y]: Point, i) => ops.push(`${(ox + x * s).toFixed(2)} ${(oy - y * s).toFixed(2)} ${i ? "l" : "m"}`));
      ops.push("S");
    }
    ops.push("Q");
    if (side) {
      tx = w * 0.45 + pad;
      tw = w - tx - pad;
    }
  }
  const textH = spec.ink && w <= h * 1.8 ? h * 0.45 - pad : th;

  const lines: [string, number][] = [[spec.name, 1], ["Digitally signed", 0.7], [humanDate(), 0.7]];
  if (spec.reason) lines.push([`Reason: ${spec.reason}`, 0.7]);
  if (spec.location) lines.push([`Location: ${spec.location}`, 0.7]);

  // One size from the height; a line too wide for the box shrinks on its own.
  const width = (s: string) => [...s].reduce((sum, ch) => sum + font.advanceGlyph(font.encodeCharacter(ch)), 0);
  const base = Math.min(16, textH / lines.reduce((sum, [, k]) => sum + k * 1.2, 0));
  ops.push("BT 0.11 0.11 0.12 rg");
  let y = pad + textH;
  for (const [text, k] of lines) {
    const size = Math.max(2, Math.min(base * k, tw / Math.max(1e-3, width(text))));
    y -= base * k * 1.2;
    ops.push(`/Helv ${size.toFixed(2)} Tf 1 0 0 1 ${tx.toFixed(2)} ${(y + base * k * 0.25).toFixed(2)} Tm ${pdfText(text)} Tj`);
  }
  ops.push("ET");
  return ops.join("\n");
}

const attr = (type: string, value: asn1js.BaseBlock) => new pkijs.Attribute({ type, values: [value] });

// SigningCertificateV2 ::= SEQUENCE { certs SEQUENCE OF ESSCertIDv2 }
// ESSCertIDv2 ::= SEQUENCE { certHash OCTET STRING, issuerSerial IssuerSerial }  (hashAlgorithm defaults to SHA-256)
async function signingCertV2(cert: pkijs.Certificate): Promise<asn1js.Sequence> {
  const hash = await crypto.subtle.digest("SHA-256", cert.toSchema(true).toBER(false));
  const issuerSerial = new asn1js.Sequence({
    value: [
      new asn1js.Sequence({ value: [new asn1js.Constructed({ idBlock: { tagClass: 3, tagNumber: 4 }, value: [cert.issuer.toSchema()] })] }),
      cert.serialNumber,
    ],
  });
  return new asn1js.Sequence({ value: [new asn1js.Sequence({ value: [new asn1js.Sequence({ value: [new asn1js.OctetString({ valueHex: hash }), issuerSerial] })] })] });
}

// DER sorts SET OF by encoding; OpenSSL re-encodes, so sign the sorted form.
function sortedAttrs(list: pkijs.Attribute[]): pkijs.Attribute[] {
  const encs = list.map((a) => ({ a, e: new Uint8Array(a.toSchema().toBER(false)) }));
  encs.sort((x, y) => {
    for (let i = 0; i < Math.min(x.e.length, y.e.length); i++) if (x.e[i] !== y.e[i]) return x.e[i] - y.e[i];
    return x.e.length - y.e.length;
  });
  return encs.map((x) => x.a);
}

export async function prepare(base: Uint8Array, spec: SignSpec): Promise<{ tbs: Uint8Array }> {
  prepared = null;
  const certs = spec.chain.map((b) => parseCert(fromBase64(b)));
  if (!certs.length || certs.some((c) => !c)) throw new Error("The digital ID's certificate can't be read.");
  const leaf = certs[0]!;

  const doc = new mupdf.PDFDocument(base);
  try {
    if (!doc.canBeSavedIncrementally()) throw new Error("This document is damaged and can't be signed without rewriting it.");
    if (spec.certify && hasSignedField(doc)) throw new Error("Only the first signature can certify a document.");

    // 1. Signature dictionary with placeholders.
    const reserve = 8192 + spec.chain.reduce((n, c) => n + c.length, 0) + (spec.tsaUrl ? 12000 : 0);
    const v = doc.newDictionary();
    v.put("Type", doc.newName("Sig"));
    v.put("Filter", doc.newName("Adobe.PPKLite"));
    v.put("SubFilter", doc.newName("ETSI.CAdES.detached"));
    const br = doc.newArray();
    for (const n of [0, 9999999999, 9999999999, 9999999999]) br.push(n);
    v.put("ByteRange", br);
    v.put("Contents", doc.newByteString(new Uint8Array(reserve)));
    v.put("M", doc.newString(pdfDate()));
    v.put("Name", doc.newString(spec.name));
    if (spec.reason) v.put("Reason", doc.newString(spec.reason));
    if (spec.location) v.put("Location", doc.newString(spec.location));
    if (spec.contact) v.put("ContactInfo", doc.newString(spec.contact));
    const app = doc.newDictionary();
    app.put("Name", doc.newName("Quire"));
    const build = doc.newDictionary();
    build.put("App", app);
    v.put("Prop_Build", build);
    const sigRef = doc.addObject(v);

    if (spec.certify) {
      const params = doc.newDictionary();
      params.put("Type", doc.newName("TransformParams"));
      params.put("P", spec.certify);
      params.put("V", doc.newName("1.2"));
      const ref = doc.newDictionary();
      ref.put("Type", doc.newName("SigRef"));
      ref.put("TransformMethod", doc.newName("DocMDP"));
      ref.put("TransformParams", params);
      const refs = doc.newArray();
      refs.push(ref);
      v.put("Reference", refs);
      const perms = doc.newDictionary();
      perms.put("DocMDP", sigRef);
      doc.getTrailer().get("Root").put("Perms", perms);
    }

    // 2. Field and widget: an existing empty field, or a new one.
    const root = doc.getTrailer().get("Root");
    let acro = root.get("AcroForm");
    if (!acro.isDictionary()) {
      acro = doc.addObject(doc.newDictionary());
      root.put("AcroForm", acro);
    }
    if (!acro.get("Fields").isArray()) acro.put("Fields", doc.newArray());
    acro.put("SigFlags", 3);

    let widget: mupdf.PDFObject;
    if (spec.field) {
      const field = findField(doc, spec.field);
      if (!field) throw new Error(`There's no empty signature field called “${spec.field}”.`);
      if (field.get("V").isDictionary()) throw new Error("That field is already signed.");
      field.put("V", sigRef);
      widget = field.get("Rect").isArray() ? field : field.get("Kids").get(0);
    } else {
      const names = fieldNames(doc);
      let n = 1;
      while (names.has(`Signature${n}`)) n++;
      const w = doc.newDictionary();
      w.put("Type", doc.newName("Annot"));
      w.put("Subtype", doc.newName("Widget"));
      w.put("FT", doc.newName("Sig"));
      w.put("T", doc.newString(`Signature${n}`));
      w.put("F", 4);
      w.put("V", sigRef);
      const pageIdx = spec.page ?? 0;
      const pageObj = doc.findPage(pageIdx);
      const rect = doc.newArray();
      if (spec.rect && spec.page !== undefined) {
        // Page space (top-left origin, relative to the page bounds) → PDF user space.
        const page = doc.loadPage(pageIdx);
        const [bx, by] = page.getBounds();
        const inv = mupdf.Matrix.invert(page.getTransform());
        const r = mupdf.Rect.transform([spec.rect[0] + bx, spec.rect[1] + by, spec.rect[2] + bx, spec.rect[3] + by], inv);
        for (const k of [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])]) rect.push(+k.toFixed(2));
        page.destroy();
      } else for (const k of [0, 0, 0, 0]) rect.push(k);
      w.put("Rect", rect);
      w.put("P", pageObj);
      widget = doc.addObject(w);
      const annots = pageObj.get("Annots");
      if (annots.isArray()) annots.push(widget);
      else {
        const arr = doc.newArray();
        arr.push(widget);
        pageObj.put("Annots", arr);
      }
      acro.get("Fields").push(widget);
    }

    // 3. Visible appearance.
    const r = widget.get("Rect");
    const [x0, y0, x1, y1] = [0, 1, 2, 3].map((i) => (r.isArray() ? r.get(i).asNumber() : 0));
    const w = Math.abs(x1 - x0);
    const h = Math.abs(y1 - y0);
    if (w >= 1 && h >= 1) {
      const font = new mupdf.Font("Helvetica");
      const fontDict = doc.newDictionary();
      fontDict.put("Type", doc.newName("Font"));
      fontDict.put("Subtype", doc.newName("Type1"));
      fontDict.put("BaseFont", doc.newName("Helvetica"));
      fontDict.put("Encoding", doc.newName("WinAnsiEncoding"));
      const fonts = doc.newDictionary();
      fonts.put("Helv", doc.addObject(fontDict));
      const res = doc.newDictionary();
      res.put("Font", fonts);
      const xo = doc.newDictionary();
      xo.put("Type", doc.newName("XObject"));
      xo.put("Subtype", doc.newName("Form"));
      const bbox = doc.newArray();
      for (const k of [0, 0, +w.toFixed(2), +h.toFixed(2)]) bbox.push(k);
      xo.put("BBox", bbox);
      xo.put("Resources", res);
      const stream = doc.addStream(latin1(appearance(w, h, spec, font)), xo);
      font.destroy();
      const ap = doc.newDictionary();
      ap.put("N", stream);
      widget.put("AP", ap);
      widget.put("F", 4);
    }

    // 4. Save as an incremental update, then fill in /ByteRange.
    const out = doc.saveToBuffer("incremental").asUint8Array().slice();
    const tail = new TextDecoder("latin1").decode(out.subarray(base.length));
    const m = /\/ByteRange\s*\[\s*0\s+\d+\s+\d+\s+\d+\s*\]/.exec(tail);
    if (!m) throw new Error("Couldn't place the signature in the file.");
    const brStart = base.length + m.index;
    const brLen = m[0].length;
    const objEnd = tail.indexOf("endobj", m.index);
    const objStart = tail.lastIndexOf(" obj", m.index);
    const cm = /\/Contents\s*</.exec(tail.slice(objStart, objEnd));
    if (!cm) throw new Error("Couldn't place the signature in the file.");
    const start = base.length + objStart + cm.index + cm[0].length - 1;
    const end = out.indexOf(0x3e, start) + 1; // '>'
    if (end - start !== reserve * 2 + 2) throw new Error("Unexpected signature placeholder.");

    const range = `/ByteRange[0 ${start} ${end} ${out.length - end}`;
    if (range.length + 1 > brLen) throw new Error("Couldn't place the signature in the file.");
    out.set(enc.encode(range.padEnd(brLen - 1, " ") + "]"), brStart);

    const covered = new Uint8Array(start + out.length - end);
    covered.set(out.subarray(0, start), 0);
    covered.set(out.subarray(end), start);
    const digest = await crypto.subtle.digest("SHA-256", covered);

    // 5. Signed attributes (PAdES B-B: no signing-time; /M carries the claimed time).
    const signerInfo = new pkijs.SignerInfo({
      version: 1,
      sid: new pkijs.IssuerAndSerialNumber({ issuer: leaf.issuer, serialNumber: leaf.serialNumber }),
      digestAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: OID.sha256 }),
      signatureAlgorithm:
        spec.keyAlg === "EC"
          ? new pkijs.AlgorithmIdentifier({ algorithmId: "1.2.840.10045.4.3.2" })
          : new pkijs.AlgorithmIdentifier({ algorithmId: "1.2.840.113549.1.1.11", algorithmParams: new asn1js.Null() }),
      signedAttrs: new pkijs.SignedAndUnsignedAttributes({
        type: 0,
        attributes: sortedAttrs([
          attr(OID.contentType, new asn1js.ObjectIdentifier({ value: OID.data })),
          attr(OID.messageDigest, new asn1js.OctetString({ valueHex: digest })),
          attr(OID.signingCertV2, await signingCertV2(leaf)),
        ]),
      }),
    });
    const tbs = new Uint8Array(signerInfo.signedAttrs!.toSchema().toBER(false));
    tbs[0] = 0x31; // signed as a SET, stored as [0] IMPLICIT
    prepared = { out, start, end, signerInfo, certs: certs as pkijs.Certificate[], tsaUrl: spec.tsaUrl };
    return { tbs };
  } finally {
    doc.destroy();
  }
}

async function timestamp(url: string, signature: ArrayBuffer): Promise<asn1js.BaseBlock> {
  const req = new pkijs.TimeStampReq({
    version: 1,
    messageImprint: new pkijs.MessageImprint({
      hashAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: OID.sha256 }),
      hashedMessage: new asn1js.OctetString({ valueHex: await crypto.subtle.digest("SHA-256", signature) }),
    }),
    nonce: new asn1js.Integer({ valueHex: crypto.getRandomValues(new Uint8Array(8)).map((b, i) => (i ? b : b & 0x7f)).buffer }),
    certReq: true,
  });
  let body: Uint8Array;
  try {
    body = await netFetch(url, { method: "POST", headers: { "Content-Type": "application/timestamp-query" }, body: new Uint8Array(req.toSchema().toBER(false)) });
  } catch {
    throw new Error("Couldn't reach the timestamp server. Your browser may block it; try without a timestamp.");
  }
  const resp = pkijs.TimeStampResp.fromBER(ab(body));
  if (resp.status.status > 1 || !resp.timeStampToken) throw new Error("The timestamp server refused the request.");
  return resp.timeStampToken.toSchema();
}

// `signature` is what the Signer produced over the `tbs` bytes from prepare().
export async function finish(signature: Uint8Array): Promise<Uint8Array> {
  const p = prepared;
  if (!p) throw new Error("Nothing to sign.");
  prepared = null;
  p.signerInfo.signature = new asn1js.OctetString({ valueHex: ab(signature) });
  if (p.tsaUrl) {
    p.signerInfo.unsignedAttrs = new pkijs.SignedAndUnsignedAttributes({ type: 1, attributes: [attr(OID.timestampToken, await timestamp(p.tsaUrl, ab(signature)))] });
  }
  const sd = new pkijs.SignedData({
    version: 1,
    digestAlgorithms: [new pkijs.AlgorithmIdentifier({ algorithmId: OID.sha256 })],
    encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: OID.data }),
    certificates: p.certs,
    signerInfos: [p.signerInfo],
  });
  const cms = new Uint8Array(new pkijs.ContentInfo({ contentType: OID.signedData, content: sd.toSchema(true) }).toSchema().toBER(false));
  const room = (p.end - p.start - 2) / 2;
  if (cms.length > room) throw new Error("The signature is larger than the space reserved for it.");
  const hex = [...cms].map((b) => b.toString(16).padStart(2, "0")).join("").padEnd(room * 2, "0");
  p.out.set(enc.encode(hex), p.start + 1);
  return p.out;
}
