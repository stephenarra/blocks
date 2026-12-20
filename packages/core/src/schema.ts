import { z } from "zod";
import { BehaviorInstanceSchema } from "./behaviors";
import { EnvironmentFieldSchema } from "./environment";
import { DecalIdSchema } from "./decals";
import { DEFAULT_MATERIAL_ID, MaterialIdSchema } from "./materials";
import {
  DEFAULT_PART_KIND,
  DEFAULT_ROTATION,
  QuarterTurnSchema,
} from "./parts";
import { StampPartSchema } from "./stampPart";
import { WireConditionSchema } from "./wiring";

export const SCENE_SCHEMA_VERSION = 3 as const;
export const LEGACY_SCENE_SCHEMA_VERSION = 2 as const;
export const DEFAULT_GRID_SIZE = 21;
export const BLOCK_SIZE = 1;
export const DEFAULT_LAYER_ID = "layer_1";
export const DEFAULT_LAYER_NAME = "Layer 1";
export const DEFAULT_COLOR = "#3C82F6";

export const DRAW_MODE = "draw" as const;
export const SELECT_MODE = "select" as const;
export const ERASE_MODE = "erase" as const;
export const COLOR_MODE = "color" as const;
export const BUCKET_MODE = "bucket" as const;
export const EXTRUDE_MODE = "extrude" as const;
export const SPHERE_MODE = "sphere" as const;
export const STAMP_MODE = "stamp" as const;
export const WIRE_MODE = "wire" as const;

export const TOOL_MODES = [
  DRAW_MODE,
  SELECT_MODE,
  ERASE_MODE,
  COLOR_MODE,
  BUCKET_MODE,
  EXTRUDE_MODE,
  SPHERE_MODE,
  STAMP_MODE,
  WIRE_MODE,
] as const;

export const ToolModeSchema = z.enum(TOOL_MODES);
export type ToolMode = z.infer<typeof ToolModeSchema>;

export const PositionSchema = z.tuple([z.number(), z.number(), z.number()]);
export type Position = [x: number, y: number, z: number];

export const Scale3Schema = z.tuple([
  z.number().positive(),
  z.number().positive(),
  z.number().positive(),
]);
export type Scale3 = [sx: number, sy: number, sz: number];
export const DEFAULT_SCALE: Scale3 = [1, 1, 1];

export const DETAIL_SCALES = [1, 0.5, 0.25] as const;
export type DetailScale = (typeof DETAIL_SCALES)[number];

export const QuaternionSchema = z.tuple([
  z.number(),
  z.number(),
  z.number(),
  z.number(),
]);
export type Quaternion = [x: number, y: number, z: number, w: number];

export const Bounds3Schema = z.object({
  min: PositionSchema,
  max: PositionSchema,
});
export type Bounds3 = z.infer<typeof Bounds3Schema>;

/** Optional finite build pad bounds; `null` means an unbounded infinite canvas (y >= 0). */
export const WorldBoundsSchema = Bounds3Schema.nullable();
export type WorldBounds = z.infer<typeof WorldBoundsSchema>;

export type WorldPresetId = "workshop" | "diorama" | "unbounded";

export interface WorldPreset {
  id: WorldPresetId;
  label: string;
  bounds: WorldBounds;
}

export const WORLD_PRESETS: Record<WorldPresetId, WorldPreset> = {
  workshop: {
    id: "workshop",
    label: "Workshop (16×16)",
    bounds: { min: [-8, 0, -8], max: [8, 16, 8] },
  },
  diorama: {
    id: "diorama",
    label: "Diorama (48×48)",
    bounds: { min: [-24, 0, -24], max: [24, 32, 24] },
  },
  unbounded: {
    id: "unbounded",
    label: "Infinite",
    bounds: null,
  },
};

export const WORLD_PRESET_LIST: readonly WorldPreset[] = [
  WORLD_PRESETS.workshop,
  WORLD_PRESETS.diorama,
  WORLD_PRESETS.unbounded,
];

export const DEFAULT_WORLD_BOUNDS: WorldBounds = WORLD_PRESETS.diorama.bounds;

export const SymmetryAxesSchema = z.object({
  x: z.boolean().optional(),
  y: z.boolean().optional(),
  z: z.boolean().optional(),
  /** 4-way 90° rotational symmetry around (0, y, 0) */
  radial4: z.boolean().optional(),
});
export type SymmetryAxes = z.infer<typeof SymmetryAxesSchema>;

