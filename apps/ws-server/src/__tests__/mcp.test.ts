import { beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import {
  createEmptyEncodedDocument,
  decodeSceneState,
  decodeYDoc,
  DEFAULT_LAYER_ID,
  readSceneStateFromYDoc,
  readVillageWorldFromYDoc,
} from "@blocks/core";

import worker from "../index";
import { ModelRoom, type Env } from "../model-room";
import type { GameRoomEnv } from "../game-room";
import type { DefenseRoomEnv } from "../defense-room";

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

type WorkerEnv = Env & GameRoomEnv & DefenseRoomEnv;

const createTestWorkerEnv = (
  overrides: Partial<Env> = {}
): {
  env: WorkerEnv;
  rooms: Map<
    string,
    { room: ModelRoom; mock: ReturnType<typeof createMockDurableObjectState> }
  >;
} => {
  const rooms = new Map<
    string,
    { room: ModelRoom; mock: ReturnType<typeof createMockDurableObjectState> }
  >();

  let env!: WorkerEnv;
  const namespace = {
    idFromName: (name: string) => name as unknown as DurableObjectId,
    get: (id: DurableObjectId) => {
      const name = String(id);
      let entry = rooms.get(name);
      if (!entry) {
        const mock = createMockDurableObjectState();
        const room = new ModelRoom(mock.ctx, env);
        entry = { room, mock };
        rooms.set(name, entry);
      }
      return {
        fetch: (req: Request) => entry!.room.fetch(req),
      } as unknown as DurableObjectStub;
    },
  } as unknown as DurableObjectNamespace;

  env = {
    MODEL_ROOM: namespace,
    GAME_ROOM: {} as DurableObjectNamespace,
    DEFENSE_ROOM: {} as DurableObjectNamespace,
    SYNC_API_SECRET: "test-sync-secret",
    MCP_API_TOKEN: undefined,
    WEB_APP_URL: "https://blocks.example.com",
    ...overrides,
  };

  return { env, rooms };
};

const mcpPost = async (
  env: WorkerEnv,
  path: string,
  body: unknown,
  headers: Record<string, string> = {}
) => {
  const req = new Request(`https://sync.example.com${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return worker.fetch!(
    req as unknown as Parameters<NonNullable<typeof worker.fetch>>[0],
    env,
    {} as ExecutionContext
  );
};

interface MockDbToken {
  userId: string;
  userName: string;
  tokenName: string;
  scopedModelId: string | null;
}

interface MockDbModel {
  id: string;
  name: string;
  authorId: string;
  published: boolean;
  data: string;
}

const installWebAppFetchMock = (opts: {
  tokens: Record<string, MockDbToken>;
  models: Record<string, MockDbModel>;
}) => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const authHeader = new Headers(init?.headers).get("Authorization");

    if (authHeader !== "Bearer test-sync-secret") {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
      });
    }

    if (url.endsWith("/api/internal/mcp/authorize")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        token: string;
        roomId?: string | null;
        access?: "none" | "read" | "write";
      };
      const tok = opts.tokens[body.token];
      if (!tok) {
        return new Response(
          JSON.stringify({ ok: false, error: "Invalid or expired MCP token" }),
          { status: 401 }
        );
      }

      let role: "user" | "owner" | "reader" = "user";
      if (body.roomId && body.access && body.access !== "none") {
        if (tok.scopedModelId && tok.scopedModelId !== body.roomId) {
          return new Response(
            JSON.stringify({
              ok: false,
              error: "This MCP token is scoped to a different model",
            }),
            { status: 403 }
          );
        }
        const model = opts.models[body.roomId];
        if (!model) {
          return new Response(
            JSON.stringify({ ok: false, error: "Model not found" }),
            { status: 404 }
          );
        }
        const isOwner = model.authorId === tok.userId;
        if (body.access === "write" && !isOwner) {
          return new Response(
            JSON.stringify({
              ok: false,
              error: "Only the model owner can edit this room",
            }),
            { status: 403 }
          );
        }
        if (body.access === "read" && !isOwner && !model.published) {
          return new Response(
            JSON.stringify({
              ok: false,
              error: "You do not have access to this private model",
            }),
            { status: 403 }
          );
        }
        role = isOwner ? "owner" : "reader";
      }

      return new Response(
        JSON.stringify({
          ok: true,
          principal: {
            tokenId: `tid_${body.token}`,
            tokenName: tok.tokenName,
            userId: tok.userId,
            userName: tok.userName,
            scopedModelId: tok.scopedModelId,
            role,
          },
        }),
        { status: 200 }
      );
    }

    if (url.endsWith("/api/internal/mcp/models")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        action: "list" | "create";
        userId: string;
        scopedModelId?: string | null;
        name?: string;
      };
      if (body.action === "list") {
        const list = Object.values(opts.models).filter(
          (m) =>
            m.authorId === body.userId &&
            (!body.scopedModelId || m.id === body.scopedModelId)
        );
        return new Response(
          JSON.stringify({
            models: list.map((m) => ({
              id: m.id,
              name: m.name,
              published: m.published,
            })),
          }),
          { status: 200 }
        );
      }

      if (body.scopedModelId) {
        return new Response(
          JSON.stringify({
            error:
              "Room-scoped MCP tokens cannot create new models. Use an account-wide MCP token.",
          }),
          { status: 403 }
        );
      }

      const newId = `m_created_${Object.keys(opts.models).length + 1}`;
      const created: MockDbModel = {
        id: newId,
        name: body.name?.trim() || "Untitled",
        authorId: body.userId,
        published: false,
        data: createEmptyEncodedDocument(),
      };
      opts.models[newId] = created;
      return new Response(
        JSON.stringify({
          model: {
            id: created.id,
            name: created.name,
            published: created.published,
          },
        }),
        { status: 201 }
      );
    }

    const snapMatch = url.match(/\/api\/internal\/models\/([^/]+)\/snapshot$/);
    if (snapMatch?.[1]) {
      const roomId = decodeURIComponent(snapMatch[1]);
      const model = opts.models[roomId];
      if (!model) {
        return new Response(JSON.stringify({ error: "Not found" }), {
          status: 404,
        });
      }
      if ((init?.method ?? "GET") === "GET") {
        return new Response(JSON.stringify({ data: model.data }), {
          status: 200,
        });
      }
      if (init?.method === "PUT") {
        const putBody = JSON.parse(String(init.body ?? "{}")) as {
          data: string;
        };
        model.data = putBody.data;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
    }

    return new Response("Not found", { status: 404 });
  });

  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

describe("Blocks multi-tenant MCP Streamable HTTP server", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("fails closed when unconfigured, rejects SYNC_API_SECRET & query ?token=, and blocks external /mcp-action", async () => {
    const { env: unconfiguredEnv } = createTestWorkerEnv({
      MCP_API_TOKEN: undefined,
      SYNC_API_SECRET: undefined,
      WEB_APP_URL: undefined,
    });
    const noSecretRes = await mcpPost(unconfiguredEnv, "/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "ping",
    });
    expect(noSecretRes.status).toBe(503);

    const { env } = createTestWorkerEnv();
    installWebAppFetchMock({ tokens: {}, models: {} });

    // Missing auth -> 401
    const missingAuthRes = await mcpPost(env, "/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "ping",
    });
    expect(missingAuthRes.status).toBe(401);
    expect(missingAuthRes.headers.get("WWW-Authenticate")).toContain("Bearer");

    // SYNC_API_SECRET must NOT work as an external MCP bearer token!
    const syncSecretRes = await mcpPost(
      env,
      "/mcp",
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { Authorization: "Bearer test-sync-secret" }
    );
    expect(syncSecretRes.status).toBe(401);

    // Query-string ?token= must NOT authenticate
    const queryTokenRes = await mcpPost(
      env,
      "/mcp?token=test-sync-secret",
      { jsonrpc: "2.0", id: 1, method: "ping" }
    );
    expect(queryTokenRes.status).toBe(401);

    // Direct external calls to internal DO RPC /<roomId>/mcp-action must return 404
    const internalActionRes = await mcpPost(
      env,
      "/model-1/mcp-action",
      { action: "room_status", params: {} },
      { Authorization: "Bearer test-sync-secret" }
    );
    expect(internalActionRes.status).toBe(404);

    const internalVillageRes = await mcpPost(
      env,
      "/model-1/_mcp/village/commands",
      { commands: [{ type: "set_mode", mode: "flow" }] },
      { Authorization: "Bearer test-sync-secret" }
    );
    expect(internalVillageRes.status).toBe(404);
  });

  it("supports admin MCP_API_TOKEN override for room tools while keeping account model tools user-only", async () => {
    const { env } = createTestWorkerEnv({
      MCP_API_TOKEN: "admin-override-token",
      WEB_APP_URL: undefined,
    });
    const auth = { Authorization: "Bearer admin-override-token" };

    const pingRes = await mcpPost(
      env,
      "/mcp",
      { jsonrpc: "2.0", id: 1, method: "ping" },
      auth
    );
    expect(pingRes.status).toBe(200);

    const listRes = await mcpPost(
      env,
      "/mcp",
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_models", arguments: {} },
      },
      auth
    );
    const listJson = (await listRes.json()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(listJson.result.isError).toBe(true);
    expect(listJson.result.content[0]!.text).toContain("blk_");

    const diagRes = await mcpPost(
      env,
      "/admin-room/mcp",
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_room_status", arguments: {} },
      },
      auth
    );
    expect(diagRes.status).toBe(200);
    const diagJson = (await diagRes.json()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(diagJson.result.isError).toBeUndefined();
  });

  it("handles MCP lifecycle, list_models, create_model, and protocol errors with a user blk_ token", async () => {
    const { env } = createTestWorkerEnv();
    const models: Record<string, MockDbModel> = {
      m_alice: {
        id: "m_alice",
        name: "Alice Castle",
        authorId: "u_alice",
        published: false,
        data: createEmptyEncodedDocument(),
      },
      m_bob: {
        id: "m_bob",
        name: "Bob Secret",
        authorId: "u_bob",
        published: false,
        data: createEmptyEncodedDocument(),
      },
    };
    installWebAppFetchMock({
      tokens: {
        blk_alice_account: {
          userId: "u_alice",
          userName: "Alice",
          tokenName: "Cursor",
          scopedModelId: null,
        },
      },
      models,
    });

    const auth = { Authorization: "Bearer blk_alice_account" };

    const initRes = await mcpPost(
      env,
      "/mcp",
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-03-26" },
      },
      auth
    );
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as {
      result: {
        protocolVersion: string;
        serverInfo: { name: string };
        instructions: string;
      };
    };
    expect(initJson.result.protocolVersion).toBe("2025-03-26");
    expect(initJson.result.serverInfo.name).toBe("blocks-mcp");
    expect(initJson.result.instructions).toContain("list_models");

    const notifRes = await mcpPost(
      env,
      "/mcp",
      { jsonrpc: "2.0", method: "notifications/initialized" },
      auth
    );
    expect(notifRes.status).toBe(202);

    const toolsRes = await mcpPost(
      env,
      "/mcp",
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      auth
    );
    const toolsJson = (await toolsRes.json()) as {
      result: { tools: Array<{ name: string }> };
    };
    const toolNames = toolsJson.result.tools.map((t) => t.name);
    expect(toolNames).toContain("list_models");
    expect(toolNames).toContain("create_model");
    expect(toolNames).toContain("dispatch_commands");
    expect(toolNames).toContain("inspect_village");
    expect(toolNames).toContain("apply_village_commands");

    const listModelsRes = await mcpPost(
      env,
      "/mcp",
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_models", arguments: {} },
      },
      auth
    );
    const listModelsData = JSON.parse(
      ((await listModelsRes.json()) as { result: { content: Array<{ text: string }> } })
        .result.content[0]!.text
    ) as { models: Array<{ id: string; editUrl: string; mcpUrl: string }> };
    expect(listModelsData.models.map((m) => m.id)).toEqual(["m_alice"]);
    expect(listModelsData.models[0]?.editUrl).toBe(
      "https://blocks.example.com/m/m_alice/edit"
    );
    expect(listModelsData.models[0]?.mcpUrl).toBe(
      "https://sync.example.com/m_alice/mcp"
    );

    const createModelRes = await mcpPost(
      env,
      "/mcp",
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "create_model", arguments: { name: "Starfighter" } },
      },
      auth
    );
    const createdModelData = JSON.parse(
      ((await createModelRes.json()) as { result: { content: Array<{ text: string }> } })
        .result.content[0]!.text
    ) as { model: { id: string; name: string; mcpUrl: string } };
    expect(createdModelData.model.name).toBe("Starfighter");
    expect(createdModelData.model.mcpUrl).toContain(createdModelData.model.id);

    const unknownMethodRes = await mcpPost(
      env,
      "/mcp",
      { jsonrpc: "2.0", id: 5, method: "nonexistent/method" },
      auth
    );
    const unknownMethodJson = (await unknownMethodRes.json()) as {
      error: { code: number };
    };
    expect(unknownMethodJson.error.code).toBe(-32601);

    const invalidJsonRes = await mcpPost(env, "/mcp", "{not-json", auth);
    expect(invalidJsonRes.status).toBe(400);
    const invalidJsonBody = (await invalidJsonRes.json()) as {
      error: { code: number };
    };
    expect(invalidJsonBody.error.code).toBe(-32700);
  });

  it("enforces owner write, published reader read-only, and room-scoped token boundaries", async () => {
    const { env } = createTestWorkerEnv();
    const models: Record<string, MockDbModel> = {
      m_pub_alice: {
        id: "m_pub_alice",
        name: "Public Ship",
        authorId: "u_alice",
        published: true,
        data: createEmptyEncodedDocument(),
      },
      m_priv_alice: {
        id: "m_priv_alice",
        name: "Private Ship",
        authorId: "u_alice",
        published: false,
        data: createEmptyEncodedDocument(),
      },
    };
    installWebAppFetchMock({
      tokens: {
        blk_bob_account: {
          userId: "u_bob",
          userName: "Bob",
          tokenName: "Bob Key",
          scopedModelId: null,
        },
        blk_alice_scoped_pub: {
          userId: "u_alice",
          userName: "Alice",
          tokenName: "Scoped Key",
          scopedModelId: "m_pub_alice",
        },
      },
      models,
    });

    const bobAuth = { Authorization: "Bearer blk_bob_account" };

    // Bob cannot open Alice's private room
    const bobPrivRes = await mcpPost(
      env,
      "/m_priv_alice/mcp",
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "read_scene", arguments: {} },
      },
      bobAuth
    );
    expect(bobPrivRes.status).toBe(403);

    // Bob CAN read Alice's published room
    const bobPubReadRes = await mcpPost(
      env,
      "/m_pub_alice/mcp",
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "read_scene", arguments: {} },
      },
      bobAuth
    );
    expect(bobPubReadRes.status).toBe(200);
    const bobReadJson = (await bobPubReadRes.json()) as {
      result: { isError?: boolean };
    };
    expect(bobReadJson.result.isError).toBeUndefined();

    // Bob CANNOT write (dispatch_commands or set_cursor) on Alice's published room
    const bobWriteRes = await mcpPost(
      env,
      "/m_pub_alice/mcp",
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "dispatch_commands",
          arguments: {
            commands: [
              {
                type: "add_parts",
                positions: [[0, 0, 0]],
                color: "#EF4444",
                layer: DEFAULT_LAYER_ID,
              },
            ],
          },
        },
      },
      bobAuth
    );
    const bobWriteJson = (await bobWriteRes.json()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(bobWriteJson.result.isError).toBe(true);
    expect(bobWriteJson.result.content[0]!.text).toContain("owner");

    const bobCursorRes = await mcpPost(
      env,
      "/m_pub_alice/mcp",
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "set_cursor", arguments: { position: [0, 0, 0] } },
      },
      bobAuth
    );
    const bobCursorJson = (await bobCursorRes.json()) as {
      result: { isError?: boolean };
    };
    expect(bobCursorJson.result.isError).toBe(true);

    // Room-scoped token for m_pub_alice is blocked on m_priv_alice (both URL and global /mcp)
    const scopedAuth = { Authorization: "Bearer blk_alice_scoped_pub" };
    const scopedWrongUrlRes = await mcpPost(
      env,
      "/m_priv_alice/mcp",
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "read_scene", arguments: {} },
      },
      scopedAuth
    );
    expect(scopedWrongUrlRes.status).toBe(403);

    const scopedWrongArgRes = await mcpPost(
      env,
      "/mcp",
      {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "read_scene",
          arguments: { roomId: "m_priv_alice" },
        },
      },
      scopedAuth
    );
    const scopedWrongArgJson = (await scopedWrongArgRes.json()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(scopedWrongArgJson.result.isError).toBe(true);
    expect(scopedWrongArgJson.result.content[0]!.text).toContain("scoped");

    // Room-scoped token cannot create_model
    const scopedCreateRes = await mcpPost(
      env,
      "/mcp",
      {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "create_model", arguments: { name: "Forbidden" } },
      },
      scopedAuth
    );
    const scopedCreateJson = (await scopedCreateRes.json()) as {
      result: { isError?: boolean };
    };
    expect(scopedCreateJson.result.isError).toBe(true);
  });

  it("broadcasts live Yjs sync & user-labeled AI cursor awareness to a single browser socket and persists/flushes", async () => {
    const initialBase64 = createEmptyEncodedDocument();
    const models: Record<string, MockDbModel> = {
      "model-live-1": {
        id: "model-live-1",
        name: "Live Cruiser",
        authorId: "u_alice",
        published: false,
        data: initialBase64,
      },
    };
    const fetchMock = installWebAppFetchMock({
      tokens: {
        blk_alice: {
          userId: "u_alice",
          userName: "Alice",
          tokenName: "Laptop",
          scopedModelId: null,
        },
      },
      models,
    });

    const { env, rooms } = createTestWorkerEnv();
    const auth = { Authorization: "Bearer blk_alice" };
    const roomId = "model-live-1";

    // Pre-initialize room and attach 1 connected browser socket
    await mcpPost(
      env,
      `/${roomId}/mcp`,
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "get_room_status", arguments: {} },
      },
      auth
    );
    const liveRoom = rooms.get(roomId)!;
    const browserSocket = new FakeSocket();
    browserSocket.serializeAttachment({ roomId, clientIds: [42] });
    liveRoom.mock.sockets.push(browserSocket);

    const clientDoc = decodeYDoc(initialBase64);
    const clientAwareness = new awarenessProtocol.Awareness(clientDoc);

    // Dispatch multi-command batch WITHOUT explicit actor.name -> should default to "Alice (AI)"
    const dispatchRes = await mcpPost(
      env,
      `/${roomId}/mcp`,
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "dispatch_commands",
          arguments: {
            commands: [
              { type: "add_layer", id: "fx", name: "FX Layer" },
              {
                type: "add_parts",
                positions: [[0, 0, 0]],
                kind: "cockpit",
                color: "#38BDF8",
                material: "glossy",
                layer: DEFAULT_LAYER_ID,
                label: "CORE",
                behaviors: [{ type: "health", config: { maxHp: 10 } }],
              },
              {
                type: "add_parts",
                positions: [[0, 0, 1]],
                kind: "thruster",
                color: "#F97316",
                material: "metallic",
                layer: "fx",
              },
            ],
          },
        },
      },
      auth
    );

    expect(dispatchRes.status).toBe(200);
    const dispatchJson = (await dispatchRes.json()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(dispatchJson.result.isError).toBeUndefined();
    const dispatchPayload = JSON.parse(dispatchJson.result.content[0]!.text) as {
      createdPartIds: string[];
      totalParts: number;
      connectedSockets: number;
    };
    expect(dispatchPayload.totalParts).toBe(2);
    expect(dispatchPayload.connectedSockets).toBe(1);

    const cockpitId = dispatchPayload.createdPartIds[0]!;
    const thrusterId = dispatchPayload.createdPartIds[1]!;

    // Wire + flush:true
    const wireRes = await mcpPost(
      env,
      `/${roomId}/mcp`,
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "dispatch_commands",
          arguments: {
            commands: [
              {
                type: "add_wire",
                id: "w_power",
                fromPartId: cockpitId,
                toPartId: thrusterId,
                kind: "signal",
              },
            ],
            flush: true,
          },
        },
      },
      auth
    );
    expect(wireRes.status).toBe(200);

    // Single connected socket received Yjs sync + awareness updates
    expect(browserSocket.sent.length).toBeGreaterThanOrEqual(3);
    for (const frame of browserSocket.sent) {
      const decoder = decoding.createDecoder(frame);
      const msgType = decoding.readVarUint(decoder);
      if (msgType === 0) {
        syncProtocol.readSyncMessage(
          decoder,
          encoding.createEncoder(),
          clientDoc,
          null
        );
      } else if (msgType === 1) {
        awarenessProtocol.applyAwarenessUpdate(
          clientAwareness,
          decoding.readVarUint8Array(decoder),
          null
        );
      }
    }

    const syncedState = readSceneStateFromYDoc(clientDoc);
    expect(syncedState.parts[cockpitId]?.label).toBe("CORE");
    expect(syncedState.parts[cockpitId]?.behaviors).toEqual([
      { type: "health", config: { maxHp: 10 } },
    ]);
    expect(syncedState.parts[thrusterId]?.kind).toBe("thruster");
    expect(syncedState.layers.fx?.name).toBe("FX Layer");
    expect(syncedState.wires?.w_power?.fromPartId).toBe(cockpitId);

    const remoteStates = Array.from(clientAwareness.getStates().values()) as Array<{
      name?: string;
      position?: number[];
      partKind?: string;
    }>;
    expect(
      remoteStates.some(
        (s) =>
          s.name === "Alice (AI)" &&
          s.partKind === "thruster" &&
          JSON.stringify(s.position) === JSON.stringify([0, 0, 1])
      )
    ).toBe(true);

    // Verify flush:true persisted snapshot to WEB_APP_URL
    const persisted = decodeSceneState(models[roomId]!.data);
    expect(Object.keys(persisted.parts)).toHaveLength(2);
    expect(persisted.parts[cockpitId]?.behaviors).toEqual([
      { type: "health", config: { maxHp: 10 } },
    ]);
    expect(
      fetchMock.mock.calls.some(([u]) =>
        String(u).endsWith("/api/internal/models/model-live-1/snapshot")
      )
    ).toBe(true);

    // Invalid command batch must fail with isError: true and leave scene untouched
    const invalidCmdRes = await mcpPost(
      env,
      `/${roomId}/mcp`,
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "dispatch_commands",
          arguments: {
            commands: [{ type: "add_parts", positions: "bad-positions" }],
          },
        },
      },
      auth
    );
    const invalidCmdJson = (await invalidCmdRes.json()) as {
      result: { isError?: boolean };
    };
    expect(invalidCmdJson.result.isError).toBe(true);
    expect(Object.keys(readSceneStateFromYDoc(clientDoc).parts)).toHaveLength(2);

    clientAwareness.destroy();
    clientDoc.destroy();
  });

  it("inspects and co-builds a village room, and rejects invalid village commands", async () => {
    const roomId = "village-live-1";
    const models: Record<string, MockDbModel> = {
      [roomId]: {
        id: roomId,
        name: "Meadow",
        authorId: "u_alice",
        published: true,
        data: createEmptyEncodedDocument(),
      },
    };
    installWebAppFetchMock({
      tokens: {
        blk_alice: {
          userId: "u_alice",
          userName: "Alice",
          tokenName: "Laptop",
          scopedModelId: null,
        },
        blk_bob: {
          userId: "u_bob",
          userName: "Bob",
          tokenName: "Bob Key",
          scopedModelId: null,
        },
      },
      models,
    });

    const { env, rooms } = createTestWorkerEnv();
    const auth = { Authorization: "Bearer blk_alice" };
    const bobAuth = { Authorization: "Bearer blk_bob" };

    const callTool = async (
      id: number,
      name: string,
      args: Record<string, unknown>,
      headers: Record<string, string> = auth
    ) => {
      const res = await mcpPost(
        env,
        `/${roomId}/mcp`,
        {
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name, arguments: args },
        },
        headers
      );
      const json = (await res.json()) as {
        result: { isError?: boolean; content: Array<{ text: string }> };
      };
      return {
        status: res.status,
        isError: json.result.isError === true,
        text: json.result.content[0]?.text ?? "",
      };
    };

    await callTool(1, "get_room_status", {});
    const liveRoom = rooms.get(roomId)!;
    const browserSocket = new FakeSocket();
    browserSocket.serializeAttachment({ roomId, clientIds: [7] });
    liveRoom.mock.sockets.push(browserSocket);

    const denied = await liveRoom.room.fetch(
      new Request(`https://internal/${roomId}/_mcp/village`)
    );
    expect(denied.status).toBe(401);

    const inspect = await callTool(2, "inspect_village", {});
    expect(inspect.status).toBe(200);
    expect(inspect.isError).toBe(false);
    const inspectPayload = JSON.parse(inspect.text) as {
      roomId: string;
      description: {
        mode: string;
        timeOfDay: string;
        landBounds: unknown;
        waterCellsCount: number;
        commandExamples: Array<{ type: string }>;
      };
      diagnostics: {
        bridgeCount: number;
        gateCount: number;
        summary: string;
        disconnectedBuildings: unknown[];
      };
      commandExamples: Array<{ type: string }>;
    };
    expect(inspectPayload.roomId).toBe(roomId);
    expect(inspectPayload.description.mode).toBe("sandbox");
    expect(inspectPayload.description.timeOfDay).toBe("day");
    expect(inspectPayload.description.landBounds).not.toBeNull();
    expect(inspectPayload.description.waterCellsCount).toBeGreaterThan(0);
    expect(inspectPayload.diagnostics.bridgeCount).toBeGreaterThan(0);
    expect(inspectPayload.diagnostics.summary).toEqual(expect.any(String));
    expect(
      inspectPayload.commandExamples.map((command) => command.type)
    ).toEqual(
      inspectPayload.description.commandExamples.map((command) => command.type)
    );
    expect(inspectPayload.commandExamples.map((command) => command.type)).toEqual(
      expect.arrayContaining([
        "paint_terrain",
        "draw_path",
        "place_building",
        "load_preset",
      ])
    );

    const directInspect = await liveRoom.room.fetch(
      new Request(`https://internal/${roomId}/_mcp/village`, {
        headers: { Authorization: "Bearer test-sync-secret" },
      })
    );
    expect(directInspect.status).toBe(200);
    const directBody = (await directInspect.json()) as {
      world: { seed: number; timeOfDay: string };
      description: { timeOfDay: string };
      diagnostics: { summary: string };
    };
    expect(directBody.world.seed).toBe(42);
    expect(directBody.world.timeOfDay).toBe("day");
    expect(directBody.description.timeOfDay).toBe("day");
    expect(directBody.diagnostics.summary.length).toBeGreaterThan(0);

    const clientDoc = new Y.Doc();
    for (const frame of browserSocket.sent) {
      const decoder = decoding.createDecoder(frame);
      const msgType = decoding.readVarUint(decoder);
      if (msgType !== 0) continue;
      syncProtocol.readSyncMessage(
        decoder,
        encoding.createEncoder(),
        clientDoc,
        null
      );
    }
    browserSocket.sent.length = 0;
    expect(readVillageWorldFromYDoc(clientDoc)?.timeOfDay).toBe("day");
    expect(liveRoom.mock.getStoredMeta().dirty).toBe(true);

    const bobWrite = await callTool(
      3,
      "apply_village_commands",
      {
        commands: [{ type: "set_time_of_day", timeOfDay: "dusk" }],
      },
      bobAuth
    );
    expect(bobWrite.isError).toBe(true);
    expect(bobWrite.text).toContain("Only the model owner can edit this room");
    expect(browserSocket.sent).toHaveLength(0);

    const applied = await callTool(4, "apply_village_commands", {
      commands: [
        { type: "set_time_of_day", timeOfDay: "dusk" },
        { type: "set_mode", mode: "flow" },
        {
          type: "place_building",
          id: "ai-cottage",
          gx: 12,
          gz: 10,
          kind: "cottage",
          color: "terracotta",
        },
      ],
    });
    expect(applied.isError).toBe(false);
    const appliedPayload = JSON.parse(applied.text) as {
      roomId: string;
      applied: number;
      diagnostics: { summary: string; buildingCount: number };
    };
    expect(appliedPayload.roomId).toBe(roomId);
    expect(appliedPayload.applied).toBe(3);
    expect(appliedPayload.diagnostics.buildingCount).toBeGreaterThan(0);
    expect(browserSocket.sent.length).toBeGreaterThan(0);

    for (const frame of browserSocket.sent) {
      const decoder = decoding.createDecoder(frame);
      const msgType = decoding.readVarUint(decoder);
      if (msgType !== 0) continue;
      syncProtocol.readSyncMessage(
        decoder,
        encoding.createEncoder(),
        clientDoc,
        null
      );
    }
    browserSocket.sent.length = 0;
    const liveWorld = readVillageWorldFromYDoc(clientDoc);
    expect(liveWorld?.timeOfDay).toBe("dusk");
    expect(liveWorld?.mode).toBe("flow");
    expect(liveWorld?.buildings["ai-cottage"]).toMatchObject({
      gx: 12,
      gz: 10,
      kind: "cottage",
      color: "terracotta",
    });

    const invalid = await callTool(5, "apply_village_commands", {
      commands: [{ type: "place_building", gx: 1 }],
    });
    expect(invalid.isError).toBe(true);
    const invalidPayload = JSON.parse(invalid.text) as { error?: string };
    expect(invalidPayload.error).toMatch(/Invalid command at index 0/);
    expect(browserSocket.sent).toHaveLength(0);

    const empty = await callTool(6, "apply_village_commands", { commands: [] });
    expect(empty.isError).toBe(true);
    expect(empty.text).toContain("1..200");

    const after = await callTool(7, "inspect_village", {});
    const afterPayload = JSON.parse(after.text) as {
      description: {
        timeOfDay: string;
        mode: string;
        buildings: Array<{ id: string }>;
      };
    };
    expect(afterPayload.description.timeOfDay).toBe("dusk");
    expect(afterPayload.description.mode).toBe("flow");
    expect(afterPayload.description.buildings.map((building) => building.id)).toContain(
      "ai-cottage"
    );

    clientDoc.destroy();
  });
});
