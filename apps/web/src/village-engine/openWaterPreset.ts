/**
 * Blank Open Water starter layout for the local 24×24 `/village` settlement.
 *
 * Every cell starts as open water at sea level with no buildings, trees,
 * stairs, bridges, cliffs or waterfalls, so the user designs the land from
 * scratch using the Land, Homes, Paths and Clear tools.
 *
 * Pure data + pure helpers (zero DOM / Three.js imports).
 */

import type { TerrainCell } from "./world";

export const OPEN_WATER_PRESET_ID = "open-water" as const;
export type OpenWaterPresetId = typeof OPEN_WATER_PRESET_ID;

export const OPEN_WATER_SIZE = 24;
export const OPEN_WATER_HILL_HEIGHT = 1.65;
export const OPEN_WATER_WATER_HEIGHT = -0.05;

export function createOpenWaterTerrain(): TerrainCell[][] {
  return Array.from({ length: OPEN_WATER_SIZE }, () =>
    Array.from({ length: OPEN_WATER_SIZE }, () => ({
      kind: "water" as const,
      elevation: OPEN_WATER_WATER_HEIGHT,
    }))
  );
}