export const LayerSchema = z.object({
  name: z.string(),
  visible: z.boolean(),
});
export type Layer = z.infer<typeof LayerSchema>;

export const PartSchema = z.object({
  position: PositionSchema,
  color: z.string(),
  layer: z.string(),
  kind: z.string(),
  material: MaterialIdSchema,
  rotation: QuarterTurnSchema,
  /** Optional scale [sx, sy, sz]; omitted when [1, 1, 1] */
  scale: Scale3Schema.optional(),
  /** Optional schematic / engineering designator (e.g. "U1", "SW1", "R1") */
  label: z.string().optional(),
  /** Optional LEGO-style studded top surface hint */
  studs: z.boolean().optional(),
  /** Optional surface decal (backward-compatible; omitted when unset) */
  decal: DecalIdSchema.optional(),
  /** Optional composable runtime behaviors attached to this part (Unity-style components) */
  behaviors: z.array(BehaviorInstanceSchema).optional(),
  props: z.record(z.string(), z.unknown()).optional(),
});
export type Part = z.infer<typeof PartSchema>;

export const PhysicsModeSchema = z.enum(["static", "dynamic", "kinematic"]);
export type PhysicsMode = z.infer<typeof PhysicsModeSchema>;

export const TransformSchema = z.object({
  position: PositionSchema,
  quaternion: QuaternionSchema,
  scale: z.number().positive(),
});
export type Transform = z.infer<typeof TransformSchema>;

export const IDENTITY_TRANSFORM: Transform = {
  position: [0, 0, 0],
  quaternion: [0, 0, 0, 1],
  scale: 1,
};

export const AssemblySchema = z.object({
  id: z.string(),
  name: z.string(),
  parts: z.record(z.string(), PartSchema),
  transform: TransformSchema,
  physicsMode: PhysicsModeSchema,
  ownerId: z.string().optional(),
  tags: z.array(z.string()).optional(),
  /** Optional composable runtime behaviors attached to the entire assembly */
  behaviors: z.array(BehaviorInstanceSchema).optional(),
});
export type Assembly = z.infer<typeof AssemblySchema>;

export const WIRE_KINDS = ["signal", "power", "mechanical"] as const;
export const WireKindSchema = z.enum(WIRE_KINDS);
export type WireKind = z.infer<typeof WireKindSchema>;

export const WireSchema = z.object({
  id: z.string(),
  fromPartId: z.string(),
  toPartId: z.string(),
  /** Optional source port ID on fromPartId (e.g. "out", "q") */
  fromPort: z.string().optional(),
  /** Optional destination port ID on toPartId (e.g. "in_a", "in_b", "in", "trigger") */
  toPort: z.string().optional(),
  /** Semantic wire domain (defaults to "signal") */
  kind: WireKindSchema.optional(),
  /** Optional Trigger -> Action condition (target/mode/range/fov) */
  condition: WireConditionSchema.optional(),
  /** Optional net / bus label (e.g. "CLK", "VCC") */
  label: z.string().optional(),
  color: z.string().optional(),
});
export type Wire = z.infer<typeof WireSchema>;

export const StampWireSchema = z.object({
  fromIndex: z.number().int().min(0),
  toIndex: z.number().int().min(0),
  fromPort: z.string().optional(),
  toPort: z.string().optional(),
  kind: WireKindSchema.optional(),
  condition: WireConditionSchema.optional(),
  label: z.string().optional(),
  color: z.string().optional(),
});
export type StampWire = z.infer<typeof StampWireSchema>;

export const WORKSPACE_MODES = ["sculpt", "lab"] as const;
export const WorkspaceModeSchema = z.enum(WORKSPACE_MODES);
export type WorkspaceMode = z.infer<typeof WorkspaceModeSchema>;
export const DEFAULT_WORKSPACE_MODE: WorkspaceMode = "lab";

export const CameraBookmarkSchema = z.object({
  position: PositionSchema,
  target: PositionSchema,
});
export type CameraBookmark = z.infer<typeof CameraBookmarkSchema>;

