import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { BUILDING_DEFINITIONS, composeBuilding } from "../buildingRegistry";
import { createHalfTimberHouse } from "../halfTimberHouse";
import { createVillageMaterialKit } from "../kit";

function bounds(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(root);
}

function countMeshes(root: THREE.Object3D | undefined): number {
  if (!root) return 0;
  let meshes = 0;
  root.traverse((node) => {
    if ((node as THREE.Mesh).isMesh) meshes += 1;
  });
  return meshes;
}

describe("shared half-timber house builder", () => {
  it("grows the live cottage tiers from one hero-grade builder", () => {
    const kit = createVillageMaterialKit();
    try {
      const make = (housingTier: "cottage" | "lodge" | "inn") =>
        createHalfTimberHouse({
          seed: 7,
          kit,
          composition: composeBuilding(BUILDING_DEFINITIONS.cottage, {
            state: "complete",
            scope: "live",
            housingTier,
          }),
          housingTier,
          roofMaterial: kit.thatchRoof,
          includeBase: false,
          lifecycleDressing: false,
          liveScale: true,
          rootName: "live-cottage",
          mergeStatic: false,
        });
      const base = make("cottage");
      const lodge = make("lodge");
      const inn = make("inn");
      const footprint = (group: THREE.Group) => {
        const box = bounds(group);
        const size = box.getSize(new THREE.Vector3());
        return {
          width: size.x,
          depth: size.z,
          centerX: (box.min.x + box.max.x) / 2,
          centerZ: (box.min.z + box.max.z) / 2,
        };
      };
      try {
        for (const house of [base, lodge, inn]) {
          const fp = footprint(house.group);
          expect(fp.width).toBeLessThanOrEqual(1);
          expect(fp.depth).toBeLessThanOrEqual(1);
          expect(Math.abs(fp.centerX)).toBeLessThan(0.02);
          expect(Math.abs(fp.centerZ)).toBeLessThan(0.02);
        }
        expect(base.group.name).toBe("live-cottage");
        expect(base.group.getObjectByName("ground-floor")).toBeDefined();
        expect(base.group.getObjectByName("roof")).toBeDefined();
        expect(base.group.getObjectByName("upper-storey")).toBeUndefined();

        expect(lodge.group.getObjectByName("upper-storey")).toBeDefined();
        expect(lodge.group.getObjectByName("roof-dormer")).toBeDefined();
        expect(lodge.group.getObjectByName("laundry-line")).toBeDefined();
        expect(lodge.group.getObjectByName("cottage-smoke")).toBeDefined();
        expect(inn.group.getObjectByName("second-chimney")).toBeDefined();

        const lodgeWidth =
          bounds(lodge.group).max.x - bounds(lodge.group).min.x;
        const innWidth =
          bounds(inn.group).max.x - bounds(inn.group).min.x;
        expect(innWidth).toBeGreaterThan(lodgeWidth);
        expect(base.group.getObjectByName("courtyard-base")).toBeUndefined();
      } finally {
        base.dispose();
        lodge.dispose();
        inn.dispose();
      }
    } finally {
      kit.dispose();
    }
  });

  it("drops exposed roof carpentry on live map houses while Studio keeps hero framing", () => {
    const kit = createVillageMaterialKit();
    try {
      const liveComposition = composeBuilding(BUILDING_DEFINITIONS.cottage, {
        state: "complete",
        scope: "live",
        housingTier: "lodge",
      });
      const studioComposition = composeBuilding(BUILDING_DEFINITIONS.cottage, {
        state: "complete",
        scope: "studio",
        housingTier: "lodge",
      });
      const live = createHalfTimberHouse({
        seed: 7,
        kit,
        composition: liveComposition,
        housingTier: "lodge",
        roofMaterial: kit.thatchRoof,
        includeBase: false,
        lifecycleDressing: false,
        liveScale: true,
        rootName: "live-cottage",
        mergeStatic: false,
      });
      const studio = createHalfTimberHouse({
        seed: 7,
        kit,
        composition: studioComposition,
        housingTier: "lodge",
        roofMaterial: kit.thatchRoof,
        includeBase: true,
        lifecycleDressing: true,
        liveScale: false,
        rootName: "hero-cottage",
        mergeStatic: false,
      });
      try {
        expect(live.group.getObjectByName("roof")).toBeDefined();
        expect(live.group.getObjectByName("roof-framing")).toBeUndefined();
        expect(live.group.getObjectByName("roof-dormer")).toBeDefined();
        expect(live.group.getObjectByName("lean-to")).toBeDefined();

        expect(studio.group.getObjectByName("roof-framing")).toBeDefined();
        const liveRoofMeshes = countMeshes(
          live.group.getObjectByName("roof")
        );
        const studioRoofMeshes = countMeshes(
          studio.group.getObjectByName("roof")
        );
        expect(studioRoofMeshes - liveRoofMeshes).toBeGreaterThan(20);
      } finally {
        live.dispose();
        studio.dispose();
      }
    } finally {
      kit.dispose();
    }
  });

  it("renders the live inn with the always-on clock landmark on the same house", () => {
    const kit = createVillageMaterialKit();
    try {
      const composition = composeBuilding(BUILDING_DEFINITIONS.inn, {
        state: "complete",
        scope: "live",
      });
      const inn = createHalfTimberHouse({
        seed: 13,
        kit,
        composition,
        housingTier: composition.housingTier,
        roofMaterial: kit.terracottaRoof,
        includeBase: false,
        lifecycleDressing: false,
        liveScale: true,
        rootName: "live-inn",
        mergeStatic: false,
      });
      try {
        expect(inn.group.name).toBe("live-inn");
        expect(inn.group.getObjectByName("ground-floor")).toBeDefined();
        expect(inn.group.getObjectByName("upper-storey")).toBeDefined();
        expect(inn.group.getObjectByName("roof")).toBeDefined();
        expect(inn.group.getObjectByName("inn-clock-tower")).toBeDefined();
        expect(inn.group.getObjectByName("inn-bell-cage")).toBeDefined();
        expect(inn.group.getObjectByName("chimney-smoke")).toBeDefined();
        expect(inn.group.getObjectByName("courtyard-base")).toBeUndefined();
        const innBox = bounds(inn.group);
        expect(innBox.max.x - innBox.min.x).toBeLessThanOrEqual(1);
        expect(innBox.max.z - innBox.min.z).toBeLessThanOrEqual(1);
        expect(innBox.max.y).toBeGreaterThan(1.35);
      } finally {
        inn.dispose();
      }
    } finally {
      kit.dispose();
    }
  });
});
