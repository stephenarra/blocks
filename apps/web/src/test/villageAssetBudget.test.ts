import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERO_DIR = fileURLToPath(
  new URL("../../public/models/village/hero/", import.meta.url)
);

/** Mobile download budget for a single hero GLB: 1.2 MiB (~1.26 MB). */
const MAX_HERO_GLB_BYTES = Math.round(1.2 * 1024 * 1024);

const heroGlbFiles = (): string[] =>
  readdirSync(HERO_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".glb"))
    .map((entry) => entry.name)
    .sort();

const sizeOf = (file: string): number => statSync(join(HERO_DIR, file)).size;

describe("village hero GLB mobile asset budget", () => {
  it("keeps every hero GLB within the mobile budget", () => {
    const files = heroGlbFiles();
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const bytes = sizeOf(file);
      expect(
        bytes,
        `${file} is ${bytes} bytes; mobile ceiling is ${MAX_HERO_GLB_BYTES} bytes`
      ).toBeLessThanOrEqual(MAX_HERO_GLB_BYTES);
    }
  });
});
