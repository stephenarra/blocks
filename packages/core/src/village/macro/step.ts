/**
 * Single entry point for the map-level settlement simulation.
 */

import { createVillageMistState, stepVillageMist } from "../sim/mist";
import { computeMacroDirectives, stepMacroAmbientResidents } from "./ambient";
import { detectMacroDistricts } from "./districts";
import { stepMacroClockAndEvents, stepMacroEconomyAndBuildings } from "./evolution";
import { buildWarmthSourcesFromBuildings, createMacroFields, updateMacroFields } from "./fields";
import {
  macroHash01,
  type MacroBuilding,
  type MacroBuildingKind,
  type MacroResident,
  type MacroStepSummary,
  type MacroVillageState,
} from "./types";

export interface CreateMacroVillageOptions {
  seed?: number;
  gridSize?: number;
  residentCount?: number;
  buildings?: Array<{ id: string; kind: MacroBuildingKind; x: number; z: number; pinned?: boolean }>;
}

export function createMacroVillage(options: CreateMacroVillageOptions = {}): MacroVillageState {
  const seed = options.seed ?? 42;
  const gridSize = options.gridSize ?? 24;
  const residentCount = options.residentCount ?? 8;

  const buildings: MacroBuilding[] =
    options.buildings && options.buildings.length > 0
      ? options.buildings.map((b) => ({
          id: b.id,
          kind: b.kind,
          x: b.x,
          z: b.z,
          tier: 1,
          condition: 1,
          ageSeconds: 0,
          pinned: b.pinned ?? true,
        }))
      : [
          { id: "hearth-0", kind: "hearth", x: 12, z: 12, tier: 1, condition: 1, ageSeconds: 0, pinned: true },
          { id: "cottage-0", kind: "cottage", x: 9, z: 11, tier: 1, condition: 1, ageSeconds: 0, pinned: true },
          { id: "cottage-1", kind: "cottage", x: 15, z: 11, tier: 1, condition: 1, ageSeconds: 0, pinned: true },
          { id: "garden-0", kind: "garden", x: 10, z: 15, tier: 1, condition: 1, ageSeconds: 0, pinned: true },
          { id: "store-0", kind: "store", x: 14, z: 14, tier: 1, condition: 1, ageSeconds: 0, pinned: true },
          { id: "dock-0", kind: "dock", x: 12, z: 20, tier: 1, condition: 1, ageSeconds: 0, pinned: true },
        ];

  const residents: MacroResident[] = [];
  for (let i = 0; i < residentCount; i++) {
    const x = 9 + macroHash01(seed, 100 + i * 7) * 6;
    const z = 10 + macroHash01(seed, 200 + i * 11) * 6;
    residents.push({
      id: `resident-${i}`,
      x,
      z,
      targetX: x,
      targetZ: z,
      speed: 0.9 + macroHash01(seed, 300 + i * 13) * 0.65,
      mood: "wandering",
      moodTimerSeconds: 1 + macroHash01(seed, 400 + i * 17) * 2.5,
      warmthAffinity: 0.35 + macroHash01(seed, 500 + i * 19) * 0.55,
      wanderAffinity: 0.25 + macroHash01(seed, 600 + i * 23) * 0.65,
    });
  }

  return {
    seed,
    gridSize,
    timeSeconds: 0,
    tick: 0,
    season: "spring",
    seasonProgress: 0,
    era: 1,
    nextEraAtProsperity: 150,
    changeCount: 0,
    ledger: {
      food: 24,
      wood: 22,
      prosperity: 10,
      morale: 0.72,
    },
    buildings,
    districts: detectMacroDistricts(buildings),
    ghosts: [],
    residents,
    fields: createMacroFields(gridSize),
    mist: createVillageMistState({ firstSpawnSeconds: 12 }),
    activeEvent: {
      kind: "calm",
      startedAtSeconds: 0,
      endsAtSeconds: 18,
      intensity: 0,
    },
    nextEventAtSeconds: 18,
    nextBuildingSeq: 1,
    nextResidentSeq: residentCount,
    nextGrowthAtSeconds: 8,
    layoutScore: 0.7,
    log: [],
  };
}

