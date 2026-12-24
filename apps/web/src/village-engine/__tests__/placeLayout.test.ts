import { describe, expect, it } from "vitest";

import { resolvePlaceCliffLayout } from "../placeLayout";
import { createStructurePlacement } from "../placements";
import { resolveWorld } from "../resolve";
import {
  boatRouteCells,
  resolvePlaceGardenWorkplaces,
  resolvePlaceWorkSiteLayout,
  resolveProtectedWorkCells,
} from "../workSiteLayout";
import {
  createClassicIslandWorld,
  createVillageWorld,
  coordKey,
  type VillageWorld,
  type VillageWorldState,
} from "../world";

const CARDINAL: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function cellKind(
  state: VillageWorldState,
  x: number,
  z: number
): string | undefined {
  if (x < 0 || z < 0 || x >= state.size || z >= state.size) return undefined;
  return state.terrain[z]?.[x]?.kind;
}

function touches(
  state: VillageWorldState,
  x: number,
  z: number,
  kind: string
): boolean {
  return CARDINAL.some(
    ([dx, dz]) => cellKind(state, x + dx, z + dz) === kind
  );
}

function findCleanCell(
  world: VillageWorld,
  kinds: readonly string[],
  predicate: (state: VillageWorldState, x: number, z: number) => boolean,
  exclude: ReadonlyArray<{ x: number; z: number }> = []
): { x: number; z: number } {
  const state = world.getState();
  const plan = resolveWorld(state);
  for (let z = 0; z < state.size; z += 1) {
    for (let x = 0; x < state.size; x += 1) {
      const kind = cellKind(state, x, z);
      if (!kind || !kinds.includes(kind)) continue;
      if (world.getHeight(x, z) > 0) continue;
      if (exclude.some((cell) => cell.x === x && cell.z === z)) continue;
      const key = coordKey(x, z);
      if (state.trees.has(key)) continue;
      if (plan.buildings.some((b) => b.x === x && b.z === z)) continue;
      if (plan.gardens.some((g) => g.x === x && g.z === z)) continue;
      if (!predicate(state, x, z)) continue;
      return { x, z };
    }
  }
  throw new Error(`No clean cell for ${kinds.join("/")}`);
}

