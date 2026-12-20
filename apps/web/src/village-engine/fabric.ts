/**
 * Pure "fabric" layer: tiny between-spaces that make a village feel
 * hand-decorated as it is built (lane connectivity, alley laundry/bunting,
 * garden fences, moored boats, and sparse junction lanterns).
 *
 * Zero Three.js / DOM imports so it can be unit tested and reused anywhere.
 */

import type { ResolvedBuilding, VillagePlan } from "./resolve";
import type { TerrainCell, VillageWorldState } from "./world";
import { coordKey } from "./world";

export interface ConnectedPath {
  x: number;
  z: number;
  elevation: number;
  isBridge: boolean;
  /** 4-bit orthogonal mask: 1=N (z-1), 2=E (x+1), 4=S (z+1), 8=W (x-1). */
  mask: number;
}

export interface AlleyOverhead {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  elevation: number;
  kind: "laundry" | "bunting";
  seed: number;
}

export interface GardenFence {
  x: number;
  z: number;
  elevation: number;
  side: "N" | "E" | "S" | "W";
}

export interface MooredBoat {
  id: string;
  x: number;
  z: number;
  dockX: number;
  dockZ: number;
  facing: number;
  seed: number;
}

export interface JunctionLantern {
  id: string;
  x: number;
  z: number;
  elevation: number;
}

export interface FabricPlan {
  paths: ConnectedPath[];
  overheads: AlleyOverhead[];
  fences: GardenFence[];
  boats: MooredBoat[];
  lanterns: JunctionLantern[];
}

const NEIGHBOR_OFFSETS = [
  { dx: 0, dz: -1, bit: 1, side: "N" as const },
  { dx: 1, dz: 0, bit: 2, side: "E" as const },
  { dx: 0, dz: 1, bit: 4, side: "S" as const },
  { dx: -1, dz: 0, bit: 8, side: "W" as const },
] as const;

const OVERHEAD_BUILDING_KINDS = new Set(["cottage", "bakery", "inn"]);

/** FNV-1a 32-bit hash. */
function fnv1a(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function popcount(mask: number): number {
  let value = mask;
  let count = 0;
  while (value !== 0) {
    count += value & 1;
    value >>>= 1;
  }
  return count;
}

function inBounds(
  world: VillageWorldState,
  x: number,
  z: number
): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(z) &&
    x >= 0 &&
    z >= 0 &&
    x < world.size &&
    z < world.size
  );
}

function cellAt(
  world: VillageWorldState,
  x: number,
  z: number
): TerrainCell | undefined {
  if (!inBounds(world, x, z)) return undefined;
  return world.terrain[z]?.[x];
}

function cardinalFacing(dx: number, dz: number): number {
  if (Math.abs(dx) >= Math.abs(dz)) {
    return dx >= 0 ? 0 : Math.PI;
  }
  return dz >= 0 ? Math.PI / 2 : -Math.PI / 2;
}

function compareBuildings(a: ResolvedBuilding, b: ResolvedBuilding): number {
  if (a.z !== b.z) return a.z - b.z;
  if (a.x !== b.x) return a.x - b.x;
  return a.id.localeCompare(b.id);
}

function resolvePaths(plan: VillagePlan): ConnectedPath[] {
  const pathKeys = new Set<string>();
  for (const path of plan.paths) {
    pathKeys.add(coordKey(path.x, path.z));
  }
  const buildingKeys = new Set<string>();
  for (const building of plan.buildings) {
    buildingKeys.add(coordKey(building.x, building.z));
  }

  return plan.paths.map((path) => {
    let mask = 0;
    for (const offset of NEIGHBOR_OFFSETS) {
      const neighborKey = coordKey(path.x + offset.dx, path.z + offset.dz);
      if (pathKeys.has(neighborKey) || buildingKeys.has(neighborKey)) {
        mask |= offset.bit;
      }
    }
    return {
      x: path.x,
      z: path.z,
      elevation: path.elevation,
      isBridge: path.isBridge,
      mask,
    };
  });
}

