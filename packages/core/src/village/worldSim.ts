/**
 * Agent-Based World Simulator Kernel with Bounded Local Perception, Physical
 * Information Sharing (Gossip), and Online Learning.
 *
 * A deterministic, zero-UI tile simulation: two species factions send agents
 * across a compact paper map. Agents only know tiles they personally observed
 * or heard about from another agent through physical proximity. Beliefs are
 * bounded, reward estimates update by simple EMA, worn roads speed travel,
 * sketches fade in pale fog, and player interventions reshape the ground.
 *
 * Pure data + pure functions only (no React, Three.js, DOM, or platform APIs).
 */

import {
  createSeededRng,
  generateVillagerCohort,
  type AmbitionKind,
  type TemperamentVector,
  type VillagerSpecies,
} from "./personalities";
import {
  SPECIES_TERRITORY_PROFILES,
  TERRITORY_ERASE_TICKS,
  TERRITORY_FOG_THRESHOLD,
  TERRITORY_SKETCH_THRESHOLD,
  computeSpeciesComplementarity,
  type PlayerInfluenceKind,
  type TerritoryPhase,
  type TerritoryResource,
  type TerritoryWinner,
} from "./territory";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type WorldSimFaction = "west" | "east";

export type WorldSimSeason = "bloom" | "high_water" | "winter";

export interface WorldSimTile {
  x: number;
  y: number;
  resource: TerritoryResource;
  /** Remaining resource richness, 0..1. */
  resourceAmount: number;
  /** Physical wear from agent footsteps, 0..1. */
  roadWear: number;
  /** 0..1. High on uncolored/distant paper, cleared by pigment or warmth. */
  fogDepth: number;
  fogExposureTicks: number;
  erasedRecently: boolean;
  owner: null | WorldSimFaction;
  /** 0..1. 0 = blank, <0.45 = pencil sketch, >=0.45 = colored watercolor. */
  strength: number;
  /** Autonomous inland settlement raised from timber/stone; acts as a forward depot & housing. */
  building: null | "cottage" | "depot" | "ruin";
  playerInfluence: PlayerInfluenceKind;
}

export interface AgentTileBelief {
  tileIndex: number;
  seenAtTick: number;
  perceivedResource: TerritoryResource;
  perceivedAmount: number;
  perceivedBlocked: boolean;
  perceivedOwner: null | WorldSimFaction;
  /** 0..1 fog depth observed on this tile. */
  perceivedFog: number;
  /** 0..1 reward estimate updated by EMA: v += alpha * (reward - v). */
  learnedValue: number;
}

export type WorldSimIntent =
  | "explore"
  | "harvest"
  | "return_home"
  | "claim"
  | "socialize"
  | "rest";

export interface WorldSimAgent {
  id: string;
  name: string;
  species: VillagerSpecies;
  faction: WorldSimFaction;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  temperament: TemperamentVector;
  ambition: AmbitionKind;
  energy: number;
  carriedResource: TerritoryResource | null;
  carriedAmount: number;
  intent: WorldSimIntent;
  /** Bounded local mental map: at most 24 freshest/most salient tiles. */
  beliefs: Record<number, AgentTileBelief>;
  lastGossipTick: number;
}

export type WorldSimAction =
  | {
      type: "place_influence";
      x: number;
      y: number;
      influence: PlayerInfluenceKind;
    }
  | {
      type: "reset_matchup";
      westSpecies: VillagerSpecies;
      eastSpecies: VillagerSpecies;
      seed?: number;
    };

export interface WorldSimState {
  seed: number;
  tick: number;
  elapsedSeconds: number;
  width: number;
  height: number;
  westSpecies: VillagerSpecies;
  eastSpecies: VillagerSpecies;
  tiles: WorldSimTile[];
  agents: WorldSimAgent[];
  westResources: number;
  eastResources: number;
  westFood: number;
  eastFood: number;
  westMaterials: number;
  eastMaterials: number;
  westBuildings: number;
  eastBuildings: number;
  ruinsCount: number;
  immigrantsCount: number;
  emigrantsCount: number;
  westTileCount: number;
  eastTileCount: number;
  wornRoadCount: number;
  erasedCount: number;
  gossipExchanges: number;
  tradeExchanges: number;
  raidCount: number;
  season: WorldSimSeason;
  tension: number;
  complementarity: number;
  phase: TerritoryPhase;
  winner: TerritoryWinner;
  topWhisper: string;
}

export interface CreateWorldSimOptions {
  seed?: number;
  width?: number;
  height?: number;
  westSpecies?: VillagerSpecies;
  eastSpecies?: VillagerSpecies;
  agentsPerFaction?: number;
}

// ---------------------------------------------------------------------------
// Constants & deterministic helpers
// ---------------------------------------------------------------------------

export const WORLD_SIM_MAX_BELIEFS = 24;
export const WORLD_SIM_PERCEPTION_RADIUS = 1.8;
export const WORLD_SIM_INITIAL_PERCEPTION_RADIUS = 1.5;
export const WORLD_SIM_GOSSIP_RADIUS = 1.5;
export const WORLD_SIM_LEARNING_ALPHA = 0.35;
export const WORLD_SIM_ROAD_SPEED_BONUS = 0.32;
export const WORLD_SIM_WORN_ROAD_THRESHOLD = 0.15;
export const WORLD_SIM_AGENT_UPKEEP_PER_SECOND = 0.018;
export const WORLD_SIM_TILE_UPKEEP_PER_SECOND = 0.0045;
export const WORLD_SIM_SPAWN_COST = 1.8;
export const WORLD_SIM_SPAWN_RESERVE = 0.6;
export const WORLD_SIM_BUILDING_COST = 1.0;
export const WORLD_SIM_STARVATION_STRENGTH_DECAY = 0.14;
export const WORLD_SIM_STARVATION_MAX_ENERGY = 0.52;
export const WORLD_SIM_MAX_AGENTS_PER_FACTION = 12;
export const WORLD_SIM_SEASON_DURATION = 24;
export const WORLD_SIM_FOG_ENERGY_DRAIN_PER_SECOND = 0.045;
export const WORLD_SIM_FOG_FRONT_DRIFT_CYCLES_PER_SECOND = 0.025;
export const WORLD_SIM_FOG_FRONT_BAND_WIDTH = 0.24;

export const getSeasonForElapsed = (elapsedSeconds: number): WorldSimSeason => {
  const safe = Number.isFinite(elapsedSeconds) && elapsedSeconds >= 0 ? elapsedSeconds : 0;
  const phase = Math.floor(safe / WORLD_SIM_SEASON_DURATION) % 3;
  if (phase === 1) return "high_water";
  if (phase === 2) return "winter";
  return "bloom";
};

const DEFAULT_SEED = 1337;
const DEFAULT_WIDTH = 12;
const DEFAULT_HEIGHT = 8;
const MIN_WIDTH = 4;
const MAX_WIDTH = 32;
const MIN_HEIGHT = 3;
const MAX_HEIGHT = 32;
const DEFAULT_AGENTS_PER_FACTION = 4;
const MAX_AGENTS_PER_FACTION = 8;
const RESOLUTION_TICK = 56;

const AGENT_BASE_SPEED = 1.6; // tiles per second
const HARVEST_RATE = 0.35; // resource units per second
const ROAD_WEAR_PER_TILE = 0.08;
const ROAD_WEAR_DECAY_PER_SECOND = 0.006;
const RESOURCE_REGROW_PER_SECOND = 0.006;
const STARVED_WATER_DECAY_PER_SECOND = 0.08;
const CARRY_RETURN_THRESHOLD = 0.45;
const REST_ENTER_ENERGY = 0.16;
const REST_LEAVE_ENERGY = 0.82;
const TRAVEL_ENERGY_PER_TILE = 0.01;
const REST_RECOVERY_PER_SECOND = 0.09;

const RESOURCE_VALUE: Record<TerritoryResource, number> = {
  timber: 3,
  water: 2,
  meadow: 2,
  stone: 4,
  none: 0,
};

const NEIGHBOR_OFFSETS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const clamp = (value: number, min: number, max: number): number => {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
};

const clamp01 = (value: number): number => clamp(value, 0, 1);

const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

