import {
  ClientMessageSchema,
  createRoomEngineState,
  normalizeRoomCode,
  PARTY_HUB_MODE_ID,
  roomAddPlayer,
  roomApplyWorldCommand,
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
  type RoomEngineState,
  type RoomEngineTransition,
  type ServerMessage,
} from "@blocks/core";

export interface GameRoomEnv {
  GAME_ROOM: DurableObjectNamespace;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

interface GameSocketAttachment {
  roomCode: string;
  playerId: string;
}

/**
 * Ephemeral, ultra-low-latency Durable Object for real-time multiplayer 3D games.
 *
 * Thin WebSocket/alarm adapter over `@blocks/core`'s pure `roomEngine` state machine:
 * - Channel 1 (World Commands, 0.5-5 Hz): Delegates all authoritative state transitions
 *   to `roomEngine`, applies alarm directives, and broadcasts outbound messages.
 * - Channel 2 (Ephemeral Poses, 12-20 Hz): Pure in-memory relay for character movement,
 *   Architect 3D cursors, bolts, and magnet pulses — zero SQLite writes, <1ms relay.
 * - Hibernation-safe: Zero setInterval loops; uses a single DO alarm() for phase timers
 *   and cancels alarms when the last player leaves so idle rooms cost $0.
 */
export class GameRoom {
  private readonly ctx: DurableObjectState;
  private engine: RoomEngineState;

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx;
    this.engine = createRoomEngineState("ROOM", PARTY_HUB_MODE_ID);
  }

  private getAttachment(ws: WebSocket): GameSocketAttachment | null {
    return (ws.deserializeAttachment() as GameSocketAttachment | null) ?? null;
  }

