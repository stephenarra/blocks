import {
  addPentimentoStain,
  clearPentimentoStainsAt,
  createFoundingPentimentoStains,
} from "./pentimento";
import {
  VILLAGE_GRID_SIZE,
  VILLAGE_SCHEMA_VERSION,
  createDefaultWaterTile,
  elevationToWorldY,
  getBuildingAt,
  getTileAt,
  isInVillageBounds,
  tileKey,
  type GridCoord,
  type VillageBuilding,
  type VillageBuildingKind,
  type VillageColorId,
  type VillageCommand,
  type VillageFoliage,
  type VillagePresetId,
  type VillageRoofStyle,
  type VillageTerrain,
  type VillageTile,
  type VillageWorld,
} from "./schema";

/**
 * Hand-authored Cozy Village rules.
 *
 * Starters are tiny dioramas on the 20×20 grid: meadow islands, creeks that
 * become bridges where a path crosses them, and garden walls that become
 * archway gates where a path crosses them. Commands are pure — the input
 * world is never mutated.
 */

export const VILLAGE_PATH_BITS = {
  N: 1,
  E: 2,
  S: 4,
  W: 8,
  NE: 16,
  SE: 32,
  SW: 64,
  NW: 128,
} as const;

export const VILLAGE_CARDINAL_BITS = {
  N: 1,
  E: 2,
  S: 4,
  W: 8,
} as const;

export interface VillageBridgeFeature {
  gx: number;
  gz: number;
  orientation: "ns" | "ew";
  deckY: number;
}

export interface VillageGateFeature {
  gx: number;
  gz: number;
  elevation: 0 | 1 | 2 | 3;
  orientation: "ns" | "ew";
}

export interface VillageCliffFeature {
  gx: number;
  gz: number;
  dir: "n" | "e" | "s" | "w";
  fromElevation: number;
  toElevation: number;
}

export interface VillageShorelineFeature {
  gx: number;
  gz: number;
  waterMask: number;
}

export interface VillageLanternFeature {
  gx: number;
  gz: number;
  y: number;
  source: "bridge" | "gate" | "plaza";
}

export interface DerivedVillageFeatures {
  bridges: VillageBridgeFeature[];
  gates: VillageGateFeature[];
  pathMasks: Record<string, number>;
  wallMasks: Record<string, number>;
  cliffs: VillageCliffFeature[];
  shorelines: VillageShorelineFeature[];
  lanterns: VillageLanternFeature[];
}

type LandElevation = 1 | 2 | 3;
type GridElevation = 0 | 1 | 2 | 3;

interface Cardinal {
  dir: "n" | "e" | "s" | "w";
  dx: number;
  dz: number;
  bit: number;
}

const CARDINALS: readonly Cardinal[] = [
  { dir: "n", dx: 0, dz: -1, bit: VILLAGE_CARDINAL_BITS.N },
  { dir: "e", dx: 1, dz: 0, bit: VILLAGE_CARDINAL_BITS.E },
  { dir: "s", dx: 0, dz: 1, bit: VILLAGE_CARDINAL_BITS.S },
  { dir: "w", dx: -1, dz: 0, bit: VILLAGE_CARDINAL_BITS.W },
];

const PATH_DIAGONALS: readonly { dx: number; dz: number; bit: number }[] = [
  { dx: 1, dz: -1, bit: VILLAGE_PATH_BITS.NE },
  { dx: 1, dz: 1, bit: VILLAGE_PATH_BITS.SE },
  { dx: -1, dz: 1, bit: VILLAGE_PATH_BITS.SW },
  { dx: -1, dz: -1, bit: VILLAGE_PATH_BITS.NW },
];

const DIR_SORT = { n: 0, e: 1, s: 2, w: 3 } as const;

const LANTERN_RANK: Record<VillageLanternFeature["source"], number> = {
  bridge: 0,
  gate: 1,
  plaza: 2,
};

const defaultRoof = (kind: VillageBuildingKind): VillageRoofStyle => {
  if (kind === "tower" || kind === "mill") return "cone";
  if (kind === "market") return "hip";
  return "gable";
};

const clampLandElevation = (
  elevation: GridElevation | undefined,
  fallback: LandElevation
): LandElevation => {
  if (elevation === undefined) return fallback;
  if (elevation <= 1) return 1;
  if (elevation >= 3) return 3;
  return 2;
};

const distance2 = (gx: number, gz: number, cx: number, cz: number): number => {
  const dx = gx - cx;
  const dz = gz - cz;
  return dx * dx + dz * dz;
};

const inDisk = (
  gx: number,
  gz: number,
  cx: number,
  cz: number,
  radius: number
): boolean => distance2(gx, gz, cx, cz) <= radius * radius;

const cloneTile = (tile: VillageTile): VillageTile => ({
  terrain: tile.terrain,
  elevation: tile.elevation,
  hasPath: tile.hasPath,
  hasWall: tile.hasWall,
  foliage: tile.foliage,
});

const cloneBuilding = (building: VillageBuilding): VillageBuilding => ({
  id: building.id,
  gx: building.gx,
  gz: building.gz,
  kind: building.kind,
  color: building.color,
  floors: building.floors,
  roofStyle: building.roofStyle,
  rotation: building.rotation,
});

const cloneWorld = (world: VillageWorld): VillageWorld => {
  const tiles: Record<string, VillageTile> = {};
  for (const [key, tile] of Object.entries(world.tiles)) {
    tiles[key] = cloneTile(tile);
  }
  const buildings: Record<string, VillageBuilding> = {};
  for (const [id, building] of Object.entries(world.buildings)) {
    buildings[id] = cloneBuilding(building);
  }
  return {
    ...(world.timberSites?.length ? { timberSites: world.timberSites.map(site => ({ ...site })) } : {}),
    ...(world.pentimentoStains?.length
      ? { pentimentoStains: world.pentimentoStains.map((stain) => ({ ...stain })) }
      : {}),
    ...(world.storybookEntries?.length
      ? {
          storybookEntries: world.storybookEntries.map((entry) => ({
            ...entry,
            lines: [entry.lines[0], entry.lines[1]] as [string, string],
          })),
        }
      : {}),
    version: world.version,
    width: world.width,
    height: world.height,
    seed: world.seed,
    timeOfDay: world.timeOfDay,
    mode: world.mode,
    tiles,
    buildings,
  };
};

