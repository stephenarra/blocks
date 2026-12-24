/**
 * Repeatable headless Village community experiment.
 *
 * Compares the authored single-store place against a two-local-store place on
 * the same seed, layout and cohort, then applies one mid-run public-equivalent
 * bridge damage to both branches on the same fixed clock. Place setup and the
 * mid-run edit go through the shared village runtime/place resolver (typed
 * Store placements, public clear/damage edits, validated environment deltas);
 * stepping, full traces and matched-window event counts use the existing core
 * village harness. No simulation rule, policy, rumor or word-of-mouth state
 * is added by this experiment.
 *
 * Reports stay split into separate families (resident time, handoffs, work,
 * deliveries, site concentration, stock/ledger, response timing) with explicit
 * missing-versus-zero semantics and no composite score.
 */

import {
  VILLAGE_FIXED_STEP_SECONDS,
  cargoTotal,
  createVillageHarness,
  createVillageMetricValue,
  createVillageSimState,
  differenceVillageMetric,
  findVillageRoute,
  isVillageIdleTraceEvent,
  normalizeCargo,
  observeVillageSim,
  shareVillageMetric,
  villageLayoutFingerprint,
  type Cargo,
  type VillageEvent,
  type VillageEventKind,
  type VillageLayout,
  type VillageMetricDifference,
  type VillageMetricValue,
  type VillageResident,
  type VillageResidentInit,
  type VillageSimState,
} from "@blocks/core";

import { createVillageRuntime } from "./runtime";
import { VILLAGE_LAYOUT_IDS, type VillageLayoutId } from "./layouts";
import type { VillageCell, VillageRuntime } from "./sceneTypes";

export {
  VILLAGE_COMMUNITY_DEFAULT_DURATION_SECONDS,
  VILLAGE_COMMUNITY_DEFAULT_MID_RUN_SECONDS,
  VILLAGE_COMMUNITY_DEFAULT_SAMPLE_SECONDS,
  VILLAGE_COMMUNITY_EDIT_CAUSE_PREFIX,
  VILLAGE_COMMUNITY_EXPERIMENT_KIND,
  VILLAGE_COMMUNITY_EXPERIMENT_VERSION,
  VILLAGE_COMMUNITY_INITIAL_CARGO,
  VILLAGE_COMMUNITY_LOCAL_STORE_COUNT,
  VILLAGE_COMMUNITY_MID_RUN_CAUSE,
  VILLAGE_COMMUNITY_TARGET_STOCK,
  type SiteShareDifference,
  type VillageCommunityArm,
  type VillageCommunityBranchReport,
  type VillageCommunityBranchSetupReport,
  type VillageCommunityCargoDelta,
  type VillageCommunityCell,
  type VillageCommunityEventWindowInput,
  type VillageCommunityExperimentOptions,
  type VillageCommunityFirstDelivery,
  type VillageCommunityHandoffMetrics,
  type VillageCommunityLayoutReport,
  type VillageCommunityLayoutUnavailable,
  type VillageCommunityMidRunEdit,
  type VillageCommunityPartnerSequence,
  type VillageCommunityPostEditResponse,
  type VillageCommunityResidentResponse,
  type VillageCommunityResidentTime,
  type VillageCommunityResidentVisibleState,
  type VillageCommunityResponseSummary,
  type VillageCommunitySetupEdit,
  type VillageCommunitySiteConcentration,
  type VillageCommunitySiteShare,
  type VillageCommunitySnapshot,
  type VillageCommunityStoreSite,
  type VillageCommunityStoreSnapshot,
  type VillageCommunityWindowComparison,
  type VillageCommunityWindowMetrics,
} from "./communityExperimentTypes";

import {
  VILLAGE_COMMUNITY_DEFAULT_DURATION_SECONDS,
  VILLAGE_COMMUNITY_DEFAULT_MID_RUN_SECONDS,
  VILLAGE_COMMUNITY_DEFAULT_SAMPLE_SECONDS,
  VILLAGE_COMMUNITY_EDIT_CAUSE_PREFIX,
  VILLAGE_COMMUNITY_EXPERIMENT_KIND,
  VILLAGE_COMMUNITY_EXPERIMENT_VERSION,
  VILLAGE_COMMUNITY_INITIAL_CARGO,
  VILLAGE_COMMUNITY_LOCAL_STORE_COUNT,
  VILLAGE_COMMUNITY_MID_RUN_CAUSE,
  VILLAGE_COMMUNITY_TARGET_STOCK,
  type SiteShareDifference,
  type VillageCommunityArm,
  type VillageCommunityBranchReport,
  type VillageCommunityBranchSetupReport,
  type VillageCommunityCargoDelta,
  type VillageCommunityCell,
  type VillageCommunityEventWindowInput,
  type VillageCommunityExperimentOptions,
  type VillageCommunityFirstDelivery,
  type VillageCommunityHandoffMetrics,
  type VillageCommunityLayoutReport,
  type VillageCommunityLayoutUnavailable,
  type VillageCommunityMidRunEdit,
  type VillageCommunityPartnerSequence,
  type VillageCommunityPostEditResponse,
  type VillageCommunityResidentResponse,
  type VillageCommunityResidentTime,
  type VillageCommunityResidentVisibleState,
  type VillageCommunityResponseSummary,
  type VillageCommunitySetupEdit,
  type VillageCommunitySiteConcentration,
  type VillageCommunitySiteShare,
  type VillageCommunitySnapshot,
  type VillageCommunityStoreSite,
  type VillageCommunityStoreSnapshot,
  type VillageCommunityWindowComparison,
  type VillageCommunityWindowMetrics,
} from "./communityExperimentTypes";

interface BranchPlacePlan {
  readonly initialLayout: VillageLayout;
  readonly initialRevision: number;
  readonly initialFingerprint: string;
  readonly editedLayout: VillageLayout;
  readonly editedRevision: number;
  readonly stores: readonly VillageCommunityStoreSite[];
  readonly setupEdits: readonly VillageCommunitySetupEdit[];
  readonly initialStores: readonly {
    readonly siteId: string;
    readonly cargo: Cargo;
  }[];
  readonly initialStockMode: "primary-store-cargo" | "even-split-initial-stores";
  readonly midRunEdit: VillageCommunityMidRunEdit;
}

interface ResidentTimeAccumulator {
  ticks: number;
  walking: number;
  waiting: number;
  working: number;
  resting: number;
  helperWalking: number;
  helperWaiting: number;
  producerAwaitingHandoff: number;
}