const mixSeed = (seed: number, salt: number): number => {
  let hash = (Math.floor(seed) ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35) >>> 0;
  return (hash ^ (hash >>> 16)) >>> 0;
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

const tileIndex = (x: number, y: number, width: number): number =>
  y * width + x;

const inBounds = (
  x: number,
  y: number,
  width: number,
  height: number
): boolean => x >= 0 && x < width && y >= 0 && y < height;

const triplet = (index: number, width: number): [number, number] => [
  index % width,
  Math.floor(index / width),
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

// ---------------------------------------------------------------------------
// Basic predicates
// ---------------------------------------------------------------------------

const isActiveBuilding = (
  building: WorldSimTile["building"]
): building is "cottage" | "depot" =>
  building === "cottage" || building === "depot";

const isColored = (tile: WorldSimTile): boolean =>
  tile.owner !== null && tile.strength >= TERRITORY_SKETCH_THRESHOLD;

const isOwnedSketch = (tile: WorldSimTile): boolean =>
  tile.owner !== null &&
  tile.strength > 0 &&
  tile.strength < TERRITORY_SKETCH_THRESHOLD;

const isTileBlocked = (
  tile: WorldSimTile,
  starvedWater?: ReadonlySet<number>,
  index?: number,
  season?: WorldSimSeason
): boolean => {
  if (tile.playerInfluence === "wall") return true;
  if (tile.playerInfluence === "sluice_closed") return true;
  if (
    season === "high_water" &&
    tile.resource === "water" &&
    tile.playerInfluence !== "bridge"
  ) {
    return true;
  }
  if (
    starvedWater !== undefined &&
    index !== undefined &&
    starvedWater.has(index)
  ) {
    return true;
  }
  return false;
};

const profileForSpecies = (species: VillagerSpecies) =>
  SPECIES_TERRITORY_PROFILES[species];

const speciesForFaction = (
  state: WorldSimState,
  faction: WorldSimFaction
): VillagerSpecies =>
  faction === "west" ? state.westSpecies : state.eastSpecies;

const profileForFaction = (
  state: WorldSimState,
  faction: WorldSimFaction
) => profileForSpecies(speciesForFaction(state, faction));

const complementarityForSpecies = (
  westSpecies: VillagerSpecies,
  eastSpecies: VillagerSpecies
): number =>
  computeSpeciesComplementarity(
    profileForSpecies(westSpecies),
    profileForSpecies(eastSpecies)
  );

/** Road speed multiplier in [1.0, 1.32] as road wear goes 0 -> 1. */
export const getRoadSpeedMultiplier = (roadWear: number): number => {
  const wear = clamp(Number.isFinite(roadWear) ? roadWear : 0, 0, 1);
  return 1 + wear * WORLD_SIM_ROAD_SPEED_BONUS;
};

// ---------------------------------------------------------------------------
// Cloning
// ---------------------------------------------------------------------------

const cloneBeliefs = (
  beliefs: Record<number, AgentTileBelief>
): Record<number, AgentTileBelief> => {
  const copy: Record<number, AgentTileBelief> = {};
  for (const key of Object.keys(beliefs)) {
    const index = Number(key);
    const belief = beliefs[index];
    if (belief) copy[index] = { ...belief };
  }
  return copy;
};

const cloneAgents = (agents: WorldSimAgent[]): WorldSimAgent[] =>
  agents.map((agent) => ({
    ...agent,
    temperament: { ...agent.temperament },
    beliefs: cloneBeliefs(agent.beliefs),
  }));

const cloneState = (state: WorldSimState): WorldSimState => ({
  ...state,
  tiles: state.tiles.map((tile) => ({ ...tile })),
  agents: cloneAgents(state.agents),
});

// ---------------------------------------------------------------------------
// Beliefs
// ---------------------------------------------------------------------------

const initialLearnedValue = (
  tile: WorldSimTile,
  blocked: boolean
): number => {
  if (blocked || tile.resource === "none") return 0;
  return round4(clamp01(0.4 + 0.4 * tile.resourceAmount));
};

const enforceBeliefLimit = (agent: WorldSimAgent): void => {
  const keys = Object.keys(agent.beliefs).map((key) => Number(key));
  if (keys.length <= WORLD_SIM_MAX_BELIEFS) return;
  const salience = (belief: AgentTileBelief): number =>
    belief.learnedValue * 0.7 + belief.perceivedAmount * 0.3;
  keys.sort((a, b) => {
    const beliefA = agent.beliefs[a]!;
    const beliefB = agent.beliefs[b]!;
    if (beliefB.seenAtTick !== beliefA.seenAtTick) {
      return beliefB.seenAtTick - beliefA.seenAtTick;
    }
    const salienceDiff = salience(beliefB) - salience(beliefA);
    if (Math.abs(salienceDiff) > 1e-9) return salienceDiff;
    return a - b;
  });
  const kept: Record<number, AgentTileBelief> = {};
  for (let i = 0; i < WORLD_SIM_MAX_BELIEFS; i += 1) {
    const index = keys[i];
    if (index === undefined) break;
    kept[index] = agent.beliefs[index]!;
  }
  agent.beliefs = kept;
};

const senseAgent = (
  state: WorldSimState,
  agent: WorldSimAgent,
  starvedWater: ReadonlySet<number> | undefined,
  radius: number,
  tick: number
): void => {
  const minX = Math.max(0, Math.floor(agent.x - radius));
  const maxX = Math.min(state.width - 1, Math.ceil(agent.x + radius));
  const minY = Math.max(0, Math.floor(agent.y - radius));
  const maxY = Math.min(state.height - 1, Math.ceil(agent.y + radius));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const distance = Math.hypot(x - agent.x, y - agent.y);
      if (distance > radius + 1e-9) continue;
      const index = tileIndex(x, y, state.width);
      const tile = state.tiles[index]!;
      const blocked = isTileBlocked(tile, starvedWater, index, state.season);
      const existing = agent.beliefs[index];
      let learned = existing ? existing.learnedValue : initialLearnedValue(tile, blocked);
      const barren =
        blocked ||
        tile.resource === "none" ||
        tile.resourceAmount <= 0.02 ||
        tile.playerInfluence === "sluice_closed";
      if (existing && barren) {
        learned = clamp01(
          existing.learnedValue +
            WORLD_SIM_LEARNING_ALPHA * (0 - existing.learnedValue)
        );
      } else if (!existing) {
        learned = initialLearnedValue(tile, blocked);
      }
      agent.beliefs[index] = {
        tileIndex: index,
        seenAtTick: tick,
        perceivedResource: tile.resource,
        perceivedAmount:
          tile.resource === "none" ? 0 : round4(clamp01(tile.resourceAmount)),
        perceivedBlocked: blocked,
        perceivedOwner: tile.owner,
        perceivedFog: round4(clamp01(tile.fogDepth)),
        learnedValue: round4(clamp01(learned)),
      };
    }
  }
};

const updateBeliefReward = (
  state: WorldSimState,
  agent: WorldSimAgent,
  index: number,
  reward: number,
  tile: WorldSimTile,
  blocked: boolean
): void => {
  const existing = agent.beliefs[index];
  const prior =
    existing?.learnedValue ?? initialLearnedValue(tile, blocked);
  const learned = clamp01(
    prior + WORLD_SIM_LEARNING_ALPHA * (clamp01(reward) - prior)
  );
  agent.beliefs[index] = {
    tileIndex: index,
    seenAtTick: state.tick,
    perceivedResource: tile.resource,
    perceivedAmount:
      tile.resource === "none" ? 0 : round4(clamp01(tile.resourceAmount)),
    perceivedBlocked: blocked,
    perceivedOwner: tile.owner,
    perceivedFog: round4(clamp01(tile.fogDepth)),
    learnedValue: round4(learned),
  };
};

const mergeBeliefs = (
  source: Record<number, AgentTileBelief>,
  target: WorldSimAgent
): number => {
  let transferred = 0;
  for (const key of Object.keys(source)) {
    const index = Number(key);
    const incoming = source[index];
    if (!incoming) continue;
    const existing = target.beliefs[index];
    if (!existing || incoming.seenAtTick > existing.seenAtTick) {
      target.beliefs[index] = { ...incoming };
      transferred += 1;
    }
  }
  return transferred;
};

// ---------------------------------------------------------------------------
// World generation
// ---------------------------------------------------------------------------

