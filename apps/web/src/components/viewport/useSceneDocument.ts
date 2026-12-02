import { useCallback, useEffect, useRef, useState } from "react";
import {
  createDefaultSceneState,
  createMemorySceneDocument,
  type ApplyCommandOptions,
  type Command,
  type CommandResult,
  type MemorySceneDocumentOptions,
  type Part,
  type SceneDocument,
  type SceneState,
} from "@blocks/core";

export interface UseSceneDocumentResult {
  doc: SceneDocument;
  scene: SceneState;
  parts: Record<string, Part>;
  dispatch: (command: Command, options?: ApplyCommandOptions) => CommandResult;
  replaceParts: (
    nextParts: Record<string, Part>,
    options?: { recordHistory?: boolean }
  ) => void;
  undo: () => boolean;
  redo: () => boolean;
  canUndo: boolean;
  canRedo: boolean;
}

interface SceneDocumentSnapshot {
  scene: SceneState;
  parts: Record<string, Part>;
  canUndo: boolean;
  canRedo: boolean;
}

function readSnapshot(doc: SceneDocument): SceneDocumentSnapshot {
  const current = doc.getState();
  // Shallow-clone so React sees fresh object references after in-place commands.
  const parts = { ...current.parts };
  const scene: SceneState = { ...current, parts };
  return {
    scene,
    parts,
    canUndo: doc.canUndo(),
    canRedo: doc.canRedo(),
  };
}

/**
 * React hook wrapping `@blocks/core`'s `createMemorySceneDocument` with
 * reactive snapshots, command dispatch, part replacement, and undo/redo.
 */
export function useSceneDocument(
  initialState?: SceneState | (() => SceneState),
  options?: MemorySceneDocumentOptions
): UseSceneDocumentResult {
  const docRef = useRef<SceneDocument | null>(null);
  if (!docRef.current) {
    const resolvedInitial =
      typeof initialState === "function"
        ? initialState()
        : (initialState ?? createDefaultSceneState());
    docRef.current = createMemorySceneDocument(resolvedInitial, options);
  }
  const doc = docRef.current;

  const [snapshot, setSnapshot] = useState<SceneDocumentSnapshot>(() =>
    readSnapshot(doc)
  );

  useEffect(() => {
    setSnapshot(readSnapshot(doc));
    const unsubscribe = doc.subscribe(() => {
      setSnapshot(readSnapshot(doc));
    });
    return unsubscribe;
  }, [doc]);

  const dispatch = useCallback(
    (command: Command, dispatchOptions?: ApplyCommandOptions): CommandResult =>
      doc.dispatch(command, dispatchOptions),
    [doc]
  );

  const replaceParts = useCallback(
    (
      nextParts: Record<string, Part>,
      replaceOptions?: { recordHistory?: boolean }
    ) => {
      const nextState: SceneState = {
        ...doc.getState(),
        parts: { ...nextParts },
      };
      if (replaceOptions?.recordHistory) {
        doc.dispatch({ type: "restore_scene", state: nextState });
      } else {
        doc.replaceState(nextState);
      }
    },
    [doc]
  );

  const undo = useCallback(() => doc.undo(), [doc]);
  const redo = useCallback(() => doc.redo(), [doc]);

  return {
    doc,
    scene: snapshot.scene,
    parts: snapshot.parts,
    dispatch,
    replaceParts,
    undo,
    redo,
    canUndo: snapshot.canUndo,
    canRedo: snapshot.canRedo,
  };
}
