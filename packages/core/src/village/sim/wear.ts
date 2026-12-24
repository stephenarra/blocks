/**
 * Recurring per-site wear accrual and bounded renovation loop.
 * Pure, deterministic, zero-UI core helper.
 */

import {
  appendVillageAlmanacEntry,
  createVillageAlmanacBuffer,
} from "./almanac";
import type { VillageSimState, VillageSiteRuntime } from "./types";

/** Active wear rate (~0.002/s => reaches 0.85 renovation threshold around ~425s). */
export const VILLAGE_WEAR_RATE_PER_SECOND = 0.002;

/** Wear accrual multiplier when food or materials are critically low. */
export const VILLAGE_WEAR_LOW_RESOURCE_THROTTLE = 0.25;

/** Critical store thresholds that trigger wear throttling. */
export const VILLAGE_WEAR_CRITICAL_FOOD_THRESHOLD = 2;
export const VILLAGE_WEAR_CRITICAL_MATERIALS_THRESHOLD = 2;

/** Normalized wear threshold (0..1) that triggers a bounded renovation. */
export const VILLAGE_WEAR_RENOVATION_THRESHOLD = 0.85;

/** Minimum seconds between renovation transitions on the same site. */
export const VILLAGE_WEAR_RENOVATION_COOLDOWN_SECONDS = 120;

/** Maximum concurrent renovation transitions processed in a single tick. */
export const VILLAGE_WEAR_MAX_CONCURRENT_RENOVATIONS = 2;

function finiteOrZero(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function clampWear(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/** True when total stored food or materials are below critical thresholds. */
export function isWearThrottledByResources(state: VillageSimState): boolean {
  let food = 0;
  let materials = 0;
  for (const store of state.stores) {
    const f = store.cargo.food;
    const m = store.cargo.materials;
    if (typeof f === "number" && Number.isFinite(f)) food += f;
    if (typeof m === "number" && Number.isFinite(m)) materials += m;
  }
  return (
    food < VILLAGE_WEAR_CRITICAL_FOOD_THRESHOLD ||
    materials < VILLAGE_WEAR_CRITICAL_MATERIALS_THRESHOLD
  );
}

function activeWorkerSiteIds(state: VillageSimState): Set<string> {
  const active = new Set<string>();
  for (const resident of state.residents) {
    if (resident.task?.kind === "work") {
      active.add(resident.task.siteId);
    }
  }
  return active;
}

function isSiteActive(
  siteId: string,
  runtime: VillageSiteRuntime,
  workerSites: ReadonlySet<string>
): boolean {
  return (
    runtime.progressSeconds > 0 ||
    runtime.completed > 0 ||
    workerSites.has(siteId)
  );
}

export interface VillageWearStepResult {
  readonly renovatedSiteIds: readonly string[];
  readonly throttled: boolean;
}

/**
 * Advance `activeAgeSeconds` and `wear` for all active sites by `dt` seconds.
 * When a site crosses `VILLAGE_WEAR_RENOVATION_THRESHOLD`, respects cooldown
 * and the per-tick concurrency cap before resetting wear, updating
 * `lastTransitionAtSeconds`, and appending an Almanac entry.
 */
export function stepSiteWearAndRenovation(
  state: VillageSimState,
  dt: number
): VillageWearStepResult {
  if (!Number.isFinite(dt) || dt <= 0) {
    return { renovatedSiteIds: [], throttled: false };
  }

  const throttled = isWearThrottledByResources(state);
  const wearRate =
    VILLAGE_WEAR_RATE_PER_SECOND *
    (throttled ? VILLAGE_WEAR_LOW_RESOURCE_THROTTLE : 1);
  const workerSites = activeWorkerSiteIds(state);
  const siteIds = Object.keys(state.siteStates).sort();
  const renovatedSiteIds: string[] = [];

  for (const siteId of siteIds) {
    const runtime = state.siteStates[siteId];
    if (!runtime) continue;
    if (!isSiteActive(siteId, runtime, workerSites)) continue;

    const nextAge = Math.max(0, finiteOrZero(runtime.activeAgeSeconds) + dt);
    const nextWear = clampWear(finiteOrZero(runtime.wear) + dt * wearRate);
    runtime.activeAgeSeconds = nextAge;
    runtime.wear = nextWear;

    if (
      renovatedSiteIds.length >= VILLAGE_WEAR_MAX_CONCURRENT_RENOVATIONS ||
      nextWear < VILLAGE_WEAR_RENOVATION_THRESHOLD
    ) {
      continue;
    }

    const lastTransition = finiteOrZero(runtime.lastTransitionAtSeconds);
    if (
      state.elapsedSeconds - lastTransition <
      VILLAGE_WEAR_RENOVATION_COOLDOWN_SECONDS
    ) {
      continue;
    }

    runtime.wear = 0;
    runtime.lastTransitionAtSeconds = state.elapsedSeconds;
    renovatedSiteIds.push(siteId);

    const buffer = state.almanac ?? createVillageAlmanacBuffer();
    state.almanac = appendVillageAlmanacEntry(buffer, {
      tick: state.tick,
      kind: "renovation",
      targetId: siteId,
      summary: `${siteId} renovated after reaching wear threshold`,
    });
  }

  return { renovatedSiteIds, throttled };
}
