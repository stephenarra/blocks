import {
  getBuildingAt,
  getTileAt,
  isInVillageBounds,
  tileKey,
  type GridCoord,
  type VillageBuilding,
  type VillageTile,
  type VillageWorld,
} from "./schema";

/**
 * Watercolor Physics: High Water & Ink Bleed.
 *
 * High water does not add a combat wave or a warning popup. It reads the
 * medium itself as a spatial field: low banks beside the brook and unguarded
 * crossings take a damp `wetBleed` (0..1), while high ground (`Rise`), walls,
 * stone traces, and the sheltered lee of the hall keep their pigment crisp.
 *
 * Everything here is pure and deterministic: the same world and tide always
 * produce the same reading, and the input world is never mutated.
 */

export const HIGH_WATER_DEFAULT_TIDE = 0.5;

/** At or below this `wetBleed` a tile (and doorstep) still reads crisp. */
export const HIGH_WATER_CRISP_MAX = 0.25;

/** At or above this `wetBleed` a tile or crossing counts as exposed/flooded. */
export const HIGH_WATER_EXPOSED_MIN = 0.5;

const CARDINAL_OFFSETS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
];

const SURROUNDING_OFFSETS: readonly { dx: number; dz: number }[] = [
  ...CARDINAL_OFFSETS,
  { dx: 1, dz: -1 },
  { dx: 1, dz: 1 },
  { dx: -1, dz: 1 },
  { dx: -1, dz: -1 },
];

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

const clamp01 = (value: number): number =>
  Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

const clampTide = (value: number | undefined): number => {
  if (value === undefined) return HIGH_WATER_DEFAULT_TIDE;
  if (!Number.isFinite(value)) return HIGH_WATER_DEFAULT_TIDE;
  return Math.min(1, Math.max(0, value));
};

const STONE_TRACE_BUILDING_KINDS: ReadonlySet<VillageBuilding["kind"]> =
  new Set(["town_center", "mill", "tower"]);

/** High ground (`Rise`) stays dry above the brook. */
export const isHighWaterRiseTile = (tile: VillageTile): boolean =>
  tile.terrain === "hill" || tile.elevation >= 2;

const isWater = (tile: VillageTile): boolean => tile.terrain === "water";

const isBridge = (tile: VillageTile): boolean =>
  tile.terrain === "water" && tile.hasPath;

export interface HighWaterTileReading {
  key: string;
  gx: number;
  gz: number;
  /** 0..1 damp bleed on this tile; 0 is crisp paper. */
  wetBleed: number;
  /** True when the tile is at or above the exposed damp threshold. */
  exposed: boolean;
  /** True when the tile stays crisp (at or below the crisp threshold). */
  crisp: boolean;
  /** True for a bridge tile spanning the brook. */
  crossing: boolean;
  /** True on a high-ground Rise tile. */
  rise: boolean;
  /** True when a wall / stacked bank stone resists the rise here. */
  wall: boolean;
  /** True on stone work (hall, mill, tower) or a wall trace. */
  stoneTrace: boolean;
  /** True inside the sheltered lee of the town hall. */
  hallLee: boolean;
  /** True on a low tile directly beside brook water. */
  lowBank: boolean;
  buildingId?: string;
}

export interface HighWaterExposedTile {
  key: string;
  gx: number;
  gz: number;
  wetBleed: number;
  crossing: boolean;
  buildingId?: string;
}

export interface HighWaterShelteredDoorstep {
  buildingId: string;
  kind: VillageBuilding["kind"];
  key: string;
  gx: number;
  gz: number;
  wetBleed: number;
}

export interface HighWaterFloodedCrossing {
  key: string;
  gx: number;
  gz: number;
  wetBleed: number;
}

export interface HighWaterReading {
  tideLevel: number;
  /** Per-tile readings keyed by `gx,gz` for land tiles and brook crossings. */
  tiles: Record<string, HighWaterTileReading>;
  /** Convenience map of `gx,gz` -> 0..1 wetBleed for the same tiles. */
  wetBleed: Record<string, number>;
  exposedTiles: HighWaterExposedTile[];
  shelteredDoorsteps: HighWaterShelteredDoorstep[];
  floodedCrossings: HighWaterFloodedCrossing[];
  /** Highest `wetBleed` among land and crossing tiles. */
  maxBleed: number;
}

const sortCoord = (a: GridCoord, b: GridCoord): number =>
  a.gz - b.gz || a.gx - b.gx;

