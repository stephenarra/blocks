import { getMaterialDefinition } from "./materials";
import { coordKey, isPositionInBounds } from "./math";
import { DEFAULT_PART_KIND } from "./parts";
import {
  getOccupancyCells,
  quantumKey,
  solidsOverlap,
  type SolidInput,
} from "./proportion";
import { Bounds3, Layer, Part, Position, SceneState } from "./schema";

export type SpatialIndex = Map<string, string[]>;

export const CHUNK_SIZE = 16;

export type ChunkCoords = [cx: number, cy: number, cz: number];

export interface SpatialPartLike {
  id: string;
  position: readonly [number, number, number];
  kind?: string;
  material?: Part["material"];
  scale?: readonly [number, number, number];
}

export interface SpatialChunk<T extends SpatialPartLike = Part & { id: string }> {
  key: string;
  coords: ChunkCoords;
  parts: T[];
}

export const chunkCoordsForPosition = (
  position: readonly [number, number, number]
): ChunkCoords => [
  Math.floor(position[0] / CHUNK_SIZE),
  Math.floor(position[1] / CHUNK_SIZE),
  Math.floor(position[2] / CHUNK_SIZE),
];

export const chunkKey = (cx: number, cy: number, cz: number): string =>
  `${cx},${cy},${cz}`;

export const chunkKeyForPosition = (position: Position): string => {
  const [cx, cy, cz] = chunkCoordsForPosition(position);
  return chunkKey(cx, cy, cz);
};

export const getChunkBounds = (cx: number, cy: number, cz: number): Bounds3 => ({
  min: [cx * CHUNK_SIZE, cy * CHUNK_SIZE, cz * CHUNK_SIZE],
  max: [
    (cx + 1) * CHUNK_SIZE - 1,
    (cy + 1) * CHUNK_SIZE - 1,
    (cz + 1) * CHUNK_SIZE - 1,
  ],
});

export const indexAddPart = (
  index: SpatialIndex,
  id: string,
  position: Position
): void => {
  const key = coordKey(position);
  const existing = index.get(key);
  if (existing) {
    if (!existing.includes(id)) {
      existing.push(id);
    }
  } else {
    index.set(key, [id]);
  }
};

export const indexRemovePart = (
  index: SpatialIndex,
  id: string,
  position: Position
): void => {
  const key = coordKey(position);
  const existing = index.get(key);
  if (!existing) return;
  const idx = existing.indexOf(id);
  if (idx !== -1) {
    existing.splice(idx, 1);
    if (existing.length === 0) {
      index.delete(key);
    }
  }
};

export const indexMovePart = (
  index: SpatialIndex,
  id: string,
  oldPosition: Position,
  newPosition: Position
): void => {
  if (coordKey(oldPosition) === coordKey(newPosition)) return;
  indexRemovePart(index, id, oldPosition);
  indexAddPart(index, id, newPosition);
};

export const buildSpatialIndex = (
  parts: Record<string, Part>
): SpatialIndex => {
  const index: SpatialIndex = new Map();
  for (const [id, part] of Object.entries(parts)) {
    if (!part || !Array.isArray(part.position)) continue;
    indexAddPart(index, id, part.position);
  }
  return index;
};

export const getPartIdsAt = (
  index: SpatialIndex,
  position: Position
): string[] => index.get(coordKey(position)) ?? [];

export const hasPartAtLayer = (
  index: SpatialIndex,
  parts: Record<string, Part>,
  position: Position,
  layer: string
): boolean => {
  const ids = getPartIdsAt(index, position);
  return ids.some((id) => parts[id]?.layer === layer);
};

/** Part ids claiming each quantum cell. Keys come from `quantumKey`. */
export type QuantumIndex = Map<string, string[]>;

const occupancyIndexKey = (cell: string): string | null => {
  const parts = cell.split(",");
  if (parts.length !== 3) return null;
  const qx = Number(parts[0]);
  const qy = Number(parts[1]);
  const qz = Number(parts[2]);
  if (!Number.isFinite(qx) || !Number.isFinite(qy) || !Number.isFinite(qz)) {
    return null;
  }
  return quantumKey(qx, qy, qz);
};

const indexAddQuantumPart = (
  index: QuantumIndex,
  id: string,
  part: SolidInput
): void => {
  for (const cell of getOccupancyCells(part)) {
    const key = occupancyIndexKey(cell);
    if (!key) continue;
    const existing = index.get(key);
    if (existing) {
      if (!existing.includes(id)) existing.push(id);
    } else {
      index.set(key, [id]);
    }
  }
};

/**
 * Quantum occupancy index beside the integer center index.
 * Plates, panels, posts, beams, and arches share a cell only when their
 * solids actually intersect (arch doorways stay open).
 */
export const buildQuantumIndex = (
  parts: Record<string, Part>
): QuantumIndex => {
  const index: QuantumIndex = new Map();
  for (const [id, part] of Object.entries(parts)) {
    if (!part || !Array.isArray(part.position)) continue;
    indexAddQuantumPart(index, id, part);
  }
  return index;
};

