/**
 * Test helpers for village simulation modules (kernel mocks).
 */

import { createCommunityState } from "../community";
import type { VillageIdleTaskKernel } from "../idleTasks";
import {
  DEFAULT_VILLAGE_CONFIG,
  VILLAGE_SCHEMA_VERSION,
  type VillageResident,
  type VillageSimState,
} from "../types";

type KernelKey = keyof VillageIdleTaskKernel;

/** Records idle-kernel method invocations for unit tests. */
export interface RecordingIdleTaskKernel extends VillageIdleTaskKernel {
  readonly calls: ReadonlyArray<{ readonly method: KernelKey; readonly args: unknown[] }>;
}

const defaultIdleTaskKernel = (): VillageIdleTaskKernel => {
  const noop = (): void => {};
  return {
    observeBlockedUsefulJourneys: noop,
    observeUnreachableDutyTargets: noop,
    findCarriedProjectCandidate: () => null,
    findBestStore: () => null,
    findProjectCandidate: () => null,
    findProductionCandidate: () => null,
    findStore: () => null,
    storeAvailableCovers: () => false,
    residentCapacityFree: () => 0,
    idleReasonWhenNoTask: () => "store_satisfied",
    setIdleReason: noop,
    ensureIdleRest: noop,
    startWorkTask: noop,
    startDeliverTask: noop,
    startEatTask: noop,
    travelTo: () => ({ ok: true }),
    mealNeeds: () => ({ food: 1 }),
  };
};

export function createRecordingIdleTaskKernel(
  overrides: Partial<VillageIdleTaskKernel> = {}
): RecordingIdleTaskKernel {
  const calls: Array<{ method: KernelKey; args: unknown[] }> = [];
  const base: VillageIdleTaskKernel = { ...defaultIdleTaskKernel(), ...overrides };
  const wrap = <K extends KernelKey>(method: K): VillageIdleTaskKernel[K] => {
    const impl = base[method];
    return ((...args: Parameters<VillageIdleTaskKernel[K]>) => {
      calls.push({ method, args: [...args] });
      return (impl as (...a: unknown[]) => unknown)(...args);
    }) as VillageIdleTaskKernel[K];
  };
  return {
    observeBlockedUsefulJourneys: wrap("observeBlockedUsefulJourneys"),
    observeUnreachableDutyTargets: wrap("observeUnreachableDutyTargets"),
    findCarriedProjectCandidate: wrap("findCarriedProjectCandidate"),
    findBestStore: wrap("findBestStore"),
    findProjectCandidate: wrap("findProjectCandidate"),
    findProductionCandidate: wrap("findProductionCandidate"),
    findStore: wrap("findStore"),
    storeAvailableCovers: wrap("storeAvailableCovers"),
    residentCapacityFree: wrap("residentCapacityFree"),
    idleReasonWhenNoTask: wrap("idleReasonWhenNoTask"),
    setIdleReason: wrap("setIdleReason"),
    ensureIdleRest: wrap("ensureIdleRest"),
    startWorkTask: wrap("startWorkTask"),
    startDeliverTask: wrap("startDeliverTask"),
    startEatTask: wrap("startEatTask"),
    travelTo: wrap("travelTo"),
    mealNeeds: wrap("mealNeeds"),
    get calls() {
      return calls;
    },
  };
}

export function residentIdle(
  partial: Partial<VillageResident> & Pick<VillageResident, "id">
): VillageResident {
  return {
    name: partial.name ?? partial.id,
    homeNodeId: partial.homeNodeId ?? "home",
    nodeId: partial.nodeId ?? "home",
    capacity: partial.capacity ?? 1,
    carried: partial.carried ?? {},
    carriedLots: partial.carriedLots ?? [],
    hunger: partial.hunger ?? 0,
    hungerEventId: partial.hungerEventId ?? null,
    task: partial.task ?? { kind: "idle", reason: "initial" },
    travel: partial.travel ?? null,
    pendingCauseEventId: partial.pendingCauseEventId ?? null,
    lastEventId: partial.lastEventId ?? null,
    nextDecisionTick: partial.nextDecisionTick ?? 0,
    lastDecisionEventId: partial.lastDecisionEventId ?? null,
    ...partial,
  };
}

export function minimalSimState(
  partial: Partial<VillageSimState> & Pick<VillageSimState, "residents">
): VillageSimState {
  const { residents, ...rest } = partial;
  return {
    schemaVersion: VILLAGE_SCHEMA_VERSION,
    seed: rest.seed ?? 42,
    tick: rest.tick ?? 0,
    elapsedSeconds: rest.elapsedSeconds ?? 0,
    tickEventSequence: rest.tickEventSequence ?? 0,
    nextCommitmentSequence: rest.nextCommitmentSequence ?? 0,
    graphVersion: rest.graphVersion ?? 0,
    environmentRevision: rest.environmentRevision ?? 0,
    environmentFactors: rest.environmentFactors ?? {},
    environmentLayoutFingerprint: rest.environmentLayoutFingerprint ?? "",
    pendingCompletions: rest.pendingCompletions ?? [],
    graph: rest.graph ?? { nodes: [], edges: [] },
    sites: rest.sites ?? [],
    siteStates: rest.siteStates ?? {},
    projects: rest.projects ?? {},
    community: rest.community ?? createCommunityState(DEFAULT_VILLAGE_CONFIG),
    stores: rest.stores ?? [],
    commitments: rest.commitments ?? [],
    config: rest.config ?? { ...DEFAULT_VILLAGE_CONFIG },
    ledger: rest.ledger ?? {
      initialStored: {},
      produced: {},
      delivered: {},
      withdrawn: {},
      consumed: {},
      lost: {},
    },
    events: rest.events ?? [],
    lastEventId: rest.lastEventId ?? null,
    residents,
  };
}