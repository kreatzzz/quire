# Contributing to Quire

Thanks for helping. You don't need to write code, and first-time contributors are welcome.

## Ways to help

- **Report a bug.** [Open a bug report](https://github.com/kreatzzz/quire/issues/new?template=bug.yml) with the steps and your system. Issues are public, so never attach a private document.
- **Suggest something.** [Tell us what you're trying to do](https://github.com/kreatzzz/quire/issues/new?template=feature.yml), not only which button you'd add.
- **Try it on your computer.** Reports from Apple silicon Macs and less common Linux systems help most, including "everything worked".
- **Improve the words.** If a label, message or guide confused you, that's worth fixing.
- **Write code.** See below for where to start.

Not sure about something? [Ask a question](https://github.com/kreatzzz/quire/issues/new?template=question.yml). Report security problems [privately](SECURITY.md) instead.

## Where to start

Fix a typo or a small bug and open a pull request straight away. For anything bigger, open an issue first so we can agree on the approach before you spend time on it.

Issues marked [good first issue](https://github.com/kreatzzz/quire/labels/good%20first%20issue) or [help wanted](https://github.com/kreatzzz/quire/labels/help%20wanted) are ready to pick up: leave a comment so nobody does the same work twice. These known gaps are open too:

| Gap | Where to look |
| --- | --- |
| Watermarks accept only Latin letters | `src/tools/` |
| Shapes drawn on a rotated page come out unrotated | `src/markup/`, `src/engine/markup.ts` |
| Combining PDFs drops their bookmarks | `src/organize/engine.ts` |
| Non-Latin names show as "?" in a signature's appearance | `src/engine/sign.ts` |

The [feature guide](docs/features.md#known-limits) lists every known limit, and the [development guide](docs/development.md#layout) explains what each folder does.

## Set up

You need [Bun](https://bun.sh) and, for the test PDFs, [uv](https://docs.astral.sh/uv/). `mise install` gives you the pinned Bun version.

```sh
bun install
bun run dev         # http://127.0.0.1:5173
```

The desktop app also needs Rust and your platform's build tools: see [Desktop app](docs/development.md#desktop-app).

## Make a change

1. Fork the repository and create a branch from `main`.
2. Keep to one change per pull request. Small ones get reviewed sooner.
3. Run the checks below.
4. Open the pull request, say what changes for the person using Quire, and add light and dark screenshots if it's visible.

GitHub runs the build and engine checks on every pull request. If one fails and you're stuck, say so in the pull request and we'll work it out together.

## Before you open a pull request

```sh
bun run build       # typecheck and production build
bun run fixtures    # once: generates the test PDFs in fixtures/out
bun run check       # runs the real engine headlessly against them
```

Run `bun run bench` too if you touched rendering, start-up or dependencies. It fails when a speed, size or memory budget is exceeded.

## What fits

- **Small by default.** A feature most readers won't use loads on demand, so it costs nothing at start-up.
- **Text before decoration.** [DESIGN.md](DESIGN.md) describes the interface. Read it before changing anything visible.
- **Documents stay on the device.** Quire never uploads a PDF. New network requests need a clear reason and a mention in [docs/privacy.md](docs/privacy.md).
- **Signature results must be honest.** If Quire can't establish something, it says so. Changes to verification or trust need a case in `scripts/trust-check.ts` or `scripts/sign-check.ts`.
- **Simple code.** Prefer the plain solution, avoid `any`, and comment only what isn't obvious.

Contributions are licensed under [AGPL-3.0-or-later](LICENSE), like the rest of Quire. Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
