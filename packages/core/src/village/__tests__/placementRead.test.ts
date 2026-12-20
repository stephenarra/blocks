import { describe, expect, it } from "vitest";
import { isBridgeTile } from "../pathfinding";
import {
  getFestivalResult,
  getMarketAssignment,
  legacyMarketHouseholdArrives,
  marketHouseholdArrives,
  readBridgePlacement,
  readMarketPlacement,
  readMillPlacement,
  readTowerPlacement,
  readWallPlacement,
} from "../placementRead";
import {
  applyVillageCommand,
  createFoundingVillage,
  createStarterVillage,
} from "../rules";
import {
  getTileAt,
  tileKey,
  type GridCoord,
  type VillageBuilding,
  type VillageTile,
  type VillageWorld,
} from "../schema";

const includesCoord = (path: readonly GridCoord[], gx: number, gz: number) =>
  path.some((coord) => coord.gx === gx && coord.gz === gz);

describe("market placement reading on Willow Bend", () => {
  const world = createStarterVillage("willow_bend", 42);
  const millSite = readMarketPlacement(world, 14, 5);
  const cottageSite = readMarketPlacement(world, 3, 7);

  it("reads a shorter flour walk beside the mill than across the brook", () => {
    expect(millSite.legal).toBe(true);
    expect(cottageSite.legal).toBe(true);
    expect(millSite.flourCost).toBe(0);
    expect(cottageSite.flourCost).toBeGreaterThan(millSite.flourCost);
    expect(cottageSite.crossesBridge).toBe(true);

    const cottageBridgeTile = cottageSite.flourPath.some((coord) =>
      isBridgeTile(getTileAt(world, coord.gx, coord.gz))
    );
    expect(cottageBridgeTile).toBe(true);
    expect(includesCoord(cottageSite.flourPath, 9, 10)).toBe(true);

    const millArrivals = millSite.households
      .filter((household) => household.arrives)
      .map((household) => household.buildingId);
    const cottageArrivals = cottageSite.households
      .filter((household) => household.arrives)
      .map((household) => household.buildingId);
    expect(millArrivals).toEqual([]);
    expect(cottageArrivals).toEqual([
      "orchard_cottage",
      "willow_cottage",
    ]);
    expect(cottageArrivals).not.toEqual(millArrivals);
  });

  it("marks a water cell illegal and does not mutate the world", () => {
    const before = JSON.stringify(world);
    const water = readMarketPlacement(world, 9, 11);
    expect(water).toEqual({
      legal: false,
      flourPath: [],
      flourCost: 0,
      households: [],
      crossesBridge: false,
      waterAdjacent: false,
      bank: null,
      flowerSource: null,
    });
    readMarketPlacement(world, 3, 7);
    expect(JSON.stringify(world)).toBe(before);
  });

  it("keeps a standing market readable and rejects other buildings", () => {
    expect(readMarketPlacement(world, 14, 8).legal).toBe(true);
    expect(readMarketPlacement(world, 14, 4).legal).toBe(false);
    expect(readMarketPlacement(world, 5, 7).legal).toBe(false);
  });

  it("loses the flour walk across the brook when the bridge path is erased", () => {
    expect(isBridgeTile(getTileAt(world, 9, 10))).toBe(true);
    const blocked = applyVillageCommand(world, {
      type: "draw_path",
      cells: [{ gx: 9, gz: 10 }],
      erase: true,
    });
    expect(isBridgeTile(getTileAt(blocked, 9, 10))).toBe(false);

    const blockedCottageSite = readMarketPlacement(blocked, 3, 7);
    expect(blockedCottageSite.legal).toBe(false);
    expect(blockedCottageSite.flourPath).toEqual([]);

    const standingMarket = readMarketPlacement(blocked, 14, 8);
    expect(standingMarket.legal).toBe(true);
    expect(
      standingMarket.households.some((household) => household.arrives)
    ).toBe(false);
    expect(
      standingMarket.households.every((household) => household.path.length === 0)
    ).toBe(true);
  });

  it("leaves the bank bare when no household arrives", () => {
    // Mill-side site: both cottages are farther than the flour walk plus the
    // warm window, so nobody reaches the bank and no stones are drawn.
    expect(millSite.households.every((household) => !household.arrives)).toBe(
      true
    );
    expect(millSite.bank).toBeNull();
    expect(cottageSite.bank).not.toBeNull();
  });
});

