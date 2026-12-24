/**
 * Persistence helpers for the clean village engine.
 *
 * Only terrain cells that differ from the deterministic seed baseline are
 * stored, keeping saved payloads small and resilient to baseline tweaks. The
 * live village runtime persists its own versioned save (v3 under the
 * `blocks.village.v2` slot) through `save.ts`.
 */

import { CLIFF_FACINGS, type CliffFacing } from "./cliffsidePreset";
import {
  DEFAULT_VILLAGE_LAYOUT_ID,
  getVillageAreaDefinition,
  isVillageLayoutId,
  type VillageLayoutId,
} from "./layouts";
import {
  cloneVillagePlacement,
  parseVillagePlacement,
  type VillagePlacement,
} from "./placements";
import {
  CLIFFSIDE_SHORE_ARCHETYPES,
  type CliffsideShoreArchetype,
} from "./shoreSeed";
import {
  completeLoadedPlaceStarter,
  starterTerrainBaseline,
} from "./starterPlacements";
import {
  clonePlaceBackdrop,
  parsePlaceBackdrop,
  type VillagePlaceBackdrop,
} from "./villageEnvironment";
import {
  GRID_SIZE,
  coordKey,
  createClassicIslandTerrain,
  type TerrainCell,
  type TerrainKind,
  type VillageStairCell,
  type VillageWorldState,
} from "./world";

export interface SerializedVillage {
  v: 1;
  seed: number;
  /** Optional editable area/layout id. Omitted means the default area. */
  preset?: VillageLayoutId;
  heights: Array<[string, number]>;
  terrainOverrides: Array<[string, TerrainKind]>;
  trees: string[];
  /** One-square cliff stairs: [cellKey, facing, complete]. */
  stairs?: Array<[string, CliffFacing, boolean]>;
  /** Authoritative explicit village placements (bridges/structures). */
  placements?: VillagePlacement[];
  /** Monotonic editable-environment revision. */
  revision?: number;
  /** Completion ids already applied to this place (idempotence log). */
  appliedCompletionIds?: string[];
  /** Crossing placement ids deliberately demolished (not auto-opportunities). */
  suppressedCrossingIds?: string[];
  /** Structure placement ids deliberately demolished by the player. */
  suppressedStructureIds?: string[];
  /** Opt-in ecosystem layer marker (absent/false keeps legacy behavior). */
  ecosystem?: boolean;
  /** Opt-in landscape/irrigation layer marker. */
  landscape?: boolean;
  /** Backdrop/dressing copied onto the place from its starter area. */
  backdrop?: VillagePlaceBackdrop;
  /** Stored seed-aware cliffside shortage archetype, when any. */
  shortageArchetype?: CliffsideShoreArchetype | null;
  /** Stored short HUD shortage label matching the archetype. */
  shortageLabel?: string | null;
}

const TERRAIN_ELEVATIONS: Record<TerrainKind, number> = {
  water: -0.18,
  bank: 0.02,
  meadow: 0.08,
  hill: 0.55,
  cliff: 0.55,
};

const TERRAIN_KINDS: ReadonlySet<string> = new Set<TerrainKind>([
  "water",
  "bank",
  "meadow",
  "hill",
  "cliff",
]);

function isTerrainKind(value: unknown): value is TerrainKind {
  return typeof value === "string" && TERRAIN_KINDS.has(value);
}

function parseCoordKey(key: string): { x: number; z: number } | null {
  const match = /^(\d+),(\d+)$/.exec(key);
  if (!match) return null;
  const x = Number(match[1]!);
  const z = Number(match[2]!);
  if (!Number.isInteger(x) || !Number.isInteger(z)) return null;
  if (x < 0 || z < 0 || x >= GRID_SIZE || z >= GRID_SIZE) return null;
  if (coordKey(x, z) !== key) return null;
  return { x, z };
}

function parseHeights(value: unknown): Array<[string, number]> | null {
  if (!Array.isArray(value)) return null;
  const entries: Array<[string, number]> = [];
  for (const entry of value) {
    if (!Array.isArray(entry) || entry.length !== 2) return null;
    const key: unknown = entry[0];
    const height: unknown = entry[1];
    if (typeof key !== "string" || !parseCoordKey(key)) return null;
    if (
      typeof height !== "number" ||
      !Number.isFinite(height) ||
      height < 0
    ) {
      return null;
    }
    entries.push([key, height]);
  }
  return entries;
}

function parseTerrainOverrides(
  value: unknown
): Array<[string, TerrainKind]> | null {
  if (!Array.isArray(value)) return null;
  const entries: Array<[string, TerrainKind]> = [];
  for (const entry of value) {
    if (!Array.isArray(entry) || entry.length !== 2) return null;
    const key: unknown = entry[0];
    const kind: unknown = entry[1];
    if (typeof key !== "string" || !parseCoordKey(key)) return null;
    if (!isTerrainKind(kind)) return null;
    entries.push([key, kind]);
  }
  return entries;
}

