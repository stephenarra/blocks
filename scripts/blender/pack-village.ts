// Runtime derivatives only. Keep original GLBs and their material channels intact.
import { NodeIO } from "@gltf-transform/core";
import {
  ALL_EXTENSIONS,
  EXTMeshoptCompression,
  EXTTextureWebP,
} from "@gltf-transform/extensions";
import { prune } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// A100/H100 masters carry 2048 px pigment. Runtime derivatives are capped so
// the higher-tier geometry never costs 4x GPU memory on phones. Masters stay lossless.
const MAX_RUNTIME_TEXTURE = 1024;

async function pack(dir: string) {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      "meshopt.encoder": MeshoptEncoder,
      "meshopt.decoder": MeshoptDecoder,
    });
  const report: Record<string, unknown> = {};
  for (const level of ["near", "far", "tiny"]) {
    const original = await readFile(join(dir, level + ".glb"));
    const doc = await io.readBinary(original);
    const root = doc.getRoot();
    const clips = root.listAnimations().map((a) => a.getName());
    const skins = root.listSkins().length;
    for (const mat of root.listMaterials()) {
      if (!mat.getBaseColorTexture()) throw Error("Missing watercolor pigment");
      mat
        .setMetallicRoughnessTexture(null)
        .setNormalTexture(null)
        .setOcclusionTexture(null)
        .setEmissiveTexture(null);
    }
    await doc.transform(prune({ keepLeaves: true, keepAttributes: true }));
    let textureBytes = 0,
      rgbaBytes = 0,
      maxMeanError = 0;
    for (const texture of root.listTextures()) {
      let input: Uint8Array | Buffer = texture.getImage()!;
      const meta = await sharp(input).metadata();
      if (Math.max(meta.width ?? 0, meta.height ?? 0) > MAX_RUNTIME_TEXTURE) {
        input = await sharp(input)
          .resize(MAX_RUNTIME_TEXTURE, MAX_RUNTIME_TEXTURE, {
            fit: "inside",
            kernel: "lanczos3",
          })
          .png()
          .toBuffer();
      }
      const decoded = await sharp(input).ensureAlpha().raw().toBuffer();
      let webp = await sharp(input)
        .webp({ quality: 93, alphaQuality: 100, smartSubsample: true })
        .toBuffer();
      const check = await sharp(webp).ensureAlpha().raw().toBuffer();
      if (check.length !== decoded.length)
        throw Error("Texture dimensions changed");
      let error = 0;
      for (let i = 0; i < decoded.length; i++)
        error += Math.abs(decoded[i]! - check[i]!);
      let mean = error / decoded.length;
      if (mean > 2) {
        webp = await sharp(input).webp({ lossless: true }).toBuffer();
        mean = 0;
      }
      maxMeanError = Math.max(mean, maxMeanError);
      texture.setImage(webp).setMimeType("image/webp");
      textureBytes += webp.length;
      rgbaBytes += decoded.length;
    }
    doc.createExtension(EXTTextureWebP).setRequired(true);
    doc.createExtension(EXTMeshoptCompression).setRequired(true);
    const binary = await io.writeBinary(doc);
    const result = (await io.readBinary(binary)).getRoot();
    if (
      result.listSkins().length !== skins ||
      JSON.stringify(result.listAnimations().map((a) => a.getName())) !==
        JSON.stringify(clips)
    )
      throw Error("Lost rig or clip during packaging");
    for (const mesh of result.listMeshes())
      for (const p of mesh.listPrimitives()) {
        if (
          !p.getAttribute("TEXCOORD_0") ||
          !p.getMaterial()?.getBaseColorTexture()
        )
          throw Error("Missing paint");
      }
    report[level] = {
      sourceBytes: original.length,
      bytes: binary.length,
      textureBytes,
      rgbaBytes,
      maxMeanError,
    };
    await writeFile(join(dir, level + ".runtime.glb"), binary);
  }
  await writeFile(
    join(dir, "runtime.json"),
    JSON.stringify(report, null, 2) + "\n"
  );
}
void pack(process.argv[2]!);
