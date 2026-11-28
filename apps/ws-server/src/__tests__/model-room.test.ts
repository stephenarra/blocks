import { describe, expect, it, vi, beforeEach } from "vitest";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as encoding from "lib0/encoding";
import {
  createEmptyEncodedDocument,
  decodeSceneState,
  decodeYDoc,
} from "@blocks/core";

import { ModelRoom, type Env } from "../model-room";

class FakeSocket {
  attachment: unknown = null;
  sent: Uint8Array[] = [];

  serializeAttachment(value: unknown) {
    this.attachment = value;
  }
  deserializeAttachment() {
    return this.attachment;
  }
  send(data: Uint8Array) {
    this.sent.push(data);
  }
}

const createMockDurableObjectState = () => {
  let storedData: Uint8Array | null = null;
  let storedRoomId: string | null = null;
  let storedDirty = 0;
  let alarmAt: number | null = null;
  const sockets: FakeSocket[] = [];

  const ctx = {
    storage: {
      sql: {
        exec: (query: string, ...bindings: unknown[]) => {
          if (query.includes("INSERT INTO yjs_state")) {
            storedData = bindings[0] as Uint8Array;
            return { toArray: () => [] };
          }
          if (query.includes("SELECT data FROM yjs_state")) {
            return {
              toArray: () => (storedData ? [{ data: storedData }] : []),
            };
          }
          if (query.includes("INSERT INTO room_meta")) {
            if (bindings[0] !== null && bindings[0] !== undefined) {
              storedRoomId = bindings[0] as string;
            }
            storedDirty = Number(bindings[1] ?? 0);
            return { toArray: () => [] };
          }
          if (query.includes("SELECT room_id, dirty FROM room_meta")) {
            return {
              toArray: () =>
                storedRoomId !== null || storedDirty !== 0
                  ? [{ room_id: storedRoomId, dirty: storedDirty }]
                  : [],
            };
          }
          return { toArray: () => [] };
        },
      },
      getAlarm: async () => alarmAt,
      setAlarm: async (ts: number) => {
        alarmAt = ts;
      },
    },
    acceptWebSocket: (ws: FakeSocket) => {
      sockets.push(ws);
    },
    getWebSockets: () => sockets,
    waitUntil: (promise: Promise<unknown>) => {
      void promise;
    },
  };

  return {
    ctx: ctx as unknown as DurableObjectState,
    sockets,
    getStoredData: () => storedData,
    getStoredMeta: () => ({ roomId: storedRoomId, dirty: Boolean(storedDirty) }),
    getAlarmAt: () => alarmAt,
  };
};

describe("ModelRoom Durable Object", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("hydrates from web app, applies Yjs sync update, persists to SQLite, and flushes on alarm", async () => {
    const initialBase64 = createEmptyEncodedDocument();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: initialBase64 }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), { status: 200 })
      );
    vi.stubGlobal("fetch", fetchMock);

    const mock = createMockDurableObjectState();
    const env: Env = {
      MODEL_ROOM: {} as DurableObjectNamespace,
      WEB_APP_URL: "https://blocks.example.com",
      SYNC_API_SECRET: "secret-123",
    };

    const room = new ModelRoom(mock.ctx, env);
    const ws = new FakeSocket();
    ws.serializeAttachment({ roomId: "model-1", clientIds: [] });
    mock.sockets.push(ws);

    // Client starts from initial doc and sends a Yjs sync update adding a cube
    const clientDoc = decodeYDoc(initialBase64);
    const root = clientDoc.getMap("cubes");
    const cubes = root.get("cubes") as Y.Map<unknown>;
    const cube = new Y.Map();
    cube.set("color", "#ff0000");
    cube.set("layer", "layer_1");
    const pos = new Y.Array<number>();
    pos.insert(0, [1, 2, 3]);
    cube.set("position", pos);
    cubes.set("cube-1", cube);

    const update = Y.encodeStateAsUpdate(clientDoc);
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, 0); // MESSAGE_SYNC
    syncProtocol.writeUpdate(enc, update);

    const msg = encoding.toUint8Array(enc);
    await room.webSocketMessage(
      ws as unknown as WebSocket,
      msg.buffer.slice(
        msg.byteOffset,
        msg.byteOffset + msg.byteLength
      ) as ArrayBuffer
    );

    // Hydrated from web app
    expect(fetchMock).toHaveBeenCalledWith(
      "https://blocks.example.com/api/internal/models/model-1/snapshot",
      expect.objectContaining({
        headers: { Authorization: "Bearer secret-123" },
      })
    );

    // Persisted immediately to DO SQLite and alarm scheduled
    expect(mock.getStoredData()).not.toBeNull();
    expect(mock.getAlarmAt()).not.toBeNull();

    // Alarm flushes snapshot back to web app
    await room.alarm();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const putCall = fetchMock.mock.calls[1]!;
    expect(putCall[0]).toBe(
      "https://blocks.example.com/api/internal/models/model-1/snapshot"
    );
    const body = JSON.parse(putCall[1].body as string) as { data: string };
    const decoded = decodeSceneState(body.data);
    expect(decoded.cubes["cube-1"]?.color).toBe("#ff0000");
    expect(decoded.cubes["cube-1"]?.position).toEqual([1, 2, 3]);
    expect(mock.getStoredMeta().dirty).toBe(false);
  });

  it("flushes persisted dirty state after Durable Object hibernation", async () => {
    const initialBase64 = createEmptyEncodedDocument();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: initialBase64 }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), { status: 200 })
      );
    vi.stubGlobal("fetch", fetchMock);

    const mock = createMockDurableObjectState();
    const env: Env = {
      MODEL_ROOM: {} as DurableObjectNamespace,
      WEB_APP_URL: "https://blocks.example.com",
      SYNC_API_SECRET: "secret-123",
    };

    // First instance receives an update then hibernates before alarm fires
    const room1 = new ModelRoom(mock.ctx, env);
    const ws = new FakeSocket();
    ws.serializeAttachment({ roomId: "model-hibernated", clientIds: [] });
    mock.sockets.push(ws);

    const clientDoc = decodeYDoc(initialBase64);
    const root = clientDoc.getMap("cubes");
    const cubes = root.get("cubes") as Y.Map<unknown>;
    const cube = new Y.Map();
    cube.set("color", "#00ff00");
    cube.set("layer", "layer_1");
    const pos = new Y.Array<number>();
    pos.insert(0, [2, 0, 2]);
    cube.set("position", pos);
    cubes.set("cube-hib", cube);

    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, 0);
    syncProtocol.writeUpdate(enc, Y.encodeStateAsUpdate(clientDoc));
    const msg = encoding.toUint8Array(enc);
    await room1.webSocketMessage(
      ws as unknown as WebSocket,
      msg.buffer.slice(
        msg.byteOffset,
        msg.byteOffset + msg.byteLength
      ) as ArrayBuffer
    );

    expect(mock.getStoredMeta()).toEqual({
      roomId: "model-hibernated",
      dirty: true,
    });

    // Simulate hibernation: brand-new ModelRoom instance with fresh memory, same SQLite storage
    const room2 = new ModelRoom(mock.ctx, env);
    await room2.alarm();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const putCall = fetchMock.mock.calls[1]!;
    expect(putCall[0]).toBe(
      "https://blocks.example.com/api/internal/models/model-hibernated/snapshot"
    );
    const body = JSON.parse(putCall[1].body as string) as { data: string };
    const decoded = decodeSceneState(body.data);
    expect(decoded.cubes["cube-hib"]?.color).toBe("#00ff00");
    expect(mock.getStoredMeta().dirty).toBe(false);
  });
});
