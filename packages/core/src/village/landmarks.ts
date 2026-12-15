import { buildVillagePathGraph, eachStoredTile } from "./pathfinding";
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

export const VILLAGE_LANDMARK_KINDS = [
  "mossy_waystone",
  "hollow_oak",
  "old_apiary",
] as const;

export type VillageLandmarkKind = (typeof VILLAGE_LANDMARK_KINDS)[number];

export interface VillageLandmarkSpec {
  kind: VillageLandmarkKind;
  label: string;
  subtitle: string;
  effectLabel: string;
  bonusDawnCoins: number;
  bonusTowerRange: number;
  /** Additive speed bonus for villagers (e.g. 0.15 => +15%). */
  speedBonus: number;
}

export const VILLAGE_LANDMARK_SPECS: Record<
  VillageLandmarkKind,
  VillageLandmarkSpec
> = {
  mossy_waystone: {
    kind: "mossy_waystone",
    label: "Mossy Waystone",
    subtitle: "Ancient lantern stone · Connect by path or bridge",
    effectLabel: "+1 Dawn Coin · +0.5 Tower Range",
    bonusDawnCoins: 1,
    bonusTowerRange: 0.5,
    speedBonus: 0,
  },
  hollow_oak: {
    kind: "hollow_oak",
    label: "Hollow Oak",
    subtitle: "Old badger-door tree · Connect by path or bridge",
    effectLabel: "+2 Dawn Coins",
    bonusDawnCoins: 2,
    bonusTowerRange: 0,
    speedBonus: 0,
  },
  old_apiary: {
    kind: "old_apiary",
    label: "Meadow Apiary",
    subtitle: "Straw skeps & clover · Connect by path or bridge",
    effectLabel: "+1 Dawn Coin · +15% Villager Speed",
    bonusDawnCoins: 1,
    bonusTowerRange: 0,
    speedBonus: 0.15,
  },
};

export interface VillageLandmark {
  id: string;
  kind: VillageLandmarkKind;
  gx: number;
  gz: number;
  elevation: 0 | 1 | 2 | 3;
  connected: boolean;
  label: string;
  subtitle: string;
  effectLabel: string;
  bonusDawnCoins: number;
  bonusTowerRange: number;
  speedBonus: number;
}

export interface VillageLandmarkSummary {
  landmarks: VillageLandmark[];
  awakenedCount: number;
  bonusDawnCoins: number;
  bonusTowerRange: number;
  speedMultiplier: number;
}

const CARDINALS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
];

const hash01 = (seed: number, gx: number, gz: number, salt: number): number => {
  let h = Math.imul(seed ^ 0x9e3779b9, 2654435761);
  h = Math.imul(h ^ (gx * 374761393), 668265263);
  h = Math.imul(h ^ (gz * 668265263), 374761393);
  h = Math.imul(h ^ (salt * 1274126177), 2246822519);
  h ^= h >>> 15;
  return ((h >>> 0) % 10000) / 10000;
};

const findAnchorBuilding = (world: VillageWorld): VillageBuilding | null => {
  const all = Object.values(world.buildings).sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  if (all.length === 0) return null;
  return (
    world.buildings["town_center"] ??
    all.find((b) => b.kind === "town_center") ??
    world.buildings["hearth_cottage"] ??
    all.find((b) => b.kind === "cottage") ??
    all[0] ??
    null
  );
};

/**
 * Flood-fills land tiles (`terrain !== "water"`) from the anchor coordinate
 * so we know which tiles sit across a brook or channel from the Town Hall.
 */
const floodHomeLandComponent = (
  world: VillageWorld,
  start: GridCoord
): Set<string> => {
  const visited = new Set<string>();
  const startTile = getTileAt(world, start.gx, start.gz);
  if (startTile.terrain === "water") return visited;
  const startKey = tileKey(start.gx, start.gz);
  visited.add(startKey);
  const queue: GridCoord[] = [start];
  for (let head = 0; head < queue.length; head += 1) {
    const cur = queue[head]!;
    for (const step of CARDINALS) {
      const nx = cur.gx + step.dx;
      const nz = cur.gz + step.dz;
      if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
      const key = tileKey(nx, nz);
      if (visited.has(key)) continue;
      if (!Object.hasOwn(world.tiles, key)) continue;
      if (getTileAt(world, nx, nz).terrain === "water") continue;
      visited.add(key);
      queue.push({ gx: nx, gz: nz });
    }
  }
  return visited;
};

/**
 * Returns all path/bridge tile keys reachable from the anchor building via the
 * current village path graph.
 */
