/**
 * Thin emergence orchestration helpers for the deterministic village kernel.
 *
 * This module composes the pure smart-object, utility-AI, field, memory and
 * reaction modules. It chooses intents and updates derived resident state, but
 * physical execution (travel, cargo, commitments, work progress, hunger meals
 * and handoffs) stays in `simulation.ts`.
 */

import {
  cargoGet,
  cargoIsEmpty,
  cargoTotal,
  normalizeCargo,
} from "./cargo";
import {
  buildDesirePathEdgeMultipliers,
  computeVillageFields,
  createFieldState,
  pruneNovelty,
  sampleVillageField,
  spikeNovelty,
  type VillageFieldSnapshot,
  type VillageFieldSource,
} from "./fields";
import {
  compareVillageIds,
  findVillageRoute,
  villageRouteCost,
} from "./graph";
import {
  createResidentMemory,
  exchangeResidentMemory,
  filterKnownSites,
  findExplorationFrontier,
  observeNeighborhood,
} from "./memory";
import {
  proposeVillageReaction,
  villageReactionInterruptsTask,
  tickVillageReaction,
} from "./reactions";
import {
  createDefaultDrives,
  extractSiteAdvertisements,
} from "./smartObjects";
import {
  DEFAULT_VILLAGE_EMERGENCE_FLAGS,
  DEFAULT_VILLAGE_PACING_CONFIG,
  VILLAGE_FIXED_STEP_SECONDS,
  VILLAGE_FOOD_ITEM,
  VILLAGE_MATERIALS_ITEM,
  type VillageAdvertisement,
  type VillageAdvertisementActionKind,
  type VillageDecisionCandidateTrace,
  type VillageDecisionTrace,
  type VillageDriveId,
  type VillageDrives,
  type VillageEmergenceFlags,
  type VillageGraph,
  type VillagePacingConfig,
  type VillageResident,
  type VillageSiteDefinition,
  type VillageSimState,
} from "./types";
import {
  chooseVillageUtilityAction,
  type VillageUtilityDecisionInput,
  type VillageUtilityCandidateInput,
  type VillageUtilityDecision,
  type VillageUtilityIntent,
} from "./utility";

const EPSILON = 1e-9;
const DRIVE_IDS: readonly VillageDriveId[] = Object.freeze([
  "hunger",
  "energy",
  "warmth",
  "social",
  "curiosity",
  "safety",
]);
const MEAL_QUANTITY = 1;

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function roundTime(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return roundTime(value);
}

function positiveFinite(value: unknown, fallback: number, label: string): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error(`village pacing ${label} must be positive`);
  }
  return value;
}

function nonNegativeFinite(
  value: unknown,
  fallback: number,
  label: string
): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`village pacing ${label} must be non-negative`);
  }
  return value;
}

export function resolveVillageEmergenceFlags(
  configFlags?: Partial<VillageEmergenceFlags>,
  optionFlags?: Partial<VillageEmergenceFlags>
): VillageEmergenceFlags {
  const result: VillageEmergenceFlags = {
    ...DEFAULT_VILLAGE_EMERGENCE_FLAGS,
    ...(configFlags ?? {}),
    ...(optionFlags ?? {}),
  };
  const utilityAi = result.utilityAi === true;
  const tracesExplicit =
    configFlags?.recordDecisionTraces ?? optionFlags?.recordDecisionTraces;
  const recordDecisionTraces =
    tracesExplicit === true || (tracesExplicit === undefined && utilityAi);
  return Object.freeze({
    smartObjects: result.smartObjects === true,
    utilityAi,
    desirePathCost: result.desirePathCost === true,
    influenceFields: result.influenceFields === true,
    skills: result.skills === true,
    localMemory: result.localMemory === true,
    microReactions: result.microReactions === true,
    recordDecisionTraces,
  });
}

export function resolveVillagePacing(
  configPacing?: Partial<VillagePacingConfig>,
  optionPacing?: Partial<VillagePacingConfig>
): VillagePacingConfig {
  const merged = {
    ...DEFAULT_VILLAGE_PACING_CONFIG,
    ...(configPacing ?? {}),
    ...(optionPacing ?? {}),
  };
  const rawMultipliers = merged.desirePathWearMultipliers as readonly number[];
  if (!Array.isArray(rawMultipliers) || rawMultipliers.length === 0) {
    throw new Error(
      "village pacing desirePathWearMultipliers must be a non-empty array"
    );
  }
  const last = positiveFinite(
    rawMultipliers[rawMultipliers.length - 1],
    DEFAULT_VILLAGE_PACING_CONFIG.desirePathWearMultipliers[4],
    "desirePathWearMultipliers"
  );
  const desirePathWearMultipliers = [0, 1, 2, 3, 4].map((index) =>
    positiveFinite(
      rawMultipliers[index] ?? last,
      DEFAULT_VILLAGE_PACING_CONFIG.desirePathWearMultipliers[index]!,
      "desirePathWearMultipliers"
    )
  ) as unknown as readonly [number, number, number, number, number];
  return {
    desirePathWearMultipliers,
    skillAffinityWeight: nonNegativeFinite(
      merged.skillAffinityWeight,
      DEFAULT_VILLAGE_PACING_CONFIG.skillAffinityWeight,
      "skillAffinityWeight"
    ),
    skillXpRate: nonNegativeFinite(
      merged.skillXpRate,
      DEFAULT_VILLAGE_PACING_CONFIG.skillXpRate,
      "skillXpRate"
    ),
    diurnalCycleSeconds: nonNegativeFinite(
      merged.diurnalCycleSeconds,
      DEFAULT_VILLAGE_PACING_CONFIG.diurnalCycleSeconds,
      "diurnalCycleSeconds"
    ),
    reactionDurationSeconds: positiveFinite(
      merged.reactionDurationSeconds,
      DEFAULT_VILLAGE_PACING_CONFIG.reactionDurationSeconds,
      "reactionDurationSeconds"
    ),
    noveltyDecaySeconds: nonNegativeFinite(
      merged.noveltyDecaySeconds,
      DEFAULT_VILLAGE_PACING_CONFIG.noveltyDecaySeconds,
      "noveltyDecaySeconds"
    ),
    sightHops: nonNegativeFinite(
      merged.sightHops,
      DEFAULT_VILLAGE_PACING_CONFIG.sightHops,
      "sightHops"
    ),
  };
}