function parseTrees(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const trees: string[] = [];
  for (const key of value) {
    if (typeof key !== "string" || !parseCoordKey(key)) return null;
    trees.push(key);
  }
  return trees;
}

const CLIFF_FACING_SET: ReadonlySet<string> = new Set<string>(CLIFF_FACINGS);

function parseStairs(
  value: unknown
): Map<string, VillageStairCell> | null {
  if (!Array.isArray(value) || value.length > GRID_SIZE * GRID_SIZE) {
    return null;
  }
  const stairs = new Map<string, VillageStairCell>();
  for (const entry of value) {
    if (!Array.isArray(entry) || entry.length !== 3) return null;
    const key: unknown = entry[0];
    const facing: unknown = entry[1];
    const complete: unknown = entry[2];
    if (typeof key !== "string" || !parseCoordKey(key)) return null;
    if (typeof facing !== "string" || !CLIFF_FACING_SET.has(facing)) {
      return null;
    }
    if (typeof complete !== "boolean") return null;
    if (stairs.has(key)) return null;
    stairs.set(key, {
      facing: facing as CliffFacing,
      complete,
    });
  }
  return stairs;
}

const TERRAIN_BASELINE_CACHE = new Map<string, TerrainCell[][]>();

function cloneTerrainGrid(
  terrain: ReadonlyArray<ReadonlyArray<TerrainCell>>
): TerrainCell[][] {
  return terrain.map((row) =>
    row.map((cell) => ({ kind: cell.kind, elevation: cell.elevation }))
  );
}

function terrainBaselineFor(
  seed: number,
  preset: VillageLayoutId | undefined
): TerrainCell[][] {
  const key = `${preset ?? "classic"}:${seed}`;
  const cached = TERRAIN_BASELINE_CACHE.get(key);
  if (cached) return cached;
  const baseline =
    preset === undefined
      ? createClassicIslandTerrain(seed)
      : starterTerrainBaseline(preset, seed);
  TERRAIN_BASELINE_CACHE.set(key, baseline);
  return baseline;
}

/** Shape-validates a serialized place snapshot without materializing a world. */
export function parseSerializedVillage(
  raw: unknown
): SerializedVillage | null {
  let parsed = raw;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return null;
    }
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  if (record.v !== 1) return null;
  if (typeof record.seed !== "number" || !Number.isFinite(record.seed)) {
    return null;
  }
  if (record.preset !== undefined && !isVillageLayoutId(record.preset)) {
    return null;
  }
  if (!parseHeights(record.heights)) return null;
  if (!parseTerrainOverrides(record.terrainOverrides)) return null;
  if (!parseTrees(record.trees)) return null;
  if (record.stairs !== undefined && !parseStairs(record.stairs)) return null;
  if (record.placements !== undefined) {
    if (!Array.isArray(record.placements)) return null;
    for (const rawPlacement of record.placements) {
      if (!parseVillagePlacement(rawPlacement)) return null;
    }
  }
  if (record.revision !== undefined) {
    if (
      typeof record.revision !== "number" ||
      !Number.isInteger(record.revision) ||
      record.revision < 0
    ) {
      return null;
    }
  }
  for (const key of [
    "appliedCompletionIds",
    "suppressedCrossingIds",
    "suppressedStructureIds",
  ] as const) {
    const value = record[key];
    if (value === undefined) continue;
    if (!Array.isArray(value)) return null;
    if (value.some((entry) => typeof entry !== "string" || entry.length === 0)) {
      return null;
    }
  }
  if (record.ecosystem !== undefined && typeof record.ecosystem !== "boolean") {
    return null;
  }
  if (record.landscape !== undefined && typeof record.landscape !== "boolean") {
    return null;
  }
  if (record.backdrop !== undefined && !parsePlaceBackdrop(record.backdrop)) {
    return null;
  }
  if (record.shortageArchetype !== undefined) {
    if (
      record.shortageArchetype !== null &&
      (typeof record.shortageArchetype !== "string" ||
        !(CLIFFSIDE_SHORE_ARCHETYPES as readonly string[]).includes(
          record.shortageArchetype
        ))
    ) {
      return null;
    }
  }
  if (
    record.shortageLabel !== undefined &&
    record.shortageLabel !== null &&
    typeof record.shortageLabel !== "string"
  ) {
    return null;
  }
  return record as unknown as SerializedVillage;
}

