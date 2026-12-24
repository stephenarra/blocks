/**
 * Deterministic village simulation.
 *
 * Pure reducers only: createVillageSimState, applyVillageSimCommand(s),
 * stepVillageSim and observeVillageSim. All outcomes emerge from reachable
 * graph routes, shared typed site rules, resident needs, one cargo model,
 * store commitments and fixed-time work/travel. There are no scripted stalls
 * or timed recovery beats.
 */

import {
  createBlockageTracker,
  recordBlockedJourney,
} from "./adaptability";
import {
  EMPTY_CARGO,
  cargoAdd,
  cargoCovers,
  cargoGet,
  cargoIsEmpty,
  cargoSubtract,
  cargoTotal,
  normalizeCargo,
} from "./cargo";
import {
  cloneCommunityState,
  cloneProjectState as cloneCommunityProjectState,
  communityProjectWorkProblem,
  createCommunityState,
  createProjectCommunityState,
  isCommunityCompletionBlocked,
  isCommunityProject,
  recordCommunityProjectCompletion,
  recordDeliveryHaulEvidence,
  recordProtectionDisruptions,
  recordWateringEvidence,
  resetInactiveWaterEvidence,
  stepCommunity,
  summarizeCommunityNeed,
} from "./community";
import {
  applyVillageActionEffects,
  handleVillageGraphReplaced,
  handleVillageHandoffCompleted,
  handleVillageProjectCompleted,
  initializeResidentEmergence,
  initializeVillageEmergence,
  recordVillageWorkCompletion,
  resolveVillageEmergenceFlags,
  resolveVillagePacing,
  villageRouteOptions,
  stepVillageEmergence,
} from "./emergence";
import { villageReactionInterruptsTask } from "./reactions";
import {
  findVillageEdge,
  findVillageRoute,
  normalizeVillageLayout,
  villageEdgeCost,
  villageReachableNodes,
  villageRouteCost,
} from "./graph";
import {
  createLandHistoryState,
  observeLandHistory,
  projectMinimumFootfallSatisfied,
  recordLandFootfall,
  recordLandTending,
  stepLandHistory,
  type VillageLandHistoryContext,
} from "./landHistory";
import { villageCreateOptionsForProfile } from "./capabilities";
import { recordHungerEatDecision } from "./idleTrace";
import {
  assignIdleResidentTask,
  UNREACHABLE_IDLE_REASONS,
  type VillageIdleTaskKernel,
} from "./idleTasks";
import { tickResident, type VillageResidentTickKernel } from "./residentTick";
import { advanceVillageSimTick, type VillageSimStepHooks } from "./stepKernel";
import { stepSiteWearAndRenovation } from "./wear";
import {
  completionChangeId,
  completionEdgeId,
  isOpportunityRule,
  isOpportunitySite,
  opportunityCompletion,
  opportunityInputs,
  opportunityWorkProblem,
  siteHasPendingCompletion,
  type VillageOpportunityRule,
  type VillageOpportunitySite,
} from "./opportunitySite";
import {
  beginVillageResidentTravel,
  villageEdgeDuration,
  villageRoutesMatch,
} from "./residentTravel";
import { villageStoreAvailableCovers } from "./storeQueries";
import {
  chooseWaterSourceForSite,
  findBestStore,
  findCarriedProjectCandidate,
  findProductionCandidate,
  findProjectCandidate,
  hasReachableDutyForResident,
  hasReachableDutyFromHome,
  villageOutputIsNeeded,
  villageSiteWorkerId,
  villageStoreForSite,
} from "./workCandidates";
import { deriveVillageLayout } from "./place";
import {
  createVillagePopulationResident,
  createVillagePopulationState,
  stepVillagePopulation,
  type VillagePopulationState,
} from "./population";
import { villageRuleKey } from "./rules";
import {
  villageCensusPopulation,
  villageMaterialsTarget,
  villageSettlementLaborPressure,
} from "./settlement";
import {
  DEFAULT_VILLAGE_CONFIG,
  DEFAULT_VILLAGE_PACING_CONFIG,
  VILLAGE_EVENT_HISTORY_LIMIT,
  VILLAGE_FIXED_STEP_SECONDS,
  VILLAGE_FOOD_ITEM,
  VILLAGE_IDLE_RECONSIDER_TICKS,
  VILLAGE_MATERIALS_ITEM,
  VILLAGE_SCHEMA_VERSION,
  VILLAGE_WATER_LOAD,
  type Cargo,
  type CreateVillageSimStateOptions,
  type VillageCargoLedger,
  type VillageCommand,
  type VillageCommitment,
  type VillageConfig,
  type VillageCompletion,
  type VillageCompletionSpec,
  type VillageEnvironmentDelta,
  type VillageEnvironmentFactors,
  type VillageEvent,
  type VillageEventKind,
  type VillageGraph,
  type VillageGraphEdge,
  type VillageLayout,
  type VillageObservation,
  type VillageProduceRule,
  type VillageProduceWaterRule,
  type VillageProjectObservation,
  type VillageProjectRule,
  type VillageProjectState,
  type VillageRepairEdgeRule,
  type VillageResident,
  type VillageResidentInit,
  type VillageResidentObservation,
  type VillageResidentTask,
  type VillageRoute,
  type VillageSiteDefinition,
  type VillageSiteObservation,
  type VillageSiteRule,
  type VillageSiteRuntime,
  type VillageSimState,
  type VillageStoreObservation,
  type VillageStoreState,
  type VillageTravel,
  type VillageWorkTask,
} from "./types";

const EPSILON = 1e-9;
const MEAL_QUANTITY = 1;
const HUNGER_PER_MEAL = 1;
const EMPTY_ENVIRONMENT_FACTORS: VillageEnvironmentFactors = Object.freeze({});
const LEGACY_REPAIR_DEMAND_THRESHOLD = 0;

function landHistoryContext(state: VillageSimState): VillageLandHistoryContext {
  return {
    graph: state.graph,
    sites: state.sites,
    elapsedSeconds: state.elapsedSeconds,
    graphVersion: state.graphVersion,
    environmentRevision: state.environmentRevision,
  };
}

function layoutRequestsLandscape(layout: VillageLayout): boolean {
  return layout.sites.some(
    (site) =>
      (site.rule.type === "produce" && site.rule.water !== undefined) ||
      (site.rule.type === "project" && site.rule.minimumFootfall !== undefined)
  );
}

function opportunityEdgeId(rule: VillageOpportunityRule): string | null {
  return completionEdgeId(opportunityCompletion(rule));
}

function opportunityChangeId(rule: VillageOpportunityRule): string | null {
  return completionChangeId(opportunityCompletion(rule));
}

function createVillageProjectState(): VillageProjectState {
  return {
    demand: 0,
    selected: false,
    selectedEventId: null,
    lastDemandEventId: null,
    phase: "gathering",
  };
}

function createInitialProjectState(
  site: VillageOpportunitySite,
  edgePassable = false
): VillageProjectState {
  const state = createVillageProjectState();
  // Legacy repair sites preserve their existing behavior: a closed bridge is
  // immediately eligible for repair without accumulating project demand.
  if (site.rule.type === "repair_edge" && !edgePassable) {
    state.selected = true;
    state.phase = "selected";
  } else if (
    site.rule.type === "project" &&
    site.rule.community !== undefined
  ) {
    state.community = createProjectCommunityState();
  }
  return state;
}

function cloneProjectState(
  project: VillageProjectState
): VillageProjectState {
  return cloneCommunityProjectState(project);
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(",")}}`;
}

/** Fingerprint stored on `VillageSimState.environmentLayoutFingerprint`. */
export function villageSimEnvironmentLayoutFingerprint(
  layout: VillageLayout
): string {
  return canonicalJson(normalizeVillageLayout(layout));
}

function layoutFingerprint(layout: VillageLayout): string {
  return villageSimEnvironmentLayoutFingerprint(layout);
}

function normalizeRevision(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer`);
  }
  return value;
}

function normalizeEnvironmentFactors(
  value: unknown,
  label: string
): VillageEnvironmentFactors {
  if (value === undefined) return EMPTY_ENVIRONMENT_FACTORS;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  const keys = Object.keys(value as Record<string, unknown>);
  if (keys.length > 0) {
    throw new Error(`${label} has unsupported factor ${keys.sort()[0]}`);
  }
  return EMPTY_ENVIRONMENT_FACTORS;
}

interface NormalizedEnvironmentDelta {
  readonly baseRevision: number;
  readonly revision: number;
  readonly causeId: string | null;
  readonly commandId?: string;
  readonly layout?: VillageLayout;
  readonly factorChanges?: VillageEnvironmentFactors;
  readonly appliedCompletionIds: readonly string[];
}

function normalizeEnvironmentDelta(
  delta: VillageEnvironmentDelta
): NormalizedEnvironmentDelta {
  if (!delta || typeof delta !== "object") {
    throw new Error("village environment delta is required");
  }
  const baseRevision = normalizeRevision(
    delta.baseRevision,
    "village environment delta baseRevision"
  );
  const revision = normalizeRevision(
    delta.revision,
    "village environment delta revision"
  );
  if (revision < baseRevision) {
    throw new Error("village environment delta revision precedes baseRevision");
  }
  const causeId = delta.causeId;
  if (causeId !== null && causeId !== undefined && typeof causeId !== "string") {
    throw new Error("village environment delta causeId must be a string or null");
  }
  if (delta.commandId !== undefined && typeof delta.commandId !== "string") {
    throw new Error("village environment delta commandId must be a string");
  }
  const layout =
    delta.layout === undefined ? undefined : normalizeVillageLayout(delta.layout);
  const factorChanges =
    delta.factorChanges === undefined
      ? undefined
      : normalizeEnvironmentFactors(
          delta.factorChanges,
          "village environment delta factorChanges"
        );
  let appliedCompletionIds: string[] = [];
  if (delta.appliedCompletionIds !== undefined) {
    if (!Array.isArray(delta.appliedCompletionIds)) {
      throw new Error("village environment appliedCompletionIds must be an array");
    }
    const seen = new Set<string>();
    for (const id of delta.appliedCompletionIds) {
      if (typeof id !== "string" || id.length === 0) {
        throw new Error(
          "village environment appliedCompletionIds must be non-empty strings"
        );
      }
      if (seen.has(id)) continue;
      seen.add(id);
      appliedCompletionIds.push(id);
    }
  }
  return {
    baseRevision,
    revision,
    causeId: causeId ?? null,
    ...(delta.commandId !== undefined ? { commandId: delta.commandId } : {}),
    ...(layout !== undefined ? { layout } : {}),
    ...(factorChanges !== undefined ? { factorChanges } : {}),
    appliedCompletionIds,
  };
}

function cloneCompletion(completion: VillageCompletion): VillageCompletion {
  return { ...completion };
}

// ---------------------------------------------------------------------------
// Cloning and basic utilities
// ---------------------------------------------------------------------------

