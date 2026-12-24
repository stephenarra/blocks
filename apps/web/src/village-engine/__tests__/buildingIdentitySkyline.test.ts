import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  BUILDING_DEFINITIONS,
  BUILDING_KINDS,
  composeBuilding,
  type BuildingKind,
} from "../buildingRegistry";
import {
  createVillageMeshLayer,
  type SimBuildingVisual,
} from "../buildings";
import { createVillageMaterialKit } from "../kit";
import { createHalfTimberHouse } from "../halfTimberHouse";
import { resolveWorld } from "../resolve";
import { createVillageWorld } from "../world";

const SKYLINE_LANDMARKS: Partial<Record<BuildingKind, string>> = {
  chapel: "chapel-steeple",
  inn: "inn-bell-cage",
  windmill: "windmill-sails",
  lighthouse: "lighthouse-lantern",
  tower: "tower-hat",
  market: "market-canopy",
  bakery: "bakery-oven-chimney",
  workshop: "workshop-lumber-rack",
  boathouse: "boathouse-ridge-beam",
  mill: "mill-waterwheel",
  smokehouse: "smokehouse-tier2-shed",
  kiln: "kiln-tier2-brick",
};

const MIN_SKYLINE_HEIGHT: Partial<Record<BuildingKind, number>> = {
  chapel: 1.9,
  inn: 1.35,
  windmill: 1.75,
  lighthouse: 2.5,
  tower: 2.2,
  mill: 1.2,
};

function bounds(root: THREE.Object3D): THREE.Box3 {
  root.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(root);
}

function heightFromGround(container: THREE.Object3D): number {
  const box = bounds(container);
  return box.max.y - container.position.y;
}

function findDeep(root: THREE.Object3D, name: string): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((node) => {
    if (node.name === name) found = node;
  });
  return found;
}

