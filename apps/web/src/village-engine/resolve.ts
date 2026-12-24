/**
 * Pure resolution rules: turn block heights + terrain into a village plan.
 *
 * Building kinds (cottage, bakery, inn, lighthouse, chapel, tower, windmill,
 * market, bridge, dock) and their neighbor upgrades are classified from the
 * placement/upgrade tables in `buildingRegistry.ts`; this module only gathers
 * terrain/height/neighborhood context and handles gardens, paths and facing.
 *
 * Facing angles are radians in `{0, Math.PI/2, Math.PI, -Math.PI/2}`:
 * 0 = +X, Math.PI/2 = +Z, Math.PI = -X, -Math.PI/2 = -Z.
 */

import type { TerrainCell, TerrainKind, VillageWorldState } from "./world";
import { coordKey } from "./world";

import type {
  BuildingKind,
  VillageHousingTier,
} from "./buildingRegistry";
import { classifyBuildingPlacement } from "./buildingRegistry";
import type {
  BridgeVariant,
  GridCell,
  StructurePlacementKind,
  VillageTradeTier,
} from "./placements";

export type { BuildingKind, VillageHousingTier } from "./buildingRegistry";

export interface ResolvedBridgeGeometry {
  placementId: string;
  variant: BridgeVariant;
  visualAssetId: string;
  /** Canonical walkable endpoint cells connected by this span. */
  endpointCells: readonly [GridCell, GridCell];
  /** Renderer local +Z span yaw from canonical endpoints. */
  yaw: number;
  span: number;
  status: "open" | "damaged";
}

export interface ResolvedBuilding {
  id: string;
  x: number;
  z: number;
  height: number;
  kind: BuildingKind;
  facing: number;
  paletteIndex: number;
  baseElevation: number;
  /** Explicit placement id when this mesh is tied to a structure placement. */
  placementId?: string;
  /** Structure placement kind before presentation kind mapping. */
  structureKind?: StructurePlacementKind;
  /** Housing density tier from sim upgradeStructure. */
  housingTier?: VillageHousingTier;
  /** Trade building ladder tier (1 stand, 2 brick-and-mortar, 3 shop). */
  tradeTier?: VillageTradeTier;
  /** Explicit placement-driven bridge geometry for the village scene. */
  bridge?: ResolvedBridgeGeometry;
}

export interface ResolvedGarden {
  x: number;
  z: number;
  elevation: number;
  seed: number;
}

export interface PathCell {
  x: number;
  z: number;
  elevation: number;
  isBridge: boolean;
}

export interface VillagePlan {
  buildings: ResolvedBuilding[];
  gardens: ResolvedGarden[];
  paths: PathCell[];
}

const ORTHOGONAL_DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const PALETTE_COUNT = 6;

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function heightAt(state: VillageWorldState, x: number, z: number): number {
  return state.heights.get(coordKey(x, z)) ?? 0;
}

function cellAt(
  state: VillageWorldState,
  x: number,
  z: number
): TerrainCell | undefined {
  if (x < 0 || z < 0 || x >= state.size || z >= state.size) return undefined;
  return state.terrain[z]?.[x];
}

function forEachNeighbor(
  state: VillageWorldState,
  x: number,
  z: number,
  visit: (nx: number, nz: number, cell: TerrainCell) => void
): void {
  for (const [dx, dz] of ORTHOGONAL_DIRECTIONS) {
    const nx = x + dx;
    const nz = z + dz;
    const cell = cellAt(state, nx, nz);
    if (cell) visit(nx, nz, cell);
  }
}

function isAdjacentToWater(state: VillageWorldState, x: number, z: number): boolean {
  let found = false;
  forEachNeighbor(state, x, z, (_nx, _nz, cell) => {
    if (cell.kind === "water") found = true;
  });
  return found;
}

function countHeightNeighbors(state: VillageWorldState, x: number, z: number): number {
  let count = 0;
  forEachNeighbor(state, x, z, (nx, nz) => {
    if (heightAt(state, nx, nz) >= 1) count += 1;
  });
  return count;
}

function cardinalFacing(dx: number, dz: number): number {
  if (Math.abs(dx) >= Math.abs(dz)) {
    return dx >= 0 ? 0 : Math.PI;
  }
  return dz >= 0 ? Math.PI / 2 : -Math.PI / 2;
}

function classifyBuilding(
  state: VillageWorldState,
  x: number,
  z: number,
  cell: TerrainCell,
  height: number
): BuildingKind | null {
  return classifyBuildingPlacement({
    terrain: cell.kind,
    height,
    adjacentToWater: isAdjacentToWater(state, x, z),
    heightNeighbors: countHeightNeighbors(state, x, z),
  });
}

