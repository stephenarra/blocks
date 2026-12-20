import { hasFlowersOnFrontage } from "./places";
import {
  evaluateFlowerBedSite,
  findMarketFlowerSource,
  isMillSiteSheltered,
  type MarketFlowerSource,
} from "./ecosystem";
import {
  TOWER_BASE_RANGE,
  TOWER_HIGH_GROUND_RANGE_BONUS,
} from "./combat";
import {
  bestEntryPath,
  buildVillagePathGraph,
  findVillagePath,
  isBridgeTile,
  pathTravelCost,
  type VillagePathGraph,
} from "./pathfinding";
import {
  getBuildingAt,
  getTileAt,
  isInVillageBounds,
  parseTileKey,
  tileKey,
  type GridCoord,
  type VillageTile,
  type VillageWorld,
} from "./schema";

export const MARKET_WALK_SECONDS = 1;
export const MARKET_WARM_SECONDS = 8;
/** Local Festival stalls open for 10s total; each step of flour walk shortens it. */
export const MARKET_LOCAL_WINDOW_SECONDS = 10;
export const MARKET_LOCAL_MIN_WINDOW_SECONDS = 2;
/** Each garden market can serve two unique cottage households at the bell. */
export const MARKET_SERVICE_SLOTS = 2;

export type MarketTimingMode = "local" | "shared";

export interface MarketReadOptions {
  /** Local Festival timing by default; "shared" retains the legacy warm window. */
  timing?: MarketTimingMode;
  /** Set false to read raw household timing without slot assignment. */
  assignment?: boolean;
}

const timingModeOf = (options?: MarketReadOptions): MarketTimingMode =>
  options?.timing === "shared" ? "shared" : "local";

/**
 * A household reaches the stall when its walk fits inside the market's window.
 * Local Festival stalls open for 10 seconds and pay for the flour walk out of
 * that same window, down to a 2 second floor: a longer flour route makes the
 * customer window shorter, never longer. Shared rooms retain the legacy
 * capped warm window (8s + up to 8s of flour walk).
 */
export const marketHouseholdArrives = (
  householdCost: number,
  flourCost: number,
  timing: MarketTimingMode = "local"
): boolean => {
  if (!Number.isFinite(householdCost) || !Number.isFinite(flourCost)) {
    return false;
  }
  const householdSeconds =
    Math.max(0, householdCost) * MARKET_WALK_SECONDS;
  const flourSeconds = Math.max(0, flourCost) * MARKET_WALK_SECONDS;
  const allowedSeconds =
    timing === "shared"
      ? Math.min(flourSeconds, MARKET_WARM_SECONDS) + MARKET_WARM_SECONDS
      : Math.max(
          MARKET_LOCAL_MIN_WINDOW_SECONDS,
          MARKET_LOCAL_WINDOW_SECONDS - flourSeconds
        );
  return householdSeconds <= allowedSeconds + 1e-9;
};

export const legacyMarketHouseholdArrives = (
  householdCost: number,
  flourCost: number
): boolean => marketHouseholdArrives(householdCost, flourCost, "shared");

export type FestivalGrade = "bronze" | "silver" | "gold" | "ungraded";

export type FestivalResult = {
  grade: FestivalGrade;
  served: number;
  total: number;
  servedIds: string[];
  /** Timely eligible cottages left without a market slot (overflow). */
  waitingIds: string[];
};

export interface MarketAssignment {
  servedIds: string[];
  waitingIds: string[];
  byMarket: Record<string, string[]>;
  marketForCottage: Record<string, string>;
  dryByCottage: Record<string, boolean>;
}

export type MarketHouseholdRead = {
  buildingId: string;
  path: GridCoord[];
  cost: number;
  arrives: boolean;
};

export type MarketPlacementRead = {
  legal: boolean;
  flourPath: GridCoord[];
  flourCost: number;
  households: MarketHouseholdRead[];
  crossesBridge: boolean;
  waterAdjacent: boolean;
  bank: GridCoord | null;
  /** Nearest reachable flower bed within four tiles, if any. */
  flowerSource: MarketFlowerSource | null;
};

export type MillHouseholdRead = {
  buildingId: string;
  path: GridCoord[];
  cost: number;
  arrives: boolean;
};

export type MillPlacementRead = {
  legal: boolean;
  /** Legacy open-sky read, now the inverse of pine/hall shelter. */
  openSky: boolean;
  sheltered: boolean;
  exposed: boolean;
  households: MillHouseholdRead[];
};

export type FlowerBedPlacementRead = {
  legal: boolean;
  gx: number;
  gz: number;
  shaded: boolean;
  sunny: boolean;
  nearWater: boolean;
  vigor: number;
};

