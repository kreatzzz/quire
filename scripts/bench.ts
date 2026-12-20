// Performance benchmark: `bun run bench` (add --no-build to reuse dist/).
// Builds Quire, serves dist/ with `vite preview` on 127.0.0.1:5184, drives headless Chromium
// with Playwright, and writes medians of 3 runs to bench/RESULTS.md.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { chromium, type Browser, type CDPSession, type Page } from "playwright";

const PORT = 5184;
const URL_ = `http://127.0.0.1:${PORT}/`;
const RUNS = 3;
const FIX = "fixtures/out/bench";
const KB = 1024;
const MB = 1024 * 1024;

const BUDGET = {
  initialJsGzipKB: 120,
  homeMs: 1000,
  firstPageMs: 500,
  firstPageLargeMs: 1500,
  heapAfterLargeMB: 250,
};

const run = (cmd: string, args: string[]) => {
  const r = spawnSync(cmd, args, { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed`);
};
const median = (xs: number[]) => {
  const ok = xs.filter(Number.isFinite).sort((a, b) => a - b);
  return ok.length ? ok[Math.floor(ok.length / 2)] : NaN;
};

// ---------- build, fixtures and bundle sizes ----------

if (!process.argv.includes("--no-build")) run("bun", ["run", "build"]);
run("bun", ["scripts/bench-fixtures.ts"]);
if (!existsSync(`${FIX}/text-20.pdf`)) throw new Error("bench fixtures missing");

interface Chunk {
  file: string;
  raw: number;
  gzip: number;
  brotli: number;
}
const size = (file: string): Chunk => {
  const buf = readFileSync(`dist/${file}`);
  return {
    file,
    raw: buf.length,
    gzip: gzipSync(buf, { level: 9 }).length,
    brotli: brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
  };
};
const chunks = readdirSync("dist/assets")
  .filter((f) => /\.(js|css|wasm)$/.test(f))
  .map((f) => size(`assets/${f}`))
  .sort((a, b) => b.raw - a.raw);
// Initial load: what index.html pulls in before any code runs (entry, preloads, CSS).
const html = readFileSync("dist/index.html", "utf8");
const initial = new Set([...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]));
const sum = (files: Chunk[], k: "raw" | "gzip" | "brotli") => files.reduce((n, c) => n + c[k], 0);
const initialJs = chunks.filter((c) => initial.has(c.file) && c.file.endsWith(".js"));
const initialCss = chunks.filter((c) => initial.has(c.file) && c.file.endsWith(".css"));

// ---------- server and browser ----------

const server = spawn("bunx", ["vite", "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { stdio: "ignore" });
const stop = () => server.kill();
process.on("exit", stop);
for (let i = 0; ; i++) {
  try {
    if ((await fetch(URL_)).ok) break;
  } catch {
    if (i > 100) throw new Error("vite preview did not start");
    await new Promise((r) => setTimeout(r, 100));
  }
}

const browserVersion = await (async () => {
  const b = await chromium.launch();
  const v = b.version();
  await b.close();
  return v;
})();

// Resident memory of Chromium's processes, read from /proc (Linux only).
async function rss(browser: Browser) {
  if (process.platform !== "linux") return { renderer: NaN, total: NaN };
  const cdp = await browser.newBrowserCDPSession();
  const { processInfo } = (await cdp.send("SystemInfo.getProcessInfo")) as { processInfo: { type: string; id: number }[] };
  let renderer = 0;
  let total = 0;
  for (const p of processInfo) {
    try {
      const kb = Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${p.id}/status`, "utf8"))?.[1] ?? 0);
      total += kb * KB;
      if (p.type === "renderer") renderer += kb * KB;
    } catch {
      /* process exited */
    }
  }
  await cdp.detach();
  return { renderer, total };
}

// JS heap of the page and, once a document is open, of its worker (the worker's figure
// includes ArrayBuffer and wasm backing stores where Chromium reports them).
async function heap(cdp: CDPSession, withWorker: boolean) {
  await cdp.send("HeapProfiler.collectGarbage");
  const { metrics } = await cdp.send("Performance.getMetrics");
  const page = metrics.find((m) => m.name === "JSHeapUsedSize")?.value ?? NaN;
  return { page, worker: withWorker ? await workerHeap(cdp) : null };
}

