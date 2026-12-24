#!/usr/bin/env tsx
/**
 * Agent-facing authoring planner for the Blocks `/village` sandbox.
 *
 * Usage:
 *   npm run village:author -- building <id> [style <id>] [--json]
 *   npm run village:author -- style <id> [--json]
 *   npm run village:author -- critter|prop|layer <id> [style <id>] [--json]
 *   npm run village:author -- <request...> [--scaffold <dir>] [--seed N]
 *   npm run village:author -- --root <repo> ...   (advanced / tests)
 *
 * The planner is read-only unless `--scaffold <dir>` is supplied. Scaffold
 * writes use exclusive create (`wx`) and preflight every destination; existing
 * files are never overwritten.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  BUILDING_DEFINITIONS,
  BUILDING_ENVIRONMENT_STYLES,
  BUILDING_KINDS,
  BUILDING_LIFECYCLE_STATES,
  type BuildingKind,
} from "../apps/web/src/village-engine/buildingRegistry";
import { VILLAGE_SEASONS } from "../apps/web/src/village-engine/seasonVisuals";
import { SIM_VISUAL_SIGNALS } from "../apps/web/src/village-engine/visualContract";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type AuthorKind = "building" | "critter" | "style" | "prop" | "layer";

export type PlanClassification =
  | "existing-building"
  | "existing-building-equivalent"
  | "new-building"
  | "existing-critter"
  | "new-critter"
  | "existing-style"
  | "new-style"
  | "existing-prop"
  | "new-prop"
  | "existing-layer"
  | "new-layer";

export interface ParsedAuthorRequest {
  kind: AuthorKind;
  subject: string;
  subjectTokens: string[];
  styleModifier: string | null;
  json: boolean;
  scaffold: string | null;
  root: string | null;
  seed: number;
  help: boolean;
}

export interface EvidenceSample {
  line: number;
  text: string;
}

export interface FileEvidence {
  file: string;
  matches: number;
  samples: EvidenceSample[];
}

export interface ScannedTerm {
  term: string;
  matches: number;
  files: FileEvidence[];
}

export interface ExistingMatch {
  id: string;
  category:
    | "building-kind"
    | "studio-asset"
    | "hero-manifest"
    | "season"
    | "visual-signal"
    | "lifecycle-state"
    | "terrain-kind";
  relation: "exact" | "semantic-alias" | "related";
  files: string[];
  evidence: FileEvidence[];
}

export interface ExistingContentReport {
  targetExisting: boolean;
  exactMatches: ExistingMatch[];
  closestMatches: ExistingMatch[];
  style: {
    requested: string | null;
    existing: boolean;
    matchedId: string | null;
    existingStyleIds: string[];
  };
  inventory: {
    buildingKinds: string[];
    studioAssets: Array<{ id: string; label: string; kind: "building" | "critter" }>;
    seasons: string[];
    lifecycleStates: string[];
    terrainKinds: string[];
    visualSignals: string[];
    heroAssets: string[];
  };
  scans: {
    requested: ScannedTerm;
    equivalent: ScannedTerm | null;
    style: ScannedTerm | null;
  };
}

export interface ArtisticDecision {
  id: string;
  title: string;
  guidance: string;
}

export interface IntegrationStep {
  order: number;
  file: string;
  exists: boolean;
  action: "create" | "edit" | "verify";
  symbol: string | null;
  changes: string[];
}

export interface CoverageRow {
  id: string;
  category: string;
  status: "covered" | "preserve" | "studio-only";
  visualLayer?: string;
  requirement: string;
  files: string[];
  notes: string | null;
}

export interface Exclusion {
  topic: string;
  reason: string;
}

export interface ValidationCheck {
  id: string;
  kind: "command" | "url" | "manual";
  required: boolean;
  command: string | null;
  url: string | null;
  purpose: string;
}

export interface ScaffoldFileReport {
  path: string;
  bytes: number;
}

export interface ScaffoldReport {
  requested: boolean;
  directory: string | null;
  strategy: "exclusive-create-no-overwrite" | "none";
  files: ScaffoldFileReport[];
  written: string[];
  skipped: string[];
}

export interface AuthoringPlan {
  version: 1;
  generator: "village:author";
  request: {
    kind: AuthorKind;
    subject: string;
    displayName: string;
    styleModifier: string | null;
    seed: number;
  };
  classification: PlanClassification;
  target: {
    kind: AuthorKind;
    id: string;
    requestedId: string;
    existing: boolean;
    exact: boolean;
    integrationStrategy: "extend-existing" | "create-new";
    reason: string;
  };
  summary: string;
  artisticDecisions: ArtisticDecision[];
  existingContent: ExistingContentReport;
  integration: IntegrationStep[];
  /** Flat list of repo-relative integration file paths (mirrors `integration`). */
  integrationFiles: string[];
  stateCoverage: CoverageRow[];
  layerCoverage: CoverageRow[];
  exclusions: Exclusion[];
  validation: {
    commands: string[];
    checks: ValidationCheck[];
    notes: string[];
  };
  /** Flat list of shell validation commands (mirrors `validation.commands`). */
  validationCommands: string[];
  scaffold: ScaffoldReport;
  nextSteps: string[];
}

export interface ScaffoldFile {
  path: string;
  contents: string;
}

interface BuiltPlan {
  plan: AuthoringPlan;
  scaffoldFiles: ScaffoldFile[];
}

export class VillageAuthorError extends Error {
  readonly showUsage: boolean;

  constructor(message: string, options: { showUsage?: boolean } = {}) {
    super(message);
    this.name = "VillageAuthorError";
    this.showUsage = options.showUsage === true;
  }
}

// ---------------------------------------------------------------------------
// Constants and palette
// ---------------------------------------------------------------------------

const DEFAULT_SEED = 1337;
const SCRIPT_REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

const USAGE = `Usage: npm run village:author -- <request...> [options]

Requests:
  building <id> [style <styleId>]    Plan a building (church, chapel, bakery, ...)
  style <id>                         Plan a style/season treatment (winter, gothic, ...)
  critter <id> [style <styleId>]     Plan a critter
  prop <id> [style <styleId>]        Plan a prop
  layer <id> [style <styleId>]       Plan a visual/simulation layer

Options:
  --json                             Emit the deterministic plan as JSON
  --scaffold <dir>                   Write exclusive-create starter files under <dir>
  --seed <integer>                   Deterministic plan/scaffold seed (default ${DEFAULT_SEED})
  --style <styleId>                  Style modifier for non-style requests
  --root <dir>                       Repository root to inspect (default: this checkout)
  -h, --help                         Show this help

The planner never edits game content. --scaffold never overwrites an existing
file: every destination is preflighted and written with the exclusive wx flag.
`;

const KIND_ALIASES: Record<string, AuthorKind> = {
  building: "building",
  buildings: "building",
  critter: "critter",
  critters: "critter",
  villager: "critter",
  character: "critter",
  style: "style",
  styles: "style",
  look: "style",
  theme: "style",
  season: "style",
  seasons: "style",
  prop: "prop",
  props: "prop",
  layer: "layer",
  layers: "layer",
  overlay: "layer",
};

const BUILDING_ALIASES: Record<string, string[]> = {
  church: ["chapel"],
  cathedral: ["chapel"],
  temple: ["chapel"],
  house: ["cottage"],
  home: ["cottage"],
  pub: ["inn"],
  tavern: ["inn"],
  shop: ["market"],
  mill: ["windmill"],
  beacon: ["lighthouse"],
  pier: ["dock"],
};

const STYLE_ALIASES: Record<string, string[]> = {
  wintertime: ["winter"],
  winters: ["winter"],
  spring: ["bloom"],
  blooming: ["bloom"],
  flood: ["high_water"],
  flooding: ["high_water"],
};

const PALETTE_DECISION = [
  "Shared painted palette (Look C) in palette.ts / HERO_CRAFT.md:",
  "plaster #fbf4e4/#d6c5a5, stone #efe6d3/#b3a58b, timber #e0b888/#8a5c40,",
  "terracotta #e08a62/#9a4a38, slate #c2ccd1/#81909a, thatch #e8c878/#a07838,",
  "meadow #c5c56a/#6d7a3e, water #6eafb8/#3d7386. Pair procedural textures with",
  "bright warm multiply tints (never multiply-dark charcoal), use #2a1f18 ink",
  "edges at ~0.72 opacity / 22deg threshold, and keep shadow sides luminous with",
  "warm hemisphere fill + cool #b2c8e0 rim light.",
].join(" ");

const CANONICAL_LIFECYCLE_STATES = [
  "blueprint",
  "building",
  "complete",
  "burning",
  "ruined",
] as const;

const CANONICAL_SEASONS = ["bloom", "high_water", "winter"] as const;

interface BuildingSpec {
  label: string;
  identifyingFeature: string;
  closeDetail: string;
  heightGuidance: string;
  footprintGuidance: string;
  materials: string[];
  parts: string[];
  resolutionNotes: string[];
}

const BUILDING_SPECS: Record<string, BuildingSpec> = {
  chapel: {
    label: "Church / Chapel",
    identifyingFeature:
      "Bell gable (or modest bell tower) legible above neighboring roofs and the lane at village zoom; keep the silhouette distinct from the tower's crenellated crown and the windmill's sails.",
    closeDetail:
      "Recessed leaded window catching warm dusk light, with proud stone quoins/buttresses, an arched plank door and weathered slate roof relief so the building reads as hand-inked architecture up close.",
    heightGuidance:
      "Aim for 1.95–2.25 world units (the chapel/windmill tier in docs/village/archive/plans/PLAN_WORLD_POLISH.md); stay below tower 2.55–2.85 and lighthouse 2.85–3.20 so skyline hierarchy remains readable.",
    footprintGuidance:
      "~1.05 × 1.15 footprint centered at origin with the front door facing +Z toward the lane; ground plane at y = 0 and includeBase:false in the live village.",
    materials: [
      "kit.stone (foundation/walls, #efe6d3)",
      "kit.quoin (proud corner stones/buttresses, #efe7d5)",
      "kit.plaster (limewashed wall fields, #fbf4e4)",
      "kit.slateRoof (cool blue-grey roof, #c2ccd1)",
      "kit.oak / kit.doorWood (arched door and bell timbers)",
      "kit.windowGlass (dusk-lit leaded window, warm emissive)",
      "kit.inkLine (shared dip-pen edges, #3a2d24)",
    ],
    parts: [
      "addCornerQuoins",
      "addArchedDoor",
      "addLeadedWindow",
      "createSketchBox / createSketchRoof / createSketchCylinder / wobbleGeometry / createInkEdges",
      "addBlueprintStakes / addScaffolding / addRubbleAndOvergrowth / addWearDressing / createFireOverlay",
      "mergeStaticGroup",
    ],
    resolutionNotes: [
      "A church is an existing semantic equivalent of `chapel` (hilltop tower upgrade next to a cottage and hill/garden); preserve that shared civic role instead of inventing a duplicate kind.",
      "Keep the reachable village proof: `npm run village -- inspect --seed 42 --json` and the live `/village` scene.",
    ],
  },
  cottage: {
    label: "Cottage",
    identifyingFeature:
      "Low pitched storybook roof with a crooked chimney and warm porch silhouette; keep it lower than the two-story inn and landmark tiers.",
    closeDetail:
      "Sunlit cream plaster, proud corner quoins, leaded windows with propped shutters and a timber lean-to porch with seed-varied props.",
    heightGuidance:
      "Keep in the 1.05–1.25 unit cottage/bakery/market tier; the hero cottage studio model remains the reference craft bar.",
    footprintGuidance:
      "~1.15 × 0.95 footprint centered at origin, front +Z, ground y = 0; includeBase:false in the live village.",
    materials: [
      "kit.stone",
      "kit.quoin",
      "kit.plaster",
      "kit.oak / kit.darkTimber",
      "kit.terracottaRoof / kit.slateRoof / kit.thatchRoof",
      "kit.windowGlass",
      "kit.inkLine",
    ],
    parts: [
      "addCornerQuoins",
      "addArchedDoor",
      "addLeadedWindow",
      "addChimneyStack",
      "addLeanToPorch",
      "addHalfTimberFrame",
      "addBlueprintStakes / addScaffolding / addRubbleAndOvergrowth / addWearDressing / createFireOverlay",
      "mergeStaticGroup",
    ],
    resolutionNotes: [
      "The `cottage` BuildingKind resolves from a height-1 stack with fewer than two height neighbors, and upgrades to `bakery` beside a windmill/market.",
    ],
  },
  bakery: {
    label: "Bakery",
    identifyingFeature:
      "Tall brick oven chimney and striped awning silhouette that reads immediately from the lane.",
    closeDetail:
      "Warm oven glow at dusk, hanging bread sign, flour-dusted counter and crates/pots with deterministic variation.",
    heightGuidance:
      "Keep in the 1.05–1.25 unit cottage/bakery/market tier with the oven chimney as the vertical accent.",
    footprintGuidance:
      "~1.15 × 0.95 footprint centered at origin, front +Z; live village includeBase:false.",
    materials: [
      "kit.plaster",
      "kit.stone",
      "kit.terracottaRoof",
      "kit.doorWood",
      "kit.windowGlass",
      "kit.inkLine",
    ],
    parts: [
      "addCornerQuoins",
      "addArchedDoor",
      "addLeadedWindow",
      "addChimneyStack",
      "createSketchBox / createSketchRoof",
      "addBlueprintStakes / addScaffolding / addRubbleAndOvergrowth / addWearDressing / createFireOverlay",
      "mergeStaticGroup",
    ],
    resolutionNotes: [
      "`bakery` is an upgrade from a cottage adjacent to a windmill or market; keep that deterministic resolve rule unchanged unless the request changes progression.",
    ],
  },
  inn: {
    label: "Inn",
    identifyingFeature:
      "Tall two-story half-timbered frontage with jettied upper floor, warm lantern/door and prominent chimney.",
    closeDetail:
      "Exposed rafter tails, ridge caps, shuttered leaded windows, hanging sign and seed-gated barrels/crates; the shared halfTimberHouse builder and inn registry attachments are the live reference.",
    heightGuidance:
      "~1.45 units tall (two-story tier), clearly above cottages and below chapel/windmill towers.",
    footprintGuidance:
      "Reuse the shared halfTimberHouse footprint (~1.15 × 0.95) centered at origin, front +Z; includeBase:false in the live village.",
    materials: [
      "kit.stone",
      "kit.quoin",
      "kit.plaster",
      "kit.oak / kit.darkTimber",
      "kit.terracottaRoof / kit.slateRoof / kit.thatchRoof",
      "kit.windowGlass",
      "kit.inkLine",
    ],
    parts: [
      "addCornerQuoins",
      "addArchedDoor",
      "addLeadedWindow",
      "addHalfTimberFrame",
      "addChimneyStack",
      "addLeanToPorch",
      "addBlueprintStakes / addScaffolding / addRubbleAndOvergrowth / addWearDressing / createFireOverlay",
      "mergeStaticGroup",
    ],
    resolutionNotes: [
      "`inn` is a tower upgraded beside a market or bridge; the live inn uses the shared half-timber house builder (`halfTimberHouse.ts`) with the always-on clock/bell cage composed from live-scope `inn` attachments.",
    ],
  },
  lighthouse: {
    label: "Lighthouse",
    identifyingFeature:
      "Tall coastal beacon tower with banded stone, gallery and lantern room rising unmistakably above every roof.",
    closeDetail:
      "Rotating/lit lantern glow at dusk, iron railing, gallery brackets and weathered stone bands with surf-worn base.",
    heightGuidance:
      "2.85–3.20 world units — the tallest landmark tier; keep the gallery/lantern profile crisp against water and fog.",
    footprintGuidance:
      "Compact stone plinth around ~0.85 diameter centered at origin on bank/shore cells; live includeBase:false.",
    materials: [
      "kit.stone",
      "kit.quoin",
      "kit.slateRoof",
      "kit.iron",
      "kit.windowGlass",
      "kit.inkLine",
    ],
    parts: [
      "createSketchCylinder / createSketchBox / createSketchRoof",
      "addDryStoneWall",
      "addBlueprintStakes / addScaffolding / addRubbleAndOvergrowth / addWearDressing / createFireOverlay",
      "mergeStaticGroup",
    ],
    resolutionNotes: [
      "`lighthouse` resolves on bank/adjacent-water cells at height >= 3; preserve that placement rule.",
    ],
  },
  tower: {
    label: "Watchtower",
    identifyingFeature:
      "Stone watchtower with crenellated crown, scaffolding/hoist character and a silhouette taller than houses.",
    closeDetail:
      "Proud stone quoins, arrow-slit/leaded openings, timber hoist and masonry bands that scale taller when stacked to height 3–4.",
    heightGuidance:
      "2.55–2.85 world units, scaling taller with stacked height; stay below the lighthouse and above the chapel tier.",
    footprintGuidance:
      "Compact stone square/drum (~0.85 footprint) centered at origin; live includeBase:false.",
    materials: ["kit.stone", "kit.quoin", "kit.slateRoof", "kit.oak", "kit.windowGlass", "kit.inkLine"],
    parts: [
      "createSketchBox / createSketchCylinder",
      "addCornerQuoins",
      "addHalfTimberFrame",
      "addBlueprintStakes / addScaffolding / addRubbleAndOvergrowth / addWearDressing / createFireOverlay",
      "mergeStaticGroup",
    ],
    resolutionNotes: [
      "`tower` resolves at height 2 and upgrades to `inn` beside market/bridge or `chapel` beside cottage + hill/garden.",
    ],
  },
  windmill: {
    label: "Windmill",
    identifyingFeature:
      "Battered stone drum with four timber-framed sails that read as a landmark above roofs.",
    closeDetail:
      "Dynamic sail root marked userData.dynamic = true (unbatched), canvas-washed stone drum, timber cap and hub detail; sails rotate in update with zero allocations.",
    heightGuidance:
      "1.95–2.25 world units to the hub/cap, matching the chapel tier; sails may extend visually without turning it into a lighthouse.",
    footprintGuidance:
      "~0.95–1.05 stone drum footprint centered at origin; live includeBase:false.",
    materials: ["kit.stone", "kit.quoin", "kit.slateRoof", "kit.oak / kit.darkTimber", "kit.inkLine"],
    parts: [
      "createSketchCylinder / createSketchBox / createSketchPlank",
      "addDryStoneWall",
      "addBlueprintStakes / addScaffolding / addRubbleAndOvergrowth / addWearDressing / createFireOverlay",
      "mergeStaticGroup",
    ],
    resolutionNotes: [
      "`windmill` resolves on hill cells at height >= 2 or any cell at height >= 3; keep its upgrade/adjacency role for bakeries.",
    ],
  },
  market: {
    label: "Market",
    identifyingFeature:
      "Open airy timber posts with a faded striped awning silhouette and visible vendor/produce at the lane.",
    closeDetail:
      "Hanging cloth stripes, baskets/crates/barrels with deterministic dressing and warm lantern spill at dusk; no solid box facade blocking the stall.",
    heightGuidance:
      "1.05–1.25 world units — low open stall silhouette below inn/chapel landmarks.",
    footprintGuidance:
      "~1.05 × 0.95 open stall centered at origin, front +Z; live includeBase:false.",
    materials: [
      "kit.oak / kit.darkTimber",
      "kit.plaster",
      "kit.terracottaRoof",
      "kit.thatchRoof",
      "kit.windowGlass",
      "kit.inkLine",
    ],
    parts: [
      "createSketchBox / createSketchPlank / createSketchRoof",
      "addLeanToPorch",
      "addBlueprintStakes / addScaffolding / addRubbleAndOvergrowth / addWearDressing / createFireOverlay",
      "mergeStaticGroup",
    ],
    resolutionNotes: [
      "`market` resolves from a height-1 stack with >= 2 height neighbors; keep it as a low civic/commerce anchor.",
    ],
  },
  bridge: {
    label: "Stone Bridge",
    identifyingFeature:
      "Limestone arch spanning water with visible abutments and a walkable deck that reads as a crossing.",
    closeDetail:
      "Dark arch opening, stone voussoirs, damp sheen from high-water state and abutments sunk into banks.",
    heightGuidance:
      "Deck stays low and walkable (nav contract); arch opening carries the silhouette, not vertical height.",
    footprintGuidance:
      "Spans the water cell along its crossing axis with abutments meeting banks; live includeBase:false.",
    materials: ["kit.stone", "kit.quoin", "kit.apron", "kit.inkLine"],
    parts: [
      "createSketchBox / createSketchCylinder",
      "addDryStoneWall",
      "addBlueprintStakes / addScaffolding / addRubbleAndOvergrowth / addWearDressing / createFireOverlay",
      "mergeStaticGroup",
    ],
    resolutionNotes: [
      "`bridge` resolves on any water cell height >= 1 and must preserve nav's walkable passage contract; keep high-water sheen separate from lifecycle.",
    ],
  },
  dock: {
    label: "Dock",
    identifyingFeature:
      "Timber jetty reaching from a bank into the water with mooring posts and a welcoming lane-edge silhouette.",
    closeDetail:
      "Weathered plank decking, rope/iron cleats, crates and optional small moored boat/crane detail with seed variation.",
    heightGuidance:
      "Low landing height at water level; keep posts below landmark roof lines.",
    footprintGuidance:
      "Bank cell height 1 adjacent to water, extending planks over the water edge; live includeBase:false.",
    materials: ["kit.oak / kit.darkTimber", "kit.iron", "kit.plaster", "kit.inkLine"],
    parts: [
      "createSketchPlank / createSketchBox / createSketchCylinder",
      "addBlueprintStakes / addScaffolding / addRubbleAndOvergrowth / addWearDressing / createFireOverlay",
      "mergeStaticGroup",
    ],
    resolutionNotes: [
      "`dock` resolves on a bank cell at height 1 adjacent to water; preserve that placement rule.",
    ],
  },
};

