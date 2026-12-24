/**
 * Shared terrain heightfield sampling and grid-to-world coordinate helpers.
 *
 * Used by both the rendered terrain mesh in `buildings.ts` and any entity,
 * overlay, or prop that needs to sit flush on the sculpted village surface.
 */

import * as THREE from "three";

import { mulberry32 } from "./rng";
import {
  resolvePlaceBackdrop,
  villageBackdropSignature,
} from "./villageEnvironment";
import type { TerrainKind, VillageWorldState } from "./world";

export const TILE_SIZE = 1.0;

/** Height step between terrain elevation levels (0 = flat, 1 = hill/cliff). */
const ELEVATION_STEP = 0.45;
/** Terrain heightfield mesh vertices per tile along each axis. */
export const TERRAIN_MESH_SEGMENTS_PER_TILE = 4;

const WATER_CELL_HEIGHT = -0.28;
/** Deterministic ±bed variation so the sunken brook floor undulates (-0.30..-0.26). */
const WATER_BED_VARIATION = 0.02;
const BANK_CELL_HEIGHT = 0.03;
export const MEADOW_CELL_HEIGHT = 0.14;
/** Gentle walkable hills stay low enough to stroll up without climbing gear. */
const GENTLE_HILL_CELL_HEIGHT = 0.42;
/** Steep cliff shelves (classic island height fallback / Cliffside Harbor). */
const CLIFF_CELL_HEIGHT = 1.05;

export interface TerrainShapeProfile {
  hillHeight: number;
  cliffStart: number;
  cliffEnd: number;
  cragScale: number;
}

const CLASSIC_TERRAIN_PROFILE: TerrainShapeProfile = {
  hillHeight: CLIFF_CELL_HEIGHT,
  cliffStart: 0.14,
  cliffEnd: 0.86,
  cragScale: 0.3,
};

export function terrainProfileFor(
  state: VillageWorldState
): TerrainShapeProfile {
  const cliffProfile = resolvePlaceBackdrop(state).cliffProfile;
  if (!cliffProfile) return CLASSIC_TERRAIN_PROFILE;
  return {
    hillHeight: cliffProfile.hillHeight,
    cliffStart: cliffProfile.cliffStart,
    cliffEnd: cliffProfile.cliffEnd,
    cragScale: cliffProfile.cragScale,
  };
}

/** Height of the continuous damp sand lip where land eases into the water. */
const SHORE_LIP_HEIGHT = 0.018;

export const TERRAIN_SAMPLE_RADIUS = 2;
export const TERRAIN_SAMPLE_SIGMA = 0.85;
/** Compact kernel that isolates the crisp water-vs-land shoreline transition. */
const SHORE_SAMPLE_RADIUS = 1.6;
export const SHORE_SAMPLE_RADIUS_SQ = SHORE_SAMPLE_RADIUS * SHORE_SAMPLE_RADIUS;
export const SHORE_SAMPLE_SIGMA = 0.46;
const SHORE_WATER_MASK_MIN = 0.34;
const SHORE_WATER_MASK_MAX = 0.66;

export function terrainPhase(seed: number): number {
  const rand = mulberry32((seed ^ 0x3c6ef372) >>> 0);
  return rand() * Math.PI * 2;
}

/**
 * Gentle deterministic horizontal warp so grid-aligned shorelines read as
 * hand-drawn organic curves instead of square voxel steps.
 */