/**
 * True when `part` claims a quantum cell already held by another part on
 * `layerId`. Cross-layer overlap is ignored. `ignorePartId` skips a part
 * that is moving or resizing in place.
 */
export const hasOverlapAtLayer = (
  state: Pick<SceneState, "parts">,
  part: SolidInput,
  layerId: string,
  ignorePartId?: string,
  quantumIndex?: QuantumIndex
): boolean => {
  const cells = getOccupancyCells(part);
  if (cells.length === 0) return false;
  const index = quantumIndex ?? buildQuantumIndex(state.parts);
  const seen = new Set<string>();
  for (const cell of cells) {
    const key = occupancyIndexKey(cell);
    if (!key) continue;
    const ids = index.get(key);
    if (!ids) continue;
    for (const id of ids) {
      if (id === ignorePartId || seen.has(id)) continue;
      seen.add(id);
      const other = state.parts[id];
      if (!other || other.layer !== layerId) continue;
      if (solidsOverlap(part, other)) return true;
    }
  }
  return false;
};

export const quantumIndexAddPart = (
  index: QuantumIndex,
  id: string,
  part: SolidInput
): void => {
  indexAddQuantumPart(index, id, part);
};

export const getPartIdsInBounds = (
  state: Pick<SceneState, "parts" | "layers">,
  bounds: Bounds3,
  options: { visibleOnly?: boolean } = {}
): string[] => {
  const { visibleOnly = true } = options;
  const matched: string[] = [];

  for (const [id, part] of Object.entries(state.parts)) {
    if (!part) continue;
    if (visibleOnly && !state.layers[part.layer]?.visible) {
      continue;
    }
    if (isPositionInBounds(part.position, bounds)) {
      matched.push(id);
    }
  }

  return matched;
};

export const getVisibleParts = (
  state: Pick<SceneState, "parts" | "layers">
): Array<Part & { id: string }> => {
  const visible: Array<Part & { id: string }> = [];
  for (const [id, part] of Object.entries(state.parts)) {
    if (!part) continue;
    if (state.layers[part.layer]?.visible) {
      visible.push({ id, ...part });
    }
  }
  return visible;
};

const ORTHOGONAL_OFFSETS: readonly Position[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

/**
 * Returns true if a part completely fills its 1×1×1 unit cell with an opaque material,
 * meaning it can both occlude neighbors and be occluded when surrounded on all 6 sides.
 */
export const isOpaqueUnitCube = (
  part: Pick<SpatialPartLike, "position" | "kind" | "material" | "scale">
): boolean => {
  if ((part.kind ?? DEFAULT_PART_KIND) !== DEFAULT_PART_KIND) return false;
  if (
    part.scale &&
    (part.scale[0] !== 1 || part.scale[1] !== 1 || part.scale[2] !== 1)
  ) {
    return false;
  }
  const [x, y, z] = part.position;
  if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) {
    return false;
  }
  const mat = getMaterialDefinition(part.material);
  return !mat.transparent;
};

/**
 * Removes opaque 1×1×1 cubes that are completely enclosed on all 6 orthogonal sides
 * by other opaque 1×1×1 cubes. Non-cubes, transparent materials, and sub-grid parts
 * are never culled.
 */
export const cullOccludedParts = <T extends SpatialPartLike>(
  parts: readonly T[]
): T[] => {
  if (parts.length < 7) return [...parts];

  const opaqueKeys = new Set<string>();
  for (const part of parts) {
    if (isOpaqueUnitCube(part)) {
      opaqueKeys.add(coordKey([part.position[0], part.position[1], part.position[2]]));
    }
  }

  if (opaqueKeys.size < 7) return [...parts];

  const visible: T[] = [];
  for (const part of parts) {
    if (!isOpaqueUnitCube(part)) {
      visible.push(part);
      continue;
    }
    const [x, y, z] = part.position;
    let enclosed = true;
    for (const [dx, dy, dz] of ORTHOGONAL_OFFSETS) {
      if (!opaqueKeys.has(coordKey([x + dx, y + dy, z + dz]))) {
        enclosed = false;
        break;
      }
    }
    if (!enclosed) {
      visible.push(part);
    }
  }

  return visible;
};

/**
 * Partitions parts into 16×16×16 spatial chunks for frustum culling and localized GPU updates.
 */
export const partitionPartsIntoChunks = <T extends SpatialPartLike>(
  parts: readonly T[]
): SpatialChunk<T>[] => {
  const chunkMap = new Map<string, SpatialChunk<T>>();
  for (const part of parts) {
    const coords = chunkCoordsForPosition(part.position);
    const key = chunkKey(coords[0], coords[1], coords[2]);
    const existing = chunkMap.get(key);
    if (existing) {
      existing.parts.push(part);
    } else {
      chunkMap.set(key, { key, coords, parts: [part] });
    }
  }
  return Array.from(chunkMap.values());
};

export const getOrderedLayers = (
  state: Pick<SceneState, "layers" | "layerOrder">
): Array<Layer & { id: string }> => {
  const ordered: Array<Layer & { id: string }> = [];
  for (const id of state.layerOrder) {
    const layer = state.layers[id];
    if (layer) {
      ordered.push({ id, ...layer });
    }
  }
  return ordered;
};
