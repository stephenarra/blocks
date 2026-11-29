import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  applyCommand,
  applyCommandToYDoc,
  buildSpatialIndex,
  CommandSchema,
  coordKey,
  createDefaultSceneState,
  createEmptyEncodedDocument,
  createEmptyYDoc,
  decodeSceneState,
  DEFAULT_LAYER_ID,
  encodeSceneState,
  expandSymmetryPositions,
  getAdjacentPosition,
  getBoundingBoxFromPoints,
  getCubeIdsInBounds,
  getNextLayerId,
  getOrderedLayers,
  getPartDefinition,
  getPositionsFromBounds,
  getSpherePositions,
  getStampDefinition,
  getVisibleCubes,
  hasCubeAtLayer,
  listPartDefinitions,
  listStampDefinitions,
  normalizeRotation,
  parseCoordKey,
  readSceneStateFromYDoc,
  registerPart,
  rotateQuarterTurn,
  rotateStampParts,
  snapPosition,
  YJS_ROOT_MAP,
} from "../index";

describe("@blocks/core math", () => {
  it("encodes and decodes coordinate keys", () => {
    expect(coordKey([1, 2, 3])).toBe("1,2,3");
    expect(parseCoordKey("1,2,3")).toEqual([1, 2, 3]);
    expect(() => parseCoordKey("bad")).toThrow();
  });

  it("snaps and clamps positions to grid bounds", () => {
    expect(snapPosition([1.4, -2, 25.2], 21)).toEqual([1, 0, 21]);
  });

  it("computes adjacent position including faceIndex 0 (+X)", () => {
    expect(getAdjacentPosition([5, 5, 5], 0)).toEqual([6, 5, 5]);
    expect(getAdjacentPosition([5, 5, 5], 1)).toEqual([6, 5, 5]);
    expect(getAdjacentPosition([5, 5, 5], 2)).toEqual([4, 5, 5]);
    expect(getAdjacentPosition([5, 5, 5], 4)).toEqual([5, 6, 5]);
    expect(getAdjacentPosition([5, 5, 5], 10)).toEqual([5, 5, 4]);
    expect(getAdjacentPosition([5, 5, 5], 99)).toBeNull();
  });

  it("computes bounding box and grid positions from two points", () => {
    const bounds = getBoundingBoxFromPoints([0, 0, 0], [1, 0, 1]);
    expect(bounds).toEqual({
      min: [-0.5, -0.5, -0.5],
      max: [1.5, 0.5, 1.5],
    });
    const positions = getPositionsFromBounds(bounds);
    expect(positions).toEqual([
      [0, 0, 0],
      [0, 0, 1],
      [1, 0, 0],
      [1, 0, 1],
    ]);
  });
});

