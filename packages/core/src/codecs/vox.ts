import type { MaterialId } from "../materials";
import {
  createDefaultPart,
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  WORLD_PRESETS,
  type Part,
  type SceneState,
  type WorldBounds,
} from "../schema";
import { getVisibleParts } from "../spatial";

export interface VoxImportOptions {
  /** Center the imported model around X=0, Z=0 with base at Y=0 (default: true) */
  center?: boolean;
  /** Layer ID to import parts into (default: DEFAULT_LAYER_ID) */
  layer?: string;
  /** Strip completely buried interior voxels on large models (> 2,000 voxels) to save 4-5× parts (default: true) */
  hollow?: boolean;
  /** Automatically downsample massive .vox files (e.g. 50k+ voxels) to stay responsive (default: 12000; pass null for unlimited) */
  maxParts?: number | null;
}

interface VoxModel {
  size: [number, number, number];
  voxels: Array<{ x: number; y: number; z: number; colorIndex: number }>;
}

const DEFAULT_VOX_PALETTE: readonly number[] = [
  0x00000000, 0xffffffff, 0xffffccff, 0xffff99ff, 0xffff66ff, 0xffff33ff,
  0xffff00ff, 0xffccffff, 0xffccccff, 0xffcc99ff, 0xffcc66ff, 0xffcc33ff,
  0xffcc00ff, 0xff99ffff, 0xff99ccff, 0xff9999ff, 0xff9966ff, 0xff9933ff,
  0xff9900ff, 0xff66ffff, 0xff66ccff, 0xff6699ff, 0xff6666ff, 0xff6633ff,
  0xff6600ff, 0xff33ffff, 0xff33ccff, 0xff3399ff, 0xff3366ff, 0xff3333ff,
  0xff3300ff, 0xff00ffff, 0xff00ccff, 0xff0099ff, 0xff0066ff, 0xff0033ff,
  0xff0000ff, 0xffffffcc, 0xffffcccc, 0xffff99cc, 0xffff66cc, 0xffff33cc,
  0xffff00cc, 0xffccffcc, 0xffcccccc, 0xffcc99cc, 0xffcc66cc, 0xffcc33cc,
  0xffcc00cc, 0xff99ffcc, 0xff99cccc, 0xff9999cc, 0xff9966cc, 0xff9933cc,
  0xff9900cc, 0xff66ffcc, 0xff66cccc, 0xff6699cc, 0xff6666cc, 0xff6633cc,
  0xff6600cc, 0xff33ffcc, 0xff33cccc, 0xff3399cc, 0xff3366cc, 0xff3333cc,
  0xff3300cc, 0xff00ffcc, 0xff00cccc, 0xff0099cc, 0xff0066cc, 0xff0033cc,
  0xff0000cc, 0xffffff99, 0xffffcc99, 0xffff9999, 0xffff6699, 0xffff3399,
  0xffff0099, 0xffccff99, 0xffcccc99, 0xffcc9999, 0xffcc6699, 0xffcc3399,
  0xffcc0099, 0xff99ff99, 0xff99cc99, 0xff999999, 0xff996699, 0xff993399,
  0xff990099, 0xff66ff99, 0xff66cc99, 0xff669999, 0xff666699, 0xff663399,
  0xff660099, 0xff33ff99, 0xff33cc99, 0xff339999, 0xff336699, 0xff333399,
  0xff330099, 0xff00ff99, 0xff00cc99, 0xff009999, 0xff006699, 0xff003399,
  0xff000099, 0xffffff66, 0xffffcc66, 0xffff9966, 0xffff6666, 0xffff3366,
  0xffff0066, 0xffccff66, 0xffcccc66, 0xffcc9966, 0xffcc6666, 0xffcc3366,
  0xffcc0066, 0xff99ff66, 0xff99cc66, 0xff999966, 0xff996666, 0xff993366,
  0xff990066, 0xff66ff66, 0xff66cc66, 0xff669966, 0xff666666, 0xff663366,
  0xff660066, 0xff33ff66, 0xff33cc66, 0xff339966, 0xff336666, 0xff333366,
  0xff330066, 0xff00ff66, 0xff00cc66, 0xff009966, 0xff006666, 0xff003366,
  0xff000066, 0xffffff33, 0xffffcc33, 0xffff9933, 0xffff6633, 0xffff3333,
  0xffff0033, 0xffccff33, 0xffcccc33, 0xffcc9933, 0xffcc6633, 0xffcc3333,
  0xffcc0033, 0xff99ff33, 0xff99cc33, 0xff999933, 0xff996633, 0xff993333,
  0xff990033, 0xff66ff33, 0xff66cc33, 0xff669933, 0xff666633, 0xff663333,
  0xff660033, 0xff33ff33, 0xff33cc33, 0xff339933, 0xff336633, 0xff333333,
  0xff330033, 0xff00ff33, 0xff00cc33, 0xff009933, 0xff006633, 0xff003333,
  0xff000033, 0xffffff00, 0xffffcc00, 0xffff9900, 0xffff6600, 0xffff3300,
  0xffff0000, 0xffccff00, 0xffcccc00, 0xffcc9900, 0xffcc6600, 0xffcc3300,
  0xffcc0000, 0xff99ff00, 0xff99cc00, 0xff999900, 0xff996600, 0xff993300,
  0xff990000, 0xff66ff00, 0xff66cc00, 0xff669900, 0xff666600, 0xff663300,
  0xff660000, 0xff33ff00, 0xff33cc00, 0xff339900, 0xff336600, 0xff333300,
  0xff330000, 0xff00ff00, 0xff00cc00, 0xff009900, 0xff006600, 0xff003300,
  0xff0000ee, 0xff0000dd, 0xff0000bb, 0xff0000aa, 0xff000088, 0xff000077,
  0xff000055, 0xff000044, 0xff000022, 0xff000011, 0xff00ee00, 0xff00dd00,
  0xff00bb00, 0xff00aa00, 0xff008800, 0xff007700, 0xff005500, 0xff004400,
  0xff002200, 0xff001100, 0xffee0000, 0xffdd0000, 0xffbb0000, 0xffaa0000,
  0xff880000, 0xff770000, 0xff550000, 0xff440000, 0xff220000, 0xff110000,
  0xffeeeeee, 0xffdddddd, 0xffbbbbbb, 0xffaaaaaa, 0xff888888, 0xff777777,
  0xff555555, 0xff444444, 0xff222222, 0xff111111,
];

