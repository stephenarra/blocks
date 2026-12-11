import { z } from "zod";
import { createRegistry } from "../registry";
import { QuarterTurnSchema } from "../parts";
import { createDefaultEnvironmentField } from "../environment";
import { SalvagePickupSchema, type SalvagePickup } from "../sockets";
import {
  CommandSchema,
  createDefaultSceneState,
  createDefaultPart,
  IDENTITY_TRANSFORM,
  DEFAULT_LAYER_ID,
  PartSchema,
  PositionSchema,
  SceneStateSchema,
  type Assembly,
  type Command,
  type Part,
  type Position,
  type SceneState,
} from "../schema";
import { applyCommand, generatePartId } from "../commands";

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

export const MagnetPulseEventSchema = z.object({
  origin: PositionSchema,
  radius: z.number().positive().max(24).default(7.5),
  strength: z.number().positive().max(40).default(16),
  ts: z.number().finite(),
});
export type MagnetPulseEvent = z.infer<typeof MagnetPulseEventSchema>;

export const FrankensteinHighlightSchema = z.object({
  playerId: z.string(),
  playerName: z.string(),
  partCount: z.number().int().nonnegative(),
  salvagedCount: z.number().int().nonnegative(),
  totalMass: z.number().nonnegative(),
});
export type FrankensteinHighlight = z.infer<typeof FrankensteinHighlightSchema>;

