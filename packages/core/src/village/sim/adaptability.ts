/**
 * Pure, deterministic Adaptability Tiers 1, 2 & 3 planner.
 * Zero-UI core module — no Math.random, wall-clock timers, or web dependencies.
 *
 * Tier 1 prefers routing a detour path when one exists within the allowed cost ratio.
 * Tier 2 clears an unprotected blocking structure (never terrain, edges, or
 * player-touched structures) with a floored material refund when no viable detour exists.
 * Tier 3 relocates an isolated site to the nearest reachable, unoccupied candidate node.
 */

export const DEFAULT_BLOCKAGE_DEMAND_THRESHOLD = 3;
export const DEFAULT_DETOUR_MAX_RATIO = 2.0;
export const DEFAULT_DEMOLISH_REFUND_RATIO = 0.5;
export const DEFAULT_MAX_TRACKED_BLOCKAGES = 64;
export const DEFAULT_MAX_RELOCATION_DISTANCE = 8;

export interface VillageBlockageRecord {
  fromId: string;
  toId: string;
  blockerIds: readonly string[];
  count: number;
  lastTick: number;
}

export interface VillageBlockageTracker {
  readonly records: Record<string, VillageBlockageRecord>;
}

export interface VillageBlockerInfo {
  readonly id: string;
  readonly kind: "structure" | "terrain" | "edge";
  readonly playerTouched?: boolean;
  readonly buildCostMaterials?: number;
}

export interface VillageRelocationCandidate {
  readonly nodeId: string;
  readonly x: number;
  readonly y: number;
  readonly reachable: boolean;
  readonly occupied: boolean;
}

export interface VillageIsolatedSiteInput {
  readonly siteId: string;
  readonly fromNodeId: string;
  readonly x: number;
  readonly y: number;
  readonly candidates: readonly VillageRelocationCandidate[];
  readonly maxDistance?: number;
}

export type VillageAdaptationPlan =
  | { readonly kind: "none"; readonly reason: string }
  | {
      readonly kind: "detour_path";
      readonly fromId: string;
      readonly toId: string;
      readonly detourCost: number;
      readonly directCost: number;
      readonly reason: string;
    }
  | {
      readonly kind: "clear_blocker";
      readonly fromId: string;
      readonly toId: string;
      readonly blockerId: string;
      readonly refundMaterials: number;
      readonly reason: string;
    }
  | {
      readonly kind: "relocate_site";
      readonly siteId: string;
      readonly fromNodeId: string;
      readonly toNodeId: string;
      readonly distance: number;
      readonly reason: string;
    };

export interface RecordBlockedJourneyInput {
  readonly fromId: string;
  readonly toId: string;
  readonly blockerIds: readonly string[];
  readonly tick: number;
  readonly maxEntries?: number;
}

