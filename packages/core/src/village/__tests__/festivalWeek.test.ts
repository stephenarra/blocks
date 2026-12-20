import { describe, expect, it } from "vitest";
import {
  FESTIVAL_KIT,
  applyVillageCommand,
  buildFestivalPlacement,
  createVillageSimState,
  stepVillageSim,
  buildVillagePathGraph,
  createFoundingVillage,
  getConnectedBuildingIds,
  getFestivalResult,
  marketGardenCells,
  getTileAt,
  isBridgeTile,
  isValidCardPlacement,
  readMarketPlacement,
  readMillPlacement,
  type VillageCard,
  type VillageCardKind,
  type VillageWorld,
} from "../index";

type Placement = {
  kind: VillageCardKind;
  gx: number;
  gz: number;
};



const cardForPlacement = (kind: VillageCardKind): VillageCard => ({
  id: `festival_${kind}`,
  kind,
  charges: 1,
  maxCharges: 1,
});

const applyPlacement = (
  world: VillageWorld,
  placement: Placement
): VillageWorld => {
  const card = cardForPlacement(placement.kind);
  const cell = { gx: placement.gx, gz: placement.gz };
  expect(FESTIVAL_KIT).toContain(placement.kind);
  expect(isValidCardPlacement(world, card, cell)).toBe(true);
  const commands = buildFestivalPlacement(world, card, cell);
  expect(commands.length).toBeGreaterThan(0);
  return commands.reduce(
    (current, command) => applyVillageCommand(current, command),
    world
  );
};

const buildOpening = (placements: Placement[]): VillageWorld => {
  let world = createFoundingVillage(42);
  for (const placement of placements) {
    world = applyPlacement(world, placement);
  }
  return world;
};

const expectWorkingMarket = (world: VillageWorld) => {
  const buildings = Object.values(world.buildings);
  const cottages = buildings
    .filter((building) => building.kind === "cottage")
    .sort((a, b) => a.id.localeCompare(b.id));
  const markets = buildings.filter((building) => building.kind === "market");
  const mills = buildings.filter((building) => building.kind === "mill");

  expect(cottages).toHaveLength(2);
  expect(markets).toHaveLength(1);
  expect(mills).toHaveLength(1);

  const connected = getConnectedBuildingIds(world);
  for (const building of buildings) {
    expect(connected.has(building.id)).toBe(true);
  }

  // No deck was laid: every route is bridge-independent on dry ground.
  const bridgeTiles = Object.entries(world.tiles)
    .filter(([, tile]) => isBridgeTile(tile))
    .map(([key]) => key);
  expect(bridgeTiles).toEqual([]);

  const market = markets[0]!;
  const read = readMarketPlacement(world, market.gx, market.gz);
  expect(read.legal).toBe(true);
  expect(read.crossesBridge).toBe(false);
  expect(read.flourPath.length).toBeGreaterThan(0);
  for (const coord of read.flourPath) {
    expect(isBridgeTile(getTileAt(world, coord.gx, coord.gz))).toBe(false);
  }

  for (const cottage of cottages) {
    const household = read.households.find(
      (entry) => entry.buildingId === cottage.id
    );
    expect(household).toBeDefined();
    expect(household!.arrives).toBe(true);
    expect(household!.path.length).toBeGreaterThan(0);
    for (const coord of household!.path) {
      expect(isBridgeTile(getTileAt(world, coord.gx, coord.gz))).toBe(false);
    }
  }

  const mill = mills[0]!;
  const millRead = readMillPlacement(world, mill.gx, mill.gz);
  expect(millRead.legal).toBe(true);
  expect(millRead.openSky).toBe(true);

  const graph = buildVillagePathGraph(world);
  expect(graph.gardens).toHaveLength(1);
  let sim = createVillageSimState();
  const visitors = new Set<string>();
  let firstSale = Infinity;
  for (let i = 0; i < 1050; i++) {
    sim = stepVillageSim(sim, world, 0.1, graph, true);
    if (sim.production.totals.sold > 0) firstSale = Math.min(firstSale, sim.elapsed);
    for (const agent of sim.agents) {
      if (
        agent.targetId === market.id &&
        agent.visit?.stage === "handoff" &&
        cottages.some((cottage) => cottage.id === agent.homeId)
      )
        visitors.add(agent.homeId);
    }
    if (visitors.size >= 2 && firstSale < Infinity) break;
  }
  for (const cottage of cottages) expect(visitors.has(cottage.id)).toBe(true);
  expect(firstSale).toBeLessThan(60);
  expect(sim.production.totals.milled).toBeGreaterThan(0);
  expect(sim.production.totals.sold).toBeGreaterThan(0);
  expect(sim.combat.raiders).toHaveLength(0);
  const cleared = applyVillageCommand(world, {
    type: "paint_foliage",
    cells: marketGardenCells(market),
    foliage: "none",
  });
  // Bread service comes from the mill on its own; the old two-bed garden pad
  // is no longer required for a market to serve households.
  expect(getFestivalResult(cleared).served).toBe(2);
  const result = getFestivalResult(world);
  expect(result).toMatchObject({
    grade: "silver",
    waitingIds: [],
    served: 2,
    total: 2,
    servedIds: cottages.map((cottage) => cottage.id),
  });
};

