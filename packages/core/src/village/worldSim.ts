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
  INVENTION_DEFINITIONS,
  STRUCTURE_AFFORDANCES,
  getAgentInventionModifiers,
} from "./affordances";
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

export type WorldSimBuildingKind =
  | "cottage"
  | "depot"
  | "notice_board"
  | "town_hall"
  | "market"
  | "wall"
  | "gate"
  | "ruin";

export type ActiveWorldSimBuildingKind = Exclude<
  WorldSimBuildingKind,
  "ruin"
>;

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
  /** Autonomous settlement or institution raised from timber/stone. */
  building: null | WorldSimBuildingKind;
  /** Elapsed sim seconds until a raided building's fire burns out; 0 = not burning. */
  burningUntilElapsed: number;
  /** 0..1 soot/char history left by raids, fire and rebuilt ruins. */
  scorch: number;
  playerInfluence: PlayerInfluenceKind;
}

export type AgentBeliefSource = "seen" | "gossip" | "board";
export type AgentBeliefVisibility = "public" | "trusted" | "secret";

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
  /** How the agent learned about this tile. */
  source: AgentBeliefSource;
  /** Whether the agent will share this belief with others. */
  visibility: AgentBeliefVisibility;
  /** Optional observed building, used to remember local dropoffs/shelters. */
  perceivedBuilding?: WorldSimTile["building"];
}

export type AgentRumorKind = "raid" | "trade" | "hoard" | "crisis" | "project";

export interface AgentRumor {
  id: string;
  kind: AgentRumorKind;
  x: number;
  y: number;
  /** Faction the rumor is about. */
  faction: WorldSimFaction;
  tick: number;
  /** 0..1 conviction; decays slowly, slower for negative rumors. */
  strength: number;
  /** Agent id that first witnessed or started the rumor. */
  source: string;
}

export interface AgentFriction {
  staleInfoTrips: number;
  longHaulTrips: number;
  soloBlocks: number;
}

export interface AgentDecisionTrace {
  tick: number;
  intent: WorldSimIntent;
  reason: string;
  motiveScores: {
    survival: number;
    harvest: number;
    social: number;
    institution: number;
  };
  targetTileIndex: number | null;
  secretCount: number;
}

export type InventionKind =
  | "handcart"
  | "lantern_post"
  | "wayfinding"
  | "sluice_craft";

export type AgentInventionSource = "invented" | "gossip" | "board";

/** One agent's personal knowledge of an emergent invention meme. */
export interface AgentInventionKnowledge {
  kind: InventionKind;
  discoveredAtTick: number;
  source: AgentInventionSource;
  visibility: AgentBeliefVisibility;
  inventorId: string;
}

export type ChronicleEntryKind =
  | "invention"
  | "adoption"
  | "institution"
  | "cooperation"
  | "shock";

/** A storybook island milestone recorded in the bounded world chronicle. */
export interface ChronicleEntry {
  id: string;
  tick: number;
  season: WorldSimSeason;
  kind: ChronicleEntryKind;
  headline: string;
}

export type WorldSimShockKind = "early_winter" | "flash_flood" | "seam_bounty";

export type BoardPostKind = "belief" | "rumor" | "need" | "blueprint";

/** A notice pinned to a physical Notice Board tile. */
export interface BoardPost {
  id: string;
  kind: BoardPostKind;
  tileIndex: number;
  x: number;
  y: number;
  /** Tick when the underlying observation was made. */
  seenAtTick: number;
  /** Tick when the notice was pinned to the board. */
  postedAtTick: number;
  authorId: string;
  faction: WorldSimFaction;
  perceivedResource: TerritoryResource;
  perceivedAmount: number;
  perceivedBlocked: boolean;
  perceivedOwner: null | WorldSimFaction;
  perceivedFog: number;
  learnedValue: number;
  perceivedBuilding?: WorldSimTile["building"];
  /** Invented technique taught by a `"blueprint"` notice. */
  inventionKind?: InventionKind;
  /** Original inventor credited on a `"blueprint"` notice. */
  inventorId?: string;
  /** Compact human-readable summary of the posted belief/notice. */
  summary: string;
}

/** Board contents for one physical Notice Board tile (capped at 12 posts). */
export interface NoticeBoardState {
  tileIndex: number;
  posts: BoardPost[];
  lastUpdatedTick: number;
}

export type ProjectProposalKind = "market" | "sluice" | "bridge";

/** A community project proposed at a Town Hall, funded by contributions. */
export interface ProjectProposal {
  id: string;
  kind: ProjectProposalKind;
  x: number;
  y: number;
  faction: WorldSimFaction;
  proposerId: string;
  progress: number;
  cost: number;
  supporters: string[];
  createdAtTick: number;
  completed: boolean;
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
  /** Personal trust toward the opposite faction, -1..1. */
  outgroupTrust: number;
  /** Bounded recent rumors heard or witnessed (max 8). */
  rumors: AgentRumor[];
  /** Personal emergent inventions this agent knows how to use. */
  inventions: Partial<Record<InventionKind, AgentInventionKnowledge>>;
  /** Rolling local pain points that can seed future institutions. */
  friction: AgentFriction;
  /** Glass-box explanation of the most recent decision. */
  trace: AgentDecisionTrace;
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
    }
  | {
      type: "trigger_shock";
      shock: WorldSimShockKind;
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
  boards: Record<number, NoticeBoardState>;
  proposals: ProjectProposal[];
  boardPostsCount: number;
  boardReadsCount: number;
  /** Bounded newest-first storybook milestones (max `WORLD_SIM_MAX_CHRONICLE`). */
  chronicle: ChronicleEntry[];
  /** Total first-time invention discoveries across the island's agents. */
  inventionsDiscoveredCount: number;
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
/** How long a raided building visibly burns before settling into a ruin. */
export const WORLD_SIM_BURNING_SECONDS = 3.5;
/** Radius (tiles) within which a raid can set an enemy building alight. */
export const WORLD_SIM_RAID_BUILDING_RADIUS = 2.4;
export const WORLD_SIM_FOG_ENERGY_DRAIN_PER_SECOND = 0.045;
export const WORLD_SIM_FOG_FRONT_DRIFT_CYCLES_PER_SECOND = 0.025;
export const WORLD_SIM_FOG_FRONT_BAND_WIDTH = 0.24;
/** Maximum rumors an agent carries in memory. */
export const WORLD_SIM_MAX_RUMORS = 8;
/** Out-group trust needed before an agent shares `"trusted"` beliefs. */
export const WORLD_SIM_OUTGROUP_TRUST_SHARE_THRESHOLD = 0.35;
/** Below this generosity, high-value tiles are kept `"secret"`. */
export const WORLD_SIM_GUARDED_GENEROSITY = -0.2;
/** Above this generosity, high-value tiles are shared as `"public"`. */
export const WORLD_SIM_GENEROUS_GENEROSITY = 0.2;
/** Learned value above which a tile counts as high-value private knowledge. */
export const WORLD_SIM_SECRET_LEARNED_VALUE = 0.65;
/** A believed resource tile below this amount is a stale-info disappointment. */
export const WORLD_SIM_STALE_RESOURCE_THRESHOLD = 0.08;
/** Distance (tiles) above which returning with a load counts as a long haul. */
export const WORLD_SIM_LONG_HAUL_DISTANCE = 5;
/** Maximum notices kept on a single Notice Board. */
export const WORLD_SIM_MAX_BOARD_POSTS = 12;
/** Maximum fresh public beliefs an agent pins per Notice Board visit. */
export const WORLD_SIM_BOARD_POST_LIMIT = 2;
/** Physical interaction radius for Notice Boards. */
export const WORLD_SIM_NOTICE_BOARD_RADIUS = 1.8;
/** Physical interaction radius for Town Halls and project sites. */
export const WORLD_SIM_TOWN_HALL_RADIUS = 2.4;
/** Accumulated stale-info friction that can raise a Notice Board. */
export const WORLD_SIM_NOTICE_BOARD_FRICTION_THRESHOLD = 3;
/** Accumulated solo-block friction that can raise a Town Hall. */
export const WORLD_SIM_TOWN_HALL_FRICTION_THRESHOLD = 3;
/** Sociability required for an agent to champion a Town Hall. */
export const WORLD_SIM_TOWN_HALL_SOCIABILITY_THRESHOLD = 0.4;
/** Out-group trust above which an agent proposes a shared Market. */
export const WORLD_SIM_MARKET_TRUST_THRESHOLD = 0.25;
/** Materials required to complete a community project proposal. */
export const WORLD_SIM_PROJECT_COST = 1.0;
/** Maximum storybook chronicle entries retained (newest first). */
export const WORLD_SIM_MAX_CHRONICLE = 24;
/** Recipient out-group trust above which cross-species invention adoption is allowed. */
export const WORLD_SIM_ADOPTION_OUTGROUP_TRUST_THRESHOLD = 0.15;
/** Energy below which a high-water/winter crisis unlocks cross-species adoption. */
export const WORLD_SIM_CRISIS_ENERGY_THRESHOLD = 0.4;
/** Handcart carry threshold multiplier before turning home. */
export const WORLD_SIM_HANDCART_CARRY_MULTIPLIER =
  INVENTION_DEFINITIONS.handcart.carryMultiplier;
/** Extra road-speed fraction per unit of road wear for handcart owners. */
export const WORLD_SIM_HANDCART_ROAD_BONUS =
  INVENTION_DEFINITIONS.handcart.roadSpeedBonus;
/** Fog energy drain multiplier for lantern-post knowers. */
export const WORLD_SIM_LANTERN_FOG_DRAIN_MULTIPLIER =
  INVENTION_DEFINITIONS.lantern_post.fogDrainMultiplier;
/** Perception radius multiplier for wayfinding knowers. */
export const WORLD_SIM_WAYFINDING_PERCEPTION_MULTIPLIER =
  INVENTION_DEFINITIONS.wayfinding.perceptionMultiplier;
/** Town Hall project contribution multiplier for sluice-craft knowers. */
export const WORLD_SIM_SLUICE_CRAFT_CONTRIBUTION_MULTIPLIER =
  INVENTION_DEFINITIONS.sluice_craft.projectContributionMultiplier;
/** Average faction out-group trust below which border walls emerge. */
export const WORLD_SIM_WALL_TRUST_THRESHOLD = -0.25;
/** Local trust above which an owned wall is reconciled into a gate. */
export const WORLD_SIM_GATE_TRUST_THRESHOLD = 0.2;
/** Radius (tiles) within which a trusting agent opens a nearby owned wall. */
export const WORLD_SIM_GATE_RADIUS = 2;
/** Materials required to raise one border wall tile. */
export const WORLD_SIM_WALL_COST = 0.6;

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

const TRUST_REFUSAL_THRESHOLD = -0.25;
const DIRECT_TRADE_TRUST = 0.06;
const DIRECT_RAID_TRUST = 0.12;
const DIRECT_HOARD_TRUST = 0.08;
/** Asymmetric negativity bias: bad news shifts trust harder than good news. */
const RUMOR_TRUST_EFFECT: Record<AgentRumorKind, number> = {
  raid: -0.18,
  hoard: -0.11,
  crisis: -0.05,
  trade: 0.06,
  project: 0.05,
};
/** Negative rumors linger far longer than trade stories. */
const RUMOR_DECAY_PER_STEP: Record<AgentRumorKind, number> = {
  raid: 0.004,
  hoard: 0.006,
  crisis: 0.008,
  project: 0.012,
  trade: 0.03,
};
/** Higher priority rumors survive memory pressure and propagate first. */
const RUMOR_PRIORITY: Record<AgentRumorKind, number> = {
  raid: 5,
  hoard: 4,
  crisis: 3,
  project: 2,
  trade: 1,
};
const RUMOR_MIN_STRENGTH = 0.05;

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
): building is ActiveWorldSimBuildingKind =>
  building === "cottage" ||
  building === "depot" ||
  building === "notice_board" ||
  building === "town_hall" ||
  building === "market" ||
  building === "wall" ||
  building === "gate";

