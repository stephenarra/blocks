import { describe, expect, it } from "vitest";
import {
  CONTRAPTION_ARENA_MODE_ID,
  createInitialScrapyardSalvage,
  createRoomEngineState,
  createScrapyardStarterParts,
  createShipSceneFromBlueprint,
  DEFAULT_LAYER_ID,
  PARTY_HUB_MODE_ID,
  roomAddPlayer,
  roomApplyWorldCommand,
  roomAttachSalvage,
  roomClaimSalvage,
  roomJoinPlayer,
  roomRemovePlayer,
  roomResetRound,
  roomSetMode,
  roomSetRole,
  roomSpawnSalvage,
  roomStartRound,
  roomSubmitAssembly,
  roomSwapRoles,
  roomTickTimers,
  roomTriggerEvent,
  SCRAPYARD_RUMBLE_MODE_ID,
  TOWER_DEFENSE_MODE_ID,
} from "../index";

describe("roomEngine (pure party room state machine)", () => {
  it("initializes normalized room state, assigns roles, swaps roles, and resets to hub when empty", () => {
    const initial = createRoomEngineState("ab!cd");
    expect(initial.room.code).toBe("ABCD");
    expect(initial.room.modeId).toBe(PARTY_HUB_MODE_ID);
    expect(initial.room.phase).toBe("lobby");

    // Hub mode assigns "player" to everyone
    const p1Res = roomAddPlayer(initial, { id: "p1", name: "Alice" });
    expect(p1Res.player.role).toBe("player");
    expect(p1Res.state.room.hostId).toBe("p1");
    // Pure immutability check
    expect(Object.keys(initial.room.players)).toHaveLength(0);

    const p2Res = roomAddPlayer(p1Res.state, { id: "p2", name: "Bob" });
    expect(p2Res.player.role).toBe("player");

    // Switching to Architect vs. Runner assigns asymmetric roles
    const switched = roomSetMode(p2Res.state, "architect_vs_runner");
    expect(switched.alarmAt).toBeNull();
    expect(switched.state.room.players.p1?.role).toBe("architect");
    expect(switched.state.room.players.p2?.role).toBe("runner");
    expect(switched.broadcast.map((m) => m.type)).toEqual([
      "scene_reset",
      "room_state",
    ]);

    // Join updates display name and preferred role
    const joined = roomJoinPlayer(switched.state, "p2", "Bobby", "runner");
    expect(joined.state.room.players.p2?.name).toBe("Bobby");

    // Swap roles flips architect <-> runner
    const swapped = roomSwapRoles(joined.state);
    expect(swapped.state.room.players.p1?.role).toBe("runner");
    expect(swapped.state.room.players.p2?.role).toBe("architect");

    // Explicit set role
    const setBack = roomSetRole(swapped.state, "p1", "architect");
    expect(setBack.state.room.players.p1?.role).toBe("architect");

    // Removing host hands off hostId; removing last player resets to hub and clears alarm
    const afterP1Leaves = roomRemovePlayer(setBack.state, "p1");
    expect(afterP1Leaves.state.room.hostId).toBe("p2");
    expect(afterP1Leaves.broadcast).toHaveLength(1);

    const afterP2Leaves = roomRemovePlayer(afterP1Leaves.state, "p2");
    expect(afterP2Leaves.state.room.modeId).toBe(PARTY_HUB_MODE_ID);
    expect(afterP2Leaves.state.room.hostId).toBeNull();
    expect(afterP2Leaves.alarmAt).toBeNull();
  });

  it("ignores start_round for non-voxel engine modes and runs full Architect vs. Runner lifecycle", () => {
    let state = createRoomEngineState("GAME");
    state = roomAddPlayer(state, { id: "p1" }).state;
    state = roomAddPlayer(state, { id: "p2" }).state;

    // Hub and Tower Defense have no GameRoom round
    expect(roomStartRound(state, 1000).changed).toBe(false);
    const td = roomSetMode(state, TOWER_DEFENSE_MODE_ID).state;
    expect(roomStartRound(td, 1000).changed).toBe(false);

    // Switch to architect_vs_runner and start round
    state = roomSetMode(state, "architect_vs_runner").state;
    const started = roomStartRound(state, 10_000);
    expect(started.changed).toBe(true);
    expect(started.state.room.phase).toBe("countdown");
    expect(started.alarmAt).toBeGreaterThan(10_000);

    // Ticking before phaseEndsAt is a no-op returning the exact same state ref
    const earlyTick = roomTickTimers(started.state, 10_050);
    expect(earlyTick.changed).toBe(false);
    expect(earlyTick.state).toBe(started.state);

    // Ticking past countdown enters playing
    const playing = roomTickTimers(
      started.state,
      (started.alarmAt ?? 10_000) + 1
    );
    expect(playing.state.room.phase).toBe("playing");
    expect(playing.alarmAt).toBeGreaterThan(started.alarmAt ?? 0);

    // Runner cannot place blocks
    const runnerAttempt = roomApplyWorldCommand(playing.state, "p2", {
      type: "add_parts",
      positions: [[0, 1, 5]],
      color: "#EF4444",
      layer: DEFAULT_LAYER_ID,
    });
    expect(runnerAttempt.changed).toBe(false);
    expect(runnerAttempt.reply?.type).toBe("error");

    // Architect places a block -> decrements budget & emits world_delta
    const beforeBudget = playing.state.room.buildBudgetRemaining;
    const built = roomApplyWorldCommand(playing.state, "p1", {
      type: "add_parts",
      positions: [[0, 1, 5]],
      color: "#EF4444",
      layer: DEFAULT_LAYER_ID,
    });
    expect(built.changed).toBe(true);
    expect(built.state.room.buildBudgetRemaining).toBe(beforeBudget - 1);
    expect(built.broadcast[0]?.type).toBe("world_delta");

    // Runner reaches goal -> round_end, score incremented, alarm cleared
    const finished = roomTriggerEvent(built.state, "p2", "goal_reached");
    expect(finished.state.room.phase).toBe("round_end");
    expect(finished.alarmAt).toBeNull();
    expect(finished.state.room.lastResult?.winnerPlayerId).toBe("p2");
    expect(finished.state.room.players.p2?.score).toBe(1);

    // Reset back to lobby
    const reset = roomResetRound(finished.state);
    expect(reset.state.room.phase).toBe("lobby");
    expect(reset.alarmAt).toBeNull();
  });

  it("handles Contraption Arena workshop submission, countdown, and elimination", () => {
    let state = createRoomEngineState("BOTS", CONTRAPTION_ARENA_MODE_ID);
    state = roomAddPlayer(state, { id: "p1", name: "Alpha" }).state;
    state = roomAddPlayer(state, { id: "p2", name: "Beta" }).state;

    const started = roomStartRound(state, 20_000);
    expect(started.state.room.phase).toBe("building");

    // Reject empty assembly
    const emptyRes = roomSubmitAssembly(started.state, "p1", "Empty", {});
    expect(emptyRes.changed).toBe(false);
    expect(emptyRes.reply?.type).toBe("error");

    const dart = createShipSceneFromBlueprint("dart").parts;
    const sub1 = roomSubmitAssembly(started.state, "p1", "Viper", dart, 21_000);
    expect(sub1.state.room.phase).toBe("building");
    expect(sub1.state.room.players.p1?.ready).toBe(true);

    // Second player submitting triggers countdown for all players
    const sub2 = roomSubmitAssembly(sub1.state, "p2", "Fang", dart, 22_000);
    expect(sub2.state.room.phase).toBe("countdown");
    expect(sub2.alarmAt).toBeGreaterThan(22_000);

    // Force-tick countdown -> playing
    const playing = roomTickTimers(sub2.state, 25_000, { force: true });
    expect(playing.state.room.phase).toBe("playing");

    // Submitting during playing is locked
    const locked = roomSubmitAssembly(playing.state, "p1", "Late", dart);
    expect(locked.reply?.type).toBe("error");

    // Eliminating p2 awards victory to p1
    const win = roomTriggerEvent(playing.state, "p2", "eliminated");
    expect(win.state.room.phase).toBe("round_end");
    expect(win.state.room.lastResult?.winnerPlayerId).toBe("p1");
    expect(win.state.room.players.p1?.score).toBe(1);
  });

  it("handles Scrapyard Rumble salvage spawning, cooldown, first-claim-wins, direct attach, and Frankenstein tie-break", () => {
    let state = createRoomEngineState("SCRP", SCRAPYARD_RUMBLE_MODE_ID);
    state = roomAddPlayer(state, { id: "p1", name: "Scrap1" }).state;
    state = roomAddPlayer(state, { id: "p2", name: "Scrap2" }).state;
    state = roomStartRound(state, 1000).state;

    const starter = createScrapyardStarterParts();
    state = roomSubmitAssembly(state, "p1", "Rig 1", starter, 2000).state;
    state = roomSubmitAssembly(state, "p2", "Rig 2", starter, 2000).state;

    // Countdown -> playing seeds initial salvage pickups
    const playing = roomTickTimers(state, 5000, { force: true });
    expect(playing.state.room.phase).toBe("playing");
    expect(Object.keys(playing.state.activeSalvage).length).toBeGreaterThanOrEqual(6);

    // Spawn custom pickup owned by p1 with cooldown until 60_000
    const customPickup = {
      ...createInitialScrapyardSalvage(5000)[0]!,
      id: "sheared_1",
      ownerId: "p1",
      ownerPickupCooldownUntil: 60_000,
    };
    const spawned = roomSpawnSalvage(playing.state, "p1", customPickup);
    expect(spawned.changed).toBe(true);
    expect(spawned.state.activeSalvage.sheared_1).toBeDefined();

    // Owner blocked during cooldown
    const blocked = roomClaimSalvage(
      spawned.state,
      "p1",
      "sheared_1",
      [1, 0, 0],
      [0, 0, 0],
      10_000
    );
    expect(blocked.changed).toBe(false);

    // Rival claims first -> wins
    const claimed = roomClaimSalvage(
      spawned.state,
      "p2",
      "sheared_1",
      [1, 0, 0],
      [0, 0, 0],
      10_000
    );
    expect(claimed.changed).toBe(true);
    expect(claimed.state.activeSalvage.sheared_1).toBeUndefined();
    expect(claimed.state.salvagedCountByPlayer.p2).toBe(1);

    // Second claim loses (first-claim-wins)
    const duplicate = roomClaimSalvage(
      claimed.state,
      "p1",
      "sheared_1",
      [-1, 0, 0],
      [0, 0, 0],
      70_000
    );
    expect(duplicate.changed).toBe(false);

    // Direct attach helper also increments salvaged count & attaches part
    const directAttached = roomAttachSalvage(
      claimed.state,
      "p2",
      "local_part_1",
      customPickup.part
    );
    expect(directAttached.changed).toBe(true);
    expect(directAttached.state.salvagedCountByPlayer.p2).toBe(2);

    // Timer expiry picks p2 as Biggest Frankenstein winner
    const ended = roomTickTimers(directAttached.state, 200_000, { force: true });
    expect(ended.state.room.phase).toBe("round_end");
    expect(ended.state.room.lastResult?.winnerPlayerId).toBe("p2");
    expect(ended.state.room.lastResult?.frankensteinHighlight?.playerId).toBe("p2");
    expect(ended.state.room.lastResult?.frankensteinHighlight?.salvagedCount).toBe(2);
  });
});
