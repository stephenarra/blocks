/**
 * Shared seasonal presentation constants driven by `WorldSimState.season`.
 *
 * Pure data + tiny blend helpers so the mesh layer, atmosphere and building
 * wear dressing all read the same deterministic season weights without
 * allocating per frame.
 */

export type VillageSeason = "bloom" | "high_water" | "winter";

export const DEFAULT_VILLAGE_SEASON: VillageSeason = "bloom";

export interface SeasonBlend {
  bloom: number;
  highWater: number;
  winter: number;
}

export interface SeasonWeights {
  bloom: number;
  highWater: number;
  winter: number;
}

export function createSeasonBlend(): SeasonBlend {
  return { bloom: 1, highWater: 0, winter: 0 };
}

/** Eases the three season weights toward the active season in place. */
export function stepSeasonBlend(
  blend: SeasonBlend,
  season: VillageSeason,
  dt: number,
  rate = 1.6
): SeasonBlend {
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const blendFactor = 1 - Math.exp(-safeDt * rate);
  const targetBloom = season === "bloom" ? 1 : 0;
  const targetHighWater = season === "high_water" ? 1 : 0;
  const targetWinter = season === "winter" ? 1 : 0;
  blend.bloom += (targetBloom - blend.bloom) * blendFactor;
  blend.highWater += (targetHighWater - blend.highWater) * blendFactor;
  blend.winter += (targetWinter - blend.winter) * blendFactor;
  return blend;
}

/** Normalized scalar for a season-indexed lookup, rounded for readability. */
export function seasonValue(
  blend: SeasonWeights,
  values: Record<VillageSeason, number>
): number {
  return (
    blend.bloom * values.bloom +
    blend.highWater * values.high_water +
    blend.winter * values.winter
  );
}

/** Terrain vertex-color multiply tint. Bloom stays neutral (current look). */
export const SEASON_TERRAIN_TINT: Record<VillageSeason, string> = {
  bloom: "#ffffff",
  // Damp sage deepens the meadow pigment instead of greying it toward dirt.
  high_water: "#d6e5cf",
  // Cool frost-sage keeps grass green under winter light instead of bleaching cream.
  winter: "#dfeae7",
};

/**
 * Territory wash opacity multiplier. Weather seasons thin the teal/ochre grid
 * washes so the meadow, grass marks and buildings keep reading first.
 */
export const SEASON_TERRITORY_WASH_OPACITY: Record<VillageSeason, number> = {
  bloom: 1,
  high_water: 0.78,
  winter: 0.64,
};

export interface SeasonWashTint {
  /** Target pigment hue blended into the faction territory washes. */
  color: string;
  /** Blend amount at full season weight (0 keeps the base faction wash). */
  mix: number;
}

/**
 * Seasonal hue pulled into territory washes: bloom keeps the pure teal/ochre
 * faction identity, high water pulls toward damp meadow sage, and winter pulls
 * toward cool frosted slate so the washes never read as ochre dirt.
 */
export const SEASON_TERRITORY_WASH_TINT: Record<VillageSeason, SeasonWashTint> = {
  bloom: { color: "#ffffff", mix: 0 },
  high_water: { color: "#8fae94", mix: 0.24 },
  winter: { color: "#a9bac2", mix: 0.32 },
};

/** Road-wear wash opacity multiplier; weather thins trodden earth. */
export const SEASON_ROAD_WEAR_OPACITY: Record<VillageSeason, number> = {
  bloom: 1,
  high_water: 0.78,
  winter: 0.56,
};

/**
 * Seasonal hue for road wear: bloom keeps warm earth, high water pulls the
 * ochre toward damp meadow soil, and winter pulls toward cool stone so worn
 * lanes never bleach the island cream.
 */
export const SEASON_ROAD_WEAR_TINT: Record<VillageSeason, SeasonWashTint> = {
  bloom: { color: "#ffffff", mix: 0 },
  high_water: { color: "#8a9470", mix: 0.3 },
  winter: { color: "#aeb8b4", mix: 0.34 },
};

/** Water wash color: deeper slate in high water, paler icy wash in winter. */
export const SEASON_WATER_TINT: Record<VillageSeason, string> = {
  bloom: "#5a9eaa",
  high_water: "#4a7d8c",
  winter: "#8aadc0",
};

export const SEASON_WATER_OPACITY_OFFSET: Record<VillageSeason, number> = {
  bloom: 0,
  high_water: 0.035,
  winter: -0.025,
};

export const SEASON_WATER_FLOW_SPEED: Record<VillageSeason, number> = {
  bloom: 1,
  high_water: 1.22,
  winter: 0.78,
};

export const SEASON_SWAY_SCALE: Record<VillageSeason, number> = {
  bloom: 1,
  high_water: 1.16,
  winter: 0.62,
};

export const SEASON_WIND_SCALE: Record<VillageSeason, number> = {
  bloom: 1,
  high_water: 1.08,
  winter: 1.2,
};

export const SEASON_FLOWER_DENSITY: Record<VillageSeason, number> = {
  bloom: 1,
  high_water: 0.45,
  winter: 0,
};

export const SEASON_REED_DENSITY: Record<VillageSeason, number> = {
  bloom: 0.22,
  high_water: 1,
  winter: 0.4,
};

export const SEASON_FROST_DENSITY: Record<VillageSeason, number> = {
  bloom: 0,
  high_water: 0.12,
  winter: 1,
};

export const SEASON_OVERGROWTH_BIAS: Record<VillageSeason, number> = {
  bloom: 0.1,
  high_water: 0.28,
  winter: 0.03,
};

export function isVillageSeason(value: unknown): value is VillageSeason {
  return value === "bloom" || value === "high_water" || value === "winter";
}
