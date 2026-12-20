import { floodVillageHomeLandComponent } from "./exploration";
import { hasBrookBridgeCrossing } from "./paleFog";
import {
  getTileAt,
  parseTileKey,
  tileKey,
  type GridCoord,
  type VillageWorld,
} from "./schema";
import { cloneCast, type CastState } from "./cast";

/** The hidden place on the founding island. Rook keeps watch across the brook. */
export const WILLOW_POOL_ID = "willow-pool";

export interface DiscoverySite {
  id: typeof WILLOW_POOL_ID;
  gx: number;
  gz: number;
  bankGx: number;
  bankGz: number;
}

const near = (a: GridCoord, b: GridCoord): boolean =>
  Math.max(Math.abs(a.gx - b.gx), Math.abs(a.gz - b.gz)) <= 1;

let lastWillowPoolCache: { key: string; result: DiscoverySite | null } | null = null;

const willowPoolKey = (world: VillageWorld, hall: { gx: number; gz: number }): string => {
  let h = 2166136261;
  let waterCount = 0;
  for (const key in world.tiles) {
    const t = world.tiles[key];
    if (!t || t.terrain !== "water") continue;
    waterCount += 1;
    for (let i = 0; i < key.length; i += 1) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
  }
  return `${world.seed}:${world.width}x${world.height}:${hall.gx},${hall.gz}:${waterCount}:${h >>> 0}`;
};

/**
 * A water cell with a meadow on the bank the hall cannot walk to without a crossing.
 * The farthest such cell from the hall is the willow pool.
 */
export const willowPool = (world: VillageWorld): DiscoverySite | null => {
  const hall = world.buildings["town_center"];
  if (!hall || hall.kind !== "town_center") return null;
  const cacheKey = willowPoolKey(world, hall);
  if (lastWillowPoolCache && lastWillowPoolCache.key === cacheKey) {
    return lastWillowPoolCache.result;
  }
  const home = floodVillageHomeLandComponent(world, hall);
  let best: DiscoverySite | null = null;
  let bestDistance = -1;
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (tile.terrain !== "water") continue;
    const coord = parseTileKey(key);
    if (!coord) continue;
    const { gx, gz } = coord;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const bankGx = gx + dx;
      const bankGz = gz + dz;
      const bank = getTileAt(world, bankGx, bankGz);
      if (bank.terrain !== "meadow") continue;
      if (home.has(tileKey(bankGx, bankGz))) continue;
      const distance = Math.abs(bankGx - hall.gx) + Math.abs(bankGz - hall.gz);
      if (distance > bestDistance) {
        bestDistance = distance;
        best = { id: WILLOW_POOL_ID, gx, gz, bankGx, bankGz };
      }
    }
  }
  lastWillowPoolCache = { key: cacheKey, result: best };
  return best;
};

const pathBeside = (world: VillageWorld, site: DiscoverySite): boolean => {
  const water = { gx: site.gx, gz: site.gz };
  const bank = { gx: site.bankGx, gz: site.bankGz };
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (!tile.hasPath) continue;
    const cell = parseTileKey(key);
    if (!cell) continue;
    if (near(cell, water) || near(cell, bank)) return true;
  }
  return false;
};

/**
 * A path laid beside the pool, a bridge spanning the brook, or a visit to its
 * bank brings Rook into the cast. The bridge is deliberately enough on its
 * own so his ink silhouette blooms to watercolor on the player's stroke.
 */
export const revealWillowPool = (cast: CastState, world: VillageWorld, visit?: GridCoord): CastState => {
  if (cast.revealed.includes(WILLOW_POOL_ID)) return cast;
  const site = willowPool(world);
  if (!site) return cast;
  const visited = visit !== undefined && (near(visit, site) || near(visit, { gx: site.bankGx, gz: site.bankGz }));
  if (!visited && !pathBeside(world, site) && !hasBrookBridgeCrossing(world)) {
    return cast;
  }
  const next = cloneCast(cast);
  next.revealed = [...next.revealed, WILLOW_POOL_ID];
  // A reader can find the pool after the bread ending. Give Rook the
  // next request then, without interrupting anyone still waiting for help.
  if (cast.people.every(person => !person.present || person.settled)) {
    next.focusId = "otter";
  }
  next.people = next.people.map((person) =>
    person.id === "otter"
      ? { ...person, present: true, home: "far-bank", knows: [WILLOW_POOL_ID] }
      : person
  );
  return next;
};
