# /// script
# dependencies = ["reportlab", "pyhanko", "pyhanko-certvalidator", "cryptography"]
# ///
"""Builds test PDFs for Quire: a long doc with outline and form fields, and signed variants."""
import datetime, io, os
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from cryptography import x509
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa

out = "out"
os.makedirs(out, exist_ok=True)

LOREM = ("The quire was the working unit of the medieval scriptorium: a few sheets folded "
         "together and sewn as one. Binders gathered quires into books, and readers rarely "
         "noticed the seams. A good viewer should feel the same way.").split()

def base_pdf(path, pages=12, form=True, sig_field=True):
    c = canvas.Canvas(path, pagesize=A4)
    c.setTitle("Quire sample document")
    c.setAuthor("Quire fixtures")
    c.setSubject("Rendering, search, forms and signatures")
    w, h = A4
    for i in range(pages):
        c.bookmarkPage(f"p{i}")
        c.addOutlineEntry(f"Chapter {i+1}: " + ["Gathering", "Folding", "Sewing", "Binding"][i % 4], f"p{i}", level=0)
        if i % 3 == 0:
            c.addOutlineEntry(f"Section {i+1}.1", f"p{i}", level=1)
        c.setFont("Helvetica-Bold", 22)
        c.drawString(72, h - 96, f"Chapter {i+1}")
        c.setFont("Helvetica", 11)
        y = h - 132
        for line in range(34):
            words = [LOREM[(line * 7 + k + i) % len(LOREM)] for k in range(13)]
            c.drawString(72, y, " ".join(words))
            y -= 17
        c.setFont("Helvetica", 9)
        c.drawCentredString(w / 2, 40, f"{i+1}")
        if form and i == 0:
            f = c.acroForm
            c.setFont("Helvetica", 10)
            c.drawString(72, 200, "Full name")
            f.textfield(name="full_name", x=150, y=192, width=220, height=20, borderWidth=0.5, fillColor=None)
            c.drawString(72, 170, "Agree to terms")
            f.checkbox(name="agree", x=150, y=165, size=14)
            c.drawString(72, 140, "Plan")
            f.choice(name="plan", x=150, y=134, width=120, height=20, options=["Basic", "Pro", "Team"], value="Basic")
        c.showPage()
    c.save()

def make_cert():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([
        x509.NameAttribute(NameOID.COMMON_NAME, "Ada Binder"),
        x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Quire Test Bindery"),
        x509.NameAttribute(NameOID.EMAIL_ADDRESS, "ada@example.com"),
    ])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - datetime.timedelta(days=1))
            .not_valid_after(now + datetime.timedelta(days=365))
            .add_extension(x509.KeyUsage(True, True, False, False, False, False, False, False, False), critical=True)
            .sign(key, hashes.SHA256()))
    with open(f"{out}/key.pem", "wb") as fh:
        fh.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    with open(f"{out}/cert.pem", "wb") as fh:
        fh.write(cert.public_bytes(serialization.Encoding.PEM))

def sign(src, dst, field="Signature1", page=0, box=(360, 60, 540, 120), reason="Approved for binding", new_field=True):
    from pyhanko.sign import signers, fields
    from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
    signer = signers.SimpleSigner.load(f"{out}/key.pem", f"{out}/cert.pem")
    with open(src, "rb") as fh:
        w = IncrementalPdfFileWriter(fh)
        if new_field:
            fields.append_signature_field(w, fields.SigFieldSpec(field, on_page=page, box=box))
        meta = signers.PdfSignatureMetadata(field_name=field, reason=reason, location="Lisbon")
        res = signers.sign_pdf(w, meta, signer=signer)
    with open(dst, "wb") as fh:
        fh.write(res.getvalue())

base_pdf(f"{out}/sample.pdf")
base_pdf(f"{out}/long.pdf", pages=240, form=False)
make_cert()
sign(f"{out}/sample.pdf", f"{out}/signed.pdf")

# Signed, then an incremental update adds an empty second signature field.
from pyhanko.sign import fields
from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
with open(f"{out}/signed.pdf", "rb") as fh:
    w = IncrementalPdfFileWriter(fh)
    fields.append_signature_field(w, fields.SigFieldSpec("Countersign", on_page=0, box=(360, 140, 540, 190)))
    buf = io.BytesIO()
    w.write(buf)
with open(f"{out}/signed-then-modified.pdf", "wb") as fh:
    fh.write(buf.getvalue())

# Two signers in sequence.
sign(f"{out}/signed-then-modified.pdf", f"{out}/two-signatures.pdf", field="Countersign", box=(360, 140, 540, 190), reason="Countersigned", new_field=False)

