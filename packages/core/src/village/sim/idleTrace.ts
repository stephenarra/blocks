/**
 * Bounded decision traces for the idle task arena (logistics + utility).
 */

import type { VillageCapabilityId } from "./capabilities";
import type {
  VillageAdvertisementActionKind,
  VillageDecisionCandidateTrace,
  VillageDecisionTrace,
  VillageSimState,
} from "./types";
import { resolveVillageEmergenceFlags } from "./emergence";

const MAX_ARENA_TRACE_CANDIDATES = 3;

export interface VillageArenaTraceProposal {
  readonly capabilityId: VillageCapabilityId;
  readonly score: number;
  readonly reasonCode: string;
  readonly proposalId: string;
  readonly siteId: string;
  readonly actionKind: VillageAdvertisementActionKind;
  readonly advertisementId?: string;
  readonly dutyBonus?: number;
  readonly travelCost?: number;
}

export function recordDecisionTracesEnabled(state: VillageSimState): boolean {
  return resolveVillageEmergenceFlags(state.config.emergence).recordDecisionTraces;
}

function compareProposalScores(
  left: VillageArenaTraceProposal,
  right: VillageArenaTraceProposal
): number {
  if (right.score > left.score + 1e-12) return 1;
  if (left.score > right.score + 1e-12) return -1;
  if (left.proposalId < right.proposalId) return -1;
  if (left.proposalId > right.proposalId) return 1;
  return 0;
}

function toCandidateTrace(
  proposal: VillageArenaTraceProposal
): VillageDecisionCandidateTrace {
  const travelPenalty =
    proposal.travelCost !== undefined && Number.isFinite(proposal.travelCost)
      ? proposal.travelCost
      : 0;
  return {
    advertisementId: proposal.advertisementId ?? proposal.proposalId,
    siteId: proposal.siteId,
    actionKind: proposal.actionKind,
    totalScore: proposal.score,
    driveScore: 0,
    skillBonus: 0,
    fieldModifier: proposal.dutyBonus ?? 0,
    travelPenalty,
    jitter: 0,
    proposalId: proposal.proposalId,
    capabilityId: proposal.capabilityId,
    reasonCode: proposal.reasonCode,
    ...(proposal.dutyBonus !== undefined
      ? { dutyBonus: proposal.dutyBonus }
      : {}),
  };
}

export function buildArenaDecisionTrace(
  state: VillageSimState,
  residentId: string,
  proposals: readonly VillageArenaTraceProposal[],
  winner: VillageArenaTraceProposal | null
): VillageDecisionTrace {
  const ranked = [...proposals].sort(compareProposalScores);
  const top = ranked.slice(0, MAX_ARENA_TRACE_CANDIDATES);
  const chosen = winner ?? ranked[0] ?? null;
  return {
    residentId,
    tick: state.tick,
    atSeconds: state.elapsedSeconds,
    chosenAdvertisementId: chosen?.advertisementId ?? null,
    chosenProposalId: chosen?.proposalId ?? null,
    chosenCapabilityId: chosen?.capabilityId ?? null,
    chosenReasonCode: chosen?.reasonCode ?? null,
    candidates: top.map(toCandidateTrace),
  };
}

export function applyArenaDecisionTrace(
  state: VillageSimState,
  resident: { id: string; lastDecisionTrace?: VillageDecisionTrace | null },
  proposals: readonly VillageArenaTraceProposal[],
  winner: VillageArenaTraceProposal | null
): void {
  if (!recordDecisionTracesEnabled(state)) return;
  resident.lastDecisionTrace = buildArenaDecisionTrace(
    state,
    resident.id,
    proposals,
    winner
  );
}

/** Classic hunger routing to a stocked store (outside the utility arena). */
export function recordHungerEatDecision(
  state: VillageSimState,
  resident: { id: string; lastDecisionTrace?: VillageDecisionTrace | null },
  storeSiteId: string
): void {
  const winner: VillageArenaTraceProposal = {
    capabilityId: "logistics",
    score: 1,
    reasonCode: "hungry",
    proposalId: `logistics:eat:${storeSiteId}`,
    siteId: storeSiteId,
    actionKind: "eat",
    advertisementId: `${storeSiteId}:eat`,
  };
  applyArenaDecisionTrace(state, resident, [winner], winner);
}