import { ChevronRight, LocateFixed, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { openRevision, trustCertificate, trustedCerts, untrustCertificate, verify } from "../../actions";
import { engine } from "../../engine/client";
import type { CertSummary, Rect, SignatureReport } from "../../engine/types";
import { set, useStore, viewer } from "../../store";
import { fmtDate, headline, worst, type Verdict } from "../sigStatus";
import { PanelHeader } from "./PanelHeader";

const dayFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

type Tone = "ok" | "warn" | "bad" | "muted";
// Fine reads as quiet grey; only problems get colour.
const TONE_TEXT: Record<Tone, string> = { ok: "text-ink-2", warn: "text-warn-text", bad: "text-bad", muted: "text-ink-2" };

const HEADLINE_TEXT: Record<Verdict, string> = { valid: "text-ink", caution: "text-warn-text", invalid: "text-bad" };

// An iOS Settings-style inset group.
function Group({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`overflow-hidden rounded-[12px] bg-surface shadow-[0_0_0_0.5px_var(--line)] ${className}`}>{children}</div>;
}

// Rows separate with an inset hairline, like UIKit.
const ROW = "relative px-3.5 py-2.5 [&+&]:before:absolute [&+&]:before:top-0 [&+&]:before:right-0 [&+&]:before:left-3.5 [&+&]:before:h-px [&+&]:before:bg-line";
function Row({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`${ROW} flex items-center gap-3 ${className}`}>{children}</div>;
}

// Label on the left, finding on the right, explanation underneath.
function Check({ label, value, tone, detail }: { label: string; value: string; tone: Tone; detail?: string }) {
  return (
    <div className={ROW}>
      <div className="flex items-baseline gap-3 text-[13.5px]">
        <span className="text-ink">{label}</span>
        <span className={`min-w-0 flex-1 truncate text-right ${TONE_TEXT[tone]}`}>{value}</span>
      </div>
      {detail && <p className="mt-0.5 text-[12px] leading-snug text-ink-2">{detail}</p>}
    </div>
  );
}

function ActionRow({ children, onClick, expanded }: { children: React.ReactNode; onClick: () => void; expanded?: boolean }) {
  return (
    <button onClick={onClick} aria-expanded={expanded} className="block w-full text-left transition-colors hover:bg-surface-2 active:bg-surface-3">
      <Row>
        <span className="flex-1 text-[13.5px] text-accent">{children}</span>
        <ChevronRight size={15} strokeWidth={2} className={`text-ink-3 transition-transform duration-300 ease-spring ${expanded ? "rotate-90" : ""}`} />
      </Row>
    </button>
  );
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
              Signed {when ? dayFmt.format(when) : "—"}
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
        {s.certificate &&
          (s.trust === "trusted" ? (
            <Check label="Identity" value="Trusted" tone="ok" detail={s.certificate.organization ?? s.certificate.issuer} />
          ) : (
            <Check
              label="Identity"
              value="Not verified"
              tone="warn"
              detail={s.certificate.selfSigned ? "Self-signed. Trust it only if it came from the signer." : `${s.certificate.issuer} isn't in your trusted list.`}
            />
          ))}
        {s.certificate && (
          <Check label="Certificate" value={s.certValidAtSigning ? "Valid when signed" : "Expired when signed"} tone={s.certValidAtSigning ? "ok" : "bad"} />
        )}
        <Check label="Time" value={s.timestamp ? "Timestamp authority" : "Signer's computer"} tone="muted" />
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
