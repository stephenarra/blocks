import { describe, expect, it } from "vitest";
import {
  THREAT_SPEED_SCALE,
  TOWER_BASE_RANGE,
  TOWER_HIGH_GROUND_RANGE_BONUS,
  TOWER_LV2_RANGE,
  WALL_MAX_HP,
  createVillageCombatState,
  getThreatKindHint,
  getThreatKindLabel,
  planWaveBuoys,
  stepVillageCombat,
  syncVillageCombatState,
  type PastoralThreatKind,
  type VillageCombatState,
  type VillageRaider,
  type VillageThreatBuoy,
} from "../../index";
import {
  elevationToWorldY,
  getTileAt,
  gridToWorldXZ,
  tileKey,
  type VillageBuilding,
  type VillageColorId,
  type VillageMode,
  type VillageTile,
  type VillageTimeOfDay,
  type VillageWorld,
} from "../schema";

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
  color: VillageColorId = "terracotta",
  floors: VillageBuilding["floors"] = 1
): VillageBuilding => ({
  id,
  gx,
  gz,
  kind,
  color,
  floors,
  roofStyle: "gable",
  rotation: 0,
});

const makeWorld = ({
  mode = "flow",
  tiles = {},
  buildings = {},
  seed = 11,
  timeOfDay = "day",
}: {
  mode?: VillageMode;
  tiles?: Record<string, VillageTile>;
  buildings?: Record<string, VillageBuilding>;
  seed?: number;
  timeOfDay?: VillageTimeOfDay;
} = {}): VillageWorld => ({
  version: 1,
  width: 20,
  height: 20,
  seed,
  timeOfDay,
  mode,
  tiles,
  buildings,
});

const fillMeadow = (): Record<string, VillageTile> => {
  const tiles: Record<string, VillageTile> = {};
  for (let gz = 0; gz < 20; gz += 1) {
    for (let gx = 0; gx < 20; gx += 1) {
      tiles[tileKey(gx, gz)] = tile();
    }
  }
  return tiles;
};

/** Meadow block at gx/gz 6..13. The ring around it is implicit water. */
const islandTiles = (): Record<string, VillageTile> => {
  const tiles: Record<string, VillageTile> = {};
  for (let gz = 6; gz <= 13; gz += 1) {
    for (let gx = 6; gx <= 13; gx += 1) {
      tiles[tileKey(gx, gz)] = tile();
    }
  }
  return tiles;
};

const raiderAt = (
  id: string,
  gx: number,
  gz: number,
  world: VillageWorld,
  extras: Partial<VillageRaider> = {}
): VillageRaider => {
  const [worldX, worldZ] = gridToWorldXZ(gx, gz, world.width, world.height);
  return {
    id,
    gx,
    gz,
    worldX,
    worldY: elevationToWorldY(getTileAt(world, gx, gz).elevation),
    worldZ,
    hp: 2,
    maxHp: 2,
    speed: 0.66,
    targetId: null,
    heading: 0,
    bobPhase: 0,
    attackCooldown: 0,
    ...extras,
  };
};

const baseSpeed = (wave: number): number => 0.62 + Math.min(0.25, wave * 0.04);

/** Keeps an empty shoreline from planning a fresh wave mid-step. */
const holdBuoy = (): VillageThreatBuoy => ({
  id: "hold",
  gx: 0,
  gz: 0,
  wave: 1,
  raiderCount: 0,
  landGx: 1,
  landGz: 0,
  spawnedCount: 0,
  nextSpawnIn: 30,
  boatProgress: 0,
  threatKind: "mist",
});

const armed = (
  world: VillageWorld,
  raiders: VillageRaider[]
): VillageCombatState => ({
  ...createVillageCombatState(),
  wasDusk: true,
  raiders,
  buoys: [holdBuoy()],
});

