import { describe, expect, it } from "vitest";

import {
  GRID_SIZE,
  coordKey,
  createVillageWorld,
  type TerrainKind,
  type VillageWorld,
} from "../world";
import {
  deserializeVillageState,
  serializeVillageState,
} from "../storage";

function findEmptyLand(world: VillageWorld): { x: number; z: number } {
  const state = world.getState();
  for (let z = 0; z < GRID_SIZE; z += 1) {
    for (let x = 0; x < GRID_SIZE; x += 1) {
      const cell = state.terrain[z]?.[x];
      if (cell?.kind === "meadow" && world.getHeight(x, z) === 0) {
        return { x, z };
      }
    }
  }
  throw new Error("no empty meadow cell found");
}

describe("village storage serialization", () => {
  it("round-trips placed heights and restores them verbatim", () => {
    const world = createVillageWorld(2026);
    const land = findEmptyLand(world);
    expect(world.place(land.x, land.z)).toBe(true);
    expect(world.place(land.x, land.z)).toBe(true);
    const state = world.getState();

    const raw = serializeVillageState(state);
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(parsed.v).toBe(1);
    expect(parsed.seed).toBe(2026);

    const restored = deserializeVillageState(raw);
    expect(restored).not.toBeNull();
    expect(restored!.seed).toBe(2026);
    expect(restored!.heights.size).toBe(state.heights.size);
    expect(restored!.heights.get(coordKey(land.x, land.z))).toBe(2);
    expect([...restored!.heights.entries()]).toEqual([
      ...state.heights.entries(),
    ]);
    expect([...restored!.trees].sort()).toEqual([...state.trees].sort());
  });

  it("clears starter hamlet heights before restoring saved heights", () => {
    const state = createVillageWorld(2026).getState();
    state.heights.clear();
    state.heights.set(coordKey(4, 4), 3);

    const restored = deserializeVillageState(serializeVillageState(state));
    expect(restored).not.toBeNull();
    expect([...restored!.heights.entries()]).toEqual([[coordKey(4, 4), 3]]);
  });

  it("round-trips painted terrain with compact baseline overrides", () => {
    const world = createVillageWorld(42);
    const land = findEmptyLand(world);
    expect(world.paintTerrain(land.x, land.z, "hill")).toBe(true);
    const cliffWorld = createVillageWorld(42);
    const cliffLand = findEmptyLand(cliffWorld);
    expect(cliffWorld.paintTerrain(cliffLand.x, cliffLand.z, "cliff")).toBe(true);

    const state = world.getState();
    const waterKey = coordKey(0, 0);
    state.terrain[0]![0] = { kind: "bank", elevation: 0 };

    const raw = serializeVillageState(state);
    const parsed = JSON.parse(raw) as {
      terrainOverrides: Array<[string, TerrainKind]>;
    };
    expect(parsed.terrainOverrides).toContainEqual([
      coordKey(land.x, land.z),
      "hill",
    ]);
    expect(parsed.terrainOverrides).toContainEqual([waterKey, "bank"]);
    expect(parsed.terrainOverrides.length).toBeLessThan(GRID_SIZE);

    const restored = deserializeVillageState(raw);
    expect(restored).not.toBeNull();
    for (let z = 0; z < GRID_SIZE; z += 1) {
      for (let x = 0; x < GRID_SIZE; x += 1) {
        expect(restored!.terrain[z]![x]!.kind).toBe(state.terrain[z]![x]!.kind);
      }
    }
    expect(restored!.terrain[land.z]![land.x]).toEqual({
      kind: "hill",
      elevation: 0.55,
    });
    expect(restored!.terrain[0]![0]).toEqual({
      kind: "bank",
      elevation: 0.02,
    });

    const cliffRaw = serializeVillageState(cliffWorld.getState());
    const cliffRestored = deserializeVillageState(cliffRaw);
    expect(cliffRestored).not.toBeNull();
    expect(cliffRestored!.terrain[cliffLand.z]![cliffLand.x]).toEqual({
      kind: "cliff",
      elevation: 0.55,
    });
  });

  it("restores painted water and meadow with their elevations", () => {
    const world = createVillageWorld(42);
    const land = findEmptyLand(world);
    expect(world.paintTerrain(land.x, land.z, "water")).toBe(true);

    const state = world.getState();
    state.terrain[0]![0] = { kind: "meadow", elevation: 0 };

    const restored = deserializeVillageState(serializeVillageState(state));
    expect(restored).not.toBeNull();
    expect(restored!.terrain[land.z]![land.x]).toEqual({
      kind: "water",
      elevation: -0.18,
    });
    expect(restored!.terrain[0]![0]).toEqual({
      kind: "meadow",
      elevation: 0.08,
    });
  });

  it("round-trips toggled trees and omits cleared trees", () => {
    const world = createVillageWorld(7);
    const planted = findEmptyLand(world);
    expect(world.toggleTree(planted.x, planted.z)).toBe(true);

    const state = world.getState();
    const clearedKey = coordKey(planted.x, planted.z);
    expect(state.trees.has(clearedKey)).toBe(true);

    const raw = serializeVillageState(state);
    const parsed = JSON.parse(raw) as { trees: string[] };
    expect(parsed.trees).toContain(clearedKey);
    expect(parsed.trees).toHaveLength(state.trees.size);

    const restored = deserializeVillageState(raw);
    expect(restored).not.toBeNull();
    expect(restored!.trees.has(clearedKey)).toBe(true);

    // Toggling the planted tree back off removes it from the saved list.
    expect(world.toggleTree(planted.x, planted.z)).toBe(true);
    const clearedRaw = serializeVillageState(world.getState());
    const clearedRestored = deserializeVillageState(clearedRaw);
    expect(clearedRestored).not.toBeNull();
    expect(clearedRestored!.trees.has(clearedKey)).toBe(false);
  });

  it("round-trips an empty island with no saved heights or overrides", () => {
    const baseline = createVillageWorld(99).getState();
    baseline.heights.clear();
    baseline.trees.clear();

    const raw = serializeVillageState(baseline);
    const parsed = JSON.parse(raw) as {
      heights: Array<[string, number]>;
      terrainOverrides: Array<[string, TerrainKind]>;
      trees: string[];
    };
    expect(parsed.heights).toEqual([]);
    expect(parsed.terrainOverrides).toEqual([]);
    expect(parsed.trees).toEqual([]);

    const restored = deserializeVillageState(raw);
    expect(restored).not.toBeNull();
    expect(restored!.seed).toBe(99);
    expect(restored!.heights.size).toBe(0);
    expect(restored!.trees.size).toBe(0);
    expect(restored!.terrain).toEqual(baseline.terrain);
  });

  it("completes a legacy place that has no structure placements or suppressions", () => {
    const world = createVillageWorld(42, "cliffside-harbor");
    const parsed = JSON.parse(serializeVillageState(world.getState())) as {
      placements?: unknown;
      suppressedStructureIds?: unknown;
    };
    delete parsed.placements;
    delete parsed.suppressedStructureIds;
    const restored = deserializeVillageState(JSON.stringify(parsed));
    expect(restored).not.toBeNull();
    const ids = (restored!.placements ?? []).map((placement) => placement.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "home:14,16",
        "garden:6,16",
        "store:13,14",
        "fishing:17,14",
        "bridge:10,15",
      ])
    );
  });

  it("returns null for malformed or incompatible payloads", () => {
    const valid = {
      v: 1,
      seed: 42,
      heights: [] as Array<[string, number]>,
      terrainOverrides: [] as Array<[string, TerrainKind]>,
      trees: [] as string[],
    };
    const malformed: unknown[] = [
      "",
      "not json",
      "null",
      "[]",
      "42",
      { ...valid, v: 2 },
      { ...valid, v: "1" },
      { ...valid, seed: "42" },
      { ...valid, seed: null },
      { ...valid, heights: {} },
      { ...valid, heights: [["0,0", "1"]] },
      { ...valid, heights: [["0,0", -1]] },
      { ...valid, heights: [["0,0", 1, 2]] },
      { ...valid, heights: [["24,0", 1]] },
      { ...valid, heights: [["-1,0", 1]] },
      { ...valid, terrainOverrides: [["0,0", "lava"]] },
      { ...valid, terrainOverrides: [["bad", "hill"]] },
      { ...valid, terrainOverrides: {} },
      { ...valid, trees: ["0,0", 1] },
      { ...valid, trees: ["24,24"] },
      { ...valid, trees: "0,0" },
    ];

    for (const payload of malformed) {
      const raw =
        typeof payload === "string" ? payload : JSON.stringify(payload);
      expect(deserializeVillageState(raw)).toBeNull();
    }

    // Non-finite seed encoded via exponent overflow.
    expect(
      deserializeVillageState(
        '{"v":1,"seed":1e999,"heights":[],"terrainOverrides":[],"trees":[]}'
      )
    ).toBeNull();
  });
});
