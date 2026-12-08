import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** Web app build: React client in client/, shared code in shared/, output served by the Express server. */
const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: path.resolve(root, "client"),
  plugins: [react()],
  build: {
    outDir: path.resolve(root, "dist/client"),
    emptyOutDir: true,
    sourcemap: true,
    chunkSizeWarningLimit: 900,
  },
  server: { fs: { allow: [path.resolve(root)] } },
});
