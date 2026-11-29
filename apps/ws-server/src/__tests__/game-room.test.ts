import { describe, expect, it } from "vitest";
import { DEFAULT_LAYER_ID, type ServerMessage } from "@blocks/core";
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

    const welcome1 = architectWs.sent[0]!;
    const welcome2 = runnerWs.sent[0]!;
    expect(welcome1.type).toBe("welcome");
    expect(welcome2.type).toBe("welcome");
    if (welcome1.type === "welcome" && welcome2.type === "welcome") {
      expect(welcome1.room.players[welcome1.playerId]?.role).toBe("architect");
      expect(welcome2.room.players[welcome2.playerId]?.role).toBe("runner");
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
});
