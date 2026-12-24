/**
 * Legibility fields derived from core observation for playtest goals.
 */

import type { VillageObservation } from "@blocks/core";

export interface VillageInspectionLegibility {
  readonly maxTrailWearLevel: number;
  readonly decisionTraceResidents: number;
  readonly noticeEditReactions: number;
  /**
   * Residents whose last decision trace compared at least two candidates with
   * different travel penalties (route cost was part of the choice).
   */
  readonly routeComparableTraces: number;
}

/** True when trace candidates expose a spread in travel penalties. */
export function traceComparesRouteCosts(
  trace: VillageObservation["residents"][number]["lastDecisionTrace"]
): boolean {
  if (!trace || trace.candidates.length < 2) return false;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let finiteCount = 0;
  for (const candidate of trace.candidates) {
    const penalty = candidate.travelPenalty;
    if (!Number.isFinite(penalty)) continue;
    finiteCount += 1;
    if (penalty < min) min = penalty;
    if (penalty > max) max = penalty;
  }
  return finiteCount >= 2 && max > min;
}

export function countRouteComparableTraces(
  core: VillageObservation
): number {
  let count = 0;
  for (const resident of core.residents) {
    if (traceComparesRouteCosts(resident.lastDecisionTrace)) {
      count += 1;
    }
  }
  return count;
}

export function summarizeVillageInspectionLegibility(
  core: VillageObservation
): VillageInspectionLegibility {
  let maxTrailWearLevel = 0;
  for (const trail of core.landHistory?.trails ?? []) {
    if (trail.wear > maxTrailWearLevel) {
      maxTrailWearLevel = trail.wear;
    }
  }
  let decisionTraceResidents = 0;
  let noticeEditReactions = 0;
  for (const resident of core.residents) {
    const trace = resident.lastDecisionTrace;
    if (
      trace &&
      (trace.chosenProposalId ||
        trace.chosenAdvertisementId ||
        trace.chosenReasonCode)
    ) {
      decisionTraceResidents += 1;
    }
    if (resident.reaction?.kind === "notice_edit") {
      noticeEditReactions += 1;
    }
  }
  return {
    maxTrailWearLevel,
    decisionTraceResidents,
    noticeEditReactions,
    routeComparableTraces: countRouteComparableTraces(core),
  };
}