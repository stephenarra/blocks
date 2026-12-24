/**
 * Three.js layer for the village "fabric" plan: connected sandstone lanes,
 * stone-stepped slopes, alley laundry / bunting overheads, crooked split-rail
 * garden fences, moored rowboats and sailboats, and junction lanterns with
 * dockside clutter, painted in the matte Beatrix Potter wash style.
 *
 * All geometries and materials are pooled once in `createFabricLayer` (or
 * tracked per-sync when geometry depends on seeds) and disposed with the layer.
 * `sync()` rebuilds only scene graph nodes on the dynamic root that are cleared
 * on the next sync. `update()` performs zero per-frame allocations.
 */

import * as THREE from "three";

import type { WindState } from "./atmosphere";
import { mergeStaticGroup } from "./batch";
import { TILE_SIZE, gridToWorld } from "./buildings";
import type { FabricPlan } from "./fabric";
import {
  createWashMaterial,
  washUniforms,
  type WashMaterialOptions,
} from "./paint";
import type { VillagePlan } from "./resolve";
import { mulberry32 } from "./rng";
import {
  createSketchBox,
  createSketchCylinder,
  createSketchPlank,
  wobbleGeometry,
} from "./sketchGeometry";
import { createTerrainHeightSampler } from "./terrainHeight";
import { createVillageTextures } from "./textures";
import {
  coordKey,
  type TerrainKind,
  type VillageWorldState,
} from "./world";

export interface FabricLayer {
  group: THREE.Group;
  sync(world: VillageWorldState, plan: VillagePlan, fabric: FabricPlan): void;
  update(dt: number, elapsed: number, duskFactor: number, wind: WindState): void;
  dispose(): void;
}

/** Backwards-compatible aliases for consumers using the longer name. */
export type VillageFabricLayer = FabricLayer;
export const createVillageFabricLayer = createFabricLayer;

const HALF_TILE = TILE_SIZE * 0.5;
const PATH_SURFACE_OFFSET = 0.026;
const ARM_WIDTH = TILE_SIZE * 0.46;
const PAD_RADIUS = ARM_WIDTH * 0.5;
const SHOULDER_EXTRA = TILE_SIZE * 0.045;
const ARM_OVERREACH = TILE_SIZE * 0.62;

const OVERHEAD_HEIGHT = 0.72;
/** Quad-curve control-point drop; midpoint sag is half this. */
const OVERHEAD_CONTROL_SAG = 0.12;

const FENCE_HEIGHT = 0.18;
const FENCE_EDGE_INSET = TILE_SIZE * 0.47;
const FENCE_RAIL_LENGTH = TILE_SIZE * 0.88;

const BOAT_FLOAT_Y = -0.02;

const LANTERN_HEIGHT = 0.58;
const LANTERN_DAY_GLOW = 0.15;
const LANTERN_DUSK_GLOW = 1.35;

const CRATE_SIZE = 0.075;
const BARREL_HEIGHT = 0.08;

// Terrain sculpting constants mirrored from buildings.ts so ground-mounted
// fabric sits flush on the smoothed island heightfield.
const WATER_CELL_HEIGHT = -0.28;
const BANK_CELL_HEIGHT = 0.03;
const MEADOW_CELL_HEIGHT = 0.14;
const GENTLE_HILL_CELL_HEIGHT = 0.42;
const TERRAIN_SAMPLE_RADIUS = 2;
const TERRAIN_SAMPLE_SIGMA = 0.85;

const MASK_DIRECTIONS = [
  { bit: 1, dx: 0, dz: -1 },
  { bit: 2, dx: 1, dz: 0 },
  { bit: 4, dx: 0, dz: 1 },
  { bit: 8, dx: -1, dz: 0 },
] as const;

interface HangingEntry {
  object: THREE.Object3D;
  phase: number;
  speed: number;
  amplitude: number;
  /** World-space line tangent components (local +X of the overhead group). */
  lineX: number;
  lineZ: number;
  /** World-space line normal components (local +Z of the overhead group). */
  normalX: number;
  normalZ: number;
}

interface BoatEntry {
  root: THREE.Group;
  body: THREE.Group;
  baseY: number;
  phase: number;
  bobSpeed: number;
  rockSpeed: number;
  rockAmount: number;
}

function terrainPhase(seed: number): number {
  const rand = mulberry32((seed ^ 0x3c6ef372) >>> 0);
  return rand() * Math.PI * 2;
}

function terrainCellHeight(
  kind: TerrainKind,
  x: number,
  z: number,
  phase: number
): number {
  switch (kind) {
    case "water":
      return WATER_CELL_HEIGHT;
    case "bank":
      return BANK_CELL_HEIGHT;
    case "hill":
      return GENTLE_HILL_CELL_HEIGHT;
    case "cliff":
      return 1.05;
    case "meadow":
    default:
      return (
        MEADOW_CELL_HEIGHT +
        Math.sin(x * 1.9 + z * 1.1 + phase) * 0.018 +
        Math.sin(x * 0.8 - z * 2.1 + phase * 1.7) * 0.012
      );
  }
}

/** Smoothed sculpted ground height at a land cell (water sits at 0). */
function sampleSurfaceHeight(
  world: VillageWorldState,
  x: number,
  z: number,
  phase: number
): number {
  const cell = world.terrain[Math.round(z)]?.[Math.round(x)];
  if (!cell) return 0;
  if (cell.kind === "water") return 0;

  const size = world.size;
  const minX = Math.max(0, Math.floor(x - TERRAIN_SAMPLE_RADIUS));
  const maxX = Math.min(size - 1, Math.ceil(x + TERRAIN_SAMPLE_RADIUS));
  const minZ = Math.max(0, Math.floor(z - TERRAIN_SAMPLE_RADIUS));
  const maxZ = Math.min(size - 1, Math.ceil(z + TERRAIN_SAMPLE_RADIUS));
  const sigmaDenom = 2 * TERRAIN_SAMPLE_SIGMA * TERRAIN_SAMPLE_SIGMA;
  let weightSum = 0;
  let heightSum = 0;

  for (let cz = minZ; cz <= maxZ; cz += 1) {
    for (let cx = minX; cx <= maxX; cx += 1) {
      const neighbor = world.terrain[cz]?.[cx];
      if (!neighbor) continue;
      const dx = cx - x;
      const dz = cz - z;
      const distSq = dx * dx + dz * dz;
      if (distSq > TERRAIN_SAMPLE_RADIUS * TERRAIN_SAMPLE_RADIUS) continue;
      const weight = Math.exp(-distSq / sigmaDenom);
      weightSum += weight;
      heightSum += weight * terrainCellHeight(neighbor.kind, cx, cz, phase);
    }
  }

  return weightSum > 0 ? heightSum / weightSum : MEADOW_CELL_HEIGHT;
}