/** Walls and gates are fortifications, not housing or civic institutions. */
const countsAsSettlementBuilding = (
  building: WorldSimTile["building"]
): boolean =>
  isActiveBuilding(building) && building !== "wall" && building !== "gate";

/**
 * True when an out-group agent is barred from entering `tile` by the
 * declarative structure affordance registry (for example an enemy wall).
 */
const structureBlocksOutgroup = (
  tile: WorldSimTile,
  agentFaction?: WorldSimFaction
): boolean => {
  if (!agentFaction) return false;
  const building = tile.building;
  if (building === null || building === "ruin") return false;
  if (tile.owner === null || tile.owner === agentFaction) return false;
  return STRUCTURE_AFFORDANCES[building].blocksOutgroup;
};

const isMaterialResource = (
  resource: TerritoryResource | null
): resource is "timber" | "stone" =>
  resource === "timber" || resource === "stone";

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
  season?: WorldSimSeason,
  agentFaction?: WorldSimFaction
): boolean => {
  if (tile.playerInfluence === "wall") return true;
  if (tile.playerInfluence === "sluice_closed") return true;
  if (structureBlocksOutgroup(tile, agentFaction)) return true;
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

const cloneInventions = (
  inventions: Partial<Record<InventionKind, AgentInventionKnowledge>>
): Partial<Record<InventionKind, AgentInventionKnowledge>> => {
  const copy: Partial<Record<InventionKind, AgentInventionKnowledge>> = {};
  for (const key of Object.keys(inventions) as InventionKind[]) {
    const knowledge = inventions[key];
    if (knowledge) copy[key] = { ...knowledge };
  }
  return copy;
};

const cloneAgents = (agents: WorldSimAgent[]): WorldSimAgent[] =>
  agents.map((agent) => ({
    ...agent,
    temperament: { ...agent.temperament },
    beliefs: cloneBeliefs(agent.beliefs),
    rumors: agent.rumors.map((rumor) => ({ ...rumor })),
    inventions: cloneInventions(agent.inventions ?? {}),
    friction: { ...agent.friction },
    trace: {
      ...agent.trace,
      motiveScores: { ...agent.trace.motiveScores },
    },
  }));

const cloneBoards = (
  boards: Record<number, NoticeBoardState>
): Record<number, NoticeBoardState> => {
  const copy: Record<number, NoticeBoardState> = {};
  for (const key of Object.keys(boards)) {
    const index = Number(key);
    const board = boards[index];
    if (!board) continue;
    copy[index] = {
      ...board,
      posts: board.posts.map((post) => ({ ...post })),
    };
  }
  return copy;
};

const cloneState = (state: WorldSimState): WorldSimState => ({
  ...state,
  tiles: state.tiles.map((tile) => ({ ...tile })),
  agents: cloneAgents(state.agents),
  boards: cloneBoards(state.boards),
  proposals: state.proposals.map((proposal) => ({
    ...proposal,
    supporters: [...proposal.supporters],
  })),
  chronicle: (state.chronicle ?? []).map((entry) => ({ ...entry })),
});

// ---------------------------------------------------------------------------
// Chronicle & inventions
// ---------------------------------------------------------------------------

const INVENTION_HEADLINE_PHRASES: Record<InventionKind, string> = {
  handcart: "a handcart",
  lantern_post: "a lantern post",
  wayfinding: "wayfinding marks",
  sluice_craft: "sluice craft",
};

const inventionLabel = (kind: InventionKind): string =>
  INVENTION_DEFINITIONS[kind].label;

const classifyInventionVisibility = (
  agent: WorldSimAgent
): AgentBeliefVisibility => {
  const generosity = agent.temperament.generosity;
  if (generosity < WORLD_SIM_GUARDED_GENEROSITY) return "secret";
  if (generosity > WORLD_SIM_GENEROUS_GENEROSITY) return "public";
  return "trusted";
};

const appendChronicle = (
  state: WorldSimState,
  kind: ChronicleEntryKind,
  headline: string
): void => {
  const sameTickKind = state.chronicle.filter(
    (entry) => entry.tick === state.tick && entry.kind === kind
  ).length;
  state.chronicle.unshift({
    id: `chronicle:${state.tick}:${kind}:${sameTickKind}`,
    tick: state.tick,
    season: state.season,
    kind,
    headline,
  });
  if (state.chronicle.length > WORLD_SIM_MAX_CHRONICLE) {
    state.chronicle.length = WORLD_SIM_MAX_CHRONICLE;
  }
};

/**
 * Cultural resistance: an out-group recipient resists a foreign invention
 * unless they already trust the other species or are in a winter/high-water
 * survival crunch.
 */
const canAdoptFromFaction = (
  state: WorldSimState,
  target: WorldSimAgent,
  senderFaction: WorldSimFaction
): boolean => {
  if (senderFaction === target.faction) return true;
  if (target.outgroupTrust > WORLD_SIM_ADOPTION_OUTGROUP_TRUST_THRESHOLD) {
    return true;
  }
  const inCrisis =
    target.energy < WORLD_SIM_CRISIS_ENERGY_THRESHOLD &&
    (state.season === "winter" || state.season === "high_water");
  return inCrisis;
};

const addInventionKnowledge = (
  state: WorldSimState,
  agent: WorldSimAgent,
  kind: InventionKind,
  source: AgentInventionSource,
  visibility: AgentBeliefVisibility,
  inventorId: string
): boolean => {
  if (agent.inventions[kind]) return false;
  agent.inventions[kind] = {
    kind,
    discoveredAtTick: state.tick,
    source,
    visibility,
    inventorId,
  };
  return true;
};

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

const isHighValueBelief = (
  belief: Pick<
    AgentTileBelief,
    "perceivedResource" | "perceivedBlocked" | "learnedValue"
  >
): boolean =>
  !belief.perceivedBlocked &&
  belief.perceivedResource !== "none" &&
  belief.learnedValue > WORLD_SIM_SECRET_LEARNED_VALUE;

/**
 * Generosity sets default secrecy for high-value resource tiles:
 * guarded agents hoard them, moderates share only with trusted neighbors,
 * and generous agents publish them freely.
 */
const classifyBeliefVisibility = (
  agent: WorldSimAgent,
  belief: Pick<
    AgentTileBelief,
    "perceivedResource" | "perceivedBlocked" | "learnedValue"
  >
): AgentBeliefVisibility => {
  if (!isHighValueBelief(belief)) return "public";
  const generosity = agent.temperament.generosity;
  if (generosity < WORLD_SIM_GUARDED_GENEROSITY) return "secret";
  if (generosity > WORLD_SIM_GENEROUS_GENEROSITY) return "public";
  return "trusted";
};

const countSecretBeliefs = (agent: WorldSimAgent): number => {
  let count = 0;
  for (const key of Object.keys(agent.beliefs)) {
    const belief = agent.beliefs[Number(key)];
    if (belief?.visibility === "secret") count += 1;
  }
  return count;
};

const syncTraceSecretCount = (agent: WorldSimAgent): void => {
  if (!agent.trace) return;
  agent.trace.secretCount = countSecretBeliefs(agent);
};

/** Guarded agents never leave a high-value tile belief shareable. */
const promoteGuardedSecrets = (agent: WorldSimAgent): void => {
  if (agent.temperament.generosity >= WORLD_SIM_GUARDED_GENEROSITY) return;
  for (const key of Object.keys(agent.beliefs)) {
    const belief = agent.beliefs[Number(key)];
    if (!belief) continue;
    if (isHighValueBelief(belief) && belief.visibility !== "secret") {
      belief.visibility = "secret";
    }
  }
};

const createInitialTrace = (): AgentDecisionTrace => ({
  tick: 0,
  intent: "explore",
  reason: "Waking on the home bank and scanning the nearby paper.",
  motiveScores: { survival: 0, harvest: 0, social: 0, institution: 0 },
  targetTileIndex: null,
  secretCount: 0,
});

const enforceBeliefLimit = (agent: WorldSimAgent): void => {
  const keys = Object.keys(agent.beliefs).map((key) => Number(key));
  if (keys.length <= WORLD_SIM_MAX_BELIEFS) {
    syncTraceSecretCount(agent);
    return;
  }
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
  syncTraceSecretCount(agent);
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
      const blocked = isTileBlocked(
        tile,
        starvedWater,
        index,
        state.season,
        agent.faction
      );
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
      const nextBelief: AgentTileBelief = {
        tileIndex: index,
        seenAtTick: tick,
        perceivedResource: tile.resource,
        perceivedAmount:
          tile.resource === "none" ? 0 : round4(clamp01(tile.resourceAmount)),
        perceivedBlocked: blocked,
        perceivedOwner: tile.owner,
        perceivedFog: round4(clamp01(tile.fogDepth)),
        learnedValue: round4(clamp01(learned)),
        source: "seen",
        visibility: "public",
        perceivedBuilding: tile.building,
      };
      nextBelief.visibility = classifyBeliefVisibility(agent, nextBelief);
      agent.beliefs[index] = nextBelief;
    }
  }
  syncTraceSecretCount(agent);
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
  const nextBelief: AgentTileBelief = {
    tileIndex: index,
    seenAtTick: state.tick,
    perceivedResource: tile.resource,
    perceivedAmount:
      tile.resource === "none" ? 0 : round4(clamp01(tile.resourceAmount)),
    perceivedBlocked: blocked,
    perceivedOwner: tile.owner,
    perceivedFog: round4(clamp01(tile.fogDepth)),
    learnedValue: round4(learned),
    source: "seen",
    visibility: "public",
    perceivedBuilding: tile.building,
  };
  nextBelief.visibility = classifyBeliefVisibility(agent, nextBelief);
  agent.beliefs[index] = nextBelief;
  syncTraceSecretCount(agent);
};

const canShareBelief = (
  sender: WorldSimAgent,
  target: WorldSimAgent,
  belief: AgentTileBelief
): boolean => {
  const visibility = belief.visibility ?? "public";
  if (visibility === "secret") return false;
  if (visibility === "trusted") {
    if (sender.faction === target.faction) return true;
    return sender.outgroupTrust > WORLD_SIM_OUTGROUP_TRUST_SHARE_THRESHOLD;
  }
  return true;
};

const mergeBeliefs = (
  sender: WorldSimAgent,
  source: Record<number, AgentTileBelief>,
  target: WorldSimAgent
): number => {
  let transferred = 0;
  const keys = Object.keys(source)
    .map((key) => Number(key))
    .sort((a, b) => a - b);
  for (const index of keys) {
    const incoming = source[index];
    if (!incoming) continue;
    if (!canShareBelief(sender, target, incoming)) continue;
    const existing = target.beliefs[index];
    if (!existing || incoming.seenAtTick > existing.seenAtTick) {
      const nextBelief: AgentTileBelief = {
        ...incoming,
        source: "gossip",
        visibility: classifyBeliefVisibility(target, incoming),
      };
      target.beliefs[index] = nextBelief;
      transferred += 1;
    }
  }
  if (transferred > 0) syncTraceSecretCount(target);
  return transferred;
};