describe("mill placement reading", () => {
  it("reads a legal meadow site a household can reach under open sky", () => {
    const world = createFoundingVillage();
    const site = { gx: 8, gz: 9 };
    expect(getTileAt(world, site.gx, site.gz).terrain).toBe("meadow");
    expect(getTileAt(world, site.gx, site.gz).foliage).toBe("none");

    const read = readMillPlacement(world, site.gx, site.gz);
    expect(read.legal).toBe(true);
    expect(read.openSky).toBe(true);
    expect(read.households.map((household) => household.buildingId)).toEqual([
      "town_center",
    ]);

    const hall = read.households[0]!;
    expect(hall.arrives).toBe(true);
    expect(hall.path.length).toBeGreaterThan(1);
    expect(hall.path.length).toBeGreaterThan(0);
    expect(hall.cost).toBeGreaterThan(0);
    expect(hall.cost).toBeLessThan(Infinity);
  });

  it("keeps a legal mill site readable when a household cannot reach it", () => {
    const world = createFoundingVillage();
    const noLane = applyVillageCommand(world, {
      type: "draw_path",
      cells: [{ gx: 7, gz: 9 }],
      erase: true,
    });
    const blocked = applyVillageCommand(noLane, {
      type: "paint_foliage",
      cells: [
        { gx: 8, gz: 8 },
        { gx: 8, gz: 10 },
        { gx: 7, gz: 9 },
      ],
      foliage: "trees",
    });

    const read = readMillPlacement(blocked, 8, 9);
    expect(read.legal).toBe(true);
    expect(read.households).toHaveLength(1);
    const hall = read.households[0]!;
    expect(hall.buildingId).toBe("town_center");
    expect(hall.arrives).toBe(false);
    expect(hall.path).toEqual([]);
    expect(hall.cost).toBe(Infinity);
  });

  it("closes the sky when the mill site or a cardinal neighbor has trees", () => {
    const world = createStarterVillage("willow_bend", 42);
    const onTrees = readMillPlacement(world, 12, 7);
    expect(onTrees.legal).toBe(true);
    expect(onTrees.openSky).toBe(false);

    const besideTrees = readMillPlacement(world, 12, 6);
    expect(besideTrees.legal).toBe(true);
    expect(besideTrees.openSky).toBe(false);
  });

  it("closes the sky beside the founding hall even without trees", () => {
    const world = createFoundingVillage();
    const cleared = applyVillageCommand(world, {
      type: "paint_foliage",
      cells: [{ gx: 6, gz: 6 }],
      foliage: "none",
    });
    expect(getTileAt(cleared, 6, 6).foliage).toBe("none");

    const read = readMillPlacement(cleared, 6, 7);
    expect(read.legal).toBe(true);
    expect(read.openSky).toBe(false);
  });

  it("marks a water cell illegal and does not mutate the world", () => {
    const world = createFoundingVillage();
    const before = JSON.stringify(world);
    expect(getTileAt(world, 9, 9).terrain).toBe("water");
    expect(readMillPlacement(world, 9, 9)).toEqual({
      legal: false,
      openSky: false,
      sheltered: false,
      exposed: false,
      households: [],
    });
    readMillPlacement(world, 8, 9);
    expect(JSON.stringify(world)).toBe(before);
  });

  it("rejects another building on the cell and keeps a standing mill legal", () => {
    const founding = createFoundingVillage();
    expect(getTileAt(founding, 5, 8).hasPath).toBe(true);
    expect(readMillPlacement(founding, 5, 7)).toEqual({
      legal: false,
      openSky: false,
      sheltered: false,
      exposed: false,
      households: [],
    });

    const willow = createStarterVillage("willow_bend", 42);
    const mill = willow.buildings.hill_mill!;
    expect({ gx: mill.gx, gz: mill.gz }).toEqual({ gx: 14, gz: 4 });
    const standing = readMillPlacement(willow, mill.gx, mill.gz);
    expect(standing.legal).toBe(true);
    expect(standing.openSky).toBe(false);
    expect(standing.sheltered).toBe(true);
    expect(standing.exposed).toBe(false);
    expect(standing.households.map((household) => household.buildingId)).toEqual(
      ["orchard_cottage", "willow_cottage"]
    );
  });
});

