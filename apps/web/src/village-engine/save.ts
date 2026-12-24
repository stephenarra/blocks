/**
 * Isolated, versioned persistence for the live village settlement.
 *
 * Each layout keeps one canonical save slot. The retired classic village saves
 * and their simulation sidecar are never read or written here.
 *
 * v3 saves persist the authoritative editable place (terrain, heights, trees,
 * stairs, explicit placements, revision and applied completion ids), full
 * simulation state, the fixed-clock position and ordered edit log.
 */

import {
  parseVillageSimState,
  serializeVillageSimState,
  type VillageSimState,
} from "@blocks/core";
import { GRID_SIZE } from "./world";
import {
  deserializeVillageState,
  parseSerializedVillage,
  serializeVillageState,
  type SerializedVillage,
} from "./storage";
import {
  DEFAULT_VILLAGE_LAYOUT_ID,
  getVillageLayoutDefinition,
  isVillageLayoutId,
  normalizeVillageLayout,
  type VillageLayoutId,
} from "./layouts";
import {
  parseBridgePlacement,
  parseStructurePlacement,
  type BridgePlacement,
  type StructurePlacement,
} from "./placements";
import type { VillagePaintKind } from "./sceneTypes";

export const VILLAGE_STORAGE_KEY = "blocks.village.v2";
export const VILLAGE_SAVE_VERSION = 3 as const;
const MAX_EDIT_RECORDS = 100000;
/** Reject absurd save clocks before replay can block the main thread. */
export const MAX_VILLAGE_SAVE_TICK = 50_000_000;
/**
 * Full edit replay budget on load (~8 minutes of sim time at the fixed step).
 * Saves beyond this restore the authoritative place snapshot and sim clock only.
 */
export const MAX_VILLAGE_RESTORE_SIM_STEPS = 25_000;

/** Canonical localStorage key for one layout's living-village save. */
export function villageStorageKeyFor(
  layout: unknown = DEFAULT_VILLAGE_LAYOUT_ID
): string {
  const definition = getVillageLayoutDefinition(
    normalizeVillageLayout(layout)
  );
  return definition.storageKey ?? VILLAGE_STORAGE_KEY;
}

export type VillageEditRecord =
  | {
      readonly atTick: number;
      readonly type: "place";
      readonly x: number;
      readonly z: number;
    }
  | {
      readonly atTick: number;
      readonly type: "erase";
      readonly x: number;
      readonly z: number;
    }
  | {
      readonly atTick: number;
      readonly type: "placeBridge";
      readonly placement: BridgePlacement;
    }
  | {
      readonly atTick: number;
      readonly type: "placeStructure";
      readonly placement: StructurePlacement;
    }
  | {
      readonly atTick: number;
      readonly type: "damageBridge";
      readonly placementId: string;
    }
  | {
      readonly atTick: number;
      readonly type: "demolishBridge";
      readonly placementId: string;
    }
  | {
      readonly atTick: number;
      readonly type: "demolishStructure";
      readonly placementId: string;
    }
  | {
      readonly atTick: number;
      readonly type: "paint";
      readonly x: number;
      readonly z: number;
      readonly kind: VillagePaintKind;
    }
  | {
      readonly atTick: number;
      readonly type: "undo";
    }
  | {
      readonly atTick: number;
      readonly type: "redo";
    };

export interface VillageSaveV2 {
  readonly v: typeof VILLAGE_SAVE_VERSION;
  readonly seed: number;
  /** Durable layout identity; absent on legacy saves means the default layout. */
  readonly layout?: VillageLayoutId;
  readonly tick: number;
  readonly pendingSeconds: number;
  readonly edits: readonly VillageEditRecord[];
  /** Authoritative place snapshot including placements/revision/applied ids. */
  readonly place: SerializedVillage;
  /** Full core simulation snapshot; required on v3 saves. */
  readonly sim?: VillageSimState;
  /** Ecosystem layer setting; absent/false means the earlier village rule set. */
  readonly ecosystem?: boolean;
  /** Optional landscape/irrigation layer on top of ecosystem. */
  readonly landscape?: boolean;
  /** Optional emergent smart-object layer. */
  readonly emergent?: boolean;
}

function isNonNegativeInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0
  );
}

function isGridCoordinate(value: unknown): value is number {
  return (
    isNonNegativeInteger(value) &&
    value < GRID_SIZE
  );
}

