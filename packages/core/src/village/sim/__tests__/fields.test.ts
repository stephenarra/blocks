import { describe, expect, it } from "vitest";
import {
  buildDesirePathEdgeMultipliers,
  computeVillageFields,
  createFieldState,
  DEFAULT_DESIRE_PATH_MULTIPLIERS,
  desirePathCostMultiplier,
  pruneNovelty,
  sampleVillageField,
  spikeNovelty,
} from "../fields";
import {
  findVillageRoute,
  villageEdgeCost,
  villageRouteCost,
} from "../graph";
import {
  createLandHistoryState,
  recordLandFootfall,
} from "../landHistory";
import type { VillageGraph } from "../types";

function chainGraph(ids: readonly string[]): VillageGraph {
  return {
    nodes: ids.map((id) => ({ id })),
    edges: ids.slice(1).map((id, index) => ({
      id: `${ids[index]}-${id}`,
      from: ids[index]!,
      to: id,
      kind: "path" as const,
      passable: true,
    })),
  };
}

describe("village desire-path multipliers", () => {
  it("maps clamped wear levels through the default and custom multiplier tables", () => {
    expect(DEFAULT_DESIRE_PATH_MULTIPLIERS).toEqual([1, 0.94, 0.88, 0.82, 0.75]);
    expect(desirePathCostMultiplier(0)).toBe(1);
    expect(desirePathCostMultiplier(1)).toBe(0.94);
    expect(desirePathCostMultiplier(2)).toBe(0.88);
    expect(desirePathCostMultiplier(3)).toBe(0.82);
    expect(desirePathCostMultiplier(4)).toBe(0.75);
    expect(desirePathCostMultiplier(-5)).toBe(1);
    expect(desirePathCostMultiplier(99)).toBe(0.75);
    expect(desirePathCostMultiplier(Number.NaN)).toBe(1);
    expect(desirePathCostMultiplier(2, [1, 0.9, 0.8, 0.7, 0.6])).toBe(0.8);
  });

  it("builds quantized multipliers from worn trails and lazily decays them", () => {
    const graph: VillageGraph = {
      nodes: [{ id: "home" }, { id: "store" }],
      edges: [
        {
          id: "lane",
          from: "home",
          to: "store",
          kind: "path",
          passable: true,
        },
      ],
    };
    const context = {
      graph,
      sites: [],
      elapsedSeconds: 0,
      graphVersion: 0,
      environmentRevision: 0,
    };
    let history = createLandHistoryState({
      graphVersion: 0,
      environmentRevision: 0,
    });
    for (let leg = 0; leg < 4; leg += 1) {
      history = recordLandFootfall(history, context, "lane");
    }
    expect(history.trails.lane?.wearPoints).toBeCloseTo(6, 5);

    expect(buildDesirePathEdgeMultipliers(undefined, 0)).toEqual({});
    expect(buildDesirePathEdgeMultipliers(history, 0)).toEqual({ lane: 0.82 });
    expect(buildDesirePathEdgeMultipliers(history, 0, [1, 0.9, 0.8, 0.7, 0.6])).toEqual({
      lane: 0.7,
    });
    // 90 idle seconds decay 2 wear points -> 4 wear points -> level 2.
    expect(buildDesirePathEdgeMultipliers(history, 90)).toEqual({ lane: 0.88 });
    // 270 seconds fully decay 6 wear points.
    expect(buildDesirePathEdgeMultipliers(history, 270)).toEqual({});
  });
});

describe("village graph route multiplier hook", () => {
  const graph: VillageGraph = {
    nodes: [{ id: "home" }, { id: "north" }, { id: "south" }, { id: "store" }],
    edges: [
      { id: "home-north", from: "home", to: "north", kind: "path", passable: true },
      { id: "north-store", from: "north", to: "store", kind: "path", passable: true },
      { id: "home-south", from: "home", to: "south", kind: "path", passable: true },
      { id: "south-store", from: "south", to: "store", kind: "path", passable: true },
    ],
  };
  const worn = { "home-south": 0.75, "south-store": 0.75 };

  it("prefers an equal-hop worn desire path only when multipliers are passed", () => {
    const cachedRoute = findVillageRoute(graph, "home", "store")!;
    expect(cachedRoute.edgeIds).toEqual(["home-north", "north-store"]);

    expect(findVillageRoute(graph, "home", "store", {})).toEqual(cachedRoute);
    expect(
      findVillageRoute(graph, "home", "store", {
        edgeMultipliers: { "home-south": 1 },
      })
    ).toEqual(cachedRoute);

    const wornRoute = findVillageRoute(graph, "home", "store", {
      edgeMultipliers: worn,
    })!;
    expect(wornRoute.edgeIds).toEqual(["home-south", "south-store"]);
    expect(villageEdgeCost(graph, "home-south", worn)).toBe(0.75);
    expect(villageRouteCost(graph, wornRoute, worn)).toBeCloseTo(1.5, 6);
    expect(villageRouteCost(graph, wornRoute)).toBe(2);
  });

  it("keeps existing route behavior without multipliers", () => {
    expect(villageEdgeCost(graph, "home-south")).toBe(1);
    const route = findVillageRoute(graph, "home", "store")!;
    expect(villageRouteCost(graph, route)).toBe(2);
  });
});

