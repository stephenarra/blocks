/**
 * Editable-place adapter.
 *
 * Reads an editable terrain grid plus derived structure markers and produces
 * a canonical graph of string node IDs and typed site definitions. The
 * simulation never reads coordinates: it receives only this layout.
 */

import { normalizeCargo } from "./cargo";
import {
  normalizeVillageLayout,
  villageCellNodeId,
  compareVillageIds,
} from "./graph";
import {
  DEFAULT_FISHING_RULE,
  DEFAULT_GARDEN_RULE,
  createProduceRule,
  createRepairEdgeRule,
  createStoreRule,
} from "./rules";
import {
  VILLAGE_MATERIALS_ITEM,
  type Cargo,
  type VillageGridPoint,
  type VillageGraphEdge,
  type VillageGraphNode,
  type VillageLayout,
  type VillagePlaceInput,
  type VillagePlaceStructure,
  type VillagePlaceTerrainCell,
  type VillageSiteDefinition,
} from "./types";

const ORTHOGONAL_DIRECTIONS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function cellKey(x: number, z: number): string {
  return `${x},${z}`;
}

function terrainKind(cell: VillagePlaceTerrainCell): string {
  if (typeof cell === "string") return cell;
  if (cell && typeof cell === "object" && typeof cell.kind === "string") {
    return cell.kind;
  }
  throw new Error("village place terrain cell must be a string or { kind }");
}

function isBaseWalkableKind(kind: string): boolean {
  return kind !== "water" && kind !== "cliff";
}

type NormalizedStructureKind = "garden" | "fishing" | "store" | "bridge" | "home" | "ignore";

function structureKind(kind: string): NormalizedStructureKind {
  switch (kind) {
    case "garden":
      return "garden";
    case "fishing":
    case "dock":
      return "fishing";
    case "storehouse":
    case "store":
    case "depot":
      return "store";
    case "bridge":
      return "bridge";
    case "home":
    case "cottage":
      return "home";
    default:
      return "ignore";
  }
}

function defaultStructureId(
  kind: NormalizedStructureKind,
  x: number,
  z: number
): string {
  const token = kind === "ignore" || kind === "home" ? "structure" : kind;
  return `${token}:${x},${z}`;
}

function isFiniteInteger(value: number): boolean {
  return typeof value === "number" && Number.isInteger(value);
}

function orthogonalNeighborCells(
  x: number,
  z: number,
  width: number,
  height: number
): VillageGridPoint[] {
  const neighbors: VillageGridPoint[] = [];
  for (const [dx, dz] of ORTHOGONAL_DIRECTIONS) {
    const nx = x + dx;
    const nz = z + dz;
    if (nx >= 0 && nz >= 0 && nx < width && nz < height) {
      neighbors.push({ x: nx, z: nz });
    }
  }
  return neighbors;
}

function explicitBridgeEndpointCells(
  structure: VillagePlaceStructure,
  walkableCells: Map<string, string>
): readonly [VillageGridPoint, VillageGridPoint] {
  const explicit = structure.endpoints;
  const label = structure.id ?? `${structure.x},${structure.z}`;
  if (!explicit || explicit.length !== 2) {
    throw new Error(
      `village bridge ${label}: explicit endpoints are required`
    );
  }
  const points = explicit.map((point) => ({ x: point.x, z: point.z }));
  for (const point of points) {
    if (
      !isFiniteInteger(point.x) ||
      !isFiniteInteger(point.z) ||
      !walkableCells.has(cellKey(point.x, point.z))
    ) {
      throw new Error(
        `village bridge ${label}: endpoint ${point.x},${point.z} is not a walkable node`
      );
    }
  }
  if (cellKey(points[0]!.x, points[0]!.z) === cellKey(points[1]!.x, points[1]!.z)) {
    throw new Error(`village bridge ${label}: endpoints must differ`);
  }
  return [points[0]!, points[1]!];
}

function overrideCargo(
  value: Cargo | undefined,
  fallback: Cargo
): Cargo {
  return value === undefined ? fallback : normalizeCargo(value);
}

/**
 * Derives a canonical village layout from an editable place snapshot.
 * Unblocked, non-water, non-cliff cells become `cell:x,z` nodes. Occupied
 * building/garden footprints from `blockedCells`/structure `footprint` are
 * excluded, while garden/fishing/store sites anchor to their explicit
 * walkable `approach` cells. Bridges require explicit endpoints and add an
 * edge that stays present (closed) when damaged so it can be repaired.
 */