export type PineGrovePlacementRead = {
  legal: boolean;
  gx: number;
  gz: number;
  /** Nearby flower beds that become shaded by this pine grove. */
  shadesFlowerBeds: GridCoord[];
  /** Adjacent mills sheltered by this pine grove. */
  sheltersMills: string[];
  /** Adjacent cottages sheltered by this pine grove. */
  sheltersCottages: string[];
};

export type WallPathRead = {
  fromId: string;
  toId: string;
  path: GridCoord[];
};

export type WallPlacementRead = {
  legal: boolean;
  gate: boolean;
  severedPaths: WallPathRead[];
  openPaths: WallPathRead[];
};

export type BridgeHouseholdRead = {
  buildingId: string;
  toId: string;
  path: GridCoord[];
  cost: number;
  arrives: boolean;
};

export type BridgePlacementRead = {
  legal: boolean;
  crossesWater: boolean;
  deck: GridCoord | null;
  households: BridgeHouseholdRead[];
};

export type TowerHouseholdRead = MillHouseholdRead;

export type TowerPlacementRead = {
  legal: boolean;
  sight: GridCoord[];
  households: TowerHouseholdRead[];
};

const CARDINAL_OFFSETS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
];

const illegalRead = (): MarketPlacementRead => ({
  legal: false,
  flourPath: [],
  flourCost: 0,
  households: [],
  crossesBridge: false,
  waterAdjacent: false,
  bank: null,
  flowerSource: null,
});

const illegalMillRead = (): MillPlacementRead => ({
  legal: false,
  openSky: false,
  sheltered: false,
  exposed: false,
  households: [],
});

const illegalFlowerBedRead = (
  gx: number,
  gz: number
): FlowerBedPlacementRead => ({
  legal: false,
  gx,
  gz,
  shaded: false,
  sunny: false,
  nearWater: false,
  vigor: 0,
});

const illegalPineGroveRead = (
  gx: number,
  gz: number
): PineGrovePlacementRead => ({
  legal: false,
  gx,
  gz,
  shadesFlowerBeds: [],
  sheltersMills: [],
  sheltersCottages: [],
});

const illegalWallRead = (): WallPlacementRead => ({
  legal: false,
  gate: false,
  severedPaths: [],
  openPaths: [],
});

const illegalBridgeRead = (): BridgePlacementRead => ({
  legal: false,
  crossesWater: false,
  deck: null,
  households: [],
});

const illegalTowerRead = (): TowerPlacementRead => ({
  legal: false,
  sight: [],
  households: [],
});

const withTile = (
  world: VillageWorld,
  gx: number,
  gz: number,
  patch: Partial<VillageTile>
): VillageWorld => {
  const existing = getTileAt(world, gx, gz);
  return {
    ...world,
    tiles: {
      ...world.tiles,
      [tileKey(gx, gz)]: { ...existing, ...patch },
    },
  };
};

const sortedBuildings = (
  world: VillageWorld,
  predicate: (kind: string) => boolean
) =>
  Object.values(world.buildings)
    .filter((building) => predicate(building.kind))
    .sort((a, b) => a.id.localeCompare(b.id));

const householdsOf = (world: VillageWorld) =>
  sortedBuildings(
    world,
    (kind) => kind === "cottage" || kind === "town_center"
  );

const destinationsOf = (world: VillageWorld) =>
  sortedBuildings(
    world,
    (kind) => kind === "market" || kind === "mill" || kind === "tower"
  );

const isDiagonalCorner = (
  from: GridCoord,
  to: GridCoord,
  gx: number,
  gz: number
): boolean => {
  const dx = to.gx - from.gx;
  const dz = to.gz - from.gz;
  if (Math.abs(dx) !== 1 || Math.abs(dz) !== 1) return false;
  return (
    (from.gx + dx === gx && from.gz === gz) ||
    (from.gx === gx && from.gz + dz === gz)
  );
};

/** The current walk cut at the first segment the wall blocks. */
const pathUpToBlock = (
  path: readonly GridCoord[],
  gx: number,
  gz: number
): GridCoord[] => {
  const direct = path.findIndex((coord) => coord.gx === gx && coord.gz === gz);
  if (direct >= 0) return path.slice(0, direct);
  for (let index = 0; index < path.length - 1; index += 1) {
    if (isDiagonalCorner(path[index]!, path[index + 1]!, gx, gz)) {
      return path.slice(0, index + 1);
    }
  }
  return [...path];
};

const cardinalWaterNeighbor = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean => {
  for (const offset of CARDINAL_OFFSETS) {
    const nx = gx + offset.dx;
    const nz = gz + offset.dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
    if (getTileAt(world, nx, nz).terrain === "water") return true;
  }
  return false;
};

