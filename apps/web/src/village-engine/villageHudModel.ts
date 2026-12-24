/**
 * Pure HUD model for `/village`: Little City-style drawers, tool copy and
 * ledger helpers. No React, DOM or simulation imports.
 */

import { VILLAGE_STRUCTURE_DEFINITIONS } from "./placements";
import type { VillageTool } from "./sceneTypes";

export type VillageHudDrawer = "build" | "ground" | "nature" | "tools";

export type VillageToolIconKey =
  | "look"
  | "clear"
  | "cottage"
  | "garden"
  | "store"
  | "dock"
  | "road"
  | "wall"
  | "crossing"
  | "meadow"
  | "hill"
  | "water"
  | "workshop"
  | "bakery"
  | "boathouse"
  | "mill"
  | "smokehouse"
  | "kiln";

export interface VillageToolDefinition {
  readonly tool: VillageTool;
  readonly label: string;
  readonly drawer: VillageHudDrawer;
  readonly icon: VillageToolIconKey;
  readonly hint: string;
  readonly title: string;
}

export interface VillageDrawerDefinition {
  readonly id: VillageHudDrawer;
  readonly label: string;
  readonly tools: readonly VillageTool[];
}

export const DEFAULT_VILLAGE_TOOL: VillageTool = "look";

export const VILLAGE_HUD_DRAWERS: readonly VillageDrawerDefinition[] = [
  {
    id: "build",
    label: "Build",
    tools: [
      "cottage",
      "garden",
      "store",
      "dock",
      "workshop",
      "bakery",
      "boathouse",
      "mill",
      "smokehouse",
      "kiln",
    ],
  },
  {
    id: "ground",
    label: "Ground",
    tools: ["road", "wall", "crossing"],
  },
  {
    id: "nature",
    label: "Nature",
    tools: ["meadow", "hill", "water"],
  },
  {
    id: "tools",
    label: "Tools",
    tools: ["clear"],
  },
];

/** @deprecated Use {@link VILLAGE_HUD_DRAWERS} */
export const VILLAGE_HUD_CATEGORIES = VILLAGE_HUD_DRAWERS;

/** @deprecated Use {@link VillageHudDrawer} */
export type VillageHudCategory = VillageHudDrawer;

const structureHint = (kind: keyof typeof VILLAGE_STRUCTURE_DEFINITIONS): string => {
  const label = VILLAGE_STRUCTURE_DEFINITIONS[kind].label.toLowerCase();
  if (kind === "garden") return "Tap cleared meadow or bank to plant a garden";
  if (kind === "dock" || kind === "boathouse") {
    return "Tap bank or water beside land to build";
  }
  if (kind === "store") return "Tap cleared land to raise a storehouse";
  if (kind === "road" || kind === "wall") {
    return `Tap cleared land to place a ${label}`;
  }
  return `Tap cleared land to raise a ${label}`;
};

const structureTitle = (kind: keyof typeof VILLAGE_STRUCTURE_DEFINITIONS): string => {
  const label = VILLAGE_STRUCTURE_DEFINITIONS[kind].label;
  if (kind === "garden") return "Plant a garden on cleared meadow or bank";
  if (kind === "dock") return "Build a dock on bank or water beside land";
  if (kind === "boathouse") return "Build a boathouse beside water";
  return `Place ${label.toLowerCase()} on cleared land`;
};

