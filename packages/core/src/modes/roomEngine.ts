import { applyCommand } from "../commands";
import {
  CONTRAPTION_ARENA_MODE_ID,
  createInitialScrapyardSalvage,
  createScrapyardStarterParts,
  getArenaSpawnSlot,
  getGameEngine,
  getGameMode,
  normalizeRoomCode,
  PARTY_HUB_MODE_ID,
  prepareArenaWorldCommand,
  SCRAPYARD_RUMBLE_MODE_ID,
  validateWorldCommandForSession,
  type FrankensteinHighlight,
  type PlayerRole,
  type PlayerState,
  type RoomState,
  type RoundResult,
  type ServerMessage,
} from "./multiplayer";
import { getPartDefinition, type QuarterTurn } from "../parts";
import type { Assembly, Command, Part, Position, SceneState } from "../schema";
import { createShipSceneFromBlueprint, type SalvagePickup } from "../sockets";

export const ROOM_PLAYER_COLORS = [
  "#38BDF8",
  "#F43F5E",
  "#10B981",
  "#F59E0B",
  "#A855F7",
  "#EC4899",
  "#14B8A6",
  "#FB923C",
] as const;

const MAX_ACTIVE_SALVAGE = 64;

/**
 * Pure, runtime-agnostic state for a multiplayer or local solo party room.
 * Shared identically by the Cloudflare Durable Object (`GameRoom`) and the
 * client-side solo fallback (`localPartyRoom.ts`).
 */
export interface RoomEngineState {
  room: RoomState;
  scene: SceneState;
  roundSeq: number;
  playerCounter: number;
  activeSalvage: Record<string, SalvagePickup>;
  salvagedCountByPlayer: Record<string, number>;
  salvageAttachSeq: number;
}

/**
 * Result of any pure room engine transition.
 */
export interface RoomEngineTransition {
  state: RoomEngineState;
  /** Messages to broadcast to all connected clients in order. */
  broadcast: ServerMessage[];
  /** Optional direct reply (e.g. validation error) sent only to the acting player. */
  reply?: ServerMessage;
  /**
   * Alarm directive for the host runtime:
   * - `undefined`: leave any existing alarm unchanged
   * - `null`: cancel/clear any pending alarm
   * - `number`: schedule next alarm at this epoch timestamp (ms)
   */
  alarmAt?: number | null;
  /** Whether the transition mutated room or scene state. */
  changed: boolean;
}

export interface AddPlayerOptions {
  id?: string;
  name?: string;
  color?: string;
  preferredRole?: PlayerRole;
  rng?: () => number;
}

export interface AddPlayerTransition extends RoomEngineTransition {
  player: PlayerState;
}

export type RoomTriggerEventType = "goal_reached" | "player_fell" | "eliminated";

// ---------------------------------------------------------------------------
// Internal pure cloning & domain helpers
// ---------------------------------------------------------------------------

const cloneScene = (scene: SceneState): SceneState => ({
  ...scene,
  parts: { ...scene.parts },
  assemblies: Object.fromEntries(
    Object.entries(scene.assemblies).map(([id, asm]) => [
      id,
      { ...asm, parts: { ...asm.parts } },
    ])
  ),
  layers: { ...scene.layers },
  layerOrder: [...scene.layerOrder],
});

const cloneRoom = (room: RoomState): RoomState => ({
  ...room,
  players: Object.fromEntries(
    Object.entries(room.players).map(([id, p]) => [id, { ...p }])
  ),
  eliminatedIds: [...room.eliminatedIds],
  lastResult: room.lastResult ? { ...room.lastResult } : null,
});

const isArenaCombatMode = (modeId: string): boolean =>
  modeId === CONTRAPTION_ARENA_MODE_ID || modeId === SCRAPYARD_RUMBLE_MODE_ID;

const computeAssemblyMass = (assembly: Assembly | undefined): number => {
  if (!assembly) return 0;
  let total = 0;
  for (const part of Object.values(assembly.parts)) {
    total += getPartDefinition(part.kind).physics.mass;
  }
  return Math.round(total * 100) / 100;
};

