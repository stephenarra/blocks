/**
 * Two-Species Territorial Expansion, Resource Tension & Fog-Erasure simulation.
 *
 * A small deterministic, zero-UI tile simulation for the village toybox:
 * two species factions ink opposite sides of a compact paper grid, sketch
 * outward toward scarce center resources, and meet in a contested middle.
 * Drawings left without color in the pale fog are eventually erased back to
 * blank paper unless a lantern or garden keeps the fog at bay.
 *
 * Pure data + pure functions only (no React, Three.js, DOM, or platform APIs).
 */

import { createSeededRng, type VillagerSpecies } from "./personalities";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TerritoryFaction = "west" | "east";

export type TerritoryResourceKind =
  | "timber"
  | "water"
  | "meadow"
  | "stone"
  | "none";

export type TerritoryResource = TerritoryResourceKind;

export interface SpeciesTerritoryProfile {
  species: VillagerSpecies;
  expansionRate: number;
  holdStrength: number;
  fogResilience: number;
  favoriteResource: TerritoryResource;
  label: string;
}

export type TerritoryPhase =
  | "expanding"
  | "contested"
  | "dominant_west"
  | "dominant_east"
  | "truce";

export type TerritoryWinner = null | TerritoryFaction | "truce";

export type PlayerInfluenceKind =
  | "none"
  | "bridge"
  | "wall"
  | "garden"
  | "sluice_closed"
  | "lantern";

export interface TerritoryTile {
  x: number;
  y: number;
  owner: null | TerritoryFaction;
  resource: TerritoryResourceKind;
  /** 0..1. 0 = blank, <0.45 = pencil sketch, >=0.45 = colored watercolor. */
  strength: number;
  /** 0..1. High on uncolored/distant paper, cleared by pigment or warmth. */
  fogDepth: number;
  /** Ticks this pigmentless tile has sat in the fog without warmth. */
  fogExposureTicks: number;
  /** True only on the tick a neglected drawing is erased by the fog. */
  erasedRecently: boolean;
  playerInfluence: PlayerInfluenceKind;
}

export interface TerritorySimState {
  seed: number;
  tick: number;
  width: number;
  height: number;
  westSpecies: VillagerSpecies;
  eastSpecies: VillagerSpecies;
  tiles: TerritoryTile[];
  westResources: number;
  eastResources: number;
  tension: number;
  phase: TerritoryPhase;
  winner: TerritoryWinner;
  westTileCount: number;
  eastTileCount: number;
  frontierTileIndices: number[];
  erasedCount: number;
  /** 0..1. Emergent trait complementarity between the two species. */
  complementarity: number;
}

export interface CreateTerritorySimOptions {
  seed?: number;
  width?: number;
  height?: number;
  westSpecies?: VillagerSpecies;
  eastSpecies?: VillagerSpecies;
}

// ---------------------------------------------------------------------------
// Constants & deterministic helpers
// ---------------------------------------------------------------------------

export const TERRITORY_SKETCH_THRESHOLD = 0.45;
export const TERRITORY_FOG_THRESHOLD = 0.4;
export const TERRITORY_ERASE_TICKS = 4;

const DEFAULT_SEED = 1337;
const DEFAULT_WIDTH = 12;
const DEFAULT_HEIGHT = 8;
const MIN_WIDTH = 4;
const MAX_WIDTH = 32;
const MIN_HEIGHT = 3;
const MAX_HEIGHT = 32;
const RESOLUTION_TICK = 56;

const RESOURCE_VALUE: Record<TerritoryResourceKind, number> = {
  timber: 3,
  water: 2,
  meadow: 2,
  stone: 4,
  none: 0,
};

export const SPECIES_TERRITORY_PROFILES: Readonly<
  Record<VillagerSpecies, SpeciesTerritoryProfile>
> = {
  rabbit: {
    species: "rabbit",
    expansionRate: 1.45,
    holdStrength: 0.55,
    fogResilience: 0.75,
    favoriteResource: "meadow",
    label: "Meadow Hopper",
  },
  badger: {
    species: "badger",
    expansionRate: 0.72,
    holdStrength: 1.6,
    fogResilience: 1.35,
    favoriteResource: "stone",
    label: "Deep Burrow Warden",
  },
  otter: {
    species: "otter",
    expansionRate: 1.15,
    holdStrength: 0.95,
    fogResilience: 1,
    favoriteResource: "water",
    label: "Brook Runner",
  },
  hedgehog: {
    species: "hedgehog",
    expansionRate: 0.9,
    holdStrength: 1.15,
    fogResilience: 1.55,
    favoriteResource: "meadow",
    label: "Garden Keeper",
  },
  fox: {
    species: "fox",
    expansionRate: 1.2,
    holdStrength: 0.85,
    fogResilience: 0.8,
    favoriteResource: "timber",
    label: "Dusk Edge Walker",
  },
};

const EXPANSION_RATE_RANGE = 1.45 - 0.72;
const HOLD_STRENGTH_RANGE = 1.6 - 0.55;
const FOG_RESILIENCE_RANGE = 1.55 - 0.75;

/**
 * Emergent trait complementarity between two species, 0..1.
 *
 * High when the species specialize into different niches (favorite resources)
 * and bring complementary role traits: a fast expander beside a deep-rooted
 * holder, or a water-runner beside a fog-resilient garden-keeper.
 * Low (zero) when both chase the same resource with identical traits.
 */
