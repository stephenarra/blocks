/**
 * Slim a full-size Blender-exported cottage.glb for the mobile hero budget
 * without touching silhouettes, anchors, materials, roles or vertex pigment.
 *
 * Usage:
 *   npx tsx scripts/blender/slim-cottage.ts <full-size.glb> [output.glb]
 */
import { NodeIO, getBounds } from "@gltf-transform/core";
import {
  ALL_EXTENSIONS,
  KHRMeshQuantization,
} from "@gltf-transform/extensions";
import { meshopt, textureCompress } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { stat, writeFile } from "node:fs/promises";

const MAX_BYTES = Math.round(1.2 * 1024 * 1024);

type PrimitiveStats = {
  material: string;
  triangles: number;
  vertices: number;
  colorMean: [number, number, number];
  colorMax: [number, number, number];
};

function inspect(root: ReturnType<Awaited<ReturnType<NodeIO["read"]>>["getRoot"]>) {
  const stats: PrimitiveStats[] = [];
  let bounds: number[] = [];
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const position = prim.getAttribute("POSITION");
      const indices = prim.getIndices();
      const color = prim.getAttribute("COLOR_0");
      const material = prim.getMaterial()?.getName() ?? "";
      if (!position || !indices || !color) {
        throw new Error(`${mesh.getName()} missing position, indices or color`);
      }
      const elements = color.getElementSize();
      const tmp = new Array<number>(elements).fill(0);
      const mean: [number, number, number] = [0, 0, 0];
      const max: [number, number, number] = [0, 0, 0];
      for (let i = 0; i < color.getCount(); i++) {
        color.getElement(i, tmp);
        for (let k = 0; k < 3; k++) {
          mean[k] += (tmp[k] ?? 0) / color.getCount();
          max[k] = Math.max(max[k]!, tmp[k] ?? 0);
        }
      }
      stats.push({
        material,
        triangles: indices.getCount() / 3,
        vertices: color.getCount(),
        colorMean: mean,
        colorMax: max,
      });
    }
    const node = root.listNodes().find((entry) => entry.getMesh() === mesh);
    if (node) {
      const box = getBounds(node);
      bounds.push(...box.min, ...box.max);
    }
  }
  return { stats, bounds };
}

async function main() {
  const [input, outputArg] = process.argv.slice(2);
  if (!input) {
    throw new Error(
      "Usage: npx tsx scripts/blender/slim-cottage.ts <full-size.glb> [output.glb]"
    );
  }
  const output =
    outputArg ?? "apps/web/public/models/village/hero/cottage.glb";
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      "meshopt.encoder": MeshoptEncoder,
      "meshopt.decoder": MeshoptDecoder,
    });

  const doc = await io.read(input);
  const root = doc.getRoot();
  if (
    root.listExtensionsUsed().some(
      (extension) =>
        extension.extensionName === "EXT_meshopt_compression" ||
        extension.extensionName === KHRMeshQuantization.EXTENSION_NAME
    )
  ) {
    throw new Error(
      "Input is already quantized/compressed; rebuild it from build_porch.py first"
    );
  }
  const before = inspect(root);

  const buffer = root.listBuffers()[0];
  if (!buffer) throw new Error("Input GLB has no buffer");
  let strippedAlpha = 0;
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const color = prim.getAttribute("COLOR_0");
      if (!color || color.getElementSize() !== 4) continue;
      // Vertex alpha is unused by the shared shader. Drop it as normalized
      // floats, then let quantizeColor scale to 8-bit itself; never cast
      // normalized [0,1] values straight into a Uint8Array.
      const count = color.getCount();
      const rgb = new Float32Array(count * 3);
      const tmp = [0, 0, 0, 0];
      for (let i = 0; i < count; i++) {
        color.getElement(i, tmp);
        rgb[i * 3] = tmp[0]!;
        rgb[i * 3 + 1] = tmp[1]!;
        rgb[i * 3 + 2] = tmp[2]!;
      }
      const accessor = doc
        .createAccessor()
        .setType("VEC3")
        .setArray(rgb)
        .setNormalized(false)
        .setBuffer(buffer);
      prim.setAttribute("COLOR_0", accessor);
      if (color.listParents().length === 1) color.dispose();
      strippedAlpha++;
    }
  }
  if (!strippedAlpha) throw new Error("Expected vec4 COLOR_0 attributes");

  await doc.transform(
    textureCompress({
      encoder: sharp,
      targetFormat: "webp",
      resize: [1024, 1024],
      resizeFilter: "lanczos3",
      quality: 82,
    }),
    meshopt({
      encoder: MeshoptEncoder,
      level: "high",
      quantizationVolume: "mesh",
      quantizePosition: 12,
      quantizeNormal: 8,
      quantizeTexcoord: 12,
      quantizeColor: 8,
      quantizeGeneric: 12,
    })
  );

  const binary = await io.writeBinary(doc);
  await writeFile(output, binary);

  // Verify the written asset instead of trusting the transform chain.
  const written = await io.readBinary(binary);
  const after = inspect(written.getRoot());
  if (after.stats.length !== before.stats.length) {
    throw new Error("Primitive count changed during slimming");
  }
  for (let i = 0; i < before.stats.length; i++) {
    const a = before.stats[i]!;
    const b = after.stats[i]!;
    if (a.material !== b.material || a.triangles !== b.triangles) {
      throw new Error(`Primitive ${i} changed material or triangle count`);
    }
    for (let k = 0; k < 3; k++) {
      if (Math.abs(a.colorMean[k]! - b.colorMean[k]!) > 0.03) {
        throw new Error(`Primitive ${i} pigment mean shifted too far`);
      }
    }
    if (Math.max(...b.colorMax) < 0.5) {
      throw new Error(`Primitive ${i} vertex pigment collapsed`);
    }
  }
  for (let i = 0; i < before.bounds.length; i++) {
    if (Math.abs(before.bounds[i]! - after.bounds[i]!) > 0.005) {
      throw new Error("Bounds shifted beyond quantization tolerance");
    }
  }

  const bytes = (await stat(output)).size;
  if (bytes > MAX_BYTES) {
    throw new Error(`Slimmed asset is ${bytes} bytes; budget is ${MAX_BYTES}`);
  }
  console.log(
    JSON.stringify(
      {
        output,
        bytes,
        primitives: after.stats.map((entry) => ({
          material: entry.material,
          triangles: entry.triangles,
          vertices: entry.vertices,
          colorMean: entry.colorMean.map((value) => +value.toFixed(3)),
          colorMax: entry.colorMax.map((value) => +value.toFixed(3)),
        })),
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
