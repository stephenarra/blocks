import { describe, expect, it } from "vitest";
import {
  analyzeShip,
  getGameEngine,
  PARTY_GAMES,
  PARTY_HUB_MODE_ID,
  TOWER_DEFENSE_MODE_ID,
  CONTRAPTION_ARENA_MODE_ID,
  createInitialDefenseState,
  createShipSceneFromBlueprint,
  DEFAULT_LAYER_ID,
  DEFENSE_START_ENERGY,
  DEFENSE_TICK_DT,
  placeDefenseTower,
  SHIP_BLUEPRINTS,
  startDefenseMatch,
  stepDefenseState,
} from "@blocks/core";
import {
  createLocalPartySession,
  LOCAL_PARTY_PLAYER_ID,
  localApplyWorldCommand,
  localResetRound,
  localSetMode,
  localSetRole,
  localStartRound,
  localSubmitAssembly,
  localSwapRoles,
  localTickTimers,
  localTriggerEvent,
} from "@/lib/localPartyRoom";

describe("Games & Party Verification Suite", () => {
  it("switches roles between Architect and Runner and runs a full Architect vs. Runner round", () => {
    let session = createLocalPartySession("TEST", "architect_vs_runner");
    expect(session.room.players[LOCAL_PARTY_PLAYER_ID]?.role).toBe("architect");

    // Switch to Runner and back
    session = localSetRole(session, "runner");
    expect(session.room.players[LOCAL_PARTY_PLAYER_ID]?.role).toBe("runner");

    session = localSwapRoles(session);
    expect(session.room.players[LOCAL_PARTY_PLAYER_ID]?.role).toBe("architect");

    // Start round -> countdown -> playing
    const t0 = 10_000;
    session = localStartRound(session, t0);
    expect(session.room.phase).toBe("countdown");

    session = localTickTimers(session, (session.room.phaseEndsAt ?? t0) + 10);
    expect(session.room.phase).toBe("playing");

    // Architect places a block -> decrements build budget
    const beforeBudget = session.room.buildBudgetRemaining;
    const { session: afterBuild, error } = localApplyWorldCommand(session, {
      type: "add_parts",
      positions: [[0, 1, 5]],
      color: "#EF4444",
      layer: DEFAULT_LAYER_ID,
    });
    expect(error).toBeNull();
    expect(afterBuild.room.buildBudgetRemaining).toBe(beforeBudget - 1);

    // Switch to Runner and reach Goal Beacon -> wins round & increments score
    session = localSetRole(afterBuild, "runner");
    session = localTriggerEvent(session, "goal_reached");
    expect(session.room.phase).toBe("round_end");
    expect(session.room.lastResult?.winnerRole).toBe("runner");
    expect(session.room.players[LOCAL_PARTY_PLAYER_ID]?.score).toBe(1);

    // Reset back to lobby
    session = localResetRound(session);
    expect(session.room.phase).toBe("lobby");
  });

  it("switches cleanly across all built-in Party Modes and runs Build & Battle workshop -> arena", () => {
    // A new party lands in the hub, then the same group switches between every game
    let session = createLocalPartySession("BTL1");
    expect(session.room.modeId).toBe(PARTY_HUB_MODE_ID);
    expect(PARTY_GAMES.length).toBeGreaterThanOrEqual(4);
    expect(PARTY_GAMES.some((g) => g.id === TOWER_DEFENSE_MODE_ID)).toBe(true);
    for (const mode of PARTY_GAMES) {
      session = localSetMode(session, mode.id);
      expect(session.room.modeId).toBe(mode.id);
      expect(session.room.phase).toBe("lobby");
      expect(Object.keys(session.room.players)).toEqual([LOCAL_PARTY_PLAYER_ID]);
      if (getGameEngine(mode) === "voxel") {
        expect(Object.keys(session.scene.parts).length).toBeGreaterThan(0);
      } else {
        // Engine-backed games have no GameRoom round
        const started = localStartRound(session);
        expect(started.room.phase).toBe("lobby");
      }
    }
    session = localSetMode(session, PARTY_HUB_MODE_ID);
    expect(session.room.modeId).toBe(PARTY_HUB_MODE_ID);

    // Build & Battle lifecycle
    session = localSetMode(session, CONTRAPTION_ARENA_MODE_ID);
    expect(session.room.players[LOCAL_PARTY_PLAYER_ID]?.role).toBe("player");

    const t0 = 20_000;
    session = localStartRound(session, t0);
    expect(session.room.phase).toBe("building");

    const dart = createShipSceneFromBlueprint("dart").parts;
    session = localSubmitAssembly(session, "Test Viper", dart, t0 + 1000);
    expect(session.room.phase).toBe("countdown");
    expect(session.scene.assemblies[LOCAL_PARTY_PLAYER_ID]).toBeDefined();

    session = localTickTimers(session, (session.room.phaseEndsAt ?? t0) + 10);
    expect(session.room.phase).toBe("playing");

    // Surviving until timer expires awards victory
    session = localTickTimers(session, (session.room.phaseEndsAt ?? t0) + 10);
    expect(session.room.phase).toBe("round_end");
    expect(session.room.lastResult?.winnerPlayerId).toBe(LOCAL_PARTY_PLAYER_ID);
  });

  it("verifies 3D Tower Defense match progression and tower combat", () => {
    const state = createInitialDefenseState("DEF1");
    state.players.p1 = {
      id: "p1",
      name: "Defender",
      color: "#38BDF8",
      energy: DEFENSE_START_ENERGY,
      kills: 0,
      connected: true,
    };

    startDefenseMatch(state);
    expect(state.phase).toBe("playing");

    // Place a blaster tower on an open buildable tile adjacent to the path
    let placed = false;
    for (let x = -5; x <= 5 && !placed; x++) {
      for (let z = -5; z <= 5 && !placed; z++) {
        placed = Boolean(placeDefenseTower(state, "p1", "blaster", x, z));
      }
    }
    expect(placed).toBe(true);
    expect(Object.keys(state.towers).length).toBe(1);

    // Step simulation and verify enemies spawn & advance without throwing
    let sawEnemy = false;
    for (let i = 0; i < 200; i++) {
      stepDefenseState(state, DEFENSE_TICK_DT);
      if (state.enemies.length > 0) sawEnemy = true;
    }
    expect(sawEnemy).toBe(true);
  });

  it("verifies every Shipyard blueprint produces a valid, flyable spacecraft", () => {
    expect(SHIP_BLUEPRINTS.length).toBeGreaterThan(0);
    for (const bp of SHIP_BLUEPRINTS) {
      const scene = createShipSceneFromBlueprint(bp.id);
      const stats = analyzeShip(scene.parts);
      expect(stats.partCount).toBeGreaterThan(0);
      expect(stats.totalMass).toBeGreaterThan(0);
      expect(stats.totalThrust).toBeGreaterThan(0);
      expect(stats.totalHp).toBeGreaterThan(0);
    }
  });
});
