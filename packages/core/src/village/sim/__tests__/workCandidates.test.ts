import { describe, expect, it } from "vitest";

import { createProduceRule, createStoreRule } from "../rules";
import type {
  VillageCommitment,
  VillageSiteDefinition,
  VillageSimState,
  VillageStoreState,
} from "../types";
import { findBestStore, findProductionCandidate } from "../workCandidates";
import { minimalSimState, residentIdle } from "./villageTestKit";

const GRAPH = {
  nodes: [
    { id: "home" },
    { id: "near" },
    { id: "far" },
    { id: "work" },
  ],
  edges: [
    { id: "home-near", from: "home", to: "near", kind: "path" as const, passable: true },
    { id: "near-far", from: "near", to: "far", kind: "path" as const, passable: true },
    { id: "far-work", from: "far", to: "work", kind: "path" as const, passable: true },
  ],
};

function storeSite(id: string, nodeId: string): VillageSiteDefinition {
  return {
    id,
    kind: "storehouse",
    nodeIds: [nodeId],
    rule: createStoreRule(),
  };
}

function store(
  siteId: string,
  nodeId: string,
  cargo: Record<string, number>
): VillageStoreState {
  return { siteId, nodeId, cargo };
}

function commitment(
  overrides: Partial<VillageCommitment> & Pick<VillageCommitment, "storeId" | "item" | "quantity">
): VillageCommitment {
  return {
    id: "commitment",
    residentId: "other",
    purpose: "site_input",
    createdAtSeconds: 0,
    causeEventId: null,
    ...overrides,
  };
}

function testState(
  stores: VillageStoreState[],
  commitments: VillageCommitment[] = []
): VillageSimState {
  return minimalSimState({
    graph: GRAPH,
    sites: stores.map((entry) => storeSite(entry.siteId, entry.nodeId)),
    stores,
    commitments,
    residents: [residentIdle({ id: "r1", nodeId: "home", capacity: 4 })],
  });
}

describe("findBestStore with commitments", () => {
  it("picks the nearest reachable store regardless of commitments when no cargo is required", () => {
    const state = testState(
      [
        store("store-near", "near", { food: 1 }),
        store("store-far", "far", { food: 4 }),
      ],
      [
        commitment({
          id: "c1",
          storeId: "store-near",
          item: "food",
          quantity: 1,
        }),
      ]
    );

    const result = findBestStore(state, state.residents[0]!);

    expect(result?.store.siteId).toBe("store-near");
    expect(result?.route.nodeIds).toEqual(["near"]);
  });

  it("skips a closer store when commitments leave too little of the required item", () => {
    const state = testState(
      [
        store("store-near", "near", { food: 3 }),
        store("store-far", "far", { food: 2 }),
      ],
      [
        commitment({
          id: "c1",
          storeId: "store-near",
          item: "food",
          quantity: 2,
        }),
      ]
    );

    const result = findBestStore(state, state.residents[0]!, { food: 2 });

    expect(result?.store.siteId).toBe("store-far");
    expect(result?.route.nodeIds).toEqual(["near", "far"]);
  });

  it("still uses the closer store when commitments leave enough of the required item", () => {
    const state = testState(
      [
        store("store-near", "near", { food: 3 }),
        store("store-far", "far", { food: 10 }),
      ],
      [
        commitment({
          id: "c1",
          storeId: "store-near",
          item: "food",
          quantity: 1,
        }),
      ]
    );

    const result = findBestStore(state, state.residents[0]!, { food: 2 });

    expect(result?.store.siteId).toBe("store-near");
  });

  it("ignores commitments on other items or other stores", () => {
    const state = testState(
      [
        store("store-near", "near", { food: 2, materials: 1 }),
        store("store-far", "far", { food: 4 }),
      ],
      [
        commitment({
          id: "c1",
          storeId: "store-near",
          item: "materials",
          quantity: 1,
        }),
        commitment({
          id: "c2",
          storeId: "store-far",
          item: "food",
          quantity: 4,
        }),
      ]
    );

    const result = findBestStore(state, state.residents[0]!, { food: 1 });

    expect(result?.store.siteId).toBe("store-near");
  });

  it("returns null when commitments consume every store's required stock", () => {
    const state = testState(
      [
        store("store-near", "near", { food: 2 }),
        store("store-far", "far", { food: 1 }),
      ],
      [
        commitment({
          id: "c1",
          storeId: "store-near",
          item: "food",
          quantity: 2,
        }),
        commitment({
          id: "c2",
          storeId: "store-far",
          item: "food",
          quantity: 1,
        }),
      ]
    );

    expect(findBestStore(state, state.residents[0]!, { food: 1 })).toBeNull();
    expect(findBestStore(state, state.residents[0]!)?.store.siteId).toBe(
      "store-near"
    );
  });

  it("tie-breaks equal-cost stores by site id", () => {
    const state = minimalSimState({
      graph: GRAPH,
      sites: [
        storeSite("store-b", "near"),
        storeSite("store-a", "near"),
      ],
      stores: [
        store("store-b", "near", { food: 1 }),
        store("store-a", "near", { food: 1 }),
      ],
      residents: [residentIdle({ id: "r1", nodeId: "home" })],
    });

    expect(findBestStore(state, state.residents[0]!)?.store.siteId).toBe(
      "store-a"
    );
  });
});