const collectReachablePathKeys = (
  world: VillageWorld,
  anchor: VillageBuilding | null
): Set<string> => {
  const reachable = new Set<string>();
  if (!anchor) return reachable;
  const graph = buildVillagePathGraph(world);
  const entries = graph.buildingEntries[anchor.id] ?? [];
  const queue: string[] = [];

  for (const entry of entries) {
    const key = tileKey(entry.gx, entry.gz);
    if (!reachable.has(key) && graph.nodes.has(key)) {
      reachable.add(key);
      queue.push(key);
    }
  }
  // Also seed directly from cardinal path neighbors of anchor
  for (const step of CARDINALS) {
    const nx = anchor.gx + step.dx;
    const nz = anchor.gz + step.dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
    const key = tileKey(nx, nz);
    if (!reachable.has(key) && graph.nodes.has(key)) {
      reachable.add(key);
      queue.push(key);
    }
  }

  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head]!;
    const edges = graph.neighbors.get(current) ?? [];
    for (const edge of edges) {
      const nextKey = tileKey(edge.to.gx, edge.to.gz);
      if (reachable.has(nextKey)) continue;
      reachable.add(nextKey);
      queue.push(nextKey);
    }
  }
  return reachable;
};

const hasAdjacentWater = (world: VillageWorld, gx: number, gz: number): boolean => {
  for (const step of CARDINALS) {
    const nx = gx + step.dx;
    const nz = gz + step.dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
    if (getTileAt(world, nx, nz).terrain === "water") return true;
  }
  return false;
};

const isLandmarkTileConnected = (
  world: VillageWorld,
  gx: number,
  gz: number,
  anchor: VillageBuilding | null,
  reachablePaths: ReadonlySet<string>
): boolean => {
  if (!anchor) return false;
  const selfKey = tileKey(gx, gz);
  if (reachablePaths.has(selfKey)) return true;

  for (const step of CARDINALS) {
    const nx = gx + step.dx;
    const nz = gz + step.dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
    const nKey = tileKey(nx, nz);
    if (reachablePaths.has(nKey)) return true;
    if (nx === anchor.gx && nz === anchor.gz) return true;
    // A connected building cardinally adjacent to the landmark also awakens it.
    const neighborBuilding = getBuildingAt(world, nx, nz);
    if (neighborBuilding) {
      for (const bStep of CARDINALS) {
        const bx = neighborBuilding.gx + bStep.dx;
        const bz = neighborBuilding.gz + bStep.dz;
        if (!isInVillageBounds(bx, bz, world.width, world.height)) continue;
        if (reachablePaths.has(tileKey(bx, bz))) return true;
      }
    }
  }
  return false;
};

interface CandidateTile {
  gx: number;
  gz: number;
  elevation: 0 | 1 | 2 | 3;
  acrossWater: boolean;
  distFromAnchor: number;
  nearWater: boolean;
  tieBreak: number;
}

/**
 * Derives 1–2 deterministic connectable storybook landmarks from the island's
 * terrain and seed. Positions depend only on island geography + anchor so
 * landmarks never teleport as the player builds.
 */
