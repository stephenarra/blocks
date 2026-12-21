import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERO_DIR = fileURLToPath(
  new URL("../../public/models/village/hero/", import.meta.url)
);
const MANIFEST_PATH = join(HERO_DIR, "manifest.json");

/** Mobile download budget for a single hero GLB: 1.2 MiB (~1.26 MB). */
const MAX_HERO_GLB_BYTES = Math.round(1.2 * 1024 * 1024);

const heroGlbFiles = (): string[] =>
  readdirSync(HERO_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".glb"))
    .map((entry) => entry.name)
    .sort();

const sizeOf = (file: string): number => statSync(join(HERO_DIR, file)).size;

interface HeroManifestAsset {
  id: string;
  filename: string;
  bytes: number;
  studio: { id: string; label: string; kind: string } | null;
}

const readManifest = (): { assets: HeroManifestAsset[] } =>
  JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as { assets: HeroManifestAsset[] };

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

  it("lists every hero GLB in manifest.json with bytes matching disk", () => {
    const files = heroGlbFiles();
    const manifest = readManifest();
    expect(Array.isArray(manifest.assets)).toBe(true);

    const manifestFiles = manifest.assets.map((asset) => asset.filename).sort();
    expect(manifestFiles).toEqual(files);

    for (const asset of manifest.assets) {
      expect(asset.id).toBe(asset.filename.replace(/\.glb$/i, ""));
      expect(asset.bytes).toBe(sizeOf(asset.filename));
      if (asset.studio) {
        expect(asset.studio.id).toEqual(expect.any(String));
        expect(asset.studio.label).toEqual(expect.any(String));
        expect(["building", "critter"]).toContain(asset.studio.kind);
      }
    }
  });
});
