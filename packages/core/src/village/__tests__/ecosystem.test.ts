import { describe, expect, it } from "vitest";
import {
  FLOWER_SHADE_PINE_COUNT,
  MARKET_FLOWER_REACH,
  SHADED_FLOWER_VIGOR,
  SUNNY_FLOWER_VIGOR,
  WATERSIDE_FLOWER_VIGOR,
  advanceGardens,
  buildVillagePathGraph,
  createVillageSimState,
  evaluateVillageEcosystem,
  getFestivalResult,
  planGardens,
  readFlowerBedPlacement,
  readMarketPlacement,
  readMillPlacement,
  readPineGrovePlacement,
  stepVillageSim,
  tileKey,
  type VillageBuilding,
  type VillageColorId,
  type VillageTile,
  type VillageWorld,
} from "../../index";

const tile = (overrides: Partial<VillageTile> = {}): VillageTile => ({
  terrain: "meadow",
  elevation: 1,
  hasPath: false,
  hasWall: false,
  foliage: "none",
  ...overrides,
});

const building = (
  id: string,
  gx: number,
  gz: number,
  kind: VillageBuilding["kind"],
  color: VillageColorId = "terracotta"
): VillageBuilding => ({
  id,
  gx,
  gz,
  kind,
  color,
  floors: 1,
  roofStyle: "gable",
  rotation: 0,
});

const meadowWorld = (
  buildings: Record<string, VillageBuilding>,
  options: {
    paths?: Array<[number, number]>;
    water?: Array<[number, number]>;
    flowers?: Array<[number, number]>;
    trees?: Array<[number, number]>;
  } = {}
): VillageWorld => {
  const tiles: Record<string, VillageTile> = {};
  for (let gz = 0; gz < 20; gz += 1) {
    for (let gx = 0; gx < 20; gx += 1) {
      tiles[tileKey(gx, gz)] = tile();
    }
  }
  for (const [gx, gz] of options.paths ?? []) {
    tiles[tileKey(gx, gz)] = tile({ hasPath: true });
  }
  for (const [gx, gz] of options.water ?? []) {
    tiles[tileKey(gx, gz)] = tile({ terrain: "water", elevation: 0 });
  }
  for (const [gx, gz] of options.flowers ?? []) {
    tiles[tileKey(gx, gz)] = tile({ foliage: "flowers" });
  }
  for (const [gx, gz] of options.trees ?? []) {
    tiles[tileKey(gx, gz)] = tile({ foliage: "trees" });
  }
  return {
    version: 1,
    width: 20,
    height: 20,
    seed: 11,
    timeOfDay: "day",
    mode: "flow",
    tiles,
    buildings,
  };
};

