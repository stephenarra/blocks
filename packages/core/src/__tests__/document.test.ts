import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  createDefaultPart,
  createDefaultSceneState,
  createEmptyYDoc,
  createMemorySceneDocument,
  createPartTuningPreset,
  createYjsSceneDocument,
  DEFAULT_LAYER_ID,
  getPartIdsAt,
  getPartWithOverrides,
  LITE_PART_SPECS,
  partRegistry,
  type SceneDocument,
} from "../index";

const runSharedDocumentContract = (
  label: string,
  createDoc: () => SceneDocument
) => {
  describe(`SceneDocument (${label})`, () => {
    it("dispatches commands, updates state, and notifies subscribers", () => {
      const doc = createDoc();
      const listener = vi.fn();
      const unsubscribe = doc.subscribe(listener);

      const res = doc.dispatch({
        type: "add_parts",
        positions: [[0, 0, 0]],
        color: "#38bdf8",
        layer: DEFAULT_LAYER_ID,
        kind: "cockpit",
      });

      expect(res.changed).toBe(true);
      expect(res.createdPartIds).toHaveLength(1);
      expect(Object.keys(doc.getState().parts)).toHaveLength(1);
      expect(listener).toHaveBeenCalledTimes(1);

      // No-op duplicate placement does not notify subscribers
      const dup = doc.dispatch({
        type: "add_parts",
        positions: [[0, 0, 0]],
        color: "#38bdf8",
        layer: DEFAULT_LAYER_ID,
        kind: "cube",
      });
      expect(dup.changed).toBe(false);
      expect(listener).toHaveBeenCalledTimes(1);

      unsubscribe();
      doc.dispatch({
        type: "add_parts",
        positions: [[1, 0, 0]],
        color: "#f97316",
        layer: DEFAULT_LAYER_ID,
        kind: "cube",
      });
      expect(listener).toHaveBeenCalledTimes(1);
      doc.dispose();
    });

    it("lazily caches and invalidates spatialIndex and topology on mutation", () => {
      const doc = createDoc();

      const idx1 = doc.getSpatialIndex();
      const idx1Again = doc.getSpatialIndex();
      expect(idx1Again).toBe(idx1);
      expect(getPartIdsAt(idx1, [0, 0, 0])).toEqual([]);

      const topo1 = doc.getTopology();
      expect(doc.getTopology()).toBe(topo1);
      expect(topo1.partAt([0, 0, 0])).toBeUndefined();

      const res = doc.dispatch({
        type: "add_parts",
        positions: [[0, 0, 0]],
        color: "#38bdf8",
        layer: DEFAULT_LAYER_ID,
        kind: "cockpit",
      });
      const id = res.createdPartIds[0]!;

      const idx2 = doc.getSpatialIndex();
      expect(idx2).not.toBe(idx1);
      expect(getPartIdsAt(idx2, [0, 0, 0])).toEqual([id]);

      const topo2 = doc.getTopology();
      expect(topo2).not.toBe(topo1);
      expect(topo2.partAt([0, 0, 0])).toBe(id);

      doc.dispose();
    });

    it("supports undo and redo with accurate canUndo/canRedo and cache invalidation", () => {
      const doc = createDoc();
      expect(doc.canUndo()).toBe(false);
      expect(doc.canRedo()).toBe(false);
      expect(doc.undo()).toBe(false);
      expect(doc.redo()).toBe(false);

      doc.dispatch({
        type: "add_parts",
        positions: [[0, 0, 0]],
        color: "#38bdf8",
        layer: DEFAULT_LAYER_ID,
        kind: "cockpit",
      });
      doc.dispatch({
        type: "add_parts",
        positions: [[1, 0, 0]],
        color: "#e2e8f0",
        layer: DEFAULT_LAYER_ID,
        kind: "cube",
      });

      expect(Object.keys(doc.getState().parts)).toHaveLength(2);
      expect(doc.canUndo()).toBe(true);
      expect(doc.canRedo()).toBe(false);

      const idxBeforeUndo = doc.getSpatialIndex();
      expect(doc.undo()).toBe(true);
      expect(Object.keys(doc.getState().parts)).toHaveLength(1);
      expect(doc.getSpatialIndex()).not.toBe(idxBeforeUndo);
      expect(getPartIdsAt(doc.getSpatialIndex(), [1, 0, 0])).toEqual([]);
      expect(doc.canRedo()).toBe(true);

      expect(doc.undo()).toBe(true);
      expect(Object.keys(doc.getState().parts)).toHaveLength(0);
      expect(doc.canUndo()).toBe(false);

      expect(doc.redo()).toBe(true);
      expect(Object.keys(doc.getState().parts)).toHaveLength(1);
      expect(doc.redo()).toBe(true);
      expect(Object.keys(doc.getState().parts)).toHaveLength(2);
      expect(doc.canRedo()).toBe(false);

      doc.dispose();
    });

    it("replaces state cleanly, clears history, invalidates caches, and notifies subscribers", () => {
      const doc = createDoc();
      doc.dispatch({
        type: "add_parts",
        positions: [[0, 0, 0]],
        color: "#38bdf8",
        layer: DEFAULT_LAYER_ID,
        kind: "cube",
      });
      expect(doc.canUndo()).toBe(true);

      const listener = vi.fn();
      doc.subscribe(listener);
      const prevIdx = doc.getSpatialIndex();

      const nextState = createDefaultSceneState();
      nextState.parts = {
        core: createDefaultPart({
          position: [2, 1, 0],
          color: "#38bdf8",
          layer: DEFAULT_LAYER_ID,
          kind: "cockpit",
        }),
      };

      doc.replaceState(nextState);
      expect(Object.keys(doc.getState().parts)).toEqual(["core"]);
      expect(doc.canUndo()).toBe(false);
      expect(doc.canRedo()).toBe(false);
      expect(doc.getSpatialIndex()).not.toBe(prevIdx);
      expect(getPartIdsAt(doc.getSpatialIndex(), [2, 1, 0])).toEqual(["core"]);
      expect(listener).toHaveBeenCalledTimes(1);

      doc.dispose();
    });
  });
};

