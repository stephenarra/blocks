import { describe, expect, it } from "vitest";

import type { VillageDecisionTrace } from "@blocks/core";

import {
  countRouteComparableTraces,
  summarizeVillageInspectionLegibility,
  traceComparesRouteCosts,
} from "../playtestLegibility";
import { evaluateVillagePlaytestGoal, sampleFromInspection } from "../playtest";
import type { VillageSessionInspection } from "../session";

function traceWithPenalties(
  penalties: readonly number[],
  residentId = "r1"
): VillageDecisionTrace {
  return {
    residentId,
    tick: 1,
    atSeconds: 1,
    chosenAdvertisementId: "ad-1",
    chosenReasonCode: "produce",
    candidates: penalties.map((travelPenalty, index) => ({
      advertisementId: `ad-${index}`,
      siteId: "site",
      actionKind: "work",
      totalScore: 1,
      driveScore: 0,
      skillBonus: 0,
      fieldModifier: 0,
      travelPenalty,
      jitter: 0,
    })),
  };
}

describe("playtest legibility summaries", () => {
  it("detects route cost spreads in decision traces", () => {
    expect(traceComparesRouteCosts(traceWithPenalties([2, 5]))).toBe(true);
    expect(traceComparesRouteCosts(traceWithPenalties([3, 3]))).toBe(false);
    expect(traceComparesRouteCosts(null)).toBe(false);
  });

  it("counts residents with comparable route traces", () => {
    const core = {
      residents: [
        {
          id: "a",
          lastDecisionTrace: traceWithPenalties([1, 4], "a"),
        },
        {
          id: "b",
          lastDecisionTrace: traceWithPenalties([2, 2], "b"),
        },
      ],
      landHistory: { trails: [] },
    } as unknown as Parameters<typeof countRouteComparableTraces>[0];
    expect(countRouteComparableTraces(core)).toBe(1);
    expect(summarizeVillageInspectionLegibility(core).routeComparableTraces).toBe(
      1
    );
  });
});

describe("legibility-bridge-route goal", () => {
  const baseInspection = (
    legibility: VillageSessionInspection["legibility"]
  ): VillageSessionInspection => ({
    seed: 42,
    layout: "cliffside-harbor",
    ecosystem: true,
    landscape: true,
    emergent: true,
    timeSeconds: 90,
    tick: 4500,
    census: {
      population: 8,
      residents: 8,
      walking: 1,
      waiting: 0,
      working: 2,
      resting: 5,
    },
    residents: [],
    homes: [],
    sites: [],
    stores: [],
    cargo: {
      ledger: {
        initialStored: {},
        produced: {},
        delivered: {},
        withdrawn: {},
        consumed: {},
        lost: {},
      },
      totals: {
        stored: {},
        carried: {},
        committed: {},
        available: { food: 1 },
      },
    },
    deliveries: 1,
    placements: [],
    opportunities: [],
    projects: [],
    graph: {
      summary: "test",
      bridgeOpen: true,
      bridges: [],
      nodes: 1,
      edges: 0,
      connected: true,
    },
    lastEventId: null,
    legibility,
  });

  it("passes when the crossing reopens and traces compare travel penalties", () => {
    const closedInspection = baseInspection({
      maxTrailWearLevel: 0,
      decisionTraceResidents: 0,
      noticeEditReactions: 0,
      routeComparableTraces: 0,
    });
    closedInspection.graph = { ...closedInspection.graph, bridgeOpen: false };
    const openInspection = baseInspection({
      maxTrailWearLevel: 1,
      decisionTraceResidents: 2,
      noticeEditReactions: 0,
      routeComparableTraces: 2,
    });
    const closed = sampleFromInspection(closedInspection);
    const open = sampleFromInspection(openInspection);
    const result = evaluateVillagePlaytestGoal("legibility-bridge-route", {
      ecosystem: true,
      start: closed,
      end: open,
      samples: [closed, open],
      endInspection: openInspection,
    });
    expect(result.ok).toBe(true);
  });
});