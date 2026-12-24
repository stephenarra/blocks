/**
 * Pure village landscape history: footfall trails and fallow gardens.
 *
 * This module is a zero-UI, deterministic companion to the village
 * simulation. It does not run tasks, choose routes, move cargo or change site
 * production. Callers feed it two real outcomes only:
 *
 * - `recordLandFootfall` for a walking leg that actually finished on a valid,
 *   passable land (`path`) edge in the current graph.
 * - `recordLandTending` for a batch that actually completed at a garden
 *   site.
 *
 * History state uses copy-on-write updates: `stepLandHistory` is a no-op that
 * returns the exact same state object until the graph/environment revision
 * changes, and individual trail/site records are structurally shared until
 * touched. Decay and fallow status are evaluated lazily from simulation
 * `elapsedSeconds` on observation, so no per-tick map copy or sweep is needed
 * and the history stays bounded by the actual graph edges and sites.
 */

import { findVillageEdge } from "./graph";
import type {
  VillageGraph,
  VillageGraphEdge,
  VillageProjectRule,
  VillageSiteDefinition,
} from "./types";

export const VILLAGE_LAND_HISTORY_SCHEMA_VERSION = 1 as const;

/**
 * Quantized trail wear levels: 0 fresh, 1 faint trace, 2 worn trail,
 * 3 dirt path, 4 deep worn path. Tunable thresholds are in "wear points";
 * every completed walking leg adds footfall wear to its land edge's trail.
 * Four completed legs within the first minute reliably reach a dirt path.
 */
export const VILLAGE_LAND_TRAIL_WEAR_THRESHOLDS = Object.freeze([
  0, 1, 2.5, 5, 9,
] as const);
export const VILLAGE_LAND_FOOTFALL_WEAR = 1.5;
/** One wear point fades per 45 idle seconds (dirt paths soften over minutes). */
export const VILLAGE_LAND_WEAR_DECAY_SECONDS_PER_POINT = 45;
export const VILLAGE_LAND_WEAR_DECAY_PER_SECOND =
  1 / VILLAGE_LAND_WEAR_DECAY_SECONDS_PER_POINT;
export const VILLAGE_LAND_MAX_WEAR_POINTS =
  VILLAGE_LAND_TRAIL_WEAR_THRESHOLDS[
    VILLAGE_LAND_TRAIL_WEAR_THRESHOLDS.length - 1
  ];
export const VILLAGE_LAND_DIRT_PATH_WEAR_LEVEL = 3;
/** Sustained inactivity after a completed/recorded tending batch before fallow. */
export const VILLAGE_LAND_FALLOW_INACTIVITY_SECONDS = 30;

/** Trail wear is quantized to these discrete levels for canonical output. */
export type VillageLandTrailWearLevel = 0 | 1 | 2 | 3 | 4;

export interface VillageLandHistoryConfig {
  /** Wear points added by one completed walking leg on a valid land edge. */
  readonly footfallWear: number;
  /** Wear points lost per second of idle simulation time. */
  readonly wearDecayPerSecond: number;
  /** Quantization thresholds indexed by wear level (level 0 at threshold 0). */
  readonly wearLevelThresholds: readonly number[];
  /** Inactivity seconds after tending before a garden is fallow. */
  readonly fallowInactivitySeconds: number;
}

export const DEFAULT_VILLAGE_LAND_HISTORY_CONFIG: VillageLandHistoryConfig =
  Object.freeze({
    footfallWear: VILLAGE_LAND_FOOTFALL_WEAR,
    wearDecayPerSecond: VILLAGE_LAND_WEAR_DECAY_PER_SECOND,
    wearLevelThresholds: VILLAGE_LAND_TRAIL_WEAR_THRESHOLDS,
    fallowInactivitySeconds: VILLAGE_LAND_FALLOW_INACTIVITY_SECONDS,
  });

/**
 * Minimal read-only context accepted by the history functions. A full
 * `VillageSimState` satisfies it structurally, while pure tests can pass a
 * small fixture context.
 */
