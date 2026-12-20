import { describe, expect, it } from "vitest";
import {
  HIGH_WATER_CRISP_MAX,
  HIGH_WATER_DEFAULT_TIDE,
  HIGH_WATER_EXPOSED_MIN,
  evaluateHighWater,
  getTileAt,
  tileKey,
  type VillageBuilding,
  type VillageColorId,
  type VillageTile,
  type VillageWorld,
} from "../../index";

const SIZE = 12;

const tile = (overrides: Partial<VillageTile> = {}): VillageTile => ({
  terrain: "meadow",
  elevation: 1,
  hasPath: false,
  hasWall: false,
  foliage: "none",
  ...overrides,
});

const building = (
  id: string,
  gx: number,
  gz: number,
  kind: VillageBuilding["kind"],
  color: VillageColorId = "terracotta"
): VillageBuilding => ({
  id,
  gx,
  gz,
  kind,
  color,
  floors: 1,
  roofStyle: "gable",
  rotation: 0,
});

const meadowWorld = (
  buildings: Record<string, VillageBuilding> = {},
  options: {
    water?: Array<[number, number]>;
    walls?: Array<[number, number]>;
    rises?: Array<[number, number]>;
    paths?: Array<[number, number]>;
    trees?: Array<[number, number]>;
  } = {}
): VillageWorld => {
  const tiles: Record<string, VillageTile> = {};
  for (let gz = 0; gz < SIZE; gz += 1) {
    for (let gx = 0; gx < SIZE; gx += 1) {
      tiles[tileKey(gx, gz)] = tile();
    }
  }
  for (const [gx, gz] of options.water ?? []) {
    tiles[tileKey(gx, gz)] = tile({ terrain: "water", elevation: 0 });
  }
  for (const [gx, gz] of options.walls ?? []) {
    tiles[tileKey(gx, gz)] = tile({ hasWall: true });
  }
  for (const [gx, gz] of options.rises ?? []) {
    tiles[tileKey(gx, gz)] = tile({ terrain: "hill", elevation: 2 });
  }
  for (const [gx, gz] of options.paths ?? []) {
    const key = tileKey(gx, gz);
    tiles[key] = { ...(tiles[key] ?? tile()), hasPath: true, foliage: "none" };
  }
  for (const [gx, gz] of options.trees ?? []) {
    tiles[tileKey(gx, gz)] = tile({ foliage: "trees" });
  }
  return {
    version: 1,
    width: SIZE,
    height: SIZE,
    seed: 23,
    timeOfDay: "day",
    mode: "flow",
    tiles,
    buildings,
  };
};

const verticalBrook = (gx: number): Array<[number, number]> =>
  Array.from({ length: SIZE }, (_, gz) => [gx, gz] as [number, number]);

