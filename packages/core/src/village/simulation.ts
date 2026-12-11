import {
  elevationToWorldY,
  getTileAt,
  gridToWorldXZ,
  isInVillageBounds,
  parseTileKey,
  tileKey,
  VILLAGE_COLORS,
  type GridCoord,
  type VillageBuilding,
  type VillageColorId,
  type VillageTile,
  type VillageWorld,
} from "./schema";

const CARDINAL_COST = 1;
const DIAGONAL_COST = 1.414;
const CONGESTION_WEIGHT = 0.35;
const MAX_DT = 0.25;
const MAX_PINS = 6;
const PIN_INTERVAL_BASE = 5.5;
const PIN_INTERVAL_MIN = 3.4;
const DISPATCH_COOLDOWN = 1.2;
const MAX_VILLAGERS_PER_COTTAGE = 2;
const WALK_SPEED = 1.05;
const CROWD_SPEED_SCALE = 0.8;
const BRIDGE_ARCH_HEIGHT = 0.22;
const BOB_RATE = 3.4;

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
  nodes: ReadonlySet<string>;
  neighbors: ReadonlyMap<string, readonly VillagePathEdge[]>;
  buildingEntries: Readonly<Record<string, readonly GridCoord[]>>;
}

export interface VillageAgent {
  id: string;
  color: VillageColorId;
  homeId: string;
  targetId: string;
  path: GridCoord[];
  segmentIndex: number;
  segmentT: number;
  speed: number;
  returning: boolean;
  worldX: number;
  worldY: number;
  worldZ: number;
  heading: number;
  bobPhase: number;
}

export interface DestinationDemand {
  buildingId: string;
  color: VillageColorId;
  pins: number;
  maxPins: number;
  spawnTimer: number;
  congestionScore: number;
}

export interface VillageBottleneck {
  gx: number;
  gz: number;
  count: number;
  isBridge: boolean;
  isGate: boolean;
}

export interface VillageSimState {
  elapsed: number;
  agents: VillageAgent[];
  demands: Record<string, DestinationDemand>;
  servedCount: number;
  activeTrips: number;
  tileTraffic: Record<string, number>;
  bottlenecks: VillageBottleneck[];
  nextAgentSeq: number;
  /** Sim elapsed time when each cottage may dispatch its next villager. */
  dispatchReadyAt: Record<string, number>;
}

export interface VillageDiagnostics {
  buildingCount: number;
  cottageCount: number;
  destinationCount: number;
  pathTileCount: number;
  bridgeCount: number;
  gateCount: number;
  wallCount: number;
  treeCount: number;
  connectedDestinations: string[];
  disconnectedBuildings: Array<{
    id: string;
    kind: string;
    color: VillageColorId;
    gx: number;
    gz: number;
  }>;
  bottlenecks: VillageBottleneck[];
  servedCount: number;
  activeAgents: number;
  summary: string;
}

