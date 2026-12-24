import { describe, expect, it } from "vitest";
import {
  DEFAULT_SIGHT_HOPS,
  MAX_KNOWN_SITES,
  createResidentMemory,
  exchangeResidentMemory,
  filterKnownSites,
  findExplorationFrontier,
  nodesWithinHops,
  observeNeighborhood,
  type VillageResidentMemory,
  type VillageSiteMemoryEntry,
} from "../memory";
import { compareVillageIds } from "../graph";
import type {
  VillageGraph,
  VillageSiteDefinition,
} from "../types";

function makeGraph(
  nodes: readonly string[],
  edges: ReadonlyArray<
    readonly [id: string, from: string, to: string, passable?: boolean]
  >
): VillageGraph {
  return {
    nodes: nodes.map((id) => ({ id })),
    edges: edges.map(([id, from, to, passable = true]) => ({
      id,
      from,
      to,
      kind: "path",
      passable,
    })),
  };
}

function storeSite(
  id: string,
  nodeIds: readonly string[]
): VillageSiteDefinition {
  return {
    id,
    kind: "store",
    nodeIds,
    rule: { type: "store" },
  };
}

function manualMemory(
  nodeIds: readonly string[],
  entries: readonly VillageSiteMemoryEntry[]
): VillageResidentMemory {
  const knownSites: Record<string, VillageSiteMemoryEntry> = {};
  const sorted = [...entries].sort((left, right) =>
    compareVillageIds(left.siteId, right.siteId)
  );
  for (const entry of sorted) knownSites[entry.siteId] = entry;
  return {
    knownNodeIds: [...new Set(nodeIds)].sort(compareVillageIds),
    knownSites,
  };
}

describe("nodesWithinHops", () => {
  // a - b - c - d - e, with b - e closed and a separate a2 - e2 closed.
  const graph = makeGraph(
    ["a", "b", "c", "d", "e"],
    [
      ["e1", "a", "b"],
      ["e2", "b", "c"],
      ["e3", "c", "d"],
      ["e4", "b", "e", false],
      ["e5", "d", "e"],
    ]
  );

  it("returns sorted node IDs within the hop radius including the start", () => {
    expect(nodesWithinHops(graph, "b", 0)).toEqual(["b"]);
    expect(nodesWithinHops(graph, "b", 1)).toEqual(["a", "b", "c"]);
    expect(nodesWithinHops(graph, "b", 2)).toEqual(["a", "b", "c", "d"]);
    expect(nodesWithinHops(graph, "b", 3)).toEqual(["a", "b", "c", "d", "e"]);
    expect(DEFAULT_SIGHT_HOPS).toBe(3);
  });

  it("ignores closed edges and returns empty for unknown or invalid starts", () => {
    const sparse = makeGraph(
      ["a", "b", "c"],
      [
        ["e1", "a", "b", false],
        ["e2", "b", "c"],
      ]
    );
    expect(nodesWithinHops(sparse, "a", 5)).toEqual(["a"]);
    expect(nodesWithinHops(sparse, "c", 1)).toEqual(["b", "c"]);
    expect(nodesWithinHops(sparse, "missing", 3)).toEqual([]);
    expect(nodesWithinHops(graph, "b", -1)).toEqual([]);
    expect(nodesWithinHops(graph, "b", Number.NaN)).toEqual([]);
  });

  it("is independent of input node and edge ordering", () => {
    const reversed = makeGraph(
      ["e", "d", "c", "b", "a"],
      [
        ["e5", "d", "e"],
        ["e4", "b", "e", false],
        ["e3", "c", "d"],
        ["e2", "b", "c"],
        ["e1", "a", "b"],
      ]
    );
    const forwardResult = nodesWithinHops(graph, "b", 2);
    for (let run = 0; run < 3; run += 1) {
      expect(nodesWithinHops(reversed, "b", 2)).toEqual(forwardResult);
    }
  });
});

