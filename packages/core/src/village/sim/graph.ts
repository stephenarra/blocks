/**
 * Graph validation, canonicalization and deterministic routing.
 *
 * Nodes are opaque string IDs. Edges are undirected; closed edges stay in the
 * graph so repair sites can target them. Routing minimizes travel time with
 * stable ordering for equal-cost paths.
 */

import { normalizeCargo } from "./cargo";
import {
  type VillageAdvertisement,
  type VillageCommunityNeed,
  type VillageGraph,
  type VillageGraphEdge,
  type VillageGraphNode,
  type VillageLayout,
  type VillageProduceWaterRule,
  type VillageRoute,
  type VillageSiteDefinition,
  type VillageSiteFieldEmission,
  type VillageSiteRegrowth,
  type VillageSiteRule,
} from "./types";

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function compareVillageIds(left: string, right: string): number {
  return compareText(left, right);
}

export function villageCellNodeId(x: number, z: number): string {
  return `cell:${x},${z}`;
}

function isPositiveFinite(value: number): boolean {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function normalizeCommunityNeed(
  community: unknown,
  siteId: string
): VillageCommunityNeed {
  if (!community || typeof community !== "object") {
    throw new Error(`village site ${siteId}: community need is required`);
  }
  const value = community as Record<string, unknown>;
  const kind = value.kind;
  switch (kind) {
    case "haul": {
      if (typeof value.siteId !== "string" || value.siteId.length === 0) {
        throw new Error(
          `village site ${siteId}: haul community need requires a siteId`
        );
      }
      if (!isPositiveFinite(value.minimumSecondsSaved as number)) {
        throw new Error(
          `village site ${siteId}: haul minimumSecondsSaved must be positive`
        );
      }
      return {
        kind: "haul",
        siteId: value.siteId,
        minimumSecondsSaved: value.minimumSecondsSaved as number,
      };
    }
    case "water": {
      if (typeof value.siteId !== "string" || value.siteId.length === 0) {
        throw new Error(
          `village site ${siteId}: water community need requires a siteId`
        );
      }
      if (!isPositiveFinite(value.minimumSecondsSaved as number)) {
        throw new Error(
          `village site ${siteId}: water minimumSecondsSaved must be positive`
        );
      }
      return {
        kind: "water",
        siteId: value.siteId,
        minimumSecondsSaved: value.minimumSecondsSaved as number,
      };
    }
    case "housing":
      return value.scope === "upgrade"
        ? { kind: "housing", scope: "upgrade" }
        : { kind: "housing" };
    case "trade": {
      const tradeId = value.tradeId;
      if (
        tradeId !== "carpentry" &&
        tradeId !== "baking" &&
        tradeId !== "nets" &&
        tradeId !== "milling" &&
        tradeId !== "curing" &&
        tradeId !== "kilning"
      ) {
        throw new Error(
          `village site ${siteId}: trade community need requires a tradeId`
        );
      }
      return { kind: "trade", tradeId };
    }
    case "food":
      return { kind: "food" };
    case "trade-upgrade": {
      if (typeof value.siteId !== "string" || value.siteId.length === 0) {
        throw new Error(
          `village site ${siteId}: trade-upgrade community need requires a siteId`
        );
      }
      if (value.tier !== 2 && value.tier !== 3) {
        throw new Error(
          `village site ${siteId}: trade-upgrade community need requires tier 2 or 3`
        );
      }
      return { kind: "trade-upgrade", siteId: value.siteId, tier: value.tier };
    }
    case "protection": {
      if (typeof value.siteId !== "string" || value.siteId.length === 0) {
        throw new Error(
          `village site ${siteId}: protection community need requires a siteId`
        );
      }
      const minimumDisruptions = value.minimumDisruptions;
      if (
        typeof minimumDisruptions !== "number" ||
        !Number.isInteger(minimumDisruptions) ||
        minimumDisruptions < 1
      ) {
        throw new Error(
          `village site ${siteId}: protection minimumDisruptions must be a positive integer`
        );
      }
      return {
        kind: "protection",
        siteId: value.siteId,
        minimumDisruptions,
      };
    }
    case "retire": {
      if (typeof value.siteId !== "string" || value.siteId.length === 0) {
        throw new Error(
          `village site ${siteId}: retire community need requires a siteId`
        );
      }
      return { kind: "retire", siteId: value.siteId };
    }
    default:
      throw new Error(
        `village site ${siteId}: unsupported community need kind ${String(kind)}`
      );
  }
}

function normalizeProjectFootfall(
  input: unknown,
  siteId: string
): { edgeIds: readonly string[]; passages: number } {
  if (!input || typeof input !== "object") {
    throw new Error(`village site ${siteId}: minimumFootfall must be an object`);
  }
  const value = input as Record<string, unknown>;
  if (!Array.isArray(value.edgeIds) || value.edgeIds.length === 0) {
    throw new Error(
      `village site ${siteId}: minimumFootfall requires non-empty edgeIds`
    );
  }
  const edgeIds: string[] = [];
  const seen = new Set<string>();
  for (const edgeId of value.edgeIds) {
    if (typeof edgeId !== "string" || edgeId.length === 0) {
      throw new Error(
        `village site ${siteId}: minimumFootfall edgeIds must be non-empty strings`
      );
    }
    if (seen.has(edgeId)) {
      throw new Error(
        `village site ${siteId}: minimumFootfall has duplicate edgeId ${edgeId}`
      );
    }
    seen.add(edgeId);
    edgeIds.push(edgeId);
  }
  edgeIds.sort(compareText);
  const passages = value.passages;
  if (
    typeof passages !== "number" ||
    !Number.isInteger(passages) ||
    passages < 1
  ) {
    throw new Error(
      `village site ${siteId}: minimumFootfall passages must be a positive integer`
    );
  }
  return { edgeIds, passages };
}

function normalizeRule(
  rule: VillageSiteRule,
  edgeById: Map<string, VillageGraphEdge>,
  siteId: string,
  seenNodes: ReadonlySet<string>
): VillageSiteRule {
  if (!rule || typeof rule !== "object") {
    throw new Error(`village site ${siteId}: missing rule`);
  }
  switch (rule.type) {
    case "produce": {
      if (!isPositiveFinite(rule.workSeconds)) {
        throw new Error(`village site ${siteId}: produce workSeconds must be positive`);
      }
      const inputs = normalizeCargo(rule.inputs);
      const outputs = normalizeCargo(rule.outputs);
      if (Object.keys(outputs).length === 0) {
        throw new Error(`village site ${siteId}: produce outputs must be non-empty`);
      }
      let water: VillageProduceWaterRule | undefined;
      if (rule.water !== undefined) {
        if (!rule.water || typeof rule.water !== "object") {
          throw new Error(`village site ${siteId}: produce water must be an object`);
        }
        if (typeof rule.water.irrigated !== "boolean") {
          throw new Error(
            `village site ${siteId}: produce water irrigated must be boolean`
          );
        }
        if (!Array.isArray(rule.water.sourceNodeIds)) {
          throw new Error(
            `village site ${siteId}: produce water sourceNodeIds must be an array`
          );
        }
        const sourceNodeIds: string[] = [];
        const seenSources = new Set<string>();
        for (const nodeId of rule.water.sourceNodeIds) {
          if (typeof nodeId !== "string" || nodeId.length === 0) {
            throw new Error(
              `village site ${siteId}: produce water source node id must be a non-empty string`
            );
          }
          if (!seenNodes.has(nodeId)) {
            throw new Error(
              `village site ${siteId}: produce water references unknown node ${nodeId}`
            );
          }
          if (seenSources.has(nodeId)) continue;
          seenSources.add(nodeId);
          sourceNodeIds.push(nodeId);
        }
        if (sourceNodeIds.length === 0) {
          throw new Error(
            `village site ${siteId}: produce water requires at least one source node`
          );
        }
        sourceNodeIds.sort(compareText);
        water = { sourceNodeIds, irrigated: rule.water.irrigated };
      }
      return {
        type: "produce",
        workSeconds: rule.workSeconds,
        inputs,
        outputs,
        ...(water !== undefined ? { water } : {}),
      };
    }
    case "store":
      return { type: "store" };
    case "home": {
      if (
        typeof rule.capacity !== "number" ||
        !Number.isFinite(rule.capacity) ||
        rule.capacity <= 0
      ) {
        throw new Error(
          `village site ${siteId}: home capacity must be positive`
        );
      }
      return { type: "home", capacity: rule.capacity };
    }
    case "repair_edge": {
      if (!isPositiveFinite(rule.workSeconds)) {
        throw new Error(`village site ${siteId}: repair workSeconds must be positive`);
      }
      if (!edgeById.has(rule.edgeId)) {
        throw new Error(
          `village site ${siteId}: repair_edge references unknown edge ${rule.edgeId}`
        );
      }
      return {
        type: "repair_edge",
        edgeId: rule.edgeId,
        workSeconds: rule.workSeconds,
        inputs: normalizeCargo(rule.inputs),
      };
    }
    case "project": {
      if (!isPositiveFinite(rule.workSeconds)) {
        throw new Error(`village site ${siteId}: project workSeconds must be positive`);
      }
      const completion = rule.completion;
      if (!completion || typeof completion !== "object") {
        throw new Error(`village site ${siteId}: project requires a completion`);
      }
      const normalizedCommunity =
        rule.community === undefined
          ? undefined
          : normalizeCommunityNeed(rule.community, siteId);
      if (normalizedCommunity && completion.kind !== "place_change") {
        throw new Error(
          `village site ${siteId}: community need requires a place_change completion`
        );
      }
      if (completion.kind === "open_edge") {
        if (
          typeof completion.edgeId !== "string" ||
          completion.edgeId.length === 0
        ) {
          throw new Error(
            `village site ${siteId}: project completion requires an edgeId`
          );
        }
        if (!edgeById.has(completion.edgeId)) {
          throw new Error(
            `village site ${siteId}: project completion references unknown edge ${completion.edgeId}`
          );
        }
        const minimumFootfall =
          rule.minimumFootfall === undefined
            ? undefined
            : normalizeProjectFootfall(rule.minimumFootfall, siteId);
        return {
          type: "project",
          workSeconds: rule.workSeconds,
          inputs: normalizeCargo(rule.inputs),
          completion: { kind: "open_edge", edgeId: completion.edgeId },
          ...(minimumFootfall ? { minimumFootfall } : {}),
        };
      }
      if (completion.kind === "place_change") {
        if (
          typeof completion.changeId !== "string" ||
          completion.changeId.length === 0
        ) {
          throw new Error(
            `village site ${siteId}: place_change completion requires a changeId`
          );
        }
        const minimumFootfall =
          rule.minimumFootfall === undefined
            ? undefined
            : normalizeProjectFootfall(rule.minimumFootfall, siteId);
        return {
          type: "project",
          workSeconds: rule.workSeconds,
          inputs: normalizeCargo(rule.inputs),
          completion: { kind: "place_change", changeId: completion.changeId },
          ...(normalizedCommunity ? { community: normalizedCommunity } : {}),
          ...(minimumFootfall ? { minimumFootfall } : {}),
        };
      }
      throw new Error(
        `village site ${siteId}: unsupported project completion kind ${String((completion as { kind?: unknown }).kind)}`
      );
    }
    default:
      throw new Error(
        `village site ${siteId}: unknown rule type ${String((rule as { type?: unknown }).type)}`
      );
  }
}

/**
 * Validates and canonicalizes a layout. Invalid input throws; callers can
 * rely on the original state remaining untouched because everything is pure.
 */
function cloneAdvertisement(ad: VillageAdvertisement): VillageAdvertisement {
  const inputs = ad.inputs === undefined ? undefined : normalizeCargo(ad.inputs);
  const outputs = ad.outputs === undefined ? undefined : normalizeCargo(ad.outputs);
  return {
    id: ad.id,
    siteId: ad.siteId,
    nodeIds: [...ad.nodeIds],
    actionKind: ad.actionKind,
    driveEffects: { ...ad.driveEffects },
    ...(ad.skillId !== undefined ? { skillId: ad.skillId } : {}),
    ...(ad.skillXp !== undefined ? { skillXp: ad.skillXp } : {}),
    durationSeconds: ad.durationSeconds,
    ...(inputs !== undefined ? { inputs } : {}),
    ...(outputs !== undefined ? { outputs } : {}),
    maxConcurrentUsers: ad.maxConcurrentUsers,
  };
}

function cloneFieldEmission(
  emission: VillageSiteFieldEmission
): VillageSiteFieldEmission {
  return {
    channel: emission.channel,
    strength: emission.strength,
    radius: emission.radius,
  };
}

function cloneRegrowth(regrowth: VillageSiteRegrowth): VillageSiteRegrowth {
  return {
    maxStock: regrowth.maxStock,
    regrowthSeconds: regrowth.regrowthSeconds,
  };
}

export function normalizeVillageLayout(layout: VillageLayout): VillageLayout {
  if (!layout || typeof layout !== "object") {
    throw new Error("village layout is required");
  }
  const graph = layout.graph;
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    throw new Error("village graph must have node and edge arrays");
  }

  const seenNodes = new Set<string>();
  const nodes: VillageGraphNode[] = [];
  for (const node of graph.nodes) {
    if (!node || typeof node.id !== "string" || node.id.length === 0) {
      throw new Error("village graph node id must be a non-empty string");
    }
    if (seenNodes.has(node.id)) {
      throw new Error(`duplicate village node id ${node.id}`);
    }
    seenNodes.add(node.id);
    nodes.push(Object.freeze({ id: node.id }));
  }
  nodes.sort((left, right) => compareText(left.id, right.id));

  const seenEdges = new Set<string>();
  const edges: VillageGraphEdge[] = [];
  const edgeById = new Map<string, VillageGraphEdge>();
  for (const edge of graph.edges) {
    if (!edge || typeof edge.id !== "string" || edge.id.length === 0) {
      throw new Error("village graph edge id must be a non-empty string");
    }
    if (seenEdges.has(edge.id)) {
      throw new Error(`duplicate village edge id ${edge.id}`);
    }
    if (!seenNodes.has(edge.from) || !seenNodes.has(edge.to)) {
      throw new Error(
        `village edge ${edge.id}: endpoints must be existing nodes`
      );
    }
    if (edge.from === edge.to) {
      throw new Error(`village edge ${edge.id}: self edges are not allowed`);
    }
    if (edge.kind !== "path" && edge.kind !== "bridge") {
      throw new Error(`village edge ${edge.id}: invalid kind`);
    }
    const multiplier = edge.travelMultiplier;
    if (multiplier !== undefined && !isPositiveFinite(multiplier)) {
      throw new Error(`village edge ${edge.id}: travelMultiplier must be positive`);
    }
    const normalized: VillageGraphEdge = Object.freeze({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      kind: edge.kind,
      passable: edge.passable === true,
      ...(multiplier !== undefined && multiplier !== 1
        ? { travelMultiplier: multiplier }
        : {}),
    });
    seenEdges.add(edge.id);
    edges.push(normalized);
    edgeById.set(normalized.id, normalized);
  }
  edges.sort((left, right) => compareText(left.id, right.id));
  const normalizedGraph: VillageGraph = Object.freeze({
    nodes: Object.freeze(nodes),
    edges: Object.freeze(edges),
  });

  const seenSites = new Set<string>();
  const completionSiteByEdge = new Map<string, string>();
  const completionSiteByChange = new Map<string, string>();
  const sites: VillageSiteDefinition[] = [];
  for (const site of layout.sites ?? []) {
    if (!site || typeof site.id !== "string" || site.id.length === 0) {
      throw new Error("village site id must be a non-empty string");
    }
    if (seenSites.has(site.id)) {
      throw new Error(`duplicate village site id ${site.id}`);
    }
    if (typeof site.kind !== "string" || site.kind.length === 0) {
      throw new Error(`village site ${site.id}: kind must be a non-empty string`);
    }
    const inputNodeIds = Array.isArray(site.nodeIds) ? site.nodeIds : [];
    for (const nodeId of inputNodeIds) {
      if (!seenNodes.has(nodeId)) {
        throw new Error(`village site ${site.id}: unknown node ${nodeId}`);
      }
    }
    const rule = normalizeRule(site.rule, edgeById, site.id, seenNodes);
    let nodeIds: string[];
    if (rule.type === "repair_edge") {
      const edge = edgeById.get(rule.edgeId)!;
      nodeIds = [edge.from, edge.to].sort(compareText);
    } else if (rule.type === "project" || rule.type === "home") {
      const uniqueAccess = [...new Set(inputNodeIds)].sort(compareText);
      if (uniqueAccess.length === 0) {
        throw new Error(
          rule.type === "project"
            ? `village site ${site.id}: project sites require at least one access node`
            : `village site ${site.id}: home sites require at least one door node`
        );
      }
      nodeIds = uniqueAccess;
    } else {
      if (inputNodeIds.length !== 1) {
        throw new Error(
          `village site ${site.id}: ${rule.type} sites require exactly one node`
        );
      }
      nodeIds = [inputNodeIds[0]!];
    }
    if (rule.type === "repair_edge") {
      const existingOwner = completionSiteByEdge.get(rule.edgeId);
      if (existingOwner !== undefined) {
        throw new Error(
          `village site ${site.id}: edge ${rule.edgeId} already completed by site ${existingOwner}`
        );
      }
      completionSiteByEdge.set(rule.edgeId, site.id);
    } else if (rule.type === "project") {
      if (rule.completion.kind === "open_edge") {
        const existingOwner = completionSiteByEdge.get(rule.completion.edgeId);
        if (existingOwner !== undefined) {
          throw new Error(
            `village site ${site.id}: edge ${rule.completion.edgeId} already completed by site ${existingOwner}`
          );
        }
        completionSiteByEdge.set(rule.completion.edgeId, site.id);
      } else {
        const existingOwner = completionSiteByChange.get(rule.completion.changeId);
        if (existingOwner !== undefined) {
          throw new Error(
            `village site ${site.id}: change ${rule.completion.changeId} already completed by site ${existingOwner}`
          );
        }
        completionSiteByChange.set(rule.completion.changeId, site.id);
      }
    }
    seenSites.add(site.id);
    const advertisements =
      site.advertisements === undefined
        ? undefined
        : [...site.advertisements].map(cloneAdvertisement);
    const fieldEmissions =
      site.fieldEmissions === undefined
        ? undefined
        : [...site.fieldEmissions].map(cloneFieldEmission);
    const regrowth =
      site.regrowth === undefined
        ? undefined
        : cloneRegrowth(site.regrowth);
    sites.push({
      id: site.id,
      kind: site.kind,
      nodeIds,
      rule,
      ...(site.arrival === true ? { arrival: true as const } : {}),
      ...(typeof site.label === "string" && site.label.length > 0
        ? { label: site.label }
        : {}),
      ...(typeof site.exposure === "boolean"
        ? { exposure: site.exposure }
        : {}),
      ...(advertisements !== undefined ? { advertisements } : {}),
      ...(fieldEmissions !== undefined ? { fieldEmissions } : {}),
      ...(regrowth !== undefined ? { regrowth } : {}),
    });
  }
  sites.sort((left, right) => compareText(left.id, right.id));

  const siteIds = new Set(sites.map((site) => site.id));
  for (const site of sites) {
    if (site.rule.type !== "project" || !site.rule.community) continue;
    const community = site.rule.community;
    if (
      community.kind === "housing" ||
      community.kind === "food" ||
      community.kind === "trade"
    ) {
      continue;
    }
    if (!siteIds.has(community.siteId)) {
      throw new Error(
        `village site ${site.id}: community need references unknown subject site ${community.siteId}`
      );
    }
    if (community.siteId === site.id) {
      throw new Error(
        `village site ${site.id}: community need subject must not be the project itself`
      );
    }
  }

  return { graph: normalizedGraph, sites };
}

