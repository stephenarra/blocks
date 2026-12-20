import { describe, expect, it } from "vitest";
import { describeCritterDuty, describeCritterRole } from "../critterIdentity";
import { createProductionState, type VillageProductionState } from "../production";
import { createFoundingVillage } from "../rules";
import {
  tileKey,
  type GridCoord,
  type VillageBuilding,
  type VillageColorId,
  type VillageMode,
  type VillageTile,
  type VillageTimeOfDay,
  type VillageWorld,
} from "../schema";
import {
  buildVillagePathGraph,
  createVillageSimState,
  stepVillageSim,
  type VillageSimState,
  type VillageTreasury,
} from "../simulation";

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

const meadowWorld = ({
  buildings,
  paths,
  mode = "flow",
  timeOfDay = "day",
}: {
  buildings: Record<string, VillageBuilding>;
  paths: Array<[number, number]>;
  mode?: VillageMode;
  timeOfDay?: VillageTimeOfDay;
}): VillageWorld => {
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
    timeOfDay,
    mode,
    tiles,
    buildings,
  };
};

const rowPaths = (from: number, to: number, gz = 11): Array<[number, number]> =>
  Array.from({ length: to - from + 1 }, (_, index) => [from + index, gz]);

const hallMarketWorld = (): VillageWorld =>
  meadowWorld({
    buildings: {
      town_center: building("town_center", 2, 10, "town_center"),
      market: building("market", 10, 10, "market"),
      cottage: building("cottage", 8, 10, "cottage"),
    },
    paths: rowPaths(2, 12),
  });

const hallLaneWorld = (): VillageWorld =>
  meadowWorld({
    buildings: {
      town_center: building("town_center", 2, 10, "town_center"),
    },
    paths: rowPaths(2, 8),
    // No ambient strollers, so the basket trip timing is the lane alone.
    timeOfDay: "dusk",
  });

const seededSale = (
  overrides: Partial<VillageProductionState["markets"][string]> = {}
): VillageProductionState => {
  const state = createProductionState();
  state.markets.market = {
    harvestsSeen: 0,
    produce: 1,
    flour: 0,
    sold: 0,
    nextSaleTimer: 0.05,
    ...overrides,
  };
  return state;
};

const quietTreasury = (
  overrides: Partial<VillageTreasury> = {}
): VillageTreasury => ({
  delivered: 0,
  pending: {},
  welcomeDone: true,
  hasTraded: false,
  ...overrides,
});

const arrivalAtHall = (sim: VillageSimState, world: VillageWorld) => {
  const hall = world.buildings.town_center!;
  return sim.recentDeliveries.filter(
    (event) =>
      event.gx === hall.gx &&
      event.gz === hall.gz &&
      event.cargo === "coins" &&
      event.color === hall.color
  );
};