export const computeSpeciesComplementarity = (
  west: SpeciesTerritoryProfile,
  east: SpeciesTerritoryProfile
): number => {
  const nicheSeparation =
    west.favoriteResource === east.favoriteResource ? 0 : 1;
  const expansionGap = clamp01(
    Math.abs(west.expansionRate - east.expansionRate) / EXPANSION_RATE_RANGE
  );
  const holdGap = clamp01(
    Math.abs(west.holdStrength - east.holdStrength) / HOLD_STRENGTH_RANGE
  );
  const fogGap = clamp01(
    Math.abs(west.fogResilience - east.fogResilience) / FOG_RESILIENCE_RANGE
  );
  return clamp01(
    nicheSeparation * 0.4 +
      expansionGap * 0.2 +
      holdGap * 0.2 +
      fogGap * 0.2
  );
};

const complementarityForSpecies = (
  westSpecies: VillagerSpecies,
  eastSpecies: VillagerSpecies
): number =>
  computeSpeciesComplementarity(
    SPECIES_TERRITORY_PROFILES[westSpecies],
    SPECIES_TERRITORY_PROFILES[eastSpecies]
  );

const clamp = (value: number, min: number, max: number): number => {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
};

const clamp01 = (value: number): number => clamp(value, 0, 1);

const mixSeed = (seed: number, salt: number): number => {
  let hash = (Math.floor(seed) ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35) >>> 0;
  return (hash ^ (hash >>> 16)) >>> 0;
};

const tileIndex = (x: number, y: number, width: number): number =>
  y * width + x;

const inBounds = (
  x: number,
  y: number,
  width: number,
  height: number
): boolean => x >= 0 && x < width && y >= 0 && y < height;

const NEIGHBOR_OFFSETS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const forEachNeighbor = (
  x: number,
  y: number,
  width: number,
  height: number,
  visit: (nx: number, ny: number, index: number) => void
): void => {
  for (const [dx, dy] of NEIGHBOR_OFFSETS) {
    const nx = x + dx;
    const ny = y + dy;
    if (!inBounds(nx, ny, width, height)) continue;
    visit(nx, ny, tileIndex(nx, ny, width));
  }
};

const cloneState = (state: TerritorySimState): TerritorySimState => ({
  ...state,
  tiles: state.tiles.map((tile) => ({ ...tile })),
  frontierTileIndices: [...state.frontierTileIndices],
});

const isColored = (tile: TerritoryTile): boolean =>
  tile.owner !== null && tile.strength >= TERRITORY_SKETCH_THRESHOLD;

const isOwnedSketch = (tile: TerritoryTile): boolean =>
  tile.owner !== null && tile.strength > 0 && tile.strength < TERRITORY_SKETCH_THRESHOLD;

const recomputeCounts = (
  state: TerritorySimState
): Pick<TerritorySimState, "westTileCount" | "eastTileCount"> => {
  let westTileCount = 0;
  let eastTileCount = 0;
  for (const tile of state.tiles) {
    if (tile.owner === "west") westTileCount += 1;
    else if (tile.owner === "east") eastTileCount += 1;
  }
  return { westTileCount, eastTileCount };
};

const recomputeFrontier = (state: TerritorySimState): number[] => {
  const { width, height, tiles } = state;
  const frontier: number[] = [];
  for (let index = 0; index < tiles.length; index += 1) {
    const tile = tiles[index]!;
    if (tile.owner === null) continue;
    let touchesOther = false;
    forEachNeighbor(tile.x, tile.y, width, height, (_nx, _ny, nIndex) => {
      if (touchesOther) return;
      const neighbor = tiles[nIndex]!;
      if (neighbor.owner !== tile.owner) touchesOther = true;
    });
    if (touchesOther) frontier.push(index);
  }
  return frontier;
};

const countContactEdges = (state: TerritorySimState): number => {
  const { width, height, tiles } = state;
  let edges = 0;
  for (const tile of tiles) {
    if (tile.owner === null) continue;
    // Only check right/down so each edge is counted once.
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
    ] as const) {
      const nx = tile.x + dx;
      const ny = tile.y + dy;
      if (!inBounds(nx, ny, width, height)) continue;
      const neighbor = tiles[tileIndex(nx, ny, width)]!;
      if (
        neighbor.owner !== null &&
        neighbor.owner !== tile.owner &&
        tile.owner !== neighbor.owner
      ) {
        edges += 1;
      }
    }
  }
  return edges;
};

const countInfluence = (
  state: TerritorySimState,
  kind: PlayerInfluenceKind
): number => {
  let count = 0;
  for (const tile of state.tiles) {
    if (tile.playerInfluence === kind) count += 1;
  }
  return count;
};

const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

const computeResourceUpkeep = (tileCount: number): number =>
  tileCount * 0.03 + tileCount * tileCount * 0.003;

/**
 * A closed sluice starves its connected water body: the sluice tile itself
 * when it is water, plus every orthogonally connected `water` tile.
 */
const computeStarvedWater = (
  state: TerritorySimState
): ReadonlySet<number> => {
  const starved = new Set<number>();
  const queue: number[] = [];
  for (let index = 0; index < state.tiles.length; index += 1) {
    const tile = state.tiles[index]!;
    if (tile.playerInfluence !== "sluice_closed") continue;
    if (tile.resource === "water") queue.push(index);
    forEachNeighbor(tile.x, tile.y, state.width, state.height, (_nx, _ny, nIndex) => {
      const neighbor = state.tiles[nIndex]!;
      if (neighbor.resource === "water") queue.push(nIndex);
    });
  }
  while (queue.length > 0) {
    const index = queue.pop()!;
    if (starved.has(index)) continue;
    const tile = state.tiles[index]!;
    if (tile.resource !== "water") continue;
    starved.add(index);
    forEachNeighbor(tile.x, tile.y, state.width, state.height, (_nx, _ny, nIndex) => {
      const neighbor = state.tiles[nIndex]!;
      if (neighbor.resource === "water" && !starved.has(nIndex)) {
        queue.push(nIndex);
      }
    });
  }
  return starved;
};

