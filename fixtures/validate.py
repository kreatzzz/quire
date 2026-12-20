# /// script
# dependencies = ["pyhanko", "pyhanko-certvalidator"]
# ///
"""Independent check of Quire-made signatures: validates every signature in a PDF with pyHanko.

uv run validate.py <pdf> [trusted-cert.pem|der ...]   → one JSON line per signature
"""
import json, sys
from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.sign.validation import validate_pdf_signature
from pyhanko.keys import load_cert_from_pemder
from pyhanko_certvalidator import ValidationContext

path, *trust = sys.argv[1:]
roots = [load_cert_from_pemder(p) for p in trust]
with open(path, "rb") as fh:
    r = PdfFileReader(fh)
    for sig in r.embedded_signatures:
        vc = ValidationContext(trust_roots=roots, allow_fetching=False)
        st = validate_pdf_signature(sig, vc)
        print(json.dumps({
            "field": sig.field_name,
            "intact": st.intact,
            "valid": st.valid,
            "trusted": st.trusted,
            "coverage": st.coverage.name,
            "modification": getattr(st.modification_level, "name", None),
            "subfilter": str(sig.sig_object.get("/SubFilter")),
            "signer": st.signing_cert.subject.human_friendly,
        }))
