/**
 * Headless community playtest goals for the village settlement.
 *
 * Evaluates macro settlement outcomes from `VillageSessionInspection` only.
 * No simulation mutation here — callers step the shared runtime elsewhere.
 */

import type { VillageLayoutId } from "./layouts";
import type { VillageSession, VillageSessionInspection } from "./session";

export const VILLAGE_PLAYTEST_REPLAY_VERSION = 1 as const;

export const DEFAULT_VILLAGE_PLAYTEST_SECONDS = 90;

export const VILLAGE_BASELINE_PLAYTEST_GOAL_IDS = [
  "settlement-fed",
  "homes-occupied",
  "community-active",
  "crossings-open",
  "ecosystem-projects",
] as const;

export const VILLAGE_LEGIBILITY_PLAYTEST_GOAL_IDS = [
  "legibility-decision-trace",
  "legibility-desire-path",
  "legibility-notice-edit",
  "legibility-bridge-route",
] as const;

/** Primary crossing cells used by the bridge-route legibility scenario. */
export function primaryVillagePlaytestBridgeCell(
  _layout: VillageLayoutId
): { readonly x: number; readonly z: number } {
  return { x: 10, z: 15 };
}

export type VillageLegibilityPlaytestGoalId =
  (typeof VILLAGE_LEGIBILITY_PLAYTEST_GOAL_IDS)[number];

export type VillageBaselinePlaytestGoalId =
  (typeof VILLAGE_BASELINE_PLAYTEST_GOAL_IDS)[number];

export type VillagePlaytestGoalId =
  | VillageBaselinePlaytestGoalId
  | (string & {});

export interface VillagePlaytestGoalDefinition {
  readonly id: VillagePlaytestGoalId;
  readonly spectatorSentence: string;
  /**
   * Human-readable window description (evaluation uses the stepped run window).
   */
  readonly timeWindow: string;
  readonly requiresEcosystem?: boolean;
  readonly requiresEmergent?: boolean;
  readonly evidenceFields: readonly string[];
}

export interface VillagePlaytestWindowSample {
  readonly timeSeconds: number;
  readonly tick: number;
  readonly deliveries: number;
  readonly censusPopulation: number;
  readonly censusResidents: number;
  readonly censusWorking: number;
  readonly censusWalking: number;
  readonly censusWaiting: number;
  readonly bridgeOpen: boolean;
  readonly storeAvailableTotal: number;
  readonly homeOccupantsTotal: number;
  readonly homeCapacityTotal: number;
  readonly projectsCount: number;
  readonly opportunitiesCount: number;
  readonly selectedProjectCount: number;
  readonly ledgerDeliveredTotal: number;
  readonly maxTrailWearLevel: number;
  readonly decisionTraceResidents: number;
  readonly noticeEditReactions: number;
  readonly routeComparableTraces: number;
}

export interface VillagePlaytestRunContext {
  readonly ecosystem: boolean;
  readonly start: VillagePlaytestWindowSample;
  readonly end: VillagePlaytestWindowSample;
  readonly samples: readonly VillagePlaytestWindowSample[];
  readonly endInspection: VillageSessionInspection;
}

export type VillagePlaytestGoalStatus =
  | "pass"
  | "fail"
  | "skip";

export interface VillagePlaytestGoalResult {
  readonly goal: VillagePlaytestGoalDefinition;
  readonly status: VillagePlaytestGoalStatus;
  readonly ok: boolean;
  readonly failureReason: string | null;
  readonly evidence: Record<string, unknown>;
}

export interface VillagePlaytestReplayEnvelope {
  readonly version: typeof VILLAGE_PLAYTEST_REPLAY_VERSION;
  readonly goalId: VillagePlaytestGoalId;
  readonly spectatorSentence: string;
  readonly ok: boolean;
  readonly status: VillagePlaytestGoalStatus;
  readonly failureReason: string | null;
  readonly seed: number;
  readonly layout: VillageLayoutId;
  readonly ecosystem: boolean;
  readonly landscape: boolean;
  readonly emergent: boolean;
  readonly startTick: number;
  readonly endTick: number;
  readonly startTimeSeconds: number;
  readonly endTimeSeconds: number;
  readonly stepSeconds: number;
  readonly startSample: VillagePlaytestWindowSample;
  readonly samples: readonly VillagePlaytestWindowSample[];
  /** Inline v2 village save JSON when embedded; otherwise use `savePath`. */
  readonly saveJson?: string;
  readonly savePath?: string;
  readonly evidence: Record<string, unknown>;
}

