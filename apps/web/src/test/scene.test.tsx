import { expect, it, describe } from "vitest";
import { act } from "react";
import {
  renderWithProviders,
  renderReactThreeWithProvider,
} from "./helpers/test-utils";

import Cubes from "@/components/editor/Cubes";
import Scene from "@/components/editor/Scene";
import { ERASE_MODE } from "@/stores/editor/store";

/**
 * This testing is heavy on store implementation details,
 * but it's difficult to test three.js state and interactions
 */

describe("Cubes", () => {
  it("can add a cube", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.addCubes([
      [0, 0, 0],
      [1, 1, 1],
    ]);

    expect(Object.keys(store.sharedState.cubes).length).toEqual(2);
  });

  it("can remove cubes", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.addCubes([
      [0, 0, 0],
      [1, 1, 1],
    ]);
    const ids = Object.keys(store.sharedState.cubes);
    store.actions.removeCubes([ids[0]]);

    expect(Object.keys(store.sharedState.cubes).length).toEqual(1);
  });

  it("cube meshes are rendered as material-grouped instanced meshes", async () => {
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
    // 2 material groups: matte (2 cubes) + emissive (1 cube)
    expect(instancedMeshes.length).toEqual(2);
    const totalInstances = instancedMeshes.reduce(
      (sum, node) => sum + ((node.instance as { count?: number }).count ?? 0),
      0
    );
    expect(totalInstances).toEqual(3);
  });

  it("groups shaped parts by (kind, material) and applies 90-degree rotations", async () => {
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
    });

    const instancedMeshes = state.renderer.scene.findAll(
      (node) => node.instance.name === "cube"
    );
    // 3 groups: cube:matte (1), wedge:matte (2), arch:matte (1)
    expect(instancedMeshes.length).toEqual(3);

    const wedgeParts = Object.values(state.store.sharedState.cubes).filter(
      (c) => c.kind === "wedge"
    );
    expect(wedgeParts.length).toEqual(2);
    expect(wedgeParts[0]?.rotation).toEqual([0, 1, 0]);
  });

  it("supports Toybox/Studio UI mode and turntable camera controls", () => {
    const { store } = renderWithProviders(<Scene />);
    expect(store.localState.turntableMode).toBe(true);

    store.actions.setUiMode("toybox");
    expect(store.localState.uiMode).toBe("toybox");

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
    expect(Object.keys(store.sharedState.cubes).length).toBeGreaterThan(5);

    store.actions.undo();
    expect(Object.keys(store.sharedState.cubes).length).toBe(0);

    expect(store.localState.soundEnabled).toBe(true);
    store.actions.toggleSound();
    expect(store.localState.soundEnabled).toBe(false);
  });

  it("supports undo and redo via direct Yjs transactions", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.addCubes([[0, 0, 0]]);
    expect(Object.keys(store.sharedState.cubes).length).toEqual(1);

    store.actions.undo();
    expect(Object.keys(store.sharedState.cubes).length).toEqual(0);

    store.actions.redo();
    expect(Object.keys(store.sharedState.cubes).length).toEqual(1);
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

    // add blocks on another layer
    store.actions.setActiveLayer(layers[1]);
    store.actions.addCubes([[1, 1, 1]]);

    const layer1Cubes = Object.values(store.sharedState.cubes).filter(
      (d) => d.layer === layers[0]
    );
    const layer2Cubes = Object.values(store.sharedState.cubes).filter(
      (d) => d.layer === layers[1]
    );
    const layer3Cubes = Object.values(store.sharedState.cubes).filter(
      (d) => d.layer === layers[2]
    );

    expect(Object.keys(store.sharedState.cubes).length).toEqual(2);
    expect(layer1Cubes.length).toEqual(1);
    expect(layer2Cubes.length).toEqual(1);
    expect(layer3Cubes.length).toEqual(0);
  });

  it("can remove a layer", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.addCubes([[0, 0, 0]]);
    store.actions.addLayer();
    const layers = [...store.sharedState.layerOrder];

    // add blocks on another layer
    store.actions.setActiveLayer(layers[1]);
    store.actions.addCubes([[1, 1, 1]]);

    // remove layer
    store.actions.setActiveLayer(layers[0]);
    store.actions.removeLayer(layers[0]);

    expect(store.sharedState.layerOrder.length).toEqual(1);
    expect(Object.keys(store.sharedState.layers).length).toEqual(1);

    // cubes are remove
    expect(Object.keys(store.sharedState.cubes).length).toEqual(1);

    // selected layer is updated
    expect(store.localState.activeLayer).toEqual(layers[1]);
  });

  it("can't delete all layers", () => {
    const { store } = renderWithProviders(<Scene />);
    const layers = [...store.sharedState.layerOrder];
    store.actions.removeLayer(layers[0]);

    expect(store.localState.activeLayer).toEqual(layers[0]);
    expect(store.sharedState.layerOrder).toEqual(layers);
  });

  it("can update a layer", () => {
    const { store } = renderWithProviders(<Scene />);
    const layers = store.sharedState.layerOrder;
    store.actions.updateLayer(layers[0], { name: "Roof" });

    expect(store.sharedState.layers[layers[0]].name).toEqual("Roof");
  });

  it("can't add to a hidden a layer", () => {
    const { store } = renderWithProviders(<Scene />);
    const layers = store.sharedState.layerOrder;
    store.actions.updateLayer(layers[0], { visible: false });

    store.actions.setActiveLayer(layers[0]);
    store.actions.addCubes([[1, 1, 1]]);

    expect(Object.keys(store.sharedState.cubes).length).toEqual(0);
  });
});

describe("Selected", () => {
  it("can select cubes", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.addCubes([
      [0, 0, 0],
      [1, 1, 1],
    ]);
    const cubes = Object.keys(store.sharedState.cubes);
    store.actions.selectCubes([cubes[0]]);

    expect(store.localState.selected).toEqual([cubes[0]]);
  });
  it("can remove cubes", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.addCubes([
      [0, 0, 0],
      [1, 1, 1],
    ]);
    const cubes = Object.keys(store.sharedState.cubes);
    store.actions.selectCubes([cubes[0]]);
    store.actions.removeCubes([cubes[0]]);

    expect(store.localState.selected).toEqual([]);
  });
  it("can switch mode and clear selected", () => {
    const { store } = renderWithProviders(<Scene />);
    store.actions.addCubes([
      [0, 0, 0],
      [1, 1, 1],
    ]);
    const cubes = Object.keys(store.sharedState.cubes);
    store.actions.selectCubes([cubes[0]]);
    store.actions.setMode(ERASE_MODE);

    expect(store.localState.selected).toEqual([]);
  });
});

// describe("Undo/Redo", () => {});
