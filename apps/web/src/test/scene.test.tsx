import { expect, it, describe } from "vitest";
import { act } from "react";
import {
  createDefaultPart,
  DEFAULT_LAYER_ID,
  dockPolicy,
  getExperienceProfile,
  IDENTITY_TRANSFORM,
  listStampDefinitions,
} from "@blocks/core";
import {
  renderWithProviders,
  renderReactThreeWithProvider,
} from "./helpers/test-utils";

import Cubes from "@/components/editor/Cubes";
import Scene from "@/components/editor/Scene";
import {
  getEditorProfile,
  listEditorProfiles,
} from "@/components/editor/profiles";
import {
  ADVANCED_TOOLS,
  CORE_TOOLS,
  EXPERIMENTAL_TOOLS,
  getVisibleTools,
} from "@/components/editor/tools/registry";
import {
  BUCKET_MODE,
  COLOR_MODE,
  DRAW_MODE,
  ERASE_MODE,
  EXTRUDE_MODE,
  SELECT_MODE,
  SPHERE_MODE,
  STAMP_MODE,
  WIRE_MODE,
} from "@/stores/editor/store";

describe("Parts & Assemblies", () => {
  it("can add a part", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.addCubes([
      [0, 0, 0],
      [1, 1, 1],
    ]);

    expect(Object.keys(store.sharedState.parts).length).toEqual(2);
  });

  it("can remove parts", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.addCubes([
      [0, 0, 0],
      [1, 1, 1],
    ]);
    const ids = Object.keys(store.sharedState.parts);
    store.actions.removeCubes([ids[0]!]);

    expect(Object.keys(store.sharedState.parts).length).toEqual(1);
  });

  it("part meshes are rendered as material-grouped instanced meshes", async () => {
    const state = await renderReactThreeWithProvider(<Cubes />);
    await act(async () => {
      state.store.actions.addCubes([
        [0, 0, 0],
        [1, 1, 1],
      ]);
      state.store.actions.setMaterial("emissive");
      state.store.actions.addCubes([[2, 2, 2]]);
    });

    const instancedMeshes = state.renderer.scene.findAll(
      (node) => node.instance.name === "cube"
    );
    expect(instancedMeshes.length).toEqual(2);
    const totalInstances = instancedMeshes.reduce(
      (sum, node) => sum + ((node.instance as { count?: number }).count ?? 0),
      0
    );
    expect(totalInstances).toEqual(3);
  });

  it("keeps instancing when every part in a batch probe is the same shape", async () => {
    const state = await renderReactThreeWithProvider(
      <Cubes batchOneChunk />
    );
    await act(async () => {
      state.store.actions.addCubes([
        [0, 0, 0],
        [1, 0, 0],
        [2, 0, 0],
      ]);
    });

    const batched = state.renderer.scene.findAll(
      (node) =>
        Boolean((node.instance as { isBatchedMesh?: boolean }).isBatchedMesh)
    );
    expect(batched.length).toEqual(0);
  });

  it("batches one chunk when different shapes share a material", async () => {
    const state = await renderReactThreeWithProvider(
      <Cubes batchOneChunk />
    );
    await act(async () => {
      state.store.actions.addCubes([[0, 0, 0]]);
      state.store.actions.setPartKind("sphere");
      state.store.actions.addCubes([[1, 0, 0]]);
      state.store.actions.setPartKind("wedge");
      state.store.actions.addCubes([[2, 0, 0]]);
    });

    const batched = state.renderer.scene.findAll(
      (node) =>
        Boolean((node.instance as { isBatchedMesh?: boolean }).isBatchedMesh)
    );
    expect(batched.length).toEqual(1);
    expect(batched[0]?.instance.userData.cubes).toHaveLength(3);
    const instanced = state.renderer.scene.findAll(
      (node) =>
        node.instance.name === "cube" &&
        !(node.instance as { isBatchedMesh?: boolean }).isBatchedMesh
    );
    expect(instanced.length).toEqual(0);
  });

  it("groups shaped parts by (kind, material), renders assemblies, and applies 90-degree rotations", async () => {
    const state = await renderReactThreeWithProvider(<Cubes />);
    await act(async () => {
      state.store.actions.addCubes([[0, 0, 0]]);
      state.store.actions.setPartKind("wedge");
      state.store.actions.rotatePart("y", 1);
      state.store.actions.addCubes([
        [1, 0, 0],
        [2, 0, 0],
      ]);
      state.store.actions.setPartKind("arch");
      state.store.actions.addCubes([[3, 0, 0]]);
      state.store.actions.addAssembly({
        id: "bot_1",
        name: "Test Bot",
        parts: {
          body: createDefaultPart({
            position: [0, 0, 0],
            color: "#ef4444",
            layer: DEFAULT_LAYER_ID,
            kind: "dome",
          }),
        },
        transform: { ...IDENTITY_TRANSFORM, position: [5, 0, 5] },
        physicsMode: "dynamic",
      });
    });

    const instancedMeshes = state.renderer.scene.findAll(
      (node) => node.instance.name === "cube"
    );
    // 3 main grid groups + 1 assembly instanced group
    expect(instancedMeshes.length).toEqual(4);

    const assemblyGroup = state.renderer.scene.findAll(
      (node) => node.instance.name === "assembly:bot_1"
    );
    expect(assemblyGroup.length).toEqual(1);

    const wedgeParts = Object.values(state.store.sharedState.parts).filter(
      (c) => c.kind === "wedge"
    );
    expect(wedgeParts.length).toEqual(2);
    expect(wedgeParts[0]?.rotation).toEqual([0, 1, 0]);
  });

  it("supports Lite/Studio UI mode and turntable camera controls", () => {
    const { store } = renderWithProviders(<Scene />);
    expect(store.localState.turntableMode).toBe(true);

    store.actions.setUiMode("lite");
    expect(store.localState.uiMode).toBe("lite");

    store.actions.setTurntableMode(false);
    expect(store.localState.turntableMode).toBe(false);

    store.actions.recenterCamera();
    expect(store.localState.cameraAction?.type).toBe("recenter");

    store.actions.orbitCameraYaw(0.5);
    expect(store.localState.cameraAction?.type).toBe("orbit_yaw");
    expect(store.localState.cameraAction?.deltaYaw).toBe(0.5);
  });

  it("places a multi-part Kitbash Stamp atomically and toggles sound", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.setStampId("tree");
    store.actions.placeStamp([5, 0, 5]);
    expect(Object.keys(store.sharedState.assemblies).length).toBe(1);

    store.actions.undo();
    expect(Object.keys(store.sharedState.assemblies).length).toBe(0);

    expect(store.localState.soundEnabled).toBe(true);
    store.actions.toggleSound();
    expect(store.localState.soundEnabled).toBe(false);

    expect(store.localState.playMode).toBe(false);
    expect(store.localState.executionMode).toBe("edit");
    expect(store.sharedState.workspaceMode).toBe("lab");
    store.actions.togglePlayMode();
    expect(store.localState.playMode).toBe(true);
    expect(store.localState.executionMode).toBe("test");
    store.actions.setExecutionMode("live");
    expect(store.localState.executionMode).toBe("live");
    expect(store.localState.playMode).toBe(true);
    store.actions.setWorkspaceMode("sculpt");
    expect(store.sharedState.workspaceMode).toBe("sculpt");
    expect(store.localState.playMode).toBe(false);
    expect(store.localState.executionMode).toBe("edit");
    store.actions.setPlayMode(true);
    expect(store.localState.playMode).toBe(true);
    expect(store.localState.executionMode).toBe("test");
  });

  it("supports undo and redo via direct Yjs transactions", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.addCubes([[0, 0, 0]]);
    expect(Object.keys(store.sharedState.parts).length).toEqual(1);

    store.actions.undo();
    expect(Object.keys(store.sharedState.parts).length).toEqual(0);

    store.actions.redo();
    expect(Object.keys(store.sharedState.parts).length).toEqual(1);
  });
});