describe("place-derived layout layers", () => {
  it("derives Cliffside Harbor dock, mill, garden and bridge sites from place + plan", () => {
    const state = createVillageWorld(42, "cliffside-harbor").getState();
    const plan = resolveWorld(state);
    const layout = resolvePlaceWorkSiteLayout(state, plan);

    expect(layout.dock?.cell).toEqual({ x: 18, z: 14 });
    expect(layout.dock?.water).toEqual({ x: 19, z: 14 });
    expect(layout.dock?.doryFar).toEqual({ x: 20, z: 13 });
    expect(layout.dock?.sailFar).toEqual({ x: 21, z: 12 });
    expect(layout.crane).toEqual({
      cell: { x: 15, z: 17 },
      dock: { x: 16, z: 17 },
    });
    expect(layout.scaffold).toEqual({
      cell: { x: 13, z: 14 },
      doorstep: { x: 13, z: 15 },
    });
    expect(layout.mill).toEqual({
      cell: { x: 11, z: 10 },
      waterCell: { x: 10, z: 10 },
    });
    expect(layout.garden.plots).toEqual([
      { x: 6, z: 16 },
      { x: 7, z: 16 },
      { x: 8, z: 16 },
    ]);
    expect(layout.garden.stand).toEqual({ x: 7, z: 15 });
    expect(layout.garden.bridge?.cell).toEqual({ x: 10, z: 15 });
    expect(layout.garden.bridge?.from).toEqual({ x: 9, z: 15 });
    expect(layout.garden.bridge?.to).toEqual({ x: 11, z: 15 });

    const protectedCells = resolveProtectedWorkCells(state, plan);
    for (const cell of [
      { x: 7, z: 15 },
      { x: 13, z: 15 },
      { x: 6, z: 16 },
      { x: 17, z: 14 },
      { x: 15, z: 17 },
      { x: 11, z: 10 },
    ]) {
      expect(protectedCells.has(coordKey(cell.x, cell.z))).toBe(true);
    }

    const cliffLayout = resolvePlaceCliffLayout(state);
    expect(cliffLayout.cliffs.length).toBeGreaterThan(0);
    expect(cliffLayout.shelves.length).toBeGreaterThan(0);
    expect(
      cliffLayout.waterfalls.some((fall) => fall.x === 10 && fall.z === 10)
    ).toBe(true);
  });

  it("discovers only real authored garden beds and ignores decorative clusters", () => {
    const cliffside = createVillageWorld(42, "cliffside-harbor");
    const baseState = cliffside.getState();
    const baseWorkplaces = resolvePlaceGardenWorkplaces(
      baseState,
      resolveWorld(baseState)
    );
    expect(baseWorkplaces).toHaveLength(1);
    expect(baseWorkplaces[0]!.plots).toEqual([
      { x: 6, z: 16 },
      { x: 7, z: 16 },
      { x: 8, z: 16 },
    ]);
    expect(baseWorkplaces[0]!.stand).toEqual({ x: 7, z: 15 });

    // Placing height stacks creates presentation buildings, never automatic
    // garden placements or phantom workplaces.
    expect(cliffside.place(9, 2)).toBe(true);
    expect(cliffside.place(10, 3)).toBe(true);
    const state = cliffside.getState();
    const plan = resolveWorld(state);
    expect(plan.gardens).toEqual([]);
    const workplaces = resolvePlaceGardenWorkplaces(state, plan);
    expect(workplaces.map((entry) => entry.id)).toEqual(["garden:6,16"]);
    expect(workplaces[0]!.plots).toEqual([
      { x: 6, z: 16 },
      { x: 7, z: 16 },
      { x: 8, z: 16 },
    ]);
  });

  it("supports explicit multiple real garden workplaces from garden placements", () => {
    const cliffside = createVillageWorld(42, "cliffside-harbor");
    const base = cliffside.getState();
    const state = {
      ...base,
      placements: [
        ...(base.placements ?? []),
        createStructurePlacement({
          id: "garden:10,2",
          kind: "garden",
          cell: { x: 10, z: 2 },
          approach: { x: 10, z: 3 },
        }),
      ],
    };
    const plan = resolveWorld(state);
    expect(plan.gardens).toEqual([]);
    const workplaces = resolvePlaceGardenWorkplaces(state, plan);
    expect(workplaces.map((entry) => entry.id)).toEqual([
      "garden:10,2",
      "garden:6,16",
    ]);
    expect(workplaces[0]!.plots).toEqual([{ x: 10, z: 2 }]);
    expect(workplaces[0]!.stand).not.toBeNull();
    expect(workplaces[1]!.plots).toEqual([
      { x: 6, z: 16 },
      { x: 7, z: 16 },
      { x: 8, z: 16 },
    ]);
  });

  it("keeps the classic island quiet until work-site features actually exist", () => {
    const state = createClassicIslandWorld(42).getState();
    const plan = resolveWorld(state);
    const layout = resolvePlaceWorkSiteLayout(state, plan);

    expect(layout.dock).toBeNull();
    expect(layout.mill).toBeNull();
    expect(layout.crane).toBeNull();
    expect(layout.scaffold).toBeNull();
    expect(layout.garden.bridge).toBeNull();
    expect(resolveProtectedWorkCells(state, plan).size).toBe(0);
    expect(resolvePlaceGardenWorkplaces(state, plan)).toEqual([]);
  });

  it("derives walkable hill shelves and modest waterfalls on classic islands, with cliffs only for cliff terrain", () => {
    const hillWorld = createClassicIslandWorld(42);
    const hillCell = findCleanCell(
      hillWorld,
      ["meadow", "bank"],
      (state, x, z) =>
        touches(state, x, z, "water") || touches(state, x, z, "meadow")
    );
    expect(hillWorld.paintTerrain(hillCell.x, hillCell.z, "hill")).toBe(true);
    const hillState = hillWorld.getState();
    const hillLayout = resolvePlaceCliffLayout(hillState);
    // A painted hill is a gentle walkable rise, not a rock cliff.
    expect(
      hillLayout.cliffs.some(
        (face) => face.x === hillCell.x && face.z === hillCell.z
      )
    ).toBe(false);
    expect(
      hillLayout.shelves.some((shelf) =>
        shelf.cells.some(
          (cell) => cell.x === hillCell.x && cell.z === hillCell.z
        )
      )
    ).toBe(true);

    const waterWorld = createClassicIslandWorld(42);
    const waterCell = findCleanCell(waterWorld, ["meadow", "bank"], (state, x, z) =>
      touches(state, x, z, "hill")
    );
    expect(waterWorld.paintTerrain(waterCell.x, waterCell.z, "water")).toBe(
      true
    );
    const waterState = waterWorld.getState();
    const waterLayout = resolvePlaceCliffLayout(waterState);
    expect(
      waterLayout.waterfalls.some(
        (fall) => fall.x === waterCell.x && fall.z === waterCell.z
      )
    ).toBe(true);
    expect(
      waterLayout.cliffs.some(
        (face) =>
          face.waterAdjacent &&
          Math.abs(face.x - waterCell.x) + Math.abs(face.z - waterCell.z) === 1
      )
    ).toBe(false);

    // Explicit cliff terrain still derives rock faces against lower land/water.
    const cliffWorld = createClassicIslandWorld(42);
    const cliffCell = findCleanCell(cliffWorld, ["meadow", "bank"], () => true);
    expect(cliffWorld.paintTerrain(cliffCell.x, cliffCell.z, "cliff")).toBe(
      true
    );
    const cliffState = cliffWorld.getState();
    const cliffLayout = resolvePlaceCliffLayout(cliffState);
    expect(
      cliffLayout.cliffs.some(
        (face) => face.x === cliffCell.x && face.z === cliffCell.z
      )
    ).toBe(true);
  });

  it.each(CARDINAL)("rotates fishing routes with shore normal %i,%i", (dx, dz) => {
    const route = boatRouteCells({ x: 0, z: 0 }, { x: dx, z: dz });
    expect(route.doryFar).toEqual({ x: 3 * dx + dz, z: 3 * dz - dx });
    expect(route.sailFar).toEqual({ x: 4 * dx + 2 * dz, z: 4 * dz - 2 * dx });
  });

  it("finds classic dock and mill candidates after edits", () => {
    const dockWorld = createClassicIslandWorld(42);
    const dockCell = findCleanCell(dockWorld, ["bank"], (state, x, z) =>
      touches(state, x, z, "water")
    );
    expect(dockWorld.place(dockCell.x, dockCell.z)).toBe(true);
    const dockState = dockWorld.getState();
    const dockPlan = resolveWorld(dockState);
    expect(
      dockPlan.buildings.find(
        (building) =>
          building.x === dockCell.x && building.z === dockCell.z
      )?.kind
    ).toBe("dock");
    const dockLayout = resolvePlaceWorkSiteLayout(dockState, dockPlan);
    expect(dockLayout.dock?.cell).toEqual(dockCell);
    expect(dockLayout.crane).toBeNull();
    expect(
      resolveProtectedWorkCells(dockState, dockPlan).has(
        coordKey(dockCell.x, dockCell.z)
      )
    ).toBe(true);

    // Removing the dock building clears the derived dock site again.
    expect(dockWorld.erase(dockCell.x, dockCell.z)).toBe(true);
    const removedState = dockWorld.getState();
    const removedPlan = resolveWorld(removedState);
    expect(resolvePlaceWorkSiteLayout(removedState, removedPlan).dock).toBeNull();

    const millWorld = createClassicIslandWorld(42);
    const millCell = findCleanCell(
      millWorld,
      ["meadow", "bank"],
      (state, x, z) => touches(state, x, z, "water")
    );
    expect(millWorld.paintTerrain(millCell.x, millCell.z, "hill")).toBe(true);
    expect(millWorld.place(millCell.x, millCell.z)).toBe(true);
    expect(millWorld.place(millCell.x, millCell.z)).toBe(true);
    const millState = millWorld.getState();
    const millPlan = resolveWorld(millState);
    expect(
      millPlan.buildings.find(
        (building) =>
          building.x === millCell.x && building.z === millCell.z
      )?.kind
    ).toBe("windmill");
    const millLayout = resolvePlaceWorkSiteLayout(millState, millPlan);
    expect(millLayout.mill?.cell).toEqual(millCell);
    expect(
      cellKind(
        millState,
        millLayout.mill!.waterCell.x,
        millLayout.mill!.waterCell.z
      )
    ).toBe("water");
  });
});
