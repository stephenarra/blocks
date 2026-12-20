import { getBuildingSpec } from "./catalog";
import {
  getBuildingCritters,
  goodLabel,
  hashCritterSeed,
  resolveAgentIdentity,
  resolveCritterIdentity,
} from "./critterIdentity";
import type { GardenState } from "./gardens";
import type { VillageAgent, VillageDeliveryEvent } from "./economy";
import {
  bestEntryPath,
  entriesReach,
  pathTravelCost,
  type VillagePathGraph,
} from "./pathfinding";
import { getMarketAssignment } from "./placementRead";
import type {
  GridCoord,
  VillageBuilding,
  VillageWorld,
} from "./schema";

/**
 * Cozy Village production chain:
 *   Kitchen Garden harvest -> fresh produce -> hauler -> Windmill milled into
 *   flour & bread -> hauler -> Market stall -> sale to a linked household.
 *
 * The rules are pure and deterministic. `advanceProduction` records harvests,
 * runs the mill and sells stock; `planProductionHaulers` and
 * `completeProductionDelivery` let the flow economy move one basket at a time
 * through the existing lane, visit and stall-reservation system.
 */

export const MARKET_PRODUCE_CAP = 6;
export const MARKET_FLOUR_CAP = 6;
export const MILL_PRODUCE_CAP = 4;
export const MILL_FLOUR_CAP = 4;
export const MILL_BASE_SECONDS = 3.2;
export const MILL_LV2_SECONDS = 2.4;
/** Standalone loaf cadence for a mill serving a market with no nearby flower bed. */
export const MILL_BREAD_BASELINE_SECONDS = 8;
export const MARKET_BASE_SALE_SECONDS = 2.8;
export const MARKET_LV2_SALE_SECONDS = 2.1;
export const PRODUCTION_DISPATCH_COOLDOWN = 1.4;
export const PRODUCTION_EVENT_TTL_SEC = 8;
export const PRODUCTION_EVENT_LIMIT = 24;

export type VillageGood = "produce" | "flour";
export type ProductionJob = "market_to_mill" | "mill_to_market";
export type ProductionTone = "working" | "waiting" | "ready" | "blocked";

export interface MarketProductionState {
  gardenIdentity?: string;
  harvestsSeen: number;
  produce: number;
  flour: number;
  sold: number;
  nextSaleTimer: number;
  lastSaleAt?: number;
  lastRestockAt?: number;
}

export interface MillProductionState {
  produce: number;
  flour: number;
  processing: number;
  batches: number;
  lastMilledAt?: number;
  lastProduceDeliveryAt?: number;
  /** Progress toward a standalone loaf when serving a market without a garden. */
  breadTimer?: number;
}

export type ProductionEventKind =
  | "harvest"
  | "haul_produce"
  | "milled"
  | "restock"
  | "sale";

export interface VillageProductionEvent {
  id: string;
  kind: ProductionEventKind;
  /** Building where the event happens (or that receives the haul). */
  buildingId: string;
  /** Source building when a courier moved goods between places. */
  sourceId?: string;
  at: number;
  amount?: number;
  points?: number;
  good?: VillageGood;
  critterName?: string;
  boosted?: boolean;
  message: string;
}

export interface VillageProductionTotals {
  harvests: number;
  milled: number;
  restocked: number;
  sold: number;
}

export interface VillageProductionState {
  markets: Record<string, MarketProductionState>;
  mills: Record<string, MillProductionState>;
  recentEvents: VillageProductionEvent[];
  totals: VillageProductionTotals;
  sourceReadyAt: Record<string, number>;
  nextEventSeq: number;
}

export interface ProductionStatusStep {
  key: "garden" | "mill" | "stall";
  label: string;
  detail: string;
  state: ProductionTone;
}

export interface ProductionBuildingReport {
  buildingId: string;
  kind: "market" | "mill";
  headline: string;
  reason: string;
  tone: ProductionTone;
  steps: ProductionStatusStep[];
  produce: number;
  flour: number;
  produceCap: number;
  flourCap: number;
  processingProgress?: number;
  nextSaleInSec?: number;
  sold: number;
  haulerCount: number;
  events: VillageProductionEvent[];
}

const byId = (a: { id: string }, b: { id: string }): number =>
  a.id.localeCompare(b.id);

const hashString = (value: string): number => {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
};

const finiteInt = (value: unknown, fallback = 0): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.floor(value))
    : fallback;

const finiteNumber = (value: unknown, fallback = 0): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, value)
    : fallback;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export const millProcessingSeconds = (
  building: Pick<VillageBuilding, "floors">
): number =>
  building.floors >= 2 ? MILL_LV2_SECONDS : MILL_BASE_SECONDS;

export const marketSaleSeconds = (
  building: Pick<VillageBuilding, "floors">
): number =>
  building.floors >= 2 ? MARKET_LV2_SALE_SECONDS : MARKET_BASE_SALE_SECONDS;

export const createProductionState = (): VillageProductionState => ({
  markets: {},
  mills: {},
  recentEvents: [],
  totals: { harvests: 0, milled: 0, restocked: 0, sold: 0 },
  sourceReadyAt: {},
  nextEventSeq: 1,
});

