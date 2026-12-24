import { describe, expect, it } from "vitest";

import {
  VILLAGE_BENCHMARK_PLACE,
  VILLAGE_BENCHMARK_RESIDENTS,
  createVillageHarness,
} from "../harness";
import { EMERGENT_VILLAGE_FLAGS } from "../types";

describe("idle task arena", () => {
  it("falls back to logistics work when utility AI returns no intent", () => {
    const harness = createVillageHarness({
      seed: 42,
      place: VILLAGE_BENCHMARK_PLACE,
      residents: VILLAGE_BENCHMARK_RESIDENTS.slice(0, 2),
      storeCargo: { food: 0, materials: 0 },
      emergence: {
        ...EMERGENT_VILLAGE_FLAGS,
        utilityAi: true,
        smartObjects: false,
        localMemory: false,
        microReactions: false,
      },
    });
    const baseline = createVillageHarness({
    seed: 42,
    place: VILLAGE_BENCHMARK_PLACE,
    residents: VILLAGE_BENCHMARK_RESIDENTS.slice(0, 2),
    storeCargo: { food: 0, materials: 0 },
  });
    const run = (h: ReturnType<typeof createVillageHarness>, seconds: number) => {
      for (let i = 0; i < seconds / 0.02; i += 1) {
        h.step();
      }
      return h.observe();
    };
    const emergent = run(harness, 20);
    const control = run(baseline, 20);
    const emergentWork = emergent.events.filter(
      (event) => event.kind === "work_started"
    ).length;
    const controlWork = control.events.filter(
      (event) => event.kind === "work_started"
    ).length;
    expect(emergentWork).toBeGreaterThanOrEqual(controlWork);
    expect(emergentWork).toBeGreaterThan(0);
  });
});