export interface VillagePlaytestRunOptions {
  readonly goalIds?: readonly VillagePlaytestGoalId[];
  readonly seconds?: number;
  readonly sampleIntervalSeconds?: number;
}

export interface VillagePlaytestRunSummary {
  readonly seconds: number;
  readonly sampleIntervalSeconds: number;
  readonly start: VillagePlaytestWindowSample;
  readonly end: VillagePlaytestWindowSample;
  readonly samples: readonly VillagePlaytestWindowSample[];
  readonly results: readonly VillagePlaytestGoalResult[];
  readonly allOk: boolean;
}

export const VILLAGE_PLAYTEST_GOALS: Record<
  VillageBaselinePlaytestGoalId,
  VillagePlaytestGoalDefinition
> = {
  "settlement-fed": {
    id: "settlement-fed",
    spectatorSentence:
      "The village keeps feeding itself: stores hold stock and community deliveries continue over the window.",
    timeWindow: "From run start through the stepped playtest window (end snapshot).",
    evidenceFields: [
      "deliveriesStart",
      "deliveriesEnd",
      "deliveryDelta",
      "storeAvailableTotal",
      "ledgerDeliveredTotal",
    ],
  },
  "homes-occupied": {
    id: "homes-occupied",
    spectatorSentence:
      "Homes stay occupied and the census holds or grows.",
    timeWindow: "End of the playtest window (census and home occupancy).",
    evidenceFields: [
      "censusPopulationStart",
      "censusPopulationEnd",
      "homeOccupantsTotal",
      "homeCapacityTotal",
      "occupiedHomeCount",
    ],
  },
  "community-active": {
    id: "community-active",
    spectatorSentence:
      "The settlement keeps working: residents are not stuck idle as a community.",
    timeWindow:
      "Samples every interval across the window; requires sustained working or walking.",
    evidenceFields: [
      "peakActiveResidents",
      "activeSampleCount",
      "sampleCount",
      "censusWorkingEnd",
      "censusWalkingEnd",
    ],
  },
  "crossings-open": {
    id: "crossings-open",
    spectatorSentence:
      "Crossings stay usable, or a damaged crossing is under village repair.",
    timeWindow: "End of the playtest window (graph + bridge repair sites).",
    evidenceFields: ["bridgeOpen", "bridgeRepairSites", "bridgeSiteSummaries"],
  },
  "ecosystem-projects": {
    id: "ecosystem-projects",
    spectatorSentence:
      "A community project or trade appears when ecosystem growth is on.",
    timeWindow: "End of the playtest window (projects, opportunities, census).",
    requiresEcosystem: true,
    evidenceFields: [
      "projectsCount",
      "opportunitiesCount",
      "selectedProjectCountStart",
      "selectedProjectCountEnd",
      "censusPopulationStart",
      "censusPopulationEnd",
    ],
  },
};

export const VILLAGE_LEGIBILITY_PLAYTEST_GOALS: Record<
  VillageLegibilityPlaytestGoalId,
  VillagePlaytestGoalDefinition
