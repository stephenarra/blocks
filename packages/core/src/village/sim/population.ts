/**
 * Deterministic village population growth / migration policy (opt-in).
 * One plain state, one pending entrant, one cadence, fixed tuning constants.
 * Parent integration emits events, creates the resident from the returned
 * entrant (`createVillagePopulationResident`) and starts ordinary travel.
 * This module never mutates the world, residents, homes or cargo.
 * Policy: spare explicit home capacity + sustained reachable store food net
 * of commitments (reserve scales with population) + cooldown + pop cap.
 * Arrival prefers authored nodes, else graph access with meaningful walk;
 * provenance explicit. One pending entrant reserves a slot; interruption or
 * timeout cancels and releases it. No starting cargo or food debit. Pause and
 * recovery are explicit in state; parent emits events from the decision.
 */

import { cargoGet, normalizeCargo } from "./cargo";
import { findVillageRoute, villageRouteCost } from "./graph";
import {
  VILLAGE_FOOD_ITEM,
  type VillageCommitment,
  type VillageGraph,
  type VillageResident,
  type VillageResidentInit,
  type VillageRoute,
  type VillageSiteDefinition,
  type VillageSimState,
  type VillageStoreState,
} from "./types";

const EPS = 1e-9;
const round = (value: number) => Math.round(value * 1_000_000) / 1_000_000;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const VILLAGE_POPULATION_TUNING = Object.freeze({
  intervalSeconds: 1,
  sustainSeconds: 1,
  cooldownSeconds: 2,
  foodReservePerResident: 1,
  maxPopulation: 72,
  visibleCastCap: 12,
  minimumHomeWalkEdges: 1,
  entrantTimeoutSeconds: 30,
});

export type VillagePopulationWorld = Pick<VillageSimState, "graph" | "sites" | "elapsedSeconds"> & {
  readonly residents: readonly Pick<VillageResident, "id" | "homeNodeId" | "nodeId" | "travel">[];
  readonly stores: readonly Pick<VillageStoreState, "siteId" | "nodeId" | "cargo">[];
  readonly commitments: readonly Pick<VillageCommitment, "storeId" | "item" | "quantity">[];
};

export type VillagePopulationArrivalProvenance = "authored_arrival" | "graph_access";
export type VillagePopulationBlockReason =
  | "population_limit"
  | "cooldown"
  | "no_home_capacity"
  | "food_reserve_low"
  | "no_meaningful_arrival"
  | "sustaining_reserve";
export type VillagePopulationPauseReason = Exclude<
  VillagePopulationBlockReason,
  "cooldown" | "sustaining_reserve"
>;
export type VillagePopulationCancelReason =
  | "entrant_timeout"
  | "home_removed"
  | "capacity_lost"
  | "route_lost"
  | "food_reserve_low";

export interface VillagePopulationEntrant {
  readonly id: string;
  readonly name: string;
  readonly homeSiteId: string;
  readonly homeNodeId: string;
  readonly arrivalNodeId: string;
  readonly arrivalProvenance: VillagePopulationArrivalProvenance;
  readonly route: VillageRoute;
  readonly welcomedAtSeconds: number;
}

export interface VillagePopulationState {
  nextEntrantSequence: number;
  nextEvaluationSeconds: number;
  cooldownUntilSeconds: number;
  qualifiedSinceSeconds: number | null;
  pauseReason: VillagePopulationPauseReason | null;
  pauseSinceSeconds: number | null;
  pending: VillagePopulationEntrant | null;
  /** Village census, including households not drawn as walking residents. */
  census: number;
}
export function createVillagePopulationState(
  census = 0
): VillagePopulationState {
  return { nextEntrantSequence: 1, nextEvaluationSeconds: 0, cooldownUntilSeconds: 0, qualifiedSinceSeconds: null, pauseReason: null, pauseSinceSeconds: null, pending: null, census };
}

