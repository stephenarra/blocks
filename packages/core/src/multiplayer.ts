import { z } from "zod";
import { createRegistry } from "./registry";
import { QuarterTurnSchema } from "./parts";
import {
  CommandSchema,
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  PartSchema,
  PositionSchema,
  SceneStateSchema,
  type Command,
  type Position,
  type SceneState,
} from "./schema";
import { applyCommand } from "./commands";

// ---------------------------------------------------------------------------
// Room Codes (4-character human-friendly, excludes ambiguous O/0/I/1)
// ---------------------------------------------------------------------------

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 4;

export const normalizeRoomCode = (raw: string): string =>
  raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, ROOM_CODE_LENGTH);

export const isValidRoomCode = (raw: string): boolean => {
  const code = normalizeRoomCode(raw);
  if (code.length !== ROOM_CODE_LENGTH) return false;
  for (const ch of code) {
    if (!ROOM_CODE_ALPHABET.includes(ch)) return false;
  }
  return true;
};

export const generateRoomCode = (rng: () => number = Math.random): string => {
  let out = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    const idx = Math.floor(rng() * ROOM_CODE_ALPHABET.length);
    out += ROOM_CODE_ALPHABET[idx] ?? "A";
  }
  return out;
};

// ---------------------------------------------------------------------------
// Session, Role, Pose & Wire Protocol Schemas
// ---------------------------------------------------------------------------

export const PlayerRoleSchema = z.enum([
  "architect",
  "runner",
  "player",
  "spectator",
]);
export type PlayerRole = z.infer<typeof PlayerRoleSchema>;

export const SessionPhaseSchema = z.enum([
  "lobby",
  "building",
  "countdown",
  "playing",
  "round_end",
]);
export type SessionPhase = z.infer<typeof SessionPhaseSchema>;

export const PlayerStateSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(24),
  color: z.string(),
  role: PlayerRoleSchema,
  ready: z.boolean(),
  score: z.number().int(),
  connected: z.boolean(),
});
export type PlayerState = z.infer<typeof PlayerStateSchema>;

export const EntityPoseSchema = z.object({
  position: PositionSchema,
  velocity: PositionSchema,
  yaw: z.number().finite(),
  grounded: z.boolean(),
  ts: z.number().finite(),
});
export type EntityPose = z.infer<typeof EntityPoseSchema>;

export const CursorPoseSchema = z.object({
  position: PositionSchema.nullable(),
  partKind: z.string().optional(),
  color: z.string().optional(),
  rotation: QuarterTurnSchema.optional(),
});
export type CursorPose = z.infer<typeof CursorPoseSchema>;

export const BoltEventSchema = z.object({
  id: z.string(),
  origin: PositionSchema,
  direction: PositionSchema,
  color: z.string(),
  ts: z.number().finite(),
});
export type BoltEvent = z.infer<typeof BoltEventSchema>;

export const RoundResultSchema = z.object({
  winnerRole: PlayerRoleSchema.nullable(),
  winnerPlayerId: z.string().nullable(),
  reason: z.string(),
  scores: z.record(z.string(), z.number().int()),
});
export type RoundResult = z.infer<typeof RoundResultSchema>;

export const RoomStateSchema = z.object({
  code: z.string(),
  modeId: z.string(),
  phase: SessionPhaseSchema,
  phaseEndsAt: z.number().nullable(),
  roundNumber: z.number().int().nonnegative(),
  hostId: z.string().nullable(),
  players: z.record(z.string(), PlayerStateSchema),
  buildBudgetRemaining: z.number().int().nonnegative(),
  buildBudgetMax: z.number().int().nonnegative(),
  eliminatedIds: z.array(z.string()).default([]),
  lastResult: RoundResultSchema.nullable(),
});
export type RoomState = z.infer<typeof RoomStateSchema>;

// ---------------------------------------------------------------------------
// Client -> Server Messages
// ---------------------------------------------------------------------------

