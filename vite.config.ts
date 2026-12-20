import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // mupdf uses top-level await to boot its WASM module.
  build: { target: "es2022" },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["mupdf"] },
});
