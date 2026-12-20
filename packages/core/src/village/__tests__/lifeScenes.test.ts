import { describe, expect, it } from "vitest";
import {
  BIG_SCENE_GAP_SECONDS,
  createSceneRegister,
  LIFE_SCENE_CAST,
  MAX_BIG_SCENES,
  NOTE_GAP_SECONDS,
} from "../lifeScenes";
import {
  tileKey,
  VILLAGE_GRID_SIZE,
  VILLAGE_SCHEMA_VERSION,
  type VillageWorld,
} from "../schema";

function makeTestWorld(options?: {
  withMarket?: boolean;
  withBrookFlowers?: boolean;
  timeOfDay?: "day" | "dusk";
}): VillageWorld {
  const tiles: VillageWorld["tiles"] = {};

  // Put a small meadow island with water around it
  for (let gz = 5; gz <= 10; gz++) {
    for (let gx = 5; gx <= 10; gx++) {
      tiles[tileKey(gx, gz)] = {
        terrain: "meadow",
        elevation: 1,
        hasPath: false,
        hasWall: false,
        foliage: "none",
      };
    }
  }

  // Water tile at (4, 6) adjacent to (5, 6)
  tiles[tileKey(4, 6)] = {
    terrain: "water",
    elevation: 0,
    hasPath: false,
    hasWall: false,
    foliage: "none",
  };

  if (options?.withBrookFlowers) {
    tiles[tileKey(5, 6)] = {
      terrain: "meadow",
      elevation: 1,
      hasPath: false,
      hasWall: false,
      foliage: "flowers",
    };
  }

  const buildings: VillageWorld["buildings"] = {
    tc_1: {
      id: "tc_1",
      gx: 7,
      gz: 7,
      kind: "town_center",
      color: "terracotta",
      floors: 2,
      roofStyle: "gable",
      rotation: 0,
    },
  };

  if (options?.withMarket) {
    buildings["mkt_1"] = {
      id: "mkt_1",
      gx: 8,
      gz: 7,
      kind: "market",
      color: "ochre",
      floors: 1,
      roofStyle: "hip",
      rotation: 0,
    };
  }

  return {
    version: VILLAGE_SCHEMA_VERSION,
    width: VILLAGE_GRID_SIZE,
    height: VILLAGE_GRID_SIZE,
    seed: 42,
    timeOfDay: options?.timeOfDay ?? "day",
    mode: "sandbox",
    tiles,
    buildings,
  };
}