describe("wall placement reading", () => {
  const willow = createStarterVillage("willow_bend", 42);

  it("reads a wall on a path as a gate whose walks continue", () => {
    const read = readWallPlacement(willow, 8, 10);
    expect(read.legal).toBe(true);
    expect(read.gate).toBe(true);
    expect(read.severedPaths).toEqual([]);
    expect(read.openPaths.length).toBeGreaterThan(0);
    expect(
      read.openPaths.some((walk) => includesCoord(walk.path, 8, 10))
    ).toBe(true);
  });

  it("marks water, bounds, and a building illegal for a wall", () => {
    expect(readWallPlacement(willow, 9, 11).legal).toBe(false);
    expect(readWallPlacement(willow, -1, 4).legal).toBe(false);
    expect(readWallPlacement(willow, 5, 7).legal).toBe(false);
  });

  it("severs a walk when a solid wall seals a meadow chokepoint", () => {
    const tiles: Record<string, VillageTile> = {};
    for (let gz = 0; gz < 20; gz += 1) {
      for (let gx = 0; gx < 20; gx += 1) {
        tiles[tileKey(gx, gz)] = {
          terrain: "water",
          elevation: 0,
          hasPath: false,
          hasWall: false,
          foliage: "none",
        };
      }
    }
    for (let gx = 2; gx <= 6; gx += 1) {
      tiles[tileKey(gx, 10)] = festivalTile();
    }
    const corridor: VillageWorld = {
      version: 1,
      width: 20,
      height: 20,
      seed: 11,
      timeOfDay: "day",
      mode: "flow",
      tiles,
      buildings: {
        orchard_cottage: festivalBuilding("orchard_cottage", 2, 10, "cottage"),
        orchard_market: festivalBuilding("orchard_market", 6, 10, "market"),
      },
    };
    const read = readWallPlacement(corridor, 4, 10);
    expect(read.legal).toBe(true);
    expect(read.gate).toBe(false);
    expect(read.severedPaths).toHaveLength(1);
    const severed = read.severedPaths[0]!;
    expect(severed.fromId).toBe("orchard_cottage");
    expect(severed.toId).toBe("orchard_market");
    expect(includesCoord(severed.path, 4, 10)).toBe(false);
    expect(read.openPaths).toHaveLength(0);
  });
});

describe("bridge placement reading", () => {
  const willow = createStarterVillage("willow_bend", 42);

  it("lists the walks that share one bridge deck", () => {
    const read = readBridgePlacement(willow, 9, 10);
    expect(read.legal).toBe(true);
    expect(read.deck).toEqual({ gx: 9, gz: 10 });
    expect(read.crossesWater).toBe(true);
    expect(read.households.map((household) => household.buildingId)).toEqual([
      "orchard_cottage",
      "orchard_cottage",
      "willow_cottage",
      "willow_cottage",
    ]);
    expect(read.households.every((household) => household.arrives)).toBe(true);
    expect(
      read.households.every((household) => includesCoord(household.path, 9, 10))
    ).toBe(true);
  });

  it("reads a water cell as a deck even before the bridge is drawn", () => {
    const erased = applyVillageCommand(willow, {
      type: "draw_path",
      cells: [{ gx: 9, gz: 10 }],
      erase: true,
    });
    expect(isBridgeTile(getTileAt(erased, 9, 10))).toBe(false);
    const read = readBridgePlacement(erased, 9, 10);
    expect(read.legal).toBe(true);
    expect(read.crossesWater).toBe(true);
    expect(read.households).toHaveLength(4);
    expect(read.households.every((household) => includesCoord(household.path, 9, 10))).toBe(true);
  });

  it("rejects land, buildings, and out of bounds as bridge decks", () => {
    expect(readBridgePlacement(willow, 5, 8).legal).toBe(false);
    expect(readBridgePlacement(willow, 14, 8).legal).toBe(false);
    expect(readBridgePlacement(willow, -1, 10).legal).toBe(false);
  });
});