const generateResource = (
  x: number,
  y: number,
  width: number,
  height: number,
  rng: () => number
): TerritoryResource => {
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

const createAgent = (
  cohortEntry: {
    id: string;
    name: string;
    temperament: TemperamentVector;
    ambition: AmbitionKind;
  },
  faction: WorldSimFaction,
  species: VillagerSpecies,
  index: number,
  positionX: number,
  positionY: number
): WorldSimAgent => ({
  id: `${faction}-${index + 1}`,
  name: cohortEntry.name,
  species,
  faction,
  x: positionX,
  y: positionY,
  targetX: positionX,
  targetY: positionY,
  temperament: { ...cohortEntry.temperament },
  ambition: cohortEntry.ambition,
  energy: 1,
  carriedResource: null,
  carriedAmount: 0,
  intent: "explore",
  beliefs: {},
  lastGossipTick: 0,
});

const computeWornRoadCount = (tiles: WorldSimTile[]): number => {
  let count = 0;
  for (const tile of tiles) {
    if (tile.roadWear >= WORLD_SIM_WORN_ROAD_THRESHOLD) count += 1;
  }
  return count;
};

const countOwned = (
  tiles: WorldSimTile[]
): { westTileCount: number; eastTileCount: number } => {
  let westTileCount = 0;
  let eastTileCount = 0;
  for (const tile of tiles) {
    if (tile.owner === "west") westTileCount += 1;
    else if (tile.owner === "east") eastTileCount += 1;
  }
  return { westTileCount, eastTileCount };
};

const countBuildings = (
  tiles: WorldSimTile[]
): {
  westBuildings: number;
  eastBuildings: number;
  ruinsCount: number;
} => {
  let westBuildings = 0;
  let eastBuildings = 0;
  let ruinsCount = 0;
  for (const tile of tiles) {
    if (tile.building === "ruin") {
      ruinsCount += 1;
    } else if (isActiveBuilding(tile.building)) {
      if (tile.owner === "west") westBuildings += 1;
      else if (tile.owner === "east") eastBuildings += 1;
    }
  }
  return { westBuildings, eastBuildings, ruinsCount };
};

const degradeBuilding = (state: WorldSimState, tile: WorldSimTile): void => {
  if (!isActiveBuilding(tile.building)) return;
  if (tile.owner === "west") {
    state.westBuildings = Math.max(0, state.westBuildings - 1);
  } else if (tile.owner === "east") {
    state.eastBuildings = Math.max(0, state.eastBuildings - 1);
  }
  tile.building = "ruin";
  state.ruinsCount += 1;
};

const countInfluence = (
  state: WorldSimState,
  kind: PlayerInfluenceKind
): number => {
  let count = 0;
  for (const tile of state.tiles) {
    if (tile.playerInfluence === kind) count += 1;
  }
  return count;
};

const countContactEdges = (state: WorldSimState): number => {
  const { width, height, tiles } = state;
  let edges = 0;
  for (const tile of tiles) {
    if (tile.owner === null) continue;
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

const computeStarvedWater = (state: WorldSimState): Set<number> => {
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

// ---------------------------------------------------------------------------
// Signals
// ---------------------------------------------------------------------------

const deriveSignals = (state: WorldSimState): void => {
  const counts = countOwned(state.tiles);
  state.westTileCount = counts.westTileCount;
  state.eastTileCount = counts.eastTileCount;
  const buildingCounts = countBuildings(state.tiles);
  state.westBuildings = buildingCounts.westBuildings;
  state.eastBuildings = buildingCounts.eastBuildings;
  state.ruinsCount = buildingCounts.ruinsCount;
  state.wornRoadCount = computeWornRoadCount(state.tiles);
  state.complementarity = round4(
    complementarityForSpecies(state.westSpecies, state.eastSpecies)
  );

  const contactEdges = countContactEdges(state);
  const totalResourceTiles = Math.max(
    1,
    state.tiles.filter((tile) => tile.resource !== "none").length
  );
  const claimedResourceTiles = state.tiles.filter(
    (tile) => tile.owner !== null && tile.resource !== "none"
  ).length;
  const resourceScarcity = 1 - claimedResourceTiles / totalResourceTiles;
  const stockPerTile =
    (state.westResources + state.eastResources) /
    Math.max(1, state.westTileCount + state.eastTileCount);
  const depletionScarcity = 1 - clamp01(stockPerTile / 0.35);
  const scarcity = clamp01(
    resourceScarcity * 0.5 + depletionScarcity * 0.5
  );

  const gardens = countInfluence(state, "garden");
  const lanterns = countInfluence(state, "lantern");

  let target = 0;
  if (contactEdges > 0) {
    const contactPressure = Math.min(1, contactEdges / 8);
    target = 0.24 + contactPressure * 0.46 + scarcity * 0.22;
    target -= state.complementarity * 0.12;
  } else if (state.westTileCount > 0 && state.eastTileCount > 0) {
    target = 0.02 + scarcity * 0.06;
  }
  target -= Math.min(0.24, gardens * 0.08);
  target -= Math.min(0.06, lanterns * 0.015);
  const targetClamped = clamp01(target);
  const blend = targetClamped > state.tension ? 0.3 : 0.36;
  let tension = clamp01(
    state.tension + (targetClamped - state.tension) * blend
  );
  if (gardens > 0) {
    tension = clamp01(tension - 0.035 * Math.min(2, gardens));
  }
  state.tension = round4(tension);

  const totalOwned = state.westTileCount + state.eastTileCount;
  let winner: TerritoryWinner = null;
  let phase: TerritoryPhase = "expanding";
  if (gardens > 0 && state.tension <= 0.22) {
    winner = "truce";
    phase = "truce";
  } else if (totalOwned > 0 && state.eastTileCount === 0) {
    winner = "west";
    phase = "dominant_west";
  } else if (totalOwned > 0 && state.westTileCount === 0) {
    winner = "east";
    phase = "dominant_east";
  } else if (totalOwned > 0 && state.tick >= 24) {
    const westShare = state.westTileCount / totalOwned;
    if (westShare >= 0.65) {
      winner = "west";
      phase = "dominant_west";
    } else if (1 - westShare >= 0.65) {
      winner = "east";
      phase = "dominant_east";
    }
  }
  if (winner === null && state.tick >= RESOLUTION_TICK && totalOwned > 0) {
    let westScore = state.westTileCount * 10 + state.westResources * 0.08;
    let eastScore = state.eastTileCount * 10 + state.eastResources * 0.08;
    for (const tile of state.tiles) {
      if (tile.owner === "west") {
        westScore += RESOURCE_VALUE[tile.resource] * 0.5;
      } else if (tile.owner === "east") {
        eastScore += RESOURCE_VALUE[tile.resource] * 0.5;
      }
    }
    if (westScore > eastScore + 1) {
      winner = "west";
      phase = "dominant_west";
    } else if (eastScore > westScore + 1) {
      winner = "east";
      phase = "dominant_east";
    } else {
      winner = "truce";
      phase = "truce";
    }
  }
  if (winner === null) {
    if (contactEdges > 0 || state.tension >= 0.12) phase = "contested";
    else phase = "expanding";
  }
  state.winner = winner;
  state.phase = phase;

  let erasedNow = 0;
  for (const tile of state.tiles) {
    if (tile.erasedRecently) erasedNow += 1;
  }
  if (erasedNow > 0) {
    state.topWhisper = `The pale fog erased ${erasedNow} fading sketch${erasedNow === 1 ? "" : "es"} from the page.`;
  } else if (state.tension >= 0.65) {
    state.topWhisper = "Ink presses against ink along the contested middle.";
  } else if (state.phase === "truce") {
    state.topWhisper = "The gardens hold the meadow in a gentle truce.";
  } else if (state.wornRoadCount > 0 && state.gossipExchanges > 0) {
    state.topWhisper = "Worn paths carry whispers between both banks.";
  } else if (state.gossipExchanges > 0) {
    state.topWhisper = "Neighbors trade fresh news along the lanes.";
  } else if (state.westTileCount > state.eastTileCount * 1.25) {
    state.topWhisper = "West pigment spreads steadily across the paper.";
  } else if (state.eastTileCount > state.westTileCount * 1.25) {
    state.topWhisper = "East pigment spreads steadily across the paper.";
  } else if (state.wornRoadCount > 0) {
    state.topWhisper = "Soft roads begin to show beneath busy feet.";
  } else {
    state.topWhisper =
      "Two species wake on opposite banks of the blank paper.";
  }
};

// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------

export const createWorldSim = (
  options: CreateWorldSimOptions = {}
): WorldSimState => {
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
  const agentsPerFaction = clamp(
    Math.floor(options.agentsPerFaction ?? DEFAULT_AGENTS_PER_FACTION),
    1,
    MAX_AGENTS_PER_FACTION
  );

  const rng = createSeededRng(mixSeed(seed, 0x7e7710));
  const centerX = (width - 1) / 2;
  const centerY = (height - 1) / 2;
  const maxCenterDistance = Math.hypot(centerX, centerY) || 1;

  const tiles: WorldSimTile[] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const resource = generateResource(x, y, width, height, rng);
      const amountRoll = rng();
      const resourceAmount =
        resource === "none"
          ? 0
          : round4(clamp01(0.42 + amountRoll * 0.5));
      const centrality =
        1 -
        Math.min(1, Math.hypot(x - centerX, y - centerY) / maxCenterDistance);
      const isWestStarter = x === 0;
      const isEastStarter = x === width - 1;

      if (isWestStarter || isEastStarter) {
        const owner: WorldSimFaction = isWestStarter ? "west" : "east";
        const colorRoll = rng();
        const fogRoll = rng();
        tiles.push({
          x,
          y,
          resource,
          resourceAmount,
          roadWear: 0,
          owner,
          strength: round4(0.72 + colorRoll * 0.2),
          building: null,
          fogDepth: round4(0.03 + fogRoll * 0.08),
          fogExposureTicks: 0,
          erasedRecently: false,
          playerInfluence: "none",
        });
      } else {
        const fogRoll = rng();
        tiles.push({
          x,
          y,
          resource,
          resourceAmount,
          roadWear: 0,
          owner: null,
          strength: 0,
          building: null,
          fogDepth: round4(clamp01(0.56 + centrality * 0.31 + fogRoll * 0.08)),
          fogExposureTicks: 0,
          erasedRecently: false,
          playerInfluence: "none",
        });
      }
    }
  }

  const totalAgents = agentsPerFaction * 2;
  const cohort = generateVillagerCohort(
    mixSeed(seed, 0xa9e17),
    totalAgents,
    "balanced_storybook"
  );

  const agents: WorldSimAgent[] = [];
  const rowFor = (i: number): number => {
    if (agentsPerFaction <= 1) return Math.floor((height - 1) / 2);
    return Math.round((i * (height - 1)) / (agentsPerFaction - 1));
  };
  for (let i = 0; i < agentsPerFaction; i += 1) {
    const entry = cohort[i] ?? cohort[0]!;
    const agent = createAgent(
      entry,
      "west",
      westSpecies,
      i,
      0,
      rowFor(i)
    );
    agents.push(agent);
  }
  for (let i = 0; i < agentsPerFaction; i += 1) {
    const entry = cohort[agentsPerFaction + i] ?? cohort[0]!;
    const agent = createAgent(
      entry,
      "east",
      eastSpecies,
      i,
      width - 1,
      rowFor(i)
    );
    agents.push(agent);
  }

  const state: WorldSimState = {
    seed,
    tick: 0,
    elapsedSeconds: 0,
    width,
    height,
    westSpecies,
    eastSpecies,
    tiles,
    agents,
    westResources: 1.5,
    eastResources: 1.5,
    westFood: 0.9,
    eastFood: 0.9,
    westMaterials: 0.6,
    eastMaterials: 0.6,
    westBuildings: 0,
    eastBuildings: 0,
    ruinsCount: 0,
    immigrantsCount: 0,
    emigrantsCount: 0,
    westTileCount: 0,
    eastTileCount: 0,
    wornRoadCount: 0,
    erasedCount: 0,
    gossipExchanges: 0,
    tradeExchanges: 0,
    raidCount: 0,
    season: "bloom",
    tension: 0,
    complementarity: complementarityForSpecies(westSpecies, eastSpecies),
    phase: "expanding",
    winner: null,
    topWhisper: "Two species wake on opposite banks of the blank paper.",
  };

  // Initial perception is strictly local: only the starting neighborhood.
  for (const agent of state.agents) {
    senseAgent(
      state,
      agent,
      undefined,
      WORLD_SIM_INITIAL_PERCEPTION_RADIUS,
      0
    );
    enforceBeliefLimit(agent);
  }

  deriveSignals(state);
  return state;
};

// ---------------------------------------------------------------------------
// Player interventions
// ---------------------------------------------------------------------------

const clearFogAround = (
  state: WorldSimState,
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

const applyInfluence = (
  state: WorldSimState,
  x: number,
  y: number,
  influence: PlayerInfluenceKind
): void => {
  if (!inBounds(x, y, state.width, state.height)) return;
  const tile = state.tiles[tileIndex(x, y, state.width)]!;
  tile.playerInfluence = influence;
  if (influence === "wall") {
    tile.owner = null;
    tile.strength = 0;
    tile.fogExposureTicks = 0;
    tile.erasedRecently = false;
    tile.fogDepth = Math.max(tile.fogDepth, 0.5);
  } else if (influence === "lantern") {
    clearFogAround(state, x, y, 2, 0.03);
  } else if (influence === "garden") {
    clearFogAround(state, x, y, 2, 0.03);
  } else if (influence === "bridge") {
    clearFogAround(state, x, y, 1, 0.12);
  } else if (influence === "sluice_closed") {
    tile.fogExposureTicks = 0;
  }
};

const applyActions = (
  state: WorldSimState,
  actions: WorldSimAction[]
): WorldSimState => {
  let current = state;
  for (const action of actions) {
    if (action.type === "reset_matchup") {
      current = createWorldSim({
        seed: action.seed ?? current.seed,
        width: current.width,
        height: current.height,
        westSpecies: action.westSpecies,
        eastSpecies: action.eastSpecies,
        agentsPerFaction: Math.max(
          1,
          current.agents.filter((agent) => agent.faction === "west").length
        ),
      });
    } else if (action.type === "place_influence") {
      applyInfluence(current, action.x, action.y, action.influence);
    }
  }
  return current;
};

// ---------------------------------------------------------------------------
// Environment pass
// ---------------------------------------------------------------------------

const fogFrontSeasonStrength = (season: WorldSimSeason): number =>
  season === "winter" ? 1 : season === "high_water" ? 0.85 : 0.5;

/**
 * Deterministic drifting mist front: a smooth diagonal band whose center
 * wraps across the map over elapsedSeconds, seeded per world. Returns 0..1.
 */
const fogFrontIntensity = (
  state: WorldSimState,
  x: number,
  y: number
): number => {
  const spanX = Math.max(1, state.width - 1);
  const spanY = Math.max(1, state.height - 1);
  const along = (x / spanX) * 0.7 + (y / spanY) * 0.3;
  const seedPhase = hashUnit(state.seed, 0, 0, 0x9f0);
  const center =
    (seedPhase +
      state.elapsedSeconds * WORLD_SIM_FOG_FRONT_DRIFT_CYCLES_PER_SECOND) %
    1;
  let delta = along - center;
  if (delta > 0.5) delta -= 1;
  else if (delta < -0.5) delta += 1;
  const normalized = clamp01(
    1 - Math.abs(delta) / WORLD_SIM_FOG_FRONT_BAND_WIDTH
  );
  const smooth = normalized * normalized * (3 - 2 * normalized);
  return smooth * fogFrontSeasonStrength(state.season);
};

const environmentPass = (
  state: WorldSimState,
  dt: number
): ReadonlySet<number> => {
  for (const tile of state.tiles) tile.erasedRecently = false;
  const starvedWater = computeStarvedWater(state);

  // Persistent warmth from lanterns and gardens clears fog each tick.
  const clearedFog = new Set<number>();
  const addCleared = (cx: number, cy: number, radius: number): void => {
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.abs(dx) + Math.abs(dy) > radius) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (!inBounds(x, y, state.width, state.height)) continue;
        clearedFog.add(tileIndex(x, y, state.width));
      }
    }
  };
  for (const tile of state.tiles) {
    if (
      tile.playerInfluence === "lantern" ||
      tile.playerInfluence === "garden"
    ) {
      clearFogAround(state, tile.x, tile.y, 2, 0.03);
      addCleared(tile.x, tile.y, 2);
    } else if (tile.playerInfluence === "bridge") {
      clearFogAround(state, tile.x, tile.y, 1, 0.12);
      addCleared(tile.x, tile.y, 1);
    }
  }

  const gardenIndices: number[] = [];
  for (let index = 0; index < state.tiles.length; index += 1) {
    const tile = state.tiles[index]!;
    if (tile.playerInfluence === "garden") gardenIndices.push(index);
  }

  for (let index = 0; index < state.tiles.length; index += 1) {
    const tile = state.tiles[index]!;

    // Slow road-wear decay.
    if (tile.roadWear > 0) {
      tile.roadWear = round4(
        clamp01(tile.roadWear - ROAD_WEAR_DECAY_PER_SECOND * dt)
      );
    }

    // Resource regrowth, held back by sluice starvation.
    if (tile.resource !== "none") {
      if (starvedWater.has(index)) {
        tile.resourceAmount = round4(
          clamp01(tile.resourceAmount - STARVED_WATER_DECAY_PER_SECOND * dt)
        );
      } else {
        let gardenAdjacency = 0;
        for (const gardenIndex of gardenIndices) {
          const [gx, gy] = triplet(gardenIndex, state.width);
          if (Math.abs(gx - tile.x) + Math.abs(gy - tile.y) <= 1) {
            gardenAdjacency += 1;
          }
        }
        const seasonRegrowMult =
          state.season === "winter"
            ? 0
            : state.season === "high_water" && tile.resource === "meadow"
              ? 2
              : 1;
        const regrowth =
          RESOURCE_REGROW_PER_SECOND *
          dt *
          seasonRegrowMult *
          (1 + Math.min(2, gardenAdjacency) * 0.75);
        tile.resourceAmount = round4(
          clamp01(tile.resourceAmount + regrowth)
        );
      }
    }

    // Fog drifts: pigment holds fog back, sketches and blank paper sit in it.
    const fogSeasonMult = state.season === "winter" ? 1.5 : 1;
    if (clearedFog.has(index)) {
      tile.fogDepth = Math.min(tile.fogDepth, 0.12);
    } else {
      if (isColored(tile)) {
        tile.fogDepth = round4(clamp01(tile.fogDepth * 0.5 - 0.02));
      } else if (tile.owner !== null) {
        const profile = profileForFaction(state, tile.owner);
        tile.fogDepth = round4(
          clamp01(
            tile.fogDepth +
              ((0.04 * fogSeasonMult) / Math.max(0.5, profile.fogResilience)) *
                dt
          )
        );
      } else {
        tile.fogDepth = round4(
          clamp01(tile.fogDepth + 0.015 * fogSeasonMult * dt)
        );
      }

      // The drifting mist front presses extra fog into exposed tiles; pigment
      // without a building still feels a mild chill.
      const frontIntensity = fogFrontIntensity(state, tile.x, tile.y);
      if (frontIntensity > 0) {
        if (isColored(tile)) {
          if (!isActiveBuilding(tile.building)) {
            tile.fogDepth = round4(
              clamp01(tile.fogDepth + 0.03 * frontIntensity * dt)
            );
          }
        } else {
          tile.fogDepth = round4(
            clamp01(tile.fogDepth + 0.08 * frontIntensity * dt)
          );
        }
      }
    }

    // Abandoned or deeply fogged buildings slump into ruins.
    const inFog = tile.fogDepth > TERRITORY_FOG_THRESHOLD;
    if (
      isActiveBuilding(tile.building) &&
      (tile.owner === null || (inFog && tile.strength < 0.25))
    ) {
      degradeBuilding(state, tile);
    }

    // Fog exposure & erasure of uncolored sketches, protected by warmth.
    if (
      !inFog ||
      tile.strength >= TERRITORY_SKETCH_THRESHOLD ||
      !isOwnedSketch(tile) ||
      clearedFog.has(index)
    ) {
      tile.fogExposureTicks = 0;
      continue;
    }
    tile.fogExposureTicks = Math.min(999, tile.fogExposureTicks + 1);
    if (
      tile.strength < TERRITORY_SKETCH_THRESHOLD &&
      tile.fogExposureTicks >= TERRITORY_ERASE_TICKS
    ) {
      degradeBuilding(state, tile);
      tile.owner = null;
      tile.strength = 0;
      tile.fogExposureTicks = 0;
      tile.erasedRecently = true;
      state.erasedCount += 1;
    }
  }

  return starvedWater;
};