function parseEditRecord(value: unknown): VillageEditRecord | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (!isNonNegativeInteger(record.atTick)) return null;
  switch (record.type) {
    case "place":
    case "erase": {
      if (!isGridCoordinate(record.x) || !isGridCoordinate(record.z)) {
        return null;
      }
      return {
        atTick: record.atTick,
        type: record.type,
        x: record.x,
        z: record.z,
      };
    }
    case "placeBridge": {
      const placement = parseBridgePlacement(record.placement);
      if (!placement) return null;
      return {
        atTick: record.atTick,
        type: "placeBridge",
        placement,
      };
    }
    case "placeStructure": {
      const placement = parseStructurePlacement(record.placement);
      if (!placement) return null;
      return {
        atTick: record.atTick,
        type: "placeStructure",
        placement,
      };
    }
    case "damageBridge":
    case "demolishBridge":
    case "demolishStructure": {
      if (
        typeof record.placementId !== "string" ||
        record.placementId.length === 0
      ) {
        return null;
      }
      return {
        atTick: record.atTick,
        type: record.type,
        placementId: record.placementId,
      };
    }
    case "paint": {
      if (
        !isGridCoordinate(record.x) ||
        !isGridCoordinate(record.z) ||
        (record.kind !== "meadow" &&
          record.kind !== "hill" &&
          record.kind !== "water")
      ) {
        return null;
      }
      return {
        atTick: record.atTick,
        type: "paint",
        x: record.x,
        z: record.z,
        kind: record.kind,
      };
    }
    case "undo":
      return { atTick: record.atTick, type: "undo" };
    case "redo":
      return { atTick: record.atTick, type: "redo" };
    default:
      return null;
  }
}

function parseHeader(record: Record<string, unknown>): {
  readonly seed: number;
  readonly layout?: VillageLayoutId;
  readonly tick: number;
  readonly pendingSeconds: number;
} | null {
  if (typeof record.seed !== "number" || !Number.isFinite(record.seed)) {
    return null;
  }
  if (record.layout !== undefined && !isVillageLayoutId(record.layout)) {
    return null;
  }
  const layout = record.layout as VillageLayoutId | undefined;
  if (!isNonNegativeInteger(record.tick)) return null;
  if (record.tick > MAX_VILLAGE_SAVE_TICK) return null;
  if (
    typeof record.pendingSeconds !== "number" ||
    !Number.isFinite(record.pendingSeconds) ||
    record.pendingSeconds < 0
  ) {
    return null;
  }
  return {
    seed: Math.floor(record.seed),
    ...(layout !== undefined ? { layout } : {}),
    tick: record.tick,
    pendingSeconds: record.pendingSeconds,
  };
}

/** Validates a decoded v3 save object (or JSON string). */
export function parseVillageSave(raw: unknown): VillageSaveV2 | null {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const saveVersion = record.v;
  if (saveVersion !== VILLAGE_SAVE_VERSION) {
    return null;
  }
  const header = parseHeader(record);
  if (!header) return null;
  if (
    record.ecosystem !== undefined &&
    typeof record.ecosystem !== "boolean"
  ) {
    return null;
  }
  if (
    record.landscape !== undefined &&
    typeof record.landscape !== "boolean"
  ) {
    return null;
  }
  if (
    record.emergent !== undefined &&
    typeof record.emergent !== "boolean"
  ) {
    return null;
  }
  if (
    typeof record.place !== "object" ||
    record.place === null ||
    Array.isArray(record.place)
  ) {
    return null;
  }
  const place = parseSerializedVillage(record.place);
  if (!place) return null;
  if (Math.floor(place.seed) !== header.seed) return null;
  const layout = header.layout ?? DEFAULT_VILLAGE_LAYOUT_ID;
  const placeLayout = place.preset ?? DEFAULT_VILLAGE_LAYOUT_ID;
  if (placeLayout !== layout) return null;
  if (
    !Array.isArray(record.edits) ||
    record.edits.length > MAX_EDIT_RECORDS
  ) {
    return null;
  }
  const edits: VillageEditRecord[] = [];
  let previousTick = 0;
  for (const entry of record.edits) {
    const parsed = parseEditRecord(entry);
    if (!parsed) return null;
    if (parsed.atTick < previousTick) return null;
    if (parsed.atTick > header.tick) return null;
    previousTick = parsed.atTick;
    edits.push(parsed);
  }
  const parsedSim = parseVillageSimState(record.sim);
  if (!parsedSim) return null;
  if (parsedSim.seed !== header.seed || parsedSim.tick !== header.tick) {
    return null;
  }
  const sim = parsedSim;
  return {
    v: saveVersion,
    seed: header.seed,
    ...(header.layout !== undefined ? { layout: header.layout } : {}),
    tick: header.tick,
    pendingSeconds: header.pendingSeconds,
    edits,
    place,
    ...(sim !== undefined ? { sim } : {}),
    ...(typeof record.ecosystem === "boolean"
      ? { ecosystem: record.ecosystem }
      : {}),
    ...(typeof record.landscape === "boolean"
      ? { landscape: record.landscape }
      : {}),
    ...(typeof record.emergent === "boolean"
      ? { emergent: record.emergent }
      : {}),
  };
}