const readAscii = (bytes: Uint8Array, offset: number, length: number): string => {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[offset + i] ?? 0);
  }
  return out;
};

const writeAscii = (target: Uint8Array, offset: number, text: string) => {
  for (let i = 0; i < text.length; i++) {
    target[offset + i] = text.charCodeAt(i) & 0xff;
  }
};

const rgbaIntToHex = (abgr: number): string => {
  const r = abgr & 0xff;
  const g = (abgr >>> 8) & 0xff;
  const b = (abgr >>> 16) & 0xff;
  return (
    "#" +
    r.toString(16).padStart(2, "0") +
    g.toString(16).padStart(2, "0") +
    b.toString(16).padStart(2, "0")
  ).toUpperCase();
};

const hexToRgba = (hex: string): [number, number, number, number] => {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const r = Number.parseInt(full.slice(0, 2), 16) || 0;
  const g = Number.parseInt(full.slice(2, 4), 16) || 0;
  const b = Number.parseInt(full.slice(4, 6), 16) || 0;
  return [r, g, b, 255];
};

const readDict = (
  view: DataView,
  bytes: Uint8Array,
  startOffset: number
): { dict: Record<string, string>; nextOffset: number } => {
  let offset = startOffset;
  if (offset + 4 > bytes.length) return { dict: {}, nextOffset: offset };
  const count = view.getInt32(offset, true);
  offset += 4;
  const dict: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    if (offset + 4 > bytes.length) break;
    const keyLen = view.getInt32(offset, true);
    offset += 4;
    const key = readAscii(bytes, offset, Math.max(0, keyLen));
    offset += Math.max(0, keyLen);
    if (offset + 4 > bytes.length) break;
    const valLen = view.getInt32(offset, true);
    offset += 4;
    const val = readAscii(bytes, offset, Math.max(0, valLen));
    offset += Math.max(0, valLen);
    dict[key] = val;
  }
  return { dict, nextOffset: offset };
};

const chooseBoundsForSpan = (maxSpan: number): WorldBounds => {
  if (maxSpan <= 16) return WORLD_PRESETS.workshop.bounds;
  if (maxSpan <= 48) return WORLD_PRESETS.diorama.bounds;
  return null;
};

/**
 * Parses a MagicaVoxel (.vox) binary buffer into a v3 Blocks SceneState.
 * Converts MagicaVoxel Z-up coordinates to Blocks Y-up coordinates and maps MATL chunks to MaterialId.
 */
