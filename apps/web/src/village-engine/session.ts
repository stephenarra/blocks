/**
 * Headless village session: drives the pure `/village` world + WorldSim
 * without a canvas or browser storage.
 *
 * Uses the exact same `world.ts`, `resolve.ts` and `storage.ts` SerializedVillage
 * JSON as the live scene, so CLI fixtures, local MCP tools and the browser can
 * exchange the same save files. Zero DOM/Three.js dependencies.
 */

import {
  COHORT_PRESETS,
  VILLAGER_SPECIES,
  createWorldSim,
  inspectWorldSim,
  stepWorldSim,
  type CohortPresetId,
  type VillagerSpecies,
  type WorldSimInspection,
  type WorldSimState,
} from "@blocks/core";

import { resolveWorld } from "./resolve";
import { deserializeVillageState, serializeVillageState } from "./storage";
import {
  createVillageWorld,
  createVillageWorldFromState,
  type TerrainKind,
  type VillageWorld,
  type VillageWorldState,
} from "./world";

export const DEFAULT_VILLAGE_WORLD_SEED = 1337;
export const DEFAULT_VILLAGE_SIM_SEED = 42;
export const VILLAGE_SIM_STEP_SECONDS = 0.5;
export const VILLAGE_MANIFEST_PATH =
  "apps/web/public/models/village/hero/manifest.json";

export const VILLAGE_WEST_SPECIES: VillagerSpecies = "otter";
export const VILLAGE_EAST_SPECIES: VillagerSpecies = "badger";
export const VILLAGE_DEFAULT_COHORT: CohortPresetId = "balanced_storybook";

export type PaintableTerrainKind = "meadow" | "water" | "hill";

export type VillageSessionAction =
  | { type: "paint_terrain"; x: number; z: number; kind: PaintableTerrainKind }
  | { type: "place"; x: number; z: number }
  | { type: "erase"; x: number; z: number }
  | { type: "toggle_tree"; x: number; z: number }
  | { type: "undo" }
  | { type: "redo" }
  | {
      type: "reset";
      seed?: number;
      westSpecies?: VillagerSpecies;
      eastSpecies?: VillagerSpecies;
      cohort?: CohortPresetId;
    }
  | { type: "set_cohort"; preset: CohortPresetId }
  | { type: "set_species"; westSpecies?: VillagerSpecies; eastSpecies?: VillagerSpecies }
  | { type: "step_sim"; seconds: number };

export interface VillageSessionOptions {
  seed?: number;
  simSeed?: number;
  westSpecies?: VillagerSpecies;
  eastSpecies?: VillagerSpecies;
  cohort?: CohortPresetId;
  worldState?: VillageWorldState;
}

/** Sidecar persisted next to SerializedVillage JSON so CLI/MCP can resume WorldSim. */
export interface VillageSimSidecar {
  v: 1;
  simSeed: number;
  westSpecies: VillagerSpecies;
  eastSpecies: VillagerSpecies;
  cohort: CohortPresetId;
  elapsedSeconds: number;
}

export interface VillageResolvedBuildingSummary {
  x: number;
  z: number;
  kind: string;
  height: number;
}

export interface VillageSessionInspection {
  seed: number;
  size: number;
  cohort: CohortPresetId;
  terrainCounts: Record<TerrainKind, number>;
  treeCount: number;
  heightStacks: {
    cells: number;
    blocks: number;
    maxHeight: number;
  };
  resolved: {
    buildings: VillageResolvedBuildingSummary[];
    gardens: number;
    paths: number;
  };
  canUndo: boolean;
  canRedo: boolean;
  sim: WorldSimInspection;
  manifest: string;
}

export interface VillageApplyResult {
  applied: number;
  results: boolean[];
}

const PAINTABLE_TERRAIN_KINDS: ReadonlySet<string> = new Set<PaintableTerrainKind>([
  "meadow",
  "water",
  "hill",
]);

const SPECIES = new Set<string>(VILLAGER_SPECIES);

const isVillagerSpecies = (value: unknown): value is VillagerSpecies =>
  typeof value === "string" && SPECIES.has(value);

