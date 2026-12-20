import {
  advanceAgent,
  hasArrived,
  makeAgent,
  routeIsOpen,
  type VillageAgent,
  type VillageDeliveryEvent,
  type VillageTreasury,
} from "./economy";
import {
  bestEntryPath,
  findVillagePath,
  pathTravelCost,
  type VillagePathGraph,
} from "./pathfinding";
import { getFestivalResult } from "./placementRead";
import {
  getBuildingAt,
  parseTileKey,
  type GridCoord,
  type VillageBuilding,
  type VillageWorld,
} from "./schema";

/** Opening basket walk target; short enough to read on the hall lane. */
export const HALL_WELCOME_SECONDS = 6;
/** Hall floor cadence while the purse is below five coins before the first trade. */
export const HALL_REPEAT_SECONDS = 8;
/** Slower hall rescue cadence once a home has service or a market pouch has been paid out. */
export const HALL_LATE_RESCUE_SECONDS = 24;
export const HALL_SHORT_PURSE = 5;
const SHORT_HALL_LANE_STEPS = 4;

export const createVillageTreasury = (): VillageTreasury => ({
  delivered: 0,
  pending: {},
  welcomeDone: false,
  hasTraded: false,
});

export const normalizeVillageTreasury = (
  treasury?: Partial<VillageTreasury> | null
): VillageTreasury => {
  const delivered =
    typeof treasury?.delivered === "number" &&
    Number.isFinite(treasury.delivered)
      ? Math.max(0, Math.floor(treasury.delivered))
      : 0;
  const pending: Record<string, number> = {};
  for (const [id, raw] of Object.entries(treasury?.pending ?? {})) {
    if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
    const count = Math.max(0, Math.floor(raw));
    if (count > 0) pending[id] = count;
  }
  return {
    delivered,
    pending,
    welcomeDone: treasury?.welcomeDone === true,
    hasTraded: treasury?.hasTraded === true,
  };
};

export const isHallDeliveryAgent = (agent: VillageAgent): boolean =>
  agent.hallDelivery === "market" || agent.hallDelivery === "garden";

const byId = (a: { id: string }, b: { id: string }): number =>
  a.id.localeCompare(b.id);

const findTownCenter = (world: VillageWorld): VillageBuilding | null => {
  const direct = world.buildings["town_center"];
  if (direct && direct.kind === "town_center") return direct;
  const found = Object.values(world.buildings)
    .filter((building) => building.kind === "town_center")
    .sort(byId);
  return found[0] ?? null;
};

const findShortHallLane = (
  graph: VillagePathGraph,
  hall: VillageBuilding,
  traffic?: Record<string, number>,
  tileWear?: Record<string, number>
): GridCoord[] | null => {
  const entries = graph.buildingEntries[hall.id] ?? [];
  if (entries.length === 0) return null;
  const candidates: Array<{
    path: GridCoord[];
    steps: number;
    key: string;
  }> = [];
  for (const key of [...graph.nodes].sort()) {
    if (graph.unpaved.has(key)) continue;
    const coord = parseTileKey(key);
    if (!coord) continue;
    if (Math.max(Math.abs(coord.gx - hall.gx), Math.abs(coord.gz - hall.gz)) > SHORT_HALL_LANE_STEPS + 1)
      continue;
    if (entries.some((entry) => entry.gx === coord.gx && entry.gz === coord.gz))
      continue;
    let best: GridCoord[] | null = null;
    let bestCost = Infinity;
    for (const entry of entries) {
      const path = findVillagePath(graph, coord, entry, traffic, tileWear);
      if (!path || path.length < 2) continue;
      const cost = pathTravelCost(path, traffic, graph, tileWear);
      if (cost < bestCost - 1e-9) {
        bestCost = cost;
        best = path;
      }
    }
    if (!best) continue;
    candidates.push({ path: best, steps: best.length - 1, key });
  }
  if (candidates.length === 0) {
    const entry = [...entries].sort((a, b) =>
      `${a.gx},${a.gz}`.localeCompare(`${b.gx},${b.gz}`)
    )[0]!;
    return [{ gx: entry.gx, gz: entry.gz }];
  }
  candidates.sort((a, b) => {
    const aDelta = Math.abs(a.steps - SHORT_HALL_LANE_STEPS);
    const bDelta = Math.abs(b.steps - SHORT_HALL_LANE_STEPS);
    if (aDelta !== bDelta) return aDelta - bDelta;
    if (a.steps !== b.steps) return a.steps - b.steps;
    return a.key.localeCompare(b.key);
  });
  return candidates[0]!.path;
};

