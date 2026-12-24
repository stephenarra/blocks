/**
 * Pure URL query parsing for `/village?studio=<id>&dusk=1&state=...&anim=...
 * &prop=...&accessory=...` capture links.
 *
 * Invalid values fall back to the studio defaults.
 */

import type { CritterAccessoryKind, CritterAnimState, CritterPropKind } from "../critters/heroCritter";
import {
  CRITTER_GESTURES,
  createCritterWorkshopControls,
  isCritterGesture,
  type CritterGesture,
  type CritterWorkshopControls,
} from "../critters/critterWorkshop";
import type { BuildingLifecycleState } from "../stateParts";
import type { VillageHousingTier } from "../buildingRegistry";
import type { VillageTradeTier } from "../placements";
import {
  resolveStudioAssetId,
  type StudioAssetId,
} from "./studioAssets";

export interface StudioProceduralQueryParams {
  seed: number;
  palette: number;
  tier: VillageHousingTier;
  tradeTier: VillageTradeTier;
}

export interface StudioQueryParams {
  studio: StudioAssetId | null;
  dusk: boolean;
  state: BuildingLifecycleState;
  anim: CritterAnimState;
  prop: CritterPropKind;
  accessory: CritterAccessoryKind;
  procedural: StudioProceduralQueryParams;
}

export const DEFAULT_STUDIO_PROCEDURAL_QUERY_PARAMS: StudioProceduralQueryParams =
  {
    seed: 42,
    palette: 0,
    tier: "cottage",
    tradeTier: 2,
  };

export const DEFAULT_STUDIO_QUERY_PARAMS: StudioQueryParams = {
  studio: null,
  dusk: false,
  state: "complete",
  anim: "idle",
  prop: "basket",
  accessory: "none",
  procedural: { ...DEFAULT_STUDIO_PROCEDURAL_QUERY_PARAMS },
};

const STUDIO_HOUSING_TIERS: readonly VillageHousingTier[] = [
  "cottage",
  "lodge",
  "inn",
];

const STUDIO_STATES: readonly BuildingLifecycleState[] = [
  "blueprint",
  "building",
  "complete",
  "burning",
  "ruined",
];

const STUDIO_ANIMS: readonly CritterAnimState[] = [
  "idle",
  "walk",
  "carry",
  "chat",
  "celebrate",
  "harvest",
];

const STUDIO_PROPS: readonly CritterPropKind[] = ["basket", "lantern", "timber", "none"];

const STUDIO_ACCESSORIES: readonly CritterAccessoryKind[] = [
  "sunhat",
  "spectacles",
  "satchel",
  "none",
];

