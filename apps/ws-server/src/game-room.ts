import {
  applyCommand,
  ClientMessageSchema,
  CONTRAPTION_ARENA_MODE_ID,
  createInitialScrapyardSalvage,
  createScrapyardStarterParts,
  createShipSceneFromBlueprint,
  getPartDefinition,
  PARTY_HUB_MODE_ID,
  SCRAPYARD_RUMBLE_MODE_ID,
  getArenaSpawnSlot,
  getGameEngine,
  getGameMode,
  normalizeRoomCode,
  validateWorldCommandForSession,
  prepareArenaWorldCommand,
  type Assembly,
  type FrankensteinHighlight,
  type Part,
  type PlayerRole,
  type PlayerState,
  type RoomState,
  type RoundResult,
  type SalvagePickup,
  type SceneState,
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

const PLAYER_COLORS = [
  "#38BDF8",
  "#F43F5E",
  "#10B981",
  "#F59E0B",
  "#A855F7",
  "#EC4899",
  "#14B8A6",
  "#FB923C",
];

interface GameSocketAttachment {
  roomCode: string;
  playerId: string;
}

/**
 * Ephemeral, ultra-low-latency Durable Object for real-time multiplayer 3D games.
 *
 * - Channel 1 (World Commands, 0.5-5 Hz): Authoritative @blocks/core Commands validated
 *   against role & budget, applied to in-memory SceneState, and broadcast with monotonic seq.
 * - Channel 2 (Ephemeral Poses, 12-20 Hz): Pure in-memory relay for character movement and
 *   Architect 3D "God-Hand" cursors — zero SQLite writes, zero Postgres calls, <1ms relay.
 * - Hibernation-safe: Zero setInterval loops; uses a single DO alarm() for phase timers and
 *   cancels alarms when the last player leaves so idle rooms cost $0.
 */
export class GameRoom {
  private readonly ctx: DurableObjectState;
  private room: RoomState;
  private scene: SceneState;
  private seq = 0;
  private playerCounter = 0;
  /** In-memory authoritative salvage registry (zero SQLite writes, first-claim-wins) */
  private activeSalvage = new Map<string, SalvagePickup>();
  private salvagedCountByPlayer = new Map<string, number>();
  private salvageAttachSeq = 0;

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx;
    const mode = getGameMode(PARTY_HUB_MODE_ID);
    this.scene = mode.createInitialScene();
    this.room = {
      code: "ROOM",
      modeId: mode.id,
      phase: "lobby",
      phaseEndsAt: null,
      roundNumber: 0,
      hostId: null,
      players: {},
      buildBudgetRemaining: mode.buildBudget,
      buildBudgetMax: mode.buildBudget,
      eliminatedIds: [],
      lastResult: null,
    };
  }

  private nextPlayerId(): string {
    this.playerCounter += 1;
    const rand = Math.random().toString(36).slice(2, 6);
    return `pl_${this.playerCounter}_${rand}`;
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

  private pickAutoRole(preferred?: PlayerRole): PlayerRole {
    const mode = getGameMode(this.room.modeId);
    if (mode.roles.includes("player")) {
      return preferred === "spectator" ? "spectator" : "player";
    }
    if (preferred && preferred !== "player") return preferred;
    const active = Object.values(this.room.players).filter((p) => p.connected);
    const hasArchitect = active.some((p) => p.role === "architect");
    const hasRunner = active.some((p) => p.role === "runner");
    if (!hasArchitect) return "architect";
    if (!hasRunner) return "runner";
    return active.length % 2 === 0 ? "architect" : "runner";
  }

  private async setPhaseAlarm(targetTs: number | null) {
    this.room.phaseEndsAt = targetTs;
    if (targetTs === null) {
      if (typeof this.ctx.storage.deleteAlarm === "function") {
        await this.ctx.storage.deleteAlarm();
      }
      return;
    }
    await this.ctx.storage.setAlarm(targetTs);
  }

  private isArenaCombatMode(modeId: string): boolean {
    return (
      modeId === CONTRAPTION_ARENA_MODE_ID ||
      modeId === SCRAPYARD_RUMBLE_MODE_ID
    );
  }

  private computeAssemblyMass(assembly: Assembly | undefined): number {
    if (!assembly) return 0;
    let total = 0;
    for (const part of Object.values(assembly.parts)) {
      total += getPartDefinition(part.kind).physics.mass;
    }
    return Math.round(total * 100) / 100;
  }

  private computeFrankensteinHighlight(): FrankensteinHighlight | null {
    if (this.room.modeId !== SCRAPYARD_RUMBLE_MODE_ID) return null;
    let best: FrankensteinHighlight | null = null;
    for (const player of Object.values(this.room.players)) {
      if (player.role !== "player") continue;
      const assembly = this.scene.assemblies[player.id];
      const partCount = assembly ? Object.keys(assembly.parts).length : 0;
      const salvagedCount = this.salvagedCountByPlayer.get(player.id) ?? 0;
      const totalMass = this.computeAssemblyMass(assembly);
      const candidate: FrankensteinHighlight = {
        playerId: player.id,
        playerName: player.name,
        partCount,
        salvagedCount,
        totalMass,
      };
      if (
        !best ||
        candidate.salvagedCount > best.salvagedCount ||
        (candidate.salvagedCount === best.salvagedCount &&
          candidate.partCount > best.partCount) ||
        (candidate.salvagedCount === best.salvagedCount &&
          candidate.partCount === best.partCount &&
          candidate.totalMass > best.totalMass)
      ) {
        best = candidate;
      }
    }
    return best;
  }

  private seedScrapyardSalvage() {
    if (this.room.modeId !== SCRAPYARD_RUMBLE_MODE_ID) return;
    this.activeSalvage.clear();
    const initial = createInitialScrapyardSalvage(Date.now());
    for (const pickup of initial) {
      this.activeSalvage.set(pickup.id, pickup);
      this.broadcast({
        type: "salvage_spawn",
        actorId: "arena",
        pickup,
      });
    }
  }

  private resetSceneForCurrentMode() {
    const mode = getGameMode(this.room.modeId);
    this.scene = mode.createInitialScene();
    this.activeSalvage.clear();
    this.salvagedCountByPlayer.clear();
    this.seq += 1;
    this.room.buildBudgetRemaining = mode.buildBudget;
    this.room.buildBudgetMax = mode.buildBudget;
    this.broadcast({
      type: "scene_reset",
      scene: this.scene,
      seq: this.seq,
    });
  }

  private async beginArenaCountdown() {
    const mode = getGameMode(this.room.modeId);
    const activePlayers = Object.values(this.room.players).filter(
      (p) => p.connected && p.role === "player"
    );

    // Ensure every active player has a contraption assembly & evenly spaced spawn slot
    activePlayers.forEach((p, idx) => {
      const slot = getArenaSpawnSlot(idx, activePlayers.length);
      const halfYaw = slot.yaw / 2;
      const existing = this.scene.assemblies[p.id];
      const parts =
        existing && Object.keys(existing.parts).length > 0
          ? existing.parts
          : mode.id === SCRAPYARD_RUMBLE_MODE_ID
            ? createScrapyardStarterParts()
            : createShipSceneFromBlueprint("dart").parts;

      const assembly: Assembly = {
        id: p.id,
        name: existing?.name ?? `${p.name}'s Craft`,
        parts,
        transform: {
          position: slot.position,
          quaternion: [0, Math.sin(halfYaw), 0, Math.cos(halfYaw)],
          scale: 1,
        },
        physicsMode: "dynamic",
        ownerId: p.id,
        tags: ["contraption"],
      };
      this.scene.assemblies[p.id] = assembly;
    });

    this.seq += 1;
    this.broadcast({
      type: "scene_reset",
      scene: this.scene,
      seq: this.seq,
    });

    if (mode.countdownSec > 0) {
      this.room.phase = "countdown";
      await this.setPhaseAlarm(Date.now() + mode.countdownSec * 1000);
    } else {
      this.room.phase = "playing";
      await this.setPhaseAlarm(Date.now() + mode.roundDurationSec * 1000);
      this.seedScrapyardSalvage();
    }
    this.broadcast({ type: "room_state", room: this.room });
  }

  private async startRound() {
    const mode = getGameMode(this.room.modeId);
    this.room.roundNumber += 1;
    this.room.lastResult = null;
    this.room.eliminatedIds = [];
    for (const p of Object.values(this.room.players)) {
      p.ready = false;
    }
    this.resetSceneForCurrentMode();

    if ((mode.buildDurationSec ?? 0) > 0) {
      this.room.phase = "building";
      await this.setPhaseAlarm(
        Date.now() + (mode.buildDurationSec ?? 60) * 1000
      );
    } else if (mode.countdownSec > 0) {
      this.room.phase = "countdown";
      await this.setPhaseAlarm(Date.now() + mode.countdownSec * 1000);
    } else {
      this.room.phase = "playing";
      await this.setPhaseAlarm(Date.now() + mode.roundDurationSec * 1000);
    }

    this.broadcast({ type: "room_state", room: this.room });
  }

  private async finishRound(
    winnerRole: PlayerRole | null,
    winnerPlayerId: string | null,
    reason: string
  ) {
    if (this.room.phase === "round_end") return;
    this.room.phase = "round_end";
    await this.setPhaseAlarm(null);

    const mode = getGameMode(this.room.modeId);
    const scores: Record<string, number> = {};
    for (const player of Object.values(this.room.players)) {
      if (winnerPlayerId) {
        if (player.id === winnerPlayerId) {
          player.score += 1;
        }
      } else if (mode.cooperative && winnerRole !== null) {
        if (player.connected && player.role !== "spectator") {
          player.score += 1;
        }
      } else if (winnerRole && player.role === winnerRole) {
        player.score += 1;
      }
      scores[player.id] = player.score;
    }

    const frankensteinHighlight = this.computeFrankensteinHighlight();
    const result: RoundResult = {
      winnerRole,
      winnerPlayerId,
      reason,
      scores,
      ...(frankensteinHighlight ? { frankensteinHighlight } : {}),
    };
    this.room.lastResult = result;
    this.broadcast({
      type: "round_result",
      result,
      room: this.room,
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const segments = url.pathname.slice(1).split("/").filter(Boolean);
    // Expected path: /play/<CODE> or /play/<CODE>/status
    const rawCode = segments[1] || segments[0] || "ROOM";
    const code = normalizeRoomCode(rawCode) || "ROOM";
    if (this.room.code === "ROOM") {
      this.room.code = code;
    }

    if (request.method === "GET" && segments[2] === "status") {
      return new Response(
        JSON.stringify({
          code: this.room.code,
          modeId: this.room.modeId,
          phase: this.room.phase,
          connectedSockets: this.ctx.getWebSockets().length,
          players: Object.values(this.room.players).filter((p) => p.connected)
            .length,
          roundNumber: this.room.roundNumber,
          seq: this.seq,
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

    const playerId = this.nextPlayerId();
    const color =
      PLAYER_COLORS[(this.playerCounter - 1) % PLAYER_COLORS.length] ??
      "#38BDF8";
    const role = this.pickAutoRole();

    const player: PlayerState = {
      id: playerId,
      name: `Player ${this.playerCounter}`,
      color,
      role,
      ready: false,
      score: 0,
      connected: true,
    };
    this.room.players[playerId] = player;
    if (!this.room.hostId) {
      this.room.hostId = playerId;
    }

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      roomCode: this.room.code,
      playerId,
    } satisfies GameSocketAttachment);

    this.send(server, {
      type: "welcome",
      playerId,
      room: this.room,
      scene: this.scene,
      seq: this.seq,
    });
    for (const pickup of this.activeSalvage.values()) {
      this.send(server, {
        type: "salvage_spawn",
        actorId: "arena",
        pickup,
      });
    }
    this.broadcast({ type: "room_state", room: this.room }, server);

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
    const player = this.room.players[playerId];
    if (!player) return;

    // Fast path: Channel 2 ephemeral 20Hz pose & 12Hz cursor relays (zero disk, broadcast-first)
    if (msg.type === "entity_pose") {
      this.broadcast(
        { type: "entity_pose", playerId, pose: msg.pose },
        ws
      );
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

    // Channel 1: Authoritative World & Session State
    switch (msg.type) {
      case "join": {
        player.name = msg.name.trim().slice(0, 24) || player.name;
        if (msg.preferredRole) {
          player.role = msg.preferredRole;
        }
        this.broadcast({ type: "room_state", room: this.room });
        break;
      }

      case "set_role": {
        player.role = msg.role;
        this.broadcast({ type: "room_state", room: this.room });
        break;
      }

      case "set_mode": {
        const mode = getGameMode(msg.modeId);
        this.room.modeId = mode.id;
        this.room.phase = "lobby";
        this.room.lastResult = null;
        this.room.eliminatedIds = [];
        const isContraptionMode = mode.roles.includes("player");
        let idx = 0;
        for (const p of Object.values(this.room.players)) {
          p.ready = false;
          if (p.role !== "spectator") {
            p.role = isContraptionMode
              ? "player"
              : idx % 2 === 0
              ? "architect"
              : "runner";
            idx += 1;
          }
        }
        await this.setPhaseAlarm(null);
        this.resetSceneForCurrentMode();
        this.broadcast({ type: "room_state", room: this.room });
        break;
      }

      case "swap_roles": {
        for (const p of Object.values(this.room.players)) {
          if (p.role === "architect") p.role = "runner";
          else if (p.role === "runner") p.role = "architect";
        }
        this.broadcast({ type: "room_state", room: this.room });
        break;
      }

      case "start_round": {
        // The hub and engine-backed games (e.g. Tower Defense) have no GameRoom round.
        if (getGameEngine(getGameMode(this.room.modeId)) !== "voxel") break;
        await this.startRound();
        break;
      }

      case "reset_round": {
        this.room.phase = "lobby";
        this.room.lastResult = null;
        await this.setPhaseAlarm(null);
        this.resetSceneForCurrentMode();
        this.broadcast({ type: "room_state", room: this.room });
        break;
      }

      case "world_command": {
        const check = validateWorldCommandForSession(
          player.role,
          this.room.phase,
          msg.command,
          this.room.buildBudgetRemaining
        );
        if (!check.allowed) {
          this.send(ws, {
            type: "error",
            code: "COMMAND_REJECTED",
            message: check.reason ?? "Command not allowed",
          });
          return;
        }

        const command = prepareArenaWorldCommand(
          this.room.modeId,
          this.scene,
          msg.command
        );
        if (!command) {
          this.send(ws, {
            type: "error",
            code: "COMMAND_REJECTED",
            message: "That action is unavailable here.",
          });
          return;
        }
        const result = applyCommand(this.scene, command);
        if (!result.changed) return;

        if (this.room.phase === "playing" && check.cost > 0) {
          this.room.buildBudgetRemaining = Math.max(
            0,
            this.room.buildBudgetRemaining - check.cost
          );
        }

        this.seq += 1;
        this.broadcast({
          type: "world_delta",
          seq: this.seq,
          actorId: playerId,
          command,
          createdPartIds: result.createdPartIds,
          buildBudgetRemaining: this.room.buildBudgetRemaining,
        });
        break;
      }

      case "submit_assembly": {
        if (this.room.phase !== "building" && this.room.phase !== "lobby") {
          this.send(ws, {
            type: "error",
            code: "ASSEMBLY_LOCKED",
            message: "Contraptions can only be submitted during the workshop.",
          });
          return;
        }
        const partCount = Object.keys(msg.parts).length;
        if (partCount === 0 || partCount > 40) {
          this.send(ws, {
            type: "error",
            code: "INVALID_ASSEMBLY",
            message: "Contraption must have between 1 and 40 parts.",
          });
          return;
        }
        const activePlayers = Object.values(this.room.players).filter(
          (p) => p.connected && p.role === "player"
        );
        const slotIndex = Math.max(
          0,
          activePlayers.findIndex((p) => p.id === playerId)
        );
        const slot = getArenaSpawnSlot(slotIndex, Math.max(1, activePlayers.length));
        const halfYaw = slot.yaw / 2;
        const assembly: Assembly = {
          id: playerId,
          name: msg.name.trim().slice(0, 32) || `${player.name}'s Craft`,
          parts: msg.parts,
          transform: {
            position: slot.position,
            quaternion: [0, Math.sin(halfYaw), 0, Math.cos(halfYaw)],
            scale: 1,
          },
          physicsMode: "dynamic",
          ownerId: playerId,
          tags: ["contraption"],
        };
        const cmd = { type: "add_assembly" as const, assembly };
        applyCommand(this.scene, cmd);
        player.ready = true;
        this.seq += 1;
        this.broadcast({
          type: "world_delta",
          seq: this.seq,
          actorId: playerId,
          command: cmd,
          buildBudgetRemaining: this.room.buildBudgetRemaining,
        });
        this.broadcast({ type: "room_state", room: this.room });

        if (
          this.room.phase === "building" &&
          activePlayers.length > 0 &&
          activePlayers.every((p) => p.ready)
        ) {
          await this.beginArenaCountdown();
        }
        break;
      }

      case "salvage_spawn": {
        if (this.room.phase !== "playing") return;
        if (this.activeSalvage.has(msg.pickup.id)) return;
        // Cap in-memory salvage pool so rooms stay bounded (zero SQLite writes)
        if (this.activeSalvage.size >= 64) {
          const oldestKey = this.activeSalvage.keys().next().value;
          if (oldestKey) this.activeSalvage.delete(oldestKey);
        }
        this.activeSalvage.set(msg.pickup.id, msg.pickup);
        this.broadcast({
          type: "salvage_spawn",
          actorId: playerId,
          pickup: msg.pickup,
        });
        break;
      }

      case "salvage_claim": {
        if (this.room.phase !== "playing") return;
        // Authoritative first-claim-wins resolution (pure in-memory, zero SQLite writes)
        const pickup = this.activeSalvage.get(msg.salvageId);
        if (!pickup) return;
        if (
          pickup.ownerId === playerId &&
          Date.now() < pickup.ownerPickupCooldownUntil
        ) {
          return;
        }

        // Claim wins immediately — delete before broadcasting so concurrent claims lose
        this.activeSalvage.delete(msg.salvageId);
        this.salvageAttachSeq += 1;
        const attachedPartId = `slv_part_${this.salvageAttachSeq}`;
        const attachedPart: Part = {
          ...pickup.part,
          position: [...msg.socketPosition],
          rotation: [...msg.rotation],
        };

        const assembly = this.scene.assemblies[playerId];
        if (assembly) {
          assembly.parts[attachedPartId] = attachedPart;
        }
        this.salvagedCountByPlayer.set(
          playerId,
          (this.salvagedCountByPlayer.get(playerId) ?? 0) + 1
        );

        const assemblyPartCount = assembly
          ? Object.keys(assembly.parts).length
          : 1;
        const assemblyMass = this.computeAssemblyMass(assembly);

        this.broadcast({
          type: "salvage_claim",
          salvageId: msg.salvageId,
          claimerId: playerId,
          attachedPartId,
          part: attachedPart,
          socketPosition: msg.socketPosition,
          rotation: msg.rotation,
          assemblyPartCount,
          assemblyMass,
        });
        break;
      }

      case "trigger_event": {
        if (this.room.phase !== "playing") return;
        const mode = getGameMode(this.room.modeId);
        if (msg.event === "goal_reached" && player.role === "runner") {
          await this.finishRound(
            "runner",
            playerId,
            mode.cooperative
              ? `${player.name} reached the Goal with the guide!`
              : `${player.name} reached the Goal Beacon!`
          );
        } else if (
          msg.event === "eliminated" &&
          this.isArenaCombatMode(mode.id)
        ) {
          if (!this.room.eliminatedIds.includes(playerId)) {
            this.room.eliminatedIds = [...this.room.eliminatedIds, playerId];
          }
          const activePlayers = Object.values(this.room.players).filter(
            (p) => p.connected && p.role === "player"
          );
          const survivors = activePlayers.filter(
            (p) => !this.room.eliminatedIds.includes(p.id)
          );
          if (activePlayers.length > 1 && survivors.length <= 1) {
            const champ = survivors[0] ?? null;
            await this.finishRound(
              champ ? "player" : null,
              champ?.id ?? null,
              champ
                ? `${champ.name} wins ${mode.name}!`
                : "Double knockout — draw!"
            );
          } else if (activePlayers.length === 1 && survivors.length === 0) {
            await this.finishRound(
              null,
              null,
              `${player.name} was knocked out of the arena!`
            );
          } else {
            this.broadcast({ type: "room_state", room: this.room });
          }
        } else if (msg.event === "player_fell" && player.role === "runner") {
          // Runners respawn cleanly on Start Pad in-client; no instant round loss
          // unless we want fall counters later.
        }
        break;
      }
    }
  }

  async alarm(): Promise<void> {
    const mode = getGameMode(this.room.modeId);
    if (this.room.phase === "building") {
      await this.beginArenaCountdown();
      return;
    }

    if (this.room.phase === "countdown") {
      this.room.phase = "playing";
      await this.setPhaseAlarm(Date.now() + mode.roundDurationSec * 1000);
      this.broadcast({ type: "room_state", room: this.room });
      this.seedScrapyardSalvage();
      return;
    }

    if (this.room.phase === "playing") {
      if (this.isArenaCombatMode(mode.id)) {
        const survivors = Object.values(this.room.players).filter(
          (p) =>
            p.connected &&
            p.role === "player" &&
            !this.room.eliminatedIds.includes(p.id)
        );
        let champ: PlayerState | null =
          survivors.length === 1 ? survivors[0]! : null;

        // In Scrapyard Rumble timed mode, highest salvage mass/count breaks ties among survivors
        if (!champ && mode.id === SCRAPYARD_RUMBLE_MODE_ID && survivors.length > 1) {
          const ranked = [...survivors].sort((a, b) => {
            const massDiff =
              this.computeAssemblyMass(this.scene.assemblies[b.id]) -
              this.computeAssemblyMass(this.scene.assemblies[a.id]);
            if (Math.abs(massDiff) > 0.01) return massDiff;
            return (
              (this.salvagedCountByPlayer.get(b.id) ?? 0) -
              (this.salvagedCountByPlayer.get(a.id) ?? 0)
            );
          });
          champ = ranked[0] ?? null;
        }

        await this.finishRound(
          champ ? "player" : null,
          champ?.id ?? null,
          champ
            ? mode.id === SCRAPYARD_RUMBLE_MODE_ID
              ? `Time up! ${champ.name} dominates the Scrapyard!`
              : `Time up! ${champ.name} stands victorious!`
            : `Time up! ${survivors.length} contraption(s) survived the arena!`
        );
        return;
      }

      await this.finishRound(
        mode.cooperative ? null : "architect",
        null,
        mode.cooperative
          ? "Time expired before crossing the chasm!"
          : "Time expired! The Architect held the course!"
      );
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
    if (attachment?.playerId && this.room.players[attachment.playerId]) {
      delete this.room.players[attachment.playerId];
      if (this.room.hostId === attachment.playerId) {
        const remaining = Object.keys(this.room.players);
        this.room.hostId = remaining[0] ?? null;
      }
    }

    const remainingSockets = this.ctx
      .getWebSockets()
      .filter((sock) => sock !== ws);

    if (remainingSockets.length === 0) {
      // Cancel pending alarms so the Durable Object hibernates at $0 idle cost
      await this.setPhaseAlarm(null);
      // An empty party starts fresh at the lobby for whoever joins next.
      const hub = getGameMode(PARTY_HUB_MODE_ID);
      this.room.modeId = hub.id;
      this.room.phase = "lobby";
      this.room.phaseEndsAt = null;
      this.room.roundNumber = 0;
      this.room.lastResult = null;
      this.room.eliminatedIds = [];
      this.room.buildBudgetRemaining = hub.buildBudget;
      this.room.buildBudgetMax = hub.buildBudget;
      this.scene = hub.createInitialScene();
      this.activeSalvage.clear();
      this.salvagedCountByPlayer.clear();
      return;
    }

    this.broadcast({ type: "room_state", room: this.room }, ws);
  }
}
