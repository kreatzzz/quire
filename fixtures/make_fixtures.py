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
print("ok")
