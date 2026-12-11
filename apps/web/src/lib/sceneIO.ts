import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import {
  createDefaultPart,
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  exportSceneToNetlist,
  exportSceneToVox,
  getMaterialDefinition,
  getVisibleParts,
  importLDrawToScene,
  importNetlistToScene,
  importVoxToScene,
  WORLD_PRESETS,
  type MaterialId,
  type SceneState,
  type WorldBounds,
} from "@blocks/core";
import { getPartGeometry } from "@/components/editor/parts/geometries";

export interface MeshVoxelizeOptions {
  /** Target voxel grid size along the longest axis (default: 32, clamped 6..64) */
  resolution?: number;
  /** Layer ID to import parts into */
  layer?: string;
  /** Default hex color when mesh has no material/vertex color */
  fallbackColor?: string;
  /** Upgrade 45-degree stair-step cubes into wedge / inverted_wedge parts (default: true) */
  smoothSlopes?: boolean;
}

const HALF_PI = Math.PI / 2;

const buildThreeGroupFromScene = (state: SceneState): THREE.Group => {
  const group = new THREE.Group();
  group.name = "BlocksScene";

  const materialCache = new Map<string, THREE.MeshStandardMaterial>();
  const getMat = (color: string, materialId: MaterialId) => {
    const key = `${color}|${materialId}`;
    let mat = materialCache.get(key);
    if (!mat) {
      const def = getMaterialDefinition(materialId);
      mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(color),
        roughness: def.roughness,
        metalness: def.metalness,
        opacity: def.opacity,
        transparent: def.transparent,
        ...(def.emissiveIntensity > 0
          ? {
              emissive: new THREE.Color(color),
              emissiveIntensity: def.emissiveIntensity,
            }
          : {}),
      });
      materialCache.set(key, mat);
    }
    return mat;
  };

  for (const part of getVisibleParts(state)) {
    const geo = getPartGeometry(part.kind);
    const mat = getMat(part.color, part.material);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = part.label ?? part.id;
    mesh.position.set(part.position[0], part.position[1], part.position[2]);
    mesh.rotation.set(
      part.rotation[0] * HALF_PI,
      part.rotation[1] * HALF_PI,
      part.rotation[2] * HALF_PI,
      "XYZ"
    );
    if (part.scale) {
      mesh.scale.set(part.scale[0], part.scale[1], part.scale[2]);
    }
    group.add(mesh);
  }

  return group;
};

/**
 * Exports a Blocks SceneState to a binary glTF 2.0 (.glb) Blob.
 */
export const exportSceneToGlb = (state: SceneState): Promise<Blob> =>
  new Promise((resolve, reject) => {
    const group = buildThreeGroupFromScene(state);
    const exporter = new GLTFExporter();
    exporter.parse(
      group,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(new Blob([result], { type: "model/gltf-binary" }));
        } else {
          resolve(
            new Blob([JSON.stringify(result)], { type: "model/gltf+json" })
          );
        }
      },
      (err) => reject(err instanceof Error ? err : new Error(String(err))),
      { binary: true }
    );
  });

/**
 * Exports a Blocks SceneState to Wavefront .obj text.
 */
export const exportSceneToObj = (state: SceneState): string => {
  const group = buildThreeGroupFromScene(state);
  const exporter = new OBJExporter();
  return exporter.parse(group);
};

const inferMaterialId = (mat: THREE.Material | undefined): MaterialId => {
  if (!mat) return "matte";
  const std = mat as Partial<THREE.MeshStandardMaterial>;
  if (std.transparent || (typeof std.opacity === "number" && std.opacity < 0.85)) {
    return "glass";
  }
  if (
    std.emissive instanceof THREE.Color &&
    std.emissive.getHex() > 0 &&
    typeof std.emissiveIntensity === "number" &&
    std.emissiveIntensity > 0.3
  ) {
    return "emissive";
  }
  if (typeof std.metalness === "number" && std.metalness >= 0.6) {
    return "metallic";
  }
  if (typeof std.roughness === "number" && std.roughness <= 0.35) {
    return "glossy";
  }
  return "matte";
};

