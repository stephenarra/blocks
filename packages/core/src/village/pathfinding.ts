import { planGardens, type KitchenGarden } from "./gardens";
import {
  approach,
  buildingFrontage,
  laneStop,
  pedestrianSpace,
  type Stop,
} from "./visits";
import {
  getTileAt,
  isInVillageBounds,
  parseTileKey,
  tileKey,
  type GridCoord,
  type VillageTile,
  type VillageWorld,
} from "./schema";
import type { VillageAgent } from "./economy";

const CARDINAL_COST = 1;
const DIAGONAL_COST = 1.414;
const CONGESTION_WEIGHT = 0.35;

const NEIGHBOR_STEPS: readonly {
  dx: number;
  dz: number;
  cost: number;
  diagonal: boolean;
}[] = [
  { dx: 0, dz: -1, cost: CARDINAL_COST, diagonal: false },
  { dx: 1, dz: 0, cost: CARDINAL_COST, diagonal: false },
  { dx: 0, dz: 1, cost: CARDINAL_COST, diagonal: false },
  { dx: -1, dz: 0, cost: CARDINAL_COST, diagonal: false },
  { dx: 1, dz: -1, cost: DIAGONAL_COST, diagonal: true },
  { dx: 1, dz: 1, cost: DIAGONAL_COST, diagonal: true },
  { dx: -1, dz: 1, cost: DIAGONAL_COST, diagonal: true },
  { dx: -1, dz: -1, cost: DIAGONAL_COST, diagonal: true },
];

const CARDINAL_OFFSETS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
];

export interface VillagePathEdge {
  to: GridCoord;
  cost: number;
}

export interface VillagePathGraph {
  gardens: KitchenGarden[];
  clear: ReturnType<typeof pedestrianSpace>;
  approachFor: (id: string, entry: GridCoord) => Stop[] | null | undefined;
  nodes: ReadonlySet<string>;
  neighbors: ReadonlyMap<string, readonly VillagePathEdge[]>;
  buildingEntries: Readonly<Record<string, readonly GridCoord[]>>;
}

export interface VillageBottleneck {
  gx: number;
  gz: number;
  count: number;
  isBridge: boolean;
  isGate: boolean;
}

export const isSolidWall = (tile: VillageTile): boolean =>
  tile.hasWall && !tile.hasPath;

export const isBridgeTile = (tile: VillageTile): boolean =>
  tile.terrain === "water" && tile.hasPath;

export const isGateTile = (tile: VillageTile): boolean =>
  tile.hasWall && tile.hasPath;

export const trafficAt = (
  traffic: Record<string, number> | undefined,
  key: string
): number => {
  const value = traffic?.[key] ?? 0;
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value;
};

export const eachStoredTile = (
  world: VillageWorld,
  visit: (coord: GridCoord, tile: VillageTile) => void
): void => {
  for (const [key, tile] of Object.entries(world.tiles)) {
    const coord = parseTileKey(key);
    if (!coord) continue;
    if (!isInVillageBounds(coord.gx, coord.gz, world.width, world.height)) {
      continue;
    }
    visit(coord, tile);
  }
};

const diagonalIsBlocked = (
  world: VillageWorld,
  gx: number,
  gz: number,
  dx: number,
  dz: number
): boolean => {
  const corners = [
    { gx: gx + dx, gz },
    { gx, gz: gz + dz },
  ];
  return corners.some((corner) => {
    if (!isInVillageBounds(corner.gx, corner.gz, world.width, world.height)) {
      return false;
    }
    return isSolidWall(getTileAt(world, corner.gx, corner.gz));
  });
};

export const segmentLength = (from: GridCoord, to: GridCoord): number =>
  from.gx !== to.gx && from.gz !== to.gz ? DIAGONAL_COST : CARDINAL_COST;

export const occupiedTile = (agent: VillageAgent): GridCoord | null => {
  if (agent.path.length === 0) return null;
  const last = agent.path.length - 1;
  const index = Math.max(0, Math.min(agent.segmentIndex, last));
  if (index < last && agent.segmentT >= 0.5) {
    return agent.path[index + 1] ?? agent.path[index] ?? null;
  }
  return agent.path[index] ?? null;
};

export const countTraffic = (
  agents: readonly VillageAgent[]
): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const agent of agents) {
    const coord = occupiedTile(agent);
    if (!coord) continue;
    const key = tileKey(coord.gx, coord.gz);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
};

export const headingBetween = (from: GridCoord, to: GridCoord): number =>
  Math.atan2(to.gx - from.gx, to.gz - from.gz);

