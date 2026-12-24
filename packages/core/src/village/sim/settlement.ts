/**
 * Village-scale settlement growth for the village slice.
 *
 * Visible residents stay a cozy walking cast. Census population can keep
 * rising after that cast is full, housed in upgraded shared lodging. Trade
 * buildings unlock small technologies that change production and building.
 */

import { cargoGet } from "./cargo";
import {
  VILLAGE_FOOD_ITEM,
  VILLAGE_MATERIALS_ITEM,
  type VillageSiteDefinition,
  type VillageSimState,
} from "./types";

const MATERIALS_EPSILON = 1e-9;

export const VILLAGE_VISIBLE_CAST_CAP = 12;
export const VILLAGE_CENSUS_CAP = 72;
export const VILLAGE_COTTAGE_CAPACITY = 2;
export const VILLAGE_LODGE_CAPACITY = 6;
export const VILLAGE_LONGHOUSE_CAPACITY = 12;
export const VILLAGE_HOUSING_LOOKAHEAD = 2;
export const VILLAGE_MATERIALS_TARGET = 3;
export const VILLAGE_WORKSHOP_MATERIALS_TARGET = 6;
export const VILLAGE_FIRST_TRADE_CENSUS = 14;
export const VILLAGE_SECOND_TRADE_CENSUS = 20;
/**
 * Trade building ladder: a trade first appears as a light stand, then hardens
 * into a brick-and-mortar building and finally a chimney-and-shopfront shop.
 * Upgrades need a growing community plus sustained food throughput delivered
 * into stores (so the baking trade's extra yields are the visible cause).
 */
export const VILLAGE_TRADE_UPGRADE_TIER2_CENSUS = 16;
export const VILLAGE_TRADE_UPGRADE_TIER3_CENSUS = 22;
export const VILLAGE_TRADE_UPGRADE_TIER2_FOOD_PER_RESIDENT = 1.5;
export const VILLAGE_TRADE_UPGRADE_TIER3_FOOD_PER_RESIDENT = 1.75;

export type VillageHousingUpgrade = "lodge" | "longhouse";
export type VillageFirstTradeId = "carpentry" | "baking" | "nets";
export type VillageSecondTradeId = "milling" | "curing" | "kilning";
export type VillageTradeId =
  | VillageFirstTradeId
  | VillageSecondTradeId;

export const VILLAGE_FIRST_TRADE_IDS: readonly VillageFirstTradeId[] =
  Object.freeze(["carpentry", "baking", "nets"]);
export const VILLAGE_SECOND_TRADE_IDS: readonly VillageSecondTradeId[] =
  Object.freeze(["milling", "curing", "kilning"]);

export const VILLAGE_TRADE_BY_BUILDING: Readonly<
  Record<
    "workshop" | "bakery" | "boathouse" | "mill" | "smokehouse" | "kiln",
    VillageTradeId
  >
> = Object.freeze({
  workshop: "carpentry",
  bakery: "baking",
  boathouse: "nets",
  mill: "milling",
  smokehouse: "curing",
  kiln: "kilning",
});

export function villageTradeTier(trade: VillageTradeId): 1 | 2 {
  return trade === "milling" || trade === "curing" || trade === "kilning"
    ? 2
    : 1;
}

export function villageCensusPopulation(state: VillageSimState): number {
  const census = state.population?.census;
  if (typeof census === "number" && Number.isFinite(census) && census > 0) {
    return Math.max(state.residents.length, Math.floor(census));
  }
  return state.residents.length;
}

export function villageHousingCapacity(
  sites: readonly VillageSiteDefinition[]
): number {
  let total = 0;
  for (const site of sites) {
    if (site.rule.type !== "home") continue;
    if (site.advertisements && site.advertisements.length > 0) {
      if (!site.advertisements.some((ad) => ad.actionKind === "rest")) continue;
    }
    total += Math.max(0, Math.floor(site.rule.capacity));
  }
  return total;
}

export function villageHousingCapacityForUpgrade(
  upgrade: VillageHousingUpgrade | undefined
): number {
  if (upgrade === "longhouse") return VILLAGE_LONGHOUSE_CAPACITY;
  if (upgrade === "lodge") return VILLAGE_LODGE_CAPACITY;
  return VILLAGE_COTTAGE_CAPACITY;
}