function buildingSpec(id: string, subject: string): BuildingSpec {
  const existing = BUILDING_SPECS[id];
  if (existing) return existing;
  const label = titleCase(subject);
  return {
    label,
    identifyingFeature: `${label} needs one unmistakable distant silhouette cue above neighboring roofs (a distinctive roofline/spire/mast) that stays readable at village zoom.`,
    closeDetail: `A close detail tied to the simulation (warm dusk window, weather/wear dressing, or carried activity) that rewards orbiting closer without baking a fixed season into the asset.`,
    heightGuidance:
      "Choose a height within the existing skyline contract (cottage/bakery/market 1.05–1.25, inn ~1.45, chapel/windmill 1.95–2.25, tower 2.55–2.85, lighthouse 2.85–3.20) and document the chosen tier.",
    footprintGuidance:
      "Center the footprint near origin with the frontage facing +Z, ground at y = 0, and includeBase:false in the live village.",
    materials: [
      "Reuse shared VillageMaterialKit materials only (kit.stone, kit.quoin, kit.plaster, kit.oak, kit.darkTimber, kit.doorWood, kit.terracottaRoof, kit.slateRoof, kit.thatchRoof, kit.windowGlass, kit.inkLine).",
      "Never allocate new textures or materials per building.",
    ],
    parts: [
      "Compose real 3D relief through sketchGeometry.ts and parts.ts (no flat boxes/billboards).",
      "Reuse stateParts.ts lifecycle helpers (blueprint stakes, scaffolding, rubble/overgrowth, wear dressing, fire overlay) and mergeStaticGroup.",
    ],
    resolutionNotes: [
      `No existing resolver rule for \`${subject}\` was detected; add a deterministic classification or upgrade rule and a reachable headless fixture.`,
    ],
  };
}

// ---------------------------------------------------------------------------
// Argument parsing / validation
// ---------------------------------------------------------------------------

function titleCase(id: string): string {
  return id
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function pascalCase(id: string): string {
  return id
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

function camelCase(id: string): string {
  const pascal = pascalCase(id);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

function normalizeId(raw: string, label: string): string {
  const value = raw.trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) {
    throw new VillageAuthorError(
      `${label} must be a lowercase identifier using letters, digits and single hyphens (got "${raw}")`
    );
  }
  return value;
}

function normalizeTokens(tokens: string[], label: string): string {
  const normalized = tokens.map((token) => normalizeId(token, label));
  if (normalized.length === 0) {
    throw new VillageAuthorError(`missing ${label}`, { showUsage: true });
  }
  return normalized.join("-");
}

function parseSeed(raw: string): number {
  if (!/^\d+$/.test(raw.trim())) {
    throw new VillageAuthorError(
      `--seed expects a non-negative integer, got "${raw}"`
    );
  }
  const value = Number(raw.trim());
  if (!Number.isSafeInteger(value) || value > 2_147_483_647) {
    throw new VillageAuthorError(
      `--seed expects a 32-bit non-negative integer, got "${raw}"`
    );
  }
  return value;
}

export function parseAuthorArgv(argv: string[]): ParsedAuthorRequest {
  if (argv.length === 0) {
    throw new VillageAuthorError(
      "missing request (try `building church` or `style winter`)",
      { showUsage: true }
    );
  }

  if (argv.some((token) => token === "--help" || token === "-h")) {
    return {
      kind: "building",
      subject: "help",
      subjectTokens: [],
      styleModifier: null,
      json: false,
      scaffold: null,
      root: null,
      seed: DEFAULT_SEED,
      help: true,
    };
  }

  const flags: {
    json: boolean;
    scaffold: string | null;
    root: string | null;
    seed: string | null;
    style: string | null;
  } = {
    json: false,
    scaffold: null,
    root: null,
    seed: null,
    style: null,
  };
  const positionals: string[] = [];

  const setStringFlag = (
    name: "scaffold" | "root" | "seed" | "style",
    rawValue: string | undefined
  ): void => {
    if (flags[name] !== null) {
      throw new VillageAuthorError(`duplicate --${name} flag`);
    }
    if (rawValue === undefined || rawValue.trim().length === 0) {
      throw new VillageAuthorError(`--${name} requires a value`);
    }
    if (rawValue.startsWith("--")) {
      throw new VillageAuthorError(`--${name} requires a value`);
    }
    flags[name] = rawValue;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;
    if (token === "--json") {
      if (flags.json) throw new VillageAuthorError("duplicate --json flag");
      flags.json = true;
      continue;
    }
    if (token.startsWith("--")) {
      const eqIndex = token.indexOf("=");
      const name = eqIndex >= 0 ? token.slice(2, eqIndex) : token.slice(2);
      const inlineValue = eqIndex >= 0 ? token.slice(eqIndex + 1) : undefined;
      if (name === "scaffold" || name === "root" || name === "seed" || name === "style") {
        if (inlineValue !== undefined) {
          setStringFlag(name, inlineValue);
        } else {
          const next = argv[i + 1];
          if (next === undefined || next.startsWith("--")) {
            throw new VillageAuthorError(`--${name} requires a value`);
          }
          setStringFlag(name, next);
          i += 1;
        }
        continue;
      }
      if (name === "json") {
        throw new VillageAuthorError("--json does not take a value");
      }
      throw new VillageAuthorError(`unknown flag --${name}`);
    }
    if (token.startsWith("-")) {
      throw new VillageAuthorError(`unknown flag ${token}`);
    }
    positionals.push(token);
  }

  if (positionals.length === 0) {
    throw new VillageAuthorError(
      "missing request kind (expected building, critter, prop, layer, or style)",
      { showUsage: true }
    );
  }

  const kindWord = positionals[0]!.toLowerCase();
  const kind = KIND_ALIASES[kindWord];
  if (!kind) {
    throw new VillageAuthorError(
      `unsupported request kind "${positionals[0]}" (expected building, critter, prop, layer, or style)`,
      { showUsage: true }
    );
  }
  const rest = positionals.slice(1);
  if (rest.length === 0) {
    throw new VillageAuthorError(
      `missing ${kind === "style" ? "style id" : `${kind} id`} after "${positionals[0]}"`,
      { showUsage: true }
    );
  }

  let styleModifier: string | null = flags.style
    ? normalizeId(flags.style, "style id")
    : null;
  let subjectTokens: string[];

  if (kind === "style") {
    if (flags.style !== null) {
      throw new VillageAuthorError(
        "--style is only valid for building/critter/prop/layer requests; put the style id after `style`"
      );
    }
    subjectTokens = [];
    for (let i = 0; i < rest.length; i += 1) {
      const token = rest[i]!;
      if (token.toLowerCase() === "style") {
        throw new VillageAuthorError(
          `unexpected "style" in style request; use \`style <id>\``
        );
      }
      subjectTokens.push(token);
    }
  } else {
    subjectTokens = [];
    let inlineStyleSeen = false;
    for (let i = 0; i < rest.length; i += 1) {
      const token = rest[i]!;
      if (token.toLowerCase() === "style") {
        if (inlineStyleSeen || styleModifier !== null) {
          throw new VillageAuthorError(
            "style modifier specified more than once"
          );
        }
        const next = rest[i + 1];
        if (next === undefined) {
          throw new VillageAuthorError(
            'missing style id after "style" (example: `building church style winter`)'
          );
        }
        if (next.toLowerCase() === "style") {
          throw new VillageAuthorError("missing style id after \"style\"");
        }
        styleModifier = normalizeId(next, "style id");
        inlineStyleSeen = true;
        i += 1;
        continue;
      }
      subjectTokens.push(token);
    }
  }

  const subject = normalizeTokens(
    subjectTokens,
    kind === "style" ? "style id" : `${kind} id`
  );

  return {
    kind,
    subject,
    subjectTokens,
    styleModifier,
    json: flags.json,
    scaffold: flags.scaffold,
    root: flags.root,
    seed: flags.seed !== null ? parseSeed(flags.seed) : DEFAULT_SEED,
    help: false,
  };
}

// ---------------------------------------------------------------------------
// Repository snapshot and existing-content detection
// ---------------------------------------------------------------------------

interface StudioAssetMeta {
  id: string;
  label: string;
  kind: "building" | "critter";
}

interface RepoSnapshot {
  root: string;
  fileCache: Map<string, string | null>;
  buildingKinds: string[];
  seasons: string[];
  lifecycleStates: string[];
  terrainKinds: string[];
  visualSignals: string[];
  studioAssetIds: string[];
  studioMetadata: StudioAssetMeta[];
  heroManifestIds: string[];
  packageScripts: Record<string, string>;
  candidateFiles: string[];
}

function resolveInside(root: string, rel: string): string {
  return path.resolve(root, rel);
}

function fileExists(root: string, rel: string): boolean {
  return fs.existsSync(resolveInside(root, rel));
}

function readRepoFile(snapshot: RepoSnapshot, rel: string): string | null {
  if (snapshot.fileCache.has(rel)) return snapshot.fileCache.get(rel) ?? null;
  const full = resolveInside(snapshot.root, rel);
  let content: string | null = null;
  try {
    if (fs.statSync(full).isFile()) {
      content = fs.readFileSync(full, "utf8");
    }
  } catch {
    content = null;
  }
  snapshot.fileCache.set(rel, content);
  return content;
}

function extractQuotedUnion(source: string | null, marker: string): string[] {
  if (!source) return [];
  const start = source.indexOf(marker);
  if (start < 0) return [];
  const eq = source.indexOf("=", start);
  if (eq < 0) return [];
  const semi = source.indexOf(";", eq);
  const block = source.slice(eq + 1, semi >= 0 ? semi : undefined);
  const values: string[] = [];
  for (const match of block.matchAll(/"([^"]+)"/g)) {
    const value = match[1]!;
    if (!values.includes(value)) values.push(value);
  }
  return values;
}

function extractQuotedArray(source: string | null, marker: string): string[] {
  if (!source) return [];
  const start = source.indexOf(marker);
  if (start < 0) return [];
  const eq = source.indexOf("=", start);
  if (eq < 0) return [];
  const semi = source.indexOf(";", eq);
  const block = source.slice(eq + 1, semi >= 0 ? semi : undefined);
  const values: string[] = [];
  for (const match of block.matchAll(/"([^"]+)"/g)) {
    const value = match[1]!;
    if (!values.includes(value)) values.push(value);
  }
  return values;
}

function extractStudioMetadata(source: string | null): StudioAssetMeta[] {
  if (!source) return [];
  const start = source.indexOf("STUDIO_ASSET_METADATA");
  const block = start >= 0 ? source.slice(start) : source;
  const result: StudioAssetMeta[] = [];
  for (const match of block.matchAll(
    /\{\s*id:\s*"([^"]+)",\s*label:\s*"([^"]+)",\s*kind:\s*"(building|critter)"\s*\}/g
  )) {
    result.push({
      id: match[1]!,
      label: match[2]!,
      kind: match[3] as "building" | "critter",
    });
  }
  return result;
}

function walkCandidateFiles(root: string, relDir: string): string[] {
  const fullDir = resolveInside(root, relDir);
  if (!fs.existsSync(fullDir)) return [];
  const results: string[] = [];
  const visit = (absDir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (
        entry.name === "node_modules" ||
        entry.name === ".git" ||
        entry.name === ".next" ||
        entry.name === "dist" ||
        entry.name === ".turbo"
      ) {
        continue;
      }
      const absPath = path.join(absDir, entry.name);
      if (entry.isDirectory()) {
        visit(absPath);
      } else if (entry.isFile()) {
        if (!/\.(ts|tsx|mjs|json|md)$/.test(entry.name)) continue;
        results.push(path.relative(root, absPath).split(path.sep).join("/"));
      }
    }
  };
  visit(fullDir);
  return results.sort((a, b) => a.localeCompare(b));
}

function isExcludedEvidenceFile(rel: string): boolean {
  return (
    /(^|\/)(AGENTS|WORKFLOW|AUTHORING)\.md$/.test(rel) ||
    /scripts\/village-author/.test(rel) ||
    /src\/test\/villageAuthor\.test\.ts$/.test(rel)
  );
}

function loadSnapshot(root: string): RepoSnapshot {
  const required = [
    "apps/web/src/village-engine/resolve.ts",
    "apps/web/src/village-engine/seasonVisuals.ts",
    "apps/web/src/village-engine/buildings.ts",
    "apps/web/src/village-engine/stateParts.ts",
    "apps/web/src/village-engine/visualContract.ts",
    "packages/core/src/village/sim/index.ts",
    "package.json",
  ];
  const missing = required.filter((rel) => !fileExists(root, rel));
  if (missing.length > 0) {
    throw new VillageAuthorError(
      `not a Blocks village checkout at ${root}: missing ${missing.join(", ")}`
    );
  }

  const fileCache = new Map<string, string | null>();
  const snapshot: RepoSnapshot = {
    root,
    fileCache,
    buildingKinds: [],
    seasons: [],
    lifecycleStates: [],
    terrainKinds: [],
    visualSignals: [],
    studioAssetIds: [],
    studioMetadata: [],
    heroManifestIds: [],
    packageScripts: {},
    candidateFiles: [],
  };

  const useTypedRegistry =
    path.resolve(root) === path.resolve(SCRIPT_REPO_ROOT);
  const registrySource = readRepoFile(
    snapshot,
    "apps/web/src/village-engine/buildingRegistry.ts"
  );
  if (useTypedRegistry) {
    // Prefer the typed registry and contract modules directly in this checkout.
    // Studio metadata stays optional and is read from source below so live
    // authoring plans never require or import Studio modules.
    snapshot.buildingKinds = [...BUILDING_KINDS];
    snapshot.seasons = [...VILLAGE_SEASONS];
    snapshot.lifecycleStates = [...BUILDING_LIFECYCLE_STATES];
    snapshot.visualSignals = SIM_VISUAL_SIGNALS.map((signal) => signal.id);
  } else {
    const resolveSource = readRepoFile(
      snapshot,
      "apps/web/src/village-engine/resolve.ts"
    );
    const seasonSource = readRepoFile(
      snapshot,
      "apps/web/src/village-engine/seasonVisuals.ts"
    );
    const statePartsSource = readRepoFile(
      snapshot,
      "apps/web/src/village-engine/stateParts.ts"
    );
    const fallbackBuildingKinds = extractQuotedUnion(
      resolveSource,
      "export type BuildingKind"
    );
    snapshot.buildingKinds =
      fallbackBuildingKinds.length > 0
        ? fallbackBuildingKinds
        : extractQuotedArray(registrySource, "BUILDING_KINDS");
    const fallbackSeasons = extractQuotedUnion(
      seasonSource,
      "export type VillageSeason"
    );
    snapshot.seasons =
      fallbackSeasons.length > 0
        ? fallbackSeasons
        : extractQuotedArray(seasonSource, "VILLAGE_SEASONS");
    const fallbackLifecycle = extractQuotedUnion(
      statePartsSource,
      "export type BuildingLifecycleState"
    );
    snapshot.lifecycleStates =
      fallbackLifecycle.length > 0
        ? fallbackLifecycle
        : extractQuotedArray(registrySource, "BUILDING_LIFECYCLE_STATES");
    snapshot.visualSignals = [];
    for (const match of (
      readRepoFile(snapshot, "apps/web/src/village-engine/visualContract.ts") ?? ""
    ).matchAll(/\bid:\s*"([^"]+)"/g)) {
      if (!snapshot.visualSignals.includes(match[1]!)) {
        snapshot.visualSignals.push(match[1]!);
      }
    }
  }
  // Hero Studio metadata is optional close-up inspection data. Read it as
  // text when the module is present instead of importing it, so live
  // authoring plans keep working without Studio modules.
  const studioSource = readRepoFile(
    snapshot,
    "apps/web/src/village-engine/studio/studioAssets.ts"
  );
  const buildingStudio: StudioAssetMeta[] = [];
  if (registrySource) {
    for (const match of registrySource.matchAll(
      /studio:\s*\{\s*assetId:\s*"([^"]+)",\s*label:\s*"([^"]+)"/g
    )) {
      buildingStudio.push({
        id: match[1]!,
        label: match[2]!,
        kind: "building",
      });
    }
  }
  snapshot.studioMetadata = [
    ...buildingStudio,
    ...extractStudioMetadata(studioSource),
  ];
  const studioIds = extractQuotedArray(studioSource, "STUDIO_ASSET_IDS");
  snapshot.studioAssetIds =
    snapshot.studioMetadata.length > 0
      ? snapshot.studioMetadata.map((asset) => asset.id)
      : studioIds;
  snapshot.terrainKinds = extractQuotedUnion(
    readRepoFile(snapshot, "apps/web/src/village-engine/world.ts"),
    "export type TerrainKind"
  );

  const manifestRaw = readRepoFile(
    snapshot,
    "apps/web/public/models/village/hero/manifest.json"
  );
  if (manifestRaw) {
    try {
      const parsed = JSON.parse(manifestRaw) as {
        assets?: Array<{ id?: unknown }>;
      };
      snapshot.heroManifestIds = (parsed.assets ?? [])
        .map((asset) => (typeof asset.id === "string" ? asset.id : ""))
        .filter(Boolean)
        .sort();
    } catch {
      snapshot.heroManifestIds = [];
    }
  }

  const packageRaw = readRepoFile(snapshot, "package.json");
  if (packageRaw) {
    try {
      const parsed = JSON.parse(packageRaw) as {
        scripts?: Record<string, string>;
      };
      snapshot.packageScripts = parsed.scripts ?? {};
    } catch {
      snapshot.packageScripts = {};
    }
  }

  const candidateSet = new Set<string>();
  for (const dir of [
    "apps/web/src/village-engine",
    "apps/web/src/test",
    "packages/core/src/village",
    "fixtures/village",
  ]) {
    for (const rel of walkCandidateFiles(root, dir)) {
      if (!isExcludedEvidenceFile(rel)) candidateSet.add(rel);
    }
  }
  for (const rel of [
    "docs/VILLAGE.md",
    "docs/village/CONTRACT.md",
    "docs/village/HERO_CRAFT.md",
    "docs/village/VISUAL_READ_CONTRACT.md",
    "docs/village/archive/plans/PLAN_WORLD_POLISH.md",
    "docs/village/archive/plans/PLAN_HERO_CHARACTER.md",
  ]) {
    if (fileExists(root, rel) && !isExcludedEvidenceFile(rel)) {
      candidateSet.add(rel);
    }
  }
  snapshot.candidateFiles = [...candidateSet].sort((a, b) =>
    a.localeCompare(b)
  );
  return snapshot;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function scanTerm(snapshot: RepoSnapshot, rawTerm: string): ScannedTerm {
  const term = rawTerm.toLowerCase();
  const escaped = escapeRegExp(term).replace(/\\-/g, "[-_ ]");
  const pattern = new RegExp(`(?:^|[^a-z0-9_])${escaped}`, "i");
  const files: FileEvidence[] = [];
  let matches = 0;
  for (const file of snapshot.candidateFiles) {
    const source = readRepoFile(snapshot, file);
    if (!source) continue;
    const lines = source.split(/\r?\n/);
    const samples: EvidenceSample[] = [];
    let fileMatches = 0;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]!;
      if (!pattern.test(line)) continue;
      const rawMatches = line.match(new RegExp(pattern.source, "gi"));
      const count = rawMatches ? rawMatches.length : 1;
      fileMatches += count;
      if (samples.length < 3) {
        samples.push({
          line: i + 1,
          text: line.trim().slice(0, 160),
        });
      }
    }
    if (fileMatches > 0) {
      matches += fileMatches;
      files.push({ file, matches: fileMatches, samples });
    }
  }
  return { term, matches, files };
}

function evidenceFromScan(scan: ScannedTerm | null): FileEvidence[] {
  return scan ? scan.files : [];
}

function fileList(scan: ScannedTerm | null): string[] {
  return scan ? scan.files.map((entry) => entry.file) : [];
}

function studioMetaFor(
  snapshot: RepoSnapshot,
  id: string
): StudioAssetMeta | undefined {
  return snapshot.studioMetadata.find((entry) => entry.id === id);
}

function detectStyle(
  snapshot: RepoSnapshot,
  requestedStyle: string | null
): {
  existing: boolean;
  matchedId: string | null;
  exact: boolean;
  styleScan: ScannedTerm | null;
  exactMatches: ExistingMatch[];
  closestMatches: ExistingMatch[];
} {
  if (!requestedStyle) {
    return {
      existing: false,
      matchedId: null,
      exact: false,
      styleScan: null,
      exactMatches: [],
      closestMatches: [],
    };
  }
  const exactScan = scanTerm(snapshot, requestedStyle);
  if (snapshot.seasons.includes(requestedStyle)) {
    return {
      existing: true,
      matchedId: requestedStyle,
      exact: true,
      styleScan: exactScan,
      exactMatches: [
        {
          id: requestedStyle,
          category: "season",
          relation: "exact",
          files: fileList(exactScan),
          evidence: evidenceFromScan(exactScan),
        },
      ],
      closestMatches: [],
    };
  }
  const aliasTargets = STYLE_ALIASES[requestedStyle] ?? [];
  const aliasMatch = aliasTargets.find((candidate) =>
    snapshot.seasons.includes(candidate)
  );
  if (aliasMatch) {
    const aliasScan = scanTerm(snapshot, aliasMatch);
    return {
      existing: true,
      matchedId: aliasMatch,
      exact: false,
      styleScan: aliasScan,
      exactMatches: [],
      closestMatches: [
        {
          id: aliasMatch,
          category: "season",
          relation: "semantic-alias",
          files: fileList(aliasScan),
          evidence: evidenceFromScan(aliasScan),
        },
      ],
    };
  }
  return {
    existing: false,
    matchedId: null,
    exact: false,
    styleScan: exactScan,
    exactMatches: [],
    closestMatches: [],
  };
}

