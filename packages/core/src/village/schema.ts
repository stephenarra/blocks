import { z } from "zod";

export const VILLAGE_GRID_SIZE = 20;
export const VILLAGE_SCHEMA_VERSION = 1 as const;
export const YJS_VILLAGE_ROOT = "village";

export const VILLAGE_TERRAINS = ["water", "meadow", "hill"] as const;
export type VillageTerrain = (typeof VILLAGE_TERRAINS)[number];

export const VILLAGE_FOLIAGE_KINDS = ["none", "trees", "flowers"] as const;
export type VillageFoliage = (typeof VILLAGE_FOLIAGE_KINDS)[number];

export const VILLAGE_BUILDING_KINDS = [
  "town_center",
  "cottage",
  "market",
  "mill",
  "tower",
] as const;
export type VillageBuildingKind = (typeof VILLAGE_BUILDING_KINDS)[number];

export const VILLAGE_COLORS = [
  "terracotta",
  "sage",
  "ochre",
  "harbor",
] as const;
export type VillageColorId = (typeof VILLAGE_COLORS)[number];

export const VILLAGE_ROOF_STYLES = ["gable", "hip", "cone"] as const;
export type VillageRoofStyle = (typeof VILLAGE_ROOF_STYLES)[number];

export const VILLAGE_TIME_OF_DAY = ["day", "dusk"] as const;
export type VillageTimeOfDay = (typeof VILLAGE_TIME_OF_DAY)[number];

export const VILLAGE_MODES = ["sandbox", "flow"] as const;
export type VillageMode = (typeof VILLAGE_MODES)[number];

export const VILLAGE_PRESETS = [
  "meadow_island",
  "willow_bend",
  "twin_rivers",
  "harbor_cove",
  "hilltop_keep",
] as const;
export type VillagePresetId = (typeof VILLAGE_PRESETS)[number];

export interface VillageColorSpec {
  id: VillageColorId;
  label: string;
  roofHex: string;
  wallHex: string;
  accentHex: string;
  villagerHex: string;
}

export const VILLAGE_COLOR_SPECS: Record<VillageColorId, VillageColorSpec> = {
  terracotta: {
    id: "terracotta",
    label: "Terracotta",
    roofHex: "#c65d42",
    wallHex: "#f4ecdc",
    accentHex: "#8c4a36",
    villagerHex: "#d46a4e",
  },
  sage: {
    id: "sage",
    label: "Sage",
    roofHex: "#6f8c66",
    wallHex: "#f1ead8",
    accentHex: "#4d6347",
    villagerHex: "#7ca071",
  },
  ochre: {
    id: "ochre",
    label: "Ochre",
    roofHex: "#cf973c",
    wallHex: "#f5ebd4",
    accentHex: "#8f6523",
    villagerHex: "#dfa84a",
  },
  harbor: {
    id: "harbor",
    label: "Harbor",
    roofHex: "#557996",
    wallHex: "#edf0f2",
    accentHex: "#3a556b",
    villagerHex: "#658fb0",
  },
};

export const GridCoordSchema = z.object({
  gx: z.number().int().min(0).max(VILLAGE_GRID_SIZE - 1),
  gz: z.number().int().min(0).max(VILLAGE_GRID_SIZE - 1),
});
export type GridCoord = z.infer<typeof GridCoordSchema>;

export const TIMBER_SITE_KINDS = [
  "cottage",
  "market",
  "windmill",
  "stone_bridge",
] as const;
export type TimberSiteKind = (typeof TIMBER_SITE_KINDS)[number];

export const TimberSiteSchema = z.object({
  id: z.string().min(1),
  gx: z.number().int().min(0).max(VILLAGE_GRID_SIZE - 1),
  gz: z.number().int().min(0).max(VILLAGE_GRID_SIZE - 1),
  kind: z.enum(TIMBER_SITE_KINDS),
  source: GridCoordSchema.nullable(),
  color: z.enum(VILLAGE_COLORS).optional(),
  rotation: z
    .union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)])
    .optional(),
  floors: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  roofStyle: z.enum(VILLAGE_ROOF_STYLES).optional(),
});
export type TimberSite = z.infer<typeof TimberSiteSchema>;