interface WorkerHeap {
  used: number;
  backing: number;
}
// Playwright has no CDP session for workers, so talk to the worker through the page's session.
// Attach only after the engine has booted: attaching while the worker starts up stalls it.
async function workerHeap(cdp: CDPSession): Promise<WorkerHeap | null> {
  const target = { sessionId: "" };
  let id = 0;
  const waiting = new Map<number, (v: unknown) => void>();
  cdp.on("Target.attachedToTarget", (e) => {
    if (e.targetInfo.type === "worker") target.sessionId = e.sessionId;
  });
  cdp.on("Target.receivedMessageFromTarget", (e) => {
    const msg = JSON.parse(e.message) as { id?: number; result?: unknown };
    if (msg.id !== undefined) waiting.get(msg.id)?.(msg.result);
  });
  await cdp.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: false });
  if (!target.sessionId) await new Promise((r) => setTimeout(r, 500));
  const { sessionId } = target;
  if (!sessionId) return null;
  const n = ++id;
  const result = new Promise<unknown>((r) => waiting.set(n, r));
  await cdp.send("Target.sendMessageToTarget", { sessionId, message: JSON.stringify({ id: n, method: "Runtime.getHeapUsage" }) });
  const r = (await Promise.race([result, new Promise((r) => setTimeout(r, 3000))])) as { usedSize?: number; backingStorageSize?: number } | undefined;
  return r?.usedSize === undefined ? null : { used: r.usedSize, backing: r.backingStorageSize ?? NaN };
}

async function fresh() {
  const browser = await chromium.launch({ args: ["--enable-precise-memory-info"] });
  // No service worker: every run is a true cold start from the network.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: "block" });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error("page error:", e.message));
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  return { browser, page, cdp };
}

// Navigation → home screen rendered and its first frame done.
async function coldStart(page: Page) {
  // Timestamp the frame after the Open button appears, from inside the page.
  await page.addInitScript(() => {
    const w = window as unknown as { __home?: number };
    const mo = new MutationObserver(() => {
      if (![...document.querySelectorAll("button")].some((b) => b.textContent?.includes("Open PDF"))) return;
      mo.disconnect();
      requestAnimationFrame(() => setTimeout(() => (w.__home = performance.now())));
    });
    mo.observe(document, { childList: true, subtree: true });
  });
  await page.goto(URL_);
  const home = await page.waitForFunction(() => (window as unknown as { __home?: number }).__home);
  const homeMs = (await home.jsonValue()) as number;
  // The paint entry can land a moment after the frame; wait for it (buffered observer).
  const fcp = await page.evaluate(
    () =>
      new Promise<number>((r) => {
        new PerformanceObserver((l) => {
          const e = l.getEntries().find((x) => x.name === "first-contentful-paint");
          if (e) r(e.startTime);
        }).observe({ type: "paint", buffered: true });
        setTimeout(() => r(NaN), 2000);
      }),
  );
  return { homeMs, fcp };
}

// Picks a file through the hidden input and waits for the first page bitmap.
async function open(page: Page, file: string) {
  await page.evaluate(() => performance.clearMarks());
  await page.setInputFiles('input[type="file"]', file);
  await page
    .waitForFunction(() => performance.getEntriesByName("quire:first-page").length > 0, null, { polling: "raf", timeout: 60_000 })
    .catch(async (e) => {
      console.error("stuck at:", await page.evaluate(() => document.body.innerText.slice(0, 200)));
      throw e;
    });
  return page.evaluate(() => {
    const [a] = performance.getEntriesByName("quire:open");
    const [b] = performance.getEntriesByName("quire:first-page");
    return b.startTime - a.startTime;
  });
}

// Scrolls the viewer one frame at a time until page `pages` is at the top; reports frame
// times and long tasks (> 50 ms on the main thread).
async function scroll(page: Page, pages: number, pageCount: number) {
  return page.evaluate(
    async ({ pages, pageCount }) => {
      const el = [...document.querySelectorAll<HTMLElement>("div")].find((d) => d.scrollHeight > d.clientHeight * 3 && getComputedStyle(d).overflowY === "auto")!;
      const target = (el.scrollHeight * pages) / pageCount;
      const longTasks: number[] = [];
      const obs = new PerformanceObserver((l) => l.getEntries().forEach((e) => longTasks.push(e.duration)));
      obs.observe({ type: "longtask" });
      const step = el.clientHeight / 3;
      const frames: number[] = [];
      const t0 = performance.now();
      let last = t0;
      while (el.scrollTop < target - 1 && frames.length < 5000) {
        el.scrollTop = Math.min(target, el.scrollTop + step);
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        frames.push(now - last);
        last = now;
      }
      const ms = performance.now() - t0;
      await new Promise((r) => setTimeout(r, 100));
      obs.disconnect();
      frames.sort((a, b) => a - b);
      return {
        ms,
        frames: frames.length,
        p95: frames[Math.floor(frames.length * 0.95)],
        longTasks: longTasks.length,
        longTaskMs: longTasks.reduce((a, b) => a + b, 0),
      };
    },
    { pages, pageCount },
  );
}

const settle = (page: Page) => page.waitForTimeout(1500);
// The worker boots MuPDF in the background from launch; give it time to finish so
// "first page" measures opening, not booting.
const bootEngine = (page: Page) => page.waitForTimeout(2000);