export interface VillageLandHistoryContext {
  readonly graph: VillageGraph;
  readonly sites: readonly VillageSiteDefinition[];
  readonly elapsedSeconds: number;
  readonly graphVersion: number;
  readonly environmentRevision: number;
}

export interface VillageLandTrailRecord {
  readonly edgeId: string;
  readonly from: string;
  readonly to: string;
  /** Cumulative completed walking legs on this edge (never decays). */
  readonly passages: number;
  /** Wear points as of `lastFootfallAtSeconds`, before lazy idle decay. */
  readonly wearPoints: number;
  /** Simulation time of the last completed leg (or last materialized decay). */
  readonly lastFootfallAtSeconds: number;
}

export interface VillageTendedSiteRecord {
  readonly siteId: string;
  /** Number of completed production batches recorded as tending. */
  readonly tendedCount: number;
  /** Simulation time of the most recent completed production batch. */
  readonly lastTendedAtSeconds: number;
}

export interface VillageLandHistoryState {
  readonly schemaVersion: typeof VILLAGE_LAND_HISTORY_SCHEMA_VERSION;
  readonly trails: Readonly<Record<string, VillageLandTrailRecord>>;
  readonly tendedSites: Readonly<Record<string, VillageTendedSiteRecord>>;
  /** Last actual graph version reconciled by `stepLandHistory`. */
  readonly graphVersion: number;
  /** Last actual environment revision reconciled by `stepLandHistory`. */
  readonly environmentRevision: number;
}

export interface VillageLandTrailObservation {
  readonly edgeId: string;
  readonly from: string;
  readonly to: string;
  /** Quantized current wear level after lazy idle decay. */
  readonly wear: VillageLandTrailWearLevel;
  readonly passages: number;
}

/** Canonical observable landscape history exposed on village observation. */
export interface VillageLandHistoryObservation {
  readonly trails: readonly VillageLandTrailObservation[];
  readonly fallowSiteIds: readonly string[];
}

/**
 * Optional project rule metadata requiring cumulative footfall over the
 * project's real candidate path edges before selection, in addition to the
 * existing utility demand. `passages` is the sum of completed walking legs
 * across the listed (unique, sorted) edges.
 */
export interface VillageMinimumFootfall {
  readonly edgeIds: readonly string[];
  readonly passages: number;
}

export interface VillageProjectRuleWithFootfall extends VillageProjectRule {
  readonly minimumFootfall?: VillageMinimumFootfall;
}

export interface VillageMinimumFootfallEvaluation {
  readonly met: boolean;
  readonly requiredPassages: number;
  readonly observedPassages: number;
  readonly edgeIds: readonly string[];
  readonly passagesByEdge: Readonly<Record<string, number>>;
  /** Required edges that are no longer valid passable land edges. */
  readonly missingEdgeIds: readonly string[];
}

const EPSILON = 1e-9;
const WEAR_PRECISION = 1_000_000;

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function roundWear(value: number): number {
  return Math.round(value * WEAR_PRECISION) / WEAR_PRECISION;
}

function isFiniteTime(value: number): boolean {
  return typeof value === "number" && Number.isFinite(value);
}

const graphNodeCache = new WeakMap<VillageGraph, ReadonlySet<string>>();

function graphNodeIds(graph: VillageGraph): ReadonlySet<string> {
  let ids = graphNodeCache.get(graph);
  if (!ids) {
    ids = new Set(graph.nodes.map((node) => node.id));
    graphNodeCache.set(graph, ids);
  }
  return ids;
}

/**
 * Only an existing, passable, ordinary land (`path`) edge is a valid trail
 * surface. Bridge spans and closed/removed edges never collect footfall.
 */
function validLandEdge(
  graph: VillageGraph,
  edgeId: string
): VillageGraphEdge | null {
  const edge = findVillageEdge(graph, edgeId);
  if (!edge || !edge.passable || edge.kind !== "path") return null;
  const nodes = graphNodeIds(graph);
  if (!nodes.has(edge.from) || !nodes.has(edge.to)) return null;
  return edge;
}