describe("@blocks/core commands & invariants", () => {
  it("adds, updates, and removes cubes without duplicates on the same layer", () => {
    const state = createDefaultSceneState();

    const r1 = applyCommand(state, {
      type: "add_cubes",
      positions: [
        [0, 0, 0],
        [0, 0, 0],
        [1, 1, 1],
      ],
      color: "#ff0000",
      layer: DEFAULT_LAYER_ID,
    });

    expect(r1.changed).toBe(true);
    expect(r1.createdCubeIds).toHaveLength(2);
    expect(Object.keys(state.cubes)).toHaveLength(2);

    const index = buildSpatialIndex(state.cubes);
    expect(hasCubeAtLayer(index, state.cubes, [0, 0, 0], DEFAULT_LAYER_ID)).toBe(
      true
    );

    const r2 = applyCommand(state, {
      type: "update_cubes",
      ids: [r1.createdCubeIds[0]!],
      patch: { color: "#00ff00" },
    });
    expect(r2.changed).toBe(true);
    expect(state.cubes[r1.createdCubeIds[0]!]?.color).toBe("#00ff00");

    const r3 = applyCommand(state, {
      type: "remove_cubes",
      ids: [r1.createdCubeIds[0]!],
    });
    expect(r3.changed).toBe(true);
    expect(Object.keys(state.cubes)).toHaveLength(1);
  });

  it("refuses to add cubes to a hidden layer", () => {
    const state = createDefaultSceneState();
    applyCommand(state, {
      type: "update_layer",
      id: DEFAULT_LAYER_ID,
      patch: { visible: false },
    });

    const r = applyCommand(state, {
      type: "add_cubes",
      positions: [[1, 1, 1]],
      color: "#ff0000",
      layer: DEFAULT_LAYER_ID,
    });
    expect(r.changed).toBe(false);
    expect(Object.keys(state.cubes)).toHaveLength(0);
  });

  it("manages layers without double-underscore IDs and protects the last layer", () => {
    expect(getNextLayerId(["layer_1"], "layer_")).toBe("layer_2");

    const state = createDefaultSceneState();
    const added = applyCommand(state, { type: "add_layer" });
    expect(added.createdLayerId).toBe("layer_2");
    expect(state.layerOrder).toEqual(["layer_1", "layer_2"]);

    applyCommand(state, {
      type: "add_cubes",
      positions: [[0, 0, 0]],
      color: "#111",
      layer: "layer_1",
    });
    applyCommand(state, {
      type: "add_cubes",
      positions: [[1, 1, 1]],
      color: "#222",
      layer: "layer_2",
    });

    const removed = applyCommand(state, {
      type: "remove_layer",
      id: "layer_1",
    });
    expect(removed.changed).toBe(true);
    expect(removed.removedCubeIds).toHaveLength(1);
    expect(state.layerOrder).toEqual(["layer_2"]);
    expect(Object.keys(state.cubes)).toHaveLength(1);

    // Cannot remove the last remaining layer
    const blocked = applyCommand(state, {
      type: "remove_layer",
      id: "layer_2",
    });
    expect(blocked.changed).toBe(false);
    expect(state.layerOrder).toEqual(["layer_2"]);
  });

  it("supports box fill, paint, erase, and spatial queries", () => {
    const state = createDefaultSceneState();
    const bounds = getBoundingBoxFromPoints([0, 0, 0], [1, 0, 0]);

    applyCommand(state, {
      type: "fill_box",
      bounds,
      color: "#ff0000",
      layer: DEFAULT_LAYER_ID,
    });
    expect(getVisibleCubes(state)).toHaveLength(2);
    expect(getCubeIdsInBounds(state, bounds)).toHaveLength(2);

    applyCommand(state, {
      type: "paint_box",
      bounds,
      color: "#0000ff",
    });
    expect(getVisibleCubes(state).every((c) => c.color === "#0000ff")).toBe(
      true
    );

    applyCommand(state, { type: "erase_box", bounds });
    expect(getVisibleCubes(state)).toHaveLength(0);
  });

  it("validates commands with Zod schema", () => {
    const parsed = CommandSchema.parse({
      type: "add_cubes",
      positions: [[1, 2, 3]],
      color: "#abcdef",
      layer: "layer_1",
    });
    expect(parsed.type).toBe("add_cubes");
  });
});