function detectTarget(
  snapshot: RepoSnapshot,
  kind: AuthorKind,
  subject: string
): {
  classification: PlanClassification;
  targetId: string;
  existing: boolean;
  exact: boolean;
  reason: string;
  exactMatches: ExistingMatch[];
  closestMatches: ExistingMatch[];
  requestedScan: ScannedTerm;
  equivalentScan: ScannedTerm | null;
} {
  const requestedScan = scanTerm(snapshot, subject);

  if (kind === "building") {
    const exactStudio = studioMetaFor(snapshot, subject);
    const manifestExact = snapshot.heroManifestIds.includes(subject);
    const exactMatches: ExistingMatch[] = [];
    if (snapshot.buildingKinds.includes(subject)) {
      exactMatches.push({
        id: subject,
        category: "building-kind",
        relation: "exact",
        files: fileList(requestedScan),
        evidence: evidenceFromScan(requestedScan),
      });
    }
    if (exactStudio?.kind === "building") {
      exactMatches.push({
        id: subject,
        category: "studio-asset",
        relation: "exact",
        files: fileList(requestedScan),
        evidence: evidenceFromScan(requestedScan),
      });
    }
    if (manifestExact) {
      exactMatches.push({
        id: subject,
        category: "hero-manifest",
        relation: "exact",
        files: fileList(requestedScan),
        evidence: evidenceFromScan(requestedScan),
      });
    }
    if (snapshot.buildingKinds.includes(subject)) {
      return {
        classification: "existing-building",
        targetId: subject,
        existing: true,
        exact: true,
        reason: `BuildingKind "${subject}" already exists in resolve.ts and is wired into the live village.`,
        exactMatches,
        closestMatches: [],
        requestedScan,
        equivalentScan: null,
      };
    }
    const aliases = BUILDING_ALIASES[subject] ?? [];
    const equivalent = aliases.find((candidate) =>
      snapshot.buildingKinds.includes(candidate)
    );
    if (equivalent) {
      const equivalentScan = scanTerm(snapshot, equivalent);
      return {
        classification: "existing-building-equivalent",
        targetId: equivalent,
        existing: true,
        exact: false,
        reason: `No BuildingKind "${subject}" exists; semantic equivalent "${equivalent}" is already resolved (and also serves ${equivalent === "chapel" ? "the shared chapel civic role" : "existing village roles"}). Extend the existing kind instead of creating a duplicate unless the request explicitly needs a distinct role.`,
        exactMatches,
        closestMatches: [
          {
            id: equivalent,
            category: "building-kind",
            relation: "semantic-alias",
            files: fileList(equivalentScan),
            evidence: evidenceFromScan(equivalentScan),
          },
          ...(studioMetaFor(snapshot, equivalent)
            ? [
                {
                  id: equivalent,
                  category: "studio-asset" as const,
                  relation: "related" as const,
                  files: fileList(equivalentScan),
                  evidence: evidenceFromScan(equivalentScan),
                },
              ]
            : []),
        ],
        requestedScan,
        equivalentScan,
      };
    }
    return {
      classification: "new-building",
      targetId: subject,
      existing: false,
      exact: false,
      reason: `No building kind, studio asset, hero manifest entry, or semantic alias for "${subject}" exists yet.`,
      exactMatches,
      closestMatches: snapshot.buildingKinds.length
        ? [
            {
              id: snapshot.buildingKinds.join(", "),
              category: "building-kind",
              relation: "related",
              files: [
                "apps/web/src/village-engine/resolve.ts",
                "apps/web/src/village-engine/buildings.ts",
              ],
              evidence: [],
            },
          ]
        : [],
      requestedScan,
      equivalentScan: null,
    };
  }

  if (kind === "critter") {
    const studioMeta = studioMetaFor(snapshot, subject);
    const manifestExact =
      snapshot.heroManifestIds.includes(subject) ||
      snapshot.heroManifestIds.includes(`${subject}-mixamo`);
    const exactMatches: ExistingMatch[] = [];
    if (studioMeta?.kind === "critter") {
      exactMatches.push({
        id: subject,
        category: "studio-asset",
        relation: "exact",
        files: fileList(requestedScan),
        evidence: evidenceFromScan(requestedScan),
      });
    }
    if (manifestExact) {
      exactMatches.push({
        id: `${subject}${snapshot.heroManifestIds.includes(`${subject}-mixamo`) ? "-mixamo" : ""}`,
        category: "hero-manifest",
        relation: "exact",
        files: fileList(requestedScan),
        evidence: evidenceFromScan(requestedScan),
      });
    }
    if (exactMatches.length > 0) {
      return {
        classification: "existing-critter",
        targetId: subject,
        existing: true,
        exact: true,
        reason: `Critter "${subject}" already has registered Studio/hero content.`,
        exactMatches,
        closestMatches: [],
        requestedScan,
        equivalentScan: null,
      };
    }
    return {
      classification: "new-critter",
      targetId: subject,
      existing: false,
      exact: false,
      reason: `No critter studio asset or hero manifest entry for "${subject}" exists yet.`,
      exactMatches,
      closestMatches: [],
      requestedScan,
      equivalentScan: null,
    };
  }

  if (kind === "style") {
    const style = detectStyle(snapshot, subject);
    const classification: PlanClassification = style.existing
      ? "existing-style"
      : "new-style";
    const targetId = style.matchedId ?? subject;
    return {
      classification,
      targetId,
      existing: style.existing,
      exact: style.exact,
      reason: style.existing
        ? style.exact
          ? `Style "${subject}" already exists as a live VillageSeason/VillageSeason with seasonal blending, dressing, lighting, HUD and tests.`
          : `Style "${subject}" maps to existing seasonal style "${style.matchedId}". Extend the existing style; do not add a duplicate id.`
        : `Style "${subject}" is not an existing season/style id. Plan a new style contract while preserving the existing bloom/high_water/winter calendar.`,
      exactMatches: style.exactMatches,
      closestMatches: style.closestMatches,
      requestedScan,
      equivalentScan: style.styleScan,
    };
  }

  if (kind === "prop") {
    const manifestExact = snapshot.heroManifestIds.includes(subject);
    const studioMeta = studioMetaFor(snapshot, subject);
    if (manifestExact || studioMeta) {
      const exactMatches: ExistingMatch[] = [];
      if (manifestExact) {
        exactMatches.push({
          id: subject,
          category: "hero-manifest",
          relation: "exact",
          files: fileList(requestedScan),
          evidence: evidenceFromScan(requestedScan),
        });
      }
      if (studioMeta) {
        exactMatches.push({
          id: subject,
          category: "studio-asset",
          relation: "exact",
          files: fileList(requestedScan),
          evidence: evidenceFromScan(requestedScan),
        });
      }
      return {
        classification: "existing-prop",
        targetId: subject,
        existing: true,
        exact: true,
        reason: `Prop "${subject}" already has registered manifest/studio content.`,
        exactMatches,
        closestMatches: [],
        requestedScan,
        equivalentScan: null,
      };
    }
    return {
      classification: "new-prop",
      targetId: subject,
      existing: false,
      exact: false,
      reason: `No hero manifest or studio asset for prop "${subject}" exists yet.`,
      exactMatches: [],
      closestMatches: [],
      requestedScan,
      equivalentScan: null,
    };
  }

  // layer
  if (snapshot.visualSignals.includes(subject)) {
    return {
      classification: "existing-layer",
      targetId: subject,
      existing: true,
      exact: true,
      reason: `Visual/sim signal "${subject}" is already registered in SIM_VISUAL_SIGNALS.`,
      exactMatches: [
        {
          id: subject,
          category: "visual-signal",
          relation: "exact",
          files: fileList(requestedScan),
          evidence: evidenceFromScan(requestedScan),
        },
      ],
      closestMatches: [],
      requestedScan,
      equivalentScan: null,
    };
  }
  return {
    classification: "new-layer",
    targetId: subject,
    existing: false,
    exact: false,
    reason: `No registered visual/sim signal "${subject}" was found in visualContract.ts.`,
    exactMatches: [],
    closestMatches: [],
    requestedScan,
    equivalentScan: null,
  };
}

// ---------------------------------------------------------------------------
// Plan construction helpers
// ---------------------------------------------------------------------------

function step(
  snapshot: RepoSnapshot,
  order: number,
  file: string,
  action: IntegrationStep["action"],
  changes: string[],
  symbol: string | null = null
): IntegrationStep {
  return {
    order,
    file,
    exists: fileExists(snapshot.root, file),
    action,
    symbol,
    changes,
  };
}

function coverageRow(row: Omit<CoverageRow, "status"> & { status?: CoverageRow["status"] }): CoverageRow {
  return { ...row, status: row.status ?? "covered" };
}

function validationCheck(
  id: string,
  kind: ValidationCheck["kind"],
  required: boolean,
  payload: { command?: string; url?: string },
  purpose: string
): ValidationCheck {
  return {
    id,
    kind,
    required,
    command: payload.command ?? null,
    url: payload.url ?? null,
    purpose,
  };
}

function baseValidationCommands(snapshot: RepoSnapshot): string[] {
  const scripts = snapshot.packageScripts;
  const commands: string[] = [];
  if (scripts["check:village"]) commands.push("npm run check:village");
  if (scripts["check"]) commands.push("npm run check");
  if (scripts["village"]) {
    commands.push("npm run village -- inspect --seed 42 --json");
  }
  return commands.length > 0
    ? commands
    : [
        "npm run check:village",
        "npm run check",
        "npm run village -- inspect --seed 42 --json",
      ];
}

function buildingLayerCoverage(subject: string): CoverageRow[] {
  return [
    coverageRow({
      id: "identity",
      category: "authoring-matrix",
      visualLayer: "hero-kit",
      requirement: `Keep one distant identifying silhouette cue for ${subject} legible at village zoom plus one close simulation-tied detail at orbit distance; vary palette/seeds without losing recognition or colliding with neighboring kinds.`,
      files: ["apps/web/src/village-engine/buildings.ts", "apps/web/src/village-engine/kit.ts"],
      notes: `Use the same seed/camera for before/after comparisons; ${subject} must read distinctly from neighboring building kinds.`,
    }),
    coverageRow({
      id: "lifecycle",
      category: "authoring-matrix",
      visualLayer: "modular-socket",
      requirement:
        "blueprint stakes -> scaffolding -> complete silhouette -> dynamic fire overlay on burning -> ruined rubble/overgrowth with standing body hidden; recovery removes overlays and restores the finished silhouette.",
      files: [
        "apps/web/src/village-engine/stateParts.ts",
        "apps/web/src/village-engine/buildings.ts",
        "apps/web/src/village-engine/buildingRegistry.ts",
      ],
      notes:
        "Batch static sockets with mergeStaticGroup/mergeOwned; mark fire/scaffolding dynamics where needed; ≤ 12 draw calls after batching.",
    }),
    coverageRow({
      id: "wear",
      category: "authoring-matrix",
      visualLayer: "living-paint",
      requirement:
        "Age, scorch and overgrowth follow the sim cell deterministically; scorch may outlast flames, age alone never implies active fire, and overgrowth respects season bias.",
      files: [
        "apps/web/src/village-engine/stateParts.ts",
        "apps/web/src/village-engine/buildingRegistry.ts",
        "apps/web/src/village-engine/buildings.ts",
      ],
      notes: "Use addWearDressing; do not rebuild static geometry for continuous wear values.",
    }),
    coverageRow({
      id: "weather-ground",
      category: "authoring-matrix",
      visualLayer: "ground-overlay",
      requirement:
        "Frost/frost-sage winter and damp high-water ground treatments read on exposed surfaces without hiding land-history desire trails, settlement structures or dry rises.",
      files: [
        "apps/web/src/village-engine/seasonVisuals.ts",
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/seasonVisuals.ts",
        "apps/web/src/village-engine/seasonVisuals.ts",
      ],
      notes:
        "High water stays independent from lifecycle; each building preserves readable ground cues across all three seasons.",
    }),
    coverageRow({
      id: "visibility",
      category: "authoring-matrix",
      visualLayer: "ground-overlay",
      requirement:
        "Atmospheric distance fog softens contrast while settlement structures, trails and resident cargo stay legible; never infer hidden simulation state from presentation.",
      files: [
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/buildings.ts",
      ],
      notes: "Check fog separately from lifecycle and high water.",
    }),
    coverageRow({
      id: "lighting-motion",
      category: "authoring-matrix",
      visualLayer: "dynamic-motion",
      requirement:
        "Daylight and dusk both read; warm lit windows remain distinguishable from active fire; motion/emissive effects stop when their cause ends with zero per-frame allocations.",
      files: [
        "apps/web/src/village-engine/kit.ts",
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/studio/studio.ts",
        "apps/web/src/village-engine/stateParts.ts",
      ],
      notes:
        "Dusk warms windowGlass; fire overlay is dynamic and removed on recovery. Reuse vectors/colors in update.",
    }),
    coverageRow({
      id: "runtime-budget",
      category: "runtime",
      visualLayer: "hero-kit",
      requirement:
        "Shared VillageMaterialKit/textures once per scene, static batching, no per-frame allocations, idempotent dispose of owned geometries/dynamic overlays only (never the shared kit).",
      files: [
        "apps/web/src/village-engine/kit.ts",
        "apps/web/src/village-engine/batch.ts",
        "apps/web/src/village-engine/buildings.ts",
        "apps/web/src/village-engine/visualContract.ts",
      ],
      notes:
        "Measure with npm run village:perf; if draw calls change, update SIM_VISUAL_SIGNALS costBudget and VISUAL_READ_CONTRACT.md.",
    }),
    coverageRow({
      id: "studio-live",
      category: "integration",
      visualLayer: "modular-socket",
      requirement:
        "Register the asset in Hero Studio (studioAssets.ts/studio.ts) for close inspection, then wire the same builder into the live village resolver/renderer without a Studio-only dead end.",
      files: [
        "apps/web/src/village-engine/studio/studioAssets.ts",
        "apps/web/src/village-engine/studio/studio.ts",
        "apps/web/src/village-engine/buildings.ts",
        "apps/web/src/village-engine/resolve.ts",
      ],
      notes:
        "Studio uses includeBase:true; live village uses includeBase:false and shares the scene kit.",
    }),
    coverageRow({
      id: "persistence",
      category: "boundary",
      status: "preserve",
      requirement:
        "Village v2 save (one canonical blocks.village.v2 key per layout) stays unchanged; its embedded SerializedVillage v1 place snapshot (seed, heights, terrainOverrides, trees, placements) remains the place payload and buildings derive from world heights/terrain rather than new saved fields.",
      files: [
        "apps/web/src/village-engine/save.ts",
        "apps/web/src/village-engine/storage.ts",
        "apps/web/src/village-engine/resolve.ts",
      ],
      notes: "Do not change the village v2 save schema or embedded place snapshot fields without updating save.ts, storage.ts, tests and CONTRACT.md.",
    }),
  ];
}

function styleLayerCoverage(subject: string): CoverageRow[] {
  return [
    coverageRow({
      id: "identity",
      category: "authoring-matrix",
      visualLayer: "living-paint",
      requirement: `Give ${subject} a distant identifying read across terrain/water/roofs and a close detail (frost rime on exposed edges, sparse stems, warm windows) that remains distinct from the other seasons.`,
      files: [
        "apps/web/src/village-engine/seasonVisuals.ts",
        "apps/web/src/village-engine/buildings.ts",
        "apps/web/src/village-engine/scene.ts",
      ],
      notes:
        "Use one fixed seed/camera for seasonal comparisons; keep bloom neutral and high_water damp/blue distinct.",
    }),
    coverageRow({
      id: "lifecycle",
      category: "authoring-matrix",
      visualLayer: "modular-socket",
      requirement:
        "Across every season, blueprint/building/complete/burning/ruined/recovery stay exclusive: ruin hides the body, fire is its own dynamic overlay, recovery restores the silhouette; blueprint remains a Studio-only preview.",
      files: [
        "apps/web/src/village-engine/stateParts.ts",
        "apps/web/src/village-engine/buildings.ts",
        "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts",
      ],
      notes:
        "Weather must not mask or duplicate lifecycle layers; check each lifecycle in every season and dusk state.",
    }),
    coverageRow({
      id: "wear",
      category: "authoring-matrix",
      visualLayer: "living-paint",
      requirement:
        "Age, scorch and overgrowth still follow the sim cell; winter dries blossoms/overgrowth without erasing scorch or implying active fire.",
      files: [
        "apps/web/src/village-engine/stateParts.ts",
        "apps/web/src/village-engine/buildingRegistry.ts",
        "apps/web/src/village-engine/buildings.ts",
      ],
      notes:
        "Use existing overgrowth/winter bias; no geometry rebuild for continuous wear values.",
    }),
    coverageRow({
      id: "weather-ground",
      category: "authoring-matrix",
      visualLayer: "ground-overlay",
      requirement: `${subject} treatment reaches terrain, water, foliage, settlement dressing and building/socket dressing while preserving land-history desire trails, settlement structures, dry rises and high-water separation.`,
      files: [
        "apps/web/src/village-engine/seasonVisuals.ts",
        "apps/web/src/village-engine/buildings.ts",
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/seasonVisuals.ts",
        "apps/web/src/village-engine/seasonVisuals.ts",
        "apps/web/src/village-engine/atmosphere.ts",
      ],
      notes:
        "Retint existing pools/batches in place; never add per-tile meshes or textures for a season.",
    }),
    coverageRow({
      id: "visibility",
      category: "authoring-matrix",
      visualLayer: "ground-overlay",
      requirement:
        "Atmospheric distance fog softens contrast under the style without hiding trails, settlement structures or resident cargo; unresolved state is never revealed by stylistic contrast.",
      files: [
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/buildings.ts",
      ],
      notes: "Check fog and high water separately from lifecycle.",
    }),
    coverageRow({
      id: "lighting-motion",
      category: "authoring-matrix",
      visualLayer: "dynamic-motion",
      requirement:
        "Daylight and dusk both read; warm lit windows stay distinguishable from fire; wind/sway/water flow/particle changes stop when their cause ends with zero per-frame allocations.",
      files: [
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/atmosphere.ts",
        "apps/web/src/village-engine/kit.ts",
        "apps/web/src/village-engine/buildings.ts",
      ],
      notes:
        "Check dusk screenshots at phone/desktop; reuse vectors/colors in update/render loops.",
    }),
    coverageRow({
      id: "runtime-budget",
      category: "runtime",
      visualLayer: "living-paint",
      requirement:
        "Style extends shared materials/uniforms/seasonal batches once per scene: target 0 extra draw calls, ≤ 3 merged seasonal groups per material, no per-frame allocations, every subsystem disposable.",
      files: [
        "apps/web/src/village-engine/visualContract.ts",
        "apps/web/src/village-engine/kit.ts",
        "apps/web/src/village-engine/batch.ts",
        "apps/web/src/village-engine/scene.ts",
      ],
      notes:
        "Update SIM_VISUAL_SIGNALS costBudget + VISUAL_READ_CONTRACT.md before adding draws/textures; measure with npm run village:perf.",
    }),
    coverageRow({
      id: "studio-live",
      category: "integration",
      visualLayer: "hero-kit",
      requirement:
        "Inspect the style in the live scene (and Hero Studio where applicable) across states, Day/Dusk and all seasons; verify the player can reach the state through actions/simulation, not only a preview harness.",
      files: [
        "apps/web/src/village-engine/studio/studio.ts",
        "apps/web/src/village-engine/scene.ts",
        "fixtures/village/cliffside-harbor-seed-42.json",
        "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts",
      ],
      notes:
        "Winter is reachable after 49 sim seconds from seed 42; capture live village at phone and desktop sizes.",
    }),
    coverageRow({
      id: "persistence",
      category: "boundary",
      status: "preserve",
      requirement:
        "Village v2 save stays unchanged; style/season presentation derives from village simulation state rather than saved world diffs.",
      files: ["apps/web/src/village-engine/save.ts", "apps/web/src/village-engine/seasonVisuals.ts"],
      notes: "No storage schema bump for a visual/style request.",
    }),
  ];
}

function genericLayerCoverage(subject: string): CoverageRow[] {
  return [
    coverageRow({
      id: "identity",
      category: "authoring-matrix",
      visualLayer: "hero-kit",
      requirement: `${subject} has a legible distant read and a close simulation-tied detail at village zoom.`,
      files: ["apps/web/src/village-engine/buildings.ts", "apps/web/src/village-engine/kit.ts"],
      notes: null,
    }),
    coverageRow({
      id: "lifecycle",
      category: "authoring-matrix",
      visualLayer: "modular-socket",
      requirement:
        "Lifecycle states remain exclusive and recovery removes overlays; continuous state drives shaders/transforms rather than geometry rebuilds.",
      files: ["apps/web/src/village-engine/stateParts.ts", "apps/web/src/village-engine/visualContract.ts"],
      notes: null,
    }),
    coverageRow({
      id: "weather-ground",
      category: "authoring-matrix",
      visualLayer: "ground-overlay",
      requirement:
        "Frost/high-water/ground overlays preserve land-history desire trails, settlement structures and dry rises.",
      files: [
        "apps/web/src/village-engine/seasonVisuals.ts",
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/seasonVisuals.ts",
      ],
      notes: null,
    }),
    coverageRow({
      id: "visibility",
      category: "authoring-matrix",
      visualLayer: "ground-overlay",
      requirement:
        "Distance fog stays legible without hiding trails, settlement structures or resident cargo; hidden state is never inferred from presentation.",
      files: ["apps/web/src/village-engine/scene.ts", "apps/web/src/village-engine/scene.ts"],
      notes: null,
    }),
    coverageRow({
      id: "lighting-motion",
      category: "authoring-matrix",
      visualLayer: "dynamic-motion",
      requirement:
        "Daylight/dusk read correctly, effects stop when their cause ends, and update loops allocate nothing.",
      files: ["apps/web/src/village-engine/scene.ts", "apps/web/src/village-engine/atmosphere.ts"],
      notes: null,
    }),
    coverageRow({
      id: "runtime-budget",
      category: "runtime",
      visualLayer: "hero-kit",
      requirement:
        "Shared kit/textures, batching/instancing, zero per-frame allocations, idempotent dispose, cost budget recorded in visualContract.ts.",
      files: ["apps/web/src/village-engine/kit.ts", "apps/web/src/village-engine/batch.ts", "apps/web/src/village-engine/visualContract.ts"],
      notes: null,
    }),
  ];
}

