/**
 * Reusable paired A/B helpers for emergence proofs.
 *
 * The general village paired harness shares one create-options object across
 * both branches, so emergence flags cannot differ between control and
 * treatment there. These helpers build two independent branch harnesses from
 * the same seed/layout/residents/config while allowing only the named
 * emergence flags (or pacing) to differ.
 */

import { createVillageHarness, type VillageHarness } from "./harness";
import {
  VILLAGE_FIXED_STEP_SECONDS,
  type CreateVillageSimStateOptions,
  type VillageConfig,
  type VillageEmergenceFlags,
  type VillagePacingConfig,
  type VillageSimState,
} from "./types";

export interface VillageEmergenceProofBranch {
  readonly emergence?: Partial<VillageEmergenceFlags>;
  readonly pacing?: Partial<VillagePacingConfig>;
  readonly config?: Omit<Partial<VillageConfig>, "emergence" | "pacing">;
}

export interface VillageEmergenceProofShared {
  readonly base: Omit<
    CreateVillageSimStateOptions,
    "config" | "emergence" | "pacing"
  >;
  readonly config?: Omit<Partial<VillageConfig>, "emergence" | "pacing">;
  readonly pacing?: Partial<VillagePacingConfig>;
}

export interface VillageEmergenceProofPairOptions
  extends VillageEmergenceProofShared {
  readonly control: VillageEmergenceProofBranch;
  readonly treatment: VillageEmergenceProofBranch;
  readonly durationSeconds: number;
}

export interface VillageEmergenceProofRun {
  readonly harness: VillageHarness;
  readonly state: VillageSimState;
  readonly steps: number;
}

function branchConfig(
  shared: VillageEmergenceProofShared,
  branch: VillageEmergenceProofBranch
): Partial<VillageConfig> {
  const pacing =
    shared.pacing !== undefined || branch.pacing !== undefined
      ? { ...(shared.pacing ?? {}), ...(branch.pacing ?? {}) }
      : undefined;
  return {
    ...(shared.config ?? {}),
    ...(branch.config ?? {}),
    ...(branch.emergence !== undefined
      ? { emergence: { ...branch.emergence } }
      : {}),
    ...(pacing !== undefined ? { pacing } : {}),
  };
}

export function createVillageEmergenceBranchHarness(
  shared: VillageEmergenceProofShared,
  branch: VillageEmergenceProofBranch
): VillageHarness {
  return createVillageHarness({
    ...shared.base,
    config: branchConfig(shared, branch),
  });
}

export function villageProofSteps(durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error("village proof durationSeconds must be positive");
  }
  return Math.max(
    1,
    Math.round(durationSeconds / VILLAGE_FIXED_STEP_SECONDS)
  );
}

export function runVillageEmergencePair(
  options: VillageEmergenceProofPairOptions
): {
  readonly control: VillageEmergenceProofRun;
  readonly treatment: VillageEmergenceProofRun;
} {
  const steps = villageProofSteps(options.durationSeconds);
  const run = (
    branch: VillageEmergenceProofBranch
  ): VillageEmergenceProofRun => {
    const harness = createVillageEmergenceBranchHarness(options, branch);
    for (let index = 0; index < steps; index += 1) {
      harness.step();
    }
    return { harness, state: harness.getState(), steps };
  };
  return {
    control: run(options.control),
    treatment: run(options.treatment),
  };
}
