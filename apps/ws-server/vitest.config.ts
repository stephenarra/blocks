import { fileURLToPath } from "url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      yjs: fileURLToPath(
        new URL("../../node_modules/yjs/dist/yjs.cjs", import.meta.url)
      ),
    },
  },
  test: {
    environment: "node",
  },
});