const createEmptyVillage = (seed: number): VillageWorld => {
  const tiles: Record<string, VillageTile> = {};
  for (let gz = 0; gz < VILLAGE_GRID_SIZE; gz += 1) {
    for (let gx = 0; gx < VILLAGE_GRID_SIZE; gx += 1) {
      tiles[tileKey(gx, gz)] = createDefaultWaterTile();
    }
  }
  return {
    version: VILLAGE_SCHEMA_VERSION,
    width: VILLAGE_GRID_SIZE,
    height: VILLAGE_GRID_SIZE,
    seed,
    timeOfDay: "day",
    mode: "sandbox",
    tiles,
    buildings: {},
  };
};

const writeTile = (
  world: VillageWorld,
  gx: number,
  gz: number,
  tile: VillageTile
) => {
  world.tiles[tileKey(gx, gz)] = tile;
};

const setWater = (world: VillageWorld, gx: number, gz: number) => {
  writeTile(world, gx, gz, createDefaultWaterTile());
};

const setLand = (
  world: VillageWorld,
  gx: number,
  gz: number,
  terrain: Exclude<VillageTerrain, "water">,
  elevation: LandElevation
) => {
  writeTile(world, gx, gz, {
    terrain,
    elevation,
    hasPath: false,
    hasWall: false,
    foliage: "none",
  });
};

const markPath = (world: VillageWorld, gx: number, gz: number) => {
  const tile = world.tiles[tileKey(gx, gz)] ?? createDefaultWaterTile();
  writeTile(world, gx, gz, { ...tile, hasPath: true, foliage: "none" });
};

const markWall = (world: VillageWorld, gx: number, gz: number) => {
  const tile = world.tiles[tileKey(gx, gz)];
  if (!tile || tile.terrain === "water") {
    throw new Error(`Starter wall left the meadow at ${gx},${gz}`);
  }
  tile.hasWall = true;
  tile.foliage = "none";
};

interface StarterBuilding {
  id: string;
  gx: number;
  gz: number;
  kind: VillageBuildingKind;
  color: VillageColorId;
  floors?: 1 | 2 | 3;
  rotation?: 0 | 1 | 2 | 3;
}

const addStarterBuilding = (world: VillageWorld, spec: StarterBuilding) => {
  const tile = world.tiles[tileKey(spec.gx, spec.gz)];
  if (!tile || tile.terrain === "water") {
    throw new Error(`Starter building ${spec.id} sits in the water`);
  }
  tile.foliage = "none";
  tile.hasWall = false;
  world.buildings[spec.id] = {
    id: spec.id,
    gx: spec.gx,
    gz: spec.gz,
    kind: spec.kind,
    color: spec.color,
    floors: spec.floors ?? 1,
    roofStyle: defaultRoof(spec.kind),
    rotation: spec.rotation ?? 0,
  };
};

const plant = (
  world: VillageWorld,
  gx: number,
  gz: number,
  foliage: Exclude<VillageFoliage, "none">
) => {
  const tile = world.tiles[tileKey(gx, gz)];
  if (!tile || tile.terrain === "water" || tile.hasPath || tile.hasWall) return;
  if (getBuildingAt(world, gx, gz)) return;
  tile.foliage = foliage;
};

const plantAll = (
  world: VillageWorld,
  foliage: Exclude<VillageFoliage, "none">,
  cells: readonly (readonly [number, number])[]
) => {
  for (const [gx, gz] of cells) plant(world, gx, gz, foliage);
};

const stampPaths = (
  world: VillageWorld,
  cells: readonly (readonly [number, number])[]
) => {
  for (const [gx, gz] of cells) markPath(world, gx, gz);
};

const stampWalls = (
  world: VillageWorld,
  cells: readonly (readonly [number, number])[]
) => {
  for (const [gx, gz] of cells) markWall(world, gx, gz);
};

/**
 * Rounded meadow, a creek that splits the green in two, cottages to the west,
 * market and mill to the east, one stone bridge, and a garden wall with an arch.
 */
const buildMeadowIsland = (world: VillageWorld) => {
  const creek = new Set(
    (
      [
        [10, 2],
        [10, 3],
        [10, 4],
        [10, 5],
        [10, 6],
        [11, 6],
        [11, 7],
        [10, 7],
        [10, 8],
        [9, 8],
        [9, 9],
        [9, 10],
        [8, 10],
        [8, 11],
        [8, 12],
        [9, 12],
        [9, 13],
        [10, 13],
        [10, 14],
        [10, 15],
        [10, 16],
        [10, 17],
      ] as const
    ).map(([gx, gz]) => tileKey(gx, gz))
  );

  for (let gz = 0; gz < VILLAGE_GRID_SIZE; gz += 1) {
    for (let gx = 0; gx < VILLAGE_GRID_SIZE; gx += 1) {
      if (!inDisk(gx, gz, 9.5, 9.5, 7.5) || creek.has(tileKey(gx, gz)))
        continue;
      if (inDisk(gx, gz, 5.5, 5.5, 2.4)) {
        setLand(world, gx, gz, "hill", 2);
      } else {
        setLand(world, gx, gz, "meadow", 1);
      }
    }
  }

  stampPaths(world, [
    [6, 11],
    [7, 11],
    [8, 11],
    [9, 11],
    [10, 11],
    [11, 11],
    [12, 11],
    [13, 11],
    [13, 10],
    [14, 11],
    [14, 12],
    [6, 12],
    [5, 12],
    [5, 13],
    [10, 12],
  ]);

  stampWalls(world, [
    [3, 13],
    [4, 13],
    [5, 13],
    [6, 13],
    [7, 13],
  ]);

  addStarterBuilding(world, {
    id: "cottage_west",
    gx: 5,
    gz: 11,
    kind: "cottage",
    color: "terracotta",
    rotation: 1,
  });
  addStarterBuilding(world, {
    id: "cottage_garden",
    gx: 5,
    gz: 14,
    kind: "cottage",
    color: "sage",
    rotation: 0,
  });
  addStarterBuilding(world, {
    id: "market_east",
    gx: 13,
    gz: 9,
    kind: "market",
    color: "terracotta",
    rotation: 2,
  });
  addStarterBuilding(world, {
    id: "mill_east",
    gx: 14,
    gz: 13,
    kind: "mill",
    color: "sage",
    floors: 2,
    rotation: 0,
  });

  plantAll(world, "trees", [
    [5, 5],
    [6, 5],
    [5, 6],
    [6, 6],
    [4, 6],
    [7, 6],
    [4, 9],
    [3, 11],
    [8, 16],
    [12, 15],
    [15, 14],
    [16, 9],
    [15, 5],
    [11, 4],
    [7, 3],
  ]);
  plantAll(world, "flowers", [
    [4, 11],
    [6, 10],
    [4, 12],
    [7, 12],
    [6, 14],
    [12, 9],
    [15, 12],
    [11, 12],
    [11, 8],
    [8, 9],
    [14, 10],
  ]);
};

