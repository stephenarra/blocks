/**
 * Idle resident task assignment for the village kernel.
 *
 * Carried cargo, utility-scored life and logistics-priority work share one
 * entry point (`assignIdleResidentTask`). When resident life is enabled and
 * utility AI is on, logistics and resident-life proposals compete in one
 * scored arena (`runUnifiedIdleArena`).
 */

import { cargoIsEmpty, normalizeCargo } from "./cargo";
import {
  buildEmergentUtilityContext,
  emergentSelectionForAdvertisement,
  emergentSelectionForExplore,
  resolveVillageEmergenceFlags,
  villageLogisticsProduceDutyBonus,
  villageLogisticsProjectDutyBonus,
  type VillageEmergentSelection,
} from "./emergence";
import {
  applyArenaDecisionTrace,
  recordDecisionTracesEnabled,
  type VillageArenaTraceProposal,
} from "./idleTrace";
import { filterKnownSites } from "./memory";
import {
  pickBestVillageTaskProposal,
  utilityAiCapabilityActive,
  type VillageTaskProposal,
} from "./decisions";
import {
  isVillageUtilityCandidateEligible,
  scoreVillageAdvertisement,
  scoreVillageExploreOption,
} from "./utility";
import { villageReactionInterruptsTask } from "./reactions";
import type {
  Cargo,
  VillageAdvertisementActionKind,
  VillageProduceRule,
  VillageProjectRule,
  VillageRepairEdgeRule,
  VillageResident,
  VillageSimState,
  VillageSiteDefinition,
  VillageStoreState,
} from "./types";

/** Idle reasons that trigger obstruction evidence and stay-put rest policy. */
export const UNREACHABLE_IDLE_REASONS: ReadonlySet<string> = new Set([
  "no_reachable_work",
  "no_reachable_store",
  "no_reachable_water",
  "no_reachable_nodes",
]);

const LOGISTICS_IDLE_SCORE = 0.01;
/** Keeps civic work competitive with utility-life scores (replaces retired 3/2 ranks). */
const LOGISTICS_PROJECT_BASE = 2;
const LOGISTICS_PRODUCE_BASE = 1;

export interface VillageWorkAssignment {
  readonly site: VillageSiteDefinition;
  readonly rule:
    | VillageProduceRule
    | VillageRepairEdgeRule
    | VillageProjectRule;
  readonly workNodeId: string;
  readonly inputStore: VillageStoreState | null;
  readonly inputs: Cargo;
  /** Travel-cost tie-break from candidate search (lower is better). */
  readonly score: number;
}

export interface VillageIdleTaskKernel {
  observeBlockedUsefulJourneys(
    state: VillageSimState,
    resident: VillageResident,
    causeEventId: string | null
  ): void;
  observeUnreachableDutyTargets(
    state: VillageSimState,
    resident: VillageResident,
    causeEventId: string | null
  ): void;
  findCarriedProjectCandidate(
    state: VillageSimState,
    resident: VillageResident
  ): VillageWorkAssignment | null;
  findBestStore(
    state: VillageSimState,
    resident: VillageResident
  ): { readonly store: VillageStoreState } | null;
  findProjectCandidate(
    state: VillageSimState,
    resident: VillageResident,
    siteIdFilter?: string
  ): VillageWorkAssignment | null;
  findProductionCandidate(
    state: VillageSimState,
    resident: VillageResident,
    siteIdFilter?: string
  ): VillageWorkAssignment | null;
  findStore(state: VillageSimState, siteId: string): VillageStoreState | null;
  storeAvailableCovers(
    state: VillageSimState,
    store: VillageStoreState,
    needs: Cargo
  ): boolean;
  residentCapacityFree(resident: VillageResident): number;
  idleReasonWhenNoTask(state: VillageSimState, resident: VillageResident): string;
  setIdleReason(
    state: VillageSimState,
    resident: VillageResident,
    reason: string
  ): void;
  ensureIdleRest(state: VillageSimState, resident: VillageResident): void;
  startWorkTask(
    state: VillageSimState,
    resident: VillageResident,
    assignment: VillageWorkAssignment
  ): void;
  startDeliverTask(
    state: VillageSimState,
    resident: VillageResident,
    store: VillageStoreState
  ): void;
  startEatTask(
    state: VillageSimState,
    resident: VillageResident,
    store: VillageStoreState
  ): void;
  travelTo(
    state: VillageSimState,
    resident: VillageResident,
    targetNodeId: string,
    causeEventId: string | null
  ): { readonly ok: boolean };
  mealNeeds(): Cargo;
}

