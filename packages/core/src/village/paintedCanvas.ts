import { willowPool } from "./discoveries";
import { hasBrookBridgeCrossing } from "./paleFog";
import {
  parseTileKey,
  tileKey,
  type VillageTile,
  type VillageWorld,
} from "./schema";

/**
 * The Painted Canvas (watercolor fog-of-war).
 *
 * Color spreads outward from the places the village has claimed: the Town Hall,
 * cottages, mills, markets, towers, bridges and paths. Every grid tile within an
 * anchor's paint radius is revealed; the ring of unpainted tiles just beyond the
 * color reads as a soft watercolor frontier. Pure and deterministic: the same
 * world always paints the same canvas.
 */

export type PaintAnchorKind =
  | "town_center"
  | "cottage"
  | "mill"
  | "market"
  | "tower"
  | "wall"
  | "bridge"
  | "path";

export const PAINT_RADIUS_BY_KIND: Record<PaintAnchorKind, number> = {
  town_center: 3.2,
  cottage: 2.6,
  mill: 2.8,
  market: 2.8,
  tower: 2.6,
  wall: 2.2,
  bridge: 3.0,
  path: 1.6,
};

export interface PaintAnchor {
  id: string;
  gx: number;
  gz: number;
  radius: number;
  kind: string;
}

export interface PaintedCanvasState {
  anchors: readonly PaintAnchor[];
  /** Revealed tile keys (`"gx,gz"`). */
  paintedTiles: ReadonlySet<string>;
  /** Unpainted tiles within Chebyshev distance 1 of a painted tile. */
  frontierTiles: ReadonlySet<string>;
  /** `paintedTiles.size / total tiles`, clamped to `0..1`. */
  paintCoverage: number;
  /** True once a painted tile is water or sits beside water. */
  riverReached: boolean;
  /** True once a bridge crosses the brook or color reaches the far bank. */
  farBankReached: boolean;
}

type PossiblyBridgedTile = VillageTile & { hasBridge?: boolean };

const CARDINAL_OFFSETS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
];

const FELLOW_OFFSETS: readonly { dx: number; dz: number }[] = [
  ...CARDINAL_OFFSETS,
  { dx: 1, dz: -1 },
  { dx: 1, dz: 1 },
  { dx: -1, dz: 1 },
  { dx: -1, dz: -1 },
];

const sortedTileKeys = (world: VillageWorld): string[] =>
  Object.keys(world.tiles).sort();

const radiusForBuildingKind = (kind: string): number =>
  PAINT_RADIUS_BY_KIND[kind as PaintAnchorKind] ??
  PAINT_RADIUS_BY_KIND.cottage;

const collectPaintAnchors = (
  world: VillageWorld,
  brookBridge: boolean
): PaintAnchor[] => {
  const anchors: PaintAnchor[] = [];
  const buildings = Object.values(world.buildings).sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  for (const building of buildings) {
    anchors.push({
      id: `building:${building.id}`,
      gx: building.gx,
      gz: building.gz,
      radius: radiusForBuildingKind(building.kind),
      kind: building.kind,
    });
  }

  // A spanning bridge opens the whole far bank, not just the water tile:
  // Rook's willow-pool bank blooms out of the sepia veil with the crossing.
  if (brookBridge) {
    const site = willowPool(world);
    if (site) {
      anchors.push({
        id: "bridge:far-bank",
        gx: site.bankGx,
        gz: site.bankGz,
        radius: PAINT_RADIUS_BY_KIND.bridge,
        kind: "bridge",
      });
    }
  }

  for (const key of sortedTileKeys(world)) {
    const tile = world.tiles[key] as PossiblyBridgedTile | undefined;
    if (!tile) continue;
    const coord = parseTileKey(key);
    if (!coord) continue;
    if (tile.hasBridge === true) {
      anchors.push({
        id: `bridge:${key}`,
        gx: coord.gx,
        gz: coord.gz,
        radius: PAINT_RADIUS_BY_KIND.bridge,
        kind: "bridge",
      });
    }
    if (tile.hasPath) {
      anchors.push({
        id: `path:${key}`,
        gx: coord.gx,
        gz: coord.gz,
        radius: PAINT_RADIUS_BY_KIND.path,
        kind: "path",
      });
    }
  }

  return anchors;
};

const isWaterAt = (world: VillageWorld, gx: number, gz: number): boolean =>
  world.tiles[tileKey(gx, gz)]?.terrain === "water";

const isRiverbankOrWater = (tile: VillageTile, gx: number, gz: number, world: VillageWorld): boolean => {
  if (tile.terrain === "water") return true;
  return CARDINAL_OFFSETS.some((offset) =>
    isWaterAt(world, gx + offset.dx, gz + offset.dz)
  );
};

/**
 * Land tiles reachable from the village hearth without crossing water (or a
 * bridge). Any painted land tile outside that connected home bank sits on the
 * far side of the river.
 */
