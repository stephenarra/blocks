import { proxy } from "valtio";
import * as Y from "yjs";
import { cloneDeep, xor, pick } from "lodash";
import { WebsocketProvider } from "y-websocket";
import { type Model } from "database";
import type * as THREE from "three";

import {
  applyCommandToYDoc,
  BUCKET_MODE,
  buildSpatialIndex,
  COLOR_MODE,
  createDefaultSceneState,
  decodeYDoc,
  DEFAULT_COLOR,
  DEFAULT_LAYER_ID,
  DEFAULT_MATERIAL_ID,
  DEFAULT_PART_KIND,
  DEFAULT_ROTATION,
  DEFAULT_STAMP_ID,
  DRAW_MODE,
  ERASE_MODE,
  expandSymmetryPositions,
  EXTRUDE_MODE,
  getCubeIdsInBounds,
  getStampDefinition,
  readSceneStateFromYDoc,
  rotateQuarterTurn,
  SELECT_MODE,
  SPHERE_MODE,
  STAMP_MODE,
  YJS_ROOT_MAP,
  type Bounds3,
  type Command,
  type CommandResult,
  type Cube,
  type Layer,
  type MaterialId,
  type Position,
  type QuarterTurn,
  type SharedState,
  type SpatialIndex,
  type SymmetryAxes,
  type ToolMode,
} from "@blocks/core";

import { env } from "@/env.mjs";
import {
  playEraseSound,
  playPaintSound,
  playPlaceSound,
  playRotateSound,
  playStampSound,
  playUndoSound,
  setSoundEnabled,
} from "@/lib/sound";

export {
  DRAW_MODE,
  SELECT_MODE,
  ERASE_MODE,
  COLOR_MODE,
  BUCKET_MODE,
  EXTRUDE_MODE,
  SPHERE_MODE,
  STAMP_MODE,
  type Position,
  type Layer,
  type Cube,
  type SharedState,
  type Command,
  type CommandResult,
  type MaterialId,
  type SymmetryAxes,
  type ToolMode as Mode,
};

export type EditorUiMode = "toybox" | "studio";
export type CameraViewPreset = "iso" | "front" | "side" | "top";

export interface CameraAction {
  seq: number;
  type: "recenter" | "view" | "orbit_yaw";
  view?: CameraViewPreset;
  deltaYaw?: number;
}

export interface LocalState {
  color: string;
  material: MaterialId;
  partKind: string;
  partRotation: QuarterTurn;
  activeStampId: string;
  soundEnabled: boolean;
  symmetry: SymmetryAxes;
  position: Position | null;
  activeLayer: string;
  selected: string[];
  mode: ToolMode;
  uiMode: EditorUiMode;
  turntableMode: boolean;
  cameraAction: CameraAction | null;
}

export interface AwarenessProps {
  name: string;
  color: string;
  mode: ToolMode;
  position: Position;
  partKind?: string;
  partRotation?: QuarterTurn;
  activeStampId?: string;
}

export const DEFAULT_SHARED_STATE: SharedState = createDefaultSceneState();

const DEFAULT_LOCAL_STATE: LocalState = {
  color: DEFAULT_COLOR,
  material: DEFAULT_MATERIAL_ID,
  partKind: DEFAULT_PART_KIND,
  partRotation: [...DEFAULT_ROTATION],
  activeStampId: DEFAULT_STAMP_ID,
  soundEnabled: true,
  symmetry: { x: false, y: false, z: false },
  position: null,
  activeLayer: DEFAULT_LAYER_ID,
  selected: [],
  mode: DRAW_MODE,
  uiMode: "studio",
  turntableMode: true,
  cameraAction: null,
};

const AWARENESS_PROPS = [
  "color",
  "position",
  "mode",
  "partKind",
  "partRotation",
  "activeStampId",
] as const;
const LOCAL_ORIGIN = "local";
const wsServerUrl = env.NEXT_PUBLIC_WS_SERVER || "ws://localhost:4444";

const getHttpServerUrl = (rawWsUrl: string): string | null => {
  try {
    const parsed = new URL(rawWsUrl);
    const protocol = parsed.protocol === "wss:" ? "https:" : "http:";
    return `${protocol}//${parsed.host}`;
  } catch {
    return null;
  }
};
const httpServerUrl = getHttpServerUrl(wsServerUrl);

export const getBaseDocument = (docStr: string) => decodeYDoc(docStr);