export function cloneVillageLayout(layout: VillageLayout): VillageLayout {
  return normalizeVillageLayout(layout);
}

interface AdjacencyEntry {
  readonly to: string;
  readonly edgeId: string;
  readonly cost: number;
}

interface RouteTree {
  readonly parents: ReadonlyMap<string, { readonly previous: string; readonly edgeId: string }>;
  readonly reachable: readonly string[];
}

interface VillageGraphIndex {
  readonly nodeIds: ReadonlySet<string>;
  readonly adjacency: ReadonlyMap<string, readonly AdjacencyEntry[]>;
  readonly edgeById: ReadonlyMap<string, VillageGraphEdge>;
  readonly weighted: boolean;
  readonly routeTrees: Map<string, RouteTree>;
  readonly weightedRouteTrees: WeakMap<Readonly<Record<string, number>>, Map<string, RouteTree>>;
}

/**
 * Graph indexes are tied to immutable graph object identity. State stepping
 * shares the graph object while topology is unchanged, and commands that
 * change topology replace it, so cached adjacency and route trees never need
 * invalidating on individual simulations.
 */
const graphIndexCache = new WeakMap<VillageGraph, VillageGraphIndex>();

function buildGraphIndex(graph: VillageGraph): VillageGraphIndex {
  const nodeIds = new Set(graph.nodes.map((node) => node.id));
  const adjacency = new Map<string, AdjacencyEntry[]>();
  for (const node of graph.nodes) adjacency.set(node.id, []);
  const edgeById = new Map<string, VillageGraphEdge>();
  for (const edge of graph.edges) {
    edgeById.set(edge.id, edge);
    if (!edge.passable) continue;
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) continue;
    const cost = edge.travelMultiplier ?? 1;
    adjacency.get(edge.from)!.push({ to: edge.to, edgeId: edge.id, cost });
    adjacency.get(edge.to)!.push({ to: edge.from, edgeId: edge.id, cost });
  }
  for (const entries of adjacency.values()) {
    entries.sort((left, right) => {
      const byNode = compareText(left.to, right.to);
      return byNode !== 0 ? byNode : compareText(left.edgeId, right.edgeId);
    });
  }
  const weighted = graph.edges.some(
    (edge) => edge.passable && (edge.travelMultiplier ?? 1) !== 1
  );
  return {
    nodeIds,
    adjacency,
    edgeById,
    weighted,
    routeTrees: new Map(),
    weightedRouteTrees: new WeakMap(),
  };
}