export function serializeVillageState(state: VillageWorldState): string {
  const preset = state.preset;
  const baseline = terrainBaselineFor(state.seed, preset);
  const terrainOverrides: Array<[string, TerrainKind]> = [];

  for (let z = 0; z < state.terrain.length; z += 1) {
    const row = state.terrain[z];
    if (!row) continue;
    for (let x = 0; x < row.length; x += 1) {
      const cell = row[x];
      if (!cell) continue;
      const baselineKind = baseline[z]?.[x]?.kind;
      if (cell.kind !== baselineKind) {
        terrainOverrides.push([coordKey(x, z), cell.kind]);
      }
    }
  }

  const stairEntries: Array<[string, CliffFacing, boolean]> = [
    ...(state.stairs ?? new Map<string, VillageStairCell>()).entries(),
  ]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, stair]) => [key, stair.facing, stair.complete]);
  const placements = (state.placements ?? []).map((placement) =>
    cloneVillagePlacement(placement)
  );
  const payload: SerializedVillage = {
    v: 1,
    seed: state.seed,
    ...(preset !== undefined && preset !== DEFAULT_VILLAGE_LAYOUT_ID
      ? { preset }
      : {}),
    heights: [...state.heights.entries()],
    terrainOverrides,
    trees: [...state.trees],
    ...(stairEntries.length > 0 ? { stairs: stairEntries } : {}),
    placements,
    revision: state.revision ?? 0,
    appliedCompletionIds: [...(state.appliedCompletionIds ?? [])],
    ...(state.suppressedCrossingIds && state.suppressedCrossingIds.length > 0
      ? { suppressedCrossingIds: [...state.suppressedCrossingIds] }
      : {}),
    ...(state.suppressedStructureIds && state.suppressedStructureIds.length > 0
      ? { suppressedStructureIds: [...state.suppressedStructureIds] }
      : {}),
    ...(state.ecosystem === true ? { ecosystem: true } : {}),
    ...(state.landscape === true ? { landscape: true } : {}),
    ...(state.backdrop
      ? { backdrop: clonePlaceBackdrop(state.backdrop) }
      : {}),
    ...(state.shortageArchetype
      ? { shortageArchetype: state.shortageArchetype }
      : {}),
    ...(state.shortageLabel ? { shortageLabel: state.shortageLabel } : {}),
  };
  return JSON.stringify(payload);
}

export function deserializeVillageState(
  raw: string
): VillageWorldState | null {
  const serialized = parseSerializedVillage(raw);
  if (!serialized) return null;

  const preset = serialized.preset ?? DEFAULT_VILLAGE_LAYOUT_ID;
  const heights = parseHeights(serialized.heights);
  const terrainOverrides = parseTerrainOverrides(serialized.terrainOverrides);
  const trees = parseTrees(serialized.trees);
  if (!heights || !terrainOverrides || !trees) return null;

  const stairs =
    serialized.stairs !== undefined ? parseStairs(serialized.stairs) : undefined;
  if (serialized.stairs !== undefined && !stairs) return null;

  const placements = serialized.placements
    ? serialized.placements.map((placement) => cloneVillagePlacement(placement))
    : [];

  const terrain = cloneTerrainGrid(terrainBaselineFor(serialized.seed, preset));
  for (const [key, kind] of terrainOverrides) {
    const coord = parseCoordKey(key);
    if (!coord) return null;
    const row = terrain[coord.z];
    if (!row) return null;
    row[coord.x] = { kind, elevation: TERRAIN_ELEVATIONS[kind] };
  }

  const state: VillageWorldState = {
    seed: Math.floor(serialized.seed),
    size: GRID_SIZE,
    preset,
    terrain,
    heights: new Map(heights),
    trees: new Set(trees),
    placements,
    revision: serialized.revision ?? 0,
    appliedCompletionIds: serialized.appliedCompletionIds ?? [],
    version: 0,
    backdrop: serialized.backdrop
      ? clonePlaceBackdrop(serialized.backdrop)
      : clonePlaceBackdrop(getVillageAreaDefinition(preset).backdrop),
  };
  if (stairs) state.stairs = stairs;
  if (serialized.suppressedCrossingIds) {
    state.suppressedCrossingIds = [...serialized.suppressedCrossingIds];
  }
  if (serialized.suppressedStructureIds) {
    state.suppressedStructureIds = [...serialized.suppressedStructureIds];
  }
  if (serialized.ecosystem === true) state.ecosystem = true;
  if (serialized.landscape === true) state.landscape = true;

  const completed = completeLoadedPlaceStarter(state, preset);
  state.placements = completed.placements.map(cloneVillagePlacement);
  state.shortageArchetype =
    serialized.shortageArchetype !== undefined
      ? serialized.shortageArchetype
      : completed.shortageArchetype;
  state.shortageLabel =
    serialized.shortageLabel !== undefined
      ? serialized.shortageLabel
      : completed.shortageLabel;

  return state;
}