const inferMeshColor = (
  mat: THREE.Material | undefined,
  fallback: string
): string => {
  const std = mat as Partial<THREE.MeshStandardMaterial> | undefined;
  if (std?.color instanceof THREE.Color) {
    return `#${std.color.getHexString().toUpperCase()}`;
  }
  return fallback;
};

const chooseBoundsForResolution = (res: number): WorldBounds => {
  if (res <= 16) return WORLD_PRESETS.workshop.bounds;
  if (res <= 48) return WORLD_PRESETS.diorama.bounds;
  return null;
};

const TRANSPARENT_1PX_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

interface SampledTextureData {
  width: number;
  height: number;
  flipY: boolean;
  data: Uint8ClampedArray;
}

const extractTexturePixels = (
  tex: THREE.Texture | null | undefined
): SampledTextureData | null => {
  if (!tex || !tex.image || typeof document === "undefined") return null;
  const img = tex.image as { width?: number; height?: number };
  const w = img.width ?? 0;
  const h = img.height ?? 0;
  if (w <= 0 || h <= 0) return null;
  try {
    const canvas = document.createElement("canvas");
    const sampleW = Math.min(512, w);
    const sampleH = Math.min(512, h);
    canvas.width = sampleW;
    canvas.height = sampleH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img as CanvasImageSource, 0, 0, sampleW, sampleH);
    const imgData = ctx.getImageData(0, 0, sampleW, sampleH);
    return {
      width: sampleW,
      height: sampleH,
      flipY: tex.flipY,
      data: imgData.data,
    };
  } catch {
    return null;
  }
};

const rgbBytesToHex = (r: number, g: number, b: number): string =>
  (
    "#" +
    Math.min(255, Math.max(0, Math.round(r)))
      .toString(16)
      .padStart(2, "0") +
    Math.min(255, Math.max(0, Math.round(g)))
      .toString(16)
      .padStart(2, "0") +
    Math.min(255, Math.max(0, Math.round(b)))
      .toString(16)
      .padStart(2, "0")
  ).toUpperCase();

const sampleTextureRgba = (
  texData: SampledTextureData,
  u: number,
  v: number,
  tint?: THREE.Color
): { r: number; g: number; b: number; a: number } => {
  const uu = ((u % 1) + 1) % 1;
  const rawV = ((v % 1) + 1) % 1;
  const vv = texData.flipY ? 1 - rawV : rawV;
  const px = Math.min(texData.width - 1, Math.floor(uu * texData.width));
  const py = Math.min(texData.height - 1, Math.floor(vv * texData.height));
  const idx = (py * texData.width + px) * 4;
  let r = texData.data[idx] ?? 200;
  let g = texData.data[idx + 1] ?? 200;
  let b = texData.data[idx + 2] ?? 200;
  const a = texData.data[idx + 3] ?? 255;
  if (tint) {
    // Convert linear tint back to approximate sRGB multiplier so we don't double-darken
    const tr = Math.pow(Math.max(0, tint.r), 1 / 2.2);
    const tg = Math.pow(Math.max(0, tint.g), 1 / 2.2);
    const tb = Math.pow(Math.max(0, tint.b), 1 / 2.2);
    r *= tr;
    g *= tg;
    b *= tb;
  }
  return { r, g, b, a };
};

const parseHexRgb = (hex: string): [number, number, number] => {
  const clean = hex.replace("#", "").padEnd(6, "0");
  return [
    Number.parseInt(clean.slice(0, 2), 16) || 0,
    Number.parseInt(clean.slice(2, 4), 16) || 0,
    Number.parseInt(clean.slice(4, 6), 16) || 0,
  ];
};

/**
 * Voxelizes any Three.js Object3D (loaded from .glb, .gltf, or .obj) into an editable v3 SceneState.
 * Samples every triangle surface at sub-voxel density (including per-pixel UV textures & alpha cutoff),
 * prioritizing the outer opaque shell over interior meshes so detailed models stay crisp and colorful.
 */
