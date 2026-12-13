import { describe, expect, it } from "vitest";
import { createStarterVillage } from "@blocks/core";
import { cottageWear } from "@/components/village/cottageWear";

describe("cottage finishes", () => {
  it("keeps wear independent of ordering and transforms", () => {
    const cottages = Object.values(
      createStarterVillage("harbor_cove").buildings
    ).filter((b) => b.kind === "cottage");
    const profiles = cottages.map((b) => cottageWear(b.id));
    expect(new Set(profiles.map((p) => p.phase)).size).toBe(cottages.length);
    expect(new Set(profiles.map((p) => p.condition))).toEqual(
      new Set(["torn", "mended", "intact"])
    );
    expect(cottages.reverse().map((b) => cottageWear(b.id))).toEqual(
      profiles.reverse()
    );
  });

  it("leaves both selvedges intact and only cuts torn wool", () => {
    for (let i = 0; i < 128; i++) {
      const profile = cottageWear("home-" + i);
      expect(profile.tearAt).toBeGreaterThan(0.2);
      expect(profile.tearAt).toBeLessThan(0.8);
      expect(profile.tearDepth > 0).toBe(profile.condition === "torn");
      expect(profile.tearDepth).toBeLessThan(0.21);
    }
  });
});

it("holds the current cottage detail level while the camera settles", async () => {
  const { detailedCottage } = await import("@/components/village/VillageModelKit");
  expect(detailedCottage(145, true)).toBe(false);
  expect(detailedCottage(160, false)).toBe(false);
  expect(detailedCottage(180, false)).toBe(true);
  expect(detailedCottage(160, true)).toBe(true);
});
