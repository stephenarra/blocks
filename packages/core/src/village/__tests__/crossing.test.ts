import { describe, expect, it } from "vitest";
import {
  applyVillageCommand,
  createVillageSimState,
  createStarterVillage,
  stepVillageSim,
  gridToWorldXZ,
  CROSSING_ROWS,
  connectCrossing,
  createCrossingMeadow,
  crossingRoute,
  crossingBeat,
} from "../index";

describe("The First Crossing", () => {
  it.each(CROSSING_ROWS)(
    "uses the selected landings on row %i and undoes cleanly",
    (row) => {
      const base = createCrossingMeadow();
      const joined = connectCrossing(base, row);
      const route = crossingRoute(joined);
      expect(route?.row).toBe(row);
      expect(route?.path).toContainEqual({ gx: 8, gz: row });
      expect(crossingRoute(base)).toBeNull();
      expect(
        crossingRoute(
          applyVillageCommand(joined, {
            type: "draw_path",
            erase: true,
            cells: [{ gx: 8, gz: row }],
          })
        )
      ).toBeNull();
    }
  );

  it("waits with the light between the two travelers before leading the way", () => {
    expect(crossingBeat(0).dip).toBe(0);
    expect(crossingBeat(5)).toMatchObject({ dip: 1, turn: 0 });
    expect(crossingBeat(9).turn).toBe(1);
    expect(crossingBeat(9).rabbit).toBeGreaterThan(crossingBeat(9).mouse);
  });

  it("holds Play deliveries until the missing span is restored", () => {
    const meadow = { ...createStarterVillage(), mode: "flow" as const };
    let sim = createVillageSimState();
    for (let i = 0; i < 120; i++) sim = stepVillageSim(sim, meadow, 0.05);
    expect(sim.activeTrips).toBeGreaterThan(0);
    const split = applyVillageCommand(meadow, {
      type: "draw_path",
      cells: [{ gx: 8, gz: 11 }],
      erase: true,
    });
    for (let i = 0; i < 240; i++) sim = stepVillageSim(sim, split, 0.05);
    expect(sim.servedCount).toBe(0);
    expect(sim.activeTrips).toBe(0);
    for (let i = 0; i < 240; i++) sim = stepVillageSim(sim, meadow, 0.05);
    expect(sim.servedCount).toBeGreaterThan(0);
  });

  it.each([1, 48])(
    "ends stale strolls when a bridge disappears after %i ticks",
    (ticks) => {
      const meadow = createStarterVillage("meadow_island", 42);
      const bridge = { gx: 8, gz: 11 };
      const removed = applyVillageCommand(meadow, {
        type: "draw_path",
        cells: [bridge],
        erase: true,
      });
      let sim = createVillageSimState();
      for (let i = 0; i < ticks; i++) sim = stepVillageSim(sim, meadow, 0.05);
      expect(
        sim.agents.some((a) => a.path.some((c) => c.gx === 8 && c.gz === 11))
      ).toBe(true);
      const [x, z] = gridToWorldXZ(8, 11, 20, 20);
      for (let i = 0; i < 200; i++) {
        sim = stepVillageSim(sim, removed, 0.05);
        expect(sim.agents.length).toBeGreaterThan(0);
        expect(
          sim.agents.every((a) => Math.hypot(a.worldX - x, a.worldZ - z) > 0.5)
        ).toBe(true);
      }
    }
  );
});