/** A single connected lane through the orchard, over the brook and up to the mill. */
const buildWillowBend = (world: VillageWorld) => {
  const brook = [10,10,11,11,10,9,9,10,10,9,9,9,8,7,7,8,8,7,7,7];
  for(let gz=0;gz<world.height;gz++){
    for(let gx=0;gx<world.width;gx++){
      if(!inDisk(gx,gz,9.5,9.5,8.9) || gx===brook[gz]) continue;
      if(inDisk(gx,gz,14,4,2.5) || inDisk(gx,gz,5,4,1.6)){
        setLand(world,gx,gz,"hill",2);
      } else setLand(world,gx,gz,"meadow",1);
    }
  }
  stampPaths(world,[
    [3,7],[4,7],[4,8],[5,8],[5,9],[6,9],[6,10],[7,10],[8,10],[9,10],[10,10],[11,10],[12,10],[13,10],[13,9],[14,9],
    [13,8],[13,7],[13,6],[14,6],[14,5],
  ]);
  addStarterBuilding(world,{id:"willow_cottage",gx:5,gz:7,kind:"cottage",color:"terracotta"});
  addStarterBuilding(world,{id:"orchard_cottage",gx:3,gz:6,kind:"cottage",color:"sage",rotation:1});
  addStarterBuilding(world,{id:"orchard_market",gx:14,gz:8,kind:"market",color:"terracotta"});
  addStarterBuilding(world,{id:"hill_mill",gx:14,gz:4,kind:"mill",color:"sage",floors:2});
  plantAll(world,"trees",[[6,6],[2,10],[6,15],[16,14],[16,7],[12,7],[12,4],[15,5],[8,2],[4,4],[3,5]]);
  plantAll(world,"flowers",[[3,12],[5,10],[5,15],[7,8],[11,11],[12,15],[13,14],[15,9],[16,8],[14,7],[10,5],[7,4]]);
};

/** Two rivers pinch a market island. One bridge is in; the other bank is yours. */
const buildTwinRivers = (world: VillageWorld) => {
  for (let gz = 0; gz < VILLAGE_GRID_SIZE; gz += 1) {
    for (let gx = 0; gx < VILLAGE_GRID_SIZE; gx += 1) {
      setLand(world, gx, gz, "meadow", 1);
    }
  }

  for (let i = 0; i < VILLAGE_GRID_SIZE; i += 1) {
    setWater(world, i, 0);
    setWater(world, i, VILLAGE_GRID_SIZE - 1);
    setWater(world, 0, i);
    setWater(world, VILLAGE_GRID_SIZE - 1, i);
  }

  const rivers: readonly (readonly [number, number])[] = [
    [6, 0],
    [6, 1],
    [6, 2],
    [5, 2],
    [5, 3],
    [5, 4],
    [6, 4],
    [6, 5],
    [6, 6],
    [7, 6],
    [7, 7],
    [7, 8],
    [6, 8],
    [6, 9],
    [6, 10],
    [6, 11],
    [6, 12],
    [5, 12],
    [5, 13],
    [5, 14],
    [6, 14],
    [6, 15],
    [6, 16],
    [7, 16],
    [7, 17],
    [7, 18],
    [6, 18],
    [6, 19],
    [13, 0],
    [13, 1],
    [13, 2],
    [14, 2],
    [14, 3],
    [14, 4],
    [13, 4],
    [13, 5],
    [13, 6],
    [12, 6],
    [12, 7],
    [12, 8],
    [13, 8],
    [13, 9],
    [13, 10],
    [13, 11],
    [13, 12],
    [14, 12],
    [14, 13],
    [14, 14],
    [13, 14],
    [13, 15],
    [13, 16],
    [12, 16],
    [12, 17],
    [12, 18],
    [13, 18],
    [13, 19],
  ];
  for (const [gx, gz] of rivers) setWater(world, gx, gz);

  stampPaths(world, [
    [4, 10],
    [5, 10],
    [6, 10],
    [7, 10],
    [8, 10],
    [8, 9],
    [8, 11],
    [9, 10],
    [9, 11],
    [10, 11],
    [11, 11],
    [11, 10],
    [11, 9],
    [15, 10],
    [15, 11],
    [16, 11],
  ]);

  addStarterBuilding(world, {
    id: "cottage_west_bank",
    gx: 3,
    gz: 10,
    kind: "cottage",
    color: "terracotta",
    rotation: 1,
  });
  addStarterBuilding(world, {
    id: "cottage_east_bank",
    gx: 16,
    gz: 10,
    kind: "cottage",
    color: "sage",
    rotation: 3,
  });
  addStarterBuilding(world, {
    id: "market_hub",
    gx: 10,
    gz: 10,
    kind: "market",
    color: "terracotta",
    rotation: 3,
  });

  plantAll(world, "trees", [
    [2, 4],
    [2, 8],
    [2, 12],
    [2, 16],
    [3, 6],
    [4, 15],
    [17, 4],
    [17, 8],
    [17, 12],
    [17, 16],
    [18, 6],
    [18, 14],
    [8, 4],
    [12, 16],
  ]);
  plantAll(world, "flowers", [
    [3, 11],
    [8, 8],
    [10, 12],
    [12, 10],
    [16, 9],
    [9, 8],
    [11, 12],
  ]);
};

const isHarborWater = (gx: number, gz: number): boolean => {
  if (gx === 0 || gx === VILLAGE_GRID_SIZE - 1) return true;
  if (gz >= 17) return true;
  if (gz >= 12 && gx >= 6 && gx <= 13) return true;
  if (gz >= 10 && gz <= 11 && gx >= 8 && gx <= 11) return true;
  return false;
};

