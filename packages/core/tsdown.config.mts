import { defineConfig } from "tsdown";

export default defineConfig({
  clean: true,
  dts: false,
  entry: ["src/index.ts"],
  fixedExtension: false,
  format: ["cjs", "esm"],
  outExtensions: ({ format }) => ({
    js: format === "es" ? ".mjs" : ".js",
  }),
  sourcemap: true,
});
