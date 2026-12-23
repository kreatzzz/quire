# Privacy

Quire has no accounts, analytics or telemetry. Your PDFs are opened, edited and saved on your device and are never uploaded.

## Kept on your device

Recent files and their thumbnails, favorites, reading positions, settings, your drawn signature, digital IDs and certificates you trust. In a browser, clearing the site's data removes all of it.

## Network requests

| When | Where | What is sent |
| --- | --- | --- |
| Starting the desktop app, and once a day while it runs, with **Check automatically** on. Turn it off under **Updates** on the home screen | GitHub | A plain request for the latest version number. Nothing about you or your documents. A new version downloads only when you choose **Update** |
| Checking a signature with **Check revocation online** on | The certificate authority named in the certificate | The certificate's identifier. This tells the authority that someone is checking it |
| Signing with a timestamp server you entered | That server | A hash of the signature, not the document |
| First use of text recognition, and of each language in it | jsDelivr (a public CDN) | A plain download request for the engine and language data. The language's name is in the address. Quire asks before downloading, and recognition itself runs on your device |

Read aloud uses your system's voices. Some browsers offer voices that process text online; choose a local voice if that matters to you.
