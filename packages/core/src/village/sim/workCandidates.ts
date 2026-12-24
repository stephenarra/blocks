/**
 * Reachable work/store candidate search for idle assignment and hunger routing.
 */

import {
  cargoCovers,
  cargoGet,
  cargoIsEmpty,
  cargoTotal,
  normalizeCargo,
} from "./cargo";
import { villageStoreAvailableCovers } from "./storeQueries";
import { villageRouteOptions } from "./emergence";
import { findVillageRoute, villageRouteCost } from "./graph";
import { projectMinimumFootfallSatisfied } from "./landHistory";
import {
  isOpportunitySite,
  opportunityInputs,
  opportunityWorkProblem,
  type VillageOpportunitySite,
} from "./opportunitySite";
import type {
  Cargo,
  VillageProduceRule,
  VillageProduceWaterRule,
  VillageResident,
  VillageRoute,
  VillageSimState,
  VillageSiteDefinition,
  VillageStoreState,
} from "./types";

const EPSILON = 1e-9;

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function villageStoreForSite(
  state: VillageSimState,
  storeId: string
): VillageStoreState | undefined {
  return state.stores.find((store) => store.siteId === storeId);
}

export function villageSiteWorkerId(
  state: VillageSimState,
  siteId: string
): string | null {
  for (const resident of state.residents) {
    if (resident.task.kind === "work" && resident.task.siteId === siteId) {
      return resident.id;
    }
  }
  return null;
}

export function villageResidentCapacityFree(resident: VillageResident): number {
  return resident.capacity - cargoTotal(normalizeCargo(resident.carried));
}

export function findBestStore(
  state: VillageSimState,
  resident: VillageResident,
  required?: Cargo
): { store: VillageStoreState; route: VillageRoute } | null {
  let best: { store: VillageStoreState; route: VillageRoute; cost: number } | null =
    null;
  const routeOptions = villageRouteOptions(state);
  const edgeMultipliers = routeOptions?.edgeMultipliers;
  for (const site of state.sites) {
    if (site.rule.type !== "store") continue;
    const store = villageStoreForSite(state, site.id);
    if (!store) continue;
    if (required && !villageStoreAvailableCovers(state, store, required)) continue;
    const route = findVillageRoute(
      state.graph,
      resident.nodeId,
      store.nodeId,
      routeOptions
    );
    if (!route) continue;
    const cost = villageRouteCost(state.graph, route, edgeMultipliers);
    if (
      !best ||
      cost < best.cost ||
      (cost === best.cost && compareText(store.siteId, best.store.siteId) < 0)
    ) {
      best = { store, route, cost };
    }
  }
  return best;
}

export function chooseWaterSourceForSite(
  state: VillageSimState,
  workNodeId: string,
  water: VillageProduceWaterRule
): { nodeId: string; cost: number } | null {
  let best: { nodeId: string; cost: number } | null = null;
  const routeOptions = villageRouteOptions(state);
  const edgeMultipliers = routeOptions?.edgeMultipliers;
  for (const sourceNodeId of water.sourceNodeIds) {
    const route = findVillageRoute(
      state.graph,
      workNodeId,
      sourceNodeId,
      routeOptions
    );
    if (!route) continue;
    const cost = villageRouteCost(state.graph, route, edgeMultipliers);
    if (
      !best ||
      cost < best.cost - EPSILON ||
      (Math.abs(cost - best.cost) <= EPSILON &&
        compareText(sourceNodeId, best.nodeId) < 0)
    ) {
      best = { nodeId: sourceNodeId, cost };
    }
  }
  return best;
}

function chooseReachableEndpoint(
  state: VillageSimState,
  resident: VillageResident,
  site: VillageSiteDefinition
): { nodeId: string; route: VillageRoute } | null {
  let best: { nodeId: string; route: VillageRoute; cost: number } | null = null;
  const routeOptions = villageRouteOptions(state);
  const edgeMultipliers = routeOptions?.edgeMultipliers;
  for (const nodeId of site.nodeIds) {
    const route = findVillageRoute(
      state.graph,
      resident.nodeId,
      nodeId,
      routeOptions
    );
    if (!route) continue;
    const cost = villageRouteCost(state.graph, route, edgeMultipliers);
    if (
      !best ||
      cost < best.cost ||
      (cost === best.cost && compareText(nodeId, best.nodeId) < 0)
    ) {
      best = { nodeId, route, cost };
    }
  }
  return best;
}