function stateCoverageBuilding(isExisting: boolean, subject: string): CoverageRow[] {
  const status: CoverageRow["status"] = isExisting ? "preserve" : "covered";
  const files = [
    "apps/web/src/village-engine/stateParts.ts",
    "apps/web/src/village-engine/buildings.ts",
    "apps/web/src/village-engine/buildingRegistry.ts",
  ];
  const rows: CoverageRow[] = [
    {
      id: "lifecycle/blueprint",
      category: "lifecycle",
      status: "studio-only",
      requirement:
        "Blueprint preview shows foundation + staked corner pegs/twine/lumber pile; keep it a Hero Studio preview rather than a live reachable village state.",
      files,
      notes: `${subject}: addBlueprintStakes; includeBase:true only in Studio.`,
    },
    {
      id: "lifecycle/building",
      category: "lifecycle",
      status: isExisting ? "preserve" : "covered",
      requirement:
        "Construction state shows foundation + partial shell + reusable scaffolding (timber poles, planks, ladder/hoist), hiding finished roof/upper detail.",
      files,
      notes: `${subject}: addScaffolding; batch static parts; mark moving/animated parts dynamic.`,
    },
    {
      id: "lifecycle/complete",
      category: "lifecycle",
      status: isExisting ? "preserve" : "covered",
      requirement:
        "Finished silhouette matches the chosen distant identifying feature + close detail, sits in the documented height tier, and uses only shared kit materials.",
      files,
      notes: `${subject}: default state; verify at phone (390x844) and desktop, Day and Dusk.`,
    },
    {
      id: "lifecycle/burning",
      category: "lifecycle",
      status: isExisting ? "preserve" : "covered",
      requirement:
        "Burning mounts createFireOverlay on the batched body with userData.dynamic=true; warm windows stay distinguishable from flames and effects stop on recovery.",
      files,
      notes: `${subject}: dynamic fire overlay is never merged; no extra lights/allocs per frame.`,
    },
    {
      id: "lifecycle/ruined",
      category: "lifecycle",
      status: isExisting ? "preserve" : "covered",
      requirement:
        "Ruined state hides upper timber/roof/standing body and shows foundation + broken walls + addRubbleAndOvergrowth; scorch may remain without active flames.",
      files,
      notes: `${subject}: body hidden (not just tilted); recovery restores the complete silhouette.`,
    },
    {
      id: "lifecycle/recovery",
      category: "lifecycle",
      status: isExisting ? "preserve" : "covered",
      requirement:
        "burning/ruined -> complete transition removes prior overlay/rubble roots and restores intended silhouette without duplicate meshes or leaked geometry.",
      files: [...files, "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts"],
      notes: `${subject}: authoringMatrix.test.ts already asserts exclusive overlay names and silhouette restore per season.`,
    },
    {
      id: "wear/age",
      category: "wear",
      status,
      requirement: "Age wear follows deterministic cell hash; fallen chips/weathered surfaces never imply an active fire.",
      files: ["apps/web/src/village-engine/stateParts.ts", "apps/web/src/village-engine/buildingRegistry.ts"],
      notes: "addWearDressing age path; threshold-gated δ rebuilds only when wear deltas exceed 0.04.",
    },
    {
      id: "wear/scorch",
      category: "wear",
      status,
      requirement: "Scorch/soot follows fire history and can outlast flames; clean buildings show zero soot meshes.",
      files: ["apps/web/src/village-engine/stateParts.ts", "apps/web/src/village-engine/buildingRegistry.ts"],
      notes: "addWearDressing scorch path; no active-fire animation from scorch alone.",
    },
    {
      id: "wear/overgrowth",
      category: "wear",
      status,
      requirement: "Moss/ivy/wildflowers follow overgrowth; winter suppresses blossoms and lowers overgrowth bias while high water keeps damp growth.",
      files: ["apps/web/src/village-engine/stateParts.ts", "apps/web/src/village-engine/buildingRegistry.ts"],
      notes: "addWearDressing season option; keep deterministic placement.",
    },
  ];
  for (const season of CANONICAL_SEASONS) {
    rows.push({
      id: `season/${season}`,
      category: "season",
      status: "preserve",
      requirement:
        season === "winter"
          ? "Winter retints terrain/water/foliage and adds frost/bare-twig dressing while preserving warm dusk windows, settlement structures and land-history desire trails."
          : season === "high_water"
            ? "High water floods low banks, adds wet sheen/reeds and keeps rises/walls/doorsteps dry; independent from lifecycle."
            : "Bloom keeps neutral base pigments and flower dressing legible across all lifecycle states.",
      files: [
        "apps/web/src/village-engine/seasonVisuals.ts",
        "apps/web/src/village-engine/buildings.ts",
        "apps/web/src/village-engine/scene.ts",
      ],
      notes: "Check lifecycle transitions across every season; winter reachable at seed 42 after 49 sim seconds.",
    });
  }
  return rows;
}

function stateCoverageStyle(subject: string): CoverageRow[] {
  const rows: CoverageRow[] = [];
  for (const state of CANONICAL_LIFECYCLE_STATES) {
    rows.push({
      id: `lifecycle/${state}`,
      category: "lifecycle",
      status: state === "blueprint" ? "studio-only" : "preserve",
      requirement:
        state === "blueprint"
          ? "Blueprint remains a Studio preview with foundation/stakes/lumber; weather styling must not duplicate or mask blueprint sockets."
          : state === "building"
            ? `${subject} styling preserves scaffolding and partial shell; weather dressing stays layered without hiding construction state.`
            : state === "complete"
              ? `${subject} treatment preserves the complete silhouette across every season and Day/Dusk.`
              : state === "burning"
                ? `${subject} treatment never confuses warm windows with flames or hides the dynamic fire overlay; effects stop when fire ends.`
                : `${subject} treatment shows rubble/overgrowth with standing body hidden and restores silhouette on recovery.`,
      files: [
        "apps/web/src/village-engine/stateParts.ts",
        "apps/web/src/village-engine/buildings.ts",
        "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts",
      ],
      notes: "Lifecycle is independent from weather/season layers.",
    });
  }
  for (const season of CANONICAL_SEASONS) {
    rows.push({
      id: `season/${season}`,
      category: "season",
      status: season === "winter" ? "covered" : "preserve",
      requirement:
        season === "winter"
          ? "Extend existing winter in place: frost on exposed edges, sparse stems, cool frost-sage ground/water, warm windows, readable settlement structures and desire trails, and smooth transitions from bloom/high_water."
          : season === "high_water"
            ? "Keep high_water independent and distinct: damp blue flood on low banks, wet sheen/reeds, dry rises; do not conflate with winter frost."
            : "Keep bloom neutral (base palette, full flowers, warm grass) and preserve existing transition math.",
      files: [
        "apps/web/src/village-engine/seasonVisuals.ts",
        "apps/web/src/village-engine/buildings.ts",
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/atmosphere.ts",
      ],
      notes:
        season === "winter"
          ? "Seed 42 + 49 sim seconds reaches winter; check every pair of season transitions sums to 1."
          : "Do not alter existing season fit/transition invariants.",
    });
  }
  rows.push({
    id: "state/fog-visibility",
    category: "visibility",
    status: "preserve",
    requirement:
      "Atmospheric distance fog remains legible under the style without hiding trails, settlement structures or resident cargo.",
    files: ["apps/web/src/village-engine/scene.ts", "apps/web/src/village-engine/scene.ts"],
    notes: "Fog and high_water are separate from lifecycle.",
  });
  rows.push({
    id: "state/dusk-lighting",
    category: "lighting",
    status: "preserve",
    requirement:
      "Day/Dusk transitions read, warm lit windows stay distinct from fire, and motion/weather particles stop when their cause ends.",
    files: ["apps/web/src/village-engine/scene.ts", "apps/web/src/village-engine/kit.ts", "apps/web/src/village-engine/atmosphere.ts"],
    notes: "Zero per-frame allocations in update/render loops.",
  });
  return rows;
}

function stateCoverageGeneric(subject: string): CoverageRow[] {
  return [
    {
      id: "state/complete",
      category: "lifecycle",
      status: "covered",
      requirement: `${subject} identity/detail read clearly in the live village across Day/Dusk and all seasons.`,
      files: ["apps/web/src/village-engine/buildings.ts", "apps/web/src/village-engine/scene.ts"],
      notes: null,
    },
    {
      id: "state/lifecycle",
      category: "lifecycle",
      status: "covered",
      requirement:
        "Where applicable, blueprint (Studio preview), building, complete, burning, ruined and recovery remain exclusive and restore the silhouette.",
      files: ["apps/web/src/village-engine/stateParts.ts", "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts"],
      notes: null,
    },
    ...CANONICAL_SEASONS.map((season) => ({
      id: `season/${season}`,
      category: "season" as const,
      status: "preserve" as const,
      requirement: `Keep existing ${season} treatment readable; style/feature preserves settlement structures, desire trails and warm-window read.`,
      files: ["apps/web/src/village-engine/seasonVisuals.ts", "apps/web/src/village-engine/scene.ts"],
      notes: null,
    })),
  ];
}

function makeExistingReport(
  snapshot: RepoSnapshot,
  detected: ReturnType<typeof detectTarget>,
  styleDetected: ReturnType<typeof detectStyle>,
  styleRequested: string | null
): ExistingContentReport {
  const styleScan =
    styleDetected.styleScan ??
    (styleRequested ? scanTerm(snapshot, styleRequested) : null);
  return {
    targetExisting: detected.existing,
    exactMatches: detected.exactMatches,
    closestMatches: detected.closestMatches,
    style: {
      requested: styleRequested,
      existing: styleDetected.existing,
      matchedId: styleDetected.matchedId,
      existingStyleIds: snapshot.seasons,
    },
    inventory: {
      buildingKinds: snapshot.buildingKinds,
      studioAssets: snapshot.studioMetadata.map((entry) => ({ ...entry })),
      seasons: snapshot.seasons,
      lifecycleStates: snapshot.lifecycleStates,
      terrainKinds: snapshot.terrainKinds,
      visualSignals: snapshot.visualSignals,
      heroAssets: snapshot.heroManifestIds,
    },
    scans: {
      requested: detected.requestedScan,
      equivalent: detected.equivalentScan,
      style: styleScan,
    },
  };
}

// ---------------------------------------------------------------------------
// Building plans
// ---------------------------------------------------------------------------