export const cloneProductionState = (
  state?: VillageProductionState | null
): VillageProductionState => ({
  markets: Object.fromEntries(
    Object.entries(state?.markets ?? {}).map(([id, record]) => [
      id,
      { ...record },
    ])
  ),
  mills: Object.fromEntries(
    Object.entries(state?.mills ?? {}).map(([id, record]) => [
      id,
      { ...record },
    ])
  ),
  recentEvents: (state?.recentEvents ?? []).map((event) => ({ ...event })),
  totals: {
    harvests: finiteInt(state?.totals?.harvests),
    milled: finiteInt(state?.totals?.milled),
    restocked: finiteInt(state?.totals?.restocked),
    sold: finiteInt(state?.totals?.sold),
  },
  sourceReadyAt: Object.fromEntries(
    Object.entries(state?.sourceReadyAt ?? {}).map(([key, value]) => [
      key,
      finiteNumber(value),
    ])
  ),
  nextEventSeq: finiteInt(state?.nextEventSeq, 1) || 1,
});

const createMarketRecord = (
  building: Pick<VillageBuilding, "floors">
): MarketProductionState => ({
  harvestsSeen: 0,
  produce: 0,
  flour: 0,
  sold: 0,
  nextSaleTimer: marketSaleSeconds(building),
});

const createMillRecord = (): MillProductionState => ({
  produce: 0,
  flour: 0,
  processing: 0,
  batches: 0,
});

const normalizeMarketRecord = (
  record: MarketProductionState,
  building: Pick<VillageBuilding, "floors">
): MarketProductionState => {
  const interval = marketSaleSeconds(building);
  const timer = Number.isFinite(record.nextSaleTimer)
    ? clamp(record.nextSaleTimer, 0, interval)
    : interval;
  return {
    ...record,
    harvestsSeen: finiteInt(record.harvestsSeen),
    produce: clamp(finiteInt(record.produce), 0, MARKET_PRODUCE_CAP),
    flour: clamp(finiteInt(record.flour), 0, MARKET_FLOUR_CAP),
    sold: finiteInt(record.sold),
    nextSaleTimer: timer,
  };
};

const normalizeMillRecord = (
  record: MillProductionState
): MillProductionState => ({
  ...record,
  produce: clamp(finiteInt(record.produce), 0, MILL_PRODUCE_CAP),
  flour: clamp(finiteInt(record.flour), 0, MILL_FLOUR_CAP),
  processing: clamp(finiteNumber(record.processing), 0, 1),
  batches: finiteInt(record.batches),
  breadTimer: clamp(finiteNumber(record.breadTimer), 0, 1),
});

/**
 * Aligns production records with the buildings on the map. Existing stock,
 * timers and recent feedback survive unrelated edits.
 */
export const syncProductionState = (
  world: VillageWorld,
  previous?: VillageProductionState | null
): VillageProductionState => {
  const draft = cloneProductionState(previous ?? createProductionState());
  const markets: Record<string, MarketProductionState> = {};
  const mills: Record<string, MillProductionState> = {};
  const buildings = Object.values(world.buildings).sort(byId);
  for (const building of buildings) {
    if (building.kind === "market") {
      const prior = draft.markets[building.id];
      markets[building.id] = prior
        ? normalizeMarketRecord(prior, building)
        : createMarketRecord(building);
    } else if (building.kind === "mill") {
      const prior = draft.mills[building.id];
      mills[building.id] = prior
        ? normalizeMillRecord(prior)
        : createMillRecord();
    }
  }
  const existingIds = new Set(buildings.map((building) => building.id));
  const sourceReadyAt: Record<string, number> = {};
  for (const [key, value] of Object.entries(draft.sourceReadyAt)) {
    const buildingId = key.split(":")[0] ?? "";
    if (existingIds.has(buildingId)) sourceReadyAt[key] = value;
  }
  draft.markets = markets;
  draft.mills = mills;
  draft.sourceReadyAt = sourceReadyAt;
  return draft;
};

const addEvent = (
  draft: VillageProductionState,
  event: Omit<VillageProductionEvent, "id">
): VillageProductionEvent => {
  const seq =
    finiteInt(draft.nextEventSeq, 1) || 1;
  draft.nextEventSeq = seq + 1;
  const entry: VillageProductionEvent = {
    ...event,
    id: `production-${seq}`,
  };
  draft.recentEvents.push(entry);
  return entry;
};

const buildingLabel = (building: VillageBuilding): string =>
  getBuildingSpec(building.kind).label;

const reachableTargets = (
  world: VillageWorld,
  graph: VillagePathGraph,
  fromId: string,
  kind: "market" | "mill",
  traffic?: Record<string, number>,
  visitMarket = false
): Array<{ building: VillageBuilding; path: GridCoord[]; cost: number }> => {
  const out: Array<{
    building: VillageBuilding;
    path: GridCoord[];
    cost: number;
  }> = [];
  for (const target of Object.values(world.buildings)
    .filter((building) => building.kind === kind)
    .sort(byId)) {
    const path = bestEntryPath(
      graph,
      fromId,
      target.id,
      traffic,
      visitMarket && target.kind === "market"
    );
    if (!path || path.length === 0) continue;
    out.push({
      building: target,
      path,
      cost: pathTravelCost(path, traffic, graph),
    });
  }
  out.sort(
    (a, b) =>
      a.cost - b.cost || a.building.id.localeCompare(b.building.id)
  );
  return out;
};

export interface ProductionCustomerOptions {
  /**
   * When true (default), a household only buys from a market whose reachable
   * flour arrives within the same bread window used by placement previews and
   * the Festival grade. Pass false to keep the legacy connectivity-only rule
   * for shared rooms and sandbox tools.
   */
  timedCustomers?: boolean;
}