const isCohortPresetId = (value: unknown): value is CohortPresetId =>
  typeof value === "string" &&
  Object.prototype.hasOwnProperty.call(COHORT_PRESETS, value);

const isIntegerCoordinate = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value);

const isFiniteSeconds = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

/**
 * Pure inspection projection shared by the headless session and the live
 * scene's `inspect()` hook.
 */
export function inspectVillageSnapshot(
  worldState: VillageWorldState,
  worldSim: WorldSimState,
  options: {
    cohort?: CohortPresetId;
    canUndo?: boolean;
    canRedo?: boolean;
  } = {}
): VillageSessionInspection {
  const terrainCounts: Record<TerrainKind, number> = {
    water: 0,
    bank: 0,
    meadow: 0,
    hill: 0,
  };
  for (const row of worldState.terrain) {
    for (const cell of row) {
      terrainCounts[cell.kind] += 1;
    }
  }

  let cells = 0;
  let blocks = 0;
  let maxHeight = 0;
  for (const height of worldState.heights.values()) {
    if (height <= 0) continue;
    cells += 1;
    blocks += height;
    if (height > maxHeight) maxHeight = height;
  }

  const plan = resolveWorld(worldState);
  return {
    seed: worldState.seed,
    size: worldState.size,
    cohort: options.cohort ?? VILLAGE_DEFAULT_COHORT,
    terrainCounts,
    treeCount: worldState.trees.size,
    heightStacks: {
      cells,
      blocks: Math.round(blocks * 10_000) / 10_000,
      maxHeight,
    },
    resolved: {
      buildings: plan.buildings.map((building) => ({
        x: building.x,
        z: building.z,
        kind: building.kind,
        height: building.height,
      })),
      gardens: plan.gardens.length,
      paths: plan.paths.length,
    },
    canUndo: options.canUndo ?? false,
    canRedo: options.canRedo ?? false,
    sim: inspectWorldSim(worldSim),
    manifest: VILLAGE_MANIFEST_PATH,
  };
}

export function parseVillageSessionActions(
  raw: unknown
): VillageSessionAction[] | null {
  if (!Array.isArray(raw)) return null;
  const actions: VillageSessionAction[] = [];
  for (const entry of raw) {
    const action = parseVillageSessionAction(entry);
    if (!action) return null;
    actions.push(action);
  }
  return actions;
}

export function villageSimSidecarPath(stateFilePath: string): string {
  return `${stateFilePath}.sim.json`;
}

export function parseVillageSimSidecar(raw: unknown): VillageSimSidecar | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (record.v !== 1) return null;
  if (typeof record.simSeed !== "number" || !Number.isFinite(record.simSeed)) {
    return null;
  }
  if (!isVillagerSpecies(record.westSpecies) || !isVillagerSpecies(record.eastSpecies)) {
    return null;
  }
  if (!isCohortPresetId(record.cohort)) return null;
  if (
    typeof record.elapsedSeconds !== "number" ||
    !Number.isFinite(record.elapsedSeconds) ||
    record.elapsedSeconds < 0
  ) {
    return null;
  }
  return {
    v: 1,
    simSeed: Math.floor(record.simSeed),
    westSpecies: record.westSpecies,
    eastSpecies: record.eastSpecies,
    cohort: record.cohort,
    elapsedSeconds: record.elapsedSeconds,
  };
}

