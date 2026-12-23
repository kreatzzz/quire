// Writes latest.json, which installed copies of Quire read to find an update.
// Usage: bun scripts/update-manifest.ts <folder of installers and .sig files> <tag>
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [dir, tag] = process.argv.slice(2);
const files = readdirSync(dir);

// Quire asks for the entry matching its system and how it was installed.
const TARGETS: [ending: string, keys: string[]][] = [
  ["x64-setup.exe", ["windows-x86_64-nsis"]],
  [".msi", ["windows-x86_64-msi"]],
  [".app.tar.gz", ["darwin-aarch64", "darwin-x86_64"]],
  ["amd64.AppImage", ["linux-x86_64-appimage"]],
  ["aarch64.AppImage", ["linux-aarch64-appimage"]],
  ["amd64.deb", ["linux-x86_64-deb"]],
  ["arm64.deb", ["linux-aarch64-deb"]],
  ["x86_64.rpm", ["linux-x86_64-rpm"]],
  ["aarch64.rpm", ["linux-aarch64-rpm"]],
];

const platforms: Record<string, { url: string; signature: string }> = {};
for (const [ending, keys] of TARGETS) {
  const found = files.filter((f) => f.endsWith(ending));
  if (found.length !== 1) throw new Error(`Expected one *${ending}, found ${found.length}`);
  const signature = readFileSync(join(dir, `${found[0]}.sig`), "utf8").trim();
  if (!signature) throw new Error(`${found[0]} has an empty signature`);
  for (const key of keys) platforms[key] = { url: `https://github.com/kreatzzz/quire/releases/download/${tag}/${found[0]}`, signature };
}

writeFileSync(join(dir, "latest.json"), JSON.stringify({ version: tag.replace(/^v/, ""), pub_date: new Date().toISOString(), platforms }, null, 2));