// Dispatch may query every market for every home each tick. Graphs change on edits.
const customersByGraph = new WeakMap<VillagePathGraph, Map<string, ReadonlySet<string> | null>>();

/**
 * Unique timely cottages assigned to a garden market with reachable flour.
 * Returns null when no mill can reach the stall so local Festival sales keep
 * the connected produce fallback. Garden markets get their assigned slots
 * from the shared deterministic maximum matching, which also drives cottage
 * dispatch in the visit flow.
 */
export function timelyCustomerIds(
  world: VillageWorld,
  graph: VillagePathGraph,
  marketId: string
): ReadonlySet<string> | null {
  const market = world.buildings[marketId];
  if (!market || market.kind !== "market") return null;
  let cached = customersByGraph.get(graph);
  if (!cached) {
    cached = new Map();
    customersByGraph.set(graph, cached);
  }
  if (cached.has(marketId)) return cached.get(marketId) ?? null;
  const ids = reachableTargets(world, graph, marketId, "mill").length === 0
    ? null
    : new Set(getMarketAssignment(world, graph).byMarket[marketId] ?? []);
  cached.set(marketId, ids);
  return ids;
}

export const linkedCustomerHomes = (
  world: VillageWorld,
  graph: VillagePathGraph,
  marketId: string,
  options?: ProductionCustomerOptions
): VillageBuilding[] => {
  const market = world.buildings[marketId];
  const marketEntries = graph.buildingEntries[marketId] ?? [];
  if (marketEntries.length === 0) return [];
  const connected = Object.values(world.buildings)
    .filter(
      (building) =>
        (building.kind === "cottage" || building.kind === "town_center") &&
        entriesReach(
          graph,
          marketEntries,
          graph.buildingEntries[building.id] ?? []
        )
    )
    .sort(byId);
  if (!market || options?.timedCustomers === false) return connected;

  const timely = timelyCustomerIds(world, graph, marketId);
  return timely ? connected.filter((home) => timely.has(home.id)) : connected;
};

const marketRoster = (
  world: VillageWorld,
  homes: readonly VillageBuilding[]
) =>
  homes.flatMap((home) =>
    getBuildingCritters(world, home)
      .filter((view) => !view.active)
      .map((view) => view.identity)
  );

const chooseSaleGood = (
  record: MarketProductionState,
  favoriteGood: VillageGood,
  hasReachableMill: boolean
): VillageGood | null => {
  if (hasReachableMill) {
    return record.flour > 0 ? "flour" : null;
  }
  if (favoriteGood === "produce" && record.produce > 0) return "produce";
  if (record.flour > 0) return "flour";
  if (record.produce > 0) return "produce";
  return null;
};

const gardenerIdentity = (marketId: string) => {
  const seed = hashCritterSeed(101, 7, marketId, "garden");
  return resolveCritterIdentity(
    seed,
    seed % 3 === 0 ? "rabbit" : "hedgehog",
    seed % 2 === 0 ? "jolly" : "curious"
  );
};

const millerIdentity = (world: VillageWorld, mill: VillageBuilding) => {
  const views = getBuildingCritters(world, mill);
  const miller = views.find((view) => view.roleLabel === "Miller");
  if (miller) return miller.identity;
  return resolveCritterIdentity(
    hashCritterSeed(world.seed, 23, mill.id, "miller"),
    "hedgehog",
    "jolly"
  );
};

/** Moves reserved goods into the destination when a production courier arrives. */
export const completeProductionDelivery = (
  draft: VillageProductionState,
  world: VillageWorld,
  agent: Pick<
    VillageAgent,
    | "homeId"
    | "targetId"
    | "productionJob"
    | "goods"
    | "name"
    | "traitSeed"
    | "species"
    | "personality"
    | "favoriteGood"
    | "favoriteDish"
  >,
  elapsed: number
): VillageProductionEvent | null => {
  const job = agent.productionJob;
  const goods = agent.goods;
  if (!job || !goods) return null;
  const source = world.buildings[agent.homeId];
  const target = world.buildings[agent.targetId];
  if (!source || !target) return null;
  const courierName = agent.name ?? resolveAgentIdentity(agent).name;
  if (job === "market_to_mill" && goods === "produce") {
    const sourceRecord = draft.markets[source.id];
    const targetRecord = draft.mills[target.id];
    if (!sourceRecord || !targetRecord) return null;
    if (sourceRecord.produce <= 0) return null;
    if (targetRecord.produce >= MILL_PRODUCE_CAP) return null;
    sourceRecord.produce -= 1;
    targetRecord.produce += 1;
    targetRecord.lastProduceDeliveryAt = elapsed;
    return addEvent(draft, {
      kind: "haul_produce",
      buildingId: target.id,
      sourceId: source.id,
      at: elapsed,
      amount: 1,
      good: "produce",
      critterName: courierName,
      message: `${courierName} delivered fresh produce to ${buildingLabel(target)}.`,
    });
  }
  if (job === "mill_to_market" && goods === "flour") {
    const sourceRecord = draft.mills[source.id];
    const targetRecord = draft.markets[target.id];
    if (!sourceRecord || !targetRecord) return null;
    if (sourceRecord.flour <= 0) return null;
    if (targetRecord.flour >= MARKET_FLOUR_CAP) return null;
    sourceRecord.flour -= 1;
    targetRecord.flour += 1;
    targetRecord.lastRestockAt = elapsed;
    draft.totals.restocked += 1;
    return addEvent(draft, {
      kind: "restock",
      buildingId: target.id,
      sourceId: source.id,
      at: elapsed,
      amount: 1,
      good: "flour",
      critterName: courierName,
      message: `${courierName} restocked ${buildingLabel(target)} with flour & bread.`,
    });
  }
  return null;
};

