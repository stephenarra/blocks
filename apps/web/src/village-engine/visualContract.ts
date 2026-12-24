/**
 * Typed Sim -> Visual Read contract for `/village`.
 *
 * Pure TypeScript, zero React, zero per-frame allocations. This module is the
 * single source of truth for how live simulation numbers are allowed to read
 * visually: which layer owns each signal, how complete it is, what it may cost,
 * and how live state resolves into shared Living Paint uniforms. It is mirrored
 * by `docs/village/VISUAL_READ_CONTRACT.md`.
 */

import type {
  BuildingKind,
  BuildingLifecycleState,
  BuildingWear,
} from "./buildingRegistry";
import type { SeasonWeights, VillageSeason } from "./seasonVisuals";

export const VISUAL_LAYERS = [
  "hero-kit",
  "modular-socket",
  "living-paint",
  "ground-overlay",
  "dynamic-motion",
  "critter-prop",
] as const;

export type VisualLayer = (typeof VISUAL_LAYERS)[number];

export const VISUAL_STATUSES = ["live", "partial", "planned"] as const;

export type VisualStatus = (typeof VISUAL_STATUSES)[number];

export type VisualSignalId =
  | "settlementTrade"
  | "residentCargo"
  | "projectWork"
  | "crossingState"
  | "homesCensus"
  | "fallow"
  | "irrigation"
  | "wear"
  | "season"
  | "highWater"
  | "trade/traffic"
  | "shortage"
  | "lifecycle"
  | "housingTier"
  | "structureKind"
  | "tradeTier"
  | "decisionTrace";

export interface SimVisualSignalSpec {
  readonly id: VisualSignalId;
  readonly primaryRead: string;
  readonly secondaryFlourish: string;
  readonly layer: VisualLayer;
  readonly status: VisualStatus;
  readonly costBudget: string;
  /** Exact missing live read when status is `partial`; absent for live signals. */
  readonly missingRead?: string;
}

/**
 * Live simulation signals and their contracted visual reads. Keep this list in
 * lockstep with the Sim -> Visual Read table in VISUAL_READ_CONTRACT.md.
 */
