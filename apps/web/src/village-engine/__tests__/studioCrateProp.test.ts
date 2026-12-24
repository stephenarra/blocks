import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { CRATE_DIMENSIONS } from "../studio/studioCrateExercise";
import { createSlattedCrate } from "../studio/studioCrateProp";

describe("studio slatted wooden crate prop", () => {
  it("builds a real slatted crate with open gaps and iron nails", () => {
    const crate = createSlattedCrate();
    expect(crate.group.name).toBe("StudioSlattedCrate");
    expect(crate.width).toBe(CRATE_DIMENSIONS.width);
    expect(crate.height).toBe(CRATE_DIMENSIONS.height);
    expect(crate.depth).toBe(CRATE_DIMENSIONS.depth);
    expect(crate.group.userData.slattedCrate).toBe(true);

    // Individually constructed slats + posts + braces, not one solid box.
    const meshes = crate.group.children.filter(
      (child): child is THREE.Mesh => child instanceof THREE.Mesh
    );
    expect(meshes.length).toBeGreaterThanOrEqual(22);

    const nails = crate.group.getObjectByName(
      "CrateIronNails"
    ) as THREE.InstancedMesh | undefined;
    expect(nails).toBeInstanceOf(THREE.InstancedMesh);
    expect(nails?.count).toBe(24);

    // Front slatted wall has three separated horizontal boards.
    const frontWall = meshes
      .filter(
        (mesh) =>
          Math.abs(mesh.position.x) < 1e-4 &&
          mesh.position.z > 0.1 &&
          mesh.position.z < 0.12 &&
          !(mesh instanceof THREE.InstancedMesh)
      )
      .sort((a, b) => a.position.y - b.position.y);
    expect(frontWall.length).toBe(3);
    const heights = frontWall.map((mesh) => {
      mesh.geometry.computeBoundingBox();
      return mesh.geometry.boundingBox!.max.y - mesh.geometry.boundingBox!.min.y;
    });
    for (let i = 0; i < frontWall.length; i += 1) {
      expect(heights[i]).toBeGreaterThan(0.045);
      expect(heights[i]).toBeLessThan(0.07);
      if (i > 0) {
        const gap =
          frontWall[i]!.position.y -
          frontWall[i - 1]!.position.y -
          (heights[i]! + heights[i - 1]!) * 0.5;
        expect(gap).toBeGreaterThan(0.008);
      }
    }

    // Bounds rest on the ground (origin at bottom centre) at crate scale.
    const box = new THREE.Box3().setFromObject(crate.group);
    const size = new THREE.Vector3();
    box.getSize(size);
    expect(box.min.y).toBeGreaterThan(-0.015);
    expect(box.min.y).toBeLessThan(0.02);
    expect(size.x).toBeGreaterThan(crate.width - 0.03);
    expect(size.x).toBeLessThan(crate.width + 0.06);
    expect(size.y).toBeGreaterThan(crate.height - 0.03);
    expect(size.y).toBeLessThan(crate.height + 0.04);
    expect(size.z).toBeGreaterThan(crate.depth - 0.03);
    expect(size.z).toBeLessThan(crate.depth + 0.06);

    const materialNames = new Set<string>();
    crate.group.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        const materials = Array.isArray(node.material)
          ? node.material
          : [node.material];
        for (const material of materials) materialNames.add(material.name);
      }
    });
    expect(materialNames.has("CrateSlatPine")).toBe(true);
    expect(materialNames.has("CrateFrameOak")).toBe(true);
    expect(materialNames.has("CrateIronNails")).toBe(true);

    crate.dispose();
    expect(crate.group.children.length).toBe(0);
    expect(() => crate.dispose()).not.toThrow();
  });
});
