/**
 * Map-level / civilization-scoped village simulation types.
 * Zero-UI, deterministic, runtime-agnostic.
 */

import type { VillageMistState } from "../sim/mist";

export type MacroSeason = "spring" | "summer" | "autumn" | "winter";

export type MacroEventKind =
  | "calm"
  | "pale_mist"
  | "trade_boat"
  | "lantern_feast";

export type MacroBuildingKind =
  | "cottage"
  | "hearth"
  | "garden"
  | "dock"
  | "store"
  | "workshop"
  | "lantern"
  | "landmark";

export type MacroDistrictKind =
  | "hamlet"
  | "market_terrace"
  | "harbor_quarter"
  | "lantern_walk"
  | "cliff_lookout";

export type MacroInfrastructureKind = "cobble" | "cliff_step";

export interface MacroInfrastructureCell {
  x: number;
  z: number;
  kind: MacroInfrastructureKind;
}

export type MacroEraProjectKind =
  | "beacon"
  | "pavilion"
  | "observatory"
  | "shrine";

export interface MacroEraProject {
  id: string;
  era: number;
  kind: MacroEraProjectKind;
  x: number;
  z: number;
  stage: number;
  progress: number;
}

export interface MacroDistrict {
  id: string;
  kind: MacroDistrictKind;
  label: string;
  x: number;
  z: number;
  radius: number;
  buildingIds: string[];
}

export interface MacroGhost {
  id: string;
  kind: MacroBuildingKind;
  x: number;
  z: number;
  ttlSeconds: number;
  maxTtlSeconds: number;
}

export interface MacroBuilding {
  id: string;
  kind: MacroBuildingKind;
  x: number;
  z: number;
  /** Growth tier: 0 = camp/seed, 1 = cottage/working, 2 = lodge/thriving, 3 = landmark */
  tier: number;
  /** 0..1 structural freshness (weathered by age & mist, restored by renewal) */
  condition: number;
  /** Accumulated age in simulation seconds */
  ageSeconds: number;
  /** True for player-placed or starter structures that should not be auto-removed */
  pinned: boolean;
  /** Deterministic visual variety index (0..2) */
  variant?: number;
  /** Kind of emergent district containing this building, if any */
  districtKind?: MacroDistrictKind;
}

export type MacroResidentMood = "wandering" | "chatting" | "warming" | "exploring";

export interface MacroResident {
  id: string;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  speed: number;
  mood: MacroResidentMood;
  moodTimerSeconds: number;
  /** Personality lean (0..1) used only for charming ambient wandering */
  warmthAffinity: number;
  wanderAffinity: number;
  /** Seconds spent pinched between buildings or unable to make progress */
  stuckSeconds?: number;
}

export interface MacroLedger {
  food: number;
  wood: number;
  prosperity: number;
  morale: number;
}

export interface MacroFields {
  readonly size: number;
  /** 0..1 warmth radiating from cottages, hearths, lanterns */
  warmth: Float32Array;
  /** 0..1 desire paths / traffic intensity along corridors between buildings */
  traffic: Float32Array;
  /** 0..1 soil fertility (regenerates with rain/spring, spent by gardens) */
  fertility: Float32Array;
  /** 0..1 color-draining Pale Mist density sampled per tile */
  mist: Float32Array;
}

export interface MacroActiveEvent {
  kind: MacroEventKind;
  startedAtSeconds: number;
  endsAtSeconds: number;
  intensity: number;
}

export interface MacroLogEntry {
  timeSeconds: number;
  kind: "sprout" | "upgrade" | "renew" | "decay" | "relocate" | "clear" | "arrive" | "era" | "event" | "season";
  message: string;
}

export type MacroWorldAction =
  | { kind: "clear"; id: string; buildingKind: MacroBuildingKind; x: number; z: number }
  | {
      kind: "relocate";
      id: string;
      buildingKind: MacroBuildingKind;
      fromX: number;
      fromZ: number;
      toX: number;
      toZ: number;
    }
  | { kind: "sprout"; id: string; buildingKind: MacroBuildingKind; x: number; z: number };

export type MacroDirectiveKind =
  | "wander"
  | "gather_hearth"
  | "visit_dock"
  | "shelter_mist"
  | "clear_site";

export interface MacroDirective {
  id: string;
  kind: MacroDirectiveKind;
  targetX: number;
  targetZ: number;
  radius: number;
  /** 0..1 urgency guiding how strongly the micro layer follows this directive */
  weight: number;
  /** Optional building id (e.g. for clear_site) */
  buildingId?: string;
}

export interface MacroVillageState {
  seed: number;
  gridSize: number;
  timeSeconds: number;
  tick: number;
  season: MacroSeason;
  seasonProgress: number;
  era: number;
  nextEraAtProsperity: number;
  changeCount: number;
  ledger: MacroLedger;
  buildings: MacroBuilding[];
  districts: MacroDistrict[];
  ghosts: MacroGhost[];
  residents: MacroResident[];
  fields: MacroFields;
  mist: VillageMistState;
  activeEvent: MacroActiveEvent;
  nextEventAtSeconds: number;
  nextBuildingSeq: number;
  nextResidentSeq: number;
  nextGrowthAtSeconds: number;
  layoutScore: number;
  log: MacroLogEntry[];
  /** Optional gridSize*gridSize mask: 0 = unbuildable/water, 1 = lowland, 2 = cliff shelf */
  buildableMask?: Uint8Array;
  infrastructure?: MacroInfrastructureCell[];
  activeProject?: MacroEraProject;
  pendingWorldActions?: MacroWorldAction[];
  directives?: MacroDirective[];
}

export interface MacroStepSummary {
  timeSeconds: number;
  season: MacroSeason;
  era: number;
  changeCount: number;
  activeEvent: MacroEventKind;
  eventIntensity: number;
  buildingCount: number;
  districts: MacroDistrict[];
  ghostCount: number;
  residentCount: number;
  layoutScore: number;
  averageTier: number;
  averageCondition: number;
  mistBankCount: number;
  maxMistIntensity: number;
  ledger: MacroLedger;
  recentLog: MacroLogEntry[];
  activeProject?: MacroEraProject;
  infrastructureCount?: number;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/** Deterministic uint32 hash returning a float in [0, 1). */
export function macroHash01(seed: number, salt: number): number {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(salt | 0, 0x85ebca77)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h / 4294967296;
}