function hashSeed(value: number): number {
  let hash = value >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

function seedUnit(seed: number, salt: number): number {
  const mixed = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  return hashSeed(mixed) / 4294967296;
}

function hashCoords(x: number, z: number, salt = 0): number {
  return hashSeed(
    Math.imul(x + 1024, 73856093) ^
      Math.imul(z + 1024, 19349663) ^
      Math.imul(salt + 1, 83492791)
  );
}

function createBoatHullGeometry(
  widthScale = 1,
  lengthScale = 1,
  seed = 17
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.2 * lengthScale, 0);
  shape.lineTo(-0.14 * lengthScale, -0.085 * widthScale);
  shape.lineTo(0.06 * lengthScale, -0.085 * widthScale);
  shape.lineTo(0.22 * lengthScale, 0);
  shape.lineTo(0.06 * lengthScale, 0.085 * widthScale);
  shape.lineTo(-0.14 * lengthScale, 0.085 * widthScale);
  shape.closePath();

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.045,
    bevelEnabled: false,
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -0.032, 0);
  wobbleGeometry(geometry, {
    amplitude: 0.008,
    frequency: 5.5,
    seed,
    lockBottom: false,
    yWeight: 1,
  });
  geometry.computeBoundingSphere();
  return geometry;
}

function createPennantGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0, -1, 0], 3)
  );
  geometry.setIndex([0, 1, 2]);
  wobbleGeometry(geometry, {
    amplitude: 0.04,
    frequency: 4,
    seed: 13,
    yWeight: 1,
  });
  geometry.computeBoundingSphere();
  return geometry;
}