// ---------------------------------------------------------------------------
// Agent decision & action helpers
// ---------------------------------------------------------------------------

const currentTileIndex = (
  state: WorldSimState,
  agent: WorldSimAgent
): number => {
  const x = clamp(Math.round(agent.x), 0, state.width - 1);
  const y = clamp(Math.round(agent.y), 0, state.height - 1);
  return tileIndex(x, y, state.width);
};

const pickHarvestBelief = (
  state: WorldSimState,
  agent: WorldSimAgent,
  agentIndex: number,
  starvedWater: ReadonlySet<number>
): AgentTileBelief | null => {
  const profile = profileForSpecies(agent.species);
  const candidates: { belief: AgentTileBelief; weight: number }[] = [];
  const keys = Object.keys(agent.beliefs)
    .map((key) => Number(key))
    .sort((a, b) => a - b);
  for (const index of keys) {
    const belief = agent.beliefs[index];
    if (!belief) continue;
    if (belief.perceivedBlocked) continue;
    if (belief.perceivedResource === "none") continue;
    if (belief.perceivedAmount <= 0.02 && belief.learnedValue <= 0.05) continue;
    if (starvedWater.has(index)) continue;
    if (belief.learnedValue <= 0.02 && belief.perceivedAmount <= 0.02) continue;
    const coords = decomposeTileIndex(index, state.width);
    // Don't re-select a nearly exhausted tile underfoot; move on to hunt.
    if (
      coords.x === Math.round(agent.x) &&
      coords.y === Math.round(agent.y) &&
      belief.perceivedAmount <= 0.06
    ) {
      continue;
    }
    const affinity = profile.favoriteResource === belief.perceivedResource ? 1.45 : 1;
    const freshness = Math.max(0.4, 1 - (state.tick - belief.seenAtTick) * 0.004);
    const fogPenalty =
      belief.perceivedFog > TERRITORY_FOG_THRESHOLD
        ? clamp(0.28 * profile.fogResilience, 0.15, 0.65)
        : 1;
    const edgePenalty =
      coords.x === 0 || coords.x === state.width - 1 ? 0.55 : 1;
    const weight =
      (0.08 + belief.learnedValue * belief.learnedValue) *
      affinity *
      freshness *
      fogPenalty *
      edgePenalty *
      (0.5 + 0.5 * belief.perceivedAmount);
    if (weight > 0) candidates.push({ belief, weight });
  }
  if (candidates.length === 0) return null;
  let total = 0;
  for (const candidate of candidates) total += candidate.weight;
  if (total <= 0) return null;
  const unit = hashUnit(state.seed, state.tick, agentIndex, 0x11);
  let cursor = unit * total;
  for (const candidate of candidates) {
    cursor -= candidate.weight;
    if (cursor < 0) return candidate.belief;
  }
  return candidates[candidates.length - 1]!.belief;
};

