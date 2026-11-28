import { coordKey, isPositionInBounds } from "./math";
import { Bounds3, Cube, Layer, Position, SceneState } from "./schema";

export type SpatialIndex = Map<string, string[]>;

export const buildSpatialIndex = (
  cubes: Record<string, Cube>
): SpatialIndex => {
  const index: SpatialIndex = new Map();
  for (const [id, cube] of Object.entries(cubes)) {
    if (!cube || !Array.isArray(cube.position)) continue;
    const key = coordKey(cube.position);
    const existing = index.get(key);
    if (existing) {
      existing.push(id);
    } else {
      index.set(key, [id]);
    }
  }
  return index;
};

export const getCubeIdsAt = (
  index: SpatialIndex,
  position: Position
): string[] => index.get(coordKey(position)) ?? [];

export const hasCubeAtLayer = (
  index: SpatialIndex,
  cubes: Record<string, Cube>,
  position: Position,
  layer: string
): boolean => {
  const ids = getCubeIdsAt(index, position);
  return ids.some((id) => cubes[id]?.layer === layer);
};

export const getCubeIdsInBounds = (
  state: Pick<SceneState, "cubes" | "layers">,
  bounds: Bounds3,
  options: { visibleOnly?: boolean } = {}
): string[] => {
  const { visibleOnly = true } = options;
  const matched: string[] = [];

  for (const [id, cube] of Object.entries(state.cubes)) {
    if (!cube) continue;
    if (visibleOnly && !state.layers[cube.layer]?.visible) {
      continue;
    }
    if (isPositionInBounds(cube.position, bounds)) {
      matched.push(id);
    }
  }

  return matched;
};

export const getVisibleCubes = (
  state: Pick<SceneState, "cubes" | "layers">
): Array<Cube & { id: string }> => {
  const visible: Array<Cube & { id: string }> = [];
  for (const [id, cube] of Object.entries(state.cubes)) {
    if (!cube) continue;
    if (state.layers[cube.layer]?.visible) {
      visible.push({ id, ...cube });
    }
  }
  return visible;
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