const resourceIncome = (
  state: TerritorySimState,
  faction: TerritoryFaction,
  starvedWater: ReadonlySet<number>,
  borderSurplus: number
): number => {
  let total = 0;
  const gardenCount = countInfluence(state, "garden");
  total += gardenCount * 0.015;
  for (let index = 0; index < state.tiles.length; index += 1) {
    const tile = state.tiles[index]!;
    if (tile.owner !== faction) continue;
    if (tile.resource === "none") continue;
    if (starvedWater.has(index)) continue;
    let gardenAdjacency = 0;
    let enemyAdjacent = false;
    forEachNeighbor(tile.x, tile.y, state.width, state.height, (_nx, _ny, nIndex) => {
      const neighbor = state.tiles[nIndex]!;
      if (neighbor.playerInfluence === "garden") gardenAdjacency += 1;
      if (neighbor.owner !== null && neighbor.owner !== faction) {
        enemyAdjacent = true;
      }
    });
    total +=
      RESOURCE_VALUE[tile.resource] *
      0.05 *
      (0.55 + 0.45 * tile.strength) *
      (1 + gardenAdjacency * 0.25) *
      (1 + (enemyAdjacent ? borderSurplus : 0));
  }
  return total;
};

const speciesForFaction = (
  state: TerritorySimState,
  faction: TerritoryFaction
): VillagerSpecies => (faction === "west" ? state.westSpecies : state.eastSpecies);

const profileForFaction = (
  state: TerritorySimState,
  faction: TerritoryFaction
): SpeciesTerritoryProfile =>
  SPECIES_TERRITORY_PROFILES[speciesForFaction(state, faction)];

const claimsPerTick = (
  profile: SpeciesTerritoryProfile,
  tick: number
): number => {
  const rate = Math.max(0, profile.expansionRate);
  const current = Math.floor(tick * rate);
  const previous = Math.floor(Math.max(0, tick - 1) * rate);
  return Math.max(0, current - previous);
};

const factionDistanceUpkeep = (
  state: TerritorySimState,
  faction: TerritoryFaction,
  profile: SpeciesTerritoryProfile
): number => {
  const homeX = faction === "west" ? 0 : state.width - 1;
  const span = Math.max(1, state.width - 1);
  const rateScale = 0.7 + profile.expansionRate * 0.3;
  let total = 0;
  for (const tile of state.tiles) {
    if (tile.owner !== faction) continue;
    const distanceFromHome = Math.abs(tile.x - homeX) / span;
    total += distanceFromHome * 0.25 * rateScale;
  }
  return total;
};

const hasEnemyNeighbor = (
  state: TerritorySimState,
  tile: TerritoryTile
): boolean => {
  if (tile.owner === null) return false;
  let enemyAdjacent = false;
  forEachNeighbor(tile.x, tile.y, state.width, state.height, (_nx, _ny, index) => {
    if (enemyAdjacent) return;
    const neighbor = state.tiles[index]!;
    if (neighbor.owner !== null && neighbor.owner !== tile.owner) {
      enemyAdjacent = true;
    }
  });
  return enemyAdjacent;
};

const bordersMeetNearLandmark = (state: TerritorySimState): boolean => {
  const landmarks: { x: number; y: number }[] = [];
  for (const tile of state.tiles) {
    if (tile.playerInfluence === "garden" || tile.playerInfluence === "bridge") {
      landmarks.push({ x: tile.x, y: tile.y });
    }
  }
  if (landmarks.length === 0) return false;
  for (const tile of state.tiles) {
    if (!hasEnemyNeighbor(state, tile)) continue;
    for (const landmark of landmarks) {
      if (Math.abs(tile.x - landmark.x) + Math.abs(tile.y - landmark.y) <= 2) {
        return true;
      }
    }
  }
  return false;
};

const fogEraseTicksForTile = (
  state: TerritorySimState,
  tile: TerritoryTile
): number => {
  if (tile.owner === null) return TERRITORY_ERASE_TICKS;
  const profile = profileForFaction(state, tile.owner);
  return Math.max(2, Math.ceil(TERRITORY_ERASE_TICKS * profile.fogResilience));
};

// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------

const generateResource = (
  x: number,
  y: number,
  width: number,
  height: number,
  rng: () => number
): TerritoryResourceKind => {
  const centerX = (width - 1) / 2;
  const centerY = (height - 1) / 2;
  const nx = centerX > 0 ? (x - centerX) / centerX : 0;
  const ny = centerY > 0 ? (y - centerY) / centerY : 0;
  const normalizedDistance = Math.min(1, Math.hypot(nx, ny) / Math.SQRT2);
  const richness = 1 - normalizedDistance;
  const roll = rng();
  if (richness >= 0.62) {
    return roll < 0.55 ? "stone" : "timber";
  }
  if (richness >= 0.38) {
    if (roll < 0.4) return "timber";
    if (roll < 0.72) return "water";
    return "meadow";
  }
  if (richness >= 0.2) {
    if (roll < 0.42) return "water";
    if (roll < 0.74) return "meadow";
    return "none";
  }
  if (roll < 0.35) return "meadow";
  if (roll < 0.55) return "timber";
  return "none";
};