export const VILLAGE_HUD_TOOLS: readonly VillageToolDefinition[] = [
  {
    tool: "cottage",
    label: "Cottage",
    drawer: "build",
    icon: "cottage",
    hint: structureHint("cottage"),
    title: structureTitle("cottage"),
  },
  {
    tool: "garden",
    label: "Garden",
    drawer: "build",
    icon: "garden",
    hint: structureHint("garden"),
    title: structureTitle("garden"),
  },
  {
    tool: "store",
    label: "Store",
    drawer: "build",
    icon: "store",
    hint: structureHint("store"),
    title: structureTitle("store"),
  },
  {
    tool: "dock",
    label: "Dock",
    drawer: "build",
    icon: "dock",
    hint: structureHint("dock"),
    title: structureTitle("dock"),
  },
  {
    tool: "workshop",
    label: "Workshop",
    drawer: "build",
    icon: "workshop",
    hint: structureHint("workshop"),
    title: structureTitle("workshop"),
  },
  {
    tool: "bakery",
    label: "Bakery",
    drawer: "build",
    icon: "bakery",
    hint: structureHint("bakery"),
    title: structureTitle("bakery"),
  },
  {
    tool: "boathouse",
    label: "Boathouse",
    drawer: "build",
    icon: "boathouse",
    hint: structureHint("boathouse"),
    title: structureTitle("boathouse"),
  },
  {
    tool: "mill",
    label: "Mill",
    drawer: "build",
    icon: "mill",
    hint: structureHint("mill"),
    title: structureTitle("mill"),
  },
  {
    tool: "smokehouse",
    label: "Smokehouse",
    drawer: "build",
    icon: "smokehouse",
    hint: structureHint("smokehouse"),
    title: structureTitle("smokehouse"),
  },
  {
    tool: "kiln",
    label: "Kiln",
    drawer: "build",
    icon: "kiln",
    hint: structureHint("kiln"),
    title: structureTitle("kiln"),
  },
  {
    tool: "road",
    label: "Road",
    drawer: "ground",
    icon: "road",
    hint: structureHint("road"),
    title: structureTitle("road"),
  },
  {
    tool: "wall",
    label: "Wall",
    drawer: "ground",
    icon: "wall",
    hint: structureHint("wall"),
    title: structureTitle("wall"),
  },
  {
    tool: "crossing",
    label: "Crossing",
    drawer: "ground",
    icon: "crossing",
    hint: "Tap water between two walkable banks to span a crossing",
    title: "Span a crossing over water between two banks",
  },
  {
    tool: "meadow",
    label: "Meadow",
    drawer: "nature",
    icon: "meadow",
    hint: "Tap land to paint meadow",
    title: "Paint meadow",
  },
  {
    tool: "hill",
    label: "Hill",
    drawer: "nature",
    icon: "hill",
    hint: "Tap land to raise a hill",
    title: "Raise a walkable hill",
  },
  {
    tool: "water",
    label: "Water",
    drawer: "nature",
    icon: "water",
    hint: "Tap land to paint water",
    title: "Paint water",
  },
  {
    tool: "clear",
    label: "Clear",
    drawer: "tools",
    icon: "clear",
    hint: "Tap a structure or crossing to clear it",
    title: "Clear a structure, road, wall, crossing or raised block",
  },
];

const DRAWER_BY_ID: Readonly<Record<VillageHudDrawer, VillageDrawerDefinition>> =
  Object.fromEntries(
    VILLAGE_HUD_DRAWERS.map((drawer) => [drawer.id, drawer])
  ) as Record<VillageHudDrawer, VillageDrawerDefinition>;

const TOOL_BY_ID = Object.fromEntries(
  VILLAGE_HUD_TOOLS.map((tool) => [tool.tool, tool])
) as Partial<Record<VillageTool, VillageToolDefinition>>;

export const INITIAL_TOOL_BY_DRAWER: Readonly<
  Record<VillageHudDrawer, VillageTool>
> = {
  build: "cottage",
  ground: "road",
  nature: "meadow",
  tools: "clear",
};

/** @deprecated Use {@link INITIAL_TOOL_BY_DRAWER} */
export const INITIAL_TOOL_BY_CATEGORY = INITIAL_TOOL_BY_DRAWER;

export function getVillageDrawer(
  drawer: VillageHudDrawer
): VillageDrawerDefinition {
  return DRAWER_BY_ID[drawer];
}

/** @deprecated Use {@link getVillageDrawer} */
export const getVillageCategory = getVillageDrawer;