/**
 * Sync player-placed / map-edited buildings into the macro simulation.
 * Keeps existing age/tier/condition for matching ids; adds new ones cleanly.
 */
export function syncMacroBuildings(
  state: MacroVillageState,
  external: ReadonlyArray<{ id: string; kind: MacroBuildingKind; x: number; z: number }>,
): void {
  const existingById = new Map(state.buildings.map((b) => [b.id, b]));
  const next: MacroBuilding[] = [];
  for (const ext of external) {
    const prev = existingById.get(ext.id);
    if (prev) {
      prev.x = ext.x;
      prev.z = ext.z;
      prev.kind = ext.kind;
      prev.pinned = true;
      next.push(prev);
      existingById.delete(ext.id);
    } else {
      next.push({
        id: ext.id,
        kind: ext.kind,
        x: ext.x,
        z: ext.z,
        tier: 0,
        condition: 1,
        ageSeconds: 0,
        pinned: true,
      });
    }
  }
  // Keep macro-sprouted (unpinned) buildings too
  for (const remaining of existingById.values()) {
    if (!remaining.pinned) {
      next.push(remaining);
    }
  }
  state.buildings = next;
}

export function stepMacroVillage(state: MacroVillageState, dt: number): void {
  const safeDt = Math.max(0, Math.min(2, Number.isFinite(dt) ? dt : 0));
  if (safeDt <= 0) return;

  state.timeSeconds += safeDt;
  state.tick += 1;

  // 1. Macro clock & events
  stepMacroClockAndEvents(state);

  // 2. Step The Pale Mist using building warmth sources
  const warmthSources = buildWarmthSourcesFromBuildings(state.buildings);
  const mistResult = stepVillageMist(state.mist, {
    dt: safeDt,
    elapsedSeconds: state.timeSeconds,
    tick: state.tick,
    seed: state.seed,
    worldSize: state.gridSize,
    sites: state.buildings.map((b) => ({ id: b.id, x: b.x, z: b.z })),
    warmthSources,
    spawnIntervalSeconds: state.activeEvent.kind === "pale_mist" ? 16 : 36,
  });
  state.mist = mistResult.state;

  // 3. Recompute map-level fields
  updateMacroFields(state.fields, state.buildings, state.mist, state.season, safeDt);

  // 4. Global economy & organic building evolution
  stepMacroEconomyAndBuildings(state, safeDt);

  // 5. Dumb ambient micro-layer residents
  stepMacroAmbientResidents(state, safeDt);

  // 6. Emit broad directives for the single live micro character layer
  state.directives = computeMacroDirectives(state);
}

export function getMacroSummary(state: MacroVillageState): MacroStepSummary {
  const count = state.buildings.length;
  let tierSum = 0;
  let condSum = 0;
  for (const b of state.buildings) {
    tierSum += b.tier;
    condSum += b.condition;
  }
  let maxMist = 0;
  for (const bank of state.mist.banks) {
    if (bank.intensity > maxMist) maxMist = bank.intensity;
  }
  return {
    timeSeconds: state.timeSeconds,
    season: state.season,
    era: state.era,
    changeCount: state.changeCount,
    activeEvent: state.activeEvent.kind,
    eventIntensity: state.activeEvent.intensity,
    buildingCount: count,
    districts: state.districts,
    ghostCount: state.ghosts.length,
    residentCount: state.residents.length,
    layoutScore: state.layoutScore,
    averageTier: count > 0 ? tierSum / count : 0,
    averageCondition: count > 0 ? condSum / count : 0,
    mistBankCount: state.mist.banks.length,
    maxMistIntensity: maxMist,
    ledger: { ...state.ledger },
    recentLog: state.log.slice(-5),
    activeProject: state.activeProject,
    infrastructureCount: state.infrastructure?.length ?? 0,
  };
}