export function villageOutputIsNeeded(
  state: VillageSimState,
  outputs: Cargo
): boolean {
  for (const [item, quantity] of Object.entries(outputs)) {
    if (quantity <= 0) continue;
    const target = cargoGet(state.config.targetStock, item);
    if (target <= 0) continue;
    let stored = 0;
    for (const store of state.stores) stored += cargoGet(store.cargo, item);
    if (stored + EPSILON < target) return true;
  }
  return false;
}

function projectCanBeWorked(
  state: VillageSimState,
  site: VillageOpportunitySite
): boolean {
  const project = state.projects[site.id];
  if (!project || !project.selected) return false;
  if (
    site.rule.type === "project" &&
    !projectMinimumFootfallSatisfied(state.landHistory, state, site.rule)
  ) {
    return false;
  }
  const runtime = state.siteStates[site.id];
  if (!runtime || villageSiteWorkerId(state, site.id) !== null) return false;
  if (opportunityWorkProblem(state, site) !== null) return false;
  return true;
}

export function findCarriedProjectCandidate(
  state: VillageSimState,
  resident: VillageResident
): {
  site: VillageOpportunitySite;
  rule: VillageOpportunitySite["rule"];
  workNodeId: string;
  inputStore: null;
  inputs: Cargo;
  score: number;
} | null {
  const carried = normalizeCargo(resident.carried);
  let best: {
    site: VillageOpportunitySite;
    rule: VillageOpportunitySite["rule"];
    workNodeId: string;
    score: number;
  } | null = null;
  for (const site of state.sites) {
    if (!isOpportunitySite(site)) continue;
    if (!projectCanBeWorked(state, site)) continue;
    const inputs = opportunityInputs(site.rule);
    if (!cargoCovers(inputs, carried)) continue;
    const endpoint = chooseReachableEndpoint(state, resident, site);
    if (!endpoint) continue;
    const score = villageRouteCost(
      state.graph,
      endpoint.route,
      villageRouteOptions(state)?.edgeMultipliers
    );
    if (
      !best ||
      score < best.score ||
      (score === best.score && compareText(site.id, best.site.id) < 0)
    ) {
      best = { site, rule: site.rule, workNodeId: endpoint.nodeId, score };
    }
  }
  if (!best) return null;
  return {
    site: best.site,
    rule: best.rule,
    workNodeId: best.workNodeId,
    inputStore: null,
    inputs: opportunityInputs(best.rule),
    score: best.score,
  };
}

export function findProjectCandidate(
  state: VillageSimState,
  resident: VillageResident,
  siteIdFilter?: string
): {
  site: VillageOpportunitySite;
  rule: VillageOpportunitySite["rule"];
  workNodeId: string;
  inputStore: VillageStoreState | null;
  inputs: Cargo;
  score: number;
} | null {
  let best: {
    site: VillageOpportunitySite;
    rule: VillageOpportunitySite["rule"];
    workNodeId: string;
    inputStore: VillageStoreState | null;
    inputs: Cargo;
    score: number;
  } | null = null;
  for (const site of state.sites) {
    if (siteIdFilter !== undefined && site.id !== siteIdFilter) continue;
    if (!isOpportunitySite(site)) continue;
    if (!projectCanBeWorked(state, site)) continue;
    const inputs = opportunityInputs(site.rule);
    if (!cargoIsEmpty(inputs)) {
      if (cargoTotal(inputs) > resident.capacity + EPSILON) continue;
      if (cargoTotal(inputs) > villageResidentCapacityFree(resident) + EPSILON) {
        continue;
      }
    }
    const inputStoreResult = cargoIsEmpty(inputs)
      ? null
      : findBestStore(state, resident, inputs);
    if (!cargoIsEmpty(inputs) && !inputStoreResult) continue;
    const endpoint = chooseReachableEndpoint(state, resident, site);
    if (!endpoint) continue;
    const routeOptions = villageRouteOptions(state);
    const edgeMultipliers = routeOptions?.edgeMultipliers;
    if (inputStoreResult) {
      const storeToSite = findVillageRoute(
        state.graph,
        inputStoreResult.store.nodeId,
        endpoint.nodeId,
        routeOptions
      );
      if (!storeToSite) continue;
    }
    const score =
      villageRouteCost(state.graph, endpoint.route, edgeMultipliers) +
      (inputStoreResult
        ? villageRouteCost(
            state.graph,
            inputStoreResult.route,
            edgeMultipliers
          )
        : 0);
    if (
      !best ||
      score < best.score ||
      (score === best.score && compareText(site.id, best.site.id) < 0)
    ) {
      best = {
        site,
        rule: site.rule,
        workNodeId: endpoint.nodeId,
        inputStore: inputStoreResult?.store ?? null,
        inputs,
        score,
      };
    }
  }
  return best;
}

