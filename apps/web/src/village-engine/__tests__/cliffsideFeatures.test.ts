import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  CLIFFSIDE_FEATURES_LAYER_NAME,
  CLIFFSIDE_SURF_POOL,
  createCliffsideFeaturesLayer,
} from "../cliffsideFeatures";
import { resolveWorld } from "../resolve";
import { resolveVillageEnvironment, type VillagePlace } from "../environment";
import { resolveVillageScenePlan } from "../scenePlan";
import { createClassicIslandWorld, createVillageWorld } from "../world";

function meshCount(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((node) => {
    if ((node as THREE.Mesh).isMesh === true) count += 1;
  });
  return count;
}

describe("cliffside features renderer layer", () => {
  it("draws batched cliffs, stairs and rope bridges plus animated surf and waterfall", () => {
    const layer = createCliffsideFeaturesLayer();
    const state = createVillageWorld(42, "cliffside-harbor").getState();
    const plan = resolveVillageScenePlan(
      state,
      resolveVillageEnvironment(state as VillagePlace)
    );

    try {
      layer.sync(state, plan);
      expect(layer.group.name).toBe(CLIFFSIDE_FEATURES_LAYER_NAME);

      const counts = layer.getCounts();
      expect(counts.cliffs).toBeGreaterThan(20);
      expect(counts.stairs).toBeGreaterThanOrEqual(6);
      expect(counts.ropeBridges).toBe(2);
      expect(counts.waterfalls).toBe(1);
      expect(counts.surf).toBeGreaterThan(20);
      expect(counts.surf).toBeLessThanOrEqual(CLIFFSIDE_SURF_POOL);

      // Static geometry is merged, so the whole feature set stays cheap.
      const staticRoot = layer.group.getObjectByName("cliffside-static");
      expect(staticRoot).toBeDefined();
      expect(meshCount(staticRoot!)).toBeGreaterThan(0);
      expect(meshCount(staticRoot!)).toBeLessThanOrEqual(8);

      const surf = layer.group.getObjectByName("cliffside-surf") as
        | THREE.InstancedMesh
        | undefined;
      expect(surf).toBeDefined();
      expect(surf!.count).toBe(counts.surf);
      expect(surf!.visible).toBe(true);

      const waterfallRoot = layer.group.getObjectByName("cliffside-waterfalls");
      expect(waterfallRoot).toBeDefined();
      expect(waterfallRoot!.children.length).toBe(1);
      const waterfallMesh = waterfallRoot!.children[0] as THREE.Mesh;
      const material = waterfallMesh.material as THREE.ShaderMaterial;
      expect(material.name).toBe("cliffside-waterfall");

      // Update is allocation-safe and animates uniforms/matrices. Foam wisps
      // stay small (no oversized rings dominating the channel).
      const before = surf!.instanceMatrix.array.slice(0, 8);
      layer.update(0.016, 1.25, 0.2);
      expect(material.uniforms.uTime!.value).toBeCloseTo(1.25, 6);
      const after = surf!.instanceMatrix.array.slice(0, 8);
      expect(Array.from(after)).not.toEqual(Array.from(before));
      const matrixArray = surf!.instanceMatrix.array as Float32Array;
      for (let i = 0; i < counts.surf; i += 1) {
        const offset = i * 16;
        const scaleX = Math.hypot(
          matrixArray[offset]!,
          matrixArray[offset + 1]!,
          matrixArray[offset + 2]!
        );
        const scaleZ = Math.hypot(
          matrixArray[offset + 8]!,
          matrixArray[offset + 9]!,
          matrixArray[offset + 10]!
        );
        expect(scaleX).toBeGreaterThan(0.01);
        expect(scaleX).toBeLessThan(0.7);
        expect(scaleZ).toBeGreaterThan(0.01);
        expect(scaleZ).toBeLessThan(0.7);
      }
      // Cliffs are built from multiple layered strata per face.
      expect(counts.cliffs).toBeGreaterThan(80);
      // Rope bridge landings reside in the merged static groups.
      expect(meshCount(staticRoot!)).toBeLessThanOrEqual(8);
      expect(counts.ropeBridges).toBe(2);
    } finally {
      layer.dispose();
    }
    // Idempotent disposal frees the layer tree.
    expect(layer.group.children).toHaveLength(0);
    expect(() => layer.dispose()).not.toThrow();
  });

  it("rebuilds a rope bridge when its crossing is damaged so the closed span reads as broken", () => {
    const layer = createCliffsideFeaturesLayer();
    const state = createVillageWorld(42, "cliffside-harbor").getState();
    const planFor = (world: typeof state) =>
      resolveVillageScenePlan(
        world,
        resolveVillageEnvironment(world as VillagePlace)
      );
    const vertexCount = () => {
      let total = 0;
      layer.group
        .getObjectByName("cliffside-static")
        ?.traverse((node) => {
          const mesh = node as THREE.Mesh;
          if (mesh.isMesh) {
            total +=
              mesh.geometry.getAttribute("position")?.count ?? 0;
          }
        });
      return total;
    };
    try {
      layer.sync(state, planFor(state));
      const openVertices = vertexCount();
      const damaged = {
        ...state,
        placements: (state.placements ?? []).map((placement) =>
          placement.kind === "bridge" && placement.id === "bridge:10,15"
            ? { ...placement, status: "damaged" as const }
            : placement
        ),
      };
      layer.sync(damaged, planFor(damaged));
      expect(layer.getCounts().ropeBridges).toBe(2);
      expect(vertexCount()).not.toBe(openVertices);
    } finally {
      layer.dispose();
    }
  });

  it("draws classic-island waterfalls without rock cliffs and cleans up coastal dressing when switching places", () => {
    const layer = createCliffsideFeaturesLayer();
    const island = createClassicIslandWorld(42).getState();
    const cliffside = createVillageWorld(42, "cliffside-harbor").getState();

    const scenePlanFor = (world: typeof cliffside) =>
      resolveVillageScenePlan(
        world,
        resolveVillageEnvironment(world as VillagePlace)
      );

    try {
      layer.sync(island, resolveWorld(island));
      const islandCounts = layer.getCounts();
      // Classic island has gentle walkable hills: waterfalls are explicit, not
      // automatic, and there is no open-sea backdrop, surf, rock cliff strata,
      // stairs or harbor-only rope bridges.
      expect(islandCounts.waterfalls).toBe(0);
      expect(islandCounts.surf).toBe(0);
      expect(islandCounts.cliffs).toBe(0);
      expect(islandCounts.stairs).toBe(0);
      expect(islandCounts.ropeBridges).toBe(0);
      const islandSurf = layer.group.getObjectByName("cliffside-surf") as
        | THREE.InstancedMesh
        | undefined;
      expect(islandSurf?.count ?? 0).toBe(0);
      expect(islandSurf?.visible ?? false).toBe(false);

      layer.sync(cliffside, scenePlanFor(cliffside));
      expect(layer.getCounts().ropeBridges).toBe(2);
      expect(layer.group.getObjectByName("cliffside-surf")).toBeDefined();

      // Demolishing a rope bridge placement rebuilds without that span.
      const edited = {
        ...cliffside,
        placements: (cliffside.placements ?? []).filter(
          (placement) => placement.id !== "bridge:10,15"
        ),
      };
      layer.sync(edited, scenePlanFor(edited));
      expect(layer.getCounts().ropeBridges).toBe(1);

      // Switching back to the classic island clears coastal dressing.
      layer.sync(island, resolveWorld(island));
      expect(layer.getCounts().surf).toBe(0);
      expect(layer.getCounts().stairs).toBe(0);
      expect(layer.getCounts().ropeBridges).toBe(0);
      const surf = layer.group.getObjectByName("cliffside-surf") as
        | THREE.InstancedMesh
        | undefined;
      expect(surf?.count ?? 0).toBe(0);
      expect(surf?.visible ?? false).toBe(false);
    } finally {
      layer.dispose();
    }
  });
});
