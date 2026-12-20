import {
  getBuildingAt,
  getTileAt,
  isInVillageBounds,
  parseTileKey,
  tileKey,
  type GridCoord,
  type VillageBuilding,
  type VillageWorld,
} from "./schema";

/**
 * Living Glade ecology: sun, shade, wind shelter and nearby flower beds.
 * Everything here is derived from the tile map and building placement, so a
 * mesh, placement preview or simulation step can read the same facts.
 */

export const MARKET_FLOWER_REACH = 4;
export const FLOWER_SHADE_PINE_COUNT = 2;
export const SUNNY_FLOWER_VIGOR = 1;
export const WATERSIDE_FLOWER_VIGOR = 1.25;
export const SHADED_FLOWER_VIGOR = 0.45;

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

export interface FlowerBedEvaluation {
  gx: number;
  gz: number;
  shaded: boolean;
  nearWater: boolean;
  vigor: number;
}

export interface MillShelterEvaluation {
  sheltered: boolean;
  exposed: boolean;
}

export interface CottageQualities {
  sheltered: boolean;
  blooming: boolean;
  waterside: boolean;
}

export interface MarketFlowerSource {
  gx: number;
  gz: number;
  vigor: number;
}

export interface VillageEcosystem {
  /** Per flower-tile key (`gx,gz`). */
  flowerBeds: Record<string, FlowerBedEvaluation>;
  /** Per mill building ID. */
  millShelter: Record<string, MillShelterEvaluation>;
  /** Per cottage building ID. */
  cottageQualities: Record<string, CottageQualities>;
  /** Per market building ID: nearest reachable flower bed within 4 tiles. */
  marketFlowerSources: Record<string, MarketFlowerSource | null>;
}

const inBounds = (world: VillageWorld, gx: number, gz: number): boolean =>
  isInVillageBounds(gx, gz, world.width, world.height);

const neighborTiles = (
  world: VillageWorld,
  gx: number,
  gz: number,
  offsets: readonly { dx: number; dz: number }[]
): GridCoord[] => {
  const out: GridCoord[] = [];
  for (const offset of offsets) {
    const nx = gx + offset.dx;
    const nz = gz + offset.dz;
    if (!inBounds(world, nx, nz)) continue;
    out.push({ gx: nx, gz: nz });
  }
  return out;
};

const isNearWaterCardinal = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean =>
  neighborTiles(world, gx, gz, CARDINAL_OFFSETS).some(
    (cell) => getTileAt(world, cell.gx, cell.gz).terrain === "water"
  );

const adjacentPineCount = (
  world: VillageWorld,
  gx: number,
  gz: number
): number =>
  neighborTiles(world, gx, gz, SURROUNDING_OFFSETS).filter(
    (cell) => getTileAt(world, cell.gx, cell.gz).foliage === "trees"
  ).length;

/** Ecological read for a flower tile (or a tile that would become one). */
export function evaluateFlowerBedSite(
  world: VillageWorld,
  gx: number,
  gz: number
): FlowerBedEvaluation {
  const pines = adjacentPineCount(world, gx, gz);
  const nearWater = isNearWaterCardinal(world, gx, gz);
  const shaded = pines >= FLOWER_SHADE_PINE_COUNT;
  const vigor = shaded
    ? SHADED_FLOWER_VIGOR
    : nearWater
      ? WATERSIDE_FLOWER_VIGOR
      : SUNNY_FLOWER_VIGOR;
  return { gx, gz, shaded, nearWater, vigor };
}

/**
 * True when a mill at this site is sheltered by pines (cardinal or diagonal)
 * or the town hall's lee. The site tile itself also counts as closed sky,
 * matching the placement preview's long-standing open-sky warning.
 */
export function isMillSiteSheltered(
  world: VillageWorld,
  gx: number,
  gz: number
): boolean {
  if (getTileAt(world, gx, gz).foliage === "trees") return true;
  for (const cell of neighborTiles(world, gx, gz, SURROUNDING_OFFSETS)) {
    if (getTileAt(world, cell.gx, cell.gz).foliage === "trees") return true;
    if (getBuildingAt(world, cell.gx, cell.gz)?.kind === "town_center") {
      return true;
    }
  }
  return false;
}

/** True when any surrounding tile (cardinal or diagonal) holds a pine. */
export const isAdjacentToPine = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean =>
  neighborTiles(world, gx, gz, SURROUNDING_OFFSETS).some(
    (cell) => getTileAt(world, cell.gx, cell.gz).foliage === "trees"
  );

const flowerBedsCache = new WeakMap<
  VillageWorld,
  { fingerprint: string; beds: Record<string, FlowerBedEvaluation> }
>();

const flowerBedsFingerprint = (world: VillageWorld): string => {
  let h1 = 2166136261;
  let count = 0;
  for (const key in world.tiles) {
    const t = world.tiles[key];
    if (!t) continue;
    count += 1;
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
  return `${world.width}x${world.height}:${count}:${h1 >>> 0}`;
};

const evaluateFlowerBeds = (
  world: VillageWorld
): Record<string, FlowerBedEvaluation> => {
  const fingerprint = flowerBedsFingerprint(world);
  const cached = flowerBedsCache.get(world);
  if (cached && cached.fingerprint === fingerprint) return cached.beds;
  const beds: Record<string, FlowerBedEvaluation> = {};
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (tile.foliage !== "flowers") continue;
    const coord = parseTileKey(key);
    if (!coord || !inBounds(world, coord.gx, coord.gz)) continue;
    beds[tileKey(coord.gx, coord.gz)] = evaluateFlowerBedSite(
      world,
      coord.gx,
      coord.gz
    );
  }
  flowerBedsCache.set(world, { fingerprint, beds });
  return beds;
};

