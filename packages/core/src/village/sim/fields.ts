/**
 * Coordinate-free stigmergy and graph influence fields for the village
 * simulation.
 *
 * This module derives bounded hop-diffusion fields (`warmth`, `safety`,
 * `crowding`, `novelty`) from a `VillageGraph`, optional sources, resident
 * positions and decaying novelty spikes. It also translates worn land trails
 * into quantized desire-path edge cost multipliers that route searches can
 * apply without mutating the graph. Everything here is pure, deterministic,
 * zero-UI and expressible over node/edge IDs only.
 */

import {
  DEFAULT_VILLAGE_LAND_HISTORY_CONFIG,
  villageTrailWearLevel,
  type VillageLandHistoryState,
} from "./landHistory";
import type { VillageGraph } from "./types";

export type VillageFieldChannel = "warmth" | "safety" | "crowding" | "novelty";

export interface VillageFieldSource {
  readonly nodeId: string;
  readonly channel: VillageFieldChannel;
  readonly strength: number;
  readonly radius: number;
}

export interface VillageNoveltySpike {
  readonly nodeId: string;
  readonly strength: number;
  readonly createdAtSeconds: number;
}

export interface VillageFieldState {
  readonly noveltySpikes: readonly VillageNoveltySpike[];
  readonly fieldRevision: number;
}

export type VillageFieldSnapshot = Readonly<
  Record<VillageFieldChannel, Readonly<Record<string, number>>>
>;

export const VILLAGE_FIELD_CHANNELS = Object.freeze([
  "warmth",
  "safety",
  "crowding",
  "novelty",
] as const);

/** Maximum BFS hop radius for any field diffusion. */
export const MAX_VILLAGE_FIELD_RADIUS = 5;
/** Hop radius used to diffuse resident crowding. */
export const DEFAULT_VILLAGE_CROWDING_RADIUS = 2;
/** Hop radius used to diffuse novelty spikes. */
export const DEFAULT_VILLAGE_NOVELTY_RADIUS = MAX_VILLAGE_FIELD_RADIUS;
/** Seconds a novelty spike takes to decay linearly to zero. */
export const DEFAULT_VILLAGE_NOVELTY_DECAY_SECONDS = 60;

/**
 * Edge-cost multiplier per quantized trail wear level (0 fresh .. 4 deep
 * worn path). Worn paths stay attractive to route searches without becoming
 * free.
 */
export const DEFAULT_DESIRE_PATH_MULTIPLIERS = [1, 0.94, 0.88, 0.82, 0.75] as const;

const EPSILON = 1e-9;
const VALUE_PRECISION = 1_000_000;

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function isFiniteNumber(value: number): boolean {
  return typeof value === "number" && Number.isFinite(value);
}

function roundValue(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * VALUE_PRECISION) / VALUE_PRECISION;
  return rounded === 0 ? 0 : rounded;
}

