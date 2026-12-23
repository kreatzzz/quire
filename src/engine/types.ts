// Shared shapes passed between the UI and the MuPDF worker.
// All geometry is in page space (PDF points, origin at the page's top-left).

export type Rect = [number, number, number, number];
export type Quad = [number, number, number, number, number, number, number, number];
export type Point = [number, number];
export type RGB = [number, number, number];

export interface PageInfo {
  width: number;
  height: number;
  label: string;
}

export interface OutlineNode {
  title: string;
  page: number;
  y?: number; // where on the page, when known
  children: OutlineNode[];
}

// A line of text as contents detection sees it. x and y are measured along and across the
// page's own reading direction, so skewed and sideways scans look upright.
export interface TextLine {
  t: string;
  x0: number;
  x1: number;
  y: number; // baseline
  size: number;
  bold: boolean;
  top: number; // page space, to scroll to
}
export interface PageLines {
  width: number;
  height: number;
  lines: TextLine[];
}

// Contents worked out from the page text when a document has no bookmarks (src/contents/).
export interface FoundContents {
  nodes: OutlineNode[];
  scanned: boolean; // most pages are pictures of text, so there was little to read
  rev?: number; // the `textRev` it was found at
}

export interface DocInfo {
  pageCount: number;
  pages: PageInfo[];
  outline: OutlineNode[];
  meta: Record<string, string>;
  permissions: Record<string, boolean>;
  hasSignatureFields: boolean;
  versions: number;
}

export type OpenResult = { kind: "ok"; info: DocInfo } | { kind: "password" };

export interface LinkInfo {
  rect: Rect;
  uri?: string;
  page?: number;
  y?: number;
}

export type AnnotKind =
  | "Highlight"
  | "Underline"
  | "StrikeOut"
  | "Squiggly"
  | "Text"
  | "Ink"
  | "FreeText"
  | "Redact"
  | "Square"
  | "Circle"
  | "Line"
  | "Stamp"
  | "Other";

export interface AnnotInfo {
  index: number;
  page: number;
  kind: AnnotKind;
  rect: Rect;
  contents: string;
  author: string;
  color: RGB | null;
  modified?: number;
  hidden?: boolean; // a reply or state marker: listed with its parent, not drawn
}

export type WidgetKind = "text" | "checkbox" | "radio" | "combo" | "list" | "signature" | "button";

export interface WidgetInfo {
  index: number;
  kind: WidgetKind;
  rect: Rect;
  name: string;
  value: string;
  options: string[];
  readOnly: boolean;
  multiline: boolean;
  signed: boolean;
}

export interface SearchHit {
  page: number;
  quads: Quad[];
}

export type Trust = "trusted" | "unknown" | "untrusted";

export interface CertSummary {
  subject: string;
  organization?: string;
  email?: string;
  issuer: string;
  serial: string;
  notBefore: number;
  notAfter: number;
  fingerprint: string; // SHA-256, hex
  selfSigned: boolean;
  der: string; // base64, so the UI can add it to the trust list
}

export interface SignatureReport {
  field: string;
  page: number | null;
  rect: Rect | null;
  signer: string;
  reason?: string;
  location?: string;
  contact?: string;
  signedAt?: number; // claimed by the signer
  timestamp?: number; // from an RFC 3161 token, if present
  subFilter: string;
  digest: string;
  certified?: "no-changes" | "form-fill" | "annotate";
  // Verification results
  integrity: "intact" | "broken" | "unsupported";
  coversWholeFile: boolean;
  revision: number; // 1-based: which saved revision this signature closes
  trust: Trust;
  certValidAtSigning: boolean;
  certificate: CertSummary | null;
  chain: CertSummary[];
  problems: string[];
  signedLength: number; // bytes covered; lets the UI open the signed revision
  // Added with the trust store (src/engine/trust.ts). Optional so older callers still type-check.
  kind?: "signature" | "timestamp"; // "timestamp": an ETSI.RFC3161 document timestamp
  trustSource?: string; // plain words: "EU Trusted List · Germany · D-TRUST CA 2-2 2019"
  trustNote?: string; // e.g. why a listed service is no longer trusted
  revocation?: Revocation;
  tsa?: TimestampCheck; // the RFC 3161 token on this signature, if any
  validatedAt?: number; // the time the chain was checked at
}

export interface Revocation {
  status: "good" | "revoked" | "unknown" | "not-checked";
  source?: "embedded" | "online";
  revokedAt?: number;
  detail?: string;
}

export interface TimestampCheck {
  time: number;
  verified: boolean; // token signature and message imprint are correct
  trusted: boolean; // the TSA chains to a trust anchor
  tsa: string;
  trustSource?: string;
}

// What the verifier trusts. Certificates are base64 DER.
export interface VerifyOptions {
  trusted: string[]; // certificates the user trusts
  ids?: string[]; // the user's own digital IDs
  eutl?: boolean; // use the bundled government trust lists (public/trust/eutl.json)
  online?: boolean; // ask OCSP responders / CRL servers when nothing is embedded
  relay?: boolean; // route network requests through the main thread (desktop shell)
}

// A certificate as the trust settings list it.
export interface CertInfo extends CertSummary {
  ca: boolean;
}

// What the signing step needs from the UI. Geometry is in page space.
export interface SignSpec {
  chain: string[]; // base64 DER, signer first
  keyAlg: "RSA" | "EC";
  name: string;
  reason?: string;
  location?: string;
  contact?: string;
  field?: string; // sign this existing empty field
  page?: number; // or create a new field here
  rect?: Rect;
  certify?: 1 | 2 | 3; // DocMDP: no changes / form filling / forms and comments
  ink?: { strokes: Point[][]; aspect: number }; // the drawn signature, normalised
  tsaUrl?: string;
}

export interface WorkerRequest {
  id: number;
  method: string;
  args: unknown[];
}

export type WorkerResponse =
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; error: string };
