import { describe, expect, it } from "vitest";
import {
  VILLAGE_GRID_SIZE,
  applyVillageCommand,
  bestBuildingRotation,
  buildCommandsForCardPlacement,
  buildingFrontage,
  createStarterVillage,
  createVillageSimState,
  getBuildingAt,
  getTileAt,
  stepVillageSim,
  tileKey,
  type VillageCard,
  type VillageTile,
  type VillageWorld,
} from "../../index";

const meadowTile = (extras: Partial<VillageTile> = {}): VillageTile => ({
  terrain: "meadow",
  elevation: 1,
  hasPath: false,
  hasWall: false,
  foliage: "none",
  ...extras,
});

/** A square meadow with open water beyond it, for placement and facing tests. */
const meadow = (mode: VillageWorld["mode"], paths: [number, number][] = []) => {
  const tiles: Record<string, VillageTile> = {};
  for (let gz = 0; gz < VILLAGE_GRID_SIZE; gz += 1) {
    for (let gx = 0; gx < VILLAGE_GRID_SIZE; gx += 1) {
      const land = gx >= 3 && gx <= 16 && gz >= 3 && gz <= 16;
      tiles[tileKey(gx, gz)] = land
        ? meadowTile()
        : {
            terrain: "water",
            elevation: 0,
            hasPath: false,
            hasWall: false,
            foliage: "none",
          };
    }
  }
  for (const [gx, gz] of paths)
    tiles[tileKey(gx, gz)] = meadowTile({ hasPath: true });
  return {
    version: 1,
    width: VILLAGE_GRID_SIZE,
    height: VILLAGE_GRID_SIZE,
    seed: 7,
    timeOfDay: "day",
    mode,
    tiles,
    buildings: {},
  } satisfies VillageWorld;
};

const cottageCard: VillageCard = {
  id: "test_cottage",
  kind: "cottage",
  charges: 1,
  maxCharges: 1,
  color: "sage",
};

describe("building facing and doorstep approaches", () => {
  it.each([
    { lane: [8, 9] as [number, number], rotation: 0 },
    { lane: [9, 8] as [number, number], rotation: 1 },
    { lane: [8, 7] as [number, number], rotation: 2 },
    { lane: [7, 8] as [number, number], rotation: 3 },
  ])(
    "turns a newly placed cottage toward the lane at $lane",
    ({ lane, rotation }) => {
      const world = meadow("sandbox", [lane]);
      const chosen = bestBuildingRotation(world, "cottage", 8, 8);
      expect(chosen).toBe(rotation);
      const built = applyVillageCommand(world, {
        type: "place_building",
        gx: 8,
        gz: 8,
        kind: "cottage",
        color: "sage",
        rotation: chosen,
      });
      const cottage = getBuildingAt(built, 8, 8)!;
      expect(cottage.rotation).toBe(rotation);
      expect(buildingFrontage(cottage, built.width, built.height)).toEqual({
        gx: lane[0],
        gz: lane[1],
      });
    }
  );

  it("applies place_building literally when rotation is omitted", () => {
    const authored = meadow("sandbox", [[9, 8]]);
    const other = meadow("sandbox", [[7, 8]]);
    const command = {
      type: "place_building" as const,
      gx: 8,
      gz: 8,
      kind: "cottage" as const,
      color: "sage" as const,
    };
    expect(getBuildingAt(applyVillageCommand(authored, command), 8, 8)?.rotation).toBe(0);
    expect(getBuildingAt(applyVillageCommand(other, command), 8, 8)?.rotation).toBe(0);
  });

  it("avoids facing a blocked frontage when another side is open", () => {
    const world = meadow("sandbox", [[10, 8]]);
    world.tiles[tileKey(9, 8)] = meadowTile({ hasWall: true });
    expect(bestBuildingRotation(world, "cottage", 8, 8)).not.toBe(1);
  });

  it("places a building on open meadow without stamping a cobble road", () => {
    const world = meadow("flow", [[10, 8]]);
    const commands = buildCommandsForCardPlacement(world, cottageCard, {
      gx: 8,
      gz: 8,
    });
    const place = commands.find((command) => command.type === "place_building");
    expect(place).toMatchObject({ rotation: 1 });
    expect(commands.some((command) => command.type === "draw_path")).toBe(
      false
    );

    const built = commands.reduce(applyVillageCommand, world);
    expect(getBuildingAt(built, 8, 8)?.rotation).toBe(1);
    expect(getTileAt(built, 9, 8).hasPath).toBe(false);
    expect(getTileAt(built, 10, 8).hasPath).toBe(true);
  });

  it("does not draw a new road when the frontage already meets a lane", () => {
    const world = meadow("flow", [[8, 9]]);
    const commands = buildCommandsForCardPlacement(world, cottageCard, {
      gx: 8,
      gz: 8,
    });
    expect(commands.map((command) => command.type)).toEqual(["place_building"]);
    expect(commands[0]).toMatchObject({ rotation: 0 });
  });
});

describe("home doors", () => {
  it("swings with residents leaving and returning, then closes behind them", () => {
    const world = createStarterVillage("willow_bend");
    const house = Object.values(world.buildings).find(
      (building) => building.kind === "cottage"
    )!;
    let state = createVillageSimState();
    let episodes = 0;
    let open = false;
    let peak = 0;
    let closedAfterOpen = false;
    for (let tick = 0; tick < 500; tick += 1) {
      state = stepVillageSim(state, world, 0.1);
      const angle = state.doors[house.id]?.open ?? 0;
      peak = Math.max(peak, angle);
      if (angle > 0.7 && !open) {
        open = true;
        episodes += 1;
      } else if (angle < 0.05 && open) {
        open = false;
        closedAfterOpen = true;
      }
    }
    expect(peak).toBeGreaterThan(0.8);
    expect(peak).toBeLessThanOrEqual(1.05);
    expect(episodes).toBeGreaterThanOrEqual(2);
    expect(closedAfterOpen).toBe(true);
  });

  it("holds the door swing when simulation time is paused", () => {
    const world = createStarterVillage("willow_bend");
    const house = Object.values(world.buildings).find(
      (building) => building.kind === "cottage"
    )!;
    let state = createVillageSimState();
    for (let tick = 0; tick < 20; tick += 1) {
      state = stepVillageSim(state, world, 0.1);
      if ((state.doors[house.id]?.open ?? 0) > 0.4) break;
    }
    const open = state.doors[house.id]?.open ?? 0;
    expect(open).toBeGreaterThan(0.4);
    const paused = stepVillageSim(state, world, 0);
    expect(paused.doors[house.id]?.open).toBe(open);
  });
});
