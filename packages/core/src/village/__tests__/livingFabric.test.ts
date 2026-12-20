import { describe, expect, it } from "vitest";
import {
  VILLAGE_GRID_SIZE,
  VILLAGE_SCHEMA_VERSION,
  tileKey,
  type VillageBuilding,
  type VillageTile,
  type VillageWorld,
} from "../schema";
import { evaluateLivingFabric } from "../livingFabric";

function makeMeadowWorld(seed = 42): VillageWorld {
  const tiles: Record<string, VillageTile> = {};
  for (let gz = 0; gz < VILLAGE_GRID_SIZE; gz++) {
    for (let gx = 0; gx < VILLAGE_GRID_SIZE; gx++) {
      tiles[tileKey(gx, gz)] = {
        terrain: "meadow",
        elevation: 1,
        hasPath: false,
        hasWall: false,
        foliage: "none",
      };
    }
  }
  return {
    version: VILLAGE_SCHEMA_VERSION,
    width: VILLAGE_GRID_SIZE,
    height: VILLAGE_GRID_SIZE,
    seed,
    timeOfDay: "day",
    mode: "sandbox",
    tiles,
    buildings: {},
  };
}

function addBuilding(
  world: VillageWorld,
  partial: Partial<VillageBuilding> & Pick<VillageBuilding, "id" | "gx" | "gz" | "kind">
): void {
  world.buildings[partial.id] = {
    color: "terracotta",
    floors: 1,
    roofStyle: "gable",
    rotation: 2,
    ...partial,
  };
}

