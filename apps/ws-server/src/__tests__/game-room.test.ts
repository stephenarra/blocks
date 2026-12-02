import { describe, expect, it } from "vitest";
import {
  CONTRAPTION_ARENA_MODE_ID,
  createInitialScrapyardSalvage,
  createScrapyardStarterParts,
  createShipSceneFromBlueprint,
  DEFAULT_LAYER_ID,
  PARTY_HUB_MODE_ID,
  SCRAPYARD_RUMBLE_MODE_ID,
  TOWER_DEFENSE_MODE_ID,
  GUIDE_RUNNER_MODE_ID,
  type ServerMessage,
} from "@blocks/core";
import { GameRoom } from "../game-room";

class FakeGameSocket {
  attachment: unknown = null;
  sent: ServerMessage[] = [];

  serializeAttachment(value: unknown) {
    this.attachment = value;
  }
  deserializeAttachment() {
    return this.attachment;
  }
  send(data: string) {
    this.sent.push(JSON.parse(data) as ServerMessage);
  }
}

const createMockGameDO = () => {
  let alarmAt: number | null = null;
  const sockets: FakeGameSocket[] = [];

  const ctx = {
    storage: {
      getAlarm: async () => alarmAt,
      setAlarm: async (ts: number) => {
        alarmAt = ts;
      },
      deleteAlarm: async () => {
        alarmAt = null;
      },
    },
    acceptWebSocket: (ws: FakeGameSocket) => {
      sockets.push(ws);
    },
    getWebSockets: () => sockets,
  };

  // Stub Cloudflare Workers WebSocketPair & 101 Response for Node Vitest
  (globalThis as unknown as { WebSocketPair: unknown }).WebSocketPair = class {
    0 = new FakeGameSocket();
    1 = new FakeGameSocket();
  };
  const OriginalResponse = globalThis.Response;
  (globalThis as unknown as { Response: unknown }).Response = class extends (
    OriginalResponse
  ) {
    constructor(body?: BodyInit | null, init?: ResponseInit & { webSocket?: unknown }) {
      if (init?.status === 101) {
        super(null, { status: 200 });
        return;
      }
      super(body, init);
    }
  };

  return {
    ctx: ctx as unknown as DurableObjectState,
    sockets,
    getAlarmAt: () => alarmAt,
  };
};