export const voxelizeThreeObject = (
  root: THREE.Object3D,
  options: MeshVoxelizeOptions = {}
): SceneState => {
  const resolution = Math.min(64, Math.max(6, Math.round(options.resolution ?? 32)));
  const layer = options.layer ?? DEFAULT_LAYER_ID;
  const fallbackColor = options.fallbackColor ?? "#CBD5E1";

  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) {
    return createDefaultSceneState();
  }

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 1e-5);
  const scale = (resolution - 1) / maxDim;

  const toGrid = (v: THREE.Vector3): [number, number, number] => [
    (v.x - center.x) * scale,
    (v.y - box.min.y) * scale,
    (v.z - center.z) * scale,
  ];

  // Store best/accumulated surface sample per voxel so outer opaque painted panels
  // beat dark interior chassis/cockpit geometry and alpha-cutout decals.
  interface VoxelBucket {
    x: number;
    y: number;
    z: number;
    bestPriority: number;
    rSum: number;
    gSum: number;
    bSum: number;
    wSum: number;
    material: MaterialId;
  }

  const voxels = new Map<string, VoxelBucket>();
  const texturePixelCache = new Map<THREE.Texture, SampledTextureData | null>();

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const triNormal = new THREE.Vector3();
  const outwardVec = new THREE.Vector3();

  const recordSample = (
    gx: number,
    gy: number,
    gz: number,
    r: number,
    g: number,
    b: number,
    material: MaterialId,
    priority: number
  ) => {
    const x = Math.round(gx);
    const y = Math.max(0, Math.round(gy));
    const z = Math.round(gz);
    const key = `${x},${y},${z}`;
    const existing = voxels.get(key);
    if (!existing) {
      voxels.set(key, {
        x,
        y,
        z,
        bestPriority: priority,
        rSum: r,
        gSum: g,
        bSum: b,
        wSum: 1,
        material,
      });
      return;
    }

    // If this sample is significantly higher priority (e.g. opaque outer shell vs glass or interior),
    // replace the bucket cleanly.
    if (priority > existing.bestPriority + 1.5) {
      existing.bestPriority = priority;
      existing.rSum = r;
      existing.gSum = g;
      existing.bSum = b;
      existing.wSum = 1;
      existing.material = material;
    } else if (priority >= existing.bestPriority - 1.5) {
      existing.rSum += r;
      existing.gSum += g;
      existing.bSum += b;
      existing.wSum += 1;
      if (priority > existing.bestPriority) {
        existing.bestPriority = priority;
        existing.material = material;
      }
    }
  };

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry || !obj.visible) return;
    const geom = obj.geometry as THREE.BufferGeometry;
    const posAttr = geom.getAttribute("position");
    if (!posAttr) return;

    const colorAttr = geom.getAttribute("color");
    const uvAttr = geom.getAttribute("uv");
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const stdMat = mat as Partial<THREE.MeshStandardMaterial> | undefined;
    const baseHex = inferMeshColor(mat, fallbackColor);
    const [baseR, baseG, baseB] = parseHexRgb(baseHex);
    const materialId = inferMaterialId(mat);
    const isOpaque = materialId !== "glass";

    let texData: SampledTextureData | null = null;
    if (stdMat?.map) {
      if (!texturePixelCache.has(stdMat.map)) {
        texturePixelCache.set(stdMat.map, extractTexturePixels(stdMat.map));
      }
      texData = texturePixelCache.get(stdMat.map) ?? null;
    }

    const index = geom.getIndex();
    const triCount = index ? index.count / 3 : posAttr.count / 3;

    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      vA.fromBufferAttribute(posAttr, i0).applyMatrix4(obj.matrixWorld);
      vB.fromBufferAttribute(posAttr, i1).applyMatrix4(obj.matrixWorld);
      vC.fromBufferAttribute(posAttr, i2).applyMatrix4(obj.matrixWorld);

      // Compute outward-facing score so exterior body panels beat interior cockpit/chassis
      e1.subVectors(vB, vA);
      e2.subVectors(vC, vA);
      triNormal.crossVectors(e1, e2).normalize();
      outwardVec
        .set(
          (vA.x + vB.x + vC.x) / 3 - center.x,
          (vA.y + vB.y + vC.y) / 3 - center.y,
          (vA.z + vB.z + vC.z) / 3 - center.z
        )
        .normalize();
      const outwardDot = triNormal.dot(outwardVec);
      const basePriority = (isOpaque ? 10 : 2) + outwardDot * 2;

      const gA = toGrid(vA);
      const gB = toGrid(vB);
      const gC = toGrid(vC);

      const u0 = uvAttr ? uvAttr.getX(i0) : 0;
      const v0 = uvAttr ? uvAttr.getY(i0) : 0;
      const u1 = uvAttr ? uvAttr.getX(i1) : 0;
      const v1 = uvAttr ? uvAttr.getY(i1) : 0;
      const u2 = uvAttr ? uvAttr.getX(i2) : 0;
      const v2 = uvAttr ? uvAttr.getY(i2) : 0;

      let vtxR = baseR;
      let vtxG = baseG;
      let vtxB = baseB;
      if (!texData && colorAttr) {
        vtxR = ((colorAttr.getX(i0) + colorAttr.getX(i1) + colorAttr.getX(i2)) / 3) * 255;
        vtxG = ((colorAttr.getY(i0) + colorAttr.getY(i1) + colorAttr.getY(i2)) / 3) * 255;
        vtxB = ((colorAttr.getZ(i0) + colorAttr.getZ(i1) + colorAttr.getZ(i2)) / 3) * 255;
      }

      const edgeAB = Math.hypot(gB[0] - gA[0], gB[1] - gA[1], gB[2] - gA[2]);
      const edgeAC = Math.hypot(gC[0] - gA[0], gC[1] - gA[1], gC[2] - gA[2]);
      const edgeBC = Math.hypot(gC[0] - gB[0], gC[1] - gB[1], gC[2] - gB[2]);
      const steps = Math.min(32, Math.max(1, Math.ceil(Math.max(edgeAB, edgeAC, edgeBC) * 2)));

      const tint = stdMat?.color instanceof THREE.Color ? stdMat.color : undefined;

      for (let u = 0; u <= steps; u++) {
        const fu = u / steps;
        for (let v = 0; v <= steps - u; v++) {
          const fv = v / steps;
          const fw = 1 - fu - fv;
          let sr = vtxR;
          let sg = vtxG;
          let sb = vtxB;
          let sampleMat = materialId;

          if (texData && uvAttr) {
            const su = fw * u0 + fu * u1 + fv * u2;
            const sv = fw * v0 + fu * v1 + fv * v2;
            const rgba = sampleTextureRgba(texData, su, sv, tint);
            // Skip transparent cutout pixels on decals/grilles
            if (rgba.a < 128) continue;
            sr = rgba.r;
            sg = rgba.g;
            sb = rgba.b;
            // If an alpha-textured mesh has opaque pixels, treat them as glossy/matte instead of glass
            if (sampleMat === "glass" && rgba.a >= 240 && (stdMat?.opacity ?? 1) >= 0.9) {
              sampleMat = "glossy";
            }
          }

          recordSample(
            fw * gA[0] + fu * gB[0] + fv * gC[0],
            fw * gA[1] + fu * gB[1] + fv * gC[1],
            fw * gA[2] + fu * gB[2] + fv * gC[2],
            sr,
            sg,
            sb,
            sampleMat,
            basePriority
          );
        }
      }
    }
  });

  const state = createDefaultSceneState(chooseBoundsForResolution(resolution), "sculpt");
  let idx = 0;
  for (const v of voxels.values()) {
    const color = rgbBytesToHex(v.rSum / v.wSum, v.gSum / v.wSum, v.bSum / v.wSum);
    state.parts[`mesh_${++idx}`] = createDefaultPart({
      position: [v.x, v.y, v.z],
      color,
      layer,
      kind: "cube",
      material: v.material,
    });
  }
  return options.smoothSlopes === false ? state : smoothVoxelsWithWedges(state);
};