function productionState(
  stores: VillageStoreState[],
  commitments: VillageCommitment[] = [],
  inputs: Record<string, number> = { materials: 1 }
): VillageSimState {
  const garden: VillageSiteDefinition = {
    id: "garden",
    kind: "garden",
    nodeIds: ["work"],
    rule: createProduceRule({
      workSeconds: 1,
      inputs,
      outputs: { food: 1 },
    }),
  };
  return minimalSimState({
    graph: GRAPH,
    sites: [...stores.map((entry) => storeSite(entry.siteId, entry.nodeId)), garden],
    siteStates: { garden: { progressSeconds: 0, completed: 0 } },
    stores,
    commitments,
    residents: [residentIdle({ id: "r1", nodeId: "home", capacity: 4 })],
  });
}

describe("findProductionCandidate with commitments", () => {
  it("selects a farther input store when the closer store's inputs are committed", () => {
    const state = productionState(
      [
        store("store-near", "near", { materials: 2 }),
        store("store-far", "far", { materials: 1 }),
      ],
      [
        commitment({
          id: "c1",
          storeId: "store-near",
          item: "materials",
          quantity: 2,
        }),
      ]
    );

    const result = findProductionCandidate(state, state.residents[0]!);

    expect(result?.site.id).toBe("garden");
    expect(result?.workNodeId).toBe("work");
    expect(result?.inputStore?.siteId).toBe("store-far");
    expect(result?.inputs).toEqual({ materials: 1 });
    // home -> work costs 3; home -> store-far costs 2.
    expect(result?.score).toBe(5);
  });

  it("uses the closer input store when commitments leave enough inputs", () => {
    const state = productionState(
      [
        store("store-near", "near", { materials: 2 }),
        store("store-far", "far", { materials: 4 }),
      ],
      [
        commitment({
          id: "c1",
          storeId: "store-near",
          item: "materials",
          quantity: 1,
        }),
      ]
    );

    const result = findProductionCandidate(state, state.residents[0]!);

    expect(result?.inputStore?.siteId).toBe("store-near");
    // home -> work costs 3; home -> store-near costs 1.
    expect(result?.score).toBe(4);
  });

  it("returns null when commitments consume all available inputs", () => {
    const state = productionState(
      [
        store("store-near", "near", { materials: 2 }),
        store("store-far", "far", { materials: 1 }),
      ],
      [
        commitment({
          id: "c1",
          storeId: "store-near",
          item: "materials",
          quantity: 2,
        }),
        commitment({
          id: "c2",
          storeId: "store-far",
          item: "materials",
          quantity: 1,
        }),
      ]
    );

    expect(findProductionCandidate(state, state.residents[0]!)).toBeNull();
  });

  it("requires a reachable store even for a zero-input production rule", () => {
    const state = productionState(
      [store("store-near", "near", { materials: 1 })],
      [],
      {}
    );

    const result = findProductionCandidate(state, state.residents[0]!);
    expect(result?.site.id).toBe("garden");
    expect(result?.inputStore).toBeNull();
    expect(result?.score).toBe(3);

    const isolated = minimalSimState({
      ...minimalSimState({ residents: state.residents }),
      graph: {
        nodes: [{ id: "home" }, { id: "island" }, { id: "work" }],
        edges: [
          { id: "home-work", from: "home", to: "work", kind: "path", passable: true },
        ],
      },
      sites: [
        storeSite("store-island", "island"),
        {
          id: "garden",
          kind: "garden",
          nodeIds: ["work"],
          rule: createProduceRule({ workSeconds: 1, inputs: {}, outputs: { food: 1 } }),
        },
      ],
      siteStates: { garden: { progressSeconds: 0, completed: 0 } },
      stores: [store("store-island", "island", { materials: 1 })],
    });
    expect(findProductionCandidate(isolated, isolated.residents[0]!)).toBeNull();
  });

  it("tie-breaks equal-score production sites by site id", () => {
    const state = minimalSimState({
      graph: GRAPH,
      sites: [
        storeSite("store-near", "near"),
        {
          id: "garden-b",
          kind: "garden",
          nodeIds: ["work"],
          rule: createProduceRule({ workSeconds: 1, inputs: {}, outputs: { food: 1 } }),
        },
        {
          id: "garden-a",
          kind: "garden",
          nodeIds: ["work"],
          rule: createProduceRule({ workSeconds: 1, inputs: {}, outputs: { food: 1 } }),
        },
      ],
      siteStates: {
        "garden-a": { progressSeconds: 0, completed: 0 },
        "garden-b": { progressSeconds: 0, completed: 0 },
      },
      stores: [store("store-near", "near", { materials: 1 })],
      residents: [residentIdle({ id: "r1", nodeId: "home" })],
    });

    expect(findProductionCandidate(state, state.residents[0]!)?.site.id).toBe(
      "garden-a"
    );
  });
});
