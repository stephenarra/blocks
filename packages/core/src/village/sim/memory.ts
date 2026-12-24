/**
 * Deterministic resident local memory for the village simulation.
 *
 * Residents know a bounded neighborhood of passable graph nodes and sites they
 * have seen directly or learned through social gossip. Everything here is pure
 * and deterministic: inputs are never mutated and ordering is derived from
 * stable ID comparisons.
 */

import { compareVillageIds } from "./graph";
import type { VillageGraph, VillageSiteDefinition } from "./types";

export type VillageMemoryProvenance = "initial" | "direct_sight" | "gossip";

export interface VillageSiteMemoryEntry {
  readonly siteId: string;
  readonly lastSeenAtSeconds: number;
  readonly provenance: VillageMemoryProvenance;
  readonly sourceResidentId: string | null;
}

export interface VillageResidentMemory {
  readonly knownNodeIds: readonly string[];
  readonly knownSites: Readonly<Record<string, VillageSiteMemoryEntry>>;
}

export const DEFAULT_SIGHT_HOPS = 3;
export const MAX_KNOWN_SITES = 48;

interface PassableAdjacency {
  readonly nodeIds: ReadonlySet<string>;
  readonly neighbors: ReadonlyMap<string, readonly string[]>;
}

const passableAdjacencyCache = new WeakMap<VillageGraph, PassableAdjacency>();

function buildPassableAdjacency(graph: VillageGraph): PassableAdjacency {
  const cached = passableAdjacencyCache.get(graph);
  if (cached) return cached;

  const nodeIds = new Set<string>();
  for (const node of graph.nodes) nodeIds.add(node.id);

  const neighborSets = new Map<string, Set<string>>();
  for (const nodeId of nodeIds) neighborSets.set(nodeId, new Set());

  for (const edge of graph.edges) {
    if (!edge.passable) continue;
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) continue;
    if (edge.from === edge.to) continue;
    neighborSets.get(edge.from)!.add(edge.to);
    neighborSets.get(edge.to)!.add(edge.from);
  }

  const neighbors = new Map<string, readonly string[]>();
  for (const [nodeId, adjacent] of neighborSets) {
    neighbors.set(nodeId, [...adjacent].sort(compareVillageIds));
  }
  const result: PassableAdjacency = { nodeIds, neighbors };
  passableAdjacencyCache.set(graph, result);
  return result;
}

function normalizeSightHops(maxHops: number): number | null {
  if (Number.isNaN(maxHops) || maxHops < 0) return null;
  return Number.isFinite(maxHops) ? Math.floor(maxHops) : Infinity;
}

/**
 * Deterministic BFS over passable edges returning sorted node IDs reachable
 * from `startNodeId` within `maxHops` (the start node is zero hops).
 */
export function nodesWithinHops(
  graph: VillageGraph,
  startNodeId: string,
  maxHops: number
): readonly string[] {
  const limit = normalizeSightHops(maxHops);
  if (limit === null) return [];
  const adjacency = buildPassableAdjacency(graph);
  if (!adjacency.nodeIds.has(startNodeId)) return [];

  const distances = new Map<string, number>([[startNodeId, 0]]);
  const queue: string[] = [startNodeId];
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head]!;
    const distance = distances.get(current)!;
    if (distance >= limit) continue;
    for (const next of adjacency.neighbors.get(current) ?? []) {
      if (distances.has(next)) continue;
      distances.set(next, distance + 1);
      queue.push(next);
    }
  }
  return [...distances.keys()].sort(compareVillageIds);
}

function visibleSiteIds(
  sites: readonly VillageSiteDefinition[],
  observedNodeIds: ReadonlySet<string>
): readonly string[] {
  const discovered = new Set<string>();
  for (const site of sites) {
    if (!site.nodeIds.some((nodeId) => observedNodeIds.has(nodeId))) continue;
    discovered.add(site.id);
  }
  return [...discovered].sort(compareVillageIds);
}

function sortNodeIds(nodeIds: Iterable<string>): readonly string[] {
  return [...new Set(nodeIds)].sort(compareVillageIds);
}

function capKnownSites(
  entries: ReadonlyMap<string, VillageSiteMemoryEntry>
): Readonly<Record<string, VillageSiteMemoryEntry>> {
  const sortedByFreshness = [...entries.values()].sort((left, right) => {
    if (left.lastSeenAtSeconds !== right.lastSeenAtSeconds) {
      return right.lastSeenAtSeconds - left.lastSeenAtSeconds;
    }
    return compareVillageIds(left.siteId, right.siteId);
  });
  const kept = sortedByFreshness.slice(0, MAX_KNOWN_SITES);
  kept.sort((left, right) => compareVillageIds(left.siteId, right.siteId));
  const result: Record<string, VillageSiteMemoryEntry> = {};
  for (const entry of kept) result[entry.siteId] = entry;
  return result;
}