describe("village graph influence fields", () => {
  it("diffuses warmth from sources with bounded hop attenuation", () => {
    const graph = chainGraph(["a", "b", "c", "d", "e"]);
    const snapshot = computeVillageFields({
      graph,
      sources: [
        { nodeId: "a", channel: "warmth", strength: 0.8, radius: 2 },
      ],
      residentNodeIds: [],
      elapsedSeconds: 0,
    });
    expect(snapshot.warmth.a).toBe(0.8);
    expect(sampleVillageField(snapshot, "b", "warmth")).toBeCloseTo(0.8 * (2 / 3), 5);
    expect(sampleVillageField(snapshot, "c", "warmth")).toBeCloseTo(0.8 * (1 / 3), 5);
    expect(sampleVillageField(snapshot, "d", "warmth")).toBe(0);
    expect(sampleVillageField(snapshot, "missing", "warmth")).toBe(0);
    expect(snapshot.safety.a).toBe(0);
    expect(snapshot.crowding.a).toBe(0);
    expect(snapshot.novelty.a).toBe(0);
  });

  it("clamps diffusion radius to five hops and applies ambient warmth", () => {
    const graph = chainGraph(["a", "b", "c", "d", "e", "f", "g", "h"]);
    const snapshot = computeVillageFields({
      graph,
      sources: [
        { nodeId: "a", channel: "safety", strength: 1, radius: 10 },
      ],
      residentNodeIds: [],
      elapsedSeconds: 0,
      ambientWarmth: 0.25,
    });
    expect(snapshot.safety.a).toBe(1);
    expect(sampleVillageField(snapshot, "f", "safety")).toBeCloseTo(1 / 6, 5);
    expect(sampleVillageField(snapshot, "g", "safety")).toBe(0);
    expect(snapshot.warmth.a).toBe(0.25);
    expect(snapshot.warmth.h).toBe(0.25);
  });

  it("derives crowding from resident node occupancy", () => {
    const graph = chainGraph(["a", "b", "c"]);
    const snapshot = computeVillageFields({
      graph,
      sources: [],
      residentNodeIds: ["b", "b", "c", "unknown"],
      elapsedSeconds: 0,
    });
    expect(snapshot.crowding.a).toBeCloseTo(5 / 3, 5);
    expect(snapshot.crowding.b).toBeCloseTo(8 / 3, 5);
    expect(snapshot.crowding.c).toBeCloseTo(7 / 3, 5);
  });

  it("decays novelty spikes over their configured lifetime", () => {
    const graph = chainGraph(["a", "b", "c", "d", "e", "f", "g"]);
    const state = spikeNovelty(createFieldState(), ["a"], 10, 1);
    const snapshot = computeVillageFields({
      graph,
      sources: [],
      residentNodeIds: [],
      noveltySpikes: state.noveltySpikes,
      elapsedSeconds: 40,
      noveltyDecaySeconds: 60,
    });
    expect(snapshot.novelty.a).toBe(0.5);
    expect(snapshot.novelty.b).toBeCloseTo(0.5 * (5 / 6), 5);
    expect(snapshot.novelty.c).toBeCloseTo(0.5 * (4 / 6), 5);
    expect(snapshot.novelty.f).toBeCloseTo(0.5 * (1 / 6), 5);
    expect(snapshot.novelty.g).toBe(0);

    const expired = computeVillageFields({
      graph,
      sources: [],
      residentNodeIds: [],
      noveltySpikes: state.noveltySpikes,
      elapsedSeconds: 70,
      noveltyDecaySeconds: 60,
    });
    expect(expired.novelty.a).toBe(0);
  });

  it("spikes and prunes novelty state deterministically", () => {
    const initial = createFieldState();
    expect(initial).toEqual({ noveltySpikes: [], fieldRevision: 0 });
    const spiked = spikeNovelty(initial, ["b", "a", "b", ""], 10, 1);
    expect(spiked.fieldRevision).toBe(1);
    expect(spiked.noveltySpikes).toEqual([
      { nodeId: "a", strength: 1, createdAtSeconds: 10 },
      { nodeId: "b", strength: 1, createdAtSeconds: 10 },
    ]);
    expect(spikeNovelty(spiked, ["a"], 10, 0)).toBe(spiked);
    expect(spikeNovelty(spiked, [], 10, 1)).toBe(spiked);
    expect(pruneNovelty(spiked, 69, 60)).toBe(spiked);
    const pruned = pruneNovelty(spiked, 70, 60);
    expect(pruned.noveltySpikes).toEqual([]);
    expect(pruned.fieldRevision).toBe(2);
  });

  it("produces identical snapshots regardless of source input order", () => {
    const graph = chainGraph(["a", "b", "c"]);
    const sources = [
      { nodeId: "a", channel: "warmth" as const, strength: 0.4, radius: 2 },
      { nodeId: "c", channel: "warmth" as const, strength: 0.6, radius: 1 },
      { nodeId: "b", channel: "safety" as const, strength: 0.5, radius: 2 },
      { nodeId: "unknown", channel: "safety" as const, strength: 1, radius: 1 },
    ];
    const forward = computeVillageFields({
      graph,
      sources,
      residentNodeIds: ["a", "b"],
      elapsedSeconds: 0,
    });
    const reversed = computeVillageFields({
      graph,
      sources: [...sources].reverse(),
      residentNodeIds: ["b", "a"],
      elapsedSeconds: 0,
    });
    expect(reversed).toEqual(forward);
  });
});
