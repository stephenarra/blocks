import * as Y from "yjs";
import {
  applyCommandsToYDoc,
  Bounds3Schema,
  CommandSchema,
  computeOccupiedBounds,
  createStarterSandboxScene,
  DETAIL_SCALES,
  DRAW_MODE,
  applyVillageCommandToYDoc,
  describeVillageForLLM,
  encodeSceneForLLM,
  encodeSceneState,
  ensureVillageInYDoc,
  getOrderedLayers,
  inspectSceneDiagnostics,
  inspectVillageDiagnostics,
  isPartySandboxRoomId,
  parseVillageCommandBatch,
  readVillageWorldFromYDoc,
  PositionSchema,
  QuarterTurnSchema,
  querySceneBounds,
  readSceneStateFromYDoc,
  ToolModeSchema,
  type Command,
  type DetailScale,
  type QuarterTurn,
  type ToolMode,
} from "@blocks/core";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { fromUint8Array, toUint8Array } from "js-base64";
import { MCP_CORS_HEADERS, verifyInternalSyncAuth } from "./auth";

export interface Env {
  MODEL_ROOM: DurableObjectNamespace;
  WEB_APP_URL?: string;
  SYNC_API_SECRET?: string;
  MCP_API_TOKEN?: string;
}

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
// Edits are persisted immediately to DO SQLite and flushed on last disconnect,
// so a 5s debounce cuts Neon/Vercel snapshot writes ~3x during active building.
const FLUSH_DEBOUNCE_MS = 5000;
const FLUSH_RETRY_MS = 5000;
const MAX_FLUSH_RETRIES = 5;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

interface SocketAttachment {
  roomId: string;
  clientIds: number[];
}

interface SqlStorageLike {
  exec: (query: string, ...bindings: unknown[]) => { toArray: () => Record<string, unknown>[] };
}

/**
 * Durable Object hosting a single collaborative Blocks model room.
 *
 * - Speaks standard y-websocket binary framing (compatible with `y-websocket` WebsocketProvider).
 * - Persists Y.Doc state immediately into SQLite-backed DO storage (available on Cloudflare Free plan).
 * - Uses WebSocket Hibernation API so idle rooms cost $0.
 * - Debounces snapshot flushes back to `apps/web` (Postgres/Neon) via DO alarms and on last disconnect.
 */
export class ModelRoom {
  private readonly ctx: DurableObjectState;
  private readonly env: Env;
  private readonly doc: Y.Doc;
  private readonly awareness: awarenessProtocol.Awareness;
  private roomId: string | null = null;
  private loaded = false;
  private dirty = false;
  private version = 0;
  private flushPromise: Promise<boolean> | null = null;
  private lastFlushStatus: number | null = null;
  private lastFlushAt: string | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    this.ctx = ctx;
    this.env = env;
    this.doc = new Y.Doc();
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    this.awareness.setLocalState(null);
    // y-protocols' Awareness starts a 15s setInterval in its constructor, which
    // prevents Cloudflare Durable Objects from hibernating! We clean up awareness
    // explicitly on webSocketClose / webSocketError instead.
    const awarenessInternal = this.awareness as unknown as {
      _checkInterval?: ReturnType<typeof setInterval>;
    };
    if (awarenessInternal._checkInterval !== undefined) {
      clearInterval(awarenessInternal._checkInterval);
      awarenessInternal._checkInterval = undefined;
    }

    this.initSchema();

