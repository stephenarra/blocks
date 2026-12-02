import { createRegistry } from "./registry";
import type { BuiltinBehaviorType } from "./behaviors";
import { MECHANICAL_PART_KINDS, SHIP_PART_KINDS } from "./parts";
import { LITE_PART_KINDS, LITE_MAX_PARTS } from "./provingGround";
import {
  createDefaultPart,
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  isUnitScale,
  WORLD_PRESETS,
  type DetailScale,
  type Part,
  type SceneState,
  type WorkspaceMode,
  type WorldBounds,
} from "./schema";

/**
 * Canonical experiences on the Blocks Complexity Dial & Game Arcade.
 * Every experience reads and writes the exact same lossless `SceneState` (v3),
 * enabling a declarative set of workspace/engine `Capability` modules while
 * individual 3D `Part`s and `Assembly`s carry composable runtime `Behavior`s.
 */
export const EXPERIENCE_LEVELS = [
  "lite",
  "shipyard",
  "gauntlet",
  "defense",
  "party",
  "scrapyard_rumble",
  "toybox",
  "studio",
  "engineering",
] as const;

export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];

export const CAPABILITY_CATEGORIES = [
  "input",
  "simulation",
  "multiplayer",
  "camera",
  "agent",
] as const;

export type CapabilityCategory = (typeof CAPABILITY_CATEGORIES)[number];

export const CAPABILITY_IDS = [
  // Input / sculpting tools
  "face_snap",
  "socket_snap",
  "push_pull_extrude",
  "multi_scale",
  "pull_to_stretch",
  "mirror_symmetry",
  "radial_symmetry",
  "wire_connect",
  "step_replay",
  // Simulation / engine systems
  "rapier_physics",
  "environment_forces",
  "object_behaviors",
  "signal_graph",
  "stability_xray",
  // Multiplayer systems
  "yjs_cobuild",
  "two_channel_arena",
  "budget_enforcer",
  "role_permissions",
  // Camera rigs
  "potters_wheel_camera",
  "follow_rig_camera",
  "arena_broadcast_camera",
  // Agent tools
  "command_tools",
  "scene_inspector",
] as const;

export type CapabilityId = (typeof CAPABILITY_IDS)[number];

export interface CapabilityDefinition {
  id: CapabilityId;
  category: CapabilityCategory;
  label: string;
  description: string;
}