function roundTime(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function cloneCargoRecord(cargo: Cargo | Readonly<Record<string, number>>): Record<string, number> {
  const copy: Record<string, number> = {};
  for (const item in cargo) {
    if (!Object.prototype.hasOwnProperty.call(cargo, item)) continue;
    const quantity = cargo[item] as number;
    if (Number.isFinite(quantity) && quantity > 0) copy[item] = quantity;
  }
  return copy;
}

function cloneCargo(cargo: Cargo): Cargo {
  return Object.isFrozen(cargo) ? cargo : normalizeCargo(cargo);
}

function addCarriedLot(
  resident: VillageResident,
  siteId: string,
  cargo: Cargo
): void {
  const clean = normalizeCargo(cargo);
  if (cargoIsEmpty(clean)) return;
  const existingIndex = resident.carriedLots.findIndex(
    (lot) => lot.siteId === siteId
  );
  if (existingIndex >= 0) {
    const existing = resident.carriedLots[existingIndex]!;
    resident.carriedLots[existingIndex] = {
      siteId,
      cargo: cloneCargoRecord(cargoAdd(normalizeCargo(existing.cargo), clean)),
    };
    return;
  }
  resident.carriedLots.push({ siteId, cargo: cloneCargoRecord(clean) });
}

function subtractCarriedLots(resident: VillageResident, consumed: Cargo): void {
  const remaining = cloneCargoRecord(normalizeCargo(consumed));
  if (Object.keys(remaining).length === 0) return;
  const next: VillageResident["carriedLots"] = [];
  for (const lot of resident.carriedLots) {
    const cargo = cloneCargoRecord(lot.cargo);
    for (const item of Object.keys(remaining)) {
      const want = remaining[item] ?? 0;
      if (want <= EPSILON) continue;
      const have = cargo[item] ?? 0;
      const take = Math.min(have, want);
      if (take > EPSILON) {
        const nextHave = have - take;
        if (nextHave <= EPSILON) delete cargo[item];
        else cargo[item] = nextHave;
        const nextWant = want - take;
        if (nextWant <= EPSILON) delete remaining[item];
        else remaining[item] = nextWant;
      }
    }
    if (cargoTotal(cargo) > EPSILON) next.push({ siteId: lot.siteId, cargo });
  }
  resident.carriedLots = next;
}

function mergeCarriedLots(
  target: VillageResident,
  sourceLots: readonly VillageResident["carriedLots"][number][]
): void {
  for (const lot of sourceLots) {
    addCarriedLot(target, lot.siteId, normalizeCargo(lot.cargo));
  }
}

function cloneRule(rule: VillageSiteRule): VillageSiteRule {
  switch (rule.type) {
    case "produce":
      return {
        type: "produce",
        workSeconds: rule.workSeconds,
        inputs: cloneCargo(rule.inputs),
        outputs: cloneCargo(rule.outputs),
        ...(rule.water !== undefined
          ? {
              water: {
                sourceNodeIds: [...rule.water.sourceNodeIds],
                irrigated: rule.water.irrigated,
              },
            }
          : {}),
      };
    case "store":
      return { type: "store" };
    case "home":
      return { type: "home", capacity: rule.capacity };
    case "repair_edge":
      return {
        type: "repair_edge",
        workSeconds: rule.workSeconds,
        edgeId: rule.edgeId,
        inputs: cloneCargo(rule.inputs),
      };
    case "project": {
      const completion: VillageCompletionSpec =
        rule.completion.kind === "open_edge"
          ? { kind: "open_edge", edgeId: rule.completion.edgeId }
          : { kind: "place_change", changeId: rule.completion.changeId };
      let community = rule.community;
      if (community) {
        community =
          community.kind === "haul"
            ? {
                kind: "haul",
                siteId: community.siteId,
                minimumSecondsSaved: community.minimumSecondsSaved,
              }
            : community.kind === "water"
              ? {
                  kind: "water",
                  siteId: community.siteId,
                  minimumSecondsSaved: community.minimumSecondsSaved,
                }
              : community.kind === "housing"
                ? community.scope === "upgrade"
                  ? { kind: "housing", scope: "upgrade" }
                  : { kind: "housing" }
                : community.kind === "food"
                ? { kind: "food" }
                : community.kind === "protection"
                  ? {
                      kind: "protection",
                      siteId: community.siteId,
                      minimumDisruptions: community.minimumDisruptions,
                    }
                  : community.kind === "trade"
                    ? { kind: "trade", tradeId: community.tradeId }
                    : community.kind === "trade-upgrade"
                      ? {
                          kind: "trade-upgrade",
                          siteId: community.siteId,
                          tier: community.tier,
                        }
                      : { kind: "retire", siteId: community.siteId };
      }
      return {
        type: "project",
        workSeconds: rule.workSeconds,
        inputs: cloneCargo(rule.inputs),
        completion,
        ...(community ? { community } : {}),
        ...(rule.minimumFootfall !== undefined
          ? {
              minimumFootfall: {
                edgeIds: [...rule.minimumFootfall.edgeIds],
                passages: rule.minimumFootfall.passages,
              },
            }
          : {}),
      };
    }
  }
}

function cloneSite(site: VillageSiteDefinition): VillageSiteDefinition {
  return {
    id: site.id,
    kind: site.kind,
    nodeIds: [...site.nodeIds],
    rule: cloneRule(site.rule),
    ...(site.label !== undefined ? { label: site.label } : {}),
    ...(site.exposure !== undefined ? { exposure: site.exposure } : {}),
    ...(site.arrival === true ? { arrival: true as const } : {}),
    ...(site.advertisements !== undefined
      ? {
          advertisements: site.advertisements.map((ad) => ({
            ...ad,
            nodeIds: [...ad.nodeIds],
            driveEffects: { ...ad.driveEffects },
            ...(ad.inputs !== undefined
              ? { inputs: cloneCargo(ad.inputs) }
              : {}),
            ...(ad.outputs !== undefined
              ? { outputs: cloneCargo(ad.outputs) }
              : {}),
          })),
        }
      : {}),
    ...(site.fieldEmissions !== undefined
      ? {
          fieldEmissions: site.fieldEmissions.map((emission) => ({
            ...emission,
          })),
        }
      : {}),
    ...(site.regrowth !== undefined ? { regrowth: { ...site.regrowth } } : {}),
  };
}

function cloneEdge(edge: VillageGraphEdge): VillageGraphEdge {
  return { ...edge };
}

function cloneGraph(graph: VillageGraph): VillageGraph {
  return Object.freeze({
    nodes: Object.freeze(
      graph.nodes.map((node) => Object.freeze({ id: node.id }))
    ),
    edges: Object.freeze(
      graph.edges.map((edge) => Object.freeze(cloneEdge(edge)))
    ),
  });
}

function cloneTask(task: VillageResidentTask): VillageResidentTask {
  switch (task.kind) {
    case "idle":
      return { kind: "idle", reason: task.reason };
    case "eat":
      return {
        kind: "eat",
        storeId: task.storeId,
        commitmentId: task.commitmentId,
        phase: task.phase,
      };
    case "deliver":
      return { kind: "deliver", storeId: task.storeId, phase: task.phase };
    case "work":
      return {
        kind: "work",
        siteId: task.siteId,
        workNodeId: task.workNodeId,
        phase: task.phase,
        inputStoreId: task.inputStoreId,
        inputCommitmentIds: [...task.inputCommitmentIds],
        handoffPartnerId: task.handoffPartnerId,
        handoffStoreId: task.handoffStoreId,
        waterSourceNodeId: task.waterSourceNodeId ?? null,
        waterLoad: task.waterLoad ?? 0,
        assignedEventId: task.assignedEventId,
        workEventId: task.workEventId,
      };
    case "handoff":
      return {
        kind: "handoff",
        fromResidentId: task.fromResidentId,
        siteId: task.siteId,
        workNodeId: task.workNodeId,
        storeId: task.storeId,
        phase: task.phase,
        remainingSeconds: task.remainingSeconds,
        assignedEventId: task.assignedEventId,
        startedEventId: task.startedEventId,
      };
  }
}

function cloneTravel(travel: VillageTravel | null): VillageTravel | null {
  if (!travel) return null;
  return {
    targetNodeId: travel.targetNodeId,
    path: [...travel.path],
    edgeIds: [...travel.edgeIds],
    legRemainingSeconds: travel.legRemainingSeconds,
    startedEventId: travel.startedEventId,
  };
}

function cloneResident(resident: VillageResident): VillageResident {
  const carriedLotsSrc = resident.carriedLots ?? [];
  let carriedLots: VillageResident["carriedLots"];
  if (carriedLotsSrc.length === 0) {
    carriedLots = [];
  } else {
    carriedLots = new Array(carriedLotsSrc.length);
    for (let i = 0; i < carriedLotsSrc.length; i += 1) {
      const lot = carriedLotsSrc[i]!;
      carriedLots[i] = { siteId: lot.siteId, cargo: cloneCargoRecord(lot.cargo) };
    }
  }
  const copy: VillageResident = {
    id: resident.id,
    name: resident.name,
    homeNodeId: resident.homeNodeId,
    nodeId: resident.nodeId,
    capacity: resident.capacity,
    carried: cloneCargoRecord(resident.carried),
    carriedLots,
    hunger: resident.hunger,
    hungerEventId: resident.hungerEventId,
    task: cloneTask(resident.task),
    travel: cloneTravel(resident.travel),
    pendingCauseEventId: resident.pendingCauseEventId,
    lastEventId: resident.lastEventId,
    nextDecisionTick: resident.nextDecisionTick,
    lastDecisionEventId: resident.lastDecisionEventId,
  };
  if (resident.drives !== undefined) {
    copy.drives = { ...resident.drives };
  }
  if (resident.skills !== undefined) {
    copy.skills = { ...resident.skills };
  }
  if (resident.reaction !== undefined) {
    copy.reaction = resident.reaction === null ? null : { ...resident.reaction };
  }
  if (resident.lastDecisionTrace !== undefined) {
    if (resident.lastDecisionTrace === null) {
      copy.lastDecisionTrace = null;
    } else {
      const srcCandidates = resident.lastDecisionTrace.candidates;
      const candidates = new Array(srcCandidates.length);
      for (let i = 0; i < srcCandidates.length; i += 1) {
        candidates[i] = { ...srcCandidates[i]! };
      }
      copy.lastDecisionTrace = {
        ...resident.lastDecisionTrace,
        candidates,
      };
    }
  }
  if (resident.memory !== undefined) {
    const knownSites: Record<
      string,
      NonNullable<VillageResident["memory"]>["knownSites"][string]
    > = {};
    const srcSites = resident.memory.knownSites;
    for (const siteId in srcSites) {
      if (!Object.prototype.hasOwnProperty.call(srcSites, siteId)) continue;
      knownSites[siteId] = { ...srcSites[siteId]! };
    }
    copy.memory = {
      knownNodeIds: resident.memory.knownNodeIds.slice(),
      knownSites,
    };
  }
  if (resident.emergentAction !== undefined) {
    copy.emergentAction =
      resident.emergentAction === null ? null : { ...resident.emergentAction };
  }
  return copy;
}

function cloneCommitment(commitment: VillageCommitment): VillageCommitment {
  return { ...commitment };
}

function cloneEvent(event: VillageEvent): VillageEvent {
  return { ...event, cargo: cloneCargo(event.cargo) };
}

function cloneLedger(ledger: VillageCargoLedger): VillageCargoLedger {
  return {
    initialStored: cloneCargo(ledger.initialStored),
    produced: cloneCargo(ledger.produced),
    delivered: cloneCargo(ledger.delivered),
    withdrawn: cloneCargo(ledger.withdrawn),
    consumed: cloneCargo(ledger.consumed),
    lost: cloneCargo(ledger.lost),
  };
}

function clonePopulation(population: VillagePopulationState): VillagePopulationState {
  const entrant = population.pending;
  return {
    ...population,
    pending: entrant ? {
      ...entrant,
      route: { nodeIds: [...entrant.route.nodeIds], edgeIds: [...entrant.route.edgeIds] },
    } : null,
  };
}

/** Deep clone preserving all plain-data state; never shares mutable cargo. */
export function cloneVillageSimState(state: VillageSimState): VillageSimState {
  const siteStates: Record<string, VillageSiteRuntime> = {};
  for (const key in state.siteStates) {
    if (!Object.prototype.hasOwnProperty.call(state.siteStates, key)) continue;
    const runtime = state.siteStates[key]!;
    siteStates[key] = {
      progressSeconds: runtime.progressSeconds,
      completed: runtime.completed,
      activeAgeSeconds: runtime.activeAgeSeconds ?? 0,
      wear: runtime.wear ?? 0,
      playerTouched: runtime.playerTouched ?? false,
      lastTransitionAtSeconds: runtime.lastTransitionAtSeconds ?? 0,
    };
  }
  const projects: Record<string, VillageProjectState> = {};
  for (const key in state.projects) {
    if (!Object.prototype.hasOwnProperty.call(state.projects, key)) continue;
    projects[key] = cloneProjectState(state.projects[key]!);
  }
  const pendingSrc = state.pendingCompletions;
  const pendingCompletions =
    pendingSrc.length === 0
      ? []
      : new Array<VillageSimState["pendingCompletions"][number]>(pendingSrc.length);
  for (let i = 0; i < pendingSrc.length; i += 1) {
    pendingCompletions[i] = cloneCompletion(pendingSrc[i]!);
  }
  const sitesSrc = state.sites;
  const sites = new Array<VillageSimState["sites"][number]>(sitesSrc.length);
  for (let i = 0; i < sitesSrc.length; i += 1) {
    sites[i] = cloneSite(sitesSrc[i]!);
  }
  const storesSrc = state.stores;
  const stores = new Array<VillageSimState["stores"][number]>(storesSrc.length);
  for (let i = 0; i < storesSrc.length; i += 1) {
    const store = storesSrc[i]!;
    stores[i] = {
      siteId: store.siteId,
      nodeId: store.nodeId,
      cargo: cloneCargoRecord(store.cargo),
    };
  }
  const commitmentsSrc = state.commitments;
  const commitments =
    commitmentsSrc.length === 0
      ? []
      : new Array<VillageCommitment>(commitmentsSrc.length);
  for (let i = 0; i < commitmentsSrc.length; i += 1) {
    commitments[i] = cloneCommitment(commitmentsSrc[i]!);
  }
  const residentsSrc = state.residents;
  const residents = new Array<VillageResident>(residentsSrc.length);
  for (let i = 0; i < residentsSrc.length; i += 1) {
    residents[i] = cloneResident(residentsSrc[i]!);
  }
  const config: {
    -readonly [K in keyof VillageSimState["config"]]: VillageSimState["config"][K];
  } = {
    edgeTravelSeconds: state.config.edgeTravelSeconds,
    handoffSeconds: state.config.handoffSeconds,
    targetStock: cloneCargo(state.config.targetStock),
    hungerPerSecond: state.config.hungerPerSecond,
    hungerSeekThreshold: state.config.hungerSeekThreshold,
    initialHunger: state.config.initialHunger,
    projectDemandThreshold: state.config.projectDemandThreshold,
    communityEvaluationSeconds: state.config.communityEvaluationSeconds,
    communityEvidenceTtlSeconds: state.config.communityEvidenceTtlSeconds,
    communityCancelCooldownSeconds:
      state.config.communityCancelCooldownSeconds,
    communityHousingSustainSeconds:
      state.config.communityHousingSustainSeconds,
    communityFoodSustainSeconds:
      state.config.communityFoodSustainSeconds,
  };
  if (state.config.emergence !== undefined) {
    config.emergence = { ...state.config.emergence };
  }
  if (state.config.pacing !== undefined) {
    const wear =
      state.config.pacing.desirePathWearMultipliers ??
      DEFAULT_VILLAGE_PACING_CONFIG.desirePathWearMultipliers;
    config.pacing = {
      ...state.config.pacing,
      desirePathWearMultipliers: [wear[0], wear[1], wear[2], wear[3], wear[4]],
    };
  }
  const cloned: VillageSimState = {
    schemaVersion: state.schemaVersion,
    seed: state.seed,
    tick: state.tick,
    elapsedSeconds: state.elapsedSeconds,
    tickEventSequence: state.tickEventSequence,
    nextCommitmentSequence: state.nextCommitmentSequence,
    graphVersion: state.graphVersion,
    environmentRevision: state.environmentRevision,
    environmentFactors: state.environmentFactors,
    environmentLayoutFingerprint: state.environmentLayoutFingerprint,
    pendingCompletions,
    // Graph objects are immutable and shared while topology is unchanged so
    // graph indexes and route caches stay valid across fixed steps.
    graph: state.graph,
    sites,
    siteStates,
    projects,
    community: cloneCommunityState(state.community),
    stores,
    commitments,
    residents,
    config,
    ledger: cloneLedger(state.ledger),
    // Event objects are frozen; only the bounded array window is copied.
    events: state.events.slice(),
    lastEventId: state.lastEventId,
  };
  if (state.landHistory) {
    cloned.landHistory = state.landHistory;
  }
  if (state.population) {
    cloned.population = clonePopulation(state.population);
  }
  if (state.fieldState) {
    const spikesSrc = state.fieldState.noveltySpikes;
    const noveltySpikes =
      spikesSrc.length === 0
        ? []
        : new Array<typeof spikesSrc[number]>(spikesSrc.length);
    for (let i = 0; i < spikesSrc.length; i += 1) {
      noveltySpikes[i] = { ...spikesSrc[i]! };
    }
    cloned.fieldState = {
      noveltySpikes,
      fieldRevision: state.fieldState.fieldRevision,
    };
  }
  return cloned;
}

function resolveConfig(
  input: Partial<VillageConfig> | undefined,
  options?: Pick<CreateVillageSimStateOptions, "emergence" | "pacing">
): VillageConfig {
  const config = input ?? {};
  const edgeTravelSeconds =
    config.edgeTravelSeconds ?? DEFAULT_VILLAGE_CONFIG.edgeTravelSeconds;
  if (!Number.isFinite(edgeTravelSeconds) || edgeTravelSeconds <= 0) {
    throw new Error("village edgeTravelSeconds must be positive");
  }
  const handoffSeconds =
    config.handoffSeconds ?? DEFAULT_VILLAGE_CONFIG.handoffSeconds;
  if (!Number.isFinite(handoffSeconds) || handoffSeconds < 0) {
    throw new Error("village handoffSeconds must be non-negative");
  }
  const hungerPerSecond =
    config.hungerPerSecond ?? DEFAULT_VILLAGE_CONFIG.hungerPerSecond;
  if (!Number.isFinite(hungerPerSecond) || hungerPerSecond < 0) {
    throw new Error("village hungerPerSecond must be non-negative");
  }
  const hungerSeekThreshold =
    config.hungerSeekThreshold ?? DEFAULT_VILLAGE_CONFIG.hungerSeekThreshold;
  if (!Number.isFinite(hungerSeekThreshold) || hungerSeekThreshold <= 0) {
    throw new Error("village hungerSeekThreshold must be positive");
  }
  const initialHunger =
    config.initialHunger ?? DEFAULT_VILLAGE_CONFIG.initialHunger;
  if (!Number.isFinite(initialHunger) || initialHunger < 0) {
    throw new Error("village initialHunger must be non-negative");
  }
  const projectDemandThreshold =
    config.projectDemandThreshold ??
    DEFAULT_VILLAGE_CONFIG.projectDemandThreshold;
  if (
    !Number.isFinite(projectDemandThreshold) ||
    projectDemandThreshold < 1
  ) {
    throw new Error("village projectDemandThreshold must be at least 1");
  }
  const communityEvaluationSeconds =
    config.communityEvaluationSeconds ??
    DEFAULT_VILLAGE_CONFIG.communityEvaluationSeconds;
  if (
    !Number.isFinite(communityEvaluationSeconds) ||
    communityEvaluationSeconds <= 0
  ) {
    throw new Error("village communityEvaluationSeconds must be positive");
  }
  const communityEvidenceTtlSeconds =
    config.communityEvidenceTtlSeconds ??
    DEFAULT_VILLAGE_CONFIG.communityEvidenceTtlSeconds;
  if (
    !Number.isFinite(communityEvidenceTtlSeconds) ||
    communityEvidenceTtlSeconds <= 0
  ) {
    throw new Error("village communityEvidenceTtlSeconds must be positive");
  }
  const communityCancelCooldownSeconds =
    config.communityCancelCooldownSeconds ??
    DEFAULT_VILLAGE_CONFIG.communityCancelCooldownSeconds;
  if (
    !Number.isFinite(communityCancelCooldownSeconds) ||
    communityCancelCooldownSeconds < 0
  ) {
    throw new Error(
      "village communityCancelCooldownSeconds must be non-negative"
    );
  }
  const communityHousingSustainSeconds =
    config.communityHousingSustainSeconds ??
    DEFAULT_VILLAGE_CONFIG.communityHousingSustainSeconds;
  if (
    !Number.isFinite(communityHousingSustainSeconds) ||
    communityHousingSustainSeconds < 0
  ) {
    throw new Error(
      "village communityHousingSustainSeconds must be non-negative"
    );
  }
  const communityFoodSustainSeconds =
    config.communityFoodSustainSeconds ??
    DEFAULT_VILLAGE_CONFIG.communityFoodSustainSeconds;
  if (
    !Number.isFinite(communityFoodSustainSeconds) ||
    communityFoodSustainSeconds < 0
  ) {
    throw new Error(
      "village communityFoodSustainSeconds must be non-negative"
    );
  }
  const targetStock = normalizeCargo({
    ...DEFAULT_VILLAGE_CONFIG.targetStock,
    ...(config.targetStock ?? {}),
  });
  const emergence = resolveVillageEmergenceFlags(
    config.emergence,
    options?.emergence
  );
  const pacing = resolveVillagePacing(config.pacing, options?.pacing);
  return {
    edgeTravelSeconds,
    handoffSeconds,
    targetStock: cloneCargo(targetStock),
    hungerPerSecond,
    hungerSeekThreshold,
    initialHunger: Math.min(1, initialHunger),
    projectDemandThreshold,
    communityEvaluationSeconds,
    communityEvidenceTtlSeconds,
    communityCancelCooldownSeconds,
    communityHousingSustainSeconds,
    communityFoodSustainSeconds,
    emergence,
    pacing,
  };
}

// ---------------------------------------------------------------------------
// State construction
// ---------------------------------------------------------------------------

export function createVillageSimState(
  inputOptions: CreateVillageSimStateOptions
): VillageSimState {
  if (!inputOptions) throw new Error("createVillageSimState requires options");
  let options = inputOptions;
  if (inputOptions.simProfile !== undefined) {
    const profileDefaults = villageCreateOptionsForProfile(
      inputOptions.simProfile
    );
    options = {
      ...inputOptions,
      populationGrowth:
        inputOptions.populationGrowth ?? profileDefaults.populationGrowth,
      landscape: inputOptions.landscape ?? profileDefaults.landscape,
      landHistory:
        inputOptions.landHistory ??
        inputOptions.landscape ??
        profileDefaults.landscape,
      emergence: inputOptions.emergence ?? profileDefaults.emergence,
    };
  }
  let rawLayout: VillageLayout;
  let environmentRevision = 0;
  let environmentFactors: VillageEnvironmentFactors = EMPTY_ENVIRONMENT_FACTORS;
  if (options.environment !== undefined) {
    if (options.layout !== undefined || options.place !== undefined) {
      throw new Error(
        "createVillageSimState accepts either environment or layout/place, not both"
      );
    }
    const environment = options.environment;
    if (!environment || typeof environment !== "object") {
      throw new Error("createVillageSimState environment snapshot is required");
    }
    environmentRevision = normalizeRevision(
      environment.revision,
      "village environment snapshot revision"
    );
    environmentFactors = normalizeEnvironmentFactors(
      environment.factors,
      "village environment snapshot factors"
    );
    if (!environment.layout) {
      throw new Error("village environment snapshot requires a layout");
    }
    rawLayout = environment.layout;
  } else if (options.layout !== undefined) {
    // Fixture convenience: same explicit snapshot authority at revision 0.
    rawLayout = options.layout;
  } else if (options.place !== undefined) {
    // Place adapter convenience: derived layout becomes an explicit snapshot.
    rawLayout = deriveVillageLayout(options.place);
  } else {
    throw new Error(
      "createVillageSimState requires an environment snapshot, layout, or place"
    );
  }
  const layout = normalizeVillageLayout(rawLayout);
  const environmentLayoutFingerprint = layoutFingerprint(layout);
  const config = resolveConfig(options.config, options);
  const nodeIds = new Set(layout.graph.nodes.map((node) => node.id));

  const storeSites = layout.sites.filter((site) => site.rule.type === "store");
  const initialStores = options.initialStores ?? {};
  for (const storeId of Object.keys(initialStores)) {
    if (!storeSites.some((site) => site.id === storeId)) {
      throw new Error(`initialStores references unknown store ${storeId}`);
    }
  }
  let primaryStoreAssigned = false;
  const stores: VillageStoreState[] = storeSites.map((site) => {
    const isPrimary = !primaryStoreAssigned;
    primaryStoreAssigned = true;
    let cargo: Cargo = EMPTY_CARGO;
    if (Object.prototype.hasOwnProperty.call(initialStores, site.id)) {
      cargo = normalizeCargo(initialStores[site.id]);
    } else if (isPrimary && options.storeCargo) {
      cargo = normalizeCargo(options.storeCargo);
    }
    return {
      siteId: site.id,
      nodeId: site.nodeIds[0]!,
      cargo: cloneCargoRecord(cargo),
    };
  });
  stores.sort((left, right) => compareText(left.siteId, right.siteId));

  const seenResidentIds = new Set<string>();
  const residents: VillageResident[] = (options.residents ?? []).map((init) => {
    const id = typeof init?.id === "string" ? init.id : "";
    if (id.length === 0) throw new Error("village resident requires a non-empty id");
    if (seenResidentIds.has(id)) throw new Error(`duplicate village resident id ${id}`);
    seenResidentIds.add(id);
    const homeNodeId = init.homeNodeId ?? init.nodeId;
    const nodeId = init.nodeId ?? init.homeNodeId;
    if (!homeNodeId || !nodeIds.has(homeNodeId)) {
      throw new Error(`village resident ${id}: unknown home node ${String(homeNodeId)}`);
    }
    if (!nodeId || !nodeIds.has(nodeId)) {
      throw new Error(`village resident ${id}: unknown start node ${String(nodeId)}`);
    }
    const capacity = init.capacity ?? 1;
    if (!Number.isFinite(capacity) || capacity <= 0) {
      throw new Error(`village resident ${id}: capacity must be positive`);
    }
    const carried = normalizeCargo(init.carried);
    if (cargoTotal(carried) > capacity + EPSILON) {
      throw new Error(`village resident ${id}: initial carried cargo exceeds capacity`);
    }
    return initializeResident(init, nodeId, homeNodeId, capacity, carried, config.initialHunger);
  });
  residents.sort((left, right) => compareText(left.id, right.id));

  if (nodeIds.size === 0 && residents.length > 0) {
    throw new Error("village layout has no nodes for residents");
  }

  const siteStates: Record<string, VillageSiteRuntime> = {};
  const projects: Record<string, VillageProjectState> = {};
  for (const site of layout.sites) {
    if (site.rule.type === "produce" || isOpportunityRule(site.rule)) {
      siteStates[site.id] = {
        progressSeconds: 0,
        completed: 0,
        activeAgeSeconds: 0,
        wear: 0,
        playerTouched: false,
        lastTransitionAtSeconds: 0,
      };
    }
    if (isOpportunityRule(site.rule)) {
      const opportunitySite = site as VillageOpportunitySite;
      const edgeId = opportunityEdgeId(opportunitySite.rule);
      const edgePassable =
        edgeId === null
          ? false
          : findVillageEdge(layout.graph, edgeId)?.passable ?? false;
      projects[site.id] = createInitialProjectState(
        opportunitySite,
        edgePassable
      );
    }
  }

  let initialStored: Cargo = EMPTY_CARGO;
  for (const store of stores) {
    initialStored = cargoAdd(initialStored, normalizeCargo(store.cargo));
  }
  for (const resident of residents) {
    initialStored = cargoAdd(initialStored, normalizeCargo(resident.carried));
  }

  const state: VillageSimState = {
    schemaVersion: VILLAGE_SCHEMA_VERSION,
    seed: Math.floor(Number.isFinite(options.seed) ? (options.seed as number) : 1337),
    tick: 0,
    elapsedSeconds: 0,
    tickEventSequence: 0,
    nextCommitmentSequence: 0,
    graphVersion: 0,
    environmentRevision,
    environmentFactors,
    environmentLayoutFingerprint,
    pendingCompletions: [],
    graph: cloneGraph(layout.graph),
    sites: layout.sites.map(cloneSite),
    siteStates,
    projects,
    community: createCommunityState(config),
    ...(options.landscape === true ||
    (options.landscape === undefined &&
      (options.landHistory === true ||
        (options.landHistory === undefined && layoutRequestsLandscape(layout))))
      ? {
          landHistory: createLandHistoryState({
            graphVersion: 0,
            environmentRevision,
          }),
        }
      : {}),
    ...(options.populationGrowth
      ? { population: createVillagePopulationState(residents.length) }
      : {}),
    stores,
    commitments: [],
    residents,
    config,
    ledger: {
      initialStored: cloneCargo(initialStored),
      produced: EMPTY_CARGO,
      delivered: EMPTY_CARGO,
      withdrawn: EMPTY_CARGO,
      consumed: EMPTY_CARGO,
      lost: EMPTY_CARGO,
    },
    events: [],
    lastEventId: null,
  };
  initializeVillageEmergence(state);
  return state;
}

// ---------------------------------------------------------------------------
// Events, cargo and commitments
// ---------------------------------------------------------------------------

interface EmitEventInput {
  readonly kind: VillageEventKind;
  readonly causeId?: string | null;
  readonly actorId?: string | null;
  readonly counterpartyId?: string | null;
  readonly siteId?: string | null;
  readonly nodeId?: string | null;
  readonly sourceNodeId?: string | null;
  readonly edgeId?: string | null;
  readonly commitmentId?: string | null;
  readonly commandId?: string | null;
  readonly cargo?: Cargo;
  readonly summary: string;
}

/** Opt-in full-trace sink used by the harness and tests; off by default. */
export type VillageEventCollector = (event: VillageEvent) => void;
let activeVillageEventCollector: VillageEventCollector | null = null;

export function withVillageEventCollector<T>(
  collector: VillageEventCollector | null,
  run: () => T
): T {
  const previous = activeVillageEventCollector;
  activeVillageEventCollector = collector;
  try {
    return run();
  } finally {
    activeVillageEventCollector = previous;
  }
}

function emitEvent(state: VillageSimState, input: EmitEventInput): VillageEvent {
  const id = `evt:${state.tick}:${state.tickEventSequence}`;
  state.tickEventSequence += 1;
  const event: VillageEvent = Object.freeze({
    id,
    tick: state.tick,
    time: state.elapsedSeconds,
    kind: input.kind,
    causeId: input.causeId ?? null,
    actorId: input.actorId ?? null,
    ...(input.counterpartyId
      ? { counterpartyId: input.counterpartyId }
      : {}),
    siteId: input.siteId ?? null,
    nodeId: input.nodeId ?? null,
    ...(input.sourceNodeId !== undefined
      ? { sourceNodeId: input.sourceNodeId }
      : {}),
    edgeId: input.edgeId ?? null,
    commitmentId: input.commitmentId ?? null,
    commandId: input.commandId ?? null,
    cargo: cloneCargo(input.cargo ?? EMPTY_CARGO),
    summary: input.summary,
  });
  state.events.push(event);
  if (state.events.length > VILLAGE_EVENT_HISTORY_LIMIT) {
    state.events.splice(
      0,
      state.events.length - VILLAGE_EVENT_HISTORY_LIMIT
    );
  }
  state.lastEventId = id;
  if (event.actorId) {
    const resident = state.residents.find((entry) => entry.id === event.actorId);
    if (resident) resident.lastEventId = id;
  }
  if (activeVillageEventCollector) activeVillageEventCollector(event);
  return event;
}

function addLedgerCargo(
  state: VillageSimState,
  key: keyof VillageCargoLedger,
  delta: Cargo
): void {
  const clean = normalizeCargo(delta);
  if (cargoIsEmpty(clean)) return;
  state.ledger[key] = cargoAdd(state.ledger[key], clean);
}

function enqueueVillageCompletion(
  state: VillageSimState,
  completion: VillageCompletion
): void {
  if (state.pendingCompletions.some((entry) => entry.id === completion.id)) return;
  state.pendingCompletions.push(completion);
}

function findSite(
  state: VillageSimState,
  siteId: string
): VillageSiteDefinition | undefined {
  return state.sites.find((site) => site.id === siteId);
}

function findStore(
  state: VillageSimState,
  storeId: string
): VillageStoreState | undefined {
  return villageStoreForSite(state, storeId);
}

function findEdge(
  state: VillageSimState,
  edgeId: string
): VillageGraphEdge | undefined {
  return findVillageEdge(state.graph, edgeId);
}

/**
 * Resident tasks are the single source of site staffing. These helpers
 * derive the current worker instead of mirroring it in `siteStates`.
 */
function siteWorkerId(state: VillageSimState, siteId: string): string | null {
  return villageSiteWorkerId(state, siteId);
}

function hasOtherSiteWorker(
  state: VillageSimState,
  siteId: string,
  residentId: string
): boolean {
  return state.residents.some(
    (resident) =>
      resident.id !== residentId &&
      resident.task.kind === "work" &&
      resident.task.siteId === siteId
  );
}

function residentCapacityFree(resident: VillageResident): number {
  return Math.max(0, roundTime(resident.capacity - cargoTotal(resident.carried)));
}

function residentOutputCapacityFree(
  resident: VillageResident,
  inputs: Cargo
): number {
  const carried = normalizeCargo(resident.carried);
  if (!cargoCovers(inputs, carried)) return residentCapacityFree(resident);
  return Math.max(
    0,
    roundTime(
      resident.capacity - (cargoTotal(carried) - cargoTotal(inputs))
    )
  );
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
  return roundTime(total);
}

function storeAvailableQuantity(
  state: VillageSimState,
  store: VillageStoreState,
  item: string
): number {
  return Math.max(
    0,
    roundTime(cargoGet(store.cargo, item) - committedQuantity(state, store.siteId, item))
  );
}

function storeAvailableCovers(
  state: VillageSimState,
  store: VillageStoreState,
  required: Cargo
): boolean {
  return villageStoreAvailableCovers(state, store, required);
}

function createCommitment(
  state: VillageSimState,
  store: VillageStoreState,
  item: string,
  quantity: number,
  resident: VillageResident,
  purpose: "eat" | "site_input",
  causeId: string | null
): VillageCommitment {
  const sequence = state.nextCommitmentSequence;
  state.nextCommitmentSequence += 1;
  const id = `cmt:${sequence}`;
  const event = emitEvent(state, {
    kind: "commitment_reserved",
    causeId,
    actorId: resident.id,
    siteId: store.siteId,
    nodeId: store.nodeId,
    commitmentId: id,
    cargo: { [item]: quantity },
    summary: `${resident.id} reserves ${quantity} ${item} at ${store.siteId}`,
  });
  const commitment: VillageCommitment = {
    id,
    storeId: store.siteId,
    item,
    quantity,
    residentId: resident.id,
    purpose,
    createdAtSeconds: state.elapsedSeconds,
    causeEventId: event.id,
  };
  state.commitments.push(commitment);
  return commitment;
}

function releaseCommitment(
  state: VillageSimState,
  commitmentId: string,
  causeId: string | null
): VillageEvent | null {
  const index = state.commitments.findIndex((entry) => entry.id === commitmentId);
  if (index < 0) return null;
  const commitment = state.commitments[index]!;
  state.commitments.splice(index, 1);
  const store = findStore(state, commitment.storeId);
  return emitEvent(state, {
    kind: "commitment_released",
    causeId,
    actorId: commitment.residentId,
    siteId: commitment.storeId,
    nodeId: store?.nodeId ?? null,
    commitmentId: commitment.id,
    cargo: { [commitment.item]: commitment.quantity },
    summary: `${commitment.residentId} releases ${commitment.quantity} ${commitment.item} at ${commitment.storeId}`,
  });
}

function fulfillCommitment(
  state: VillageSimState,
  commitmentId: string,
  causeId: string | null
): VillageEvent | null {
  const index = state.commitments.findIndex((entry) => entry.id === commitmentId);
  if (index < 0) return null;
  const commitment = state.commitments[index]!;
  const store = findStore(state, commitment.storeId);
  const resident = state.residents.find((entry) => entry.id === commitment.residentId);
  if (!store || !resident) return null;
  if (cargoGet(store.cargo, commitment.item) + EPSILON < commitment.quantity) {
    return null;
  }
  state.commitments.splice(index, 1);
  store.cargo = cloneCargoRecord(
    cargoSubtract(normalizeCargo(store.cargo), {
      [commitment.item]: commitment.quantity,
    })
  );
  resident.carried = cloneCargoRecord(
    cargoAdd(normalizeCargo(resident.carried), {
      [commitment.item]: commitment.quantity,
    })
  );
  addLedgerCargo(state, "withdrawn", {
    [commitment.item]: commitment.quantity,
  });
  return emitEvent(state, {
    kind: "commitment_fulfilled",
    causeId,
    actorId: resident.id,
    siteId: store.siteId,
    nodeId: store.nodeId,
    commitmentId: commitment.id,
    cargo: { [commitment.item]: commitment.quantity },
    summary: `${resident.id} picks up ${commitment.quantity} ${commitment.item} from ${store.siteId}`,
  });
}

/** Fulfills an ordered pickup list, chaining each event from the previous one. */
function fulfillCommitmentsInOrder(
  state: VillageSimState,
  commitmentIds: readonly string[],
  causeId: string | null
): { ok: boolean; lastEventId: string | null } {
  let lastCause = causeId;
  for (const commitmentId of commitmentIds) {
    const fulfilled = fulfillCommitment(state, commitmentId, lastCause);
    if (!fulfilled) return { ok: false, lastEventId: lastCause };
    lastCause = fulfilled.id;
  }
  return { ok: true, lastEventId: lastCause };
}

function releaseCommitments(
  state: VillageSimState,
  predicate: (commitment: VillageCommitment) => boolean,
  causeId: string | null
): void {
  const ids = state.commitments
    .filter(predicate)
    .map((entry) => entry.id);
  for (const id of ids) releaseCommitment(state, id, causeId);
}

function releaseResidentCommitments(
  state: VillageSimState,
  resident: VillageResident,
  causeId: string | null
): void {
  releaseCommitments(
    state,
    (entry) => entry.residentId === resident.id,
    causeId
  );
}

function taskReferencesCommitment(
  task: VillageResidentTask,
  commitmentId: string
): boolean {
  if (task.kind === "eat") return task.commitmentId === commitmentId;
  if (task.kind === "work") {
    return task.inputCommitmentIds.includes(commitmentId);
  }
  return false;
}

function findCommitment(
  state: VillageSimState,
  commitmentId: string
): VillageCommitment | undefined {
  return state.commitments.find((entry) => entry.id === commitmentId);
}

/**
 * Validates one side of a handoff against the other explicit participant:
 * both tasks must name the same partner, work site, work node and store, and
 * the cargo must still be carried by the producer with room in the receiver.
 */
function handoffPartnerLinked(
  state: VillageSimState,
  producer: VillageResident,
  task: {
    readonly siteId: string;
    readonly workNodeId: string;
    readonly handoffPartnerId: string | null;
    readonly handoffStoreId: string | null;
  }
): VillageResident | null {
  if (!task.handoffPartnerId || !task.handoffStoreId) return null;
  const partner = state.residents.find(
    (entry) => entry.id === task.handoffPartnerId
  );
  if (!partner || partner.task.kind !== "handoff") return null;
  const partnerTask = partner.task;
  if (
    partnerTask.fromResidentId !== producer.id ||
    partnerTask.siteId !== task.siteId ||
    partnerTask.workNodeId !== task.workNodeId ||
    partnerTask.storeId !== task.handoffStoreId
  ) {
    return null;
  }
  return partner;
}

function handoffTaskProblem(
  state: VillageSimState,
  resident: VillageResident,
  task: Extract<VillageResidentTask, { kind: "handoff" }>
): string | null {
  const producer = state.residents.find(
    (entry) => entry.id === task.fromResidentId
  );
  if (!producer) return "handoff_producer_missing";
  const partner = handoffPartnerLinked(state, producer, {
    siteId: task.siteId,
    workNodeId: task.workNodeId,
    handoffPartnerId: resident.id,
    handoffStoreId: task.storeId,
  });
  if (!partner) return "handoff_producer_missing";
  const site = findSite(state, task.siteId);
  if (
    !site ||
    site.rule.type !== "produce" ||
    site.nodeIds[0] !== task.workNodeId
  ) {
    return "site_missing";
  }
  const store = findStore(state, task.storeId);
  if (!store) return "handoff_store_missing";
  if (producer.nodeId !== task.workNodeId) return "handoff_producer_moved";
  if (task.phase === "transferring" && resident.nodeId !== task.workNodeId) {
    return "handoff_helper_moved";
  }
  const load = normalizeCargo(producer.carried);
  if (cargoIsEmpty(load)) return "handoff_load_missing";
  if (residentCapacityFree(resident) + EPSILON < cargoTotal(load)) {
    return "handoff_capacity_missing";
  }
  if (
    !findVillageRoute(
      state.graph,
      task.workNodeId,
      store.nodeId,
      villageRouteOptions(state)
    )
  ) {
    return "handoff_route_lost";
  }
  return null;
}

/**
 * General prerequisite check for a resident's current task. Returns a stable
 * cancel reason when the target, load, claim or required input disappeared.
 * Callers cancel through `clearResidentTask`, which releases every resident
 * commitment, then reconsider from the current node.
 */
function taskPrerequisiteProblem(
  state: VillageSimState,
  resident: VillageResident
): string | null {
  const task = resident.task;
  switch (task.kind) {
    case "idle":
      return null;
    case "deliver": {
      if (!findStore(state, task.storeId)) return "store_missing";
      if (cargoIsEmpty(normalizeCargo(resident.carried))) return "empty_load";
      return null;
    }
    case "eat": {
      const store = findStore(state, task.storeId);
      if (!store) return "store_unavailable";
      const commitment = findCommitment(state, task.commitmentId);
      if (
        !commitment ||
        commitment.residentId !== resident.id ||
        commitment.storeId !== task.storeId ||
        commitment.purpose !== "eat"
      ) {
        return "commitment_missing";
      }
      if (
        cargoGet(store.cargo, commitment.item) + EPSILON <
        commitment.quantity
      ) {
        return "store_unavailable";
      }
      return null;
    }
    case "work": {
      const site = findSite(state, task.siteId);
      const runtime = state.siteStates[task.siteId];
      if (
        !site ||
        !runtime ||
        (site.rule.type !== "produce" && !isOpportunityRule(site.rule))
      ) {
        return "site_missing";
      }
      const rule = site.rule;
      if (isOpportunityRule(rule)) {
        const problem = opportunityWorkProblem(
          state,
          site as VillageOpportunitySite
        );
        if (problem) return problem;
        if (!site.nodeIds.includes(task.workNodeId)) {
          return "work_node_changed";
        }
      } else if (site.nodeIds[0] !== task.workNodeId) {
        return "work_node_changed";
      }
      if (hasOtherSiteWorker(state, site.id, resident.id)) {
        return "worker_conflict";
      }
      if (rule.type === "produce") {
        const waterRule = rule.water;
        const waterLoad = task.waterLoad ?? 0;
        const waterSourceNodeId = task.waterSourceNodeId ?? null;
        if (waterRule !== undefined && !waterRule.irrigated) {
          if (task.phase === "to_water") {
            if (
              !waterSourceNodeId ||
              !waterRule.sourceNodeIds.includes(waterSourceNodeId) ||
              !state.graph.nodes.some((node) => node.id === waterSourceNodeId)
            ) {
              return "water_source_missing";
            }
            if (waterLoad > EPSILON) return "water_load_unexpected";
          } else if (task.phase === "to_site") {
            if (waterLoad <= EPSILON || !waterSourceNodeId) {
              return "water_required";
            }
            if (
              !waterRule.sourceNodeIds.includes(waterSourceNodeId) ||
              !state.graph.nodes.some((node) => node.id === waterSourceNodeId)
            ) {
              return "water_source_missing";
            }
          } else if (waterLoad > EPSILON) {
            return "water_load_unexpected";
          }
        } else if (task.phase === "to_water" || waterLoad > EPSILON) {
          return "water_not_needed";
        }
      }
      if (task.phase === "awaiting_handoff") {
        const partner = handoffPartnerLinked(state, resident, {
          siteId: task.siteId,
          workNodeId: task.workNodeId,
          handoffPartnerId: task.handoffPartnerId,
          handoffStoreId: task.handoffStoreId,
        });
        if (!partner || !task.handoffStoreId) {
          return "handoff_partner_missing";
        }
        if (!findStore(state, task.handoffStoreId)) {
          return "handoff_store_missing";
        }
        const load = normalizeCargo(resident.carried);
        if (cargoIsEmpty(load)) return "handoff_load_missing";
        if (residentCapacityFree(partner) + EPSILON < cargoTotal(load)) {
          return "handoff_capacity_missing";
        }
        return null;
      }
      const requiredInputs = isOpportunityRule(rule)
        ? opportunityInputs(rule)
        : rule.inputs;
      if (task.phase === "to_store_inputs") {
        if (!task.inputStoreId || task.inputCommitmentIds.length === 0) {
          return "input_store_unavailable";
        }
        const inputStore = findStore(state, task.inputStoreId);
        if (!inputStore) return "input_store_unavailable";
        for (const commitmentId of task.inputCommitmentIds) {
          const commitment = findCommitment(state, commitmentId);
          if (
            !commitment ||
            commitment.residentId !== resident.id ||
            commitment.storeId !== inputStore.siteId ||
            commitment.purpose !== "site_input"
          ) {
            return "commitment_missing";
          }
          if (
            cargoGet(inputStore.cargo, commitment.item) + EPSILON <
            commitment.quantity
          ) {
            return "input_unavailable";
          }
        }
      } else if (
        !cargoCovers(requiredInputs, normalizeCargo(resident.carried))
      ) {
        return "missing_inputs";
      }
      return null;
    }
    case "handoff":
      return handoffTaskProblem(state, resident, task);
  }
}

function commitmentIsActive(
  state: VillageSimState,
  commitment: VillageCommitment
): boolean {
  const resident = state.residents.find(
    (entry) => entry.id === commitment.residentId
  );
  if (!resident) return false;
  if (!state.stores.some((store) => store.siteId === commitment.storeId)) {
    return false;
  }
  return taskReferencesCommitment(resident.task, commitment.id);
}

// ---------------------------------------------------------------------------
// Task lifecycle
// ---------------------------------------------------------------------------

function clearResidentTask(
  state: VillageSimState,
  resident: VillageResident,
  causeId: string | null,
  reason: string,
  mode: "canceled" | "completed"
): VillageEvent {
  const previousTask = resident.task;
  resident.travel = null;
  const event = emitEvent(state, {
    kind: mode === "canceled" ? "task_canceled" : "task_completed",
    causeId,
    actorId: resident.id,
    siteId:
      previousTask.kind === "work" || previousTask.kind === "handoff"
        ? previousTask.siteId
        : null,
    nodeId: resident.nodeId,
    summary: `${resident.id} ${mode} ${previousTask.kind} task (${reason})`,
  });
  releaseResidentCommitments(state, resident, event.id);
  resident.task = { kind: "idle", reason };
  resident.pendingCauseEventId = event.id;
  if (mode === "canceled") {
    // Cancelling either explicit participant cancels the other side through
    // the same clear path; the producer keeps its cargo until the one transfer.
    if (previousTask.kind === "handoff") {
      const producer = state.residents.find(
        (entry) => entry.id === previousTask.fromResidentId
      );
      if (
        producer &&
        producer.task.kind === "work" &&
        producer.task.phase === "awaiting_handoff" &&
        producer.task.handoffPartnerId === resident.id
      ) {
        clearResidentTask(
          state,
          producer,
          event.id,
          "handoff_canceled",
          "canceled"
        );
      }
    } else if (
      previousTask.kind === "work" &&
      previousTask.phase === "awaiting_handoff" &&
      previousTask.handoffPartnerId
    ) {
      const partner = state.residents.find(
        (entry) => entry.id === previousTask.handoffPartnerId
      );
      if (
        partner &&
        partner.task.kind === "handoff" &&
        partner.task.fromResidentId === resident.id
      ) {
        clearResidentTask(
          state,
          partner,
          event.id,
          "handoff_canceled",
          "canceled"
        );
      }
    }
  }
  return event;
}

function setIdleReason(
  state: VillageSimState,
  resident: VillageResident,
  reason: string
): void {
  const pending = resident.pendingCauseEventId;
  if (
    resident.task.kind === "idle" &&
    resident.task.reason === reason &&
    pending === null
  ) {
    return;
  }
  emitEvent(state, {
    kind: "resident_idle",
    causeId: pending,
    actorId: resident.id,
    nodeId: resident.nodeId,
    summary: `${resident.id} idle (${reason})`,
  });
  resident.task = { kind: "idle", reason };
  resident.pendingCauseEventId = null;
}

// ---------------------------------------------------------------------------
// Project opportunity demand
// ---------------------------------------------------------------------------

const openEdgeGraphCache = new WeakMap<
  VillageGraph,
  Map<string, VillageGraph>
>();

function graphWithOpenEdge(
  graph: VillageGraph,
  edgeId: string
): VillageGraph | null {
  const edge = findVillageEdge(graph, edgeId);
  if (!edge) return null;
  if (edge.passable) return graph;
  let perGraph = openEdgeGraphCache.get(graph);
  if (!perGraph) {
    perGraph = new Map();
    openEdgeGraphCache.set(graph, perGraph);
  }
  const cached = perGraph.get(edgeId);
  if (cached) return cached;
  const counterfactual: VillageGraph = Object.freeze({
    nodes: graph.nodes,
    edges: Object.freeze(
      graph.edges.map((entry) =>
        entry.id === edgeId
          ? Object.freeze({ ...entry, passable: true })
          : entry
      )
    ),
  });
  perGraph.set(edgeId, counterfactual);
  return counterfactual;
}

function plannedOpportunityEdgeIds(state: VillageSimState): string[] {
  const edgeIds = new Set<string>();
  for (const site of state.sites) {
    if (!isOpportunitySite(site)) continue;
    if (!state.projects[site.id]?.selected) continue;
    const edgeId = opportunityEdgeId(site.rule);
    if (edgeId === null) continue;
    if (!findEdge(state, edgeId)?.passable) {
      edgeIds.add(edgeId);
    }
  }
  for (const completion of state.pendingCompletions) {
    if (completion.kind === "place_change") continue;
    if (!findEdge(state, completion.edgeId)?.passable) {
      edgeIds.add(completion.edgeId);
    }
  }
  return [...edgeIds].sort();
}

/**
 * Current topology plus crossings residents have already committed to build.
 * Revalidating new demand against this planned graph prevents near-equivalent
 * opportunities from duplicating the same useful journey's demand.
 */
function graphWithProjectedEdges(
  state: VillageSimState,
  extraEdgeId?: string
): VillageGraph {
  const edgeIds = plannedOpportunityEdgeIds(state);
  if (extraEdgeId !== undefined && !edgeIds.includes(extraEdgeId)) {
    edgeIds.push(extraEdgeId);
    edgeIds.sort();
  }
  let graph = state.graph;
  for (const edgeId of edgeIds) {
    const next = graphWithOpenEdge(graph, edgeId);
    if (!next) continue;
    graph = next;
  }
  return graph;
}

function projectDemandThresholdForSite(
  state: VillageSimState,
  site: VillageOpportunitySite
): number {
  // Legacy repair sites are pre-selected adapters; only general project
  // opportunities accumulate observed demand.
  return site.rule.type === "repair_edge"
    ? LEGACY_REPAIR_DEMAND_THRESHOLD
    : state.config.projectDemandThreshold;
}

function projectCanObserveDemand(
  state: VillageSimState,
  site: VillageOpportunitySite
): VillageProjectState | null {
  if (
    site.rule.type === "project" &&
    (site.rule.community !== undefined ||
      site.rule.completion.kind !== "open_edge")
  ) {
    return null;
  }
  const project = state.projects[site.id];
  if (!project || project.selected) return null;
  const completion = opportunityCompletion(site.rule);
  const edgeId = completionEdgeId(completion);
  if (edgeId === null) return null;
  const edge = findEdge(state, edgeId);
  if (!edge || edge.passable) return null;
  if (siteHasPendingCompletion(state, site.id, completion)) return null;
  if (siteWorkerId(state, site.id) !== null) return null;
  return project;
}

function recordProjectDemand(
  state: VillageSimState,
  site: VillageOpportunitySite,
  observation: {
    readonly actorId: string;
    readonly nodeId: string;
    readonly causeId: string | null;
    readonly reason: "detour" | "failed_journey";
    readonly targetNodeId?: string | null;
  }
): void {
  const project = projectCanObserveDemand(state, site);
  if (!project) return;
  const completion = opportunityCompletion(site.rule);
  const edgeId = completionEdgeId(completion);
  if (edgeId === null) return;
  const reasonText =
    observation.reason === "detour"
      ? `detour toward ${observation.targetNodeId ?? observation.nodeId}`
      : `blocked useful journey to ${observation.targetNodeId ?? "useful target"}`;
  const demandEvent = emitEvent(state, {
    kind: "project_demand",
    causeId: observation.causeId,
    actorId: observation.actorId,
    siteId: site.id,
    nodeId: observation.nodeId,
    edgeId,
    summary: `${observation.actorId} observed ${reasonText} for ${site.id} (${project.demand + 1})`,
  });
  project.demand += 1;
  project.lastDemandEventId = demandEvent.id;
  const threshold = projectDemandThresholdForSite(state, site);
  const footfallReady =
    site.rule.type !== "project" ||
    projectMinimumFootfallSatisfied(state.landHistory, state, site.rule);
  if (project.demand >= threshold && footfallReady) {
    project.selected = true;
    project.phase = "selected";
    const selected = emitEvent(state, {
      kind: "project_selected",
      causeId: demandEvent.id,
      actorId: observation.actorId,
      siteId: site.id,
      nodeId: observation.nodeId,
      edgeId,
      summary: `${observation.actorId} selected project ${site.id} after ${project.demand} observed useful journeys`,
    });
    project.selectedEventId = selected.id;
    const resident = state.residents.find(
      (entry) => entry.id === observation.actorId
    );
    if (resident && resident.task.kind === "idle") {
      resident.pendingCauseEventId = selected.id;
    }
  }
}

function observeUsefulTravelDemand(
  state: VillageSimState,
  resident: VillageResident,
  targetNodeId: string,
  actualRoute: VillageRoute | null,
  causeId: string | null
): void {
  const plannedGraph = graphWithProjectedEdges(state);
  const routeOptions = villageRouteOptions(state);
  const edgeMultipliers = routeOptions?.edgeMultipliers;
  const baselineRoute = findVillageRoute(
    plannedGraph,
    resident.nodeId,
    targetNodeId,
    routeOptions
  );
  const baselineCost = baselineRoute
    ? villageRouteCost(plannedGraph, baselineRoute, edgeMultipliers)
    : null;
  let best: {
    readonly site: VillageOpportunitySite;
    readonly saving: number;
    readonly routeLength: number;
  } | null = null;
  for (const site of state.sites) {
    if (!isOpportunitySite(site)) continue;
    if (!projectCanObserveDemand(state, site)) continue;
    const completion = opportunityCompletion(site.rule);
    const edgeId = completionEdgeId(completion);
    if (edgeId === null) continue;
    const openGraph = graphWithOpenEdge(plannedGraph, edgeId);
    if (!openGraph) continue;
    const alternative = findVillageRoute(
      openGraph,
      resident.nodeId,
      targetNodeId,
      routeOptions
    );
    if (!alternative) continue;
    const routeCost = villageRouteCost(
      openGraph,
      alternative,
      edgeMultipliers
    );
    let saving: number;
    if (baselineCost !== null) {
      saving = baselineCost - routeCost;
      if (saving <= EPSILON) continue;
    } else {
      if (actualRoute !== null) continue;
      saving = 0;
    }
    if (
      !best ||
      saving > best.saving ||
      (saving === best.saving &&
        (routeCost < best.routeLength ||
          (routeCost === best.routeLength &&
            compareText(site.id, best.site.id) < 0)))
    ) {
      best = {
        site,
        saving,
        routeLength: routeCost,
      };
    }
  }
  if (!best) return;
  recordProjectDemand(state, best.site, {
    actorId: resident.id,
    nodeId: resident.nodeId,
    causeId,
    reason: baselineRoute ? "detour" : "failed_journey",
    targetNodeId,
  });
}

function usefulTargetUnlockedByOpenEdge(
  state: VillageSimState,
  fromNodeId: string,
  baselineGraph: VillageGraph,
  openGraph: VillageGraph
): string | null {
  let bestTargetNodeId: string | null = null;
  let bestRouteLength = 0;
  const routeOptions = villageRouteOptions(state);
  const edgeMultipliers = routeOptions?.edgeMultipliers;
  for (const site of state.sites) {
    if (site.rule.type !== "store" && site.rule.type !== "produce") continue;
    if (
      site.rule.type === "produce" &&
      !villageOutputIsNeeded(state, site.rule.outputs)
    ) {
      continue;
    }
    const target = site.nodeIds[0];
    if (!target) continue;
    if (
      findVillageRoute(baselineGraph, fromNodeId, target, routeOptions) !==
      null
    ) {
      continue;
    }
    const route = findVillageRoute(
      openGraph,
      fromNodeId,
      target,
      routeOptions
    );
    if (!route) continue;
    const routeCost = villageRouteCost(
      openGraph,
      route,
      edgeMultipliers
    );
    if (
      bestTargetNodeId === null ||
      routeCost < bestRouteLength ||
      (routeCost === bestRouteLength &&
        compareText(target, bestTargetNodeId) < 0)
    ) {
      bestTargetNodeId = target;
      bestRouteLength = routeCost;
    }
  }
  return bestTargetNodeId;
}

function observeBlockedUsefulJourneys(
  state: VillageSimState,
  resident: VillageResident,
  causeId: string | null
): void {
  const baselineGraph = graphWithProjectedEdges(state);
  const routeOptions = villageRouteOptions(state);
  const edgeMultipliers = routeOptions?.edgeMultipliers;
  let best: {
    readonly site: VillageOpportunitySite;
    readonly targetNodeId: string;
    readonly routeLength: number;
  } | null = null;
  for (const site of state.sites) {
    if (!isOpportunitySite(site)) continue;
    if (!projectCanObserveDemand(state, site)) continue;
    const completion = opportunityCompletion(site.rule);
    const edgeId = completionEdgeId(completion);
    if (edgeId === null) continue;
    const openGraph = graphWithOpenEdge(baselineGraph, edgeId);
    if (!openGraph) continue;
    const targetNodeId = usefulTargetUnlockedByOpenEdge(
      state,
      resident.nodeId,
      baselineGraph,
      openGraph
    );
    if (!targetNodeId) continue;
    const route = findVillageRoute(
      openGraph,
      resident.nodeId,
      targetNodeId,
      routeOptions
    );
    if (!route) continue;
    const routeCost = villageRouteCost(
      openGraph,
      route,
      edgeMultipliers
    );
    if (
      !best ||
      routeCost < best.routeLength ||
      (routeCost === best.routeLength &&
        compareText(site.id, best.site.id) < 0)
    ) {
      best = {
        site,
        targetNodeId,
        routeLength: routeCost,
      };
    }
  }
  if (!best) return;
  recordProjectDemand(state, best.site, {
    actorId: resident.id,
    nodeId: resident.nodeId,
    causeId,
    reason: "failed_journey",
    targetNodeId: best.targetNodeId,
  });
}

function observeUnreachableDutyTargets(
  state: VillageSimState,
  resident: VillageResident,
  causeId: string | null
): void {
  const baselineGraph = graphWithProjectedEdges(state);
  const routeOptions = villageRouteOptions(state);
  const edgeMultipliers = routeOptions?.edgeMultipliers;
  const best: { target: { targetNodeId: string; routeLength: number } | null } =
    {
      target: null,
    };
  const consider = (openGraph: VillageGraph, targetNodeId: string): void => {
    if (
      findVillageRoute(
        baselineGraph,
        resident.nodeId,
        targetNodeId,
        routeOptions
      ) !== null
    ) {
      return;
    }
    const route = findVillageRoute(
      openGraph,
      resident.nodeId,
      targetNodeId,
      routeOptions
    );
    if (!route) return;
    const routeLength = villageRouteCost(openGraph, route, edgeMultipliers);
    if (
      !best.target ||
      routeLength < best.target.routeLength ||
      (routeLength === best.target.routeLength &&
        compareText(targetNodeId, best.target.targetNodeId) < 0)
    ) {
      best.target = { targetNodeId, routeLength };
    }
  };
  for (const site of state.sites) {
    if (!isOpportunitySite(site)) continue;
    if (!projectCanObserveDemand(state, site)) continue;
    const completion = opportunityCompletion(site.rule);
    const edgeId = completionEdgeId(completion);
    if (edgeId === null) continue;
    const openGraph = graphWithOpenEdge(baselineGraph, edgeId);
    if (!openGraph) continue;
    for (const targetSite of state.sites) {
      if (
        targetSite.rule.type === "produce" &&
        !villageOutputIsNeeded(state, targetSite.rule.outputs)
      ) {
        continue;
      }
      if (
        targetSite.rule.type !== "store" &&
        targetSite.rule.type !== "produce"
      ) {
        continue;
      }
      const targetNodeId = targetSite.nodeIds[0];
      if (!targetNodeId) continue;
      consider(openGraph, targetNodeId);
    }
  }
  if (!best.target) return;
  observeUsefulTravelDemand(
    state,
    resident,
    best.target.targetNodeId,
    null,
    causeId
  );
}

// ---------------------------------------------------------------------------
// Routing and travel
// ---------------------------------------------------------------------------

function travelTo(
  state: VillageSimState,
  resident: VillageResident,
  targetNodeId: string,
  causeId: string | null
): { ok: boolean; arrived: boolean } {
  return beginVillageResidentTravel(
    state,
    resident,
    targetNodeId,
    causeId,
    {
      onTravelStarted: ({ targetNodeId: target, route, causeId: travelCause }) =>
        emitEvent(state, {
          kind: "travel_started",
          causeId: travelCause,
          actorId: resident.id,
          nodeId: target,
          summary: `${resident.id} departs ${resident.nodeId} for ${target} (${route.edgeIds.length} edges)`,
        }).id,
      onUsefulTravelFailed: (target, failedCause) => {
        observeUsefulTravelDemand(
          state,
          resident,
          target,
          null,
          failedCause
        );
      },
      onUsefulTravelStarted: (target, route, causeEventId) => {
        observeUsefulTravelDemand(state, resident, target, route, causeEventId);
      },
    }
  );
}

// ---------------------------------------------------------------------------
// Arrival handling
// ---------------------------------------------------------------------------

function finishSimpleTask(
  state: VillageSimState,
  resident: VillageResident,
  causeId: string | null,
  reason: string,
  mode: "canceled" | "completed"
): void {
  clearResidentTask(state, resident, causeId, reason, mode);
}

function handleWorkArrival(
  state: VillageSimState,
  resident: VillageResident,
  task: VillageWorkTask,
  causeId: string | null
): void {
  const site = findSite(state, task.siteId);
  const runtime = state.siteStates[task.siteId];
  if (
    !site ||
    !runtime ||
    (site.rule.type !== "produce" && !isOpportunityRule(site.rule))
  ) {
    finishSimpleTask(state, resident, causeId, "site_missing", "canceled");
    return;
  }
  const waterRule =
    site.rule.type === "produce" ? site.rule.water : undefined;
  const needsWater =
    waterRule !== undefined && !waterRule.irrigated;

  if (task.phase === "to_store_inputs") {
    if (
      !task.inputStoreId ||
      !findStore(state, task.inputStoreId) ||
      task.inputCommitmentIds.length === 0
    ) {
      finishSimpleTask(state, resident, causeId, "input_store_missing", "canceled");
      return;
    }
    const fulfillment = fulfillCommitmentsInOrder(
      state,
      task.inputCommitmentIds,
      causeId
    );
    if (!fulfillment.ok) {
      finishSimpleTask(state, resident, causeId, "commitment_missing", "canceled");
      return;
    }
    let nextTask: VillageWorkTask = {
      ...task,
      phase: "to_site",
      inputStoreId: null,
      inputCommitmentIds: [],
      waterSourceNodeId: null,
      waterLoad: 0,
    };
    let targetNodeId = task.workNodeId;
    if (needsWater && waterRule) {
      const source = chooseWaterSourceForSite(
        state,
        task.workNodeId,
        waterRule
      );
      if (!source) {
        finishSimpleTask(
          state,
          resident,
          fulfillment.lastEventId,
          "water_source_unavailable",
          "canceled"
        );
        return;
      }
      nextTask = {
        ...nextTask,
        phase: "to_water",
        waterSourceNodeId: source.nodeId,
      };
      targetNodeId = source.nodeId;
    }
    resident.task = nextTask;
    const travel = travelTo(
      state,
      resident,
      targetNodeId,
      fulfillment.lastEventId
    );
    if (!travel.ok) {
      finishSimpleTask(
        state,
        resident,
        fulfillment.lastEventId,
        "route_unavailable",
        "canceled"
      );
      return;
    }
    if (travel.arrived) {
      handleTaskArrival(state, resident, fulfillment.lastEventId);
    }
    return;
  }

  if (task.phase === "to_water") {
    if (!waterRule || !needsWater) {
      finishSimpleTask(state, resident, causeId, "water_not_needed", "canceled");
      return;
    }
    const sourceNodeId = task.waterSourceNodeId ?? null;
    if (
      !sourceNodeId ||
      !waterRule.sourceNodeIds.includes(sourceNodeId)
    ) {
      finishSimpleTask(state, resident, causeId, "water_source_missing", "canceled");
      return;
    }
    if (resident.nodeId !== sourceNodeId) {
      finishSimpleTask(state, resident, causeId, "water_source_missing", "canceled");
      return;
    }
    const collected = emitEvent(state, {
      kind: "water_collected",
      causeId,
      actorId: resident.id,
      siteId: site.id,
      nodeId: sourceNodeId,
      sourceNodeId,
      cargo: { water: VILLAGE_WATER_LOAD },
      summary: `${resident.id} collects ${VILLAGE_WATER_LOAD} water from ${sourceNodeId} for ${site.id}`,
    });
    resident.task = {
      ...task,
      phase: "to_site",
      waterSourceNodeId: sourceNodeId,
      waterLoad: VILLAGE_WATER_LOAD,
    };
    const travel = travelTo(state, resident, task.workNodeId, collected.id);
    if (!travel.ok) {
      finishSimpleTask(state, resident, collected.id, "route_unavailable", "canceled");
      return;
    }
    if (travel.arrived) {
      handleTaskArrival(state, resident, collected.id);
    }
    return;
  }

  // phase === "to_site": water when needed, then begin working at the site.
  if (isOpportunityRule(site.rule)) {
    const problem = opportunityWorkProblem(
      state,
      site as VillageOpportunitySite
    );
    if (problem) {
      finishSimpleTask(state, resident, causeId, problem, "canceled");
      return;
    }
  }
  if (hasOtherSiteWorker(state, site.id, resident.id)) {
    finishSimpleTask(state, resident, causeId, "worker_conflict", "canceled");
    return;
  }
  let workCause = causeId;
  let wateredTask: VillageWorkTask = task;
  const waterLoad = task.waterLoad ?? 0;
  const waterSourceNodeId = task.waterSourceNodeId ?? null;
  if (needsWater && waterRule) {
    if (
      waterLoad <= EPSILON ||
      !waterSourceNodeId ||
      !waterRule.sourceNodeIds.includes(waterSourceNodeId)
    ) {
      finishSimpleTask(state, resident, causeId, "water_required", "canceled");
      return;
    }
    const watered = emitEvent(state, {
      kind: "garden_watered",
      causeId,
      actorId: resident.id,
      siteId: site.id,
      nodeId: task.workNodeId,
      sourceNodeId: waterSourceNodeId,
      cargo: { water: waterLoad },
      summary: `${resident.id} waters ${site.id} with ${waterLoad} water from ${waterSourceNodeId}`,
    });
    recordWateringEvidence(state, {
      residentId: resident.id,
      site,
      sourceNodeId: waterSourceNodeId,
      causeEventId: watered.id,
    });
    wateredTask = {
      ...task,
      waterSourceNodeId: null,
      waterLoad: 0,
    };
    resident.task = wateredTask;
    workCause = watered.id;
  } else if (waterLoad > EPSILON) {
    finishSimpleTask(state, resident, causeId, "water_not_needed", "canceled");
    return;
  }
  const started = emitEvent(state, {
    kind: "work_started",
    causeId: workCause,
    actorId: resident.id,
    siteId: site.id,
    nodeId: task.workNodeId,
    summary: `${resident.id} starts ${site.rule.type} work at ${site.id}`,
  });
  const workingTask: VillageWorkTask = {
    ...wateredTask,
    phase: "working",
    waterSourceNodeId: null,
    waterLoad: 0,
    workEventId: started.id,
  };
  resident.task = workingTask;
}

function handleHandoffArrival(
  state: VillageSimState,
  resident: VillageResident,
  task: Extract<VillageResidentTask, { kind: "handoff" }>,
  causeId: string | null
): void {
  if (task.phase !== "to_site") return;
  const problem = taskPrerequisiteProblem(state, resident);
  if (problem) {
    clearResidentTask(state, resident, causeId, problem, "canceled");
    return;
  }
  const producer = state.residents.find(
    (entry) => entry.id === task.fromResidentId
  )!;
  const started = emitEvent(state, {
    kind: "handoff_started",
    causeId,
    actorId: resident.id,
    counterpartyId: producer.id,
    siteId: task.siteId,
    nodeId: task.workNodeId,
    cargo: normalizeCargo(producer.carried),
    summary: `${resident.id} starts handoff from ${producer.id} at ${task.siteId}`,
  });
  resident.task = {
    ...task,
    phase: "transferring",
    remainingSeconds: state.config.handoffSeconds,
    startedEventId: started.id,
  };
}

function handleTaskArrival(
  state: VillageSimState,
  resident: VillageResident,
  causeId: string | null
): void {
  const task = resident.task;
  switch (task.kind) {
    case "idle":
      return;
    case "handoff":
      handleHandoffArrival(state, resident, task, causeId);
      return;
    case "eat": {
      const commitment = state.commitments.find((entry) => entry.id === task.commitmentId);
      if (!commitment || commitment.residentId !== resident.id) {
        finishSimpleTask(state, resident, causeId, "commitment_missing", "canceled");
        return;
      }
      const fulfilled = fulfillCommitment(state, task.commitmentId, causeId);
      if (!fulfilled) {
        finishSimpleTask(state, resident, causeId, "store_unavailable", "canceled");
        return;
      }
      const carried = normalizeCargo(resident.carried);
      if (cargoGet(carried, VILLAGE_FOOD_ITEM) + EPSILON < MEAL_QUANTITY) {
        finishSimpleTask(state, resident, fulfilled.id, "meal_missing", "canceled");
        return;
      }
      resident.carried = cloneCargoRecord(
        cargoSubtract(carried, { [VILLAGE_FOOD_ITEM]: MEAL_QUANTITY })
      );
      subtractCarriedLots(resident, {
        [VILLAGE_FOOD_ITEM]: MEAL_QUANTITY,
      });
      addLedgerCargo(state, "consumed", { [VILLAGE_FOOD_ITEM]: MEAL_QUANTITY });
      resident.hunger = Math.max(0, roundTime(resident.hunger - HUNGER_PER_MEAL));
      resident.hungerEventId = null;
      const ate = emitEvent(state, {
        kind: "resident_ate",
        causeId: fulfilled.id,
        actorId: resident.id,
        nodeId: resident.nodeId,
        cargo: { [VILLAGE_FOOD_ITEM]: MEAL_QUANTITY },
        summary: `${resident.id} eats ${MEAL_QUANTITY} ${VILLAGE_FOOD_ITEM}`,
      });
      applyVillageActionEffects(state, resident, "eat", task.storeId);
      clearResidentTask(state, resident, ate.id, "ate", "completed");
      return;
    }
    case "deliver": {
      const store = findStore(state, task.storeId);
      if (!store) {
        finishSimpleTask(state, resident, causeId, "store_missing", "canceled");
        return;
      }
      const carried = normalizeCargo(resident.carried);
      if (cargoIsEmpty(carried)) {
        finishSimpleTask(state, resident, causeId, "empty_load", "canceled");
        return;
      }
      const currentStore = normalizeCargo(store.cargo);
      const deliveryLots = resident.carriedLots.map((lot) => ({
        siteId: lot.siteId,
        cargo: cloneCargoRecord(lot.cargo),
      }));
      store.cargo = cloneCargoRecord(cargoAdd(currentStore, carried));
      resident.carried = {};
      resident.carriedLots = [];
      addLedgerCargo(state, "delivered", carried);
      const delivered = emitEvent(state, {
        kind: "cargo_delivered",
        causeId,
        actorId: resident.id,
        siteId: store.siteId,
        nodeId: store.nodeId,
        cargo: carried,
        summary: `${resident.id} delivers ${cargoTotal(carried)} cargo to ${store.siteId}`,
      });
      if (deliveryLots.length > 0) {
        recordDeliveryHaulEvidence(state, {
          residentId: resident.id,
          store,
          lots: deliveryLots,
          causeEventId: delivered.id,
        });
      }
      applyVillageActionEffects(state, resident, "deliver", task.storeId);
      clearResidentTask(state, resident, delivered.id, "delivered", "completed");
      return;
    }
    case "work":
      handleWorkArrival(state, resident, task, causeId);
      return;
  }
}

// ---------------------------------------------------------------------------
// Hunger and eating
// ---------------------------------------------------------------------------

function advanceHunger(
  state: VillageSimState,
  resident: VillageResident,
  dt: number
): void {
  if (state.config.hungerPerSecond > 0) {
    resident.hunger = Math.min(
      1,
      roundTime(resident.hunger + state.config.hungerPerSecond * dt)
    );
  }
  if (
    resident.hunger + EPSILON >= state.config.hungerSeekThreshold &&
    resident.hungerEventId === null
  ) {
    const hungry = emitEvent(state, {
      kind: "resident_hungry",
      actorId: resident.id,
      nodeId: resident.nodeId,
      summary: `${resident.id} becomes hungry (${resident.hunger})`,
    });
    resident.hungerEventId = hungry.id;
  }
}

function nodeCanReachAnyStore(state: VillageSimState, nodeId: string): boolean {
  return state.stores.some(
    (store) => findVillageRoute(state.graph, nodeId, store.nodeId) !== null
  );
}

function startEatTask(
  state: VillageSimState,
  resident: VillageResident,
  store: VillageStoreState
): void {
  let causeBase = resident.pendingCauseEventId ?? resident.hungerEventId;
  if (resident.task.kind !== "idle") {
    const canceled = clearResidentTask(
      state,
      resident,
      resident.hungerEventId,
      "seeking_food",
      "canceled"
    );
    causeBase = canceled.id;
  }
  const seeking = emitEvent(state, {
    kind: "resident_seeking_food",
    causeId: causeBase,
    actorId: resident.id,
    siteId: store.siteId,
    nodeId: store.nodeId,
    cargo: { [VILLAGE_FOOD_ITEM]: MEAL_QUANTITY },
    summary: `${resident.id} seeks ${MEAL_QUANTITY} ${VILLAGE_FOOD_ITEM} at ${store.siteId}`,
  });
  const commitment = createCommitment(
    state,
    store,
    VILLAGE_FOOD_ITEM,
    MEAL_QUANTITY,
    resident,
    "eat",
    seeking.id
  );
  resident.pendingCauseEventId = null;
  resident.task = {
    kind: "eat",
    storeId: store.siteId,
    commitmentId: commitment.id,
    phase: "to_store",
  };
  const travel = travelTo(state, resident, store.nodeId, seeking.id);
  if (!travel.ok) {
    finishSimpleTask(state, resident, seeking.id, "route_unavailable", "canceled");
    return;
  }
  if (travel.arrived) handleTaskArrival(state, resident, seeking.id);
}

function handleHunger(
  state: VillageSimState,
  resident: VillageResident,
  allowSearch: boolean
): void {
  if (resident.hunger + EPSILON < state.config.hungerSeekThreshold) return;

  // A carried meal resolves hunger immediately, then frees any store claim.
  if (
    cargoGet(resident.carried, VILLAGE_FOOD_ITEM) + EPSILON >= MEAL_QUANTITY
  ) {
    resident.carried = cloneCargoRecord(
      cargoSubtract(normalizeCargo(resident.carried), {
        [VILLAGE_FOOD_ITEM]: MEAL_QUANTITY,
      })
    );
    subtractCarriedLots(resident, {
      [VILLAGE_FOOD_ITEM]: MEAL_QUANTITY,
    });
    addLedgerCargo(state, "consumed", { [VILLAGE_FOOD_ITEM]: MEAL_QUANTITY });
    resident.hunger = Math.max(0, roundTime(resident.hunger - HUNGER_PER_MEAL));
    const hungerEventId = resident.hungerEventId;
    resident.hungerEventId = null;
    const ate = emitEvent(state, {
      kind: "resident_ate",
      causeId: hungerEventId,
      actorId: resident.id,
      nodeId: resident.nodeId,
      cargo: { [VILLAGE_FOOD_ITEM]: MEAL_QUANTITY },
      summary: `${resident.id} eats carried ${VILLAGE_FOOD_ITEM}`,
    });
    for (const site of state.sites) {
      if (site.rule.type !== "store") continue;
      const store = findStore(state, site.id);
      if (store && store.nodeId === resident.nodeId) {
        applyVillageActionEffects(state, resident, "eat", site.id);
        break;
      }
    }
    if (resident.task.kind === "eat") {
      clearResidentTask(state, resident, ate.id, "ate_carried", "canceled");
    }
    return;
  }

  if (resident.task.kind === "eat") return;
  if (residentCapacityFree(resident) + EPSILON < MEAL_QUANTITY) {
    if (resident.task.kind === "idle") {
      setIdleReason(state, resident, "capacity_full");
    }
    return;
  }
  if (!allowSearch) return;
  const store = findBestStore(state, resident, {
    [VILLAGE_FOOD_ITEM]: MEAL_QUANTITY,
  })?.store;
  if (!store) {
    if (resident.task.kind === "idle") {
      setIdleReason(state, resident, "no_food_available");
    }
    return;
  }
  recordHungerEatDecision(state, resident, store.siteId);
  startEatTask(state, resident, store);
}

function startWorkTask(
  state: VillageSimState,
  resident: VillageResident,
  options: {
    site: VillageSiteDefinition;
    rule:
      | VillageProduceRule
      | VillageRepairEdgeRule
      | VillageProjectRule;
    workNodeId: string;
    inputStore: VillageStoreState | null;
    inputs: Cargo;
  }
): void {
  const runtime = state.siteStates[options.site.id];
  if (!runtime || siteWorkerId(state, options.site.id) !== null) return;
  const pendingCause = resident.pendingCauseEventId;
  const assigned = emitEvent(state, {
    kind: "task_assigned",
    causeId: pendingCause,
    actorId: resident.id,
    siteId: options.site.id,
    nodeId: options.workNodeId,
    cargo: options.rule.type === "produce" ? options.rule.outputs : options.inputs,
    summary: `${resident.id} assigned ${options.site.id} (${options.rule.type})`,
  });
  resident.pendingCauseEventId = null;

  const commitmentIds: string[] = [];
  if (!cargoIsEmpty(options.inputs) && options.inputStore) {
    const inputs = normalizeCargo(options.inputs);
    for (const [item, quantity] of Object.entries(inputs)) {
      const commitment = createCommitment(
        state,
        options.inputStore,
        item,
        quantity,
        resident,
        "site_input",
        assigned.id
      );
      commitmentIds.push(commitment.id);
    }
  }
  const waterRule =
    options.rule.type === "produce" ? options.rule.water : undefined;
  const needsWater =
    waterRule !== undefined && !waterRule.irrigated;
  let phase: VillageWorkTask["phase"] = commitmentIds.length > 0
    ? "to_store_inputs"
    : "to_site";
  let waterSourceNodeId: string | null = null;
  if (commitmentIds.length === 0 && needsWater && waterRule) {
    const source = chooseWaterSourceForSite(
      state,
      options.workNodeId,
      waterRule
    );
    if (!source) {
      finishSimpleTask(state, resident, assigned.id, "water_source_unavailable", "canceled");
      return;
    }
    phase = "to_water";
    waterSourceNodeId = source.nodeId;
  }
  const task: VillageWorkTask = {
    kind: "work",
    siteId: options.site.id,
    workNodeId: options.workNodeId,
    phase,
    inputStoreId: commitmentIds.length > 0 ? options.inputStore?.siteId ?? null : null,
    inputCommitmentIds: commitmentIds,
    handoffPartnerId: null,
    handoffStoreId: null,
    waterSourceNodeId,
    waterLoad: 0,
    assignedEventId: assigned.id,
    workEventId: null,
  };
  resident.task = task;
  const targetNodeId =
    task.phase === "to_store_inputs" && options.inputStore
      ? options.inputStore.nodeId
      : task.phase === "to_water" && task.waterSourceNodeId
        ? task.waterSourceNodeId
        : options.workNodeId;
  const travel = travelTo(state, resident, targetNodeId, assigned.id);
  if (!travel.ok) {
    finishSimpleTask(state, resident, assigned.id, "route_unavailable", "canceled");
    return;
  }
  if (travel.arrived) handleTaskArrival(state, resident, assigned.id);
}

function startDeliverTask(
  state: VillageSimState,
  resident: VillageResident,
  store: VillageStoreState
): void {
  if (cargoIsEmpty(normalizeCargo(resident.carried))) {
    setIdleReason(state, resident, "empty_load");
    ensureIdleRest(state, resident);
    return;
  }
  const pendingCause = resident.pendingCauseEventId;
  const assigned = emitEvent(state, {
    kind: "task_assigned",
    causeId: pendingCause,
    actorId: resident.id,
    siteId: store.siteId,
    nodeId: store.nodeId,
    cargo: normalizeCargo(resident.carried),
    summary: `${resident.id} assigned delivery to ${store.siteId}`,
  });
  resident.pendingCauseEventId = null;
  resident.task = { kind: "deliver", storeId: store.siteId, phase: "to_store" };
  const travel = travelTo(state, resident, store.nodeId, assigned.id);
  if (!travel.ok) {
    finishSimpleTask(state, resident, assigned.id, "route_unavailable", "canceled");
    return;
  }
  if (travel.arrived) handleTaskArrival(state, resident, assigned.id);
}

function stayPutForUnreachableIdle(
  state: VillageSimState,
  resident: VillageResident,
  homeNodeId: string
): boolean {
  if (hasReachableDutyForResident(state, resident)) {
    resident.travel = null;
    return true;
  }
  if (hasReachableDutyFromHome(state, resident, homeNodeId)) {
    return false;
  }
  resident.travel = null;
  return true;
}

interface ServicedGraphCacheEntry {
  readonly signature: string;
  readonly nodes: ReadonlySet<string>;
}

const servicedGraphCache = new WeakMap<VillageGraph, ServicedGraphCacheEntry>();

/**
 * Nodes in connected components that contain a source of food or work
 * (a store or produce site). Components without one cannot sustain a
 * resident, so a resident stranded there leaves for the nearest serviced
 * component instead of idling in an enclosed pocket forever.
 */
function servicedNodeIds(
  graph: VillageGraph,
  sites: readonly VillageSiteDefinition[]
): ReadonlySet<string> {
  let signature = "";
  for (const site of sites) {
    if (site.rule.type !== "store" && site.rule.type !== "produce") continue;
    signature += `${site.id}:${site.nodeIds.join(",")}|`;
  }
  const cached = servicedGraphCache.get(graph);
  if (cached && cached.signature === signature) return cached.nodes;

  const serviced = new Set<string>();
  if (signature.length === 0) {
    servicedGraphCache.set(graph, { signature, nodes: serviced });
    return serviced;
  }
  const adjacency = new Map<string, string[]>();
  for (const node of graph.nodes) adjacency.set(node.id, []);
  for (const edge of graph.edges) {
    if (!edge.passable) continue;
    const from = adjacency.get(edge.from);
    const to = adjacency.get(edge.to);
    if (!from || !to) continue;
    from.push(edge.to);
    to.push(edge.from);
  }
  const queue: string[] = [];
  for (const site of sites) {
    if (site.rule.type !== "store" && site.rule.type !== "produce") continue;
    for (const nodeId of site.nodeIds) {
      if (!adjacency.has(nodeId) || serviced.has(nodeId)) continue;
      serviced.add(nodeId);
      queue.push(nodeId);
    }
  }
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head]!;
    for (const next of adjacency.get(current) ?? []) {
      if (serviced.has(next)) continue;
      serviced.add(next);
      queue.push(next);
    }
  }
  servicedGraphCache.set(graph, { signature, nodes: serviced });
  return serviced;
}