export const createTerritorySim = (
  options: CreateTerritorySimOptions = {}
): TerritorySimState => {
  const seed = Number.isFinite(options.seed)
    ? Math.floor(options.seed as number)
    : DEFAULT_SEED;
  const width = clamp(
    Math.floor(options.width ?? DEFAULT_WIDTH),
    MIN_WIDTH,
    MAX_WIDTH
  );
  const height = clamp(
    Math.floor(options.height ?? DEFAULT_HEIGHT),
    MIN_HEIGHT,
    MAX_HEIGHT
  );
  const westSpecies: VillagerSpecies = options.westSpecies ?? "otter";
  const eastSpecies: VillagerSpecies = options.eastSpecies ?? "badger";

  const rng = createSeededRng(mixSeed(seed, 0x7e7710));
  const centerX = (width - 1) / 2;
  const centerY = (height - 1) / 2;
  const maxCenterDistance = Math.hypot(centerX, centerY) || 1;
  const baseCols = 1;

  const tiles: TerritoryTile[] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const resource = generateResource(x, y, width, height, rng);
      const centrality =
        1 - Math.min(1, Math.hypot(x - centerX, y - centerY) / maxCenterDistance);
      const isWestStarter = x < baseCols;
      const isEastStarter = x >= width - baseCols;

      if (isWestStarter || isEastStarter) {
        const owner: TerritoryFaction = isWestStarter ? "west" : "east";
        const colorRoll = rng();
        const fogRoll = rng();
        tiles.push({
          x,
          y,
          owner,
          resource,
          strength: 0.72 + colorRoll * 0.2,
          fogDepth: 0.03 + fogRoll * 0.08,
          fogExposureTicks: 0,
          erasedRecently: false,
          playerInfluence: "none",
        });
      } else {
        const fogRoll = rng();
        tiles.push({
          x,
          y,
          owner: null,
          resource,
          strength: 0,
          fogDepth: clamp01(0.56 + centrality * 0.31 + fogRoll * 0.08),
          fogExposureTicks: 0,
          erasedRecently: false,
          playerInfluence: "none",
        });
      }
    }
  }

  const state: TerritorySimState = {
    seed,
    tick: 0,
    width,
    height,
    westSpecies,
    eastSpecies,
    tiles,
    westResources: 1.5,
    eastResources: 1.5,
    tension: 0,
    phase: "expanding",
    winner: null,
    westTileCount: 0,
    eastTileCount: 0,
    frontierTileIndices: [],
    erasedCount: 0,
    complementarity: complementarityForSpecies(westSpecies, eastSpecies),
  };
  Object.assign(state, recomputeCounts(state));
  state.frontierTileIndices = recomputeFrontier(state);
  return state;
};

// ---------------------------------------------------------------------------
// Player interventions
// ---------------------------------------------------------------------------

const clearFogAround = (
  state: TerritorySimState,
  centerX: number,
  centerY: number,
  radius: number,
  targetFog: number
): void => {
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (Math.abs(dx) + Math.abs(dy) > radius) continue;
      const x = centerX + dx;
      const y = centerY + dy;
      if (!inBounds(x, y, state.width, state.height)) continue;
      const tile = state.tiles[tileIndex(x, y, state.width)]!;
      tile.fogDepth = Math.min(tile.fogDepth, targetFog);
      tile.fogExposureTicks = 0;
    }
  }
};

export const applyPlayerIntervention = (
  state: TerritorySimState,
  x: number,
  y: number,
  influence: PlayerInfluenceKind
): TerritorySimState => {
  const next = cloneState(state);
  if (!inBounds(x, y, next.width, next.height)) return next;
  const tile = next.tiles[tileIndex(x, y, next.width)]!;
  tile.playerInfluence = influence;

  if (influence === "wall") {
    // A wall is a neutral barrier: no faction owns or expands through it.
    tile.owner = null;
    tile.strength = 0;
    tile.fogExposureTicks = 0;
    tile.erasedRecently = false;
    tile.fogDepth = Math.max(tile.fogDepth, 0.5);
  } else if (influence === "lantern") {
    clearFogAround(next, x, y, 2, 0.03);
  } else if (influence === "garden") {
    const wasGarden = tile.playerInfluence === "garden";
    clearFogAround(next, x, y, 2, 0.03);
    next.tension = clamp01(next.tension - 0.12);
    if (!wasGarden) {
      next.westResources = round4(next.westResources + 0.15);
      next.eastResources = round4(next.eastResources + 0.15);
    }
  } else if (influence === "bridge") {
    clearFogAround(next, x, y, 1, 0.12);
  } else if (influence === "sluice_closed") {
    tile.fogExposureTicks = 0;
  }

  Object.assign(next, recomputeCounts(next));
  next.frontierTileIndices = recomputeFrontier(next);
  return next;
};

// ---------------------------------------------------------------------------
// Stepping
// ---------------------------------------------------------------------------

interface ExpansionCandidate {
  index: number;
  x: number;
  y: number;
  score: number;
}

const isExpansionBlocked = (
  tile: TerritoryTile,
  species?: VillagerSpecies
): boolean =>
  (tile.playerInfluence === "wall" && species !== "fox") ||
  tile.playerInfluence === "sluice_closed" ||
  tile.owner !== null;

const isAdjacentToFactionColor = (
  state: TerritorySimState,
  x: number,
  y: number,
  faction: TerritoryFaction
): boolean => {
  let adjacent = false;
  forEachNeighbor(x, y, state.width, state.height, (_nx, _ny, index) => {
    if (adjacent) return;
    const neighbor = state.tiles[index]!;
    if (neighbor.owner === faction && isColored(neighbor)) adjacent = true;
  });
  return adjacent;
};

const isBridgeCrossing = (
  state: TerritorySimState,
  x: number,
  y: number,
  faction: TerritoryFaction
): boolean => {
  let crossing = false;
  forEachNeighbor(x, y, state.width, state.height, (nx, ny, index) => {
    if (crossing) return;
    const neighbor = state.tiles[index]!;
    if (neighbor.playerInfluence !== "bridge") return;
    if (isAdjacentToFactionColor(state, nx, ny, faction)) crossing = true;
  });
  return crossing;
};

