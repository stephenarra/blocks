/**
 * Idle task decision arena for the village kernel.
 *
 * Logistics proposals and resident-life utility candidates share one scored
 * arena in `idleTasks.ts` (`pickBestVillageTaskProposal`) when utility AI is
 * enabled; logistics-only profiles use logistics proposals alone.
 */

import {
  isVillageCapabilityEnabled,
  villageCapabilitiesFromState,
  type VillageCapabilityId,
} from "./capabilities";
import { resolveVillageEmergenceFlags } from "./emergence";
import type { VillageSimState } from "./types";

export function recordDecisionTracesActive(state: VillageSimState): boolean {
  return resolveVillageEmergenceFlags(state.config.emergence).recordDecisionTraces;
}

export type VillageIdleDecisionMode =
  | "logistics-priority"
  | "unified-arena";

/** Which capability owns idle task selection for this state. */
export function villageIdleDecisionMode(
  state: VillageSimState
): VillageIdleDecisionMode {
  return utilityAiCapabilityActive(state)
    ? "unified-arena"
    : "logistics-priority";
}

/** True when any emergence feature is enabled (utility AI or reactions, etc.). */
export function residentLifeCapabilityActive(
  state: VillageSimState
): boolean {
  return isVillageCapabilityEnabled(
    villageCapabilitiesFromState(state),
    "residentLife"
  );
}

/** True when idle routing uses utility scoring (distinct from micro-reactions-only). */
export function utilityAiCapabilityActive(state: VillageSimState): boolean {
  return state.config.emergence?.utilityAi === true;
}

export function settlementCapabilityActive(state: VillageSimState): boolean {
  return isVillageCapabilityEnabled(
    villageCapabilitiesFromState(state),
    "settlement"
  );
}

export function landscapeCapabilityActive(state: VillageSimState): boolean {
  return isVillageCapabilityEnabled(
    villageCapabilitiesFromState(state),
    "landscape"
  );
}

/**
 * One scored candidate in the unified decision arena. Logistics proposals use
 * integer priority ranks; utility proposals use continuous utility scores.
 */
export interface VillageTaskProposal {
  readonly capabilityId: VillageCapabilityId;
  readonly score: number;
  readonly reasonCode: string;
  readonly proposalId: string;
}

/** Deterministic tie-break: higher score, then lexicographic proposalId. */
export function pickBestVillageTaskProposal<
  T extends VillageTaskProposal,
>(proposals: readonly T[]): T | null {
  if (proposals.length === 0) return null;
  let best = proposals[0]!;
  for (let index = 1; index < proposals.length; index += 1) {
    const candidate = proposals[index]!;
    if (
      candidate.score > best.score + 1e-12 ||
      (Math.abs(candidate.score - best.score) <= 1e-12 &&
        candidate.proposalId < best.proposalId)
    ) {
      best = candidate;
    }
  }
  return best;
}