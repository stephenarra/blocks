/**
 * Pure Hero Studio asset metadata and URL-safe ids.
 *
 * Studio is an optional close-up inspection harness layered on top of the live
 * village. Live building definitions and `buildings.ts` must not import this
 * module; Studio camera framing and full-detail builder selection live here
 * (and in `studio.ts`) so `BUILDING_DEFINITIONS` stays valid without Studio.
 */

import {
  PROCEDURAL_STUDIO_KINDS,
  STUDIO_SKYLINE_KINDS,
  proceduralStudioAssetId,
  resolveProceduralKindFromAssetId,
  type ProceduralStudioKind,
  type StudioBuildingPreviewKind,
  type StudioProceduralAssetId,
  type StudioSkylineKind,
} from "./studioProceduralKinds";

export type StudioHeroBuildingAssetId = "cottage";

export type { StudioProceduralAssetId } from "./studioProceduralKinds";

export type StudioAssetId =
  | StudioHeroBuildingAssetId
  | StudioProceduralAssetId
  | "rabbit"
  | "badger"
  | "fox"
  | "mouse"
  | "otter";

export const STUDIO_BUILDING_BUILDER_IDS = [
  "createHeroCottage",
  "createStudioProceduralBuilding",
] as const;

export type HeroBuildingBuilderId =
  (typeof STUDIO_BUILDING_BUILDER_IDS)[number];

export interface StudioBuildingDefinition {
  assetId: StudioHeroBuildingAssetId | StudioProceduralAssetId;
  label: string;
  cameraPos: readonly [number, number, number];
  target: readonly [number, number, number];
  includeBase?: boolean;
  /** Full-detail Studio/hero builder selected by `studio.ts` only. */
  studioBuilder: HeroBuildingBuilderId;
  /** Live building kind when `studioBuilder` is `createStudioProceduralBuilding`. */
  proceduralKind?: StudioBuildingPreviewKind;
  /** Shows seed/palette controls and remounts when Studio variation changes. */
  variation?: boolean;
  /** Shows the housing tier selector (cottage tiers) in Studio. */
  housingTiers?: boolean;
  /** Shows the trade tier selector (bakery ladder) in Studio. */
  tradeTiers?: boolean;
}

const PROCEDURAL_STUDIO_CAMERAS: Record<
  ProceduralStudioKind,
  Pick<StudioBuildingDefinition, "cameraPos" | "target" | "label">
> = {
  workshop: {
    label: "Workshop",
    cameraPos: [2.65, 1.75, 3.05],
    target: [0, 0.62, 0],
  },
  boathouse: {
    label: "Boathouse",
    cameraPos: [2.75, 1.7, 3.15],
    target: [0, 0.55, 0],
  },
  mill: {
    label: "Mill",
    cameraPos: [2.35, 2.45, 3.35],
    target: [0, 1.05, 0],
  },
  smokehouse: {
    label: "Smokehouse",
    cameraPos: [2.55, 1.55, 2.95],
    target: [0, 0.48, 0],
  },
  kiln: {
    label: "Kiln",
    cameraPos: [2.15, 1.95, 2.85],
    target: [0, 0.72, 0],
  },
  bakery: {
    label: "Bakery",
    cameraPos: [2.7, 1.8, 3.1],
    target: [0, 0.66, 0],
  },
  tower: {
    label: "Tower",
    cameraPos: [2.45, 2.85, 3.55],
    target: [0, 1.35, 0],
  },
  gatehouse: {
    label: "Gatehouse",
    cameraPos: [2.65, 2.05, 3.25],
    target: [0, 0.85, 0],
  },
  greenhouse: {
    label: "Greenhouse",
    cameraPos: [2.75, 1.75, 3.1],
    target: [0, 0.62, 0],
  },
  observatory: {
    label: "Observatory",
    cameraPos: [2.45, 2.65, 3.45],
    target: [0, 1.15, 0],
  },
  townHall: {
    label: "Town Hall",
    cameraPos: [2.95, 2.25, 3.55],
    target: [0, 1.0, 0],
  },
  weaver: {
    label: "Weaver",
    cameraPos: [2.7, 1.85, 3.15],
    target: [0, 0.68, 0],
  },
  well: {
    label: "Well",
    cameraPos: [2.2, 1.45, 2.65],
    target: [0, 0.48, 0],
  },
};