describe("tower placement reading", () => {
  it("reads a longer sight from elevation 2 than elevation 0", () => {
    const willow = createStarterVillage("willow_bend", 42);
    const site = { gx: 13, gz: 5 };
    const hill = getTileAt(willow, site.gx, site.gz);
    expect(hill.terrain).not.toBe("water");
    expect(hill.elevation).toBeGreaterThanOrEqual(2);

    const high = readTowerPlacement(willow, site.gx, site.gz);
    expect(high.legal).toBe(true);
    expect(high.sight.length).toBeGreaterThan(0);

    const lowWorld: VillageWorld = {
      ...willow,
      tiles: {
        ...willow.tiles,
        [tileKey(site.gx, site.gz)]: { ...hill, elevation: 0 },
      },
    };
    const low = readTowerPlacement(lowWorld, site.gx, site.gz);
    expect(low.legal).toBe(true);
    expect(high.sight.length).toBeGreaterThan(low.sight.length);
  });

  it("carries from each household to the tower", () => {
    const founding = createFoundingVillage();
    const read = readTowerPlacement(founding, 7, 9);
    expect(read.legal).toBe(true);
    expect(read.households.map((household) => household.buildingId)).toEqual([
      "town_center",
    ]);
    const hall = read.households[0]!;
    expect(hall.arrives).toBe(true);
    expect(hall.path.length).toBeGreaterThan(1);
    expect(hall.cost).toBeGreaterThan(0);
    expect(hall.cost).toBeLessThan(Infinity);
    expect(read.sight.some((coord) => coord.gx === 5 && coord.gz === 8)).toBe(
      true
    );
  });

  it("does not arrive when the household has no path to the tower", () => {
    const founding = createFoundingVillage();
    const noLane = applyVillageCommand(founding, {
      type: "draw_path",
      cells: [{ gx: 7, gz: 9 }],
      erase: true,
    });
    const blocked = applyVillageCommand(noLane, {
      type: "paint_foliage",
      cells: [
        { gx: 8, gz: 8 },
        { gx: 8, gz: 10 },
        { gx: 7, gz: 9 },
      ],
      foliage: "trees",
    });
    const read = readTowerPlacement(blocked, 8, 9);
    expect(read.legal).toBe(true);
    expect(read.households).toHaveLength(1);
    const hall = read.households[0]!;
    expect(hall.buildingId).toBe("town_center");
    expect(hall.arrives).toBe(false);
    expect(hall.path).toEqual([]);
    expect(hall.cost).toBe(Infinity);
  });

  it("rejects water and another building for a tower", () => {
    const willow = createStarterVillage("willow_bend", 42);
    expect(readTowerPlacement(willow, 9, 11).legal).toBe(false);
    expect(readTowerPlacement(willow, 14, 8).legal).toBe(false);
  });
});

const festivalTile = (overrides: Partial<VillageTile> = {}): VillageTile => ({
  terrain: "meadow",
  elevation: 1,
  hasPath: false,
  hasWall: false,
  foliage: "none",
  ...overrides,
});

const festivalBuilding = (
  id: string,
  gx: number,
  gz: number,
  kind: VillageBuilding["kind"]
): VillageBuilding => ({
  id,
  gx,
  gz,
  kind,
  color: "terracotta",
  floors: 1,
  roofStyle: "gable",
  rotation: 0,
});