export const importVoxToScene = (
  bytes: Uint8Array,
  options: VoxImportOptions = {}
): SceneState => {
  const {
    center = true,
    layer = DEFAULT_LAYER_ID,
    hollow = true,
    maxParts = 12000,
  } = options;

  if (bytes.byteLength < 20 || readAscii(bytes, 0, 4) !== "VOX ") {
    throw new Error("Invalid .vox file: missing VOX header");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8; // skip "VOX " + version (int32)

  if (readAscii(bytes, offset, 4) !== "MAIN") {
    throw new Error("Invalid .vox file: missing MAIN chunk");
  }
  const mainContentSize = view.getInt32(offset + 4, true);
  const mainChildrenSize = view.getInt32(offset + 8, true);
  offset += 12 + mainContentSize;
  const mainEnd = Math.min(bytes.byteLength, offset + mainChildrenSize);

  const models: VoxModel[] = [];
  let pendingSize: [number, number, number] = [0, 0, 0];
  let palette: string[] = DEFAULT_VOX_PALETTE.map((c) => rgbaIntToHex(c));
  const materials = new Map<number, MaterialId>();

  while (offset + 12 <= mainEnd) {
    const chunkId = readAscii(bytes, offset, 4);
    const contentSize = view.getInt32(offset + 4, true);
    const childrenSize = view.getInt32(offset + 8, true);
    const contentStart = offset + 12;
    const nextChunk = contentStart + contentSize + childrenSize;

    if (chunkId === "SIZE" && contentSize >= 12) {
      pendingSize = [
        view.getInt32(contentStart, true),
        view.getInt32(contentStart + 4, true),
        view.getInt32(contentStart + 8, true),
      ];
    } else if (chunkId === "XYZI" && contentSize >= 4) {
      const count = view.getInt32(contentStart, true);
      const voxels: VoxModel["voxels"] = [];
      let cursor = contentStart + 4;
      for (let i = 0; i < count && cursor + 4 <= contentStart + contentSize; i++) {
        voxels.push({
          x: bytes[cursor]!,
          y: bytes[cursor + 1]!,
          z: bytes[cursor + 2]!,
          colorIndex: bytes[cursor + 3]!,
        });
        cursor += 4;
      }
      models.push({ size: pendingSize, voxels });
    } else if (chunkId === "RGBA" && contentSize >= 1024) {
      palette = new Array<string>(256);
      palette[0] = "#000000";
      for (let i = 0; i < 255; i++) {
        const base = contentStart + i * 4;
        const r = bytes[base]!;
        const g = bytes[base + 1]!;
        const b = bytes[base + 2]!;
        palette[i + 1] = (
          "#" +
          r.toString(16).padStart(2, "0") +
          g.toString(16).padStart(2, "0") +
          b.toString(16).padStart(2, "0")
        ).toUpperCase();
      }
    } else if (chunkId === "MATL" && contentSize >= 8) {
      const matId = view.getInt32(contentStart, true);
      const { dict } = readDict(view, bytes, contentStart + 4);
      const type = dict._type;
      const rough = Number.parseFloat(dict._rough ?? "0.8");
      if (type === "_emit") {
        materials.set(matId, "emissive");
      } else if (type === "_glass") {
        materials.set(matId, "glass");
      } else if (type === "_metal") {
        materials.set(matId, "metallic");
      } else if (!Number.isNaN(rough) && rough <= 0.35) {
        materials.set(matId, "glossy");
      } else {
        materials.set(matId, "matte");
      }
    }

    if (nextChunk <= offset) break;
    offset = nextChunk;
  }

  // Flatten all voxels across models into Y-up coordinates: (x, z, y)
  const rawPoints: Array<{
    x: number;
    y: number;
    z: number;
    color: string;
    material: MaterialId;
  }> = [];

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  let xCursor = 0;
  for (const model of models) {
    for (const v of model.voxels) {
      const bx = v.x + xCursor;
      const by = v.z; // MagicaVoxel Z is up -> Blocks Y
      const bz = v.y; // MagicaVoxel Y is depth -> Blocks Z
      const color = palette[v.colorIndex] ?? "#CBD5E1";
      const material = materials.get(v.colorIndex) ?? "matte";
      rawPoints.push({ x: bx, y: by, z: bz, color, material });
      if (bx < minX) minX = bx;
      if (bx > maxX) maxX = bx;
      if (by < minY) minY = by;
      if (by > maxY) maxY = by;
      if (bz < minZ) minZ = bz;
      if (bz > maxZ) maxZ = bz;
    }
    xCursor += Math.max(1, model.size[0]) + 2;
  }

  if (rawPoints.length === 0) {
    return createDefaultSceneState();
  }

  // Optional hollowing for large solid .vox models: drop invisible interior voxels surrounded on all 6 sides
  let filteredPoints = rawPoints;
  if (hollow && rawPoints.length > 2000) {
    const occupied = new Set<string>();
    for (const pt of rawPoints) {
      occupied.add(`${pt.x},${pt.y},${pt.z}`);
    }
    filteredPoints = rawPoints.filter(
      (pt) =>
        !(
          occupied.has(`${pt.x + 1},${pt.y},${pt.z}`) &&
          occupied.has(`${pt.x - 1},${pt.y},${pt.z}`) &&
          occupied.has(`${pt.x},${pt.y + 1},${pt.z}`) &&
          occupied.has(`${pt.x},${pt.y - 1},${pt.z}`) &&
          occupied.has(`${pt.x},${pt.y},${pt.z + 1}`) &&
          occupied.has(`${pt.x},${pt.y},${pt.z - 1}`)
        )
    );
  }

  // Automatic integer downsampling if a huge 50k+ .vox shell still exceeds maxParts
  let stride = 1;
  if (maxParts !== null && filteredPoints.length > maxParts) {
    stride = Math.max(2, Math.ceil(Math.cbrt(filteredPoints.length / maxParts)));
  }

  const offsetX = center ? Math.floor((minX + maxX) / (2 * stride)) : 0;
  const offsetY = center ? Math.floor(minY / stride) : 0;
  const offsetZ = center ? Math.floor((minZ + maxZ) / (2 * stride)) : 0;

  const span = Math.ceil(
    Math.max(maxX - minX + 1, maxY - minY + 1, maxZ - minZ + 1) / stride
  );
  const state = createDefaultSceneState(chooseBoundsForSpan(span), "sculpt");
  const seen = new Set<string>();
  let idx = 0;

  for (const pt of filteredPoints) {
    const px = Math.floor(pt.x / stride) - offsetX;
    const py = Math.floor(pt.y / stride) - offsetY;
    const pz = Math.floor(pt.z / stride) - offsetZ;
    const key = `${px},${py},${pz}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const id = `vox_${++idx}`;
    state.parts[id] = createDefaultPart({
      position: [px, py, pz],
      color: pt.color,
      layer,
      kind: "cube",
      material: pt.material,
    });
  }

  return state;
};

const encodeChunk = (
  id: string,
  content: Uint8Array,
  children: Uint8Array = new Uint8Array(0)
): Uint8Array => {
  const out = new Uint8Array(12 + content.byteLength + children.byteLength);
  const view = new DataView(out.buffer);
  writeAscii(out, 0, id);
  view.setInt32(4, content.byteLength, true);
  view.setInt32(8, children.byteLength, true);
  out.set(content, 12);
  out.set(children, 12 + content.byteLength);
  return out;
};

const encodeDict = (dict: Record<string, string>): Uint8Array => {
  const entries = Object.entries(dict);
  let total = 4;
  for (const [k, v] of entries) {
    total += 4 + k.length + 4 + v.length;
  }
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setInt32(0, entries.length, true);
  let offset = 4;
  for (const [k, v] of entries) {
    view.setInt32(offset, k.length, true);
    offset += 4;
    writeAscii(out, offset, k);
    offset += k.length;
    view.setInt32(offset, v.length, true);
    offset += 4;
    writeAscii(out, offset, v);
    offset += v.length;
  }
  return out;
};

/**
 * Exports a Blocks SceneState into a standard MagicaVoxel (.vox v150) binary buffer.
 */
export const exportSceneToVox = (state: SceneState): Uint8Array => {
  const parts: Part[] = getVisibleParts(state);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const integerVoxels: Array<{
    x: number;
    y: number;
    z: number;
    color: string;
    material: MaterialId;
  }> = [];

  for (const part of parts) {
    const x = Math.round(part.position[0]);
    const y = Math.round(part.position[1]);
    const z = Math.round(part.position[2]);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    integerVoxels.push({
      x,
      y,
      z,
      color: part.color.toUpperCase(),
      material: part.material,
    });
  }

  if (integerVoxels.length === 0) {
    minX = maxX = minY = maxY = minZ = maxZ = 0;
  }

  // MagicaVoxel supports 0..255 per axis
  const sizeX = Math.min(256, Math.max(1, maxX - minX + 1));
  const sizeY = Math.min(256, Math.max(1, maxZ - minZ + 1)); // depth (Blocks Z)
  const sizeZ = Math.min(256, Math.max(1, maxY - minY + 1)); // height (Blocks Y)

  // Palette keyed by (color + material) up to 255 entries
  const paletteKeyToIndex = new Map<string, number>();
  const paletteColors: Array<[number, number, number, number]> = [];
  const paletteMaterials: MaterialId[] = [];

  const getPaletteIndex = (color: string, material: MaterialId): number => {
    const key = `${color}|${material}`;
    const existing = paletteKeyToIndex.get(key);
    if (existing !== undefined) return existing;
    if (paletteColors.length >= 255) {
      return paletteColors.length; // clamp to 255
    }
    const nextIdx = paletteColors.length + 1; // 1-based in .vox
    paletteKeyToIndex.set(key, nextIdx);
    paletteColors.push(hexToRgba(color));
    paletteMaterials.push(material);
    return nextIdx;
  };

  const encodedVoxels: Array<[number, number, number, number]> = [];
  for (const v of integerVoxels) {
    const vx = v.x - minX;
    const vy = v.z - minZ; // Blocks Z -> MagicaVoxel Y
    const vz = v.y - minY; // Blocks Y -> MagicaVoxel Z
    if (vx < 0 || vx > 255 || vy < 0 || vy > 255 || vz < 0 || vz > 255) {
      continue;
    }
    encodedVoxels.push([vx, vy, vz, getPaletteIndex(v.color, v.material)]);
  }

  // SIZE chunk
  const sizeBuf = new Uint8Array(12);
  const sizeView = new DataView(sizeBuf.buffer);
  sizeView.setInt32(0, sizeX, true);
  sizeView.setInt32(4, sizeY, true);
  sizeView.setInt32(8, sizeZ, true);
  const sizeChunk = encodeChunk("SIZE", sizeBuf);

  // XYZI chunk
  const xyziBuf = new Uint8Array(4 + encodedVoxels.length * 4);
  const xyziView = new DataView(xyziBuf.buffer);
  xyziView.setInt32(0, encodedVoxels.length, true);
  let vCursor = 4;
  for (const [vx, vy, vz, ci] of encodedVoxels) {
    xyziBuf[vCursor++] = vx;
    xyziBuf[vCursor++] = vy;
    xyziBuf[vCursor++] = vz;
    xyziBuf[vCursor++] = ci;
  }
  const xyziChunk = encodeChunk("XYZI", xyziBuf);

  // RGBA chunk (256 entries * 4 bytes)
  const rgbaBuf = new Uint8Array(1024);
  for (let i = 0; i < 255; i++) {
    const [r, g, b, a] = paletteColors[i] ?? [0, 0, 0, 255];
    rgbaBuf[i * 4] = r;
    rgbaBuf[i * 4 + 1] = g;
    rgbaBuf[i * 4 + 2] = b;
    rgbaBuf[i * 4 + 3] = a;
  }
  const rgbaChunk = encodeChunk("RGBA", rgbaBuf);

  // MATL chunks for non-matte materials
  const matlChunks: Uint8Array[] = [];
  for (let i = 0; i < paletteMaterials.length; i++) {
    const mat = paletteMaterials[i]!;
    if (mat === "matte") continue;
    const dict: Record<string, string> =
      mat === "emissive"
        ? { _type: "_emit", _emit: "0.75" }
        : mat === "glass"
          ? { _type: "_glass", _alpha: "0.45", _rough: "0.1" }
          : mat === "metallic"
            ? { _type: "_metal", _metal: "0.85", _rough: "0.25" }
            : { _type: "_diffuse", _rough: "0.15" };
    const dictBytes = encodeDict(dict);
    const matlBuf = new Uint8Array(4 + dictBytes.byteLength);
    new DataView(matlBuf.buffer).setInt32(0, i + 1, true);
    matlBuf.set(dictBytes, 4);
    matlChunks.push(encodeChunk("MATL", matlBuf));
  }

  // Combine children inside MAIN
  const childParts = [sizeChunk, xyziChunk, rgbaChunk, ...matlChunks];
  const childrenLen = childParts.reduce((acc, c) => acc + c.byteLength, 0);
  const childrenBuf = new Uint8Array(childrenLen);
  let cOffset = 0;
  for (const chunk of childParts) {
    childrenBuf.set(chunk, cOffset);
    cOffset += chunk.byteLength;
  }

  const mainChunk = encodeChunk("MAIN", new Uint8Array(0), childrenBuf);
  const result = new Uint8Array(8 + mainChunk.byteLength);
  writeAscii(result, 0, "VOX ");
  new DataView(result.buffer).setInt32(4, 150, true);
  result.set(mainChunk, 8);
  return result;
};
