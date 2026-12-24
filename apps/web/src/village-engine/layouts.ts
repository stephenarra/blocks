/**
 * Single live village area registry.
 *
 * A live area is a durable layout/URL/save identity and an authored starter
 * place. Playable identity is this area id (`cliffside-harbor`,
 * `open-water`): it owns the label, description, isolated save slot, starter
 * materializer and the backdrop/dressing copied onto a new place. The
 * place/compiler and core simulation stay area-agnostic and only see the
 * edited place (terrain, structures, placements, backdrop). Pure helpers only
 * (no DOM, Three.js or core imports).
 */

import {
  CLIFFSIDE_CLIFF_FACES,
  CLIFFSIDE_HILL_HEIGHT,
  CLIFFSIDE_SURF_ZONES,
  CLIFFSIDE_WATERFALLS,
} from "./cliffsidePreset";
import {
  OPEN_WATER_HILL_HEIGHT,
} from "./openWaterPreset";
import {
  createStarterPlaceData,
  type StarterPlacePayload,
} from "./starterPlacements";
import type { VillagePlaceBackdrop } from "./villageEnvironment";

export const VILLAGE_LAYOUT_IDS = [
  "cliffside-harbor",
  "open-water",
] as const;

export type VillageLayoutId = (typeof VILLAGE_LAYOUT_IDS)[number];

export const DEFAULT_VILLAGE_LAYOUT_ID: VillageLayoutId =
  "cliffside-harbor";

export interface VillageAreaStarter {
  /** Complete authored starter terrain/heights/trees/stairs/placements. */
  create(seed?: number): StarterPlacePayload;
}

export interface VillageAreaDefinition {
  readonly id: VillageLayoutId;
  readonly label: string;
  readonly description: string;
  /** Isolated storage key base; default keeps the existing village key. */
  readonly storageKey: string | null;
  /** Starter materializer used once on new game/load completion only. */
  readonly starter: VillageAreaStarter;
  /** Backdrop/dressing copied onto the materialized editable place. */
  readonly backdrop: VillagePlaceBackdrop;
}

export type VillageLayoutDefinition = VillageAreaDefinition;

const CLIFFSIDE_BACKDROP: VillagePlaceBackdrop = {
  waterPresentation: "open-sea",
  gulls: true,
  shoreSpray: true,
  cliffProfile: {
    hillHeight: CLIFFSIDE_HILL_HEIGHT,
    cliffStart: 0.43,
    cliffEnd: 0.6,
    cragScale: 1.65,
  },
  cliffFaces: CLIFFSIDE_CLIFF_FACES,
  waterfalls: CLIFFSIDE_WATERFALLS,
  surfZones: CLIFFSIDE_SURF_ZONES,
};

const OPEN_WATER_BACKDROP: VillagePlaceBackdrop = {
  waterPresentation: "open-sea",
  gulls: true,
  shoreSpray: false,
  cliffProfile: {
    hillHeight: OPEN_WATER_HILL_HEIGHT,
    cliffStart: 0.43,
    cliffEnd: 0.6,
    cragScale: 1.65,
  },
  cliffFaces: [],
  waterfalls: [],
  surfZones: [],
};

export const VILLAGE_AREAS: Readonly<
  Record<VillageLayoutId, VillageAreaDefinition>
> = {
  "cliffside-harbor": {
    id: "cliffside-harbor",
    label: "Cliffside",
    description:
      "A coastal harbor with cliff terraces, rope bridges, a waterfall garden and fishing docks.",
    storageKey: null,
    starter: {
      create: (seed) => createStarterPlaceData("cliffside-harbor", seed),
    },
    backdrop: CLIFFSIDE_BACKDROP,
  },
  "open-water": {
    id: "open-water",
    label: "Empty",
    description:
      "An empty stretch of open water where you shape the land from scratch.",
    storageKey: "blocks.village.v2.open-water",
    starter: {
      create: (seed) => createStarterPlaceData("open-water", seed),
    },
    backdrop: OPEN_WATER_BACKDROP,
  },
};

export const VILLAGE_LAYOUTS = VILLAGE_AREAS;

export function isVillageLayoutId(
  value: unknown
): value is VillageLayoutId {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(VILLAGE_AREAS, value)
  );
}

export function normalizeVillageLayout(value: unknown): VillageLayoutId {
  return isVillageLayoutId(value) ? value : DEFAULT_VILLAGE_LAYOUT_ID;
}

export function getVillageAreaDefinition(
  layout: unknown
): VillageAreaDefinition {
  return VILLAGE_AREAS[normalizeVillageLayout(layout)];
}

export function getVillageLayoutDefinition(
  layout: unknown
): VillageAreaDefinition {
  return getVillageAreaDefinition(layout);
}

export function villageLayoutLabel(layout: unknown): string {
  return getVillageAreaDefinition(layout).label;
}
