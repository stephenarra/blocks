import { describe, expect, it } from "vitest";
import {
  BOLT_FLIGHT_SEC,
  BRIDGE_MAX_HP,
  CYCLES_PER_DAWN,
  DAWN_BOONS,
  DUSK_CLEAR_SETTLE_SEC,
  DUSK_MAX_DURATION_SEC,
  GATE_MAX_HP,
  MAX_STORED_CYCLES,
  STARTING_COINS,
  TOWER_BASE_COOLDOWN,
  TOWER_BASE_RANGE,
  TOWER_LV2_COOLDOWN,
  TOWER_LV2_RANGE,
  WALL_MAX_HP,
  applyDawnBoon,
  createFoundingVillage,
  createInitialDeckState,
  createVillageCombatState,
  createVillageSimState,
  getDawnBoonChoices,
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
      raiders: [raiderAt("r1", 8, 10, world)],
    };
    const first = stepVillageCombat(source, world, 0.25, 0);
    expect(source.raiders[0]?.gx).toBe(8);
    expect(first.combat.wallHp[tileKey(9, 10)]).toBe(WALL_MAX_HP - 1);
    expect(first.combat.raiders[0]?.gx).toBe(8);

    let combat = first.combat;
    for (let step = 0; step < 3; step += 1) {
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

  it("offers two distinct dawn boons and applies each gift", () => {
    expect(DAWN_BOONS.map((boon) => [boon.id, boon.label, boon.description])).toEqual(
      [
        [
          "fortify_heal",
          "Mason's Grace",
          "Repair all walls & +1 Heart (or +1 Max Heart if full)",
        ],
        ["coin_chest", "Harbor Chest", "Gain +8 Coins right away"],
        [
          "watch_supply",
          "Lantern Quivers",
          "Reload all Watchtowers & gain +4 Coins",
        ],
        [
          "master_builder",
          "Master Builder",
          "Gain +5 Coins & repair all walls",
        ],
      ]
    );

    const first = getDawnBoonChoices(7, 2);
    const again = getDawnBoonChoices(7, 2);
    expect(first.map((boon) => boon.id)).toEqual(again.map((boon) => boon.id));
    expect(new Set(first.map((boon) => boon.id)).size).toBe(2);
    expect(DAWN_BOONS).toContain(first[0]);
    expect(DAWN_BOONS).toContain(first[1]);

    const seen = new Set<string>();
    for (let cycle = 0; cycle < 16; cycle += 1) {
      for (const boon of getDawnBoonChoices(cycle * 17 + 3, cycle)) {
        seen.add(boon.id);
      }
    }
    expect([...seen].sort()).toEqual(DAWN_BOONS.map((boon) => boon.id).sort());

    const tiles = fillMeadow();
    tiles[tileKey(3, 3)] = tile({ hasWall: true });
    tiles[tileKey(4, 3)] = tile({ hasWall: true, hasPath: true });
    const world = makeWorld({
      tiles,
      buildings: {
        tower: building("tower", 6, 6, "tower", "harbor"),
        tall: building("tall", 8, 6, "tower", "ochre", 2),
      },
    });
    const deck = createInitialDeckState(4);
    const combat = {
      ...createVillageCombatState(),
      villageHearts: 1,
      maxHearts: 3,
      wallHp: {
        [tileKey(3, 3)]: 1,
        [tileKey(4, 3)]: 2,
      },
      towerAmmo: { tower: 0, tall: 1 },
    };

    const fortified = applyDawnBoon(deck, combat, world, "fortify_heal");
    expect(deck.coins).toBe(STARTING_COINS);
    expect(combat.villageHearts).toBe(1);
    expect(combat.maxHearts).toBe(3);
    expect(combat.wallHp[tileKey(3, 3)]).toBe(1);
    expect(fortified.combat.villageHearts).toBe(2);
    expect(fortified.combat.maxHearts).toBe(3);
    expect(fortified.combat.wallHp[tileKey(3, 3)]).toBe(WALL_MAX_HP);
    expect(fortified.combat.wallHp[tileKey(4, 3)]).toBe(GATE_MAX_HP);
    const fullHearts = applyDawnBoon(
      deck,
      { ...combat, villageHearts: 3, maxHearts: 3 },
      world,
      "fortify_heal"
    );
    expect(fullHearts.combat.villageHearts).toBe(4);
    expect(fullHearts.combat.maxHearts).toBe(4);
    expect(fullHearts.combat.wallHp[tileKey(3, 3)]).toBe(WALL_MAX_HP);
    expect(fullHearts.deck.coins).toBe(STARTING_COINS);

    const chest = applyDawnBoon(deck, combat, world, "coin_chest");
    expect(chest.deck.coins).toBe(STARTING_COINS + 8);
    expect(chest.combat.villageHearts).toBe(1);
    expect(deck.coins).toBe(STARTING_COINS);

    expect(deck.cyclesRemaining).toBe(CYCLES_PER_DAWN);
    const supplied = applyDawnBoon(deck, combat, world, "watch_supply");
    expect(supplied.deck.cyclesRemaining).toBe(CYCLES_PER_DAWN);
    expect(supplied.deck.coins).toBe(STARTING_COINS + 4);
    expect(supplied.combat.towerAmmo.tower).toBe(3);
    expect(supplied.combat.towerAmmo.tall).toBe(5);
    expect(combat.towerAmmo.tower).toBe(0);
    expect(deck.coins).toBe(STARTING_COINS);
    const fullQuiver = applyDawnBoon(
      { ...deck, cyclesRemaining: MAX_STORED_CYCLES },
      combat,
      world,
      "watch_supply"
    );
    expect(fullQuiver.deck.cyclesRemaining).toBe(MAX_STORED_CYCLES);
    expect(fullQuiver.deck.coins).toBe(STARTING_COINS + 4);

    const built = applyDawnBoon(deck, combat, world, "master_builder");
    expect(built.deck.coins).toBe(STARTING_COINS + 5);
    expect(built.deck.cyclesRemaining).toBe(CYCLES_PER_DAWN);
    expect(built.combat.wallHp[tileKey(3, 3)]).toBe(WALL_MAX_HP);
    expect(built.combat.wallHp[tileKey(4, 3)]).toBe(GATE_MAX_HP);
    expect(combat.wallHp[tileKey(3, 3)]).toBe(1);
    const builtCap = applyDawnBoon(
      { ...deck, cyclesRemaining: MAX_STORED_CYCLES, coins: 4 },
      combat,
      world,
      "master_builder"
    );
    expect(builtCap.deck.cyclesRemaining).toBe(MAX_STORED_CYCLES);
    expect(builtCap.deck.coins).toBe(9);
    expect(builtCap.combat.wallHp[tileKey(4, 3)]).toBe(GATE_MAX_HP);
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