// ---------------------------------------------------------------------------
// Physical Notice Board interaction
// ---------------------------------------------------------------------------

const ensureNoticeBoard = (
  state: WorldSimState,
  index: number
): NoticeBoardState => {
  let board = state.boards[index];
  if (!board) {
    board = { tileIndex: index, posts: [], lastUpdatedTick: state.tick };
    state.boards[index] = board;
  }
  return board;
};

const sortBoardPostsNewestFirst = (posts: BoardPost[]): BoardPost[] =>
  [...posts].sort((a, b) => {
    if (b.postedAtTick !== a.postedAtTick) {
      return b.postedAtTick - a.postedAtTick;
    }
    if (b.seenAtTick !== a.seenAtTick) return b.seenAtTick - a.seenAtTick;
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });

const findNearbyNoticeBoard = (
  state: WorldSimState,
  agent: WorldSimAgent
): { tile: WorldSimTile; index: number; distance: number } | null => {
  let best: { tile: WorldSimTile; index: number; distance: number } | null =
    null;
  for (let index = 0; index < state.tiles.length; index += 1) {
    const tile = state.tiles[index]!;
    if (tile.building !== "notice_board") continue;
    const distance = Math.hypot(tile.x - agent.x, tile.y - agent.y);
    if (distance > WORLD_SIM_NOTICE_BOARD_RADIUS + 1e-9) continue;
    if (
      best === null ||
      distance < best.distance - 1e-9 ||
      (Math.abs(distance - best.distance) <= 1e-9 && index < best.index)
    ) {
      best = { tile, index, distance };
    }
  }
  return best;
};

const postPublicBeliefsToBoard = (
  state: WorldSimState,
  agent: WorldSimAgent,
  board: NoticeBoardState
): void => {
  const candidates = Object.values(agent.beliefs)
    .filter((belief) => belief.visibility === "public")
    .sort((a, b) => {
      if (b.seenAtTick !== a.seenAtTick) {
        return b.seenAtTick - a.seenAtTick;
      }
      return a.tileIndex - b.tileIndex;
    })
    .slice(0, WORLD_SIM_BOARD_POST_LIMIT);
  for (const belief of candidates) {
    const existingIndex = board.posts.findIndex(
      (post) =>
        post.kind === "belief" &&
        post.authorId === agent.id &&
        post.tileIndex === belief.tileIndex
    );
    if (existingIndex >= 0) {
      const existing = board.posts[existingIndex]!;
      if (existing.seenAtTick >= belief.seenAtTick) continue;
    }
    const x = belief.tileIndex % state.width;
    const y = Math.floor(belief.tileIndex / state.width);
    const buildingLabel =
      belief.perceivedBuilding != null
        ? ` and ${belief.perceivedBuilding.replace("_", " ")}`
        : "";
    const post: BoardPost = {
      id: `board:${board.tileIndex}:${state.tick}:${agent.id}:${belief.tileIndex}`,
      kind: "belief",
      tileIndex: belief.tileIndex,
      x,
      y,
      seenAtTick: belief.seenAtTick,
      postedAtTick: state.tick,
      authorId: agent.id,
      faction: agent.faction,
      perceivedResource: belief.perceivedResource,
      perceivedAmount: belief.perceivedAmount,
      perceivedBlocked: belief.perceivedBlocked,
      perceivedOwner: belief.perceivedOwner,
      perceivedFog: belief.perceivedFog,
      learnedValue: belief.learnedValue,
      ...(belief.perceivedBuilding != null
        ? { perceivedBuilding: belief.perceivedBuilding }
        : {}),
      summary: `${agent.name} saw ${belief.perceivedResource}${buildingLabel} at (${x},${y})`,
    };
    if (existingIndex >= 0) {
      board.posts[existingIndex] = post;
    } else {
      board.posts.push(post);
    }
    state.boardPostsCount += 1;
    board.lastUpdatedTick = state.tick;
  }
  // Public inventions are pinned as blueprints so passers-by can learn them.
  const boardX = board.tileIndex % state.width;
  const boardY = Math.floor(board.tileIndex / state.width);
  const inventionKinds = Object.keys(agent.inventions).sort() as InventionKind[];
  for (const kind of inventionKinds) {
    const knowledge = agent.inventions[kind];
    if (!knowledge || knowledge.visibility !== "public") continue;
    if (
      board.posts.some(
        (post) => post.kind === "blueprint" && post.inventionKind === kind
      )
    ) {
      continue;
    }
    board.posts.push({
      id: `board:${board.tileIndex}:blueprint:${kind}`,
      kind: "blueprint",
      tileIndex: board.tileIndex,
      x: boardX,
      y: boardY,
      seenAtTick: knowledge.discoveredAtTick,
      postedAtTick: state.tick,
      authorId: agent.id,
      faction: agent.faction,
      perceivedResource: "none",
      perceivedAmount: 0,
      perceivedBlocked: false,
      perceivedOwner: null,
      perceivedFog: 0,
      learnedValue: 0,
      inventionKind: kind,
      inventorId: knowledge.inventorId,
      summary: `${agent.name} pinned blueprints for ${inventionLabel(kind)}`,
    });
    state.boardPostsCount += 1;
    board.lastUpdatedTick = state.tick;
  }
  if (board.posts.length > WORLD_SIM_MAX_BOARD_POSTS) {
    board.posts = sortBoardPostsNewestFirst(board.posts).slice(
      0,
      WORLD_SIM_MAX_BOARD_POSTS
    );
  }
};

const readNoticeBoardIntoBeliefs = (
  state: WorldSimState,
  agent: WorldSimAgent,
  board: NoticeBoardState
): void => {
  if (board.posts.length === 0) return;
  const ordered = [...board.posts].sort((a, b) => {
    if (a.seenAtTick !== b.seenAtTick) return a.seenAtTick - b.seenAtTick;
    if (a.postedAtTick !== b.postedAtTick) {
      return a.postedAtTick - b.postedAtTick;
    }
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });
  let reads = 0;
  for (const post of ordered) {
    if (post.kind === "blueprint") {
      const kind = post.inventionKind;
      if (!kind || agent.inventions[kind]) continue;
      if (!canAdoptFromFaction(state, agent, post.faction)) continue;
      const learned = addInventionKnowledge(
        state,
        agent,
        kind,
        "board",
        "public",
        post.inventorId ?? post.authorId
      );
      if (learned) {
        reads += 1;
        if (post.faction !== agent.faction) {
          appendChronicle(
            state,
            "adoption",
            `${agent.name} read ${inventionLabel(kind)} blueprints on the Notice Board and carried the idea across species lines.`
          );
        }
      }
      continue;
    }
    if (post.kind !== "belief") continue;
    if (post.authorId === agent.id) continue;
    const existing = agent.beliefs[post.tileIndex];
    const isNewer =
      !existing ||
      post.seenAtTick > existing.seenAtTick ||
      (post.seenAtTick === existing.seenAtTick &&
        existing.source === "gossip");
    if (!isNewer) continue;
    if (
      existing &&
      existing.source === "board" &&
      existing.seenAtTick >= post.seenAtTick
    ) {
      continue;
    }
    const nextBelief: AgentTileBelief = {
      tileIndex: post.tileIndex,
      seenAtTick: post.seenAtTick,
      perceivedResource: post.perceivedResource,
      perceivedAmount: post.perceivedAmount,
      perceivedBlocked: post.perceivedBlocked,
      perceivedOwner: post.perceivedOwner,
      perceivedFog: post.perceivedFog,
      learnedValue: post.learnedValue,
      source: "board",
      visibility: "public",
      ...(post.perceivedBuilding != null
        ? { perceivedBuilding: post.perceivedBuilding }
        : {}),
    };
    nextBelief.visibility = classifyBeliefVisibility(agent, nextBelief);
    agent.beliefs[post.tileIndex] = nextBelief;
    reads += 1;
  }
  if (reads > 0) {
    state.boardReadsCount += reads;
    syncTraceSecretCount(agent);
    enforceBeliefLimit(agent);
  }
};

const interactWithNearbyNoticeBoard = (
  state: WorldSimState,
  agent: WorldSimAgent
): void => {
  const nearby = findNearbyNoticeBoard(state, agent);
  if (!nearby) return;
  const board = ensureNoticeBoard(state, nearby.index);
  postPublicBeliefsToBoard(state, agent, board);
  readNoticeBoardIntoBeliefs(state, agent, board);
};

// ---------------------------------------------------------------------------
// Rumors & trust
// ---------------------------------------------------------------------------

const compareRumors = (a: AgentRumor, b: AgentRumor): number => {
  const priorityDiff = RUMOR_PRIORITY[b.kind] - RUMOR_PRIORITY[a.kind];
  if (priorityDiff !== 0) return priorityDiff;
  if (Math.abs(b.strength - a.strength) > 1e-9) {
    return b.strength - a.strength;
  }
  if (b.tick !== a.tick) return b.tick - a.tick;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
};

const adjustOutgroupTrust = (agent: WorldSimAgent, delta: number): void => {
  agent.outgroupTrust = round4(
    clamp(agent.outgroupTrust + delta, -1, 1)
  );
};

const applyRumorTrust = (agent: WorldSimAgent, rumor: AgentRumor): void => {
  if (rumor.faction === agent.faction) return;
  const effect = RUMOR_TRUST_EFFECT[rumor.kind];
  if (effect === undefined) return;
  const strength = clamp(rumor.strength, 0, 1);
  adjustOutgroupTrust(agent, effect * strength);
};

const addRumor = (
  agent: WorldSimAgent,
  rumor: AgentRumor,
  applyTrust = true
): boolean => {
  if (agent.rumors.some((existing) => existing.id === rumor.id)) return false;
  const sorted = [...agent.rumors, { ...rumor }].sort(compareRumors);
  const kept = sorted.slice(0, WORLD_SIM_MAX_RUMORS);
  if (!kept.some((entry) => entry.id === rumor.id)) return false;
  agent.rumors = kept;
  if (applyTrust) applyRumorTrust(agent, rumor);
  return true;
};

const decayRumors = (agent: WorldSimAgent): void => {
  if (agent.rumors.length === 0) return;
  const survivors: AgentRumor[] = [];
  for (const rumor of agent.rumors) {
    const decayed = round4(
      Math.max(0, rumor.strength - RUMOR_DECAY_PER_STEP[rumor.kind])
    );
    if (decayed < RUMOR_MIN_STRENGTH) continue;
    survivors.push({ ...rumor, strength: decayed });
  }
  agent.rumors = survivors;
};

const propagateRumors = (
  sourceRumors: readonly AgentRumor[],
  target: WorldSimAgent
): number => {
  if (sourceRumors.length === 0) return 0;
  const ordered = [...sourceRumors].sort(compareRumors);
  let transferred = 0;
  for (const rumor of ordered) {
    if (addRumor(target, rumor)) transferred += 1;
  }
  return transferred;
};

/**
 * Ideas-as-memes: non-secret inventions spread through gossip, subject to
 * faction/trust sharing rules and the recipient's cultural resistance.
 */
