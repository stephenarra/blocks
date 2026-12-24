/**
 * Community project evidence and decision module.
 *
 * Pure core logic independent of web/presentation. Evidence is observed from
 * real resident outcomes (completed deliveries, route/service disruptions,
 * grounded rest under sustained housing pressure, and unused surplus), decays
 * linearly to zero over a bounded lifetime, and requires two distinct
 * contributors before one resident proposes and another supports a project.
 */

import { cargoGet, cargoTotal, normalizeCargo } from "./cargo";
import {
  VILLAGE_HOUSING_LOOKAHEAD,
  villageCensusPopulation,
  villageHousingCapacity,
  villageTradeEligibility,
  villageTradeUpgradeEligibility,
} from "./settlement";
import {
  findVillageRoute,
  villageRouteCost,
} from "./graph";
import { projectMinimumFootfallSatisfied } from "./landHistory";
import {
  VILLAGE_FIXED_STEP_SECONDS,
  VILLAGE_FOOD_ITEM,
  type Cargo,
  type VillageCarriedLot,
  type VillageCommunityEvidence,
  type VillageCommunityNeed,
  type VillageCommunityNeedObservation,
  type VillageCommunityState,
  type VillageEvent,
  type VillageEventKind,
  type VillageGraph,
  type VillageProjectCommunityState,
  type VillageProjectState,
  type VillageProjectSupportState,
  type VillageResident,
  type VillageResidentTask,
  type VillageRoute,
  type VillageSiteDefinition,
  type VillageSimState,
  type VillageStoreState,
} from "./types";

const EPSILON = 1e-9;
const MEAL_QUANTITY = 1;
const MIN_CONTRIBUTORS = 2;
const MAX_EVIDENCE_PER_NEED_RESIDENT = 8;
const MAX_EVIDENCE_TOTAL = 256;

export interface CommunityEventInput {
  readonly kind: VillageEventKind;
  readonly causeId?: string | null;
  readonly actorId?: string | null;
  readonly counterpartyId?: string | null;
  readonly siteId?: string | null;
  readonly nodeId?: string | null;
  readonly edgeId?: string | null;
  readonly summary: string;
}

export type CommunityEmit = (
  state: VillageSimState,
  input: CommunityEventInput
) => VillageEvent;

export interface CommunityStepDeps {
  readonly emit: CommunityEmit;
  readonly cancelSiteWork: (
    state: VillageSimState,
    siteId: string,
    causeEventId: string,
    reason: string
  ) => void;
}