function isGardenSite(site: VillageSiteDefinition): boolean {
  return site.rule.type === "produce" && site.kind === "garden";
}

function maxWearPoints(config: VillageLandHistoryConfig): number {
  const thresholds = config.wearLevelThresholds;
  if (thresholds.length === 0) return 0;
  return thresholds[thresholds.length - 1]!;
}

function effectiveWearPoints(
  record: VillageLandTrailRecord,
  nowSeconds: number,
  config: VillageLandHistoryConfig
): number {
  const elapsed =
    isFiniteTime(nowSeconds) && isFiniteTime(record.lastFootfallAtSeconds)
      ? Math.max(0, nowSeconds - record.lastFootfallAtSeconds)
      : 0;
  const decayed = record.wearPoints - elapsed * config.wearDecayPerSecond;
  return decayed > 0 ? decayed : 0;
}

export function villageTrailWearLevel(
  wearPoints: number,
  config: VillageLandHistoryConfig = DEFAULT_VILLAGE_LAND_HISTORY_CONFIG
): VillageLandTrailWearLevel {
  if (!Number.isFinite(wearPoints) || wearPoints <= 0) return 0;
  const thresholds = config.wearLevelThresholds;
  let level = 0;
  for (let index = 1; index < thresholds.length; index += 1) {
    if (wearPoints + EPSILON >= thresholds[index]!) level = index;
    else break;
  }
  return Math.min(
    level,
    Math.max(0, thresholds.length - 1)
  ) as VillageLandTrailWearLevel;
}

export function createLandHistoryState(
  context?: Pick<
    VillageLandHistoryContext,
    "graphVersion" | "environmentRevision"
  >
): VillageLandHistoryState {
  return {
    schemaVersion: VILLAGE_LAND_HISTORY_SCHEMA_VERSION,
    trails: {},
    tendedSites: {},
    graphVersion: context?.graphVersion ?? -1,
    environmentRevision: context?.environmentRevision ?? -1,
  };
}

/**
 * History state is immutable/copy-on-write, so cloning shares it without
 * copying per tick. Callers obtain updated state from the record/step helpers.
 */
export function cloneLandHistoryState(
  history: VillageLandHistoryState
): VillageLandHistoryState {
  return history;
}

/**
 * Reconciles history with the actual graph/sites only when topology or
 * environment revision changed. Every unchanged tick returns the exact input
 * state object (no allocation), and untouched records are structurally shared.
 */
export function stepLandHistory(
  history: VillageLandHistoryState,
  context: VillageLandHistoryContext
): VillageLandHistoryState {
  if (
    history.graphVersion === context.graphVersion &&
    history.environmentRevision === context.environmentRevision
  ) {
    return history;
  }

  let trailsChanged = false;
  let nextTrails = history.trails;
  for (const [edgeId, record] of Object.entries(history.trails)) {
    const edge = validLandEdge(context.graph, edgeId);
    if (!edge) {
      if (!trailsChanged) {
        nextTrails = { ...history.trails };
        trailsChanged = true;
      }
      delete (nextTrails as Record<string, VillageLandTrailRecord>)[edgeId];
      continue;
    }
    if (edge.from !== record.from || edge.to !== record.to) {
      if (!trailsChanged) {
        nextTrails = { ...history.trails };
        trailsChanged = true;
      }
      (nextTrails as Record<string, VillageLandTrailRecord>)[edgeId] = {
        ...record,
        from: edge.from,
        to: edge.to,
      };
    }
  }

  const produceSiteIds = new Set(
    context.sites.filter(isGardenSite).map((site) => site.id)
  );
  let sitesChanged = false;
  let nextTendedSites = history.tendedSites;
  for (const siteId of Object.keys(history.tendedSites)) {
    if (produceSiteIds.has(siteId)) continue;
    if (!sitesChanged) {
      nextTendedSites = { ...history.tendedSites };
      sitesChanged = true;
    }
    delete (nextTendedSites as Record<string, VillageTendedSiteRecord>)[
      siteId
    ];
  }

  return {
    ...history,
    trails: trailsChanged ? nextTrails : history.trails,
    tendedSites: sitesChanged ? nextTendedSites : history.tendedSites,
    graphVersion: context.graphVersion,
    environmentRevision: context.environmentRevision,
  };
}

