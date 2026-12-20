import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import {
  MILL_WHEEL_TARGET_VELOCITY,
  type MillMachineryState,
} from "@blocks/core";

import {
  SLUICE_FOAM_POOL,
  SLUICE_GATE_PANEL_CLOSED_Y,
  SLUICE_LAYER_NAME,
  createSluiceMachineryLayer,
  type SluiceMachineryLayer,
} from "../sluiceMachinery";
import type { ResolvedBuilding, VillagePlan } from "../resolve";
import type { TerrainKind, VillageWorldState } from "../world";

const { mockMills } = vi.hoisted(() => ({
  mockMills: new Map<number, ResolvedBuilding[]>(),
}));

vi.mock("../resolve", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../resolve")>();
  return {
    ...actual,
    resolveWorld(state: VillageWorldState): VillagePlan {
      const base = actual.resolveWorld(state);
      const extra = mockMills.get(state.seed);
      if (!extra || extra.length === 0) return base;
      return {
        ...base,
        buildings: [...base.buildings, ...extra],
      };
    },
  };
});

function makeMillState(seed: number, size = 5): VillageWorldState {
  const terrain: TerrainKind[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => "meadow" as TerrainKind)
  );
  const rows = terrain.map((row) =>
    row.map((kind) => ({ kind, elevation: 0 }))
  );
  return {
    seed,
    size,
    terrain: rows,
    heights: new Map<string, number>(),
    trees: new Set<string>(),
    version: 1,
  };
}

function millBuilding(
  id: string,
  x: number,
  z: number,
  facing = 0
): ResolvedBuilding {
  return {
    id,
    x,
    z,
    height: 2,
    kind: "mill",
    facing,
    paletteIndex: 0,
    baseElevation: 0,
  } as unknown as ResolvedBuilding;
}

function registerMills(seed: number, buildings: ResolvedBuilding[]): void {
  mockMills.set(seed, buildings);
}