const coordKey = (gx: number, gz: number): string => tileKey(gx, gz);

const townHalls = (world: VillageWorld): VillageBuilding[] =>
  Object.values(world.buildings)
    .filter((building) => building.kind === "town_center")
    .sort((a, b) => a.id.localeCompare(b.id));

const isInHallLee = (
  world: VillageWorld,
  halls: readonly VillageBuilding[],
  gx: number,
  gz: number
): boolean => {
  for (const hall of halls) {
    const dx = Math.abs(gx - hall.gx);
    const dz = Math.abs(gz - hall.gz);
    if (Math.max(dx, dz) <= 1) return true;
  }
  return false;
};

const isStoneTraceTile = (
  tile: VillageTile,
  building: VillageBuilding | undefined
): boolean =>
  tile.hasWall ||
  (building !== undefined &&
    STONE_TRACE_BUILDING_KINDS.has(building.kind));

const isShelteredByNeighborShield = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean => {
  for (const offset of CARDINAL_OFFSETS) {
    const nx = gx + offset.dx;
    const nz = gz + offset.dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
    const neighbor = getTileAt(world, nx, nz);
    if (isWater(neighbor)) continue;
    if (neighbor.hasWall || isHighWaterRiseTile(neighbor)) return true;
    const building = getBuildingAt(world, nx, nz);
    if (building && STONE_TRACE_BUILDING_KINDS.has(building.kind)) return true;
  }
  return false;
};

/** Local resistance applied to a tile's flood pressure. */
const resistanceFactor = (
  tile: VillageTile,
  building: VillageBuilding | undefined,
  hallLee: boolean,
  shieldedByNeighbor: boolean
): number => {
  if (isHighWaterRiseTile(tile)) return 0;
  if (tile.hasWall) return 0;
  if (building && STONE_TRACE_BUILDING_KINDS.has(building.kind)) return 0.12;
  if (hallLee) return 0.22;
  if (shieldedByNeighbor) return 0.3;
  if (tile.hasPath) return 0.78;
  if (tile.foliage === "trees") return 0.88;
  return 1;
};

/** Direct bank pressure for a low tile beside brook water, or 0 inland. */
const directBankPressure = (
  world: VillageWorld,
  gx: number,
  gz: number,
  baseBank: number
): number => {
  let pressure = 0;
  for (const offset of SURROUNDING_OFFSETS) {
    const nx = gx + offset.dx;
    const nz = gz + offset.dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
    if (!isWater(getTileAt(world, nx, nz))) continue;
    const cardinal = offset.dx === 0 || offset.dz === 0;
    const source = cardinal ? baseBank : baseBank * 0.72;
    if (source > pressure) pressure = source;
  }
  return pressure;
};

const crossingBase = (tideLevel: number): number =>
  0.6 + 0.4 * tideLevel;

const crossingGuardFactor = (
  world: VillageWorld,
  tile: VillageTile,
  gx: number,
  gz: number
): number => {
  if (tile.hasWall) return 0;
  const guardedSides = { north: false, south: false, east: false, west: false };
  const isGuard = (nx: number, nz: number): boolean => {
    if (!isInVillageBounds(nx, nz, world.width, world.height)) return false;
    const neighbor = getTileAt(world, nx, nz);
    if (isWater(neighbor)) return false;
    const building = getBuildingAt(world, nx, nz);
    return (
      neighbor.hasWall ||
      isHighWaterRiseTile(neighbor) ||
      (building !== undefined &&
        STONE_TRACE_BUILDING_KINDS.has(building.kind))
    );
  };
  const north = gz - 1;
  const south = gz + 1;
  const west = gx - 1;
  const east = gx + 1;
  const nsBridge =
    isInVillageBounds(gx, north, world.width, world.height) &&
    !isWater(getTileAt(world, gx, north)) &&
    isInVillageBounds(gx, south, world.width, world.height) &&
    !isWater(getTileAt(world, gx, south));
  const ewBridge =
    isInVillageBounds(west, gz, world.width, world.height) &&
    !isWater(getTileAt(world, west, gz)) &&
    isInVillageBounds(east, gz, world.width, world.height) &&
    !isWater(getTileAt(world, east, gz));

  if (nsBridge) {
    guardedSides.north = isGuard(gx, north);
    guardedSides.south = isGuard(gx, south);
  } else if (ewBridge) {
    guardedSides.west = isGuard(west, gz);
    guardedSides.east = isGuard(east, gz);
  } else {
    // An isolated deck can still be buttressed from any cardinal bank.
    guardedSides.north = isGuard(gx, north);
    guardedSides.south = isGuard(gx, south);
    guardedSides.west = isGuard(west, gz);
    guardedSides.east = isGuard(east, gz);
  }

  const guardedCount = Object.values(guardedSides).filter(Boolean).length;
  if (guardedCount >= 2) return 0.35;
  if (guardedCount === 1) return 0.65;
  return 1;
};