export const BUILTIN_CAPABILITIES: readonly CapabilityDefinition[] = [
  {
    id: "face_snap",
    category: "input",
    label: "Face Snap",
    description: "Tap any block face or floor cell to snap a part with auto-orient.",
  },
  {
    id: "socket_snap",
    category: "input",
    label: "Socket Snap",
    description: "Magnetic mating along typed PartPort sockets (studs, mounts, thrusters).",
  },
  {
    id: "push_pull_extrude",
    category: "input",
    label: "Push/Pull Extrude",
    description: "Press and pull a face normal to grow or carve volumes in one gesture.",
  },
  {
    id: "multi_scale",
    category: "input",
    label: "Multi-Scale (1×/½×/¼×)",
    description: "Switch detail granularity without rebuilding the base form.",
  },
  {
    id: "pull_to_stretch",
    category: "input",
    label: "Pull-to-Stretch",
    description: "Non-uniform [sx, sy, sz] part stretching along axes.",
  },
  {
    id: "mirror_symmetry",
    category: "input",
    label: "Mirror Symmetry",
    description: "Reflect placements across X/Z planes automatically.",
  },
  {
    id: "radial_symmetry",
    category: "input",
    label: "4× Radial Symmetry",
    description: "Place 4 rotated copies around (0, y, 0) in a single tap.",
  },
  {
    id: "wire_connect",
    category: "input",
    label: "Wire Connect",
    description: "Connect part ports with signal, power, or mechanical wires.",
  },
  {
    id: "step_replay",
    category: "input",
    label: "Step Replay",
    description: "Play back deterministic Command history as build-along ghost steps.",
  },
  {
    id: "rapier_physics",
    category: "simulation",
    label: "Rapier 3D Physics",
    description: "Ephemeral rigid-body & compound-collider simulation from SceneState.",
  },
  {
    id: "environment_forces",
    category: "simulation",
    label: "3D Environment Forces",
    description: "Gravity, 3D wind vectors, aerodynamic drag, and surface grip.",
  },
  {
    id: "object_behaviors",
    category: "simulation",
    label: "Composable Object Behaviors",
    description:
      "Executes attachable runtime Behaviors (patrol, spinner, thruster, turret, bumper, etc.) on Parts and Assemblies.",
  },
  {
    id: "signal_graph",
    category: "simulation",
    label: "Signal & Logic Graph",
    description: "Propagates live boolean signals across wired ports, sensors, switches, and logic gates.",
  },
  {
    id: "stability_xray",
    category: "simulation",
    label: "Stability & Balance X-Ray",
    description: "Connectivity, center-of-mass, thrust balance, and weak-link diagnostics.",
  },
  {
    id: "yjs_cobuild",
    category: "multiplayer",
    label: "Yjs Live Co-Build",
    description: "Real-time CRDT document sync with 3D presence cursors.",
  },
  {
    id: "two_channel_arena",
    category: "multiplayer",
    label: "Two-Channel Arena",
    description: "Durable Object GameRoom with validated world deltas + 20Hz action relay.",
  },
  {
    id: "budget_enforcer",
    category: "multiplayer",
    label: "Part Budget Enforcer",
    description: "Caps active part count for fair trials and fast party rounds.",
  },
  {
    id: "role_permissions",
    category: "multiplayer",
    label: "Role Permissions",
    description: "Asymmetric rulesets (Architect vs. Runner, Team Co-Op).",
  },
  {
    id: "potters_wheel_camera",
    category: "camera",
    label: "Potter's Wheel Camera",
    description: "Horizon-locked turntable orbit that never fights placement gestures.",
  },
  {
    id: "follow_rig_camera",
    category: "camera",
    label: "Follow Rig Camera",
    description: "Smooth chase camera tracking moving contraptions during Play.",
  },
  {
    id: "arena_broadcast_camera",
    category: "camera",
    label: "Arena Broadcast Camera",
    description: "Shared wide-angle camera for living-room TV / spectator screens.",
  },
  {
    id: "command_tools",
    category: "agent",
    label: "Agent Command Tools",
    description: "Deterministic Zod Command dispatch for AI co-builders and MCP clients.",
  },
  {
    id: "scene_inspector",
    category: "agent",
    label: "Agent Scene Inspector",
    description: "Structured spatial, socket, and physics diagnostics for AI agents.",
  },
];

export const capabilityRegistry = createRegistry(
  BUILTIN_CAPABILITIES,
  (capability) => capability.id,
  "face_snap"
);

export type MultiplayerChannelMode = "none" | "yjs_cobuild" | "two_channel_arena";

/**
 * Layer 2 — Execution flow for any scene:
 *  - `edit`: Frozen blueprint sculpting (fast, deterministic).
 *  - `test`: Ephemeral snapshot physics run with 1-tap reset back to blueprint.
 *  - `live`: Continuous simulation while placing/editing parts directly in the live world.
 */
export const EXECUTION_MODES = ["edit", "test", "live"] as const;
export type ExecutionMode = (typeof EXECUTION_MODES)[number];

/**
 * Layer 4 — UI Shell mounted around the canvas:
 *  - `studio`: Full progressive-disclosure creative studio dock + inspector.
 *  - `workshop`: Constrained, fast-assembly dock driven by a Stage's part budget/rules.
 *  - `spectator`: Play-only / broadcast HUD (Playable Postcards, TV views).
 */
export const SHELL_MODES = ["studio", "workshop", "spectator"] as const;
export type ShellMode = (typeof SHELL_MODES)[number];

export const SNAP_MODES = ["face", "socket", "grid"] as const;
export type SnapMode = (typeof SNAP_MODES)[number];

export const VISUAL_STYLES = ["studio", "workshop", "space"] as const;
export type VisualStyle = (typeof VISUAL_STYLES)[number];

export interface ExperienceProfile {
  id: ExperienceLevel;
  label: string;
  summary: string;
  route: string;
  shell: ShellMode;
  snapMode: SnapMode;
  visualStyle: VisualStyle;
  defaultExecutionMode: ExecutionMode;
  workspaceMode: WorkspaceMode;
  /** `"all"` or an explicit allowlist of part kinds editable in this experience */
  allowedPartKinds: readonly string[] | "all";
  /** `"all"` or an explicit allowlist of attachable object Behavior types */
  allowedBehaviors: readonly BuiltinBehaviorType[] | "all";
  detailScales: readonly DetailScale[];
  maxParts: number | null;
  defaultBounds: WorldBounds;
  allowLayers: boolean;
  allowWires: boolean;
  allowStretch: boolean;
  capabilities: readonly CapabilityId[];
  multiplayer: MultiplayerChannelMode;
}