/** A south-facing cove, terraces stepping down to a quay, and a headland light. */
const buildHarborCove = (world: VillageWorld) => {
  for (let gz = 0; gz < VILLAGE_GRID_SIZE; gz += 1) {
    for (let gx = 0; gx < VILLAGE_GRID_SIZE; gx += 1) {
      if (isHarborWater(gx, gz)) continue;
      const headland = (gx <= 5 || gx >= 14) && gz >= 11 && gz <= 16;
      if (gz <= 3) {
        setLand(world, gx, gz, "hill", 3);
      } else if (gz <= 6 || headland) {
        setLand(world, gx, gz, "hill", 2);
      } else {
        setLand(world, gx, gz, "meadow", 1);
      }
    }
  }

  stampPaths(world, [
    [5, 6],
    [5, 7],
    [7, 8],
    [8, 8],
    [9, 8],
    [9, 7],
    [10, 8],
    [11, 8],
    [12, 8],
    [13, 8],
    [14, 7],
    [14, 6],
    [16, 13],
  ]);

  addStarterBuilding(world, {
    id: "cottage_high_harbor",
    gx: 5,
    gz: 5,
    kind: "cottage",
    color: "harbor",
    floors: 2,
    rotation: 2,
  });
  addStarterBuilding(world, {
    id: "cottage_high_ochre",
    gx: 14,
    gz: 5,
    kind: "cottage",
    color: "ochre",
    rotation: 2,
  });
  addStarterBuilding(world, {
    id: "cottage_shore",
    gx: 6,
    gz: 8,
    kind: "cottage",
    color: "harbor",
    rotation: 2,
  });
  addStarterBuilding(world, {
    id: "market_quay",
    gx: 9,
    gz: 9,
    kind: "market",
    color: "terracotta",
    rotation: 2,
  });
  addStarterBuilding(world, {
    id: "lighthouse",
    gx: 16,
    gz: 14,
    kind: "tower",
    color: "harbor",
    floors: 3,
    rotation: 2,
  });

  plantAll(world, "trees", [
    [3, 2],
    [6, 2],
    [8, 1],
    [12, 2],
    [16, 2],
    [17, 4],
    [2, 8],
    [3, 15],
    [17, 15],
    [15, 16],
    [4, 16],
  ]);
  plantAll(world, "flowers", [
    [4, 5],
    [6, 6],
    [8, 9],
    [10, 9],
    [13, 6],
    [15, 7],
    [7, 9],
    [12, 9],
  ]);
};

/** A terraced motte, an open curtain wall, a summit stone tower, valley cottages. */
const buildHilltopKeep = (world: VillageWorld) => {
  for (let gz = 0; gz < VILLAGE_GRID_SIZE; gz += 1) {
    for (let gx = 0; gx < VILLAGE_GRID_SIZE; gx += 1) {
      const d2 = distance2(gx, gz, 9.5, 9.5);
      if (d2 > 8.7 * 8.7) continue;
      if (d2 <= 2.4 * 2.4) {
        setLand(world, gx, gz, "hill", 3);
      } else if (d2 <= 5 * 5) {
        setLand(world, gx, gz, "hill", 2);
      } else {
        setLand(world, gx, gz, "meadow", 1);
      }
    }
  }

  const walls: (readonly [number, number])[] = [];
  for (let gx = 6; gx <= 12; gx += 1) {
    walls.push([gx, 6], [gx, 13]);
  }
  for (let gz = 7; gz <= 12; gz += 1) {
    walls.push([6, gz]);
  }
  stampWalls(world, walls);

  stampPaths(world, [
    [9, 16],
    [9, 15],
    [9, 14],
    [9, 13],
    [9, 12],
    [9, 11],
    [9, 10],
    [8, 11],
    [10, 11],
  ]);

  addStarterBuilding(world, {
    id: "watchtower",
    gx: 9,
    gz: 9,
    kind: "tower",
    color: "ochre",
    floors: 3,
    rotation: 0,
  });
  addStarterBuilding(world, {
    id: "market_bailey",
    gx: 11,
    gz: 10,
    kind: "market",
    color: "terracotta",
    rotation: 3,
  });
  addStarterBuilding(world, {
    id: "cottage_south",
    gx: 8,
    gz: 16,
    kind: "cottage",
    color: "terracotta",
    rotation: 0,
  });
  addStarterBuilding(world, {
    id: "cottage_west_valley",
    gx: 4,
    gz: 10,
    kind: "cottage",
    color: "sage",
    rotation: 1,
  });
  addStarterBuilding(world, {
    id: "cottage_east_valley",
    gx: 15,
    gz: 8,
    kind: "cottage",
    color: "harbor",
    rotation: 3,
  });

  plantAll(world, "trees", [
    [3, 8],
    [4, 14],
    [5, 16],
    [14, 15],
    [16, 11],
    [15, 5],
    [7, 8],
    [12, 11],
    [8, 4],
    [14, 6],
  ]);
  plantAll(world, "flowers", [
    [10, 9],
    [8, 10],
    [11, 11],
    [12, 8],
    [10, 8],
    [7, 10],
  ]);
};

const STARTER_BUILDERS: Record<VillagePresetId, (world: VillageWorld) => void> =
  {
    meadow_island: buildMeadowIsland,
    willow_bend: buildWillowBend,
    twin_rivers: buildTwinRivers,
    harbor_cove: buildHarborCove,
    hilltop_keep: buildHilltopKeep,
  };

/**
 * Founding meadow for local Play:
 * Same winding brook, east ridge, weeping willow, and blossom trees as Willow Bend,
 * anchored by a pre-placed Town Hall on the west meadow. Natural coastal bluffs
 * (`elevation: 2`) frame three lowland coves for lanes, cottages and a crossing.
 */
