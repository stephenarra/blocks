import { createRegistry } from "../registry";
import {
  createDefaultPart,
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  WORLD_PRESETS,
  type Part,
  type SceneState,
  type WorkspaceMode,
  type WorldBounds,
} from "../schema";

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

export type ExperienceFamily = "design" | "strategy" | "learning";

export type ExperienceVariant =
  | "studio"
  | "trials"
  | "ship"
  | "arena"
  | "circuits"
  | "mechanics";

export type DockPieceSet = "shapes" | "trial" | "ship" | "circuit" | "mechanic";

export interface DockPolicy {
  swatches: boolean;
  proportion: boolean;
  pieceSet: DockPieceSet;
  gestures: readonly ["place", "pull", "erase"];
  reveal: {
    layers: boolean;
    materials: boolean;
    wires: boolean;
    inspector: boolean;
    symmetry: boolean;
  };
}

export type MultiplayerChannelMode = "none" | "yjs_cobuild" | "two_channel_arena";

export const EXECUTION_MODES = ["edit", "test", "live"] as const;
export type ExecutionMode = (typeof EXECUTION_MODES)[number];

export const SHELL_MODES = ["studio", "workshop", "spectator"] as const;
export type ShellMode = (typeof SHELL_MODES)[number];

export const SNAP_MODES = ["face", "socket", "grid"] as const;
export type SnapMode = (typeof SNAP_MODES)[number];

export const VISUAL_STYLES = ["studio", "workshop", "space"] as const;
export type VisualStyle = (typeof VISUAL_STYLES)[number];

export interface ExperienceProfile {
  id: ExperienceLevel;
  family: ExperienceFamily;
  variant: ExperienceVariant;
  label: string;
  summary: string;
  route: string;
  shell: ShellMode;
  snapMode: SnapMode;
  visualStyle: VisualStyle;
  defaultExecutionMode: ExecutionMode;
  workspaceMode: WorkspaceMode;
  defaultBounds: WorldBounds;
  allowSubGrid: boolean;
  allowLayers: boolean;
  allowWires: boolean;
  multiplayer: MultiplayerChannelMode;
}

