import { createSampleProjectSnapshot } from "./src/core/sample-project";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "path";

/** Browser-mock development surface: exercises the renderer without installing or launching Electron. */
export default defineConfig({
  root: resolve(__dirname, "src/renderer"),
  publicDir: resolve(__dirname, "resources/demo"),
  plugins: [react(), tailwindcss(), {
    name: "hotclip-local-demo",
    configureServer(server) {
      for (const locale of ["en", "zh"] as const) {
        server.middlewares.use("/__hotclip-demo-" + locale + ".json", (_req, res) => {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(createSampleProjectSnapshot({ locale, sourcePath: "/hotclip-demo-60s.mp4" })));
        });
      }
    },
  }],
  resolve: {
    alias: {
      "@": resolve(__dirname, "src/renderer/src"),
    },
  },
});