export const createFoundingVillage = (seed = 42): VillageWorld => {
  const world = createEmptyVillage(seed);
  const brook = [10, 10, 11, 11, 10, 9, 9, 10, 10, 9, 9, 9, 8, 7, 7, 8, 8, 7, 7, 7];
  for (let gz = 0; gz < world.height; gz++) {
    for (let gx = 0; gx < world.width; gx++) {
      if (!inDisk(gx, gz, 9.5, 9.5, 8.9) || gx === brook[gz]) continue;
      const onRim = !inDisk(gx, gz, 9.5, 9.5, 7.2);
      // Natural coastal bluffs shield the north/west/far-east rims, leaving
      // 3 clear lowland meadow coves: SW (gz >= 13, gx <= 6), SE (gz >= 13, gx >= 11),
      // and NE (gz 7..11, gx >= 15).
      const isWestBluff = onRim && gx <= 4 && gz <= 12;
      const isNorthBluff = onRim && gz <= 5;
      const isEastRidge = inDisk(gx, gz, 14, 4, 2.5);
      const isWestKnoll = inDisk(gx, gz, 5, 4, 1.6);
      if (isEastRidge || isWestKnoll || isWestBluff || isNorthBluff) {
        setLand(world, gx, gz, "hill", 2);
      } else {
        setLand(world, gx, gz, "meadow", 1);
      }
    }
  }
  // The southwest cove meets the hall through one meadow tile at (7, 11).
  // Cliffs and the brook hold every other tile on that row. A wall there
  // closes the night-1 approach. A wall anywhere else does not.
  for (const gx of [3, 4, 5, 6, 8]) {
    const tile = world.tiles[tileKey(gx, 11)];
    if (!tile || tile.terrain === "water") continue;
    setLand(world, gx, 11, "hill", 2);
  }
  stampPaths(world, [
    [5, 8],
    [6, 8],
    [6, 9],
    [7, 9],
  ]);
  addStarterBuilding(world, {
    id: "town_center",
    gx: 5,
    gz: 7,
    kind: "town_center",
    color: "terracotta",
    floors: 2,
  });
  plantAll(world, "trees", [
    [6, 6],
    [2, 10],
    [6, 15],
    [16, 14],
    [16, 7],
    [12, 7],
    [12, 4],
    [15, 5],
    [8, 2],
    [4, 4],
    [3, 5],
  ]);
  plantAll(world, "flowers", [
    [3, 12],
    [5, 10],
    [5, 15],
    [7, 8],
    [11, 11],
    [12, 15],
    [13, 14],
    [15, 9],
    [16, 8],
    [14, 7],
    [10, 5],
    [7, 4],
  ]);
  return {
    ...world,
    mode: "flow",
    // Day 1 begins in media res: the riverbank still remembers the shed
    // lost to the Washing, leaving Rook's far bank in sepia ink.
    pentimentoStains: createFoundingPentimentoStains(),
  };
};

/**
 * Computes a short, organic desire-path cobble lane connecting a newly placed
 * building (or bridgehead) to the nearest existing village road or Town Hall.
 * When a frontage cell is supplied, the lane leaves from the door side only.
 * Never carves through open water, occupied buildings, or un-gated walls.
 */
export const computeAutoRoadCells = (
  world: VillageWorld,
  origin: { gx: number; gz: number },
  maxSteps = 10,
  frontage?: GridCoord
): Array<{ gx: number; gz: number }> => {
  if (!isInVillageBounds(origin.gx, origin.gz, world.width, world.height)) {
    return [];
  }

  const buildingAtCell = new Set<string>();
  let anchor: VillageBuilding | null = null;
  for (const building of Object.values(world.buildings)) {
    buildingAtCell.add(tileKey(building.gx, building.gz));
    if (
      building.kind === "town_center" ||
      (!anchor && building.id === "hearth_cottage")
    ) {
      anchor = building;
    }
  }

  // An automatic access road must not clear a reserved tree or cross an unfinished site.
  for (const site of world.timberSites ?? []) {
    buildingAtCell.add(tileKey(site.gx, site.gz));
    if (site.source) buildingAtCell.add(tileKey(site.source.gx, site.source.gz));
  }
  const originKey = tileKey(origin.gx, origin.gz);
  const adjacentToAnchor = (cell: GridCoord): boolean =>
    anchor !== null &&
    Math.abs(cell.gx - anchor.gx) + Math.abs(cell.gz - anchor.gz) === 1;
  const passable = (cell: GridCoord): boolean => {
    if (!isInVillageBounds(cell.gx, cell.gz, world.width, world.height)) {
      return false;
    }
    const key = tileKey(cell.gx, cell.gz);
    if (key === originKey || buildingAtCell.has(key)) return false;
    const tile = getTileAt(world, cell.gx, cell.gz);
    if (tile.terrain === "water" && !tile.hasPath) return false;
    if (tile.hasWall && !tile.hasPath) return false;
    return true;
  };

  const seeds: GridCoord[] = [];
  if (frontage) {
    if (passable(frontage)) {
      if (
        getTileAt(world, frontage.gx, frontage.gz).hasPath ||
        adjacentToAnchor(frontage)
      ) {
        return [];
      }
      seeds.push(frontage);
    }
  }
  if (seeds.length === 0) {
    // Without a usable frontage, fall back to the nearest open side.
    for (const step of CARDINALS) {
      const nx = origin.gx + step.dx;
      const nz = origin.gz + step.dz;
      if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
      const neighbor = getTileAt(world, nx, nz);
      if (neighbor.hasPath) return [];
      if (adjacentToAnchor({ gx: nx, gz: nz })) return [];
      const cell = { gx: nx, gz: nz };
      if (passable(cell)) seeds.push(cell);
    }
  }
  if (seeds.length === 0) return [];

  const visited = new Set<string>([originKey]);
  const parent = new Map<string, string>();
  const queue: Array<{ gx: number; gz: number; dist: number }> = [];
  for (const seed of seeds) {
    const key = tileKey(seed.gx, seed.gz);
    if (visited.has(key)) continue;
    visited.add(key);
    parent.set(key, originKey);
    queue.push({ gx: seed.gx, gz: seed.gz, dist: 1 });
  }

  let goalKey: string | null = null;
  let head = 0;
  while (head < queue.length) {
    const current = queue[head]!;
    head += 1;
    const currentKey = tileKey(current.gx, current.gz);
    const currentTile = getTileAt(world, current.gx, current.gz);

    if (currentTile.hasPath || adjacentToAnchor(current)) {
      goalKey = currentKey;
      break;
    }
    if (current.dist >= maxSteps) continue;

    for (const step of CARDINALS) {
      const nx = current.gx + step.dx;
      const nz = current.gz + step.dz;
      if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
      const nKey = tileKey(nx, nz);
      if (visited.has(nKey)) continue;
      const cell = { gx: nx, gz: nz };
      if (!passable(cell)) continue;
      visited.add(nKey);
      parent.set(nKey, currentKey);
      queue.push({ gx: nx, gz: nz, dist: current.dist + 1 });
    }
  }

  if (!goalKey) return [];
  const cells: Array<{ gx: number; gz: number }> = [];
  let cursor: string | undefined = goalKey;
  while (cursor && cursor !== originKey) {
    const parsed = cursor.split(",");
    const gx = Number(parsed[0]);
    const gz = Number(parsed[1]);
    if (Number.isInteger(gx) && Number.isInteger(gz)) {
      const tile = getTileAt(world, gx, gz);
      if (!tile.hasPath && !buildingAtCell.has(cursor)) {
        cells.push({ gx, gz });
      }
    }
    cursor = parent.get(cursor);
  }
  cells.reverse();
  return cells;
};

