// Digital signature verification. MuPDF finds the signature dictionaries;
// this module checks the CMS/PKCS#7 blobs with PKI.js on top of WebCrypto.
// Loaded lazily by the worker, only for documents that contain signatures.
//
// For each signature: byte-range integrity, the RFC 3161 timestamp (which sets
// the validation time), the certification path against the trust store
// (src/engine/trust.ts) and revocation (src/engine/revocation.ts).

import * as asn1js from "asn1js";
import * as pkijs from "pkijs";
import { parsePdfDate } from "./pdfDate";
import { ab, certsFromFile, DIGESTS, displayName, fromBase64, isCA, OID, parseCert, summarize, toHex } from "./pki";
import { checkRevocation, emptyRevInfo, parseCrl, parseOcsp, readAdbeArchival, type RevInfo } from "./revocation";
import { setRelay } from "./net";
import { makeStore, validatePath, type TrustStore } from "./trust";
import type { CertInfo, Rect, SignatureReport, TimestampCheck, VerifyOptions } from "./types";

export interface RawSignature {
  field: string;
  page: number | null;
  rect: Rect | null;
  byteRange: number[];
  contents: Uint8Array;
  subFilter: string;
  name?: string;
  reason?: string;
  location?: string;
  contact?: string;
  m?: string;
  certified?: SignatureReport["certified"];
}

// The document security store (PAdES LTV), as raw DER blobs.
export interface DssData {
  certs: Uint8Array[];
  ocsps: Uint8Array[];
  crls: Uint8Array[];
}

function countEOF(bytes: Uint8Array, end: number): number {
  let n = 0;
  for (let i = 0; i + 5 <= end; i++) {
    // "%%EOF"
    if (bytes[i] === 37 && bytes[i + 1] === 37 && bytes[i + 2] === 69 && bytes[i + 3] === 79 && bytes[i + 4] === 70) n++;
  }
  return Math.max(n, 1);
}

function signingTimeAttr(signer: pkijs.SignerInfo): number | undefined {
  const attr = signer.signedAttrs?.attributes.find((a) => a.type === OID.signingTime);
  const v = attr?.values[0] as asn1js.UTCTime | asn1js.GeneralizedTime | undefined;
  return v?.toDate?.().getTime();
}

const certsOf = (sd: pkijs.SignedData) => (sd.certificates ?? []).filter((x): x is pkijs.Certificate => x instanceof pkijs.Certificate);

interface Token {
  time: number;
  verified: boolean;
  tsa: pkijs.Certificate | null;
  certs: pkijs.Certificate[];
  sd: pkijs.SignedData;
}

// An RFC 3161 token: a SignedData over a TSTInfo whose message imprint is the
// hash of `data` (the signature value, or the signed bytes for a document timestamp).
async function readToken(schema: asn1js.BaseBlock, data: Uint8Array): Promise<Token | null> {
  try {
    const sd = new pkijs.SignedData({ schema: new pkijs.ContentInfo({ schema }).content });
    const e = sd.encapContentInfo.eContent;
    if (!e || sd.encapContentInfo.eContentType !== OID.tstInfo) return null;
    const tst = pkijs.TSTInfo.fromBER(e.getValue());
    let verified = false;
    let tsa: pkijs.Certificate | null = null;
    try {
      // For tokens PKI.js wants the timestamped data and checks the imprint itself.
      const res = await sd.verify({ signer: 0, data: ab(data), extendedMode: true, checkChain: false });
      verified = !!res.signatureVerified;
      tsa = res.signerCertificate ?? null;
    } catch (err) {
      tsa = (err as { signerCertificate?: pkijs.Certificate }).signerCertificate ?? null;
    }
    const alg = DIGESTS[tst.messageImprint.hashAlgorithm.algorithmId];
    const imprint = tst.messageImprint.hashedMessage.valueBlock.valueHexView;
    verified &&= !!alg && toHex(await crypto.subtle.digest(alg, ab(data))) === toHex(imprint);
    return { time: tst.genTime.getTime(), verified, tsa: tsa ?? certsOf(sd)[0] ?? null, certs: certsOf(sd), sd };
  } catch {
    return null;
  }
}