export function villageEmergenceFlags(
  state: VillageSimState
): VillageEmergenceFlags {
  return resolveVillageEmergenceFlags(state.config.emergence);
}

export function villagePacing(state: VillageSimState): VillagePacingConfig {
  return resolveVillagePacing(state.config.pacing);
}

function anyEmergenceFlag(flags: VillageEmergenceFlags): boolean {
  return (
    flags.smartObjects ||
    flags.utilityAi ||
    flags.desirePathCost ||
    flags.influenceFields ||
    flags.skills ||
    flags.localMemory ||
    flags.microReactions
  );
}

export function villageRouteOptions(
  state: VillageSimState
):
  | { readonly edgeMultipliers: Readonly<Record<string, number>> }
  | undefined {
  const flags = villageEmergenceFlags(state);
  if (!flags.desirePathCost || !state.landHistory) return undefined;
  const pacing = villagePacing(state);
  return {
    edgeMultipliers: buildDesirePathEdgeMultipliers(
      state.landHistory,
      state.elapsedSeconds,
      pacing.desirePathWearMultipliers
    ),
  };
}

function initializeResidentWithFlags(
  state: VillageSimState,
  resident: VillageResident,
  flags: VillageEmergenceFlags,
  pacing: VillagePacingConfig
): void {
  if (!anyEmergenceFlag(flags)) return;
  if (resident.drives === undefined) {
    resident.drives = createDefaultDrives(resident.hunger);
  }
  if (flags.skills && resident.skills === undefined) {
    resident.skills = {};
  }
  if (flags.localMemory && resident.memory === undefined) {
    resident.memory = createResidentMemory(
      state.graph,
      state.sites,
      resident.nodeId,
      pacing.sightHops,
      state.elapsedSeconds
    );
  }
  if (flags.microReactions && resident.reaction === undefined) {
    resident.reaction = null;
  }
}

export function initializeResidentEmergence(
  state: VillageSimState,
  resident: VillageResident
): void {
  const flags = villageEmergenceFlags(state);
  if (!anyEmergenceFlag(flags)) return;
  initializeResidentWithFlags(state, resident, flags, villagePacing(state));
}

export function initializeVillageEmergence(state: VillageSimState): void {
  const flags = villageEmergenceFlags(state);
  const pacing = villagePacing(state);
  const needsFieldState =
    flags.influenceFields || flags.localMemory || flags.microReactions;
  if (needsFieldState && state.fieldState === undefined) {
    state.fieldState = createFieldState();
  }
  if (!anyEmergenceFlag(flags)) return;
  for (const resident of state.residents) {
    initializeResidentWithFlags(state, resident, flags, pacing);
  }
}

function siteAdvertisements(
  state: VillageSimState,
  site: VillageSiteDefinition,
  flags: VillageEmergenceFlags
): readonly VillageAdvertisement[] {
  if (flags.smartObjects) return extractSiteAdvertisements(site);
  // Utility AI without smart objects still derives baseline ads from rules
  // and ignores authored smart-object advertisements.
  return extractSiteAdvertisements({ ...site, advertisements: undefined });
}

function findAdvertisementById(
  state: VillageSimState,
  advertisementId: string,
  flags: VillageEmergenceFlags
): VillageAdvertisement | null {
  for (const site of state.sites) {
    for (const advertisement of siteAdvertisements(state, site, flags)) {
      if (advertisement.id === advertisementId) return advertisement;
    }
  }
  return null;
}

function findAdvertisementForSiteAction(
  state: VillageSimState,
  site: VillageSiteDefinition,
  actionKind: VillageAdvertisementActionKind,
  flags: VillageEmergenceFlags
): VillageAdvertisement | null {
  for (const advertisement of siteAdvertisements(state, site, flags)) {
    if (advertisement.actionKind === actionKind) return advertisement;
  }
  return null;
}

function applyDriveEffects(
  drives: VillageDrives,
  effects: Partial<Record<VillageDriveId, number>>
): VillageDrives {
  const next: Record<VillageDriveId, number> = { ...drives };
  for (const driveId of DRIVE_IDS) {
    const effect = effects[driveId];
    if (typeof effect !== "number" || !Number.isFinite(effect)) continue;
    next[driveId] = clampUnit((next[driveId] ?? 0) + effect);
  }
  return next as VillageDrives;
}

function committedQuantity(
  state: VillageSimState,
  storeId: string,
  item: string
): number {
  let total = 0;
  for (const commitment of state.commitments) {
    if (commitment.storeId === storeId && commitment.item === item) {
      total += commitment.quantity;
    }
  }
  return total;
}

const FOOD_DUTY_BASE = 0.52;
const FOOD_DUTY_SHORTAGE_STEP = 0.05;
const FOOD_DUTY_SHORTAGE_CAP = 0.28;
const FOOD_COMFORT_DUTY = 0.16;
const MATERIAL_DUTY_BONUS = 0.26;
const PROJECT_DUTY_BONUS = 0.42;

function storedItemTotal(state: VillageSimState, item: string): number {
  let total = 0;
  for (const store of state.stores) {
    total += cargoGet(store.cargo, item);
  }
  return total;
}