> = {
  "legibility-decision-trace": {
    id: "legibility-decision-trace",
    spectatorSentence:
      "Residents leave inspectable decision traces after choosing their next move.",
    timeWindow: "End of the playtest window (resident lastDecisionTrace).",
    requiresEmergent: true,
    evidenceFields: ["decisionTraceResidentsEnd", "decisionTraceResidentsPeak"],
  },
  "legibility-desire-path": {
    id: "legibility-desire-path",
    spectatorSentence:
      "Foot traffic wears visible desire paths on land edges.",
    timeWindow: "Peak trail wear across samples in the window.",
    requiresEmergent: true,
    evidenceFields: ["maxTrailWearLevelPeak", "maxTrailWearLevelEnd"],
  },
  "legibility-notice-edit": {
    id: "legibility-notice-edit",
    spectatorSentence:
      "Someone notices a place change (notice_edit reaction) during the run.",
    timeWindow: "Peak notice_edit reactions across samples.",
    requiresEmergent: true,
    evidenceFields: ["noticeEditReactionsPeak", "noticeEditReactionsEnd"],
  },
  "legibility-bridge-route": {
    id: "legibility-bridge-route",
    spectatorSentence:
      "After a closed crossing reopens, residents compare route costs in decision traces.",
    timeWindow:
      "Starts with primary crossing damaged; bridge must reopen and traces must compare travel penalties before window end.",
    requiresEmergent: true,
    evidenceFields: [
      "bridgeOpenStart",
      "bridgeOpenEnd",
      "bridgeReopened",
      "routeComparableTracesEnd",
      "routeComparableTracesPeak",
    ],
  },
};

export function formatVillageLegibilityPlaytestGoalsHelp(): string {
  return VILLAGE_LEGIBILITY_PLAYTEST_GOAL_IDS.map(
    (id) => `${id} — ${VILLAGE_LEGIBILITY_PLAYTEST_GOALS[id].spectatorSentence}`
  ).join("\n");
}

const GOAL_BY_ID = new Map<string, VillagePlaytestGoalDefinition>([
  ...Object.values(VILLAGE_PLAYTEST_GOALS).map((goal) => [goal.id, goal] as const),
  ...Object.values(VILLAGE_LEGIBILITY_PLAYTEST_GOALS).map(
    (goal) => [goal.id, goal] as const
  ),
]);

export function isVillageBaselinePlaytestGoalId(
  value: string
): value is VillageBaselinePlaytestGoalId {
  return (VILLAGE_BASELINE_PLAYTEST_GOAL_IDS as readonly string[]).includes(
    value
  );
}

export function isVillageLegibilityPlaytestGoalId(
  value: string
): value is VillageLegibilityPlaytestGoalId {
  return (VILLAGE_LEGIBILITY_PLAYTEST_GOAL_IDS as readonly string[]).includes(
    value
  );
}

function isKnownVillagePlaytestGoalId(value: string): boolean {
  return (
    isVillageBaselinePlaytestGoalId(value) ||
    isVillageLegibilityPlaytestGoalId(value)
  );
}

export function parseVillagePlaytestGoalSelection(
  raw: string | null | undefined
): VillagePlaytestGoalId[] | { error: string } {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return [...VILLAGE_BASELINE_PLAYTEST_GOAL_IDS];
  }
  const token = raw.trim().toLowerCase();
  if (token === "all" || token === "baseline") {
    return [...VILLAGE_BASELINE_PLAYTEST_GOAL_IDS];
  }
  if (token === "legibility" || token === "legibility-all") {
    return [...VILLAGE_LEGIBILITY_PLAYTEST_GOAL_IDS];
  }
  if (!isKnownVillagePlaytestGoalId(token)) {
    return {
      error: `unknown playtest goal "${raw}" (expected baseline ids (${VILLAGE_BASELINE_PLAYTEST_GOAL_IDS.join(
        ", "
      )}), legibility ids (${VILLAGE_LEGIBILITY_PLAYTEST_GOAL_IDS.join(
        ", "
      )}), all, baseline, or legibility)`,
    };
  }
  return [token];
}

export function getVillagePlaytestGoalDefinition(
  goalId: VillagePlaytestGoalId
): VillagePlaytestGoalDefinition | null {
  return GOAL_BY_ID.get(goalId) ?? null;
}

function sumCargoRecord(record: Record<string, number>): number {
  let total = 0;
  for (const value of Object.values(record)) {
    if (typeof value === "number" && Number.isFinite(value)) {
      total += value;
    }
  }
  return total;
}

