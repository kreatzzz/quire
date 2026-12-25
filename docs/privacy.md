# Privacy

Quire has no accounts, analytics or telemetry. Your PDFs are opened, edited and saved on your device and are never uploaded.

## Kept on your device

Recent files and their thumbnails, favorites, reading positions, settings, your drawn signature, digital IDs and certificates you trust. The text read from scanned pages is kept too, so a scan is read only once: for the 40 scanned documents used last, and never for a file that needs a password. In a browser, clearing the site's data removes all of it.

## Network requests

| When | Where | What is sent |
| --- | --- | --- |
| Starting the desktop app, and once a day while it runs, with **Check automatically** on. Turn it off under **Updates** on the home screen | GitHub | A plain request for the latest version number. Nothing about you or your documents. A new version downloads only when you choose **Update** |
| Checking a signature with **Check revocation online** on | The certificate authority named in the certificate | The certificate's identifier. This tells the authority that someone is checking it |
| Signing with a timestamp server you entered | That server | A hash of the signature, not the document |
| First use of a text recognition language other than English | jsDelivr (a public CDN) | A plain download request for the language's data, when you choose the language. Its name is in the address. English comes with Quire, and recognition itself runs on your device |

Read aloud uses your system's voices. Some browsers offer voices that process text online; choose a local voice if that matters to you.
