// Takes the README screenshots from dist/: `bun run build && bun run fixtures && bun run screenshots`.
// Playwright answers requests from disk, so no server is needed.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { chromium } from "playwright";

const ORIGIN = "http://localhost:9"; // never contacted; localhost makes it a secure context
const TYPES: Record<string, string> = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json",
};
const fixture = (f: string) => `fixtures/out/${f}`;

mkdirSync("docs/images", { recursive: true });
// SwiftShader composites like a GPU; the plain software path blurs wrongly at 2x.
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });

async function shot(name: string, scheme: "light" | "dark", files: string[], prepare: (page: import("playwright").Page) => Promise<void>) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: scheme, serviceWorkers: "block" });
  await context.route(`${ORIGIN}/**`, (route) => {
    const path = join("dist", new URL(route.request().url()).pathname.replace(/\/$/, "/index.html"));
    return existsSync(path) ? route.fulfill({ body: readFileSync(path), contentType: TYPES[extname(path)] }) : route.fulfill({ status: 404 });
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error(`${name}: ${e.message}`));
  await page.goto(ORIGIN);
  if (files.length) {
    await page.locator('input[type="file"]').first().setInputFiles(files.map(fixture));
    await page.getByRole("tab").nth(files.length - 1).waitFor();
  }
  await prepare(page);
  await page.waitForTimeout(1200); // rendering and transitions settle
  await page.screenshot({ path: `docs/images/${name}.png` });
  await context.close();
  console.log(`docs/images/${name}.png`);
}

const signatures = async (page: import("playwright").Page) => {
  await page.getByRole("tab").first().getByRole("button").first().click();
  await page.getByRole("button", { name: "Signatures", exact: true }).click();
  await page.getByText("Certificate", { exact: true }).first().waitFor();
};

await shot("signatures-light", "light", ["two-signatures.pdf", "long.pdf"], signatures);
await shot("signatures-dark", "dark", ["two-signatures.pdf", "long.pdf"], signatures);
await shot("pages", "light", ["sample.pdf", "long.pdf", "compare-a.pdf"], async (page) => {
  await page.getByRole("tab").first().getByRole("button").first().click();
  await page.getByRole("button", { name: "Pages", exact: true }).click();
});
await browser.close();