type IdleArenaProposal = VillageTaskProposal & {
  readonly run: () => void;
};

type LogisticsIdleProposal = IdleArenaProposal & {
  readonly trace: VillageArenaTraceProposal;
};

export interface ResidentLifeIdleProposal extends VillageTaskProposal {
  readonly selection: VillageEmergentSelection;
}

/** Scored resident-life proposals competing in the same arena as logistics work. */
export function collectResidentLifeIdleProposals(
  context: ReturnType<typeof buildEmergentUtilityContext>
): ResidentLifeIdleProposal[] {
  const proposals: ResidentLifeIdleProposal[] = [];
  for (const candidate of context.candidates) {
    if (!isVillageUtilityCandidateEligible(candidate)) continue;
    const trace = scoreVillageAdvertisement(candidate, context.decisionInput);
    const advertisement = candidate.advertisement;
    proposals.push({
      capabilityId: "residentLife",
      score: trace.totalScore,
      reasonCode: advertisement.actionKind,
      proposalId: `life:${advertisement.id}`,
      selection: emergentSelectionForAdvertisement(context, candidate, trace),
    });
  }
  const explore = scoreVillageExploreOption(context.decisionInput);
  if (explore !== null) {
    proposals.push({
      capabilityId: "residentLife",
      score: explore.score,
      reasonCode: "explore",
      proposalId: `life:explore:${explore.nodeId}`,
      selection: emergentSelectionForExplore(context, explore),
    });
  }
  return proposals;
}

function logisticsRouteScore(candidate: VillageWorkAssignment): number {
  return Math.max(0, 1 / (1 + candidate.score));
}

function logisticsWorkScore(
  state: VillageSimState,
  kind: "project" | "produce",
  assignment: VillageWorkAssignment
): number {
  const base =
    kind === "project" ? LOGISTICS_PROJECT_BASE : LOGISTICS_PRODUCE_BASE;
  const duty =
    kind === "project"
      ? villageLogisticsProjectDutyBonus()
      : villageLogisticsProduceDutyBonus(state, assignment.site);
  return base + duty + logisticsRouteScore(assignment);
}

function logisticsArenaTrace(
  proposal: VillageTaskProposal,
  siteId: string,
  actionKind: VillageAdvertisementActionKind,
  dutyBonus?: number,
  travelCost?: number,
  advertisementId?: string
): VillageArenaTraceProposal {
  return {
    capabilityId: proposal.capabilityId,
    score: proposal.score,
    reasonCode: proposal.reasonCode,
    proposalId: proposal.proposalId,
    siteId,
    actionKind,
    ...(advertisementId !== undefined ? { advertisementId } : {}),
    ...(dutyBonus !== undefined ? { dutyBonus } : {}),
    ...(travelCost !== undefined ? { travelCost } : {}),
  };
}

function logisticsSiteIsKnown(
  state: VillageSimState,
  resident: VillageResident,
  siteId: string
): boolean {
  if (!utilityAiCapabilityActive(state)) return true;
  const flags = resolveVillageEmergenceFlags(state.config.emergence);
  if (!flags.localMemory || !resident.memory) return true;
  return filterKnownSites(state.sites, resident.memory).some(
    (site) => site.id === siteId
  );
}