export function warpHorizontal(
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

export function terrainCellHeight(
  kind: TerrainKind,
  x: number,
  z: number,
  phase: number,
  cliffHeight: number = CLIFF_CELL_HEIGHT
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
        GENTLE_HILL_CELL_HEIGHT +
        Math.sin(x * 1.05 + z * 0.74 + phase) * 0.035 +
        Math.sin(x * 0.48 - z * 1.32 + phase * 1.3) * 0.022
      );
    case "cliff":
      return (
        cliffHeight +
        Math.sin(x * 1.05 + z * 0.74 + phase) * 0.065 +
        Math.sin(x * 0.48 - z * 1.32 + phase * 1.3) * 0.04 +
        Math.sin((x + z) * 1.9 + phase * 0.7) * 0.015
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

export interface TerrainHeightAccumulators {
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

export interface TerrainVertexHeightSample {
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
export function evaluateTerrainVertexHeight(
  accum: TerrainHeightAccumulators,
  vx: number,
  vz: number,
  phase: number,
  profile: TerrainShapeProfile = CLASSIC_TERRAIN_PROFILE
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
  const rawHillFraction =
    accum.landWeightSum > 1e-6 ? accum.hillWeight / accum.landWeightSum : 0;
  // Low-frequency shoulder warp breaks the circular knoll contour so hills
  // never read as a clean dome from any orbit.
  const shoulder =
    Math.sin(vx * 1.18 + vz * 0.72 + phase * 1.6) * 0.07 +
    Math.sin(vx * 0.57 - vz * 1.41 + phase * 2.3) * 0.05;
  const hillFraction = THREE.MathUtils.clamp(
    rawHillFraction +
      shoulder * rawHillFraction * (1 - rawHillFraction) * 1.7,
    0,
    1
  );
  const cliffCurve = THREE.MathUtils.smoothstep(
    hillFraction,
    profile.cliffStart,
    profile.cliffEnd
  );
  const hillAvg =
    accum.hillWeight > 1e-6
      ? accum.hillHeightSum / accum.hillWeight
      : profile.hillHeight;
  const nonHillAvg =
    accum.landNonHillWeight > 1e-6
      ? accum.landNonHillHeightSum / accum.landNonHillWeight
      : hillAvg;
  let landHeight = THREE.MathUtils.lerp(nonHillAvg, hillAvg, cliffCurve);

  if (accum.hillWeight > 1e-6 && accum.weightSum > 1e-6) {
    // Rolling asymmetric plateau under the crest.
    const hillShare = THREE.MathUtils.clamp(
      accum.hillWeight / accum.weightSum,
      0,
      1
    );
    const plateau =
      Math.sin(vx * 1.75 + vz * 0.95 + phase * 1.1) * 0.026 +
      Math.sin(vx * 0.85 - vz * 2.15 - phase * 0.9) * 0.02 +
      Math.sin((vx + vz) * 2.9 + phase * 0.6) * 0.009;
    landHeight += cliffCurve * hillShare * plateau;
  }

  // Deterministic rock-crag facets and long shoulder ridges down the flanks.
  const sideFactor = Math.sin(Math.PI * cliffCurve);
  if (sideFactor > 0.001) {
    const crag =
      Math.sin(vx * 6.7 + vz * 5.3 + phase * 1.9) * 0.55 +
      Math.sin(vx * 12.9 - vz * 9.7 + phase * 2.7) * 0.3 +
      Math.sin((vx + vz) * 19.1 + phase * 0.7) * 0.15;
    const facet = Math.abs(Math.sin(vx * 9.3 - vz * 8.1 + phase * 1.3));
    const ridge =
      Math.sin(vx * 2.15 + vz * 1.35 + phase * 1.3) * 0.55 +
      Math.sin(vx * 0.92 - vz * 2.45 + phase * 2.1) * 0.45;
    landHeight +=
      sideFactor *
      (crag * 0.07 + (facet - 0.5) * 0.03 + ridge * 0.05) *
      profile.cragScale;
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
  // Ease low land down into a continuous damp-sand lip as it approaches the
  // water so banks slope organically into the brook instead of stepping along
  // the terrain grid.
  if (waterMask < 0.999) {
    const shorePull =
      THREE.MathUtils.smoothstep(waterCoverage, 0.02, 0.3) * (1 - waterMask);
    if (shorePull > 0.001) {
      landHeight = THREE.MathUtils.lerp(
        landHeight,
        Math.min(landHeight, SHORE_LIP_HEIGHT),
        shorePull
      );
    }
  }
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
  return sampleTerrainMeshVertexHeightWithPhase(
    state,
    gx,
    gz,
    terrainPhase(state.seed)
  );
}

function sampleTerrainMeshVertexHeightWithPhase(
  state: VillageWorldState,
  gx: number,
  gz: number,
  phase: number
): number {
  const profile = terrainProfileFor(state);
  const size = state.size;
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
      const cellHeight = terrainCellHeight(
        cell.kind,
        x,
        z,
        phase,
        profile.hillHeight
      );
      accum.weightSum += weight;
      if (cell.kind === "hill" || cell.kind === "cliff") {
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
  return evaluateTerrainVertexHeight(accum, vx, vz, phase, profile).height;
}

export interface TerrainHeightField {
  size: number;
  subdivisions: number;
  cols: number;
  phase: number;
  signature: string;
  heights: Float32Array;
  complete: boolean;
}

const TERRAIN_HEIGHT_FIELD_CACHE_LIMIT = 4;
const terrainHeightFields = new Map<string, TerrainHeightField>();

/**
 * Cache key for the sculpted heightfield lattice. Heights depend only on the
 * seed, size and terrain cell kinds (not planted trees or block stacks), so
 * tree toggles and building placements reuse the cached field.
 */
function terrainHeightFieldSignature(state: VillageWorldState): string {
  const size = state.size;
  let signature = `${villageBackdropSignature(resolvePlaceBackdrop(state))}:${state.seed}:${size}:`;
  for (let z = 0; z < size; z += 1) {
    const row = state.terrain[z];
    for (let x = 0; x < size; x += 1) {
      const cell = row?.[x];
      signature += cell ? `${cell.kind}${cell.elevation}` : "-";
    }
  }
  return signature;
}

export function getTerrainHeightField(
  state: VillageWorldState
): TerrainHeightField {
  const signature = terrainHeightFieldSignature(state);
  const cached = terrainHeightFields.get(signature);
  if (cached) {
    // Refresh LRU insertion order.
    terrainHeightFields.delete(signature);
    terrainHeightFields.set(signature, cached);
    return cached;
  }
  const subdivisions = TERRAIN_MESH_SEGMENTS_PER_TILE;
  const cols = state.size * subdivisions + 1;
  const heights = new Float32Array(cols * cols);
  heights.fill(Number.NaN);
  const field: TerrainHeightField = {
    size: state.size,
    subdivisions,
    cols,
    phase: terrainPhase(state.seed),
    signature,
    heights,
    complete: false,
  };
  while (terrainHeightFields.size >= TERRAIN_HEIGHT_FIELD_CACHE_LIMIT) {
    const oldestKey = terrainHeightFields.keys().next().value;
    if (oldestKey === undefined) break;
    terrainHeightFields.delete(oldestKey);
  }
  terrainHeightFields.set(signature, field);
  return field;
}

function terrainHeightFieldVertex(
  field: TerrainHeightField,
  state: VillageWorldState,
  ix: number,
  iz: number
): number {
  const index = iz * field.cols + ix;
  const cached = field.heights[index]!;
  if (cached === cached) return cached;
  const gx = ix / field.subdivisions - 0.5;
  const gz = iz / field.subdivisions - 0.5;
  const height = sampleTerrainMeshVertexHeightWithPhase(
    state,
    gx,
    gz,
    field.phase
  );
  field.heights[index] = height;
  return height;
}

export function sampleTerrainHeightFromField(
  field: TerrainHeightField,
  state: VillageWorldState,
  gx: number,
  gz: number
): number {
  const subdivisions = field.subdivisions;
  const maxIndex = field.size * subdivisions;
  const u = THREE.MathUtils.clamp((gx + 0.5) * subdivisions, 0, maxIndex);
  const v = THREE.MathUtils.clamp((gz + 0.5) * subdivisions, 0, maxIndex);
  const ix = Math.min(Math.floor(u), maxIndex - 1);
  const iz = Math.min(Math.floor(v), maxIndex - 1);
  const tx = u - ix;
  const tz = v - iz;

  // Match Three.js PlaneGeometry's two triangles per quad: (a, b, d) for the
  // lower-left half (tx + tz <= 1) and (b, c, d) for the upper-right half.
  const hA = terrainHeightFieldVertex(field, state, ix, iz);
  const hB = terrainHeightFieldVertex(field, state, ix, iz + 1);
  const hD = terrainHeightFieldVertex(field, state, ix + 1, iz);
  if (tx + tz <= 1) {
    return hA + (hD - hA) * tx + (hB - hA) * tz;
  }
  const hC = terrainHeightFieldVertex(field, state, ix + 1, iz + 1);
  return hC * (tx + tz - 1) + hB * (1 - tx) + hD * (1 - tz);
}

export type TerrainHeightSampler = (gx: number, gz: number) => number;

/**
 * Binds a cached terrain heightfield to a state snapshot once, so loops that
 * place overlays, paint marks, trees or critters pay for the signature lookup
 * only once while sampling thousands of points.
 */
export function createTerrainHeightSampler(
  state: VillageWorldState
): TerrainHeightSampler {
  const field = getTerrainHeightField(state);
  return (gx: number, gz: number) =>
    sampleTerrainHeightFromField(field, state, gx, gz);
}

/**
 * Continuous sculpted terrain height at grid coordinates `(gx, gz)`. The
 * rendered terrain mesh is a PlaneGeometry triangulated on a regular
 * `TERRAIN_MESH_SEGMENTS_PER_TILE` lattice, so we sample the exact same linear
 * triangles from the cached vertex-height field (interpolated across the
 * shared triangles). Critters and footprints therefore sit flush on the
 * visible surface, including hill slopes, cliff crags, and banks.
 */
export function sampleTerrainHeight(
  state: VillageWorldState,
  gx: number,
  gz: number
): number {
  const field = getTerrainHeightField(state);
  return sampleTerrainHeightFromField(field, state, gx, gz);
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
