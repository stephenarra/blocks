import { describe, expect, it } from "vitest";
import {
  AUTONOMOUS_BUILD_COOLDOWN_SECONDS,
  createErrandBoard,
  evaluateAutonomousBuildProposal,
  type WorldStore,
} from "../errandBoard";
import {
  tileKey,
  VILLAGE_GRID_SIZE,
  VILLAGE_SCHEMA_VERSION,
  type VillageBuilding,
  type VillageTile,
  type VillageWorld,
} from "../schema";

function makeTestWorld(overrides?: {
  tiles?: Record<string, VillageTile>;
  buildings?: Record<string, VillageBuilding>;
  seed?: number;
}): VillageWorld {
  const tiles: Record<string, VillageTile> = {};
  // Paint a 7x7 meadow island centered around (10, 10) surrounded by water.
  for (let gz = 7; gz <= 13; gz += 1) {
    for (let gx = 7; gx <= 13; gx += 1) {
      tiles[tileKey(gx, gz)] = {
        terrain: "meadow",
        elevation: 1,
        hasPath: gx === 10 && gz >= 9 && gz <= 11,
        hasWall: false,
        foliage: gx === 8 && gz === 10 ? "trees" : "none",
      };
    }
  }

  const buildings: Record<string, VillageBuilding> = {
    hall: {
      id: "hall",
      gx: 10,
      gz: 10,
      kind: "town_center",
      color: "terracotta",
      floors: 2,
      roofStyle: "gable",
      rotation: 0,
    },
  };

  return {
    version: VILLAGE_SCHEMA_VERSION,
    width: VILLAGE_GRID_SIZE,
    height: VILLAGE_GRID_SIZE,
    seed: overrides?.seed ?? 42,
    timeOfDay: "day",
    mode: "flow",
    tiles: { ...tiles, ...overrides?.tiles },
    buildings: overrides?.buildings ?? buildings,
  };
}