const chooseExpansion = (
  state: TerritorySimState,
  faction: TerritoryFaction,
  rng: () => number,
  starvedWater: ReadonlySet<number>
): ExpansionCandidate | null => {
  const { width, height, tiles } = state;
  const centerX = (width - 1) / 2;
  const centerY = (height - 1) / 2;
  const maxCenterDistance = Math.hypot(centerX, centerY) || 1;
  const species = speciesForFaction(state, faction);
  const profile = SPECIES_TERRITORY_PROFILES[species];
  const affinity = profile.favoriteResource;
  const homeX = faction === "west" ? 0 : width - 1;
  const widthSpan = Math.max(1, width - 1);
  const halfHeight = Math.max(1, (height - 1) / 2);

  let best: ExpansionCandidate | null = null;
  for (const tile of tiles) {
    if (isExpansionBlocked(tile, species)) continue;
    const adjacent =
      isAdjacentToFactionColor(state, tile.x, tile.y, faction) ||
      isBridgeCrossing(state, tile.x, tile.y, faction);
    if (!adjacent) continue;
    const centrality =
      1 - Math.min(1, Math.hypot(tile.x - centerX, tile.y - centerY) / maxCenterDistance);
    const resourceBonus =
      RESOURCE_VALUE[tile.resource] * 0.18 + (tile.resource === affinity ? 0.6 : 0);
    const distanceFromHome = Math.abs(tile.x - homeX) / widthSpan;
    const distancePenalty =
      distanceFromHome * (0.42 + profile.expansionRate * 0.14);
    const edgeBonus =
      species === "fox"
        ? (Math.abs(tile.y - centerY) / halfHeight) * 0.35
        : 0;
    const jitter = rng();
    const index = tileIndex(tile.x, tile.y, width);
    let wallAdjacent = 0;
    forEachNeighbor(tile.x, tile.y, width, height, (_nx, _ny, nIndex) => {
      if (state.tiles[nIndex]!.playerInfluence === "wall") wallAdjacent += 1;
    });
    let adjacentBridge = false;
    forEachNeighbor(tile.x, tile.y, width, height, (_nx, _ny, nIndex) => {
      if (state.tiles[nIndex]!.playerInfluence === "bridge") {
        adjacentBridge = true;
      }
    });
    let score =
      centrality * 1.2 +
      resourceBonus +
      jitter * 0.75 -
      tile.fogDepth * 0.2 -
      distancePenalty +
      edgeBonus -
      wallAdjacent * 0.12 +
      (tile.playerInfluence === "bridge" ? 0.8 : 0) +
      (adjacentBridge ? 0.24 : 0);
    if (tile.resource === "water" && starvedWater.has(index)) {
      score -= 1.1;
    }
    if (
      best === null ||
      score > best.score ||
      (score === best.score && index < best.index)
    ) {
      best = { index, x: tile.x, y: tile.y, score };
    }
  }
  return best;
};

const claimTile = (
  state: TerritorySimState,
  candidate: ExpansionCandidate,
  faction: TerritoryFaction,
  rng: () => number,
  clearedFog: ReadonlySet<number>
): void => {
  const tile = state.tiles[candidate.index]!;
  let enemyAdjacent = false;
  forEachNeighbor(tile.x, tile.y, state.width, state.height, (_nx, _ny, index) => {
    if (enemyAdjacent) return;
    const neighbor = state.tiles[index]!;
    if (neighbor.owner !== null && neighbor.owner !== faction) {
      enemyAdjacent = true;
    }
  });

  const profile = profileForFaction(state, faction);
  const warm = clearedFog.has(candidate.index);
  const baseSketchChance = enemyAdjacent ? 0.34 : 0.18;
  const sketchChance = clamp(
    baseSketchChance / Math.max(0.2, profile.holdStrength),
    0.02,
    0.9
  );
  const holdBoost = (profile.holdStrength - 1) * 0.12;
  const becomesSketch = !warm && rng() < sketchChance;
  tile.owner = faction;
  tile.erasedRecently = false;
  tile.fogExposureTicks = 0;
  if (becomesSketch) {
    tile.strength = clamp(0.24 + rng() * 0.14 + holdBoost * 0.5, 0.06, 0.44);
    tile.fogDepth = clamp01(Math.max(tile.fogDepth, 0.55));
  } else {
    tile.strength = clamp(0.54 + rng() * 0.16 + holdBoost, 0.47, 0.98);
    tile.fogDepth = warm ? 0.04 : clamp01(tile.fogDepth * 0.12);
  }
};

const computeClearedFogIndices = (state: TerritorySimState): Set<number> => {
  const cleared = new Set<number>();
  const add = (cx: number, cy: number, radius: number): void => {
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.abs(dx) + Math.abs(dy) > radius) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (!inBounds(x, y, state.width, state.height)) continue;
        cleared.add(tileIndex(x, y, state.width));
      }
    }
  };
  for (const tile of state.tiles) {
    if (tile.playerInfluence === "lantern" || tile.playerInfluence === "garden") {
      add(tile.x, tile.y, 2);
    } else if (tile.playerInfluence === "bridge") {
      add(tile.x, tile.y, 1);
    }
  }
  return cleared;
};

