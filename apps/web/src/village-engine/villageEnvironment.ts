/**
 * Place backdrop/dressing data for `/village`.
 *
 * A starter area copies its authored backdrop onto the editable place once,
 * when the place is materialized. After that presentation reads the backdrop
 * stored on the place (`state.backdrop`); it never consults a live map/area
 * registry. Core village simulation never imports this module or any backdrop
 * data: residents keep the same rules everywhere.
 */

import type {
  CliffsideCliffFace,
  CliffsideSurfZone,
  CliffsideWaterfallSpec,
} from "./cliffsidePreset";

export type VillageWaterPresentation = "paper-board" | "open-sea";

/** Visual terrain height profile authored by an area (null = classic sculpt). */
export interface VillageCliffProfile {
  hillHeight: number;
  cliffStart: number;
  cliffEnd: number;
  cragScale: number;
}

/**
 * Presentation backdrop/dressing copied from a starter area onto the editable
 * place. None of these fields are simulation input.
 */
export interface VillagePlaceBackdrop {
  /** How water is presented at the island edge. */
  readonly waterPresentation: VillageWaterPresentation;
  /** Ambient gull flock in the atmosphere layer. */
  readonly gulls: boolean;
  /** Village spray motes in the atmosphere layer. */
  readonly shoreSpray: boolean;
  /** Authored terrain sculpt profile; null uses the classic terrain profile. */
  readonly cliffProfile: VillageCliffProfile | null;
  /** Authored cliff faces that add hero crags while their terrain is `cliff`. */
  readonly cliffFaces: readonly CliffsideCliffFace[];
  /** Authored waterfalls; empty lets layout derive/cluster from the edit. */
  readonly waterfalls: readonly CliffsideWaterfallSpec[];
  /** Authored surf zones; only the waterfall pool zone feeds pool ripples. */
  readonly surfZones: readonly CliffsideSurfZone[];
}

/** Capabilities derived from a place backdrop only. */
export interface VillageBackdropCapabilities {
  /** Continuous open sea sheet replaces the square board water plane. */
  readonly openSeaBackdrop: boolean;
  /** Ambient coastal life/spray enabled for this place. */
  readonly coastalAtmosphere: boolean;
  /** Place supplies authored coast dressing (cliffs/waterfalls/surf/sea). */
  readonly authoredCoastFeatures: boolean;
  /** Waterfalls come from authored specs instead of derived layout. */
  readonly authoredWaterfalls: boolean;
  /** Authored terrain cliff sculpt profile is used. */
  readonly craftedCliffTerrain: boolean;
}

/** Empty authored backdrop matching the generated classic island fixture. */
export const CLASSIC_PLACE_BACKDROP: VillagePlaceBackdrop = Object.freeze({
  waterPresentation: "paper-board",
  gulls: false,
  shoreSpray: false,
  cliffProfile: null,
  cliffFaces: Object.freeze([]),
  waterfalls: Object.freeze([]),
  surfZones: Object.freeze([]),
});

export function clonePlaceBackdrop(
  backdrop: VillagePlaceBackdrop
): VillagePlaceBackdrop {
  return {
    waterPresentation: backdrop.waterPresentation,
    gulls: backdrop.gulls,
    shoreSpray: backdrop.shoreSpray,
    cliffProfile: backdrop.cliffProfile
      ? { ...backdrop.cliffProfile }
      : null,
    cliffFaces: backdrop.cliffFaces.map((face) => ({ ...face })),
    waterfalls: backdrop.waterfalls.map((fall) => ({ ...fall })),
    surfZones: backdrop.surfZones.map((zone) => ({ ...zone })),
  };
}

/** Reads the backdrop stored on the edited place, never a live registry. */
export function resolvePlaceBackdrop(place: {
  readonly backdrop?: VillagePlaceBackdrop | null;
}): VillagePlaceBackdrop {
  return place.backdrop ?? CLASSIC_PLACE_BACKDROP;
}

/** Derives presentation capabilities from a stored place backdrop only. */
export function deriveBackdropCapabilities(
  backdrop: VillagePlaceBackdrop
): VillageBackdropCapabilities {
  const openSeaBackdrop = backdrop.waterPresentation === "open-sea";
  const authoredWaterfalls = backdrop.waterfalls.length > 0;
  return {
    openSeaBackdrop,
    coastalAtmosphere: backdrop.gulls || backdrop.shoreSpray,
    authoredCoastFeatures:
      openSeaBackdrop ||
      backdrop.cliffFaces.length > 0 ||
      authoredWaterfalls ||
      backdrop.surfZones.length > 0,
    authoredWaterfalls,
    craftedCliffTerrain: backdrop.cliffProfile !== null,
  };
}

/** Stable cache-key identity for a place backdrop (no registry lookup). */
export function villageBackdropSignature(
  backdrop: VillagePlaceBackdrop
): string {
  return JSON.stringify({
    waterPresentation: backdrop.waterPresentation,
    gulls: backdrop.gulls,
    shoreSpray: backdrop.shoreSpray,
    cliffProfile: backdrop.cliffProfile,
    cliffFaces: backdrop.cliffFaces.map((face) => face.id),
    waterfalls: backdrop.waterfalls.map((fall) => fall.id),
    surfZones: backdrop.surfZones.map((zone) => zone.id),
  });
}

