import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  publicDir: false,
  build: {
    outDir: resolve(import.meta.dirname, "dist"),
    emptyOutDir: false,
    target: "es2022",
    lib: {
      entry: resolve(import.meta.dirname, "src/content/content.ts"),
      formats: ["iife"],
      name: "AutoApplyContent",
      fileName: () => "content.js",
    },
  },
});
