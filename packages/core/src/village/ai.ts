import {
  VILLAGE_COLORS,
  VILLAGE_GRID_SIZE,
  VILLAGE_PRESETS,
  VillageCommandSchema,
  getTileAt,
  type VillageCommand,
  type VillageTile,
  type VillageWorld,
} from "./schema";

const inBounds = (world: VillageWorld, gx: number, gz: number): boolean =>
  gx >= 0 &&
  gz >= 0 &&
  gx < world.width &&
  gz < world.height &&
  gx < VILLAGE_GRID_SIZE &&
  gz < VILLAGE_GRID_SIZE;

const forEachCell = (
  world: VillageWorld,
  visit: (gx: number, gz: number, tile: VillageTile) => void
) => {
  for (let gz = 0; gz < world.height; gz += 1) {
    for (let gx = 0; gx < world.width; gx += 1) {
      if (!inBounds(world, gx, gz)) continue;
      visit(gx, gz, getTileAt(world, gx, gz));
    }
  }
};

const commandExamples = (): VillageCommand[] => [
  {
    type: "paint_terrain",
    cells: [{ gx: 4, gz: 4 }],
    terrain: "meadow",
    elevation: 1,
  },
  {
    type: "draw_path",
    cells: [
      { gx: 4, gz: 4 },
      { gx: 5, gz: 4 },
    ],
  },
  {
    type: "draw_wall",
    cells: [
      { gx: 4, gz: 5 },
      { gx: 5, gz: 5 },
    ],
  },
  {
    type: "place_building",
    gx: 6,
    gz: 6,
    kind: "cottage",
    color: "terracotta",
    floors: 1,
    roofStyle: "gable",
    rotation: 0,
  },
  {
    type: "paint_foliage",
    cells: [
      { gx: 7, gz: 6 },
      { gx: 8, gz: 6 },
    ],
    foliage: "trees",
  },
  { type: "set_time_of_day", timeOfDay: "dusk" },
  { type: "load_preset", preset: "harbor_cove" },
];

/** Compact island summary an in-app or remote architect can plan against. */
export const describeVillageForLLM = (
  world: VillageWorld
): Record<string, unknown> => {
  let waterCellsCount = 0;
  let pathCount = 0;
  let wallCount = 0;
  let landCount = 0;
  let minGx = Number.POSITIVE_INFINITY;
  let minGz = Number.POSITIVE_INFINITY;
  let maxGx = Number.NEGATIVE_INFINITY;
  let maxGz = Number.NEGATIVE_INFINITY;

  forEachCell(world, (gx, gz, tile) => {
    if (tile.terrain === "water") waterCellsCount += 1;
    else {
      landCount += 1;
      minGx = Math.min(minGx, gx);
      minGz = Math.min(minGz, gz);
      maxGx = Math.max(maxGx, gx);
      maxGz = Math.max(maxGz, gz);
    }
    if (tile.hasPath) pathCount += 1;
    if (tile.hasWall) wallCount += 1;
  });

  const buildings = Object.values(world.buildings)
    .map((building) => ({
      id: building.id,
      kind: building.kind,
      color: building.color,
      gx: building.gx,
      gz: building.gz,
      floors: building.floors,
    }))
    .sort((a, b) => a.id.localeCompare(b.id) || a.gx - b.gx || a.gz - b.gz);

  return {
    mode: world.mode,
    timeOfDay: world.timeOfDay,
    width: world.width,
    height: world.height,
    landBounds: landCount > 0 ? { minGx, minGz, maxGx, maxGz } : null,
    waterCellsCount,
    buildings,
    pathCount,
    wallCount,
    presets: [...VILLAGE_PRESETS],
    colors: [...VILLAGE_COLORS],
    notes:
      "Omitted tiles are calm water. A path on water becomes a stone bridge. A path across a wall carves an archway gate. Foliage sticks on open meadow or hill without a path, wall, or building.",
    commandExamples: commandExamples(),
  };
};

/** Validates a command list, or `{ commands: [...] }`, against `VillageCommandSchema`. */
export const parseVillageCommandBatch = (
  raw: unknown
): { ok: true; commands: VillageCommand[] } | { ok: false; error: string } => {
  const list = Array.isArray(raw)
    ? raw
    : raw &&
        typeof raw === "object" &&
        Array.isArray((raw as { commands?: unknown }).commands)
      ? (raw as { commands: unknown[] }).commands
      : null;
  if (!list) {
    return {
      ok: false,
      error: "Expected an array of village commands or { commands: [...] }.",
    };
  }
  const commands: VillageCommand[] = [];
  for (let index = 0; index < list.length; index += 1) {
    const parsed = VillageCommandSchema.safeParse(list[index]);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = issue?.path.join(".") || String(index);
      return {
        ok: false,
        error: `Invalid command at index ${index} (${path}): ${issue?.message ?? "invalid"}`,
      };
    }
    commands.push(parsed.data);
  }
  return { ok: true, commands };
};
