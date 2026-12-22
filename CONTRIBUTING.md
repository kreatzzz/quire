# Contributing to Quire

Bug reports, fixes and ideas are welcome. For anything bigger than a small fix, open an issue first so we can agree on the approach before you spend time on it.

## Set up

You need [Bun](https://bun.sh) and, for the test PDFs, [uv](https://docs.astral.sh/uv/). `mise install` gives you the pinned Bun version.

```sh
bun install
bun run dev         # http://127.0.0.1:5173
```

The desktop app also needs Rust and your platform's build tools: see [Desktop app](docs/development.md#desktop-app).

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