const STUDIO_SKYLINE_CAMERAS: Record<
  StudioSkylineKind,
  Pick<StudioBuildingDefinition, "cameraPos" | "target" | "label">
> = {
  inn: {
    label: "Inn",
    cameraPos: [3.2, 2.35, 3.65],
    target: [0.1, 1.05, 0],
  },
  chapel: {
    label: "Chapel",
    cameraPos: [2.9, 2.15, 3.45],
    target: [0, 0.95, 0.2],
  },
  windmill: {
    label: "Windmill",
    cameraPos: [2.5, 2.65, 3.5],
    target: [0, 1.15, 0],
  },
  lighthouse: {
    label: "Lighthouse",
    cameraPos: [2.2, 3.05, 3.4],
    target: [0, 1.55, 0],
  },
  market: {
    label: "Market",
    cameraPos: [2.65, 1.65, 2.95],
    target: [0, 0.55, 0],
  },
};

function proceduralDefinition(
  kind: StudioBuildingPreviewKind
): StudioBuildingDefinition {
  const framing =
    kind in PROCEDURAL_STUDIO_CAMERAS
      ? PROCEDURAL_STUDIO_CAMERAS[kind as ProceduralStudioKind]
      : STUDIO_SKYLINE_CAMERAS[kind as StudioSkylineKind];
  return {
    assetId: proceduralStudioAssetId(kind),
    label: framing.label,
    cameraPos: framing.cameraPos,
    target: framing.target,
    studioBuilder: "createStudioProceduralBuilding",
    proceduralKind: kind,
    // Both procedural and skyline previews accept seed/palette inputs, so the
    // Studio Variation panel + Randomize stays available for every building.
    variation: true,
  };
}

export const STUDIO_BUILDING_DEFINITIONS: Record<
  StudioHeroBuildingAssetId | StudioProceduralAssetId,
  StudioBuildingDefinition
> = {
  cottage: {
    assetId: "cottage",
    label: "Hero Cottage",
    cameraPos: [3.15, 2.05, 3.55],
    target: [0.05, 0.82, 0],
    includeBase: true,
    studioBuilder: "createHeroCottage",
    variation: true,
    housingTiers: true,
  },
  workshop: { ...proceduralDefinition("workshop"), tradeTiers: true },
  boathouse: { ...proceduralDefinition("boathouse"), tradeTiers: true },
  mill: { ...proceduralDefinition("mill"), tradeTiers: true },
  smokehouse: { ...proceduralDefinition("smokehouse"), tradeTiers: true },
  kiln: { ...proceduralDefinition("kiln"), tradeTiers: true },
  bakery: { ...proceduralDefinition("bakery"), tradeTiers: true },
  tower: { ...proceduralDefinition("tower"), tradeTiers: true },
  gatehouse: { ...proceduralDefinition("gatehouse"), tradeTiers: true },
  greenhouse: { ...proceduralDefinition("greenhouse"), tradeTiers: true },
  observatory: { ...proceduralDefinition("observatory"), tradeTiers: true },
  townHall: { ...proceduralDefinition("townHall"), tradeTiers: true },
  weaver: { ...proceduralDefinition("weaver"), tradeTiers: true },
  well: { ...proceduralDefinition("well"), tradeTiers: true },
  inn: proceduralDefinition("inn"),
  chapel: { ...proceduralDefinition("chapel"), tradeTiers: true },
  windmill: { ...proceduralDefinition("windmill"), tradeTiers: true },
  lighthouse: proceduralDefinition("lighthouse"),
  market: { ...proceduralDefinition("market"), tradeTiers: true },
};

