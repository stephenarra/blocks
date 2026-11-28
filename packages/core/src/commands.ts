import { coordKey, getPositionsFromBounds } from "./math";
import {
  Command,
  createDefaultSceneState,
  SceneState,
} from "./schema";
import {
  buildSpatialIndex,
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

/**
 * Applies a typed Command to a SceneState in place.
 * Works on both plain objects and Valtio proxies bound to Yjs.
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
        if (hasCubeAtLayer(index, state.cubes, pos, command.layer)) {
          continue;
        }
        const id = genId();
        state.cubes[id] = {
          position: [pos[0], pos[1], pos[2]],
          color: command.color,
          layer: command.layer,
        };
        const key = coordKey(pos);
        const bucket = index.get(key);
        if (bucket) {
          bucket.push(id);
        } else {
          index.set(key, [id]);
        }
        result.createdCubeIds.push(id);
        result.changed = true;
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
        state.cubes[id] = { ...existing, ...command.patch };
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
          patch: { color: command.color },
        },
        options
      );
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
      // Never allow removing the last remaining layer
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
