/**
 * Procedural watercolor village meshes: island terrain, ink-and-wash
 * buildings, wildflower gardens and soft cobble paths.
 *
 * Everything is generated from the deterministic world state + resolved plan,
 * so a fresh seed rebuilds the island, while incremental edits simply sync the
 * affected buildings / gardens / paths.
 */

import * as THREE from "three";

import { createHeroCottage } from "./heroCottage";
import type { HeroCottageInstance } from "./heroCottage";
import { createVillageMaterialKit } from "./kit";
import {
  createWashMaterial,
  SEPIA_INK_COLOR,
  washUniforms,
} from "./paint";
import type { WashMaterialOptions } from "./paint";
import type {
  PathCell,
  ResolvedBuilding,
  ResolvedGarden,
  VillagePlan,
} from "./resolve";
import {
  createInkEdges,
  createSketchBox,
  createSketchCylinder,
  createSketchPlank,
  createSketchRoof,
  wobbleGeometry,
} from "./sketchGeometry";
import { createVillageTextures } from "./textures";
import type {
  TerrainCell,
  TerrainKind,
  VillageWorldState,
} from "./world";

export const TILE_SIZE = 1.0;

/** Height step between terrain elevation levels (0 = flat, 1 = hill). */
const ELEVATION_STEP = 0.45;
/** Terrain heightfield mesh vertices per tile along each axis. */
export const TERRAIN_MESH_SEGMENTS_PER_TILE = 4;

type VillageWorldStateWithTrees = VillageWorldState & {
  trees?: Set<string>;
};

const WATER_CELL_HEIGHT = -0.28;
/** Deterministic ±bed variation so the sunken brook floor undulates (-0.30..-0.26). */
const WATER_BED_VARIATION = 0.02;
const BANK_CELL_HEIGHT = 0.03;
const MEADOW_CELL_HEIGHT = 0.14;
const HILL_CELL_HEIGHT = 1.05;
const WATER_PLANE_Y = -0.05;
const WATER_PLANE_OPACITY = 0.86;

const TERRAIN_SAMPLE_RADIUS = 2;
const TERRAIN_SAMPLE_SIGMA = 0.85;
/** Compact kernel that isolates the crisp water-vs-land shoreline transition. */
const SHORE_SAMPLE_RADIUS = 1.6;
const SHORE_SAMPLE_RADIUS_SQ = SHORE_SAMPLE_RADIUS * SHORE_SAMPLE_RADIUS;
const SHORE_SAMPLE_SIGMA = 0.46;
const SHORE_WATER_MASK_MIN = 0.34;
const SHORE_WATER_MASK_MAX = 0.66;

function terrainPhase(seed: number): number {
  const rand = mulberry32((seed ^ 0x3c6ef372) >>> 0);
  return rand() * Math.PI * 2;
}

/**
 * Gentle deterministic horizontal warp so grid-aligned shorelines read as
 * hand-drawn organic curves instead of square voxel steps.
 */
function warpHorizontal(
  gx: number,
  gz: number,
  phase: number
): [number, number] {
  const warpedX =
    gx +
    Math.sin(gz * 1.85 + phase * 1.3) * 0.075 +
    Math.sin(gz * 0.7 - phase) * 0.035;
  const warpedZ =
    gz +
    Math.sin(gx * 1.65 + phase * 1.7) * 0.075 +
    Math.sin(gx * 0.65 + phase * 0.6) * 0.035;
  return [warpedX, warpedZ];
}

function terrainCellHeight(
  kind: TerrainKind,
  x: number,
  z: number,
  phase: number
): number {
  switch (kind) {
    case "water":
      return (
        WATER_CELL_HEIGHT +
        Math.sin(x * 1.45 + z * 1.15 + phase) * WATER_BED_VARIATION
      );
    case "bank":
      return BANK_CELL_HEIGHT;
    case "hill":
      return (
        HILL_CELL_HEIGHT +
        Math.sin(x * 1.3 + z * 0.9 + phase) * 0.032 +
        Math.sin(x * 0.6 - z * 1.7 + phase * 1.3) * 0.018
      );
    case "meadow":
    default:
      return (
        MEADOW_CELL_HEIGHT +
        Math.sin(x * 1.9 + z * 1.1 + phase) * 0.018 +
        Math.sin(x * 0.8 - z * 2.1 + phase * 1.7) * 0.012
      );
  }
}

interface TerrainHeightAccumulators {
  weightSum: number;
  landWeightSum: number;
  hillWeight: number;
  hillHeightSum: number;
  waterWeight: number;
  waterHeightSum: number;
  landNonHillWeight: number;
  landNonHillHeightSum: number;
  shoreWeightTotal: number;
  shoreWaterWeight: number;
}

interface TerrainVertexHeightSample {
  height: number;
  hillFraction: number;
  cliffCurve: number;
  waterMask: number;
  waterCoverage: number;
}

function emptyTerrainHeightAccumulators(): TerrainHeightAccumulators {
  return {
    weightSum: 0,
    landWeightSum: 0,
    hillWeight: 0,
    hillHeightSum: 0,
    waterWeight: 0,
    waterHeightSum: 0,
    landNonHillWeight: 0,
    landNonHillHeightSum: 0,
    shoreWeightTotal: 0,
    shoreWaterWeight: 0,
  };
}

/**
 * Shared heightfield evaluator used by both the rendered terrain mesh vertices
 * and `sampleTerrainHeight`, so everything that sits on the ground samples the
 * exact same hill curve, cliff-crag facets, and carved brook bed.
 */
function evaluateTerrainVertexHeight(
  accum: TerrainHeightAccumulators,
  vx: number,
  vz: number,
  phase: number
): TerrainVertexHeightSample {
  if (accum.weightSum <= 0) {
    return {
      height: MEADOW_CELL_HEIGHT,
      hillFraction: 0,
      cliffCurve: 0,
      waterMask: 0,
      waterCoverage: 0,
    };
  }

  // Remap the hill-to-lowland transition through an S-curve so hilltops
  // become broad, walkable plateaus and their flanks steepen into cliffs.
  const hillFraction =
    accum.landWeightSum > 1e-6 ? accum.hillWeight / accum.landWeightSum : 0;
  const cliffCurve = THREE.MathUtils.smoothstep(hillFraction, 0.26, 0.74);
  const hillAvg =
    accum.hillWeight > 1e-6
      ? accum.hillHeightSum / accum.hillWeight
      : HILL_CELL_HEIGHT;
  const nonHillAvg =
    accum.landNonHillWeight > 1e-6
      ? accum.landNonHillHeightSum / accum.landNonHillWeight
      : hillAvg;
  let landHeight = THREE.MathUtils.lerp(nonHillAvg, hillAvg, cliffCurve);

  // Deterministic rock-crag facets only along the steep cliff faces.
  const sideFactor = Math.sin(Math.PI * cliffCurve);
  if (sideFactor > 0.001) {
    const crag =
      Math.sin(vx * 6.7 + vz * 5.3 + phase * 1.9) * 0.55 +
      Math.sin(vx * 12.9 - vz * 9.7 + phase * 2.7) * 0.3 +
      Math.sin((vx + vz) * 19.1 + phase * 0.7) * 0.15;
    const facet = Math.abs(Math.sin(vx * 9.3 - vz * 8.1 + phase * 1.3));
    landHeight += sideFactor * (crag * 0.06 + (facet - 0.5) * 0.025);
  }

  const waterCoverage =
    accum.shoreWeightTotal > 0
      ? accum.shoreWaterWeight / accum.shoreWeightTotal
      : 0;
  const waterMask = THREE.MathUtils.smoothstep(
    waterCoverage,
    SHORE_WATER_MASK_MIN,
    SHORE_WATER_MASK_MAX
  );
  const waterBed =
    accum.waterWeight > 1e-6
      ? accum.waterHeightSum / accum.waterWeight
      : WATER_CELL_HEIGHT;
  // Carve the crisp sunken brook bed while keeping land banks smooth.
  const height = THREE.MathUtils.lerp(landHeight, waterBed, waterMask);
  return { height, hillFraction, cliffCurve, waterMask, waterCoverage };
}

/** Exact rendered-mesh height of a vertex at grid coordinates `(gx, gz)`. */
export function sampleTerrainMeshVertexHeight(
  state: VillageWorldState,
  gx: number,
  gz: number
): number {
  const size = state.size;
  const phase = terrainPhase(state.seed);
  const [sgx, sgz] = warpHorizontal(gx, gz, phase);
  const minX = Math.max(0, Math.floor(sgx - TERRAIN_SAMPLE_RADIUS));
  const maxX = Math.min(size - 1, Math.ceil(sgx + TERRAIN_SAMPLE_RADIUS));
  const minZ = Math.max(0, Math.floor(sgz - TERRAIN_SAMPLE_RADIUS));
  const maxZ = Math.min(size - 1, Math.ceil(sgz + TERRAIN_SAMPLE_RADIUS));
  const sigmaDenom = 2 * TERRAIN_SAMPLE_SIGMA * TERRAIN_SAMPLE_SIGMA;
  const shoreSigmaDenom = 2 * SHORE_SAMPLE_SIGMA * SHORE_SAMPLE_SIGMA;
  const accum = emptyTerrainHeightAccumulators();

  for (let z = minZ; z <= maxZ; z += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const cell = state.terrain[z]?.[x];
      if (!cell) continue;
      const dx = x - sgx;
      const dz = z - sgz;
      const distSq = dx * dx + dz * dz;
      if (distSq > TERRAIN_SAMPLE_RADIUS * TERRAIN_SAMPLE_RADIUS) continue;
      const weight = Math.exp(-distSq / sigmaDenom);
      const cellHeight = terrainCellHeight(cell.kind, x, z, phase);
      accum.weightSum += weight;
      if (cell.kind === "hill") {
        accum.hillWeight += weight;
        accum.hillHeightSum += weight * cellHeight;
        accum.landWeightSum += weight;
      } else if (cell.kind === "water") {
        accum.waterWeight += weight;
        accum.waterHeightSum += weight * cellHeight;
      } else {
        accum.landWeightSum += weight;
        accum.landNonHillWeight += weight;
        accum.landNonHillHeightSum += weight * cellHeight;
      }
      if (distSq <= SHORE_SAMPLE_RADIUS_SQ) {
        const shoreWeight = Math.exp(-distSq / shoreSigmaDenom);
        accum.shoreWeightTotal += shoreWeight;
        if (cell.kind === "water") accum.shoreWaterWeight += shoreWeight;
      }
    }
  }

  const offset = ((size - 1) * TILE_SIZE) / 2;
  const vx = gx * TILE_SIZE - offset * TILE_SIZE;
  const vz = gz * TILE_SIZE - offset * TILE_SIZE;
  return evaluateTerrainVertexHeight(accum, vx, vz, phase).height;
}

/**
 * Continuous sculpted terrain height at grid coordinates `(gx, gz)`. The
 * rendered terrain mesh is a PlaneGeometry triangulated on a regular
 * `TERRAIN_MESH_SEGMENTS_PER_TILE` lattice, so we sample the exact same linear
 * triangles (barycentric interpolation of the shared vertex heights). Critters
 * and footprints therefore sit flush on the visible surface, including hill
 * slopes, cliff crags, and banks.
 */
export function sampleTerrainHeight(
  state: VillageWorldState,
  gx: number,
  gz: number
): number {
  const size = state.size;
  const phase = terrainPhase(state.seed);
  const subdivisions = TERRAIN_MESH_SEGMENTS_PER_TILE;
  const maxIndex = size * subdivisions;
  const u = THREE.MathUtils.clamp((gx + 0.5) * subdivisions, 0, maxIndex);
  const v = THREE.MathUtils.clamp((gz + 0.5) * subdivisions, 0, maxIndex);
  const ix = Math.min(Math.floor(u), maxIndex - 1);
  const iz = Math.min(Math.floor(v), maxIndex - 1);
  const tx = u - ix;
  const tz = v - iz;
  const g0x = ix / subdivisions - 0.5;
  const g1x = (ix + 1) / subdivisions - 0.5;
  const g0z = iz / subdivisions - 0.5;
  const g1z = (iz + 1) / subdivisions - 0.5;

  // Match Three.js PlaneGeometry's two triangles per quad: (a, b, d) for the
  // lower-left half (tx + tz <= 1) and (b, c, d) for the upper-right half.
  const hA = sampleTerrainMeshVertexHeight(state, g0x, g0z);
  const hB = sampleTerrainMeshVertexHeight(state, g0x, g1z);
  const hD = sampleTerrainMeshVertexHeight(state, g1x, g0z);
  if (tx + tz <= 1) {
    return hA + (hD - hA) * tx + (hB - hA) * tz;
  }
  const hC = sampleTerrainMeshVertexHeight(state, g1x, g1z);
  return hC * (tx + tz - 1) + hB * (1 - tx) + hD * (1 - tz);
}

/** Where structures / trees sit on the sculpted surface (bridges at water level). */
function structureHeightAt(
  state: VillageWorldState,
  x: number,
  z: number
): number {
  const cell = state.terrain[z]?.[x];
  if (!cell) return 0;
  if (cell.kind === "water") return 0;
  return sampleTerrainHeight(state, x, z);
}

function terrainSignature(state: VillageWorldState): string {
  const size = state.size;
  let signature = `${state.seed}:${size}:`;
  for (let z = 0; z < size; z += 1) {
    const row = state.terrain[z];
    for (let x = 0; x < size; x += 1) {
      const cell = row?.[x];
      signature += cell ? `${cell.kind[0]}${cell.elevation}` : "-";
    }
  }
  const trees = (state as VillageWorldStateWithTrees).trees;
  if (trees && trees.size > 0) {
    signature += `|t:${[...trees].sort().join(";")}`;
  }
  return signature;
}

interface GridWorldPoint {
  x: number;
  y: number;
  z: number;
}

/** Convert grid coordinates to centered world coordinates. */
export function gridToWorld(
  x: number,
  z: number,
  size: number,
  elevation = 0
): [number, number, number] {
  const offset = ((size - 1) * TILE_SIZE) / 2;
  return [
    x * TILE_SIZE - offset,
    elevation * ELEVATION_STEP,
    z * TILE_SIZE - offset,
  ];
}

function gridPoint(
  x: number,
  z: number,
  size: number,
  elevation = 0
): GridWorldPoint {
  const [wx, wy, wz] = gridToWorld(x, z, size, elevation);
  return { x: wx, y: wy, z: wz };
}

export interface VillageMeshLayer {
  group: THREE.Group;
  sync(world: VillageWorldState, plan: VillagePlan): void;
  update(dt: number, elapsed: number, dusk: boolean): void;
  dispose(): void;
}

const POP_DURATION = 0.3;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic 32-bit spatial hash for a grid cell + world seed + salt.
 * Uses a Murmur3-style finalizer so nearby cells/seeds decorrelate cleanly.
 */
function hashCellInt(x: number, z: number, seed: number, salt = 0): number {
  let h =
    Math.imul((x | 0) + 0x9e3779b9, 0x85ebca6b) ^
    Math.imul((z | 0) + 0x7f4a7c15, 0xc2b2ae35) ^
    Math.imul((seed | 0) + 0x165667b1, 0x27d4eb2f) ^
    Math.imul((salt | 0) + 0x3c6ef372, 0x9e3779b1);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Uniform deterministic pseudo-random value in [0, 1) for one cell. */
function hashCell(x: number, z: number, seed: number, salt = 0): number {
  return hashCellInt(x, z, seed, salt) / 4294967296;
}

/** Smooth value-noise sample in [0, 1] for organic watercolor ground washes. */
function terrainWashNoise(
  x: number,
  z: number,
  seed: number,
  salt: number
): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hashCell(ix, iz, seed, salt);
  const b = hashCell(ix + 1, iz, seed, salt);
  const c = hashCell(ix, iz + 1, seed, salt);
  const d = hashCell(ix + 1, iz + 1, seed, salt);
  return (a * (1 - ux) + b * ux) * (1 - uz) + (c * (1 - ux) + d * ux) * uz;
}

/** Multi-octave organic fbm used for meadow clearings, hollows and hill washes. */
function terrainWashFbm(
  x: number,
  z: number,
  seed: number,
  salt: number
): number {
  const coarse = terrainWashNoise(x, z, seed, salt);
  const mid = terrainWashNoise(x * 2.07 + 13.7, z * 2.07 - 8.3, seed, salt + 17);
  const fine = terrainWashNoise(x * 4.11 - 5.9, z * 4.11 + 21.4, seed, salt + 31);
  return coarse * 0.55 + mid * 0.3 + fine * 0.15;
}

/**
 * Independent per-cell RNG stream. Each cell gets its own seeded generator,
 * so edits to any other cell never shift this cell's sequence of rolls.
 */
function cellRand(x: number, z: number, seed: number, salt = 0): () => number {
  return mulberry32(hashCellInt(x, z, seed, salt));
}

function stringHash(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const clamped = Math.min(Math.max(t, 0), 1);
  return 1 + c3 * Math.pow(clamped - 1, 3) + c1 * Math.pow(clamped - 1, 2);
}