function parseVillageSessionAction(raw: unknown): VillageSessionAction | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const type = record.type;
  switch (type) {
    case "paint_terrain": {
      if (!isIntegerCoordinate(record.x) || !isIntegerCoordinate(record.z)) {
        return null;
      }
      if (typeof record.kind !== "string" || !PAINTABLE_TERRAIN_KINDS.has(record.kind)) {
        return null;
      }
      return {
        type,
        x: record.x,
        z: record.z,
        kind: record.kind as PaintableTerrainKind,
      };
    }
    case "place":
    case "erase":
    case "toggle_tree": {
      if (!isIntegerCoordinate(record.x) || !isIntegerCoordinate(record.z)) {
        return null;
      }
      return { type, x: record.x, z: record.z };
    }
    case "undo":
    case "redo":
      return { type };
    case "reset": {
      const action: Extract<VillageSessionAction, { type: "reset" }> = {
        type: "reset",
      };
      if (record.seed !== undefined) {
        if (typeof record.seed !== "number" || !Number.isFinite(record.seed)) {
          return null;
        }
        action.seed = Math.floor(record.seed);
      }
      if (record.westSpecies !== undefined) {
        if (!isVillagerSpecies(record.westSpecies)) return null;
        action.westSpecies = record.westSpecies;
      }
      if (record.eastSpecies !== undefined) {
        if (!isVillagerSpecies(record.eastSpecies)) return null;
        action.eastSpecies = record.eastSpecies;
      }
      if (record.cohort !== undefined) {
        if (!isCohortPresetId(record.cohort)) return null;
        action.cohort = record.cohort;
      }
      return action;
    }
    case "set_cohort": {
      if (!isCohortPresetId(record.preset)) return null;
      return { type, preset: record.preset };
    }
    case "set_species": {
      const action: Extract<VillageSessionAction, { type: "set_species" }> = {
        type: "set_species",
      };
      if (record.westSpecies !== undefined) {
        if (!isVillagerSpecies(record.westSpecies)) return null;
        action.westSpecies = record.westSpecies;
      }
      if (record.eastSpecies !== undefined) {
        if (!isVillagerSpecies(record.eastSpecies)) return null;
        action.eastSpecies = record.eastSpecies;
      }
      return action;
    }
    case "step_sim": {
      if (!isFiniteSeconds(record.seconds)) return null;
      return { type, seconds: record.seconds };
    }
    default:
      return null;
  }
}

export class VillageSession {
  private world: VillageWorld;
  private worldSim: WorldSimState;
  private seed: number;
  private simSeed: number;
  private cohort: CohortPresetId;
  private westSpecies: VillagerSpecies;
  private eastSpecies: VillagerSpecies;

  constructor(options: VillageSessionOptions = {}) {
    const seed = options.seed ?? DEFAULT_VILLAGE_WORLD_SEED;
    this.world = options.worldState
      ? createVillageWorldFromState(options.worldState)
      : createVillageWorld(seed);
    this.seed = options.worldState?.seed ?? seed;
    this.simSeed =
      options.simSeed ?? (options.seed !== undefined ? options.seed : DEFAULT_VILLAGE_SIM_SEED);
    this.cohort = options.cohort ?? VILLAGE_DEFAULT_COHORT;
    this.westSpecies = options.westSpecies ?? VILLAGE_WEST_SPECIES;
    this.eastSpecies = options.eastSpecies ?? VILLAGE_EAST_SPECIES;
    this.worldSim = createWorldSim({
      seed: this.simSeed,
      westSpecies: this.westSpecies,
      eastSpecies: this.eastSpecies,
    });
  }

  getSeed(): number {
    return this.seed;
  }

  getSimSeed(): number {
    return this.simSeed;
  }

  getCohort(): CohortPresetId {
    return this.cohort;
  }

  getWestSpecies(): VillagerSpecies {
    return this.westSpecies;
  }

  getEastSpecies(): VillagerSpecies {
    return this.eastSpecies;
  }

  captureSimSidecar(): VillageSimSidecar {
    return {
      v: 1,
      simSeed: this.simSeed,
      westSpecies: this.westSpecies,
      eastSpecies: this.eastSpecies,
      cohort: this.cohort,
      elapsedSeconds: this.worldSim.elapsedSeconds,
    };
  }

  restoreSimSidecar(sidecar: VillageSimSidecar): boolean {
    const parsed = parseVillageSimSidecar(sidecar);
    if (!parsed) return false;
    this.simSeed = parsed.simSeed;
    this.westSpecies = parsed.westSpecies;
    this.eastSpecies = parsed.eastSpecies;
    this.cohort = parsed.cohort;
    this.worldSim = createWorldSim({
      seed: this.simSeed,
      westSpecies: this.westSpecies,
      eastSpecies: this.eastSpecies,
    });
    this.stepSim(parsed.elapsedSeconds);
    return true;
  }

  getSimState(): WorldSimState {
    return this.worldSim;
  }

  getWorldState(): VillageWorldState {
    return this.world.getState();
  }

