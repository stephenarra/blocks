import * as Y from "yjs";
import { fromUint8Array, toUint8Array } from "js-base64";
import {
  applyCommand,
  type ApplyCommandOptions,
  type CommandResult,
} from "./commands";
import {
  type Assembly,
  type Command,
  createDefaultPart,
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  DEFAULT_LAYER_NAME,
  type Layer,
  type Part,
  SCENE_SCHEMA_VERSION,
  type SceneState,
} from "./schema";

export const YJS_ROOT_MAP = "scene";

const syncYNumberArray = (
  map: Y.Map<unknown>,
  key: string,
  values: readonly number[]
) => {
  const attached = map.doc !== null;
  if (attached) {
    const existing = map.get(key);
    if (existing instanceof Y.Array) {
      const cur = existing.toArray() as number[];
      const same =
        cur.length === values.length &&
        cur.every((v, idx) => v === values[idx]);
      if (!same) {
        existing.delete(0, existing.length);
        existing.insert(0, [...values]);
      }
      return;
    }
  }
  const arr = new Y.Array<number>();
  arr.insert(0, [...values]);
  map.set(key, arr);
};

const syncYPart = (partMap: Y.Map<unknown>, part: Part): Y.Map<unknown> => {
  const attached = partMap.doc !== null;
  syncYNumberArray(partMap, "position", part.position);
  partMap.set("color", part.color);
  partMap.set("layer", part.layer);
  partMap.set("kind", part.kind);
  partMap.set("material", part.material);
  syncYNumberArray(partMap, "rotation", part.rotation);
  if (part.scale) {
    syncYNumberArray(partMap, "scale", part.scale);
  } else if (attached) {
    partMap.delete("scale");
  }
  if (part.props && Object.keys(part.props).length > 0) {
    partMap.set("props", { ...part.props });
  } else if (attached) {
    partMap.delete("props");
  }
  return partMap;
};

const createYPart = (part: Part): Y.Map<unknown> =>
  syncYPart(new Y.Map<unknown>(), part);

const createYAssembly = (assembly: Assembly): Y.Map<unknown> => {
  const map = new Y.Map<unknown>();
  map.set("id", assembly.id);
  map.set("name", assembly.name);
  map.set("physicsMode", assembly.physicsMode);
  map.set("transform", {
    position: [...assembly.transform.position],
    quaternion: [...assembly.transform.quaternion],
    scale: assembly.transform.scale,
  });
  if (assembly.ownerId) {
    map.set("ownerId", assembly.ownerId);
  }
  if (assembly.tags && assembly.tags.length > 0) {
    map.set("tags", [...assembly.tags]);
  }
  const partsMap = new Y.Map<unknown>();
  for (const [partId, part] of Object.entries(assembly.parts)) {
    partsMap.set(partId, createYPart(part));
  }
  map.set("parts", partsMap);
  return map;
};

const createYLayer = (layer: Layer): Y.Map<unknown> => {
  const layerMap = new Y.Map<unknown>();
  layerMap.set("name", layer.name);
  layerMap.set("visible", layer.visible);
  return layerMap;
};

/**
 * Ensures the Y.Doc root map has initialized v2 `version`, `parts`, `assemblies`, `layers`, and `layerOrder`.
 */
const ensureYDocInitialized = (ydoc: Y.Doc) => {
  const root = ydoc.getMap<unknown>(YJS_ROOT_MAP);

  if (root.get("version") !== SCENE_SCHEMA_VERSION) {
    root.set("version", SCENE_SCHEMA_VERSION);
  }

  if (!root.has("bounds")) {
    const defaults = createDefaultSceneState();
    root.set("bounds", defaults.bounds);
  }

  let partsMap = root.get("parts") as Y.Map<unknown> | undefined;
  if (!(partsMap instanceof Y.Map)) {
    partsMap = new Y.Map<unknown>();
    root.set("parts", partsMap);
  }

  let assembliesMap = root.get("assemblies") as Y.Map<unknown> | undefined;
  if (!(assembliesMap instanceof Y.Map)) {
    assembliesMap = new Y.Map<unknown>();
    root.set("assemblies", assembliesMap);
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

  return { root, partsMap, assembliesMap, layersMap, layerOrder };
};

export const createEmptyYDoc = (): Y.Doc => {
  const ydoc = new Y.Doc();
  ensureYDocInitialized(ydoc);
  return ydoc;
};

export const encodeYDoc = (ydoc: Y.Doc): string =>
  fromUint8Array(Y.encodeStateAsUpdate(ydoc));

export const createEmptyEncodedDocument = (): string => {
  const ydoc = createEmptyYDoc();
  const encoded = encodeYDoc(ydoc);
  ydoc.destroy();
  return encoded;
};

export const decodeYDoc = (base64: string): Y.Doc => {
  if (!base64) {
    return createEmptyYDoc();
  }
  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, toUint8Array(base64));
  return ydoc;
};

