import { describe, expect, it } from "vitest";
import {
  DEFAULT_VILLAGE_LAND_HISTORY_CONFIG,
  VILLAGE_LAND_DIRT_PATH_WEAR_LEVEL,
  VILLAGE_LAND_FALLOW_INACTIVITY_SECONDS,
  cloneLandHistoryState,
  createLandHistoryState,
  evaluateMinimumFootfall,
  minimumFootfallSatisfied,
  normalizeMinimumFootfall,
  observeLandHistory,
  projectMinimumFootfallSatisfied,
  recordLandFootfall,
  recordLandTending,
  stepLandHistory,
  type VillageLandHistoryContext,
  type VillageLandHistoryState,
} from "../landHistory";
import type {
  VillageGraph,
  VillageGraphEdge,
  VillageSiteDefinition,
} from "../types";

const NODES = ["a", "b", "c", "d", "e"].map((id) => ({ id }));

const BASE_EDGES: readonly VillageGraphEdge[] = [
  { id: "lane-a", from: "a", to: "b", kind: "path", passable: true },
  { id: "lane-b", from: "b", to: "c", kind: "path", passable: true },
  { id: "lane-c", from: "c", to: "d", kind: "path", passable: true },
  { id: "spare", from: "d", to: "e", kind: "path", passable: true },
  { id: "bridge", from: "b", to: "d", kind: "bridge", passable: true },
  { id: "closed-lane", from: "a", to: "c", kind: "path", passable: false },
];

function gardenSite(id: string, nodeId = "c"): VillageSiteDefinition {
  return {
    id,
    kind: "garden",
    nodeIds: [nodeId],
    rule: {
      type: "produce",
      workSeconds: 4,
      inputs: {},
      outputs: { food: 1 },
    },
  };
}

function storeSite(id = "store"): VillageSiteDefinition {
  return {
    id,
    kind: "store",
    nodeIds: ["c"],
    rule: { type: "store" },
  };
}

function makeContext(options: {
  elapsedSeconds?: number;
  edges?: readonly VillageGraphEdge[];
  sites?: readonly VillageSiteDefinition[];
  graphVersion?: number;
  environmentRevision?: number;
} = {}): VillageLandHistoryContext {
  const graph: VillageGraph = {
    nodes: NODES,
    edges: options.edges ?? BASE_EDGES,
  };
  return {
    graph,
    sites: options.sites ?? [gardenSite("garden-a"), gardenSite("garden-b")],
    elapsedSeconds: options.elapsedSeconds ?? 0,
    graphVersion: options.graphVersion ?? 0,
    environmentRevision: options.environmentRevision ?? 0,
  };
}

function atTime(
  context: VillageLandHistoryContext,
  elapsedSeconds: number
): VillageLandHistoryContext {
  return { ...context, elapsedSeconds };
}

function recordN(
  history: VillageLandHistoryState,
  context: VillageLandHistoryContext,
  edgeId: string,
  count: number
): VillageLandHistoryState {
  let next = history;
  for (let index = 0; index < count; index += 1) {
    next = recordLandFootfall(next, context, edgeId);
  }
  return next;
}