/** @internal Exported for kernel unit tests. */
export function collectLogisticsIdleProposals(
  state: VillageSimState,
  resident: VillageResident,
  kernel: VillageIdleTaskKernel
): LogisticsIdleProposal[] {
  const proposals: LogisticsIdleProposal[] = [];
  const project = kernel.findProjectCandidate(state, resident);
  if (project && logisticsSiteIsKnown(state, resident, project.site.id)) {
    const projectDuty = villageLogisticsProjectDutyBonus();
    const projectScore = logisticsWorkScore(state, "project", project);
    const projectProposalId = `logistics:project:${project.site.id}`;
    proposals.push({
      capabilityId: "logistics",
      score: projectScore,
      reasonCode: "project",
      proposalId: projectProposalId,
      run: () => kernel.startWorkTask(state, resident, project),
      trace: logisticsArenaTrace(
        {
          capabilityId: "logistics",
          score: projectScore,
          reasonCode: "project",
          proposalId: projectProposalId,
        },
        project.site.id,
        "project",
        projectDuty,
        project.score,
        `${project.site.id}:project`
      ),
    });
  }
  const production = kernel.findProductionCandidate(state, resident);
  if (production && logisticsSiteIsKnown(state, resident, production.site.id)) {
    const produceDuty = villageLogisticsProduceDutyBonus(state, production.site);
    const produceScore = logisticsWorkScore(state, "produce", production);
    const produceProposalId = `logistics:produce:${production.site.id}`;
    proposals.push({
      capabilityId: "logistics",
      score: produceScore,
      reasonCode: "produce",
      proposalId: produceProposalId,
      run: () => kernel.startWorkTask(state, resident, production),
      trace: logisticsArenaTrace(
        {
          capabilityId: "logistics",
          score: produceScore,
          reasonCode: "produce",
          proposalId: produceProposalId,
        },
        production.site.id,
        "work",
        produceDuty,
        production.score,
        `${production.site.id}:work`
      ),
    });
  }
  const reason = kernel.idleReasonWhenNoTask(state, resident);
  proposals.push({
    capabilityId: "logistics",
    score: LOGISTICS_IDLE_SCORE,
    reasonCode: reason,
    proposalId: `logistics:idle:${reason}`,
    trace: logisticsArenaTrace(
      {
        capabilityId: "logistics",
        score: LOGISTICS_IDLE_SCORE,
        reasonCode: reason,
        proposalId: `logistics:idle:${reason}`,
      },
      "",
      "rest"
    ),
    run: () => {
      if (UNREACHABLE_IDLE_REASONS.has(reason)) {
        kernel.observeUnreachableDutyTargets(
          state,
          resident,
          resident.pendingCauseEventId ?? resident.lastEventId
        );
      }
      kernel.setIdleReason(state, resident, reason);
      kernel.ensureIdleRest(state, resident);
    },
  });
  return proposals;
}

export function runLogisticsArena(
  state: VillageSimState,
  resident: VillageResident,
  kernel: VillageIdleTaskKernel
): void {
  const proposals = collectLogisticsIdleProposals(state, resident, kernel);
  const best = pickBestVillageTaskProposal(proposals);
  if (best) {
    applyArenaDecisionTrace(
      state,
      resident,
      proposals.map((proposal) => proposal.trace),
      best.trace
    );
    best.run();
  }
}

const PERSONAL_LIFE_ACTIONS = new Set([
  "rest",
  "warm",
  "socialize",
  "eat",
  "explore",
]);