/**
 * Records one completed walking leg. Returns the same history object when the
 * edge is not a valid passable land edge in the current graph. The input
 * history is never mutated.
 */
export function recordLandFootfall(
  history: VillageLandHistoryState,
  context: VillageLandHistoryContext,
  edgeId: string,
  config: VillageLandHistoryConfig = DEFAULT_VILLAGE_LAND_HISTORY_CONFIG
): VillageLandHistoryState {
  const edge = validLandEdge(context.graph, edgeId);
  if (!edge) return history;
  const base = stepLandHistory(history, context);
  const now = context.elapsedSeconds;
  const previous = base.trails[edgeId];
  const decayed = previous
    ? effectiveWearPoints(previous, now, config)
    : 0;
  const nextWear = roundWear(
    Math.min(
      maxWearPoints(config),
      decayed + Math.max(0, config.footfallWear)
    )
  );
  const nextRecord: VillageLandTrailRecord = {
    edgeId,
    from: edge.from,
    to: edge.to,
    passages: (previous?.passages ?? 0) + 1,
    wearPoints: nextWear,
    lastFootfallAtSeconds: now,
  };
  return {
    ...base,
    trails: { ...base.trails, [edgeId]: nextRecord },
  };
}

/**
 * Records a completed production batch as garden tending. Only existing
 * Garden sites are accepted; other/missing sites return the input history
 * unchanged. This never edits site occupancy, stock, progress or production.
 */
export function recordLandTending(
  history: VillageLandHistoryState,
  context: VillageLandHistoryContext,
  siteId: string
): VillageLandHistoryState {
  const site = context.sites.find((entry) => entry.id === siteId);
  if (!site || !isGardenSite(site)) return history;
  const base = stepLandHistory(history, context);
  const now = context.elapsedSeconds;
  const previous = base.tendedSites[siteId];
  const nextRecord: VillageTendedSiteRecord = {
    siteId,
    tendedCount: (previous?.tendedCount ?? 0) + 1,
    lastTendedAtSeconds: now,
  };
  return {
    ...base,
    tendedSites: { ...base.tendedSites, [siteId]: nextRecord },
  };
}

/**
 * Canonical read-only observation. Trails are sorted by edge ID and include
 * only edges that are still valid in the actual graph; fallow site IDs are
 * sorted and include only existing gardens that have actually been
 * tended and then stayed inactive for the sustained fallow window. A virgin
 * garden has no tending record and therefore is never reported fallow.
 */
export function observeLandHistory(
  history: VillageLandHistoryState,
  context: VillageLandHistoryContext,
  config: VillageLandHistoryConfig = DEFAULT_VILLAGE_LAND_HISTORY_CONFIG
): VillageLandHistoryObservation {
  const now = context.elapsedSeconds;
  const trails: VillageLandTrailObservation[] = [];
  for (const edgeId of Object.keys(history.trails).sort(compareText)) {
    const edge = validLandEdge(context.graph, edgeId);
    if (!edge) continue;
    const record = history.trails[edgeId]!;
    const wearPoints = effectiveWearPoints(record, now, config);
    trails.push({
      edgeId,
      from: edge.from,
      to: edge.to,
      wear: villageTrailWearLevel(wearPoints, config),
      passages: record.passages,
    });
  }

  const siteById = new Map(context.sites.map((site) => [site.id, site] as const));
  const fallowSiteIds: string[] = [];
  for (const siteId of Object.keys(history.tendedSites).sort(compareText)) {
    const site = siteById.get(siteId);
    if (!site || !isGardenSite(site)) continue;
    const record = history.tendedSites[siteId]!;
    const inactiveSeconds = now - record.lastTendedAtSeconds;
    if (
      Number.isFinite(inactiveSeconds) &&
      inactiveSeconds + EPSILON >= config.fallowInactivitySeconds
    ) {
      fallowSiteIds.push(siteId);
    }
  }

  return { trails, fallowSiteIds };
}

