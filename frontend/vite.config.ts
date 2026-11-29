import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, resolve(projectRoot, ".."), "");

  const host = env.HOST || "127.0.0.1";
  const port = env.PORT || "3000";

  return {
    plugins: [react()],
    server: {
      host: "127.0.0.1",
      port: 5173,
      strictPort: true,
      proxy: {
        "/api": {
          target: `http://${host}:${port}`,
          changeOrigin: true,
          headers: env.CODEPILOT_API_KEY
            ? { "x-api-key": env.CODEPILOT_API_KEY }
            : {},
        },
      },
    },
  };
});