function runUnifiedIdleArena(
  state: VillageSimState,
  resident: VillageResident,
  kernel: VillageIdleTaskKernel
): void {
  const utilityContext = buildEmergentUtilityContext(state, resident);
  let logisticsProposals = collectLogisticsIdleProposals(
    state,
    resident,
    kernel
  );
  const utilityIntent = utilityContext.decision.intent;
  if (
    utilityIntent.kind === "advertisement" &&
    utilityIntent.actionKind !== null &&
    PERSONAL_LIFE_ACTIONS.has(utilityIntent.actionKind)
  ) {
    logisticsProposals = logisticsProposals.filter(
      (proposal) => proposal.reasonCode === "project"
    );
  }
  const lifeProposals = collectResidentLifeIdleProposals(utilityContext);
  const traceProposals: VillageArenaTraceProposal[] = logisticsProposals.map(
    (proposal) => proposal.trace
  );
  const proposals: IdleArenaProposal[] = [...logisticsProposals];
  for (const life of lifeProposals) {
    const selection = life.selection;
    const advertisement = selection.advertisement;
    const actionKind: VillageAdvertisementActionKind =
      life.reasonCode === "explore"
        ? "explore"
        : advertisement
          ? advertisement.actionKind
          : "rest";
    traceProposals.push({
      capabilityId: life.capabilityId,
      score: life.score,
      reasonCode: life.reasonCode,
      proposalId: life.proposalId,
      siteId: advertisement?.siteId ?? "",
      actionKind,
      ...(advertisement !== null && advertisement !== undefined
        ? { advertisementId: advertisement.id }
        : {}),
    });
    proposals.push({
      capabilityId: life.capabilityId,
      score: life.score,
      reasonCode: life.reasonCode,
      proposalId: life.proposalId,
      run: () => executeUtilitySelection(state, resident, selection, kernel),
    });
  }
  const best = pickBestVillageTaskProposal(proposals);
  if (!best) return;
  const lifeWinner = lifeProposals.find(
    (proposal) => proposal.proposalId === best.proposalId
  );
  if (lifeWinner !== undefined) {
  if (recordDecisionTracesEnabled(state)) {
    const utilityTrace = lifeWinner.selection.trace;
    resident.lastDecisionTrace = {
      ...utilityTrace,
      chosenProposalId: lifeWinner.proposalId,
      chosenCapabilityId: lifeWinner.capabilityId,
      chosenReasonCode: lifeWinner.reasonCode,
    };
  }
  } else {
    const winnerTrace =
      logisticsProposals.find(
        (proposal) => proposal.proposalId === best.proposalId
      )?.trace ?? null;
    applyArenaDecisionTrace(state, resident, traceProposals, winnerTrace);
  }
  best.run();
}

function runCarriedCargoAssignment(
  state: VillageSimState,
  resident: VillageResident,
  kernel: VillageIdleTaskKernel
): void {
  const carried = normalizeCargo(resident.carried);
  const carriedProject = kernel.findCarriedProjectCandidate(state, resident);
  const store = kernel.findBestStore(state, resident)?.store;
  const traceCandidates: VillageArenaTraceProposal[] = [];
  if (carriedProject) {
    traceCandidates.push(
      logisticsArenaTrace(
        {
          capabilityId: "logistics",
          score: 1,
          reasonCode: "carried_project",
          proposalId: `logistics:carried-project:${carriedProject.site.id}`,
        },
        carriedProject.site.id,
        "project"
      )
    );
  }
  if (store) {
    traceCandidates.push(
      logisticsArenaTrace(
        {
          capabilityId: "logistics",
          score: 0.9,
          reasonCode: "deliver",
          proposalId: `logistics:deliver:${store.siteId}`,
        },
        store.siteId,
        "deliver"
      )
    );
  }
  if (carriedProject) {
    applyArenaDecisionTrace(
      state,
      resident,
      traceCandidates,
      traceCandidates[0] ?? null
    );
    kernel.startWorkTask(state, resident, carriedProject);
    return;
  }
  if (store) {
    const deliverTrace = traceCandidates.find(
      (trace) => trace.reasonCode === "deliver"
    )!;
    applyArenaDecisionTrace(state, resident, traceCandidates, deliverTrace);
    kernel.startDeliverTask(state, resident, store);
    return;
  }
  const idleTrace = logisticsArenaTrace(
    {
      capabilityId: "logistics",
      score: LOGISTICS_IDLE_SCORE,
      reasonCode: "no_reachable_store",
      proposalId: "logistics:idle:no_reachable_store",
    },
    "",
    "rest"
  );
  applyArenaDecisionTrace(state, resident, [idleTrace], idleTrace);
  kernel.observeUnreachableDutyTargets(
    state,
    resident,
    resident.pendingCauseEventId ?? resident.lastEventId
  );
  kernel.setIdleReason(state, resident, "no_reachable_store");
  kernel.ensureIdleRest(state, resident);
}

