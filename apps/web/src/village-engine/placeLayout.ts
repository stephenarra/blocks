/**
 * Place-derived cliff, shelf and waterfall layout.
 *
 * Layout owns coordinates and derives spatial facts from the editable place
 * itself (terrain elevations, hill cells and water adjacency). The Cliffside
 * Harbor starter is only an authored baseline that writes terrain; raising or
 * painting hills and water anywhere on the island produces the same derived
 * reads. Pure grid logic: no Three.js or renderer imports.
 */

import type {
  CliffsideCliffFace,
  CliffsideGridPoint,
  CliffsideTerraceSpec,
  CliffsideWaterfallSpec,
} from "./cliffsidePreset";
import { resolvePlaceBackdrop } from "./villageEnvironment";
import type { TerrainCell, TerrainKind, VillageWorldState } from "./world";

export interface PlaceCliffFace extends CliffsideCliffFace {
  elevation: number;
  neighborElevation: number;
  neighborKind: TerrainKind | "edge";
  waterAdjacent: boolean;
  drop: number;
}

export interface PlaceShelf extends CliffsideTerraceSpec {
  minElevation: number;
  maxElevation: number;
}

export interface PlaceWaterfall extends CliffsideWaterfallSpec {
  sourceElevation: number;
  /** Grid cell of the higher ground feeding the fall. */
  source: CliffsideGridPoint;
}

export interface PlaceCliffLayout {
  cliffs: PlaceCliffFace[];
  shelves: PlaceShelf[];
  waterfalls: PlaceWaterfall[];
  hillCells: CliffsideGridPoint[];
  elevatedCells: CliffsideGridPoint[];
}

const CARDINAL: ReadonlyArray<{
  direction: "north" | "east" | "south" | "west";
  dx: number;
  dz: number;
}> = [
  { direction: "north", dx: 0, dz: -1 },
  { direction: "east", dx: 1, dz: 0 },
  { direction: "south", dx: 0, dz: 1 },
  { direction: "west", dx: -1, dz: 0 },
];

const EIGHT_NEIGHBORS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];

function cellAt(
  world: VillageWorldState,
  x: number,
  z: number
): TerrainCell | undefined {
  if (x < 0 || z < 0 || x >= world.size || z >= world.size) return undefined;
  return world.terrain[z]?.[x];
}

/** Terrain height used for cliff/waterfall reads (hills and cliffs are at least 1). */
export function placeCellElevation(cell: TerrainCell | undefined): number {
  if (!cell) return 0;
  if (cell.kind === "hill" || cell.kind === "cliff") {
    return Math.max(1, cell.elevation ?? 0);
  }
  return cell.elevation ?? 0;
}

function isElevated(cell: TerrainCell | undefined): boolean {
  if (!cell || cell.kind === "water") return false;
  return cell.kind === "hill" || cell.kind === "cliff" || placeCellElevation(cell) > 0;
}

function isWater(cell: TerrainCell | undefined): boolean {
  return cell?.kind === "water";
}

function cellKey(x: number, z: number): string {
  return `${x},${z}`;
}

function resolveShelves(
  world: VillageWorldState,
  elevated: ReadonlyMap<string, CliffsideGridPoint>
): PlaceShelf[] {
  const visited = new Set<string>();
  const shelves: PlaceShelf[] = [];
  const ordered = [...elevated.values()].sort((a, b) => a.z - b.z || a.x - b.x);
  for (const start of ordered) {
    const startKey = cellKey(start.x, start.z);
    if (visited.has(startKey)) continue;
    const queue: CliffsideGridPoint[] = [start];
    visited.add(startKey);
    const cells: CliffsideGridPoint[] = [];
    let minElevation = Number.POSITIVE_INFINITY;
    let maxElevation = Number.NEGATIVE_INFINITY;
    let head = 0;
    while (head < queue.length) {
      const current = queue[head]!;
      head += 1;
      cells.push({ x: current.x, z: current.z });
      const elevation = placeCellElevation(
        cellAt(world, current.x, current.z)
      );
      minElevation = Math.min(minElevation, elevation);
      maxElevation = Math.max(maxElevation, elevation);
      for (const { dx, dz } of CARDINAL) {
        const nx = current.x + dx;
        const nz = current.z + dz;
        const key = cellKey(nx, nz);
        if (visited.has(key) || !elevated.has(key)) continue;
        visited.add(key);
        queue.push({ x: nx, z: nz });
      }
    }
    cells.sort((a, b) => a.z - b.z || a.x - b.x);
    const first = cells[0]!;
    const index = shelves.length + 1;
    shelves.push({
      id: `shelf-${first.x}-${first.z}`,
      label: `Elevated shelf ${index}`,
      elevation: maxElevation,
      cells,
      minElevation: Number.isFinite(minElevation) ? minElevation : 0,
      maxElevation: Number.isFinite(maxElevation) ? maxElevation : 0,
    });
  }
  return shelves;
}