const resolveWinner = (state: TerritorySimState): void => {
  if (state.winner !== null) return;
  const gardenCount = countInfluence(state, "garden");
  if (gardenCount > 0 && state.tension <= 0.22) {
    state.winner = "truce";
    state.phase = "truce";
    return;
  }
  const totalOwned = state.westTileCount + state.eastTileCount;
  if (totalOwned > 0 && state.eastTileCount === 0) {
    state.winner = "west";
    state.phase = "dominant_west";
    return;
  }
  if (totalOwned > 0 && state.westTileCount === 0) {
    state.winner = "east";
    state.phase = "dominant_east";
    return;
  }
  if (totalOwned > 0 && state.tick >= 24) {
    if (state.westTileCount / totalOwned >= 0.65) {
      state.winner = "west";
      state.phase = "dominant_west";
      return;
    }
    if (state.eastTileCount / totalOwned >= 0.65) {
      state.winner = "east";
      state.phase = "dominant_east";
      return;
    }
  }
  if (state.tick >= RESOLUTION_TICK && totalOwned > 0) {
    let westScore = state.westTileCount * 10 + state.westResources * 0.08;
    let eastScore = state.eastTileCount * 10 + state.eastResources * 0.08;
    for (const tile of state.tiles) {
      if (tile.owner === "west") westScore += RESOURCE_VALUE[tile.resource] * 0.5;
      else if (tile.owner === "east") eastScore += RESOURCE_VALUE[tile.resource] * 0.5;
    }
    if (westScore > eastScore + 1) {
      state.winner = "west";
      state.phase = "dominant_west";
    } else if (eastScore > westScore + 1) {
      state.winner = "east";
      state.phase = "dominant_east";
    } else {
      state.winner = "truce";
      state.phase = "truce";
    }
  }
};

const hashUnit = (
  seed: number,
  tick: number,
  index: number,
  salt: number
): number => {
  let hash =
    (Math.floor(seed) ^
      Math.imul(tick + 1, 0x9e3779b1) ^
      Math.imul(index + 1, 0x85ebca6b) ^
      Math.imul(salt + 1, 0xc2b2ae35)) >>>
    0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35) >>> 0;
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
};

interface ContestPush {
  index: number;
  pressure: number;
  faction: TerritoryFaction;
}

/**
 * When unclaimed resource tiles run scarce, both factions may push across one
 * adjacent enemy border tile. Higher resource supply plus stronger local
 * adjacency wins; the sharpest single push each tick lands deterministically.
 */
const resolveBorderContest = (
  state: TerritorySimState,
  starvedWater: ReadonlySet<number>
): void => {
  if (countContactEdges(state) === 0) return;
  const totalResourceTiles = Math.max(
    1,
    state.tiles.filter((tile) => tile.resource !== "none").length
  );
  const claimedResourceTiles = state.tiles.filter(
    (tile) => tile.owner !== null && tile.resource !== "none"
  ).length;
  const unclaimedClaimable = state.tiles.filter(
    (tile) =>
      tile.owner === null &&
      tile.playerInfluence !== "sluice_closed" &&
      (tile.playerInfluence !== "wall" ||
        state.westSpecies === "fox" ||
        state.eastSpecies === "fox")
  ).length;
  const resourceShare = claimedResourceTiles / totalResourceTiles;
  if (resourceShare < 0.55 && unclaimedClaimable > 4) return;
  const scarcity = clamp01(resourceShare);

  const bestFor = (faction: TerritoryFaction): ContestPush | null => {
    const enemy = faction === "west" ? "east" : "west";
    const species = faction === "west" ? state.westSpecies : state.eastSpecies;
    const defenderSpecies =
      faction === "west" ? state.eastSpecies : state.westSpecies;
    const defenderProfile = SPECIES_TERRITORY_PROFILES[defenderSpecies];
    const affinity = SPECIES_TERRITORY_PROFILES[species].favoriteResource;
    const attackerResources =
      faction === "west" ? state.westResources : state.eastResources;
    const defenderResources =
      faction === "west" ? state.eastResources : state.westResources;
    const supplyEdge =
      clamp(
        (attackerResources - defenderResources) /
          Math.max(1, (attackerResources + defenderResources) * 0.5),
        -0.6,
        0.8
      ) * 0.35;
    const attackerCount =
      faction === "west" ? state.westTileCount : state.eastTileCount;
    const defenderCount =
      faction === "west" ? state.eastTileCount : state.westTileCount;
    const territoryEdge = clamp(
      ((attackerCount - defenderCount) /
        Math.max(1, attackerCount + defenderCount)) *
        2.2,
      -0.28,
      0.28
    );
    const globalGardenCalm = Math.min(
      0.2,
      countInfluence(state, "garden") * 0.04
    );
    let best: ContestPush | null = null;

    for (let index = 0; index < state.tiles.length; index += 1) {
      const tile = state.tiles[index]!;
      if (tile.owner !== enemy) continue;
      if (tile.playerInfluence === "wall" || tile.playerInfluence === "garden") {
        continue;
      }
      let adjacentAttackers = 0;
      let attackerSupport = 0;
      let adjacentDefenders = 0;
      let defenderSupport = 0;
      let adjacentGardens = 0;
      forEachNeighbor(tile.x, tile.y, state.width, state.height, (_nx, _ny, nIndex) => {
        const neighbor = state.tiles[nIndex]!;
        if (neighbor.owner === faction) {
          adjacentAttackers += 1;
          attackerSupport += neighbor.strength;
        } else if (neighbor.owner === enemy) {
          adjacentDefenders += 1;
          defenderSupport += neighbor.strength;
        }
        if (neighbor.playerInfluence === "garden") adjacentGardens += 1;
      });
      if (adjacentAttackers === 0) continue;
      attackerSupport /= adjacentAttackers;
      defenderSupport =
        adjacentDefenders > 0 ? defenderSupport / adjacentDefenders : 0;
      const baseYield =
        tile.resource === "water" && starvedWater.has(index)
          ? 0
          : RESOURCE_VALUE[tile.resource] / 4;
      const attack =
        0.2 +
        adjacentAttackers * 0.24 +
        attackerSupport * 0.34 +
        baseYield * (tile.resource === affinity ? 1.4 : 1) * 0.14 +
        supplyEdge +
        territoryEdge +
        scarcity * 0.16 +
        hashUnit(state.seed, state.tick, index, faction === "west" ? 0x51 : 0x6d) *
          0.09 -
        adjacentGardens * 0.28 -
        globalGardenCalm;
      const defense =
        0.42 +
        tile.strength * 0.45 +
        defenderSupport * 0.28 +
        Math.min(1, adjacentDefenders / 3) * 0.12 +
        (defenderProfile.holdStrength - 0.95) * 0.22;
      const pressure = attack - defense;
      if (
        pressure > 0.08 &&
        (best === null ||
          pressure > best.pressure + 1e-9 ||
          (Math.abs(pressure - best.pressure) <= 1e-9 && index < best.index))
      ) {
        best = { index, pressure, faction };
      }
    }
    return best;
  };

  const westPush = bestFor("west");
  const eastPush = bestFor("east");
  let chosen: ContestPush | null = null;
  if (westPush && eastPush) {
    if (Math.abs(westPush.pressure - eastPush.pressure) > 1e-9) {
      chosen = westPush.pressure > eastPush.pressure ? westPush : eastPush;
    } else {
      chosen =
        hashUnit(state.seed, state.tick, westPush.index, 0x3a7) < 0.5
          ? westPush
          : eastPush;
    }
  } else {
    chosen = westPush ?? eastPush;
  }
  if (!chosen) return;
  const tile = state.tiles[chosen.index]!;
  if (tile.owner === null || tile.owner === chosen.faction) return;
  tile.owner = chosen.faction;
  tile.strength = round4(clamp(0.48 + chosen.pressure * 0.2, 0.45, 0.68));
  tile.fogDepth = Math.min(tile.fogDepth, 0.12);
  tile.fogExposureTicks = 0;
  tile.erasedRecently = false;
};