export const BUILTIN_EXPERIENCE_PROFILES: readonly ExperienceProfile[] = [
  {
    id: "lite",
    label: "Build & Race",
    summary:
      "Visible-level 3D physics stages with wings, buoyancy, windmills, and 1-click Studio handoff.",
    route: "/workshop",
    shell: "workshop",
    snapMode: "socket",
    visualStyle: "workshop",
    defaultExecutionMode: "edit",
    workspaceMode: "sculpt",
    allowedPartKinds: LITE_PART_KINDS,
    allowedBehaviors: ["wheel", "thruster", "bumper"],
    detailScales: [1],
    maxParts: LITE_MAX_PARTS,
    defaultBounds: WORLD_PRESETS.workshop.bounds,
    allowLayers: false,
    allowWires: false,
    allowStretch: false,
    capabilities: [
      "face_snap",
      "mirror_symmetry",
      "rapier_physics",
      "environment_forces",
      "object_behaviors",
      "stability_xray",
      "budget_enforcer",
      "potters_wheel_camera",
      "follow_rig_camera",
      "command_tools",
      "scene_inspector",
    ],
    multiplayer: "none",
  },
  {
    id: "shipyard",
    label: "Shipyard",
    summary:
      "Socket-snapping starship workshop with thrust/balance diagnostics and arcade asteroid flight tests.",
    route: "/workshop?mode=shipyard",
    shell: "workshop",
    snapMode: "socket",
    visualStyle: "space",
    defaultExecutionMode: "edit",
    workspaceMode: "sculpt",
    allowedPartKinds: SHIP_PART_KINDS,
    allowedBehaviors: ["thruster", "turret", "health"],
    detailScales: [1],
    maxParts: 32,
    defaultBounds: WORLD_PRESETS.workshop.bounds,
    allowLayers: false,
    allowWires: false,
    allowStretch: false,
    capabilities: [
      "socket_snap",
      "mirror_symmetry",
      "object_behaviors",
      "stability_xray",
      "budget_enforcer",
      "potters_wheel_camera",
      "follow_rig_camera",
      "command_tools",
      "scene_inspector",
    ],
    multiplayer: "none",
  },
  {
    id: "gauntlet",
    label: "Daily Gauntlet",
    summary:
      "Deterministic daily seeded physics auto-battler with opposing-goal arenas, autonomous sensors, and Trigger → Action wiring.",
    route: "/gauntlet",
    shell: "workshop",
    snapMode: "socket",
    visualStyle: "workshop",
    defaultExecutionMode: "edit",
    workspaceMode: "sculpt",
    allowedPartKinds: "all",
    allowedBehaviors: "all",
    detailScales: [1],
    maxParts: 24,
    defaultBounds: WORLD_PRESETS.workshop.bounds,
    allowLayers: false,
    allowWires: true,
    allowStretch: false,
    capabilities: [
      "socket_snap",
      "face_snap",
      "wire_connect",
      "mirror_symmetry",
      "rapier_physics",
      "environment_forces",
      "object_behaviors",
      "signal_graph",
      "stability_xray",
      "budget_enforcer",
      "potters_wheel_camera",
      "follow_rig_camera",
      "command_tools",
      "scene_inspector",
    ],
    multiplayer: "none",
  },
  {
    id: "defense",
    label: "Tower Defense",
    summary:
      "Co-op 3D voxel tower defense with wave pathing, turret behaviors, and shared energy economy.",
    route: "/defense",
    shell: "workshop",
    snapMode: "grid",
    visualStyle: "workshop",
    defaultExecutionMode: "live",
    workspaceMode: "sculpt",
    allowedPartKinds: ["turret", "blaster", "cube", "shield"],
    allowedBehaviors: ["turret", "path_follow", "health"],
    detailScales: [1],
    maxParts: 48,
    defaultBounds: WORLD_PRESETS.workshop.bounds,
    allowLayers: false,
    allowWires: false,
    allowStretch: false,
    capabilities: [
      "face_snap",
      "object_behaviors",
      "two_channel_arena",
      "budget_enforcer",
      "arena_broadcast_camera",
      "command_tools",
    ],
    multiplayer: "two_channel_arena",
  },
  {
    id: "party",
    label: "Party Rush",
    summary:
      "60-90s multiplayer phone workshops that spawn contraptions into a shared live 3D arena.",
    route: "/games",
    shell: "workshop",
    snapMode: "socket",
    visualStyle: "workshop",
    defaultExecutionMode: "edit",
    workspaceMode: "sculpt",
    allowedPartKinds: LITE_PART_KINDS,
    allowedBehaviors: ["wheel", "thruster", "bumper", "turret", "patrol", "spinner"],
    detailScales: [1, 0.5],
    maxParts: 32,
    defaultBounds: WORLD_PRESETS.workshop.bounds,
    allowLayers: false,
    allowWires: false,
    allowStretch: false,
    capabilities: [
      "socket_snap",
      "mirror_symmetry",
      "radial_symmetry",
      "rapier_physics",
      "object_behaviors",
      "stability_xray",
      "two_channel_arena",
      "budget_enforcer",
      "role_permissions",
      "potters_wheel_camera",
      "arena_broadcast_camera",
      "command_tools",
    ],
    multiplayer: "two_channel_arena",
  },
  {
    id: "scrapyard_rumble",
    label: "Scrapyard Rumble",
    summary:
      "90-second live detachment & mid-fight salvage arena — shear parts off rivals and magnetically snap them onto your own contraption.",
    route: "/games",
    shell: "workshop",
    snapMode: "socket",
    visualStyle: "workshop",
    defaultExecutionMode: "live",
    workspaceMode: "sculpt",
    allowedPartKinds: [
      ...SHIP_PART_KINDS,
      ...MECHANICAL_PART_KINDS,
      "bumper",
      "wheel",
      "turret",
    ],
    allowedBehaviors: [
      "wheel",
      "thruster",
      "bumper",
      "turret",
      "patrol",
      "spinner",
      "sawblade",
      "flipper",
      "drill",
      "health",
    ],
    detailScales: [1],
    maxParts: 36,
    defaultBounds: WORLD_PRESETS.workshop.bounds,
    allowLayers: false,
    allowWires: false,
    allowStretch: false,
    capabilities: [
      "socket_snap",
      "mirror_symmetry",
      "rapier_physics",
      "environment_forces",
      "object_behaviors",
      "stability_xray",
      "two_channel_arena",
      "budget_enforcer",
      "potters_wheel_camera",
      "follow_rig_camera",
      "arena_broadcast_camera",
      "command_tools",
    ],
    multiplayer: "two_channel_arena",
  },
  {
    id: "toybox",
    label: "Toybox",
    summary:
      "Kid-friendly, touch-first 3D sandbox with big buttons, kitbash stamps, and 1-tap physics play.",
    route: "/dashboard",
    shell: "studio",
    snapMode: "face",
    visualStyle: "studio",
    defaultExecutionMode: "live",
    workspaceMode: "sculpt",
    allowedPartKinds: "all",
    allowedBehaviors: "all",
    detailScales: [1, 0.5],
    maxParts: null,
    defaultBounds: WORLD_PRESETS.diorama.bounds,
    allowLayers: false,
    allowWires: false,
    allowStretch: true,
    capabilities: [
      "face_snap",
      "push_pull_extrude",
      "multi_scale",
      "pull_to_stretch",
      "mirror_symmetry",
      "radial_symmetry",
      "rapier_physics",
      "object_behaviors",
      "signal_graph",
      "yjs_cobuild",
      "potters_wheel_camera",
      "follow_rig_camera",
      "command_tools",
    ],
    multiplayer: "yjs_cobuild",
  },
  {
    id: "studio",
    label: "Studio",
    summary:
      "Full-bleed 3D creative studio with 1×/½×/¼× detail, layers, materials, stamps, LDraw/VOX interop, and live co-building.",
    route: "/dashboard",
    shell: "studio",
    snapMode: "face",
    visualStyle: "studio",
    defaultExecutionMode: "edit",
    workspaceMode: "sculpt",
    allowedPartKinds: "all",
    allowedBehaviors: "all",
    detailScales: [1, 0.5, 0.25],
    maxParts: null,
    defaultBounds: WORLD_PRESETS.diorama.bounds,
    allowLayers: true,
    allowWires: true,
    allowStretch: true,
    capabilities: [
      "face_snap",
      "socket_snap",
      "push_pull_extrude",
      "multi_scale",
      "pull_to_stretch",
      "mirror_symmetry",
      "radial_symmetry",
      "wire_connect",
      "step_replay",
      "rapier_physics",
      "object_behaviors",
      "signal_graph",
      "stability_xray",
      "yjs_cobuild",
      "potters_wheel_camera",
      "follow_rig_camera",
      "command_tools",
      "scene_inspector",
    ],
    multiplayer: "yjs_cobuild",
  },
  {
    id: "engineering",
    label: "Engineering Lab",
    summary:
      "Kids' robotics and logic lab with typed sockets, signal/power/mechanical wires, diagnostics, and live physics.",
    route: "/dashboard",
    shell: "studio",
    snapMode: "socket",
    visualStyle: "studio",
    defaultExecutionMode: "edit",
    workspaceMode: "lab",
    allowedPartKinds: "all",
    allowedBehaviors: "all",
    detailScales: [1, 0.5],
    maxParts: null,
    defaultBounds: WORLD_PRESETS.diorama.bounds,
    allowLayers: true,
    allowWires: true,
    allowStretch: false,
    capabilities: [
      "socket_snap",
      "face_snap",
      "wire_connect",
      "mirror_symmetry",
      "step_replay",
      "rapier_physics",
      "environment_forces",
      "object_behaviors",
      "signal_graph",
      "stability_xray",
      "yjs_cobuild",
      "potters_wheel_camera",
      "follow_rig_camera",
      "command_tools",
      "scene_inspector",
    ],
    multiplayer: "yjs_cobuild",
  },
];