export function findProductionCandidate(
  state: VillageSimState,
  resident: VillageResident,
  siteIdFilter?: string
): {
  site: VillageSiteDefinition;
  rule: VillageProduceRule;
  workNodeId: string;
  inputStore: VillageStoreState | null;
  inputs: Cargo;
  score: number;
} | null {
  let best: {
    site: VillageSiteDefinition;
    rule: VillageProduceRule;
    workNodeId: string;
    inputStore: VillageStoreState | null;
    inputs: Cargo;
    score: number;
  } | null = null;
  const hasReachableStore = findBestStore(state, resident) !== null;
  if (!hasReachableStore) return null;
  for (const site of state.sites) {
    if (siteIdFilter !== undefined && site.id !== siteIdFilter) continue;
    if (site.rule.type !== "produce") continue;
    const rule = site.rule;
    const runtime = state.siteStates[site.id];
    if (!runtime || villageSiteWorkerId(state, site.id) !== null) continue;
    const workNodeId = site.nodeIds[0];
    if (!workNodeId) continue;
    if (!villageOutputIsNeeded(state, rule.outputs)) continue;
    const batchTotal = cargoTotal(rule.outputs);
    const inputTotal = cargoTotal(rule.inputs);
    if (Math.max(batchTotal, inputTotal) > resident.capacity + EPSILON) continue;
    if (batchTotal > villageResidentCapacityFree(resident) + EPSILON) continue;
    const inputs = rule.inputs;
    if (!cargoIsEmpty(inputs)) {
      if (inputTotal > villageResidentCapacityFree(resident) + EPSILON) continue;
    }
    const routeOptions = villageRouteOptions(state);
    const edgeMultipliers = routeOptions?.edgeMultipliers;
    const route = findVillageRoute(
      state.graph,
      resident.nodeId,
      workNodeId,
      routeOptions
    );
    if (!route) continue;
    const inputStoreResult = cargoIsEmpty(inputs)
      ? null
      : findBestStore(state, resident, inputs);
    if (!cargoIsEmpty(inputs) && !inputStoreResult) continue;
    if (inputStoreResult) {
      const storeToSite = findVillageRoute(
        state.graph,
        inputStoreResult.store.nodeId,
        workNodeId,
        routeOptions
      );
      if (!storeToSite) continue;
    }
    let waterDetourCost = 0;
    if (rule.water !== undefined && !rule.water.irrigated) {
      const source = chooseWaterSourceForSite(state, workNodeId, rule.water);
      if (!source) continue;
      waterDetourCost = source.cost * 2;
    }
    const score =
      villageRouteCost(state.graph, route, edgeMultipliers) +
      (inputStoreResult
        ? villageRouteCost(state.graph, inputStoreResult.route, edgeMultipliers)
        : 0) +
      waterDetourCost;
    if (
      !best ||
      score < best.score ||
      (score === best.score && compareText(site.id, best.site.id) < 0)
    ) {
      best = {
        site,
        rule,
        workNodeId,
        inputStore: inputStoreResult?.store ?? null,
        inputs,
        score,
      };
    }
  }
  return best;
}

export function hasReachableDutyForResident(
  state: VillageSimState,
  resident: VillageResident
): boolean {
  return (
    findProjectCandidate(state, resident) !== null ||
    findProductionCandidate(state, resident) !== null
  );
}

export function hasReachableDutyFromHome(
  state: VillageSimState,
  resident: VillageResident,
  homeNodeId: string
): boolean {
  if (resident.nodeId === homeNodeId) return false;
  const savedNodeId = resident.nodeId;
  resident.nodeId = homeNodeId;
  const reachable =
    findProjectCandidate(state, resident) !== null ||
    findProductionCandidate(state, resident) !== null;
  resident.nodeId = savedNodeId;
  return reachable;
}