import { describe, expect, it } from "vitest";

import {
  DEFAULT_VILLAGE_SEASON,
  SEASON_FROST_DENSITY,
  SEASON_REED_DENSITY,
  SEASON_TERRAIN_TINT,
  SEASON_WATER_TINT,
  createSeasonBlend,
  isVillageSeason,
  seasonValue,
  stepSeasonBlend,
} from "../seasonVisuals";

describe("season visual retint helpers", () => {
  it("keeps bloom neutral while retinting weather seasons", () => {
    expect(SEASON_TERRAIN_TINT.bloom).toBe("#ffffff");
    expect(SEASON_TERRAIN_TINT.high_water).not.toBe(SEASON_TERRAIN_TINT.bloom);
    expect(SEASON_TERRAIN_TINT.winter).not.toBe(SEASON_TERRAIN_TINT.bloom);
    expect(SEASON_WATER_TINT.high_water).not.toBe(SEASON_WATER_TINT.bloom);
    expect(SEASON_WATER_TINT.winter).not.toBe(SEASON_WATER_TINT.bloom);
    expect(SEASON_REED_DENSITY.high_water).toBeGreaterThan(
      SEASON_REED_DENSITY.bloom
    );
    expect(SEASON_FROST_DENSITY.winter).toBeGreaterThan(
      SEASON_FROST_DENSITY.bloom
    );
  });

  it("blends seasonal dressing values and normalizes winter", () => {
    const blend = createSeasonBlend();
    expect(seasonValue(blend, SEASON_FROST_DENSITY)).toBeCloseTo(0);
    stepSeasonBlend(blend, "winter", 10, 10);
    expect(blend.winter).toBeCloseTo(1, 3);
    expect(seasonValue(blend, SEASON_FROST_DENSITY)).toBeCloseTo(
      SEASON_FROST_DENSITY.winter,
      2
    );
    expect(seasonValue(blend, SEASON_REED_DENSITY)).toBeCloseTo(
      SEASON_REED_DENSITY.winter,
      2
    );
    expect(isVillageSeason(DEFAULT_VILLAGE_SEASON)).toBe(true);
    expect(isVillageSeason("monsoon")).toBe(false);
  });
});
