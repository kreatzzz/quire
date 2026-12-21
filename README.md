# Quire

A lightweight PDF viewer built on MuPDF, the engine behind SumatraPDF. It has Sumatra's reading features, the Acrobat features people actually use, and a calm interface in Apple's design language.

- **Rendering:** MuPDF (WASM) runs in a Web Worker. Pages are virtualized. Deep zoom renders a sharp tile for the visible area instead of one huge bitmap.
- **Signature validation:** checks CMS/PKCS#7 signatures with PKI.js and WebCrypto:
  - byte-range integrity and signer-certificate checks
  - whether the certificate was valid at signing time
  - RFC 3161 timestamps
  - DocMDP certification level
  - whether the document changed after signing, with a **View signed version** action that opens the exact bytes the signer saw
  - per-device trusted certificates
  - trust from **government trust lists** (EU, Switzerland, India, US federal; on by default, built into `public/trust/` by `bun scripts/build-trust.ts`, loaded only when verifying), with key usage and extended key usage checks; each signature says where its trust comes from
  - **revocation** from OCSP responses and CRLs embedded in the document (DSS or the signature), with optional online OCSP/CRL checks in Trust settings
  - RFC 3161 signature timestamps give the validation time; document timestamps (ETSI.RFC3161) are recognised
- **Digital signatures:** sign with a digital ID (PAdES, ETSI.CAdES.detached, signing-certificate-v2) in an empty signature field or a box you drag. The appearance shows your name, date, reason and location, and can include your drawn signature. Optional certification (DocMDP) and a timestamp server (PAdES B-T). Each signature is an incremental update, so earlier signatures stay valid.
- **Digital IDs:** import a .p12/.pfx (including legacy 3DES/RC2 files) or create a self-signed RSA-2048 or ECDSA P-256 ID. The private key is non-extractable and stays in this browser (IndexedDB); a .p12 backup can be saved when the ID is created. Trust settings manage the certificates you trust (.cer, .crt, .pem, .p7b).
- **Forms:** text fields, checkboxes, radio buttons and choice fields.
- **Comments:** highlight, underline, strike-out, sticky notes and freehand ink, with undo and redo.
- **Fill & sign:** draw your signature once, then place it anywhere or in an empty signature field.
- **Redaction:** mark text or areas, then apply. Applying removes the content underneath; it doesn't just cover it.
- **Saving:** saves are incremental, so existing signatures stay valid. Flattened export and print are also available.
- **Reading (from Sumatra):** single page, two pages, or book view (cover alone); continuous or one-page-at-a-time scrolling; presentation mode; full screen; back/forward history; Sumatra's keyboard shortcuts.
- **Recent files:** a home screen with thumbnails; each file reopens where you left off.
- **Tabs (from Sumatra):** several documents at once, each with its own page, zoom, panel, search, selection, undo history and signatures. Switching is instant and lands on the exact scroll position. Closing an edited tab asks to save. In Chromium, last session's tabs can be reopened from the home screen.
- **Favorites (from Sumatra):** name a page with ⌘/Ctrl D; the Favorites panel and the home screen list them by document and reopen the file at that page.
- **Themes:** Auto, Light or Dark appearance, six accent colours, and page themes (Original, Paper, Calm, Night).
- **Navigation:** search with result previews, an outline, thumbnails, document info and permissions, and a command palette (⌘K).
- **Organize pages:** in the Pages panel, select thumbnails (click, Shift-click, ⌘/Ctrl-click, ⌘/Ctrl A) and drag them to reorder. Right-click for rotate, duplicate, delete, extract to a new tab, crop, and insert a blank page or another PDF's pages. Every change is one undo step. The first page change to a signed document says how many signatures it will invalidate.
- **Combine, split, reduce:** combine several PDFs into one (in a new tab); split by every N pages, page ranges or top-level bookmarks into a chosen folder (or downloads); save a reduced copy with before and after sizes. All in the palette and the Pages panel's ⋯ menu.
- **Markup (one Dock button):** rectangle, ellipse, line, arrow and text box, with colour, line width or text size. Drag to draw; with Select, drag a shape to move it or use its corner handle to resize. All are standard PDF annotations and every change can be undone.
- **Stamps:** Approved, Not Approved, Draft, Final, Confidential, For Comment, and "Reviewed <date> by <name>". A click places one. Their appearance streams are drawn by Quire, so they look the same in other readers.
- **Comment threads:** replies (/IRT) with author and date, and review status (Accepted, Rejected, Completed) stored as /State replies the way Acrobat does. The Comments panel groups threads and filters them by type and author. Your name is set at the foot of the panel.
- **XFDF:** export and import comments in Acrobat's XFDF format, including replies, status, stamps and arrow ends. Importing the same file twice adds nothing.
- **Recognize text (OCR):** makes scanned pages searchable and selectable with tesseract.js, for the current page or all pages, in English, German, French, Spanish, Italian or Portuguese. Text goes in as an invisible layer, which you can undo or save. Pages that already have text are skipped.
- **Compare with…:** pick an earlier version. The Compare panel lists changed pages with a word-level diff, added words are highlighted on the page, and you can step through the changes. The document itself is not modified.
- **Read aloud:** reads the page or the selection with the system's voices. Each word is highlighted as it is spoken, and reading continues to the next page. Play/pause, voice and speed sit in a small floating control.