const findGardenOrigin = (
  world: VillageWorld,
  graph: VillagePathGraph,
  hall: VillageBuilding,
  traffic?: Record<string, number>,
  tileWear?: Record<string, number>
): GridCoord[] | null => {
  let bestPath: GridCoord[] | null = null;
  let bestCost = Infinity;
  let bestId = "";
  for (const plot of [...graph.gardens].sort((a, b) =>
    a.marketId.localeCompare(b.marketId)
  )) {
    const market = world.buildings[plot.marketId];
    if (!market || market.kind !== "market") continue;
    const path = bestEntryPath(
      graph,
      market.id,
      hall.id,
      traffic,
      false,
      tileWear
    );
    if (!path || path.length < 2) continue;
    const cost = pathTravelCost(path, traffic, graph, tileWear);
    if (
      cost < bestCost - 1e-9 ||
      (Math.abs(cost - bestCost) <= 1e-9 && market.id < bestId)
    ) {
      bestCost = cost;
      bestPath = path;
      bestId = market.id;
    }
  }
  if (bestPath) return bestPath;
  return findShortHallLane(graph, hall, traffic, tileWear);
};

const makeHallEvent = (
  agent: VillageAgent,
  hall: VillageBuilding,
  elapsed: number,
  points: number
): VillageDeliveryEvent => ({
  id: `hall-${agent.hallDelivery ?? "garden"}-${agent.id}-${elapsed.toFixed(3)}`,
  gx: hall.gx,
  gz: hall.gz,
  color: hall.color,
  points,
  harmony: false,
  plaza: false,
  at: elapsed,
  cargo: "coins",
});

export interface StepHallDeliveriesOptions {
  world: VillageWorld;
  graph: VillagePathGraph;
  /** Dedicated hall couriers from the previous step (never normal flow jobs). */
  agents: readonly VillageAgent[];
  treasury?: Partial<VillageTreasury> | null;
  /** Completed market sales to enqueue as pending coin pouches. */
  sales?: readonly VillageDeliveryEvent[];
  elapsed: number;
  dt: number;
  nextAgentSeq: number;
  traffic?: Record<string, number>;
  purse?: number;
  tileWear?: Record<string, number>;
}

export interface StepHallDeliveriesResult {
  agents: VillageAgent[];
  treasury: VillageTreasury;
  deliveries: VillageDeliveryEvent[];
  nextAgentSeq: number;
}

/**
 * Advances local daylight hall deliveries: one market courier carries one coin
 * pouch to the hall at a time, each pouch paying two coins on arrival. The
 * hall gardener carries the opening basket for one coin and keeps topping up a
 * short purse, first every eight seconds and, once trading has begun, every
 * twenty-four seconds. Pending pouches survive broken lanes until arrival.
 */