function emptyResidentTimeAccumulator(): ResidentTimeAccumulator {
  return {
    ticks: 0,
    walking: 0,
    waiting: 0,
    working: 0,
    resting: 0,
    helperWalking: 0,
    helperWaiting: 0,
    producerAwaitingHandoff: 0,
  };
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function finiteSeconds(value: number): VillageMetricValue {
  return createVillageMetricValue(value, "seconds");
}

function finiteEvents(value: number): VillageMetricValue {
  return createVillageMetricValue(value, "events");
}

function unavailableMetric(
  unit: string,
  unavailableReason: string
): VillageMetricValue {
  return createVillageMetricValue(null, unit, { unavailableReason });
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function cloneCell(cell: VillageCell): VillageCommunityCell {
  return { x: cell.x, z: cell.z };
}

function cellKey(cell: VillageCell): string {
  return `${cell.x},${cell.z}`;
}

function residentActivity(
  resident: VillageResident
): "working" | "transit" | "resting" | "waiting" {
  if (resident.travel !== null) return "transit";
  if (resident.task.kind === "idle") return "resting";
  if (resident.task.kind === "work" && resident.task.phase === "working") {
    return "working";
  }
  return "waiting";
}

function accumulateResidentTime(
  accumulator: ResidentTimeAccumulator,
  residents: readonly VillageResident[],
  dtSeconds: number
): void {
  accumulator.ticks += 1;
  for (const resident of residents) {
    const activity = residentActivity(resident);
    if (activity === "transit") {
      accumulator.walking += dtSeconds;
      if (resident.task.kind === "handoff") {
        accumulator.helperWalking += dtSeconds;
      }
    } else if (activity === "waiting") {
      accumulator.waiting += dtSeconds;
      if (resident.task.kind === "handoff") {
        accumulator.helperWaiting += dtSeconds;
      }
      if (
        resident.task.kind === "work" &&
        resident.task.phase === "awaiting_handoff"
      ) {
        accumulator.producerAwaitingHandoff += dtSeconds;
      }
    } else if (activity === "working") {
      accumulator.working += dtSeconds;
    } else {
      accumulator.resting += dtSeconds;
    }
  }
}

function residentTimeFromAccumulator(
  accumulator: ResidentTimeAccumulator
): VillageCommunityResidentTime {
  return {
    ticks: createVillageMetricValue(accumulator.ticks, "ticks"),
    walking: finiteSeconds(accumulator.walking),
    waiting: finiteSeconds(accumulator.waiting),
    walkingPlusWaiting: finiteSeconds(
      accumulator.walking + accumulator.waiting
    ),
    working: finiteSeconds(accumulator.working),
    resting: finiteSeconds(accumulator.resting),
    helperWalking: finiteSeconds(accumulator.helperWalking),
    helperWaiting: finiteSeconds(accumulator.helperWaiting),
    producerAwaitingHandoff: finiteSeconds(
      accumulator.producerAwaitingHandoff
    ),
  };
}

function takeSnapshot(state: VillageSimState): VillageCommunitySnapshot {
  const observation = observeVillageSim(state);
  return {
    tick: observation.tick,
    elapsedSeconds: round4(observation.elapsedSeconds),
    stored: normalizeCargo(observation.totals.stored),
    carried: normalizeCargo(observation.totals.carried),
    committed: normalizeCargo(observation.totals.committed),
    available: normalizeCargo(observation.totals.available),
    produced: normalizeCargo(observation.ledger.produced),
    delivered: normalizeCargo(observation.ledger.delivered),
    withdrawn: normalizeCargo(observation.ledger.withdrawn),
    consumed: normalizeCargo(observation.ledger.consumed),
    lost: normalizeCargo(observation.ledger.lost),
    stores: observation.stores.map((store) => ({
      siteId: store.siteId,
      nodeId: store.nodeId,
      cargo: normalizeCargo(store.cargo),
      committed: normalizeCargo(store.committed),
      available: normalizeCargo(store.available),
    })),
  };
}

function cargoDelta(
  before: Cargo | null,
  after: Cargo | null
): Cargo | null {
  if (!before || !after) return null;
  const items = new Set([...Object.keys(before), ...Object.keys(after)]);
  const delta: Record<string, number> = {};
  for (const item of [...items].sort()) {
    const difference = (after[item] ?? 0) - (before[item] ?? 0);
    if (Math.abs(difference) > 1e-9) delta[item] = round4(difference);
  }
  return delta;
}

function splitCargoEvenly(
  cargo: Cargo,
  siteIds: readonly string[]
): readonly { siteId: string; cargo: Cargo }[] {
  if (siteIds.length === 0) return [];
  const records = siteIds.map((siteId) => ({
    siteId,
    values: {} as Record<string, number>,
  }));
  for (const [item, quantity] of Object.entries(normalizeCargo(cargo))) {
    const perStore = Math.floor((quantity / siteIds.length) * 1_000_000) / 1_000_000;
    let remaining = quantity;
    for (let index = 0; index < records.length; index += 1) {
      const amount =
        index === records.length - 1
          ? Math.round(remaining * 1_000_000) / 1_000_000
          : perStore;
      if (amount > 0) {
        records[index]!.values[item] = amount;
        remaining = Math.round((remaining - amount) * 1_000_000) / 1_000_000;
      }
    }
  }
  return records.map((record) => ({
    siteId: record.siteId,
    cargo: normalizeCargo(record.values),
  }));
}

function eventWithinWindow(
  event: VillageEvent,
  window: VillageCommunityEventWindowInput
): boolean {
  const epsilon = 1e-9;
  if (event.time < window.startSeconds - epsilon) return false;
  if (window.includeEnd) {
    return event.time <= window.endSeconds + epsilon;
  }
  return event.time < window.endSeconds - epsilon;
}

function siteKindFor(layout: VillageLayout, siteId: string): string {
  return (
    layout.sites.find((site) => site.id === siteId)?.kind ?? "unknown"
  );
}

function summarizeSiteConcentration(
  events: readonly VillageEvent[],
  layout: VillageLayout,
  options: {
    readonly metric: VillageCommunitySiteConcentration["metric"];
    readonly eventKind: VillageEventKind;
    readonly noEventsReason: string;
  }
): VillageCommunitySiteConcentration {
  const counts = new Map<string, number>();
  let total = 0;
  let excludedIdleEvents = 0;
  for (const event of events) {
    if (isVillageIdleTraceEvent(event)) {
      excludedIdleEvents += 1;
      continue;
    }
    if (event.kind !== options.eventKind) continue;
    const siteId = event.siteId ?? "unknown";
    counts.set(siteId, (counts.get(siteId) ?? 0) + 1);
    total += 1;
  }
  const sites: VillageCommunitySiteShare[] = [...counts.entries()]
    .sort(
      (left, right) =>
        right[1] - left[1] || compareText(left[0], right[0])
    )
    .map(([siteId, count]) => ({
      siteId,
      siteKind: siteKindFor(layout, siteId),
      count: finiteEvents(count),
      share: shareVillageMetric(count, total, options.noEventsReason),
    }));
  const top = sites[0] ?? null;
  return {
    metric: options.metric,
    eventKind: options.eventKind,
    total: finiteEvents(total),
    sites,
    topSiteId: top?.siteId ?? null,
    topSiteShare: top
      ? shareVillageMetric(
          top.count.value ?? 0,
          total,
          options.noEventsReason
        )
      : unavailableMetric("share", options.noEventsReason),
    excludedIdleEvents: finiteEvents(excludedIdleEvents),
  };
}

function summarizeHandoffs(
  events: readonly VillageEvent[],
  layout: VillageLayout
): VillageCommunityHandoffMetrics {
  const offers = events.filter((event) => event.kind === "handoff_offered");
  const sequencesByProducer = new Map<string, string[]>();
  const pairs = new Set<string>();
  const helpers = new Set<string>();
  for (const event of offers) {
    const producerId = event.actorId;
    const helperId = event.counterpartyId;
    if (!producerId || !helperId) continue;
    helpers.add(helperId);
    pairs.add(`${producerId}->${helperId}`);
    const sequence = sequencesByProducer.get(producerId) ?? [];
    sequence.push(helperId);
    sequencesByProducer.set(producerId, sequence);
  }
  const sequences: VillageCommunityPartnerSequence[] = [
    ...sequencesByProducer.entries(),
  ]
    .sort(([left], [right]) => compareText(left, right))
    .map(([producerId, helperIds]) => {
      let partnerChanges = 0;
      for (let index = 1; index < helperIds.length; index += 1) {
        if (helperIds[index] !== helperIds[index - 1]) partnerChanges += 1;
      }
      return {
        producerId,
        helperIds,
        uniqueHelperIds: [...new Set(helperIds)].sort(compareText),
        partnerChanges,
      };
    });
  const partnerChanges = sequences.reduce(
    (total, sequence) => total + sequence.partnerChanges,
    0
  );
  const canceled = events.filter(
    (event) =>
      event.kind === "task_canceled" &&
      /handoff_(?:canceled|partner_missing|load_missing|capacity_missing|store_missing|producer_missing)/.test(
        event.summary
      )
  ).length;
  return {
    offered: finiteEvents(offers.length),
    started: finiteEvents(
      events.filter((event) => event.kind === "handoff_started").length
    ),
    completed: finiteEvents(
      events.filter((event) => event.kind === "handoff_completed").length
    ),
    canceled: finiteEvents(canceled),
    uniqueProducers: finiteEvents(sequences.length),
    uniqueHelpers: finiteEvents(helpers.size),
    uniqueProducerHelperPairs: finiteEvents(pairs.size),
    partnerChanges: finiteEvents(partnerChanges),
    sequences,
    offersBySite: summarizeSiteConcentration(events, layout, {
      metric: "handoff_offer",
      eventKind: "handoff_offered",
      noEventsReason: "no_handoff_offers_observed",
    }),
    completionsBySite: summarizeSiteConcentration(events, layout, {
      metric: "handoff_completion",
      eventKind: "handoff_completed",
      noEventsReason: "no_handoff_completions_observed",
    }),
  };
}

function countEvents(
  events: readonly VillageEvent[],
  kind: VillageEventKind
): number {
  return events.filter((event) => event.kind === kind).length;
}

function buildWindowMetrics(options: {
  readonly name: "early" | "late" | "total";
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly startTick: number;
  readonly endTick: number;
  readonly includeEnd: boolean;
  readonly fixedStepSeconds: number;
  readonly events: readonly VillageEvent[];
  readonly layout: VillageLayout;
  readonly residentTime: ResidentTimeAccumulator;
  readonly startSnapshot: VillageCommunitySnapshot | null;
  readonly endSnapshot: VillageCommunitySnapshot | null;
  readonly availabilityLayout: VillageLayout;
}): VillageCommunityWindowMetrics {
  const {
    name,
    startSeconds,
    endSeconds,
    startTick,
    endTick,
    includeEnd,
    fixedStepSeconds,
    events,
    layout,
    residentTime,
    startSnapshot,
    endSnapshot,
    availabilityLayout,
  } = options;
  const windowEvents = events.filter((event) =>
    eventWithinWindow(event, {
      startSeconds,
      endSeconds,
      startTick,
      endTick,
      includeEnd,
    })
  );
  const considered = windowEvents.filter(
    (event) => !isVillageIdleTraceEvent(event)
  );
  const excludedIdleEvents = windowEvents.length - considered.length;
  const deliveredCargo = considered
    .filter((event) => event.kind === "cargo_delivered")
    .reduce<Record<string, number>>((cargo, event) => {
      for (const [item, quantity] of Object.entries(
        normalizeCargo(event.cargo)
      )) {
        cargo[item] = round4((cargo[item] ?? 0) + quantity);
      }
      return cargo;
    }, {});
  const snapshotUnavailable = (reason: string) =>
    createVillageMetricValue(null, "units", { unavailableReason: reason });
  const deliveries = considered.filter(
    (event) => event.kind === "cargo_delivered"
  );
  const availabilityEnd = endSnapshot?.tick ?? null;
  const connected =
    startSnapshot && endSnapshot
      ? summarizeConnected(availabilityLayout)
      : null;
  const passableEdges = availabilityLayout.graph.edges.filter(
    (edge) => edge.passable
  ).length;
  return {
    window: {
      name,
      startSeconds: round4(startSeconds),
      endSeconds: round4(endSeconds),
      durationSeconds: round4(Math.max(0, endSeconds - startSeconds)),
      startTick,
      endTick,
    },
    eventCount: finiteEvents(considered.length),
    excludedIdleEvents: finiteEvents(excludedIdleEvents),
    residentTime: residentTimeFromAccumulator(residentTime),
    decision: {
      taskAssigned: finiteEvents(countEvents(considered, "task_assigned")),
      taskCanceled: finiteEvents(countEvents(considered, "task_canceled")),
      taskCompleted: finiteEvents(countEvents(considered, "task_completed")),
    },
    handoffs: summarizeHandoffs(windowEvents, layout),
    work: {
      started: finiteEvents(countEvents(considered, "work_started")),
      completed: finiteEvents(countEvents(considered, "work_completed")),
      bridgesRepaired: finiteEvents(
        countEvents(considered, "bridge_repaired")
      ),
      projectsCompleted: finiteEvents(
        countEvents(considered, "project_completed")
      ),
      concentration: summarizeSiteConcentration(windowEvents, layout, {
        metric: "work",
        eventKind: "work_completed",
        noEventsReason: "no_work_completed_events",
      }),
    },
    delivery: {
      cargoDelivered: finiteEvents(deliveries.length),
      deliveredCargo:
        deliveries.length > 0 ? normalizeCargo(deliveredCargo) : null,
      concentration: summarizeSiteConcentration(windowEvents, layout, {
        metric: "delivery",
        eventKind: "cargo_delivered",
        noEventsReason: "no_delivery_events",
      }),
    },
    stock: {
      stored: endSnapshot?.stored ?? null,
      carried: endSnapshot?.carried ?? null,
      committed: endSnapshot?.committed ?? null,
      available: endSnapshot?.available ?? null,
      storedTotal: endSnapshot
        ? createVillageMetricValue(cargoTotal(endSnapshot.stored), "units")
        : snapshotUnavailable("window_end_snapshot_missing"),
      stores: endSnapshot?.stores ?? [],
    },
    ledgerDelta: {
      produced: cargoDelta(
        startSnapshot?.produced ?? null,
        endSnapshot?.produced ?? null
      ),
      delivered: cargoDelta(
        startSnapshot?.delivered ?? null,
        endSnapshot?.delivered ?? null
      ),
      withdrawn: cargoDelta(
        startSnapshot?.withdrawn ?? null,
        endSnapshot?.withdrawn ?? null
      ),
      consumed: cargoDelta(
        startSnapshot?.consumed ?? null,
        endSnapshot?.consumed ?? null
      ),
      lost: cargoDelta(
        startSnapshot?.lost ?? null,
        endSnapshot?.lost ?? null
      ),
    },
    availability: {
      connected,
      passableEdges: endSnapshot
        ? finiteEdges(passableEdges)
        : unavailableMetric("edges", "window_end_snapshot_missing"),
      totalEdges: finiteEdges(availabilityLayout.graph.edges.length),
      note:
        "Availability counts layout edges only; an available path never proves a resident took it. Actual journeys are counted from observed travel and work events.",
    },
    sampling: {
      startSnapshotTick: startSnapshot?.tick ?? null,
      endSnapshotTick: availabilityEnd,
    },
  };
}

function finiteEdges(value: number): VillageMetricValue {
  return createVillageMetricValue(value, "edges");
}

/**
 * Graph connectivity at the window end is only meaningful against the final
 * edited layout; when the graph has not changed yet this remains approximate.
 * Kept deliberately as a summary count, never as an observed journey metric.
 */
function summarizeConnected(layout: VillageLayout): boolean {
  const storeNode = layout.sites.find((site) => site.kind === "store")
    ?.nodeIds[0];
  const produceNodes = layout.sites
    .filter((site) => site.rule.type === "produce")
    .flatMap((site) => site.nodeIds);
  if (!storeNode) return false;
  if (produceNodes.length === 0) return true;
  return produceNodes.every(
    (nodeId) => findVillageRoute(layout.graph, storeNode, nodeId) !== null
  );
}

function diffSiteConcentrations(
  treatment: VillageCommunitySiteConcentration,
  control: VillageCommunitySiteConcentration
): readonly SiteShareDifference[] {
  const treatmentById = new Map(
    treatment.sites.map((site) => [site.siteId, site] as const)
  );
  const controlById = new Map(
    control.sites.map((site) => [site.siteId, site] as const)
  );
  const siteIds = [
    ...new Set([...treatmentById.keys(), ...controlById.keys()]),
  ].sort(compareText);
  return siteIds.map((siteId) => {
    const left = treatmentById.get(siteId) ?? null;
    const right = controlById.get(siteId) ?? null;
    const leftCount =
      left?.count ??
      unavailableMetric("events", "site_not_observed_in_branch");
    const rightCount =
      right?.count ??
      unavailableMetric("events", "site_not_observed_in_branch");
    const leftShare =
      left?.share ?? unavailableMetric("share", "site_not_observed_in_branch");
    const rightShare =
      right?.share ??
      unavailableMetric("share", "site_not_observed_in_branch");
    return {
      siteId,
      siteKind: left?.siteKind ?? right?.siteKind ?? "unknown",
      treatment: leftCount,
      control: rightCount,
      countDifference: differenceVillageMetric(
        leftCount,
        rightCount,
        "events"
      ),
      treatmentShare: leftShare,
      controlShare: rightShare,
      shareDifference: differenceVillageMetric(
        leftShare,
        rightShare,
        "share"
      ),
    };
  });
}

function diffMetric(
  treatment: VillageMetricValue,
  control: VillageMetricValue,
  unit: string
): VillageMetricDifference {
  return differenceVillageMetric(treatment, control, unit);
}

function compareWindows(
  windowName: "early" | "late",
  treatment: VillageCommunityWindowMetrics,
  control: VillageCommunityWindowMetrics
): VillageCommunityWindowComparison {
  const timeUnit = "seconds";
  return {
    window: {
      name: windowName,
      startSeconds: treatment.window.startSeconds,
      endSeconds: treatment.window.endSeconds,
      durationSeconds: treatment.window.durationSeconds,
    },
    treatment: "two-local-stores",
    control: "central-store",
    residentTime: {
      walking: diffMetric(
        treatment.residentTime.walking,
        control.residentTime.walking,
        timeUnit
      ),
      waiting: diffMetric(
        treatment.residentTime.waiting,
        control.residentTime.waiting,
        timeUnit
      ),
      walkingPlusWaiting: diffMetric(
        treatment.residentTime.walkingPlusWaiting,
        control.residentTime.walkingPlusWaiting,
        timeUnit
      ),
      working: diffMetric(
        treatment.residentTime.working,
        control.residentTime.working,
        timeUnit
      ),
      resting: diffMetric(
        treatment.residentTime.resting,
        control.residentTime.resting,
        timeUnit
      ),
      helperWalking: diffMetric(
        treatment.residentTime.helperWalking,
        control.residentTime.helperWalking,
        timeUnit
      ),
      helperWaiting: diffMetric(
        treatment.residentTime.helperWaiting,
        control.residentTime.helperWaiting,
        timeUnit
      ),
      producerAwaitingHandoff: diffMetric(
        treatment.residentTime.producerAwaitingHandoff,
        control.residentTime.producerAwaitingHandoff,
        timeUnit
      ),
    },
    handoffs: {
      offered: diffMetric(
        treatment.handoffs.offered,
        control.handoffs.offered,
        "events"
      ),
      started: diffMetric(
        treatment.handoffs.started,
        control.handoffs.started,
        "events"
      ),
      completed: diffMetric(
        treatment.handoffs.completed,
        control.handoffs.completed,
        "events"
      ),
      canceled: diffMetric(
        treatment.handoffs.canceled,
        control.handoffs.canceled,
        "events"
      ),
      uniqueProducers: diffMetric(
        treatment.handoffs.uniqueProducers,
        control.handoffs.uniqueProducers,
        "producers"
      ),
      uniqueHelpers: diffMetric(
        treatment.handoffs.uniqueHelpers,
        control.handoffs.uniqueHelpers,
        "residents"
      ),
      uniqueProducerHelperPairs: diffMetric(
        treatment.handoffs.uniqueProducerHelperPairs,
        control.handoffs.uniqueProducerHelperPairs,
        "pairs"
      ),
      partnerChanges: diffMetric(
        treatment.handoffs.partnerChanges,
        control.handoffs.partnerChanges,
        "changes"
      ),
    },
    decision: {
      taskAssigned: diffMetric(
        treatment.decision.taskAssigned,
        control.decision.taskAssigned,
        "events"
      ),
      taskCanceled: diffMetric(
        treatment.decision.taskCanceled,
        control.decision.taskCanceled,
        "events"
      ),
      taskCompleted: diffMetric(
        treatment.decision.taskCompleted,
        control.decision.taskCompleted,
        "events"
      ),
    },
    work: {
      started: diffMetric(
        treatment.work.started,
        control.work.started,
        "events"
      ),
      completed: diffMetric(
        treatment.work.completed,
        control.work.completed,
        "events"
      ),
      bridgesRepaired: diffMetric(
        treatment.work.bridgesRepaired,
        control.work.bridgesRepaired,
        "events"
      ),
      projectsCompleted: diffMetric(
        treatment.work.projectsCompleted,
        control.work.projectsCompleted,
        "events"
      ),
      concentration: diffSiteConcentrations(
        treatment.work.concentration,
        control.work.concentration
      ),
    },
    delivery: {
      cargoDelivered: diffMetric(
        treatment.delivery.cargoDelivered,
        control.delivery.cargoDelivered,
        "events"
      ),
      concentration: diffSiteConcentrations(
        treatment.delivery.concentration,
        control.delivery.concentration
      ),
    },
    stock: {
      storedTotal: diffMetric(
        treatment.stock.storedTotal,
        control.stock.storedTotal,
        "units"
      ),
    },
  };
}

function visibleStateFor(
  resident: VillageResident
): VillageCommunityResidentVisibleState {
  return {
    activity: residentActivity(resident),
    taskKind: resident.task.kind,
    taskPhase:
      resident.task.kind === "work" || resident.task.kind === "handoff"
        ? resident.task.phase
        : resident.task.kind === "eat"
          ? resident.task.phase
          : resident.task.kind === "deliver"
            ? resident.task.phase
            : null,
    taskSiteId:
      resident.task.kind === "work" || resident.task.kind === "handoff"
        ? resident.task.siteId
        : resident.task.kind === "eat" || resident.task.kind === "deliver"
          ? resident.task.storeId
          : null,
    taskStoreId:
      resident.task.kind === "deliver"
        ? resident.task.storeId
        : resident.task.kind === "eat"
          ? resident.task.storeId
          : resident.task.kind === "work"
            ? resident.task.handoffStoreId ??
              resident.task.inputStoreId ??
              null
            : resident.task.kind === "handoff"
              ? resident.task.storeId
              : null,
    handoffPartnerId:
      resident.task.kind === "work"
        ? resident.task.handoffPartnerId
        : resident.task.kind === "handoff"
          ? resident.task.fromResidentId
          : null,
    nodeId: resident.nodeId,
    travelTargetNodeId: resident.travel?.targetNodeId ?? null,
    travelEdgeCount: resident.travel ? resident.travel.edgeIds.length : null,
  };
}

function signatureFor(resident: VillageResident): string {
  return JSON.stringify(visibleStateFor(resident));
}

function residentSignatureMap(
  residents: readonly VillageResident[]
): Map<string, string> {
  return new Map(
    residents.map((resident) => [resident.id, signatureFor(resident)])
  );
}

function findFirstResidentChange(
  previous: ReadonlyMap<string, string>,
  residents: readonly VillageResident[]
): {
  readonly actorId: string;
  readonly before: VillageCommunityResidentVisibleState;
  readonly after: VillageCommunityResidentVisibleState;
} | null {
  for (const resident of residents) {
    const signature = signatureFor(resident);
    const old = previous.get(resident.id);
    if (old === undefined || old === signature) continue;
    const parsed = JSON.parse(old) as VillageCommunityResidentVisibleState;
    return {
      actorId: resident.id,
      before: parsed,
      after: visibleStateFor(resident),
    };
  }
  return null;
}

function responseSummary(
  event: VillageEvent | null,
  editSeconds: number,
  unit: string,
  unavailableReason: string
): VillageCommunityResponseSummary {
  if (!event) {
    return {
      delaySeconds: unavailableMetric(unit, unavailableReason),
      atSeconds: null,
      eventId: null,
      kind: null,
      actorId: null,
      siteId: null,
      summary: null,
    };
  }
  return {
    delaySeconds: finiteSeconds(Math.max(0, event.time - editSeconds)),
    atSeconds: round4(event.time),
    eventId: event.id,
    kind: event.kind,
    actorId: event.actorId,
    siteId: event.siteId,
    summary: event.summary,
  };
}

const ROUTE_EVENT_KINDS: readonly VillageEventKind[] = [
  "route_invalidated",
  "route_changed",
];
const ACTION_EVENT_KINDS: readonly VillageEventKind[] = [
  "task_assigned",
  "task_canceled",
  "task_completed",
  "travel_started",
  "travel_arrived",
  "work_started",
  "work_completed",
  "handoff_offered",
  "handoff_started",
  "handoff_completed",
];

function firstEventOfKinds(
  events: readonly VillageEvent[],
  kinds: readonly VillageEventKind[],
  fromTick: number
): VillageEvent | null {
  return (
    events.find(
      (event) => event.tick >= fromTick && kinds.includes(event.kind)
    ) ?? null
  );
}

function responseForBranch(options: {
  readonly events: readonly VillageEvent[];
  readonly midRunEdit: VillageCommunityMidRunEdit;
  readonly midTick: number;
  readonly firstResidentChange: {
    readonly atSeconds: number;
    readonly actorId: string;
    readonly before: VillageCommunityResidentVisibleState;
    readonly after: VillageCommunityResidentVisibleState;
  } | null;
  readonly stores: readonly VillageCommunityStoreSite[];
}): VillageCommunityPostEditResponse {
  const { events, midRunEdit, midTick, firstResidentChange, stores } = options;
  const editSeconds = midRunEdit.atSeconds;
  const routeEvent = firstEventOfKinds(events, ROUTE_EVENT_KINDS, midTick);
  const actionEvent = firstEventOfKinds(events, ACTION_EVENT_KINDS, midTick);
  const deliveryEvent = firstEventOfKinds(events, ["cargo_delivered"], midTick);
  const firstByStore: VillageCommunityFirstDelivery[] = stores.map((store) => {
    const event =
      events.find(
        (candidate) =>
          candidate.kind === "cargo_delivered" &&
          candidate.siteId === store.siteId
      ) ?? null;
    return {
      siteId: store.siteId,
      delaySeconds: event
        ? finiteSeconds(event.time)
        : unavailableMetric(
            "seconds",
            "no_delivery_observed_for_store_in_run"
          ),
      atSeconds: event ? round4(event.time) : null,
      actorId: event?.actorId ?? null,
    };
  });
  return {
    edit: midRunEdit,
    firstResidentStateChange: firstResidentChange
      ? {
          delaySeconds: finiteSeconds(
            Math.max(0, firstResidentChange.atSeconds - editSeconds)
          ),
          atSeconds: round4(firstResidentChange.atSeconds),
          actorId: firstResidentChange.actorId,
          before: firstResidentChange.before,
          after: firstResidentChange.after,
          note:
            "First observed change in a resident's scene-facing activity/task/travel signature after the edit; it may be an ordinary action or a direct response, and is reported separately from route events.",
        }
      : {
          delaySeconds: unavailableMetric(
            "seconds",
            "no_resident_state_change_observed_after_edit"
          ),
          atSeconds: null,
          actorId: null,
          before: null,
          after: null,
          note:
            "No resident state change was observed in the remaining matched window.",
        },
    firstRouteEvent: responseSummary(
      routeEvent,
      editSeconds,
      "seconds",
      "no_route_invalidated_or_changed_event_observed_after_edit"
    ),
    firstTaskOrWorkEvent: responseSummary(
      actionEvent,
      editSeconds,
      "seconds",
      "no_task_or_action_event_observed_after_edit"
    ),
    firstDeliveryEvent: responseSummary(
      deliveryEvent,
      editSeconds,
      "seconds",
      "no_delivery_event_observed_after_edit"
    ),
    firstStoreDelivery: firstByStore,
    note:
      "Times are measured from the mid-run edit tick. Route, task/action and delivery families stay separate; a missing first event is null with a reason, never zero.",
  };
}

function storesFromRuntime(
  runtime: VillageRuntime,
  options: {
    readonly typedPlacementIds: ReadonlySet<string>;
    readonly authoredStoreIds: ReadonlySet<string>;
  }
): readonly VillageCommunityStoreSite[] {
  const observation = runtime.getObservation();
  const layout = runtime.getEnvironment().layout;
  return observation.workSites
    .filter((site) => site.kind === "store")
    .map((site) => {
      const layoutSite = layout.sites.find(
        (candidate) => candidate.id === site.id
      );
      const provenance: VillageCommunityStoreSite["provenance"] =
        options.authoredStoreIds.has(site.id)
          ? "authored"
          : options.typedPlacementIds.has(site.id)
            ? "typed-placement"
            : "promoted-base";
      return {
        siteId: site.id,
        nodeId: layoutSite?.nodeIds[0] ?? "",
        cell: cloneCell(site.cell),
        label: site.label,
        provenance,
      };
    })
    .sort((left, right) => compareText(left.siteId, right.siteId));
}

interface StarterContext {
  readonly residents: VillageResidentInit[];
  readonly cohort: readonly {
    readonly id: string;
    readonly name: string;
    readonly homeNodeId: string;
    readonly nodeId: string;
  }[];
  readonly centralStoreSiteId: string;
  readonly centralStoreCell: VillageCell;
  readonly primaryBridge: {
    readonly bridgeId: string;
    readonly cell: VillageCell;
  } | null;
}

function readStarterContext(seed: number, layout: VillageLayoutId): StarterContext {
  const runtime = createVillageRuntime({
    seed,
    layout,
    simProfile: "logistics-only",
  });
  const observation = runtime.getObservation();
  const core = observation.core as {
    readonly residents?: readonly {
      readonly id: string;
      readonly name?: string;
      readonly homeNodeId: string;
      readonly nodeId: string;
      readonly capacity?: number;
      readonly carried?: Cargo;
      readonly hunger?: number;
    }[];
  };
  const residents: VillageResidentInit[] = (core.residents ?? []).map(
    (resident) => ({
      id: resident.id,
      name: resident.name ?? resident.id,
      homeNodeId: resident.homeNodeId,
      nodeId: resident.nodeId,
      capacity: resident.capacity ?? 1,
      ...(resident.carried ? { carried: resident.carried } : {}),
      ...(resident.hunger !== undefined ? { hunger: resident.hunger } : {}),
    })
  );
  const storeSite = observation.workSites.find((site) => site.kind === "store");
  if (!storeSite) {
    throw new Error(`${layout} starter place has no store site`);
  }
  const compiledLayout = runtime.getEnvironment().layout;
  const storeNode = compiledLayout.sites.find(
    (site) => site.id === storeSite.id
  )?.nodeIds[0];
  const produceNodes = compiledLayout.sites
    .filter((site) => site.rule.type === "produce")
    .flatMap((site) => site.nodeIds);
  let primaryBridge: StarterContext["primaryBridge"] = null;
  let bestDetour = -Infinity;
  if (storeNode) {
    for (const bridge of observation.graph.bridges) {
      const cell = bridge.cells[0];
      if (!cell) continue;
      const disabledEdgeId = `edge:${bridge.id}`;
      const disabledGraph = {
        nodes: compiledLayout.graph.nodes,
        edges: compiledLayout.graph.edges.map((edge) =>
          edge.id === disabledEdgeId
            ? { ...edge, passable: false }
            : edge
        ),
      };
      let detour = 0;
      let changed = false;
      for (const produceNode of produceNodes) {
        const before = findVillageRoute(
          compiledLayout.graph,
          storeNode,
          produceNode
        );
        if (!before) continue;
        const after = findVillageRoute(disabledGraph, storeNode, produceNode);
        detour += after
          ? after.edgeIds.length - before.edgeIds.length
          : before.edgeIds.length + 100;
        changed = true;
      }
      if (!changed) continue;
      if (
        primaryBridge === null ||
        detour > bestDetour + 1e-9 ||
        (Math.abs(detour - bestDetour) <= 1e-9 &&
          (cell.z < primaryBridge.cell.z ||
            (cell.z === primaryBridge.cell.z &&
              cell.x < primaryBridge.cell.x)))
      ) {
        bestDetour = detour;
        primaryBridge = { bridgeId: bridge.id, cell: cloneCell(cell) };
      }
    }
  }
  return {
    residents,
    cohort: residents.map((resident) => ({
      id: resident.id,
      name: resident.name ?? resident.id,
      homeNodeId: resident.homeNodeId ?? resident.nodeId ?? "",
      nodeId: resident.nodeId ?? resident.homeNodeId ?? "",
    })),
    centralStoreSiteId: storeSite.id,
    centralStoreCell: cloneCell(storeSite.cell),
    primaryBridge,
  };
}

function demandNodesFor(
  runtime: VillageRuntime,
  residents: readonly VillageResidentInit[]
): string[] {
  const layout = runtime.getEnvironment().layout;
  const nodes = new Set<string>();
  for (const resident of residents) {
    const nodeId = resident.homeNodeId ?? resident.nodeId;
    if (nodeId) nodes.add(nodeId);
  }
  for (const site of layout.sites) {
    if (site.rule.type !== "produce") continue;
    const nodeId = site.nodeIds[0];
    if (nodeId) nodes.add(nodeId);
  }
  return [...nodes].sort(compareText);
}

function storeNodesFor(runtime: VillageRuntime): string[] {
  return runtime
    .getEnvironment()
    .layout.sites.filter((site) => site.kind === "store")
    .map((site) => site.nodeIds[0])
    .filter((nodeId): nodeId is string => typeof nodeId === "string");
}

interface StoreCellChoice {
  readonly cell: VillageCell;
  readonly nodeId: string;
  readonly sumDistance: number;
}

function chooseNextLocalStoreCell(
  runtime: VillageRuntime,
  residents: readonly VillageResidentInit[]
): StoreCellChoice | null {
  const layout = runtime.getEnvironment().layout;
  const observation = runtime.getObservation();
  const world = runtime.getWorldState();
  const reserved = new Set<string>();
  for (const site of layout.sites) {
    if (site.kind === "store" || site.kind === "bridge" || site.kind === "crossing") {
      continue;
    }
    for (const nodeId of site.nodeIds) reserved.add(nodeId);
  }
  for (const resident of residents) {
    const home = resident.homeNodeId ?? resident.nodeId;
    if (home) reserved.add(home);
  }
  const demandNodes = demandNodesFor(runtime, residents);
  const existingStoreNodes = storeNodesFor(runtime);
  const occupied = new Set<string>();
  for (const placement of world.placements ?? []) {
    for (const occupiedCell of placement.cells) {
      occupied.add(cellKey(occupiedCell));
    }
  }
  const choices: StoreCellChoice[] = [];
  for (let z = 0; z < world.size; z += 1) {
    for (let x = 0; x < world.size; x += 1) {
      const key = `${x},${z}`;
      const terrain = world.terrain[z]?.[x];
      if (!terrain || terrain.kind === "water" || terrain.kind === "cliff") {
        continue;
      }
      if ((world.heights.get(key) ?? 0) > 0) continue;
      if (world.trees.has(key)) continue;
      if (world.stairs?.has(key)) continue;
      if (occupied.has(key)) continue;
      const preview = runtime.previewStructure("store", { x, z });
      if (!preview.placement || preview.errors.length > 0) continue;
      const approachNode = `cell:${preview.placement.approach.x},${preview.placement.approach.z}`;
      if (reserved.has(approachNode)) continue;
      if (reserved.has(`cell:${x},${z}`)) continue;
      const existing = observation.workSites.find(
        (site) => site.kind === "store" && site.cell.x === x && site.cell.z === z
      );
      if (existing) continue;
      let sumDistance = 0;
      let feasible = true;
      for (const demandNode of demandNodes) {
        let best: number | null = null;
        for (const storeNode of new Set([
          ...existingStoreNodes,
          approachNode,
        ])) {
          const route = findVillageRoute(
            layout.graph,
            demandNode,
            storeNode
          );
          if (!route) continue;
          if (best === null || route.edgeIds.length < best) {
            best = route.edgeIds.length;
          }
        }
        if (best === null) {
          feasible = false;
          break;
        }
        sumDistance += best;
      }
      if (!feasible) continue;
      choices.push({
        cell: { x, z },
        nodeId: approachNode,
        sumDistance,
      });
    }
  }
  choices.sort(
    (left, right) =>
      left.sumDistance - right.sumDistance ||
      left.cell.z - right.cell.z ||
      left.cell.x - right.cell.x
  );
  return choices[0] ?? null;
}

function applyAndRecordErase(
  runtime: VillageRuntime,
  cell: VillageCommunityCell,
  edits: VillageCommunitySetupEdit[]
): void {
  const existingPlacement = (runtime.getWorldState().placements ?? []).find(
    (placement) =>
      placement.kind === "store" &&
      placement.cells.some(
        (candidate) => candidate.x === cell.x && candidate.z === cell.z
      )
  );
  const accepted = existingPlacement
    ? runtime.demolishStructureAt(cell.x, cell.z)
    : runtime.eraseAt(cell.x, cell.z);
  if (!accepted) {
    throw new Error(
      `public clear edit failed at ${cellKey(cell)} while clearing the starter store`
    );
  }
  edits.push({
    type: "erase",
    cell,
    placementId: existingPlacement?.id ?? null,
    placementKind: existingPlacement ? "store" : null,
    accepted,
    note: existingPlacement
      ? "Public Clear tool on the explicit starter Store placement."
      : "Public Build-tool right-click clear of one authored block-stack level (legacy height stack).",
  });
}

function planBranchPlace(
  seed: number,
  layout: VillageLayoutId,
  arm: VillageCommunityArm,
  starter: StarterContext
): BranchPlacePlan {
  const runtime = createVillageRuntime({
    seed,
    layout,
    simProfile: "logistics-only",
  });
  const authoredStoreIds = new Set([starter.centralStoreSiteId]);
  const setupEdits: VillageCommunitySetupEdit[] = [];
  const typedPlacementIds = new Set<string>();

  if (arm === "two-local-stores") {
    let guard = 0;
    while (
      guard < 8 &&
      ((runtime.getWorldState().placements ?? []).some(
        (placement) =>
          placement.kind === "store" &&
          placement.cells.some(
            (candidate) =>
              candidate.x === starter.centralStoreCell.x &&
              candidate.z === starter.centralStoreCell.z
          )
      ) ||
        runtime.getWorld().getHeight(
          starter.centralStoreCell.x,
          starter.centralStoreCell.z
        ) > 0)
    ) {
      applyAndRecordErase(runtime, starter.centralStoreCell, setupEdits);
      guard += 1;
    }
    const height = runtime.getWorld().getHeight(
      starter.centralStoreCell.x,
      starter.centralStoreCell.z
    );
    if (height !== 0) {
      throw new Error(
        `could not clear original central store at ${cellKey(starter.centralStoreCell)}`
      );
    }
    let whileGuard = 0;
    while (
      storesFromRuntime(runtime, {
        typedPlacementIds,
        authoredStoreIds,
      }).length < VILLAGE_COMMUNITY_LOCAL_STORE_COUNT &&
      whileGuard < 8
    ) {
      whileGuard += 1;
      const choice = chooseNextLocalStoreCell(runtime, starter.residents);
      if (!choice) {
        throw new Error(
          `no valid local Store placement cell found for ${layout}`
        );
      }
      const preview = runtime.previewStructure("store", choice.cell);
      if (!preview.placement || preview.errors.length > 0) {
        throw new Error(
          `Store preview became invalid at ${cellKey(choice.cell)}`
        );
      }
      const accepted = runtime.placeStructure("store", choice.cell);
      if (!accepted) {
        throw new Error(
          `Store placement was rejected at ${cellKey(choice.cell)}`
        );
      }
      const placementId = preview.placement.placementId;
      typedPlacementIds.add(placementId);
      setupEdits.push({
        type: "placeStructure",
        cell: cloneCell(choice.cell),
        placementId,
        placementKind: "store",
        accepted,
        note:
          "Public Build-tool Store-tool equivalent: authoritative typed structure placement with shared resolver approach/facing.",
      });
    }
    const stores = storesFromRuntime(runtime, {
      typedPlacementIds,
      authoredStoreIds,
    });
    if (stores.length !== VILLAGE_COMMUNITY_LOCAL_STORE_COUNT) {
      throw new Error(
        `${layout} resolved ${stores.length} stores after two-local setup (wanted ${VILLAGE_COMMUNITY_LOCAL_STORE_COUNT})`
      );
    }
  }

  const initialEnvironment = runtime.getEnvironment();
  const stores = storesFromRuntime(runtime, {
    typedPlacementIds,
    authoredStoreIds,
  });
  if (stores.length === 0) {
    throw new Error(`${layout} ${arm} resolved no store sites`);
  }
  const demandNodes = demandNodesFor(runtime, starter.residents);
  const storeNodes = stores.map((store) => store.nodeId);
  for (const demandNode of demandNodes) {
    const reachable = storeNodes.some(
      (storeNode) =>
        findVillageRoute(initialEnvironment.layout.graph, demandNode, storeNode) !==
        null
    );
    if (!reachable) {
      throw new Error(
        `${layout} ${arm} leaves demand node ${demandNode} without a reachable store`
      );
    }
  }

  if (!starter.primaryBridge) {
    throw new Error(`${layout} has no bridge placement for the mid-run edit`);
  }
  const damageAccepted = runtime.damageBridgeAt(
    starter.primaryBridge.cell.x,
    starter.primaryBridge.cell.z
  );
  if (!damageAccepted) {
    throw new Error(
      `${layout} primary bridge damage was rejected at ${cellKey(starter.primaryBridge.cell)}`
    );
  }
  const editedEnvironment = runtime.getEnvironment();
  const damagedBridgeView = runtime
    .getObservation()
    .graph.bridges.find(
      (bridge) => bridge.id === starter.primaryBridge!.bridgeId
    );
  if (!damagedBridgeView || damagedBridgeView.open) {
    throw new Error(`${layout} primary bridge did not close on damage`);
  }
  const midRunEdit: VillageCommunityMidRunEdit = {
    atSeconds: 0,
    kind: "damageBridge",
    causeId: VILLAGE_COMMUNITY_MID_RUN_CAUSE,
    bridgeId: starter.primaryBridge.bridgeId,
    edgeId: `edge:${starter.primaryBridge.bridgeId}`,
    cell: cloneCell(starter.primaryBridge.cell),
    baseRevision: initialEnvironment.revision,
    revision: editedEnvironment.revision,
    accepted: damageAccepted,
    note:
      "Public Build-tool right-click crossing damage, replayed as one authoritative environment delta at the mid-run boundary.",
  };

  const initialStores =
    arm === "two-local-stores"
      ? splitCargoEvenly(
          VILLAGE_COMMUNITY_INITIAL_CARGO,
          stores.map((store) => store.siteId)
        )
      : stores.map((store, index) => ({
          siteId: store.siteId,
          cargo:
            index === 0
              ? normalizeCargo(VILLAGE_COMMUNITY_INITIAL_CARGO)
              : normalizeCargo({}),
        }));
  return {
    initialLayout: initialEnvironment.layout,
    initialRevision: initialEnvironment.revision,
    initialFingerprint: villageLayoutFingerprint(initialEnvironment.layout),
    editedLayout: editedEnvironment.layout,
    editedRevision: editedEnvironment.revision,
    stores,
    setupEdits,
    initialStores,
    initialStockMode:
      arm === "two-local-stores"
        ? "even-split-initial-stores"
        : "primary-store-cargo",
    midRunEdit,
  };
}

interface BranchRunResult {
  readonly report: VillageCommunityBranchReport;
}

function runBranch(options: {
  readonly seed: number;
  readonly layout: VillageLayoutId;
  readonly arm: VillageCommunityArm;
  readonly label: string;
  readonly starter: StarterContext;
  readonly plan: BranchPlacePlan;
  readonly durationSeconds: number;
  readonly midRunSeconds: number;
  readonly sampleSeconds: number;
  readonly includeEvents: boolean;
}): BranchRunResult {
  const {
    seed,
    arm,
    label,
    starter,
    plan,
    durationSeconds,
    midRunSeconds,
    sampleSeconds,
    includeEvents,
  } = options;
  const fixedStepSeconds = VILLAGE_FIXED_STEP_SECONDS;
  const totalTicks = Math.max(
    1,
    Math.round(durationSeconds / fixedStepSeconds)
  );
  const midTick = Math.round(midRunSeconds / fixedStepSeconds);
  if (!(midTick > 0 && midTick < totalTicks)) {
    throw new Error(
      "midRunSeconds must fall strictly inside durationSeconds on the fixed 0.02 s clock"
    );
  }
  const initialState = createVillageSimState({
    seed,
    environment: {
      revision: plan.initialRevision,
      layout: plan.initialLayout,
      factors: {},
    },
    residents: starter.residents,
    ...(arm === "two-local-stores"
      ? { initialStores: Object.fromEntries(
          plan.initialStores.map((entry) => [entry.siteId, entry.cargo])
        ) }
      : { storeCargo: VILLAGE_COMMUNITY_INITIAL_CARGO }),
    config: { targetStock: VILLAGE_COMMUNITY_TARGET_STOCK },
  });
  const harness = createVillageHarness({ state: initialState });
  const earlyAccumulator = emptyResidentTimeAccumulator();
  const lateAccumulator = emptyResidentTimeAccumulator();
  const totalAccumulator = emptyResidentTimeAccumulator();
  const startSnapshot = takeSnapshot(harness.getState());
  let earlyEndSnapshot: VillageCommunitySnapshot | null = null;
  let lateStartSnapshot: VillageCommunitySnapshot | null = null;
  let firstResidentChange: {
    readonly atSeconds: number;
    readonly actorId: string;
    readonly before: VillageCommunityResidentVisibleState;
    readonly after: VillageCommunityResidentVisibleState;
  } | null = null;
  let baselineSignatures: Map<string, string> | null = null;
  let editApplied = false;

  for (let tick = 0; tick < totalTicks; tick += 1) {
    if (tick === midTick) {
      const stateBeforeEdit = harness.getState();
      earlyEndSnapshot = takeSnapshot(stateBeforeEdit);
      baselineSignatures = residentSignatureMap(stateBeforeEdit.residents);
      const delta = {
        baseRevision: stateBeforeEdit.environmentRevision,
        revision: plan.editedRevision,
        causeId: plan.midRunEdit.causeId,
        commandId: plan.midRunEdit.causeId,
        layout: plan.editedLayout,
      };
      harness.applyCommand({ type: "apply_environment", delta });
      editApplied = true;
      const stateAfterEdit = harness.getState();
      if (
        stateAfterEdit.environmentRevision !== plan.editedRevision ||
        !stateAfterEdit.graph.edges.some(
          (edge) =>
            edge.id === plan.midRunEdit.edgeId && edge.passable === false
        )
      ) {
        throw new Error(
          `${arm} mid-run environment delta was not accepted at tick ${tick}`
        );
      }
      lateStartSnapshot = takeSnapshot(stateAfterEdit);
      const immediateChange = findFirstResidentChange(
        baselineSignatures,
        stateAfterEdit.residents
      );
      if (immediateChange) {
        firstResidentChange = {
          atSeconds: tick * fixedStepSeconds,
          ...immediateChange,
        };
      }
    }

    const state = harness.getState();
    const dt = fixedStepSeconds;
    accumulateResidentTime(earlyOrLate(tick, midTick, earlyAccumulator, lateAccumulator), state.residents, dt);
    accumulateResidentTime(totalAccumulator, state.residents, dt);
    harness.step();

    if (
      editApplied &&
      firstResidentChange === null &&
      baselineSignatures !== null
    ) {
      const afterStep = findFirstResidentChange(
        baselineSignatures,
        harness.getState().residents
      );
      if (afterStep) {
        firstResidentChange = {
          atSeconds: (tick + 1) * fixedStepSeconds,
          ...afterStep,
        };
      }
    }
  }
  if (!editApplied || !earlyEndSnapshot || !lateStartSnapshot) {
    throw new Error("mid-run edit was not applied");
  }
  const finalState = harness.getState();
  const finalSnapshot = takeSnapshot(finalState);
  const allEvents = harness.getEvents();
  const layoutForShares = plan.initialLayout;
  const windowOptions = {
    fixedStepSeconds,
    events: allEvents,
    layout: layoutForShares,
  };
  const early = buildWindowMetrics({
    ...windowOptions,
    name: "early",
    startSeconds: 0,
    endSeconds: midTick * fixedStepSeconds,
    startTick: 0,
    endTick: midTick,
    includeEnd: false,
    residentTime: earlyAccumulator,
    startSnapshot,
    endSnapshot: earlyEndSnapshot,
    availabilityLayout: plan.initialLayout,
  });
  const late = buildWindowMetrics({
    ...windowOptions,
    name: "late",
    startSeconds: midTick * fixedStepSeconds,
    endSeconds: totalTicks * fixedStepSeconds,
    startTick: midTick,
    endTick: totalTicks,
    includeEnd: true,
    residentTime: lateAccumulator,
    startSnapshot: lateStartSnapshot,
    endSnapshot: finalSnapshot,
    availabilityLayout: plan.editedLayout,
  });
  const total = buildWindowMetrics({
    ...windowOptions,
    name: "total",
    startSeconds: 0,
    endSeconds: totalTicks * fixedStepSeconds,
    startTick: 0,
    endTick: totalTicks,
    includeEnd: true,
    residentTime: totalAccumulator,
    startSnapshot,
    endSnapshot: finalSnapshot,
    availabilityLayout: plan.editedLayout,
  });
  const midRunEdit = {
    ...plan.midRunEdit,
    atSeconds: round4(midTick * fixedStepSeconds),
  };
  const response = responseForBranch({
    events: allEvents,
    midRunEdit,
    midTick,
    firstResidentChange,
    stores: plan.stores,
  });
  const initialStoresReport = plan.initialStores.map((entry) => ({
    siteId: entry.siteId,
    cargo: normalizeCargo(entry.cargo),
  }));
  const setup: VillageCommunityBranchSetupReport = {
    arm,
    label,
    environmentRevision: plan.initialRevision,
    layoutFingerprint: plan.initialFingerprint,
    stores: plan.stores,
    setupEdits: plan.setupEdits,
    initialStockMode: plan.initialStockMode,
    initialStores: initialStoresReport,
    midRunEdit,
  };
  return {
    report: {
      arm,
      label,
      setup,
      finalSnapshot,
      total,
      windows: { early, late },
      response,
      ...(includeEvents ? { events: allEvents } : {}),
      note:
        "Resident walking/waiting time is integrated every 0.02 s tick across all residents (including handoff helpers) and reported separately from event counts; idle/hunger notices are excluded trace churn.",
    },
  };
}

function earlyOrLate(
  tick: number,
  midTick: number,
  early: ResidentTimeAccumulator,
  late: ResidentTimeAccumulator
): ResidentTimeAccumulator {
  return tick < midTick ? early : late;
}

function validateOptions(options: VillageCommunityExperimentOptions): {
  readonly seed: number;
  readonly layouts: readonly VillageLayoutId[];
  readonly durationSeconds: number;
  readonly midRunSeconds: number;
  readonly sampleSeconds: number;
} {
  const seed =
    options.seed === undefined || !Number.isFinite(options.seed)
      ? 42
      : Math.floor(options.seed);
  const layouts =
    options.layouts && options.layouts.length > 0
      ? options.layouts
      : VILLAGE_LAYOUT_IDS;
  const durationSeconds =
    options.durationSeconds === undefined
      ? VILLAGE_COMMUNITY_DEFAULT_DURATION_SECONDS
      : options.durationSeconds;
  const midRunSeconds =
    options.midRunSeconds === undefined
      ? options.durationSeconds === undefined
        ? VILLAGE_COMMUNITY_DEFAULT_MID_RUN_SECONDS
        : durationSeconds / 2
      : options.midRunSeconds;
  const sampleSeconds =
    options.sampleSeconds === undefined
      ? VILLAGE_COMMUNITY_DEFAULT_SAMPLE_SECONDS
      : options.sampleSeconds;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error("durationSeconds must be positive");
  }
  if (!Number.isFinite(midRunSeconds) || midRunSeconds <= 0) {
    throw new Error("midRunSeconds must be positive");
  }
  if (!Number.isFinite(sampleSeconds) || sampleSeconds <= 0) {
    throw new Error("sampleSeconds must be positive");
  }
  const totalTicks = Math.round(durationSeconds / VILLAGE_FIXED_STEP_SECONDS);
  const midTick = Math.round(midRunSeconds / VILLAGE_FIXED_STEP_SECONDS);
  if (!(midTick > 0 && midTick < totalTicks)) {
    throw new Error(
      "midRunSeconds must fall strictly inside durationSeconds on the 0.02 s clock"
    );
  }
  return {
    seed,
    layouts,
    durationSeconds,
    midRunSeconds,
    sampleSeconds,
  };
}

function buildComparabilityCommands(
  plan: BranchPlacePlan,
  midRunSeconds: number
): VillageCommunityLayoutReport["inputs"]["commands"] {
  const commands: Array<VillageCommunityLayoutReport["inputs"]["commands"][number]> = [];
  let order = 0;
  for (const edit of plan.setupEdits) {
    commands.push({
      atSeconds: 0,
      branch: "treatment",
      kind: `setup:${edit.type}`,
      cell: edit.cell,
      order,
    });
    order += 1;
  }
  commands.push({
    atSeconds: round4(midRunSeconds),
    branch: "both",
    kind: `mid-run:${plan.midRunEdit.kind}`,
    cell: plan.midRunEdit.cell,
    order,
  });
  return commands;
}

function runLayout(
  seed: number,
  layout: VillageLayoutId,
  durationSeconds: number,
  midRunSeconds: number,
  sampleSeconds: number,
  includeEvents: boolean
): VillageCommunityLayoutReport {
  const starter = readStarterContext(seed, layout);
  if (!starter.primaryBridge) {
    throw new Error(`${layout} has no authored bridge for the mid-run edit`);
  }
  const totalTicks = Math.round(durationSeconds / VILLAGE_FIXED_STEP_SECONDS);
  const midTick = Math.round(midRunSeconds / VILLAGE_FIXED_STEP_SECONDS);
  const controlPlan = planBranchPlace(seed, layout, "central-store", starter);
  const treatmentPlan = planBranchPlace(
    seed,
    layout,
    "two-local-stores",
    starter
  );
  const control = runBranch({
    seed,
    layout,
    arm: "central-store",
    label: "Central store (authored starter place)",
    starter,
    plan: controlPlan,
    durationSeconds,
    midRunSeconds,
    sampleSeconds,
    includeEvents,
  }).report;
  const treatment = runBranch({
    seed,
    layout,
    arm: "two-local-stores",
    label: "Two local stores (authored central store cleared; local Store placements)",
    starter,
    plan: treatmentPlan,
    durationSeconds,
    midRunSeconds,
    sampleSeconds,
    includeEvents,
  }).report;
  const notes = [
    "Branches share seed, starter cohort/home allocation, fixed 0.02 s clock, window boundaries and the same mid-run bridge edit; only the store-place setup and resulting branch environment layout differ.",
    "Two-local initial stock splits the same 2 food + 2 materials total evenly across its two store sites; central branch keeps the same total at its single store.",
    "Clearing the authored starter Store removes its explicit placement; local stores are added only as explicit typed placements.",
  ];
  return {
    status: "ok",
    layout,
    inputs: {
      seed,
      layout,
      cohort: starter.cohort,
      durationSeconds: round4(totalTicks * VILLAGE_FIXED_STEP_SECONDS),
      midRunSeconds: round4(midTick * VILLAGE_FIXED_STEP_SECONDS),
      sampleSeconds: round4(sampleSeconds),
      fixedStepSeconds: VILLAGE_FIXED_STEP_SECONDS,
      windows: {
        early: {
          startSeconds: 0,
          endSeconds: round4(midTick * VILLAGE_FIXED_STEP_SECONDS),
        },
        late: {
          startSeconds: round4(midTick * VILLAGE_FIXED_STEP_SECONDS),
          endSeconds: round4(totalTicks * VILLAGE_FIXED_STEP_SECONDS),
        },
      },
      commands: buildComparabilityCommands(
        treatmentPlan,
        midTick * VILLAGE_FIXED_STEP_SECONDS
      ),
    },
    branches: { control, treatment },
    comparison: {
      early: compareWindows("early", treatment.windows.early, control.windows.early),
      late: compareWindows("late", treatment.windows.late, control.windows.late),
      note:
        "Treatment minus control on identical simulation-time windows. Separate families only; no composite score is computed.",
    },
    notes,
  };
}

export interface VillageCommunityExperimentResult {
  readonly kind: typeof VILLAGE_COMMUNITY_EXPERIMENT_KIND;
  readonly version: typeof VILLAGE_COMMUNITY_EXPERIMENT_VERSION;
  readonly seed: number;
  readonly clock: {
    readonly fixedStepSeconds: number;
    readonly durationSeconds: number;
    readonly midRunSeconds: number;
    readonly sampleSeconds: number;
  };
  readonly excluded: {
    readonly idleTraceKinds: readonly VillageEventKind[];
    readonly description: string;
  };
  readonly layouts: readonly (
    | VillageCommunityLayoutReport
    | VillageCommunityLayoutUnavailable
  )[];
  readonly smallerFixtureAudit: VillageCommunitySmallerFixtureAudit;
  readonly framing: {
    readonly status: "unavailable";
    readonly unavailableReason: string;
    readonly hudHiddenRecipe: string;
  };
  readonly note: string;
}

export interface VillageCommunitySmallerFixtureScenarioSummary {
  readonly walkingSeconds: VillageMetricValue;
  readonly waitingSeconds: VillageMetricValue;
  readonly walkingPlusWaitingSeconds: VillageMetricValue;
  readonly helperWalkingSeconds: VillageMetricValue;
  readonly helperWaitingSeconds: VillageMetricValue;
  readonly producerAwaitingHandoffSeconds: VillageMetricValue;
  readonly handoffsOffered: VillageMetricValue;
  readonly handoffsCompleted: VillageMetricValue;
  readonly cargoDelivered: VillageMetricValue;
}

export interface VillageCommunitySmallerFixtureAudit {
  readonly kind: "village-community-smaller-fixture-audit";
  readonly fixture: {
    readonly seed: number;
    readonly edgesToStore: number;
    readonly helperEdgesToSite: number;
    readonly edgeTravelSeconds: number;
    readonly handoffSeconds: number;
    readonly durationSeconds: number;
    readonly description: string;
  };
  readonly plannedCosts: {
    readonly soloResumeSeconds: number;
    readonly sharedResumeSeconds: number;
    readonly handoffPlanChosen: boolean;
  };
  readonly solo: VillageCommunitySmallerFixtureScenarioSummary;
  readonly shared: VillageCommunitySmallerFixtureScenarioSummary;
  readonly difference: {
    readonly walkingPlusWaitingSeconds: VillageMetricDifference;
    readonly walkingSeconds: VillageMetricDifference;
    readonly waitingSeconds: VillageMetricDifference;
  };
  readonly finding: {
    readonly exposed: boolean;
    readonly kind: string;
    readonly summary: string;
    readonly evidence: readonly string[];
    readonly policyChanged: false;
  };
}

function buildSmallerFixtureLayout(): VillageLayout {
  const nodes = ["site", "h1", "h2", "p1", "p2", "p3", "p4", "store-node"];
  return {
    graph: {
      nodes: nodes.map((id) => ({ id })),
      edges: [
        { id: "e:h1-h2", from: "h1", to: "h2", kind: "path", passable: true },
        { id: "e:site-p1", from: "site", to: "p1", kind: "path", passable: true },
        { id: "e:p1-p2", from: "p1", to: "p2", kind: "path", passable: true },
        { id: "e:p2-p3", from: "p2", to: "p3", kind: "path", passable: true },
        { id: "e:p3-p4", from: "p3", to: "p4", kind: "path", passable: true },
        { id: "e:p4-store", from: "p4", to: "store-node", kind: "path", passable: true },
        { id: "e:site-h1", from: "site", to: "h1", kind: "path", passable: true },
      ],
    },
    sites: [
      {
        id: "store",
        kind: "store",
        nodeIds: ["store-node"],
        rule: { type: "store" },
      },
      {
        id: "garden",
        kind: "garden",
        nodeIds: ["site"],
        rule: {
          type: "produce",
          workSeconds: 2,
          inputs: {},
          outputs: { food: 1 },
        },
      },
    ],
  };
}

function runSmallerFixtureScenario(shared: boolean) {
  const edgeTravelSeconds = 0.1;
  const handoffSeconds = 0.2;
  const durationSeconds = 3.4;
  const layout = buildSmallerFixtureLayout();
  const residents: VillageResidentInit[] = [
    { id: "a-worker", nodeId: "site", homeNodeId: "site", capacity: 1 },
    ...(shared
      ? [
          { id: "b-helper", nodeId: "h1", homeNodeId: "h1", capacity: 1 },
          { id: "c-helper", nodeId: "h2", homeNodeId: "h2", capacity: 1 },
        ]
      : []),
  ];
  const initialState = createVillageSimState({
    seed: 42,
    layout,
    residents,
    storeCargo: { food: 0 },
    config: {
      edgeTravelSeconds,
      handoffSeconds,
      hungerPerSecond: 0,
      targetStock: { food: 1 },
    },
  });
  const harness = createVillageHarness({ state: initialState });
  const accumulate = emptyResidentTimeAccumulator();
  const ticks = Math.round(durationSeconds / VILLAGE_FIXED_STEP_SECONDS);
  for (let tick = 0; tick < ticks; tick += 1) {
    accumulateResidentTime(accumulate, harness.getState().residents, VILLAGE_FIXED_STEP_SECONDS);
    harness.step();
  }
  const events = harness.getEvents();
  const finalState = observeVillageSim(harness.getState());
  return {
    summary: {
      walkingSeconds: finiteSeconds(accumulate.walking),
      waitingSeconds: finiteSeconds(accumulate.waiting),
      walkingPlusWaitingSeconds: finiteSeconds(
        accumulate.walking + accumulate.waiting
      ),
      helperWalkingSeconds: finiteSeconds(accumulate.helperWalking),
      helperWaitingSeconds: finiteSeconds(accumulate.helperWaiting),
      producerAwaitingHandoffSeconds: finiteSeconds(
        accumulate.producerAwaitingHandoff
      ),
      handoffsOffered: finiteEvents(countEvents(events, "handoff_offered")),
      handoffsCompleted: finiteEvents(countEvents(events, "handoff_completed")),
      cargoDelivered: finiteEvents(countEvents(events, "cargo_delivered")),
    },
    eventCount: events.length,
    finalLedgerDelivered: finalState.ledger.delivered,
  };
}

/**
 * Small fixed fixture audit: checks whether the producer-resume handoff
 * threshold can choose cooperation that increases total resident walking and
 * waiting (including the helper) vs solo delivery. Reports evidence only; the
 * policy is deliberately not changed by this experiment slice.
 */
export function runVillageCommunitySmallerFixtureAudit(): VillageCommunitySmallerFixtureAudit {
  const soloResult = runSmallerFixtureScenario(false);
  const sharedResult = runSmallerFixtureScenario(true);
  const solo = soloResult.summary;
  const shared = sharedResult.summary;
  const edgeTravelSeconds = 0.1;
  const handoffSeconds = 0.2;
  const edgesToStore = 5;
  const helperEdgesToSite = 1;
  const soloResumeSeconds = round4(2 * edgesToStore * edgeTravelSeconds);
  const sharedResumeSeconds = round4(
    helperEdgesToSite * edgeTravelSeconds + handoffSeconds
  );
  const handoffPlanChosen = sharedResumeSeconds < soloResumeSeconds;
  const walkingPlusWaitingDiff = (
    (shared.walkingPlusWaitingSeconds.value ?? 0) -
    (solo.walkingPlusWaitingSeconds.value ?? 0)
  );
  const walkingDiff =
    (shared.walkingSeconds.value ?? 0) - (solo.walkingSeconds.value ?? 0);
  const waitingDiff =
    (shared.waitingSeconds.value ?? 0) - (solo.waitingSeconds.value ?? 0);
  const exposed =
    handoffPlanChosen &&
    shared.handoffsOffered.value !== null &&
    shared.handoffsOffered.value > 0 &&
    walkingPlusWaitingDiff > 1e-6;
  return {
    kind: "village-community-smaller-fixture-audit",
    fixture: {
      seed: 42,
      edgesToStore,
      helperEdgesToSite,
      edgeTravelSeconds,
      handoffSeconds,
      durationSeconds: 3.4,
      description:
        "One producer at site, one adjacent idle helper (plus an unused farther helper), a five-edge route to one store, one-unit output batch, target food 1. No bridge, no map coordinates.",
    },
    plannedCosts: {
      soloResumeSeconds,
      sharedResumeSeconds,
      handoffPlanChosen,
    },
    solo,
    shared,
    difference: {
      walkingPlusWaitingSeconds: differenceVillageMetric(
        shared.walkingPlusWaitingSeconds,
        solo.walkingPlusWaitingSeconds,
        "seconds"
      ),
      walkingSeconds: differenceVillageMetric(
        shared.walkingSeconds,
        solo.walkingSeconds,
        "seconds"
      ),
      waitingSeconds: differenceVillageMetric(
        shared.waitingSeconds,
        solo.waitingSeconds,
        "seconds"
      ),
    },
    finding: {
      exposed,
      kind: "handoff_policy_optimizes_producer_resume_not_total_resident_time",
      summary: exposed
        ? `The existing handoff threshold compares producer resume delay (${sharedResumeSeconds}s shared vs ${soloResumeSeconds}s solo) and therefore selects the handoff, yet measured total resident walking+waiting is ${round4(walkingPlusWaitingDiff)}s higher in the shared fixture (${shared.walkingPlusWaitingSeconds.value}s vs ${solo.walkingPlusWaitingSeconds.value}s) once helper walking/waiting is included. Reported before any policy change; core simulation policy was not edited.`
        : "The smaller fixture did not reproduce a total walking+waiting increase under the current handoff threshold.",
      evidence: [
        `solo walking=${solo.walkingSeconds.value}s waiting=${solo.waitingSeconds.value}s combined=${solo.walkingPlusWaitingSeconds.value}s`,
        `shared walking=${shared.walkingSeconds.value}s waiting=${shared.waitingSeconds.value}s combined=${shared.walkingPlusWaitingSeconds.value}s`,
        `shared helper walking=${shared.helperWalkingSeconds.value}s helper waiting=${shared.helperWaitingSeconds.value}s producer awaiting=${shared.producerAwaitingHandoffSeconds.value}s`,
        `shared handoffs offered=${shared.handoffsOffered.value} completed=${shared.handoffsCompleted.value}; delivered=${shared.cargoDelivered.value} (solo delivered=${solo.cargoDelivered.value})`,
        `planned solo resume=${soloResumeSeconds}s shared resume=${sharedResumeSeconds}s; handoff chosen=${handoffPlanChosen}`,
      ],
      policyChanged: false,
    },
  };
}

export function runVillageCommunityExperiment(
  options: VillageCommunityExperimentOptions = {}
): VillageCommunityExperimentResult {
  const { seed, layouts, durationSeconds, midRunSeconds, sampleSeconds } =
    validateOptions(options);
  const layoutReports: (
    | VillageCommunityLayoutReport
    | VillageCommunityLayoutUnavailable
  )[] = [];
  for (const layout of layouts) {
    try {
      layoutReports.push(
        runLayout(
          seed,
          layout,
          durationSeconds,
          midRunSeconds,
          sampleSeconds,
          options.includeEvents === true
        )
      );
    } catch (error) {
      layoutReports.push({
        status: "unavailable",
        layout,
        unavailableReason:
          error instanceof Error ? error.message : String(error),
      });
    }
  }
  return {
    kind: VILLAGE_COMMUNITY_EXPERIMENT_KIND,
    version: VILLAGE_COMMUNITY_EXPERIMENT_VERSION,
    seed,
    clock: {
      fixedStepSeconds: VILLAGE_FIXED_STEP_SECONDS,
      durationSeconds: round4(durationSeconds),
      midRunSeconds: round4(midRunSeconds),
      sampleSeconds: round4(sampleSeconds),
    },
    excluded: {
      idleTraceKinds: ["resident_idle", "resident_hungry"],
      description:
        "resident_idle and resident_hungry notices are counted only in excludedIdleEvents and never in event/action/work/delivery totals.",
    },
    layouts: layoutReports,
    smallerFixtureAudit: runVillageCommunitySmallerFixtureAudit(),
    framing: {
      status: "unavailable",
      unavailableReason:
        "Headless experiment has no renderer, camera, HUD or viewers; review the HUD-hidden playtest recipe in docs/village/COMMUNITY_EXPERIMENT.md for visual legibility and viewer comprehension.",
      hudHiddenRecipe: "docs/village/COMMUNITY_EXPERIMENT.md#hud-hidden-playtest-recipe",
    },
    note:
      "Separate families only (resident time, handoffs, work, delivery, site concentration, stock/ledger, response timing); no composite score. Headless outcomes do not certify visual clarity.",
  };
}

function formatMetricShort(
  metric: VillageMetricValue,
  unit: string
): string {
  if (metric.value === null) {
    return "unavailable" + (metric.unavailableReason ? ` (${metric.unavailableReason})` : "");
  }
  return `${metric.value}${unit}`;
}

/** Compact human-readable summary for CLI output; JSON is the full record. */
export function formatVillageCommunityReport(
  result: VillageCommunityExperimentResult
): string {
  const lines: string[] = [];
  lines.push(
    `Village community experiment · seed ${result.seed} · ${result.clock.durationSeconds}s at ${result.clock.fixedStepSeconds}s fixed step · mid-run edit at ${result.clock.midRunSeconds}s`
  );
  lines.push(
    "Separate families only; no composite score. HUD-hidden visual review is still required."
  );
  for (const layout of result.layouts) {
    lines.push("");
    if (layout.status !== "ok") {
      lines.push(
        `[${layout.layout}] UNAVAILABLE: ${layout.unavailableReason}`
      );
      continue;
    }
    lines.push(`[${layout.layout}]`);
    for (const branch of [layout.branches.control, layout.branches.treatment]) {
      const stores = branch.setup.stores
        .map(
          (store) =>
            `${store.siteId}@${store.cell.x},${store.cell.z}:${store.nodeId} (${store.provenance})`
        )
        .join(", ");
      lines.push(
        `  ${branch.arm} · env rev ${branch.setup.environmentRevision} · stores ${stores}`
      );
      lines.push(
        `    initial stock: ${branch.setup.initialStockMode} · ${branch.setup.initialStores
          .map(
            (entry) =>
              `${entry.siteId}=${JSON.stringify(entry.cargo)}`
          )
          .join(" ")}`
      );
      for (const [name, window] of [
        ["early", branch.windows.early],
        ["late", branch.windows.late],
      ] as const) {
        const time = window.residentTime;
        const handoffs = window.handoffs;
        const work = window.work;
        const delivery = window.delivery;
        lines.push(
          `    ${name} [${window.window.startSeconds}-${window.window.endSeconds}s] ` +
            `walk=${time.walking.value}s wait=${time.waiting.value}s (helper walk=${time.helperWalking.value}s wait=${time.helperWaiting.value}s) ` +
            `work=${work.completed.value} delivered=${delivery.cargoDelivered.value} ` +
            `handoff offers=${handoffs.offered.value} completed=${handoffs.completed.value} partnerChanges=${handoffs.partnerChanges.value}`
        );
        lines.push(
          `      work@${work.concentration.topSiteId ?? "none"}=${formatMetricShort(work.concentration.topSiteShare, "")} ` +
            `handoff@${handoffs.offersBySite.topSiteId ?? "none"}=${formatMetricShort(handoffs.offersBySite.topSiteShare, "")} ` +
            `excluded idle=${window.excludedIdleEvents.value}`
        );
      }
      const response = branch.response;
      const state = response.firstResidentStateChange;
      lines.push(
        `    response: state ${formatMetricShort(state.delaySeconds, "s")}` +
          (state.actorId ? ` (${state.actorId})` : "") +
          ` · route ${formatMetricShort(response.firstRouteEvent.delaySeconds, "s")}` +
          (response.firstRouteEvent.kind ? ` (${response.firstRouteEvent.kind})` : "") +
          ` · action ${formatMetricShort(response.firstTaskOrWorkEvent.delaySeconds, "s")}` +
          (response.firstTaskOrWorkEvent.kind
            ? ` (${response.firstTaskOrWorkEvent.kind})`
            : "")
      );
      lines.push(
        `    first store deliveries: ${response.firstStoreDelivery
          .map(
            (entry) =>
              `${entry.siteId}=${formatMetricShort(entry.delaySeconds, "s")}`
          )
          .join(", ")}`
      );
    }
    for (const name of ["early", "late"] as const) {
      const comparison = layout.comparison[name];
      lines.push(
        `  ${name} difference (two-local - central): walk=${comparison.residentTime.walking.value}s wait=${comparison.residentTime.waiting.value}s helperWalk=${comparison.residentTime.helperWalking.value}s work=${comparison.work.completed.value} delivered=${comparison.delivery.cargoDelivered.value} handoffOffers=${comparison.handoffs.offered.value} partnerChanges=${comparison.handoffs.partnerChanges.value}`
      );
    }
    for (const note of layout.notes) lines.push(`  note: ${note}`);
  }
  lines.push("");
  const audit = result.smallerFixtureAudit;
  lines.push(`Smaller fixture audit (policy unchanged): ${audit.finding.summary}`);
  for (const line of audit.finding.evidence) lines.push(`  - ${line}`);
  lines.push("");
  lines.push(
    "HUD-hidden playtest recipe: docs/village/COMMUNITY_EXPERIMENT.md#hud-hidden-playtest-recipe"
  );
  return lines.join("\n");
}
