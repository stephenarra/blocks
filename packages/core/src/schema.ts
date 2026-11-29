import { z } from "zod";
import { MaterialIdSchema } from "./materials";
import { QuarterTurnSchema } from "./parts";
import { StampPartSchema } from "./stamps";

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

export const TOOL_MODES = [
  DRAW_MODE,
  SELECT_MODE,
  ERASE_MODE,
  COLOR_MODE,
  BUCKET_MODE,
  EXTRUDE_MODE,
  SPHERE_MODE,
  STAMP_MODE,
] as const;

export const ToolModeSchema = z.enum(TOOL_MODES);
export type ToolMode = z.infer<typeof ToolModeSchema>;

export const PositionSchema = z.tuple([z.number(), z.number(), z.number()]);
export type Position = [x: number, y: number, z: number];

export const Bounds3Schema = z.object({
  min: PositionSchema,
  max: PositionSchema,
});
export type Bounds3 = z.infer<typeof Bounds3Schema>;

export const SymmetryAxesSchema = z.object({
  x: z.boolean().optional(),
  y: z.boolean().optional(),
  z: z.boolean().optional(),
});
export type SymmetryAxes = z.infer<typeof SymmetryAxesSchema>;

export const LayerSchema = z.object({
  name: z.string(),
  visible: z.boolean(),
});
export type Layer = z.infer<typeof LayerSchema>;

export const CubeSchema = z.object({
  position: PositionSchema,
  color: z.string(),
  layer: z.string(),
  material: MaterialIdSchema.optional(),
  kind: z.string().optional(),
  rotation: QuarterTurnSchema.optional(),
  props: z.record(z.string(), z.unknown()).optional(),
});
export const PartSchema = CubeSchema;
export type Cube = z.infer<typeof CubeSchema>;
export type Block = Cube;
export type Part = Cube;

export const SceneStateSchema = z.object({
  cubes: z.record(z.string(), CubeSchema),
  layers: z.record(z.string(), LayerSchema),
  layerOrder: z.array(z.string()),
});
export type SceneState = z.infer<typeof SceneStateSchema>;
export type SharedState = SceneState;

export const createDefaultSceneState = (): SceneState => ({
  cubes: {},
  layers: {
    [DEFAULT_LAYER_ID]: { name: DEFAULT_LAYER_NAME, visible: true },
  },
  layerOrder: [DEFAULT_LAYER_ID],
});

export const CommandSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("add_cubes"),
    positions: z.array(PositionSchema),
    color: z.string(),
    layer: z.string(),
    material: MaterialIdSchema.optional(),
    kind: z.string().optional(),
    rotation: QuarterTurnSchema.optional(),
    props: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    type: z.literal("remove_cubes"),
    ids: z.array(z.string()),
  }),
  z.object({
    type: z.literal("update_cubes"),
    ids: z.array(z.string()),
    patch: CubeSchema.partial(),
  }),
  z.object({
    type: z.literal("fill_box"),
    bounds: Bounds3Schema,
    color: z.string(),
    layer: z.string(),
    material: MaterialIdSchema.optional(),
    kind: z.string().optional(),
    rotation: QuarterTurnSchema.optional(),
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
    props: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    type: z.literal("erase_box"),
    bounds: Bounds3Schema,
  }),
  z.object({
    type: z.literal("paint_box"),
    bounds: Bounds3Schema,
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
    color: z.string(),
    layer: z.string(),
    material: MaterialIdSchema.optional(),
    rotationY: z.number().int().min(0).max(3).optional(),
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
    type: z.literal("reset_scene"),
  }),
]);

export type Command = z.infer<typeof CommandSchema>;