    this.doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === "hydrate") return;

      // Broadcast the tiny incremental update to peers FIRST for minimal relay latency.
      // Server-originated updates (e.g. "mcp") have no sender WebSocket, so broadcast
      // whenever at least 1 browser socket is connected.
      const excludeSocket =
        origin && typeof origin === "object" && "send" in origin
          ? (origin as WebSocket)
          : null;
      const socketCount = this.ctx.getWebSockets().length;
      if (excludeSocket ? socketCount > 1 : socketCount > 0) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        syncProtocol.writeUpdate(encoder, update);
        this.broadcast(encoding.toUint8Array(encoder), excludeSocket);
      }

      if (this.roomId && isPartySandboxRoomId(this.roomId)) {
        this.saveToSqlite();
        return;
      }

      // Persist durably to DO SQLite and schedule debounced Postgres snapshot flush
      this.version += 1;
      this.saveToSqlite(true);
      this.dirty = true;
      if (typeof this.ctx.waitUntil === "function") {
        this.ctx.waitUntil(this.scheduleFlush());
      } else {
        void this.scheduleFlush();
      }
    });

    this.awareness.on(
      "update",
      (
        {
          added,
          updated,
          removed,
        }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown
      ) => {
        const changedClients = added.concat(updated, removed);
        if (
          (added.length > 0 || removed.length > 0) &&
          origin &&
          typeof origin === "object" &&
          "deserializeAttachment" in origin
        ) {
          const ws = origin as WebSocket;
          const attachment = this.getAttachment(ws);
          const idSet = new Set(attachment.clientIds);
          for (const id of added) idSet.add(id);
          for (const id of removed) idSet.delete(id);
          ws.serializeAttachment({
            ...attachment,
            clientIds: Array.from(idSet),
          } satisfies SocketAttachment);
        }

        // Skip encoding & broadcasting awareness when nobody else is in the room.
        // Server-originated awareness (origin !== WebSocket) must reach single connected tabs too.
        const excludeSocket =
          origin && typeof origin === "object" && "send" in origin
            ? (origin as WebSocket)
            : null;
        const socketCount = this.ctx.getWebSockets().length;
        if (excludeSocket ? socketCount <= 1 : socketCount === 0) return;

        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(this.awareness, changedClients)
        );
        this.broadcast(encoding.toUint8Array(encoder), excludeSocket);
      }
    );
  }

  private get sql(): SqlStorageLike {
    return (this.ctx.storage as unknown as { sql: SqlStorageLike }).sql;
  }

  private initSchema() {
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS yjs_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        data BLOB NOT NULL
      )`
    );
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS room_meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        room_id TEXT,
        dirty INTEGER NOT NULL DEFAULT 0,
        flush_retries INTEGER NOT NULL DEFAULT 0
      )`
    );
    try {
      this.sql.exec(
        `ALTER TABLE room_meta ADD COLUMN flush_retries INTEGER NOT NULL DEFAULT 0`
      );
    } catch {
      // Column already exists on newer rooms
    }
  }

  private readMeta(): {
    roomId: string | null;
    dirty: boolean;
    flushRetries: number;
  } {
    const rows = this.sql
      .exec(`SELECT room_id, dirty, flush_retries FROM room_meta WHERE id = 1`)
      .toArray();
    const row = rows[0];
    return {
      roomId: typeof row?.room_id === "string" ? row.room_id : null,
      dirty: Boolean(row?.dirty),
      flushRetries:
        typeof row?.flush_retries === "number" ? row.flush_retries : 0,
    };
  }

  private writeMeta(
    roomId: string | null,
    dirty: boolean,
    flushRetries = 0
  ) {
    this.sql.exec(
      `INSERT INTO room_meta (id, room_id, dirty, flush_retries) VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         room_id = COALESCE(excluded.room_id, room_meta.room_id),
         dirty = excluded.dirty,
         flush_retries = excluded.flush_retries`,
      roomId,
      dirty ? 1 : 0,
      flushRetries
    );
  }

  private getAttachment(ws: WebSocket): SocketAttachment {
    const raw = ws.deserializeAttachment() as SocketAttachment | null;
    return raw ?? { roomId: this.roomId ?? "default", clientIds: [] };
  }

  private saveToSqlite(markDirty = false) {
    const state = Y.encodeStateAsUpdate(this.doc);
    this.sql.exec(
      `INSERT INTO yjs_state (id, data) VALUES (1, ?)
       ON CONFLICT(id) DO UPDATE SET data = excluded.data`,
      state
    );
    if (markDirty) {
      this.writeMeta(this.roomId, true);
    }
  }

  private async ensureLoaded(roomId?: string): Promise<void> {
    const meta = this.readMeta();
    if (roomId) {
      this.roomId = roomId;
      if (meta.roomId !== roomId) {
        this.writeMeta(roomId, meta.dirty);
      }
    } else if (!this.roomId && meta.roomId) {
      this.roomId = meta.roomId;
    }
    if (meta.dirty) {
      this.dirty = true;
    }

    if (this.loaded) return;

    const rows = this.sql.exec(`SELECT data FROM yjs_state WHERE id = 1`).toArray();
    const row = rows[0];
    if (row?.data) {
      const bytes =
        row.data instanceof Uint8Array
          ? row.data
          : new Uint8Array(row.data as ArrayBuffer);
      if (bytes.byteLength > 0) {
        Y.applyUpdate(this.doc, bytes, "hydrate");
      }
      this.loaded = true;
      return;
    }

    if (this.roomId && isPartySandboxRoomId(this.roomId)) {
      Y.applyUpdate(this.doc, toUint8Array(encodeSceneState(createStarterSandboxScene())), "hydrate");
      this.saveToSqlite();
      this.loaded = true;
      return;
    }

    // Cold room: hydrate initial snapshot from apps/web (Postgres) if configured
    if (this.roomId && this.env.WEB_APP_URL && this.env.SYNC_API_SECRET) {
      try {
        const res = await fetch(
          `${this.env.WEB_APP_URL.replace(/\/$/, "")}/api/internal/models/${encodeURIComponent(this.roomId)}/snapshot`,
          {
            headers: {
              Authorization: `Bearer ${this.env.SYNC_API_SECRET}`,
            },
          }
        );
        if (res.ok) {
          const json = (await res.json()) as { data?: string };
          if (json.data) {
            Y.applyUpdate(this.doc, toUint8Array(json.data), "hydrate");
            this.saveToSqlite(false);
          }
        }
      } catch (err) {
        console.error(`Failed to hydrate room "${this.roomId}" from web app:`, err);
      }
    }

    this.loaded = true;
  }

  private async scheduleFlush(delayMs = FLUSH_DEBOUNCE_MS): Promise<void> {
    const existing = await this.ctx.storage.getAlarm();
    if (existing === null) {
      await this.ctx.storage.setAlarm(Date.now() + delayMs);
    }
  }

  private async flushToWebApp(): Promise<boolean> {
    if (this.flushPromise) {
      await this.flushPromise;
    }

    const run = this.flushLoop();
    this.flushPromise = run;
    try {
      return await run;
    } finally {
      if (this.flushPromise === run) {
        this.flushPromise = null;
      }
    }
  }

  private async flushLoop(): Promise<boolean> {
    const meta = this.readMeta();
    if (!this.roomId && meta.roomId) {
      this.roomId = meta.roomId;
    }
    if (meta.dirty) {
      this.dirty = true;
    }

    if (!this.dirty || !this.roomId) return true;
    if (!this.env.WEB_APP_URL || !this.env.SYNC_API_SECRET) {
      this.dirty = false;
      this.writeMeta(this.roomId, false);
      return true;
    }

    // Re-flush if new edits arrive while a PUT is in flight (capped to avoid infinite loops)
    for (let attempt = 0; attempt < 3; attempt++) {
      const flushVersion = this.version;
      const base64 = fromUint8Array(Y.encodeStateAsUpdate(this.doc));
      try {
        const res = await fetch(
          `${this.env.WEB_APP_URL.replace(/\/$/, "")}/api/internal/models/${encodeURIComponent(this.roomId)}/snapshot`,
          {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${this.env.SYNC_API_SECRET}`,
            },
            body: JSON.stringify({ data: base64 }),
          }
        );
        this.lastFlushStatus = res.status;
        this.lastFlushAt = new Date().toISOString();
        if (!res.ok) {
          console.error(
            `[ModelRoom] Snapshot flush for "${this.roomId}" failed with HTTP ${res.status} (${base64.length}B)`
          );
          // Permanent client errors (e.g. 404 for ephemeral/deleted models, 401/403)
          // will never succeed on retry — clear dirty so the DO can hibernate cleanly.
          if (res.status >= 400 && res.status < 500) {
            this.dirty = false;
            this.writeMeta(this.roomId, false, 0);
            return true;
          }
          return false;
        }
        console.log(
          `[ModelRoom] Snapshot flushed for "${this.roomId}" (${base64.length}B)`
        );
      } catch (err) {
        this.lastFlushStatus = 0;
        this.lastFlushAt = new Date().toISOString();
        console.error(`Snapshot flush for "${this.roomId}" errored:`, err);
        return false;
      }

      if (this.version === flushVersion) {
        this.dirty = false;
        this.writeMeta(this.roomId, false, 0);
        return true;
      }
    }

    return true;
  }

  private broadcast(message: Uint8Array, exclude: WebSocket | null) {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
      try {
        ws.send(message);
      } catch {
        // Ignore broken sockets; webSocketClose/webSocketError will clean up
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
    }

    const url = new URL(request.url);
    const segments = url.pathname.slice(1).split("/").filter(Boolean);
    const roomId = segments[0] || "default";

    if (request.method === "POST" && segments[1] === "mcp-action") {
      return this.handleMcpAction(request, roomId);
    }

    // Room-relative internal routes: GET /_mcp/village, POST /_mcp/village/commands.
    // The public worker rejects /<roomId>/_mcp/*; MCP tools call this stub directly.
    if (segments[1] === "_mcp") {
      const section = segments[2];
      const action = segments[3];
      const isInspect = section === "village" && segments.length === 3;
      const isCommands =
        section === "village" && action === "commands" && segments.length === 4;
      if (isInspect) {
        if (request.method !== "GET") {
          return this.jsonResponse({ error: "Method not allowed" }, 405);
        }
        return this.handleInspectVillage(request, roomId);
      }
      if (isCommands) {
        if (request.method !== "POST") {
          return this.jsonResponse({ error: "Method not allowed" }, 405);
        }
        return this.handleApplyVillageCommands(request, roomId);
      }
      return this.jsonResponse({ error: "Not found" }, 404);
    }

    if (request.method === "GET" && segments[1] === "status") {
      await this.ensureLoaded(roomId);
      const stateBytes = Y.encodeStateAsUpdate(this.doc);
      return new Response(
        JSON.stringify({
          roomId: this.roomId,
          connectedSockets: this.ctx.getWebSockets().length,
          dirty: this.dirty,
          hasData: stateBytes.byteLength > 2,
          byteLength: stateBytes.byteLength,
          lastFlushStatus: this.lastFlushStatus,
          lastFlushAt: this.lastFlushAt,
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            ...corsHeaders,
          },
        }
      );
    }

    if (request.method === "POST" && segments[1] === "flush") {
      await this.ensureLoaded(roomId);
      const ok = await this.flushToWebApp();
      return new Response(JSON.stringify({ ok }), {
        status: ok ? 200 : 502,
        headers: {
          "Content-Type": "application/json",
          ...corsHeaders,
        },
      });
    }

    const upgradeHeader = request.headers.get("Upgrade");
    if (upgradeHeader?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    await this.ensureLoaded(roomId);

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      roomId,
      clientIds: [],
    } satisfies SocketAttachment);

    // Send Yjs Sync Step 1
    const syncEncoder = encoding.createEncoder();
    encoding.writeVarUint(syncEncoder, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(syncEncoder, this.doc);
    server.send(encoding.toUint8Array(syncEncoder));

    // Send existing awareness states
    const awarenessStates = this.awareness.getStates();
    if (awarenessStates.size > 0) {
      const awarenessEncoder = encoding.createEncoder();
      encoding.writeVarUint(awarenessEncoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        awarenessEncoder,
        awarenessProtocol.encodeAwarenessUpdate(
          this.awareness,
          Array.from(awarenessStates.keys())
        )
      );
      server.send(encoding.toUint8Array(awarenessEncoder));
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const attachment = this.getAttachment(ws);
    await this.ensureLoaded(attachment.roomId);

    if (typeof message === "string") return;

    const data = new Uint8Array(message);
    const encoder = encoding.createEncoder();
    const decoder = decoding.createDecoder(data);
    const messageType = decoding.readVarUint(decoder);

    switch (messageType) {
      case MESSAGE_SYNC: {
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        syncProtocol.readSyncMessage(decoder, encoder, this.doc, ws);
        if (encoding.length(encoder) > 1) {
          ws.send(encoding.toUint8Array(encoder));
        }
        if (this.dirty) {
          await this.scheduleFlush();
        }
        break;
      }
      case MESSAGE_AWARENESS: {
        awarenessProtocol.applyAwarenessUpdate(
          this.awareness,
          decoding.readVarUint8Array(decoder),
          ws
        );
        break;
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.cleanupSocket(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.cleanupSocket(ws);
  }

  private async cleanupSocket(ws: WebSocket): Promise<void> {
    const attachment = this.getAttachment(ws);
    if (attachment.clientIds.length > 0) {
      awarenessProtocol.removeAwarenessStates(
        this.awareness,
        attachment.clientIds,
        null
      );
    }

    if (this.ctx.getWebSockets().length <= 1) {
      if (this.awareness.getLocalState() !== null) {
        this.awareness.setLocalState(null);
      }
      await this.ensureLoaded(attachment.roomId);
      await this.flushToWebApp();
    }
  }

  private jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: {
        "Content-Type": "application/json",
        ...MCP_CORS_HEADERS,
      },
    });
  }

  private normalizeDetailScale(scale?: readonly [number, number, number]): DetailScale {
    if (!scale) return 1;
    const [sx, sy, sz] = scale;
    if (
      sx === sy &&
      sy === sz &&
      (DETAIL_SCALES as readonly number[]).includes(sx)
    ) {
      return sx as DetailScale;
    }
    return 1;
  }

  private async handleInspectVillage(
    request: Request,
    roomId: string
  ): Promise<Response> {
    const authError = verifyInternalSyncAuth(request, this.env);
    if (authError) return authError;

    await this.ensureLoaded(roomId);
    const world = ensureVillageInYDoc(this.doc);
    return this.jsonResponse({
      world,
      description: describeVillageForLLM(world),
      diagnostics: inspectVillageDiagnostics(world),
    });
  }

  private async handleApplyVillageCommands(
    request: Request,
    roomId: string
  ): Promise<Response> {
    const authError = verifyInternalSyncAuth(request, this.env);
    if (authError) return authError;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return this.jsonResponse({ error: "Invalid JSON body" }, 400);
    }

    const parsed = parseVillageCommandBatch(body);
    if (!parsed.ok) {
      return this.jsonResponse({ error: parsed.error }, 400);
    }

    await this.ensureLoaded(roomId);
    // Same starter meadow as GET /_mcp/village, so commands land on the island
    // players already see instead of a blank water grid.
    ensureVillageInYDoc(this.doc);
    let world = readVillageWorldFromYDoc(this.doc);
    for (const command of parsed.commands) {
      world = applyVillageCommandToYDoc(this.doc, command, "mcp");
    }
    const diagnosticsWorld = world ?? ensureVillageInYDoc(this.doc);

    return this.jsonResponse({
      applied: parsed.commands.length,
      diagnostics: inspectVillageDiagnostics(diagnosticsWorld),
    });
  }

  private async handleMcpAction(
    request: Request,
    roomId: string
  ): Promise<Response> {
    const authError = verifyInternalSyncAuth(request, this.env);
    if (authError) return authError;

    let payload: { action?: unknown; params?: Record<string, unknown> };
    try {
      payload = (await request.json()) as {
        action?: unknown;
        params?: Record<string, unknown>;
      };
    } catch {
      return this.jsonResponse({ error: "Invalid JSON body" }, 400);
    }

    await this.ensureLoaded(roomId);
    const action = payload.action;
    const params =
      payload.params && typeof payload.params === "object"
        ? payload.params
        : {};

    switch (action) {
      case "read_scene": {
        const scene = readSceneStateFromYDoc(this.doc);
        const includeParts =
          params.includeParts === "auto" ||
          params.includeParts === "all" ||
          params.includeParts === "none"
            ? params.includeParts
            : undefined;
        const maxParts =
          typeof params.maxParts === "number" && Number.isFinite(params.maxParts)
            ? params.maxParts
            : undefined;
        const layer =
          typeof params.layer === "string" && params.layer.length > 0
            ? params.layer
            : undefined;
        return this.jsonResponse({
          roomId: this.roomId,
          ...encodeSceneForLLM(scene, { includeParts, maxParts, layer }),
        });
      }

      case "query_bounds": {
        const parsedBounds = Bounds3Schema.safeParse({
          min: params.min,
          max: params.max,
        });
        if (!parsedBounds.success) {
          return this.jsonResponse(
            {
              error: "Invalid bounds: expected min and max [x, y, z] arrays",
              details: parsedBounds.error.flatten(),
            },
            400
          );
        }
        const scene = readSceneStateFromYDoc(this.doc);
        const visibleOnly =
          typeof params.visibleOnly === "boolean"
            ? params.visibleOnly
            : undefined;
        const maxParts =
          typeof params.maxParts === "number" && Number.isFinite(params.maxParts)
            ? params.maxParts
            : undefined;
        return this.jsonResponse({
          roomId: this.roomId,
          ...querySceneBounds(scene, parsedBounds.data, {
            visibleOnly,
            maxParts,
          }),
        });
      }

      case "list_layers": {
        const scene = readSceneStateFromYDoc(this.doc);
        const counts = new Map<string, number>();
        for (const part of Object.values(scene.parts)) {
          if (!part) continue;
          counts.set(part.layer, (counts.get(part.layer) ?? 0) + 1);
        }
        return this.jsonResponse({
          roomId: this.roomId,
          totalParts: Object.keys(scene.parts).length,
          layers: getOrderedLayers(scene).map((layer) => ({
            id: layer.id,
            name: layer.name,
            visible: layer.visible,
            partCount: counts.get(layer.id) ?? 0,
          })),
        });
      }

      case "inspect_diagnostics": {
        const scene = readSceneStateFromYDoc(this.doc);
        return this.jsonResponse({
          roomId: this.roomId,
          ...inspectSceneDiagnostics(scene),
        });
      }

      case "dispatch_commands": {
        const rawCommands = params.commands;
        if (
          !Array.isArray(rawCommands) ||
          rawCommands.length === 0 ||
          rawCommands.length > 200
        ) {
          return this.jsonResponse(
            {
              error:
                "Invalid commands: expected a non-empty array of 1..200 commands",
            },
            400
          );
        }

        const validated: Command[] = [];
        const errors: Array<{ index: number; error: unknown }> = [];
        for (let i = 0; i < rawCommands.length; i += 1) {
          const parsed = CommandSchema.safeParse(rawCommands[i]);
          if (parsed.success) {
            validated.push(parsed.data);
          } else {
            errors.push({ index: i, error: parsed.error.flatten() });
          }
        }
        if (errors.length > 0) {
          return this.jsonResponse(
            {
              error: "Invalid command(s)",
              details: errors,
            },
            400
          );
        }

        const batchResult = applyCommandsToYDoc(this.doc, validated, {
          origin: "mcp",
        });
        const scene = readSceneStateFromYDoc(this.doc);

        if (params.showCursor !== false) {
          const actor =
            params.actor && typeof params.actor === "object"
              ? (params.actor as { name?: unknown; color?: unknown })
              : {};
          const actorName =
            typeof actor.name === "string" && actor.name.trim()
              ? actor.name.trim()
              : "AI Co-Builder";
          const actorColor =
            typeof actor.color === "string" && actor.color.trim()
              ? actor.color.trim()
              : "#8B5CF6";

          const candidateIds = [
            ...batchResult.createdPartIds,
            ...batchResult.updatedPartIds,
          ];
          let targetPart = null;
          for (let i = candidateIds.length - 1; i >= 0; i -= 1) {
            const p = scene.parts[candidateIds[i]!];
            if (p) {
              targetPart = p;
              break;
            }
          }

          if (targetPart) {
            this.awareness.setLocalState({
              name: actorName,
              color: actorColor,
              mode: DRAW_MODE,
              position: [...targetPart.position],
              partKind: targetPart.kind,
              partRotation: [...targetPart.rotation],
              detailScale: this.normalizeDetailScale(targetPart.scale),
            });
          }
        }

        let flushed: boolean | undefined;
        if (params.flush === true) {
          flushed = await this.flushToWebApp();
        }

        return this.jsonResponse({
          roomId: this.roomId,
          ...batchResult,
          totalParts: Object.keys(scene.parts).length,
          occupiedBounds: computeOccupiedBounds(scene.parts),
          connectedSockets: this.ctx.getWebSockets().length,
          ...(flushed !== undefined ? { flushed } : {}),
        });
      }

      case "set_cursor": {
        if (params.clear === true) {
          this.awareness.setLocalState(null);
          return this.jsonResponse({
            roomId: this.roomId,
            cleared: true,
          });
        }

        const parsedPos = PositionSchema.safeParse(params.position);
        if (!parsedPos.success) {
          return this.jsonResponse(
            {
              error: "Missing or invalid cursor position [x, y, z]",
              details: parsedPos.error.flatten(),
            },
            400
          );
        }

        const parsedMode =
          params.mode !== undefined
            ? ToolModeSchema.safeParse(params.mode)
            : null;
        if (parsedMode && !parsedMode.success) {
          return this.jsonResponse(
            { error: "Invalid cursor mode" },
            400
          );
        }
        const mode: ToolMode = parsedMode?.success ? parsedMode.data : DRAW_MODE;

        const parsedRotation =
          params.partRotation !== undefined
            ? QuarterTurnSchema.safeParse(params.partRotation)
            : null;
        if (parsedRotation && !parsedRotation.success) {
          return this.jsonResponse(
            { error: "Invalid partRotation: expected [rx, ry, rz] in 0..3" },
            400
          );
        }
        const partRotation: QuarterTurn = parsedRotation?.success
          ? parsedRotation.data
          : [0, 0, 0];

        const detailScale: DetailScale =
          typeof params.detailScale === "number" &&
          (DETAIL_SCALES as readonly number[]).includes(params.detailScale)
            ? (params.detailScale as DetailScale)
            : 1;

        const cursor = {
          name:
            typeof params.name === "string" && params.name.trim()
              ? params.name.trim()
              : "AI Co-Builder",
          color:
            typeof params.color === "string" && params.color.trim()
              ? params.color.trim()
              : "#8B5CF6",
          mode,
          position: parsedPos.data,
          partKind:
            typeof params.partKind === "string" && params.partKind.trim()
              ? params.partKind.trim()
              : "cube",
          partRotation,
          detailScale,
        };

        this.awareness.setLocalState(cursor);
        return this.jsonResponse({
          roomId: this.roomId,
          active: true,
          cursor,
        });
      }

      case "room_status": {
        const scene = readSceneStateFromYDoc(this.doc);
        const stateBytes = Y.encodeStateAsUpdate(this.doc);
        return this.jsonResponse({
          roomId: this.roomId,
          connectedSockets: this.ctx.getWebSockets().length,
          dirty: this.dirty,
          hasData: stateBytes.byteLength > 2,
          byteLength: stateBytes.byteLength,
          totalParts: Object.keys(scene.parts).length,
          lastFlushStatus: this.lastFlushStatus,
          lastFlushAt: this.lastFlushAt,
        });
      }

      default:
        return this.jsonResponse(
          { error: `Unknown MCP action: ${String(action)}` },
          400
        );
    }
  }

  async alarm(): Promise<void> {
    await this.ensureLoaded();
    const ok = await this.flushToWebApp();
    if (!ok && this.dirty) {
      const meta = this.readMeta();
      const nextRetries = meta.flushRetries + 1;
      if (nextRetries <= MAX_FLUSH_RETRIES) {
        this.writeMeta(this.roomId, true, nextRetries);
        const backoffMs = FLUSH_RETRY_MS * Math.pow(3, nextRetries - 1);
        await this.scheduleFlush(backoffMs);
      } else {
        console.error(
          `[ModelRoom] Giving up snapshot flush for "${this.roomId}" after ${MAX_FLUSH_RETRIES} retries so DO can hibernate`
        );
        this.dirty = false;
        this.writeMeta(this.roomId, false, 0);
      }
    }
  }
}