describe("Layers", () => {
  it("can add a layer", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.addCubes([[0, 0, 0]]);
    store.actions.addLayer();
    store.actions.addLayer();
    const layers = store.sharedState.layerOrder;
    expect(layers.length).toEqual(3);

    store.actions.setActiveLayer(layers[1]!);
    store.actions.addCubes([[1, 1, 1]]);

    const layer1Parts = Object.values(store.sharedState.parts).filter(
      (d) => d.layer === layers[0]
    );
    const layer2Parts = Object.values(store.sharedState.parts).filter(
      (d) => d.layer === layers[1]
    );
    const layer3Parts = Object.values(store.sharedState.parts).filter(
      (d) => d.layer === layers[2]
    );

    expect(Object.keys(store.sharedState.parts).length).toEqual(2);
    expect(layer1Parts.length).toEqual(1);
    expect(layer2Parts.length).toEqual(1);
    expect(layer3Parts.length).toEqual(0);
  });

  it("can remove a layer", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.addCubes([[0, 0, 0]]);
    store.actions.addLayer();
    const layers = [...store.sharedState.layerOrder];

    store.actions.setActiveLayer(layers[1]!);
    store.actions.addCubes([[1, 1, 1]]);

    store.actions.setActiveLayer(layers[0]!);
    store.actions.removeLayer(layers[0]!);

    expect(store.sharedState.layerOrder.length).toEqual(1);
    expect(Object.keys(store.sharedState.layers).length).toEqual(1);
    expect(Object.keys(store.sharedState.parts).length).toEqual(1);
    expect(store.localState.activeLayer).toEqual(layers[1]);
  });

  it("can't delete all layers", () => {
    const { store } = renderWithProviders(<Scene />);
    const layers = [...store.sharedState.layerOrder];
    store.actions.removeLayer(layers[0]!);

    expect(store.localState.activeLayer).toEqual(layers[0]);
    expect(store.sharedState.layerOrder).toEqual(layers);
  });

  it("can update a layer", () => {
    const { store } = renderWithProviders(<Scene />);
    const layers = store.sharedState.layerOrder;
    store.actions.updateLayer(layers[0]!, { name: "Roof" });

    expect(store.sharedState.layers[layers[0]!]?.name).toEqual("Roof");
  });

  it("can't add to a hidden layer", () => {
    const { store } = renderWithProviders(<Scene />);
    const layers = store.sharedState.layerOrder;
    store.actions.updateLayer(layers[0]!, { visible: false });

    store.actions.setActiveLayer(layers[0]!);
    store.actions.addCubes([[1, 1, 1]]);

    expect(Object.keys(store.sharedState.parts).length).toEqual(0);
  });
});