export function sampleFromInspection(
  inspection: VillageSessionInspection
): VillagePlaytestWindowSample {
  const homeOccupantsTotal = inspection.homes.reduce(
    (sum, home) => sum + home.occupants,
    0
  );
  const homeCapacityTotal = inspection.homes.reduce(
    (sum, home) => sum + home.capacity,
    0
  );
  return {
    timeSeconds: inspection.timeSeconds,
    tick: inspection.tick,
    deliveries: inspection.deliveries,
    censusPopulation: inspection.census.population,
    censusResidents: inspection.census.residents,
    censusWorking: inspection.census.working,
    censusWalking: inspection.census.walking,
    censusWaiting: inspection.census.waiting,
    bridgeOpen: inspection.graph.bridgeOpen,
    storeAvailableTotal: sumCargoRecord(inspection.cargo.totals.available),
    homeOccupantsTotal,
    homeCapacityTotal,
    projectsCount: inspection.projects.length,
    opportunitiesCount: inspection.opportunities.length,
    selectedProjectCount: inspection.projects.filter(
      (project) => project.selected === true
    ).length,
    ledgerDeliveredTotal: sumCargoRecord(inspection.cargo.ledger.delivered),
    maxTrailWearLevel: inspection.legibility.maxTrailWearLevel,
    decisionTraceResidents: inspection.legibility.decisionTraceResidents,
    noticeEditReactions: inspection.legibility.noticeEditReactions,
    routeComparableTraces: inspection.legibility.routeComparableTraces,
  };
}

function bridgeReopenedInSamples(
  samples: readonly VillagePlaytestWindowSample[]
): boolean {
  let sawClosed = false;
  for (const sample of samples) {
    if (!sample.bridgeOpen) {
      sawClosed = true;
      continue;
    }
    if (sawClosed && sample.bridgeOpen) return true;
  }
  return false;
}

/** Optional scenario setup before sampling (damage primary bridge for route goal). */
export function prepareVillagePlaytestSession(
  session: VillageSession,
  goalIds: readonly VillagePlaytestGoalId[]
): void {
  if (!goalIds.includes("legibility-bridge-route")) return;
  const cell = primaryVillagePlaytestBridgeCell(session.getLayout());
  session.applyAction({
    type: "damage_bridge",
    x: cell.x,
    z: cell.z,
  });
}

function bridgeRepairSiteCount(inspection: VillageSessionInspection): number {
  return inspection.sites.filter(
    (site) => site.kind === "bridge" && site.ruleType === "repair"
  ).length;
}

function bridgeSiteSummaries(
  inspection: VillageSessionInspection
): Array<Record<string, unknown>> {
  return inspection.sites
    .filter((site) => site.kind === "bridge")
    .map((site) => ({
      id: site.id,
      ruleType: site.ruleType,
      passable: site.passable,
      completed: site.completed,
      progress: site.progress,
      active: site.active,
    }));
}

