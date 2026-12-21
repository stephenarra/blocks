/**
 * Pure mapping from deterministic `WorldSim` tile state to visual building
 * lifecycle and wear dressing. Simulation outcomes stay in `@blocks/core`;
 * this module only interprets them for the renderer.
 */

import type {
  WorldSimBuildingKind,
  WorldSimState,
  WorldSimTile,
} from "@blocks/core";

import type { BuildingKind } from "./resolve";
import {
  SEASON_OVERGROWTH_BIAS,
  type VillageSeason,
} from "./seasonVisuals";
import type {
  BuildingLifecycleState,
  BuildingWear,
} from "./stateParts";

/** Active sim buildings below this sketchy watercolor strength build up. */
export const SIM_BUILDING_SKETCH_STRENGTH = 0.45;

/** Emergent WorldSim structures that have no dedicated renderer BuildingKind. */
export const SIM_SPECIAL_STRUCTURE_KINDS = [
  "notice_board",
  "town_hall",
  "market",
  "wall",
  "gate",
] as const;

export type SimSpecialStructureKind =
  (typeof SIM_SPECIAL_STRUCTURE_KINDS)[number];

const SIM_SPECIAL_STRUCTURE_KIND_SET: ReadonlySet<WorldSimTile["building"]> =
  new Set<WorldSimTile["building"]>(SIM_SPECIAL_STRUCTURE_KINDS);

/**
 * Maps every `WorldSim` tile structure onto an existing renderer
 * `BuildingKind`. Reusing existing styles keeps every `Record<BuildingKind, …>`
 * table, routine weight, nav rule and visual budget complete without inventing
 * new asset kinds. `null` means the tile has no standing renderable building
 * (empty tile or raided ruin).
 */
export const SIM_BUILDING_RENDER_KIND: Record<
  WorldSimBuildingKind,
  BuildingKind | null
> = {
  cottage: "cottage",
  // The central depot is still realized as a compact house-scale building.
  depot: "cottage",
  // Smallest built style stands in for a timber notice post with pinned slips.
  notice_board: "cottage",
  // Bell-tower gable doubles as the settlement's lantern-lit civic hall.
  town_hall: "chapel",
  // The renderer already has a dedicated striped-awning market style.
  market: "market",
  // Crenellated stone tower reads as the defensive border-wall segment.
  wall: "tower",
  // A reconciled gate is a walkable stone arch/crossing, matching the bridge
  // style and nav's walkable passage contract.
  gate: "bridge",
  ruin: null,
};

/** Returns the existing renderer kind for a sim tile structure, if any. */
export function simBuildingRenderKind(
  building: WorldSimTile["building"]
): BuildingKind | null {
  return building === null ? null : SIM_BUILDING_RENDER_KIND[building];
}

/** True for emergent institution/fortification structures in WorldSim tiles. */
export function isSimSpecialStructure(
  building: WorldSimTile["building"]
): building is SimSpecialStructureKind {
  return SIM_SPECIAL_STRUCTURE_KIND_SET.has(building);
}

const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

function hashUnit(x: number, z: number, seed: number, salt: number): number {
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
  return (h >>> 0) / 4294967296;
}

export type SimBuildingTileView = Pick<
  WorldSimTile,
  "building" | "strength" | "burningUntilElapsed"
>;

/**
 * Maps a sim tile to the renderer's lifecycle state:
 * - raided ruins burn for their short beat, then settle into ruined
 * - sketchy active buildings (< 0.45 strength) show scaffolding/building state
 * - fuller active buildings read as complete
 */
export function tileLifecycleState(
  tile: SimBuildingTileView,
  elapsedSeconds: number
): BuildingLifecycleState {
  if (tile.building === "ruin") {
    return tile.burningUntilElapsed > elapsedSeconds + 1e-6
      ? "burning"
      : "ruined";
  }
  if (tile.building !== null) {
    return tile.strength < SIM_BUILDING_SKETCH_STRENGTH ? "building" : "complete";
  }
  return "complete";
}

interface WearInputs {
  seed: number;
  x: number;
  y: number;
  roadWear: number;
  neighborRoadWear: number;
  fogDepth: number;
  strength: number;
  scorch: number;
  building: WorldSimTile["building"];
  lifecycle: BuildingLifecycleState;
  season: VillageSeason;
}

