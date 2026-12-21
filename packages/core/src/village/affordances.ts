/**
 * Declarative structure and invention affordance registry for the live
 * WorldSim. Pure data + pure helpers only (zero-UI, runtime-agnostic).
 */

import type { InventionKind, WorldSimAgent } from "./worldSim";

export type StructureAffordanceKind =
  | "cottage"
  | "depot"
  | "notice_board"
  | "town_hall"
  | "market"
  | "wall"
  | "gate";

export interface StructureAffordance {
  /** Enemy-owned structures with this flag block out-group agents. */
  blocksOutgroup: boolean;
  /** Agents may return carried goods to a known structure with this flag. */
  isDropoff: boolean;
  /** Tile radius of reassuring warmth/shelter (0 = none). */
  warmthRadius: number;
  /** Structure gathers or broadcasts local information. */
  infoHub: boolean;
  /** Bonus applied to cross-faction trade near this structure. */
  tradeBonus: number;
}

export const STRUCTURE_AFFORDANCES: Record<
  StructureAffordanceKind,
  StructureAffordance
> = {
  cottage: {
    blocksOutgroup: false,
    isDropoff: true,
    warmthRadius: 1,
    infoHub: false,
    tradeBonus: 0,
  },
  depot: {
    blocksOutgroup: false,
    isDropoff: true,
    warmthRadius: 1,
    infoHub: false,
    tradeBonus: 0,
  },
  notice_board: {
    blocksOutgroup: false,
    isDropoff: false,
    warmthRadius: 0,
    infoHub: true,
    tradeBonus: 0,
  },
  town_hall: {
    blocksOutgroup: false,
    isDropoff: false,
    warmthRadius: 2,
    infoHub: true,
    tradeBonus: 0.05,
  },
  market: {
    blocksOutgroup: false,
    isDropoff: false,
    warmthRadius: 1,
    infoHub: true,
    tradeBonus: 0.2,
  },
  wall: {
    blocksOutgroup: true,
    isDropoff: false,
    warmthRadius: 0,
    infoHub: false,
    tradeBonus: 0,
  },
  gate: {
    blocksOutgroup: false,
    isDropoff: false,
    warmthRadius: 1,
    infoHub: false,
    tradeBonus: 0.1,
  },
};

export interface InventionDefinition {
  label: string;
  carryMultiplier: number;
  roadSpeedBonus: number;
  fogDrainMultiplier: number;
  perceptionMultiplier: number;
  projectContributionMultiplier: number;
}

export const INVENTION_DEFINITIONS: Record<
  InventionKind,
  InventionDefinition
> = {
  handcart: {
    label: "handcart",
    carryMultiplier: 1.5,
    roadSpeedBonus: 0.18,
    fogDrainMultiplier: 1,
    perceptionMultiplier: 1,
    projectContributionMultiplier: 1,
  },
  lantern_post: {
    label: "lantern post",
    carryMultiplier: 1,
    roadSpeedBonus: 0,
    fogDrainMultiplier: 0.5,
    perceptionMultiplier: 1,
    projectContributionMultiplier: 1,
  },
  wayfinding: {
    label: "wayfinding marks",
    carryMultiplier: 1,
    roadSpeedBonus: 0,
    fogDrainMultiplier: 1,
    perceptionMultiplier: 1.35,
    projectContributionMultiplier: 1,
  },
  sluice_craft: {
    label: "sluice craft",
    carryMultiplier: 1,
    roadSpeedBonus: 0,
    fogDrainMultiplier: 1,
    perceptionMultiplier: 1,
    projectContributionMultiplier: 1.5,
  },
};

export interface AgentInventionModifiers {
  carryMultiplier: number;
  roadSpeedBonus: number;
  fogDrainMultiplier: number;
  perceptionMultiplier: number;
  projectContributionMultiplier: number;
}

export const DEFAULT_AGENT_INVENTION_MODIFIERS: Readonly<AgentInventionModifiers> =
  {
    carryMultiplier: 1,
    roadSpeedBonus: 0,
    fogDrainMultiplier: 1,
    perceptionMultiplier: 1,
    projectContributionMultiplier: 1,
  };

/**
 * Combines the affordances of every invention an agent personally knows.
 * Multiplicative modifiers multiply; road-speed bonuses add.
 */
export function getAgentInventionModifiers(
  agent?: Pick<WorldSimAgent, "inventions"> | null
): AgentInventionModifiers {
  const modifiers: AgentInventionModifiers = {
    ...DEFAULT_AGENT_INVENTION_MODIFIERS,
  };
  const inventions = agent?.inventions;
  if (!inventions) return modifiers;
  for (const kind of Object.keys(INVENTION_DEFINITIONS) as InventionKind[]) {
    if (!inventions[kind]) continue;
    const definition = INVENTION_DEFINITIONS[kind];
    modifiers.carryMultiplier *= definition.carryMultiplier;
    modifiers.roadSpeedBonus += definition.roadSpeedBonus;
    modifiers.fogDrainMultiplier *= definition.fogDrainMultiplier;
    modifiers.perceptionMultiplier *= definition.perceptionMultiplier;
    modifiers.projectContributionMultiplier *=
      definition.projectContributionMultiplier;
  }
  return modifiers;
}