function nearestServicedNode(
  state: VillageSimState,
  resident: VillageResident,
  serviced: ReadonlySet<string>,
  previousGraph?: VillageGraph
): string | null {
  if (serviced.size === 0) return null;
  if (
    resident.homeNodeId !== resident.nodeId &&
    serviced.has(resident.homeNodeId)
  ) {
    return resident.homeNodeId;
  }
  if (previousGraph && previousGraph !== state.graph) {
    const adjacency = new Map<string, string[]>();
    for (const node of previousGraph.nodes) adjacency.set(node.id, []);
    for (const edge of previousGraph.edges) {
      if (!edge.passable) continue;
      const from = adjacency.get(edge.from);
      const to = adjacency.get(edge.to);
      if (!from || !to) continue;
      from.push(edge.to);
      to.push(edge.from);
    }
    if (adjacency.has(resident.nodeId)) {
      const seen = new Set<string>([resident.nodeId]);
      let frontier = [resident.nodeId];
      while (frontier.length > 0) {
        const matches: string[] = [];
        const next: string[] = [];
        for (const current of frontier) {
          for (const neighbor of adjacency.get(current) ?? []) {
            if (seen.has(neighbor)) continue;
            seen.add(neighbor);
            if (serviced.has(neighbor)) matches.push(neighbor);
            else next.push(neighbor);
          }
        }
        if (matches.length > 0) {
          matches.sort(compareText);
          return matches[0]!;
        }
        frontier = next;
      }
    }
  }
  const storeNode = state.stores
    .map((store) => store.nodeId)
    .filter((nodeId) => serviced.has(nodeId))
    .sort(compareText)[0];
  if (storeNode) return storeNode;
  const produceNode = state.sites
    .filter((site) => site.rule.type === "produce")
    .flatMap((site) => site.nodeIds)
    .filter((nodeId) => serviced.has(nodeId))
    .sort(compareText)[0];
  if (produceNode) return produceNode;
  return [...serviced].sort(compareText)[0] ?? null;
}