export const SIM_VISUAL_SIGNALS: readonly SimVisualSignalSpec[] = [
  {
    id: "settlementTrade",
    primaryRead:
      "Placed settlement and trade structures (cottages and inn upgrades, workshops, bakeries, boathouses, mills, smokehouses and kilns) draw from the compiled village place; HUD trade labels derive from the same placements.",
    secondaryFlourish:
      "Workshop benches, bakery ovens, boathouse racks, mill masts/sails, smokehouse chimneys and kiln mouths distinguish each trade silhouette once placed.",
    layer: "modular-socket",
    status: "live",
    costBudget:
      "One shared VillageMaterialKit and merged static geometry per placed structure inside village-settlement; rebuilds only when place placements change; 0 per-frame allocations.",
  },
  {
    id: "residentCargo",
    primaryRead:
      "Observed residents render carried cargo as rig loads (bread/basket, timber, lantern) or a water pail, with offer/accept/plant/tug/water gestures while working, waiting, watering or delivering.",
    secondaryFlourish:
      "Carried cargo label/amount stay visible in inspection; watering trips stoop to pour at the water source and return with a full pail.",
    layer: "critter-prop",
    status: "live",
    costBudget:
      "Reuse one resident rig per observed resident with shared pail geometry/material; update load/gesture/pail visibility in place; 0 per-frame allocations and no fixed cast.",
  },
  {
    id: "projectWork",
    primaryRead:
      "Observed non-crossing projects render proposal stakes, supporter stones, a claim stone and a cloth ribbon, then swap to staged material stones as building progress advances.",
    secondaryFlourish:
      "Cancelled or completed opportunities remove their marker geometry; crossing proposals reuse the crossing deck/post marker path instead.",
    layer: "modular-socket",
    status: "live",
    costBudget:
      "Pooled shared marker geometry/materials in village-opportunities; per-site marker groups rebuild only on stage/type transitions with 0 per-frame allocations in update().",
  },
  {
    id: "crossingState",
    primaryRead:
      "Compiled crossings render as rope or stone bridge placements with their yaw and span; crossing opportunity markers stage their deck and end posts with observed project progress, and open versus damaged crossings drive passability status and hover reads.",
    secondaryFlourish:
      "Damaged crossings remain inspectable in the scene and are repaired only by an observed project; deliberately demolished crossings disappear from the compiled plan.",
    layer: "modular-socket",
    status: "live",
    costBudget:
      "One compiled building per crossing via the shared bridge builder plus pooled crossing opportunity deck/posts; status changes rebuild only on environment revision; 0 per-frame allocations.",
  },
  {
    id: "homesCensus",
    primaryRead:
      "Observed resident rigs appear only for actual core residents, walk, work, wait and rest with occupancy purpose and home flag, and the HUD reports census population, resident count and deliveries.",
    secondaryFlourish:
      "Residents rest at home nodes and fill work/service slots from observed tasks; there is no placeholder cast.",
    layer: "dynamic-motion",
    status: "live",
    costBudget:
      "One rig per observed resident from the shared critter factory; HUD status updates at 250 ms cadence; 0 per-frame allocations and no fixed cast.",
  },
  {
    id: "fallow",
    primaryRead:
      "Observed fallow garden beds render as dark soil patches with sparse weed tufts in the landscape layer, and clear when land history drops the fallow entry.",
    secondaryFlourish:
      "Fallow patches reuse pooled instanced disc/tuft geometry and deterministic hash placement; no field appears without a resolved fallow entry.",
    layer: "ground-overlay",
    status: "live",
    costBudget:
      "1 instanced patch mesh + 1 instanced tuft mesh (shared geometry/materials) updated in place; 0 per-frame allocations.",
  },
  {
    id: "irrigation",
    primaryRead:
      "Tracked and placed channels render excavated earth strips and wet water strips while irrigation works show active channel work; watering residents carry pails and pour at the water source.",
    secondaryFlourish:
      "Dry or blocked channels omit water strips; channel work sites appear only while a real project is active and clear on cancellation or completion.",
    layer: "ground-overlay",
    status: "live",
    costBudget:
      "Pooled ribbon strip meshes (earth/water) and 1 shared pail per resident; transforms/colors update in place with 0 per-frame allocations.",
  },
  {
    id: "wear",
    primaryRead:
      "Weathered building overlays (chipped edges/rubble, creeping moss/ivy, wildflower tufts) and living-paint saturation/eaves follow deterministic cell wear, scorch and overgrowth.",
    secondaryFlourish:
      "Post-fire soot patches and overgrowth follow scorch/overgrowth; clean buildings carry no soot meshes.",
    layer: "living-paint",
    status: "live",
    costBudget:
      "0 extra draws; shared living-paint uniforms/ink/window factors update in place; wear dressing stays ≤ 1 batched group per building and only rebuilds when wear deltas exceed 0.04.",
  },
  {
    id: "season",
    primaryRead:
      "Seasonal retint of terrain, water and foliage plus seasonal dressing (bloom wildflowers, high-water bank sheen/reeds and winter frost drifts/bare twigs) across bloom, high water and winter.",
    secondaryFlourish:
      "Water flow speed, sway and wind scale ease with season weights; transitions keep bloom neutral and weights normalized.",
    layer: "living-paint",
    status: "live",
    costBudget:
      "0 extra draws; existing terrain/water materials and ≤ 3 merged seasonal dressing groups per material update in place; 0 per-frame allocations.",
  },
  {
    id: "highWater",
    primaryRead:
      "High-water season deepens water tint and opacity, adds wet sheen streaks on bank lips and extra reed tufts while walls, rises and doorsteps stay dry.",
    secondaryFlourish:
      "High-water sheen and reeds ease in from season weights and disappear at bloom or winter; water flow speeds up and seasonal reeds thicken.",
    layer: "ground-overlay",
    status: "live",
    costBudget:
      "One merged seasonal high-water batch per shared material inside season-high-water-dressing; shared materials, 0 extra textures, 0 per-frame allocations.",
  },
  {
    id: "trade/traffic",
    primaryRead:
      "Observed land-history desire trails render as ribbons progressing from trampled earth to footpath to lane as edge wear rises; trails over roads, water and bridges are dropped.",
    secondaryFlourish:
      "Trail ribbon fade and width follow observed wear; residents carrying goods walk and rest along the same places.",
    layer: "ground-overlay",
    status: "live",
    costBudget:
      "1 pooled ribbon mesh and shared material with fixed-capacity attributes updated in place; ≤ 1 draw; 0 per-frame allocations.",
  },
  {
    id: "shortage",
    primaryRead:
      "Seed-derived Cliffside Harbor shortages surface as a short HUD status label; stores and cargo totals stay in observation and inspect.",
    secondaryFlourish:
      "The shortage label updates on the 250 ms HUD cadence beside census, trades and deliveries.",
    layer: "ground-overlay",
    status: "partial",
    costBudget:
      "0 draws; reuses the existing HUD status row with no per-frame work beyond status cadence.",
    missingRead:
      "Only the seed-derived Cliffside Harbor shortage label is shown in HUD status. Per-store food stock readouts, world resource-deposit markers and depleted-ground visuals are not rendered.",
  },
  {
    id: "lifecycle",
    primaryRead:
      "Discrete silhouette swaps: blueprint stakes → scaffolding → complete structure → burning flames → ruined rubble and overgrowth with the standing body hidden.",
    secondaryFlourish:
      "Fire glow and smoke puffs, construction progress, and sketchy strength threshold at 0.45.",
    layer: "modular-socket",
    status: "live",
    costBudget:
      "1 batched static group per building (≤ 12 draws after mergeStaticGroup/mergeOwned); dynamic fire overlays marked userData.dynamic; rebuilds only on discrete state changes.",
  },
  {
    id: "housingTier",
    primaryRead:
      "Resolved cottage housingTier from placement upgrade drives the shared half-timber house silhouette: cottage stays single storey, lodge adds the hero jettied upper timber storey with dormer, laundry and chimney smoke, and inn widens the body and adds a second chimney.",
    secondaryFlourish:
      "Tier changes rebuild only that building's composed base through composeBuilding and re-bake its shared material bucket; overlays and living paint stay intact.",
    layer: "modular-socket",
    status: "live",
    costBudget:
      "0 extra draws; housing tiers reuse the shared halfTimberHouse materials and the existing static bucket merge, rebuilding only on discrete tier/kind/lifecycle changes with 0 textures and 0 per-frame allocations.",
  },
  {
    id: "structureKind",
    primaryRead:
      "Civic trade placements resolve to explicit structureKind and presentation BuildingKind entries (workshop, bakery, boathouse, mill, smokehouse, kiln) that build through registry live builders in meshLayer instead of settlement sketch boxes.",
    secondaryFlourish:
      "Open workshop bay with tool board and lumber rack, boat slip with oars and net rack, squat mill tower with turning waterwheel, long low smokehouse with vent smoke and round kiln with stoked mouth distinguish each trade silhouette.",
    layer: "modular-socket",
    status: "live",
    costBudget:
      "One shared VillageMaterialKit and merged static geometry per placed structure inside village-buildings; dynamic smoke/wheel subtrees marked userData.dynamic; 0 new textures and 0 per-frame allocations.",
  },
  {
    id: "tradeTier",
    primaryRead:
      "Resolved tradeTier from a trade placement drives the bakery ladder silhouette: tier 1 bread stand (open timber counter, cloth awning, loaves), tier 2 brick-and-mortar bakery (masonry shell, roof, oven chimney, smoke), tier 3 chimney-and-shopfront food shop (taller chimney, glazed display window, awning, menu board and outdoor bench).",
    secondaryFlourish:
      "Community evidence and completed use unlock each next tier as an upgrade project on the same placement id; mesh rebuilds only when the tier changes, keeping smoke, laundry and living paint continuous.",
    layer: "modular-socket",
    status: "live",
    costBudget:
      "0 extra draws beyond tier sockets in the existing liveBakery builder; tier attachments reuse shared kit materials and static bucket merging, rebuilding only on discrete tier changes with 0 new textures and 0 per-frame allocations.",
  },
  {
    id: "decisionTrace",
    primaryRead:
      "Observed resident lastDecisionTrace and chosenReasonCode drive a short HUD activity headline (Now: …) beside settlement work labels.",
    secondaryFlourish:
      "CLI inspect and playtest legibility goals read the same core fields; no extra scene draws.",
    layer: "ground-overlay",
    status: "live",
    costBudget: "0 draws; 250 ms HUD status cadence only.",
  },
];