/**
 * Post-processes integer voxel cubes to upgrade clean 45-degree stair-step edges into
 * `wedge` (top slopes) and `inverted_wedge` (bottom overhangs) parts.
 */
export const smoothVoxelsWithWedges = (state: SceneState): SceneState => {
  const occupied = new Set<string>();
  for (const part of Object.values(state.parts)) {
    const [x, y, z] = part.position;
    occupied.add(`${x},${y},${z}`);
  }
  const has = (x: number, y: number, z: number) => occupied.has(`${x},${y},${z}`);

  // Vertical back wall direction -> Y quarter-turn rotation for wedge / inverted_wedge
  const dirs: ReadonlyArray<{ dx: number; dz: number; ry: number }> = [
    { dx: -1, dz: 0, ry: 0 }, // back wall at -X, slopes toward +X
    { dx: 0, dz: 1, ry: 1 },  // back wall at +Z, slopes toward -Z
    { dx: 1, dz: 0, ry: 2 },  // back wall at +X, slopes toward -X
    { dx: 0, dz: -1, ry: 3 }, // back wall at -Z, slopes toward +Z
  ];

  for (const part of Object.values(state.parts)) {
    if (part.kind !== "cube" || part.scale) continue;
    const [x, y, z] = part.position;
    const above = has(x, y + 1, z);
    const below = has(x, y - 1, z);

    if (!above && below) {
      // Top stair-step -> wedge
      let matchRy: number | null = null;
      let matchCount = 0;
      for (const d of dirs) {
        const back = has(x + d.dx, y, z + d.dz);
        const front = has(x - d.dx, y, z - d.dz);
        const stepUp = has(x + d.dx, y + 1, z + d.dz);
        if (back && !front && stepUp) {
          matchRy = d.ry;
          matchCount += 1;
        }
      }
      if (matchCount === 1 && matchRy !== null) {
        part.kind = "wedge";
        part.rotation = [0, matchRy, 0];
      }
    } else if (above && !below) {
      // Bottom overhang stair-step -> inverted_wedge
      let matchRy: number | null = null;
      let matchCount = 0;
      for (const d of dirs) {
        const back = has(x + d.dx, y, z + d.dz);
        const front = has(x - d.dx, y, z - d.dz);
        const stepDown = has(x + d.dx, y - 1, z + d.dz);
        if (back && !front && stepDown) {
          matchRy = d.ry;
          matchCount += 1;
        }
      }
      if (matchCount === 1 && matchRy !== null) {
        part.kind = "wedge";
        // Flip wedge upside-down (180° around Z) and adjust yaw so vertical back wall stays aligned
        part.rotation = [0, (matchRy + 2) % 4, 2];
      }
    }
  }

  return state;
};