function buildMemory(
  knownNodeIds: readonly string[],
  entries: Iterable<readonly [string, VillageSiteMemoryEntry]>
): VillageResidentMemory {
  const byId = new Map<string, VillageSiteMemoryEntry>();
  for (const [siteId, entry] of entries) byId.set(siteId, entry);
  return {
    knownNodeIds: sortNodeIds(knownNodeIds),
    knownSites: capKnownSites(byId),
  };
}

function hasEntry(
  entries: ReadonlyMap<string, VillageSiteMemoryEntry>,
  siteId: string
): boolean {
  return entries.has(siteId);
}

function retainedSiteIds(memory: VillageResidentMemory): ReadonlySet<string> {
  return new Set(Object.keys(memory.knownSites));
}

/**
 * Seeds a resident's initial neighborhood: passable nodes within `sightHops`
 * of `startNodeId`, plus sites with at least one access node in that radius.
 */
export function createResidentMemory(
  graph: VillageGraph,
  sites: readonly VillageSiteDefinition[],
  startNodeId: string,
  sightHops: number = DEFAULT_SIGHT_HOPS,
  elapsedSeconds: number = 0
): VillageResidentMemory {
  const knownNodeIds = nodesWithinHops(graph, startNodeId, sightHops);
  const knownNodeSet = new Set(knownNodeIds);
  const entries = new Map<string, VillageSiteMemoryEntry>();
  for (const siteId of visibleSiteIds(sites, knownNodeSet)) {
    entries.set(siteId, {
      siteId,
      lastSeenAtSeconds: elapsedSeconds,
      provenance: "initial",
      sourceResidentId: null,
    });
  }
  return buildMemory(knownNodeIds, entries);
}

/**
 * Reveals all passable nodes and sites within `sightHops` of `currentNodeId`,
 * refreshing `lastSeenAtSeconds` for visible known sites. Newly discovered site
 * IDs are returned in stable sorted order.
 */
export function observeNeighborhood(
  memory: VillageResidentMemory,
  graph: VillageGraph,
  sites: readonly VillageSiteDefinition[],
  currentNodeId: string,
  elapsedSeconds: number,
  sightHops: number = DEFAULT_SIGHT_HOPS
): {
  readonly memory: VillageResidentMemory;
  readonly newlyDiscoveredSiteIds: readonly string[];
} {
  const observedNodes = nodesWithinHops(graph, currentNodeId, sightHops);
  const observedNodeSet = new Set(observedNodes);
  const knownNodeIds = sortNodeIds([...memory.knownNodeIds, ...observedNodes]);

  const entries = new Map<string, VillageSiteMemoryEntry>();
  for (const [siteId, entry] of Object.entries(memory.knownSites)) {
    entries.set(siteId, entry);
  }

  const discovered = new Set<string>();
  for (const siteId of visibleSiteIds(sites, observedNodeSet)) {
    const existing = entries.get(siteId);
    if (!hasEntry(entries, siteId) || existing === undefined) {
      entries.set(siteId, {
        siteId,
        lastSeenAtSeconds: elapsedSeconds,
        provenance: "direct_sight",
        sourceResidentId: null,
      });
      discovered.add(siteId);
      continue;
    }
    if (elapsedSeconds >= existing.lastSeenAtSeconds) {
      entries.set(siteId, {
        siteId,
        lastSeenAtSeconds: elapsedSeconds,
        provenance: "direct_sight",
        sourceResidentId: null,
      });
    }
  }

  const nextMemory = buildMemory(knownNodeIds, entries);
  const retained = retainedSiteIds(nextMemory);
  return {
    memory: nextMemory,
    newlyDiscoveredSiteIds: [...discovered]
      .filter((siteId) => retained.has(siteId))
      .sort(compareVillageIds),
  };
}

