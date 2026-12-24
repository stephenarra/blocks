import { describe, expect, it } from "vitest";
import {
  PROTECTED_PLACEMENT_KINDS,
  buildAdaptationProposals,
  describeAdaptationAction,
  filterDemolishablePlacements,
  formatAdaptationSummary,
  isBlockerProtected,
} from "../adaptabilityObserver";

describe("adaptabilityObserver", () => {
  describe("isBlockerProtected", () => {
    it("protects any placement marked playerTouched", () => {
      expect(isBlockerProtected({ playerTouched: true, kind: "wall" })).toBe(true);
      expect(isBlockerProtected({ playerTouched: true, kind: "rubble" })).toBe(true);
      expect(isBlockerProtected({ playerTouched: true })).toBe(true);
    });

    it("protects essential settlement structure kinds even when untouched", () => {
      for (const kind of PROTECTED_PLACEMENT_KINDS) {
        expect(isBlockerProtected({ playerTouched: false, kind })).toBe(true);
        expect(isBlockerProtected({ kind })).toBe(true);
      }
    });

    it("allows clearing untouched non-essential blockers", () => {
      expect(isBlockerProtected({ playerTouched: false, kind: "wall" })).toBe(false);
      expect(isBlockerProtected({ kind: "road" })).toBe(false);
      expect(isBlockerProtected({ kind: "rubble" })).toBe(false);
      expect(isBlockerProtected({})).toBe(false);
    });
  });

  describe("filterDemolishablePlacements", () => {
    it("returns only placements where !isBlockerProtected(p)", () => {
      const placements = [
        { id: "w1", kind: "wall", playerTouched: false },
        { id: "w2", kind: "wall", playerTouched: true },
        { id: "c1", kind: "cottage", playerTouched: false },
        { id: "d1", kind: "dock" },
        { id: "r1", kind: "road", playerTouched: false },
        { id: "b1", kind: "bridge", playerTouched: false },
        { id: "x1" },
      ];

      expect(filterDemolishablePlacements(placements).map((p) => p.id)).toEqual([
        "w1",
        "r1",
        "x1",
      ]);
    });

    it("returns an empty array when all placements are protected", () => {
      const placements = [
        { id: "c1", kind: "cottage" },
        { id: "w1", kind: "wall", playerTouched: true },
      ];
      expect(filterDemolishablePlacements(placements)).toEqual([]);
    });
  });

  describe("describeAdaptationAction", () => {
    it("formats a detour_path Almanac entry with steps, blocker, route, and reason", () => {
      const entry = describeAdaptationAction({
        action: "detour_path",
        blockerId: "cottage-1",
        blockerKind: "cottage",
        routeId: "harbor-main",
        detourCells: [
          { x: 4, z: 5 },
          { x: 5, z: 5 },
          { x: 5, z: 6 },
        ],
        reason: "player-built structure",
      });

      expect(entry).toBe(
        "Charted a detour path (3 steps) around cottage (cottage-1) for route harbor-main — player-built structure."
      );
    });

    it("handles singular step and minimal detour_path fields", () => {
      expect(
        describeAdaptationAction({
          action: "detour_path",
          detourCells: [{ x: 1, z: 2 }],
        })
      ).toBe("Charted a detour path (1 step) around blocker.");

      expect(
        describeAdaptationAction({
          action: "detour_path",
        })
      ).toBe("Charted a detour path around blocker.");
    });

    it("formats a clear_blocker Almanac entry", () => {
      const entry = describeAdaptationAction({
        action: "clear_blocker",
        blockerId: "wall-7",
        blockerKind: "wall",
        routeId: "market-lane",
      });

      expect(entry).toBe(
        "Cleared wall (wall-7) to restore passage for route market-lane."
      );
      expect(
        formatAdaptationSummary({
          action: "clear_blocker",
          blockerId: "wall-7",
          blockerKind: "wall",
          routeId: "market-lane",
        })
      ).toBe(entry);
    });
  });

  describe("buildAdaptationProposals", () => {
    it("proposes detour_path for protected blockers and clear_blocker for unprotected ones", () => {
      const proposals = buildAdaptationProposals([
        { id: "c1", kind: "cottage", routeId: "r1", tick: 10 },
        { id: "w-player", kind: "wall", playerTouched: true, routeId: "r2", tick: 11 },
        { id: "w-auto", kind: "wall", playerTouched: false, routeId: "r3", tick: 12 },
      ]);

      expect(proposals.map((p) => ({ id: p.blockerId, action: p.action }))).toEqual([
        { id: "c1", action: "detour_path" },
        { id: "w-player", action: "detour_path" },
        { id: "w-auto", action: "clear_blocker" },
      ]);
    });
  });
});