describe("Selected", () => {
  it("can select parts", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.addCubes([
      [0, 0, 0],
      [1, 1, 1],
    ]);
    const parts = Object.keys(store.sharedState.parts);
    store.actions.selectCubes([parts[0]!]);

    expect(store.localState.selected).toEqual([parts[0]]);
  });
  it("can remove selected parts", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.addCubes([
      [0, 0, 0],
      [1, 1, 1],
    ]);
    const parts = Object.keys(store.sharedState.parts);
    store.actions.selectCubes([parts[0]!]);
    store.actions.removeCubes([parts[0]!]);

    expect(store.localState.selected).toEqual([]);
  });
  it("can switch mode and clear selected", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.addCubes([
      [0, 0, 0],
      [1, 1, 1],
    ]);
    const parts = Object.keys(store.sharedState.parts);
    store.actions.selectCubes([parts[0]!]);
    store.actions.setMode(ERASE_MODE);

    expect(store.localState.selected).toEqual([]);
  });
});

describe("3D Brush Strokes, Workplane & Tool Tiers", () => {
  it("coalesces a continuous 3D brush stroke into a single undo/redo step", () => {
    const { store } = renderWithProviders(<Scene />);

    // Stream 3 live cells in a single brush stroke
    store.actions.addCubes([[0, 0, 0]], undefined, {
      captureUndo: false,
      pitchStep: 0,
    });
    store.actions.addCubes([[1, 0, 0]], undefined, {
      captureUndo: false,
      pitchStep: 1,
    });
    store.actions.addCubes([[2, 0, 0]], undefined, {
      captureUndo: false,
      pitchStep: 2,
    });
    store.actions.endStroke();

    expect(Object.keys(store.sharedState.parts).length).toBe(3);

    // One undo reverts the entire stroke
    store.actions.undo();
    expect(Object.keys(store.sharedState.parts).length).toBe(0);

    // One redo restores the entire stroke
    store.actions.redo();
    expect(Object.keys(store.sharedState.parts).length).toBe(3);
  });

  it("manages workplane elevation, build drag style, and focus-on-target camera", () => {
    const { store } = renderWithProviders(<Scene />);
    expect(store.localState.workplaneY).toBe(0);
    expect(store.localState.buildDragStyle).toBe("sculpt");

    store.actions.stepWorkplaneY(3);
    expect(store.localState.workplaneY).toBe(3);
    store.actions.stepWorkplaneY(-10);
    expect(store.localState.workplaneY).toBe(0);

    store.actions.setBuildDragStyle("box");
    expect(store.localState.buildDragStyle).toBe("box");

    store.actions.focusCamera([4, 2, -3]);
    expect(store.localState.cameraAction?.type).toBe("focus");
    expect(store.localState.cameraAction?.target).toEqual([4, 2, -3]);
  });

  it("partitions tools into core, advanced, and experimental tiers with Labs toggle", () => {
    const { store } = renderWithProviders(<Scene />);

    expect(CORE_TOOLS.map((t) => t.id)).toEqual([
      SELECT_MODE,
      DRAW_MODE,
      COLOR_MODE,
      ERASE_MODE,
      STAMP_MODE,
    ]);
    expect(ADVANCED_TOOLS.map((t) => t.id)).toEqual([
      WIRE_MODE,
      BUCKET_MODE,
      EXTRUDE_MODE,
    ]);
    expect(EXPERIMENTAL_TOOLS.map((t) => t.id)).toContain(SPHERE_MODE);

    expect(getVisibleTools(false).some((t) => t.id === SPHERE_MODE)).toBe(false);
    expect(getVisibleTools(true).some((t) => t.id === SPHERE_MODE)).toBe(true);

    // Disabling Labs while on an experimental tool safely returns to Build
    store.actions.setShowExperimentalTools(true);
    store.actions.setMode(SPHERE_MODE);
    expect(store.localState.mode).toBe(SPHERE_MODE);

    store.actions.setShowExperimentalTools(false);
    expect(store.localState.mode).toBe(DRAW_MODE);
  });

  it("supports Curated Stamps/Assemblies, Assembly editing, Stretch X/Y/Z, Duplicate, and Eyedropper", () => {
    const { store } = renderWithProviders(<Scene />);

    // 8 curated stamps split across props/vehicles (assemblies) and playable kits (parts)
    const allStamps = listStampDefinitions();
    expect(allStamps.map((s) => s.id)).toEqual([
      "tree",
      "rocket",
      "chassis_brick_racer",
      "chassis_marble_maze",
      "chassis_chain_reaction",
      "chassis_patrol_arena",
      "chassis_motor_spinner",
      "chassis_half_adder",
    ]);
    expect(listStampDefinitions("kit")).toHaveLength(5);

    // Stamping Tree creates 1 static Assembly (0 loose grid parts)
    store.actions.placeStamp([2, 0, 3], "tree");
    const assemblyIds = Object.keys(store.sharedState.assemblies);
    expect(assemblyIds).toHaveLength(1);
    expect(Object.keys(store.sharedState.parts)).toHaveLength(0);
    const treeAsm = store.sharedState.assemblies[assemblyIds[0]!]!;
    expect(treeAsm.name).toBe("Tree");
    expect(treeAsm.physicsMode).toBe("static");
    expect(Object.keys(treeAsm.parts)).toHaveLength(8);

    // Select, nudge, rotate, toggle physicsMode, and ungroup the Assembly
    store.actions.selectAssembly(treeAsm.id);
    expect(store.localState.selectedAssemblyId).toBe(treeAsm.id);

    store.actions.nudgeSelectedAssembly([1, 0, -1]);
    expect(store.sharedState.assemblies[treeAsm.id]?.transform.position).toEqual([3, 0, 2]);

    store.actions.setSelectedAssemblyPhysicsMode("dynamic");
    expect(store.sharedState.assemblies[treeAsm.id]?.physicsMode).toBe("dynamic");

    store.actions.rotateSelectedAssembly("y", 1);
    store.actions.ungroupSelectedAssembly();
    expect(Object.keys(store.sharedState.assemblies)).toHaveLength(0);
    expect(Object.keys(store.sharedState.parts)).toHaveLength(8);
    expect(store.localState.selected).toHaveLength(8);
    expect(store.localState.selectedAssemblyId).toBeNull();

    // Stamping Marble Run creates loose parts in sharedState.parts
    store.actions.reset();
    store.actions.placeStamp([0, 0, 0], "chassis_marble_maze");
    expect(Object.keys(store.sharedState.assemblies)).toHaveLength(0);
    expect(Object.keys(store.sharedState.parts).length).toBeGreaterThan(8);

    // Stamping Brick Racer creates 1 dynamic Assembly + preserved ignition wire
    store.actions.reset();
    store.actions.placeStamp([0, 0, 0], "chassis_brick_racer");
    const [racerId] = Object.keys(store.sharedState.assemblies);
    expect(racerId).toBeDefined();
    expect(store.sharedState.assemblies[racerId!]?.physicsMode).toBe("dynamic");
    expect(Object.keys(store.sharedState.wires ?? {})).toHaveLength(1);

    // Ungrouping Brick Racer preserves and remaps its ignition wire
    store.actions.selectAssembly(racerId!);
    store.actions.ungroupSelectedAssembly();
    expect(Object.keys(store.sharedState.assemblies)).toHaveLength(0);
    const remappedWires = Object.values(store.sharedState.wires ?? {});
    expect(remappedWires).toHaveLength(1);
    expect(store.sharedState.parts[remappedWires[0]!.fromPartId]).toBeDefined();
    expect(store.sharedState.parts[remappedWires[0]!.toPartId]).toBeDefined();

    // Reset & test Stretch + Duplicate + Eyedropper on a single part
    store.actions.reset();
    store.actions.setColor("#ef4444");
    store.actions.setMaterial("metallic");
    store.actions.setPartKind("wedge");
    store.actions.addCubes([[0, 0, 0]]);

    const [id] = Object.keys(store.sharedState.parts);
    store.actions.selectCubes([id!]);

    // Stretch X: 1 -> 2, Stretch Z: 1 -> 3
    store.actions.stretchSelected("x");
    expect(store.sharedState.parts[id!]?.scale).toEqual([2, 1, 1]);
    store.actions.stretchSelected("z", 3);
    expect(store.sharedState.parts[id!]?.scale).toEqual([2, 1, 3]);

    // Duplicate upward preserves scale, color, kind, material and selects the copy
    store.actions.duplicateSelected();
    expect(Object.keys(store.sharedState.parts).length).toBe(2);
    const copyId = store.localState.selected[0]!;
    expect(copyId).not.toBe(id);
    expect(store.sharedState.parts[copyId]?.position).toEqual([0, 1, 0]);
    expect(store.sharedState.parts[copyId]?.scale).toEqual([2, 1, 3]);

    // Eyedropper picks color/material/kind from selected part
    store.actions.selectCubes([]);
    store.actions.setColor("#000000");
    store.actions.setPartKind("cube");
    store.actions.selectCubes([copyId]);
    store.actions.pickFromSelected();
    expect(store.localState.color).toBe("#ef4444");
    expect(store.localState.partKind).toBe("wedge");
    expect(store.localState.material).toBe("metallic");
  });

  it("switches cleanly between Lite and Studio editor profiles", () => {
    const { store } = renderWithProviders(<Scene />);

    const profiles = listEditorProfiles();
    expect(profiles.map((p) => p.id)).toEqual(["lite", "studio"]);

    const lite = getEditorProfile("lite");
    const studio = getEditorProfile("studio");
    expect(getEditorProfile().id).toBe("studio");
    expect(lite.experience).toBe(getExperienceProfile("lite"));
    expect(studio.experience).toBe(getExperienceProfile("studio"));
    expect(lite.description).toBe(lite.experience.summary);
    expect(studio.description).toBe(studio.experience.summary);
    expect(studio.label).toBe(studio.experience.label);
    expect(lite.allowSubGrid).toBe(dockPolicy(lite.experience).proportion);
    expect(lite.allowLayers).toBe(dockPolicy(lite.experience).reveal.layers);
    expect(studio.allowSubGrid).toBe(dockPolicy(studio.experience).proportion);
    expect(studio.allowLayers).toBe(dockPolicy(studio.experience).reveal.layers);
    expect(lite.allowSubGrid).toBe(false);
    expect(studio.allowLayers).toBe(true);

    store.actions.setDetailScale(0.25);
    store.actions.setUiMode("lite");
    expect(store.localState.uiMode).toBe("lite");
    expect(store.localState.detailScale).toBe(1);

    store.actions.setUiMode("studio");
    expect(store.localState.uiMode).toBe("studio");
  });
});