export interface ProductionHaulPlan {
  job: ProductionJob;
  goods: VillageGood;
  sourceId: string;
  targetId: string;
  cooldownKey: string;
  path: GridCoord[];
}

/**
 * Chooses at most one outgoing hauler per source and job type, respecting
 * reserved stock, mill input capacity and market shelf capacity.
 */
export function planProductionHaulers(
  world: VillageWorld,
  graph: VillagePathGraph,
  production: VillageProductionState,
  agents: readonly VillageAgent[],
  elapsed: number,
  traffic?: Record<string, number>
): ProductionHaulPlan[] {
  if (world.mode !== "flow") return [];
  const plans: ProductionHaulPlan[] = [];
  const active = agents.filter(
    (agent) => !agent.returning && agent.productionJob
  );
  const outbound = (sourceId: string, job: ProductionJob): number =>
    active.filter(
      (agent) => agent.homeId === sourceId && agent.productionJob === job
    ).length;
  const inbound = (targetId: string, job: ProductionJob): number =>
    active.filter(
      (agent) => agent.targetId === targetId && agent.productionJob === job
    ).length;
  const plannedInbound = new Map<string, number>();
  const readyAt = production.sourceReadyAt ?? {};
  const markets = Object.values(world.buildings)
    .filter((building) => building.kind === "market")
    .sort(byId);
  const mills = Object.values(world.buildings)
    .filter((building) => building.kind === "mill")
    .sort(byId);

  for (const market of markets) {
    const key = `${market.id}:market_to_mill`;
    if ((readyAt[key] ?? 0) > elapsed) continue;
    if (outbound(market.id, "market_to_mill") >= 1) continue;
    const record = production.markets[market.id];
    if (!record || record.produce <= 0) continue;
    for (const target of reachableTargets(
      world,
      graph,
      market.id,
      "mill",
      traffic
    )) {
      const millRecord = production.mills[target.building.id];
      if (!millRecord) continue;
      const reservedKey = `market_to_mill:${target.building.id}`;
      const incoming =
        inbound(target.building.id, "market_to_mill") +
        (plannedInbound.get(reservedKey) ?? 0);
      if (millRecord.produce + incoming >= MILL_PRODUCE_CAP) continue;
      plans.push({
        job: "market_to_mill",
        goods: "produce",
        sourceId: market.id,
        targetId: target.building.id,
        cooldownKey: key,
        path: target.path,
      });
      plannedInbound.set(reservedKey, (plannedInbound.get(reservedKey) ?? 0) + 1);
      break;
    }
  }

  for (const mill of mills) {
    const key = `${mill.id}:mill_to_market`;
    if ((readyAt[key] ?? 0) > elapsed) continue;
    if (outbound(mill.id, "mill_to_market") >= 1) continue;
    const record = production.mills[mill.id];
    if (!record || record.flour <= 0) continue;
    for (const target of reachableTargets(
      world,
      graph,
      mill.id,
      "market",
      traffic,
      true
    )) {
      const marketRecord = production.markets[target.building.id];
      if (!marketRecord) continue;
      const reservedKey = `mill_to_market:${target.building.id}`;
      const incoming =
        inbound(target.building.id, "mill_to_market") +
        (plannedInbound.get(reservedKey) ?? 0);
      if (marketRecord.flour + incoming >= MARKET_FLOUR_CAP) continue;
      plans.push({
        job: "mill_to_market",
        goods: "flour",
        sourceId: mill.id,
        targetId: target.building.id,
        cooldownKey: key,
        path: target.path,
      });
      plannedInbound.set(reservedKey, (plannedInbound.get(reservedKey) ?? 0) + 1);
      break;
    }
  }
  return plans;
}

export interface ProductionAdvanceResult {
  production: VillageProductionState;
  deliveries: VillageDeliveryEvent[];
  servedDelta: number;
}