export async function verifySignatures(file: Uint8Array, raws: RawSignature[], opts: VerifyOptions | string[], dss?: DssData): Promise<SignatureReport[]> {
  const o: VerifyOptions = Array.isArray(opts) ? { trusted: opts } : opts;
  setRelay(!!o.relay);
  const store = await makeStore(o.trusted, o.ids ?? [], o.eutl ?? false);

  // Revocation data and certificates from the DSS help every signature.
  const shared: RevInfo = emptyRevInfo();
  for (const b of dss?.certs ?? []) {
    const c = parseCert(b);
    if (c) shared.certs.push(c);
  }
  for (const b of dss?.ocsps ?? []) {
    const r = parseOcsp(b);
    if (r) shared.ocsps.push(r);
  }
  for (const b of dss?.crls ?? []) {
    const r = parseCrl(b);
    if (r) shared.crls.push(r);
  }

  // Ignore trailing whitespace after the final %%EOF when judging coverage.
  let fileEnd = file.length;
  while (fileEnd > 0 && (file[fileEnd - 1] === 10 || file[fileEnd - 1] === 13 || file[fileEnd - 1] === 32)) fileEnd--;
  const totalRevisions = countEOF(file, file.length);

  const reports: SignatureReport[] = [];
  for (const raw of raws) reports.push(await verifyOne(file, fileEnd, totalRevisions, raw, store, shared, !!o.online));
  return reports;
}

