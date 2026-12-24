/**
 * Authored Cliffside Harbor preset for the editable 24x24 `/village`
 * settlement.
 *
 * Pure data + pure helpers (zero DOM / Three.js imports). The preset is an
 * authored starter *baseline*: `world.ts` copies its terrain, block heights and
 * trees into the regular mutable world state, so Build / Land / Water / Trees
 * tools, undo/redo and SerializedVillage v1 diffs keep working on top of it.
 *
 * The map is a layered coastal village: an upper windmill plateau, cliff
 * shelves flanking a central sea gorge and waterfall, a lower garden terrace
 * and a fishing cove with docks, a crane and a storehouse. Rope bridges span
 * the gorge at two heights (each a water cell with block height 1). Cliff
 * shelves use the `cliff` terrain kind: residents can walk on a shelf but can
 * only climb between shelves and lowland through one-square cliff stairs.
 */

export const CLIFFSIDE_PRESET_ID = "cliffside-harbor" as const;
export type CliffsidePresetId = typeof CLIFFSIDE_PRESET_ID;

export const CLIFFSIDE_HARBOR_SIZE = 24;
/** Peak sculpted hill height for the harbor's sharp cliff shelves. */
export const CLIFFSIDE_HILL_HEIGHT = 1.65;
/** Approximate flat land surface height used for anchor previews. */
export const CLIFFSIDE_LAND_HEIGHT = 0.14;
export const CLIFFSIDE_WATER_HEIGHT = -0.05;

const HALF_OFFSET = (CLIFFSIDE_HARBOR_SIZE - 1) / 2;

export interface CliffsideGridPoint {
  x: number;
  z: number;
}

export interface CliffsideGardenPlotSpec extends CliffsideGridPoint {
  id: string;
  label: string;
}

export interface CliffsideRopeBridgeSpec {
  id: string;
  kind: "rope";
  cells: CliffsideGridPoint[];
  from: CliffsideGridPoint;
  to: CliffsideGridPoint;
  height: number;
  label: string;
}

export type CliffFacing = "north" | "east" | "south" | "west";

export const CLIFF_FACINGS: readonly CliffFacing[] = [
  "north",
  "east",
  "south",
  "west",
];

export const CLIFF_FACING_DIRECTIONS: Record<
  CliffFacing,
  { dx: number; dz: number }
> = {
  north: { dx: 0, dz: -1 },
  east: { dx: 1, dz: 0 },
  south: { dx: 0, dz: 1 },
  west: { dx: -1, dz: 0 },
};

/**
 * One cliff-stair flight occupies a single lowland square beside exactly one
 * cliff face. The authored starter flights are complete baseline stairs.
 */
export interface CliffsideStairSpec {
  id: string;
  cell: CliffsideGridPoint;
  facing: CliffFacing;
  width: number;
  steps: number;
  label: string;
}

export interface CliffsideWaterfallSpec {
  id: string;
  x: number;
  z: number;
  width: number;
  height: number;
  /** Direction the water pours toward in radians (0 = +X, PI/2 = +Z). */
  facing: number;
  label: string;
}

export interface CliffsideSurfZone {
  id: string;
  x: number;
  z: number;
  radius: number;
  strength: number;
  label: string;
}

export interface CliffsideCliffFace {
  id: string;
  x: number;
  z: number;
  /** Side of the cell the rock face drops away toward. */
  direction: "north" | "south" | "east" | "west";
  width: number;
  height: number;
  label: string;
}

export interface CliffsideTerraceSpec {
  id: string;
  label: string;
  elevation: number;
  cells: CliffsideGridPoint[];
}

export interface CliffsideAnchorBase extends CliffsideGridPoint {
  id: string;
  label: string;
  elevation: number;
  facing: number;
  worldX: number;
  worldY: number;
  worldZ: number;
}

export interface CliffsideGardenAnchor extends CliffsideAnchorBase {
  id: "garden";
  plots: CliffsideGardenPlotSpec[];
  stand: CliffsideGridPoint;
}

export interface CliffsideBridgeAnchor extends CliffsideAnchorBase {
  id: "bridge";
  from: CliffsideGridPoint;
  to: CliffsideGridPoint;
  cells: CliffsideGridPoint[];
  height: number;
}

