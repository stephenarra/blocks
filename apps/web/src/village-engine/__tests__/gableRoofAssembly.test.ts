import * as THREE from "three";
import { describe, expect, it, afterEach } from "vitest";

import { mountGableRoof } from "../gableRoofAssembly";
import { createVillageMaterialKit } from "../kit";

describe("mountGableRoof", () => {
  let kit: ReturnType<typeof createVillageMaterialKit> | null = null;

  afterEach(() => {
    kit?.dispose();
    kit = null;
  });

  it("mounts roof mesh and harbor trim in one gable-roof group", () => {
    kit = createVillageMaterialKit();
    const root = new THREE.Group();
    const layout = {
      roofWidth: 0.84,
      roofHeight: 0.42,
      roofDepth: 0.74,
      eaveY: 0.66,
    };

    const assembly = mountGableRoof({
      parent: root,
      width: layout.roofWidth,
      height: layout.roofHeight,
      depth: layout.roofDepth,
      material: kit.thatchRoof,
      eaveY: layout.eaveY,
      kit,
      craft: { harborTrim: true, seed: 42 },
    });

    expect(assembly.name).toBe("gable-roof");
    expect(assembly.rotation.y).toBeCloseTo(Math.PI / 2, 6);
    expect(assembly.getObjectByName("roof-craft")).not.toBeNull();
    expect(assembly.getObjectByName("gable-ends")).not.toBeNull();

    const roofMesh = assembly.children.find(
      (child): child is THREE.Mesh => child instanceof THREE.Mesh
    );
    expect(roofMesh).toBeDefined();
  });

  it("skips trim when harborTrim is false", () => {
    kit = createVillageMaterialKit();
    const root = new THREE.Group();
    const layout = {
      roofWidth: 0.84,
      roofHeight: 0.42,
      roofDepth: 0.74,
      eaveY: 0.66,
    };

    const assembly = mountGableRoof({
      parent: root,
      width: layout.roofWidth,
      height: layout.roofHeight,
      depth: layout.roofDepth,
      material: kit.thatchRoof,
      eaveY: layout.eaveY,
      kit,
      craft: { harborTrim: false, seed: 9 },
    });

    expect(assembly.getObjectByName("roof-craft")).toBeFalsy();
  });
});