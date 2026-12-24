import { describe, expect, it } from "vitest";

import { sampleTerrainHeight } from "../buildings";
import {
  CLIFFSIDE_BRIDGE_ANCHOR,
  CLIFFSIDE_CRANE_ANCHOR,
  CLIFFSIDE_DELIVERY_ANCHOR,
  CLIFFSIDE_DOCK_ANCHOR,
  CLIFFSIDE_GARDEN_ANCHOR,
  CLIFFSIDE_HARBOR_ANCHORS,
  CLIFFSIDE_HARBOR_PRESET,
  CLIFFSIDE_MILL_ANCHOR,
  CLIFFSIDE_PRESET_ID,
  CLIFFSIDE_STAIRS,
  CLIFF_FACING_DIRECTIONS,
  createCliffsideHarborPreset,
  createCliffsideTerrain,
} from "../cliffsidePreset";
import {
  canStepBetween,
  findPath,
  findPathWithElevations,
  isWalkableCell,
  navCellElevation,
  pathElevationProfile,
  resolveTraversalLinks,
} from "../nav";
import { resolveWorld } from "../resolve";
import { compileVillagePlace } from "../place";
import {
  deserializeVillageState,
  serializeVillageState,
} from "../storage";
import {
  GRID_SIZE,
  coordKey,
  createClassicIslandWorld,
  createVillageWorld,
  type VillageWorldState,
} from "../world";

function cliffsideState(seed = 42): VillageWorldState {
  return createVillageWorld(seed, "cliffside-harbor").getState();
}