type Row = Record<string, number>;
const samples: Row[] = [];
for (let i = 0; i < RUNS; i++) {
  console.log(`run ${i + 1}/${RUNS}`);
  const row: Row = {};

  // Cold start, then a normal 20-page document.
  {
    const { browser, page, cdp } = await fresh();
    const cs = await coldStart(page);
    row.homeMs = cs.homeMs;
    row.fcp = cs.fcp;
    const h = await heap(cdp, false);
    row.heapHome = h.page;
    // Straight after launch, as when the OS hands Quire a file: includes MuPDF's wasm boot.
    row.openLaunch = await open(page, `${FIX}/text-20.pdf`);
    await browser.close();
  }

  // A normal document once the engine has booted in the background.
  {
    const { browser, page } = await fresh();
    await coldStart(page);
    await bootEngine(page);
    row.openSmall = await open(page, `${FIX}/text-20.pdf`);
    await browser.close();
  }

  // 1000-page text document: open, memory, scroll 100 pages.
  {
    const { browser, page, cdp } = await fresh();
    await coldStart(page);
    await bootEngine(page);
    row.openLarge = await open(page, `${FIX}/text-1000.pdf`);
    await settle(page);
    const h = await heap(cdp, true);
    const r = await rss(browser);
    row.heapLarge = h.page;
    row.workerLarge = h.worker?.used ?? NaN;
    row.workerBackingLarge = h.worker?.backing ?? NaN;
    row.rendererLarge = r.renderer;
    row.rssLarge = r.total;
    const s = await scroll(page, 100, 1000);
    row.scrollTextMs = s.ms;
    row.scrollTextP95 = s.p95;
    row.scrollTextLong = s.longTasks;
    row.scrollTextLongMs = s.longTaskMs;
    await browser.close();
  }

  // 150-page, 56 MB image document: open, memory, scroll 100 pages.
  {
    const { browser, page, cdp } = await fresh();
    await coldStart(page);
    await bootEngine(page);
    row.openImages = await open(page, `${FIX}/images-150.pdf`);
    await settle(page);
    const h = await heap(cdp, true);
    const r = await rss(browser);
    row.heapImages = h.page;
    row.workerImages = h.worker?.used ?? NaN;
    row.workerBackingImages = h.worker?.backing ?? NaN;
    row.rendererImages = r.renderer;
    row.rssImages = r.total;
    const s = await scroll(page, 100, 150);
    row.scrollImagesMs = s.ms;
    row.scrollImagesP95 = s.p95;
    row.scrollImagesLong = s.longTasks;
    row.scrollImagesLongMs = s.longTaskMs;
    await browser.close();
  }
  samples.push(row);
}
stop();

const m = Object.fromEntries(Object.keys(samples[0]).map((k) => [k, median(samples.map((s) => s[k]))])) as Row;

// ---------- report ----------

const kb = (n: number) => `${(n / KB).toFixed(1)} KB`;
const mb = (n: number) => (Number.isFinite(n) ? `${(n / MB).toFixed(1)} MB` : "n/a");
const ms = (n: number) => `${Math.round(n)} ms`;
const verdict = (ok: boolean) => (ok ? "pass" : "**fail**");
const sha = spawnSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).stdout.trim();
const dirty = spawnSync("git", ["status", "--porcelain"], { encoding: "utf8" }).stdout.trim() ? " (with uncommitted changes)" : "";
const pdfSize = (f: string) => {
  const n = statSync(`${FIX}/${f}`).size;
  return n < MB ? kb(n) : mb(n);
};
const initialJsGzip = sum(initialJs, "gzip");

const budgets: [string, string, string, boolean][] = [
  ["Initial JS (gzip)", `≤ ${BUDGET.initialJsGzipKB} KB`, kb(initialJsGzip), initialJsGzip <= BUDGET.initialJsGzipKB * KB],
  ["Home interactive", `≤ ${BUDGET.homeMs} ms`, ms(m.homeMs), m.homeMs <= BUDGET.homeMs],
  ["First page, 20-page PDF (engine booted)", `≤ ${BUDGET.firstPageMs} ms`, ms(m.openSmall), m.openSmall <= BUDGET.firstPageMs],
  ["First page, 1000-page PDF (engine booted)", `≤ ${BUDGET.firstPageLargeMs} ms`, ms(m.openLarge), m.openLarge <= BUDGET.firstPageLargeMs],
  ["JS heap after opening 1000 pages", `≤ ${BUDGET.heapAfterLargeMB} MB`, mb(m.heapLarge), m.heapLarge <= BUDGET.heapAfterLargeMB * MB],
];

