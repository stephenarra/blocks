import {
  coordKey,
  FACE_DIRECTIONS,
  getPositionsFromBounds,
  getSpherePositions,
} from "./math";
import { DEFAULT_PART_KIND, normalizeRotation } from "./parts";
import { rotateStampParts } from "./stamps";
import {
  Command,
  createDefaultSceneState,
  Position,
  SceneState,
} from "./schema";
import {
  buildSpatialIndex,
  getCubeIdsAt,
  getCubeIdsInBounds,
  hasCubeAtLayer,
  SpatialIndex,
} from "./spatial";

let idCounter = 0;

export const generateCubeId = (): string => {
  idCounter += 1;
  const rand = Math.random().toString(16).slice(2, 10);
  return `c_${rand}_${idCounter}`;
};

export const getNextLayerId = (existing: string[], prefix = "layer"): string => {
  const cleanPrefix = prefix.replace(/_+$/, "");
  const existingSet = new Set(existing);
  let i = 1;
  let id = `${cleanPrefix}_${i}`;
  while (existingSet.has(id)) {
    i += 1;
    id = `${cleanPrefix}_${i}`;
  }
  return id;
};

export interface ApplyCommandOptions {
  generateId?: () => string;
  spatialIndex?: SpatialIndex;
}

export interface CommandResult {
  changed: boolean;
  createdCubeIds: string[];
  removedCubeIds: string[];
  updatedCubeIds: string[];
  createdLayerId?: string;
  removedLayerId?: string;
}

const emptyResult = (): CommandResult => ({
  changed: false,
  createdCubeIds: [],
  removedCubeIds: [],
  updatedCubeIds: [],
});

interface PartPlacement {
  position: Position;
  color: string;
  layer: string;
  material?: SceneState["cubes"][string]["material"];
  kind?: string;
  rotation?: SceneState["cubes"][string]["rotation"];
  props?: Record<string, unknown>;
}

/**
 * Single canonical insertion path enforcing spatial uniqueness and minimal optional fields.
 */
const insertPart = (
  state: SceneState,
  index: SpatialIndex,
  genId: () => string,
  placement: PartPlacement
): string | null => {
  if (hasCubeAtLayer(index, state.cubes, placement.position, placement.layer)) {
    return null;
  }
  const id = genId();
  const kind =
    placement.kind && placement.kind !== DEFAULT_PART_KIND
      ? placement.kind
      : undefined;
  const rotation = normalizeRotation(placement.rotation);
  const hasProps =
    placement.props && Object.keys(placement.props).length > 0;

  state.cubes[id] = {
    position: [
      placement.position[0],
      placement.position[1],
      placement.position[2],
    ],
    color: placement.color,
    layer: placement.layer,
    ...(placement.material ? { material: placement.material } : {}),
    ...(kind ? { kind } : {}),
    ...(rotation ? { rotation: [...rotation] } : {}),
    ...(hasProps ? { props: { ...placement.props } } : {}),
  };

  const key = coordKey(placement.position);
  const bucket = index.get(key);
  if (bucket) {
    bucket.push(id);
  } else {
    index.set(key, [id]);
  }
  return id;
};

/**
 * Applies a typed Command to a SceneState in place.
 */