/**
 * Derives cliff faces, contiguous elevated shelves and waterfall candidates
 * from the current place. Elevation deltas against lower land/water produce
 * cliff faces; water cells beside higher ground produce waterfall candidates.
 */
export function resolvePlaceCliffLayout(
  world: VillageWorldState
): PlaceCliffLayout {
  const size = world.size;
  const elevated = new Map<string, CliffsideGridPoint>();
  const hillCells: CliffsideGridPoint[] = [];
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      const cell = cellAt(world, x, z);
      if (!isElevated(cell)) continue;
      const point = { x, z };
      elevated.set(cellKey(x, z), point);
      if (cell?.kind === "hill" || cell?.kind === "cliff") {
        hillCells.push({ x, z });
      }
    }
  }

  // Gentle `hill` cells are walkable rises, not cliffs. Only `cliff` shelves
  // produce rock faces and block direct traversal.
  const cliffs: PlaceCliffFace[] = [];
  for (const point of elevated.values()) {
    const cell = cellAt(world, point.x, point.z);
    if (cell?.kind !== "cliff") continue;
    const elevation = placeCellElevation(cell);
    for (const { direction, dx, dz } of CARDINAL) {
      const nx = point.x + dx;
      const nz = point.z + dz;
      const neighbor = cellAt(world, nx, nz);
      const neighborElevation = placeCellElevation(neighbor);
      const waterAdjacent = isWater(neighbor);
      const edge = neighbor === undefined;
      const lowerLand = neighbor !== undefined && !waterAdjacent &&
        neighborElevation < elevation;
      if (!waterAdjacent && !edge && !lowerLand) continue;
      const drop = Math.max(
        0,
        elevation - (waterAdjacent || edge ? 0 : neighborElevation)
      );
      if (drop <= 0 && !waterAdjacent) continue;
      cliffs.push({
        id: `cliff-${point.x}-${point.z}-${direction}`,
        x: point.x,
        z: point.z,
        direction,
        width: 1,
        height: Math.max(0.7, 0.85 + drop * 1.15 + (waterAdjacent ? 0.35 : 0)),
        label: `Derived ${direction} cliff at ${point.x},${point.z}`,
        elevation,
        neighborElevation,
        neighborKind: neighbor?.kind ?? "edge",
        waterAdjacent,
        drop,
      });
    }
  }

  const shelves = resolveShelves(world, elevated);

  interface WaterfallCandidate {
    x: number;
    z: number;
    source: CliffsideGridPoint;
    elevation: number;
    cliffSource: boolean;
    dx: number;
    dz: number;
  }
  const waterfallCandidates: WaterfallCandidate[] = [];
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isWater(cellAt(world, x, z))) continue;
      let bestSource: CliffsideGridPoint | null = null;
      let bestElevation = 0;
      let bestIsCliff = false;
      let bestDx = 0;
      let bestDz = 0;
      for (const [dx, dz] of EIGHT_NEIGHBORS) {
        const nx = x + dx;
        const nz = z + dz;
        const neighbor = cellAt(world, nx, nz);
        if (!isElevated(neighbor)) continue;
        const elevation = placeCellElevation(neighbor);
        const isCliff = neighbor?.kind === "cliff";
        if (
          elevation > bestElevation ||
          (elevation === bestElevation && isCliff && !bestIsCliff)
        ) {
          bestElevation = elevation;
          bestIsCliff = isCliff;
          bestSource = { x: nx, z: nz };
          bestDx = dx;
          bestDz = dz;
        }
      }
      if (!bestSource) continue;
      waterfallCandidates.push({
        x,
        z,
        source: bestSource,
        elevation: bestElevation,
        cliffSource: bestIsCliff,
        dx: bestDx,
        dz: bestDz,
      });
    }
  }

  const waterfalls: PlaceWaterfall[] = [];
  const addWaterfall = (
    chosen: WaterfallCandidate,
    width: number,
    height?: number
  ): void => {
    // Water pours away from the higher ground into the receiving cell.
    const flowX = -chosen.dx;
    const flowZ = -chosen.dz;
    const facing =
      Math.abs(flowZ) >= Math.abs(flowX)
        ? flowZ >= 0
          ? Math.PI / 2
          : -Math.PI / 2
        : flowX >= 0
          ? 0
          : Math.PI;
    waterfalls.push({
      id: `waterfall-${chosen.x}-${chosen.z}`,
      x: chosen.x,
      z: chosen.z,
      width,
      // A brook spilling off a small walkable hill gets a modest cascade;
      // only steep cliff shelves send a tall waterfall into the pool below.
      height:
        height ??
        (chosen.cliffSource
          ? 1.22 + chosen.elevation * 0.72
          : 0.62 + chosen.elevation * 0.28),
      facing,
      label: `Derived waterfall at ${chosen.x},${chosen.z}`,
      sourceElevation: chosen.elevation,
      source: chosen.source,
    });
  };

  const backdrop = resolvePlaceBackdrop(world);
  if (backdrop.waterfalls.length > 0) {
    // An authored waterfall map keeps its per-cell candidate list (its renderer
    // uses the authored waterfall specs directly).
    for (const candidate of waterfallCandidates) {
      addWaterfall(candidate, 1.18);
    }
  } else {
    // On the classic island, contiguous water cells against the same hill
    // shelf form one cascade. Collapse each cluster into a single wider fall
    // at its centre so the brook gets a readable waterfall instead of a fence
    // of narrow ribbons around every hill cell.
    const visited = new Set<string>();
    const candidateByKey = new Map<string, WaterfallCandidate>(
      waterfallCandidates.map((candidate) => [
        cellKey(candidate.x, candidate.z),
        candidate,
      ])
    );
    for (const start of waterfallCandidates) {
      const startKey = cellKey(start.x, start.z);
      if (visited.has(startKey)) continue;
      const queue: WaterfallCandidate[] = [start];
      visited.add(startKey);
      const cluster: WaterfallCandidate[] = [];
      let head = 0;
      while (head < queue.length) {
        const current = queue[head]!;
        head += 1;
        cluster.push(current);
        for (const [dx, dz] of EIGHT_NEIGHBORS) {
          const key = cellKey(current.x + dx, current.z + dz);
          if (visited.has(key)) continue;
          const next = candidateByKey.get(key);
          if (!next) continue;
          visited.add(key);
          queue.push(next);
        }
      }
      const centroidX =
        cluster.reduce((sum, entry) => sum + entry.x, 0) / cluster.length;
      const centroidZ =
        cluster.reduce((sum, entry) => sum + entry.z, 0) / cluster.length;
      let chosen = cluster[0]!;
      let bestScore = Number.POSITIVE_INFINITY;
      for (const entry of cluster) {
        const distance = Math.hypot(entry.x - centroidX, entry.z - centroidZ);
        const score = distance - entry.elevation * 0.25;
        if (score < bestScore - 1e-9) {
          bestScore = score;
          chosen = entry;
        }
      }
      addWaterfall(
        chosen,
        1.18 + Math.min(3, cluster.length - 1) * 0.18,
        0.42 + chosen.elevation * 0.12
      );
    }
  }
  waterfalls.sort((a, b) => a.z - b.z || a.x - b.x);

  return {
    cliffs,
    shelves,
    waterfalls,
    hillCells,
    elevatedCells: [...elevated.values()],
  };
}

/** True when the place contains at least one derivable cliff face. */
export function hasPlaceCliffRead(world: VillageWorldState): boolean {
  return resolvePlaceCliffLayout(world).cliffs.length > 0;
}