function planBuilding(
  request: ParsedAuthorRequest,
  snapshot: RepoSnapshot,
  detected: ReturnType<typeof detectTarget>,
  styleDetected: ReturnType<typeof detectStyle>
): BuiltPlan {
  const targetId = detected.targetId;
  const spec = buildingSpec(targetId, request.subject);
  const displayName =
    request.subject === targetId
      ? titleCase(targetId)
      : `${titleCase(request.subject)} (${titleCase(targetId)})`;
  const isExisting = detected.existing;
  const isEquivalent = detected.classification === "existing-building-equivalent";
  const exactExistingTarget = detected.classification === "existing-building";
  const pascal = pascalCase(targetId);
  const camel = camelCase(targetId);
  const moduleRel = `apps/web/src/village-engine/hero${pascal}.ts`;
  const moduleExists = fileExists(snapshot.root, moduleRel);
  const createModule = !moduleExists;
  const testRel = `apps/web/src/village-engine/__tests__/hero${pascal}.test.ts`;
  const fixtureRel = "fixtures/village/cliffside-harbor-seed-42.json";

  const decisions: ArtisticDecision[] = [
    {
      id: "identity",
      title: "Identity: distant landmark + close simulation detail",
      guidance: `${spec.identifyingFeature} Close detail: ${spec.closeDetail}`,
    },
    {
      id: "creation",
      title: "From an empty site to a working place",
      guidance: "Name the need, viable terrain, knowledge, materials and builder. Show a resident creating the structure and a player placing it through the same definition. Test an unsuitable site, an interrupted build, removal and recovery. Identify the first activity the finished structure enables and what a spectator sees change. List any unsupported creation paths explicitly.",
    },
    {
      id: "proportions",
      title: "Proportions and placement",
      guidance: `${spec.heightGuidance} ${spec.footprintGuidance} Deterministic seed variation may vary roof/porch/props/tilt without allocating GPU resources.`,
    },
    {
      id: "palette",
      title: "Luminous watercolor palette and pen linework",
      guidance: `${PALETTE_DECISION} Prefer: ${spec.materials.join("; ")}.`,
    },
    {
      id: "craft",
      title: "Real 3D relief, shared kit and lifecycle composition",
      guidance: `Build through sketchGeometry.ts and modular parts (${spec.parts.join(", ")}). Compose lifecycle states with zero model duplication: blueprint stakes, scaffolding, complete, fire overlay on burning, rubble/overgrowth on ruined; hide standing body on ruined. Use mergeStaticGroup (target ≤ 12 draws/material set) and mark dynamic FX userData.dynamic = true.`,
    },
    {
      id: "existing-content",
      title: "Existing integration decision",
      guidance: isExisting
        ? `${spec.resolutionNotes.join(" ")} ${detected.reason}`
        : `${spec.resolutionNotes.join(" ")} ${detected.reason} Add a deterministic resolver rule and a committed reachable fixture before rendering.`,
    },
    {
      id: "performance",
      title: "Runtime budget and disposal",
      guidance:
        "Never allocate textures/materials per building or per frame; update only mutates existing transforms/emissives. Own dispose() must dispose only merged/dynamic geometries (and the kit only when this module created it), never a shared scene kit.",
    },
    {
      id: "simulation-detail",
      title: "Simulation read and weather/wear composition",
      guidance:
        targetId === "chapel"
          ? "Keep the chapel civic role in buildingRegistry; warm leaded window catches dusk, winter frost sits on exposed roof/eaves without hiding land-history trails or settlement dressing, and scorch/overgrowth follow village building state."
          : "Tie the close detail to an existing village/presentation read (dusk window, wear, season, settlement, lifecycle) instead of adding isolated decoration; keep simulation outcomes in @blocks/core and preserve registry-derived shared roles where applicable.",
    },
  ];

  const registryDefinition = Object.prototype.hasOwnProperty.call(
    BUILDING_DEFINITIONS,
    targetId
  )
    ? BUILDING_DEFINITIONS[targetId as BuildingKind]
    : undefined;
  if (registryDefinition) {
    const winterStyle = BUILDING_ENVIRONMENT_STYLES.winter;
    decisions.push({
      id: "registry-composition",
      title:
        "Typed registry composition: lifecycle + styles/environment + attachments",
      guidance: `Registry definition "${registryDefinition.kind}" (${registryDefinition.title}) composes lifecycle states ${registryDefinition.lifecycle.states.join("/")}, environment roots ${registryDefinition.environment.dressingRoots.join(", ")} (winter ${winterStyle.dressingRoot}: ${winterStyle.dressingNodes.join(", ")}; preserves ${winterStyle.preservedReads.join(", ")}) and attachments ${registryDefinition.attachments.map((attachment) => attachment.id).join(", ")}.`,
    });
  }

  if (request.styleModifier) {
    const styleExisting = styleDetected.existing;
    decisions.push({
      id: "style-modifier",
      title: `Style modifier: ${request.styleModifier} (${styleExisting ? "existing" : "new"})`,
      guidance: styleExisting
        ? `"${styleDetected.matchedId ?? request.styleModifier}" already exists as an existing seasonal style. Compose ${targetId} with its shared seasonal blends/batches rather than baking a duplicate style into the asset or adding a new season id.`
        : `"${request.styleModifier}" is not an existing style. Plan it as a shared cross-cutting style layer (visualContract/kit/paint) rather than baking fixed winter/palette assumptions into this single building.`,
    });
  }

  const integration: IntegrationStep[] = [];
  let order = 1;
  const add = (
    file: string,
    action: IntegrationStep["action"],
    changes: string[],
    symbol: string | null = null
  ): void => {
    integration.push(step(snapshot, order, file, action, changes, symbol));
    order += 1;
  };

  if (createModule) {
    add(
      moduleRel,
      "create",
      [
        `Export createHero${pascal}(seed = ${request.seed}, options) returning { group, update(elapsed, duskFactor), dispose() }.`,
        `Options: { includeBase?: boolean; kit: VillageMaterialKit; state?: BuildingLifecycleState; wear?: BuildingWear; season?: VillageSeason }.`,
        `Compose ${spec.parts.join(", ")} from the shared kit and sketchGeometry; keep the distant landmark "${spec.identifyingFeature.split(";")[0]}" and close detail in real 3D relief.`,
        "Batch static geometry with mergeStaticGroup; keep fire overlay dynamic; seed-deterministic variation only; dispose owned geometries.",
      ],
      `createHero${pascal}`
    );
  } else {
    add(
      moduleRel,
      "edit",
      [
        `Extend the existing hero module preserving its public contract, lifecycle states, batching and dispose behavior.`,
        `Apply the ${request.subject} identity/detail decisions without introducing new textures/materials.`,
      ],
      `createHero${pascal}`
    );
  }

  if (detected.classification === "new-building") {
    add(
      "apps/web/src/village-engine/resolve.ts",
      "edit",
      [
        `Add "${targetId}" placement/upgrade rules to its BUILDING_DEFINITIONS entry; resolve.ts classifies via BUILDING_PLACEMENT_RULES/BUILDING_UPGRADE_RULES instead of a private switch table. Extend resolve.ts only if a new cell/neighborhood signal is required.`,
        `Preserve existing kind precedence from the registry placement table (water->bridge, bank water>=3->lighthouse, hill/height>=3->windmill, height 2->tower, bank adjacency dock, height 1 market/cottage upgrades) and seeded paletteIndex.`,
        `Plan a reachable fixture in fixtures/village/${targetId}-seed-42.json and resolver assertion.`,
      ],
      "BuildingKind"
    );
    add(
      "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts",
      "edit",
      [
        `Add deterministic resolveWorld test proving "${targetId}" is reachable from the committed player-action fixture.`,
      ]
    );
  } else {
    add(
      "apps/web/src/village-engine/resolve.ts",
      "verify",
      [
        isEquivalent
          ? `Keep "${targetId}" as the existing semantic target for "${request.subject}"; do not add a duplicate BuildingKind unless a distinct role is explicitly requested.`
          : `Preserve the deterministic resolver rule that produces "${targetId}" and its palette/facing calculation.`,
        targetId === "chapel"
          ? "Preserve hilltop upgrade rule: height-2 tower beside cottage + hill/garden -> chapel; keep existing precedence."
          : "Do not change adjacent kind precedence.",
      ],
      "resolveWorld"
    );
    add(
      "apps/web/src/village-engine/buildingRegistry.ts",
      "verify",
      [
        `Preserve "${targetId}" definition metadata (placement/upgrade rules, attachments, lifecycle, environment styles, sim aliases) shared by runtime and authoring.`,
      ],
      `BUILDING_DEFINITIONS.${camel}`
    );
  }

  if (detected.classification === "new-building") {
    add(
      "apps/web/src/village-engine/buildingRegistry.ts",
      "edit",
      [
        `Add "${targetId}" to BUILDING_KINDS and BUILDING_DEFINITIONS with title, silhouette, placement/upgrade rules, lifecycle, environment binding and attachments.`,
        "Keep the registry pure (no Three.js/DOM imports); resolver placement/upgrades, runtime dispatch maps, Studio assets and live builder identities all derive from it.",
      ],
      `BUILDING_DEFINITIONS.${camel}`
    );
    add(
      "apps/web/src/village-engine/buildings.ts",
      "edit",
      [
        `Import createHero${pascal} and add a build${pascal} branch / case "${targetId}" in createVillageMeshLayer's exhaustive BuildingKind switch.`,
        `Pass the layer's shared VillageMaterialKit, includeBase:false, lifecycle state, wear and season; keep silhouette height tier (${spec.heightGuidance}) and per-building seeded tilt.`,
        "Mark the built result as self-batched (like the live registry builders) so mergeOwned/mergeStaticGroup is not applied twice.",
      ],
      `case "${targetId}"`
    );
    add(
      "apps/web/src/village-engine/seasonVisuals.ts",
      "edit",
      [
        `Add "${targetId}" to ENGINE_BUILDING_KIND (Record<EngineBuildingKind, CoreBuildingKind | null>) with the closest core building mapping or null.`,
      ],
      "ENGINE_BUILDING_KIND"
    );
    add(
      "apps/web/src/village-engine/scene.ts",
      "edit",
      [
        `Add "${targetId}" to BUILDING_ROUTINE_WEIGHTS (Record<BuildingKind, number>) and include it in doorway/visit behavior where appropriate.`,
      ],
      "BUILDING_ROUTINE_WEIGHTS"
    );
    add(
      "apps/web/src/village-engine/scene.ts",
      "edit",
      [
        `Add case "${targetId}" to influenceForPlacement so placing the building maps to the intended PlayerInfluenceKind (wall/garden/lantern/none).`,
      ],
      "influenceForPlacement"
    );
    add(
      "apps/web/src/village-engine/scene.ts",
      "edit",
      [
        `Add "${targetId}" to BUILDING_TITLES (Record<BuildingKind, string>) for hover/readout labels.`,
      ],
      "BUILDING_TITLES"
    );
  } else {
    add(
      "apps/web/src/village-engine/buildings.ts",
      "edit",
      [
        `Replace/upgrade the existing "${targetId}" case (build${pascal}) to use the hero builder with the layer's shared kit, includeBase:false, lifecycle state, wear and season.`,
        `Keep outer seeded tilt, height hierarchy, batching and disposal; preserve all other building kinds unchanged.`,
        targetId === "chapel"
          ? "Keep chapel's bell gable/bell tower legible above neighboring roofs and preserve its distinction from tower windmill/lighthouse."
          : `Keep the ${titleCase(targetId)} silhouette recognizable and within its height tier.`,
      ],
      `build${pascal}`
    );
  }

  // Wire lifecycle/wear/season in either path.
  if (!isExisting || !createModule) {
    add(
      "apps/web/src/village-engine/stateParts.ts",
      "verify",
      [
        "Use existing addBlueprintStakes/addScaffolding/addRubbleAndOvergrowth/addWearDressing/createFireOverlay helpers for all five lifecycle states; do not duplicate model geometry.",
      ]
    );
  }

  add(
    "packages/core/src/village/sim/simulation.ts",
    "verify",
    [
      detected.classification === "new-building"
        ? "Keep simulation outcomes in the @blocks/core village simulation. If village rules can raise the new kind, add deterministic rule/tests and a registry definition; otherwise resolve it from player heights and leave the village simulation unchanged."
        : targetId === "chapel"
          ? "Preserve village simulation outcomes and registry-derived civic building roles; keep the chapel definition shared unless the request explicitly changes the simulation."
          : "Preserve existing village simulation outcomes and season presentation mapping; renderer-only building work should not duplicate rules in the renderer.",
    ],
    "VillageSimState"
  );

  add(
    "apps/web/src/village-engine/buildingRegistry.ts",
    "verify",
    [
      targetId === "chapel"
        ? "Keep the chapel registry role and lifecycle/attachment metadata intact (threshold 0.45, wear and season mapping drive the upgraded hero chapel); village simulation resolves buildings through the registry."
        : detected.classification === "new-building"
          ? `Render "${targetId}" from the registry definition and resolved placement/upgrade tables; village simulation needs no retired simulation alias entry.`
          : `Verify deriveSimTileWear/tileLifecycleState still drive lifecycle and wear for "${targetId}" through the registry.`,
    ],
    "BUILDING_DEFINITIONS"
  );

  add(
    "apps/web/src/village-engine/studio/studioAssets.ts",
    "edit",
    [
      `Studio ids/metadata derive from BUILDING_DEFINITIONS studio entries; register "${targetId}" in buildingRegistry.ts (label "Hero ${pascal}", kind "building", camera framing) rather than duplicating StudioAssetId unions.`,
    ],
    "STUDIO_ASSET_METADATA"
  );

  add(
    "apps/web/src/village-engine/studio/studio.ts",
    "edit",
    [
      `Register STUDIO_ASSETS.${camel} using createHero${pascal}(seed, { includeBase: true, state }), with close-up cameraPos/target framing the ${spec.identifyingFeature.split(";")[0]}.`,
      "Studio exposes Complete/Building/Ruined/Burning plus Day/Dusk; ensure update(elapsed, dt, duskFactor) and dispose() forward correctly.",
    ],
    `STUDIO_ASSETS.${camel}`
  );

  if (targetId === "chapel") {
    add(
      "apps/web/src/village-engine/scene.ts",
      "verify",
      [
        "Keep BUILDING_TITLES.chapel label/readout consistent with product copy; preserve hover/placement preview through resolve.ts and dawn/dusk lighting.",
      ],
      "BUILDING_TITLES"
    );
    add(
      "apps/web/src/village-engine/scene.ts",
      "verify",
      [
        "Preserve chapel routine weights/doorstep visits and civic roles (inn/chapel); no new pathing behavior required unless role changes.",
      ],
      "BUILDING_ROUTINE_WEIGHTS"
    );
  } else if (!isExisting) {
    // already added above for new building; nothing extra
  } else {
    add(
      "apps/web/src/village-engine/scene.ts",
      "verify",
      [`Preserve existing ${targetId} routine weights and doorway behavior.`],
      "BUILDING_ROUTINE_WEIGHTS"
    );
    add(
      "apps/web/src/village-engine/scene.ts",
      "verify",
      [`Preserve existing ${targetId} BUILDING_TITLES label and hover preview behavior.`],
      "BUILDING_TITLES"
    );
  }

  add(
    "apps/web/src/village-engine/fabricRenderer.ts",
    "verify",
    [
      "Check the building/site fabrication switch and apron/foundation dressing for the upgraded footprint; keep live includeBase:false so ground fabric owns apron/cobbles.",
    ]
  );

  add(
    "apps/web/src/village-engine/visualContract.ts",
    "verify",
    [
      "Reuse existing lifecycle/season/wear visual reads; do not add a new sim signal unless the feature introduces a genuinely new continuous/discrete outcome.",
      "If draw calls or a GLB are added, update SIM_VISUAL_SIGNALS costBudget (+ docs/village/VISUAL_READ_CONTRACT.md) and justify it before merging.",
    ],
    "SIM_VISUAL_SIGNALS"
  );

  if (!fileExists(snapshot.root, testRel) || createModule) {
    add(
      testRel,
      "create",
      [
        `Add deterministic validation for ${targetId}: bounds/height tier, identity constants, lifecycle coverage array, and no per-frame allocation path.`,
        "If kit/THREE can run headlessly in the test environment, assert create/dispose idempotence and lifecycle groups; otherwise keep pure contract assertions and rely on authoringMatrix.test.ts for mounted transitions.",
      ]
    );
  } else {
    add(
      testRel,
      "edit",
      [`Extend deterministic coverage for the upgraded ${targetId} builder.`]
    );
  }

  add(
    "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts",
    detected.classification === "new-building" ? "edit" : "verify",
    [
      detected.classification === "new-building"
        ? `Add "${targetId}" to the silhouettes Record<BuildingKind, string> with its distant identifying feature; keep the reachable fixture assertion.`
        : targetId === "chapel"
          ? "Keep the reachable chapel fixture assertion (x:4,z:4) and winter reachability; silhouette entry already names the bell tower/bell gable — update only if the identifying feature wording changes."
          : `Verify the existing "${targetId}" silhouette entry and lifecycle/season/dusk transition checks still pass after the upgrade.`,
    ]
  );

  add(
    fixtureRel,
    fileExists(snapshot.root, fixtureRel) ? "verify" : "create",
    [
      fileExists(snapshot.root, fixtureRel)
        ? "Reuse the committed minimal player-action fixture for headless reachability proof; do not mutate browser storage."
        : `Commit a minimal JSON action fixture under fixtures/village that resolves "${targetId}" from a seed, plus a headless assertion.`,
    ]
  );

  add(
    "docs/village/HERO_CRAFT.md",
    "edit",
    [
      targetId === "chapel"
        ? "Update the Hero Craft rollout checklist for the stone/bell-gable chapel (keep shared church -> chapel civic role noted)."
        : detected.classification === "new-building"
          ? `Add a hero-craft rollout checklist entry for "${targetId}" with its identifying feature and proportion target.`
          : `Keep the existing "${targetId}" hero-craft checklist/craft notes in sync with the implementation.`,
    ]
  );

  const classification = detected.classification;
  const summary = isExisting
    ? `${displayName}: ${detected.reason} ${isEquivalent ? `Treat "${request.subject}" as the existing "${targetId}" path (preserving shared civic roles such as church -> chapel), upgrade it as a hero asset, and wire the same builder into Studio and the live village.` : `Extend the existing "${targetId}" integration in place with the planned hero craft, lifecycle, wear, season and Studio coverage.`} No new duplicate BuildingKind or persistence schema bump is planned.`
    : `${displayName}: new building kind plan. Add a deterministic resolver/fixture, a hero builder module, all exhaustive BuildingKind integration tables, Hero Studio registration, lifecycle/wear/season coverage and validation before wiring into the live village.`;

  const stateCoverage = stateCoverageBuilding(isExisting, targetId);
  const layerCoverage = buildingLayerCoverage(targetId);

  const exclusions: Exclusion[] = [
    {
      topic: "No duplicate building kind for church -> chapel",
      reason: isEquivalent
        ? `"${request.subject}" maps to existing "${targetId}", which also serves the shared chapel civic role; preserve that civic role and avoid a duplicate BuildingKind unless a distinct role is explicitly requested.`
        : "No duplicate resolver/BuildingKind variants beyond the requested target.",
    },
    {
      topic: "Blueprint is a Studio preview",
      reason:
        "The live player reaches construction, completion, burning and ruins through tools/sim; blueprint stays in Hero Studio and is excluded from required live reachability.",
    },
    {
      topic: "Persistence schema remains village v2",
      reason:
        "Buildings resolve from heights/terrain; do not add saved fields or change the village v2 save schema without updating save.ts, storage.ts, tests and CONTRACT.md.",
    },
    {
      topic: "No shared-room or archived storybook routes",
      reason:
        "`/village` is the single local sandbox; do not recreate archived components/routes or retired Cloudflare village commands.",
    },
    {
      topic: "No baked style into the neutral asset",
      reason:
        "Keep season/settlement/wear identity in shared sockets/shaders/overlays so one kit serves every state and season; fire/scorch/overgrowth remain independent.",
    },
  ];

  const commands = baseValidationCommands(snapshot);
  if (snapshot.packageScripts["village:loop"]) {
    commands.push("npm run village:loop");
  }
  if (fileExists(snapshot.root, "fixtures/village/actions-seed-42.json")) {
    commands.push(
      "npm run village -- apply --seed 42 --file fixtures/village/actions-seed-42.json --out .village-proof/actions-seed-42.json --json"
    );
    commands.push(
      `npm run village -- step --seed 42 --seconds 49 --out .village-proof/${targetId}-winter.json --json`
    );
  }
  if (snapshot.packageScripts["village:perf"]) {
    commands.push("npm run village:perf");
  }

  const checks: ValidationCheck[] = [
    validationCheck(
      "check-village",
      "command",
      true,
      { command: "npm run check:village" },
      "Fast targeted village build, core village tests, web typecheck and village-engine/asset tests."
    ),
    validationCheck(
      "check",
      "command",
      true,
      { command: "npm run check" },
      "Full hermetic typecheck + lint + unit tests across workspaces."
    ),
    validationCheck(
      "headless-inspect",
      "command",
      true,
      { command: "npm run village -- inspect --seed 42 --json" },
      "Headless village proof without a canvas; verifies resolved buildings and sim state."
    ),
    validationCheck(
      "resolver-fixture",
      "command",
      true,
      {
        command:
          "npm run village -- apply --seed 42 --file fixtures/village/actions-seed-42.json --out .village-proof/actions-seed-42.json --json",
      },
      `Prove "${targetId}" is reachable through committed player actions at a known coordinate.`
    ),
    validationCheck(
      "studio-complete-day",
      "url",
      true,
      { url: `http://localhost:3000/village?studio=${targetId}&state=complete` },
      "Inspect the close-up silhouette, proportions, palette and ink weight in Hero Studio."
    ),
    validationCheck(
      "studio-states-dusk",
      "url",
      false,
      { url: `http://localhost:3000/village?studio=${targetId}&dusk=1&state=burning` },
      "Compare Day/Dusk and lifecycle states (building, ruined, burning) for overlay exclusivity and warm-window/fire distinction."
    ),
    validationCheck(
      "live-village",
      "manual",
      true,
      {},
      "Open /village at phone 390x844 and desktop, reach the building via player actions, and verify construction, completion, fire, ruins, recovery, fog and all seasons in the live scene (not Studio-only)."
    ),
  ];
  if (snapshot.packageScripts["village:perf"]) {
    checks.push(
      validationCheck(
        "perf",
        "command",
        false,
        { command: "npm run village:perf" },
        "Measure frame cost and draw calls; investigate any regression beyond the documented budget."
      )
    );
  }

  const scaffoldFiles = buildScaffoldFiles({
    request,
    planTargetId: targetId,
    displayName,
    classification,
    moduleRel,
    createModule,
    testRel,
    fixtureRel,
  });

  const nextSteps = [
    isEquivalent
      ? `Implement "${request.subject}" through the existing "${targetId}" path; preserve shared role mapping.`
      : `Implement ${displayName} in ${moduleRel}.`,
    `Wire the builder into ${isExisting ? "buildings.ts" : "resolve.ts, buildings.ts and all exhaustive BuildingKind tables"}; keep Hero Studio and live village on the same builder.`,
    "Run the validation commands, inspect /village at phone + desktop across lifecycle states/seasons/Day-Dusk, and report any skipped checks.",
    "A plan or scaffold alone is unfinished work: finish the live integration and proof before reporting completion.",
  ];

  const plan: AuthoringPlan = {
    version: 1,
    generator: "village:author",
    request: {
      kind: "building",
      subject: request.subject,
      displayName,
      styleModifier: request.styleModifier,
      seed: request.seed,
    },
    classification,
    target: {
      kind: "building",
      id: targetId,
      requestedId: request.subject,
      existing: isExisting,
      exact: exactExistingTarget,
      integrationStrategy: isExisting ? "extend-existing" : "create-new",
      reason: detected.reason,
    },
    summary,
    artisticDecisions: decisions,
    existingContent: makeExistingReport(
      snapshot,
      detected,
      styleDetected,
      request.styleModifier
    ),
    integration,
    integrationFiles: integration.map((item) => item.file),
    stateCoverage,
    layerCoverage,
    exclusions,
    validation: {
      commands,
      checks,
      notes: [
        "Hermetic tests do not compare golden PNGs; use Studio/live captures for visual craft critique.",
        "If adding a GLB, register it in manifest.json (node scripts/village-asset-manifest.mjs) and assign a category/budget in apps/web/src/test/villageAssetBudget.test.ts.",
      ],
    },
    validationCommands: commands,
    scaffold: {
      requested: false,
      directory: null,
      strategy: "none",
      files: [],
      written: [],
      skipped: [],
    },
    nextSteps,
  };

  return { plan, scaffoldFiles };
}

// ---------------------------------------------------------------------------
// Style plans
// ---------------------------------------------------------------------------

const WINTER_STYLE_DECISIONS: ArtisticDecision[] = [
  {
    id: "existing-style",
    title: "Existing winter: extend in place, do not create a new style",
    guidance:
      'Winter already exists as `VillageSeason` and `VillageSeason` ("bloom" | "high_water" | "winter") with seasonal blending, dressing, lighting, HUD and tests. Extend/tune the existing winter entries and layers; do not add a duplicate winter enum value, style registry or simulation calendar change unless explicitly requested. Existing style IDs: bloom, high_water, winter.',
  },
  {
    id: "identity",
    title: "Identity: frost on exposed edges + sparse stems; preserve warm windows",
    guidance:
      "Distant read: cool frost-sage ground/water, frosted roof/wall edges and sparse bare stems. Close detail: rime on exposed edges, reduced blossoms/reeds and warm lit windows glowing against cool snow-paper light, while land-history desire trails, settlement structures and carried goods remain readable. Keep high_water separately damp/blue.",
  },
  {
    id: "palette",
    title: "Existing winter palette and blend constants",
    guidance:
      "Current contract in seasonVisuals.ts: terrain tint #dfeae7; water #8aadc0 with opacity -0.025 and flow ×0.78; sway ×0.62; wind ×1.2; flower density 0; reed density 0.4; frost density 1; overgrowth bias 0.03. scene.ts winter atmosphere: bg #eef3f8, sun #dfeaf8, hemi sky #e3ecf7, fog 30/74, wetness 0.9. Tune conservatively; keep grass/frost luminous and never bleach to flat cream or multiply-dark slate.",
  },
  {
    id: "preserve-reads",
    title: "Preserve simulation, settlement and traffic reads",
    guidance:
      "Frost on exposed edges and sparse stems must not erase land-history desire trails, settlement structures, warm windows or atmospheric fog legibility. Warm window glow must stay distinguishable from fire; effects/particles stop when their cause ends. Keep every season transition smooth and normalized (bloom + high_water + winter weights sum to 1).",
  },
  {
    id: "performance",
    title: "Retint existing pools; zero new per-building textures",
    guidance:
      "Extend existing seasonal batch pools (season-winter-dressing, ≤ 3 merged seasonal groups per material), shared kit materials, uniforms and atmosphere/scene color lerps in place. Target 0 extra draw calls, 0 geometry rebuilds for continuous season weight and 0 per-frame allocations. Preserve idempotent dispose on every subsystem and update SIM_VISUAL_SIGNALS costBudget only if a draw/texture/GLB is added.",
  },
];

