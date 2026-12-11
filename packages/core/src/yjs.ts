import * as Y from "yjs";
import { fromUint8Array, toUint8Array } from "js-base64";
import {
  applyCommand,
  type ApplyCommandOptions,
  type CommandResult,
} from "./commands";
import {
  buildSpatialIndex,
  indexAddPart,
  indexMovePart,
  indexRemovePart,
  type SpatialIndex,
} from "./spatial";
import {
  EnvironmentFieldSchema,
  type EnvironmentField,
} from "./environment";
import {
  type Assembly,
  type CameraBookmark,
  type Command,
  createDefaultPart,
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  DEFAULT_LAYER_NAME,
  DEFAULT_WORKSPACE_MODE,
  type Layer,
  type Part,
  SCENE_SCHEMA_VERSION,
  type SceneState,
  type Wire,
  WORKSPACE_MODES,
  type WorkspaceMode,
} from "./schema";

const normalizeEnvironmentField = (
  raw: unknown
): EnvironmentField | null | undefined => {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const parsed = EnvironmentFieldSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
};

const normalizeWorkspaceMode = (raw: unknown): WorkspaceMode =>
  typeof raw === "string" &&
  (WORKSPACE_MODES as readonly string[]).includes(raw)
    ? (raw as WorkspaceMode)
    : DEFAULT_WORKSPACE_MODE;