const isFlowerCandidateTile = (world: VillageWorld, gx: number, gz: number) => {
  if (!inBounds(world, gx, gz)) return false;
  const tile = getTileAt(world, gx, gz);
  return (
    tile.terrain !== "water" &&
    !tile.hasWall &&
    !tile.hasPath &&
    tile.foliage === "flowers" &&
    !getBuildingAt(world, gx, gz)
  );
};

const isPassableForFlowerSource = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean => {
  if (!inBounds(world, gx, gz)) return false;
  const tile = getTileAt(world, gx, gz);
  if (tile.hasWall && !tile.hasPath) return false;
  if (tile.terrain === "water" && !tile.hasPath) return false;
  if (tile.foliage === "trees" && !tile.hasPath) return false;
  if (getBuildingAt(world, gx, gz)) return false;
  return true;
};

const reachableCells = (
  world: VillageWorld,
  start: GridCoord
): Set<string> => {
  const visited = new Set<string>([tileKey(start.gx, start.gz)]);
  const queue: GridCoord[] = [start];
  let head = 0;
  while (head < queue.length) {
    const current = queue[head]!;
    head += 1;
    for (const offset of CARDINAL_OFFSETS) {
      const nx = current.gx + offset.dx;
      const nz = current.gz + offset.dz;
      if (!inBounds(world, nx, nz)) continue;
      const key = tileKey(nx, nz);
      if (visited.has(key)) continue;
      if (!isPassableForFlowerSource(world, nx, nz)) continue;
      visited.add(key);
      queue.push({ gx: nx, gz: nz });
    }
  }
  return visited;
};

/**
 * Nearest reachable flower bed within `MARKET_FLOWER_REACH` Manhattan tiles.
 * Distances win; ties prefer sunny beds, then higher vigor (waterside), then
 * stable tile order.
 */
export function findMarketFlowerSource(
  world: VillageWorld,
  market: Pick<VillageBuilding, "gx" | "gz">,
  flowerBeds?: Readonly<Record<string, FlowerBedEvaluation>>,
  excluded?: ReadonlySet<string>
): MarketFlowerSource | null {
  const beds = flowerBeds ?? evaluateFlowerBeds(world);
  const reachable = reachableCells(world, { gx: market.gx, gz: market.gz });
  const candidates: Array<{
    key: string;
    bed: FlowerBedEvaluation;
    distance: number;
  }> = [];
  for (const [key, bed] of Object.entries(beds)) {
    if (excluded?.has(key)) continue;
    if (!isFlowerCandidateTile(world, bed.gx, bed.gz)) continue;
    const distance =
      Math.abs(bed.gx - market.gx) + Math.abs(bed.gz - market.gz);
    if (distance <= 0 || distance > MARKET_FLOWER_REACH) continue;
    if (!reachable.has(key)) continue;
    candidates.push({ key, bed, distance });
  }
  candidates.sort(
    (a, b) =>
      a.distance - b.distance ||
      Number(a.bed.shaded) - Number(b.bed.shaded) ||
      b.bed.vigor - a.bed.vigor ||
      a.key.localeCompare(b.key)
  );
  const best = candidates[0]?.bed;
  if (!best) return null;
  return { gx: best.gx, gz: best.gz, vigor: best.vigor };
}

export function evaluateVillageEcosystem(world: VillageWorld): VillageEcosystem {
  const flowerBeds = evaluateFlowerBeds(world);
  const millShelter: Record<string, MillShelterEvaluation> = {};
  const cottageQualities: Record<string, CottageQualities> = {};
  const marketFlowerSources: Record<string, MarketFlowerSource | null> = {};

  const buildings = Object.values(world.buildings).sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  for (const building of buildings) {
    if (building.kind === "mill") {
      const sheltered = isMillSiteSheltered(
        world,
        building.gx,
        building.gz
      );
      millShelter[building.id] = { sheltered, exposed: !sheltered };
    } else if (building.kind === "cottage") {
      const sheltered = isAdjacentToPine(world, building.gx, building.gz);
      const blooming = neighborTiles(
        world,
        building.gx,
        building.gz,
        SURROUNDING_OFFSETS
      ).some((cell) => {
        const key = tileKey(cell.gx, cell.gz);
        return (
          getTileAt(world, cell.gx, cell.gz).foliage === "flowers" &&
          flowerBeds[key] !== undefined &&
          !flowerBeds[key]!.shaded
        );
      });
      const waterside = isNearWaterCardinal(
        world,
        building.gx,
        building.gz
      );
      cottageQualities[building.id] = { sheltered, blooming, waterside };
    } else if (building.kind === "market") {
      marketFlowerSources[building.id] = findMarketFlowerSource(
        world,
        building,
        flowerBeds
      );
    }
  }

  return { flowerBeds, millShelter, cottageQualities, marketFlowerSources };
}