function leaveUnservicedComponent(
  state: VillageSimState,
  resident: VillageResident,
  serviced: ReadonlySet<string>,
  causeEventId: string | null,
  previousGraph?: VillageGraph
): boolean {
  const current = resident.nodeId;
  if (serviced.has(current) || serviced.size === 0) return false;
  const target = nearestServicedNode(state, resident, serviced, previousGraph);
  if (!target || target === current) return false;
  resident.nodeId = target;
  if (!serviced.has(resident.homeNodeId)) resident.homeNodeId = target;
  resident.travel = null;
  const relocated = emitEvent(state, {
    kind: "resident_relocated",
    causeId: causeEventId,
    actorId: resident.id,
    nodeId: target,
    summary: `${resident.id} left enclosed node ${current} for ${target}`,
  });
  if (resident.task.kind !== "idle") {
    clearResidentTask(state, resident, relocated.id, "enclosed", "canceled");
  } else {
    resident.pendingCauseEventId = relocated.id;
  }
  return true;
}

/**
 * True when every walkable cell outside a resident's new component that used
 * to border it has been removed from the graph (built on, flooded, or turned
 * into cliff), rather than merely having a route or crossing closed between
 * cells that still exist. Intentional cuts stay as route loss/waiting; a cell
 * sealed off by new structures is an enclosure.
 */