describe("pastoral threat labels", () => {
  it("names each archetype and a short counter hint", () => {
    expect(getThreatKindLabel("mist")).toBe("Twilight Mist");
    expect(getThreatKindLabel("bramble")).toBe("Bramble-Tumble");
    expect(getThreatKindLabel("crows")).toBe("Crow Flock");
    expect(getThreatKindLabel("surge")).toBe("River Surge");
    expect(getThreatKindHint("mist")).toBe(
      "Crosses open meadow · Stopped by cliffs and walls"
    );
    expect(getThreatKindHint("bramble")).toBe(
      "Chews through walls · Cannot climb cliffs"
    );
    expect(getThreatKindHint("crows")).toBe("Flies over walls · Targets mills");
    expect(getThreatKindHint("surge")).toBe("Rushes river · Watch riverbanks");
    expect(THREAT_SPEED_SCALE).toEqual({
      mist: 1,
      bramble: 0.72,
      crows: 1.35,
      surge: 1.05,
    });
    expect(TOWER_HIGH_GROUND_RANGE_BONUS).toBe(1.25);
  });
});

describe("wave variety", () => {
  const world = makeWorld({ tiles: islandTiles(), seed: 11 });

  it("opens with mist, mixes crows on wave 2, then cycles the later kinds", () => {
    const wave1 = planWaveBuoys(world, 1);
    expect(wave1.length).toBeGreaterThan(0);
    expect(wave1.every((buoy) => buoy.threatKind === "mist")).toBe(true);

    const wave2 = planWaveBuoys(world, 2);
    expect(wave2.length).toBeGreaterThanOrEqual(2);
    expect(wave2[0]?.threatKind).toBe("mist");
    expect(wave2[1]?.threatKind).toBe("crows");

    expect(planWaveBuoys(world, 3).map((buoy) => buoy.threatKind)).toEqual([
      "bramble",
      "crows",
    ]);
    expect(planWaveBuoys(world, 4).map((buoy) => buoy.threatKind)).toEqual([
      "crows",
      "surge",
      "mist",
    ]);
    expect(planWaveBuoys(world, 5).map((buoy) => buoy.threatKind)).toEqual([
      "surge",
      "mist",
      "bramble",
    ]);

    for (const buoy of planWaveBuoys(world, 4)) {
      if (buoy.threatKind !== "surge") continue;
      expect(getTileAt(world, buoy.gx, buoy.gz).terrain).toBe("water");
    }
  });

  it("keeps a missing threat kind readable as mist", () => {
    const world = makeWorld({ tiles: fillMeadow(), timeOfDay: "dusk" });
    const legacyBuoy: VillageThreatBuoy = {
      id: "legacy",
      gx: 1,
      gz: 1,
      wave: 1,
      raiderCount: 1,
      landGx: 2,
      landGz: 1,
      spawnedCount: 0,
      nextSpawnIn: 0.6,
      boatProgress: 0,
    };
    const synced = syncVillageCombatState(world, {
      ...createVillageCombatState(),
      buoys: [legacyBuoy],
      raiders: [raiderAt("legacy", 4, 4, world)],
    });
    expect(synced.buoys[0]?.threatKind).toBe("mist");
    expect(synced.raiders[0]?.threatKind).toBe("mist");
  });
});

