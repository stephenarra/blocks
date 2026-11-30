import type { MaterialId } from "../materials";
import type { QuarterTurn } from "../parts";
import {
  createDefaultPart,
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  WORLD_PRESETS,
  type Scale3,
  type SceneState,
  type WorldBounds,
} from "../schema";

export interface LDrawImportOptions {
  /** Center the imported model around X=0, Z=0 with base at Y=0 (default: true) */
  center?: boolean;
  /** Layer ID to import parts into (default: DEFAULT_LAYER_ID) */
  layer?: string;
}

interface LDrawColorEntry {
  hex: string;
  material: MaterialId;
}

/** Standard LDraw color table (most widely used solid, transparent, and metallic colors) */
const LDRAW_COLORS: Record<number, LDrawColorEntry> = {
  0: { hex: "#1B2A34", material: "glossy" }, // Black
  1: { hex: "#1E5AA8", material: "glossy" }, // Blue
  2: { hex: "#00852B", material: "glossy" }, // Green
  3: { hex: "#069D9F", material: "glossy" }, // Dark Turquoise
  4: { hex: "#B40000", material: "glossy" }, // Red
  5: { hex: "#D3359D", material: "glossy" }, // Dark Pink
  6: { hex: "#543324", material: "glossy" }, // Brown
  7: { hex: "#8A928D", material: "glossy" }, // Light Gray
  8: { hex: "#545955", material: "glossy" }, // Dark Gray
  9: { hex: "#97CBD9", material: "glossy" }, // Light Blue
  10: { hex: "#58AB41", material: "glossy" }, // Bright Green
  14: { hex: "#FAC80A", material: "glossy" }, // Yellow
  15: { hex: "#F4F4F4", material: "glossy" }, // White
  19: { hex: "#B0A06F", material: "glossy" }, // Tan
  25: { hex: "#D67923", material: "glossy" }, // Orange
  27: { hex: "#A5CA18", material: "glossy" }, // Lime
  28: { hex: "#897D62", material: "glossy" }, // Dark Tan
  33: { hex: "#0020A0", material: "glass" }, // Trans Dark Blue
  34: { hex: "#237841", material: "glass" }, // Trans Green
  36: { hex: "#C91A09", material: "glass" }, // Trans Red
  40: { hex: "#635F52", material: "glass" }, // Trans Black
  41: { hex: "#AEE9EF", material: "glass" }, // Trans Light Blue
  42: { hex: "#C0FF00", material: "emissive" }, // Trans Neon Green
  43: { hex: "#C1DFF0", material: "glass" }, // Trans Very Light Blue
  44: { hex: "#96709F", material: "glass" }, // Trans Purple
  46: { hex: "#F5CD2F", material: "glass" }, // Trans Yellow
  47: { hex: "#FCFCFC", material: "glass" }, // Trans Clear
  57: { hex: "#F08F1C", material: "emissive" }, // Trans Neon Orange
  70: { hex: "#582A12", material: "glossy" }, // Reddish Brown
  71: { hex: "#A0A5A9", material: "glossy" }, // Light Bluish Gray
  72: { hex: "#6C6E68", material: "glossy" }, // Dark Bluish Gray
  80: { hex: "#A5A9B4", material: "metallic" }, // Metallic Silver
  82: { hex: "#DBAC34", material: "metallic" }, // Metallic Gold
  179: { hex: "#898788", material: "metallic" }, // Flat Silver
  297: { hex: "#AA7F2E", material: "metallic" }, // Pearl Gold
  320: { hex: "#720E0F", material: "glossy" }, // Dark Red
};

interface LDrawPartSpec {
  kind: string;
  scale: Scale3;
  studs?: boolean;
}

/**
 * Maps common LEGO / LDraw .dat part IDs to Blocks primitive kinds + multi-scale dimensions.
 * In LDraw, 1 stud = 20 LDU, 1 brick height = 24 LDU (~1.0 in Blocks), 1 plate height = 8 LDU (~0.33 in Blocks).
 */