async function verifyOne(
  file: Uint8Array,
  fileEnd: number,
  totalRevisions: number,
  raw: RawSignature,
  store: TrustStore,
  shared: RevInfo,
  online: boolean,
): Promise<SignatureReport> {
  const problems: string[] = [];
  const [a, b, c, d] = raw.byteRange;
  const signedLength = c + d;
  const docTimestamp = raw.subFilter === "ETSI.RFC3161";
  const report: SignatureReport = {
    field: raw.field,
    page: raw.page,
    rect: raw.rect,
    signer: raw.name ?? (docTimestamp ? "Document timestamp" : "Unknown signer"),
    reason: raw.reason,
    location: raw.location,
    contact: raw.contact,
    signedAt: parsePdfDate(raw.m),
    subFilter: raw.subFilter,
    digest: "—",
    certified: raw.certified,
    integrity: "unsupported",
    coversWholeFile: signedLength >= fileEnd,
    revision: countEOF(file, Math.min(signedLength, file.length)),
    trust: "unknown",
    certValidAtSigning: false,
    certificate: null,
    chain: [],
    problems,
    signedLength,
    kind: docTimestamp ? "timestamp" : "signature",
  };

  if (raw.byteRange.length !== 4 || a !== 0 || b <= 0 || c <= b || signedLength > file.length) {
    report.integrity = "broken";
    problems.push("The signed byte range is malformed or points outside the file.");
    return report;
  }

  const signed = new Uint8Array(b + d);
  signed.set(file.subarray(a, a + b), 0);
  signed.set(file.subarray(c, c + d), b);

  const asn1 = asn1js.fromBER(ab(raw.contents));
  let sd: pkijs.SignedData;
  try {
    if (asn1.offset === -1) throw new Error("bad DER");
    sd = new pkijs.SignedData({ schema: new pkijs.ContentInfo({ schema: asn1.result }).content });
  } catch {
    report.integrity = "broken";
    problems.push("The signature data could not be decoded.");
    return report;
  }
  const signerInfo = sd.signerInfos[0];
  report.digest = DIGESTS[signerInfo?.digestAlgorithm.algorithmId] ?? signerInfo?.digestAlgorithm.algorithmId ?? "—";

  const rev: RevInfo = { ocsps: [...shared.ocsps], crls: [...shared.crls], certs: [...shared.certs] };
  for (const r of sd.crls ?? []) {
    if (r instanceof pkijs.CertificateRevocationList) rev.crls.push(r);
    else if (r instanceof pkijs.OtherRevocationInfoFormat) {
      const o = parseOcsp(r.otherRevInfo.toBER(false));
      if (o) rev.ocsps.push(o);
    }
  }
  if (signerInfo) readAdbeArchival(signerInfo, rev);

  let signer: pkijs.Certificate | null = null;
  let at: number;

  if (docTimestamp) {
    // The token itself is the signature: its imprint is the hash of the signed bytes.
    const token = await readToken(asn1.result, signed);
    if (!token) {
      report.integrity = "broken";
      problems.push("The timestamp token could not be decoded.");
      return report;
    }
    report.integrity = token.verified ? "intact" : "broken";
    if (!token.verified) problems.push("The document's bytes no longer match what was timestamped.");
    signer = token.tsa;
    at = token.time;
    report.timestamp = report.signedAt = token.time;
  } else {
    report.signedAt ??= signerInfo ? signingTimeAttr(signerInfo) : undefined;
    const detached = /detached/i.test(raw.subFilter);
    const sha1Embedded = raw.subFilter === "adbe.pkcs7.sha1";
    if (!detached && !sha1Embedded) {
      problems.push(`Signature format ${raw.subFilter || "(none)"} is not supported.`);
      return report;
    }
    try {
      const res = await sd.verify({ signer: 0, data: detached ? signed.buffer : undefined, extendedMode: true, checkChain: false });
      signer = res.signerCertificate ?? null;
      let ok = !!res.signatureVerified;
      if (ok && sha1Embedded) {
        const embedded = sd.encapContentInfo.eContent?.getValue();
        const actual = await crypto.subtle.digest("SHA-1", signed);
        ok = !!embedded && toHex(embedded) === toHex(actual);
      }
      report.integrity = ok ? "intact" : "broken";
    } catch (e) {
      signer = (e as { signerCertificate?: pkijs.Certificate | null }).signerCertificate ?? null;
      report.integrity = "broken";
    }
    if (report.integrity === "broken") problems.push("The document's bytes no longer match what was signed.");

    // The signature timestamp: imprint = hash of the signer's signature value.
    const attr = signerInfo?.unsignedAttrs?.attributes.find((x) => x.type === OID.timestampToken);
    const token = attr && (await readToken(attr.values[0], signerInfo.signature.valueBlock.valueHexView));
    if (attr && !token) problems.push("The timestamp could not be decoded.");
    if (token) {
      const tsa: TimestampCheck = { time: token.time, verified: token.verified, trusted: false, tsa: token.tsa ? displayName(token.tsa.subject, "Timestamp authority") : "Timestamp authority" };
      if (token.verified && token.tsa) {
        const path = await validatePath(token.tsa, [...token.certs, ...rev.certs], store, token.time, "tsa", online);
        tsa.trusted = path.trust === "trusted";
        tsa.trustSource = path.source;
        report.timestamp = token.time;
      } else problems.push("The timestamp doesn't match this signature.");
      report.tsa = tsa;
    }
    at = report.timestamp ?? report.signedAt ?? Date.now();
  }

  const pool = [...certsOf(sd), ...rev.certs];
  signer ??= pool[0] ?? null;
  if (!signer) {
    problems.push("No signer certificate is embedded in the signature.");
    return report;
  }
  report.validatedAt = at;

  const path = await validatePath(signer, pool, store, at, docTimestamp ? "tsa" : "sign", online);
  report.chain = await Promise.all(path.chain.map(summarize));
  report.certificate = report.chain[0];
  if (!raw.name || docTimestamp) report.signer = report.certificate.subject;
  report.trust = path.trust;
  report.trustSource = path.source;
  report.trustNote = path.problem ?? path.note;
  if (path.problem) problems.push(path.problem);

  report.certValidAtSigning = at >= report.certificate.notBefore && at <= report.certificate.notAfter;
  if (!report.certValidAtSigning) problems.push("The signer's certificate was not valid at the time of signing.");

  report.revocation = await checkRevocation(path.chain, rev, at, online);
  if (report.revocation.status === "revoked" && report.revocation.detail) problems.push(report.revocation.detail);

  if (!report.coversWholeFile) {
    const later = totalRevisions - report.revision;
    problems.push(later > 0 ? `The document has ${later} later revision${later === 1 ? "" : "s"} after this signature.` : "Bytes were appended after this signature.");
  }
  return report;
}

// Summaries for the trust settings list.
export function describeCerts(ders: string[]): Promise<CertInfo[]> {
  return Promise.all(
    ders.flatMap((b64) => {
      const c = parseCert(fromBase64(b64));
      return c ? [summarize(c).then((s) => ({ ...s, ca: isCA(c) }))] : [];
    }),
  );
}

// Certificates in a .cer / .crt / .pem / .p7b file.
export function readCertFile(bytes: Uint8Array): Promise<CertInfo[]> {
  return Promise.all(certsFromFile(bytes).map((c) => summarize(c).then((s) => ({ ...s, ca: isCA(c) }))));
}