function parseEnum<T extends string>(
  value: string | null,
  allowed: readonly T[],
  fallback: T
): T {
  if (value !== null && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  return fallback;
}

function defaultHousingTierForStudio(
  studio: StudioAssetId | null
): VillageHousingTier {
  // Hero Cottage opens on the jettied lodge massing unless `tier`/`housing`
  // explicitly selects another cottage tier.
  return studio === "cottage" ? "lodge" : "cottage";
}

function parseStudioProceduralParams(
  params: URLSearchParams,
  defaultTier: VillageHousingTier
): StudioProceduralQueryParams {
  const defaults = DEFAULT_STUDIO_PROCEDURAL_QUERY_PARAMS;
  const rawSeed = params.get("seed");
  let seed = defaults.seed;
  if (rawSeed !== null && rawSeed.trim() !== "") {
    const parsed = Number(rawSeed);
    if (Number.isFinite(parsed)) {
      seed = Math.max(0, Math.floor(parsed));
    }
  }
  const rawPalette = params.get("palette");
  let palette = defaults.palette;
  if (rawPalette !== null && rawPalette.trim() !== "") {
    const parsed = Number(rawPalette);
    if (Number.isFinite(parsed)) {
      palette = Math.max(0, Math.floor(parsed));
    }
  }
  const rawTradeTier = params.get("tradeTier");
  const tradeTier: VillageTradeTier =
    rawTradeTier === "1" || rawTradeTier === "2" || rawTradeTier === "3"
      ? (Number(rawTradeTier) as VillageTradeTier)
      : DEFAULT_STUDIO_PROCEDURAL_QUERY_PARAMS.tradeTier;
  return {
    seed,
    palette,
    tier: parseEnum(
      params.get("tier") ?? params.get("housing"),
      STUDIO_HOUSING_TIERS,
      defaultTier
    ),
    tradeTier,
  };
}

export function parseStudioParams(search: string): StudioQueryParams {
  const params = new URLSearchParams(search);
  const rawStudio = params.get("studio");
  const studio = rawStudio ? resolveStudioAssetId(rawStudio) : null;
  const rawDusk = params.get("dusk");
  const dusk = rawDusk === "1" || rawDusk === "true";
  return {
    studio,
    dusk,
    state: parseEnum(params.get("state"), STUDIO_STATES, "complete"),
    anim: parseEnum(params.get("anim"), STUDIO_ANIMS, "idle"),
    prop: parseEnum(params.get("prop"), STUDIO_PROPS, "basket"),
    accessory: parseEnum(params.get("accessory"), STUDIO_ACCESSORIES, "none"),
    procedural: parseStudioProceduralParams(
      params,
      defaultHousingTierForStudio(studio)
    ),
  };
}

export interface StudioWorkshopQueryParams {
  controls: CritterWorkshopControls;
  gesture: CritterGesture;
}

export const DEFAULT_STUDIO_WORKSHOP_QUERY_PARAMS: Readonly<StudioWorkshopQueryParams> =
  Object.freeze({
    controls: Object.freeze(createCritterWorkshopControls()),
    gesture: "none",
  });

function parseBooleanParam(
  value: string | null,
  fallback: boolean
): boolean {
  if (value === null) return fallback;
  if (value === "1" || value === "true") return true;
  if (value === "0" || value === "false") return false;
  return fallback;
}

function parseNumberParam(
  value: string | null,
  fallback: number
): number {
  if (value === null || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Optional Animation Workshop capture params layered on top of the existing
 * `studio/dusk/state/anim/prop/accessory` contract:
 * `playing`, `speed`, `weight`, `gazeX`, `gazeY`, `propLift`, `gesture`,
 * `contact`. Invalid values fall back to the workshop defaults.
 */
export function parseStudioWorkshopParams(
  search: string
): StudioWorkshopQueryParams {
  const params = new URLSearchParams(search);
  const defaults = createCritterWorkshopControls();
  const rawGesture = params.get("gesture");
  const gesture: CritterGesture =
    rawGesture !== null && isCritterGesture(rawGesture)
      ? rawGesture
      : "none";
  return {
    controls: createCritterWorkshopControls({
      playing: parseBooleanParam(params.get("playing"), defaults.playing),
      speed: parseNumberParam(params.get("speed"), defaults.speed),
      weight: parseNumberParam(params.get("weight"), defaults.weight),
      gazeX: parseNumberParam(params.get("gazeX"), defaults.gazeX),
      gazeY: parseNumberParam(params.get("gazeY"), defaults.gazeY),
      propLift: parseNumberParam(
        params.get("propLift") ?? params.get("lift"),
        defaults.propLift
      ),
      contact: parseBooleanParam(params.get("contact"), defaults.contact),
    }),
    gesture,
  };
}

export { CRITTER_GESTURES };


export interface StudioCrateQueryParams {
  crateExercise: boolean;
  crateTime: number | null;
}

/**
 * Optional Hero Studio crate-exercise capture params:
 * `exercise=crate|1|true` (or `crate=1`) enables the replayable crate exercise,
 * and `exerciseTime` / `crateTime` / `crateT` freeze it at a timeline second.
 * Invalid values fall back to disabled / null.
 */
export function parseStudioCrateParams(search: string): StudioCrateQueryParams {
  const params = new URLSearchParams(search);
  const rawExercise = params.get("exercise");
  const rawCrate = params.get("crate");
  const crateExercise =
    rawExercise === "crate" ||
    rawExercise === "1" ||
    rawExercise === "true" ||
    rawCrate === "1" ||
    rawCrate === "true";
  const rawTime =
    params.get("exerciseTime") ?? params.get("crateTime") ?? params.get("crateT");
  let crateTime: number | null = null;
  if (rawTime !== null && rawTime.trim() !== "") {
    const parsed = Number(rawTime);
    if (Number.isFinite(parsed)) {
      crateTime = Math.max(0, parsed);
    }
  }
  return { crateExercise, crateTime };
}
