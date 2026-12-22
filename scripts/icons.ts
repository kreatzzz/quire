// Renders the PNG app icons from public/icon.svg: `bun scripts/icons.ts`.
// Outputs are committed, so this only needs to run when the SVG changes.
import { Resvg } from "@resvg/resvg-js";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const svg = readFileSync("public/icon.svg", "utf8").trim();
const bg = svg.match(/<rect[^>]*fill="([^"]+)"/)?.[1] ?? "#1b1a17";
const glyph = svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "").replace(/<rect[^>]*\/>/, "");

// Maskable: full-bleed background, glyph shrunk into the 80% safe zone.
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="${bg}"/><g transform="translate(512 512) scale(0.86) translate(-512 -512)">${glyph}</g></svg>`;

const png = (src: string, size: number) => new Resvg(src, { fitTo: { mode: "width", value: size } }).render().asPng();
const out: [string, string, number][] = [
  ["public/icon-192.png", svg, 192],
  ["public/icon-512.png", svg, 512],
  ["public/icon-maskable-512.png", maskable, 512],
  ["public/apple-touch-icon.png", maskable, 180], // iOS rounds corners itself
  ["src-tauri/icons/source.png", svg, 1024],
];
mkdirSync("src-tauri/icons", { recursive: true });
for (const [path, src, size] of out) {
  writeFileSync(path, png(src, size));
  console.log(path);
}

// Desktop icon set (.icns, .ico, sized PNGs) via the Tauri CLI; needs no Rust.
execFileSync("bunx", ["tauri", "icon", "src-tauri/icons/source.png", "-o", "src-tauri/icons"], { stdio: "inherit" });
// Desktop only: drop the mobile and Windows Store sets.
for (const f of readdirSync("src-tauri/icons")) {
  if (f === "android" || f === "ios" || f.startsWith("Square") || f === "StoreLogo.png") rmSync(`src-tauri/icons/${f}`, { recursive: true });
}