/**
 * Evaluates high-water wet bleed over the island.
 *
 * Low land beside the brook takes a damp wash that bleeds outward one decayed
 * step at a time. High ground (`Rise`), walls, stone work, and the hall lee
 * resist the rise and stay crisp. Bridge decks are read as crossings: an
 * unguarded crossing floods, while walls/rises/stone abutments can guard it.
 * Pure and deterministic: same world + tide in, same reading out.
 */
export function evaluateHighWater(
  world: VillageWorld,
  tideLevel: number = HIGH_WATER_DEFAULT_TIDE
): HighWaterReading {
  const tide = clampTide(tideLevel);
  const halls = townHalls(world);
  const baseBank = 0.45 + 0.5 * tide;

  const targetCoords: GridCoord[] = [];
  for (let gz = 0; gz < world.height; gz += 1) {
    for (let gx = 0; gx < world.width; gx += 1) {
      const key = coordKey(gx, gz);
      if (!Object.hasOwn(world.tiles, key)) continue;
      const tile = getTileAt(world, gx, gz);
      if (isWater(tile) && !isBridge(tile)) continue;
      targetCoords.push({ gx, gz });
    }
  }
  targetCoords.sort(sortCoord);

  const tileAt = (gx: number, gz: number): VillageTile =>
    getTileAt(world, gx, gz);
  const buildingAt = (gx: number, gz: number): VillageBuilding | undefined =>
    getBuildingAt(world, gx, gz);
  const triples = new Map<
    string,
    {
      coord: GridCoord;
      tile: VillageTile;
      building: VillageBuilding | undefined;
      hallLee: boolean;
      rise: boolean;
      wall: boolean;
      stoneTrace: boolean;
      crossing: boolean;
      lowBank: boolean;
      factor: number;
      barrier: boolean;
    }
  >();

  const pressure = new Map<string, number>();
  for (const coord of targetCoords) {
    const key = coordKey(coord.gx, coord.gz);
    const tile = tileAt(coord.gx, coord.gz);
    const building = buildingAt(coord.gx, coord.gz);
    const hallLee = isInHallLee(world, halls, coord.gx, coord.gz);
    const rise = !isWater(tile) && isHighWaterRiseTile(tile);
    const wall = !isWater(tile) && tile.hasWall;
    const stoneTrace =
      !isWater(tile) && isStoneTraceTile(tile, building);
    const crossing = isBridge(tile);
    const lowBank =
      !isWater(tile) && directBankPressure(world, coord.gx, coord.gz, 1) > 0;
    const factor = crossing
      ? crossingGuardFactor(world, tile, coord.gx, coord.gz)
      : resistanceFactor(
          tile,
          building,
          hallLee,
          isShelteredByNeighborShield(world, coord.gx, coord.gz)
        );
    const barrier =
      !crossing && (rise || wall || (building !== undefined &&
        STONE_TRACE_BUILDING_KINDS.has(building.kind)));
    triples.set(key, {
      coord,
      tile,
      building,
      hallLee,
      rise,
      wall,
      stoneTrace,
      crossing,
      lowBank,
      factor,
      barrier,
    });
    if (crossing) {
      pressure.set(
        key,
        clamp01(crossingBase(tide) * factor)
      );
    } else if (!rise && !wall) {
      const direct = directBankPressure(world, coord.gx, coord.gz, baseBank);
      if (direct > 0) {
        pressure.set(key, clamp01(direct * factor));
      }
    } else {
      pressure.set(key, 0);
    }
  }

  // Deterministic max-pressure relaxation across low land. Each cardinal step
  // decays the bleed; barriers (Rise, wall, stone work) do not transmit.
  const DECAY = 0.68;
  const keys = targetCoords.map((coord) => coordKey(coord.gx, coord.gz));
  const keyIndex = new Map(keys.map((key, index) => [key, index]));
  const visited = new Set<string>();

  for (;;) {
    let bestKey: string | null = null;
    let bestPressure = -1;
    for (const key of keys) {
      if (visited.has(key)) continue;
      const value = pressure.get(key) ?? 0;
      if (
        value > bestPressure + 1e-12 ||
        (Math.abs(value - bestPressure) <= 1e-12 &&
          (bestKey === null || key < bestKey))
      ) {
        bestPressure = value;
        bestKey = key;
      }
    }
    if (bestKey === null || bestPressure <= 1e-4) break;
    visited.add(bestKey);
    const current = triples.get(bestKey)!;
    if (current.crossing) continue;
    if (current.rise || current.wall) continue;
    if (
      current.building &&
      STONE_TRACE_BUILDING_KINDS.has(current.building.kind)
    ) {
      continue;
    }
    const outgoing = bestPressure * DECAY;
    if (outgoing <= 1e-4) continue;
    for (const offset of CARDINAL_OFFSETS) {
      const nx = current.coord.gx + offset.dx;
      const nz = current.coord.gz + offset.dz;
      if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
      const nextKey = coordKey(nx, nz);
      if (!keyIndex.has(nextKey)) continue;
      const next = triples.get(nextKey)!;
      if (next.crossing || next.rise || next.wall) continue;
      if (next.barrier) continue;
      const candidate = clamp01(outgoing * next.factor);
      if (candidate > (pressure.get(nextKey) ?? 0)) {
        pressure.set(nextKey, candidate);
      }
    }
  }

  const tiles: Record<string, HighWaterTileReading> = {};
  const wetBleed: Record<string, number> = {};
  const exposedTiles: HighWaterExposedTile[] = [];
  const floodedCrossings: HighWaterFloodedCrossing[] = [];
  let maxBleed = 0;

  for (const key of keys) {
    const entry = triples.get(key)!;
    const raw = pressure.get(key) ?? 0;
    const readingValue = entry.rise || entry.wall ? 0 : raw;
    const wet = round3(clamp01(readingValue));
    if (wet > maxBleed) maxBleed = wet;
    const exposed = wet >= HIGH_WATER_EXPOSED_MIN;
    const crisp = wet <= HIGH_WATER_CRISP_MAX;
    const tileReading: HighWaterTileReading = {
      key,
      gx: entry.coord.gx,
      gz: entry.coord.gz,
      wetBleed: wet,
      exposed,
      crisp,
      crossing: entry.crossing,
      rise: entry.rise,
      wall: entry.wall,
      stoneTrace: entry.stoneTrace,
      hallLee: entry.hallLee,
      lowBank: entry.lowBank,
      ...(entry.building ? { buildingId: entry.building.id } : {}),
    };
    tiles[key] = tileReading;
    wetBleed[key] = wet;
    if (exposed) {
      const exposedEntry: HighWaterExposedTile = {
        key,
        gx: entry.coord.gx,
        gz: entry.coord.gz,
        wetBleed: wet,
        crossing: entry.crossing,
        ...(entry.building ? { buildingId: entry.building.id } : {}),
      };
      exposedTiles.push(exposedEntry);
      if (entry.crossing) {
        floodedCrossings.push({
          key,
          gx: entry.coord.gx,
          gz: entry.coord.gz,
          wetBleed: wet,
        });
      }
    }
  }

  const shelteredDoorsteps: HighWaterShelteredDoorstep[] = [];
  const buildings = Object.values(world.buildings).sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  for (const building of buildings) {
    const key = coordKey(building.gx, building.gz);
    const readingForBuilding = tiles[key];
    if (!readingForBuilding) continue;
    if (readingForBuilding.wetBleed <= HIGH_WATER_CRISP_MAX) {
      shelteredDoorsteps.push({
        buildingId: building.id,
        kind: building.kind,
        key,
        gx: building.gx,
        gz: building.gz,
        wetBleed: readingForBuilding.wetBleed,
      });
    }
  }

  exposedTiles.sort(
    (a, b) => b.wetBleed - a.wetBleed || a.gz - b.gz || a.gx - b.gx
  );
  floodedCrossings.sort(
    (a, b) => b.wetBleed - a.wetBleed || a.gz - b.gz || a.gx - b.gx
  );

  return {
    tideLevel: tide,
    tiles,
    wetBleed,
    exposedTiles,
    shelteredDoorsteps,
    floodedCrossings,
    maxBleed: round3(maxBleed),
  };
}