const inflateRaw = async (compressed: Uint8Array): Promise<Uint8Array> => {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This browser does not support native ZIP decompression.");
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  void writer.write(copy);
  void writer.close();
  const ab = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(ab);
};

/**
 * Zero-dependency ZIP archive extractor supporting STORED (0) and DEFLATE (8) entries.
 * Preserves relative folder paths via `webkitRelativePath` so Sketchfab/Kenney .zip bundles
 * (e.g. scene.gltf + scene.bin + textures/*) load in one click.
 */
export const extractZipFiles = async (buffer: ArrayBuffer): Promise<File[]> => {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from the end
  let eocdOffset = -1;
  const searchStart = Math.max(0, bytes.byteLength - 65557);
  for (let i = bytes.byteLength - 22; i >= searchStart; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Invalid .zip archive: missing End of Central Directory.");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder("utf-8");
  const extracted: File[] = [];

  let cursor = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > bytes.byteLength || view.getUint32(cursor, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const fullPath = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    // Skip directories and macOS resource forks
    if (
      fullPath.endsWith("/") ||
      fullPath.startsWith("__MACOSX/") ||
      fullPath.includes("/._")
    ) {
      continue;
    }

    if (
      localHeaderOffset + 30 > bytes.byteLength ||
      view.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      continue;
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    let fileBytes: Uint8Array;
    if (method === 0) {
      fileBytes = rawSlice.slice();
    } else if (method === 8) {
      fileBytes = await inflateRaw(rawSlice);
    } else {
      continue;
    }

    const baseName = fullPath.split("/").pop() || fullPath;
    const fileCopy = new Uint8Array(fileBytes.byteLength);
    fileCopy.set(fileBytes);
    const file = new File([fileCopy], baseName);
    Object.defineProperty(file, "webkitRelativePath", {
      value: fullPath,
      configurable: true,
    });
    extracted.push(file);
  }

  return extracted;
};

const normalizeAssetPath = (raw: string): string =>
  decodeURIComponent(raw).replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();

const getBaseName = (raw: string): string => {
  const norm = normalizeAssetPath(raw);
  const slash = norm.lastIndexOf("/");
  return slash >= 0 ? norm.slice(slash + 1) : norm;
};

/**
 * Checks a .gltf JSON text for external buffer URIs (like "scene.bin") that are not embedded as data URIs.
 */
export const findMissingGltfBuffers = (
  gltfText: string,
  companionFiles: readonly File[]
): string[] => {
  try {
    const parsed = JSON.parse(gltfText) as {
      buffers?: Array<{ uri?: string }>;
    };
    if (!Array.isArray(parsed.buffers)) return [];
    const availablePaths = new Set<string>();
    const availableNames = new Set<string>();
    for (const f of companionFiles) {
      availableNames.add(f.name.toLowerCase());
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath;
      if (rel) availablePaths.add(normalizeAssetPath(rel));
    }

    const missing: string[] = [];
    for (const buf of parsed.buffers) {
      if (!buf.uri || buf.uri.startsWith("data:")) continue;
      const norm = normalizeAssetPath(buf.uri);
      const base = getBaseName(buf.uri);
      if (!availablePaths.has(norm) && !availableNames.has(base)) {
        missing.push(buf.uri);
      }
    }
    return missing;
  } catch {
    return [];
  }
};

/**
 * Loads a .glb or .gltf ArrayBuffer (with optional companion .bin & texture files)
 * and voxelizes it into a Blocks SceneState.
 */
export const importGlbToScene = (
  buffer: ArrayBuffer | string,
  options: MeshVoxelizeOptions = {},
  companionFiles: readonly File[] = []
): Promise<SceneState> =>
  new Promise((resolve, reject) => {
    const createdUrls: string[] = [];
    const byPath = new Map<string, string>();
    const byName = new Map<string, string>();

    for (const file of companionFiles) {
      const blobUrl = URL.createObjectURL(file);
      createdUrls.push(blobUrl);
      byName.set(file.name.toLowerCase(), blobUrl);
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
      if (rel) {
        const norm = normalizeAssetPath(rel);
        byPath.set(norm, blobUrl);
        // Also strip top-level folder name so "textures/foo.png" matches "model-dir/textures/foo.png"
        const firstSlash = norm.indexOf("/");
        if (firstSlash >= 0) {
          byPath.set(norm.slice(firstSlash + 1), blobUrl);
        }
      }
    }

    const cleanup = () => {
      for (const u of createdUrls) {
        URL.revokeObjectURL(u);
      }
    };

    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => {
      if (url.startsWith("data:") || url.startsWith("blob:")) return url;
      const norm = normalizeAssetPath(url);
      const base = getBaseName(url);
      const match = byPath.get(norm) ?? byName.get(base);
      if (match) return match;
      // Gracefully stub missing image textures so geometry still imports cleanly
      if (/\.(png|jpe?g|webp|bmp|gif)$/i.test(base)) {
        return TRANSPARENT_1PX_PNG;
      }
      return url;
    });

    const loader = new GLTFLoader(manager);
    loader.parse(
      buffer,
      "",
      (gltf) => {
        try {
          const state = voxelizeThreeObject(gltf.scene, options);
          cleanup();
          resolve(state);
        } catch (err) {
          cleanup();
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      },
      (err) => {
        cleanup();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    );
  });

/**
 * Parses a Wavefront .obj text file and voxelizes it into a Blocks SceneState.
 */
export const importObjToScene = (
  text: string,
  options: MeshVoxelizeOptions = {}
): SceneState => {
  const loader = new OBJLoader();
  const obj = loader.parse(text);
  return voxelizeThreeObject(obj, options);
};

const PRIMARY_EXTENSIONS = [
  ".vox",
  ".ldr",
  ".mpd",
  ".glb",
  ".gltf",
  ".obj",
  ".json",
];

/**
 * Unified importer supporting single files OR multi-file bundles / folders
 * (such as Sketchfab's scene.gltf + scene.bin + textures/).
 */
export const importFilesToScene = async (
  fileList: FileList | readonly File[],
  options: MeshVoxelizeOptions = {}
): Promise<SceneState> => {
  let files = Array.from(fileList);
  if (files.length === 0) {
    throw new Error("No files selected.");
  }

  // Automatically unpack .zip archives (e.g. Sketchfab or Kenney downloads)
  const zipFile = files.find((f) => f.name.toLowerCase().endsWith(".zip"));
  if (zipFile) {
    const unpacked = await extractZipFiles(await zipFile.arrayBuffer());
    if (unpacked.length === 0) {
      throw new Error(`${zipFile.name} did not contain any supported 3D files.`);
    }
    files = unpacked;
  }

  const primary =
    files.find((f) =>
      PRIMARY_EXTENSIONS.some((ext) => f.name.toLowerCase().endsWith(ext))
    ) ?? files[0]!;

  const name = primary.name.toLowerCase();
  if (name.endsWith(".vox")) {
    const bytes = new Uint8Array(await primary.arrayBuffer());
    return importVoxToScene(bytes);
  }
  if (name.endsWith(".ldr") || name.endsWith(".mpd")) {
    const text = await primary.text();
    return importLDrawToScene(text);
  }
  if (name.endsWith(".json")) {
    const text = await primary.text();
    return importNetlistToScene(text);
  }
  if (name.endsWith(".glb")) {
    const buf = await primary.arrayBuffer();
    return importGlbToScene(buf, options, files);
  }
  if (name.endsWith(".gltf")) {
    const text = await primary.text();
    const companions = files.filter((f) => f !== primary);
    const missing = findMissingGltfBuffers(text, companions);
    if (missing.length > 0) {
      throw new Error(
        `${primary.name} requires external buffer file(s): ${missing.join(", ")}. Select ${primary.name} and ${missing[0]} together, use "Import Folder", or upload a self-contained .glb file.`
      );
    }
    return importGlbToScene(text, options, companions);
  }
  if (name.endsWith(".obj")) {
    const text = await primary.text();
    return importObjToScene(text, options);
  }
  throw new Error(
    "Unsupported file format. Supported: .vox, .ldr, .mpd, .json (netlist), .glb, .gltf (+ .bin), .obj"
  );
};

/**
 * Single-file convenience wrapper around importFilesToScene.
 */
export const importFileToScene = (
  file: File,
  options: MeshVoxelizeOptions = {}
): Promise<SceneState> => importFilesToScene([file], options);

export const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const downloadSceneAsVox = (state: SceneState, baseName = "blocks-model") => {
  const bytes = exportSceneToVox(state);
  downloadBlob(
    new Blob([bytes.buffer as ArrayBuffer], { type: "application/octet-stream" }),
    `${baseName}.vox`
  );
};

export const downloadSceneAsGlb = async (
  state: SceneState,
  baseName = "blocks-model"
) => {
  const blob = await exportSceneToGlb(state);
  downloadBlob(blob, `${baseName}.glb`);
};

export const downloadSceneAsObj = (state: SceneState, baseName = "blocks-model") => {
  const objText = exportSceneToObj(state);
  downloadBlob(new Blob([objText], { type: "text/plain;charset=utf-8" }), `${baseName}.obj`);
};

export const downloadSceneAsNetlist = (
  state: SceneState,
  baseName = "blocks-circuit"
) => {
  const netlist = exportSceneToNetlist(state, baseName);
  downloadBlob(
    new Blob([JSON.stringify(netlist, null, 2)], { type: "application/json" }),
    `${baseName}.netlist.json`
  );
};