const shareInventions = (
  state: WorldSimState,
  sender: WorldSimAgent,
  source: Partial<Record<InventionKind, AgentInventionKnowledge>>,
  target: WorldSimAgent
): number => {
  const kinds = Object.keys(source).sort() as InventionKind[];
  let transferred = 0;
  for (const kind of kinds) {
    const knowledge = source[kind];
    if (!knowledge || knowledge.visibility === "secret") continue;
    if (target.inventions[kind]) continue;
    if (knowledge.visibility === "trusted") {
      if (
        sender.faction !== target.faction &&
        sender.outgroupTrust <= WORLD_SIM_OUTGROUP_TRUST_SHARE_THRESHOLD
      ) {
        continue;
      }
    }
    if (!canAdoptFromFaction(state, target, sender.faction)) continue;
    const learned = addInventionKnowledge(
      state,
      target,
      kind,
      "gossip",
      knowledge.visibility,
      knowledge.inventorId
    );
    if (!learned) continue;
    transferred += 1;
    if (sender.species !== target.species) {
      appendChronicle(
        state,
        "adoption",
        `${target.name} learned ${inventionLabel(kind)} from ${sender.name}, carrying the idea across species lines.`
      );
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
  outgroupTrust: 0,
  rumors: [],
  inventions: {},
  friction: { staleInfoTrips: 0, longHaulTrips: 0, soloBlocks: 0 },
  trace: createInitialTrace(),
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
    } else if (countsAsSettlementBuilding(tile.building)) {
      if (tile.owner === "west") westBuildings += 1;
      else if (tile.owner === "east") eastBuildings += 1;
    }
  }
  return { westBuildings, eastBuildings, ruinsCount };
};

type BuildingDegradeCause = "raid" | "abandon" | "starvation";

const degradeBuilding = (
  state: WorldSimState,
  tile: WorldSimTile,
  cause: BuildingDegradeCause = "abandon"
): void => {
  if (!isActiveBuilding(tile.building)) return;
  const wasNoticeBoard = tile.building === "notice_board";
  if (countsAsSettlementBuilding(tile.building)) {
    if (tile.owner === "west") {
      state.westBuildings = Math.max(0, state.westBuildings - 1);
    } else if (tile.owner === "east") {
      state.eastBuildings = Math.max(0, state.eastBuildings - 1);
    }
  }
  tile.building = "ruin";
  if (wasNoticeBoard) {
    delete state.boards[tile.y * state.width + tile.x];
  }
  if (cause === "raid") {
    // A raid leaves a short visible burning beat and persistent soot scar.
    tile.burningUntilElapsed = round4(
      state.elapsedSeconds + WORLD_SIM_BURNING_SECONDS
    );
    tile.scorch = round4(clamp01(Math.max(tile.scorch, 0.78)));
  } else {
    tile.burningUntilElapsed = 0;
    tile.scorch = round4(clamp01(Math.max(tile.scorch, 0.08)));
  }
  state.ruinsCount += 1;
};

/**
 * Deterministically burns the nearest active building owned by the raid's
 * victim faction within `WORLD_SIM_RAID_BUILDING_RADIUS` of the meeting point.
 */
