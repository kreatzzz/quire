// The digital-signing sheets: Sign with digital ID, Digital IDs, Trust settings,
// and the layer that lets you drag where a new signature goes. Lazy-loaded.

import { useCallback, useEffect, useRef, useState } from "react";
import { engine } from "../engine/client";
import type { CertInfo, Rect } from "../engine/types";
import { get, toast, useStore } from "../store";
import { Segmented, Switch } from "../ui/IconButton";
import { ActionRow, ChoiceRow, FieldRow, Footnote, Group, Row, SectionTitle } from "../ui/Rows";
import { loadSignature } from "../viewer/signature";
import { closeSheets, createId, describeTrusted, exportCertificate, importCertificates, importId, listIds, removeId, removeTrusted, sign } from "./flow";
import type { DigitalId } from "./idStore";
import { setSigning, useSigning, type PendingSign } from "./state";
import { setTrustPrefs, trustPrefs } from "./trustPrefs";

const monthFmt = new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" });
const dayFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

const idDetail = (id: DigitalId) =>
  `${id.selfSigned ? "Self-signed" : `Issued by ${id.issuer}`} · ${id.notAfter < Date.now() ? "expired" : "until"} ${monthFmt.format(id.notAfter)}`;

function useIds() {
  const [ids, setIds] = useState<DigitalId[] | null>(null);
  const reload = useCallback(() => void listIds().then(setIds), []);
  useEffect(reload, [reload]);
  return [ids, reload] as const;
}

// Esc closes the sheet before anything underneath sees the key.
function useEscape(onClose: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [onClose]);
}

function Sheet({ title, subtitle, children, footer }: { title: string; subtitle: string; children: React.ReactNode; footer?: React.ReactNode }) {
  useEscape(closeSheets);
  return (
    <div className="scrim fixed inset-0 z-50 grid place-items-center bg-black/20" onPointerDown={closeSheets}>
      <div
        role="dialog"
        aria-label={title}
        className="glass animate-rise flex max-h-[calc(100vh-48px)] w-[440px] max-w-[calc(100vw-32px)] flex-col rounded-[22px]"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-5 pb-3">
          <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">{title}</h2>
          <p className="mt-1 text-[12.5px] leading-snug text-ink-2">{subtitle}</p>
        </div>
        <div className="scroll-quiet min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pb-2">{children}</div>
        {footer && <div className="flex items-center gap-2 px-5 pt-3 pb-5">{footer}</div>}
      </div>
    </div>
  );
}

const BUTTON = "rounded-[9px] px-3.5 py-1.5 text-[13px] font-medium transition-transform active:scale-[0.97] disabled:opacity-40";
function Buttons({ primary, onPrimary, disabled, busy }: { primary: string; onPrimary: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <>
      <div className="flex-1" />
      <button onClick={closeSheets} className={`${BUTTON} bg-surface-2 text-ink hover:bg-surface-3`}>
        Cancel
      </button>
      <button onClick={onPrimary} disabled={disabled || busy} className={`${BUTTON} bg-accent text-accent-ink`}>
        {busy ? "Working…" : primary}
      </button>
    </>
  );
}

// ---------- Sign with digital ID ----------

type Place = { kind: "draw" } | { kind: "invisible" } | { kind: "field"; field: string; page: number; rect: Rect };
const CERTIFY: { id: "0" | "1" | "2" | "3"; label: string }[] = [
  { id: "0", label: "Off" },
  { id: "1", label: "No changes" },
  { id: "2", label: "Forms" },
  { id: "3", label: "Forms, comments" },
];

