import {
  getTileAt,
  gridToWorldXZ,
  parseTileKey,
  type VillageWorld,
} from "./schema";

/**
 * A fisher is a household character, not ambient scenery. A cottage within
 * reach of a quiet bank sends one otter to fish there; removing the cottage
 * puts the fisher away with it.
 */
export const FISHING_COTTAGE_RADIUS = 4.5;
export const MAX_COTTAGE_FISHERS = 2;
export const FISHER_BANK_SPACING = 4.5;

export interface CottageFishingBank {
  buildingId: string;
  /** Water cell the float is cast into. */
  gx: number;
  gz: number;
  /** Direction from the water cell toward the dry bank. */
  dx: number;
  dz: number;
  bankGx: number;
  bankGz: number;
}

const CARDINALS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Grid-level plan shared by the renderer and the inspector. Geometry selects
 * the exact seat height; this keeps the cottage-to-bank relationship in core.
 */
export function planCottageFishingBanks(
  world: VillageWorld
): CottageFishingBank[] {
  const cottages = Object.values(world.buildings)
    .filter((building) => building.kind === "cottage")
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id));
  if (cottages.length === 0) return [];

  const bridgeWorld: Array<[number, number]> = [];
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (tile.terrain !== "water" || !tile.hasPath) continue;
    const coord = parseTileKey(key);
    if (!coord) continue;
    const [bx, bz] = gridToWorldXZ(
      coord.gx,
      coord.gz,
      world.width,
      world.height
    );
    bridgeWorld.push([bx, bz]);
  }
  const distanceToBridge = (x: number, z: number): number => {
    let best = Infinity;
    for (const [bx, bz] of bridgeWorld) {
      best = Math.min(best, Math.hypot(x - bx, z - bz));
    }
    return best;
  };

  const occupied = Object.values(world.buildings);
  const candidates: Array<CottageFishingBank & { x: number; z: number }> = [];
  for (let gz = 1; gz < world.height - 1; gz += 1) {
    for (let gx = 1; gx < world.width - 1; gx += 1) {
      const tile = getTileAt(world, gx, gz);
      if (tile.terrain !== "water" || tile.hasPath || tile.hasWall) continue;
      const [wx, wz] = gridToWorldXZ(gx, gz, world.width, world.height);
      if (Math.hypot(wx, wz) > 7 || distanceToBridge(wx, wz) < 1.55) continue;

      for (const [dx, dz] of CARDINALS) {
        const bankGx = gx + dx;
        const bankGz = gz + dz;
        const bank = getTileAt(world, bankGx, bankGz);
        if (
          bank.terrain !== "meadow" ||
          bank.hasWall ||
          bank.hasPath ||
          bank.foliage !== "none"
        ) {
          continue;
        }
        if (
          occupied.some(
            (building) =>
              Math.hypot(building.gx - bankGx, building.gz - bankGz) < 1.4
          )
        ) {
          continue;
        }
        let cottageId: string | null = null;
        let nearest = FISHING_COTTAGE_RADIUS;
        for (const cottage of cottages) {
          const distance = Math.hypot(
            cottage.gx - bankGx,
            cottage.gz - bankGz
          );
          if (distance <= nearest) {
            nearest = distance;
            cottageId = cottage.id;
          }
        }
        if (!cottageId) continue;
        candidates.push({
          buildingId: cottageId,
          gx,
          gz,
          dx,
          dz,
          bankGx,
          bankGz,
          x: wx,
          z: wz,
        });
        break;
      }
    }
  }

  candidates.sort(
    (a, b) =>
      distanceToBridge(a.x, a.z) - distanceToBridge(b.x, b.z) ||
      a.buildingId.localeCompare(b.buildingId) ||
      a.gx - b.gx ||
      a.gz - b.gz
  );

  const used = new Set<string>();
  const spots: CottageFishingBank[] = [];
  for (const candidate of candidates) {
    if (used.has(candidate.buildingId)) continue;
    if (
      spots.some((spot) => {
        const [sx, sz] = gridToWorldXZ(
          spot.gx,
          spot.gz,
          world.width,
          world.height
        );
        return Math.hypot(sx - candidate.x, sz - candidate.z) <= FISHER_BANK_SPACING;
      })
    ) {
      continue;
    }
    used.add(candidate.buildingId);
    spots.push({
      buildingId: candidate.buildingId,
      gx: candidate.gx,
      gz: candidate.gz,
      dx: candidate.dx,
      dz: candidate.dz,
      bankGx: candidate.bankGx,
      bankGz: candidate.bankGz,
    });
    if (spots.length >= MAX_COTTAGE_FISHERS) break;
  }
  return spots;
}

export const cottageHasFisher = (
  world: VillageWorld,
  buildingId: string
): boolean =>
  planCottageFishingBanks(world).some(
    (bank) => bank.buildingId === buildingId
  );
