import { describe, expect, it } from "vitest";

import { resolveFabric } from "../fabric";
import type {
  PathCell,
  ResolvedBuilding,
  ResolvedGarden,
  VillagePlan,
  BuildingKind,
} from "../resolve";
import { resolveWorld } from "../resolve";
import {
  coordKey,
  createVillageWorld,
  type TerrainKind,
  type VillageWorldState,
} from "../world";

function makeState(
  size: number,
  fill: TerrainKind = "meadow",
  overrides: Array<[number, number, TerrainKind]> = []
): VillageWorldState {
  const terrain = Array.from({ length: size }, (_, z) =>
    Array.from({ length: size }, (_, x) => {
      let kind: TerrainKind = fill;
      for (const [ox, oz, overrideKind] of overrides) {
        if (ox === x && oz === z) kind = overrideKind;
      }
      return { kind, elevation: kind === "hill" ? 1 : 0 };
    })
  );
  return {
    seed: 7,
    size,
    terrain,
    heights: new Map<string, number>(),
    trees: new Set<string>(),
    version: 1,
  };
}

function building(
  x: number,
  z: number,
  kind: BuildingKind,
  baseElevation = 0
): ResolvedBuilding {
  return {
    id: `${kind}-${x}-${z}`,
    x,
    z,
    height: 1,
    kind,
    facing: 0,
    paletteIndex: 0,
    baseElevation,
  };
}

function garden(x: number, z: number, elevation = 0): ResolvedGarden {
  return { x, z, elevation, seed: 1 };
}

function path(
  x: number,
  z: number,
  isBridge = false,
  elevation = 0
): PathCell {
  return { x, z, elevation, isBridge };
}

function makePlan(partial: Partial<VillagePlan> = {}): VillagePlan {
  return {
    buildings: partial.buildings ?? [],
    gardens: partial.gardens ?? [],
    paths: partial.paths ?? [],
  };
}

describe("resolveFabric paths", () => {
  it("computes orthogonal connectivity masks from paths and buildings", () => {
    const world = makeState(6);
    const plan = makePlan({
      paths: [
        path(2, 2),
        path(2, 1),
        path(2, 3),
        path(1, 2),
      ],
      buildings: [building(3, 2, "cottage")],
    });

    const fabric = resolveFabric(world, plan);
    const center = fabric.paths.find((p) => p.x === 2 && p.z === 2);
    // N path (2,1), E building (3,2), S path (2,3), W path (1,2).
    expect(center?.mask).toBe(1 | 2 | 4 | 8);

    const north = fabric.paths.find((p) => p.x === 2 && p.z === 1);
    // N (2,0) empty, E empty, S path (2,2), W empty.
    expect(north?.mask).toBe(4);

    const east = fabric.paths.find((p) => p.x === 1 && p.z === 2);
    // N empty, E path (2,2), S empty, W empty.
    expect(east?.mask).toBe(2);
  });

  it("treats bridges as connected paths and preserves bridge metadata", () => {
    const world = makeState(5, "meadow", [[2, 2, "water"]]);
    const plan = makePlan({
      paths: [path(2, 2, true), path(2, 1), path(3, 2)],
    });

    const fabric = resolveFabric(world, plan);
    const bridge = fabric.paths.find((p) => p.x === 2 && p.z === 2);
    expect(bridge?.isBridge).toBe(true);
    // N path (2,1), E path (3,2).
    expect(bridge?.mask).toBe(1 | 2);

    const north = fabric.paths.find((p) => p.x === 2 && p.z === 1);
    // S bridge (2,2) counts as connectivity.
    expect(north?.mask).toBe(4);
  });

  it("is deterministic for repeated calls", () => {
    const world = makeState(5);
    const plan = makePlan({
      paths: [path(1, 1), path(2, 1)],
      buildings: [building(1, 2, "cottage"), building(2, 2, "bakery")],
      gardens: [garden(0, 0)],
    });
    expect(resolveFabric(world, plan)).toEqual(resolveFabric(world, plan));
  });
});