const box3ToBounds3 = (box: THREE.Box3): Bounds3 => ({
  min: [box.min.x, box.min.y, box.min.z],
  max: [box.max.x, box.max.y, box.max.z],
});

const hasSymmetry = (axes: SymmetryAxes) =>
  Boolean(axes.x || axes.y || axes.z);

export const createStore = (model: Model) => {
  const ydoc = getBaseDocument(model.data);
  // Disable BroadcastChannel so every tab syncs exclusively through the authoritative
  // Cloudflare Durable Object room (prevents stale tabs from cross-talking locally).
  const provider = new WebsocketProvider(wsServerUrl, model.id, ydoc, {
    disableBc: true,
  });

  const ymap = ydoc.getMap(YJS_ROOT_MAP);

  // Track only local transactions in the undo manager so remote edits don't pollute local undo
  const undoManager = new Y.UndoManager(ymap, {
    captureTimeout: Infinity,
    trackedOrigins: new Set([LOCAL_ORIGIN]),
  });
  const capture = () => undoManager.stopCapturing();

  const initialShared = readSceneStateFromYDoc(ydoc);
  const sharedState = proxy<SharedState>(initialShared);
  const localState = proxy<LocalState>(cloneDeep(DEFAULT_LOCAL_STATE));

  let spatialIndex: SpatialIndex = buildSpatialIndex(sharedState.cubes);

  const pruneSelectedCubes = () => {
    localState.selected = localState.selected.filter((id) => {
      const layer = sharedState.cubes[id]?.layer;
      return Boolean(layer && sharedState.layers[layer]?.visible);
    });
  };

  const syncFromYDoc = () => {
    const next = readSceneStateFromYDoc(ydoc);
    sharedState.cubes = next.cubes;
    sharedState.layers = next.layers;
    sharedState.layerOrder = next.layerOrder;
    spatialIndex = buildSpatialIndex(next.cubes);
    pruneSelectedCubes();
  };

  ymap.observeDeep(syncFromYDoc);

  const handleProviderSync = (isSynced: boolean) => {
    if (isSynced) {
      syncFromYDoc();
    }
  };
  if (typeof provider.on === "function") {
    provider.on("sync", handleProviderSync);
  }

  const flush = async () => {
    if (!httpServerUrl || typeof fetch !== "function") return;
    try {
      await fetch(`${httpServerUrl}/${encodeURIComponent(model.id)}/flush`, {
        method: "POST",
        keepalive: true,
      });
    } catch {
      // Best-effort flush; the Durable Object alarm will also persist to Postgres
    }
  };

  const handlePageHide = () => {
    void flush();
  };
  const handleVisibilityChange = () => {
    if (document.visibilityState === "hidden") {
      void flush();
    } else if (
      document.visibilityState === "visible" &&
      !provider.wsconnected &&
      typeof provider.connect === "function"
    ) {
      provider.connect();
    }
  };
  const handleOnline = () => {
    if (!provider.wsconnected && typeof provider.connect === "function") {
      provider.connect();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }

  provider.awareness.setLocalState({
    ...pick(DEFAULT_LOCAL_STATE, AWARENESS_PROPS),
    name: "Unknown",
  });

  const actions = {
    /**
     * Execute any serializable @blocks/core Command atomically against the Y.Doc.
     */
    dispatch: (command: Command): CommandResult => {
      const result = applyCommandToYDoc(ydoc, command, {
        spatialIndex,
        origin: LOCAL_ORIGIN,
      });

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
          capture();
        }
      }

      return result;
    },

    reset: () => {
      actions.dispatch({ type: "reset_scene" });
    },

    addCubes: (positions: Position[]) => {
      const expanded = hasSymmetry(localState.symmetry)
        ? expandSymmetryPositions(positions, localState.symmetry)
        : positions;
      const res = actions.dispatch({
        type: "add_cubes",
        positions: expanded,
        color: localState.color,
        material: localState.material,
        kind: localState.partKind,
        rotation: [...localState.partRotation],
        layer: localState.activeLayer,
      });
      if (res.changed) {
        playPlaceSound(Math.min(6, res.createdCubeIds.length - 1));
      }
    },

    placeStamp: (origin: Position, stampId?: string) => {
      const stamp = getStampDefinition(stampId ?? localState.activeStampId);
      const res = actions.dispatch({
        type: "stamp_parts",
        origin,
        parts: [...stamp.parts],
        color: localState.color,
        material: localState.material,
        layer: localState.activeLayer,
        rotationY: localState.partRotation[1] ?? 0,
      });
      if (res.changed) {
        playStampSound();
      }
    },

    removeCubes: (ids: string[]) => {
      const res = actions.dispatch({ type: "remove_cubes", ids });
      if (res.changed) {
        playEraseSound();
      }
    },

    updateCubes: (ids: string[], data: Partial<Cube>) => {
      actions.dispatch({ type: "update_cubes", ids, patch: data });
    },

    updateCubesColor: (ids: string[]) => {
      actions.updateCubes(ids, {
        color: localState.color,
        material: localState.material,
      });
      if (ids.length) {
        playPaintSound();
      }
    },

    floodFill: (start: Position) => {
      actions.dispatch({
        type: "flood_fill",
        start,
        color: localState.color,
        material: localState.material,
      });
    },

    extrudeFace: (start: Position, direction: Position) => {
      actions.dispatch({
        type: "extrude_face",
        start,
        direction,
      });
    },

    fillSphere: (center: Position, radius: number, hollow = false) => {
      actions.dispatch({
        type: "fill_sphere",
        center,
        radius,
        hollow,
        color: localState.color,
        material: localState.material,
        layer: localState.activeLayer,
      });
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

    setMaterial: (material: MaterialId) => {
      localState.material = material;
      if (localState.selected.length) {
        actions.updateCubes([...localState.selected], { material });
      }
    },

    setPartKind: (kind: string) => {
      localState.partKind = kind;
      provider.awareness.setLocalStateField("partKind", kind);
      if (localState.selected.length) {
        actions.updateCubes([...localState.selected], { kind });
      }
    },

    rotatePart: (axis: "x" | "y" | "z" = "y", delta = 1) => {
      const next = rotateQuarterTurn(localState.partRotation, axis, delta);
      localState.partRotation = next;
      provider.awareness.setLocalStateField("partRotation", [...next]);
      playRotateSound();
      if (localState.selected.length) {
        actions.updateCubes([...localState.selected], { rotation: [...next] });
      }
    },

    setStampId: (stampId: string) => {
      localState.activeStampId = stampId;
      provider.awareness.setLocalStateField("activeStampId", stampId);
    },

    toggleSound: () => {
      localState.soundEnabled = !localState.soundEnabled;
      setSoundEnabled(localState.soundEnabled);
    },

    resetPartRotation: () => {
      localState.partRotation = [...DEFAULT_ROTATION];
      provider.awareness.setLocalStateField("partRotation", [
        ...DEFAULT_ROTATION,
      ]);
      if (localState.selected.length) {
        actions.updateCubes([...localState.selected], {
          rotation: [...DEFAULT_ROTATION],
        });
      }
    },

    toggleSymmetry: (axis: keyof SymmetryAxes) => {
      localState.symmetry[axis] = !localState.symmetry[axis];
    },

    setUiMode: (uiMode: EditorUiMode) => {
      localState.uiMode = uiMode;
    },

    setTurntableMode: (enabled: boolean) => {
      localState.turntableMode = enabled;
    },

    recenterCamera: () => {
      localState.cameraAction = {
        seq: (localState.cameraAction?.seq ?? 0) + 1,
        type: "recenter",
      };
    },

    setCameraView: (view: CameraViewPreset) => {
      localState.cameraAction = {
        seq: (localState.cameraAction?.seq ?? 0) + 1,
        type: "view",
        view,
      };
    },

    orbitCameraYaw: (deltaYaw: number) => {
      localState.cameraAction = {
        seq: (localState.cameraAction?.seq ?? 0) + 1,
        type: "orbit_yaw",
        deltaYaw,
      };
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
          material: localState.material,
          kind: localState.partKind,
          rotation: [...localState.partRotation],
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
          material: localState.material,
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

    undo: () => {
      if (undoManager.undoStack.length) {
        undoManager.undo();
        playUndoSound();
      }
    },
    redo: () => {
      if (undoManager.redoStack.length) {
        undoManager.redo();
        playPlaceSound(2);
      }
    },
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
    flush,
    destroy: () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("pagehide", handlePageHide);
        window.removeEventListener("online", handleOnline);
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
      if (typeof provider.off === "function") {
        provider.off("sync", handleProviderSync);
      }
      ymap.unobserveDeep(syncFromYDoc);
      provider.destroy();
      undoManager.destroy();
      ydoc.destroy();
      void flush();
    },
  };
};

export type EditorStore = ReturnType<typeof createStore>;
export type EditorActions = EditorStore["actions"];
