import { describe, expect, it } from "vitest";
import {
  ClientMessageSchema,
  DEFAULT_GAME_MODE_ID,
  DEFAULT_LAYER_ID,
  ServerMessageSchema,
  gameModeRegistry,
  generateRoomCode,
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