export const SceneStateSchema = z.object({
  version: z.literal(SCENE_SCHEMA_VERSION),
  workspaceMode: WorkspaceModeSchema.optional(),
  environmentId: z.string().optional(),
  environmentField: EnvironmentFieldSchema.nullable().optional(),
  heroCamera: CameraBookmarkSchema.nullable().optional(),
  bounds: WorldBoundsSchema,
  parts: z.record(z.string(), PartSchema),
  assemblies: z.record(z.string(), AssemblySchema),
  wires: z.record(z.string(), WireSchema).optional(),
  layers: z.record(z.string(), LayerSchema),
  layerOrder: z.array(z.string()),
});
export type SceneState = z.infer<typeof SceneStateSchema>;
export type SharedState = SceneState;

export const isUnitScale = (scale?: readonly [number, number, number] | null) =>
  !scale || (scale[0] === 1 && scale[1] === 1 && scale[2] === 1);

export const createDefaultPart = (
  partial: Pick<Part, "position" | "color" | "layer"> &
    Partial<Omit<Part, "position" | "color" | "layer">>
): Part => ({
  position: [partial.position[0], partial.position[1], partial.position[2]],
  color: partial.color,
  layer: partial.layer,
  kind: partial.kind ?? DEFAULT_PART_KIND,
  material: partial.material ?? DEFAULT_MATERIAL_ID,
  rotation: partial.rotation
    ? [partial.rotation[0], partial.rotation[1], partial.rotation[2]]
    : [...DEFAULT_ROTATION],
  ...(!isUnitScale(partial.scale) && partial.scale
    ? { scale: [partial.scale[0], partial.scale[1], partial.scale[2]] }
    : {}),
  ...(partial.label ? { label: partial.label } : {}),
  ...(partial.studs ? { studs: true } : {}),
  ...(partial.decal ? { decal: partial.decal } : {}),
  ...(partial.behaviors && partial.behaviors.length > 0
    ? { behaviors: partial.behaviors.map((b) => ({ ...b })) }
    : {}),
  ...(partial.props && Object.keys(partial.props).length > 0
    ? { props: { ...partial.props } }
    : {}),
});

/**
 * Cleanly migrates any v2 (or partially specified v3) scene object into a canonical v3 SceneState.
 */
export const migrateSceneState = (raw: unknown): SceneState => {
  const defaults = createDefaultSceneState();
  if (!raw || typeof raw !== "object") {
    return defaults;
  }
  const input = raw as Partial<SceneState> & { version?: number };

  const workspaceMode: WorkspaceMode =
    typeof input.workspaceMode === "string" &&
    (WORKSPACE_MODES as readonly string[]).includes(input.workspaceMode)
      ? (input.workspaceMode as WorkspaceMode)
      : DEFAULT_WORKSPACE_MODE;

  const layers: Record<string, Layer> =
    input.layers && Object.keys(input.layers).length > 0
      ? Object.fromEntries(
          Object.entries(input.layers).map(([id, layer]) => [
            id,
            {
              name: typeof layer?.name === "string" ? layer.name : id,
              visible: typeof layer?.visible === "boolean" ? layer.visible : true,
            },
          ])
        )
      : defaults.layers;

  const layerOrder =
    Array.isArray(input.layerOrder) && input.layerOrder.length > 0
      ? input.layerOrder.filter((id) => typeof id === "string" && Boolean(layers[id]))
      : Object.keys(layers);

  const bounds: WorldBounds =
    input.bounds === null
      ? null
      : input.bounds &&
          Array.isArray(input.bounds.min) &&
          input.bounds.min.length === 3 &&
          Array.isArray(input.bounds.max) &&
          input.bounds.max.length === 3
        ? {
            min: [
              Number(input.bounds.min[0]) || 0,
              Number(input.bounds.min[1]) || 0,
              Number(input.bounds.min[2]) || 0,
            ],
            max: [
              Number(input.bounds.max[0]) || 0,
              Number(input.bounds.max[1]) || 0,
              Number(input.bounds.max[2]) || 0,
            ],
          }
        : defaults.bounds;

  const parts: Record<string, Part> = {};
  if (input.parts && typeof input.parts === "object") {
    for (const [id, part] of Object.entries(input.parts)) {
      if (!part || !Array.isArray(part.position) || !part.color || !part.layer) {
        continue;
      }
      parts[id] = createDefaultPart(part);
    }
  }

  const wires: Record<string, Wire> = {};
  if (input.wires && typeof input.wires === "object") {
    for (const [id, wire] of Object.entries(input.wires)) {
      if (!wire || !wire.fromPartId || !wire.toPartId) continue;
      wires[id] = {
        id: wire.id ?? id,
        fromPartId: wire.fromPartId,
        toPartId: wire.toPartId,
        ...(wire.fromPort ? { fromPort: wire.fromPort } : {}),
        ...(wire.toPort ? { toPort: wire.toPort } : {}),
        kind: wire.kind ?? "signal",
        ...(wire.condition ? { condition: { ...wire.condition } } : {}),
        ...(wire.label ? { label: wire.label } : {}),
        ...(wire.color ? { color: wire.color } : {}),
      };
    }
  }

  const assemblies: Record<string, Assembly> = {};
  if (input.assemblies && typeof input.assemblies === "object") {
    for (const [id, assembly] of Object.entries(input.assemblies)) {
      if (!assembly) continue;
      const asmParts: Record<string, Part> = {};
      if (assembly.parts && typeof assembly.parts === "object") {
        for (const [pid, part] of Object.entries(assembly.parts)) {
          if (!part || !Array.isArray(part.position) || !part.color || !part.layer) {
            continue;
          }
          asmParts[pid] = createDefaultPart(part);
        }
      }
      assemblies[id] = {
        id: assembly.id ?? id,
        name: assembly.name ?? id,
        parts: asmParts,
        transform: assembly.transform ?? { ...IDENTITY_TRANSFORM },
        physicsMode: assembly.physicsMode ?? "dynamic",
        ...(assembly.ownerId ? { ownerId: assembly.ownerId } : {}),
        ...(assembly.tags && assembly.tags.length > 0 ? { tags: [...assembly.tags] } : {}),
      };
    }
  }

  const parsedField =
    input.environmentField === null
      ? null
      : input.environmentField !== undefined
        ? EnvironmentFieldSchema.safeParse(input.environmentField)
        : undefined;

  return {
    version: SCENE_SCHEMA_VERSION,
    workspaceMode,
    ...(typeof input.environmentId === "string" && input.environmentId.length > 0
      ? { environmentId: input.environmentId }
      : {}),
    ...(parsedField === null
      ? { environmentField: null }
      : parsedField?.success
        ? { environmentField: parsedField.data }
        : {}),
    ...(input.heroCamera !== undefined ? { heroCamera: input.heroCamera } : {}),
    bounds,
    parts,
    assemblies,
    wires,
    layers,
    layerOrder: layerOrder.length > 0 ? layerOrder : Object.keys(layers),
  };
};