describe("createResidentMemory", () => {
  const graph = makeGraph(
    ["a", "b", "c", "d", "e"],
    [
      ["e1", "a", "b"],
      ["e2", "b", "c"],
      ["e3", "c", "d"],
      ["e4", "d", "e"],
    ]
  );
  const sites = [
    storeSite("site-e", ["e"]),
    storeSite("site-b", ["b"]),
    storeSite("site-c", ["c"]),
    storeSite("site-multi", ["e", "a"]),
    storeSite("site-a", ["a"]),
  ];

  it("seeds nodes and sites inside the initial sight radius", () => {
    const memory = createResidentMemory(graph, sites, "a", 1, 7);
    expect(memory.knownNodeIds).toEqual(["a", "b"]);
    expect(Object.keys(memory.knownSites)).toEqual([
      "site-a",
      "site-b",
      "site-multi",
    ]);
    expect(memory.knownSites["site-a"]).toEqual({
      siteId: "site-a",
      lastSeenAtSeconds: 7,
      provenance: "initial",
      sourceResidentId: null,
    });
    expect(memory.knownSites["site-b"]?.provenance).toBe("initial");
    expect(memory.knownSites["site-c"]).toBeUndefined();
  });

  it("uses default hops and zero elapsed time when omitted", () => {
    const memory = createResidentMemory(graph, sites, "a");
    expect(memory.knownNodeIds).toEqual(["a", "b", "c", "d"]);
    expect(Object.keys(memory.knownSites)).toEqual([
      "site-a",
      "site-b",
      "site-c",
      "site-multi",
    ]);
    expect(memory.knownSites["site-a"]?.lastSeenAtSeconds).toBe(0);
  });

  it("marks only sites with an access node in radius", () => {
    const memory = createResidentMemory(graph, sites, "a", 0, 2);
    expect(memory.knownNodeIds).toEqual(["a"]);
    expect(Object.keys(memory.knownSites)).toEqual(["site-a", "site-multi"]);
  });
});