export function getVillageTool(tool: VillageTool): VillageToolDefinition {
  const definition = TOOL_BY_ID[tool];
  if (definition) return definition;
  return {
    tool: "look",
    label: "Look",
    drawer: "build",
    icon: "look",
    hint: "Drag to orbit · pinch to zoom · two-finger pan",
    title: "Look around the village",
  };
}

export function getVillageToolForDrawer(drawer: VillageHudDrawer): VillageTool {
  return DRAWER_BY_ID[drawer].tools[0] ?? DEFAULT_VILLAGE_TOOL;
}

/** @deprecated Use {@link getVillageToolForDrawer} */
export const getVillageToolForCategory = getVillageToolForDrawer;

export function villageToolDrawer(tool: VillageTool): VillageHudDrawer | null {
  if (tool === "look") return null;
  return (TOOL_BY_ID[tool] ?? getVillageTool(tool)).drawer;
}

/** @deprecated Use {@link villageToolDrawer} */
export function villageToolCategory(tool: VillageTool): VillageHudDrawer {
  return villageToolDrawer(tool) ?? "build";
}

export function formatVillageClock(seconds: number): string {
  const safeSeconds =
    Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const minutes = Math.floor(safeSeconds / 60);
  const remainder = safeSeconds % 60;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

export function formatVillageDay(
  seconds: number,
  daySeconds = 240
): string {
  const safeSeconds = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const safeDaySeconds =
    Number.isFinite(daySeconds) && daySeconds > 0 ? daySeconds : 240;
  const dayNumber = Math.floor(safeSeconds / safeDaySeconds) + 1;
  return `Day ${dayNumber}`;
}

export interface VillageResidentActivityInput {
  readonly activity: string;
  readonly taskKind: string | null;
  readonly taskPhase?: string | null;
  readonly workAction?: string | null;
  readonly chosenReasonCode?: string | null;
  readonly cargoLabel?: string;
  readonly cargoAmount?: number;
  readonly moving?: boolean;
  readonly occupancyPurpose?: string | null;
  readonly reactionKind?: string | null;
}

export interface VillageResidentActivitySource {
  readonly activity: string;
  readonly taskKind?: string | null;
  readonly taskPhase?: string | null;
  readonly workAction?: string | null;
  readonly cargoLabel?: string;
  readonly cargoAmount?: number;
  readonly moving?: boolean;
  readonly occupancy?: { readonly purpose: string };
  readonly reaction?: { readonly kind: string } | null;
  readonly lastDecisionTrace?: { readonly chosenReasonCode?: string | null } | null;
}

/** Normalize projected resident / observation fields into HUD activity inputs. */
export function mapResidentToActivityInput(
  source: VillageResidentActivitySource
): VillageResidentActivityInput {
  return {
    activity: source.activity,
    taskKind: source.taskKind ?? null,
    taskPhase: source.taskPhase ?? null,
    workAction: source.workAction ?? null,
    chosenReasonCode: source.lastDecisionTrace?.chosenReasonCode ?? null,
    cargoLabel: source.cargoLabel,
    cargoAmount: source.cargoAmount,
    moving: source.moving,
    occupancyPurpose: source.occupancy?.purpose ?? null,
    reactionKind: source.reaction?.kind ?? null,
  };
}

function carriesCargo(input: VillageResidentActivityInput): boolean {
  return (
    typeof input.cargoAmount === "number" &&
    Number.isFinite(input.cargoAmount) &&
    input.cargoAmount > 0 &&
    typeof input.cargoLabel === "string" &&
    input.cargoLabel.length > 0 &&
    input.cargoLabel !== "none"
  );
}

function lifeTraceLabel(input: VillageResidentActivityInput): string | null {
  const reason = input.chosenReasonCode ?? "";
  if (reason === "warm" || reason === "warming") return "Warming at hearth";
  if (reason === "socialize" || reason === "socializing") {
    return "Chatting nearby";
  }
  if (reason === "explore" || reason === "exploring") return "Exploring";
  if (reason === "rest") return "Resting";
  if (reason === "hungry") return "Going for food";
  if (reason === "produce" || reason === "project") {
    if (input.activity === "working") return "Working";
  }
  return null;
}

/** One-line readable activity from authoritative task/activity/cargo fields, then life traces. */
export function villageResidentActivityLabel(
  input: VillageResidentActivityInput
): string | null {
  const kind = input.taskKind;
  if (kind === "deliver") return "Delivering goods";
  if (kind === "eat") return "Going for food";
  if (kind === "handoff") return "Handing off goods";
  if (kind === "work") {
    if (input.workAction === "water" || input.taskPhase === "to_water") {
      return "Fetching water";
    }
    if (input.taskPhase === "awaiting_handoff") return "Waiting for handoff";
    if (input.activity === "working") return "Working";
    if (input.activity === "waiting") return "Waiting";
  }
  if (input.activity === "transit" && carriesCargo(input)) {
    return `Carrying ${input.cargoLabel}`;
  }
  if (input.activity === "working") return "Working";
  if (input.activity === "transit" && input.moving) return "Walking";
  if (input.activity === "waiting") return "Waiting";
  if (input.activity === "resting") {
    if (input.reactionKind === "stretch_rest") return "Stretching";
    if (input.reactionKind === "chat_share") return "Chatting nearby";
    const trace = lifeTraceLabel(input);
    if (trace) return trace;
    return "Resting";
  }
  if (kind === "idle" || kind === null) {
    const trace = lifeTraceLabel(input);
    if (trace) return trace;
  }
  return null;
}

/** Prefer an active resident headline for the HUD stats row. */
export function activityHeadlineFromActivityInputs(
  residents: readonly VillageResidentActivityInput[]
): string | null {
  for (const resident of residents) {
    if (resident.activity !== "working" && resident.activity !== "transit") {
      continue;
    }
    const label = villageResidentActivityLabel(resident);
    if (label) return label;
  }
  for (const resident of residents) {
    const label = villageResidentActivityLabel(resident);
    if (label) return label;
  }
  return null;
}

/** @deprecated Use {@link activityHeadlineFromActivityInputs} */
export function villageSettlementActivityHeadline(
  residents: readonly VillageResidentActivityInput[]
): string | null {
  return activityHeadlineFromActivityInputs(residents);
}

export function countVillageWalkingResidents(
  residents: readonly { readonly moving?: boolean }[]
): number {
  let count = 0;
  for (const resident of residents) {
    if (resident.moving === true) count += 1;
  }
  return count;
}

export function villageActiveLayers(layers: {
  readonly ecosystem: boolean;
  readonly landscape: boolean;
  readonly emergent: boolean;
}): string[] {
  const active: string[] = [];
  if (layers.ecosystem) active.push("Ecosystem");
  if (layers.landscape) active.push("Landscape");
  if (layers.emergent) active.push("Emergent");
  return active;
}

export const LOOK_TOOL_HINT = "Hover a tile to inspect";

function storybookPhrase(label: string): string {
  const clean = label.trim();
  if (!clean) return "Building";
  if (/repair|mend/i.test(clean)) return "Mending the crossing";
  if (/new\s+(rope\s+|stone\s+)?(crossing|bridge)/i.test(clean)) {
    return "Building a crossing";
  }
  if (/new\s+cottage/i.test(clean)) return "Raising a cottage";
  if (/new\s+garden/i.test(clean)) return "Planting a garden";
  if (/new\s+(storehouse|store)/i.test(clean)) return "Raising a storehouse";
  if (/new\s+road/i.test(clean)) return "Laying a road";
  if (/new\s+wall/i.test(clean)) return "Building a wall";
  if (/new\s+channel/i.test(clean)) return "Digging a channel";
  if (/new\s+workshop/i.test(clean)) return "Building a workshop";
  if (/new\s+bakery/i.test(clean)) return "Building a bakery";
  if (/new\s+boathouse/i.test(clean)) return "Building a boathouse";
  if (/new\s+mill/i.test(clean)) return "Building a mill";
  if (/new\s+smokehouse/i.test(clean)) return "Building a smokehouse";
  if (/new\s+kiln/i.test(clean)) return "Building a kiln";
  if (/^new\s+(.+)$/i.test(clean)) {
    const subject = clean.replace(/^new\s+/i, "");
    return `Building a ${subject.toLowerCase()}`;
  }
  return clean;
}

export interface VillageHudFocusInput {
  readonly bridgeOpen: boolean;
  /** True while census growth or an unhoused resident needs more homes. */
  readonly housingPressure?: boolean;
  readonly opportunities: ReadonlyArray<{
    readonly label: string;
    readonly selected: boolean;
    readonly completed: boolean;
    readonly progress: number;
    readonly demand: number;
    readonly demandThreshold: number;
  }>;
  readonly workSites: ReadonlyArray<{
    readonly label: string;
    readonly active: boolean;
    readonly waiting: boolean;
    readonly progress: number;
    readonly blockedReason?: string | null;
  }>;
}

function gatheringSupportLabel(label: string): string {
  const phrase = storybookPhrase(label);
  return `Gathering support · ${phrase.charAt(0).toLowerCase()}${phrase.slice(1)}`;
}

/** Storybook headline for what the settlement is working toward right now. */
export function villageHudBuildingTowardLabel(
  input: VillageHudFocusInput
): string | null {
  const selected = input.opportunities.find(
    (entry) => entry.selected && !entry.completed
  );
  if (selected) {
    return storybookVillageWorkLabel(selected.label, selected.progress);
  }
  if (!input.bridgeOpen) {
    return "Crossing closed · mending access";
  }
  const blockedSite = input.workSites.find(
    (site) =>
      typeof site.blockedReason === "string" && site.blockedReason.length > 0
  );
  if (blockedSite) {
    return /bridge|crossing/i.test(blockedSite.blockedReason ?? "")
      ? "Crossing closed · mending access"
      : "Route blocked · mending access";
  }
  const openOpportunities = input.opportunities.filter(
    (entry) => !entry.completed
  );
  if (input.housingPressure) {
    const housingOpportunity = openOpportunities.find((entry) =>
      /cottage|home|housing|lodge|inn/i.test(entry.label)
    );
    return housingOpportunity
      ? gatheringSupportLabel(housingOpportunity.label)
      : "Homes full · making room";
  }
  const gathering = [...openOpportunities]
    .filter((entry) => !entry.selected && entry.demand > 0)
    .sort((left, right) => right.demand - left.demand)[0];
  if (
    gathering &&
    gathering.demand >= Math.max(1, gathering.demandThreshold - 1)
  ) {
    return gatheringSupportLabel(gathering.label);
  }
  const waiting = input.workSites.find((site) => site.waiting);
  if (waiting) {
    return storybookVillageWorkLabel(waiting.label, null, true);
  }
  const working = input.workSites.find(
    (site) => site.active && site.progress > 0
  );
  if (working) {
    return storybookVillageWorkLabel(working.label, working.progress);
  }
  const active = input.workSites.find((site) => site.active);
  return active ? storybookVillageWorkLabel(active.label, null) : null;
}

export function storybookVillageWorkLabel(
  label: string,
  progress: number | null = null,
  waiting = false
): string {
  const phrase = storybookPhrase(label);
  if (waiting) return `${phrase} · waiting for hands`;
  const ratio =
    typeof progress === "number" && Number.isFinite(progress)
      ? Math.max(0, Math.min(1, progress))
      : null;
  if (ratio !== null && ratio > 0 && ratio < 1) {
    return `${phrase} · ${Math.round(ratio * 100)}%`;
  }
  return phrase;
}