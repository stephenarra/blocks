import { fileURLToPath } from "url";
import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@/": fileURLToPath(new URL("./src/", import.meta.url)),
      "@blocks/core": fileURLToPath(
        new URL("../../packages/core/src/index.ts", import.meta.url)
      ),
    },
    dedupe: ["yjs", "three", "valtio"],
  },
  test: {
    globals: true,
    setupFiles: ["src/test/helpers/setup.ts"],
    environment: "jsdom",
    environmentMatchGlobs: [["src/**/*.test.ts", "node"]],
    exclude: [...configDefaults.exclude, "**/playwright/**", "src/server"],
    pool: "forks",
    environmentOptions: {
      jsdom: {
        resources: "usable",
      },
    },
  },
});