describe("local daylight hall deliveries", () => {
  it("delays a market sale coin until its courier reaches the hall", () => {
    const world = hallMarketWorld();
    const graph = buildVillagePathGraph(world);
    let sim = createVillageSimState();
    sim.treasury = quietTreasury();
    sim.production = seededSale();

    sim = stepVillageSim(sim, world, 0.1, graph, true, 15);
    expect(sim.treasury.delivered).toBe(0);
    expect(sim.treasury.pending.market).toBe(1);
    expect(sim.recentDeliveries.some((event) => event.gx === 10 && event.gz === 10)).toBe(false);
    const courier = sim.agents.find((agent) => agent.hallDelivery === "market");
    expect(courier).toMatchObject({
      homeId: "market",
      targetId: "town_center",
      cargo: "coins",
      returning: false,
    });
    expect(describeCritterRole(courier!)).toBe("Merchant");
    expect(describeCritterDuty(courier!)).toContain("one coin from the market to the town hall");
    expect(graph.buildingEntries.market).toContainEqual(courier!.path[0]);
    expect(graph.buildingEntries.town_center).toContainEqual(
      courier!.path[courier!.path.length - 1]
    );

    let steps = 0;
    while (sim.treasury.delivered < 2 && steps < 120) {
      sim = stepVillageSim(sim, world, 0.1, graph, true, 15);
      steps += 1;
    }
    expect(sim.treasury.delivered).toBe(2);
    expect(sim.treasury.pending.market).toBeUndefined();
    expect(sim.treasury.hasTraded).toBe(true);
    expect(arrivalAtHall(sim, world)).toHaveLength(1);
    expect(arrivalAtHall(sim, world)[0]?.points).toBe(2);
    expect(sim.recentDeliveries[0]?.id.startsWith("hall-")).toBe(true);

    const deliveredAt = sim.elapsed;
    for (let step = 0; step < 20; step += 1) {
      sim = stepVillageSim(sim, world, 0.1, graph, true, 15);
    }
    expect(sim.elapsed).toBeGreaterThan(deliveredAt);
    expect(sim.treasury.delivered).toBe(2);
  });

  it("carries one coin pouch per market at a time and is deterministic", () => {
    const run = () => {
      const world = hallMarketWorld();
      let sim = createVillageSimState();
      sim.treasury = quietTreasury();
      sim.production = seededSale({ produce: 3 });
      const log: string[] = [];
      let maxCouriers = 0;
      for (let step = 0; step < 260; step += 1) {
        sim = stepVillageSim(sim, world, 0.1, buildVillagePathGraph(world), true, 15);
        const couriers = sim.agents.filter(
          (agent) => agent.hallDelivery === "market" && agent.homeId === "market"
        );
        maxCouriers = Math.max(maxCouriers, couriers.length);
        log.push(
          `${sim.treasury.delivered}:${sim.treasury.pending.market ?? 0}:${couriers
            .map((agent) => agent.id)
            .join(",")}`
        );
      }
      return { log, maxCouriers, treasury: sim.treasury };
    };
    const first = run();
    const second = run();
    expect(first.maxCouriers).toBe(1);
    expect(first.treasury).toEqual({
      delivered: 6,
      pending: {},
      welcomeDone: true,
      hasTraded: true,
    });
    expect(second).toEqual(first);
  });

  it("keeps a disconnected sale pending and pays once the lane is restored", () => {
    const world = hallMarketWorld();
    const column = new Map<string, VillageTile>();
    for (let gz = 0; gz < world.height; gz += 1) {
      const key = tileKey(6, gz);
      column.set(key, world.tiles[key]!);
      world.tiles[key] = tile({ terrain: "water", elevation: 0 });
    }
    let sim = createVillageSimState();
    sim.treasury = quietTreasury();
    sim.production = seededSale();

    sim = stepVillageSim(sim, world, 0.1, buildVillagePathGraph(world), true, 15);
    expect(sim.treasury.pending.market).toBe(1);
    expect(sim.treasury.delivered).toBe(0);
    expect(sim.agents.some((agent) => agent.hallDelivery === "market")).toBe(false);
    for (let step = 0; step < 40; step += 1) {
      sim = stepVillageSim(sim, world, 0.1, buildVillagePathGraph(world), true, 15);
    }
    expect(sim.treasury.pending.market).toBe(1);
    expect(sim.treasury.delivered).toBe(0);
    expect(sim.agents.some((agent) => agent.hallDelivery === "market")).toBe(false);
    expect(arrivalAtHall(sim, world)).toHaveLength(0);

    for (const [key, original] of column) world.tiles[key] = original;
    const restored = buildVillagePathGraph(world);
    sim = stepVillageSim(sim, world, 0.1, restored, true, 15);
    expect(sim.agents.filter((agent) => agent.hallDelivery === "market")).toHaveLength(1);
    let steps = 0;
    while (sim.treasury.delivered < 2 && steps < 120) {
      sim = stepVillageSim(sim, world, 0.1, restored, true, 15);
      steps += 1;
    }
    expect(sim.treasury.delivered).toBe(2);
    expect(sim.treasury.pending.market).toBeUndefined();
    expect(sim.treasury.hasTraded).toBe(true);
    expect(arrivalAtHall(sim, world)).toHaveLength(1);
    expect(arrivalAtHall(sim, world)[0]?.points).toBe(2);
  });

  it("drops an in-transit courier when the route is cut so recovery never duplicates", () => {
    const world = hallMarketWorld();
    let sim = createVillageSimState();
    sim.treasury = quietTreasury();
    sim.production = seededSale();
    sim = stepVillageSim(sim, world, 0.1, buildVillagePathGraph(world), true, 15);
    expect(sim.agents.filter((agent) => agent.hallDelivery === "market")).toHaveLength(1);

    const column = new Map<string, VillageTile>();
    for (let gz = 0; gz < world.height; gz += 1) {
      const key = tileKey(6, gz);
      column.set(key, world.tiles[key]!);
      world.tiles[key] = tile({ terrain: "water", elevation: 0 });
    }
    sim = stepVillageSim(sim, world, 0.1, buildVillagePathGraph(world), true, 15);
    expect(sim.treasury.pending.market).toBe(1);
    expect(sim.treasury.delivered).toBe(0);
    expect(sim.agents.some((agent) => agent.hallDelivery === "market")).toBe(false);

    for (const [key, original] of column) world.tiles[key] = original;
    const restored = buildVillagePathGraph(world);
    for (let step = 0; step < 160; step += 1) {
      sim = stepVillageSim(sim, world, 0.1, restored, true, 15);
      expect(
        sim.agents.filter((agent) => agent.hallDelivery === "market")
      ).toHaveLength(sim.treasury.delivered < 2 ? 1 : 0);
    }
    expect(sim.treasury.delivered).toBe(2);
    expect(sim.treasury.hasTraded).toBe(true);
    expect(sim.treasury.pending).toEqual({});
  });

  it("walks the opening welcome basket once, then only tops up a short purse", () => {
    const world = hallLaneWorld();
    const graph = buildVillagePathGraph(world);
    let sim = createVillageSimState();
    let firstBasket: number | undefined;
    let arrival: number | undefined;
    let arrivalSim: VillageSimState | undefined;
    for (let step = 0; step < 200; step += 1) {
      sim = stepVillageSim(sim, world, 0.1, graph, true, 15);
      const gardener = sim.agents.find(
        (agent) => agent.hallDelivery === "garden"
      );
      if (gardener && firstBasket === undefined) {
        firstBasket = sim.elapsed;
        expect(gardener).toMatchObject({
          targetId: "town_center",
          cargo: "none",
          goods: "produce",
        });
        expect(describeCritterRole(gardener)).toBe("Gardener");
        expect(describeCritterDuty(gardener)).toContain("basket to the town hall");
        expect(gardener.path.length).toBeGreaterThan(1);
      }
      if (sim.treasury.welcomeDone && arrival === undefined) {
        arrival = sim.elapsed;
        arrivalSim = sim;
      }
    }
    expect(firstBasket).toBeLessThanOrEqual(0.1);
    expect(arrival).toBeDefined();
    expect(arrivalSim).toBeDefined();
    expect((arrival ?? 0) - (firstBasket ?? 0)).toBeGreaterThanOrEqual(4.5);
    expect((arrival ?? 0) - (firstBasket ?? 0)).toBeLessThanOrEqual(8.5);
    expect(arrivalAtHall(arrivalSim!, world)).toHaveLength(1);
    expect(arrivalAtHall(arrivalSim!, world)[0]?.points).toBe(1);
    expect(sim.treasury).toEqual({
      delivered: 1,
      pending: {},
      welcomeDone: true,
      hasTraded: false,
    });
    const hall = world.buildings.town_center!;
    expect(arrivalSim!.recentDeliveries[0]).toMatchObject({
      gx: hall.gx,
      gz: hall.gz,
      points: 1,
      cargo: "coins",
      color: hall.color,
      harmony: false,
      plaza: false,
    });
  });

  it("walks the opening basket along the founding hall lane in daylight", () => {
    const world = createFoundingVillage(42);
    let sim = createVillageSimState();
    let arrivedAt: number | undefined;
    for (let step = 0; step < 150 && arrivedAt === undefined; step += 1) {
      sim = stepVillageSim(sim, world, 0.1, buildVillagePathGraph(world), true, 15);
      if (sim.treasury.welcomeDone) arrivedAt = sim.elapsed;
    }
    expect(arrivedAt).toBeGreaterThanOrEqual(5);
    expect(arrivedAt).toBeLessThanOrEqual(8);
    expect(sim.treasury.delivered).toBe(1);
  });

  it("repeats eight-second hall baskets only while the purse is below five", () => {
    const world = hallLaneWorld();
    const graph = buildVillagePathGraph(world);
    let full = createVillageSimState();
    full.treasury = quietTreasury();
    for (let step = 0; step < 200; step += 1) {
      full = stepVillageSim(full, world, 0.1, graph, true, 5);
      expect(full.agents.some((agent) => agent.hallDelivery === "garden")).toBe(false);
    }
    expect(full.treasury).toEqual({
      delivered: 0,
      pending: {},
      welcomeDone: true,
      hasTraded: false,
    });

    let short = createVillageSimState();
    short.treasury = quietTreasury();
    const arrivals: number[] = [];
    for (let step = 0; step < 260; step += 1) {
      const before = short.treasury.delivered;
      short = stepVillageSim(short, world, 0.1, graph, true, 4);
      if (short.treasury.delivered > before) arrivals.push(short.elapsed);
    }
    expect(arrivals.length).toBeGreaterThanOrEqual(2);
    expect(arrivals[0]!).toBeGreaterThanOrEqual(7);
    expect(arrivals[0]!).toBeLessThanOrEqual(9);
    expect(arrivals[1]! - arrivals[0]!).toBeGreaterThanOrEqual(7);
    expect(arrivals[1]! - arrivals[0]!).toBeLessThanOrEqual(9);

    // When a parent credits the arrived coin, the next step sees a full purse.
    let credited = createVillageSimState();
    credited.treasury = quietTreasury();
    let purse = 4;
    for (let step = 0; step < 200; step += 1) {
      const before = credited.treasury.delivered;
      credited = stepVillageSim(credited, world, 0.1, graph, true, purse);
      purse += credited.treasury.delivered - before;
    }
    expect(purse).toBe(5);
    expect(credited.treasury.delivered).toBe(1);
  });

  it("slows gardener rescues to roughly 24s after the first trade, only below five coins", () => {
    const world = hallLaneWorld();
    const graph = buildVillagePathGraph(world);
    let full = createVillageSimState();
    full.treasury = quietTreasury({ hasTraded: true });
    for (let step = 0; step < 300; step += 1) {
      full = stepVillageSim(full, world, 0.1, graph, true, 5);
      expect(full.agents.some((agent) => agent.hallDelivery === "garden")).toBe(false);
    }
    expect(full.treasury.delivered).toBe(0);

    let short = createVillageSimState();
    short.treasury = quietTreasury({ hasTraded: true });
    const arrivals: number[] = [];
    for (let step = 0; step < 700; step += 1) {
      const before = short.treasury.delivered;
      short = stepVillageSim(short, world, 0.1, graph, true, 4);
      if (short.treasury.delivered > before) arrivals.push(short.elapsed);
    }
    expect(arrivals.length).toBeGreaterThanOrEqual(2);
    expect(arrivals[0]!).toBeGreaterThanOrEqual(23);
    expect(arrivals[0]!).toBeLessThanOrEqual(25.5);
    expect(arrivals[1]! - arrivals[0]!).toBeGreaterThanOrEqual(23);
    expect(arrivals[1]! - arrivals[0]!).toBeLessThanOrEqual(25.5);
  });

  it("does not strand the gardener when the hall is cut off and restores income", () => {
    const world = hallLaneWorld();
    let sim = createVillageSimState();
    sim = stepVillageSim(sim, world, 0.1, buildVillagePathGraph(world), true, 15);
    expect(sim.agents.some((agent) => agent.hallDelivery === "garden")).toBe(true);

    const hall = world.buildings.town_center!;
    const blockedKeys = [
      { gx: hall.gx - 1, gz: hall.gz },
      { gx: hall.gx + 1, gz: hall.gz },
      { gx: hall.gx, gz: hall.gz - 1 },
      { gx: hall.gx, gz: hall.gz + 1 },
    ].map((cell) => tileKey(cell.gx, cell.gz));
    const snapshot = new Map<string, VillageTile>();
    for (const key of blockedKeys) {
      snapshot.set(key, world.tiles[key]!);
      world.tiles[key] = tile({ terrain: "water", elevation: 0 });
    }
    sim = stepVillageSim(sim, world, 0.1, buildVillagePathGraph(world), true, 15);
    expect(sim.treasury.delivered).toBe(0);
    expect(sim.treasury.welcomeDone).toBe(false);
    expect(sim.agents.some((agent) => agent.hallDelivery === "garden")).toBe(false);

    for (const [key, original] of snapshot) world.tiles[key] = original;
    const restored = buildVillagePathGraph(world);
    sim = stepVillageSim(sim, world, 0.1, restored, true, 15);
    expect(sim.agents.some((agent) => agent.hallDelivery === "garden")).toBe(true);
    let steps = 0;
    while (!sim.treasury.welcomeDone && steps < 120) {
      sim = stepVillageSim(sim, world, 0.1, restored, true, 15);
      steps += 1;
    }
    expect(sim.treasury.welcomeDone).toBe(true);
    expect(sim.treasury.delivered).toBe(1);
    expect(sim.treasury.hasTraded).toBe(false);
  });

  it("leaves shared rooms and sandbox local popups and treasury untouched", () => {
    const world = hallMarketWorld();
    let shared = createVillageSimState();
    shared.production = seededSale();
    shared = stepVillageSim(shared, world, 0.1, buildVillagePathGraph(world), false, 4);
    expect(shared.treasury).toEqual(quietTreasury({ welcomeDone: false }));
    expect(shared.agents.some((agent) => agent.hallDelivery)).toBe(false);
    expect(
      shared.recentDeliveries.some(
        (event) =>
          event.id.startsWith("delivery-production-") &&
          event.gx === 10 &&
          event.gz === 10
      )
    ).toBe(true);
    for (let step = 0; step < 60; step += 1) {
      shared = stepVillageSim(shared, world, 0.1, buildVillagePathGraph(world), false, 4);
    }
    expect(shared.treasury).toEqual(quietTreasury({ welcomeDone: false }));
    expect(shared.agents.some((agent) => agent.hallDelivery)).toBe(false);

    const sandboxWorld = { ...world, mode: "sandbox" as const };
    let sandbox = createVillageSimState();
    sandbox.production = seededSale();
    for (let step = 0; step < 60; step += 1) {
      sandbox = stepVillageSim(
        sandbox,
        sandboxWorld,
        0.1,
        buildVillagePathGraph(sandboxWorld),
        true,
        4
      );
    }
    expect(sandbox.treasury).toEqual(quietTreasury({ welcomeDone: false }));
    expect(sandbox.agents.some((agent) => agent.hallDelivery)).toBe(false);
  });
});

it("shows the handoff even if the stall and hall share one doorstep", () => {
  const world = meadowWorld({
    buildings: {
      town_center: building("town_center", 2, 10, "town_center"),
      market: building("market", 4, 10, "market"),
    },
    paths: [[3, 10]],
  });
  const graph = buildVillagePathGraph(world);
  let sim = createVillageSimState();
  sim.treasury = quietTreasury({ pending: { market: 1 } });
  for (let i = 0; i < 10; i++) sim = stepVillageSim(sim, world, 0.1, graph, true);
  expect(sim.agents.some(a => a.hallDelivery === "market")).toBe(true);
  expect(sim.treasury.delivered).toBe(0);
  for (let i = 0; i < 10; i++) sim = stepVillageSim(sim, world, 0.1, graph, true);
  expect(sim.treasury.delivered).toBe(2);
  expect(sim.treasury.hasTraded).toBe(true);
});