const normalizeHeroCamera = (raw: unknown): CameraBookmark | null | undefined => {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const candidate = raw as Partial<{
    position: number[];
    target: number[];
  }>;
  if (
    Array.isArray(candidate.position) &&
    candidate.position.length === 3 &&
    Array.isArray(candidate.target) &&
    candidate.target.length === 3
  ) {
    return {
      position: [
        Number(candidate.position[0]) || 0,
        Number(candidate.position[1]) || 0,
        Number(candidate.position[2]) || 0,
      ],
      target: [
        Number(candidate.target[0]) || 0,
        Number(candidate.target[1]) || 0,
        Number(candidate.target[2]) || 0,
      ],
    };
  }
  return undefined;
};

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
  if (part.label) {
    partMap.set("label", part.label);
  } else if (attached) {
    partMap.delete("label");
  }
  if (part.studs) {
    partMap.set("studs", true);
  } else if (attached) {
    partMap.delete("studs");
  }
  if (part.decal) {
    partMap.set("decal", part.decal);
  } else if (attached) {
    partMap.delete("decal");
  }
  if (part.behaviors && part.behaviors.length > 0) {
    partMap.set(
      "behaviors",
      part.behaviors.map((b) => ({
        ...b,
        ...(b.config ? { config: { ...b.config } } : {}),
      }))
    );
  } else if (attached) {
    partMap.delete("behaviors");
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
  if (assembly.behaviors && assembly.behaviors.length > 0) {
    map.set(
      "behaviors",
      assembly.behaviors.map((b) => ({
        ...b,
        ...(b.config ? { config: { ...b.config } } : {}),
      }))
    );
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

  if (!root.has("workspaceMode")) {
    root.set("workspaceMode", DEFAULT_WORKSPACE_MODE);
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

  let wiresMap = root.get("wires") as Y.Map<unknown> | undefined;
  if (!(wiresMap instanceof Y.Map)) {
    wiresMap = new Y.Map<unknown>();
    root.set("wires", wiresMap);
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

  return { root, partsMap, assembliesMap, wiresMap, layersMap, layerOrder };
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

const readPartFromRaw = (raw: unknown): Part | null => {
  const part = (
    raw instanceof Y.Map ? raw.toJSON() : raw
  ) as Partial<Part> | undefined;
  if (!part || !Array.isArray(part.position) || !part.color || !part.layer) {
    return null;
  }
  return createDefaultPart({
    position: part.position,
    color: part.color,
    layer: part.layer,
    kind: part.kind,
    material: part.material,
    rotation: part.rotation,
    scale: part.scale,
    label: part.label,
    studs: part.studs,
    decal: part.decal,
    behaviors: part.behaviors,
    props: part.props,
  });
};

const normalizeBounds = (
  rawBounds: unknown,
  fallback: SceneState["bounds"]
): SceneState["bounds"] => {
  if (rawBounds === null) return null;
  const candidate = rawBounds as Partial<{
    min: number[];
    max: number[];
  }> | null;
  if (
    candidate &&
    Array.isArray(candidate.min) &&
    Array.isArray(candidate.max) &&
    candidate.min.length === 3 &&
    candidate.max.length === 3
  ) {
    return {
      min: [candidate.min[0]!, candidate.min[1]!, candidate.min[2]!],
      max: [candidate.max[0]!, candidate.max[1]!, candidate.max[2]!],
    };
  }
  return fallback;
};

const normalizePartsRecord = (
  rawParts: Record<string, Partial<Part>> | undefined
): Record<string, Part> => {
  if (!rawParts) return {};
  const result: Record<string, Part> = {};
  for (const [id, rawPart] of Object.entries(rawParts)) {
    const normalized = readPartFromRaw(rawPart);
    if (normalized) {
      result[id] = normalized;
    }
  }
  return result;
};

export interface YjsDeltaResult {
  fullSync: boolean;
  dirtyPartIds: string[];
  layersChanged: boolean;
  assembliesChanged: boolean;
  boundsChanged: boolean;
}

/**
 * Applies Y.Map deep observation events incrementally to an existing SceneState
 * and SpatialIndex in O(Δ) time, avoiding full-document `toJSON()` rebuilds on
 * every part placement, paint, or erase.
 */
export const applyYjsEventsToSceneState = (
  ydoc: Y.Doc,
  events: ReadonlyArray<Y.YEvent<Y.AbstractType<unknown>>>,
  targetState: SceneState,
  spatialIndex: SpatialIndex
): YjsDeltaResult => {
  const root = ydoc.getMap<unknown>(YJS_ROOT_MAP);
  const partsMap = root.get("parts") as Y.Map<unknown> | undefined;

  let needsFullSync = false;
  let layersChanged = false;
  let assembliesChanged = false;
  let wiresChanged = false;
  let boundsChanged = false;
  const dirtyPartIds = new Set<string>();

  for (const event of events) {
    const path = event.path;

    if (path.length === 0) {
      // Root map mutation
      const changedKeys = event.changes?.keys;
      if (!changedKeys) {
        needsFullSync = true;
        break;
      }
      for (const key of changedKeys.keys()) {
        if (key === "bounds") {
          boundsChanged = true;
        } else if (key === "workspaceMode") {
          targetState.workspaceMode = normalizeWorkspaceMode(
            root.get("workspaceMode")
          );
        } else if (key === "environmentId") {
          const envVal = root.get("environmentId");
          targetState.environmentId =
            typeof envVal === "string" && envVal.length > 0 ? envVal : undefined;
        } else if (key === "environmentField") {
          targetState.environmentField = normalizeEnvironmentField(
            root.get("environmentField")
          );
        } else if (key === "heroCamera") {
          targetState.heroCamera = normalizeHeroCamera(root.get("heroCamera"));
        } else if (key === "version") {
          targetState.version = SCENE_SCHEMA_VERSION;
        } else {
          // Replacing parts, layers, layerOrder, or assemblies wholesale -> full sync
          needsFullSync = true;
          break;
        }
      }
      if (needsFullSync) break;
      continue;
    }

    const section = path[0];
    if (section === "parts") {
      if (path.length === 1 && event.changes?.keys) {
        for (const [partId, change] of event.changes.keys.entries()) {
          dirtyPartIds.add(partId);
          const prev = targetState.parts[partId];
          if (change.action === "delete") {
            if (prev) {
              indexRemovePart(spatialIndex, partId, prev.position);
              delete targetState.parts[partId];
            }
          } else {
            const nextPart = readPartFromRaw(partsMap?.get(partId));
            if (nextPart) {
              if (prev) {
                indexMovePart(spatialIndex, partId, prev.position, nextPart.position);
              } else {
                indexAddPart(spatialIndex, partId, nextPart.position);
              }
              targetState.parts[partId] = nextPart;
            } else if (prev) {
              indexRemovePart(spatialIndex, partId, prev.position);
              delete targetState.parts[partId];
            }
          }
        }
      } else if (path.length >= 2) {
        const partId = String(path[1]);
        dirtyPartIds.add(partId);
        const prev = targetState.parts[partId];
        const nextPart = readPartFromRaw(partsMap?.get(partId));
        if (nextPart) {
          if (prev) {
            indexMovePart(spatialIndex, partId, prev.position, nextPart.position);
          } else {
            indexAddPart(spatialIndex, partId, nextPart.position);
          }
          targetState.parts[partId] = nextPart;
        } else if (prev) {
          indexRemovePart(spatialIndex, partId, prev.position);
          delete targetState.parts[partId];
        }
      }
    } else if (section === "layers" || section === "layerOrder") {
      layersChanged = true;
    } else if (section === "assemblies") {
      assembliesChanged = true;
    } else if (section === "wires") {
      wiresChanged = true;
    } else if (section === "bounds") {
      boundsChanged = true;
    }
  }

  if (needsFullSync) {
    const next = readSceneStateFromYDoc(ydoc);
    targetState.version = next.version;
    targetState.workspaceMode = next.workspaceMode;
    targetState.bounds = next.bounds;
    targetState.parts = next.parts;
    targetState.assemblies = next.assemblies;
    targetState.wires = next.wires ?? {};
    targetState.layers = next.layers;
    targetState.layerOrder = next.layerOrder;
    spatialIndex.clear();
    for (const [k, ids] of buildSpatialIndex(next.parts).entries()) {
      spatialIndex.set(k, ids);
    }
    return {
      fullSync: true,
      dirtyPartIds: Object.keys(next.parts),
      layersChanged: true,
      assembliesChanged: true,
      boundsChanged: true,
    };
  }

  if (boundsChanged) {
    const defaults = createDefaultSceneState();
    targetState.bounds = normalizeBounds(root.get("bounds"), defaults.bounds);
  }

  if (layersChanged) {
    const defaults = createDefaultSceneState();
    const layersMap = root.get("layers") as Y.Map<unknown> | undefined;
    const rawLayers = (
      layersMap instanceof Y.Map ? layersMap.toJSON() : undefined
    ) as Record<string, Layer> | undefined;
    const layers =
      rawLayers && Object.keys(rawLayers).length > 0
        ? rawLayers
        : defaults.layers;
    const layerOrderArr = root.get("layerOrder") as Y.Array<string> | undefined;
    const rawOrder =
      layerOrderArr instanceof Y.Array ? layerOrderArr.toArray() : undefined;
    targetState.layers = layers;
    targetState.layerOrder =
      rawOrder && rawOrder.length > 0 ? rawOrder : Object.keys(layers);
  }

  if (assembliesChanged) {
    const assembliesMap = root.get("assemblies") as Y.Map<unknown> | undefined;
    targetState.assemblies = (
      assembliesMap instanceof Y.Map ? assembliesMap.toJSON() : {}
    ) as Record<string, Assembly>;
  }

  if (wiresChanged) {
    const wiresMap = root.get("wires") as Y.Map<unknown> | undefined;
    targetState.wires = (
      wiresMap instanceof Y.Map ? wiresMap.toJSON() : {}
    ) as Record<string, Wire>;
  }

  return {
    fullSync: false,
    dirtyPartIds: Array.from(dirtyPartIds),
    layersChanged,
    assembliesChanged,
    boundsChanged,
  };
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

  const environmentId =
    typeof raw.environmentId === "string" && raw.environmentId.length > 0
      ? raw.environmentId
      : undefined;
  const environmentField = normalizeEnvironmentField(raw.environmentField);
  const heroCamera = normalizeHeroCamera(raw.heroCamera);

  return {
    version: SCENE_SCHEMA_VERSION,
    workspaceMode: normalizeWorkspaceMode(raw.workspaceMode),
    ...(environmentId ? { environmentId } : {}),
    ...(environmentField !== undefined ? { environmentField } : {}),
    ...(heroCamera !== undefined ? { heroCamera } : {}),
    bounds,
    parts: normalizePartsRecord(raw.parts),
    assemblies: raw.assemblies ?? {},
    wires: raw.wires ?? {},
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
    "workspaceMode",
    normalizeWorkspaceMode(state.workspaceMode)
  );
  if (state.environmentId) {
    root.set("environmentId", state.environmentId);
  }
  if (state.environmentField !== undefined) {
    root.set(
      "environmentField",
      state.environmentField ? JSON.parse(JSON.stringify(state.environmentField)) : null
    );
  }
  if (state.heroCamera !== undefined) {
    root.set(
      "heroCamera",
      state.heroCamera
        ? {
            position: [...state.heroCamera.position],
            target: [...state.heroCamera.target],
          }
        : null
    );
  }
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

  const wiresMap = new Y.Map<unknown>();
  for (const [id, wire] of Object.entries(state.wires ?? {})) {
    wiresMap.set(id, { ...wire });
  }

  const layersMap = new Y.Map<unknown>();
  for (const [id, layer] of Object.entries(state.layers)) {
    layersMap.set(id, createYLayer(layer));
  }

  const layerOrder = new Y.Array<string>();
  layerOrder.insert(0, [...state.layerOrder]);

  root.set("parts", partsMap);
  root.set("assemblies", assembliesMap);
  root.set("wires", wiresMap);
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
    const { root, partsMap, assembliesMap, wiresMap, layersMap, layerOrder } =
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

    if (command.type === "set_workspace_mode") {
      root.set("workspaceMode", normalizeWorkspaceMode(state.workspaceMode));
      return;
    }

    if (command.type === "set_environment") {
      if (state.environmentId) {
        root.set("environmentId", state.environmentId);
      }
      return;
    }

    if (command.type === "set_environment_field") {
      root.set(
        "environmentField",
        state.environmentField
          ? JSON.parse(JSON.stringify(state.environmentField))
          : null
      );
      return;
    }

    if (command.type === "set_hero_camera") {
      root.set(
        "heroCamera",
        state.heroCamera
          ? {
              position: [...state.heroCamera.position],
              target: [...state.heroCamera.target],
            }
          : null
      );
      return;
    }

    if (command.type === "restore_scene") {
      root.set("workspaceMode", normalizeWorkspaceMode(state.workspaceMode));
      root.set(
        "bounds",
        state.bounds
          ? { min: [...state.bounds.min], max: [...state.bounds.max] }
          : null
      );
      for (const key of Array.from(partsMap.keys())) {
        partsMap.delete(key);
      }
      for (const [id, part] of Object.entries(state.parts)) {
        partsMap.set(id, createYPart(part));
      }
      for (const key of Array.from(assembliesMap.keys())) {
        assembliesMap.delete(key);
      }
      for (const [id, assembly] of Object.entries(state.assemblies)) {
        assembliesMap.set(id, createYAssembly(assembly));
      }
      for (const key of Array.from(wiresMap.keys())) {
        wiresMap.delete(key);
      }
      for (const [id, wire] of Object.entries(state.wires ?? {})) {
        wiresMap.set(id, { ...wire });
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

    if (command.type === "reset_scene") {
      for (const key of Array.from(partsMap.keys())) {
        partsMap.delete(key);
      }
      for (const key of Array.from(assembliesMap.keys())) {
        assembliesMap.delete(key);
      }
      for (const key of Array.from(wiresMap.keys())) {
        wiresMap.delete(key);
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

    for (const id of result.createdWireIds ?? []) {
      const wire = state.wires?.[id];
      if (wire) {
        wiresMap.set(id, { ...wire });
      }
    }

    for (const id of result.updatedWireIds ?? []) {
      const wire = state.wires?.[id];
      if (wire) {
        wiresMap.set(id, { ...wire });
      }
    }

    for (const id of result.removedWireIds ?? []) {
      wiresMap.delete(id);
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

export interface BatchCommandResult {
  appliedCount: number;
  changed: boolean;
  createdPartIds: string[];
  updatedPartIds: string[];
  removedPartIds: string[];
  createdWireIds: string[];
  updatedWireIds: string[];
  removedWireIds: string[];
  createdAssemblyIds: string[];
  updatedAssemblyIds: string[];
  removedAssemblyIds: string[];
  createdLayerIds: string[];
  removedLayerIds: string[];
}

/**
 * Applies multiple @blocks/core Commands sequentially to a single SceneState snapshot
 * and commits the resulting diff to a Y.Doc inside one atomic transaction.
 */
export const applyCommandsToYDoc = (
  ydoc: Y.Doc,
  commands: readonly Command[],
  options: ApplyCommandOptions & { origin?: unknown } = {}
): BatchCommandResult => {
  const batchResult: BatchCommandResult = {
    appliedCount: 0,
    changed: false,
    createdPartIds: [],
    updatedPartIds: [],
    removedPartIds: [],
    createdWireIds: [],
    updatedWireIds: [],
    removedWireIds: [],
    createdAssemblyIds: [],
    updatedAssemblyIds: [],
    removedAssemblyIds: [],
    createdLayerIds: [],
    removedLayerIds: [],
  };

  if (commands.length === 0) {
    return batchResult;
  }

  const state = readSceneStateFromYDoc(ydoc);
  let fullRewrite = false;
  let boundsChanged = false;
  let workspaceModeChanged = false;
  let environmentChanged = false;
  let environmentFieldChanged = false;
  let heroCameraChanged = false;
  let layerOrderChanged = false;

  const touchedPartIds = new Set<string>();
  const touchedWireIds = new Set<string>();
  const touchedAssemblyIds = new Set<string>();
  const touchedLayerIds = new Set<string>();

  for (const command of commands) {
    const result = applyCommand(state, command, {
      generateId: options.generateId,
    });
    if (!result.changed) {
      continue;
    }

    batchResult.appliedCount += 1;
    batchResult.changed = true;

    for (const id of result.createdPartIds) {
      batchResult.createdPartIds.push(id);
      touchedPartIds.add(id);
    }
    for (const id of result.updatedPartIds) {
      batchResult.updatedPartIds.push(id);
      touchedPartIds.add(id);
    }
    for (const id of result.removedPartIds) {
      batchResult.removedPartIds.push(id);
      touchedPartIds.add(id);
    }
    for (const id of result.createdWireIds ?? []) {
      batchResult.createdWireIds.push(id);
      touchedWireIds.add(id);
    }
    for (const id of result.updatedWireIds ?? []) {
      batchResult.updatedWireIds.push(id);
      touchedWireIds.add(id);
    }
    for (const id of result.removedWireIds ?? []) {
      batchResult.removedWireIds.push(id);
      touchedWireIds.add(id);
    }
    if (result.createdAssemblyId) {
      batchResult.createdAssemblyIds.push(result.createdAssemblyId);
      touchedAssemblyIds.add(result.createdAssemblyId);
    }
    if (result.updatedAssemblyId) {
      batchResult.updatedAssemblyIds.push(result.updatedAssemblyId);
      touchedAssemblyIds.add(result.updatedAssemblyId);
    }
    if (result.removedAssemblyId) {
      batchResult.removedAssemblyIds.push(result.removedAssemblyId);
      touchedAssemblyIds.add(result.removedAssemblyId);
    }
    if (result.createdLayerId) {
      batchResult.createdLayerIds.push(result.createdLayerId);
      touchedLayerIds.add(result.createdLayerId);
      layerOrderChanged = true;
    }
    if (result.removedLayerId) {
      batchResult.removedLayerIds.push(result.removedLayerId);
      touchedLayerIds.add(result.removedLayerId);
      layerOrderChanged = true;
    }

    switch (command.type) {
      case "update_layer":
        touchedLayerIds.add(command.id);
        break;
      case "reorder_layers":
        layerOrderChanged = true;
        break;
      case "set_world_bounds":
        boundsChanged = true;
        break;
      case "set_workspace_mode":
        workspaceModeChanged = true;
        break;
      case "set_environment":
        environmentChanged = true;
        break;
      case "set_environment_field":
        environmentFieldChanged = true;
        break;
      case "set_hero_camera":
        heroCameraChanged = true;
        break;
      case "restore_scene":
      case "reset_scene":
        fullRewrite = true;
        break;
    }
  }

  if (!batchResult.changed) {
    return batchResult;
  }

  ydoc.transact(() => {
    const { root, partsMap, assembliesMap, wiresMap, layersMap, layerOrder } =
      ensureYDocInitialized(ydoc);

    if (fullRewrite) {
      root.set("workspaceMode", normalizeWorkspaceMode(state.workspaceMode));
      root.set(
        "bounds",
        state.bounds
          ? { min: [...state.bounds.min], max: [...state.bounds.max] }
          : null
      );
      if (state.environmentId) {
        root.set("environmentId", state.environmentId);
      } else {
        root.delete("environmentId");
      }
      if (state.environmentField !== undefined) {
        root.set(
          "environmentField",
          state.environmentField
            ? JSON.parse(JSON.stringify(state.environmentField))
            : null
        );
      } else {
        root.delete("environmentField");
      }
      if (state.heroCamera !== undefined) {
        root.set(
          "heroCamera",
          state.heroCamera
            ? {
                position: [...state.heroCamera.position],
                target: [...state.heroCamera.target],
              }
            : null
        );
      } else {
        root.delete("heroCamera");
      }

      for (const key of Array.from(partsMap.keys())) {
        partsMap.delete(key);
      }
      for (const [id, part] of Object.entries(state.parts)) {
        partsMap.set(id, createYPart(part));
      }
      for (const key of Array.from(assembliesMap.keys())) {
        assembliesMap.delete(key);
      }
      for (const [id, assembly] of Object.entries(state.assemblies)) {
        assembliesMap.set(id, createYAssembly(assembly));
      }
      for (const key of Array.from(wiresMap.keys())) {
        wiresMap.delete(key);
      }
      for (const [id, wire] of Object.entries(state.wires ?? {})) {
        wiresMap.set(id, { ...wire });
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

    if (boundsChanged) {
      root.set(
        "bounds",
        state.bounds
          ? { min: [...state.bounds.min], max: [...state.bounds.max] }
          : null
      );
    }
    if (workspaceModeChanged) {
      root.set("workspaceMode", normalizeWorkspaceMode(state.workspaceMode));
    }
    if (environmentChanged && state.environmentId) {
      root.set("environmentId", state.environmentId);
    }
    if (environmentFieldChanged) {
      root.set(
        "environmentField",
        state.environmentField
          ? JSON.parse(JSON.stringify(state.environmentField))
          : null
      );
    }
    if (heroCameraChanged) {
      root.set(
        "heroCamera",
        state.heroCamera
          ? {
              position: [...state.heroCamera.position],
              target: [...state.heroCamera.target],
            }
          : null
      );
    }

    for (const id of touchedPartIds) {
      const part = state.parts[id];
      if (!part) {
        partsMap.delete(id);
        continue;
      }
      const existing = partsMap.get(id);
      if (existing instanceof Y.Map) {
        syncYPart(existing, part);
      } else {
        partsMap.set(id, createYPart(part));
      }
    }

    for (const id of touchedWireIds) {
      const wire = state.wires?.[id];
      if (!wire) {
        wiresMap.delete(id);
      } else {
        wiresMap.set(id, { ...wire });
      }
    }

    for (const id of touchedAssemblyIds) {
      const assembly = state.assemblies[id];
      if (!assembly) {
        assembliesMap.delete(id);
      } else {
        assembliesMap.set(id, createYAssembly(assembly));
      }
    }

    for (const id of touchedLayerIds) {
      const layer = state.layers[id];
      if (!layer) {
        layersMap.delete(id);
        continue;
      }
      const existing = layersMap.get(id);
      if (existing instanceof Y.Map) {
        existing.set("name", layer.name);
        existing.set("visible", layer.visible);
      } else {
        layersMap.set(id, createYLayer(layer));
      }
    }

    if (layerOrderChanged) {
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

  return batchResult;
};
