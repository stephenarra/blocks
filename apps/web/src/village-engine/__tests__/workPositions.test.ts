import { describe, expect, it } from "vitest";

import {
  allocateVillageWorkPositions,
  type VillageWorkPositionClaim,
} from "../workPositions";

describe("shared village work-position allocation", () => {
  it("gives overlapping claims distinct primary cells in stable site order", () => {
    const claims: VillageWorkPositionClaim[] = [
      {
        siteId: "garden:2,2",
        candidates: [
          { x: 1, z: 2 },
          { x: 2, z: 3 },
          { x: 3, z: 2 },
        ],
      },
      {
        siteId: "garden:1,2",
        candidates: [
          { x: 1, z: 2 },
          { x: 2, z: 3 },
        ],
      },
      {
        siteId: "garden:3,2",
        candidates: [
          { x: 1, z: 2 },
          { x: 3, z: 2 },
          { x: 2, z: 3 },
        ],
      },
    ];
    const before = JSON.stringify(claims);
    const first = allocateVillageWorkPositions(claims);
    const reversed = allocateVillageWorkPositions([...claims].reverse());
    expect(JSON.stringify(claims)).toBe(before);
    expect(first).toEqual(reversed);
    expect(first.map((allocation) => allocation.siteId)).toEqual([
      "garden:1,2",
      "garden:2,2",
      "garden:3,2",
    ]);
    expect(first.map((allocation) => allocation.cells[0])).toEqual([
      { x: 1, z: 2 },
      { x: 2, z: 3 },
      { x: 3, z: 2 },
    ]);
    for (const allocation of first) {
      expect(allocation.cells).toHaveLength(
        new Set(allocation.cells.map((cell) => `${cell.x},${cell.z}`)).size
      );
    }
  });

  it("keeps every ordered fallback candidate and clones cells for layout input", () => {
    const claims: VillageWorkPositionClaim[] = [
      {
        siteId: "garden:b",
        candidates: [
          { x: 4, z: 4 },
          { x: 4, z: 4 },
          { x: 5, z: 4 },
        ],
      },
      {
        siteId: "garden:a",
        candidates: [{ x: 4, z: 4 }],
      },
    ];
    const allocations = allocateVillageWorkPositions(claims);
    expect(allocations.map((allocation) => allocation.siteId)).toEqual([
      "garden:a",
      "garden:b",
    ]);
    expect(allocations[0]!.cells).toEqual([{ x: 4, z: 4 }]);
    expect(allocations[1]!.cells).toEqual([
      { x: 5, z: 4 },
      { x: 4, z: 4 },
    ]);
    (allocations[1]!.cells[0] as { x: number; z: number }).x = 99;
    expect(claims[0]!.candidates[2]).toEqual({ x: 5, z: 4 });
  });

  it("falls back to the shared candidate when no distinct reachable cell exists", () => {
    const allocations = allocateVillageWorkPositions([
      { siteId: "garden:a", candidates: [{ x: 1, z: 1 }] },
      { siteId: "garden:b", candidates: [{ x: 1, z: 1 }] },
      { siteId: "garden:empty", candidates: [] },
    ]);
    expect(allocations).toEqual([
      { siteId: "garden:a", cells: [{ x: 1, z: 1 }] },
      { siteId: "garden:b", cells: [{ x: 1, z: 1 }] },
      { siteId: "garden:empty", cells: [] },
    ]);
  });
});
