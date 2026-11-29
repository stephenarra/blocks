import * as Y from "yjs";
import { fromUint8Array, toUint8Array } from "js-base64";
import {
  applyCommand,
  type ApplyCommandOptions,
  type CommandResult,
} from "./commands";
import {
  type Command,
  createDefaultSceneState,
  type Cube,
  DEFAULT_LAYER_ID,
  DEFAULT_LAYER_NAME,
  type Layer,
  type SceneState,
} from "./schema";

export const YJS_ROOT_MAP = "cubes";

const createYCube = (cube: Cube): Y.Map<unknown> => {
  const cubeMap = new Y.Map<unknown>();
  const posArray = new Y.Array<number>();
  posArray.insert(0, [...cube.position]);
  cubeMap.set("position", posArray);
  cubeMap.set("color", cube.color);
  cubeMap.set("layer", cube.layer);
  if (cube.material) {
    cubeMap.set("material", cube.material);
  }
  if (cube.kind && cube.kind !== "cube") {
    cubeMap.set("kind", cube.kind);
  }
  if (cube.rotation) {
    const rotArray = new Y.Array<number>();
    rotArray.insert(0, [...cube.rotation]);
    cubeMap.set("rotation", rotArray);
  }
  if (cube.props && Object.keys(cube.props).length > 0) {
    cubeMap.set("props", { ...cube.props });
  }
  return cubeMap;
};

const createYLayer = (layer: Layer): Y.Map<unknown> => {
  const layerMap = new Y.Map<unknown>();
  layerMap.set("name", layer.name);
  layerMap.set("visible", layer.visible);
  return layerMap;
};

/**
 * Ensures the Y.Doc root map has initialized `cubes`, `layers`, and `layerOrder` structures.
 */
const ensureYDocInitialized = (ydoc: Y.Doc) => {
  const root = ydoc.getMap<unknown>(YJS_ROOT_MAP);

  let cubesMap = root.get("cubes") as Y.Map<unknown> | undefined;
  if (!(cubesMap instanceof Y.Map)) {
    cubesMap = new Y.Map<unknown>();
    root.set("cubes", cubesMap);
  }

  let layersMap = root.get("layers") as Y.Map<unknown> | undefined;
  if (!(layersMap instanceof Y.Map)) {
    layersMap = new Y.Map<unknown>();
    layersMap.set(
      DEFAULT_LAYER_ID,
      createYLayer({ name: DEFAULT_LAYER_NAME, visible: true })
    );
    root.set("layers", layersMap);
  }

  let layerOrder = root.get("layerOrder") as Y.Array<string> | undefined;
  if (!(layerOrder instanceof Y.Array)) {
    layerOrder = new Y.Array<string>();
    layerOrder.insert(0, [DEFAULT_LAYER_ID]);
    root.set("layerOrder", layerOrder);
  }

  return { root, cubesMap, layersMap, layerOrder };
};

/**
 * Creates a fresh Y.Doc initialized with the canonical Blocks document structure.
 */
export const createEmptyYDoc = (): Y.Doc => {
  const ydoc = new Y.Doc();
  ensureYDocInitialized(ydoc);
  return ydoc;
};

/**
 * Encodes a Y.Doc into the base64 update format persisted in Postgres.
 */
export const encodeYDoc = (ydoc: Y.Doc): string =>
  fromUint8Array(Y.encodeStateAsUpdate(ydoc));

/**
 * Creates a fresh empty base64-encoded Blocks document.
 */
export const createEmptyEncodedDocument = (): string => {
  const ydoc = createEmptyYDoc();
  const encoded = encodeYDoc(ydoc);
  ydoc.destroy();
  return encoded;
};

/**
 * Decodes a base64 Yjs update string into a Y.Doc.
 */
export const decodeYDoc = (base64: string): Y.Doc => {
  if (!base64) {
    return createEmptyYDoc();
  }
  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, toUint8Array(base64));
  return ydoc;
};

/**
 * Extracts a normalized plain SceneState snapshot from a Y.Doc.
 */
export const readSceneStateFromYDoc = (ydoc: Y.Doc): SceneState => {
  const raw = ydoc.getMap(YJS_ROOT_MAP).toJSON() as Partial<SceneState>;
  const defaults = createDefaultSceneState();

  const layers =
    raw.layers && Object.keys(raw.layers).length > 0
      ? raw.layers
      : defaults.layers;
  const layerOrder =
    Array.isArray(raw.layerOrder) && raw.layerOrder.length > 0
      ? raw.layerOrder
      : Object.keys(layers);
  const cubes = raw.cubes ?? {};

  return {
    cubes,
    layers,
    layerOrder,
  };
};

/**
 * Decodes a base64 persisted model string directly into a plain SceneState.
 */
export const decodeSceneState = (base64: string): SceneState => {
  const ydoc = decodeYDoc(base64);
  const state = readSceneStateFromYDoc(ydoc);
  ydoc.destroy();
  return state;
};

/**
 * Encodes a plain SceneState into a base64 Yjs document update.
 */
