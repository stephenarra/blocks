import { describe, expect, it } from "vitest";
import {
  applyCommand,
  ClientMessageSchema,
  type Command,
  CONTRAPTION_ARENA_MODE_ID,
  DEFAULT_GAME_MODE_ID,
  DEFAULT_LAYER_ID,
  ServerMessageSchema,
  gameModeRegistry,
  getGameEngine,
  PARTY_GAMES,
  PARTY_HUB_MODE_ID,
  TOWER_DEFENSE_MODE_ID,
  generateRoomCode,
  getArenaSpawnSlot,
  getArenaDropPosition,
  GUIDE_RUNNER_MODE_ID,
  prepareArenaWorldCommand,
  getGameMode,
  isValidRoomCode,
  normalizeRoomCode,
  validateWorldCommandForSession,
} from "../index";

describe("@blocks/core multiplayer primitives", () => {
  it("generates and validates 4-character human-friendly room codes", () => {
    const code = generateRoomCode();
    expect(code).toHaveLength(4);
    expect(isValidRoomCode(code)).toBe(true);
    expect(normalizeRoomCode("  ab-cd ")).toBe("ABCD");
    expect(isValidRoomCode("O0I1")).toBe(false); // excludes ambiguous chars
    expect(isValidRoomCode("AB")).toBe(false);
  });

  it("registers pluggable game modes with valid initial 3D arenas", () => {
    const modes = gameModeRegistry.list();
    expect(modes.length).toBeGreaterThanOrEqual(2);

    const versus = getGameMode(DEFAULT_GAME_MODE_ID);
    const versusScene = versus.createInitialScene();
    expect(Object.keys(versusScene.parts).length).toBeGreaterThan(50);
    expect(versus.cooperative).toBe(false);

    const coop = getGameMode("coop_bridge");
    const coopScene = coop.createInitialScene();
    expect(Object.keys(coopScene.parts).length).toBeGreaterThan(20);
    expect(coop.cooperative).toBe(true);

    const arena = getGameMode(CONTRAPTION_ARENA_MODE_ID);
    const arenaScene = arena.createInitialScene();
    expect(Object.keys(arenaScene.parts).length).toBeGreaterThan(100);
    expect(arena.buildDurationSec).toBe(60);
    expect(arena.roles).toContain("player");

    const slot0 = getArenaSpawnSlot(0, 4);
    const slot2 = getArenaSpawnSlot(2, 4);
    expect(slot0.position[2]).toBeGreaterThan(0);
    expect(slot2.position[2]).toBeLessThan(0);
  });

  it("keeps the course anchored and drops independent cubes onto it", () => {
    const scene = getGameMode(DEFAULT_GAME_MODE_ID).createInitialScene();
    const floor = Object.values(scene.parts).find(({ position }) =>
      position[0] === 0 && position[1] === 0 && position[2] === 5
    );
    expect(floor?.props?.staticBody).toBe(true);
    const command: Command = {
      type: "add_parts",
      positions: [[0, 1, 5]],
      color: "#ff0000",
      layer: DEFAULT_LAYER_ID,
      props: { staticBody: false },
    };
    const first = prepareArenaWorldCommand(DEFAULT_GAME_MODE_ID, scene, command, 1000);
    if (!first || first.type !== "add_assembly") throw new Error("Expected a falling cube");
    applyCommand(scene, first);
    const firstDrop = scene.assemblies[first.assembly.id!]!;
    expect(getArenaDropPosition(firstDrop, 1000)).toEqual([0, 5, 5]);
    expect(getArenaDropPosition(firstDrop, 1500)).toEqual([0, 2, 5]);
    expect(getArenaDropPosition(firstDrop, 2000)).toEqual([0, 1, 5]);

    const second = prepareArenaWorldCommand(DEFAULT_GAME_MODE_ID, scene, command, 2000);
    if (!second || second.type !== "add_assembly") throw new Error("Expected a second cube");
    applyCommand(scene, second);
    expect(getArenaDropPosition(scene.assemblies[second.assembly.id!]!, 3000)).toEqual([0, 2, 5]);
    expect(Object.keys(scene.assemblies)).toHaveLength(2);
  });

  it("opens the selected guide gate without allowing course edits", () => {
    const mode = getGameMode(GUIDE_RUNNER_MODE_ID);
    const scene = mode.createInitialScene();
    const entries = Object.entries(scene.parts);
    const first = entries.find(([, part]) => part.props?.guideGate === "first")!;
    const second = entries.find(([, part]) => part.props?.guideGate === "second")!;
    const platform = entries.find(([, part]) => !part.props?.guideGate)!;
    const remove = (id: string) => prepareArenaWorldCommand(mode.id, scene, {
      type: "remove_parts",
      ids: [id],
    });
    expect(remove(platform[0])).toBeNull();

    const gate = remove(first[0]);
    expect(gate?.type).toBe("remove_parts");
    if (!gate) throw new Error("Expected a gate command");
    applyCommand(scene, gate);
    expect(Object.values(scene.parts).some((part) => part.props?.guideGate === "first")).toBe(false);
    expect(scene.parts[second[0]]).toBeDefined();
    expect(scene.parts[platform[0]]).toBeDefined();
    expect(mode.buildBudget).toBe(0);
  });

  it("separates the party hub from playable party games", () => {
    const hub = getGameMode(PARTY_HUB_MODE_ID);
    expect(getGameEngine(hub)).toBe("hub");
    expect(PARTY_GAMES.some((g) => g.id === PARTY_HUB_MODE_ID)).toBe(false);
    expect(PARTY_GAMES.map((g) => g.id)).toContain(TOWER_DEFENSE_MODE_ID);
    expect(getGameEngine(getGameMode(TOWER_DEFENSE_MODE_ID))).toBe("defense");
    expect(getGameEngine(getGameMode(CONTRAPTION_ARENA_MODE_ID))).toBe("voxel");
    for (const g of PARTY_GAMES) {
      expect(g.maxPlayers).toBeGreaterThanOrEqual(g.minPlayers);
    }
  });

  it("enforces role permissions and build budgets deterministically", () => {
    const addCmd = {
      type: "add_parts" as const,
      positions: [
        [0, 1, 0] as [number, number, number],
        [1, 1, 0] as [number, number, number],
      ],
      color: "#ff0000",
      layer: DEFAULT_LAYER_ID,
    };

    // Runner cannot mutate world
    expect(
      validateWorldCommandForSession("runner", "playing", addCmd, 20).allowed
    ).toBe(false);

    // Architect can mutate within budget during playing phase
    const ok = validateWorldCommandForSession("architect", "playing", addCmd, 20);
    expect(ok.allowed).toBe(true);
    expect(ok.cost).toBe(2);

    // Architect blocked when exceeding remaining budget
    const overBudget = validateWorldCommandForSession(
      "architect",
      "playing",
      addCmd,
      1
    );
    expect(overBudget.allowed).toBe(false);

    // Locked during countdown
    expect(
      validateWorldCommandForSession("architect", "countdown", addCmd, 20)
        .allowed
    ).toBe(false);
  });

  it("validates strict ClientMessage and ServerMessage wire payloads", () => {
    const parsedClient = ClientMessageSchema.parse({
      type: "entity_pose",
      pose: {
        position: [0, 2, 10],
        velocity: [0, 0, -4],
        yaw: 0,
        grounded: true,
        ts: 123456,
      },
    });
    expect(parsedClient.type).toBe("entity_pose");

    const parsedServer = ServerMessageSchema.parse({
      type: "pong",
      clientTs: 1000,
      serverTs: 1012,
    });
    expect(parsedServer.type).toBe("pong");
  });
});
