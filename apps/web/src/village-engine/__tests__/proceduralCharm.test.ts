import { describe, expect, it } from "vitest";

import {
  blendWearWithCharm,
  resolveBuildingCharm,
} from "../buildings/procedural/proceduralCharm";

describe("proceduralCharm", () => {
  it("is deterministic per building id and kind", () => {
    const a = resolveBuildingCharm("cottage-3-4", "cottage", 2);
    const b = resolveBuildingCharm("cottage-3-4", "cottage", 2);
    const c = resolveBuildingCharm("cottage-3-5", "cottage", 2);
    expect(a).toEqual(b);
    expect(a.seed).not.toBe(c.seed);
  });

  it("raises wear floor from ambient age and overgrowth", () => {
    const charm = resolveBuildingCharm("workshop-1-1", "workshop", 0);
    const blended = blendWearWithCharm({ age: 0, overgrowth: 0 }, charm);
    expect(blended.age).toBeGreaterThanOrEqual(charm.ambientAge);
    expect(blended.overgrowth).toBeGreaterThanOrEqual(
      charm.ambientOvergrowth
    );
  });

  it("does not reduce sim wear above ambient", () => {
    const charm = resolveBuildingCharm("mill-2-2", "mill", 1);
    const blended = blendWearWithCharm(
      { age: 0.9, scorch: 0.2, overgrowth: 0.7 },
      charm
    );
    expect(blended.age).toBe(0.9);
    expect(blended.scorch).toBe(0.2);
    expect(blended.overgrowth).toBe(0.7);
  });
});