const stepOnce = (input: TerritorySimState): TerritorySimState => {
  const next = cloneState(input);
  next.tick += 1;
  for (const tile of next.tiles) tile.erasedRecently = false;

  // Resolved simulations keep their outcome stable, while time still passes.
  if (next.winner !== null) return next;

  const clearedFog = computeClearedFogIndices(next);
  const starvedWater = computeStarvedWater(next);

  // Persistent warmth from lanterns and gardens clears fog each tick.
  for (const tile of next.tiles) {
    if (tile.playerInfluence === "lantern" || tile.playerInfluence === "garden") {
      clearFogAround(next, tile.x, tile.y, 2, 0.03);
    }
  }
  for (const tile of next.tiles) {
    if (tile.playerInfluence === "bridge") {
      clearFogAround(next, tile.x, tile.y, 1, 0.12);
    }
  }

  // Fog drifts: pigment holds fog back, sketches and blank paper sit in it.
  for (let index = 0; index < next.tiles.length; index += 1) {
    const tile = next.tiles[index]!;
    if (clearedFog.has(index)) {
      tile.fogDepth = Math.min(tile.fogDepth, 0.12);
    } else if (isColored(tile)) {
      tile.fogDepth = clamp01(tile.fogDepth * 0.5 - 0.02);
    } else if (tile.owner !== null) {
      const profile = profileForFaction(next, tile.owner);
      tile.fogDepth = clamp01(
        tile.fogDepth + 0.04 / Math.max(0.5, profile.fogResilience)
      );
    } else {
      tile.fogDepth = clamp01(tile.fogDepth + 0.015);
    }
  }

  // Fog exposure and erasure: an owned sketch in deep fog eventually fades,
  // with resilient species holding their drawings in the fog for longer.
  for (const tile of next.tiles) {
    const inFog = tile.fogDepth > TERRITORY_FOG_THRESHOLD;
    if (!inFog) {
      tile.fogExposureTicks = 0;
      continue;
    }
    if (tile.strength >= TERRITORY_SKETCH_THRESHOLD) {
      tile.fogExposureTicks = 0;
      continue;
    }
    if (tile.owner !== null && tile.strength <= 0) {
      tile.fogExposureTicks = 0;
      continue;
    }
    tile.fogExposureTicks = Math.min(999, tile.fogExposureTicks + 1);
    if (
      isOwnedSketch(tile) &&
      tile.fogExposureTicks >= fogEraseTicksForTile(next, tile)
    ) {
      tile.owner = null;
      tile.strength = 0;
      tile.fogExposureTicks = 0;
      tile.erasedRecently = true;
      next.erasedCount += 1;
    }
  }

  // Expansion: each species spends its own expansion rate on claims, plotting
  // against the same snapshot and resolving collisions by score.
  const westRng = createSeededRng(mixSeed(next.seed, next.tick * 2 + 0x356));
  const eastRng = createSeededRng(mixSeed(next.seed, next.tick * 2 + 0x3e57));
  const westProfile = profileForFaction(next, "west");
  const eastProfile = profileForFaction(next, "east");
  const westClaims = claimsPerTick(westProfile, next.tick);
  const eastClaims = claimsPerTick(eastProfile, next.tick);
  const maxClaims = Math.max(westClaims, eastClaims);
  const first: TerritoryFaction = next.tick % 2 === 0 ? "east" : "west";

  for (let claimRound = 0; claimRound < maxClaims; claimRound += 1) {
    const westChoice =
      claimRound < westClaims
        ? chooseExpansion(next, "west", westRng, starvedWater)
        : null;
    const eastChoice =
      claimRound < eastClaims
        ? chooseExpansion(next, "east", eastRng, starvedWater)
        : null;

    let chosenWest = westChoice;
    let chosenEast = eastChoice;
    if (
      chosenWest !== null &&
      chosenEast !== null &&
      chosenWest.index === chosenEast.index
    ) {
      if (chosenWest.score >= chosenEast.score) chosenEast = null;
      else chosenWest = null;
    }

    const claimFor = (faction: TerritoryFaction): void => {
      const candidate = faction === "west" ? chosenWest : chosenEast;
      if (candidate === null) return;
      if (next.tiles[candidate.index]!.owner !== null) return;
      claimTile(
        next,
        candidate,
        faction,
        faction === "west" ? westRng : eastRng,
        clearedFog
      );
    };
    if (first === "west") {
      claimFor("west");
      claimFor("east");
    } else {
      claimFor("east");
      claimFor("west");
    }
  }

  resolveBorderContest(next, starvedWater);

  // Contested holds firm up according to species hold strength.
  for (const tile of next.tiles) {
    if (tile.owner === null || tile.strength <= 0) continue;
    if (!hasEnemyNeighbor(next, tile)) continue;
    const profile = profileForFaction(next, tile.owner);
    if (isColored(tile)) {
      const cap = Math.min(1, 0.58 + profile.holdStrength * 0.25);
      if (tile.strength < cap) {
        tile.strength = Math.min(
          cap,
          tile.strength + 0.025 * profile.holdStrength
        );
      }
    } else if (isOwnedSketch(tile)) {
      tile.strength = Math.min(
        TERRITORY_SKETCH_THRESHOLD - 0.005,
        tile.strength + 0.012 * profile.holdStrength
      );
    }
  }

  Object.assign(next, recomputeCounts(next));
  next.frontierTileIndices = recomputeFrontier(next);

  const contactEdges = countContactEdges(next);
  const complementarity = computeSpeciesComplementarity(
    westProfile,
    eastProfile
  );
  next.complementarity = complementarity;
  const bordersMeet = contactEdges > 0;
  const landmarkBoost =
    bordersMeet && bordersMeetNearLandmark(next) ? 1.35 : 1;
  const borderSurplus = bordersMeet
    ? complementarity * 0.16 * landmarkBoost
    : 0;

  // Resource harvest accumulates each tick from owned territory, while upkeep
  // grows faster than the land and with distance from home so large empires
  // deplete toward scarcity instead of snowballing. Border-adjacent resource
  // tiles gain a modest emergent surplus when complementary species meet.
  const westIncome = resourceIncome(
    next,
    "west",
    starvedWater,
    borderSurplus
  );
  const eastIncome = resourceIncome(
    next,
    "east",
    starvedWater,
    borderSurplus
  );
  next.westResources = round4(
    clamp(
      next.westResources +
        westIncome -
        computeResourceUpkeep(next.westTileCount) -
        factionDistanceUpkeep(next, "west", westProfile),
      0.04,
      999
    )
  );
  next.eastResources = round4(
    clamp(
      next.eastResources +
        eastIncome -
        computeResourceUpkeep(next.eastTileCount) -
        factionDistanceUpkeep(next, "east", eastProfile),
      0.04,
      999
    )
  );

  // Tension: contact at the frontier plus scarcity of claimed resources.
  const totalResourceTiles = Math.max(
    1,
    next.tiles.filter((tile) => tile.resource !== "none").length
  );
  const claimedResourceTiles = next.tiles.filter(
    (tile) => tile.owner !== null && tile.resource !== "none"
  ).length;
  const stockPerTile =
    (next.westResources + next.eastResources) /
    Math.max(1, next.westTileCount + next.eastTileCount);
  const depletionScarcity = 1 - clamp01(stockPerTile / 0.35);
  const scarcity = clamp01(
    (claimedResourceTiles / totalResourceTiles) * 0.55 +
      depletionScarcity * 0.45
  );
  const gardens = countInfluence(next, "garden");
  const lanterns = countInfluence(next, "lantern");

  let baseTarget = 0;
  if (contactEdges > 0) {
    const contactPressure = Math.min(1, contactEdges / 6);
    baseTarget = Math.min(
      1,
      0.3 + contactPressure * 0.45 + scarcity * 0.25
    );
  } else if (next.westTileCount > 0 && next.eastTileCount > 0) {
    baseTarget = 0.04;
  }
  if (contactEdges > 0) {
    const resourceGap = Math.abs(next.westResources - next.eastResources);
    const resourceTotal = next.westResources + next.eastResources + 1;
    baseTarget += Math.min(0.08, (resourceGap / resourceTotal) * 0.12);
  }

  const gardenRelief = Math.min(2, gardens);
  const lanternRelief = Math.min(0.08, lanterns * 0.02);
  const complementarityCalm = bordersMeet
    ? complementarity * 0.14 * landmarkBoost
    : 0;
  const target = clamp01(
    baseTarget -
      gardenRelief -
      lanternRelief -
      complementarityCalm
  );

  if (target > next.tension) {
    next.tension = clamp01(next.tension + (target - next.tension) * 0.28);
  } else {
    next.tension = clamp01(next.tension + (target - next.tension) * 0.35);
  }
  if (gardens > 0) {
    next.tension = clamp01(next.tension - 0.06 * Math.min(2, gardens));
  }
  if (complementarityCalm > 0) {
    next.tension = clamp01(next.tension - complementarityCalm * 0.45);
  }

  // Phase & outcome.
  resolveWinner(next);
  if (next.winner === null) {
    if (contactEdges > 0 || next.tension >= 0.12) {
      next.phase = "contested";
    } else {
      next.phase = "expanding";
    }
  }

  return next;
};

export const stepTerritorySim = (
  state: TerritorySimState,
  steps = 1
): TerritorySimState => {
  const count = Number.isFinite(steps) ? Math.max(0, Math.floor(steps)) : 1;
  let current = cloneState(state);
  if (count === 0) return current;
  for (let i = 0; i < count; i += 1) {
    current = stepOnce(current);
  }
  return current;
};