const raidNearbyBuilding = (
  state: WorldSimState,
  victimFaction: WorldSimFaction,
  originX: number,
  originY: number
): void => {
  let best: WorldSimTile | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;
  let bestIndex = Number.POSITIVE_INFINITY;
  const maxDistSq = WORLD_SIM_RAID_BUILDING_RADIUS * WORLD_SIM_RAID_BUILDING_RADIUS;
  for (let index = 0; index < state.tiles.length; index += 1) {
    const tile = state.tiles[index]!;
    if (tile.owner !== victimFaction || !isActiveBuilding(tile.building)) {
      continue;
    }
    const dx = tile.x - originX;
    const dy = tile.y - originY;
    const distSq = dx * dx + dy * dy;
    if (distSq > maxDistSq + 1e-9) continue;
    if (
      best === null ||
      distSq < bestDistSq - 1e-9 ||
      (Math.abs(distSq - bestDistSq) <= 1e-9 && index < bestIndex)
    ) {
      best = tile;
      bestDistSq = distSq;
      bestIndex = index;
    }
  }
  if (best) degradeBuilding(state, best, "raid");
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
          burningUntilElapsed: 0,
          scorch: 0,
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
          burningUntilElapsed: 0,
          scorch: 0,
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
    boards: {},
    proposals: [],
    boardPostsCount: 0,
    boardReadsCount: 0,
    chronicle: [],
    inventionsDiscoveredCount: 0,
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
    promoteGuardedSecrets(agent);
    syncTraceSecretCount(agent);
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

/** True when a tile sits on the contested seam between the two territories. */
const isSeamTile = (state: WorldSimState, tile: WorldSimTile): boolean => {
  if (tile.owner !== null) {
    let touchesOther = false;
    forEachNeighbor(tile.x, tile.y, state.width, state.height, (_nx, _ny, nIndex) => {
      const neighbor = state.tiles[nIndex]!;
      if (neighbor.owner !== null && neighbor.owner !== tile.owner) {
        touchesOther = true;
      }
    });
    return touchesOther;
  }
  let touchesWest = false;
  let touchesEast = false;
  forEachNeighbor(tile.x, tile.y, state.width, state.height, (_nx, _ny, nIndex) => {
    const neighbor = state.tiles[nIndex]!;
    if (neighbor.owner === "west") touchesWest = true;
    else if (neighbor.owner === "east") touchesEast = true;
  });
  return touchesWest && touchesEast;
};

const applyEarlyWinterShock = (state: WorldSimState): void => {
  const centerX = (state.width - 1) / 2;
  const centerY = (state.height - 1) / 2;
  const maxDist = Math.hypot(centerX, centerY) || 1;
  for (const tile of state.tiles) {
    const centrality = clamp01(
      1 - Math.hypot(tile.x - centerX, tile.y - centerY) / maxDist
    );
    // Cold mist creeps inward from the edges, pressing hardest toward the middle.
    tile.fogDepth = round4(clamp01(tile.fogDepth + 0.05 + centrality * 0.08));
  }
  for (const agent of state.agents) {
    agent.energy = round4(clamp01(agent.energy - 0.02));
  }
  appendChronicle(
    state,
    "shock",
    "An early winter bites the island — cold mist creeps inward from the edges."
  );
};

const applyFlashFloodShock = (state: WorldSimState): void => {
  const targets = new Set<number>();
  for (const tile of state.tiles) {
    if (tile.resource !== "water") continue;
    const index = tileIndex(tile.x, tile.y, state.width);
    targets.add(index);
    forEachNeighbor(tile.x, tile.y, state.width, state.height, (_nx, _ny, nIndex) => {
      targets.add(nIndex);
    });
  }
  const centerLeft = Math.floor((state.width - 1) / 2);
  const centerRight = Math.ceil((state.width - 1) / 2);
  for (let index = 0; index < state.tiles.length; index += 1) {
    const tile = state.tiles[index]!;
    const onSeam = isSeamTile(state, tile);
    const middleNeutral =
      tile.owner === null && (tile.x === centerLeft || tile.x === centerRight);
    if (onSeam || middleNeutral) targets.add(index);
  }
  const ordered = [...targets].sort((a, b) => a - b);
  let drenched = 0;
  for (const index of ordered) {
    const tile = state.tiles[index]!;
    if (tile.playerInfluence === "wall" || isActiveBuilding(tile.building)) {
      continue;
    }
    tile.resource = "water";
    tile.resourceAmount = round4(
      clamp01(Math.max(tile.resourceAmount, 0.78))
    );
    tile.roadWear = round4(clamp01(tile.roadWear * 0.5));
    tile.fogDepth = round4(clamp01(tile.fogDepth + 0.04));
    drenched += 1;
  }
  appendChronicle(
    state,
    "shock",
    `A flash flood spills across the seam, drenching ${drenched} low tile${
      drenched === 1 ? "" : "s"
    } with fresh water.`
  );
};

const applySeamBountyShock = (state: WorldSimState): void => {
  const bountyResources: readonly TerritoryResource[] = [
    "meadow",
    "timber",
    "stone",
  ];
  const centerLeft = Math.floor((state.width - 1) / 2);
  const centerRight = Math.ceil((state.width - 1) / 2);
  let enriched = 0;
  for (let index = 0; index < state.tiles.length; index += 1) {
    const tile = state.tiles[index]!;
    const onSeam = isSeamTile(state, tile);
    const middleNeutral =
      tile.owner === null && (tile.x === centerLeft || tile.x === centerRight);
    const eligible = tile.owner === null || onSeam || middleNeutral;
    if (!eligible) continue;
    if (tile.playerInfluence === "wall") continue;
    const roll = hashUnit(state.seed, state.tick, index, 0xba0);
    if (tile.resource === "none") {
      const pick =
        Math.floor(roll * bountyResources.length) % bountyResources.length;
      tile.resource = bountyResources[pick]!;
    }
    const previousAmount = tile.resourceAmount;
    tile.resourceAmount = round4(
      clamp01(Math.max(tile.resourceAmount, 0.82 + roll * 0.16))
    );
    if (tile.resource !== "none" || tile.resourceAmount > previousAmount) {
      enriched += 1;
    }
  }
  appendChronicle(
    state,
    "shock",
    `A seam bounty blooms across the middle — ${enriched} neutral tile${
      enriched === 1 ? "" : "s"
    } brim with fresh food, timber and stone.`
  );
};

const applyShock = (state: WorldSimState, shock: WorldSimShockKind): void => {
  if (shock === "early_winter") applyEarlyWinterShock(state);
  else if (shock === "flash_flood") applyFlashFloodShock(state);
  else applySeamBountyShock(state);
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
    } else if (action.type === "trigger_shock") {
      applyShock(current, action.shock);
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

    // A raided building's fire burns out after its short deterministic beat;
    // the tile stays a scorched ruin.
    if (
      tile.burningUntilElapsed > 0 &&
      state.elapsedSeconds >= tile.burningUntilElapsed
    ) {
      tile.burningUntilElapsed = 0;
    }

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
    if (
      isTileBlocked(
        state.tiles[index]!,
        starvedWater,
        index,
        state.season,
        agent.faction
      )
    ) {
      continue;
    }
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
  // Safe fallback: the faction's home bank at the agent's current row.
  let bestX = agent.faction === "west" ? 0 : state.width - 1;
  let bestY = clamp(Math.round(agent.y), 0, state.height - 1);
  let bestScore = Number.NEGATIVE_INFINITY;
  const keys = Object.keys(agent.beliefs)
    .map((key) => Number(key))
    .sort((a, b) => a - b);
  for (const index of keys) {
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

/**
 * Agents only return to dropoffs they personally know about (a depot/cottage
 * in their own beliefs), falling back to their faction's home bank.
 */
const findNearestDropoff = (
  state: WorldSimState,
  agent: WorldSimAgent
): { x: number; y: number; known: boolean } => {
  const homeX = agent.faction === "west" ? 0 : state.width - 1;
  let bestX = homeX;
  let bestY = clamp(Math.round(agent.y), 0, state.height - 1);
  let bestDist = Math.hypot(bestX - agent.x, bestY - agent.y);
  let known = false;

  const keys = Object.keys(agent.beliefs)
    .map((key) => Number(key))
    .sort((a, b) => a - b);
  for (const index of keys) {
    const belief = agent.beliefs[index];
    if (!belief || belief.perceivedBlocked) continue;
    if (belief.perceivedOwner !== agent.faction) continue;
    const perceivedBuilding = belief.perceivedBuilding;
    if (
      perceivedBuilding === null ||
      perceivedBuilding === undefined ||
      perceivedBuilding === "ruin" ||
      !STRUCTURE_AFFORDANCES[perceivedBuilding].isDropoff
    ) {
      continue;
    }
    const coords = decomposeTileIndex(index, state.width);
    const dist = Math.hypot(coords.x - agent.x, coords.y - agent.y);
    if (dist < bestDist - 1e-9) {
      bestDist = dist;
      bestX = coords.x;
      bestY = coords.y;
      known = true;
    }
  }
  return { x: bestX, y: bestY, known };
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

const noteSoloBlock = (agent: WorldSimAgent): void => {
  agent.friction.soloBlocks += 1;
};

const findNearestOtherAgent = (
  state: WorldSimState,
  agent: WorldSimAgent,
  agentIndex: number,
  maxDistance: number
): { other: WorldSimAgent; distance: number } | null => {
  let best: { other: WorldSimAgent; distance: number } | null = null;
  for (let i = 0; i < state.agents.length; i += 1) {
    if (i === agentIndex) continue;
    const other = state.agents[i]!;
    const distance = Math.hypot(other.x - agent.x, other.y - agent.y);
    if (
      distance > 0.01 &&
      distance < maxDistance &&
      (best === null || distance < best.distance - 1e-9)
    ) {
      best = { other, distance };
    }
  }
  return best;
};

const carryReturnThresholdFor = (agent: WorldSimAgent): number =>
  CARRY_RETURN_THRESHOLD *
  getAgentInventionModifiers(agent).carryMultiplier;

const computeMotiveScores = (
  state: WorldSimState,
  agent: WorldSimAgent,
  inDeepFog: boolean
): AgentDecisionTrace["motiveScores"] => {
  const carryFraction = clamp01(
    agent.carriedAmount / carryReturnThresholdFor(agent)
  );
  const frictionTotal =
    agent.friction.staleInfoTrips +
    agent.friction.longHaulTrips +
    agent.friction.soloBlocks;
  return {
    survival: clamp01(
      0.08 +
        (1 - agent.energy) * 0.72 +
        (inDeepFog ? 0.3 : 0) +
        carryFraction * 0.22
    ),
    harvest: clamp01(
      0.1 +
        (agent.carriedResource === null ? 0.28 : 0.05) +
        (1 - carryFraction) * 0.38
    ),
    social: clamp01(
      0.05 +
        Math.max(0, agent.temperament.sociability) * 0.7 +
        (agent.rumors.length > 0 ? 0.12 : 0) +
        (state.gossipExchanges > 0 ? 0.05 : 0)
    ),
    institution: clamp01(
      0.04 +
        frictionTotal * 0.12 +
        Math.max(0, agent.temperament.ambition) * 0.15
    ),
  };
};

const commitDecision = (
  state: WorldSimState,
  agent: WorldSimAgent,
  intent: WorldSimIntent,
  targetX: number,
  targetY: number,
  reason: string
): void => {
  agent.intent = intent;
  agent.targetX = targetX;
  agent.targetY = targetY;
  const clampedX = clamp(Math.round(targetX), 0, state.width - 1);
  const clampedY = clamp(Math.round(targetY), 0, state.height - 1);
  const currentTile = state.tiles[currentTileIndex(state, agent)];
  const inDeepFog = (currentTile?.fogDepth ?? 0) > TERRITORY_FOG_THRESHOLD;
  const scores = computeMotiveScores(state, agent, inDeepFog);
  if (intent === "return_home" || intent === "rest") {
    scores.survival = clamp01(scores.survival + 0.25);
  } else if (intent === "harvest") {
    scores.harvest = clamp01(scores.harvest + 0.25);
  } else if (intent === "socialize") {
    scores.social = clamp01(scores.social + 0.3);
  }
  agent.trace = {
    tick: state.tick,
    intent,
    reason:
      reason.length > 0
        ? reason
        : `Choosing ${intent} toward (${clampedX},${clampedY})`,
    motiveScores: {
      survival: round4(scores.survival),
      harvest: round4(scores.harvest),
      social: round4(scores.social),
      institution: round4(scores.institution),
    },
    targetTileIndex: tileIndex(clampedX, clampedY, state.width),
    secretCount: countSecretBeliefs(agent),
  };
};

const describeBeliefSource = (source: AgentBeliefSource): string => {
  if (source === "gossip") return "heard through gossip";
  if (source === "board") return "read on Notice Board";
  return "seen firsthand";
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
    (agent.carriedAmount >= carryReturnThresholdFor(agent) ||
      agent.energy < 0.28)
  ) {
    const dropoff = findNearestDropoff(state, agent);
    const distance = Math.hypot(dropoff.x - agent.x, dropoff.y - agent.y);
    if (distance > WORLD_SIM_LONG_HAUL_DISTANCE) {
      agent.friction.longHaulTrips += 1;
    }
    commitDecision(
      state,
      agent,
      "return_home",
      dropoff.x,
      dropoff.y,
      `Returning ${agent.carriedResource} to ${dropoff.known ? "known depot" : "home bank"} at (${dropoff.x},${dropoff.y})${
        distance > WORLD_SIM_LONG_HAUL_DISTANCE ? " — long haul" : ""
      }`
    );
    return;
  }

  if (agent.energy <= REST_ENTER_ENERGY) {
    if (inDeepFog) {
      // Never camp in deep fog: retreat to the nearest known warm/clear tile first.
      const shelter = findNearestClearTile(state, agent);
      if (findNearestOtherAgent(state, agent, agentIndex, 2.5) === null) {
        noteSoloBlock(agent);
      }
      commitDecision(
        state,
        agent,
        "return_home",
        shelter.x,
        shelter.y,
        `Fleeing deep fog to clear ground at (${shelter.x},${shelter.y}) — too drained to rest here`
      );
      return;
    }
    commitDecision(
      state,
      agent,
      "rest",
      Math.round(agent.x),
      Math.round(agent.y),
      `Resting at (${Math.round(agent.x)},${Math.round(agent.y)}) to recover energy`
    );
    return;
  }

  // If chilled in deep fog with moderate/low energy, pull back to clear ground.
  if (inDeepFog && agent.energy < 0.55) {
    const shelter = findNearestClearTile(state, agent);
    if (findNearestOtherAgent(state, agent, agentIndex, 2.5) === null) {
      noteSoloBlock(agent);
    }
    commitDecision(
      state,
      agent,
      "explore",
      shelter.x,
      shelter.y,
      `Seeking clear ground at (${shelter.x},${shelter.y}) — fog is draining this ${profile.favoriteResource} forager`
    );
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
      commitDecision(
        state,
        agent,
        "harvest",
        coords.x,
        coords.y,
        `Heading to (${coords.x},${coords.y}) for ${harvestBelief.perceivedResource} — ${describeBeliefSource(
          harvestBelief.source
        )}, value ${harvestBelief.learnedValue}`
      );
      return;
    }
  }

  // Social agents occasionally pause to seek a nearby neighbor.
  if (agent.temperament.sociability > 0.4) {
    const nearest = findNearestOtherAgent(state, agent, agentIndex, 2.5);
    if (
      nearest !== null &&
      hashUnit(state.seed, state.tick, agentIndex, 0x33) < 0.3
    ) {
      commitDecision(
        state,
        agent,
        "socialize",
        Math.round(nearest.other.x),
        Math.round(nearest.other.y),
        `Approaching ${nearest.other.name} at (${Math.round(nearest.other.x)},${Math.round(
          nearest.other.y
        )}) to share news`
      );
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
  const scoutedTile = state.tiles[tileIndex(targetX, targetY, width)];
  const scoutedResource =
    scoutedTile && scoutedTile.resource !== "none"
      ? ` where ${scoutedTile.resource} may be`
      : "";
  commitDecision(
    state,
    agent,
    "explore",
    targetX,
    targetY,
    `Scouting (${targetX},${targetY}) across the ${state.season.replace(
      "_",
      " "
    )} paper${scoutedResource}`
  );
};

const claimOrReinforceCurrentTile = (
  state: WorldSimState,
  agent: WorldSimAgent,
  dt: number,
  starvedWater: ReadonlySet<number>
): void => {
  const index = currentTileIndex(state, agent);
  const tile = state.tiles[index]!;
  if (
    isTileBlocked(tile, starvedWater, index, undefined, agent.faction)
  ) {
    return;
  }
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

/**
 * A fully boxed-in agent (for example a coastal critter cut off by high water)
 * would otherwise never reach any adjacent tile. When every neighboring tile
 * is blocked, let it wade one tile toward its target so it can escape the trap.
 */
const tryWadeFromBlockedPocket = (
  state: WorldSimState,
  agent: WorldSimAgent,
  targetX: number,
  targetY: number,
  starvedWater: ReadonlySet<number>
): { x: number; y: number } | null => {
  const cx = clamp(Math.round(agent.x), 0, state.width - 1);
  const cy = clamp(Math.round(agent.y), 0, state.height - 1);
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inBounds(nx, ny, state.width, state.height)) continue;
      const ni = tileIndex(nx, ny, state.width);
      if (
        !isTileBlocked(
          state.tiles[ni]!,
          starvedWater,
          ni,
          state.season,
          agent.faction
        )
      ) {
        return null;
      }
    }
  }
  const tx = clamp(targetX, 0, state.width - 1);
  const ty = clamp(targetY, 0, state.height - 1);
  let best: { x: number; y: number; score: number } | null = null;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inBounds(nx, ny, state.width, state.height)) continue;
      const ni = tileIndex(nx, ny, state.width);
      const tile = state.tiles[ni]!;
      if (
        tile.playerInfluence === "wall" ||
        tile.playerInfluence === "sluice_closed" ||
        structureBlocksOutgroup(tile, agent.faction)
      ) {
        continue;
      }
      const score = -Math.hypot(nx - tx, ny - ty);
      if (
        !best ||
        score > best.score + 1e-9 ||
        (Math.abs(score - best.score) <= 1e-9 &&
          ni < tileIndex(best.x, best.y, state.width))
      ) {
        best = { x: nx, y: ny, score };
      }
    }
  }
  if (!best) return null;
  agent.x = best.x;
  agent.y = best.y;
  agent.energy = round4(clamp01(agent.energy - TRAVEL_ENERGY_PER_TILE));
  const ni = tileIndex(best.x, best.y, state.width);
  state.tiles[ni]!.roadWear = round4(
    clamp01(state.tiles[ni]!.roadWear + ROAD_WEAR_PER_TILE * 0.5)
  );
  return { x: best.x, y: best.y };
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
  const inventionRoadBonus =
    1 +
    startTile.roadWear * getAgentInventionModifiers(agent).roadSpeedBonus;
  const speed =
    AGENT_BASE_SPEED *
    (0.85 + profile.expansionRate * 0.15) *
    getRoadSpeedMultiplier(startTile.roadWear) *
    inventionRoadBonus *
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
      isTileBlocked(
        midTile,
        starvedWater,
        midIndex,
        state.season,
        agent.faction
      );
    const nextBlocked =
      changesTile &&
      isTileBlocked(
        nextTile,
        starvedWater,
        nextIndex,
        state.season,
        agent.faction
      );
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
    // Detour around water or an enemy wall to a passable adjacent tile that
    // makes progress toward a reachable target tile.
    const goalX = clamp(Math.round(targetX), 0, state.width - 1);
    const goalY = clamp(Math.round(targetY), 0, state.height - 1);
    const goalIndex = tileIndex(goalX, goalY, state.width);
    const goalBlocked = isTileBlocked(
      state.tiles[goalIndex]!,
      starvedWater,
      goalIndex,
      state.season,
      agent.faction
    );
    if (!goalBlocked) {
      const cx = clamp(Math.round(agent.x), 0, state.width - 1);
      const cy = clamp(Math.round(agent.y), 0, state.height - 1);
      const detourCandidates: {
        x: number;
        y: number;
        dist: number;
        index: number;
      }[] = [];
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (!inBounds(nx, ny, state.width, state.height)) continue;
          const ni = tileIndex(nx, ny, state.width);
          if (
            isTileBlocked(
              state.tiles[ni]!,
              starvedWater,
              ni,
              state.season,
              agent.faction
            )
          ) {
            continue;
          }
          detourCandidates.push({
            x: nx,
            y: ny,
            dist: Math.hypot(nx - targetX, ny - targetY),
            index: ni,
          });
        }
      }
      detourCandidates.sort((a, b) => a.dist - b.dist || a.index - b.index);
      for (const candidate of detourCandidates) {
        const dirX = candidate.x - agent.x;
        const dirY = candidate.y - agent.y;
        const dist = Math.hypot(dirX, dirY);
        if (dist <= 1e-6) continue;
        const attempt = buildAttempt(
          dirX / dist,
          dirY / dist,
          Math.min(dist, stepDistance)
        );
        if (!attempt.blocked && attempt.travel > 0) {
          chosen = attempt;
          break;
        }
      }
    }
  }
  if (chosen === null) {
    // Hit a wall or sluice: stop and learn that the route is blocked.
    if (
      primary.blockedTile.resource === "water" &&
      state.season === "high_water"
    ) {
      noteSoloBlock(agent);
    }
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
    const wadeTarget = tryWadeFromBlockedPocket(
      state,
      agent,
      targetX,
      targetY,
      starvedWater
    );
    const blockerLabel =
      primary.blockedTile.resource === "water" &&
      state.season === "high_water"
        ? "water"
        : primary.blockedTile.building === "wall"
          ? "wall"
          : "rough ground";
    commitDecision(
      state,
      agent,
      "explore",
      wadeTarget ? wadeTarget.x : agent.x,
      wadeTarget ? wadeTarget.y : agent.y,
      `Blocked by ${blockerLabel} near (${primary.blockedTile.x},${primary.blockedTile.y}); ${
        wadeTarget ? "wading toward open ground" : "turning to explore"
      }`
    );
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
  interactWithNearbyNoticeBoard(state, agent);
  const currentIdx = currentTileIndex(state, agent);
  const currentTile = state.tiles[currentIdx]!;
  const inDeepFog = currentTile.fogDepth > TERRITORY_FOG_THRESHOLD;
  if (inDeepFog && dt > 0) {
    const profile = profileForSpecies(agent.species);
    const fogDrainMultiplier =
      getAgentInventionModifiers(agent).fogDrainMultiplier;
    const fogDrain =
      (WORLD_SIM_FOG_ENERGY_DRAIN_PER_SECOND / Math.max(0.5, profile.fogResilience)) *
      dt *
      fogDrainMultiplier;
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
      commitDecision(
        state,
        agent,
        "explore",
        shelter.x,
        shelter.y,
        `Waking to escape deep fog toward clear ground at (${shelter.x},${shelter.y})`
      );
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
    (agent.carriedAmount >= carryReturnThresholdFor(agent) ||
      agent.energy < 0.28) &&
    agent.intent !== "return_home"
  ) {
    const dropoff = findNearestDropoff(state, agent);
    const distance = Math.hypot(dropoff.x - agent.x, dropoff.y - agent.y);
    if (distance > WORLD_SIM_LONG_HAUL_DISTANCE) {
      agent.friction.longHaulTrips += 1;
    }
    commitDecision(
      state,
      agent,
      "return_home",
      dropoff.x,
      dropoff.y,
      `Carrying ${agent.carriedResource ?? "supplies"} back to ${
        dropoff.known ? "known depot" : "home bank"
      } at (${dropoff.x},${dropoff.y})${
        distance > WORLD_SIM_LONG_HAUL_DISTANCE ? " — long haul" : ""
      }`
    );
  } else if (
    agent.energy <= REST_ENTER_ENERGY &&
    agent.intent !== "rest" &&
    agent.carriedAmount <= 0.001 &&
    !inDeepFog
  ) {
    commitDecision(
      state,
      agent,
      "rest",
      Math.round(agent.x),
      Math.round(agent.y),
      `Resting at (${Math.round(agent.x)},${Math.round(agent.y)}) to recover energy`
    );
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
      else if (
        isTileBlocked(
          targetTile,
          starvedWater,
          targetIndex,
          state.season,
          agent.faction
        )
      ) {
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
    const distanceBeforeMove = Math.hypot(
      agent.targetX - agent.x,
      agent.targetY - agent.y
    );
    const wasOnTarget = distanceBeforeMove <= 0.55;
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
        state.season,
        agent.faction
      );
      const targetBelief = agent.beliefs[targetNowIndex];
      const arrivedAtTarget = !wasOnTarget && onTarget;
      if (
        arrivedAtTarget &&
        !blocked &&
        tile.resource !== "none" &&
        tile.resourceAmount < WORLD_SIM_STALE_RESOURCE_THRESHOLD &&
        targetBelief !== undefined &&
        targetBelief.perceivedResource !== "none"
      ) {
        agent.friction.staleInfoTrips += 1;
      }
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
// Community institutions & project proposals
// ---------------------------------------------------------------------------

interface ProjectSite {
  x: number;
  y: number;
  index: number;
}

const findNearbyTownHall = (
  townHalls: readonly WorldSimTile[],
  agent: WorldSimAgent
): WorldSimTile | null => {
  let best: WorldSimTile | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const hall of townHalls) {
    const distance = Math.hypot(hall.x - agent.x, hall.y - agent.y);
    if (distance > WORLD_SIM_TOWN_HALL_RADIUS + 1e-9) continue;
    if (distance < bestDist - 1e-9) {
      best = hall;
      bestDist = distance;
    }
  }
  return best;
};

const findProjectSite = (
  state: WorldSimState,
  kind: ProjectProposalKind,
  faction: WorldSimFaction,
  originX: number,
  originY: number
): ProjectSite | null => {
  const oppositeFaction: WorldSimFaction = faction === "west" ? "east" : "west";
  const enemyTiles: WorldSimTile[] = [];
  for (const tile of state.tiles) {
    if (tile.owner === oppositeFaction) enemyTiles.push(tile);
  }
  let best: ProjectSite | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < state.tiles.length; index += 1) {
    const tile = state.tiles[index]!;
    if (tile.playerInfluence === "wall") continue;
    let touchesOpposite = false;
    let touchesOwn = tile.owner === faction;
    forEachNeighbor(
      tile.x,
      tile.y,
      state.width,
      state.height,
      (_nx, _ny, nIndex) => {
        const neighbor = state.tiles[nIndex]!;
        if (neighbor.owner === oppositeFaction) touchesOpposite = true;
        if (neighbor.owner === faction) touchesOwn = true;
      }
    );
    let nearestEnemyDist = 6;
    if (enemyTiles.length > 0) {
      nearestEnemyDist = Number.POSITIVE_INFINITY;
      for (const enemy of enemyTiles) {
        const d = Math.hypot(enemy.x - tile.x, enemy.y - tile.y);
        if (d < nearestEnemyDist) nearestEnemyDist = d;
      }
    }
    const originDist = Math.hypot(originX - tile.x, originY - tile.y);
    let score: number;
    if (kind === "market") {
      if (tile.building !== null && tile.building !== "ruin") continue;
      if (tile.owner !== faction && tile.owner !== null) continue;
      if (tile.resource === "water") continue;
      if (tile.playerInfluence === "sluice_closed") continue;
      score =
        (touchesOpposite ? 100 : 0) +
        (tile.owner === faction ? 6 : 0) +
        (touchesOwn ? 2 : 0) +
        tile.roadWear * 2 +
        tile.strength -
        nearestEnemyDist * 2.5 -
        originDist * 0.25;
    } else if (kind === "bridge") {
      if (tile.resource !== "water") continue;
      if (tile.playerInfluence === "bridge") continue;
      score =
        (touchesOpposite ? 40 : 0) +
        (touchesOwn ? 20 : 0) +
        tile.roadWear * 2 -
        nearestEnemyDist * 0.6 -
        originDist * 0.3;
    } else {
      if (tile.resource !== "water") continue;
      if (
        tile.playerInfluence === "sluice_closed" ||
        tile.playerInfluence === "bridge"
      ) {
        continue;
      }
      score =
        (touchesOwn ? 30 : 0) +
        (touchesOpposite ? 5 : 0) +
        tile.roadWear * 2 -
        originDist * 0.4 -
        nearestEnemyDist * 0.2;
    }
    if (
      score > bestScore + 1e-9 ||
      (Math.abs(score - bestScore) <= 1e-9 &&
        best !== null &&
        index < best.index)
    ) {
      bestScore = score;
      best = { x: tile.x, y: tile.y, index };
    }
  }
  return best;
};

