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
  children: OutlineNode[];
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
}

export interface WorkerRequest {
  id: number;
  method: string;
  args: unknown[];
}

export type WorkerResponse =
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; error: string };