export const applyCommand = (
  state: SceneState,
  command: Command,
  options: ApplyCommandOptions = {}
): CommandResult => {
  const genId = options.generateId ?? generateCubeId;
  const result = emptyResult();

  switch (command.type) {
    case "add_cubes": {
      if (!command.positions.length || !command.color || !command.layer) {
        return result;
      }
      if (!state.layers[command.layer]?.visible) {
        return result;
      }

      const index = options.spatialIndex ?? buildSpatialIndex(state.cubes);
      for (const pos of command.positions) {
        const id = insertPart(state, index, genId, {
          position: pos,
          color: command.color,
          layer: command.layer,
          material: command.material,
          kind: command.kind,
          rotation: command.rotation,
          props: command.props,
        });
        if (id) {
          result.createdCubeIds.push(id);
          result.changed = true;
        }
      }
      return result;
    }

    case "remove_cubes": {
      for (const id of command.ids) {
        if (state.cubes[id]) {
          delete state.cubes[id];
          result.removedCubeIds.push(id);
          result.changed = true;
        }
      }
      return result;
    }

    case "update_cubes": {
      for (const id of command.ids) {
        const existing = state.cubes[id];
        if (!existing) continue;
        const next = { ...existing, ...command.patch };
        if (next.kind === DEFAULT_PART_KIND) {
          delete next.kind;
        }
        if ("rotation" in command.patch) {
          const normalized = normalizeRotation(command.patch.rotation);
          if (normalized) {
            next.rotation = normalized;
          } else {
            delete next.rotation;
          }
        }
        state.cubes[id] = next;
        result.updatedCubeIds.push(id);
        result.changed = true;
      }
      return result;
    }

    case "fill_box": {
      const positions = getPositionsFromBounds(command.bounds);
      return applyCommand(
        state,
        {
          type: "add_cubes",
          positions,
          color: command.color,
          layer: command.layer,
          material: command.material,
          kind: command.kind,
          rotation: command.rotation,
          props: command.props,
        },
        options
      );
    }

    case "fill_sphere": {
      const positions = getSpherePositions(command.center, command.radius, {
        hollow: command.hollow,
      });
      return applyCommand(
        state,
        {
          type: "add_cubes",
          positions,
          color: command.color,
          layer: command.layer,
          material: command.material,
          kind: command.kind,
          rotation: command.rotation,
          props: command.props,
        },
        options
      );
    }

    case "erase_box": {
      const ids = getCubeIdsInBounds(state, command.bounds, {
        visibleOnly: true,
      });
      return applyCommand(state, { type: "remove_cubes", ids }, options);
    }

    case "paint_box": {
      const ids = getCubeIdsInBounds(state, command.bounds, {
        visibleOnly: true,
      });
      return applyCommand(
        state,
        {
          type: "update_cubes",
          ids,
          patch: {
            color: command.color,
            ...(command.material ? { material: command.material } : {}),
          },
        },
        options
      );
    }

    case "flood_fill": {
      const index = options.spatialIndex ?? buildSpatialIndex(state.cubes);
      const startIds = getCubeIdsAt(index, command.start).filter((id) => {
        const c = state.cubes[id];
        if (!c || !state.layers[c.layer]?.visible) return false;
        if (command.layer && c.layer !== command.layer) return false;
        return true;
      });
      const seedId = startIds[0];
      if (!seedId) return result;

      const seedCube = state.cubes[seedId]!;
      const targetColor = seedCube.color;
      const targetLayer = seedCube.layer;
      const targetMaterial = seedCube.material;

      if (
        targetColor === command.color &&
        (command.material === undefined || targetMaterial === command.material)
      ) {
        return result;
      }

      const maxCount = command.maxCount ?? 2000;
      const visited = new Set<string>([coordKey(seedCube.position)]);
      const queue: Position[] = [seedCube.position];
      const matchedIds: string[] = [];

      while (queue.length > 0 && matchedIds.length < maxCount) {
        const pos = queue.shift()!;
        const idsAtPos = getCubeIdsAt(index, pos);
        const matchId = idsAtPos.find((id) => {
          const c = state.cubes[id];
          return (
            c &&
            c.layer === targetLayer &&
            c.color === targetColor &&
            c.material === targetMaterial
          );
        });
        if (!matchId) continue;

        matchedIds.push(matchId);

        for (const dir of FACE_DIRECTIONS) {
          const next: Position = [
            pos[0] + dir[0],
            pos[1] + dir[1],
            pos[2] + dir[2],
          ];
          const key = coordKey(next);
          if (!visited.has(key)) {
            visited.add(key);
            queue.push(next);
          }
        }
      }

      return applyCommand(
        state,
        {
          type: "update_cubes",
          ids: matchedIds,
          patch: {
            color: command.color,
            ...(command.material ? { material: command.material } : {}),
          },
        },
        options
      );
    }

    case "extrude_face": {
      const index = options.spatialIndex ?? buildSpatialIndex(state.cubes);
      const [dx, dy, dz] = command.direction;
      if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) !== 1) {
        return result;
      }

      const startId = getCubeIdsAt(index, command.start).find((id) => {
        const c = state.cubes[id];
        return Boolean(c && state.layers[c.layer]?.visible);
      });
      if (!startId) return result;

      const seedCube = state.cubes[startId]!;
      const targetColor = seedCube.color;
      const targetLayer = seedCube.layer;
      const targetMaterial = seedCube.material;

      // Neighbor directions coplanar with the extruded face (perpendicular to direction)
      const planeDirs = FACE_DIRECTIONS.filter(
        ([fx, fy, fz]) => fx * dx + fy * dy + fz * dz === 0
      );

      const maxCount = command.maxCount ?? 500;
      const visited = new Set<string>([coordKey(seedCube.position)]);
      const queue: Position[] = [seedCube.position];
      const extrudePositions: Position[] = [];

      while (queue.length > 0 && extrudePositions.length < maxCount) {
        const pos = queue.shift()!;
        const hasMatch = getCubeIdsAt(index, pos).some((id) => {
          const c = state.cubes[id];
          return (
            c &&
            c.layer === targetLayer &&
            c.color === targetColor &&
            c.material === targetMaterial
          );
        });
        if (!hasMatch) continue;

        const targetPos: Position = [pos[0] + dx, pos[1] + dy, pos[2] + dz];
        // Only extrude exposed faces (no existing cube directly in front on same layer)
        if (hasCubeAtLayer(index, state.cubes, targetPos, targetLayer)) {
          continue;
        }

        extrudePositions.push(targetPos);

        for (const dir of planeDirs) {
          const next: Position = [
            pos[0] + dir[0],
            pos[1] + dir[1],
            pos[2] + dir[2],
          ];
          const key = coordKey(next);
          if (!visited.has(key)) {
            visited.add(key);
            queue.push(next);
          }
        }
      }

      return applyCommand(
        state,
        {
          type: "add_cubes",
          positions: extrudePositions,
          color: targetColor,
          layer: targetLayer,
          material: targetMaterial,
          kind: seedCube.kind,
          rotation: seedCube.rotation,
          props: seedCube.props,
        },
        options
      );
    }

    case "stamp_parts": {
      if (!command.parts.length || !command.layer) {
        return result;
      }
      if (!state.layers[command.layer]?.visible) {
        return result;
      }

      const index = options.spatialIndex ?? buildSpatialIndex(state.cubes);
      const rotated = rotateStampParts(command.parts, command.rotationY ?? 0);

      for (const part of rotated) {
        const pos: Position = [
          command.origin[0] + part.offset[0],
          command.origin[1] + part.offset[1],
          command.origin[2] + part.offset[2],
        ];
        const id = insertPart(state, index, genId, {
          position: pos,
          color: part.useActiveColor
            ? command.color
            : part.color ?? command.color,
          layer: command.layer,
          material: part.material ?? command.material,
          kind: part.kind,
          rotation: part.rotation,
        });
        if (id) {
          result.createdCubeIds.push(id);
          result.changed = true;
        }
      }
      return result;
    }

    case "add_layer": {
      const id = command.id ?? getNextLayerId(Object.keys(state.layers));
      if (state.layers[id]) {
        return result;
      }
      const name = command.name ?? `Layer ${state.layerOrder.length + 1}`;
      state.layers[id] = { name, visible: true };
      state.layerOrder = [...state.layerOrder, id];
      result.createdLayerId = id;
      result.changed = true;
      return result;
    }

    case "update_layer": {
      const existing = state.layers[command.id];
      if (!existing) return result;
      state.layers[command.id] = { ...existing, ...command.patch };
      result.changed = true;
      return result;
    }

    case "remove_layer": {
      if (state.layerOrder.length <= 1 || !state.layers[command.id]) {
        return result;
      }

      state.layerOrder = state.layerOrder.filter(
        (layerId) => layerId !== command.id
      );
      delete state.layers[command.id];

      for (const [cubeId, cube] of Object.entries(state.cubes)) {
        if (cube?.layer === command.id) {
          delete state.cubes[cubeId];
          result.removedCubeIds.push(cubeId);
        }
      }

      result.removedLayerId = command.id;
      result.changed = true;
      return result;
    }

    case "reorder_layers": {
      const currentIds = new Set(state.layerOrder);
      const nextIds = new Set(command.layerOrder);
      if (
        currentIds.size !== nextIds.size ||
        command.layerOrder.length !== state.layerOrder.length
      ) {
        return result;
      }
      for (const id of command.layerOrder) {
        if (!currentIds.has(id)) return result;
      }
      state.layerOrder = [...command.layerOrder];
      result.changed = true;
      return result;
    }

    case "reset_scene": {
      const defaults = createDefaultSceneState();
      state.cubes = defaults.cubes;
      state.layers = defaults.layers;
      state.layerOrder = defaults.layerOrder;
      result.changed = true;
      return result;
    }
  }
};
