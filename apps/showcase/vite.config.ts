import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig(({ command }) => {
  const baseConfig = {
    server: {
      host: "127.0.0.1",
      port: 5173,
      strictPort: true,
    },
    preview: {
      host: "127.0.0.1",
      port: 4173,
      strictPort: true,
    },
    build: {
      outDir: "dist",
      emptyOutDir: true,
    },
  };

  if (command === "serve") {
    return {
      ...baseConfig,
      resolve: {
        alias: {
          "@agentic-web/dock": fileURLToPath(
            new URL("../../packages/dock/src/index.ts", import.meta.url),
          ),
        },
      },
    };
  }

  return baseConfig;
});
