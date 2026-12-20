import { describe, expect, it } from "vitest";
import { createFoundingVillage } from "../rules";
import { createVillageSimState, stepVillageSim } from "../simulation";
import { buildingPose } from "../places";
import { pedestrianSpace } from "../visits";
import { tileKey, type VillageBuilding } from "../schema";

function trip(rotation: VillageBuilding["rotation"] = 0) {
  const world = createFoundingVillage();
  const house = world.buildings.town_center!;
  house.rotation = rotation;
  world.buildings.market = {
    ...house,
    id: "market",
    kind: "market",
    gx: 7,
    gz: 10,
  };
  const sim = createVillageSimState();
  sim.demands.market = {
    buildingId: "market",
    color: house.color,
    pins: 5,
    maxPins: 6,
    spawnTimer: 5,
    congestionScore: 0,
  };
  return { world, house, sim };
}

describe("porch to market", () => {
  it.each([0, 1, 2, 3] as const)(
    "walks both approaches at rotation %i and pays once per handoff",
    (rotation) => {
      const { world, house, sim } = trip(rotation);
      if (rotation === 1) house.floors = 3;
      const clear = pedestrianSpace(world);
      let state = sim;
      const stages = new Set<string>();
      let paid = 0;
      const returns = new Set<string>();
      for (let tick = 0; tick < 340; tick++) {
        const before = state;
        state = stepVillageSim(state, world, 0.1);
        const visitors = state.agents.filter((a) => a.visit);
        expect(
          visitors.filter((a) =>
            ["approach", "handoff", "leave"].includes(a.visit!.stage)
          ).length
        ).toBeLessThanOrEqual(1);
        for (const a of visitors) {
          const visit = a.visit!;
          stages.add(visit.stage);
          const prev = before.agents.find((b) => b.id === a.id);
          if (!prev) {
            const [x, z] = buildingPose(house).project(0.425, 0.85);
            expect(a.worldX).toBeCloseTo(x);
            expect(a.worldZ).toBeCloseTo(z);
            expect(a.lift).toBeGreaterThan(0);
          } else {
            expect(
              Math.hypot(a.worldX - prev.worldX, a.worldZ - prev.worldZ)
            ).toBeLessThan(0.16);
          }
          for (const points of [visit.porch, visit.stall]) {
            if (!prev)
              expect(
                points.slice(1).every((p, i) => clear(points[i]!, p))
              ).toBe(true);
          }
          if (a.returning && !prev?.returning) {
            expect(prev?.visit?.stage).toBe("handoff");
            expect(a.cargo).toBe("none");
            expect(returns.has(a.id)).toBe(false);
            returns.add(a.id);
            paid++;
          }
        }
        expect(state.doorstepTrips[house.id] ?? 0).toBe(paid);
      }
      expect(paid).toBeGreaterThan(0);
      expect(stages).toEqual(
        new Set(["depart", "lane", "approach", "handoff", "leave", "home"])
      );
      expect(sim.doorstepTrips).toEqual({});
    }
  );
  it("swings the home door open as a courier steps out to the lane", () => {
    const { world, house, sim } = trip(0);
    let state = sim;
    let peakWhileDeparting = 0;
    let sawDeparture = false;
    for (let tick = 0; tick < 340; tick += 1) {
      state = stepVillageSim(state, world, 0.1);
      if (
        state.agents.some(
          (agent) => agent.homeId === house.id && agent.visit?.stage === "depart"
        )
      ) {
        sawDeparture = true;
        peakWhileDeparting = Math.max(
          peakWhileDeparting,
          state.doors[house.id]?.open ?? 0
        );
      }
    }
    expect(sawDeparture).toBe(true);
    expect(peakWhileDeparting).toBeGreaterThan(0.8);
  });
  it("cancels an interrupted exchange without payment and releases the stall", () => {
    const { world, sim } = trip();
    let state = sim;
    for (
      let i = 0;
      i < 200 && !state.agents.some((a) => a.visit?.stage === "handoff");
      i++
    )
      state = stepVillageSim(state, world, 0.1);
    const visitor = state.agents.find((a) => a.visit?.stage === "handoff")!;
    expect(visitor).toBeDefined();
    const road = world.tiles[tileKey(7, 9)]!;
    road.hasWall = true;
    road.hasPath = false;
    state = stepVillageSim(state, world, 0.1);
    expect(state.agents.some((a) => a.id === visitor.id)).toBe(false);
    expect(state.servedCount).toBe(0);
    expect(state.doorstepTrips).toEqual({});
    road.hasPath = true;
    for (let i = 0; i < 200 && !state.servedCount; i++)
      state = stepVillageSim(state, world, 0.1);
    expect(state.servedCount).toBeGreaterThan(0);
  });
  it("rejects a line crossing a facade or a wall, and accepts a gate", () => {
    const { world, house } = trip();
    const { x, z } = buildingPose(house);
    const clear = pedestrianSpace(world);
    expect(clear({ x: x - 1, z, lift: 0 }, { x: x + 1, z, lift: 0 })).toBe(
      false
    );
    const lane = world.tiles[tileKey(5, 8)]!;
    lane.hasPath = false;
    lane.hasWall = true;
    const from = { x: x - 0.6, z: z + 1, lift: 0 },
      to = { x: x + 0.6, z: z + 1, lift: 0 };
    expect(clear(from, to)).toBe(false);
    lane.hasPath = true;
    expect(clear(from, to)).toBe(true);
  });
});
