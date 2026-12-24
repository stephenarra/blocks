import { describe, expect, it } from "vitest";

import {
  VILLAGE_DAYS_PER_SEASON,
  VILLAGE_VISUAL_DAY_SECONDS,
  deriveVillagePresentation,
  parseVillageSeasonOverride,
  villageDayPhaseDusk,
} from "../presentationCalendar";

describe("deriveVillagePresentation", () => {
  it("cycles seasons from elapsed sim time", () => {
    const span = VILLAGE_VISUAL_DAY_SECONDS * VILLAGE_DAYS_PER_SEASON;
    const bloom = deriveVillagePresentation({ elapsedSeconds: 0 });
    expect(bloom.season).toBe("bloom");
    const highWater = deriveVillagePresentation({ elapsedSeconds: span });
    expect(highWater.season).toBe("high_water");
    const winter = deriveVillagePresentation({ elapsedSeconds: span * 2 });
    expect(winter.season).toBe("winter");
    const again = deriveVillagePresentation({ elapsedSeconds: span * 3 });
    expect(again.season).toBe("bloom");
  });

  it("keeps time of day fixed at day unless overridden", () => {
    const midday = deriveVillagePresentation({
      elapsedSeconds: VILLAGE_VISUAL_DAY_SECONDS * 0.5,
    });
    expect(midday.duskFactor).toBe(0);
    expect(midday.dayPhaseLabel).toBe("Day");

    const later = deriveVillagePresentation({
      elapsedSeconds: VILLAGE_VISUAL_DAY_SECONDS * 0.92,
    });
    expect(later.duskFactor).toBe(0);
    expect(later.dayPhaseLabel).toBe("Day");

    const night = deriveVillagePresentation({
      elapsedSeconds: VILLAGE_VISUAL_DAY_SECONDS * 0.5,
      timeOfDayOverride: "night",
    });
    expect(night.duskFactor).toBeGreaterThan(0.85);
    expect(night.dayPhaseLabel).toBe("Night");
  });

  it("respects autoAdvanceSeasons flag", () => {
    const span = VILLAGE_VISUAL_DAY_SECONDS * VILLAGE_DAYS_PER_SEASON;
    const locked = deriveVillagePresentation({
      elapsedSeconds: span * 2,
      autoAdvanceSeasons: false,
    });
    expect(locked.season).toBe("bloom");

    const progressing = deriveVillagePresentation({
      elapsedSeconds: span * 2,
      autoAdvanceSeasons: true,
    });
    expect(progressing.season).toBe("winter");
  });

  it("honors season override and environment cold", () => {
    const forced = deriveVillagePresentation({
      elapsedSeconds: 0,
      seasonOverride: "winter",
    });
    expect(forced.season).toBe("winter");
    expect(forced.seasonWeights.winter).toBe(1);

    const cold = deriveVillagePresentation({
      elapsedSeconds: 0,
      environmentFactors: { weather: "cold" },
    });
    expect(cold.season).toBe("winter");
  });

  it("deepens fog for rain and lifts dusk for timeOfDay", () => {
    const clear = deriveVillagePresentation({
      elapsedSeconds: VILLAGE_VISUAL_DAY_SECONDS * 0.5,
    });
    const rainy = deriveVillagePresentation({
      elapsedSeconds: VILLAGE_VISUAL_DAY_SECONDS * 0.5,
      environmentFactors: { weather: "rain" },
    });
    expect(rainy.fogNearScale).toBeLessThan(clear.fogNearScale);

    const dusk = deriveVillagePresentation({
      elapsedSeconds: VILLAGE_VISUAL_DAY_SECONDS * 0.5,
      environmentFactors: { timeOfDay: "dusk" },
    });
    expect(dusk.duskFactor).toBeGreaterThan(0.7);
  });
});

describe("villageDayPhaseDusk", () => {
  it("is stable at noon and midnight", () => {
    expect(villageDayPhaseDusk(0.5)).toBe(0);
    expect(villageDayPhaseDusk(0.95)).toBeGreaterThan(0.9);
  });
});

describe("parseVillageSeasonOverride", () => {
  it("accepts aliases", () => {
    expect(parseVillageSeasonOverride("winter")).toBe("winter");
    expect(parseVillageSeasonOverride("high-water")).toBe("high_water");
    expect(parseVillageSeasonOverride("bogus")).toBeNull();
  });
});