describe("village land history", () => {
  it("records footfall only for valid completed land legs with copy-on-write records", () => {
    const history = createLandHistoryState({
      graphVersion: 0,
      environmentRevision: 0,
    });
    const context = makeContext();

    // Bridges, closed paths, unknown IDs and edges with missing endpoints
    // never collect footfall and return the exact same history object.
    expect(recordLandFootfall(history, context, "bridge")).toBe(history);
    expect(recordLandFootfall(history, context, "closed-lane")).toBe(history);
    expect(recordLandFootfall(history, context, "missing")).toBe(history);
    const malformed = makeContext({
      edges: [
        { id: "ghost", from: "a", to: "z", kind: "path", passable: true },
      ],
    });
    expect(recordLandFootfall(history, malformed, "ghost")).toBe(history);

    const first = recordLandFootfall(history, atTime(context, 1), "lane-a");
    expect(first).not.toBe(history);
    expect(history.trails).toEqual({});
    expect(first.trails["lane-a"]).toMatchObject({
      edgeId: "lane-a",
      from: "a",
      to: "b",
      passages: 1,
    });
    expect(first.trails["lane-a"]!.wearPoints).toBeCloseTo(1.5, 6);

    const second = recordLandFootfall(
      first,
      atTime(context, 2),
      "lane-b"
    );
    expect(second).not.toBe(first);
    // Untouched trail records and old history are unchanged/share structure.
    expect(second.trails["lane-a"]).toBe(first.trails["lane-a"]);
    expect(first.trails["lane-b"]).toBeUndefined();
    expect(cloneLandHistoryState(second)).toBe(second);

    const observation = observeLandHistory(second, atTime(context, 2));
    expect(Object.keys(observation).sort()).toEqual([
      "fallowSiteIds",
      "trails",
    ]);
    expect(observation.trails.map((trail) => trail.edgeId)).toEqual([
      "lane-a",
      "lane-b",
    ]);
    expect(Object.keys(observation.trails[0]!).sort()).toEqual([
      "edgeId",
      "from",
      "passages",
      "to",
      "wear",
    ]);
    expect(observation.trails).toEqual([
      { edgeId: "lane-a", from: "a", to: "b", wear: 1, passages: 1 },
      { edgeId: "lane-b", from: "b", to: "c", wear: 1, passages: 1 },
    ]);
  });

  it("grows a dirt path from repeated footfall in the first minute and softens an idle trail over minutes", () => {
    const baseContext = makeContext({ elapsedSeconds: 0 });
    let history = createLandHistoryState({
      graphVersion: 0,
      environmentRevision: 0,
    });
    const levelAfterEachPassage: number[] = [];
    for (const second of [0, 15, 30, 45]) {
      history = recordLandFootfall(
        history,
        atTime(baseContext, second),
        "lane-a"
      );
      levelAfterEachPassage.push(
        observeLandHistory(history, atTime(baseContext, second)).trails[0]!
          .wear
      );
    }
    expect(levelAfterEachPassage).toEqual([1, 2, 2, 3]);
    expect(levelAfterEachPassage.at(-1)).toBe(
      VILLAGE_LAND_DIRT_PATH_WEAR_LEVEL
    );

    const walkedAt = 45;
    const worn = observeLandHistory(history, atTime(baseContext, walkedAt));
    expect(worn.trails).toEqual([
      { edgeId: "lane-a", from: "a", to: "b", wear: 3, passages: 4 },
    ]);

    // Lazy decay is computed from simulation time, with no history copy.
    for (const seconds of [60, 105, 180, 270]) {
      const later = atTime(baseContext, seconds);
      expect(stepLandHistory(history, later)).toBe(history);
    }
    expect(
      observeLandHistory(history, atTime(baseContext, 105)).trails[0]
    ).toMatchObject({ wear: 2, passages: 4 });
    expect(
      observeLandHistory(history, atTime(baseContext, 180)).trails[0]
    ).toMatchObject({ wear: 1, passages: 4 });
    expect(
      observeLandHistory(history, atTime(baseContext, 270)).trails[0]
    ).toMatchObject({ wear: 0, passages: 4 });

    // A later footfall materializes decay first instead of stacking on stale
    // peak wear: 2 leftover + 1.5 = 3.5 (level 2), not 5 + 1.5.
    const resumed = recordLandFootfall(
      history,
      atTime(baseContext, 180),
      "lane-a"
    );
    expect(resumed.trails["lane-a"]!.wearPoints).toBeCloseTo(3.5, 4);
    expect(
      observeLandHistory(resumed, atTime(baseContext, 180)).trails[0]
    ).toMatchObject({ wear: 2, passages: 5 });
  });

  it("prunes stale trail and garden records on layout changes and bounds output by the actual graph", () => {
    const initial = makeContext();
    let history = createLandHistoryState({
      graphVersion: 0,
      environmentRevision: 0,
    });
    history = recordLandFootfall(history, initial, "lane-a");
    history = recordLandFootfall(history, initial, "lane-b");
    history = recordLandTending(history, initial, "garden-a");
    history = recordLandTending(history, initial, "garden-b");

    // Output already filters by the actual graph/sites before a step runs.
    const removedGraph = makeContext({
      edges: BASE_EDGES.filter((edge) => edge.id !== "lane-b"),
      sites: [gardenSite("garden-a")],
      graphVersion: 1,
      environmentRevision: 1,
      elapsedSeconds: 10,
    });
    expect(
      observeLandHistory(history, removedGraph).trails.map(
        (trail) => trail.edgeId
      )
    ).toEqual(["lane-a"]);
    expect(observeLandHistory(history, removedGraph).fallowSiteIds).toEqual([]);

    const pruned = stepLandHistory(history, removedGraph);
    expect(pruned).not.toBe(history);
    expect(pruned.trails["lane-a"]).toBe(history.trails["lane-a"]);
    expect(pruned.trails["lane-b"]).toBeUndefined();
    expect(pruned.tendedSites["garden-a"]).toBe(
      history.tendedSites["garden-a"]
    );
    expect(pruned.tendedSites["garden-b"]).toBeUndefined();
    expect(stepLandHistory(pruned, removedGraph)).toBe(pruned);

    // Changing the edge to a bridge invalidates its land trail.
    const bridged = makeContext({
      edges: BASE_EDGES.map((edge) =>
        edge.id === "lane-a" ? { ...edge, kind: "bridge" as const } : edge
      ),
      sites: [gardenSite("garden-a")],
      graphVersion: 2,
      environmentRevision: 2,
      elapsedSeconds: 40,
    });
    const next = stepLandHistory(pruned, bridged);
    expect(next.trails).toEqual({});
    expect(observeLandHistory(next, bridged).trails).toEqual([]);
    // garden-a was tended at 0 and is still a produce site, so it is fallow.
    expect(observeLandHistory(next, bridged).fallowSiteIds).toEqual([
      "garden-a",
    ]);

    // Endpoint updates for a surviving edge ID update canonical from/to while
    // preserving accumulated history.
    const rewired = makeContext({
      edges: BASE_EDGES.map((edge) =>
        edge.id === "lane-a"
          ? { ...edge, from: "a", to: "c" }
          : edge
      ),
      sites: [gardenSite("garden-a")],
      graphVersion: 3,
      environmentRevision: 3,
      elapsedSeconds: 0,
    });
    const rewiredState = stepLandHistory(
      recordLandFootfall(
        createLandHistoryState({ graphVersion: 2, environmentRevision: 2 }),
        makeContext({ graphVersion: 2, environmentRevision: 2 }),
        "lane-a"
      ),
      rewired
    );
    expect(rewiredState.trails["lane-a"]).toMatchObject({
      from: "a",
      to: "c",
      passages: 1,
    });
  });

  it("never marks a virgin garden fallow and only records tending from completed production", () => {
    const sites = [
      gardenSite("garden-a"),
      gardenSite("garden-b"),
      { ...gardenSite("grove"), kind: "grove" },
      storeSite(),
    ];
    const context = makeContext({ sites });
    let history = createLandHistoryState({
      graphVersion: 0,
      environmentRevision: 0,
    });

    // Elapsed time alone, even with stepping, does not invent tending.
    expect(observeLandHistory(history, atTime(context, 600)).fallowSiteIds).toEqual(
      []
    );
    expect(stepLandHistory(history, atTime(context, 600))).toBe(history);

    // Work at other sites must never create fallow beds.
    expect(
      recordLandTending(history, atTime(context, 4), "store")
    ).toBe(history);
    expect(
      recordLandTending(history, atTime(context, 4), "missing")
    ).toBe(history);
    expect(
      recordLandTending(history, atTime(context, 4), "grove")
    ).toBe(history);

    history = recordLandTending(history, atTime(context, 4), "garden-a");
    expect(history.tendedSites["garden-a"]).toMatchObject({
      siteId: "garden-a",
      tendedCount: 1,
      lastTendedAtSeconds: 4,
    });
    expect(
      observeLandHistory(history, atTime(context, 4)).fallowSiteIds
    ).toEqual([]);

    const beforeThreshold =
      4 + VILLAGE_LAND_FALLOW_INACTIVITY_SECONDS - 0.02;
    expect(
      observeLandHistory(history, atTime(context, beforeThreshold))
        .fallowSiteIds
    ).toEqual([]);
    const atThreshold = 4 + VILLAGE_LAND_FALLOW_INACTIVITY_SECONDS;
    expect(
      observeLandHistory(history, atTime(context, atThreshold)).fallowSiteIds
    ).toEqual(["garden-a"]);

    const retended = recordLandTending(
      history,
      atTime(context, 40),
      "garden-a"
    );
    expect(retended.tendedSites["garden-a"]).toMatchObject({
      tendedCount: 2,
      lastTendedAtSeconds: 40,
    });
    expect(
      observeLandHistory(retended, atTime(context, 40)).fallowSiteIds
    ).toEqual([]);
    // Prior immutable snapshot keeps its earlier tenderness history.
    expect(history.tendedSites["garden-a"]!.lastTendedAtSeconds).toBe(4);
  });

  it("follows a work shift between gardens and restores only the tended site", () => {
    const sites = [gardenSite("garden-a"), gardenSite("garden-b")];
    const context = makeContext({ sites });
    let history = createLandHistoryState({
      graphVersion: 0,
      environmentRevision: 0,
    });
    history = recordLandTending(history, atTime(context, 2), "garden-a");
    history = recordLandTending(history, atTime(context, 10), "garden-b");

    // garden-a has been idle 30s; garden-b is only 22s idle.
    expect(
      observeLandHistory(history, atTime(context, 32)).fallowSiteIds
    ).toEqual(["garden-a"]);
    // Both have now passed the sustained inactivity window.
    expect(
      observeLandHistory(history, atTime(context, 41)).fallowSiteIds
    ).toEqual(["garden-a", "garden-b"]);

    // Tending the old garden again removes it from fallow while preserving
    // the other garden's history; canonical order stays sorted.
    const restored = recordLandTending(
      history,
      atTime(context, 41),
      "garden-a"
    );
    expect(
      observeLandHistory(restored, atTime(context, 41)).fallowSiteIds
    ).toEqual(["garden-b"]);
    expect(
      observeLandHistory(restored, atTime(context, 60)).fallowSiteIds
    ).toEqual(["garden-b"]);

    // Removing a site drops its fallen history instead of keeping stale IDs.
    const shifted = makeContext({
      sites: [gardenSite("garden-b")],
      graphVersion: 1,
      environmentRevision: 1,
      elapsedSeconds: 41,
    });
    const pruned = stepLandHistory(restored, shifted);
    expect(pruned.tendedSites["garden-a"]).toBeUndefined();
    expect(observeLandHistory(pruned, shifted).fallowSiteIds).toEqual([
      "garden-b",
    ]);
  });

  it("requires cumulative footfall over actual candidate path edges before a road can be selected", () => {
    expect(normalizeMinimumFootfall({
      edgeIds: ["lane-b", "lane-a"],
      passages: 6,
    })).toEqual({ edgeIds: ["lane-a", "lane-b"], passages: 6 });
    expect(() => normalizeMinimumFootfall({ edgeIds: [], passages: 2 })).toThrow();
    expect(() =>
      normalizeMinimumFootfall({ edgeIds: ["lane-a", "lane-a"], passages: 2 })
    ).toThrow();
    expect(() =>
      normalizeMinimumFootfall({ edgeIds: ["lane-a"], passages: 0 })
    ).toThrow();
    expect(() =>
      normalizeMinimumFootfall({ edgeIds: ["lane-a"], passages: 1.5 })
    ).toThrow();

    const rule = {
      type: "project" as const,
      workSeconds: 6,
      inputs: { materials: 1 },
      completion: { kind: "place_change" as const, changeId: "road-1" },
      minimumFootfall: { edgeIds: ["lane-a", "lane-b"], passages: 6 },
    };
    const context = makeContext({ elapsedSeconds: 0 });
    let history = createLandHistoryState({
      graphVersion: 0,
      environmentRevision: 0,
    });
    // Footfall on other paths does not satisfy the candidate requirement.
    history = recordN(history, context, "lane-c", 8);
    history = recordN(history, context, "spare", 8);
    expect(evaluateMinimumFootfall(history, context, rule.minimumFootfall)).toMatchObject({
      met: false,
      requiredPassages: 6,
      observedPassages: 0,
      edgeIds: ["lane-a", "lane-b"],
      passagesByEdge: { "lane-a": 0, "lane-b": 0 },
      missingEdgeIds: [],
    });
    expect(projectMinimumFootfallSatisfied(history, context, rule)).toBe(false);
    // Existing helper accepts absent metadata as no extra gate.
    const ruleWithoutGate: import("../landHistory").VillageProjectRuleWithFootfall = {
      type: "project",
      workSeconds: 6,
      inputs: {},
      completion: { kind: "place_change", changeId: "other" },
    };
    expect(
      projectMinimumFootfallSatisfied(history, context, ruleWithoutGate)
    ).toBe(true);
    expect(minimumFootfallSatisfied(history, context, undefined)).toBe(true);

    history = recordN(history, context, "lane-a", 2);
    history = recordN(history, context, "lane-b", 2);
    expect(evaluateMinimumFootfall(history, context, rule.minimumFootfall)).toMatchObject({
      met: false,
      observedPassages: 4,
      passagesByEdge: { "lane-a": 2, "lane-b": 2 },
    });
    history = recordLandFootfall(history, context, "lane-a");
    expect(projectMinimumFootfallSatisfied(history, context, rule)).toBe(false);
    history = recordLandFootfall(history, context, "lane-b");
    expect(evaluateMinimumFootfall(history, context, rule.minimumFootfall).met).toBe(
      true
    );
    expect(projectMinimumFootfallSatisfied(history, context, rule)).toBe(true);

    // Footfall is cumulative even after wear on those edges has softened.
    const muchLater = makeContext({ elapsedSeconds: 600 });
    expect(
      observeLandHistory(history, muchLater).trails.find(
        (trail) => trail.edgeId === "lane-a"
      )!.wear
    ).toBe(0);
    expect(projectMinimumFootfallSatisfied(history, muchLater, rule)).toBe(true);

    // A required edge that is no longer passable land fails the gate even if
    // history for it still exists.
    const blocked = makeContext({
      elapsedSeconds: 5,
      edges: BASE_EDGES.map((edge) =>
        edge.id === "lane-b" ? { ...edge, passable: false } : edge
      ),
      graphVersion: 1,
      environmentRevision: 1,
    });
    expect(evaluateMinimumFootfall(history, blocked, rule.minimumFootfall)).toMatchObject({
      met: false,
      missingEdgeIds: ["lane-b"],
    });
    expect(projectMinimumFootfallSatisfied(history, blocked, rule)).toBe(false);
  });

  it("lets a newly used path earn road eligibility while idle trails soften", () => {
    const context = makeContext({ elapsedSeconds: 0 });
    let history = createLandHistoryState({
      graphVersion: 0,
      environmentRevision: 0,
    });
    // Old route is worn in the first minute.
    history = recordN(history, context, "lane-a", 4);
    history = recordN(history, context, "spare", 4);
    expect(
      observeLandHistory(history, context).trails.find(
        (trail) => trail.edgeId === "lane-a"
      )!.wear
    ).toBe(3);

    // A work shift moves traffic onto a new path later (after 3 minutes).
    const shifted = makeContext({ elapsedSeconds: 180 });
    history = recordN(history, shifted, "lane-c", 8);
    const observation = observeLandHistory(history, shifted);
    expect(
      observation.trails.find((trail) => trail.edgeId === "lane-c")!.wear
    ).toBe(4);
    expect(
      observation.trails.find((trail) => trail.edgeId === "lane-a")!.wear
    ).toBe(1);

    const requirement = { edgeIds: ["lane-c"], passages: 6 };
    const oldRequirement = { edgeIds: ["lane-a"], passages: 6 };
    expect(minimumFootfallSatisfied(history, shifted, requirement)).toBe(true);
    expect(minimumFootfallSatisfied(history, shifted, oldRequirement)).toBe(
      false
    );
  });

  it("does not allocate on unchanged ticks and replays deterministically", () => {
    const run = (): {
      observation: ReturnType<typeof observeLandHistory>;
      final: VillageLandHistoryState;
    } => {
      let history = createLandHistoryState({
        graphVersion: 0,
        environmentRevision: 0,
      });
      for (let tick = 0; tick <= 300; tick += 1) {
        const seconds = tick * 0.02;
        const context = makeContext({
          elapsedSeconds: seconds,
          graphVersion: 0,
          environmentRevision: 0,
        });
        const before = history;
        if (tick === 10) history = recordLandFootfall(history, context, "lane-a");
        if (tick === 20) history = recordLandFootfall(history, context, "lane-b");
        if (tick === 30) history = recordLandTending(history, context, "garden-a");
        if (tick === 40) history = recordLandFootfall(history, context, "lane-a");
        // Every non-event tick must share the exact history object.
        const stepped = stepLandHistory(history, context);
        if (tick !== 10 && tick !== 20 && tick !== 30 && tick !== 40) {
          expect(stepped).toBe(history);
          expect(history).toBe(before);
        } else {
          expect(stepped).toBe(history);
        }
        history = stepped;
      }
      return {
        observation: observeLandHistory(history, makeContext({ elapsedSeconds: 6 })),
        final: history,
      };
    };

    const first = run();
    const second = run();
    expect(JSON.stringify(second.observation)).toBe(
      JSON.stringify(first.observation)
    );
    expect(JSON.stringify(second.final)).toBe(JSON.stringify(first.final));
  });

  it("documents deterministic default knobs", () => {
    expect(DEFAULT_VILLAGE_LAND_HISTORY_CONFIG).toEqual({
      footfallWear: 1.5,
      wearDecayPerSecond: 1 / 45,
      wearLevelThresholds: [0, 1, 2.5, 5, 9],
      fallowInactivitySeconds: 30,
    });
  });
});