export const initialHeading = (path: readonly GridCoord[]): number => {
  if (path.length < 2) return 0;
  return headingBetween(path[0]!, path[1]!);
};

const cardinalPathCount = (
  world: VillageWorld,
  gx: number,
  gz: number
): number => {
  let count = 0;
  for (const offset of CARDINAL_OFFSETS) {
    const nx = gx + offset.dx;
    const nz = gz + offset.dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
    if (getTileAt(world, nx, nz).hasPath) count += 1;
  }
  return count;
};

/** A plaza is a path tile with three or more cardinal path neighbors. */
export const isPlazaTile = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean => {
  if (!isInVillageBounds(gx, gz, world.width, world.height)) return false;
  const tile = getTileAt(world, gx, gz);
  if (!tile.hasPath) return false;
  return cardinalPathCount(world, gx, gz) >= 3;
};

/** True when any path entry of the building is a plaza tile. */
export const hasPlazaEntry = (
  world: VillageWorld,
  graph: VillagePathGraph,
  target: { id: string }
): boolean =>
  (graph.buildingEntries[target.id] ?? []).some((entry) =>
    isPlazaTile(world, entry.gx, entry.gz)
  );

export const buildVillagePathGraph = (
  world: VillageWorld
): VillagePathGraph => {
  const lanes = pedestrianSpace(world);
  const gardens = planGardens(world, lanes);
  const clear = gardens.length ? pedestrianSpace(world, gardens) : lanes;
  const nodes = new Set<string>();
  eachStoredTile(world, (coord, tile) => {
    if (!tile.hasPath) return;
    const center = laneStop(world, coord);
    if (clear(center, center, false)) nodes.add(tileKey(coord.gx, coord.gz));
  });

  const neighbors = new Map<string, VillagePathEdge[]>();
  for (const key of nodes) {
    const coord = parseTileKey(key);
    if (!coord) continue;
    const edges: VillagePathEdge[] = [];
    for (const step of NEIGHBOR_STEPS) {
      const gx = coord.gx + step.dx;
      const gz = coord.gz + step.dz;
      if (!isInVillageBounds(gx, gz, world.width, world.height)) continue;
      const neighborKey = tileKey(gx, gz);
      if (!nodes.has(neighborKey)) continue;
      if (
        step.diagonal &&
        diagonalIsBlocked(world, coord.gx, coord.gz, step.dx, step.dz)
      ) {
        continue;
      }
      if (!clear(laneStop(world, coord), laneStop(world, { gx, gz }), false))
        continue;
      edges.push({ to: { gx, gz }, cost: step.cost });
    }
    neighbors.set(key, edges);
  }

  const buildingEntries: Record<string, GridCoord[]> = {};
  for (const building of Object.values(world.buildings)) {
    const entries: GridCoord[] = [];
    if (
      isInVillageBounds(building.gx, building.gz, world.width, world.height) &&
      nodes.has(tileKey(building.gx, building.gz))
    ) {
      entries.push({ gx: building.gx, gz: building.gz });
    }
    for (const offset of CARDINAL_OFFSETS) {
      const gx = building.gx + offset.dx;
      const gz = building.gz + offset.dz;
      if (!isInVillageBounds(gx, gz, world.width, world.height)) continue;
      if (!nodes.has(tileKey(gx, gz))) continue;
      entries.push({ gx, gz });
    }
    // Approach the front door before side or rear tiles when several touch.
    const front = buildingFrontage(building, world.width, world.height);
    const frontKey = tileKey(front.gx, front.gz);
    entries.sort(
      (a, b) =>
        Number(tileKey(b.gx, b.gz) === frontKey) -
        Number(tileKey(a.gx, a.gz) === frontKey)
    );
    buildingEntries[building.id] = entries;
  }

  const approaches = new Map<string, Stop[] | null>();
  const approachFor: VillagePathGraph["approachFor"] = (id, entry) => {
    const building = world.buildings[id];
    // Sparse logical maps without building terrain only model lane service.
    if (
      !building ||
      !world.tiles[tileKey(building.gx, building.gz)] ||
      nodes.has(tileKey(building.gx, building.gz))
    )
      return undefined;
    const key = id + "/" + tileKey(entry.gx, entry.gz);
    if (!approaches.has(key))
      approaches.set(key, approach(world, building, entry, clear));
    return approaches.get(key);
  };
  return {
    nodes,
    neighbors,
    buildingEntries,
    clear,
    approachFor,
    gardens,
  };
};

