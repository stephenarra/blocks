import { describe, expect, it } from "vitest";
import {
  EVOLUTION_BRANCHES,
  computeGladeBalance,
  resolveBuildingEvolution,
  type BuildingEvolution,
} from "../../index";

const ev = (
  kind: string,
  neighbors: unknown,
  fogLevel = 0.4
): BuildingEvolution => resolveBuildingEvolution({ kind }, neighbors, fogLevel);

describe("diegetic adjacency building evolution", () => {
  it("forks cottage/hearth, bridge, market/workshop and hall/mill/tower forms", () => {
    expect(ev("cottage", ["wall", "pine"])).toMatchObject({
      branch: "safety",
      formName: "Shuttered Hearth",
      storyCue: "Sheltered by stone and pine",
    });
    expect(ev("hearth", ["lantern"])).toMatchObject({
      branch: "becoming",
      formName: "Open Porch",
      storyCue: "Lit by a wayside lantern",
    });

    expect(ev("bridge", ["wall"])).toMatchObject({
      branch: "safety",
      formName: "Gated Crossing",
    });
    expect(ev("bridge", ["lantern"])).toMatchObject({
      branch: "becoming",
      formName: "Lantern-Span",
    });

    for (const kind of ["market", "workshop"]) {
      expect(ev(kind, ["wall", "stone"])).toMatchObject({
        branch: "safety",
        formName: "Pantry & Store",
      });
      expect(ev(kind, ["lantern", "path"])).toMatchObject({
        branch: "becoming",
        formName: "Commons Table",
      });
    }

    for (const kind of ["town_center", "hall", "mill", "tower"]) {
      const safety = ev(kind, ["wall", "pine"]);
      const becoming = ev(kind, ["lantern", "path"]);
      expect(safety.branch).toBe("safety");
      expect(becoming.branch).toBe("becoming");
      expect(safety.formName).not.toBe(becoming.formName);
      expect(safety.formName.length).toBeGreaterThan(3);
      expect(becoming.formName.length).toBeGreaterThan(3);
    }
  });

  it("reads neutral ground and generic buildings without throwing", () => {
    const neutral = resolveBuildingEvolution(
      { kind: "cottage" },
      [],
      0.3
    );
    expect(neutral.branch).toBe("neutral");
    expect(neutral.formName).toBe("Hearth Cottage");
    expect(neutral.storyCue.length).toBeGreaterThan(5);
    expect(neutral.fogShieldBonus).toBeGreaterThanOrEqual(0);
    expect(neutral.strangerDrawBonus).toBeGreaterThanOrEqual(0);
    expect(neutral.bondBonus).toBeGreaterThanOrEqual(0);

    const generic = resolveBuildingEvolution("mystery_hut", [], 0);
    expect(EVOLUTION_BRANCHES).toContain(generic.branch);
    expect(generic.branch).toBe("neutral");
    expect(generic.formName.length).toBeGreaterThan(3);
  });

  it("balances wall and lantern adjacency into a neutral, fence-sitting fork", () => {
    const balanced = ev("cottage", ["wall", "lantern"], 0);
    expect(balanced.branch).toBe("neutral");
    expect(balanced.formName).toBe("Hearth Cottage");
    expect(balanced.storyCue).toBe("Wall and lantern balance each other");
  });

  it("modulates the fog shield upward with higher Pale Fog on safety forks", () => {
    const low = ev("cottage", ["wall", "pine"], 0.1);
    const high = ev("cottage", ["wall", "pine"], 0.9);
    expect(low.branch).toBe("safety");
    expect(high.branch).toBe("safety");
    expect(high.fogShieldBonus).toBeGreaterThan(low.fogShieldBonus);
    expect(high.fogShieldBonus).toBeGreaterThan(high.strangerDrawBonus);
  });

  it("gives safety more fog shield and becoming more stranger draw and bond", () => {
    const safety = ev("cottage", ["wall", "pine", "stone"], 0.4);
    const becoming = ev("market", ["lantern", "bridge", "garden", "path"], 0.4);
    expect(safety.branch).toBe("safety");
    expect(becoming.branch).toBe("becoming");
    expect(safety.fogShieldBonus).toBeGreaterThan(becoming.fogShieldBonus);
    expect(becoming.strangerDrawBonus).toBeGreaterThan(safety.strangerDrawBonus);
    expect(becoming.bondBonus).toBeGreaterThan(safety.bondBonus);
    for (const value of [
      safety.fogShieldBonus,
      safety.strangerDrawBonus,
      safety.bondBonus,
      becoming.fogShieldBonus,
      becoming.strangerDrawBonus,
      becoming.bondBonus,
    ]) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
    }
  });

  it("normalizes string, tile, building, summary-count and nested neighbor shapes", () => {
    const fromStrings = ev("cottage", ["stone_wall", "pine_grove"]);
    expect(fromStrings.branch).toBe("safety");
    expect(fromStrings.storyCue).toBe("Sheltered by stone and pine");

    const fromTiles = ev("cottage", [
      { terrain: "meadow", hasWall: true, hasPath: false, foliage: "none" },
      { terrain: "meadow", hasWall: false, hasPath: false, foliage: "trees" },
    ]);
    expect(fromTiles).toMatchObject({
      branch: "safety",
      storyCue: "Sheltered by stone and pine",
    });

    const fromBuildings = ev("market", [
      { building: { kind: "bridge" } },
      { building: { kind: "market" } },
      { kind: "lantern" },
    ]);
    expect(fromBuildings.branch).toBe("becoming");
    expect(fromBuildings.formName).toBe("Commons Table");

    const fromSummary = resolveBuildingEvolution(
      { kind: "workshop" },
      { walls: 2, pines: 1, lanterns: 0 },
      0.2
    );
    expect(fromSummary.branch).toBe("safety");
    expect(fromSummary.formName).toBe("Pantry & Store");

    const fromNested = resolveBuildingEvolution(
      { kind: "cottage" },
      { adjacent: [{ kind: "wall" }, { kind: "pine" }] },
      0.3
    );
    expect(fromNested.branch).toBe("safety");
  });

  it("derives adjacent grid features from a world when passed as neighbors", () => {
    const world = {
      width: 5,
      height: 5,
      seed: 1,
      timeOfDay: "day",
      mode: "flow",
      tiles: {
        "1,1": {
          terrain: "meadow",
          elevation: 1,
          hasPath: false,
          hasWall: false,
          foliage: "none",
        },
        "0,1": {
          terrain: "meadow",
          elevation: 1,
          hasPath: false,
          hasWall: true,
          foliage: "none",
        },
        "2,1": {
          terrain: "meadow",
          elevation: 1,
          hasPath: false,
          hasWall: false,
          foliage: "trees",
        },
      },
      buildings: {},
    };
    const evolved = resolveBuildingEvolution(
      { id: "c1", kind: "cottage", gx: 1, gz: 1 },
      world,
      0.4
    );
    expect(evolved.branch).toBe("safety");
    expect(evolved.storyCue).toBe("Sheltered by stone and pine");
  });

  it("is pure and deterministic without mutating building or neighbor inputs", () => {
    const building = { id: "b1", kind: "cottage", gx: 3, gz: 4 };
    const neighbors = [
      { kind: "lantern", gx: 4, gz: 4 },
      { kind: "path", gx: 3, gz: 5 },
    ];
    const before = JSON.stringify({ building, neighbors });
    const first = resolveBuildingEvolution(building, neighbors, 0.35);
    for (let i = 0; i < 5; i += 1) {
      expect(resolveBuildingEvolution(building, neighbors, 0.35)).toEqual(
        first
      );
    }
    expect(JSON.stringify({ building, neighbors })).toBe(before);
  });
});

