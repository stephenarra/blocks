import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  ATMOSPHERE_SPRAY_POOL,
  createAtmosphereLayer,
} from "../atmosphere";
import { resolveWorld } from "../resolve";
import { createClassicIslandWorld, createVillageWorld } from "../world";

describe("village atmosphere layer", () => {
  it("mounts cliffside gulls and shore spray only on the harbor preset", () => {
    const layer = createAtmosphereLayer(24);
    const classic = createClassicIslandWorld(42).getState();
    const cliffside = createVillageWorld(42, "cliffside-harbor").getState();

    try {
      layer.sync(classic, resolveWorld(classic));
      const gulls = layer.group.getObjectByName("atmosphere-cliffside-gulls");
      const spray = layer.group.getObjectByName(
        "atmosphere-cliffside-spray"
      ) as THREE.Group | undefined;
      expect(gulls?.visible).toBe(false);
      const classicSpray = spray?.getObjectByName("atmosphere-spray-motes") as
        | THREE.InstancedMesh
        | undefined;
      expect(classicSpray?.count ?? 0).toBe(0);

      layer.sync(cliffside, resolveWorld(cliffside));
      expect(gulls?.visible).toBe(true);
      const cliffsideSpray = spray?.getObjectByName(
        "atmosphere-spray-motes"
      ) as THREE.InstancedMesh | undefined;
      expect(cliffsideSpray).toBeDefined();
      expect(cliffsideSpray!.count).toBeGreaterThan(0);
      expect(cliffsideSpray!.count).toBeLessThanOrEqual(ATMOSPHERE_SPRAY_POOL);

      // Update moves spray matrices and keeps gulls finite; repeated updates
      // are allocation-safe and do not throw.
      const before = cliffsideSpray!.instanceMatrix.array.slice(0, 8);
      expect(() => {
        layer.update(0.016, 1.25, false, "bloom");
        layer.update(0.016, 2.5, true, "bloom");
      }).not.toThrow();
      const after = cliffsideSpray!.instanceMatrix.array.slice(0, 8);
      expect(Array.from(after)).not.toEqual(Array.from(before));
      layer.group.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        expect(Number.isFinite(mesh.position.x)).toBe(true);
        expect(Number.isFinite(mesh.position.y)).toBe(true);
        expect(Number.isFinite(mesh.position.z)).toBe(true);
      });
    } finally {
      layer.dispose();
    }
    expect(layer.group.children).toHaveLength(0);
    expect(() => layer.dispose()).not.toThrow();
  });
});