export interface CliffsideDeliveryAnchor extends CliffsideAnchorBase {
  id: "delivery";
  doorstep: CliffsideGridPoint;
  buildingKind: "tower";
}

export interface CliffsideDockAnchor extends CliffsideAnchorBase {
  id: "dock";
  cells: CliffsideGridPoint[];
  water: CliffsideGridPoint;
}

export interface CliffsideCraneAnchor extends CliffsideAnchorBase {
  id: "crane";
  dock: CliffsideGridPoint;
  boomLength: number;
}

export interface CliffsideMillAnchor extends CliffsideAnchorBase {
  id: "mill";
  waterCell: CliffsideGridPoint;
  wheelSide: -1 | 1;
}

export interface CliffsideHarborAnchors {
  garden: CliffsideGardenAnchor;
  bridge: CliffsideBridgeAnchor;
  delivery: CliffsideDeliveryAnchor;
  dock: CliffsideDockAnchor;
  crane: CliffsideCraneAnchor;
  mill: CliffsideMillAnchor;
}

/**
 * 24x24 authored terrain rows indexed by row `z` then column `x`.
 * `w` = water, `b` = bank, `m` = meadow, `h` = hill shelf.
 */
export const CLIFFSIDE_TERRAIN_ROWS: readonly string[] = [
  "wwwwwwwwwwwwwwwwwwwwwwww",
  "wwwwwwwwwwwwwwwwwwwwwwww",
  "wwwwwbmmhhmhhhhhhmmmbwww",
  "wwwwbmmhhhmhhhhhhhmmmbww",
  "wwwbmmmmhhmhhhhhhhhmmbww",
  "wwwbhhmmhhmmmmmhhhhhhmbw",
  "wwwbhhhmmmwmmmmmmhhhhhbw",
  "wwwbhhmmmmwmmmmmmmhhhhbw",
  "wwbhhhmmhhwhhmmmmmmhhhbw",
  "wwbhhhmmhhwhhmmmmmhhhwww",
  "wwbhhmmmmmwmmmmmmhhhwwww",
  "wwbhhmmmmmwmmmmmhhhhwwww",
  "wwbhmmmmmmwmmmmmhhhwwwww",
  "wwbhmmmmmmwmmmmmmmbwwwww",
  "wwbhmmmmmmwmmmmmmbwwwwww",
  "wwbhmmmmmmwmmmmmmbwwwwww",
  "wwwbmmmmmmwmmmmmbwwwwwww",
  "wwwbmmmmmmwmmmmmbwwwwwww",
  "wwwwbmmmmmwmmmmbwwwwwwww",
  "wwwwwbmmmmwmmmbwwwwwwwww",
  "wwwwwwwwwwwwwwwwwwwwwwww",
  "wwwwwwwwwwwwwwwwwwwwwwww",
  "wwwwwwwwwwwwwwwwwwwwwwww",
  "wwwwwwwwwwwwwwwwwwwwwwww",
];

/**
 * Authored block stacks: `[x, z, height]`. Each water cell with height 1
 * becomes a bridge; land stacks resolve through the regular building rules.
 */
export const CLIFFSIDE_HARBOR_BUILDINGS: ReadonlyArray<
  readonly [number, number, number]
> = [
  // Upper windmill plateau.
  [12, 3, 2], // hilltop windmill
  [8, 4, 1], // upper cottage
  [15, 4, 1], // upper cottage
  [18, 4, 1], // lookout cottage
  [13, 5, 1], // plateau cottage
  [6, 5, 2], // tower -> chapel beside the hill cottage
  [6, 6, 1], // hill cottage
  [3, 6, 3], // west cliff lighthouse
  // Mid terraces.
  [20, 8, 2], // east cliff windmill
  [11, 10, 1], // mill house beside the waterfall channel
  [7, 11, 1], // west terrace cottage
  [14, 11, 1], // east terrace cottage
  // Harbor terrace + storehouse.
  [13, 14, 2], // storehouse tower (delivery anchor)
  [14, 16, 1], // harbor cottage
  [12, 18, 1], // quay cottage
  [5, 17, 1], // garden cottage
  // Fishing docks on the water beside the cove bank.
  [18, 14, 1],
  [17, 17, 1],
  // Rope bridge spans across the sea gorge.
  [10, 15, 1],
  [10, 6, 1],
];