interface StrollPlan {
  path: GridCoord[];
  homeId: string;
  targetId: string;
  color: VillageColorId;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const clampDt = (dt: number): number => {
  if (!Number.isFinite(dt) || dt <= 0) return 0;
  return Math.min(MAX_DT, dt);
};

const pinInterval = (servedCount: number): number => {
  const served = Number.isFinite(servedCount) ? Math.max(0, servedCount) : 0;
  const bonus = Math.min(served, 48) * 0.045;
  return Math.max(PIN_INTERVAL_MIN, PIN_INTERVAL_BASE - bonus);
};

const isSolidWall = (tile: VillageTile): boolean =>
  tile.hasWall && !tile.hasPath;

const isBridgeTile = (tile: VillageTile): boolean =>
  tile.terrain === "water" && tile.hasPath;

const isGateTile = (tile: VillageTile): boolean => tile.hasWall && tile.hasPath;

const isDestinationKind = (kind: VillageBuilding["kind"]): boolean =>
  kind === "market" || kind === "mill";

const byId = (a: { id: string }, b: { id: string }): number =>
  a.id.localeCompare(b.id);

const isSandboxAgent = (agent: VillageAgent): boolean =>
  agent.homeId.startsWith("scenic:") || agent.targetId.startsWith("stroll:");

const trafficAt = (
  traffic: Record<string, number> | undefined,
  key: string
): number => {
  const value = traffic?.[key] ?? 0;
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value;
};

const eachStoredTile = (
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

const segmentLength = (from: GridCoord, to: GridCoord): number =>
  from.gx !== to.gx && from.gz !== to.gz ? DIAGONAL_COST : CARDINAL_COST;

const occupiedTile = (agent: VillageAgent): GridCoord | null => {
  if (agent.path.length === 0) return null;
  const last = agent.path.length - 1;
  const index = Math.max(0, Math.min(agent.segmentIndex, last));
  if (index < last && agent.segmentT >= 0.5) {
    return agent.path[index + 1] ?? agent.path[index] ?? null;
  }
  return agent.path[index] ?? null;
};

const countTraffic = (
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

const headingBetween = (from: GridCoord, to: GridCoord): number =>
  Math.atan2(to.gx - from.gx, to.gz - from.gz);

const initialHeading = (path: readonly GridCoord[]): number => {
  if (path.length < 2) return 0;
  return headingBetween(path[0]!, path[1]!);
};

const sandboxTarget = (cottageCount: number, pathTileCount: number): number =>
  Math.floor(Math.min(16, Math.max(2, cottageCount * 2 + pathTileCount / 6)));

const countLabel = (
  count: number,
  singular: string,
  plural = `${singular}s`
): string => `${count} ${count === 1 ? singular : plural}`;

export const createVillageSimState = (): VillageSimState => ({
  elapsed: 0,
  agents: [],
  demands: {},
  servedCount: 0,
  activeTrips: 0,
  tileTraffic: {},
  bottlenecks: [],
  nextAgentSeq: 1,
  dispatchReadyAt: {},
});

export const buildVillagePathGraph = (
  world: VillageWorld
): VillagePathGraph => {
  const nodes = new Set<string>();
  eachStoredTile(world, (coord, tile) => {
    if (tile.hasPath) nodes.add(tileKey(coord.gx, coord.gz));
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
    buildingEntries[building.id] = entries;
  }

  return { nodes, neighbors, buildingEntries };
};

const pathTravelCost = (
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

const bestEntryPath = (
  graph: VillagePathGraph,
  fromId: string,
  toId: string,
  tileTraffic?: Record<string, number>
): GridCoord[] | null => {
  const fromEntries = graph.buildingEntries[fromId] ?? [];
  const toEntries = graph.buildingEntries[toId] ?? [];
  let best: GridCoord[] | null = null;
  let bestCost = Infinity;
  for (const from of fromEntries) {
    for (const to of toEntries) {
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

const entriesReach = (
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

const cloneAgent = (agent: VillageAgent): VillageAgent => ({
  ...agent,
  path: agent.path.map((coord) => ({ gx: coord.gx, gz: coord.gz })),
});

const poseAgent = (
  agent: VillageAgent,
  world: VillageWorld,
  dt: number
): VillageAgent => {
  const posed: VillageAgent = {
    ...agent,
    bobPhase: agent.bobPhase + dt * BOB_RATE,
  };
  if (posed.path.length === 0) return posed;
  const last = posed.path.length - 1;
  const index = Math.max(0, Math.min(posed.segmentIndex, last));
  const from = posed.path[index]!;
  const to = posed.path[Math.min(last, index + 1)]!;
  const t = index >= last ? 0 : clamp01(posed.segmentT);
  const [x0, z0] = gridToWorldXZ(from.gx, from.gz, world.width, world.height);
  const [x1, z1] = gridToWorldXZ(to.gx, to.gz, world.width, world.height);
  posed.worldX = x0 + (x1 - x0) * t;
  posed.worldZ = z0 + (z1 - z0) * t;
  const fromTile = getTileAt(world, from.gx, from.gz);
  const toTile = getTileAt(world, to.gx, to.gz);
  const y0 = elevationToWorldY(fromTile.elevation);
  const y1 = elevationToWorldY(toTile.elevation);
  let worldY = y0 + (y1 - y0) * t;
  const crossingBridge =
    index < last && (isBridgeTile(fromTile) || isBridgeTile(toTile));
  if (crossingBridge) worldY += BRIDGE_ARCH_HEIGHT * Math.sin(Math.PI * t);
  posed.worldY = worldY;
  if (from.gx !== to.gx || from.gz !== to.gz) {
    posed.heading = Math.atan2(x1 - x0, z1 - z0);
  }
  return posed;
};

const advanceAgent = (
  agent: VillageAgent,
  dt: number,
  traffic: Record<string, number>
): VillageAgent => {
  const next = cloneAgent(agent);
  if (next.path.length <= 1) {
    next.segmentIndex = 0;
    next.segmentT = 0;
    return next;
  }
  let index = Math.max(0, Math.min(next.segmentIndex, next.path.length - 1));
  let t = index >= next.path.length - 1 ? 0 : clamp01(next.segmentT);
  let distance = Math.max(0, next.speed) * dt;
  const occupied = occupiedTile(next);
  if (occupied && trafficAt(traffic, tileKey(occupied.gx, occupied.gz)) >= 2) {
    distance *= CROWD_SPEED_SCALE;
  }
  while (distance > 1e-8 && index < next.path.length - 1) {
    const from = next.path[index]!;
    const to = next.path[index + 1]!;
    const length = segmentLength(from, to);
    const remain = (1 - t) * length;
    if (distance + 1e-9 >= remain) {
      distance -= remain;
      index += 1;
      t = 0;
    } else {
      t += distance / length;
      distance = 0;
    }
  }
  if (index >= next.path.length - 1) {
    next.segmentIndex = next.path.length - 1;
    next.segmentT = 0;
  } else {
    next.segmentIndex = index;
    next.segmentT = t;
  }
  return next;
};

const hasArrived = (agent: VillageAgent): boolean =>
  agent.path.length === 0 || agent.segmentIndex >= agent.path.length - 1;

const makeAgent = (
  world: VillageWorld,
  seq: number,
  plan: {
    color: VillageColorId;
    homeId: string;
    targetId: string;
    path: GridCoord[];
  }
): VillageAgent => {
  const start = plan.path[0] ?? { gx: 0, gz: 0 };
  const [worldX, worldZ] = gridToWorldXZ(
    start.gx,
    start.gz,
    world.width,
    world.height
  );
  const tile = getTileAt(world, start.gx, start.gz);
  return {
    id: `villager-${seq}`,
    color: plan.color,
    homeId: plan.homeId,
    targetId: plan.targetId,
    path: plan.path.map((coord) => ({ gx: coord.gx, gz: coord.gz })),
    segmentIndex: 0,
    segmentT: 0,
    speed: WALK_SPEED,
    returning: false,
    worldX,
    worldY: elevationToWorldY(tile.elevation),
    worldZ,
    heading: initialHeading(plan.path),
    bobPhase: (seq % 8) * 0.65,
  };
};

const linkedBuildings = (
  world: VillageWorld,
  graph: VillagePathGraph
): VillageBuilding[] =>
  Object.values(world.buildings)
    .filter((building) => (graph.buildingEntries[building.id]?.length ?? 0) > 0)
    .sort(byId);

const chooseStroll = (
  world: VillageWorld,
  graph: VillagePathGraph,
  seq: number
): StrollPlan | null => {
  const buildings = linkedBuildings(world, graph);
  if (buildings.length >= 2) {
    for (let attempt = 0; attempt < buildings.length; attempt += 1) {
      const home = buildings[(seq + attempt) % buildings.length]!;
      const dest = buildings[(seq + attempt + 1) % buildings.length]!;
      if (home.id === dest.id) continue;
      const path = bestEntryPath(graph, home.id, dest.id);
      if (!path || path.length === 0) continue;
      return {
        path,
        homeId: home.id,
        targetId: `stroll:${dest.id}`,
        color: home.color,
      };
    }
  }

  const nodes = [...graph.nodes].sort();
  if (nodes.length >= 2) {
    const tries = Math.min(8, nodes.length);
    for (let attempt = 0; attempt < tries; attempt += 1) {
      const startKey = nodes[(seq + attempt) % nodes.length]!;
      const goalKey = nodes[(seq * 2 + attempt + 1) % nodes.length]!;
      if (startKey === goalKey) continue;
      const from = parseTileKey(startKey);
      const to = parseTileKey(goalKey);
      if (!from || !to) continue;
      const path = findVillagePath(graph, from, to);
      if (!path || path.length < 2) continue;
      return {
        path,
        homeId: `scenic:${startKey}`,
        targetId: `stroll:${goalKey}`,
        color: VILLAGE_COLORS[seq % VILLAGE_COLORS.length] ?? "terracotta",
      };
    }
  }

  if (nodes.length === 1) {
    const only = parseTileKey(nodes[0]!);
    if (!only) return null;
    return {
      path: [only],
      homeId: `scenic:${nodes[0]!}`,
      targetId: `stroll:${nodes[0]!}`,
      color: VILLAGE_COLORS[seq % VILLAGE_COLORS.length] ?? "terracotta",
    };
  }
  return null;
};

const retargetStroll = (
  agent: VillageAgent,
  world: VillageWorld,
  graph: VillagePathGraph,
  seq: number
): VillageAgent => {
  const origin = agent.path[agent.path.length - 1];
  if (!origin) {
    return { ...agent, segmentIndex: 0, segmentT: 0, returning: false };
  }
  const buildings = linkedBuildings(world, graph);
  for (let attempt = 0; attempt < buildings.length; attempt += 1) {
    const dest = buildings[(seq + attempt) % buildings.length]!;
    const targetId = `stroll:${dest.id}`;
    if (targetId === agent.targetId && buildings.length > 1) continue;
    for (const entry of graph.buildingEntries[dest.id] ?? []) {
      const path = findVillagePath(graph, origin, entry);
      if (!path || path.length < 2) continue;
      return {
        ...agent,
        path,
        targetId,
        segmentIndex: 0,
        segmentT: 0,
        returning: false,
      };
    }
  }

  const nodes = [...graph.nodes].sort();
  for (let attempt = 0; attempt < nodes.length; attempt += 1) {
    const key = nodes[(seq + attempt) % nodes.length]!;
    if (key === tileKey(origin.gx, origin.gz)) continue;
    const goal = parseTileKey(key);
    if (!goal) continue;
    const path = findVillagePath(graph, origin, goal);
    if (!path || path.length < 2) continue;
    return {
      ...agent,
      path,
      targetId: `stroll:${key}`,
      segmentIndex: 0,
      segmentT: 0,
      returning: false,
    };
  }

  return {
    ...agent,
    path: [{ gx: origin.gx, gz: origin.gz }],
    segmentIndex: 0,
    segmentT: 0,
    returning: false,
  };
};

const runSandbox = (
  world: VillageWorld,
  graph: VillagePathGraph,
  agents: VillageAgent[],
  dt: number,
  nextAgentSeq: number,
  traffic: Record<string, number>
): { agents: VillageAgent[]; nextAgentSeq: number } => {
  const cottages = Object.values(world.buildings).filter(
    (building) => building.kind === "cottage"
  ).length;
  const target =
    graph.nodes.size === 0 ? 0 : sandboxTarget(cottages, graph.nodes.size);
  let seq = nextAgentSeq;
  const moving: VillageAgent[] = [];
  for (const agent of agents.filter(isSandboxAgent)) {
    const walked = advanceAgent(agent, dt, traffic);
    if (hasArrived(walked)) {
      const salt = seq;
      seq += 1;
      moving.push(retargetStroll(walked, world, graph, salt));
    } else {
      moving.push(walked);
    }
  }
  while (moving.length < target) {
    const plan = chooseStroll(world, graph, seq);
    if (!plan) break;
    moving.push(makeAgent(world, seq, plan));
    seq += 1;
  }
  return { agents: moving.slice(0, target), nextAgentSeq: seq };
};

const syncDemands = (
  world: VillageWorld,
  previous: Record<string, DestinationDemand>,
  servedCount: number,
  dt: number
): Record<string, DestinationDemand> => {
  const demands: Record<string, DestinationDemand> = {};
  const destinations = Object.values(world.buildings)
    .filter((building) => isDestinationKind(building.kind))
    .sort(byId);
  for (const destination of destinations) {
    const existing = previous[destination.id];
    const interval = pinInterval(servedCount);
    const demand: DestinationDemand = existing
      ? {
          ...existing,
          buildingId: destination.id,
          color: destination.color,
          maxPins: MAX_PINS,
          pins: Math.max(0, Math.min(MAX_PINS, existing.pins)),
        }
      : {
          buildingId: destination.id,
          color: destination.color,
          pins: 0,
          maxPins: MAX_PINS,
          spawnTimer: interval,
          congestionScore: 0,
        };
    if (demand.pins < MAX_PINS) {
      demand.spawnTimer -= dt;
      while (demand.spawnTimer <= 0 && demand.pins < MAX_PINS) {
        demand.pins += 1;
        demand.spawnTimer += interval;
      }
    } else {
      demand.spawnTimer = interval;
    }
    demands[destination.id] = demand;
  }
  return demands;
};

const scoreCongestion = (
  graph: VillagePathGraph,
  demands: Record<string, DestinationDemand>,
  traffic: Record<string, number>
): void => {
  for (const demand of Object.values(demands)) {
    let score = 0;
    for (const entry of graph.buildingEntries[demand.buildingId] ?? []) {
      score = Math.max(score, trafficAt(traffic, tileKey(entry.gx, entry.gz)));
    }
    demand.congestionScore = score;
  }
};

const pickDestination = (
  cottage: VillageBuilding,
  destinations: readonly VillageBuilding[],
  demands: Record<string, DestinationDemand>,
  agents: readonly VillageAgent[],
  graph: VillagePathGraph,
  traffic: Record<string, number>
): VillageBuilding | null => {
  const candidates = destinations.filter((destination) => {
    if (destination.color !== cottage.color) return false;
    const demand = demands[destination.id];
    if (!demand || demand.pins <= 0) return false;
    const inbound = agents.filter(
      (agent) => agent.targetId === destination.id && !agent.returning
    ).length;
    if (inbound >= demand.pins) return false;
    const path = bestEntryPath(graph, cottage.id, destination.id, traffic);
    return path !== null && path.length > 0;
  });
  candidates.sort((a, b) => {
    const pinDelta = (demands[b.id]?.pins ?? 0) - (demands[a.id]?.pins ?? 0);
    if (pinDelta !== 0) return pinDelta;
    return a.id.localeCompare(b.id);
  });
  return candidates[0] ?? null;
};

const runFlow = (
  world: VillageWorld,
  graph: VillagePathGraph,
  agents: VillageAgent[],
  previousDemands: Record<string, DestinationDemand>,
  servedCount: number,
  dt: number,
  elapsed: number,
  nextAgentSeq: number,
  dispatchReadyAt: Record<string, number>,
  traffic: Record<string, number>
): {
  agents: VillageAgent[];
  demands: Record<string, DestinationDemand>;
  servedCount: number;
  nextAgentSeq: number;
  dispatchReadyAt: Record<string, number>;
} => {
  const demands = syncDemands(world, previousDemands, servedCount, dt);
  let served = servedCount;
  let seq = nextAgentSeq;
  const readyAt = { ...dispatchReadyAt };
  const moving: VillageAgent[] = [];

  for (const agent of agents.filter(
    (candidate) => !isSandboxAgent(candidate)
  )) {
    const home = world.buildings[agent.homeId];
    const target = world.buildings[agent.targetId];
    if (!home || !target) continue;
    const walked = advanceAgent(agent, dt, traffic);
    if (!hasArrived(walked)) {
      moving.push(walked);
      continue;
    }
    if (!walked.returning) {
      const demand = demands[walked.targetId];
      if (demand && demand.pins > 0) {
        demand.pins -= 1;
        served += 1;
      }
      if (walked.path.length <= 1) continue;
      moving.push({
        ...walked,
        path: [...walked.path].reverse(),
        segmentIndex: 0,
        segmentT: 0,
        returning: true,
      });
      continue;
    }
  }

  const cottages = Object.values(world.buildings)
    .filter((building) => building.kind === "cottage")
    .sort(byId);
  const destinations = Object.values(world.buildings)
    .filter((building) => isDestinationKind(building.kind))
    .sort(byId);

  for (const cottage of cottages) {
    const active = moving.filter((agent) => agent.homeId === cottage.id).length;
    if (active >= MAX_VILLAGERS_PER_COTTAGE) continue;
    if ((readyAt[cottage.id] ?? 0) > elapsed) continue;
    const destination = pickDestination(
      cottage,
      destinations,
      demands,
      moving,
      graph,
      traffic
    );
    if (!destination) continue;
    const path = bestEntryPath(graph, cottage.id, destination.id, traffic);
    if (!path || path.length === 0) continue;
    moving.push(
      makeAgent(world, seq, {
        color: cottage.color,
        homeId: cottage.id,
        targetId: destination.id,
        path,
      })
    );
    seq += 1;
    readyAt[cottage.id] = elapsed + DISPATCH_COOLDOWN;
  }

  scoreCongestion(graph, demands, countTraffic(moving));
  return {
    agents: moving,
    demands,
    servedCount: served,
    nextAgentSeq: seq,
    dispatchReadyAt: readyAt,
  };
};

const computeBottlenecks = (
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

export const stepVillageSim = (
  sim: VillageSimState,
  world: VillageWorld,
  dt: number
): VillageSimState => {
  const stepDt = clampDt(dt);
  const elapsed = sim.elapsed + stepDt;
  const graph = buildVillagePathGraph(world);
  const existing = sim.agents.map(cloneAgent);
  const trafficBefore = countTraffic(existing);
  const readyAt = { ...(sim.dispatchReadyAt ?? {}) };

  let agents: VillageAgent[];
  let demands: Record<string, DestinationDemand>;
  let servedCount = sim.servedCount;
  let nextAgentSeq = sim.nextAgentSeq;
  let dispatchReadyAt = readyAt;

  if (world.mode === "sandbox") {
    const sandbox = runSandbox(
      world,
      graph,
      existing,
      stepDt,
      nextAgentSeq,
      trafficBefore
    );
    agents = sandbox.agents;
    nextAgentSeq = sandbox.nextAgentSeq;
    demands = {};
  } else {
    const flow = runFlow(
      world,
      graph,
      existing,
      sim.demands,
      servedCount,
      stepDt,
      elapsed,
      nextAgentSeq,
      readyAt,
      trafficBefore
    );
    agents = flow.agents;
    demands = flow.demands;
    servedCount = flow.servedCount;
    nextAgentSeq = flow.nextAgentSeq;
    dispatchReadyAt = flow.dispatchReadyAt;
  }

  const posed = agents.map((agent) => poseAgent(agent, world, stepDt));
  const tileTraffic = countTraffic(posed);
  return {
    elapsed,
    agents: posed,
    demands,
    servedCount,
    activeTrips: world.mode === "flow" ? posed.length : 0,
    tileTraffic,
    bottlenecks: computeBottlenecks(world, tileTraffic),
    nextAgentSeq,
    dispatchReadyAt,
  };
};

export const inspectVillageDiagnostics = (
  world: VillageWorld,
  sim?: VillageSimState
): VillageDiagnostics => {
  const graph = buildVillagePathGraph(world);
  const buildings = Object.values(world.buildings).sort(byId);
  const cottages = buildings.filter((building) => building.kind === "cottage");
  const destinations = buildings.filter((building) =>
    isDestinationKind(building.kind)
  );

  let pathTileCount = 0;
  let bridgeCount = 0;
  let gateCount = 0;
  let wallCount = 0;
  let treeCount = 0;
  eachStoredTile(world, (_coord, tile) => {
    if (tile.hasPath) pathTileCount += 1;
    if (isBridgeTile(tile)) bridgeCount += 1;
    if (isGateTile(tile)) gateCount += 1;
    if (tile.hasWall) wallCount += 1;
    if (tile.foliage === "trees") treeCount += 1;
  });

  const reachableDestination = new Set<string>();
  const linkedCottageIds = new Set<string>();
  for (const cottage of cottages) {
    const cottageEntries = graph.buildingEntries[cottage.id] ?? [];
    for (const destination of destinations) {
      const destinationEntries = graph.buildingEntries[destination.id] ?? [];
      if (!entriesReach(graph, cottageEntries, destinationEntries)) continue;
      reachableDestination.add(destination.id);
      linkedCottageIds.add(cottage.id);
    }
  }

  const disconnectedBuildings = buildings
    .filter((building) => {
      const entries = graph.buildingEntries[building.id] ?? [];
      if (entries.length === 0) return true;
      if (isDestinationKind(building.kind)) {
        return !reachableDestination.has(building.id);
      }
      if (building.kind === "cottage") {
        if (destinations.length === 0) return false;
        return !linkedCottageIds.has(building.id);
      }
      return false;
    })
    .map((building) => ({
      id: building.id,
      kind: building.kind,
      color: building.color,
      gx: building.gx,
      gz: building.gz,
    }));

  const connectedDestinations = [...reachableDestination].sort((a, b) =>
    a.localeCompare(b)
  );
  const bottlenecks = sim?.bottlenecks ?? [];
  const servedCount = sim?.servedCount ?? 0;
  const activeAgents = sim?.agents.length ?? 0;
  const viaParts: string[] = [];
  if (connectedDestinations.length > 0 && bridgeCount > 0) {
    viaParts.push(countLabel(bridgeCount, "bridge"));
  }
  if (connectedDestinations.length > 0 && gateCount > 0) {
    viaParts.push(countLabel(gateCount, "gate"));
  }
  const via = viaParts.length > 0 ? ` via ${viaParts.join(" and ")}` : "";
  const servedLabel = `${servedCount} ${
    servedCount === 1 ? "trip" : "trips"
  } served`;
  const bottleneckLabel =
    bottlenecks.length === 0
      ? "no bottlenecks"
      : countLabel(bottlenecks.length, "bottleneck");
  let summary = `${countLabel(
    linkedCottageIds.size,
    "cottage"
  )} linked to ${countLabel(
    connectedDestinations.length,
    "destination"
  )}${via}; ${servedLabel}, ${bottleneckLabel}.`;
  if (disconnectedBuildings.length > 0) {
    summary = `${summary.slice(0, -1)}; ${countLabel(
      disconnectedBuildings.length,
      "building"
    )} disconnected.`;
  }

  return {
    buildingCount: buildings.length,
    cottageCount: cottages.length,
    destinationCount: destinations.length,
    pathTileCount,
    bridgeCount,
    gateCount,
    wallCount,
    treeCount,
    connectedDestinations,
    disconnectedBuildings,
    bottlenecks,
    servedCount,
    activeAgents,
    summary,
  };
};