function getGraphIndex(graph: VillageGraph): VillageGraphIndex {
  let index = graphIndexCache.get(graph);
  if (!index) {
    index = buildGraphIndex(graph);
    graphIndexCache.set(graph, index);
  }
  return index;
}

function edgeTravelFactor(
  edgeId: string,
  edgeMultipliers?: Readonly<Record<string, number>>
): number {
  const factor = edgeMultipliers?.[edgeId];
  return typeof factor === "number" && Number.isFinite(factor) && factor > 0
    ? factor
    : 1;
}

function compareFrontierEntries(
  a: { nodeId: string; cost: number },
  b: { nodeId: string; cost: number }
): number {
  if (a.cost !== b.cost) return a.cost - b.cost;
  return compareText(a.nodeId, b.nodeId);
}

function buildWeightedRouteTree(
  index: VillageGraphIndex,
  fromNodeId: string,
  edgeMultipliers?: Readonly<Record<string, number>>
): RouteTree {
  const parents = new Map<string, { previous: string; edgeId: string }>();
  const costs = new Map([[fromNodeId, 0]]);
  const heap: { nodeId: string; cost: number }[] = [{ nodeId: fromNodeId, cost: 0 }];
  const reachable: string[] = [];

  const pushHeap = (entry: { nodeId: string; cost: number }): void => {
    let i = heap.length;
    heap.push(entry);
    while (i > 0) {
      const parent = (i - 1) >>> 1;
      const parentEntry = heap[parent]!;
      if (compareFrontierEntries(entry, parentEntry) >= 0) break;
      heap[i] = parentEntry;
      i = parent;
    }
    heap[i] = entry;
  };

  const popHeap = (): { nodeId: string; cost: number } => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      let i = 0;
      const len = heap.length;
      while (true) {
        const left = (i << 1) + 1;
        if (left >= len) break;
        const right = left + 1;
        let smallest = left;
        if (right < len && compareFrontierEntries(heap[right]!, heap[left]!) < 0) {
          smallest = right;
        }
        if (compareFrontierEntries(last, heap[smallest]!) <= 0) break;
        heap[i] = heap[smallest]!;
        i = smallest;
      }
      heap[i] = last;
    }
    return top;
  };

  while (heap.length > 0) {
    const current = popHeap();
    if (current.cost !== costs.get(current.nodeId)) continue;
    reachable.push(current.nodeId);
    for (const edge of index.adjacency.get(current.nodeId) ?? []) {
      const cost =
        current.cost + edge.cost * edgeTravelFactor(edge.edgeId, edgeMultipliers);
      if (cost >= (costs.get(edge.to) ?? Infinity)) continue;
      costs.set(edge.to, cost);
      parents.set(edge.to, { previous: current.nodeId, edgeId: edge.edgeId });
      pushHeap({ nodeId: edge.to, cost });
    }
  }
  return { parents, reachable };
}