/** Path-graph nodes at the site cell itself and its cardinal neighbors. */
const cellPathEntries = (
  world: VillageWorld,
  graph: VillagePathGraph,
  gx: number,
  gz: number
): GridCoord[] => {
  const entries: GridCoord[] = [];
  const candidates: GridCoord[] = [{ gx, gz }];
  for (const offset of CARDINAL_OFFSETS) {
    const nx = gx + offset.dx;
    const nz = gz + offset.dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
    candidates.push({ gx: nx, gz: nz });
  }
  for (const coord of candidates) {
    const key = `${coord.gx},${coord.gz}`;
    if (graph.nodes.has(key)) entries.push(coord);
  }
  return entries;
};

const cheapestPath = (
  graph: VillagePathGraph,
  fromEntries: readonly GridCoord[],
  toEntries: readonly GridCoord[]
): { path: GridCoord[] | null; cost: number } => {
  let best: GridCoord[] | null = null;
  let bestCost = Infinity;
  for (const from of fromEntries) {
    for (const to of toEntries) {
      const path = findVillagePath(graph, from, to);
      if (!path) continue;
      const cost = pathTravelCost(path, undefined, graph);
      if (cost < bestCost - 1e-9) {
        bestCost = cost;
        best = path;
      }
    }
  }
  return { path: best, cost: best ? bestCost : Infinity };
};

function readMarketRawPlacement(
  world: VillageWorld,
  gx: number,
  gz: number,
  graph: VillagePathGraph,
  timing: MarketTimingMode
): MarketPlacementRead {
  if (!isInVillageBounds(gx, gz, world.width, world.height)) {
    return illegalRead();
  }
  const tile = getTileAt(world, gx, gz);
  if (tile.terrain === "water") return illegalRead();
  const occupant = getBuildingAt(world, gx, gz);
  if (occupant && occupant.kind !== "market") return illegalRead();

  const marketEntries = cellPathEntries(world, graph, gx, gz);
  if (marketEntries.length === 0) return illegalRead();

  const mills = Object.values(world.buildings)
    .filter((building) => building.kind === "mill")
    .sort((a, b) => a.id.localeCompare(b.id));
  if (mills.length === 0) return illegalRead();

  const millEntries: GridCoord[] = [];
  for (const mill of mills) {
    const entries = graph.buildingEntries[mill.id] ?? [];
    for (const entry of entries) millEntries.push(entry);
  }
  if (millEntries.length === 0) return illegalRead();

  const flour = cheapestPath(graph, millEntries, marketEntries);
  if (!flour.path) return illegalRead();
  const flourPath = flour.path;
  const flourCost = flour.cost;

  const households: MarketHouseholdRead[] = Object.values(world.buildings)
    .filter(
      (building) =>
        building.kind === "cottage" || building.kind === "town_center"
    )
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((building) => {
      const entries = graph.buildingEntries[building.id] ?? [];
      const path = (occupant
        ? bestEntryPath(graph, building.id, occupant.id, undefined, true)
        : cheapestPath(graph, entries, marketEntries).path) ?? [];
      const cost = path.length ? pathTravelCost(path, undefined, graph) : Infinity;
      const arrives =
        path.length > 0 && !hasFlowersOnFrontage(world, building) &&
        marketHouseholdArrives(cost, flourCost, timing);
      return { buildingId: building.id, path, cost, arrives };
    });

  const crossesBridge = flourPath.some((coord) =>
    isBridgeTile(getTileAt(world, coord.gx, coord.gz))
  );

  const waterAdjacent = cardinalWaterNeighbor(world, gx, gz);

  const anyArrives = households.some((household) => household.arrives);
  let bank: GridCoord | null = null;
  if (anyArrives) {
    for (let index = flourPath.length - 1; index >= 0; index -= 1) {
      const coord = flourPath[index]!;
      if (cardinalWaterNeighbor(world, coord.gx, coord.gz)) {
        bank = { gx: coord.gx, gz: coord.gz };
        break;
      }
    }
  }

  return {
    legal: true,
    flourPath,
    flourCost,
    households,
    crossesBridge,
    waterAdjacent,
    bank,
    flowerSource: findMarketFlowerSource(world, { gx, gz }),
  };
}

const marketBankFor = (
  world: VillageWorld,
  households: readonly MarketHouseholdRead[],
  flourPath: readonly GridCoord[]
): GridCoord | null => {
  if (!households.some((household) => household.arrives)) return null;
  for (let index = flourPath.length - 1; index >= 0; index -= 1) {
    const coord = flourPath[index]!;
    if (cardinalWaterNeighbor(world, coord.gx, coord.gz)) {
      return { gx: coord.gx, gz: coord.gz };
    }
  }
  return null;
};