/**
 * Concrete renderer/test binding for each contracted signal. Validation ensures
 * every signal resolves to a real module, scene-graph node family and test.
 */
export interface VisualSignalBinding {
  readonly id: VisualSignalId;
  readonly layer: VisualLayer;
  readonly rendererModules: readonly string[];
  readonly runtimeNodes: readonly string[];
  readonly testFiles: readonly string[];
}

export const VISUAL_SIGNAL_BINDINGS: readonly VisualSignalBinding[] = [
  {
    id: "settlementTrade",
    layer: "modular-socket",
    rendererModules: [
      "apps/web/src/village-engine/scene.ts",
      "apps/web/src/village-engine/scenePlan.ts",
    ],
    runtimeNodes: ["village-settlement", "VILLAGE_TRADE_BY_PLACEMENT_KIND"],
    testFiles: [
      "apps/web/src/village-engine/__tests__/structures.test.ts",
      "apps/web/src/village-engine/__tests__/view.test.ts",
    ],
  },
  {
    id: "residentCargo",
    layer: "critter-prop",
    rendererModules: [
      "apps/web/src/village-engine/scene.ts",
      "apps/web/src/village-engine/view.ts",
    ],
    runtimeNodes: ["village-residents", "critter-water-pail"],
    testFiles: [
      "apps/web/src/village-engine/__tests__/view.test.ts",
      "apps/web/src/village-engine/__tests__/landscape.test.ts",
    ],
  },
  {
    id: "projectWork",
    layer: "modular-socket",
    rendererModules: [
      "apps/web/src/village-engine/scene.ts",
      "apps/web/src/village-engine/scenePlan.ts",
    ],
    runtimeNodes: [
      "project-proposal-stake",
      "project-support-stone",
      "project-claim-stone",
      "project-material-stone",
      "project-proposal-cloth",
    ],
    testFiles: [
      "apps/web/src/village-engine/__tests__/landscape.test.ts",
      "apps/web/src/village-engine/__tests__/ecosystem.test.ts",
    ],
  },
  {
    id: "crossingState",
    layer: "modular-socket",
    rendererModules: [
      "apps/web/src/village-engine/scene.ts",
      "apps/web/src/village-engine/scenePlan.ts",
      "apps/web/src/village-engine/buildings.ts",
    ],
    runtimeNodes: ["opportunity-deck", "opportunity-post", "bridge-identity"],
    testFiles: [
      "apps/web/src/village-engine/__tests__/view.test.ts",
      "apps/web/src/village-engine/__tests__/projects.test.ts",
    ],
  },
  {
    id: "homesCensus",
    layer: "dynamic-motion",
    rendererModules: [
      "apps/web/src/village-engine/scene.ts",
      "apps/web/src/village-engine/VillageHud.tsx",
    ],
    runtimeNodes: ["village-residents", "censusPopulation"],
    testFiles: [
      "apps/web/src/village-engine/__tests__/view.test.ts",
    ],
  },
  {
    id: "fallow",
    layer: "ground-overlay",
    rendererModules: [
      "apps/web/src/village-engine/scene.ts",
      "apps/web/src/village-engine/scenePlan.ts",
    ],
    runtimeNodes: [
      "village-fallow-beds",
      "village-fallow-patches",
      "village-fallow-weeds",
    ],
    testFiles: [
      "apps/web/src/village-engine/__tests__/landscape.test.ts",
      "apps/web/src/village-engine/__tests__/irrigation.test.ts",
    ],
  },
  {
    id: "irrigation",
    layer: "ground-overlay",
    rendererModules: [
      "apps/web/src/village-engine/scene.ts",
      "apps/web/src/village-engine/scenePlan.ts",
    ],
    runtimeNodes: [
      "village-irrigation",
      "village-channel-earth",
      "village-channel-water",
    ],
    testFiles: [
      "apps/web/src/village-engine/__tests__/irrigation.test.ts",
      "apps/web/src/village-engine/__tests__/landscape.test.ts",
    ],
  },
  {
    id: "wear",
    layer: "living-paint",
    rendererModules: [
      "apps/web/src/village-engine/buildings.ts",
      "apps/web/src/village-engine/stateParts.ts",
      "apps/web/src/village-engine/visualContract.ts",
    ],
    runtimeNodes: ["building-wear", "wear-soot", "wear-ivy"],
    testFiles: [
      "apps/web/src/village-engine/__tests__/liveBuildingStates.test.ts",
      "apps/web/src/village-engine/__tests__/visualContract.test.ts",
    ],
  },
  {
    id: "season",
    layer: "living-paint",
    rendererModules: [
      "apps/web/src/village-engine/seasonVisuals.ts",
      "apps/web/src/village-engine/buildingRegistry.ts",
      "apps/web/src/village-engine/buildings.ts",
    ],
    runtimeNodes: [
      "season-bloom-dressing",
      "season-high-water-dressing",
      "season-winter-dressing",
    ],
    testFiles: [
      "apps/web/src/village-engine/__tests__/seasonVisuals.test.ts",
      "apps/web/src/village-engine/__tests__/winterAuthoring.test.ts",
    ],
  },
  {
    id: "highWater",
    layer: "ground-overlay",
    rendererModules: [
      "apps/web/src/village-engine/seasonVisuals.ts",
      "apps/web/src/village-engine/buildings.ts",
      "apps/web/src/village-engine/buildingRegistry.ts",
    ],
    runtimeNodes: ["season-high-water-dressing", "season-wet-sheen"],
    testFiles: [
      "apps/web/src/village-engine/__tests__/seasonVisuals.test.ts",
      "apps/web/src/village-engine/__tests__/winterAuthoring.test.ts",
    ],
  },
  {
    id: "trade/traffic",
    layer: "ground-overlay",
    rendererModules: ["apps/web/src/village-engine/scene.ts"],
    runtimeNodes: ["village-desire-trails"],
    testFiles: [
      "apps/web/src/village-engine/__tests__/landscape.test.ts",
    ],
  },
  {
    id: "shortage",
    layer: "ground-overlay",
    rendererModules: [
      "apps/web/src/village-engine/scene.ts",
      "apps/web/src/village-engine/VillageHud.tsx",
    ],
    runtimeNodes: ["shortageLabel", "shortageArchetype"],
    testFiles: [
      "apps/web/src/village-engine/__tests__/shoreSeed.test.ts",
      "apps/web/src/village-engine/__tests__/ecosystemRuntime.test.ts",
    ],
  },
  {
    id: "decisionTrace",
    layer: "ground-overlay",
    rendererModules: [
      "apps/web/src/village-engine/scene.ts",
      "apps/web/src/village-engine/VillageHud.tsx",
      "apps/web/src/village-engine/villageHudModel.ts",
    ],
    runtimeNodes: ["activityHeadline", "lastDecisionTrace"],
    testFiles: [
      "apps/web/src/village-engine/__tests__/villageHudModel.test.ts",
      "apps/web/src/village-engine/__tests__/playtest.test.ts",
    ],
  },
  {
    id: "lifecycle",
    layer: "modular-socket",
    rendererModules: [
      "apps/web/src/village-engine/buildingRegistry.ts",
      "apps/web/src/village-engine/stateParts.ts",
      "apps/web/src/village-engine/buildings.ts",
      "apps/web/src/village-engine/halfTimberHouse.ts",
      "apps/web/src/village-engine/heroCottage.ts",
    ],
    runtimeNodes: [
      "blueprint-stakes",
      "scaffolding",
      "fire-overlay",
      "rubble-overgrowth",
    ],
    testFiles: [
      "apps/web/src/village-engine/__tests__/presentationFidelity.test.ts",
      "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts",
      "apps/web/src/village-engine/__tests__/liveBuildingStates.test.ts",
      "apps/web/src/village-engine/__tests__/buildingRegistry.test.ts",
    ],
  },
  {
    id: "housingTier",
    layer: "modular-socket",
    rendererModules: [
      "apps/web/src/village-engine/buildingRegistry.ts",
      "apps/web/src/village-engine/buildings.ts",
      "apps/web/src/village-engine/environment.ts",
    ],
    runtimeNodes: ["upper-storey", "second-chimney", "housingTier"],
    testFiles: [
      "apps/web/src/village-engine/__tests__/buildingRegistry.test.ts",
      "apps/web/src/village-engine/__tests__/liveBuildingStates.test.ts",
    ],
  },
  {
    id: "structureKind",
    layer: "modular-socket",
    rendererModules: [
      "apps/web/src/village-engine/buildingRegistry.ts",
      "apps/web/src/village-engine/buildings.ts",
      "apps/web/src/village-engine/environment.ts",
    ],
    runtimeNodes: [
      "workshop-open-bay",
      "boathouse-slip",
      "mill-waterwheel",
      "smokehouse-vent",
      "kiln-mouth",
      "structureKind",
    ],
    testFiles: [
      "apps/web/src/village-engine/__tests__/buildingRegistry.test.ts",
      "apps/web/src/village-engine/__tests__/presentationFidelity.test.ts",
      "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts",
    ],
  },
  {
    id: "tradeTier",
    layer: "modular-socket",
    rendererModules: [
      "apps/web/src/village-engine/placements.ts",
      "apps/web/src/village-engine/buildingRegistry.ts",
      "apps/web/src/village-engine/buildings.ts",
      "apps/web/src/village-engine/environment.ts",
      "apps/web/src/village-engine/ecosystem.ts",
    ],
    runtimeNodes: ["bakery-stand", "bakery-shopfront", "tradeTier"],
    testFiles: [
      "apps/web/src/village-engine/__tests__/bakeryLadder.test.ts",
      "apps/web/src/village-engine/__tests__/buildingRegistry.test.ts",
      "apps/web/src/village-engine/__tests__/ecosystemRuntime.test.ts",
    ],
  },
];