const createProjectProposal = (
  state: WorldSimState,
  kind: ProjectProposalKind,
  site: ProjectSite,
  faction: WorldSimFaction,
  proposerId: string
): ProjectProposal => {
  const proposal: ProjectProposal = {
    id: `proposal:${state.tick}:${state.proposals.length}:${kind}`,
    kind,
    x: site.x,
    y: site.y,
    faction,
    proposerId,
    progress: 0,
    cost: WORLD_SIM_PROJECT_COST,
    supporters: [proposerId],
    createdAtTick: state.tick,
    completed: false,
  };
  state.proposals.push(proposal);
  return proposal;
};

const completeProjectProposal = (
  state: WorldSimState,
  proposal: ProjectProposal
): void => {
  proposal.completed = true;
  proposal.progress = proposal.cost;
  if (!inBounds(proposal.x, proposal.y, state.width, state.height)) return;
  const index = tileIndex(proposal.x, proposal.y, state.width);
  const tile = state.tiles[index]!;
  if (proposal.kind === "market") {
    let target: WorldSimTile | null = null;
    if (
      (tile.building === null || tile.building === "ruin") &&
      tile.playerInfluence !== "wall" &&
      tile.playerInfluence !== "sluice_closed"
    ) {
      target = tile;
    } else {
      const fallback = findProjectSite(
        state,
        "market",
        proposal.faction,
        proposal.x,
        proposal.y
      );
      if (fallback) target = state.tiles[fallback.index] ?? null;
    }
    if (target) {
      const marketTile = target;
      if (marketTile.owner === null) marketTile.owner = proposal.faction;
      marketTile.building = "market";
      marketTile.strength = round4(Math.max(marketTile.strength, 0.56));
      marketTile.burningUntilElapsed = 0;
      marketTile.scorch = round4(clamp01(marketTile.scorch * 0.55));
      marketTile.fogDepth = Math.min(marketTile.fogDepth, 0.06);
      marketTile.fogExposureTicks = 0;
      marketTile.erasedRecently = false;
      clearFogAround(state, marketTile.x, marketTile.y, 1, 0.06);
      if (proposal.faction === "west") state.westBuildings += 1;
      else state.eastBuildings += 1;
      appendChronicle(
        state,
        "institution",
        `A Crossroads Market opens on the seam at (${marketTile.x},${marketTile.y}).`
      );
    }
  } else if (proposal.kind === "bridge") {
    tile.playerInfluence = "bridge";
    clearFogAround(state, tile.x, tile.y, 1, 0.12);
  } else {
    tile.playerInfluence = "sluice_closed";
    tile.fogExposureTicks = 0;
  }
};