interface MeshOptions {
  position?: readonly [number, number, number];
  rotation?: readonly [number, number, number];
  scale?: readonly [number, number, number] | number;
  outline?: boolean;
  edgeThreshold?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

interface SmokePuff {
  mesh: THREE.Mesh;
  phase: number;
}

interface BuiltBuilding {
  group: THREE.Group;
  spin: THREE.Object3D | null;
  spinSpeed: number;
  smoke?: SmokePuff[];
  smokeOrigin?: readonly [number, number, number];
  beam?: THREE.Object3D;
  heroCottage?: HeroCottageInstance;
}

interface BuildingEntry {
  group: THREE.Group;
  age: number;
  spin: THREE.Object3D | null;
  spinSpeed: number;
  smoke?: SmokePuff[];
  smokeOrigin?: readonly [number, number, number];
  beam?: THREE.Object3D;
  heroCottage?: HeroCottageInstance;
}

interface PopEntry {
  group: THREE.Group;
  age: number;
}

interface SwayEntry {
  object: THREE.Object3D;
  phase: number;
  speed: number;
  amount: number;
  baseX: number;
  baseZ: number;
}

interface BrookCurrentEntry {
  object: THREE.Object3D;
  originX: number;
  originZ: number;
  flowX: number;
  flowZ: number;
  phase: number;
  speed: number;
  span: number;
  baseScaleX: number;
  baseScaleZ: number;
}

interface TerrainBuild {
  group: THREE.Group;
  waterMesh: THREE.Mesh | null;
  swayers: SwayEntry[];
  currents: BrookCurrentEntry[];
}

export function createVillageMeshLayer(): VillageMeshLayer {
  const group = new THREE.Group();
  group.name = "village-mesh-layer";

  // Hand-painted watercolor surface pigments (created once, disposed with the layer).
  const textures = createVillageTextures();
  // Shared material kit for the hero cottage inn (disposed with the layer).
  const heroKit = createVillageMaterialKit();

  const terrainRoot = new THREE.Group();
  terrainRoot.name = "village-terrain-root";
  const pathsRoot = new THREE.Group();
  pathsRoot.name = "village-paths";
  const gardensRoot = new THREE.Group();
  gardensRoot.name = "village-gardens";
  const buildingsRoot = new THREE.Group();
  buildingsRoot.name = "village-buildings";
  group.add(terrainRoot, pathsRoot, gardensRoot, buildingsRoot);

  // --- Shared materials ----------------------------------------------------
  const materialCache = new Map<string, THREE.MeshStandardMaterial>();
  const makeMaterial = (
    key: string,
    color: THREE.ColorRepresentation,
    options: WashMaterialOptions = {}
  ): THREE.MeshStandardMaterial => {
    const existing = materialCache.get(key);
    if (existing) return existing;
    const created = createWashMaterial(color, washUniforms, {
      roughness: 0.92,
      metalness: 0.02,
      ...options,
    });
    materialCache.set(key, created);
    return created;
  };

  const mats = {
    cream: makeMaterial("cream", "#fff9ee", {
      map: textures.plaster,
      surfaceStyle: "plaster",
      hatchStrength: 0.28,
    }),
    warmStone: makeMaterial("warmStone", "#fbf4e8", {
      map: textures.stone,
      surfaceStyle: "stone",
      hatchStrength: 0.35,
    }),
    thatch: makeMaterial("thatch", "#ffefc8", {
      map: textures.thatch,
      surfaceStyle: "thatch",
      hatchStrength: 0.32,
    }),
    terracotta: makeMaterial("terracotta", "#fff1e4", {
      map: textures.shingle,
      surfaceStyle: "stone",
      hatchStrength: 0.35,
    }),
    roofTerracotta: makeMaterial("roofTerracotta", "#fff1e4", {
      map: textures.shingle,
      surfaceStyle: "thatch",
      hatchStrength: 0.32,
    }),
    roofOchre: makeMaterial("roofOchre", "#fff3cf", {
      map: textures.thatch,
      surfaceStyle: "thatch",
      hatchStrength: 0.32,
    }),
    sage: makeMaterial("sage", "#f2f8ea", {
      map: textures.shingle,
      surfaceStyle: "thatch",
      hatchStrength: 0.32,
    }),
    slate: makeMaterial("slate", "#eef4fa", {
      map: textures.shingle,
      surfaceStyle: "thatch",
      hatchStrength: 0.32,
    }),
    ochre: makeMaterial("ochre", "#d2a65f"),
    rose: makeMaterial("rose", "#fff0eb", {
      map: textures.shingle,
      surfaceStyle: "thatch",
      hatchStrength: 0.32,
    }),
    wood: makeMaterial("wood", "#f3e3d0", {
      map: textures.timber,
      surfaceStyle: "timber",
      hatchStrength: 0.30,
    }),
    woodLight: makeMaterial("woodLight", "#fff5e8", {
      map: textures.timber,
      surfaceStyle: "timber",
      hatchStrength: 0.30,
    }),
    woodDark: makeMaterial("woodDark", "#d9bfa5", {
      map: textures.timber,
      surfaceStyle: "timber",
      hatchStrength: 0.30,
    }),
    stone: makeMaterial("stone", "#f2eadc", {
      map: textures.stone,
      surfaceStyle: "stone",
      hatchStrength: 0.35,
    }),
    stoneDark: makeMaterial("stoneDark", "#d9cbb4", {
      map: textures.stone,
      surfaceStyle: "stone",
      hatchStrength: 0.35,
    }),
    window: makeMaterial("window", "#e9d7b4", {
      emissive: "#ffd479",
      emissiveIntensity: 0.05,
    }),
    terrain: makeMaterial("terrain", "#ffffff", {
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
      flatShading: false,
      surfaceStyle: "cliff",
      hatchStrength: 0.26,
    }),
    soil: makeMaterial("soil", "#6b523c", { roughness: 0.98 }),
    cabbage: makeMaterial("cabbage", "#9db67b", { roughness: 0.94 }),
    carrot: makeMaterial("carrot", "#d47d4e", { roughness: 0.94 }),
    trunk: makeMaterial("trunk", "#e2ccb4", {
      map: textures.timber,
      surfaceStyle: "timber",
      hatchStrength: 0.30,
    }),
    leafA: makeMaterial("leafA", "#eef4e0", {
      map: textures.foliage,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      transparent: false,
    }),
    leafB: makeMaterial("leafB", "#dfeccb", {
      map: textures.foliage,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      transparent: false,
    }),
    leafC: makeMaterial("leafC", "#d3e2bc", {
      map: textures.foliage,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      transparent: false,
    }),
    // Plain painterly green for garden tufts & cabbages (no leaf cutout).
    brushGreen: makeMaterial("brushGreen", "#8aa873", { roughness: 0.94 }),
    // Warm deep sage/olive inner canopy mass beneath the leaf-cluster cards.
    canopyCore: makeMaterial("canopyCore", "#6f8456", { roughness: 0.94 }),
    stem: makeMaterial("stem", "#6f8b5b"),
    flowerPink: makeMaterial("flowerPink", "#e8a5a0"),
    flowerButter: makeMaterial("flowerButter", "#f0d27a"),
    flowerLilac: makeMaterial("flowerLilac", "#b7a2cc"),
    flowerCream: makeMaterial("flowerCream", "#f7f2e6"),
    cobbleA: makeMaterial("cobbleA", "#d9c6a3"),
    cobbleB: makeMaterial("cobbleB", "#cbb691"),
    cobbleC: makeMaterial("cobbleC", "#e3d3b4"),
    bread: makeMaterial("bread", "#d9a45b"),
    fruitRed: makeMaterial("fruitRed", "#c56b5a"),
    fruitGreen: makeMaterial("fruitGreen", "#8fae73"),
    mossRock: makeMaterial("mossRock", "#8b9a7d"),
    cattail: makeMaterial("cattail", "#6d4c39"),
    pine: makeMaterial("pine", "#c6d9c2", {
      map: textures.foliage,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      transparent: false,
    }),
    willow: makeMaterial("willow", "#c8ddb8", {
      map: textures.foliage,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      transparent: false,
    }),
    foam: makeMaterial("foam", "#fbf6e9", {
      transparent: true,
      opacity: 0.56,
      roughness: 0.92,
      emissive: "#fff6dd",
      emissiveIntensity: 0.1,
      depthWrite: false,
    }),
    current: makeMaterial("current", "#f2faf7", {
      transparent: true,
      opacity: 0.16,
      roughness: 0.96,
      emissive: "#eef8f5",
      emissiveIntensity: 0.04,
      depthWrite: false,
    }),
    smoke: makeMaterial("smoke", "#f4efe6", {
      transparent: true,
      opacity: 0.42,
      roughness: 1,
      metalness: 0,
      depthWrite: false,
    }),
    lanternGlass: makeMaterial("lanternGlass", "#d3e4e4", {
      transparent: true,
      opacity: 0.5,
      roughness: 0.22,
      metalness: 0.04,
      emissive: "#ffd479",
      emissiveIntensity: 0.12,
      depthWrite: false,
    }),
    beam: makeMaterial("beam", "#ffe2a0", {
      transparent: true,
      opacity: 0.04,
      roughness: 1,
      metalness: 0,
      emissive: "#ffd27a",
      emissiveIntensity: 0.7,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  };

  const waterPlaneMaterial = createWashMaterial(
    "#6aa2b5",
    washUniforms,
    {
      transparent: true,
      opacity: WATER_PLANE_OPACITY,
      roughness: 0.35,
      metalness: 0.0,
      emissive: "#6aa2b5",
      emissiveIntensity: 0.08,
      hatchStrength: 0,
      surfaceStyle: "water",
    }
  );
  waterPlaneMaterial.roughness = 0.35;
  materialCache.set("waterPlane", waterPlaneMaterial);

  const roofMaterials = [
    mats.thatch,
    mats.roofTerracotta,
    mats.sage,
    mats.slate,
    mats.roofOchre,
    mats.rose,
  ];

  const inkLineMat = new THREE.LineBasicMaterial({
    color: SEPIA_INK_COLOR,
    transparent: true,
    opacity: 0.82,
  });

  // --- Shared geometries (disposed once with the layer) --------------------
  const sharedGeos = new Set<THREE.BufferGeometry>();
  const share = <T extends THREE.BufferGeometry>(geometry: T): T => {
    sharedGeos.add(geometry);
    return geometry;
  };

  const unitSphere = share(new THREE.SphereGeometry(1, 10, 8));
  const bushSphere = share(new THREE.SphereGeometry(1, 8, 6));
  const trunkGeo = share(
    createSketchCylinder(0.045, 0.085, 0.48, 7, 4, {
      amplitude: 0.022,
      frequency: 3.4,
      seed: 4103,
      lockBottom: true,
    }),
  );
  const unitCone = share(
    wobbleGeometry(new THREE.ConeGeometry(1, 1, 8, 3), {
      amplitude: 0.11,
      frequency: 2.6,
      seed: 4119,
    }),
  );
  const stemGeo = share(new THREE.CylinderGeometry(0.012, 0.018, 0.16, 4));
  const flowerGeo = share(new THREE.SphereGeometry(0.05, 6, 5));
  const cobbleGeo = share(new THREE.SphereGeometry(0.5, 7, 4));
  const rockGeo = share(new THREE.SphereGeometry(1, 7, 5));
  const reedGeo = share(new THREE.CylinderGeometry(0.01, 0.014, 1, 4));
  const cattailGeo = share(new THREE.CylinderGeometry(0.018, 0.018, 0.09, 5));
  const carrotGeo = share(new THREE.ConeGeometry(0.018, 0.075, 6));
  const carrotTopGeo = share(new THREE.ConeGeometry(0.022, 0.085, 5));
  // Hand-wobbled icosahedron lobes for organic tree canopies, shrubs and
  // plump cabbage heads instead of smooth spheres / cones.
  const canopyGeos = [
    share(
      wobbleGeometry(new THREE.IcosahedronGeometry(1, 2), {
        amplitude: 0.16,
        frequency: 2.2,
        seed: 31,
      })
    ),
    share(
      wobbleGeometry(new THREE.IcosahedronGeometry(1, 2), {
        amplitude: 0.19,
        frequency: 2.6,
        seed: 47,
      })
    ),
    share(
      wobbleGeometry(new THREE.IcosahedronGeometry(1, 2), {
        amplitude: 0.14,
        frequency: 3.1,
        seed: 83,
      })
    ),
  ];
  // Gently cupped 3x3 leaf-cluster card for painterly alpha-cutout canopies.
  const foliageCardGeo = share(
    (() => {
      const geometry = new THREE.PlaneGeometry(1, 1, 3, 3);
      const position = geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < position.count; i += 1) {
        const x = position.getX(i);
        const y = position.getY(i);
        const r2 = x * x + y * y;
        position.setZ(i, 0.06 * (0.25 - r2));
      }
      position.needsUpdate = true;
      geometry.computeVertexNormals();
      return geometry;
    })()
  );
  const cabbageGeo = share(
    wobbleGeometry(new THREE.IcosahedronGeometry(1, 1), {
      amplitude: 0.2,
      frequency: 3.4,
      seed: 113,
    })
  );
  // Slim tapered watercolor lens for brook current streaks and soft foam.
  const foamStreakShape = new THREE.Shape();
  foamStreakShape.moveTo(-1, 0);
  foamStreakShape.quadraticCurveTo(0, 2, 1, 0);
  foamStreakShape.quadraticCurveTo(0, -2, -1, 0);
  const foamStreakGeo = share(new THREE.ShapeGeometry(foamStreakShape, 8));
  foamStreakGeo.rotateX(-Math.PI / 2);

  const geometryOwner = new WeakMap<
    THREE.BufferGeometry,
    "shared" | "owned"
  >();
  for (const geometry of sharedGeos) geometryOwner.set(geometry, "shared");

  const disposeOwnedGeometries = (root: THREE.Object3D): void => {
    root.traverse((obj) => {
      const holder = obj as THREE.Mesh;
      const geometry = (holder as { geometry?: THREE.BufferGeometry })
        .geometry;
      if (!geometry) return;
      if (geometryOwner.get(geometry) === "shared") return;
      if (sharedGeos.has(geometry)) return;
      geometry.dispose();
    });
  };

  // --- Mesh helpers --------------------------------------------------------
  let sketchSeedCursor = 1;
  const nextSketchSeed = (): number => {
    sketchSeedCursor =
      (Math.imul(sketchSeedCursor, 1103515245) + 12345) & 0x7fffffff;
    return sketchSeedCursor || 1;
  };

  const attachInk = (
    mesh: THREE.Mesh,
    geometry: THREE.BufferGeometry,
    edgeThreshold = 28,
    wobble = 0.01,
    seed = nextSketchSeed()
  ): void => {
    const ink = createInkEdges(geometry, {
      thresholdAngle: edgeThreshold,
      wobble,
      seed,
      color: SEPIA_INK_COLOR,
      opacity: 0.82,
    });
    const temporaryMaterial = ink.material as THREE.Material;
    temporaryMaterial.dispose();
    ink.material = inkLineMat;
    geometryOwner.set(ink.geometry, "owned");
    ink.castShadow = false;
    ink.receiveShadow = false;
    mesh.add(ink);
  };

  const addMesh = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    options: MeshOptions = {}
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    if (options.position) {
      mesh.position.set(
        options.position[0],
        options.position[1],
        options.position[2]
      );
    }
    if (options.rotation) {
      mesh.rotation.set(
        options.rotation[0],
        options.rotation[1],
        options.rotation[2]
      );
    }
    if (options.scale !== undefined) {
      if (typeof options.scale === "number") {
        mesh.scale.setScalar(options.scale);
      } else {
        mesh.scale.set(
          options.scale[0],
          options.scale[1],
          options.scale[2]
        );
      }
    }
    mesh.castShadow = options.castShadow ?? true;
    mesh.receiveShadow = options.receiveShadow ?? true;
    parent.add(mesh);
    if (options.outline) {
      attachInk(mesh, geometry, options.edgeThreshold ?? 28, 0.009);
    }
    return mesh;
  };

  interface SketchMeshOptions extends Omit<MeshOptions, "position"> {
    seed?: number;
    batter?: number;
    belly?: number;
    amplitude?: number;
    frequency?: number;
    lockBottom?: boolean;
    yWeight?: number;
    heightSegments?: number;
  }

  const makeBox = (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options: SketchMeshOptions = {}
  ): THREE.Mesh => {
    const {
      seed: requestedSeed,
      batter,
      belly,
      amplitude,
      frequency,
      lockBottom,
      yWeight,
      heightSegments: _heightSegments,
      ...meshOptions
    } = options;
    const seed = requestedSeed ?? nextSketchSeed();
    const minDim = Math.min(
      Math.abs(width),
      Math.abs(height),
      Math.abs(depth)
    );
    const geometry = createSketchBox(width, height, depth, {
      batter: batter ?? 0.06,
      belly: belly ?? 0.025,
      amplitude:
        amplitude ?? Math.min(0.02, Math.max(0.002, minDim * 0.09)),
      frequency,
      seed,
      lockBottom: lockBottom ?? true,
      yWeight,
    });
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, material, {
      ...meshOptions,
      position: [x, y, z],
    });
  };

