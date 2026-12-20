import { describe, expect, it } from "vitest";

import {
  GRID_SIZE,
  coordKey,
  createVillageWorld,
  type TerrainKind,
  type VillageWorldState,
} from "../world";
import { resolveWorld } from "../resolve";
import { findPath, isWalkableCell } from "../nav";
import { createVillageLife } from "../life";

function makeState(
  kinds: TerrainKind[][],
  heights: Record<string, number> = {},
  seed = 7
): VillageWorldState {
  const terrain = kinds.map((row) =>
    row.map((kind) => ({
      kind,
      elevation: kind === "hill" ? 1 : 0,
    }))
  );
  const heightMap = new Map<string, number>();
  for (const [key, value] of Object.entries(heights)) {
    heightMap.set(key, value);
  }
  return {
    seed,
    size: kinds.length,
    terrain,
    heights: heightMap,
    trees: new Set<string>(),
    version: 1,
  };
}

function grid(
  size: number,
  fill: TerrainKind,
  overrides: Array<[number, number, TerrainKind]> = []
): TerrainKind[][] {
  const rows: TerrainKind[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => fill)
  );
  for (const [x, z, kind] of overrides) {
    rows[z]![x] = kind;
  }
  return rows;
}

describe("village world", () => {
  it("builds a deterministic 24x24 island with all terrain kinds", () => {
    const a = createVillageWorld(42).getState();
    const b = createVillageWorld(42).getState();

    expect(a.size).toBe(GRID_SIZE);
    expect(a.terrain).toHaveLength(GRID_SIZE);
    expect(a.terrain[0]).toHaveLength(GRID_SIZE);
    expect(a.terrain).toEqual(b.terrain);
    expect([...a.heights.entries()]).toEqual([...b.heights.entries()]);

    const kinds = new Set<TerrainKind>();
    for (const row of a.terrain) {
      for (const cell of row) kinds.add(cell.kind);
    }
    expect(kinds).toEqual(new Set(["water", "bank", "meadow", "hill"]));

    const world = createVillageWorld(42);
    expect(world.inBounds(0, 0)).toBe(true);
    expect(world.inBounds(GRID_SIZE, 0)).toBe(false);
    expect(world.getTerrain(-1, 0)).toBeUndefined();
  });

  it("places blocks, respects stack limits, and supports undo/redo", () => {
    const world = createVillageWorld(42);
    const state = world.getState();

    let meadow: { x: number; z: number } | null = null;
    let water: { x: number; z: number } | null = null;
    for (let z = 0; z < GRID_SIZE && (!meadow || !water); z += 1) {
      for (let x = 0; x < GRID_SIZE && (!meadow || !water); x += 1) {
        const cell = state.terrain[z]![x]!;
        if (cell.kind === "meadow" && !meadow && world.getHeight(x, z) === 0) {
          meadow = { x, z };
        }
        if (cell.kind === "water" && !water && world.getHeight(x, z) === 0) {
          water = { x, z };
        }
      }
    }
    expect(meadow).not.toBeNull();
    expect(water).not.toBeNull();

    const { x, z } = meadow!;
    const startVersion = world.getState().version;

    expect(world.place(x, z)).toBe(true);
    expect(world.getHeight(x, z)).toBe(1);
    expect(world.place(x, z)).toBe(true);
    expect(world.getHeight(x, z)).toBe(2);
    expect(world.getState().version).toBe(startVersion + 2);
    expect(world.canUndo()).toBe(true);
    expect(world.canRedo()).toBe(false);

    expect(world.undo()).toBe(true);
    expect(world.getHeight(x, z)).toBe(1);
    expect(world.canRedo()).toBe(true);

    expect(world.redo()).toBe(true);
    expect(world.getHeight(x, z)).toBe(2);

    // New command clears redo history.
    expect(world.erase(x, z)).toBe(true);
    expect(world.getHeight(x, z)).toBe(1);
    expect(world.canRedo()).toBe(false);
    expect(world.redo()).toBe(false);

    // Land stacks cap at 4.
    while (world.getHeight(x, z) < 4) {
      expect(world.place(x, z)).toBe(true);
    }
    expect(world.place(x, z)).toBe(false);
    expect(world.getHeight(x, z)).toBe(4);

    // Water stacks cap at 1.
    const w = water!;
    expect(world.place(w.x, w.z)).toBe(true);
    expect(world.getHeight(w.x, w.z)).toBe(1);
    expect(world.place(w.x, w.z)).toBe(false);

    // Erase floors at 0.
    while (world.getHeight(x, z) > 0) {
      expect(world.erase(x, z)).toBe(true);
    }
    expect(world.erase(x, z)).toBe(false);
    expect(world.getHeight(x, z)).toBe(0);
    expect(world.place(-1, 0)).toBe(false);
    expect(world.erase(-1, 0)).toBe(false);
  });

  it("resets to a starter hamlet of 3 cottages and 1 bridge", () => {
    const world = createVillageWorld(2026);
    const plan = resolveWorld(world.getState());

    expect(plan.buildings).toHaveLength(4);
    expect(plan.buildings.filter((b) => b.kind === "cottage")).toHaveLength(3);
    expect(plan.buildings.filter((b) => b.kind === "bridge")).toHaveLength(1);

    expect(world.place(0, 0)).toBe(true);
    world.reset(99);
    const resetState = world.getState();
    expect(resetState.seed).toBe(99);
    expect(resetState.heights.size).toBe(4);
    expect(world.canUndo()).toBe(false);
    expect(world.canRedo()).toBe(false);
    expect(resolveWorld(resetState).buildings).toHaveLength(4);

    world.reset();
    expect(world.getState().seed).toBe(99);
  });

  it("paints terrain and toggles trees with undo/redo", () => {
    const world = createVillageWorld(42);
    const state = world.getState();
    let land: { x: number; z: number } | null = null;
    let water: { x: number; z: number } | null = null;
    for (let z = 0; z < GRID_SIZE && (!land || !water); z += 1) {
      for (let x = 0; x < GRID_SIZE && (!land || !water); x += 1) {
        const cell = state.terrain[z]![x]!;
        if (!land && cell.kind === "meadow" && world.getHeight(x, z) === 0) {
          land = { x, z };
        }
        if (!water && cell.kind === "water" && world.getHeight(x, z) === 0) {
          water = { x, z };
        }
      }
    }
    expect(land).not.toBeNull();
    expect(water).not.toBeNull();
    const { x, z } = land!;

    // Toggle tree on empty land, then off again.
    expect(world.toggleTree(x, z)).toBe(true);
    expect(world.getState().trees.has(coordKey(x, z))).toBe(true);
    expect(world.toggleTree(x, z)).toBe(true);
    expect(world.getState().trees.has(coordKey(x, z))).toBe(false);

    // Cannot plant trees on water or occupied cells.
    expect(world.toggleTree(water!.x, water!.z)).toBe(false);
    expect(world.place(x, z)).toBe(true);
    expect(world.toggleTree(x, z)).toBe(false);
    world.undo();

    // paintTerrain updates kind + elevation and increments version.
    const beforeVersion = world.getState().version;
    expect(world.paintTerrain(x, z, "hill")).toBe(true);
    expect(world.getTerrain(x, z)).toEqual({ kind: "hill", elevation: 1 });
    expect(world.paintTerrain(x, z, "meadow")).toBe(true);
    expect(world.getTerrain(x, z)).toEqual({ kind: "meadow", elevation: 0 });
    expect(world.getState().version).toBe(beforeVersion + 2);
    expect(world.paintTerrain(-1, 0, "water")).toBe(false);

    // Painting water removes buildings and trees on the cell; undo restores.
    expect(world.toggleTree(x, z)).toBe(true);
    expect(world.place(x, z)).toBe(true);
    expect(world.getHeight(x, z)).toBe(1);
    expect(world.paintTerrain(x, z, "water")).toBe(true);
    expect(world.getTerrain(x, z)).toEqual({ kind: "water", elevation: 0 });
    expect(world.getHeight(x, z)).toBe(0);
    expect(world.getState().trees.has(coordKey(x, z))).toBe(false);

    expect(world.undo()).toBe(true);
    expect(world.getTerrain(x, z)).toEqual({ kind: "meadow", elevation: 0 });
    expect(world.getHeight(x, z)).toBe(1);
    expect(world.getState().trees.has(coordKey(x, z))).toBe(true);

    expect(world.redo()).toBe(true);
    expect(world.getTerrain(x, z)).toEqual({ kind: "water", elevation: 0 });
    expect(world.getHeight(x, z)).toBe(0);
    expect(world.getState().trees.has(coordKey(x, z))).toBe(false);

    // Reset clears trees and undo stacks.
    world.reset(42);
    expect(world.getState().trees.size).toBe(0);
    expect(world.canUndo()).toBe(false);
  });
});