describe("authored Cliffside Harbor preset", () => {
  it("is a deterministic 24x24 editable baseline with terraces, buildings, gardens, trees and rope bridges", () => {
    const a = cliffsideState(42);
    const b = cliffsideState(42);
    const c = createVillageWorld(42, "cliffside-harbor").getState();

    expect(a.size).toBe(GRID_SIZE);
    expect(a.preset).toBe(CLIFFSIDE_PRESET_ID);
    expect(a.terrain).toEqual(b.terrain);
    expect(a.terrain).toEqual(c.terrain);
    expect([...a.heights.entries()]).toEqual([...b.heights.entries()]);
    expect([...a.trees].sort()).toEqual([...b.trees].sort());

    const kinds = new Set<string>();
    let cliffShelves = 0;
    for (const row of a.terrain) {
      for (const cell of row) {
        kinds.add(cell.kind);
        if (cell.kind === "cliff") cliffShelves += 1;
      }
    }
    expect(kinds).toEqual(new Set(["water", "bank", "meadow", "cliff"]));
    expect(cliffShelves).toBeGreaterThanOrEqual(60);
    expect(a.trees.size).toBeGreaterThanOrEqual(10);

    const plan = resolveWorld(a);
    const byKind = new Map<string, number>();
    for (const building of plan.buildings) {
      byKind.set(building.kind, (byKind.get(building.kind) ?? 0) + 1);
    }
    expect(byKind.get("windmill")).toBe(2);
    expect(byKind.get("lighthouse")).toBe(1);
    expect(byKind.get("bridge")).toBe(2);
    expect(byKind.get("dock")).toBeGreaterThanOrEqual(2);
    expect(byKind.get("tower")).toBe(2);
    const gardenPlacements = (a.placements ?? []).filter(
      (placement) => placement.kind === "garden"
    );
    expect(gardenPlacements).toHaveLength(3);
    expect(
      gardenPlacements.map(
        (placement) => `${placement.cells[0]!.x},${placement.cells[0]!.z}`
      )
    ).toEqual(
      CLIFFSIDE_HARBOR_PRESET.gardens
        .map((plot) => `${plot.x},${plot.z}`)
        .sort((left, right) => {
          const [lx, lz] = left.split(",").map(Number);
          const [rx, rz] = right.split(",").map(Number);
          return (lz ?? 0) - (rz ?? 0) || (lx ?? 0) - (rx ?? 0);
        })
    );

    // Authored terrain is cloned: mutating one preset grid cannot leak.
    const firstGrid = createCliffsideTerrain();
    firstGrid[0]![0] = { kind: "meadow", elevation: 0 };
    expect(createCliffsideTerrain()[0]![0]?.kind).toBe("water");
    const presetCopy = createCliffsideHarborPreset();
    presetCopy.trees[0]!.x = 999;
    expect(CLIFFSIDE_HARBOR_PRESET.trees[0]!.x).not.toBe(999);
  });

  it("keeps all authoring tools editable with persistent undo/redo on the preset", () => {
    const world = createVillageWorld(42, "cliffside-harbor");
    const before = world.getState();
    let land: { x: number; z: number } | null = null;
    let water: { x: number; z: number } | null = null;
    let treeTarget: { x: number; z: number } | null = null;
    for (let z = 0; z < GRID_SIZE && (!land || !water || !treeTarget); z += 1) {
      for (let x = 0; x < GRID_SIZE && (!land || !water || !treeTarget); x += 1) {
        const cell = before.terrain[z]![x]!;
        if (!land && cell.kind === "meadow" && world.getHeight(x, z) === 0) {
          land = { x, z };
        }
        if (!water && cell.kind === "water" && world.getHeight(x, z) === 0) {
          water = { x, z };
        }
        if (
          !treeTarget &&
          cell.kind === "meadow" &&
          world.getHeight(x, z) === 0 &&
          !before.trees.has(coordKey(x, z)) &&
          !(land && land.x === x && land.z === z) &&
          !(water && water.x === x && water.z === z)
        ) {
          treeTarget = { x, z };
        }
      }
    }
    // Pick a tree target that is distinct from the edited land/water cells.
    if (
      treeTarget &&
      ((treeTarget.x === land?.x && treeTarget.z === land?.z) ||
        (treeTarget.x === water?.x && treeTarget.z === water?.z))
    ) {
      treeTarget = null;
      for (let z = 0; z < GRID_SIZE && !treeTarget; z += 1) {
        for (let x = 0; x < GRID_SIZE && !treeTarget; x += 1) {
          if (x === land?.x && z === land?.z) continue;
          if (x === water?.x && z === water?.z) continue;
          if (
            before.terrain[z]![x]!.kind === "meadow" &&
            world.getHeight(x, z) === 0 &&
            !before.trees.has(coordKey(x, z))
          ) {
            treeTarget = { x, z };
          }
        }
      }
    }
    expect(land).not.toBeNull();
    expect(water).not.toBeNull();
    expect(treeTarget).not.toBeNull();
    expect(treeTarget).not.toEqual(land);
    expect(treeTarget).not.toEqual(water);

    expect(world.place(land!.x, land!.z)).toBe(true);
    expect(world.place(land!.x, land!.z)).toBe(true);
    expect(world.getHeight(land!.x, land!.z)).toBe(2);
    expect(world.place(water!.x, water!.z)).toBe(true);
    expect(resolveWorld(world.getState()).buildings.some(
      (building) =>
        building.x === water!.x && building.z === water!.z && building.kind === "bridge"
    )).toBe(true);
    expect(world.toggleTree(treeTarget!.x, treeTarget!.z)).toBe(true);
    expect(world.paintTerrain(land!.x + 1, land!.z, "water")).toBe(true);

    expect(world.undo()).toBe(true);
    expect(world.getTerrain(land!.x + 1, land!.z)?.kind).not.toBe("water");
    expect(world.redo()).toBe(true);
    expect(world.getTerrain(land!.x + 1, land!.z)?.kind).toBe("water");
    // Preset baseline survives resets without changing the canonical constant.
    world.reset(42, "cliffside-harbor");
    const reset = world.getState();
    expect(reset.preset).toBe("cliffside-harbor");
    expect(reset.terrain).toEqual(before.terrain);
    expect([...reset.heights.entries()]).toEqual([...before.heights.entries()]);
  });

  it("exposes integration anchors for garden, bridge/delivery, dock, crane and mill", () => {
    expect(CLIFFSIDE_HARBOR_ANCHORS.garden).toBe(CLIFFSIDE_GARDEN_ANCHOR);
    expect(CLIFFSIDE_HARBOR_ANCHORS.bridge).toBe(CLIFFSIDE_BRIDGE_ANCHOR);
    expect(CLIFFSIDE_HARBOR_ANCHORS.delivery).toBe(CLIFFSIDE_DELIVERY_ANCHOR);
    expect(CLIFFSIDE_HARBOR_ANCHORS.dock).toBe(CLIFFSIDE_DOCK_ANCHOR);
    expect(CLIFFSIDE_HARBOR_ANCHORS.crane).toBe(CLIFFSIDE_CRANE_ANCHOR);
    expect(CLIFFSIDE_HARBOR_ANCHORS.mill).toBe(CLIFFSIDE_MILL_ANCHOR);

    const state = cliffsideState(42);
    const plan = resolveWorld(state);
    const compiled = compileVillagePlace(state);

    for (const anchor of Object.values(CLIFFSIDE_HARBOR_ANCHORS)) {
      expect(Number.isFinite(anchor.worldX)).toBe(true);
      expect(Number.isFinite(anchor.worldY)).toBe(true);
      expect(Number.isFinite(anchor.worldZ)).toBe(true);
      expect(anchor.worldX).toBeCloseTo(anchor.x - 11.5, 5);
      expect(anchor.worldZ).toBeCloseTo(anchor.z - 11.5, 5);
    }

    for (const plot of CLIFFSIDE_HARBOR_ANCHORS.garden.plots) {
      expect(
        compiled.plan.gardens.some(
          (garden) => garden.x === plot.x && garden.z === plot.z
        )
      ).toBe(true);
    }
    const bridgeCell = CLIFFSIDE_HARBOR_ANCHORS.bridge.cells[0]!;
    expect(state.terrain[bridgeCell.z]![bridgeCell.x]!.kind).toBe("water");
    const bridgeBuilding = plan.buildings.find(
      (building) => building.x === bridgeCell.x && building.z === bridgeCell.z
    );
    expect(bridgeBuilding).toMatchObject({ kind: "bridge", height: 1 });
    expect(
      compiled.bridges.find((bridge) => bridge.placementId === "bridge:10,15")
        ?.variant
    ).toBe("rope");

    expect(
      plan.buildings.find(
        (building) =>
          building.x === CLIFFSIDE_HARBOR_ANCHORS.delivery.x &&
          building.z === CLIFFSIDE_HARBOR_ANCHORS.delivery.z
      )
    ).toMatchObject({ kind: "tower" });
    expect(
      plan.buildings.find(
        (building) =>
          building.x === CLIFFSIDE_HARBOR_ANCHORS.dock.x &&
          building.z === CLIFFSIDE_HARBOR_ANCHORS.dock.z
      )?.kind
    ).toBe("dock");
    expect(
      state.terrain[CLIFFSIDE_HARBOR_ANCHORS.crane.z]?.[
        CLIFFSIDE_HARBOR_ANCHORS.crane.x
      ]?.kind
    ).not.toBe("water");
    expect(
      plan.buildings.find(
        (building) =>
          building.x === CLIFFSIDE_HARBOR_ANCHORS.mill.x &&
          building.z === CLIFFSIDE_HARBOR_ANCHORS.mill.z
      )
    ).toBeDefined();
    expect(
      state.terrain[CLIFFSIDE_HARBOR_ANCHORS.mill.waterCell.z]?.[
        CLIFFSIDE_HARBOR_ANCHORS.mill.waterCell.x
      ]?.kind
    ).toBe("water");
  });

  it("pathfinds across rope bridges and up/down cliffs only via completed stair squares", () => {
    const state = cliffsideState(42);
    const plan = resolveWorld(state);
    const anchors = CLIFFSIDE_HARBOR_ANCHORS;

    // Garden terrace -> rope bridge -> storehouse doorstep.
    expect(isWalkableCell(state, plan, anchors.garden.stand.x, anchors.garden.stand.z)).toBe(true);
    const deliveryPath = findPath(
      state,
      plan,
      anchors.garden.stand.x,
      anchors.garden.stand.z,
      anchors.delivery.x,
      anchors.delivery.z
    );
    expect(deliveryPath.length).toBeGreaterThan(0);
    expect(deliveryPath).toContainEqual({ x: 10, z: 15 });
    const bridge = compileVillagePlace(state).bridges.find(
      (candidate) => candidate.placementId === "bridge:10,15"
    );
    expect(bridge?.variant).toBe("rope");
    for (const cell of deliveryPath) {
      expect(isWalkableCell(state, plan, cell.x, cell.z)).toBe(true);
    }
    expect(
      deliveryPath.filter(
        (cell) => state.terrain[cell.z]![cell.x]!.kind === "water"
      )
    ).toEqual([{ x: 10, z: 15 }]);

    // Upper rope bridge connects west and east upper shelves.
    const upperBridgePath = findPath(state, plan, 9, 6, 11, 6);
    expect(upperBridgePath).toContainEqual({ x: 10, z: 6 });
    expect(
      compileVillagePlace(state).bridges.some(
        (candidate) => candidate.variant === "rope" && candidate.cell.x === 10 && candidate.cell.z === 6
      )
    ).toBe(true);

    // Walkable elevation span: harbor flat -> cliff shelf overlooking the cove.
    expect(navCellElevation(state, 19, 8)).toBe(1);
    expect(navCellElevation(state, 12, 15)).toBe(0);
    const hillPath = findPathWithElevations(state, plan, 12, 15, 19, 8);
    expect(hillPath.length).toBeGreaterThan(0);
    expect(hillPath[hillPath.length - 1]).toMatchObject({ x: 19, z: 8, elevation: 1 });
    const profile = pathElevationProfile(state, hillPath);
    expect(profile.span).toBeGreaterThanOrEqual(1);
    expect(profile.min).toBe(0);
    expect(profile.max).toBe(1);
    // Reaching the shelf must use a real stair crossing, never a bare cliff edge.
    const stairCrossed = CLIFFSIDE_STAIRS.some((stair) => {
      const delta = CLIFF_FACING_DIRECTIONS[stair.facing];
      const toX = stair.cell.x + delta.dx;
      const toZ = stair.cell.z + delta.dz;
      return hillPath.some(
        (cell, index) =>
          index > 0 &&
          ((cell.x === stair.cell.x &&
            cell.z === stair.cell.z &&
            hillPath[index - 1]!.x === toX &&
            hillPath[index - 1]!.z === toZ) ||
            (cell.x === toX &&
              cell.z === toZ &&
              hillPath[index - 1]!.x === stair.cell.x &&
              hillPath[index - 1]!.z === stair.cell.z))
      );
    });
    expect(stairCrossed).toBe(true);
    expect(resolveTraversalLinks(state).length).toBe(CLIFFSIDE_STAIRS.length);

    // A cliff edge without stairs or a ladder is blocked even though both
    // endpoint cells are walkable land.
    expect(isWalkableCell(state, plan, 7, 8)).toBe(true);
    expect(isWalkableCell(state, plan, 8, 8)).toBe(true);
    expect(canStepBetween(state, plan, 7, 8, 8, 8)).toBe(false);
    expect(canStepBetween(state, plan, 8, 8, 7, 8)).toBe(false);
    expect(findPath(state, plan, 7, 8, 8, 8)).toEqual([]);

    // Authored one-square stairs bridge the shelves to lowland.
    expect(canStepBetween(state, plan, 15, 12, 16, 12)).toBe(true);
    expect(canStepBetween(state, plan, 16, 12, 15, 12)).toBe(true);
    expect(canStepBetween(state, plan, 6, 3, 7, 3)).toBe(true);
    expect(canStepBetween(state, plan, 7, 3, 6, 3)).toBe(true);

    // The upper cottage shelf is reachable through its stair square.
    const upperPath = findPath(state, plan, 15, 12, 8, 4);
    expect(upperPath.length).toBeGreaterThan(0);
    expect(upperPath[0]).toEqual({ x: 15, z: 12 });

    // Cliffside shelves are visibly taller than classic gentle hills.
    expect(sampleTerrainHeight(state, 19, 8)).toBeGreaterThan(
      sampleTerrainHeight(createClassicIslandWorld(42).getState(), 19, 8) + 0.2
    );
  });

  it("keeps classic island hills as small walkable rises instead of cliffs", () => {
    const state = createClassicIslandWorld(42).getState();
    const plan = resolveWorld(state);
    let hill: { x: number; z: number } | null = null;
    let adjacentLow: { x: number; z: number } | null = null;
    let maxHillHeight = 0;
    for (let z = 0; z < state.size && !hill; z += 1) {
      for (let x = 0; x < state.size && !hill; x += 1) {
        if (state.terrain[z]?.[x]?.kind !== "hill") continue;
        maxHillHeight = Math.max(
          maxHillHeight,
          sampleTerrainHeight(state, x, z)
        );
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const nx = x + dx;
          const nz = z + dz;
          const neighbor = state.terrain[nz]?.[nx];
          if (
            neighbor?.kind === "meadow" &&
            isWalkableCell(state, plan, nx, nz)
          ) {
            hill = { x, z };
            adjacentLow = { x: nx, z: nz };
            break;
          }
        }
      }
    }
    expect(hill).not.toBeNull();
    expect(adjacentLow).not.toBeNull();
    expect(maxHillHeight).toBeLessThan(0.7);
    expect(
      canStepBetween(state, plan, adjacentLow!.x, adjacentLow!.z, hill!.x, hill!.z)
    ).toBe(true);
    const path = findPath(
      state,
      plan,
      adjacentLow!.x,
      adjacentLow!.z,
      hill!.x,
      hill!.z
    );
    expect(path.length).toBeGreaterThan(0);
  });

  it("round-trips SerializedVillage v1 saves with optional preset and preserves legacy saves", () => {
    const legacyRaw = JSON.stringify({
      v: 1,
      seed: 42,
      heights: [[coordKey(4, 4), 2]],
      terrainOverrides: [],
      trees: [],
    });
    const legacy = deserializeVillageState(legacyRaw);
    expect(legacy).not.toBeNull();
    expect(legacy!.preset).toBe("cliffside-harbor");
    const reserialized = JSON.parse(serializeVillageState(legacy!)) as Record<
      string,
      unknown
    >;
    expect(reserialized.preset).toBeUndefined();
    expect(reserialized.v).toBe(1);

    const world = createVillageWorld(42, "cliffside-harbor");
    const anchors = CLIFFSIDE_HARBOR_ANCHORS;
    expect(world.erase(anchors.mill.x, anchors.mill.z)).toBe(true);
    expect(world.paintTerrain(13, 12, "water")).toBe(true);
    expect(world.toggleTree(15, 13)).toBe(true);

    const raw = serializeVillageState(world.getState());
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(parsed.v).toBe(1);
    expect(parsed.preset).toBeUndefined();
    expect(parsed.terrainOverrides).toContainEqual(["13,12", "water"]);

    const restored = deserializeVillageState(raw);
    expect(restored).not.toBeNull();
    expect(restored!.preset).toBe("cliffside-harbor");
    expect(restored!.heights.has(coordKey(anchors.mill.x, anchors.mill.z))).toBe(false);
    expect(restored!.terrain[12]![13]!.kind).toBe("water");
    expect(restored!.trees.has("15,13")).toBe(true);

    expect(
      deserializeVillageState(JSON.stringify({ ...parsed, preset: "atlantis" }))
    ).toBeNull();
  });
});
