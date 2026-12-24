import { describe, expect, it } from "vitest";
import {
  chooseAdaptationPlan,
  clearBlockageRecord,
  createBlockageTracker,
  recordBlockedJourney,
} from "../adaptability";

describe("adaptabilityLoop", () => {
  it("walks the full blocked-journey adaptability ladder end-to-end", () => {
    // 1. Start with an empty tracker.
    let tracker = createBlockageTracker();
    expect(tracker.records).toEqual({});

    // 2. Record 3 blocked journeys for (work:a -> store:b).
    for (let tick = 10; tick <= 30; tick += 10) {
      tracker = recordBlockedJourney(tracker, {
        fromId: "work:a",
        toId: "store:b",
        blockerIds: ["shed:1"],
        tick,
      });
    }

    const record = tracker.records["store:b->work:a"];
    expect(record).toBeDefined();
    expect(record?.count).toBe(3);

    // 3a. Tier 1: viable detour (directCost: 4, detourCost: 6 -> within 2x ratio).
    const detourPlan = chooseAdaptationPlan({
      fromId: "work:a",
      toId: "store:b",
      directCost: 4,
      detourCost: 6,
      count: record!.count,
      blockers: [
        { id: "shed:1", kind: "structure", playerTouched: false, buildCostMaterials: 9 },
      ],
    });
    expect(detourPlan).toMatchObject({
      kind: "detour_path",
      fromId: "work:a",
      toId: "store:b",
      directCost: 4,
      detourCost: 6,
    });

    // 3b. Tier 2: no viable detour (detourCost: 20) + unprotected structure blocker -> floored 50% refund.
    const clearPlan = chooseAdaptationPlan({
      fromId: "work:a",
      toId: "store:b",
      directCost: 4,
      detourCost: 20,
      count: record!.count,
      blockers: [
        { id: "shed:1", kind: "structure", playerTouched: false, buildCostMaterials: 9 },
      ],
    });
    expect(clearPlan).toMatchObject({
      kind: "clear_blocker",
      fromId: "work:a",
      toId: "store:b",
      blockerId: "shed:1",
      refundMaterials: 4,
    });

    // 3c. Tier 3: no viable detour + only player-touched blocker + isolatedSite with reachable candidate.
    const relocatePlan = chooseAdaptationPlan({
      fromId: "work:a",
      toId: "store:b",
      directCost: 4,
      detourCost: 20,
      count: record!.count,
      blockers: [
        { id: "shed:1", kind: "structure", playerTouched: true, buildCostMaterials: 9 },
      ],
      isolatedSite: {
        siteId: "work:a",
        fromNodeId: "node:0",
        x: 2,
        y: 3,
        candidates: [
          { nodeId: "node:occupied", x: 2, y: 4, reachable: true, occupied: true },
          { nodeId: "node:unreachable", x: 3, y: 3, reachable: false, occupied: false },
          { nodeId: "node:safe", x: 4, y: 4, reachable: true, occupied: false },
        ],
      },
    });
    expect(relocatePlan).toMatchObject({
      kind: "relocate_site",
      siteId: "work:a",
      fromNodeId: "node:0",
      toNodeId: "node:safe",
      distance: 3,
    });

    // 4. Clearing the resolved blockage removes the record.
    tracker = clearBlockageRecord(tracker, "work:a", "store:b");
    expect(tracker.records["store:b->work:a"]).toBeUndefined();
    expect(Object.keys(tracker.records)).toHaveLength(0);
  });
});
