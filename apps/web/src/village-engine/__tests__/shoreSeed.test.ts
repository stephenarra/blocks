import { describe, expect, it } from "vitest";

import {
  CLIFFSIDE_GARDEN_PLOTS,
  CLIFFSIDE_HARBOR_ANCHORS,
  CLIFFSIDE_HARBOR_BUILDINGS,
  CLIFFSIDE_HARBOR_TREES,
  CLIFFSIDE_ROPE_BRIDGES,
  CLIFFSIDE_STAIRS,
  CLIFFSIDE_TERRAIN_ROWS,
  createCliffsideHeightEntries,
  createCliffsideTerrain,
} from "../cliffsidePreset";
import { compileVillagePlace } from "../place";
import {
  CLIFFSIDE_SHORE_BASELINE_SEED,
  cliffsideShoreShortageLabel,
  deriveCliffsideShore,
  describeCliffsideShoreSeed,
  resolveCliffsideShoreAnchors,
  resolveCliffsideShoreShortage,
} from "../shoreSeed";
import {
  resolvePlaceGardenWorkplaces,
  resolvePlaceWorkSiteLayout,
} from "../workSiteLayout";
import { coordKey, createVillageWorld, type VillageWorldState } from "../world";

const ARCHETYPE_CASES = [
  { seed: 3, archetype: "far-dock", moveKind: "dock" },
  { seed: 1, archetype: "dry-beds", moveKind: "garden" },
  { seed: 11, archetype: "far-grove", moveKind: "tree" },
  { seed: 2, archetype: "crowded-shelf", moveKind: "cottage" },
] as const;

function keyOf(cell: { x: number; z: number }): string {
  return coordKey(cell.x, cell.z);
}

function expectTargetOnValidTerrain(
  state: VillageWorldState,
  move: ReturnType<typeof deriveCliffsideShore>["movedCells"][number]
): void {
  expect(move.to.x).toBeGreaterThanOrEqual(0);
  expect(move.to.z).toBeGreaterThanOrEqual(0);
  expect(move.to.x).toBeLessThan(state.size);
  expect(move.to.z).toBeLessThan(state.size);
  const target = state.terrain[move.to.z]?.[move.to.x];
  expect(target).toBeDefined();
  expect(target!.kind).not.toBe("water");
  expect(target!.kind).not.toBe("cliff");
  expect(move.to).not.toEqual(move.from);
}

