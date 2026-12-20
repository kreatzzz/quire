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
src/organize/             page organizer: worker ops (engine.ts), actions, Pages panel menu, lazy sheets
fixtures/make_fixtures.py builds sample, signed, modified and tampered PDFs (uv run)
scripts/*-check.ts        headless engine checks (bun scripts/engine-check.ts <pdf>)
```

## Limits

- Signatures are verified against certificates you trust on this device. Quire ships no root store, so a CA-issued signature shows "Identity not verified" until you trust its root or the signer. Revocation (OCSP/CRL) is not checked.
- Creating certificate-based digital signatures needs a private key and is not implemented yet. Drawn signatures are ink annotations.
- Page rotation, reordering and other page edits change what signers signed, so they invalidate existing signatures. Combining keeps pages but not bookmarks; extracted and split files keep only their pages.
- Up to 16 tabs. Background tabs keep only their MuPDF document and bytes (no page caches or bitmaps), so memory grows with file size, not with pages read.
- Browsers keep Ctrl+T, Ctrl+W, Ctrl+Tab and Ctrl+Shift+T for their own tabs (installed web apps may too), so in a browser use ⌘/Ctrl O, the palette or the tab strip. The desktop app receives them all.
- Recent files reopen without a prompt only in Chromium browsers, which can keep file handles. Elsewhere, clicking a recent file asks you to pick it again.
- MuPDF's WASM build is about 3.6 MB with brotli compression and loads once. The UI bundle is about 100 KB gzipped.

MuPDF is AGPL-3.0, so Quire is distributed under AGPL-3.0 as well.