export const deriveVillageLandmarks = (
  world: VillageWorld
): VillageLandmark[] => {
  const anchor = findAnchorBuilding(world);
  const anchorCoord: GridCoord = anchor
    ? { gx: anchor.gx, gz: anchor.gz }
    : { gx: Math.floor(world.width / 2), gz: Math.floor(world.height / 2) };

  const homeLand = floodHomeLandComponent(world, anchorCoord);
  const candidates: CandidateTile[] = [];

  eachStoredTile(world, (coord, tile) => {
    if (tile.terrain === "water") return;
    if (
      coord.gx < 2 ||
      coord.gx > world.width - 3 ||
      coord.gz < 2 ||
      coord.gz > world.height - 3
    ) {
      return;
    }
    const dist =
      Math.abs(coord.gx - anchorCoord.gx) + Math.abs(coord.gz - anchorCoord.gz);
    if (dist < 4) return;
    // Avoid immediate cliff-edge water-surrounded single-tile rocks
    let landNeighbors = 0;
    for (const step of CARDINALS) {
      const nx = coord.gx + step.dx;
      const nz = coord.gz + step.dz;
      if (
        isInVillageBounds(nx, nz, world.width, world.height) &&
        Object.hasOwn(world.tiles, tileKey(nx, nz)) &&
        getTileAt(world, nx, nz).terrain !== "water"
      ) {
        landNeighbors += 1;
      }
    }
    if (landNeighbors < 2) return;

    candidates.push({
      gx: coord.gx,
      gz: coord.gz,
      elevation: tile.elevation,
      acrossWater: homeLand.size > 0 && !homeLand.has(tileKey(coord.gx, coord.gz)),
      distFromAnchor: dist,
      nearWater: hasAdjacentWater(world, coord.gx, coord.gz),
      tieBreak: hash01(world.seed, coord.gx, coord.gz, 17),
    });
  });

  if (candidates.length === 0) return [];

  // Slot 1: Strongly prefers across the brook (rewards building a bridge!)
  const slot1Scored = [...candidates].sort((a, b) => {
    const score = (c: CandidateTile) =>
      (c.acrossWater ? 10 : 0) +
      (c.distFromAnchor >= 5 && c.distFromAnchor <= 9 ? 2.5 : 0) +
      (c.nearWater ? 0.6 : 0) +
      c.tieBreak;
    return score(b) - score(a) || a.gx - b.gx || a.gz - b.gz;
  });
  const first = slot1Scored[0]!;

  // Slot 2: Opposite flank / upland, well separated from Slot 1 and anchor
  const slot2Candidates = candidates.filter(
    (c) => Math.abs(c.gx - first.gx) + Math.abs(c.gz - first.gz) >= 5
  );
  const slot2Scored = [...slot2Candidates].sort((a, b) => {
    const score = (c: CandidateTile) =>
      (c.elevation >= 2 ? 3.2 : 0) +
      (c.acrossWater !== first.acrossWater ? 2.4 : 0) +
      (c.distFromAnchor >= 4 && c.distFromAnchor <= 8 ? 1.8 : 0) +
      hash01(world.seed, c.gx, c.gz, 43);
    return score(b) - score(a) || a.gx - b.gx || a.gz - b.gz;
  });
  const second = slot2Scored[0] ?? null;

  const picked = second ? [first, second] : [first];
  const reachablePaths = collectReachablePathKeys(world, anchor);

  // Pick deterministic distinct landmark kinds based on seed & terrain
  const firstKind: VillageLandmarkKind = first.acrossWater
    ? "hollow_oak"
    : first.elevation >= 2
      ? "mossy_waystone"
      : "old_apiary";
  const secondKind: VillageLandmarkKind =
    second && second.elevation >= 2 && firstKind !== "mossy_waystone"
      ? "mossy_waystone"
      : firstKind === "hollow_oak"
        ? "mossy_waystone"
        : firstKind === "mossy_waystone"
          ? "old_apiary"
          : "hollow_oak";

  const kinds: VillageLandmarkKind[] = [firstKind, secondKind];
  const landmarks: VillageLandmark[] = [];

  for (let i = 0; i < picked.length; i += 1) {
    const slot = picked[i]!;
    // If a building already occupies this exact tile, yield cleanly rather than overlapping.
    if (getBuildingAt(world, slot.gx, slot.gz)) continue;
    const kind = kinds[i] ?? "mossy_waystone";
    const spec = VILLAGE_LANDMARK_SPECS[kind];
    const connected = isLandmarkTileConnected(
      world,
      slot.gx,
      slot.gz,
      anchor,
      reachablePaths
    );
    landmarks.push({
      id: `landmark_${kind}_${slot.gx}_${slot.gz}`,
      kind,
      gx: slot.gx,
      gz: slot.gz,
      elevation: slot.elevation,
      connected,
      label: spec.label,
      subtitle: spec.subtitle,
      effectLabel: spec.effectLabel,
      bonusDawnCoins: spec.bonusDawnCoins,
      bonusTowerRange: spec.bonusTowerRange,
      speedBonus: spec.speedBonus,
    });
  }

  return landmarks;
};

export const getLandmarkSummary = (
  world: VillageWorld
): VillageLandmarkSummary => {
  const landmarks = deriveVillageLandmarks(world);
  let awakenedCount = 0;
  let bonusDawnCoins = 0;
  let bonusTowerRange = 0;
  let speedBonus = 0;

  for (const landmark of landmarks) {
    if (!landmark.connected) continue;
    awakenedCount += 1;
    bonusDawnCoins += landmark.bonusDawnCoins;
    bonusTowerRange += landmark.bonusTowerRange;
    speedBonus += landmark.speedBonus;
  }

  return {
    landmarks,
    awakenedCount,
    bonusDawnCoins,
    bonusTowerRange,
    speedMultiplier: 1 + speedBonus,
  };
};

/**
 * Returns dormant landmarks that sit within `radius` (default 1, or 2 for bridges)
 * of a candidate placement cell, used by hover preview guides.
 */
export const getDormantLandmarksNear = (
  world: VillageWorld,
  gx: number,
  gz: number,
  radius = 1
): VillageLandmark[] => {
  const landmarks = deriveVillageLandmarks(world);
  return landmarks.filter((landmark) => {
    if (landmark.connected) return false;
    const dist = Math.abs(landmark.gx - gx) + Math.abs(landmark.gz - gz);
    return dist <= radius;
  });
};

/** Helper to look up whether a stored tile key hosts a landmark. */
export const getLandmarkAt = (
  world: VillageWorld,
  gx: number,
  gz: number
): VillageLandmark | null => {
  const coord = parseTileKey(tileKey(gx, gz));
  if (!coord) return null;
  return (
    deriveVillageLandmarks(world).find(
      (landmark) => landmark.gx === coord.gx && landmark.gz === coord.gz
    ) ?? null
  );
};