function resolveOverheads(plan: VillagePlan): AlleyOverhead[] {
  const eligible = plan.buildings.filter((building) =>
    OVERHEAD_BUILDING_KINDS.has(building.kind)
  );
  const eligibleByKey = new Map<string, ResolvedBuilding>();
  for (const building of eligible) {
    eligibleByKey.set(coordKey(building.x, building.z), building);
  }

  interface Candidate {
    pairKey: string;
    a: ResolvedBuilding;
    b: ResolvedBuilding;
    seed: number;
  }
  const candidatesByKey = new Map<string, Candidate>();
  for (const building of eligible) {
    for (const offset of NEIGHBOR_OFFSETS) {
      const other = eligibleByKey.get(
        coordKey(building.x + offset.dx, building.z + offset.dz)
      );
      if (!other || other.id === building.id) continue;
      const [a, b] =
        compareBuildings(building, other) <= 0
          ? [building, other]
          : [other, building];
      const pairKey = `${coordKey(a.x, a.z)}|${coordKey(b.x, b.z)}`;
      if (candidatesByKey.has(pairKey)) continue;
      candidatesByKey.set(pairKey, {
        pairKey,
        a,
        b,
        seed: fnv1a(pairKey),
      });
    }
  }

  const candidates = [...candidatesByKey.values()].sort(
    (left, right) =>
      left.seed - right.seed || left.pairKey.localeCompare(right.pairKey)
  );

  const usedBuildings = new Set<string>();
  const overheads: AlleyOverhead[] = [];
  for (const candidate of candidates) {
    if (
      usedBuildings.has(candidate.a.id) ||
      usedBuildings.has(candidate.b.id)
    ) {
      continue;
    }
    usedBuildings.add(candidate.a.id);
    usedBuildings.add(candidate.b.id);
    overheads.push({
      id: `overhead-${candidate.a.x}-${candidate.a.z}-${candidate.b.x}-${candidate.b.z}`,
      x1: candidate.a.x,
      z1: candidate.a.z,
      x2: candidate.b.x,
      z2: candidate.b.z,
      elevation: (candidate.a.baseElevation + candidate.b.baseElevation) / 2,
      kind: candidate.seed % 2 === 0 ? "laundry" : "bunting",
      seed: candidate.seed,
    });
  }
  return overheads;
}

function resolveFences(
  world: VillageWorldState,
  plan: VillagePlan
): GardenFence[] {
  const gardenKeys = new Set<string>();
  for (const garden of plan.gardens) {
    gardenKeys.add(coordKey(garden.x, garden.z));
  }
  const buildingKeys = new Set<string>();
  for (const building of plan.buildings) {
    buildingKeys.add(coordKey(building.x, building.z));
  }
  const pathKeys = new Set<string>();
  for (const path of plan.paths) {
    pathKeys.add(coordKey(path.x, path.z));
  }

  const fences: GardenFence[] = [];
  for (const garden of plan.gardens) {
    for (const offset of NEIGHBOR_OFFSETS) {
      const nx = garden.x + offset.dx;
      const nz = garden.z + offset.dz;
      const cell = cellAt(world, nx, nz);
      if (!cell || cell.kind === "water") continue;
      const neighborKey = coordKey(nx, nz);
      if (gardenKeys.has(neighborKey)) continue;
      if (buildingKeys.has(neighborKey)) continue;
      const bordersPath = pathKeys.has(neighborKey);
      if (!bordersPath && cell.kind !== "meadow") continue;
      fences.push({
        x: garden.x,
        z: garden.z,
        elevation: garden.elevation,
        side: offset.side,
      });
    }
  }
  return fences;
}

function resolveBoats(
  world: VillageWorldState,
  plan: VillagePlan
): MooredBoat[] {
  const bridgeKeys = new Set<string>();
  for (const path of plan.paths) {
    if (path.isBridge) bridgeKeys.add(coordKey(path.x, path.z));
  }
  for (const building of plan.buildings) {
    if (building.kind === "bridge") {
      bridgeKeys.add(coordKey(building.x, building.z));
    }
  }

  const boatKeys = new Set<string>();
  const boats: MooredBoat[] = [];
  for (const dock of plan.buildings) {
    if (dock.kind !== "dock") continue;
    for (const offset of NEIGHBOR_OFFSETS) {
      const nx = dock.x + offset.dx;
      const nz = dock.z + offset.dz;
      const cell = cellAt(world, nx, nz);
      if (!cell || cell.kind !== "water") continue;
      const waterKey = coordKey(nx, nz);
      if (bridgeKeys.has(waterKey) || boatKeys.has(waterKey)) continue;
      boatKeys.add(waterKey);
      boats.push({
        id: `boat-${nx}-${nz}`,
        x: nx,
        z: nz,
        dockX: dock.x,
        dockZ: dock.z,
        facing: cardinalFacing(dock.x - nx, dock.z - nz),
        seed: fnv1a(`${dock.id}:${waterKey}`),
      });
      break;
    }
  }
  return boats;
}

function resolveLanterns(paths: ConnectedPath[]): JunctionLantern[] {
  const candidates = [...paths]
    .filter((path) => !path.isBridge && popcount(path.mask) >= 3)
    .sort((a, b) => a.z - b.z || a.x - b.x);

  const lanterns: JunctionLantern[] = [];
  for (const path of candidates) {
    const tooClose = lanterns.some(
      (lantern) =>
        Math.abs(lantern.x - path.x) + Math.abs(lantern.z - path.z) < 3
    );
    if (tooClose) continue;
    lanterns.push({
      id: `lantern-${path.x}-${path.z}`,
      x: path.x,
      z: path.z,
      elevation: path.elevation,
    });
  }
  return lanterns;
}

export function resolveFabric(
  world: VillageWorldState,
  plan: VillagePlan
): FabricPlan {
  const paths = resolvePaths(plan);
  return {
    paths,
    overheads: resolveOverheads(plan),
    fences: resolveFences(world, plan),
    boats: resolveBoats(world, plan),
    lanterns: resolveLanterns(paths),
  };
}