function selectedProjectNeedsMaterials(state: VillageSimState): boolean {
  for (const site of state.sites) {
    if (site.rule.type !== "project" && site.rule.type !== "repair_edge") {
      continue;
    }
    const project = state.projects[site.id];
    if (!project?.selected) continue;
    if (cargoGet(site.rule.inputs, VILLAGE_MATERIALS_ITEM) > 0) return true;
  }
  return false;
}

/**
 * Civic duty keeps food production, material gathering and selected projects
 * competitive with personal rest/hearth choices. Urgent eating still wins
 * when a hungry resident can reach stocked food.
 */
function advertisementDutyBonus(
  state: VillageSimState,
  site: VillageSiteDefinition,
  advertisement: VillageAdvertisement
): number {
  if (advertisement.actionKind === "project") return PROJECT_DUTY_BONUS;
  if (advertisement.actionKind !== "work" || site.rule.type !== "produce") {
    return 0;
  }
  let bonus = 0;
  if (cargoGet(site.rule.outputs, VILLAGE_FOOD_ITEM) > 0) {
    const stored = storedItemTotal(state, VILLAGE_FOOD_ITEM);
    const target = cargoGet(state.config.targetStock, VILLAGE_FOOD_ITEM);
    const mealReserve = state.residents.length;
    if (stored + EPSILON < mealReserve) {
      const shortage = mealReserve - stored;
      bonus = Math.max(
        bonus,
        FOOD_DUTY_BASE +
          Math.min(FOOD_DUTY_SHORTAGE_CAP, shortage * FOOD_DUTY_SHORTAGE_STEP)
      );
    } else if (target > 0 && stored + EPSILON < target) {
      bonus = Math.max(bonus, FOOD_COMFORT_DUTY);
    }
  }
  if (cargoGet(site.rule.outputs, VILLAGE_MATERIALS_ITEM) > 0) {
    const stored = storedItemTotal(state, VILLAGE_MATERIALS_ITEM);
    const target = cargoGet(state.config.targetStock, VILLAGE_MATERIALS_ITEM);
    if (
      selectedProjectNeedsMaterials(state) ||
      (target > 0 && stored + EPSILON < target)
    ) {
      bonus = Math.max(bonus, MATERIAL_DUTY_BONUS);
    }
  }
  return bonus;
}

/** Continuous arena duty for a reachable project/repair opportunity. */
export function villageLogisticsProjectDutyBonus(): number {
  return PROJECT_DUTY_BONUS;
}

/** Continuous arena duty for produce work matching civic food/material pressure. */
export function villageLogisticsProduceDutyBonus(
  state: VillageSimState,
  site: VillageSiteDefinition
): number {
  if (site.rule.type !== "produce") return 0;
  for (const advertisement of extractSiteAdvertisements(site)) {
    if (advertisement.actionKind === "work") {
      return advertisementDutyBonus(state, site, advertisement);
    }
  }
  return 0;
}

function storeAvailableFood(
  state: VillageSimState,
  storeId: string
): number {
  const store = state.stores.find((entry) => entry.siteId === storeId);
  if (!store) return 0;
  return Math.max(
    0,
    cargoGet(store.cargo, VILLAGE_FOOD_ITEM) -
      committedQuantity(state, storeId, VILLAGE_FOOD_ITEM)
  );
}

function storeAvailableItem(
  state: VillageSimState,
  storeId: string,
  item: string
): number {
  const store = state.stores.find((entry) => entry.siteId === storeId);
  if (!store) return 0;
  return Math.max(
    0,
    cargoGet(store.cargo, item) - committedQuantity(state, storeId, item)
  );
}

function residentCanReachNode(
  state: VillageSimState,
  resident: VillageResident,
  nodeId: string
): boolean {
  return (
    findVillageRoute(
      state.graph,
      resident.nodeId,
      nodeId,
      villageRouteOptions(state)
    ) !== null
  );
}

function projectStillNeeded(
  state: VillageSimState,
  site: VillageSiteDefinition
): boolean {
  const edgeId =
    site.rule.type === "repair_edge"
      ? site.rule.edgeId
      : site.rule.type === "project" && site.rule.completion.kind === "open_edge"
        ? site.rule.completion.edgeId
        : null;
  if (edgeId === null) return true;
  const edge = state.graph.edges.find((entry) => entry.id === edgeId);
  return Boolean(edge && !edge.passable);
}

function reachableStoreHasInputs(
  state: VillageSimState,
  resident: VillageResident,
  inputs: Readonly<Record<string, number>>,
  workNodeId: string
): boolean {
  const needed = normalizeCargo(inputs);
  if (cargoIsEmpty(needed)) return true;
  const routeOptions = villageRouteOptions(state);
  for (const store of state.stores) {
    let covers = true;
    for (const [item, quantity] of Object.entries(needed)) {
      if (storeAvailableItem(state, store.siteId, item) + EPSILON < quantity) {
        covers = false;
        break;
      }
    }
    if (!covers) continue;
    if (!residentCanReachNode(state, resident, store.nodeId)) continue;
    if (
      findVillageRoute(
        state.graph,
        store.nodeId,
        workNodeId,
        routeOptions
      ) === null
    ) {
      continue;
    }
    return true;
  }
  return false;
}