function roundTime(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function evaluationTicks(config: VillageSimState["config"]): number {
  return Math.max(
    1,
    Math.round(config.communityEvaluationSeconds / VILLAGE_FIXED_STEP_SECONDS)
  );
}

// ---------------------------------------------------------------------------
// State creation and cloning
// ---------------------------------------------------------------------------

export function createCommunityState(
  config: VillageSimState["config"]
): VillageCommunityState {
  return {
    nextEvidenceSequence: 0,
    evidence: [],
    housingSustainedSeconds: 0,
    foodGapSustainedSeconds: 0,
    completedChanges: [],
    retiredSubjects: [],
    nextEvaluationTick: evaluationTicks(config),
  };
}

export function cloneCommunityState(
  community: VillageCommunityState
): VillageCommunityState {
  return {
    nextEvidenceSequence: community.nextEvidenceSequence,
    evidence: community.evidence.map((entry) => ({ ...entry })),
    housingSustainedSeconds: community.housingSustainedSeconds,
    foodGapSustainedSeconds: community.foodGapSustainedSeconds,
    completedChanges: [...community.completedChanges],
    retiredSubjects: [...community.retiredSubjects],
    nextEvaluationTick: community.nextEvaluationTick,
  };
}

export function createProjectCommunityState(): VillageProjectCommunityState {
  return {
    proposerId: null,
    proposalEventId: null,
    supportedEventId: null,
    canceledEventId: null,
    supporters: [],
    cooldownUntilSeconds: 0,
    retirementIdleSinceSeconds: null,
  };
}

export function cloneProjectCommunityState(
  community: VillageProjectCommunityState | undefined
): VillageProjectCommunityState | undefined {
  if (!community) return undefined;
  return {
    proposerId: community.proposerId,
    proposalEventId: community.proposalEventId,
    supportedEventId: community.supportedEventId,
    canceledEventId: community.canceledEventId,
    supporters: community.supporters.map((support) => ({
      ...support,
      evidenceIds: [...support.evidenceIds],
    })),
    cooldownUntilSeconds: community.cooldownUntilSeconds,
    retirementIdleSinceSeconds: community.retirementIdleSinceSeconds,
  };
}

export function cloneProjectState(
  project: VillageProjectState
): VillageProjectState {
  return {
    demand: project.demand,
    selected: project.selected,
    selectedEventId: project.selectedEventId,
    lastDemandEventId: project.lastDemandEventId,
    phase: project.phase,
    ...(project.community !== undefined
      ? { community: cloneProjectCommunityState(project.community) }
      : {}),
  };
}

export interface VillageCommunityProjectSite extends VillageSiteDefinition {
  readonly rule: Extract<VillageSiteDefinition["rule"], { type: "project" }> & {
    readonly community: VillageCommunityNeed;
    readonly completion: {
      readonly kind: "place_change";
      readonly changeId: string;
    };
  };
}

export function isCommunityProject(
  site: VillageSiteDefinition
): site is VillageCommunityProjectSite {
  return (
    site.rule.type === "project" &&
    site.rule.community !== undefined &&
    site.rule.completion.kind === "place_change"
  );
}

// ---------------------------------------------------------------------------
// Need helpers
// ---------------------------------------------------------------------------

export function communityNeedSubjectSiteId(
  need: VillageCommunityNeed
): string | null {
  switch (need.kind) {
    case "haul":
    case "water":
    case "protection":
    case "retire":
    case "trade-upgrade":
      return need.siteId;
    case "housing":
    case "food":
    case "trade":
      return null;
  }
}

export function communityNeedCompetitionKey(
  need: VillageCommunityNeed
): string {
  switch (need.kind) {
    case "haul":
      return `haul:${need.siteId}`;
    case "water":
      return `water:${need.siteId}`;
    case "housing":
      return need.scope === "upgrade" ? "housing:upgrade" : "housing";
    case "food":
      return "food";
    case "trade":
      return `trade:${need.tradeId}`;
    case "protection":
      return `protection:${need.siteId}`;
    case "retire":
      return `retire:${need.siteId}`;
    case "trade-upgrade":
      return `trade-upgrade:${need.siteId}:tier${need.tier}`;
  }
}

export function communityNeedThreshold(need: VillageCommunityNeed): number {
  switch (need.kind) {
    case "haul":
    case "water":
      return need.minimumSecondsSaved;
    case "protection":
      return need.minimumDisruptions;
    case "housing":
    case "food":
    case "retire":
    case "trade":
    case "trade-upgrade":
      return MIN_CONTRIBUTORS;
  }
}

function findSiteById(
  state: VillageSimState,
  siteId: string
): VillageSiteDefinition | undefined {
  return state.sites.find((site) => site.id === siteId);
}

// ---------------------------------------------------------------------------
// Evidence storage, decay and summarization
// ---------------------------------------------------------------------------

function effectiveEvidenceAmount(
  entry: VillageCommunityEvidence,
  nowSeconds: number,
  ttlSeconds: number
): number {
  if (ttlSeconds <= 0) return 0;
  const age = nowSeconds - entry.observedAtSeconds;
  if (age < 0 || age >= ttlSeconds) return 0;
  // Keep evidence at full weight for the first half of its bounded lifetime,
  // then decay linearly to zero so stale support expires without making an
  // exact threshold flicker between cadence ticks.
  const decayStart = ttlSeconds * 0.5;
  if (age <= decayStart) return entry.amount;
  return entry.amount * ((ttlSeconds - age) / (ttlSeconds - decayStart));
}

function pruneCommunityEvidence(state: VillageSimState): void {
  const ttl = state.config.communityEvidenceTtlSeconds;
  const now = state.elapsedSeconds;
  const kept = state.community.evidence.filter(
    (entry) => entry.amount > 0 && effectiveEvidenceAmount(entry, now, ttl) > EPSILON
  );
  state.community.evidence = kept;
}

interface RecordEvidenceInput {
  readonly projectSiteId: string;
  readonly need: VillageCommunityNeed;
  readonly residentId: string;
  readonly amount: number;
  readonly causeEventId: string | null;
  readonly summary: string;
  readonly mode: "append" | "refresh";
}

function recordCommunityEvidence(
  state: VillageSimState,
  input: RecordEvidenceInput
): VillageCommunityEvidence | null {
  if (!Number.isFinite(input.amount) || input.amount <= EPSILON) return null;
  const need = input.need;
  const subjectSiteId = communityNeedSubjectSiteId(need);
  const existingIndex = state.community.evidence.findIndex(
    (entry) =>
      entry.projectSiteId === input.projectSiteId &&
      entry.needKind === need.kind &&
      entry.subjectSiteId === subjectSiteId &&
      entry.residentId === input.residentId
  );
  if (input.mode === "append") {
    if (existingIndex >= 0) {
      const existing = state.community.evidence[existingIndex]!;
      if (
        input.causeEventId !== null &&
        existing.causeEventId === input.causeEventId
      ) {
        return existing;
      }
    }
  }
  if (input.mode === "refresh" && existingIndex >= 0) {
    const existing = state.community.evidence[existingIndex]!;
    const updated: VillageCommunityEvidence = {
      ...existing,
      amount: roundTime(input.amount),
      observedAtSeconds: state.elapsedSeconds,
      causeEventId: input.causeEventId,
      summary: input.summary,
    };
    state.community.evidence[existingIndex] = updated;
    return updated;
  }
  const id = `evidence:${state.community.nextEvidenceSequence}`;
  state.community.nextEvidenceSequence += 1;
  const entry: VillageCommunityEvidence = {
    id,
    projectSiteId: input.projectSiteId,
    needKind: need.kind,
    subjectSiteId,
    residentId: input.residentId,
    amount: roundTime(input.amount),
    observedAtSeconds: state.elapsedSeconds,
    causeEventId: input.causeEventId,
    summary: input.summary,
  };
  if (input.mode === "append") {
    const sameKey = state.community.evidence.filter(
      (candidate) =>
        candidate.projectSiteId === input.projectSiteId &&
        candidate.needKind === need.kind &&
        candidate.subjectSiteId === subjectSiteId &&
        candidate.residentId === input.residentId
    );
    if (sameKey.length >= MAX_EVIDENCE_PER_NEED_RESIDENT) {
      const oldest = sameKey.reduce((left, right) =>
        left.observedAtSeconds < right.observedAtSeconds ||
        (left.observedAtSeconds === right.observedAtSeconds &&
          compareText(left.id, right.id) <= 0)
          ? left
          : right
      );
      const removeIndex = state.community.evidence.findIndex(
        (candidate) => candidate.id === oldest.id
      );
      if (removeIndex >= 0) state.community.evidence.splice(removeIndex, 1);
    }
  }
  state.community.evidence.push(entry);
  if (state.community.evidence.length > MAX_EVIDENCE_TOTAL) {
    state.community.evidence.sort((left, right) => {
      const byTime = left.observedAtSeconds - right.observedAtSeconds;
      return byTime !== 0 ? byTime : compareText(left.id, right.id);
    });
    state.community.evidence.splice(
      0,
      state.community.evidence.length - MAX_EVIDENCE_TOTAL
    );
  }
  return entry;
}

interface AggregatedContributor {
  readonly residentId: string;
  readonly amount: number;
  readonly observationCount: number;
  readonly lastEvidenceId: string;
  readonly lastEvidence: VillageCommunityEvidence;
  readonly evidenceIds: readonly string[];
}

function aggregateNeedEvidence(
  state: VillageSimState,
  site: VillageSiteDefinition,
  need: VillageCommunityNeed
): { observed: number; contributors: AggregatedContributor[] } {
  const subjectSiteId = communityNeedSubjectSiteId(need);
  const ttl = state.config.communityEvidenceTtlSeconds;
  const now = state.elapsedSeconds;
  const byResident = new Map<
    string,
    {
      amount: number;
      observationCount: number;
      lastEvidence: VillageCommunityEvidence;
      evidenceIds: string[];
    }
  >();
  for (const entry of state.community.evidence) {
    if (entry.projectSiteId !== site.id) continue;
    if (entry.needKind !== need.kind) continue;
    if (entry.subjectSiteId !== subjectSiteId) continue;
    const effective = effectiveEvidenceAmount(entry, now, ttl);
    if (effective <= EPSILON) continue;
    const current = byResident.get(entry.residentId) ?? {
      amount: 0,
      observationCount: 0,
      lastEvidence: entry,
      evidenceIds: [],
    };
    current.amount += effective;
    current.observationCount += 1;
    current.evidenceIds.push(entry.id);
    if (
      entry.observedAtSeconds > current.lastEvidence.observedAtSeconds ||
      (entry.observedAtSeconds === current.lastEvidence.observedAtSeconds &&
        compareText(entry.id, current.lastEvidence.id) > 0)
    ) {
      current.lastEvidence = entry;
    }
    byResident.set(entry.residentId, current);
  }
  const contributors: AggregatedContributor[] = [...byResident.entries()]
    .map(([residentId, value]) => ({
      residentId,
      amount: roundTime(value.amount),
      observationCount: value.observationCount,
      lastEvidenceId: value.lastEvidence.id,
      lastEvidence: value.lastEvidence,
      evidenceIds: value.evidenceIds,
    }))
    .sort((left, right) => compareText(left.residentId, right.residentId));
  let observed = 0;
  for (const contributor of contributors) observed += contributor.amount;
  return { observed: roundTime(observed), contributors };
}

// ---------------------------------------------------------------------------
// Housing / food / retire conditions
// ---------------------------------------------------------------------------

/**
 * A home rule only contributes community housing when it is a real dwelling:
 * either it has no explicit advertisements (legacy/rule-derived home) or at
 * least one advertisement is a `rest` action. Smart-object shared spaces such
 * as a Hearth (warm/socialize ads on a home rule) are not housing.
 */
function countsAsCommunityHousing(site: VillageSiteDefinition): boolean {
  if (site.rule.type !== "home") return false;
  if (site.advertisements === undefined || site.advertisements.length === 0) {
    return true;
  }
  return site.advertisements.some(
    (advertisement) => advertisement.actionKind === "rest"
  );
}

function homeSites(state: VillageSimState): VillageSiteDefinition[] {
  return state.sites.filter(countsAsCommunityHousing);
}

function homeSiteForNode(
  state: VillageSimState,
  nodeId: string
): VillageSiteDefinition | null {
  return (
    homeSites(state).find((site) => site.nodeIds.includes(nodeId)) ?? null
  );
}

interface HousingCondition {
  readonly pressure: boolean;
  readonly foodAdequate: boolean;
}

function housingCondition(
  state: VillageSimState,
  lookahead = VILLAGE_HOUSING_LOOKAHEAD
): HousingCondition {
  const homes = homeSites(state);
  if (homes.length === 0 || state.residents.length === 0) {
    return { pressure: false, foodAdequate: false };
  }
  const allDoorNodes = new Set(homes.flatMap((home) => home.nodeIds));
  const unhoused = state.residents.some(
    (resident) => !allDoorNodes.has(resident.homeNodeId)
  );
  const totalCapacity = homes.reduce(
    (sum, home) =>
      home.rule.type === "home" ? sum + home.rule.capacity : sum,
    0
  );
  const census = villageCensusPopulation(state);
  let pressure =
    unhoused || census + lookahead + EPSILON >= totalCapacity;
  if (!pressure) {
    for (const home of homes) {
      if (home.rule.type !== "home") continue;
      const occupancy = state.residents.filter((resident) =>
        home.nodeIds.includes(resident.homeNodeId)
      ).length;
      if (occupancy > home.rule.capacity + EPSILON) {
        pressure = true;
        break;
      }
    }
  }
  let foodUnits = 0;
  for (const store of state.stores) {
    foodUnits += cargoGet(store.cargo, VILLAGE_FOOD_ITEM);
  }
  for (const resident of state.residents) {
    foodUnits += cargoGet(resident.carried, VILLAGE_FOOD_ITEM);
  }
  const required = census * MEAL_QUANTITY;
  // Housing follows reliable village food, not a momentary empty stomach.
  // Use hysteresis when already sustained so healthy late-game housing/upgrades
  // do not churn and cancel on a brief food dip.
  const holdThreshold =
    state.community.housingSustainedSeconds > 0
      ? required * 0.5
      : required;
  const foodAdequate = foodUnits + EPSILON >= holdThreshold;
  return { pressure, foodAdequate };
}

function updateHousingSustained(state: VillageSimState): void {
  const condition = housingCondition(state);
  if (condition.pressure && condition.foodAdequate) {
    const cap = state.config.communityHousingSustainSeconds;
    state.community.housingSustainedSeconds = roundTime(
      Math.min(cap, state.community.housingSustainedSeconds + VILLAGE_FIXED_STEP_SECONDS)
    );
  } else if (!condition.pressure) {
    state.community.housingSustainedSeconds = 0;
  } else {
    state.community.housingSustainedSeconds = roundTime(
      Math.max(0, state.community.housingSustainedSeconds - VILLAGE_FIXED_STEP_SECONDS)
    );
  }
}

function housingSustained(state: VillageSimState): boolean {
  if (state.config.communityHousingSustainSeconds <= 0) return false;
  return (
    state.community.housingSustainedSeconds + EPSILON >=
    state.config.communityHousingSustainSeconds
  );
}

interface FoodGapCondition {
  readonly gap: boolean;
  readonly producerWorking: boolean;
  readonly access: boolean;
  readonly met: boolean;
}

function foodSupplyTotal(state: VillageSimState): number {
  let foodUnits = 0;
  for (const store of state.stores) {
    foodUnits += cargoGet(store.cargo, VILLAGE_FOOD_ITEM);
  }
  for (const resident of state.residents) {
    foodUnits += cargoGet(resident.carried, VILLAGE_FOOD_ITEM);
  }
  return foodUnits;
}

function foodGapCondition(state: VillageSimState): FoodGapCondition {
  const population = villageCensusPopulation(state);
  if (population === 0) {
    return { gap: false, producerWorking: false, access: false, met: false };
  }
  const required = population * MEAL_QUANTITY;
  const gap = foodSupplyTotal(state) + EPSILON < required;
  const produceSites = state.sites.filter(
    (site) => site.rule.type === "produce"
  );
  const storeSites = state.sites.filter((site) => site.rule.type === "store");
  const producerWorking = state.residents.some((resident) => {
    const task = resident.task;
    return (
      task.kind === "work" &&
      task.phase === "working" &&
      produceSites.some((site) => site.id === task.siteId)
    );
  });
  const connected = produceSites.some((produce) =>
    produce.nodeIds.some((produceNode) =>
      storeSites.some((store) =>
        store.nodeIds.some(
          (storeNode) =>
            findVillageRoute(state.graph, produceNode, storeNode) !== null
        )
      )
    )
  );
  const residentsWithStore = state.residents.filter((resident) =>
    storeSites.some((store) =>
      store.nodeIds.some(
        (storeNode) =>
          findVillageRoute(state.graph, resident.nodeId, storeNode) !== null
      )
    )
  ).length;
  const access = connected && residentsWithStore >= MIN_CONTRIBUTORS;
  return {
    gap,
    producerWorking,
    access,
    met: gap && producerWorking && access,
  };
}

function updateFoodGapSustained(state: VillageSimState): void {
  const condition = foodGapCondition(state);
  if (condition.met) {
    const cap = state.config.communityFoodSustainSeconds;
    state.community.foodGapSustainedSeconds = roundTime(
      Math.min(cap, state.community.foodGapSustainedSeconds + VILLAGE_FIXED_STEP_SECONDS)
    );
  } else {
    state.community.foodGapSustainedSeconds = 0;
  }
}

function foodGapSustained(state: VillageSimState): boolean {
  if (state.config.communityFoodSustainSeconds <= 0) return false;
  return (
    state.community.foodGapSustainedSeconds + EPSILON >=
    state.config.communityFoodSustainSeconds
  );
}

function bestWaterSourceForSubject(
  state: VillageSimState,
  subject: VillageSiteDefinition,
  preferredSourceNodeId?: string
): { nodeId: string; cost: number } | null {
  if (subject.rule.type !== "produce" || !subject.rule.water) return null;
  const workNodeId = subject.nodeIds[0];
  if (!workNodeId) return null;
  const candidates =
    preferredSourceNodeId !== undefined &&
    subject.rule.water.sourceNodeIds.includes(preferredSourceNodeId)
      ? [preferredSourceNodeId]
      : subject.rule.water.sourceNodeIds;
  let best: { nodeId: string; cost: number } | null = null;
  for (const sourceNodeId of candidates) {
    const route = findVillageRoute(state.graph, workNodeId, sourceNodeId);
    if (!route) continue;
    const cost = villageRouteCost(state.graph, route);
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

function waterSecondsSavedForSubject(
  state: VillageSimState,
  subject: VillageSiteDefinition,
  preferredSourceNodeId?: string
): number {
  if (
    subject.rule.type !== "produce" ||
    !subject.rule.water ||
    subject.rule.water.irrigated
  ) {
    return 0;
  }
  const source = bestWaterSourceForSubject(state, subject, preferredSourceNodeId);
  if (!source) return 0;
  return roundTime(source.cost * 2 * state.config.edgeTravelSeconds);
}

function waterSubjectSupportsJourney(
  state: VillageSimState,
  subject: VillageSiteDefinition
): boolean {
  return (
    subject.rule.type === "produce" &&
    subject.rule.water !== undefined &&
    !subject.rule.water.irrigated &&
    bestWaterSourceForSubject(state, subject) !== null
  );
}

export function resetInactiveWaterEvidence(state: VillageSimState): void {
  if (!state.community.evidence.some((entry) => entry.needKind === "water")) {
    return;
  }
  state.community.evidence = state.community.evidence.filter((entry) => {
    if (entry.needKind !== "water") return true;
    const projectSite = findSiteById(state, entry.projectSiteId);
    if (!projectSite || !isCommunityProject(projectSite)) return false;
    const need = projectSite.rule.community;
    if (need.kind !== "water") return false;
    const subject = findSiteById(state, need.siteId);
    if (!subject) return false;
    if (entry.subjectSiteId !== null && entry.subjectSiteId !== subject.id) {
      return false;
    }
    if (!waterSubjectSupportsJourney(state, subject)) return false;
    return true;
  });
}

function distanceEdges(
  state: VillageSimState,
  graph: VillageGraph,
  fromNodeId: string,
  toNodeId: string
): number | null {
  const route = findVillageRoute(graph, fromNodeId, toNodeId);
  if (!route) return null;
  return villageRouteCost(graph, route);
}

function bestRouteCost(
  state: VillageSimState,
  graph: VillageGraph,
  fromNodeId: string,
  targetNodeIds: readonly string[]
): number | null {
  let best: number | null = null;
  for (const nodeId of targetNodeIds) {
    const cost = distanceEdges(state, graph, fromNodeId, nodeId);
    if (cost === null) continue;
    if (best === null || cost < best - EPSILON) best = cost;
  }
  return best;
}

function haulSecondsSavedForProject(
  state: VillageSimState,
  projectSite: VillageSiteDefinition,
  subjectSite: VillageSiteDefinition,
  store: VillageStoreState
): number {
  if (subjectSite.rule.type !== "produce") return 0;
  const originNodeId = subjectSite.nodeIds[0];
  if (!originNodeId) return 0;
  const storeCost = distanceEdges(
    state,
    state.graph,
    originNodeId,
    store.nodeId
  );
  if (storeCost === null) return 0;
  const projectCost = bestRouteCost(
    state,
    state.graph,
    originNodeId,
    projectSite.nodeIds
  );
  if (projectCost === null) return 0;
  const savedEdges = storeCost - projectCost;
  if (savedEdges <= EPSILON) return 0;
  return roundTime(savedEdges * state.config.edgeTravelSeconds);
}

export interface RetireEligibility {
  readonly eligible: boolean;
  readonly reason: string;
}

function taskReferencesSite(
  task: VillageResidentTask,
  siteId: string
): boolean {
  switch (task.kind) {
    case "idle":
      return false;
    case "work":
      return task.siteId === siteId || task.inputStoreId === siteId;
    case "deliver":
    case "eat":
      return task.storeId === siteId;
    case "handoff":
      return task.siteId === siteId || task.storeId === siteId;
  }
}

function residentDependsOnSite(
  resident: VillageResident,
  site: VillageSiteDefinition
): boolean {
  if (taskReferencesSite(resident.task, site.id)) return true;
  if (
    resident.travel &&
    site.nodeIds.includes(resident.travel.targetNodeId)
  ) {
    return true;
  }
  if (site.rule.type === "home" && site.nodeIds.includes(resident.homeNodeId)) {
    return true;
  }
  if (site.rule.type === "produce") {
    for (const lot of resident.carriedLots) {
      if (lot.siteId === site.id && cargoTotal(normalizeCargo(lot.cargo)) > EPSILON) {
        return true;
      }
    }
  }
  return false;
}

function sameCargo(left: Cargo, right: Cargo): boolean {
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  for (let index = 0; index < leftKeys.length; index += 1) {
    const key = leftKeys[index]!;
    if (key !== rightKeys[index]) return false;
    if (Math.abs(left[key]! - right[key]!) > EPSILON) return false;
  }
  return true;
}

export function retireEligibility(
  state: VillageSimState,
  subjectSite: VillageSiteDefinition
): RetireEligibility {
  if (state.community.retiredSubjects.includes(subjectSite.id)) {
    return { eligible: false, reason: "already_retired" };
  }
  if (
    subjectSite.rule.type !== "store" &&
    subjectSite.rule.type !== "produce" &&
    subjectSite.rule.type !== "home"
  ) {
    return { eligible: false, reason: "unsupported_subject" };
  }
  const runtime = state.siteStates[subjectSite.id];
  if (runtime && runtime.progressSeconds > EPSILON) {
    return { eligible: false, reason: "site_in_progress" };
  }
  for (const resident of state.residents) {
    if (residentDependsOnSite(resident, subjectSite)) {
      return { eligible: false, reason: "resident_dependence" };
    }
  }
  for (const commitment of state.commitments) {
    if (commitment.storeId === subjectSite.id) {
      return { eligible: false, reason: "active_commitments" };
    }
  }
  if (subjectSite.rule.type === "store") {
    const store = state.stores.find((entry) => entry.siteId === subjectSite.id);
    if (store && cargoTotal(normalizeCargo(store.cargo)) > EPSILON) {
      return { eligible: false, reason: "has_stock" };
    }
    const otherStore = state.sites.some(
      (site) => site.id !== subjectSite.id && site.rule.type === "store"
    );
    if (!otherStore) return { eligible: false, reason: "only_store" };
  } else if (subjectSite.rule.type === "produce") {
    const outputs = subjectSite.rule.outputs;
    const otherProducer = state.sites.some(
      (site) =>
        site.id !== subjectSite.id &&
        site.rule.type === "produce" &&
        sameCargo(site.rule.outputs, outputs)
    );
    if (!otherProducer) return { eligible: false, reason: "not_surplus" };
  } else if (subjectSite.rule.type === "home") {
    const occupancy = state.residents.filter((resident) =>
      subjectSite.nodeIds.includes(resident.homeNodeId)
    ).length;
    if (occupancy > 0) return { eligible: false, reason: "home_occupied" };
    const otherHome = state.sites.some(
      (site) => site.id !== subjectSite.id && site.rule.type === "home"
    );
    if (!otherHome) return { eligible: false, reason: "not_surplus" };
  }
  return { eligible: true, reason: "ok" };
}

// ---------------------------------------------------------------------------
// Need summary
// ---------------------------------------------------------------------------

export function summarizeCommunityNeed(
  state: VillageSimState,
  site: VillageSiteDefinition
): VillageCommunityNeedObservation | null {
  if (site.rule.type !== "project" || !site.rule.community) return null;
  const need = site.rule.community;
  const subjectSiteId = communityNeedSubjectSiteId(need);
  const threshold = communityNeedThreshold(need);
  const { observed, contributors } = aggregateNeedEvidence(state, site, need);
  let reason = "ok";
  if (contributors.length < MIN_CONTRIBUTORS) {
    reason =
      contributors.length === 0 ? "no_evidence" : "needs_second_contributor";
  } else if (observed + EPSILON < threshold) {
    reason = "insufficient_evidence";
  }
  if (reason === "ok") {
    switch (need.kind) {
      case "haul": {
        const subject = findSiteById(state, need.siteId);
        if (!subject) {
          reason = "subject_missing";
        } else if (subject.rule.type !== "produce") {
          reason = "unsupported_subject";
        } else {
          const anyBenefit = state.stores.some(
            (store) => haulSecondsSavedForProject(state, site, subject, store) > EPSILON
          );
          if (!anyBenefit) reason = "no_route_benefit";
        }
        break;
      }
      case "water": {
        const subject = findSiteById(state, need.siteId);
        if (!subject) {
          reason = "subject_missing";
        } else if (subject.rule.type !== "produce" || !subject.rule.water) {
          reason = "not_water_dependent";
        } else if (subject.rule.water.irrigated) {
          reason = "already_irrigated";
        } else if (!waterSubjectSupportsJourney(state, subject)) {
          reason = "water_source_unreachable";
        }
        break;
      }
      case "protection": {
        const subject = findSiteById(state, need.siteId);
        if (!subject) {
          reason = "subject_missing";
        } else if (subject.exposure === false) {
          reason = "subject_not_exposed";
        }
        break;
      }
      case "retire": {
        const subject = findSiteById(state, need.siteId);
        if (!subject) {
          reason = "subject_missing";
        } else {
          const eligibility = retireEligibility(state, subject);
          if (!eligibility.eligible) reason = eligibility.reason;
        }
        break;
      }
      case "housing": {
        const upgrade = need.scope === "upgrade";
        if (!upgrade && !housingSustained(state)) {
          reason = "housing_not_sustained";
        } else {
          const condition = housingCondition(state);
          if (!condition.pressure) reason = "no_housing_pressure";
          else if (!condition.foodAdequate) reason = "food_not_adequate";
        }
        break;
      }
      case "trade": {
        const eligibility = villageTradeEligibility(state, need.tradeId);
        if (!eligibility.eligible) {
          reason = eligibility.reason ?? "trade_not_eligible";
        }
        break;
      }
      case "trade-upgrade": {
        const eligibility = villageTradeUpgradeEligibility(
          state,
          need.siteId,
          need.tier
        );
        if (!eligibility.eligible) {
          reason = eligibility.reason ?? "trade_upgrade_not_ready";
        }
        break;
      }
      case "food": {
        if (!foodGapSustained(state)) {
          const condition = foodGapCondition(state);
          reason = !condition.gap
            ? "no_food_gap"
            : !condition.producerWorking
              ? "no_working_producer"
              : !condition.access
                ? "no_food_access"
                : "food_gap_not_sustained";
        } else {
          const condition = foodGapCondition(state);
          if (!condition.gap) reason = "no_food_gap";
          else if (!condition.producerWorking) reason = "no_working_producer";
          else if (!condition.access) reason = "no_food_access";
        }
        break;
      }
    }
  }
  if (
    reason === "ok" &&
    site.rule.type === "project" &&
    !projectMinimumFootfallSatisfied(state.landHistory, state, site.rule)
  ) {
    reason = "minimum_footfall_not_met";
  }
  const observationContributors = contributors.map((contributor) => ({
    residentId: contributor.residentId,
    amount: contributor.amount,
    observationCount: contributor.observationCount,
    lastEvidenceId: contributor.lastEvidenceId,
  }));
  return {
    kind: need.kind,
    subjectSiteId,
    threshold,
    observed,
    contributors: observationContributors,
    satisfied: reason === "ok",
    reason,
  };
}

// ---------------------------------------------------------------------------
// Resident-driven evidence recording
// ---------------------------------------------------------------------------

export interface DeliveryEvidenceInput {
  readonly residentId: string;
  readonly store: VillageStoreState;
  readonly lots: readonly VillageCarriedLot[];
  readonly causeEventId: string;
}

export function recordDeliveryHaulEvidence(
  state: VillageSimState,
  input: DeliveryEvidenceInput
): void {
  const origins = new Map<string, number>();
  for (const lot of input.lots) {
    const quantity = cargoTotal(normalizeCargo(lot.cargo));
    if (quantity <= EPSILON) continue;
    origins.set(lot.siteId, (origins.get(lot.siteId) ?? 0) + quantity);
  }
  for (const [originSiteId, quantity] of [...origins.entries()].sort(
    ([left], [right]) => compareText(left, right)
  )) {
    const subject = findSiteById(state, originSiteId);
    if (!subject || subject.rule.type !== "produce") continue;
    for (const projectSite of [...state.sites].sort((left, right) =>
      compareText(left.id, right.id)
    )) {
      if (!isCommunityProject(projectSite)) continue;
      const need = projectSite.rule.community;
      if (need.kind !== "haul" || need.siteId !== originSiteId) continue;
      if (isCommunityCompletionBlocked(state, projectSite)) continue;
      const savedSeconds = haulSecondsSavedForProject(
        state,
        projectSite,
        subject,
        input.store
      );
      if (savedSeconds <= EPSILON) continue;
      recordCommunityEvidence(state, {
        projectSiteId: projectSite.id,
        need,
        residentId: input.residentId,
        amount: savedSeconds,
        causeEventId: input.causeEventId,
        summary: `${input.residentId} delivered ${quantity} from ${originSiteId} to ${input.store.siteId}; ${projectSite.id} would save ${savedSeconds}s`,
        mode: "append",
      });
    }
    const waterSaved = waterSecondsSavedForSubject(state, subject);
    if (waterSaved <= EPSILON) continue;
    for (const projectSite of [...state.sites].sort((left, right) =>
      compareText(left.id, right.id)
    )) {
      if (!isCommunityProject(projectSite)) continue;
      const need = projectSite.rule.community;
      if (need.kind !== "water" || need.siteId !== originSiteId) continue;
      if (isCommunityCompletionBlocked(state, projectSite)) continue;
      recordCommunityEvidence(state, {
        projectSiteId: projectSite.id,
        need,
        residentId: input.residentId,
        amount: waterSaved,
        causeEventId: input.causeEventId,
        summary: `${input.residentId} delivered ${quantity} from ${originSiteId} to ${input.store.siteId} while ${originSiteId} needed watering; ${projectSite.id} would save ${waterSaved}s`,
        mode: "append",
      });
    }
  }
}

export interface WateringEvidenceInput {
  readonly residentId: string;
  readonly site: VillageSiteDefinition;
  readonly sourceNodeId: string;
  readonly causeEventId: string | null;
}

export function recordWateringEvidence(
  state: VillageSimState,
  input: WateringEvidenceInput
): void {
  const subject = findSiteById(state, input.site.id);
  if (!subject) return;
  const savedSeconds = waterSecondsSavedForSubject(
    state,
    subject,
    input.sourceNodeId
  );
  if (savedSeconds <= EPSILON) return;
  for (const projectSite of [...state.sites].sort((left, right) =>
    compareText(left.id, right.id)
  )) {
    if (!isCommunityProject(projectSite)) continue;
    const need = projectSite.rule.community;
    if (need.kind !== "water" || need.siteId !== subject.id) continue;
    if (isCommunityCompletionBlocked(state, projectSite)) continue;
    recordCommunityEvidence(state, {
      projectSiteId: projectSite.id,
      need,
      residentId: input.residentId,
      amount: savedSeconds,
      causeEventId: input.causeEventId,
      summary: `${input.residentId} completed watering trip from ${input.sourceNodeId} to ${subject.id}; ${projectSite.id} would save ${savedSeconds}s`,
      mode: "append",
    });
  }
}

export interface ProtectionBeforeSnapshot {
  readonly graph: VillageGraph;
  readonly sites: readonly VillageSiteDefinition[];
  readonly residents: readonly VillageResident[];
}

function sameRoutePath(left: VillageRoute, right: VillageRoute): boolean {
  if (left.nodeIds.length !== right.nodeIds.length) return false;
  if (left.edgeIds.length !== right.edgeIds.length) return false;
  for (let index = 0; index < left.nodeIds.length; index += 1) {
    if (left.nodeIds[index] !== right.nodeIds[index]) return false;
    if (left.edgeIds[index] !== right.edgeIds[index]) return false;
  }
  return true;
}

function taskTiedToSubject(
  task: VillageResidentTask,
  subject: VillageSiteDefinition
): boolean {
  if (taskReferencesSite(task, subject.id)) return true;
  if (
    task.kind === "work" &&
    subject.nodeIds.includes(task.workNodeId)
  ) {
    return true;
  }
  return false;
}

function taskIdentityKey(task: VillageResidentTask): string {
  switch (task.kind) {
    case "idle":
      return `idle:${task.reason}`;
    case "eat":
      return `eat:${task.storeId}:${task.commitmentId}`;
    case "deliver":
      return `deliver:${task.storeId}`;
    case "work":
      return `work:${task.siteId}:${task.workNodeId}:${task.phase}`;
    case "handoff":
      return `handoff:${task.siteId}:${task.workNodeId}:${task.storeId}`;
  }
}

function subjectServiceTarget(
  resident: VillageResident,
  subject: VillageSiteDefinition
): string | null {
  const subjectNodeIds = new Set(subject.nodeIds);
  if (resident.travel && subjectNodeIds.has(resident.travel.targetNodeId)) {
    return resident.travel.targetNodeId;
  }
  const task = resident.task;
  switch (task.kind) {
    case "idle":
      return null;
    case "eat":
    case "deliver":
      return task.storeId === subject.id ? subject.nodeIds[0] ?? null : null;
    case "work":
      if (task.siteId === subject.id) {
        return task.workNodeId || subject.nodeIds[0] || null;
      }
      if (task.inputStoreId === subject.id) {
        return subject.nodeIds[0] ?? null;
      }
      return null;
    case "handoff":
      if (task.siteId === subject.id || task.storeId === subject.id) {
        return task.workNodeId || subject.nodeIds[0] || null;
      }
      return null;
  }
}

/**
 * Records protection evidence from an accepted environment topology change.
 * Only actual active services/routes to the exposed subject are counted; there
 * is no ambient hazard or weather model in this slice.
 */
export function recordProtectionDisruptions(
  state: VillageSimState,
  before: ProtectionBeforeSnapshot,
  causeEventId: string
): void {
  const projects = [...state.sites]
    .filter((site) => isCommunityProject(site))
    .sort((left, right) => compareText(left.id, right.id));
  const subjectsById = new Map<string, VillageSiteDefinition>();
  for (const project of projects) {
    if (!isCommunityProject(project)) continue;
    const need = project.rule.community;
    if (need.kind !== "protection") continue;
    const subject = findSiteById(state, need.siteId);
    if (!subject || subject.exposure === false) continue;
    subjectsById.set(subject.id, subject);
  }
  if (subjectsById.size === 0) return;
  const subjectIds = [...subjectsById.keys()].sort(compareText);
  for (const resident of before.residents) {
    for (const subjectId of subjectIds) {
      const subject = subjectsById.get(subjectId)!;
      const target = subjectServiceTarget(resident, subject);
      const tied = taskTiedToSubject(resident.task, subject);
      if (target === null && !tied) continue;
      let routeDisrupted = false;
      if (target !== null) {
        const oldRoute = findVillageRoute(
          before.graph,
          resident.nodeId,
          target
        );
        const newRoute = findVillageRoute(
          state.graph,
          resident.nodeId,
          target
        );
        if (oldRoute !== null) {
          if (
            newRoute === null ||
            !sameRoutePath(oldRoute, newRoute) ||
            Math.abs(
              villageRouteCost(state.graph, newRoute) -
                villageRouteCost(before.graph, oldRoute)
            ) > EPSILON
          ) {
            routeDisrupted = true;
          }
        }
      }
      const afterResident = state.residents.find(
        (entry) => entry.id === resident.id
      );
      const taskDisrupted =
        tied &&
        afterResident !== undefined &&
        taskIdentityKey(afterResident.task) !==
          taskIdentityKey(resident.task);
      if (!routeDisrupted && !taskDisrupted) continue;
      for (const project of projects) {
        if (!isCommunityProject(project)) continue;
        const need = project.rule.community;
        if (need.kind !== "protection" || need.siteId !== subjectId) continue;
        if (isCommunityCompletionBlocked(state, project)) continue;
        recordCommunityEvidence(state, {
          projectSiteId: project.id,
          need,
          residentId: resident.id,
          amount: 1,
          causeEventId,
          summary:
            `${resident.id} service to exposed ${subjectId} disrupted by environment change` +
            (taskDisrupted ? " (task interrupted)" : " (route changed)"),
          mode: "append",
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Completion suppression and reset helpers
// ---------------------------------------------------------------------------

export function isCommunityCompletionBlocked(
  state: VillageSimState,
  site: VillageSiteDefinition
): boolean {
  if (
    site.rule.type !== "project" ||
    site.rule.completion.kind !== "place_change"
  ) {
    return false;
  }
  const completion = site.rule.completion;
  if (state.community.completedChanges.includes(completion.changeId)) {
    return true;
  }
  return state.pendingCompletions.some(
    (pending) =>
      pending.siteId === site.id ||
      (pending.kind === "place_change" &&
        pending.changeId === completion.changeId)
  );
}

export function recordCommunityProjectCompletion(
  state: VillageSimState,
  site: VillageSiteDefinition
): void {
  if (!isCommunityProject(site)) return;
  const completion = site.rule.completion;
  if (!state.community.completedChanges.includes(completion.changeId)) {
    state.community.completedChanges.push(completion.changeId);
  }
  if (site.rule.community.kind === "retire") {
    const subjectId = site.rule.community.siteId;
    if (!state.community.retiredSubjects.includes(subjectId)) {
      state.community.retiredSubjects.push(subjectId);
    }
  }
  state.community.evidence = state.community.evidence.filter(
    (entry) => entry.projectSiteId !== site.id
  );
}

export function communityProjectWorkProblem(
  state: VillageSimState,
  site: VillageSiteDefinition
): string | null {
  if (!isCommunityProject(site)) return null;
  if (isCommunityCompletionBlocked(state, site)) {
    return "project_not_needed";
  }
  const summary = summarizeCommunityNeed(state, site);
  if (!summary) return "community_need_missing";
  if (!summary.satisfied) return summary.reason;
  return null;
}

// ---------------------------------------------------------------------------
// Cadence refresh and lifecycle evaluation
// ---------------------------------------------------------------------------

function refreshPeriodicEvidence(state: VillageSimState): void {
  const projects = [...state.sites]
    .filter((site) => isCommunityProject(site))
    .sort((left, right) => compareText(left.id, right.id));
  const homes = homeSites(state);
  const homeNodes = homes.flatMap((home) => home.nodeIds);
  for (const projectSite of projects) {
    if (!isCommunityProject(projectSite)) continue;
    if (isCommunityCompletionBlocked(state, projectSite)) continue;
    const need = projectSite.rule.community;
    if (need.kind === "housing") {
      const upgrade = need.scope === "upgrade";
      if (!upgrade && !housingSustained(state)) continue;
      if (upgrade) {
        const condition = housingCondition(state);
        if (!condition.pressure || !condition.foodAdequate) continue;
      }
      const upgradeEvidenceAmount =
        upgrade && homeSites(state).length >= 3 ? 2 : 1;
      for (const resident of [...state.residents].sort((left, right) =>
        compareText(left.id, right.id)
      )) {
        if (resident.travel !== null) continue;
        if (!homeNodes.includes(resident.homeNodeId)) continue;
        recordCommunityEvidence(state, {
          projectSiteId: projectSite.id,
          need,
          residentId: resident.id,
          amount: upgradeEvidenceAmount,
          causeEventId: resident.lastEventId ?? resident.pendingCauseEventId ?? state.lastEventId,
          summary: `${resident.id} observes sustained food adequacy and crowded home at ${resident.homeNodeId}`,
          mode: "refresh",
        });
      }
    } else if (need.kind === "food") {
      if (!foodGapSustained(state) || !foodGapCondition(state).met) continue;
      for (const resident of [...state.residents].sort((left, right) =>
        compareText(left.id, right.id)
      )) {
        if (resident.travel !== null) continue;
        const grounded =
          resident.task.kind === "idle" ||
          (resident.task.kind === "work" && resident.task.phase === "working");
        if (!grounded) continue;
        recordCommunityEvidence(state, {
          projectSiteId: projectSite.id,
          need,
          residentId: resident.id,
          amount: 1,
          causeEventId: resident.lastEventId ?? resident.pendingCauseEventId ?? state.lastEventId,
          summary: `${resident.id} observes sustained per-capita food gap with active producers`,
          mode: "refresh",
        });
      }
    } else if (need.kind === "trade") {
      if (!villageTradeEligibility(state, need.tradeId).eligible) continue;
      for (const resident of [...state.residents].sort((left, right) =>
        compareText(left.id, right.id)
      )) {
        if (resident.travel !== null) continue;
        recordCommunityEvidence(state, {
          projectSiteId: projectSite.id,
          need,
          residentId: resident.id,
          amount: 1,
          causeEventId: resident.lastEventId ?? resident.pendingCauseEventId ?? state.lastEventId,
          summary: `${resident.id} observes the village ready for ${need.tradeId}`,
          mode: "refresh",
        });
      }
    } else if (need.kind === "trade-upgrade") {
      if (
        !villageTradeUpgradeEligibility(state, need.siteId, need.tier).eligible
      ) {
        continue;
      }
      const subject = findSiteById(state, need.siteId);
      for (const resident of [...state.residents].sort((left, right) =>
        compareText(left.id, right.id)
      )) {
        if (resident.travel !== null) continue;
        recordCommunityEvidence(state, {
          projectSiteId: projectSite.id,
          need,
          residentId: resident.id,
          amount: 1,
          causeEventId: resident.lastEventId ?? resident.pendingCauseEventId ?? state.lastEventId,
          summary: `${resident.id} sees ${subject?.kind ?? "trade"} ready to grow to tier ${need.tier}`,
          mode: "refresh",
        });
      }
    } else if (need.kind === "retire") {
      const project = state.projects[projectSite.id];
      if (!project) continue;
      const community = ensureProjectCommunity(project);
      const subject = findSiteById(state, need.siteId);
      if (!subject || !retireEligibility(state, subject).eligible) {
        if (community.retirementIdleSinceSeconds !== null) {
          community.retirementIdleSinceSeconds = null;
          state.community.evidence = state.community.evidence.filter(
            (entry) => entry.projectSiteId !== projectSite.id
          );
        }
        continue;
      }
      community.retirementIdleSinceSeconds ??= state.elapsedSeconds;
      // Give a new or newly quiet service time to find users before reclaiming its site.
      if (state.elapsedSeconds - community.retirementIdleSinceSeconds < 20 - EPSILON) continue;
      for (const resident of [...state.residents].sort((left, right) =>
        compareText(left.id, right.id)
      )) {
        if (resident.task.kind !== "idle" || resident.travel !== null) continue;
        if (residentDependsOnSite(resident, subject)) continue;
        recordCommunityEvidence(state, {
          projectSiteId: projectSite.id,
          need,
          residentId: resident.id,
          amount: 1,
          causeEventId: resident.lastEventId ?? resident.pendingCauseEventId ?? state.lastEventId,
          summary: `${resident.id} observes inactive surplus ${subject.id}`,
          mode: "refresh",
        });
      }
    }
  }
}

function pickProposer(contributors: readonly AggregatedContributor[]): AggregatedContributor | null {
  if (contributors.length === 0) return null;
  return [...contributors].sort((left, right) => {
    const byAmount = right.amount - left.amount;
    return Math.abs(byAmount) > EPSILON
      ? byAmount
      : compareText(left.residentId, right.residentId);
  })[0]!;
}

function pickSupporter(
  contributors: readonly AggregatedContributor[],
  proposerId: string
): AggregatedContributor | null {
  const candidates = contributors
    .filter((contributor) => contributor.residentId !== proposerId)
    .sort((left, right) => {
      const byAmount = right.amount - left.amount;
      return Math.abs(byAmount) > EPSILON
        ? byAmount
        : compareText(left.residentId, right.residentId);
    });
  return candidates[0] ?? null;
}

function latestContributorCause(
  contributor: AggregatedContributor,
  fallback: string | null
): string | null {
  return contributor.lastEvidence.causeEventId ?? fallback;
}

function ensureProjectCommunity(
  project: VillageProjectState
): VillageProjectCommunityState {
  if (!project.community) {
    project.community = createProjectCommunityState();
  }
  return project.community;
}

function resetProjectSelection(
  project: VillageProjectState,
  phase: "cancelled"
): void {
  project.selected = false;
  project.selectedEventId = null;
  project.phase = phase;
}

function competitionLimitForNeed(
  state: VillageSimState,
  need: VillageCommunityNeed
): number {
  if (need.kind !== "housing") return 1;
  const crowded =
    villageCensusPopulation(state) >= villageHousingCapacity(state.sites);
  if (!crowded) return 1;
  if (need.scope === "upgrade") return 2;
  return homeSites(state).length < 4 ? 2 : 1;
}

function selectionEntries(
  selectedByCompetition: Map<string, string[]>,
  key: string
): string[] {
  return selectedByCompetition.get(key) ?? [];
}

function removeCompetitionSelection(
  selectedByCompetition: Map<string, string[]>,
  key: string,
  siteId: string
): void {
  const entries = selectedByCompetition.get(key);
  if (!entries) return;
  const index = entries.indexOf(siteId);
  if (index >= 0) entries.splice(index, 1);
  if (entries.length === 0) selectedByCompetition.delete(key);
}

function clearProjectSupport(project: VillageProjectState): void {
  const community = ensureProjectCommunity(project);
  community.proposerId = null;
  community.proposalEventId = null;
  community.supportedEventId = null;
  community.supporters = [];
}

export function stepCommunity(
  state: VillageSimState,
  deps: CommunityStepDeps
): void {
  resetInactiveWaterEvidence(state);
  updateHousingSustained(state);
  updateFoodGapSustained(state);
  if (state.tick < state.community.nextEvaluationTick) return;
  const ticks = evaluationTicks(state.config);
  state.community.nextEvaluationTick = state.tick + ticks;
  pruneCommunityEvidence(state);
  refreshPeriodicEvidence(state);

  const sites = [...state.sites]
    .filter((site) => isCommunityProject(site))
    .sort((left, right) => compareText(left.id, right.id));
  const summaries = new Map<string, VillageCommunityNeedObservation>();
  for (const site of sites) {
    if (!isCommunityProject(site)) continue;
    const summary = summarizeCommunityNeed(state, site);
    if (summary) summaries.set(site.id, summary);
  }

  const selectedByCompetition = new Map<string, string[]>();
  for (const site of sites) {
    if (!isCommunityProject(site)) continue;
    const project = state.projects[site.id];
    if (!project) continue;
    if (project.selected) {
      const key = communityNeedCompetitionKey(site.rule.community);
      const entries = selectedByCompetition.get(key) ?? [];
      if (!entries.includes(site.id)) entries.push(site.id);
      selectedByCompetition.set(key, entries);
    }
  }
  for (const pending of state.pendingCompletions) {
    const pendingSite = sites.find(
      (site) =>
        isCommunityProject(site) &&
        (pending.siteId === site.id ||
          (pending.kind === "place_change" &&
            isCommunityProject(site) &&
            site.rule.completion.changeId === pending.changeId))
    );
    if (!pendingSite || !isCommunityProject(pendingSite)) continue;
    const key = communityNeedCompetitionKey(pendingSite.rule.community);
    const entries = selectedByCompetition.get(key) ?? [];
    const limit = competitionLimitForNeed(state, pendingSite.rule.community);
    if (!entries.includes(pendingSite.id) && entries.length < limit) {
      entries.push(pendingSite.id);
    }
    selectedByCompetition.set(key, entries);
  }

  for (const site of sites) {
    if (!isCommunityProject(site)) continue;
    const project = state.projects[site.id];
    if (!project) continue;
    const community = ensureProjectCommunity(project);
    const need = site.rule.community;
    const summary = summaries.get(site.id);
    if (!summary) continue;
    const nodeId = site.nodeIds[0] ?? null;

    if (isCommunityCompletionBlocked(state, site)) {
      if (project.phase === "proposed" || project.phase === "supported") {
        clearProjectSupport(project);
        project.phase = "gathering";
      }
      continue;
    }

    if (project.selected) {
      if (!summary.satisfied) {
        const causeId =
          community.supportedEventId ??
          community.proposalEventId ??
          state.lastEventId;
        const canceled = deps.emit(state, {
          kind: "project_canceled",
          causeId,
          actorId: community.proposerId,
          siteId: site.id,
          nodeId,
          summary: `${community.proposerId ?? "community"} canceled ${site.id}: ${summary.reason}`,
        });
        community.canceledEventId = canceled.id;
        resetProjectSelection(project, "cancelled");
        community.cooldownUntilSeconds = roundTime(
          state.elapsedSeconds + state.config.communityCancelCooldownSeconds
        );
        deps.cancelSiteWork(state, site.id, canceled.id, "community_need_lost");
        removeCompetitionSelection(
          selectedByCompetition,
          communityNeedCompetitionKey(need),
          site.id
        );
      }
      continue;
    }

    if (project.phase === "proposed" || project.phase === "supported") {
      if (!summary.satisfied) {
        const causeId =
          community.supportedEventId ??
          community.proposalEventId ??
          state.lastEventId;
        const canceled = deps.emit(state, {
          kind: "project_canceled",
          causeId,
          actorId: community.proposerId,
          siteId: site.id,
          nodeId,
          summary: `${community.proposerId ?? "community"} canceled ${site.id}: ${summary.reason}`,
        });
        community.canceledEventId = canceled.id;
        resetProjectSelection(project, "cancelled");
        community.cooldownUntilSeconds = roundTime(
          state.elapsedSeconds + state.config.communityCancelCooldownSeconds
        );
        continue;
      }
      if (project.phase === "proposed") {
        if (!community.proposerId) continue;
        const { contributors } = aggregateNeedEvidence(state, site, need);
        const supporter = pickSupporter(contributors, community.proposerId);
        if (!supporter) continue;
        const proposedCause = latestContributorCause(
          supporter,
          community.proposalEventId ?? state.lastEventId
        );
        const supported = deps.emit(state, {
          kind: "project_supported",
          causeId: proposedCause,
          actorId: supporter.residentId,
          counterpartyId: community.proposerId,
          siteId: site.id,
          nodeId,
          summary: `${supporter.residentId} supports ${community.proposerId}'s proposal ${site.id} from own evidence (${summary.observed}/${summary.threshold})`,
        });
        community.supportedEventId = supported.id;
        community.supporters = [
          ...community.supporters,
          {
            residentId: supporter.residentId,
            role: "supporter",
            eventId: supported.id,
            evidenceIds: supporter.evidenceIds,
            atSeconds: state.elapsedSeconds,
          },
        ];
        project.phase = "supported";
        continue;
      }
      // phase === supported -> select unless the competition slots are full.
      const competitionKey = communityNeedCompetitionKey(need);
      const entries = selectionEntries(selectedByCompetition, competitionKey);
      const limit = competitionLimitForNeed(state, need);
      const winner = entries.find((entry) => entry !== site.id);
      if (entries.length >= limit && winner !== undefined) {
        const causeId = community.supportedEventId ?? community.proposalEventId ?? state.lastEventId;
        const canceled = deps.emit(state, {
          kind: "project_canceled",
          causeId,
          actorId: community.proposerId,
          siteId: site.id,
          nodeId,
          summary: `${community.proposerId ?? "community"} canceled ${site.id}: competing_project_selected (${winner})`,
        });
        community.canceledEventId = canceled.id;
        resetProjectSelection(project, "cancelled");
        community.cooldownUntilSeconds = roundTime(
          state.elapsedSeconds + state.config.communityCancelCooldownSeconds
        );
        continue;
      }
      const selected = deps.emit(state, {
        kind: "project_selected",
        causeId: community.supportedEventId ?? community.proposalEventId,
        actorId: community.proposerId,
        siteId: site.id,
        nodeId,
        summary: `${community.proposerId ?? "community"} selected ${site.id} (${need.kind}) after ${summary.contributors.length} contributors and ${summary.observed}/${summary.threshold} evidence`,
      });
      project.selected = true;
      project.selectedEventId = selected.id;
      project.phase = "selected";
      if (!entries.includes(site.id)) entries.push(site.id);
      selectedByCompetition.set(competitionKey, entries);
      for (const support of community.supporters) {
        const resident = state.residents.find(
          (entry) => entry.id === support.residentId
        );
        if (resident && resident.task.kind === "idle") {
          resident.pendingCauseEventId = selected.id;
        }
      }
      continue;
    }

    if (project.phase !== "gathering" && project.phase !== "cancelled") {
      continue;
    }
    if (community.cooldownUntilSeconds > state.elapsedSeconds + EPSILON) continue;
    if (!summary.satisfied) continue;
    const competitionKey = communityNeedCompetitionKey(need);
    const selectedEntries = selectionEntries(selectedByCompetition, competitionKey);
    if (selectedEntries.length >= competitionLimitForNeed(state, need)) continue;
    const { contributors } = aggregateNeedEvidence(state, site, need);
    const proposer = pickProposer(contributors);
    if (!proposer) continue;
    const causeId = latestContributorCause(proposer, state.lastEventId);
    const proposed = deps.emit(state, {
      kind: "project_proposed",
      causeId,
      actorId: proposer.residentId,
      siteId: site.id,
      nodeId,
      summary: `${proposer.residentId} proposed ${site.id} (${need.kind}) from own evidence (${proposer.amount})`,
    });
    community.proposerId = proposer.residentId;
    community.proposalEventId = proposed.id;
    community.supportedEventId = null;
    community.supporters = [
      {
        residentId: proposer.residentId,
        role: "proposer",
        eventId: proposed.id,
        evidenceIds: proposer.evidenceIds,
        atSeconds: state.elapsedSeconds,
      },
    ];
    community.cooldownUntilSeconds = 0;
    project.selected = false;
    project.selectedEventId = null;
    project.phase = "proposed";
  }
}