/** Normalized 0..1 living-paint inputs distilled from the live simulation. */
export interface LivingPaintInput {
  /** 0..1 material age/weathering; higher wear desaturates paint and grows moss. */
  wear: number;
  /** Internal 0..1 paint-warmth scalar for saturation/windows; not a faction or sim signal. */
  prosperity: number;
  /** Internal 0..1 ink-pressure scalar for contrast/ink weight; not a faction or sim signal. */
  tension: number;
  /** 0..1 damp/fog/reeds; feeds moss and frost seeding. */
  moisture: number;
  /** 0..1 winter/frost bite; adds frost and cools window warmth. */
  cold: number;
}

/** Shader/vertex-color parameters for the Living Paint layer. All 0..1. */
export interface LivingPaintParams {
  saturation: number;
  contrast: number;
  mossAmount: number;
  frostAmount: number;
  windowWarmth: number;
  eavesDarken: number;
  inkWeight: number;
}

/**
 * Renderer-ready effects derived from LivingPaintParams. Values are normalized
 * around the neutral authored look so fresh bloom daylight stays identity
 * (saturation/contrast/window scale = 1, moss/frost/ink = 0).
 */
export interface LivingPaintEffects {
  saturationScale: number;
  contrastScale: number;
  moss: number;
  frost: number;
  eavesDarken: number;
  windowWarmthScale: number;
  inkWeight: number;
  inkOpacityScale: number;
}