export function readMarketPlacement(
  world: VillageWorld,
  gx: number,
  gz: number,
  providedGraph?: VillagePathGraph,
  options?: MarketReadOptions
): MarketPlacementRead {
  const timing = timingModeOf(options);
  const graph = providedGraph ?? buildVillagePathGraph(world);
  const raw = readMarketRawPlacement(world, gx, gz, graph, timing);
  if (!raw.legal) return raw;
  if (options?.assignment === false || timing === "shared") return raw;

  const occupant = getBuildingAt(world, gx, gz);
  const targetId = occupant?.id ?? `preview:${gx},${gz}`;
  const assignment = occupant
    ? getMarketAssignment(world, graph, { timing })
    : computeMarketAssignment(world, graph, timing, {
        id: targetId,
        gx,
        gz,
        raw,
      });
  const households = raw.households.map((household) => ({
    ...household,
    arrives:
      household.arrives &&
      assignment.marketForCottage[household.buildingId] === targetId,
  }));
  return {
    ...raw,
    households,
    bank: marketBankFor(world, households, raw.flourPath),
  };
}

export function readMillPlacement(
  world: VillageWorld,
  gx: number,
  gz: number
): MillPlacementRead {
  if (!isInVillageBounds(gx, gz, world.width, world.height)) {
    return illegalMillRead();
  }
  const tile = getTileAt(world, gx, gz);
  if (tile.terrain === "water") return illegalMillRead();
  const occupant = getBuildingAt(world, gx, gz);
  if (occupant && occupant.kind !== "mill") return illegalMillRead();

  const graph = buildVillagePathGraph(world);
  const millEntries = cellPathEntries(world, graph, gx, gz);
  if (millEntries.length === 0) return illegalMillRead();

  const households: MillHouseholdRead[] = Object.values(world.buildings)
    .filter(
      (building) =>
        building.kind === "cottage" || building.kind === "town_center"
    )
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((building) => {
      const entries = graph.buildingEntries[building.id] ?? [];
      const route = cheapestPath(graph, entries, millEntries);
      return {
        buildingId: building.id,
        path: route.path ?? [],
        cost: route.cost,
        arrives: route.path !== null,
      };
    });

  const sheltered = isMillSiteSheltered(world, gx, gz);
  return {
    legal: true,
    openSky: !sheltered,
    sheltered,
    exposed: !sheltered,
    households,
  };
}

export function readFlowerBedPlacement(
  world: VillageWorld,
  gx: number,
  gz: number
): FlowerBedPlacementRead {
  if (!isInVillageBounds(gx, gz, world.width, world.height)) {
    return illegalFlowerBedRead(gx, gz);
  }
  const tile = getTileAt(world, gx, gz);
  const buildingHere = Boolean(getBuildingAt(world, gx, gz));
  const legal =
    tile.terrain !== "water" &&
    !tile.hasPath &&
    !tile.hasWall &&
    !buildingHere &&
    tile.foliage !== "flowers";
  if (!legal) return illegalFlowerBedRead(gx, gz);
  const site = evaluateFlowerBedSite(world, gx, gz);
  return {
    legal: true,
    gx,
    gz,
    shaded: site.shaded,
    sunny: !site.shaded,
    nearWater: site.nearWater,
    vigor: site.vigor,
  };
}

const SURROUNDING_OFFSETS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
  { dx: 1, dz: -1 },
  { dx: 1, dz: 1 },
  { dx: -1, dz: 1 },
  { dx: -1, dz: -1 },
];

export function readPineGrovePlacement(
  world: VillageWorld,
  gx: number,
  gz: number
): PineGrovePlacementRead {
  if (!isInVillageBounds(gx, gz, world.width, world.height)) {
    return illegalPineGroveRead(gx, gz);
  }
  const tile = getTileAt(world, gx, gz);
  const buildingHere = Boolean(getBuildingAt(world, gx, gz));
  const legal =
    tile.terrain !== "water" &&
    !tile.hasPath &&
    !tile.hasWall &&
    !buildingHere &&
    tile.foliage !== "trees";
  if (!legal) return illegalPineGroveRead(gx, gz);

  const shadesFlowerBeds: GridCoord[] = [];
  const sheltersMills: string[] = [];
  const sheltersCottages: string[] = [];
  for (const offset of SURROUNDING_OFFSETS) {
    const nx = gx + offset.dx;
    const nz = gz + offset.dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
    const neighbor = getTileAt(world, nx, nz);
    if (neighbor.foliage === "flowers") {
      const before = evaluateFlowerBedSite(world, nx, nz);
      let pines = 1;
      for (const pineOffset of SURROUNDING_OFFSETS) {
        const tx = nx + pineOffset.dx;
        const tz = nz + pineOffset.dz;
        if (!isInVillageBounds(tx, tz, world.width, world.height)) continue;
        if (getTileAt(world, tx, tz).foliage === "trees") pines += 1;
      }
      if (!before.shaded && pines >= 2) {
        shadesFlowerBeds.push({ gx: nx, gz: nz });
      }
    }
    const building = getBuildingAt(world, nx, nz);
    if (building?.kind === "mill" && !sheltersMills.includes(building.id)) {
      sheltersMills.push(building.id);
    }
    if (
      building?.kind === "cottage" &&
      !sheltersCottages.includes(building.id)
    ) {
      sheltersCottages.push(building.id);
    }
  }
  shadesFlowerBeds.sort((a, b) => a.gz - b.gz || a.gx - b.gx);
  sheltersMills.sort();
  sheltersCottages.sort();
  return {
    legal: true,
    gx,
    gz,
    shadesFlowerBeds,
    sheltersMills,
    sheltersCottages,
  };
}