export interface BuildingStudioAssetMetadata {
  id: StudioHeroBuildingAssetId | StudioProceduralAssetId;
  label: string;
  kind: "building";
}

export const BUILDING_STUDIO_ASSETS: readonly BuildingStudioAssetMetadata[] = [
  {
    id: STUDIO_BUILDING_DEFINITIONS.cottage.assetId,
    label: STUDIO_BUILDING_DEFINITIONS.cottage.label,
    kind: "building",
  },
  ...PROCEDURAL_STUDIO_KINDS.map((proceduralKind) => {
    const def = proceduralDefinition(proceduralKind);
    return {
      id: def.assetId,
      label: def.label,
      kind: "building" as const,
    };
  }),
  ...STUDIO_SKYLINE_KINDS.map((skylineKind) => {
    const def = proceduralDefinition(skylineKind);
    return {
      id: def.assetId,
      label: def.label,
      kind: "building" as const,
    };
  }),
];

export const STUDIO_ASSET_IDS: readonly StudioAssetId[] = [
  ...BUILDING_STUDIO_ASSETS.map((asset) => asset.id),
  "rabbit",
  "badger",
  "fox",
  "mouse",
  "otter",
];

export const DEFAULT_STUDIO_ASSET_ID: StudioAssetId = "cottage";

export const PROCEDURAL_STUDIO_ASSET_IDS: readonly StudioProceduralAssetId[] =
  PROCEDURAL_STUDIO_KINDS.map((kind) => proceduralStudioAssetId(kind));

export interface StudioAssetMetadata {
  id: StudioAssetId;
  label: string;
  kind: "building" | "critter";
}

export const STUDIO_ASSET_METADATA: readonly StudioAssetMetadata[] = [
  { id: "cottage", label: "Hero Cottage", kind: "building" },
  { id: "workshop", label: "Workshop", kind: "building" },
  { id: "boathouse", label: "Boathouse", kind: "building" },
  { id: "mill", label: "Mill", kind: "building" },
  { id: "smokehouse", label: "Smokehouse", kind: "building" },
  { id: "kiln", label: "Kiln", kind: "building" },
  { id: "bakery", label: "Bakery", kind: "building" },
  { id: "tower", label: "Tower", kind: "building" },
  { id: "gatehouse", label: "Gatehouse", kind: "building" },
  { id: "greenhouse", label: "Greenhouse", kind: "building" },
  { id: "observatory", label: "Observatory", kind: "building" },
  { id: "townHall", label: "Town Hall", kind: "building" },
  { id: "weaver", label: "Weaver", kind: "building" },
  { id: "well", label: "Well", kind: "building" },
  { id: "inn", label: "Inn", kind: "building" },
  { id: "chapel", label: "Chapel", kind: "building" },
  { id: "windmill", label: "Windmill", kind: "building" },
  { id: "lighthouse", label: "Lighthouse", kind: "building" },
  { id: "market", label: "Market", kind: "building" },
  { id: "rabbit", label: "Hero Rabbit", kind: "critter" },
  { id: "badger", label: "Hero Badger", kind: "critter" },
  { id: "fox", label: "Hero Fox", kind: "critter" },
  { id: "mouse", label: "Hero Mouse", kind: "critter" },
  { id: "otter", label: "Hero Otter", kind: "critter" },
];

export function resolveStudioAssetId(id?: string | null): StudioAssetId {
  if (id && (STUDIO_ASSET_IDS as readonly string[]).includes(id)) {
    return id as StudioAssetId;
  }
  return DEFAULT_STUDIO_ASSET_ID;
}

export function resolveProceduralStudioKind(
  assetId: StudioAssetId
): StudioBuildingPreviewKind | null {
  return resolveProceduralKindFromAssetId(assetId);
}

export function isProceduralStudioAsset(
  assetId: StudioAssetId
): assetId is StudioProceduralAssetId {
  return (PROCEDURAL_STUDIO_ASSET_IDS as readonly string[]).includes(assetId);
}