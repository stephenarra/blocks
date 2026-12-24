/**
 * Pure utility-AI scoring and action selection for the village simulation.
 *
 * Residents compare reachable, non-full smart-object advertisements and one
 * optional exploration frontier using bounded drives, optional skill affinity,
 * influence-field modifiers, travel cost and deterministic jitter. This module
 * only chooses an intent; it never mutates state, starts tasks, moves residents
 * or transfers cargo.
 */

import type {
  VillageAdvertisement,
  VillageAdvertisementActionKind,
  VillageDecisionCandidateTrace,
  VillageDecisionTrace,
  VillageDriveId,
  VillageDrives,
} from "./types";

const VILLAGE_DRIVE_IDS: readonly VillageDriveId[] = Object.freeze([
  "hunger",
  "energy",
  "warmth",
  "social",
  "curiosity",
  "safety",
]);

/** Route-cost penalty per edge unit of travel. */
const TRAVEL_PENALTY_PER_EDGE = 0.08;
/** Civic work still prefers nearby sites, but distant food docks remain viable. */
const DUTY_TRAVEL_PENALTY_PER_EDGE = 0.03;
/** Small utility bonus when an advertisement's relief matches a local field. */
const FIELD_MATCH_WEIGHT = 0.12;
/** Small utility penalty for crowded rest/warm/socialize sites. */
const CROWDING_PENALTY_WEIGHT = 0.08;
/** Baseline appeal of exploring a frontier node before novelty is added. */
const EXPLORE_BASE_SCORE = 0.35;
/** Maximum deterministic jitter in either direction. */
const JITTER_RANGE = 0.03;
/** Default saturation rate for skill affinity. */
const DEFAULT_SKILL_AFFINITY_RATE = 0.7;
const MAX_TRACE_CANDIDATES = 3;

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const UINT32_MAX = 0xffffffff;

const CROWDING_SENSITIVE_ACTIONS: ReadonlySet<VillageAdvertisementActionKind> =
  new Set<VillageAdvertisementActionKind>(["rest", "warm", "socialize"]);

export interface VillageUtilityCandidateInput {
  readonly advertisement: VillageAdvertisement;
  /** Route cost in edge units; `Infinity` when unreachable. */
  readonly travelCost: number;
  readonly reachable: boolean;
  readonly fieldWarmth: number;
  readonly fieldSafety: number;
  readonly fieldCrowding: number;
  readonly fieldNovelty: number;
  readonly currentUsers: number;
  /**
   * Settlement duty bonus for understocked production or a selected project.
   * Personal drives still decide among ordinary needs; this keeps village
   * work competitive when stores or construction would otherwise stall.
   */
  readonly dutyBonus?: number;
}

/** Resident/context fields needed to score one candidate. */
export interface VillageUtilityScoreContext {
  readonly residentId: string;
  readonly tick: number;
  readonly seed: number;
  readonly drives: VillageDrives;
  readonly skills: Readonly<Record<string, number>>;
  readonly skillsEnabled: boolean;
  readonly skillAffinityWeight: number;
}

export interface VillageUtilityDecisionInput {
  readonly residentId: string;
  readonly tick: number;
  readonly atSeconds: number;
  readonly seed: number;
  readonly drives: VillageDrives;
  readonly skills: Readonly<Record<string, number>>;
  readonly skillsEnabled: boolean;
  readonly skillAffinityWeight: number;
  readonly candidates: readonly VillageUtilityCandidateInput[];
  readonly exploreNodeId: string | null;
  readonly exploreTravelCost: number;
  readonly exploreNovelty: number;
}

export interface VillageUtilityIntent {
  readonly kind: "advertisement" | "explore" | "none";
  readonly advertisementId: string | null;
  readonly siteId: string | null;
  readonly actionKind: VillageAdvertisementActionKind | null;
  readonly targetNodeId: string | null;
}