export const pathTravelCost = (
  path: readonly GridCoord[],
  tileTraffic?: Record<string, number>
): number => {
  let cost = 0;
  for (let index = 1; index < path.length; index += 1) {
    const from = path[index - 1]!;
    const to = path[index]!;
    cost +=
      segmentLength(from, to) +
      CONGESTION_WEIGHT * trafficAt(tileTraffic, tileKey(to.gx, to.gz));
  }
  return cost;
};

export const findVillagePath = (
  graph: VillagePathGraph,
  from: GridCoord,
  to: GridCoord,
  tileTraffic?: Record<string, number>
): GridCoord[] | null => {
  const startKey = tileKey(from.gx, from.gz);
  const goalKey = tileKey(to.gx, to.gz);
  if (!graph.nodes.has(startKey) || !graph.nodes.has(goalKey)) return null;
  if (startKey === goalKey) return [{ gx: from.gx, gz: from.gz }];

  const dist = new Map<string, number>([[startKey, 0]]);
  const prev = new Map<string, string>();
  const queue = [startKey];

  while (queue.length > 0) {
    let bestIndex = 0;
    for (let index = 1; index < queue.length; index += 1) {
      const key = queue[index]!;
      const bestKey = queue[bestIndex]!;
      const keyDist = dist.get(key) ?? Infinity;
      const bestDist = dist.get(bestKey) ?? Infinity;
      if (keyDist < bestDist || (keyDist === bestDist && key < bestKey)) {
        bestIndex = index;
      }
    }
    const current = queue.splice(bestIndex, 1)[0]!;
    if (current === goalKey) break;

    for (const edge of graph.neighbors.get(current) ?? []) {
      const nextKey = tileKey(edge.to.gx, edge.to.gz);
      const step =
        edge.cost + CONGESTION_WEIGHT * trafficAt(tileTraffic, nextKey);
      const nextDist = (dist.get(current) ?? Infinity) + step;
      const known = dist.get(nextKey);
      if (known !== undefined && nextDist >= known - 1e-9) continue;
      dist.set(nextKey, nextDist);
      prev.set(nextKey, current);
      if (!queue.includes(nextKey)) queue.push(nextKey);
    }
  }

  if (!prev.has(goalKey)) return null;
  const reversed: GridCoord[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined = goalKey;
  while (cursor) {
    if (seen.has(cursor)) return null;
    seen.add(cursor);
    const coord = parseTileKey(cursor);
    if (!coord) return null;
    reversed.push({ gx: coord.gx, gz: coord.gz });
    if (cursor === startKey) break;
    cursor = prev.get(cursor);
  }
  reversed.reverse();
  if (tileKey(reversed[0]?.gx ?? -1, reversed[0]?.gz ?? -1) !== startKey) {
    return null;
  }
  return reversed;
};

export const bestEntryPath = (
  graph: VillagePathGraph,
  fromId: string,
  toId: string,
  tileTraffic?: Record<string, number>,
  visitMarket = false
): GridCoord[] | null => {
  const fromEntries = graph.buildingEntries[fromId] ?? [];
  const toEntries = graph.buildingEntries[toId] ?? [];
  let best: GridCoord[] | null = null;
  let bestCost = Infinity;
  for (const from of fromEntries) {
    if (visitMarket && graph.approachFor(fromId, from) === null) continue;
    for (const to of toEntries) {
      if (visitMarket && graph.approachFor(toId, to) === null) continue;
      const path = findVillagePath(graph, from, to, tileTraffic);
      if (!path) continue;
      const cost = pathTravelCost(path, tileTraffic);
      if (cost < bestCost - 1e-9) {
        bestCost = cost;
        best = path;
      }
    }
  }
  return best;
};

export const entriesReach = (
  graph: VillagePathGraph,
  fromEntries: readonly GridCoord[],
  toEntries: readonly GridCoord[]
): boolean => {
  for (const from of fromEntries) {
    for (const to of toEntries) {
      if (from.gx === to.gx && from.gz === to.gz) return true;
      if (findVillagePath(graph, from, to)) return true;
    }
  }
  return false;
};

export const computeBottlenecks = (
  world: VillageWorld,
  traffic: Record<string, number>
): VillageBottleneck[] => {
  const bottlenecks: VillageBottleneck[] = [];
  for (const [key, count] of Object.entries(traffic)) {
    if (count < 2) continue;
    const coord = parseTileKey(key);
    if (!coord) continue;
    const tile = getTileAt(world, coord.gx, coord.gz);
    bottlenecks.push({
      gx: coord.gx,
      gz: coord.gz,
      count,
      isBridge: isBridgeTile(tile),
      isGate: isGateTile(tile),
    });
  }
  bottlenecks.sort((a, b) => b.count - a.count || a.gx - b.gx || a.gz - b.gz);
  return bottlenecks;
};
