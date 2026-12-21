/**
 * Compact, JSON-serializable inspection view of the deterministic WorldSim.
 *
 * Pure data only (no React, Three.js, DOM, or platform APIs). Intended for
 * headless CLI proofs, local MCP tools, and the dev-only `window.__villageInspect`
 * hook in the live `/village` scene.
 */

import type {
  AgentDecisionTrace,
  WorldSimAgent,
  WorldSimBuildingKind,
  WorldSimFaction,
  WorldSimIntent,
  WorldSimSeason,
  WorldSimState,
} from "./worldSim";
import { STRUCTURE_AFFORDANCES } from "./affordances";
import type { TerritoryPhase, TerritoryResource, TerritoryWinner } from "./territory";
import type { VillagerSpecies } from "./personalities";

export interface WorldSimInspectionBuilding {
  x: number;
  y: number;
  kind: WorldSimBuildingKind;
  owner: WorldSimFaction | null;
  /** Present only while a raided building is still visibly burning. */
  burning?: true;
  /** Present only when scorch/soot history is non-zero. */
  scorch?: number;
}

export interface WorldSimInspectionAgentTrace {
  tick: number;
  intent: WorldSimIntent;
  reason: string;
  motiveScores: AgentDecisionTrace["motiveScores"];
  targetTileIndex: number | null;
  secretCount: number;
}

export interface WorldSimInspectionAgent {
  id: string;
  name: string;
  species: VillagerSpecies;
  faction: WorldSimFaction;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  intent: WorldSimIntent;
  energy: number;
  carriedResource: TerritoryResource | null;
  carriedAmount: number;
  outgroupTrust: number;
  trace: WorldSimInspectionAgentTrace;
  distanceToTarget: number;
  /** Cheap snapshot heuristic: has a target but is on blocked ground or out of energy. */
  stuck: boolean;
}

export interface WorldSimFactionInspection {
  species: VillagerSpecies;
  resources: number;
  food: number;
  materials: number;
  buildings: number;
  tiles: number;
}

export interface WorldSimInspectionCounts {
  gossipExchanges: number;
  tradeExchanges: number;
  raids: number;
  immigrants: number;
  emigrants: number;
  erased: number;
}

export interface WorldSimInspection {
  seed: number;
  tick: number;
  elapsedSeconds: number;
  width: number;
  height: number;
  season: WorldSimSeason;
  phase: TerritoryPhase;
  winner: TerritoryWinner;
  tension: number;
  complementarity: number;
  topWhisper: string;
  westSpecies: VillagerSpecies;
  eastSpecies: VillagerSpecies;
  west: WorldSimFactionInspection;
  east: WorldSimFactionInspection;
  population: number;
  ruinsCount: number;
  wornRoadCount: number;
  counts: WorldSimInspectionCounts;
  buildings: WorldSimInspectionBuilding[];
  agents: WorldSimInspectionAgent[];
  stuckAgents: string[];
}

const round4 = (value: number): number =>
  Number.isFinite(value) ? Math.round(value * 10_000) / 10_000 : 0;

const isTileBlocked = (
  state: WorldSimState,
  x: number,
  y: number,
  agentFaction?: WorldSimAgent["faction"]
): boolean => {
  if (x < 0 || y < 0 || x >= state.width || y >= state.height) return true;
  const tile = state.tiles[y * state.width + x];
  if (!tile) return true;
  if (tile.playerInfluence === "wall") return true;
  if (tile.playerInfluence === "sluice_closed") return true;
  if (
    agentFaction &&
    tile.building !== null &&
    tile.building !== "ruin" &&
    tile.owner !== null &&
    tile.owner !== agentFaction &&
    STRUCTURE_AFFORDANCES[tile.building].blocksOutgroup
  ) {
    return true;
  }
  if (state.season === "high_water" && tile.resource === "water") return true;
  return false;
};