export const CLIFFSIDE_HARBOR_TREES: readonly CliffsideGridPoint[] = [
  { x: 7, z: 2 },
  { x: 17, z: 2 },
  { x: 19, z: 4 },
  { x: 7, z: 8 },
  { x: 16, z: 9 },
  { x: 5, z: 12 },
  { x: 8, z: 13 },
  { x: 14, z: 12 },
  { x: 9, z: 18 },
  { x: 16, z: 10 },
  { x: 4, z: 15 },
  { x: 18, z: 6 },
  { x: 6, z: 10 },
  { x: 12, z: 15 },
];

export const CLIFFSIDE_GARDEN_PLOTS: readonly CliffsideGardenPlotSpec[] = [
  { id: "garden-plot-1", label: "Cabbage bed", x: 6, z: 16 },
  { id: "garden-plot-2", label: "Carrot bed", x: 7, z: 16 },
  { id: "garden-plot-3", label: "Herb bed", x: 8, z: 16 },
];

export const CLIFFSIDE_ROPE_BRIDGES: readonly CliffsideRopeBridgeSpec[] = [
  {
    id: "harbor-rope-bridge",
    kind: "rope",
    cells: [{ x: 10, z: 15 }],
    from: { x: 9, z: 15 },
    to: { x: 11, z: 15 },
    height: 1,
    label: "Garden-to-harbor rope bridge",
  },
  {
    id: "upper-rope-bridge",
    kind: "rope",
    cells: [{ x: 10, z: 6 }],
    from: { x: 9, z: 6 },
    to: { x: 11, z: 6 },
    height: 1,
    label: "Upper terrace rope bridge",
  },
];

export const CLIFFSIDE_STAIRS: readonly CliffsideStairSpec[] = [
  {
    id: "harbor-stairs",
    cell: { x: 15, z: 12 },
    facing: "east",
    width: 0.86,
    steps: 6,
    label: "Harbor cliff stairs",
  },
  {
    id: "west-stairs",
    cell: { x: 5, z: 11 },
    facing: "west",
    width: 0.82,
    steps: 5,
    label: "Garden shelf stairs",
  },
  {
    id: "upper-stairs",
    cell: { x: 17, z: 9 },
    facing: "east",
    width: 0.78,
    steps: 5,
    label: "Windmill lookout stairs",
  },
  {
    id: "north-east-stairs",
    cell: { x: 18, z: 3 },
    facing: "west",
    width: 0.78,
    steps: 5,
    label: "North east bluff stairs",
  },
  {
    id: "north-garden-stairs",
    cell: { x: 10, z: 5 },
    facing: "west",
    width: 0.78,
    steps: 5,
    label: "North garden shelf stairs",
  },
  {
    id: "north-plateau-stairs",
    cell: { x: 11, z: 5 },
    facing: "north",
    width: 0.78,
    steps: 5,
    label: "North plateau stairs",
  },
  {
    id: "upper-shelf-stairs",
    cell: { x: 6, z: 3 },
    facing: "east",
    width: 0.78,
    steps: 5,
    label: "Upper cottage shelf stairs",
  },
  {
    id: "west-shore-stairs",
    cell: { x: 2, z: 11 },
    facing: "east",
    width: 0.78,
    steps: 5,
    label: "West shore cliff stairs",
  },
];

export const CLIFFSIDE_WATERFALLS: readonly CliffsideWaterfallSpec[] = [
  {
    id: "gorge-waterfall",
    x: 10,
    z: 10,
    width: 1.18,
    height: 2.35,
    facing: Math.PI / 2,
    label: "Gorge waterfall",
  },
];

