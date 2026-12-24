import { describe, expect, it } from "vitest";

import {
  createVillageMoodSample,
  sampleVillageMood,
  villageGoldAmount,
} from "../mood";
import { createSeasonBlend } from "../seasonVisuals";

describe("village mood table", () => {
  it("keeps bloom daylight on the paper key and dusk on lamplit slate", () => {
    const bloom = createSeasonBlend();
    const day = sampleVillageMood(0, bloom);
    const night = sampleVillageMood(1, bloom);
    expect(day.bg).toBe("#f3eee3");
    expect(day.sun).toBe("#fff2dc");
    expect(day.gold).toBe(0);
    expect(night.bg).toBe("#2c2732");
    expect(night.dusk).toBe(1);
    expect(night.sunIntensity).toBeLessThan(day.sunIntensity);
  });

  it("passes through a warmer golden hour between day and dusk", () => {
    expect(villageGoldAmount(0)).toBe(0);
    expect(villageGoldAmount(1)).toBe(0);
    expect(villageGoldAmount(0.4)).toBeGreaterThan(0.7);
    const gold = sampleVillageMood(0.4, createSeasonBlend());
    expect(gold.gold).toBeGreaterThan(0.7);
    expect(gold.sun).not.toBe("#fff2dc");
    expect(gold.sun).not.toBe("#b7b6e6");
    expect(gold.bg).not.toBe("#2c2732");
    expect(gold.bg).not.toBe("#f3eee3");
  });

  it("tints daytime weather from the season weights without leaving dusk", () => {
    const highWater = createSeasonBlend();
    highWater.bloom = 0;
    highWater.highWater = 1;
    const wet = sampleVillageMood(0, highWater);
    expect(wet.bg).toBe("#e6eeeb");
    const duskWet = sampleVillageMood(1, highWater);
    expect(duskWet.bg).toBe("#2c2732");
  });

  it("writes into a reused sample object", () => {
    const out = createVillageMoodSample();
    const result = sampleVillageMood(0.5, createSeasonBlend(), out);
    expect(result).toBe(out);
    expect(Number.isFinite(out.sunIntensity)).toBe(true);
  });
});