export type VillagePopulationDecision =
  | { readonly kind: "idle" }
  | { readonly kind: "blocked"; readonly reason: VillagePopulationBlockReason; readonly foodAvailable: number | null; readonly foodRequired: number; readonly spareCapacity: number | null; readonly pauseChanged: boolean }
  | { readonly kind: "admitted"; readonly entrant: VillagePopulationEntrant; readonly foodAvailable: number; readonly foodRequired: number; readonly spareCapacity: number }
  | { readonly kind: "settled"; readonly census: number; readonly foodAvailable: number; readonly foodRequired: number; readonly spareCapacity: number }
  | { readonly kind: "joined"; readonly entrant: VillagePopulationEntrant }
  | { readonly kind: "canceled"; readonly entrant: VillagePopulationEntrant; readonly reason: VillagePopulationCancelReason };

export interface VillagePopulationResult { readonly state: VillagePopulationState; readonly decision: VillagePopulationDecision }

const isHome = (site: VillageSiteDefinition) => site.rule.type === "home";
const capacityOf = (site: VillageSiteDefinition) => site.rule.type === "home" ? Math.max(0, Math.floor(site.rule.capacity)) : 0;
const occupancyOf = (world: VillagePopulationWorld, home: VillageSiteDefinition) => world.residents.filter((r) => home.nodeIds.includes(r.homeNodeId)).length;
const spareOf = (world: VillagePopulationWorld, home: VillageSiteDefinition) => Math.max(0, capacityOf(home) - occupancyOf(world, home));

function reachableNetFood(world: VillagePopulationWorld, nodeId: string): number {
  let total = 0;
  for (const store of world.stores) {
    if (!store.nodeId || findVillageRoute(world.graph, nodeId, store.nodeId) === null) continue;
    const food = cargoGet(normalizeCargo(store.cargo), VILLAGE_FOOD_ITEM);
    let committed = 0;
    for (const c of world.commitments) if (c.storeId === store.siteId && c.item === VILLAGE_FOOD_ITEM) committed += Math.max(0, c.quantity);
    total += Math.max(0, food - committed);
  }
  return total;
}

/** Route from arrival node to home (reverse of home->arrival tree path). */
function walkToHome(graph: VillageGraph, homeNodeId: string, arrivalNodeId: string): VillageRoute | null {
  const forward = findVillageRoute(graph, homeNodeId, arrivalNodeId);
  if (!forward) return null;
  if (forward.edgeIds.length === 0) return { nodeIds: [], edgeIds: [] };
  return { nodeIds: [homeNodeId, ...forward.nodeIds].reverse().slice(1), edgeIds: [...forward.edgeIds].reverse() };
}

interface PlanCandidate {
  readonly homeSiteId: string;
  readonly homeNodeId: string;
  readonly arrivalNodeId: string;
  readonly arrivalProvenance: VillagePopulationArrivalProvenance;
  readonly route: VillageRoute;
  readonly travelCost: number;
  readonly foodAvailable: number;
  readonly spareCapacity: number;
}

function comparePlans(a: PlanCandidate, b: PlanCandidate): number {
  return a.travelCost - b.travelCost ||
    cmp(a.homeSiteId, b.homeSiteId) ||
    cmp(a.homeNodeId, b.homeNodeId) ||
    cmp(a.arrivalNodeId, b.arrivalNodeId);
}

type PlanEvaluation =
  | { readonly kind: "blocked"; readonly reason: "no_home_capacity" | "food_reserve_low" | "no_meaningful_arrival"; readonly foodAvailable: number | null; readonly spareCapacity: number }
  | ({ readonly kind: "ready" } & PlanCandidate);

