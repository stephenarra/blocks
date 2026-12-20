/**
 * Zero-UI, deterministic procedural identity and overgrowth rules for the
 * village.
 *
 * Every entity derives its character from (island seed, entity id) through a
 * stateless hash, so reordering entities, reloading a save, or stepping the
 * simulation never changes who they are. Pigments are locked to the printer's
 * desk palette in docs/village/design.md, and the only models here are plain
 * data + pure functions.
 */

import {
  CHARACTER_IDS,
  SPATIAL_PREFERENCES,
  type CharacterId,
  type CharacterTemperament,
  type SpatialPreference,
} from "./storyBeats";

// ---------------------------------------------------------------------------
// Palette-locked pigments
// ---------------------------------------------------------------------------

/** The seven display pigments from docs/village/design.md. */
export const VILLAGE_PIGMENTS = [
  "madder",
  "ochre",
  "moss",
  "water",
  "walnut",
  "umber",
  "paper",
] as const;
export type VillagePigment = (typeof VILLAGE_PIGMENTS)[number];

/** Display hex values paired with each pigment token. */
export const VILLAGE_PIGMENT_HEX: Readonly<Record<VillagePigment, string>> = {
  paper: "#fff6e5",
  walnut: "#402b20",
  umber: "#73513a",
  madder: "#913d28",
  moss: "#49634d",
  water: "#517783",
  ochre: "#bd8949",
};

/** Pigments that can sit on architecture, clothing, or props (not bare paper). */
const SURFACE_PIGMENTS = [
  "madder",
  "ochre",
  "moss",
  "water",
  "walnut",
  "umber",
] as const satisfies readonly VillagePigment[];

// ---------------------------------------------------------------------------
// Deterministic hashing
// ---------------------------------------------------------------------------

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const UINT32_RANGE = 0x1_0000_0000;

/**
 * Stable 32-bit FNV-1a hash of `(seed, id)`. Depends only on the two values and
 * never on collection order or call history.
 */
export const hashVillageSeed = (
  seed: string | number,
  id: string
): number => {
  const input = `${seed}\u0000${id}`;
  let hash = FNV_OFFSET;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, FNV_PRIME);
  }
  return hash >>> 0;
};

/** Deterministic unsigned unit value in [0, 1). */
const hashUnit = (seed: string | number, id: string): number =>
  hashVillageSeed(seed, id) / UINT32_RANGE;

const pickFrom = <T>(
  values: readonly T[],
  seed: string | number,
  id: string
): T => {
  const index = Math.floor(hashUnit(seed, id) * values.length);
  return values[Math.min(index, values.length - 1)] as T;
};

/** Deterministic value in [min, max], rounded so saves print cleanly. */
const hashRange = (
  seed: string | number,
  id: string,
  min: number,
  max: number
): number => {
  const value = min + hashUnit(seed, id) * (max - min);
  return Math.round(value * 10_000) / 10_000;
};

const clamp01 = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
};

const nonNegative = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  return value > 0 ? value : 0;
};

// ---------------------------------------------------------------------------
// Building procedural character
// ---------------------------------------------------------------------------

export const BUILDING_MICRO_PROPS = [
  "firewood",
  "flower_box",
  "lantern_post",
  "watering_can",
  "none",
] as const;
export type BuildingMicroProp = (typeof BUILDING_MICRO_PROPS)[number];

/** Subtle bounds for the architectural lean and warmth offsets. */
export const BUILDING_CHARACTER_BOUNDS = {
  roofWarmthShift: 0.3,
  trimLean: 0.25,
  chimneyLean: 0.4,
} as const;

export interface BuildingCharacter {
  doorPigment: VillagePigment;
  /** Subtle roof warmth offset in [-0.3, 0.3]. */
  roofWarmthShift: number;
  /** Subtle trim lean factor in [-0.25, 0.25]. */
  trimLean: number;
  /** Subtle chimney lean factor in [-0.4, 0.4]. */
  chimneyLean: number;
  microProp: BuildingMicroProp;
}

/** Derives stable architectural character for one building on an island. */
export const generateBuildingCharacter = (
  islandSeed: string | number,
  buildingId: string
): BuildingCharacter => ({
  doorPigment: pickFrom(
    SURFACE_PIGMENTS,
    islandSeed,
    `${buildingId}:door-pigment`
  ),
  roofWarmthShift: hashRange(
    islandSeed,
    `${buildingId}:roof-warmth`,
    -BUILDING_CHARACTER_BOUNDS.roofWarmthShift,
    BUILDING_CHARACTER_BOUNDS.roofWarmthShift
  ),
  trimLean: hashRange(
    islandSeed,
    `${buildingId}:trim-lean`,
    -BUILDING_CHARACTER_BOUNDS.trimLean,
    BUILDING_CHARACTER_BOUNDS.trimLean
  ),
  chimneyLean: hashRange(
    islandSeed,
    `${buildingId}:chimney-lean`,
    -BUILDING_CHARACTER_BOUNDS.chimneyLean,
    BUILDING_CHARACTER_BOUNDS.chimneyLean
  ),
  microProp: pickFrom(
    BUILDING_MICRO_PROPS,
    islandSeed,
    `${buildingId}:micro-prop`
  ),
});

// ---------------------------------------------------------------------------
// Earned wear and overgrowth
// ---------------------------------------------------------------------------

export interface BuildingWearInputs {
  /** Deliveries that actually arrived at this building. */
  completedDeliveries: number;
  /** Water exposure of the site, 0..1. */
  waterExposure: number;
  /** Quiet days since the last visit, >= 0. */
  quietDays: number;
  /** True when the doorstep sits in a sheltered lee. */
  sheltered: boolean;
}

