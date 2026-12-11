import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  applyCommand,
  applyCommandToYDoc,
  applyYjsEventsToSceneState,
  buildAssemblyFromStamp,
  buildSpatialIndex,
  chunkCoordsForPosition,
  CommandSchema,
  coordKey,
  createDefaultPart,
  createDefaultSceneState,
  createEmptyEncodedDocument,
  createEmptyYDoc,
  cullOccludedParts,
  decodeSceneState,
  DEFAULT_LAYER_ID,
  encodeSceneState,
  encodeYDoc,
  expandSymmetryPositions,
  getAdjacentPosition,
  getAutoRotationForNormal,
  getBoundingBoxFromPoints,
  getNextLayerId,
  getOrderedLayers,
  getPartDefinition,
  getPartIdsAt,
  getPartIdsInBounds,
  getPositionsFromBounds,
  getSpherePositions,
  getStampDefinition,
  getVisibleParts,
  hasPartAtLayer,
  IDENTITY_TRANSFORM,
  listPartDefinitions,
  listStampDefinitions,
  normalizeRotation,
  parseCoordKey,
  partitionPartsIntoChunks,
  readSceneStateFromYDoc,
  registerPart,
  rotateQuarterTurn,
  rotateStampParts,
  SCENE_SCHEMA_VERSION,
  snapPosition,
  YJS_ROOT_MAP,
} from "../index";