const normalizePartsRecord = (
  rawParts: Record<string, Partial<Part>> | undefined
): Record<string, Part> => {
  if (!rawParts) return {};
  const result: Record<string, Part> = {};
  for (const [id, part] of Object.entries(rawParts)) {
    if (!part || !Array.isArray(part.position) || !part.color || !part.layer) {
      continue;
    }
    result[id] = createDefaultPart({
      position: part.position,
      color: part.color,
      layer: part.layer,
      kind: part.kind,
      material: part.material,
      rotation: part.rotation,
      scale: part.scale,
      props: part.props,
    });
  }
  return result;
};

/**
 * Extracts a normalized plain v2 SceneState snapshot from a Y.Doc.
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

  const bounds =
    raw.bounds === null
      ? null
      : raw.bounds &&
          Array.isArray(raw.bounds.min) &&
          Array.isArray(raw.bounds.max)
        ? {
            min: [
              raw.bounds.min[0],
              raw.bounds.min[1],
              raw.bounds.min[2],
            ] as [number, number, number],
            max: [
              raw.bounds.max[0],
              raw.bounds.max[1],
              raw.bounds.max[2],
            ] as [number, number, number],
          }
        : defaults.bounds;

  return {
    version: SCENE_SCHEMA_VERSION,
    bounds,
    parts: normalizePartsRecord(raw.parts),
    assemblies: raw.assemblies ?? {},
    layers,
    layerOrder,
  };
};

export const decodeSceneState = (base64: string): SceneState => {
  const ydoc = decodeYDoc(base64);
  const state = readSceneStateFromYDoc(ydoc);
  ydoc.destroy();
  return state;
};

export const encodeSceneState = (state: SceneState): string => {
  const ydoc = new Y.Doc();
  const root = ydoc.getMap<unknown>(YJS_ROOT_MAP);

  root.set("version", SCENE_SCHEMA_VERSION);
  root.set(
    "bounds",
    state.bounds
      ? { min: [...state.bounds.min], max: [...state.bounds.max] }
      : null
  );

  const partsMap = new Y.Map<unknown>();
  for (const [id, part] of Object.entries(state.parts)) {
    partsMap.set(id, createYPart(part));
  }

  const assembliesMap = new Y.Map<unknown>();
  for (const [id, assembly] of Object.entries(state.assemblies)) {
    assembliesMap.set(id, createYAssembly(assembly));
  }

  const layersMap = new Y.Map<unknown>();
  for (const [id, layer] of Object.entries(state.layers)) {
    layersMap.set(id, createYLayer(layer));
  }

  const layerOrder = new Y.Array<string>();
  layerOrder.insert(0, [...state.layerOrder]);

  root.set("parts", partsMap);
  root.set("assemblies", assembliesMap);
  root.set("layers", layersMap);
  root.set("layerOrder", layerOrder);

  const encoded = encodeYDoc(ydoc);
  ydoc.destroy();
  return encoded;
};

/**
 * Applies any @blocks/core Command directly to a Y.Doc inside a single atomic transaction.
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
    const { root, partsMap, assembliesMap, layersMap, layerOrder } =
      ensureYDocInitialized(ydoc);

    if (command.type === "set_world_bounds") {
      root.set(
        "bounds",
        state.bounds
          ? { min: [...state.bounds.min], max: [...state.bounds.max] }
          : null
      );
      return;
    }

    if (command.type === "reset_scene") {
      for (const key of Array.from(partsMap.keys())) {
        partsMap.delete(key);
      }
      for (const key of Array.from(assembliesMap.keys())) {
        assembliesMap.delete(key);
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

    for (const id of result.createdPartIds) {
      const part = state.parts[id];
      if (part) {
        partsMap.set(id, createYPart(part));
      }
    }

    for (const id of result.updatedPartIds) {
      const part = state.parts[id];
      if (!part) continue;
      const existing = partsMap.get(id);
      if (existing instanceof Y.Map) {
        syncYPart(existing, part);
      } else {
        partsMap.set(id, createYPart(part));
      }
    }

    for (const id of result.removedPartIds) {
      partsMap.delete(id);
    }

    if (result.createdAssemblyId) {
      const assembly = state.assemblies[result.createdAssemblyId];
      if (assembly) {
        assembliesMap.set(result.createdAssemblyId, createYAssembly(assembly));
      }
    }

    if (result.updatedAssemblyId) {
      const assembly = state.assemblies[result.updatedAssemblyId];
      if (assembly) {
        assembliesMap.set(result.updatedAssemblyId, createYAssembly(assembly));
      }
    }

    if (result.removedAssemblyId) {
      assembliesMap.delete(result.removedAssemblyId);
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
