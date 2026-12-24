import { describe, expect, it } from "vitest";
import { findVillageRoute, normalizeVillageLayout, villageRouteCost } from "../graph";
import { createVillageHarness } from "../harness";
import type { VillageGraph } from "../types";

const graph: VillageGraph = {
  nodes: ["home", "lane-a", "lane-b", "yard", "store"].map((id) => ({ id })),
  edges: [
    { id: "home-yard", from: "home", to: "yard", kind: "path", passable: true },
    { id: "yard-store", from: "yard", to: "store", kind: "path", passable: true },
    { id: "paved-1", from: "home", to: "lane-a", kind: "path", passable: true, travelMultiplier: 0.5 },
    { id: "paved-2", from: "lane-a", to: "lane-b", kind: "path", passable: true, travelMultiplier: 0.5 },
    { id: "paved-3", from: "lane-b", to: "store", kind: "path", passable: true, travelMultiplier: 0.5 },
  ],
};

describe("village route travel costs", () => {
  it("chooses a longer road when it is faster and reverts after it closes", () => {
    const route = findVillageRoute(graph, "home", "store")!;
    expect(route.edgeIds).toEqual(["paved-1", "paved-2", "paved-3"]);
    expect(villageRouteCost(graph, route)).toBe(1.5);

    const interrupted = normalizeVillageLayout({
      graph: {
        ...graph,
        edges: graph.edges.map((edge) =>
          edge.id === "paved-2" ? { ...edge, passable: false } : edge
        ),
      },
      sites: [],
    }).graph;
    const alternative = findVillageRoute(interrupted, "home", "store")!;
    expect(alternative.edgeIds).toEqual(["home-yard", "yard-store"]);
    expect(villageRouteCost(interrupted, alternative)).toBe(2);
  });

  it("rejects edge weights that cannot describe travel duration", () => {
    expect(() =>
      normalizeVillageLayout({
        graph: {
          ...graph,
          edges: [{ ...graph.edges[0]!, travelMultiplier: 0 }],
        },
        sites: [],
      })
    ).toThrow(/travelMultiplier must be positive/);
  });

  it("uses the same cost to choose the route and to step the resident along it", () => {
    const harness = createVillageHarness({
      layout: {
        graph,
        sites: [{ id: "store", kind: "store", nodeIds: ["store"], rule: { type: "store" } }],
      },
      residents: [{ id: "carrier", homeNodeId: "home", carried: { food: 1 } }],
      config: { edgeTravelSeconds: 0.5, hungerPerSecond: 0 },
    });
    for (let tick = 0; tick < 60; tick += 1) harness.step();

    const depart = harness.getEvents().find((event) => event.kind === "travel_started");
    const arrive = harness.getEvents().find((event) => event.kind === "travel_arrived");
    expect(depart?.summary).toContain("3 edges");
    expect(arrive?.nodeId).toBe("store");
    expect(arrive!.time - depart!.time).toBeCloseTo(0.76, 5);
  });

  it("preserves distance already walked when the surface under a resident changes", () => {
    const layout = {
      graph: {
        nodes: [{ id: "home" }, { id: "store" }],
        edges: [{ id: "lane", kind: "path" as const, from: "home", to: "store", passable: true }],
      },
      sites: [{ id: "store", kind: "store", nodeIds: ["store"], rule: { type: "store" as const } }],
    };
    const harness = createVillageHarness({
      layout,
      residents: [{ id: "carrier", homeNodeId: "home", carried: { food: 1 } }],
      config: { edgeTravelSeconds: 1, hungerPerSecond: 0 },
    });
    for (let tick = 0; tick <= 25; tick += 1) harness.step();
    expect(harness.getState().residents[0]?.travel?.legRemainingSeconds).toBe(0.5);

    harness.applyCommand({
      type: "apply_environment",
      delta: {
        baseRevision: 0,
        revision: 1,
        causeId: null,
        layout: {
          ...layout,
          graph: {
            ...layout.graph,
            edges: layout.graph.edges.map((edge) => ({ ...edge, travelMultiplier: 0.6 })),
          },
        },
      },
    });
    expect(harness.getState().residents[0]?.travel?.legRemainingSeconds).toBe(0.3);
    expect(harness.getEvents().some((event) => event.kind === "route_invalidated")).toBe(false);
    for (let tick = 0; tick < 15; tick += 1) harness.step();
    expect(harness.getEvents().find((event) => event.kind === "travel_arrived")?.nodeId).toBe("store");
  });
});
