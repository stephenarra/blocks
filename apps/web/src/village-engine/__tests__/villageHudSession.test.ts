import { describe, expect, it } from "vitest";

import { formatVillageSearch } from "../villageHudSession";

describe("villageHudSession", () => {
  it("builds minimal village URLs with optional seed and hud", () => {
    expect(formatVillageSearch({})).toBe("");
    expect(formatVillageSearch({ layout: "cliffside-harbor" })).toBe("");
    expect(
      formatVillageSearch({
        layout: "cliffside-harbor",
        seed: 99,
        hudHidden: true,
      })
    ).toBe("?seed=99&hud=0");
  });
});