const LDRAW_PART_MAP: Record<string, LDrawPartSpec> = {
  // Standard Bricks
  "3005.dat": { kind: "cube", scale: [1, 1, 1], studs: true }, // 1x1 Brick
  "3004.dat": { kind: "cube", scale: [2, 1, 1], studs: true }, // 1x2 Brick
  "3622.dat": { kind: "cube", scale: [3, 1, 1], studs: true }, // 1x3 Brick
  "3010.dat": { kind: "cube", scale: [4, 1, 1], studs: true }, // 1x4 Brick
  "3009.dat": { kind: "cube", scale: [6, 1, 1], studs: true }, // 1x6 Brick
  "3008.dat": { kind: "cube", scale: [8, 1, 1], studs: true }, // 1x8 Brick
  "3003.dat": { kind: "cube", scale: [2, 1, 2], studs: true }, // 2x2 Brick
  "3002.dat": { kind: "cube", scale: [3, 1, 2], studs: true }, // 2x3 Brick
  "3001.dat": { kind: "cube", scale: [4, 1, 2], studs: true }, // 2x4 Brick
  "2456.dat": { kind: "cube", scale: [6, 1, 2], studs: true }, // 2x6 Brick
  // Plates (1/3 brick height -> 0.5 in Blocks grid)
  "3024.dat": { kind: "plate", scale: [1, 1, 1], studs: true }, // 1x1 Plate
  "3023.dat": { kind: "plate", scale: [2, 1, 1], studs: true }, // 1x2 Plate
  "3623.dat": { kind: "plate", scale: [3, 1, 1], studs: true }, // 1x3 Plate
  "3710.dat": { kind: "plate", scale: [4, 1, 1], studs: true }, // 1x4 Plate
  "3022.dat": { kind: "plate", scale: [2, 1, 2], studs: true }, // 2x2 Plate
  "3021.dat": { kind: "plate", scale: [3, 1, 2], studs: true }, // 2x3 Plate
  "3020.dat": { kind: "plate", scale: [4, 1, 2], studs: true }, // 2x4 Plate
  // Smooth Tiles (mapped to smooth un-studded plates)
  "3070b.dat": { kind: "plate", scale: [1, 1, 1] }, // 1x1 Tile
  "3069b.dat": { kind: "plate", scale: [2, 1, 1] }, // 1x2 Tile
  "2431.dat": { kind: "plate", scale: [4, 1, 1] }, // 1x4 Tile
  "3068b.dat": { kind: "plate", scale: [2, 1, 2] }, // 2x2 Tile
  // Slopes & Inverted Slopes
  "3040.dat": { kind: "wedge", scale: [1, 1, 2] }, // 1x2 Slope 45
  "3040b.dat": { kind: "wedge", scale: [1, 1, 2] },
  "3039.dat": { kind: "wedge", scale: [2, 1, 2] }, // 2x2 Slope 45
  "3038.dat": { kind: "wedge", scale: [3, 1, 2] }, // 2x3 Slope 45
  "54200.dat": { kind: "wedge", scale: [1, 0.5, 1] }, // 1x1 Cheese Slope
  "3665.dat": { kind: "wedge", scale: [1, 1, 2] }, // 1x2 Inverted Slope
  "3660.dat": { kind: "wedge", scale: [2, 1, 2] }, // 2x2 Inverted Slope
  "3045.dat": { kind: "corner_wedge", scale: [2, 1, 2] }, // 2x2 Corner Slope
  // Round, Cones, Domes, Arches
  "3062b.dat": { kind: "cylinder", scale: [1, 1, 1], studs: true }, // 1x1 Round Brick
  "3941.dat": { kind: "cylinder", scale: [2, 1, 2], studs: true }, // 2x2 Round Brick
  "4589.dat": { kind: "cone", scale: [1, 1, 1] }, // 1x1 Cone
  "3942c.dat": { kind: "cone", scale: [2, 2, 2] }, // 2x2x2 Cone
  "553b.dat": { kind: "dome", scale: [2, 1, 2] }, // 2x2 Dome
  "3659.dat": { kind: "arch", scale: [4, 1, 1] }, // 1x4 Arch
  "6182.dat": { kind: "arch", scale: [4, 2, 1] }, // 1x4x2 Arch
  // Technic Beams & Pipes (mapped to scaled cubes & cylinders)
  "3700.dat": { kind: "cube", scale: [2, 1, 1] }, // Technic 1x2
  "3701.dat": { kind: "cube", scale: [4, 1, 1] }, // Technic 1x4
  "32524.dat": { kind: "cube", scale: [7, 1, 1] }, // Liftarm 1x7
  "71075.dat": { kind: "cylinder", scale: [1, 1, 1] },
};

type Mat4 = [
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
];

const IDENTITY_MAT4: Mat4 = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

const multiplyMat4 = (a: Mat4, b: Mat4): Mat4 => {
  const out = new Array<number>(16).fill(0) as Mat4;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      out[r * 4 + c] =
        a[r * 4 + 0]! * b[0 * 4 + c]! +
        a[r * 4 + 1]! * b[1 * 4 + c]! +
        a[r * 4 + 2]! * b[2 * 4 + c]! +
        a[r * 4 + 3]! * b[3 * 4 + c]!;
    }
  }
  return out;
};

const snapToQuarterTurn = (m: Mat4): QuarterTurn => {
  // Approximate yaw around Y from the 3x3 upper-left matrix
  const yaw = Math.atan2(-m[8]!, m[0]!);
  const ry = ((Math.round(yaw / (Math.PI / 2)) % 4) + 4) % 4;
  return [0, ry, 0];
};

const chooseBounds = (span: number): WorldBounds => {
  if (span <= 16) return WORLD_PRESETS.workshop.bounds;
  if (span <= 48) return WORLD_PRESETS.diorama.bounds;
  return null;
};

const snapQuarter = (v: number): number => Math.round(v * 4) / 4;

/**
 * Parses an LDraw (.ldr or .mpd) text file into a v3 Blocks SceneState.
 * Resolves .mpd sub-models recursively, converts LDraw LDU coordinates (Y-down)
 * into Blocks grid coordinates (Y-up), and maps standard LEGO brick IDs & colors.
 */