function exchangeOneWay(
  recipient: VillageResidentMemory,
  source: VillageResidentMemory,
  sourceResidentId: string
): {
  readonly memory: VillageResidentMemory;
  readonly learnedSiteIds: readonly string[];
} {
  const entries = new Map<string, VillageSiteMemoryEntry>();
  for (const [siteId, entry] of Object.entries(recipient.knownSites)) {
    entries.set(siteId, entry);
  }

  const learned = new Set<string>();
  for (const [siteId, sourceEntry] of Object.entries(source.knownSites)) {
    const existing = entries.get(siteId);
    if (!hasEntry(entries, siteId) || existing === undefined) {
      entries.set(siteId, {
        siteId,
        lastSeenAtSeconds: sourceEntry.lastSeenAtSeconds,
        provenance: "gossip",
        sourceResidentId,
      });
      learned.add(siteId);
      continue;
    }
    if (sourceEntry.lastSeenAtSeconds > existing.lastSeenAtSeconds) {
      entries.set(siteId, {
        siteId,
        lastSeenAtSeconds: sourceEntry.lastSeenAtSeconds,
        provenance: "gossip",
        sourceResidentId,
      });
    }
  }

  const nextMemory = buildMemory(recipient.knownNodeIds, entries);
  const retained = retainedSiteIds(nextMemory);
  return {
    memory: nextMemory,
    learnedSiteIds: [...learned]
      .filter((siteId) => retained.has(siteId))
      .sort(compareVillageIds),
  };
}

/**
 * Pure social gossip exchange. Each resident shares known sites with the other,
 * keeping the freshest timestamp per site. Newly learned sites are tagged with
 * `provenance: "gossip"` and the immediate sharing resident as source.
 */
export function exchangeResidentMemory(
  memoryA: VillageResidentMemory,
  residentAId: string,
  memoryB: VillageResidentMemory,
  residentBId: string,
  elapsedSeconds: number
): {
  readonly memoryA: VillageResidentMemory;
  readonly memoryB: VillageResidentMemory;
  readonly learnedByA: readonly string[];
  readonly learnedByB: readonly string[];
} {
  // Exchange happens at simulated `elapsedSeconds`; individual sightings retain
  // their original timestamps so stale gossip never overwrites fresh memory.
  void elapsedSeconds;
  const forA = exchangeOneWay(memoryA, memoryB, residentBId);
  const forB = exchangeOneWay(memoryB, memoryA, residentAId);
  return {
    memoryA: forA.memory,
    memoryB: forB.memory,
    learnedByA: forA.learnedSiteIds,
    learnedByB: forB.learnedSiteIds,
  };
}

/**
 * Finds the best reachable frontier node from `currentNodeId`:
 * 1. Highest positive novelty-spiked unknown node (ties by node ID).
 * 2. Otherwise the lowest-ID unknown passable node adjacent to a known node.
 * Returns null when no unknown frontier is reachable.
 */
export function findExplorationFrontier(
  memory: VillageResidentMemory,
  graph: VillageGraph,
  currentNodeId: string,
  noveltyByNode: Readonly<Record<string, number>> = {}
): string | null {
  const adjacency = buildPassableAdjacency(graph);
  if (!adjacency.nodeIds.has(currentNodeId)) return null;

  const reachable = new Set<string>([currentNodeId]);
  const queue: string[] = [currentNodeId];
  for (let head = 0; head < queue.length; head += 1) {
    for (const next of adjacency.neighbors.get(queue[head]!) ?? []) {
      if (reachable.has(next)) continue;
      reachable.add(next);
      queue.push(next);
    }
  }

  const knownNodes = new Set(memory.knownNodeIds);
  const unknown = [...reachable]
    .filter((nodeId) => !knownNodes.has(nodeId))
    .sort(compareVillageIds);
  if (unknown.length === 0) return null;

  let bestSpikeNodeId: string | null = null;
  let bestSpikeScore = 0;
  for (const nodeId of unknown) {
    if (!Object.prototype.hasOwnProperty.call(noveltyByNode, nodeId)) continue;
    const score = noveltyByNode[nodeId];
    if (typeof score !== "number" || !Number.isFinite(score) || score <= 0) {
      continue;
    }
    if (
      bestSpikeNodeId === null ||
      score > bestSpikeScore ||
      (score === bestSpikeScore &&
        compareVillageIds(nodeId, bestSpikeNodeId) < 0)
    ) {
      bestSpikeNodeId = nodeId;
      bestSpikeScore = score;
    }
  }
  if (bestSpikeNodeId !== null) return bestSpikeNodeId;

  for (const nodeId of unknown) {
    const neighbors = adjacency.neighbors.get(nodeId) ?? [];
    if (neighbors.some((neighbor) => knownNodes.has(neighbor))) return nodeId;
  }
  return null;
}

/**
 * Filters sites to those present in resident memory. Undefined memory preserves
 * all sites for callers running without the local-memory layer.
 */
export function filterKnownSites(
  sites: readonly VillageSiteDefinition[],
  memory: VillageResidentMemory | undefined
): readonly VillageSiteDefinition[] {
  if (memory === undefined) return sites;
  return sites.filter((site) =>
    Object.prototype.hasOwnProperty.call(memory.knownSites, site.id)
  );
}
