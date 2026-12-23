# Third-party software and data

Quire is built on these projects. Their own licences apply to them.

| Component | Used for | Licence |
| --- | --- | --- |
| [MuPDF](https://mupdf.com) (Artifex) | Rendering and editing PDFs | AGPL-3.0-or-later |
| [PKI.js](https://github.com/PeculiarVentures/PKI.js), [ASN1.js](https://github.com/PeculiarVentures/ASN1.js) | Certificates and signatures | BSD-3-Clause |
| [React](https://react.dev) | Interface | MIT |
| [Tauri](https://tauri.app) | Desktop app | Apache-2.0 or MIT |
| [Lucide](https://lucide.dev) | Icons | ISC |
| [Inter](https://rsms.me/inter/) | Typeface | OFL-1.1 |
| [Tesseract.js](https://github.com/naptha/tesseract.js) and its [core](https://github.com/naptha/tesseract.js-core) | Text recognition | Apache-2.0 |
| [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) (English, `public/ocr/`) | Text recognition model | Apache-2.0 |

MuPDF's licence is why Quire is AGPL-3.0: anyone who distributes Quire, or a changed version of it, must offer the source under the same terms.

Trust data in `public/trust/` is derived from the [EU List of Trusted Lists](https://ec.europa.eu/tools/lotl/eu-lotl.xml), the [Swiss trusted list](https://trustedlist.tsl-switzerland.ch/tsl-ch.xml), India's [Controller of Certifying Authorities](https://cca.gov.in/root_certificate.html) and the US [Federal PKI](https://www.idmanagement.gov/).

SumatraPDF inspired the reading features and shortcuts. Quire contains none of its code and isn't affiliated with it, Artifex, Adobe or Apple.