export const createStarterVillage = (
  preset: VillagePresetId = "meadow_island",
  seed = 42
): VillageWorld => {
  const world = createEmptyVillage(seed);
  STARTER_BUILDERS[preset](world);
  return world;
};

const recordRemovedBuildingStain = (
  world: VillageWorld,
  building: VillageBuilding
) => {
  const nextStains = addPentimentoStain(world.pentimentoStains ?? [], {
    x: building.gx,
    z: building.gz,
    kind: building.kind,
  });
  world.pentimentoStains = nextStains;
};

const removeBuildingsAt = (
  buildings: Record<string, VillageBuilding>,
  gx: number,
  gz: number,
  world?: VillageWorld
) => {
  for (const [id, building] of Object.entries(buildings)) {
    if (building.gx === gx && building.gz === gz) {
      delete buildings[id];
      if (world) recordRemovedBuildingStain(world, building);
    }
  }
};

const nextBuildingId = (
  buildings: Record<string, VillageBuilding>,
  gx: number,
  gz: number
): string => {
  let index = Object.keys(buildings).length;
  let id = `b_${gx}_${gz}_${index}`;
  while (Object.hasOwn(buildings, id)) {
    index += 1;
    id = `b_${gx}_${gz}_${index}`;
  }
  return id;
};

const forEachCell = (
  world: VillageWorld,
  cells: readonly { gx: number; gz: number }[],
  visit: (gx: number, gz: number) => void
) => {
  for (const cell of cells) {
    if (!isInVillageBounds(cell.gx, cell.gz, world.width, world.height))
      continue;
    visit(cell.gx, cell.gz);
  }
};

const paintTerrain = (
  world: VillageWorld,
  command: Extract<VillageCommand, { type: "paint_terrain" }>
): VillageWorld => {
  const next = cloneWorld(world);
  forEachCell(next, command.cells, (gx, gz) => {
    const tile = cloneTile(getTileAt(next, gx, gz));
    if (command.terrain === "water") {
      tile.terrain = "water";
      tile.elevation = 0;
      tile.foliage = "none";
      tile.hasWall = false;
      removeBuildingsAt(next.buildings, gx, gz, next);
    } else {
      tile.terrain = command.terrain;
      tile.elevation = clampLandElevation(
        command.elevation,
        command.terrain === "hill" ? 2 : 1
      );
    }
    next.tiles[tileKey(gx, gz)] = tile;
  });
  return next;
};

const drawPath = (
  world: VillageWorld,
  command: Extract<VillageCommand, { type: "draw_path" }>
): VillageWorld => {
  const next = cloneWorld(world);
  const adding = command.erase !== true;
  forEachCell(next, command.cells, (gx, gz) => {
    const key = tileKey(gx, gz);
    if (!adding && !Object.hasOwn(next.tiles, key)) return;
    const tile = cloneTile(getTileAt(next, gx, gz));
    tile.hasPath = adding;
    if (adding) tile.foliage = "none";
    next.tiles[key] = tile;
  });
  return next;
};

const drawWall = (
  world: VillageWorld,
  command: Extract<VillageCommand, { type: "draw_wall" }>
): VillageWorld => {
  const next = cloneWorld(world);
  const adding = command.erase !== true;
  forEachCell(next, command.cells, (gx, gz) => {
    const existing = getTileAt(next, gx, gz);
    if (existing.terrain === "water") return;
    if (getBuildingAt(next, gx, gz)) return;
    const tile = cloneTile(existing);
    tile.hasWall = adding;
    if (adding) tile.foliage = "none";
    next.tiles[tileKey(gx, gz)] = tile;
  });
  return next;
};

const placeBuilding = (
  world: VillageWorld,
  command: Extract<VillageCommand, { type: "place_building" }>
): VillageWorld => {
  const next = cloneWorld(world);
  const { gx, gz } = command;
  if (!isInVillageBounds(gx, gz, next.width, next.height)) return next;
  if (getTileAt(next, gx, gz).terrain === "water") return next;

  removeBuildingsAt(next.buildings, gx, gz);
  const id = command.id ?? nextBuildingId(next.buildings, gx, gz);
  if (Object.hasOwn(next.buildings, id)) delete next.buildings[id];

  // A new building stands on fresh paper: it covers any old ghost-stain here.
  if (next.pentimentoStains) {
    const remaining = clearPentimentoStainsAt(next.pentimentoStains, gx, gz);
    if (remaining.length > 0) next.pentimentoStains = remaining;
    else delete next.pentimentoStains;
  }

  next.buildings[id] = {
    id,
    gx,
    gz,
    kind: command.kind,
    color: command.color,
    floors: command.floors ?? 1,
    roofStyle: command.roofStyle ?? defaultRoof(command.kind),
    rotation: command.rotation ?? 0,
  };
  const tile = cloneTile(getTileAt(next, gx, gz));
  tile.foliage = "none";
  tile.hasWall = false;
  next.tiles[tileKey(gx, gz)] = tile;
  return next;
};

const updateBuilding = (
  world: VillageWorld,
  command: Extract<VillageCommand, { type: "update_building" }>
): VillageWorld => {
  const next = cloneWorld(world);
  const existing = next.buildings[command.id];
  if (!existing) return next;
  next.buildings[command.id] = {
    ...existing,
    ...(command.kind !== undefined ? { kind: command.kind } : {}),
    ...(command.color !== undefined ? { color: command.color } : {}),
    ...(command.floors !== undefined ? { floors: command.floors } : {}),
    ...(command.roofStyle !== undefined
      ? { roofStyle: command.roofStyle }
      : {}),
    ...(command.rotation !== undefined ? { rotation: command.rotation } : {}),
  };
  return next;
};