export function deriveVillageLayout(
  place: VillagePlaceInput
): VillageLayout {
  if (!place || !Array.isArray(place.terrain) || place.terrain.length === 0) {
    throw new Error("village place requires at least one terrain row");
  }
  const height = place.terrain.length;
  const width = place.terrain[0]?.length ?? 0;
  if (width <= 0) {
    throw new Error("village place terrain rows must be non-empty");
  }
  const kinds: string[][] = [];
  for (let z = 0; z < height; z += 1) {
    const row = place.terrain[z];
    if (!row || row.length !== width) {
      throw new Error("village place terrain must be rectangular");
    }
    kinds.push(row.map((cell: VillagePlaceTerrainCell) => terrainKind(cell)));
  }

  const structures = place.structures ?? [];
  const bridgeCells = new Set<string>();
  const blockedCells = new Set<string>();
  const markBlocked = (point: VillageGridPoint, label: string): void => {
    if (!isFiniteInteger(point.x) || !isFiniteInteger(point.z)) {
      throw new Error(`${label} requires integer x and z`);
    }
    if (point.x < 0 || point.z < 0 || point.x >= width || point.z >= height) {
      throw new Error(`${label} at ${point.x},${point.z} is out of bounds`);
    }
    blockedCells.add(cellKey(point.x, point.z));
  };
  for (const point of place.blockedCells ?? []) {
    markBlocked(point, "village blocked cell");
  }
  for (const structure of structures) {
    if (!structure || !isFiniteInteger(structure.x) || !isFiniteInteger(structure.z)) {
      throw new Error("village structure requires integer x and z");
    }
    if (structure.x < 0 || structure.z < 0 || structure.x >= width || structure.z >= height) {
      throw new Error(
        `village structure ${structure.kind} at ${structure.x},${structure.z} is out of bounds`
      );
    }
    for (const point of structure.footprint ?? []) {
      markBlocked(point, `village ${structure.kind} footprint`);
    }
    if (structureKind(structure.kind) === "bridge") {
      bridgeCells.add(cellKey(structure.x, structure.z));
    }
  }

  // Base walkable cells exclude water, cliff, bridge spans and occupied
  // structure footprints; a bridge span is represented by its explicit edge
  // instead of a walkable cell.
  const walkableCells = new Map<string, string>();
  const nodes: VillageGraphNode[] = [];
  for (let z = 0; z < height; z += 1) {
    for (let x = 0; x < width; x += 1) {
      const key = cellKey(x, z);
      const kind = kinds[z]![x]!;
      if (!isBaseWalkableKind(kind) || bridgeCells.has(key) || blockedCells.has(key)) {
        continue;
      }
      const id = villageCellNodeId(x, z);
      walkableCells.set(key, id);
      nodes.push({ id });
    }
  }

  const edgeMap = new Map<string, VillageGraphEdge>();
  const addEdge = (edge: VillageGraphEdge): void => {
    if (edgeMap.has(edge.id)) {
      throw new Error(`duplicate village edge id ${edge.id}`);
    }
    edgeMap.set(edge.id, edge);
  };

  // Grid adjacency edges (right and down to avoid duplicates).
  for (let z = 0; z < height; z += 1) {
    for (let x = 0; x < width; x += 1) {
      const fromId = walkableCells.get(cellKey(x, z));
      if (!fromId) continue;
      const rightId = walkableCells.get(cellKey(x + 1, z));
      if (rightId) {
        const endpoints = [fromId, rightId].sort(compareVillageIds);
        const id = `edge:${endpoints[0]}~${endpoints[1]}`;
        addEdge({ id, from: endpoints[0]!, to: endpoints[1]!, kind: "path", passable: true });
      }
      const downId = walkableCells.get(cellKey(x, z + 1));
      if (downId) {
        const endpoints = [fromId, downId].sort(compareVillageIds);
        const id = `edge:${endpoints[0]}~${endpoints[1]}`;
        addEdge({ id, from: endpoints[0]!, to: endpoints[1]!, kind: "path", passable: true });
      }
    }
  }

  const sites: VillageSiteDefinition[] = [];
  const resolveAnchoredNode = (
    structure: VillagePlaceStructure,
    normalizedKind: NormalizedStructureKind
  ): string => {
    if (structure.approach && structure.approach.length > 0) {
      for (const point of structure.approach) {
        if (!point || !isFiniteInteger(point.x) || !isFiniteInteger(point.z)) {
          continue;
        }
        const nodeId = walkableCells.get(cellKey(point.x, point.z));
        if (nodeId !== undefined) return nodeId;
      }
      throw new Error(
        `village ${normalizedKind} structure at ${structure.x},${structure.z} has no walkable approach`
      );
    }
    const direct = walkableCells.get(cellKey(structure.x, structure.z));
    if (direct) return direct;
    if (normalizedKind === "fishing") {
      const neighbors = orthogonalNeighborCells(
        structure.x,
        structure.z,
        width,
        height
      )
        .map((point) => ({
          point,
          nodeId: walkableCells.get(cellKey(point.x, point.z)),
        }))
        .filter(
          (entry): entry is { point: VillageGridPoint; nodeId: string } =>
            entry.nodeId !== undefined
        )
        .sort((left, right) =>
          compareVillageIds(left.nodeId, right.nodeId)
        );
      if (neighbors.length > 0) return neighbors[0]!.nodeId;
    }
    throw new Error(
      `village ${normalizedKind} structure at ${structure.x},${structure.z} is not anchored to a walkable node`
    );
  };

  for (const structure of structures) {
    const normalizedKind = structureKind(structure.kind);
    if (normalizedKind === "ignore" || normalizedKind === "home") continue;
    const id =
      typeof structure.id === "string" && structure.id.length > 0
        ? structure.id
        : defaultStructureId(normalizedKind, structure.x, structure.z);

    switch (normalizedKind) {
      case "garden": {
        const nodeId = resolveAnchoredNode(structure, normalizedKind);
        const rule = createProduceRule({
          workSeconds: structure.workSeconds ?? DEFAULT_GARDEN_RULE.workSeconds,
          inputs: overrideCargo(structure.inputs, DEFAULT_GARDEN_RULE.inputs),
          outputs: overrideCargo(structure.outputs, DEFAULT_GARDEN_RULE.outputs),
        });
        sites.push({
          id,
          kind: "garden",
          nodeIds: [nodeId],
          rule,
          ...(structure.label ? { label: structure.label } : {}),
        });
        break;
      }
      case "fishing": {
        const nodeId = resolveAnchoredNode(structure, normalizedKind);
        const rule = createProduceRule({
          workSeconds: structure.workSeconds ?? DEFAULT_FISHING_RULE.workSeconds,
          inputs: overrideCargo(structure.inputs, DEFAULT_FISHING_RULE.inputs),
          outputs: overrideCargo(structure.outputs, DEFAULT_FISHING_RULE.outputs),
        });
        sites.push({
          id,
          kind: "fishing",
          nodeIds: [nodeId],
          rule,
          ...(structure.label ? { label: structure.label } : {}),
        });
        break;
      }
      case "store": {
        const nodeId = resolveAnchoredNode(structure, normalizedKind);
        sites.push({
          id,
          kind: "store",
          nodeIds: [nodeId],
          rule: createStoreRule(),
          ...(structure.label ? { label: structure.label } : {}),
        });
        break;
      }
      case "bridge": {
        const endpoints = explicitBridgeEndpointCells(
          structure,
          walkableCells
        ).map((point) => walkableCells.get(cellKey(point.x, point.z))!);
        const sortedEndpoints = [...endpoints].sort(compareVillageIds);
        const edgeId = `edge:${id}`;
        const passable = structure.state !== "damaged";
        addEdge({
          id: edgeId,
          from: sortedEndpoints[0]!,
          to: sortedEndpoints[1]!,
          kind: "bridge",
          passable,
        });
        const rule = createRepairEdgeRule({
          edgeId,
          workSeconds: structure.workSeconds,
          inputs: overrideCargo(structure.inputs, {
            [VILLAGE_MATERIALS_ITEM]: 1,
          }),
        });
        sites.push({
          id,
          kind: "bridge",
          nodeIds: sortedEndpoints,
          rule,
          ...(structure.label ? { label: structure.label } : {}),
        });
        break;
      }
    }
  }

  return normalizeVillageLayout({
    graph: {
      nodes,
      edges: [...edgeMap.values()],
    },
    sites,
  });
}
