import { defineConfig } from "tsdown";

const isProduction = process.env.NODE_ENV === "production";

export default defineConfig({
  clean: true,
  dts: false,
  entry: ["src/index.ts"],
  fixedExtension: false,
  format: ["cjs", "esm"],
  minify: isProduction,
  outExtensions: ({ format }) => ({
    js: format === "es" ? ".mjs" : ".js",
  }),
  sourcemap: true,
});