function createSailGeometry(): THREE.BufferGeometry {
  const segments = 4;
  const height = 0.26;
  const width = 0.2;
  const bulge = 0.045;
  const positions: number[] = [];
  const indices: number[] = [];
  const vertexIds = new Map<string, number>();

  const vertex = (up: number, out: number): number => {
    const key = `${up},${out}`;
    const existing = vertexIds.get(key);
    if (existing !== undefined) return existing;
    const b = up / segments;
    const c = out / segments;
    const x = c * width;
    const y = b * height + c * height * 0.1;
    const z =
      Math.sin(Math.PI * Math.min(1, Math.max(0, b))) *
      Math.sin(Math.PI * Math.min(1, Math.max(0, c))) *
      bulge;
    const id = positions.length / 3;
    positions.push(x, y, z);
    vertexIds.set(key, id);
    return id;
  };

  for (let i = 0; i < segments; i += 1) {
    for (let j = 0; j < segments - i; j += 1) {
      const a = vertex(i, j);
      const b = vertex(i + 1, j);
      const c = vertex(i, j + 1);
      indices.push(a, b, c);
      if (i + j <= segments - 2) {
        const d = vertex(i + 1, j + 1);
        indices.push(b, d, c);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(positions), 3)
  );
  geometry.setIndex(indices);
  wobbleGeometry(geometry, {
    amplitude: 0.003,
    frequency: 6,
    seed: 151,
    yWeight: 1,
  });
  geometry.computeBoundingSphere();
  return geometry;
}

export function createFabricLayer(): FabricLayer {
  const group = new THREE.Group();
  group.name = "village-fabric-layer";

  const textures = createVillageTextures();

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const drawFlagstone = (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    angle: number,
    rand: () => number
  ): void => {
    const verts = 7 + Math.floor(rand() * 3);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.beginPath();
    for (let i = 0; i < verts; i += 1) {
      const a = (i / verts) * Math.PI * 2;
      const wobble = 0.8 + rand() * 0.32;
      const px = Math.cos(a) * rx * wobble;
      const py = Math.sin(a) * ry * wobble;
      if (i === 0) ctx.moveTo(px, py);
      else {
        const prevA = ((i - 0.5) / verts) * Math.PI * 2;
        const cWobble = 0.86 + rand() * 0.24;
        ctx.quadraticCurveTo(
          Math.cos(prevA) * rx * cWobble,
          Math.sin(prevA) * ry * cWobble,
          px,
          py
        );
      }
    }
    ctx.closePath();

    const tone = rand();
    if (tone < 0.35) ctx.fillStyle = "rgba(232, 220, 196, 0.88)";
    else if (tone < 0.72) ctx.fillStyle = "rgba(219, 203, 176, 0.85)";
    else ctx.fillStyle = "rgba(204, 186, 156, 0.82)";
    ctx.fill();

    ctx.lineWidth = 2.2;
    ctx.strokeStyle = "rgba(138, 114, 84, 0.36)";
    ctx.stroke();

    // Soft top-left highlight wash so each stone reads as gently rounded.
    ctx.beginPath();
    ctx.ellipse(-rx * 0.16, -ry * 0.16, rx * 0.45, ry * 0.35, -0.2, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(248, 240, 224, 0.32)";
    ctx.fill();
    ctx.restore();
  };

  /**
   * Seamless watercolor road strip running along the texture's vertical (V) axis.
   * Solid warm sandy-ochre wash down the center, softly wavy/feathered alpha
   * along the left and right edges, with hand-painted flagstones baked in.
   */
  const createWatercolorRoadStripTexture = (): THREE.CanvasTexture | null => {
    if (typeof document === "undefined") return null;
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.clearRect(0, 0, size, size);

    const rand = mulberry32(91827);
    const img = ctx.createImageData(size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const v = (y / size) * Math.PI * 2;
      const waveLeft =
        Math.sin(v * 2 + 0.4) * 0.032 + Math.sin(v * 5 + 1.7) * 0.014;
      const waveRight =
        Math.sin(v * 2 + 2.1) * 0.032 + Math.sin(v * 5 + 0.9) * 0.014;
      const leftEdge = 0.14 + waveLeft;
      const rightEdge = 0.86 + waveRight;
      const feather = 0.13;

      for (let x = 0; x < size; x += 1) {
        const u = x / size;
        let alpha = 1;
        if (u < leftEdge) {
          alpha = Math.max(0, 1 - (leftEdge - u) / feather);
        } else if (u > rightEdge) {
          alpha = Math.max(0, 1 - (u - rightEdge) / feather);
        }
        // Smoothstep the feathered edge for a soft pigment bleed.
        alpha = alpha * alpha * (3 - 2 * alpha);
        if (alpha <= 0.004) continue;

        const mottle =
          Math.sin(u * 19 + v * 2) * 0.5 +
          Math.sin(u * 7 - v * 3) * 0.5;
        const r = Math.round(196 + mottle * 11);
        const g = Math.round(174 + mottle * 10);
        const b = Math.round(138 + mottle * 9);
        const idx = (y * size + x) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = Math.round(alpha * 238);
      }
    }
    ctx.putImageData(img, 0, 0);

    // Subtle mossy tint bleeding in along the very outer verges.
    for (let i = 0; i < 24; i += 1) {
      const side = rand() > 0.5 ? 0.14 + rand() * 0.08 : 0.78 + rand() * 0.08;
      const cy = rand() * size;
      const rad = 14 + rand() * 20;
      const grad = ctx.createRadialGradient(side * size, cy, 1, side * size, cy, rad);
      grad.addColorStop(0, "rgba(154, 168, 108, 0.24)");
      grad.addColorStop(1, "rgba(154, 168, 108, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }

    // Hand-painted flagstones arranged naturally along the lane.
    const rows = 5;
    for (let row = 0; row < rows; row += 1) {
      const baseY = ((row + 0.5) / rows) * size;
      const count = 2 + (row % 2);
      for (let col = 0; col < count; col += 1) {
        const span = 0.54;
        const u = 0.5 - span * 0.5 + ((col + 0.5) / count) * span + (rand() - 0.5) * 0.05;
        const rx = 18 + rand() * 14;
        const ry = 13 + rand() * 10;
        const angle = (rand() - 0.5) * 0.6;
        drawFlagstone(ctx, u * size, baseY + (rand() - 0.5) * 10, rx, ry, angle, rand);
      }
    }

    // Sandy granulation speckles for handmade paper tooth.
    for (let i = 0; i < 220; i += 1) {
      const u = 0.1 + rand() * 0.8;
      const py = rand() * size;
      const sr = 0.7 + rand() * 1.8;
      const alpha = 0.06 + rand() * 0.09;
      ctx.fillStyle =
        rand() > 0.48
          ? `rgba(142, 118, 86, ${alpha})`
          : `rgba(244, 234, 212, ${alpha})`;
      ctx.beginPath();
      ctx.arc(u * size, py, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
  };

  /**
   * Rounded watercolor junction hub texture matching `roadStripTexture` so
   * bends, T-junctions, crossings, and dead-ends blend smoothly.
   */
  const createWatercolorRoadHubTexture = (): THREE.CanvasTexture | null => {
    if (typeof document === "undefined") return null;
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.clearRect(0, 0, size, size);

    const rand = mulberry32(55213);
    const img = ctx.createImageData(size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dx = x / size - 0.5;
        const dy = y / size - 0.5;
        const angle = Math.atan2(dy, dx);
        const dist = Math.hypot(dx, dy);
        const wobble =
          Math.sin(angle * 3 + 0.7) * 0.024 + Math.sin(angle * 5 + 1.9) * 0.012;
        const inner = 0.31 + wobble;
        const outer = 0.47 + wobble;
        let alpha = 1;
        if (dist > inner) {
          alpha = Math.max(0, 1 - (dist - inner) / (outer - inner));
        }
        alpha = alpha * alpha * (3 - 2 * alpha);
        if (alpha <= 0.004) continue;

        const mottle =
          Math.sin(x * 0.08 + y * 0.05) * 0.5 +
          Math.sin(x * 0.04 - y * 0.09) * 0.5;
        const idx = (y * size + x) * 4;
        data[idx] = Math.round(196 + mottle * 11);
        data[idx + 1] = Math.round(174 + mottle * 10);
        data[idx + 2] = Math.round(138 + mottle * 9);
        data[idx + 3] = Math.round(alpha * 238);
      }
    }
    ctx.putImageData(img, 0, 0);

    // Center flagstone + soft ring of stones around the junction hub.
    drawFlagstone(ctx, size * 0.5, size * 0.5, 25, 20, rand() * Math.PI, rand);
    const ring = 6;
    for (let i = 0; i < ring; i += 1) {
      const a = (i / ring) * Math.PI * 2 + (rand() - 0.5) * 0.35;
      const dist = size * (0.21 + rand() * 0.06);
      drawFlagstone(
        ctx,
        size * 0.5 + Math.cos(a) * dist,
        size * 0.5 + Math.sin(a) * dist,
        18 + rand() * 10,
        14 + rand() * 8,
        rand() * Math.PI,
        rand
      );
    }

    // Matching sandy granulation speckles.
    for (let i = 0; i < 180; i += 1) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * size * 0.42;
      const sr = 0.7 + rand() * 1.8;
      const alpha = 0.06 + rand() * 0.09;
      ctx.fillStyle =
        rand() > 0.48
          ? `rgba(142, 118, 86, ${alpha})`
          : `rgba(244, 234, 212, ${alpha})`;
      ctx.beginPath();
      ctx.arc(size * 0.5 + Math.cos(a) * d, size * 0.5 + Math.sin(a) * d, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
  };

  const roadStripTexture = createWatercolorRoadStripTexture();
  const roadHubTexture = createWatercolorRoadHubTexture();
  const trackGeometry = <T extends THREE.BufferGeometry>(geometry: T): T => {
    geometries.push(geometry);
    return geometry;
  };
  const trackMaterial = <T extends THREE.Material>(material: T): T => {
    materials.push(material);
    return material;
  };

  const roadStripMaterial = trackMaterial(
    new THREE.MeshLambertMaterial({
      color: "#fff8eb",
      map: roadStripTexture ?? undefined,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -3,
    })
  );

  const roadHubMaterial = trackMaterial(
    new THREE.MeshLambertMaterial({
      color: "#fff8eb",
      map: roadHubTexture ?? undefined,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -3,
    })
  );

  const makeWash = (
    color: THREE.ColorRepresentation,
    options?: WashMaterialOptions
  ): THREE.MeshStandardMaterial =>
    trackMaterial(
      createWashMaterial(color, washUniforms, {
        roughness: 0.94,
        metalness: 0.02,
        ...(options ?? {}),
      })
    );

  // --- Pooled weathered wash materials --------------------------------------
  // Base tints stay bright and warm so `map * color` reads as luminous
  // hand-painted watercolor rather than muddy or dark.
  const mats = {
    pathSandstone: makeWash("#e9d8bc", {
      map: textures.plaster,
      surfaceStyle: "plaster",
      pencilMask: 0,
    }),
    roadVerge: makeWash("#c4ad86", {
      map: textures.plaster,
      surfaceStyle: "plaster",
      pencilMask: 0,
    }),
    stepStone: makeWash("#f0e3cc", {
      map: textures.plaster,
      surfaceStyle: "plaster",
      pencilMask: 0,
    }),
    lanternPlinth: makeWash("#faefde", {
      map: textures.stone,
      surfaceStyle: "stone",
      pencilMask: 0,
    }),
    twineWalnut: makeWash("#4a3427"),
    fenceTimber: makeWash("#f5e2c9", {
      map: textures.timber,
      surfaceStyle: "timber",
    }),
    timberPole: makeWash("#f2dcc0", {
      map: textures.timber,
      surfaceStyle: "timber",
    }),
    boatHull: makeWash("#ffe7c4", {
      map: textures.timber,
      surfaceStyle: "timber",
    }),
    boatBench: makeWash("#fff5e4", {
      map: textures.timber,
      surfaceStyle: "timber",
    }),
    boatMast: makeWash("#f7e5cf", {
      map: textures.timber,
      surfaceStyle: "timber",
    }),
    crateTimber: makeWash("#fff2de", {
      map: textures.timber,
      surfaceStyle: "timber",
    }),
    barrelTimber: makeWash("#f8e6cc", {
      map: textures.timber,
      surfaceStyle: "timber",
    }),
    lanternWalnut: makeWash("#f0dcc4", {
      map: textures.timber,
      surfaceStyle: "timber",
    }),
    linen: makeWash("#faf3e6", {
      map: textures.plaster,
      side: THREE.DoubleSide,
      surfaceStyle: "plaster",
    }),
    sageCloth: makeWash("#cfe0c0", {
      map: textures.plaster,
      side: THREE.DoubleSide,
      surfaceStyle: "plaster",
    }),
    blushCloth: makeWash("#f6d6cb", {
      map: textures.plaster,
      side: THREE.DoubleSide,
      surfaceStyle: "plaster",
    }),
    ochreCloth: makeWash("#f0d19a", {
      map: textures.plaster,
      side: THREE.DoubleSide,
      surfaceStyle: "plaster",
    }),
    madderCloth: makeWash("#e6a394", {
      map: textures.plaster,
      side: THREE.DoubleSide,
      surfaceStyle: "plaster",
    }),
    creamCloth: makeWash("#fffaf0", {
      map: textures.plaster,
      side: THREE.DoubleSide,
      surfaceStyle: "plaster",
    }),
    terracottaCloth: makeWash("#f0b59e", {
      map: textures.plaster,
      side: THREE.DoubleSide,
      surfaceStyle: "plaster",
    }),
  };

  const laundryMaterials: THREE.MeshStandardMaterial[] = [
    mats.linen,
    mats.sageCloth,
    mats.blushCloth,
  ];
  const buntingMaterials: THREE.MeshStandardMaterial[] = [
    mats.ochreCloth,
    mats.madderCloth,
    mats.creamCloth,
  ];

  const lanternGlassMaterial = trackMaterial(
    new THREE.MeshStandardMaterial({
      color: "#f8dfae",
      emissive: "#ffbe5c",
      emissiveIntensity: LANTERN_DAY_GLOW,
      roughness: 0.38,
      metalness: 0.04,
    })
  );

  // --- Pooled hand-drawn geometries -----------------------------------------
  // Both geometries span y ∈ [-0.028, +0.028] so pads and arms share one
  // flush top plane while their skirts seat cleanly into undulating meadow.
  const padDisc = trackGeometry(
    wobbleGeometry(new THREE.CylinderGeometry(0.5, 0.54, 0.056, 14), {
      amplitude: 0.03,
      frequency: 6,
      seed: 3,
      yWeight: 0,
    })
  );

  const washPlaneGeometry = trackGeometry(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  );

  const pathArmGeometry = trackGeometry(
    createSketchBox(1, 0.056, 1, {
      widthSegments: 5,
      heightSegments: 1,
      depthSegments: 5,
      amplitude: 0.018,
      frequency: 4.5,
      seed: 5,
      lockBottom: true,
      yWeight: 0.08,
    }).translate(0, -0.028, 0)
  );

  const twineCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.5, 0, 0),
    new THREE.Vector3(0, -OVERHEAD_CONTROL_SAG, 0),
    new THREE.Vector3(0.5, 0, 0)
  );
  const twineGeometry = trackGeometry(
    new THREE.TubeGeometry(twineCurve, 10, 0.008, 4, false)
  );

  const hangRectGeometry = trackGeometry(
    wobbleGeometry(new THREE.PlaneGeometry(1, 1, 4, 4).translate(0, -0.5, 0), {
      amplitude: 0.008,
      frequency: 4.5,
      seed: 9,
      yWeight: 0.25,
    })
  );

  const pennantGeometry = trackGeometry(createPennantGeometry());

  const fencePostGeometry = trackGeometry(
    createSketchCylinder(0.02, 0.025, FENCE_HEIGHT, 8, 4, {
      seed: 211,
      amplitude: 0.006,
      frequency: 8,
      lockBottom: true,
    })
  );

  const fenceRailGeometries = [
    trackGeometry(
      createSketchPlank(
        FENCE_RAIL_LENGTH,
        0.026,
        TILE_SIZE * 0.026,
        227
      )
    ),
    trackGeometry(
      createSketchPlank(
        FENCE_RAIL_LENGTH,
        0.026,
        TILE_SIZE * 0.026,
        239
      )
    ),
  ];

  const rowboatHullGeometry = trackGeometry(
    createBoatHullGeometry(1, 1, 101)
  );
  const sailboatHullGeometry = trackGeometry(
    createBoatHullGeometry(0.92, 1.04, 137)
  );
  const boatBenchGeometry = trackGeometry(
    createSketchPlank(0.034, 0.012, 0.126, 23)
  );
  const boatMastGeometry = trackGeometry(
    createSketchCylinder(0.007, 0.01, 0.32, 6, 5, {
      seed: 29,
      amplitude: 0.005,
      frequency: 8,
      lockBottom: true,
    })
  );
  const sailGeometry = trackGeometry(createSailGeometry());

  const crateGeometry = trackGeometry(
    createSketchBox(CRATE_SIZE, CRATE_SIZE * 0.92, CRATE_SIZE, {
      widthSegments: 2,
      heightSegments: 2,
      depthSegments: 2,
      amplitude: 0.006,
      frequency: 9,
      seed: 41,
      lockBottom: true,
    })
  );
  const barrelGeometry = trackGeometry(
    createSketchCylinder(0.032, 0.038, BARREL_HEIGHT, 10, 4, {
      seed: 47,
      amplitude: 0.005,
      frequency: 8,
      lockBottom: true,
    })
  );
  const barrelBandLowGeometry = trackGeometry(
    createSketchCylinder(0.036, 0.038, 0.008, 10, 1, {
      seed: 49,
      amplitude: 0.0015,
      frequency: 10,
      lockBottom: false,
    })
  );
  const barrelBandHighGeometry = trackGeometry(
    createSketchCylinder(0.032, 0.034, 0.008, 10, 1, {
      seed: 53,
      amplitude: 0.0015,
      frequency: 10,
      lockBottom: false,
    })
  );

  const lanternPlinthGeometry = trackGeometry(
    createSketchBox(0.1, 0.04, 0.1, {
      widthSegments: 2,
      heightSegments: 2,
      depthSegments: 2,
      amplitude: 0.008,
      frequency: 8,
      seed: 61,
      lockBottom: true,
    })
  );
  const lanternPostGeometry = trackGeometry(
    createSketchCylinder(
      TILE_SIZE * 0.027,
      TILE_SIZE * 0.032,
      LANTERN_HEIGHT,
      8,
      5,
      {
        seed: 67,
        amplitude: 0.008,
        frequency: 6,
        lockBottom: true,
      }
    )
  );
  const lanternArmGeometry = trackGeometry(
    createSketchBox(0.18, 0.028, 0.034, {
      widthSegments: 3,
      heightSegments: 2,
      depthSegments: 2,
      amplitude: 0.007,
      frequency: 9,
      seed: 71,
    })
  );
  const lanternHangerGeometry = trackGeometry(
    createSketchBox(0.018, 0.06, 0.018, {
      widthSegments: 1,
      heightSegments: 2,
      depthSegments: 1,
      amplitude: 0.004,
      frequency: 10,
      seed: 73,
    })
  );
  const lanternCapGeometry = trackGeometry(
    createSketchBox(0.095, 0.024, 0.095, {
      widthSegments: 2,
      heightSegments: 2,
      depthSegments: 2,
      amplitude: 0.005,
      frequency: 9,
      seed: 75,
    })
  );
  const lanternBaseGeometry = trackGeometry(
    createSketchBox(0.09, 0.022, 0.09, {
      widthSegments: 2,
      heightSegments: 2,
      depthSegments: 2,
      amplitude: 0.005,
      frequency: 9,
      seed: 77,
    })
  );
  const lanternGlassGeometry = trackGeometry(
    createSketchBox(0.078, 0.1, 0.078, {
      widthSegments: 2,
      heightSegments: 2,
      depthSegments: 2,
      amplitude: 0.003,
      frequency: 8,
      seed: 79,
    })
  );

  const makeMesh = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    parent?: THREE.Object3D
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (parent) parent.add(mesh);
    return mesh;
  };

  // --- Per-sync state -------------------------------------------------------
  let dynamicRoot: THREE.Group | null = null;
  const pooledGeometrySet = new Set<THREE.BufferGeometry>(geometries);
  const syncGeometries: THREE.BufferGeometry[] = [];
  const hangingEntries: HangingEntry[] = [];
  const boatEntries: BoatEntry[] = [];
  let disposed = false;

  const trackSyncGeometry = <T extends THREE.BufferGeometry>(geometry: T): T => {
    syncGeometries.push(geometry);
    return geometry;
  };

  const disposeSyncGeometries = (): void => {
    for (let i = 0; i < syncGeometries.length; i += 1) {
      syncGeometries[i]!.dispose();
    }
    syncGeometries.length = 0;
  };

  const clearDynamicRoot = (): void => {
    if (dynamicRoot) {
      group.remove(dynamicRoot);
      dynamicRoot.clear();
      dynamicRoot = null;
    }
    disposeSyncGeometries();
  };

  const sync = (
    world: VillageWorldState,
    plan: VillagePlan,
    fabric: FabricPlan
  ): void => {
    if (disposed) return;

    clearDynamicRoot();
    hangingEntries.length = 0;
    boatEntries.length = 0;

    const size = world.size;
    const phase = terrainPhase(world.seed);
    const heightSampler = createTerrainHeightSampler(world);

    const buildingKeys = new Set<string>();
    for (const building of plan.buildings) {
      buildingKeys.add(coordKey(building.x, building.z));
    }
    const bridgeKeys = new Set<string>();
    for (const path of plan.paths) {
      if (path.isBridge) bridgeKeys.add(coordKey(path.x, path.z));
    }
    const pathKeys = new Set<string>();
    for (const path of plan.paths) {
      pathKeys.add(coordKey(path.x, path.z));
    }

    const content = new THREE.Group();
    content.name = "village-fabric-content";
    dynamicRoot = content;
    group.add(content);

    const pathsRoot = new THREE.Group();
    pathsRoot.name = "fabric-paths";
    const overheadsRoot = new THREE.Group();
    overheadsRoot.name = "fabric-overheads";
    const fencesRoot = new THREE.Group();
    fencesRoot.name = "fabric-fences";
    const boatsRoot = new THREE.Group();
    boatsRoot.name = "fabric-boats";
    const lanternsRoot = new THREE.Group();
    lanternsRoot.name = "fabric-lanterns";
    content.add(
      pathsRoot,
      overheadsRoot,
      fencesRoot,
      boatsRoot,
      lanternsRoot
    );

    // --- 1. Connected cobble lanes & stone-stepped slopes --------------------
    for (const path of fabric.paths) {
      if (path.isBridge) continue;
      const [wx, , wz] = gridToWorld(path.x, path.z, size, path.elevation);
      const y =
        sampleSurfaceHeight(world, path.x, path.z, phase) +
        PATH_SURFACE_OFFSET;

      // Textured watercolor road hub draped over the local terrain heightfield
      // so it follows slopes smoothly with zero clipping into hills/shoreline.
      const buildDrapedPlane = (
        cx: number,
        cz: number,
        width: number,
        length: number,
        rotY: number,
        yLift: number
      ): THREE.BufferGeometry => {
        const segs = 4;
        const geo = trackSyncGeometry(
          new THREE.PlaneGeometry(width, length, segs, segs)
        );
        geo.rotateX(-Math.PI / 2);
        if (rotY !== 0) geo.rotateY(rotY);
        const pos = geo.getAttribute("position");
        for (let i = 0; i < pos.count; i += 1) {
          const lx = pos.getX(i);
          const lz = pos.getZ(i);
          const wvx = cx + lx;
          const wvz = cz + lz;
          const gx = wvx / TILE_SIZE + (size - 1) * 0.5;
          const gz = wvz / TILE_SIZE + (size - 1) * 0.5;
          const clampedX = Math.max(0, Math.min(size - 1, gx));
          const clampedZ = Math.max(0, Math.min(size - 1, gz));
          const h = heightSampler(clampedX, clampedZ);
          pos.setY(i, h + yLift);
        }
        pos.needsUpdate = true;
        geo.computeVertexNormals();
        return geo;
      };

      const hubSize = (PAD_RADIUS + SHOULDER_EXTRA) * 2.55;
      const hubRot = ((path.x * 7 + path.z * 13) % 8) * (Math.PI / 4);
      const padHub = new THREE.Mesh(
        buildDrapedPlane(wx, wz, hubSize, hubSize, hubRot, PATH_SURFACE_OFFSET + 0.024),
        roadHubMaterial
      );
      padHub.position.set(wx, 0, wz);
      padHub.renderOrder = 1;
      padHub.castShadow = false;
      padHub.receiveShadow = true;
      pathsRoot.add(padHub);

      // Connected watercolor road strips running to each neighbor tile.
      const stripBreadth = ARM_WIDTH + SHOULDER_EXTRA * 3.1;
      for (const dir of MASK_DIRECTIONS) {
        if ((path.mask & dir.bit) === 0) continue;
        const neighborKey = coordKey(
          path.x + dir.dx,
          path.z + dir.dz
        );
        const outer =
          buildingKeys.has(neighborKey) || bridgeKeys.has(neighborKey)
            ? ARM_OVERREACH
            : HALF_TILE;
        const armLength = outer + PAD_RADIUS * 0.25;
        if (armLength <= 0) continue;
        const center = outer * 0.5;
        const armX = wx + dir.dx * center;
        const armZ = wz + dir.dz * center;
        const armRot = dir.dx !== 0 ? Math.PI / 2 : 0;

        const armStrip = new THREE.Mesh(
          buildDrapedPlane(
            armX,
            armZ,
            stripBreadth,
            armLength,
            armRot,
            PATH_SURFACE_OFFSET + 0.026
          ),
          roadStripMaterial
        );
        armStrip.position.set(armX, 0, armZ);
        armStrip.renderOrder = 1;
        armStrip.castShadow = false;
        armStrip.receiveShadow = true;
        pathsRoot.add(armStrip);
      }

      // Automatic stone steps when an orthogonal land/path neighbor rises.
      const cell = world.terrain[path.z]?.[path.x];
      if (!cell) continue;
      for (const dir of MASK_DIRECTIONS) {
        const nx = path.x + dir.dx;
        const nz = path.z + dir.dz;
        const neighbor = world.terrain[nz]?.[nx];
        if (!neighbor) continue;
        if (neighbor.kind === "water") continue;
        if (neighbor.elevation <= cell.elevation + 0.25) continue;
        const neighborKey = coordKey(nx, nz);
        const isLandOrPath =
          neighbor.kind === "hill" ||
          neighbor.kind === "cliff" ||
          pathKeys.has(neighborKey) ||
          buildingKeys.has(neighborKey);
        if (!isLandOrPath) continue;

        const neighborY =
          sampleSurfaceHeight(world, nx, nz, phase) + PATH_SURFACE_OFFSET;
        const rawRise = neighborY - y;
        const totalRise =
          rawRise > 0.02
            ? rawRise
            : (neighbor.elevation - cell.elevation) * 0.5;
        const stairSeed = hashCoords(path.x, path.z, dir.bit * 17 + 3);
        const stepCount = 3 + (hashSeed(stairSeed) & 1);
        const yaw = dir.dx !== 0 ? Math.PI / 2 : 0;

        for (let i = 0; i < stepCount; i += 1) {
          const stepSeed = hashSeed(stairSeed ^ Math.imul(i + 1, 0x9e3779b1));
          const t = (i + 0.5) / stepCount;
          const dist = 0.19 + t * 0.28;
          const jitter = (seedUnit(stepSeed, 8) - 0.5) * 0.05;
          const lateral = (seedUnit(stepSeed, 9) - 0.5) * 0.035;
          const stepWidth =
            TILE_SIZE * 0.34 * (0.92 + seedUnit(stepSeed, 10) * 0.16);
          const stepDepth = TILE_SIZE * 0.095 * (0.9 + seedUnit(stepSeed, 11) * 0.2);
          const stepHeight = Math.max(
            0.055,
            totalRise / stepCount + 0.028
          );

          const stepGeometry = trackSyncGeometry(
            createSketchBox(stepWidth, stepHeight, stepDepth, {
              widthSegments: 3,
              heightSegments: 2,
              depthSegments: 2,
              amplitude: 0.012,
              frequency: 6.5,
              seed: (stepSeed % 997) + 1,
              lockBottom: true,
              yWeight: 0.8,
            })
          );

          const step = makeMesh(
            stepGeometry,
            mats.stepStone,
            wx + dir.dx * (dist + jitter) + dir.dz * lateral,
            y + totalRise * (i / stepCount) - 0.012 + stepHeight * 0.5,
            wz + dir.dz * (dist + jitter) + dir.dx * lateral,
            pathsRoot
          );
          step.castShadow = false;
          step.rotation.y =
            yaw + (seedUnit(stepSeed, 12) - 0.5) * 0.18;
          step.rotation.x = (seedUnit(stepSeed, 13) - 0.5) * 0.07;
          step.rotation.z = (seedUnit(stepSeed, 14) - 0.5) * 0.07;
        }
      }
    }

    // --- 2. Alley overheads (laundry / bunting) -----------------------------
    for (const overhead of fabric.overheads) {
      const [x1, , z1] = gridToWorld(
        overhead.x1,
        overhead.z1,
        size,
        overhead.elevation
      );
      const [x2, , z2] = gridToWorld(
        overhead.x2,
        overhead.z2,
        size,
        overhead.elevation
      );
      const dx = x2 - x1;
      const dz = z2 - z1;
      const rawLength = Math.hypot(dx, dz);
      const lineLength = rawLength > 0.0001 ? rawLength : TILE_SIZE;
      const ux = dx / lineLength;
      const uz = dz / lineLength;
      const yaw = Math.atan2(-uz, ux);
      const baseY =
        (sampleSurfaceHeight(world, overhead.x1, overhead.z1, phase) +
          sampleSurfaceHeight(world, overhead.x2, overhead.z2, phase)) *
        0.5;

      const overheadRoot = new THREE.Group();
      overheadRoot.name = `fabric-overhead-${overhead.id}`;
      overheadRoot.position.set(
        (x1 + x2) * 0.5,
        baseY + OVERHEAD_HEIGHT,
        (z1 + z2) * 0.5
      );
      overheadRoot.rotation.y = yaw;
      overheadsRoot.add(overheadRoot);

      const twine = new THREE.Mesh(twineGeometry, mats.twineWalnut);
      twine.scale.x = lineLength;
      twine.castShadow = false;
      twine.receiveShadow = false;
      overheadRoot.add(twine);

      // Small timber pegs tucked at the ends of the line, like clothesline
      // poles tied into the alley walls.
      for (const endSign of [-1, 1]) {
        const pole = makeMesh(
          boatMastGeometry,
          mats.timberPole,
          endSign * (lineLength * 0.5 - 0.015),
          -0.16,
          0,
          overheadRoot
        );
        pole.scale.set(0.85, 0.75, 0.85);
        pole.rotation.z = endSign * 0.05;
      }

      const pieceCount = 3 + (hashSeed(overhead.seed) & 1);
      const isLaundry = overhead.kind === "laundry";
      const pieceGeometry = isLaundry ? hangRectGeometry : pennantGeometry;
      const palette = isLaundry ? laundryMaterials : buntingMaterials;

      for (let i = 0; i < pieceCount; i += 1) {
        const t = 0.18 + ((i + 0.5) / pieceCount) * 0.64;
        const curveY =
          -2 * OVERHEAD_CONTROL_SAG * t * (1 - t);
        const paletteIndex =
          (((overhead.seed + i) % palette.length) + palette.length) %
          palette.length;
        const piece = new THREE.Mesh(
          pieceGeometry,
          palette[paletteIndex]!
        );

        const width = isLaundry
          ? 0.09 + seedUnit(overhead.seed, i * 2) * 0.025
          : 0.075 + seedUnit(overhead.seed, i * 2) * 0.02;
        const height = isLaundry
          ? 0.11 + seedUnit(overhead.seed, i * 2 + 1) * 0.04
          : 0.085 + seedUnit(overhead.seed, i * 2 + 1) * 0.03;

        piece.position.set((t - 0.5) * lineLength, curveY - 0.002, 0);
        piece.scale.set(width, height, 1);
        piece.castShadow = true;
        piece.receiveShadow = true;
        piece.userData.dynamic = true;
        overheadRoot.add(piece);

        hangingEntries.push({
          object: piece,
          phase: seedUnit(overhead.seed, i * 5 + 9) * Math.PI * 2,
          speed: 1.6 + seedUnit(overhead.seed, i * 5 + 10) * 0.8,
          amplitude: 0.16 + seedUnit(overhead.seed, i * 5 + 11) * 0.08,
          lineX: ux,
          lineZ: uz,
          normalX: -uz,
          normalZ: ux,
        });
      }
    }

    // --- 3. Crooked split-rail garden fences ---------------------------------
    for (const fence of fabric.fences) {
      const [wx, , wz] = gridToWorld(fence.x, fence.z, size, fence.elevation);
      const groundY = sampleSurfaceHeight(world, fence.x, fence.z, phase);
      const fenceRoot = new THREE.Group();
      fenceRoot.name = `fabric-fence-${fence.x}-${fence.z}-${fence.side}`;
      fenceRoot.position.set(wx, groundY, wz);
      fencesRoot.add(fenceRoot);

      const alongX = fence.side === "N" || fence.side === "S";
      const edgeSign = fence.side === "N" || fence.side === "W" ? -1 : 1;
      const edgeOffset = edgeSign * FENCE_EDGE_INSET;
      const sideSalt =
        fence.side === "N" ? 1 : fence.side === "E" ? 2 : fence.side === "S" ? 3 : 4;
      const fenceSeed = hashCoords(fence.x, fence.z, sideSalt * 31);

      const postOffsets = [-TILE_SIZE * 0.42, 0, TILE_SIZE * 0.42];
      for (let i = 0; i < postOffsets.length; i += 1) {
        const offset = postOffsets[i]!;
        const post = makeMesh(
          fencePostGeometry,
          mats.fenceTimber,
          alongX ? offset : edgeOffset,
          FENCE_HEIGHT * 0.5 - 0.006,
          alongX ? edgeOffset : offset,
          fenceRoot
        );
        post.castShadow = false;
        const leanX = (seedUnit(fenceSeed, i * 2) * 2 - 1) * 0.06;
        const leanZ = (seedUnit(fenceSeed, i * 2 + 1) * 2 - 1) * 0.06;
        post.rotation.x = leanX;
        post.rotation.z = leanZ;
      }

      const railHeights = [0.068, 0.132];
      for (let r = 0; r < railHeights.length; r += 1) {
        const railY =
          railHeights[r]! + (seedUnit(fenceSeed, 20 + r) - 0.5) * 0.008;
        const railGeometry =
          fenceRailGeometries[(r + (fenceSeed & 1)) % fenceRailGeometries.length]!;
        const rail = makeMesh(
          railGeometry,
          mats.fenceTimber,
          alongX ? 0 : edgeOffset,
          railY,
          alongX ? edgeOffset : 0,
          fenceRoot
        );
        rail.castShadow = false;
        if (!alongX) {
          rail.rotation.y = Math.PI / 2;
        }
        rail.rotation.z = (seedUnit(fenceSeed, 30 + r) * 2 - 1) * 0.025;
      }
    }

    // --- 4. Weathered moored rowboats & tiny sailboats -----------------------
    for (const boat of fabric.boats) {
      const [wx, , wz] = gridToWorld(boat.x, boat.z, size, 0);
      const boatRoot = new THREE.Group();
      boatRoot.name = `fabric-boat-${boat.id}`;
      boatRoot.position.set(wx, BOAT_FLOAT_Y, wz);
      boatRoot.rotation.y = -boat.facing;
      boatsRoot.add(boatRoot);

      const body = new THREE.Group();
      body.userData.dynamic = true;
      boatRoot.add(body);

      const isSailboat = seedUnit(boat.seed, 0) >= 0.5;
      const hull = makeMesh(
        isSailboat ? sailboatHullGeometry : rowboatHullGeometry,
        mats.boatHull,
        0,
        0,
        0,
        body
      );
      hull.rotation.y = (seedUnit(boat.seed, 5) - 0.5) * 0.06;

      if (isSailboat) {
        const mastLean = (seedUnit(boat.seed, 6) - 0.5) * 0.12;
        const mast = makeMesh(
          boatMastGeometry,
          mats.boatMast,
          -0.035,
          0.19,
          0,
          body
        );
        mast.rotation.z = mastLean;

        const sail = makeMesh(sailGeometry, mats.creamCloth, -0.035, 0.055, 0, body);
        sail.castShadow = true;
        sail.receiveShadow = true;
        sail.rotation.y = (seedUnit(boat.seed, 7) - 0.5) * 0.12;

        const pennant = makeMesh(
          pennantGeometry,
          mats.terracottaCloth,
          -0.035,
          0.355,
          0,
          body
        );
        pennant.scale.set(0.034, 0.022, 1);
        pennant.rotation.z = Math.PI / 2 + (seedUnit(boat.seed, 8) - 0.5) * 0.25;
        pennant.castShadow = false;

        body.add(
          makeMesh(
            boatBenchGeometry,
            mats.boatBench,
            0.09,
            0.02,
            0,
            body
          )
        );
      } else {
        for (const sx of [-0.055, 0.055]) {
          const bench = makeMesh(
            boatBenchGeometry,
            mats.boatBench,
            sx,
            0.02,
            0,
            body
          );
          bench.rotation.y = (seedUnit(boat.seed, sx > 0 ? 9 : 10) - 0.5) * 0.08;
        }
      }

      boatEntries.push({
        root: boatRoot,
        body,
        baseY: BOAT_FLOAT_Y,
        phase: seedUnit(boat.seed, 1) * Math.PI * 2,
        bobSpeed: 1.05 + seedUnit(boat.seed, 2) * 0.45,
        rockSpeed: 0.85 + seedUnit(boat.seed, 3) * 0.4,
        rockAmount: 0.035 + seedUnit(boat.seed, 4) * 0.025,
      });
    }

    // --- 5. Junction lanterns & dockside clutter -----------------------------
    for (const lantern of fabric.lanterns) {
      const [wx, , wz] = gridToWorld(
        lantern.x,
        lantern.z,
        size,
        lantern.elevation
      );
      const groundY = sampleSurfaceHeight(world, lantern.x, lantern.z, phase);
      const lanternRoot = new THREE.Group();
      lanternRoot.name = `fabric-lantern-${lantern.id}`;
      lanternRoot.position.set(wx, groundY, wz);
      lanternsRoot.add(lanternRoot);

      const plinth = makeMesh(
        lanternPlinthGeometry,
        mats.lanternPlinth,
        0,
        0.02,
        0,
        lanternRoot
      );
      plinth.castShadow = true;

      const post = makeMesh(
        lanternPostGeometry,
        mats.lanternWalnut,
        0,
        LANTERN_HEIGHT * 0.5,
        0,
        lanternRoot
      );
      post.castShadow = true;

      // Small stone foot, overhanging timber arm, hanger and lantern frame.
      lanternRoot.add(
        makeMesh(
          lanternArmGeometry,
          mats.lanternWalnut,
          0.06,
          LANTERN_HEIGHT - 0.02,
          0,
          lanternRoot
        )
      );
      const glassX = 0.13;
      lanternRoot.add(
        makeMesh(
          lanternHangerGeometry,
          mats.lanternWalnut,
          glassX,
          0.515,
          0,
          lanternRoot
        )
      );
      lanternRoot.add(
        makeMesh(
          lanternCapGeometry,
          mats.lanternWalnut,
          glassX,
          0.475,
          0,
          lanternRoot
        )
      );

      const glass = makeMesh(
        lanternGlassGeometry,
        lanternGlassMaterial,
        glassX,
        0.412,
        0,
        lanternRoot
      );
      glass.castShadow = false;
      glass.receiveShadow = false;

      lanternRoot.add(
        makeMesh(
          lanternBaseGeometry,
          mats.lanternWalnut,
          glassX,
          0.35,
          0,
          lanternRoot
        )
      );

      // Tiny weathered crate or barrel tucked beside the lantern.
      const clutterSeed = hashCoords(lantern.x, lantern.z, world.seed + 19);
      const clutterAngle = seedUnit(clutterSeed, 1) * Math.PI * 2;
      const clutterRadius = 0.13 + seedUnit(clutterSeed, 2) * 0.035;
      const clutterX = Math.cos(clutterAngle) * clutterRadius;
      const clutterZ = Math.sin(clutterAngle) * clutterRadius;
      const isBarrel = (hashSeed(clutterSeed) & 1) === 1;

      if (isBarrel) {
        const barrel = makeMesh(
          barrelGeometry,
          mats.barrelTimber,
          clutterX,
          BARREL_HEIGHT * 0.5,
          clutterZ,
          lanternRoot
        );
        barrel.rotation.y = clutterAngle;
        barrel.rotation.z = (seedUnit(clutterSeed, 3) - 0.5) * 0.12;
        lanternRoot.add(
          makeMesh(
            barrelBandLowGeometry,
            mats.twineWalnut,
            clutterX,
            BARREL_HEIGHT * 0.28,
            clutterZ,
            lanternRoot
          )
        );
        lanternRoot.add(
          makeMesh(
            barrelBandHighGeometry,
            mats.twineWalnut,
            clutterX,
            BARREL_HEIGHT * 0.72,
            clutterZ,
            lanternRoot
          )
        );
      } else {
        const crate = makeMesh(
          crateGeometry,
          mats.crateTimber,
          clutterX,
          CRATE_SIZE * 0.46,
          clutterZ,
          lanternRoot
        );
        crate.rotation.y = clutterAngle + 0.35;
      }
    }

    // Batch all static fabric pieces (paths, steps, fences, lantern bases,
    // overhead poles/twine) across the plan per material. Hanging cloths and
    // bobbing boat bodies stay dynamic and keep their own transforms.
    mergeStaticGroup(content, {
      shouldDisposeGeometry: () => false,
      respectMeshShadowFlags: true,
    });
    for (let i = 0; i < syncGeometries.length; i += 1) {
      syncGeometries[i]!.dispose();
    }
    syncGeometries.length = 0;
    const mergedGeometries = new Set<THREE.BufferGeometry>();
    content.traverse((object) => {
      const holder = object as THREE.Object3D & {
        geometry?: THREE.BufferGeometry;
      };
      const geometry = holder.geometry;
      if (!geometry) return;
      if (pooledGeometrySet.has(geometry)) return;
      if (mergedGeometries.has(geometry)) return;
      mergedGeometries.add(geometry);
      syncGeometries.push(geometry);
    });
  };

  // --- Per-frame update (zero allocations) ----------------------------------
  const update = (
    _dt: number,
    elapsed: number,
    duskFactor: number,
    wind: WindState
  ): void => {
    if (disposed) return;

    const windStrength = wind.strength;
    const windX = wind.x;
    const windZ = wind.z;

    for (let i = 0; i < hangingEntries.length; i += 1) {
      const entry = hangingEntries[i]!;
      const localWindX = windX * entry.lineX + windZ * entry.lineZ;
      const localWindZ = windX * entry.normalX + windZ * entry.normalZ;
      const swing = entry.amplitude * (0.35 + windStrength * 0.65);
      const phase = elapsed * entry.speed + entry.phase;
      entry.object.rotation.z =
        Math.sin(phase) * swing + localWindX * windStrength * 0.14;
      entry.object.rotation.x =
        Math.cos(elapsed * entry.speed * 0.73 + entry.phase * 1.7) *
          swing *
          0.5 -
        localWindZ * windStrength * 0.16;
    }

    for (let i = 0; i < boatEntries.length; i += 1) {
      const boat = boatEntries[i]!;
      const bob = Math.sin(elapsed * boat.bobSpeed + boat.phase) * 0.012;
      boat.root.position.y = boat.baseY + bob;
      boat.body.rotation.x =
        Math.sin(elapsed * boat.rockSpeed + boat.phase * 1.3) *
        boat.rockAmount;
      boat.body.rotation.z =
        Math.cos(elapsed * boat.rockSpeed * 0.8 + boat.phase) *
        boat.rockAmount *
        0.55;
    }

    let dusk = duskFactor;
    if (!Number.isFinite(dusk)) dusk = 0;
    if (dusk < 0) dusk = 0;
    else if (dusk > 1) dusk = 1;
    const smoothDusk = dusk * dusk * (3 - 2 * dusk);
    lanternGlassMaterial.emissiveIntensity =
      LANTERN_DAY_GLOW +
      (LANTERN_DUSK_GLOW - LANTERN_DAY_GLOW) * smoothDusk;
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    clearDynamicRoot();
    hangingEntries.length = 0;
    boatEntries.length = 0;
    for (let i = 0; i < geometries.length; i += 1) {
      geometries[i]!.dispose();
    }
    geometries.length = 0;
    for (let i = 0; i < materials.length; i += 1) {
      materials[i]!.dispose();
    }
    materials.length = 0;
    roadStripTexture?.dispose();
    roadHubTexture?.dispose();
    textures.dispose();
    group.clear();
  };

  return { group, sync, update, dispose };
}
