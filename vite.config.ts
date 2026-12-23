import { defineConfig, type Plugin, type ResolvedConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

// Writes dist/sw.js from src/sw.js with the list of built files to precache.
// The cache version is a hash of their contents, so it changes only when they do.
function serviceWorker(): Plugin {
  let config: ResolvedConfig;
  return {
    name: "quire-sw",
    apply: "build",
    configResolved: (c) => void (config = c),
    closeBundle() {
      const out = config.build.outDir;
      const files = (readdirSync(out, { recursive: true, withFileTypes: true }) as import("node:fs").Dirent[])
        .filter((d) => d.isFile())
        .map((d) => relative(out, join(d.parentPath, d.name)).split(sep).join("/"))
        // trust/ (signature roots) and text recognition, megabytes each, are cached on first use instead; see src/sw.js.
        .filter((f) => f !== "sw.js" && f !== "index.html" && !f.endsWith(".map") && !/^(trust|ocr)\/|^assets\/(tesseract-core|worker\.min)/.test(f))
        .sort();
      const hash = createHash("sha256");
      for (const f of [...files, "index.html"]) hash.update(f).update(readFileSync(join(out, f)));
      const assets = ["/", ...files.map((f) => `/${f}`)];
      const sw = readFileSync("src/sw.js", "utf8")
        .replace("__QUIRE_VERSION__", hash.digest("hex").slice(0, 12))
        .replace("__QUIRE_ASSETS__", JSON.stringify(assets));
      writeFileSync(join(out, "sw.js"), sw);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  // mupdf uses top-level await to boot its WASM module.
  build: { target: "es2022" },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["mupdf"] },
});
