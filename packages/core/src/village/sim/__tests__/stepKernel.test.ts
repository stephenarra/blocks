import { describe, expect, it } from "vitest";

import { advanceVillageSimTick, type VillageSimStepHooks } from "../stepKernel";
import { createVillageSimState } from "../simulation";
import { deriveVillageLayout } from "../place";
import {
  VILLAGE_BENCHMARK_PLACE,
  VILLAGE_BENCHMARK_RESIDENTS,
} from "../harness";

describe("step kernel orchestration", () => {
  it("skips settlement and emergence hooks for logistics-only state", () => {
    const layout = deriveVillageLayout(VILLAGE_BENCHMARK_PLACE);
    const state = createVillageSimState({
      simProfile: "logistics-only",
      environment: { revision: 0, layout, factors: {} },
      residents: VILLAGE_BENCHMARK_RESIDENTS.slice(0, 1),
    });
    const trace: string[] = [];
    const hooks: VillageSimStepHooks = {
      cloneState: (input) => ({ ...input, residents: [...input.residents] }),
      roundElapsed: (tick) => tick * 0.02,
      stepLandHistory: () => trace.push("landscape"),
      processResidents: () => trace.push("logistics"),
      advanceEntrantTravel: () => trace.push("entrant"),
      advancePopulation: () => trace.push("settlement:population"),
      drainOffstageHouseholdMeals: () => trace.push("settlement:meals"),
      creditOffstageHouseholdMaterials: () => trace.push("settlement:materials"),
      stepCommunity: () => trace.push("community"),
      stepEmergence: () => trace.push("residentLife"),
    };
    const next = advanceVillageSimTick(state, hooks);
    expect(next.tick).toBe(1);
    expect(trace).toEqual(["logistics", "community"]);
  });

  it("runs full living hook chain when capabilities are enabled", () => {
    const layout = deriveVillageLayout(VILLAGE_BENCHMARK_PLACE);
    const state = createVillageSimState({
      simProfile: "living",
      environment: { revision: 0, layout, factors: {} },
      residents: VILLAGE_BENCHMARK_RESIDENTS.slice(0, 1),
    });
    const trace: string[] = [];
    const hooks: VillageSimStepHooks = {
      cloneState: (input) => ({ ...input, residents: [...input.residents] }),
      roundElapsed: (tick) => tick * 0.02,
      stepLandHistory: () => trace.push("landscape"),
      processResidents: () => trace.push("logistics"),
      advanceEntrantTravel: () => trace.push("entrant"),
      advancePopulation: () => trace.push("settlement:population"),
      drainOffstageHouseholdMeals: () => trace.push("settlement:meals"),
      creditOffstageHouseholdMaterials: () => trace.push("settlement:materials"),
      stepCommunity: () => trace.push("community"),
      stepEmergence: () => trace.push("residentLife"),
    };
    advanceVillageSimTick(state, hooks);
    expect(trace).toEqual([
      "landscape",
      "logistics",
      "settlement:population",
      "settlement:meals",
      "settlement:materials",
      "community",
      "residentLife",
    ]);
  });
});