const removeBuilding = (
  world: VillageWorld,
  command: Extract<VillageCommand, { type: "remove_building" }>
): VillageWorld => {
  const next = cloneWorld(world);
  const existing = next.buildings[command.id];
  delete next.buildings[command.id];
  if (existing) recordRemovedBuildingStain(next, existing);
  return next;
};

const paintFoliage = (
  world: VillageWorld,
  command: Extract<VillageCommand, { type: "paint_foliage" }>
): VillageWorld => {
  const next = cloneWorld(world);
  forEachCell(next, command.cells, (gx, gz) => {
    const key = tileKey(gx, gz);
    const existing = getTileAt(next, gx, gz);
    if (command.foliage === "none") {
      if (existing.foliage === "none") return;
      next.tiles[key] = { ...cloneTile(existing), foliage: "none" };
      return;
    }
    if (existing.terrain === "water") return;
    if (existing.hasPath || existing.hasWall) return;
    if (getBuildingAt(next, gx, gz)) return;
    next.tiles[key] = { ...cloneTile(existing), foliage: command.foliage };
  });
  return next;
};

export const applyVillageCommand = (
  world: VillageWorld,
  command: VillageCommand
): VillageWorld => {
  switch (command.type) {
    case "paint_terrain":
      return paintTerrain(world, command);
    case "draw_path":
      return drawPath(world, command);
    case "draw_wall":
      return drawWall(world, command);
    case "place_building":
      return placeBuilding(world, command);
    case "update_building":
      return updateBuilding(world, command);
    case "remove_building":
      return removeBuilding(world, command);
    case "paint_foliage":
      return paintFoliage(world, command);
    case "set_time_of_day":
      return { ...cloneWorld(world), timeOfDay: command.timeOfDay };
    case "set_mode":
      return { ...cloneWorld(world), mode: command.mode };
    case "load_preset":
      return createStarterVillage(command.preset, world.seed);
    default: {
      const unreachable: never = command;
      return unreachable;
    }
  }
};

const inBounds = (world: VillageWorld, gx: number, gz: number): boolean =>
  isInVillageBounds(gx, gz, world.width, world.height);

const neighborIsLand = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean => {
  if (!inBounds(world, gx, gz)) return false;
  return getTileAt(world, gx, gz).terrain !== "water";
};

const bridgeOrientation = (
  world: VillageWorld,
  gx: number,
  gz: number
): "ns" | "ew" => {
  // 1. Align with the axis that has more connected paths.
  const ewPaths =
    (pathContinues(world, gx + 1, gz) ? 1 : 0) +
    (pathContinues(world, gx - 1, gz) ? 1 : 0);
  const nsPaths =
    (pathContinues(world, gx, gz - 1) ? 1 : 0) +
    (pathContinues(world, gx, gz + 1) ? 1 : 0);
  if (ewPaths !== nsPaths) return ewPaths > nsPaths ? "ew" : "ns";

  // 2. Otherwise span between the axis with more land banks (e.g. a bend in the brook).
  const ewLand =
    (neighborIsLand(world, gx + 1, gz) ? 1 : 0) +
    (neighborIsLand(world, gx - 1, gz) ? 1 : 0);
  const nsLand =
    (neighborIsLand(world, gx, gz - 1) ? 1 : 0) +
    (neighborIsLand(world, gx, gz + 1) ? 1 : 0);
  if (ewLand !== nsLand) return ewLand > nsLand ? "ew" : "ns";

  return ewLand > 0 || ewPaths > 0 ? "ew" : "ns";
};

const bridgeDeckY = (world: VillageWorld, gx: number, gz: number): number => {
  let best = elevationToWorldY(1);
  let foundLand = false;
  for (const cardinal of CARDINALS) {
    const nx = gx + cardinal.dx;
    const nz = gz + cardinal.dz;
    if (!inBounds(world, nx, nz)) continue;
    const neighbor = getTileAt(world, nx, nz);
    if (neighbor.terrain === "water") continue;
    const y = elevationToWorldY(neighbor.elevation);
    if (!foundLand || y > best) {
      best = y;
      foundLand = true;
    }
  }
  return best;
};

const wallContinues = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean => {
  if (!inBounds(world, gx, gz)) return false;
  const tile = getTileAt(world, gx, gz);
  return tile.hasWall && tile.terrain !== "water";
};

const pathContinues = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean => {
  if (!inBounds(world, gx, gz)) return false;
  return getTileAt(world, gx, gz).hasPath;
};

const gateOrientation = (
  world: VillageWorld,
  gx: number,
  gz: number
): "ns" | "ew" => {
  const wallEW =
    wallContinues(world, gx + 1, gz) || wallContinues(world, gx - 1, gz);
  const wallNS =
    wallContinues(world, gx, gz - 1) || wallContinues(world, gx, gz + 1);
  if (wallEW && !wallNS) return "ew";
  if (wallNS && !wallEW) return "ns";
  const pathEW =
    pathContinues(world, gx + 1, gz) || pathContinues(world, gx - 1, gz);
  const pathNS =
    pathContinues(world, gx, gz - 1) || pathContinues(world, gx, gz + 1);
  if (pathEW && !pathNS) return "ns";
  return "ew";
};

const cardinalPathDegree = (
  world: VillageWorld,
  gx: number,
  gz: number
): number => {
  let degree = 0;
  for (const cardinal of CARDINALS) {
    if (pathContinues(world, gx + cardinal.dx, gz + cardinal.dz)) degree += 1;
  }
  return degree;
};

const compareGrid = (
  a: { gx: number; gz: number },
  b: { gx: number; gz: number }
): number => a.gz - b.gz || a.gx - b.gx;

const villageFeaturesCache = new WeakMap<
  VillageWorld,
  { fingerprint: string; features: DerivedVillageFeatures }
>();

