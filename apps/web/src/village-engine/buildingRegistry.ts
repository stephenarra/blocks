/**
 * Typed village building registry.
 *
 * Pure TypeScript (no Three.js/DOM imports) shared directly by the live
 * renderer, Hero Studio metadata, simulation mapping and the authoring planner.
 * Keeping definitions here avoids regex-parsing source files and lets lifecycle,
 * seasonal style/environment and attachment composition be validated as data.
 */

import {
  VILLAGE_SEASONS,
  SEASON_FROST_DENSITY,
  SEASON_FLOWER_DENSITY,
  SEASON_OVERGROWTH_BIAS,
  SEASON_REED_DENSITY,
  SEASON_SWAY_SCALE,
  SEASON_TERRAIN_TINT,
  SEASON_WATER_FLOW_SPEED,
  SEASON_WATER_OPACITY_OFFSET,
  SEASON_WATER_TINT,
  SEASON_WIND_SCALE,
  type VillageSeason,
} from "./seasonVisuals";
import type { VillageTradeTier } from "./placements";
import type { VisualLayer } from "./visualContract";
import type { TerrainKind } from "./world";

export const BUILDING_KINDS = [
  "cottage",
  "bakery",
  "inn",
  "lighthouse",
  "chapel",
  "tower",
  "windmill",
  "market",
  "bridge",
  "dock",
  "workshop",
  "boathouse",
  "mill",
  "smokehouse",
  "kiln",
  "gatehouse",
  "greenhouse",
  "observatory",
  "townHall",
  "weaver",
  "well",
] as const;

export type BuildingKind = (typeof BUILDING_KINDS)[number];

/** Housing density tiers driven by sim `upgradeStructure` placements. */
export type VillageHousingTier = "cottage" | "lodge" | "inn";

/** Single-path housing tier progression: cottage -> lodge -> townhouse. */
export const HOUSING_TIER_PATH = ["cottage", "lodge", "townhouse"] as const;
export type HousingTierPathStage = (typeof HOUSING_TIER_PATH)[number];

/** Cumulative polish socket stages where each stage retains the previous stage's props. */
export const POLISH_SOCKET_STAGES = [
  "settled",
  "established",
  "thriving",
] as const;
export type PolishSocketStage = (typeof POLISH_SOCKET_STAGES)[number];

export const CUMULATIVE_POLISH_SOCKETS: Readonly<
  Record<PolishSocketStage, readonly string[]>
> = {
  settled: ["doorstep-planter", "cobble-threshold"],
  established: [
    "doorstep-planter",
    "cobble-threshold",
    "window-box",
    "hanging-lantern",
  ],
  thriving: [
    "doorstep-planter",
    "cobble-threshold",
    "window-box",
    "hanging-lantern",
    "ridge-finial",
    "festive-pennant",
  ],
};

/** Returns the additive polish socket ids active at a given stage (including all prior stages). */
export function getPolishSocketsForStage(
  stage: PolishSocketStage
): readonly string[] {
  return CUMULATIVE_POLISH_SOCKETS[stage];
}

/**
 * Live-village builder ids. `buildings.ts` owns an exhaustive
 * `Record<BuildingLiveBuilderId, LiveBuildingBuilder>` table and selects the
 * implementation from `BUILDING_DEFINITIONS[kind].liveBuilder`. Adding a kind
 * with a new id fails typecheck until its builder is implemented.
 */
export const BUILDING_LIVE_BUILDER_IDS = [
  "liveCottage",
  "liveBakery",
  "liveInn",
  "liveLighthouse",
  "liveChapel",
  "liveTower",
  "liveWindmill",
  "liveMarket",
  "liveBridge",
  "liveDock",
  "liveWorkshop",
  "liveBoathouse",
  "liveMill",
  "liveSmokehouse",
  "liveKiln",
  "liveGatehouse",
  "liveGreenhouse",
  "liveObservatory",
  "liveTownHall",
  "liveWeaver",
  "liveWell",
] as const;

export type BuildingLiveBuilderId =
  (typeof BUILDING_LIVE_BUILDER_IDS)[number];

export const BUILDING_LIFECYCLE_STATES = [
  "blueprint",
  "building",
  "complete",
  "burning",
  "ruined",
] as const;

export type BuildingLifecycleState =
  (typeof BUILDING_LIFECYCLE_STATES)[number];

export interface BuildingWear {
  /** 0..1 freshest -> weathered/crooked/shedding chips. */
  age?: number;
  /** 0..1 clean -> charred soot stains after fire. */
  scorch?: number;
  /** 0..1 tended -> moss/ivy/wildflower overgrowth. */
  overgrowth?: number;
}

export type BuildingAttachmentCategory =
  | "identity"
  | "lifecycle"
  | "wear"
  | "dressing";

export interface BuildingAttachmentDefinition {
  /** Stable registry id used by tests, authoring plans and composition. */
  id: string;
  category: BuildingAttachmentCategory;
  layer: VisualLayer;
  description: string;
  /** Lifecycle states where the socket is mounted; omitted means every state. */
  states?: readonly BuildingLifecycleState[];
  /** Seasons where the socket participates; omitted means every season. */
  seasons?: readonly VillageSeason[];
  /** Only active once normalized wear crosses the dressing thresholds. */
  requiresWear?: boolean;
  /** Housing tiers where the socket mounts; omitted means every tier. */
  housingTiers?: readonly VillageHousingTier[];
  /** Trade ladder tiers where the socket mounts; omitted means every tier. */
  tradeTiers?: readonly VillageTradeTier[];
  /** Scene-graph node names proving the socket in mounted meshes. */
  objectNames?: readonly string[];
  /** Animated FX that must stay out of static batching. */
  dynamic?: boolean;
  /** Static socket collapsed by mergeStaticGroup / mergeOwned. */
  batched?: boolean;
  /** Rebuilt only on discrete state changes, never per frame. */
  rebuildOnStateChange?: boolean;
  /** Omitted in the live village when set to `"studio"`. */
  scope?: "live" | "studio";
}

export interface BuildingEnvironmentStyle {
  season: VillageSeason;
  label: string;
  /** Dynamic terrain/building dressing root that participates in the blend. */
  dressingRoot: string;
  dressingNodes: readonly string[];
  description: string;
  /** Reads that seasonal styling must preserve. */
  preservedReads: readonly string[];
  tokens: {
    terrainTint: string;
    waterTint: string;
    waterOpacityOffset: number;
    waterFlowSpeed: number;
    swayScale: number;
    windScale: number;
    flowerDensity: number;
    reedDensity: number;
    frostDensity: number;
    overgrowthBias: number;
  };
}