const pickAutoRole = (
  room: RoomState,
  preferred?: PlayerRole
): PlayerRole => {
  const mode = getGameMode(room.modeId);
  if (mode.roles.includes("player")) {
    return preferred === "spectator" ? "spectator" : "player";
  }
  if (preferred && preferred !== "player") return preferred;
  const active = Object.values(room.players).filter((p) => p.connected);
  const hasArchitect = active.some((p) => p.role === "architect");
  const hasRunner = active.some((p) => p.role === "runner");
  if (!hasArchitect) return "architect";
  if (!hasRunner) return "runner";
  return active.length % 2 === 0 ? "architect" : "runner";
};

const defaultStarterPartsForMode = (modeId: string): Record<string, Part> =>
  modeId === SCRAPYARD_RUMBLE_MODE_ID
    ? createScrapyardStarterParts()
    : createShipSceneFromBlueprint("dart").parts;

const computeFrankensteinHighlight = (
  room: RoomState,
  scene: SceneState,
  salvagedCountByPlayer: Record<string, number>
): FrankensteinHighlight | null => {
  if (room.modeId !== SCRAPYARD_RUMBLE_MODE_ID) return null;
  let best: FrankensteinHighlight | null = null;
  for (const player of Object.values(room.players)) {
    if (player.role !== "player") continue;
    const assembly = scene.assemblies[player.id];
    const partCount = assembly ? Object.keys(assembly.parts).length : 0;
    const salvagedCount = salvagedCountByPlayer[player.id] ?? 0;
    const totalMass = computeAssemblyMass(assembly);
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
};

const seedScrapyardSalvage = (
  modeId: string,
  now: number
): {
  activeSalvage: Record<string, SalvagePickup>;
  messages: ServerMessage[];
} => {
  if (modeId !== SCRAPYARD_RUMBLE_MODE_ID) {
    return { activeSalvage: {}, messages: [] };
  }
  const activeSalvage: Record<string, SalvagePickup> = {};
  const messages: ServerMessage[] = [];
  for (const pickup of createInitialScrapyardSalvage(now)) {
    activeSalvage[pickup.id] = pickup;
    messages.push({
      type: "salvage_spawn",
      actorId: "arena",
      pickup,
    });
  }
  return { activeSalvage, messages };
};

const beginArenaCountdown = (
  state: RoomEngineState,
  now: number,
  priorBroadcast: ServerMessage[] = []
): RoomEngineTransition => {
  const mode = getGameMode(state.room.modeId);
  const room = cloneRoom(state.room);
  const scene = cloneScene(state.scene);
  const activePlayers = Object.values(room.players).filter(
    (p) => p.connected && p.role === "player"
  );

  // Ensure every active player has a contraption assembly & evenly spaced spawn slot
  activePlayers.forEach((p, idx) => {
    const slot = getArenaSpawnSlot(idx, activePlayers.length);
    const halfYaw = slot.yaw / 2;
    const existing = scene.assemblies[p.id];
    const parts =
      existing && Object.keys(existing.parts).length > 0
        ? existing.parts
        : defaultStarterPartsForMode(mode.id);

    scene.assemblies[p.id] = {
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
  });

  const roundSeq = state.roundSeq + 1;
  const broadcast: ServerMessage[] = [
    ...priorBroadcast,
    { type: "scene_reset", scene, seq: roundSeq },
  ];

  let activeSalvage = { ...state.activeSalvage };
  let alarmAt: number;
  if (mode.countdownSec > 0) {
    room.phase = "countdown";
    alarmAt = now + mode.countdownSec * 1000;
    room.phaseEndsAt = alarmAt;
  } else {
    room.phase = "playing";
    alarmAt = now + mode.roundDurationSec * 1000;
    room.phaseEndsAt = alarmAt;
    const seeded = seedScrapyardSalvage(mode.id, now);
    activeSalvage = seeded.activeSalvage;
    broadcast.push(...seeded.messages);
  }
  broadcast.push({ type: "room_state", room });

  return {
    state: {
      ...state,
      room,
      scene,
      roundSeq,
      activeSalvage,
    },
    broadcast,
    alarmAt,
    changed: true,
  };
};

const finishRound = (
  state: RoomEngineState,
  winnerRole: PlayerRole | null,
  winnerPlayerId: string | null,
  reason: string
): RoomEngineTransition => {
  if (state.room.phase === "round_end") {
    return { state, broadcast: [], changed: false };
  }
  const room = cloneRoom(state.room);
  room.phase = "round_end";
  room.phaseEndsAt = null;

  const mode = getGameMode(room.modeId);
  const scores: Record<string, number> = {};
  for (const player of Object.values(room.players)) {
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

  const frankensteinHighlight = computeFrankensteinHighlight(
    room,
    state.scene,
    state.salvagedCountByPlayer
  );
  const result: RoundResult = {
    winnerRole,
    winnerPlayerId,
    reason,
    scores,
    ...(frankensteinHighlight ? { frankensteinHighlight } : {}),
  };
  room.lastResult = result;

  return {
    state: {
      ...state,
      room,
    },
    broadcast: [
      {
        type: "round_result",
        result,
        room,
      },
    ],
    alarmAt: null,
    changed: true,
  };
};

// ---------------------------------------------------------------------------
// Public pure state-machine transitions
// ---------------------------------------------------------------------------

export const createRoomEngineState = (
  code: string,
  initialMode?: string
): RoomEngineState => {
  const mode = getGameMode(initialMode ?? PARTY_HUB_MODE_ID);
  const normalizedCode = normalizeRoomCode(code) || "ROOM";
  return {
    room: {
      code: normalizedCode,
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
    },
    scene: mode.createInitialScene(),
    roundSeq: 0,
    playerCounter: 0,
    activeSalvage: {},
    salvagedCountByPlayer: {},
    salvageAttachSeq: 0,
  };
};

export const roomAddPlayer = (
  state: RoomEngineState,
  options: AddPlayerOptions = {}
): AddPlayerTransition => {
  const room = cloneRoom(state.room);
  const nextCounter = state.playerCounter + 1;
  const rng = options.rng ?? Math.random;
  const rand = rng().toString(36).slice(2, 6);
  const id = options.id ?? `pl_${nextCounter}_${rand}`;
  const color =
    options.color ??
    ROOM_PLAYER_COLORS[(nextCounter - 1) % ROOM_PLAYER_COLORS.length] ??
    "#38BDF8";
  const role = pickAutoRole(room, options.preferredRole);
  const player: PlayerState = {
    id,
    name: options.name ?? `Player ${nextCounter}`,
    color,
    role,
    ready: false,
    score: 0,
    connected: true,
  };
  room.players[id] = player;
  if (!room.hostId) {
    room.hostId = id;
  }

  return {
    state: {
      ...state,
      room,
      playerCounter: nextCounter,
    },
    player,
    broadcast: [{ type: "room_state", room }],
    changed: true,
  };
};

export const roomJoinPlayer = (
  state: RoomEngineState,
  playerId: string,
  name: string,
  preferredRole?: PlayerRole
): RoomEngineTransition => {
  if (!state.room.players[playerId]) {
    return { state, broadcast: [], changed: false };
  }
  const room = cloneRoom(state.room);
  const player = room.players[playerId]!;
  player.name = name.trim().slice(0, 24) || player.name;
  if (preferredRole) {
    player.role = preferredRole;
  }
  return {
    state: { ...state, room },
    broadcast: [{ type: "room_state", room }],
    changed: true,
  };
};

export const roomRemovePlayer = (
  state: RoomEngineState,
  playerId: string
): RoomEngineTransition => {
  const room = cloneRoom(state.room);
  if (room.players[playerId]) {
    delete room.players[playerId];
    if (room.hostId === playerId) {
      room.hostId = Object.keys(room.players)[0] ?? null;
    }
  }

  if (Object.keys(room.players).length === 0) {
    const hub = getGameMode(PARTY_HUB_MODE_ID);
    const resetRoom: RoomState = {
      ...room,
      modeId: hub.id,
      phase: "lobby",
      phaseEndsAt: null,
      roundNumber: 0,
      hostId: null,
      players: {},
      lastResult: null,
      eliminatedIds: [],
      buildBudgetRemaining: hub.buildBudget,
      buildBudgetMax: hub.buildBudget,
    };
    return {
      state: {
        ...state,
        room: resetRoom,
        scene: hub.createInitialScene(),
        activeSalvage: {},
        salvagedCountByPlayer: {},
      },
      broadcast: [],
      alarmAt: null,
      changed: true,
    };
  }

  return {
    state: { ...state, room },
    broadcast: [{ type: "room_state", room }],
    changed: true,
  };
};

export const roomSetMode = (
  state: RoomEngineState,
  modeId: string
): RoomEngineTransition => {
  const mode = getGameMode(modeId);
  const room = cloneRoom(state.room);
  room.modeId = mode.id;
  room.phase = "lobby";
  room.phaseEndsAt = null;
  room.lastResult = null;
  room.eliminatedIds = [];
  room.buildBudgetRemaining = mode.buildBudget;
  room.buildBudgetMax = mode.buildBudget;

  const isContraptionMode = mode.roles.includes("player");
  let idx = 0;
  for (const p of Object.values(room.players)) {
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

  const scene = mode.createInitialScene();
  const roundSeq = state.roundSeq + 1;

  return {
    state: {
      ...state,
      room,
      scene,
      roundSeq,
      activeSalvage: {},
      salvagedCountByPlayer: {},
    },
    broadcast: [
      { type: "scene_reset", scene, seq: roundSeq },
      { type: "room_state", room },
    ],
    alarmAt: null,
    changed: true,
  };
};

export const roomSetRole = (
  state: RoomEngineState,
  playerId: string,
  role: PlayerRole
): RoomEngineTransition => {
  if (!state.room.players[playerId]) {
    return { state, broadcast: [], changed: false };
  }
  const room = cloneRoom(state.room);
  room.players[playerId]!.role = role;
  return {
    state: { ...state, room },
    broadcast: [{ type: "room_state", room }],
    changed: true,
  };
};

export const roomSwapRoles = (state: RoomEngineState): RoomEngineTransition => {
  const room = cloneRoom(state.room);
  for (const p of Object.values(room.players)) {
    if (p.role === "architect") p.role = "runner";
    else if (p.role === "runner") p.role = "architect";
  }
  return {
    state: { ...state, room },
    broadcast: [{ type: "room_state", room }],
    changed: true,
  };
};

export const roomStartRound = (
  state: RoomEngineState,
  now: number = Date.now()
): RoomEngineTransition => {
  const mode = getGameMode(state.room.modeId);
  // The hub and engine-backed games (e.g. Tower Defense) have no GameRoom round.
  if (getGameEngine(mode) !== "voxel") {
    return { state, broadcast: [], changed: false };
  }

  const room = cloneRoom(state.room);
  room.roundNumber += 1;
  room.lastResult = null;
  room.eliminatedIds = [];
  room.buildBudgetRemaining = mode.buildBudget;
  room.buildBudgetMax = mode.buildBudget;
  for (const p of Object.values(room.players)) {
    p.ready = false;
  }

  const scene = mode.createInitialScene();
  const roundSeq = state.roundSeq + 1;

  let alarmAt: number;
  if ((mode.buildDurationSec ?? 0) > 0) {
    room.phase = "building";
    alarmAt = now + (mode.buildDurationSec ?? 60) * 1000;
  } else if (mode.countdownSec > 0) {
    room.phase = "countdown";
    alarmAt = now + mode.countdownSec * 1000;
  } else {
    room.phase = "playing";
    alarmAt = now + mode.roundDurationSec * 1000;
  }
  room.phaseEndsAt = alarmAt;

  return {
    state: {
      ...state,
      room,
      scene,
      roundSeq,
      activeSalvage: {},
      salvagedCountByPlayer: {},
    },
    broadcast: [
      { type: "scene_reset", scene, seq: roundSeq },
      { type: "room_state", room },
    ],
    alarmAt,
    changed: true,
  };
};

export const roomResetRound = (
  state: RoomEngineState
): RoomEngineTransition => {
  const mode = getGameMode(state.room.modeId);
  const room = cloneRoom(state.room);
  room.phase = "lobby";
  room.phaseEndsAt = null;
  room.lastResult = null;
  room.eliminatedIds = [];
  room.buildBudgetRemaining = mode.buildBudget;
  room.buildBudgetMax = mode.buildBudget;

  const scene = mode.createInitialScene();
  const roundSeq = state.roundSeq + 1;

  return {
    state: {
      ...state,
      room,
      scene,
      roundSeq,
      activeSalvage: {},
      salvagedCountByPlayer: {},
    },
    broadcast: [
      { type: "scene_reset", scene, seq: roundSeq },
      { type: "room_state", room },
    ],
    alarmAt: null,
    changed: true,
  };
};

export const roomApplyWorldCommand = (
  state: RoomEngineState,
  playerId: string,
  rawCommand: Command
): RoomEngineTransition => {
  const player = state.room.players[playerId];
  const role: PlayerRole = player?.role ?? "architect";
  const check = validateWorldCommandForSession(
    role,
    state.room.phase,
    rawCommand,
    state.room.buildBudgetRemaining
  );
  if (!check.allowed) {
    return {
      state,
      broadcast: [],
      reply: {
        type: "error",
        code: "COMMAND_REJECTED",
        message: check.reason ?? "Command not allowed",
      },
      changed: false,
    };
  }

  const scene = cloneScene(state.scene);
  const command = prepareArenaWorldCommand(state.room.modeId, scene, rawCommand);
  if (!command) {
    return {
      state,
      broadcast: [],
      reply: {
        type: "error",
        code: "COMMAND_REJECTED",
        message: "That action is unavailable here.",
      },
      changed: false,
    };
  }

  const result = applyCommand(scene, command);
  if (!result.changed) {
    return { state, broadcast: [], changed: false };
  }

  const room = cloneRoom(state.room);
  if (room.phase === "playing" && check.cost > 0) {
    room.buildBudgetRemaining = Math.max(
      0,
      room.buildBudgetRemaining - check.cost
    );
  }
  const roundSeq = state.roundSeq + 1;

  return {
    state: {
      ...state,
      room,
      scene,
      roundSeq,
    },
    broadcast: [
      {
        type: "world_delta",
        seq: roundSeq,
        actorId: playerId,
        command,
        createdPartIds: result.createdPartIds,
        buildBudgetRemaining: room.buildBudgetRemaining,
      },
    ],
    changed: true,
  };
};

export const roomSubmitAssembly = (
  state: RoomEngineState,
  playerId: string,
  name: string,
  parts: Record<string, Part>,
  now: number = Date.now()
): RoomEngineTransition => {
  const player = state.room.players[playerId];
  if (!player) {
    return { state, broadcast: [], changed: false };
  }
  if (state.room.phase !== "building" && state.room.phase !== "lobby") {
    return {
      state,
      broadcast: [],
      reply: {
        type: "error",
        code: "ASSEMBLY_LOCKED",
        message: "Contraptions can only be submitted during the workshop.",
      },
      changed: false,
    };
  }

  const partCount = Object.keys(parts).length;
  if (partCount === 0 || partCount > 40) {
    return {
      state,
      broadcast: [],
      reply: {
        type: "error",
        code: "INVALID_ASSEMBLY",
        message: "Contraption must have between 1 and 40 parts.",
      },
      changed: false,
    };
  }

  const room = cloneRoom(state.room);
  const scene = cloneScene(state.scene);
  const activePlayers = Object.values(room.players).filter(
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
    name: name.trim().slice(0, 32) || `${player.name}'s Craft`,
    parts,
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
  applyCommand(scene, cmd);
  room.players[playerId]!.ready = true;
  const roundSeq = state.roundSeq + 1;

  const updatedState: RoomEngineState = {
    ...state,
    room,
    scene,
    roundSeq,
  };
  const broadcast: ServerMessage[] = [
    {
      type: "world_delta",
      seq: roundSeq,
      actorId: playerId,
      command: cmd,
      buildBudgetRemaining: room.buildBudgetRemaining,
    },
    { type: "room_state", room },
  ];

  const updatedActive = Object.values(room.players).filter(
    (p) => p.connected && p.role === "player"
  );
  if (
    room.phase === "building" &&
    updatedActive.length > 0 &&
    updatedActive.every((p) => p.ready)
  ) {
    return beginArenaCountdown(updatedState, now, broadcast);
  }

  return {
    state: updatedState,
    broadcast,
    changed: true,
  };
};

export const roomSpawnSalvage = (
  state: RoomEngineState,
  actorId: string,
  pickup: SalvagePickup
): RoomEngineTransition => {
  if (state.room.phase !== "playing") {
    return { state, broadcast: [], changed: false };
  }
  if (state.activeSalvage[pickup.id]) {
    return { state, broadcast: [], changed: false };
  }
  const activeSalvage: Record<string, SalvagePickup> = {
    ...state.activeSalvage,
  };
  const keys = Object.keys(activeSalvage);
  if (keys.length >= MAX_ACTIVE_SALVAGE) {
    const oldestKey = keys[0];
    if (oldestKey) delete activeSalvage[oldestKey];
  }
  activeSalvage[pickup.id] = pickup;

  return {
    state: {
      ...state,
      activeSalvage,
    },
    broadcast: [
      {
        type: "salvage_spawn",
        actorId,
        pickup,
      },
    ],
    changed: true,
  };
};

export const roomClaimSalvage = (
  state: RoomEngineState,
  playerId: string,
  salvageId: string,
  socketPosition: Position,
  rotation: QuarterTurn,
  now: number = Date.now()
): RoomEngineTransition => {
  if (state.room.phase !== "playing") {
    return { state, broadcast: [], changed: false };
  }
  const pickup = state.activeSalvage[salvageId];
  if (!pickup) {
    return { state, broadcast: [], changed: false };
  }
  if (
    pickup.ownerId === playerId &&
    now < pickup.ownerPickupCooldownUntil
  ) {
    return { state, broadcast: [], changed: false };
  }

  const activeSalvage: Record<string, SalvagePickup> = {
    ...state.activeSalvage,
  };
  delete activeSalvage[salvageId];

  const salvageAttachSeq = state.salvageAttachSeq + 1;
  const attachedPartId = `slv_part_${salvageAttachSeq}`;
  const attachedPart: Part = {
    ...pickup.part,
    position: [...socketPosition] as Position,
    rotation: [...rotation] as QuarterTurn,
  };

  const scene = cloneScene(state.scene);
  const assembly = scene.assemblies[playerId];
  if (assembly) {
    assembly.parts[attachedPartId] = attachedPart;
  }

  const salvagedCountByPlayer: Record<string, number> = {
    ...state.salvagedCountByPlayer,
    [playerId]: (state.salvagedCountByPlayer[playerId] ?? 0) + 1,
  };

  const assemblyPartCount = assembly
    ? Object.keys(assembly.parts).length
    : 1;
  const assemblyMass = computeAssemblyMass(assembly);

  return {
    state: {
      ...state,
      scene,
      activeSalvage,
      salvagedCountByPlayer,
      salvageAttachSeq,
    },
    broadcast: [
      {
        type: "salvage_claim",
        salvageId,
        claimerId: playerId,
        attachedPartId,
        part: attachedPart,
        socketPosition,
        rotation,
        assemblyPartCount,
        assemblyMass,
      },
    ],
    changed: true,
  };
};

/**
 * Directly attaches a salvaged part to a player's assembly (used by local solo
 * Scrapyard Rumble where pickups are simulated locally in the viewport).
 */
export const roomAttachSalvage = (
  state: RoomEngineState,
  playerId: string,
  partId: string,
  part: Part
): RoomEngineTransition => {
  const existing = state.scene.assemblies[playerId];
  if (!existing) {
    return { state, broadcast: [], changed: false };
  }
  const scene = cloneScene(state.scene);
  scene.assemblies[playerId]!.parts[partId] = part;
  const salvagedCountByPlayer: Record<string, number> = {
    ...state.salvagedCountByPlayer,
    [playerId]: (state.salvagedCountByPlayer[playerId] ?? 0) + 1,
  };
  return {
    state: {
      ...state,
      scene,
      salvagedCountByPlayer,
    },
    broadcast: [],
    changed: true,
  };
};

export const roomTriggerEvent = (
  state: RoomEngineState,
  playerId: string,
  event: RoomTriggerEventType
): RoomEngineTransition => {
  if (state.room.phase !== "playing") {
    return { state, broadcast: [], changed: false };
  }
  const player = state.room.players[playerId];
  if (!player) {
    return { state, broadcast: [], changed: false };
  }
  const mode = getGameMode(state.room.modeId);

  if (event === "goal_reached" && player.role === "runner") {
    return finishRound(
      state,
      "runner",
      playerId,
      mode.cooperative
        ? `${player.name} reached the Goal with the guide!`
        : `${player.name} reached the Goal Beacon!`
    );
  }

  if (event === "eliminated" && isArenaCombatMode(mode.id)) {
    const room = cloneRoom(state.room);
    if (!room.eliminatedIds.includes(playerId)) {
      room.eliminatedIds = [...room.eliminatedIds, playerId];
    }
    const nextState: RoomEngineState = { ...state, room };
    const activePlayers = Object.values(room.players).filter(
      (p) => p.connected && p.role === "player"
    );
    const survivors = activePlayers.filter(
      (p) => !room.eliminatedIds.includes(p.id)
    );

    if (activePlayers.length > 1 && survivors.length <= 1) {
      const champ = survivors[0] ?? null;
      return finishRound(
        nextState,
        champ ? "player" : null,
        champ?.id ?? null,
        champ
          ? `${champ.name} wins ${mode.name}!`
          : "Double knockout — draw!"
      );
    }

    if (activePlayers.length === 1 && survivors.length === 0) {
      return finishRound(
        nextState,
        null,
        null,
        `${player.name} was knocked out of the arena!`
      );
    }

    return {
      state: nextState,
      broadcast: [{ type: "room_state", room }],
      changed: true,
    };
  }

  return { state, broadcast: [], changed: false };
};

export const roomTickTimers = (
  state: RoomEngineState,
  now: number = Date.now(),
  options: { force?: boolean } = {}
): RoomEngineTransition => {
  const { phase, phaseEndsAt } = state.room;
  if (!options.force && (phaseEndsAt === null || now < phaseEndsAt)) {
    return { state, broadcast: [], changed: false };
  }

  const mode = getGameMode(state.room.modeId);

  if (phase === "building") {
    return beginArenaCountdown(state, now);
  }

  if (phase === "countdown") {
    const room = cloneRoom(state.room);
    const alarmAt = now + mode.roundDurationSec * 1000;
    room.phase = "playing";
    room.phaseEndsAt = alarmAt;
    const seeded = seedScrapyardSalvage(mode.id, now);
    return {
      state: {
        ...state,
        room,
        activeSalvage: seeded.activeSalvage,
      },
      broadcast: [{ type: "room_state", room }, ...seeded.messages],
      alarmAt,
      changed: true,
    };
  }

  if (phase === "playing") {
    if (isArenaCombatMode(mode.id)) {
      const survivors = Object.values(state.room.players).filter(
        (p) =>
          p.connected &&
          p.role === "player" &&
          !state.room.eliminatedIds.includes(p.id)
      );
      let champ: PlayerState | null =
        survivors.length === 1 ? survivors[0]! : null;

      // In Scrapyard Rumble timed mode, highest salvage mass/count breaks ties among survivors
      if (
        !champ &&
        mode.id === SCRAPYARD_RUMBLE_MODE_ID &&
        survivors.length > 1
      ) {
        const ranked = [...survivors].sort((a, b) => {
          const massDiff =
            computeAssemblyMass(state.scene.assemblies[b.id]) -
            computeAssemblyMass(state.scene.assemblies[a.id]);
          if (Math.abs(massDiff) > 0.01) return massDiff;
          return (
            (state.salvagedCountByPlayer[b.id] ?? 0) -
            (state.salvagedCountByPlayer[a.id] ?? 0)
          );
        });
        champ = ranked[0] ?? null;
      }

      return finishRound(
        state,
        champ ? "player" : null,
        champ?.id ?? null,
        champ
          ? mode.id === SCRAPYARD_RUMBLE_MODE_ID
            ? `Time up! ${champ.name} dominates the Scrapyard!`
            : `Time up! ${champ.name} stands victorious!`
          : `Time up! ${survivors.length} contraption(s) survived the arena!`
      );
    }

    return finishRound(
      state,
      mode.cooperative ? null : "architect",
      null,
      mode.cooperative
        ? "Time expired before crossing the chasm!"
        : "Time expired! The Architect held the course!"
    );
  }

  return { state, broadcast: [], changed: false };
};