export function evaluateVillagePlaytestGoal(
  goalId: VillagePlaytestGoalId,
  context: VillagePlaytestRunContext
): VillagePlaytestGoalResult {
  const goal = getVillagePlaytestGoalDefinition(goalId);
  if (!goal) {
    return {
      goal: {
        id: goalId,
        spectatorSentence: "",
        timeWindow: "",
        evidenceFields: [],
      },
      status: "fail",
      ok: false,
      failureReason: `unknown playtest goal "${goalId}"`,
      evidence: {},
    };
  }
  if (goal.requiresEcosystem && !context.ecosystem) {
    return {
      goal,
      status: "skip",
      ok: true,
      failureReason: `goal "${goalId}" requires ecosystem growth (pass --ecosystem 1 or use the living profile)`,
      evidence: { ecosystem: context.ecosystem },
    };
  }
  if (goal.requiresEmergent && !context.endInspection.emergent) {
    return {
      goal,
      status: "skip",
      ok: true,
      failureReason: `goal "${goalId}" requires emergent life (living profile / emergent on)`,
      evidence: { emergent: context.endInspection.emergent },
    };
  }

  const legibilityPeak = {
    maxTrailWearLevel: 0,
    decisionTraceResidents: 0,
    noticeEditReactions: 0,
    routeComparableTraces: 0,
  };
  for (const sample of context.samples) {
    const trailWear = sample.maxTrailWearLevel ?? 0;
    const traceResidents = sample.decisionTraceResidents ?? 0;
    const noticeEdits = sample.noticeEditReactions ?? 0;
    const routeTraces = sample.routeComparableTraces ?? 0;
    legibilityPeak.maxTrailWearLevel = Math.max(
      legibilityPeak.maxTrailWearLevel,
      trailWear
    );
    legibilityPeak.decisionTraceResidents = Math.max(
      legibilityPeak.decisionTraceResidents,
      traceResidents
    );
    legibilityPeak.noticeEditReactions = Math.max(
      legibilityPeak.noticeEditReactions,
      noticeEdits
    );
    legibilityPeak.routeComparableTraces = Math.max(
      legibilityPeak.routeComparableTraces,
      routeTraces
    );
  }

  switch (goal.id) {
    case "settlement-fed": {
      const deliveryDelta =
        context.end.deliveries - context.start.deliveries;
      const ledgerDelta =
        context.end.ledgerDeliveredTotal -
        context.start.ledgerDeliveredTotal;
      const evidence = {
        deliveriesStart: context.start.deliveries,
        deliveriesEnd: context.end.deliveries,
        deliveryDelta,
        storeAvailableTotal: context.end.storeAvailableTotal,
        ledgerDeliveredStart: context.start.ledgerDeliveredTotal,
        ledgerDeliveredEnd: context.end.ledgerDeliveredTotal,
        ledgerDeliveredDelta: ledgerDelta,
      };
      const ok =
        context.end.storeAvailableTotal > 0 &&
        (deliveryDelta > 0 || ledgerDelta > 0);
      return {
        goal,
        status: ok ? "pass" : "fail",
        ok,
        failureReason: ok
          ? null
          : "stores were empty or community deliveries did not increase over the window",
        evidence,
      };
    }
    case "homes-occupied": {
      const occupiedHomeCount = context.endInspection.homes.filter(
        (home) => home.occupants > 0
      ).length;
      const homesWithCapacity = context.endInspection.homes.filter(
        (home) => home.capacity > 0
      ).length;
      const evidence = {
        censusPopulationStart: context.start.censusPopulation,
        censusPopulationEnd: context.end.censusPopulation,
        homeOccupantsTotal: context.end.homeOccupantsTotal,
        homeCapacityTotal: context.end.homeCapacityTotal,
        occupiedHomeCount,
        homesWithCapacity,
      };
      const censusHeldOrGrew =
        context.end.censusPopulation >= context.start.censusPopulation;
      const occupancyOk =
        context.end.homeOccupantsTotal > 0 &&
        (homesWithCapacity === 0 ||
          occupiedHomeCount >= Math.ceil(homesWithCapacity * 0.5));
      const ok = censusHeldOrGrew && occupancyOk;
      return {
        goal,
        status: ok ? "pass" : "fail",
        ok,
        failureReason: ok
          ? null
          : "census shrank or too many homes sat empty at the end of the window",
        evidence,
      };
    }
    case "community-active": {
      const activeThreshold = (residents: number): number =>
        Math.max(2, Math.floor(residents * 0.25));
      let peakActiveResidents = 0;
      let activeSampleCount = 0;
      for (const sample of context.samples) {
        const active =
          sample.censusWorking + sample.censusWalking + sample.censusWaiting;
        peakActiveResidents = Math.max(peakActiveResidents, active);
        if (active >= activeThreshold(sample.censusResidents)) {
          activeSampleCount += 1;
        }
      }
      const endActive =
        context.end.censusWorking +
        context.end.censusWalking +
        context.end.censusWaiting;
      const requiredActiveSamples = Math.max(
        1,
        Math.ceil(context.samples.length * 0.5)
      );
      const evidence = {
        peakActiveResidents,
        activeSampleCount,
        requiredActiveSamples,
        sampleCount: context.samples.length,
        censusWorkingEnd: context.end.censusWorking,
        censusWalkingEnd: context.end.censusWalking,
        censusWaitingEnd: context.end.censusWaiting,
        endActiveResidents: endActive,
        activeThresholdEnd: activeThreshold(context.end.censusResidents),
      };
      const ok =
        context.samples.length > 0 &&
        activeSampleCount >= requiredActiveSamples &&
        endActive >= activeThreshold(context.end.censusResidents);
      return {
        goal,
        status: ok ? "pass" : "fail",
        ok,
        failureReason: ok
          ? null
          : "the community rarely left idle/resting together during the window",
        evidence,
      };
    }
    case "crossings-open": {
      const repairSites = bridgeRepairSiteCount(context.endInspection);
      const summaries = bridgeSiteSummaries(context.endInspection);
      const evidence = {
        bridgeOpen: context.end.bridgeOpen,
        bridgeRepairSites: repairSites,
        bridgeSiteSummaries: summaries,
      };
      const ok =
        context.end.bridgeOpen ||
        repairSites > 0 ||
        summaries.some(
          (site) =>
            site.ruleType === "repair" &&
            (site.active === true || (site.completed as number) < 1)
        );
      return {
        goal,
        status: ok ? "pass" : "fail",
        ok,
        failureReason: ok
          ? null
          : "no crossing was open and no village repair work was visible",
        evidence,
      };
    }
    case "ecosystem-projects": {
      const evidence = {
        projectsCount: context.end.projectsCount,
        opportunitiesCount: context.end.opportunitiesCount,
        selectedProjectCountStart: context.start.selectedProjectCount,
        selectedProjectCountEnd: context.end.selectedProjectCount,
        censusPopulationEnd: context.end.censusPopulation,
        censusPopulationStart: context.start.censusPopulation,
      };
      const ok =
        context.end.censusPopulation > context.start.censusPopulation ||
        context.end.selectedProjectCount > context.start.selectedProjectCount;
      return {
        goal,
        status: ok ? "pass" : "fail",
        ok,
        failureReason: ok
          ? null
          : "ecosystem was on but the census did not grow and no additional community project was selected",
        evidence,
      };
    }
    case "legibility-decision-trace": {
      const evidence = {
        decisionTraceResidentsEnd: context.end.decisionTraceResidents,
        decisionTraceResidentsPeak: legibilityPeak.decisionTraceResidents,
      };
      const ok = legibilityPeak.decisionTraceResidents > 0;
      return {
        goal,
        status: ok ? "pass" : "fail",
        ok,
        failureReason: ok
          ? null
          : "no resident retained a decision trace during the window",
        evidence,
      };
    }
    case "legibility-desire-path": {
      const evidence = {
        maxTrailWearLevelEnd: context.end.maxTrailWearLevel,
        maxTrailWearLevelPeak: legibilityPeak.maxTrailWearLevel,
      };
      const ok = legibilityPeak.maxTrailWearLevel >= 2;
      return {
        goal,
        status: ok ? "pass" : "fail",
        ok,
        failureReason: ok
          ? null
          : "land-history trail wear never reached a worn path (level 2+)",
        evidence,
      };
    }
    case "legibility-notice-edit": {
      const evidence = {
        noticeEditReactionsEnd: context.end.noticeEditReactions,
        noticeEditReactionsPeak: legibilityPeak.noticeEditReactions,
      };
      const ok = legibilityPeak.noticeEditReactions > 0;
      return {
        goal,
        status: ok ? "pass" : "fail",
        ok,
        failureReason: ok
          ? null
          : "no notice_edit reaction appeared during the window",
        evidence,
      };
    }
    case "legibility-bridge-route": {
      const bridgeReopened = bridgeReopenedInSamples(context.samples);
      const evidence = {
        bridgeOpenStart: context.start.bridgeOpen,
        bridgeOpenEnd: context.end.bridgeOpen,
        bridgeReopened,
        routeComparableTracesEnd: context.end.routeComparableTraces,
        routeComparableTracesPeak: legibilityPeak.routeComparableTraces,
      };
      const ok =
        context.end.bridgeOpen &&
        bridgeReopened &&
        legibilityPeak.routeComparableTraces > 0;
      return {
        goal,
        status: ok ? "pass" : "fail",
        ok,
        failureReason: ok
          ? null
          : "crossing did not reopen with route-cost decision traces, or travel penalties were not compared",
        evidence,
      };
    }
    default:
      return {
        goal,
        status: "fail",
        ok: false,
        failureReason: `goal "${goalId}" is not implemented`,
        evidence: {},
      };
  }
}