function growToGold(opening: VillageWorld, expansion: Placement[]) {
  let world = opening;
  for (const placement of expansion) {
    world = applyPlacement(world, placement);
    const service = getFestivalResult(world);
    expect(service.waitingIds).toHaveLength(service.total === 3 && placement.kind === "cottage" ? 1 : 0);
  }
  const graph = buildVillagePathGraph(world);
  let sim = createVillageSimState();
  let delivered = 0;
  let merchantCoins = 0;
  for (let step = 0; step < 1200; step += 1) {
    const before = sim.treasury.delivered;
    sim = stepVillageSim(sim, world, 0.1, graph, true, 15);
    delivered += sim.treasury.delivered - before;
    for (const event of sim.recentDeliveries) {
      if (event.at === sim.elapsed && event.id.startsWith("hall-market-")) merchantCoins += event.points;
    }
    if (sim.production.totals.sold > 0 && merchantCoins >= 4) break;
  }
  expect(merchantCoins).toBeGreaterThan(0);
  expect(merchantCoins).toBeGreaterThan(delivered / 2);
  expect(sim.production.totals.sold).toBeGreaterThan(0);
  expect(getFestivalResult(world)).toMatchObject({ grade: "gold", served: 4, total: 4 });
}

describe("Continuous daylight on the founding island", () => {
  it("serves two cottages from a mill-first opening beside the brook", () => {
    const world = buildOpening([
      { kind: "windmill", gx: 8, gz: 9 },
      { kind: "cottage", gx: 7, gz: 10 },
      { kind: "market", gx: 3, gz: 9 },
      { kind: "cottage", gx: 7, gz: 6 },
    ]);

    expectWorkingMarket(world);
    growToGold(world, [
      { kind: "cottage", gx: 2, gz: 5 },
      { kind: "market", gx: 9, gz: 8 },
      { kind: "cottage", gx: 7, gz: 5 },
    ]);
  });

  it("serves two cottages from a different market-first opening on the hall green", () => {
    const world = buildOpening([
      { kind: "market", gx: 7, gz: 8 },
      { kind: "windmill", gx: 7, gz: 10 },
      { kind: "cottage", gx: 7, gz: 6 },
      { kind: "cottage", gx: 5, gz: 10 },
    ]);

    expectWorkingMarket(world);
    growToGold(world, [
      { kind: "cottage", gx: 7, gz: 5 },
      { kind: "market", gx: 3, gz: 9 },
      { kind: "cottage", gx: 2, gz: 5 },
    ]);
  });

  it("orders the local brush by Places, Connectors, and Living Ground", () => {
    expect(FESTIVAL_KIT).toEqual([
      "cottage", "windmill", "market",
      "cobble_road", "stone_bridge",
      "flower_bed", "pine_grove",
    ]);
  });
});
