import { describe, expect, it } from "vitest";

import {
  BUILDING_DEFINITIONS,
  composeBuilding,
  type BuildingComposition,
} from "../buildingRegistry";
import { createVillageMeshLayer } from "../buildings";
import {
  revalidateVillagePlaceChange,
  resolveVillageEnvironment,
  type VillagePlace,
} from "../environment";
import {
  cloneStructurePlacement,
  createStructurePlacement,
  parseStructurePlacement,
  type GridCell,
  type StructurePlacement,
} from "../placements";
import type { ResolvedBuilding } from "../resolve";
import { createVillageWorld, createVillageWorldFromState } from "../world";

function syntheticPlace(options: {
  stores: GridCell[];
  gardens: GridCell[];
  bakery?: { cell: GridCell; tier?: 1 | 2 | 3 };
}): VillagePlace {
  const size = 8;
  const terrain = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => ({ kind: "meadow", elevation: 0 }))
  );
  const placements: StructurePlacement[] = [];
  const approachFor = (cell: GridCell): GridCell => ({
    x: cell.x,
    z: Math.min(size - 1, cell.z + 1),
  });
  for (const cell of options.stores) {
    placements.push(
      createStructurePlacement({ kind: "store", cell, approach: approachFor(cell) })
    );
  }
  for (const cell of options.gardens) {
    placements.push(
      createStructurePlacement({ kind: "garden", cell, approach: approachFor(cell) })
    );
  }
  if (options.bakery) {
    const { cell, tier } = options.bakery;
    placements.push(
      createStructurePlacement({
        kind: "bakery",
        cell,
        approach: approachFor(cell),
        ...(tier !== undefined ? { tradeTier: tier } : {}),
      })
    );
  }
  return {
    seed: 42,
    size,
    terrain,
    heights: new Map(),
    trees: new Set(),
    stairs: new Map(),
    placements,
    revision: 0,
    ecosystem: true,
    version: 1,
  } as unknown as VillagePlace;
}

