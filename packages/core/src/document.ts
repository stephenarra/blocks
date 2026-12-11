import * as Y from "yjs";
import {
  applyCommand,
  type ApplyCommandOptions,
  type CommandResult,
} from "./commands";
import {
  createDefaultSceneState,
  type Command,
  type SceneState,
} from "./schema";
import { buildAssemblyTopology } from "./sockets";
import { buildSpatialIndex, type SpatialIndex } from "./spatial";
import {
  applyCommandToYDoc,
  readSceneStateFromYDoc,
  YJS_ROOT_MAP,
} from "./yjs";

export type AssemblyTopology = ReturnType<typeof buildAssemblyTopology>;

export interface SceneDocument {
  getState(): SceneState;
  getSpatialIndex(): SpatialIndex;
  getTopology(): AssemblyTopology;
  dispatch(command: Command, options?: ApplyCommandOptions): CommandResult;
  replaceState(nextState: SceneState): void;
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  subscribe(listener: (state: SceneState) => void): () => void;
  dispose(): void;
}

export interface MemorySceneDocumentOptions {
  maxHistory?: number;
}

const DEFAULT_MAX_HISTORY = 100;
const YJS_LOCAL_ORIGIN = "local";
const YJS_REPLACE_ORIGIN = "scene_document_replace";

const cloneSceneState = (state: SceneState): SceneState => {
  if (typeof structuredClone === "function") {
    return structuredClone(state);
  }
  return JSON.parse(JSON.stringify(state)) as SceneState;
};

/**
 * Creates a zero-UI, in-memory `SceneDocument` with undo/redo history,
 * lazily cached spatial index & assembly topology, and state subscriptions.
 */
export const createMemorySceneDocument = (
  initialState?: SceneState,
  options: MemorySceneDocumentOptions = {}
): SceneDocument => {
  const maxHistory = Math.max(1, options.maxHistory ?? DEFAULT_MAX_HISTORY);
  let state: SceneState = initialState
    ? cloneSceneState(initialState)
    : createDefaultSceneState();
  let cachedSpatialIndex: SpatialIndex | null = null;
  let cachedTopology: AssemblyTopology | null = null;
  const undoStack: SceneState[] = [];
  const redoStack: SceneState[] = [];
  const listeners = new Set<(next: SceneState) => void>();
  let disposed = false;

  const invalidateCaches = () => {
    cachedSpatialIndex = null;
    cachedTopology = null;
  };

  const notify = () => {
    if (disposed) return;
    for (const listener of listeners) {
      listener(state);
    }
  };

  const pushUndoSnapshot = (snapshot: SceneState) => {
    undoStack.push(snapshot);
    if (undoStack.length > maxHistory) {
      undoStack.splice(0, undoStack.length - maxHistory);
    }
    redoStack.length = 0;
  };

  const getSpatialIndex = (): SpatialIndex => {
    if (!cachedSpatialIndex) {
      cachedSpatialIndex = buildSpatialIndex(state.parts);
    }
    return cachedSpatialIndex;
  };

  const getTopology = (): AssemblyTopology => {
    if (!cachedTopology) {
      cachedTopology = buildAssemblyTopology(state.parts);
    }
    return cachedTopology;
  };

  return {
    getState: () => state,
    getSpatialIndex,
    getTopology,

    dispatch(command: Command, dispatchOptions?: ApplyCommandOptions): CommandResult {
      const snapshot = cloneSceneState(state);
      const result = applyCommand(state, command, {
        ...dispatchOptions,
        spatialIndex: dispatchOptions?.spatialIndex ?? getSpatialIndex(),
      });
      if (!result.changed) {
        return result;
      }
      pushUndoSnapshot(snapshot);
      invalidateCaches();
      notify();
      return result;
    },

    replaceState(nextState: SceneState): void {
      state = cloneSceneState(nextState);
      undoStack.length = 0;
      redoStack.length = 0;
      invalidateCaches();
      notify();
    },

    undo(): boolean {
      const previous = undoStack.pop();
      if (!previous) return false;
      redoStack.push(state);
      state = previous;
      invalidateCaches();
      notify();
      return true;
    },

    redo(): boolean {
      const next = redoStack.pop();
      if (!next) return false;
      undoStack.push(state);
      state = next;
      invalidateCaches();
      notify();
      return true;
    },

    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,

    subscribe(listener: (next: SceneState) => void): () => void {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispose(): void {
      disposed = true;
      listeners.clear();
      undoStack.length = 0;
      redoStack.length = 0;
      invalidateCaches();
    },
  };
};

/**
 * Creates a zero-UI `SceneDocument` backed by a Yjs `Y.Doc`, supporting
 * atomic command dispatch, collaborative remote updates, `Y.UndoManager`
 * undo/redo, lazily cached spatial index & topology, and subscriptions.
 */
export const createYjsSceneDocument = (ydoc: Y.Doc): SceneDocument => {
  const root = ydoc.getMap<unknown>(YJS_ROOT_MAP);
  const undoManager = new Y.UndoManager(root, {
    trackedOrigins: new Set<unknown>([YJS_LOCAL_ORIGIN]),
    captureTimeout: 0,
  });

  let state: SceneState = readSceneStateFromYDoc(ydoc);
  let cachedSpatialIndex: SpatialIndex | null = null;
  let cachedTopology: AssemblyTopology | null = null;
  const listeners = new Set<(next: SceneState) => void>();
  let disposed = false;

  const invalidateCaches = () => {
    cachedSpatialIndex = null;
    cachedTopology = null;
  };

  const notify = () => {
    if (disposed) return;
    for (const listener of listeners) {
      listener(state);
    }
  };

  const handleDeepEvent = () => {
    if (disposed) return;
    state = readSceneStateFromYDoc(ydoc);
    invalidateCaches();
    notify();
  };

  root.observeDeep(handleDeepEvent);

  const getSpatialIndex = (): SpatialIndex => {
    if (!cachedSpatialIndex) {
      cachedSpatialIndex = buildSpatialIndex(state.parts);
    }
    return cachedSpatialIndex;
  };

  const getTopology = (): AssemblyTopology => {
    if (!cachedTopology) {
      cachedTopology = buildAssemblyTopology(state.parts);
    }
    return cachedTopology;
  };

  return {
    getState: () => state,
    getSpatialIndex,
    getTopology,

    dispatch(command: Command, dispatchOptions?: ApplyCommandOptions): CommandResult {
      const result = applyCommandToYDoc(ydoc, command, {
        ...dispatchOptions,
        origin: YJS_LOCAL_ORIGIN,
      });
      return result;
    },

    replaceState(nextState: SceneState): void {
      applyCommandToYDoc(
        ydoc,
        { type: "restore_scene", state: cloneSceneState(nextState) },
        { origin: YJS_REPLACE_ORIGIN }
      );
      undoManager.clear();
    },

    undo(): boolean {
      if (undoManager.undoStack.length === 0) return false;
      undoManager.undo();
      return true;
    },

    redo(): boolean {
      if (undoManager.redoStack.length === 0) return false;
      undoManager.redo();
      return true;
    },

    canUndo: () => undoManager.undoStack.length > 0,
    canRedo: () => undoManager.redoStack.length > 0,

    subscribe(listener: (next: SceneState) => void): () => void {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      root.unobserveDeep(handleDeepEvent);
      undoManager.destroy();
      listeners.clear();
      invalidateCaches();
    },
  };
};