describe("GameRoom Durable Object", () => {
  it("assigns roles, relays ephemeral poses without echo, enforces world permissions, and hibernates on empty", async () => {
    const mock = createMockGameDO();
    const room = new GameRoom(mock.ctx);

    // Connect Player 1 (auto-assigned Architect)
    const wsReq = () =>
      new Request("https://ws.example.com/play/ABCD", {
        headers: { Upgrade: "websocket" },
      });

    await room.fetch(wsReq());
    await room.fetch(wsReq());

    expect(mock.sockets).toHaveLength(2);
    const architectWs = mock.sockets[0]!;
    const runnerWs = mock.sockets[1]!;

    // New parties land in the hub (no game running) with everyone as a "player"
    const welcome1 = architectWs.sent[0]!;
    expect(welcome1.type).toBe("welcome");
    if (welcome1.type === "welcome") {
      expect(welcome1.room.modeId).toBe(PARTY_HUB_MODE_ID);
      expect(welcome1.room.players[welcome1.playerId]?.role).toBe("player");
    }

    // Starting a round in the hub is a no-op
    architectWs.sent.length = 0;
    await room.webSocketMessage(
      architectWs as unknown as WebSocket,
      JSON.stringify({ type: "start_round" })
    );
    expect(mock.getAlarmAt()).toBeNull();

    // Picking a game keeps the group together and assigns roles
    await room.webSocketMessage(
      architectWs as unknown as WebSocket,
      JSON.stringify({ type: "set_mode", modeId: "architect_vs_runner" })
    );
    const picked = [...architectWs.sent]
      .reverse()
      .find((m) => m.type === "room_state");
    expect(picked?.type).toBe("room_state");
    if (picked?.type === "room_state") {
      expect(picked.room.modeId).toBe("architect_vs_runner");
      const roles = Object.values(picked.room.players).map((p) => p.role);
      expect(roles).toEqual(["architect", "runner"]);
    }

    // Channel 2: 20Hz entity_pose relays to peer ONLY (no echo to sender)
    architectWs.sent.length = 0;
    runnerWs.sent.length = 0;
    await room.webSocketMessage(
      runnerWs as unknown as WebSocket,
      JSON.stringify({
        type: "entity_pose",
        pose: {
          position: [0, 2, 8],
          velocity: [0, 0, -5],
          yaw: 0,
          grounded: true,
          ts: 1000,
        },
      })
    );
    expect(runnerWs.sent).toHaveLength(0);
    expect(architectWs.sent).toHaveLength(1);
    expect(architectWs.sent[0]?.type).toBe("entity_pose");

    // Start round: countdown -> alarm -> playing
    await room.webSocketMessage(
      architectWs as unknown as WebSocket,
      JSON.stringify({ type: "start_round" })
    );
    expect(mock.getAlarmAt()).not.toBeNull();
    await room.alarm(); // countdown -> playing

    // Runner attempting to build is rejected
    runnerWs.sent.length = 0;
    await room.webSocketMessage(
      runnerWs as unknown as WebSocket,
      JSON.stringify({
        type: "world_command",
        command: {
          type: "add_parts",
          positions: [[0, 1, 5]],
          color: "#ef4444",
          layer: DEFAULT_LAYER_ID,
        },
      })
    );
    expect(runnerWs.sent[0]?.type).toBe("error");

    // Architect placing a block succeeds, decrements budget, and broadcasts world_delta
    architectWs.sent.length = 0;
    runnerWs.sent.length = 0;
    await room.webSocketMessage(
      architectWs as unknown as WebSocket,
      JSON.stringify({
        type: "world_command",
        command: {
          type: "add_parts",
          positions: [[0, 1, 5]],
          color: "#ef4444",
          layer: DEFAULT_LAYER_ID,
        },
      })
    );
    expect(architectWs.sent[0]?.type).toBe("world_delta");
    expect(runnerWs.sent[0]?.type).toBe("world_delta");
    if (runnerWs.sent[0]?.type === "world_delta") {
      expect(runnerWs.sent[0].buildBudgetRemaining).toBe(39);
    }

    architectWs.sent.length = 0;
    runnerWs.sent.length = 0;
    await room.webSocketMessage(
      architectWs as unknown as WebSocket,
      JSON.stringify({
        type: "world_command",
        command: {
          type: "add_parts",
          positions: [[0, 1, 5]],
          color: "#ef4444",
          layer: DEFAULT_LAYER_ID,
          props: { staticBody: false },
        },
      })
    );
    const drop = runnerWs.sent[0];
    expect(drop).toEqual(architectWs.sent[0]);
    expect(drop).toMatchObject({
      type: "world_delta",
      command: { type: "add_assembly", assembly: { physicsMode: "dynamic" } },
      buildBudgetRemaining: 38,
    });

    // Runner reaching goal wins the round and cancels the alarm
    architectWs.sent.length = 0;
    await room.webSocketMessage(
      runnerWs as unknown as WebSocket,
      JSON.stringify({ type: "trigger_event", event: "goal_reached" })
    );
    expect(architectWs.sent[0]?.type).toBe("round_result");
    if (architectWs.sent[0]?.type === "round_result") {
      expect(architectWs.sent[0].result.winnerRole).toBe("runner");
    }
    expect(mock.getAlarmAt()).toBeNull();

    // Disconnecting all players cleans up and cancels alarms so DO hibernates at $0
    await room.webSocketClose(architectWs as unknown as WebSocket);
    mock.sockets.splice(0, 1);
    await room.webSocketClose(runnerWs as unknown as WebSocket);
    mock.sockets.splice(0, 1);
    expect(mock.getAlarmAt()).toBeNull();
  });

  it("runs Build & Battle (contraption_arena): workshop -> submit_assembly -> countdown -> battle -> last standing wins", async () => {
    const mock = createMockGameDO();
    const room = new GameRoom(mock.ctx);

    const wsReq = () =>
      new Request("https://ws.example.com/play/BOTS", {
        headers: { Upgrade: "websocket" },
      });

    await room.fetch(wsReq());
    await room.fetch(wsReq());

    const ws1 = mock.sockets[0]!;
    const ws2 = mock.sockets[1]!;

    // Switch to contraption_arena
    await room.webSocketMessage(
      ws1 as unknown as WebSocket,
      JSON.stringify({ type: "set_mode", modeId: CONTRAPTION_ARENA_MODE_ID })
    );

    // Start round -> enters "building" workshop phase
    ws1.sent.length = 0;
    await room.webSocketMessage(
      ws1 as unknown as WebSocket,
      JSON.stringify({ type: "start_round" })
    );
    const roomStateAfterStart = ws1.sent.find((m) => m.type === "room_state");
    expect(roomStateAfterStart?.type).toBe("room_state");
    if (roomStateAfterStart?.type === "room_state") {
      expect(roomStateAfterStart.room.phase).toBe("building");
    }

    // Both players submit their contraptions -> auto-advances to countdown
    const dartParts = createShipSceneFromBlueprint("dart").parts;
    await room.webSocketMessage(
      ws1 as unknown as WebSocket,
      JSON.stringify({
        type: "submit_assembly",
        name: "Viper One",
        parts: dartParts,
      })
    );
    ws1.sent.length = 0;
    await room.webSocketMessage(
      ws2 as unknown as WebSocket,
      JSON.stringify({
        type: "submit_assembly",
        name: "Iron Fang",
        parts: dartParts,
      })
    );
    const countdownState = ws1.sent.find(
      (m) => m.type === "room_state" && m.room.phase === "countdown"
    );
    expect(countdownState).toBeDefined();

    // Alarm advances countdown -> playing
    await room.alarm();

    // Blaster bolt relays to peer without echo
    ws1.sent.length = 0;
    ws2.sent.length = 0;
    await room.webSocketMessage(
      ws1 as unknown as WebSocket,
      JSON.stringify({
        type: "fire_bolt",
        bolt: {
          id: "b1",
          origin: [0, 2, 5],
          direction: [0, 0, -1],
          color: "#FACC15",
          ts: 1234,
        },
      })
    );
    expect(ws1.sent).toHaveLength(0);
    expect(ws2.sent).toHaveLength(1);
    expect(ws2.sent[0]?.type).toBe("fire_bolt");

    // Player 2 eliminated -> Player 1 wins the round
    ws1.sent.length = 0;
    await room.webSocketMessage(
      ws2 as unknown as WebSocket,
      JSON.stringify({ type: "trigger_event", event: "eliminated" })
    );
    const resultMsg = ws1.sent.find((m) => m.type === "round_result");
    expect(resultMsg?.type).toBe("round_result");
    if (resultMsg?.type === "round_result") {
      expect(resultMsg.result.winnerRole).toBe("player");
      expect(resultMsg.result.winnerPlayerId).toBeTruthy();
    }
  });

  it("keeps the group together while switching games, and resets when empty", async () => {
    const mock = createMockGameDO();
    const room = new GameRoom(mock.ctx);
    const wsReq = () =>
      new Request("https://ws.example.com/play/TEAM", {
        headers: { Upgrade: "websocket" },
      });
    await room.fetch(wsReq());
    await room.fetch(wsReq());
    const ws1 = mock.sockets[0]!;
    const ws2 = mock.sockets[1]!;

    const lastRoom = (ws: FakeGameSocket) => {
      const msg = [...ws.sent].reverse().find((m) => m.type === "room_state");
      return msg?.type === "room_state" ? msg.room : null;
    };

    const switchTo = async (modeId: string) => {
      await room.webSocketMessage(
        ws1 as unknown as WebSocket,
        JSON.stringify({ type: "set_mode", modeId })
      );
      return lastRoom(ws2)!;
    };

    for (const modeId of [
      CONTRAPTION_ARENA_MODE_ID,
      TOWER_DEFENSE_MODE_ID,
      GUIDE_RUNNER_MODE_ID,
      PARTY_HUB_MODE_ID,
    ]) {
      const state = await switchTo(modeId);
      expect(state.modeId).toBe(modeId);
      expect(state.phase).toBe("lobby");
      // Same two members every time: nobody re-joined
      expect(Object.keys(state.players)).toHaveLength(2);
    }

    await switchTo(GUIDE_RUNNER_MODE_ID);
    const guideScene = [...ws2.sent].reverse().find((msg) => msg.type === "scene_reset");
    if (guideScene?.type !== "scene_reset") throw new Error("Expected the guide course");
    const gateId = Object.keys(guideScene.scene.parts).find(
      (id) => guideScene.scene.parts[id]?.props?.guideGate === "first"
    );
    expect(gateId).toBeDefined();
    await room.webSocketMessage(ws1 as unknown as WebSocket, JSON.stringify({
      type: "cursor_pose",
      cursor: { position: [0, 1, 9], partKind: "guide" },
    }));
    expect(ws2.sent[ws2.sent.length - 1]).toMatchObject({
      type: "cursor_pose",
      cursor: { position: [0, 1, 9], partKind: "guide" },
    });
    await room.webSocketMessage(ws1 as unknown as WebSocket, JSON.stringify({
      type: "world_command",
      command: { type: "remove_parts", ids: [gateId] },
    }));
    const gateDelta = ws2.sent[ws2.sent.length - 1];
    expect(gateDelta).toMatchObject({ type: "world_delta", command: { type: "remove_parts" } });
    if (gateDelta?.type !== "world_delta" || gateDelta.command.type !== "remove_parts") {
      throw new Error("Expected the opened gate to sync");
    }
    expect(gateDelta.command.ids.length).toBeGreaterThan(1);
    expect(gateDelta.command.ids.every((id) =>
      guideScene.scene.parts[id]?.props?.guideGate === "first"
    )).toBe(true);

    // Tower Defense has no GameRoom round
    await switchTo(TOWER_DEFENSE_MODE_ID);
    await room.webSocketMessage(
      ws1 as unknown as WebSocket,
      JSON.stringify({ type: "start_round" })
    );
    expect(mock.getAlarmAt()).toBeNull();

    // Everyone leaves -> the next party starts fresh in the hub
    await room.webSocketClose(ws1 as unknown as WebSocket);
    mock.sockets.splice(0, 1);
    await room.webSocketClose(ws2 as unknown as WebSocket);
    mock.sockets.splice(0, 1);
    await room.fetch(wsReq());
    const welcome = mock.sockets[0]!.sent[0]!;
    expect(welcome.type).toBe("welcome");
    if (welcome.type === "welcome") {
      expect(welcome.room.modeId).toBe(PARTY_HUB_MODE_ID);
    }
  });

  it("authoritatively resolves first-claim-wins salvage, relays magnet_pulse, and computes Biggest Frankenstein Build in Scrapyard Rumble", async () => {
    const mock = createMockGameDO();
    const room = new GameRoom(mock.ctx);
    const wsReq = () =>
      new Request("https://ws.example.com/play/SCRP", {
        headers: { Upgrade: "websocket" },
      });

    await room.fetch(wsReq());
    await room.fetch(wsReq());
    const ws1 = mock.sockets[0]!;
    const ws2 = mock.sockets[1]!;

    const p1Id =
      ws1.sent[0]?.type === "welcome" ? ws1.sent[0].playerId : "unknown_1";
    const p2Id =
      ws2.sent[0]?.type === "welcome" ? ws2.sent[0].playerId : "unknown_2";

    // Switch to Scrapyard Rumble & start round (25s workshop -> countdown -> playing)
    await room.webSocketMessage(
      ws1 as unknown as WebSocket,
      JSON.stringify({ type: "set_mode", modeId: SCRAPYARD_RUMBLE_MODE_ID })
    );
    await room.webSocketMessage(
      ws1 as unknown as WebSocket,
      JSON.stringify({ type: "start_round" })
    );

    const starter = createScrapyardStarterParts();
    await room.webSocketMessage(
      ws1 as unknown as WebSocket,
      JSON.stringify({ type: "submit_assembly", name: "Rig One", parts: starter })
    );
    await room.webSocketMessage(
      ws2 as unknown as WebSocket,
      JSON.stringify({ type: "submit_assembly", name: "Rig Two", parts: starter })
    );

    // Countdown alarm -> playing (seeds initial scrap piles)
    ws1.sent.length = 0;
    ws2.sent.length = 0;
    await room.alarm();

    const initialSpawns = ws1.sent.filter((m) => m.type === "salvage_spawn");
    expect(initialSpawns.length).toBeGreaterThanOrEqual(6);

    // Spawn a sheared salvage pickup owned by p1 with a future cooldown
    const customPickup = {
      ...createInitialScrapyardSalvage(Date.now())[0]!,
      id: "sheared_saw_99",
      ownerId: p1Id,
      ownerPickupCooldownUntil: Date.now() + 60_000,
    };
    ws1.sent.length = 0;
    ws2.sent.length = 0;
    await room.webSocketMessage(
      ws1 as unknown as WebSocket,
      JSON.stringify({ type: "salvage_spawn", pickup: customPickup })
    );
    expect(ws2.sent.some((m) => m.type === "salvage_spawn" && m.pickup.id === "sheared_saw_99")).toBe(true);

    // Owner (p1) cannot immediately re-claim during cooldown
    ws1.sent.length = 0;
    ws2.sent.length = 0;
    await room.webSocketMessage(
      ws1 as unknown as WebSocket,
      JSON.stringify({
        type: "salvage_claim",
        salvageId: "sheared_saw_99",
        socketPosition: [1, 0, 0],
        rotation: [0, 0, 0],
      })
    );
    expect(ws1.sent.filter((m) => m.type === "salvage_claim")).toHaveLength(0);

    // Rival (p2) claims it first -> wins authoritatively!
    await room.webSocketMessage(
      ws2 as unknown as WebSocket,
      JSON.stringify({
        type: "salvage_claim",
        salvageId: "sheared_saw_99",
        socketPosition: [1, 0, 0],
        rotation: [0, 0, 0],
      })
    );
    const claims1 = ws1.sent.filter((m) => m.type === "salvage_claim");
    expect(claims1).toHaveLength(1);
    if (claims1[0]?.type === "salvage_claim") {
      expect(claims1[0].claimerId).toBe(p2Id);
      expect(claims1[0].salvageId).toBe("sheared_saw_99");
      expect(claims1[0].assemblyPartCount).toBe(Object.keys(starter).length + 1);
    }

    // Second claim for the same salvageId is rejected (first-claim-wins)
    ws1.sent.length = 0;
    ws2.sent.length = 0;
    await room.webSocketMessage(
      ws2 as unknown as WebSocket,
      JSON.stringify({
        type: "salvage_claim",
        salvageId: "sheared_saw_99",
        socketPosition: [-1, 0, 0],
        rotation: [0, 0, 0],
      })
    );
    expect(ws1.sent.filter((m) => m.type === "salvage_claim")).toHaveLength(0);
    expect(ws2.sent.filter((m) => m.type === "salvage_claim")).toHaveLength(0);

    // magnet_pulse relays to peer without echo
    ws1.sent.length = 0;
    ws2.sent.length = 0;
    await room.webSocketMessage(
      ws1 as unknown as WebSocket,
      JSON.stringify({
        type: "magnet_pulse",
        pulse: { origin: [0, 2, 0], radius: 9, strength: 18, ts: Date.now() },
      })
    );
    expect(ws1.sent.filter((m) => m.type === "magnet_pulse")).toHaveLength(0);
    expect(ws2.sent.filter((m) => m.type === "magnet_pulse")).toHaveLength(1);

    // Round ends by timer -> p2 wins (heavier/more salvaged) & gets Biggest Frankenstein Build highlight!
    ws1.sent.length = 0;
    await room.alarm();
    const roundRes = ws1.sent.find((m) => m.type === "round_result");
    expect(roundRes?.type).toBe("round_result");
    if (roundRes?.type === "round_result") {
      expect(roundRes.result.winnerPlayerId).toBe(p2Id);
      expect(roundRes.result.frankensteinHighlight?.playerId).toBe(p2Id);
      expect(roundRes.result.frankensteinHighlight?.salvagedCount).toBe(1);
    }
  });
});

