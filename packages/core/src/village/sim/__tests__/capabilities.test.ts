import { describe, expect, it } from "vitest";

import {
  isVillageCapabilityEnabled,
  resolveVillageSimProfileId,
  villageCapabilitiesForProfile,
  villageCapabilitiesFromState,
  villageCreateOptionsForProfile,
} from "../capabilities";
import { createVillageSimState, stepVillageSim } from "../simulation";
import { deriveVillageLayout } from "../place";
import {
  VILLAGE_BENCHMARK_PLACE,
  VILLAGE_BENCHMARK_RESIDENTS,
} from "../harness";

describe("village capabilities", () => {
  it("enables full capability set for living profile", () => {
    const caps = villageCapabilitiesForProfile("living");
    expect(caps.logistics).toBe(true);
    expect(caps.settlement).toBe(true);
    expect(caps.landscape).toBe(true);
    expect(caps.community).toBe(true);
    expect(caps.residentLife).toBe(true);
  });

  it("limits logistics-only profile to logistics capability", () => {
    const caps = villageCapabilitiesForProfile("logistics-only");
    expect(caps.logistics).toBe(true);
    expect(caps.settlement).toBe(false);
    expect(caps.landscape).toBe(false);
    expect(caps.community).toBe(false);
    expect(caps.residentLife).toBe(false);
  });

  it("maps living profile to create options", () => {
    const opts = villageCreateOptionsForProfile("living");
    expect(opts.populationGrowth).toBe(true);
    expect(opts.landscape).toBe(true);
    expect(opts.emergence?.utilityAi).toBe(true);
  });

  it("creates living state from simProfile without per-layer flags", () => {
    const layout = deriveVillageLayout(VILLAGE_BENCHMARK_PLACE);
    const state = createVillageSimState({
      seed: 42,
      simProfile: "living",
      environment: { revision: 0, layout, factors: {} },
      residents: VILLAGE_BENCHMARK_RESIDENTS.slice(0, 2),
    });
    const caps = villageCapabilitiesFromState(state);
    expect(caps.settlement).toBe(true);
    expect(caps.landscape).toBe(true);
    expect(residentLifeActive(caps)).toBe(true);
  });

  it("creates logistics-only state from simProfile", () => {
    const layout = deriveVillageLayout(VILLAGE_BENCHMARK_PLACE);
    const state = createVillageSimState({
      seed: 42,
      simProfile: "logistics-only",
      environment: { revision: 0, layout, factors: {} },
      residents: VILLAGE_BENCHMARK_RESIDENTS.slice(0, 1),
    });
    const caps = villageCapabilitiesFromState(state);
    expect(caps.settlement).toBe(false);
    expect(caps.landscape).toBe(false);
    expect(residentLifeActive(caps)).toBe(false);
  });

  it("infers profile from legacy populationGrowth false", () => {
    expect(resolveVillageSimProfileId({ populationGrowth: false })).toBe(
      "logistics-only"
    );
  });

  it("steps deterministically under living simProfile", () => {
    const layout = deriveVillageLayout(VILLAGE_BENCHMARK_PLACE);
    const residents = VILLAGE_BENCHMARK_RESIDENTS.slice(0, 2);
    const a = createVillageSimState({
      seed: 7,
      simProfile: "living",
      environment: { revision: 0, layout, factors: {} },
      residents,
    });
    const b = createVillageSimState({
      seed: 7,
      simProfile: "living",
      environment: { revision: 0, layout, factors: {} },
      residents,
    });
    let left = a;
    let right = b;
    for (let i = 0; i < 50; i += 1) {
      left = stepVillageSim(left);
      right = stepVillageSim(right);
    }
    expect(left.tick).toBe(right.tick);
    expect(left.lastEventId).toBe(right.lastEventId);
  });
});

function residentLifeActive(
  caps: ReturnType<typeof villageCapabilitiesForProfile>
): boolean {
  return isVillageCapabilityEnabled(caps, "residentLife");
}

describe("emergence-only capability inference", () => {
  it("enables residentLife when only microReactions is on", () => {
    const layout = deriveVillageLayout(VILLAGE_BENCHMARK_PLACE);
    const state = createVillageSimState({
      environment: { revision: 0, layout, factors: {} },
      residents: VILLAGE_BENCHMARK_RESIDENTS.slice(0, 1),
      config: { emergence: { microReactions: true } },
    });
    expect(
      isVillageCapabilityEnabled(
        villageCapabilitiesFromState(state),
        "residentLife"
      )
    ).toBe(true);
  });
});