describe("glade Safety vs. Becoming balance", () => {
  it("reads empty, safety-heavy and becoming-heavy run arcs", () => {
    expect(computeGladeBalance([])).toEqual({
      safetyScore: 0,
      becomingScore: 0,
      stance: "balanced",
    });

    const safety = computeGladeBalance([
      ev("cottage", ["wall", "pine"]),
      ev("hall", ["wall", "stone"]),
      ev("bridge", ["wall"]),
    ]);
    expect(safety.stance).toBe("safety");
    expect(safety.safetyScore).toBeGreaterThan(safety.becomingScore);

    const becoming = computeGladeBalance([
      ev("market", ["lantern", "path"]),
      ev("cottage", ["lantern", "garden"]),
      ev("bridge", ["lantern"]),
    ]);
    expect(becoming.stance).toBe("becoming");
    expect(becoming.becomingScore).toBeGreaterThan(becoming.safetyScore);
  });

  it("reads an evenly mixed glade as balanced and accepts an evolution map", () => {
    const evolutions = [
      ev("cottage", ["wall", "pine"], 0.4),
      ev("market", ["lantern", "path"], 0.2),
    ];
    const balance = computeGladeBalance(evolutions);
    expect(balance.stance).toBe("balanced");
    expect(Math.abs(balance.safetyScore - balance.becomingScore)).toBeLessThan(
      0.75
    );

    const fromMap = computeGladeBalance({
      cottage: ev("cottage", ["wall", "pine"], 0.4),
      market: ev("market", ["lantern", "path"], 0.2),
    });
    expect(fromMap).toEqual(balance);
  });

  it("stays finite and rounded for neutral, sparse or malformed entries", () => {
    const neutral = computeGladeBalance([
      resolveBuildingEvolution({ kind: "cottage" }, [], 0.2),
    ]);
    expect(neutral.stance).toBe("balanced");
    expect(Number.isFinite(neutral.safetyScore)).toBe(true);
    expect(Number.isFinite(neutral.becomingScore)).toBe(true);
    expect(neutral.safetyScore).toBeLessThan(2);
    expect(neutral.becomingScore).toBeLessThan(2);

    const malformed = computeGladeBalance([
      { branch: "safety", fogShieldBonus: Number.NaN },
      null,
      "nonsense",
    ] as unknown[]);
    expect(Number.isFinite(malformed.safetyScore)).toBe(true);
    expect(Number.isFinite(malformed.becomingScore)).toBe(true);
    expect(malformed.stance).toBe("safety");
  });
});
