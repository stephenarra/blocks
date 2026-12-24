/**
 * Web-side adaptability adapter for `/village`.
 *
 * Pure helpers only: no DOM, Three.js, React, or runtime side effects.
 * Mirrors the lightweight adaptability contract so the web layer can filter
 * demolishable placements, protect player-touched or essential structures,
 * build adaptation proposals, and format human-readable Almanac log entries.
 */

export type AdaptationActionKind = "detour_path" | "clear_blocker";

export interface AdaptationCell {
  readonly x: number;
  readonly z: number;
}

export interface AdaptablePlacement {
  readonly playerTouched?: boolean;
  readonly kind?: string;
}

export interface AdaptationBlockerInput extends AdaptablePlacement {
  readonly id: string;
  readonly routeId?: string;
  readonly detourCells?: readonly AdaptationCell[];
  readonly reason?: string;
  readonly tick?: number;
}

export interface AdaptationPlan {
  readonly action: AdaptationActionKind;
  readonly blockerId?: string;
  readonly blockerKind?: string;
  readonly routeId?: string;
  readonly detourCells?: readonly AdaptationCell[];
  readonly reason?: string;
  readonly tick?: number;
}

/**
 * Placement kinds that villagers must never demolish automatically, even when
 * not explicitly marked `playerTouched`.
 */
export const PROTECTED_PLACEMENT_KINDS: ReadonlySet<string> = new Set([
  "cottage",
  "garden",
  "store",
  "dock",
  "bridge",
  "channel",
  "workshop",
  "bakery",
  "boathouse",
  "mill",
  "smokehouse",
  "kiln",
]);

/**
 * Returns `true` if a placement is protected from automatic clearing because
 * the player has touched it or it is an essential settlement structure.
 */
export function isBlockerProtected(placement: AdaptablePlacement): boolean {
  if (placement.playerTouched === true) return true;
  if (typeof placement.kind === "string" && PROTECTED_PLACEMENT_KINDS.has(placement.kind)) {
    return true;
  }
  return false;
}

/**
 * Returns only placements that are eligible for automatic clearing.
 */
export function filterDemolishablePlacements<T extends AdaptablePlacement>(
  placements: readonly T[]
): T[] {
  return placements.filter((placement) => !isBlockerProtected(placement));
}

function formatBlockerLabel(blockerKind?: string, blockerId?: string): string {
  const kind = blockerKind?.trim();
  const id = blockerId?.trim();
  if (kind && id) return `${kind} (${id})`;
  if (kind) return kind;
  if (id) return `blocker (${id})`;
  return "blocker";
}

/**
 * Returns a human-readable Almanac log entry describing an adaptation plan.
 */
export function describeAdaptationAction(plan: AdaptationPlan): string {
  const blocker = formatBlockerLabel(plan.blockerKind, plan.blockerId);
  const routeSuffix = plan.routeId?.trim() ? ` for route ${plan.routeId.trim()}` : "";
  const reasonSuffix = plan.reason?.trim() ? ` — ${plan.reason.trim()}` : "";

  switch (plan.action) {
    case "detour_path": {
      const stepCount = plan.detourCells?.length ?? 0;
      const stepsClause =
        stepCount > 0 ? ` (${stepCount} ${stepCount === 1 ? "step" : "steps"})` : "";
      return `Charted a detour path${stepsClause} around ${blocker}${routeSuffix}${reasonSuffix}.`;
    }
    case "clear_blocker":
      return `Cleared ${blocker} to restore passage${routeSuffix}${reasonSuffix}.`;
  }
}

/**
 * Compact one-line summary matching `describeAdaptationAction`.
 */
export function formatAdaptationSummary(plan: AdaptationPlan): string {
  return describeAdaptationAction(plan);
}

/**
 * Builds deterministic adaptation proposals for a list of blockers:
 * protected placements receive `detour_path`, unprotected ones `clear_blocker`.
 */
export function buildAdaptationProposals(
  inputs: readonly AdaptationBlockerInput[]
): AdaptationPlan[] {
  return inputs.map((input) => ({
    action: isBlockerProtected(input) ? "detour_path" : "clear_blocker",
    blockerId: input.id,
    blockerKind: input.kind,
    routeId: input.routeId,
    detourCells: input.detourCells,
    reason: input.reason,
    tick: input.tick,
  }));
}