describe("observeNeighborhood", () => {
  const graph = makeGraph(
    ["a", "b", "c", "d", "e"],
    [
      ["e1", "a", "b"],
      ["e2", "b", "c"],
      ["e3", "c", "d"],
      ["e4", "d", "e"],
    ]
  );
  const sites = [
    storeSite("site-a", ["a"]),
    storeSite("site-b", ["b"]),
    storeSite("site-c", ["c"]),
    storeSite("site-d", ["d"]),
    storeSite("site-e", ["e"]),
  ];

  it("expands known nodes, refreshes visible sites and reports new sites", () => {
    const initial = createResidentMemory(graph, sites, "a", 1, 1);
    const observed = observeNeighborhood(initial, graph, sites, "b", 5, 1);
    expect(observed.memory.knownNodeIds).toEqual(["a", "b", "c"]);
    expect(observed.newlyDiscoveredSiteIds).toEqual(["site-c"]);
    expect(observed.memory.knownSites["site-a"]).toEqual({
      siteId: "site-a",
      lastSeenAtSeconds: 5,
      provenance: "direct_sight",
      sourceResidentId: null,
    });
    expect(observed.memory.knownSites["site-b"]).toEqual({
      siteId: "site-b",
      lastSeenAtSeconds: 5,
      provenance: "direct_sight",
      sourceResidentId: null,
    });
    expect(observed.memory.knownSites["site-c"]).toEqual({
      siteId: "site-c",
      lastSeenAtSeconds: 5,
      provenance: "direct_sight",
      sourceResidentId: null,
    });
    expect(observed.memory.knownSites["site-d"]).toBeUndefined();
    // Input memory is untouched (pure).
    expect(initial.knownNodeIds).toEqual(["a", "b"]);
    expect(initial.knownSites["site-b"]?.lastSeenAtSeconds).toBe(1);
    expect(initial.knownSites["site-b"]?.provenance).toBe("initial");
  });

  it("does not regress a fresher timestamp with an older observation", () => {
    const memory = manualMemory(
      ["a", "b"],
      [
        {
          siteId: "site-b",
          lastSeenAtSeconds: 10,
          provenance: "direct_sight",
          sourceResidentId: null,
        },
        {
          siteId: "site-a",
          lastSeenAtSeconds: 8,
          provenance: "gossip",
          sourceResidentId: "other",
        },
      ]
    );
    const observed = observeNeighborhood(memory, graph, sites, "a", 6, 1);
    expect(observed.newlyDiscoveredSiteIds).toEqual([]);
    expect(observed.memory.knownSites["site-b"]).toEqual({
      siteId: "site-b",
      lastSeenAtSeconds: 10,
      provenance: "direct_sight",
      sourceResidentId: null,
    });
    expect(observed.memory.knownSites["site-a"]?.lastSeenAtSeconds).toBe(8);
    expect(observed.memory.knownSites["site-a"]?.provenance).toBe("gossip");
  });

  it("keeps prior known nodes and sites outside the new sight radius", () => {
    const initial = createResidentMemory(graph, sites, "a", 10, 10);
    const observed = observeNeighborhood(initial, graph, sites, "e", 20, 0);
    expect(observed.memory.knownNodeIds).toEqual(["a", "b", "c", "d", "e"]);
    expect(observed.newlyDiscoveredSiteIds).toEqual([]);
    expect(observed.memory.knownSites["site-a"]?.lastSeenAtSeconds).toBe(10);
    expect(observed.memory.knownSites["site-e"]?.lastSeenAtSeconds).toBe(20);
  });

  it("handles an unknown current node without corrupting memory", () => {
    const initial = createResidentMemory(graph, sites, "a", 1, 2);
    const observed = observeNeighborhood(initial, graph, sites, "missing", 9, 2);
    expect(observed.memory).toEqual(initial);
    expect(observed.newlyDiscoveredSiteIds).toEqual([]);
  });

  it("caps retained sites deterministically at MAX_KNOWN_SITES", () => {
    const manySites: VillageSiteDefinition[] = [];
    for (let index = 0; index < 60; index += 1) {
      manySites.push(storeSite(`site-${String(index).padStart(2, "0")}`, ["a"]));
    }
    const observed = observeNeighborhood(
      manualMemory([], []),
      graph,
      manySites,
      "a",
      4,
      0
    );
    expect(MAX_KNOWN_SITES).toBe(48);
    expect(Object.keys(observed.memory.knownSites)).toHaveLength(48);
    expect(observed.memory.knownSites["site-00"]).toBeDefined();
    expect(observed.memory.knownSites["site-47"]).toBeDefined();
    expect(observed.memory.knownSites["site-48"]).toBeUndefined();
    expect(observed.newlyDiscoveredSiteIds).toHaveLength(48);
  });
});