/**
 * Validates and canonicalizes project footfall metadata. Edge IDs become
 * unique and sorted so rule fingerprints and replay comparisons are stable.
 */
export function normalizeMinimumFootfall(input: unknown): VillageMinimumFootfall {
  if (!input || typeof input !== "object") {
    throw new Error("village minimumFootfall is required");
  }
  const value = input as Record<string, unknown>;
  if (!Array.isArray(value.edgeIds) || value.edgeIds.length === 0) {
    throw new Error("village minimumFootfall requires non-empty edgeIds");
  }
  const seen = new Set<string>();
  for (const rawEdgeId of value.edgeIds) {
    if (typeof rawEdgeId !== "string" || rawEdgeId.length === 0) {
      throw new Error(
        "village minimumFootfall edgeIds must be non-empty strings"
      );
    }
    if (seen.has(rawEdgeId)) {
      throw new Error(
        `village minimumFootfall has duplicate edgeId ${rawEdgeId}`
      );
    }
    seen.add(rawEdgeId);
  }
  const passages = value.passages;
  if (
    typeof passages !== "number" ||
    !Number.isInteger(passages) ||
    passages < 1
  ) {
    throw new Error(
      "village minimumFootfall passages must be a positive integer"
    );
  }
  return {
    edgeIds: [...seen].sort(compareText),
    passages,
  };
}

/**
 * Evaluates the cumulative footfall half of a road/project gate. Sums actual
 * completed passages over the listed candidate path edges (never raw wear or
 * unlisted edges). Every listed edge must still be a valid land edge in the
 * current graph; removed/closed/bridge edges fail the gate.
 */
export function evaluateMinimumFootfall(
  history: VillageLandHistoryState | undefined,
  context: VillageLandHistoryContext,
  requirement: VillageMinimumFootfall | null | undefined
): VillageMinimumFootfallEvaluation {
  if (!requirement) {
    return {
      met: true,
      requiredPassages: 0,
      observedPassages: 0,
      edgeIds: [],
      passagesByEdge: {},
      missingEdgeIds: [],
    };
  }
  const edgeIds = [...new Set(requirement.edgeIds)].sort(compareText);
  const passagesByEdge: Record<string, number> = {};
  const missingEdgeIds: string[] = [];
  let observedPassages = 0;
  for (const edgeId of edgeIds) {
    if (!validLandEdge(context.graph, edgeId)) {
      missingEdgeIds.push(edgeId);
      passagesByEdge[edgeId] = 0;
      continue;
    }
    const passages = history?.trails[edgeId]?.passages ?? 0;
    passagesByEdge[edgeId] = passages;
    observedPassages += passages;
  }
  return {
    met:
      missingEdgeIds.length === 0 &&
      observedPassages + EPSILON >= requirement.passages,
    requiredPassages: requirement.passages,
    observedPassages,
    edgeIds,
    passagesByEdge,
    missingEdgeIds,
  };
}

/** Footfall gate for a requirement object; absent requirement is satisfied. */
export function minimumFootfallSatisfied(
  history: VillageLandHistoryState | undefined,
  context: VillageLandHistoryContext,
  requirement: VillageMinimumFootfall | null | undefined
): boolean {
  if (!requirement) return true;
  return evaluateMinimumFootfall(history, context, requirement).met;
}

/**
 * Footfall gate for a project rule with optional `minimumFootfall`. This is
 * additive to existing utility demand; it does not replace or reimplement the
 * project's travel-time/community evidence.
 */
export function projectMinimumFootfallSatisfied(
  history: VillageLandHistoryState | undefined,
  context: VillageLandHistoryContext,
  rule:
    | { readonly minimumFootfall?: VillageMinimumFootfall }
    | null
    | undefined
): boolean {
  return minimumFootfallSatisfied(history, context, rule?.minimumFootfall);
}