export const importLDrawToScene = (
  text: string,
  options: LDrawImportOptions = {}
): SceneState => {
  const { center = true, layer = DEFAULT_LAYER_ID } = options;

  // Split MPD files into named sub-files if `0 FILE <name>` headers exist
  const files = new Map<string, string[]>();
  let mainFileName = "__main__";
  let currentFile = mainFileName;
  let seenFileDirective = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const fileMatch = /^0\s+FILE\s+(.+)$/i.exec(trimmed);
    if (fileMatch) {
      const name = fileMatch[1]!.trim().toLowerCase();
      if (!seenFileDirective) {
        mainFileName = name;
        seenFileDirective = true;
      }
      currentFile = name;
      if (!files.has(currentFile)) {
        files.set(currentFile, []);
      }
      continue;
    }
    if (!files.has(currentFile)) {
      files.set(currentFile, []);
    }
    files.get(currentFile)!.push(trimmed);
  }

  interface PlacedBrick {
    x: number;
    y: number;
    z: number;
    rotation: QuarterTurn;
    color: string;
    material: MaterialId;
    kind: string;
    scale: Scale3;
    studs?: boolean;
    label?: string;
  }

  const placed: PlacedBrick[] = [];

  const traverse = (
    fileKey: string,
    parentMat: Mat4,
    inheritedColorCode: number,
    depth: number
  ) => {
    if (depth > 16) return;
    const lines = files.get(fileKey);
    if (!lines) return;

    for (const line of lines) {
      if (!line.startsWith("1 ")) continue;
      const tokens = line.split(/\s+/);
      if (tokens.length < 15) continue;

      const rawColor = Number.parseInt(tokens[1]!, 10);
      const colorCode = rawColor === 16 ? inheritedColorCode : rawColor;
      const x = Number.parseFloat(tokens[2]!);
      const y = Number.parseFloat(tokens[3]!);
      const z = Number.parseFloat(tokens[4]!);
      const a = Number.parseFloat(tokens[5]!);
      const b = Number.parseFloat(tokens[6]!);
      const c = Number.parseFloat(tokens[7]!);
      const d = Number.parseFloat(tokens[8]!);
      const e = Number.parseFloat(tokens[9]!);
      const f = Number.parseFloat(tokens[10]!);
      const g = Number.parseFloat(tokens[11]!);
      const h = Number.parseFloat(tokens[12]!);
      const i = Number.parseFloat(tokens[13]!);
      const partRef = tokens.slice(14).join(" ").trim().toLowerCase();

      const localMat: Mat4 = [
        a, b, c, x,
        d, e, f, y,
        g, h, i, z,
        0, 0, 0, 1,
      ];
      const worldMat = multiplyMat4(parentMat, localMat);

      if (files.has(partRef)) {
        traverse(partRef, worldMat, colorCode, depth + 1);
        continue;
      }

      // Convert LDraw LDU (20 LDU/stud horizontally, 24 LDU/brick vertically, Y-down)
      // into Blocks units (1 unit/stud, Y-up)
      const bx = snapQuarter(worldMat[3]! / 20);
      const by = snapQuarter(-worldMat[7]! / 24);
      const bz = snapQuarter(worldMat[11]! / 20);

      const colorEntry = LDRAW_COLORS[colorCode] ?? {
        hex: "#CBD5E1",
        material: "glossy" as MaterialId,
      };
      const spec = LDRAW_PART_MAP[partRef] ?? {
        kind: "cube",
        scale: [1, 1, 1] as Scale3,
        studs: true,
      };

      placed.push({
        x: bx,
        y: by,
        z: bz,
        rotation: snapToQuarterTurn(worldMat),
        color: colorEntry.hex,
        material: colorEntry.material,
        kind: spec.kind,
        scale: spec.scale,
        studs: spec.studs,
        label: partRef.replace(/\.dat$/i, ""),
      });
    }
  };

  traverse(mainFileName, IDENTITY_MAT4, 15, 0);

  if (placed.length === 0) {
    return createDefaultSceneState();
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const b of placed) {
    if (b.x < minX) minX = b.x;
    if (b.x > maxX) maxX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.y > maxY) maxY = b.y;
    if (b.z < minZ) minZ = b.z;
    if (b.z > maxZ) maxZ = b.z;
  }

  const offsetX = center ? Math.round((minX + maxX) / 2) : 0;
  const offsetY = center ? minY : 0;
  const offsetZ = center ? Math.round((minZ + maxZ) / 2) : 0;
  const span = Math.max(maxX - minX + 2, maxY - minY + 2, maxZ - minZ + 2);

  const state = createDefaultSceneState(chooseBounds(span), "sculpt");

  placed.forEach((b, idx) => {
    const id = `ldr_${idx + 1}`;
    state.parts[id] = createDefaultPart({
      position: [
        snapQuarter(b.x - offsetX),
        snapQuarter(b.y - offsetY),
        snapQuarter(b.z - offsetZ),
      ],
      color: b.color,
      layer,
      kind: b.kind,
      material: b.material,
      rotation: b.rotation,
      scale: b.scale,
      studs: b.studs,
      label: b.label,
    });
  });

  return state;
};