const clampUnit = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

/** Smoothly eases a normalized value while preserving 0..1 bounds. */
const smoothUnit = (value: number): number => {
  const t = clampUnit(value);
  return t * t * (3 - 2 * t);
};

const clampFinite = (value: number | undefined, fallback: number): number =>
  value !== undefined && Number.isFinite(value) ? clampUnit(value) : fallback;

/**
 * Deterministic, clamped mapping from continuous sim numbers to Living Paint
 * parameters. Pass `out` to reuse a preallocated object in hot loops; when
 * omitted, a fresh `LivingPaintParams` object is returned.
 */
export function computeLivingPaintParams(
  input: LivingPaintInput,
  out?: LivingPaintParams
): LivingPaintParams {
  const wear = smoothUnit(input.wear);
  const prosperity = smoothUnit(input.prosperity);
  const tension = smoothUnit(input.tension);
  const moisture = smoothUnit(input.moisture);
  const cold = smoothUnit(input.cold);

  const result = out ?? {
    saturation: 0,
    contrast: 0,
    mossAmount: 0,
    frostAmount: 0,
    windowWarmth: 0,
    eavesDarken: 0,
    inkWeight: 0,
  };

  result.saturation = clampUnit(
    0.62 + 0.3 * prosperity - 0.34 * wear + 0.04 * moisture
  );
  result.contrast = clampUnit(
    0.5 + 0.32 * tension + 0.06 * cold - 0.04 * moisture
  );
  result.mossAmount = clampUnit(
    (0.04 + 0.78 * wear) * (0.62 + 0.38 * moisture)
  );
  result.frostAmount = clampUnit(
    (0.02 + 0.88 * cold) * (0.6 + 0.4 * moisture)
  );
  result.windowWarmth = clampUnit(0.28 + 0.46 * prosperity - 0.2 * cold);
  result.eavesDarken = clampUnit(0.05 + 0.72 * wear + 0.1 * moisture);
  result.inkWeight = clampUnit(0.32 + 0.42 * tension + 0.1 * wear);
  return result;
}

/** Fresh bloom daylight authored baseline; resolves to neutral effects. */
export const NEUTRAL_LIVING_PAINT_INPUT: Readonly<LivingPaintInput> = {
  wear: 0,
  prosperity: 0.35,
  tension: 0.2,
  moisture: 0.2,
  cold: 0,
};

export const NEUTRAL_LIVING_PAINT_PARAMS: Readonly<LivingPaintParams> =
  computeLivingPaintParams(NEUTRAL_LIVING_PAINT_INPUT);

