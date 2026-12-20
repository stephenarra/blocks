import { describe, expect, it } from "vitest";
import { advanceGardens, atMarket, gardenerPose } from "../gardens";
import { buildVillagePathGraph } from "../pathfinding";
import { createStarterVillage } from "../rules";
import { createVillageSimState, stepVillageSim } from "../simulation";
import { tileKey } from "../schema";

const plantMarketBeds = (
  world: ReturnType<typeof createStarterVillage>
): void => {
  for (const market of Object.values(world.buildings)) {
    if (market.kind !== "market") continue;
    const yaw = (market.rotation * Math.PI) / 2;
    const dx = Math.round(Math.cos(yaw));
    const dz = -Math.round(Math.sin(yaw));
    for (const i of [1, 2]) {
      const key = tileKey(market.gx + i * dx, market.gz + i * dz);
      const tile = world.tiles[key];
      if (tile) tile.foliage = "flowers";
    }
  }
};

describe("market kitchen gardens", () => {
  it("reaches a single flower bed on any side within four tiles", () => {
    const world = createStarterVillage("willow_bend");
    world.mode = "flow";
    const market = world.buildings.orchard_market!;
    for (const [key, tile] of Object.entries(world.tiles)) {
      if (tile.foliage !== "flowers") continue;
      const [gx, gz] = key.split(",").map(Number);
      if (
        Math.abs(gx! - market.gx) + Math.abs(gz! - market.gz) <=
        4
      ) {
        tile.foliage = "none";
      }
    }
    expect(buildVillagePathGraph(world).gardens).toEqual([]);

    // The old rule expected two beds on the exact right side; a single bed
    // above the stall now works just as well.
    const above = tileKey(market.gx, market.gz - 1);
    expect(world.tiles[above]!.foliage).toBe("none");
    world.tiles[above]!.foliage = "flowers";
    const [plot] = buildVillagePathGraph(world).gardens;
    expect(plot).toBeDefined();
    expect({ gx: plot!.gx, gz: plot!.gz }).toEqual({
      gx: market.gx,
      gz: market.gz - 1,
    });
    expect(plot!.vigor).toBeGreaterThan(0);
  });
  it.each(["willow_bend", "harbor_cove"] as const)(
    "takes a safe route and shares the vendor on %s",
    (preset) => {
      const world = createStarterVillage(preset);
      world.mode = "flow";
      plantMarketBeds(world);
      const graph = buildVillagePathGraph(world);
      const [plot] = graph.gardens;
      expect(plot).toBeDefined();
      const id = plot!.marketId;
      let sim = createVillageSimState();
      const phases = new Set<string>();
      let previous = plot!.route[0]!;
      let drops = 0;
      for (let i = 0; i < 600; i++) {
        const before = sim.gardens[id];
        sim = stepVillageSim(sim, world, 0.1, graph);
        const state = sim.gardens[id]!;
        phases.add(state.phase);
        const pose = gardenerPose(plot!, state);
        expect(
          Math.hypot(pose.x - previous.x, pose.z - previous.z)
        ).toBeLessThan(0.09);
        const position = { x: pose.x, z: pose.z, lift: 0 };
        expect(graph.clear(previous, position)).toBe(true);
        previous = position;
        if (atMarket(state)) {
          expect(
            sim.agents.some(
              (a) =>
                a.targetId === id &&
                a.visit &&
                ["approach", "handoff", "leave"].includes(a.visit.stage)
            )
          ).toBe(false);
        }
        if (before?.phase === "handoff" && state.phase === "return") drops++;
        expect(state.harvests).toBe(drops);
      }
      expect(drops).toBeGreaterThan(0);
      expect(sim.servedCount).toBeGreaterThan(0);
      for (const phase of [
        "plant",
        "water",
        "grow",
        "harvest",
        "deliver",
        "handoff",
        "return",
      ])
        expect(phases.has(phase)).toBe(true);
    }
  );
  it("uses simulation time and never creates paid deliveries", () => {
    const world = createStarterVillage("willow_bend");
    plantMarketBeds(world);
    const graph = buildVillagePathGraph(world);
    let sim = createVillageSimState();
    for (let i = 0; i < 240; i++) sim = stepVillageSim(sim, world, 0.1, graph);
    const id = graph.gardens[0]!.marketId;
    const state = sim.gardens[id]!;
    expect(state.harvests).toBe(1);
    expect(sim.recentDeliveries).toEqual([]);
    expect(sim.servedCount).toBe(0);
    expect(stepVillageSim(sim, world, 0, graph).gardens).toEqual(sim.gardens);
    const once = advanceGardens(graph.gardens, {}, [], 24)[id]!;
    expect(state.phase).toBe(once.phase);
    expect(state.progress).toBeCloseTo(once.progress, 7);
  });
  it("removes a plot when a player clears its flowers and starts fresh on restoration", () => {
    const world = createStarterVillage("willow_bend");
    plantMarketBeds(world);
    const sim = stepVillageSim(createVillageSimState(), world, 0.25);
    const market = world.buildings.orchard_market!;
    const cells: [number, number][] = [];
    for (const [key, tile] of Object.entries(world.tiles)) {
      if (tile.foliage !== "flowers") continue;
      const [gx, gz] = key.split(",").map(Number);
      if (Math.abs(gx! - market.gx) + Math.abs(gz! - market.gz) > 4) {
        continue;
      }
      cells.push([gx!, gz!]);
      tile.foliage = "none";
    }
    expect(cells.length).toBeGreaterThan(0);
    const removed = stepVillageSim(sim, world, 0.1);
    expect(removed.gardens).toEqual({});
    for (const [gx, gz] of cells) {
      world.tiles[tileKey(gx, gz)]!.foliage = "flowers";
    }
    const planted = stepVillageSim(removed, world, 0.1);
    expect(planted.gardens[market.id]!.progress).toBeLessThan(
      sim.gardens[market.id]!.progress
    );
  });
});
