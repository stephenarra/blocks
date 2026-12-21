#!/usr/bin/env node
/**
 * Regenerates apps/web/public/models/village/hero/manifest.json from the GLBs
 * on disk (byte sizes from fs; no GLB parsing).
 *
 * Usage: node scripts/village-asset-manifest.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const heroDir = path.join(repoRoot, "apps/web/public/models/village/hero");
const manifestPath = path.join(heroDir, "manifest.json");

/** Hero Studio registrations that load a GLB directly (see studio.ts). */
const STUDIO_REGISTRATIONS = {
  "rabbit-mixamo.glb": { id: "rabbit", label: "Hero Rabbit", kind: "critter" },
  "badger-mixamo.glb": { id: "badger", label: "Hero Badger", kind: "critter" },
  "fox-mixamo.glb": { id: "fox", label: "Hero Fox", kind: "critter" },
  "mouse-mixamo.glb": { id: "mouse", label: "Hero Mouse", kind: "critter" },
  "otter-mixamo.glb": { id: "otter", label: "Hero Otter", kind: "critter" },
};

const filenames = fs
  .readdirSync(heroDir, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".glb"))
  .map((entry) => entry.name)
  .sort();

const assets = filenames.map((filename) => {
  const stats = fs.statSync(path.join(heroDir, filename));
  const studio = STUDIO_REGISTRATIONS[filename] ?? null;
  return {
    id: filename.replace(/\.glb$/i, ""),
    filename,
    bytes: stats.size,
    studio: studio ? { ...studio } : null,
  };
});

const manifest = {
  generatedBy: "scripts/village-asset-manifest.mjs",
  assets,
};

fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
console.log(
  `Wrote ${path.relative(repoRoot, manifestPath)} (${assets.length} GLBs, ${assets.reduce(
    (sum, asset) => sum + asset.bytes,
    0
  )} bytes)`
);
