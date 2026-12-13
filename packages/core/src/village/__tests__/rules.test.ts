import { describe, expect, it } from "vitest";
import {
  VILLAGE_GRID_SIZE,
  VILLAGE_PRESETS,
  VillageWorldSchema,
  elevationToWorldY,
  getBuildingAt,
  getTileAt,
  parseTileKey,
  tileKey,
  type VillageCommand,
  type VillagePresetId,
  type VillageWorld,
} from "../schema";
import {
  VILLAGE_CARDINAL_BITS,
  VILLAGE_PATH_BITS,
  applyVillageCommand,
  createStarterVillage,
  deriveVillageFeatures,
} from "../rules";

const allCells = () => {
  const cells: { gx: number; gz: number }[] = [];
  for (let gz = 0; gz < VILLAGE_GRID_SIZE; gz += 1) {
    for (let gx = 0; gx < VILLAGE_GRID_SIZE; gx += 1) {
      cells.push({ gx, gz });
    }
  }
  return cells;
};

const freshMeadow = (): VillageWorld => {
  let world = createStarterVillage("meadow_island", 1);
  const cells = allCells();
  world = applyVillageCommand(world, {
    type: "paint_terrain",
    cells,
    terrain: "water",
  });
  world = applyVillageCommand(world, { type: "draw_path", cells, erase: true });
  world = applyVillageCommand(world, {
    type: "paint_terrain",
    cells,
    terrain: "meadow",
  });
  return world;
};

const countFoliage = (world: VillageWorld, foliage: "trees" | "flowers") =>
  Object.values(world.tiles).filter((tile) => tile.foliage === foliage).length;

const connected = (
  world: VillageWorld,
  start: { gx: number; gz: number },
  goal: (gx: number, gz: number) => boolean,
  passable: (gx: number, gz: number) => boolean
) => {
  const queue = [start];
  const seen = new Set([tileKey(start.gx, start.gz)]);
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    if (goal(current.gx, current.gz)) return true;
    for (const [dx, dz] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ] as const) {
      const gx = current.gx + dx;
      const gz = current.gz + dz;
      const key = tileKey(gx, gz);
      if (seen.has(key) || !passable(gx, gz)) continue;
      seen.add(key);
      queue.push({ gx, gz });
    }
  }
  return false;
};