function SignSheet() {
  const [ids] = useIds();
  const [idKey, setIdKey] = useState<string | null>(null);
  const [fields, setFields] = useState<{ field: string; page: number; rect: Rect }[]>([]);
  const [place, setPlace] = useState<Place>({ kind: "draw" });
  const [reason, setReason] = useState("");
  const [location, setLocation] = useState("");
  const hasInk = loadSignature() !== null;
  const [ink, setInk] = useState(hasInk);
  const [more, setMore] = useState(false);
  const [certify, setCertify] = useState<"0" | "1" | "2" | "3">("0");
  const [tsaUrl, setTsaUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const docRev = useStore((s) => s.docRev);
  const alreadySigned = useStore((s) => (s.signatures?.length ?? 0) > 0);

  useEffect(() => {
    engine.signatureFields().then(
      (f) => {
        setFields(f);
        if (f.length) setPlace({ kind: "field", ...f[0] });
      },
      () => setFields([]),
    );
  }, [docRev]);

  const chosen = ids?.find((i) => i.id === idKey) ?? ids?.[0] ?? null;
  const pending = (): PendingSign => ({
    idKey: chosen!.id,
    reason: reason.trim(),
    location: location.trim(),
    certify: certify === "0" ? undefined : (Number(certify) as 1 | 2 | 3),
    ink,
    tsaUrl: tsaUrl.trim(),
  });

  const go = async () => {
    if (!chosen) return;
    if (place.kind === "draw") return setSigning({ sheet: null, placing: pending() });
    setBusy(true);
    await sign(chosen, { ...pending(), ...(place.kind === "field" ? { field: place.field } : {}) });
    setBusy(false);
    closeSheets();
  };

  return (
    <Sheet
      title="Sign with digital ID"
      subtitle="A certificate-based signature. Anyone can check that the document hasn't changed since you signed it."
      footer={<Buttons primary={place.kind === "draw" ? "Place and sign" : "Sign"} onPrimary={() => void go()} disabled={!chosen || get().status !== "ready"} busy={busy} />}
    >
      <section>
        <SectionTitle>Digital ID</SectionTitle>
        <Group>
          {ids?.map((id) => (
            <ChoiceRow key={id.id} title={id.name} detail={idDetail(id)} selected={chosen?.id === id.id} onSelect={() => setIdKey(id.id)} />
          ))}
          {ids?.length === 0 && (
            <Row>
              <span className="text-[13.5px] text-ink-2">No digital IDs on this device yet.</span>
            </Row>
          )}
          <ActionRow onClick={() => setSigning({ sheet: "ids" })}>{ids?.length ? "Manage digital IDs…" : "Create or import a digital ID…"}</ActionRow>
        </Group>
      </section>

      <section>
        <SectionTitle>Place</SectionTitle>
        <Group>
          {fields.map((f) => (
            <ChoiceRow
              key={f.field}
              title={f.field}
              detail={`Empty signature field · page ${f.page + 1}`}
              selected={place.kind === "field" && place.field === f.field}
              onSelect={() => setPlace({ kind: "field", ...f })}
            />
          ))}
          <ChoiceRow title="Draw a box on the page" selected={place.kind === "draw"} onSelect={() => setPlace({ kind: "draw" })} />
          <ChoiceRow title="No visible signature" selected={place.kind === "invisible"} onSelect={() => setPlace({ kind: "invisible" })} />
        </Group>
      </section>

      <section>
        <SectionTitle>Details</SectionTitle>
        <Group>
          <FieldRow label="Reason" placeholder="Optional" value={reason} onChange={(e) => setReason(e.target.value)} />
          <FieldRow label="Location" placeholder="Optional" value={location} onChange={(e) => setLocation(e.target.value)} />
          {hasInk && place.kind !== "invisible" && (
            <Row>
              <span className="flex-1 text-[13.5px] text-ink">Show my drawn signature</span>
              <Switch label="Show my drawn signature" checked={ink} onChange={setInk} />
            </Row>
          )}
          <ActionRow onClick={() => setMore((m) => !m)} expanded={more}>
            More options
          </ActionRow>
        </Group>
      </section>

      {more && (
        <section className="animate-fade space-y-4">
          <div>
            <SectionTitle>Certify</SectionTitle>
            <div className={alreadySigned ? "pointer-events-none opacity-40" : ""}>
              <Segmented label="Certify the document" value={certify} options={CERTIFY} onChange={setCertify} />
            </div>
            <Footnote>
              {alreadySigned
                ? "Only the first signature can certify a document."
                : "Certifying states which changes are allowed after you sign: none, filling in forms, or forms and comments."}
            </Footnote>
          </div>
          <div>
            <SectionTitle>Timestamp</SectionTitle>
            <Group>
              <FieldRow label="Server" placeholder="None" inputMode="url" value={tsaUrl} onChange={(e) => setTsaUrl(e.target.value)} />
            </Group>
            <Footnote>An RFC 3161 timestamp server proves when you signed. Browsers often block these servers; signing then stops with a message.</Footnote>
          </div>
        </section>
      )}
    </Sheet>
  );
}

// ---------- Digital IDs ----------

type IdsMode = { kind: "list" } | { kind: "create" } | { kind: "import"; file: File };

function IdRow({ id, onChange }: { id: DigitalId; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="relative block w-full px-3.5 py-2.5 text-left transition-colors hover:bg-surface-2">
        <span className="block truncate text-[13.5px] font-medium text-ink">{id.name}</span>
        <span className="block truncate text-[12px] text-ink-2">
          {[id.email, idDetail(id), id.keyAlg === "EC" ? "ECDSA" : "RSA"].filter(Boolean).join(" · ")}
        </span>
      </button>
      {open && (
        <div className="animate-fade border-t border-line bg-surface-2/50 px-3.5 py-2.5 text-[13px]">
          <p className="text-[12px] leading-snug text-ink-2">
            {id.origin === "created" ? "Created on this device" : "Imported"} {dayFmt.format(id.createdAt)}. Share the certificate with people who need to trust your signatures.
          </p>
          <div className="mt-2 flex gap-4">
            <button className="text-accent hover:underline" onClick={() => exportCertificate(id)}>
              Export certificate
            </button>
            <button
              className="text-bad hover:underline"
              onClick={() => {
                if (!confirm) return setConfirm(true);
                void removeId(id).then(onChange);
              }}
            >
              {confirm ? "Delete — this can't be undone" : "Delete…"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function CreateForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [org, setOrg] = useState("");
  const [alg, setAlg] = useState<"RSA" | "EC">("RSA");
  const [backup, setBackup] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const ok = name.trim() && (!backup || (pw.length >= 6 && pw === pw2));

  const create = async () => {
    setBusy(true);
    try {
      await createId({ name: name.trim(), email: email.trim() || undefined, org: org.trim() || undefined }, alg, backup ? pw : undefined);
      toast("Digital ID created", "ok");
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "warn");
    }
    setBusy(false);
  };

  return (
    <>
      <section>
        <SectionTitle>New digital ID</SectionTitle>
        <Group>
          <FieldRow label="Name" placeholder="Required" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          <FieldRow label="Email" placeholder="Optional" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <FieldRow label="Organization" placeholder="Optional" value={org} onChange={(e) => setOrg(e.target.value)} />
        </Group>
      </section>
      <section>
        <SectionTitle>Key</SectionTitle>
        <Segmented
          label="Key type"
          value={alg}
          options={[
            { id: "RSA", label: "RSA 2048" },
            { id: "EC", label: "ECDSA P-256" },
          ]}
          onChange={setAlg}
        />
        <Footnote>RSA works everywhere. ECDSA is smaller and faster; very old readers may not check it.</Footnote>
      </section>
      <section>
        <Group>
          <Row>
            <span className="flex-1 text-[13.5px] text-ink">Save a backup (.p12)</span>
            <Switch label="Save a backup" checked={backup} onChange={setBackup} />
          </Row>
          {backup && <FieldRow label="Password" type="password" placeholder="6 characters or more" value={pw} onChange={(e) => setPw(e.target.value)} />}
          {backup && <FieldRow label="Confirm" type="password" placeholder="Repeat password" value={pw2} onChange={(e) => setPw2(e.target.value)} />}
        </Group>
        <Footnote>
          The private key stays in this browser and can't be copied out later. A backup is the only way to use this ID on another device. Others see it as self-signed until they
          trust its certificate.
        </Footnote>
      </section>
      <div className="flex items-center gap-2 px-2 pb-3">
        <div className="flex-1" />
        <button onClick={onDone} className={`${BUTTON} bg-surface-2 text-ink hover:bg-surface-3`}>
          Back
        </button>
        <button onClick={() => void create()} disabled={!ok || busy} className={`${BUTTON} bg-accent text-accent-ink`}>
          {busy ? "Creating…" : "Create"}
        </button>
      </div>
    </>
  );
}

function ImportForm({ file, onDone }: { file: File; onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async () => {
    setBusy(true);
    setError("");
    try {
      const id = await importId(file, pw);
      toast(`Imported ${id.name}`, "ok");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <>
      <section>
        <SectionTitle>Import “{file.name}”</SectionTitle>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
        >
          <Group>
            <FieldRow label="Password" type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} />
          </Group>
        </form>
        {error ? (
          <p className="px-4 pt-1.5 text-[12px] text-bad">{error}</p>
        ) : (
          <Footnote>The private key is stored in this browser and can't be copied out again. Your file is not changed.</Footnote>
        )}
      </section>
      <div className="flex items-center gap-2 px-2 pb-3">
        <div className="flex-1" />
        <button onClick={onDone} className={`${BUTTON} bg-surface-2 text-ink hover:bg-surface-3`}>
          Back
        </button>
        <button onClick={() => void run()} disabled={busy} className={`${BUTTON} bg-accent text-accent-ink`}>
          {busy ? "Importing…" : "Import"}
        </button>
      </div>
    </>
  );
}

function IdsSheet() {
  const [ids, reload] = useIds();
  const [mode, setMode] = useState<IdsMode>({ kind: "list" });
  const fileRef = useRef<HTMLInputElement>(null);
  const back = () => {
    reload();
    setMode({ kind: "list" });
  };

  return (
    <Sheet
      title="Digital IDs"
      subtitle="Certificates and private keys for signing, kept on this device. Smart cards and USB tokens aren't supported in the browser."
      footer={
        mode.kind === "list" ? (
          <>
            <div className="flex-1" />
            {get().status === "ready" && !!ids?.length && (
              <button onClick={() => setSigning({ sheet: "sign" })} className={`${BUTTON} bg-surface-2 text-ink hover:bg-surface-3`}>
                Sign document…
              </button>
            )}
            <button onClick={closeSheets} className={`${BUTTON} bg-accent text-accent-ink`}>
              Done
            </button>
          </>
        ) : undefined
      }
    >
      {mode.kind === "create" && <CreateForm onDone={back} />}
      {mode.kind === "import" && <ImportForm file={mode.file} onDone={back} />}
      {mode.kind === "list" && (
        <>
          {!!ids?.length && (
            <Group className="divide-y divide-line">
              {ids.map((id) => (
                <IdRow key={id.id} id={id} onChange={reload} />
              ))}
            </Group>
          )}
          <Group>
            <ActionRow onClick={() => setMode({ kind: "create" })}>Create a digital ID…</ActionRow>
            <ActionRow onClick={() => fileRef.current?.click()}>Import from a .p12 or .pfx file…</ActionRow>
          </Group>
          <input
            ref={fileRef}
            type="file"
            accept=".p12,.pfx,application/x-pkcs12"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) setMode({ kind: "import", file: f });
            }}
          />
        </>
      )}
    </Sheet>
  );
}

// ---------- Trust settings ----------

interface EutlMeta {
  generatedAt: string;
  lotlIssued: string;
  counts: { countries: number; services: number };
}

function TrustSheet() {
  const [prefs, setPrefs] = useState(trustPrefs);
  const [meta, setMeta] = useState<EutlMeta | null>(null);
  const [certs, setCerts] = useState<CertInfo[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const reload = useCallback(() => void describeTrusted().then(setCerts, () => setCerts([])), []);
  useEffect(reload, [reload]);
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}trust/eutl.meta.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setMeta, () => setMeta(null));
  }, []);

  const update = (p: Partial<typeof prefs>) => {
    setTrustPrefs(p);
    setPrefs(trustPrefs());
    void import("./flow").then((f) => f.reverify());
  };

  return (
    <Sheet
      title="Trust settings"
      subtitle="Who Quire believes when it checks a signer's identity."
      footer={
        <>
          <div className="flex-1" />
          <button onClick={closeSheets} className={`${BUTTON} bg-accent text-accent-ink`}>
            Done
          </button>
        </>
      }
    >
      <section>
        <Group>
          <Row>
            <span className="flex-1 text-[13.5px] text-ink">Government trust lists</span>
            <Switch label="Use government trust lists" checked={prefs.eutl} onChange={(v) => update({ eutl: v })} />
          </Row>
          <Row>
            <span className="flex-1 text-[13.5px] text-ink">Check revocation online</span>
            <Switch label="Check revocation online" checked={prefs.online} onChange={(v) => update({ online: v })} />
          </Row>
        </Group>
        <Footnote>
          {`Qualified signature and timestamp services from ${meta ? meta.counts.countries : "the"} EU and EEA countries and Switzerland, plus the national roots of India and the US federal government${meta ? `, as listed on ${dayFmt.format(new Date(meta.lotlIssued || meta.generatedAt))}` : ""}. `}
          Online checks ask the certificate authority when a document carries no revocation data; browsers often block them.
        </Footnote>
      </section>

      <section>
        <SectionTitle>Certificates you trust</SectionTitle>
        <Group className="divide-y divide-line">
          {certs?.map((c) => (
            <div key={c.fingerprint} className="flex items-center gap-3 px-3.5 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] text-ink">{c.subject}</p>
                <p className="truncate text-[12px] text-ink-2">
                  {c.ca ? "Certificate authority" : c.selfSigned ? "Self-signed" : `Issued by ${c.issuer}`} · until {monthFmt.format(c.notAfter)}
                </p>
              </div>
              <button
                onClick={() => {
                  removeTrusted(c.der);
                  reload();
                }}
                className="shrink-0 text-[13px] text-accent hover:underline"
              >
                Remove
              </button>
            </div>
          ))}
          {certs?.length === 0 && (
            <Row>
              <span className="text-[13px] leading-snug text-ink-2">None yet. Trust a signer from the Signatures panel, or import a certificate.</span>
            </Row>
          )}
          <ActionRow onClick={() => fileRef.current?.click()}>Import certificate…</ActionRow>
        </Group>
        <Footnote>Accepts .cer, .crt, .pem and .p7b files. Trusting a certificate authority trusts everyone it certifies.</Footnote>
        <input
          ref={fileRef}
          type="file"
          accept=".cer,.crt,.der,.pem,.p7b,.p7c"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            importCertificates(f).then(
              (n) => {
                toast(`Trusting ${n} more certificate${n === 1 ? "" : "s"}`, "ok");
                reload();
              },
              (err: Error) => toast(err.message, "warn"),
            );
          }}
        />
      </section>
    </Sheet>
  );
}