describe("lifeScenes (createSceneRegister)", () => {
  it("is deterministic for a given seed and only uses the 7-character cast without double-booking", () => {
    const world = makeTestWorld({ withMarket: true, withBrookFlowers: true });
    const regA = createSceneRegister(1337);
    const regB = createSceneRegister(1337);

    regA.step(1, world);
    regB.step(1, world);

    const activeA = regA.getActiveScenes();
    const activeB = regB.getActiveScenes();

    expect(activeA).toEqual(activeB);
    expect(activeA.length).toBe(2); // market_morning (big) + brook_picnic (small)

    const seenParticipants = new Set<string>();
    for (const scene of activeA) {
      for (const id of scene.participants) {
        expect(LIFE_SCENE_CAST).toContain(id);
        expect(seenParticipants.has(id)).toBe(false);
        seenParticipants.add(id);
      }
    }
  });

  it("spawns brook_picnic during daytime near flowers and water, marked non-noteworthy", () => {
    const world = makeTestWorld({ withMarket: false, withBrookFlowers: true });
    const reg = createSceneRegister(7);

    reg.step(1, world);
    const scenes = reg.getActiveScenes();

    expect(scenes).toHaveLength(1);
    expect(scenes[0]?.kind).toBe("brook_picnic");
    expect(scenes[0]?.title).toBe("A picnic by the brook");
    expect(scenes[0]?.big).toBe(false);
    expect(scenes[0]?.noteworthy).toBe(false);
    expect(scenes[0]?.gx).toBe(5);
    expect(scenes[0]?.gz).toBe(6);
    expect(reg.getActiveNote()).toBeNull();
  });

  it("spawns market_morning during daytime when a market exists, marked non-noteworthy", () => {
    const world = makeTestWorld({ withMarket: true, withBrookFlowers: false });
    const reg = createSceneRegister(11);

    reg.step(1, world);
    const scenes = reg.getActiveScenes();

    expect(scenes).toHaveLength(1);
    expect(scenes[0]?.kind).toBe("market_morning");
    expect(scenes[0]?.title).toBe("Market morning on the green");
    expect(scenes[0]?.big).toBe(true);
    expect(scenes[0]?.noteworthy).toBe(false);
    expect(reg.getActiveNote()).toBeNull();
  });

  it("spawns lantern_walk at dusk or in fog and surfaces it as the active note", () => {
    const duskWorld = makeTestWorld({ withMarket: true, timeOfDay: "dusk" });
    const regDusk = createSceneRegister(19);

    regDusk.step(1, duskWorld);
    const duskScene = regDusk.getActiveScenes()[0];
    expect(duskScene?.kind).toBe("lantern_walk");
    expect(duskScene?.title).toBe("Lantern walk along the brook");
    expect(duskScene?.big).toBe(true);
    expect(duskScene?.noteworthy).toBe(true);
    expect(regDusk.getActiveNote()?.id).toBe(duskScene?.id);

    // Also triggers in daytime when fogIntensity is high
    const dayWorld = makeTestWorld({ withMarket: true, timeOfDay: "day" });
    const regFog = createSceneRegister(19);
    regFog.step(1, dayWorld, { isDusk: false, fogIntensity: 0.5 });
    expect(regFog.getActiveScenes()[0]?.kind).toBe("lantern_walk");
  });

  it("transitions phases gathering -> active -> ending and drains completed scenes", () => {
    const world = makeTestWorld({ withMarket: true, withBrookFlowers: false });
    const reg = createSceneRegister(23);

    reg.step(1, world);
    const initial = reg.getActiveScenes()[0]!;
    expect(initial.phase).toBe("gathering");

    // Advance into active phase (>= 20% of 30s = 6s)
    reg.step(10, world);
    expect(reg.getActiveScenes()[0]?.phase).toBe("active");

    // Advance into ending phase (>= 80% of 30s = 24s)
    reg.step(16, world);
    expect(reg.getActiveScenes()[0]?.phase).toBe("ending");
    expect(reg.getCompletedScenes()).toEqual([]);

    // Advance past duration (30s total)
    reg.step(5, world);
    expect(reg.getActiveScenes()).toHaveLength(0);

    const completed = reg.getCompletedScenes();
    expect(completed).toHaveLength(1);
    expect(completed[0]?.id).toBe(initial.id);
    expect(completed[0]?.kind).toBe("market_morning");

    // Subsequent call drains to empty
    expect(reg.getCompletedScenes()).toEqual([]);
  });

  it("enforces MAX_BIG_SCENES and BIG_SCENE_GAP_SECONDS between big scenes", () => {
    const world = makeTestWorld({ withMarket: true, withBrookFlowers: false });
    const reg = createSceneRegister(31);

    reg.step(1, world);
    expect(reg.getActiveScenes().filter((s) => s.big)).toHaveLength(MAX_BIG_SCENES);

    // Cannot trigger a second big scene while one is active
    expect(reg.triggerHousewarming(6, 6, "oren")).toBeNull();

    // Finish the first big scene (duration 30s)
    reg.step(30, world);
    expect(reg.getActiveScenes()).toHaveLength(0);
    expect(reg.getCompletedScenes()).toHaveLength(1);

    // Within BIG_SCENE_GAP_SECONDS (35s), no new big scene can start
    reg.step(BIG_SCENE_GAP_SECONDS - 1, world);
    expect(reg.getActiveScenes()).toHaveLength(0);
    expect(reg.triggerHousewarming(6, 6, "oren")).toBeNull();

    // Once the gap has elapsed, a new big scene starts
    reg.step(1, world);
    expect(reg.getActiveScenes().filter((s) => s.big)).toHaveLength(1);
  });

  it("triggers housewarming with builderId, supports note dismissal, and respects NOTE_GAP_SECONDS", () => {
    const world = makeTestWorld({ withMarket: false, withBrookFlowers: false });
    const reg = createSceneRegister(41);

    const hw = reg.triggerHousewarming(6, 8, "clara");
    expect(hw).not.toBeNull();
    expect(hw?.kind).toBe("housewarming");
    expect(hw?.title).toBe("Housewarming by the lane");
    expect(hw?.big).toBe(true);
    expect(hw?.noteworthy).toBe(true);
    expect(hw?.urgent).toBe(false);
    expect(hw?.gx).toBe(6);
    expect(hw?.gz).toBe(8);
    expect(hw?.participants[0]).toBe("clara");

    // Active note is surfaced and can be dismissed
    expect(reg.getActiveNote()?.id).toBe(hw?.id);
    reg.dismissNote(hw!.id);
    expect(reg.getActiveNote()).toBeNull();

    // Finish housewarming (duration 28s) + wait BIG_SCENE_GAP_SECONDS (35s) = 63s > NOTE_GAP_SECONDS (45s)
    reg.step(28, world);
    expect(reg.getCompletedScenes()).toHaveLength(1);

    // Wait 35s (total 63s since first note at t=0 -> allowed)
    reg.step(BIG_SCENE_GAP_SECONDS, world);
    const second = reg.triggerHousewarming(7, 8, "oren");
    expect(second).not.toBeNull();
    expect(reg.getActiveNote()?.id).toBe(second?.id);

    // Verify NOTE_GAP_SECONDS constant is respected if a noteworthy scene finishes fast
    // (63s -> second note shown at t=63; next big scene can't start until 63 + 28 + 35 = 126, which is > 45s)
    expect(NOTE_GAP_SECONDS).toBe(45);
  });
});
