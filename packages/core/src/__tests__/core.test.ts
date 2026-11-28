import { describe, expect, it } from "vitest";
import {
  applyCommand,
  buildSpatialIndex,
  CommandSchema,
  coordKey,
  createDefaultSceneState,
  createEmptyEncodedDocument,
  decodeSceneState,
  DEFAULT_LAYER_ID,
  encodeSceneState,
  getAdjacentPosition,
  getBoundingBoxFromPoints,
  getCubeIdsInBounds,
  getNextLayerId,
  getOrderedLayers,
  getPositionsFromBounds,
  getVisibleCubes,
  hasCubeAtLayer,
  parseCoordKey,
  snapPosition,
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
});