function createLivingPaintEffects(): LivingPaintEffects {
  return {
    saturationScale: 1,
    contrastScale: 1,
    moss: 0,
    frost: 0,
    eavesDarken: 0,
    windowWarmthScale: 1,
    inkWeight: 0,
    inkOpacityScale: 1,
  };
}

/**
 * Maps raw LivingPaintParams to delta effects around the neutral authored
 * reference. `out` may be reused to avoid per-frame allocations.
 */
export function resolveLivingPaintEffects(
  params: LivingPaintParams,
  out?: LivingPaintEffects
): LivingPaintEffects {
  const result = out ?? createLivingPaintEffects();
  const base = NEUTRAL_LIVING_PAINT_PARAMS;
  result.saturationScale = Math.min(
    1.18,
    Math.max(0.72, 1 + (params.saturation - base.saturation) * 0.6)
  );
  result.contrastScale = Math.min(
    1.2,
    Math.max(0.85, 1 + (params.contrast - base.contrast) * 0.45)
  );
  result.moss = clampUnit((params.mossAmount - base.mossAmount) * 1.15);
  result.frost = clampUnit((params.frostAmount - base.frostAmount) * 1.25);
  result.eavesDarken = clampUnit(
    (params.eavesDarken - base.eavesDarken) * 0.9
  );
  result.windowWarmthScale = Math.min(
    1.32,
    Math.max(0.72, 1 + (params.windowWarmth - base.windowWarmth) * 0.9)
  );
  result.inkWeight = clampUnit((params.inkWeight - base.inkWeight) * 1.5);
  result.inkOpacityScale = 1 + result.inkWeight * 0.42;
  return result;
}

/** Structural target satisfied by `WashUniforms` in paint.ts. */
export interface LivingPaintUniformTarget {
  uLiveSaturation: { value: number };
  uLiveContrast: { value: number };
  uLiveMoss: { value: number };
  uLiveFrost: { value: number };
  uLiveEaves: { value: number };
  uLiveInk: { value: number };
}

/** Writes resolved effects into shared wash shader uniforms (0 allocations). */
export function applyLivingPaintUniforms(
  effects: LivingPaintEffects,
  target: LivingPaintUniformTarget
): void {
  target.uLiveSaturation.value = effects.saturationScale;
  target.uLiveContrast.value = effects.contrastScale;
  target.uLiveMoss.value = effects.moss;
  target.uLiveFrost.value = effects.frost;
  target.uLiveEaves.value = effects.eavesDarken;
  target.uLiveInk.value = effects.inkWeight;
}

export interface LiveVisualSignalState {
  id: VisualSignalId;
  layer: VisualLayer;
  status: VisualStatus;
  active: boolean;
  weight: number;
}

export interface LiveVisualStateInput {
  season?: VillageSeason;
  seasonWeights?: Pick<SeasonWeights, "bloom" | "highWater" | "winter">;
  dusk?: boolean | number;
  wear?: BuildingWear;
  lifecycle?: BuildingLifecycleState;
  buildingKind?: BuildingKind;
  /** Internal living-paint scalar (see LivingPaintInput); not a contracted signal. */
  prosperity?: number;
  /** Internal living-paint scalar (see LivingPaintInput); not a contracted signal. */
  tension?: number;
  moisture?: number;
  cold?: number;
  shortage?: number;
  settlementTrade?: number;
  residentCargo?: number;
  projectWork?: number;
  crossingState?: number;
  homesCensus?: number;
  fallow?: number;
  irrigation?: number;
  highWater?: number;
  traffic?: number;
  decisionTrace?: number;
}

export interface LiveVisualState {
  season: VillageSeason;
  dusk: number;
  seasonWeights: { bloom: number; highWater: number; winter: number };
  livingPaintInput: LivingPaintInput;
  livingPaint: LivingPaintParams;
  effects: LivingPaintEffects;
  signals: LiveVisualSignalState[];
  activeSignalIds: VisualSignalId[];
  coverage: {
    total: number;
    active: number;
  };
}

export const NEUTRAL_LIVING_PAINT_EFFECTS: Readonly<LivingPaintEffects> =
  resolveLivingPaintEffects(NEUTRAL_LIVING_PAINT_PARAMS);

/** Creates a reusable live visual state container with stable arrays. */
export function createLiveVisualState(): LiveVisualState {
  const livingPaintInput: LivingPaintInput = {
    ...NEUTRAL_LIVING_PAINT_INPUT,
  };
  const livingPaint: LivingPaintParams = computeLivingPaintParams(
    livingPaintInput
  );
  const effects = resolveLivingPaintEffects(livingPaint);
  const signals: LiveVisualSignalState[] = SIM_VISUAL_SIGNALS.map((spec) => ({
    id: spec.id,
    layer: spec.layer,
    status: spec.status,
    active: false,
    weight: 0,
  }));
  return {
    season: "bloom",
    dusk: 0,
    seasonWeights: { bloom: 1, highWater: 0, winter: 0 },
    livingPaintInput,
    livingPaint,
    effects,
    signals,
    activeSignalIds: [],
    coverage: { total: SIM_VISUAL_SIGNALS.length, active: 0 },
  };
}