  const makeCylinder = (
    parent: THREE.Object3D,
    radiusTop: number,
    radiusBottom: number,
    height: number,
    radialSegments: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options: SketchMeshOptions = {}
  ): THREE.Mesh => {
    const {
      seed: requestedSeed,
      amplitude,
      frequency,
      lockBottom,
      yWeight,
      heightSegments,
      ...meshOptions
    } = options;
    const seed = requestedSeed ?? nextSketchSeed();
    const minDim = Math.max(
      0.001,
      Math.min(Math.abs(radiusTop), Math.abs(radiusBottom), Math.abs(height))
    );
    const geometry = createSketchCylinder(
      radiusTop,
      radiusBottom,
      height,
      radialSegments,
      heightSegments ??
        Math.max(2, Math.min(5, Math.round(Math.abs(height) / 0.18) + 2)),
      {
        amplitude: amplitude ?? Math.min(0.018, Math.max(0.002, minDim * 0.12)),
        frequency,
        seed,
        lockBottom,
        yWeight,
      }
    );
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, material, {
      ...meshOptions,
      position: [x, y, z],
    });
  };

  const makeCone = (
    parent: THREE.Object3D,
    radius: number,
    height: number,
    radialSegments: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options: SketchMeshOptions = {}
  ): THREE.Mesh => {
    const {
      seed: requestedSeed,
      amplitude,
      frequency,
      lockBottom,
      yWeight,
      heightSegments,
      ...meshOptions
    } = options;
    const seed = requestedSeed ?? nextSketchSeed();
    const geometry = createSketchCylinder(
      Math.max(0.001, radius * 0.03),
      radius,
      height,
      radialSegments,
      heightSegments ?? 4,
      {
        amplitude:
          amplitude ??
          Math.min(0.018, Math.max(0.003, Math.min(radius, height) * 0.08)),
        frequency,
        seed,
        lockBottom,
        yWeight,
      }
    );
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, material, {
      ...meshOptions,
      position: [x, y, z],
    });
  };

  const makePlank = (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options: Omit<MeshOptions, "position"> & { seed?: number } = {}
  ): THREE.Mesh => {
    const { seed: requestedSeed, ...meshOptions } = options;
    const geometry = createSketchPlank(
      width,
      height,
      depth,
      requestedSeed ?? nextSketchSeed()
    );
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, material, {
      ...meshOptions,
      position: [x, y, z],
    });
  };

  const makeGableRoof = (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number
  ): THREE.Mesh => {
    // createSketchRoof runs its ridge along X; rotate so the gable ends face
    // ±Z to match the village's front-facing cottages and chapels.
    const geometry = createSketchRoof(depth, height, width, {
      sag: 0.045,
      eavesFlare: 0.045,
      amplitude: 0.018,
      frequency: 4,
      seed: nextSketchSeed(),
    });
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, material, {
      position: [x, y + height / 2, z],
      rotation: [0, Math.PI / 2, 0],
      outline: true,
      edgeThreshold: 24,
    });
  };

  const makeArchPanel = (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    rotationY = 0
  ): THREE.Mesh => {
    const radius = width / 2;
    const shape = new THREE.Shape();
    shape.moveTo(-radius, 0);
    shape.lineTo(radius, 0);
    shape.lineTo(radius, Math.max(0, height - radius));
    shape.absarc(0, Math.max(0, height - radius), radius, 0, Math.PI, false);
    shape.lineTo(-radius, 0);
    shape.closePath();
    const geometry = wobbleGeometry(
      new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: false,
      }),
      {
        amplitude: 0.006,
        frequency: 5,
        seed: nextSketchSeed(),
        lockBottom: true,
      }
    );
    geometry.translate(0, 0, -depth / 2);
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, material, {
      position: [x, y, z],
      rotation: [0, rotationY, 0],
      outline: true,
    });
  };

  const addRopeRail = (
    parent: THREE.Object3D,
    x: number,
    endY: number,
    halfSpan: number,
    sagDrop: number,
    radius: number
  ): THREE.Mesh => {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(x, endY, -halfSpan),
      new THREE.Vector3(x, endY - 2 * sagDrop, 0),
      new THREE.Vector3(x, endY, halfSpan)
    );
    const geometry = wobbleGeometry(
      new THREE.TubeGeometry(curve, 10, radius, 5, false),
      {
        amplitude: 0.003,
        frequency: 7,
        seed: nextSketchSeed(),
      }
    );
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, mats.woodDark, {
      outline: false,
      castShadow: false,
    });
  };

  const addBarrel = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    scale = 1,
    seed = nextSketchSeed()
  ): THREE.Group => {
    const barrel = new THREE.Group();
    barrel.position.set(x, y, z);
    barrel.scale.setScalar(scale);
    barrel.rotation.y = (seed % 97) * 0.065;
    parent.add(barrel);
    makeCylinder(
      barrel,
      0.038,
      0.043,
      0.056,
      8,
      mats.wood,
      0,
      0.045,
      0,
      { outline: true, edgeThreshold: 42, seed: seed + 1 }
    );
    makeCylinder(
      barrel,
      0.035,
      0.038,
      0.04,
      8,
      mats.woodLight,
      0,
      0.093,
      0,
      { outline: true, edgeThreshold: 42, seed: seed + 2 }
    );
    for (const hoopY of [0.02, 0.055, 0.095]) {
      makeCylinder(
        barrel,
        0.044,
        0.044,
        0.011,
        8,
        mats.woodDark,
        0,
        hoopY,
        0,
        { outline: false, seed: seed + 3 }
      );
    }
    return barrel;
  };

  const addCrate = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    scale = 1,
    seed = nextSketchSeed()
  ): THREE.Group => {
    const crate = new THREE.Group();
    crate.position.set(x, y, z);
    crate.scale.setScalar(scale);
    crate.rotation.y = ((seed % 89) - 44) * 0.004;
    parent.add(crate);
    makeBox(crate, 0.12, 0.115, 0.115, mats.woodLight, 0, 0.058, 0, {
      outline: true,
      batter: 0.04,
      belly: 0.015,
      seed: seed + 1,
    });
    makePlank(crate, 0.14, 0.02, 0.025, mats.woodDark, 0, 0.108, 0.05, {
      outline: true,
      seed: seed + 2,
    });
    makePlank(crate, 0.02, 0.13, 0.026, mats.woodDark, 0.058, 0.058, 0.045, {
      outline: true,
      rotation: [0, 0, 0.52],
      seed: seed + 3,
    });
    return crate;
  };

  const roofFor = (paletteIndex: number): THREE.MeshStandardMaterial =>
    roofMaterials[
      ((paletteIndex % roofMaterials.length) + roofMaterials.length) %
        roofMaterials.length
    ]!;

  const addChimneyCrown = (
    parent: THREE.Object3D,
    y: number,
    size: number,
    crownMaterial: THREE.Material = mats.stoneDark,
    capMaterial: THREE.Material = mats.stone
  ): void => {
    // Flared corbelled crown that bells outward toward a broad hand-cut cap.
    makeBox(
      parent,
      0.13 * size,
      0.062 * size,
      0.13 * size,
      crownMaterial,
      0,
      y + 0.031 * size,
      0,
      {
        outline: true,
        batter: -0.55,
        belly: 0,
        amplitude: 0.008,
        seed: nextSketchSeed(),
      }
    );
    makeBox(
      parent,
      0.185 * size,
      0.03 * size,
      0.185 * size,
      capMaterial,
      0,
      y + 0.075 * size,
      0,
      {
        outline: true,
        batter: -0.16,
        belly: 0,
        amplitude: 0.008,
        seed: nextSketchSeed(),
      }
    );
    // Dark flue opening so the crown reads from above.
    makeBox(
      parent,
      0.062 * size,
      0.016 * size,
      0.062 * size,
      mats.woodDark,
      0,
      y + 0.094 * size,
      0,
      { outline: false, batter: 0, belly: 0, amplitude: 0.003 }
    );
  };

  type LeanToVariant = "shed" | "awning";

  const addSideLeanTo = (
    parent: THREE.Object3D,
    side: 1 | -1,
    variant: LeanToVariant,
    options: {
      attachX: number;
      roofY: number;
      roofMaterial: THREE.Material;
      seed: number;
    }
  ): void => {
    const { attachX, roofY, roofMaterial, seed } = options;
    const root = new THREE.Group();
    root.position.set(side * attachX, 0, variant === "shed" ? -0.02 : 0.03);
    parent.add(root);

    const width = variant === "shed" ? 0.24 : 0.2;
    const depth = variant === "shed" ? 0.32 : 0.27;
    const tilt = variant === "shed" ? 0.36 : 0.32;
    const roofWidth = width + 0.08;
    const roofCenterX = side * (width * 0.5 + 0.03);

    // Tiny slanted shingled roof leaning down away from the wall.
    makeBox(
      root,
      roofWidth,
      0.036,
      depth + 0.08,
      roofMaterial,
      roofCenterX,
      roofY,
      0,
      {
        outline: true,
        batter: -0.1,
        belly: 0.02,
        rotation: [0, 0, -side * tilt],
        seed: seed + 1,
      }
    );

    // Crooked timber posts propping the outer eave.
    const postX = side * width * 0.82;
    const offsetFromRoofCenter = Math.abs(postX - roofCenterX);
    const roofUndersideAtPost =
      roofY -
      Math.sin(tilt) * offsetFromRoofCenter -
      Math.cos(tilt) * 0.019;
    const postHeight = Math.max(0.14, roofUndersideAtPost + 0.01);
    for (const sz of [-1, 1]) {
      makeCylinder(
        root,
        0.017,
        0.024,
        postHeight,
        6,
        sz > 0 ? mats.wood : mats.woodLight,
        postX + side * sz * 0.006,
        postHeight * 0.5 - 0.005,
        sz * (depth * 0.5 - 0.028),
        {
          outline: true,
          edgeThreshold: 44,
          rotation: [sz * 0.045, 0, side * (0.05 + sz * 0.02)],
          seed: seed + 4 + sz * 9,
        }
      );
    }

    if (variant === "shed") {
      // Plank back wall + a little stack of cut firewood under the eave.
      makePlank(
        root,
        depth * 0.84,
        0.2,
        0.03,
        mats.woodLight,
        side * width * 0.84,
        0.115,
        0,
        {
          outline: true,
          rotation: [0, Math.PI / 2, side * 0.02],
          seed: seed + 21,
        }
      );
      const logRows = [0.048, 0.09];
      for (let row = 0; row < logRows.length; row += 1) {
        for (const sz of [-1, 1]) {
          makeCylinder(
            root,
            0.02,
            0.022,
            0.2,
            6,
            (row + (sz > 0 ? 1 : 0)) % 2 === 0 ? mats.wood : mats.woodLight,
            postX - side * 0.065,
            logRows[row] as number,
            sz * 0.085 + (row % 2 === 0 ? -0.012 : 0.012),
            {
              outline: true,
              edgeThreshold: 44,
              rotation: [
                (row - 0.5) * 0.04,
                0,
                Math.PI / 2 + sz * 0.03,
              ],
              seed: seed + 31 + row * 7 + (sz > 0 ? 3 : 0),
            }
          );
        }
      }
    } else {
      // Little porch deck + low crooked handrail beneath the awning.
      makePlank(
        root,
        width * 0.92,
        0.032,
        depth * 0.9,
        mats.woodLight,
        side * width * 0.46,
        0.03,
        0,
        { outline: true, seed: seed + 40 }
      );
      makePlank(
        root,
        depth * 0.8,
        0.028,
        0.03,
        mats.wood,
        postX,
        0.16,
        0,
        {
          outline: true,
          rotation: [0, Math.PI / 2, side * 0.03],
          seed: seed + 43,
        }
      );
    }
  };

  const addDormer = (
    parent: THREE.Object3D,
    side: 1 | -1,
    options: {
      eaveY: number;
      roofHeight: number;
      roofHalfWidth: number;
      z: number;
      roofMaterial: THREE.Material;
      seed: number;
    }
  ): void => {
    const { eaveY, roofHeight, roofHalfWidth, z, roofMaterial, seed } =
      options;
    const dormer = new THREE.Group();
    const slopeX = roofHalfWidth * 0.46;
    const slopeY = eaveY + roofHeight * (1 - slopeX / roofHalfWidth);
    dormer.position.set(side * slopeX, slopeY - 0.035, z);
    dormer.rotation.y = side * Math.PI * 0.5;
    parent.add(dormer);

    // Bowed plaster dormer body jutting out from the roof slope.
    makeBox(dormer, 0.15, 0.22, 0.16, mats.cream, 0, 0.04, 0.005, {
      outline: true,
      batter: 0.06,
      belly: 0.03,
      seed: seed + 1,
    });
    // Tiny gable roof crowning the dormer.
    makeGableRoof(dormer, 0.19, 0.075, 0.19, roofMaterial, 0, 0.145, 0.01);
    // Warm amber glass set into the front face.
    makeBox(dormer, 0.082, 0.092, 0.024, mats.window, 0, 0.088, 0.09, {
      outline: true,
      batter: 0.04,
      belly: 0.02,
      seed: seed + 2,
    });
    // Tiny timber shutters flanking the glass.
    for (const sx of [-1, 1]) {
      makeBox(
        dormer,
        0.036,
        0.098,
        0.02,
        mats.wood,
        sx * 0.058,
        0.088,
        0.088,
        {
          outline: true,
          batter: 0.04,
          belly: 0.02,
          rotation: [0, 0, sx * 0.03],
          seed: seed + 5 + sx * 3,
        }
      );
    }
    // Timber flowerbox + a couple of blossoms.
    makeBox(dormer, 0.16, 0.03, 0.05, mats.woodLight, 0, 0.032, 0.098, {
      outline: false,
      batter: 0.04,
      belly: 0.02,
      seed: seed + 9,
    });
    addMesh(dormer, flowerGeo, mats.flowerPink, {
      position: [-0.04, 0.062, 0.105],
      scale: 0.42,
      outline: false,
      castShadow: false,
    });
    addMesh(dormer, flowerGeo, mats.flowerButter, {
      position: [0.038, 0.06, 0.105],
      scale: 0.38,
      outline: false,
      castShadow: false,
    });
  };

  // --- Building builders ---------------------------------------------------
  const buildCottage = (building: ResolvedBuilding): BuiltBuilding => {
    const buildingGroup = new THREE.Group();
    const roof = roofFor(building.paletteIndex);
    const wall =
      building.paletteIndex % 4 === 3 ? mats.warmStone : mats.cream;

    // Battered stone plinth + bowed plaster body.
    makeBox(buildingGroup, 0.74, 0.12, 0.68, mats.stone, 0, 0.06, 0, {
      outline: true,
      batter: 0.08,
      belly: 0.025,
    });
    makeBox(buildingGroup, 0.66, 0.54, 0.6, wall, 0, 0.39, 0, {
      outline: true,
      batter: 0.055,
      belly: 0.025,
    });
    // Crooked timber corner posts + half-timber wall beams.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        makeBox(
          buildingGroup,
          0.055,
          0.54,
          0.055,
          mats.wood,
          sx * 0.31,
          0.39,
          sz * 0.275,
          {
            outline: true,
            batter: 0.05,
            belly: 0.025,
            rotation: [sz * 0.018, 0, sx * sz * 0.035],
          }
        );
      }
    }
    makePlank(
      buildingGroup,
      0.66,
      0.04,
      0.045,
      mats.wood,
      0,
      0.645,
      0.305,
      { outline: true, rotation: [0, 0, 0.024] }
    );
    makePlank(
      buildingGroup,
      0.66,
      0.04,
      0.045,
      mats.wood,
      0,
      0.642,
      -0.305,
      { outline: true, rotation: [0, 0, -0.02] }
    );
    makePlank(
      buildingGroup,
      0.62,
      0.04,
      0.045,
      mats.wood,
      0.33,
      0.642,
      0,
      { outline: true, rotation: [0, Math.PI / 2, -0.02] }
    );
    makePlank(
      buildingGroup,
      0.62,
      0.04,
      0.045,
      mats.wood,
      -0.33,
      0.644,
      0,
      { outline: true, rotation: [0, Math.PI / 2, 0.022] }
    );
    // Sagging thatch / tile gable roof + crooked chimney with mortar cap.
    makeGableRoof(buildingGroup, 0.84, 0.42, 0.74, roof, 0, 0.66, 0);
    const cottageChimney = new THREE.Group();
    cottageChimney.position.set(0.18, 0.76, -0.1);
    cottageChimney.rotation.set(-0.025, 0, 0.055);
    buildingGroup.add(cottageChimney);
    makeBox(
      cottageChimney,
      0.1,
      0.3,
      0.1,
      mats.stoneDark,
      0,
      0.15,
      0,
      { outline: true, batter: 0.07, belly: 0.03 }
    );
    addChimneyCrown(cottageChimney, 0.29, 0.95, mats.stoneDark, mats.stone);

    // Storybook asymmetry: a little side lean-to wood-shed or porch awning
    // plus a dormer window peeking out of the roof slope.
    const cottageDetailRand = mulberry32(
      (stringHash(building.id) ^ 0x51a7c0de) >>> 0
    );
    const cottageLeanToSide: 1 | -1 = cottageDetailRand() < 0.5 ? 1 : -1;
    const cottageLeanToVariant: LeanToVariant =
      cottageDetailRand() < 0.55 ? "shed" : "awning";
    const cottageDormerSide: 1 | -1 = cottageDetailRand() < 0.5 ? 1 : -1;
    addSideLeanTo(buildingGroup, cottageLeanToSide, cottageLeanToVariant, {
      attachX: 0.31,
      roofY: 0.45,
      roofMaterial:
        building.paletteIndex % 2 === 0 ? mats.slate : mats.roofTerracotta,
      seed: nextSketchSeed(),
    });
    addDormer(buildingGroup, cottageDormerSide, {
      eaveY: 0.66,
      roofHeight: 0.42,
      roofHalfWidth: 0.42,
      z: 0.13,
      roofMaterial: roof,
      seed: nextSketchSeed(),
    });

    // Front door (+Z) with knob.
    makeBox(buildingGroup, 0.15, 0.27, 0.035, mats.wood, 0, 0.255, 0.3, {
      outline: true,
    });
    addMesh(buildingGroup, unitSphere, mats.ochre, {
      position: [0.045, 0.25, 0.325],
      scale: 0.016,
      outline: false,
    });

    // Warm glowing windows on the front and sides.
    makeBox(buildingGroup, 0.14, 0.14, 0.03, mats.window, -0.2, 0.42, 0.295, {
      outline: true,
    });
    makeBox(buildingGroup, 0.14, 0.14, 0.03, mats.window, 0.2, 0.42, 0.295, {
      outline: true,
    });
    makeBox(buildingGroup, 0.03, 0.14, 0.14, mats.window, 0.335, 0.42, -0.02, {
      outline: true,
    });
    makeBox(buildingGroup, 0.03, 0.14, 0.14, mats.window, -0.335, 0.42, 0.04, {
      outline: true,
    });

    // Little flower boxes under the front windows.
    for (const sx of [-0.2, 0.2]) {
      makeBox(
        buildingGroup,
        0.16,
        0.045,
        0.055,
        mats.woodLight,
        sx,
        0.324,
        0.315,
        { outline: false }
      );
      addMesh(buildingGroup, flowerGeo, mats.flowerPink, {
        position: [sx - 0.04, 0.362, 0.325],
        scale: 0.55,
        outline: false,
        castShadow: false,
      });
      addMesh(buildingGroup, flowerGeo, mats.flowerButter, {
        position: [sx + 0.04, 0.362, 0.325],
        scale: 0.55,
        outline: false,
        castShadow: false,
      });
    }

    // A tiny barrel or crate waits by the doorstep.
    if ((building.paletteIndex + building.x + building.z) % 2 === 0) {
      addBarrel(buildingGroup, 0.27, 0.015, 0.385, 0.92);
    } else {
      addCrate(buildingGroup, 0.27, 0.015, 0.385, 0.9);
    }

    return { group: buildingGroup, spin: null, spinSpeed: 0 };
  };

  const buildTower = (building: ResolvedBuilding): BuiltBuilding => {
    const towerGroup = new THREE.Group();
    const roof = roofFor(building.paletteIndex);
    const wall =
      building.paletteIndex % 3 === 0 ? mats.warmStone : mats.cream;

    makeCylinder(towerGroup, 0.3, 0.33, 0.24, 10, mats.stone, 0, 0.12, 0, {
      outline: true,
      edgeThreshold: 40,
    });
    makeCylinder(towerGroup, 0.22, 0.26, 1.92, 10, wall, 0, 1.2, 0, {
      outline: true,
      edgeThreshold: 40,
    });
    makeCylinder(
      towerGroup,
      0.235,
      0.25,
      0.07,
      10,
      mats.wood,
      0,
      2.12,
      0,
      { outline: true, edgeThreshold: 40 }
    );
    // Stone parapet ring supporting the crowning crenellations.
    makeCylinder(towerGroup, 0.255, 0.265, 0.07, 10, mats.stone, 0, 2.165, 0, {
      outline: true,
      edgeThreshold: 40,
    });
    makeCone(towerGroup, 0.22, 0.42, 10, roof, 0, 2.37, 0, {
      outline: true,
      edgeThreshold: 40,
    });
    addMesh(towerGroup, unitSphere, mats.ochre, {
      position: [0, 2.6, 0],
      scale: 0.045,
      outline: false,
    });

    // Door + slit windows.
    makeBox(towerGroup, 0.14, 0.36, 0.05, mats.wood, 0, 0.42, 0.255, {
      outline: true,
    });
    makeBox(towerGroup, 0.09, 0.16, 0.04, mats.window, 0, 1.08, 0.226, {
      outline: true,
    });
    makeBox(towerGroup, 0.04, 0.16, 0.09, mats.window, 0.226, 0.86, 0, {
      outline: true,
    });
    makeBox(towerGroup, 0.04, 0.16, 0.09, mats.window, -0.226, 1.42, 0, {
      outline: true,
    });

    // Crenellated parapet around the top, hand-set in stone.
    const merlonCount = 8;
    for (let i = 0; i < merlonCount; i += 1) {
      const angle = (i / merlonCount) * Math.PI * 2;
      makeBox(
        towerGroup,
        0.075,
        0.115,
        0.058,
        i % 2 === 0 ? mats.stone : mats.warmStone,
        Math.cos(angle) * 0.262,
        2.26,
        Math.sin(angle) * 0.262,
        {
          outline: true,
          batter: 0.06,
          belly: 0.02,
          rotation: [0, Math.PI / 2 - angle, 0],
        }
      );
    }

    // Wooden scaffolding poles & planks leaning against the +X side.
    const scaffoldPoles: Array<readonly [number, number, number]> = [
      [0.335, 0.76, 0.13],
      [0.335, 0.76, -0.13],
      [0.285, 0.74, 0.25],
    ];
    scaffoldPoles.forEach(([x, y, z], index) => {
      makeCylinder(
        towerGroup,
        0.02,
        0.027,
        1.52,
        6,
        index === 2 ? mats.woodLight : mats.wood,
        x,
        y,
        z,
        {
          outline: true,
          edgeThreshold: 44,
          rotation: [z * 0.16, 0, 0.11 + index * 0.015],
          seed: 4100 + index * 17,
        }
      );
    });
    makePlank(
      towerGroup,
      0.42,
      0.028,
      0.075,
      mats.woodLight,
      0.355,
      0.58,
      0,
      { outline: true, rotation: [0, Math.PI / 2, 0.03] }
    );
    makePlank(
      towerGroup,
      0.42,
      0.028,
      0.075,
      mats.wood,
      0.305,
      1.12,
      0,
      { outline: true, rotation: [0, Math.PI / 2, -0.025] }
    );
    makePlank(
      towerGroup,
      0.34,
      0.026,
      0.06,
      mats.woodLight,
      0.275,
      1.44,
      0.02,
      { outline: true, rotation: [0, Math.PI / 2, 0.12] }
    );
    // A short ladder-ish diagonal brace against the tower wall.
    makePlank(
      towerGroup,
      1.0,
      0.024,
      0.05,
      mats.wood,
      0.31,
      0.84,
      -0.02,
      { outline: true, rotation: [0.58, Math.PI / 2, 0.05] }
    );

    // Small timber hoist crane perched at the top.
    const crane = new THREE.Group();
    crane.position.set(0.215, 1.92, 0.04);
    crane.rotation.z = 0.035;
    towerGroup.add(crane);
    makeBox(crane, 0.05, 0.4, 0.05, mats.woodDark, 0, 0.2, 0, {
      outline: true,
      batter: 0.05,
      belly: 0.025,
    });
    makePlank(crane, 0.5, 0.05, 0.055, mats.wood, 0.14, 0.355, 0, {
      outline: true,
      rotation: [0, 0, 0.025],
    });
    makePlank(crane, 0.34, 0.032, 0.036, mats.woodLight, 0.13, 0.25, 0, {
      outline: true,
      rotation: [0, 0, 0.54],
    });
    makeCylinder(
      crane,
      0.032,
      0.032,
      0.036,
      8,
      mats.woodDark,
      0.37,
      0.33,
      0,
      {
        outline: true,
        edgeThreshold: 42,
        rotation: [Math.PI / 2, 0, 0],
      }
    );
    makeCylinder(
      crane,
      0.005,
      0.006,
      0.29,
      5,
      mats.woodDark,
      0.385,
      0.155,
      0,
      { outline: false }
    );
    makeBox(crane, 0.085, 0.08, 0.08, mats.woodLight, 0.385, -0.005, 0, {
      outline: true,
      batter: 0.03,
      belly: 0.012,
    });

    // Stacked height tiers (3-4) stretch the tower shaft upward while the
    // pop-in animation scales the outer wrapper uniformly.
    const extraTiers = Math.max(0, Math.min(2, (building.height ?? 2) - 2));
    if (extraTiers > 0) {
      towerGroup.scale.y = 1 + extraTiers * 0.07;
    }
    const towerOuter = new THREE.Group();
    towerOuter.add(towerGroup);
    return { group: towerOuter, spin: null, spinSpeed: 0 };
  };

  const buildWindmill = (building: ResolvedBuilding): BuiltBuilding => {
    const millGroup = new THREE.Group();
    const roof =
      building.paletteIndex % 2 === 0 ? mats.slate : mats.roofTerracotta;
    const wall =
      building.paletteIndex % 4 === 1 ? mats.warmStone : mats.cream;

    makeCylinder(millGroup, 0.3, 0.34, 0.16, 10, mats.stone, 0, 0.08, 0, {
      outline: true,
      edgeThreshold: 40,
    });
    makeCylinder(millGroup, 0.145, 0.24, 1.52, 8, wall, 0, 0.92, 0, {
      outline: true,
      edgeThreshold: 40,
    });
    makeCone(millGroup, 0.215, 0.4, 8, roof, 0, 1.88, 0, {
      outline: true,
      edgeThreshold: 40,
    });
    // Weathered timber trim collars at the foot and eaves.
    makeCylinder(
      millGroup,
      0.255,
      0.26,
      0.045,
      10,
      mats.woodDark,
      0,
      0.18,
      0,
      { outline: true, edgeThreshold: 42 }
    );
    makeCylinder(
      millGroup,
      0.185,
      0.195,
      0.045,
      8,
      mats.woodDark,
      0,
      1.665,
      0,
      { outline: true, edgeThreshold: 42 }
    );
    makeBox(millGroup, 0.14, 0.36, 0.05, mats.wood, 0, 0.37, 0.232, {
      outline: true,
    });
    makeBox(millGroup, 0.09, 0.13, 0.04, mats.window, 0, 0.84, 0.196, {
      outline: true,
    });
    makeBox(millGroup, 0.08, 0.12, 0.04, mats.window, 0, 1.25, 0.17, {
      outline: true,
    });

    // Windmill hub + rotating sails.
    makeCylinder(millGroup, 0.055, 0.065, 0.1, 8, mats.woodDark, 0, 1.56, 0.203, {
      rotation: [Math.PI / 2, 0, 0],
      outline: true,
      edgeThreshold: 40,
    });
    const sails = new THREE.Group();
    sails.position.set(0, 1.56, 0.253);
    sails.name = "windmill-sails";
    millGroup.add(sails);
    for (let bladeIndex = 0; bladeIndex < 4; bladeIndex += 1) {
      const blade = new THREE.Group();
      blade.rotation.z = (bladeIndex * Math.PI) / 2;
      makePlank(blade, 0.42, 0.03, 0.035, mats.woodDark, 0, 0.21, 0, {
        outline: true,
        rotation: [0, 0, Math.PI / 2],
      });
      makeBox(blade, 0.14, 0.26, 0.02, mats.cream, 0.09, 0.28, 0.006, {
        outline: true,
        batter: 0.055,
        belly: 0.03,
      });
      makePlank(blade, 0.18, 0.026, 0.035, mats.wood, 0.075, 0.42, 0, {
        outline: true,
      });
      sails.add(blade);
    }

    return {
      group: millGroup,
      spin: sails,
      spinSpeed: 0.62 + (building.paletteIndex % 3) * 0.12,
    };
  };

  const buildMarket = (building: ResolvedBuilding): BuiltBuilding => {
    const marketGroup = new THREE.Group();
    const stripeA = roofFor(building.paletteIndex);
    const stripeB = mats.cream;

    makeBox(marketGroup, 0.82, 0.06, 0.74, mats.woodLight, 0, 0.03, 0, {
      outline: true,
    });

    // Four stall posts (front pair slightly shorter under the sloping awning).
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const postHeight = sz > 0 ? 0.97 : 1.035;
        makeBox(
          marketGroup,
          0.055,
          postHeight,
          0.055,
          mats.wood,
          sx * 0.31,
          0.06 + postHeight / 2,
          sz * 0.25,
          { outline: true }
        );
      }
    }

    // Counter + goods.
    makeBox(marketGroup, 0.72, 0.24, 0.2, mats.woodLight, 0, 0.18, 0.2, {
      outline: true,
    });
    makeBox(marketGroup, 0.78, 0.045, 0.25, mats.wood, 0, 0.3225, 0.2, {
      outline: true,
    });
    addMesh(marketGroup, unitSphere, mats.bread, {
      position: [-0.2, 0.375, 0.2],
      scale: [0.11, 0.055, 0.07],
      outline: false,
    });
    addMesh(marketGroup, unitSphere, mats.bread, {
      position: [0.02, 0.37, 0.18],
      scale: [0.09, 0.05, 0.065],
      outline: false,
    });
    addMesh(marketGroup, unitSphere, mats.fruitRed, {
      position: [0.19, 0.38, 0.21],
      scale: 0.045,
      outline: false,
    });
    addMesh(marketGroup, unitSphere, mats.fruitGreen, {
      position: [0.27, 0.375, 0.17],
      scale: 0.04,
      outline: false,
    });
    addMesh(marketGroup, unitSphere, mats.fruitRed, {
      position: [0.24, 0.375, 0.26],
      scale: 0.038,
      outline: false,
    });

    // Striped angled awning + hanging valance.
    const stripeCount = 6;
    const awningWidth = 0.88;
    const stripeWidth = awningWidth / stripeCount;
    const awningTilt = 0.13;
    for (let i = 0; i < stripeCount; i += 1) {
      const x = -awningWidth / 2 + (i + 0.5) * stripeWidth;
      const stripeMat = i % 2 === 0 ? stripeA : stripeB;
      makeBox(
        marketGroup,
        stripeWidth * 0.98,
        0.03,
        0.74,
        stripeMat,
        x,
        1.07,
        0.04,
        { rotation: [awningTilt, 0, 0], outline: true }
      );
      makeBox(
        marketGroup,
        stripeWidth * 0.98,
        0.07,
        0.025,
        stripeMat,
        x,
        0.973,
        0.4,
        { outline: true }
      );
    }

    return { group: marketGroup, spin: null, spinSpeed: 0 };
  };

  const buildBridge = (building: ResolvedBuilding): BuiltBuilding => {
    const bridgeGroup = new THREE.Group();
    const rand = mulberry32(
      (stringHash(building.id) ^ 0xb41d6e) >>> 0
    );

    // Stone abutments carry both ends of the sagging rope-and-plank span.
    for (const sz of [-1, 1]) {
      makeBox(
        bridgeGroup,
        0.88,
        0.34,
        0.22,
        mats.stone,
        0,
        -0.16,
        sz * 0.43,
        { outline: true, batter: 0.08, belly: 0.03 }
      );
    }
    // Organic stone arch ribs peeking out on both flanks.
    for (const sx of [-1, 1]) {
      const archGeo = wobbleGeometry(
        new THREE.TorusGeometry(0.25, 0.042, 6, 12, Math.PI),
        {
          amplitude: 0.012,
          frequency: 4,
          seed: nextSketchSeed(),
        }
      );
      geometryOwner.set(archGeo, "owned");
      addMesh(bridgeGroup, archGeo, mats.stoneDark, {
        position: [sx * 0.44, -0.19, 0],
        rotation: [0, Math.PI / 2, 0],
        outline: true,
        edgeThreshold: 34,
      });
    }

    // Seven individually jittered boards following a gentle downward sag.
    const boardCount = 7;
    for (let i = 0; i < boardCount; i += 1) {
      const t = i / (boardCount - 1);
      const z = -0.39 + t * 0.78;
      const sagCurve = 1 - Math.pow(2 * t - 1, 2);
      const y = 0.078 - 0.055 * sagCurve;
      makePlank(
        bridgeGroup,
        0.72 + rand() * 0.025,
        0.06,
        0.115,
        i % 2 === 0 ? mats.woodLight : mats.wood,
        (rand() - 0.5) * 0.025,
        y + (rand() - 0.5) * 0.006,
        z,
        {
          outline: true,
          rotation: [
            (rand() - 0.5) * 0.06,
            (rand() - 0.5) * 0.075,
            (rand() - 0.5) * 0.055,
          ],
          seed: 7100 + i * 13,
        }
      );
    }

    // Four crooked timber corner posts.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        makeCylinder(
          bridgeGroup,
          0.027,
          0.037,
          0.48,
          6,
          sz > 0 ? mats.wood : mats.woodDark,
          sx * 0.41,
          0.16,
          sz * 0.43,
          {
            outline: true,
            edgeThreshold: 44,
            rotation: [
              (rand() - 0.5) * 0.08,
              rand() * Math.PI,
              (rand() - 0.5) * 0.08,
            ],
          }
        );
      }
    }

    // Sagging dark-walnut rope handrails and lower guard ropes.
    for (const sx of [-1, 1]) {
      addRopeRail(bridgeGroup, sx * 0.41, 0.355, 0.43, 0.14, 0.017);
      addRopeRail(bridgeGroup, sx * 0.41, 0.225, 0.43, 0.065, 0.012);
    }

    return { group: bridgeGroup, spin: null, spinSpeed: 0 };
  };

  const buildDock = (building: ResolvedBuilding): BuiltBuilding => {
    const dockGroup = new THREE.Group();
    const rand = mulberry32(
      (stringHash(building.id) ^ 0xd0c4) >>> 0
    );

    // Individually jittered timber deck boards extending toward +Z (water).
    const plankCount = 7;
    for (let i = 0; i < plankCount; i += 1) {
      const z = -0.17 + i * 0.118;
      makePlank(
        dockGroup,
        0.44 + (rand() - 0.5) * 0.018,
        0.056,
        0.108 + rand() * 0.012,
        i % 2 === 0 ? mats.woodLight : mats.wood,
        (rand() - 0.5) * 0.026,
        0.1 + (rand() - 0.5) * 0.008,
        z,
        {
          outline: true,
          rotation: [
            (rand() - 0.5) * 0.035,
            (rand() - 0.5) * 0.1,
            (rand() - 0.5) * 0.04,
          ],
          seed: 8200 + i * 19,
        }
      );
    }
    // Gnarled stringers underneath.
    for (const sx of [-1, 1]) {
      makeBox(
        dockGroup,
        0.065,
        0.07,
        0.84,
        mats.woodDark,
        sx * 0.16,
        0.035,
        0.19,
        {
          outline: true,
          batter: 0.05,
          belly: 0.03,
          rotation: [0, 0, sx * 0.015],
        }
      );
    }
    // Gnarled mooring posts reaching into the brook.
    for (const sx of [-1, 1]) {
      for (const z of [-0.06, 0.5]) {
        makeCylinder(
          dockGroup,
          0.032,
          0.041,
          0.58,
          6,
          z > 0.2 ? mats.wood : mats.woodDark,
          sx * 0.19,
          -0.08,
          z,
          {
            outline: true,
            edgeThreshold: 42,
            rotation: [
              (rand() - 0.5) * 0.14,
              rand() * Math.PI,
              (rand() - 0.5) * 0.14,
            ],
          }
        );
      }
    }
    // A weathered rope coil around the shore piling.
    makeCylinder(
      dockGroup,
      0.048,
      0.048,
      0.022,
      8,
      mats.woodDark,
      0.19,
      0.19,
      -0.06,
      { outline: false, rotation: [0.2, 0, 0.16], seed: 8531 }
    );
    // A weathered barrel and crate wait at the shore end.
    addCrate(dockGroup, -0.115, 0.13, -0.13, 0.86, 8510);
    addBarrel(dockGroup, 0.115, 0.13, -0.11, 0.86, 8520);

    return { group: dockGroup, spin: null, spinSpeed: 0 };
  };

  const buildBakery = (building: ResolvedBuilding): BuiltBuilding => {
    const bakeryGroup = new THREE.Group();
    const roof =
      building.paletteIndex % 2 === 0 ? mats.roofTerracotta : mats.thatch;

    // Battered stone plinth + bowed warm cream plaster body.
    makeBox(bakeryGroup, 0.78, 0.1, 0.7, mats.stone, 0, 0.05, 0, {
      outline: true,
      batter: 0.08,
      belly: 0.025,
    });
    makeBox(bakeryGroup, 0.7, 0.48, 0.62, mats.cream, 0, 0.34, 0, {
      outline: true,
      batter: 0.055,
      belly: 0.025,
    });
    // Crooked timber corner posts + half-timber beams.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        makeBox(
          bakeryGroup,
          0.055,
          0.48,
          0.055,
          mats.wood,
          sx * 0.33,
          0.34,
          sz * 0.285,
          {
            outline: true,
            batter: 0.05,
            belly: 0.025,
            rotation: [sz * 0.016, 0, -sx * sz * 0.032],
          }
        );
      }
    }
    makePlank(
      bakeryGroup,
      0.7,
      0.042,
      0.045,
      mats.wood,
      0,
      0.575,
      0.31,
      { outline: true, rotation: [0, 0, -0.022] }
    );
    makePlank(
      bakeryGroup,
      0.7,
      0.042,
      0.045,
      mats.wood,
      0,
      0.572,
      -0.31,
      { outline: true, rotation: [0, 0, 0.02] }
    );
    // Sagging shingled / thatched gable roof.
    makeGableRoof(bakeryGroup, 0.86, 0.42, 0.76, roof, 0, 0.58, 0);

    // Taller crooked terracotta brick chimney with pale mortar bands and cap.
    const bakeryChimney = new THREE.Group();
    bakeryChimney.position.set(0.2, 0.64, -0.12);
    bakeryChimney.rotation.set(-0.02, 0, 0.045);
    bakeryGroup.add(bakeryChimney);
    makeBox(
      bakeryChimney,
      0.14,
      0.46,
      0.14,
      mats.terracotta,
      0,
      0.23,
      0,
      { outline: true, batter: 0.07, belly: 0.03 }
    );
    makeBox(
      bakeryChimney,
      0.155,
      0.026,
      0.155,
      mats.stone,
      0,
      0.12,
      0,
      { outline: false, batter: 0.04, belly: 0.015 }
    );
    makeBox(
      bakeryChimney,
      0.155,
      0.026,
      0.155,
      mats.stone,
      0,
      0.3,
      0,
      { outline: false, batter: 0.04, belly: 0.015 }
    );
    addChimneyCrown(bakeryChimney, 0.45, 1.15, mats.stoneDark, mats.stone);

    // Storybook asymmetry: side lean-to shed / porch awning + roof dormer.
    const bakeryDetailRand = mulberry32(
      (stringHash(building.id) ^ 0x7b1a2f4d) >>> 0
    );
    const bakeryLeanToSide: 1 | -1 = bakeryDetailRand() < 0.5 ? 1 : -1;
    const bakeryLeanToVariant: LeanToVariant =
      bakeryDetailRand() < 0.55 ? "shed" : "awning";
    const bakeryDormerSide: 1 | -1 = bakeryDetailRand() < 0.5 ? 1 : -1;
    addSideLeanTo(bakeryGroup, bakeryLeanToSide, bakeryLeanToVariant, {
      attachX: 0.33,
      roofY: 0.43,
      roofMaterial:
        building.paletteIndex % 2 === 0 ? mats.slate : mats.roofTerracotta,
      seed: nextSketchSeed(),
    });
    addDormer(bakeryGroup, bakeryDormerSide, {
      eaveY: 0.58,
      roofHeight: 0.42,
      roofHalfWidth: 0.43,
      z: 0.12,
      roofMaterial: roof,
      seed: nextSketchSeed(),
    });

    // Front door with brass knob.
    makeBox(bakeryGroup, 0.16, 0.3, 0.035, mats.wood, -0.15, 0.25, 0.31, {
      outline: true,
    });
    addMesh(bakeryGroup, unitSphere, mats.ochre, {
      position: [-0.105, 0.25, 0.335],
      scale: 0.015,
      outline: false,
    });

    // Wide shop window with a little golden-striped awning.
    makeBox(bakeryGroup, 0.24, 0.2, 0.03, mats.window, 0.16, 0.36, 0.305, {
      outline: true,
    });
    const stripeCount = 4;
    const stripeWidth = 0.3 / stripeCount;
    for (let i = 0; i < stripeCount; i += 1) {
      const sx = 0.16 - 0.15 + (i + 0.5) * stripeWidth;
      makeBox(
        bakeryGroup,
        stripeWidth * 0.98,
        0.025,
        0.17,
        i % 2 === 0 ? mats.ochre : mats.cream,
        sx + (i % 2 === 0 ? 0.004 : -0.004),
        0.505 - i * 0.004,
        0.365,
        {
          rotation: [0.42 + (i % 2 === 0 ? 0.035 : -0.03), 0, 0],
          outline: true,
        }
      );
    }
    // Side window.
    makeBox(bakeryGroup, 0.03, 0.16, 0.15, mats.window, 0.355, 0.38, -0.02, {
      outline: true,
    });
    makeBox(bakeryGroup, 0.03, 0.16, 0.15, mats.window, -0.355, 0.38, 0.06, {
      outline: true,
    });

    // Hanging golden loaf sign on an iron-wood bracket beside the door.
    makeBox(bakeryGroup, 0.2, 0.026, 0.026, mats.woodDark, -0.4, 0.53, 0.33, {
      outline: true,
    });
    makeBox(bakeryGroup, 0.012, 0.06, 0.012, mats.woodDark, -0.48, 0.5, 0.33, {
      outline: false,
    });
    makeBox(bakeryGroup, 0.14, 0.1, 0.025, mats.woodLight, -0.48, 0.42, 0.33, {
      outline: true,
    });
    addMesh(bakeryGroup, unitSphere, mats.bread, {
      position: [-0.48, 0.425, 0.352],
      scale: [0.05, 0.032, 0.018],
      outline: false,
    });

    // A tiny barrel or crate beside the bakery doorstep.
    if ((building.paletteIndex + building.x + building.z) % 2 === 0) {
      addCrate(bakeryGroup, -0.32, 0.015, 0.385, 0.88);
    } else {
      addBarrel(bakeryGroup, -0.32, 0.015, 0.385, 0.9);
    }

    // Rising chimney smoke puffs (animated in update()).
    const smokeOrigin = [0.17, 1.205, -0.132] as const;
    const smoke: SmokePuff[] = [];
    for (let i = 0; i < 4; i += 1) {
      const puff = addMesh(bakeryGroup, bushSphere, mats.smoke, {
        position: [smokeOrigin[0], smokeOrigin[1], smokeOrigin[2]],
        scale: 0.001,
        outline: false,
        castShadow: false,
        receiveShadow: false,
      });
      smoke.push({
        mesh: puff,
        phase: i / 4 + (building.paletteIndex % 5) * 0.06,
      });
    }

    return {
      group: bakeryGroup,
      spin: null,
      spinSpeed: 0,
      smoke,
      smokeOrigin,
    };
  };

  const buildInn = (building: ResolvedBuilding): BuiltBuilding => {
    const innGroup = new THREE.Group();
    const heroCottage = createHeroCottage(stringHash(building.id), {
      includeBase: false,
      kit: heroKit,
    });
    heroCottage.group.scale.setScalar(0.86);
    innGroup.add(heroCottage.group);
    return { group: innGroup, spin: null, spinSpeed: 0, heroCottage };
  };

  const buildLighthouse = (_building: ResolvedBuilding): BuiltBuilding => {
    const lighthouseGroup = new THREE.Group();

    // Rocky stone footing.
    makeCylinder(
      lighthouseGroup,
      0.31,
      0.35,
      0.18,
      12,
      mats.stone,
      0,
      0.09,
      0,
      { outline: true, edgeThreshold: 40 }
    );
    // Tapered cream-and-terracotta banded coastal tower.
    const bands: Array<{
      radiusTop: number;
      radiusBottom: number;
      material: THREE.Material;
    }> = [
      { radiusTop: 0.245, radiusBottom: 0.275, material: mats.cream },
      { radiusTop: 0.225, radiusBottom: 0.245, material: mats.terracotta },
      { radiusTop: 0.205, radiusBottom: 0.225, material: mats.cream },
      { radiusTop: 0.185, radiusBottom: 0.205, material: mats.terracotta },
      { radiusTop: 0.165, radiusBottom: 0.185, material: mats.cream },
    ];
    bands.forEach((band, index) => {
      makeCylinder(
        lighthouseGroup,
        band.radiusTop,
        band.radiusBottom,
        0.44,
        12,
        band.material,
        0,
        0.4 + index * 0.44,
        0,
        { outline: true, edgeThreshold: 40 }
      );
    });
    // Gallery deck + railing posts.
    makeCylinder(
      lighthouseGroup,
      0.23,
      0.23,
      0.07,
      12,
      mats.stoneDark,
      0,
      2.405,
      0,
      { outline: true, edgeThreshold: 40 }
    );
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
      makeBox(
        lighthouseGroup,
        0.022,
        0.16,
        0.022,
        mats.woodDark,
        Math.cos(angle) * 0.195,
        2.515,
        Math.sin(angle) * 0.195,
        { outline: true }
      );
    }
    // Glass lantern room + mullions.
    makeCylinder(
      lighthouseGroup,
      0.135,
      0.155,
      0.26,
      10,
      mats.lanternGlass,
      0,
      2.57,
      0,
      { outline: true, edgeThreshold: 40 }
    );
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2;
      makeBox(
        lighthouseGroup,
        0.024,
        0.26,
        0.024,
        mats.woodDark,
        Math.cos(angle) * 0.152,
        2.57,
        Math.sin(angle) * 0.152,
        { outline: true }
      );
    }
    // Warm lamp core.
    addMesh(lighthouseGroup, unitSphere, mats.window, {
      position: [0, 2.57, 0],
      scale: 0.085,
      outline: false,
      castShadow: false,
    });
    // Lantern roof dome + finial.
    makeCone(
      lighthouseGroup,
      0.24,
      0.28,
      10,
      mats.roofTerracotta,
      0,
      2.83,
      0,
      { outline: true, edgeThreshold: 40 }
    );
    addMesh(lighthouseGroup, unitSphere, mats.ochre, {
      position: [0, 2.985, 0],
      scale: 0.035,
      outline: false,
    });
    // Round-arched door + slit windows following the taper.
    makeBox(lighthouseGroup, 0.14, 0.32, 0.045, mats.wood, 0, 0.35, 0.262, {
      outline: true,
    });
    makeBox(lighthouseGroup, 0.085, 0.16, 0.04, mats.window, 0, 1.0, 0.228, {
      outline: true,
    });
    makeBox(lighthouseGroup, 0.04, 0.16, 0.085, mats.window, 0.226, 1.45, 0, {
      outline: true,
    });
    makeBox(lighthouseGroup, 0.04, 0.14, 0.08, mats.window, -0.193, 1.88, 0, {
      outline: true,
    });

    // Gently rotating amber beams (opacity eases up at dusk in update()).
    const beam = new THREE.Group();
    beam.position.set(0, 2.57, 0);
    beam.name = "lighthouse-beam";
    lighthouseGroup.add(beam);
    makeCone(beam, 0.15, 1.1, 8, mats.beam, 0.55, 0, 0, {
      rotation: [0, 0, -Math.PI / 2],
      outline: false,
      castShadow: false,
      receiveShadow: false,
    });
    makeCone(beam, 0.15, 1.1, 8, mats.beam, -0.55, 0, 0, {
      rotation: [0, 0, Math.PI / 2],
      outline: false,
      castShadow: false,
      receiveShadow: false,
    });

    return { group: lighthouseGroup, spin: null, spinSpeed: 0, beam };
  };

  const buildChapel = (building: ResolvedBuilding): BuiltBuilding => {
    const chapelGroup = new THREE.Group();
    const wall =
      building.paletteIndex % 3 === 1 ? mats.warmStone : mats.cream;

    // Battered stone plinth + long bowed plaster nave.
    makeBox(chapelGroup, 0.74, 0.1, 0.86, mats.stone, 0, 0.05, 0, {
      outline: true,
      batter: 0.08,
      belly: 0.025,
    });
    makeBox(chapelGroup, 0.66, 0.88, 0.78, wall, 0, 0.54, 0, {
      outline: true,
      batter: 0.055,
      belly: 0.025,
    });
    // Stone corner buttresses.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        makeBox(
          chapelGroup,
          0.075,
          0.88,
          0.075,
          mats.stoneDark,
          sx * 0.325,
          0.54,
          sz * 0.385,
          {
            outline: true,
            batter: 0.08,
            belly: 0.025,
            rotation: [sz * 0.014, 0, sx * sz * 0.022],
          }
        );
      }
    }
    // Steep slate-blue pitched roof.
    makeGableRoof(chapelGroup, 0.9, 0.72, 0.92, mats.slate, 0, 0.98, 0);

    // Tall front bell tower with dark niche, bronze bell and crowning spire.
    makeBox(chapelGroup, 0.26, 1.635, 0.2, mats.stone, 0, 0.9025, 0.39, {
      outline: true,
    });
    makeBox(chapelGroup, 0.13, 0.18, 0.03, mats.woodDark, 0, 1.5, 0.495, {
      outline: true,
    });
    addMesh(chapelGroup, unitSphere, mats.ochre, {
      position: [0, 1.49, 0.512],
      scale: [0.05, 0.056, 0.035],
      outline: false,
    });
    makeCone(chapelGroup, 0.19, 0.32, 8, mats.slate, 0, 1.87, 0.39, {
      outline: true,
      edgeThreshold: 40,
    });
    addMesh(chapelGroup, unitSphere, mats.ochre, {
      position: [0, 2.05, 0.39],
      scale: 0.027,
      outline: false,
    });

    // Warm arched front door.
    makeArchPanel(
      chapelGroup,
      0.2,
      0.4,
      0.035,
      mats.wood,
      -0.225,
      0.1,
      0.405
    );
    addMesh(chapelGroup, unitSphere, mats.ochre, {
      position: [-0.175, 0.25, 0.432],
      scale: 0.014,
      outline: false,
    });
    // Warm arched windows beside the door + in two tiers along both sides.
    makeArchPanel(
      chapelGroup,
      0.13,
      0.28,
      0.03,
      mats.window,
      0.22,
      0.3,
      0.4
    );
    for (const windowY of [0.3, 0.64]) {
      for (const sx of [-0.335, 0.335]) {
        for (const sz of [-0.17, 0.17]) {
          makeArchPanel(
            chapelGroup,
            0.12,
            0.24,
            0.03,
            mats.window,
            sx,
            windowY,
            sz,
            Math.PI / 2
          );
        }
      }
    }
    // Small round vestry window on the back gable.
    makeArchPanel(
      chapelGroup,
      0.1,
      0.18,
      0.03,
      mats.window,
      0,
      0.46,
      -0.4,
      Math.PI
    );

    return { group: chapelGroup, spin: null, spinSpeed: 0 };
  };

  const buildBuilding = (building: ResolvedBuilding): BuiltBuilding => {
    let built: BuiltBuilding;
    switch (building.kind) {
      case "cottage":
        built = buildCottage(building);
        break;
      case "tower":
        built = buildTower(building);
        break;
      case "windmill":
        built = buildWindmill(building);
        break;
      case "market":
        built = buildMarket(building);
        break;
      case "bridge":
        built = buildBridge(building);
        break;
      case "dock":
        built = buildDock(building);
        break;
      case "bakery":
        built = buildBakery(building);
        break;
      case "inn":
        built = buildInn(building);
        break;
      case "lighthouse":
        built = buildLighthouse(building);
        break;
      case "chapel":
        built = buildChapel(building);
        break;
      default:
        built = buildCottage(building);
        break;
    }
    // Subtle deterministic settle/tilt so no two houses stand at attention.
    const tiltRand = mulberry32(
      (stringHash(building.id) ^ Math.imul(building.paletteIndex + 1, 2654435761)) >>>
        0
    );
    built.group.rotation.x = (tiltRand() - 0.5) * 0.044;
    built.group.rotation.z = (tiltRand() - 0.5) * 0.044;
    return built;
  };

  // --- Tree builders -------------------------------------------------------
  const leafMats = [mats.leafA, mats.leafB, mats.leafC];
  const blossomMats = [mats.flowerPink, mats.flowerCream, mats.flowerButter];
  const pickLeaf = (rand: () => number): THREE.MeshStandardMaterial =>
    leafMats[Math.floor(rand() * leafMats.length)]!;

  const addSketchTrunk = (
    tree: THREE.Group,
    rand: () => number,
    radiusTop: number,
    radiusBottom: number,
    height: number,
    y: number,
    rotation: readonly [number, number, number]
  ): THREE.Mesh => {
    const geometry = createSketchCylinder(
      radiusTop,
      radiusBottom,
      height,
      6,
      4,
      {
        amplitude: 0.02,
        frequency: 3,
        seed: Math.floor(rand() * 1_000_000_000) + 1,
        lockBottom: true,
      }
    );
    geometryOwner.set(geometry, "owned");
    return addMesh(tree, geometry, mats.trunk, {
      position: [0, y, 0],
      rotation,
      outline: false,
    });
  };

  const addSketchBranch = (
    tree: THREE.Group,
    rand: () => number,
    length: number,
    radius: number,
    base: readonly [number, number, number],
    rotation: readonly [number, number, number]
  ): THREE.Mesh => {
    const geometry = createSketchCylinder(
      radius * 0.55,
      radius,
      length,
      5,
      3,
      {
        amplitude: 0.016,
        frequency: 3.6,
        seed: Math.floor(rand() * 1_000_000_000) + 1,
        lockBottom: true,
      }
    );
    geometryOwner.set(geometry, "owned");
    const branchRoot = new THREE.Group();
    branchRoot.position.set(base[0], base[1], base[2]);
    branchRoot.rotation.set(rotation[0], rotation[1], rotation[2]);
    tree.add(branchRoot);
    return addMesh(branchRoot, geometry, mats.trunk, {
      position: [0, length / 2, 0],
      outline: false,
    });
  };

  type FoliageTuftStyle = "horizontal" | "tilted" | "crossed" | "hanging";

  const addFoliageTuft = (
    tree: THREE.Group,
    rand: () => number,
    material: THREE.Material,
    position: readonly [number, number, number],
    size: number,
    style: FoliageTuftStyle,
    aspectOverride?: number
  ): THREE.Mesh => {
    const yaw = rand() * Math.PI * 2;
    const jitter = (amount: number): number => (rand() - 0.5) * amount;
    let rotX: number;
    let rotZ: number;
    switch (style) {
      case "horizontal":
        rotX = -Math.PI / 2 + jitter(0.42);
        rotZ = jitter(0.28);
        break;
      case "tilted":
        rotX = -Math.PI / 4 + jitter(0.5);
        rotZ = jitter(0.36);
        break;
      case "hanging":
        rotX = jitter(0.34);
        rotZ = jitter(0.26);
        break;
      case "crossed":
      default:
        rotX = jitter(0.4);
        rotZ = jitter(0.4);
        break;
    }
    const aspect = aspectOverride ?? 0.82 + rand() * 0.3;
    const mesh = addMesh(tree, foliageCardGeo, material, {
      position,
      scale: [size, size * aspect, size],
      outline: false,
    });
    // Yaw around the vertical first so horizontal / 45° / crossed cards all
    // fan around the crown instead of sharing one plane.
    mesh.rotation.order = "YXZ";
    mesh.rotation.set(rotX, yaw, rotZ);
    return mesh;
  };

  const addCanopyCore = (
    tree: THREE.Group,
    rand: () => number,
    position: readonly [number, number, number],
    scale: readonly [number, number, number]
  ): THREE.Mesh => {
    const geometry =
      canopyGeos[Math.floor(rand() * canopyGeos.length) % canopyGeos.length]!;
    return addMesh(tree, geometry, mats.canopyCore, {
      position,
      rotation: [
        rand() * Math.PI * 2,
        rand() * Math.PI * 2,
        rand() * Math.PI * 2,
      ],
      scale,
      outline: false,
    });
  };

  const buildShrub = (rand: () => number): THREE.Group => {
    const shrub = new THREE.Group();
    const scale = 0.72 + rand() * 0.48;
    shrub.scale.setScalar(scale);
    shrub.rotation.y = rand() * Math.PI * 2;

    addSketchTrunk(shrub, rand, 0.024, 0.044, 0.18, 0.09, [
      (rand() - 0.5) * 0.08,
      0,
      (rand() - 0.5) * 0.12,
    ]);
    for (let b = 0; b < 2; b += 1) {
      addSketchBranch(
        shrub,
        rand,
        0.11 + rand() * 0.05,
        0.017,
        [0, 0.09 + b * 0.03, 0],
        [(rand() - 0.5) * 0.3, b * Math.PI + rand() * 0.8, 0.7 + rand() * 0.3]
      );
    }
    const tuftCount = 9;
    for (let i = 0; i < tuftCount; i += 1) {
      const angle = (i / tuftCount) * Math.PI * 2 + rand() * 0.7;
      const layer = i % 3;
      const radius = layer === 2 ? 0.04 + rand() * 0.08 : 0.11 + rand() * 0.1;
      const y = layer === 0 ? 0.11 + rand() * 0.05 : layer === 1 ? 0.19 + rand() * 0.05 : 0.24 + rand() * 0.05;
      const style: FoliageTuftStyle =
        layer === 2 ? "horizontal" : i % 3 === 0 ? "tilted" : i % 3 === 1 ? "crossed" : "horizontal";
      addFoliageTuft(
        shrub,
        rand,
        i === 0 ? mats.leafB : pickLeaf(rand),
        [Math.cos(angle) * radius, y, Math.sin(angle) * radius],
        0.23 + rand() * 0.09,
        style
      );
    }
    const blossomCount = 3 + Math.floor(rand() * 4);
    for (let i = 0; i < blossomCount; i += 1) {
      const angle = (i / blossomCount) * Math.PI * 2 + rand() * 0.7;
      const radius = 0.10 + rand() * 0.17;
      addMesh(shrub, flowerGeo, blossomMats[i % blossomMats.length]!, {
        position: [
          Math.cos(angle) * radius,
          0.21 + rand() * 0.1,
          Math.sin(angle) * radius,
        ],
        scale: 0.75 + rand() * 0.4,
        outline: false,
        castShadow: false,
      });
    }
    return shrub;
  };

  const buildWillow = (rand: () => number): THREE.Group => {
    const tree = new THREE.Group();
    const scale = 0.8 + rand() * 0.45;
    tree.scale.setScalar(scale);
    tree.rotation.y = rand() * Math.PI * 2;
    addSketchTrunk(tree, rand, 0.055, 0.085, 0.56, 0.25, [
      0.03,
      0,
      0.1 + (rand() - 0.5) * 0.08,
    ]);
    // Arching weeping limbs.
    for (let b = 0; b < 3; b += 1) {
      addSketchBranch(
        tree,
        rand,
        0.25 + rand() * 0.1,
        0.02,
        [0, 0.34 + b * 0.05, 0],
        [
          (rand() - 0.5) * 0.25,
          b * ((Math.PI * 2) / 3) + rand() * 0.6,
          0.9 + rand() * 0.45,
        ]
      );
    }
    // Soft painterly inner canopy mass so no bald gaps show through the crown.
    addCanopyCore(tree, rand, [0, 0.74, 0], [0.32, 0.26, 0.32]);
    addCanopyCore(tree, rand, [0.14, 0.84, -0.08], [0.24, 0.2, 0.24]);
    addCanopyCore(tree, rand, [-0.13, 0.88, 0.1], [0.22, 0.19, 0.22]);
    // 8 lush overlapping upper crown cards in a full billowing dome.
    const crownCount = 8;
    for (let i = 0; i < crownCount; i += 1) {
      const layer = i % 2;
      const angle = i * 2.399963 + rand() * 0.45;
      const radius = layer === 0 ? 0.16 + rand() * 0.12 : 0.08 + rand() * 0.1;
      const style: FoliageTuftStyle =
        i % 3 === 0 ? "horizontal" : i % 3 === 1 ? "tilted" : "crossed";
      addFoliageTuft(
        tree,
        rand,
        i % 2 === 0 ? mats.willow : mats.leafC,
        [
          Math.cos(angle) * radius,
          (layer === 0 ? 0.74 : 0.88) + rand() * 0.08,
          Math.sin(angle) * radius,
        ],
        0.58 + rand() * 0.24,
        style
      );
    }
    // 5 weeping hanging leaf curtains draped around the rim.
    const strandCount = 5;
    for (let i = 0; i < strandCount; i += 1) {
      const angle = (i / strandCount) * Math.PI * 2 + rand() * 0.35;
      const radius = 0.24 + rand() * 0.08;
      addFoliageTuft(
        tree,
        rand,
        i % 2 === 0 ? mats.willow : mats.leafC,
        [
          Math.cos(angle) * radius,
          0.52 + rand() * 0.1,
          Math.sin(angle) * radius,
        ],
        0.55 + rand() * 0.09,
        "hanging",
        1.35 + rand() * 0.3
      );
    }
    return tree;
  };

  const buildPine = (rand: () => number): THREE.Group => {
    const tree = new THREE.Group();
    const scale = 0.8 + rand() * 0.45;
    tree.scale.setScalar(scale);
    tree.rotation.y = rand() * Math.PI * 2;
    const leafMat = pickLeaf(rand);
    const lowerMat = rand() < 0.5 ? mats.pine : leafMat;
    addSketchTrunk(tree, rand, 0.033, 0.066, 0.64, 0.29, [
      0.025,
      0,
      (rand() - 0.5) * 0.09,
    ]);
    // Whorls of crooked uphill-reaching branches.
    for (let b = 0; b < 3; b += 1) {
      addSketchBranch(
        tree,
        rand,
        0.2 - b * 0.03 + rand() * 0.04,
        0.018 - b * 0.002,
        [0, 0.36 + b * 0.13, 0],
        [
          (rand() - 0.5) * 0.25,
          b * 2.1 + rand() * 0.7,
          0.95 + rand() * 0.3,
        ]
      );
    }
    // Soft painterly inner canopy mass stacked down the conifer spine.
    addCanopyCore(tree, rand, [0, 0.58, 0], [0.28, 0.22, 0.28]);
    addCanopyCore(tree, rand, [0, 0.78, 0], [0.24, 0.19, 0.24]);
    addCanopyCore(tree, rand, [0, 0.98, 0], [0.18, 0.17, 0.18]);
    addCanopyCore(tree, rand, [0, 1.1, 0], [0.12, 0.13, 0.12]);
    // 13 lush tapered tiers of generously overlapping leaf-cluster cards.
    const tiers: Array<{
      y: number;
      radius: number;
      count: number;
      size: number;
      mats: THREE.Material[];
    }> = [
      { y: 0.56, radius: 0.2, count: 4, size: 0.7, mats: [lowerMat, leafMat] },
      { y: 0.77, radius: 0.16, count: 4, size: 0.62, mats: [leafMat, mats.pine] },
      {
        y: 0.97,
        radius: 0.11,
        count: 3,
        size: 0.57,
        mats: [mats.pine, mats.leafC, leafMat],
      },
      { y: 1.12, radius: 0.04, count: 2, size: 0.55, mats: [mats.leafC, mats.pine] },
    ];
    let cardIndex = 0;
    for (const tier of tiers) {
      for (let i = 0; i < tier.count; i += 1) {
        const angle =
          (i / tier.count) * Math.PI * 2 + cardIndex * 1.37 + rand() * 0.5;
        const style: FoliageTuftStyle =
          cardIndex % 4 === 0
            ? "horizontal"
            : cardIndex % 4 === 1
              ? "tilted"
              : cardIndex % 4 === 2
                ? "crossed"
                : "tilted";
        addFoliageTuft(
          tree,
          rand,
          tier.mats[cardIndex % tier.mats.length]!,
          [
            Math.cos(angle) * tier.radius,
            tier.y + (rand() - 0.5) * 0.05,
            Math.sin(angle) * tier.radius,
          ],
          tier.size + rand() * 0.06,
          style
        );
        cardIndex += 1;
      }
    }
    return tree;
  };

  const buildOak = (rand: () => number): THREE.Group => {
    const tree = new THREE.Group();
    const scale = 0.8 + rand() * 0.45;
    tree.scale.setScalar(scale);
    tree.rotation.y = rand() * Math.PI * 2;
    const mainMat = rand() < 0.5 ? mats.leafA : mats.leafB;
    const highlightMat = rand() < 0.5 ? mats.leafC : mats.leafB;
    addSketchTrunk(tree, rand, 0.055, 0.088, 0.52, 0.23, [
      (rand() - 0.5) * 0.08,
      0,
      0.06 + (rand() - 0.5) * 0.12,
    ]);
    // Crooked, wildly angled limbs reaching into the leafy crown.
    for (let b = 0; b < 3; b += 1) {
      addSketchBranch(
        tree,
        rand,
        0.26 + rand() * 0.11,
        0.024 - b * 0.003,
        [0, 0.29 + b * 0.055, 0],
        [
          (rand() - 0.5) * 0.32,
          b * 2.3 + rand() * 0.9,
          0.62 + rand() * 0.35,
        ]
      );
    }
    // Soft painterly inner canopy mass filling the heart of the crown.
    addCanopyCore(tree, rand, [0, 0.78, 0], [0.36, 0.3, 0.36]);
    addCanopyCore(tree, rand, [0.15, 0.86, 0.08], [0.26, 0.22, 0.26]);
    addCanopyCore(tree, rand, [-0.16, 0.84, -0.1], [0.25, 0.22, 0.25]);
    addCanopyCore(tree, rand, [0.02, 0.97, -0.05], [0.22, 0.2, 0.22]);
    // 13 large, generously overlapping leaf-cluster cards around the crown.
    const tuftCount = 13;
    for (let i = 0; i < tuftCount; i += 1) {
      const layer = i % 3;
      const azimuth = i * 2.399963 + rand() * 0.5;
      const ringRadius =
        layer === 2 ? 0.1 + rand() * 0.12 : 0.2 + rand() * 0.13;
      const y =
        layer === 0
          ? 0.6 + rand() * 0.1
          : layer === 1
            ? 0.78 + rand() * 0.11
            : 0.94 + rand() * 0.08;
      const style: FoliageTuftStyle =
        layer === 2
          ? "horizontal"
          : i % 3 === 0
            ? "horizontal"
            : i % 3 === 1
              ? "tilted"
              : "crossed";
      const material =
        i === 0 ? mainMat : i % 4 === 0 ? highlightMat : pickLeaf(rand);
      addFoliageTuft(
        tree,
        rand,
        material,
        [Math.cos(azimuth) * ringRadius, y, Math.sin(azimuth) * ringRadius],
        0.58 + rand() * 0.26,
        style
      );
    }
    return tree;
  };

  // --- Terrain builder -----------------------------------------------------
  const buildTerrain = (state: VillageWorldState): TerrainBuild => {
    const terrainGroup = new THREE.Group();
    terrainGroup.name = "village-terrain";
    const size = state.size;
    const phase = terrainPhase(state.seed);
    const seed = state.seed;
    const offset = ((size - 1) * TILE_SIZE) / 2;

    // Per-cell target heights and colors for the smooth heightfield.
    const cellCount = size * size;
    const cellHeights = new Float32Array(cellCount);
    const cellColors = new Float32Array(cellCount * 3);
    const cellKinds = new Array<TerrainKind>(cellCount);
    const colorScratch = new THREE.Color();
    const washScratch = new THREE.Color();
    // Vertex washes carry the luminous watercolor pigments directly now that
    // no tiled rock map is multiplied across the meadow.
    const waterColor = new THREE.Color("#5b8fa3");
    const bankColor = new THREE.Color("#e7d8ba");
    const meadowColorA = new THREE.Color("#83a963");
    const meadowColorB = new THREE.Color("#9abd76");
    // Organic meadow clearings + damp hollows (Beatrix Potter washes).
    const meadowButterColor = new THREE.Color("#c9b872");
    const meadowOchreColor = new THREE.Color("#bea967");
    const meadowSageColor = new THREE.Color("#7b9a73");
    const hillColorA = new THREE.Color("#8fa564");
    const hillColorB = new THREE.Color("#9c9c76");
    const hillHeatherColor = new THREE.Color("#a396a8");
    const dampMossColor = new THREE.Color("#6f8b63");
    const dampUmberColor = new THREE.Color("#8d7e5d");
    const dryGrassColor = new THREE.Color("#bdb27a");
    const cliffColorA = new THREE.Color("#d2ba92");
    const cliffColorB = new THREE.Color("#bfa47a");
    // Damp wet-sand / pebble bank lip where land meets water.
    const wetSandColor = new THREE.Color("#b39a74");
    const pebbleColor = new THREE.Color("#94836a");
    // Cool pooled pigment for the carved brook bed beneath the water plane.
    const waterBedColor = new THREE.Color("#4d8195");
    const waterBedDeepColor = new THREE.Color("#3f6f83");

    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const index = z * size + x;
        const cell: TerrainCell | undefined = state.terrain[z]?.[x];
        const kind: TerrainKind = cell?.kind ?? "meadow";
        cellKinds[index] = kind;
        cellHeights[index] = terrainCellHeight(kind, x, z, phase);
        if (kind === "water") {
          colorScratch
            .copy(waterColor)
            .lerp(waterBedDeepColor, terrainWashNoise(x * 0.5, z * 0.5, seed, 0x21) * 0.22);
        } else if (kind === "bank") {
          const bankWash = terrainWashNoise(x * 0.35, z * 0.35, seed, 0x22);
          colorScratch.copy(bankColor).lerp(wetSandColor, bankWash * 0.28);
        } else if (kind === "hill") {
          const hillWash = terrainWashFbm(x * 0.24 + 2.1, z * 0.24 - 1.4, seed, 0x23);
          const heatherWash = terrainWashNoise(x * 0.5 - 4.6, z * 0.5 + 3.7, seed, 0x24);
          colorScratch.copy(hillColorA).lerp(hillColorB, hillWash);
          if (heatherWash > 0.54) {
            colorScratch.lerp(
              hillHeatherColor,
              ((heatherWash - 0.54) / 0.46) * 0.42
            );
          }
          colorScratch.lerp(dryGrassColor, THREE.MathUtils.smoothstep(hillWash, 0.55, 0.9) * 0.3);
        } else {
          const t =
            0.5 +
            0.5 *
              Math.sin(
                x * 0.93 + z * 0.71 + phase + Math.sin((x + z * 0.6) * 0.37) * 1.3
              );
          colorScratch.copy(meadowColorA).lerp(meadowColorB, t);
          const clearingWash = terrainWashFbm(
            x * 0.2 + 4.3,
            z * 0.2 - 2.6,
            seed,
            0x25
          );
          const hollowWash = terrainWashFbm(
            x * 0.26 - 7.1,
            z * 0.26 + 5.4,
            seed,
            0x26
          );
          const clearing = THREE.MathUtils.smoothstep(clearingWash, 0.52, 0.82);
          if (clearing > 0.001) {
            const butterMix = terrainWashNoise(
              x * 0.46 + 1.7,
              z * 0.46 + 6.2,
              seed,
              0x27
            );
            washScratch
              .copy(meadowButterColor)
              .lerp(meadowOchreColor, butterMix * 0.8);
            colorScratch.lerp(washScratch, clearing * 0.46);
          }
          const hollow = THREE.MathUtils.smoothstep(hollowWash, 0.5, 0.8);
          if (hollow > 0.001) {
            const mossMix = terrainWashNoise(
              x * 0.52 - 3.3,
              z * 0.52 + 1.9,
              seed,
              0x28
            );
            washScratch
              .copy(meadowSageColor)
              .lerp(dampMossColor, mossMix * 0.55);
            colorScratch.lerp(washScratch, hollow * 0.42);
          }
        }
        cellColors[index * 3] = colorScratch.r;
        cellColors[index * 3 + 1] = colorScratch.g;
        cellColors[index * 3 + 2] = colorScratch.b;
      }
    }

    // Continuous sculpted island heightfield. Four samples per tile give the
    // crisp sunken brook shoreline enough resolution to read at a glance.
    const segments = size * TERRAIN_MESH_SEGMENTS_PER_TILE;
    const terrainGeo = new THREE.PlaneGeometry(
      size * TILE_SIZE,
      size * TILE_SIZE,
      segments,
      segments
    );
    terrainGeo.rotateX(-Math.PI / 2);
    geometryOwner.set(terrainGeo, "owned");
    const position = terrainGeo.attributes.position as THREE.BufferAttribute;
    const vertexColors = new Float32Array(position.count * 3);
    const landMask = new Float32Array(position.count);
    const waterMasks = new Float32Array(position.count);
    const shoreLipMasks = new Float32Array(position.count);
    const hillBlends = new Float32Array(position.count);
    const dampMasks = new Float32Array(position.count);
    const sigmaDenom = 2 * TERRAIN_SAMPLE_SIGMA * TERRAIN_SAMPLE_SIGMA;
    const shoreSigmaDenom = 2 * SHORE_SAMPLE_SIGMA * SHORE_SAMPLE_SIGMA;

    for (let i = 0; i < position.count; i += 1) {
      const vx = position.getX(i);
      const vz = position.getZ(i);
      const [gx, gz] = warpHorizontal(
        vx / TILE_SIZE + offset,
        vz / TILE_SIZE + offset,
        phase
      );
      const minX = Math.max(0, Math.floor(gx - TERRAIN_SAMPLE_RADIUS));
      const maxX = Math.min(size - 1, Math.ceil(gx + TERRAIN_SAMPLE_RADIUS));
      const minZ = Math.max(0, Math.floor(gz - TERRAIN_SAMPLE_RADIUS));
      const maxZ = Math.min(size - 1, Math.ceil(gz + TERRAIN_SAMPLE_RADIUS));
      let weightSum = 0;
      let colorR = 0;
      let colorG = 0;
      let colorB = 0;
      let waterWeight = 0;
      let waterHeightSum = 0;
      let bankWeight = 0;
      let hillWeight = 0;
      let hillHeightSum = 0;
      let landWeightSum = 0;
      let landNonHillWeight = 0;
      let landNonHillHeightSum = 0;
      let shoreWeightTotal = 0;
      let shoreWaterWeight = 0;

      for (let cz = minZ; cz <= maxZ; cz += 1) {
        for (let cx = minX; cx <= maxX; cx += 1) {
          const dx = cx - gx;
          const dz = cz - gz;
          const distSq = dx * dx + dz * dz;
          if (distSq > TERRAIN_SAMPLE_RADIUS * TERRAIN_SAMPLE_RADIUS) continue;
          const weight = Math.exp(-distSq / sigmaDenom);
          const index = cz * size + cx;
          const kind = cellKinds[index]!;
          const cellHeight = cellHeights[index]!;
          weightSum += weight;
          colorR += weight * cellColors[index * 3]!;
          colorG += weight * cellColors[index * 3 + 1]!;
          colorB += weight * cellColors[index * 3 + 2]!;
          if (kind === "hill") {
            hillWeight += weight;
            hillHeightSum += weight * cellHeight;
            landWeightSum += weight;
          } else if (kind === "water") {
            waterWeight += weight;
            waterHeightSum += weight * cellHeight;
          } else {
            if (kind === "bank") bankWeight += weight;
            landWeightSum += weight;
            landNonHillWeight += weight;
            landNonHillHeightSum += weight * cellHeight;
          }
          if (distSq <= SHORE_SAMPLE_RADIUS_SQ) {
            const shoreWeight = Math.exp(-distSq / shoreSigmaDenom);
            shoreWeightTotal += shoreWeight;
            if (kind === "water") shoreWaterWeight += shoreWeight;
          }
        }
      }

      if (weightSum > 0) {
        const sample = evaluateTerrainVertexHeight(
          {
            weightSum,
            landWeightSum,
            hillWeight,
            hillHeightSum,
            waterWeight,
            waterHeightSum,
            landNonHillWeight,
            landNonHillHeightSum,
            shoreWeightTotal,
            shoreWaterWeight,
          },
          vx,
          vz,
          phase
        );
        position.setY(i, sample.height);
        vertexColors[i * 3] = colorR / weightSum;
        vertexColors[i * 3 + 1] = colorG / weightSum;
        vertexColors[i * 3 + 2] = colorB / weightSum;
        landMask[i] = Math.max(
          0,
          1 - (waterWeight + bankWeight) / weightSum
        );
        waterMasks[i] = sample.waterMask;
        shoreLipMasks[i] =
          (1 - sample.waterMask) *
          THREE.MathUtils.smoothstep(sample.waterCoverage, 0.05, 0.28);
        hillBlends[i] = sample.cliffCurve;
        const nearWater = (bankWeight + waterWeight * 0.65) / weightSum;
        dampMasks[i] =
          THREE.MathUtils.smoothstep(nearWater, 0.1, 0.46) *
          (1 - sample.waterMask);
      } else {
        position.setY(i, MEADOW_CELL_HEIGHT);
        vertexColors[i * 3] = meadowColorA.r;
        vertexColors[i * 3 + 1] = meadowColorA.g;
        vertexColors[i * 3 + 2] = meadowColorA.b;
        landMask[i] = 1;
        waterMasks[i] = 0;
        shoreLipMasks[i] = 0;
        hillBlends[i] = 0;
        dampMasks[i] = 0;
      }
    }
    position.needsUpdate = true;
    terrainGeo.computeVertexNormals();

    // Color land by kind and local slope (warm limestone cliffs), then lay a
    // distinct wet-sand / pebble lip along the water's edge and a cool pooled
    // wash into the sunken brook bed so water and land read apart instantly.
    const normalAttribute = terrainGeo.attributes
      .normal as THREE.BufferAttribute;
    for (let i = 0; i < position.count; i += 1) {
      const ny = Math.max(normalAttribute.getY(i), 0.02);
      const slope = Math.sqrt(Math.max(0, 1 - ny * ny)) / ny;
      const cliffBlend =
        THREE.MathUtils.smoothstep(slope, 0.18, 0.55) * landMask[i]!;
      const vx = position.getX(i);
      const vz = position.getZ(i);
      let r = vertexColors[i * 3]!;
      let g = vertexColors[i * 3 + 1]!;
      let b = vertexColors[i * 3 + 2]!;
      const land = landMask[i]!;
      const visibleLand = 1 - waterMasks[i]!;

      if (land > 0.001) {
        // Broad sunlit buttercup / ochre meadow clearing wash.
        const clearingNoise = terrainWashFbm(
          vx * 0.32 + 2.7,
          vz * 0.32 - 1.9,
          seed,
          0x31
        );
        const clearingStrength =
          THREE.MathUtils.smoothstep(clearingNoise, 0.54, 0.82) * 0.42 * land;
        if (clearingStrength > 0.001) {
          const butterMix = terrainWashNoise(
            vx * 0.58 + 5.1,
            vz * 0.58 + 2.3,
            seed,
            0x32
          );
          washScratch
            .copy(meadowButterColor)
            .lerp(meadowOchreColor, butterMix * 0.78);
          r = THREE.MathUtils.lerp(r, washScratch.r, clearingStrength);
          g = THREE.MathUtils.lerp(g, washScratch.g, clearingStrength);
          b = THREE.MathUtils.lerp(b, washScratch.b, clearingStrength);
        }

        // Cool sage / mossy hollows pooling between sunlit rises.
        const hollowNoise = terrainWashFbm(
          vx * 0.27 - 6.4,
          vz * 0.27 + 8.1,
          seed,
          0x33
        );
        const hollowStrength =
          THREE.MathUtils.smoothstep(hollowNoise, 0.5, 0.8) * 0.38 * land;
        if (hollowStrength > 0.001) {
          const mossMix = terrainWashNoise(
            vx * 0.7 - 3.3,
            vz * 0.7 + 6.2,
            seed,
            0x34
          );
          washScratch
            .copy(meadowSageColor)
            .lerp(dampMossColor, mossMix * 0.55);
          r = THREE.MathUtils.lerp(r, washScratch.r, hollowStrength);
          g = THREE.MathUtils.lerp(g, washScratch.g, hollowStrength);
          b = THREE.MathUtils.lerp(b, washScratch.b, hollowStrength);
        }

        // Soft heather / olive washes + sun-baked dry grass on high hilltops.
        const hillBlend = hillBlends[i]!;
        if (hillBlend > 0.001) {
          const hillNoise = terrainWashFbm(
            vx * 0.42 + 1.5,
            vz * 0.42 + 4.9,
            seed,
            0x35
          );
          const heatherTint = terrainWashNoise(
            vx * 0.85 - 2.1,
            vz * 0.85 + 1.4,
            seed,
            0x36
          );
          washScratch.copy(hillColorA).lerp(hillColorB, hillNoise);
          if (heatherTint > 0.56) {
            washScratch.lerp(
              hillHeatherColor,
              ((heatherTint - 0.56) / 0.44) * 0.42
            );
          }
          const hilltopDry = THREE.MathUtils.smoothstep(
            position.getY(i),
            0.72,
            1.04
          );
          if (hilltopDry > 0.001) {
            washScratch.lerp(dryGrassColor, hilltopDry * 0.36);
          }
          const hillStrength = Math.min(1, hillBlend * 0.46) * land;
          r = THREE.MathUtils.lerp(r, washScratch.r, hillStrength);
          g = THREE.MathUtils.lerp(g, washScratch.g, hillStrength);
          b = THREE.MathUtils.lerp(b, washScratch.b, hillStrength);
        }
      }

      // Moisture-aware damp moss / umber staining near brook banks.
      const damp = dampMasks[i]! * visibleLand;
      if (damp > 0.001) {
        const dampNoise = terrainWashFbm(
          vx * 0.86 + 7.7,
          vz * 0.86 - 4.1,
          seed,
          0x37
        );
        washScratch
          .copy(dampMossColor)
          .lerp(dampUmberColor, THREE.MathUtils.smoothstep(dampNoise, 0.36, 0.74));
        const dampStrength = damp * 0.4;
        r = THREE.MathUtils.lerp(r, washScratch.r, dampStrength);
        g = THREE.MathUtils.lerp(g, washScratch.g, dampStrength);
        b = THREE.MathUtils.lerp(b, washScratch.b, dampStrength);
      }

      if (cliffBlend > 0.001) {
        const t =
          0.5 +
          0.5 *
            Math.sin(
              vx * 0.9 +
                vz * 0.65 +
                phase * 0.7 +
                Math.sin((vx - vz) * 0.55) * 1.1
            );
        colorScratch.copy(cliffColorA).lerp(cliffColorB, t);
        r = THREE.MathUtils.lerp(r, colorScratch.r, cliffBlend);
        g = THREE.MathUtils.lerp(g, colorScratch.g, cliffBlend);
        b = THREE.MathUtils.lerp(b, colorScratch.b, cliffBlend);
      }

      const shoreLip = shoreLipMasks[i]!;
      if (shoreLip > 0.001) {
        const pebbleMix =
          0.5 +
          0.5 *
            Math.sin(
              vx * 13.7 +
                vz * 8.9 +
                phase * 2.1 +
                Math.sin(vx * 5.3 - vz * 6.7) * 1.4
            );
        colorScratch.copy(wetSandColor).lerp(pebbleColor, pebbleMix * 0.55);
        const lipBlend = Math.min(1, shoreLip * 0.94);
        r = THREE.MathUtils.lerp(r, colorScratch.r, lipBlend);
        g = THREE.MathUtils.lerp(g, colorScratch.g, lipBlend);
        b = THREE.MathUtils.lerp(b, colorScratch.b, lipBlend);
      }

      const waterMask = waterMasks[i]!;
      if (waterMask > 0.001) {
        const depthT =
          0.5 + 0.5 * Math.sin(vx * 1.35 + vz * 0.95 + phase * 0.8);
        colorScratch
          .copy(waterBedColor)
          .lerp(waterBedDeepColor, depthT * 0.45);
        r = THREE.MathUtils.lerp(r, colorScratch.r, waterMask * 0.88);
        g = THREE.MathUtils.lerp(g, colorScratch.g, waterMask * 0.88);
        b = THREE.MathUtils.lerp(b, colorScratch.b, waterMask * 0.88);
      }

      vertexColors[i * 3] = r;
      vertexColors[i * 3 + 1] = g;
      vertexColors[i * 3 + 2] = b;
    }
    terrainGeo.setAttribute(
      "color",
      new THREE.BufferAttribute(vertexColors, 3)
    );

    const terrainMesh = new THREE.Mesh(terrainGeo, mats.terrain);
    terrainMesh.name = "village-island-surface";
    terrainMesh.castShadow = true;
    terrainMesh.receiveShadow = true;
    terrainGroup.add(terrainMesh);

    // Continuous shimmering water plane.
    const waterGeo = new THREE.PlaneGeometry(
      size * TILE_SIZE * 1.02,
      size * TILE_SIZE * 1.02,
      size * 2,
      size * 2
    );
    waterGeo.rotateX(-Math.PI / 2);
    geometryOwner.set(waterGeo, "owned");
    const waterMesh = addMesh(terrainGroup, waterGeo, waterPlaneMaterial, {
      position: [0, WATER_PLANE_Y, 0],
      outline: false,
      castShadow: false,
      receiveShadow: true,
    });
    waterMesh.name = "village-water-plane";
    waterMesh.renderOrder = 1;

    // --- Organic shoreline dressing: foam, boulders, reeds ----
    const cardinals: ReadonlyArray<readonly [number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    const kindAt = (x: number, z: number): string | undefined =>
      x >= 0 && z >= 0 && x < size && z < size
        ? state.terrain[z]?.[x]?.kind
        : undefined;
    const occupiedNear = (x: number, z: number, radius: number): boolean => {
      for (let dz = -radius; dz <= radius; dz += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          if ((state.heights.get(`${x + dx},${z + dz}`) ?? 0) > 0) return true;
        }
      }
      return false;
    };
    // Interior brook water is flanked by banks on opposing sides, while open
    // coastal water only meets land on one side.
    const isBrookWaterCell = (x: number, z: number): boolean => {
      if (kindAt(x, z) !== "water") return false;
      const landOnSide = (dirX: number, dirZ: number): boolean => {
        for (let step = 1; step <= 2; step += 1) {
          for (let lateral = -1; lateral <= 1; lateral += 1) {
            const sampleX = x + dirX * step + (dirZ !== 0 ? lateral : 0);
            const sampleZ = z + dirZ * step + (dirX !== 0 ? lateral : 0);
            const kind = kindAt(sampleX, sampleZ);
            if (kind !== undefined && kind !== "water") return true;
          }
        }
        return false;
      };
      return (
        (landOnSide(-1, 0) && landOnSide(1, 0)) ||
        (landOnSide(0, -1) && landOnSide(0, 1))
      );
    };

    const hasBrookWaterNear = (x: number, z: number, radius: number): boolean => {
      for (let dz = -radius; dz <= radius; dz += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          if (isBrookWaterCell(x + dx, z + dz)) return true;
        }
      }
      return false;
    };

    const flowAngleCache = new Map<string, number>();
    /** Local brook-flow angle (world XZ) from nearby water-cell covariance. */
    const brookFlowAngle = (x: number, z: number): number => {
      const key = `${x},${z}`;
      const cached = flowAngleCache.get(key);
      if (cached !== undefined) return cached;
      let sumX = 0;
      let sumZ = 0;
      let sumXX = 0;
      let sumZZ = 0;
      let sumXZ = 0;
      let samples = 0;
      for (let dz = -2; dz <= 2; dz += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          if (dx === 0 && dz === 0) continue;
          if (!isBrookWaterCell(x + dx, z + dz)) continue;
          sumX += dx;
          sumZ += dz;
          sumXX += dx * dx;
          sumZZ += dz * dz;
          sumXZ += dx * dz;
          samples += 1;
        }
      }
      if (samples === 0) {
        flowAngleCache.set(key, Math.PI / 2);
        return Math.PI / 2;
      }
      const meanX = sumX / samples;
      const meanZ = sumZ / samples;
      const covXX = sumXX / samples - meanX * meanX;
      const covZZ = sumZZ / samples - meanZ * meanZ;
      const covXZ = sumXZ / samples - meanX * meanZ;
      const angle = 0.5 * Math.atan2(2 * covXZ, covXX - covZZ);
      flowAngleCache.set(key, angle);
      return angle;
    };

    const terrainSwayers: SwayEntry[] = [];
    const brookCurrents: BrookCurrentEntry[] = [];
    const addSway = (
      object: THREE.Object3D,
      phase: number,
      speed: number,
      amount: number
    ): void => {
      terrainSwayers.push({
        object,
        phase,
        speed,
        amount,
        baseX: object.rotation.x,
        baseZ: object.rotation.z,
      });
    };

    // Painterly brook currents, soft bank-edge foam, river stones and reeds.
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        if (kindAt(x, z) !== "water") continue;
        const waterPoint = gridPoint(x, z, size, 0);
        const rand = cellRand(x, z, state.seed, 0x101);

        // Delicate elongated cream-white current streaks following the brook.
        if (isBrookWaterCell(x, z)) {
          const flowAngle = brookFlowAngle(x, z);
          const flowX = Math.cos(flowAngle);
          const flowZ = Math.sin(flowAngle);
          const crossX = -flowZ;
          const crossZ = flowX;
          const streakCount =
            rand() < 0.42 ? (rand() < 0.18 ? 2 : 1) : 0;
          for (let i = 0; i < streakCount; i += 1) {
            const lateral = (rand() - 0.5) * 0.42;
            const advance = (rand() - 0.5) * 0.5;
            const streakAngle = flowAngle + (rand() - 0.5) * 0.1;
            const streakX =
              waterPoint.x + flowX * advance + crossX * lateral;
            const streakZ =
              waterPoint.z + flowZ * advance + crossZ * lateral;
            const halfLength = 0.14 + rand() * 0.22;
            const halfWidth = 0.014 + rand() * 0.012;
            const streak = addMesh(
              terrainGroup,
              foamStreakGeo,
              mats.current,
              {
                position: [streakX, WATER_PLANE_Y + 0.016 + i * 0.002, streakZ],
                rotation: [0, -streakAngle, 0],
                scale: [halfLength, 1, halfWidth],
                outline: false,
                castShadow: false,
                receiveShadow: false,
              }
            );
            streak.renderOrder = 2;
            brookCurrents.push({
              object: streak,
              originX: streakX,
              originZ: streakZ,
              flowX,
              flowZ,
              phase: hashCell(x, z, state.seed, 0x111 + i * 17),
              speed:
                0.16 + hashCell(x, z, state.seed, 0x112 + i * 17) * 0.12,
              span:
                0.32 + hashCell(x, z, state.seed, 0x113 + i * 17) * 0.22,
              baseScaleX: halfLength,
              baseScaleZ: halfWidth,
            });
          }
        }

        const bankNeighbors: Array<readonly [number, number]> = [];
        for (const dir of cardinals) {
          if (kindAt(x + dir[0], z + dir[1]) === "bank") bankNeighbors.push(dir);
        }
        if (bankNeighbors.length === 0) continue;
        const bankDir = bankNeighbors[Math.floor(rand() * bankNeighbors.length)]!;
        const tangentX = -bankDir[1];
        const tangentZ = bankDir[0];

        // Soft elongated cream foam hugging the bank edge.
        if (rand() < 0.7) {
          const along = (rand() - 0.5) * 0.42;
          const foamX =
            waterPoint.x + bankDir[0] * 0.42 + tangentX * along;
          const foamZ =
            waterPoint.z + bankDir[1] * 0.42 + tangentZ * along;
          const tangentAngle = Math.atan2(tangentZ, tangentX);
          const bankFoam = addMesh(terrainGroup, foamStreakGeo, mats.foam, {
            position: [foamX, WATER_PLANE_Y + 0.02, foamZ],
            rotation: [0, -tangentAngle, 0],
            scale: [0.13 + rand() * 0.15, 1, 0.022 + rand() * 0.02],
            outline: false,
            castShadow: false,
            receiveShadow: false,
          });
          bankFoam.renderOrder = 2;
          if (rand() < 0.36) {
            const second = addMesh(terrainGroup, foamStreakGeo, mats.foam, {
              position: [
                waterPoint.x + bankDir[0] * 0.54 + tangentX * (along + 0.08),
                WATER_PLANE_Y + 0.015,
                waterPoint.z + bankDir[1] * 0.54 + tangentZ * (along + 0.08),
              ],
              rotation: [0, -tangentAngle, 0],
              scale: [0.08 + rand() * 0.09, 1, 0.016 + rand() * 0.014],
              outline: false,
              castShadow: false,
              receiveShadow: false,
            });
            second.renderOrder = 2;
          }
        }

        // Smooth river stone breaking the surface near the brook edge.
        if (rand() < 0.08) {
          const along = (rand() - 0.5) * 0.5;
          const stoneX =
            waterPoint.x + bankDir[0] * 0.32 + tangentX * along;
          const stoneZ =
            waterPoint.z + bankDir[1] * 0.32 + tangentZ * along;
          const sx = 0.04 + rand() * 0.045;
          const sy = 0.026 + rand() * 0.026;
          const sz = 0.04 + rand() * 0.04;
          const stoneRoll = rand();
          const stoneMat =
            stoneRoll < 0.35
              ? mats.mossRock
              : stoneRoll < 0.7
                ? mats.stoneDark
                : mats.stone;
          addMesh(terrainGroup, rockGeo, stoneMat, {
            position: [stoneX, WATER_PLANE_Y - 0.006, stoneZ],
            rotation: [0, rand() * Math.PI * 2, 0],
            scale: [sx, sy, sz],
            outline: false,
            castShadow: false,
          });
        }

        // Delicate reed / cattail tuft in the shallows.
        if (rand() < 0.13) {
          const along = (rand() - 0.5) * 0.44;
          const tuftX = waterPoint.x + bankDir[0] * 0.35 + tangentX * along;
          const tuftZ = waterPoint.z + bankDir[1] * 0.35 + tangentZ * along;
          const tuft = new THREE.Group();
          tuft.position.set(tuftX, WATER_PLANE_Y - 0.015, tuftZ);
          const stemCount = 4 + Math.floor(rand() * 4);
          for (let i = 0; i < stemCount; i += 1) {
            const lx = (rand() - 0.5) * 0.17;
            const lz = (rand() - 0.5) * 0.17;
            const h = 0.22 + rand() * 0.24;
            const leanX = (rand() - 0.5) * 0.18;
            const leanZ = (rand() - 0.5) * 0.18;
            addMesh(tuft, reedGeo, mats.stem, {
              position: [lx, h / 2, lz],
              rotation: [leanX, 0, leanZ],
              scale: [1, h, 1],
              outline: false,
              castShadow: false,
            });
            if (rand() < 0.45) {
              addMesh(tuft, cattailGeo, mats.cattail, {
                position: [lx, h - 0.015, lz],
                rotation: [leanX, 0, leanZ],
                outline: false,
                castShadow: false,
              });
            }
          }
          terrainGroup.add(tuft);
          addSway(
            tuft,
            rand() * Math.PI * 2,
            1.4 + rand() * 0.7,
            0.06 + rand() * 0.05
          );
        }
      }
    }

    // Painterly cream-white sea-foam / wave strokes curling around rocky
    // outcrops, cliff bases and shorelines.
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        if (kindAt(x, z) !== "water") continue;
        const waterPoint = gridPoint(x, z, size, 0);
        for (let dirIndex = 0; dirIndex < cardinals.length; dirIndex += 1) {
          const dir = cardinals[dirIndex]!;
          const neighborKind = kindAt(x + dir[0], z + dir[1]);
          if (!neighborKind || neighborKind === "water") continue;
          const rand = cellRand(x, z, state.seed, 0x202 + dirIndex * 17);
          const isCliffBase = neighborKind === "hill";
          const tangentX = -dir[1];
          const tangentZ = dir[0];
          const tangentAngle = Math.atan2(tangentZ, tangentX);
          const strokeCount = isCliffBase
            ? 3
            : neighborKind === "bank"
              ? 1
              : 2;
          for (let i = 0; i < strokeCount; i += 1) {
            const along = (rand() - 0.5) * 0.58;
            const outward = 0.43 + rand() * 0.12 + i * 0.035;
            const foam = addMesh(
              terrainGroup,
              foamStreakGeo,
              isCliffBase && i === 0 ? mats.current : mats.foam,
              {
                position: [
                  waterPoint.x + dir[0] * outward + tangentX * along,
                  WATER_PLANE_Y + 0.014 + i * 0.002,
                  waterPoint.z + dir[1] * outward + tangentZ * along,
                ],
                rotation: [0, -tangentAngle + (rand() - 0.5) * 0.2, 0],
                scale: [
                  (isCliffBase ? 0.17 : 0.12) + rand() * 0.16 + i * 0.025,
                  1,
                  0.018 + rand() * 0.018,
                ],
                outline: false,
                castShadow: false,
                receiveShadow: false,
              }
            );
            foam.renderOrder = 2;
          }
          // Weathered rocky outcrop breaking the water at the cliff foot.
          if (isCliffBase && rand() < 0.34) {
            const along = (rand() - 0.5) * 0.5;
            const rockX =
              waterPoint.x + dir[0] * (0.32 + rand() * 0.1) + tangentX * along;
            const rockZ =
              waterPoint.z + dir[1] * (0.32 + rand() * 0.1) + tangentZ * along;
            const sx = 0.05 + rand() * 0.06;
            const sy = 0.03 + rand() * 0.04;
            const sz = 0.05 + rand() * 0.055;
            addMesh(
              terrainGroup,
              rockGeo,
              rand() < 0.55 ? mats.mossRock : mats.stoneDark,
              {
                position: [rockX, WATER_PLANE_Y + sy * 0.35, rockZ],
                rotation: [0, rand() * Math.PI * 2, 0],
                scale: [sx, sy, sz],
                outline: false,
                castShadow: false,
              }
            );
          }
        }
      }
    }

    // Rounded mossy boulders tucked along bank edges.
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        if (kindAt(x, z) !== "bank") continue;
        const waterNeighbors: Array<readonly [number, number]> = [];
        for (const dir of cardinals) {
          if (kindAt(x + dir[0], z + dir[1]) === "water") {
            waterNeighbors.push(dir);
          }
        }
        if (waterNeighbors.length === 0) continue;
        const rand = cellRand(x, z, state.seed, 0x303);
        if (rand() > 0.44) continue;
        const bankPoint = gridPoint(x, z, size, 0);
        const dir =
          waterNeighbors[Math.floor(rand() * waterNeighbors.length)]!;
        const tangentX = -dir[1];
        const tangentZ = dir[0];
        const boulderCount = 1 + Math.floor(rand() * 3);
        for (let i = 0; i < boulderCount; i += 1) {
          const along = (rand() - 0.5) * 0.58;
          const inward = 0.28 + rand() * 0.17;
          const bx =
            bankPoint.x + dir[0] * inward + tangentX * along;
          const bz =
            bankPoint.z + dir[1] * inward + tangentZ * along;
          const sx = 0.07 + rand() * 0.075;
          const sy = 0.05 + rand() * 0.05;
          const sz = 0.06 + rand() * 0.075;
          const roll = rand();
          const rockMat =
            roll < 0.38
              ? mats.mossRock
              : roll < 0.72
                ? mats.stoneDark
                : mats.stone;
          const bx0 = bx;
          const bz0 = bz;
          addMesh(terrainGroup, rockGeo, rockMat, {
            position: [bx0, BANK_CELL_HEIGHT + sy * 0.55, bz0],
            rotation: [0, rand() * Math.PI * 2, 0],
            scale: [sx, sy, sz],
            outline: false,
          });
          // Soft pale foam lapping around the boulder base.
          if (rand() < 0.56) {
            const tangentAngle = Math.atan2(tangentZ, tangentX);
            const boulderFoam = addMesh(
              terrainGroup,
              foamStreakGeo,
              mats.foam,
              {
                position: [
                  bx0 + dir[0] * 0.015 + tangentX * ((rand() - 0.5) * 0.05),
                  WATER_PLANE_Y + 0.018,
                  bz0 + dir[1] * 0.015 + tangentZ * ((rand() - 0.5) * 0.05),
                ],
                rotation: [0, -tangentAngle, 0],
                scale: [
                  sx * 1.55 + rand() * 0.04,
                  1,
                  sz * 0.8 + rand() * 0.02,
                ],
                outline: false,
                castShadow: false,
                receiveShadow: false,
              }
            );
            boulderFoam.renderOrder = 2;
          }
          if (rand() < 0.42) {
            addMesh(terrainGroup, bushSphere, mats.brushGreen, {
              position: [bx0, BANK_CELL_HEIGHT + sy * 1.05, bz0],
              rotation: [0, rand() * Math.PI, 0],
              scale: [sx * 0.62, sy * 0.28, sz * 0.62],
              outline: false,
              castShadow: false,
            });
          }
        }
      }
    }

    // --- Lush multi-species woodland framing the open central glade --------
    const worldTrees = (state as VillageWorldStateWithTrees).trees;
    const hasPlantedNear = (x: number, z: number, radius: number): boolean => {
      if (!worldTrees || worldTrees.size === 0) return false;
      for (let dz = -radius; dz <= radius; dz += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          if (worldTrees.has(`${x + dx},${z + dz}`)) return true;
        }
      }
      return false;
    };

    const center = (size - 1) / 2;
    const gladeRadius = 4.5;
    const forestPhase = hashCell(0, 0, state.seed, 0x400) * Math.PI * 2;

    type WildSpecies = "oak" | "pine" | "willow" | "shrub";
    interface WildCandidate {
      x: number;
      z: number;
      kind: TerrainKind;
      nearWater: boolean;
      baseScore: number;
      species: WildSpecies;
      speciesScore: number;
      probability: number;
      presenceRoll: number;
    }

    const speciesOrder: WildSpecies[] = ["oak", "pine", "willow", "shrub"];
    const speciesSalt: Record<WildSpecies, number> = {
      oak: 0x411,
      pine: 0x422,
      willow: 0x433,
      shrub: 0x444,
    };
    const speciesBonus = (
      species: WildSpecies,
      candidate: { nearWater: boolean; kind: TerrainKind }
    ): number => {
      if (species === "willow") return candidate.nearWater ? 1.9 : -2.8;
      if (species === "shrub") {
        return candidate.nearWater
          ? 1.0
          : candidate.kind === "meadow"
            ? 0.85
            : -0.1;
      }
      if (species === "pine") return candidate.kind === "hill" ? 1.25 : -0.35;
      return candidate.kind === "meadow" ? 0.55 : 0.35;
    };

    // Every wild tree/shrub is decided locally from its own cell hash plus
    // immediate terrain/occupancy checks, so painting one tile never reshuffles
    // the rest of the island's woodland.
    const wildCandidateMap = new Map<string, WildCandidate>();
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const cell = state.terrain[z]?.[x];
        if (!cell) continue;
        if (cell.kind !== "hill" && cell.kind !== "meadow") continue;
        const centerDist = Math.hypot(x - center, z - center);
        if (centerDist <= gladeRadius) continue;
        if (occupiedNear(x, z, 2)) continue;
        if (hasPlantedNear(x, z, 1)) continue;
        const nearWater = hasBrookWaterNear(x, z, 2);
        // Coherent copse noise clusters trees on hill crowns and brook bends.
        const cluster =
          Math.sin(x * 0.53 + z * 0.41 + forestPhase) * 0.5 +
          Math.sin(x * 0.29 - z * 0.64 + forestPhase * 1.7) * 0.32;
        const outerFrame = Math.max(0, centerDist - 5.2) * 0.2;
        const jitter = hashCell(x, z, state.seed, 0x401);
        const baseScore =
          (cell.kind === "hill" ? 0.55 : 0) +
          (nearWater ? 0.35 : 0) +
          cluster * 0.85 +
          outerFrame +
          jitter * 0.55;
        let species: WildSpecies = "oak";
        let speciesScore = Number.NEGATIVE_INFINITY;
        for (const candidateSpecies of speciesOrder) {
          const score =
            baseScore +
            speciesBonus(candidateSpecies, { nearWater, kind: cell.kind }) +
            hashCell(x, z, state.seed, speciesSalt[candidateSpecies]) * 0.45;
          if (score > speciesScore) {
            speciesScore = score;
            species = candidateSpecies;
          }
        }
        // Local density threshold: copses, hilltops, brook bends and outer
        // framing fill in more densely, while open glade edges stay sparse.
        const probability = THREE.MathUtils.clamp(
          (baseScore - 0.15) * 0.42,
          0,
          0.9
        );
        const presenceRoll = hashCell(x, z, state.seed, 0x402);
        wildCandidateMap.set(`${x},${z}`, {
          x,
          z,
          kind: cell.kind,
          nearWater,
          baseScore,
          species,
          speciesScore,
          probability,
          presenceRoll,
        });
      }
    }

    // Resolve neighbouring selections locally by deterministic priority so
    // wild trees never overlap or clump, without any island-wide ranking.
    const placedWild: Array<{
      species: WildSpecies;
      x: number;
      z: number;
    }> = [];
    for (const candidate of wildCandidateMap.values()) {
      if (candidate.presenceRoll >= candidate.probability) continue;
      let blocked = false;
      for (let dz = -1; dz <= 1 && !blocked; dz += 1) {
        for (let dx = -1; dx <= 1 && !blocked; dx += 1) {
          if (dx === 0 && dz === 0) continue;
          const neighbor = wildCandidateMap.get(
            `${candidate.x + dx},${candidate.z + dz}`
          );
          if (!neighbor) continue;
          if (neighbor.presenceRoll >= neighbor.probability) continue;
          const neighborHigher =
            neighbor.speciesScore > candidate.speciesScore ||
            (neighbor.speciesScore === candidate.speciesScore &&
              (neighbor.x < candidate.x ||
                (neighbor.x === candidate.x && neighbor.z < candidate.z)));
          if (neighborHigher) blocked = true;
        }
      }
      if (blocked) continue;
      placedWild.push({
        species: candidate.species,
        x: candidate.x,
        z: candidate.z,
      });
    }
    placedWild.sort((a, b) => a.x - b.x || a.z - b.z);

    for (const item of placedWild) {
      const [px, , pz] = gridToWorld(item.x, item.z, size, 0);
      const py = sampleTerrainHeight(state, item.x, item.z);
      const propRand = cellRand(item.x, item.z, state.seed, 0x501);
      const swayRand = cellRand(item.x, item.z, state.seed, 0x502);
      if (item.species === "shrub") {
        // Flowering wild shrub tucked along outer bends.
        const shrub = buildShrub(propRand);
        shrub.position.set(px, py, pz);
        terrainGroup.add(shrub);
        addSway(
          shrub,
          swayRand() * Math.PI * 2,
          1.1 + swayRand() * 0.5,
          0.02 + swayRand() * 0.014
        );
        continue;
      }
      let tree: THREE.Group;
      if (item.species === "willow") {
        // Weeping brook willow.
        tree = buildWillow(propRand);
        addSway(
          tree,
          swayRand() * Math.PI * 2,
          0.85 + swayRand() * 0.25,
          0.035 + swayRand() * 0.012
        );
      } else if (item.species === "pine") {
        // Tapered hilltop pine.
        tree = buildPine(propRand);
        addSway(
          tree,
          swayRand() * Math.PI * 2,
          0.8 + swayRand() * 0.3,
          0.012 + swayRand() * 0.01
        );
      } else {
        // Rounded layered oak in sage / olive washes.
        tree = buildOak(propRand);
        addSway(
          tree,
          swayRand() * Math.PI * 2,
          0.7 + swayRand() * 0.3,
          0.018 + swayRand() * 0.012
        );
      }
      tree.position.set(px, py, pz);
      terrainGroup.add(tree);
    }

    // --- Player-planted trees from the painted world state -----------------
    if (worldTrees && worldTrees.size > 0) {
      const plantedKeys = [...worldTrees].sort();
      for (const key of plantedKeys) {
        const [xPart, zPart] = key.split(",");
        const treeX = Number(xPart);
        const treeZ = Number(zPart);
        if (!Number.isInteger(treeX) || !Number.isInteger(treeZ)) continue;
        if (treeX < 0 || treeZ < 0 || treeX >= size || treeZ >= size) continue;
        const cell = state.terrain[treeZ]?.[treeX];
        if (!cell) continue;
        const [px, , pz] = gridToWorld(treeX, treeZ, size, 0);
        const py =
          cell.kind === "water"
            ? 0
            : sampleTerrainHeight(state, treeX, treeZ);
        const propRand = cellRand(treeX, treeZ, state.seed, 0x601);
        const swayRand = cellRand(treeX, treeZ, state.seed, 0x602);
        const plantSpeciesRoll = hashCell(treeX, treeZ, state.seed, 0x603);
        const tree =
          plantSpeciesRoll < 0.5 ? buildOak(propRand) : buildPine(propRand);
        tree.position.set(px, py, pz);
        terrainGroup.add(tree);
        addSway(
          tree,
          swayRand() * Math.PI * 2,
          0.7 + swayRand() * 0.3,
          0.018 + swayRand() * 0.012
        );
      }
    }

    return {
      group: terrainGroup,
      waterMesh,
      swayers: terrainSwayers,
      currents: brookCurrents,
    };
  };

  // --- Path / garden builders ---------------------------------------------
  const buildPathCell = (
    path: PathCell,
    size: number,
    seed: number,
    surfaceY: number
  ): THREE.Group => {
    const pathGroup = new THREE.Group();
    const [wx, , wz] = gridToWorld(path.x, path.z, size, 0);
    pathGroup.position.set(wx, surfaceY, wz);
    const rand = mulberry32(
      ((seed * 73856093) ^ (path.x * 19349663) ^ (path.z * 83492791)) >>> 0
    );
    const cobbleMats = [mats.cobbleA, mats.cobbleB, mats.cobbleC];
    const isBridge = path.isBridge;
    const count = isBridge ? 2 : 4;
    for (let i = 0; i < count; i += 1) {
      const angle = rand() * Math.PI * 2;
      const radius = isBridge ? 0.28 * rand() : 0.14 + rand() * 0.25;
      const sx = isBridge ? 0.09 : 0.24 + rand() * 0.16;
      const sz = isBridge ? 0.09 : 0.2 + rand() * 0.14;
      addMesh(pathGroup, cobbleGeo, cobbleMats[i % cobbleMats.length]!, {
        position: [
          Math.cos(angle) * radius,
          isBridge ? 0.055 : 0.012,
          Math.sin(angle) * radius,
        ],
        rotation: [0, rand() * Math.PI, 0],
        scale: [sx, isBridge ? 0.05 : 0.055, sz],
        outline: false,
        castShadow: false,
      });
    }
    return pathGroup;
  };

  const buildGarden = (
    garden: ResolvedGarden,
    size: number,
    surfaceY: number
  ): THREE.Group => {
    const gardenGroup = new THREE.Group();
    const [wx, , wz] = gridToWorld(garden.x, garden.z, size, 0);
    gardenGroup.position.set(wx, surfaceY + 0.005, wz);
    const rand = mulberry32(garden.seed >>> 0);
    const flowerMats = [
      mats.flowerPink,
      mats.flowerButter,
      mats.flowerLilac,
      mats.flowerCream,
    ];

    // Soft organic green base tuft.
    addMesh(gardenGroup, canopyGeos[1]!, mats.brushGreen, {
      position: [0, 0.03, 0],
      rotation: [0, rand() * Math.PI * 2, 0],
      scale: [0.3, 0.075, 0.3],
      outline: false,
      castShadow: false,
    });

    // Two tilled earthy beds: cabbages on the left, carrots on the right.
    const bedSeed = garden.seed >>> 0;
    for (const side of [-1, 1] as const) {
      makeBox(
        gardenGroup,
        0.235,
        0.05,
        0.44,
        mats.soil,
        side * 0.155,
        0.028,
        0,
        {
          outline: true,
          batter: 0.18,
          belly: 0.07,
          amplitude: 0.018,
          lockBottom: true,
          rotation: [0, side * 0.025, side * 0.018],
          seed: (bedSeed + 31 + side * 7) >>> 0,
        }
      );
      // A darker hand-raked furrow down the middle of each bed.
      makeBox(
        gardenGroup,
        0.05,
        0.022,
        0.33,
        mats.stoneDark,
        side * 0.155 + side * 0.02,
        0.058,
        0,
        {
          outline: false,
          batter: 0.15,
          belly: 0.05,
          amplitude: 0.01,
          rotation: [0, side * 0.02, 0],
          seed: (bedSeed + 47 + side * 11) >>> 0,
        }
      );
    }

    // Plump sage-green cabbage heads nestled into the left bed.
    const cabbageZ = [-0.135, 0.005, 0.14];
    for (let i = 0; i < cabbageZ.length; i += 1) {
      const x = -0.155 + (rand() - 0.5) * 0.035;
      const z = cabbageZ[i]! + (rand() - 0.5) * 0.03;
      // Outer wrapper leaves.
      addMesh(gardenGroup, cabbageGeo, mats.cabbage, {
        position: [x - 0.012, 0.072, z],
        rotation: [0, rand() * Math.PI * 2, 0],
        scale: [0.083, 0.045, 0.078],
        outline: false,
        castShadow: false,
      });
      // Plump sage head.
      addMesh(gardenGroup, cabbageGeo, mats.cabbage, {
        position: [x, 0.098 + rand() * 0.008, z],
        rotation: [rand() * 0.4 - 0.2, rand() * Math.PI * 2, rand() * 0.4 - 0.2],
        scale: [0.065, 0.058, 0.062],
        outline: false,
        castShadow: false,
      });
    }

    // Carrot tops (tufted greens over terracotta shoulders) in the right bed.
    const carrotZ = [-0.155, -0.055, 0.05, 0.15];
    for (let i = 0; i < carrotZ.length; i += 1) {
      const x = 0.155 + (rand() - 0.5) * 0.045;
      const z = carrotZ[i]! + (rand() - 0.5) * 0.025;
      addMesh(gardenGroup, carrotGeo, mats.carrot, {
        position: [x, 0.085, z],
        rotation: [
          (rand() - 0.5) * 0.35,
          rand() * Math.PI * 2,
          (rand() - 0.5) * 0.35,
        ],
        scale: [0.95, 0.72 + rand() * 0.2, 0.95],
        outline: false,
        castShadow: false,
      });
      for (let leaf = 0; leaf < 3; leaf += 1) {
        const leafAngle = (leaf / 3) * Math.PI * 2 + rand() * 0.6;
        addMesh(
          gardenGroup,
          carrotTopGeo,
          leaf % 2 === 0 ? mats.cabbage : mats.stem,
          {
            position: [
              x + Math.cos(leafAngle) * 0.015,
              0.145 + leaf * 0.004,
              z + Math.sin(leafAngle) * 0.015,
            ],
            rotation: [
              Math.sin(leafAngle) * 0.42,
              0,
              -Math.cos(leafAngle) * 0.42,
            ],
            scale: [0.85, 0.75 + rand() * 0.35, 0.85],
            outline: false,
            castShadow: false,
          }
        );
      }
    }

    // Wildflowers fringing the beds.
    const flowerCount = 6;
    for (let i = 0; i < flowerCount; i += 1) {
      const angle = (i / flowerCount) * Math.PI * 2 + rand() * 0.5;
      const radius = 0.26 + rand() * 0.1;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const height = 0.75 + rand() * 0.5;
      addMesh(gardenGroup, stemGeo, mats.stem, {
        position: [x, 0.08 * height, z],
        scale: [1, height, 1],
        rotation: [(rand() - 0.5) * 0.18, 0, (rand() - 0.5) * 0.18],
        outline: false,
        castShadow: false,
      });
      const flowerMat = flowerMats[i % flowerMats.length]!;
      addMesh(gardenGroup, flowerGeo, flowerMat, {
        position: [x, 0.165 * height, z],
        scale: 0.8 + rand() * 0.45,
        outline: false,
        castShadow: false,
      });
      // Leafy blob.
      addMesh(gardenGroup, canopyGeos[2]!, mats.brushGreen, {
        position: [x * 0.86, 0.03, z * 0.86],
        scale: [0.07, 0.032, 0.05],
        rotation: [0, angle, 0],
        outline: false,
        castShadow: false,
      });
    }
    return gardenGroup;
  };

  // --- Layer state ---------------------------------------------------------
  let currentTerrainSignature: string | null = null;
  let terrainBuild: TerrainBuild | null = null;

  const buildingEntries = new Map<string, BuildingEntry>();
  const gardenEntries = new Map<string, PopEntry>();
  const pathEntries = new Map<string, THREE.Group>();

  let glowAmount = 0;
  const windowDay = new THREE.Color("#e9d7b4");
  const windowDusk = new THREE.Color("#ffd479");

  const sync = (world: VillageWorldState, plan: VillagePlan): void => {
    const size = world.size;
    const seed = world.seed;

    // Rebuild terrain when the seed, terrain cells, or planted trees change.
    const nextTerrainSignature = terrainSignature(world);
    if (
      currentTerrainSignature !== nextTerrainSignature ||
      !terrainBuild
    ) {
      if (terrainBuild) {
        terrainRoot.remove(terrainBuild.group);
        disposeOwnedGeometries(terrainBuild.group);
      }
      terrainBuild = buildTerrain(world);
      terrainRoot.add(terrainBuild.group);
      currentTerrainSignature = nextTerrainSignature;
    }

    // --- Paths -------------------------------------------------------------
    const wantedPaths = new Set<string>();
    for (const path of plan.paths) {
      wantedPaths.add(`${seed}:${path.x}:${path.z}`);
    }
    for (const [key, pathGroup] of pathEntries) {
      if (!wantedPaths.has(key)) {
        disposeOwnedGeometries(pathGroup);
        pathsRoot.remove(pathGroup);
        pathEntries.delete(key);
      }
    }
    for (const path of plan.paths) {
      const key = `${seed}:${path.x}:${path.z}`;
      const surfaceY = structureHeightAt(world, path.x, path.z);
      const existing = pathEntries.get(key);
      if (existing) {
        existing.position.y = surfaceY;
        continue;
      }
      const pathGroup = buildPathCell(path, size, seed, surfaceY);
      pathsRoot.add(pathGroup);
      pathEntries.set(key, pathGroup);
    }

    // --- Gardens -----------------------------------------------------------
    const wantedGardens = new Set<string>();
    for (const garden of plan.gardens) {
      wantedGardens.add(`${seed}:${garden.x}:${garden.z}`);
    }
    for (const [key, entry] of gardenEntries) {
      if (!wantedGardens.has(key)) {
        gardensRoot.remove(entry.group);
        disposeOwnedGeometries(entry.group);
        gardenEntries.delete(key);
      }
    }
    for (const garden of plan.gardens) {
      const key = `${seed}:${garden.x}:${garden.z}`;
      const [wx, , wz] = gridToWorld(garden.x, garden.z, size, 0);
      const surfaceY = structureHeightAt(world, garden.x, garden.z);
      const existing = gardenEntries.get(key);
      if (existing) {
        existing.group.position.set(wx, surfaceY + 0.005, wz);
        continue;
      }
      const gardenGroup = buildGarden(garden, size, surfaceY);
      gardenGroup.scale.setScalar(0.001);
      gardensRoot.add(gardenGroup);
      gardenEntries.set(key, { group: gardenGroup, age: 0 });
    }

    // --- Buildings ---------------------------------------------------------
    const wantedBuildings = new Set<string>();
    for (const building of plan.buildings) {
      wantedBuildings.add(`${seed}:${building.id}`);
    }
    for (const [key, entry] of buildingEntries) {
      if (!wantedBuildings.has(key)) {
        buildingsRoot.remove(entry.group);
        if (entry.heroCottage) {
          entry.heroCottage.dispose();
        } else {
          disposeOwnedGeometries(entry.group);
        }
        buildingEntries.delete(key);
      }
    }
    for (const building of plan.buildings) {
      const key = `${seed}:${building.id}`;
      const [wx, , wz] = gridToWorld(building.x, building.z, size, 0);
      const wy = structureHeightAt(world, building.x, building.z);
      const rotationY = Math.PI / 2 - building.facing;
      const existing = buildingEntries.get(key);
      if (existing) {
        existing.group.position.set(wx, wy, wz);
        existing.group.rotation.y = rotationY;
        continue;
      }
      const built = buildBuilding(building);
      built.group.name = `building-${building.id}`;
      built.group.position.set(wx, wy, wz);
      built.group.rotation.y = rotationY;
      built.group.scale.setScalar(0.001);
      buildingsRoot.add(built.group);
      buildingEntries.set(key, {
        group: built.group,
        age: 0,
        spin: built.spin,
        spinSpeed: built.spinSpeed,
        smoke: built.smoke,
        smokeOrigin: built.smokeOrigin,
        beam: built.beam,
        heroCottage: built.heroCottage,
      });
    }
  };

  const update = (dt: number, elapsed: number, dusk: boolean): void => {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);

    // Window glow eases toward dusk.
    glowAmount +=
      ((dusk ? 1 : 0) - glowAmount) * (1 - Math.exp(-safeDt * 4));
    mats.window.emissiveIntensity = THREE.MathUtils.lerp(
      0.05,
      1.65,
      glowAmount
    );
    mats.window.color.copy(windowDay).lerp(windowDusk, glowAmount);
    heroKit.setDusk(glowAmount);
    mats.lanternGlass.emissiveIntensity = THREE.MathUtils.lerp(
      0.12,
      1.5,
      glowAmount
    );
    mats.beam.opacity = 0.025 + glowAmount * 0.26;

    // Gentle wind sway for trees, shrubs and brook reeds; brook current
    // streaks drift continuously downstream and fade in/out at the wrap.
    if (terrainBuild) {
      for (const sway of terrainBuild.swayers) {
        const swing = Math.sin(elapsed * sway.speed + sway.phase) * sway.amount;
        sway.object.rotation.z = sway.baseZ + swing;
        sway.object.rotation.x =
          sway.baseX +
          Math.sin(elapsed * sway.speed * 0.73 + sway.phase * 1.7) *
            sway.amount *
            0.55;
      }
      for (const current of terrainBuild.currents) {
        const cycle = (elapsed * current.speed + current.phase) % 1;
        const drift = (cycle - 0.5) * current.span;
        const fade = Math.sin(Math.PI * cycle);
        current.object.position.x =
          current.originX + current.flowX * drift;
        current.object.position.z =
          current.originZ + current.flowZ * drift;
        current.object.scale.x = Math.max(
          0.001,
          current.baseScaleX * fade
        );
        current.object.scale.z =
          current.baseScaleZ * (0.45 + 0.55 * fade);
      }
    }

    // Shimmering continuous water plane.
    waterPlaneMaterial.opacity =
      WATER_PLANE_OPACITY + Math.sin(elapsed * 1.6) * 0.035;
    if (terrainBuild?.waterMesh) {
      terrainBuild.waterMesh.position.y =
        WATER_PLANE_Y + Math.sin(elapsed * 1.1) * 0.012;
    }

    // Building pop-in springs + windmill sails.
    for (const entry of buildingEntries.values()) {
      if (entry.age < POP_DURATION) {
        entry.age = Math.min(POP_DURATION, entry.age + safeDt);
        const t = entry.age / POP_DURATION;
        const scale = easeOutBack(t);
        entry.group.scale.setScalar(Math.max(0.001, scale));
      }
      if (entry.spin) {
        entry.spin.rotation.z -= safeDt * entry.spinSpeed;
      }
      // Bakery chimney smoke drift.
      if (entry.smoke && entry.smokeOrigin) {
        const origin = entry.smokeOrigin;
        for (const puff of entry.smoke) {
          const life = (elapsed * 0.22 + puff.phase) % 1;
          const fade = Math.sin(Math.PI * life);
          puff.mesh.position.set(
            origin[0] +
              Math.sin(life * 5 + puff.phase * 6.283) * 0.045 * life,
            origin[1] + life * 0.52,
            origin[2] +
              Math.cos(life * 4 + puff.phase * 6.283) * 0.035 * life
          );
          const puffScale = fade * (0.035 + life * 0.075);
          puff.mesh.scale.setScalar(Math.max(0.0001, puffScale));
        }
      }
      // Lighthouse amber beam sweep.
      if (entry.beam) {
        entry.beam.rotation.y = elapsed * 0.75;
      }
      // Hero cottage inn: curling chimney smoke + window dusk glow.
      if (entry.heroCottage) {
        entry.heroCottage.update(elapsed, glowAmount);
      }
    }

    // Garden pop-in.
    for (const entry of gardenEntries.values()) {
      if (entry.age < POP_DURATION) {
        entry.age = Math.min(POP_DURATION, entry.age + safeDt);
        const t = entry.age / POP_DURATION;
        entry.group.scale.setScalar(Math.max(0.001, easeOutBack(t)));
      }
    }
  };

  const dispose = (): void => {
    for (const entry of buildingEntries.values()) {
      if (entry.heroCottage) {
        entry.heroCottage.dispose();
      } else {
        disposeOwnedGeometries(entry.group);
      }
      buildingsRoot.remove(entry.group);
    }
    buildingEntries.clear();
    for (const entry of gardenEntries.values()) {
      disposeOwnedGeometries(entry.group);
      gardensRoot.remove(entry.group);
    }
    gardenEntries.clear();
    for (const pathGroup of pathEntries.values()) {
      disposeOwnedGeometries(pathGroup);
      pathsRoot.remove(pathGroup);
    }
    pathEntries.clear();
    if (terrainBuild) {
      terrainRoot.remove(terrainBuild.group);
      disposeOwnedGeometries(terrainBuild.group);
      terrainBuild = null;
    }
    currentTerrainSignature = null;
    terrainRoot.clear();
    pathsRoot.clear();
    gardensRoot.clear();
    buildingsRoot.clear();
    group.clear();

    for (const geometry of sharedGeos) geometry.dispose();
    sharedGeos.clear();
    for (const material of materialCache.values()) material.dispose();
    materialCache.clear();
    inkLineMat.dispose();
    textures.dispose();
    heroKit.dispose();
  };

  return { group, sync, update, dispose };
}