/** Records garden harvests, advances milling and sells stall stock. */
export const advanceProduction = (
  world: VillageWorld,
  graph: VillagePathGraph,
  previous: VillageProductionState | undefined,
  nextGardens: Record<string, GardenState> | undefined,
  agents: readonly VillageAgent[],
  elapsed: number,
  dt: number,
  options?: ProductionCustomerOptions
): ProductionAdvanceResult => {
  const draft = syncProductionState(world, previous ?? createProductionState());
  const deliveries: VillageDeliveryEvent[] = [];
  let servedDelta = 0;
  const markets = Object.values(world.buildings)
    .filter((building) => building.kind === "market")
    .sort(byId);
  const mills = Object.values(world.buildings)
    .filter((building) => building.kind === "mill")
    .sort(byId);
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;

  // 1. Garden handoffs deposit fresh produce into the market larder.
  for (const market of markets) {
    const record = draft.markets[market.id]!;
    const garden = nextGardens?.[market.id];
    if (!garden) {
      if (record.gardenIdentity !== undefined) {
        delete record.gardenIdentity;
        record.harvestsSeen = 0;
      }
      continue;
    }
    if (record.gardenIdentity !== garden.identity) {
      record.gardenIdentity = garden.identity;
      record.harvestsSeen = garden.harvests;
      continue;
    }
    if (garden.harvests > record.harvestsSeen) {
      const gained = garden.harvests - record.harvestsSeen;
      record.harvestsSeen = garden.harvests;
      const space = Math.max(0, MARKET_PRODUCE_CAP - record.produce);
      const added = Math.min(gained, space);
      if (added > 0) {
        record.produce += added;
        draft.totals.harvests += added;
        const gardener = gardenerIdentity(market.id);
        addEvent(draft, {
          kind: "harvest",
          buildingId: market.id,
          at: elapsed,
          amount: added,
          good: "produce",
          critterName: gardener.name,
          message: `${gardener.name} harvested ${added} fresh ${
            added === 1 ? "crop" : "crops"
          } for ${buildingLabel(market)}.`,
        });
      }
    }
  }

  // 2. Windmills turn fresh produce into flour & bread over time. A mill
  //    linked to a market with no nearby flower bed still bakes a slow
  //    standalone loaf so bread service never depends on a garden.
  for (const mill of mills) {
    const record = draft.mills[mill.id]!;
    if (record.produce <= 0) {
      record.processing = 0;
      if (record.flour >= MILL_FLOUR_CAP || safeDt <= 0) continue;
      const standalone = reachableTargets(
        world,
        graph,
        mill.id,
        "market",
        undefined,
        true
      ).some(
        ({ building }) =>
          !graph.gardens.some((plot) => plot.marketId === building.id)
      );
      if (!standalone) continue;
      record.breadTimer = clamp(
        (record.breadTimer ?? 0) + safeDt / MILL_BREAD_BASELINE_SECONDS,
        0,
        1
      );
      if (record.breadTimer < 1 - 1e-9) continue;
      let baked = 0;
      while (
        record.breadTimer >= 1 - 1e-9 &&
        record.flour < MILL_FLOUR_CAP
      ) {
        record.flour += 1;
        record.breadTimer -= 1;
        baked += 1;
      }
      if (record.breadTimer < 0) record.breadTimer = 0;
      if (baked > 0) {
        record.batches += baked;
        record.lastMilledAt = elapsed;
        draft.totals.milled += baked;
        const miller = millerIdentity(world, mill);
        addEvent(draft, {
          kind: "milled",
          buildingId: mill.id,
          at: elapsed,
          amount: baked,
          good: "flour",
          critterName: miller.name,
          message: `${miller.name} baked fresh ${
            baked === 1 ? "loaf" : "loaves"
          } at ${buildingLabel(mill)}.`,
        });
      }
      continue;
    }
    if (record.flour >= MILL_FLOUR_CAP) {
      record.processing = 0;
      continue;
    }
    if (safeDt <= 0) continue;
    record.processing += safeDt / millProcessingSeconds(mill);
    let produced = 0;
    while (
      record.processing >= 1 &&
      record.produce > 0 &&
      record.flour < MILL_FLOUR_CAP
    ) {
      record.produce -= 1;
      record.flour += 1;
      record.processing -= 1;
      produced += 1;
    }
    if (produced > 0) {
      record.batches += produced;
      record.lastMilledAt = elapsed;
      draft.totals.milled += produced;
      const miller = millerIdentity(world, mill);
      addEvent(draft, {
        kind: "milled",
        buildingId: mill.id,
        at: elapsed,
        amount: produced,
        good: "flour",
        critterName: miller.name,
        message: `${miller.name} milled ${produced} fresh ${
          produced === 1 ? "basket" : "baskets"
        } into flour & bread at ${buildingLabel(mill)}.`,
      });
    }
    if (record.produce <= 0 || record.flour >= MILL_FLOUR_CAP) {
      record.processing = 0;
    }
  }

  // 3. Market stalls sell to linked households, favouring baked goods when a
  //    windmill can process the larder's fresh produce.
  for (const market of markets) {
    const record = draft.markets[market.id]!;
    const homes = linkedCustomerHomes(world, graph, market.id, options);
    if (homes.length === 0) continue;
    const roster = marketRoster(world, homes);
    if (roster.length === 0) continue;
    const millTargets = reachableTargets(world, graph, market.id, "mill");
    const hasReachableMill = millTargets.length > 0;
    const hasStallStock =
      record.flour > 0 ||
      (!hasReachableMill && record.produce > 0);
    if (!hasStallStock || safeDt <= 0) continue;
    const interval = marketSaleSeconds(market);
    record.nextSaleTimer = Math.max(0, record.nextSaleTimer - safeDt);
    let guard = 0;
    while (record.nextSaleTimer <= 1e-9 && guard < 24) {
      const offset = hashString(market.id) % roster.length;
      const buyer = roster[(offset + record.sold) % roster.length]!;
      const good = chooseSaleGood(
        record,
        buyer.favoriteGood,
        hasReachableMill
      );
      if (!good) {
        record.nextSaleTimer = 0;
        break;
      }
      if (good === "flour") record.flour = Math.max(0, record.flour - 1);
      else record.produce = Math.max(0, record.produce - 1);
      record.sold += 1;
      draft.totals.sold += 1;
      record.lastSaleAt = elapsed;
      const points = 1;
      servedDelta += points;
      const event = addEvent(draft, {
        kind: "sale",
        buildingId: market.id,
        at: elapsed,
        amount: 1,
        points,
        good,
        critterName: buyer.name,
        boosted: false,
        message: `${buyer.name} bought ${goodLabel(good)}.`,
      });
      deliveries.push({
        id: `delivery-${event.id}`,
        gx: market.gx,
        gz: market.gz,
        color: market.color,
        points,
        harmony: false,
        plaza: false,
        at: elapsed,
        cargo: "coins",
      });
      record.nextSaleTimer += interval;
      guard += 1;
      const stillSellable = hasReachableMill
        ? record.flour > 0
        : record.produce > 0 || record.flour > 0;
      if (!stillSellable) break;
    }
  }

  const cutoff = elapsed - PRODUCTION_EVENT_TTL_SEC;
  draft.recentEvents = draft.recentEvents
    .filter((event) => event.at <= elapsed + 0.01 && event.at >= cutoff)
    .slice(-PRODUCTION_EVENT_LIMIT);
  return { production: draft, deliveries, servedDelta };
};

