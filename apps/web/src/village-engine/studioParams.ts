/**
 * Pure URL query parsing for `/village?studio=<id>&dusk=1&state=...&anim=...
 * &prop=...&accessory=...` capture links.
 *
 * Invalid values fall back to the studio defaults.
 */

import type { CritterAccessoryKind, CritterAnimState, CritterPropKind } from "./heroCritter";
import type { BuildingLifecycleState } from "./stateParts";
import {
  resolveStudioAssetId,
  type StudioAssetId,
} from "./studioAssets";

export interface StudioQueryParams {
  studio: StudioAssetId | null;
  dusk: boolean;
  state: BuildingLifecycleState;
  anim: CritterAnimState;
  prop: CritterPropKind;
  accessory: CritterAccessoryKind;
}

export const DEFAULT_STUDIO_QUERY_PARAMS: StudioQueryParams = {
  studio: null,
  dusk: false,
  state: "complete",
  anim: "idle",
  prop: "basket",
  accessory: "none",
};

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
  };
}
