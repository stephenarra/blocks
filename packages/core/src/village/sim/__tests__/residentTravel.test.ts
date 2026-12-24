import { describe, expect, it, vi } from "vitest";

import {
  beginVillageResidentTravel,
  villageEdgeDuration,
  villageRoutesMatch,
} from "../residentTravel";
import type { VillageRoute, VillageTravel } from "../types";
import { minimalSimState, residentIdle } from "./villageTestKit";

const GRAPH = {
  nodes: [{ id: "home" }, { id: "away" }],
  edges: [
    { id: "e1", from: "home", to: "away", kind: "path" as const, passable: true },
  ],
};

describe("villageRoutesMatch", () => {
  it("matches identical node and edge sequences", () => {
    const route: VillageRoute = {
      nodeIds: ["a", "b"],
      edgeIds: ["e1"],
    };
    const travel: VillageTravel = {
      targetNodeId: "b",
      path: ["a", "b"],
      edgeIds: ["e1"],
      legRemainingSeconds: 1,
      startedEventId: null,
    };
    expect(villageRoutesMatch(route, travel)).toBe(true);
  });

  it("rejects mismatched edges", () => {
    const route: VillageRoute = { nodeIds: ["a", "b"], edgeIds: ["e2"] };
    const travel: VillageTravel = {
      targetNodeId: "b",
      path: ["a", "b"],
      edgeIds: ["e1"],
      legRemainingSeconds: 1,
      startedEventId: null,
    };
    expect(villageRoutesMatch(route, travel)).toBe(false);
  });
});

describe("villageEdgeDuration", () => {
  it("scales base edge travel by graph edge cost", () => {
    const state = minimalSimState({
      residents: [residentIdle({ id: "r1" })],
      graph: GRAPH,
      config: { ...minimalSimState({ residents: [residentIdle({ id: "x" })] }).config, edgeTravelSeconds: 5 },
    });
    expect(villageEdgeDuration(state, "e1")).toBe(5);
  });
});

describe("beginVillageResidentTravel", () => {
  it("marks arrived when already at the target", () => {
    const resident = residentIdle({ id: "r1", nodeId: "home" });
    const state = minimalSimState({ residents: [resident], graph: GRAPH });
    const started = vi.fn();
    const result = beginVillageResidentTravel(state, resident, "home", null, {
      onTravelStarted: started,
    });
    expect(result).toEqual({ ok: true, arrived: true });
    expect(resident.travel).toBeNull();
    expect(started).not.toHaveBeenCalled();
  });

  it("starts travel and invokes hooks for useful journeys", () => {
    const resident = residentIdle({
      id: "r1",
      nodeId: "home",
      task: {
        kind: "work",
        siteId: "garden",
        workNodeId: "away",
        phase: "to_site",
        inputStoreId: null,
        inputCommitmentIds: [],
        handoffPartnerId: null,
        handoffStoreId: null,
        assignedEventId: null,
        workEventId: null,
      },
    });
    const state = minimalSimState({ residents: [resident], graph: GRAPH });
    const onStarted = vi.fn(() => "evt-1");
    const onUseful = vi.fn();
    const result = beginVillageResidentTravel(state, resident, "away", "cause", {
      onTravelStarted: onStarted,
      onUsefulTravelStarted: onUseful,
    });
    expect(result).toEqual({ ok: true, arrived: false });
    expect(resident.travel?.targetNodeId).toBe("away");
    expect(resident.travel?.startedEventId).toBe("evt-1");
    expect(onStarted).toHaveBeenCalledOnce();
    expect(onUseful).toHaveBeenCalledWith(
      "away",
      expect.objectContaining({ edgeIds: ["e1"] }),
      "evt-1"
    );
  });
});