/** Validates a serialized backdrop record (shape only). */
export function parsePlaceBackdrop(
  value: unknown
): VillagePlaceBackdrop | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const waterPresentation = record.waterPresentation;
  if (
    waterPresentation !== "paper-board" &&
    waterPresentation !== "open-sea"
  ) {
    return null;
  }
  if (
    typeof record.gulls !== "boolean" ||
    typeof record.shoreSpray !== "boolean"
  ) {
    return null;
  }
  let cliffProfile: VillageCliffProfile | null = null;
  if (record.cliffProfile !== null && record.cliffProfile !== undefined) {
    if (
      typeof record.cliffProfile !== "object" ||
      Array.isArray(record.cliffProfile)
    ) {
      return null;
    }
    const profile = record.cliffProfile as Record<string, unknown>;
    if (
      typeof profile.hillHeight !== "number" ||
      !Number.isFinite(profile.hillHeight) ||
      typeof profile.cliffStart !== "number" ||
      !Number.isFinite(profile.cliffStart) ||
      typeof profile.cliffEnd !== "number" ||
      !Number.isFinite(profile.cliffEnd) ||
      typeof profile.cragScale !== "number" ||
      !Number.isFinite(profile.cragScale)
    ) {
      return null;
    }
    cliffProfile = {
      hillHeight: profile.hillHeight,
      cliffStart: profile.cliffStart,
      cliffEnd: profile.cliffEnd,
      cragScale: profile.cragScale,
    };
  }
  const parseArray = <T extends object>(
    raw: unknown,
    parseEntry: (entry: Record<string, unknown>) => T | null
  ): T[] | null => {
    if (!Array.isArray(raw)) return null;
    const parsed: T[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        return null;
      }
      const next = parseEntry(entry as Record<string, unknown>);
      if (!next) return null;
      parsed.push(next);
    }
    return parsed;
  };
  const parseBase = (
    entry: Record<string, unknown>
  ): { id: string } | null =>
    typeof entry.id === "string" && entry.id.length > 0
      ? { id: entry.id }
      : null;
  const cliffFaces = parseArray<CliffsideCliffFace>(record.cliffFaces, (entry) => {
    const base = parseBase(entry);
    if (!base) return null;
    if (
      typeof entry.x !== "number" ||
      !Number.isInteger(entry.x) ||
      typeof entry.z !== "number" ||
      !Number.isInteger(entry.z) ||
      (entry.direction !== "north" &&
        entry.direction !== "south" &&
        entry.direction !== "east" &&
        entry.direction !== "west") ||
      typeof entry.width !== "number" ||
      !Number.isFinite(entry.width) ||
      typeof entry.height !== "number" ||
      !Number.isFinite(entry.height) ||
      typeof entry.label !== "string"
    ) {
      return null;
    }
    return {
      ...base,
      x: entry.x,
      z: entry.z,
      direction: entry.direction,
      width: entry.width,
      height: entry.height,
      label: entry.label,
    };
  });
  const waterfalls = parseArray<CliffsideWaterfallSpec>(
    record.waterfalls,
    (entry) => {
      const base = parseBase(entry);
      if (!base) return null;
      if (
        typeof entry.x !== "number" ||
        !Number.isInteger(entry.x) ||
        typeof entry.z !== "number" ||
        !Number.isInteger(entry.z) ||
        typeof entry.width !== "number" ||
        !Number.isFinite(entry.width) ||
        typeof entry.height !== "number" ||
        !Number.isFinite(entry.height) ||
        typeof entry.facing !== "number" ||
        !Number.isFinite(entry.facing) ||
        typeof entry.label !== "string"
      ) {
        return null;
      }
      return {
        ...base,
        x: entry.x,
        z: entry.z,
        width: entry.width,
        height: entry.height,
        facing: entry.facing,
        label: entry.label,
      };
    }
  );
  const surfZones = parseArray<CliffsideSurfZone>(
    record.surfZones,
    (entry) => {
      const base = parseBase(entry);
      if (!base) return null;
      if (
        typeof entry.x !== "number" ||
        !Number.isInteger(entry.x) ||
        typeof entry.z !== "number" ||
        !Number.isInteger(entry.z) ||
        typeof entry.radius !== "number" ||
        !Number.isFinite(entry.radius) ||
        typeof entry.strength !== "number" ||
        !Number.isFinite(entry.strength) ||
        typeof entry.label !== "string"
      ) {
        return null;
      }
      return {
        ...base,
        x: entry.x,
        z: entry.z,
        radius: entry.radius,
        strength: entry.strength,
        label: entry.label,
      };
    }
  );
  if (!cliffFaces || !waterfalls || !surfZones) return null;
  return {
    waterPresentation,
    gulls: record.gulls,
    shoreSpray: record.shoreSpray,
    cliffProfile,
    cliffFaces,
    waterfalls,
    surfZones,
  };
}