export const experienceProfileRegistry = createRegistry(
  BUILTIN_EXPERIENCE_PROFILES,
  (profile) => profile.id,
  "studio"
);

export const getExperienceProfile = (
  id?: ExperienceLevel
): ExperienceProfile => experienceProfileRegistry.get(id);

export const listExperienceProfiles = (): ExperienceProfile[] =>
  experienceProfileRegistry.list();

export const experienceHasCapability = (
  profileOrId: ExperienceProfile | ExperienceLevel,
  capabilityId: CapabilityId
): boolean => {
  const profile =
    typeof profileOrId === "string"
      ? getExperienceProfile(profileOrId)
      : profileOrId;
  return profile.capabilities.includes(capabilityId);
};

export interface SceneFromPartsOptions {
  workspaceMode?: WorkspaceMode;
  bounds?: WorldBounds;
  environmentId?: string;
}

/**
 * Builds a canonical lossless v3 `SceneState` from a flat part map (such as a
 * Studio Lite contraption, Shipyard vessel, or Party workshop build) so it can
 * jump directly into Studio, Engineering Lab, or Multiplayer without data loss.
 */
export const sceneFromParts = (
  parts: Record<string, Part>,
  options: SceneFromPartsOptions = {}
): SceneState => {
  const base = createDefaultSceneState();
  const normalizedParts: Record<string, Part> = {};
  for (const [id, part] of Object.entries(parts)) {
    normalizedParts[id] = createDefaultPart({
      ...part,
      layer: part.layer || DEFAULT_LAYER_ID,
    });
  }
  return {
    ...base,
    workspaceMode: options.workspaceMode ?? base.workspaceMode,
    bounds: options.bounds !== undefined ? options.bounds : base.bounds,
    ...(options.environmentId ? { environmentId: options.environmentId } : {}),
    parts: normalizedParts,
  };
};