describe("createStarterVillage", () => {
  it("defaults to the meadow island and the house seed", () => {
    const world = createStarterVillage();
    expect(world.seed).toBe(42);
    expect(world.version).toBe(1);
    expect(world.width).toBe(VILLAGE_GRID_SIZE);
    expect(world.height).toBe(VILLAGE_GRID_SIZE);
    expect(world.timeOfDay).toBe("day");
    expect(world.mode).toBe("sandbox");
    expect(getTileAt(world, 8, 11)).toMatchObject({
      terrain: "water",
      hasPath: true,
    });
  });

  it("keeps crafted geometry stable while recording the seed", () => {
    const low = createStarterVillage("hilltop_keep", 1);
    const high = createStarterVillage("hilltop_keep", 99);
    expect(low.tiles).toEqual(high.tiles);
    expect(low.buildings).toEqual(high.buildings);
    expect(low.seed).toBe(1);
    expect(high.seed).toBe(99);
  });

  it.each(VILLAGE_PRESETS)(
    "%s is a valid, leafy, playable diorama",
    (preset: VillagePresetId) => {
      const world = createStarterVillage(preset, 7);
      expect(world.seed).toBe(7);
      expect(VillageWorldSchema.parse(world)).toEqual(world);
      expect(countFoliage(world, "trees")).toBeGreaterThanOrEqual(6);
      expect(countFoliage(world, "flowers")).toBeGreaterThanOrEqual(4);

      for (const building of Object.values(world.buildings)) {
        const tile = getTileAt(world, building.gx, building.gz);
        expect(tile.terrain).not.toBe("water");
        expect(tile.foliage).toBe("none");
        expect(tile.hasWall).toBe(false);
      }

      for (const [key, tile] of Object.entries(world.tiles)) {
        if (tile.foliage === "none") continue;
        expect(tile.terrain).not.toBe("water");
        expect(tile.hasPath).toBe(false);
        expect(tile.hasWall).toBe(false);
        const coord = parseTileKey(key);
        expect(coord).not.toBeNull();
        if (!coord) continue;
        expect(getBuildingAt(world, coord.gx, coord.gz)).toBeUndefined();
      }

      const features = deriveVillageFeatures(world);
      for (const bridge of features.bridges) {
        expect(getTileAt(world, bridge.gx, bridge.gz)).toMatchObject({
          terrain: "water",
          hasPath: true,
        });
      }
      for (const gate of features.gates) {
        const tile = getTileAt(world, gate.gx, gate.gz);
        expect(tile.hasPath).toBe(true);
        expect(tile.hasWall).toBe(true);
        expect(tile.terrain).not.toBe("water");
        expect(gate.elevation).toBe(tile.elevation);
      }
      expect(
        features.cliffs.every(
          (cliff) => cliff.fromElevation > cliff.toElevation
        )
      ).toBe(true);
      expect(features.shorelines.length).toBeGreaterThan(0);
      expect(features.lanterns.length).toBeGreaterThan(0);
    }
  );

  it("shapes meadow island around a creek, a hill, a bridge, and a garden gate", () => {
    const world = createStarterVillage("meadow_island");
    expect(getTileAt(world, 0, 0).terrain).toBe("water");
    expect(getTileAt(world, 10, 10)).toMatchObject({
      terrain: "meadow",
      elevation: 1,
    });
    expect(getTileAt(world, 5, 5)).toMatchObject({
      terrain: "hill",
      elevation: 2,
    });
    expect(getTileAt(world, 7, 11).terrain).not.toBe("water");
    expect(getTileAt(world, 9, 11).terrain).not.toBe("water");

    expect(getBuildingAt(world, 5, 11)).toMatchObject({
      kind: "cottage",
      color: "terracotta",
      roofStyle: "gable",
    });
    expect(getBuildingAt(world, 5, 14)).toMatchObject({
      kind: "cottage",
      color: "sage",
    });
    expect(getBuildingAt(world, 13, 9)).toMatchObject({
      kind: "market",
      color: "terracotta",
      roofStyle: "hip",
    });
    expect(getBuildingAt(world, 14, 13)).toMatchObject({
      kind: "mill",
      color: "sage",
      roofStyle: "cone",
      floors: 2,
    });

    const features = deriveVillageFeatures(world);
    expect(features.bridges).toEqual(
      expect.arrayContaining([
        {
          gx: 8,
          gz: 11,
          orientation: "ew",
          deckY: elevationToWorldY(1),
        },
      ])
    );
    expect(features.gates).toEqual(
      expect.arrayContaining([
        { gx: 5, gz: 13, elevation: 1, orientation: "ew" },
      ])
    );
    expect(features.cliffs).toEqual(
      expect.arrayContaining([
        { gx: 5, gz: 7, dir: "s", fromElevation: 2, toElevation: 1 },
      ])
    );
    expect(features.shorelines).toEqual(
      expect.arrayContaining([{ gx: 9, gz: 11, waterMask: 1 | 4 | 8 }])
    );
    expect(features.lanterns).toEqual(
      expect.arrayContaining([
        { gx: 7, gz: 11, y: elevationToWorldY(1), source: "bridge" },
        { gx: 9, gz: 11, y: elevationToWorldY(1), source: "bridge" },
        { gx: 5, gz: 13, y: elevationToWorldY(1), source: "gate" },
        { gx: 10, gz: 11, y: elevationToWorldY(1), source: "plaza" },
      ])
    );

    const pathMask = features.pathMasks[tileKey(6, 11)] ?? 0;
    expect(pathMask & VILLAGE_PATH_BITS.W).toBe(VILLAGE_PATH_BITS.W);
    expect(pathMask & VILLAGE_PATH_BITS.E).toBe(VILLAGE_PATH_BITS.E);

    expect(
      connected(
        world,
        { gx: 8, gz: 11 },
        (gx, gz) => gz <= 2,
        (gx, gz) => getTileAt(world, gx, gz).terrain === "water"
      )
    ).toBe(true);
    expect(
      connected(
        world,
        { gx: 8, gz: 11 },
        (gx, gz) => gz >= 17,
        (gx, gz) => getTileAt(world, gx, gz).terrain === "water"
      )
    ).toBe(true);
    expect(
      connected(
        world,
        { gx: 6, gz: 11 },
        (gx, gz) => gx === 13 && gz === 10,
        (gx, gz) => getTileAt(world, gx, gz).hasPath
      )
    ).toBe(true);
  });

  it("gives twin rivers one bridge between two bank cottages and a market hub", () => {
    const world = createStarterVillage("twin_rivers");
    const features = deriveVillageFeatures(world);
    expect(features.bridges).toEqual([
      {
        gx: 6,
        gz: 10,
        orientation: "ew",
        deckY: elevationToWorldY(1),
      },
    ]);
    expect(features.gates).toEqual([]);
    expect(getBuildingAt(world, 3, 10)).toMatchObject({
      kind: "cottage",
      color: "terracotta",
    });
    expect(getBuildingAt(world, 16, 10)).toMatchObject({
      kind: "cottage",
      color: "sage",
    });
    expect(getBuildingAt(world, 10, 10)).toMatchObject({
      kind: "market",
      color: "terracotta",
    });
    expect(getTileAt(world, 6, 0).terrain).toBe("water");
    expect(getTileAt(world, 6, 19).terrain).toBe("water");
    expect(getTileAt(world, 13, 0).terrain).toBe("water");
    expect(getTileAt(world, 13, 19).terrain).toBe("water");
    expect(getTileAt(world, 10, 10).terrain).not.toBe("water");
    expect(
      features.lanterns.some((lantern) => lantern.source === "bridge")
    ).toBe(true);
    expect(
      features.lanterns.some((lantern) => lantern.source === "plaza")
    ).toBe(true);
  });

  it("opens harbor cove to the south and steps a hillside up to a lighthouse", () => {
    const world = createStarterVillage("harbor_cove");
    expect(getTileAt(world, 10, 18).terrain).toBe("water");
    expect(getTileAt(world, 10, 10).terrain).toBe("water");
    expect(getTileAt(world, 10, 2)).toMatchObject({
      terrain: "hill",
      elevation: 3,
    });
    expect(getTileAt(world, 10, 5)).toMatchObject({
      terrain: "hill",
      elevation: 2,
    });
    expect(getTileAt(world, 10, 8)).toMatchObject({
      terrain: "meadow",
      elevation: 1,
    });
    expect(getTileAt(world, 3, 14)).toMatchObject({
      terrain: "hill",
      elevation: 2,
    });
    expect(getTileAt(world, 16, 14).terrain).not.toBe("water");

    expect(getBuildingAt(world, 5, 5)).toMatchObject({
      kind: "cottage",
      color: "harbor",
    });
    expect(getBuildingAt(world, 14, 5)).toMatchObject({
      kind: "cottage",
      color: "ochre",
    });
    expect(getBuildingAt(world, 6, 8)).toMatchObject({
      kind: "cottage",
      color: "harbor",
    });
    expect(getBuildingAt(world, 9, 9)).toMatchObject({
      kind: "market",
      color: "terracotta",
    });
    expect(getBuildingAt(world, 16, 14)).toMatchObject({
      kind: "tower",
      color: "harbor",
      floors: 3,
      roofStyle: "cone",
    });

    const features = deriveVillageFeatures(world);
    expect(features.bridges).toEqual([]);
    expect(
      features.cliffs.some(
        (cliff) => cliff.fromElevation === 3 && cliff.toElevation === 2
      )
    ).toBe(true);
    expect(
      features.cliffs.some(
        (cliff) => cliff.fromElevation === 2 && cliff.toElevation === 1
      )
    ).toBe(true);
    expect(
      features.lanterns.some((lantern) => lantern.source === "plaza")
    ).toBe(true);
  });

  it("crowns hilltop keep with a curtain, a gatehouse, and valley cottages", () => {
    const world = createStarterVillage("hilltop_keep");
    expect(getTileAt(world, 9, 9)).toMatchObject({
      terrain: "hill",
      elevation: 3,
    });
    expect(getBuildingAt(world, 9, 9)).toMatchObject({
      kind: "tower",
      color: "ochre",
      floors: 3,
      roofStyle: "cone",
    });
    expect(getTileAt(world, 9, 13)).toMatchObject({
      hasPath: true,
      hasWall: true,
      elevation: 2,
    });
    expect(getTileAt(world, 6, 9).hasWall).toBe(true);
    expect(getTileAt(world, 13, 9)).toMatchObject({
      terrain: "hill",
      hasWall: false,
    });
    expect(getTileAt(world, 4, 10).elevation).toBe(1);
    expect(getBuildingAt(world, 4, 10)).toMatchObject({
      kind: "cottage",
      color: "sage",
    });
    expect(getBuildingAt(world, 8, 16)).toMatchObject({
      kind: "cottage",
      color: "terracotta",
    });
    expect(getBuildingAt(world, 15, 8)).toMatchObject({
      kind: "cottage",
      color: "harbor",
    });

    const features = deriveVillageFeatures(world);
    expect(features.bridges).toEqual([]);
    expect(features.gates).toEqual([
      { gx: 9, gz: 13, elevation: 2, orientation: "ew" },
    ]);
    expect(Object.keys(features.wallMasks).length).toBeGreaterThan(8);
    expect(features.lanterns).toEqual(
      expect.arrayContaining([
        { gx: 9, gz: 13, y: elevationToWorldY(2), source: "gate" },
        { gx: 9, gz: 11, y: elevationToWorldY(3), source: "plaza" },
      ])
    );
    expect(
      features.cliffs.some(
        (cliff) => cliff.fromElevation === 3 && cliff.toElevation === 2
      )
    ).toBe(true);
  });
});