  private send(ws: WebSocket, message: ServerMessage) {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // Broken socket will be cleaned up on close/error
    }
  }

  private broadcast(message: ServerMessage, exclude: WebSocket | null = null) {
    const payload = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
      try {
        ws.send(payload);
      } catch {
        // Ignore broken sockets
      }
    }
  }

  private async setPhaseAlarm(targetTs: number | null) {
    if (targetTs === null) {
      if (typeof this.ctx.storage.deleteAlarm === "function") {
        await this.ctx.storage.deleteAlarm();
      }
      return;
    }
    await this.ctx.storage.setAlarm(targetTs);
  }

  private async applyTransition(
    transition: RoomEngineTransition,
    senderWs?: WebSocket,
    excludeFromBroadcast: WebSocket | null = null
  ) {
    this.engine = transition.state;
    if (transition.alarmAt !== undefined) {
      await this.setPhaseAlarm(transition.alarmAt);
    }
    if (transition.reply && senderWs) {
      this.send(senderWs, transition.reply);
    }
    for (const message of transition.broadcast) {
      this.broadcast(message, excludeFromBroadcast);
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const segments = url.pathname.slice(1).split("/").filter(Boolean);
    // Expected path: /play/<CODE> or /play/<CODE>/status
    const rawCode = segments[1] || segments[0] || "ROOM";
    const code = normalizeRoomCode(rawCode) || "ROOM";
    if (this.engine.room.code === "ROOM") {
      this.engine = {
        ...this.engine,
        room: { ...this.engine.room, code },
      };
    }

    if (request.method === "GET" && segments[2] === "status") {
      return new Response(
        JSON.stringify({
          code: this.engine.room.code,
          modeId: this.engine.room.modeId,
          phase: this.engine.room.phase,
          connectedSockets: this.ctx.getWebSockets().length,
          players: Object.values(this.engine.room.players).filter(
            (p) => p.connected
          ).length,
          roundNumber: this.engine.room.roundNumber,
          seq: this.engine.roundSeq,
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        }
      );
    }

    const upgradeHeader = request.headers.get("Upgrade");
    if (upgradeHeader?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", {
        status: 426,
        headers: corsHeaders,
      });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];

    const added = roomAddPlayer(this.engine);
    this.engine = added.state;
    const playerId = added.player.id;

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      roomCode: this.engine.room.code,
      playerId,
    } satisfies GameSocketAttachment);

    this.send(server, {
      type: "welcome",
      playerId,
      room: this.engine.room,
      scene: this.engine.scene,
      seq: this.engine.roundSeq,
    });
    for (const pickup of Object.values(this.engine.activeSalvage)) {
      this.send(server, {
        type: "salvage_spawn",
        actorId: "arena",
        pickup,
      });
    }
    for (const msg of added.broadcast) {
      this.broadcast(msg, server);
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(
    ws: WebSocket,
    rawMessage: string | ArrayBuffer
  ): Promise<void> {
    if (typeof rawMessage !== "string") return;

    let json: unknown;
    try {
      json = JSON.parse(rawMessage);
    } catch {
      return;
    }

    const parsed = ClientMessageSchema.safeParse(json);
    if (!parsed.success) {
      this.send(ws, {
        type: "error",
        code: "INVALID_MESSAGE",
        message: "Malformed game message",
      });
      return;
    }

    const msg = parsed.data;

    // Fast path: Ping/Pong RTT check (<1ms)
    if (msg.type === "ping") {
      this.send(ws, {
        type: "pong",
        clientTs: msg.clientTs,
        serverTs: Date.now(),
      });
      return;
    }

    const attachment = this.getAttachment(ws);
    const playerId = attachment?.playerId;
    if (!playerId) return;
    const player = this.engine.room.players[playerId];
    if (!player) return;

    // Fast path: Channel 2 ephemeral 20Hz pose & 12Hz cursor relays (zero disk, broadcast-first)
    if (msg.type === "entity_pose") {
      this.broadcast({ type: "entity_pose", playerId, pose: msg.pose }, ws);
      return;
    }

    if (msg.type === "cursor_pose") {
      if (player.role !== "architect") return;
      this.broadcast(
        { type: "cursor_pose", playerId, cursor: msg.cursor },
        ws
      );
      return;
    }

    if (msg.type === "fire_bolt") {
      this.broadcast({ type: "fire_bolt", playerId, bolt: msg.bolt }, ws);
      return;
    }

    if (msg.type === "magnet_pulse") {
      this.broadcast({ type: "magnet_pulse", playerId, pulse: msg.pulse }, ws);
      return;
    }

    // Channel 1: Authoritative World & Session State via pure roomEngine
    switch (msg.type) {
      case "join":
        await this.applyTransition(
          roomJoinPlayer(this.engine, playerId, msg.name, msg.preferredRole),
          ws
        );
        break;

      case "set_role":
        await this.applyTransition(
          roomSetRole(this.engine, playerId, msg.role),
          ws
        );
        break;

      case "set_mode":
        await this.applyTransition(roomSetMode(this.engine, msg.modeId), ws);
        break;

      case "swap_roles":
        await this.applyTransition(roomSwapRoles(this.engine), ws);
        break;

      case "start_round":
        await this.applyTransition(roomStartRound(this.engine, Date.now()), ws);
        break;

      case "reset_round":
        await this.applyTransition(roomResetRound(this.engine), ws);
        break;

      case "world_command":
        await this.applyTransition(
          roomApplyWorldCommand(this.engine, playerId, msg.command),
          ws
        );
        break;

      case "submit_assembly":
        await this.applyTransition(
          roomSubmitAssembly(
            this.engine,
            playerId,
            msg.name,
            msg.parts,
            Date.now()
          ),
          ws
        );
        break;

      case "salvage_spawn":
        await this.applyTransition(
          roomSpawnSalvage(this.engine, playerId, msg.pickup),
          ws
        );
        break;

      case "salvage_claim":
        await this.applyTransition(
          roomClaimSalvage(
            this.engine,
            playerId,
            msg.salvageId,
            msg.socketPosition,
            msg.rotation,
            Date.now()
          ),
          ws
        );
        break;

      case "trigger_event":
        await this.applyTransition(
          roomTriggerEvent(this.engine, playerId, msg.event),
          ws
        );
        break;
    }
  }

  async alarm(): Promise<void> {
    await this.applyTransition(
      roomTickTimers(this.engine, Date.now(), { force: true })
    );
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.cleanupSocket(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.cleanupSocket(ws);
  }

  private async cleanupSocket(ws: WebSocket): Promise<void> {
    const attachment = this.getAttachment(ws);
    if (attachment?.playerId) {
      const transition = roomRemovePlayer(this.engine, attachment.playerId);
      await this.applyTransition(transition, undefined, ws);
      return;
    }

    const remainingSockets = this.ctx
      .getWebSockets()
      .filter((sock) => sock !== ws);
    if (remainingSockets.length === 0) {
      await this.setPhaseAlarm(null);
    }
  }
}
