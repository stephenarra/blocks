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

/**
 * Cozy Village exploration: discoverable clearings, seasonal festivals, and
 * gentle ambient events. Everything here is derived purely from the existing
 * world + run cycle, so existing saves and sandbox worlds need no schema
 * migration and no extra persisted state.
 */

export const VILLAGE_CARDINAL_STEPS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
];

/** Deterministic 0..1 hash shared by landmark + clearing site selection. */
export const villageHash01 = (
  seed: number,
  gx: number,
  gz: number,
  salt: number
): number => {
  let h = Math.imul(seed ^ 0x9e3779b9, 2654435761);
  h = Math.imul(h ^ (gx * 374761393), 668265263);
  h = Math.imul(h ^ (gz * 668265263), 374761393);
  h = Math.imul(h ^ (salt * 1274126177), 2246822519);
  h ^= h >>> 15;
  return ((h >>> 0) % 10000) / 10000;
};

export const findVillageAnchorBuilding = (
  world: VillageWorld
): VillageBuilding | null => {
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
export const floodVillageHomeLandComponent = (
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
    for (const step of VILLAGE_CARDINAL_STEPS) {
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
export const collectVillageReachablePathKeys = (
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
  for (const step of VILLAGE_CARDINAL_STEPS) {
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

export const hasAdjacentVillageWater = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean => {
  for (const step of VILLAGE_CARDINAL_STEPS) {
    const nx = gx + step.dx;
    const nz = gz + step.dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
    if (getTileAt(world, nx, nz).terrain === "water") return true;
  }
  return false;
};

export interface VillageSiteConnection {
  connected: boolean;
  /** Connected path/bridge tiles on the site itself or cardinally adjacent. */
  pathLinks: number;
  /** A reachable bridge sits within two tiles of the site. */
  bridgeNearby: boolean;
}

export const getVillageSiteConnection = (
  world: VillageWorld,
  gx: number,
  gz: number,
  anchor: VillageBuilding | null,
  reachablePaths: ReadonlySet<string>
): VillageSiteConnection => {
  const selfKey = tileKey(gx, gz);
  let pathLinks = reachablePaths.has(selfKey) ? 1 : 0;
  let connected = pathLinks > 0;
  if (!anchor) {
    return { connected: false, pathLinks, bridgeNearby: false };
  }

  for (const step of VILLAGE_CARDINAL_STEPS) {
    const nx = gx + step.dx;
    const nz = gz + step.dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
    const nKey = tileKey(nx, nz);
    if (reachablePaths.has(nKey)) {
      pathLinks += 1;
      connected = true;
    }
    if (nx === anchor.gx && nz === anchor.gz) connected = true;
    // A connected building cardinally adjacent to the site also awakens it.
    const neighborBuilding = getBuildingAt(world, nx, nz);
    if (neighborBuilding) {
      for (const bStep of VILLAGE_CARDINAL_STEPS) {
        const bx = neighborBuilding.gx + bStep.dx;
        const bz = neighborBuilding.gz + bStep.dz;
        if (!isInVillageBounds(bx, bz, world.width, world.height)) continue;
        if (reachablePaths.has(tileKey(bx, bz))) {
          connected = true;
          break;
        }
      }
    }
  }

  let bridgeNearby = false;
  for (const key of reachablePaths) {
    const coord = parseTileKey(key);
    if (!coord) continue;
    if (Math.abs(coord.gx - gx) + Math.abs(coord.gz - gz) > 2) continue;
    if (getTileAt(world, coord.gx, coord.gz).terrain === "water") {
      bridgeNearby = true;
      break;
    }
  }

  return { connected, pathLinks, bridgeNearby };
};

/* -------------------------------------------------------------------------- */
/* Discoverable clearings                                                     */
/* -------------------------------------------------------------------------- */

export const VILLAGE_CLEARING_KINDS = [
  "wildflower_glade",
  "clover_meadow",
  "willow_hollow",
] as const;

export type VillageClearingKind = (typeof VILLAGE_CLEARING_KINDS)[number];

export interface VillageClearingSpec {
  kind: VillageClearingKind;
  label: string;
  subtitle: string;
  discoveryLabel: string;
  rewardLabel: string;
  bonusDawnCoins: number;
  accentHex: string;
  softHex: string;
  textHex: string;
}

export const VILLAGE_CLEARING_SPECS: Record<
  VillageClearingKind,
  VillageClearingSpec
> = {
  wildflower_glade: {
    kind: "wildflower_glade",
    label: "Wildflower Glade",
    subtitle: "A sunlit ring of poppies and lavender",
    discoveryLabel: "Wildflower Glade discovered",
    rewardLabel: "+1 Dawn coin",
    bonusDawnCoins: 1,
    accentHex: "#d98ea0",
    softHex: "#fbe6ea",
    textHex: "#7c3e4c",
  },
  clover_meadow: {
    kind: "clover_meadow",
    label: "Clover Meadow",
    subtitle: "Soft clover and humming bees off the trail",
    discoveryLabel: "Clover Meadow discovered",
    rewardLabel: "+1 Dawn coin",
    bonusDawnCoins: 1,
    accentHex: "#b9a55c",
    softHex: "#f6f1d8",
    textHex: "#665625",
  },
  willow_hollow: {
    kind: "willow_hollow",
    label: "Willow Hollow",
    subtitle: "A sheltered green nook beside the river",
    discoveryLabel: "Willow Hollow discovered",
    rewardLabel: "+1 Dawn coin",
    bonusDawnCoins: 1,
    accentHex: "#7fa172",
    softHex: "#e7f1e1",
    textHex: "#3f5c3a",
  },
};

export interface VillageClearing {
  id: string;
  kind: VillageClearingKind;
  gx: number;
  gz: number;
  elevation: 0 | 1 | 2 | 3;
  discovered: boolean;
  label: string;
  subtitle: string;
  discoveryLabel: string;
  rewardLabel: string;
  bonusDawnCoins: number;
  accentHex: string;
  softHex: string;
  textHex: string;
}

export interface VillageClearingSummary {
  clearings: VillageClearing[];
  discoveredCount: number;
  totalCount: number;
  bonusDawnCoins: number;
}

interface ClearingCandidateTile {
  gx: number;
  gz: number;
  elevation: 0 | 1 | 2 | 3;
  acrossWater: boolean;
  distFromAnchor: number;
  nearWater: boolean;
  flowers: boolean;
}

const isNearReserved = (
  gx: number,
  gz: number,
  reservedKeys: ReadonlySet<string>
): boolean => {
  if (reservedKeys.has(tileKey(gx, gz))) return true;
  for (const step of VILLAGE_CARDINAL_STEPS) {
    if (reservedKeys.has(tileKey(gx + step.dx, gz + step.dz))) return true;
  }
  return false;
};

const pickClearingKind = (
  candidate: ClearingCandidateTile,
  avoid: VillageClearingKind | null
): VillageClearingKind => {
  const preferred: VillageClearingKind =
    candidate.acrossWater || candidate.nearWater
      ? "willow_hollow"
      : candidate.elevation >= 2
        ? "clover_meadow"
        : candidate.flowers
          ? "wildflower_glade"
          : "clover_meadow";
  if (preferred !== avoid) return preferred;
  if (preferred === "wildflower_glade") return "clover_meadow";
  if (preferred === "clover_meadow") return "willow_hollow";
  return "wildflower_glade";
};

/**
 * Derives 1–2 deterministic quiet clearings from island geography. Callers may
 * reserve landmark or building tiles so clearings never overlap other features.
 */
export const deriveVillageClearingSites = (
  world: VillageWorld,
  reservedKeys: ReadonlySet<string> = new Set()
): VillageClearing[] => {
  const anchor = findVillageAnchorBuilding(world);
  const anchorCoord: GridCoord = anchor
    ? { gx: anchor.gx, gz: anchor.gz }
    : { gx: Math.floor(world.width / 2), gz: Math.floor(world.height / 2) };
  const homeLand = floodVillageHomeLandComponent(world, anchorCoord);
  const reachablePaths = collectVillageReachablePathKeys(world, anchor);
  const candidates: ClearingCandidateTile[] = [];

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
    if (isNearReserved(coord.gx, coord.gz, reservedKeys)) return;
    if (getBuildingAt(world, coord.gx, coord.gz)) return;
    const dist =
      Math.abs(coord.gx - anchorCoord.gx) + Math.abs(coord.gz - anchorCoord.gz);
    if (dist < 4) return;
    let landNeighbors = 0;
    for (const step of VILLAGE_CARDINAL_STEPS) {
      const nx = coord.gx + step.dx;
      const nz = coord.gz + step.dz;
      if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
      if (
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
      nearWater: hasAdjacentVillageWater(world, coord.gx, coord.gz),
      flowers: tile.foliage === "flowers",
    });
  });

  if (candidates.length === 0) return [];

  const scoreFirst = (c: ClearingCandidateTile): number =>
    (c.acrossWater ? 1.2 : 2.6) +
    (c.distFromAnchor >= 4 && c.distFromAnchor <= 8 ? 2.2 : 0) +
    (c.nearWater ? 0.8 : 0) +
    (c.flowers ? 1.4 : 0) +
    (c.elevation === 1 ? 0.7 : 0) +
    villageHash01(world.seed, c.gx, c.gz, 71);

  const first = [...candidates].sort(
    (a, b) => scoreFirst(b) - scoreFirst(a) || a.gx - b.gx || a.gz - b.gz
  )[0]!;

  const secondCandidates = candidates.filter(
    (c) =>
      Math.abs(c.gx - first.gx) + Math.abs(c.gz - first.gz) >= 4 &&
      !(c.gx === first.gx && c.gz === first.gz)
  );
  const scoreSecond = (c: ClearingCandidateTile): number =>
    (c.elevation >= 2 ? 2.4 : 0) +
    (c.acrossWater !== first.acrossWater ? 1.8 : 0) +
    (c.distFromAnchor >= 4 && c.distFromAnchor <= 9 ? 1.6 : 0) +
    (c.nearWater ? 0.6 : 0) +
    (c.flowers ? 0.6 : 0) +
    villageHash01(world.seed, c.gx, c.gz, 89);

  const second = [...secondCandidates].sort(
    (a, b) => scoreSecond(b) - scoreSecond(a) || a.gx - b.gx || a.gz - b.gz
  )[0] ?? null;

  const picked = second ? [first, second] : [first];
  const clearings: VillageClearing[] = [];
  let previousKind: VillageClearingKind | null = null;

  for (const slot of picked) {
    const kind = pickClearingKind(slot, previousKind);
    previousKind = kind;
    const spec = VILLAGE_CLEARING_SPECS[kind];
    const connection = getVillageSiteConnection(
      world,
      slot.gx,
      slot.gz,
      anchor,
      reachablePaths
    );
    clearings.push({
      id: `clearing_${kind}_${slot.gx}_${slot.gz}`,
      kind,
      gx: slot.gx,
      gz: slot.gz,
      elevation: slot.elevation,
      discovered: connection.connected,
      label: spec.label,
      subtitle: spec.subtitle,
      discoveryLabel: spec.discoveryLabel,
      rewardLabel: spec.rewardLabel,
      bonusDawnCoins: spec.bonusDawnCoins,
      accentHex: spec.accentHex,
      softHex: spec.softHex,
      textHex: spec.textHex,
    });
  }

  return clearings;
};

export const summarizeVillageClearings = (
  clearings: readonly VillageClearing[]
): VillageClearingSummary => {
  let discoveredCount = 0;
  let bonusDawnCoins = 0;
  for (const clearing of clearings) {
    if (!clearing.discovered) continue;
    discoveredCount += 1;
    bonusDawnCoins += clearing.bonusDawnCoins;
  }
  return {
    clearings: [...clearings],
    discoveredCount,
    totalCount: clearings.length,
    bonusDawnCoins,
  };
};

/* -------------------------------------------------------------------------- */
/* Seasonal festival dressing                                                 */
/* -------------------------------------------------------------------------- */

export const VILLAGE_SEASONS = ["spring", "summer", "autumn", "winter"] as const;
export type VillageSeason = (typeof VILLAGE_SEASONS)[number];

export type VillageFestivalMotif = "petal" | "lantern" | "leaf" | "snow";

export interface VillageFestivalSpec {
  id: string;
  season: VillageSeason;
  label: string;
  subtitle: string;
  greeting: string;
  activity: string;
  accentHex: string;
  softHex: string;
  textHex: string;
  motif: VillageFestivalMotif;
}

export const VILLAGE_FESTIVALS: Record<VillageSeason, VillageFestivalSpec> = {
  spring: {
    id: "blossom_fair",
    season: "spring",
    label: "Blossom Fair",
    subtitle: "Petal garlands and wildflower stalls along the lanes",
    greeting: "The meadow is waking under a gentle drift of blossom.",
    activity: "Petals drift on the warm breeze",
    accentHex: "#d98ea0",
    softHex: "#fbe6ea",
    textHex: "#7c3e4c",
    motif: "petal",
  },
  summer: {
    id: "lantern_fair",
    season: "summer",
    label: "Midsummer Lantern Fair",
    subtitle: "Paper lanterns glow amber along the evening paths",
    greeting: "Warm lanterns sway over the summer meadow.",
    activity: "Fireflies and paper lanterns glow",
    accentHex: "#dfa044",
    softHex: "#fdf0cc",
    textHex: "#7a4b10",
    motif: "lantern",
  },
  autumn: {
    id: "harvest_supper",
    season: "autumn",
    label: "Harvest Supper",
    subtitle: "Sheaves, pumpkins, and apple baskets at the square",
    greeting: "The air smells of apples, woodsmoke, and fresh bread.",
    activity: "Leaves tumble softly along the cobbles",
    accentHex: "#c87a3f",
    softHex: "#f9e2cc",
    textHex: "#7b4420",
    motif: "leaf",
  },
  winter: {
    id: "hearthlight_feast",
    season: "winter",
    label: "Hearthlight Feast",
    subtitle: "Evergreen wreaths and candle lanterns warm the lanes",
    greeting: "Snow hushes the island while hearths glow gold.",
    activity: "Soft snow drifts past the lanterns",
    accentHex: "#7fa9bb",
    softHex: "#e5f2f6",
    textHex: "#355a68",
    motif: "snow",
  },
};

const normalizeCycleCount = (cycleCount: number | undefined): number =>
  typeof cycleCount === "number" && Number.isFinite(cycleCount)
    ? Math.max(0, Math.floor(cycleCount))
    : 0;

export const getVillageSeason = (cycleCount = 0): VillageSeason => {
  const cycle = normalizeCycleCount(cycleCount);
  return VILLAGE_SEASONS[cycle % VILLAGE_SEASONS.length]!;
};

export interface VillageFestival extends VillageFestivalSpec {
  cycleCount: number;
  /** 1-based dashed day for the current Dawn. */
  day: number;
  /** 1-based season cycle (increments every full four-Dawn round). */
  year: number;
}

export const getVillageFestival = (cycleCount = 0): VillageFestival => {
  const cycle = normalizeCycleCount(cycleCount);
  const season = getVillageSeason(cycle);
  return {
    ...VILLAGE_FESTIVALS[season],
    cycleCount: cycle,
    day: cycle + 1,
    year: Math.floor(cycle / VILLAGE_SEASONS.length) + 1,
  };
};