export const CLIFFSIDE_SURF_ZONES: readonly CliffsideSurfZone[] = [
  { id: "surf-waterfall-pool", x: 10, z: 11, radius: 1.35, strength: 1.25, label: "Waterfall pool" },
  { id: "surf-west-cliffs", x: 2, z: 11, radius: 1.6, strength: 1.1, label: "West cliff surf" },
  { id: "surf-south-cove", x: 12, z: 20, radius: 2.2, strength: 1.15, label: "South cove surf" },
  { id: "surf-harbor-mouth", x: 19, z: 15, radius: 1.8, strength: 1.2, label: "Harbor mouth surf" },
  { id: "surf-north-shoal", x: 5, z: 2, radius: 1.4, strength: 0.95, label: "North shoal surf" },
  { id: "surf-east-cliffs", x: 21, z: 9, radius: 1.5, strength: 1.05, label: "East cliff surf" },
];

export const CLIFFSIDE_CLIFF_FACES: readonly CliffsideCliffFace[] = [
  { id: "cliff-west-shelf", x: 4, z: 9, direction: "west", width: 3.2, height: 2.1, label: "West garden cliff" },
  { id: "cliff-gorge-west", x: 9, z: 9, direction: "east", width: 1.9, height: 2.25, label: "Waterfall west crag" },
  { id: "cliff-gorge-east", x: 11, z: 9, direction: "west", width: 1.9, height: 2.25, label: "Waterfall east crag" },
  { id: "cliff-east-shelf", x: 19, z: 10, direction: "east", width: 3.1, height: 2.05, label: "East windmill cliff" },
  { id: "cliff-north-headland", x: 13, z: 2, direction: "north", width: 4.6, height: 1.9, label: "North headland" },
  { id: "cliff-south-bluff", x: 3, z: 14, direction: "west", width: 1.6, height: 1.75, label: "South bluff" },
];

/**
 * Authored entry cells that resolution should always treat as garden beds
 * (when they are still empty meadow/bank cells).
 */
export function getCliffsideGardenCells(): readonly CliffsideGridPoint[] {
  return CLIFFSIDE_GARDEN_PLOTS.map((plot) => ({ x: plot.x, z: plot.z }));
}

const ROPE_BRIDGE_CELL_KEYS: ReadonlySet<string> = new Set(
  CLIFFSIDE_ROPE_BRIDGES.flatMap((bridge) =>
    bridge.cells.map((cell) => `${cell.x},${cell.z}`)
  )
);

export function isCliffsideRopeBridgeCell(x: number, z: number): boolean {
  return ROPE_BRIDGE_CELL_KEYS.has(`${x},${z}`);
}

export function getCliffsideRopeBridge(x: number, z: number): CliffsideRopeBridgeSpec | null {
  for (const bridge of CLIFFSIDE_ROPE_BRIDGES) {
    if (bridge.cells.some((cell) => cell.x === x && cell.z === z)) return bridge;
  }
  return null;
}

export function createCliffsideHeightEntries(): Array<[string, number]> {
  return CLIFFSIDE_HARBOR_BUILDINGS.map(([x, z, height]) => [
    `${x},${z}`,
    height,
  ]);
}

export function createCliffsideTreeKeys(): string[] {
  return CLIFFSIDE_HARBOR_TREES.map((tree) => `${tree.x},${tree.z}`);
}

export function createCliffsideStairEntries(): Array<[string, CliffFacing]> {
  return CLIFFSIDE_STAIRS.map((stair) => [
    `${stair.cell.x},${stair.cell.z}`,
    stair.facing,
  ]);
}

type CliffsideTerrainKind = "water" | "bank" | "meadow" | "hill" | "cliff";

function terrainKindForChar(char: string): CliffsideTerrainKind {
  if (char === "w") return "water";
  if (char === "b") return "bank";
  if (char === "h") return "cliff";
  return "meadow";
}

/** Fresh mutable terrain grid derived from the authored rows. */
export function createCliffsideTerrain(): Array<
  Array<{ kind: CliffsideTerrainKind; elevation: number }>
> {
  return CLIFFSIDE_TERRAIN_ROWS.map((row) =>
    row.split("").map((char) => {
      const kind = terrainKindForChar(char);
      return {
        kind,
        elevation: kind === "hill" || kind === "cliff" ? 1 : 0,
      };
    })
  );
}

function terrainKindAt(x: number, z: number): CliffsideTerrainKind {
  const row = CLIFFSIDE_TERRAIN_ROWS[z];
  const char = row?.[x] ?? "w";
  return terrainKindForChar(char);
}

