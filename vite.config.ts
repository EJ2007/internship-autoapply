import { defineConfig } from "vite";
import { resolve } from "node:path";

// Builds the options page and the background service worker (ES modules).
// The content script is built separately as an IIFE (see vite.content.config.ts),
// because Chrome content scripts cannot be ES modules.
export default defineConfig({
  root: resolve(import.meta.dirname, "src"),
  publicDir: resolve(import.meta.dirname, "public"),
  build: {
    outDir: resolve(import.meta.dirname, "dist"),
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: {
      input: {
        options: resolve(import.meta.dirname, "src/options/index.html"),
        background: resolve(import.meta.dirname, "src/background.ts"),
      },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "chunks/[name].js",
        assetFileNames: "assets/[name][extname]",
      },
    },
  },
});
