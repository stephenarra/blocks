import {
  ServerMessageSchema,
  normalizeRoomCode,
  type BoltEvent,
  type ClientMessage,
  type Command,
  type CursorPose,
  type EntityPose,
  type MagnetPulseEvent,
  type Part,
  type PlayerRole,
  type Position,
  type QuarterTurn,
  type SalvagePickup,
  type ServerMessage,
} from "@blocks/core";
import { env } from "@/env.mjs";

const wsServerUrl = env.NEXT_PUBLIC_WS_SERVER || "ws://localhost:4444";

export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "closed";

export interface GameClientCallbacks {
  onMessage: (message: ServerMessage) => void;
  onStatusChange?: (status: ConnectionStatus) => void;
  onRttChange?: (rttMs: number) => void;
}

/**
 * Reconnect-safe WebSocket client for Blocks GameRoom Durable Objects (/play/<CODE>).
 * Measures live RTT via lightweight ping/pong every 4s while connected.
 */
export class GameClient {
  private readonly url: string;
  private readonly callbacks: GameClientCallbacks;
  private ws: WebSocket | null = null;
  private destroyed = false;
  private serverClockOffset: number | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor(code: string, callbacks: GameClientCallbacks) {
    const clean = normalizeRoomCode(code) || "ROOM";
    const base = wsServerUrl.replace(/\/$/, "");
    this.url = `${base}/play/${encodeURIComponent(clean)}`;
    this.callbacks = callbacks;
    this.connect();
  }

  private setStatus(status: ConnectionStatus) {
    this.callbacks.onStatusChange?.(status);
  }

  private connect() {
    if (this.destroyed || typeof WebSocket === "undefined") return;
    this.setStatus(this.reconnectAttempts === 0 ? "connecting" : "reconnecting");

    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.destroyed) {
        ws.close();
        return;
      }
      this.reconnectAttempts = 0;
      this.setStatus("connected");
      this.send({ type: "ping", clientTs: performance.now() });
      this.startPingLoop();
    };

    ws.onmessage = (event) => {
      if (typeof event.data !== "string") return;
      try {
        const parsed = ServerMessageSchema.safeParse(JSON.parse(event.data));
        if (!parsed.success) return;
        const msg = parsed.data;
        if (msg.type === "pong") {
          const rtt = Math.max(1, Math.round(performance.now() - msg.clientTs));
          this.serverClockOffset = msg.serverTs + rtt / 2 - performance.now();
          this.callbacks.onRttChange?.(rtt);
          return;
        }
        this.callbacks.onMessage(msg);
      } catch {
        // Ignore malformed server packets
      }
    };

    ws.onclose = () => {
      this.stopPingLoop();
      if (this.destroyed) {
        this.setStatus("closed");
        return;
      }
      this.setStatus("reconnecting");
      const delay = Math.min(500 * Math.pow(1.8, this.reconnectAttempts), 8000);
      this.reconnectAttempts += 1;
      this.reconnectTimer = setTimeout(() => this.connect(), delay);
    };

    ws.onerror = () => {
      // onclose will trigger reconnect cleanly
    };
  }

  getServerTime(): number {
    return this.serverClockOffset === null
      ? Date.now()
      : performance.now() + this.serverClockOffset;
  }

  private startPingLoop() {
    this.stopPingLoop();
    this.pingTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.send({ type: "ping", clientTs: performance.now() });
      }
    }, 4000);
  }

  private stopPingLoop() {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  send(message: ClientMessage) {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(message));
  }

  sendJoin(name: string, preferredRole?: PlayerRole) {
    this.send({ type: "join", name, preferredRole });
  }

  sendSetRole(role: PlayerRole) {
    this.send({ type: "set_role", role });
  }

  sendSetMode(modeId: string) {
    this.send({ type: "set_mode", modeId });
  }

  sendStartRound() {
    this.send({ type: "start_round" });
  }

  sendResetRound() {
    this.send({ type: "reset_round" });
  }

  sendSwapRoles() {
    this.send({ type: "swap_roles" });
  }

  sendWorldCommand(command: Command) {
    this.send({ type: "world_command", command });
  }

  sendEntityPose(pose: EntityPose) {
    this.send({ type: "entity_pose", pose });
  }

  sendCursorPose(cursor: CursorPose) {
    this.send({ type: "cursor_pose", cursor });
  }

  sendSubmitAssembly(name: string, parts: Record<string, Part>) {
    this.send({ type: "submit_assembly", name, parts });
  }

  sendFireBolt(bolt: BoltEvent) {
    this.send({ type: "fire_bolt", bolt });
  }

  sendSalvageSpawn(pickup: SalvagePickup) {
    this.send({ type: "salvage_spawn", pickup });
  }

  sendSalvageClaim(
    salvageId: string,
    socketPosition: Position,
    rotation: QuarterTurn
  ) {
    this.send({ type: "salvage_claim", salvageId, socketPosition, rotation });
  }

  sendMagnetPulse(pulse: MagnetPulseEvent) {
    this.send({ type: "magnet_pulse", pulse });
  }

  sendTriggerEvent(event: "goal_reached" | "player_fell" | "eliminated") {
    this.send({ type: "trigger_event", event });
  }

  destroy() {
    this.destroyed = true;
    this.stopPingLoop();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
    this.setStatus("closed");
  }
}