function componentSealedByNodeRemoval(
  previousGraph: VillageGraph,
  nextGraph: VillageGraph,
  startNodeId: string
): boolean {
  const nextNodeIds = new Set(nextGraph.nodes.map((node) => node.id));
  if (!nextNodeIds.has(startNodeId)) return false;
  const component = new Set(villageReachableNodes(nextGraph, startNodeId));
  let hadBoundary = false;
  for (const edge of previousGraph.edges) {
    if (!edge.passable) continue;
    const fromIn = component.has(edge.from);
    const toIn = component.has(edge.to);
    if (fromIn === toIn) continue;
    hadBoundary = true;
    const outsideNode = fromIn ? edge.to : edge.from;
    if (nextNodeIds.has(outsideNode)) return false;
  }
  return hadBoundary;
}

function idleReasonWhenNoTask(state: VillageSimState, resident: VillageResident): string {
  const reachable = villageReachableNodes(state.graph, resident.nodeId);
  if (reachable.length === 0) return "no_reachable_nodes";
  const stores = state.stores.filter((store) =>
    reachable.includes(store.nodeId)
  );
  if (stores.length === 0) return "no_reachable_store";
  for (const site of state.sites) {
    if (!isOpportunitySite(site)) continue;
    const project = state.projects[site.id];
    if (!project || !project.selected) continue;
    const runtime = state.siteStates[site.id];
    if (!runtime || siteWorkerId(state, site.id) !== null) continue;
    const completion = opportunityCompletion(site.rule);
    const edgeId = completionEdgeId(completion);
    if (edgeId !== null) {
      const edge = findEdge(state, edgeId);
      if (!edge || edge.passable) continue;
    } else if (opportunityWorkProblem(state, site) !== null) {
      continue;
    }
    if (site.nodeIds.some((nodeId) => reachable.includes(nodeId))) {
      return site.rule.type === "repair_edge"
        ? "waiting_for_repair_inputs"
        : "waiting_for_project_inputs";
    }
  }
  for (const site of state.sites) {
    if (site.rule.type !== "produce") continue;
    const water = site.rule.water;
    if (!water || water.irrigated) continue;
    const workNodeId = site.nodeIds[0];
    if (!workNodeId || !reachable.includes(workNodeId)) continue;
    if (!chooseWaterSourceForSite(state, workNodeId, water)) {
      return "no_reachable_water";
    }
  }
  const anyDemand =
    villageSettlementLaborPressure(state) ||
    Object.entries(state.config.targetStock).some(([item, target]) => {
      if (target <= 0) return false;
      let stored = 0;
      for (const store of state.stores) stored += cargoGet(store.cargo, item);
      return stored + EPSILON < target;
    });
  return anyDemand ? "no_reachable_work" : "store_satisfied";
}