describe("evaluateLivingFabric", () => {
  it("is pure, deterministic, and stable when unrelated tiles change", () => {
    const world = makeMeadowWorld(101);
    addBuilding(world, { id: "c1", gx: 5, gz: 5, kind: "cottage" });
    addBuilding(world, { id: "m1", gx: 6, gz: 5, kind: "market" });

    const first = evaluateLivingFabric(world);
    const second = evaluateLivingFabric(world);
    expect(first).toEqual(second);
    expect(["bakery", "weaver"]).toContain(first.cottageRoles.c1);

    // Mutate a distant unrelated tile
    world.tiles[tileKey(18, 18)]!.hasWall = true;
    const third = evaluateLivingFabric(world);
    expect(third.cottageRoles.c1).toBe(first.cottageRoles.c1);
  });

  it("derives all emergent cottage roles from 1-2 tile neighbors", () => {
    const world = makeMeadowWorld(7);

    // miller_cottage near mill
    addBuilding(world, { id: "c_mill", gx: 2, gz: 2, kind: "cottage" });
    addBuilding(world, { id: "mill_1", gx: 4, gz: 2, kind: "mill" });

    // boathouse near water
    addBuilding(world, { id: "c_boat", gx: 8, gz: 2, kind: "cottage" });
    world.tiles[tileKey(9, 2)]!.terrain = "water";
    world.tiles[tileKey(9, 2)]!.elevation = 0;

    // bakery / weaver near market
    addBuilding(world, { id: "c_mkt", gx: 14, gz: 2, kind: "cottage" });
    addBuilding(world, { id: "mkt_1", gx: 15, gz: 2, kind: "market" });

    // herbalist near flowers
    addBuilding(world, { id: "c_herb", gx: 2, gz: 10, kind: "cottage" });
    world.tiles[tileKey(3, 11)]!.foliage = "flowers";

    // lantern_keeper near tower
    addBuilding(world, { id: "c_lantern", gx: 8, gz: 10, kind: "cottage" });
    addBuilding(world, { id: "tower_1", gx: 9, gz: 10, kind: "tower" });

    // hearth_home with no special neighbors
    addBuilding(world, { id: "c_hearth", gx: 15, gz: 15, kind: "cottage" });

    const plan = evaluateLivingFabric(world);
    expect(plan.cottageRoles.c_mill).toBe("miller_cottage");
    expect(plan.cottageRoles.c_boat).toBe("boathouse");
    expect(["bakery", "weaver"]).toContain(plan.cottageRoles.c_mkt);
    expect(plan.cottageRoles.c_herb).toBe("herbalist");
    expect(plan.cottageRoles.c_lantern).toBe("lantern_keeper");
    expect(plan.cottageRoles.c_hearth).toBe("hearth_home");
  });

  it("detects safety-flavored pocket parks with stone bench and woodpile", () => {
    const world = makeMeadowWorld(12);
    // Create a 2-cell nook at (5,5) and (6,5) enclosed by walls and pines, touching a path
    for (let x = 4; x <= 7; x++) {
      world.tiles[tileKey(x, 4)]!.hasWall = true;
      world.tiles[tileKey(x, 6)]!.hasWall = true;
    }
    world.tiles[tileKey(4, 5)]!.hasWall = true;
    world.tiles[tileKey(7, 5)]!.hasPath = true;
    world.tiles[tileKey(4, 3)]!.foliage = "trees";
    world.tiles[tileKey(5, 3)]!.foliage = "trees";

    const plan = evaluateLivingFabric(world);
    expect(plan.pocketParks).toHaveLength(1);
    const park = plan.pocketParks[0]!;
    expect(park.cells).toEqual([
      { gx: 5, gz: 5 },
      { gx: 6, gz: 5 },
    ]);
    expect(park.stance).toBe("safety");

    const parkProps = plan.props.filter((p) => p.id.startsWith(park.id));
    expect(parkProps.some((p) => p.kind === "bench" && p.variant === "stone_bench")).toBe(true);
    expect(parkProps.some((p) => p.kind === "woodpile")).toBe(true);
    expect(parkProps.some((p) => p.kind === "hedge")).toBe(false);
  });

  it("detects becoming-flavored pocket parks with flower_bed, wooden bench, and hedges leaving an entrance gap", () => {
    const world = makeMeadowWorld(19);
    // Create a 2-cell nook at (5,5) and (6,5) surrounded by paths on N, S, E, W
    // with a market nearby so stance is becoming
    for (let x = 4; x <= 7; x++) {
      world.tiles[tileKey(x, 4)]!.hasPath = true;
      world.tiles[tileKey(x, 6)]!.hasPath = true;
    }
    world.tiles[tileKey(4, 5)]!.hasPath = true;
    world.tiles[tileKey(7, 5)]!.hasPath = true;
    addBuilding(world, { id: "mkt", gx: 5, gz: 3, kind: "market" });

    const plan = evaluateLivingFabric(world);
    const park = plan.pocketParks.find((p) =>
      p.cells.some((c) => c.gx === 5 && c.gz === 5)
    );
    expect(park).toBeDefined();
    expect(park!.stance).toBe("becoming");

    const parkProps = plan.props.filter((p) => p.id.startsWith(park!.id));
    expect(parkProps.some((p) => p.kind === "flower_bed")).toBe(true);
    expect(parkProps.some((p) => p.kind === "bench" && p.variant === "wooden_bench")).toBe(true);

    // 2-cell nook surrounded by paths has 6 path-facing edges; 1 is left open as an entrance gap -> 5 hedges
    const hedges = parkProps.filter((p) => p.kind === "hedge");
    expect(hedges.length).toBe(5);
  });

  it("emits laundry_line between cottages, bunting near market, dock_goods by water, and doorstep props", () => {
    const world = makeMeadowWorld(33);

    // Two cottages separated by 1 path tile -> laundry_line + doorstep props
    addBuilding(world, { id: "c1", gx: 3, gz: 5, kind: "cottage", rotation: 1 });
    addBuilding(world, { id: "c2", gx: 5, gz: 5, kind: "cottage", rotation: 3 });
    world.tiles[tileKey(4, 5)]!.hasPath = true;

    // Cottage and market separated by 1 open tile -> bunting
    addBuilding(world, { id: "c3", gx: 10, gz: 5, kind: "cottage", rotation: 2 });
    addBuilding(world, { id: "m1", gx: 12, gz: 5, kind: "market", rotation: 2 });
    world.tiles[tileKey(12, 6)]!.hasPath = true;

    // Water tile adjacent to a path -> dock_goods
    world.tiles[tileKey(15, 10)]!.terrain = "water";
    world.tiles[tileKey(15, 10)]!.elevation = 0;
    world.tiles[tileKey(15, 11)]!.hasPath = true;

    const plan = evaluateLivingFabric(world);

    const laundry = plan.props.find(
      (p) => p.kind === "laundry_line" && p.gx === 4 && p.gz === 5
    );
    expect(laundry).toBeDefined();
    expect(laundry!.targetGx).toBe(5);
    expect(laundry!.targetGz).toBe(5);

    const bunting = plan.props.find(
      (p) => p.kind === "bunting" && p.gx === 11 && p.gz === 5
    );
    expect(bunting).toBeDefined();

    const dock = plan.props.find(
      (p) => p.kind === "dock_goods" && p.gx === 15 && p.gz === 11
    );
    expect(dock).toBeDefined();
    expect(dock!.dir).toBe(0); // facing North toward water at (15, 10)

    // Cottages c1/c2 already have a laundry line and c3 has bunting, so only
    // the market gets a doorstep prop (at most 1 prop per cottage).
    const doorsteps = plan.props.filter(
      (p) => p.kind === "flower_box" || p.kind === "lantern_post"
    );
    expect(doorsteps).toHaveLength(1);
  });
});
