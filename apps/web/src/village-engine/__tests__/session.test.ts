import { describe, expect, it } from "vitest";

import {
  VILLAGE_DEFAULT_COHORT,
  createVillageSession,
  inspectVillageSnapshot,
  parseVillageSessionActions,
  parseVillageSimSidecar,
  villageSimSidecarPath,
} from "../session";
import { STORAGE_KEY } from "../storage";

describe("headless village session", () => {
  it("inspects the starter world and WorldSim deterministically", () => {
    const a = createVillageSession({ seed: 42 });
    const b = createVillageSession({ seed: 42 });
    const inspectionA = a.inspect();
    const inspectionB = b.inspect();

    expect(inspectionA).toEqual(inspectionB);
    expect(inspectionA.seed).toBe(42);
    expect(inspectionA.size).toBe(24);
    expect(inspectionA.cohort).toBe(VILLAGE_DEFAULT_COHORT);
    expect(
      inspectionA.terrainCounts.water +
        inspectionA.terrainCounts.bank +
        inspectionA.terrainCounts.meadow +
        inspectionA.terrainCounts.hill
    ).toBe(24 * 24);
    expect(inspectionA.resolved.buildings.length).toBeGreaterThan(0);
    expect(inspectionA.resolved.paths).toBeGreaterThan(0);
    expect(inspectionA.sim.seed).toBe(42);
    expect(inspectionA.sim.population).toBe(8);
    expect(inspectionA.sim.agents.length).toBe(8);
    expect(inspectionA.manifest).toBe(
      "apps/web/public/models/village/hero/manifest.json"
    );

    // Default mirrors the live scene: world seed 1337, WorldSim seed 42.
    const liveDefaults = createVillageSession().inspect();
    expect(liveDefaults.seed).toBe(1337);
    expect(liveDefaults.sim.seed).toBe(42);
  });

  it("applies terrain, block, tree, reset, cohort/species and sim-step actions", () => {
    const session = createVillageSession({ seed: 42 });
    const result = session.applyActions([
      { type: "paint_terrain", x: 9, z: 10, kind: "hill" },
      { type: "place", x: 9, z: 10 },
      { type: "place", x: 9, z: 10 },
      { type: "toggle_tree", x: 7, z: 9 },
      { type: "step_sim", seconds: 3 },
      { type: "set_cohort", preset: "ambitious_merchants" },
      { type: "set_species", westSpecies: "rabbit", eastSpecies: "fox" },
    ]);
    expect(result.applied).toBe(7);
    expect(result.results.every(Boolean)).toBe(true);

    const inspection = session.inspect();
    expect(inspection.terrainCounts.hill).toBeGreaterThan(0);
    expect(inspection.treeCount).toBe(1);
    expect(inspection.heightStacks.maxHeight).toBe(2);
    expect(inspection.cohort).toBe("ambitious_merchants");
    expect(inspection.sim.westSpecies).toBe("rabbit");
    expect(inspection.sim.eastSpecies).toBe("fox");
    // set_species resets the WorldSim, so step again to confirm stepping works.
    session.stepSim(2);
    const stepped = session.inspect();
    expect(stepped.sim.elapsedSeconds).toBe(2);
    expect(stepped.sim.tick).toBeGreaterThan(0);

    expect(session.undo()).toBe(true);
    expect(session.redo()).toBe(true);

    session.reset(7);
    const reset = session.inspect();
    expect(reset.seed).toBe(7);
    expect(reset.sim.seed).toBe(7);
    expect(reset.treeCount).toBe(0);
  });

  it("round-trips the SerializedVillage v1 JSON schema", () => {
    const session = createVillageSession({ seed: 42 });
    session.applyActions([
      { type: "paint_terrain", x: 9, z: 10, kind: "hill" },
      { type: "place", x: 9, z: 10 },
      { type: "place", x: 9, z: 10 },
      { type: "toggle_tree", x: 7, z: 9 },
    ]);
    const raw = session.serialize();
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(parsed.v).toBe(1);
    expect(parsed.seed).toBe(42);
    expect(Array.isArray(parsed.heights)).toBe(true);
    expect(Array.isArray(parsed.terrainOverrides)).toBe(true);
    expect(Array.isArray(parsed.trees)).toBe(true);
    expect(STORAGE_KEY).toBe("blocks.village.v1");

    const restored = createVillageSession({ seed: 999 });
    expect(restored.loadSerialized(raw)).toBe(true);
    const before = session.inspect();
    const after = restored.inspect();
    expect(after.seed).toBe(before.seed);
    expect(after.terrainCounts).toEqual(before.terrainCounts);
    expect(after.treeCount).toBe(before.treeCount);
    expect(after.heightStacks).toEqual(before.heightStacks);
    expect(after.resolved).toEqual(before.resolved);
    expect(after.sim.seed).toBe(before.seed);
    expect(after.canUndo).toBe(false);
    expect(after.canRedo).toBe(false);

    expect(restored.loadSerialized("{not-json")).toBe(false);
    expect(restored.loadSerialized(JSON.stringify({ v: 2 }))).toBe(false);
  });

  it("parses JSON action fixtures and rejects invalid actions", () => {
    const parsed = parseVillageSessionActions([
      { type: "place", x: 1, z: 2 },
      { type: "step_sim", seconds: 1.5 },
      { type: "paint_terrain", x: 3, z: 4, kind: "water" },
    ]);
    expect(parsed).toHaveLength(3);
    expect(
      parseVillageSessionActions([{ type: "place", x: 1.5, z: 2 }])
    ).toBeNull();
    expect(parseVillageSessionActions("nope")).toBeNull();
  });

  it("builds the same snapshot projection used by the live scene inspect hook", () => {
    const session = createVillageSession({ seed: 42 });
    const inspection = inspectVillageSnapshot(
      session.getWorldState(),
      session.getSimState(),
      { cohort: "night_owls_vs_early_risers", canUndo: true, canRedo: false }
    );
    expect(inspection.cohort).toBe("night_owls_vs_early_risers");
    expect(inspection.canUndo).toBe(true);
    expect(inspection.canRedo).toBe(false);
    expect(inspection.sim.seed).toBe(42);
  });

  it("round-trips WorldSim through a deterministic sidecar replay", () => {
    const session = createVillageSession({ seed: 42 });
    session.stepSim(6);
    const sidecar = session.captureSimSidecar();
    expect(parseVillageSimSidecar(sidecar)).toEqual(sidecar);
    expect(villageSimSidecarPath("/tmp/state.json")).toBe(
      "/tmp/state.json.sim.json"
    );

    const restored = createVillageSession({ seed: 42 });
    expect(restored.restoreSimSidecar(sidecar)).toBe(true);
    expect(restored.inspect().sim).toEqual(session.inspect().sim);
    expect(parseVillageSimSidecar({ v: 2 })).toBeNull();
  });
});