export const BUILDING_ENVIRONMENT_STYLES: Record<
  VillageSeason,
  BuildingEnvironmentStyle
> = {
  bloom: {
    season: "bloom",
    label: "Bloom",
    dressingRoot: "season-bloom-dressing",
    dressingNodes: ["season-bloom-cluster"],
    description:
      "Warm sunlit meadows, flowering clusters and neutral bloom washes keep the authored watercolor palette unchanged.",
    preservedReads: [
      "authored bloom palette",
      "settlement structures",
      "desire trails",
      "warm windows vs fire",
      "shoreline fog",
    ],
    tokens: {
      terrainTint: SEASON_TERRAIN_TINT.bloom,
      waterTint: SEASON_WATER_TINT.bloom,
      waterOpacityOffset: SEASON_WATER_OPACITY_OFFSET.bloom,
      waterFlowSpeed: SEASON_WATER_FLOW_SPEED.bloom,
      swayScale: SEASON_SWAY_SCALE.bloom,
      windScale: SEASON_WIND_SCALE.bloom,
      flowerDensity: SEASON_FLOWER_DENSITY.bloom,
      reedDensity: SEASON_REED_DENSITY.bloom,
      frostDensity: SEASON_FROST_DENSITY.bloom,
      overgrowthBias: SEASON_OVERGROWTH_BIAS.bloom,
    },
  },
  high_water: {
    season: "high_water",
    label: "High Water",
    dressingRoot: "season-high-water-dressing",
    dressingNodes: ["season-wet-sheen"],
    description:
      "Damp low banks, reeds and bank sheen while rises, walls and doorsteps stay dry.",
    preservedReads: [
      "dry rises and doorsteps",
      "warm windows vs fire",
      "settlement structures",
      "desire trails",
      "shoreline fog",
    ],
    tokens: {
      terrainTint: SEASON_TERRAIN_TINT.high_water,
      waterTint: SEASON_WATER_TINT.high_water,
      waterOpacityOffset: SEASON_WATER_OPACITY_OFFSET.high_water,
      waterFlowSpeed: SEASON_WATER_FLOW_SPEED.high_water,
      swayScale: SEASON_SWAY_SCALE.high_water,
      windScale: SEASON_WIND_SCALE.high_water,
      flowerDensity: SEASON_FLOWER_DENSITY.high_water,
      reedDensity: SEASON_REED_DENSITY.high_water,
      frostDensity: SEASON_FROST_DENSITY.high_water,
      overgrowthBias: SEASON_OVERGROWTH_BIAS.high_water,
    },
  },
  winter: {
    season: "winter",
    label: "Winter",
    dressingRoot: "season-winter-dressing",
    dressingNodes: ["season-frost-drift", "season-bare-twigs"],
    description:
      "Cool frost-sage light, rime drifts and sparse bare twigs with warm windows kept legible against the snow-paper sky.",
    preservedReads: [
      "desire trails",
      "settlement structures",
      "warm windows vs fire",
      "shoreline fog",
      "lifecycle exclusivity",
      "high-water separation",
    ],
    tokens: {
      terrainTint: SEASON_TERRAIN_TINT.winter,
      waterTint: SEASON_WATER_TINT.winter,
      waterOpacityOffset: SEASON_WATER_OPACITY_OFFSET.winter,
      waterFlowSpeed: SEASON_WATER_FLOW_SPEED.winter,
      swayScale: SEASON_SWAY_SCALE.winter,
      windScale: SEASON_WIND_SCALE.winter,
      flowerDensity: SEASON_FLOWER_DENSITY.winter,
      reedDensity: SEASON_REED_DENSITY.winter,
      frostDensity: SEASON_FROST_DENSITY.winter,
      overgrowthBias: SEASON_OVERGROWTH_BIAS.winter,
    },
  },
};

export const BUILDING_STYLE_SEASONS = VILLAGE_SEASONS;

export interface BuildingEnvironmentBinding {
  seasons: readonly VillageSeason[];
  dressingRoots: readonly string[];
  preservedReads: readonly string[];
}

const sharedPreservedReads = Array.from(
  new Set(
    VILLAGE_SEASONS.flatMap(
      (season) => BUILDING_ENVIRONMENT_STYLES[season].preservedReads
    )
  )
);

export const BUILDING_ENVIRONMENT_BINDING: BuildingEnvironmentBinding = {
  seasons: BUILDING_STYLE_SEASONS,
  dressingRoots: VILLAGE_SEASONS.map(
    (season) => BUILDING_ENVIRONMENT_STYLES[season].dressingRoot
  ),
  preservedReads: sharedPreservedReads,
};

/**
 * Reusable lifecycle/wear sockets shared by every building definition. Names
 * match the scene-graph roots created by `stateParts.ts` and `buildings.ts`.
 */
export const SHARED_BUILDING_ATTACHMENTS: readonly BuildingAttachmentDefinition[] =
  [
    {
      id: "blueprint-stakes",
      category: "lifecycle",
      layer: "modular-socket",
      description:
        "Staked corner pegs, twine and a lumber pile shown in the Studio blueprint preview.",
      states: ["blueprint"],
      objectNames: ["blueprint-stakes", "lumber-pile"],
      batched: true,
      rebuildOnStateChange: true,
    },
    {
      id: "scaffolding",
      category: "lifecycle",
      layer: "modular-socket",
      description:
        "Crooked timber scaffolding, plank walkways and ladder mounted while under construction.",
      states: ["building"],
      objectNames: ["scaffolding"],
      batched: true,
      rebuildOnStateChange: true,
    },
    {
      id: "fire-overlay",
      category: "lifecycle",
      layer: "dynamic-motion",
      description:
        "Animated watercolor flames and smoke puffs mounted on the burning beat.",
      states: ["burning"],
      objectNames: ["fire-overlay"],
      dynamic: true,
      rebuildOnStateChange: true,
    },
    {
      id: "ruin-rubble",
      category: "lifecycle",
      layer: "modular-socket",
      description:
        "Broken capstones, fallen rubble and overgrowth replacing the standing form after ruin.",
      states: ["ruined"],
      objectNames: ["rubble-overgrowth"],
      batched: true,
      rebuildOnStateChange: true,
    },
    {
      id: "wear-dressing",
      category: "wear",
      layer: "modular-socket",
      description:
        "Deterministic soot, moss/ivy and fallen chips driven by sim wear; rebuilds only on 0.04 deltas.",
      states: ["building", "complete", "burning", "ruined"],
      requiresWear: true,
      objectNames: ["building-wear"],
      batched: true,
      rebuildOnStateChange: true,
    },
  ];

