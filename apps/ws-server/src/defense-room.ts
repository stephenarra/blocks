import {
  createInitialDefenseState,
  DEFENSE_START_ENERGY,
  DEFENSE_TICK_DT,
  DefenseClientMessageSchema,
  normalizeRoomCode,
  placeDefenseTower,
  sellDefenseTower,
  sendNextDefenseWaveNow,
  startDefenseMatch,
  stepDefenseState,
  upgradeDefenseTower,
  type DefenseMatchState,
  type DefenseServerMessage,
} from "@blocks/core";

export interface DefenseRoomEnv {
  DEFENSE_ROOM: DurableObjectNamespace;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

const PLAYER_COLORS = [
  "#38BDF8",
  "#F43F5E",
  "#10B981",
  "#F59E0B",
  "#A855F7",
  "#EC4899",
];

interface DefenseSocketAttachment {
  roomCode: string;
  playerId: string;
}

const TICK_INTERVAL_MS = Math.round(DEFENSE_TICK_DT * 1000); // 50ms = 20Hz

/**
 * Authoritative Cloudflare Durable Object for multiplayer Tower Defense.
 *
 * - Zero host advantage: all tower placement, upgrades, enemy pathing, targeting,
 *   projectiles, and win/loss conditions run strictly inside the DO.
 * - Cost-efficient: the 20Hz tick loop runs ONLY while `phase === "playing"` and
 *   at least one player is connected, stopping automatically when idle or finished.
 */
export class DefenseRoom {
  private readonly ctx: DurableObjectState;
  private state: DefenseMatchState;
  private playerCounter = 0;
  private tickTimer: ReturnType<typeof setInterval> | null = null;

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx;
    this.state = createInitialDefenseState("DEF1");
  }

  private nextPlayerId(): string {
    this.playerCounter += 1;
    const rand = Math.random().toString(36).slice(2, 6);
    return `df_${this.playerCounter}_${rand}`;
  }

  private getAttachment(ws: WebSocket): DefenseSocketAttachment | null {
    return (ws.deserializeAttachment() as DefenseSocketAttachment | null) ?? null;
  }

  private send(ws: WebSocket, message: DefenseServerMessage) {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // Broken socket cleaned up on close
    }
  }

  private broadcast(message: DefenseServerMessage) {
    const payload = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
      } catch {
        // Ignore broken sockets
      }
    }
  }

  private ensureTickLoop() {
    if (this.state.phase !== "playing" || this.ctx.getWebSockets().length === 0) {
      this.stopTickLoop();
      return;
    }
    if (this.tickTimer !== null) return;

    this.tickTimer = setInterval(() => {
      if (this.state.phase !== "playing" || this.ctx.getWebSockets().length === 0) {
        this.stopTickLoop();
        return;
      }
      stepDefenseState(this.state, DEFENSE_TICK_DT);
      this.broadcast({ type: "snapshot", state: this.state });
      if (this.state.phase !== "playing") {
        this.stopTickLoop();
      }
    }, TICK_INTERVAL_MS);
  }

  private stopTickLoop() {
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const segments = url.pathname.slice(1).split("/").filter(Boolean);
    const code = normalizeRoomCode(segments[1] ?? "") || "DEF1";
    const subroute = segments[2];

    if (this.state.code === "DEF1" && code !== "DEF1") {
      this.state.code = code;
    }

    if (subroute === "status") {
      return new Response(
        JSON.stringify({
          code: this.state.code,
          phase: this.state.phase,
          wave: this.state.wave,
          baseHp: this.state.baseHp,
          connectedSockets: this.ctx.getWebSockets().length,
          towerCount: Object.keys(this.state.towers).length,
          enemyCount: this.state.enemies.length,
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        }
      );
    }

    const upgrade = request.headers.get("Upgrade");
    if (!upgrade || upgrade.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", {
        status: 426,
        headers: corsHeaders,
      });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    const playerId = this.nextPlayerId();
    const color =
      PLAYER_COLORS[
        Object.keys(this.state.players).length % PLAYER_COLORS.length
      ] ?? "#38BDF8";

    this.state.players[playerId] = {
      id: playerId,
      name: `Defender ${Object.keys(this.state.players).length + 1}`,
      color,
      energy: DEFENSE_START_ENERGY,
      kills: 0,
      connected: true,
    };

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      roomCode: this.state.code,
      playerId,
    } satisfies DefenseSocketAttachment);

    this.send(server, {
      type: "welcome",
      playerId,
      state: this.state,
    });
    this.broadcast({ type: "snapshot", state: this.state });
    this.ensureTickLoop();

    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string") return;
    const attachment = this.getAttachment(ws);
    if (!attachment) return;

    let raw: unknown;
    try {
      raw = JSON.parse(message);
    } catch {
      this.send(ws, { type: "error", message: "Invalid JSON" });
      return;
    }

    const parsed = DefenseClientMessageSchema.safeParse(raw);
    if (!parsed.success) {
      this.send(ws, { type: "error", message: "Invalid message schema" });
      return;
    }

    const msg = parsed.data;
    const playerId = attachment.playerId;
    const player = this.state.players[playerId];
    if (!player) return;

    switch (msg.type) {
      case "join": {
        player.name = msg.name.trim() || player.name;
        this.broadcast({ type: "snapshot", state: this.state });
        break;
      }
      case "start_match": {
        startDefenseMatch(this.state);
        this.broadcast({ type: "snapshot", state: this.state });
        this.ensureTickLoop();
        break;
      }
      case "place_tower": {
        const placed = placeDefenseTower(
          this.state,
          playerId,
          msg.kind,
          msg.x,
          msg.z
        );
        if (!placed) {
          this.send(ws, {
            type: "error",
            message: "Cannot place tower there or insufficient energy",
          });
          return;
        }
        this.broadcast({ type: "snapshot", state: this.state });
        break;
      }
      case "upgrade_tower": {
        if (!upgradeDefenseTower(this.state, playerId, msg.towerId)) {
          this.send(ws, {
            type: "error",
            message: "Cannot upgrade tower",
          });
          return;
        }
        this.broadcast({ type: "snapshot", state: this.state });
        break;
      }
      case "sell_tower": {
        if (!sellDefenseTower(this.state, playerId, msg.towerId)) {
          this.send(ws, {
            type: "error",
            message: "Only the tower owner can sell it",
          });
          return;
        }
        this.broadcast({ type: "snapshot", state: this.state });
        break;
      }
      case "send_wave": {
        if (sendNextDefenseWaveNow(this.state, playerId)) {
          this.broadcast({ type: "snapshot", state: this.state });
        }
        break;
      }
    }
  }

  webSocketClose(ws: WebSocket) {
    const attachment = this.getAttachment(ws);
    if (attachment && this.state.players[attachment.playerId]) {
      this.state.players[attachment.playerId]!.connected = false;
    }
    if (this.ctx.getWebSockets().length === 0) {
      this.stopTickLoop();
    } else {
      this.broadcast({ type: "snapshot", state: this.state });
    }
  }

  webSocketError(ws: WebSocket) {
    this.webSocketClose(ws);
  }
}
