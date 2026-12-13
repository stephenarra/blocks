import { describe, expect, it } from "vitest";
import { advanceGardens, atMarket, gardenerPose } from "../gardens";
import { buildVillagePathGraph } from "../pathfinding";
import { createStarterVillage } from "../rules";
import { createVillageSimState, stepVillageSim } from "../simulation";
import { tileKey } from "../schema";

describe("market kitchen gardens", () => {
  it.each(["willow_bend", "harbor_cove"] as const)(
    "takes a safe route and shares the vendor on %s",
    (preset) => {
      const world = createStarterVillage(preset);
      world.mode = "flow";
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
  it("removes a plot when a player builds across it and starts fresh on restoration", () => {
    const world = createStarterVillage("willow_bend");
    const sim = stepVillageSim(createVillageSimState(), world, 0.25);
    const market = world.buildings.orchard_market!;
    const tile = world.tiles[tileKey(market.gx + 1, market.gz)]!;
    tile.hasWall = true;
    const removed = stepVillageSim(sim, world, 0.1);
    expect(removed.gardens).toEqual({});
    tile.hasWall = false;
    const planted = stepVillageSim(removed, world, 0.1);
    expect(planted.gardens[market.id]!.progress).toBeLessThan(
      sim.gardens[market.id]!.progress
    );
  });
});