function positiveMultiplier(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

function clampFieldRadius(radius: number): number {
  if (!isFiniteNumber(radius)) return 0;
  const floored = Math.floor(radius);
  return Math.min(MAX_VILLAGE_FIELD_RADIUS, Math.max(0, floored));
}

export function desirePathCostMultiplier(
  wearLevel: number,
  multipliers: readonly number[] = DEFAULT_DESIRE_PATH_MULTIPLIERS
): number {
  const table = multipliers.length > 0 ? multipliers : DEFAULT_DESIRE_PATH_MULTIPLIERS;
  const base = positiveMultiplier(table[0], 1);
  if (!isFiniteNumber(wearLevel) || wearLevel <= 0) return base;
  const maxLevel = table.length - 1;
  const level = Math.min(maxLevel, Math.max(0, Math.round(wearLevel)));
  return positiveMultiplier(table[level], 1);
}

/**
 * Evaluates worn land trails lazily against `elapsedSeconds` and returns
 * desire-path cost multipliers keyed by edge ID. Fresh/fully decayed edges
 * and non-finite trails are omitted, so an empty result keeps cached route
 * trees untouched.
 */
export function buildDesirePathEdgeMultipliers(
  landHistory: VillageLandHistoryState | undefined,
  elapsedSeconds: number,
  multipliers: readonly number[] = DEFAULT_DESIRE_PATH_MULTIPLIERS
): Readonly<Record<string, number>> {
  if (!landHistory) return {};
  const config = DEFAULT_VILLAGE_LAND_HISTORY_CONFIG;
  const now = isFiniteNumber(elapsedSeconds) ? elapsedSeconds : 0;
  const edgeIds = Object.keys(landHistory.trails).sort(compareText);
  const result: Record<string, number> = {};
  for (const edgeId of edgeIds) {
    const trail = landHistory.trails[edgeId];
    if (!trail || !isFiniteNumber(trail.wearPoints)) continue;
    const elapsed = isFiniteNumber(trail.lastFootfallAtSeconds)
      ? Math.max(0, now - trail.lastFootfallAtSeconds)
      : 0;
    const wearPoints = trail.wearPoints - elapsed * config.wearDecayPerSecond;
    if (!(wearPoints > EPSILON)) continue;
    const level = villageTrailWearLevel(wearPoints, config);
    const multiplier = desirePathCostMultiplier(level, multipliers);
    if (multiplier < 1) result[edgeId] = multiplier;
  }
  return result;
}

export function createFieldState(): VillageFieldState {
  return { noveltySpikes: [], fieldRevision: 0 };
}

/**
 * Adds one spike per distinct node ID at `elapsedSeconds`. Invalid or
 * non-positive-strength requests return the input state unchanged.
 */
export function spikeNovelty(
  state: VillageFieldState,
  nodeIds: readonly string[],
  elapsedSeconds: number,
  strength = 1
): VillageFieldState {
  if (!isFiniteNumber(strength) || strength <= 0) return state;
  const now = isFiniteNumber(elapsedSeconds) ? elapsedSeconds : 0;
  const uniqueNodeIds = [...new Set(
    nodeIds.filter(
      (nodeId): nodeId is string =>
        typeof nodeId === "string" && nodeId.length > 0
    )
  )].sort(compareText);
  if (uniqueNodeIds.length === 0) return state;
  const additions: VillageNoveltySpike[] = uniqueNodeIds.map((nodeId) => ({
    nodeId,
    strength,
    createdAtSeconds: now,
  }));
  const noveltySpikes = [...state.noveltySpikes, ...additions].sort(
    (left, right) => {
      const byTime = left.createdAtSeconds - right.createdAtSeconds;
      if (byTime !== 0) return byTime;
      return compareText(left.nodeId, right.nodeId);
    }
  );
  return {
    noveltySpikes,
    fieldRevision: state.fieldRevision + 1,
  };
}

/**
 * Removes spikes that have fully decayed by `elapsedSeconds`. Unchanged
 * state returns the exact same object.
 */
export function pruneNovelty(
  state: VillageFieldState,
  elapsedSeconds: number,
  decaySeconds: number = DEFAULT_VILLAGE_NOVELTY_DECAY_SECONDS
): VillageFieldState {
  if (state.noveltySpikes.length === 0) return state;
  const now = isFiniteNumber(elapsedSeconds) ? elapsedSeconds : 0;
  const window =
    isFiniteNumber(decaySeconds) && decaySeconds > 0 ? decaySeconds : 0;
  const remaining = state.noveltySpikes.filter((spike) => {
    if (!isFiniteNumber(spike.strength) || spike.strength <= 0) return false;
    if (!isFiniteNumber(spike.createdAtSeconds)) return false;
    const age = now - spike.createdAtSeconds;
    if (age <= 0) return true;
    return age + EPSILON < window;
  });
  if (remaining.length === state.noveltySpikes.length) return state;
  return {
    noveltySpikes: remaining,
    fieldRevision: state.fieldRevision + 1,
  };
}

function noveltyRemainingStrength(
  spike: VillageNoveltySpike,
  elapsedSeconds: number,
  decaySeconds: number
): number {
  if (!isFiniteNumber(spike.strength) || spike.strength <= 0) return 0;
  if (!isFiniteNumber(spike.createdAtSeconds)) return 0;
  const window =
    isFiniteNumber(decaySeconds) && decaySeconds > 0 ? decaySeconds : 0;
  const age = elapsedSeconds - spike.createdAtSeconds;
  if (age <= 0) return spike.strength;
  if (window <= 0 || age >= window) return 0;
  return spike.strength * (1 - age / window);
}

interface FieldGraphIndex {
  readonly nodeIds: ReadonlySet<string>;
  readonly neighbors: ReadonlyMap<string, readonly string[]>;
}

const fieldGraphCache = new WeakMap<VillageGraph, FieldGraphIndex>();

function getFieldGraphIndex(graph: VillageGraph): FieldGraphIndex {
  let index = fieldGraphCache.get(graph);
  if (index) return index;
  const nodeIds = new Set(graph.nodes.map((node) => node.id));
  const neighborSets = new Map<string, Set<string>>();
  for (const nodeId of nodeIds) neighborSets.set(nodeId, new Set());
  for (const edge of graph.edges) {
    if (!edge.passable) continue;
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) continue;
    neighborSets.get(edge.from)!.add(edge.to);
    neighborSets.get(edge.to)!.add(edge.from);
  }
  const neighbors = new Map<string, readonly string[]>();
  for (const [nodeId, entries] of neighborSets) {
    neighbors.set(nodeId, [...entries].sort(compareText));
  }
  index = { nodeIds, neighbors };
  fieldGraphCache.set(graph, index);
  return index;
}

function addDiffusion(
  target: Map<string, number>,
  neighbors: ReadonlyMap<string, readonly string[]>,
  startNodeId: string,
  strength: number,
  radius: number
): void {
  const boundedRadius = clampFieldRadius(radius);
  const accumulated = target.get(startNodeId) ?? 0;
  target.set(startNodeId, accumulated + strength);
  let frontier: string[] = [startNodeId];
  const visited = new Set<string>([startNodeId]);
  for (let hops = 1; hops <= boundedRadius && frontier.length > 0; hops += 1) {
    const contribution = strength * (1 - hops / (boundedRadius + 1));
    if (!(contribution > 0)) break;
    const next: string[] = [];
    for (const current of frontier) {
      for (const neighbor of neighbors.get(current) ?? []) {
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);
        next.push(neighbor);
        target.set(neighbor, (target.get(neighbor) ?? 0) + contribution);
      }
    }
    next.sort(compareText);
    frontier = next;
  }
}

