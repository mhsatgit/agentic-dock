import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: "localhost",
    port: 5174,
    strictPort: true,
    cors: true,
  },
  preview: {
    host: "localhost",
    port: 4174,
    strictPort: true,
    cors: true,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