export interface VillageUtilityDecision {
  readonly intent: VillageUtilityIntent;
  readonly trace: VillageDecisionTrace;
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function nonNegativeFinite(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function normalizeIntegerText(value: number): string {
  const normalized = Number.isFinite(value) ? Math.trunc(value) : 0;
  return String(normalized === 0 ? 0 : normalized);
}

function mixText(hash: number, text: string): number {
  let mixed = (hash ^ text.length) >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    mixed ^= text.charCodeAt(index);
    mixed = Math.imul(mixed, FNV_PRIME) >>> 0;
  }
  return mixed >>> 0;
}

/**
 * Smooth skill affinity in `0..1`: `1 - exp(-k * skillLevel)` with `k = 0.7`
 * by default. Non-positive or non-finite skill levels yield `0`.
 */
export function villageSkillAffinity(
  skillLevel: number,
  rate: number = DEFAULT_SKILL_AFFINITY_RATE
): number {
  if (!Number.isFinite(skillLevel) || skillLevel <= 0) return 0;
  const k =
    Number.isFinite(rate) && rate > 0 ? rate : DEFAULT_SKILL_AFFINITY_RATE;
  const affinity = 1 - Math.exp(-k * skillLevel);
  return clampUnit(affinity);
}

/**
 * Deterministic jitter in `[-0.03, 0.03]` derived only from the seed,
 * resident ID, tick and advertisement ID. Repeated calls are identical.
 */
export function villageDeterministicJitter(
  seed: number,
  residentId: string,
  tick: number,
  advertisementId: string
): number {
  let hash = FNV_OFFSET_BASIS;
  hash = mixText(hash, normalizeIntegerText(seed));
  hash = mixText(hash, residentId);
  hash = mixText(hash, normalizeIntegerText(tick));
  hash = mixText(hash, advertisementId);
  const unit = (hash >>> 0) / UINT32_MAX;
  const jitter = (unit * 2 - 1) * JITTER_RANGE;
  return Object.is(jitter, -0) ? 0 : jitter;
}

function driveScoreFor(
  drives: VillageDrives,
  advertisement: VillageAdvertisement
): number {
  let score = 0;
  for (const driveId of VILLAGE_DRIVE_IDS) {
    const urgency = clampUnit(drives[driveId]);
    if (urgency <= 0) continue;
    const effect = advertisement.driveEffects[driveId];
    if (typeof effect !== "number" || !Number.isFinite(effect) || effect >= 0) {
      continue;
    }
    score += urgency * -effect;
  }
  return score;
}

function fieldModifierFor(
  candidate: VillageUtilityCandidateInput,
  drives: VillageDrives
): number {
  const advertisement = candidate.advertisement;
  const effects = advertisement.driveEffects;
  let modifier = 0;

  const warmthEffect = effects.warmth ?? 0;
  if (
    typeof warmthEffect === "number" &&
    Number.isFinite(warmthEffect) &&
    warmthEffect < 0
  ) {
    modifier +=
      FIELD_MATCH_WEIGHT *
      clampUnit(candidate.fieldWarmth) *
      clampUnit(drives.warmth);
  }

  const safetyEffect = effects.safety ?? 0;
  if (
    typeof safetyEffect === "number" &&
    Number.isFinite(safetyEffect) &&
    safetyEffect < 0
  ) {
    modifier +=
      FIELD_MATCH_WEIGHT *
      clampUnit(candidate.fieldSafety) *
      clampUnit(drives.safety);
  }

  const curiosityEffect = effects.curiosity ?? 0;
  if (
    typeof curiosityEffect === "number" &&
    Number.isFinite(curiosityEffect) &&
    curiosityEffect < 0
  ) {
    modifier +=
      FIELD_MATCH_WEIGHT *
      clampUnit(candidate.fieldNovelty) *
      clampUnit(drives.curiosity);
  }

  if (CROWDING_SENSITIVE_ACTIONS.has(advertisement.actionKind)) {
    modifier -= CROWDING_PENALTY_WEIGHT * clampUnit(candidate.fieldCrowding);
  }

  return modifier;
}

function skillBonusFor(
  context: VillageUtilityScoreContext,
  advertisement: VillageAdvertisement
): number {
  if (!context.skillsEnabled) return 0;
  const skillId = advertisement.skillId;
  if (typeof skillId !== "string" || skillId.length === 0) return 0;
  const rawLevel = Object.prototype.hasOwnProperty.call(context.skills, skillId)
    ? context.skills[skillId]
    : 0;
  const level = typeof rawLevel === "number" ? rawLevel : 0;
  const weight = nonNegativeFinite(context.skillAffinityWeight);
  if (weight <= 0) return 0;
  return weight * villageSkillAffinity(level);
}

/**
 * Scores one advertisement candidate for a resident context. Eligibility
 * (reachability, capacity) is the caller's responsibility; this function
 * always returns a finite candidate trace.
 */
export function scoreVillageAdvertisement(
  candidate: VillageUtilityCandidateInput,
  context: VillageUtilityScoreContext
): VillageDecisionCandidateTrace {
  const advertisement = candidate.advertisement;
  const driveScore = driveScoreFor(context.drives, advertisement);
  const skillBonus = skillBonusFor(context, advertisement);
  const fieldModifier = fieldModifierFor(candidate, context.drives);
  const travelCost = Number.isFinite(candidate.travelCost)
    ? Math.max(0, candidate.travelCost)
    : 0;
  const dutyBonus = nonNegativeFinite(candidate.dutyBonus ?? 0);
  const travelPenalty =
    (dutyBonus > 0 ? DUTY_TRAVEL_PENALTY_PER_EDGE : TRAVEL_PENALTY_PER_EDGE) *
    travelCost;
  const jitter = villageDeterministicJitter(
    context.seed,
    context.residentId,
    context.tick,
    advertisement.id
  );
  const totalScore =
    driveScore + skillBonus + fieldModifier + dutyBonus - travelPenalty + jitter;
  return {
    advertisementId: advertisement.id,
    siteId: advertisement.siteId,
    actionKind: advertisement.actionKind,
    totalScore,
    driveScore,
    skillBonus,
    fieldModifier,
    travelPenalty,
    jitter,
  };
}

export function isVillageUtilityCandidateEligible(
  candidate: VillageUtilityCandidateInput
): boolean {
  if (!candidate.reachable) return false;
  if (!Number.isFinite(candidate.travelCost) || candidate.travelCost < 0) {
    return false;
  }
  const currentUsers = Number.isFinite(candidate.currentUsers)
    ? Math.max(0, candidate.currentUsers)
    : 0;
  return currentUsers < candidate.advertisement.maxConcurrentUsers;
}

function compareScoredCandidates(
  left: VillageDecisionCandidateTrace,
  right: VillageDecisionCandidateTrace
): number {
  if (left.totalScore !== right.totalScore) {
    return right.totalScore - left.totalScore;
  }
  const byAdvertisement = compareText(
    left.advertisementId,
    right.advertisementId
  );
  if (byAdvertisement !== 0) return byAdvertisement;
  return compareText(left.siteId, right.siteId);
}

/** Scores the optional exploration frontier using the same formula as `chooseVillageUtilityAction`. */
export function scoreVillageExploreOption(
  input: VillageUtilityDecisionInput
): { readonly nodeId: string; readonly score: number } | null {
  if (input.exploreNodeId === null || input.exploreNodeId.length === 0) {
    return null;
  }
  if (
    !Number.isFinite(input.exploreTravelCost) ||
    input.exploreTravelCost < 0
  ) {
    return null;
  }
  const curiosity = clampUnit(input.drives.curiosity);
  const novelty = nonNegativeFinite(input.exploreNovelty);
  const travelPenalty = TRAVEL_PENALTY_PER_EDGE * input.exploreTravelCost;
  const score = curiosity * (EXPLORE_BASE_SCORE + novelty) - travelPenalty;
  if (!(score > 0)) return null;
  return { nodeId: input.exploreNodeId, score };
}

/**
 * Chooses the highest-utility intent among reachable, non-full
 * advertisements and an optional exploration frontier. Never mutates inputs.
 */
export function chooseVillageUtilityAction(
  input: VillageUtilityDecisionInput
): VillageUtilityDecision {
  const scored: Array<{
    readonly trace: VillageDecisionCandidateTrace;
    readonly advertisement: VillageAdvertisement;
  }> = [];
  for (const candidate of input.candidates) {
    if (!isVillageUtilityCandidateEligible(candidate)) continue;
    scored.push({
      trace: scoreVillageAdvertisement(candidate, input),
      advertisement: candidate.advertisement,
    });
  }
  scored.sort((left, right) => compareScoredCandidates(left.trace, right.trace));

  const top = scored.slice(0, MAX_TRACE_CANDIDATES);
  const topTraces = top.map((entry) => entry.trace);
  const best = top[0];
  const explore = scoreVillageExploreOption(input);

  const exploreWins =
    explore !== null &&
    (best === undefined || explore.score > best.trace.totalScore);

  if (exploreWins && explore !== null) {
    return {
      intent: {
        kind: "explore",
        advertisementId: null,
        siteId: null,
        actionKind: "explore",
        targetNodeId: explore.nodeId,
      },
      trace: {
        residentId: input.residentId,
        tick: input.tick,
        atSeconds: input.atSeconds,
        chosenAdvertisementId: null,
        candidates: topTraces,
      },
    };
  }

  if (best !== undefined) {
    const advertisement = best.advertisement;
    const targetNodeId =
      advertisement.nodeIds.length > 0 ? advertisement.nodeIds[0]! : null;
    return {
      intent: {
        kind: "advertisement",
        advertisementId: advertisement.id,
        siteId: advertisement.siteId,
        actionKind: advertisement.actionKind,
        targetNodeId,
      },
      trace: {
        residentId: input.residentId,
        tick: input.tick,
        atSeconds: input.atSeconds,
        chosenAdvertisementId: best.trace.advertisementId,
        candidates: topTraces,
      },
    };
  }

  return {
    intent: {
      kind: "none",
      advertisementId: null,
      siteId: null,
      actionKind: null,
      targetNodeId: null,
    },
    trace: {
      residentId: input.residentId,
      tick: input.tick,
      atSeconds: input.atSeconds,
      chosenAdvertisementId: null,
      candidates: topTraces,
    },
  };
}