function outputNeeded(
  state: VillageSimState,
  outputs: Readonly<Record<string, number>>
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

function residentCapacityFree(resident: VillageResident): number {
  return Math.max(
    0,
    roundTime(resident.capacity - cargoTotal(resident.carried))
  );
}

function siteHasOtherWorker(
  state: VillageSimState,
  siteId: string,
  residentId: string
): boolean {
  return state.residents.some(
    (entry) =>
      entry.id !== residentId &&
      entry.task.kind === "work" &&
      entry.task.siteId === siteId
  );
}

function advertisementEligible(
  state: VillageSimState,
  resident: VillageResident,
  site: VillageSiteDefinition,
  advertisement: VillageAdvertisement
): boolean {
  switch (advertisement.actionKind) {
    case "eat": {
      if (site.rule.type !== "store") return false;
      if (resident.hunger + EPSILON < state.config.hungerSeekThreshold) {
        return false;
      }
      if (residentCapacityFree(resident) + EPSILON < MEAL_QUANTITY) {
        return false;
      }
      return (
        storeAvailableFood(state, site.id) + EPSILON >= MEAL_QUANTITY
      );
    }
    case "deliver": {
      if (site.rule.type !== "store") return false;
      return !cargoIsEmpty(normalizeCargo(resident.carried));
    }
    case "work": {
      if (site.rule.type !== "produce") return false;
      if (!state.siteStates[site.id]) return false;
      if (siteHasOtherWorker(state, site.id, resident.id)) return false;
      if (!outputNeeded(state, site.rule.outputs)) return false;
      const maxLoad = Math.max(
        cargoTotal(site.rule.inputs),
        cargoTotal(site.rule.outputs)
      );
      if (maxLoad > resident.capacity + EPSILON) return false;
      if (
        cargoTotal(site.rule.outputs) >
        residentCapacityFree(resident) + EPSILON
      ) {
        return false;
      }
      const workNodeId = site.nodeIds[0];
      if (!workNodeId || !residentCanReachNode(state, resident, workNodeId)) {
        return false;
      }
      if (state.stores.length === 0) return false;
      if (
        !state.stores.some((store) =>
          residentCanReachNode(state, resident, store.nodeId)
        )
      ) {
        return false;
      }
      return reachableStoreHasInputs(
        state,
        resident,
        site.rule.inputs,
        workNodeId
      );
    }
    case "project": {
      if (site.rule.type !== "project" && site.rule.type !== "repair_edge") {
        return false;
      }
      const project = state.projects[site.id];
      if (!project || !project.selected) return false;
      if (!projectStillNeeded(state, site)) return false;
      if (!state.siteStates[site.id]) return false;
      if (siteHasOtherWorker(state, site.id, resident.id)) return false;
      const inputs = site.rule.inputs;
      if (!cargoIsEmpty(inputs)) {
        if (cargoTotal(inputs) > resident.capacity + EPSILON) return false;
        if (cargoTotal(inputs) > residentCapacityFree(resident) + EPSILON) {
          return false;
        }
      }
      const workNodeId = site.nodeIds.find((nodeId) =>
        residentCanReachNode(state, resident, nodeId)
      );
      if (!workNodeId) return false;
      return reachableStoreHasInputs(state, resident, inputs, workNodeId);
    }
    case "rest":
      return site.rule.type === "home";
    default:
      return true;
  }
}

function advertisementCurrentUsers(
  state: VillageSimState,
  resident: VillageResident,
  advertisement: VillageAdvertisement
): number {
  let count = 0;
  for (const other of state.residents) {
    if (other.id === resident.id) continue;
    let uses = false;
    if (
      other.emergentAction &&
      other.emergentAction.advertisementId === advertisement.id
    ) {
      uses = true;
    }
    if (!uses && other.task.kind === "work" && other.task.siteId === advertisement.siteId) {
      uses = true;
    }
    if (
      !uses &&
      (other.task.kind === "eat" || other.task.kind === "deliver") &&
      other.task.storeId === advertisement.siteId
    ) {
      uses = true;
    }
    if (
      !uses &&
      other.task.kind === "handoff" &&
      other.task.siteId === advertisement.siteId
    ) {
      uses = true;
    }
    if (!uses && advertisement.nodeIds.includes(other.nodeId)) {
      uses = true;
    } else if (
      !uses &&
      other.travel &&
      advertisement.nodeIds.includes(other.travel.targetNodeId)
    ) {
      uses = true;
    }
    if (uses) count += 1;
  }
  return count;
}

function fieldSources(state: VillageSimState): VillageFieldSource[] {
  const sources: VillageFieldSource[] = [];
  for (const site of state.sites) {
    const emissions = site.fieldEmissions;
    if (!emissions || emissions.length === 0) continue;
    for (const nodeId of site.nodeIds) {
      for (const emission of emissions) {
        sources.push({
          nodeId,
          channel: emission.channel,
          strength: emission.strength,
          radius: emission.radius,
        });
      }
    }
  }
  return sources;
}

function computeFieldSnapshot(
  state: VillageSimState,
  flags: VillageEmergenceFlags,
  pacing: VillagePacingConfig
): VillageFieldSnapshot | null {
  if (!flags.influenceFields) return null;
  return computeVillageFields({
    graph: state.graph,
    sources: fieldSources(state),
    residentNodeIds: state.residents.map((resident) => resident.nodeId),
    noveltySpikes: state.fieldState?.noveltySpikes ?? [],
    elapsedSeconds: state.elapsedSeconds,
    noveltyDecaySeconds: pacing.noveltyDecaySeconds,
  });
}

function countNodeCrowd(
  state: VillageSimState,
  residentId: string,
  nodeId: string
): number {
  let count = 0;
  for (const other of state.residents) {
    if (other.id === residentId) continue;
    if (
      other.nodeId === nodeId ||
      other.travel?.targetNodeId === nodeId ||
      other.emergentAction?.nodeId === nodeId
    ) {
      count += 1;
    }
  }
  return count;
}

function chooseAdvertisementNode(
  state: VillageSimState,
  resident: VillageResident,
  advertisement: VillageAdvertisement,
  edgeMultipliers: Readonly<Record<string, number>> | undefined
): { nodeId: string; cost: number } | null {
  let best: { nodeId: string; cost: number } | null = null;
  for (const nodeId of advertisement.nodeIds) {
    const route = findVillageRoute(
      state.graph,
      resident.nodeId,
      nodeId,
      edgeMultipliers ? { edgeMultipliers } : undefined
    );
    if (!route) continue;
    const crowdPenalty = countNodeCrowd(state, resident.id, nodeId) * 4;
    const cost =
      villageRouteCost(state.graph, route, edgeMultipliers) + crowdPenalty;
    if (
      !best ||
      cost < best.cost - EPSILON ||
      (Math.abs(cost - best.cost) <= EPSILON &&
        compareVillageIds(nodeId, best.nodeId) < 0)
    ) {
      best = { nodeId, cost };
    }
  }
  return best;
}

export interface VillageEmergentSelection {
  readonly decision: VillageUtilityDecision;
  readonly intent: VillageUtilityIntent;
  readonly trace: VillageDecisionTrace;
  readonly advertisement: VillageAdvertisement | null;
  readonly targetNodeId: string | null;
}

export interface EmergentUtilityContext {
  readonly decisionInput: VillageUtilityDecisionInput;
  readonly candidates: readonly VillageUtilityCandidateInput[];
  readonly candidateNodeById: ReadonlyMap<string, string>;
  readonly decision: VillageUtilityDecision;
}

export function emergentSelectionFromDecision(
  context: EmergentUtilityContext
): VillageEmergentSelection {
  const decision = context.decision;
  const advertisementId = decision.intent.advertisementId;
  const advertisement =
    advertisementId === null
      ? null
      : context.candidates.find(
          (candidate) => candidate.advertisement.id === advertisementId
        )?.advertisement ?? null;
  const targetNodeId =
    decision.intent.kind === "explore"
      ? decision.intent.targetNodeId
      : advertisementId !== null
        ? context.candidateNodeById.get(advertisementId) ??
          decision.intent.targetNodeId
        : null;
  return {
    decision,
    intent: decision.intent,
    trace: decision.trace,
    advertisement,
    targetNodeId,
  };
}

/**
 * Pure utility-AI candidate gathering for one resident. Never mutates state.
 */
export function buildEmergentUtilityContext(
  state: VillageSimState,
  resident: VillageResident
): EmergentUtilityContext {
  const flags = villageEmergenceFlags(state);
  const pacing = villagePacing(state);
  const routeOptions = villageRouteOptions(state);
  const edgeMultipliers = routeOptions?.edgeMultipliers;
  const fieldSnapshot = computeFieldSnapshot(state, flags, pacing);
  const drivenResident: VillageResident =
    resident.drives === undefined
      ? { ...resident, drives: createDefaultDrives(resident.hunger) }
      : resident;
  const drives = drivenResident.drives!;
  const skills = resident.skills ?? {};

  const sites = flags.localMemory
    ? filterKnownSites(state.sites, resident.memory)
    : state.sites;
  const candidates: VillageUtilityCandidateInput[] = [];
  const candidateNodeById = new Map<string, string>();

  for (const site of sites) {
    for (const advertisement of siteAdvertisements(state, site, flags)) {
      if (!advertisementEligible(state, resident, site, advertisement)) {
        continue;
      }
      const chosen = chooseAdvertisementNode(
        state,
        resident,
        advertisement,
        edgeMultipliers
      );
      if (!chosen) continue;
      const nodeId = chosen.nodeId;
      candidateNodeById.set(advertisement.id, nodeId);
      const fieldWarmth = fieldSnapshot
        ? sampleVillageField(fieldSnapshot, nodeId, "warmth")
        : 0;
      const fieldSafety = fieldSnapshot
        ? sampleVillageField(fieldSnapshot, nodeId, "safety")
        : 0;
      const fieldCrowding = fieldSnapshot
        ? sampleVillageField(fieldSnapshot, nodeId, "crowding")
        : 0;
      const fieldNovelty = fieldSnapshot
        ? sampleVillageField(fieldSnapshot, nodeId, "novelty")
        : 0;
      candidates.push({
        advertisement,
        travelCost: chosen.cost,
        reachable: true,
        fieldWarmth,
        fieldSafety,
        fieldCrowding,
        fieldNovelty,
        currentUsers: advertisementCurrentUsers(state, resident, advertisement),
        dutyBonus: advertisementDutyBonus(state, site, advertisement),
      });
    }
  }

  let exploreNodeId: string | null = null;
  let exploreTravelCost = 0;
  let exploreNovelty = 0;
  if (flags.localMemory && resident.memory) {
    const frontier = findExplorationFrontier(
      resident.memory,
      state.graph,
      resident.nodeId,
      fieldSnapshot ? fieldSnapshot.novelty : {}
    );
    if (frontier) {
      const route = findVillageRoute(
        state.graph,
        resident.nodeId,
        frontier,
        routeOptions
      );
      if (route) {
        exploreNodeId = frontier;
        exploreTravelCost = villageRouteCost(
          state.graph,
          route,
          edgeMultipliers
        );
        exploreNovelty = fieldSnapshot
          ? sampleVillageField(fieldSnapshot, frontier, "novelty")
          : 0;
      }
    }
  }

  const decisionInput: VillageUtilityDecisionInput = {
    residentId: resident.id,
    tick: state.tick,
    atSeconds: state.elapsedSeconds,
    seed: state.seed,
    drives,
    skills,
    skillsEnabled: flags.skills,
    skillAffinityWeight: pacing.skillAffinityWeight,
    candidates,
    exploreNodeId,
    exploreTravelCost,
    exploreNovelty,
  };

  return {
    decisionInput,
    candidates,
    candidateNodeById,
    decision: chooseVillageUtilityAction(decisionInput),
  };
}

/** Builds one executable emergent selection for a single scored advertisement. */
export function emergentSelectionForAdvertisement(
  context: EmergentUtilityContext,
  candidate: VillageUtilityCandidateInput,
  candidateTrace: VillageDecisionCandidateTrace
): VillageEmergentSelection {
  const advertisement = candidate.advertisement;
  const targetNodeId =
    context.candidateNodeById.get(advertisement.id) ??
    advertisement.nodeIds[0] ??
    null;
  const trace: VillageDecisionTrace = {
    residentId: context.decisionInput.residentId,
    tick: context.decisionInput.tick,
    atSeconds: context.decisionInput.atSeconds,
    chosenAdvertisementId: advertisement.id,
    candidates: [candidateTrace, ...context.decision.trace.candidates].slice(
      0,
      3
    ),
  };
  const decision: VillageUtilityDecision = {
    intent: {
      kind: "advertisement",
      advertisementId: advertisement.id,
      siteId: advertisement.siteId,
      actionKind: advertisement.actionKind,
      targetNodeId,
    },
    trace,
  };
  return {
    decision,
    intent: decision.intent,
    trace,
    advertisement,
    targetNodeId,
  };
}

/** Builds one executable emergent selection for exploration. */
export function emergentSelectionForExplore(
  context: EmergentUtilityContext,
  explore: { readonly nodeId: string; readonly score: number }
): VillageEmergentSelection {
  const trace: VillageDecisionTrace = {
    residentId: context.decisionInput.residentId,
    tick: context.decisionInput.tick,
    atSeconds: context.decisionInput.atSeconds,
    chosenAdvertisementId: null,
    candidates: context.decision.trace.candidates,
  };
  const decision: VillageUtilityDecision = {
    intent: {
      kind: "explore",
      advertisementId: null,
      siteId: null,
      actionKind: "explore",
      targetNodeId: explore.nodeId,
    },
    trace,
  };
  return {
    decision,
    intent: decision.intent,
    trace,
    advertisement: null,
    targetNodeId: explore.nodeId,
  };
}

/**
 * Builds utility-AI candidates for one resident and selects an intent. Never
 * mutates state or starts tasks; the kernel records the trace and executes.
 */
export function selectEmergentTask(
  state: VillageSimState,
  resident: VillageResident
): VillageEmergentSelection {
  return emergentSelectionFromDecision(buildEmergentUtilityContext(state, resident));
}

export function recordVillageWorkCompletion(
  state: VillageSimState,
  resident: VillageResident,
  site: VillageSiteDefinition,
  actionKind: "work" | "project"
): void {
  const flags = villageEmergenceFlags(state);
  if (!anyEmergenceFlag(flags)) return;
  const advertisement = findAdvertisementForSiteAction(
    state,
    site,
    actionKind,
    flags
  );
  if (resident.drives && advertisement) {
    resident.drives = applyDriveEffects(
      resident.drives,
      advertisement.driveEffects
    );
  }
  if (!flags.skills) return;
  const skillId =
    advertisement?.skillId ??
    (actionKind === "work" ? site.kind : "building");
  if (!skillId || skillId.length === 0) return;
  const skillXp = advertisement?.skillXp ?? 1;
  const pacing = villagePacing(state);
  const current = resident.skills?.[skillId] ?? 0;
  const nextSkills: Record<string, number> = {
    ...(resident.skills ?? {}),
    [skillId]: roundTime(current + skillXp * pacing.skillXpRate),
  };
  resident.skills = nextSkills;
}

export function applyVillageActionEffects(
  state: VillageSimState,
  resident: VillageResident,
  actionKind: VillageAdvertisementActionKind,
  siteId: string
): void {
  const flags = villageEmergenceFlags(state);
  if (!anyEmergenceFlag(flags)) return;
  if (!resident.drives) return;
  const site = state.sites.find((entry) => entry.id === siteId);
  if (!site) return;
  const advertisement = findAdvertisementForSiteAction(
    state,
    site,
    actionKind,
    flags
  );
  if (!advertisement) return;
  resident.drives = applyDriveEffects(
    resident.drives,
    advertisement.driveEffects
  );
}

function tryProposeReaction(
  state: VillageSimState,
  resident: VillageResident,
  trigger: {
    readonly kind:
      | "graph_replaced"
      | "memory_shared"
      | "project_completed"
      | "drive_tick";
    readonly nodeId: string;
    readonly targetNodeId: string | null;
    readonly counterpartyId: string | null;
    readonly causeEventId: string | null;
    readonly idle: boolean;
  }
): boolean {
  const flags = villageEmergenceFlags(state);
  if (!flags.microReactions) return false;
  if (resident.reaction && resident.reaction.remainingSeconds > EPSILON) {
    return false;
  }
  if (!resident.drives) {
    resident.drives = createDefaultDrives(resident.hunger);
  }
  const pacing = villagePacing(state);
  const reaction = proposeVillageReaction(
    {
      kind: trigger.kind,
      residentId: resident.id,
      nodeId: trigger.nodeId,
      targetNodeId: trigger.targetNodeId,
      counterpartyId: trigger.counterpartyId,
      causeEventId: trigger.causeEventId,
      drives: resident.drives,
      idle: trigger.idle,
    },
    pacing.reactionDurationSeconds
  );
  if (!reaction) return false;
  resident.reaction = reaction;
  return true;
}

function scheduleDecisionNow(state: VillageSimState, resident: VillageResident): void {
  resident.nextDecisionTick = state.tick;
  resident.lastDecisionEventId = null;
}

function progressEmergentAction(
  state: VillageSimState,
  resident: VillageResident,
  flags: VillageEmergenceFlags,
  socialCompletions: Array<{
    readonly residentId: string;
    readonly nodeId: string;
    readonly actionKind: VillageAdvertisementActionKind;
  }>,
  dt: number
): void {
  const action = resident.emergentAction;
  if (!action) return;
  if (resident.task.kind !== "idle") {
    resident.emergentAction = null;
    return;
  }
  if (
    resident.travel !== null &&
    resident.travel.targetNodeId !== action.nodeId
  ) {
    resident.emergentAction = null;
    return;
  }
  if (resident.travel !== null) return;
  if (resident.nodeId !== action.nodeId) {
    resident.emergentAction = null;
    return;
  }
  if (action.actionKind === "explore") {
    if (resident.drives) {
      resident.drives = applyDriveEffects(resident.drives, {
        curiosity: -0.6,
      });
    }
    resident.emergentAction = null;
    scheduleDecisionNow(state, resident);
    return;
  }
  const remaining = roundTime(action.remainingSeconds - dt);
  if (remaining > EPSILON) {
    resident.emergentAction = { ...action, remainingSeconds: remaining };
    return;
  }
  const advertisement =
    action.advertisementId.length > 0
      ? findAdvertisementById(state, action.advertisementId, flags)
      : null;
  if (resident.drives && advertisement) {
    resident.drives = applyDriveEffects(
      resident.drives,
      advertisement.driveEffects
    );
  }
  if (action.actionKind === "warm" || action.actionKind === "socialize") {
    socialCompletions.push({
      residentId: resident.id,
      nodeId: action.nodeId,
      actionKind: action.actionKind,
    });
  }
  resident.emergentAction = null;
  scheduleDecisionNow(state, resident);
}

function updateResidentDrives(
  state: VillageSimState,
  resident: VillageResident,
  pacing: VillagePacingConfig,
  dt: number
): void {
  if (!resident.drives) return;
  const current = resident.drives;
  const cycleSeconds = pacing.diurnalCycleSeconds;
  const cycle =
    cycleSeconds > 0
      ? ((state.elapsedSeconds % cycleSeconds) + cycleSeconds) % cycleSeconds /
        cycleSeconds
      : 0;
  const isNight = cycleSeconds > 0 && cycle >= 0.5;
  const warmthRate = isNight ? 0.05 : 0.004;
  resident.drives = {
    hunger: clampUnit(resident.hunger),
    energy: clampUnit(current.energy + 0.008 * dt),
    warmth: clampUnit(current.warmth + warmthRate * dt),
    social: clampUnit(current.social + 0.014 * dt),
    curiosity: clampUnit(current.curiosity + 0.016 * dt),
    safety: clampUnit(current.safety + 0.004 * dt),
  };
}

function applyRestRelief(
  state: VillageSimState,
  resident: VillageResident,
  dt: number
): void {
  if (!resident.drives) return;
  if (resident.task.kind !== "idle" || resident.travel !== null) return;
  if (resident.nodeId !== resident.homeNodeId) return;
  if (resident.emergentAction) return;
  resident.drives = applyDriveEffects(resident.drives, {
    energy: -(0.85 * dt),
    safety: -(0.2 * dt),
  });
}

function pairSocialCompletions(
  state: VillageSimState,
  completions: readonly {
    readonly residentId: string;
    readonly nodeId: string;
    readonly actionKind: VillageAdvertisementActionKind;
  }[]
): void {
  const flags = villageEmergenceFlags(state);
  if (!flags.localMemory && !flags.microReactions) return;
  const paired = new Set<number>();
  for (let index = 0; index < completions.length; index += 1) {
    if (paired.has(index)) continue;
    const first = completions[index]!;
    for (let other = index + 1; other < completions.length; other += 1) {
      if (paired.has(other)) continue;
      const second = completions[other]!;
      if (
        second.nodeId !== first.nodeId ||
        (second.actionKind !== "warm" &&
          second.actionKind !== "socialize" &&
          first.actionKind !== "warm" &&
          first.actionKind !== "socialize")
      ) {
        continue;
      }
      paired.add(index);
      paired.add(other);
      const residentA = state.residents.find(
        (resident) => resident.id === first.residentId
      );
      const residentB = state.residents.find(
        (resident) => resident.id === second.residentId
      );
      if (!residentA || !residentB) break;
      if (
        flags.localMemory &&
        residentA.memory &&
        residentB.memory
      ) {
        const exchanged = exchangeResidentMemory(
          residentA.memory,
          residentA.id,
          residentB.memory,
          residentB.id,
          state.elapsedSeconds
        );
        residentA.memory = exchanged.memoryA;
        residentB.memory = exchanged.memoryB;
      }
      if (flags.microReactions) {
        tryProposeReaction(state, residentA, {
          kind: "memory_shared",
          nodeId: first.nodeId,
          targetNodeId: null,
          counterpartyId: residentB.id,
          causeEventId: residentA.lastEventId,
          idle: residentA.task.kind === "idle",
        });
        tryProposeReaction(state, residentB, {
          kind: "memory_shared",
          nodeId: first.nodeId,
          targetNodeId: null,
          counterpartyId: residentA.id,
          causeEventId: residentB.lastEventId,
          idle: residentB.task.kind === "idle",
        });
      }
      break;
    }
  }
}

export function stepVillageEmergence(
  state: VillageSimState,
  dt: number = VILLAGE_FIXED_STEP_SECONDS
): void {
  const flags = villageEmergenceFlags(state);
  if (!anyEmergenceFlag(flags)) return;
  const pacing = villagePacing(state);
  if (state.fieldState) {
    state.fieldState = pruneNovelty(
      state.fieldState,
      state.elapsedSeconds,
      pacing.noveltyDecaySeconds
    );
  }
  const socialCompletions: Array<{
    readonly residentId: string;
    readonly nodeId: string;
    readonly actionKind: VillageAdvertisementActionKind;
  }> = [];
  for (const resident of state.residents) {
    if (flags.localMemory && resident.memory) {
      const observed = observeNeighborhood(
        resident.memory,
        state.graph,
        state.sites,
        resident.nodeId,
        state.elapsedSeconds,
        pacing.sightHops
      );
      resident.memory = observed.memory;
      if (observed.newlyDiscoveredSiteIds.length > 0) {
        resident.lastDecisionEventId = null;
      }
    }
    progressEmergentAction(
      state,
      resident,
      flags,
      socialCompletions,
      dt
    );
    updateResidentDrives(state, resident, pacing, dt);
    if (flags.utilityAi) {
      applyRestRelief(state, resident, dt);
    }
    if (flags.microReactions) {
      const previousReaction = resident.reaction;
      if (resident.reaction !== undefined) {
        resident.reaction = tickVillageReaction(resident.reaction, dt);
      }
      if (
        previousReaction &&
        villageReactionInterruptsTask(previousReaction) &&
        (resident.reaction === null || resident.reaction === undefined)
      ) {
        scheduleDecisionNow(state, resident);
      }
      if (resident.reaction === null || resident.reaction === undefined) {
        tryProposeReaction(state, resident, {
          kind: "drive_tick",
          nodeId: resident.nodeId,
          targetNodeId: null,
          counterpartyId: null,
          causeEventId: resident.lastEventId,
          idle: resident.task.kind === "idle" && resident.travel === null,
        });
      }
    }
  }
  pairSocialCompletions(state, socialCompletions);
}

export function handleVillageGraphReplaced(
  state: VillageSimState,
  previousGraph: VillageGraph,
  causeEventId: string | null
): void {
  const flags = villageEmergenceFlags(state);
  if (!anyEmergenceFlag(flags)) return;
  const currentNodes = state.graph.nodes.map((node) => node.id);
  const previousNodeIds = new Set(previousGraph.nodes.map((node) => node.id));
  const currentNodeIds = new Set(currentNodes);
  const changed = new Set<string>();
  for (const nodeId of currentNodes) {
    if (!previousNodeIds.has(nodeId)) changed.add(nodeId);
  }
  const previousEdges = new Map(
    previousGraph.edges.map((edge) => [edge.id, edge])
  );
  const currentEdges = new Map(state.graph.edges.map((edge) => [edge.id, edge]));
  for (const edge of state.graph.edges) {
    const previous = previousEdges.get(edge.id);
    const changedEdge =
      !previous ||
      previous.from !== edge.from ||
      previous.to !== edge.to ||
      previous.kind !== edge.kind ||
      previous.passable !== edge.passable ||
      (previous.travelMultiplier ?? 1) !== (edge.travelMultiplier ?? 1);
    if (!changedEdge) continue;
    if (currentNodeIds.has(edge.from)) changed.add(edge.from);
    if (currentNodeIds.has(edge.to)) changed.add(edge.to);
  }
  for (const edge of previousGraph.edges) {
    if (currentEdges.has(edge.id)) continue;
    if (currentNodeIds.has(edge.from)) changed.add(edge.from);
    if (currentNodeIds.has(edge.to)) changed.add(edge.to);
  }
  const changedNodeIds = [...changed].sort(compareVillageIds);
  if (changedNodeIds.length > 0) {
    if (!state.fieldState && (flags.influenceFields || flags.microReactions)) {
      state.fieldState = createFieldState();
    }
    if (state.fieldState) {
      state.fieldState = spikeNovelty(
        state.fieldState,
        changedNodeIds,
        state.elapsedSeconds,
        1
      );
    }
  }
  if (!flags.microReactions) return;
  const residents = [...state.residents].sort((left, right) =>
    compareText(left.id, right.id)
  );
  for (const resident of residents) {
    const idle = resident.task.kind === "idle";
    if (!idle && resident.travel === null) continue;
    tryProposeReaction(state, resident, {
      kind: "graph_replaced",
      nodeId: resident.nodeId,
      targetNodeId: changedNodeIds[0] ?? null,
      counterpartyId: null,
      causeEventId,
      idle,
    });
  }
}

export function handleVillageProjectCompleted(
  state: VillageSimState,
  resident: VillageResident,
  nodeId: string,
  causeEventId: string | null
): void {
  const flags = villageEmergenceFlags(state);
  if (!flags.microReactions) return;
  const residents = [...state.residents].sort((left, right) =>
    compareText(left.id, right.id)
  );
  for (const candidate of residents) {
    if (
      candidate.id !== resident.id &&
      (candidate.nodeId !== nodeId || candidate.travel !== null)
    ) {
      continue;
    }
    tryProposeReaction(state, candidate, {
      kind: "project_completed",
      nodeId: candidate.nodeId,
      targetNodeId: nodeId,
      counterpartyId: null,
      causeEventId,
      idle: candidate.task.kind === "idle",
    });
  }
}

export function handleVillageHandoffCompleted(
  state: VillageSimState,
  receiver: VillageResident,
  producer: VillageResident,
  nodeId: string,
  causeEventId: string | null
): void {
  const flags = villageEmergenceFlags(state);
  if (flags.localMemory && receiver.memory && producer.memory) {
    const exchanged = exchangeResidentMemory(
      receiver.memory,
      receiver.id,
      producer.memory,
      producer.id,
      state.elapsedSeconds
    );
    receiver.memory = exchanged.memoryA;
    producer.memory = exchanged.memoryB;
  }
  if (!flags.microReactions) return;
  tryProposeReaction(state, receiver, {
    kind: "memory_shared",
    nodeId,
    targetNodeId: null,
    counterpartyId: producer.id,
    causeEventId,
    idle: receiver.task.kind === "idle",
  });
  tryProposeReaction(state, producer, {
    kind: "memory_shared",
    nodeId,
    targetNodeId: null,
    counterpartyId: receiver.id,
    causeEventId,
    idle: producer.task.kind === "idle",
  });
}

/** Exposed for tests/inspection: current fields snapshot when enabled. */
export function emergentFieldSnapshot(
  state: VillageSimState
): VillageFieldSnapshot | null {
  return computeFieldSnapshot(
    state,
    villageEmergenceFlags(state),
    villagePacing(state)
  );
}

/** Type guard used by tests: decision trace exists on a resident. */
export function residentDecisionTrace(
  resident: VillageResident
): VillageDecisionTrace | null {
  return resident.lastDecisionTrace ?? null;
}