// ---------- Placing a new signature ----------

// Drag on any page. Listens on the window in the capture phase so the viewer's
// own tools never see the gesture, and scrolling keeps working.
function PlacementLayer({ pending }: { pending: PendingSign }) {
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const cancel = useCallback(() => setSigning({ placing: null }), []);
  useEscape(cancel);
  // Closing or switching the document cancels placement.
  const info = useStore((s) => s.info);
  const first = useRef(info);
  useEffect(() => {
    if (info !== first.current) cancel();
  }, [info, cancel]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest<HTMLElement>("[data-page]");
      if (!el || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const page = Number(el.dataset.page);
      const r = el.getBoundingClientRect();
      const start = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY };
      setBox(start);
      const move = (ev: PointerEvent) => setBox({ ...start, x1: ev.clientX, y1: ev.clientY });
      const up = async (ev: PointerEvent) => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        setBox(null);
        const info = get().info?.pages[page];
        if (!info) return;
        const scale = r.width / info.width;
        const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
        const xs = [start.x0, ev.clientX].map((x) => clamp((x - r.left) / scale, info.width));
        const ys = [start.y0, ev.clientY].map((y) => clamp((y - r.top) / scale, info.height));
        let rect: Rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        // A click places a standard-size box centred on the pointer.
        if (rect[2] - rect[0] < 24 || rect[3] - rect[1] < 12) rect = [xs[0] - 90, ys[0] - 30, xs[0] + 90, ys[0] + 30];
        const id = (await listIds()).find((i) => i.id === pending.idKey);
        setSigning({ placing: null });
        if (id) await sign(id, { ...pending, page, rect });
      };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, [pending]);

  return (
    <>
      <style>{"[data-page], [data-page] * { cursor: crosshair !important; }"}</style>
      <div className="glass animate-rise fixed top-[60px] left-1/2 z-50 flex h-10 -translate-x-1/2 items-center gap-3 rounded-full pr-1.5 pl-4 text-[13px] text-ink">
        Drag a box where the signature goes
        <button onClick={cancel} className="rounded-full px-3 py-1 text-[13px] font-medium text-accent hover:bg-accent/10">
          Cancel
        </button>
      </div>
      {box && (
        <div
          className="pointer-events-none fixed z-40 rounded-[3px] border-[1.5px] border-accent bg-accent/10"
          style={{ left: Math.min(box.x0, box.x1), top: Math.min(box.y0, box.y1), width: Math.abs(box.x1 - box.x0), height: Math.abs(box.y1 - box.y0) }}
        />
      )}
    </>
  );
}

export default function SigningSheets() {
  const sheet = useSigning((s) => s.sheet);
  const placing = useSigning((s) => s.placing);
  return (
    <>
      {sheet === "sign" && <SignSheet />}
      {sheet === "ids" && <IdsSheet />}
      {sheet === "trust" && <TrustSheet />}
      {placing && <PlacementLayer pending={placing} />}
    </>
  );
}