export const encodeSceneState = (state: SceneState): string => {
  const ydoc = new Y.Doc();
  const root = ydoc.getMap<unknown>(YJS_ROOT_MAP);

  const cubesMap = new Y.Map<unknown>();
  for (const [id, cube] of Object.entries(state.cubes)) {
    cubesMap.set(id, createYCube(cube));
  }

  const layersMap = new Y.Map<unknown>();
  for (const [id, layer] of Object.entries(state.layers)) {
    layersMap.set(id, createYLayer(layer));
  }

  const layerOrder = new Y.Array<string>();
  layerOrder.insert(0, [...state.layerOrder]);

  root.set("cubes", cubesMap);
  root.set("layers", layersMap);
  root.set("layerOrder", layerOrder);

  const encoded = encodeYDoc(ydoc);
  ydoc.destroy();
  return encoded;
};

/**
 * Applies any @blocks/core Command directly to a Y.Doc inside a single atomic transaction.
 * Works identically in browsers, Node, Cloudflare Durable Objects, and AI agents.
 */
export const applyCommandToYDoc = (
  ydoc: Y.Doc,
  command: Command,
  options: ApplyCommandOptions & { origin?: unknown } = {}
): CommandResult => {
  const state = readSceneStateFromYDoc(ydoc);
  const result = applyCommand(state, command, options);
  if (!result.changed) {
    return result;
  }

  ydoc.transact(() => {
    const { cubesMap, layersMap, layerOrder } = ensureYDocInitialized(ydoc);

    if (command.type === "reset_scene") {
      for (const key of Array.from(cubesMap.keys())) {
        cubesMap.delete(key);
      }
      for (const key of Array.from(layersMap.keys())) {
        layersMap.delete(key);
      }
      for (const [id, layer] of Object.entries(state.layers)) {
        layersMap.set(id, createYLayer(layer));
      }
      if (layerOrder.length > 0) {
        layerOrder.delete(0, layerOrder.length);
      }
      layerOrder.insert(0, [...state.layerOrder]);
      return;
    }

    for (const id of result.createdCubeIds) {
      const cube = state.cubes[id];
      if (cube) {
        cubesMap.set(id, createYCube(cube));
      }
    }

    for (const id of result.updatedCubeIds) {
      const cube = state.cubes[id];
      if (!cube) continue;
      const existing = cubesMap.get(id);
      if (existing instanceof Y.Map) {
        existing.set("color", cube.color);
        existing.set("layer", cube.layer);
        if (cube.material) {
          existing.set("material", cube.material);
        } else {
          existing.delete("material");
        }
        if (cube.kind && cube.kind !== "cube") {
          existing.set("kind", cube.kind);
        } else {
          existing.delete("kind");
        }
        if (cube.rotation) {
          const rot = existing.get("rotation");
          if (rot instanceof Y.Array) {
            const currentRot = rot.toArray() as number[];
            if (
              currentRot[0] !== cube.rotation[0] ||
              currentRot[1] !== cube.rotation[1] ||
              currentRot[2] !== cube.rotation[2]
            ) {
              rot.delete(0, rot.length);
              rot.insert(0, [...cube.rotation]);
            }
          } else {
            const rotArray = new Y.Array<number>();
            rotArray.insert(0, [...cube.rotation]);
            existing.set("rotation", rotArray);
          }
        } else {
          existing.delete("rotation");
        }
        if (cube.props && Object.keys(cube.props).length > 0) {
          existing.set("props", { ...cube.props });
        } else {
          existing.delete("props");
        }
        const pos = existing.get("position");
        if (pos instanceof Y.Array) {
          const currentPos = pos.toArray() as number[];
          if (
            currentPos[0] !== cube.position[0] ||
            currentPos[1] !== cube.position[1] ||
            currentPos[2] !== cube.position[2]
          ) {
            pos.delete(0, pos.length);
            pos.insert(0, [...cube.position]);
          }
        }
      } else {
        cubesMap.set(id, createYCube(cube));
      }
    }

    for (const id of result.removedCubeIds) {
      cubesMap.delete(id);
    }

    if (result.createdLayerId) {
      const layer = state.layers[result.createdLayerId];
      if (layer) {
        layersMap.set(result.createdLayerId, createYLayer(layer));
      }
    }

    if (command.type === "update_layer") {
      const layer = state.layers[command.id];
      if (layer) {
        const existing = layersMap.get(command.id);
        if (existing instanceof Y.Map) {
          existing.set("name", layer.name);
          existing.set("visible", layer.visible);
        } else {
          layersMap.set(command.id, createYLayer(layer));
        }
      }
    }

    if (result.removedLayerId) {
      layersMap.delete(result.removedLayerId);
    }

    if (
      result.createdLayerId ||
      result.removedLayerId ||
      command.type === "reorder_layers"
    ) {
      const currentOrder = layerOrder.toArray();
      const changed =
        currentOrder.length !== state.layerOrder.length ||
        currentOrder.some((id, idx) => id !== state.layerOrder[idx]);
      if (changed) {
        if (layerOrder.length > 0) {
          layerOrder.delete(0, layerOrder.length);
        }
        layerOrder.insert(0, [...state.layerOrder]);
      }
    }
  }, options.origin ?? "local");

  return result;
};