function evaluatePlan(world: VillagePopulationWorld, population: number, authoredArrivals?: readonly string[]): PlanEvaluation {
  const nodeIds = new Set(world.graph.nodes.map((n) => n.id));
  const homes = [...world.sites].filter(isHome).sort((a, b) => cmp(a.id, b.id));
  const totalCapacity = homes.reduce((sum, h) => sum + capacityOf(h), 0);
  const spareCapacity = Math.max(0, totalCapacity - population);
  const spareHomes = homes.filter((h) => spareOf(world, h) >= 1 && h.nodeIds.some((n) => nodeIds.has(n)));
  const candidateHomes =
    world.residents.length >= VILLAGE_POPULATION_TUNING.visibleCastCap
      ? homes.filter((h) => h.nodeIds.some((n) => nodeIds.has(n)))
      : spareHomes;
  if (spareCapacity < 1 || candidateHomes.length === 0) {
    return { kind: "blocked", reason: "no_home_capacity", foodAvailable: null, spareCapacity: 0 };
  }
  const foodRequired =
    VILLAGE_POPULATION_TUNING.foodReservePerResident *
    Math.min(population + 1, VILLAGE_POPULATION_TUNING.visibleCastCap + 2);
  let maxSpareFood = 0;
  const withFood: Array<{ home: VillageSiteDefinition; homeNodeId: string; foodAvailable: number }> = [];
  for (const home of candidateHomes) {
    for (const homeNodeId of [...home.nodeIds].sort(cmp)) {
      if (!nodeIds.has(homeNodeId)) continue;
      const foodAvailable = reachableNetFood(world, homeNodeId);
      if (foodAvailable > maxSpareFood) maxSpareFood = foodAvailable;
      if (foodAvailable + EPS >= foodRequired) withFood.push({ home, homeNodeId, foodAvailable });
    }
  }
  if (withFood.length === 0) return { kind: "blocked", reason: "food_reserve_low", foodAvailable: maxSpareFood, spareCapacity };
  const consider = (arrivals: readonly string[], arrivalProvenance: VillagePopulationArrivalProvenance): PlanCandidate | null => {
    let best: PlanCandidate | null = null;
    for (const { home, homeNodeId, foodAvailable } of withFood) {
      for (const arrivalNodeId of arrivals) {
        const route = walkToHome(world.graph, homeNodeId, arrivalNodeId);
        if (!route || route.edgeIds.length < VILLAGE_POPULATION_TUNING.minimumHomeWalkEdges) continue;
        const candidate: PlanCandidate = {
          homeSiteId: home.id,
          homeNodeId,
          arrivalNodeId,
          arrivalProvenance,
          route,
          travelCost: villageRouteCost(world.graph, route),
          foodAvailable,
          spareCapacity,
        };
        if (!best || comparePlans(candidate, best) < 0) best = candidate;
      }
    }
    return best;
  };
  const authored = [...new Set((authoredArrivals ?? []).filter((n) => nodeIds.has(n)))].sort(cmp);
  const chosen = consider(authored, "authored_arrival") ?? consider([...nodeIds].sort(cmp), "graph_access");
  if (!chosen) return { kind: "blocked", reason: "no_meaningful_arrival", foodAvailable: maxSpareFood, spareCapacity };
  return { kind: "ready", ...chosen };
}

function setPause(state: VillagePopulationState, reason: VillagePopulationPauseReason | null, elapsed: number): boolean {
  if (reason === null) {
    if (state.pauseReason === null) return false;
    state.pauseReason = null;
    state.pauseSinceSeconds = null;
    return true;
  }
  if (state.pauseReason === reason) return false;
  state.pauseReason = reason;
  state.pauseSinceSeconds = round(elapsed);
  return true;
}

type PendingCheck =
  | { readonly kind: "joined" }
  | { readonly kind: "canceled"; readonly reason: VillagePopulationCancelReason }
  | { readonly kind: "pending" };