function planStyle(
  request: ParsedAuthorRequest,
  snapshot: RepoSnapshot,
  detected: ReturnType<typeof detectTarget>,
  styleDetected: ReturnType<typeof detectStyle>
): BuiltPlan {
  const targetId = detected.targetId;
  const displayName = titleCase(request.subject);
  const isWinter = targetId === "winter";
  const isExisting = detected.existing;
  const slug = camelCase(targetId);
  const styleModuleRel = `apps/web/src/village-engine/${slug}Style.ts`;
  const testRel = isExisting
    ? `apps/web/src/village-engine/__tests__/${targetId}Authoring.test.ts`
    : `apps/web/src/village-engine/__tests__/${slug}Style.test.ts`;

  const decisions: ArtisticDecision[] = isExisting
    ? isWinter
      ? WINTER_STYLE_DECISIONS
      : [
          {
            id: "existing-style",
            title: `Existing style: ${targetId}`,
            guidance: `"${request.subject}" maps to existing seasonal style "${targetId}". Extend it in place across the existing seasons/layers; do not add a duplicate style id or change the simulation calendar.`,
          },
          {
            id: "identity",
            title: "Identity and preservation",
            guidance:
              "Keep a distant identifying read plus a close simulation-tied detail; preserve land-history desire trails, settlement structures, warm windows vs fire, fog legibility and lifecycle exclusivity.",
          },
          {
            id: "performance",
            title: "Existing layer budgets",
            guidance:
              "Retint existing pools/batches in place with shared kit materials; target 0 extra draws, ≤ 3 merged seasonal groups per material, 0 per-frame allocations, idempotent dispose.",
          },
        ]
    : [
        {
          id: "new-style",
          title: `New style: ${request.subject} (not an existing season/style)`,
          guidance: `No existing style/season id "${request.subject}" was detected. Register a new cross-cutting style contract instead of overloading an existing VillageSeason; preserve the existing bloom/high_water/winter calendar and simulation outcomes unchanged unless the request explicitly changes them.`,
        },
        {
          id: "identity",
          title: "Identity: distant read + close simulation detail",
          guidance: `${displayName} needs one legible distant visual cue at village zoom and one close detail tied to existing sim/presentation reads, while remaining distinguishable from bloom, high_water and winter.`,
        },
        {
          id: "palette",
          title: "Luminous shared palette and ink",
          guidance: `${PALETTE_DECISION} Add style tokens by deriving from existing palette pairs rather than mutating shared base pairs used by other styles; keep watercolor paper/ink legibility.`,
        },
        {
          id: "preserve-reads",
          title: "Preserve settlement, traffic, visibility and lighting",
          guidance:
            "Style must not hide land-history desire trails, settlement structures, fog legibility or lifecycle overlays; warm windows stay distinguishable from fire; effects stop when their cause ends; Day and Dusk both read.",
        },
        {
          id: "performance",
          title: "Living-paint/uniform-first budget",
          guidance:
            "Default to a shader/uniform/vertex-color read in existing materials (0 extra draws, 0 geometry rebuilds, 0 per-frame allocations). If a new pass/draw/texture/GLB is unavoidable, register the signal and cost budget in visualContract.ts and VISUAL_READ_CONTRACT.md first and justify it.",
        },
      ];

  const integration: IntegrationStep[] = [];
  let order = 1;
  const add = (
    file: string,
    action: IntegrationStep["action"],
    changes: string[],
    symbol: string | null = null
  ): void => {
    integration.push(step(snapshot, order, file, action, changes, symbol));
    order += 1;
  };

  if (isWinter) {
    add(
      "apps/web/src/village-engine/seasonVisuals.ts",
      "edit",
      [
        "Tune only the existing winter entries (SEASON_TERRAIN_TINT, SEASON_WATER_TINT/OPACITY_OFFSET/FLOW_SPEED, SWAY/WIND_SCALE, FLOWER/REED/FROST_DENSITY, OVERGROWTH_BIAS).",
        "Keep VillageSeason unchanged (`bloom | high_water | winter`), keep bloom neutral and high_water distinct, preserve stepSeasonBlend normalization and seasonValue lookups.",
        "Keep winter water tint/opacity and seasonal dressing readable enough that settlement structures and land-history trails survive winter thinning.",
      ],
      "SEASON_*"
    );
    add(
      "apps/web/src/village-engine/buildingRegistry.ts",
      "verify",
      [
        `Preserve BUILDING_ENVIRONMENT_STYLES.winter (${BUILDING_ENVIRONMENT_STYLES.winter.dressingRoot}/${BUILDING_ENVIRONMENT_STYLES.winter.dressingNodes.join(",")}, frost ${BUILDING_ENVIRONMENT_STYLES.winter.tokens.frostDensity}, terrain ${BUILDING_ENVIRONMENT_STYLES.winter.tokens.terrainTint}) shared by building composition and authoring.`,
      ],
      "BUILDING_ENVIRONMENT_STYLES"
    );
    add(
      "apps/web/src/village-engine/buildings.ts",
      "edit",
      [
        "Refine existing winter seasonal dressing (season-winter-dressing root/batched frost drifts and bare twigs) for frost on exposed edges and sparse stems; do not add per-tile meshes or new textures.",
        "Keep season batch counts within budget (≤ 3 merged seasonal groups per material) and dynamic roots userData.dynamic=true where needed; retint/update transforms in place.",
        "Keep addWearDressing blossom suppression and warm windowGlass/dusk behavior; preserve land-history desire trails, settlement structures and lifecycle exclusivity.",
      ],
      "createVillageMeshLayer"
    );
    add(
      "apps/web/src/village-engine/scene.ts",
      "edit",
      [
        "Tune existing WINTER_BG/WINTER_SUN/WINTER_HEMI_SKY/WINTER_FOG_NEAR/WINTER_FOG_FAR/WINTER_WETNESS constants and setSeasonTarget if needed; preserve smooth season blend, dusk transition and warm-window/fire distinction.",
        "No per-frame allocations in the render/update loop; every layer remains disposed on unmount.",
      ],
      "setSeasonTarget"
    );
    add(
      "apps/web/src/village-engine/atmosphere.ts",
      "edit",
      [
        "Keep winter wind/sway scaling and ambient effects legible; stop/fade winter-inappropriate effects (blossom/firefly motion) when their cause ends; reuse scratch vectors/colors.",
      ],
      "SEASON_WIND_SCALE"
    );
    add(
      "apps/web/src/village-engine/buildingRegistry.ts",
      "verify",
      [
        "Preserve winterDry/overgrowth bias and sim-driven lifecycle/wear mapping; winter must not alter lifecycle state or imply active fire.",
      ],
      "deriveSimTileWear"
    );
    add(
      "apps/web/src/village-engine/scene.ts",
      "verify",
      [
        "Preserve winter terrain/water tint and atmospheric fog legibility so settlement structures and trails remain readable without revealing hidden state.",
      ]
    );
    add(
      "apps/web/src/village-engine/seasonVisuals.ts",
      "verify",
      [
        "Preserve winter road tint/opacity so trodden lanes still read under frost; retint existing pooled plane/texture in place.",
      ]
    );
    add(
      "apps/web/src/village-engine/seasonVisuals.ts",
      "verify",
      [
        "Keep high_water separate from winter: flooded low banks, dry rises/doorsteps and damp crossing sheen are not winter states.",
      ]
    );
    add(
      "apps/web/src/village-engine/paint.ts",
      "verify",
      [
        "If winter tuning touches wash/frost shader uniforms, reuse existing uniforms/materials (living-paint, 0 extra draws, 0 per-frame allocations) and keep paper/ink legibility; otherwise leave unchanged.",
      ],
      "washUniforms"
    );
    add(
      "apps/web/src/village-engine/visualContract.ts",
      "verify",
      [
        "Keep `season` signal status/costBudget accurate (currently live, 0 extra draws, ≤ 3 merged seasonal groups per material). Register any new continuous read through computeLivingPaintParams first and mirror VISUAL_READ_CONTRACT.md.",
      ],
      "SIM_VISUAL_SIGNALS"
    );
    add(
      "docs/village/VISUAL_READ_CONTRACT.md",
      "verify",
      [
        "Keep the `season` row and authoring matrix notes in lockstep with visualContract.ts; record any new cost budget or exclusion before adding draws/textures/GLBs.",
      ]
    );
    add(
      "apps/web/src/village-engine/VillageSandbox.tsx",
      "verify",
      [
        "Preserve Winter HUD label/color (`winter: \"Winter\"`, #8aa4c8) and season readout; do not change simulation pacing/calendar from a visual style request.",
      ]
    );
    add(
      "packages/core/src/village/sim/simulation.ts",
      "verify",
      [
        "Preserve village simulation pacing and rules (the headless seed 42 step check remains available); visual winter styling must not alter simulation outcomes. If gameplay changes are explicitly requested, implement them in @blocks/core village modules with tests.",
      ],
      "stepVillageSim"
    );
    add(
      "apps/web/src/village-engine/__tests__/seasonVisuals.test.ts",
      "edit",
      [
        "Extend winter palette/opacity/flow assertions and season blend invariants (every season transitions to/from every other, weights sum to 1, bloom stays neutral, high_water remains distinct).",
      ]
    );
    add(
      "apps/web/src/village-engine/__tests__/liveBuildingStates.test.ts",
      "edit",
      [
        "Cover winter lifecycle transitions/dusk for every building kind; assert overlays remain exclusive and silhouettes restore.",
      ]
    );
    add(
      "apps/web/src/village-engine/__tests__/liveBuildingStates.test.ts",
      "edit",
      [
        "Preserve winter overgrowth/blossom suppression expectations and lifecycle threshold behavior.",
      ]
    );
    add(
      "apps/web/src/village-engine/__tests__/winterAuthoring.test.ts",
      "edit",
      [
        "Keep winter road-wear tint/opacity coverage linked to traffic preservation.",
      ]
    );
    add(
      "apps/web/src/village-engine/__tests__/liveBuildingStates.test.ts",
      "edit",
      [
        "Keep winter water tint/opacity coverage linked to trail/fog preservation.",
      ]
    );
    add(
      "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts",
      "verify",
      [
        "Keep reachable winter proof (seed 42, apply chapel fixture, step 49s) and mounted lifecycle/season/dusk matrix assertions.",
      ]
    );
    add(
      testRel,
      fileExists(snapshot.root, testRel) ? "edit" : "create",
      [
        "Add lightweight winter authoring coverage: existing season enum preserved, blending normalization, no extra season ids, readable terrain/water tint and dressing ordering.",
      ]
    );
  } else if (isExisting) {
    add(
      "apps/web/src/village-engine/seasonVisuals.ts",
      "edit",
      [
        `Tune only existing "${targetId}" entries; keep VillageSeason enum, normalization and other season entries intact.`,
      ],
      "SEASON_*"
    );
    add(
      "apps/web/src/village-engine/buildings.ts",
      "edit",
      [
        `Extend existing "${targetId}" retint/dressing pools in place; preserve settlement structures, land-history desire trails, fog legibility, warm windows and lifecycle exclusivity.`,
      ]
    );
    add(
      "apps/web/src/village-engine/scene.ts",
      "edit",
      [
        `Adjust existing "${targetId}" atmosphere/lighting targets without changing simulation calendar or per-frame allocation behavior.`,
      ]
    );
    add(
      "apps/web/src/village-engine/__tests__/seasonVisuals.test.ts",
      "edit",
      [`Extend assertions for existing "${targetId}" and blend invariants.`]
    );
    add(
      testRel,
      fileExists(snapshot.root, testRel) ? "edit" : "create",
      [`Add lightweight authoring assertions for existing style "${targetId}".`]
    );
  } else {
    add(
      styleModuleRel,
      "create",
      [
        `Export a pure style contract for "${targetId}" (style id, palette tokens derived from existing palette pairs, layer/read metadata, cost budget, and seasonal compatibility flags).`,
        "No Three.js/DOM imports in this pure contract; renderer consumes it through shared kit/uniforms.",
      ],
      `VILLAGE_${targetId.toUpperCase().replace(/-/g, "_")}_STYLE`
    );
    add(
      "apps/web/src/village-engine/visualContract.ts",
      "edit",
      [
        `Register the new style/read in SIM_VISUAL_SIGNALS (or extend an existing signal) with layer, status and costBudget before adding any GLB/shader/rebuild path.`,
        "If the style is continuous, add clamped smooth inputs to LivingPaintInput/Params + computeLivingPaintParams; never rebuild geometry for continuous values.",
      ],
      "SIM_VISUAL_SIGNALS"
    );
    add(
      "docs/village/VISUAL_READ_CONTRACT.md",
      "edit",
      [
        "Mirror the signal row and authoring matrix notes; document how the style preserves settlement/trail/fog/warm-window/lifecycle semantics and its exact cost budget.",
      ]
    );
    add(
      "apps/web/src/village-engine/palette.ts",
      "edit",
      [
        `Add derived pigment pairs/tokens for "${targetId}" without mutating existing base pairs used by bloom/high_water/winter.`,
      ],
      "PAINTED_PALETTE"
    );
    add(
      "apps/web/src/village-engine/kit.ts",
      "edit",
      [
        "Expose any style material variants once per scene through VillageMaterialKit (never per-building/per-frame textures or materials); dispose all owned resources.",
      ],
      "VillageMaterialKit"
    );
    add(
      "apps/web/src/village-engine/paint.ts",
      "edit",
      [
        "Prefer shared wash/uniform/vertex-color parameters for the style; update uniforms in place with 0 per-frame allocations.",
      ],
      "washUniforms"
    );
    add(
      "apps/web/src/village-engine/postprocess.ts",
      "verify",
      [
        "Only alter the screen-space watercolor pass if the style truly needs it; respect mobile cost and dispose/post stack contracts. Prefer no new pass.",
      ]
    );
    add(
      "apps/web/src/village-engine/scene.ts",
      "edit",
      [
        `Add style selection/blending separate from village simulation seasons (unless explicitly seasonal), preserve Day/Dusk, dispose style resources on unmount, and keep HUD/status cadence at 250 ms.`,
      ]
    );
    add(
      "apps/web/src/village-engine/buildings.ts",
      "edit",
      [
        `Opt into shared style retint/sockets for "${targetId}" without baking fixed color/season identity into the geometry; keep lifecycle overlays, fog and warm windows readable.`,
      ]
    );
    add(
      "apps/web/src/village-engine/seasonVisuals.ts",
      "verify",
      [
        "Preserve existing bloom/high_water/winter enum/constants/transitions; only add seasonal coupling if the request explicitly defines a seasonal style.",
      ],
      "VillageSeason"
    );
    add(
      "apps/web/src/village-engine/VillageSandbox.tsx",
      "edit",
      [
        `Expose the style through the existing HUD/query/studio surface only if the player selects it; keep React updates at HUD cadence and document capture params if added (studioParams.ts).`,
      ]
    );
    add(
      "packages/core/src/village/sim/simulation.ts",
      "verify",
      [
        "Style presentation stays in apps/web/src/village-engine; keep village simulation outcomes unchanged unless explicitly requested.",
      ],
      "stepVillageSim"
    );
    add(
      "apps/web/src/village-engine/__tests__/visualContract.test.ts",
      "edit",
      [
        "Add clamping/monotonicity/read-contract tests for any new Living Paint parameters; assert style signal metadata matches docs.",
      ]
    );
    add(
      "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts",
      "edit",
      [
        "If style is seasonal/global, extend matrix checks to assert style preserves lifecycle overlays, fog/warm-window distinctions and restore behavior.",
      ]
    );
    add(
      testRel,
      fileExists(snapshot.root, testRel) ? "edit" : "create",
      [
        `Add pure deterministic tests for the "${targetId}" style contract, tokens, fallback behavior and cost budget.`,
      ]
    );
  }

  const stateCoverage = isExisting
    ? stateCoverageStyle(targetId)
    : [
        ...stateCoverageGeneric(targetId),
        {
          id: "state/style-preservation",
          category: "style",
          status: "preserve" as const,
          requirement:
            "Existing bloom/high_water/winter seasons and transitions remain intact and every season still blends from/to every other; new style defaults do not override explicit seasons.",
          files: [
            "apps/web/src/village-engine/seasonVisuals.ts",
            "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts",
          ],
          notes: "Preserve simulation calendar and village simulation outcomes.",
        },
      ];
  const layerCoverage = isExisting
    ? styleLayerCoverage(targetId)
    : genericLayerCoverage(targetId);

  const exclusions: Exclusion[] = isExisting
    ? [
        {
          topic: "No new style or duplicate season id",
          reason: `"${targetId}" already exists as a VillageSeason/VillageSeason and across scene/buildings/HUD/tests. Extending it must not add a duplicate id or rename the enum.`,
        },
        {
          topic: "Simulation calendar remains unchanged",
          reason:
            "A visual style request preserves bloom -> high_water -> winter timing and village simulation outcomes; gameplay changes belong in @blocks/core with tests.",
        },
        {
          topic: "High water and lifecycle are separate from winter",
          reason:
            "High-water flooding/dry-rise rules and lifecycle states stay independent; winter styling must not mask or imitate them.",
        },
        {
          topic: "Blueprint is a Studio preview",
          reason:
            "Live reachability covers construction, completion, fire, ruins and recovery; blueprint stays in Hero Studio.",
        },
        {
          topic: "No persistence schema bump",
          reason:
            "Season presentation derives from village simulation state; the village v2 save (blocks.village.v2) and its embedded place snapshot remain unchanged.",
        },
        {
          topic: "No shared-room/archived storybook routes",
          reason:
            "`/village` is the single local sandbox; keep simulation outcomes in @blocks/core and rendering/input/disposal in village-engine.",
        },
      ]
    : [
        {
          topic: "New style is not an overloaded season",
          reason:
            'Existing VillageSeason values ("bloom" | "high_water" | "winter") and village simulation calendar stay intact; register a separate style contract unless a seasonal addition is explicitly requested.',
        },
        {
          topic: "High water and lifecycle remain independent",
          reason:
            "Existing ground/lifecycle layers and dry-rise rules are preserved; style must not hide settlement structures, land-history trails, fog legibility or fire/window distinctions.",
        },
        {
          topic: "Blueprint is a Studio preview",
          reason:
            "Live reachability covers construction, completion, fire, ruins and recovery; blueprint stays in Hero Studio.",
        },
        {
          topic: "No persistence schema bump",
          reason:
            "Visual style tokens do not add saved world fields; the village v2 save remains unchanged.",
        },
        {
          topic: "No shared-room/archived storybook routes",
          reason:
            "`/village` is the single local sandbox; no archived routes or retired village commands.",
        },
      ];

  const commands = baseValidationCommands(snapshot);
  if (snapshot.packageScripts["village:loop"]) {
    commands.push("npm run village:loop");
  }
  commands.push(
    "npm run village -- apply --seed 42 --file fixtures/village/actions-seed-42.json --json"
  );
  commands.push(
    "npm run village -- step --seed 42 --seconds 49 --json"
  );
  if (snapshot.packageScripts["village:perf"]) {
    commands.push("npm run village:perf");
  }

  const checks: ValidationCheck[] = [
    validationCheck(
      "check-village",
      "command",
      true,
      { command: "npm run check:village" },
      "Fast targeted village build, core village tests, web typecheck and village-engine/asset tests."
    ),
    validationCheck(
      "check",
      "command",
      true,
      { command: "npm run check" },
      "Full hermetic typecheck + lint + unit tests across workspaces."
    ),
    validationCheck(
      "headless-season-reach",
      "command",
      true,
      { command: "npm run village -- step --seed 42 --seconds 49 --json" },
      isExisting
        ? "Prove the village simulation advances headlessly (seed 42, 49 seconds) without browser storage."
        : "Use the existing season clock as the reachability baseline and verify the new style does not alter calendar/outcomes."
    ),
    validationCheck(
      "headless-fixture",
      "command",
      true,
      {
        command:
          "npm run village -- apply --seed 42 --file fixtures/village/actions-seed-42.json --json",
      },
      "Apply minimal player actions headlessly to prove a chapel placement fixture remains valid alongside style work."
    ),
    validationCheck(
      "studio-cottage-day",
      "url",
      true,
      { url: "http://localhost:3000/village?studio=cottage&state=complete" },
      "Review the shared material palette and asset silhouette in Hero Studio; winter is a live-village/season proof, not only a Studio preview."
    ),
    validationCheck(
      "live-village-winter",
      "manual",
      true,
      {},
      "Open /village at phone 390x844 and desktop, advance the village and switch to Winter styling, verify frost on exposed edges/sparse stems while preserving settlement structures, land-history trails, warm windows and distinct high-water/fog/lifecycle behavior."
    ),
    validationCheck(
      "live-lifecycle-matrix",
      "manual",
      true,
      {},
      "For buildings in every season, check building, complete, burning, ruined and recovery states plus Day/Dusk; confirm overlays are exclusive and silhouettes restore."
    ),
  ];
  if (snapshot.packageScripts["village:perf"]) {
    checks.push(
      validationCheck(
        "perf",
        "command",
        false,
        { command: "npm run village:perf" },
        "Measure frame cost/draw calls and report any regression beyond the seasonal budget."
      )
    );
  }

  const summary = isExisting
    ? `Existing style "${targetId}": ${detected.reason} Plan extends the existing layers in place across seasonVisuals/buildings/scene/atmosphere/buildingRegistry/ground overlays and tests — distinctly NOT a new style. Preserve the simulation calendar (bloom/high_water/winter), settlement/trail reads, warm windows vs fire, fog legibility and lifecycle exclusivity.`
    : `New style "${request.subject}": ${detected.reason} Plan adds a pure style contract, shared kit/palette/uniform integration, visualContract registration and validation while preserving existing winter/bloom/high_water calendars, settlement/trail/fog reads and lifecycle layers.`;

  const scaffoldFiles = buildScaffoldFiles({
    request,
    planTargetId: targetId,
    displayName,
    classification: detected.classification,
    moduleRel: styleModuleRel,
    createModule: !isExisting,
    testRel,
    fixtureRel: "fixtures/village/cliffside-harbor-seed-42.json",
  });

  const nextSteps = isExisting
    ? [
        `Tune the existing "${targetId}" entries in seasonVisuals.ts and atmosphere/scene/building winter layers; keep the enum/calendar intact.`,
        "Extend the targeted units in seasonVisuals/liveBuildingStates/buildingRegistry/visualContract tests and add the scaffolded authoring assertions.",
        "Prove live Winter styling and village simulation reachability (seed 42 + 49s), then inspect /village at phone/desktop across Day/Dusk and lifecycle states.",
        "A plan or scaffold alone is unfinished work: implement, verify and report measured cost plus any skipped checks.",
      ]
    : [
        `Create the pure "${targetId}" style contract and register its read/cost in visualContract.ts + VISUAL_READ_CONTRACT.md before adding renderer effects.`,
        "Thread the style through shared kit/palette/uniforms and scene blending without changing existing seasons, simulation calendar or lifecycle layers.",
        "Add visualContract/matrix/style tests, run validation commands and inspect /village at phone/desktop across seasons, Day/Dusk and lifecycle states.",
        "A plan or scaffold alone is unfinished work: implement the live integration and proof before reporting completion.",
      ];

  const plan: AuthoringPlan = {
    version: 1,
    generator: "village:author",
    request: {
      kind: "style",
      subject: request.subject,
      displayName,
      styleModifier: null,
      seed: request.seed,
    },
    classification: detected.classification,
    target: {
      kind: "style",
      id: targetId,
      requestedId: request.subject,
      existing: isExisting,
      exact: detected.exact,
      integrationStrategy: isExisting ? "extend-existing" : "create-new",
      reason: detected.reason,
    },
    summary,
    artisticDecisions: decisions,
    existingContent: makeExistingReport(snapshot, detected, styleDetected, request.subject),
    integration,
    integrationFiles: integration.map((item) => item.file),
    stateCoverage,
    layerCoverage,
    exclusions,
    validation: {
      commands,
      checks,
      notes: [
        "Hermetic tests do not compare golden PNGs; use browser/live captures at phone and desktop for visual craft critique.",
        "If adding a GLB or new draw call, update manifest.json + asset budget and SIM_VISUAL_SIGNALS cost budget before merging.",
        "Never present a Studio-only preview as live integration.",
      ],
    },
    validationCommands: commands,
    scaffold: {
      requested: false,
      directory: null,
      strategy: "none",
      files: [],
      written: [],
      skipped: [],
    },
    nextSteps,
  };

  return { plan, scaffoldFiles };
}

// ---------------------------------------------------------------------------
// Critter / prop / layer plans
// ---------------------------------------------------------------------------