function getRouteTree(index: VillageGraphIndex, fromNodeId: string): RouteTree {
  let tree = index.routeTrees.get(fromNodeId);
  if (tree) return tree;
  if (index.weighted) {
    tree = buildWeightedRouteTree(index, fromNodeId);
    index.routeTrees.set(fromNodeId, tree);
    return tree;
  }
  const parents = new Map<string, { previous: string; edgeId: string }>();
  const reachable: string[] = [fromNodeId];
  if (index.nodeIds.has(fromNodeId)) {
    const queue: string[] = [fromNodeId];
    let head = 0;
    while (head < queue.length) {
      const current = queue[head]!;
      head += 1;
      const entries = index.adjacency.get(current) ?? [];
      for (const entry of entries) {
        if (entry.to === fromNodeId || parents.has(entry.to)) continue;
        parents.set(entry.to, { previous: current, edgeId: entry.edgeId });
        reachable.push(entry.to);
        queue.push(entry.to);
      }
    }
  }
  tree = { parents, reachable };
  index.routeTrees.set(fromNodeId, tree);
  return tree;
}

export function findVillageEdge(
  graph: VillageGraph,
  edgeId: string
): VillageGraphEdge | undefined {
  return getGraphIndex(graph).edgeById.get(edgeId);
}

function hasEffectiveEdgeMultipliers(
  edgeMultipliers: Readonly<Record<string, number>> | undefined
): boolean {
  if (!edgeMultipliers) return false;
  for (const edgeId of Object.keys(edgeMultipliers)) {
    if (edgeTravelFactor(edgeId, edgeMultipliers) !== 1) return true;
  }
  return false;
}