/**
 * Idle residents rest at their existing home when it is reachable. If the
 * home node is gone or cut off, they stay at their current valid node as a
 * deliberate fallback instead of wandering or queuing at an entrance that has
 * no service or claim. Rest travel uses the ordinary edge clock and emits the
 * normal travel events.
 */
function ensureIdleRest(
  state: VillageSimState,
  resident: VillageResident
): void {
  if (resident.task.kind !== "idle") return;
  if (resident.emergentAction) return;
  if (
    resident.task.reason === "warming" ||
    resident.task.reason === "socializing" ||
    resident.task.reason === "exploring"
  ) {
    return;
  }
  if (villageReactionInterruptsTask(resident.reaction)) return;
  const homeNodeId = resident.homeNodeId;
  if (UNREACHABLE_IDLE_REASONS.has(resident.task.reason)) {
    if (
      resident.task.reason !== "no_reachable_store" ||
      findBestStore(state, resident) === null
    ) {
      if (stayPutForUnreachableIdle(state, resident, homeNodeId)) return;
    }
  }
  if (
    resident.task.reason === "store_satisfied" &&
    villageSettlementLaborPressure(state)
  ) {
    return;
  }
  if (resident.nodeId === homeNodeId) {
    resident.travel = null;
    return;
  }
  if (resident.travel) {
    if (resident.travel.targetNodeId === homeNodeId) return;
    resident.travel = null;
  }
  const route = findVillageRoute(
    state.graph,
    resident.nodeId,
    homeNodeId,
    villageRouteOptions(state)
  );
  if (!route) return;
  travelTo(state, resident, homeNodeId, resident.lastEventId);
}

const villageIdleTaskKernel: VillageIdleTaskKernel = {
  observeBlockedUsefulJourneys,
  observeUnreachableDutyTargets,
  findCarriedProjectCandidate,
  findBestStore: (state, resident) => {
    const found = findBestStore(state, resident);
    return found ? { store: found.store } : null;
  },
  findProjectCandidate,
  findProductionCandidate,
  findStore: (state, siteId) => findStore(state, siteId) ?? null,
  storeAvailableCovers,
  residentCapacityFree,
  idleReasonWhenNoTask,
  setIdleReason,
  ensureIdleRest,
  startWorkTask,
  startDeliverTask,
  startEatTask,
  travelTo,
  mealNeeds: () => ({ [VILLAGE_FOOD_ITEM]: MEAL_QUANTITY }),
};

function selectTask(state: VillageSimState, resident: VillageResident): void {
  assignIdleResidentTask(state, resident, villageIdleTaskKernel);
}

// ---------------------------------------------------------------------------
// Travel and work stepping
// ---------------------------------------------------------------------------

function advanceTravel(
  state: VillageSimState,
  resident: VillageResident,
  dt: number
): void {
  let remaining = dt;
  let guard = 0;
  while (remaining > EPSILON && guard < 1000) {
    guard += 1;
    const travel = resident.travel;
    if (!travel) return;
    if (travel.path.length === 0) {
      resident.travel = null;
      return;
    }
    if (remaining + EPSILON < travel.legRemainingSeconds) {
      travel.legRemainingSeconds = roundTime(travel.legRemainingSeconds - remaining);
      return;
    }
    remaining -= travel.legRemainingSeconds;
    travel.legRemainingSeconds = 0;
    const nextNode = travel.path.shift()!;
    const completedEdgeId = travel.edgeIds.shift();
    resident.nodeId = nextNode;
    if (completedEdgeId !== undefined && state.landHistory) {
      state.landHistory = recordLandFootfall(
        state.landHistory,
        landHistoryContext(state),
        completedEdgeId
      );
    }
    if (travel.path.length === 0) {
      resident.travel = null;
      const arrived = emitEvent(state, {
        kind: "travel_arrived",
        causeId: travel.startedEventId,
        actorId: resident.id,
        nodeId: resident.nodeId,
        summary: `${resident.id} arrives at ${resident.nodeId}`,
      });
      handleTaskArrival(state, resident, arrived.id);
      return;
    }
    travel.legRemainingSeconds = villageEdgeDuration(state, travel.edgeIds[0]!);
    if (remaining <= EPSILON) return;
  }
}

interface VillageHandoffPlan {
  readonly partner: VillageResident;
  readonly store: VillageStoreState;
  readonly coordinationSeconds: number;
  readonly soloResumeSeconds: number;
}

/**
 * Compares the producer's solo plan with a shared handoff plan. Solo means
 * carrying the batch to the nearest store and returning to the site before the
 * next batch can start. Shared means waiting for one idle partner to reach the
 * site and finish the on-site transfer. Cooperation is chosen only when a
 * reachable, empty-handed partner with room for the load beats the solo round
 * trip after counting both the partner's walk and the handoff time.
 */
function findHandoffPlan(
  state: VillageSimState,
  producer: VillageResident,
  workNodeId: string,
  load: Cargo
): VillageHandoffPlan | null {
  const storeRoute = findBestStore(state, producer);
  if (!storeRoute) return null;
  const routeOptions = villageRouteOptions(state);
  const edgeMultipliers = routeOptions?.edgeMultipliers;
  const soloResumeSeconds =
    2 *
    villageRouteCost(state.graph, storeRoute.route, edgeMultipliers) *
    state.config.edgeTravelSeconds;
  if (soloResumeSeconds <= EPSILON) return null;
  const loadTotal = cargoTotal(load);
  let best: VillageHandoffPlan | null = null;
  for (const partner of state.residents) {
    if (partner.id === producer.id) continue;
    if (partner.id === state.population?.pending?.id) continue;
    if (partner.task.kind !== "idle" || partner.travel !== null) continue;
    if (!cargoIsEmpty(normalizeCargo(partner.carried))) continue;
    if (partner.capacity + EPSILON < loadTotal) continue;
    const route = findVillageRoute(
      state.graph,
      partner.nodeId,
      workNodeId,
      routeOptions
    );
    if (!route) continue;
    const coordinationSeconds =
      villageRouteCost(state.graph, route, edgeMultipliers) *
        state.config.edgeTravelSeconds +
      state.config.handoffSeconds;
    if (coordinationSeconds + EPSILON >= soloResumeSeconds) continue;
    if (
      !best ||
      coordinationSeconds < best.coordinationSeconds - EPSILON ||
      (Math.abs(coordinationSeconds - best.coordinationSeconds) <= EPSILON &&
        compareText(partner.id, best.partner.id) < 0)
    ) {
      best = {
        partner,
        store: storeRoute.store,
        coordinationSeconds,
        soloResumeSeconds,
      };
    }
  }
  return best;
}

function tryStartHandoffAfterBatch(
  state: VillageSimState,
  resident: VillageResident,
  causeId: string | null
): boolean {
  if (resident.task.kind !== "work" || resident.task.phase !== "working") {
    return false;
  }
  const site = findSite(state, resident.task.siteId);
  if (!site || site.rule.type !== "produce") return false;
  if (!cargoIsEmpty(site.rule.inputs)) return false;
  if (site.nodeIds[0] !== resident.task.workNodeId) return false;
  if (resident.nodeId !== resident.task.workNodeId) return false;
  if (hasOtherSiteWorker(state, site.id, resident.id)) return false;
  if (!villageOutputIsNeeded(state, site.rule.outputs)) return false;
  const load = normalizeCargo(resident.carried);
  if (cargoIsEmpty(load)) return false;
  const plan = findHandoffPlan(state, resident, resident.task.workNodeId, load);
  if (!plan) return false;
  const { partner, store } = plan;
  const workNodeId = resident.task.workNodeId;
  const offered = emitEvent(state, {
    kind: "handoff_offered",
    causeId,
    actorId: resident.id,
    counterpartyId: partner.id,
    siteId: site.id,
    nodeId: workNodeId,
    cargo: load,
    summary: `${resident.id} offers ${cargoTotal(load)} cargo to ${partner.id} at ${site.id} for ${store.siteId}`,
  });
  resident.task = {
    ...resident.task,
    phase: "awaiting_handoff",
    handoffPartnerId: partner.id,
    handoffStoreId: store.siteId,
  };
  resident.pendingCauseEventId = null;
  partner.pendingCauseEventId = null;
  const assigned = emitEvent(state, {
    kind: "task_assigned",
    causeId: offered.id,
    actorId: partner.id,
    counterpartyId: resident.id,
    siteId: site.id,
    nodeId: workNodeId,
    cargo: load,
    summary: `${partner.id} assigned handoff from ${resident.id} at ${site.id} to ${store.siteId}`,
  });
  partner.task = {
    kind: "handoff",
    fromResidentId: resident.id,
    siteId: site.id,
    workNodeId,
    storeId: store.siteId,
    phase: "to_site",
    remainingSeconds: 0,
    assignedEventId: assigned.id,
    startedEventId: null,
  };
  const travel = travelTo(state, partner, workNodeId, assigned.id);
  if (!travel.ok) {
    clearResidentTask(state, partner, assigned.id, "route_unavailable", "canceled");
    return true;
  }
  if (travel.arrived) {
    handleTaskArrival(state, partner, assigned.id);
  }
  return true;
}

function finishProductionTaskLoadFull(
  state: VillageSimState,
  resident: VillageResident,
  causeId: string | null
): void {
  if (tryStartHandoffAfterBatch(state, resident, causeId)) return;
  clearResidentTask(state, resident, causeId, "load_full", "completed");
}

function resumeProducerWorkAfterHandoff(
  state: VillageSimState,
  producer: VillageResident,
  completedId: string
): void {
  if (producer.task.kind !== "work" || producer.task.phase !== "awaiting_handoff") {
    return;
  }
  const task = producer.task;
  const site = findSite(state, task.siteId);
  if (
    !site ||
    site.rule.type !== "produce" ||
    site.nodeIds[0] !== task.workNodeId ||
    hasOtherSiteWorker(state, site.id, producer.id) ||
    !villageOutputIsNeeded(state, site.rule.outputs)
  ) {
    clearResidentTask(state, producer, completedId, "handed_off", "completed");
    return;
  }
  const resumed = emitEvent(state, {
    kind: "work_started",
    causeId: completedId,
    actorId: producer.id,
    siteId: site.id,
    nodeId: task.workNodeId,
    summary: `${producer.id} resumes ${site.rule.type} work at ${site.id} after handoff`,
  });
  producer.task = {
    ...task,
    phase: "working",
    handoffPartnerId: null,
    handoffStoreId: null,
    workEventId: resumed.id,
  };
  producer.pendingCauseEventId = null;
}

function advanceHandoff(
  state: VillageSimState,
  resident: VillageResident,
  dt: number
): void {
  const task = resident.task;
  if (task.kind !== "handoff" || task.phase !== "transferring") return;
  const remaining = roundTime(task.remainingSeconds - dt);
  if (remaining > EPSILON) {
    resident.task = { ...task, remainingSeconds: remaining };
    return;
  }
  const problem = taskPrerequisiteProblem(state, resident);
  if (problem) {
    clearResidentTask(state, resident, resident.lastEventId, problem, "canceled");
    return;
  }
  const producer = state.residents.find(
    (entry) => entry.id === task.fromResidentId
  );
  const store = findStore(state, task.storeId);
  if (!producer || !store) {
    clearResidentTask(
      state,
      resident,
      resident.lastEventId,
      "handoff_producer_missing",
      "canceled"
    );
    return;
  }
  const transferred = normalizeCargo(producer.carried);
  if (
    cargoIsEmpty(transferred) ||
    residentCapacityFree(resident) + EPSILON < cargoTotal(transferred)
  ) {
    clearResidentTask(
      state,
      resident,
      resident.lastEventId,
      "handoff_load_missing",
      "canceled"
    );
    return;
  }
  const transferredLots = producer.carriedLots.map((lot) => ({
    siteId: lot.siteId,
    cargo: cloneCargoRecord(lot.cargo),
  }));
  producer.carried = {};
  producer.carriedLots = [];
  resident.carried = cloneCargoRecord(
    cargoAdd(normalizeCargo(resident.carried), transferred)
  );
  mergeCarriedLots(resident, transferredLots);
  const completed = emitEvent(state, {
    kind: "handoff_completed",
    causeId: task.startedEventId ?? task.assignedEventId,
    actorId: resident.id,
    counterpartyId: producer.id,
    siteId: task.siteId,
    nodeId: task.workNodeId,
    cargo: transferred,
    summary: `${resident.id} takes ${cargoTotal(transferred)} cargo from ${producer.id} at ${task.siteId} for ${store.siteId}`,
  });
  resumeProducerWorkAfterHandoff(state, producer, completed.id);
  clearResidentTask(state, resident, completed.id, "handed_off", "completed");
  handleVillageHandoffCompleted(
    state,
    resident,
    producer,
    task.workNodeId,
    completed.id
  );
  startDeliverTask(state, resident, store);
}

function advanceWork(
  state: VillageSimState,
  resident: VillageResident,
  dt: number
): void {
  const task = resident.task;
  if (task.kind !== "work" || task.phase !== "working") return;
  const site = findSite(state, task.siteId);
  const runtime = state.siteStates[task.siteId];
  if (
    !site ||
    !runtime ||
    (site.rule.type !== "produce" && !isOpportunityRule(site.rule))
  ) {
    finishSimpleTask(state, resident, task.workEventId ?? task.assignedEventId, "site_missing", "canceled");
    return;
  }
  if (hasOtherSiteWorker(state, task.siteId, resident.id)) {
    finishSimpleTask(state, resident, task.workEventId ?? task.assignedEventId, "worker_conflict", "canceled");
    return;
  }
  const rule = site.rule;
  let currentTask: VillageWorkTask = task;

  if (rule.type === "produce") {
    if (
      !cargoIsEmpty(rule.outputs) &&
      residentOutputCapacityFree(resident, rule.inputs) + EPSILON <
        cargoTotal(rule.outputs)
    ) {
      finishProductionTaskLoadFull(
        state,
        resident,
        currentTask.workEventId ?? currentTask.assignedEventId
      );
      return;
    }
  } else {
    const problem = opportunityWorkProblem(
      state,
      site as VillageOpportunitySite
    );
    if (problem) {
      finishSimpleTask(
        state,
        resident,
        currentTask.workEventId ?? currentTask.assignedEventId,
        problem,
        "canceled"
      );
      return;
    }
    if (
      !cargoCovers(
        opportunityInputs(rule),
        normalizeCargo(resident.carried)
      )
    ) {
      finishSimpleTask(state, resident, currentTask.workEventId ?? currentTask.assignedEventId, "missing_inputs", "canceled");
      return;
    }
  }

  runtime.progressSeconds = roundTime(runtime.progressSeconds + dt);

  let guard = 0;
  while (
    runtime.progressSeconds + EPSILON >= rule.workSeconds &&
    guard < 100
  ) {
    guard += 1;
    if (rule.type === "produce") {
      const outputs = rule.outputs;
      if (
        !cargoIsEmpty(outputs) &&
        residentOutputCapacityFree(resident, rule.inputs) + EPSILON <
          cargoTotal(outputs)
      ) {
        finishProductionTaskLoadFull(
          state,
          resident,
          currentTask.workEventId ?? currentTask.assignedEventId
        );
        return;
      }
      const carried = normalizeCargo(resident.carried);
      if (!cargoCovers(rule.inputs, carried)) {
        finishSimpleTask(state, resident, currentTask.workEventId ?? currentTask.assignedEventId, "missing_inputs", "canceled");
        return;
      }
      let nextCarried = carried;
      if (!cargoIsEmpty(rule.inputs)) {
        nextCarried = cargoSubtract(nextCarried, rule.inputs);
        subtractCarriedLots(resident, rule.inputs);
        addLedgerCargo(state, "consumed", rule.inputs);
      }
      nextCarried = cargoAdd(nextCarried, outputs);
      resident.carried = cloneCargoRecord(nextCarried);
      addCarriedLot(resident, site.id, outputs);
      addLedgerCargo(state, "produced", outputs);
      runtime.progressSeconds = roundTime(runtime.progressSeconds - rule.workSeconds);
      runtime.completed += 1;
      if (state.landHistory) {
        state.landHistory = recordLandTending(
          state.landHistory,
          landHistoryContext(state),
          site.id
        );
      }
      const completed = emitEvent(state, {
        kind: "work_completed",
        causeId: currentTask.workEventId ?? currentTask.assignedEventId,
        actorId: resident.id,
        siteId: site.id,
        nodeId: currentTask.workNodeId,
        cargo: outputs,
        summary: `${resident.id} completes ${site.id} batch (${cargoTotal(outputs)} output)`,
      });
      recordVillageWorkCompletion(state, resident, site, "work");
      currentTask = { ...currentTask, workEventId: completed.id };
      resident.task = currentTask;
      if (!cargoIsEmpty(rule.inputs)) {
        clearResidentTask(state, resident, completed.id, "batch_complete", "completed");
        return;
      }
      if (
        !cargoIsEmpty(outputs) &&
        residentCapacityFree(resident) + EPSILON < cargoTotal(outputs)
      ) {
        finishProductionTaskLoadFull(state, resident, completed.id);
        return;
      }
    } else {
      const inputs = opportunityInputs(rule);
      const carried = normalizeCargo(resident.carried);
      if (!cargoCovers(inputs, carried)) {
        finishSimpleTask(state, resident, currentTask.workEventId ?? currentTask.assignedEventId, "missing_inputs", "canceled");
        return;
      }
      if (!cargoIsEmpty(inputs)) {
        resident.carried = cloneCargoRecord(cargoSubtract(carried, inputs));
        subtractCarriedLots(resident, inputs);
        addLedgerCargo(state, "consumed", inputs);
      }
      runtime.progressSeconds = 0;
      runtime.completed += 1;
      const completion = opportunityCompletion(rule);
      const isRepair = rule.type === "repair_edge";
      const completionEdge = completionEdgeId(completion);
      const completionChange = completionChangeId(completion);
      // The authoritative environment applies the typed completion only
      // through the next accepted delta; core never mutates the place itself.
      const completed = emitEvent(state, {
        kind: "work_completed",
        causeId: currentTask.workEventId ?? currentTask.assignedEventId,
        actorId: resident.id,
        siteId: site.id,
        nodeId: currentTask.workNodeId,
        edgeId: completionEdge,
        cargo: inputs,
        summary: isRepair
          ? `${resident.id} completes repair work on ${completionEdge}`
          : completionEdge !== null
            ? `${resident.id} completes project work on ${completionEdge}`
            : `${resident.id} completes project work on ${site.id} (change ${completionChange})`,
      });
      const outcomeEvent = emitEvent(state, {
        kind: isRepair ? "bridge_repaired" : "project_completed",
        causeId: completed.id,
        actorId: resident.id,
        siteId: site.id,
        nodeId: currentTask.workNodeId,
        edgeId: completionEdge,
        summary: isRepair
          ? `${resident.id} opens bridge edge ${completionEdge}`
          : completionEdge !== null
            ? `${resident.id} completes project ${site.id} opening ${completionEdge}`
            : `${resident.id} completes project ${site.id} (place_change ${completionChange})`,
      });
      recordVillageWorkCompletion(state, resident, site, "project");
      if (!isRepair) {
        handleVillageProjectCompleted(
          state,
          resident,
          currentTask.workNodeId,
          outcomeEvent.id
        );
      }
      recordCommunityProjectCompletion(state, site);
      state.projects[site.id] = createInitialProjectState(
        site as VillageOpportunitySite
      );
      const completionBase = {
        id: `completion:${outcomeEvent.id}`,
        siteId: site.id,
        causeEventId: outcomeEvent.id,
        tick: state.tick,
        elapsedSeconds: state.elapsedSeconds,
      };
      if (completion.kind === "place_change") {
        enqueueVillageCompletion(state, {
          ...completionBase,
          kind: "place_change",
          changeId: completion.changeId,
        });
      } else {
        enqueueVillageCompletion(state, {
          ...completionBase,
          kind: completion.kind,
          edgeId: completion.edgeId,
        });
      }
      clearResidentTask(
        state,
        resident,
        outcomeEvent.id,
        isRepair ? "bridge_repaired" : "project_completed",
        "completed"
      );
      return;
    }
  }
}

