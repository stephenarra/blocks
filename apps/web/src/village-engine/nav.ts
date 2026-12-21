/**
 * Grid pathfinding for village critters.
 *
 * Walkable cells are open land (no building) and bridge cells placed on water.
 * Unbridged water and non-bridge buildings are never walkable.
 */

import type { VillagePlan } from "./resolve";
import type { VillageWorldState } from "./world";
import { coordKey } from "./world";

export interface NavCell {
  x: number;
  z: number;
}

const ORTHOGONAL_DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function inBounds(world: VillageWorldState, x: number, z: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(z) &&
    x >= 0 &&
    z >= 0 &&
    x < world.size &&
    z < world.size
  );
}

function buildingAt(
  plan: VillagePlan,
  x: number,
  z: number
): VillagePlan["buildings"][number] | undefined {
  return plan.buildings.find((building) => building.x === x && building.z === z);
}

function gardenAt(plan: VillagePlan, x: number, z: number): boolean {
  return plan.gardens.some((garden) => garden.x === x && garden.z === z);
}

export function isWalkableCell(
  world: VillageWorldState,
  plan: VillagePlan,
  x: number,
  z: number
): boolean {
  if (!inBounds(world, x, z)) return false;
  const cell = world.terrain[z]?.[x];
  if (!cell) return false;
  const building = buildingAt(plan, x, z);
  if (cell.kind === "water") {
    return building?.kind === "bridge";
  }
  if (gardenAt(plan, x, z)) return false;
  return !building;
}

/**
 * Deterministic 4-connected BFS over walkable cells.
 *
 * Returns waypoints from start to goal inclusive, or [] when unreachable.
 * When the destination is a building, routes to its nearest walkable
 * orthogonal doorstep instead.
 */
export function findPath(
  world: VillageWorldState,
  plan: VillagePlan,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): NavCell[] {
  if (!inBounds(world, fromX, fromZ) || !inBounds(world, toX, toZ)) return [];

  if (!isWalkableCell(world, plan, fromX, fromZ)) return [];
  const start: NavCell = { x: fromX, z: fromZ };

  const goals = new Map<string, NavCell>();
  if (isWalkableCell(world, plan, toX, toZ)) {
    goals.set(coordKey(toX, toZ), { x: toX, z: toZ });
  } else if (buildingAt(plan, toX, toZ)) {
    for (const neighbor of findWalkableNeighbors(world, plan, toX, toZ)) {
      goals.set(coordKey(neighbor.x, neighbor.z), neighbor);
    }
  }
  if (goals.size === 0) return [];

  const startKey = coordKey(start.x, start.z);
  const cameFrom = new Map<string, string | null>();
  cameFrom.set(startKey, null);
  const cells = new Map<string, NavCell>();
  cells.set(startKey, start);

  const queue: NavCell[] = [start];
  let head = 0;
  let goalKey: string | null = goals.has(startKey) ? startKey : null;

  while (head < queue.length && goalKey === null) {
    const current = queue[head]!;
    head += 1;
    for (const [dx, dz] of ORTHOGONAL_DIRECTIONS) {
      const nx = current.x + dx;
      const nz = current.z + dz;
      if (!isWalkableCell(world, plan, nx, nz)) continue;
      const key = coordKey(nx, nz);
      if (cameFrom.has(key)) continue;
      cameFrom.set(key, coordKey(current.x, current.z));
      cells.set(key, { x: nx, z: nz });
      if (goals.has(key)) {
        goalKey = key;
        break;
      }
      queue.push({ x: nx, z: nz });
    }
  }

  if (goalKey === null) return [];

  const path: NavCell[] = [];
  let cursor: string | null = goalKey;
  while (cursor !== null) {
    const cell = cells.get(cursor);
    if (!cell) break;
    path.push(cell);
    cursor = cameFrom.get(cursor) ?? null;
  }
  path.reverse();
  return path;
}

function findWalkableNeighbors(
  world: VillageWorldState,
  plan: VillagePlan,
  x: number,
  z: number
): NavCell[] {
  const neighbors: NavCell[] = [];
  for (const [dx, dz] of ORTHOGONAL_DIRECTIONS) {
    const nx = x + dx;
    const nz = z + dz;
    if (isWalkableCell(world, plan, nx, nz)) {
      neighbors.push({ x: nx, z: nz });
    }
  }
  return neighbors;
}