describe("exchangeResidentMemory", () => {
  it("shares known sites both ways with gossip provenance", () => {
    const memoryA = manualMemory(
      ["a"],
      [
        {
          siteId: "site-a",
          lastSeenAtSeconds: 3,
          provenance: "initial",
          sourceResidentId: null,
        },
        {
          siteId: "site-shared",
          lastSeenAtSeconds: 5,
          provenance: "direct_sight",
          sourceResidentId: null,
        },
      ]
    );
    const memoryB = manualMemory(
      ["b"],
      [
        {
          siteId: "site-b",
          lastSeenAtSeconds: 4,
          provenance: "initial",
          sourceResidentId: null,
        },
        {
          siteId: "site-shared",
          lastSeenAtSeconds: 5,
          provenance: "direct_sight",
          sourceResidentId: null,
        },
      ]
    );

    const result = exchangeResidentMemory(memoryA, "resident-a", memoryB, "resident-b", 12);

    expect(result.learnedByA).toEqual(["site-b"]);
    expect(result.learnedByB).toEqual(["site-a"]);
    expect(Object.keys(result.memoryA.knownSites)).toEqual([
      "site-a",
      "site-b",
      "site-shared",
    ]);
    expect(result.memoryA.knownSites["site-b"]).toEqual({
      siteId: "site-b",
      lastSeenAtSeconds: 4,
      provenance: "gossip",
      sourceResidentId: "resident-b",
    });
    expect(result.memoryB.knownSites["site-a"]).toEqual({
      siteId: "site-a",
      lastSeenAtSeconds: 3,
      provenance: "gossip",
      sourceResidentId: "resident-a",
    });
    // Equal/fresher own observations keep their own provenance and source.
    expect(result.memoryA.knownSites["site-a"]?.provenance).toBe("initial");
    expect(result.memoryA.knownSites["site-shared"]).toEqual({
      siteId: "site-shared",
      lastSeenAtSeconds: 5,
      provenance: "direct_sight",
      sourceResidentId: null,
    });
    expect(result.memoryB.knownSites["site-shared"]?.provenance).toBe("direct_sight");
    // Gossip does not rewrite node knowledge or mutate inputs.
    expect(result.memoryA.knownNodeIds).toEqual(["a"]);
    expect(result.memoryB.knownNodeIds).toEqual(["b"]);
    expect(Object.keys(memoryA.knownSites)).toEqual(["site-a", "site-shared"]);
    expect(Object.keys(memoryB.knownSites)).toEqual(["site-b", "site-shared"]);
  });

  it("preserves the fresher timestamp per site and attributes gossip to its source", () => {
    const memoryA = manualMemory(
      ["a"],
      [
        {
          siteId: "site-shared",
          lastSeenAtSeconds: 10,
          provenance: "direct_sight",
          sourceResidentId: null,
        },
        {
          siteId: "site-newer-elsewhere",
          lastSeenAtSeconds: 2,
          provenance: "direct_sight",
          sourceResidentId: null,
        },
      ]
    );
    const memoryB = manualMemory(
      ["b"],
      [
        {
          siteId: "site-shared",
          lastSeenAtSeconds: 15,
          provenance: "direct_sight",
          sourceResidentId: null,
        },
        {
          siteId: "site-newer-elsewhere",
          lastSeenAtSeconds: 11,
          provenance: "gossip",
          sourceResidentId: "resident-c",
        },
      ]
    );

    const result = exchangeResidentMemory(memoryA, "resident-a", memoryB, "resident-b", 20);

    expect(result.learnedByA).toEqual([]);
    expect(result.learnedByB).toEqual([]);
    expect(result.memoryA.knownSites["site-shared"]).toEqual({
      siteId: "site-shared",
      lastSeenAtSeconds: 15,
      provenance: "gossip",
      sourceResidentId: "resident-b",
    });
    expect(result.memoryA.knownSites["site-newer-elsewhere"]).toEqual({
      siteId: "site-newer-elsewhere",
      lastSeenAtSeconds: 11,
      provenance: "gossip",
      sourceResidentId: "resident-b",
    });
    // Resident B already had fresher entries and keeps its own provenance.
    expect(result.memoryB.knownSites["site-shared"]).toEqual({
      siteId: "site-shared",
      lastSeenAtSeconds: 15,
      provenance: "direct_sight",
      sourceResidentId: null,
    });
    expect(result.memoryB.knownSites["site-newer-elsewhere"]).toEqual({
      siteId: "site-newer-elsewhere",
      lastSeenAtSeconds: 11,
      provenance: "gossip",
      sourceResidentId: "resident-c",
    });
  });

  it("is symmetric, idempotent and respects MAX_KNOWN_SITES", () => {
    const entriesA: VillageSiteMemoryEntry[] = [];
    const entriesB: VillageSiteMemoryEntry[] = [];
    for (let index = 0; index < 30; index += 1) {
      entriesA.push({
        siteId: `site-a-${String(index).padStart(2, "0")}`,
        lastSeenAtSeconds: index,
        provenance: "initial",
        sourceResidentId: null,
      });
      entriesB.push({
        siteId: `site-b-${String(index).padStart(2, "0")}`,
        lastSeenAtSeconds: 100 + index,
        provenance: "initial",
        sourceResidentId: null,
      });
    }
    const memoryA = manualMemory(["a"], entriesA);
    const memoryB = manualMemory(["b"], entriesB);
    const first = exchangeResidentMemory(memoryA, "a", memoryB, "b", 200);
    expect(Object.keys(first.memoryA.knownSites)).toHaveLength(MAX_KNOWN_SITES);
    expect(Object.keys(first.memoryB.knownSites)).toHaveLength(MAX_KNOWN_SITES);
    expect(first.learnedByA).toHaveLength(30);
    expect(first.learnedByB).toHaveLength(18);
    // Freshest timestamps win the cap.
    expect(first.memoryA.knownSites["site-b-00"]?.lastSeenAtSeconds).toBe(100);
    expect(first.memoryA.knownSites["site-a-00"]).toBeUndefined();
    expect(first.memoryA.knownSites["site-b-29"]?.lastSeenAtSeconds).toBe(129);

    const second = exchangeResidentMemory(
      first.memoryA,
      "a",
      first.memoryB,
      "b",
      201
    );
    expect(second.learnedByA).toEqual([]);
    expect(second.learnedByB).toEqual([]);
    expect(second.memoryA).toEqual(first.memoryA);
    expect(second.memoryB).toEqual(first.memoryB);
  });
});