function decisionIsDue(
  state: VillageSimState,
  resident: VillageResident
): boolean {
  return (
    state.tick >= resident.nextDecisionTick ||
    resident.lastDecisionEventId !== state.lastEventId
  );
}

function markDecisionEvaluated(
  state: VillageSimState,
  resident: VillageResident
): void {
  resident.lastDecisionEventId = state.lastEventId;
  resident.nextDecisionTick = state.tick + VILLAGE_IDLE_RECONSIDER_TICKS;
}

const villageResidentTickKernel: VillageResidentTickKernel = {
  taskPrerequisiteProblem,
  clearResidentTask,
  advanceTravel,
  advanceWork,
  advanceHandoff,
  advanceHunger,
  handleHunger,
  decisionIsDue,
  assignIdleTask: selectTask,
  markDecisionEvaluated,
  ensureIdleRest,
};

function processResident(
  state: VillageSimState,
  resident: VillageResident,
  dt: number
): void {
  tickResident(state, resident, dt, villageResidentTickKernel);
}

// ---------------------------------------------------------------------------
// Explicit graph replacement at step boundaries
// ---------------------------------------------------------------------------

function reconcileTravel(
  state: VillageSimState,
  resident: VillageResident,
  previousGraph: VillageGraph,
  causeEventId: string
): void {
  const travel = resident.travel;
  if (!travel) return;
  const nodeIds = new Set(state.graph.nodes.map((node) => node.id));
  if (!nodeIds.has(travel.targetNodeId)) {
    const invalid = emitEvent(state, {
      kind: "route_invalidated",
      causeId: causeEventId,
      actorId: resident.id,
      nodeId: resident.nodeId,
      summary: `${resident.id} travel target ${travel.targetNodeId} no longer exists`,
    });
    if (resident.task.kind === "idle") {
      resident.travel = null;
      resident.pendingCauseEventId = invalid.id;
      return;
    }
    clearResidentTask(state, resident, invalid.id, "target_node_removed", "canceled");
    return;
  }
  const routeOptions = villageRouteOptions(state);
  const edgeMultipliers = routeOptions?.edgeMultipliers;
  const route = findVillageRoute(
    state.graph,
    resident.nodeId,
    travel.targetNodeId,
    routeOptions
  );
  const edgeId = travel.edgeIds[0];
  if (edgeId !== undefined && route?.edgeIds[0] === edgeId) {
    // A surface edit can change speed without changing an in-progress leg.
    // Keep the resident at the same point along that leg.
    travel.legRemainingSeconds *=
      villageEdgeCost(state.graph, edgeId, edgeMultipliers) /
      villageEdgeCost(previousGraph, edgeId, edgeMultipliers);
  }
  if (route && villageRoutesMatch(route, travel)) return;
  const invalid = emitEvent(state, {
    kind: "route_invalidated",
    causeId: causeEventId,
    actorId: resident.id,
    nodeId: resident.nodeId,
    summary: route
      ? `${resident.id} route to ${travel.targetNodeId} changed`
      : `${resident.id} route to ${travel.targetNodeId} is severed`,
  });
  if (!route) {
    if (resident.task.kind === "idle") {
      resident.travel = null;
      resident.pendingCauseEventId = invalid.id;
      return;
    }
    clearResidentTask(state, resident, invalid.id, "route_lost", "canceled");
    return;
  }
  if (route.nodeIds.length === 0) {
    const changed = emitEvent(state, {
      kind: "route_changed",
      causeId: invalid.id,
      actorId: resident.id,
      nodeId: resident.nodeId,
      summary: `${resident.id} is already at ${travel.targetNodeId}`,
    });
    resident.travel = null;
    const arrived = emitEvent(state, {
      kind: "travel_arrived",
      causeId: changed.id,
      actorId: resident.id,
      nodeId: resident.nodeId,
      summary: `${resident.id} arrives at ${resident.nodeId}`,
    });
    handleTaskArrival(state, resident, arrived.id);
    return;
  }
  const changed = emitEvent(state, {
    kind: "route_changed",
    causeId: invalid.id,
    actorId: resident.id,
    nodeId: resident.nodeId,
    summary: `${resident.id} reroutes to ${travel.targetNodeId} (${route.edgeIds.length} edges)`,
  });
  resident.travel = {
    targetNodeId: travel.targetNodeId,
    path: [...route.nodeIds],
    edgeIds: [...route.edgeIds],
    legRemainingSeconds: route.edgeIds[0] === edgeId
      ? travel.legRemainingSeconds
      : villageEdgeDuration(state, route.edgeIds[0]!),
    startedEventId: changed.id,
  };
}

interface ReconcilePrevious {
  readonly graph: VillageGraph;
  readonly sites: readonly VillageSiteDefinition[];
  readonly siteStates: Readonly<Record<string, VillageSiteRuntime>>;
  readonly projects: Readonly<Record<string, VillageProjectState>>;
  readonly residents: readonly VillageResident[];
}

function reconcileAfterTopologyChange(
  state: VillageSimState,
  previous: ReconcilePrevious,
  causeEventId: string
): void {
  const newSiteById = new Map(state.sites.map((site) => [site.id, site]));
  const previousSiteById = new Map(previous.sites.map((site) => [site.id, site]));
  const nodeIds = new Set(state.graph.nodes.map((node) => node.id));
  const serviced = servicedNodeIds(state.graph, state.sites);
  const previousServiced = servicedNodeIds(previous.graph, previous.sites);

  // 1. Stores: preserve matching store cargo, record lost stock explicitly.
  const previousStores = new Map(state.stores.map((store) => [store.siteId, store]));
  const newStoreSites = state.sites.filter((site) => site.rule.type === "store");
  const newStoreIds = new Set(newStoreSites.map((site) => site.id));
  const removedStoreEvents = new Map<string, string>();
  const movedStores = new Set<string>();

  for (const oldStore of [...state.stores].sort((left, right) =>
    compareText(left.siteId, right.siteId)
  )) {
    if (newStoreIds.has(oldStore.siteId)) continue;
    const cargo = normalizeCargo(oldStore.cargo);
    addLedgerCargo(state, "lost", cargo);
    const removed = emitEvent(state, {
      kind: "store_removed",
      causeId: causeEventId,
      siteId: oldStore.siteId,
      nodeId: oldStore.nodeId,
      cargo,
      summary: `store ${oldStore.siteId} removed; ${cargoTotal(cargo)} cargo lost`,
    });
    removedStoreEvents.set(oldStore.siteId, removed.id);
  }
  const nextStores: VillageStoreState[] = [];
  for (const site of newStoreSites) {
    const nodeId = site.nodeIds[0]!;
    const existing = previousStores.get(site.id);
    if (existing) {
      if (existing.nodeId !== nodeId) movedStores.add(site.id);
      nextStores.push({
        siteId: site.id,
        nodeId,
        cargo: cloneCargoRecord(existing.cargo),
      });
    } else {
      nextStores.push({ siteId: site.id, nodeId, cargo: {} });
    }
  }
  nextStores.sort((left, right) => compareText(left.siteId, right.siteId));
  state.stores = nextStores;

  for (const oldStore of [...removedStoreEvents.keys()]) {
    const storeEvent = removedStoreEvents.get(oldStore)!;
    releaseCommitments(
      state,
      (entry) => entry.storeId === oldStore,
      storeEvent
    );
  }

  // 2. Sites and runtime: preserve progress only for identical site rules.
  const siteFailureEvents = new Map<string, string>();
  for (const oldSite of [...previous.sites].sort((left, right) =>
    compareText(left.id, right.id)
  )) {
    if (newSiteById.has(oldSite.id)) continue;
    const removed = emitEvent(state, {
      kind: "site_removed",
      causeId: causeEventId,
      siteId: oldSite.id,
      summary: `site ${oldSite.id} removed`,
    });
    siteFailureEvents.set(oldSite.id, removed.id);
  }
  const nextSiteStates: Record<string, VillageSiteRuntime> = {};
  const nextProjects: Record<string, VillageProjectState> = {};
  for (const site of state.sites) {
    const previousSite = previousSiteById.get(site.id);
    const sameSite =
      previousSite !== undefined &&
      villageRuleKey(previousSite.rule) === villageRuleKey(site.rule) &&
      previousSite.nodeIds.length === site.nodeIds.length &&
      previousSite.nodeIds.every((nodeId, index) => nodeId === site.nodeIds[index]);
    if (previousSite && !sameSite) {
      const changed = emitEvent(state, {
        kind: "site_removed",
        causeId: causeEventId,
        siteId: site.id,
        summary: `site ${site.id} changed rule or anchor`,
      });
      siteFailureEvents.set(site.id, changed.id);
    }
    if (site.rule.type === "produce" || isOpportunityRule(site.rule)) {
      const previousRuntime = sameSite ? previous.siteStates[site.id] : undefined;
      const runtime: VillageSiteRuntime = previousRuntime
        ? {
            progressSeconds: previousRuntime.progressSeconds,
            completed: previousRuntime.completed,
          }
        : { progressSeconds: 0, completed: 0 };
      if (isOpportunityRule(site.rule)) {
        const edgeId = opportunityEdgeId(site.rule);
        const edge = edgeId === null ? undefined : findEdge(state, edgeId);
        if (edge?.passable) runtime.progressSeconds = 0;
      }
      nextSiteStates[site.id] = runtime;
    }
    if (isOpportunityRule(site.rule)) {
      const edgeId = opportunityEdgeId(site.rule);
      const edge = edgeId === null ? undefined : findEdge(state, edgeId);
      const previousProject = sameSite ? previous.projects[site.id] : undefined;
      const previousEdge =
        edgeId === null ? undefined : findVillageEdge(previous.graph, edgeId);
      const justDamaged =
        site.rule.type === "repair_edge" &&
        Boolean(previousEdge?.passable) &&
        Boolean(edge && !edge.passable);
      nextProjects[site.id] =
        edgeId !== null
          ? previousProject && edge && !edge.passable && !justDamaged
            ? cloneProjectState(previousProject)
            : createInitialProjectState(
                site as VillageOpportunitySite,
                edge?.passable ?? false
              )
          : previousProject
            ? cloneProjectState(previousProject)
            : createInitialProjectState(site as VillageOpportunitySite);
    }
  }
  state.siteStates = nextSiteStates;
  state.projects = nextProjects;

  // 3. Residents: validate node, task references, then routes.
  const firstNodeId = state.graph.nodes[0]?.id;
  for (const resident of state.residents) {
    if (!nodeIds.has(resident.homeNodeId) && firstNodeId) {
      resident.homeNodeId = nodeIds.has(resident.nodeId)
        ? resident.nodeId
        : firstNodeId;
    }
    if (!nodeIds.has(resident.nodeId)) {
      const oldNode = resident.nodeId;
      const target = nodeIds.has(resident.homeNodeId)
        ? resident.homeNodeId
        : state.graph.nodes[0]?.id;
      if (!target) continue;
      resident.nodeId = target;
      if (!nodeIds.has(resident.homeNodeId)) resident.homeNodeId = target;
      resident.travel = null;
      const relocated = emitEvent(state, {
        kind: "resident_relocated",
        causeId: causeEventId,
        actorId: resident.id,
        nodeId: target,
        summary: `${resident.id} relocated from removed node ${oldNode} to ${target}`,
      });
      if (resident.task.kind !== "idle") {
        clearResidentTask(state, resident, relocated.id, "node_removed", "canceled");
      } else {
        resident.pendingCauseEventId = relocated.id;
      }
      continue;
    }

    if (
      !serviced.has(resident.nodeId) &&
      previousServiced.has(resident.nodeId) &&
      componentSealedByNodeRemoval(
        previous.graph,
        state.graph,
        resident.nodeId
      ) &&
      leaveUnservicedComponent(
        state,
        resident,
        serviced,
        causeEventId,
        previous.graph
      )
    ) {
      continue;
    }

    const task = resident.task;
    let cancelCause: string | null = null;
    let cancelReason = "";
    if (task.kind === "eat") {
      if (!newStoreIds.has(task.storeId)) {
        cancelCause = removedStoreEvents.get(task.storeId) ?? causeEventId;
        cancelReason = "store_removed";
      } else if (movedStores.has(task.storeId)) {
        cancelCause = causeEventId;
        cancelReason = "store_moved";
      } else if (!state.commitments.some((entry) => entry.id === task.commitmentId)) {
        cancelCause = causeEventId;
        cancelReason = "commitment_missing";
      }
    } else if (task.kind === "deliver") {
      if (!newStoreIds.has(task.storeId)) {
        cancelCause = removedStoreEvents.get(task.storeId) ?? causeEventId;
        cancelReason = "store_removed";
      } else if (movedStores.has(task.storeId)) {
        cancelCause = causeEventId;
        cancelReason = "store_moved";
      }
    } else if (task.kind === "work") {
      const site = newSiteById.get(task.siteId);
      const runtime = state.siteStates[task.siteId];
      if (
        !site ||
        !runtime ||
        (site.rule.type !== "produce" && !isOpportunityRule(site.rule))
      ) {
        cancelCause = siteFailureEvents.get(task.siteId) ?? causeEventId;
        cancelReason = "site_removed";
      } else if (siteFailureEvents.has(site.id)) {
        cancelCause = siteFailureEvents.get(site.id)!;
        cancelReason = "site_changed";
      } else if (isOpportunityRule(site.rule)) {
        const problem = opportunityWorkProblem(
          state,
          site as VillageOpportunitySite
        );
        if (problem) {
          cancelCause = causeEventId;
          cancelReason = problem;
        } else if (!site.nodeIds.includes(task.workNodeId)) {
          cancelCause = causeEventId;
          cancelReason = "work_node_changed";
        }
      } else if (site.nodeIds[0] !== task.workNodeId) {
        cancelCause = causeEventId;
        cancelReason = "work_node_changed";
      } else if (!resident.travel && !nodeCanReachAnyStore(state, task.workNodeId)) {
        cancelCause = causeEventId;
        cancelReason = "store_unreachable";
        state.blockageTracker = recordBlockedJourney(
          state.blockageTracker ?? createBlockageTracker(),
          {
            fromId: task.workNodeId,
            toId: task.inputStoreId ?? "store:any",
            blockerIds: [],
            tick: state.tick,
          }
        );
      }
      if (!cancelCause && task.phase === "to_store_inputs") {
        if (
          !task.inputStoreId ||
          !newStoreIds.has(task.inputStoreId) ||
          movedStores.has(task.inputStoreId)
        ) {
          cancelCause =
            (task.inputStoreId && removedStoreEvents.get(task.inputStoreId)) ||
            causeEventId;
          cancelReason = "input_store_unavailable";
        }
      }
      if (!cancelCause && task.phase === "awaiting_handoff") {
        const partner = handoffPartnerLinked(state, resident, {
          siteId: task.siteId,
          workNodeId: task.workNodeId,
          handoffPartnerId: task.handoffPartnerId,
          handoffStoreId: task.handoffStoreId,
        });
        if (!partner || !task.handoffStoreId) {
          cancelCause = causeEventId;
          cancelReason = "handoff_partner_missing";
        } else if (!newStoreIds.has(task.handoffStoreId)) {
          cancelCause =
            removedStoreEvents.get(task.handoffStoreId) ?? causeEventId;
          cancelReason = "handoff_store_missing";
        } else if (movedStores.has(task.handoffStoreId)) {
          cancelCause = causeEventId;
          cancelReason = "handoff_store_moved";
        }
      }
      if (
        !cancelCause &&
        site &&
        hasOtherSiteWorker(state, site.id, resident.id)
      ) {
        cancelCause = causeEventId;
        cancelReason = "worker_conflict";
      }
    } else if (task.kind === "handoff") {
      const site = newSiteById.get(task.siteId);
      const producer = state.residents.find(
        (entry) => entry.id === task.fromResidentId
      );
      if (
        !site ||
        site.rule.type !== "produce" ||
        site.nodeIds[0] !== task.workNodeId
      ) {
        cancelCause = siteFailureEvents.get(task.siteId) ?? causeEventId;
        cancelReason = "site_removed";
      } else if (siteFailureEvents.has(site.id)) {
        cancelCause = siteFailureEvents.get(site.id)!;
        cancelReason = "site_changed";
      } else if (!newStoreIds.has(task.storeId)) {
        cancelCause = removedStoreEvents.get(task.storeId) ?? causeEventId;
        cancelReason = "handoff_store_missing";
      } else if (movedStores.has(task.storeId)) {
        cancelCause = causeEventId;
        cancelReason = "handoff_store_moved";
      } else if (
        !producer ||
        producer.task.kind !== "work" ||
        producer.task.phase !== "awaiting_handoff" ||
        producer.task.handoffPartnerId !== resident.id ||
        producer.task.siteId !== task.siteId ||
        producer.task.handoffStoreId !== task.storeId
      ) {
        cancelCause = causeEventId;
        cancelReason = "handoff_producer_missing";
      } else if (
        !findVillageRoute(
          state.graph,
          task.workNodeId,
          findStore(state, task.storeId)?.nodeId ?? "",
          villageRouteOptions(state)
        )
      ) {
        cancelCause = causeEventId;
        cancelReason = "handoff_route_lost";
      }
    }
    if (cancelCause) {
      clearResidentTask(state, resident, cancelCause, cancelReason, "canceled");
      continue;
    }
    reconcileTravel(state, resident, previous.graph, causeEventId);
  }

  // 4. Release any commitments no longer referenced by an active task.
  releaseCommitments(
    state,
    (commitment) => !commitmentIsActive(state, commitment),
    causeEventId
  );
}