runSharedDocumentContract("memory", () => createMemorySceneDocument());
runSharedDocumentContract("yjs (empty Y.Doc)", () =>
  createYjsSceneDocument(new Y.Doc())
);
runSharedDocumentContract("yjs (initialized Y.Doc)", () =>
  createYjsSceneDocument(createEmptyYDoc())
);

describe("SceneDocument specifics", () => {
  it("enforces maxHistory in memory SceneDocument", () => {
    const doc = createMemorySceneDocument(undefined, { maxHistory: 2 });
    for (let x = 0; x < 4; x++) {
      doc.dispatch({
        type: "add_parts",
        positions: [[x, 0, 0]],
        color: "#38bdf8",
        layer: DEFAULT_LAYER_ID,
        kind: "cube",
      });
    }
    expect(Object.keys(doc.getState().parts)).toHaveLength(4);
    expect(doc.undo()).toBe(true);
    expect(doc.undo()).toBe(true);
    expect(doc.undo()).toBe(false);
    expect(Object.keys(doc.getState().parts)).toHaveLength(2);
    doc.dispose();
  });

  it("syncs remote Yjs updates to subscribers and invalidates spatialIndex", () => {
    const ydocA = createEmptyYDoc();
    const ydocB = new Y.Doc();
    Y.applyUpdate(ydocB, Y.encodeStateAsUpdate(ydocA));
    const docA = createYjsSceneDocument(ydocA);
    const docB = createYjsSceneDocument(ydocB);

    const listenerB = vi.fn();
    docB.subscribe(listenerB);
    const idxBefore = docB.getSpatialIndex();

    docA.dispatch({
      type: "add_parts",
      positions: [[3, 0, -2]],
      color: "#facc15",
      layer: DEFAULT_LAYER_ID,
      kind: "thruster",
    });

    const delta = Y.encodeStateAsUpdate(ydocA, Y.encodeStateVector(ydocB));
    Y.applyUpdate(ydocB, delta, "remote");

    expect(listenerB).toHaveBeenCalledTimes(1);
    expect(Object.keys(docB.getState().parts)).toHaveLength(1);
    expect(docB.getSpatialIndex()).not.toBe(idxBefore);
    expect(getPartIdsAt(docB.getSpatialIndex(), [3, 0, -2])).toHaveLength(1);
    // Remote update is not tracked in docB's local undo stack
    expect(docB.canUndo()).toBe(false);

    docA.dispose();
    docB.dispose();
  });
});

describe("Part tuning helpers & unified LITE_PART_SPECS", () => {
  it("merges overrides without mutating canonical partRegistry entries", () => {
    const canonicalWheel = partRegistry.get("wheel");
    const tuned = getPartWithOverrides("wheel", {
      label: "Heavy Wheel",
      physics: { mass: 3.5 },
    });

    expect(tuned.label).toBe("Heavy Wheel");
    expect(tuned.physics.mass).toBe(3.5);
    expect(tuned.physics.friction).toBe(canonicalWheel.physics.friction);
    expect(tuned.physics.collider).toBe(canonicalWheel.physics.collider);
    // Canonical entry untouched
    expect(partRegistry.get("wheel").label).toBe("Wheel");
    expect(partRegistry.get("wheel").physics.mass).toBe(1.1);

    const preset = createPartTuningPreset({
      cube: { physics: { mass: 0.5 } },
    });
    expect(preset.get("cube").physics.mass).toBe(0.5);
    expect(preset.get("thruster").physics.mass).toBe(
      partRegistry.get("thruster").physics.mass
    );
  });

  it("derives LITE_PART_SPECS from partRegistry with exact expected Workshop Trials values", () => {
    expect(LITE_PART_SPECS.cockpit).toMatchObject({
      kind: "cockpit",
      label: "Core",
      color: "#38BDF8",
      material: "glossy",
      mass: 2.2,
      friction: 0.55,
      restitution: 0.15,
      isCore: true,
      maxCount: 1,
    });
    expect(LITE_PART_SPECS.wheel).toMatchObject({
      kind: "wheel",
      label: "Wheel",
      color: "#1E293B",
      material: "matte",
      mass: 1.1,
      friction: 0.12,
      restitution: 0.18,
    });
    expect(LITE_PART_SPECS.wedge).toMatchObject({
      kind: "wedge",
      label: "Armor",
      color: "#475569",
      material: "metallic",
      mass: 2.1,
      friction: 0.4,
      restitution: 0.12,
    });
    expect(LITE_PART_SPECS.bumper).toMatchObject({
      kind: "bumper",
      label: "Bumper",
      color: "#EC4899",
      material: "glossy",
      mass: 0.7,
      friction: 0.35,
      restitution: 0.88,
    });
  });
});
