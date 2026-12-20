import { atMarket, type GardenState } from "./gardens";
import { hasFlowersOnFrontage, buildingPose } from "./places";
import {
  HANDOFF_SECONDS,
  sampleWalk,
  visitKey,
  type Visit,
} from "./visits";
import { getBuildingSpec, isDestinationBuildingKind } from "./catalog";
import { getBuildingCombatLimits, type VillageCombatState } from "./combat";
import {
  hashCritterSeed,
  resolveCastIdentity,
  resolveCritterIdentity,
} from "./critterIdentity";
import type { PersonId } from "./cast";
import {
  cloneProductionState,
  completeProductionDelivery,
  createProductionState,
  planProductionHaulers,
  timelyCustomerIds,
  PRODUCTION_DISPATCH_COOLDOWN,
  type ProductionJob,
  type VillageGood,
  type VillageProductionState,
} from "./production";

export { hashCritterSeed };
import {
  bestEntryPath,
  countTraffic,
  findVillagePath,
  initialHeading,
  isBridgeTile,
  isDampMeadowTile,
  occupiedTile,
  pathTravelCost,
  segmentLength,
  trafficAt,
  type VillagePathGraph,
} from "./pathfinding";
import {
  elevationToWorldY,
  getTileAt,
  gridToWorldXZ,
  parseTileKey,
  tileKey,
  VILLAGE_COLORS,
  type GridCoord,
  type VillageBuilding,
  type VillageColorId,
  type VillageWorld,
} from "./schema";

const MAX_PINS = 6;
const PIN_INTERVAL_BASE = 5.5;
const PIN_INTERVAL_MIN = 3.4;
const DISPATCH_COOLDOWN = 1.2;
const WALK_SPEED = 1.05;
const CROWD_SPEED_SCALE = 0.8;
/** Unpaved meadow walking: fresh grass -> worn desire path -> damp bank. */
export const FRESH_MEADOW_SPEED_SCALE = 0.68;
export const WORN_MEADOW_SPEED_SCALE = 0.85;
export const DAMP_MEADOW_SPEED_SCALE = 0.55;
/** Crowded single-lane bridges jam harder than a busy land path. */
export const BRIDGE_CROWD_SPEED_SCALE = 0.62;
/** Retained for callers; windmill speed auras no longer exist. */
export const MILL_SPEED_MULTIPLIER =
  getBuildingSpec("mill").speedAuraMultiplier;
const BRIDGE_ARCH_HEIGHT = 0.22;
const BOB_RATE = 3.4;

export type VillageAgentCargo = "none" | "coins" | "ammo";

/** Local daylight hall ledger: delivered coins, market coin pouches, and welcome basket. */
export interface VillageTreasury {
  /** Cumulative coins actually handed over at the town hall. */
  delivered: number;
  /** Outstanding coin pouches per market, including one carried by its courier. */
  pending: Record<string, number>;
  /** True once the opening welcome basket has arrived at the hall. */
  welcomeDone: boolean;
  /** True once the first market pouch has been paid out at the hall. */
  hasTraded?: boolean;
}

export const CRITTER_SPECIES = [
  "rabbit",
  "badger",
  "hedgehog",
  "otter",
] as const;
export type CritterSpecies = (typeof CRITTER_SPECIES)[number];

export const CRITTER_PERSONALITIES = [
  "brisk",
  "curious",
  "jolly",
  "cautious",
] as const;
export type CritterPersonality = (typeof CRITTER_PERSONALITIES)[number];

export type VillagerActivity =
  | "idle"
  | "walk"
  | "carry"
  | "handoff"
  | "chat"
  | "ward"
  | "repair";

export interface VillageAgent {
  visit?: Visit;
  lift?: number;
  id: string;
  color: VillageColorId;
  /** Stable woodland critter species assigned on spawn (never morphs mid-trip). */
  species: CritterSpecies;
  /** Deterministic procedural seed for outfit swatch, ear tilt, scale & quirks. */
  traitSeed: number;
  /** Procedural temperament driving cadence, head-look, and idle quirks. */
  personality: CritterPersonality;
  /** High-level behavior state refreshed each sim step. */
  activity: VillagerActivity;
  homeId: string;
  targetId: string;
  path: GridCoord[];
  segmentIndex: number;
  segmentT: number;
  speed: number;
  returning: boolean;
  /** Coins on a delivery, ammo on a resupply, empty on the walk home and on strolls. */
  cargo: VillageAgentCargo;
  worldX: number;
  worldY: number;
  worldZ: number;
  heading: number;
  bobPhase: number;
  /** Seconds left lingering at a road end or chatting with a neighbor. */
  waitRemaining?: number;
  /** Set while paused facing another villager in conversation. */
  chatPartnerId?: string;
  /** Individual woodland critter identity, stable for this trip. */
  name?: string;
  favoriteGood?: VillageGood;
  favoriteDish?: string;
  /** Production haulage metadata; ordinary couriers leave these unset. */
  goods?: VillageGood;
  productionJob?: ProductionJob;
  /** Local daylight trip to the town hall: a market coin pouch or garden basket. */
  hallDelivery?: "market" | "garden";
  /** Local daylight timber haul: the construction site this load finishes. */
  timberSiteId?: string;
  /** First road tile at pickup, so a later cut cannot turn road into meadow access. */
  timberLaneStart?: number;
}