export function readWallPlacement(
  world: VillageWorld,
  gx: number,
  gz: number
): WallPlacementRead {
  if (!isInVillageBounds(gx, gz, world.width, world.height)) {
    return illegalWallRead();
  }
  const tile = getTileAt(world, gx, gz);
  if (tile.terrain === "water") return illegalWallRead();
  if (getBuildingAt(world, gx, gz)) return illegalWallRead();

  const graph = buildVillagePathGraph(world);
  const homes = householdsOf(world);
  const destinations = destinationsOf(world);
  const gate = tile.hasPath;

  if (gate) {
    const openPaths: WallPathRead[] = [];
    for (const home of homes) {
      const fromEntries = graph.buildingEntries[home.id] ?? [];
      for (const destination of destinations) {
        const route = cheapestPath(
          graph,
          fromEntries,
          graph.buildingEntries[destination.id] ?? []
        );
        if (!route.path) continue;
        openPaths.push({
          fromId: home.id,
          toId: destination.id,
          path: route.path,
        });
      }
    }
    return { legal: true, gate: true, severedPaths: [], openPaths };
  }

  const blockedWorld = withTile(world, gx, gz, {
    hasWall: true,
    foliage: "none",
  });
  const blockedGraph = buildVillagePathGraph(blockedWorld);
  const severedPaths: WallPathRead[] = [];
  const openPaths: WallPathRead[] = [];

  for (const home of homes) {
    const fromEntries = graph.buildingEntries[home.id] ?? [];
    const blockedFromEntries = blockedGraph.buildingEntries[home.id] ?? [];
    for (const destination of destinations) {
      const toEntries = graph.buildingEntries[destination.id] ?? [];
      const before = cheapestPath(graph, fromEntries, toEntries);
      const after = cheapestPath(
        blockedGraph,
        blockedFromEntries,
        blockedGraph.buildingEntries[destination.id] ?? []
      );
      if (after.path) {
        openPaths.push({
          fromId: home.id,
          toId: destination.id,
          path: after.path,
        });
      } else if (before.path) {
        severedPaths.push({
          fromId: home.id,
          toId: destination.id,
          path: pathUpToBlock(before.path, gx, gz),
        });
      }
    }
  }

  return { legal: true, gate: false, severedPaths, openPaths };
}

export function readBridgePlacement(
  world: VillageWorld,
  gx: number,
  gz: number
): BridgePlacementRead {
  if (!isInVillageBounds(gx, gz, world.width, world.height)) {
    return illegalBridgeRead();
  }
  const tile = getTileAt(world, gx, gz);
  if (tile.terrain !== "water") return illegalBridgeRead();
  if (getBuildingAt(world, gx, gz)) return illegalBridgeRead();

  const deck: GridCoord = { gx, gz };
  const deckWorld = withTile(world, gx, gz, {
    hasPath: true,
    foliage: "none",
  });
  const graph = buildVillagePathGraph(deckWorld);
  const homes = householdsOf(world);
  const destinations = sortedBuildings(
    world,
    (kind) => kind === "market" || kind === "mill"
  );
  const households: BridgeHouseholdRead[] = [];

  for (const home of homes) {
    const fromEntries = graph.buildingEntries[home.id] ?? [];
    for (const destination of destinations) {
      const route = cheapestPath(
        graph,
        fromEntries,
        graph.buildingEntries[destination.id] ?? []
      );
      if (!route.path) continue;
      const sharesDeck = route.path.some(
        (coord) => coord.gx === gx && coord.gz === gz
      );
      if (!sharesDeck) continue;
      households.push({
        buildingId: home.id,
        toId: destination.id,
        path: route.path,
        cost: route.cost,
        arrives: true,
      });
    }
  }

  const crossesWater =
    households.length > 0 &&
    households.every((household) =>
      household.path.some((coord) => coord.gx === gx && coord.gz === gz)
    );

  return { legal: true, crossesWater, deck, households };
}

