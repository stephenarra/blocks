/**
 * Fixed-step orchestration for the village simulation kernel.
 *
 * Capability-owned hooks run in a stable order each tick. `simulation.ts`
 * supplies concrete implementations; tests may substitute lightweight hooks.
 */

import {
  isVillageCapabilityEnabled,
  villageCapabilitiesFromState,
} from "./capabilities";
import { VILLAGE_FIXED_STEP_SECONDS, type VillageSimState } from "./types";

const EPSILON = 1e-9;

export interface VillageSimStepHooks {
  readonly cloneState: (state: VillageSimState) => VillageSimState;
  readonly roundElapsed: (tick: number) => number;
  readonly stepLandHistory: (state: VillageSimState) => void;
  readonly processResidents: (
    state: VillageSimState,
    dt: number,
    skipResidentId: string | null
  ) => void;
  readonly advanceEntrantTravel: (
    state: VillageSimState,
    dt: number,
    entrantId: string
  ) => void;
  readonly advancePopulation: (state: VillageSimState) => void;
  readonly drainOffstageHouseholdMeals: (state: VillageSimState) => void;
  readonly creditOffstageHouseholdMaterials: (state: VillageSimState) => void;
  readonly stepCommunity: (state: VillageSimState) => void;
  readonly stepEmergence: (state: VillageSimState) => void;
  readonly stepSiteWear?: (state: VillageSimState, dt: number) => void;
}

/** Advance one fixed village tick using capability-gated step hooks. */
export function advanceVillageSimTick(
  state: VillageSimState,
  hooks: VillageSimStepHooks,
  dt: number = VILLAGE_FIXED_STEP_SECONDS
): VillageSimState {
  if (Math.abs(dt - VILLAGE_FIXED_STEP_SECONDS) > EPSILON) {
    throw new RangeError(
      `advanceVillageSimTick uses the fixed ${VILLAGE_FIXED_STEP_SECONDS}s timestep, received ${dt}`
    );
  }
  const next = hooks.cloneState(state);
  next.tick += 1;
  next.elapsedSeconds = hooks.roundElapsed(next.tick);
  next.tickEventSequence = 0;

  const capabilities = villageCapabilitiesFromState(next);

  if (
    isVillageCapabilityEnabled(capabilities, "landscape") &&
    next.landHistory
  ) {
    hooks.stepLandHistory(next);
  }

  const entrantId = next.population?.pending?.id ?? null;
  hooks.processResidents(next, dt, entrantId);

  if (entrantId) {
    hooks.advanceEntrantTravel(next, dt, entrantId);
  }

  if (isVillageCapabilityEnabled(capabilities, "settlement")) {
    hooks.advancePopulation(next);
    hooks.drainOffstageHouseholdMeals(next);
    hooks.creditOffstageHouseholdMaterials(next);
  }

  if (isVillageCapabilityEnabled(capabilities, "community")) {
    hooks.stepCommunity(next);
  }

  if (isVillageCapabilityEnabled(capabilities, "residentLife")) {
    hooks.stepEmergence(next);
  }

  hooks.stepSiteWear?.(next, dt);

  return next;
}