describe("applyVillageCommand", () => {
  it("leaves the input world untouched", () => {
    const world = freshMeadow();
    const before = structuredClone(world);
    const tile = world.tiles[tileKey(5, 5)];
    const buildings = world.buildings;
    const next = applyVillageCommand(world, {
      type: "paint_foliage",
      cells: [{ gx: 5, gz: 5 }],
      foliage: "trees",
    });

    expect(world).toEqual(before);
    expect(world.tiles[tileKey(5, 5)]).toBe(tile);
    expect(world.buildings).toBe(buildings);
    expect(next).not.toBe(world);
    expect(next.tiles).not.toBe(world.tiles);
    expect(next.tiles[tileKey(5, 5)]).not.toBe(tile);
    expect(next.buildings).not.toBe(world.buildings);
    expect(getTileAt(next, 5, 5).foliage).toBe("trees");
    expect(getTileAt(world, 5, 5).foliage).toBe("none");
  });

  it("paints land elevations and turns water back into a bridge deck", () => {
    let world = freshMeadow();
    world = applyVillageCommand(world, {
      type: "paint_terrain",
      cells: [{ gx: 4, gz: 4 }],
      terrain: "hill",
    });
    expect(getTileAt(world, 4, 4)).toMatchObject({
      terrain: "hill",
      elevation: 2,
    });

    world = applyVillageCommand(world, {
      type: "paint_terrain",
      cells: [{ gx: 4, gz: 5 }],
      terrain: "meadow",
      elevation: 3,
    });
    expect(getTileAt(world, 4, 5)).toMatchObject({
      terrain: "meadow",
      elevation: 3,
    });

    world = applyVillageCommand(world, {
      type: "paint_terrain",
      cells: [{ gx: 4, gz: 6 }],
      terrain: "meadow",
      elevation: 0,
    });
    expect(getTileAt(world, 4, 6).elevation).toBe(1);

    world = applyVillageCommand(world, {
      type: "paint_foliage",
      cells: [{ gx: 5, gz: 5 }],
      foliage: "trees",
    });
    world = applyVillageCommand(world, {
      type: "draw_wall",
      cells: [{ gx: 5, gz: 5 }],
    });
    world = applyVillageCommand(world, {
      type: "place_building",
      gx: 6,
      gz: 5,
      kind: "cottage",
      color: "sage",
      id: "doomed",
    });
    world = applyVillageCommand(world, {
      type: "draw_path",
      cells: [
        { gx: 5, gz: 5 },
        { gx: 7, gz: 5 },
      ],
    });
    world = applyVillageCommand(world, {
      type: "paint_terrain",
      cells: [
        { gx: 5, gz: 4 },
        { gx: 5, gz: 5 },
        { gx: 5, gz: 6 },
        { gx: 6, gz: 5 },
      ],
      terrain: "water",
      elevation: 3,
    });

    expect(getTileAt(world, 5, 5)).toMatchObject({
      terrain: "water",
      elevation: 0,
      hasPath: true,
      hasWall: false,
      foliage: "none",
    });
    expect(getTileAt(world, 7, 5).hasPath).toBe(true);
    expect(getBuildingAt(world, 6, 5)).toBeUndefined();
    expect(world.buildings.doomed).toBeUndefined();

    const features = deriveVillageFeatures(world);
    expect(features.bridges).toEqual([
      {
        gx: 5,
        gz: 5,
        orientation: "ew",
        deckY: elevationToWorldY(3),
      },
    ]);
  });

  it("draws paths over water and walls, and clears trees while it does", () => {
    let world = freshMeadow();
    world = applyVillageCommand(world, {
      type: "paint_foliage",
      cells: [
        { gx: 4, gz: 5 },
        { gx: 5, gz: 5 },
        { gx: 6, gz: 5 },
      ],
      foliage: "trees",
    });
    world = applyVillageCommand(world, {
      type: "draw_wall",
      cells: [
        { gx: 4, gz: 5 },
        { gx: 5, gz: 5 },
        { gx: 6, gz: 5 },
      ],
    });
    expect(getTileAt(world, 5, 5)).toMatchObject({
      hasWall: true,
      foliage: "none",
    });

    world = applyVillageCommand(world, {
      type: "paint_terrain",
      cells: [
        { gx: 5, gz: 4 },
        { gx: 5, gz: 5 },
        { gx: 5, gz: 6 },
      ],
      terrain: "water",
    });
    world = applyVillageCommand(world, {
      type: "draw_path",
      cells: [
        { gx: 4, gz: 5 },
        { gx: 5, gz: 5 },
        { gx: 6, gz: 5 },
      ],
    });

    expect(getTileAt(world, 5, 5)).toMatchObject({
      terrain: "water",
      hasPath: true,
      hasWall: false,
      foliage: "none",
    });
    expect(getTileAt(world, 4, 5)).toMatchObject({
      hasPath: true,
      hasWall: true,
      foliage: "none",
    });

    const features = deriveVillageFeatures(world);
    expect(features.bridges).toEqual([
      {
        gx: 5,
        gz: 5,
        orientation: "ew",
        deckY: elevationToWorldY(1),
      },
    ]);
    expect(features.gates).toEqual([
      { gx: 4, gz: 5, elevation: 1, orientation: "ns" },
      { gx: 6, gz: 5, elevation: 1, orientation: "ns" },
    ]);

    const erased = applyVillageCommand(world, {
      type: "draw_path",
      cells: [{ gx: 5, gz: 5 }],
      erase: true,
    });
    expect(getTileAt(erased, 5, 5).hasPath).toBe(false);
    expect(deriveVillageFeatures(erased).bridges).toEqual([]);
    expect(getTileAt(world, 5, 5).hasPath).toBe(true);
  });

  it("ignores walls on water and on buildings, and erases walls on open land", () => {
    let world = freshMeadow();
    world = applyVillageCommand(world, {
      type: "paint_terrain",
      cells: [{ gx: 2, gz: 2 }],
      terrain: "water",
    });
    world = applyVillageCommand(world, {
      type: "place_building",
      gx: 3,
      gz: 3,
      kind: "cottage",
      color: "ochre",
    });
    world = applyVillageCommand(world, {
      type: "paint_foliage",
      cells: [{ gx: 4, gz: 4 }],
      foliage: "flowers",
    });
    world = applyVillageCommand(world, {
      type: "draw_wall",
      cells: [
        { gx: 2, gz: 2 },
        { gx: 3, gz: 3 },
        { gx: 4, gz: 4 },
      ],
    });

    expect(getTileAt(world, 2, 2).hasWall).toBe(false);
    expect(getTileAt(world, 3, 3).hasWall).toBe(false);
    expect(getTileAt(world, 4, 4)).toMatchObject({
      hasWall: true,
      foliage: "none",
    });

    const erased = applyVillageCommand(world, {
      type: "draw_wall",
      cells: [{ gx: 4, gz: 4 }],
      erase: true,
    });
    expect(getTileAt(erased, 4, 4).hasWall).toBe(false);
    expect(getTileAt(world, 4, 4).hasWall).toBe(true);
  });

  it("places, replaces, updates, and removes buildings without touching water", () => {
    let world = freshMeadow();
    world = applyVillageCommand(world, {
      type: "paint_terrain",
      cells: [{ gx: 1, gz: 1 }],
      terrain: "water",
    });
    const rejected = applyVillageCommand(world, {
      type: "place_building",
      gx: 1,
      gz: 1,
      kind: "tower",
      color: "harbor",
    });
    expect(rejected.buildings).toEqual({});

    world = applyVillageCommand(world, {
      type: "paint_foliage",
      cells: [{ gx: 2, gz: 2 }],
      foliage: "trees",
    });
    world = applyVillageCommand(world, {
      type: "draw_wall",
      cells: [{ gx: 2, gz: 2 }],
    });
    world = applyVillageCommand(world, {
      type: "place_building",
      gx: 2,
      gz: 2,
      kind: "cottage",
      color: "sage",
    });
    expect(getBuildingAt(world, 2, 2)).toMatchObject({
      id: "b_2_2_0",
      kind: "cottage",
      color: "sage",
      floors: 1,
      roofStyle: "gable",
      rotation: 0,
    });
    expect(getTileAt(world, 2, 2)).toMatchObject({
      foliage: "none",
      hasWall: false,
    });

    world = applyVillageCommand(world, {
      type: "place_building",
      gx: 3,
      gz: 3,
      kind: "tower",
      color: "ochre",
    });
    expect(getBuildingAt(world, 3, 3)?.roofStyle).toBe("cone");
    expect(getBuildingAt(world, 3, 3)?.id).toBe("b_3_3_1");

    world = applyVillageCommand(world, {
      type: "place_building",
      gx: 4,
      gz: 4,
      kind: "market",
      color: "terracotta",
    });
    expect(getBuildingAt(world, 4, 4)?.roofStyle).toBe("hip");

    world = applyVillageCommand(world, {
      type: "place_building",
      gx: 5,
      gz: 5,
      kind: "mill",
      color: "sage",
    });
    expect(getBuildingAt(world, 5, 5)?.roofStyle).toBe("cone");

    world = applyVillageCommand(world, {
      type: "place_building",
      id: "custom",
      gx: 2,
      gz: 2,
      kind: "market",
      color: "harbor",
      floors: 2,
      roofStyle: "gable",
      rotation: 2,
    });
    expect(getBuildingAt(world, 2, 2)).toMatchObject({
      id: "custom",
      kind: "market",
      floors: 2,
      roofStyle: "gable",
      rotation: 2,
    });
    expect(
      Object.values(world.buildings).filter(
        (building) => building.gx === 2 && building.gz === 2
      )
    ).toHaveLength(1);
    expect(world.buildings.b_2_2_0).toBeUndefined();

    world = applyVillageCommand(world, {
      type: "update_building",
      id: "custom",
      color: "ochre",
      floors: 3,
    });
    expect(getBuildingAt(world, 2, 2)).toMatchObject({
      kind: "market",
      color: "ochre",
      floors: 3,
      roofStyle: "gable",
    });

    const missing = applyVillageCommand(world, {
      type: "update_building",
      id: "missing",
      kind: "tower",
    });
    expect(missing.buildings).toEqual(world.buildings);
    expect(missing.buildings).not.toBe(world.buildings);

    world = applyVillageCommand(world, {
      type: "remove_building",
      id: "custom",
    });
    expect(getBuildingAt(world, 2, 2)).toBeUndefined();
    expect(world.buildings.custom).toBeUndefined();
    const stillThere = applyVillageCommand(world, {
      type: "remove_building",
      id: "custom",
    });
    expect(stillThere.buildings).toEqual(world.buildings);
  });

  it("plants flowers only on open land and lets a clear wipe trees", () => {
    let world = freshMeadow();
    world = applyVillageCommand(world, {
      type: "paint_terrain",
      cells: [{ gx: 8, gz: 8 }],
      terrain: "water",
    });
    world = applyVillageCommand(world, {
      type: "draw_path",
      cells: [{ gx: 2, gz: 2 }],
    });
    world = applyVillageCommand(world, {
      type: "draw_wall",
      cells: [{ gx: 3, gz: 3 }],
    });
    world = applyVillageCommand(world, {
      type: "place_building",
      gx: 4,
      gz: 4,
      kind: "cottage",
      color: "terracotta",
      id: "door",
    });
    world = applyVillageCommand(world, {
      type: "paint_foliage",
      cells: [
        { gx: 8, gz: 8 },
        { gx: 2, gz: 2 },
        { gx: 3, gz: 3 },
        { gx: 4, gz: 4 },
        { gx: 5, gz: 5 },
      ],
      foliage: "flowers",
    });

    expect(getTileAt(world, 8, 8).foliage).toBe("none");
    expect(getTileAt(world, 2, 2).foliage).toBe("none");
    expect(getTileAt(world, 3, 3).foliage).toBe("none");
    expect(getTileAt(world, 4, 4).foliage).toBe("none");
    expect(getTileAt(world, 5, 5).foliage).toBe("flowers");

    world = applyVillageCommand(world, {
      type: "paint_foliage",
      cells: [{ gx: 5, gz: 5 }],
      foliage: "none",
    });
    expect(getTileAt(world, 5, 5).foliage).toBe("none");
  });

  it("sets the clock, the mode, and reloads a preset with the same seed", () => {
    const world = createStarterVillage("meadow_island", 11);
    const dusk = applyVillageCommand(world, {
      type: "set_time_of_day",
      timeOfDay: "dusk",
    });
    expect(dusk.timeOfDay).toBe("dusk");
    expect(world.timeOfDay).toBe("day");
    expect(dusk.tiles).not.toBe(world.tiles);

    const flow = applyVillageCommand(dusk, { type: "set_mode", mode: "flow" });
    expect(flow.mode).toBe("flow");
    expect(flow.timeOfDay).toBe("dusk");

    const harbor = applyVillageCommand(flow, {
      type: "load_preset",
      preset: "harbor_cove",
    });
    expect(harbor.seed).toBe(11);
    expect(harbor.timeOfDay).toBe("day");
    expect(harbor.mode).toBe("sandbox");
    expect(getBuildingAt(harbor, 16, 14)?.kind).toBe("tower");
    expect(getBuildingAt(world, 5, 11)?.kind).toBe("cottage");
    expect(world.buildings).not.toBe(harbor.buildings);
  });
});

