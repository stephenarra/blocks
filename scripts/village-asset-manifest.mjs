#!/usr/bin/env node
/**
 * Regenerates apps/web/public/models/village/hero/manifest.json from the GLBs
 * on disk (byte sizes from fs; triangle and mesh counts from each GLB's JSON
 * chunk, without decoding vertex/index buffers so meshopt-compressed assets
 * work without installing extensions).
 *
 * Usage: node scripts/village-asset-manifest.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const heroDir = path.join(repoRoot, "apps/web/public/models/village/hero");
const manifestPath = path.join(heroDir, "manifest.json");

const GLB_MAGIC = 0x46546c67; // "glTF"
const GLB_CHUNK_JSON = 0x4e4f534a; // "JSON"
const MODE_TRIANGLES = 4;
const MODE_TRIANGLE_STRIP = 5;
const MODE_TRIANGLE_FAN = 6;

/** Reads mesh/triangle counts from the JSON chunk of a GLB file. */
function readGlbStats(filePath) {
  const buffer = fs.readFileSync(filePath);
  if (buffer.length < 20 || buffer.readUInt32LE(0) !== GLB_MAGIC) {
    throw new Error(`${path.basename(filePath)} is not a valid GLB file`);
  }
  const jsonLength = buffer.readUInt32LE(12);
  const jsonType = buffer.readUInt32LE(16);
  if (jsonType !== GLB_CHUNK_JSON) {
    throw new Error(`${path.basename(filePath)} has no leading JSON chunk`);
  }
  const json = JSON.parse(
    buffer.subarray(20, 20 + jsonLength).toString("utf8")
  );
  const accessors = Array.isArray(json.accessors) ? json.accessors : [];
  const meshes = Array.isArray(json.meshes) ? json.meshes : [];
  let triangles = 0;

  for (const mesh of meshes) {
    for (const primitive of mesh.primitives ?? []) {
      const mode = primitive.mode ?? MODE_TRIANGLES;
      const indexAccessor =
        primitive.indices !== undefined ? accessors[primitive.indices] : null;
      const positionAccessor =
        primitive.attributes?.POSITION !== undefined
          ? accessors[primitive.attributes.POSITION]
          : null;
      const count = indexAccessor?.count ?? positionAccessor?.count ?? 0;
      if (mode === MODE_TRIANGLES) triangles += Math.floor(count / 3);
      else if (mode === MODE_TRIANGLE_STRIP || mode === MODE_TRIANGLE_FAN) {
        triangles += Math.max(0, count - 2);
      }
    }
  }

  return { triangles, meshes: meshes.length };
}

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
  const filePath = path.join(heroDir, filename);
  const bytes = fs.statSync(filePath).size;
  const { triangles, meshes } = readGlbStats(filePath);
  const studio = STUDIO_REGISTRATIONS[filename] ?? null;
  return {
    id: filename.replace(/\.glb$/i, ""),
    filename,
    bytes,
    triangles,
    meshes,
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