export function runVillagePlaytestOnSession(
  session: VillageSession,
  options: VillagePlaytestRunOptions = {}
): VillagePlaytestRunSummary {
  const seconds =
    options.seconds !== undefined && Number.isFinite(options.seconds)
      ? Math.max(0, options.seconds)
      : DEFAULT_VILLAGE_PLAYTEST_SECONDS;
  const sampleIntervalSeconds =
    options.sampleIntervalSeconds !== undefined &&
    Number.isFinite(options.sampleIntervalSeconds)
      ? Math.max(1, options.sampleIntervalSeconds)
      : 15;
  const goalIds =
    options.goalIds ?? [...VILLAGE_BASELINE_PLAYTEST_GOAL_IDS];

  prepareVillagePlaytestSession(session, goalIds);

  const startInspection = session.inspect();
  const start = sampleFromInspection(startInspection);
  const samples: VillagePlaytestWindowSample[] = [start];

  let elapsed = 0;
  while (elapsed < seconds) {
    const chunk = Math.min(sampleIntervalSeconds, seconds - elapsed);
    session.step(chunk);
    elapsed += chunk;
    samples.push(sampleFromInspection(session.inspect()));
  }

  const endInspection = session.inspect();
  const end = sampleFromInspection(endInspection);
  const context: VillagePlaytestRunContext = {
    ecosystem: session.getEcosystemEnabled(),
    start,
    end,
    samples,
    endInspection,
  };
  const results = goalIds.map((goalId) =>
    evaluateVillagePlaytestGoal(goalId, context)
  );
  const allOk = results.every(
    (result) => result.status === "pass" || result.status === "skip"
  );
  return {
    seconds,
    sampleIntervalSeconds,
    start,
    end,
    samples,
    results,
    allOk,
  };
}