describe("village ecosystem reads", () => {
  it("links a market to the nearest reachable flower bed on any side within four tiles", () => {
    const left = meadowWorld(
      { market: building("market", 10, 10, "market") },
      { flowers: [[8, 10]] }
    );
    const leftRead = evaluateVillageEcosystem(left);
    expect(leftRead.marketFlowerSources.market).toEqual({
      gx: 8,
      gz: 10,
      vigor: SUNNY_FLOWER_VIGOR,
    });
    const [leftPlot] = buildVillagePathGraph(left).gardens;
    expect(leftPlot).toBeDefined();
    expect({ gx: leftPlot!.gx, gz: leftPlot!.gz }).toEqual({
      gx: 8,
      gz: 10,
    });
    expect(leftPlot!.vigor).toBe(SUNNY_FLOWER_VIGOR);

    const below = meadowWorld(
      { market: building("market", 10, 10, "market") },
      { flowers: [[10, 14]] }
    );
    expect(evaluateVillageEcosystem(below).marketFlowerSources.market).toEqual(
      { gx: 10, gz: 14, vigor: SUNNY_FLOWER_VIGOR }
    );

    const tooFar = meadowWorld(
      { market: building("market", 10, 10, "market") },
      { flowers: [[10, 10 + MARKET_FLOWER_REACH + 1]] }
    );
    expect(evaluateVillageEcosystem(tooFar).marketFlowerSources.market).toBeNull();
    expect(buildVillagePathGraph(tooFar).gardens).toEqual([]);

    const nearest = meadowWorld(
      { market: building("market", 10, 10, "market") },
      { flowers: [[8, 10], [9, 10]] }
    );
    expect(evaluateVillageEcosystem(nearest).marketFlowerSources.market).toEqual(
      { gx: 9, gz: 10, vigor: SUNNY_FLOWER_VIGOR }
    );
  });

  it("shades flower beds boxed in by two or more adjacent pines and boosts waterside beds", () => {
    const onePine = meadowWorld({}, { flowers: [[5, 5]], trees: [[4, 5]] });
    const one = evaluateVillageEcosystem(onePine).flowerBeds[tileKey(5, 5)]!;
    expect(FLOWER_SHADE_PINE_COUNT).toBe(2);
    expect(one.shaded).toBe(false);
    expect(one.vigor).toBe(SUNNY_FLOWER_VIGOR);

    const boxed = meadowWorld(
      {},
      { flowers: [[5, 5]], trees: [[4, 5], [5, 6]] }
    );
    const shaded = evaluateVillageEcosystem(boxed).flowerBeds[tileKey(5, 5)]!;
    expect(shaded.shaded).toBe(true);
    expect(shaded.vigor).toBe(SHADED_FLOWER_VIGOR);
    expect(shaded.vigor).toBeLessThan(SUNNY_FLOWER_VIGOR);

    const waterside = meadowWorld(
      {},
      { flowers: [[7, 7]], water: [[7, 8]] }
    );
    const lush = evaluateVillageEcosystem(waterside).flowerBeds[tileKey(7, 7)]!;
    expect(lush.nearWater).toBe(true);
    expect(lush.shaded).toBe(false);
    expect(lush.vigor).toBe(WATERSIDE_FLOWER_VIGOR);
    expect(lush.vigor).toBeGreaterThan(SUNNY_FLOWER_VIGOR);
  });

  it("shelters a mill beside pines or the hall and marks open-sky mills exposed", () => {
    const open = meadowWorld({ mill: building("mill", 10, 10, "mill") });
    expect(evaluateVillageEcosystem(open).millShelter.mill).toEqual({
      sheltered: false,
      exposed: true,
    });
    expect(readMillPlacement(open, 10, 10)).toMatchObject({
      legal: true,
      openSky: true,
      sheltered: false,
      exposed: true,
    });

    const diagonalPine = meadowWorld(
      { mill: building("mill", 10, 10, "mill") },
      { trees: [[11, 11]] }
    );
    expect(
      evaluateVillageEcosystem(diagonalPine).millShelter.mill
    ).toEqual({ sheltered: true, exposed: false });
    expect(readMillPlacement(diagonalPine, 10, 10)).toMatchObject({
      openSky: false,
      sheltered: true,
      exposed: false,
    });

    const hallLee = meadowWorld({
      mill: building("mill", 10, 10, "mill"),
      town_center: building("town_center", 9, 9, "town_center"),
    });
    expect(evaluateVillageEcosystem(hallLee).millShelter.mill).toEqual({
      sheltered: true,
      exposed: false,
    });
  });

  it("reads cottage shelter, bloom and waterside qualities from the tiles around them", () => {
    const world = meadowWorld(
      { cottage: building("cottage", 10, 10, "cottage") },
      {
        trees: [[9, 9]],
        flowers: [[11, 10]],
        water: [[10, 11]],
      }
    );
    expect(evaluateVillageEcosystem(world).cottageQualities.cottage).toEqual({
      sheltered: true,
      blooming: true,
      waterside: true,
    });

    const plain = meadowWorld({
      cottage: building("cottage", 10, 10, "cottage"),
    });
    expect(evaluateVillageEcosystem(plain).cottageQualities.cottage).toEqual({
      sheltered: false,
      blooming: false,
      waterside: false,
    });
  });

  it("scales garden growth by flower vigor and previews flower/pine ecology", () => {
    const world = meadowWorld(
      { market: building("market", 10, 10, "market"), mill: building("mill", 12, 10, "mill") },
      { flowers: [[9, 10]] }
    );
    const [plot] = planGardens(world, buildVillagePathGraph(world).clear);
    expect(plot).toBeDefined();
    const advance = (vigor: number) => {
      const state = advanceGardens(
        [{ ...plot!, vigor }],
        {},
        [],
        5
      )[plot!.marketId]!;
      return state.progress;
    };
    expect(advance(WATERSIDE_FLOWER_VIGOR)).toBeGreaterThan(
      advance(SUNNY_FLOWER_VIGOR)
    );
    expect(advance(SUNNY_FLOWER_VIGOR)).toBeGreaterThan(
      advance(SHADED_FLOWER_VIGOR)
    );

    const bedRead = readFlowerBedPlacement(world, 7, 10);
    expect(bedRead).toMatchObject({ legal: true, sunny: true });
    world.tiles[tileKey(7, 9)]!.foliage = "trees";
    world.tiles[tileKey(7, 11)]!.foliage = "trees";
    expect(readFlowerBedPlacement(world, 7, 10)).toMatchObject({
      legal: true,
      shaded: true,
      sunny: false,
      vigor: SHADED_FLOWER_VIGOR,
    });

    const pineRead = readPineGrovePlacement(world, 11, 10);
    expect(pineRead).toMatchObject({
      legal: true,
      sheltersMills: ["mill"],
      sheltersCottages: [],
    });
    expect(pineRead.shadesFlowerBeds).toEqual([]);
  });

  it("still serves bread from a reachable mill with no flower bed nearby", () => {
    const paths: Array<[number, number]> = [];
    for (let gx = 4; gx <= 13; gx += 1) paths.push([gx, 11]);
    const world = meadowWorld(
      {
        cottage: building("cottage", 4, 10, "cottage"),
        market: building("market", 10, 10, "market"),
        mill: building("mill", 13, 13, "mill"),
      },
      { paths }
    );
    const graph = buildVillagePathGraph(world);
    expect(graph.gardens).toEqual([]);
    expect(getFestivalResult(world).served).toBe(1);
    expect(readMarketPlacement(world, 10, 10).flowerSource).toBeNull();

    let sim = createVillageSimState();
    for (let step = 0; step < 900 && sim.production.totals.sold < 1; step += 1) {
      sim = stepVillageSim(sim, world, 0.1, graph);
    }
    expect(sim.production.totals.sold).toBeGreaterThanOrEqual(1);
    expect(sim.production.totals.milled).toBeGreaterThanOrEqual(1);
  });
});
