import { describe, expect, it } from "vitest";
import {
  MILL_SPEED_MULTIPLIER,
  createVillageSimState,
  evaluateBuildingSynergies,
  evaluatePlacementSynergies,
  getCottageCapacity,
  isNearWindmill,
  stepVillageSim,
  tileKey,
  type GridCoord,
  type VillageAgent,
  type VillageBuilding,
  type VillageColorId,
  type VillageMode,
  type VillageSynergyReport,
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

const at = (
  tiles: Record<string, VillageTile>,
  gx: number,
  gz: number,
  overrides: Partial<VillageTile> = {}
) => {
  tiles[tileKey(gx, gz)] = tile(overrides);
};

const building = (
  id: string,
  gx: number,
  gz: number,
  kind: VillageBuilding["kind"],
  color: VillageColorId = "terracotta",
  floors: VillageBuilding["floors"] = 1
): VillageBuilding => ({
  id,
  gx,
  gz,
  kind,
  color,
  floors,
  roofStyle: "gable",
  rotation: 0,
});

const makeWorld = (
  tiles: Record<string, VillageTile>,
  buildings: Record<string, VillageBuilding> = {},
  mode: VillageMode = "flow"
): VillageWorld => ({
  version: 1,
  width: 20,
  height: 20,
  seed: 3,
  timeOfDay: "day",
  mode,
  tiles,
  buildings,
});

const ids = (report: VillageSynergyReport) =>
  report.bonuses.map((entry) => entry.id);

const walker = (
  id: string,
  path: GridCoord[],
  homeId: string,
  targetId: string,
  scenic = false
): VillageAgent => ({
  id,
  color: "harbor",
  species: "rabbit",
  traitSeed: 1,
  personality: "jolly",
  activity: scenic ? "walk" : "carry",
  homeId: scenic ? `scenic:${homeId}` : homeId,
  targetId: scenic ? `stroll:${targetId}` : targetId,
  path,
  segmentIndex: 0,
  segmentT: 0,
  speed: 1.05,
  returning: false,
  cargo: scenic ? "none" : "coins",
  worldX: 0,
  worldY: 0,
  worldZ: 0,
  heading: 0,
  bobPhase: 0,
});

const firstDelivery = (world: VillageWorld, demandId: string) => {
  const destination = world.buildings[demandId];
  if (!destination) throw new Error(`missing ${demandId}`);
  let sim = {
    ...createVillageSimState(),
    demands: {
      [demandId]: {
        buildingId: demandId,
        color: destination.color,
        pins: 6,
        maxPins: 6,
        spawnTimer: 5.5,
        congestionScore: 0,
      },
    },
  };
  for (let step = 0; step < 80 && sim.servedCount === 0; step += 1) {
    sim = stepVillageSim(sim, world, 0.25);
  }
  return sim;
};

const lane = (): Record<string, VillageTile> => {
  const tiles: Record<string, VillageTile> = {};
  at(tiles, 3, 5, { hasPath: true });
  at(tiles, 4, 5, { hasPath: true });
  at(tiles, 5, 5, { hasPath: true });
  return tiles;
};

describe("cottage placement synergies", () => {
  it("gathers every tree inside a one-tile neighborhood, including the plot itself", () => {
    const tiles: Record<string, VillageTile> = {};
    at(tiles, 5, 5, { foliage: "trees" });
    at(tiles, 4, 4, { foliage: "trees" });
    at(tiles, 6, 6, { foliage: "trees" });
    at(tiles, 5, 6, { foliage: "flowers" });
    at(tiles, 5, 3, { foliage: "trees" });
    const report = evaluatePlacementSynergies(makeWorld(tiles), "cottage", 5, 5);
    expect(ids(report)).toEqual(["woodland_charm"]);
    expect(report.bonuses[0]).toMatchObject({
      label: "Woodland Charm",
      effectLabel: "+1 Villager",
      bonusVillagers: 1,
      bonusCoins: 0,
      sourceCoords: [
        { gx: 4, gz: 4 },
        { gx: 5, gz: 5 },
        { gx: 6, gz: 6 },
      ],
    });
    expect(report.totalBonusVillagers).toBe(1);
    expect(report.totalSpeedMultiplier).toBe(1);
  });

  it("pays one coin for authored water in that same neighborhood", () => {
    const tiles: Record<string, VillageTile> = {};
    at(tiles, 5, 5);
    at(tiles, 6, 6, { terrain: "water", elevation: 0 });
    at(tiles, 4, 5, { terrain: "water", elevation: 0 });
    at(tiles, 5, 7, { terrain: "water", elevation: 0 });
    const report = evaluatePlacementSynergies(makeWorld(tiles), "cottage", 5, 5);
    expect(ids(report)).toEqual(["waterside_peace"]);
    expect(report.bonuses[0]).toMatchObject({
      label: "Waterside Peace",
      effectLabel: "+1 Coin",
      bonusCoins: 1,
      sourceCoords: [
        { gx: 4, gz: 5 },
        { gx: 6, gz: 6 },
      ],
    });
    expect(report.totalBonusCoins).toBe(1);
  });

  it("stacks woodland charm and waterside peace", () => {
    const tiles: Record<string, VillageTile> = {};
    at(tiles, 5, 4, { foliage: "trees" });
    at(tiles, 5, 6, { terrain: "water", elevation: 0 });
    const report = evaluatePlacementSynergies(makeWorld(tiles), "cottage", 5, 5);
    expect(ids(report)).toEqual(["woodland_charm", "waterside_peace"]);
    expect(report.totalBonusVillagers).toBe(1);
    expect(report.totalBonusCoins).toBe(1);
  });

  it("leaves a bare meadow quiet and ignores the unstored basin", () => {
    const tiles: Record<string, VillageTile> = {};
    at(tiles, 5, 5);
    const report = evaluatePlacementSynergies(makeWorld(tiles), "cottage", 5, 5);
    expect(report.bonuses).toEqual([]);
    expect(report).toMatchObject({
      totalBonusCoins: 0,
      totalBonusRange: 0,
      totalBonusVillagers: 0,
      totalSpeedMultiplier: 1,
    });
  });

  it("reports a diagonal grove without raising the cardinal pine cap", () => {
    const tiles: Record<string, VillageTile> = {};
    at(tiles, 6, 6, { foliage: "trees" });
    const cottage = building("cottage", 5, 5, "cottage");
    const world = makeWorld(tiles, { cottage });
    const report = evaluateBuildingSynergies(world, cottage);
    expect(ids(report)).toEqual(["woodland_charm"]);
    expect(getCottageCapacity(world, cottage)).toBe(2);

    at(tiles, 5, 4, { foliage: "trees" });
    const cardinal = makeWorld(tiles, { cottage });
    expect(getCottageCapacity(cardinal, cottage)).toBe(3);
    expect(ids(evaluateBuildingSynergies(cardinal, cottage))).toEqual([
      "woodland_charm",
    ]);
  });
});

describe("mill placement synergies", () => {
  it("gives a rise of two or more a coin and a breeze", () => {
    const tiles: Record<string, VillageTile> = {};
    at(tiles, 4, 8, { terrain: "hill", elevation: 2, foliage: "trees" });
    const report = evaluatePlacementSynergies(makeWorld(tiles), "mill", 4, 8);
    expect(report.bonuses).toEqual([
      {
        id: "hilltop_breeze",
        label: "Hilltop Breeze",
        effectLabel: "Hilltop · +1 Coin & Breeze",
        bonusCoins: 1,
        bonusRange: 0,
        bonusVillagers: 0,
        bonusSpeedMultiplier: 0.1,
        sourceCoords: [{ gx: 4, gz: 8 }],
      },
    ]);
    expect(report.totalBonusCoins).toBe(1);
    expect(report.totalSpeedMultiplier).toBeCloseTo(1.1, 5);

    at(tiles, 4, 8, { terrain: "hill", elevation: 3 });
    expect(ids(evaluatePlacementSynergies(makeWorld(tiles), "mill", 4, 8))).toEqual([
      "hilltop_breeze",
    ]);
  });

  it("stays quiet on low ground, including an unstored cell", () => {
    const tiles: Record<string, VillageTile> = {};
    at(tiles, 4, 8, { elevation: 1 });
    expect(evaluatePlacementSynergies(makeWorld(tiles), "mill", 4, 8).bonuses).toEqual(
      []
    );
    expect(evaluatePlacementSynergies(makeWorld({}), "mill", 4, 8).bonuses).toEqual(
      []
    );
  });
});

describe("market placement synergies", () => {
  it("pays for two cardinal approaches, a gate, or a single adjacent bridge", () => {
    const roads: Record<string, VillageTile> = {};
    at(roads, 5, 5);
    at(roads, 4, 5, { hasPath: true });
    at(roads, 6, 5, { hasPath: true });
    at(roads, 6, 6, { hasPath: true });
    const crossroads = evaluatePlacementSynergies(makeWorld(roads), "market", 5, 5);
    expect(ids(crossroads)).toEqual(["crossroads_stall"]);
    expect(crossroads.bonuses[0]).toMatchObject({
      label: "Crossroads",
      effectLabel: "+1 Coin",
      bonusCoins: 1,
      sourceCoords: [
        { gx: 4, gz: 5 },
        { gx: 6, gz: 5 },
      ],
    });

    const oneRoad: Record<string, VillageTile> = {};
    at(oneRoad, 4, 5, { hasPath: true });
    expect(evaluatePlacementSynergies(makeWorld(oneRoad), "market", 5, 5).bonuses).toEqual(
      []
    );

    const diagonals: Record<string, VillageTile> = {};
    at(diagonals, 4, 4, { hasPath: true });
    at(diagonals, 6, 6, { hasPath: true });
    expect(
      evaluatePlacementSynergies(makeWorld(diagonals), "market", 5, 5).bonuses
    ).toEqual([]);

    const gated: Record<string, VillageTile> = {};
    at(gated, 4, 5, { hasPath: true, hasWall: true });
    at(gated, 5, 6, { hasPath: true });
    const gateReport = evaluatePlacementSynergies(makeWorld(gated), "market", 5, 5);
    expect(ids(gateReport)).toEqual(["crossroads_stall"]);
    expect(gateReport.bonuses[0]?.sourceCoords).toEqual([
      { gx: 4, gz: 5 },
      { gx: 5, gz: 6 },
    ]);

    const bridgeOnly: Record<string, VillageTile> = {};
    at(bridgeOnly, 6, 5, { terrain: "water", elevation: 0, hasPath: true });
    const bridgeReport = evaluatePlacementSynergies(
      makeWorld(bridgeOnly),
      "market",
      5,
      5
    );
    expect(ids(bridgeReport)).toEqual(["crossroads_stall", "riverside_trade"]);
    expect(bridgeReport.totalBonusCoins).toBe(2);
    expect(bridgeReport.bonuses[0]?.sourceCoords).toEqual([{ gx: 6, gz: 5 }]);
    expect(bridgeReport.bonuses[1]).toMatchObject({
      label: "Riverside Trade",
      effectLabel: "Bridgehead · +1 Coin",
      sourceCoords: [{ gx: 6, gz: 5 }],
    });
  });

  it("finds a bridge two tiles away and ignores a gate at that range", () => {
    const tiles: Record<string, VillageTile> = {};
    at(tiles, 4, 5, { hasPath: true });
    at(tiles, 7, 6, { terrain: "water", elevation: 0, hasPath: true });
    at(tiles, 5, 8, { hasPath: true, hasWall: true });
    const report = evaluatePlacementSynergies(makeWorld(tiles), "market", 5, 5);
    expect(ids(report)).toEqual(["riverside_trade"]);
    expect(report.bonuses[0]?.sourceCoords).toEqual([{ gx: 7, gz: 6 }]);

    const far: Record<string, VillageTile> = {};
    at(far, 8, 5, { terrain: "water", elevation: 0, hasPath: true });
    expect(evaluatePlacementSynergies(makeWorld(far), "market", 5, 5).bonuses).toEqual(
      []
    );
  });
});

describe("tower placement synergies", () => {
  it("lengthens the sightline from a rise and watches nearby crossings", () => {
    const tiles: Record<string, VillageTile> = {};
    at(tiles, 5, 5, { terrain: "hill", elevation: 2 });
    at(tiles, 4, 4, { hasPath: true, hasWall: true });
    at(tiles, 7, 5, { terrain: "water", elevation: 0, hasPath: true });
    at(tiles, 5, 8, { hasPath: true, hasWall: true });
    const report = evaluatePlacementSynergies(makeWorld(tiles), "tower", 5, 5);
    expect(ids(report)).toEqual(["high_sightline", "bridgehead_watch"]);
    expect(report.bonuses[0]).toMatchObject({
      label: "High Sightline",
      effectLabel: "+1.25 Range",
      bonusRange: 1.25,
      sourceCoords: [{ gx: 5, gz: 5 }],
    });
    expect(report.bonuses[1]).toMatchObject({
      label: "Bridgehead Watch",
      effectLabel: "Guards Crossing",
      bonusCoins: 0,
      bonusRange: 0,
      bonusVillagers: 0,
      bonusSpeedMultiplier: 0,
      sourceCoords: [
        { gx: 4, gz: 4 },
        { gx: 7, gz: 5 },
      ],
    });
    expect(report.totalBonusRange).toBe(1.25);
    expect(report.totalSpeedMultiplier).toBe(1);
  });

  it("watches a crossing from low ground and ignores one three tiles away", () => {
    const low: Record<string, VillageTile> = {};
    at(low, 5, 5, { elevation: 1 });
    at(low, 7, 6, { terrain: "water", elevation: 0, hasPath: true });
    const report = evaluatePlacementSynergies(makeWorld(low), "tower", 5, 5);
    expect(ids(report)).toEqual(["bridgehead_watch"]);

    const far: Record<string, VillageTile> = {};
    at(far, 5, 5, { elevation: 1 });
    at(far, 8, 5, { hasPath: true, hasWall: true });
    expect(evaluatePlacementSynergies(makeWorld(far), "tower", 5, 5).bonuses).toEqual(
      []
    );
  });
});

describe("placed building reports", () => {
  it("reads the building kind and footprint", () => {
    const tiles: Record<string, VillageTile> = {};
    at(tiles, 3, 3, { terrain: "hill", elevation: 2 });
    const mill = building("mill", 3, 3, "mill", "sage");
    const world = makeWorld(tiles, { mill });
    expect(evaluateBuildingSynergies(world, mill)).toEqual(
      evaluatePlacementSynergies(world, "mill", 3, 3)
    );
  });
});

describe("economy integration", () => {
  const cottageAnd = (
    tiles: Record<string, VillageTile>,
    destination: VillageBuilding
  ): VillageWorld =>
    makeWorld(tiles, {
      cottage: building("cottage", 2, 5, "cottage", "sage"),
      [destination.id]: destination,
    });

  it("adds a waterside coin on delivery and leaves a diagonal grove unpaid", () => {
    const waterside = lane();
    at(waterside, 2, 6, { terrain: "water", elevation: 0 });
    at(waterside, 1, 4, { terrain: "water", elevation: 0 });
    const market = building("market", 6, 5, "market", "ochre");
    const paid = firstDelivery(cottageAnd(waterside, market), "market");
    expect(paid.servedCount).toBe(2);
    expect(paid.recentDeliveries[0]).toMatchObject({
      points: 2,
      harmony: false,
      plaza: false,
      cargo: "coins",
      gx: 6,
      gz: 5,
    });

    const grove = lane();
    at(grove, 3, 6, { foliage: "trees" });
    const quiet = firstDelivery(cottageAnd(grove, market), "market");
    expect(quiet.servedCount).toBe(1);
    expect(quiet.recentDeliveries[0]?.points).toBe(1);
  });

  it("pays crossroads once, even when riverside trade is also in range", () => {
    const tiles = lane();
    at(tiles, 6, 4, { hasPath: true });
    at(tiles, 8, 5, { terrain: "water", elevation: 0, hasPath: true });
    const market = building("market", 6, 5, "market", "ochre");
    const world = cottageAnd(tiles, market);
    const report = evaluateBuildingSynergies(world, market);
    expect(ids(report)).toEqual(["crossroads_stall", "riverside_trade"]);
    expect(report.totalBonusCoins).toBe(2);

    const paid = firstDelivery(world, "market");
    expect(paid.servedCount).toBe(2);
    expect(paid.recentDeliveries[0]).toMatchObject({
      points: 2,
      harmony: false,
      plaza: false,
    });

    const raised = building("market", 6, 5, "market", "ochre", 2);
    const storied = firstDelivery(cottageAnd(tiles, raised), "market");
    expect(storied.servedCount).toBe(3);
    expect(storied.recentDeliveries[0]?.points).toBe(3);
  });

  it("keeps a bridge two tiles away off the delivery score", () => {
    const tiles = lane();
    at(tiles, 8, 5, { terrain: "water", elevation: 0, hasPath: true });
    const market = building("market", 6, 5, "market", "ochre");
    const world = cottageAnd(tiles, market);
    expect(ids(evaluateBuildingSynergies(world, market))).toEqual([
      "riverside_trade",
    ]);
    const paid = firstDelivery(world, "market");
    expect(paid.servedCount).toBe(1);
    expect(paid.recentDeliveries[0]?.points).toBe(1);
  });

  it("stacks a waterside cottage with a hilltop mill", () => {
    const tiles = lane();
    at(tiles, 2, 6, { terrain: "water", elevation: 0 });
    at(tiles, 6, 5, { terrain: "hill", elevation: 2 });
    const mill = building("mill", 6, 5, "mill", "ochre");
    const paid = firstDelivery(cottageAnd(tiles, mill), "mill");
    expect(paid.servedCount).toBe(3);
    expect(paid.recentDeliveries[0]).toMatchObject({
      points: 3,
      harmony: false,
      plaza: false,
      gx: 6,
      gz: 5,
    });
  });

  it("adds the hilltop breeze to the mill aura without widening it", () => {
    const tiles: Record<string, VillageTile> = {};
    at(tiles, 1, 1, { terrain: "hill", elevation: 2 });
    at(tiles, 10, 10, { hasPath: true });
    at(tiles, 11, 10, { hasPath: true });
    at(tiles, 12, 10, { hasPath: true });
    at(tiles, 13, 10, { hasPath: true });
    const world = makeWorld(tiles, {
      near: building("near", 0, 0, "cottage"),
      far: building("far", 15, 15, "cottage", "sage"),
      mill: building("mill", 1, 1, "mill", "sage"),
    });
    const breeze = MILL_SPEED_MULTIPLIER + 0.1;
    const walked = stepVillageSim(
      {
        ...createVillageSimState(),
        agents: [
          walker("near", [
            { gx: 10, gz: 10 },
            { gx: 11, gz: 10 },
          ], "near", "mill"),
          walker("far", [
            { gx: 12, gz: 10 },
            { gx: 13, gz: 10 },
          ], "far", "mill"),
        ],
      },
      world,
      0.25
    );
    expect(walked.agents.find((agent) => agent.id === "near")?.segmentT).toBeCloseTo(
      1.05 * 0.25 * breeze,
      5
    );
    expect(walked.agents.find((agent) => agent.id === "far")?.segmentT).toBeCloseTo(
      1.05 * 0.25,
      5
    );

    const standingTiles: Record<string, VillageTile> = {};
    at(standingTiles, 0, 3, { terrain: "hill", elevation: 2 });
    at(standingTiles, 0, 2, { hasPath: true });
    at(standingTiles, 1, 2, { hasPath: true });
    at(standingTiles, 8, 2, { hasPath: true });
    at(standingTiles, 9, 2, { hasPath: true });
    const standing = makeWorld(
      standingTiles,
      { mill: building("mill", 0, 3, "mill", "harbor") },
      "sandbox"
    );
    const local = stepVillageSim(
      {
        ...createVillageSimState(),
        agents: [
          walker("aura", [
            { gx: 0, gz: 2 },
            { gx: 1, gz: 2 },
          ], "0,2", "1,2", true),
          walker("clear", [
            { gx: 8, gz: 2 },
            { gx: 9, gz: 2 },
          ], "8,2", "9,2", true),
        ],
      },
      standing,
      0.25
    );
    expect(local.agents.find((agent) => agent.id === "aura")?.segmentT).toBeCloseTo(
      1.05 * 0.25 * breeze,
      5
    );
    expect(local.agents.find((agent) => agent.id === "clear")?.segmentT).toBeCloseTo(
      1.05 * 0.25,
      5
    );

    const flatTiles: Record<string, VillageTile> = {};
    at(flatTiles, 0, 3, { elevation: 1 });
    at(flatTiles, 0, 2, { hasPath: true });
    at(flatTiles, 1, 2, { hasPath: true });
    const flat = makeWorld(
      flatTiles,
      { mill: building("mill", 0, 3, "mill", "harbor") },
      "sandbox"
    );
    const unmoved = stepVillageSim(
      {
        ...createVillageSimState(),
        agents: [
          walker("flat", [
            { gx: 0, gz: 2 },
            { gx: 1, gz: 2 },
          ], "0,2", "1,2", true),
        ],
      },
      flat,
      0.25
    );
    expect(unmoved.agents[0]?.segmentT).toBeCloseTo(
      1.05 * 0.25 * MILL_SPEED_MULTIPLIER,
      5
    );

    const tallTiles: Record<string, VillageTile> = {};
    at(tallTiles, 1, 1, { terrain: "hill", elevation: 2 });
    at(tallTiles, 0, 2, { hasPath: true });
    at(tallTiles, 1, 2, { hasPath: true });
    const tall = makeWorld(
      tallTiles,
      { mill: building("mill", 1, 1, "mill", "sage", 2) },
      "sandbox"
    );
    expect(isNearWindmill(tall, 4, 1)).toBe(true);
    expect(isNearWindmill(tall, 5, 1)).toBe(false);
    const climbed = stepVillageSim(
      {
        ...createVillageSimState(),
        agents: [
          walker("tall", [
            { gx: 0, gz: 2 },
            { gx: 1, gz: 2 },
          ], "0,2", "1,2", true),
        ],
      },
      tall,
      0.25
    );
    expect(climbed.agents[0]?.segmentT).toBeCloseTo(1.05 * 0.25 * 1.6, 5);
  });
});
