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

/**
 * Triangle budgets per hero asset category.
 *
 * Live-village target: keep rendered village geometry light — roughly ≤ 15k
 * triangles per cast character/critter at full detail, ≤ 12k per building or
 * prop, and use distant LODs (well under 4k) wherever the scene composes far
 * views. The `hero/` manifest records the full authored Hero Studio GLB (all
 * near/far LODs, ink outlines, and carried props), so these hero-category
 * ceilings add ~30% headroom over the current assets: enough to pass while
 * still catching a runaway export. `heroCottage` is the documented exception
 * because `cottage.glb` packs its near + distant LODs (62,159 tris) in one
 * file. Any new GLB must be assigned to a category below.
 */
const TRIANGLE_BUDGETS = {
  critter: {
    maxTriangles: 16_000,
    files: [
      "badger-mixamo.glb",
      "fox-mixamo.glb",
      "mouse-mixamo.glb",
      "otter-mixamo.glb",
      "rabbit-mixamo.glb",
    ],
  },
  character: {
    maxTriangles: 18_000,
    files: [
      "briar.glb",
      "clara.glb",
      "finch.glb",
      "harlan.glb",
      "milo.glb",
      "oren.glb",
      "pip.glb",
      "rook.glb",
      "wren.glb",
    ],
  },
  building: {
    maxTriangles: 18_000,
    files: ["hall.glb", "market.glb", "watermill.glb"],
  },
  heroCottage: {
    maxTriangles: 70_000,
    files: ["cottage.glb"],
  },
  environment: {
    maxTriangles: 12_000,
    files: [
      "bridge.glb",
      "brook-willow.glb",
      "goods.glb",
      "hearth-bench.glb",
      "rabbit-cloth.glb",
      "river-dock.glb",
      "river-lantern.glb",
      "river-raft.glb",
      "rook-staff.glb",
    ],
  },
} as const;

type HeroCategory = keyof typeof TRIANGLE_BUDGETS;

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
  triangles: number;
  meshes: number;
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
      expect(Number.isInteger(asset.triangles)).toBe(true);
      expect(asset.triangles).toBeGreaterThan(0);
      expect(Number.isInteger(asset.meshes)).toBe(true);
      expect(asset.meshes).toBeGreaterThan(0);
      if (asset.studio) {
        expect(asset.studio.id).toEqual(expect.any(String));
        expect(asset.studio.label).toEqual(expect.any(String));
        expect(["building", "critter"]).toContain(asset.studio.kind);
      }
    }
  });

  it("categorizes every hero GLB in exactly one triangle-budget category", () => {
    const manifest = readManifest();
    const categorizedFiles = (
      Object.keys(TRIANGLE_BUDGETS) as HeroCategory[]
    ).flatMap((category) => [...TRIANGLE_BUDGETS[category].files]);

    expect(new Set(categorizedFiles).size).toBe(categorizedFiles.length);
    expect([...categorizedFiles].sort()).toEqual(
      manifest.assets.map((asset) => asset.filename).sort()
    );
  });

  it("keeps every hero asset category within its triangle budget", () => {
    const manifest = readManifest();
    const assetsByFilename = new Map(
      manifest.assets.map((asset) => [asset.filename, asset])
    );

    for (const category of Object.keys(TRIANGLE_BUDGETS) as HeroCategory[]) {
      const { maxTriangles, files } = TRIANGLE_BUDGETS[category];
      for (const filename of files) {
        const asset = assetsByFilename.get(filename);
        expect(asset, `${filename} missing from manifest.json`).toBeDefined();
        const triangles = asset?.triangles ?? 0;
        expect(
          triangles,
          `${filename} (${category}) is ${triangles} triangles; ${category} ceiling is ${maxTriangles}`
        ).toBeLessThanOrEqual(maxTriangles);
      }
    }
  });
});
