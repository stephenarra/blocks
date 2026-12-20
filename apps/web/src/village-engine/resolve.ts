/**
 * Pure resolution rules: turn block heights + terrain into a village plan.
 *
 * Facing angles are radians in `{0, Math.PI/2, Math.PI, -Math.PI/2}`:
 * 0 = +X, Math.PI/2 = +Z, Math.PI = -X, -Math.PI/2 = -Z.
 */

import type { TerrainCell, VillageWorldState } from "./world";
import { coordKey } from "./world";

export type BuildingKind =
  | "cottage"
  | "bakery"
  | "inn"
  | "lighthouse"
  | "chapel"
  | "tower"
  | "windmill"
  | "market"
  | "bridge"
  | "dock";

export interface ResolvedBuilding {
  id: string;
  x: number;
  z: number;
  height: number;
  kind: BuildingKind;
  facing: number;
  paletteIndex: number;
  baseElevation: number;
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
  if (height <= 0) return null;

  if (cell.kind === "water") return "bridge";

  const adjacentToWater = isAdjacentToWater(state, x, z);

  if ((cell.kind === "bank" || adjacentToWater) && height >= 3) {
    return "lighthouse";
  }

  if ((cell.kind === "hill" && height >= 2) || height >= 3) {
    return "windmill";
  }

  if (height === 2) return "tower";

  if (cell.kind === "bank" && height === 1 && adjacentToWater) {
    return "dock";
  }

  if (height === 1) {
    if (countHeightNeighbors(state, x, z) >= 2) return "market";
    return "cottage";
  }

  return null;
}

function upgradeBuildingKind(
  baseKind: BuildingKind,
  neighborKinds: ReadonlySet<BuildingKind>,
  neighborHasCottage: boolean,
  neighborHasHill: boolean,
  neighborHasGarden: boolean
): BuildingKind {
  if (
    baseKind === "cottage" &&
    (neighborKinds.has("windmill") || neighborKinds.has("market"))
  ) {
    return "bakery";
  }

  if (
    baseKind === "tower" &&
    (neighborKinds.has("market") || neighborKinds.has("bridge"))
  ) {
    return "inn";
  }

  if (
    baseKind === "tower" &&
    neighborHasCottage &&
    (neighborHasHill || neighborHasGarden)
  ) {
    return "chapel";
  }

  return baseKind;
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

  // Pass 1: classify occupied cells.
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      const cell = cellAt(state, x, z);
      if (!cell) continue;
      const height = heightAt(state, x, z);
      const kind = classifyBuilding(state, x, z, cell, height);
      if (!kind) continue;

      const key = coordKey(x, z);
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

  // Pass 2: gardens - empty meadow/bank cells surrounded by >= 2 buildings.
  const gardens: ResolvedGarden[] = [];
  const gardenKeys = new Set<string>();
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      const cell = cellAt(state, x, z);
      if (!cell || (cell.kind !== "meadow" && cell.kind !== "bank")) continue;
      if (heightAt(state, x, z) !== 0) continue;

      let buildingNeighbors = 0;
      forEachNeighbor(state, x, z, (nx, nz) => {
        if (hasBuildingAt(nx, nz)) buildingNeighbors += 1;
      });
      if (buildingNeighbors < 2) continue;

      const key = coordKey(x, z);
      gardenKeys.add(key);
      gardens.push({
        x,
        z,
        elevation: cell.elevation,
        seed: hashString(`${state.seed}:garden:${x}:${z}`),
      });
    }
  }

  // Pass 3: emergent storybook upgrades from the pass-1 neighborhood.
  const baseKinds = rawBuildings.map((building) => building.kind);
  rawBuildings.forEach((building, index) => {
    const baseKind = baseKinds[index]!;
    const neighborKinds = new Set<BuildingKind>();
    let neighborHasCottage = false;
    let neighborHasHill = false;
    let neighborHasGarden = false;

    forEachNeighbor(state, building.x, building.z, (nx, nz, cell) => {
      const neighborKey = coordKey(nx, nz);
      const neighborIndex = buildingAt.get(neighborKey);
      if (neighborIndex !== undefined) {
        const neighborKind = baseKinds[neighborIndex]!;
        neighborKinds.add(neighborKind);
        if (neighborKind === "cottage") neighborHasCottage = true;
      }
      if (cell.kind === "hill") neighborHasHill = true;
      if (gardenKeys.has(neighborKey)) neighborHasGarden = true;
    });

    const kind = upgradeBuildingKind(
      baseKind,
      neighborKinds,
      neighborHasCottage,
      neighborHasHill,
      neighborHasGarden
    );
    if (kind !== baseKind) {
      building.kind = kind;
      building.id = `${kind}-${building.x}-${building.z}`;
      building.paletteIndex =
        hashString(`${state.seed}:${building.x}:${building.z}:${kind}`) %
        PALETTE_COUNT;
    }
  });

  // Pass 4: paths - bridges themselves plus empty meadow/bank cells adjacent
  // to a building (gardens are reserved as flower beds, not walkways).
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
        continue;
      }

      if (cell.kind !== "meadow" && cell.kind !== "bank") continue;
      if (heightAt(state, x, z) !== 0) continue;
      if (gardenKeys.has(key)) continue;

      let adjacentToBuilding = false;
      forEachNeighbor(state, x, z, (nx, nz) => {
        if (hasBuildingAt(nx, nz)) adjacentToBuilding = true;
      });
      if (!adjacentToBuilding) continue;

      paths.push({
        x,
        z,
        elevation: cell.elevation,
        isBridge: false,
      });
    }
  }

  // Pass 5: facing - orient each building toward the nearest water or path cell.
  const targets: Array<{ x: number; z: number }> = [];
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      const cell = cellAt(state, x, z);
      if (cell?.kind === "water") targets.push({ x, z });
    }
  }
  for (const path of paths) {
    targets.push({ x: path.x, z: path.z });
  }

  const buildings: ResolvedBuilding[] = rawBuildings.map((building) => {
    let facing = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const target of targets) {
      if (target.x === building.x && target.z === building.z) continue;
      const dx = target.x - building.x;
      const dz = target.z - building.z;
      const dist = dx * dx + dz * dz;
      if (dist < bestDist) {
        bestDist = dist;
        facing = cardinalFacing(dx, dz);
      }
    }
    return { ...building, facing };
  });

  return { buildings, gardens, paths };
}
