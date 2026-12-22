# Security policy

Quire opens untrusted files and tells people whether to believe a signature, so security reports get priority.

## Report a problem

Please don't open a public issue. Use [private vulnerability reporting](https://github.com/kreatzzz/quire/security/advisories/new), and include a sample PDF if you can.

Especially useful reports:

- a tampered or forged document that Quire shows as intact or trusted
- redacted content that can still be recovered from the saved file
- a digital ID's private key leaving the device
- a PDF that runs code or reads other files

## Supported versions

Fixes go into the latest release only.

## Known limits

Read these before relying on a result; they are design limits, not vulnerabilities:

- The EU and Swiss trusted lists are downloaded over HTTPS when Quire is built. The lists' own XML signatures are not verified.
- The bundled lists are as old as the release you run.
- In a browser, online revocation checks are usually blocked by the certificate authority's server. Quire then says revocation wasn't checked.

Quire has not had an independent security audit.