describe("createSluiceMachineryLayer", () => {
  it("rebuilds a sluice assembly and interactive paddle for every mill", () => {
    const seed = 901;
    registerMills(seed, [
      millBuilding("mill-1-1", 1, 1),
      millBuilding("mill-3-2", 3, 2, Math.PI / 2),
    ]);
    const scene = new THREE.Group();
    const layer = createSluiceMachineryLayer(scene);
    try {
      const state = makeMillState(seed);
      layer.rebuild(state, 0);

      const root = scene.getObjectByName(SLUICE_LAYER_NAME);
      expect(root).toBeDefined();
      expect(root).toBeInstanceOf(THREE.Group);

      const interactive = layer.getInteractiveMeshes();
      expect(interactive).toHaveLength(2);
      for (const mesh of interactive) {
        expect(mesh).toBeInstanceOf(THREE.Mesh);
        expect(typeof mesh.userData.sluiceMillId).toBe("string");
        expect(mesh.parent).not.toBeNull();
      }
      const ids = interactive
        .map((mesh) => mesh.userData.sluiceMillId as string)
        .sort();
      expect(ids).toEqual(["mill-1-1", "mill-3-2"]);

      const first = layer.getState("mill-1-1");
      const second = layer.getState("mill-3-2");
      expect(first).not.toBeNull();
      expect(second).not.toBeNull();
      expect(first?.sluiceOpen).toBe(true);
      expect(first?.waterLevel).toBe(1);
      expect(second?.sluiceOpen).toBe(true);

      // Every mill mounts its gate, draining raceway, pooled foam and wheel.
      const millRoot = scene.getObjectByName("sluice-mill-mill-1-1");
      expect(millRoot).toBeDefined();
      expect(millRoot?.getObjectByName("sluice-gate-mill-1-1")).toBeDefined();
      expect(
        millRoot?.getObjectByName("sluice-raceway-water-mill-1-1")
      ).toBeDefined();
      expect(
        millRoot?.getObjectByName("sluice-waterwheel-mill-1-1")
      ).toBeDefined();
      for (let i = 0; i < SLUICE_FOAM_POOL; i += 1) {
        expect(
          millRoot?.getObjectByName(`sluice-foam-mill-1-1-${i}`)
        ).toBeDefined();
      }

      // Rebuilding the same plan is idempotent and keeps runtime state.
      layer.toggleAt("mill-1-1");
      expect(layer.getState("mill-1-1")?.sluiceOpen).toBe(false);
      layer.rebuild(state, 0);
      expect(layer.getInteractiveMeshes()).toHaveLength(2);
      expect(layer.getState("mill-1-1")?.sluiceOpen).toBe(false);

      // Removing a mill drops its meshes and interactive paddle.
      registerMills(seed, [millBuilding("mill-3-2", 3, 2, Math.PI / 2)]);
      layer.rebuild(state, 0);
      expect(layer.getInteractiveMeshes()).toHaveLength(1);
      expect(layer.getState("mill-1-1")).toBeNull();
      expect(scene.getObjectByName("sluice-mill-mill-1-1")).toBeUndefined();
      expect(layer.getState("mill-3-2")?.sluiceOpen).toBe(true);
    } finally {
      layer.dispose();
    }
  });

  it("toggles the sluice to drain water, subside foam and coast the wheel", () => {
    const seed = 902;
    registerMills(seed, [millBuilding("mill-drain", 2, 2)]);
    const scene = new THREE.Group();
    const layer = createSluiceMachineryLayer(scene);
    try {
      layer.rebuild(makeMillState(seed), 0);
      const initial = layer.getState("mill-drain") as MillMachineryState;
      expect(initial.sluiceOpen).toBe(true);
      expect(initial.gateHeight).toBe(1);
      expect(initial.waterLevel).toBe(1);
      expect(initial.foamIntensity).toBeGreaterThan(0);
      expect(initial.wheelVelocity).toBeCloseTo(
        MILL_WHEEL_TARGET_VELOCITY,
        5
      );

      const paddle = layer.getInteractiveMeshes()[0]!;
      const openPaddleY = paddle.position.y;
      const millRoot = scene.getObjectByName("sluice-mill-mill-drain")!;
      const water = millRoot.getObjectByName(
        "sluice-raceway-water-mill-drain"
      ) as THREE.Mesh;
      const wheel = millRoot.getObjectByName(
        "sluice-waterwheel-mill-drain"
      ) as THREE.Group;
      expect(water.visible).toBe(true);
      const openWaterScaleZ = water.scale.z;
      const openWheelRotation = wheel.rotation.z;

      // Close the gate.
      expect(layer.toggleAt("mill-drain")).toBe(false);
      expect(layer.getState("mill-drain")?.sluiceOpen).toBe(false);

      layer.update(0.25, 1);
      const draining = layer.getState("mill-drain") as MillMachineryState;
      expect(draining.sluiceOpen).toBe(false);
      expect(draining.gateHeight).toBeLessThan(1);
      expect(draining.gateHeight).toBeGreaterThan(0);
      expect(draining.waterLevel).toBeLessThan(1);
      expect(draining.waterLevel).toBeGreaterThan(0);
      expect(draining.foamIntensity).toBeLessThan(initial.foamIntensity);
      expect(draining.foamIntensity).toBeGreaterThan(0);
      expect(draining.wheelVelocity).toBeGreaterThan(0);
      expect(draining.wheelVelocity).toBeLessThan(initial.wheelVelocity);
      expect(draining.wheelAngle).toBeGreaterThan(initial.wheelAngle);

      // Visuals track the core state: gate lowers, water shortens, wheel coasts.
      expect(paddle.position.y).toBeLessThan(openPaddleY);
      expect(water.scale.z).toBeLessThan(openWaterScaleZ);
      expect(wheel.rotation.z).not.toBeCloseTo(openWheelRotation, 5);

      // Let it settle: raceway drains, foam subsides and wheel coasts near stop.
      for (let i = 0; i < 200; i += 1) {
        layer.update(0.1, 1);
      }
      const drained = layer.getState("mill-drain") as MillMachineryState;
      expect(drained.gateHeight).toBe(0);
      expect(drained.waterLevel).toBe(0);
      expect(drained.foamIntensity).toBe(0);
      expect(drained.wheelVelocity).toBeCloseTo(0, 3);
      expect(water.visible).toBe(false);
      const foamPuff = millRoot.getObjectByName(
        "sluice-foam-mill-drain-0"
      ) as THREE.Mesh;
      expect(foamPuff.visible).toBe(false);

      // Reopen: gate lifts, water refills and wheel spins back up.
      const angleAfterCoast = drained.wheelAngle;
      expect(layer.toggleAt("mill-drain")).toBe(true);
      layer.update(0.1, 1);
      const reopened = layer.getState("mill-drain") as MillMachineryState;
      expect(reopened.sluiceOpen).toBe(true);
      expect(reopened.gateHeight).toBeGreaterThan(0);
      expect(reopened.waterLevel).toBeGreaterThan(0);
      expect(reopened.wheelVelocity).toBeGreaterThan(0);
      expect(reopened.wheelAngle).toBeGreaterThan(angleAfterCoast);
      expect(paddle.position.y).toBeGreaterThan(
        SLUICE_GATE_PANEL_CLOSED_Y + 0.01
      );
      expect(water.visible).toBe(true);
    } finally {
      layer.dispose();
    }
  });

  it("tags interactive meshes with mill ids and toggles the matching mill", () => {
    const seed = 903;
    registerMills(seed, [
      millBuilding("mill-a", 1, 1),
      millBuilding("mill-b", 3, 3),
    ]);
    const scene = new THREE.Group();
    const layer = createSluiceMachineryLayer(scene);
    try {
      layer.rebuild(makeMillState(seed), (x, z) => x * 0 + z * 0 + 1.25);
      const interactive = layer.getInteractiveMeshes();
      expect(interactive).toHaveLength(2);

      const byId = new Map<string, THREE.Mesh>();
      for (const mesh of interactive) {
        const id = mesh.userData.sluiceMillId as string;
        expect(id.length).toBeGreaterThan(0);
        expect(mesh.userData.sluiceGate).toBe(true);
        byId.set(id, mesh);
      }
      expect([...byId.keys()].sort()).toEqual(["mill-a", "mill-b"]);

      // Meshes sit above the sampled surface Y.
      const millA = scene.getObjectByName("sluice-mill-mill-a");
      expect(millA?.position.y).toBeCloseTo(1.25, 5);

      layer.toggleAt("mill-a");
      expect(layer.getState("mill-a")?.sluiceOpen).toBe(false);
      expect(layer.getState("mill-b")?.sluiceOpen).toBe(true);
      expect(layer.toggleAt("missing-mill")).toBeNull();
    } finally {
      layer.dispose();
    }
  });

  it("disposes cleanly and is safe to call twice", () => {
    const seed = 904;
    registerMills(seed, [millBuilding("mill-dispose", 2, 2)]);
    const scene = new THREE.Group();
    const layer: SluiceMachineryLayer =
      createSluiceMachineryLayer(scene);
    layer.rebuild(makeMillState(seed), 0);

    const paddle = layer.getInteractiveMeshes()[0]!;
    let geometryDisposals = 0;
    let materialDisposals = 0;
    paddle.geometry.addEventListener("dispose", () => {
      geometryDisposals += 1;
    });
    const material = paddle.material as THREE.Material;
    material.addEventListener("dispose", () => {
      materialDisposals += 1;
    });

    layer.dispose();
    layer.dispose();

    expect(geometryDisposals).toBe(1);
    expect(materialDisposals).toBe(1);
    expect(scene.getObjectByName(SLUICE_LAYER_NAME)).toBeUndefined();
    expect(scene.children).toHaveLength(0);
    expect(layer.getInteractiveMeshes()).toHaveLength(0);
    expect(layer.getState("mill-dispose")).toBeNull();
    expect(layer.toggleAt("mill-dispose")).toBeNull();

    // Post-dispose calls are no-ops rather than throwing.
    expect(() => layer.update(0.25, 1)).not.toThrow();
    expect(() => layer.rebuild(makeMillState(seed), 0)).not.toThrow();
    expect(layer.getInteractiveMeshes()).toHaveLength(0);
  });
});