const md = `# Benchmark results

Generated by \`bun run bench\` (scripts/bench.ts). Medians of ${RUNS} runs; every run starts a fresh
headless Chromium with an empty profile and no service worker, so each is a cold start.

- Commit: ${sha}${dirty}
- Machine: ${[os.cpus()[0]?.model].find((m) => m && m !== "unknown") ?? `${os.machine()} CPU`}, ${os.cpus().length} cores, ${(os.totalmem() / 1024 ** 3).toFixed(0)} GB RAM, ${os.platform()} ${os.arch()}
- Browser: Chromium ${browserVersion} (headless shell), 1440×900 at 1×, served by \`vite preview\` on localhost (uncompressed)
- Fixtures (scripts/bench-fixtures.ts): text-20.pdf ${pdfSize("text-20.pdf")}, text-1000.pdf ${pdfSize("text-1000.pdf")}, images-150.pdf ${pdfSize("images-150.pdf")}

## Budgets

| Metric | Budget | Result | |
| --- | --- | --- | --- |
${budgets.map(([a, b, c, ok]) => `| ${a} | ${b} | ${c} | ${verdict(ok)} |`).join("\n")}

## Startup

| Metric | Median |
| --- | --- |
| First contentful paint | ${ms(m.fcp)} |
| Home interactive (Open PDF button rendered, frame done) | ${ms(m.homeMs)} |
| Page JS heap on the home screen | ${mb(m.heapHome)} |
| Initial JS, raw / gzip / brotli | ${kb(sum(initialJs, "raw"))} / ${kb(initialJsGzip)} / ${kb(sum(initialJs, "brotli"))} |
| Initial CSS, raw / gzip / brotli | ${kb(sum(initialCss, "raw"))} / ${kb(sum(initialCss, "gzip"))} / ${kb(sum(initialCss, "brotli"))} |

The MuPDF worker and its wasm are not in the initial load: the worker fetches them in the background.

## Opening and reading

"First page" is from \`openFile\` starting to the first page bitmap being drawn (User Timing marks
\`quire:open\` and \`quire:first-page\`), 2 s after launch so the engine has booted. Launched with a
file (opened as soon as the home screen renders, as the OS file handler does), the 20-page PDF's first
page takes ${ms(m.openLaunch)}, which includes MuPDF's wasm boot. Memory is measured 1.5 s after the
first page, after a forced GC.

| | text-20 | text-1000 | images-150 (${pdfSize("images-150.pdf")}) |
| --- | --- | --- | --- |
| First page | ${ms(m.openSmall)} | ${ms(m.openLarge)} | ${ms(m.openImages)} |
| Page JS heap | | ${mb(m.heapLarge)} | ${mb(m.heapImages)} |
| Worker JS heap | | ${mb(m.workerLarge)} | ${mb(m.workerImages)} |
| Worker ArrayBuffer + wasm backing stores | | ${mb(m.workerBackingLarge)} | ${mb(m.workerBackingImages)} |
| Renderer process RSS (page + worker + wasm) | | ${mb(m.rendererLarge)} | ${mb(m.rendererImages)} |
| All Chromium processes RSS | | ${mb(m.rssLarge)} | ${mb(m.rssImages)} |
| Scroll 100 pages, one step a frame | | ${ms(m.scrollTextMs)} | ${ms(m.scrollImagesMs)} |
| Scroll: 95th percentile frame | | ${ms(m.scrollTextP95)} | ${ms(m.scrollImagesP95)} |
| Scroll: long tasks (count / total) | | ${m.scrollTextLong} / ${ms(m.scrollTextLongMs)} | ${m.scrollImagesLong} / ${ms(m.scrollImagesLongMs)} |

Scrolling moves a third of the window per frame (about 18,000 px/s at 60 fps), so it measures how
well the main thread keeps up while the worker renders, not how fast every page finishes rendering.

## Chunks

| File | Raw | gzip | brotli | Initial |
| --- | --- | --- | --- | --- |
${chunks.map((c) => `| ${c.file.replace(/-[\w-]{8}\./, ".")} | ${kb(c.raw)} | ${kb(c.gzip)} | ${kb(c.brotli)} | ${initial.has(c.file) ? "yes" : ""} |`).join("\n")}

## Raw runs

| Metric | ${samples.map((_, i) => `Run ${i + 1}`).join(" | ")} |
| --- | ${samples.map(() => "---").join(" | ")} |
${Object.keys(samples[0])
  .map((k) => `| ${k} | ${samples.map((s) => (/heap|worker|renderer|rss/i.test(k) ? mb(s[k]) : /Long$/.test(k) ? String(s[k]) : ms(s[k]))).join(" | ")} |`)
  .join("\n")}
`;

mkdirSync("bench", { recursive: true });
writeFileSync("bench/RESULTS.md", md);
console.log(md);
process.exit(budgets.every((b) => b[3]) ? 0 : 1);