describe("resolveFabric alley overheads", () => {
  it("creates one overhead between two adjacent eligible buildings", () => {
    const world = makeState(6);
    const plan = makePlan({
      buildings: [
        building(1, 1, "cottage", 0),
        building(2, 1, "bakery", 1),
      ],
    });

    const fabric = resolveFabric(world, plan);
    expect(fabric.overheads).toHaveLength(1);
    const overhead = fabric.overheads[0]!;
    expect(overhead.x1).toBe(1);
    expect(overhead.z1).toBe(1);
    expect(overhead.x2).toBe(2);
    expect(overhead.z2).toBe(1);
    expect(["laundry", "bunting"]).toContain(overhead.kind);
    expect(typeof overhead.seed).toBe("number");
    expect(overhead.elevation).toBe(0.5);
  });

  it("ignores ineligible building kinds", () => {
    const world = makeState(6);
    const plan = makePlan({
      buildings: [
        building(1, 1, "cottage"),
        building(2, 1, "dock"),
        building(3, 1, "lighthouse"),
        building(4, 1, "market"),
      ],
    });
    expect(resolveFabric(world, plan).overheads).toEqual([]);
  });

  it("caps each building to at most one overhead in a star", () => {
    const world = makeState(7);
    const plan = makePlan({
      buildings: [
        building(3, 3, "inn"),
        building(3, 2, "cottage"),
        building(4, 3, "cottage"),
        building(3, 4, "bakery"),
        building(2, 3, "cottage"),
      ],
    });

    const fabric = resolveFabric(world, plan);
    expect(fabric.overheads).toHaveLength(1);

    const used = new Set<string>();
    for (const overhead of fabric.overheads) {
      const a = coordKey(overhead.x1, overhead.z1);
      const b = coordKey(overhead.x2, overhead.z2);
      expect(used.has(a)).toBe(false);
      expect(used.has(b)).toBe(false);
      used.add(a);
      used.add(b);
    }
  });

  it("allows multiple overheads across disjoint building pairs", () => {
    const world = makeState(7);
    const plan = makePlan({
      buildings: [
        building(1, 1, "cottage"),
        building(2, 1, "cottage"),
        building(5, 5, "inn"),
        building(5, 6, "bakery"),
      ],
    });

    const fabric = resolveFabric(world, plan);
    expect(fabric.overheads).toHaveLength(2);

    const used = new Set<string>();
    for (const overhead of fabric.overheads) {
      used.add(`${overhead.x1},${overhead.z1}`);
      used.add(`${overhead.x2},${overhead.z2}`);
    }
    expect(used.size).toBe(4);
  });

  it("is deterministic regardless of building input order", () => {
    const world = makeState(7);
    const buildings = [
      building(2, 2, "cottage"),
      building(3, 2, "bakery"),
      building(4, 2, "inn"),
      building(2, 3, "cottage", 1),
    ];
    const forward = resolveFabric(
      world,
      makePlan({ buildings })
    ).overheads;
    const reversed = resolveFabric(
      world,
      makePlan({ buildings: [...buildings].reverse() })
    ).overheads;
    expect(reversed).toEqual(forward);
    for (const overhead of forward) {
      expect(Number.isInteger(overhead.seed)).toBe(true);
      expect(overhead.seed).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("resolveFabric garden fences", () => {
  it("fences only sides bordering open meadow or a path", () => {
    const world = makeState(6, "meadow", [
      [1, 2, "water"],
      [5, 4, "hill"],
      [4, 5, "bank"],
    ]);
    const plan = makePlan({
      gardens: [
        garden(2, 2),
        garden(2, 3, 1),
        garden(4, 4),
      ],
      paths: [path(3, 2), path(3, 4)],
      buildings: [building(3, 3, "cottage")],
    });

    const fabric = resolveFabric(world, plan);
    const sides = fabric.fences.map(
      (fence) => `${fence.x},${fence.z}:${fence.side}`
    );

    // Garden (2,2): N open meadow, E path, S garden, W water.
    expect(sides).toContain("2,2:N");
    expect(sides).toContain("2,2:E");
    expect(sides).not.toContain("2,2:S");
    expect(sides).not.toContain("2,2:W");

    // Garden (2,3): N garden, E building, S open meadow, W open meadow.
    expect(sides).not.toContain("2,3:N");
    expect(sides).not.toContain("2,3:E");
    expect(sides).toContain("2,3:S");
    expect(sides).toContain("2,3:W");

    // Garden (4,4): N open meadow, E hill, S bank, W path.
    expect(sides).toContain("4,4:N");
    expect(sides).not.toContain("4,4:E");
    expect(sides).not.toContain("4,4:S");
    expect(sides).toContain("4,4:W");

    expect(fabric.fences).toHaveLength(6);
  });

  it("emits fence segments at the garden cell with the garden elevation", () => {
    const world = makeState(4);
    const plan = makePlan({ gardens: [garden(1, 1, 1)] });

    const fabric = resolveFabric(world, plan);
    expect(fabric.fences).toEqual([
      { x: 1, z: 1, elevation: 1, side: "N" },
      { x: 1, z: 1, elevation: 1, side: "E" },
      { x: 1, z: 1, elevation: 1, side: "S" },
      { x: 1, z: 1, elevation: 1, side: "W" },
    ]);
  });
});

describe("resolveFabric moored boats", () => {
  it("moors one boat on the first adjacent water cell beside a dock", () => {
    const world = makeState(5, "meadow", [
      [2, 1, "water"],
      [3, 2, "water"],
    ]);
    const plan = makePlan({
      buildings: [building(2, 2, "dock")],
    });

    const fabric = resolveFabric(world, plan);
    expect(fabric.boats).toHaveLength(1);
    const boat = fabric.boats[0]!;
    expect(boat.x).toBe(2);
    expect(boat.z).toBe(1);
    expect(boat.dockX).toBe(2);
    expect(boat.dockZ).toBe(2);
    // Faces from the boat cell toward the dock: +Z.
    expect(boat.facing).toBe(Math.PI / 2);
    expect(typeof boat.seed).toBe("number");
    expect(boat.id).toBe("boat-2-1");
  });

  it("skips water cells occupied by bridges and picks the next water neighbor", () => {
    const world = makeState(5, "meadow", [
      [2, 1, "water"],
      [3, 2, "water"],
    ]);
    const plan = makePlan({
      paths: [path(2, 1, true)],
      buildings: [building(2, 2, "dock")],
    });

    const fabric = resolveFabric(world, plan);
    expect(fabric.boats).toHaveLength(1);
    expect(fabric.boats[0]!.x).toBe(3);
    expect(fabric.boats[0]!.z).toBe(2);
    // Boat is east of dock, so it faces west (-X).
    expect(fabric.boats[0]!.facing).toBe(Math.PI);
  });

  it("never moors two boats on the same water cell", () => {
    const world = makeState(5, "meadow", [[2, 1, "water"]]);
    const plan = makePlan({
      buildings: [
        building(1, 1, "dock"),
        building(3, 1, "dock"),
      ],
    });

    const fabric = resolveFabric(world, plan);
    expect(fabric.boats).toHaveLength(1);
    expect(fabric.boats[0]!.x).toBe(2);
    expect(fabric.boats[0]!.z).toBe(1);
  });

  it("emits no boat when a dock has no adjacent water", () => {
    const world = makeState(4);
    const plan = makePlan({
      buildings: [building(2, 2, "dock")],
    });
    expect(resolveFabric(world, plan).boats).toEqual([]);
  });
});

describe("resolveFabric junction lanterns", () => {
  it("places a lantern on non-bridge path cells with at least 3 connections", () => {
    const world = makeState(7);
    const plan = makePlan({
      paths: [
        path(2, 2),
        path(2, 1),
        path(3, 2),
        path(2, 3),
      ],
    });

    const fabric = resolveFabric(world, plan);
    expect(fabric.lanterns).toEqual([
      { id: "lantern-2-2", x: 2, z: 2, elevation: 0 },
    ]);
  });

  it("spaces junction lanterns by at least Manhattan distance 3", () => {
    const world = makeState(8);
    const plan = makePlan({
      paths: [
        // Junction at (2,2) with N, E, S arms.
        path(2, 2),
        path(2, 1),
        path(3, 2),
        path(2, 3),
        // Candidate junction at (4,2), only Manhattan distance 2 away.
        path(4, 2),
        path(4, 1),
        path(5, 2),
        path(4, 3),
      ],
    });

    const fabric = resolveFabric(world, plan);
    expect(fabric.lanterns).toHaveLength(1);
    expect(fabric.lanterns[0]!.id).toBe("lantern-2-2");
  });

  it("keeps junction lanterns exactly 3 apart", () => {
    const world = makeState(8);
    const plan = makePlan({
      paths: [
        path(2, 2),
        path(2, 1),
        path(3, 2),
        path(2, 3),
        path(5, 2),
        path(5, 1),
        path(6, 2),
        path(5, 3),
      ],
    });

    const fabric = resolveFabric(world, plan);
    expect(fabric.lanterns).toHaveLength(2);
    const [first, second] = fabric.lanterns;
    expect(
      Math.abs(first!.x - second!.x) + Math.abs(first!.z - second!.z)
    ).toBeGreaterThanOrEqual(3);
  });

  it("skips bridge cells even when they have 3 or more connections", () => {
    const world = makeState(7, "meadow", [[2, 2, "water"]]);
    const plan = makePlan({
      paths: [
        path(2, 2, true),
        path(2, 1),
        path(3, 2),
        path(2, 3),
      ],
    });
    expect(resolveFabric(world, plan).lanterns).toEqual([]);
  });

  it("works on a generated village world plan without throwing", () => {
    const world = createVillageWorld(42).getState();
    const plan = resolveWorld(world);
    const fabric = resolveFabric(world, plan);
    expect(fabric.paths).toHaveLength(plan.paths.length);
    expect(Array.isArray(fabric.overheads)).toBe(true);
    expect(Array.isArray(fabric.fences)).toBe(true);
    expect(Array.isArray(fabric.boats)).toBe(true);
    expect(Array.isArray(fabric.lanterns)).toBe(true);
  });
});