describe("village navigation", () => {
  it("routes across a bridge and never enters unbridged water", () => {
    const kinds = grid(7, "meadow", [
      [3, 0, "water"],
      [3, 1, "water"],
      [3, 2, "water"],
      [3, 3, "water"],
      [3, 4, "water"],
      [3, 5, "water"],
      [3, 6, "water"],
    ]);
    const bridged = makeState(kinds, { [coordKey(3, 3)]: 1 });
    const planWithBridge = resolveWorld(bridged);
    expect(
      planWithBridge.buildings.find((b) => b.x === 3 && b.z === 3)?.kind
    ).toBe("bridge");

    const path = findPath(bridged, planWithBridge, 1, 3, 5, 3);
    expect(path.length).toBeGreaterThan(0);
    expect(path[0]).toEqual({ x: 1, z: 3 });
    expect(path[path.length - 1]).toEqual({ x: 5, z: 3 });
    expect(path).toContainEqual({ x: 3, z: 3 });
    for (const cell of path) {
      const terrain = bridged.terrain[cell.z]![cell.x]!;
      if (terrain.kind === "water") {
        expect(cell).toEqual({ x: 3, z: 3 });
      }
    }

    // Unbridged water blocks crossing entirely.
    const unbridged = makeState(kinds);
    const planUnbridged = resolveWorld(unbridged);
    expect(findPath(unbridged, planUnbridged, 1, 3, 5, 3)).toEqual([]);
    expect(isWalkableCell(unbridged, planUnbridged, 3, 3)).toBe(false);
  });

  it("never pathfinds through water or non-bridge buildings and uses doorsteps", () => {
    const state = makeState(
      grid(5, "meadow", [
        [2, 0, "water"],
        [2, 1, "water"],
        [2, 2, "water"],
        [2, 3, "water"],
        [2, 4, "water"],
      ]),
      { [coordKey(1, 2)]: 1, [coordKey(3, 2)]: 1 }
    );
    const plan = resolveWorld(state);
    expect(isWalkableCell(state, plan, 1, 2)).toBe(false);
    expect(isWalkableCell(state, plan, 2, 2)).toBe(false);
    expect(isWalkableCell(state, plan, 0, 0)).toBe(true);

    // Target a building: path ends at a walkable orthogonal doorstep.
    const toBuilding = findPath(state, plan, 0, 2, 1, 2);
    expect(toBuilding.length).toBeGreaterThan(0);
    const goal = toBuilding[toBuilding.length - 1]!;
    expect(Math.abs(goal.x - 1) + Math.abs(goal.z - 2)).toBe(1);
    for (const cell of toBuilding) {
      expect(isWalkableCell(state, plan, cell.x, cell.z)).toBe(true);
    }

    // Unbridged water target is unreachable.
    expect(findPath(state, plan, 0, 2, 4, 2)).toEqual([]);
  });
});