const villageFeaturesFingerprint = (world: VillageWorld): string => {
  let h1 = 2166136261;
  let tileCount = 0;
  for (const key in world.tiles) {
    const t = world.tiles[key];
    if (!t) continue;
    tileCount += 1;
    for (let i = 0; i < key.length; i += 1) {
      h1 ^= key.charCodeAt(i);
      h1 = Math.imul(h1, 16777619);
    }
    const flags =
      (t.hasPath ? 1 : 0) |
      (t.hasWall ? 2 : 0) |
      (t.terrain === "water" ? 4 : 0) |
      (t.foliage === "trees" ? 8 : t.foliage === "flowers" ? 16 : 0) |
      ((t.elevation & 7) << 5);
    h1 ^= flags;
    h1 = Math.imul(h1, 16777619);
  }
  let buildingCount = 0;
  for (const id in world.buildings) {
    const b = world.buildings[id];
    if (!b) continue;
    buildingCount += 1;
    for (let i = 0; i < id.length; i += 1) {
      h1 ^= id.charCodeAt(i);
      h1 = Math.imul(h1, 16777619);
    }
    h1 ^= (b.gx << 8) ^ b.gz;
    h1 = Math.imul(h1, 16777619);
  }
  return `${world.width}x${world.height}:${tileCount}:${buildingCount}:${h1 >>> 0}`;
};

export const deriveVillageFeatures = (
  world: VillageWorld
): DerivedVillageFeatures => {
  const fingerprint = villageFeaturesFingerprint(world);
  const cached = villageFeaturesCache.get(world);
  if (cached && cached.fingerprint === fingerprint) return cached.features;
  const buildingsByCell = new Map<string, VillageBuilding>();
  for (const building of Object.values(world.buildings)) {
    buildingsByCell.set(tileKey(building.gx, building.gz), building);
  }

  const bridges: VillageBridgeFeature[] = [];
  const gates: VillageGateFeature[] = [];
  const pathMasks: Record<string, number> = {};
  const wallMasks: Record<string, number> = {};
  const cliffs: VillageCliffFeature[] = [];
  const shorelines: VillageShorelineFeature[] = [];
  const lanternsByCell = new Map<string, VillageLanternFeature>();

  const putLantern = (lantern: VillageLanternFeature) => {
    const key = tileKey(lantern.gx, lantern.gz);
    const existing = lanternsByCell.get(key);
    if (
      !existing ||
      LANTERN_RANK[lantern.source] < LANTERN_RANK[existing.source]
    ) {
      lanternsByCell.set(key, lantern);
    }
  };

  for (let gz = 0; gz < world.height; gz += 1) {
    for (let gx = 0; gx < world.width; gx += 1) {
      const tile = getTileAt(world, gx, gz);
      const key = tileKey(gx, gz);
      const land = tile.terrain !== "water";

      if (tile.terrain === "water" && tile.hasPath) {
        bridges.push({
          gx,
          gz,
          orientation: bridgeOrientation(world, gx, gz),
          deckY: bridgeDeckY(world, gx, gz),
        });
      }

      if (tile.hasPath && tile.hasWall && land) {
        gates.push({
          gx,
          gz,
          elevation: tile.elevation,
          orientation: gateOrientation(world, gx, gz),
        });
      }

      if (tile.hasPath) {
        let mask = 0;
        for (const cardinal of CARDINALS) {
          const nx = gx + cardinal.dx;
          const nz = gz + cardinal.dz;
          if (!inBounds(world, nx, nz)) continue;
          if (
            getTileAt(world, nx, nz).hasPath ||
            buildingsByCell.has(tileKey(nx, nz))
          ) {
            mask |= cardinal.bit;
          }
        }
        for (const diagonal of PATH_DIAGONALS) {
          const nx = gx + diagonal.dx;
          const nz = gz + diagonal.dz;
          if (!inBounds(world, nx, nz)) continue;
          if (getTileAt(world, nx, nz).hasPath) mask |= diagonal.bit;
        }
        pathMasks[key] = mask;
      }

      if (tile.hasWall && land) {
        let mask = 0;
        for (const cardinal of CARDINALS) {
          if (wallContinues(world, gx + cardinal.dx, gz + cardinal.dz)) {
            mask |= cardinal.bit;
          }
        }
        wallMasks[key] = mask;
      }

      if (land) {
        let waterMask = 0;
        for (const cardinal of CARDINALS) {
          const nx = gx + cardinal.dx;
          const nz = gz + cardinal.dz;
          if (!inBounds(world, nx, nz)) continue;
          const neighbor = getTileAt(world, nx, nz);
          if (tile.elevation > neighbor.elevation) {
            cliffs.push({
              gx,
              gz,
              dir: cardinal.dir,
              fromElevation: tile.elevation,
              toElevation: neighbor.elevation,
            });
          }
          if (neighbor.terrain === "water") waterMask |= cardinal.bit;
        }
        if (waterMask !== 0) shorelines.push({ gx, gz, waterMask });
      }
    }
  }

  for (const bridge of bridges) {
    const axis =
      bridge.orientation === "ew"
        ? [
            { dx: 1, dz: 0 },
            { dx: -1, dz: 0 },
          ]
        : [
            { dx: 0, dz: 1 },
            { dx: 0, dz: -1 },
          ];
    for (const step of axis) {
      const nx = bridge.gx + step.dx;
      const nz = bridge.gz + step.dz;
      if (!inBounds(world, nx, nz)) continue;
      const neighbor = getTileAt(world, nx, nz);
      if (neighbor.terrain === "water") continue;
      putLantern({
        gx: nx,
        gz: nz,
        y: elevationToWorldY(neighbor.elevation),
        source: "bridge",
      });
    }
  }

  for (const gate of gates) {
    putLantern({
      gx: gate.gx,
      gz: gate.gz,
      y: elevationToWorldY(gate.elevation),
      source: "gate",
    });
  }

  for (let gz = 0; gz < world.height; gz += 1) {
    for (let gx = 0; gx < world.width; gx += 1) {
      const tile = getTileAt(world, gx, gz);
      if (!tile.hasPath || cardinalPathDegree(world, gx, gz) < 3) continue;
      const y =
        tile.terrain === "water"
          ? bridgeDeckY(world, gx, gz)
          : elevationToWorldY(tile.elevation);
      putLantern({ gx, gz, y, source: "plaza" });
    }
  }

  bridges.sort(compareGrid);
  gates.sort(compareGrid);
  cliffs.sort((a, b) => compareGrid(a, b) || DIR_SORT[a.dir] - DIR_SORT[b.dir]);
  shorelines.sort(compareGrid);
  const lanterns = [...lanternsByCell.values()].sort(compareGrid);

  const features: DerivedVillageFeatures = {
    bridges,
    gates,
    pathMasks,
    wallMasks,
    cliffs,
    shorelines,
    lanterns,
  };
  villageFeaturesCache.set(world, { fingerprint, features });
  return features;
};