describe("findExplorationFrontier", () => {
  // a - b - c - d, plus branch a - f and a disconnected g via closed edge.
  const graph = makeGraph(
    ["a", "b", "c", "d", "f", "g"],
    [
      ["e1", "a", "b"],
      ["e2", "b", "c"],
      ["e3", "c", "d"],
      ["e4", "a", "f"],
      ["e5", "a", "g", false],
    ]
  );

  it("prefers an unknown passable node adjacent to known nodes, lowest ID first", () => {
    const memory = manualMemory(["a", "b"], []);
    expect(findExplorationFrontier(memory, graph, "b")).toBe("c");
    // Frontier f is also adjacent to known a, but c sorts first.
    expect(findExplorationFrontier(memory, graph, "b")).toBe("c");
  });

  it("prioritizes reachable novelty-spiked nodes and breaks ties by ID", () => {
    const memory = manualMemory(["a", "b"], []);
    expect(
      findExplorationFrontier(memory, graph, "b", { d: 2 })
    ).toBe("d");
    expect(
      findExplorationFrontier(memory, graph, "b", { d: 2, c: 5 })
    ).toBe("c");
    expect(
      findExplorationFrontier(memory, graph, "b", { f: 3, c: 3 })
    ).toBe("c");
    // Known nodes and non-positive scores are not exploration targets.
    expect(
      findExplorationFrontier(memory, graph, "b", { a: 99, b: 99, c: 0 })
    ).toBe("c");
    expect(
      findExplorationFrontier(memory, graph, "b", { c: -5 })
    ).toBe("c");
  });

  it("only considers reachable unknown nodes", () => {
    const memory = manualMemory(["a", "b"], []);
    // g is unknown and novelty-spiked but only reachable through a closed edge.
    expect(findExplorationFrontier(memory, graph, "a", { g: 100 })).toBe("c");
    const trapped = manualMemory(["a", "b", "c", "d", "f"], []);
    expect(findExplorationFrontier(trapped, graph, "b", { g: 100 })).toBeNull();
  });

  it("returns null when there is no unknown frontier or current is missing", () => {
    const allKnown = manualMemory(["a", "b", "c", "d", "f"], []);
    expect(findExplorationFrontier(allKnown, graph, "a")).toBeNull();
    const memory = manualMemory(["a"], []);
    expect(findExplorationFrontier(memory, graph, "missing")).toBeNull();
    expect(findExplorationFrontier(manualMemory([], []), graph, "a")).toBeNull();
  });

  it("breaks equal frontier candidates deterministically by ID", () => {
    const branching = makeGraph(
      ["start", "z", "m", "a"],
      [
        ["e1", "start", "z"],
        ["e2", "start", "m"],
        ["e3", "start", "a"],
      ]
    );
    const memory = manualMemory(["start"], []);
    const expected = "a";
    for (let run = 0; run < 3; run += 1) {
      expect(findExplorationFrontier(memory, branching, "start")).toBe(expected);
    }
  });
});

