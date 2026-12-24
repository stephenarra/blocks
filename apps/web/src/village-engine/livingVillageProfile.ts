/**
 * Single live `/village` simulation profile.
 *
 * Plain `/village` always runs the living profile (settlement growth, landscape
 * memory and emergent resident life). Headless harnesses may opt into
 * `logistics-only` for regression control arms.
 */

import {
  EMERGENT_VILLAGE_FLAGS,
  type VillageEmergenceFlags,
} from "@blocks/core";

export type VillageSimProfile = "living" | "logistics-only";

export interface VillageSimProfileFlags {
  readonly simProfile: VillageSimProfile;
  readonly ecosystem: boolean;
  readonly landscape: boolean;
  readonly emergent: boolean;
  readonly emergence: VillageEmergenceFlags | undefined;
}

export const LIVING_VILLAGE_PROFILE: VillageSimProfileFlags = Object.freeze({
  simProfile: "living",
  ecosystem: true,
  landscape: true,
  emergent: true,
  emergence: EMERGENT_VILLAGE_FLAGS,
});

export const LOGISTICS_ONLY_PROFILE: VillageSimProfileFlags = Object.freeze({
  simProfile: "logistics-only",
  ecosystem: false,
  landscape: false,
  emergent: false,
  emergence: undefined,
});

export function villageSimProfileFlags(
  profile: VillageSimProfile
): VillageSimProfileFlags {
  return profile === "logistics-only"
    ? LOGISTICS_ONLY_PROFILE
    : LIVING_VILLAGE_PROFILE;
}

export interface VillageSimProfileResolveInput {
  readonly simProfile?: VillageSimProfile;
  /** @deprecated Prefer `simProfile: 'logistics-only'`. */
  readonly ecosystem?: boolean;
  readonly landscape?: boolean;
  readonly emergent?: boolean;
}

/** Resolve the sim profile from explicit `simProfile` or legacy harness flags. */
export function resolveVillageSimProfile(
  options: VillageSimProfileResolveInput = {}
): VillageSimProfile {
  if (options.simProfile === "living" || options.simProfile === "logistics-only") {
    return options.simProfile;
  }
  if (options.ecosystem === false) return "logistics-only";
  return "living";
}

export function resolveVillageSimProfileFlags(
  options: VillageSimProfileResolveInput = {}
): VillageSimProfileFlags {
  return villageSimProfileFlags(resolveVillageSimProfile(options));
}