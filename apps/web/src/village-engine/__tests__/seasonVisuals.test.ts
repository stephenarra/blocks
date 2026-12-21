import { describe, expect, it } from "vitest";

import {
  DEFAULT_VILLAGE_SEASON,
  SEASON_ROAD_WEAR_OPACITY,
  SEASON_ROAD_WEAR_TINT,
  SEASON_TERRAIN_TINT,
  SEASON_TERRITORY_WASH_OPACITY,
  SEASON_TERRITORY_WASH_TINT,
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
    expect(SEASON_TERRITORY_WASH_TINT.bloom.mix).toBe(0);
    expect(SEASON_TERRITORY_WASH_TINT.high_water.mix).toBeGreaterThan(0);
    expect(SEASON_TERRITORY_WASH_TINT.winter.mix).toBeGreaterThan(0);
    expect(SEASON_ROAD_WEAR_TINT.bloom.mix).toBe(0);
    expect(SEASON_ROAD_WEAR_TINT.high_water.mix).toBeGreaterThan(0);
    expect(SEASON_ROAD_WEAR_TINT.winter.mix).toBeGreaterThan(0);
  });

  it("thins territory washes in high water and winter", () => {
    expect(SEASON_TERRITORY_WASH_OPACITY.bloom).toBe(1);
    expect(SEASON_TERRITORY_WASH_OPACITY.high_water).toBeLessThan(1);
    expect(SEASON_TERRITORY_WASH_OPACITY.winter).toBeLessThan(
      SEASON_TERRITORY_WASH_OPACITY.high_water
    );
    expect(SEASON_ROAD_WEAR_OPACITY.bloom).toBe(1);
    expect(SEASON_ROAD_WEAR_OPACITY.high_water).toBeLessThan(1);
    expect(SEASON_ROAD_WEAR_OPACITY.winter).toBeLessThan(
      SEASON_ROAD_WEAR_OPACITY.high_water
    );

    const blend = createSeasonBlend();
    expect(seasonValue(blend, SEASON_TERRITORY_WASH_OPACITY)).toBeCloseTo(1);
    stepSeasonBlend(blend, "winter", 10, 10);
    expect(blend.winter).toBeCloseTo(1, 3);
    expect(seasonValue(blend, SEASON_TERRITORY_WASH_OPACITY)).toBeCloseTo(
      SEASON_TERRITORY_WASH_OPACITY.winter,
      2
    );
    expect(isVillageSeason(DEFAULT_VILLAGE_SEASON)).toBe(true);
    expect(isVillageSeason("monsoon")).toBe(false);
  });
});