export function readTowerPlacement(
  world: VillageWorld,
  gx: number,
  gz: number
): TowerPlacementRead {
  if (!isInVillageBounds(gx, gz, world.width, world.height)) {
    return illegalTowerRead();
  }
  const tile = getTileAt(world, gx, gz);
  if (tile.terrain === "water") return illegalTowerRead();
  const occupant = getBuildingAt(world, gx, gz);
  if (occupant && occupant.kind !== "tower") return illegalTowerRead();

  const graph = buildVillagePathGraph(world);
  const towerEntries = cellPathEntries(world, graph, gx, gz);
  if (towerEntries.length === 0) return illegalTowerRead();

  const range =
    TOWER_BASE_RANGE +
    (tile.elevation >= 2 ? TOWER_HIGH_GROUND_RANGE_BONUS : 0);
  const sight: GridCoord[] = [];
  for (const key of graph.nodes) {
    const coord = parseTileKey(key);
    if (!coord) continue;
    const distance = Math.hypot(coord.gx - gx, coord.gz - gz);
    if (distance <= range + 1e-9) sight.push(coord);
  }
  sight.sort((a, b) => a.gz - b.gz || a.gx - b.gx);

  const households: TowerHouseholdRead[] = householdsOf(world).map(
    (building) => {
      const entries = graph.buildingEntries[building.id] ?? [];
      const route = cheapestPath(graph, entries, towerEntries);
      return {
        buildingId: building.id,
        path: route.path ?? [],
        cost: route.cost,
        arrives: route.path !== null,
      };
    }
  );

  return { legal: true, sight, households };
}

/**
 * A bridge deck is the tile the water can take, so a flour route that crosses
 * one carries that exposure. A safe alternative is any mill-to-market walk
 * that avoids every bridge tile, even if the shortest walk crosses one.
 */
const hasBridgeFreeFlourRoute = (
  world: VillageWorld,
  graph: VillagePathGraph,
  marketEntries: readonly GridCoord[]
): boolean => {
  const blocked = (coord: GridCoord): boolean =>
    isBridgeTile(getTileAt(world, coord.gx, coord.gz));
  const targets = new Set(
    marketEntries
      .filter((coord) => !blocked(coord))
      .map((coord) => tileKey(coord.gx, coord.gz))
  );
  if (targets.size === 0) return false;

  const visited = new Set<string>();
  const queue: GridCoord[] = [];
  const visit = (coord: GridCoord): boolean => {
    const key = tileKey(coord.gx, coord.gz);
    if (visited.has(key) || !graph.nodes.has(key) || blocked(coord)) {
      return false;
    }
    visited.add(key);
    if (targets.has(key)) return true;
    queue.push(coord);
    return false;
  };

  const mills = Object.values(world.buildings)
    .filter((building) => building.kind === "mill")
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const mill of mills) {
    for (const entry of graph.buildingEntries[mill.id] ?? []) {
      if (visit(entry)) return true;
    }
  }
  let head = 0;
  while (head < queue.length) {
    const current = queue[head]!;
    head += 1;
    const edges = graph.neighbors.get(tileKey(current.gx, current.gz)) ?? [];
    for (const edge of edges) {
      if (visit(edge.to)) return true;
    }
  }
  return false;
};

const marketDrySupply = (
  world: VillageWorld,
  graph: VillagePathGraph,
  gx: number,
  gz: number,
  read: MarketPlacementRead
): boolean =>
  !read.crossesBridge ||
  hasBridgeFreeFlourRoute(
    world,
    graph,
    cellPathEntries(world, graph, gx, gz)
  );

interface ExtraMarketCandidate {
  id: string;
  gx: number;
  gz: number;
  raw: MarketPlacementRead;
}

interface AssignmentMarket {
  id: string;
  gx: number;
  gz: number;
  dry: boolean;
  read: MarketPlacementRead;
}

interface AssignmentEdge {
  cottageId: string;
  marketId: string;
  dry: boolean;
  walk: number;
}

interface FlowEdge {
  to: number;
  rev: number;
  cap: number;
  cost: number;
}

interface FlowEdgeRecord {
  cottageId: string;
  marketId: string;
  edge: FlowEdge;
}

/**
 * Deterministic maximum matching between cottages and garden markets with
 * reachable flour. Each market serves at most MARKET_SERVICE_SLOTS unique
 * households. Among maximum matchings, dry flour supply is preferred over a
 * bridge-crossing route, then shorter household walks.
 */
