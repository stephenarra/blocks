/**
 * Pure presentation clock: maps simulation elapsed time (and optional core
 * environment factors) into season, dusk and fog readouts for the live scene.
 *
 * Does not advance simulation or environment revision; presentation only.
 */

import type { VillageEnvironmentFactors } from "@blocks/core";

import {
  DEFAULT_VILLAGE_SEASON,
  VILLAGE_SEASONS,
  type VillageSeason,
} from "./seasonVisuals";

/** Sim-seconds for one visual day (dawn → day → dusk → night). */
export const VILLAGE_VISUAL_DAY_SECONDS = 240;

/** Visual days spent in each season before cycling bloom → high water → winter. */
export const VILLAGE_DAYS_PER_SEASON = 3;

const SEASON_LABEL: Record<VillageSeason, string> = {
  bloom: "Bloom",
  high_water: "High water",
  winter: "Winter",
};

const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

function seasonWeightsFor(season: VillageSeason): {
  bloom: number;
  highWater: number;
  winter: number;
} {
  return {
    bloom: season === "bloom" ? 1 : 0,
    highWater: season === "high_water" ? 1 : 0,
    winter: season === "winter" ? 1 : 0,
  };
}

function calendarSeason(elapsedSeconds: number): VillageSeason {
  const safe =
    Number.isFinite(elapsedSeconds) && elapsedSeconds >= 0 ? elapsedSeconds : 0;
  const dayIndex = Math.floor(safe / VILLAGE_VISUAL_DAY_SECONDS);
  const seasonIndex =
    Math.floor(dayIndex / VILLAGE_DAYS_PER_SEASON) % VILLAGE_SEASONS.length;
  return VILLAGE_SEASONS[seasonIndex]!;
}

/** Dusk amount 0..1 from position within the visual day. */
export function villageDayPhaseDusk(dayPhase: number): number {
  const t = clamp01(dayPhase);
  if (t < 0.08) return 1 - t / 0.08;
  if (t < 0.22) return smoothstep(0.08, 0.22, t) * 0.18;
  if (t < 0.68) return 0;
  if (t < 0.86) return smoothstep(0.68, 0.86, t);
  return 1;
}

function dayPhaseLabel(dayPhase: number, duskFactor: number): string {
  if (duskFactor > 0.82) return "Night";
  if (duskFactor > 0.45) return "Dusk";
  if (dayPhase < 0.22 && duskFactor > 0.05) return "Dawn";
  return "Day";
}

/** Manual visual time-of-day preset (does not auto-advance). */
export type VillageTimeOfDay = "dawn" | "day" | "dusk" | "night";

export const VILLAGE_TIMES_OF_DAY: readonly VillageTimeOfDay[] = [
  "dawn",
  "day",
  "dusk",
  "night",
];

const TIME_OF_DAY_DUSK: Record<VillageTimeOfDay, number> = {
  dawn: 0.14,
  day: 0,
  dusk: 0.68,
  night: 0.96,
};

const TIME_OF_DAY_PHASE: Record<VillageTimeOfDay, number> = {
  dawn: 0.14,
  day: 0.5,
  dusk: 0.79,
  night: 0.94,
};

export interface VillagePresentationInput {
  elapsedSeconds: number;
  environmentFactors?: VillageEnvironmentFactors;
  seasonOverride?: VillageSeason | null;
  /** Manual visual time of day; defaults to `"day"` (no automatic progression). */
  timeOfDayOverride?: VillageTimeOfDay | null;
  /** When false, season stays at `DEFAULT_VILLAGE_SEASON` unless overridden. Defaults to true. */
  autoAdvanceSeasons?: boolean;
}

export interface VillagePresentation {
  season: VillageSeason;
  seasonWeights: { bloom: number; highWater: number; winter: number };
  duskFactor: number;
  fogNearScale: number;
  fogFarScale: number;
  seasonLabel: string;
  dayPhaseLabel: string;
  /** Seconds into the current visual day (0 .. VILLAGE_VISUAL_DAY_SECONDS). */
  visualClockSeconds: number;
}

function applyFactorOverrides(
  factors: VillageEnvironmentFactors | undefined,
  base: VillagePresentation
): VillagePresentation {
  if (!factors || Object.keys(factors).length === 0) return base;
  let duskFactor = base.duskFactor;
  let season = base.season;
  let fogNearScale = base.fogNearScale;
  let fogFarScale = base.fogFarScale;

  if (factors.timeOfDay === "dusk") duskFactor = Math.max(duskFactor, 0.72);
  else if (factors.timeOfDay === "night") duskFactor = Math.max(duskFactor, 0.94);
  else if (factors.timeOfDay === "day") duskFactor = Math.min(duskFactor, 0.1);

  if (factors.weather === "rain") {
    fogNearScale *= 0.9;
    fogFarScale *= 0.88;
  } else if (factors.weather === "cold") {
    season = "winter";
  }

  const seasonWeights = seasonWeightsFor(season);
  const visualClockSeconds = base.visualClockSeconds;
  const dayPhase =
    visualClockSeconds / Math.max(VILLAGE_VISUAL_DAY_SECONDS, 1e-6);
  return {
    season,
    seasonWeights,
    duskFactor: clamp01(duskFactor),
    fogNearScale,
    fogFarScale,
    seasonLabel: SEASON_LABEL[season],
    dayPhaseLabel: dayPhaseLabel(dayPhase, duskFactor),
    visualClockSeconds,
  };
}

export function deriveVillagePresentation(
  input: VillagePresentationInput
): VillagePresentation {
  const elapsed =
    Number.isFinite(input.elapsedSeconds) && input.elapsedSeconds >= 0
      ? input.elapsedSeconds
      : 0;
  const timeOfDay: VillageTimeOfDay = input.timeOfDayOverride ?? "day";
  const dayPhase = TIME_OF_DAY_PHASE[timeOfDay];
  const visualClockSeconds = dayPhase * VILLAGE_VISUAL_DAY_SECONDS;
  const duskFactor = TIME_OF_DAY_DUSK[timeOfDay];

  const autoAdvanceSeasons = input.autoAdvanceSeasons ?? true;
  let season =
    input.seasonOverride ??
    (autoAdvanceSeasons ? calendarSeason(elapsed) : DEFAULT_VILLAGE_SEASON) ??
    DEFAULT_VILLAGE_SEASON;
  if (!VILLAGE_SEASONS.includes(season)) season = DEFAULT_VILLAGE_SEASON;

  const highWater = season === "high_water" ? 1 : 0;
  const winter = season === "winter" ? 1 : 0;
  let fogNearScale = 1 - highWater * 0.06 - winter * 0.02;
  let fogFarScale = 1 - highWater * 0.04;
  fogNearScale *= 1 - duskFactor * 0.08;
  fogFarScale *= 1 - duskFactor * 0.12;

  const base: VillagePresentation = {
    season,
    seasonWeights: seasonWeightsFor(season),
    duskFactor: clamp01(duskFactor),
    fogNearScale,
    fogFarScale,
    seasonLabel: SEASON_LABEL[season],
    dayPhaseLabel: dayPhaseLabel(dayPhase, duskFactor),
    visualClockSeconds,
  };

  return applyFactorOverrides(input.environmentFactors, base);
}

export function parseVillageSeasonOverride(
  raw: string | null | undefined
): VillageSeason | null {
  if (raw === null || raw === undefined) return null;
  const value = raw.trim().toLowerCase().replace(/-/g, "_");
  if (value.length === 0) return null;
  if (value === "highwater") return "high_water";
  for (const season of VILLAGE_SEASONS) {
    if (season === value) return season;
  }
  return null;
}