describe("resolveWorld rules", () => {
  it("resolves bridges on water and docks on banks adjacent to water", () => {
    const bridgeState = makeState(grid(5, "meadow", [[2, 2, "water"]]), {
      [coordKey(2, 2)]: 1,
    });
    const bridgePlan = resolveWorld(bridgeState);
    expect(bridgePlan.buildings).toHaveLength(1);
    expect(bridgePlan.buildings[0]).toMatchObject({
      x: 2,
      z: 2,
      height: 1,
      kind: "bridge",
      baseElevation: 0,
    });
    expect(bridgePlan.paths).toContainEqual({
      x: 2,
      z: 2,
      elevation: 0,
      isBridge: true,
    });

    const dockState = makeState(grid(5, "meadow", [[2, 2, "bank"], [3, 2, "water"]]), {
      [coordKey(2, 2)]: 1,
    });
    const dockPlan = resolveWorld(dockState);
    expect(dockPlan.buildings).toHaveLength(1);
    expect(dockPlan.buildings[0]?.kind).toBe("dock");

    // Bank height 1 not adjacent to water is just a cottage.
    const dryBank = makeState(grid(5, "meadow", [[2, 2, "bank"]]), {
      [coordKey(2, 2)]: 1,
    });
    expect(resolveWorld(dryBank).buildings[0]?.kind).toBe("cottage");
  });

  it("resolves cottages, towers, windmills, and markets", () => {
    const cottageState = makeState(grid(5, "meadow"), {
      [coordKey(2, 2)]: 1,
    });
    const cottages = resolveWorld(cottageState).buildings;
    expect(cottages).toHaveLength(1);
    expect(cottages[0]?.kind).toBe("cottage");

    const towerState = makeState(grid(5, "meadow"), {
      [coordKey(2, 2)]: 2,
    });
    expect(resolveWorld(towerState).buildings[0]?.kind).toBe("tower");

    const hillWindmillState = makeState(
      grid(5, "meadow", [[2, 2, "hill"]]),
      { [coordKey(2, 2)]: 2 }
    );
    expect(resolveWorld(hillWindmillState).buildings[0]?.kind).toBe("windmill");

    const tallWindmillState = makeState(grid(5, "meadow"), {
      [coordKey(2, 2)]: 3,
    });
    expect(resolveWorld(tallWindmillState).buildings[0]?.kind).toBe("windmill");

    const marketState = makeState(grid(5, "meadow"), {
      [coordKey(2, 2)]: 1,
      [coordKey(2, 1)]: 1,
      [coordKey(3, 2)]: 1,
    });
    const marketPlan = resolveWorld(marketState);
    expect(marketPlan.buildings.find((b) => b.x === 2 && b.z === 2)?.kind).toBe(
      "market"
    );
  });

  it("resolves lighthouses on tall bank and waterside cells", () => {
    const bankState = makeState(
      grid(7, "meadow", [
        [3, 3, "bank"],
        [4, 3, "water"],
      ]),
      { [coordKey(3, 3)]: 3 }
    );
    const bankPlan = resolveWorld(bankState);
    expect(bankPlan.buildings).toHaveLength(1);
    expect(bankPlan.buildings[0]).toMatchObject({
      x: 3,
      z: 3,
      height: 3,
      kind: "lighthouse",
    });

    // Inland height 3 is still a windmill, not a lighthouse.
    const inlandState = makeState(grid(7, "meadow"), {
      [coordKey(3, 3)]: 3,
    });
    expect(resolveWorld(inlandState).buildings[0]?.kind).toBe("windmill");
  });

  it("upgrades cottages and towers into bakeries, inns, and chapels", () => {
    // Cottage next to a hilltop windmill becomes a bakery.
    const bakeryState = makeState(
      grid(7, "meadow", [[3, 3, "hill"]]),
      {
        [coordKey(3, 3)]: 2,
        [coordKey(3, 2)]: 1,
      }
    );
    const bakeryPlan = resolveWorld(bakeryState);
    expect(
      bakeryPlan.buildings.find((b) => b.x === 3 && b.z === 2)?.kind
    ).toBe("bakery");
    expect(
      bakeryPlan.buildings.find((b) => b.x === 3 && b.z === 3)?.kind
    ).toBe("windmill");

    // Tower next to a bridge becomes an inn.
    const innState = makeState(
      grid(7, "meadow", [[3, 3, "water"]]),
      {
        [coordKey(3, 3)]: 1,
        [coordKey(3, 2)]: 2,
      }
    );
    const innPlan = resolveWorld(innState);
    expect(
      innPlan.buildings.find((b) => b.x === 3 && b.z === 2)?.kind
    ).toBe("inn");

    // Tower next to a cottage and a hill cell becomes a chapel.
    const chapelState = makeState(
      grid(7, "meadow", [[4, 3, "hill"]]),
      {
        [coordKey(3, 3)]: 2,
        [coordKey(3, 2)]: 1,
      }
    );
    const chapelPlan = resolveWorld(chapelState);
    expect(
      chapelPlan.buildings.find((b) => b.x === 3 && b.z === 3)?.kind
    ).toBe("chapel");
    expect(
      chapelPlan.buildings.find((b) => b.x === 3 && b.z === 2)?.kind
    ).toBe("cottage");
  });

  it("marks gardens and excludes them from walkable paths", () => {
    const state = makeState(grid(5, "meadow"), {
      [coordKey(1, 2)]: 1,
      [coordKey(3, 2)]: 1,
    });
    const plan = resolveWorld(state);

    expect(plan.gardens).toContainEqual(
      expect.objectContaining({ x: 2, z: 2, elevation: 0 })
    );
    expect(plan.gardens[0]?.seed).toEqual(expect.any(Number));

    // Empty meadow adjacent to only one building is a path, not a garden.
    expect(plan.paths).toContainEqual({
      x: 1,
      z: 1,
      elevation: 0,
      isBridge: false,
    });
    expect(plan.paths.some((p) => p.x === 2 && p.z === 2)).toBe(false);
  });

  it("orients buildings toward the nearest water or path cell", () => {
    const cases: Array<[number, number, number]> = [
      [2, 1, 0],
      [1, 2, Math.PI / 2],
      [0, 1, Math.PI],
      [1, 0, -Math.PI / 2],
    ];
    for (const [waterX, waterZ, expected] of cases) {
      const plan = resolveWorld(
        makeState(grid(5, "meadow", [[waterX, waterZ, "water"]]), {
          [coordKey(1, 1)]: 1,
        })
      );
      const building = plan.buildings.find((b) => b.x === 1 && b.z === 1)!;
      expect(building.facing).toBe(expected);
    }
  });
});