export const getProductionEventsFor = (
  production: VillageProductionState | undefined,
  buildingId: string,
  limit = 3
): VillageProductionEvent[] =>
  (production?.recentEvents ?? [])
    .filter(
      (event) =>
        event.buildingId === buildingId || event.sourceId === buildingId
    )
    .slice(-limit)
    .reverse();

const gardenProgressPercent = (state: GardenState): number =>
  Math.round(clamp(state.progress, 0, 1) * 100);

const gardenStep = (
  plotExists: boolean,
  state: GardenState | undefined
): ProductionStatusStep => {
  if (!plotExists) {
    return {
      key: "garden",
      label: "Kitchen Garden",
      detail: "No nearby flower bed",
      state: "blocked",
    };
  }
  if (!state) {
    return {
      key: "garden",
      label: "Kitchen Garden",
      detail: "Preparing beds",
      state: "waiting",
    };
  }
  const pct = gardenProgressPercent(state);
  switch (state.phase) {
    case "plant":
      return {
        key: "garden",
        label: "Kitchen Garden",
        detail: `Planting ${pct}%`,
        state: "working",
      };
    case "water":
      return {
        key: "garden",
        label: "Kitchen Garden",
        detail: `Watering ${pct}%`,
        state: "working",
      };
    case "grow":
      return {
        key: "garden",
        label: "Kitchen Garden",
        detail: `Growing ${pct}%`,
        state: "working",
      };
    case "harvest":
      return {
        key: "garden",
        label: "Kitchen Garden",
        detail: `Harvesting ${pct}%`,
        state: "working",
      };
    case "wait":
      return {
        key: "garden",
        label: "Kitchen Garden",
        detail: "Basket ready at the bed",
        state: "ready",
      };
    case "deliver":
      return {
        key: "garden",
        label: "Kitchen Garden",
        detail: "Carrying basket to the stall",
        state: "working",
      };
    case "handoff":
      return {
        key: "garden",
        label: "Kitchen Garden",
        detail: "Handing over the harvest basket",
        state: "working",
      };
    case "return":
      return {
        key: "garden",
        label: "Kitchen Garden",
        detail: "Walking back to the beds",
        state: "working",
      };
  }
};

const gardenPhaseWord = (state: GardenState): string => {
  switch (state.phase) {
    case "plant":
      return "planting";
    case "water":
      return "watering";
    case "grow":
      return "growing";
    case "harvest":
      return "harvesting";
    case "wait":
      return "waiting at the bed";
    case "deliver":
      return "carrying its basket";
    case "handoff":
      return "handing over its basket";
    case "return":
      return "returning to the beds";
  }
};