describe("errandBoard", () => {
  it("syncs physical WorldStores and aborts dead assignments when a building is erased", () => {
    const world = makeTestWorld();
    const board = createErrandBoard(7);

    board.sync(world);
    const initial = board.getSnapshot();
    const kinds = initial.stores.map((s) => s.kind).sort();
    expect(kinds).toEqual(["builder_tools", "driftwood_stack", "timber_pile"]);

    // Step briefly so Oren starts hauling timber to the hall timber_pile.
    board.step(0.5, world, { allowAutonomousBuild: false });
    expect(board.getSnapshot().assignments.oren?.kind).toBe("forage_timber");
    expect(board.getSnapshot().assignments.oren?.load).toBe("timber");

    // Erase the town hall: timber_pile and builder_tools disappear and Oren's
    // assignment is cleanly aborted so nothing floats or orphans.
    delete world.buildings.hall;
    board.sync(world);
    const afterErase = board.getSnapshot();
    expect(afterErase.stores.some((s) => s.kind === "timber_pile")).toBe(false);
    expect(afterErase.stores.some((s) => s.kind === "builder_tools")).toBe(
      false
    );
    expect(afterErase.assignments.oren).toBeUndefined();
  });

  it("forages timber (Oren) and driftwood (Milo) into their physical WorldStores", () => {
    const world = makeTestWorld();
    const board = createErrandBoard(11);

    // First step dispatches Oren and Milo; subsequent steps complete the haul.
    for (let i = 0; i < 8; i += 1) {
      board.step(0.5, world, { allowAutonomousBuild: false });
    }

    const snap = board.getSnapshot();
    const timberPile = snap.stores.find((s) => s.kind === "timber_pile");
    const driftwoodStack = snap.stores.find((s) => s.kind === "driftwood_stack");

    expect(timberPile?.items.includes("timber")).toBe(true);
    expect(driftwoodStack?.items.includes("driftwood")).toBe(true);
  });

  it("runs ladder + hod build reaction on player placement and returns tools to builder_tools", () => {
    const world = makeTestWorld();
    world.buildings.cottage1 = {
      id: "cottage1",
      gx: 11,
      gz: 10,
      kind: "cottage",
      color: "sage",
      floors: 1,
      roofStyle: "gable",
      rotation: 0,
    };

    const board = createErrandBoard(19);
    board.sync(world);
    board.notifyPlayerPlacement(11, 10, "cottage");

    // Dispatch reactions.
    board.step(0.5, world, { allowAutonomousBuild: false });
    const duringHaul = board.getSnapshot();
    const reactionWorkers = Object.values(duringHaul.assignments).filter(
      (a) => a?.kind === "build_reaction"
    );
    expect(reactionWorkers).toHaveLength(2);
    expect(reactionWorkers.map((a) => a?.load).sort()).toEqual([
      "hod",
      "ladder",
    ]);

    // While tools are checked out, builder_tools store should be empty.
    const toolsWhileOut = duringHaul.stores.find(
      (s) => s.kind === "builder_tools"
    );
    expect(toolsWhileOut?.items).toEqual([]);

    // Advance until hauling + working + returning complete.
    for (let i = 0; i < 20; i += 1) {
      board.step(0.5, world, { allowAutonomousBuild: false });
    }

    const afterDone = board.getSnapshot();
    expect(afterDone.buildReactions).toHaveLength(0);
    const toolsAfter = afterDone.stores.find((s) => s.kind === "builder_tools");
    expect(toolsAfter?.items.slice().sort()).toEqual(["hod", "ladder"]);
  });

  it("evaluates deterministic autonomous build proposals without overwriting occupied tiles", () => {
    const world = makeTestWorld();
    const stores: WorldStore[] = [
      {
        id: "store:timber_pile:10,10",
        kind: "timber_pile",
        gx: 10,
        gz: 10,
        capacity: 8,
        items: ["timber", "timber"],
      },
    ];

    // Before cooldown elapses -> null.
    expect(
      evaluateAutonomousBuildProposal(
        world,
        stores,
        [],
        AUTONOMOUS_BUILD_COOLDOWN_SECONDS - 1,
        5
      )
    ).toBeNull();

    // After cooldown -> deterministic valid open meadow tile.
    const a = evaluateAutonomousBuildProposal(
      world,
      stores,
      [],
      AUTONOMOUS_BUILD_COOLDOWN_SECONDS + 2,
      5
    );
    const b = evaluateAutonomousBuildProposal(
      world,
      stores,
      [],
      AUTONOMOUS_BUILD_COOLDOWN_SECONDS + 2,
      5
    );
    expect(a).not.toBeNull();
    expect(a).toEqual(b);

    const chosenTile = world.tiles[tileKey(a!.gx, a!.gz)];
    expect(chosenTile?.terrain).toBe("meadow");
    expect(chosenTile?.hasPath).toBe(false);
    expect(chosenTile?.hasWall).toBe(false);
    expect(world.buildings.hall?.gx === a!.gx && world.buildings.hall?.gz === a!.gz).toBe(
      false
    );
  });

  it("completes the full autonomous blueprint -> haul -> hammer -> drain lifecycle", () => {
    const world = makeTestWorld();
    const board = createErrandBoard(3);

    // Run enough deterministic time for foraging, cooldown (~80s), staking,
    // timber hauling, and hammering progress 0 -> 1.
    for (let i = 0; i < 220; i += 1) {
      board.step(0.5, world, { allowAutonomousBuild: true });
    }

    const completed = board.drainCompletedBlueprints();
    expect(completed.length).toBeGreaterThanOrEqual(1);
    expect(completed[0]?.completed).toBe(true);
    expect(completed[0]?.progress).toBe(1);
    expect(completed[0]!.timberDelivered).toBeGreaterThanOrEqual(
      completed[0]!.timberNeeded
    );

    // Draining clears the queue.
    expect(board.drainCompletedBlueprints()).toEqual([]);
  });

  it("supports Undo/Erase veto via cancelBlueprintAt and returns carried timber to its store", () => {
    const world = makeTestWorld();
    const board = createErrandBoard(9);

    // Advance until a blueprint is staked and a builder is hauling timber to it.
    let stakedBp: { gx: number; gz: number } | null = null;
    for (let i = 0; i < 220; i += 1) {
      board.step(0.5, world, { allowAutonomousBuild: true });
      const snap = board.getSnapshot();
      const activeBp = snap.blueprints[0];
      const hauling = Object.values(snap.assignments).find(
        (a) => a?.kind === "autonomous_build" && a.phase === "hauling"
      );
      if (activeBp && hauling) {
        stakedBp = { gx: activeBp.gx, gz: activeBp.gz };
        break;
      }
    }

    expect(stakedBp).not.toBeNull();
    const beforeCancel = board.getSnapshot();
    const woodBefore = beforeCancel.stores.reduce(
      (sum, s) =>
        sum +
        s.items.filter((it) => it === "timber" || it === "driftwood").length,
      0
    );

    const cancelled = board.cancelBlueprintAt(stakedBp!.gx, stakedBp!.gz);
    expect(cancelled).toBe(true);

    const afterCancel = board.getSnapshot();
    expect(afterCancel.blueprints).toHaveLength(0);
    expect(
      Object.values(afterCancel.assignments).some(
        (a) => a?.kind === "autonomous_build"
      )
    ).toBe(false);

    // Carried wood was returned to its WorldStore.
    const woodAfter = afterCancel.stores.reduce(
      (sum, s) =>
        sum +
        s.items.filter((it) => it === "timber" || it === "driftwood").length,
      0
    );
    expect(woodAfter).toBe(woodBefore + 1);
  });

  it("dispatches and completes a mend errand when notifyFogDampened is called", () => {
    const world = makeTestWorld();
    const board = createErrandBoard(23);
    board.sync(world);
    board.notifyFogDampened(11, 11);

    board.step(0.5, world, { allowAutonomousBuild: false });
    const active = Object.values(board.getSnapshot().assignments).find(
      (a) => a?.kind === "mend"
    );
    expect(active).toBeDefined();
    expect(["lantern", "plank"]).toContain(active?.load);

    for (let i = 0; i < 12; i += 1) {
      board.step(0.5, world, { allowAutonomousBuild: false });
    }
    expect(board.getSnapshot().mendSites).toHaveLength(0);
  });
});