export const VillageTileSchema = z.object({
  terrain: z.enum(VILLAGE_TERRAINS),
  elevation: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  hasPath: z.boolean(),
  hasWall: z.boolean(),
  foliage: z.enum(VILLAGE_FOLIAGE_KINDS),
});
export type VillageTile = z.infer<typeof VillageTileSchema>;

export const VillageBuildingSchema = z.object({
  id: z.string().min(1),
  gx: z.number().int().min(0).max(VILLAGE_GRID_SIZE - 1),
  gz: z.number().int().min(0).max(VILLAGE_GRID_SIZE - 1),
  kind: z.enum(VILLAGE_BUILDING_KINDS),
  color: z.enum(VILLAGE_COLORS),
  floors: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  roofStyle: z.enum(VILLAGE_ROOF_STYLES),
  rotation: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
});
export type VillageBuilding = z.infer<typeof VillageBuildingSchema>;

export const PENTIMENTO_MAX_STAINS = 16;

/**
 * Pentimento (The Paper Remembers): a faint watercolor ghost-stain left on the
 * paper where a building or feature once stood. `x`/`z` are village grid
 * coordinates (the old building's gx/gz). Oldest stains are evicted at the cap.
 */
export const PentimentoStainSchema = z.object({
  id: z.string().min(1),
  x: z.number().int().min(0).max(VILLAGE_GRID_SIZE - 1),
  z: z.number().int().min(0).max(VILLAGE_GRID_SIZE - 1),
  kind: z.enum(VILLAGE_BUILDING_KINDS),
  pigmentHex: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .transform((value) => value.toLowerCase()),
  createdTick: z.number().int().min(0),
});
export type PentimentoStain = z.infer<typeof PentimentoStainSchema>;

export const STORYBOOK_MOTIFS = [
  "bridge-bread",
  "lantern-fog",
  "pentimento-shed",
  "warm-hearth",
  "unpainted-edge",
] as const;
export type StorybookMotif = (typeof STORYBOOK_MOTIFS)[number];

export const STORYBOOK_MAX_ENTRIES = 24;

export const STORYBOOK_STANCES = ["safety", "becoming", "balanced"] as const;
export type StorybookStance = (typeof STORYBOOK_STANCES)[number];

/**
 * One illustrated page of the living storybook, composed from the island's
 * actual spatial facts for a single day. Entries are appended as days turn
 * and the oldest pages are evicted at the cap.
 */
export const StorybookEntrySchema = z.object({
  day: z.number().int().positive(),
  motif: z.enum(STORYBOOK_MOTIFS),
  lines: z.tuple([z.string(), z.string()]),
  pigmentHex: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .transform((value) => value.toLowerCase()),
  /** Optional for older saved pages; day pages record the glade's stance. */
  stance: z.enum(STORYBOOK_STANCES).optional(),
});
export type StorybookEntry = z.infer<typeof StorybookEntrySchema>;

export const VillageWorldSchema = z.object({
  version: z.literal(VILLAGE_SCHEMA_VERSION),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  seed: z.number().int(),
  timeOfDay: z.enum(VILLAGE_TIME_OF_DAY),
  mode: z.enum(VILLAGE_MODES),
  tiles: z.record(z.string(), VillageTileSchema),
  buildings: z.record(z.string(), VillageBuildingSchema),
  timberSites: z.array(TimberSiteSchema).optional(),
  pentimentoStains: z
    .array(PentimentoStainSchema)
    .max(PENTIMENTO_MAX_STAINS)
    .optional(),
  storybookEntries: z
    .array(StorybookEntrySchema)
    .max(STORYBOOK_MAX_ENTRIES)
    .optional(),
});
export type VillageWorld = z.infer<typeof VillageWorldSchema>;

