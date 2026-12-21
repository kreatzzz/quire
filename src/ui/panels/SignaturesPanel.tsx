import { ChevronRight, LocateFixed, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { openRevision, trustCertificate, trustedCerts, untrustCertificate, verify } from "../../actions";
import { engine } from "../../engine/client";
import type { CertSummary, Rect, Revocation, SignatureReport } from "../../engine/types";
import { openSigning } from "../../signing/state";
import { set, useStore, viewer } from "../../store";
import { ActionRow, Check, Group, Row, type Tone } from "../Rows";
import { fmtDate, headline, revokedBeforeSigning, worst, type Verdict } from "../sigStatus";
import { PanelHeader } from "./PanelHeader";

const dayFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

const HEADLINE_TEXT: Record<Verdict, string> = { valid: "text-ink", caution: "text-warn-text", invalid: "text-bad" };

function identity(s: SignatureReport): { value: string; tone: Tone; detail?: string } {
  const c = s.certificate!;
  if (s.trust === "trusted") return { value: "Trusted", tone: "ok", detail: [s.trustSource ?? c.organization ?? c.issuer, s.trustNote].filter(Boolean).join(". ") };
  if (s.trust === "untrusted") return { value: "Not trusted", tone: "bad", detail: [s.trustNote, s.trustSource].filter(Boolean).join(" ") };
  return {
    value: "Not verified",
    tone: "warn",
    detail: c.selfSigned ? "Self-signed. Trust it only if it came from the signer." : `${c.issuer} isn't in your trusted certificates or the built-in trust lists.`,
  };
}

function revocation(r: Revocation, s: SignatureReport): { value: string; tone: Tone; detail?: string } {
  switch (r.status) {
    case "good":
      return { value: "Not revoked", tone: "ok", detail: r.source === "online" ? "Checked online." : "Checked with data saved in the document." };
    case "revoked":
      return { value: r.revokedAt ? `Revoked ${dayFmt.format(r.revokedAt)}` : "Revoked", tone: revokedBeforeSigning(s) ? "bad" : "warn", detail: r.detail };
    case "unknown":
      return { value: "Couldn't check", tone: "warn", detail: r.detail };
    default:
      return { value: "Not checked", tone: "muted", detail: r.detail };
  }
}

function timeRow(s: SignatureReport): { value: string; tone: Tone; detail?: string } {
  const t = s.tsa;
  if (!t) return { value: "Signer's computer", tone: "muted" };
  if (!t.verified) return { value: "Timestamp invalid", tone: "bad", detail: "The timestamp doesn't match this signature, so the signer's clock is used." };
  return t.trusted
    ? { value: "Timestamp authority", tone: "muted", detail: `${fmtDate(t.time)} · ${t.tsa}${t.trustSource?.startsWith("EU") ? ` · ${t.trustSource}` : ""}` }
    : { value: "Timestamp not verified", tone: "warn", detail: `${t.tsa} isn't in your trusted certificates or the built-in trust lists.` };
}

function CertChain({ chain, s }: { chain: CertSummary[]; s: SignatureReport }) {
  return (
    <div className="animate-rise border-t border-line bg-surface-2/50 px-3.5 py-3">
      <ol className="space-y-3">
        {chain.map((c, i) => (
          <li key={c.fingerprint} className="flex" style={{ paddingLeft: i * 12 }}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12.5px] text-ink">{c.subject}</p>
              <p className="truncate text-[11.5px] text-ink-2">{c.selfSigned ? "Self-signed" : `Issued by ${c.issuer}`}</p>
              <p className="tabular text-[11.5px] text-ink-3">
                {fmtDate(c.notBefore)} – {fmtDate(c.notAfter)}
              </p>
            </div>
          </li>
        ))}
      </ol>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[11.5px]">
        <dt className="text-ink-3">Field</dt>
        <dd className="truncate text-right text-ink-2">{s.field}</dd>
        <dt className="text-ink-3">Format</dt>
        <dd className="truncate text-right text-ink-2">{s.subFilter}</dd>
        <dt className="text-ink-3">Digest</dt>
        <dd className="text-right text-ink-2">{s.digest}</dd>
        <dt className="text-ink-3">SHA-256</dt>
        <dd className="text-right font-mono text-[10px] leading-relaxed break-all text-ink-2">{chain[0]?.fingerprint.match(/.{1,2}/g)!.join(" ")}</dd>
      </dl>
    </div>
  );
}