describe("filterKnownSites", () => {
  const sites = [
    storeSite("site-b", ["b"]),
    storeSite("site-a", ["a"]),
    storeSite("site-c", ["c"]),
  ];

  it("returns all sites unchanged when memory is undefined", () => {
    const filtered = filterKnownSites(sites, undefined);
    expect(filtered).toBe(sites);
  });

  it("keeps only known sites in input order", () => {
    const memory = manualMemory(
      ["a"],
      [
        {
          siteId: "site-c",
          lastSeenAtSeconds: 1,
          provenance: "initial",
          sourceResidentId: null,
        },
        {
          siteId: "site-a",
          lastSeenAtSeconds: 1,
          provenance: "initial",
          sourceResidentId: null,
        },
        {
          siteId: "site-missing",
          lastSeenAtSeconds: 1,
          provenance: "gossip",
          sourceResidentId: "someone",
        },
      ]
    );
    expect(filterKnownSites(sites, memory).map((site) => site.id)).toEqual([
      "site-a",
      "site-c",
    ]);
  });
});

describe("determinism", () => {
  it("produces identical memory, gossip and frontier across repeated runs", () => {
    const forward = makeGraph(
      ["a", "b", "c", "d", "e"],
      [
        ["e1", "a", "b"],
        ["e2", "b", "c"],
        ["e3", "c", "d"],
        ["e4", "d", "e"],
      ]
    );
    const reversed = makeGraph(
      ["e", "d", "c", "b", "a"],
      [
        ["e4", "d", "e"],
        ["e3", "c", "d"],
        ["e2", "b", "c"],
        ["e1", "a", "b"],
      ]
    );
    const sites = [
      storeSite("site-e", ["e"]),
      storeSite("site-c", ["c"]),
      storeSite("site-a", ["a"]),
      storeSite("site-b", ["b"]),
      storeSite("site-d", ["d"]),
    ];

    const run = (graph: VillageGraph) => {
      const memoryA = createResidentMemory(graph, sites, "a", 1, 2);
      const memoryB = createResidentMemory(graph, sites, "d", 1, 3);
      const observedA = observeNeighborhood(
        memoryA,
        graph,
        sites,
        "b",
        6,
        1
      );
      const observedB = observeNeighborhood(
        memoryB,
        graph,
        sites,
        "e",
        7,
        1
      );
      const gossip = exchangeResidentMemory(
        observedA.memory,
        "resident-a",
        observedB.memory,
        "resident-b",
        8
      );
      return {
        observedA,
        observedB,
        gossip,
        frontierA: findExplorationFrontier(
          gossip.memoryA,
          graph,
          "a",
          { e: 4, d: 4 }
        ),
        frontierB: findExplorationFrontier(gossip.memoryB, graph, "e"),
      };
    };

    const baseline = run(forward);
    for (let iteration = 0; iteration < 3; iteration += 1) {
      expect(run(forward)).toEqual(baseline);
      expect(run(reversed)).toEqual(baseline);
    }
    expect(baseline.gossip.memoryA.knownNodeIds).toEqual(["a", "b", "c"]);
    expect(baseline.gossip.memoryB.knownNodeIds).toEqual(["c", "d", "e"]);
    expect(baseline.frontierA).toBe("d");
    expect(baseline.frontierB).toBe("b");
  });
});