export function parseVillagePlaytestReplayEnvelope(
  raw: unknown
): VillagePlaytestReplayEnvelope | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  if (record.version !== VILLAGE_PLAYTEST_REPLAY_VERSION) return null;
  if (typeof record.goalId !== "string") return null;
  if (typeof record.ok !== "boolean") return null;
  if (typeof record.seed !== "number") return null;
  if (typeof record.layout !== "string") return null;
  if (typeof record.evidence !== "object" || record.evidence === null) {
    return null;
  }
  if (
    typeof record.saveJson !== "string" &&
    typeof record.savePath !== "string"
  ) {
    return null;
  }
  if (
    typeof record.startSample !== "object" ||
    record.startSample === null ||
    !Array.isArray(record.samples)
  ) {
    return null;
  }
  return record as unknown as VillagePlaytestReplayEnvelope;
}

export function contextFromPlaytestReplay(
  envelope: VillagePlaytestReplayEnvelope,
  inspection: VillageSessionInspection
): VillagePlaytestRunContext {
  return {
    ecosystem: envelope.ecosystem,
    start: envelope.startSample,
    end: sampleFromInspection(inspection),
    samples: envelope.samples,
    endInspection: inspection,
  };
}

export function verifyPlaytestReplayGoal(
  envelope: VillagePlaytestReplayEnvelope,
  inspection: VillageSessionInspection
): VillagePlaytestGoalResult {
  return evaluateVillagePlaytestGoal(
    envelope.goalId,
    contextFromPlaytestReplay(envelope, inspection)
  );
}