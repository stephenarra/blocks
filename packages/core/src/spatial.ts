import { coordKey, isPositionInBounds } from "./math";
import { Bounds3, Layer, Part, Position, SceneState } from "./schema";

export type SpatialIndex = Map<string, string[]>;

export const buildSpatialIndex = (
  parts: Record<string, Part>
): SpatialIndex => {
  const index: SpatialIndex = new Map();
  for (const [id, part] of Object.entries(parts)) {
    if (!part || !Array.isArray(part.position)) continue;
    const key = coordKey(part.position);
    const existing = index.get(key);
    if (existing) {
      existing.push(id);
    } else {
      index.set(key, [id]);
    }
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