/**
 * Returns true if a part's kind and scale are directly editable in `profile`.
 * Parts that return false are NOT discarded — they are preserved read-only during
 * downward projections so jumping back up to a richer profile is lossless.
 */
export const isPartEditableInProfile = (
  part: Part,
  profile: ExperienceProfile
): boolean => {
  if (
    profile.allowedPartKinds !== "all" &&
    !profile.allowedPartKinds.includes(part.kind)
  ) {
    return false;
  }

  if (!isUnitScale(part.scale) && part.scale) {
    const [sx, sy, sz] = part.scale;
    const isUniform = sx === sy && sy === sz;
    if (!isUniform && !profile.allowStretch) {
      return false;
    }
    if (
      isUniform &&
      !profile.detailScales.includes(sx as DetailScale)
    ) {
      return false;
    }
  }

  return true;
};

export interface ProjectedSceneForProfile {
  profile: ExperienceProfile;
  editableParts: Record<string, Part>;
  preservedParts: Record<string, Part>;
  preservedWireCount: number;
  preservedLayerCount: number;
}

/**
 * Projects a full `SceneState` into a simpler (or equal) `ExperienceProfile`.
 * Anything outside the target profile's editing envelope (micro-trim, wires,
 * extra layers) is partitioned into `preservedParts` instead of dropped.
 */
