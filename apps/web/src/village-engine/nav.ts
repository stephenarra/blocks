/**
 * Grid pathfinding for village critters.
 *
 * Walkable cells are open land (no building) and bridge cells placed on water.
 * Unbridged water and non-bridge buildings are never walkable. Gentle `hill`
 * cells can be climbed from any adjacent land; steep `cliff` shelves only meet
 * lower ground at completed one-square stairs.
 */

import type { VillagePlan } from "./resolve";
import type { VillageWorldState } from "./world";
import { coordKey, isElevatedTerrainKind } from "./world";
import { resolveStairTraversal } from "./cliffStairs";

export interface NavCell {
  x: number;
  z: number;
}

export interface ElevatedNavCell extends NavCell {
  elevation: number;
}

export type TraversalLinkKind = "stairs";

export interface TraversalLink {
  id: string;
  kind: TraversalLinkKind;
  label: string;
  from: NavCell;
  to: NavCell;
}

/** Walkable terrain elevation level for a cell (hills/cliffs are 1, flats 0). */
export function navCellElevation(
  world: VillageWorldState,
  x: number,
  z: number
): number {
  if (!inBounds(world, x, z)) return 0;
  const cell = world.terrain[z]?.[x];
  if (!cell) return 0;
  return isElevatedTerrainKind(cell.kind) ? 1 : cell.elevation ?? 0;
}

function traversalEdgeKey(
  ax: number,
  az: number,
  bx: number,
  bz: number
): string {
  const a = `${ax},${az}`;
  const b = `${bx},${bz}`;
  return a <= b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Completed stair squares that link a lowland square to its adjacent cliff
 * cell. Blueprint stairs stay blocked until residents finish them; removing
 * the cliff also removes the link.
 */
export function resolveTraversalLinks(
  world: VillageWorldState
): TraversalLink[] {
  const links: TraversalLink[] = [];
  const stairs = world.stairs;
  if (!stairs || stairs.size === 0) return links;
  const keys = [...stairs.keys()].sort();
  for (const key of keys) {
    const [xPart, zPart] = key.split(",");
    const x = Number(xPart);
    const z = Number(zPart);
    if (!Number.isInteger(x) || !Number.isInteger(z)) continue;
    const traversal = resolveStairTraversal(world, x, z);
    if (!traversal) continue;
    links.push({
      id: `cliff-stairs-${x}-${z}`,
      kind: "stairs",
      label: `Cliff stairs at ${x},${z}`,
      from: traversal.from,
      to: traversal.to,
    });
  }
  return links;
}

export function createTraversalEdgeSet(world: VillageWorldState): Set<string> {
  const edges = new Set<string>();
  for (const link of resolveTraversalLinks(world)) {
    edges.add(
      traversalEdgeKey(link.from.x, link.from.z, link.to.x, link.to.z)
    );
  }
  return edges;
}

/** Summarizes the elevation levels along a path for terrace/nav assertions. */
export function pathElevationProfile(
  world: VillageWorldState,
  path: readonly NavCell[]
): { min: number; max: number; span: number; elevations: number[] } {
  const elevations = path.map((cell) =>
    navCellElevation(world, cell.x, cell.z)
  );
  if (elevations.length === 0) {
    return { min: 0, max: 0, span: 0, elevations };
  }
  let min = elevations[0]!;
  let max = elevations[0]!;
  for (let i = 1; i < elevations.length; i += 1) {
    const current = elevations[i]!;
    min = Math.min(min, current);
    max = Math.max(max, current);
  }
  return { min, max, span: max - min, elevations };
}

/** Same deterministic BFS as `findPath`, annotated with terrain elevation. */
export function findPathWithElevations(
  world: VillageWorldState,
  plan: VillagePlan,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): ElevatedNavCell[] {
  return findPath(world, plan, fromX, fromZ, toX, toZ).map((cell) => ({
    ...cell,
    elevation: navCellElevation(world, cell.x, cell.z),
  }));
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
 * True when a resident can step orthogonally from one walkable cell to an
 * adjacent walkable cell. Crossing a cliff boundary requires a completed
 * stair link; gentle hills and flats remain freely walkable.
 */
export function canStepBetween(
  world: VillageWorldState,
  plan: VillagePlan,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  traversalEdges?: ReadonlySet<string>
): boolean {
  if (!isWalkableCell(world, plan, toX, toZ)) return false;
  if (!inBounds(world, fromX, fromZ)) return false;
  const fromCell = world.terrain[fromZ]?.[fromX];
  const toCell = world.terrain[toZ]?.[toX];
  if (!fromCell || !toCell) return false;
  if (Math.abs(fromX - toX) + Math.abs(fromZ - toZ) !== 1) return false;
  const fromCliff = fromCell.kind === "cliff";
  const toCliff = toCell.kind === "cliff";
  if (fromCliff === toCliff) return true;
  const edges = traversalEdges ?? createTraversalEdgeSet(world);
  return edges.has(traversalEdgeKey(fromX, fromZ, toX, toZ));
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

  const traversalEdges = createTraversalEdgeSet(world);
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
      if (
        !canStepBetween(
          world,
          plan,
          current.x,
          current.z,
          nx,
          nz,
          traversalEdges
        )
      ) {
        continue;
      }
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
  // A building on a cliff shelf should use its own shelf doorstep rather than
  // a lowland neighbor on the far side of the rock face.
  const buildingCliff = world.terrain[z]?.[x]?.kind === "cliff";
  const sameSide = neighbors.filter(
    (cell) =>
      (world.terrain[cell.z]?.[cell.x]?.kind === "cliff") === buildingCliff
  );
  return sameSide.length > 0 ? sameSide : neighbors;
}