export const VillageCommandSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("paint_terrain"),
    cells: z.array(GridCoordSchema).min(1),
    terrain: z.enum(VILLAGE_TERRAINS),
    elevation: z
      .union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)])
      .optional(),
  }),
  z.object({
    type: z.literal("draw_path"),
    cells: z.array(GridCoordSchema).min(1),
    erase: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("draw_wall"),
    cells: z.array(GridCoordSchema).min(1),
    erase: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("place_building"),
    id: z.string().min(1).optional(),
    gx: z.number().int().min(0).max(VILLAGE_GRID_SIZE - 1),
    gz: z.number().int().min(0).max(VILLAGE_GRID_SIZE - 1),
    kind: z.enum(VILLAGE_BUILDING_KINDS),
    color: z.enum(VILLAGE_COLORS),
    floors: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
    roofStyle: z.enum(VILLAGE_ROOF_STYLES).optional(),
    rotation: z
      .union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)])
      .optional(),
  }),
  z.object({
    type: z.literal("update_building"),
    id: z.string().min(1),
    kind: z.enum(VILLAGE_BUILDING_KINDS).optional(),
    color: z.enum(VILLAGE_COLORS).optional(),
    floors: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
    roofStyle: z.enum(VILLAGE_ROOF_STYLES).optional(),
    rotation: z
      .union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)])
      .optional(),
  }),
  z.object({
    type: z.literal("remove_building"),
    id: z.string().min(1),
  }),
  z.object({
    type: z.literal("paint_foliage"),
    cells: z.array(GridCoordSchema).min(1),
    foliage: z.enum(VILLAGE_FOLIAGE_KINDS),
  }),
  z.object({
    type: z.literal("set_time_of_day"),
    timeOfDay: z.enum(VILLAGE_TIME_OF_DAY),
  }),
  z.object({
    type: z.literal("set_mode"),
    mode: z.enum(VILLAGE_MODES),
  }),
  z.object({
    type: z.literal("load_preset"),
    preset: z.enum(VILLAGE_PRESETS),
  }),
]);
export type VillageCommand = z.infer<typeof VillageCommandSchema>;

export const tileKey = (gx: number, gz: number): string => `${gx},${gz}`;

export const parseTileKey = (key: string): GridCoord | null => {
  const parts = key.split(",");
  if (parts.length !== 2) return null;
  const gx = Number(parts[0]);
  const gz = Number(parts[1]);
  if (!Number.isInteger(gx) || !Number.isInteger(gz)) return null;
  if (gx < 0 || gx >= VILLAGE_GRID_SIZE || gz < 0 || gz >= VILLAGE_GRID_SIZE) {
    return null;
  }
  return { gx, gz };
};

export const isInVillageBounds = (
  gx: number,
  gz: number,
  width = VILLAGE_GRID_SIZE,
  height = VILLAGE_GRID_SIZE
): boolean => gx >= 0 && gx < width && gz >= 0 && gz < height;

export const gridToWorldXZ = (
  gx: number,
  gz: number,
  width = VILLAGE_GRID_SIZE,
  height = VILLAGE_GRID_SIZE
): [number, number] => [gx - (width - 1) / 2, gz - (height - 1) / 2];

export const worldXZToGrid = (
  wx: number,
  wz: number,
  width = VILLAGE_GRID_SIZE,
  height = VILLAGE_GRID_SIZE
): GridCoord | null => {
  const gx = Math.round(wx + (width - 1) / 2);
  const gz = Math.round(wz + (height - 1) / 2);
  if (!isInVillageBounds(gx, gz, width, height)) return null;
  return { gx, gz };
};

export const elevationToWorldY = (elevation: 0 | 1 | 2 | 3): number => {
  if (elevation === 0) return 0;
  return 0.28 + (elevation - 1) * 0.55;
};

export const createDefaultWaterTile = (): VillageTile => ({
  terrain: "water",
  elevation: 0,
  hasPath: false,
  hasWall: false,
  foliage: "none",
});

export const getTileAt = (
  world: VillageWorld,
  gx: number,
  gz: number
): VillageTile => {
  return world.tiles[tileKey(gx, gz)] ?? createDefaultWaterTile();
};

export const getBuildingAt = (
  world: VillageWorld,
  gx: number,
  gz: number
): VillageBuilding | undefined => {
  for (const building of Object.values(world.buildings)) {
    if (building.gx === gx && building.gz === gz) return building;
  }
  return undefined;
};