export interface DestinationDemand {
  buildingId: string;
  color: VillageColorId;
  pins: number;
  maxPins: number;
  spawnTimer: number;
  congestionScore: number;
}

export interface VillageDeliveryEvent {
  id: string;
  gx: number;
  gz: number;
  color: VillageColorId;
  points: number;
  harmony: boolean;
  plaza: boolean;
  at: number;
  /** Coin trips and tower resupply in shared rooms. Older callers may omit it. */
  cargo?: "coins" | "ammo";
  homeId?: string;
}

interface StrollPlan {
  path: GridCoord[];
  homeId: string;
  targetId: string;
  color: VillageColorId;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const pinInterval = (servedCount: number): number => {
  const served = Number.isFinite(servedCount) ? Math.max(0, servedCount) : 0;
  const bonus = Math.min(served, 48) * 0.045;
  return Math.max(PIN_INTERVAL_MIN, PIN_INTERVAL_BASE - bonus);
};

const byId = (a: { id: string }, b: { id: string }): number =>
  a.id.localeCompare(b.id);

const isSandboxAgent = (agent: VillageAgent): boolean =>
  agent.homeId.startsWith("scenic:") || agent.targetId.startsWith("stroll:");

export const cloneAgent = (agent: VillageAgent): VillageAgent => ({
  ...agent,
  path: agent.path.map((coord) => ({ gx: coord.gx, gz: coord.gz })),
});

const speedAuraAt = (
  _world: VillageWorld,
  _gx: number,
  _gz: number
): number => 1;

/** True when `(gx, gz)` is inside a windmill's Chebyshev aura. */
export const isNearWindmill = (
  _world: VillageWorld,
  _gx: number,
  _gz: number
): boolean => false;

/** A home houses the catalog base cap only. */
export const getCottageCapacity = (
  _world: VillageWorld,
  cottage: VillageBuilding
): number => getBuildingSpec(cottage.kind).baseVillagerCap;

export const poseAgent = (
  agent: VillageAgent,
  world: VillageWorld,
  dt: number
): VillageAgent => {
  const posed: VillageAgent = {
    ...agent,
    bobPhase: agent.bobPhase + dt * BOB_RATE,
    activity: deriveAgentActivity(agent, world),
  };
  const visit = agent.visit;
  posed.lift = 0;
  if (visit && visit.stage !== "lane") {
    if (visit.stage === "handoff") {
      const end = visit.stall[visit.stall.length - 1]!;
      return { ...posed, worldX: end.x, worldZ: end.z, heading: visit.heading };
    }
    const sample = visitPosition(visit);
    if (sample) return { ...posed, ...sample };
  }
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
  const waiting = (posed.waitRemaining ?? 0) > 0;
  if (!waiting && (from.gx !== to.gx || from.gz !== to.gz)) {
    posed.heading = Math.atan2(x1 - x0, z1 - z0);
  }
  posed.activity = deriveAgentActivity(posed, world);
  return posed;
};

const movementScale = (
  world: VillageWorld,
  agent: VillageAgent,
  traffic: Record<string, number>,
  tileWear?: Record<string, number>
): number => {
  const occupied = occupiedTile(agent);
  if (!occupied) return 1;
  let scale = 1;
  const home = world.buildings[agent.homeId];
  // A cottage beside a windmill keeps the boost for the whole trip.
  // Standing in an aura grants the same boost once, not twice.
  let aura = 1;
  if (home && getBuildingSpec(home.kind).role === "home") {
    aura = Math.max(aura, speedAuraAt(world, home.gx, home.gz));
  }
  aura = Math.max(aura, speedAuraAt(world, occupied.gx, occupied.gz));
  scale *= aura;
  const key = tileKey(occupied.gx, occupied.gz);
  const tile = getTileAt(world, occupied.gx, occupied.gz);
  if (!tile.hasPath && tile.terrain !== "water") {
    if (isDampMeadowTile(world, occupied.gx, occupied.gz)) {
      scale *= DAMP_MEADOW_SPEED_SCALE;
    } else {
      const wear = clamp01(tileWear?.[key] ?? 0);
      scale *=
        FRESH_MEADOW_SPEED_SCALE +
        (WORN_MEADOW_SPEED_SCALE - FRESH_MEADOW_SPEED_SCALE) * wear;
    }
  }
  if (trafficAt(traffic, key) >= 2) {
    scale *= isBridgeTile(tile) ? BRIDGE_CROWD_SPEED_SCALE : CROWD_SPEED_SCALE;
  }
  return scale;
};

export const advanceAgent = (
  agent: VillageAgent,
  dt: number,
  traffic: Record<string, number>,
  world: VillageWorld,
  tileWear?: Record<string, number>
): VillageAgent => {
  const next = cloneAgent(agent);
  if ((next.waitRemaining ?? 0) > 0) {
    next.waitRemaining = Math.max(0, (next.waitRemaining ?? 0) - dt);
    if (next.waitRemaining === 0) {
      delete next.chatPartnerId;
    }
    return next;
  }
  if (next.path.length <= 1) {
    next.segmentIndex = 0;
    next.segmentT = 0;
    return next;
  }
  let index = Math.max(0, Math.min(next.segmentIndex, next.path.length - 1));
  let t = index >= next.path.length - 1 ? 0 : clamp01(next.segmentT);
  let distance =
    Math.max(0, next.speed) *
    dt *
    movementScale(world, next, traffic, tileWear);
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

export const hasArrived = (agent: VillageAgent): boolean =>
  agent.path.length === 0 || agent.segmentIndex >= agent.path.length - 1;

export const chooseCritterSpecies = (
  world: VillageWorld,
  plan: {
    homeId: string;
    targetId: string;
    path: GridCoord[];
    cargo?: VillageAgentCargo;
    species?: CritterSpecies;
  },
  traitSeed: number
): CritterSpecies => {
  if (plan.species) return plan.species;
  if (plan.cargo === "ammo") return "badger";
  const crossesBridge = plan.path.some((coord) =>
    isBridgeTile(getTileAt(world, coord.gx, coord.gz))
  );
  const target = world.buildings[plan.targetId];
  const home = world.buildings[plan.homeId];
  if (crossesBridge && traitSeed % 3 === 0) return "otter";
  if (target?.kind === "mill") {
    return traitSeed % 3 === 0 ? "rabbit" : "hedgehog";
  }
  if (target?.kind === "market") {
    const roll = traitSeed % 5;
    if (roll <= 1) return "hedgehog";
    if (roll <= 3) return "rabbit";
    return "otter";
  }
  if (home?.kind === "town_center") {
    return traitSeed % 2 === 0 ? "badger" : "rabbit";
  }
  return CRITTER_SPECIES[traitSeed % CRITTER_SPECIES.length]!;
};

export const deriveAgentActivity = (
  agent: Pick<
    VillageAgent,
    "visit" | "chatPartnerId" | "waitRemaining" | "cargo" | "returning" | "species"
  >,
  world: Pick<VillageWorld, "timeOfDay">
): VillagerActivity => {
  if (agent.visit?.stage === "handoff") return "handoff";
  if (agent.chatPartnerId && (agent.waitRemaining ?? 0) > 0) return "chat";
  if ((agent.waitRemaining ?? 0) > 0) return "idle";
  if (
    agent.cargo === "ammo" ||
    (world.timeOfDay === "dusk" && agent.species === "badger")
  ) {
    return "ward";
  }
  if (agent.cargo === "coins" && !agent.returning) return "carry";
  return "walk";
};

export const makeAgent = (
  world: VillageWorld,
  seq: number,
  plan: {
    color: VillageColorId;
    homeId: string;
    targetId: string;
    path: GridCoord[];
    cargo?: VillageAgentCargo;
    speed?: number;
    species?: CritterSpecies;
    /** Bind a named cast person's trip to their stable appearance and name. */
    personId?: PersonId;
    goods?: VillageGood;
    productionJob?: ProductionJob;
    hallDelivery?: "market" | "garden";
    timberSiteId?: string;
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
  const traitSeed = hashCritterSeed(
    world.seed,
    seq,
    plan.homeId,
    plan.targetId
  );
  const species = chooseCritterSpecies(world, plan, traitSeed);
  const personality =
    CRITTER_PERSONALITIES[(traitSeed >>> 4) % CRITTER_PERSONALITIES.length]!;
  const identity = plan.personId
    ? resolveCastIdentity(world.seed, plan.personId)
    : resolveCritterIdentity(traitSeed, species, personality);
  const cargo = plan.cargo ?? "none";
  return {
    id: `villager-${seq}`,
    color: plan.color,
    species: identity.species,
    traitSeed: identity.traitSeed,
    personality: identity.personality,
    activity: deriveAgentActivity(
      { cargo, returning: false, species },
      world
    ),
    homeId: plan.homeId,
    targetId: plan.targetId,
    path: plan.path.map((coord) => ({ gx: coord.gx, gz: coord.gz })),
    segmentIndex: 0,
    segmentT: 0,
    speed: plan.speed ?? WALK_SPEED,
    returning: false,
    cargo,
    worldX,
    worldY: elevationToWorldY(tile.elevation),
    worldZ,
    heading: initialHeading(plan.path),
    bobPhase: (seq % 8) * 0.65,
    name: identity.name,
    favoriteGood: identity.favoriteGood,
    favoriteDish: identity.favoriteDish,
    goods: plan.goods,
    productionJob: plan.productionJob,
    hallDelivery: plan.hallDelivery,
    timberSiteId: plan.timberSiteId,
  };
};

const linkedBuildings = (
  world: VillageWorld,
  graph: VillagePathGraph
): VillageBuilding[] =>
  Object.values(world.buildings)
    .filter((building) => (graph.buildingEntries[building.id]?.length ?? 0) > 0)
    .sort(byId);

const sandboxTarget = (cottageCount: number, pathTileCount: number): number =>
  Math.floor(Math.min(16, Math.max(2, cottageCount * 2 + pathTileCount / 6)));

const chooseStroll = (
  world: VillageWorld,
  graph: VillagePathGraph,
  seq: number,
  tileWear?: Record<string, number>
): StrollPlan | null => {
  const buildings = linkedBuildings(world, graph);
  if (buildings.length >= 2) {
    for (let attempt = 0; attempt < buildings.length; attempt += 1) {
      const home = buildings[(seq + attempt) % buildings.length]!;
      const dest = buildings[(seq + attempt + 1) % buildings.length]!;
      if (home.id === dest.id) continue;
      const path = bestEntryPath(
        graph,
        home.id,
        dest.id,
        undefined,
        false,
        tileWear
      );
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
      const path = findVillagePath(graph, from, to, undefined, tileWear);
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
  seq: number,
  tileWear?: Record<string, number>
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
      const path = findVillagePath(graph, origin, entry, undefined, tileWear);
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
    const path = findVillagePath(graph, origin, goal, undefined, tileWear);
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

// An edit can remove a tile or close a diagonal between two surviving tiles.
// Recheck only the unwalked part so edits behind a traveler don't interrupt it.
export const routeIsOpen = (agent: VillageAgent, graph: VillagePathGraph) => {
  for (let i = agent.segmentIndex; i < agent.path.length; i++) {
    const cell = agent.path[i]!;
    const key = tileKey(cell.gx, cell.gz);
    const next = agent.path[i + 1];
    if (!graph.nodes.has(key)) return false;
    if (
      next &&
      !graph.neighbors
        .get(key)
        ?.some(({ to }) => to.gx === next.gx && to.gz === next.gz)
    )
      return false;
  }
  return true;
};

export const runSandbox = (
  world: VillageWorld,
  graph: VillagePathGraph,
  agents: VillageAgent[],
  dt: number,
  nextAgentSeq: number,
  traffic: Record<string, number>,
  tileWear?: Record<string, number>
): { agents: VillageAgent[]; nextAgentSeq: number } => {
  const cottages = Object.values(world.buildings).filter(
    (building) => getBuildingSpec(building.kind).role === "home"
  ).length;
  const pavedNodes = graph.nodes.size - (graph.unpaved?.size ?? 0);
  const target =
    graph.nodes.size === 0 ? 0 : sandboxTarget(cottages, pavedNodes);
  let seq = nextAgentSeq;
  const moving: VillageAgent[] = [];
  for (const agent of agents.filter(isSandboxAgent)) {
    if (!routeIsOpen(agent, graph)) {
      // Retreat to the last surviving step, including when the deck underfoot
      // was erased. A completely erased walk will be replaced by chooseStroll.
      const bank = agent.path
        .slice(0, agent.segmentIndex + 1)
        .reverse()
        .find(({ gx, gz }) => graph.nodes.has(tileKey(gx, gz)));
      if (bank)
        moving.push(
          retargetStroll(
            { ...agent, path: [bank] },
            world,
            graph,
            seq++,
            tileWear
          )
        );
      continue;
    }
    const walked = advanceAgent(agent, dt, traffic, world, tileWear);
    if (hasArrived(walked)) {
      if (walked.waitRemaining === undefined) {
        const endCell = walked.path[walked.path.length - 1];
        const endKey = endCell ? tileKey(endCell.gx, endCell.gz) : "";
        const degree = endKey ? graph.neighbors.get(endKey)?.length ?? 0 : 0;
        const dwell =
          degree <= 1 ? 6 + ((seq * 1.5) % 4) : 3 + ((seq * 1.1) % 3);
        moving.push({ ...walked, waitRemaining: dwell });
      } else if ((walked.waitRemaining ?? 0) > 0) {
        moving.push(walked);
      } else {
        const salt = seq;
        seq += 1;
        const nextStroll = retargetStroll(
          walked,
          world,
          graph,
          salt,
          tileWear
        );
        moving.push({
          ...nextStroll,
          waitRemaining: undefined,
          chatPartnerId: undefined,
        });
      }
    } else {
      moving.push(walked);
    }
  }
  while (moving.length < target) {
    const plan = chooseStroll(world, graph, seq, tileWear);
    if (!plan) break;
    moving.push(makeAgent(world, seq, plan));
    seq += 1;
  }
  return { agents: moving.slice(0, target), nextAgentSeq: seq };
};

export const syncDemands = (
  world: VillageWorld,
  previous: Record<string, DestinationDemand>,
  servedCount: number,
  dt: number
): Record<string, DestinationDemand> => {
  const demands: Record<string, DestinationDemand> = {};
  const destinations = Object.values(world.buildings)
    .filter((building) => isDestinationBuildingKind(building.kind))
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

export const pickDestination = (
  cottage: VillageBuilding,
  destinations: readonly VillageBuilding[],
  demands: Record<string, DestinationDemand>,
  agents: readonly VillageAgent[],
  graph: VillagePathGraph,
  traffic: Record<string, number>,
  tileWear?: Record<string, number>
): VillageBuilding | null => {
  const travelCost = (destination: VillageBuilding): number => {
    const path = bestEntryPath(
      graph,
      cottage.id,
      destination.id,
      traffic,
      destination.kind === "market",
      tileWear
    );
    if (!path) return Infinity;
    return pathTravelCost(path, traffic, graph, tileWear);
  };
  const candidates = destinations.filter((destination) => {
    const demand = demands[destination.id];
    if (!demand || demand.pins <= 0) return false;
    const inbound = agents.filter(
      (agent) => agent.targetId === destination.id && !agent.returning
    ).length;
    if (inbound >= demand.pins) return false;
    const path = bestEntryPath(
      graph,
      cottage.id,
      destination.id,
      traffic,
      destination.kind === "market",
      tileWear
    );
    return path !== null && path.length > 0;
  });
  candidates.sort((a, b) => {
    const pinDelta = (demands[b.id]?.pins ?? 0) - (demands[a.id]?.pins ?? 0);
    if (pinDelta !== 0) return pinDelta;
    const aMatch = a.color === cottage.color ? 1 : 0;
    const bMatch = b.color === cottage.color ? 1 : 0;
    if (aMatch !== bMatch) return bMatch - aMatch;
    const costDelta = travelCost(a) - travelCost(b);
    if (Math.abs(costDelta) > 1e-9) return costDelta;
    return a.id.localeCompare(b.id);
  });
  return candidates[0] ?? null;
};

function visitPosition(visit: Visit) {
  const { stage, distance, porch, stall } = visit;
  return sampleWalk(
    stage === "home" || stage === "depart" ? porch : stall,
    distance,
    stage === "leave" || stage === "depart"
  );
}

const sendHome = (agent: VillageAgent): VillageAgent => ({
  ...agent,
  path: [...agent.path].reverse(),
  visit: agent.visit
    ? { ...agent.visit, stage: "leave", distance: 0 }
    : undefined,
  segmentIndex: 0,
  segmentT: 0,
  returning: true,
  cargo: "none",
  goods: undefined,
  waitRemaining: undefined,
  chatPartnerId: undefined,
});

export const runFlow = (
  world: VillageWorld,
  graph: VillagePathGraph,
  agents: VillageAgent[],
  previousDemands: Record<string, DestinationDemand>,
  servedCount: number,
  dt: number,
  elapsed: number,
  nextAgentSeq: number,
  dispatchReadyAt: Record<string, number>,
  traffic: Record<string, number>,
  combat: VillageCombatState,
  gardens: Record<string, GardenState>,
  production?: VillageProductionState,
  festivalWeek = false,
  tileWear?: Record<string, number>
): {
  agents: VillageAgent[];
  demands: Record<string, DestinationDemand>;
  servedCount: number;
  nextAgentSeq: number;
  dispatchReadyAt: Record<string, number>;
  deliveries: VillageDeliveryEvent[];
  combat: VillageCombatState;
  production: VillageProductionState;
} => {
  const demands = syncDemands(world, previousDemands, servedCount, dt);
  let served = servedCount;
  let seq = nextAgentSeq;
  const readyAt = { ...dispatchReadyAt };
  const moving: VillageAgent[] = [];
  const deliveries: VillageDeliveryEvent[] = [];
  const towerAmmo: Record<string, number> = { ...combat.towerAmmo };
  const productionDraft = cloneProductionState(
    production ?? createProductionState()
  );
  const queues = new Map<string, number>();
  const occupied = new Set(
    agents
      .filter(
        (a) =>
          a.visit && ["approach", "handoff", "leave"].includes(a.visit.stage)
      )
      .map((a) => a.targetId)
  );

  for (const plot of graph.gardens)
    if (atMarket(gardens[plot.marketId])) occupied.add(plot.marketId);

  for (const agent of agents.filter(
    (candidate) =>
      !isSandboxAgent(candidate) &&
      candidate.hallDelivery === undefined &&
      candidate.timberSiteId === undefined
  )) {
    const home = world.buildings[agent.homeId];
    const isAmbient = agent.targetId.startsWith("ambient:");
    const target = isAmbient ? undefined : world.buildings[agent.targetId];
    // Leave an interrupted order outstanding for normal redispatch.
    if (!home || (!isAmbient && !target) || !routeIsOpen(agent, graph))
      continue;
    const visit = agent.visit;
    if (visit) {
      if (!target || visit.signature !== visitKey(home, target)) continue;
      const leg =
        visit.stage === "depart" || visit.stage === "home"
          ? visit.porch
          : visit.stall;
      if (
        visit.stage !== "lane" &&
        leg.some((point, i) => i > 0 && !graph.clear(leg[i - 1]!, point))
      )
        continue;
      if (visit.stage !== "lane" && visit.stage !== "handoff") {
        const next = { ...visit, distance: visit.distance + dt * agent.speed };
        if (visitPosition(next)) moving.push({ ...agent, visit: next });
        else if (visit.stage !== "home")
          moving.push({
            ...agent,
            visit: {
              ...visit,
              stage: visit.stage === "approach" ? "handoff" : "lane",
              distance: 0,
            },
          });
        continue;
      }
      if (visit.stage === "handoff" && visit.distance + dt < HANDOFF_SECONDS) {
        moving.push({
          ...agent,
          visit: { ...visit, distance: visit.distance + dt },
        });
        continue;
      }
    }
    const walked = advanceAgent(agent, dt, traffic, world, tileWear);
    // Keep the entry clear while a customer is leaving. Queue in dispatch
    // order along the final segment, without moving a late arrival backwards.
    if (
      visit?.stage === "lane" &&
      !agent.returning &&
      occupied.has(agent.targetId) &&
      agent.path.length >= 2 &&
      walked.segmentIndex >= agent.path.length - 2
    ) {
      const last = agent.path.length - 1;
      const cell = agent.path[last]!;
      const key = tileKey(cell.gx, cell.gz);
      const gap = (queues.get(key) ?? 0) + 0.32;
      const limit = Math.max(
        0,
        1 - gap / segmentLength(agent.path[last - 1]!, cell)
      );
      if (hasArrived(walked) || walked.segmentT >= limit) {
        queues.set(key, gap);
        if (
          agent.segmentIndex >= last ||
          (agent.segmentIndex === last - 1 && agent.segmentT >= limit)
        )
          moving.push(agent);
        else
          moving.push({ ...walked, segmentIndex: last - 1, segmentT: limit });
        continue;
      }
    }
    if (!hasArrived(walked)) {
      moving.push(walked);
      continue;
    }
    if (visit?.stage === "lane") {
      if (walked.returning)
        moving.push({
          ...walked,
          visit: { ...visit, stage: "home", distance: 0 },
        });
      else if (occupied.has(agent.targetId)) moving.push(walked);
      else {
        occupied.add(agent.targetId);
        moving.push({
          ...walked,
          visit: { ...visit, stage: "approach", distance: 0 },
        });
      }
      continue;
    }
    if (isAmbient) {
      if (!walked.returning) {
        if (world.timeOfDay === "day" && walked.waitRemaining === undefined) {
          const endCell = walked.path[walked.path.length - 1];
          const endKey = endCell ? tileKey(endCell.gx, endCell.gz) : "";
          const degree = endKey ? graph.neighbors.get(endKey)?.length ?? 0 : 0;
          // Linger longer at the end of an unconnected road (e.g., looking out over the brook)
          const dwell =
            degree <= 1 ? 8 + ((seq * 1.7) % 5) : 3.5 + ((seq * 1.3) % 3);
          moving.push({ ...walked, waitRemaining: dwell });
          continue;
        }
        if (world.timeOfDay === "day" && (walked.waitRemaining ?? 0) > 0) {
          moving.push(walked);
          continue;
        }
        if (walked.path.length > 1) {
          moving.push(sendHome(walked));
        }
      } else {
        // Rest inside the cottage for a bit before wandering out again
        readyAt[home.id] = Math.max(
          readyAt[home.id] ?? 0,
          elapsed + DISPATCH_COOLDOWN * 5
        );
      }
      continue;
    }
    if (!walked.returning) {
      if (walked.productionJob && walked.goods) {
        completeProductionDelivery(productionDraft, world, walked, elapsed);
        if (walked.path.length <= 1 && !walked.visit) continue;
        moving.push(sendHome(walked));
        continue;
      }
      if (walked.cargo === "ammo") {
        if (target?.kind === "tower") {
          const limits = getBuildingCombatLimits(target);
          const current = towerAmmo[target.id] ?? 0;
          if (current < limits.ammoCap) {
            towerAmmo[target.id] = current + 1;
            served += 1;
            deliveries.push({
              id: `delivery-${walked.id}-${elapsed.toFixed(3)}`,
              gx: target.gx,
              gz: target.gz,
              color: target.color,
              points: 1,
              harmony: false,
              plaza: false,
              at: elapsed,
              cargo: "ammo",
            });
          }
        }
        if (walked.path.length <= 1) continue;
        moving.push(sendHome(walked));
        continue;
      }

      const demand = demands[walked.targetId];
      if (demand && demand.pins > 0 && target) {
        demand.pins -= 1;
        const points = 1;
        served += points;
        deliveries.push({
          id: `delivery-${walked.id}-${elapsed.toFixed(3)}`,
          gx: target.gx,
          gz: target.gz,
          color: target.color,
          points,
          harmony: false,
          plaza: false,
          at: elapsed,
          cargo: "coins",
          homeId: walked.homeId,
        });
      }
      if (walked.path.length <= 1 && !walked.visit) continue;
      moving.push(sendHome(walked));
      continue;
    }
  }

  const cottages = Object.values(world.buildings)
    .filter((building) => getBuildingSpec(building.kind).role === "home")
    .sort(byId);
  const destinations = Object.values(world.buildings)
    .filter((building) => isDestinationBuildingKind(building.kind))
    .sort(byId);
  const mills = Object.values(world.buildings)
    .filter((building) => building.kind === "mill")
    .sort(byId);
  const towers = Object.values(world.buildings)
    .filter((building) => building.kind === "tower")
    .sort(byId);

  for (const cottage of cottages) {
    if (hasFlowersOnFrontage(world, cottage)) continue;
    const active = moving.filter((agent) => agent.homeId === cottage.id).length;
    if (active >= getCottageCapacity(world, cottage)) continue;
    if ((readyAt[cottage.id] ?? 0) > elapsed) continue;
    const destination = pickDestination(
      cottage,
      festivalWeek ? destinations.filter((site) =>
        site.kind !== "market" ||
        (timelyCustomerIds(world, graph, site.id)?.has(cottage.id) ?? true)
      ) : destinations,
      demands,
      moving,
      graph,
      traffic,
      tileWear
    );
    if (!destination) continue;
    const path = bestEntryPath(
      graph,
      cottage.id,
      destination.id,
      traffic,
      destination.kind === "market",
      tileWear
    );
    if (!path || path.length === 0) continue;
    const courier = makeAgent(world, seq, {
      color: cottage.color,
      homeId: cottage.id,
      targetId: destination.id,
      path,
      cargo: "coins",
    });
    if (destination.kind === "market") {
      const porch = graph.approachFor(cottage.id, path[0]!);
      const stall = graph.approachFor(destination.id, path[path.length - 1]!);
      if (porch && stall)
        courier.visit = {
          porch,
          stall,
          stage: "depart",
          distance: 0,
          heading: buildingPose(destination).yaw - Math.PI / 2,
          signature: visitKey(cottage, destination),
        };
    }
    moving.push(courier);
    seq += 1;
    readyAt[cottage.id] = elapsed + DISPATCH_COOLDOWN;
  }

  const reachablePath = (fromId: string, toId: string): GridCoord[] | null => {
    const path = bestEntryPath(
      graph,
      fromId,
      toId,
      traffic,
      false,
      tileWear
    );
    if (!path || path.length === 0) return null;
    return path;
  };
  const activeFrom = (buildingId: string): number =>
    moving.filter((agent) => agent.homeId === buildingId).length;
  const inboundAmmo = (towerId: string): number =>
    moving.filter(
      (agent) =>
        agent.targetId === towerId && agent.cargo === "ammo" && !agent.returning
    ).length;

  for (const tower of towers) {
    const limits = getBuildingCombatLimits(tower);
    const reachableMills = mills.filter(
      (mill) => reachablePath(mill.id, tower.id) !== null
    );
    const sources =
      reachableMills.length > 0
        ? reachableMills
        : cottages.filter(
            (cottage) => reachablePath(cottage.id, tower.id) !== null
          );
    while (
      (towerAmmo[tower.id] ?? 0) + inboundAmmo(tower.id) <
      limits.ammoCap
    ) {
      const source = sources.find((candidate) => {
        if ((readyAt[candidate.id] ?? 0) > elapsed) return false;
        if (candidate.kind === "mill") return activeFrom(candidate.id) < 1;
        return activeFrom(candidate.id) < getCottageCapacity(world, candidate);
      });
      if (!source) break;
      const path = reachablePath(source.id, tower.id);
      if (!path) break;
      moving.push(
        makeAgent(world, seq, {
          color: source.color,
          homeId: source.id,
          targetId: tower.id,
          path,
          cargo: "ammo",
          speed:
            WALK_SPEED * (source.kind === "mill" ? MILL_SPEED_MULTIPLIER : 1),
        })
      );
      seq += 1;
      readyAt[source.id] = elapsed + DISPATCH_COOLDOWN;
    }
  }

  // Gentle daytime village life: idle cottages connected to roads send up to
  // 1 villager out strolling along your lanes so the hamlet feels alive even
  // before Markets/Mills unlock, giving organic visual insight into road flow.
  if (world.timeOfDay === "day" && destinations.length === 0) {
    let ambientTotal = moving.filter((agent) =>
      agent.targetId.startsWith("ambient:")
    ).length;
    const ambientCap = Math.min(4, cottages.length);
    const roadNodes = [...graph.nodes].sort();

    for (const cottage of cottages) {
      if (ambientTotal >= ambientCap) break;
      const active = activeFrom(cottage.id);
      if (active >= getCottageCapacity(world, cottage)) continue;
      if (
        moving.some(
          (agent) =>
            agent.homeId === cottage.id && agent.targetId.startsWith("ambient:")
        )
      ) {
        continue;
      }
      if ((readyAt[cottage.id] ?? 0) > elapsed) continue;
      const entries = graph.buildingEntries[cottage.id] ?? [];
      if (entries.length === 0 || roadNodes.length < 2) continue;

      const start = entries[0]!;
      let bestPath: GridCoord[] | null = null;
      let goalKey = "";
      const tries = Math.min(6, roadNodes.length);
      for (let attempt = 0; attempt < tries; attempt += 1) {
        const candidateKey =
          roadNodes[(seq + attempt * 3 + 1) % roadNodes.length]!;
        const goal = parseTileKey(candidateKey);
        if (!goal || (goal.gx === start.gx && goal.gz === start.gz)) continue;
        const path = findVillagePath(graph, start, goal, undefined, tileWear);
        if (path && path.length >= 2) {
          bestPath = path;
          goalKey = candidateKey;
          break;
        }
      }
      if (!bestPath) continue;

      moving.push(
        makeAgent(world, seq, {
          color: cottage.color,
          homeId: cottage.id,
          targetId: `ambient:${goalKey}`,
          path: bestPath,
          cargo: "none",
          speed: WALK_SPEED * 0.65,
        })
      );
      seq += 1;
      ambientTotal += 1;
      readyAt[cottage.id] = elapsed + DISPATCH_COOLDOWN * 4;
    }

    // When two strolling neighbors cross paths, let them pause and chat face-to-face
    for (let i = 0; i < moving.length; i += 1) {
      const a = moving[i]!;
      if (
        !a.targetId.startsWith("ambient:") ||
        a.waitRemaining !== undefined ||
        a.chatPartnerId
      ) {
        continue;
      }
      for (let j = i + 1; j < moving.length; j += 1) {
        const b = moving[j]!;
        if (
          !b.targetId.startsWith("ambient:") ||
          b.waitRemaining !== undefined ||
          b.chatPartnerId
        ) {
          continue;
        }
        const dist = Math.hypot(a.worldX - b.worldX, a.worldZ - b.worldZ);
        if (
          dist > 0.12 &&
          dist <= 0.95 &&
          graph.clear(
            { x: a.worldX, z: a.worldZ, lift: 0 },
            { x: b.worldX, z: b.worldZ, lift: 0 }
          )
        ) {
          const chatSec = 4.0 + ((i + j) % 3) * 0.8;
          a.waitRemaining = chatSec;
          b.waitRemaining = chatSec;
          a.chatPartnerId = b.id;
          b.chatPartnerId = a.id;
          a.heading = Math.atan2(b.worldX - a.worldX, b.worldZ - a.worldZ);
          b.heading = Math.atan2(a.worldX - b.worldX, a.worldZ - b.worldZ);
          break;
        }
      }
    }
  }

  const productionPlans = planProductionHaulers(
    world,
    graph,
    productionDraft,
    moving,
    elapsed,
    traffic
  );
  for (const plan of productionPlans) {
    const source = world.buildings[plan.sourceId];
    const target = world.buildings[plan.targetId];
    if (!source || !target || plan.path.length === 0) continue;
    const courier = makeAgent(world, seq, {
      color: source.color,
      homeId: source.id,
      targetId: target.id,
      path: plan.path,
      cargo: "coins",
      goods: plan.goods,
      productionJob: plan.job,
      speed: WALK_SPEED * (source.kind === "mill" ? MILL_SPEED_MULTIPLIER : 1),
    });
    const porch = graph.approachFor(source.id, plan.path[0]!);
    const stall = graph.approachFor(target.id, plan.path[plan.path.length - 1]!);
    if (porch && stall) {
      courier.visit = {
        porch,
        stall,
        stage: "depart",
        distance: 0,
        heading: buildingPose(target).yaw - Math.PI / 2,
        signature: visitKey(source, target),
      };
    }
    moving.push(courier);
    seq += 1;
    productionDraft.sourceReadyAt[plan.cooldownKey] =
      elapsed + PRODUCTION_DISPATCH_COOLDOWN;
  }

  scoreCongestion(graph, demands, countTraffic(moving));
  return {
    agents: moving,
    demands,
    servedCount: served,
    nextAgentSeq: seq,
    dispatchReadyAt: readyAt,
    deliveries,
    combat: {
      ...combat,
      towerAmmo,
    },
    production: productionDraft,
  };
};