export const projectSceneForProfile = (
  scene: SceneState,
  profileOrId: ExperienceProfile | ExperienceLevel
): ProjectedSceneForProfile => {
  const profile =
    typeof profileOrId === "string"
      ? getExperienceProfile(profileOrId)
      : profileOrId;

  const editableParts: Record<string, Part> = {};
  const preservedParts: Record<string, Part> = {};

  for (const [id, part] of Object.entries(scene.parts)) {
    if (isPartEditableInProfile(part, profile)) {
      editableParts[id] = part;
    } else {
      preservedParts[id] = part;
    }
  }

  const preservedWireCount = profile.allowWires
    ? 0
    : Object.keys(scene.wires ?? {}).length;

  const preservedLayerCount = profile.allowLayers
    ? 0
    : Math.max(0, scene.layerOrder.length - 1);

  return {
    profile,
    editableParts,
    preservedParts,
    preservedWireCount,
    preservedLayerCount,
  };
};

/**
 * Losslessly merges edits made to `editableParts` inside a simpler profile back
 * into the original `SceneState`, keeping all preserved parts, wires, layers,
 * and assemblies intact.
 */
export const mergeProjectedPartsBack = (
  originalScene: SceneState,
  editedParts: Record<string, Part>,
  profileOrId: ExperienceProfile | ExperienceLevel
): SceneState => {
  const { preservedParts } = projectSceneForProfile(originalScene, profileOrId);

  const mergedParts: Record<string, Part> = {
    ...preservedParts,
  };

  for (const [id, part] of Object.entries(editedParts)) {
    mergedParts[id] = createDefaultPart({
      ...part,
      layer:
        part.layer && originalScene.layers[part.layer]
          ? part.layer
          : originalScene.layerOrder[0] ?? DEFAULT_LAYER_ID,
    });
  }

  return {
    ...originalScene,
    parts: mergedParts,
  };
};

export interface ExperienceCompatibilityReport {
  targetProfileId: ExperienceLevel;
  fullyEditable: boolean;
  editablePartCount: number;
  preservedPartCount: number;
  preservedWireCount: number;
  preservedLayerCount: number;
  exceedsPartBudget: boolean;
  summary: string;
}

/**
 * Summarizes how cleanly a `SceneState` projects into a target `ExperienceProfile`,
 * so UIs and AI agents can explain what is directly editable vs. preserved intact.
 */
export const analyzeExperienceCompatibility = (
  scene: SceneState,
  profileOrId: ExperienceProfile | ExperienceLevel
): ExperienceCompatibilityReport => {
  const projected = projectSceneForProfile(scene, profileOrId);
  const editablePartCount = Object.keys(projected.editableParts).length;
  const preservedPartCount = Object.keys(projected.preservedParts).length;
  const totalParts = editablePartCount + preservedPartCount;
  const exceedsPartBudget =
    projected.profile.maxParts !== null &&
    totalParts > projected.profile.maxParts;

  const notes: string[] = [];
  if (preservedPartCount > 0) {
    notes.push(
      `${preservedPartCount} detail/custom ${preservedPartCount === 1 ? "part" : "parts"} preserved read-only`
    );
  }
  if (projected.preservedWireCount > 0) {
    notes.push(
      `${projected.preservedWireCount} ${projected.preservedWireCount === 1 ? "wire" : "wires"} preserved`
    );
  }
  if (projected.preservedLayerCount > 0) {
    notes.push(
      `${projected.preservedLayerCount} extra ${projected.preservedLayerCount === 1 ? "layer" : "layers"} preserved`
    );
  }
  if (exceedsPartBudget && projected.profile.maxParts !== null) {
    notes.push(
      `exceeds ${projected.profile.label} budget (${totalParts}/${projected.profile.maxParts})`
    );
  }

  const fullyEditable = notes.length === 0;
  const summary = fullyEditable
    ? `Fully editable in ${projected.profile.label}.`
    : `Opens in ${projected.profile.label} (${notes.join(", ")}).`;

  return {
    targetProfileId: projected.profile.id,
    fullyEditable,
    editablePartCount,
    preservedPartCount,
    preservedWireCount: projected.preservedWireCount,
    preservedLayerCount: projected.preservedLayerCount,
    exceedsPartBudget,
    summary,
  };
};
