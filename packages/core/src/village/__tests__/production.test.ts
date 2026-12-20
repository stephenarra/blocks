import { describe, expect, it } from "vitest";
import {
  MARKET_FLOUR_CAP,
  MARKET_PRODUCE_CAP,
  MILL_BASE_SECONDS,
  advanceProduction,
  buildVillagePathGraph,
  createProductionState,
  createVillageSimState,
  describeMarketProduction,
  describeMillProduction,
  getBuildingCritters,
  getProductionEventsFor,
  linkedCustomerHomes,
  makeAgent,
  marketGardenCells,
  marketSaleSeconds,
  millProcessingSeconds,
  resolveAgentIdentity,
  stepVillageSim,
  tileKey,
  type GardenState,
  type VillageBuilding,
  type VillageColorId,
  type VillageMode,
  type VillageProductionState,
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

const meadowWorld = (
  buildings: Record<string, VillageBuilding>,
  paths: Array<[number, number]>,
  mode: VillageMode = "flow"
): VillageWorld => {
  const tiles: Record<string, VillageTile> = {};
  for (let gz = 0; gz < 20; gz += 1) {
    for (let gx = 0; gx < 20; gx += 1) {
      tiles[tileKey(gx, gz)] = tile();
    }
  }
  for (const [gx, gz] of paths) {
    tiles[tileKey(gx, gz)] = tile({ hasPath: true });
  }
  return {
    version: 1,
    width: 20,
    height: 20,
    seed: 11,
    timeOfDay: "day",
    mode,
    tiles,
    buildings,
  };
};

const withGarden = (
  world: VillageWorld,
  marketId: string,
  rotation: VillageBuilding["rotation"] = 1
): VillageWorld => {
  const market = world.buildings[marketId]!;
  market.rotation = rotation;
  for (const cell of marketGardenCells(market)) {
    world.tiles[tileKey(cell.gx, cell.gz)] = tile({ foliage: "flowers" });
  }
  return world;
};

const overflowWorld = (marketCount: 1 | 2 = 1): VillageWorld => {
  const paths: Array<[number, number]> = [];
  for (let gx = 2; gx <= 18; gx += 1) paths.push([gx, 10]);
  const world = meadowWorld(
    {
      mill: building("mill", 4, 9, "mill", "sage"),
      market: building("market", 10, 9, "market"),
      ...(marketCount === 2
        ? { market2: building("market2", 16, 9, "market") }
        : {}),
      long: building("long", 14, 9, "cottage"),
      near_a: building("near_a", 8, 9, "cottage"),
      near_b: building("near_b", 12, 9, "cottage"),
    },
    paths
  );
  withGarden(world, "market");
  if (marketCount === 2) withGarden(world, "market2");
  return world;
};

const chainWorld = (): VillageWorld => {
  const paths: Array<[number, number]> = [];
  for (let gx = 4; gx <= 13; gx += 1) paths.push([gx, 11]);
  paths.push([13, 12]);
  paths.push([13, 13]);
  const world = meadowWorld(
    {
      cottage: building("cottage", 4, 10, "cottage", "terracotta"),
      market: building("market", 10, 10, "market", "terracotta"),
      mill: building("mill", 13, 13, "mill", "sage"),
    },
    paths
  );
  for (const [gx, gz] of [
    [11, 10],
    [12, 10],
  ] as const) {
    world.tiles[tileKey(gx, gz)] = tile({ foliage: "flowers" });
  }
  return world;
};

const growingGarden = (
  marketId: string,
  progress = 0.5
): Record<string, GardenState> => {
  const world = chainWorld();
  const graph = buildVillagePathGraph(world);
  const plot = graph.gardens.find((entry) => entry.marketId === marketId);
  return {
    [marketId]: {
      identity: plot?.identity ?? "garden",
      phase: "grow",
      progress,
      harvests: 0,
    },
  };
};

const seededProduction = (
  market?: Partial<VillageProductionState["markets"][string]>,
  mill?: Partial<VillageProductionState["mills"][string]>
): VillageProductionState => {
  const state = createProductionState();
  state.markets.market = {
    harvestsSeen: 0,
    produce: 0,
    flour: 0,
    sold: 0,
    nextSaleTimer: 2.8,
    ...market,
  };
  state.mills.mill = {
    produce: 0,
    flour: 0,
    processing: 0,
    batches: 0,
    ...mill,
  };
  return state;
};

describe("critter identities and preferences", () => {
  it("gives every resident, worker and courier a stable name and favorite dish", () => {
    const world = chainWorld();
    const market = world.buildings.market!;
    const cottage = world.buildings.cottage!;

    const first = getBuildingCritters(world, market);
    const second = getBuildingCritters(world, market);
    expect(first).toEqual(second);
    expect(first.map((entry) => entry.roleLabel)).toEqual([
      "Stallkeeper",
      "Gardener",
    ]);
    for (const view of first) {
      expect(view.identity.name.split(" ")).toHaveLength(2);
      expect(view.identity.favoriteDish.length).toBeGreaterThan(0);
      expect(["produce", "flour"]).toContain(view.identity.favoriteGood);
      expect(view.identity.preferenceLabel).toContain("Loves");
    }
    expect(first[0]!.identity.name).not.toBe(first[1]!.identity.name);

    const residents = getBuildingCritters(world, cottage);
    expect(residents.length).toBeGreaterThanOrEqual(2);
    expect(residents.every((entry) => entry.roleLabel === "Resident")).toBe(
      true
    );
    expect(new Set(residents.map((entry) => entry.identity.name)).size).toBe(
      residents.length
    );

    const courier = makeAgent(world, 1, {
      color: "terracotta",
      homeId: "cottage",
      targetId: "market",
      path: [
        { gx: 4, gz: 11 },
        { gx: 10, gz: 11 },
      ],
      cargo: "coins",
      goods: "produce",
      productionJob: "market_to_mill",
    });
    expect(courier.name).toBeTruthy();
    expect(courier.favoriteDish).toBeTruthy();
    expect(["produce", "flour"]).toContain(courier.favoriteGood);
    expect(resolveAgentIdentity(courier).name).toBe(courier.name);

    const withCourier = getBuildingCritters(world, market, [courier]);
    const active = withCourier.find((entry) => entry.active);
    expect(active).toBeDefined();
    expect(active?.identity.name).toBe(courier.name);
    expect(active?.status).toContain("fresh produce");
  });
});

describe("playable garden -> windmill -> market chain", () => {
  it("harvests, hauls produce, mills flour, restocks the stall and pays a sale", () => {
    const world = chainWorld();
    const graph = buildVillagePathGraph(world);
    expect(graph.gardens).toHaveLength(1);
    let sim = createVillageSimState();
    const eventKinds = new Set<string>();
    const seenHaulers = new Set<string>();
    const seenEventIds = new Set<string>();
    for (
      let step = 0;
      step < 1800 && sim.production.totals.sold < 1;
      step += 1
    ) {
      sim = stepVillageSim(sim, world, 0.1, graph);
      for (const event of sim.production.recentEvents) {
        if (seenEventIds.has(event.id)) continue;
        seenEventIds.add(event.id);
        eventKinds.add(event.kind);
      }
      for (const agent of sim.agents) {
        if (agent.productionJob && !agent.returning && agent.goods) {
          seenHaulers.add(`${agent.productionJob}:${agent.goods}`);
        }
      }
    }

    expect(seenHaulers).toEqual(
      new Set(["market_to_mill:produce", "mill_to_market:flour"])
    );
    for (const kind of [
      "harvest",
      "haul_produce",
      "milled",
      "restock",
      "sale",
    ]) {
      expect(eventKinds.has(kind)).toBe(true);
    }
    expect(sim.production.totals.harvests).toBeGreaterThanOrEqual(1);
    expect(sim.production.totals.milled).toBeGreaterThanOrEqual(1);
    expect(sim.production.totals.restocked).toBeGreaterThanOrEqual(1);
    expect(sim.production.totals.sold).toBeGreaterThanOrEqual(1);
    expect(sim.servedCount).toBeGreaterThanOrEqual(1);
    expect(sim.recentDeliveries.some((event) => event.id.startsWith("delivery-production-"))).toBe(true);
    expect(sim.production.markets.market?.sold).toBeGreaterThanOrEqual(1);
    expect(sim.production.mills.mill?.batches).toBeGreaterThanOrEqual(1);
    expect(
      sim.production.recentEvents.every((event) => event.message.length > 0)
    ).toBe(true);
  });

  it("keeps sandbox play free of production payouts", () => {
    const world = chainWorld();
    world.mode = "sandbox";
    const graph = buildVillagePathGraph(world);
    let sim = createVillageSimState();
    for (let step = 0; step < 500; step += 1) {
      sim = stepVillageSim(sim, world, 0.1, graph);
    }
    expect(sim.production.totals).toEqual({
      harvests: 0,
      milled: 0,
      restocked: 0,
      sold: 0,
    });
    expect(sim.production.recentEvents).toEqual([]);
    expect(sim.servedCount).toBe(0);
  });
});

describe("legible stall and mill reasons", () => {
  it("explains a missing garden, then growing progress, then selling", () => {
    const noGarden = meadowWorld(
      { market: building("market", 10, 10, "market") },
      [
        [10, 11],
        [11, 10],
      ]
    );
    const noGardenGraph = buildVillagePathGraph(noGarden);
    expect(noGardenGraph.gardens).toEqual([]);
    const blocked = describeMarketProduction(
      noGarden,
      noGardenGraph,
      "market",
      createProductionState(),
      {},
      [],
      0
    );
    expect(blocked?.tone).toBe("blocked");
    expect(blocked?.reason).toContain("No kitchen garden");
    expect(blocked?.reason).toContain("meadow");

    const world = chainWorld();
    const graph = buildVillagePathGraph(world);
    const growing = describeMarketProduction(
      world,
      graph,
      "market",
      seededProduction(),
      growingGarden("market", 0.5),
      [],
      0
    );
    expect(growing?.tone).toBe("waiting");
    expect(growing?.reason).toContain("Waiting for the next harvest");
    expect(growing?.reason).toContain("50%");
    expect(growing?.steps.find((step) => step.key === "garden")?.detail).toBe(
      "Growing 50%"
    );

    const stocked = describeMarketProduction(
      world,
      graph,
      "market",
      seededProduction({
        flour: 2,
        produce: 1,
        nextSaleTimer: 1.5,
      }),
      growingGarden("market"),
      [],
      0
    );
    expect(stocked?.tone).toBe("working");
    expect(stocked?.reason).toContain("Selling baked goods");
    expect(stocked?.reason).toContain("1.5s");
    expect(stocked?.flour).toBe(2);
    expect(stocked?.produce).toBe(1);

    const noCustomers = describeMarketProduction(
      noGarden,
      noGardenGraph,
      "market",
      seededProduction({ flour: 1 }),
      {},
      [],
      0
    );
    expect(noCustomers?.tone).toBe("blocked");
    expect(noCustomers?.reason).toContain("No cottage customers");
  });

  it("explains direct produce sales, reserved produce and full mill input", () => {
    const world = chainWorld();
    const graph = buildVillagePathGraph(world);
    const noMill = meadowWorld(
      {
        cottage: building("cottage", 4, 10, "cottage"),
        market: building("market", 10, 10, "market"),
      },
      [
        [4, 11],
        [5, 11],
        [6, 11],
        [7, 11],
        [8, 11],
        [9, 11],
        [10, 11],
      ]
    );
    const noMillGraph = buildVillagePathGraph(noMill);
    const direct = describeMarketProduction(
      noMill,
      noMillGraph,
      "market",
      seededProduction({ produce: 2, nextSaleTimer: 0.8 }),
      {},
      [],
      0
    );
    expect(direct?.tone).toBe("working");
    expect(direct?.reason).toContain("No windmill linked");
    expect(direct?.reason).toContain("fresh produce directly");

    const reserved = describeMarketProduction(
      world,
      graph,
      "market",
      seededProduction({ produce: 2 }),
      {},
      [],
      0
    );
    expect(reserved?.tone).toBe("waiting");
    expect(reserved?.reason).toContain("next haul");
    expect(reserved?.reason).toContain("Windmill");

    const fullInput = describeMarketProduction(
      world,
      graph,
      "market",
      seededProduction({ produce: 2 }, { produce: 4 }),
      {},
      [],
      0
    );
    expect(fullInput?.tone).toBe("blocked");
    expect(fullInput?.reason).toContain("Windmill input is full");
  });

  it("explains mill processing, shipping, blocked routes and feedback", () => {
    const world = chainWorld();
    const graph = buildVillagePathGraph(world);
    const processing = describeMillProduction(
      world,
      graph,
      "mill",
      seededProduction(undefined, { produce: 1, processing: 0.5 }),
      []
    );
    expect(processing?.tone).toBe("working");
    expect(processing?.reason).toContain("Milling fresh produce");
    expect(processing?.reason).toContain("50%");
    expect(processing?.steps.find((step) => step.key === "mill")?.detail).toBe(
      "Milling 50%"
    );
    expect(processing?.processingProgress).toBe(0.5);

    const ready = describeMillProduction(
      world,
      graph,
      "mill",
      seededProduction(undefined, { flour: 2 }),
      []
    );
    expect(ready?.tone).toBe("ready");
    expect(ready?.reason).toContain("Flour & bread ready");

    const isolated = meadowWorld(
      { mill: building("mill", 13, 13, "mill") },
      [[13, 12]]
    );
    const isolatedGraph = buildVillagePathGraph(isolated);
    const blocked = describeMillProduction(
      isolated,
      isolatedGraph,
      "mill",
      createProductionState(),
      []
    );
    expect(blocked?.tone).toBe("blocked");
    expect(blocked?.reason).toContain("No market linked");

    const fullFlour = describeMillProduction(
      world,
      graph,
      "mill",
      seededProduction(undefined, {
        produce: 1,
        flour: 4,
      }),
      []
    );
    expect(fullFlour?.tone).toBe("blocked");
    expect(fullFlour?.reason).toContain("Flour store is full");

    const production = seededProduction(
      { flour: 1 },
      { produce: 1 }
    );
    production.recentEvents = [
      {
        id: "production-1",
        kind: "harvest",
        buildingId: "market",
        at: 1,
        amount: 1,
        good: "produce",
        message: "First event",
      },
      {
        id: "production-2",
        kind: "restock",
        buildingId: "market",
        sourceId: "mill",
        at: 2,
        amount: 1,
        good: "flour",
        message: "Second event",
      },
      {
        id: "production-3",
        kind: "sale",
        buildingId: "market",
        at: 3,
        amount: 1,
        points: 3,
        good: "flour",
        boosted: true,
        message: "Third event",
      },
    ];
    expect(getProductionEventsFor(production, "mill", 2).map((e) => e.message)).toEqual([
      "Second event",
    ]);
    expect(getProductionEventsFor(production, "market", 2).map((e) => e.message)).toEqual([
      "Third event",
      "Second event",
    ]);
    const report = describeMarketProduction(
      world,
      graph,
      "market",
      production,
      growingGarden("market"),
      [],
      0
    );
    expect(report?.events[0]?.message).toBe("Third event");
  });

  it("pays one point per sale and reports it without a score tag", () => {
    const world = chainWorld();
    const graph = buildVillagePathGraph(world);
    const production = seededProduction({
      flour: 1,
      nextSaleTimer: 0.05,
    });
    const sale = advanceProduction(
      world,
      graph,
      production,
      {},
      [],
      10,
      0.1
    );
    expect(sale.servedDelta).toBe(1);
    expect(sale.deliveries).toHaveLength(1);
    const delivery = sale.deliveries[0]!;
    expect(delivery).toMatchObject({
      gx: 10,
      gz: 10,
      cargo: "coins",
      points: 1,
      harmony: false,
      plaza: false,
    });
    const event = sale.production.recentEvents.find(
      (entry) => entry.kind === "sale"
    );
    expect(event).toBeDefined();
    expect(event?.critterName).toBeTruthy();
    expect(event?.message).toContain(event!.critterName!);
    expect(event?.message).not.toMatch(/\(\+\d+\)/);
    expect(event?.boosted).toBe(delivery.harmony);
    expect(event?.points).toBe(1);
    expect(sale.production.markets.market?.flour).toBe(0);
    expect(sale.production.markets.market?.sold).toBe(1);
    expect(sale.production.totals.sold).toBe(1);
  });

  it("matches timed market customer eligibility in sales, with a legacy opt-out", () => {
    const paths: Array<[number, number]> = [];
    for (let gx = 2; gx <= 18; gx += 1) paths.push([gx, 10]);
    const farWorld = withGarden(
      meadowWorld(
        {
          mill: building("mill", 17, 9, "mill", "sage"),
          market: building("market", 15, 9, "market"),
          far: building("far", 2, 9, "cottage"),
        },
        paths
      ),
      "market"
    );
    const farGraph = buildVillagePathGraph(farWorld);
    expect(linkedCustomerHomes(farWorld, farGraph, "market")).toEqual([]);
    expect(
      linkedCustomerHomes(farWorld, farGraph, "market", {
        timedCustomers: false,
      }).map((home) => home.id)
    ).toEqual(["far"]);

    const timedSale = advanceProduction(
      farWorld,
      farGraph,
      seededProduction({ flour: 1, nextSaleTimer: 0.05 }),
      {},
      [],
      10,
      0.1
    );
    expect(timedSale.servedDelta).toBe(0);
    expect(timedSale.production.totals.sold).toBe(0);

    const legacySale = advanceProduction(
      farWorld,
      farGraph,
      seededProduction({ flour: 1, nextSaleTimer: 0.05 }),
      {},
      [],
      10,
      0.1,
      { timedCustomers: false }
    );
    expect(legacySale.servedDelta).toBe(1);
    expect(legacySale.production.totals.sold).toBe(1);

    const nearWorld = withGarden(
      meadowWorld(
        {
          mill: building("mill", 17, 9, "mill", "sage"),
          market: building("market", 15, 9, "market"),
          near: building("near", 12, 9, "cottage"),
        },
        paths
      ),
      "market"
    );
    const nearSale = advanceProduction(
      nearWorld,
      buildVillagePathGraph(nearWorld),
      seededProduction({ flour: 1, nextSaleTimer: 0.05 }),
      {},
      [],
      10,
      0.1
    );
    expect(nearSale.servedDelta).toBe(1);
    expect(nearSale.production.totals.sold).toBe(1);
  });

  it("sells timed flour only to uniquely assigned cottage households", () => {
    const world = overflowWorld(1);
    const graph = buildVillagePathGraph(world);
    expect(
      linkedCustomerHomes(world, graph, "market").map((home) => home.id)
    ).toEqual(["near_a", "near_b"]);
    expect(
      linkedCustomerHomes(world, graph, "market", {
        timedCustomers: false,
      }).map((home) => home.id)
    ).toEqual(["long", "near_a", "near_b"]);

    const assignedNames = new Set(
      ["near_a", "near_b"].flatMap((id) =>
        getBuildingCritters(world, world.buildings[id]!).map(
          (view) => view.identity.name
        )
      )
    );
    const overflowNames = new Set(
      getBuildingCritters(world, world.buildings.long!).map(
        (view) => view.identity.name
      )
    );
    let production = seededProduction({ flour: 6, nextSaleTimer: 0.05 });
    let served = 0;
    const buyers: string[] = [];
    for (let index = 0; index < 6; index += 1) {
      const sale = advanceProduction(
        world,
        graph,
        production,
        {},
        [],
        10 + index * 3,
        3
      );
      production = sale.production;
      served += sale.servedDelta;
      const fresh = sale.production.recentEvents.filter(
        (event) => event.kind === "sale" && event.at === 10 + index * 3
      );
      expect(fresh).toHaveLength(1);
      buyers.push(fresh[0]!.critterName!);
    }
    expect(served).toBe(6);
    expect(buyers).toHaveLength(6);
    expect(buyers.every((name) => assignedNames.has(name))).toBe(true);
    expect(buyers.some((name) => overflowNames.has(name))).toBe(false);

    const relieved = overflowWorld(2);
    const relievedGraph = buildVillagePathGraph(relieved);
    expect(
      linkedCustomerHomes(relieved, relievedGraph, "market").map(
        (home) => home.id
      )
    ).toEqual(["near_a", "near_b"]);
    expect(
      linkedCustomerHomes(relieved, relievedGraph, "market2").map(
        (home) => home.id
      )
    ).toEqual(["long"]);
  });

  it("keeps connected produce sales when no mill is reachable", () => {
    const world = withGarden(
      meadowWorld(
        {
          market: building("market", 10, 9, "market"),
          near: building("near", 8, 9, "cottage"),
          also: building("also", 12, 9, "cottage"),
          far: building("far", 16, 9, "cottage"),
        },
        Array.from({ length: 17 }, (_, index) => [2 + index, 10] as [number, number])
      ),
      "market"
    );
    const graph = buildVillagePathGraph(world);
    expect(
      linkedCustomerHomes(world, graph, "market").map((home) => home.id)
    ).toEqual(["also", "far", "near"]);
    const sale = advanceProduction(
      world,
      graph,
      seededProduction({ produce: 2, nextSaleTimer: 0.05 }),
      {},
      [],
      10,
      0.1
    );
    expect(sale.servedDelta).toBeGreaterThanOrEqual(1);
    expect(sale.production.totals.sold).toBeGreaterThanOrEqual(1);
    expect(
      sale.production.recentEvents.some(
        (event) => event.kind === "sale" && event.good === "produce"
      )
    ).toBe(true);
  });

  it("dispatches local Festival cottages by assignment while shared rooms keep connected dispatch", () => {
    const demand = (buildingId: string) => ({
      buildingId,
      color: "terracotta" as VillageColorId,
      pins: 6,
      maxPins: 6,
      spawnTimer: 5.5,
      congestionScore: 0,
    });
    const seenMarketVisitors = (
      world: VillageWorld,
      festivalWeek: boolean,
      steps: number
    ) => {
      const graph = buildVillagePathGraph(world);
      let sim: ReturnType<typeof createVillageSimState> = {
        ...createVillageSimState(),
        demands: {
          market: demand("market"),
          ...(world.buildings.market2 ? { market2: demand("market2") } : {}),
        },
      };
      const seen = new Set<string>();
      const byMarket: Record<string, Set<string>> = {};
      for (let step = 0; step < steps; step += 1) {
        sim = stepVillageSim(sim, world, 0.1, graph, festivalWeek);
        for (const agent of sim.agents) {
          if (!agent.targetId.startsWith("market")) continue;
          seen.add(agent.homeId);
          (byMarket[agent.targetId] ??= new Set()).add(agent.homeId);
        }
      }
      return { seen, byMarket };
    };

    const oneStall = overflowWorld(1);
    const localOne = seenMarketVisitors(oneStall, true, 60);
    expect([...localOne.seen].sort()).toEqual(["near_a", "near_b"]);
    expect(localOne.byMarket.market?.has("long")).toBe(false);

    const localTwo = seenMarketVisitors(overflowWorld(2), true, 120);
    expect(localTwo.byMarket.market2?.has("long")).toBe(true);
    expect([...localTwo.seen].sort()).toEqual(["long", "near_a", "near_b"]);

    const shared = seenMarketVisitors(oneStall, false, 60);
    expect(shared.seen.has("long")).toBe(true);
    expect([...shared.seen].sort()).toEqual(["long", "near_a", "near_b"]);
  });

  it("keeps caps positive and makes level-2 processing faster", () => {
    expect(MARKET_PRODUCE_CAP).toBeGreaterThan(0);
    expect(MARKET_FLOUR_CAP).toBeGreaterThan(0);
    const lvl1 = building("one", 10, 10, "mill", "sage", 1);
    const lvl2 = building("two", 10, 10, "mill", "sage", 2);
    expect(MILL_BASE_SECONDS).toBeGreaterThan(0);
    expect(millProcessingSeconds(lvl2)).toBeLessThan(
      millProcessingSeconds(lvl1)
    );
    expect(marketSaleSeconds(lvl2)).toBeLessThan(marketSaleSeconds(lvl1));
  });
});