/** Serializes core state into the village save sidecar shape. */
export function serializeVillageSaveSim(state: VillageSimState): VillageSimState {
  return serializeVillageSimState(state);
}

export function serializeVillageSave(save: VillageSaveV2): string {
  return JSON.stringify(save);
}

/** Builds the authoritative place snapshot portion of a v2 save. */
export function serializeVillagePlaceSnapshot(
  state: Parameters<typeof serializeVillageState>[0]
): SerializedVillage {
  return JSON.parse(serializeVillageState(state)) as SerializedVillage;
}

/** Rebuilds an editable place from a persisted v2 snapshot. */
export function restoreVillagePlaceSnapshot(
  place: SerializedVillage
): ReturnType<typeof deserializeVillageState> {
  return deserializeVillageState(JSON.stringify(place));
}

function getLocalStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function getSessionStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Set before intentional new-game navigation so unload dispose does not rewrite the save. */
const VILLAGE_FRESH_START_KEY = "blocks.village.freshStart";

export function beginVillageFreshStart(
  layout: unknown = DEFAULT_VILLAGE_LAYOUT_ID
): void {
  const requested = normalizeVillageLayout(layout);
  const session = getSessionStorage();
  if (session) {
    try {
      session.setItem(VILLAGE_FRESH_START_KEY, requested);
    } catch {
      // ignore quota / privacy mode
    }
  }
  clearVillageSave(requested);
}

export function villageFreshStartBlocksPersist(): boolean {
  const session = getSessionStorage();
  if (!session) return false;
  try {
    return session.getItem(VILLAGE_FRESH_START_KEY) !== null;
  } catch {
    return false;
  }
}

/**
 * Consumes a pending fresh start for one layout. When true, callers should skip
 * loading any village save (storage is cleared again defensively).
 */
export function takeVillageFreshStart(
  layout: unknown = DEFAULT_VILLAGE_LAYOUT_ID
): boolean {
  const requested = normalizeVillageLayout(layout);
  const session = getSessionStorage();
  if (!session) return false;
  let pending: string | null;
  try {
    pending = session.getItem(VILLAGE_FRESH_START_KEY);
  } catch {
    return false;
  }
  if (pending === null) return false;
  try {
    session.removeItem(VILLAGE_FRESH_START_KEY);
  } catch {
    return false;
  }
  if (normalizeVillageLayout(pending) !== requested) return false;
  clearVillageSave(requested);
  return true;
}

export type LoadedVillageSave = VillageSaveV2 | null;

function loadParsedSaveForLayout(
  requested: VillageLayoutId,
  raw: string | null
): LoadedVillageSave {
  if (raw === null) return null;
  const parsed = parseVillageSave(raw);
  if (!parsed) return null;
  if (parsed.layout === requested) return parsed;
  if (
    parsed.layout === undefined &&
    requested === DEFAULT_VILLAGE_LAYOUT_ID
  ) {
    return parsed;
  }
  return null;
}

export function loadVillageSave(
  layout: unknown = DEFAULT_VILLAGE_LAYOUT_ID
): LoadedVillageSave {
  const requested = normalizeVillageLayout(layout);
  const storage = getLocalStorage();
  if (!storage) return null;
  try {
    return loadParsedSaveForLayout(
      requested,
      storage.getItem(villageStorageKeyFor(requested))
    );
  } catch {
    return null;
  }
}

export function saveVillageSave(save: VillageSaveV2): boolean {
  const storage = getLocalStorage();
  if (!storage) return false;
  if (!parseVillageSave(save)) return false;
  const layout = normalizeVillageLayout(
    save.layout ?? DEFAULT_VILLAGE_LAYOUT_ID
  );
  try {
    storage.setItem(villageStorageKeyFor(layout), serializeVillageSave(save));
    return true;
  } catch {
    return false;
  }
}

export function clearVillageSave(
  layout: unknown = DEFAULT_VILLAGE_LAYOUT_ID
): void {
  const storage = getLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(villageStorageKeyFor(layout));
  } catch {
    return;
  }
}