const decomposeTileIndex = (
  index: number,
  width: number
): { x: number; y: number } => ({
  x: index % width,
  y: Math.floor(index / width),
});

const findNearestClearTile = (
  state: WorldSimState,
  agent: WorldSimAgent
): { x: number; y: number } => {
  let bestX = agent.faction === "west" ? 0 : state.width - 1;
  let bestY = clamp(Math.round(agent.y), 0, state.height - 1);
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const key of Object.keys(agent.beliefs)) {
    const index = Number(key);
    const belief = agent.beliefs[index];
    if (!belief || belief.perceivedBlocked) continue;
    if (belief.perceivedFog > TERRITORY_FOG_THRESHOLD) continue;
    const coords = decomposeTileIndex(index, state.width);
    const dist = Math.hypot(coords.x - agent.x, coords.y - agent.y);
    const ownedBonus = belief.perceivedOwner === agent.faction ? 2.5 : 0;
    const score = ownedBonus - dist;
    if (score > bestScore) {
      bestScore = score;
      bestX = coords.x;
      bestY = coords.y;
    }
  }
  return { x: bestX, y: bestY };
};

const isFoodResource = (resource: TerritoryResource | null): boolean =>
  resource === "meadow" || resource === "water";

const findNearestDropoff = (
  state: WorldSimState,
  agent: WorldSimAgent
): { x: number; y: number } => {
  const homeX = agent.faction === "west" ? 0 : state.width - 1;
  let bestX = homeX;
  let bestY = clamp(Math.round(agent.y), 0, state.height - 1);
  let bestDist = Math.hypot(bestX - agent.x, bestY - agent.y);

  for (const tile of state.tiles) {
    if (tile.owner !== agent.faction || !isActiveBuilding(tile.building)) continue;
    const dist = Math.hypot(tile.x - agent.x, tile.y - agent.y);
    if (dist < bestDist) {
      bestDist = dist;
      bestX = tile.x;
      bestY = tile.y;
    }
  }
  return { x: bestX, y: bestY };
};

const depositCarry = (state: WorldSimState, agent: WorldSimAgent): void => {
  const deposit = agent.carriedAmount;
  if (deposit <= 0) {
    agent.carriedAmount = 0;
    agent.carriedResource = null;
    return;
  }
  const asFood = isFoodResource(agent.carriedResource);
  if (agent.faction === "west") {
    if (asFood) {
      state.westFood = round4(clamp(state.westFood + deposit, 0, 999));
    } else {
      state.westMaterials = round4(clamp(state.westMaterials + deposit, 0, 999));
    }
    state.westResources = round4(clamp(state.westFood + state.westMaterials, 0, 999));
  } else {
    if (asFood) {
      state.eastFood = round4(clamp(state.eastFood + deposit, 0, 999));
    } else {
      state.eastMaterials = round4(clamp(state.eastMaterials + deposit, 0, 999));
    }
    state.eastResources = round4(clamp(state.eastFood + state.eastMaterials, 0, 999));
  }
  agent.carriedAmount = 0;
  agent.carriedResource = null;
};

const decideNext = (
  state: WorldSimState,
  agent: WorldSimAgent,
  agentIndex: number,
  starvedWater: ReadonlySet<number>
): void => {
  const { width, height } = state;
  const profile = profileForSpecies(agent.species);
  const currentTile = state.tiles[currentTileIndex(state, agent)]!;
  const inDeepFog = currentTile.fogDepth > TERRITORY_FOG_THRESHOLD;

  if (
    agent.carriedResource !== null &&
    (agent.carriedAmount >= CARRY_RETURN_THRESHOLD ||
      agent.energy < 0.28)
  ) {
    const dropoff = findNearestDropoff(state, agent);
    agent.intent = "return_home";
    agent.targetX = dropoff.x;
    agent.targetY = dropoff.y;
    return;
  }

  if (agent.energy <= REST_ENTER_ENERGY) {
    if (inDeepFog) {
      // Never camp in deep fog: retreat to the nearest known warm/clear tile first.
      const shelter = findNearestClearTile(state, agent);
      agent.intent = "return_home";
      agent.targetX = shelter.x;
      agent.targetY = shelter.y;
      return;
    }
    agent.intent = "rest";
    agent.targetX = Math.round(agent.x);
    agent.targetY = Math.round(agent.y);
    return;
  }

  // If chilled in deep fog with moderate/low energy, pull back to clear ground.
  if (inDeepFog && agent.energy < 0.55) {
    const shelter = findNearestClearTile(state, agent);
    agent.intent = "explore";
    agent.targetX = shelter.x;
    agent.targetY = shelter.y;
    return;
  }

  const harvestBelief = pickHarvestBelief(
    state,
    agent,
    agentIndex,
    starvedWater
  );
  if (harvestBelief !== null) {
    const coords = decomposeTileIndex(harvestBelief.tileIndex, width);
    // Avoid trivially re-targeting a depleted tile that is already underfoot.
    if (
      coords.x === Math.round(agent.x) &&
      coords.y === Math.round(agent.y) &&
      harvestBelief.perceivedAmount <= 0.02 &&
      harvestBelief.learnedValue <= 0.05
    ) {
      // fall through to explore
    } else {
      agent.intent = "harvest";
      agent.targetX = coords.x;
      agent.targetY = coords.y;
      return;
    }
  }

  // Social agents occasionally pause to seek a nearby neighbor.
  if (agent.temperament.sociability > 0.4) {
    let nearest: WorldSimAgent | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (let i = 0; i < state.agents.length; i += 1) {
      if (i === agentIndex) continue;
      const other = state.agents[i]!;
      const distance = Math.hypot(other.x - agent.x, other.y - agent.y);
      if (distance > 0.01 && distance < 2.5 && distance < nearestDistance) {
        nearest = other;
        nearestDistance = distance;
      }
    }
    if (
      nearest !== null &&
      hashUnit(state.seed, state.tick, agentIndex, 0x33) < 0.3
    ) {
      agent.intent = "socialize";
      agent.targetX = Math.round(nearest.x);
      agent.targetY = Math.round(nearest.y);
      return;
    }
  }

  // Explore unknown paper: move generally toward richer center with jitter.
  const baseAngle = agent.faction === "west" ? 0 : Math.PI;
  const jitter =
    (hashUnit(state.seed, state.tick, agentIndex, 0x22) - 0.5) * 1.8;
  const angle = baseAngle + jitter;
  const step = 2.5 + hashUnit(state.seed, state.tick, agentIndex, 0x44) * 1.5;
  let targetX = clamp(
    Math.round(agent.x + Math.cos(angle) * step),
    0,
    width - 1
  );
  let targetY = clamp(
    Math.round(agent.y + Math.sin(angle) * step),
    0,
    height - 1
  );
  if (targetX === Math.round(agent.x) && targetY === Math.round(agent.y)) {
    targetX = clamp(targetX + (agent.faction === "west" ? 1 : -1), 0, width - 1);
  }
  agent.intent = "explore";
  agent.targetX = targetX;
  agent.targetY = targetY;
};

