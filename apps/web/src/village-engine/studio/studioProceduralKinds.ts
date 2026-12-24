/**
 * Pure ids for live buildings previewed in Hero Studio.
 *
 * The shared half-timber cottage/inn builder is previewed through the Studio
 * `cottage` and `inn` assets; no separate procedural harbor-cottage asset
 * remains.
 */

import type { BuildingKind } from "../buildingRegistry";

export const PROCEDURAL_STUDIO_KINDS = [
  "workshop",
  "boathouse",
  "mill",
  "smokehouse",
  "kiln",
  "bakery",
  "tower",
  "gatehouse",
  "greenhouse",
  "observatory",
  "townHall",
  "weaver",
  "well",
] as const satisfies readonly BuildingKind[];

export type ProceduralStudioKind = (typeof PROCEDURAL_STUDIO_KINDS)[number];

/** Live skyline buildings authored in `buildings.ts` / `halfTimberHouse.ts`, exposed for Studio previews. */
export const STUDIO_SKYLINE_KINDS = [
  "inn",
  "chapel",
  "windmill",
  "lighthouse",
  "market",
] as const satisfies readonly BuildingKind[];

export type StudioSkylineKind = (typeof STUDIO_SKYLINE_KINDS)[number];

export type StudioBuildingPreviewKind =
  | ProceduralStudioKind
  | StudioSkylineKind;

export const STUDIO_BUILDING_PREVIEW_KINDS = [
  ...PROCEDURAL_STUDIO_KINDS,
  ...STUDIO_SKYLINE_KINDS,
] as const satisfies readonly BuildingKind[];

export type StudioProceduralAssetId = StudioBuildingPreviewKind;

export function proceduralStudioAssetId(
  kind: StudioBuildingPreviewKind
): StudioProceduralAssetId {
  return kind;
}

export function resolveProceduralKindFromAssetId(
  assetId: string
): StudioBuildingPreviewKind | null {
  if ((STUDIO_BUILDING_PREVIEW_KINDS as readonly string[]).includes(assetId)) {
    return assetId as StudioBuildingPreviewKind;
  }
  return null;
}
