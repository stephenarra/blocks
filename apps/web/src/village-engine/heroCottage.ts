/**
 * Hero Half-Timbered Storybook Cottage (Studio preview wrapper).
 *
 * The geometry and craft live in the shared live-safe `halfTimberHouse.ts`
 * module so the live `cottage`, live `inn`, and Hero Studio all render the
 * same storybook house instead of maintaining parallel builders. This file
 * only composes the Studio lifecycle/scope and owns an optional material kit.
 *
 * World scale: footprint ~1.15 x 0.95, height ~1.65, centred at origin with
 * the ground plane at y = 0.
 */

import {
  BUILDING_DEFINITIONS,
  composeBuilding,
  type BuildingComposition,
} from "./buildingRegistry";
import { createHalfTimberHouse } from "./halfTimberHouse";
import { createVillageMaterialKit } from "./kit";
import type { VillageMaterialKit } from "./kit";
import type {
  BuildingLifecycleState,
  BuildingWear,
} from "./stateParts";

export type HeroCottageRoofVariant = "terracotta" | "slate" | "thatch";
export type HeroCottagePorchSide = "right" | "left" | "none";

export interface HeroCottageInstance {
  group: import("three").Group;
  update(elapsed: number, duskFactor: number): void;
  dispose(): void;
}

export interface HeroCottageOptions {
  includeBase?: boolean;
  kit?: VillageMaterialKit;
  roofVariant?: HeroCottageRoofVariant;
  porchSide?: HeroCottagePorchSide;
  /** Lifecycle state to construct (defaults to the finished `complete` cottage). */
  state?: BuildingLifecycleState;
  /** Optional simulation-driven wear dressing (age / scorch / overgrowth). */
  wear?: BuildingWear;
  season?: "bloom" | "high_water" | "winter";
  /**
   * Registry definition composed for attachment gates. Studio `?studio=cottage`
   * uses the default `cottage` definition; the live inn is built by the same
   * shared module through `buildings.ts`.
   */
  kind?: "cottage" | "inn";
  /**
   * Composition scope. Defaults to `"studio"` when `includeBase` is true
   * (Studio vignette includes `courtyard-base`) and `"live"` otherwise.
   */
  scope?: "live" | "studio";
  /**
   * Housing density tier for previews. Defaults to `"lodge"` for the Studio
   * hero reference so the jettied upper storey is shown unless a tier is
   * explicitly requested.
   */
  housingTier?: BuildingComposition["housingTier"];
  /** Precomposed registry composition; avoids recomputing kind/state. */
  composition?: BuildingComposition;
}

export function createHeroCottage(
  seed = 1,
  options: HeroCottageOptions = {}
): HeroCottageInstance {
  const includeBase = options.includeBase !== false;
  const roofVariant = options.roofVariant ?? "terracotta";
  const providedKit = options.kit;
  const kit = providedKit ?? createVillageMaterialKit();
  const ownsKit = providedKit === undefined;

  const definition = BUILDING_DEFINITIONS[options.kind ?? "cottage"];
  const defaultTier: BuildingComposition["housingTier"] = "lodge";
  const housingTier =
    options.housingTier ??
    options.composition?.housingTier ??
    defaultTier;
  const composition =
    options.composition ??
    composeBuilding(definition, {
      state: options.state ?? "complete",
      wear: options.wear,
      season: options.season,
      scope: options.scope ?? (includeBase ? "studio" : "live"),
      housingTier,
    });

  const roofMaterial =
    roofVariant === "slate"
      ? kit.slateRoof
      : roofVariant === "thatch"
        ? kit.thatchRoof
        : kit.terracottaRoof;

  const house = createHalfTimberHouse({
    seed,
    kit,
    composition,
    housingTier: options.housingTier ?? composition.housingTier ?? defaultTier,
    roofMaterial,
    porchSide: options.porchSide ?? "right",
    includeBase,
    lifecycleDressing: true,
    liveScale: false,
    rootName: "hero-cottage",
    mergeStatic: true,
  });

  return {
    group: house.group,
    update: (elapsed, duskFactor) => house.update(elapsed, duskFactor),
    dispose: () => {
      house.dispose();
      if (ownsKit) kit.dispose();
    },
  };
}