const festivalWorld = (
  buildings: readonly VillageBuilding[],
  paths: readonly (readonly [number, number])[],
  water: readonly (readonly [number, number])[] = []
): VillageWorld => {
  const tiles: Record<string, VillageTile> = {};
  for (let gz = 0; gz < 20; gz += 1) {
    for (let gx = 0; gx < 20; gx += 1) {
      tiles[tileKey(gx, gz)] = festivalTile();
    }
  }
  for (const [gx, gz] of water) {
    tiles[tileKey(gx, gz)] = festivalTile({
      terrain: "water",
      elevation: 0,
    });
  }
  for (const [gx, gz] of paths) {
    tiles[tileKey(gx, gz)] = {
      ...tiles[tileKey(gx, gz)]!,
      hasPath: true,
      foliage: "none",
    };
  }
  for (const market of buildings.filter(b => b.kind === "market")) {
    market.rotation = 1;
    for (const step of [1, 2]) {
      tiles[tileKey(market.gx, market.gz - step)] = festivalTile({ foliage: "flowers" });
    }
  }
  const buildingMap: Record<string, VillageBuilding> = {};
  for (const building of buildings) buildingMap[building.id] = building;
  return {
    version: 1,
    width: 20,
    height: 20,
    seed: 11,
    timeOfDay: "day",
    mode: "flow",
    tiles,
    buildings: buildingMap,
  };
};

const dryLanePaths = Array.from(
  { length: 13 },
  (_, index) => [2 + index, 10] as const
);

const longLanePaths = Array.from(
  { length: 17 },
  (_, index) => [2 + index, 10] as const
);