describe("@blocks/core math", () => {
  it("encodes and decodes coordinate keys", () => {
    const key = coordKey([3, 7, 11]);
    expect(key).toBe("3,7,11");
    expect(parseCoordKey(key)).toEqual([3, 7, 11]);
    expect(() => parseCoordKey("bad")).toThrow();
  });

  it("snaps and clamps positions to centered WorldBounds and supports unbounded", () => {
    expect(snapPosition([1.4, -5, 40.8])).toEqual([1, 0, 24]);
    expect(snapPosition([-50, 3.2, 40.8], null)).toEqual([-50, 3, 41]);
  });

  it("computes adjacent position including faceIndex 0 (+X)", () => {
    expect(getAdjacentPosition([5, 5, 5], 0)).toEqual([6, 5, 5]);
    expect(getAdjacentPosition([5, 5, 5], 1)).toEqual([6, 5, 5]);
    expect(getAdjacentPosition([5, 5, 5], 2)).toEqual([4, 5, 5]);
    expect(getAdjacentPosition([5, 5, 5], 4)).toEqual([5, 6, 5]);
    expect(getAdjacentPosition([5, 5, 5], 6)).toEqual([5, 4, 5]);
    expect(getAdjacentPosition([5, 5, 5], 8)).toEqual([5, 5, 6]);
    expect(getAdjacentPosition([5, 5, 5], 10)).toEqual([5, 5, 4]);
    expect(getAdjacentPosition([5, 5, 5], 99)).toBeNull();
  });

  it("computes bounding box and grid positions from two points", () => {
    const bounds = getBoundingBoxFromPoints([0, 0, 0], [1, 1, 0]);
    expect(bounds).toEqual({
      min: [-0.5, -0.5, -0.5],
      max: [1.5, 1.5, 0.5],
    });
    expect(getPositionsFromBounds(bounds)).toEqual([
      [0, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
      [1, 1, 0],
    ]);
  });
});

describe("@blocks/core commands & invariants", () => {
  it("adds, updates, and removes parts without duplicates on the same layer", () => {
    const state = createDefaultSceneState();
    let seq = 0;
    const genId = () => `p_${++seq}`;

    const addRes = applyCommand(
      state,
      {
        type: "add_parts",
        positions: [
          [0, 0, 0],
          [0, 0, 0],
          [1, 0, 0],
        ],
        color: "#ff0000",
        layer: DEFAULT_LAYER_ID,
      },
      { generateId: genId }
    );

    expect(addRes.changed).toBe(true);
    expect(addRes.createdPartIds).toEqual(["p_1", "p_2"]);
    expect(Object.keys(state.parts)).toHaveLength(2);
    expect(state.parts["p_1"]).toEqual({
      position: [0, 0, 0],
      color: "#ff0000",
      layer: DEFAULT_LAYER_ID,
      kind: "cube",
      material: "matte",
      rotation: [0, 0, 0],
    });

    const dupRes = applyCommand(
      state,
      {
        type: "add_parts",
        positions: [[0, 0, 0]],
        color: "#00ff00",
        layer: DEFAULT_LAYER_ID,
      },
      { generateId: genId }
    );
    expect(dupRes.changed).toBe(false);

    const updRes = applyCommand(state, {
      type: "update_parts",
      ids: ["p_1"],
      patch: { color: "#0000ff", kind: "wedge", rotation: [0, 1, 0] },
    });
    expect(updRes.changed).toBe(true);
    expect(state.parts["p_1"]?.color).toBe("#0000ff");
    expect(state.parts["p_1"]?.kind).toBe("wedge");
    expect(state.parts["p_1"]?.rotation).toEqual([0, 1, 0]);

    const remRes = applyCommand(state, {
      type: "remove_parts",
      ids: ["p_2"],
    });
    expect(remRes.removedPartIds).toEqual(["p_2"]);
    expect(Object.keys(state.parts)).toEqual(["p_1"]);
  });

  it("refuses to add parts to a hidden layer", () => {
    const state = createDefaultSceneState();
    applyCommand(state, {
      type: "update_layer",
      id: DEFAULT_LAYER_ID,
      patch: { visible: false },
    });

    const res = applyCommand(state, {
      type: "add_parts",
      positions: [[0, 0, 0]],
      color: "#fff",
      layer: DEFAULT_LAYER_ID,
    });
    expect(res.changed).toBe(false);
    expect(Object.keys(state.parts)).toHaveLength(0);
  });

  it("manages layers without double-underscore IDs and protects the last layer", () => {
    expect(getNextLayerId(["layer_1"])).toBe("layer_2");
    expect(getNextLayerId(["layer_1", "layer_2"], "layer_")).toBe("layer_3");

    const state = createDefaultSceneState();
    expect(
      applyCommand(state, { type: "remove_layer", id: DEFAULT_LAYER_ID }).changed
    ).toBe(false);

    const addLayerRes = applyCommand(state, { type: "add_layer" });
    expect(addLayerRes.createdLayerId).toBe("layer_2");
    expect(getOrderedLayers(state).map((l) => l.id)).toEqual([
      "layer_1",
      "layer_2",
    ]);

    applyCommand(state, {
      type: "add_parts",
      positions: [[2, 2, 2]],
      color: "#123456",
      layer: "layer_2",
    });
    expect(getVisibleParts(state)).toHaveLength(1);

    const removeLayerRes = applyCommand(state, {
      type: "remove_layer",
      id: "layer_2",
    });
    expect(removeLayerRes.changed).toBe(true);
    expect(removeLayerRes.removedPartIds).toHaveLength(1);
    expect(Object.keys(state.parts)).toHaveLength(0);
    expect(state.layerOrder).toEqual(["layer_1"]);
  });

  it("supports box fill, paint, erase, and spatial queries", () => {
    const state = createDefaultSceneState();
    const bounds = getBoundingBoxFromPoints([0, 0, 0], [1, 0, 1]);

    applyCommand(state, {
      type: "fill_box",
      bounds,
      color: "#111111",
      layer: DEFAULT_LAYER_ID,
    });
    expect(Object.keys(state.parts)).toHaveLength(4);

    const index = buildSpatialIndex(state.parts);
    expect(hasPartAtLayer(index, state.parts, [1, 0, 1], DEFAULT_LAYER_ID)).toBe(
      true
    );
    expect(getPartIdsInBounds(state, bounds)).toHaveLength(4);

    applyCommand(state, {
      type: "paint_box",
      bounds,
      color: "#222222",
    });
    expect(
      Object.values(state.parts).every((p) => p.color === "#222222")
    ).toBe(true);

    applyCommand(state, { type: "erase_box", bounds });
    expect(Object.keys(state.parts)).toHaveLength(0);
  });

  it("validates commands with Zod schema", () => {
    expect(
      CommandSchema.safeParse({
        type: "add_parts",
        positions: [[0, 1, 2]],
        color: "#ffffff",
        layer: "layer_1",
      }).success
    ).toBe(true);

    expect(
      CommandSchema.safeParse({
        type: "add_parts",
        positions: [[0, 1]],
        color: "#ffffff",
        layer: "layer_1",
      }).success
    ).toBe(false);
  });
});

describe("@blocks/core Yjs codec", () => {
  it("creates and decodes an empty v2 scene document", () => {
    const encoded = createEmptyEncodedDocument();
    const state = decodeSceneState(encoded);
    expect(state).toEqual(createDefaultSceneState());
    expect(state.version).toBe(SCENE_SCHEMA_VERSION);
    expect(YJS_ROOT_MAP).toBe("scene");
  });

  it("round-trips parts and assemblies through Yjs base64 encoding", () => {
    const state = createDefaultSceneState();
    applyCommand(state, {
      type: "add_parts",
      positions: [
        [0, 0, 0],
        [4, 5, 6],
      ],
      color: "#abcdef",
      layer: DEFAULT_LAYER_ID,
      kind: "wedge",
      rotation: [0, 2, 0],
    });
    const assemblyRes = applyCommand(state, {
      type: "add_assembly",
      assembly: {
        id: "bot_1",
        name: "Battle Bot",
        parts: {
          local_1: createDefaultPart({
            position: [0, 0, 0],
            color: "#ef4444",
            layer: DEFAULT_LAYER_ID,
            kind: "cube",
            material: "metallic",
          }),
        },
        transform: { ...IDENTITY_TRANSFORM, position: [10, 0, 10] },
        physicsMode: "dynamic",
        ownerId: "player_1",
        tags: ["vehicle"],
      },
    });
    expect(assemblyRes.createdAssemblyId).toBe("bot_1");

    const encoded = encodeSceneState(state);
    const decoded = decodeSceneState(encoded);
    expect(decoded.parts).toEqual(state.parts);
    expect(decoded.assemblies).toEqual(state.assemblies);
    expect(decoded.layers).toEqual(state.layers);
    expect(decoded.layerOrder).toEqual(state.layerOrder);
  });

  it("supports symmetry, sphere, flood fill, extrude, assemblies, and atomic Yjs undo/redo", () => {
    const mirrored = expandSymmetryPositions([[2, 0, 3]], { x: true, z: true });
    expect(mirrored).toEqual([
      [2, 0, 3],
      [-2, 0, 3],
      [2, 0, -3],
      [-2, 0, -3],
    ]);

    const sphere = getSpherePositions([5, 5, 5], 1);
    expect(sphere).toHaveLength(7);

    const ydoc = createEmptyYDoc();
    const ymap = ydoc.getMap(YJS_ROOT_MAP);
    const undoManager = new Y.UndoManager(ymap, {
      captureTimeout: Infinity,
      trackedOrigins: new Set(["local"]),
    });

    applyCommandToYDoc(
      ydoc,
      {
        type: "add_parts",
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
    expect(Object.keys(snap.parts)).toHaveLength(4);
    expect(Object.values(snap.parts).every((p) => p.material === "emissive")).toBe(
      true
    );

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
    expect(Object.values(snap.parts).every((p) => p.color === "#0000ff")).toBe(
      true
    );
    expect(Object.values(snap.parts).every((p) => p.material === "glass")).toBe(
      true
    );

    undoManager.undo();
    snap = readSceneStateFromYDoc(ydoc);
    expect(Object.values(snap.parts).every((p) => p.color === "#ff0000")).toBe(
      true
    );

    undoManager.undo();
    snap = readSceneStateFromYDoc(ydoc);
    expect(Object.keys(snap.parts)).toHaveLength(2);

    // Assembly lifecycle via Yjs commands
    const aRes = applyCommandToYDoc(
      ydoc,
      {
        type: "add_assembly",
        assembly: {
          name: "Ramp",
          parts: {},
          transform: IDENTITY_TRANSFORM,
          physicsMode: "static",
        },
      },
      { origin: "local" }
    );
    const aid = aRes.createdAssemblyId!;
    expect(readSceneStateFromYDoc(ydoc).assemblies[aid]?.name).toBe("Ramp");

    applyCommandToYDoc(
      ydoc,
      {
        type: "update_assembly",
        id: aid,
        patch: { name: "Mega Ramp", physicsMode: "kinematic" },
      },
      { origin: "local" }
    );
    expect(readSceneStateFromYDoc(ydoc).assemblies[aid]?.physicsMode).toBe(
      "kinematic"
    );

    applyCommandToYDoc(
      ydoc,
      { type: "remove_assembly", id: aid },
      { origin: "local" }
    );
    expect(readSceneStateFromYDoc(ydoc).assemblies[aid]).toBeUndefined();

    undoManager.destroy();
    ydoc.destroy();
  });

  it("supports shaped Part registry, disposer, quarter-turn rotations, and Kitbash Stamps", () => {
    const shapes = listPartDefinitions("shape");
    expect(shapes.map((p) => p.kind)).toContain("wedge");
    expect(getPartDefinition("unknown_kind").kind).toBe("cube");

    const unregister = registerPart({
      kind: "test_thruster",
      label: "Test Thruster",
      category: "functional",
      physics: { mass: 1.5, friction: 0.5, restitution: 0.1, collider: "cylinder" },
      defaultProps: { thrust: 12 },
      budgetCost: 3,
    });
    expect(getPartDefinition("test_thruster").budgetCost).toBe(3);
    unregister();
    expect(getPartDefinition("test_thruster").kind).toBe("cube");

    expect(rotateQuarterTurn(undefined, "y", 1)).toEqual([0, 1, 0]);
    expect(rotateQuarterTurn([0, 3, 0], "y", 1)).toEqual([0, 0, 0]);
    expect(normalizeRotation([0, 0, 0])).toBeUndefined();
    expect(normalizeRotation([4, 5, -1])).toEqual([0, 1, 3]);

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

    expect(res.createdPartIds.length).toBe(rocket.parts.length);
    expect(Object.keys(readSceneStateFromYDoc(ydoc).parts)).toHaveLength(
      rocket.parts.length
    );

    undoManager.undo();
    expect(Object.keys(readSceneStateFromYDoc(ydoc).parts)).toHaveLength(0);

    undoManager.destroy();
    ydoc.destroy();
  });

  it("supports Multi-Scale (1/2x, 1/4x), Magnetic Auto-Orient, and 4x Radial Symmetry", () => {
    // Sub-grid snapping sits flush on y = -0.5 floor
    expect(snapPosition([0.2, -0.4, 0.2], null, 0.5)).toEqual([0.25, -0.25, 0.25]);
    expect(snapPosition([0.1, -0.4, 0.1], null, 0.25)).toEqual([0.125, -0.375, 0.125]);

    // 4x Radial symmetry around (0, y, 0)
    const radial = expandSymmetryPositions([[2, 1, 0]], { radial4: true });
    expect(radial).toEqual([
      [2, 1, 0],
      [0, 1, 2],
      [-2, 1, 0],
      [0, 1, -2],
    ]);

    // Magnetic Auto-Orient flares wedges outward and aligns domes/cylinders to hit face normal
    expect(getAutoRotationForNormal("wedge", [-1, 0, 0])).toEqual([0, 2, 0]);
    expect(getAutoRotationForNormal("wedge", [0, 0, 1])).toEqual([0, 3, 0]);
    expect(getAutoRotationForNormal("wedge", [0, 1, 0])).toEqual([0, 0, 1]);
    expect(getAutoRotationForNormal("wedge", [0, -1, 0])).toEqual([0, 0, 3]);
    expect(getAutoRotationForNormal("wheel", [1, 0, 0])).toEqual([0, 0, 0]);
    expect(getAutoRotationForNormal("dome", [1, 0, 0])).toEqual([0, 0, 3]);
    expect(getAutoRotationForNormal("dome", [0, 0, 1])).toEqual([1, 0, 0]);

    // Scale round-trips through Yjs
    const ydoc = createEmptyYDoc();
    const res = applyCommandToYDoc(ydoc, {
      type: "add_parts",
      positions: [[0.25, -0.25, 0.25]],
      color: "#facc15",
      layer: DEFAULT_LAYER_ID,
      kind: "dome",
      scale: [0.5, 0.5, 0.5],
    });
    const partId = res.createdPartIds[0]!;
    const decoded = decodeSceneState(encodeSceneState(readSceneStateFromYDoc(ydoc)));
    expect(decoded.parts[partId]?.scale).toEqual([0.5, 0.5, 0.5]);
    ydoc.destroy();
  });

  it("culls fully enclosed interior opaque cubes and partitions into 16x16x16 spatial chunks", () => {
    const solid3x3: Array<ReturnType<typeof createDefaultPart> & { id: string }> = [];
    for (let x = 0; x < 3; x++) {
      for (let y = 0; y < 3; y++) {
        for (let z = 0; z < 3; z++) {
          solid3x3.push({
            id: `c_${x}_${y}_${z}`,
            ...createDefaultPart({
              position: [x, y, z],
              color: "#3b82f6",
              layer: DEFAULT_LAYER_ID,
            }),
          });
        }
      }
    }

    // Center cube (1,1,1) is surrounded on all 6 sides -> culled (27 -> 26)
    const culled = cullOccludedParts(solid3x3);
    expect(culled).toHaveLength(26);
    expect(culled.some((p) => p.id === "c_1_1_1")).toBe(false);

    // Turning one face neighbor into glass exposes the center cube -> all 27 visible
    const withGlass = solid3x3.map((p) =>
      p.id === "c_1_2_1" ? { ...p, material: "glass" as const } : p
    );
    expect(cullOccludedParts(withGlass)).toHaveLength(27);

    // 16×16×16 spatial chunk partitioning across negative & positive boundaries
    const spreadParts = [
      {
        id: "neg",
        ...createDefaultPart({ position: [-1, 0, 0], color: "#fff", layer: DEFAULT_LAYER_ID }),
      },
      {
        id: "zero",
        ...createDefaultPart({ position: [0, 0, 0], color: "#fff", layer: DEFAULT_LAYER_ID }),
      },
      {
        id: "pos",
        ...createDefaultPart({ position: [16, 0, 0], color: "#fff", layer: DEFAULT_LAYER_ID }),
      },
    ];
    expect(chunkCoordsForPosition([-1, 0, 0])).toEqual([-1, 0, 0]);
    expect(chunkCoordsForPosition([16, 0, 0])).toEqual([1, 0, 0]);
    const chunks = partitionPartsIntoChunks(spreadParts);
    expect(chunks.map((c) => c.key).sort()).toEqual(["-1,0,0", "0,0,0", "1,0,0"]);
  });

  it("applies Yjs events incrementally in O(delta) without full document rebuilds", () => {
    const ydoc = createEmptyYDoc();
    const state = readSceneStateFromYDoc(ydoc);
    const spatialIndex = buildSpatialIndex(state.parts);
    const root = ydoc.getMap(YJS_ROOT_MAP);
    const deltaLog: Array<{ fullSync: boolean; dirtyCount: number }> = [];

    root.observeDeep((events) => {
      const res = applyYjsEventsToSceneState(ydoc, events, state, spatialIndex);
      deltaLog.push({ fullSync: res.fullSync, dirtyCount: res.dirtyPartIds.length });
    });

    const addRes = applyCommandToYDoc(ydoc, {
      type: "add_parts",
      positions: [
        [0, 0, 0],
        [2, 0, 0],
      ],
      color: "#ef4444",
      layer: DEFAULT_LAYER_ID,
    });
    const [id1, id2] = addRes.createdPartIds;
    expect(deltaLog.at(-1)).toEqual({ fullSync: false, dirtyCount: 2 });
    expect(Object.keys(state.parts)).toHaveLength(2);
    expect(getPartIdsAt(spatialIndex, [0, 0, 0])).toEqual([id1]);

    // Update single part color incrementally
    applyCommandToYDoc(ydoc, {
      type: "update_parts",
      ids: [id1!],
      patch: { color: "#10b981" },
    });
    expect(deltaLog.at(-1)?.fullSync).toBe(false);
    expect(state.parts[id1!]?.color).toBe("#10b981");

    // Delete single part incrementally
    applyCommandToYDoc(ydoc, {
      type: "remove_parts",
      ids: [id2!],
    });
    expect(deltaLog.at(-1)?.fullSync).toBe(false);
    expect(state.parts[id2!]).toBeUndefined();
    expect(getPartIdsAt(spatialIndex, [2, 0, 0])).toEqual([]);

    // Bounds update incrementally
    applyCommandToYDoc(ydoc, {
      type: "set_world_bounds",
      bounds: null,
    });
    expect(deltaLog.at(-1)?.fullSync).toBe(false);
    expect(state.bounds).toBeNull();

    // State matches fresh full snapshot
    expect(state).toEqual(readSceneStateFromYDoc(ydoc));
    ydoc.destroy();
  });

  it("persists environmentId and heroCamera through Yjs commands and base64 roundtrips", () => {
    const ydoc = createEmptyYDoc();

    const envRes = applyCommandToYDoc(ydoc, {
      type: "set_environment",
      environmentId: "night",
    });
    expect(envRes.changed).toBe(true);

    const camRes = applyCommandToYDoc(ydoc, {
      type: "set_hero_camera",
      camera: { position: [12, 9, -14], target: [0, 2, 0] },
    });
    expect(camRes.changed).toBe(true);

    const encoded = encodeYDoc(ydoc);
    const decoded = decodeSceneState(encoded);
    expect(decoded.environmentId).toBe("night");
    expect(decoded.heroCamera).toEqual({
      position: [12, 9, -14],
      target: [0, 2, 0],
    });

    const reEncoded = encodeSceneState(decoded);
    const reDecoded = decodeSceneState(reEncoded);
    expect(reDecoded.environmentId).toBe("night");
    expect(reDecoded.heroCamera).toEqual({
      position: [12, 9, -14],
      target: [0, 2, 0],
    });
  });

  it("curates BUILTIN_STAMPS, builds rotated Assemblies with wired parts, and cleans up assembly wires on removal", () => {
    const stamps = listStampDefinitions();
    expect(stamps.map((s) => s.id)).toEqual([
      "tree",
      "rocket",
      "chassis_brick_racer",
      "chassis_marble_maze",
      "chassis_chain_reaction",
      "chassis_patrol_arena",
      "chassis_motor_spinner",
      "chassis_half_adder",
    ]);

    const tree = getStampDefinition("tree");
    expect(tree.placement).toBe("assembly");
    expect(tree.physicsMode).toBe("static");

    const rocket = getStampDefinition("rocket");
    expect(rocket.placement).toBe("assembly");
    expect(rocket.physicsMode).toBe("dynamic");
    expect(rocket.parts[0]?.kind).toBe("thruster");
    expect(rocket.parts[0]?.props).toEqual({
      thrustForce: 420,
      thrustDir: [0, 1, 0],
    });

    const racer = getStampDefinition("chassis_brick_racer");
    expect(racer.placement).toBe("assembly");
    expect(racer.physicsMode).toBe("dynamic");

    const built = buildAssemblyFromStamp(racer, {
      id: "asm_racer_1",
      origin: [4, 0, -2],
      color: "#EF4444",
      material: "glossy",
      layer: DEFAULT_LAYER_ID,
      rotationY: 1,
    });

    expect(built.assembly.id).toBe("asm_racer_1");
    expect(built.assembly.name).toBe("Brick Racer");
    expect(built.assembly.physicsMode).toBe("dynamic");
    expect(built.assembly.transform.position).toEqual([4, 0, -2]);
    expect(Object.keys(built.assembly.parts)).toHaveLength(racer.parts.length);
    // Part 6 had offset [3.5, 0, 0]; rotated +90 deg around Y -> [0, 0, -3.5]
    expect(built.assembly.parts["asm_racer_1_p6"]?.position).toEqual([0, 0, -3.5]);
    expect(built.wires).toEqual([
      {
        fromPartId: "asm_racer_1_p11",
        toPartId: "asm_racer_1_p12",
        fromPort: "out",
        toPort: "in",
        kind: "power",
        label: "IGNITION",
        color: "#EF4444",
      },
    ]);

    // Wiring parts inside an Assembly succeeds via Yjs and removing the Assembly cleans up its wires
    const ydoc = createEmptyYDoc();
    const addAsmRes = applyCommandToYDoc(ydoc, {
      type: "add_assembly",
      assembly: built.assembly,
    });
    expect(addAsmRes.changed).toBe(true);

    const addWireRes = applyCommandToYDoc(ydoc, {
      type: "add_wire",
      ...built.wires[0]!,
    });
    expect(addWireRes.changed).toBe(true);
    expect(Object.keys(readSceneStateFromYDoc(ydoc).wires ?? {})).toHaveLength(1);

    const removeAsmRes = applyCommandToYDoc(ydoc, {
      type: "remove_assembly",
      id: "asm_racer_1",
    });
    expect(removeAsmRes.changed).toBe(true);
    expect(removeAsmRes.removedWireIds).toEqual(addWireRes.createdWireIds);
    expect(readSceneStateFromYDoc(ydoc).assemblies["asm_racer_1"]).toBeUndefined();
    expect(Object.keys(readSceneStateFromYDoc(ydoc).wires ?? {})).toHaveLength(0);
    ydoc.destroy();
  });
});

describe("@blocks/core quantum occupancy", () => {
  const plateYs = [-0.375, -0.125, 0.125, 0.375] as const;

  it("stacks four plates and rejects a brick that occupies the same quanta", () => {
    const state = createDefaultSceneState();
    for (const y of plateYs) {
      const res = applyCommand(state, {
        type: "add_parts",
        positions: [[0, y, 0]],
        kind: "plate",
        scale: [1, 0.25, 1],
        color: "#f8fafc",
        layer: DEFAULT_LAYER_ID,
      });
      expect(res.changed).toBe(true);
    }
    expect(Object.keys(state.parts)).toHaveLength(4);

    const brick = applyCommand(state, {
      type: "add_parts",
      positions: [[0, 0, 0]],
      kind: "cube",
      color: "#ef4444",
      layer: DEFAULT_LAYER_ID,
    });
    expect(brick.changed).toBe(false);
    expect(Object.keys(state.parts)).toHaveLength(4);

    applyCommand(state, { type: "add_layer", id: "layer_2", name: "Overlay" });
    const otherLayer = applyCommand(state, {
      type: "add_parts",
      positions: [[0, 0, 0]],
      kind: "cube",
      color: "#22c55e",
      layer: "layer_2",
    });
    expect(otherLayer.changed).toBe(true);
  });

  it("lets a panel and an adjacent corner post share a layer", () => {
    const state = createDefaultSceneState();
    const panel = applyCommand(state, {
      type: "add_parts",
      positions: [[-0.375, 0, 0]],
      kind: "cube",
      scale: [0.25, 1, 1],
      color: "#cbd5e1",
      layer: DEFAULT_LAYER_ID,
    });
    const post = applyCommand(state, {
      type: "add_parts",
      positions: [[-0.125, 0, 0]],
      kind: "cylinder",
      scale: [0.25, 1, 0.25],
      color: "#94a3b8",
      layer: DEFAULT_LAYER_ID,
    });
    expect(panel.changed).toBe(true);
    expect(post.changed).toBe(true);
    expect(Object.keys(state.parts)).toHaveLength(2);

    const beam = applyCommand(state, {
      type: "add_parts",
      positions: [[1, -0.375, 0]],
      kind: "cube",
      scale: [1, 0.25, 0.25],
      color: "#64748b",
      layer: DEFAULT_LAYER_ID,
    });
    expect(beam.changed).toBe(true);

    const overlappingBeam = applyCommand(state, {
      type: "add_parts",
      positions: [[-0.375, 0, 0]],
      kind: "cube",
      scale: [0.25, 0.25, 0.25],
      color: "#ef4444",
      layer: DEFAULT_LAYER_ID,
    });
    expect(overlappingBeam.changed).toBe(false);
  });

  it("keeps an arch doorway open and the jambs solid", () => {
    const state = createDefaultSceneState();
    expect(
      applyCommand(state, {
        type: "add_parts",
        positions: [[0, 0, 0]],
        kind: "arch",
        color: "#e2e8f0",
        layer: DEFAULT_LAYER_ID,
      }).changed
    ).toBe(true);
    expect(
      applyCommand(state, {
        type: "add_parts",
        positions: [[0.125, -0.375, 0.125]],
        kind: "cube",
        scale: [0.25, 0.25, 0.25],
        color: "#38bdf8",
        layer: DEFAULT_LAYER_ID,
      }).changed
    ).toBe(true);
    expect(
      applyCommand(state, {
        type: "add_parts",
        positions: [[-0.375, -0.375, 0.125]],
        kind: "cube",
        scale: [0.25, 0.25, 0.25],
        color: "#ef4444",
        layer: DEFAULT_LAYER_ID,
      }).changed
    ).toBe(false);
  });

  it("extrudes plates and panels flush, preserving kind, rotation, and scale", () => {
    const state = createDefaultSceneState();
    applyCommand(state, {
      type: "add_parts",
      positions: [[0, -0.375, 0]],
      kind: "plate",
      scale: [1, 0.25, 1],
      rotation: [0, 2, 0],
      color: "#f8fafc",
      layer: DEFAULT_LAYER_ID,
    });
    applyCommand(state, {
      type: "extrude_face",
      start: [0, -0.375, 0],
      direction: [0, 1, 0],
    });
    const plates = Object.values(state.parts);
    expect(plates).toHaveLength(2);
    expect(plates.map((part) => part.position).sort((a, b) => a[1] - b[1])).toEqual([
      [0, -0.375, 0],
      [0, -0.125, 0],
    ]);
    expect(plates.every((part) => part.kind === "plate")).toBe(true);
    expect(plates.every((part) => part.rotation?.[1] === 2)).toBe(true);
    expect(plates.every((part) => part.scale?.[0] === 1 && part.scale?.[1] === 0.25)).toBe(
      true
    );

    applyCommand(state, {
      type: "add_parts",
      positions: [[-0.375, 2, 0]],
      kind: "cube",
      scale: [0.25, 1, 1],
      rotation: [0, 0, 0],
      color: "#cbd5e1",
      layer: DEFAULT_LAYER_ID,
    });
    applyCommand(state, {
      type: "extrude_face",
      start: [-0.375, 2, 0],
      direction: [1, 0, 0],
    });
    const panelCopy = Object.values(state.parts).find(
      (part) => part.position[0] === -0.125 && part.position[1] === 2
    );
    expect(panelCopy?.kind).toBe("cube");
    expect(panelCopy?.scale).toEqual([0.25, 1, 1]);
    expect(panelCopy?.rotation).toEqual([0, 0, 0]);
  });

  it("rejects update_parts moves and scales that enter an occupied quantum cell", () => {
    const state = createDefaultSceneState();
    let seq = 0;
    const genId = () => `occ_${++seq}`;
    applyCommand(
      state,
      {
        type: "add_parts",
        positions: [[0, -0.375, 0]],
        kind: "plate",
        scale: [1, 0.25, 1],
        color: "#f8fafc",
        layer: DEFAULT_LAYER_ID,
      },
      { generateId: genId }
    );
    applyCommand(
      state,
      {
        type: "add_parts",
        positions: [[3, 0, 0]],
        kind: "cube",
        color: "#38bdf8",
        layer: DEFAULT_LAYER_ID,
      },
      { generateId: genId }
    );

    const moved = applyCommand(state, {
      type: "update_parts",
      ids: ["occ_2"],
      patch: { position: [0, -0.375, 0] },
    });
    expect(moved.changed).toBe(false);
    expect(state.parts.occ_2?.position).toEqual([3, 0, 0]);

    const scaled = applyCommand(state, {
      type: "update_parts",
      ids: ["occ_2"],
      patch: { scale: [7, 1, 1] },
    });
    expect(scaled.changed).toBe(false);
    expect(state.parts.occ_2?.scale).toBeUndefined();

    const painted = applyCommand(state, {
      type: "update_parts",
      ids: ["occ_2"],
      patch: { color: "#22c55e" },
    });
    expect(painted.changed).toBe(true);
    expect(state.parts.occ_2?.color).toBe("#22c55e");
  });

  it("flood-fills stacked plates through face contact and keeps the unit-cube walk", () => {
    const state = createDefaultSceneState();
    for (const y of plateYs) {
      applyCommand(state, {
        type: "add_parts",
        positions: [[0, y, 0]],
        kind: "plate",
        scale: [1, 0.25, 1],
        color: "#f8fafc",
        layer: DEFAULT_LAYER_ID,
      });
    }
    applyCommand(state, {
      type: "add_parts",
      positions: [[4, 0, 0], [5, 0, 0]],
      kind: "cube",
      color: "#f8fafc",
      layer: DEFAULT_LAYER_ID,
    });

    applyCommand(state, {
      type: "flood_fill",
      start: [0, -0.375, 0],
      color: "#f97316",
    });
    const plates = Object.values(state.parts).filter((part) => part.kind === "plate");
    expect(plates.every((part) => part.color === "#f97316")).toBe(true);
    expect(
      Object.values(state.parts)
        .filter((part) => part.kind === "cube")
        .every((part) => part.color === "#f8fafc")
    ).toBe(true);

    applyCommand(state, {
      type: "flood_fill",
      start: [4, 0, 0],
      color: "#2563eb",
    });
    expect(
      Object.values(state.parts)
        .filter((part) => part.kind === "cube")
        .every((part) => part.color === "#2563eb")
    ).toBe(true);
  });

  it("passes scale through fill_box and fill_sphere and still reads overlapping documents", () => {
    expect(
      CommandSchema.safeParse({
        type: "fill_box",
        from: [0, 0, 0],
        to: [1, 0, 0],
        color: "#ffffff",
        layer: DEFAULT_LAYER_ID,
        kind: "plate",
        scale: [1, 0.25, 1],
      }).success
    ).toBe(true);
    expect(
      CommandSchema.safeParse({
        type: "fill_sphere",
        center: [0, 0, 0],
        radius: 0,
        color: "#ffffff",
        layer: DEFAULT_LAYER_ID,
        scale: [1, 0.5, 1],
      }).success
    ).toBe(true);

    const state = createDefaultSceneState();
    applyCommand(state, {
      type: "fill_box",
      from: [2, 0, 0],
      to: [2, 0, 0],
      kind: "plate",
      scale: [1, 0.25, 1],
      color: "#ffffff",
      layer: DEFAULT_LAYER_ID,
    });
    expect(Object.values(state.parts)[0]?.scale).toEqual([1, 0.25, 1]);

    state.parts.overlap_a = createDefaultPart({
      position: [0, 0, 0],
      color: "#ffffff",
      layer: DEFAULT_LAYER_ID,
    });
    state.parts.overlap_b = createDefaultPart({
      position: [0, 0, 0],
      color: "#ffffff",
      layer: DEFAULT_LAYER_ID,
    });
    const painted = applyCommand(state, {
      type: "update_parts",
      ids: ["overlap_a"],
      patch: { color: "#ef4444" },
    });
    expect(painted.changed).toBe(true);
    expect(state.parts.overlap_a?.color).toBe("#ef4444");
    expect(state.parts.overlap_b?.position).toEqual([0, 0, 0]);
  });
});