export const createDefaultSceneState = (
  bounds: WorldBounds = DEFAULT_WORLD_BOUNDS,
  workspaceMode: WorkspaceMode = DEFAULT_WORKSPACE_MODE
): SceneState => ({
  version: SCENE_SCHEMA_VERSION,
  workspaceMode,
  bounds: bounds
    ? { min: [...bounds.min], max: [...bounds.max] }
    : null,
  parts: {},
  assemblies: {},
  wires: {},
  layers: {
    [DEFAULT_LAYER_ID]: { name: DEFAULT_LAYER_NAME, visible: true },
  },
  layerOrder: [DEFAULT_LAYER_ID],
});

export const CommandSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("add_parts"),
    positions: z.array(PositionSchema),
    color: z.string(),
    layer: z.string(),
    material: MaterialIdSchema.optional(),
    kind: z.string().optional(),
    rotation: QuarterTurnSchema.optional(),
    scale: Scale3Schema.optional(),
    label: z.string().optional(),
    decal: DecalIdSchema.optional(),
    behaviors: z.array(BehaviorInstanceSchema).optional(),
    props: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    type: z.literal("remove_parts"),
    ids: z.array(z.string()),
  }),
  z.object({
    type: z.literal("update_parts"),
    ids: z.array(z.string()),
    patch: PartSchema.partial(),
  }),
  z.object({
    type: z.literal("fill_box"),
    bounds: Bounds3Schema.optional(),
    from: PositionSchema.optional(),
    to: PositionSchema.optional(),
    color: z.string(),
    layer: z.string(),
    material: MaterialIdSchema.optional(),
    kind: z.string().optional(),
    rotation: QuarterTurnSchema.optional(),
    scale: Scale3Schema.optional(),
    props: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    type: z.literal("fill_sphere"),
    center: PositionSchema,
    radius: z.number().min(0).max(64),
    hollow: z.boolean().optional(),
    color: z.string(),
    layer: z.string(),
    material: MaterialIdSchema.optional(),
    kind: z.string().optional(),
    rotation: QuarterTurnSchema.optional(),
    scale: Scale3Schema.optional(),
    props: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    type: z.literal("erase_box"),
    bounds: Bounds3Schema.optional(),
    from: PositionSchema.optional(),
    to: PositionSchema.optional(),
  }),
  z.object({
    type: z.literal("paint_box"),
    bounds: Bounds3Schema.optional(),
    from: PositionSchema.optional(),
    to: PositionSchema.optional(),
    color: z.string(),
    material: MaterialIdSchema.optional(),
  }),
  z.object({
    type: z.literal("flood_fill"),
    start: PositionSchema,
    color: z.string(),
    material: MaterialIdSchema.optional(),
    layer: z.string().optional(),
    maxCount: z.number().int().positive().max(10000).optional(),
  }),
  z.object({
    type: z.literal("extrude_face"),
    start: PositionSchema,
    direction: PositionSchema,
    maxCount: z.number().int().positive().max(2000).optional(),
  }),
  z.object({
    type: z.literal("stamp_parts"),
    origin: PositionSchema,
    parts: z.array(StampPartSchema),
    wires: z.array(StampWireSchema).optional(),
    color: z.string(),
    layer: z.string(),
    material: MaterialIdSchema.optional(),
    rotationY: z.number().int().min(0).max(3).optional(),
  }),
  z.object({
    type: z.literal("add_wire"),
    id: z.string().optional(),
    fromPartId: z.string(),
    toPartId: z.string(),
    fromPort: z.string().optional(),
    toPort: z.string().optional(),
    kind: WireKindSchema.optional(),
    condition: WireConditionSchema.optional(),
    label: z.string().optional(),
    color: z.string().optional(),
  }),
  z.object({
    type: z.literal("update_wire"),
    id: z.string(),
    patch: z.object({
      fromPort: z.string().optional(),
      toPort: z.string().optional(),
      kind: WireKindSchema.optional(),
      condition: WireConditionSchema.optional(),
      label: z.string().optional(),
      color: z.string().optional(),
    }),
  }),
  z.object({
    type: z.literal("remove_wire"),
    id: z.string(),
  }),
  z.object({
    type: z.literal("add_assembly"),
    assembly: AssemblySchema.omit({ id: true }).extend({
      id: z.string().optional(),
    }),
  }),
  z.object({
    type: z.literal("update_assembly"),
    id: z.string(),
    patch: AssemblySchema.omit({ id: true }).partial(),
  }),
  z.object({
    type: z.literal("remove_assembly"),
    id: z.string(),
  }),
  z.object({
    type: z.literal("add_layer"),
    id: z.string().optional(),
    name: z.string().optional(),
  }),
  z.object({
    type: z.literal("update_layer"),
    id: z.string(),
    patch: LayerSchema.partial(),
  }),
  z.object({
    type: z.literal("remove_layer"),
    id: z.string(),
  }),
  z.object({
    type: z.literal("reorder_layers"),
    layerOrder: z.array(z.string()),
  }),
  z.object({
    type: z.literal("set_world_bounds"),
    bounds: WorldBoundsSchema,
  }),
  z.object({
    type: z.literal("set_workspace_mode"),
    mode: WorkspaceModeSchema,
  }),
  z.object({
    type: z.literal("set_environment"),
    environmentId: z.string().min(1).max(32),
  }),
  z.object({
    type: z.literal("set_environment_field"),
    field: EnvironmentFieldSchema.nullable(),
  }),
  z.object({
    type: z.literal("set_hero_camera"),
    camera: CameraBookmarkSchema.nullable(),
  }),
  z.object({
    type: z.literal("restore_scene"),
    state: SceneStateSchema,
  }),
  z.object({
    type: z.literal("reset_scene"),
  }),
]).superRefine((cmd, ctx) => {
  if (
    cmd.type === "fill_box" ||
    cmd.type === "erase_box" ||
    cmd.type === "paint_box"
  ) {
    const hasFromTo = cmd.from !== undefined && cmd.to !== undefined;
    const hasPartialFromTo =
      (cmd.from !== undefined) !== (cmd.to !== undefined);
    if (hasPartialFromTo || (!hasFromTo && !cmd.bounds)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${cmd.type} requires either both 'from' and 'to' (inclusive integer corners) or 'bounds'`,
      });
    }
  }
});

export type Command = z.infer<typeof CommandSchema>;
