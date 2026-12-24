import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  COAST_BACKDROP_DRAW_BUDGET,
  COAST_BACKDROP_LAYER_NAME,
  COAST_ROCK_GROUP_NAME,
  COAST_ROCK_SPEC_COUNT,
  COAST_SEA_FADE_END,
  COAST_SEA_FADE_START,
  COAST_SEA_MESH_NAME,
  COAST_SEA_Y,
  createCoastBackdropLayer,
} from "../coastBackdrop";
import { createClassicIslandWorld, createVillageWorld } from "../world";

function meshCount(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((node) => {
    if ((node as THREE.Mesh).isMesh === true) count += 1;
  });
  return count;
}

function finiteBounds(root: THREE.Object3D): boolean {
  let finite = true;
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh !== true) return;
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    if (!box) {
      finite = false;
      return;
    }
    for (const value of [
      box.min.x,
      box.min.y,
      box.min.z,
      box.max.x,
      box.max.y,
      box.max.z,
    ]) {
      if (!Number.isFinite(value)) finite = false;
    }
  });
  return finite;
}

describe("cliffside coast backdrop layer", () => {
  it("draws only the continuous open sea — no distant cliffs or sea-rock ring", () => {
    const layer = createCoastBackdropLayer();
    const state = createVillageWorld(42, "cliffside-harbor").getState();

    try {
      layer.sync(state);
      expect(layer.group.name).toBe(COAST_BACKDROP_LAYER_NAME);
      const counts = layer.getCounts();
      expect(counts.active).toBe(true);
      expect(counts.rocks).toBe(0);
      expect(counts.foamArcs).toBe(0);
      expect(counts.drawables).toBeGreaterThan(0);
      expect(counts.drawables).toBeLessThanOrEqual(COAST_BACKDROP_DRAW_BUDGET);

      const sea = layer.group.getObjectByName(COAST_SEA_MESH_NAME) as
        | THREE.Mesh
        | undefined;
      expect(sea).toBeDefined();
      expect(sea!.position.y).toBeCloseTo(COAST_SEA_Y, 5);
      const seaMaterial = sea!.material as THREE.ShaderMaterial;
      expect(seaMaterial.transparent).toBe(false);
      expect(seaMaterial.fragmentShader).toContain("uFadeStart");
      expect(seaMaterial.fragmentShader).toContain("uFadeEnd");
      expect(seaMaterial.fragmentShader).toContain("paperFade");
      expect(seaMaterial.uniforms.uFadeStart!.value).toBe(COAST_SEA_FADE_START);
      expect(seaMaterial.uniforms.uFadeEnd!.value).toBe(COAST_SEA_FADE_END);

      // Distant decorative headland/horizon rings were removed; playable cliffs
      // are rendered by the place-derived cliffside features layer instead.
      expect(
        layer.group.children.some((child) =>
          /headland|horizon/i.test(child.name)
        )
      ).toBe(false);
      layer.group.traverse((node) => {
        expect(/headland|horizon/i.test(node.name)).toBe(false);
      });

      const rocks = layer.group.getObjectByName(COAST_ROCK_GROUP_NAME);
      expect(rocks).toBeUndefined();
      expect(COAST_ROCK_SPEC_COUNT).toBe(0);
    } finally {
      layer.dispose();
    }
    expect(layer.group.children).toHaveLength(0);
    expect(() => layer.dispose()).not.toThrow();
  });

  it("stays empty on classic saves and cleans up when switching presets", () => {
    const layer = createCoastBackdropLayer();
    const island = createClassicIslandWorld(42).getState();
    const cliffside = createVillageWorld(42, "cliffside-harbor").getState();

    try {
      layer.sync(island);
      expect(layer.getCounts()).toEqual({
        active: false,
        rocks: 0,
        foamArcs: 0,
        drawables: 0,
      });
      expect(meshCount(layer.group)).toBe(0);

      layer.sync(cliffside);
      expect(layer.getCounts().active).toBe(true);
      expect(meshCount(layer.group)).toBeGreaterThan(0);

      // A terrain edit rebuilds the layer without leaking stale water rocks or
      // null materials (foam material is retained across rebuilds).
      const edited = {
        ...cliffside,
        terrain: cliffside.terrain.map((row) =>
          row.map((cell) => ({ ...cell }))
        ),
      };
      edited.terrain[0]![0] = { ...edited.terrain[0]![0]!, kind: "meadow" };
      expect(() => layer.sync(edited)).not.toThrow();
      expect(layer.getCounts().active).toBe(true);
      layer.group.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.isMesh !== true) return;
        expect(mesh.material).toBeTruthy();
        expect(Array.isArray(mesh.material)).toBe(false);
      });
      expect(() =>
        layer.update(0.016, 1, 0, "bloom")
      ).not.toThrow();

      layer.sync(island);
      expect(layer.getCounts().active).toBe(false);
      expect(meshCount(layer.group)).toBe(0);
    } finally {
      layer.dispose();
    }
    expect(layer.group.children).toHaveLength(0);
    expect(() => layer.dispose()).not.toThrow();
  });

  it("animates time, season and foam safely for an isolated layer", () => {
    const layer = createCoastBackdropLayer();
    const state = createVillageWorld(42, "cliffside-harbor").getState();
    const camera = new THREE.PerspectiveCamera(38, 1.6, 0.1, 240);

    try {
      layer.sync(state);
      const sea = layer.group.getObjectByName(COAST_SEA_MESH_NAME) as THREE.Mesh;
      const seaMaterial = sea.material as THREE.ShaderMaterial;
      const foamMeshes: THREE.Mesh[] = [];
      layer.group.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if ((mesh.material as THREE.Material)?.name === "coast-foam-arcs") {
          foamMeshes.push(mesh);
        }
      });
      expect(foamMeshes).toHaveLength(0);

      expect(() => {
        layer.update(0.016, 1.25, 0.2, "bloom");
        layer.update(0.016, 2.5, 0.8, "winter");
        layer.update(0.016, 3.75, 0, "high_water");
      }).not.toThrow();
      expect(seaMaterial.uniforms.uTime!.value).toBeCloseTo(3.75, 6);
      expect(seaMaterial.uniforms.uDusk!.value).toBeCloseTo(0, 6);

      // The layer stays anchored around the island for every orbit yaw; no
      // retired distant headland roots remain to sink or reveal.
      camera.position.set(90, 40, -70);
      expect(() => layer.update(0.016, 4, 0, "bloom", camera)).not.toThrow();
      camera.position.set(21.7, 3.9, 0);
      expect(() => layer.update(0.016, 5, 0, "bloom", camera)).not.toThrow();
      expect(layer.group.children.some((child) => /headland/i.test(child.name))).toBe(
        false
      );
    } finally {
      layer.dispose();
    }
  });
});