const claimOrReinforceCurrentTile = (
  state: WorldSimState,
  agent: WorldSimAgent,
  dt: number,
  starvedWater: ReadonlySet<number>
): void => {
  const index = currentTileIndex(state, agent);
  const tile = state.tiles[index]!;
  if (isTileBlocked(tile, starvedWater, index)) return;
  if (tile.playerInfluence === "garden") return;
  const profile = profileForSpecies(agent.species);
  const ambitionDrive =
    0.8 +
    Math.max(0, agent.temperament.ambition) * 0.5 +
    (agent.ambition === "enclose_meadow" ||
    agent.ambition === "grand_landmark" ||
    agent.ambition === "claim_bridge"
      ? 0.2
      : 0);

  if (tile.owner === null) {
    tile.owner = agent.faction;
    tile.strength = round4(
      clamp(
        0.56 +
          profile.holdStrength * 0.1 +
          (hashUnit(state.seed, state.tick, index, 0x57) - 0.5) * 0.06,
        0.47,
        0.9
      )
    );
    tile.fogDepth = round4(clamp01(tile.fogDepth * 0.15));
    tile.fogExposureTicks = 0;
    tile.erasedRecently = false;
  } else if (tile.owner === agent.faction) {
    const reinforce =
      (0.02 + profile.holdStrength * 0.014) *
      dt *
      ambitionDrive *
      (0.8 + agent.energy * 0.2);
    tile.strength = round4(
      clamp01(Math.max(tile.strength, 0.1) + reinforce)
    );
  } else {
    // Contest an enemy tile underfoot, converting it when weakened enough.
    const enemyProfile = profileForSpecies(
      speciesForFaction(state, tile.owner)
    );
    const attack =
      (0.016 +
        Math.max(0, agent.temperament.ambition) * 0.018 +
        profile.holdStrength * 0.005) *
      dt;
    const defense = enemyProfile.holdStrength * 0.006 * dt;
    const nextStrength = round4(
      clamp01(tile.strength - Math.max(0, attack - defense))
    );
    tile.strength = nextStrength;
    if (tile.strength <= 0.12) {
      tile.owner = agent.faction;
      tile.strength = 0.36;
      tile.fogDepth = Math.min(tile.fogDepth, 0.35);
      tile.fogExposureTicks = 0;
      tile.erasedRecently = false;
    }
  }

  const belief = agent.beliefs[index];
  if (belief) {
    belief.perceivedOwner = tile.owner;
    belief.seenAtTick = state.tick;
  }
};

const moveAgentTowardTarget = (
  state: WorldSimState,
  agent: WorldSimAgent,
  dt: number,
  starvedWater: ReadonlySet<number>
): number => {
  const targetX = clamp(agent.targetX, 0, state.width - 1);
  const targetY = clamp(agent.targetY, 0, state.height - 1);
  const dx = targetX - agent.x;
  const dy = targetY - agent.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= 1e-6 || dt <= 0) return 0;

  const startIndex = currentTileIndex(state, agent);
  const startTile = state.tiles[startIndex]!;
  const profile = profileForSpecies(agent.species);
  const speed =
    AGENT_BASE_SPEED *
    (0.85 + profile.expansionRate * 0.15) *
    getRoadSpeedMultiplier(startTile.roadWear) *
    (0.75 + agent.energy * 0.25);
  const stepDistance = speed * dt;
  if (stepDistance <= 0) return 0;

  const buildAttempt = (
    dirX: number,
    dirY: number,
    travel: number
  ): {
    nextX: number;
    nextY: number;
    nextIndex: number;
    changesTile: boolean;
    blocked: boolean;
    blockedIndex: number;
    blockedTile: WorldSimTile;
    travel: number;
  } => {
    const nextX = clamp(
      agent.x + dirX * travel,
      0,
      state.width - 1
    );
    const nextY = clamp(
      agent.y + dirY * travel,
      0,
      state.height - 1
    );
    const roundedNextX = clamp(Math.round(nextX), 0, state.width - 1);
    const roundedNextY = clamp(Math.round(nextY), 0, state.height - 1);
    const nextIndex = tileIndex(roundedNextX, roundedNextY, state.width);
    const nextTile = state.tiles[nextIndex]!;
    const changesTile = nextIndex !== startIndex;
    const midX = clamp(Math.round((agent.x + nextX) * 0.5), 0, state.width - 1);
    const midY = clamp(Math.round((agent.y + nextY) * 0.5), 0, state.height - 1);
    const midIndex = tileIndex(midX, midY, state.width);
    const midTile = state.tiles[midIndex]!;
    const midBlocked =
      midIndex !== startIndex &&
      isTileBlocked(midTile, starvedWater, midIndex, state.season);
    const nextBlocked =
      changesTile &&
      isTileBlocked(nextTile, starvedWater, nextIndex, state.season);
    return {
      nextX,
      nextY,
      nextIndex,
      changesTile,
      blocked: midBlocked || nextBlocked,
      blockedIndex: midBlocked ? midIndex : nextIndex,
      blockedTile: midBlocked ? midTile : nextTile,
      travel,
    };
  };

  const primary = buildAttempt(
    dx / distance,
    dy / distance,
    Math.min(distance, stepDistance)
  );
  let chosen = primary.blocked ? null : primary;
  let blockedByPrimary: { index: number; tile: WorldSimTile } | null =
    primary.blocked
      ? { index: primary.blockedIndex, tile: primary.blockedTile }
      : null;
  if (chosen === null && Math.abs(dx) > 1e-6 && Math.abs(dy) > 1e-6) {
    // Slide along an open axis when the diagonal route is obstructed.
    const candidates: ReturnType<typeof buildAttempt>[] = [];
    const horizontal = buildAttempt(
      Math.sign(dx),
      0,
      Math.min(Math.abs(dx), stepDistance)
    );
    if (!horizontal.blocked && horizontal.travel > 0) {
      candidates.push(horizontal);
    }
    const vertical = buildAttempt(
      0,
      Math.sign(dy),
      Math.min(Math.abs(dy), stepDistance)
    );
    if (!vertical.blocked && vertical.travel > 0) {
      candidates.push(vertical);
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => b.travel - a.travel);
      chosen = candidates[0]!;
    }
  }
  if (chosen === null) {
    // Hit a wall or sluice: stop and learn that the route is blocked.
    updateBeliefReward(
      state,
      agent,
      primary.blockedIndex,
      0,
      primary.blockedTile,
      true
    );
    const targetIndex = tileIndex(
      clamp(Math.round(targetX), 0, state.width - 1),
      clamp(Math.round(targetY), 0, state.height - 1),
      state.width
    );
    if (targetIndex !== primary.blockedIndex) {
      const targetTile = state.tiles[targetIndex]!;
      updateBeliefReward(state, agent, targetIndex, 0, targetTile, true);
    }
    agent.intent = "explore";
    agent.targetX = agent.x;
    agent.targetY = agent.y;
    return 0;
  }
  if (blockedByPrimary !== null) {
    updateBeliefReward(
      state,
      agent,
      blockedByPrimary.index,
      0,
      blockedByPrimary.tile,
      true
    );
  }

  const wearDeposit = ROAD_WEAR_PER_TILE * chosen.travel;
  startTile.roadWear = round4(clamp01(startTile.roadWear + wearDeposit));
  if (chosen.changesTile) {
    const nextTile = state.tiles[chosen.nextIndex]!;
    nextTile.roadWear = round4(
      clamp01(nextTile.roadWear + wearDeposit * 0.6)
    );
  }
  agent.x = round4(chosen.nextX);
  agent.y = round4(chosen.nextY);
  agent.energy = clamp01(
    agent.energy - TRAVEL_ENERGY_PER_TILE * chosen.travel
  );
  return chosen.travel;
};