describe("bakery trade ladder", () => {
  it("starts the bakery trade as a tier-1 bread stand", () => {
    const place = syntheticPlace({
      stores: [{ x: 1, z: 1 }],
      gardens: [{ x: 4, z: 4 }],
    });
    const environment = resolveVillageEnvironment(place, { ecosystem: true });
    expect(environment.errors).toEqual([]);
    const bakery = environment.placeChanges.find(
      (opportunity) => opportunity.purpose === "bakery"
    );
    expect(bakery).toBeTruthy();
    expect(bakery!.label).toBe("Bread stand");
    expect(bakery!.plan.placement).toMatchObject({
      kind: "bakery",
      tradeTier: 1,
    });
    expect(bakery!.plan.tradeTier).toBeUndefined();
  });

  it("offers and applies each upgrade on the same placement id", () => {
    const place = syntheticPlace({
      stores: [{ x: 1, z: 1 }],
      gardens: [{ x: 4, z: 4 }],
      bakery: { cell: { x: 5, z: 5 }, tier: 1 },
    });
    const environment = resolveVillageEnvironment(place, { ecosystem: true });
    expect(environment.errors).toEqual([]);
    const standSite = environment.layout.sites.find(
      (site) => site.id === "bakery:5,5"
    );
    expect(standSite?.label).toBe("Bread stand");
    expect(standSite?.rule).toMatchObject({
      type: "produce",
      workSeconds: 40,
      outputs: { materials: 1 },
    });

    const tier2Offer = environment.placeChanges.find(
      (opportunity) => opportunity.purpose === "trade-upgrade"
    );
    expect(tier2Offer).toBeTruthy();
    expect(tier2Offer!.siteId).toBe(
      "project:trade-upgrade:bakery:5,5:tier2"
    );
    expect(tier2Offer!.label).toBe("Brick-and-mortar bakery");
    expect(tier2Offer!.community).toEqual({
      kind: "trade-upgrade",
      siteId: "bakery:5,5",
      tier: 2,
    });
    expect(tier2Offer!.plan).toMatchObject({
      purpose: "trade-upgrade",
      placementId: "bakery:5,5",
      targetPlacementId: "bakery:5,5",
      tradeTier: 2,
    });
    expect(tier2Offer!.plan.placement).toMatchObject({
      id: "bakery:5,5",
      kind: "bakery",
      tradeTier: 2,
    });
    const projectSite = environment.layout.sites.find(
      (site) => site.id === tier2Offer!.siteId
    );
    expect(projectSite?.rule).toMatchObject({
      type: "project",
      community: { kind: "trade-upgrade", siteId: "bakery:5,5", tier: 2 },
    });

    // Revalidation accepts the upgrade only from an earlier tier.
    expect(revalidateVillagePlaceChange(place, tier2Offer!.plan).valid).toBe(
      true
    );
    const alreadyTier2 = syntheticPlace({
      stores: [{ x: 1, z: 1 }],
      gardens: [{ x: 4, z: 4 }],
      bakery: { cell: { x: 5, z: 5 }, tier: 2 },
    });
    expect(
      revalidateVillagePlaceChange(alreadyTier2, tier2Offer!.plan)
    ).toMatchObject({ valid: true, alreadySatisfied: true });
    const alreadyTier3 = syntheticPlace({
      stores: [{ x: 1, z: 1 }],
      gardens: [{ x: 4, z: 4 }],
      bakery: { cell: { x: 5, z: 5 }, tier: 3 },
    });
    expect(
      revalidateVillagePlaceChange(alreadyTier3, tier2Offer!.plan)
    ).toMatchObject({ valid: false, alreadySatisfied: true });
    const missingBakery = syntheticPlace({
      stores: [{ x: 1, z: 1 }],
      gardens: [{ x: 4, z: 4 }],
    });
    expect(
      revalidateVillagePlaceChange(missingBakery, tier2Offer!.plan).valid
    ).toBe(false);

    const world = createVillageWorldFromState(
      place as unknown as Parameters<typeof createVillageWorldFromState>[0]
    );
    expect(
      world.applyPlaceChangeCompletion("completion:bakery-tier2", {
        kind: "upgradeStructure",
        placement: tier2Offer!.plan.placement!,
      })
    ).toBe(true);
    const afterTier2State = world.getState();
    expect(
      afterTier2State.placements?.find(
        (entry) => entry.id === "bakery:5,5"
      )
    ).toMatchObject({ kind: "bakery", tradeTier: 2 });

    const afterTier2 = resolveVillageEnvironment(
      afterTier2State as unknown as VillagePlace,
      { ecosystem: true }
    );
    expect(afterTier2.errors).toEqual([]);
    const bakerySite = afterTier2.layout.sites.find(
      (site) => site.id === "bakery:5,5"
    );
    expect(bakerySite?.label).toBe("Bakery");
    expect(bakerySite?.rule).toMatchObject({
      type: "produce",
      workSeconds: 30,
      outputs: { materials: 1 },
    });
    const tier3Offer = afterTier2.placeChanges.find(
      (opportunity) => opportunity.purpose === "trade-upgrade"
    );
    expect(tier3Offer).toBeTruthy();
    expect(tier3Offer!.siteId).toBe(
      "project:trade-upgrade:bakery:5,5:tier3"
    );
    expect(tier3Offer!.label).toBe("Chimney and shopfront");
    expect(tier3Offer!.community).toEqual({
      kind: "trade-upgrade",
      siteId: "bakery:5,5",
      tier: 3,
    });
    expect(tier3Offer!.plan.placement).toMatchObject({
      id: "bakery:5,5",
      kind: "bakery",
      tradeTier: 3,
    });
    expect(
      revalidateVillagePlaceChange(
        afterTier2State as unknown as VillagePlace,
        tier3Offer!.plan
      ).valid
    ).toBe(true);

    expect(
      world.applyPlaceChangeCompletion("completion:bakery-tier3", {
        kind: "upgradeStructure",
        placement: tier3Offer!.plan.placement!,
      })
    ).toBe(true);
    const afterTier3 = resolveVillageEnvironment(
      world.getState() as unknown as VillagePlace,
      { ecosystem: true }
    );
    expect(afterTier3.errors).toEqual([]);
    const foodShop = afterTier3.layout.sites.find(
      (site) => site.id === "bakery:5,5"
    );
    expect(foodShop?.label).toBe("Food shop");
    expect(foodShop?.rule).toMatchObject({
      type: "produce",
      workSeconds: 24,
      outputs: { materials: 1, food: 1 },
    });
    expect(
      afterTier3.placeChanges.some(
        (opportunity) => opportunity.purpose === "trade-upgrade"
      )
    ).toBe(false);
  });

  it("composes tier-specific bakery attachments and rebuilds the mesh on tier change", () => {
    const bakeryDefinition = BUILDING_DEFINITIONS.bakery;
    const compositionFor = (
      tradeTier: 1 | 2 | 3
    ): BuildingComposition =>
      composeBuilding(bakeryDefinition, { state: "complete", tradeTier });
    const stand = compositionFor(1);
    expect(stand.tradeTier).toBe(1);
    expect(stand.attachmentIds).toContain("bakery-stand");
    expect(stand.attachmentIds).not.toContain("bakery-identity");
    expect(stand.attachmentIds).not.toContain("bakery-shopfront");
    const brick = compositionFor(2);
    expect(brick.attachmentIds).toContain("bakery-identity");
    expect(brick.attachmentIds).toContain("bakery-chimney-smoke");
    expect(brick.attachmentIds).not.toContain("bakery-stand");
    expect(brick.attachmentIds).not.toContain("bakery-shopfront");
    const shop = compositionFor(3);
    expect(shop.attachmentIds).toContain("bakery-identity");
    expect(shop.attachmentIds).toContain("bakery-shopfront");
    expect(shop.attachmentIds).not.toContain("bakery-stand");

    const world = createVillageWorld(42);
    const state = world.getState();
    const bakery: ResolvedBuilding = {
      id: "bakery-13-13",
      x: 13,
      z: 13,
      height: 1,
      kind: "bakery",
      facing: 0,
      paletteIndex: 2,
      baseElevation: 0,
      placementId: "bakery:13,13",
      structureKind: "bakery",
      tradeTier: 1,
    };
    const planForTier = (tradeTier: 1 | 2 | 3) => ({
      buildings: [{ ...bakery, tradeTier }],
      paths: [],
      gardens: [],
    });
    const layer = createVillageMeshLayer();
    try {
      layer.sync(state, planForTier(1));
      const container = layer.group.getObjectByName("building-bakery-13-13")!;
      expect(container).toBeDefined();
      expect(container.getObjectByName("bakery-stand")).toBeDefined();
      expect(container.getObjectByName("bakery-oven-chimney")).toBeUndefined();
      const standModel = container.children[0]!.children[0]!;

      layer.sync(state, planForTier(2));
      const brickModel = container.children[0]!.children[0]!;
      expect(brickModel).not.toBe(standModel);
      expect(container.getObjectByName("bakery-stand")).toBeUndefined();
      expect(container.getObjectByName("bakery-oven-chimney")).toBeDefined();
      expect(container.getObjectByName("bakery-shopfront")).toBeUndefined();

      layer.sync(state, planForTier(3));
      expect(container.children[0]!.children[0]!).not.toBe(brickModel);
      expect(container.getObjectByName("bakery-shopfront")).toBeDefined();
      expect(container.getObjectByName("bakery-shop-chimney")).toBeDefined();
    } finally {
      layer.dispose();
    }
  });

  it("persists and clones tradeTier on structure placements", () => {
    const placement = createStructurePlacement({
      id: "bakery:2,3",
      kind: "bakery",
      cell: { x: 2, z: 3 },
      approach: { x: 2, z: 4 },
      tradeTier: 3,
    });
    expect(placement.tradeTier).toBe(3);
    expect(cloneStructurePlacement(placement).tradeTier).toBe(3);
    const parsed = parseStructurePlacement(
      JSON.parse(JSON.stringify(placement))
    );
    expect(parsed?.tradeTier).toBe(3);
    const legacy = parseStructurePlacement({
      id: "bakery:1,1",
      kind: "bakery",
      cells: [{ x: 1, z: 1 }],
      approach: { x: 1, z: 2 },
      facing: 0,
    });
    expect(legacy?.tradeTier).toBeUndefined();
  });
});
