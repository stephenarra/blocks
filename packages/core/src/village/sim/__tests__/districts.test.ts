import { describe, expect, it } from "vitest";
import {
  deriveVillageDistricts,
  type VillageDistrictSiteInput,
} from "../districts";

describe("deriveVillageDistricts", () => {
  it("returns empty when fewer than 2 sites exist or none are within radius", () => {
    expect(deriveVillageDistricts([])).toEqual([]);
    expect(
      deriveVillageDistricts([{ id: "a", kind: "home", x: 0, y: 0 }])
    ).toEqual([]);
    expect(
      deriveVillageDistricts([
        { id: "a", kind: "home", x: 0, y: 0 },
        { id: "b", kind: "market", x: 10, y: 10 },
      ])
    ).toEqual([]);
  });

  it("groups nearby sites into deterministic districts regardless of input order", () => {
    const sites: VillageDistrictSiteInput[] = [
      { id: "h2", kind: "home", x: 2, y: 1, footfall: 2 },
      { id: "h1", kind: "home", x: 0, y: 0, footfall: 1 },
      { id: "m1", kind: "market", x: 12, y: 12, footfall: 5 },
      { id: "m2", kind: "market", x: 13, y: 12, footfall: 3 },
      { id: "solo", kind: "dock", x: 22, y: 2, footfall: 10 },
    ];

    const first = deriveVillageDistricts(sites);
    const reversed = deriveVillageDistricts([...sites].reverse());

    expect(first).toEqual(reversed);
    expect(first).toEqual([
      {
        id: "district:market:m1",
        kind: "market",
        centerX: 12.5,
        centerY: 12,
        siteIds: ["m1", "m2"],
        score: 10,
      },
      {
        id: "district:home:h1",
        kind: "home",
        centerX: 1,
        centerY: 0.5,
        siteIds: ["h1", "h2"],
        score: 5,
      },
    ]);
  });

  it("supports euclidean vs manhattan distance metrics and custom radius", () => {
    const diagonal: VillageDistrictSiteInput[] = [
      { id: "a", kind: "craft", x: 0, y: 0 },
      { id: "b", kind: "craft", x: 3, y: 3 },
    ];

    // Manhattan distance is 6 (> 4), Euclidean distance is ~4.24 (> 4)
    expect(deriveVillageDistricts(diagonal, { radius: 4, metric: "manhattan" })).toEqual([]);
    expect(deriveVillageDistricts(diagonal, { radius: 4, metric: "euclidean" })).toEqual([]);

    // Radius 5: Euclidean groups them (~4.24 <= 5), Manhattan still does not (6 > 5)
    expect(deriveVillageDistricts(diagonal, { radius: 5, metric: "manhattan" })).toEqual([]);
    expect(deriveVillageDistricts(diagonal, { radius: 5, metric: "euclidean" })).toHaveLength(1);
  });

  it("chooses dominant kind by footfall-weighted score with deterministic tie-breaking", () => {
    const weighted = deriveVillageDistricts([
      { id: "a", kind: "home", x: 0, y: 0, footfall: 0 },
      { id: "b", kind: "home", x: 1, y: 0, footfall: 0 },
      { id: "c", kind: "market", x: 2, y: 0, footfall: 5 },
    ]);
    expect(weighted[0]?.kind).toBe("market");

    const tied = deriveVillageDistricts([
      { id: "a", kind: "market", x: 0, y: 0 },
      { id: "b", kind: "craft", x: 1, y: 0 },
    ]);
    expect(tied[0]?.kind).toBe("craft");
  });
});