## Run

```sh
bun install
bun run dev        # http://127.0.0.1:5173
bun run build      # static files in dist/; serve with any static host
```

Once installed as a PWA from the browser, Quire registers as a PDF handler.

## Make Quire your PDF app

**Web app.** In Chrome or Edge, install Quire (the Install button in *Make Quire your PDF app*, in the command palette or at the bottom of the home screen, or the browser's own install item). The installed app registers for `.pdf` through the manifest's `file_handlers`; then pick it as the default in the OS (the sheet shows the steps for Windows, macOS, ChromeOS and Linux). Several files opened at once all arrive, and a running Quire window is reused (`launch_handler: focus-existing`). File handling works only in Chromium-based browsers; Safari and Firefox can still open and drop files.

Production builds register a small service worker (`src/sw.js`). It precaches the app shell, fonts and MuPDF's wasm in a cache named after a hash of the built files, so Quire opens offline and old caches are dropped on update. Trust lists in `public/trust/` are cached the first time they are used. Documents are never cached. Icons are generated from `public/icon.svg` by `bun scripts/icons.ts` (PNG, maskable and the desktop icon set) and committed.

**Desktop app (Tauri v2).** `src-tauri/` wraps the same build in a native window. The installers associate `.pdf` (role Viewer), a second launch hands its files to the running window (single-instance), and macOS "Open With" events are handled. `src/native.ts` loads the Tauri APIs only inside the desktop app: native save dialogs back the existing save code, links open in the default browser, and `fetch` from that module bypasses CORS for revocation and timestamp requests. File access is limited to files the OS opened or the user chose in a dialog.

Installers are built in CI by `.github/workflows/desktop.yml` (push a `v*` tag, or run it by hand): macOS universal `.dmg`, Windows `.msi` and NSIS `.exe`, Linux `.deb` and `.AppImage` for x64 and arm64, attached to a draft release. To build locally you need Rust (`rustup`), and on Debian/Ubuntu:

```sh
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
bun install
bunx tauri dev      # uses the dev server on 127.0.0.1:5173
bunx tauri build    # installers in src-tauri/target/release/bundle/
```

macOS needs the Xcode command line tools; Windows needs the Visual Studio C++ build tools and WebView2 (preinstalled on Windows 11).

## Benchmarks

```sh
bun run bench              # build, generate fixtures, run, write bench/RESULTS.md
bun run bench --no-build   # reuse dist/
```

`scripts/bench-fixtures.ts` builds deterministic test files with MuPDF (a 20-page and a 1000-page text PDF, and a 150-page, 56 MB scanned-style PDF). `scripts/bench.ts` serves `dist/` with `vite preview` on 127.0.0.1:5184 and drives headless Chromium through Playwright (`bunx playwright install chromium-headless-shell` once). It measures bundle sizes, cold start, open to first page, memory and scrolling 100 pages, takes the median of 3 runs, checks budgets, and exits non-zero if one fails. Latest results: [bench/RESULTS.md](bench/RESULTS.md).

## Shortcuts

| Key | Action |
| --- | --- |
| ⌘/Ctrl O, S, P | Open, save a copy, print |
| ⌘/Ctrl F or `/` | Find. Enter / Shift+Enter (or F3) steps through results |
| ⌘/Ctrl K | Command palette (type a number to jump to that page) |
| ⌘/Ctrl T or O, ⌘/Ctrl W | Open in a new tab, close the tab |
| Ctrl Tab / Ctrl ⇧Tab, Ctrl PgDn / PgUp | Next / previous tab |
| ⌘/Ctrl ⇧T | Reopen the last closed tab |
| ⌘/Ctrl D | Add the current page to Favorites |
| `n` / `p`, ← / → | Next / previous page (a whole spread in two-page views) |
| `j` / `k`, ↑ / ↓, Space / ⇧Space | Scroll a line / a screen |
| Home / End, `g` | First / last page, go to page |
| Alt ← / Alt → | Back / forward after a jump |
| ⌘/Ctrl + / − / 0 / 1 / 2, `z` | Zoom in / out, fit width, actual size, fit page; `z` cycles fits |
| ⌘/Ctrl 6 / 7 / 8, `c` | Single page, two pages, book view; toggle continuous scroll |
| F5 or ⌘/Ctrl L | Presentation (click or →/Space to advance, Esc to leave) |
| F11 or ⌘/Ctrl ⇧F | Full screen |
| `i` | Night pages on or off |
| `V` `H` `U` `T` `D` `S` `R` | Select, pan, highlight, note, draw, sign, redact |
| `M` `O` `L` `A` `B` | Rectangle, ellipse, line, arrow, text box |
| Alt R | Read aloud (the selection, or from the current page); again to stop |
| ⌘/Ctrl Z, ⇧Z | Undo, redo |
| ⌘/Ctrl [ / ], Ctrl ⇧− / ⇧+ | Rotate the selected pages (or the current page) left / right |
| Delete or ⌫ in the Pages panel | Delete the selected pages (asks first for five or more) |
| ⌘/Ctrl A, arrows, Esc in the Pages panel | Select all, move the selection (Shift extends), clear it |
| Enter / Esc while cropping | Crop / cancel |
| Esc | Close a menu, clear the selection, return to Select, then close the panel |

## Layout

```
src/engine/worker.ts      MuPDF in a worker: render, text, search, annotations, forms, save
src/engine/signatures.ts  signature verification (lazy-loaded, only for signed PDFs)
src/engine/client.ts      typed RPC proxy to the worker
src/viewer/               virtualized pages, tiles, selection, tools, form fields
src/ui/                   chrome: top bar, view menu, rail, panels, dock, palette, signature pad
src/recents.ts            recent files and reading positions (IndexedDB)
src/favorites.ts          named pages, beside recents in the same database
src/engine/{pki,trust,revocation,sign,ids}.ts  certificate paths, EU list, OCSP/CRL, PAdES signing, digital IDs (lazy)
src/signing/              digital-signing sheets, ID store, trust settings (lazy)
src/organize/             page organizer: worker ops (engine.ts), actions, Pages panel menu, lazy sheets
src/markup/               shapes, stamps, comment threads, XFDF, Markup menu (worker side: src/engine/markup.ts)
src/ocr/ src/compare/ src/speech/  OCR, document compare, read aloud (all lazy)
fixtures/make_fixtures.py builds sample, signed, modified and tampered PDFs (uv run)
scripts/*-check.ts        headless engine checks (bun scripts/engine-check.ts <pdf>)
```

## Limits

- Signatures are verified against certificates you trust on this device and the bundled government trust lists: the EU Trusted List (27 EU and 3 EEA countries), the Swiss trusted list, and the roots of India's CCA and the US Federal PKI (pinned by fingerprint in `scripts/build-trust.ts`). Adobe's AATL is not included: Adobe distributes it only to Acrobat and Reader, and no licence allows redistributing it. A signature from another CA shows "Identity not verified" until you trust its root.
- The EU list is stored as key hashes, so the anchor certificate must be in the signature or the DSS (or fetched through AIA when online checks are on). The list's own XML signatures are not verified when it is built. Only a synthetic EU entry has been tested, not a real qualified signature.
- Online revocation and timestamp servers usually block browser requests (CORS); then Quire says "Couldn't check online". The desktop app is not blocked.
- Smart cards and USB tokens are not supported (the `Signer` interface leaves room for them). A digital ID's backup can only be saved when it is created. PBMAC1-protected .p12 files skip the MAC check.
- The signature appearance uses Helvetica (WinAnsi), so non-Latin characters show as "?". New signature boxes on rotated pages are not rotated.
- Page rotation, reordering and other page edits change what signers signed, so they invalidate existing signatures. Combining keeps pages but not bookmarks; extracted and split files keep only their pages.
- Up to 16 tabs. Background tabs keep only their MuPDF document and bytes (no page caches or bitmaps), so memory grows with file size, not with pages read.
- Browsers keep Ctrl+T, Ctrl+W, Ctrl+Tab and Ctrl+Shift+T for their own tabs (installed web apps may too), so in a browser use ⌘/Ctrl O, the palette or the tab strip. The desktop app receives them all.
- Recent files reopen without a prompt only in Chromium browsers, which can keep file handles. Elsewhere, clicking a recent file asks you to pick it again.
- OCR downloads its engine (about 1.2 MB) and the language data (0.7–3 MB) from jsDelivr the first time; both are cached, and then it works offline. Recognition is accurate for clean scans only and runs at about 300 dpi, one page at a time. A Tauri build needs the CDN allowed in its CSP. (tesseract.js 7 can't load in-memory language data, so Quire places it in tesseract's own IndexedDB cache.)
- Compare looks at text only, word by word: it doesn't see images, layout or formatting. When two files differ in more than about 1,500 words, it compares page by page instead.
- Read aloud uses the voices your system offers; some browsers report no word positions, and then whole sentences are highlighted.
- Shapes on rotated pages are drawn unrotated. Replies have empty appearance streams, as in Acrobat, so other viewers show them only in their comment lists.
- MuPDF's WASM build is about 3.6 MB with brotli compression and loads once. The UI bundle is about 100 KB gzipped.

MuPDF is AGPL-3.0, so Quire is distributed under AGPL-3.0 as well.