describe("threat vitals", () => {
  const island = makeWorld({
    tiles: islandTiles(),
    timeOfDay: "dusk",
    seed: 11,
  });

  const landKind = (
    kind: PastoralThreatKind,
    wave: number
  ): VillageRaider | undefined => {
    const spot = planWaveBuoys(island, 1)[0];
    expect(spot).toBeDefined();
    if (!spot) return undefined;
    const stepped = stepVillageCombat(
      {
        ...createVillageCombatState(),
        wave,
        wasDusk: true,
        buoys: [
          {
            ...spot,
            threatKind: kind,
            raiderCount: 1,
            boatProgress: 1,
            nextSpawnIn: 0,
            spawnedCount: 0,
          },
        ],
      },
      island,
      0.25,
      1
    );
    return stepped.combat.raiders[0];
  };

  it("gives bramble extra hit points and a slower step", () => {
    const bramble = landKind("bramble", 3);
    const mist = landKind("mist", 3);
    expect(bramble).toMatchObject({
      threatKind: "bramble",
      hp: 4,
      maxHp: 4,
    });
    expect(bramble?.hp).toBeGreaterThanOrEqual(3);
    expect(bramble?.speed).toBeCloseTo(baseSpeed(3) * 0.72);
    expect(mist?.speed).toBeCloseTo(baseSpeed(3));
    expect(bramble?.speed ?? 0).toBeLessThan(mist?.speed ?? 0);

    const early = landKind("bramble", 1);
    expect(early?.hp).toBe(3);
    expect(early?.speed).toBeCloseTo(baseSpeed(1) * 0.72);
  });

  it("sends crows in fast and thin, and surge at a steady medium", () => {
    const crows = landKind("crows", 3);
    expect(crows).toMatchObject({ threatKind: "crows", hp: 2, maxHp: 2 });
    expect(crows?.speed).toBeCloseTo(baseSpeed(3) * 1.35);
    expect(landKind("crows", 1)?.hp).toBe(1);

    const surge = landKind("surge", 3);
    expect(surge).toMatchObject({ threatKind: "surge", hp: 3, maxHp: 3 });
    expect(surge?.speed).toBeCloseTo(baseSpeed(3) * 1.05);
    expect(landKind("mist", 1)).toMatchObject({ hp: 2, maxHp: 2 });
    expect(landKind("mist", 1)?.speed).toBeCloseTo(0.66);
  });
});

describe("archetype movement", () => {
  it("stalls bramble on a wall and lets crows fly over walls and water", () => {
    const tiles = fillMeadow();
    tiles[tileKey(9, 10)] = tile({ hasWall: true });
    tiles[tileKey(10, 10)] = tile({ terrain: "water", elevation: 0 });
    const world = makeWorld({
      tiles,
      timeOfDay: "dusk",
      buildings: {
        cottage: building("cottage", 12, 10, "cottage", "sage"),
        mill: building("mill", 14, 10, "mill", "harbor"),
      },
    });
    const startX = raiderAt("seed", 8, 10, world).worldX;

    const stalled = stepVillageCombat(
      armed(world, [
        raiderAt("briar", 8, 10, world, {
          threatKind: "bramble",
          speed: 2,
          hp: 4,
          maxHp: 4,
        }),
      ]),
      world,
      1,
      1
    );
    expect(stalled.combat.raiders[0]?.gx).toBe(8);
    expect(stalled.combat.wallHp[tileKey(9, 10)]).toBe(WALL_MAX_HP - 2);

    const flown = stepVillageCombat(
      armed(world, [
        raiderAt("flock", 8, 10, world, {
          threatKind: "crows",
          speed: 3,
          hp: 1,
          maxHp: 1,
        }),
      ]),
      world,
      1,
      1
    );
    const crow = flown.combat.raiders[0];
    expect(crow?.targetId).toBe("mill");
    expect(crow?.worldX ?? 0).toBeGreaterThan(startX + 2);
    expect(crow?.gx ?? 0).toBeGreaterThan(10);
    expect(flown.combat.wallHp[tileKey(9, 10)]).toBe(WALL_MAX_HP);
    expect(getTileAt(world, 10, 10).terrain).toBe("water");
  });

  it("walks surge along the brook toward a riverside mill", () => {
    const tiles = fillMeadow();
    for (let gx = 0; gx < 20; gx += 1) {
      tiles[tileKey(gx, 10)] = tile({ terrain: "water", elevation: 0 });
    }
    tiles[tileKey(9, 10)] = tile({
      terrain: "water",
      elevation: 0,
      hasPath: true,
    });
    const world = makeWorld({
      tiles,
      timeOfDay: "dusk",
      buildings: {
        cottage: building("cottage", 4, 3, "cottage", "sage"),
        mill: building("mill", 15, 9, "mill", "harbor"),
      },
    });
    const start = raiderAt("crest", 4, 9, world, {
      threatKind: "surge",
      speed: 2,
    });
    const surge = stepVillageCombat(armed(world, [start]), world, 1, 1);
    const moved = surge.combat.raiders[0];
    expect(moved?.targetId).toBe("mill");
    expect(moved?.worldX ?? 0).toBeGreaterThan(start.worldX);
    expect(moved?.gz).toBeGreaterThanOrEqual(9);

    const mist = stepVillageCombat(
      armed(world, [
        raiderAt("wisp", 4, 9, world, { threatKind: "mist", speed: 2 }),
      ]),
      world,
      1,
      1
    );
    expect(mist.combat.raiders[0]?.targetId).toBe("cottage");
    expect(mist.combat.raiders[0]?.gz ?? 9).toBeLessThan(9);
  });

  it("ferries surge across open water by the bridge", () => {
    const tiles = fillMeadow();
    for (let gx = 0; gx < 20; gx += 1) {
      tiles[tileKey(gx, 10)] = tile({ terrain: "water", elevation: 0 });
    }
    tiles[tileKey(9, 10)] = tile({
      terrain: "water",
      elevation: 0,
      hasPath: true,
    });
    const world = makeWorld({
      tiles,
      timeOfDay: "dusk",
      buildings: {
        cottage: building("cottage", 4, 16, "cottage", "sage"),
        mill: building("mill", 14, 9, "mill", "harbor"),
      },
    });
    let combat = armed(world, [
      raiderAt("crest", 4, 12, world, { threatKind: "surge", speed: 2 }),
    ]);
    const startZ = combat.raiders[0]?.worldZ ?? 0;
    let crossed = false;
    for (let step = 0; step < 8 && !crossed; step += 1) {
      combat = stepVillageCombat(combat, world, 1, step + 1).combat;
      const raider = combat.raiders.find((entry) => entry.id === "crest");
      expect(raider?.targetId).toBe("mill");
      expect(raider?.worldZ ?? startZ).toBeLessThanOrEqual(startZ + 0.05);
      if ((raider?.gz ?? 12) <= 10 && (raider?.gx ?? 0) >= 8) crossed = true;
    }
    expect(crossed).toBe(true);
  });
});