export const describeMarketProduction = (
  world: VillageWorld,
  graph: VillagePathGraph,
  marketId: string,
  production: VillageProductionState | undefined,
  gardens: Record<string, GardenState> | undefined,
  agents: readonly VillageAgent[],
  elapsed: number,
  options?: ProductionCustomerOptions
): ProductionBuildingReport | null => {
  const market = world.buildings[marketId];
  if (!market || market.kind !== "market") return null;
  const record =
    production?.markets[marketId] ?? createMarketRecord(market);
  const plot = graph.gardens.find((entry) => entry.marketId === marketId);
  const gardenState = gardens?.[marketId];
  const homes = linkedCustomerHomes(world, graph, marketId, options);
  const millTargets = reachableTargets(world, graph, marketId, "mill");
  const firstMill = millTargets[0]?.building;
  const millLabel = firstMill ? buildingLabel(firstMill) : "Windmill";
  const outgoingProduce = agents.filter(
    (agent) =>
      !agent.returning &&
      agent.productionJob === "market_to_mill" &&
      agent.homeId === marketId
  );
  const inboundFlour = agents.filter(
    (agent) =>
      !agent.returning &&
      agent.productionJob === "mill_to_market" &&
      agent.targetId === marketId
  );
  const hasReachableMill = millTargets.length > 0;

  const millStep: ProductionStatusStep = (() => {
    if (!hasReachableMill) {
      return {
        key: "mill",
        label: "Windmill",
        detail: "No windmill linked",
        state: "blocked",
      };
    }
    if (outgoingProduce.length > 0) {
      return {
        key: "mill",
        label: "Windmill",
        detail: `Hauling produce to ${millLabel}`,
        state: "working",
      };
    }
    if (inboundFlour.length > 0) {
      return {
        key: "mill",
        label: "Windmill",
        detail: `Flour inbound from ${millLabel}`,
        state: "working",
      };
    }
    const millRecord = production?.mills[firstMill!.id];
    const room = (millRecord?.produce ?? 0) < MILL_PRODUCE_CAP;
    return {
      key: "mill",
      label: "Windmill",
      detail: room ? `Linked to ${millLabel}` : `${millLabel} input full`,
      state: room ? "ready" : "waiting",
    };
  })();

  const stallState: ProductionTone =
    record.flour > 0 || (!hasReachableMill && record.produce > 0)
      ? "ready"
      : inboundFlour.length > 0
        ? "working"
        : "waiting";
  const steps: ProductionStatusStep[] = [
    gardenStep(Boolean(plot), gardenState),
    millStep,
    {
      key: "stall",
      label: "Stall",
      detail: `${record.flour} baked · ${record.produce} fresh`,
      state: stallState,
    },
  ];

  let tone: ProductionTone = "waiting";
  let reason = "Waiting for the first garden harvest.";
  if (record.flour > 0 || (!hasReachableMill && record.produce > 0)) {
    if (homes.length === 0) {
      tone = "blocked";
      reason =
        "No cottage customers — connect a Cottage by road to sell at this stall.";
    } else if (record.flour > 0) {
      const secs = Math.max(0, record.nextSaleTimer);
      tone = secs <= 0.01 ? "ready" : "working";
      reason =
        secs <= 0.01
          ? "Customer is at the stall — selling baked goods now."
          : `Selling baked goods — next customer in ${secs.toFixed(1)}s.`;
    } else {
      const secs = Math.max(0, record.nextSaleTimer);
      tone = secs <= 0.01 ? "ready" : "working";
      reason =
        secs <= 0.01
          ? "Customer is at the stall — selling fresh produce now."
          : `No windmill linked — selling fresh produce directly (next customer in ${secs.toFixed(1)}s).`;
    }
  } else if (record.produce > 0) {
    if (outgoingProduce.length > 0) {
      tone = "working";
      reason = `Fresh produce is on its way to ${millLabel}.`;
    } else {
      const allFull = millTargets.every(({ building }) => {
        const millRecord = production?.mills[building.id];
        return (millRecord?.produce ?? 0) >= MILL_PRODUCE_CAP;
      });
      if (allFull) {
        tone = "blocked";
        reason = `Windmill input is full — waiting for ${millLabel} to finish milling.`;
      } else {
        tone = "waiting";
        reason = `Fresh produce is ready — next haul to ${millLabel} leaves shortly.`;
      }
    }
  } else if (inboundFlour.length > 0) {
    tone = "working";
    reason = `Flour & bread are on the way from ${millLabel}.`;
  } else if (outgoingProduce.length > 0) {
    tone = "working";
    reason = `Fresh produce is on its way to ${millLabel}.`;
  } else if (!plot && !hasReachableMill) {
    tone = "blocked";
    reason =
      "No kitchen garden — plant a Flower Bed within 4 tiles of the market on clear meadow for produce.";
  } else if (!plot) {
    tone = "waiting";
    reason =
      "Windmill supplies flour & bread — plant a Flower Bed within 4 tiles of the market for fresh produce and honey.";
  } else if (gardenState) {
    if (
      gardenState.phase === "plant" ||
      gardenState.phase === "water" ||
      gardenState.phase === "grow" ||
      gardenState.phase === "harvest"
    ) {
      tone = "waiting";
      reason = `Waiting for the next harvest — garden is ${gardenPhaseWord(
        gardenState
      )} (${gardenProgressPercent(gardenState)}%).`;
    } else if (gardenState.phase === "wait") {
      tone = "waiting";
      reason = "Garden basket is waiting for a clear stall.";
    } else {
      tone = "working";
      reason = "Garden basket is on its way to the stall.";
    }
  } else if (!hasReachableMill) {
    tone = "blocked";
    reason =
      "No windmill linked — build a road-connected Windmill to process garden harvests.";
  } else if (homes.length === 0) {
    tone = "blocked";
    reason =
      "No cottage customers — connect a Cottage by road to sell at this stall.";
  } else if (record.sold > 0) {
    tone = "waiting";
    reason = "Stall sold out — waiting for the next garden harvest.";
  }

  return {
    buildingId: marketId,
    kind: "market",
    headline: `${record.flour} baked · ${record.produce} fresh · ${record.sold} sold`,
    reason,
    tone,
    steps,
    produce: record.produce,
    flour: record.flour,
    produceCap: MARKET_PRODUCE_CAP,
    flourCap: MARKET_FLOUR_CAP,
    nextSaleInSec: Math.max(0, record.nextSaleTimer),
    sold: record.sold,
    haulerCount: outgoingProduce.length + inboundFlour.length,
    events: getProductionEventsFor(production, marketId),
  };
};