function computeMarketAssignment(
  world: VillageWorld,
  graph: VillagePathGraph,
  timing: MarketTimingMode,
  extra?: ExtraMarketCandidate
): MarketAssignment {
  const cottages = Object.values(world.buildings)
    .filter((building) => building.kind === "cottage")
    .sort((a, b) => a.id.localeCompare(b.id));
  const empty = (): MarketAssignment => ({
    servedIds: [],
    waitingIds: [],
    byMarket: {},
    marketForCottage: {},
    dryByCottage: {},
  });
  if (cottages.length === 0) return empty();

  const candidates: AssignmentMarket[] = [];
  for (const market of Object.values(world.buildings)
    .filter((building) => building.kind === "market")
    .sort((a, b) => a.id.localeCompare(b.id))) {
    const raw = readMarketRawPlacement(world, market.gx, market.gz, graph, timing);
    if (!raw.legal) continue;
    candidates.push({
      id: market.id,
      gx: market.gx,
      gz: market.gz,
      dry: marketDrySupply(world, graph, market.gx, market.gz, raw),
      read: raw,
    });
  }
  if (extra) {
    const raw = extra.raw;
    if (
      raw.legal &&
      !candidates.some((candidate) => candidate.id === extra.id)
    ) {
      candidates.push({
        id: extra.id,
        gx: extra.gx,
        gz: extra.gz,
        dry: marketDrySupply(world, graph, extra.gx, extra.gz, raw),
        read: raw,
      });
    }
  }
  if (candidates.length === 0) return empty();
  candidates.sort((a, b) => a.id.localeCompare(b.id));

  const edges: AssignmentEdge[] = [];
  for (const market of candidates) {
    for (const household of market.read.households) {
      const building = world.buildings[household.buildingId];
      if (!building || building.kind !== "cottage") continue;
      if (!household.arrives || !Number.isFinite(household.cost)) continue;
      edges.push({
        cottageId: building.id,
        marketId: market.id,
        dry: market.dry,
        walk: Math.max(0, household.cost),
      });
    }
  }
  if (edges.length === 0) return empty();

  const dryById: Record<string, boolean> = {};
  for (const market of candidates) dryById[market.id] = market.dry;

  const totalWalk = edges.reduce((sum, edge) => sum + edge.walk, 0);
  const wetPenalty = totalWalk + 1;

  const cottageIds = cottages.map((cottage) => cottage.id);
  const marketIds = candidates.map((market) => market.id);
  const cottageIndex = new Map(
    cottageIds.map((id, index) => [id, 1 + index] as const)
  );
  const marketIndex = new Map(
    marketIds.map((id, index) => [id, 1 + cottageIds.length + index] as const)
  );
  const source = 0;
  const sink = 1 + cottageIds.length + marketIds.length;
  const nodeCount = sink + 1;
  const flowGraph: FlowEdge[][] = Array.from({ length: nodeCount }, () => []);
  const addEdge = (
    from: number,
    to: number,
    cap: number,
    cost: number
  ): FlowEdge => {
    const forward: FlowEdge = {
      to,
      rev: flowGraph[to]!.length,
      cap,
      cost,
    };
    const reverse: FlowEdge = {
      to: from,
      rev: flowGraph[from]!.length,
      cap: 0,
      cost: -cost,
    };
    flowGraph[from]!.push(forward);
    flowGraph[to]!.push(reverse);
    return forward;
  };

  for (const cottageId of cottageIds) {
    addEdge(source, cottageIndex.get(cottageId)!, 1, 0);
  }
  const records: FlowEdgeRecord[] = [];
  const sortedEdges = [...edges].sort(
    (a, b) =>
      a.cottageId.localeCompare(b.cottageId) ||
      a.marketId.localeCompare(b.marketId)
  );
  for (const edge of sortedEdges) {
    const cost = edge.walk + (edge.dry ? 0 : wetPenalty);
    const flowEdge = addEdge(
      cottageIndex.get(edge.cottageId)!,
      marketIndex.get(edge.marketId)!,
      1,
      cost
    );
    records.push({
      cottageId: edge.cottageId,
      marketId: edge.marketId,
      edge: flowEdge,
    });
  }
  for (const marketId of marketIds) {
    addEdge(marketIndex.get(marketId)!, sink, MARKET_SERVICE_SLOTS, 0);
  }

  while (true) {
    const dist = new Array<number>(nodeCount).fill(Infinity);
    const prevNode = new Array<number>(nodeCount).fill(-1);
    const prevEdge = new Array<number>(nodeCount).fill(-1);
    const inQueue = new Array<boolean>(nodeCount).fill(false);
    const queue: number[] = [source];
    dist[source] = 0;
    inQueue[source] = true;
    let head = 0;
    while (head < queue.length) {
      const current = queue[head]!;
      head += 1;
      inQueue[current] = false;
      const adjacent = flowGraph[current]!;
      for (let index = 0; index < adjacent.length; index += 1) {
        const edge = adjacent[index]!;
        if (edge.cap <= 0) continue;
        const nextDist = dist[current]! + edge.cost;
        if (nextDist < dist[edge.to]! - 1e-9) {
          dist[edge.to] = nextDist;
          prevNode[edge.to] = current;
          prevEdge[edge.to] = index;
          if (!inQueue[edge.to]) {
            inQueue[edge.to] = true;
            queue.push(edge.to);
          }
        }
      }
    }
    if (dist[sink] === Infinity) break;
    let cursor = sink;
    while (cursor !== source) {
      const from = prevNode[cursor]!;
      if (from < 0) break;
      const edge = flowGraph[from]![prevEdge[cursor]!]!;
      edge.cap -= 1;
      flowGraph[cursor]![edge.rev]!.cap += 1;
      cursor = from;
    }
  }

  const marketForCottage: Record<string, string> = {};
  for (const record of records) {
    if (record.edge.cap !== 0) continue;
    if (marketForCottage[record.cottageId] !== undefined) continue;
    marketForCottage[record.cottageId] = record.marketId;
  }
  const servedSet = new Set(Object.keys(marketForCottage));
  const servedIds = cottageIds.filter((id) => servedSet.has(id));
  const eligible = new Set(edges.map((edge) => edge.cottageId));
  const waitingIds = cottageIds.filter(
    (id) => eligible.has(id) && !servedSet.has(id)
  );
  const byMarket: Record<string, string[]> = {};
  for (const marketId of marketIds) byMarket[marketId] = [];
  for (const id of servedIds) {
    const marketId = marketForCottage[id]!;
    (byMarket[marketId] ??= []).push(id);
  }
  const dryByCottage: Record<string, boolean> = {};
  for (const id of servedIds) {
    dryByCottage[id] = dryById[marketForCottage[id]!] === true;
  }
  return {
    servedIds,
    waitingIds,
    byMarket,
    marketForCottage,
    dryByCottage,
  };
}