function SignatureCard({ s, versions }: { s: SignatureReport; versions: number }) {
  const [open, setOpen] = useState(false);
  const trusted = s.certificate && trustedCerts().includes(s.certificate.der);
  const when = s.timestamp ?? s.signedAt;
  const details = [
    ["Reason", s.reason],
    ["Location", s.location],
    ["Contact", s.contact],
  ].filter((d): d is [string, string] => !!d[1]);

  return (
    <article className="space-y-2.5">
      <Group>
        <Row className="py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-medium text-ink">{s.signer}</p>
            <p className="truncate text-[12px] text-ink-2" title={fmtDate(when)}>
              {s.kind === "timestamp" ? "Document timestamp" : "Signed"} {when ? dayFmt.format(when) : "—"}
            </p>
          </div>
          {s.page !== null && (
            <button
              title="Show on page"
              aria-label="Show signature on page"
              onClick={() => viewer.scrollTo(s.page!, s.rect?.[1])}
              className="grid size-7 place-items-center rounded-full text-ink-3 transition-colors hover:bg-surface-2 hover:text-accent"
            >
              <LocateFixed size={14} strokeWidth={2} />
            </button>
          )}
        </Row>

        {s.integrity === "intact" ? (
          s.coversWholeFile ? (
            <Check label="Contents" value="Unchanged" tone="ok" />
          ) : (
            <Check
              label="Contents"
              value="Edited after signing"
              tone="warn"
              detail={`Signed at version ${s.revision} of ${Math.max(versions, s.revision + 1)}. What was signed is intact; later versions add changes.`}
            />
          )
        ) : s.integrity === "broken" ? (
          <Check label="Contents" value="Altered" tone="bad" detail={s.problems[0]} />
        ) : (
          <Check label="Contents" value="Can't be checked" tone="muted" detail={s.problems[0]} />
        )}
        {s.certificate && <Check label="Identity" {...identity(s)} />}
        {s.certificate && (
          <Check label="Certificate" value={s.certValidAtSigning ? "Valid when signed" : "Expired when signed"} tone={s.certValidAtSigning ? "ok" : "bad"} />
        )}
        {s.certificate && s.revocation && <Check label="Revocation" {...revocation(s.revocation, s)} />}
        {s.kind !== "timestamp" && <Check label="Time" {...timeRow(s)} />}
        {s.certified && (
          <Check
            label="Certified"
            value={s.certified === "no-changes" ? "No changes" : s.certified === "form-fill" ? "Form filling" : "Forms and comments"}
            tone="muted"
          />
        )}
      </Group>

      {details.length > 0 && (
        <Group>
          {details.map(([k, val]) => (
            <Row key={k}>
              <span className="text-[13.5px] text-ink">{k}</span>
              <span className="min-w-0 flex-1 truncate text-right text-[13.5px] text-ink-2" title={val}>
                {val}
              </span>
            </Row>
          ))}
        </Group>
      )}

      <Group>
        {!s.coversWholeFile && s.integrity === "intact" && (
          <ActionRow onClick={() => void openRevision(s.signedLength, `As signed by ${s.signer}`)}>
            View signed version
          </ActionRow>
        )}
        {s.certificate &&
          (trusted ? (
            <ActionRow onClick={() => untrustCertificate(s.certificate!.der)}>
              Stop trusting signer
            </ActionRow>
          ) : (
            s.trust !== "trusted" && (
              <ActionRow onClick={() => trustCertificate(s.certificate!.der)}>
                Trust this signer
              </ActionRow>
            )
          ))}
        {s.chain.length > 0 && (
          <ActionRow onClick={() => setOpen((o) => !o)} expanded={open}>
            Certificate details
          </ActionRow>
        )}
        {open && <CertChain chain={s.chain} s={s} />}
      </Group>
    </article>
  );
}

const SUMMARY: Record<Verdict, string> = {
  valid: "Nothing has changed since signing and every signer is trusted.",
  caution: "What was signed is intact, but something needs your judgement.",
  invalid: "The document was changed in a way the signature doesn't allow.",
};

export function SignaturesPanel() {
  const signatures = useStore((s) => s.signatures);
  const verifying = useStore((s) => s.verifying);
  const versions = useStore((s) => s.info?.versions ?? 1);
  const docRev = useStore((s) => s.docRev);
  const [empty, setEmpty] = useState<{ page: number; rect: Rect; field: string }[]>([]);

  useEffect(() => {
    engine.signatureFields().then(setEmpty, () => setEmpty([]));
  }, [docRev]);

  const list = signatures ?? [];
  const w = list.length ? worst(list) : null;

  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="Signatures">
        <button
          onClick={() => void verify()}
          title="Check again"
          aria-label="Check signatures again"
          className="grid size-8 place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink"
        >
          <RefreshCw size={15} className={verifying ? "animate-spin" : ""} />
        </button>
      </PanelHeader>

      <div className="scroll-quiet flex-1 space-y-5 overflow-y-auto px-3 pb-5">
        {w && (
          <div className="px-4">
            <p className={`text-[15px] font-medium ${HEADLINE_TEXT[w]}`}>{headline(list)}</p>
            <p className="mt-0.5 text-[12.5px] leading-snug text-ink-2">{SUMMARY[w]}</p>
          </div>
        )}

        {list.map((s) => (
          <SignatureCard key={s.field + s.signedLength} s={s} versions={versions} />
        ))}

        {!verifying && list.length === 0 && empty.length === 0 && (
          <div className="px-4 pt-1">
            <p className="text-[13.5px] font-medium text-ink">No digital signatures</p>
            <p className="mt-1 text-[12.5px] text-ink-2">Signed PDFs are checked as soon as you open them.</p>
          </div>
        )}

        <section>
          <Group>
            <ActionRow onClick={() => openSigning("sign")}>Sign with digital ID…</ActionRow>
            <ActionRow onClick={() => openSigning("ids")}>Digital IDs…</ActionRow>
            <ActionRow onClick={() => openSigning("trust")}>Trust settings…</ActionRow>
          </Group>
        </section>

        {empty.length > 0 && (
          <section>
            <h3 className="px-4 pb-1.5 text-[12px] font-medium text-ink-2">Awaiting signature</h3>
            <Group>
              {empty.map((f) => (
                <button key={f.field} onClick={() => viewer.scrollTo(f.page, f.rect[1])} className="block w-full text-left hover:bg-surface-2">
                  <Row>
                    <span className="flex-1 truncate text-[13.5px] text-ink">{f.field}</span>
                    <span className="tabular text-[12.5px] text-ink-3">Page {f.page + 1}</span>
                    <ChevronRight size={15} strokeWidth={2} className="text-ink-3" />
                  </Row>
                </button>
              ))}
            </Group>
            <p className="px-4 pt-2 text-[12px] leading-snug text-ink-2">
              Click a field on the page to place your signature.{" "}
              <button className="text-accent hover:underline" onClick={() => set({ signaturePad: true })}>
                Draw signature…
              </button>
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