  setCohort(preset: CohortPresetId): boolean {
    if (!isCohortPresetId(preset)) return false;
    this.cohort = preset;
    return true;
  }

  setSpecies(westSpecies?: VillagerSpecies, eastSpecies?: VillagerSpecies): boolean {
    const nextWest = westSpecies ?? this.westSpecies;
    const nextEast = eastSpecies ?? this.eastSpecies;
    if (!isVillagerSpecies(nextWest) || !isVillagerSpecies(nextEast)) return false;
    this.westSpecies = nextWest;
    this.eastSpecies = nextEast;
    this.worldSim = createWorldSim({
      seed: this.simSeed,
      westSpecies: this.westSpecies,
      eastSpecies: this.eastSpecies,
    });
    return true;
  }

  reset(seed?: number): void {
    if (typeof seed === "number" && Number.isFinite(seed)) {
      this.seed = Math.floor(seed);
      this.simSeed = this.seed;
    }
    this.world = createVillageWorld(this.seed);
    this.worldSim = createWorldSim({
      seed: this.simSeed,
      westSpecies: this.westSpecies,
      eastSpecies: this.eastSpecies,
    });
  }

  paintTerrain(x: number, z: number, kind: PaintableTerrainKind): boolean {
    return this.world.paintTerrain(x, z, kind);
  }

  place(x: number, z: number): boolean {
    return this.world.place(x, z);
  }

  erase(x: number, z: number): boolean {
    return this.world.erase(x, z);
  }

  toggleTree(x: number, z: number): boolean {
    return this.world.toggleTree(x, z);
  }

  undo(): boolean {
    return this.world.undo();
  }

  redo(): boolean {
    return this.world.redo();
  }

  /** Steps the WorldSim by a number of seconds in fixed deterministic ticks. */
  stepSim(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    let remaining = seconds;
    while (remaining > 1e-9) {
      const dt = Math.min(VILLAGE_SIM_STEP_SECONDS, remaining);
      this.worldSim = stepWorldSim(this.worldSim, dt);
      remaining -= dt;
    }
  }

  applyAction(action: VillageSessionAction): boolean {
    switch (action.type) {
      case "paint_terrain":
        return this.paintTerrain(action.x, action.z, action.kind);
      case "place":
        return this.place(action.x, action.z);
      case "erase":
        return this.erase(action.x, action.z);
      case "toggle_tree":
        return this.toggleTree(action.x, action.z);
      case "undo":
        return this.undo();
      case "redo":
        return this.redo();
      case "reset": {
        if (action.cohort !== undefined) this.setCohort(action.cohort);
        if (action.westSpecies !== undefined || action.eastSpecies !== undefined) {
          this.setSpecies(action.westSpecies, action.eastSpecies);
        }
        this.reset(action.seed);
        return true;
      }
      case "set_cohort":
        return this.setCohort(action.preset);
      case "set_species":
        return this.setSpecies(action.westSpecies, action.eastSpecies);
      case "step_sim":
        this.stepSim(action.seconds);
        return true;
    }
  }

  applyActions(actions: readonly VillageSessionAction[]): VillageApplyResult {
    const results = actions.map((action) => this.applyAction(action));
    return {
      applied: results.filter(Boolean).length,
      results,
    };
  }

  inspect(): VillageSessionInspection {
    return inspectVillageSnapshot(this.world.getState(), this.worldSim, {
      cohort: this.cohort,
      canUndo: this.world.canUndo(),
      canRedo: this.world.canRedo(),
    });
  }

  /** Same SerializedVillage v1 JSON used by localStorage `blocks.village.v1`. */
  serialize(): string {
    return serializeVillageState(this.world.getState());
  }

  loadSerialized(raw: string): boolean {
    const state = deserializeVillageState(raw);
    if (!state) return false;
    this.world = createVillageWorldFromState(state);
    this.seed = state.seed;
    this.simSeed = state.seed;
    this.worldSim = createWorldSim({
      seed: this.simSeed,
      westSpecies: this.westSpecies,
      eastSpecies: this.eastSpecies,
    });
    return true;
  }
}

export function createVillageSession(
  options: VillageSessionOptions = {}
): VillageSession {
  return new VillageSession(options);
}
