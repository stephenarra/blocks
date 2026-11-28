import { proxy, subscribe } from "valtio";
import * as Y from "yjs";
import { bind } from "valtio-yjs";
import { cloneDeep, xor, pick } from "lodash";
import { WebsocketProvider } from "y-websocket";
import { type Model } from "database";
import type * as THREE from "three";

import {
  applyCommand,
  buildSpatialIndex,
  COLOR_MODE,
  createDefaultSceneState,
  decodeYDoc,
  DEFAULT_COLOR,
  DEFAULT_LAYER_ID,
  DRAW_MODE,
  ERASE_MODE,
  getCubeIdsInBounds,
  SELECT_MODE,
  YJS_ROOT_MAP,
  type Bounds3,
  type Command,
  type CommandResult,
  type Cube,
  type Layer,
  type Position,
  type SharedState,
  type SpatialIndex,
  type ToolMode,
} from "@blocks/core";

import { env } from "@/env.mjs";

export {
  DRAW_MODE,
  SELECT_MODE,
  ERASE_MODE,
  COLOR_MODE,
  type Position,
  type Layer,
  type Cube,
  type SharedState,
  type Command,
  type CommandResult,
  type ToolMode as Mode,
};

export interface LocalState {
  color: string;
  position: Position | null;
  activeLayer: string;
  selected: string[];
  mode: ToolMode;
}

export interface AwarenessProps {
  name: string;
  color: string;
  mode: ToolMode;
  position: Position;
}

export const DEFAULT_SHARED_STATE: SharedState = createDefaultSceneState();

const DEFAULT_LOCAL_STATE: LocalState = {
  color: DEFAULT_COLOR,
  position: null,
  activeLayer: DEFAULT_LAYER_ID,
  selected: [],
  mode: DRAW_MODE,
};

const AWARENESS_PROPS = ["color", "position", "mode"] as const;
const wsServerUrl = env.NEXT_PUBLIC_WS_SERVER || "ws://localhost:4444";

export const getBaseDocument = (docStr: string) => decodeYDoc(docStr);

const box3ToBounds3 = (box: THREE.Box3): Bounds3 => ({
  min: [box.min.x, box.min.y, box.min.z],
  max: [box.max.x, box.max.y, box.max.z],
});

export const createStore = (model: Model) => {
  const ydoc = getBaseDocument(model.data);
  const provider = new WebsocketProvider(wsServerUrl, model.id, ydoc);

  const ymap = ydoc.getMap(YJS_ROOT_MAP);

  // To give more control of undo stack, all commits are made manually
  const undoManager = new Y.UndoManager(ymap, { captureTimeout: Infinity });
  const capture = () => undoManager.stopCapturing();

  const sharedState = proxy<SharedState>(createDefaultSceneState());
  const localState = proxy<LocalState>(cloneDeep(DEFAULT_LOCAL_STATE));
  bind(sharedState as never, ymap);

  provider.awareness.setLocalState({
    ...pick(DEFAULT_LOCAL_STATE, AWARENESS_PROPS),
    name: "Unknown",
  });

  const pruneSelectedCubes = () => {
    localState.selected = localState.selected.filter((id) => {
      const layer = sharedState.cubes[id]?.layer;
      return Boolean(layer && sharedState.layers[layer]?.visible);
    });
  };

  let spatialIndex: SpatialIndex = buildSpatialIndex(sharedState.cubes);
  const unsubscribeCubes = subscribe(sharedState, () => {
    spatialIndex = buildSpatialIndex(sharedState.cubes);
  });

  const actions = {
    /**
     * Execute any serializable @blocks/core Command against the shared document.
     */
    dispatch: (command: Command): CommandResult => {
      const result = applyCommand(sharedState, command, { spatialIndex });

      if (result.changed) {
        if (
          command.type === "remove_layer" &&
          localState.activeLayer === command.id
        ) {
          localState.activeLayer =
            sharedState.layerOrder[0] ?? DEFAULT_LAYER_ID;
        }
        if (command.type === "reset_scene") {
          Object.assign(localState, cloneDeep(DEFAULT_LOCAL_STATE));
        } else {
          pruneSelectedCubes();
          capture();
        }
      }

      return result;
    },

    reset: () => {
      actions.dispatch({ type: "reset_scene" });
    },

    addCubes: (positions: Position[]) => {
      actions.dispatch({
        type: "add_cubes",
        positions,
        color: localState.color,
        layer: localState.activeLayer,
      });
    },

    removeCubes: (ids: string[]) => {
      actions.dispatch({ type: "remove_cubes", ids });
    },

    updateCubes: (ids: string[], data: Partial<Cube>) => {
      actions.dispatch({ type: "update_cubes", ids, patch: data });
    },

    updateCubesColor: (ids: string[]) => {
      actions.updateCubes(ids, { color: localState.color });
    },

    removeSelected: () => {
      if (!localState.selected.length) return;
      actions.removeCubes([...localState.selected]);
      localState.selected = [];
    },

    setColor: (color: string) => {
      localState.color = color;
      provider.awareness.setLocalStateField("color", color);
      if (localState.selected.length) {
        actions.updateCubes([...localState.selected], { color });
      }
    },

    setPosition: (position: Position | null) => {
      localState.position = position;
      provider.awareness.setLocalStateField("position", position);
    },

    setActiveLayer: (activeLayer: string) => {
      localState.activeLayer = activeLayer;
    },

    setUser: (data: { name: string }) => {
      provider.awareness.setLocalStateField("name", data.name);
    },

    setMode: (mode: ToolMode) => {
      if (mode !== SELECT_MODE) {
        localState.selected = [];
      }
      provider.awareness.setLocalStateField("mode", mode);
      localState.mode = mode;
    },

    onBoxSelect: (box: THREE.Box3, append?: boolean) => {
      const bounds = box3ToBounds3(box);
      const mode = localState.mode;

      if (mode === DRAW_MODE) {
        actions.dispatch({
          type: "fill_box",
          bounds,
          color: localState.color,
          layer: localState.activeLayer,
        });
      } else if (mode === SELECT_MODE) {
        const ids = getCubeIdsInBounds(sharedState, bounds, {
          visibleOnly: true,
        });
        actions.selectCubes(ids, append);
      } else if (mode === ERASE_MODE) {
        actions.dispatch({ type: "erase_box", bounds });
      } else if (mode === COLOR_MODE) {
        actions.dispatch({
          type: "paint_box",
          bounds,
          color: localState.color,
        });
      }
    },

    addLayer: (name?: string) => {
      actions.dispatch({ type: "add_layer", name });
    },

    updateLayer: (id: string, data: Partial<Layer>) => {
      actions.dispatch({ type: "update_layer", id, patch: data });
    },

    removeLayer: (id: string) => {
      actions.dispatch({ type: "remove_layer", id });
    },

    selectCubes: (ids: string[], append?: boolean) => {
      localState.selected = append ? xor(localState.selected, ids) : ids;
    },

    undo: () => undoManager.undo(),
    redo: () => undoManager.redo(),
  };

  return {
    id: model.id,
    ydoc,
    localState,
    sharedState,
    provider,
    undoManager,
    clientId: provider.awareness.clientID,
    actions,
    destroy: () => {
      unsubscribeCubes();
      ydoc.destroy();
      provider.destroy();
      undoManager.destroy();
    },
  };
};
