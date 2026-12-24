import { describe, expect, it } from "vitest";
import {
  MIST_EROSION_COOLDOWN_TICKS,
  MIST_MAX_BANKS,
  createVillageMistState,
  getMistIntensityAt,
  stepVillageMist,
  type VillageMistState,
} from "../mist";

function runSteps(seed: number, steps: number, dt = 0.5) {
  let state = createVillageMistState({ firstSpawnSeconds: 0 });
  let spawned = 0;
  for (let i = 0; i < steps; i++) {
    const result = stepVillageMist(state, {
      dt,
      elapsedSeconds: i * dt,
      tick: i,
      seed,
      worldSize: 24,
      spawnIntervalSeconds: 2,
    });
    state = result.state;
    if (result.spawnedBank) spawned += 1;
  }
  return { state, spawned };
}

describe("village/sim/mist", () => {
  it("is deterministic for identical seeds", () => {
    const a = runSteps(42, 40, 0.5);
    const b = runSteps(42, 40, 0.5);
    expect(a).toEqual(b);
  });

  it("reduces intensity inside warmth source radius", () => {
    const state: VillageMistState = {
      banks: [
        {
          id: "mist_1",
          x: 12,
          z: 12,
          radius: 6,
          intensity: 0.9,
          vx: 0,
          vz: 0,
          ageSeconds: 10,
          maxAgeSeconds: 30,
        },
      ],
      nextSpawnAtSeconds: 100,
      nextBankSeq: 2,
      erosionBySite: {},
      lastErosionTickBySite: {},
    };

    const raw = getMistIntensityAt(state, 12, 12);
    const warmed = getMistIntensityAt(state, 12, 12, [
      { id: "hearth_1", x: 12, z: 12, radius: 5, strength: 0.85 },
    ]);

    expect(raw).toBeCloseTo(0.9, 4);
    expect(warmed).toBeLessThan(raw);
    expect(warmed).toBeCloseTo(0.9 * 0.15, 4);
  });

  it("accumulates erosion on unshielded sites and respects cooldowns", () => {
    const initial: VillageMistState = {
      banks: [
        {
          id: "mist_1",
          x: 10,
          z: 10,
          radius: 6,
          intensity: 1,
          vx: 0,
          vz: 0,
          ageSeconds: 10,
          maxAgeSeconds: 60,
        },
      ],
      nextSpawnAtSeconds: 100,
      nextBankSeq: 2,
      erosionBySite: {},
      lastErosionTickBySite: {},
    };
    const sites = [{ id: "site_a", x: 10, z: 10 }];

    const first = stepVillageMist(initial, {
      dt: 0.5,
      elapsedSeconds: 10,
      tick: 10,
      seed: 7,
      sites,
    });
    expect(first.erosionEvents).toHaveLength(1);
    expect(first.state.erosionBySite["site_a"]).toBeGreaterThan(0);

    // Within cooldown: no second erosion event
    const cooled = stepVillageMist(first.state, {
      dt: 0.5,
      elapsedSeconds: 10.5,
      tick: 10 + MIST_EROSION_COOLDOWN_TICKS - 1,
      seed: 7,
      sites,
    });
    expect(cooled.erosionEvents).toHaveLength(0);

    // After cooldown: erodes again and accumulates
    const second = stepVillageMist(cooled.state, {
      dt: 0.5,
      elapsedSeconds: 35,
      tick: 10 + MIST_EROSION_COOLDOWN_TICKS,
      seed: 7,
      sites,
    });
    expect(second.erosionEvents).toHaveLength(1);
    expect(second.state.erosionBySite["site_a"]).toBeGreaterThan(
      first.state.erosionBySite["site_a"]!
    );
  });

  it("keeps active bank count bounded and expires banks cleanly", () => {
    const { state } = runSteps(99, 30, 1);
    expect(state.banks.length).toBeLessThanOrEqual(MIST_MAX_BANKS);

    // Advance far past max age with nextSpawnAtSeconds pushed out so all existing banks expire
    const expired = stepVillageMist(
      { ...state, nextSpawnAtSeconds: 1000 },
      {
        dt: 100,
        elapsedSeconds: 130,
        tick: 130,
        seed: 99,
        spawnIntervalSeconds: 500,
      }
    );
    expect(expired.state.banks).toHaveLength(0);
    expect(getMistIntensityAt(expired.state, 12, 12)).toBe(0);
  });
});