const homeLandComponent = (
  world: VillageWorld,
  homeGx: number,
  homeGz: number
): Set<string> => {
  const reachable = new Set<string>();
  const startKey = tileKey(homeGx, homeGz);
  const startTile = world.tiles[startKey];
  if (!startTile || startTile.terrain === "water") return reachable;
  const queue: { gx: number; gz: number }[] = [{ gx: homeGx, gz: homeGz }];
  reachable.add(startKey);
  while (queue.length > 0) {
    const current = queue.pop()!;
    for (const offset of CARDINAL_OFFSETS) {
      const nx = current.gx + offset.dx;
      const nz = current.gz + offset.dz;
      const key = tileKey(nx, nz);
      if (reachable.has(key)) continue;
      const tile = world.tiles[key];
      if (!tile || tile.terrain === "water") continue;
      reachable.add(key);
      queue.push({ gx: nx, gz: nz });
    }
  }
  return reachable;
};

const homeOf = (
  world: VillageWorld
): { gx: number; gz: number } | null => {
  const buildings = Object.values(world.buildings).sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  const hall = buildings.find((building) => building.kind === "town_center");
  const home = hall ?? buildings[0];
  return home ? { gx: home.gx, gz: home.gz } : null;
};

const paintedCanvasCache = new WeakMap<
  VillageWorld,
  { fingerprint: string; canvas: PaintedCanvasState }
>();

const paintedCanvasFingerprint = (world: VillageWorld): string => {
  let h1 = 2166136261;
  let tileCount = 0;
  for (const key in world.tiles) {
    const t = world.tiles[key] as PossiblyBridgedTile | undefined;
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
      ((t.elevation & 7) << 5) |
      (t.hasBridge === true ? 256 : 0);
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
    for (let i = 0; i < b.id.length; i += 1) {
      h1 ^= b.id.charCodeAt(i);
      h1 = Math.imul(h1, 16777619);
    }
    for (let i = 0; i < b.kind.length; i += 1) {
      h1 ^= b.kind.charCodeAt(i);
      h1 = Math.imul(h1, 16777619);
    }
    h1 ^= (b.gx << 8) ^ b.gz ^ (b.rotation << 16);
    h1 = Math.imul(h1, 16777619);
  }
  return `${world.seed}:${world.width}x${world.height}:${tileCount}:${buildingCount}:${h1 >>> 0}`;
};

/**
 * Evaluates the painted watercolor canvas for a world. Pure and deterministic.
 */
export function evaluatePaintedCanvas(
  world: VillageWorld
): PaintedCanvasState {
  const fingerprint = paintedCanvasFingerprint(world);
  const cached = paintedCanvasCache.get(world);
  if (cached && cached.fingerprint === fingerprint) return cached.canvas;
  const brookBridge = hasBrookBridgeCrossing(world);
  const anchors = collectPaintAnchors(world, brookBridge);
  const keys = sortedTileKeys(world);
  const coords = new Map<string, { gx: number; gz: number }>();
  for (const key of keys) {
    const coord = parseTileKey(key);
    if (coord) coords.set(key, coord);
  }

  const paintedTiles = new Set<string>();
  for (const [key, coord] of coords) {
    for (const anchor of anchors) {
      const dx = coord.gx - anchor.gx;
      const dz = coord.gz - anchor.gz;
      if (dx * dx + dz * dz <= anchor.radius * anchor.radius) {
        paintedTiles.add(key);
        break;
      }
    }
  }

  const frontierTiles = new Set<string>();
  for (const [key, coord] of coords) {
    if (paintedTiles.has(key)) continue;
    for (const offset of FELLOW_OFFSETS) {
      if (
        paintedTiles.has(tileKey(coord.gx + offset.dx, coord.gz + offset.dz))
      ) {
        frontierTiles.add(key);
        break;
      }
    }
  }

  let riverReached = false;
  for (const key of paintedTiles) {
    const coord = coords.get(key);
    const tile = world.tiles[key];
    if (!coord || !tile) continue;
    if (isRiverbankOrWater(tile, coord.gx, coord.gz, world)) {
      riverReached = true;
      break;
    }
  }

  let farBankReached = brookBridge;
  if (!farBankReached) {
    const home = homeOf(world);
    if (home) {
      const reachable = homeLandComponent(world, home.gx, home.gz);
      for (const key of paintedTiles) {
        const tile = world.tiles[key];
        if (!tile || tile.terrain === "water") continue;
        if (!reachable.has(key)) {
          farBankReached = true;
          break;
        }
      }
    }
  }

  const totalTiles = Math.max(1, Object.keys(world.tiles).length);
  const paintCoverage = Math.max(
    0,
    Math.min(1, paintedTiles.size / totalTiles)
  );

  const canvas: PaintedCanvasState = {
    anchors,
    paintedTiles,
    frontierTiles,
    paintCoverage,
    riverReached,
    farBankReached,
  };
  paintedCanvasCache.set(world, { fingerprint, canvas });
  return canvas;
}

/** True when a tile is revealed or sits on the soft painted frontier. */
export const isTilePaintedOrFrontier = (
  canvas: PaintedCanvasState,
  gx: number,
  gz: number
): boolean => {
  const key = tileKey(gx, gz);
  return canvas.paintedTiles.has(key) || canvas.frontierTiles.has(key);
};
