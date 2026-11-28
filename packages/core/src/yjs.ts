import * as Y from "yjs";
import { fromUint8Array, toUint8Array } from "js-base64";
import {
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  DEFAULT_LAYER_NAME,
  SceneState,
} from "./schema";

export const YJS_ROOT_MAP = "cubes";

/**
 * Creates a fresh Y.Doc initialized with the canonical Blocks document structure.
 */
export const createEmptyYDoc = (): Y.Doc => {
  const ydoc = new Y.Doc();
  const root = ydoc.getMap(YJS_ROOT_MAP);

  const layersMap = new Y.Map();
  const defaultLayer = new Y.Map();
  defaultLayer.set("name", DEFAULT_LAYER_NAME);
  defaultLayer.set("visible", true);
  layersMap.set(DEFAULT_LAYER_ID, defaultLayer);

  const layerOrder = new Y.Array<string>();
  layerOrder.insert(0, [DEFAULT_LAYER_ID]);

  root.set("cubes", new Y.Map());
  root.set("layers", layersMap);
  root.set("layerOrder", layerOrder);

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
  const root = ydoc.getMap(YJS_ROOT_MAP);

  const cubesMap = new Y.Map();
  for (const [id, cube] of Object.entries(state.cubes)) {
    const cubeMap = new Y.Map();
    const posArray = new Y.Array<number>();
    posArray.insert(0, [...cube.position]);
    cubeMap.set("position", posArray);
    cubeMap.set("color", cube.color);
    cubeMap.set("layer", cube.layer);
    cubesMap.set(id, cubeMap);
  }

  const layersMap = new Y.Map();
  for (const [id, layer] of Object.entries(state.layers)) {
    const layerMap = new Y.Map();
    layerMap.set("name", layer.name);
    layerMap.set("visible", layer.visible);
    layersMap.set(id, layerMap);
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
