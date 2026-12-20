import type { SignatureReport } from "../engine/types";

export type Verdict = "valid" | "caution" | "invalid";

// One word per signature, in the same spirit as Acrobat's green / yellow / red.
export function verdict(s: SignatureReport): Verdict {
  if (s.integrity !== "intact") return "invalid";
  if (s.trust !== "trusted" || !s.certValidAtSigning || !s.coversWholeFile) return "caution";
  return "valid";
}

export function worst(list: SignatureReport[]): Verdict {
  const v = list.map(verdict);
  return v.includes("invalid") ? "invalid" : v.includes("caution") ? "caution" : "valid";
}

export const VERDICT_TEXT: Record<Verdict, string> = {
  valid: "Valid",
  caution: "Needs review",
  invalid: "Invalid",
};

export const VERDICT_TONE: Record<Verdict, string> = {
  valid: "text-ok",
  caution: "text-warn",
  invalid: "text-bad",
};

export function headline(list: SignatureReport[]): string {
  const n = list.length;
  const w = worst(list);
  if (w === "valid") return n === 1 ? "Signature is valid" : `All ${n} signatures are valid`;
  if (w === "invalid") {
    const bad = list.filter((s) => verdict(s) === "invalid").length;
    return bad === 1 && n === 1 ? "Signature is invalid" : `${bad} of ${n} signatures are invalid`;
  }
  return n === 1 ? "Signature needs review" : "Signatures need review";
}

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
export const fmtDate = (t: number | undefined) => (t ? dateFmt.format(t) : "—");
