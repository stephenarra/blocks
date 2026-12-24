import { describe, expect, it } from "vitest";

import {
  VILLAGE_BENCHMARK_PLACE,
  VILLAGE_BENCHMARK_RESIDENTS,
} from "../harness";
import { deriveVillageLayout } from "../place";
import {
  createVillageSimState,
  observeVillageSim,
  stepVillageSim,
} from "../simulation";
import { parseVillageSimState, serializeVillageSimState } from "../persistence";

describe("village sim persistence", () => {
  it("round-trips stepped simulation state", () => {
    const layout = deriveVillageLayout(VILLAGE_BENCHMARK_PLACE);
    let state = createVillageSimState({
      seed: 42,
      simProfile: "living",
      environment: { revision: 0, layout, factors: {} },
      residents: VILLAGE_BENCHMARK_RESIDENTS,
    });
    for (let index = 0; index < 250; index += 1) {
      state = stepVillageSim(state);
    }
    const before = observeVillageSim(state);
    const serialized = serializeVillageSimState(state);
    const restored = parseVillageSimState(serialized);
    expect(restored).not.toBeNull();
    const after = observeVillageSim(restored!);
    expect(after.tick).toBe(before.tick);
    expect(after.residents.length).toBe(before.residents.length);
    expect(after.population?.census).toBe(before.population?.census);
  });

  it("rejects malformed persistence payloads", () => {
    expect(parseVillageSimState(null)).toBeNull();
    expect(parseVillageSimState({ schemaVersion: 99 })).toBeNull();
  });
});