const processAgent = (
  state: WorldSimState,
  agent: WorldSimAgent,
  agentIndex: number,
  starvedWater: ReadonlySet<number>,
  dt: number
): void => {
  const currentIdx = currentTileIndex(state, agent);
  const currentTile = state.tiles[currentIdx]!;
  const inDeepFog = currentTile.fogDepth > TERRITORY_FOG_THRESHOLD;
  if (inDeepFog && dt > 0) {
    const profile = profileForSpecies(agent.species);
    const fogDrain =
      (WORLD_SIM_FOG_ENERGY_DRAIN_PER_SECOND / Math.max(0.5, profile.fogResilience)) *
      dt;
    agent.energy = round4(clamp01(agent.energy - fogDrain));
  }

  // Resting agents recover until ready, then re-evaluate. If fog rolls over
  // them, they wake up and move toward clear ground instead of sitting in it.
  const factionStock =
    agent.faction === "west" ? state.westResources : state.eastResources;
  const restLeaveThreshold =
    factionStock <= 0.0001
      ? Math.min(REST_LEAVE_ENERGY, WORLD_SIM_STARVATION_MAX_ENERGY - 0.02)
      : REST_LEAVE_ENERGY;

  if (agent.intent === "rest") {
    if (inDeepFog) {
      const shelter = findNearestClearTile(state, agent);
      agent.intent = "explore";
      agent.targetX = shelter.x;
      agent.targetY = shelter.y;
    } else if (agent.energy < restLeaveThreshold) {
      const recovery =
        REST_RECOVERY_PER_SECOND *
        dt *
        (currentTile.owner === agent.faction ? 1 : 0.65);
      agent.energy = round4(clamp01(agent.energy + recovery));
      return;
    }
  }

  // Return-home override when carrying enough or drained.
  if (
    agent.carriedResource !== null &&
    (agent.carriedAmount >= CARRY_RETURN_THRESHOLD ||
      agent.energy < 0.28) &&
    agent.intent !== "return_home"
  ) {
    const dropoff = findNearestDropoff(state, agent);
    agent.intent = "return_home";
    agent.targetX = dropoff.x;
    agent.targetY = dropoff.y;
  } else if (
    agent.energy <= REST_ENTER_ENERGY &&
    agent.intent !== "rest" &&
    agent.carriedAmount <= 0.001 &&
    !inDeepFog
  ) {
    agent.intent = "rest";
    agent.targetX = Math.round(agent.x);
    agent.targetY = Math.round(agent.y);
  }

  // Decide whether the current intent still makes sense.
  let needsDecision = false;
  const tx = clamp(Math.round(agent.targetX), 0, state.width - 1);
  const ty = clamp(Math.round(agent.targetY), 0, state.height - 1);
  const targetIndex = tileIndex(tx, ty, state.width);
  const distanceToTarget = Math.hypot(
    agent.targetX - agent.x,
    agent.targetY - agent.y
  );

  switch (agent.intent) {
    case "rest":
      needsDecision = agent.energy >= restLeaveThreshold;
      break;
    case "explore": {
      const targetTile = state.tiles[targetIndex]!;
      if (distanceToTarget <= 0.45) needsDecision = true;
      else if (isTileBlocked(targetTile, starvedWater, targetIndex)) {
        needsDecision = true;
      }
      break;
    }
    case "harvest": {
      const belief = agent.beliefs[targetIndex];
      if (!belief) {
        needsDecision = true;
      } else if (
        belief.perceivedBlocked ||
        belief.perceivedResource === "none" ||
        (belief.learnedValue <= 0.04 && belief.perceivedAmount <= 0.04)
      ) {
        needsDecision = true;
      }
      if (starvedWater.has(targetIndex)) needsDecision = true;
      break;
    }
    case "return_home": {
      const homeX = agent.faction === "west" ? 0 : state.width - 1;
      const atDropoff =
        Math.abs(agent.x - homeX) <= 0.55 || distanceToTarget <= 0.6;
      if (agent.carriedAmount <= 0.001 && agent.carriedResource === null) {
        needsDecision = true;
      } else if (atDropoff) {
        depositCarry(state, agent);
        needsDecision = true;
      }
      break;
    }
    case "socialize": {
      if (distanceToTarget <= 0.7) needsDecision = true;
      break;
    }
    case "claim": {
      if (distanceToTarget <= 0.45) needsDecision = true;
      break;
    }
    default:
      needsDecision = true;
      break;
  }

  if (agent.intent === "rest" && !needsDecision) {
    const index = currentTileIndex(state, agent);
    const tile = state.tiles[index]!;
    const recovery =
      REST_RECOVERY_PER_SECOND *
      dt *
      (tile.owner === agent.faction ? 1 : 0.65);
    agent.energy = round4(clamp01(agent.energy + recovery));
    return;
  }

  if (needsDecision) {
    decideNext(state, agent, agentIndex, starvedWater);
    if (agent.intent === "rest") {
      const index = currentTileIndex(state, agent);
      const tile = state.tiles[index]!;
      const recovery =
        REST_RECOVERY_PER_SECOND *
        dt *
        (tile.owner === agent.faction ? 1 : 0.65);
      agent.energy = round4(clamp01(agent.energy + recovery));
      return;
    }
  }

  if (agent.intent === "return_home") {
    moveAgentTowardTarget(state, agent, dt, starvedWater);
    const homeX = agent.faction === "west" ? 0 : state.width - 1;
    const distDropoff = Math.hypot(
      agent.targetX - agent.x,
      agent.targetY - agent.y
    );
    if (Math.abs(agent.x - homeX) <= 0.55 || distDropoff <= 0.6) {
      depositCarry(state, agent);
    }
    claimOrReinforceCurrentTile(state, agent, dt, starvedWater);
    return;
  }

  if (agent.intent === "harvest") {
    moveAgentTowardTarget(state, agent, dt, starvedWater);
    const targetNowX = clamp(Math.round(agent.targetX), 0, state.width - 1);
    const targetNowY = clamp(Math.round(agent.targetY), 0, state.height - 1);
    const targetNowIndex = tileIndex(targetNowX, targetNowY, state.width);
    const distanceNow = Math.hypot(
      agent.targetX - agent.x,
      agent.targetY - agent.y
    );
    const currentIndex = currentTileIndex(state, agent);
    const onTarget =
      distanceNow <= 0.55 || currentIndex === targetNowIndex;
    if (onTarget) {
      const tile = state.tiles[targetNowIndex]!;
      const blocked = isTileBlocked(
        tile,
        starvedWater,
        targetNowIndex,
        state.season
      );
      if (
        blocked ||
        tile.resource === "none" ||
        tile.resourceAmount <= 0.02
      ) {
        updateBeliefReward(
          state,
          agent,
          targetNowIndex,
          0,
          tile,
          blocked
        );
        agent.energy = round4(
          clamp01(agent.energy - 0.01 * dt)
        );
      } else {
        const amountBefore = tile.resourceAmount;
        const taken = Math.min(
          amountBefore,
          HARVEST_RATE * Math.max(0, dt)
        );
        tile.resourceAmount = round4(clamp01(amountBefore - taken));
        if (agent.carriedResource === null) {
          agent.carriedResource = tile.resource;
        }
        agent.carriedAmount = round4(
          clamp01(agent.carriedAmount + taken)
        );
        const reward = clamp01(0.75 + 0.25 * amountBefore);
        updateBeliefReward(
          state,
          agent,
          targetNowIndex,
          reward,
          tile,
          false
        );
        agent.energy = round4(clamp01(agent.energy - 0.015 * dt));
      }
      claimOrReinforceCurrentTile(state, agent, dt, starvedWater);
    }
    return;
  }

  if (agent.intent === "explore" || agent.intent === "socialize" || agent.intent === "claim") {
    moveAgentTowardTarget(state, agent, dt, starvedWater);
    claimOrReinforceCurrentTile(state, agent, dt, starvedWater);
    return;
  }

  moveAgentTowardTarget(state, agent, dt, starvedWater);
  claimOrReinforceCurrentTile(state, agent, dt, starvedWater);
};

// ---------------------------------------------------------------------------
// Upkeep, starvation & surplus growth
// ---------------------------------------------------------------------------