describe("village life critters", () => {
  it("steps for 60 simulated seconds with finite positions and bounded yaw speed", () => {
    const world = createVillageWorld(2026);
    const state = world.getState();
    const plan = resolveWorld(state);
    const life = createVillageLife(state.seed);
    life.sync(state, plan);

    const roots = life.group.children.filter((child) =>
      child.name.startsWith("critter-")
    );
    expect(roots.length).toBeGreaterThanOrEqual(7);

    const dt = 0.05;
    const maxYawRate = 5.0;
    const previousRotationY = roots.map((root) => root.rotation.y);
    const previousX = roots.map((root) => root.position.x);
    const previousZ = roots.map((root) => root.position.z);
    const stationaryYaw = roots.map(() => 0);
    const totalDistance = roots.map(() => 0);

    for (let step = 0; step < 1200; step += 1) {
      life.update(dt, step * dt, false);
      for (let i = 0; i < roots.length; i += 1) {
        const root = roots[i]!;
        expect(Number.isFinite(root.position.x)).toBe(true);
        expect(Number.isFinite(root.position.y)).toBe(true);
        expect(Number.isFinite(root.position.z)).toBe(true);
        expect(Number.isFinite(root.rotation.x)).toBe(true);
        expect(Number.isFinite(root.rotation.y)).toBe(true);
        expect(Number.isFinite(root.rotation.z)).toBe(true);

        const rawDelta = root.rotation.y - previousRotationY[i]!;
        const yawDelta = Math.atan2(
          Math.sin(rawDelta),
          Math.cos(rawDelta)
        );
        expect(Math.abs(yawDelta) / dt).toBeLessThanOrEqual(maxYawRate + 0.01);

        const moved = Math.hypot(
          root.position.x - previousX[i]!,
          root.position.z - previousZ[i]!
        );
        totalDistance[i] = totalDistance[i]! + moved;
        if (moved <= 0.0001) {
          stationaryYaw[i] = stationaryYaw[i]! + Math.abs(yawDelta);
          expect(stationaryYaw[i]!).toBeLessThanOrEqual(Math.PI * 2 + 0.5);
        } else {
          stationaryYaw[i] = 0;
        }

        previousRotationY[i] = root.rotation.y;
        previousX[i] = root.position.x;
        previousZ[i] = root.position.z;
      }
    }

    // Critters actually wander the village rather than freezing in place.
    expect(totalDistance.reduce((sum, distance) => sum + distance, 0)).toBeGreaterThan(
      5
    );
    life.dispose();
  });
});