export interface BuildingPlacementContext {
  terrain: TerrainKind;
  height: number;
  adjacentToWater: boolean;
  heightNeighbors: number;
}

export interface BuildingPlacementCondition {
  /** Terrain kinds allowed by this condition; omitted matches any terrain. */
  terrain?: readonly TerrainKind[];
  /** Require or forbid orthogonal water adjacency; omitted ignores it. */
  adjacentToWater?: boolean;
  minHeight?: number;
  maxHeight?: number;
  minHeightNeighbors?: number;
  maxHeightNeighbors?: number;
}

export interface BuildingPlacementRule {
  /** Lower priority resolves first. */
  priority: number;
  /** First condition that matches classifies the cell as this kind. */
  anyOf: readonly BuildingPlacementCondition[];
}

export interface BuildingUpgradeContext {
  neighborKinds: ReadonlySet<BuildingKind>;
  neighborTerrains: ReadonlySet<TerrainKind>;
  neighborGarden: boolean;
}

export interface BuildingUpgradeCondition {
  neighborKindsAnyOf?: readonly BuildingKind[];
  neighborKindsAllOf?: readonly BuildingKind[];
  neighborTerrainsAnyOf?: readonly TerrainKind[];
  /** Require or forbid a garden on a cardinal neighbor cell. */
  neighborGarden?: boolean;
}

export interface BuildingUpgradeRule {
  /** Base kind that can upgrade into this definition. */
  from: BuildingKind;
  /** Lower priority wins among matching upgrades for the same base kind. */
  priority: number;
  anyOf: readonly BuildingUpgradeCondition[];
}

export interface BuildingDefinition {
  kind: BuildingKind;
  title: string;
  /** Short distant silhouette read shared with the authoring matrix. */
  silhouette: string;
  role: string;
  /** Base terrain/height/adjacency placement; null for upgrade-only kinds. */
  placement: BuildingPlacementRule | null;
  /** Neighbor-triggered upgrade into this kind; null for base kinds. */
  upgrade: BuildingUpgradeRule | null;
  /**
   * Live-village builder selected by `buildings.ts` (LOD/lightweight form).
   * Live kinds only declare live builders; optional Hero Studio metadata and
   * full-detail builders live in `studioAssets.ts` / `studio.ts` so live
   * definitions stay valid when Studio is absent.
   */
  liveBuilder: BuildingLiveBuilderId;
  attachments: readonly BuildingAttachmentDefinition[];
  lifecycle: {
    states: readonly BuildingLifecycleState[];
    liveStates: readonly BuildingLifecycleState[];
    defaultState: BuildingLifecycleState;
    blueprint: "studio-only";
    batching: string;
  };
  environment: BuildingEnvironmentBinding;
  costBudget: {
    staticDrawBudget: number;
    dynamicDrawBudget: number;
    textures: 0;
    perFrameAllocations: 0;
  };
}

const LIVE_LIFECYCLE_STATES: readonly BuildingLifecycleState[] = [
  "building",
  "complete",
  "burning",
  "ruined",
];

const sharedLifecycle = {
  states: BUILDING_LIFECYCLE_STATES,
  liveStates: LIVE_LIFECYCLE_STATES,
  defaultState: "complete" as const,
  blueprint: "studio-only" as const,
  batching:
    "One batched static group per shared material (mergeStaticGroup/mergeOwned); dynamic FX marked userData.dynamic; rebuilds only on discrete state changes.",
};

const defaultCostBudget = {
  // Measured hero cottage merge: 15 shared-material meshes + 1 ink mesh = 16.
  // Live village reuses the scene kit; no per-building textures or allocations.
  staticDrawBudget: 16,
  dynamicDrawBudget: 3,
  textures: 0 as const,
  perFrameAllocations: 0 as const,
};

function withSharedAttachments(
  attachments: readonly BuildingAttachmentDefinition[]
): readonly BuildingAttachmentDefinition[] {
  return [...SHARED_BUILDING_ATTACHMENTS, ...attachments];
}

const cottageAttachments: readonly BuildingAttachmentDefinition[] = [
  {
    id: "cottage-leaded-windows",
    category: "identity",
    layer: "hero-kit",
    description:
      "Recessed multi-pane leaded windows with propped shutters and warm amber glass.",
    states: ["building", "complete", "burning", "ruined"],
    batched: true,
  },
  {
    id: "cottage-side-lean-to",
    category: "identity",
    layer: "hero-kit",
    description:
      "Seed-varied side lean-to wood shed or porch awning that breaks the cottage silhouette.",
    states: ["building", "complete", "burning", "ruined"],
    objectNames: ["lean-to", "side-lean-to"],
    batched: true,
  },
  {
    id: "cottage-upper-storey",
    category: "identity",
    layer: "hero-kit",
    description:
      "Jettied half-timbered second storey added when shared housing upgrades the cottage to a lodge or inn.",
    states: ["building", "complete", "burning", "ruined"],
    housingTiers: ["lodge", "inn"],
    objectNames: ["upper-storey"],
    batched: true,
  },
  {
    id: "cottage-roof-dormer",
    category: "identity",
    layer: "hero-kit",
    description:
      "Small plaster dormer with shuttered glass and flowerbox peeking from the upper roof slope.",
    states: ["complete", "burning"],
    housingTiers: ["lodge", "inn"],
    objectNames: ["roof-dormer"],
    batched: true,
  },
  {
    id: "cottage-chimney-smoke",
    category: "dressing",
    layer: "dynamic-motion",
    description:
      "Curling watercolor chimney smoke marked dynamic so batching leaves it animated.",
    states: ["building", "complete", "burning", "ruined"],
    housingTiers: ["lodge", "inn"],
    objectNames: ["chimney-smoke", "cottage-smoke"],
    dynamic: true,
    batched: false,
  },
  {
    id: "cottage-laundry-line",
    category: "dressing",
    layer: "dynamic-motion",
    description:
      "Seed-gated fluttering laundry line beside lived-in shared housing.",
    states: ["building", "complete", "burning", "ruined"],
    housingTiers: ["lodge", "inn"],
    objectNames: ["laundry-line"],
    dynamic: true,
    batched: false,
  },
  {
    id: "cottage-second-chimney",
    category: "identity",
    layer: "hero-kit",
    description: "Optional second crooked chimney crowning the inn roof.",
    states: ["complete", "burning"],
    housingTiers: ["inn"],
    objectNames: ["second-chimney"],
    batched: true,
  },
  {
    id: "cottage-doorstep-prop",
    category: "dressing",
    layer: "hero-kit",
    description: "Small barrel or crate resting beside the front doorstep.",
    states: ["complete", "burning"],
    objectNames: ["cottage-doorstep-prop"],
    batched: true,
  },
  {
    id: "courtyard-base",
    category: "dressing",
    layer: "hero-kit",
    description:
      "Studio-only mossy courtyard vignette, dry-stone wall, stepping stones and shrub tufts; omitted from the live village.",
    objectNames: ["courtyard-base"],
    batched: true,
    scope: "studio",
  },
];