const normalizedSeasonWeights = (
  state: LiveVisualState,
  input: LiveVisualStateInput
): { bloom: number; highWater: number; winter: number } => {
  const target = state.seasonWeights;
  const explicit = input.seasonWeights;
  if (explicit) {
    const bloom = clampUnit(explicit.bloom ?? 0);
    const highWater = clampUnit(explicit.highWater ?? 0);
    const winter = clampUnit(explicit.winter ?? 0);
    const sum = bloom + highWater + winter;
    if (sum > 1e-5) {
      target.bloom = bloom / sum;
      target.highWater = highWater / sum;
      target.winter = winter / sum;
      return target;
    }
  }
  target.bloom = state.season === "bloom" ? 1 : 0;
  target.highWater = state.season === "high_water" ? 1 : 0;
  target.winter = state.season === "winter" ? 1 : 0;
  return target;
};

const signalWeight = (
  id: VisualSignalId,
  input: LiveVisualStateInput,
  seasonWeights: { bloom: number; highWater: number; winter: number },
  wearLevel: number
): number => {
  switch (id) {
    case "wear":
      return wearLevel;
    case "settlementTrade":
      return clampFinite(input.settlementTrade, 0);
    case "residentCargo":
      return clampFinite(input.residentCargo, 0);
    case "projectWork":
      return clampFinite(input.projectWork, 0);
    case "crossingState":
      return clampFinite(input.crossingState, 0);
    case "homesCensus":
      return clampFinite(input.homesCensus, 0);
    case "fallow":
      return clampFinite(input.fallow, 0);
    case "irrigation":
      return clampFinite(input.irrigation, 0);
    case "season":
      return clampUnit(
        seasonWeights.bloom + seasonWeights.highWater + seasonWeights.winter
      );
    case "highWater":
      return clampFinite(input.highWater, seasonWeights.highWater);
    case "trade/traffic":
      return clampFinite(input.traffic, 0);
    case "shortage":
      return clampFinite(input.shortage, 0);
    case "decisionTrace":
      return clampFinite(input.decisionTrace, 0);
    case "lifecycle":
      return input.lifecycle ? 1 : 0;
    case "housingTier":
    case "structureKind":
    case "tradeTier":
      return 0;
  }
};

/**
 * Resolves live simulation/presentation inputs into the typed visual contract:
 * Living Paint inputs/params/effects plus per-signal activation states. Pass a
 * reusable `out` from `createLiveVisualState()` for allocation-free updates.
 */
export function resolveLiveVisualState(
  input: LiveVisualStateInput,
  out?: LiveVisualState
): LiveVisualState {
  const state = out ?? createLiveVisualState();
  state.season = input.season ?? "bloom";
  const seasonWeights = normalizedSeasonWeights(state, input);

  const wearInput = input.wear;
  const age = clampUnit(wearInput?.age ?? 0);
  const scorch = clampUnit(wearInput?.scorch ?? 0);
  const overgrowth = clampUnit(wearInput?.overgrowth ?? 0);
  const hasWear =
    wearInput !== undefined &&
    (wearInput.age !== undefined ||
      wearInput.scorch !== undefined ||
      wearInput.overgrowth !== undefined);
  const wearLevel = hasWear
    ? clampUnit(age * 0.5 + overgrowth * 0.3 + scorch * 0.2)
    : input.lifecycle === "ruined"
      ? 0.25
      : 0;

  const moisture = clampFinite(
    input.moisture,
    NEUTRAL_LIVING_PAINT_INPUT.moisture +
      seasonWeights.highWater * 0.45 +
      seasonWeights.winter * 0.08
  );
  const cold = clampFinite(input.cold, seasonWeights.winter);
  const prosperity = clampFinite(
    input.prosperity,
    NEUTRAL_LIVING_PAINT_INPUT.prosperity
  );
  const tension = clampFinite(
    input.tension,
    NEUTRAL_LIVING_PAINT_INPUT.tension
  );

  state.dusk =
    typeof input.dusk === "boolean"
      ? input.dusk
        ? 1
        : 0
      : clampFinite(input.dusk, 0);
  state.livingPaintInput.wear = wearLevel;
  state.livingPaintInput.prosperity = prosperity;
  state.livingPaintInput.tension = tension;
  state.livingPaintInput.moisture = moisture;
  state.livingPaintInput.cold = cold;
  computeLivingPaintParams(state.livingPaintInput, state.livingPaint);
  resolveLivingPaintEffects(state.livingPaint, state.effects);

  let activeCount = 0;
  let activeIdsLength = 0;
  for (let i = 0; i < state.signals.length; i += 1) {
    const signal = state.signals[i]!;
    const spec = SIM_VISUAL_SIGNALS[i]!;
    signal.layer = spec.layer;
    signal.status = spec.status;
    signal.id = spec.id;
    signal.weight = signalWeight(
      spec.id,
      input,
      seasonWeights,
      wearLevel
    );
    signal.active = signal.weight > 0.01;
    if (signal.active) {
      state.activeSignalIds[activeIdsLength] = spec.id;
      activeIdsLength += 1;
      activeCount += 1;
    }
  }
  state.activeSignalIds.length = activeIdsLength;
  state.coverage.total = state.signals.length;
  state.coverage.active = activeCount;
  return state;
}

export interface VisualContractCoverageIssue {
  id: string;
  message: string;
}

export interface VisualContractCoverageReport {
  ok: boolean;
  checkedSignals: number;
  missingBindings: VisualSignalId[];
  layerMismatches: VisualSignalId[];
  invalidSpecs: string[];
  issues: VisualContractCoverageIssue[];
  bindingsByLayer: Record<VisualLayer, number>;
}