export const ClientMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("join"),
    name: z.string().min(1).max(24),
    preferredRole: PlayerRoleSchema.optional(),
  }),
  z.object({
    type: z.literal("set_role"),
    role: PlayerRoleSchema,
  }),
  z.object({
    type: z.literal("set_mode"),
    modeId: z.string(),
  }),
  z.object({
    type: z.literal("start_round"),
  }),
  z.object({
    type: z.literal("reset_round"),
  }),
  z.object({
    type: z.literal("swap_roles"),
  }),
  z.object({
    type: z.literal("world_command"),
    command: CommandSchema,
  }),
  z.object({
    type: z.literal("entity_pose"),
    pose: EntityPoseSchema,
  }),
  z.object({
    type: z.literal("cursor_pose"),
    cursor: CursorPoseSchema,
  }),
  z.object({
    type: z.literal("submit_assembly"),
    name: z.string().min(1).max(32),
    parts: z.record(z.string(), PartSchema),
  }),
  z.object({
    type: z.literal("fire_bolt"),
    bolt: BoltEventSchema,
  }),
  z.object({
    type: z.literal("trigger_event"),
    event: z.enum(["goal_reached", "player_fell", "eliminated"]),
  }),
  z.object({
    type: z.literal("ping"),
    clientTs: z.number().finite(),
  }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

// ---------------------------------------------------------------------------
// Server -> Client Messages
// ---------------------------------------------------------------------------

export const ServerMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("welcome"),
    playerId: z.string(),
    room: RoomStateSchema,
    scene: SceneStateSchema,
    seq: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("room_state"),
    room: RoomStateSchema,
  }),
  z.object({
    type: z.literal("scene_reset"),
    scene: SceneStateSchema,
    seq: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("world_delta"),
    seq: z.number().int().nonnegative(),
    actorId: z.string(),
    command: CommandSchema,
    buildBudgetRemaining: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("entity_pose"),
    playerId: z.string(),
    pose: EntityPoseSchema,
  }),
  z.object({
    type: z.literal("cursor_pose"),
    playerId: z.string(),
    cursor: CursorPoseSchema,
  }),
  z.object({
    type: z.literal("fire_bolt"),
    playerId: z.string(),
    bolt: BoltEventSchema,
  }),
  z.object({
    type: z.literal("round_result"),
    result: RoundResultSchema,
    room: RoomStateSchema,
  }),
  z.object({
    type: z.literal("error"),
    code: z.string(),
    message: z.string(),
  }),
  z.object({
    type: z.literal("pong"),
    clientTs: z.number().finite(),
    serverTs: z.number().finite(),
  }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

// ---------------------------------------------------------------------------
// Pluggable Game Mode Registry
// ---------------------------------------------------------------------------

/**
 * How a party game is rendered/simulated:
 *  - `voxel`: shared voxel scene + roles driven by the GameRoom (default).
 *  - `defense`: authoritative Tower Defense loop (DefenseRoom, same room code).
 *  - `hub`: the party lobby / game picker (no game running).
 */
export type GameEngine = "voxel" | "defense" | "hub";

export interface GameModeDefinition {
  readonly id: string;
  readonly engine?: GameEngine;
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
  readonly cooperative: boolean;
  readonly minPlayers: number;
  readonly maxPlayers: number;
  readonly roles: readonly PlayerRole[];
  readonly buildDurationSec?: number;
  readonly roundDurationSec: number;
  readonly countdownSec: number;
  readonly buildBudget: number;
  readonly spawnPosition: Position;
  readonly goalPosition: Position;
  readonly goalRadius: number;
  readonly fallY: number;
  readonly createInitialScene: () => SceneState;
}

const buildCoursePlatform = (
  state: SceneState,
  min: Position,
  max: Position,
  color: string,
  material: "matte" | "glossy" | "emissive" | "glass" | "metallic" = "matte"
) => {
  applyCommand(state, {
    type: "fill_box",
    bounds: {
      min,
      max: [max[0] + 1, max[1] + 1, max[2] + 1],
    },
    color,
    material,
    kind: "cube",
    layer: DEFAULT_LAYER_ID,
  });
};

/**
 * Mode 1: Architect vs. Runner (Adversarial Sabotage)
 * A floating skyway connects the Start Pad to the Goal Beacon.
 * The Runner sprints & jumps to reach the beacon while the Architect
 * sculpts walls, pitfalls, and obstacles live in 3D to stop them.
 */
const createVersusCourseScene = (): SceneState => {
  const state = createDefaultSceneState();
  state.bounds = { min: [-12, 0, -14], max: [12, 16, 14] };

  // Start pad (south, z = 9..12)
  buildCoursePlatform(state, [-3, 0, 9], [3, 0, 12], "#10B981", "glossy");

  // Main skyway bridge (z = -8..8) with slight gaps to jump
  buildCoursePlatform(state, [-2, 0, 3], [2, 0, 8], "#64748B", "matte");
  buildCoursePlatform(state, [-3, 0, -2], [3, 0, 1], "#475569", "matte");
  buildCoursePlatform(state, [-2, 0, -8], [2, 0, -4], "#64748B", "matte");

  // Side stepping stones for flanking routes
  buildCoursePlatform(state, [-6, 1, 0], [-5, 1, 2], "#38BDF8", "glossy");
  buildCoursePlatform(state, [5, 1, -5], [6, 1, -3], "#38BDF8", "glossy");

  // Goal island (north, z = -12..-10)
  buildCoursePlatform(state, [-3, 0, -12], [3, 0, -10], "#F59E0B", "emissive");

  return state;
};

/**
 * Mode 2: Sky Bridge (Co-op Live Building)
 * The chasm is completely broken between Start and Goal.
 * The Architect sculpts bridges, ramps, and stairs in real time
 * right in front of the Runner's feet to get them across before time runs out!
 */
const createCoopBridgeScene = (): SceneState => {
  const state = createDefaultSceneState();
  state.bounds = { min: [-12, 0, -14], max: [12, 16, 14] };

  // Start island
  buildCoursePlatform(state, [-3, 0, 9], [3, 0, 12], "#10B981", "glossy");

  // Two small mid-air anchor pillars in the void
  buildCoursePlatform(state, [-1, 1, 2], [1, 1, 3], "#38BDF8", "glossy");
  buildCoursePlatform(state, [-1, 2, -5], [1, 2, -4], "#38BDF8", "glossy");

  // Elevated goal island
  buildCoursePlatform(state, [-3, 3, -12], [3, 3, -10], "#F59E0B", "emissive");

  return state;
};

/**
 * Mode 3: Build & Battle (Contraption Arena — Jackbox Workshop -> Live Arena)
 * Everyone gets 60s to snap together a battle ship using magnetic sockets,
 * then all custom assemblies drop into a glowing floating ring-out arena!
 */
export const CONTRAPTION_ARENA_MODE_ID = "contraption_arena";
export const CONTRAPTION_ARENA_RADIUS = 13;

const createContraptionArenaScene = (): SceneState => {
  const state = createDefaultSceneState();
  state.bounds = { min: [-16, 0, -16], max: [16, 12, 16] };

  // Octagonal floating battle platform (radius ~12)
  const positions: Position[] = [];
  const rimPositions: Position[] = [];
  for (let x = -12; x <= 12; x += 1) {
    for (let z = -12; z <= 12; z += 1) {
      const dist = Math.hypot(x, z);
      if (dist <= 11.2) {
        positions.push([x, 0, z]);
      } else if (dist <= 12.4) {
        rimPositions.push([x, 0, z]);
      }
    }
  }
  applyCommand(state, {
    type: "add_parts",
    positions,
    color: "#334155",
    material: "matte",
    kind: "cube",
    layer: DEFAULT_LAYER_ID,
  });
  applyCommand(state, {
    type: "add_parts",
    positions: rimPositions,
    color: "#F97316",
    material: "emissive",
    kind: "cube",
    layer: DEFAULT_LAYER_ID,
  });

  // Four low tactical cover pylons around the center
  const pylonOffsets: Array<[number, number]> = [
    [-5, -5],
    [5, -5],
    [-5, 5],
    [5, 5],
  ];
  for (const [px, pz] of pylonOffsets) {
    buildCoursePlatform(state, [px, 1, pz], [px, 2, pz], "#38BDF8", "glossy");
  }

  // Center power beacon
  buildCoursePlatform(state, [0, 1, 0], [0, 1, 0], "#FACC15", "emissive");

  return state;
};

/**
 * Compute evenly spaced spawn position and inward-facing yaw for players in the Contraption Arena.
 */
export const getArenaSpawnSlot = (
  index: number,
  total: number,
  radius = 8.5
): { position: Position; yaw: number } => {
  const count = Math.max(1, total);
  const angle = (index / count) * Math.PI * 2;
  const x = Math.round(Math.sin(angle) * radius * 100) / 100;
  const z = Math.round(Math.cos(angle) * radius * 100) / 100;
  // Local ship forward is -Z; yaw = angle rotates -Z toward origin (0,0)
  return {
    position: [x, 2.2, z],
    yaw: angle,
  };
};

/** Tower Defense runs on the DefenseRoom DO using the party's room code. */
export const TOWER_DEFENSE_MODE_ID = "tower_defense";

export const BUILTIN_GAME_MODES: readonly GameModeDefinition[] = [
  {
    id: CONTRAPTION_ARENA_MODE_ID,
    name: "Build & Battle",
    tagline: "60s contraption workshop → live multiplayer arena",
    description:
      "Snap together a custom battle ship with magnetic sockets in 60 seconds, then launch into a shared ring-out & blaster arena!",
    cooperative: false,
    minPlayers: 1,
    maxPlayers: 8,
    roles: ["player", "spectator"],
    buildDurationSec: 60,
    roundDurationSec: 60,
    countdownSec: 3,
    buildBudget: 18,
    spawnPosition: [0, 2.2, 8.5],
    goalPosition: [0, 2, 0],
    goalRadius: 2.0,
    fallY: -6,
    createInitialScene: createContraptionArenaScene,
  },
  {
    id: "architect_vs_runner",
    name: "Architect vs. Runner",
    tagline: "Live 3D sabotage — block the runner before time runs out",
    description:
      "The Runner sprints across the skyway to the glowing Goal Beacon while the Architect sculpts walls, mazes, and traps in real time.",
    cooperative: false,
    minPlayers: 1,
    maxPlayers: 8,
    roles: ["architect", "runner", "spectator"],
    roundDurationSec: 45,
    countdownSec: 3,
    buildBudget: 40,
    spawnPosition: [0, 2, 10.5],
    goalPosition: [0, 1.5, -11],
    goalRadius: 2.2,
    fallY: -7,
    createInitialScene: createVersusCourseScene,
  },
  {
    id: "coop_bridge",
    name: "Sky Bridge (Co-op)",
    tagline: "Sculpt bridges live in front of your teammate's feet",
    description:
      "The skyway is shattered! The Architect builds bridges and stairs in real time while the Runner dashes across to the elevated Goal Beacon.",
    cooperative: true,
    minPlayers: 1,
    maxPlayers: 8,
    roles: ["architect", "runner", "spectator"],
    roundDurationSec: 50,
    countdownSec: 3,
    buildBudget: 50,
    spawnPosition: [0, 2, 10.5],
    goalPosition: [0, 4.5, -11],
    goalRadius: 2.2,
    fallY: -7,
    createInitialScene: createCoopBridgeScene,
  },
  {
    id: TOWER_DEFENSE_MODE_ID,
    engine: "defense",
    name: "Tower Defense",
    tagline: "Hold the core together across 10 waves",
    description:
      "Place and upgrade turrets together to defend the crystal core. Everyone shares one base.",
    cooperative: true,
    minPlayers: 1,
    maxPlayers: 8,
    roles: ["player", "spectator"],
    roundDurationSec: 0,
    countdownSec: 0,
    buildBudget: 0,
    spawnPosition: [0, 2, 0],
    goalPosition: [0, 2, 0],
    goalRadius: 1,
    fallY: -100,
    createInitialScene: () => createDefaultSceneState(),
  },
];

export const DEFAULT_GAME_MODE_ID = "architect_vs_runner";

/**
 * The party lobby: where a group lands after joining and returns to between games.
 * It is not a game, so it is intentionally excluded from `BUILTIN_GAME_MODES`.
 */
export const PARTY_HUB_MODE_ID = "party_hub";

export const PARTY_HUB_MODE: GameModeDefinition = {
  id: PARTY_HUB_MODE_ID,
  engine: "hub",
  name: "Party Lobby",
  tagline: "Pick a game for the group",
  description: "Everyone in the party stays together while you switch games.",
  cooperative: true,
  minPlayers: 1,
  maxPlayers: 8,
  roles: ["player", "spectator"],
  roundDurationSec: 0,
  countdownSec: 0,
  buildBudget: 0,
  spawnPosition: [0, 2, 0],
  goalPosition: [0, 2, 0],
  goalRadius: 1,
  fallY: -100,
  createInitialScene: () => createDefaultSceneState(),
};

export const gameModeRegistry = createRegistry<GameModeDefinition>(
  [...BUILTIN_GAME_MODES, PARTY_HUB_MODE],
  (mode) => mode.id,
  DEFAULT_GAME_MODE_ID
);

/** Games a party can play (everything except the hub). */
export const PARTY_GAMES: readonly GameModeDefinition[] = BUILTIN_GAME_MODES;

export const getGameEngine = (mode: GameModeDefinition): GameEngine =>
  mode.engine ?? "voxel";

export const getGameMode = (id?: string): GameModeDefinition =>
  gameModeRegistry.get(id);

// ---------------------------------------------------------------------------
// Authoritative Role & Command Permission Helpers (shared by Server & Client)
// ---------------------------------------------------------------------------

const ARCHITECT_ALLOWED_COMMANDS = new Set<Command["type"]>([
  "add_parts",
  "remove_parts",
  "fill_box",
  "erase_box",
  "update_parts",
]);

export const canRoleMutateWorld = (role: PlayerRole): boolean =>
  role === "architect" || role === "player";

/**
 * Compute how much build budget a command consumes (returns 0 for removals/paints).
 */
export const getCommandBudgetCost = (command: Command): number => {
  if (command.type === "add_parts") {
    return command.positions.length;
  }
  if (command.type === "fill_box") {
    const dx = Math.abs(command.bounds.max[0] - command.bounds.min[0]) + 1;
    const dy = Math.abs(command.bounds.max[1] - command.bounds.min[1]) + 1;
    const dz = Math.abs(command.bounds.max[2] - command.bounds.min[2]) + 1;
    return Math.min(dx * dy * dz, 200);
  }
  return 0;
};

export interface CommandValidationResult {
  allowed: boolean;
  reason?: string;
  cost: number;
}

export const validateWorldCommandForSession = (
  role: PlayerRole,
  phase: SessionPhase,
  command: Command,
  budgetRemaining: number
): CommandValidationResult => {
  if (phase !== "playing" && phase !== "lobby") {
    return {
      allowed: false,
      reason: "World edits are locked during this phase.",
      cost: 0,
    };
  }
  if (!canRoleMutateWorld(role)) {
    return {
      allowed: false,
      reason: "Only Architects can sculpt the arena.",
      cost: 0,
    };
  }
  if (!ARCHITECT_ALLOWED_COMMANDS.has(command.type)) {
    return {
      allowed: false,
      reason: `Command "${command.type}" is not permitted in game sessions.`,
      cost: 0,
    };
  }
  const cost = getCommandBudgetCost(command);
  if (phase === "playing" && cost > budgetRemaining) {
    return {
      allowed: false,
      reason: `Not enough build budget (${budgetRemaining} remaining).`,
      cost,
    };
  }
  return { allowed: true, cost };
};