export function resolveWorld(state: VillageWorldState): VillagePlan {
  const size = state.size;
  const rawBuildings: Array<{
    id: string;
    x: number;
    z: number;
    height: number;
    kind: BuildingKind;
    paletteIndex: number;
    baseElevation: number;
  }> = [];
  const buildingAt = new Map<string, number>();

  const dockPlacementKeys = new Set<string>();
  for (const placement of state.placements ?? []) {
    if (placement.kind === "dock") {
      for (const cell of placement.cells) {
        dockPlacementKeys.add(coordKey(cell.x, cell.z));
      }
    }
  }

  const isCoastalDockCell = (x: number, z: number): boolean => {
    const isLand = (cx: number, cz: number): boolean => {
      const k = cellAt(state, cx, cz)?.kind;
      return k === "bank" || k === "meadow" || k === "hill" || k === "cliff";
    };
    const isBridgeSpan =
      (isLand(x - 1, z) && isLand(x + 1, z)) ||
      (isLand(x, z - 1) && isLand(x, z + 1));
    if (isBridgeSpan) return false;
    return [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].some(([dx, dz]) => cellAt(state, x + dx, z + dz)?.kind === "bank");
  };

  // Pass 1: classify occupied cells (presentation buildings from editable
  // heights; simulation sites come only from explicit structure placements).
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      const cell = cellAt(state, x, z);
      if (!cell) continue;
      const height = heightAt(state, x, z);
      const key = coordKey(x, z);
      const kind =
        cell.kind === "water" &&
        height >= 1 &&
        (dockPlacementKeys.has(key) || isCoastalDockCell(x, z))
          ? "dock"
          : classifyBuilding(state, x, z, cell, height);
      if (!kind) continue;

      buildingAt.set(key, rawBuildings.length);
      const paletteIndex =
        hashString(`${state.seed}:${x}:${z}:${kind}`) % PALETTE_COUNT;
      rawBuildings.push({
        id: `${kind}-${x}-${z}`,
        x,
        z,
        height,
        kind,
        paletteIndex,
        baseElevation: cell.elevation,
      });
    }
  }

  const hasBuildingAt = (x: number, z: number): boolean =>
    buildingAt.has(coordKey(x, z));

  // Pass 2: buildings keep their explicit classified kind; upgrades are
  // explicit actions rather than automatic neighborhood swaps.

  // Pass 3: paths - bridge cells only. Explicit roads are placed by the player
  // or simulation and rendered from their own placement layer, so adjacent
  // meadow/bank cells must not automatically render as roads.
  const paths: PathCell[] = [];
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      const cell = cellAt(state, x, z);
      if (!cell) continue;
      const key = coordKey(x, z);

      if (hasBuildingAt(x, z)) {
        const building = rawBuildings[buildingAt.get(key)!]!;
        if (building.kind === "bridge") {
          paths.push({
            x,
            z,
            elevation: cell.elevation,
            isBridge: true,
          });
        }
      }
    }
  }

  // Pass 4: facing - kind-aware orientation so doors face roads and docks face water.
  const waterTargets: Array<{ x: number; z: number }> = [];
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      const cell = cellAt(state, x, z);
      if (cell?.kind === "water") waterTargets.push({ x, z });
    }
  }
  const pathTargets: Array<{ x: number; z: number }> = paths.map((path) => ({
    x: path.x,
    z: path.z,
  }));

  const nearestFacing = (
    building: { x: number; z: number },
    candidates: ReadonlyArray<{ x: number; z: number }>
  ): number | null => {
    let bestFacing: number | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const target of candidates) {
      if (target.x === building.x && target.z === building.z) continue;
      const dx = target.x - building.x;
      const dz = target.z - building.z;
      const dist = dx * dx + dz * dz;
      if (dist < bestDist) {
        bestDist = dist;
        bestFacing = cardinalFacing(dx, dz);
      }
    }
    return bestFacing;
  };

  const buildings: ResolvedBuilding[] = rawBuildings.map((building) => {
    const isWaterfront =
      building.kind === "dock" || building.kind === "boathouse";
    const facing = isWaterfront
      ? (nearestFacing(building, waterTargets) ??
        nearestFacing(building, pathTargets) ??
        0)
      : (nearestFacing(building, pathTargets) ??
        nearestFacing(building, waterTargets) ??
        0);
    return { ...building, facing };
  });

  return { buildings, gardens: [], paths };
}