export interface ComputeVillageFieldsOptions {
  readonly graph: VillageGraph;
  readonly sources: readonly VillageFieldSource[];
  readonly residentNodeIds: readonly string[];
  readonly noveltySpikes?: readonly VillageNoveltySpike[];
  readonly elapsedSeconds: number;
  readonly noveltyDecaySeconds?: number;
  readonly ambientWarmth?: number;
}

/**
 * Computes every field channel over all graph nodes. Sources, residents and
 * novelty spikes are canonicalized before diffusion so the snapshot depends
 * only on their set, never on input order.
 */
export function computeVillageFields(
  options: ComputeVillageFieldsOptions
): VillageFieldSnapshot {
  const {
    graph,
    sources,
    residentNodeIds,
    noveltySpikes = [],
    elapsedSeconds,
    noveltyDecaySeconds = DEFAULT_VILLAGE_NOVELTY_DECAY_SECONDS,
    ambientWarmth = 0,
  } = options;
  const index = getFieldGraphIndex(graph);
  const channels: Record<VillageFieldChannel, Map<string, number>> = {
    warmth: new Map(),
    safety: new Map(),
    crowding: new Map(),
    novelty: new Map(),
  };
  for (const channel of VILLAGE_FIELD_CHANNELS) {
    for (const nodeId of index.nodeIds) channels[channel].set(nodeId, 0);
  }

  const now = isFiniteNumber(elapsedSeconds) ? elapsedSeconds : 0;
  const baselineWarmth =
    isFiniteNumber(ambientWarmth) && ambientWarmth > 0 ? ambientWarmth : 0;
  if (baselineWarmth > 0) {
    for (const nodeId of index.nodeIds) {
      channels.warmth.set(nodeId, baselineWarmth);
    }
  }

  const orderedSources = sources
    .map((source) => ({
      nodeId: source.nodeId,
      channel: source.channel,
      strength: source.strength,
      radius: clampFieldRadius(source.radius),
    }))
    .filter(
      (source) =>
        index.nodeIds.has(source.nodeId) &&
        VILLAGE_FIELD_CHANNELS.includes(source.channel) &&
        isFiniteNumber(source.strength) &&
        source.strength > 0
    )
    .sort(
      (left, right) =>
        compareText(left.nodeId, right.nodeId) ||
        compareText(left.channel, right.channel) ||
        left.radius - right.radius ||
        left.strength - right.strength
    );
  for (const source of orderedSources) {
    const target = channels[source.channel];
    if (!target) continue;
    addDiffusion(
      target,
      index.neighbors,
      source.nodeId,
      source.strength,
      source.radius
    );
  }

  const residentCounts = new Map<string, number>();
  for (const nodeId of residentNodeIds) {
    if (!index.nodeIds.has(nodeId)) continue;
    residentCounts.set(nodeId, (residentCounts.get(nodeId) ?? 0) + 1);
  }
  const orderedResidentNodes = [...residentCounts.keys()].sort(compareText);
  for (const nodeId of orderedResidentNodes) {
    addDiffusion(
      channels.crowding,
      index.neighbors,
      nodeId,
      residentCounts.get(nodeId) ?? 0,
      DEFAULT_VILLAGE_CROWDING_RADIUS
    );
  }

  const orderedSpikes = noveltySpikes
    .map((spike) => ({
      nodeId: spike.nodeId,
      createdAtSeconds: spike.createdAtSeconds,
      remaining: noveltyRemainingStrength(
        spike,
        now,
        noveltyDecaySeconds
      ),
    }))
    .filter(
      (spike) => index.nodeIds.has(spike.nodeId) && spike.remaining > 0
    )
    .sort(
      (left, right) =>
        compareText(left.nodeId, right.nodeId) ||
        left.createdAtSeconds - right.createdAtSeconds ||
        left.remaining - right.remaining
    );
  for (const spike of orderedSpikes) {
    addDiffusion(
      channels.novelty,
      index.neighbors,
      spike.nodeId,
      spike.remaining,
      DEFAULT_VILLAGE_NOVELTY_RADIUS
    );
  }

  const recordChannel = (
    channel: VillageFieldChannel
  ): Readonly<Record<string, number>> => {
    const values: Record<string, number> = {};
    const target = channels[channel];
    for (const nodeId of [...index.nodeIds].sort(compareText)) {
      values[nodeId] = roundValue(target.get(nodeId) ?? 0);
    }
    return values;
  };

  return {
    warmth: recordChannel("warmth"),
    safety: recordChannel("safety"),
    crowding: recordChannel("crowding"),
    novelty: recordChannel("novelty"),
  };
}

export function sampleVillageField(
  snapshot: VillageFieldSnapshot,
  nodeId: string,
  channel: VillageFieldChannel
): number {
  const value = snapshot[channel]?.[nodeId];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
