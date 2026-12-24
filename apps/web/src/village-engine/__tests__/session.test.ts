import { describe, expect, it } from "vitest";

import {
  createVillageSession,
  parseVillageSessionActions,
} from "../session";

describe("village session", () => {
  it("inspects the default cliffside-harbor ecosystem runtime as JSON", () => {
    const session = createVillageSession();
    const inspection = session.inspect();
    expect(inspection.seed).toBe(42);
    expect(inspection.layout).toBe("cliffside-harbor");
    expect(inspection.ecosystem).toBe(true);
    expect(inspection.landscape).toBe(true);
    expect(inspection.emergent).toBe(true);
    expect(inspection.timeSeconds).toBe(0);
    expect(inspection.tick).toBe(0);
    expect(inspection.census.residents).toBe(inspection.residents.length);
    expect(inspection.census.residents).toBeGreaterThan(0);
    expect(inspection.census.population).toBeGreaterThanOrEqual(
      inspection.census.residents
    );
    expect(
      inspection.census.walking +
        inspection.census.waiting +
        inspection.census.working +
        inspection.census.resting
    ).toBe(inspection.census.residents);
    expect(inspection.homes.length).toBeGreaterThan(0);
    expect(inspection.sites.length).toBeGreaterThan(0);
    expect(inspection.stores.length).toBeGreaterThan(0);
    expect(inspection.graph.nodes).toBeGreaterThan(0);
    expect(inspection.graph.summary).toContain("nodes");
    for (const resident of inspection.residents) {
      expect(typeof resident.id).toBe("string");
      expect(typeof resident.name).toBe("string");
      expect(typeof resident.activity).toBe("string");
      expect(resident.cargo).toBeTypeOf("object");
    }
    const parsed = JSON.parse(JSON.stringify(inspection));
    expect(parsed).toEqual(inspection);
    session.dispose();
  });

  it("steps deterministically and reports resident movement", () => {
    const firstSession = createVillageSession({ seed: 42 });
    firstSession.step(2);
    const first = firstSession.inspect();
    expect(first.timeSeconds).toBeCloseTo(2, 6);
    expect(first.tick).toBe(100);
    expect(
      first.census.walking +
        first.census.waiting +
        first.census.working +
        first.census.resting
    ).toBe(first.census.residents);

    const secondSession = createVillageSession({ seed: 42 });
    secondSession.step(2);
    expect(secondSession.inspect()).toEqual(first);
    firstSession.dispose();
    secondSession.dispose();
  });

  it("supports layout/ecosystem options, actions and reset", () => {
    const session = createVillageSession({
      seed: 7,
      layout: "open-water",
      ecosystem: false,
    });
    expect(session.inspect()).toMatchObject({
      seed: 7,
      layout: "open-water",
      ecosystem: false,
      landscape: false,
    });
    const parsed = parseVillageSessionActions([
      { type: "paint_terrain", x: 0, z: 0, kind: "meadow" },
      { type: "step", seconds: 1 },
    ]);
    expect(parsed).not.toBeNull();
    expect(parseVillageSessionActions([{ type: "step", seconds: -1 }])).toBeNull();
    expect(
      parseVillageSessionActions([
        { type: "place_structure", kind: "not-a-kind", x: 0, z: 0 },
      ])
    ).toBeNull();
    session.step(1);
    expect(session.inspect().timeSeconds).toBeCloseTo(1, 6);
    session.reset();
    expect(session.inspect()).toMatchObject({
      seed: 7,
      layout: "open-water",
      ecosystem: false,
      timeSeconds: 0,
      tick: 0,
    });
    session.dispose();
  });
});
