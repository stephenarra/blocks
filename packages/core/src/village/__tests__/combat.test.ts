import { describe, expect, it } from "vitest";
import {
  BOLT_FLIGHT_SEC,
  BRIDGE_MAX_HP,
  DUSK_CLEAR_SETTLE_SEC,
  DUSK_MAX_DURATION_SEC,
  GATE_MAX_HP,
  TOWER_BASE_COOLDOWN,
  TOWER_BASE_RANGE,
  TOWER_LV2_COOLDOWN,
  TOWER_LV2_RANGE,
  WALL_MAX_HP,
  applyVillageCommand,
  buildCommandsForCardPlacement,
  createFoundingVillage,
  createInitialDeckState,
  createVillageCombatState,
  createVillageSimState,
  isDuskThreatStalled,
  isDuskWaveCleared,
  planWaveBuoys,
  stepVillageCombat,
  stepVillageSim,
  syncVillageCombatState,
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

const angularSep = (
  a: { gx: number; gz: number },
  b: { gx: number; gz: number },
  cx: number,
  cz: number
): number => {
  const aAng = Math.atan2(a.gz - cz, a.gx - cx);
  const bAng = Math.atan2(b.gz - cz, b.gx - cx);
  let delta = Math.abs(aAng - bAng);
  if (delta > Math.PI) delta = Math.PI * 2 - delta;
  return delta;
};

const threatBuoy = (
  id: string,
  spawnedCount: number,
  raiderCount: number
): VillageThreatBuoy => ({
  id,
  gx: 5,
  gz: 5,
  wave: 1,
  raiderCount,
  landGx: 6,
  landGz: 5,
  spawnedCount,
  nextSpawnIn: 0,
  boatProgress: 1,
  threatKind: "mist",
});

describe("dusk wave clear", () => {
  it("is clear only after every buoy has spawned and no raiders remain", () => {
    expect(DUSK_CLEAR_SETTLE_SEC).toBe(1.4);
    expect(DUSK_MAX_DURATION_SEC).toBe(45);

    const base = createVillageCombatState();
    expect(isDuskWaveCleared(base)).toBe(false);
    expect(
      isDuskWaveCleared({
        ...base,
        buoys: [threatBuoy("partial", 1, 2)],
      })
    ).toBe(false);

    const world = makeWorld();
    expect(
      isDuskWaveCleared({
        ...base,
        buoys: [threatBuoy("ashore", 2, 2)],
        raiders: [raiderAt("still", 7, 8, world)],
      })
    ).toBe(false);
    expect(
      isDuskWaveCleared({
        ...base,
        buoys: [threatBuoy("ashore", 2, 2), threatBuoy("over", 4, 3)],
      })
    ).toBe(true);
    expect(
      isDuskWaveCleared({
        ...base,
        buoys: [threatBuoy("ashore", 2, 2), threatBuoy("waiting", 1, 3)],
      })
    ).toBe(false);
  });

  it("stalls only when ashore raiders can neither move nor bite and the hall still stands", () => {
    const tiles = fillMeadow();
    for (let gx = 0; gx < 20; gx += 1) {
      tiles[tileKey(gx, 10)] = tile({ terrain: "hill", elevation: 2 });
    }
    const sealed = makeWorld({
      tiles,
      timeOfDay: "dusk",
      buildings: { hall: building("hall", 8, 8, "town_center") },
    });
    const stuck = {
      ...createVillageCombatState(),
      buoys: [threatBuoy("ashore", 1, 1)],
      raiders: [raiderAt("mist", 8, 12, sealed, { threatKind: "mist" })],
    };
    expect(isDuskThreatStalled(stuck, sealed)).toBe(true);
    expect(
      isDuskThreatStalled(
        { ...stuck, buoys: [threatBuoy("waiting", 0, 1)] },
        sealed
      )
    ).toBe(false);
    expect(
      isDuskThreatStalled({ ...stuck, gameOver: true, villageHearts: 0 }, sealed)
    ).toBe(false);

    const open = makeWorld({
      tiles: fillMeadow(),
      timeOfDay: "dusk",
      buildings: { hall: building("hall", 8, 8, "town_center") },
    });
    expect(
      isDuskThreatStalled(
        {
          ...createVillageCombatState(),
          buoys: [threatBuoy("ashore", 1, 1)],
          raiders: [raiderAt("walking", 8, 12, open, { threatKind: "mist" })],
        },
        open
      )
    ).toBe(false);

    const walledTiles = fillMeadow();
    walledTiles[tileKey(8, 10)] = tile({ hasWall: true });
    const walled = makeWorld({
      tiles: walledTiles,
      timeOfDay: "dusk",
      buildings: { hall: building("hall", 8, 8, "town_center") },
    });
    const chewing = syncVillageCombatState(walled, {
      ...createVillageCombatState(),
      buoys: [threatBuoy("ashore", 1, 1)],
      raiders: [raiderAt("bramble", 8, 11, walled, { threatKind: "bramble" })],
    });
    expect(isDuskThreatStalled(chewing, walled)).toBe(false);
  });

  it("stalls the founding cove once the gap is walled and the mist is ashore", () => {
    let world = createFoundingVillage();
    for (const command of buildCommandsForCardPlacement(
      world,
      { id: "kit_stone_wall", kind: "stone_wall", charges: 1, maxCharges: 1 },
      { gx: 7, gz: 11 }
    )) {
      world = applyVillageCommand(world, command);
    }
    const dusk = { ...world, timeOfDay: "dusk" as const, mode: "flow" as const };
    let combat = syncVillageCombatState(dusk, {
      ...createVillageCombatState(),
      wasDusk: true,
      buoys: planWaveBuoys(dusk, 1),
      wave: 1,
    });
    let stalledAt = -1;
    const dt = 0.25;
    for (let t = 0; t < 20 && stalledAt < 0 && !combat.gameOver; t += dt) {
      combat = stepVillageCombat(combat, dusk, dt, t).combat;
      if (isDuskThreatStalled(combat, dusk)) stalledAt = t;
    }
    expect(stalledAt).toBeGreaterThan(0);
    expect(stalledAt).toBeLessThan(DUSK_MAX_DURATION_SEC);
    expect(combat.villageHearts).toBe(10);
    expect(combat.raiders.length).toBeGreaterThan(0);
    expect(combat.gameOver).toBe(false);
  });
});

describe("shoreline threat buoys", () => {
  const world = makeWorld({ tiles: islandTiles(), seed: 11 });

  it("places a deterministic spread that scales 1 → 2 → 3 with the wave", () => {
    const wave1 = planWaveBuoys(world, 1);
    const wave2 = planWaveBuoys(world, 2);
    const wave3 = planWaveBuoys(world, 3);
    const wave4 = planWaveBuoys(world, 4);
    expect(wave1).toHaveLength(1);
    expect(wave2).toHaveLength(2);
    expect(wave3).toHaveLength(2);
    expect(wave4).toHaveLength(3);
    expect(planWaveBuoys(world, 4)).toEqual(wave4);
    expect(wave1[0]?.raiderCount).toBe(2);
    expect(wave2[0]?.raiderCount).toBe(2);
    expect(wave4[0]?.raiderCount).toBe(3);
    expect(planWaveBuoys(world, 8)[0]?.raiderCount).toBe(5);

    for (const buoy of wave4) {
      const water = getTileAt(world, buoy.gx, buoy.gz);
      const land = getTileAt(world, buoy.landGx, buoy.landGz);
      expect(water.terrain).toBe("water");
      expect(water.hasPath).toBe(false);
      expect(land.terrain).not.toBe("water");
      expect(
        Math.abs(buoy.gx - buoy.landGx) + Math.abs(buoy.gz - buoy.landGz)
      ).toBe(1);
      expect(buoy).toMatchObject({
        wave: 4,
        spawnedCount: 0,
        nextSpawnIn: 0.6,
        boatProgress: 0,
      });
    }

    let minAngle = Infinity;
    let minManhattan = Infinity;
    for (let i = 0; i < wave4.length; i += 1) {
      for (let j = i + 1; j < wave4.length; j += 1) {
        const a = wave4[i]!;
        const b = wave4[j]!;
        minAngle = Math.min(minAngle, angularSep(a, b, 9.5, 9.5));
        minManhattan = Math.min(
          minManhattan,
          Math.abs(a.gx - b.gx) + Math.abs(a.gz - b.gz)
        );
      }
    }
    expect(minAngle).toBeGreaterThan(1.15);
    expect(minManhattan).toBeGreaterThanOrEqual(6);
  });
});

describe("shadow boats and raiders", () => {
  const world = makeWorld({
    tiles: islandTiles(),
    timeOfDay: "dusk",
    seed: 11,
  });

  it("keeps boats offshore during the day and lands raiders at dusk", () => {
    const day = stepVillageCombat(
      createVillageCombatState(),
      { ...world, timeOfDay: "day" },
      0.25,
      0
    );
    expect(day.combat.buoys.length).toBeGreaterThan(0);
    expect(day.combat.buoys.every((buoy) => buoy.boatProgress === 0)).toBe(
      true
    );
    expect(day.combat.raiders).toEqual([]);

    const first = stepVillageCombat(createVillageCombatState(), world, 0.25, 0);
    expect(first.combat.raiders).toEqual([]);
    expect(first.combat.buoys[0]?.boatProgress).toBeCloseTo(0.25 * 0.55);

    let combat = first.combat;
    let landed = false;
    for (let step = 0; step < 16 && !landed; step += 1) {
      const before = combat.buoys[0]?.boatProgress ?? 0;
      const next = stepVillageCombat(combat, world, 0.25, step + 1);
      combat = next.combat;
      expect(combat.buoys[0]?.boatProgress ?? 0).toBeGreaterThanOrEqual(before);
      if (combat.raiders.length === 0) continue;
      landed = true;
      expect(combat.buoys[0]?.boatProgress).toBeGreaterThanOrEqual(0.85);
      for (const raider of combat.raiders) {
        const home = combat.buoys.find(
          (buoy) => buoy.landGx === raider.gx && buoy.landGz === raider.gz
        );
        expect(home?.spawnedCount).toBeGreaterThanOrEqual(1);
        expect(home?.nextSpawnIn).toBe(1.8);
        expect(getTileAt(world, raider.gx, raider.gz).terrain).not.toBe(
          "water"
        );
      }
      expect(combat.raiders[0]).toMatchObject({ hp: 2, maxHp: 2 });
      expect(combat.raiders[0]?.speed).toBeCloseTo(0.66);
    }
    expect(landed).toBe(true);
  });
});

describe("walls, gates, and watchtowers", () => {
  it("initializes wall and gate HP and lets raiders chew through a wall", () => {
    const tiles = fillMeadow();
    tiles[tileKey(9, 10)] = tile({ hasWall: true });
    tiles[tileKey(4, 4)] = tile({ hasWall: true, hasPath: true });
    const world = makeWorld({
      tiles,
      timeOfDay: "dusk",
      buildings: {
        cottage: building("cottage", 12, 10, "cottage", "sage"),
      },
    });
    const synced = syncVillageCombatState(world);
    expect(synced.wallHp[tileKey(9, 10)]).toBe(WALL_MAX_HP);
    expect(synced.wallHp[tileKey(4, 4)]).toBe(GATE_MAX_HP);
    const clamped = syncVillageCombatState(world, {
      ...createVillageCombatState(),
      wallHp: {
        [tileKey(9, 10)]: 99,
        [tileKey(4, 4)]: -3,
      },
    });
    expect(clamped.wallHp[tileKey(9, 10)]).toBe(WALL_MAX_HP);
    expect(clamped.wallHp[tileKey(4, 4)]).toBe(0);

    const source = {
      ...createVillageCombatState(),
      wasDusk: true,
      raiders: [raiderAt("r1", 8, 10, world, { threatKind: "bramble" })],
    };
    const first = stepVillageCombat(source, world, 0.25, 0);
    expect(source.raiders[0]?.gx).toBe(8);
    expect(first.combat.wallHp[tileKey(9, 10)]).toBe(WALL_MAX_HP - 2);
    expect(first.combat.raiders[0]?.gx).toBe(8);

    let combat = first.combat;
    for (let step = 0; (combat.wallHp[tileKey(9, 10)] ?? 0) > 0 && step < 6; step += 1) {
      expect(combat.raiders[0]?.gx).toBe(8);
      combat = stepVillageCombat(combat, world, 1, step + 1).combat;
    }
    expect(combat.wallHp[tileKey(9, 10)]).toBe(0);
    expect(combat.raiders[0]?.gx).toBe(8);
    const crossed = stepVillageCombat(combat, world, 1, 5).combat;
    expect(crossed.raiders[0]?.worldX).toBeGreaterThan(
      combat.raiders[0]?.worldX ?? 0
    );
    expect(crossed.wallHp[tileKey(9, 10)]).toBe(0);
  });

  it("spends one ammo orb, fires a bolt, and pays a coin for the kill", () => {
    const world = makeWorld({
      tiles: fillMeadow(),
      timeOfDay: "dusk",
      buildings: {
        tower: building("tower", 10, 10, "tower", "harbor"),
      },
    });
    const close = raiderAt("close", 10, 12, world, {
      hp: 1,
      maxHp: 1,
      speed: 0,
    });
    const far = raiderAt("far", 10, 14, world, {
      hp: 1,
      maxHp: 1,
      speed: 0,
    });
    const armed = {
      ...createVillageCombatState(),
      wasDusk: true,
      towerAmmo: { tower: 2 },
      raiders: [close, far],
    };
    const shot = stepVillageCombat(armed, world, 0.25, 1.25);
    expect(armed.towerAmmo.tower).toBe(2);
    expect(shot.defeatedCount).toBe(1);
    expect(shot.combat.raidersDefeated).toBe(1);
    expect(shot.combat.towerAmmo.tower).toBe(1);
    expect(shot.combat.towerCooldowns.tower).toBe(TOWER_BASE_COOLDOWN);
    expect(shot.combat.raiders.map((raider) => raider.id)).toEqual(["far"]);
    expect(shot.defeatedEvents).toEqual([
      { gx: 10, gz: 12, color: "harbor" },
    ]);
    expect(shot.combat.bolts).toHaveLength(1);
    const bolt = shot.combat.bolts[0]!;
    const [tx, tz] = gridToWorldXZ(10, 10);
    const y = elevationToWorldY(1);
    expect(bolt.fromX).toBeCloseTo(tx);
    expect(bolt.fromZ).toBeCloseTo(tz);
    expect(bolt.fromY).toBeCloseTo(y + 1.1);
    expect(bolt.toY).toBeCloseTo(y + 0.25);
    expect(bolt.progress).toBeCloseTo(0.25 / BOLT_FLIGHT_SEC);

    const dry = stepVillageCombat(
      { ...armed, towerAmmo: { tower: 0 } },
      world,
      0.25,
      0
    );
    expect(dry.defeatedCount).toBe(0);
    expect(dry.combat.bolts).toEqual([]);

    const cooling = stepVillageCombat(
      {
        ...armed,
        towerCooldowns: { tower: 0.5 },
      },
      world,
      0.25,
      0
    );
    expect(cooling.defeatedCount).toBe(0);
    expect(cooling.combat.towerCooldowns.tower).toBeCloseTo(0.25);

    const borderline = raiderAt("border", 10, 15, world, {
      hp: 1,
      maxHp: 1,
      speed: 0,
    });
    expect(Math.hypot(borderline.worldX - tx, borderline.worldZ - tz)).toBe(5);
    expect(5).toBeGreaterThan(TOWER_BASE_RANGE);
    expect(5).toBeLessThan(TOWER_LV2_RANGE);
    const missed = stepVillageCombat(
      {
        ...armed,
        raiders: [borderline],
      },
      world,
      0.25,
      0
    );
    expect(missed.defeatedCount).toBe(0);

    const tall = makeWorld({
      tiles: fillMeadow(),
      timeOfDay: "dusk",
      buildings: {
        tower: building("tower", 10, 10, "tower", "ochre", 2),
      },
    });
    const reached = stepVillageCombat(
      {
        ...createVillageCombatState(),
        wasDusk: true,
        towerAmmo: { tower: 2 },
        raiders: [borderline],
      },
      tall,
      0.25,
      0
    );
    expect(reached.defeatedCount).toBe(1);
    expect(reached.combat.towerCooldowns.tower).toBe(TOWER_LV2_COOLDOWN);
    expect(reached.defeatedEvents[0]?.color).toBe("ochre");

    const paid = stepVillageSim(
      {
        ...createVillageSimState(),
        combat: {
          ...createVillageCombatState(),
          wasDusk: true,
          towerAmmo: { tower: 3 },
          raiders: [
            raiderAt("prize", 10, 13, world, { hp: 1, maxHp: 1, speed: 0 }),
          ],
        },
      },
      world,
      0.25
    );
    expect(paid.servedCount).toBe(1);
    expect(paid.combat.towerAmmo.tower).toBe(2);
    expect(paid.combat.raiders).toEqual([]);
    expect(paid.recentDeliveries).toEqual([
      expect.objectContaining({
        cargo: "coins",
        points: 1,
        color: "harbor",
        gx: 10,
        gz: 13,
      }),
    ]);
  });

  it("spends a village heart on a breach and freezes at zero", () => {
    const world = makeWorld({
      tiles: fillMeadow(),
      timeOfDay: "dusk",
      buildings: {
        cottage: building("cottage", 10, 10, "cottage", "terracotta"),
      },
    });
    const wounded = stepVillageCombat(
      {
        ...createVillageCombatState(),
        wasDusk: true,
        villageHearts: 2,
        raiders: [raiderAt("r", 10, 10, world, { hp: 5, maxHp: 5 })],
      },
      world,
      0.25,
      0
    );
    expect(wounded.breachedCount).toBe(1);
    expect(wounded.combat.villageHearts).toBe(1);
    expect(wounded.combat.breachesThisWave).toBe(1);
    expect(wounded.combat.gameOver).toBe(false);
    expect(wounded.combat.raiders).toHaveLength(1);

    const lost = stepVillageCombat(
      {
        ...wounded.combat,
        raiders: [raiderAt("r2", 10, 10, world)],
      },
      world,
      0.25,
      1
    );
    expect(lost.combat.villageHearts).toBe(0);
    expect(lost.combat.gameOver).toBe(true);
    expect(lost.combat.raiders).toHaveLength(1);

    const frozen = stepVillageCombat(
      {
        ...lost.combat,
        raiders: [raiderAt("r3", 10, 10, world)],
      },
      world,
      0.25,
      2
    );
    expect(frozen.breachedCount).toBe(0);
    expect(frozen.combat.villageHearts).toBe(0);
    expect(frozen.combat.gameOver).toBe(true);
    expect(frozen.combat.raiders).toHaveLength(1);
    expect(frozen.combat.wave).toBe(1);
  });
});

describe("dawn", () => {
  it("advances the wave, recalls raiders, and replans the next day's buoys", () => {
    const tiles = islandTiles();
    tiles[tileKey(8, 8)] = tile({ hasWall: true });
    tiles[tileKey(8, 9)] = tile({ hasWall: true });
    tiles[tileKey(8, 10)] = tile({ hasWall: true, hasPath: true });
    const world = makeWorld({ tiles, timeOfDay: "day" });
    const combat: VillageCombatState = {
      ...createVillageCombatState(),
      wave: 2,
      wasDusk: true,
      breachesThisWave: 4,
      raiders: [raiderAt("lingering", 7, 8, world)],
      bolts: [
        {
          id: "bolt-old",
          fromX: 0,
          fromY: 1,
          fromZ: 0,
          toX: 1,
          toY: 1,
          toZ: 1,
          progress: 0.4,
        },
      ],
      wallHp: {
        [tileKey(8, 8)]: 0,
        [tileKey(8, 9)]: 1,
        [tileKey(8, 10)]: 4,
      },
      buoys: planWaveBuoys(world, 2),
    };
    const dawn = stepVillageCombat(combat, world, 0.25, 0);
    expect(dawn.combat.wave).toBe(3);
    expect(dawn.combat.raiders).toEqual([]);
    expect(dawn.combat.bolts).toEqual([]);
    expect(dawn.combat.breachesThisWave).toBe(0);
    expect(dawn.combat.wasDusk).toBe(false);
    expect(dawn.combat.wallHp[tileKey(8, 8)]).toBe(WALL_MAX_HP);
    expect(dawn.combat.wallHp[tileKey(8, 9)]).toBe(WALL_MAX_HP);
    expect(dawn.combat.wallHp[tileKey(8, 10)]).toBe(GATE_MAX_HP);
    expect(dawn.combat.buoys.map((buoy) => [buoy.gx, buoy.gz, buoy.wave])).toEqual(
      planWaveBuoys(world, 3).map((buoy) => [buoy.gx, buoy.gz, buoy.wave])
    );
    expect(dawn.combat.buoys.every((buoy) => buoy.boatProgress === 0)).toBe(
      true
    );

    const stayed = stepVillageCombat(dawn.combat, world, 0.25, 0.25);
    expect(stayed.combat.wave).toBe(3);
    expect(stayed.combat.raiders).toEqual([]);
  });
});

describe("town hall, destructible structures, and landscape approaches", () => {
  it("ruins outer cottages without ending the run and only ends when the Town Hall falls", () => {
    const world = makeWorld({
      timeOfDay: "dusk",
      buildings: {
        town_center: building("town_center", 6, 10, "town_center", "terracotta", 2),
        outer: building("outer", 10, 10, "cottage", "sage"),
      },
    });
    let state = syncVillageCombatState(world, {
      ...createVillageCombatState(),
      wasDusk: true,
      raiders: [raiderAt("r1", 10, 10, world, { threatKind: "bramble" })],
    });
    // Two strikes (2 dmg each) ruin the 3-HP cottage without causing gameOver.
    state = stepVillageCombat(state, world, 0.25, 0).combat;
    state = stepVillageCombat(state, world, 1.0, 1).combat;
    expect(state.buildingHp.outer).toBe(0);
    expect(state.ruinedBuildingIds).toContain("outer");
    expect(state.gameOver).toBe(false);
    expect(state.buildingHp.town_center).toBe(10);

    // Dawn auto-repairs the ruined cottage and snapshots lastDuskRuinedIds.
    const dayWorld = { ...world, timeOfDay: "day" as const };
    const dawn = stepVillageCombat(state, dayWorld, 0.25, 2).combat;
    expect(dawn.buildingHp.outer).toBe(3);
    expect(dawn.ruinedBuildingIds).toEqual([]);
    expect(dawn.lastDuskRuinedIds).toContain("outer");

    // Destroying the Town Hall ends the run.
    let hallSiege = syncVillageCombatState(world, {
      ...createVillageCombatState(),
      wasDusk: true,
      buildingHp: { town_center: 1, outer: 3 },
      raiders: [raiderAt("r2", 6, 10, world, { threatKind: "mist" })],
    });
    hallSiege = stepVillageCombat(hallSiege, world, 0.25, 3).combat;
    expect(hallSiege.buildingHp.town_center).toBe(0);
    expect(hallSiege.villageHearts).toBe(0);
    expect(hallSiege.gameOver).toBe(true);
  });

  it("initializes bridge HP and auto-repairs collapsed bridges at Dawn", () => {
    const tiles = islandTiles();
    tiles[tileKey(10, 10)] = tile({
      terrain: "water",
      elevation: 0,
      hasPath: true,
    });
    const duskWorld = makeWorld({ tiles, timeOfDay: "dusk" });
    const synced = syncVillageCombatState(duskWorld);
    expect(synced.bridgeHp[tileKey(10, 10)]).toBe(BRIDGE_MAX_HP);

    const collapsed: VillageCombatState = {
      ...synced,
      wasDusk: true,
      bridgeHp: { [tileKey(10, 10)]: 0 },
    };
    const dawn = stepVillageCombat(
      collapsed,
      { ...duskWorld, timeOfDay: "day" },
      0.25,
      1
    ).combat;
    expect(dawn.bridgeHp[tileKey(10, 10)]).toBe(BRIDGE_MAX_HP);
  });

  it("stops mist at a wall in the cliff gap, and ignores a cottage across the brook", () => {
    const play = (
      world: VillageWorld,
      kind: "stone_wall" | "flower_bed",
      gx: number,
      gz: number
    ) => {
      let next = world;
      const card = {
        id: `kit_${kind}`,
        kind,
        charges: 1,
        maxCharges: 1,
      };
      for (const command of buildCommandsForCardPlacement(next, card, { gx, gz })) {
        next = applyVillageCommand(next, command);
      }
      return next;
    };

    const run = (world: VillageWorld, seconds = 30) => {
      const dusk = { ...world, timeOfDay: "dusk" as const, mode: "flow" as const };
      let combat = syncVillageCombatState(dusk, {
        ...createVillageCombatState(),
        wasDusk: true,
        buoys: planWaveBuoys(dusk, 1),
        wave: 1,
      });
      const dt = 0.25;
      for (let t = 0; t < seconds && !combat.gameOver; t += dt) {
        combat = stepVillageCombat(combat, dusk, dt, t).combat;
      }
      return combat;
    };

    const founding = createFoundingVillage();
    const neck = [];
    for (let gx = 0; gx < founding.width; gx += 1) {
      const tile = getTileAt(founding, gx, 11);
      if (tile.terrain !== "water" && tile.elevation < 2) neck.push(gx);
    }
    expect(neck.filter((gx) => gx < 9)).toEqual([7]);
    expect(getTileAt(founding, 9, 11).terrain).toBe("water");
    expect(getTileAt(founding, 7, 11).terrain).toBe("meadow");

    const open = run(founding);
    expect(open.gameOver).toBe(true);
    expect(open.villageHearts).toBe(0);

    const walled = play(createFoundingVillage(), "stone_wall", 7, 11);
    expect(getTileAt(walled, 7, 11)).toMatchObject({
      hasWall: true,
      elevation: 1,
    });
    const held = run(walled);
    expect(held.gameOver).toBe(false);
    expect(held.villageHearts).toBe(10);
    expect(held.wallHp[tileKey(7, 11)]).toBe(WALL_MAX_HP);

    let south = walled;
    for (const command of buildCommandsForCardPlacement(
      south,
      {
        id: "kit_cottage",
        kind: "cottage",
        color: "sage",
        charges: 1,
        maxCharges: 1,
      },
      { gx: 4, gz: 13 }
    )) {
      south = applyVillageCommand(south, command);
    }
    const cottageId = Object.keys(south.buildings).find(
      (id) => south.buildings[id]?.kind === "cottage"
    );
    const cove = run(south);
    expect(cove.gameOver).toBe(false);
    expect(cove.villageHearts).toBe(10);
    expect(cottageId).toBeTruthy();
    expect(cove.buildingHp[cottageId ?? ""]).toBe(0);

    const planted = play(createFoundingVillage(), "flower_bed", 7, 11);
    expect(getTileAt(planted, 7, 11)).toMatchObject({
      foliage: "flowers",
      hasWall: false,
      elevation: 1,
    });
    const bed = run(planted);
    expect(bed.gameOver).toBe(true);
    expect(bed.villageHearts).toBe(0);

    const aside = run(play(createFoundingVillage(), "stone_wall", 4, 12));
    expect(aside.gameOver).toBe(true);

    const far = createFoundingVillage();
    far.buildings.far = {
      id: "far",
      gx: 9,
      gz: 12,
      kind: "cottage",
      color: "sage",
      floors: 1,
      roofStyle: "gable",
      rotation: 0,
    };
    const crossed = run(far, 20);
    expect(crossed.raiders.every((raider) => raider.gx <= 8)).toBe(true);
    expect(crossed.buildingHp.town_center).toBeLessThan(10);
    expect(crossed.buildingHp.far).toBe(3);
  });

  it("sends crows to an open roof and leaves the hall under the trees", () => {
    const world = createFoundingVillage();
    world.buildings.open = {
      id: "open",
      gx: 4,
      gz: 12,
      kind: "cottage",
      color: "harbor",
      floors: 1,
      roofStyle: "gable",
      rotation: 0,
    };
    const dusk = { ...world, timeOfDay: "dusk" as const };
    let combat = syncVillageCombatState(dusk, {
      ...createVillageCombatState(),
      wasDusk: true,
      raiders: [
        raiderAt("flock", 4, 12, dusk, {
          threatKind: "crows",
          speed: 0,
          hp: 2,
          maxHp: 2,
        }),
      ],
    });
    combat = stepVillageCombat(combat, dusk, 0.25, 0).combat;
    expect(combat.raiders[0]?.targetId).toBe("open");
    for (let step = 0; step < 4 && (combat.buildingHp.open ?? 3) > 0; step += 1) {
      combat = stepVillageCombat(combat, dusk, 1, step + 1).combat;
    }
    expect(combat.buildingHp.open).toBe(0);
    expect(combat.buildingHp.town_center).toBe(10);
    expect(combat.gameOver).toBe(false);
    combat = stepVillageCombat(combat, dusk, 1, 8).combat;
    expect(combat.buildingHp.town_center).toBe(10);
    expect(combat.raiders[0]?.targetId).toBeNull();
  });

  it("funnels Founding island buoys into lowland meadow coves, avoiding coastal bluffs", () => {
    const world = createFoundingVillage(42);
    for (const wave of [1, 2, 3]) {
      const buoys = planWaveBuoys(world, wave);
      expect(buoys.length).toBeGreaterThan(0);
      for (const buoy of buoys) {
        const land = getTileAt(world, buoy.landGx, buoy.landGz);
        expect(land.terrain).toBe("meadow");
        expect(land.elevation).toBe(1);
        expect(land.foliage).not.toBe("trees");
      }
    }
  });
});