# Tampered: flip a byte inside the signed content stream area.
data = bytearray(open(f"{out}/signed.pdf", "rb").read())
idx = data.find(b"Chapter 1")
data[idx + 8] = ord("9")
open(f"{out}/tampered.pdf", "wb").write(data)

# ---------- trust, revocation and timestamps (agent: signatures) ----------
# A test CA issues a signer, a revoked signer and a TSA. OCSP responses and a
# CRL are made offline with `cryptography` and embedded two ways: in the DSS
# (PAdES LTV) and in the adbe-revocationInfoArchival signed attribute.
from cryptography.x509 import ocsp as x_ocsp
from cryptography.x509.oid import ExtendedKeyUsageOID, AuthorityInformationAccessOID

def ca_fixtures():
    from asn1crypto import ocsp as a_ocsp, crl as a_crl, x509 as a_x509
    from pyhanko.sign import signers, fields, timestamps
    from pyhanko.sign.fields import SigSeedSubFilter
    from pyhanko.sign.validation.dss import DocumentSecurityStore
    from pyhanko.pdf_utils.reader import PdfFileReader
    from pyhanko_certvalidator import ValidationContext

    now = datetime.datetime.now(datetime.timezone.utc)
    def name(cn, o="Quire Test PKI"):
        return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, cn), x509.NameAttribute(NameOID.ORGANIZATION_NAME, o)])

    root_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    root = (x509.CertificateBuilder().subject_name(name("Quire Test Root CA")).issuer_name(name("Quire Test Root CA"))
            .public_key(root_key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(now - datetime.timedelta(days=30)).not_valid_after(now + datetime.timedelta(days=3650))
            .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
            .add_extension(x509.KeyUsage(False, False, False, False, False, True, True, False, False), critical=True)
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(root_key.public_key()), critical=False)
            .sign(root_key, hashes.SHA256()))

    def leaf(cn, eku):
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        cert = (x509.CertificateBuilder().subject_name(name(cn)).issuer_name(root.subject).public_key(key.public_key())
                .serial_number(x509.random_serial_number())
                .not_valid_before(now - datetime.timedelta(days=10)).not_valid_after(now + datetime.timedelta(days=365))
                .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
                .add_extension(x509.KeyUsage(True, True, False, False, False, False, False, False, False), critical=True)
                .add_extension(x509.ExtendedKeyUsage(eku), critical=eku == [ExtendedKeyUsageOID.TIME_STAMPING])
                .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(root_key.public_key()), critical=False)
                .add_extension(x509.AuthorityInformationAccess([x509.AccessDescription(AuthorityInformationAccessOID.OCSP, x509.UniformResourceIdentifier("http://ocsp.quire.test"))]), critical=False)
                .add_extension(x509.CRLDistributionPoints([x509.DistributionPoint([x509.UniformResourceIdentifier("http://crl.quire.test/root.crl")], None, None, None)]), critical=False)
                .sign(root_key, hashes.SHA256()))
        return key, cert

    signer_key, signer_cert = leaf("Bea Signer", [ExtendedKeyUsageOID.EMAIL_PROTECTION])
    revoked_key, revoked_cert = leaf("Rex Revoked", [ExtendedKeyUsageOID.EMAIL_PROTECTION])
    tsa_key, tsa_cert = leaf("Quire Test TSA", [ExtendedKeyUsageOID.TIME_STAMPING])

    def pem(path, obj, key=False):
        with open(f"{out}/{path}", "wb") as fh:
            fh.write(obj.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()) if key else obj.public_bytes(serialization.Encoding.PEM))
    pem("ca.pem", root)
    for stem, k, c in [("bea", signer_key, signer_cert), ("rex", revoked_key, revoked_cert)]:
        pem(f"{stem}.key.pem", k, True)
        pem(f"{stem}.pem", c)

    revoked_at = now - datetime.timedelta(hours=2)
    crl = (x509.CertificateRevocationListBuilder().issuer_name(root.subject)
           .last_update(now - datetime.timedelta(hours=1)).next_update(now + datetime.timedelta(days=7))
           .add_revoked_certificate(x509.RevokedCertificateBuilder().serial_number(revoked_cert.serial_number).revocation_date(revoked_at).build())
           .sign(root_key, hashes.SHA256()))
    with open(f"{out}/ca.crl", "wb") as fh:
        fh.write(crl.public_bytes(serialization.Encoding.DER))

    def ocsp_for(cert, revoked):
        b = x_ocsp.OCSPResponseBuilder().add_response(
            cert=cert, issuer=root, algorithm=hashes.SHA1(),
            cert_status=x_ocsp.OCSPCertStatus.REVOKED if revoked else x_ocsp.OCSPCertStatus.GOOD,
            this_update=now - datetime.timedelta(minutes=5), next_update=now + datetime.timedelta(days=7),
            revocation_time=revoked_at if revoked else None, revocation_reason=None,
        ).responder_id(x_ocsp.OCSPResponderEncoding.HASH, root)
        return a_ocsp.OCSPResponse.load(b.sign(root_key, hashes.SHA256()).public_bytes(serialization.Encoding.DER))

    a_root = a_x509.Certificate.load(root.public_bytes(serialization.Encoding.DER))
    a_crl_obj = a_crl.CertificateList.load(crl.public_bytes(serialization.Encoding.DER))

    def pki_sign(src, dst, stem, field, box, subfilter=SigSeedSubFilter.PADES, timestamper=None, vc=None):
        s = signers.SimpleSigner.load(f"{out}/{stem}.key.pem", f"{out}/{stem}.pem", ca_chain_files=(f"{out}/ca.pem",))
        with open(src, "rb") as fh:
            w = IncrementalPdfFileWriter(fh)
            fields.append_signature_field(w, fields.SigFieldSpec(field, on_page=0, box=box))
            meta = signers.PdfSignatureMetadata(field_name=field, reason="Test PKI", subfilter=subfilter,
                                                embed_validation_info=vc is not None, validation_context=vc)
            res = signers.sign_pdf(w, meta, signer=s, timestamper=timestamper)
        with open(dst, "wb") as fh:
            fh.write(res.getvalue())

    def add_dss(path, ocsps):
        with open(path, "rb") as fh:
            data = io.BytesIO(fh.read())
        sig = PdfFileReader(data).embedded_signatures[-1]
        DocumentSecurityStore.add_dss(data, sig.pkcs7_content, certs=[a_root], ocsps=ocsps, crls=[a_crl_obj])
        with open(path, "wb") as fh:
            fh.write(data.getvalue())

    box = (60, 60, 240, 120)
    # Chains to the test CA; no revocation information.
    pki_sign(f"{out}/sample.pdf", f"{out}/ca-signed.pdf", "bea", "Signature1", box)
    # Same, plus a DSS with a good OCSP response and the CRL (PAdES B-LT style).
    pki_sign(f"{out}/sample.pdf", f"{out}/ca-signed-ltv.pdf", "bea", "Signature1", box)
    add_dss(f"{out}/ca-signed-ltv.pdf", [ocsp_for(signer_cert, False)])
    # Revocation info inside the signature (adbe-revocationInfoArchival).
    vc = ValidationContext(trust_roots=[a_root], crls=[a_crl_obj], ocsps=[ocsp_for(signer_cert, False)], allow_fetching=False)
    pki_sign(f"{out}/sample.pdf", f"{out}/ca-signed-adbe.pdf", "bea", "Signature1", box, subfilter=SigSeedSubFilter.ADOBE_PKCS7_DETACHED, vc=vc)
    # Revoked two hours before signing; the DSS says so (OCSP and CRL).
    pki_sign(f"{out}/sample.pdf", f"{out}/ca-revoked.pdf", "rex", "Signature1", box)
    add_dss(f"{out}/ca-revoked.pdf", [ocsp_for(revoked_cert, True)])
    # Signature timestamp from an in-process TSA, then a document timestamp.
    tsa = timestamps.DummyTimeStamper(tsa_cert=a_x509.Certificate.load(tsa_cert.public_bytes(serialization.Encoding.DER)),
                                      tsa_key=__import__("asn1crypto.keys").keys.PrivateKeyInfo.load(tsa_key.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())),
                                      certs_to_embed=[a_root])
    pki_sign(f"{out}/sample.pdf", f"{out}/ca-timestamped.pdf", "bea", "Signature1", box, timestamper=tsa)
    from pyhanko.sign.signers.pdf_signer import PdfTimeStamper
    with open(f"{out}/ca-timestamped.pdf", "rb") as fh:
        w = IncrementalPdfFileWriter(fh)
        buf = PdfTimeStamper(tsa).timestamp_pdf(w, md_algorithm="sha256", validation_context=ValidationContext(trust_roots=[a_root], allow_fetching=False))
    with open(f"{out}/doc-timestamp.pdf", "wb") as fh:
        fh.write(buf.getvalue())

ca_fixtures()
print("ok")