export const BUILTIN_EXPERIENCE_PROFILES: readonly ExperienceProfile[] = [
  {
    id: "lite",
    family: "strategy",
    variant: "trials",
    label: "Build & Race",
    summary:
      "Visible-level 3D physics stages with wings, buoyancy, windmills, and 1-click Studio handoff.",
    route: "/workshop",
    shell: "workshop",
    snapMode: "socket",
    visualStyle: "workshop",
    defaultExecutionMode: "edit",
    workspaceMode: "sculpt",
    defaultBounds: WORLD_PRESETS.workshop.bounds,
    allowSubGrid: false,
    allowLayers: false,
    allowWires: false,
    multiplayer: "none",
  },
  {
    id: "shipyard",
    family: "strategy",
    variant: "ship",
    label: "Shipyard",
    summary:
      "Socket-snapping starship workshop with thrust/balance diagnostics and arcade asteroid flight tests.",
    route: "/workshop?mode=shipyard",
    shell: "workshop",
    snapMode: "socket",
    visualStyle: "space",
    defaultExecutionMode: "edit",
    workspaceMode: "sculpt",
    defaultBounds: WORLD_PRESETS.workshop.bounds,
    allowSubGrid: false,
    allowLayers: false,
    allowWires: false,
    multiplayer: "none",
  },
  {
    id: "gauntlet",
    family: "learning",
    variant: "mechanics",
    label: "Daily Gauntlet",
    summary:
      "Deterministic daily seeded physics auto-battler with opposing-goal arenas, autonomous sensors, and Trigger → Action wiring.",
    route: "/gauntlet",
    shell: "workshop",
    snapMode: "socket",
    visualStyle: "workshop",
    defaultExecutionMode: "edit",
    workspaceMode: "sculpt",
    defaultBounds: WORLD_PRESETS.workshop.bounds,
    allowSubGrid: false,
    allowLayers: false,
    allowWires: true,
    multiplayer: "none",
  },
  {
    id: "defense",
    family: "strategy",
    variant: "arena",
    label: "Tower Defense",
    summary:
      "Co-op 3D voxel tower defense with wave pathing, turret behaviors, and shared energy economy.",
    route: "/defense",
    shell: "workshop",
    snapMode: "grid",
    visualStyle: "workshop",
    defaultExecutionMode: "live",
    workspaceMode: "sculpt",
    defaultBounds: WORLD_PRESETS.workshop.bounds,
    allowSubGrid: false,
    allowLayers: false,
    allowWires: false,
    multiplayer: "two_channel_arena",
  },
  {
    id: "party",
    family: "strategy",
    variant: "arena",
    label: "Party Rush",
    summary:
      "60-90s multiplayer phone workshops that spawn contraptions into a shared live 3D arena.",
    route: "/games",
    shell: "workshop",
    snapMode: "socket",
    visualStyle: "workshop",
    defaultExecutionMode: "edit",
    workspaceMode: "sculpt",
    defaultBounds: WORLD_PRESETS.workshop.bounds,
    allowSubGrid: false,
    allowLayers: false,
    allowWires: false,
    multiplayer: "two_channel_arena",
  },
  {
    id: "scrapyard_rumble",
    family: "strategy",
    variant: "arena",
    label: "Scrapyard Rumble",
    summary:
      "90-second live detachment & mid-fight salvage arena — shear parts off rivals and magnetically snap them onto your own contraption.",
    route: "/games",
    shell: "workshop",
    snapMode: "socket",
    visualStyle: "workshop",
    defaultExecutionMode: "live",
    workspaceMode: "sculpt",
    defaultBounds: WORLD_PRESETS.workshop.bounds,
    allowSubGrid: false,
    allowLayers: false,
    allowWires: false,
    multiplayer: "two_channel_arena",
  },
  {
    id: "toybox",
    family: "design",
    variant: "studio",
    label: "Toybox",
    summary:
      "Kid-friendly, touch-first 3D sandbox with big buttons, kitbash stamps, and 1-tap physics play.",
    route: "/dashboard",
    shell: "studio",
    snapMode: "face",
    visualStyle: "studio",
    defaultExecutionMode: "live",
    workspaceMode: "sculpt",
    defaultBounds: WORLD_PRESETS.diorama.bounds,
    allowSubGrid: true,
    allowLayers: false,
    allowWires: false,
    multiplayer: "yjs_cobuild",
  },
  {
    id: "studio",
    family: "design",
    variant: "studio",
    label: "Studio",
    summary:
      "Full-bleed 3D creative studio with 1×/½×/¼× detail, layers, materials, stamps, LDraw/VOX interop, and live co-building.",
    route: "/dashboard",
    shell: "studio",
    snapMode: "face",
    visualStyle: "studio",
    defaultExecutionMode: "edit",
    workspaceMode: "sculpt",
    defaultBounds: WORLD_PRESETS.diorama.bounds,
    allowSubGrid: true,
    allowLayers: true,
    allowWires: true,
    multiplayer: "yjs_cobuild",
  },
  {
    id: "engineering",
    family: "learning",
    variant: "circuits",
    label: "Engineering Lab",
    summary:
      "Kids' robotics and logic lab with typed sockets, signal/power/mechanical wires, diagnostics, and live physics.",
    route: "/dashboard",
    shell: "studio",
    snapMode: "socket",
    visualStyle: "studio",
    defaultExecutionMode: "edit",
    workspaceMode: "lab",
    defaultBounds: WORLD_PRESETS.diorama.bounds,
    allowSubGrid: false,
    allowLayers: true,
    allowWires: true,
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

export const getExperiencesByFamily = (
  family: ExperienceFamily
): ExperienceProfile[] =>
  listExperienceProfiles().filter((profile) => profile.family === family);

const DOCK_GESTURES = ["place", "pull", "erase"] as const;

const pieceSetForVariant = (variant: ExperienceVariant): DockPieceSet => {
  switch (variant) {
    case "studio":
      return "shapes";
    case "trials":
    case "arena":
      return "trial";
    case "ship":
      return "ship";
    case "circuits":
      return "circuit";
    case "mechanics":
      return "mechanic";
  }
};

/**
 * Shared dock for every experience. Branches on family, variant,
 * allowSubGrid, allowLayers, and allowWires so shells stay combinatoric.
 *
 * - Design shows swatches, materials, and the selection inspector.
 * - Proportion, layers, and wires mirror allowSubGrid, allowLayers, and allowWires.
 * - Arena reuses the Trials piece set. Design and Strategy reveal symmetry.
 */
export const dockPolicy = (profile: ExperienceProfile): DockPolicy => {
  const design = profile.family === "design";
  const learning = profile.family === "learning";
  return {
    swatches: design,
    proportion: profile.allowSubGrid,
    pieceSet: pieceSetForVariant(profile.variant),
    gestures: DOCK_GESTURES,
    reveal: {
      layers: profile.allowLayers,
      materials: design,
      wires: profile.allowWires,
      inspector: design || learning,
      symmetry: !learning,
    },
  };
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