export const describeMillProduction = (
  world: VillageWorld,
  graph: VillagePathGraph,
  millId: string,
  production: VillageProductionState | undefined,
  agents: readonly VillageAgent[]
): ProductionBuildingReport | null => {
  const mill = world.buildings[millId];
  if (!mill || mill.kind !== "mill") return null;
  const record = production?.mills[millId] ?? createMillRecord();
  const marketTargets = reachableTargets(
    world,
    graph,
    millId,
    "market",
    undefined,
    true
  );
  const reachableMarkets = marketTargets.map((entry) => entry.building);
  const gardenMarkets = reachableMarkets.filter((market) =>
    graph.gardens.some((plot) => plot.marketId === market.id)
  );
  const firstMarket = reachableMarkets[0];
  const marketLabel = firstMarket ? buildingLabel(firstMarket) : "Market";
  const incomingProduce = agents.filter(
    (agent) =>
      !agent.returning &&
      agent.productionJob === "market_to_mill" &&
      agent.targetId === millId
  );
  const outgoingFlour = agents.filter(
    (agent) =>
      !agent.returning &&
      agent.productionJob === "mill_to_market" &&
      agent.homeId === millId
  );
  const progressPct = Math.round(clamp(record.processing, 0, 1) * 100);

  const gardenStep: ProductionStatusStep = (() => {
    if (reachableMarkets.length === 0) {
      return {
        key: "garden",
        label: "Kitchen Garden",
        detail: "No market linked",
        state: "blocked",
      };
    }
    if (gardenMarkets.length === 0) {
      return {
        key: "garden",
        label: "Kitchen Garden",
        detail: "No nearby flower bed",
        state: "waiting",
      };
    }
    return {
      key: "garden",
      label: "Kitchen Garden",
      detail: `Harvests from ${buildingLabel(gardenMarkets[0]!)}`,
      state: "ready",
    };
  })();

  const millStep: ProductionStatusStep = (() => {
    if (record.produce > 0 && record.flour < MILL_FLOUR_CAP) {
      return {
        key: "mill",
        label: "Windmill",
        detail: `Milling ${progressPct}%`,
        state: "working",
      };
    }
    if (record.flour >= MILL_FLOUR_CAP) {
      return {
        key: "mill",
        label: "Windmill",
        detail: `Flour store full (${record.flour}/${MILL_FLOUR_CAP})`,
        state: "blocked",
      };
    }
    if (record.flour > 0) {
      return {
        key: "mill",
        label: "Windmill",
        detail: `Flour ready (${record.flour})`,
        state: "ready",
      };
    }
    return {
      key: "mill",
      label: "Windmill",
      detail: "Idle — waiting for produce",
      state: "waiting",
    };
  })();

  const stallStep: ProductionStatusStep = (() => {
    if (reachableMarkets.length === 0) {
      return {
        key: "stall",
        label: "Market Stall",
        detail: "No market linked",
        state: "blocked",
      };
    }
    if (outgoingFlour.length > 0) {
      return {
        key: "stall",
        label: "Market Stall",
        detail: `Shipping to ${marketLabel}`,
        state: "working",
      };
    }
    const hasRoom = marketTargets.some(({ building }) => {
      const marketRecord = production?.markets[building.id];
      return (marketRecord?.flour ?? 0) < MARKET_FLOUR_CAP;
    });
    return {
      key: "stall",
      label: "Market Stall",
      detail: hasRoom
        ? `Linked to ${marketLabel}`
        : "Market stalls full",
      state: hasRoom ? "ready" : "waiting",
    };
  })();

  let tone: ProductionTone = "waiting";
  let reason =
    "Waiting for fresh produce from a market garden — the garden is still growing.";
  if (reachableMarkets.length === 0) {
    tone = "blocked";
    reason =
      "No market linked — connect a Market by road so the windmill can receive produce and ship flour.";
  } else if (record.produce > 0 && record.flour >= MILL_FLOUR_CAP) {
    if (outgoingFlour.length > 0) {
      tone = "working";
      reason = `Flour & bread are on their way to ${marketLabel}.`;
    } else {
      tone = "blocked";
      reason =
        "Flour store is full — connect a Market with free stall room to ship.";
    }
  } else if (outgoingFlour.length > 0) {
    tone = "working";
    reason = `Flour & bread are on their way to ${marketLabel}.`;
  } else if (record.produce > 0 && record.flour < MILL_FLOUR_CAP) {
    const secondsLeft = Math.max(
      0,
      (1 - record.processing) * millProcessingSeconds(mill)
    );
    tone = "working";
    reason = `Milling fresh produce into flour & bread — ${progressPct}% done (${secondsLeft.toFixed(
      1
    )}s left).`;
  } else if (record.flour > 0) {
    const anyMarketRoom = marketTargets.some(({ building }) => {
      const marketRecord = production?.markets[building.id];
      return (marketRecord?.flour ?? 0) < MARKET_FLOUR_CAP;
    });
    if (incomingProduce.length > 0) {
      tone = "working";
      reason = `Flour ready — shipping to ${marketLabel}, with more produce inbound.`;
    } else if (!anyMarketRoom) {
      tone = "blocked";
      reason =
        "Market stalls are full — waiting for sales before shipping flour.";
    } else {
      tone = "ready";
      reason = `Flour & bread ready — next shipment to ${marketLabel} leaves shortly.`;
    }
  } else if (incomingProduce.length > 0) {
    tone = "working";
    reason = `Fresh produce is on its way from ${marketLabel}.`;
  } else if (gardenMarkets.length === 0) {
    tone = "waiting";
    reason =
      "No Flower Bed near a linked Market yet — plant a Flower Bed within 4 tiles of a Market so fresh produce and honey can reach the windmill.";
  }

  return {
    buildingId: millId,
    kind: "mill",
    headline: `${record.flour} flour · ${record.produce} produce · ${record.batches} milled`,
    reason,
    tone,
    steps: [gardenStep, millStep, stallStep],
    produce: record.produce,
    flour: record.flour,
    produceCap: MILL_PRODUCE_CAP,
    flourCap: MILL_FLOUR_CAP,
    processingProgress: record.processing,
    sold: 0,
    haulerCount: incomingProduce.length + outgoingFlour.length,
    events: getProductionEventsFor(production, millId),
  };
};