const upkeepAndGrowthPass = (
  state: WorldSimState,
  starvedWater: ReadonlySet<number>,
  dt: number
): void => {
  if (dt <= 0) return;

  for (const faction of ["west", "east"] as const) {
    const homeX = faction === "west" ? 0 : state.width - 1;
    const factionAgents = state.agents.filter((a) => a.faction === faction);
    let coloredCount = 0;
    const frontierTiles: { tile: WorldSimTile; dist: number }[] = [];

    for (const tile of state.tiles) {
      if (tile.owner !== faction) continue;
      if (tile.strength >= TERRITORY_SKETCH_THRESHOLD) {
        coloredCount += 1;
      }
      if (tile.x !== homeX) {
        frontierTiles.push({
          tile,
          dist: Math.abs(tile.x - homeX),
        });
      }
    }

    const seasonUpkeepMult = state.season === "winter" ? 1.35 : 1;
    const upkeep =
      (factionAgents.length * WORLD_SIM_AGENT_UPKEEP_PER_SECOND +
        coloredCount * WORLD_SIM_TILE_UPKEEP_PER_SECOND) *
      seasonUpkeepMult *
      dt;

    const currentFood = faction === "west" ? state.westFood : state.eastFood;
    const currentMaterials =
      faction === "west" ? state.westMaterials : state.eastMaterials;
    const currentTotal =
      faction === "west" ? state.westResources : state.eastResources;

    // Keep total synced if external callers mutated westResources/eastResources directly.
    let food = currentFood;
    let materials = currentMaterials;
    if (Math.abs(currentFood + currentMaterials - currentTotal) > 0.01) {
      food = round4(currentTotal * 0.6);
      materials = round4(currentTotal * 0.4);
    }

    // Upkeep drains food first, spilling into materials only if food runs dry.
    if (food >= upkeep) {
      food = round4(food - upkeep);
    } else {
      const remainder = upkeep - food;
      food = 0;
      materials = round4(Math.max(0, materials - remainder));
    }

    const afterUpkeep = round4(food + materials);
    if (faction === "west") {
      state.westFood = food;
      state.westMaterials = materials;
      state.westResources = afterUpkeep;
    } else {
      state.eastFood = food;
      state.eastMaterials = materials;
      state.eastResources = afterUpkeep;
    }

    // Autonomous building: spend materials to raise an inland depot/cottage.
    if (materials >= WORLD_SIM_BUILDING_COST) {
      let bestBuildTile: WorldSimTile | null = null;
      let bestBuildScore = Number.NEGATIVE_INFINITY;
      for (const tile of state.tiles) {
        if (tile.owner !== faction) continue;
        if (tile.building !== null && tile.building !== "ruin") continue;
        if (tile.strength < TERRITORY_SKETCH_THRESHOLD) continue;
        if (tile.x === 0 || tile.x === state.width - 1) continue;
        if (tile.playerInfluence === "wall" || tile.playerInfluence === "sluice_closed") {
          continue;
        }
        const inlandDist = Math.abs(tile.x - homeX);
        const score = tile.roadWear * 2 + inlandDist * 0.35 + tile.strength;
        if (score > bestBuildScore) {
          bestBuildScore = score;
          bestBuildTile = tile;
        }
      }
      if (bestBuildTile) {
        materials = round4(materials - WORLD_SIM_BUILDING_COST);
        const existingBldgs =
          faction === "west" ? state.westBuildings : state.eastBuildings;
        bestBuildTile.building = existingBldgs < 2 ? "depot" : "cottage";
        clearFogAround(state, bestBuildTile.x, bestBuildTile.y, 1, 0.06);
        if (faction === "west") {
          state.westBuildings += 1;
          state.westMaterials = materials;
          state.westResources = round4(food + materials);
        } else {
          state.eastBuildings += 1;
          state.eastMaterials = materials;
          state.eastResources = round4(food + materials);
        }
      }
    }

    // Starvation: stockpile hit 0 -> cap agent energy, fade frontier, and allow emigration.
    if (afterUpkeep <= 0.0001) {
      for (const agent of factionAgents) {
        if (agent.energy > WORLD_SIM_STARVATION_MAX_ENERGY) {
          agent.energy = WORLD_SIM_STARVATION_MAX_ENERGY;
        }
      }
      frontierTiles.sort((a, b) => b.dist - a.dist);
      const decayCount = Math.min(3, frontierTiles.length);
      for (let i = 0; i < decayCount; i += 1) {
        const tile = frontierTiles[i]!.tile;
        tile.strength = round4(
          clamp01(tile.strength - WORLD_SIM_STARVATION_STRENGTH_DECAY * dt)
        );
        if (tile.strength <= 0.01) {
          degradeBuilding(state, tile);
          tile.owner = null;
          tile.strength = 0;
          tile.fogExposureTicks = 0;
        }
      }
      // Emigration: an exhausted villager packs up if starving with > 4 residents.
      if (factionAgents.length > 4 && state.tick % 16 === 0) {
        const departing = factionAgents.find((a) => a.energy <= 0.45);
        if (departing) {
          const idx = state.agents.indexOf(departing);
          if (idx >= 0) {
            state.agents.splice(idx, 1);
            state.emigrantsCount += 1;
          }
        }
      }
      continue;
    }

    // Immigration / growth: surplus food + housing capacity attracts a newcomer.
    const factionBuildings =
      faction === "west" ? state.westBuildings : state.eastBuildings;
    const housingCap = Math.min(
      WORLD_SIM_MAX_AGENTS_PER_FACTION,
      4 + factionBuildings * 2
    );
    const spawnBudget = food >= WORLD_SIM_SPAWN_COST + WORLD_SIM_SPAWN_RESERVE
      ? "food"
      : afterUpkeep >= WORLD_SIM_SPAWN_COST + WORLD_SIM_SPAWN_RESERVE
        ? "total"
        : null;
    if (spawnBudget !== null && factionAgents.length < housingCap) {
      if (spawnBudget === "food") {
        food = round4(food - WORLD_SIM_SPAWN_COST);
      } else {
        const fromFood = Math.min(food, WORLD_SIM_SPAWN_COST);
        food = round4(food - fromFood);
        materials = round4(Math.max(0, materials - (WORLD_SIM_SPAWN_COST - fromFood)));
      }
      if (faction === "west") {
        state.westFood = food;
        state.westMaterials = materials;
        state.westResources = round4(food + materials);
      } else {
        state.eastFood = food;
        state.eastMaterials = materials;
        state.eastResources = round4(food + materials);
      }

      const species = speciesForFaction(state, faction);
      const spawnIndex = factionAgents.length;
      const cohort = generateVillagerCohort(
        mixSeed(
          state.seed,
          state.tick * 31 + spawnIndex * 17 + (faction === "west" ? 1 : 2)
        ),
        1
      );
      const spawnX = homeX;
      const spawnY = clamp(
        Math.floor(
          hashUnit(state.seed, state.tick, spawnIndex, 0x77) * state.height
        ),
        0,
        state.height - 1
      );
      const newcomer = createAgent(
        cohort[0]!,
        faction,
        species,
        spawnIndex,
        spawnX,
        spawnY
      );
      senseAgent(
        state,
        newcomer,
        starvedWater,
        WORLD_SIM_INITIAL_PERCEPTION_RADIUS,
        state.tick
      );
      enforceBeliefLimit(newcomer);
      state.agents.push(newcomer);
      state.immigrantsCount += 1;
    }
  }
};

// ---------------------------------------------------------------------------
// Stepping
// ---------------------------------------------------------------------------

export const stepWorldSim = (
  state: WorldSimState,
  dt = 1,
  actions: WorldSimAction[] = []
): WorldSimState => {
  const safeDt = Number.isFinite(dt) ? clamp(dt, 0, 10) : 1;
  let next = cloneState(state);
  next = applyActions(next, actions);

  next.tick += 1;
  next.elapsedSeconds = round4(
    clamp(next.elapsedSeconds + safeDt, 0, Number.MAX_SAFE_INTEGER)
  );
  next.season = getSeasonForElapsed(next.elapsedSeconds);

  // 2. Environment pass.
  const starvedWater = environmentPass(next, safeDt);

  // 3. Agent Sense -> Communicate -> Learn/Decide/Act.
  for (let i = 0; i < next.agents.length; i += 1) {
    const agent = next.agents[i]!;
    senseAgent(
      next,
      agent,
      starvedWater,
      WORLD_SIM_PERCEPTION_RADIUS,
      next.tick
    );
    enforceBeliefLimit(agent);
  }

  const complementarity = complementarityForSpecies(
    next.westSpecies,
    next.eastSpecies
  );
  for (let i = 0; i < next.agents.length; i += 1) {
    const a = next.agents[i]!;
    for (let j = i + 1; j < next.agents.length; j += 1) {
      const b = next.agents[j]!;
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (distance > WORLD_SIM_GOSSIP_RADIUS + 1e-9) continue;
      const sameFaction = a.faction === b.faction;
      const crossAllowed =
        a.temperament.sociability > 0 ||
        b.temperament.sociability > 0 ||
        complementarity > 0.5;
      if (!sameFaction && !crossAllowed) continue;
      const aSnapshot = cloneBeliefs(a.beliefs);
      const bSnapshot = cloneBeliefs(b.beliefs);
      const toATransfers = mergeBeliefs(bSnapshot, a);
      const toBTransfers = mergeBeliefs(aSnapshot, b);
      a.lastGossipTick = next.tick;
      b.lastGossipTick = next.tick;
      if (toATransfers + toBTransfers > 0) {
        next.gossipExchanges += 1;
        enforceBeliefLimit(a);
        enforceBeliefLimit(b);
      }

      // Emergent border trade vs. raiding when opposite-faction agents meet.
      if (!sameFaction) {
        const aStock =
          a.faction === "west" ? next.westResources : next.eastResources;
        const bStock =
          b.faction === "west" ? next.westResources : next.eastResources;
        const aStarving = aStock <= 0.05;
        const bStarving = bStock <= 0.05;

        if (
          !aStarving &&
          !bStarving &&
          aStock > 0.25 &&
          bStock > 0.25 &&
          a.carriedResource !== null &&
          b.carriedResource !== null &&
          a.carriedResource !== b.carriedResource &&
          a.carriedAmount > 0.05 &&
          b.carriedAmount > 0.05
        ) {
          // Complementary abundance: swap loads with a small mutual trade bonus.
          const prevARes = a.carriedResource;
          const prevAAmt = a.carriedAmount;
          a.carriedResource = b.carriedResource;
          a.carriedAmount = round4(clamp01(b.carriedAmount + 0.08));
          b.carriedResource = prevARes;
          b.carriedAmount = round4(clamp01(prevAAmt + 0.08));
          next.tradeExchanges += 1;
        } else if (aStarving && !bStarving && b.carriedAmount > 0.1) {
          const stolen = round4(Math.min(0.25, b.carriedAmount));
          b.carriedAmount = round4(clamp01(b.carriedAmount - stolen));
          if (b.carriedAmount <= 0.001) b.carriedResource = null;
          if (a.carriedResource === null) {
            a.carriedResource = b.carriedResource ?? "meadow";
          }
          a.carriedAmount = round4(clamp01(a.carriedAmount + stolen));
          next.raidCount += 1;
        } else if (bStarving && !aStarving && a.carriedAmount > 0.1) {
          const stolen = round4(Math.min(0.25, a.carriedAmount));
          a.carriedAmount = round4(clamp01(a.carriedAmount - stolen));
          if (a.carriedAmount <= 0.001) a.carriedResource = null;
          if (b.carriedResource === null) {
            b.carriedResource = a.carriedResource ?? "meadow";
          }
          b.carriedAmount = round4(clamp01(b.carriedAmount + stolen));
          next.raidCount += 1;
        }
      }
    }
  }

  for (let i = 0; i < next.agents.length; i += 1) {
    const agent = next.agents[i]!;
    enforceBeliefLimit(agent);
    processAgent(next, agent, i, starvedWater, safeDt);
  }
  for (const agent of next.agents) enforceBeliefLimit(agent);

  // 3b. Upkeep, starvation decay, and surplus growth pass.
  upkeepAndGrowthPass(next, starvedWater, safeDt);

  // 4. Derived signals pass.
  deriveSignals(next);
  return next;
};