export interface BuildingWearState {
  /** Foot-traffic polish from completed deliveries, 0..1. */
  treadPolish: number;
  /** Moss from quiet, damp time, 0..1. */
  mossLevel: number;
  /** Ivy creeping over untouched walls, 0..1. */
  ivyOvergrowth: number;
  /** Watercolor pigment bleed on exposed low banks, 0..1. */
  dampBleed: number;
}

/**
 * Maps lived history into bounded wear and overgrowth. Deliveries earn polish
 * and slow neglect; quiet damp days grow moss and ivy; water exposure bleeds
 * pigment unless the lee shelters the wall.
 */
export const computeBuildingWearState = (
  inputs: BuildingWearInputs
): BuildingWearState => {
  const deliveries = nonNegative(inputs.completedDeliveries);
  const quietDays = nonNegative(inputs.quietDays);
  const exposure = clamp01(inputs.waterExposure);

  const treadPolish = clamp01(1 - Math.exp(-deliveries / 12));
  const trafficGrip = 1 / (1 + deliveries * 0.08);
  const mossLevel = clamp01(
    1 - Math.exp(-(quietDays * 0.08 + exposure * 1.6) * trafficGrip)
  );
  const ivyOvergrowth = clamp01(
    1 - Math.exp(-(quietDays * 0.03 + exposure * 0.8) * trafficGrip)
  );
  const shelterFactor = inputs.sheltered ? 0.18 : 0.85;
  const dampBleed = clamp01(exposure * shelterFactor);

  return { treadPolish, mossLevel, ivyOvergrowth, dampBleed };
};

// ---------------------------------------------------------------------------
// Procedural neighbors and spatial memory clauses
// ---------------------------------------------------------------------------

const TEMPERAMENTS = [
  "hospitable",
  "careful",
  "generous",
  "watchful",
] as const satisfies readonly CharacterTemperament[];

/** Recognizable keepsakes that do not duplicate the four held story props. */
export const KEEPSAKE_PROPS = [
  "button_tin",
  "pressed_fern",
  "mended_thimble",
  "brass_key",
  "seed_pouch",
  "carved_spoon",
  "red_thread",
  "spoon_whistle",
] as const;
export type KeepsakeProp = (typeof KEEPSAKE_PROPS)[number];

export interface ProceduralVillager {
  id: string;
  species: CharacterId;
  temperament: CharacterTemperament;
  spatialPreference: SpatialPreference;
  keepsakeProp: KeepsakeProp;
  coatPigment: VillagePigment;
}

/**
 * Deterministically generates a neighbor bundle from the island seed and the
 * entity id. Species may be authored; every other trait derives from the hash.
 */
export const generateProceduralVillager = (
  islandSeed: string | number,
  entityId: string,
  species?: CharacterId
): ProceduralVillager => {
  const resolvedSpecies =
    species ??
    pickFrom(CHARACTER_IDS, islandSeed, `${entityId}:species`);
  return {
    id: entityId,
    species: resolvedSpecies,
    temperament: pickFrom(
      TEMPERAMENTS,
      islandSeed,
      `${entityId}:temperament`
    ),
    spatialPreference: pickFrom(
      SPATIAL_PREFERENCES,
      islandSeed,
      `${entityId}:spatial-preference`
    ),
    keepsakeProp: pickFrom(
      KEEPSAKE_PROPS,
      islandSeed,
      `${entityId}:keepsake-prop`
    ),
    coatPigment: pickFrom(
      SURFACE_PIGMENTS,
      islandSeed,
      `${entityId}:coat-pigment`
    ),
  };
};

/** Human-readable labels grounded in the story's spatial vocabulary. */
export const SPATIAL_PREFERENCE_LABELS: Readonly<
  Record<SpatialPreference, string>
> = {
  sheltered_lee: "sheltered lee",
  near_water: "water's edge",
  near_mill: "mill yard",
  quiet_bank: "quiet bank",
  across_brook: "across the river",
};

export interface ProceduralMemoryFacts {
  /** Where the entity currently stands, or null when unplaced/unknown. */
  placement: SpatialPreference | null;
  /** Whether a walk reaches that place; defaults to true. */
  reachable?: boolean;
}

const sentenceProp = (prop: string): string => prop.replace(/_/g, " ");

/**
 * Writes one grounded spatial memory clause when the current placement matches
 * or conflicts with the villager's preference, and returns null when the
 * placement is neutral (unknown/unplaced).
 */
export const evaluateProceduralMemoryClause = (
  villager: Pick<
    ProceduralVillager,
    "species" | "spatialPreference" | "keepsakeProp"
  >,
  facts: ProceduralMemoryFacts
): string | null => {
  if (facts.placement === null) return null;

  const prefLabel = SPATIAL_PREFERENCE_LABELS[villager.spatialPreference];
  const placementLabel = SPATIAL_PREFERENCE_LABELS[facts.placement];
  const prop = sentenceProp(villager.keepsakeProp);

  if (facts.reachable === false) {
    return `The ${villager.species} cannot reach the ${prefLabel}, so the ${prop} waits beside the ${placementLabel} instead.`;
  }

  if (facts.placement === villager.spatialPreference) {
    return `The ${villager.species} settles at the ${prefLabel} with the ${prop} close at hand.`;
  }

  return `The ${villager.species} stands at the ${placementLabel} rather than the ${prefLabel}, keeping the ${prop} close and watching for a way back.`;
};