function routeFromTree(
  tree: RouteTree,
  fromNodeId: string,
  toNodeId: string
): VillageRoute | null {
  if (!tree.parents.has(toNodeId)) return null;
  const nodeIds: string[] = [];
  const edgeIds: string[] = [];
  let cursor = toNodeId;
  while (cursor !== fromNodeId) {
    const step = tree.parents.get(cursor)!;
    nodeIds.push(cursor);
    edgeIds.push(step.edgeId);
    cursor = step.previous;
  }
  nodeIds.reverse();
  edgeIds.reverse();
  return { nodeIds, edgeIds };
}

/**
 * Deterministic fastest route over open edges. Returns null when no
 * route exists. An empty route is returned when from === to (both must exist).
 * Optional per-edge cost multipliers (such as worn desire paths) are applied
 * only when they change an edge cost; otherwise the cached route tree is used.
 */
export function findVillageRoute(
  graph: VillageGraph,
  fromNodeId: string,
  toNodeId: string,
  options?: { readonly edgeMultipliers?: Readonly<Record<string, number>> }
): VillageRoute | null {
  const index = getGraphIndex(graph);
  if (!index.nodeIds.has(fromNodeId) || !index.nodeIds.has(toNodeId)) return null;
  if (fromNodeId === toNodeId) return { nodeIds: [], edgeIds: [] };

  const edgeMultipliers = options?.edgeMultipliers;
  let tree: RouteTree;
  if (hasEffectiveEdgeMultipliers(edgeMultipliers) && edgeMultipliers) {
    let treesByNode = index.weightedRouteTrees.get(edgeMultipliers);
    if (!treesByNode) {
      treesByNode = new Map();
      index.weightedRouteTrees.set(edgeMultipliers, treesByNode);
    }
    const cached = treesByNode.get(fromNodeId);
    if (cached) {
      tree = cached;
    } else {
      tree = buildWeightedRouteTree(index, fromNodeId, edgeMultipliers);
      treesByNode.set(fromNodeId, tree);
    }
  } else {
    tree = getRouteTree(index, fromNodeId);
  }
  return routeFromTree(tree, fromNodeId, toNodeId);
}

/** Sorted node IDs reachable from `fromNodeId` over open edges. */
export function villageReachableNodes(
  graph: VillageGraph,
  fromNodeId: string
): string[] {
  const index = getGraphIndex(graph);
  if (!index.nodeIds.has(fromNodeId)) return [];
  const tree = getRouteTree(index, fromNodeId);
  return [...tree.reachable].sort(compareText);
}

export function villageEdgeCost(
  graph: VillageGraph,
  edgeId: string,
  edgeMultipliers?: Readonly<Record<string, number>>
): number {
  const edge = findVillageEdge(graph, edgeId);
  if (!edge) return 1;
  return (edge.travelMultiplier ?? 1) * edgeTravelFactor(edgeId, edgeMultipliers);
}

export function villageRouteCost(
  graph: VillageGraph,
  route: VillageRoute,
  edgeMultipliers?: Readonly<Record<string, number>>
): number {
  if (!getGraphIndex(graph).weighted && !hasEffectiveEdgeMultipliers(edgeMultipliers)) {
    return route.edgeIds.length;
  }
  return route.edgeIds.reduce(
    (cost, edgeId) => cost + villageEdgeCost(graph, edgeId, edgeMultipliers),
    0
  );
}