function checkPending(world: VillagePopulationWorld, pending: VillagePopulationEntrant, fullCheck: boolean): PendingCheck {
  const resident = world.residents.find((r) => r.id === pending.id);
  if (resident && resident.homeNodeId !== pending.homeNodeId) return { kind: "canceled", reason: "home_removed" };
  const arrived = resident?.nodeId === pending.homeNodeId && resident.travel === null;
  if (!arrived && world.elapsedSeconds - pending.welcomedAtSeconds >= VILLAGE_POPULATION_TUNING.entrantTimeoutSeconds - EPS) {
    return { kind: "canceled", reason: "entrant_timeout" };
  }
  if (!fullCheck && !arrived && resident?.travel) return { kind: "pending" };
  if (!fullCheck && !arrived && !resident) return { kind: "pending" };

  const home = world.sites.find((site) => site.id === pending.homeSiteId);
  const nodeIds = new Set(world.graph.nodes.map((n) => n.id));
  if (!home || !isHome(home) || !home.nodeIds.includes(pending.homeNodeId) || !nodeIds.has(pending.homeNodeId)) {
    return { kind: "canceled", reason: "home_removed" };
  }
  const reserved = resident ? 0 : 1;
  if (occupancyOf(world, home) + reserved > capacityOf(home)) return { kind: "canceled", reason: "capacity_lost" };
  const currentNode = resident?.nodeId ?? pending.arrivalNodeId;
  if (!arrived && !findVillageRoute(world.graph, currentNode, pending.homeNodeId)) {
    return { kind: "canceled", reason: "route_lost" };
  }
  const required = VILLAGE_POPULATION_TUNING.foodReservePerResident * (world.residents.length + reserved);
  if (reachableNetFood(world, pending.homeNodeId) + EPS < required) {
    return { kind: "canceled", reason: "food_reserve_low" };
  }
  return arrived ? { kind: "joined" } : { kind: "pending" };
}

function cancelPending(world: VillagePopulationWorld, population: VillagePopulationState, pending: VillagePopulationEntrant, reason: VillagePopulationCancelReason, nextEvaluationSeconds?: number): VillagePopulationResult {
  return {
    state: {
      ...population,
      ...(nextEvaluationSeconds !== undefined ? { nextEvaluationSeconds } : {}),
      pending: null,
      qualifiedSinceSeconds: null,
      pauseReason: null,
      pauseSinceSeconds: null,
      cooldownUntilSeconds: Math.max(population.cooldownUntilSeconds, round(world.elapsedSeconds + VILLAGE_POPULATION_TUNING.cooldownSeconds)),
    },
    decision: { kind: "canceled", entrant: pending, reason },
  };
}

function nextEntrantIdentity(world: VillagePopulationWorld, population: VillagePopulationState) {
  let sequence = Math.max(1, Math.floor(population.nextEntrantSequence));
  const used = new Set(world.residents.map((r) => r.id));
  while (used.has(`migrant:${sequence}`)) sequence += 1;
  return { id: `migrant:${sequence}`, name: `Migrant ${sequence}`, nextSequence: sequence + 1 };
}

/**
 * Pure step called every fixed tick. Cheap join/timeout checks run every call;
 * graph/home/food validation and admission run on elapsed-time cadence.
 * `authoredArrivals` are optional environment-arrival node IDs.
 */