const communityInstitutionPass = (state: WorldSimState): void => {
  const townHalls = state.tiles.filter(
    (tile) => tile.building === "town_hall"
  );
  if (townHalls.length > 0) {
    const seasonNeed =
      state.season === "high_water" || state.season === "winter";
    for (let i = 0; i < state.agents.length; i += 1) {
      const agent = state.agents[i]!;
      const hall = findNearbyTownHall(townHalls, agent);
      if (!hall) continue;
      const trustsOutgroup =
        agent.outgroupTrust > WORLD_SIM_MARKET_TRUST_THRESHOLD;
      if (!trustsOutgroup && !seasonNeed) continue;
      let proposed = false;
      if (
        trustsOutgroup &&
        !state.proposals.some((proposal) => proposal.kind === "market")
      ) {
        const site = findProjectSite(
          state,
          "market",
          agent.faction,
          hall.x,
          hall.y
        );
        if (site) {
          createProjectProposal(state, "market", site, agent.faction, agent.id);
          proposed = true;
        }
      }
      if (!proposed && (seasonNeed || trustsOutgroup)) {
        const order: ProjectProposalKind[] = trustsOutgroup
          ? ["bridge", "sluice"]
          : ["sluice", "bridge"];
        for (const kind of order) {
          if (state.proposals.some((proposal) => proposal.kind === kind)) {
            continue;
          }
          const site = findProjectSite(
            state,
            kind,
            agent.faction,
            hall.x,
            hall.y
          );
          if (site) {
            createProjectProposal(state, kind, site, agent.faction, agent.id);
            break;
          }
        }
      }
    }
  }

  const activeProposals = state.proposals.filter(
    (proposal) => !proposal.completed && proposal.progress < proposal.cost - 1e-9
  );
  if (activeProposals.length === 0) return;
  for (const proposal of activeProposals) {
    for (let i = 0; i < state.agents.length; i += 1) {
      const agent = state.agents[i]!;
      if (agent.carriedAmount <= 1e-4) continue;
      if (!isMaterialResource(agent.carriedResource)) continue;
      const nearSite =
        Math.hypot(agent.x - proposal.x, agent.y - proposal.y) <=
        WORLD_SIM_TOWN_HALL_RADIUS + 1e-9;
      let nearHall = false;
      for (const hall of townHalls) {
        if (
          Math.hypot(agent.x - hall.x, agent.y - hall.y) <=
          WORLD_SIM_TOWN_HALL_RADIUS + 1e-9
        ) {
          nearHall = true;
          break;
        }
      }
      if (!nearSite && !nearHall) continue;
      const remaining = round4(Math.max(0, proposal.cost - proposal.progress));
      if (remaining <= 1e-4) break;
      const contribution = round4(
        Math.min(agent.carriedAmount, remaining)
      );
      if (contribution <= 0) continue;
      agent.carriedAmount = round4(
        Math.max(0, agent.carriedAmount - contribution)
      );
      if (agent.carriedAmount <= 1e-4) {
        agent.carriedAmount = 0;
        agent.carriedResource = null;
      }
      const effectiveContribution =
        contribution *
        getAgentInventionModifiers(agent).projectContributionMultiplier;
      proposal.progress = round4(
        Math.min(proposal.cost, proposal.progress + effectiveContribution)
      );
      if (!proposal.supporters.includes(agent.id)) {
        proposal.supporters.push(agent.id);
      }
      if (proposal.progress >= proposal.cost - 1e-9) {
        completeProjectProposal(state, proposal);
        break;
      }
    }
  }
};

// ---------------------------------------------------------------------------
// Physicalized bias: emergent border walls & reconciled gates
// ---------------------------------------------------------------------------

const pickBorderWallTile = (
  state: WorldSimState,
  faction: WorldSimFaction
): WorldSimTile | null => {
  const enemyFaction: WorldSimFaction = faction === "west" ? "east" : "west";
  let best: WorldSimTile | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  const centerX = (state.width - 1) / 2;
  for (let index = 0; index < state.tiles.length; index += 1) {
    const tile = state.tiles[index]!;
    if (tile.owner !== faction) continue;
    if (tile.building !== null && tile.building !== "ruin") continue;
    if (tile.resource === "water") continue;
    if (
      tile.playerInfluence === "wall" ||
      tile.playerInfluence === "sluice_closed"
    ) {
      continue;
    }
    let touchesEnemy = false;
    forEachNeighbor(
      tile.x,
      tile.y,
      state.width,
      state.height,
      (_nx, _ny, nIndex) => {
        if (state.tiles[nIndex]!.owner === enemyFaction) touchesEnemy = true;
      }
    );
    if (!touchesEnemy) continue;
    const score =
      tile.strength * 2 +
      tile.roadWear -
      Math.abs(tile.x - centerX) * 0.02;
    if (
      best === null ||
      score > bestScore + 1e-9 ||
      (Math.abs(score - bestScore) <= 1e-9 &&
        index < best.y * state.width + best.x)
    ) {
      best = tile;
      bestScore = score;
    }
  }
  return best;
};

const raiseBorderWall = (
  state: WorldSimState,
  tile: WorldSimTile,
  faction: WorldSimFaction
): void => {
  tile.building = "wall";
  tile.burningUntilElapsed = 0;
  tile.scorch = round4(clamp01(tile.scorch * 0.55));
  tile.fogDepth = Math.min(tile.fogDepth, 0.15);
  tile.fogExposureTicks = 0;
  tile.erasedRecently = false;
  appendChronicle(
    state,
    "institution",
    `A border wall rises on the ${faction} seam at (${tile.x},${tile.y}).`
  );
};

/**
 * Low faction trust (or an active raid rumor) makes a threatened faction spend
 * materials to raise a wall along its owned seam with the other faction.
 */
const wallEmergencePass = (state: WorldSimState): void => {
  for (const faction of ["west", "east"] as const) {
    const factionAgents = state.agents.filter(
      (agent) => agent.faction === faction
    );
    if (factionAgents.length === 0) continue;
    const averageTrust =
      factionAgents.reduce((sum, agent) => sum + agent.outgroupTrust, 0) /
      factionAgents.length;
    const raidRumorPresent = factionAgents.some((agent) =>
      agent.rumors.some((rumor) => rumor.kind === "raid")
    );
    if (
      averageTrust >= WORLD_SIM_WALL_TRUST_THRESHOLD &&
      !raidRumorPresent
    ) {
      continue;
    }
    const materials =
      faction === "west" ? state.westMaterials : state.eastMaterials;
    if (materials < WORLD_SIM_WALL_COST - 1e-9) continue;
    const tile = pickBorderWallTile(state, faction);
    if (!tile) continue;
    if (faction === "west") {
      state.westMaterials = round4(
        Math.max(0, state.westMaterials - WORLD_SIM_WALL_COST)
      );
      state.westResources = round4(state.westFood + state.westMaterials);
    } else {
      state.eastMaterials = round4(
        Math.max(0, state.eastMaterials - WORLD_SIM_WALL_COST)
      );
      state.eastResources = round4(state.eastFood + state.eastMaterials);
    }
    raiseBorderWall(state, tile, faction);
  }
};

/**
 * Trusting agents walking near their own wall reconcile physicalized bias by
 * opening a gate: the tile stops blocking out-group movement and the chronicle
 * records the cooperation milestone.
 */
const gateReconciliationPass = (state: WorldSimState): void => {
  for (const agent of state.agents) {
    if (agent.outgroupTrust <= WORLD_SIM_GATE_TRUST_THRESHOLD) continue;
    let best: WorldSimTile | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const tile of state.tiles) {
      if (tile.owner !== agent.faction || tile.building !== "wall") continue;
      const distance = Math.hypot(tile.x - agent.x, tile.y - agent.y);
      if (distance > WORLD_SIM_GATE_RADIUS + 1e-9) continue;
      if (distance < bestDist - 1e-9) {
        best = tile;
        bestDist = distance;
      }
    }
    if (!best) continue;
    best.building = "gate";
    best.burningUntilElapsed = 0;
    best.scorch = round4(clamp01(best.scorch * 0.55));
    best.fogDepth = Math.min(best.fogDepth, 0.12);
    best.fogExposureTicks = 0;
    best.erasedRecently = false;
    appendChronicle(
      state,
      "cooperation",
      `${agent.name} opens a gate in the ${agent.faction} wall at (${best.x},${best.y}).`
    );
  }
};

// ---------------------------------------------------------------------------
// Upkeep, starvation & surplus growth
// ---------------------------------------------------------------------------

const pickOwnedBuildTile = (
  state: WorldSimState,
  faction: WorldSimFaction,
  homeX: number,
  central: boolean
): WorldSimTile | null => {
  const centerX = (state.width - 1) / 2;
  const centerY = (state.height - 1) / 2;
  let best: WorldSimTile | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const tile of state.tiles) {
    if (tile.owner !== faction) continue;
    if (tile.building !== null && tile.building !== "ruin") continue;
    if (tile.strength < TERRITORY_SKETCH_THRESHOLD) continue;
    if (tile.x === 0 || tile.x === state.width - 1) continue;
    if (
      tile.playerInfluence === "wall" ||
      tile.playerInfluence === "sluice_closed"
    ) {
      continue;
    }
    const inlandDist = Math.abs(tile.x - homeX);
    const score = central
      ? tile.roadWear * 2.5 -
        (Math.abs(tile.x - centerX) + Math.abs(tile.y - centerY)) * 0.6 +
        tile.strength
      : tile.roadWear * 2 + inlandDist * 0.35 + tile.strength;
    if (score > bestScore) {
      bestScore = score;
      best = tile;
    }
  }
  return best;
};