describe("market timing and Festival service", () => {
  it("tightens local timing as flour walks lengthen and keeps shared legacy timing", () => {
    expect(marketHouseholdArrives(10, 0)).toBe(true);
    expect(marketHouseholdArrives(10.1, 0)).toBe(false);
    expect(marketHouseholdArrives(4, 6)).toBe(true);
    expect(marketHouseholdArrives(4.1, 6)).toBe(false);
    expect(marketHouseholdArrives(2, 30)).toBe(true);
    expect(marketHouseholdArrives(2.1, 30)).toBe(false);

    expect(marketHouseholdArrives(8, 0, "shared")).toBe(true);
    expect(marketHouseholdArrives(8.1, 0, "shared")).toBe(false);
    expect(marketHouseholdArrives(16, 30, "shared")).toBe(true);
    expect(marketHouseholdArrives(16.1, 30, "shared")).toBe(false);
    expect(legacyMarketHouseholdArrives(16, 30)).toBe(true);
  });

  it("keeps the Willow Bend two-site arrival split", () => {
    const world = createStarterVillage("willow_bend", 42);
    const millSite = readMarketPlacement(world, 14, 5);
    const cottageSite = readMarketPlacement(world, 3, 7);
    expect(millSite.households.some((household) => household.arrives)).toBe(
      false
    );
    expect(
      cottageSite.households
        .filter((household) => household.arrives)
        .map((household) => household.buildingId)
    ).toEqual(["orchard_cottage", "willow_cottage"]);
  });

  it("grades ungraded, bronze, silver, and gold from cottage service", () => {
    const noCottages = festivalWorld(
      [
        festivalBuilding("mill", 4, 9, "mill"),
        festivalBuilding("market", 10, 9, "market"),
        festivalBuilding("hall", 8, 9, "town_center"),
      ],
      dryLanePaths
    );
    expect(getFestivalResult(noCottages)).toEqual({
      grade: "ungraded",
      served: 0,
      total: 0,
      servedIds: [],
      waitingIds: [],
    });

    const oneCottage = festivalWorld(
      [
        festivalBuilding("mill", 4, 9, "mill"),
        festivalBuilding("market", 10, 9, "market"),
        festivalBuilding("only", 8, 9, "cottage"),
      ],
      dryLanePaths
    );
    expect(getFestivalResult(oneCottage).grade).toBe("bronze");

    const twoOfThree = festivalWorld(
      [
        festivalBuilding("mill", 4, 9, "mill"),
        festivalBuilding("market", 10, 9, "market"),
        festivalBuilding("a", 8, 9, "cottage"),
        festivalBuilding("b", 12, 9, "cottage"),
        festivalBuilding("island", 16, 16, "cottage"),
      ],
      dryLanePaths
    );
    expect(getFestivalResult(twoOfThree)).toEqual({
      grade: "silver",
      served: 2,
      total: 3,
      servedIds: ["a", "b"],
      waitingIds: [],
    });

    const twoOfFour = festivalWorld(
      [
        festivalBuilding("mill", 4, 9, "mill"),
        festivalBuilding("market", 10, 9, "market"),
        festivalBuilding("a", 8, 9, "cottage"),
        festivalBuilding("b", 12, 9, "cottage"),
        festivalBuilding("island", 16, 16, "cottage"),
        festivalBuilding("far", 17, 16, "cottage"),
      ],
      dryLanePaths
    );
    expect(getFestivalResult(twoOfFour)).toEqual({
      grade: "bronze",
      served: 2,
      total: 4,
      servedIds: ["a", "b"],
      waitingIds: [],
    });

    const twoOfTwoDry = festivalWorld(
      [
        festivalBuilding("mill", 4, 9, "mill"),
        festivalBuilding("market", 10, 9, "market"),
        festivalBuilding("hall", 6, 9, "town_center"),
        festivalBuilding("a", 8, 9, "cottage"),
        festivalBuilding("b", 12, 9, "cottage"),
      ],
      dryLanePaths
    );
    expect(getFestivalResult(twoOfTwoDry)).toEqual({
      grade: "silver",
      served: 2,
      total: 2,
      servedIds: ["a", "b"],
      waitingIds: [],
    });

    const fourOfFourDry = festivalWorld(
      [
        festivalBuilding("mill", 4, 9, "mill"),
        festivalBuilding("market", 10, 9, "market"),
        festivalBuilding("market2", 16, 9, "market"),
        festivalBuilding("a", 8, 9, "cottage"),
        festivalBuilding("b", 12, 9, "cottage"),
        festivalBuilding("c", 14, 9, "cottage"),
        festivalBuilding("d", 18, 9, "cottage"),
      ],
      longLanePaths
    );
    expect(getFestivalResult(fourOfFourDry)).toEqual({
      grade: "gold",
      served: 4,
      total: 4,
      servedIds: ["a", "b", "c", "d"],
      waitingIds: [],
    });
  });

  it("queues eligible overflow and relieves it with a second garden stall", () => {
    const oneStall = festivalWorld(
      [
        festivalBuilding("mill", 4, 9, "mill"),
        festivalBuilding("market", 10, 9, "market"),
        festivalBuilding("long", 14, 9, "cottage"),
        festivalBuilding("near_a", 8, 9, "cottage"),
        festivalBuilding("near_b", 12, 9, "cottage"),
      ],
      longLanePaths
    );
    expect(getFestivalResult(oneStall)).toEqual({
      grade: "silver",
      served: 2,
      total: 3,
      servedIds: ["near_a", "near_b"],
      waitingIds: ["long"],
    });
    const pendingRead = readMarketPlacement(oneStall, 10, 9);
    expect(
      pendingRead.households
        .filter((household) => household.arrives)
        .map((household) => household.buildingId)
    ).toEqual(["near_a", "near_b"]);

    const twoStalls = festivalWorld(
      [
        festivalBuilding("mill", 4, 9, "mill"),
        festivalBuilding("market", 10, 9, "market"),
        festivalBuilding("market2", 16, 9, "market"),
        festivalBuilding("long", 14, 9, "cottage"),
        festivalBuilding("near_a", 8, 9, "cottage"),
        festivalBuilding("near_b", 12, 9, "cottage"),
      ],
      longLanePaths
    );
    expect(getFestivalResult(twoStalls)).toEqual({
      grade: "silver",
      served: 3,
      total: 3,
      servedIds: ["long", "near_a", "near_b"],
      waitingIds: [],
    });
    const assignment = getMarketAssignment(twoStalls);
    expect(assignment.byMarket.market2).toContain("long");
    const arrivalsPerMarket = [10, 16].map((gx) =>
      readMarketPlacement(twoStalls, gx, 9).households
        .filter((household) => household.arrives)
        .map((household) => household.buildingId)
    );
    expect(new Set(arrivalsPerMarket.flat()).size).toBe(3);
    expect(arrivalsPerMarket.flat()).toHaveLength(3);
  });

  it("prefers a dry flour supply over a wet one before shorter walks", () => {
    const waterColumn = Array.from(
      { length: 20 },
      (_, gz) => [8, gz] as const
    );
    const world = festivalWorld(
      [
        festivalBuilding("mill", 4, 9, "mill"),
        festivalBuilding("z_dry", 6, 9, "market"),
        festivalBuilding("a_wet", 12, 9, "market"),
        festivalBuilding("a", 10, 9, "cottage"),
        festivalBuilding("b", 10, 11, "cottage"),
      ],
      longLanePaths,
      waterColumn
    );
    const wetRead = readMarketPlacement(world, 12, 9);
    const dryRead = readMarketPlacement(world, 6, 9);
    expect(wetRead.crossesBridge).toBe(true);
    expect(dryRead.crossesBridge).toBe(false);
    const result = getFestivalResult(world);
    expect(result.grade).toBe("silver");
    expect(result.servedIds).toEqual(["a", "b"]);
    const assignment = getMarketAssignment(world);
    expect(assignment.marketForCottage).toEqual({
      a: "z_dry",
      b: "z_dry",
    });
    expect(assignment.dryByCottage).toEqual({ a: true, b: true });
  });

  it("withholds gold when flour crosses a vulnerable bridge with no safe alternative", () => {
    const waterColumn = Array.from(
      { length: 20 },
      (_, gz) => [8, gz] as const
    );
    const world = festivalWorld(
      [
        festivalBuilding("mill", 4, 9, "mill"),
        festivalBuilding("market", 11, 9, "market"),
        festivalBuilding("market2", 15, 9, "market"),
        festivalBuilding("a", 8, 9, "cottage"),
        festivalBuilding("b", 10, 9, "cottage"),
        festivalBuilding("c", 13, 9, "cottage"),
        festivalBuilding("d", 17, 9, "cottage"),
      ],
      longLanePaths,
      waterColumn
    );
    const read = readMarketPlacement(world, 11, 9);
    expect(read.crossesBridge).toBe(true);
    expect(getFestivalResult(world)).toEqual({
      grade: "silver",
      served: 4,
      total: 4,
      servedIds: ["a", "b", "c", "d"],
      waitingIds: [],
    });
  });

  it("allows gold when a bridge-free flour route is the safe alternative", () => {
    const world = festivalWorld(
      [
        festivalBuilding("mill", 4, 9, "mill"),
        festivalBuilding("market", 11, 9, "market"),
        festivalBuilding("market2", 15, 9, "market"),
        festivalBuilding("a", 8, 9, "cottage"),
        festivalBuilding("b", 10, 9, "cottage"),
        festivalBuilding("c", 13, 9, "cottage"),
        festivalBuilding("d", 17, 9, "cottage"),
      ],
      [
        ...longLanePaths,
        [7, 11],
        [8, 11],
        [9, 11],
      ],
      [[8, 10]]
    );
    const read = readMarketPlacement(world, 11, 9);
    expect(read.crossesBridge).toBe(true);
    expect(getFestivalResult(world)).toEqual({
      grade: "gold",
      served: 4,
      total: 4,
      servedIds: ["a", "b", "c", "d"],
      waitingIds: [],
    });
  });

  it("does not count the hall as a cottage in the Festival total", () => {
    const world = festivalWorld(
      [
        festivalBuilding("mill", 4, 9, "mill"),
        festivalBuilding("market", 10, 9, "market"),
        festivalBuilding("hall", 8, 9, "town_center"),
      ],
      dryLanePaths
    );
    expect(getFestivalResult(world).total).toBe(0);
  });
});