export interface ChooseAdaptationPlanInput {
  readonly fromId: string;
  readonly toId: string;
  readonly directCost: number;
  readonly detourCost: number | null;
  readonly count: number;
  readonly blockers: readonly VillageBlockerInfo[];
  readonly demandThreshold?: number;
  readonly maxDetourRatio?: number;
  readonly refundRatio?: number;
  readonly isolatedSite?: VillageIsolatedSiteInput;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizePair(fromId: string, toId: string): [string, string] {
  return compareStrings(fromId, toId) <= 0 ? [fromId, toId] : [toId, fromId];
}

function makeBlockageKey(fromId: string, toId: string): string {
  const [a, b] = normalizePair(fromId, toId);
  return `${a}->${b}`;
}

export function createBlockageTracker(): VillageBlockageTracker {
  return { records: {} };
}

export function recordBlockedJourney(
  tracker: VillageBlockageTracker,
  input: RecordBlockedJourneyInput
): VillageBlockageTracker {
  const maxEntries =
    typeof input.maxEntries === "number" && Number.isFinite(input.maxEntries)
      ? Math.max(0, Math.floor(input.maxEntries))
      : DEFAULT_MAX_TRACKED_BLOCKAGES;

  if (maxEntries === 0) {
    return { records: {} };
  }

  const [fromId, toId] = normalizePair(input.fromId, input.toId);
  const key = `${fromId}->${toId}`;
  const existing = tracker.records[key];
  const blockerIds = [...new Set(input.blockerIds)].sort(compareStrings);
  const nextTick = Number.isFinite(input.tick) ? input.tick : 0;

  const nextRecords: Record<string, VillageBlockageRecord> = {
    ...tracker.records,
    [key]: {
      fromId,
      toId,
      blockerIds,
      count: existing ? existing.count + 1 : 1,
      lastTick: existing ? Math.max(existing.lastTick, nextTick) : nextTick,
    },
  };

  const keys = Object.keys(nextRecords);
  if (keys.length > maxEntries) {
    const ordered = keys
      .map((entryKey) => ({ key: entryKey, lastTick: nextRecords[entryKey]!.lastTick }))
      .sort((a, b) => {
        if (a.lastTick !== b.lastTick) return a.lastTick - b.lastTick;
        return compareStrings(a.key, b.key);
      });
    const toEvict = ordered.length - maxEntries;
    for (let i = 0; i < toEvict; i += 1) {
      delete nextRecords[ordered[i]!.key];
    }
  }

  return { records: nextRecords };
}

export function clearBlockageRecord(
  tracker: VillageBlockageTracker,
  fromId: string,
  toId: string
): VillageBlockageTracker {
  const key = makeBlockageKey(fromId, toId);
  if (!(key in tracker.records)) {
    return tracker;
  }
  const nextRecords: Record<string, VillageBlockageRecord> = { ...tracker.records };
  delete nextRecords[key];
  return { records: nextRecords };
}

export function computeDemolishRefund(
  buildCostMaterials: number,
  ratio: number = DEFAULT_DEMOLISH_REFUND_RATIO
): number {
  if (!Number.isFinite(buildCostMaterials) || buildCostMaterials <= 0) {
    return 0;
  }
  if (!Number.isFinite(ratio) || ratio <= 0) {
    return 0;
  }
  return Math.max(0, Math.floor(buildCostMaterials * ratio));
}

export function findRelocationCandidate(
  origin: { x: number; y: number },
  candidates: readonly VillageRelocationCandidate[],
  maxDistance: number = DEFAULT_MAX_RELOCATION_DISTANCE
): { nodeId: string; distance: number } | null {
  const limit =
    typeof maxDistance === "number" && Number.isFinite(maxDistance)
      ? maxDistance
      : DEFAULT_MAX_RELOCATION_DISTANCE;

  let best: { nodeId: string; distance: number } | null = null;
  for (const candidate of candidates) {
    if (!candidate.reachable || candidate.occupied) continue;
    const distance =
      Math.abs(candidate.x - origin.x) + Math.abs(candidate.y - origin.y);
    if (!Number.isFinite(distance) || distance > limit) continue;
    if (
      best === null ||
      distance < best.distance ||
      (distance === best.distance &&
        compareStrings(candidate.nodeId, best.nodeId) < 0)
    ) {
      best = { nodeId: candidate.nodeId, distance };
    }
  }
  return best;
}

export function chooseAdaptationPlan(
  input: ChooseAdaptationPlanInput
): VillageAdaptationPlan {
  const demandThreshold =
    typeof input.demandThreshold === "number" && Number.isFinite(input.demandThreshold)
      ? input.demandThreshold
      : DEFAULT_BLOCKAGE_DEMAND_THRESHOLD;
  const maxDetourRatio =
    typeof input.maxDetourRatio === "number" &&
    Number.isFinite(input.maxDetourRatio) &&
    input.maxDetourRatio >= 0
      ? input.maxDetourRatio
      : DEFAULT_DETOUR_MAX_RATIO;
  const refundRatio =
    typeof input.refundRatio === "number" && Number.isFinite(input.refundRatio)
      ? input.refundRatio
      : DEFAULT_DEMOLISH_REFUND_RATIO;

  if (!Number.isFinite(input.count) || input.count < demandThreshold) {
    return { kind: "none", reason: "below_threshold" };
  }

  if (
    input.detourCost !== null &&
    Number.isFinite(input.detourCost) &&
    (input.directCost <= 0 || input.detourCost <= input.directCost * maxDetourRatio)
  ) {
    return {
      kind: "detour_path",
      fromId: input.fromId,
      toId: input.toId,
      detourCost: input.detourCost,
      directCost: input.directCost,
      reason: "detour_within_ratio",
    };
  }

  const clearable = input.blockers.find(
    (blocker) => blocker.kind === "structure" && !blocker.playerTouched
  );
  if (clearable) {
    return {
      kind: "clear_blocker",
      fromId: input.fromId,
      toId: input.toId,
      blockerId: clearable.id,
      refundMaterials: computeDemolishRefund(
        clearable.buildCostMaterials ?? 0,
        refundRatio
      ),
      reason: "no_viable_detour",
    };
  }

  if (input.isolatedSite) {
    const relocated = findRelocationCandidate(
      { x: input.isolatedSite.x, y: input.isolatedSite.y },
      input.isolatedSite.candidates,
      input.isolatedSite.maxDistance
    );
    if (relocated) {
      return {
        kind: "relocate_site",
        siteId: input.isolatedSite.siteId,
        fromNodeId: input.isolatedSite.fromNodeId,
        toNodeId: relocated.nodeId,
        distance: relocated.distance,
        reason: "isolated_site_relocated",
      };
    }
  }

  return {
    kind: "none",
    reason: "only_protected_or_terrain_blockers",
  };
}