describe("seeded Cliffside Harbor shore", () => {
  it("keeps seed 42 exactly on the authored baseline", () => {
    const shore = deriveCliffsideShore(CLIFFSIDE_SHORE_BASELINE_SEED);
    expect(shore.seed).toBe(42);
    expect(shore.shortageArchetype).toBeNull();
    expect(shore.movedCells).toEqual([]);
    expect(shore.terrainRows).toEqual(CLIFFSIDE_TERRAIN_ROWS);
    expect(shore.terrain).toEqual(createCliffsideTerrain());
    expect(shore.buildings).toEqual(
      CLIFFSIDE_HARBOR_BUILDINGS.map(([x, z, height]) => [x, z, height])
    );
    expect(shore.heights).toEqual(createCliffsideHeightEntries());
    expect(shore.trees).toEqual(
      CLIFFSIDE_HARBOR_TREES.map((tree) => ({ ...tree }))
    );
    expect(shore.gardens).toEqual(
      CLIFFSIDE_GARDEN_PLOTS.map((plot) => ({ ...plot }))
    );
    expect(shore.docks).toEqual(
      CLIFFSIDE_HARBOR_ANCHORS.dock.cells.map((cell) => ({ ...cell }))
    );
    expect(describeCliffsideShoreSeed(42)).toEqual({
      seed: 42,
      shortageArchetype: null,
      movedCells: [],
    });
    expect(resolveCliffsideShoreAnchors(42)).toEqual(
      CLIFFSIDE_HARBOR_ANCHORS
    );

    const state = createVillageWorld(42, "cliffside-harbor").getState();
    const plan = compileVillagePlace(state).plan;
    expect(plan.gardens.map(keyOf)).toEqual(["6,16", "7,16", "8,16"]);
    expect(
      plan.buildings
        .filter((building) => building.kind === "dock")
        .map(keyOf)
        .sort()
    ).toEqual(["17,17", "18,14"]);
    const layout = resolvePlaceWorkSiteLayout(state, plan);
    expect(layout.garden.plots).toEqual([
      { x: 6, z: 16 },
      { x: 7, z: 16 },
      { x: 8, z: 16 },
    ]);
    expect(
      resolvePlaceGardenWorkplaces(state, plan).map((workplace) => workplace.id)
    ).toEqual(["garden:6,16"]);
  });

  it("is deterministic for the same non-baseline seed", () => {
    const seed = 11;
    const first = deriveCliffsideShore(seed);
    const second = deriveCliffsideShore(seed);
    expect(first).toEqual(second);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(describeCliffsideShoreSeed(seed)).toEqual(
      describeCliffsideShoreSeed(seed)
    );

    const worldA = createVillageWorld(seed, "cliffside-harbor").getState();
    const worldB = createVillageWorld(seed, "cliffside-harbor").getState();
    expect(worldA.terrain).toEqual(worldB.terrain);
    expect([...worldA.heights.entries()]).toEqual([...worldB.heights.entries()]);
    expect([...worldA.trees].sort()).toEqual([...worldB.trees].sort());
  });

  it("picks different shortage archetypes and moved cells for non-42 seeds", () => {
    const reports = ARCHETYPE_CASES.map(({ seed, archetype, moveKind }) => {
      const report = describeCliffsideShoreSeed(seed);
      expect(report.shortageArchetype).toBe(archetype);
      expect(report.movedCells.length).toBeGreaterThan(0);
      expect(report.movedCells.every((move) => move.kind === moveKind)).toBe(
        true
      );
      return report;
    });

    expect(new Set(reports.map((report) => report.shortageArchetype)).size).toBe(
      ARCHETYPE_CASES.length
    );
    expect(
      new Set(reports.map((report) => JSON.stringify(report.movedCells))).size
    ).toBe(ARCHETYPE_CASES.length);

    const farDock = describeCliffsideShoreSeed(3);
    expect(farDock.movedCells).toHaveLength(1);

    const dryBeds = describeCliffsideShoreSeed(1);
    expect(dryBeds.movedCells).toHaveLength(3);

    const farGrove = describeCliffsideShoreSeed(11);
    expect(farGrove.movedCells.length).toBeGreaterThanOrEqual(3);

    const crowdedShelf = describeCliffsideShoreSeed(2);
    expect(crowdedShelf.movedCells.length).toBeGreaterThanOrEqual(1);
    expect(crowdedShelf.movedCells.length).toBeLessThanOrEqual(2);
  });

  it("keeps moved gardens, docks, trees and cottages on valid terrain and reflected in the world", () => {
    const fixedCells = new Set<string>([
      ...CLIFFSIDE_ROPE_BRIDGES.flatMap((bridge) =>
        bridge.cells.map(keyOf)
      ),
      ...CLIFFSIDE_STAIRS.map((stair) => keyOf(stair.cell)),
      keyOf(CLIFFSIDE_HARBOR_ANCHORS.delivery),
    ]);

    for (const { seed, archetype } of ARCHETYPE_CASES) {
      const world = createVillageWorld(seed, "cliffside-harbor");
      const state = world.getState();
      const plan = compileVillagePlace(state).plan;
      const shore = deriveCliffsideShore(seed);
      expect(shore.shortageArchetype).toBe(archetype);

      // Terrain rows, bridges, cliffs, stairs and the storehouse stay fixed.
      expect(shore.terrainRows).toEqual(CLIFFSIDE_TERRAIN_ROWS);
      for (const bridge of CLIFFSIDE_ROPE_BRIDGES) {
        for (const cell of bridge.cells) {
          expect(state.heights.get(keyOf(cell))).toBe(1);
        }
      }
      for (const stair of CLIFFSIDE_STAIRS) {
        expect(state.stairs?.has(keyOf(stair.cell))).toBe(true);
      }
      expect(
        state.heights.get(keyOf(CLIFFSIDE_HARBOR_ANCHORS.delivery))
      ).toBe(2);

      for (const move of shore.movedCells) {
        expectTargetOnValidTerrain(state, move);
        expect(fixedCells.has(keyOf(move.to))).toBe(false);
        const toKey = keyOf(move.to);
        const fromKey = keyOf(move.from);

        if (move.kind === "dock") {
          expect(state.terrain[move.to.z]?.[move.to.x]?.kind).toBe("bank");
          const adjacentWater = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].some(
            ([dx, dz]) =>
              state.terrain[move.to.z + dz]?.[move.to.x + dx]?.kind === "water"
          );
          expect(adjacentWater).toBe(true);
          expect(state.heights.get(toKey)).toBe(1);
          expect(state.heights.has(fromKey)).toBe(false);
          expect(
            plan.buildings.some(
              (building) =>
                building.kind === "dock" &&
                building.x === move.to.x &&
                building.z === move.to.z
            )
          ).toBe(true);
        } else if (move.kind === "garden") {
          expect(state.terrain[move.to.z]?.[move.to.x]?.kind).toBe("meadow");
          expect(state.heights.has(toKey)).toBe(false);
          expect(
            plan.gardens.some(
              (garden) => garden.x === move.to.x && garden.z === move.to.z
            )
          ).toBe(true);
          expect(
            plan.gardens.some(
              (garden) => garden.x === move.from.x && garden.z === move.from.z
            )
          ).toBe(false);
        } else if (move.kind === "tree") {
          expect(state.terrain[move.to.z]?.[move.to.x]?.kind).toBe("meadow");
          expect(state.trees.has(toKey)).toBe(true);
          expect(state.trees.has(fromKey)).toBe(false);
          expect(state.heights.has(toKey)).toBe(false);
        } else {
          expect(state.terrain[move.to.z]?.[move.to.x]?.kind).toBe("meadow");
          expect(state.heights.get(toKey)).toBe(1);
          expect(state.heights.has(fromKey)).toBe(false);
          expect(
            plan.buildings.some(
              (building) =>
                building.x === move.to.x &&
                building.z === move.to.z &&
                building.kind === "cottage"
            )
          ).toBe(true);
        }
      }

      // Moved cells never overlap another building or each other.
      const buildingKeys = [...state.heights.keys()];
      expect(new Set(buildingKeys).size).toBe(buildingKeys.length);
    }
  });

  it("exposes one short HUD shortage label and the first answering trade per non-baseline seed", () => {
    expect(resolveCliffsideShoreShortage(CLIFFSIDE_SHORE_BASELINE_SEED)).toBeNull();
    expect(cliffsideShoreShortageLabel(CLIFFSIDE_SHORE_BASELINE_SEED)).toBeNull();
    expect(cliffsideShoreShortageLabel(Number.NaN)).toBeNull();

    expect(resolveCliffsideShoreShortage(3)).toEqual({
      archetype: "far-dock",
      label: "Far dock",
      tradeId: "nets",
      buildingKind: "boathouse",
    });
    expect(resolveCliffsideShoreShortage(1)).toEqual({
      archetype: "dry-beds",
      label: "Dry beds",
      tradeId: "baking",
      buildingKind: "bakery",
    });
    expect(resolveCliffsideShoreShortage(11)).toEqual({
      archetype: "far-grove",
      label: "Far grove",
      tradeId: "carpentry",
      buildingKind: "workshop",
    });
    expect(resolveCliffsideShoreShortage(2)).toEqual({
      archetype: "crowded-shelf",
      label: "Crowded shelf",
      tradeId: null,
      buildingKind: null,
    });
    expect(cliffsideShoreShortageLabel(3)).toBe("Far dock");
    expect(cliffsideShoreShortageLabel(1)).toBe("Dry beds");
    expect(cliffsideShoreShortageLabel(11)).toBe("Far grove");
    expect(cliffsideShoreShortageLabel(2)).toBe("Crowded shelf");
    expect(cliffsideShoreShortageLabel(3)).toBe(cliffsideShoreShortageLabel(3));
  });

  it("resolves moved garden plots as the active Cliffside Harbor flower beds", () => {
    const seed = 1;
    const state = createVillageWorld(seed, "cliffside-harbor").getState();
    const plan = compileVillagePlace(state).plan;
    const shore = deriveCliffsideShore(seed);
    const layout = resolvePlaceWorkSiteLayout(state, plan);

    const expectedKeys = shore.gardens.map(keyOf).sort();
    expect(expectedKeys).not.toEqual(["6,16", "7,16", "8,16"]);
    expect(plan.gardens.map(keyOf).sort()).toEqual(expectedKeys);
    expect(layout.garden.plots.map(keyOf).sort()).toEqual(expectedKeys);
    expect(
      resolvePlaceGardenWorkplaces(state, plan).flatMap((workplace) =>
        workplace.plots.map(keyOf)
      ).sort()
    ).toEqual(expectedKeys);
  });
});