const placeOwnedBuilding = (
  state: WorldSimState,
  tile: WorldSimTile,
  building: ActiveWorldSimBuildingKind,
  faction: WorldSimFaction
): void => {
  tile.building = building;
  tile.burningUntilElapsed = 0;
  tile.scorch = round4(clamp01(tile.scorch * 0.55));
  clearFogAround(state, tile.x, tile.y, 1, 0.06);
  if (building === "notice_board") {
    const index = tile.y * state.width + tile.x;
    state.boards[index] = {
      tileIndex: index,
      posts: [],
      lastUpdatedTick: state.tick,
    };
  }
  if (faction === "west") state.westBuildings += 1;
  else state.eastBuildings += 1;
  if (
    building === "notice_board" ||
    building === "town_hall" ||
    building === "market"
  ) {
    const label =
      building === "notice_board"
        ? "A Notice Board"
        : building === "town_hall"
          ? "A Town Hall"
          : "A Crossroads Market";
    appendChronicle(
      state,
      "institution",
      `${label} rises on the ${faction} bank at (${tile.x},${tile.y}).`
    );
  }
};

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

    // Autonomous building: friction can raise Notice Boards or Town Halls;
    // otherwise spend materials on an inland depot/cottage.
    if (materials >= WORLD_SIM_BUILDING_COST) {
      const totalStaleTrips = factionAgents.reduce(
        (sum, agent) => sum + agent.friction.staleInfoTrips,
        0
      );
      const totalSoloBlocks = factionAgents.reduce(
        (sum, agent) => sum + agent.friction.soloBlocks,
        0
      );
      const hasHighSociability = factionAgents.some(
        (agent) =>
          agent.temperament.sociability >
          WORLD_SIM_TOWN_HALL_SOCIABILITY_THRESHOLD
      );
      const hasNoticeBoard = state.tiles.some(
        (tile) => tile.owner === faction && tile.building === "notice_board"
      );
      const hasTownHall = state.tiles.some(
        (tile) => tile.owner === faction && tile.building === "town_hall"
      );

      let specialKind: ActiveWorldSimBuildingKind | null = null;
      let specialTile: WorldSimTile | null = null;
      if (
        totalStaleTrips >= WORLD_SIM_NOTICE_BOARD_FRICTION_THRESHOLD &&
        !hasNoticeBoard
      ) {
        const tile = pickOwnedBuildTile(state, faction, homeX, true);
        if (tile) {
          specialTile = tile;
          specialKind = "notice_board";
        }
      }
      if (
        specialKind === null &&
        totalSoloBlocks >= WORLD_SIM_TOWN_HALL_FRICTION_THRESHOLD &&
        hasHighSociability &&
        !hasTownHall
      ) {
        const tile = pickOwnedBuildTile(state, faction, homeX, true);
        if (tile) {
          specialTile = tile;
          specialKind = "town_hall";
        }
      }

      if (specialKind !== null && specialTile !== null) {
        materials = round4(materials - WORLD_SIM_BUILDING_COST);
        placeOwnedBuilding(state, specialTile, specialKind, faction);
        if (faction === "west") {
          state.westMaterials = materials;
          state.westResources = round4(food + materials);
        } else {
          state.eastMaterials = materials;
          state.eastResources = round4(food + materials);
        }
      } else {
        const candidate = pickOwnedBuildTile(state, faction, homeX, false);
        if (candidate) {
          materials = round4(materials - WORLD_SIM_BUILDING_COST);
          const existingBldgs =
            faction === "west" ? state.westBuildings : state.eastBuildings;
          const buildingKind: ActiveWorldSimBuildingKind =
            existingBldgs < 2 ? "depot" : "cottage";
          placeOwnedBuilding(state, candidate, buildingKind, faction);
          if (faction === "west") {
            state.westMaterials = materials;
            state.westResources = round4(food + materials);
          } else {
            state.eastMaterials = materials;
            state.eastResources = round4(food + materials);
          }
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

    // Immigration / growth: surplus food + housing capacity + owned land
    // attracts a newcomer.
    const factionBuildings =
      faction === "west" ? state.westBuildings : state.eastBuildings;
    let ownedLandTiles = 0;
    for (let i = 0; i < state.tiles.length; i += 1) {
      const tile = state.tiles[i]!;
      if (tile.owner === faction && tile.resource !== "water") {
        ownedLandTiles += 1;
      }
    }
    const housingCap = 4 + factionBuildings * 2;
    const territoryCap = Math.max(4, Math.floor(ownedLandTiles / 2));
    const populationCap = Math.min(housingCap, territoryCap);
    const spawnBudget = food >= WORLD_SIM_SPAWN_COST + WORLD_SIM_SPAWN_RESERVE
      ? "food"
      : afterUpkeep >= WORLD_SIM_SPAWN_COST + WORLD_SIM_SPAWN_RESERVE
        ? "total"
        : null;
    if (spawnBudget !== null && factionAgents.length < populationCap) {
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
// Organic invention discovery (Eureka)
// ---------------------------------------------------------------------------

const isNearMaterialResource = (
  state: WorldSimState,
  agent: WorldSimAgent,
  currentTile: WorldSimTile
): boolean => {
  if (isMaterialResource(agent.carriedResource)) return true;
  if (isMaterialResource(currentTile.resource)) return true;
  let near = false;
  forEachNeighbor(
    currentTile.x,
    currentTile.y,
    state.width,
    state.height,
    (_nx, _ny, nIndex) => {
      if (isMaterialResource(state.tiles[nIndex]!.resource)) near = true;
    }
  );
  return near;
};

const inventIfNew = (
  state: WorldSimState,
  agent: WorldSimAgent,
  kind: InventionKind,
  triggerReason: string
): boolean => {
  if (agent.inventions[kind]) return false;
  const visibility = classifyInventionVisibility(agent);
  addInventionKnowledge(
    state,
    agent,
    kind,
    "invented",
    visibility,
    agent.id
  );
  state.inventionsDiscoveredCount += 1;
  appendChronicle(
    state,
    "invention",
    `${agent.name} invented ${INVENTION_HEADLINE_PHRASES[kind]} ${triggerReason}.`
  );
  return true;
};

const inventionDiscoveryPass = (state: WorldSimState): void => {
  for (const agent of state.agents) {
    const currentTile = state.tiles[currentTileIndex(state, agent)]!;
    const inFog = currentTile.fogDepth > TERRITORY_FOG_THRESHOLD;
    if (
      !agent.inventions.handcart &&
      agent.friction.longHaulTrips >= 2 &&
      agent.carriedResource !== null &&
      agent.carriedAmount > 0 &&
      currentTile.roadWear >= WORLD_SIM_WORN_ROAD_THRESHOLD
    ) {
      inventIfNew(
        state,
        agent,
        "handcart",
        "after hauling loads along a worn road"
      );
    }
    if (
      !agent.inventions.lantern_post &&
      (inFog || state.season === "winter") &&
      agent.friction.soloBlocks >= 1
    ) {
      inventIfNew(
        state,
        agent,
        "lantern_post",
        "to hold back the chill mist alone"
      );
    }
    if (!agent.inventions.wayfinding && agent.friction.staleInfoTrips >= 2) {
      const nearBoard = findNearbyNoticeBoard(state, agent) !== null;
      if (
        nearBoard ||
        currentTile.roadWear >= WORLD_SIM_WORN_ROAD_THRESHOLD
      ) {
        inventIfNew(
          state,
          agent,
          "wayfinding",
          "to keep stale directions from wasting trips"
        );
      }
    }
    if (
      !agent.inventions.sluice_craft &&
      state.season === "high_water" &&
      agent.friction.soloBlocks >= 1 &&
      isNearMaterialResource(state, agent, currentTile)
    ) {
      inventIfNew(
        state,
        agent,
        "sluice_craft",
        "to manage rising water with timber and stone"
      );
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
    const perceptionRadius =
      WORLD_SIM_PERCEPTION_RADIUS *
      getAgentInventionModifiers(agent).perceptionMultiplier;
    senseAgent(next, agent, starvedWater, perceptionRadius, next.tick);
    enforceBeliefLimit(agent);
    promoteGuardedSecrets(agent);
    syncTraceSecretCount(agent);
    decayRumors(agent);
  }

  // 3a. Friction + local context can spark an organic Eureka discovery.
  inventionDiscoveryPass(next);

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
      const aRumorSnapshot = a.rumors.map((rumor) => ({ ...rumor }));
      const bRumorSnapshot = b.rumors.map((rumor) => ({ ...rumor }));
      const aInventionSnapshot = cloneInventions(a.inventions);
      const bInventionSnapshot = cloneInventions(b.inventions);
      const toATransfers = mergeBeliefs(b, bSnapshot, a);
      const toBTransfers = mergeBeliefs(a, aSnapshot, b);
      const rumorsToA = propagateRumors(bRumorSnapshot, a);
      const rumorsToB = propagateRumors(aRumorSnapshot, b);
      const inventionsToA = shareInventions(
        next,
        b,
        bInventionSnapshot,
        a
      );
      const inventionsToB = shareInventions(
        next,
        a,
        aInventionSnapshot,
        b
      );
      a.lastGossipTick = next.tick;
      b.lastGossipTick = next.tick;
      if (
        toATransfers +
          toBTransfers +
          rumorsToA +
          rumorsToB +
          inventionsToA +
          inventionsToB >
        0
      ) {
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
        const meetX = round4((a.x + b.x) * 0.5);
        const meetY = round4((a.y + b.y) * 0.5);

        if (
          !aStarving &&
          !bStarving &&
          aStock > 0.25 &&
          bStock > 0.25 &&
          a.outgroupTrust > TRUST_REFUSAL_THRESHOLD &&
          b.outgroupTrust > TRUST_REFUSAL_THRESHOLD &&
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
          adjustOutgroupTrust(a, DIRECT_TRADE_TRUST);
          adjustOutgroupTrust(b, DIRECT_TRADE_TRUST);
          addRumor(a, {
            id: `trade:${next.tick}:${i}:${j}:${a.id}`,
            kind: "trade",
            x: meetX,
            y: meetY,
            faction: b.faction,
            tick: next.tick,
            strength: 1,
            source: a.id,
          });
          addRumor(b, {
            id: `trade:${next.tick}:${i}:${j}:${b.id}`,
            kind: "trade",
            x: meetX,
            y: meetY,
            faction: a.faction,
            tick: next.tick,
            strength: 1,
            source: b.id,
          });
        } else if (aStarving && !bStarving && b.carriedAmount > 0.1) {
          const stolen = round4(Math.min(0.25, b.carriedAmount));
          b.carriedAmount = round4(clamp01(b.carriedAmount - stolen));
          if (b.carriedAmount <= 0.001) b.carriedResource = null;
          if (a.carriedResource === null) {
            a.carriedResource = b.carriedResource ?? "meadow";
          }
          a.carriedAmount = round4(clamp01(a.carriedAmount + stolen));
          next.raidCount += 1;
          raidNearbyBuilding(next, b.faction, meetX, meetY);
          // Raider resents hoarding; victim fears raids. Bad news is stickier.
          adjustOutgroupTrust(a, -DIRECT_HOARD_TRUST);
          adjustOutgroupTrust(b, -DIRECT_RAID_TRUST);
          addRumor(a, {
            id: `hoard:${next.tick}:${i}:${j}:${a.id}`,
            kind: "hoard",
            x: meetX,
            y: meetY,
            faction: b.faction,
            tick: next.tick,
            strength: 0.9,
            source: a.id,
          });
          addRumor(b, {
            id: `raid:${next.tick}:${i}:${j}:${b.id}`,
            kind: "raid",
            x: meetX,
            y: meetY,
            faction: a.faction,
            tick: next.tick,
            strength: 1,
            source: b.id,
          });
        } else if (bStarving && !aStarving && a.carriedAmount > 0.1) {
          const stolen = round4(Math.min(0.25, a.carriedAmount));
          a.carriedAmount = round4(clamp01(a.carriedAmount - stolen));
          if (a.carriedAmount <= 0.001) a.carriedResource = null;
          if (b.carriedResource === null) {
            b.carriedResource = a.carriedResource ?? "meadow";
          }
          b.carriedAmount = round4(clamp01(b.carriedAmount + stolen));
          next.raidCount += 1;
          raidNearbyBuilding(next, a.faction, meetX, meetY);
          adjustOutgroupTrust(b, -DIRECT_HOARD_TRUST);
          adjustOutgroupTrust(a, -DIRECT_RAID_TRUST);
          addRumor(b, {
            id: `hoard:${next.tick}:${i}:${j}:${b.id}`,
            kind: "hoard",
            x: meetX,
            y: meetY,
            faction: a.faction,
            tick: next.tick,
            strength: 0.9,
            source: b.id,
          });
          addRumor(a, {
            id: `raid:${next.tick}:${i}:${j}:${a.id}`,
            kind: "raid",
            x: meetX,
            y: meetY,
            faction: b.faction,
            tick: next.tick,
            strength: 1,
            source: a.id,
          });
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

  // 3a. Town Hall proposals and collective project contributions.
  communityInstitutionPass(next);

  // 3b. Upkeep, starvation decay, and surplus growth pass.
  upkeepAndGrowthPass(next, starvedWater, safeDt);

  // 3c. Physicalized bias: trusting neighbors open gates, threatened
  // factions raise border walls.
  gateReconciliationPass(next);
  wallEmergencePass(next);

  // 4. Derived signals pass.
  deriveSignals(next);
  return next;
};