describe("building identity skyline landmarks", () => {
  const mountEveryKind = () => {
    const state = createVillageWorld(42).getState();
    const template = resolveWorld(state).buildings[0]!;
    const buildings = BUILDING_KINDS.map((kind, i) => ({
      ...template,
      id: `${kind}-skyline`,
      kind,
      x: i % state.size,
      z: Math.floor(i / state.size),
      facing: Math.PI / 2,
      height: 1,
    }));
    const layer = createVillageMeshLayer();
    const visuals = new Map<string, SimBuildingVisual>();
    for (const building of buildings) {
      visuals.set(`${building.x},${building.z}`, {
        lifecycle: "complete",
        wear: { age: 0.2, overgrowth: 0.1 },
        season: "bloom",
      });
    }
    layer.setSimBuildingVisuals(visuals);
    layer.sync(state, { buildings, paths: [], gardens: [] });
    // Settle pop-in so bounds measure the authored silhouette, not the spring.
    layer.update(0.5, 0.5, false);
    return { layer, buildings };
  };

  it("mounts named far-read landmarks on civic and skyline kinds", () => {
    const { layer, buildings } = mountEveryKind();
    try {
      for (const building of buildings) {
        const landmark = SKYLINE_LANDMARKS[building.kind];
        if (!landmark) continue;
        const container = layer.group.getObjectByName(`building-${building.id}`);
        expect(container, building.kind).toBeDefined();
        expect(
          findDeep(container!, landmark),
          `${building.kind} missing ${landmark}`
        ).not.toBeNull();
      }
    } finally {
      layer.dispose();
    }
  });

  it("live inn mesh clears domestic skyline band", () => {
    const kit = createVillageMaterialKit();
    try {
      const composition = composeBuilding(BUILDING_DEFINITIONS.inn, {
        state: "complete",
      });
      const inn = createHalfTimberHouse({
        seed: 7,
        kit,
        composition,
        housingTier: composition.housingTier,
        roofMaterial: kit.terracottaRoof,
        porchSide: "right",
        includeBase: false,
        lifecycleDressing: false,
        liveScale: true,
        rootName: "live-inn",
        mergeStatic: false,
      });
      const box = bounds(inn.group);
      const bellCage = inn.group.getObjectByName("inn-bell-cage");
      const clockTower = inn.group.getObjectByName("inn-clock-tower");
      expect(bellCage).not.toBeNull();
      expect(clockTower).not.toBeNull();
      expect(bounds(bellCage!).max.y).toBeGreaterThanOrEqual(1.3);
      expect(box.max.y).toBeGreaterThan(1.35);
      // Landmark is always-on, independent of the inn identity attachment.
      const bareComposition = {
        ...composition,
        attachmentIds: composition.attachmentIds.filter(
          (id) => id !== "inn-identity"
        ),
      };
      const bareInn = createHalfTimberHouse({
        seed: 7,
        kit,
        composition: bareComposition,
        housingTier: bareComposition.housingTier,
        roofMaterial: kit.terracottaRoof,
        porchSide: "right",
        includeBase: false,
        lifecycleDressing: false,
        liveScale: true,
        rootName: "live-inn",
        mergeStatic: false,
      });
      expect(bareInn.group.getObjectByName("inn-bell-cage")).not.toBeNull();
      bareInn.dispose();
      inn.dispose();
    } finally {
      kit.dispose();
    }
  });

  it("chapel steeple landmark node clears the domestic skyline band", () => {
    const { layer, buildings } = mountEveryKind();
    try {
      const chapel = buildings.find((building) => building.kind === "chapel")!;
      const container = layer.group.getObjectByName(`building-${chapel.id}`)!;
      const steeple = findDeep(container, "chapel-steeple");
      expect(steeple).not.toBeNull();
      expect(bounds(steeple!).max.y).toBeGreaterThanOrEqual(1.3);
    } finally {
      layer.dispose();
    }
  });

  it("keeps landmark kinds above domestic height band", () => {
    const { layer, buildings } = mountEveryKind();
    try {
      const cottage = buildings.find((b) => b.kind === "cottage")!;
      const cottageRoot = layer.group.getObjectByName(
        `building-${cottage.id}`
      )!;
      const cottageHeight = heightFromGround(cottageRoot);

      for (const building of buildings) {
        const minY = MIN_SKYLINE_HEIGHT[building.kind];
        if (minY === undefined) continue;
        const container = layer.group.getObjectByName(`building-${building.id}`);
        const height = heightFromGround(container!);
        expect(height, building.kind).toBeGreaterThanOrEqual(minY);
        expect(height, building.kind).toBeGreaterThan(cottageHeight + 0.35);
      }
    } finally {
      layer.dispose();
    }
  });

  it("composes windmill, lighthouse, tower and market through registry live builders", () => {
    const definitions = {
      windmill: "liveWindmill",
      lighthouse: "liveLighthouse",
      tower: "liveTower",
      market: "liveMarket",
    } as const;
    for (const [kind, liveBuilder] of Object.entries(definitions)) {
      const definition = BUILDING_DEFINITIONS[kind as keyof typeof definitions];
      expect(definition.liveBuilder).toBe(liveBuilder);
      const composition = composeBuilding(definition, { state: "complete" });
      expect(composition.tiers.roof).toBe(true);
    }

    const { layer, buildings } = mountEveryKind();
    try {
      const byKind = (kind: keyof typeof definitions) =>
        buildings.find((building) => building.kind === kind)!;

      const expected: Record<
        keyof typeof definitions,
        { landmark: string; minHeight?: number }
      > = {
        windmill: { landmark: "windmill-sails", minHeight: 1.75 },
        lighthouse: { landmark: "lighthouse-lantern", minHeight: 1.75 },
        tower: { landmark: "tower-hat", minHeight: 1.75 },
        market: { landmark: "market-canopy" },
      };

      for (const [kind, { landmark, minHeight }] of Object.entries(expected) as Array<
        [keyof typeof definitions, { landmark: string; minHeight?: number }]
      >) {
        const container = layer.group.getObjectByName(
          `building-${byKind(kind).id}`
        )!;
        expect(container, kind).toBeDefined();
        expect(findDeep(container, landmark), kind).not.toBeNull();
        if (minHeight !== undefined) {
          expect(heightFromGround(container), kind).toBeGreaterThanOrEqual(
            minHeight
          );
        }
      }

      const marketContainer = layer.group.getObjectByName(
        `building-${byKind("market").id}`
      )!;
      const size = bounds(marketContainer).getSize(new THREE.Vector3());
      expect(
        size.x,
        "market canopy should be wider than deep"
      ).toBeGreaterThan(size.z * 1.15);
    } finally {
      layer.dispose();
    }
  });
});
