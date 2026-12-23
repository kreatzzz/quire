# Development

Setup and pull requests are covered in [CONTRIBUTING.md](../CONTRIBUTING.md).

## Layout

```
src/engine/worker.ts      MuPDF in a worker: render, text, search, annotations, forms, save
src/engine/signatures.ts  signature verification (lazy-loaded, only for signed PDFs)
src/engine/client.ts      typed RPC proxy to the worker
src/viewer/               virtualized pages, tiles, selection, tools, form fields
src/ui/                   chrome: top bar, view menu, rail, panels, dock, palette, signature pad
src/updates.ts            desktop updates from GitHub releases
src/recents.ts            recent files and reading positions (IndexedDB)
src/favorites.ts          named pages, beside recents in the same database
src/engine/{pki,trust,revocation,sign,ids}.ts  certificate paths, trust lists, OCSP/CRL, PAdES signing, digital IDs (lazy)
src/signing/              digital-signing sheets, ID store, trust settings (lazy)
src/organize/             page organizer: worker ops (engine.ts), actions, Pages panel menu, lazy sheets
src/markup/               shapes, stamps, comment threads, XFDF, Markup menu (worker side: src/engine/markup.ts)
src/contents/             contents from printed contents pages (nesting: levels.ts) and headings, for files without bookmarks (lazy)
src/ocr/auto.ts           reads scans in the background; ocr.ts runs the recognisers, saved.ts keeps their results
src/ocr/ src/compare/ src/speech/  OCR, document compare, read aloud (all lazy)
fixtures/make_reading_fixtures.py  damaged scans and documents with known text and contents
fixtures/make_fixtures.py builds sample, signed, modified and tampered PDFs (uv run)
scripts/*-check.ts        headless engine checks (bun scripts/engine-check.ts <pdf>)
                          OCR=real bun scripts/reading-check.ts <name> also runs the real recognition
                          (scan-book-parts and the like read a whole book and check its contents)
```

## Web app

In Chrome or Edge, install Quire (the Install button in *Make Quire your PDF app*, in the command palette or at the bottom of the home screen, or the browser's own install item). The installed app registers for `.pdf` through the manifest's `file_handlers`; then pick it as the default in the OS (the sheet shows the steps for Windows, macOS, ChromeOS and Linux). Several files opened at once all arrive, and a running Quire window is reused (`launch_handler: focus-existing`). File handling works only in Chromium-based browsers; Safari and Firefox can still open and drop files.

Production builds register a small service worker (`src/sw.js`). It precaches the app shell, fonts and MuPDF's wasm in a cache named after a hash of the built files, so Quire opens offline and old caches are dropped on update. Trust lists in `public/trust/` are cached the first time they are used. Documents are never cached. Icons are generated from `public/icon.svg` by `bun scripts/icons.ts` (PNG, maskable and the desktop icon set) and committed.

## Desktop app

`src-tauri/` wraps the same build in a native window. The installers associate `.pdf` (role Viewer), a second launch hands its files to the running window (single-instance), and macOS "Open With" events are handled. `src/native.ts` loads the Tauri APIs only inside the desktop app: native save dialogs back the existing save code, links open in the default browser, recents keep file paths (`tauri-plugin-persisted-scope` keeps those files readable; web view handles would ask permission every time), and `fetch` from that module bypasses CORS for revocation and timestamp requests. File access is limited to files the OS opened or the user chose in a dialog.

Installers are built in CI by `.github/workflows/desktop.yml` (push a `v*` tag, or run it by hand): macOS universal `.dmg`, Windows `.msi` and NSIS `.exe`, Linux `.deb`, `.rpm` and `.AppImage` for x64 and arm64. Tagged builds are attached to a draft release, with a `latest.json` that installed copies read to find updates. To build locally you need Rust (`rustup`), and on Debian/Ubuntu:

```sh
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
bun install
bunx tauri dev      # uses the dev server on 127.0.0.1:5173
bunx tauri build    # installers in src-tauri/target/release/bundle/
```

macOS needs the Xcode command line tools; Windows needs the Visual Studio C++ build tools and WebView2 (preinstalled on Windows 11).

### Default PDF app

`src-tauri/src/default_app.rs` checks and sets the default: Launch Services on macOS, GIO on Linux (an AppImage gets a launcher entry in `~/.local/share/applications`). Windows allows no app to do this, so Quire registers itself under `HKCU\Software\RegisteredApplications` and opens its page in Settings. Production builds ask once, 1.5 s after launch (`src/pwa.ts`).

### Updates

`src/updates.ts` checks `releases/latest/download/latest.json` with Tauri's updater plugin. The Windows installers, the macOS app and the AppImage replace themselves; `.deb` and `.rpm` installs link to the release page.

Every update is signed. The public key is in `src-tauri/tauri.conf.json`, and the private key is the `TAURI_SIGNING_PRIVATE_KEY` repository secret. **Installed copies accept only that key, so losing it means everyone reinstalls by hand.** Without the secret, local and fork builds work but produce no update signatures. This signature is separate from Windows and Apple code signing.

## Benchmarks

```sh
bun run bench              # build, generate fixtures, run, write bench/RESULTS.md
bun run bench --no-build   # reuse dist/
```

`scripts/bench-fixtures.ts` builds deterministic test files with MuPDF (a 20-page and a 1000-page text PDF, and a 150-page, 56 MB scanned-style PDF). `scripts/bench.ts` serves `dist/` with `vite preview` on 127.0.0.1:5184 and drives headless Chromium through Playwright (`bunx playwright install chromium-headless-shell` once). It measures bundle sizes, cold start, open to first page, memory and scrolling 100 pages, takes the median of 3 runs, checks budgets, and exits non-zero if one fails. Latest results: [bench/RESULTS.md](../bench/RESULTS.md).

## Release

1. Set the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, and move the changelog's Unreleased notes under it.
2. Refresh the trust lists: `bun scripts/build-trust.ts`, then `bun run check`.
3. Commit, then push a tag such as `v0.2.0`. The Desktop workflow drafts a release with every installer and `SHA256SUMS.txt`.
4. Try an installer, then publish the draft. Publishing is what offers the update to installed copies, so check that `latest.json` is attached.
