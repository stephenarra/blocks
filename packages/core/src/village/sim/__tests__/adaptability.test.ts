import { describe, expect, it } from "vitest";
import {
  DEFAULT_BLOCKAGE_DEMAND_THRESHOLD,
  DEFAULT_DEMOLISH_REFUND_RATIO,
  DEFAULT_DETOUR_MAX_RATIO,
  DEFAULT_MAX_TRACKED_BLOCKAGES,
  chooseAdaptationPlan,
  clearBlockageRecord,
  computeDemolishRefund,
  createBlockageTracker,
  findRelocationCandidate,
  recordBlockedJourney,
} from "../adaptability";

describe("adaptability", () => {
  describe("constants", () => {
    it("exports expected default thresholds and ratios", () => {
      expect(DEFAULT_BLOCKAGE_DEMAND_THRESHOLD).toBe(3);
      expect(DEFAULT_DETOUR_MAX_RATIO).toBe(2.0);
      expect(DEFAULT_DEMOLISH_REFUND_RATIO).toBe(0.5);
      expect(DEFAULT_MAX_TRACKED_BLOCKAGES).toBe(64);
    });
  });

  describe("blockage tracker", () => {
    it("records blocked journeys with sorted deterministic keys and increments count", () => {
      let tracker = createBlockageTracker();
      tracker = recordBlockedJourney(tracker, {
        fromId: "mill",
        toId: "bakery",
        blockerIds: ["wall-2", "wall-1", "wall-2"],
        tick: 10,
      });

      expect(Object.keys(tracker.records)).toEqual(["bakery->mill"]);
      expect(tracker.records["bakery->mill"]).toEqual({
        fromId: "bakery",
        toId: "mill",
        blockerIds: ["wall-1", "wall-2"],
        count: 1,
        lastTick: 10,
      });

      const next = recordBlockedJourney(tracker, {
        fromId: "bakery",
        toId: "mill",
        blockerIds: ["wall-1"],
        tick: 25,
      });

      // Original tracker remains unmutated
      expect(tracker.records["bakery->mill"]?.count).toBe(1);
      expect(next.records["bakery->mill"]).toEqual({
        fromId: "bakery",
        toId: "mill",
        blockerIds: ["wall-1"],
        count: 2,
        lastTick: 25,
      });
    });

    it("caps entries by evicting oldest lastTick, then lexicographically smallest key", () => {
      let tracker = createBlockageTracker();
      tracker = recordBlockedJourney(tracker, {
        fromId: "a",
        toId: "b",
        blockerIds: ["s1"],
        tick: 5,
        maxEntries: 2,
      });
      tracker = recordBlockedJourney(tracker, {
        fromId: "c",
        toId: "d",
        blockerIds: ["s2"],
        tick: 5,
        maxEntries: 2,
      });
      tracker = recordBlockedJourney(tracker, {
        fromId: "e",
        toId: "f",
        blockerIds: ["s3"],
        tick: 10,
        maxEntries: 2,
      });

      // "a->b" and "c->d" share tick 5, so lexicographically smallest ("a->b") is evicted
      expect(Object.keys(tracker.records).sort()).toEqual(["c->d", "e->f"]);

      const empty = recordBlockedJourney(tracker, {
        fromId: "x",
        toId: "y",
        blockerIds: [],
        tick: 20,
        maxEntries: 0,
      });
      expect(empty.records).toEqual({});
    });

    it("clears records regardless of endpoint order", () => {
      let tracker = createBlockageTracker();
      tracker = recordBlockedJourney(tracker, {
        fromId: "home",
        toId: "dock",
        blockerIds: ["shed"],
        tick: 12,
      });
      expect(Object.keys(tracker.records)).toEqual(["dock->home"]);

      const cleared = clearBlockageRecord(tracker, "home", "dock");
      expect(cleared.records).toEqual({});
      // Original tracker untouched
      expect(Object.keys(tracker.records)).toEqual(["dock->home"]);
      // Clearing missing key returns same tracker reference
      expect(clearBlockageRecord(cleared, "home", "dock")).toBe(cleared);
    });
  });

  describe("computeDemolishRefund", () => {
    it("floors the refunded materials, clamps >= 0, and handles NaN safely", () => {
      expect(computeDemolishRefund(5)).toBe(2);
      expect(computeDemolishRefund(10, 0.5)).toBe(5);
      expect(computeDemolishRefund(7, 0.3)).toBe(2);
      expect(computeDemolishRefund(0, 0.5)).toBe(0);
      expect(computeDemolishRefund(-10, 0.5)).toBe(0);
      expect(computeDemolishRefund(10, -0.5)).toBe(0);
      expect(computeDemolishRefund(Number.NaN, 0.5)).toBe(0);
      expect(computeDemolishRefund(10, Number.NaN)).toBe(0);
      expect(computeDemolishRefund(Number.POSITIVE_INFINITY, 0.5)).toBe(0);
    });
  });

  describe("chooseAdaptationPlan", () => {
    it("returns none with below_threshold when count < demandThreshold", () => {
      const plan = chooseAdaptationPlan({
        fromId: "home",
        toId: "well",
        directCost: 4,
        detourCost: 6,
        count: 2,
        blockers: [{ id: "fence-1", kind: "structure", buildCostMaterials: 4 }],
      });

      expect(plan).toEqual({ kind: "none", reason: "below_threshold" });
    });

    it("prefers Tier 1 detour_path when detour ratio <= maxDetourRatio", () => {
      const plan = chooseAdaptationPlan({
        fromId: "home",
        toId: "well",
        directCost: 5,
        detourCost: 10,
        count: 3,
        blockers: [{ id: "fence-1", kind: "structure", buildCostMaterials: 6 }],
      });

      expect(plan).toEqual({
        kind: "detour_path",
        fromId: "home",
        toId: "well",
        detourCost: 10,
        directCost: 5,
        reason: "detour_within_ratio",
      });
    });

    it("chooses Tier 2 clear_blocker when no detour exists or detour exceeds ratio", () => {
      const noDetour = chooseAdaptationPlan({
        fromId: "home",
        toId: "well",
        directCost: 5,
        detourCost: null,
        count: 3,
        blockers: [{ id: "shed-1", kind: "structure", buildCostMaterials: 9 }],
      });

      expect(noDetour).toEqual({
        kind: "clear_blocker",
        fromId: "home",
        toId: "well",
        blockerId: "shed-1",
        refundMaterials: 4,
        reason: "no_viable_detour",
      });

      const tooLongDetour = chooseAdaptationPlan({
        fromId: "home",
        toId: "well",
        directCost: 5,
        detourCost: 11,
        count: 4,
        blockers: [{ id: "shed-2", kind: "structure", buildCostMaterials: 8 }],
      });

      expect(tooLongDetour).toEqual({
        kind: "clear_blocker",
        fromId: "home",
        toId: "well",
        blockerId: "shed-2",
        refundMaterials: 4,
        reason: "no_viable_detour",
      });
    });

    it("respects playerTouched protection and never demolishes terrain or edge blockers", () => {
      const skipsProtected = chooseAdaptationPlan({
        fromId: "home",
        toId: "market",
        directCost: 4,
        detourCost: null,
        count: 5,
        blockers: [
          { id: "cliff-1", kind: "terrain" },
          { id: "edge-1", kind: "edge" },
          { id: "player-house", kind: "structure", playerTouched: true, buildCostMaterials: 10 },
          { id: "auto-shed", kind: "structure", playerTouched: false, buildCostMaterials: 6 },
        ],
      });

      expect(skipsProtected).toEqual({
        kind: "clear_blocker",
        fromId: "home",
        toId: "market",
        blockerId: "auto-shed",
        refundMaterials: 3,
        reason: "no_viable_detour",
      });

      const allProtected = chooseAdaptationPlan({
        fromId: "home",
        toId: "market",
        directCost: 4,
        detourCost: null,
        count: 5,
        blockers: [
          { id: "player-house", kind: "structure", playerTouched: true, buildCostMaterials: 10 },
          { id: "cliff-1", kind: "terrain" },
          { id: "edge-1", kind: "edge" },
        ],
      });

      expect(allProtected).toEqual({
        kind: "none",
        reason: "only_protected_or_terrain_blockers",
      });
    });

    it("falls through Tier 1 -> Tier 2 -> Tier 3 relocate_site when blockers are protected or terrain", () => {
      const plan = chooseAdaptationPlan({
        fromId: "home",
        toId: "garden-1",
        directCost: 4,
        detourCost: null,
        count: 4,
        blockers: [
          { id: "player-wall", kind: "structure", playerTouched: true, buildCostMaterials: 8 },
          { id: "cliff-1", kind: "terrain" },
          { id: "edge-1", kind: "edge" },
        ],
        isolatedSite: {
          siteId: "garden-1",
          fromNodeId: "n_0_0",
          x: 0,
          y: 0,
          candidates: [
            { nodeId: "n_2_1", x: 2, y: 1, reachable: true, occupied: false },
            { nodeId: "n_1_2", x: 1, y: 2, reachable: true, occupied: false },
            { nodeId: "n_1_0", x: 1, y: 0, reachable: false, occupied: false },
            { nodeId: "n_0_1", x: 0, y: 1, reachable: true, occupied: true },
          ],
          maxDistance: 5,
        },
      });

      expect(plan).toEqual({
        kind: "relocate_site",
        siteId: "garden-1",
        fromNodeId: "n_0_0",
        toNodeId: "n_1_2",
        distance: 3,
        reason: "isolated_site_relocated",
      });

      const noCandidate = chooseAdaptationPlan({
        fromId: "home",
        toId: "garden-1",
        directCost: 4,
        detourCost: null,
        count: 4,
        blockers: [{ id: "cliff-1", kind: "terrain" }],
        isolatedSite: {
          siteId: "garden-1",
          fromNodeId: "n_0_0",
          x: 0,
          y: 0,
          candidates: [
            { nodeId: "n_10_0", x: 10, y: 0, reachable: true, occupied: false },
          ],
        },
      });

      expect(noCandidate).toEqual({
        kind: "none",
        reason: "only_protected_or_terrain_blockers",
      });
    });
  });

  describe("findRelocationCandidate", () => {
    it("filters unreachable and occupied candidates, enforces maxDistance, and tie-breaks by nodeId", () => {
      const origin = { x: 2, y: 3 };

      expect(
        findRelocationCandidate(origin, [
          { nodeId: "unreachable", x: 2, y: 4, reachable: false, occupied: false },
          { nodeId: "occupied", x: 3, y: 3, reachable: true, occupied: true },
          { nodeId: "n_b", x: 4, y: 3, reachable: true, occupied: false },
          { nodeId: "n_a", x: 2, y: 5, reachable: true, occupied: false },
          { nodeId: "far", x: 10, y: 10, reachable: true, occupied: false },
        ])
      ).toEqual({ nodeId: "n_a", distance: 2 });

      // Default maxDistance is 8
      expect(
        findRelocationCandidate(origin, [
          { nodeId: "d9", x: 2, y: 12, reachable: true, occupied: false },
        ])
      ).toBeNull();
      expect(
        findRelocationCandidate(origin, [
          { nodeId: "d8", x: 2, y: 11, reachable: true, occupied: false },
        ])
      ).toEqual({ nodeId: "d8", distance: 8 });

      // Explicit maxDistance override
      expect(
        findRelocationCandidate(
          origin,
          [{ nodeId: "d3", x: 5, y: 3, reachable: true, occupied: false }],
          2
        )
      ).toBeNull();
      expect(
        findRelocationCandidate(
          origin,
          [{ nodeId: "d3", x: 5, y: 3, reachable: true, occupied: false }],
          3
        )
      ).toEqual({ nodeId: "d3", distance: 3 });
    });
  });
});