function deriveWear(input: WearInputs): BuildingWear {
  const hashA = hashUnit(input.x, input.y, input.seed, 0x51a);
  const hashB = hashUnit(input.x, input.y, input.seed, 0x51b);
  const isRuined = input.lifecycle === "ruined";
  const isBuilding = input.lifecycle === "building";
  const isBurning = input.lifecycle === "burning";
  const overgrowthSeason = SEASON_OVERGROWTH_BIAS[input.season] ?? 0.1;
  // Winter dries out moss and wildflower growth; high water keeps banks damp.
  const winterDry = input.season === "winter" ? -0.06 : 0;

  const age = clamp01(
    0.06 +
      hashA * 0.08 +
      clamp01(input.roadWear) * 0.2 +
      clamp01(input.neighborRoadWear) * 0.34 +
      clamp01(input.fogDepth) * 0.3 +
      (isBuilding ? -0.05 : 0) +
      (isRuined ? 0.18 : 0) +
      (isBurning ? 0.12 : 0)
  );

  const overgrowth = clamp01(
    0.03 +
      hashB * 0.08 +
      clamp01(input.fogDepth) * 0.28 +
      clamp01(input.neighborRoadWear) * 0.2 +
      overgrowthSeason +
      winterDry +
      (isRuined ? 0.32 : 0) +
      (isBuilding ? 0.08 : 0)
  );

  const scorch = clamp01(
    clamp01(input.scorch) * 0.92 +
      (isBurning ? 0.18 : 0) +
      (isRuined && input.scorch > 0.2 ? 0.05 : 0)
  );

  return { age, scorch, overgrowth };
}

/** Deterministic wear for a sim-bound building tile (seed-stable per tile). */
export function deriveSimTileWear(
  sim: WorldSimState,
  tileIndex: number,
  lifecycle: BuildingLifecycleState,
  season: VillageSeason = sim.season
): BuildingWear {
  const tile = sim.tiles[tileIndex];
  if (!tile) return { age: 0, scorch: 0, overgrowth: 0 };

  let neighborWearSum = 0;
  let neighborCount = 0;
  const offsets: ReadonlyArray<readonly [number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const [dx, dy] of offsets) {
    const nx = tile.x + dx;
    const ny = tile.y + dy;
    if (nx < 0 || ny < 0 || nx >= sim.width || ny >= sim.height) continue;
    const neighbor = sim.tiles[ny * sim.width + nx];
    if (!neighbor) continue;
    neighborWearSum += clamp01(neighbor.roadWear);
    neighborCount += 1;
  }
  const neighborRoadWear =
    neighborCount > 0 ? neighborWearSum / neighborCount : 0;

  return deriveWear({
    seed: sim.seed,
    x: tile.x,
    y: tile.y,
    roadWear: tile.roadWear,
    neighborRoadWear,
    fogDepth: tile.fogDepth,
    strength: tile.strength,
    scorch: tile.scorch,
    building: tile.building,
    lifecycle,
    season,
  });
}

/**
 * Wear for buildings without a direct sim tile binding (starter hamlet,
 * player-built blocks). Deterministic per cell; road wear and season still
 * gently weather them.
 */
export function deriveDefaultBuildingWear(
  seed: number,
  x: number,
  z: number,
  season: VillageSeason,
  roadWear = 0,
  isBridge = false
): BuildingWear {
  const hashA = hashUnit(x, z, seed, 0x61a);
  const hashB = hashUnit(x, z, seed, 0x61b);
  const overgrowthSeason = SEASON_OVERGROWTH_BIAS[season] ?? 0.1;
  const winterDry = season === "winter" ? -0.05 : 0;
  const wetScale = isBridge ? 0.2 : 1;
  const road = clamp01(roadWear);
  return {
    age: clamp01(
      (0.06 + hashA * 0.1 + road * 0.22) * (isBridge ? 0.55 : 1)
    ),
    scorch: 0,
    overgrowth: clamp01(
      (0.03 +
        hashB * 0.06 +
        overgrowthSeason +
        winterDry +
        road * 0.14) *
        wetScale
    ),
  };
}