function executeUtilitySelection(
  state: VillageSimState,
  resident: VillageResident,
  selection: VillageEmergentSelection,
  kernel: VillageIdleTaskKernel
): void {
  const carried = normalizeCargo(resident.carried);
  const fallbackIdleRest = (): void => {
    const reason = kernel.idleReasonWhenNoTask(state, resident);
    if (UNREACHABLE_IDLE_REASONS.has(reason)) {
      kernel.observeUnreachableDutyTargets(
        state,
        resident,
        resident.pendingCauseEventId ?? resident.lastEventId
      );
    }
    kernel.setIdleReason(state, resident, reason);
    kernel.ensureIdleRest(state, resident);
  };

  const intent = selection.decision.intent;
  if (intent.kind === "explore") {
    const targetNodeId = selection.targetNodeId ?? intent.targetNodeId;
    if (!targetNodeId) {
      fallbackIdleRest();
      return;
    }
    kernel.setIdleReason(state, resident, "exploring");
    resident.emergentAction = {
      advertisementId: "",
      siteId: "",
      actionKind: "explore",
      nodeId: targetNodeId,
      remainingSeconds: 0,
    };
    const causeId = resident.pendingCauseEventId ?? resident.lastEventId;
    const travel = kernel.travelTo(state, resident, targetNodeId, causeId);
    if (!travel.ok) {
      resident.emergentAction = null;
      fallbackIdleRest();
    }
    return;
  }

  const advertisement = selection.advertisement;
  if (!advertisement) {
    fallbackIdleRest();
    return;
  }
  const siteId = intent.siteId ?? advertisement.siteId;

  switch (intent.actionKind) {
    case "eat": {
      const store = kernel.findStore(state, siteId);
      if (
        store &&
        kernel.storeAvailableCovers(state, store, kernel.mealNeeds()) &&
        kernel.residentCapacityFree(resident) + 1e-6 >=
          Object.values(kernel.mealNeeds()).reduce((sum, n) => sum + n, 0)
      ) {
        kernel.startEatTask(state, resident, store);
      } else {
        fallbackIdleRest();
      }
      return;
    }
    case "work": {
      const production = kernel.findProductionCandidate(state, resident, siteId);
      if (production) {
        kernel.startWorkTask(state, resident, production);
      } else {
        fallbackIdleRest();
      }
      return;
    }
    case "project": {
      const project = kernel.findProjectCandidate(state, resident, siteId);
      if (project) {
        kernel.startWorkTask(state, resident, project);
      } else {
        fallbackIdleRest();
      }
      return;
    }
    case "deliver": {
      const store = kernel.findStore(state, siteId);
      if (store && !cargoIsEmpty(carried)) {
        kernel.startDeliverTask(state, resident, store);
      } else {
        fallbackIdleRest();
      }
      return;
    }
    case "rest": {
      kernel.setIdleReason(state, resident, "resting");
      kernel.ensureIdleRest(state, resident);
      return;
    }
    case "warm":
    case "socialize": {
      const targetNodeId = selection.targetNodeId ?? intent.targetNodeId;
      if (!targetNodeId) {
        fallbackIdleRest();
        return;
      }
      const reason = intent.actionKind === "warm" ? "warming" : "socializing";
      kernel.setIdleReason(state, resident, reason);
      resident.emergentAction = {
        advertisementId: advertisement.id,
        siteId: advertisement.siteId,
        actionKind: advertisement.actionKind,
        nodeId: targetNodeId,
        remainingSeconds: advertisement.durationSeconds,
      };
      const causeId = resident.pendingCauseEventId ?? resident.lastEventId;
      const travel = kernel.travelTo(state, resident, targetNodeId, causeId);
      if (!travel.ok) {
        resident.emergentAction = null;
        fallbackIdleRest();
      }
      return;
    }
    default:
      fallbackIdleRest();
  }
}

/**
 * Assign the next task for an idle resident. Kernel methods perform mutation
 * and events; this module owns capability routing only.
 */
export function assignIdleResidentTask(
  state: VillageSimState,
  resident: VillageResident,
  kernel: VillageIdleTaskKernel
): void {
  if (resident.task.kind !== "idle") return;
  kernel.observeBlockedUsefulJourneys(
    state,
    resident,
    resident.pendingCauseEventId ?? resident.lastEventId
  );

  const carried = normalizeCargo(resident.carried);
  if (!cargoIsEmpty(carried)) {
    runCarriedCargoAssignment(state, resident, kernel);
    return;
  }

  if (!utilityAiCapabilityActive(state)) {
    runLogisticsArena(state, resident, kernel);
    return;
  }

  if (resident.emergentAction) return;
  if (villageReactionInterruptsTask(resident.reaction)) return;

  runUnifiedIdleArena(state, resident, kernel);
}