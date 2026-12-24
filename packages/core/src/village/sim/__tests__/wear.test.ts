import { describe, expect, it } from "vitest";
import { createVillageSimState, stepVillageSim } from "../simulation";
import { VILLAGE_FIXED_STEP_SECONDS } from "../types";
import {
  VILLAGE_WEAR_LOW_RESOURCE_THROTTLE,
  VILLAGE_WEAR_MAX_CONCURRENT_RENOVATIONS,
  VILLAGE_WEAR_RATE_PER_SECOND,
  VILLAGE_WEAR_RENOVATION_COOLDOWN_SECONDS,
  VILLAGE_WEAR_RENOVATION_THRESHOLD,
  clampWear,
  isWearThrottledByResources,
  stepSiteWearAndRenovation,
} from "../wear";

function createTestState(siteIds: readonly string[], food = 10, materials = 10) {
  const nodes = [{ id: "n1" }];
  const sites = siteIds.map((id) => ({
    id,
    kind: "garden",
    nodeIds: ["n1"],
    rule: {
      type: "produce" as const,
      inputs: {},
      outputs: { food: 1 },
      workSeconds: 10,
    },
  }));
  const state = createVillageSimState({
    seed: 42,
    layout: {
      graph: { nodes, edges: [] },
      sites: [
        ...sites,
        {
          id: "store",
          kind: "store",
          nodeIds: ["n1"],
          rule: { type: "store" as const, capacity: 100 },
        },
      ],
    },
    residents: [{ id: "r1", homeNodeId: "n1", startNodeId: "n1" }],
  });
  state.stores = [
    {
      siteId: "store",
      nodeId: "n1",
      cargo: { food, materials },
    },
  ];
  return state;
}

describe("recurring wear and renovation loop", () => {
  it("clamps wear defensively to [0, 1] and rejects NaN", () => {
    expect(clampWear(-0.5)).toBe(0);
    expect(clampWear(0)).toBe(0);
    expect(clampWear(0.42)).toBe(0.42);
    expect(clampWear(1.5)).toBe(1);
    expect(clampWear(Number.NaN)).toBe(0);
    expect(clampWear(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it("accrues activeAgeSeconds and wear deterministically only on active sites", () => {
    const state = createTestState(["active", "inactive"]);
    state.siteStates["active"]!.completed = 1;

    let next = state;
    const ticks = 50; // 1.0s
    for (let i = 0; i < ticks; i += 1) {
      next = stepVillageSim(next, VILLAGE_FIXED_STEP_SECONDS);
    }

    const active = next.siteStates["active"]!;
    const inactive = next.siteStates["inactive"]!;

    expect(active.activeAgeSeconds).toBeCloseTo(1.0, 5);
    expect(active.wear).toBeCloseTo(VILLAGE_WEAR_RATE_PER_SECOND * 1.0, 5);
    expect(active.wear).toBeGreaterThanOrEqual(0);
    expect(active.wear).toBeLessThanOrEqual(1);
    expect(Number.isNaN(active.wear)).toBe(false);

    expect(inactive.activeAgeSeconds).toBe(0);
    expect(inactive.wear).toBe(0);
  });

  it("throttles wear accrual when food or materials are critically low", () => {
    const lowFoodState = createTestState(["s1"], 1, 10);
    lowFoodState.siteStates["s1"]!.completed = 1;
    expect(isWearThrottledByResources(lowFoodState)).toBe(true);

    const result = stepSiteWearAndRenovation(lowFoodState, 10);
    expect(result.throttled).toBe(true);
    expect(lowFoodState.siteStates["s1"]!.wear).toBeCloseTo(
      10 * VILLAGE_WEAR_RATE_PER_SECOND * VILLAGE_WEAR_LOW_RESOURCE_THROTTLE,
      6
    );
  });

  it("triggers renovation at threshold, resets wear, updates timestamp, and logs almanac", () => {
    const state = createTestState(["s1"]);
    state.elapsedSeconds = 450;
    state.tick = 22500;
    state.siteStates["s1"]!.completed = 1;
    state.siteStates["s1"]!.wear = VILLAGE_WEAR_RENOVATION_THRESHOLD - 0.001;
    state.siteStates["s1"]!.lastTransitionAtSeconds = 0;

    const result = stepSiteWearAndRenovation(state, 1);
    expect(result.renovatedSiteIds).toEqual(["s1"]);
    expect(state.siteStates["s1"]!.wear).toBe(0);
    expect(state.siteStates["s1"]!.lastTransitionAtSeconds).toBe(450);
    expect(state.almanac?.entries).toHaveLength(1);
    expect(state.almanac?.entries[0]).toMatchObject({
      tick: 22500,
      kind: "renovation",
      targetId: "s1",
    });
  });

  it("respects concurrency cap and cooldown between renovations", () => {
    const state = createTestState(["a", "b", "c"]);
    state.elapsedSeconds = 500;
    state.tick = 25000;
    for (const id of ["a", "b", "c"]) {
      state.siteStates[id]!.completed = 1;
      state.siteStates[id]!.wear = VILLAGE_WEAR_RENOVATION_THRESHOLD;
      state.siteStates[id]!.lastTransitionAtSeconds = 0;
    }

    const first = stepSiteWearAndRenovation(state, 1);
    expect(first.renovatedSiteIds).toHaveLength(
      VILLAGE_WEAR_MAX_CONCURRENT_RENOVATIONS
    );
    expect(first.renovatedSiteIds).toEqual(["a", "b"]);
    expect(state.siteStates["c"]!.wear).toBeGreaterThanOrEqual(
      VILLAGE_WEAR_RENOVATION_THRESHOLD
    );

    // Re-trigger on "a" within cooldown should be blocked.
    state.siteStates["a"]!.wear = VILLAGE_WEAR_RENOVATION_THRESHOLD;
    state.elapsedSeconds = 500 + VILLAGE_WEAR_RENOVATION_COOLDOWN_SECONDS - 10;
    const second = stepSiteWearAndRenovation(state, 1);
    expect(second.renovatedSiteIds).toEqual(["c"]);
    expect(state.siteStates["a"]!.wear).toBeGreaterThanOrEqual(
      VILLAGE_WEAR_RENOVATION_THRESHOLD
    );
  });
});