describe("high water color bleed", () => {
  it("returns a bounded, deterministic reading for the default tide", () => {
    const world = meadowWorld(
      { town_center: building("town_center", 3, 5, "town_center") },
      { water: verticalBrook(6) }
    );
    const before = JSON.stringify(world);
    const first = evaluateHighWater(world);
    const second = evaluateHighWater(world);

    expect(first).toEqual(second);
    expect(JSON.stringify(world)).toBe(before);
    expect(first.tideLevel).toBe(HIGH_WATER_DEFAULT_TIDE);
    expect(first.maxBleed).toBeGreaterThanOrEqual(0);
    expect(first.maxBleed).toBeLessThanOrEqual(1);
    for (const [key, value] of Object.entries(first.wetBleed)) {
      expect(first.tiles[key]?.wetBleed).toBe(value);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
    expect(Object.keys(first.tiles).sort()).toEqual(
      Object.keys(first.wetBleed).sort()
    );
  });

  it("gives low-bank tiles adjacent to the brook a high wetBleed and lets it fade inland", () => {
    const world = meadowWorld({}, { water: verticalBrook(6) });
    const reading = evaluateHighWater(world, 0.5);

    const bankKey = tileKey(7, 5);
    const inlandKey = tileKey(9, 5);
    const bank = reading.tiles[bankKey]!;
    const inland = reading.tiles[inlandKey]!;

    expect(bank.lowBank).toBe(true);
    expect(bank.wetBleed).toBeGreaterThanOrEqual(HIGH_WATER_EXPOSED_MIN);
    expect(bank.exposed).toBe(true);
    expect(inland.wetBleed).toBeLessThan(bank.wetBleed);
    expect(
      reading.exposedTiles.some(
        (entry) => entry.key === bankKey && entry.gx === 7 && entry.gz === 5
      )
    ).toBe(true);
    expect(reading.maxBleed).toBeGreaterThanOrEqual(bank.wetBleed);
    // Plain brook water itself is the source, not a bleed target.
    expect(reading.tiles[tileKey(6, 5)]).toBeUndefined();
  });

  it("rises with the tide and stays dry on an unwatered meadow", () => {
    const brook = meadowWorld({}, { water: verticalBrook(6) });
    const lowTide = evaluateHighWater(brook, 0);
    const highTide = evaluateHighWater(brook, 1);
    expect(highTide.maxBleed).toBeGreaterThan(lowTide.maxBleed);
    expect(highTide.tiles[tileKey(7, 5)]!.wetBleed).toBeGreaterThan(
      lowTide.tiles[tileKey(7, 5)]!.wetBleed
    );
    expect(evaluateHighWater(brook, -2).tideLevel).toBe(0);
    expect(evaluateHighWater(brook, 4).tideLevel).toBe(1);
    expect(evaluateHighWater(brook, Number.NaN).tideLevel).toBe(
      HIGH_WATER_DEFAULT_TIDE
    );

    const dry = meadowWorld();
    const dryReading = evaluateHighWater(dry, 1);
    expect(dryReading.maxBleed).toBe(0);
    expect(dryReading.exposedTiles).toEqual([]);
    expect(dryReading.floodedCrossings).toEqual([]);
  });

  it("leaves high-ground Rise tiles crisp even beside the brook", () => {
    const world = meadowWorld({}, {
      water: verticalBrook(6),
      rises: [[7, 5]],
    });
    const reading = evaluateHighWater(world, 0.8);
    const rise = reading.tiles[tileKey(7, 5)]!;
    expect(rise.rise).toBe(true);
    expect(rise.wetBleed).toBe(0);
    expect(rise.crisp).toBe(true);
    expect(rise.exposed).toBe(false);
    expect(reading.exposedTiles.some((entry) => entry.key === tileKey(7, 5))).toBe(
      false
    );
  });

  it("keeps a low-bank cottage doorstep crisp with a wall or a Rise", () => {
    const base = meadowWorld(
      {
        town_center: building("town_center", 2, 5, "town_center"),
        low_cottage: building("low_cottage", 8, 5, "cottage"),
      },
      { water: verticalBrook(6) }
    );
    const exposed = evaluateHighWater(base, 0.6);
    const exposedStep = exposed.tiles[tileKey(8, 5)]!;
    expect(exposedStep.wetBleed).toBeGreaterThan(HIGH_WATER_CRISP_MAX);
    expect(
      exposed.shelteredDoorsteps.some(
        (entry) => entry.buildingId === "low_cottage"
      )
    ).toBe(false);

    // Take B1: a wall on the soft bank between the brook and the doorstep.
    const walled = meadowWorld(
      {
        town_center: building("town_center", 2, 5, "town_center"),
        low_cottage: building("low_cottage", 8, 5, "cottage"),
      },
      { water: verticalBrook(6), walls: [[7, 5]] }
    );
    const wallReading = evaluateHighWater(walled, 0.6);
    expect(wallReading.tiles[tileKey(7, 5)]!.wall).toBe(true);
    expect(wallReading.tiles[tileKey(7, 5)]!.wetBleed).toBe(0);
    const walledStep = wallReading.tiles[tileKey(8, 5)]!;
    expect(walledStep.wetBleed).toBeLessThanOrEqual(HIGH_WATER_CRISP_MAX);
    expect(walledStep.crisp).toBe(true);
    expect(
      wallReading.shelteredDoorsteps.some(
        (entry) => entry.buildingId === "low_cottage"
      )
    ).toBe(true);

    // Take B2: raising the doorstep itself to a Rise keeps it dry and crisp.
    const raised = meadowWorld(
      {
        town_center: building("town_center", 2, 10, "town_center"),
        low_cottage: building("low_cottage", 7, 5, "cottage"),
      },
      { water: verticalBrook(6), rises: [[7, 5]] }
    );
    const riseReading = evaluateHighWater(raised, 0.6);
    const riseStep = riseReading.tiles[tileKey(7, 5)]!;
    expect(riseStep.rise).toBe(true);
    expect(riseStep.wetBleed).toBe(0);
    expect(riseStep.crisp).toBe(true);
    expect(
      riseReading.shelteredDoorsteps.some(
        (entry) => entry.buildingId === "low_cottage"
      )
    ).toBe(true);
  });

  it("lets the stone hall and its lee shelter keep a doorstep crisp", () => {
    const world = meadowWorld(
      {
        town_center: building("town_center", 4, 5, "town_center"),
        lee_cottage: building("lee_cottage", 5, 4, "cottage"),
      },
      { water: verticalBrook(6) }
    );
    const reading = evaluateHighWater(world, 0.7);
    const hall = reading.tiles[tileKey(4, 5)]!;
    const lee = reading.tiles[tileKey(5, 4)]!;
    expect(hall.stoneTrace).toBe(true);
    expect(hall.wetBleed).toBeLessThanOrEqual(HIGH_WATER_CRISP_MAX);
    expect(lee.hallLee).toBe(true);
    expect(lee.lowBank).toBe(true);
    expect(lee.wetBleed).toBeLessThanOrEqual(HIGH_WATER_CRISP_MAX);
    expect(lee.crisp).toBe(true);
    expect(
      reading.shelteredDoorsteps.some(
        (entry) => entry.buildingId === "lee_cottage"
      )
    ).toBe(true);

    // Without the hall's lee, the same low bank takes the damp bleed.
    const open = meadowWorld(
      {
        lee_cottage: building("lee_cottage", 5, 4, "cottage"),
      },
      { water: verticalBrook(6) }
    );
    const openReading = evaluateHighWater(open, 0.7);
    expect(openReading.tiles[tileKey(5, 4)]!.wetBleed).toBeGreaterThan(
      lee.wetBleed
    );
    expect(
      openReading.shelteredDoorsteps.some(
        (entry) => entry.buildingId === "lee_cottage"
      )
    ).toBe(false);
  });

  it("floods an unguarded bridge crossing and guards it with stone or Rise abutments", () => {
    const unguarded = meadowWorld(
      {},
      { water: verticalBrook(6), paths: [[6, 5]] }
    );
    const unguardedReading = evaluateHighWater(unguarded, 0.6);
    const bridgeKey = tileKey(6, 5);
    const bridge = unguardedReading.tiles[bridgeKey]!;
    expect(bridge.crossing).toBe(true);
    expect(bridge.wetBleed).toBeGreaterThanOrEqual(HIGH_WATER_EXPOSED_MIN);
    expect(
      unguardedReading.floodedCrossings.some((entry) => entry.key === bridgeKey)
    ).toBe(true);

    const guarded = meadowWorld(
      {},
      {
        water: verticalBrook(6),
        paths: [[6, 5]],
        walls: [[5, 5], [7, 5]],
      }
    );
    const guardedReading = evaluateHighWater(guarded, 0.6);
    const guardedBridge = guardedReading.tiles[bridgeKey]!;
    expect(guardedBridge.crossing).toBe(true);
    expect(guardedBridge.wetBleed).toBeLessThan(HIGH_WATER_EXPOSED_MIN);
    expect(
      guardedReading.floodedCrossings.some((entry) => entry.key === bridgeKey)
    ).toBe(false);

    const riseGuarded = meadowWorld(
      {},
      {
        water: verticalBrook(6),
        paths: [[6, 5]],
        rises: [[5, 5], [7, 5]],
      }
    );
    const riseReading = evaluateHighWater(riseGuarded, 0.6);
    expect(riseReading.tiles[bridgeKey]!.wetBleed).toBeLessThan(
      HIGH_WATER_EXPOSED_MIN
    );
    expect(riseReading.floodedCrossings).toEqual([]);
  });

  it("keeps walls, paths, and trees deterministic under repeated readings", () => {
    const world = meadowWorld(
      { town_center: building("town_center", 3, 5, "town_center") },
      {
        water: verticalBrook(6),
        walls: [[7, 5]],
        paths: [[5, 5]],
        trees: [[8, 4]],
      }
    );
    const first = evaluateHighWater(world, 0.75);
    for (let i = 0; i < 4; i += 1) {
      expect(evaluateHighWater(world, 0.75)).toEqual(first);
    }
    expect(getTileAt(world, 6, 5).terrain).toBe("water");
    const plain = evaluateHighWater(
      meadowWorld(
        { town_center: building("town_center", 3, 5, "town_center") },
        { water: verticalBrook(6), walls: [[7, 5]], paths: [[5, 5]] }
      ),
      0.75
    );
    expect(first.tiles[tileKey(8, 4)]!.wetBleed).toBeLessThan(
      plain.tiles[tileKey(8, 4)]!.wetBleed
    );
    expect(first.tiles[tileKey(5, 5)]!.wetBleed).toBeLessThan(
      first.tiles[tileKey(5, 4)]!.wetBleed
    );
  });
});
