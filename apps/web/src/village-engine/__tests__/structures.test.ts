import { afterEach, describe, expect, it, vi } from "vitest";

import { createVillageRuntime } from "../runtime";
import {
  parseVillageSave,
  VILLAGE_SAVE_VERSION,
  VILLAGE_STORAGE_KEY,
} from "../save";
import {
  structureFacingToward,
  type StructurePlacementKind,
} from "../placements";
import {
  previewStructurePlacement,
  resolveVillageEnvironment,
  type VillagePlace,
} from "../environment";
import { desktopFixtureState } from "./testFixtures";

function installFakeStorage(): Map<string, string> {
  const store = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  });
  return store;
}

function cellKey(cell: { x: number; z: number }): string {
  return `${cell.x},${cell.z}`;
}

function findPlaceableCell(
  runtime: ReturnType<typeof createVillageRuntime>,
  kind: StructurePlacementKind
): { x: number; z: number } {
  const state = runtime.getWorldState();
  for (let z = 0; z < state.size; z += 1) {
    for (let x = 0; x < state.size; x += 1) {
      const terrain = state.terrain[z]?.[x];
      if (!terrain) continue;
      if (kind === "garden") {
        if (terrain.kind !== "meadow" && terrain.kind !== "bank") continue;
      } else if (terrain.kind === "water" || terrain.kind === "cliff") {
        continue;
      }
      const preview = runtime.previewStructure(kind, { x, z });
      if (preview.placement && preview.errors.length === 0) {
        return { x, z };
      }
    }
  }
  throw new Error(`No placeable cell for ${kind}`);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("explicit village structure placements", () => {
  it("previews and commits typed Cottage, Garden and Store placements with shared approach/orientation", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42 });

    for (const kind of ["cottage", "garden", "store"] as const) {
      const cell = findPlaceableCell(runtime, kind);
      const preview = runtime.previewStructure(kind, cell);
      expect(preview.errors).toEqual([]);
      expect(preview.placement).not.toBeNull();
      const resolved = preview.placement!;
      expect(resolved.kind).toBe(kind);
      expect(resolved.placementId).toBe(`${kind}:${cell.x},${cell.z}`);
      expect(resolved.cell).toEqual(cell);
      expect(resolved.approachCells[0]).toEqual(resolved.approach);
      expect(resolved.facing).toBe(
        structureFacingToward(cell, resolved.approach)
      );

      expect(runtime.placeStructure(kind, cell)).toBe(true);
      const worldState = runtime.getWorldState();
      const placement = (worldState.placements ?? []).find(
        (candidate) => candidate.id === resolved.placementId
      );
      expect(placement).toMatchObject({
        id: resolved.placementId,
        kind,
        cells: [cell],
        approach: resolved.approach,
        facing: resolved.facing,
      });

      const environment = runtime.getEnvironment();
      const envPlacement = environment.placements.find(
        (candidate) => candidate.placementId === resolved.placementId
      );
      expect(envPlacement).toMatchObject({
        kind,
        placementId: resolved.placementId,
        approach: resolved.approach,
        facing: resolved.facing,
      });

      if (kind === "cottage") {
        const building = environment.plan.buildings.find(
          (candidate) =>
            candidate.x === cell.x &&
            candidate.z === cell.z &&
            candidate.kind === "cottage"
        );
        expect(building).toMatchObject({
          id: `cottage-${cell.x}-${cell.z}`,
          height: 1,
          facing: resolved.facing,
        });
        const home = environment.structures.find(
          (structure) =>
            structure.id === `home:${cellKey(cell)}` &&
            structure.kind === "home"
        );
        expect(home?.approach?.[0]).toEqual(resolved.approach);
      } else if (kind === "garden") {
        expect(
          environment.plan.gardens.some(
            (garden) => garden.x === cell.x && garden.z === cell.z
          )
        ).toBe(true);
        const site = environment.layout.sites.find(
          (entry) => entry.id === resolved.placementId
        );
        expect(site).toMatchObject({ kind: "garden" });
        expect(site?.nodeIds).toEqual([
          `cell:${resolved.approach.x},${resolved.approach.z}`,
        ]);
      } else {
        const building = environment.plan.buildings.find(
          (candidate) =>
            candidate.x === cell.x &&
            candidate.z === cell.z &&
            candidate.kind === "tower"
        );
        expect(building).toMatchObject({
          id: `tower-${cell.x}-${cell.z}`,
          height: 2,
          facing: resolved.facing,
        });
        const site = environment.layout.sites.find(
          (entry) => entry.id === resolved.placementId
        );
        expect(site).toMatchObject({ kind: "store" });
        expect(site?.nodeIds).toEqual([
          `cell:${resolved.approach.x},${resolved.approach.z}`,
        ]);
        const workSite = runtime
          .getObservation()
          .workSites.find((entry) => entry.id === resolved.placementId);
        expect(workSite).toMatchObject({ kind: "store", cell });
      }

      // Undo/redo preserve placement identity, approach, orientation and plan.
      expect(runtime.undo()).toBe(true);
      expect(
        runtime
          .getWorldState()
          .placements?.some(
            (candidate) => candidate.id === resolved.placementId
          )
      ).toBe(false);
      expect(runtime.redo()).toBe(true);
      const restored = (runtime.getWorldState().placements ?? []).find(
        (candidate) => candidate.id === resolved.placementId
      );
      expect(restored).toMatchObject({
        kind,
        cells: [cell],
        approach: resolved.approach,
        facing: resolved.facing,
      });
    }

    // Starter/loaded site IDs remain unchanged beside explicit additions.
    const siteIds = runtime.getObservation().workSites.map((site) => site.id);
    expect(siteIds).toEqual(
      expect.arrayContaining([
        "garden:6,16",
        "garden:7,16",
        "garden:8,16",
        "store:13,14",
        "fishing:18,14",
        "fishing:17,17",
      ])
    );
  });

  it("keeps explicit Cottage identity beside adjacent edits and does not auto-create gardens", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42 });
    const before = runtime.getEnvironment();
    const gardenCountBefore = before.plan.gardens.length;
    const cell = findPlaceableCell(runtime, "cottage");
    expect(runtime.placeStructure("cottage", cell)).toBe(true);
    const afterCottage = runtime.getEnvironment();
    expect(afterCottage.plan.gardens).toHaveLength(gardenCountBefore);
    expect(
      afterCottage.plan.buildings.find(
        (building) => building.x === cell.x && building.z === cell.z
      )
    ).toMatchObject({
      kind: "cottage",
      id: `cottage-${cell.x}-${cell.z}`,
      facing: afterCottage.structurePlacements.find(
        (placement) => placement.placementId === `cottage:${cell.x},${cell.z}`
      )?.facing,
    });

    // Place an adjacent structure and confirm the cottage identity survives
    // without legacy size/neighborhood reclassification or auto gardens.
    const directions: ReadonlyArray<readonly [number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    let neighbor: { x: number; z: number } | null = null;
    for (const [dx, dz] of directions) {
      const candidate = { x: cell.x + dx, z: cell.z + dz };
      const preview = runtime.previewStructure("store", candidate);
      if (preview.placement && preview.errors.length === 0) {
        neighbor = candidate;
        break;
      }
    }
    expect(neighbor).not.toBeNull();
    expect(runtime.placeStructure("store", neighbor!)).toBe(true);
    const afterAdjacent = runtime.getEnvironment();
    expect(
      afterAdjacent.plan.buildings.find(
        (building) => building.x === cell.x && building.z === cell.z
      )
    ).toMatchObject({
      kind: "cottage",
      id: `cottage-${cell.x}-${cell.z}`,
    });
    expect(afterAdjacent.plan.gardens).toHaveLength(gardenCountBefore);
    expect(
      afterAdjacent.structurePlacements.find(
        (placement) => placement.placementId === `cottage:${cell.x},${cell.z}`
      )?.kind
    ).toBe("cottage");
  });

  it("rejects occupied terrain, trees, cliffs/water and missing approaches with explicit errors", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42 });
    const state = runtime.getWorldState();

    // Occupied starter building/footprint cannot be auto-reclassified.
    const occupiedCell = { x: 13, z: 14 };
    expect(runtime.getWorld().getHeight(occupiedCell.x, occupiedCell.z)).toBe(2);
    const occupiedPreview = runtime.previewStructure("store", occupiedCell);
    expect(occupiedPreview.placement).toBeNull();
    expect(occupiedPreview.errors.map((error) => error.code)).toContain(
      "cell_occupied"
    );
    expect(runtime.placeStructure("store", occupiedCell)).toBe(false);

    // A tree must be cleared before intended placement.
    const treeKey = [...state.trees][0]!;
    const [tx, tz] = treeKey.split(",").map(Number) as [number, number];
    const treePreview = runtime.previewStructure("cottage", { x: tx, z: tz });
    expect(treePreview.placement).toBeNull();
    expect(treePreview.errors.map((error) => error.code)).toContain(
      "cell_has_tree"
    );
    expect(runtime.placeStructure("cottage", { x: tx, z: tz })).toBe(false);

    // Water and cliffs reject structures; garden requires meadow/bank.
    const waterCell = { x: 10, z: 19 };
    expect(
      runtime
        .previewStructure("cottage", waterCell)
        .errors.map((error) => error.code)
    ).toContain("invalid_terrain");
    expect(
      runtime
        .previewStructure("garden", waterCell)
        .errors.map((error) => error.code)
    ).toContain("invalid_terrain");

    // A structure with no walkable approach is rejected by shared validation.
    const base = desktopFixtureState() as VillagePlace;
    const isolatedCell = { x: 1, z: 1 };
    const isolatedTerrain = base.terrain.map((row, z) =>
      row.map((_cell, x) => ({
        kind:
          x === isolatedCell.x && z === isolatedCell.z
            ? ("meadow" as const)
            : ("water" as const),
        elevation: 0,
      }))
    );
    const isolated: VillagePlace = {
      ...base,
      terrain: isolatedTerrain,
      heights: new Map(),
      trees: new Set(),
      stairs: new Map(),
      placements: [],
      revision: 0,
    };
    const isolatedPreview = previewStructurePlacement(
      isolated,
      "cottage",
      isolatedCell
    );
    expect(isolatedPreview.placement).toBeNull();
    expect(isolatedPreview.errors.map((error) => error.code)).toContain(
      "no_walkable_approach"
    );
    const isolatedResolved = resolveVillageEnvironment(isolated);
    expect(isolatedResolved.placements).toEqual([]);
  });

  it("materializes and previews Dock placements that compile to fishing sites", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42 });
    const starterDock = (runtime.getWorldState().placements ?? []).find(
      (placement) => placement.id === "fishing:18,14"
    );
    expect(starterDock).toMatchObject({
      id: "fishing:18,14",
      kind: "dock",
      cells: [{ x: 18, z: 14 }],
    });
    expect(
      runtime
        .getEnvironment()
        .layout.sites.find((site) => site.id === "fishing:18,14")
    ).toMatchObject({ kind: "fishing" });

    const cell = findPlaceableCell(runtime, "dock");
    const preview = runtime.previewStructure("dock", cell);
    expect(preview.errors).toEqual([]);
    expect(preview.placement).toMatchObject({
      kind: "dock",
      placementId: `dock:${cell.x},${cell.z}`,
      cell,
    });
    expect(preview.placement?.siteId).toBe(`fishing:${cell.x},${cell.z}`);
    expect(runtime.placeStructure("dock", cell)).toBe(true);
    expect(
      runtime
        .getWorldState()
        .placements?.find(
          (placement) => placement.id === `dock:${cell.x},${cell.z}`
        )
    ).toMatchObject({
      kind: "dock",
      approach: preview.placement?.approach,
      facing: preview.placement?.facing,
    });
    expect(
      runtime
        .getEnvironment()
        .layout.sites.find(
          (site) => site.id === `fishing:${cell.x},${cell.z}`
        )
    ).toMatchObject({ kind: "fishing" });

    // Docks require bank terrain adjacent to water.
    const state = runtime.getWorldState();
    const meadow = state.terrain.flatMap((row, z) =>
      row.map((terrain, x) => ({ terrain, x, z }))
    ).find(
      ({ terrain, x, z }) =>
        terrain.kind === "meadow" &&
        runtime.getWorld().getHeight(x, z) === 0 &&
        !state.trees.has(`${x},${z}`) &&
        !(state.placements ?? []).some((placement) =>
          placement.cells.some((entry) => entry.x === x && entry.z === z)
        )
    );
    expect(meadow).toBeTruthy();
    expect(
      runtime
        .previewStructure("dock", { x: meadow!.x, z: meadow!.z })
        .errors.map((error) => error.code)
    ).toContain("invalid_terrain");
  });

  it("saves and reloads the complete materialized starter placements", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42 });
    const ids = (runtime.getWorldState().placements ?? []).map(
      (placement) => placement.id
    );
    expect(ids).toEqual(
      expect.arrayContaining([
        "home:14,16",
        "garden:6,16",
        "store:13,14",
        "fishing:18,14",
        "bridge:10,15",
      ])
    );
    const cell = findPlaceableCell(runtime, "garden");
    expect(runtime.placeStructure("garden", cell)).toBe(true);
    expect(runtime.canUndo()).toBe(true);
    runtime.persist();
    const reloaded = createVillageRuntime({ seed: 999 });
    expect(
      (reloaded.getWorldState().placements ?? []).map(
        (placement) => placement.id
      )
    ).toEqual(expect.arrayContaining(ids));
    expect(reloaded.getEnvironment().errors).toEqual([]);
    expect(reloaded.canUndo()).toBe(false);
    expect(reloaded.canRedo()).toBe(false);
  });

  it("clears structure suppression when the player rebuilds the same placement", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42 });
    expect(runtime.demolishStructureAt(6, 16)).toBe(true);
    expect(runtime.getWorldState().suppressedStructureIds).toEqual(
      expect.arrayContaining(["garden:6,16"])
    );
    expect(runtime.placeStructure("garden", { x: 6, z: 16 })).toBe(true);
    expect(runtime.getWorldState().suppressedStructureIds ?? []).not.toEqual(
      expect.arrayContaining(["garden:6,16"])
    );
    runtime.persist();
    const reloaded = createVillageRuntime({ seed: 999 });
    expect(
      (reloaded.getWorldState().placements ?? []).some(
        (placement) => placement.id === "garden:6,16"
      )
    ).toBe(true);
    expect(reloaded.getWorldState().suppressedStructureIds ?? []).not.toEqual(
      expect.arrayContaining(["garden:6,16"])
    );
  });

  it("does not resurrect demolished starter structures after reload", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42 });
    const structures = (runtime.getWorldState().placements ?? []).filter(
      (placement) => placement.kind !== "bridge" && placement.kind !== "channel"
    );
    expect(structures.length).toBeGreaterThan(0);
    for (const placement of structures) {
      const cell = placement.cells[0]!;
      expect(runtime.demolishStructureAt(cell.x, cell.z)).toBe(true);
    }
    expect(
      (runtime.getWorldState().placements ?? []).some(
        (placement) =>
          placement.kind !== "bridge" && placement.kind !== "channel"
      )
    ).toBe(false);
    expect(
      (runtime.getWorldState().suppressedStructureIds ?? []).length
    ).toBeGreaterThan(0);
    runtime.persist();

    const reloaded = createVillageRuntime({ seed: 999 });
    expect(
      (reloaded.getWorldState().placements ?? []).some(
        (placement) =>
          placement.kind !== "bridge" && placement.kind !== "channel"
      )
    ).toBe(false);
    expect(
      reloaded
        .getEnvironment()
        .layout.sites.some((site) => site.kind === "garden")
    ).toBe(false);
  });

  it("restores the saved place snapshot even when the edit log is empty", () => {
    const store = installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42 });
    runtime.persist();
    const saved = parseVillageSave(store.get(VILLAGE_STORAGE_KEY));
    expect(saved).toBeTruthy();
    const painted = {
      ...saved!,
      edits: [],
      place: {
        ...saved!.place,
        terrainOverrides: [["13,13", "water"]],
      },
    };
    store.set(VILLAGE_STORAGE_KEY, JSON.stringify(painted));

    const reloaded = createVillageRuntime({ seed: 999 });
    expect(reloaded.getWorldState().terrain[13]?.[13]?.kind).toBe("water");
  });

  it("replays and reloads typed placement edits from the isolated save once", () => {
    const store = installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42 });
    const cell = findPlaceableCell(runtime, "garden");
    expect(runtime.placeStructure("garden", cell)).toBe(true);
    const placement = runtime
      .getWorldState()
      .placements?.find((entry) => entry.id === `garden:${cellKey(cell)}`);
    expect(placement).toBeTruthy();

    const rawSave = store.get(VILLAGE_STORAGE_KEY);
    const saved = parseVillageSave(rawSave);
    expect(saved?.v).toBe(VILLAGE_SAVE_VERSION);
    expect(saved?.edits.at(-1)).toMatchObject({
      type: "placeStructure",
      placement: { id: `garden:${cellKey(cell)}`, kind: "garden", cells: [cell] },
    });
    expect(
      saved?.place.placements?.find(
        (entry) => entry.id === `garden:${cellKey(cell)}`
      )
    ).toMatchObject({
      id: `garden:${cellKey(cell)}`,
      kind: "garden",
      approach: placement && "approach" in placement ? placement.approach : null,
      facing: placement && "facing" in placement ? placement.facing : null,
    });

    const beforeReload = runtime.getObservation();
    const reloaded = createVillageRuntime({ seed: 999 });
    const afterReload = reloaded.getObservation();
    expect(afterReload.timeSeconds).toBeCloseTo(beforeReload.timeSeconds, 6);
    expect(
      reloaded
        .getWorldState()
        .placements?.find((entry) => entry.id === `garden:${cellKey(cell)}`)
    ).toEqual(placement);
    expect(
      afterReload.workSites.find((site) => site.id === `garden:${cellKey(cell)}`)
    ).toMatchObject({ kind: "garden", cell });
    expect(
      (afterReload.core as { tick: number }).tick
    ).toBe((beforeReload.core as { tick: number }).tick);
    expect(
      (afterReload.core as { graphVersion: number }).graphVersion
    ).toBe((beforeReload.core as { graphVersion: number }).graphVersion);

    // Demolition removes the placement and survives reload/undo.
    expect(reloaded.demolishStructureAt(cell.x, cell.z)).toBe(true);
    expect(
      reloaded
        .getObservation()
        .workSites.some((site) => site.id === `garden:${cellKey(cell)}`)
    ).toBe(false);
    expect(reloaded.undo()).toBe(true);
    expect(
      reloaded
        .getWorldState()
        .placements?.find((entry) => entry.id === `garden:${cellKey(cell)}`)
    ).toEqual(placement);
    const persisted = parseVillageSave(store.get(VILLAGE_STORAGE_KEY));
    expect(persisted?.edits.map((edit) => edit.type)).toEqual([
      "placeStructure",
      "demolishStructure",
      "undo",
    ]);
  });

  it("keeps placed trade buildings in the resolved structure list", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42, ecosystem: true });
    for (const kind of [
      "workshop",
      "bakery",
      "boathouse",
      "mill",
      "smokehouse",
      "kiln",
    ] as const) {
      const cell = findPlaceableCell(runtime, kind);
      expect(runtime.placeStructure(kind, cell)).toBe(true);
      const environment = runtime.getEnvironment();
      const structure = environment.structures.find(
        (entry) => entry.kind === kind && entry.x === cell.x && entry.z === cell.z
      );
      expect(structure).toMatchObject({
        kind,
        x: cell.x,
        z: cell.z,
      });
      expect(structure?.approach?.[0]).toEqual(
        environment.structurePlacements.find(
          (entry) => entry.kind === kind && entry.cell.x === cell.x
        )?.approach
      );
    }
  });
});
