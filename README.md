<div align="center">

<img src="public/icon.svg" width="96" height="96" alt="">

# Quire

A quiet, lightweight PDF viewer that reads, reviews, signs and verifies.

[Download](https://github.com/kreatzzz/quire/releases/latest) · [Features](docs/features.md) · [Shortcuts](docs/shortcuts.md) · [Contributing](CONTRIBUTING.md)

[![CI](https://github.com/kreatzzz/quire/actions/workflows/ci.yml/badge.svg)](https://github.com/kreatzzz/quire/actions/workflows/ci.yml)
[![Licence: AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-007aff)](LICENSE)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/signatures-dark.png">
  <img src="docs/images/signatures-light.png" alt="Quire with two documents open as tabs and the Signatures panel explaining who signed the first one and what changed since">
</picture>

Quire runs on [MuPDF](https://mupdf.com), the engine behind SumatraPDF. It keeps Sumatra's speed and shortcuts, and adds the parts of Acrobat people actually use. There is no account and no telemetry, and your documents never leave your device.

*A quire is a set of sheets folded together, the unit a book is sewn from.*

## What it does

- **Read** with tabs, favorites, book view, presentation mode and page themes. Each file reopens where you left off.
- **Check signatures** in plain words: who signed, whether the certificate was valid, and what changed afterwards. Quire recognises the EU and Swiss trusted lists and the government roots of India and the US.
- **Sign** with a digital ID (PAdES), or draw your signature and place it.
- **Review** with highlights, notes, shapes, stamps and comment threads that Acrobat can read.
- **Edit** by filling forms, redacting for real, and reordering, combining or splitting pages.
- **Convert and protect** with pictures to PDF, pages to pictures, page numbers, watermarks and passwords.
- **Find more** with text recognition for scans, document compare and read aloud.

The [feature guide](docs/features.md) has the details and the known limits.

## Install

Get the installer for your system from the [latest release](https://github.com/kreatzzz/quire/releases/latest).

| System | File |
| --- | --- |
| Windows 10 and 11 | `.exe`, or `.msi` for managed installs |
| macOS, Apple silicon and Intel | `.dmg` |
| Debian and Ubuntu | `.deb` |
| Fedora and openSUSE | `.rpm` |
| Other Linux | `.AppImage` |

The installers aren't signed with a paid developer certificate yet, so your system will warn you the first time:

- **Windows:** choose **More info**, then **Run anyway**.
- **macOS:** open Quire once, then go to **System Settings → Privacy & Security** and choose **Open Anyway**.

After that, Quire finds new versions itself and offers to restart into them. The `.deb` and `.rpm` packages link to the download instead.

Each release includes `SHA256SUMS.txt` to check your download against.

Quire also runs in the browser. Build it with the steps below, host `dist/` anywhere static, and install it from Chrome or Edge to open PDFs from your file manager.

## Light by design

| Measure | Result | Budget |
| --- | --- | --- |
| JavaScript at start-up (gzip) | 119 KB | 120 KB |
| Home screen ready | 84 ms | 1 s |
| First page of a 20-page PDF | 136 ms | 0.5 s |
| First page of a 1,000-page PDF | 176 ms | 1.5 s |

The MuPDF engine (about 3.5 MB with brotli) loads in the background. These are medians from headless Chromium on a 4-core Arm server, with the engine already loaded for the two page timings. `bun run bench` measures them again and fails if one goes over budget. See the [full results](bench/RESULTS.md).

## Build it yourself

You need [Bun](https://bun.sh).

```sh
git clone https://github.com/kreatzzz/quire.git
cd quire
bun install
bun run dev      # http://127.0.0.1:5173
bun run build    # static files in dist/
```

For the desktop app, tests and project layout, see the [development guide](docs/development.md).

## Contributing

You don't need to write code to help: report a bug, suggest an idea, or tell us how Quire runs on your computer. [CONTRIBUTING.md](CONTRIBUTING.md) shows where to start and lists some gaps that are open to anyone. Please report security problems [privately](SECURITY.md).

## Licence

[AGPL-3.0-or-later](LICENSE), the same as MuPDF. [Third-party software](THIRD_PARTY.md) keeps its own licences.