export function stepVillagePopulation(
  world: VillagePopulationWorld,
  population: VillagePopulationState,
  authoredArrivals?: readonly string[]
): VillagePopulationResult {
  const elapsed = world.elapsedSeconds;
  const due = elapsed + EPS >= population.nextEvaluationSeconds;
  const scheduledNext = round(elapsed + VILLAGE_POPULATION_TUNING.intervalSeconds);

  if (population.pending) {
    const pending = population.pending;
    const check = checkPending(world, pending, due);
    if (check.kind === "joined") {
      return {
        state: {
          ...population,
          pending: null,
          qualifiedSinceSeconds: null,
          pauseReason: null,
          pauseSinceSeconds: null,
          cooldownUntilSeconds: Math.max(
            population.cooldownUntilSeconds,
            round(elapsed + VILLAGE_POPULATION_TUNING.cooldownSeconds)
          ),
        },
        decision: { kind: "joined", entrant: pending },
      };
    }
    if (check.kind === "canceled") {
      return cancelPending(world, population, pending, check.reason, due ? scheduledNext : undefined);
    }
    return {
      state: due ? { ...population, nextEvaluationSeconds: scheduledNext, qualifiedSinceSeconds: null } : population,
      decision: { kind: "idle" },
    };
  }

  if (!due) return { state: population, decision: { kind: "idle" } };
  const next: VillagePopulationState = { ...population, nextEvaluationSeconds: scheduledNext };
  const populationCount = Math.max(
    world.residents.length,
    Math.floor(population.census || 0)
  );
  const foodRequired =
    VILLAGE_POPULATION_TUNING.foodReservePerResident *
    Math.min(populationCount + 1, VILLAGE_POPULATION_TUNING.visibleCastCap + 2);
  const block = (
    reason: VillagePopulationBlockReason,
    foodAvailable: number | null,
    spareCapacity: number | null
  ): VillagePopulationResult => {
    if (reason !== "sustaining_reserve") next.qualifiedSinceSeconds = null;
    const pauseChanged =
      reason === "cooldown" ? false : setPause(next, reason === "sustaining_reserve" ? null : reason, elapsed);
    return {
      state: next,
      decision: { kind: "blocked", reason, foodAvailable, foodRequired, spareCapacity, pauseChanged },
    };
  };

  if (populationCount >= VILLAGE_POPULATION_TUNING.maxPopulation) {
    return block("population_limit", null, null);
  }
  if (elapsed + EPS < population.cooldownUntilSeconds) {
    return block("cooldown", null, null);
  }
  const plan = evaluatePlan(world, populationCount, authoredArrivals);
  if (plan.kind === "blocked") return block(plan.reason, plan.foodAvailable, plan.spareCapacity);

  if (next.qualifiedSinceSeconds === null) next.qualifiedSinceSeconds = round(elapsed);
  if (round(Math.max(0, elapsed - next.qualifiedSinceSeconds)) + EPS < VILLAGE_POPULATION_TUNING.sustainSeconds) {
    return block("sustaining_reserve", plan.foodAvailable, plan.spareCapacity);
  }

  if (world.residents.length >= VILLAGE_POPULATION_TUNING.visibleCastCap) {
    const census = populationCount + 1;
    return {
      state: {
        ...next,
        census,
        qualifiedSinceSeconds: null,
        pauseReason: null,
        pauseSinceSeconds: null,
        cooldownUntilSeconds: Math.max(
          next.cooldownUntilSeconds,
          round(elapsed + VILLAGE_POPULATION_TUNING.cooldownSeconds)
        ),
      },
      decision: {
        kind: "settled",
        census,
        foodAvailable: plan.foodAvailable,
        foodRequired,
        spareCapacity: plan.spareCapacity,
      },
    };
  }

  const identity = nextEntrantIdentity(world, population);
  const entrant: VillagePopulationEntrant = {
    id: identity.id,
    name: identity.name,
    homeSiteId: plan.homeSiteId,
    homeNodeId: plan.homeNodeId,
    arrivalNodeId: plan.arrivalNodeId,
    arrivalProvenance: plan.arrivalProvenance,
    route: { nodeIds: [...plan.route.nodeIds], edgeIds: [...plan.route.edgeIds] },
    welcomedAtSeconds: round(elapsed),
  };
  return {
    state: {
      ...next,
      nextEntrantSequence: identity.nextSequence,
      pending: entrant,
      census: populationCount + 1,
      qualifiedSinceSeconds: null,
      pauseReason: null,
      pauseSinceSeconds: null,
      cooldownUntilSeconds: Math.max(
        next.cooldownUntilSeconds,
        round(elapsed + VILLAGE_POPULATION_TUNING.cooldownSeconds)
      ),
    },
    decision: {
      kind: "admitted",
      entrant,
      foodAvailable: plan.foodAvailable,
      foodRequired,
      spareCapacity: plan.spareCapacity,
    },
  };
}

/** Resident init for an admitted entrant: starts at arrival with empty cargo. */
export function createVillagePopulationResident(entrant: VillagePopulationEntrant): VillageResidentInit {
  return { id: entrant.id, name: entrant.name, homeNodeId: entrant.homeNodeId, nodeId: entrant.arrivalNodeId, capacity: 1, carried: {} };
}