describe("deriveVillageFeatures", () => {
  const applyAll = (world: VillageWorld, commands: VillageCommand[]) =>
    commands.reduce(
      (current, command) => applyVillageCommand(current, command),
      world
    );

  it("derives an east-west bridge from Path × Water and lights the banks", () => {
    const world = applyAll(freshMeadow(), [
      {
        type: "paint_terrain",
        cells: [
          { gx: 5, gz: 4 },
          { gx: 5, gz: 5 },
          { gx: 5, gz: 6 },
        ],
        terrain: "water",
      },
      {
        type: "paint_terrain",
        cells: [{ gx: 4, gz: 5 }],
        terrain: "hill",
        elevation: 3,
      },
      {
        type: "draw_path",
        cells: [
          { gx: 4, gz: 5 },
          { gx: 5, gz: 5 },
          { gx: 6, gz: 5 },
        ],
      },
    ]);

    const features = deriveVillageFeatures(world);
    expect(features.bridges).toEqual([
      {
        gx: 5,
        gz: 5,
        orientation: "ew",
        deckY: elevationToWorldY(3),
      },
    ]);
    expect(features.lanterns).toEqual([
      { gx: 4, gz: 5, y: elevationToWorldY(3), source: "bridge" },
      { gx: 6, gz: 5, y: elevationToWorldY(1), source: "bridge" },
    ]);
  });

  it("falls back to a meadow deck when a path sits in open water", () => {
    const cells: { gx: number; gz: number }[] = [];
    for (let gz = 4; gz <= 6; gz += 1) {
      for (let gx = 4; gx <= 6; gx += 1) cells.push({ gx, gz });
    }
    const world = applyAll(freshMeadow(), [
      { type: "paint_terrain", cells, terrain: "water" },
      {
        type: "paint_terrain",
        cells: [{ gx: 3, gz: 3 }],
        terrain: "hill",
        elevation: 3,
      },
      { type: "draw_path", cells: [{ gx: 5, gz: 5 }] },
    ]);

    expect(deriveVillageFeatures(world).bridges).toEqual([
      {
        gx: 5,
        gz: 5,
        orientation: "ns",
        deckY: elevationToWorldY(1),
      },
    ]);
  });

  it("orients a bridge across a curving brook bend along its connected paths and banks", () => {
    // Diagonal brook bend: water at (5,4), (5,5), (4,6); land on E (6,5), W (4,5), and S (5,6)
    const world = applyAll(freshMeadow(), [
      {
        type: "paint_terrain",
        cells: [
          { gx: 5, gz: 4 },
          { gx: 5, gz: 5 },
          { gx: 4, gz: 6 },
        ],
        terrain: "water",
      },
      {
        type: "draw_path",
        cells: [
          { gx: 4, gz: 5 },
          { gx: 5, gz: 5 },
          { gx: 6, gz: 5 },
        ],
      },
    ]);

    expect(deriveVillageFeatures(world).bridges).toEqual([
      {
        gx: 5,
        gz: 5,
        orientation: "ew",
        deckY: elevationToWorldY(1),
      },
    ]);
  });

  it("derives a gate from Path × Wall, perpendicular when the wall is a single post", () => {
    const walled = applyAll(freshMeadow(), [
      {
        type: "draw_wall",
        cells: [
          { gx: 4, gz: 5 },
          { gx: 5, gz: 5 },
          { gx: 6, gz: 5 },
        ],
      },
      {
        type: "draw_path",
        cells: [
          { gx: 5, gz: 4 },
          { gx: 5, gz: 5 },
          { gx: 5, gz: 6 },
        ],
      },
    ]);
    expect(deriveVillageFeatures(walled).gates).toEqual([
      { gx: 5, gz: 5, elevation: 1, orientation: "ew" },
    ]);
    expect(deriveVillageFeatures(walled).lanterns).toEqual([
      { gx: 5, gz: 5, y: elevationToWorldY(1), source: "gate" },
    ]);

    const postOnEastWestPath = applyAll(freshMeadow(), [
      { type: "draw_wall", cells: [{ gx: 5, gz: 5 }] },
      {
        type: "draw_path",
        cells: [
          { gx: 4, gz: 5 },
          { gx: 5, gz: 5 },
          { gx: 6, gz: 5 },
        ],
      },
    ]);
    expect(
      deriveVillageFeatures(postOnEastWestPath).gates[0]?.orientation
    ).toBe("ns");

    const postOnNorthSouthPath = applyAll(freshMeadow(), [
      { type: "draw_wall", cells: [{ gx: 5, gz: 5 }] },
      {
        type: "draw_path",
        cells: [
          { gx: 5, gz: 4 },
          { gx: 5, gz: 5 },
          { gx: 5, gz: 6 },
        ],
      },
    ]);
    expect(
      deriveVillageFeatures(postOnNorthSouthPath).gates[0]?.orientation
    ).toBe("ew");
  });

  it("builds path masks from neighboring paths and cottage doors", () => {
    const world = applyAll(freshMeadow(), [
      {
        type: "draw_path",
        cells: [
          { gx: 5, gz: 5 },
          { gx: 5, gz: 4 },
          { gx: 6, gz: 5 },
          { gx: 6, gz: 4 },
        ],
      },
      {
        type: "place_building",
        gx: 5,
        gz: 6,
        kind: "cottage",
        color: "sage",
        id: "door",
      },
      {
        type: "place_building",
        gx: 4,
        gz: 3,
        kind: "cottage",
        color: "ochre",
        id: "diagonal",
      },
    ]);

    const features = deriveVillageFeatures(world);
    expect(features.pathMasks[tileKey(5, 5)]).toBe(
      VILLAGE_PATH_BITS.N |
        VILLAGE_PATH_BITS.E |
        VILLAGE_PATH_BITS.S |
        VILLAGE_PATH_BITS.NE
    );
    const northMask = features.pathMasks[tileKey(5, 4)] ?? 0;
    expect(northMask & VILLAGE_PATH_BITS.NW).toBe(0);
    expect(northMask & VILLAGE_PATH_BITS.W).toBe(0);
    expect(features.pathMasks[tileKey(6, 6)]).toBeUndefined();
  });

  it("builds 4-bit wall masks along cardinal stonework", () => {
    const world = applyAll(freshMeadow(), [
      {
        type: "draw_wall",
        cells: [
          { gx: 5, gz: 5 },
          { gx: 5, gz: 4 },
          { gx: 6, gz: 5 },
        ],
      },
    ]);
    const features = deriveVillageFeatures(world);
    expect(features.wallMasks[tileKey(5, 5)]).toBe(
      VILLAGE_CARDINAL_BITS.N | VILLAGE_CARDINAL_BITS.E
    );
    expect(features.wallMasks[tileKey(5, 4)]).toBe(VILLAGE_CARDINAL_BITS.S);
    expect(features.wallMasks[tileKey(6, 5)]).toBe(VILLAGE_CARDINAL_BITS.W);
  });

  it("derives terrace cliffs and shoreline masks", () => {
    const world = applyAll(freshMeadow(), [
      {
        type: "paint_terrain",
        cells: [{ gx: 5, gz: 5 }],
        terrain: "hill",
        elevation: 3,
      },
      {
        type: "paint_terrain",
        cells: [{ gx: 6, gz: 5 }],
        terrain: "water",
      },
    ]);
    const features = deriveVillageFeatures(world);

    expect(features.cliffs).toEqual(
      expect.arrayContaining([
        { gx: 5, gz: 5, dir: "n", fromElevation: 3, toElevation: 1 },
        { gx: 5, gz: 5, dir: "e", fromElevation: 3, toElevation: 0 },
        { gx: 5, gz: 5, dir: "s", fromElevation: 3, toElevation: 1 },
        { gx: 5, gz: 5, dir: "w", fromElevation: 3, toElevation: 1 },
      ])
    );
    expect(
      features.cliffs.find((cliff) => cliff.gx === 4 && cliff.gz === 5)
    ).toBeUndefined();
    expect(features.shorelines).toEqual(
      expect.arrayContaining([
        { gx: 6, gz: 4, waterMask: VILLAGE_CARDINAL_BITS.S },
        { gx: 5, gz: 5, waterMask: VILLAGE_CARDINAL_BITS.E },
        { gx: 6, gz: 6, waterMask: VILLAGE_CARDINAL_BITS.N },
        { gx: 7, gz: 5, waterMask: VILLAGE_CARDINAL_BITS.W },
      ])
    );
  });

  it("prefers bridge lanterns, then gates, then path plazas", () => {
    const bridgedPlaza = applyAll(freshMeadow(), [
      {
        type: "paint_terrain",
        cells: [
          { gx: 5, gz: 4 },
          { gx: 5, gz: 5 },
          { gx: 5, gz: 6 },
        ],
        terrain: "water",
      },
      {
        type: "draw_path",
        cells: [
          { gx: 4, gz: 4 },
          { gx: 4, gz: 5 },
          { gx: 4, gz: 6 },
          { gx: 5, gz: 5 },
          { gx: 6, gz: 5 },
        ],
      },
    ]);
    expect(
      deriveVillageFeatures(bridgedPlaza).lanterns.find(
        (lantern) => lantern.gx === 4 && lantern.gz === 5
      )
    ).toEqual({ gx: 4, gz: 5, y: elevationToWorldY(1), source: "bridge" });

    const gatedPlaza = applyAll(freshMeadow(), [
      {
        type: "draw_wall",
        cells: [
          { gx: 4, gz: 5 },
          { gx: 5, gz: 5 },
          { gx: 6, gz: 5 },
        ],
      },
      {
        type: "draw_path",
        cells: [
          { gx: 5, gz: 4 },
          { gx: 5, gz: 5 },
          { gx: 5, gz: 6 },
          { gx: 6, gz: 5 },
        ],
      },
    ]);
    expect(
      deriveVillageFeatures(gatedPlaza).lanterns.find(
        (lantern) => lantern.gx === 5 && lantern.gz === 5
      )
    ).toEqual({ gx: 5, gz: 5, y: elevationToWorldY(1), source: "gate" });

    const plaza = applyAll(freshMeadow(), [
      {
        type: "draw_path",
        cells: [
          { gx: 5, gz: 5 },
          { gx: 5, gz: 4 },
          { gx: 6, gz: 5 },
          { gx: 5, gz: 6 },
        ],
      },
    ]);
    const features = deriveVillageFeatures(plaza);
    expect(features.lanterns).toEqual([
      { gx: 5, gz: 5, y: elevationToWorldY(1), source: "plaza" },
    ]);
    expect(features.bridges).toEqual([]);
    expect(features.gates).toEqual([]);
  });

  it("does not mutate the world it reads", () => {
    const world = createStarterVillage("meadow_island", 3);
    const before = structuredClone(world);
    deriveVillageFeatures(world);
    expect(world).toEqual(before);
  });
});