const inspectAgent = (
  state: WorldSimState,
  agent: WorldSimAgent
): WorldSimInspectionAgent => {
  const distanceToTarget = Math.hypot(
    agent.targetX - agent.x,
    agent.targetY - agent.y
  );
  const gridX = Math.round(agent.x);
  const gridY = Math.round(agent.y);
  const traveling =
    agent.intent === "explore" ||
    agent.intent === "harvest" ||
    agent.intent === "return_home" ||
    agent.intent === "claim";
  const stuck =
    traveling &&
    distanceToTarget > 0.75 &&
    (agent.energy <= 0.01 ||
      isTileBlocked(state, gridX, gridY, agent.faction));
  const trace = agent.trace;
  return {
    id: agent.id,
    name: agent.name,
    species: agent.species,
    faction: agent.faction,
    x: round4(agent.x),
    y: round4(agent.y),
    targetX: round4(agent.targetX),
    targetY: round4(agent.targetY),
    intent: agent.intent,
    energy: round4(agent.energy),
    carriedResource: agent.carriedResource,
    carriedAmount: round4(agent.carriedAmount),
    outgroupTrust: round4(agent.outgroupTrust),
    trace: {
      tick: trace?.tick ?? state.tick,
      intent: trace?.intent ?? agent.intent,
      reason: trace?.reason ?? "",
      motiveScores: {
        survival: round4(trace?.motiveScores.survival ?? 0),
        harvest: round4(trace?.motiveScores.harvest ?? 0),
        social: round4(trace?.motiveScores.social ?? 0),
        institution: round4(trace?.motiveScores.institution ?? 0),
      },
      targetTileIndex: trace?.targetTileIndex ?? null,
      secretCount: trace?.secretCount ?? 0,
    },
    distanceToTarget: round4(distanceToTarget),
    stuck,
  };
};

/**
 * Returns a compact deterministic snapshot of `WorldSimState` suitable for
 * `JSON.stringify`, CLI output, and dev inspection hooks.
 */
export function inspectWorldSim(state: WorldSimState): WorldSimInspection {
  const buildings: WorldSimInspectionBuilding[] = [];
  for (const tile of state.tiles) {
    if (tile.building === null) continue;
    const building: WorldSimInspectionBuilding = {
      x: tile.x,
      y: tile.y,
      kind: tile.building,
      owner: tile.owner,
    };
    if (tile.burningUntilElapsed > state.elapsedSeconds) {
      building.burning = true;
    }
    if (tile.scorch > 0) {
      building.scorch = round4(tile.scorch);
    }
    buildings.push(building);
  }

  const agents = state.agents.map((agent) => inspectAgent(state, agent));
  const stuckAgents = agents.filter((agent) => agent.stuck).map((agent) => agent.id);

  return {
    seed: state.seed,
    tick: state.tick,
    elapsedSeconds: round4(state.elapsedSeconds),
    width: state.width,
    height: state.height,
    season: state.season,
    phase: state.phase,
    winner: state.winner,
    tension: round4(state.tension),
    complementarity: round4(state.complementarity),
    topWhisper: state.topWhisper,
    westSpecies: state.westSpecies,
    eastSpecies: state.eastSpecies,
    west: {
      species: state.westSpecies,
      resources: round4(state.westResources),
      food: round4(state.westFood),
      materials: round4(state.westMaterials),
      buildings: state.westBuildings,
      tiles: state.westTileCount,
    },
    east: {
      species: state.eastSpecies,
      resources: round4(state.eastResources),
      food: round4(state.eastFood),
      materials: round4(state.eastMaterials),
      buildings: state.eastBuildings,
      tiles: state.eastTileCount,
    },
    population: state.agents.length,
    ruinsCount: state.ruinsCount,
    wornRoadCount: state.wornRoadCount,
    counts: {
      gossipExchanges: state.gossipExchanges,
      tradeExchanges: state.tradeExchanges,
      raids: state.raidCount,
      immigrants: state.immigrantsCount,
      emigrants: state.emigrantsCount,
      erased: state.erasedCount,
    },
    buildings,
    agents,
    stuckAgents,
  };
}