describe("high-ground towers", () => {
  it("adds sightline range when the tower stands at elevation 2 or higher", () => {
    const lowTiles = fillMeadow();
    const highTiles = fillMeadow();
    highTiles[tileKey(10, 10)] = tile({ terrain: "hill", elevation: 2 });
    const [tx, tz] = gridToWorldXZ(10, 10);
    const dist = TOWER_BASE_RANGE + TOWER_HIGH_GROUND_RANGE_BONUS - 0.15;
    expect(dist).toBeGreaterThan(TOWER_LV2_RANGE);
    expect(dist).toBeLessThan(TOWER_BASE_RANGE + TOWER_HIGH_GROUND_RANGE_BONUS);

    const raiderOn = (world: VillageWorld): VillageRaider =>
      raiderAt("edge", 10, 16, world, {
        worldZ: tz + dist,
        hp: 1,
        maxHp: 1,
        speed: 0,
        threatKind: "mist",
      });

    const low = makeWorld({
      tiles: lowTiles,
      timeOfDay: "dusk",
      buildings: {
        tower: building("tower", 10, 10, "tower", "harbor"),
      },
    });
    const high = makeWorld({
      tiles: highTiles,
      timeOfDay: "dusk",
      buildings: {
        tower: building("tower", 10, 10, "tower", "harbor"),
      },
    });
    const edge = raiderOn(high);
    expect(Math.hypot(edge.worldX - tx, edge.worldZ - tz)).toBeCloseTo(dist);

    const missed = stepVillageCombat(
      {
        ...createVillageCombatState(),
        wasDusk: true,
        towerAmmo: { tower: 2 },
        raiders: [raiderOn(low)],
      },
      low,
      0.25,
      1
    );
    expect(missed.defeatedCount).toBe(0);

    const reached = stepVillageCombat(
      {
        ...createVillageCombatState(),
        wasDusk: true,
        towerAmmo: { tower: 2 },
        raiders: [edge],
      },
      high,
      0.25,
      1
    );
    expect(reached.defeatedCount).toBe(1);
    expect(reached.combat.bolts).toHaveLength(1);
  });
});