describe("@blocks/core Yjs codec", () => {
  it("creates and decodes an empty document", () => {
    const encoded = createEmptyEncodedDocument();
    const state = decodeSceneState(encoded);
    expect(state.layerOrder).toEqual(["layer_1"]);
    expect(getOrderedLayers(state)).toEqual([
      { id: "layer_1", name: "Layer 1", visible: true },
    ]);
    expect(state.cubes).toEqual({});
  });

  it("round-trips a populated SceneState through Yjs base64 encoding", () => {
    const state = createDefaultSceneState();
    applyCommand(state, {
      type: "add_cubes",
      positions: [
        [1, 2, 3],
        [4, 5, 6],
      ],
      color: "#3C82F6",
      layer: DEFAULT_LAYER_ID,
    });
    applyCommand(state, { type: "add_layer", name: "Roof" });

    const encoded = encodeSceneState(state);
    const decoded = decodeSceneState(encoded);

    expect(decoded.layerOrder).toEqual(state.layerOrder);
    expect(decoded.layers).toEqual(state.layers);
    expect(decoded.cubes).toEqual(state.cubes);
  });

  it("supports symmetry, sphere, flood fill, extrude, and atomic Yjs undo/redo", () => {
    const mirrored = expandSymmetryPositions([[2, 0, 3]], { x: true, z: true }, 21);
    expect(mirrored).toEqual([
      [2, 0, 3],
      [18, 0, 3],
      [2, 0, 17],
      [18, 0, 17],
    ]);

    const sphere = getSpherePositions([5, 5, 5], 1);
    expect(sphere).toHaveLength(7); // center + 6 axial neighbors

    const ydoc = createEmptyYDoc();
    const ymap = ydoc.getMap(YJS_ROOT_MAP);
    const undoManager = new Y.UndoManager(ymap, {
      captureTimeout: Infinity,
      trackedOrigins: new Set(["local"]),
    });

    // Place a 2x1 red platform with emissive material
    applyCommandToYDoc(
      ydoc,
      {
        type: "add_cubes",
        positions: [
          [0, 0, 0],
          [1, 0, 0],
        ],
        color: "#ff0000",
        material: "emissive",
        layer: DEFAULT_LAYER_ID,
      },
      { origin: "local" }
    );
    undoManager.stopCapturing();

    // Extrude upward (+Y) -> should add 2 cubes above
    applyCommandToYDoc(
      ydoc,
      {
        type: "extrude_face",
        start: [0, 0, 0],
        direction: [0, 1, 0],
      },
      { origin: "local" }
    );
    undoManager.stopCapturing();

    let snap = readSceneStateFromYDoc(ydoc);
    expect(Object.keys(snap.cubes)).toHaveLength(4);
    expect(Object.values(snap.cubes).every((c) => c.material === "emissive")).toBe(
      true
    );

    // Flood fill all 4 connected red emissive cubes to blue glass
    applyCommandToYDoc(
      ydoc,
      {
        type: "flood_fill",
        start: [0, 0, 0],
        color: "#0000ff",
        material: "glass",
      },
      { origin: "local" }
    );
    undoManager.stopCapturing();

    snap = readSceneStateFromYDoc(ydoc);
    expect(Object.values(snap.cubes).every((c) => c.color === "#0000ff")).toBe(
      true
    );
    expect(Object.values(snap.cubes).every((c) => c.material === "glass")).toBe(
      true
    );

    // Undo restores red emissive
    undoManager.undo();
    snap = readSceneStateFromYDoc(ydoc);
    expect(Object.values(snap.cubes).every((c) => c.color === "#ff0000")).toBe(
      true
    );

    // Undo again removes the extruded cubes
    undoManager.undo();
    snap = readSceneStateFromYDoc(ydoc);
    expect(Object.keys(snap.cubes)).toHaveLength(2);

    undoManager.destroy();
    ydoc.destroy();
  });

  it("supports shaped Part registry, quarter-turn rotations, props, and legacy compatibility", () => {
    // Built-in shaped parts are registered
    const shapes = listPartDefinitions("shape");
    expect(shapes.map((p) => p.kind)).toContain("wedge");
    expect(shapes.map((p) => p.kind)).toContain("arch");
    expect(getPartDefinition("unknown_kind").kind).toBe("cube");

    // Custom part registration works modularly
    registerPart({
      kind: "test_thruster",
      label: "Test Thruster",
      category: "functional",
      physics: { mass: 1.5, friction: 0.5, restitution: 0.1, collider: "cylinder" },
      defaultProps: { thrust: 12 },
      budgetCost: 3,
    });
    expect(getPartDefinition("test_thruster").budgetCost).toBe(3);

    // Rotation math wraps mod 4 and normalizes [0,0,0] -> undefined
    expect(rotateQuarterTurn(undefined, "y", 1)).toEqual([0, 1, 0]);
    expect(rotateQuarterTurn([0, 3, 0], "y", 1)).toEqual([0, 0, 0]);
    expect(normalizeRotation([0, 0, 0])).toBeUndefined();
    expect(normalizeRotation([4, 5, -1])).toEqual([0, 1, 3]);

    // Round-trip legacy cube + shaped rotated part with props through Yjs
    const ydoc = createEmptyYDoc();
    applyCommandToYDoc(ydoc, {
      type: "add_cubes",
      positions: [[0, 0, 0]],
      color: "#111111",
      layer: DEFAULT_LAYER_ID,
    });
    const wedgeRes = applyCommandToYDoc(ydoc, {
      type: "add_cubes",
      positions: [[1, 0, 0]],
      color: "#ff5500",
      layer: DEFAULT_LAYER_ID,
      kind: "wedge",
      rotation: [0, 2, 0],
      props: { power: 5 },
    });

    const wedgeId = wedgeRes.createdCubeIds[0]!;
    const encoded = encodeSceneState(readSceneStateFromYDoc(ydoc));
    const decoded = decodeSceneState(encoded);

    const legacyCube = Object.values(decoded.cubes).find(
      (c) => c.position[0] === 0
    );
    expect(legacyCube?.kind).toBeUndefined();
    expect(legacyCube?.rotation).toBeUndefined();

    expect(decoded.cubes[wedgeId]).toEqual({
      position: [1, 0, 0],
      color: "#ff5500",
      layer: DEFAULT_LAYER_ID,
      kind: "wedge",
      rotation: [0, 2, 0],
      props: { power: 5 },
    });

    // Updating rotation back to [0,0,0] removes the optional rotation field
    applyCommandToYDoc(ydoc, {
      type: "update_cubes",
      ids: [wedgeId],
      patch: { rotation: [0, 0, 0], kind: "cube" },
    });
    const afterReset = readSceneStateFromYDoc(ydoc);
    expect(afterReset.cubes[wedgeId]?.rotation).toBeUndefined();
    expect(afterReset.cubes[wedgeId]?.kind).toBeUndefined();

    ydoc.destroy();
  });

  it("supports Kitbash Stamp registry, Y-rotation, and atomic stamp_parts undo", () => {
    const stamps = listStampDefinitions();
    expect(stamps.map((s) => s.id)).toContain("tree");
    expect(stamps.map((s) => s.id)).toContain("rocket");

    const rotated = rotateStampParts(
      [{ offset: [1, 0, 0], kind: "wedge", rotation: [0, 0, 0] }],
      1
    );
    expect(rotated[0]?.offset).toEqual([0, 0, -1]);
    expect(rotated[0]?.rotation).toEqual([0, 1, 0]);

    const ydoc = createEmptyYDoc();
    const ymap = ydoc.getMap(YJS_ROOT_MAP);
    const undoManager = new Y.UndoManager(ymap, {
      captureTimeout: Infinity,
      trackedOrigins: new Set(["local"]),
    });

    const rocket = getStampDefinition("rocket");
    const res = applyCommandToYDoc(
      ydoc,
      {
        type: "stamp_parts",
        origin: [5, 0, 5],
        parts: [...rocket.parts],
        color: "#3B82F6",
        layer: DEFAULT_LAYER_ID,
        rotationY: 1,
      },
      { origin: "local" }
    );
    undoManager.stopCapturing();

    expect(res.createdCubeIds.length).toBe(rocket.parts.length);
    expect(Object.keys(readSceneStateFromYDoc(ydoc).cubes)).toHaveLength(
      rocket.parts.length
    );

    // Single undo removes the entire stamp atomically
    undoManager.undo();
    expect(Object.keys(readSceneStateFromYDoc(ydoc).cubes)).toHaveLength(0);

    undoManager.destroy();
    ydoc.destroy();
  });
});