function planGeneric(
  request: ParsedAuthorRequest,
  snapshot: RepoSnapshot,
  detected: ReturnType<typeof detectTarget>,
  styleDetected: ReturnType<typeof detectStyle>
): BuiltPlan {
  const targetId = detected.targetId;
  const displayName = titleCase(request.subject);
  const pascal = pascalCase(targetId);
  const slug = camelCase(targetId);
  const isExisting = detected.existing;
  const moduleRel =
    request.kind === "critter"
      ? `apps/web/src/village-engine/hero${pascal}Critter.ts`
      : request.kind === "prop"
        ? `apps/web/src/village-engine/${slug}Prop.ts`
        : `apps/web/src/village-engine/${slug}Layer.ts`;
  const moduleExists = fileExists(snapshot.root, moduleRel);
  const testRel = `apps/web/src/village-engine/__tests__/${slug}Authoring.test.ts`;

  const integration: IntegrationStep[] = [];
  let order = 1;
  const add = (
    file: string,
    action: IntegrationStep["action"],
    changes: string[],
    symbol: string | null = null
  ): void => {
    integration.push(step(snapshot, order, file, action, changes, symbol));
    order += 1;
  };

  if (request.kind === "critter") {
    if (!moduleExists) {
      add(
        moduleRel,
        "create",
        [
          `Export a deterministic critter builder for "${targetId}" using the shared kit and articulated pivot hierarchy; options include includeBase, initialAnim/initialProp/initialAccessory, update(elapsed, dt, duskFactor), setAnim/setProp/setAccessory and dispose.`,
          "Keep per-frame animation allocation-free and reuse the hero critter rig conventions.",
        ]
      );
    }
    add(
      "apps/web/src/village-engine/studio/studioAssets.ts",
      "edit",
      [
        `Add StudioAssetId "${targetId}" (if absent) and metadata { id: "${targetId}", label: "Hero ${pascal}", kind: "critter" }.`,
      ],
      "STUDIO_ASSET_METADATA"
    );
    add(
      "apps/web/src/village-engine/studio/studio.ts",
      "edit",
      [
        `Register STUDIO_ASSETS.${slug} with critter camera framing/target and create() forwarding anim/prop/accessory/update/dispose.`,
      ],
      `STUDIO_ASSETS.${slug}`
    );
    add(
      "apps/web/src/village-engine/critters/critters.ts",
      "edit",
      ["Wire the hero critter/lightweight live variant into the live critter layer without breaking existing species."]
    );
    add(
      "apps/web/src/village-engine/scene.ts",
      "edit",
      ["Map species/personality roles to anim/prop/accessory carries in the live village while keeping simulation outcomes in @blocks/core."]
    );
    add(
      "packages/core/src/village/sim/simulation.ts",
      "verify",
      ["If a new species/personality trait is requested, add deterministic village generation/fields and tests in core; visual-only work keeps core unchanged."]
    );
    add(
      "apps/web/src/village-engine/glbCritter.ts",
      "verify",
      ["If using an authored GLB, follow GLB loading/caching/disposal and live LOD budgets; never add flat billboards."]
    );
    add(
      "apps/web/public/models/village/hero/manifest.json",
      "edit",
      ["If a GLB is added, place it under apps/web/public/models/village/hero and regenerate manifest with `node scripts/village-asset-manifest.mjs`."]
    );
    add(
      "apps/web/src/test/villageAssetBudget.test.ts",
      "edit",
      ["Assign any new GLB to exactly one triangle-budget category and keep it within the mobile byte budget."]
    );
    add(
      "docs/village/HERO_CRAFT.md",
      "edit",
      [`Document the ${displayName} critter rollout/silhouette/prop/animation contract.`]
    );
    add(testRel, fileExists(snapshot.root, testRel) ? "edit" : "create", [
      "Add pure deterministic authoring assertions (animation/prop/accessory enums, lighting/season independence, dispose contract).",
    ]);
  } else if (request.kind === "prop") {
    if (!moduleExists) {
      add(
        moduleRel,
        "create",
        [
          `Export a deterministic prop builder for "${targetId}" consuming the shared kit/sketchGeometry; return { group, update, dispose } with zero per-frame allocations.`,
          "Pair the prop with a place/action in the village rather than placing isolated decoration.",
        ]
      );
    }
    add(
      "apps/web/src/village-engine/kit.ts",
      "edit",
      ["Reuse existing shared materials; add a kit material only if the prop cannot share current washes/ink (never per-prop textures)."],
      "VillageMaterialKit"
    );
    add(
      "apps/web/src/village-engine/buildings.ts",
      "edit",
      ["Mount the prop through static batched building/prop geometry or pooled sockets; keep castShadow intentional and mark animated parts userData.dynamic=true."]
    );
    add(
      "apps/web/src/village-engine/fabricRenderer.ts",
      "verify",
      ["Check ground/apron/dock clutter placement so props sit on the resolved fabric and batch cleanly."]
    );
    add(
      "apps/web/src/village-engine/studio/studioAssets.ts",
      "edit",
      ["Register the prop as an inspectable Studio asset only if it benefits from close-up review (update kind metadata accordingly)."]
    );
    add(
      "apps/web/src/village-engine/visualContract.ts",
      "verify",
      ["If the prop encodes a sim outcome, register/update the signal and cost budget; otherwise it is neutral dressing."],
      "SIM_VISUAL_SIGNALS"
    );
    add(
      "packages/core/src/village/sim/simulation.ts",
      "verify",
      ["Keep simulation outcomes in @blocks/core; props interpret existing state rather than inventing sim rules."]
    );
    add(testRel, fileExists(snapshot.root, testRel) ? "edit" : "create", [
      "Add deterministic bounds/placement/dispose tests and verify batching/draw budget.",
    ]);
  } else {
    // layer
    if (!moduleExists) {
      add(
        moduleRel,
        "create",
        [
          `Export a pooled "${targetId}" visual layer with create/return { group, update, dispose } and any setSeason/setDusk hooks; zero per-frame allocations, fixed pools, idempotent dispose.`,
          "Read sim outcomes from parameters/state rather than duplicating rules already in @blocks/core.",
        ]
      );
    }
    add(
      "apps/web/src/village-engine/visualContract.ts",
      "edit",
      [
        "Register the layer/signal in SIM_VISUAL_SIGNALS with primaryRead, secondaryFlourish, layer, status and costBudget; add continuous params to computeLivingPaintParams if the value is smoothly changing.",
      ],
      "SIM_VISUAL_SIGNALS"
    );
    add(
      "docs/village/VISUAL_READ_CONTRACT.md",
      "edit",
      ["Add/mirror the signal row and authoring-matrix notes; document exclusions and cost budget."]
    );
    add(
      "apps/web/src/village-engine/scene.ts",
      "edit",
      [
        "Instantiate the layer once in mountVillageScene, update in the frame/250ms cadence as appropriate, and dispose in the scene cleanup path.",
      ]
    );
    add(
      "apps/web/src/village-engine/paint.ts",
      "verify",
      ["Prefer shared wash uniforms/vertex colors; no per-frame allocations or new textures per entity."]
    );
    add(
      "packages/core/src/village/sim/simulation.ts",
      "verify",
      ["If the layer communicates a new sim outcome, add deterministic rules/tests in @blocks/core first; renderer only interprets."]
    );
    add(
      "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts",
      "verify",
      ["Extend matrix tests if the layer changes lifecycle/season/dusk visibility or silhouette restoration."]
    );
    add(testRel, fileExists(snapshot.root, testRel) ? "edit" : "create", [
      "Add pooled-budget (no per-frame allocation), lifecycle/visibility and dispose tests.",
    ]);
  }

  const decisions: ArtisticDecision[] = [
    {
      id: "identity",
      title: "Identity and simulation detail",
      guidance: `${displayName}: choose one legible distant read and one close simulation-tied detail; follow watercolor craft (no flat standees/billboards, real 3D relief, luminous palette, $2a1f18 ink).`,
    },
    {
      id: "existing-content",
      title: "Existing content decision",
      guidance: detected.reason,
    },
    {
      id: "palette",
      title: "Luminous shared palette",
      guidance: PALETTE_DECISION,
    },
    {
      id: "performance",
      title: "Runtime and disposal budget",
      guidance:
        "Reuse one VillageMaterialKit/texture set per scene, batch/instance static geometry, mark dynamic subtrees userData.dynamic=true, avoid per-frame allocations, and expose idempotent dispose called by scene.ts.",
    },
    {
      id: "lifecycle",
      title: "Lifecycle, seasons and visibility",
      guidance:
        "Check Day/Dusk, bloom/high_water/winter, wear/fire/scorch/overgrowth implications and fog/settlement reads; blueprint stays a Studio preview and every effect stops when its cause ends.",
    },
  ];
  if (request.styleModifier) {
    decisions.push({
      id: "style-modifier",
      title: `Style modifier: ${request.styleModifier}`,
      guidance: styleDetected.existing
        ? `Existing style "${styleDetected.matchedId}" detected; compose through shared seasonal layers, not a baked duplicate style.`
        : `"${request.styleModifier}" is not an existing style; keep style cross-cutting through visualContract/kit/paint.`,
    });
  }

  const stateCoverage = stateCoverageGeneric(targetId);
  const layerCoverage = genericLayerCoverage(targetId);
  const exclusions: Exclusion[] = [
    {
      topic: "No shared-room/archived storybook routes",
      reason: "`/village` is the single local sandbox; keep work in village-engine/core boundaries.",
    },
    {
      topic: "Persistence schema remains village v2",
      reason: "Do not add saved world fields or change the village v2 save schema without updating save.ts, storage.ts, tests and CONTRACT.md.",
    },
    {
      topic: "No baked style/wear/settlement identity in neutral assets",
      reason: "Keep continuous and seasonal signals in shared sockets/shaders/overlays.",
    },
  ];

  const commands = baseValidationCommands(snapshot);
  if (snapshot.packageScripts["village:loop"]) commands.push("npm run village:loop");
  if (snapshot.packageScripts["village:perf"]) commands.push("npm run village:perf");
  const checks: ValidationCheck[] = [
    validationCheck("check-village", "command", true, { command: "npm run check:village" }, "Targeted village build/tests/typecheck."),
    validationCheck("check", "command", true, { command: "npm run check" }, "Full hermetic typecheck/lint/unit suites."),
    validationCheck("headless-inspect", "command", true, { command: "npm run village -- inspect --seed 42 --json" }, "Headless village proof."),
    validationCheck("live-village", "manual", true, {}, "Open /village at phone 390x844 and desktop and verify Day/Dusk, all seasons and lifecycle/fog behavior in the live scene."),
  ];

  const scaffoldFiles = buildScaffoldFiles({
    request,
    planTargetId: targetId,
    displayName,
    classification: detected.classification,
    moduleRel,
    createModule: !moduleExists,
    testRel,
    fixtureRel: "fixtures/village/cliffside-harbor-seed-42.json",
  });

  const plan: AuthoringPlan = {
    version: 1,
    generator: "village:author",
    request: {
      kind: request.kind,
      subject: request.subject,
      displayName,
      styleModifier: request.styleModifier,
      seed: request.seed,
    },
    classification: detected.classification,
    target: {
      kind: request.kind,
      id: targetId,
      requestedId: request.subject,
      existing: isExisting,
      exact: detected.exact,
      integrationStrategy: isExisting ? "extend-existing" : "create-new",
      reason: detected.reason,
    },
    summary: `${displayName}: ${detected.reason} Plan covers ${moduleRel}, actual live/renderer integration files, lifecycle/wear/season/fog/Dusk coverage, exclusions and validation commands; implement and verify in the live village rather than stopping at this plan.`,
    artisticDecisions: decisions,
    existingContent: makeExistingReport(snapshot, detected, styleDetected, request.styleModifier),
    integration,
    integrationFiles: integration.map((item) => item.file),
    stateCoverage,
    layerCoverage,
    exclusions,
    validation: {
      commands,
      checks,
      notes: [
        "Hermetic tests do not compare golden PNGs; use browser/live captures for visual craft critique.",
        "A plan or scaffold alone is unfinished work: finish the live integration and proof before reporting completion.",
      ],
    },
    validationCommands: commands,
    scaffold: {
      requested: false,
      directory: null,
      strategy: "none",
      files: [],
      written: [],
      skipped: [],
    },
    nextSteps: [
      `Implement ${displayName} in ${moduleRel} and wire it into the live village files listed above.`,
      "Run validation commands and inspect /village at phone and desktop across Day/Dusk, seasons and lifecycle states.",
      "Report implementation, visual proof, measured cost and any skipped checks.",
    ],
  };

  return { plan, scaffoldFiles };
}

// ---------------------------------------------------------------------------
// Scaffold generation
// ---------------------------------------------------------------------------

