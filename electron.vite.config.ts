import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  main: {
    build: { outDir: "out/main", watch: {}, rollupOptions: { input: "src/main/index.ts" } },
    resolve: { alias: { "@shared": path.resolve("src/shared") } },
  },
  preload: {
    build: { outDir: "out/preload", watch: {}, rollupOptions: { input: "src/preload/preload.ts" } },
  },
  renderer: {
    root: "src/renderer",
    build: { outDir: "out/renderer", rollupOptions: { input: "src/renderer/index.html" } },
    plugins: [react()],
    resolve: { alias: { "@shared": path.resolve("src/shared") } },
  },
});