export function nextVillageHousingUpgrade(
  upgrade: VillageHousingUpgrade | undefined
): VillageHousingUpgrade | null {
  if (upgrade === undefined) return "lodge";
  if (upgrade === "lodge") return "longhouse";
  return null;
}

export function villageUnlockedTrades(
  sites: readonly VillageSiteDefinition[]
): readonly VillageTradeId[] {
  const trades = new Set<VillageTradeId>();
  for (const site of sites) {
    if (site.rule.type === "project") continue;
    const trade =
      VILLAGE_TRADE_BY_BUILDING[
        site.kind as keyof typeof VILLAGE_TRADE_BY_BUILDING
      ];
    if (trade !== undefined) trades.add(trade);
  }
  return [...trades].sort();
}

export function villageHasTrade(
  sites: readonly VillageSiteDefinition[],
  trade: VillageTradeId
): boolean {
  return villageUnlockedTrades(sites).includes(trade);
}

export function villageSecondTierTradesUnlocked(state: VillageSimState): boolean {
  const unlocked = villageUnlockedTrades(state.sites);
  return (
    VILLAGE_FIRST_TRADE_IDS.every((trade) => unlocked.includes(trade)) &&
    villageCensusPopulation(state) >= VILLAGE_SECOND_TRADE_CENSUS
  );
}

export function villageTradeUpgradeEligibility(
  state: VillageSimState,
  siteId: string,
  tier: 2 | 3
): { readonly eligible: boolean; readonly reason: string | null } {
  const subject = state.sites.find((site) => site.id === siteId);
  if (!subject) return { eligible: false, reason: "subject_missing" };
  const trade =
    VILLAGE_TRADE_BY_BUILDING[
      subject.kind as keyof typeof VILLAGE_TRADE_BY_BUILDING
    ];
  if (trade === undefined) {
    return { eligible: false, reason: "unsupported_subject" };
  }
  if (subject.rule.type === "project") {
    return { eligible: false, reason: "subject_not_built" };
  }
  if (!villageHasTrade(state.sites, trade)) {
    return { eligible: false, reason: "trade_locked" };
  }
  const census = villageCensusPopulation(state);
  const requiredCensus =
    tier === 3
      ? VILLAGE_TRADE_UPGRADE_TIER3_CENSUS
      : VILLAGE_TRADE_UPGRADE_TIER2_CENSUS;
  if (census < requiredCensus) {
    return { eligible: false, reason: "trade_upgrade_census_low" };
  }
  const deliveredFood = state.ledger?.delivered?.food ?? 0;
  const requiredFood =
    census *
    (tier === 3
      ? VILLAGE_TRADE_UPGRADE_TIER3_FOOD_PER_RESIDENT
      : VILLAGE_TRADE_UPGRADE_TIER2_FOOD_PER_RESIDENT);
  if (deliveredFood + 1e-9 < requiredFood) {
    return { eligible: false, reason: "trade_upgrade_demand_low" };
  }
  return { eligible: true, reason: null };
}

export function villageTradeEligibility(
  state: VillageSimState,
  trade: VillageTradeId
): { readonly eligible: boolean; readonly reason: string | null } {
  if (villageHasTrade(state.sites, trade)) {
    return { eligible: false, reason: "trade_already_unlocked" };
  }
  if (villageTradeTier(trade) === 1) {
    return villageCensusPopulation(state) < VILLAGE_FIRST_TRADE_CENSUS
      ? { eligible: false, reason: "trade_census_low" }
      : { eligible: true, reason: null };
  }
  const unlocked = villageUnlockedTrades(state.sites);
  const firstTierReady = VILLAGE_FIRST_TRADE_IDS.every((entry) =>
    unlocked.includes(entry)
  );
  if (!firstTierReady) {
    return { eligible: false, reason: "trade_prerequisites_missing" };
  }
  if (villageCensusPopulation(state) < VILLAGE_SECOND_TRADE_CENSUS) {
    return { eligible: false, reason: "trade_census_low" };
  }
  return { eligible: true, reason: null };
}

export function villageMaterialsTarget(state: VillageSimState): number {
  return villageHasTrade(state.sites, "carpentry")
    ? VILLAGE_WORKSHOP_MATERIALS_TARGET
    : VILLAGE_MATERIALS_TARGET;
}

