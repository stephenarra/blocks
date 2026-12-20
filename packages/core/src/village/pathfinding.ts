import { planGardens, type KitchenGarden } from "./gardens";
import { buildingFrontage } from "./places";
import {
  approach,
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

export const MEADOW_PATH_WEIGHT = 1.8;
export const WORN_MEADOW_PATH_WEIGHT = 1.35;
export const DAMP_MEADOW_PATH_WEIGHT = 2.3;

export interface VillagePathGraph {
  gardens: KitchenGarden[];
  clear: ReturnType<typeof pedestrianSpace>;
  approachFor: (id: string, entry: GridCoord) => Stop[] | null | undefined;
  nodes: ReadonlySet<string>;
  neighbors: ReadonlyMap<string, readonly VillagePathEdge[]>;
  buildingEntries: Readonly<Record<string, readonly GridCoord[]>>;
  /** Unpaved land nodes that can be worn into desire paths. */
  unpaved: ReadonlySet<string>;
  /** Unpaved land nodes adjacent to water (damp bank walking). */
  damp: ReadonlySet<string>;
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

const clampWear = (wear: number | undefined): number => {
  if (typeof wear !== "number" || !Number.isFinite(wear)) return 0;
  return Math.max(0, Math.min(1, wear));
};

/** True for unpaved land tiles that touch open water on a cardinal side. */
export const isDampMeadowTile = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean => {
  const tile = getTileAt(world, gx, gz);
  if (tile.hasPath || tile.terrain === "water") return false;
  return CARDINAL_OFFSETS.some(
    (offset) =>
      getTileAt(world, gx + offset.dx, gz + offset.dz).terrain === "water"
  );
};

/** Terrain travel multiplier used by routing and path cost estimates. */
export const tileTravelWeight = (
  world: VillageWorld,
  gx: number,
  gz: number,
  wear?: number
): number => {
  const tile = getTileAt(world, gx, gz);
  if (tile.hasPath) return 1;
  if (tile.terrain === "water") return MEADOW_PATH_WEIGHT;
  if (isDampMeadowTile(world, gx, gz)) return DAMP_MEADOW_PATH_WEIGHT;
  const w = clampWear(wear);
  return (
    MEADOW_PATH_WEIGHT -
    (MEADOW_PATH_WEIGHT - WORN_MEADOW_PATH_WEIGHT) * w
  );
};

/** Dynamic edge multiplier for an unpaved meadow node at the given wear. */
const edgeWearScale = (graph: VillagePathGraph, key: string, wear?: number): number => {
  if (!graph.unpaved.has(key) || graph.damp.has(key)) return 1;
  const w = clampWear(wear);
  if (w <= 0) return 1;
  return (
    (MEADOW_PATH_WEIGHT -
      (MEADOW_PATH_WEIGHT - WORN_MEADOW_PATH_WEIGHT) * w) /
    MEADOW_PATH_WEIGHT
  );
};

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

const pathGraphCache = new WeakMap<
  VillageWorld,
  { fingerprint: string; graph: VillagePathGraph }
>();

const worldPathFingerprint = (world: VillageWorld): string => {
  let h1 = 2166136261;
  let count = 0;
  for (const key in world.tiles) {
    const t = world.tiles[key];
    if (!t) continue;
    count += 1;
    for (let i = 0; i < key.length; i += 1) {
      h1 ^= key.charCodeAt(i);
      h1 = Math.imul(h1, 16777619);
    }
    const flags =
      (t.hasPath ? 1 : 0) |
      (t.hasWall ? 2 : 0) |
      (t.terrain === "water" ? 4 : 0) |
      (t.foliage === "trees" ? 8 : t.foliage === "flowers" ? 16 : 0) |
      ((t.elevation & 7) << 5);
    h1 ^= flags;
    h1 = Math.imul(h1, 16777619);
  }
  let bCount = 0;
  for (const id in world.buildings) {
    const b = world.buildings[id];
    if (!b) continue;
    bCount += 1;
    h1 ^= (b.gx << 8) ^ b.gz ^ (b.rotation << 16) ^ b.kind.charCodeAt(0);
    h1 = Math.imul(h1, 16777619);
  }
  return `${world.width}x${world.height}:${count}:${bCount}:${h1 >>> 0}`;
};

export const buildVillagePathGraph = (
  world: VillageWorld
): VillagePathGraph => {
  const fingerprint = worldPathFingerprint(world);
  const cached = pathGraphCache.get(world);
  if (cached && cached.fingerprint === fingerprint) return cached.graph;
  const lanes = pedestrianSpace(world);
  const gardens = planGardens(world, lanes);
  const clear = gardens.length ? pedestrianSpace(world, gardens) : lanes;
  const buildingCells = new Set(
    Object.values(world.buildings).map((building) =>
      tileKey(building.gx, building.gz)
    )
  );
  const cornerPassable = (gx: number, gz: number): boolean => {
    if (!isInVillageBounds(gx, gz, world.width, world.height)) return true;
    const tile = getTileAt(world, gx, gz);
    if (tile.hasPath) return true;
    return (
      tile.terrain !== "water" &&
      !tile.hasWall &&
      tile.foliage !== "trees" &&
      !buildingCells.has(tileKey(gx, gz))
    );
  };
  const diagonalCornersClosed = (
    gx: number,
    gz: number,
    dx: number,
    dz: number
  ): boolean =>
    !cornerPassable(gx + dx, gz) || !cornerPassable(gx, gz + dz);
  const nodes = new Set<string>();
  const unpaved = new Set<string>();
  const damp = new Set<string>();
  eachStoredTile(world, (coord, tile) => {
    const key = tileKey(coord.gx, coord.gz);
    const isPath = tile.hasPath;
    const openMeadow =
      tile.terrain !== "water" &&
      !tile.hasWall &&
      tile.foliage !== "trees" &&
      !buildingCells.has(key);
    if (!isPath && !openMeadow) return;
    const center = laneStop(world, coord);
    if (!clear(center, center, false)) return;
    nodes.add(key);
    if (!isPath) {
      unpaved.add(key);
      if (isDampMeadowTile(world, coord.gx, coord.gz)) damp.add(key);
    }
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
        (diagonalIsBlocked(world, coord.gx, coord.gz, step.dx, step.dz) ||
          ((unpaved.has(key) || unpaved.has(neighborKey)) &&
            diagonalCornersClosed(coord.gx, coord.gz, step.dx, step.dz)))
      ) {
        continue;
      }
      if (!clear(laneStop(world, coord), laneStop(world, { gx, gz }), false))
        continue;
      const weight = !unpaved.has(neighborKey)
        ? 1
        : damp.has(neighborKey)
          ? DAMP_MEADOW_PATH_WEIGHT
          : MEADOW_PATH_WEIGHT;
      edges.push({ to: { gx, gz }, cost: step.cost * weight });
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
  const graph: VillagePathGraph = {
    nodes,
    neighbors,
    buildingEntries,
    clear,
    approachFor,
    gardens,
    unpaved,
    damp,
  };
  pathGraphCache.set(world, { fingerprint, graph });
  return graph;
};

const destinationWeight = (
  graph: VillagePathGraph | undefined,
  key: string,
  wear?: number
): number => {
  if (!graph?.unpaved?.has(key)) return 1;
  if (graph.damp.has(key)) return DAMP_MEADOW_PATH_WEIGHT;
  const w = clampWear(wear);
  return (
    MEADOW_PATH_WEIGHT -
    (MEADOW_PATH_WEIGHT - WORN_MEADOW_PATH_WEIGHT) * w
  );
};

export const pathTravelCost = (
  path: readonly GridCoord[],
  tileTraffic?: Record<string, number>,
  graph?: VillagePathGraph,
  tileWear?: Record<string, number>
): number => {
  let cost = 0;
  for (let index = 1; index < path.length; index += 1) {
    const from = path[index - 1]!;
    const to = path[index]!;
    const key = tileKey(to.gx, to.gz);
    cost +=
      segmentLength(from, to) * destinationWeight(graph, key, tileWear?.[key]) +
      CONGESTION_WEIGHT * trafficAt(tileTraffic, key);
  }
  return cost;
};

interface HeapItem {
  key: string;
  distance: number;
}

const heapLess = (a: HeapItem, b: HeapItem): boolean =>
  a.distance < b.distance - 1e-12 ||
  (Math.abs(a.distance - b.distance) <= 1e-12 && a.key < b.key);

const heapPush = (heap: HeapItem[], item: HeapItem): void => {
  heap.push(item);
  let index = heap.length - 1;
  while (index > 0) {
    const parent = (index - 1) >> 1;
    const current = heap[index]!;
    const up = heap[parent]!;
    if (!heapLess(current, up)) break;
    heap[index] = up;
    heap[parent] = current;
    index = parent;
  }
};

const heapPop = (heap: HeapItem[]): HeapItem | undefined => {
  if (heap.length === 0) return undefined;
  const first = heap[0]!;
  const last = heap.pop()!;
  if (heap.length === 0) return first;
  heap[0] = last;
  let index = 0;
  while (true) {
    const left = index * 2 + 1;
    const right = left + 1;
    let smallest = index;
    if (left < heap.length && heapLess(heap[left]!, heap[smallest]!)) {
      smallest = left;
    }
    if (right < heap.length && heapLess(heap[right]!, heap[smallest]!)) {
      smallest = right;
    }
    if (smallest === index) break;
    const swap = heap[index]!;
    heap[index] = heap[smallest]!;
    heap[smallest] = swap;
    index = smallest;
  }
  return first;
};

export const findVillagePath = (
  graph: VillagePathGraph,
  from: GridCoord,
  to: GridCoord,
  tileTraffic?: Record<string, number>,
  tileWear?: Record<string, number>
): GridCoord[] | null => {
  const startKey = tileKey(from.gx, from.gz);
  const goalKey = tileKey(to.gx, to.gz);
  if (!graph.nodes.has(startKey) || !graph.nodes.has(goalKey)) return null;
  if (startKey === goalKey) return [{ gx: from.gx, gz: from.gz }];

  const dist = new Map<string, number>([[startKey, 0]]);
  const prev = new Map<string, string>();
  const done = new Set<string>();
  const queue: HeapItem[] = [{ key: startKey, distance: 0 }];

  while (queue.length > 0) {
    const current = heapPop(queue);
    if (!current) break;
    if (done.has(current.key)) continue;
    if (current.distance > (dist.get(current.key) ?? Infinity) + 1e-9) continue;
    done.add(current.key);
    if (current.key === goalKey) break;

    for (const edge of graph.neighbors.get(current.key) ?? []) {
      const nextKey = tileKey(edge.to.gx, edge.to.gz);
      if (done.has(nextKey)) continue;
      const step =
        edge.cost * edgeWearScale(graph, nextKey, tileWear?.[nextKey]) +
        CONGESTION_WEIGHT * trafficAt(tileTraffic, nextKey);
      const nextDist = current.distance + step;
      const known = dist.get(nextKey);
      if (known !== undefined && nextDist >= known - 1e-9) continue;
      dist.set(nextKey, nextDist);
      prev.set(nextKey, current.key);
      heapPush(queue, { key: nextKey, distance: nextDist });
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

/**
 * Lightweight 20x20 grid Dijkstra for legacy shared-room Dusk paths so they funnel
 * across intact bridges, follow roads, and route around walls unless the
 * chokepoint is sealed (in which case they march up and chew through the wall).
 */
export const nextLandStep = (
  world: VillageWorld,
  from: GridCoord,
  goal: GridCoord,
  wallHp: Record<string, number>,
  bridgeHp: Record<string, number>,
  bridgeMaxHp = 4,
  throughWalls = true
): GridCoord | null => {
  if (from.gx === goal.gx && from.gz === goal.gz) return null;
  const startKey = tileKey(from.gx, from.gz);
  const goalKey = tileKey(goal.gx, goal.gz);
  const dist = new Map<string, number>([[startKey, 0]]);
  const parent = new Map<string, string>();
  const open: Array<{ gx: number; gz: number; cost: number }> = [
    { gx: from.gx, gz: from.gz, cost: 0 },
  ];

  while (open.length > 0) {
    let bestIdx = 0;
    for (let i = 1; i < open.length; i += 1) {
      if (open[i]!.cost < open[bestIdx]!.cost) bestIdx = i;
    }
    const cur = open.splice(bestIdx, 1)[0]!;
    const curKey = tileKey(cur.gx, cur.gz);
    if (cur.cost > (dist.get(curKey) ?? Infinity)) continue;
    if (curKey === goalKey) break;

    for (const step of CARDINAL_OFFSETS) {
      const nx = cur.gx + step.dx;
      const nz = cur.gz + step.dz;
      if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
      const nKey = tileKey(nx, nz);
      const tile = getTileAt(world, nx, nz);
      if (tile.elevation >= 2) continue;

      let stepCost = 1;
      if (tile.terrain === "water") {
        if (!tile.hasPath || (bridgeHp[nKey] ?? bridgeMaxHp) <= 0) {
          continue;
        }
        stepCost = 0.95;
      } else if (tile.hasWall && (wallHp[nKey] ?? 0) > 0) {
        if (!throughWalls && !tile.hasPath) continue;
        // A gate stays open. A solid wall is a step only when this walker chews through it.
        stepCost = !throughWalls && tile.hasPath ? 0.85 : 2.5;
      } else if (tile.hasPath) {
        stepCost = 0.85;
      }

      const nextCost = cur.cost + stepCost;
      if (nextCost + 1e-6 < (dist.get(nKey) ?? Infinity)) {
        dist.set(nKey, nextCost);
        parent.set(nKey, curKey);
        open.push({ gx: nx, gz: nz, cost: nextCost });
      }
    }
  }

  if (!parent.has(goalKey)) return null;
  let stepKey = goalKey;
  while (parent.get(stepKey) && parent.get(stepKey) !== startKey) {
    stepKey = parent.get(stepKey)!;
  }
  return parseTileKey(stepKey);
};

export const bestEntryPath = (
  graph: VillagePathGraph,
  fromId: string,
  toId: string,
  tileTraffic?: Record<string, number>,
  visitMarket = false,
  tileWear?: Record<string, number>
): GridCoord[] | null => {
  const fromEntries = graph.buildingEntries[fromId] ?? [];
  const toEntries = graph.buildingEntries[toId] ?? [];
  let best: GridCoord[] | null = null;
  let bestCost = Infinity;
  for (const from of fromEntries) {
    if (visitMarket && graph.approachFor(fromId, from) === null) continue;
    for (const to of toEntries) {
      if (visitMarket && graph.approachFor(toId, to) === null) continue;
      const path = findVillagePath(graph, from, to, tileTraffic, tileWear);
      if (!path) continue;
      const cost = pathTravelCost(path, tileTraffic, graph, tileWear);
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