function renderBuildingModule(options: {
  request: ParsedAuthorRequest;
  targetId: string;
  displayName: string;
  classification: PlanClassification;
  moduleRel: string;
}): string {
  const { request, targetId, displayName, classification, moduleRel } = options;
  const pascal = pascalCase(targetId);
  const upper = pascal.toUpperCase().replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  const spec = buildingSpec(targetId, request.subject);
  const heightMatch = spec.heightGuidance.match(/(\d+(?:\.\d+)?)\s*[–-]\s*(\d+(?:\.\d+)?)/);
  const minHeight = heightMatch ? Number(heightMatch[1]) : 1;
  const maxHeight = heightMatch ? Number(heightMatch[2]) : 2.4;
  const totalHeight = Number(((minHeight + maxHeight) / 2).toFixed(2));
  const safeGuidance = spec.identifyingFeature.replace(/\*\//g, "* /");
  const safeDetail = spec.closeDetail.replace(/\*\//g, "* /");
  const header = [
    "/**",
    ` * Village authoring scaffold: ${displayName}.`,
    ` * Generated deterministically by \`npm run village:author -- ${request.kind} ${request.subject}${request.styleModifier ? ` style ${request.styleModifier}` : ""}\`.`,
    ` * Classification: ${classification}. Copy into ${moduleRel} (or run with --scaffold .) after verifying no conflicts.`,
    " *",
    ` * Distant identity: ${safeGuidance}`,
    ` * Close detail: ${safeDetail}`,
    " *",
    " * Integration remains required: register in studioAssets.ts/studio.ts, wire buildings.ts,",
    " * verify lifecycle/wear/season coverage in authoringMatrix.test.ts, and prove the live scene.",
    " */",
  ].join("\n");

  return `${header}
import * as THREE from "three";

import { mergeStaticGroup } from "./batch";
import type { VillageMaterialKit } from "./kit";
import type { VillageSeason } from "./seasonVisuals";
import {
  createSketchBox,
  createSketchRoof,
} from "./sketchGeometry";
import {
  addBlueprintStakes,
  addRubbleAndOvergrowth,
  addScaffolding,
  addWearDressing,
  createFireOverlay,
  type BuildingLifecycleState,
  type BuildingWear,
  type FireOverlayInstance,
  type StateBounds,
} from "./stateParts";

export const ${upper}_BOUNDS: StateBounds = {
  width: 1.05,
  depth: 1.15,
  groundHeight: 0.12,
  totalHeight: ${totalHeight},
};

export const ${upper}_LIFECYCLE_STATES: readonly BuildingLifecycleState[] = [
  "blueprint",
  "building",
  "complete",
  "burning",
  "ruined",
];

export const ${upper}_SEASONS: readonly VillageSeason[] = [
  "bloom",
  "high_water",
  "winter",
];

export interface Hero${pascal}Options {
  includeBase?: boolean;
  kit: VillageMaterialKit;
  state?: BuildingLifecycleState;
  wear?: BuildingWear;
  season?: VillageSeason;
  roofVariant?: "slate" | "terracotta";
}

export interface Hero${pascal}Instance {
  group: THREE.Group;
  update(elapsed: number, duskFactor: number): void;
  dispose(): void;
}

function addSketchPart(
  parent: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function createHero${pascal}(
  seed = ${request.seed},
  options: Hero${pascal}Options
): Hero${pascal}Instance {
  const state = options.state ?? "complete";
  const kit = options.kit;
  const showBody = state === "complete" || state === "building" || state === "burning";
  const showRoof = state === "complete" || state === "burning";
  const roofMaterial =
    options.roofVariant === "terracotta" ? kit.terracottaRoof : kit.slateRoof;
  const bounds = ${upper}_BOUNDS;
  const root = new THREE.Group();
  root.name = "hero-${targetId}";

  // Foundation remains visible in every lifecycle state, including ruins.
  const foundation = addSketchPart(
    root,
    createSketchBox(0.94, 0.16, 1.02, {
      seed: seed + 1,
      amplitude: 0.006,
      frequency: 4,
      batter: 0.06,
    }),
    kit.stone,
    0,
    0.08,
    0
  );
  foundation.receiveShadow = true;

  if (showBody) {
    const walls = addSketchPart(
      root,
      createSketchBox(0.76, 1.18, 0.86, {
        seed: seed + 3,
        amplitude: 0.007,
        frequency: 4,
      }),
      kit.plaster,
      0,
      0.72,
      0
    );
    walls.name = "hero-${targetId}-body";

    // Close simulation detail: recessed leaded window catching dusk light.
    const windowFrame = addSketchPart(
      root,
      createSketchBox(0.22, 0.34, 0.06, {
        seed: seed + 5,
        amplitude: 0.004,
        frequency: 5,
        lockBottom: false,
      }),
      kit.quoin,
      0,
      0.86,
      0.44
    );
    windowFrame.name = "hero-${targetId}-window-frame";
    const glass = addSketchPart(
      root,
      new THREE.BoxGeometry(0.14, 0.24, 0.03),
      kit.windowGlass,
      0,
      0.86,
      0.475
    );
    glass.name = "hero-${targetId}-window-glass";
    glass.castShadow = false;

    if (showRoof) {
      // Distant identifying feature: pitched roof + raised gable crown above eaves.
      addSketchPart(
        root,
        createSketchRoof(0.94, 0.62, 0.98, {
          seed: seed + 7,
          amplitude: 0.006,
          frequency: 4,
        }),
        roofMaterial,
        0,
        1.54,
        0
      );
      const gable = addSketchPart(
        root,
        createSketchBox(0.24, 0.56, 0.26, {
          seed: seed + 9,
          amplitude: 0.005,
          frequency: 5,
        }),
        kit.stone,
        0,
        1.86,
        -0.08
      );
      gable.name = "hero-${targetId}-gable";
    }
  }

  const wear = options.wear;
  if (
    wear &&
    ((wear.age ?? 0) > 0.08 ||
      (wear.scorch ?? 0) > 0.06 ||
      (wear.overgrowth ?? 0) > 0.06)
  ) {
    addWearDressing(root, kit, bounds, wear, seed + 23, {
      season: options.season,
    });
  }

  if (state === "building") addScaffolding(root, kit, bounds, seed + 11);
  if (state === "ruined") addRubbleAndOvergrowth(root, kit, bounds, seed + 13);
  if (state === "blueprint") addBlueprintStakes(root, kit, bounds, seed + 17);

  let fireOverlay: FireOverlayInstance | null = null;
  if (state === "burning") {
    fireOverlay = createFireOverlay(bounds, seed + 19);
    root.add(fireOverlay.group);
  }

  // Static geometry is batched once; dynamic fire keeps userData.dynamic = true.
  mergeStaticGroup(root);

  let disposed = false;
  const update = (elapsed: number, _duskFactor: number): void => {
    fireOverlay?.update(elapsed);
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    fireOverlay?.dispose();
    fireOverlay = null;
    const geometries = new Set<THREE.BufferGeometry>();
    root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.geometry) geometries.add(mesh.geometry);
    });
    for (const geometry of geometries) geometry.dispose();
    root.clear();
  };

  update(0, 0);
  return { group: root, update, dispose };
}
`;
}

function renderBuildingTest(options: {
  request: ParsedAuthorRequest;
  targetId: string;
  displayName: string;
  moduleRel: string;
}): string {
  const { request, targetId, moduleRel } = options;
  void options.displayName;
  const pascal = pascalCase(targetId);
  const upper = pascal.toUpperCase().replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  const modName =
    moduleRel.split("/").pop()?.replace(/\.ts$/, "") ?? `hero${pascal}`;
  return `import { describe, expect, it } from "vitest";

import {
  ${upper}_BOUNDS,
  ${upper}_LIFECYCLE_STATES,
  ${upper}_SEASONS,
  createHero${pascal},
} from "../${modName}";

describe("${targetId} authoring scaffold", () => {
  it("keeps deterministic bounds within the planned skyline tier", () => {
    expect(${upper}_BOUNDS.totalHeight).toBeGreaterThan(0);
    expect(${upper}_BOUNDS.width).toBeGreaterThan(0);
    expect(${upper}_BOUNDS.depth).toBeGreaterThan(0);
    expect(typeof createHero${pascal}).toBe("function");
  });

  it("covers every lifecycle state and season", () => {
    expect(${upper}_LIFECYCLE_STATES).toEqual([
      "blueprint",
      "building",
      "complete",
      "burning",
      "ruined",
    ]);
    expect(${upper}_SEASONS).toEqual(["bloom", "high_water", "winter"]);
  });

  it("is wired into the live integration file after copying", () => {
    // TODO after implementing: replace with folder/buildings.ts assertions or keep as note.
    expect("${request.subject}").toBe("${request.subject}");
  });
});
`;
}

function renderWinterAuthoringTest(): string {
  return `import { describe, expect, it } from "vitest";

import {
  SEASON_FLOWER_DENSITY,
  SEASON_FROST_DENSITY,
  SEASON_REED_DENSITY,
  SEASON_TERRAIN_TINT,
  SEASON_WATER_FLOW_SPEED,
  createSeasonBlend,
  isVillageSeason,
  seasonValue,
  stepSeasonBlend,
} from "../seasonVisuals";

describe("winter authoring (existing style)", () => {
  it("extends the existing VillageSeason enum without adding a duplicate id", () => {
    expect(isVillageSeason("winter")).toBe(true);
    expect(isVillageSeason("bloom")).toBe(true);
    expect(isVillageSeason("high_water")).toBe(true);
    expect(isVillageSeason("wintertime")).toBe(false);
  });

  it("keeps winter distinct while preserving settlement and trail reads", () => {
    expect(SEASON_TERRAIN_TINT.winter).not.toBe(SEASON_TERRAIN_TINT.bloom);
    expect(SEASON_WATER_FLOW_SPEED.winter).toBeLessThan(1);
    expect(SEASON_REED_DENSITY.winter).toBeGreaterThan(0);
    expect(SEASON_FLOWER_DENSITY.winter).toBe(0);
    expect(SEASON_FROST_DENSITY.winter).toBeGreaterThan(0);
  });

  it("blends from every season to every other without dropping weight", () => {
    for (const from of ["bloom", "high_water", "winter"] as const) {
      for (const to of ["bloom", "high_water", "winter"] as const) {
        const blend = createSeasonBlend();
        stepSeasonBlend(blend, from, 30);
        stepSeasonBlend(blend, to, 30);
        const target = { bloom: 0, high_water: 0, winter: 0 } as const;
        const mutable = { ...target } as { bloom: number; high_water: number; winter: number };
        mutable[to] = 1;
        expect(seasonValue(blend, mutable)).toBeCloseTo(1, 3);
        expect(stepSeasonBlend(blend, to, 0.25)).toBe(blend);
      }
    }
  });
});
`;
}

function renderStyleModule(options: {
  request: ParsedAuthorRequest;
  targetId: string;
  displayName: string;
}): string {
  const { request, targetId, displayName } = options;
  const upper = targetId.toUpperCase().replace(/-/g, "_");
  return `/**
 * Pure style contract scaffold: ${displayName} (${targetId}).
 * Generated deterministically by \`npm run village:author -- ${request.kind} ${request.subject}\`.
 *
 * No Three.js/DOM imports. Register the read/cost in visualContract.ts before
 * adding any renderer pass, draw call, texture or GLB.
 */

export const ${upper}_STYLE_ID = "${targetId}" as const;

export type ${pascalCase(targetId)}StyleLayer =
  | "hero-kit"
  | "modular-socket"
  | "living-paint"
  | "ground-overlay"
  | "dynamic-motion"
  | "critter-prop";

export interface ${pascalCase(targetId)}StyleRead {
  id: typeof ${upper}_STYLE_ID;
  primaryRead: string;
  secondaryFlourish: string;
  layer: ${pascalCase(targetId)}StyleLayer;
  status: "planned" | "partial" | "live";
  costBudget: string;
  preservedReads: readonly string[];
}

export const ${upper}_STYLE_READ: ${pascalCase(targetId)}StyleRead = {
  id: ${upper}_STYLE_ID,
  primaryRead:
    "Distant village read for ${displayName} while preserving settlement structures, land-history trails, fog legibility and warm windows.",
  secondaryFlourish:
    "Close detail through shared kit geometry/watercolor washes without per-building textures.",
  layer: "living-paint",
  status: "planned",
  costBudget:
    "0 extra draws: shared uniforms/vertex colors updated in place at HUD/sim cadence; 0 per-frame allocations.",
  preservedReads: [
    "bloom/high_water/winter season calendar",
    "settlement structures and land-history desire trails",
    "warm window vs fire distinction",
    "lifecycle overlay exclusivity",
    "distance fog legibility",
  ],
};

export const ${upper}_STYLE_PALETTE = {
  paper: "#f4ecdc",
  ink: "#2a1f18",
  plaster: "#fbf4e4",
  stone: "#efe6d3",
  timber: "#e0b888",
  terracotta: "#e08a62",
  slate: "#c2ccd1",
  meadow: "#c5c56a",
  water: "#6eafb8",
} as const;

export const ${upper}_STYLE_PRESERVES: readonly ${pascalCase(targetId)}StyleLayer[] = [
  "hero-kit",
  "modular-socket",
  "living-paint",
  "ground-overlay",
  "dynamic-motion",
  "critter-prop",
];
`;
}

function renderStyleTest(options: {
  request: ParsedAuthorRequest;
  targetId: string;
  displayName: string;
  moduleRel: string;
}): string {
  const pascal = pascalCase(options.targetId);
  const upper = options.targetId.toUpperCase().replace(/-/g, "_");
  const modName = options.moduleRel.split("/").pop()?.replace(/\.ts$/, "") ?? `${camelCase(options.targetId)}Style`;
  return `import { describe, expect, it } from "vitest";

import {
  ${upper}_STYLE_ID,
  ${upper}_STYLE_PALETTE,
  ${upper}_STYLE_PRESERVES,
  ${upper}_STYLE_READ,
} from "../${modName}";

describe("${options.targetId} style scaffold", () => {
  it("declares a deterministic style contract and cost budget", () => {
    expect(${upper}_STYLE_ID).toBe("${options.targetId}");
    expect(${upper}_STYLE_READ.id).toBe(${upper}_STYLE_ID);
    expect(${upper}_STYLE_READ.costBudget.length).toBeGreaterThan(0);
    expect(${upper}_STYLE_PALETTE.paper).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("preserves existing seasons, fog, settlement, windows and lifecycle layers", () => {
    expect(${upper}_STYLE_READ.preservedReads).toContain("bloom/high_water/winter season calendar");
    expect(${upper}_STYLE_PRESERVES).toContain("modular-socket");
    expect(${upper}_STYLE_PRESERVES).toContain("ground-overlay");
  });
});
`;
}

function renderCritterModule(request: ParsedAuthorRequest, targetId: string): string {
  const pascal = pascalCase(targetId);
  const upper = pascal.toUpperCase().replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  return `/**
 * Village authoring scaffold: critter ${targetId}.
 * Generated deterministically by \`npm run village:author -- ${request.kind} ${request.subject}\`.
 * Wire into studioAssets.ts/studio.ts and critters.ts after review; live resident rigs read core observation through scene.ts/view.ts.
 */
import * as THREE from "three";

import type { VillageMaterialKit } from "./kit";
import { createSketchBox } from "./sketchGeometry";

export type Hero${pascal}Anim = "idle" | "walk" | "carry" | "chat" | "celebrate" | "harvest";
export type Hero${pascal}Prop = "none" | "basket" | "lantern" | "timber";
export type Hero${pascal}Accessory = "none" | "sunhat" | "spectacles" | "satchel";

export const HERO_${upper}_BOUNDS = { radius: 0.28, height: 0.56 } as const;

export interface Hero${pascal}CritterOptions {
  includeBase?: boolean;
  kit: VillageMaterialKit;
  initialAnim?: Hero${pascal}Anim;
  initialProp?: Hero${pascal}Prop;
  initialAccessory?: Hero${pascal}Accessory;
}

export interface Hero${pascal}CritterInstance {
  group: THREE.Group;
  update(elapsed: number, dt: number, duskFactor: number): void;
  setAnim(state: Hero${pascal}Anim): void;
  setProp(prop: Hero${pascal}Prop): void;
  setAccessory(accessory: Hero${pascal}Accessory): void;
  dispose(): void;
}

export function createHero${pascal}Critter(
  seed = ${request.seed},
  options: Hero${pascal}CritterOptions
): Hero${pascal}CritterInstance {
  const root = new THREE.Group();
  root.name = "hero-${targetId}-critter";
  const body = new THREE.Mesh(
    createSketchBox(0.26, 0.38, 0.22, { seed: seed + 1, amplitude: 0.008, frequency: 5 }),
    options.kit.plaster
  );
  body.position.y = 0.28;
  body.castShadow = true;
  body.receiveShadow = true;
  root.add(body);
  body.userData["anim"] = options.initialAnim ?? "idle";
  body.userData["prop"] = options.initialProp ?? "none";
  body.userData["accessory"] = options.initialAccessory ?? "none";

  let disposed = false;
  return {
    group: root,
    update(_elapsed: number, _dt: number, _duskFactor: number): void {
      // Mutate existing transforms/userData only; allocate nothing per frame.
    },
    setAnim(state: Hero${pascal}Anim): void {
      body.userData["anim"] = state;
    },
    setProp(prop: Hero${pascal}Prop): void {
      body.userData["prop"] = prop;
    },
    setAccessory(accessory: Hero${pascal}Accessory): void {
      body.userData["accessory"] = accessory;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      body.geometry.dispose();
      root.clear();
    },
  };
}
`;
}

function renderCritterTest(request: ParsedAuthorRequest, targetId: string): string {
  const pascal = pascalCase(targetId);
  const modName = `hero${pascal}Critter`;
  return `import { describe, expect, it } from "vitest";

import {
  HERO_${pascal.toUpperCase().replace(/([a-z0-9])([A-Z])/g, "$1_$2")}_BOUNDS,
  createHero${pascal}Critter,
} from "../${modName}";

describe("${targetId} critter authoring scaffold", () => {
  it("exports deterministic bounds and a builder", () => {
    expect(HERO_${pascal.toUpperCase().replace(/([a-z0-9])([A-Z])/g, "$1_$2")}_BOUNDS.height).toBeGreaterThan(0);
    expect(typeof createHero${pascal}Critter).toBe("function");
  });
});
`;
}

function renderPropModule(request: ParsedAuthorRequest, targetId: string): string {
  const pascal = pascalCase(targetId);
  const upper = pascal.toUpperCase().replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  return `/**
 * Village authoring scaffold: prop ${targetId}.
 * Generated deterministically by \`npm run village:author -- ${request.kind} ${request.subject}\`.
 * Pair the prop with a place/action and batch static geometry before live wiring.
 */
import * as THREE from "three";

import type { VillageMaterialKit } from "./kit";
import { createSketchBox } from "./sketchGeometry";

export const ${upper}_PROP_BOUNDS = { width: 0.3, height: 0.3, depth: 0.3 } as const;

export interface ${pascal}PropOptions {
  kit: VillageMaterialKit;
}

export interface ${pascal}PropInstance {
  group: THREE.Group;
  update(elapsed: number): void;
  dispose(): void;
}

export function create${pascal}Prop(
  seed = ${request.seed},
  options: ${pascal}PropOptions
): ${pascal}PropInstance {
  const root = new THREE.Group();
  root.name = "village-prop-${targetId}";
  const mesh = new THREE.Mesh(
    createSketchBox(0.26, 0.26, 0.26, { seed: seed + 1, amplitude: 0.006, frequency: 5 }),
    options.kit.oak
  );
  mesh.position.y = 0.13;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);

  let disposed = false;
  return {
    group: root,
    update(_elapsed: number): void {
      // No per-frame allocations.
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      mesh.geometry.dispose();
      root.clear();
    },
  };
}
`;
}

function renderPropTest(targetId: string): string {
  const pascal = pascalCase(targetId);
  const upper = pascal.toUpperCase().replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  return `import { describe, expect, it } from "vitest";

import { ${upper}_PROP_BOUNDS, create${pascal}Prop } from "../${camelCase(targetId)}Prop";

describe("${targetId} prop authoring scaffold", () => {
  it("exports deterministic bounds and a builder", () => {
    expect(${upper}_PROP_BOUNDS.height).toBeGreaterThan(0);
    expect(typeof create${pascal}Prop).toBe("function");
  });
});
`;
}

function renderLayerModule(request: ParsedAuthorRequest, targetId: string): string {
  const pascal = pascalCase(targetId);
  const upper = pascal.toUpperCase().replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  return `/**
 * Village authoring scaffold: visual layer ${targetId}.
 * Generated deterministically by \`npm run village:author -- ${request.kind} ${request.subject}\`.
 * Register the signal/cost in visualContract.ts and VISUAL_READ_CONTRACT.md first.
 */
import * as THREE from "three";

import type { VillageSeason } from "./seasonVisuals";

export const ${upper}_LAYER_BUDGET = {
  extraDrawCalls: 0,
  perFrameAllocations: 0,
  pooled: true,
} as const;

export interface ${pascal}Layer {
  group: THREE.Group;
  setSeason(season: VillageSeason): void;
  update(elapsed: number, dt: number, duskFactor: number): void;
  dispose(): void;
}

export function create${pascal}Layer(seed = ${request.seed}): ${pascal}Layer {
  const group = new THREE.Group();
  group.name = "village-layer-${targetId}";
  group.visible = seed >= 0;
  let season: VillageSeason = "bloom";
  let disposed = false;
  return {
    group,
    setSeason(next: VillageSeason): void {
      season = next;
      group.userData["season"] = season;
    },
    update(_elapsed: number, _dt: number, _duskFactor: number): void {
      // Update pooled transforms/uniforms in place; allocate nothing per frame.
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      group.clear();
      group.removeFromParent();
    },
  };
}
`;
}

function renderLayerTest(targetId: string): string {
  const pascal = pascalCase(targetId);
  const upper = pascal.toUpperCase().replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  return `import { describe, expect, it } from "vitest";

import { ${upper}_LAYER_BUDGET, create${pascal}Layer } from "../${camelCase(targetId)}Layer";

describe("${targetId} layer authoring scaffold", () => {
  it("declares a pooled zero-allocation budget and builder", () => {
    expect(${upper}_LAYER_BUDGET.perFrameAllocations).toBe(0);
    expect(typeof create${pascal}Layer).toBe("function");
  });
});
`;
}

function buildScaffoldFiles(options: {
  request: ParsedAuthorRequest;
  planTargetId: string;
  displayName: string;
  classification: PlanClassification;
  moduleRel: string;
  createModule: boolean;
  testRel: string;
  fixtureRel: string;
}): ScaffoldFile[] {
  const {
    request,
    planTargetId,
    displayName,
    classification,
    moduleRel,
    createModule,
    testRel,
    fixtureRel,
  } = options;
  const files: ScaffoldFile[] = [];
  if (request.kind === "building") {
    if (createModule) {
      files.push({
        path: moduleRel,
        contents: renderBuildingModule({
          request,
          targetId: planTargetId,
          displayName,
          classification,
          moduleRel,
        }),
      });
    }
    files.push({
      path: testRel,
      contents: renderBuildingTest({
        request,
        targetId: planTargetId,
        displayName,
        moduleRel,
      }),
    });
  } else if (request.kind === "style") {
    if (classification === "existing-style") {
      if (planTargetId === "winter") {
        files.push({
          path: testRel,
          contents: renderWinterAuthoringTest(),
        });
      } else {
        files.push({
          path: testRel,
          contents: `import { describe, expect, it } from "vitest";

import { isVillageSeason } from "../seasonVisuals";

describe("${planTargetId} authoring (existing style)", () => {
  it("extends an existing style without adding a duplicate season id", () => {
    expect(isVillageSeason("${planTargetId}")).toBe(true);
    expect(isVillageSeason("${planTargetId}-new")).toBe(false);
  });
});
`,
        });
      }
    } else {
      if (createModule) {
        files.push({
          path: moduleRel,
          contents: renderStyleModule({
            request,
            targetId: planTargetId,
            displayName,
          }),
        });
      }
      files.push({
        path: testRel,
        contents: renderStyleTest({
          request,
          targetId: planTargetId,
          displayName,
          moduleRel,
        }),
      });
    }
  } else if (request.kind === "critter") {
    if (createModule) {
      files.push({
        path: moduleRel,
        contents: renderCritterModule(request, planTargetId),
      });
    }
    files.push({
      path: testRel,
      contents: renderCritterTest(request, planTargetId),
    });
  } else if (request.kind === "prop") {
    if (createModule) {
      files.push({
        path: moduleRel,
        contents: renderPropModule(request, planTargetId),
      });
    }
    files.push({
      path: testRel,
      contents: renderPropTest(planTargetId),
    });
  } else {
    if (createModule) {
      files.push({
        path: moduleRel,
        contents: renderLayerModule(request, planTargetId),
      });
    }
    files.push({
      path: testRel,
      contents: renderLayerTest(planTargetId),
    });
  }
  // Keep fixture presence in plan only; scaffolds never mutate existing fixtures.
  void fixtureRel;
  return files;
}

// ---------------------------------------------------------------------------
// Scaffold writing (safe, non-overwriting)
// ---------------------------------------------------------------------------

function writeScaffold(
  scaffoldDir: string,
  requestedDirectory: string,
  files: ScaffoldFile[]
): ScaffoldReport {
  const resolvedDir = path.resolve(scaffoldDir);
  if (fs.existsSync(resolvedDir)) {
    const stat = fs.statSync(resolvedDir);
    if (!stat.isDirectory()) {
      throw new VillageAuthorError(
        `scaffold destination is not a directory: ${requestedDirectory}`
      );
    }
  }

  // Preflight every destination before creating any directory/file.
  for (const file of files) {
    const dest = path.resolve(resolvedDir, file.path);
    const rel = path.relative(resolvedDir, dest);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      throw new VillageAuthorError(
        `scaffold path escapes destination directory: ${file.path}`
      );
    }
    if (fs.existsSync(dest)) {
      throw new VillageAuthorError(
        `refusing to overwrite existing scaffold destination: ${file.path}`
      );
    }
  }

  const written: string[] = [];
  try {
    for (const file of files) {
      const dest = path.resolve(resolvedDir, file.path);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, file.contents, { flag: "wx" });
      written.push(file.path);
    }
  } catch (error) {
    for (const rel of written) {
      try {
        fs.unlinkSync(path.resolve(resolvedDir, rel));
      } catch {
        // Best-effort cleanup of only files created in this invocation.
      }
    }
    throw new VillageAuthorError(
      `failed to write scaffold: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  return {
    requested: true,
    directory: requestedDirectory,
    strategy: "exclusive-create-no-overwrite",
    files: files.map((file) => ({
      path: file.path,
      bytes: Buffer.byteLength(file.contents, "utf8"),
    })),
    written,
    skipped: [],
  };
}

// ---------------------------------------------------------------------------
// Text formatting and CLI entrypoint
// ---------------------------------------------------------------------------

export function formatPlanText(plan: AuthoringPlan): string {
  const lines: string[] = [];
  lines.push(
    `Village authoring plan · ${plan.request.kind} ${plan.request.subject}${plan.request.styleModifier ? ` (style ${plan.request.styleModifier})` : ""}`
  );
  lines.push(`Classification: ${plan.classification}`);
  lines.push(
    `Target: ${plan.target.kind} "${plan.target.id}"${plan.target.exact ? " (exact existing)" : plan.target.existing ? ` (existing via ${plan.request.subject})` : " (new)"} · strategy ${plan.target.integrationStrategy}`
  );
  lines.push(`Seed: ${plan.request.seed} (deterministic)`);
  lines.push("");
  lines.push("Summary");
  lines.push(plan.summary);
  lines.push("");

  lines.push("Artistic decisions");
  for (const decision of plan.artisticDecisions) {
    lines.push(`- ${decision.title}: ${decision.guidance}`);
  }
  lines.push("");

  lines.push("Existing content detection");
  const exact = plan.existingContent.exactMatches;
  const closest = plan.existingContent.closestMatches;
  lines.push(
    exact.length > 0
      ? `- Exact: ${exact.map((m) => `${m.category}:${m.id} (${m.files.length} files)`).join(", ")}`
      : "- Exact: none"
  );
  lines.push(
    closest.length > 0
      ? `- Closest/equivalent: ${closest.map((m) => `${m.category}:${m.id} [${m.relation}]`).join(", ")}`
      : "- Closest/equivalent: none"
  );
  if (plan.existingContent.style.requested) {
    lines.push(
      `- Style "${plan.existingContent.style.requested}": ${
        plan.existingContent.style.existing
          ? `existing (${plan.existingContent.style.matchedId})`
          : "new"
      }; existing seasons: ${plan.existingContent.style.existingStyleIds.join(", ")}`
    );
  }
  const requestedFiles = plan.existingContent.scans.requested.files.map(
    (entry) => entry.file
  );
  if (requestedFiles.length > 0) {
    lines.push(
      `- Requested-term evidence: ${requestedFiles.slice(0, 8).join(", ")}${requestedFiles.length > 8 ? ", ..." : ""}`
    );
  }
  lines.push(
    `- Inventory: building kinds [${plan.existingContent.inventory.buildingKinds.join(", ")}]; seasons [${plan.existingContent.inventory.seasons.join(", ")}]; studio assets [${plan.existingContent.inventory.studioAssets.map((a) => `${a.id}:${a.kind}`).join(", ")}]`
  );
  lines.push("");

  lines.push("Integration files");
  for (const item of plan.integration) {
    lines.push(
      `${item.order}. [${item.action}] ${item.file}${item.symbol ? ` · ${item.symbol}` : ""}${item.exists ? "" : " (new file)"}`
    );
    for (const change of item.changes) {
      lines.push(`   - ${change}`);
    }
  }
  lines.push("");

  lines.push("State coverage");
  for (const row of plan.stateCoverage) {
    lines.push(`- ${row.id} [${row.status}]: ${row.requirement}`);
    if (row.notes) lines.push(`  ${row.notes}`);
  }
  lines.push("");

  lines.push("Layer coverage");
  for (const row of plan.layerCoverage) {
    lines.push(
      `- ${row.id}${row.visualLayer ? ` (${row.visualLayer})` : ""} [${row.status}]: ${row.requirement}`
    );
    if (row.notes) lines.push(`  ${row.notes}`);
  }
  lines.push("");

  lines.push("Exclusions");
  for (const exclusion of plan.exclusions) {
    lines.push(`- ${exclusion.topic}: ${exclusion.reason}`);
  }
  lines.push("");

  lines.push("Validation commands");
  for (const command of plan.validation.commands) {
    lines.push(`- ${command}`);
  }
  for (const check of plan.validation.checks) {
    if (check.kind === "url" && check.url) {
      lines.push(`- Inspect: ${check.url}${check.required ? "" : " (optional)"}`);
    } else if (check.kind === "manual") {
      lines.push(`- Manual: ${check.purpose}`);
    }
  }
  lines.push("");

  lines.push("Scaffold");
  if (!plan.scaffold.requested) {
    lines.push(
      "- Not requested. Re-run with --scaffold <dir> to write exclusive-create starter files (never overwrites)."
    );
  } else {
    lines.push(
      `- Wrote ${plan.scaffold.written.length} file(s) under ${plan.scaffold.directory} (${plan.scaffold.strategy}):`
    );
    for (const file of plan.scaffold.files) {
      lines.push(`  - ${file.path} (${file.bytes} bytes)`);
    }
  }
  lines.push("");

  lines.push("Next steps");
  for (const item of plan.nextSteps) {
    lines.push(`- ${item}`);
  }
  return lines.join("\n") + "\n";
}

export function buildAuthoringPlan(
  request: ParsedAuthorRequest,
  repoRoot: string
): BuiltPlan {
  if (request.help) {
    throw new VillageAuthorError("help requests do not build a plan");
  }
  const snapshot = loadSnapshot(repoRoot);
  const detected = detectTarget(snapshot, request.kind, request.subject);
  const styleRequested =
    request.kind === "style" ? request.subject : request.styleModifier;
  const styleDetected = detectStyle(snapshot, styleRequested);

  switch (request.kind) {
    case "building":
      return planBuilding(request, snapshot, detected, styleDetected);
    case "style":
      return planStyle(request, snapshot, detected, styleDetected);
    case "critter":
    case "prop":
    case "layer":
      return planGeneric(request, snapshot, detected, styleDetected);
  }
}

export interface RunVillageAuthorOptions {
  cwd?: string;
  repoRoot?: string;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
}

export function runVillageAuthor(
  argv: string[],
  options: RunVillageAuthorOptions = {}
): number {
  const stdout = options.stdout ?? ((text: string) => process.stdout.write(text));
  const stderr = options.stderr ?? ((text: string) => process.stderr.write(text));
  const cwd = options.cwd ?? process.cwd();
  try {
    const request = parseAuthorArgv(argv);
    if (request.help) {
      stdout(USAGE);
      return 0;
    }
    const repoRoot = request.root
      ? path.resolve(cwd, request.root)
      : options.repoRoot ?? SCRIPT_REPO_ROOT;
    const built = buildAuthoringPlan(request, repoRoot);
    if (request.scaffold !== null) {
      const scaffoldDir = path.resolve(cwd, request.scaffold);
      built.plan.scaffold = writeScaffold(
        scaffoldDir,
        request.scaffold,
        built.scaffoldFiles
      );
    }
    stdout(
      request.json
        ? JSON.stringify(built.plan, null, 2) + "\n"
        : formatPlanText(built.plan)
    );
    return 0;
  } catch (error) {
    if (error instanceof VillageAuthorError) {
      stderr(`village-author: ${error.message}\n`);
      if (error.showUsage) stderr(`\n${USAGE}`);
      return 1;
    }
    stderr(
      `village-author: unexpected error: ${error instanceof Error ? error.message : String(error)}\n`
    );
    return 1;
  }
}

function isCliEntrypoint(): boolean {
  const invoked = process.argv[1];
  if (!invoked) return false;
  try {
    return path.resolve(invoked) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isCliEntrypoint()) {
  process.exitCode = runVillageAuthor(process.argv.slice(2));
}