function countsAsHousing(site: VillageSiteDefinition): boolean {
  if (site.rule.type !== "home") return false;
  if (site.advertisements === undefined || site.advertisements.length === 0) {
    return true;
  }
  return site.advertisements.some(
    (advertisement) => advertisement.actionKind === "rest"
  );
}

function hasSelectedIncompleteProject(state: VillageSimState): boolean {
  for (const site of state.sites) {
    if (site.rule.type !== "project" && site.rule.type !== "repair_edge") {
      continue;
    }
    const project = state.projects[site.id];
    if (!project?.selected) continue;
    if (state.pendingCompletions.some((pending) => pending.siteId === site.id)) {
      continue;
    }
    const completion =
      site.rule.type === "repair_edge"
        ? { kind: "repair_edge" as const, edgeId: site.rule.edgeId }
        : site.rule.completion;
    if (completion.kind !== "place_change") {
      const edge = state.graph.edges.find(
        (entry) => entry.id === completion.edgeId
      );
      if (!edge || edge.passable) continue;
    }
    return true;
  }
  return false;
}

/**
 * Growth-aware pressure keeps idle residents available for settlement work
 * instead of resting at home: housing lookahead, material targets and
 * selected-but-unfinished projects all count as outstanding duties.
 */
export function villageSettlementLaborPressure(
  state: VillageSimState
): boolean {
  if (!state.population) return false;
  const homes = state.sites.filter(countsAsHousing);
  if (homes.length > 0 && state.residents.length > 0) {
    const doorNodes = new Set(homes.flatMap((home) => home.nodeIds));
    const unhoused = state.residents.some(
      (resident) => !doorNodes.has(resident.homeNodeId)
    );
    const capacity = villageHousingCapacity(state.sites);
    const census = villageCensusPopulation(state);
    if (
      unhoused ||
      census + VILLAGE_HOUSING_LOOKAHEAD + MATERIALS_EPSILON >= capacity
    ) {
      return true;
    }
    for (const home of homes) {
      if (home.rule.type !== "home") continue;
      const occupancy = state.residents.filter((resident) =>
        home.nodeIds.includes(resident.homeNodeId)
      ).length;
      if (occupancy > home.rule.capacity + MATERIALS_EPSILON) return true;
    }
  }
  let materials = 0;
  for (const store of state.stores) {
    materials += cargoGet(store.cargo, VILLAGE_MATERIALS_ITEM);
  }
  if (materials + MATERIALS_EPSILON < villageMaterialsTarget(state)) return true;
  return hasSelectedIncompleteProject(state);
}

export function applyVillageTradeToProduce(
  kind: string,
  workSeconds: number,
  outputs: Readonly<Record<string, number>>,
  trades: readonly VillageTradeId[]
): { workSeconds: number; outputs: Record<string, number> } {
  const nextOutputs = { ...outputs };
  let nextWork = workSeconds;
  if (trades.includes("baking") && kind === "garden") {
    nextOutputs[VILLAGE_FOOD_ITEM] = Math.max(
      2,
      nextOutputs[VILLAGE_FOOD_ITEM] ?? 1
    );
  }
  if (trades.includes("milling") && kind === "garden") {
    nextOutputs[VILLAGE_FOOD_ITEM] =
      (nextOutputs[VILLAGE_FOOD_ITEM] ?? 1) + 1;
  }
  if (trades.includes("nets") && kind === "fishing") {
    nextWork = Math.max(1.5, workSeconds * 0.7);
  }
  if (trades.includes("curing") && kind === "fishing") {
    nextOutputs[VILLAGE_FOOD_ITEM] =
      (nextOutputs[VILLAGE_FOOD_ITEM] ?? 1) + 1;
  }
  if (
    trades.includes("kilning") &&
    (kind === "grove" || kind === "workshop")
  ) {
    nextOutputs[VILLAGE_MATERIALS_ITEM] =
      (nextOutputs[VILLAGE_MATERIALS_ITEM] ?? 0) + 1;
  }
  return { workSeconds: nextWork, outputs: nextOutputs };
}

export function applyVillageTradeToBuildSeconds(
  workSeconds: number,
  trades: readonly VillageTradeId[]
): number {
  if (!trades.includes("carpentry")) return workSeconds;
  return Math.max(3, workSeconds * 0.7);
}