function approximateWorldY(x: number, z: number): number {
  const kind = terrainKindAt(x, z);
  if (kind === "water") return CLIFFSIDE_WATER_HEIGHT;
  if (kind === "cliff") return CLIFFSIDE_HILL_HEIGHT;
  return CLIFFSIDE_LAND_HEIGHT;
}

function makeAnchor<T extends string>(
  id: T,
  label: string,
  x: number,
  z: number,
  facing: number,
  extra: Record<string, unknown> = {}
): CliffsideAnchorBase & { id: T } {
  return {
    id,
    label,
    x,
    z,
    elevation:
      terrainKindAt(x, z) === "hill" || terrainKindAt(x, z) === "cliff"
        ? 1
        : 0,
    facing,
    worldX: x - HALF_OFFSET,
    worldY: approximateWorldY(x, z),
    worldZ: z - HALF_OFFSET,
    ...extra,
  } as CliffsideAnchorBase & { id: T };
}

/**
 * Shared anchors consumed by subsequent garden, bridge/delivery, dock, crane
 * and mill layers. Cells are grid coordinates; world fields use the same
 * centered 24x24 / 1m tile mapping as `gridToWorld` in `buildings.ts`.
 */
export function createCliffsideAnchors(): CliffsideHarborAnchors {
  const garden = makeAnchor(
    "garden",
    "Cliffside garden terrace",
    7,
    16,
    Math.PI,
    {
      plots: CLIFFSIDE_GARDEN_PLOTS.map((plot) => ({ ...plot })),
      stand: { x: 7, z: 15 },
    }
  ) as CliffsideGardenAnchor;

  const mainBridge = CLIFFSIDE_ROPE_BRIDGES[0]!;
  const bridge = makeAnchor(
    "bridge",
    mainBridge.label,
    10,
    15,
    0,
    {
      from: { ...mainBridge.from },
      to: { ...mainBridge.to },
      cells: mainBridge.cells.map((cell) => ({ ...cell })),
      height: mainBridge.height,
    }
  ) as CliffsideBridgeAnchor;

  const delivery = makeAnchor(
    "delivery",
    "Harbor storehouse",
    13,
    14,
    0,
    {
      doorstep: { x: 13, z: 15 },
      buildingKind: "tower",
    }
  ) as CliffsideDeliveryAnchor;

  const dock = makeAnchor("dock", "Fishing docks", 18, 14, 0, {
    cells: [
      { x: 18, z: 14 },
      { x: 17, z: 17 },
    ],
    water: { x: 19, z: 14 },
  }) as CliffsideDockAnchor;

  const crane = makeAnchor("crane", "Quay crane", 15, 17, 0, {
    dock: { x: 17, z: 17 },
    boomLength: 1.45,
  }) as CliffsideCraneAnchor;

  const mill = makeAnchor("mill", "Gorge watermill", 11, 10, Math.PI, {
    waterCell: { x: 10, z: 10 },
    wheelSide: -1,
  }) as CliffsideMillAnchor;

  return { garden, bridge, delivery, dock, crane, mill };
}

export const CLIFFSIDE_HARBOR_ANCHORS: CliffsideHarborAnchors =
  createCliffsideAnchors();

export function createCliffsideHarborAnchors(): CliffsideHarborAnchors {
  return createCliffsideAnchors();
}

export const CLIFFSIDE_GARDEN_ANCHOR = CLIFFSIDE_HARBOR_ANCHORS.garden;
export const CLIFFSIDE_BRIDGE_ANCHOR = CLIFFSIDE_HARBOR_ANCHORS.bridge;
export const CLIFFSIDE_DELIVERY_ANCHOR = CLIFFSIDE_HARBOR_ANCHORS.delivery;
export const CLIFFSIDE_DOCK_ANCHOR = CLIFFSIDE_HARBOR_ANCHORS.dock;
export const CLIFFSIDE_CRANE_ANCHOR = CLIFFSIDE_HARBOR_ANCHORS.crane;
export const CLIFFSIDE_MILL_ANCHOR = CLIFFSIDE_HARBOR_ANCHORS.mill;

