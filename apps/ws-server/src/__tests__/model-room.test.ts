import { describe, expect, it, vi, beforeEach } from "vitest";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as encoding from "lib0/encoding";
import {
  applyCommandToYDoc,
  createEmptyEncodedDocument,
  decodeSceneState,
  decodeYDoc,
  DEFAULT_LAYER_ID,
  getPartySandboxRoomId,
  readSceneStateFromYDoc,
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
  let storedFlushRetries = 0;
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
            storedFlushRetries = Number(bindings[2] ?? 0);
            return { toArray: () => [] };
          }
          if (query.includes("SELECT room_id, dirty")) {
            return {
              toArray: () =>
                storedRoomId !== null || storedDirty !== 0
                  ? [
                      {
                        room_id: storedRoomId,
                        dirty: storedDirty,
                        flush_retries: storedFlushRetries,
                      },
                    ]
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
    clearAlarm: () => {
      alarmAt = null;
    },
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

    // Client starts from initial doc and sends a Yjs sync update adding a part
    const clientDoc = decodeYDoc(initialBase64);
    const added = applyCommandToYDoc(clientDoc, {
      type: "add_parts",
      positions: [[1, 2, 3]],
      color: "#ff0000",
      layer: DEFAULT_LAYER_ID,
    });
    const partId = added.createdPartIds[0]!;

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
    expect(decoded.parts[partId]?.color).toBe("#ff0000");
    expect(decoded.parts[partId]?.position).toEqual([1, 2, 3]);
    expect(mock.getStoredMeta().dirty).toBe(false);
  });

  it("seeds a party sandbox once and persists shared edits without a model snapshot", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const mock = createMockDurableObjectState();
    const env: Env = {
      MODEL_ROOM: {} as DurableObjectNamespace,
      WEB_APP_URL: "https://blocks.example.com",
      SYNC_API_SECRET: "test-secret",
    };
    const roomId = getPartySandboxRoomId("ABCD");
    const status = new Request(`https://sync.example.com/${roomId}/status`);
    const room = new ModelRoom(mock.ctx, env);
    await room.fetch(status);

    const clientDoc = new Y.Doc();
    Y.applyUpdate(clientDoc, mock.getStoredData()!);
    expect(readSceneStateFromYDoc(clientDoc).parts.ramp_slope?.kind).toBe("wedge");
    const { createdPartIds } = applyCommandToYDoc(clientDoc, {
      type: "add_parts",
      positions: [[4, 1, 0]],
      color: "#ff0000",
      layer: DEFAULT_LAYER_ID,
    });

    const sender = new FakeSocket();
    sender.serializeAttachment({ roomId, clientIds: [] });
    const peer = new FakeSocket();
    mock.sockets.push(sender, peer);
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, 0);
    syncProtocol.writeUpdate(encoder, Y.encodeStateAsUpdate(clientDoc));
    await room.webSocketMessage(
      sender as unknown as WebSocket,
      Uint8Array.from(encoding.toUint8Array(encoder)).buffer
    );
    expect(peer.sent).toHaveLength(1);

    const reloaded = new ModelRoom(mock.ctx, env);
    await reloaded.fetch(status);
    const restoredDoc = new Y.Doc();
    Y.applyUpdate(restoredDoc, mock.getStoredData()!);
    expect(readSceneStateFromYDoc(restoredDoc).parts[createdPartIds[0]!]?.position)
      .toEqual([4, 1, 0]);
    expect(mock.getAlarmAt()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    restoredDoc.destroy();
    clientDoc.destroy();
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
    const added = applyCommandToYDoc(clientDoc, {
      type: "add_parts",
      positions: [[2, 0, 2]],
      color: "#00ff00",
      layer: DEFAULT_LAYER_ID,
    });
    const partId = added.createdPartIds[0]!;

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
    expect(decoded.parts[partId]?.color).toBe("#00ff00");
    expect(mock.getStoredMeta().dirty).toBe(false);
  });

  it("re-flushes when a new edit arrives while a snapshot PUT is in flight", async () => {
    const initialBase64 = createEmptyEncodedDocument();
    let resolveFirstPut!: (res: Response) => void;
    const firstPutPromise = new Promise<Response>((resolve) => {
      resolveFirstPut = resolve;
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: initialBase64 }), { status: 200 })
      )
      .mockReturnValueOnce(firstPutPromise)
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
    ws.serializeAttachment({ roomId: "model-race", clientIds: [] });
    mock.sockets.push(ws);

    const sendPart = async (
      clientDoc: Y.Doc,
      pos: [number, number, number],
      color: string
    ) => {
      const added = applyCommandToYDoc(clientDoc, {
        type: "add_parts",
        positions: [pos],
        color,
        layer: DEFAULT_LAYER_ID,
      });

      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, 0);
      syncProtocol.writeUpdate(enc, Y.encodeStateAsUpdate(clientDoc));
      const msg = encoding.toUint8Array(enc);
      await room.webSocketMessage(
        ws as unknown as WebSocket,
        msg.buffer.slice(
          msg.byteOffset,
          msg.byteOffset + msg.byteLength
        ) as ArrayBuffer
      );
      return added.createdPartIds[0]!;
    };

    const clientDoc = decodeYDoc(initialBase64);
    const idA = await sendPart(clientDoc, [1, 0, 0], "#111111");

    // Start alarm flush (first PUT is now in flight)
    const alarmPromise = room.alarm();
    await Promise.resolve();

    // Second edit arrives while first PUT is still in flight
    const idB = await sendPart(clientDoc, [2, 0, 0], "#222222");

    // Complete first PUT; flushLoop should detect version changed and send a second PUT
    resolveFirstPut(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await alarmPromise;

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const finalPut = fetchMock.mock.calls[2]!;
    const body = JSON.parse(finalPut[1].body as string) as { data: string };
    const decoded = decodeSceneState(body.data);
    expect(decoded.parts[idA]?.color).toBe("#111111");
    expect(decoded.parts[idB]?.color).toBe("#222222");
    expect(mock.getStoredMeta().dirty).toBe(false);

    // Verify GET /<roomId>/status reports clean diagnostic state
    const statusRes = await room.fetch(
      new Request("https://ws.example.com/model-race/status", {
        method: "GET",
      })
    );
    expect(statusRes.status).toBe(200);
    const statusBody = (await statusRes.json()) as {
      roomId: string;
      dirty: boolean;
      hasData: boolean;
      lastFlushStatus: number;
    };
    expect(statusBody.roomId).toBe("model-race");
    expect(statusBody.dirty).toBe(false);
    expect(statusBody.hasData).toBe(true);
    expect(statusBody.lastFlushStatus).toBe(200);
  });

  it("stops retrying and clears dirty on permanent 404 snapshot errors (prevents DO duration leak)", async () => {
    const initialBase64 = createEmptyEncodedDocument();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("Not found", { status: 404 }))
      .mockResolvedValueOnce(new Response("Not found", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    const mock = createMockDurableObjectState();
    const env: Env = {
      MODEL_ROOM: {} as DurableObjectNamespace,
      WEB_APP_URL: "https://blocks.example.com",
      SYNC_API_SECRET: "secret-123",
    };

    const room = new ModelRoom(mock.ctx, env);
    const ws = new FakeSocket();
    ws.serializeAttachment({ roomId: "doctor-ephemeral-room", clientIds: [] });
    mock.sockets.push(ws);

    const clientDoc = decodeYDoc(initialBase64);
    applyCommandToYDoc(clientDoc, {
      type: "add_parts",
      positions: [[0, 0, 0]],
      color: "#abcdef",
      layer: DEFAULT_LAYER_ID,
    });
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, 0);
    syncProtocol.writeUpdate(enc, Y.encodeStateAsUpdate(clientDoc));
    const msg = encoding.toUint8Array(enc);
    await room.webSocketMessage(
      ws as unknown as WebSocket,
      msg.buffer.slice(
        msg.byteOffset,
        msg.byteOffset + msg.byteLength
      ) as ArrayBuffer
    );

    mock.clearAlarm();
    await room.alarm();

    expect(mock.getStoredMeta().dirty).toBe(false);
    expect(mock.getAlarmAt()).toBeNull();
  });

  it("caps transient 500 flush retries with exponential backoff so rooms always hibernate", async () => {
    const initialBase64 = createEmptyEncodedDocument();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: initialBase64 }), { status: 200 })
      )
      .mockResolvedValue(new Response("Server error", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);

    const mock = createMockDurableObjectState();
    const env: Env = {
      MODEL_ROOM: {} as DurableObjectNamespace,
      WEB_APP_URL: "https://blocks.example.com",
      SYNC_API_SECRET: "secret-123",
    };

    const room = new ModelRoom(mock.ctx, env);
    const ws = new FakeSocket();
    ws.serializeAttachment({ roomId: "model-flaky", clientIds: [] });
    mock.sockets.push(ws);

    const clientDoc = decodeYDoc(initialBase64);
    applyCommandToYDoc(clientDoc, {
      type: "add_parts",
      positions: [[1, 0, 0]],
      color: "#ff00ff",
      layer: DEFAULT_LAYER_ID,
    });
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, 0);
    syncProtocol.writeUpdate(enc, Y.encodeStateAsUpdate(clientDoc));
    const msg = encoding.toUint8Array(enc);
    await room.webSocketMessage(
      ws as unknown as WebSocket,
      msg.buffer.slice(
        msg.byteOffset,
        msg.byteOffset + msg.byteLength
      ) as ArrayBuffer
    );

    // First 5 alarm failures reschedule with backoff; 6th gives up and clears dirty
    for (let i = 0; i < 5; i += 1) {
      mock.clearAlarm();
      await room.alarm();
      expect(mock.getStoredMeta().dirty).toBe(true);
      expect(mock.getAlarmAt()).not.toBeNull();
    }

    mock.clearAlarm();
    await room.alarm();
    expect(mock.getStoredMeta().dirty).toBe(false);
    expect(mock.getAlarmAt()).toBeNull();
  });
});