interface AssignmentCacheEntry {
  world: VillageWorld;
  timing: MarketTimingMode;
  assignment: MarketAssignment;
}

const marketAssignmentCache = new WeakMap<
  VillagePathGraph,
  AssignmentCacheEntry
>();

export function getMarketAssignment(
  world: VillageWorld,
  graph?: VillagePathGraph,
  options?: MarketReadOptions
): MarketAssignment {
  const resolvedGraph = graph ?? buildVillagePathGraph(world);
  const timing = timingModeOf(options);
  const cached = marketAssignmentCache.get(resolvedGraph);
  if (
    cached &&
    cached.world === world &&
    cached.timing === timing
  ) {
    return cached.assignment;
  }
  const assignment = computeMarketAssignment(world, resolvedGraph, timing);
  marketAssignmentCache.set(resolvedGraph, {
    world,
    timing,
    assignment,
  });
  return assignment;
}

/**
 * Deterministic Festival service read for the local founding island.
 *
 * Only cottages count toward the total, including disconnected ones, so an
 * isolated door cannot shrink the denominator. Cottages are matched uniquely
 * to garden markets with reachable flour, two slots per market, preferring a
 * dry flour route and then the shortest household walk. Bronze needs one
 * served cottage, silver needs at least two and a strict majority, and gold
 * needs at least four cottages, every cottage served, and every assigned
 * market on a dry supply route.
 */
export function getFestivalResult(world: VillageWorld): FestivalResult {
  const cottages = Object.values(world.buildings)
    .filter((building) => building.kind === "cottage")
    .sort((a, b) => a.id.localeCompare(b.id));
  const total = cottages.length;
  if (total === 0) {
    return {
      grade: "ungraded",
      served: 0,
      total: 0,
      servedIds: [],
      waitingIds: [],
    };
  }

  const graph = buildVillagePathGraph(world);
  const assignment = getMarketAssignment(world, graph, { timing: "local" });
  const servedIds = cottages
    .filter((cottage) => assignment.marketForCottage[cottage.id] !== undefined)
    .map((cottage) => cottage.id);
  const waitingIds = cottages
    .filter((cottage) => assignment.waitingIds.includes(cottage.id))
    .map((cottage) => cottage.id);
  const servedCount = servedIds.length;
  const allServedDry = servedIds.every(
    (id) => assignment.dryByCottage[id] === true
  );

  let grade: FestivalGrade = "ungraded";
  if (servedCount >= 1) {
    grade = "bronze";
    if (servedCount >= 2 && servedCount * 2 > total) {
      grade = "silver";
      if (total >= 4 && servedCount === total && allServedDry) {
        grade = "gold";
      }
    }
  }

  return {
    grade,
    served: servedCount,
    total,
    servedIds,
    waitingIds,
  };
}