export const stepHallDeliveries = (
  options: StepHallDeliveriesOptions
): StepHallDeliveriesResult => {
  const { world, graph, elapsed, dt } = options;
  const treasury = normalizeVillageTreasury(options.treasury);
  const traffic = options.traffic ?? {};
  const tileWear = options.tileWear;
  let seq = options.nextAgentSeq;
  const hall = findTownCenter(world);

  for (const sale of options.sales ?? []) {
    const market = getBuildingAt(world, sale.gx, sale.gz);
    if (market?.kind !== "market") continue;
    treasury.pending[market.id] = (treasury.pending[market.id] ?? 0) + 1;
  }

  const deliveries: VillageDeliveryEvent[] = [];
  const nextAgents: VillageAgent[] = [];
  if (!hall) {
    return { agents: nextAgents, treasury, deliveries, nextAgentSeq: seq };
  }

  let gardenArrived = false;
  for (const agent of options.agents) {
    if (agent.targetId !== hall.id) continue;
    if (agent.hallDelivery === "market") {
      const market = world.buildings[agent.homeId];
      if (!market || market.kind !== "market") continue;
    }
    if (!routeIsOpen(agent, graph)) continue;
    const walked = advanceAgent(agent, dt, traffic, world, tileWear);
    if (!hasArrived(walked) || (walked.waitRemaining ?? 0) > 0) {
      nextAgents.push(walked);
      continue;
    }
    if (walked.hallDelivery === "market") {
      const pending = treasury.pending[walked.homeId] ?? 0;
      if (pending <= 0) continue;
      if (pending <= 1) delete treasury.pending[walked.homeId];
      else treasury.pending[walked.homeId] = pending - 1;
      treasury.delivered += 2;
      treasury.hasTraded = true;
      deliveries.push(makeHallEvent(walked, hall, elapsed, 2));
    } else if (walked.hallDelivery === "garden") {
      treasury.delivered += 1;
      treasury.welcomeDone = true;
      deliveries.push(makeHallEvent(walked, hall, elapsed, 1));
      gardenArrived = true;
    }
  }

  const activeMarkets = new Set<string>();
  for (const agent of nextAgents) {
    if (agent.hallDelivery === "market" && !agent.returning)
      activeMarkets.add(agent.homeId);
  }
  for (const marketId of Object.keys(treasury.pending).sort()) {
    const market = world.buildings[marketId];
    if (market?.kind !== "market" || activeMarkets.has(marketId)) continue;
    const path = bestEntryPath(
      graph,
      market.id,
      hall.id,
      traffic,
      false,
      tileWear
    );
    if (!path?.length) continue;
    const merchant = makeAgent(world, seq, {
      color: market.color,
      homeId: market.id,
      targetId: hall.id,
      path,
      cargo: "coins",
      hallDelivery: "market",
    });
    // Both doors can open onto one tile. Leave time to see the handoff there.
    if (path.length === 1) merchant.waitRemaining = 1.25;
    nextAgents.push(merchant);
    seq += 1;
  }

  const activeGarden = nextAgents.some(
    (agent) => agent.hallDelivery === "garden" && !agent.returning
  );
  const purse =
    typeof options.purse === "number" && Number.isFinite(options.purse)
      ? options.purse
      : 15;
  const wantsWelcome = !treasury.welcomeDone;
  const wantsRepeat = treasury.welcomeDone && purse < HALL_SHORT_PURSE;
  if (!activeGarden && !gardenArrived && (wantsWelcome || wantsRepeat)) {
    const path = findGardenOrigin(world, graph, hall, traffic, tileWear);
    if (path && path.length > 0) {
      const duration = wantsWelcome
        ? HALL_WELCOME_SECONDS
        : treasury.hasTraded || getFestivalResult(world).served > 0
          ? HALL_LATE_RESCUE_SECONDS
          : HALL_REPEAT_SECONDS;
      const cost = pathTravelCost(path, undefined, graph, tileWear);
      const gardener = makeAgent(world, seq, {
        color: hall.color,
        homeId: hall.id,
        targetId: hall.id,
        path,
        goods: "produce",
        cargo: "none",
        speed: cost > 0 ? cost / duration : 0,
        hallDelivery: "garden",
      });
      if (cost <= 0) gardener.waitRemaining = duration;
      nextAgents.push(gardener);
      seq += 1;
    }
  }
  return { agents: nextAgents, treasury, deliveries, nextAgentSeq: seq };
};
