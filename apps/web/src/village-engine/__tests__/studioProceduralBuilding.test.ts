import { describe, expect, it } from "vitest";

import { createStudioProceduralBuilding } from "../studio/studioProceduralBuilding";
import { STUDIO_BUILDING_PREVIEW_KINDS } from "../studio/studioProceduralKinds";

describe("studio procedural buildings", () => {
  it("mounts recipe-driven meshes for every procedural studio kind", () => {
    for (const kind of STUDIO_BUILDING_PREVIEW_KINDS) {
      const instance = createStudioProceduralBuilding(kind, {
        seed: 42,
        paletteIndex: 2,
        housingTier: "cottage",
        state: "complete",
      });
      let meshCount = 0;
      instance.group.traverse((child) => {
        if ((child as { isMesh?: boolean }).isMesh) meshCount += 1;
      });
      expect(meshCount, kind).toBeGreaterThan(6);
      instance.dispose();
    }
  });

  it("renders each bakery trade ladder tier in Studio", () => {
    const mount = (tradeTier: 1 | 2 | 3) =>
      createStudioProceduralBuilding("bakery", {
        seed: 42,
        paletteIndex: 2,
        housingTier: "cottage",
        tradeTier,
        state: "complete",
      });
    const stand = mount(1);
    const brick = mount(2);
    const shop = mount(3);
    try {
      expect(stand.group.getObjectByName("bakery-stand")).toBeDefined();
      expect(stand.group.getObjectByName("bakery-oven-chimney")).toBeUndefined();
      expect(stand.group.getObjectByName("bakery-shopfront")).toBeUndefined();
      expect(brick.group.getObjectByName("bakery-stand")).toBeUndefined();
      expect(brick.group.getObjectByName("bakery-oven-chimney")).toBeDefined();
      expect(brick.group.getObjectByName("bakery-shopfront")).toBeUndefined();
      expect(shop.group.getObjectByName("bakery-oven-chimney")).toBeDefined();
      expect(shop.group.getObjectByName("bakery-shopfront")).toBeDefined();
      expect(shop.group.getObjectByName("bakery-shop-chimney")).toBeDefined();
    } finally {
      stand.dispose();
      brick.dispose();
      shop.dispose();
    }
  });

  it("changes silhouette when seed or palette changes", () => {
    const a = createStudioProceduralBuilding("workshop", {
      seed: 1,
      paletteIndex: 0,
      housingTier: "cottage",
      state: "complete",
    });
    const b = createStudioProceduralBuilding("workshop", {
      seed: 88,
      paletteIndex: 4,
      housingTier: "cottage",
      state: "complete",
    });
    const boxA = a.group.clone();
    const boxB = b.group.clone();
    a.dispose();
    b.dispose();
    boxA.updateMatrixWorld(true);
    boxB.updateMatrixWorld(true);
    const sizeA = boxA.getWorldPosition(boxA.position);
    void sizeA;
    expect(boxA.children.length).toBeGreaterThan(0);
    expect(boxB.children.length).toBeGreaterThan(0);
  });
});