export const RoundResultSchema = z.object({
  winnerRole: PlayerRoleSchema.nullable(),
  winnerPlayerId: z.string().nullable(),
  reason: z.string(),
  scores: z.record(z.string(), z.number().int()),
  frankensteinHighlight: FrankensteinHighlightSchema.nullable().optional(),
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
    type: z.literal("salvage_spawn"),
    pickup: SalvagePickupSchema,
  }),
  z.object({
    type: z.literal("salvage_claim"),
    salvageId: z.string().min(1),
    socketPosition: PositionSchema,
    rotation: QuarterTurnSchema,
  }),
  z.object({
    type: z.literal("magnet_pulse"),
    pulse: MagnetPulseEventSchema,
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
    createdPartIds: z.array(z.string()).optional(),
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
    type: z.literal("salvage_spawn"),
    actorId: z.string(),
    pickup: SalvagePickupSchema,
  }),
  z.object({
    type: z.literal("salvage_claim"),
    salvageId: z.string(),
    claimerId: z.string(),
    attachedPartId: z.string(),
    part: PartSchema,
    socketPosition: PositionSchema,
    rotation: QuarterTurnSchema,
    assemblyPartCount: z.number().int().nonnegative(),
    assemblyMass: z.number().nonnegative(),
  }),
  z.object({
    type: z.literal("magnet_pulse"),
    playerId: z.string(),
    pulse: MagnetPulseEventSchema,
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
 *  - `sandbox`: open-ended collaborative physics workspace.
 *  - `hub`: the party lobby / game picker (no game running).
 */
export type GameEngine = "voxel" | "defense" | "sandbox" | "hub";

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
  material: "matte" | "glossy" | "emissive" | "glass" | "metallic" = "matte",
  gate?: string
) => {
  const positions: Position[] = [];
  for (let x = min[0]; x <= max[0]; x++) {
    for (let y = min[1]; y <= max[1]; y++) {
      for (let z = min[2]; z <= max[2]; z++) positions.push([x, y, z]);
    }
  }
  applyCommand(state, {
    type: "add_parts",
    positions,
    color,
    material,
    kind: "cube",
    layer: DEFAULT_LAYER_ID,
    props: { staticBody: true, ...(gate && { guideGate: gate }) },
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

export const GUIDE_RUNNER_MODE_ID = "coop_bridge";

const createGuideCourseScene = (): SceneState => {
  const state = createDefaultSceneState();
  state.bounds = { min: [-12, 0, -14], max: [12, 16, 14] };

  buildCoursePlatform(state, [-2, 0, 8], [2, 0, 12], "#10B981", "glossy");
  buildCoursePlatform(state, [-4, 0, 3], [-1, 0, 6], "#38BDF8");
  buildCoursePlatform(state, [-3, 1, -2], [0, 1, 1], "#64748B");
  buildCoursePlatform(state, [-3, 2, 0], [0, 5, 0], "#E879F9", "emissive", "first");
  buildCoursePlatform(state, [0, 1, -7], [3, 1, -4], "#38BDF8");
  buildCoursePlatform(state, [0, 2, -6], [3, 5, -6], "#E879F9", "emissive", "second");
  buildCoursePlatform(state, [-2, 2, -12], [2, 2, -9], "#F59E0B", "emissive");

  return state;
};

/**
 * Mode 3: Build & Battle (Contraption Arena — Jackbox Workshop -> Live Arena)
 * Everyone gets 60s to snap together a battle ship using magnetic sockets,
 * then all custom assemblies drop into a glowing floating ring-out arena!
 */
export const CONTRAPTION_ARENA_MODE_ID = "contraption_arena";
export const CONTRAPTION_ARENA_RADIUS = 13;

export const SCRAPYARD_RUMBLE_MODE_ID = "scrapyard_rumble";
export const SCRAPYARD_ARENA_RADIUS = 14;

/**
 * Minimal starter core for Scrapyard Rumble: cockpit + basic propulsion +
 * exposed structural ports ready to magnetically absorb sheared salvage.
 */
export const createScrapyardStarterParts = (): Record<string, Part> => ({
  core_1: createDefaultPart({
    kind: "cockpit",
    position: [0, 0, 0],
    color: "#38BDF8",
    material: "glossy",
    layer: DEFAULT_LAYER_ID,
  }),
  hull_aft: createDefaultPart({
    kind: "hull",
    position: [0, 0, 1],
    color: "#94A3B8",
    material: "metallic",
    layer: DEFAULT_LAYER_ID,
  }),
  thruster_main: createDefaultPart({
    kind: "thruster",
    position: [0, 0, 2],
    color: "#F97316",
    material: "emissive",
    layer: DEFAULT_LAYER_ID,
  }),
  blaster_nose: createDefaultPart({
    kind: "blaster",
    position: [0, 0, -1],
    color: "#FACC15",
    material: "glossy",
    layer: DEFAULT_LAYER_ID,
  }),
});

/**
 * Co-op Extension Hook ("Boss Cannibalize"): spawns a multi-part AI Boss Assembly
 * packed with high-tier mechanical & propulsion parts that shed as players chip it down.
 */
export const createScrapyardBossAssembly = (
  id = "scrapyard_boss",
  position: Position = [0, 2.5, -8]
): Assembly => ({
  id,
  name: "Scrap Titan",
  physicsMode: "dynamic",
  transform: { ...IDENTITY_TRANSFORM, position: [...position] },
  tags: ["boss", "scrapyard_boss"],
  parts: {
    boss_core: createDefaultPart({
      kind: "cockpit",
      position: [0, 0, 0],
      color: "#EF4444",
      material: "emissive",
      layer: DEFAULT_LAYER_ID,
    }),
    boss_hull_l: createDefaultPart({
      kind: "hull",
      position: [-1, 0, 0],
      color: "#475569",
      material: "metallic",
      layer: DEFAULT_LAYER_ID,
    }),
    boss_hull_r: createDefaultPart({
      kind: "hull",
      position: [1, 0, 0],
      color: "#475569",
      material: "metallic",
      layer: DEFAULT_LAYER_ID,
    }),
    boss_hull_aft: createDefaultPart({
      kind: "hull",
      position: [0, 0, 1],
      color: "#475569",
      material: "metallic",
      layer: DEFAULT_LAYER_ID,
    }),
    boss_saw_l: createDefaultPart({
      kind: "sawblade",
      position: [-2, 0, 0],
      rotation: [0, 1, 0],
      color: "#F97316",
      material: "metallic",
      layer: DEFAULT_LAYER_ID,
    }),
    boss_saw_r: createDefaultPart({
      kind: "sawblade",
      position: [2, 0, 0],
      rotation: [0, 3, 0],
      color: "#F97316",
      material: "metallic",
      layer: DEFAULT_LAYER_ID,
    }),
    boss_drill: createDefaultPart({
      kind: "drill_cone",
      position: [0, 0, -1],
      color: "#FACC15",
      material: "metallic",
      layer: DEFAULT_LAYER_ID,
    }),
    boss_booster_l: createDefaultPart({
      kind: "booster_xl",
      position: [-1, 0, 1],
      color: "#EC4899",
      material: "emissive",
      layer: DEFAULT_LAYER_ID,
    }),
    boss_booster_r: createDefaultPart({
      kind: "booster_xl",
      position: [1, 0, 1],
      color: "#EC4899",
      material: "emissive",
      layer: DEFAULT_LAYER_ID,
    }),
    boss_turret: createDefaultPart({
      kind: "turret",
      position: [0, 1, 0],
      color: "#A855F7",
      material: "glossy",
      layer: DEFAULT_LAYER_ID,
    }),
    boss_bumper: createDefaultPart({
      kind: "bumper",
      position: [0, 0, 2],
      color: "#10B981",
      material: "glossy",
      layer: DEFAULT_LAYER_ID,
    }),
  },
});

/**
 * Generates initial loose perimeter scrap pickups around the Scrapyard Rumble arena.
 */
export const createInitialScrapyardSalvage = (
  now = Date.now()
): SalvagePickup[] => {
  const specs: Array<{
    kind: string;
    color: string;
    material: Part["material"];
    angle: number;
    radius: number;
  }> = [
    { kind: "thruster", color: "#F97316", material: "emissive", angle: 0.25, radius: 10.5 },
    { kind: "sawblade", color: "#EF4444", material: "metallic", angle: 1.05, radius: 10.2 },
    { kind: "bumper", color: "#EC4899", material: "glossy", angle: 1.85, radius: 10.5 },
    { kind: "blaster", color: "#FACC15", material: "glossy", angle: 2.65, radius: 10.2 },
    { kind: "shield", color: "#38BDF8", material: "glass", angle: 3.45, radius: 10.5 },
    { kind: "booster_xl", color: "#A855F7", material: "emissive", angle: 4.25, radius: 10.2 },
    { kind: "drill_cone", color: "#22C55E", material: "metallic", angle: 5.05, radius: 10.5 },
    { kind: "wing", color: "#60A5FA", material: "glossy", angle: 5.85, radius: 10.2 },
  ];

  return specs.map((spec, idx) => ({
    id: `scrap_pile_${idx + 1}`,
    part: createDefaultPart({
      kind: spec.kind,
      position: [0, 0, 0],
      color: spec.color,
      material: spec.material,
      layer: DEFAULT_LAYER_ID,
    }),
    position: [
      Math.round(Math.cos(spec.angle) * spec.radius * 100) / 100,
      1.6,
      Math.round(Math.sin(spec.angle) * spec.radius * 100) / 100,
    ],
    quaternion: [0, 0, 0, 1],
    velocity: [0, 0, 0],
    sourceAssemblyId: null,
    ownerId: null,
    ownerPickupCooldownUntil: 0,
    spawnedAt: now,
    cause: "scrap_pile",
  }));
};

const createScrapyardArenaScene = (): SceneState => {
  const state = createDefaultSceneState();
  state.bounds = { min: [-16, 0, -16], max: [16, 12, 16] };

  // Circular steel scrapyard deck (radius ~13.5) with glowing hazard rim
  const deckPositions: Position[] = [];
  const rimPositions: Position[] = [];
  for (let x = -13; x <= 13; x += 1) {
    for (let z = -13; z <= 13; z += 1) {
      const dist = Math.hypot(x, z);
      if (dist <= 12.2) {
        deckPositions.push([x, 0, z]);
      } else if (dist <= 13.4) {
        rimPositions.push([x, 0, z]);
      }
    }
  }
  applyCommand(state, {
    type: "add_parts",
    positions: deckPositions,
    color: "#273449",
    material: "metallic",
    kind: "cube",
    layer: DEFAULT_LAYER_ID,
    props: { staticBody: true },
  });
  applyCommand(state, {
    type: "add_parts",
    positions: rimPositions,
    color: "#F59E0B",
    material: "emissive",
    kind: "cube",
    layer: DEFAULT_LAYER_ID,
    props: { staticBody: true },
  });

  // Scrapyard bumper pillars near mid-ring for high-energy ricochets & part shearing
  const bumperCoords: Array<[number, number]> = [
    [-6, 0],
    [6, 0],
    [0, -6],
    [0, 6],
  ];
  for (const [bx, bz] of bumperCoords) {
    applyCommand(state, {
      type: "add_parts",
      positions: [[bx, 1, bz]],
      color: "#F97316",
      material: "glossy",
      kind: "bumper",
      layer: DEFAULT_LAYER_ID,
      props: { staticBody: true, bounceBoost: 14 },
    });
  }

  // Active EnvironmentField hazards: crosswind gust lanes + slick oil-patch center
  state.environmentField = createDefaultEnvironmentField({
    gravity: -12,
    wind: [1.5, 0, 0],
    surfaceFriction: 0.58,
    zones: [
      {
        id: "scrap_crosswind_north",
        kind: "wind_tunnel",
        label: "North Crosswind",
        center: [0, 2, -7],
        halfExtents: [9, 3, 2.5],
        vector: [10, 0, 0],
        intensity: 1,
      },
      {
        id: "scrap_crosswind_south",
        kind: "wind_tunnel",
        label: "South Crosswind",
        center: [0, 2, 7],
        halfExtents: [9, 3, 2.5],
        vector: [-10, 0, 0],
        intensity: 1,
      },
      {
        id: "scrap_oil_slick",
        kind: "ice_patch",
        label: "Oil Slick",
        center: [0, 1, 0],
        halfExtents: [3.5, 1.5, 3.5],
        intensity: 0.1,
      },
    ],
  });

  return state;
};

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
export const LIVE_SANDBOX_MODE_ID = "live_sandbox";
export const LIVE_SANDBOX_NAME = "Live Sandbox";

export const getPartySandboxRoomId = (code: string): string => `sandbox-${code}`;

export const isPartySandboxRoomId = (id: string): boolean => {
  const code = id.slice("sandbox-".length);
  return id === getPartySandboxRoomId(normalizeRoomCode(code)) && isValidRoomCode(code);
};

export const createStarterSandboxScene = (): SceneState => {
  const scene = createDefaultSceneState();
  scene.parts = {
    ramp_base_1: createDefaultPart({
      kind: "cube",
      position: [0, 0, -2],
      color: "#64748B",
      material: "matte",
      layer: DEFAULT_LAYER_ID,
      props: { staticBody: true },
    }),
    ramp_base_2: createDefaultPart({
      kind: "cube",
      position: [0, 1, -2],
      color: "#64748B",
      material: "matte",
      layer: DEFAULT_LAYER_ID,
      props: { staticBody: true },
    }),
    ramp_slope: createDefaultPart({
      kind: "wedge",
      position: [0, 2, -2],
      rotation: [0, 2, 0],
      color: "#F59E0B",
      material: "glossy",
      layer: DEFAULT_LAYER_ID,
      props: { staticBody: true },
    }),
    ramp_mid: createDefaultPart({
      kind: "wedge",
      position: [0, 0, -1],
      rotation: [0, 2, 0],
      color: "#F59E0B",
      material: "glossy",
      layer: DEFAULT_LAYER_ID,
      props: { staticBody: true },
    }),
    bumper_l: createDefaultPart({
      kind: "bumper",
      position: [-2, 0, 2],
      color: "#EC4899",
      material: "glossy",
      layer: DEFAULT_LAYER_ID,
      props: { staticBody: true },
    }),
    bumper_r: createDefaultPart({
      kind: "bumper",
      position: [2, 0, 2],
      color: "#EC4899",
      material: "glossy",
      layer: DEFAULT_LAYER_ID,
      props: { staticBody: true },
    }),
  };

  return scene;
};

export const TOWER_DEFENSE_MODE_ID = "tower_defense";

export const BUILTIN_GAME_MODES: readonly GameModeDefinition[] = [
  {
    id: SCRAPYARD_RUMBLE_MODE_ID,
    name: "Scrapyard Rumble",
    tagline: "25s socket build → smash rivals & magnetically snap their parts mid-fight!",
    description:
      "90-second physics arena where sheared parts drop as live salvage. Drive close or trigger Magnet Pulse to snap stolen thrusters, sawblades, and armor straight onto your open sockets!",
    cooperative: false,
    minPlayers: 1,
    maxPlayers: 8,
    roles: ["player", "spectator"],
    buildDurationSec: 25,
    roundDurationSec: 65,
    countdownSec: 3,
    buildBudget: 12,
    spawnPosition: [0, 2.2, 8.5],
    goalPosition: [0, 2, 0],
    goalRadius: 2.0,
    fallY: -6,
    createInitialScene: createScrapyardArenaScene,
  },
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
    id: GUIDE_RUNNER_MODE_ID,
    name: "Guide the Runner",
    tagline: "Mark safe landings and open gates for your teammate",
    description:
      "Guide your teammate across a winding course. Mark the next landing and open the purple gates while the Runner jumps toward the Goal Beacon.",
    cooperative: true,
    minPlayers: 1,
    maxPlayers: 8,
    roles: ["architect", "runner", "spectator"],
    roundDurationSec: 50,
    countdownSec: 3,
    buildBudget: 0,
    spawnPosition: [0, 2, 10.5],
    goalPosition: [0, 2.5, -11],
    goalRadius: 2.2,
    fallY: -7,
    createInitialScene: createGuideCourseScene,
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
  {
    id: LIVE_SANDBOX_MODE_ID,
    engine: "sandbox",
    name: LIVE_SANDBOX_NAME,
    tagline: "Build and play with live physics.",
    description: "Build together in a shared sandbox. Join anytime.",
    cooperative: true,
    minPlayers: 1,
    maxPlayers: 8,
    roles: ["player"],
    roundDurationSec: 0,
    countdownSec: 0,
    buildBudget: 0,
    spawnPosition: [0, 2, 0],
    goalPosition: [0, 2, 0],
    goalRadius: 1,
    fallY: -100,
    createInitialScene: createDefaultSceneState,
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
    const bounds =
      command.from && command.to
        ? {
            min: [
              Math.min(command.from[0], command.to[0]),
              Math.min(command.from[1], command.to[1]),
              Math.min(command.from[2], command.to[2]),
            ],
            max: [
              Math.max(command.from[0], command.to[0]),
              Math.max(command.from[1], command.to[1]),
              Math.max(command.from[2], command.to[2]),
            ],
          }
        : command.bounds;
    if (!bounds) return 0;
    const dx = Math.abs(bounds.max[0] - bounds.min[0]) + 1;
    const dy = Math.abs(bounds.max[1] - bounds.min[1]) + 1;
    const dz = Math.abs(bounds.max[2] - bounds.min[2]) + 1;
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


const ARENA_DROP_GRAVITY = 24;

export const getArenaDropPosition = (
  assembly: Assembly,
  now: number
): Position | null => {
  const drop = assembly.parts.cube?.props?.arenaDrop;
  if (assembly.physicsMode !== "dynamic" || typeof drop !== "number") return null;
  const [x, y, z] = assembly.transform.position;
  const elapsed = Math.max(0, (now - drop) / 1000);
  const fallingY = y - 0.5 * ARENA_DROP_GRAVITY * elapsed ** 2;
  const landingY = assembly.parts.cube?.props?.landingY;
  if (typeof landingY === "number") return [x, Math.max(landingY, fallingY), z];
  return fallingY < -12 ? null : [x, fallingY, z];
};

export const prepareArenaWorldCommand = (
  modeId: string,
  scene: SceneState,
  command: Command,
  now = Date.now()
): Command | null => {
  if (modeId === GUIDE_RUNNER_MODE_ID) {
    if (command.type !== "remove_parts") return null;
    const gates = new Set(command.ids.map((id) => scene.parts[id]?.props?.guideGate));
    if (!gates.size || gates.has(undefined)) return null;
    return {
      type: "remove_parts",
      ids: Object.keys(scene.parts).filter((id) => gates.has(scene.parts[id]?.props?.guideGate)),
    };
  }

  if (modeId !== DEFAULT_GAME_MODE_ID || command.type !== "add_parts") return command;
  if (command.props?.staticBody !== false) {
    return { ...command, props: { staticBody: true } };
  }

  const point = command.positions[0];
  const bounds = scene.bounds;
  if (
    command.positions.length !== 1 || !point || !bounds ||
    point.some((value, index) =>
      !Number.isInteger(value) || value < bounds.min[index]! || value > bounds.max[index]!
    ) || !scene.layers[command.layer]?.visible
  ) return null;

  const [x, y, z] = point;
  const dropY = y + 4;
  let landingY: number | null = null;
  const considerSupport = ([bx, by, bz]: Position) => {
    if (bx !== x || bz !== z || by >= dropY) return;
    landingY = Math.max(landingY ?? -Infinity, by + 1);
  };
  for (const part of Object.values(scene.parts)) {
    if (scene.layers[part.layer]?.visible) considerSupport(part.position);
  }
  for (const assembly of Object.values(scene.assemblies)) {
    const pos = getArenaDropPosition(assembly, now);
    if (pos && pos[1] === assembly.parts.cube?.props?.landingY) considerSupport(pos);
  }

  const id = `drop-${generatePartId()}`;
  return {
    type: "add_assembly",
    assembly: {
      id,
      name: "Falling cube",
      physicsMode: "dynamic",
      transform: { ...IDENTITY_TRANSFORM, position: [x, dropY, z] },
      parts: {
        cube: createDefaultPart({
          position: [0, 0, 0],
          layer: command.layer,
          color: command.color,
          material: "glossy",
          props: { staticBody: false, arenaDrop: now, landingY },
        }),
      },
    },
  };
};