export function applyVillageEnvironment(
  state: VillageSimState,
  delta: VillageEnvironmentDelta
): VillageSimState {
  if (!state) throw new Error("applyVillageEnvironment requires state");
  const normalized = normalizeEnvironmentDelta(delta);
  if (normalized.revision < state.environmentRevision) {
    throw new Error(
      `stale village environment revision ${normalized.revision} < current ${state.environmentRevision}`
    );
  }
  // A delta cause may be an edit command id or a completion id rather than a
  // causal event id. Link completion ids to bridge_repaired and only retain
  // an event cause that actually identifies an event in this state.
  const completionCauseEventId =
    normalized.causeId === null
      ? null
      : state.pendingCompletions.find(
          (completion) => completion.id === normalized.causeId
        )?.causeEventId ?? null;
  const eventCauseId =
    completionCauseEventId ??
    (normalized.causeId !== null &&
    (state.events.some((event) => event.id === normalized.causeId) ||
      state.lastEventId === normalized.causeId)
      ? normalized.causeId
      : null);
  const next = cloneVillageSimState(state);
  if (normalized.appliedCompletionIds.length > 0) {
    const applied = new Set(normalized.appliedCompletionIds);
    next.pendingCompletions = next.pendingCompletions.filter(
      (completion) => !applied.has(completion.id)
    );
  }
  const nextLayout = normalized.layout;
  const nextLayoutFingerprint =
    nextLayout === undefined
      ? state.environmentLayoutFingerprint
      : layoutFingerprint(nextLayout);
  const layoutChanged =
    nextLayout !== undefined &&
    nextLayoutFingerprint !== state.environmentLayoutFingerprint;
  const mergedFactors = normalizeEnvironmentFactors(
    {
      ...state.environmentFactors,
      ...(normalized.factorChanges ?? {}),
    },
    "village environment factors"
  );
  const factorsChanged =
    canonicalJson(mergedFactors) !== canonicalJson(state.environmentFactors);

  if (normalized.revision === state.environmentRevision) {
    if (layoutChanged) {
      throw new Error(
        `village environment revision ${normalized.revision} cannot change layout without advancing revision`
      );
    }
    if (factorsChanged) {
      throw new Error(
        `village environment revision ${normalized.revision} cannot change factors without advancing revision`
      );
    }
    // Same revision/fingerprint is an idempotent no-op apart from consuming
    // any duplicate/unchanged-revision completion acknowledgement.
    return next;
  }
  if (normalized.baseRevision !== state.environmentRevision) {
    throw new Error(
      `stale village environment baseRevision ${normalized.baseRevision}; current revision ${state.environmentRevision}`
    );
  }
  if (
    layoutChanged &&
    state.residents.length > 0 &&
    nextLayout!.graph.nodes.length === 0
  ) {
    throw new Error("cannot replace village graph with no nodes while residents exist");
  }

  next.environmentRevision = normalized.revision;
  next.environmentFactors = mergedFactors;
  if (nextLayout !== undefined) {
    next.environmentLayoutFingerprint = nextLayoutFingerprint;
  }
  if (!layoutChanged && !factorsChanged) return next;

  const previous: ReconcilePrevious = {
    graph: next.graph,
    sites: next.sites.map(cloneSite),
    siteStates: next.siteStates,
    projects: next.projects,
    residents: next.residents.map(cloneResident),
  };
  next.graphVersion += 1;
  if (layoutChanged) {
    next.graph = cloneGraph(nextLayout!.graph);
    next.sites = nextLayout!.sites.map(cloneSite);
  }
  const applied = emitEvent(next, {
    kind: "graph_replaced",
    causeId: eventCauseId,
    actorId: normalized.commandId !== undefined ? "player" : null,
    commandId: normalized.commandId ?? null,
    summary: layoutChanged
      ? `environment r${next.environmentRevision} replaced (${next.graph.nodes.length} nodes, ${next.graph.edges.length} edges, ${next.sites.length} sites)`
      : `environment r${next.environmentRevision} applied (factors changed)`,
  });
  if (layoutChanged) {
    reconcileAfterTopologyChange(next, previous, applied.id);
    recordProtectionDisruptions(
      next,
      {
        graph: previous.graph,
        sites: previous.sites,
        residents: previous.residents,
      },
      applied.id
    );
    resetInactiveWaterEvidence(next);
    handleVillageGraphReplaced(next, previous.graph, applied.id);
  }
  if (next.landHistory) {
    next.landHistory = stepLandHistory(
      next.landHistory,
      landHistoryContext(next)
    );
  }
  return next;
}

export function applyVillageSimCommand(
  state: VillageSimState,
  command: VillageCommand
): VillageSimState {
  if (!state) throw new Error("applyVillageSimCommand requires state");
  if (!command || typeof command !== "object") {
    throw new Error("village command is required");
  }
  if (command.type !== "apply_environment") {
    throw new Error(
      `unknown village command ${String((command as { type?: unknown }).type)}`
    );
  }
  return applyVillageEnvironment(state, command.delta);
}

export function applyVillageSimCommands(
  state: VillageSimState,
  commands: readonly VillageCommand[]
): VillageSimState {
  let current = state;
  for (const command of commands) {
    current = applyVillageSimCommand(current, command);
  }
  return current;
}

// ---------------------------------------------------------------------------
// Fixed-time stepping
// ---------------------------------------------------------------------------

function cancelCommunitySiteWork(
  state: VillageSimState,
  siteId: string,
  causeEventId: string,
  reason: string
): void {
  for (const resident of [...state.residents]) {
    if (resident.task.kind !== "work" || resident.task.siteId !== siteId) continue;
    clearResidentTask(state, resident, causeEventId, reason, "canceled");
  }
}

function initializeResident(
  init: VillageResidentInit,
  nodeId: string,
  homeNodeId: string,
  capacity: number,
  carried: Cargo,
  initialHunger: number
): VillageResident {
  return {
    id: init.id,
    name: init.name ?? init.id,
    homeNodeId,
    nodeId,
    capacity,
    carried: cloneCargoRecord(carried),
    carriedLots: [],
    hunger: Math.min(1, Math.max(0, init.hunger ?? initialHunger)),
    hungerEventId: null,
    task: { kind: "idle", reason: "initial" },
    travel: null,
    pendingCauseEventId: null,
    lastEventId: null,
    nextDecisionTick: 0,
    lastDecisionEventId: null,
  };
}

function drainOffstageHouseholdMeals(state: VillageSimState): void {
  const extra = villageCensusPopulation(state) - state.residents.length;
  if (extra <= 0 || state.stores.length === 0) return;
  const mealEverySeconds = 1 / Math.max(state.config.hungerPerSecond, 1e-6);
  const interval = Math.max(8, mealEverySeconds / extra);
  if (state.elapsedSeconds + 1e-9 < interval) return;
  const tickInterval = Math.max(1, Math.round(interval / VILLAGE_FIXED_STEP_SECONDS));
  if (state.tick % tickInterval !== 0) return;
  const food = state.stores.reduce(
    (total, entry) => total + cargoGet(entry.cargo, VILLAGE_FOOD_ITEM),
    0
  );
  if (food + 1e-9 < villageCensusPopulation(state) + 2) return;
  const store = state.stores.find(
    (entry) => cargoGet(entry.cargo, VILLAGE_FOOD_ITEM) >= 1
  );
  if (!store) return;
  store.cargo = cargoSubtract(store.cargo, { [VILLAGE_FOOD_ITEM]: 1 });
  state.ledger.consumed = cargoAdd(state.ledger.consumed, {
    [VILLAGE_FOOD_ITEM]: 1,
  });
}

function creditOffstageHouseholdMaterials(state: VillageSimState): void {
  const extra = villageCensusPopulation(state) - state.residents.length;
  if (extra <= 0 || state.stores.length === 0) return;
  const target = villageMaterialsTarget(state);
  let stored = 0;
  for (const entry of state.stores) {
    stored += cargoGet(entry.cargo, VILLAGE_MATERIALS_ITEM);
  }
  if (stored + 1e-9 >= target) return;
  const materialEverySeconds = 60;
  const interval = Math.max(8, materialEverySeconds / extra);
  if (state.elapsedSeconds + 1e-9 < interval) return;
  const tickInterval = Math.max(
    1,
    Math.round(interval / VILLAGE_FIXED_STEP_SECONDS)
  );
  if (state.tick % tickInterval !== 0) return;
  const store = state.stores[0];
  if (!store) return;
  store.cargo = cargoAdd(store.cargo, { [VILLAGE_MATERIALS_ITEM]: 1 });
  state.ledger.produced = cargoAdd(state.ledger.produced, {
    [VILLAGE_MATERIALS_ITEM]: 1,
  });
}

function advancePopulation(state: VillageSimState): void {
  if (!state.population) return;
  const arrivalNodes = state.elapsedSeconds >= state.population.nextEvaluationSeconds &&
      !state.population.pending
    ? state.sites.flatMap((site) => site.arrival ? site.nodeIds : [])
    : undefined;
  const { state: nextPopulation, decision } = stepVillagePopulation(
    state, state.population, arrivalNodes
  );
  state.population = nextPopulation;
  if (decision.kind === "idle") return;
  if (decision.kind === "blocked") {
    if (decision.pauseChanged) {
      emitEvent(state, {
        kind: nextPopulation.pauseReason ? "population_paused" : "population_resumed",
        summary: nextPopulation.pauseReason
          ? `Population growth paused: ${decision.reason}`
          : "Population growth can resume",
      });
    }
    return;
  }

  if (decision.kind === "settled") {
    emitEvent(state, {
      kind: "population_admitted",
      summary: `A household settles into shared lodging; the village is now ${decision.census}`,
    });
    return;
  }

  const { entrant } = decision;
  if (decision.kind === "admitted") {
    const init = createVillagePopulationResident(entrant);
    const resident = initializeResident(
      init, entrant.arrivalNodeId, entrant.homeNodeId, 1, EMPTY_CARGO, state.config.initialHunger
    );
    state.residents.push(resident);
    initializeResidentEmergence(state, resident);
    const admission = emitEvent(state, {
      kind: "population_admitted",
      actorId: resident.id,
      siteId: entrant.homeSiteId,
      nodeId: entrant.arrivalNodeId,
      summary: `${entrant.name} arrives with a free home and ${decision.foodAvailable} food available`,
    });
    travelTo(state, resident, entrant.homeNodeId, admission.id);
    return;
  }

  const resident = state.residents.find((entry) => entry.id === entrant.id);
  emitEvent(state, {
    kind: decision.kind === "joined" ? "population_joined" : "population_canceled",
    causeId: resident?.lastEventId ?? null,
    actorId: entrant.id,
    siteId: entrant.homeSiteId,
    nodeId: resident?.nodeId ?? null,
    summary: decision.kind === "joined"
      ? `${entrant.name} settles at ${entrant.homeSiteId}`
      : `${entrant.name} cannot settle: ${decision.reason}`,
  });
  if (decision.kind === "canceled") {
    state.residents = state.residents.filter((entry) => entry.id !== entrant.id);
    if (state.population) {
      state.population.census = Math.max(
        state.residents.length,
        (state.population.census || state.residents.length) - 1
      );
    }
  }
}

const villageSimStepHooks: VillageSimStepHooks = {
  cloneState: cloneVillageSimState,
  roundElapsed: (tick) => roundTime(tick * VILLAGE_FIXED_STEP_SECONDS),
  stepLandHistory: (state) => {
    if (!state.landHistory) return;
    state.landHistory = stepLandHistory(
      state.landHistory,
      landHistoryContext(state)
    );
  },
  processResidents: (state, dt, skipResidentId) => {
    for (const resident of state.residents) {
      if (resident.id === skipResidentId) continue;
      processResident(state, resident, dt);
    }
  },
  advanceEntrantTravel: (state, dt, entrantId) => {
    const entrant = state.residents.find((resident) => resident.id === entrantId);
    if (entrant?.travel) advanceTravel(state, entrant, dt);
  },
  advancePopulation: (state) => {
    advancePopulation(state);
  },
  drainOffstageHouseholdMeals: (state) => {
    drainOffstageHouseholdMeals(state);
  },
  creditOffstageHouseholdMaterials: (state) => {
    creditOffstageHouseholdMaterials(state);
  },
  stepCommunity: (state) => {
    stepCommunity(state, {
      emit: (target, input) => emitEvent(target, input),
      cancelSiteWork: cancelCommunitySiteWork,
    });
  },
  stepEmergence: (state) => {
    stepVillageEmergence(state);
  },
  stepSiteWear: (state, dt) => {
    stepSiteWearAndRenovation(state, dt);
  },
};

export function stepVillageSim(
  state: VillageSimState,
  dt: number = VILLAGE_FIXED_STEP_SECONDS
): VillageSimState {
  return advanceVillageSimTick(state, villageSimStepHooks, dt);
}

// ---------------------------------------------------------------------------
// Observation
// ---------------------------------------------------------------------------

function storeCommittedCargo(
  state: VillageSimState,
  storeId: string
): Cargo {
  let committed: Cargo = EMPTY_CARGO;
  for (const commitment of state.commitments) {
    if (commitment.storeId !== storeId) continue;
    committed = cargoAdd(committed, {
      [commitment.item]: commitment.quantity,
    });
  }
  return committed;
}

function observeSite(
  state: VillageSimState,
  site: VillageSiteDefinition
): VillageSiteObservation {
  const runtime = state.siteStates[site.id];
  const completionEdge = isOpportunityRule(site.rule)
    ? opportunityEdgeId(site.rule)
    : null;
  const passable = isOpportunityRule(site.rule)
    ? completionEdge === null
      ? null
      : findEdge(state, completionEdge)?.passable ?? false
    : null;
  return {
    id: site.id,
    kind: site.kind,
    nodeIds: [...site.nodeIds],
    rule: cloneRule(site.rule),
    ...(site.label !== undefined ? { label: site.label } : {}),
    progressSeconds: runtime?.progressSeconds ?? 0,
    completed: runtime?.completed ?? 0,
    workerId: siteWorkerId(state, site.id),
    passable,
  };
}

function observeProject(
  state: VillageSimState,
  site: VillageOpportunitySite
): VillageProjectObservation {
  const completion = opportunityCompletion(site.rule);
  const completionEdge = completionEdgeId(completion);
  const runtime = state.siteStates[site.id];
  const project = state.projects[site.id] ?? createVillageProjectState();
  const community = project.community ?? createProjectCommunityState();
  const needs =
    site.rule.type === "project" && site.rule.community
      ? [summarizeCommunityNeed(state, site)].filter(
          (entry): entry is NonNullable<typeof entry> => entry !== null
        )
      : [];
  return {
    siteId: site.id,
    kind: site.kind,
    nodeIds: [...site.nodeIds],
    rule: cloneRule(site.rule) as VillageOpportunityRule,
    inputs: cloneCargo(opportunityInputs(site.rule)),
    workSeconds: site.rule.workSeconds,
    completion:
      completion.kind === "place_change"
        ? { kind: "place_change", changeId: completion.changeId }
        : { kind: completion.kind, edgeId: completion.edgeId },
    demand: project.demand,
    demandThreshold: projectDemandThresholdForSite(state, site),
    selected: project.selected,
    selectedEventId: project.selectedEventId,
    lastDemandEventId: project.lastDemandEventId,
    phase: project.phase,
    proposerId: community.proposerId,
    proposalEventId: community.proposalEventId,
    supportedEventId: community.supportedEventId,
    canceledEventId: community.canceledEventId,
    supporters: community.supporters.map((support) => ({
      ...support,
      evidenceIds: [...support.evidenceIds],
    })),
    needs,
    progressSeconds: runtime?.progressSeconds ?? 0,
    completed: runtime?.completed ?? 0,
    workerId: siteWorkerId(state, site.id),
    passable:
      completionEdge === null
        ? false
        : findEdge(state, completionEdge)?.passable ?? false,
  };
}

function observeStore(
  state: VillageSimState,
  store: VillageStoreState
): VillageStoreObservation {
  const cargo = normalizeCargo(store.cargo);
  const committed = storeCommittedCargo(state, store.siteId);
  return {
    siteId: store.siteId,
    nodeId: store.nodeId,
    cargo,
    committed,
    available: cargoSubtract(cargo, committed),
  };
}

function observeResident(
  state: VillageSimState,
  resident: VillageResident
): VillageResidentObservation {
  const task = resident.task;
  const travel = resident.travel;
  let activity: "working" | "transit" | "resting" | "waiting";
  let purpose: "work" | "service" | "rest";
  let occupancyNodeId = resident.nodeId;

  if (travel) {
    activity = "transit";
    occupancyNodeId = travel.targetNodeId;
    if (task.kind === "work") {
      purpose = task.phase === "to_store_inputs" ? "service" : "work";
    } else if (
      task.kind === "deliver" ||
      task.kind === "eat" ||
      task.kind === "handoff"
    ) {
      purpose = "service";
    } else {
      purpose = "rest";
    }
  } else if (task.kind === "idle") {
    activity = "resting";
    purpose = "rest";
    occupancyNodeId = resident.nodeId;
  } else if (task.kind === "work") {
    if (task.phase === "working") {
      activity = "working";
      purpose = "work";
      occupancyNodeId = task.workNodeId;
    } else {
      activity = "waiting";
      purpose = task.phase === "to_store_inputs" ? "service" : "work";
      occupancyNodeId =
        task.phase === "to_store_inputs" && task.inputStoreId
          ? findStore(state, task.inputStoreId)?.nodeId ?? task.workNodeId
          : task.phase === "to_water" && task.waterSourceNodeId
            ? task.waterSourceNodeId
            : task.workNodeId;
    }
  } else if (task.kind === "handoff") {
    activity = "waiting";
    purpose = "service";
    occupancyNodeId = task.workNodeId;
  } else {
    activity = "waiting";
    purpose = "service";
    occupancyNodeId =
      findStore(state, task.storeId)?.nodeId ?? resident.nodeId;
  }

  return {
    id: resident.id,
    name: resident.name,
    homeNodeId: resident.homeNodeId,
    nodeId: resident.nodeId,
    capacity: resident.capacity,
    carried: normalizeCargo(resident.carried),
    carriedTotal: cargoTotal(resident.carried),
    hunger: resident.hunger,
    task: cloneTask(resident.task),
    travel: cloneTravel(resident.travel),
    lastEventId: resident.lastEventId,
    activity,
    occupancy: {
      purpose,
      nodeId: occupancyNodeId,
      present: !travel && resident.nodeId === occupancyNodeId,
      isHome: occupancyNodeId === resident.homeNodeId,
    },
    ...(resident.drives !== undefined
      ? { drives: { ...resident.drives } }
      : {}),
    ...(resident.skills !== undefined
      ? { skills: { ...resident.skills } }
      : {}),
    ...(resident.reaction !== undefined
      ? {
          reaction:
            resident.reaction === null ? null : { ...resident.reaction },
        }
      : {}),
    ...(resident.lastDecisionTrace !== undefined
      ? {
          lastDecisionTrace:
            resident.lastDecisionTrace === null
              ? null
              : {
                  ...resident.lastDecisionTrace,
                  candidates: resident.lastDecisionTrace.candidates.map(
                    (candidate) => ({ ...candidate })
                  ),
                },
        }
      : {}),
  };
}

/** JSON-serializable observation of simulation state. Never mutates `state`. */
export function observeVillageSim(state: VillageSimState): VillageObservation {
  const stores = [...state.stores]
    .sort((left, right) => compareText(left.siteId, right.siteId))
    .map((store) => observeStore(state, store));
  let stored: Cargo = EMPTY_CARGO;
  let committed: Cargo = EMPTY_CARGO;
  let available: Cargo = EMPTY_CARGO;
  for (const store of stores) {
    stored = cargoAdd(stored, store.cargo);
    committed = cargoAdd(committed, store.committed);
    available = cargoAdd(available, store.available);
  }
  let carried: Cargo = EMPTY_CARGO;
  for (const resident of state.residents) {
    carried = cargoAdd(carried, normalizeCargo(resident.carried));
  }
  return {
    schemaVersion: state.schemaVersion,
    seed: state.seed,
    tick: state.tick,
    elapsedSeconds: state.elapsedSeconds,
    fixedStepSeconds: VILLAGE_FIXED_STEP_SECONDS,
    graphVersion: state.graphVersion,
    environmentRevision: state.environmentRevision,
    environmentFactors: state.environmentFactors,
    pendingCompletions: state.pendingCompletions.map(cloneCompletion),
    graph: {
      nodes: state.graph.nodes.map((node) => node.id),
      edges: state.graph.edges.map(cloneEdge),
    },
    sites: state.sites.map((site) => observeSite(state, site)),
    projects: state.sites
      .filter(isOpportunitySite)
      .map((site) => observeProject(state, site)),
    community: {
      evidence: state.community.evidence.map((entry) => ({ ...entry })),
      completedChanges: [...state.community.completedChanges],
      retiredSubjects: [...state.community.retiredSubjects],
      housingSustainedSeconds: state.community.housingSustainedSeconds,
      foodGapSustainedSeconds: state.community.foodGapSustainedSeconds,
    },
    ...(state.landHistory
      ? {
          landHistory: observeLandHistory(
            state.landHistory,
            landHistoryContext(state)
          ),
        }
      : {}),
    ...(state.population ? { population: clonePopulation(state.population) } : {}),
    stores,
    commitments: state.commitments.map(cloneCommitment),
    residents: state.residents.map((resident) =>
      observeResident(state, resident)
    ),
    ledger: cloneLedger(state.ledger),
    totals: { stored, carried, committed, available },
    events: state.events.map(cloneEvent),
    lastEventId: state.lastEventId,
  };
}

export const inspectVillageSim = observeVillageSim;