export interface CliffsideHarborPreset {
  id: CliffsidePresetId;
  label: string;
  size: number;
  hillHeight: number;
  terrainRows: readonly string[];
  buildings: ReadonlyArray<readonly [number, number, number]>;
  trees: readonly CliffsideGridPoint[];
  gardens: readonly CliffsideGardenPlotSpec[];
  ropeBridges: readonly CliffsideRopeBridgeSpec[];
  stairs: readonly CliffsideStairSpec[];
  waterfalls: readonly CliffsideWaterfallSpec[];
  surfZones: readonly CliffsideSurfZone[];
  cliffs: readonly CliffsideCliffFace[];
  anchors: CliffsideHarborAnchors;
}

export const CLIFFSIDE_HARBOR_PRESET: CliffsideHarborPreset = {
  id: CLIFFSIDE_PRESET_ID,
  label: "Cliffside Harbor",
  size: CLIFFSIDE_HARBOR_SIZE,
  hillHeight: CLIFFSIDE_HILL_HEIGHT,
  terrainRows: CLIFFSIDE_TERRAIN_ROWS,
  buildings: CLIFFSIDE_HARBOR_BUILDINGS,
  trees: CLIFFSIDE_HARBOR_TREES,
  gardens: CLIFFSIDE_GARDEN_PLOTS,
  ropeBridges: CLIFFSIDE_ROPE_BRIDGES,
  stairs: CLIFFSIDE_STAIRS,
  waterfalls: CLIFFSIDE_WATERFALLS,
  surfZones: CLIFFSIDE_SURF_ZONES,
  cliffs: CLIFFSIDE_CLIFF_FACES,
  anchors: CLIFFSIDE_HARBOR_ANCHORS,
};

export function getCliffsideHarborPreset(): CliffsideHarborPreset {
  return CLIFFSIDE_HARBOR_PRESET;
}

export const CLIFFSIDE_PRESET = CLIFFSIDE_HARBOR_PRESET;
export const CLIFFSIDE_HARBOR_TERRAIN_ROWS = CLIFFSIDE_TERRAIN_ROWS;
export const CLIFFSIDE_HARBOR_GARDENS = CLIFFSIDE_GARDEN_PLOTS;

export function createCliffsideHarborPreset(): CliffsideHarborPreset {
  return {
    ...CLIFFSIDE_HARBOR_PRESET,
    terrainRows: [...CLIFFSIDE_TERRAIN_ROWS],
    buildings: CLIFFSIDE_HARBOR_BUILDINGS.map((entry) => [...entry] as const),
    trees: CLIFFSIDE_HARBOR_TREES.map((tree) => ({ ...tree })),
    gardens: CLIFFSIDE_GARDEN_PLOTS.map((plot) => ({ ...plot })),
    ropeBridges: CLIFFSIDE_ROPE_BRIDGES.map((bridge) => ({
      ...bridge,
      cells: bridge.cells.map((cell) => ({ ...cell })),
      from: { ...bridge.from },
      to: { ...bridge.to },
    })),
    stairs: CLIFFSIDE_STAIRS.map((stair) => ({
      ...stair,
      cell: { ...stair.cell },
    })),
    waterfalls: CLIFFSIDE_WATERFALLS.map((fall) => ({ ...fall })),
    surfZones: CLIFFSIDE_SURF_ZONES.map((zone) => ({ ...zone })),
    cliffs: CLIFFSIDE_CLIFF_FACES.map((face) => ({ ...face })),
    anchors: createCliffsideAnchors(),
  };
}

/**
 * Authored-baseline compatibility helper keeping automatic infill off the
 * authored Cliffside Harbor garden, delivery lane and quay work area.
 * Prefer `resolveProtectedWorkCells(world, plan)` from `workSiteLayout.ts` for
 * work-site protection derived from the current place on any island.
 * Explicit player edits still go through the normal world tools.
 */
export function isCliffsideWorkCell(x: number, z: number): boolean {
  const { garden, bridge, delivery, dock, crane } = CLIFFSIDE_HARBOR_ANCHORS;
  return (z === bridge.z && x >= garden.stand.x - 1 && x <= delivery.doorstep.x) ||
    (z === garden.z && garden.plots.some(plot => plot.x === x)) ||
    (x >= delivery.doorstep.x && x <= dock.x && z >= dock.z && z <= crane.z);
}