function identityAttachment(
  kind: BuildingKind,
  description: string,
  layer: VisualLayer = "hero-kit",
  objectNames?: readonly string[],
  tradeTiers?: readonly VillageTradeTier[]
): BuildingAttachmentDefinition {
  return {
    id: `${kind}-identity`,
    category: "identity",
    layer,
    description,
    ...(objectNames ? { objectNames } : {}),
    ...(tradeTiers ? { tradeTiers } : {}),
    batched: layer === "hero-kit",
  };
}

export const BUILDING_DEFINITIONS: Record<BuildingKind, BuildingDefinition> = {
  cottage: {
    kind: "cottage",
    title: "Cottage",
    silhouette: "low pitched roof",
    role: "Residential starter home; upgrades to a bakery beside a windmill or market and to lodge/inn shared housing.",
    placement: {
      priority: 70,
      anyOf: [{ minHeight: 1, maxHeight: 1 }],
    },
    upgrade: null,
    liveBuilder: "liveCottage",
    attachments: withSharedAttachments(cottageAttachments),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  bakery: {
    kind: "bakery",
    title: "Bakery",
    silhouette: "oven chimney",
    role: "Trade ladder: bread stand → brick-and-mortar bakery → chimney-and-shopfront food shop.",
    placement: null,
    upgrade: {
      from: "cottage",
      priority: 10,
      anyOf: [{ neighborKindsAnyOf: ["windmill", "market"] }],
    },
    liveBuilder: "liveBakery",
    attachments: withSharedAttachments([
      {
        id: "bakery-stand",
        category: "identity",
        layer: "hero-kit",
        description:
          "Open-air bread stand with a timber counter, striped cloth awning and baskets of loaves.",
        tradeTiers: [1],
        objectNames: ["bakery-stand"],
        batched: true,
      },
      identityAttachment(
        "bakery",
        "Tall brick oven chimney and striped awning.",
        "hero-kit",
        ["bakery-oven-chimney"],
        [2, 3]
      ),
      {
        id: "bakery-chimney-smoke",
        category: "dressing",
        layer: "dynamic-motion",
        description: "Oven smoke wisps rising from the bakery chimney.",
        states: ["building", "complete", "burning", "ruined"],
        tradeTiers: [2, 3],
        objectNames: ["bakery-smoke"],
        dynamic: true,
        batched: false,
      },
      {
        id: "bakery-laundry-line",
        category: "dressing",
        layer: "dynamic-motion",
        description: "Seed-gated laundry line fluttering beside the bakery.",
        tradeTiers: [2, 3],
        objectNames: ["laundry-line"],
        dynamic: true,
        batched: false,
      },
      {
        id: "bakery-doorstep-prop",
        category: "dressing",
        layer: "hero-kit",
        description: "Small crate or barrel resting beside the bakery doorstep.",
        states: ["complete", "burning"],
        tradeTiers: [2, 3],
        objectNames: ["bakery-doorstep-prop"],
        batched: true,
      },
      {
        id: "bakery-shopfront",
        category: "identity",
        layer: "hero-kit",
        description:
          "Food-shop frontage: striped awning over a glazed display window, menu board, outdoor table and taller brick oven chimney.",
        states: ["building", "complete", "burning"],
        tradeTiers: [3],
        objectNames: ["bakery-shopfront"],
        batched: true,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  inn: {
    kind: "inn",
    title: "Inn",
    silhouette: "tall half-timbered frontage",
    role: "Tower upgrade beside a market or bridge, marked by its tall half-timbered frontage.",
    placement: null,
    upgrade: {
      from: "cottage",
      priority: 15,
      anyOf: [{ neighborKindsAnyOf: ["market", "bridge"] }],
    },
    liveBuilder: "liveInn",
    attachments: withSharedAttachments([
      identityAttachment(
        "inn",
        "Two-story half-timbered frontage.",
        "hero-kit",
        ["live-inn"]
      ),
      {
        id: "inn-chimney-smoke",
        category: "dressing",
        layer: "dynamic-motion",
        description: "Curling half-timbered inn chimney smoke (dynamic).",
        states: ["complete", "burning"],
        objectNames: ["chimney-smoke"],
        dynamic: true,
        batched: false,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  lighthouse: {
    kind: "lighthouse",
    title: "Lighthouse",
    silhouette: "lantern gallery",
    role: "Bank or waterside height-3 lighthouse with an amber sweeping beam.",
    placement: {
      priority: 20,
      anyOf: [
        { terrain: ["bank"], minHeight: 3 },
        { adjacentToWater: true, minHeight: 3 },
      ],
    },
    upgrade: null,
    liveBuilder: "liveLighthouse",
    attachments: withSharedAttachments([
      identityAttachment("lighthouse", "Banded stone tower with lantern gallery."),
      {
        id: "lighthouse-beam",
        category: "dressing",
        layer: "dynamic-motion",
        description: "Rotating amber lantern beam sweeping over the coast.",
        states: ["complete", "burning"],
        objectNames: ["lighthouse-beam"],
        dynamic: true,
        batched: false,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  chapel: {
    kind: "chapel",
    title: "Chapel",
    silhouette: "bell tower",
    role: "Hilltop tower upgrade beside a cottage and hill/cliff or garden; also serves the shared civic town-hall role.",
    placement: null,
    upgrade: {
      from: "tower",
      priority: 20,
      anyOf: [
        { neighborKindsAnyOf: ["cottage"], neighborTerrainsAnyOf: ["hill", "cliff"] },
        { neighborKindsAnyOf: ["cottage"], neighborGarden: true },
      ],
    },
    liveBuilder: "liveChapel",
    attachments: withSharedAttachments([
      identityAttachment("chapel", "Bell gable/tower and rose window above neighboring roofs."),
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  tower: {
    kind: "tower",
    title: "Tower",
    silhouette: "stone crown",
    role: "Height-2 stone tower; also serves the shared border-wall role.",
    placement: {
      priority: 40,
      anyOf: [{ minHeight: 2, maxHeight: 2 }],
    },
    upgrade: null,
    liveBuilder: "liveTower",
    attachments: withSharedAttachments([
      {
        id: "tower-watch-post",
        category: "identity",
        layer: "hero-kit",
        description:
          "Low stone plinth with timber lookout platform, parapet rails and brazier.",
        tradeTiers: [1],
        objectNames: ["tower-watch-post"],
        batched: true,
      },
      identityAttachment(
        "tower",
        "Crenellated stone crown.",
        "hero-kit",
        undefined,
        [2, 3]
      ),
      {
        id: "tower-lighthouse-cap",
        category: "identity",
        layer: "hero-kit",
        description:
          "Elevated lantern gallery with warm beacon core and domed cap.",
        states: ["building", "complete", "burning"],
        tradeTiers: [3],
        objectNames: ["tower-lighthouse-cap"],
        batched: true,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  windmill: {
    kind: "windmill",
    title: "Windmill",
    silhouette: "sails",
    role: "Hill, cliff or height-3 windmill with animated timber sails.",
    placement: {
      priority: 30,
      anyOf: [
        { terrain: ["hill", "cliff"], minHeight: 2 },
        { minHeight: 3 },
      ],
    },
    upgrade: null,
    liveBuilder: "liveWindmill",
    attachments: withSharedAttachments([
      identityAttachment("windmill", "Battered drum and windblown sails."),
      {
        id: "windmill-sails",
        category: "dressing",
        layer: "dynamic-motion",
        description: "Animated sail rotor turning at the mill crown.",
        states: ["complete", "burning"],
        objectNames: ["windmill-sails"],
        dynamic: true,
        batched: false,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  market: {
    kind: "market",
    title: "Market",
    silhouette: "awning",
    role: "Height-1 stall cluster built where two or more occupied neighbors meet; also serves the shared market role.",
    placement: {
      priority: 60,
      anyOf: [{ minHeight: 1, maxHeight: 1, minHeightNeighbors: 2 }],
    },
    upgrade: null,
    liveBuilder: "liveMarket",
    attachments: withSharedAttachments([
      identityAttachment("market", "Striped stall awnings and goods tables."),
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  bridge: {
    kind: "bridge",
    title: "Stone Bridge",
    silhouette: "span",
    role: "Water-cell bridge span; also serves the shared gate role.",
    placement: {
      priority: 10,
      anyOf: [{ terrain: ["water"], minHeight: 1 }],
    },
    upgrade: null,
    liveBuilder: "liveBridge",
    attachments: withSharedAttachments([
      identityAttachment("bridge", "Stone arch span with low parapets."),
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  dock: {
    kind: "dock",
    title: "Dock",
    silhouette: "jetty",
    role: "Waterside bank-cell jetty with crates and barrels.",
    placement: {
      priority: 50,
      anyOf: [
        {
          terrain: ["bank"],
          minHeight: 1,
          maxHeight: 1,
          adjacentToWater: true,
        },
      ],
    },
    upgrade: null,
    liveBuilder: "liveDock",
    attachments: withSharedAttachments([
      identityAttachment("dock", "Timber jetty reaching into the water."),
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  workshop: {
    kind: "workshop",
    title: "Workshop",
    silhouette: "open bay timber rack",
    role: "Explicit civic carpentry trade with an open crafting bay and lumber rack.",
    placement: null,
    upgrade: null,
    liveBuilder: "liveWorkshop",
    attachments: withSharedAttachments([
      {
        id: "workshop-stand",
        category: "identity",
        layer: "hero-kit",
        description:
          "Open-air sawhorse trestle, timber platform and anvil bench.",
        tradeTiers: [1],
        objectNames: ["workshop-stand"],
        batched: true,
      },
      identityAttachment(
        "workshop",
        "Open timber bay with workbench and stacked lumber rack.",
        "hero-kit",
        ["workshop-open-bay"],
        [2, 3]
      ),
      {
        id: "workshop-forge",
        category: "identity",
        layer: "hero-kit",
        description:
          "Blacksmith forge upgrade with brick hearth hood, glowing embers, tall chimney, bellows and tool rack.",
        states: ["building", "complete", "burning"],
        tradeTiers: [3],
        objectNames: ["workshop-forge"],
        batched: true,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  boathouse: {
    kind: "boathouse",
    title: "Boathouse",
    silhouette: "boat slip and oars",
    role: "Explicit waterside nets trade with an open boat slip and oar rack.",
    placement: null,
    upgrade: null,
    liveBuilder: "liveBoathouse",
    attachments: withSharedAttachments([
      {
        id: "boathouse-slip-tier1",
        category: "identity",
        layer: "hero-kit",
        description:
          "Low wooden pier planks, mooring bollards and net drying poles.",
        tradeTiers: [1],
        objectNames: ["boathouse-slip-tier1"],
        batched: true,
      },
      identityAttachment(
        "boathouse",
        "Sloped-roof boat slip with oar rack and net posts.",
        "hero-kit",
        ["boathouse-slip", "boathouse-tier2-shed"],
        [2, 3]
      ),
      {
        id: "boathouse-shipyard",
        category: "identity",
        layer: "hero-kit",
        description:
          "Timber framing gantry over a hull under construction with swinging harbor crane.",
        states: ["building", "complete", "burning"],
        tradeTiers: [3],
        objectNames: ["boathouse-shipyard"],
        batched: true,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  mill: {
    kind: "mill",
    title: "Mill",
    silhouette: "squat mill wheel",
    role: "Explicit milling trade with a squat tower, gabled cap and turning timber wheel.",
    placement: null,
    upgrade: null,
    liveBuilder: "liveMill",
    attachments: withSharedAttachments([
      {
        id: "mill-granary",
        category: "identity",
        layer: "hero-kit",
        description:
          "Raised timber granary on stilts with ladder and clustered grain sacks.",
        tradeTiers: [1],
        objectNames: ["mill-granary"],
        batched: true,
      },
      identityAttachment(
        "mill",
        "Squat stone-and-timber mill tower with gabled cap.",
        "hero-kit",
        ["mill-tower", "mill-tier2-watermill"],
        [2, 3]
      ),
      {
        id: "mill-wheel-spin",
        category: "dressing",
        layer: "dynamic-motion",
        description: "Turning timber waterwheel mounted on the mill flank.",
        states: ["complete", "burning"],
        tradeTiers: [2, 3],
        objectNames: ["mill-waterwheel"],
        dynamic: true,
        batched: false,
      },
      {
        id: "mill-great",
        category: "identity",
        layer: "hero-kit",
        description:
          "Elevated wooden sluice flume, upper hoist crane jib and stacked grain sacks.",
        states: ["building", "complete", "burning"],
        tradeTiers: [3],
        objectNames: ["mill-great"],
        batched: true,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  smokehouse: {
    kind: "smokehouse",
    title: "Smokehouse",
    silhouette: "low vent shed",
    role: "Explicit curing trade: long low shed with a stone vent stack and drifting smoke.",
    placement: null,
    upgrade: null,
    liveBuilder: "liveSmokehouse",
    attachments: withSharedAttachments([
      {
        id: "smokehouse-rack",
        category: "identity",
        layer: "hero-kit",
        description:
          "Open timber A-frame drying rack with hanging fish and low stone brazier.",
        tradeTiers: [1],
        objectNames: ["smokehouse-rack"],
        batched: true,
      },
      identityAttachment(
        "smokehouse",
        "Long low timber shed with crooked stone vent stack.",
        "hero-kit",
        ["smokehouse-vent", "smokehouse-tier2-shed"],
        [2, 3]
      ),
      {
        id: "smokehouse-vent-smoke",
        category: "dressing",
        layer: "dynamic-motion",
        description: "Slow curing smoke wisps drifting from the vent stack.",
        states: ["building", "complete", "burning", "ruined"],
        tradeTiers: [2, 3],
        objectNames: ["smokehouse-smoke"],
        dynamic: true,
        batched: false,
      },
      {
        id: "smokehouse-tower",
        category: "identity",
        layer: "hero-kit",
        description:
          "Dark timber curing tower upgrade with louvered cupola, gabled vent cap and hanging rack.",
        states: ["building", "complete", "burning"],
        tradeTiers: [3],
        objectNames: ["smokehouse-tower"],
        batched: true,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  kiln: {
    kind: "kiln",
    title: "Kiln",
    silhouette: "beehive kiln stack",
    role: "Explicit kilning trade with a round beehive kiln, stoked mouth and short stack.",
    placement: null,
    upgrade: null,
    liveBuilder: "liveKiln",
    attachments: withSharedAttachments([
      {
        id: "kiln-pit",
        category: "identity",
        layer: "hero-kit",
        description:
          "Low stone hearth ring, stacked clay pots and simple timber drying rack.",
        tradeTiers: [1],
        objectNames: ["kiln-pit"],
        batched: true,
      },
      identityAttachment(
        "kiln",
        "Round stone kiln with dark stoked mouth and capped stack.",
        "hero-kit",
        ["kiln-mouth", "kiln-tier2-brick"],
        [2, 3]
      ),
      {
        id: "kiln-bottle",
        category: "identity",
        layer: "hero-kit",
        description:
          "Tapered brick bottle kiln upgrade with stone collar rings, pottery shelves and cordwood stack.",
        states: ["building", "complete", "burning"],
        tradeTiers: [3],
        objectNames: ["kiln-bottle"],
        batched: true,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  gatehouse: {
    kind: "gatehouse",
    title: "Gatehouse",
    silhouette: "arched stone gate",
    role: "Civic perimeter gatehouse: barrier gate → arched gatehouse → fortified gatehouse keep.",
    placement: null,
    upgrade: null,
    liveBuilder: "liveGatehouse",
    attachments: withSharedAttachments([
      {
        id: "gatehouse-barrier",
        category: "identity",
        layer: "hero-kit",
        description: "Low timber barrier posts and swinging drop bar.",
        tradeTiers: [1],
        objectNames: ["gatehouse-barrier"],
        batched: true,
      },
      identityAttachment(
        "gatehouse",
        "Arched stone gatehouse passage.",
        "hero-kit",
        ["gatehouse-arch", "gatehouse-tier2-arch"],
        [2, 3]
      ),
      {
        id: "gatehouse-keep",
        category: "identity",
        layer: "hero-kit",
        description: "Fortified upper keep and crenellated parapet.",
        states: ["building", "complete", "burning"],
        tradeTiers: [3],
        objectNames: ["gatehouse-keep"],
        batched: true,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  greenhouse: {
    kind: "greenhouse",
    title: "Greenhouse",
    silhouette: "pitched glass house",
    role: "Botanical growing trade: raised bed → glasshouse → conservatory.",
    placement: null,
    upgrade: null,
    liveBuilder: "liveGreenhouse",
    attachments: withSharedAttachments([
      {
        id: "greenhouse-bed",
        category: "identity",
        layer: "hero-kit",
        description: "Raised timber cold-frame garden bed.",
        tradeTiers: [1],
        objectNames: ["greenhouse-bed"],
        batched: true,
      },
      identityAttachment(
        "greenhouse",
        "Timber-and-glass pitched greenhouse.",
        "hero-kit",
        ["greenhouse-glass", "greenhouse-tier2-glass"],
        [2, 3]
      ),
      {
        id: "greenhouse-conservatory",
        category: "identity",
        layer: "hero-kit",
        description: "Domed conservatory wing with warm lantern glow.",
        states: ["building", "complete", "burning"],
        tradeTiers: [3],
        objectNames: ["greenhouse-conservatory"],
        batched: true,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  observatory: {
    kind: "observatory",
    title: "Observatory",
    silhouette: "domed star tower",
    role: "Civic astronomy landmark: sundial plinth → lookout tower → domed observatory.",
    placement: null,
    upgrade: null,
    liveBuilder: "liveObservatory",
    attachments: withSharedAttachments([
      {
        id: "observatory-sundial",
        category: "identity",
        layer: "hero-kit",
        description: "Stone plinth with brass sundial gnomon.",
        tradeTiers: [1],
        objectNames: ["observatory-sundial"],
        batched: true,
      },
      identityAttachment(
        "observatory",
        "Tall stone observatory tower with observation deck.",
        "hero-kit",
        ["observatory-tower", "observatory-tier2-tower"],
        [2, 3]
      ),
      {
        id: "observatory-dome",
        category: "identity",
        layer: "hero-kit",
        description: "Copper-and-brass rotating dome with telescope slit.",
        states: ["building", "complete", "burning"],
        tradeTiers: [3],
        objectNames: ["observatory-dome"],
        batched: true,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  townHall: {
    kind: "townHall",
    title: "Town Hall",
    silhouette: "clocktower gable",
    role: "Civic heart: notice post → guildhall → clocktower hall.",
    placement: null,
    upgrade: null,
    liveBuilder: "liveTownHall",
    attachments: withSharedAttachments([
      {
        id: "townHall-post",
        category: "identity",
        layer: "hero-kit",
        description: "Timber notice post with hanging lantern and bell.",
        tradeTiers: [1],
        objectNames: ["townHall-post"],
        batched: true,
      },
      identityAttachment(
        "townHall",
        "Broad timbered guildhall with civic portico.",
        "hero-kit",
        ["townHall-guildhall", "townhall-tier2-guildhall"],
        [2, 3]
      ),
      {
        id: "townHall-clocktower",
        category: "identity",
        layer: "hero-kit",
        description: "Rising clocktower spire crowning the town hall.",
        states: ["building", "complete", "burning"],
        tradeTiers: [3],
        objectNames: ["townHall-clocktower"],
        batched: true,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  weaver: {
    kind: "weaver",
    title: "Weaver",
    silhouette: "loom and dye vats",
    role: "Textile trade: outdoor loom → dye shed → weaver's guild.",
    placement: null,
    upgrade: null,
    liveBuilder: "liveWeaver",
    attachments: withSharedAttachments([
      {
        id: "weaver-loom",
        category: "identity",
        layer: "hero-kit",
        description: "Open-air timber loom frame with hanging warp threads.",
        tradeTiers: [1],
        objectNames: ["weaver-loom"],
        batched: true,
      },
      identityAttachment(
        "weaver",
        "Timber dye shed with drying racks and vats.",
        "hero-kit",
        ["weaver-dye-shed", "weaver-tier2-dyeshed"],
        [2, 3]
      ),
      {
        id: "weaver-guild",
        category: "identity",
        layer: "hero-kit",
        description: "Two-storey weaver's guildhall with bannered gable.",
        states: ["building", "complete", "burning"],
        tradeTiers: [3],
        objectNames: ["weaver-guild"],
        batched: true,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
  well: {
    kind: "well",
    title: "Well",
    silhouette: "covered stone well",
    role: "Civic water source: stone well → wellhouse → bathhouse.",
    placement: null,
    upgrade: null,
    liveBuilder: "liveWell",
    attachments: withSharedAttachments([
      {
        id: "well-stone",
        category: "identity",
        layer: "hero-kit",
        description: "Ringed stone well curb with bucket and winch.",
        tradeTiers: [1],
        objectNames: ["well-stone"],
        batched: true,
      },
      identityAttachment(
        "well",
        "Timber-roofed wellhouse with stone apron.",
        "hero-kit",
        ["well-house", "well-tier2-house"],
        [2, 3]
      ),
      {
        id: "well-bathhouse",
        category: "identity",
        layer: "hero-kit",
        description: "Stone bathhouse wing with arched portico and steam vent.",
        states: ["building", "complete", "burning"],
        tradeTiers: [3],
        objectNames: ["well-bathhouse"],
        batched: true,
      },
    ]),
    lifecycle: sharedLifecycle,
    environment: BUILDING_ENVIRONMENT_BINDING,
    costBudget: defaultCostBudget,
  },
};

export interface BuildingPlacementRuleEntry extends BuildingPlacementRule {
  kind: BuildingKind;
}

export interface BuildingUpgradeRuleEntry extends BuildingUpgradeRule {
  /** Target building kind produced by this upgrade rule. */
  kind: BuildingKind;
}

/**
 * Priority-ordered placement table derived from `BUILDING_DEFINITIONS`.
 * `resolve.ts` classifies cells through this table instead of keeping private
 * terrain/height switches.
 */
export const BUILDING_PLACEMENT_RULES: readonly BuildingPlacementRuleEntry[] =
  BUILDING_KINDS.map((kind, index) => ({
    kind,
    index,
    rule: BUILDING_DEFINITIONS[kind].placement,
  }))
    .filter(
      (
        entry
      ): entry is {
        kind: BuildingKind;
        index: number;
        rule: BuildingPlacementRule;
      } => entry.rule !== null
    )
    .sort((a, b) => a.rule.priority - b.rule.priority || a.index - b.index)
    .map(({ kind, rule }) => ({ kind, ...rule }));

/**
 * Priority-ordered neighbor upgrade table derived from `BUILDING_DEFINITIONS`.
 * When multiple rules match the same base kind, lower `priority` wins.
 */
export const BUILDING_UPGRADE_RULES: readonly BuildingUpgradeRuleEntry[] =
  BUILDING_KINDS.map((kind, index) => ({
    kind,
    index,
    rule: BUILDING_DEFINITIONS[kind].upgrade,
  }))
    .filter(
      (
        entry
      ): entry is {
        kind: BuildingKind;
        index: number;
        rule: BuildingUpgradeRule;
      } => entry.rule !== null
    )
    .sort((a, b) => a.rule.priority - b.rule.priority || a.index - b.index)
    .map(({ kind, rule }) => ({ kind, ...rule }));

/** Returns true when a placement condition accepts the cell context. */
export function matchesBuildingPlacementCondition(
  condition: BuildingPlacementCondition,
  context: BuildingPlacementContext
): boolean {
  if (condition.terrain && !condition.terrain.includes(context.terrain)) {
    return false;
  }
  if (
    condition.adjacentToWater !== undefined &&
    condition.adjacentToWater !== context.adjacentToWater
  ) {
    return false;
  }
  if (
    condition.minHeight !== undefined &&
    context.height < condition.minHeight
  ) {
    return false;
  }
  if (
    condition.maxHeight !== undefined &&
    context.height > condition.maxHeight
  ) {
    return false;
  }
  if (
    condition.minHeightNeighbors !== undefined &&
    context.heightNeighbors < condition.minHeightNeighbors
  ) {
    return false;
  }
  if (
    condition.maxHeightNeighbors !== undefined &&
    context.heightNeighbors > condition.maxHeightNeighbors
  ) {
    return false;
  }
  return true;
}

/** Classifies an occupied cell from the registry placement table. */
export function classifyBuildingPlacement(
  context: BuildingPlacementContext
): BuildingKind | null {
  for (const rule of BUILDING_PLACEMENT_RULES) {
    if (
      rule.anyOf.some((condition) =>
        matchesBuildingPlacementCondition(condition, context)
      )
    ) {
      return rule.kind;
    }
  }
  return null;
}

/** Returns true when an upgrade condition accepts the neighborhood context. */
export function matchesBuildingUpgradeCondition(
  condition: BuildingUpgradeCondition,
  context: BuildingUpgradeContext
): boolean {
  if (
    condition.neighborKindsAnyOf &&
    !condition.neighborKindsAnyOf.some((kind) =>
      context.neighborKinds.has(kind)
    )
  ) {
    return false;
  }
  if (
    condition.neighborKindsAllOf &&
    !condition.neighborKindsAllOf.every((kind) =>
      context.neighborKinds.has(kind)
    )
  ) {
    return false;
  }
  if (
    condition.neighborTerrainsAnyOf &&
    !condition.neighborTerrainsAnyOf.some((terrain) =>
      context.neighborTerrains.has(terrain)
    )
  ) {
    return false;
  }
  if (
    condition.neighborGarden !== undefined &&
    condition.neighborGarden !== context.neighborGarden
  ) {
    return false;
  }
  return true;
}

/** Applies the first matching registry upgrade rule for a base kind. */
export function resolveBuildingUpgrade(
  baseKind: BuildingKind,
  context: BuildingUpgradeContext
): BuildingKind {
  for (const rule of BUILDING_UPGRADE_RULES) {
    if (rule.from !== baseKind) continue;
    if (
      rule.anyOf.some((condition) =>
        matchesBuildingUpgradeCondition(condition, context)
      )
    ) {
      return rule.kind;
    }
  }
  return baseKind;
}

export interface BuildingCompositionInput {
  state?: BuildingLifecycleState;
  wear?: BuildingWear;
  season?: VillageSeason;
  dusk?: boolean | number;
  /** Housing density tier for cottage variants; defaults to `"cottage"`. */
  housingTier?: VillageHousingTier;
  /** Trade ladder tier; defaults to `2` (brick-and-mortar). */
  tradeTier?: VillageTradeTier;
  /**
   * Composition scope. Defaults to `"live"`: Studio-only sockets such as
   * `courtyard-base` are omitted unless the caller explicitly asks for
   * `"studio"` (Hero Studio previews).
   */
  scope?: "live" | "studio";
}

export interface BuildingTierVisibility {
  foundation: boolean;
  groundShell: boolean;
  upperTimber: boolean;
  roof: boolean;
  chimney: boolean;
}

export interface BuildingComposition {
  kind: BuildingKind;
  definition: BuildingDefinition;
  state: BuildingLifecycleState;
  season: VillageSeason;
  housingTier: VillageHousingTier;
  tradeTier: VillageTradeTier;
  scope: "live" | "studio";
  dusk: boolean;
  tiers: BuildingTierVisibility;
  /** Live mesh layer hides the base shell when ruined (overlay owns the read). */
  baseVisible: boolean;
  attachmentIds: readonly string[];
  lifecycleAttachmentIds: readonly string[];
  dynamicAttachmentIds: readonly string[];
  wear: {
    age: number;
    scorch: number;
    overgrowth: number;
    active: boolean;
  };
  environment: BuildingEnvironmentStyle;
}

const clamp01 = (value: number | undefined): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value as number)) : 0;

/**
 * Composes a building definition with lifecycle, wear and seasonal environment
 * inputs. Pure and deterministic; callers invoke it on discrete transitions
 * (or once on build), never in per-frame loops.
 */
export function composeBuilding(
  definition: BuildingDefinition,
  input: BuildingCompositionInput = {}
): BuildingComposition {
  const state: BuildingLifecycleState = input.state ?? "complete";
  const season: VillageSeason = input.season ?? "bloom";
  const scope: "live" | "studio" = input.scope ?? "live";
  const housingTier: VillageHousingTier = input.housingTier ?? "cottage";
  const tradeTier: VillageTradeTier = input.tradeTier ?? 2;
  const isFull = state === "complete" || state === "burning";

  const tiers: BuildingTierVisibility = {
    foundation: true,
    groundShell: state !== "blueprint",
    upperTimber: state === "building" || isFull,
    roof: isFull,
    chimney: isFull,
  };

  const age = clamp01(input.wear?.age);
  const scorch = clamp01(input.wear?.scorch);
  const overgrowth = clamp01(input.wear?.overgrowth);
  const wearActive = age > 0.08 || scorch > 0.06 || overgrowth > 0.06;

  const activeAttachments = definition.attachments.filter(
    (attachment) =>
      (scope === "studio" || attachment.scope !== "studio") &&
      (!attachment.states || attachment.states.includes(state)) &&
      (!attachment.seasons || attachment.seasons.includes(season)) &&
      (!attachment.housingTiers ||
        attachment.housingTiers.includes(housingTier)) &&
      (!attachment.tradeTiers ||
        attachment.tradeTiers.includes(tradeTier)) &&
      (!attachment.requiresWear || wearActive)
  );
  const attachmentIds = activeAttachments.map((attachment) => attachment.id);
  const lifecycleAttachmentIds = activeAttachments
    .filter((attachment) => attachment.category === "lifecycle")
    .map((attachment) => attachment.id);
  const dynamicAttachmentIds = activeAttachments
    .filter((attachment) => attachment.dynamic === true)
    .map((attachment) => attachment.id);

  const duskValue =
    typeof input.dusk === "boolean"
      ? input.dusk
        ? 1
        : 0
      : Number.isFinite(input.dusk)
        ? clamp01(input.dusk as number)
        : 0;

  return {
    kind: definition.kind,
    definition,
    state,
    season,
    housingTier,
    tradeTier,
    scope,
    dusk: duskValue > 0.5,
    tiers,
    baseVisible: state !== "ruined",
    attachmentIds,
    lifecycleAttachmentIds,
    dynamicAttachmentIds,
    wear: { age, scorch, overgrowth, active: wearActive },
    environment: BUILDING_ENVIRONMENT_STYLES[season],
  };
}

export function buildingDefinition(kind: BuildingKind): BuildingDefinition {
  return BUILDING_DEFINITIONS[kind];
}

export function compositionHasAttachment(
  composition: BuildingComposition,
  id: string
): boolean {
  return composition.attachmentIds.includes(id);
}