/**
 * Validates that every contracted signal has a complete, matching renderer
 * binding (layer, module, runtime node and test) and valid metadata.
 */
export function validateVisualContractCoverage(
  signals: readonly SimVisualSignalSpec[] = SIM_VISUAL_SIGNALS,
  bindings: readonly VisualSignalBinding[] = VISUAL_SIGNAL_BINDINGS
): VisualContractCoverageReport {
  const issues: VisualContractCoverageIssue[] = [];
  const missingBindings: VisualSignalId[] = [];
  const layerMismatches: VisualSignalId[] = [];
  const invalidSpecs: string[] = [];
  const bindingsByLayer = Object.fromEntries(
    VISUAL_LAYERS.map((layer) => [layer, 0])
  ) as Record<VisualLayer, number>;

  const seenSignals = new Set<string>();
  for (const spec of signals) {
    if (seenSignals.has(spec.id)) {
      issues.push({ id: spec.id, message: "duplicate signal id" });
    }
    seenSignals.add(spec.id);
    if (!(VISUAL_LAYERS as readonly string[]).includes(spec.layer)) {
      invalidSpecs.push(`${spec.id}:layer`);
      issues.push({ id: spec.id, message: `invalid layer ${spec.layer}` });
    }
    if (!(VISUAL_STATUSES as readonly string[]).includes(spec.status)) {
      invalidSpecs.push(`${spec.id}:status`);
      issues.push({ id: spec.id, message: `invalid status ${spec.status}` });
    }
    for (const field of [
      ["primaryRead", spec.primaryRead],
      ["secondaryFlourish", spec.secondaryFlourish],
      ["costBudget", spec.costBudget],
    ] as const) {
      if (!field[1].trim()) {
        invalidSpecs.push(`${spec.id}:${field[0]}`);
        issues.push({ id: spec.id, message: `empty ${field[0]}` });
      }
    }
    if (spec.status === "partial" && !spec.missingRead?.trim()) {
      invalidSpecs.push(`${spec.id}:missingRead`);
      issues.push({
        id: spec.id,
        message: "partial signal must document its missing live read",
      });
    }
  }

  const seenBindings = new Set<string>();
  for (const binding of bindings) {
    if (seenBindings.has(binding.id)) {
      issues.push({ id: binding.id, message: "duplicate signal binding" });
    }
    seenBindings.add(binding.id);
    const spec = signals.find((item) => item.id === binding.id);
    if (!spec) {
      issues.push({
        id: binding.id,
        message: "binding has no matching contracted signal",
      });
      continue;
    }
    if (spec.layer !== binding.layer) {
      layerMismatches.push(binding.id);
      issues.push({
        id: binding.id,
        message: `binding layer ${binding.layer} != signal layer ${spec.layer}`,
      });
    }
    if (binding.rendererModules.length === 0) {
      issues.push({ id: binding.id, message: "missing renderer modules" });
    }
    if (binding.runtimeNodes.length === 0) {
      issues.push({ id: binding.id, message: "missing runtime nodes" });
    }
    if (binding.testFiles.length === 0) {
      issues.push({ id: binding.id, message: "missing test coverage" });
    }
    if ((VISUAL_LAYERS as readonly string[]).includes(binding.layer)) {
      bindingsByLayer[binding.layer] += 1;
    }
  }

  for (const spec of signals) {
    if (!seenBindings.has(spec.id)) {
      missingBindings.push(spec.id);
      issues.push({ id: spec.id, message: "missing renderer binding" });
    }
  }

  return {
    ok: issues.length === 0,
    checkedSignals: signals.length,
    missingBindings,
    layerMismatches,
    invalidSpecs,
    issues,
    bindingsByLayer,
  };
}

export interface VisualContractDocReport {
  ok: boolean;
  missingRows: VisualSignalId[];
  layerMismatches: VisualSignalId[];
  statusMismatches: VisualSignalId[];
}

/**
 * Checks that VISUAL_READ_CONTRACT.md has one table row per contracted signal
 * with matching layer/status. Pure string parsing so tests can pass file text.
 */
export function validateVisualContractDocumentation(
  markdown: string,
  signals: readonly SimVisualSignalSpec[] = SIM_VISUAL_SIGNALS
): VisualContractDocReport {
  const rows = new Map<
    string,
    { layer: string; status: string }
  >();
  for (const line of markdown.split(/\r?\n/)) {
    const match = line.match(
      /^\|\s*`([^`]+)`\s*\|[^|]*\|[^|]*\|\s*`([^`]+)`\s*\|\s*`([^`]+)`\s*\|/
    );
    if (!match) continue;
    rows.set(match[1]!, { layer: match[2]!, status: match[3]! });
  }
  const missingRows: VisualSignalId[] = [];
  const layerMismatches: VisualSignalId[] = [];
  const statusMismatches: VisualSignalId[] = [];
  for (const spec of signals) {
    const row = rows.get(spec.id);
    if (!row) {
      missingRows.push(spec.id);
      continue;
    }
    if (row.layer !== spec.layer) layerMismatches.push(spec.id);
    if (row.status !== spec.status) statusMismatches.push(spec.id);
  }
  return {
    ok:
      missingRows.length === 0 &&
      layerMismatches.length === 0 &&
      statusMismatches.length === 0,
    missingRows,
    layerMismatches,
    statusMismatches,
  };
}
