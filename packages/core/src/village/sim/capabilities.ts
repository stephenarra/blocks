/**
 * Village simulation capability registry and profiles.
 *
 * The kernel (graph, cargo, claims, fixed step, environment deltas) is fixed.
 * Capabilities are named subsystems registered by profile. The live product
 * always uses `living`; headless harnesses may use `logistics-only` as a
 * regression control arm without exposing separate player modes.
 */

import {
  DEFAULT_VILLAGE_EMERGENCE_FLAGS,
  EMERGENT_VILLAGE_FLAGS,
  type VillageEmergenceFlags,
  type VillageSimProfileId,
  type VillageSimState,
} from "./types";

export type VillageCapabilityId =
  | "logistics"
  | "settlement"
  | "landscape"
  | "community"
  | "residentLife";

/** Stable order for deterministic capability iteration. */
export const VILLAGE_CAPABILITY_ORDER: readonly VillageCapabilityId[] =
  Object.freeze([
    "logistics",
    "settlement",
    "landscape",
    "community",
    "residentLife",
  ]);

export interface VillageCapabilitySet {
  readonly logistics: boolean;
  readonly settlement: boolean;
  readonly landscape: boolean;
  readonly community: boolean;
  readonly residentLife: boolean;
}

const LOGISTICS_ONLY_CAPABILITIES: VillageCapabilitySet = Object.freeze({
  logistics: true,
  settlement: false,
  landscape: false,
  community: false,
  residentLife: false,
});

const LIVING_CAPABILITIES: VillageCapabilitySet = Object.freeze({
  logistics: true,
  settlement: true,
  landscape: true,
  community: true,
  residentLife: true,
});

export function villageCapabilitiesForProfile(
  profile: VillageSimProfileId
): VillageCapabilitySet {
  return profile === "logistics-only"
    ? LOGISTICS_ONLY_CAPABILITIES
    : LIVING_CAPABILITIES;
}

export function isVillageCapabilityEnabled(
  capabilities: VillageCapabilitySet,
  id: VillageCapabilityId
): boolean {
  return capabilities[id];
}

/** Map a profile to `createVillageSimState` option fields (harness + runtime). */
export function villageCreateOptionsForProfile(profile: VillageSimProfileId): {
  readonly populationGrowth: boolean;
  readonly landscape: boolean;
  readonly emergence: VillageEmergenceFlags | undefined;
} {
  if (profile === "logistics-only") {
    return {
      populationGrowth: false,
      landscape: false,
      emergence: undefined,
    };
  }
  return {
    populationGrowth: true,
    landscape: true,
    emergence: { ...EMERGENT_VILLAGE_FLAGS },
  };
}

/**
 * Infer enabled capabilities from persisted sim state (for observation and
 * tests when profile id is not stored explicitly).
 */
function emergenceCapabilityActive(
  emergence: VillageEmergenceFlags
): boolean {
  return (
    emergence.smartObjects ||
    emergence.utilityAi ||
    emergence.desirePathCost ||
    emergence.influenceFields ||
    emergence.skills ||
    emergence.localMemory ||
    emergence.microReactions
  );
}

const CAPABILITY_SET_CACHE: readonly VillageCapabilitySet[] = Object.freeze([
  Object.freeze({ logistics: true, settlement: false, landscape: false, community: true, residentLife: false }),
  Object.freeze({ logistics: true, settlement: true, landscape: false, community: true, residentLife: false }),
  Object.freeze({ logistics: true, settlement: false, landscape: true, community: true, residentLife: false }),
  Object.freeze({ logistics: true, settlement: true, landscape: true, community: true, residentLife: false }),
  Object.freeze({ logistics: true, settlement: false, landscape: false, community: true, residentLife: true }),
  Object.freeze({ logistics: true, settlement: true, landscape: false, community: true, residentLife: true }),
  Object.freeze({ logistics: true, settlement: false, landscape: true, community: true, residentLife: true }),
  Object.freeze({ logistics: true, settlement: true, landscape: true, community: true, residentLife: true }),
]);

export function villageCapabilitiesFromState(
  state: VillageSimState
): VillageCapabilitySet {
  const emergence = state.config.emergence;
  const residentLife =
    emergence !== undefined &&
    Boolean(
      emergence.smartObjects ||
        emergence.utilityAi ||
        emergence.desirePathCost ||
        emergence.influenceFields ||
        emergence.skills ||
        emergence.localMemory ||
        emergence.microReactions
    );
  const index =
    (state.population !== undefined ? 1 : 0) |
    (state.landHistory !== undefined ? 2 : 0) |
    (residentLife ? 4 : 0);
  return CAPABILITY_SET_CACHE[index]!;
}

/** Fixed-step hooks owned by each capability (see `stepVillageSim`). */
export const VILLAGE_CAPABILITY_STEP_OWNERS: Readonly<
  Record<VillageCapabilityId, readonly string[]>
> = Object.freeze({
  logistics: ["processResident", "assignIdleResidentTask"],
  settlement: ["advancePopulation", "drainOffstageHouseholdMeals", "creditOffstageHouseholdMaterials"],
  landscape: ["stepLandHistory"],
  community: ["stepCommunity"],
  residentLife: ["stepVillageEmergence", "selectEmergentTask"],
});

/** Documented fixed-step order (see `advanceVillageSimTick`). */
export const VILLAGE_STEP_PHASE_ORDER: readonly string[] = Object.freeze([
  "landscape:stepLandHistory",
  "logistics:processResidents",
  "logistics:advanceEntrantTravel",
  "settlement:populationAndMeals",
  "community:stepCommunity",
  "residentLife:stepEmergence",
]);

export function resolveVillageSimProfileId(
  options: {
    readonly simProfile?: VillageSimProfileId;
    readonly populationGrowth?: boolean;
    readonly landscape?: boolean;
    readonly emergence?: Partial<VillageEmergenceFlags>;
  } = {}
): VillageSimProfileId {
  if (
    options.simProfile === "living" ||
    options.simProfile === "logistics-only"
  ) {
    return options.simProfile;
  }
  if (options.populationGrowth === false) return "logistics-only";
  if (
    options.populationGrowth === true ||
    options.landscape === true ||
    options.emergence?.utilityAi === true
  ) {
    return "living";
  }
  return "logistics-only";
}