import { describe, expect, it } from "vitest";
import {
  DEFAULT_VILLAGE_EMERGENCE_FLAGS,
  DEFAULT_VILLAGE_PACING_CONFIG,
  createDefaultDrives,
  createHearthSiteDefinition,
  createHomeRule,
  createProduceRule,
  createProjectRule,
  createRepairEdgeRule,
  createVillageSimState,
  createStoreRule,
  findVillageRoute,
  normalizeVillageLayout,
  observeVillageSim,
  villageRouteOptions,
  stepVillageSim,
  type VillageLayout,
} from "..";
import {
  createResidentMemory,
  exchangeResidentMemory,
  observeNeighborhood,
} from "../memory";
import {
  applyEnvironmentLayout,
  baseConfig,
  runSteps,
  secondsToSteps,
} from "./helpers";

function pathEdge(
  id: string,
  from: string,
  to: string,
  travelMultiplier?: number
) {
  return {
    id,
    from,
    to,
    kind: "path" as const,
    passable: true,
    ...(travelMultiplier !== undefined ? { travelMultiplier } : {}),
  };
}

function nodeList(ids: readonly string[]) {
  return ids.map((id) => ({ id }));
}

function simpleFoodLayout(): VillageLayout {
  return {
    graph: {
      nodes: nodeList(["home", "store"]),
      edges: [pathEdge("home-store", "home", "store")],
    },
    sites: [
      {
        id: "home-site",
        kind: "home",
        nodeIds: ["home"],
        rule: createHomeRule(2),
      },
      {
        id: "store",
        kind: "storehouse",
        nodeIds: ["store"],
        rule: createStoreRule(),
      },
    ],
  };
}

describe("village emergence kernel", () => {
  it("keeps flags-off behavior legacy-shaped with no resident emergence fields", () => {
    const create = (emergence?: typeof DEFAULT_VILLAGE_EMERGENCE_FLAGS) =>
      createVillageSimState({
        seed: 21,
        layout: {
          graph: {
            nodes: nodeList(["home", "store", "garden"]),
            edges: [
              pathEdge("home-store", "home", "store"),
              pathEdge("home-garden", "home", "garden"),
              pathEdge("garden-store", "garden", "store"),
            ],
          },
          sites: [
            {
              id: "home-site",
              kind: "home",
              nodeIds: ["home"],
              rule: createHomeRule(1),
            },
            {
              id: "store",
              kind: "storehouse",
              nodeIds: ["store"],
              rule: createStoreRule(),
            },
            {
              id: "garden",
              kind: "garden",
              nodeIds: ["garden"],
              rule: createProduceRule({
                workSeconds: 0.2,
                inputs: {},
                outputs: { food: 1 },
              }),
            },
          ],
        },
        residents: [
          {
            id: "r1",
            nodeId: "home",
            homeNodeId: "home",
            capacity: 1,
            hunger: 0.2,
          },
        ],
        storeCargo: { food: 0 },
        config: baseConfig({
          targetStock: { food: 2 },
          ...(emergence
            ? { emergence: { ...emergence } }
            : {}),
        }),
      });

    const defaultRun = runSteps(create(), 80);
    const explicitOffRun = runSteps(
      create(DEFAULT_VILLAGE_EMERGENCE_FLAGS),
      80
    );
    const defaultObservation = observeVillageSim(defaultRun);
    const offObservation = observeVillageSim(explicitOffRun);
    expect(defaultObservation.residents).toEqual(offObservation.residents);
    expect(defaultObservation.totals).toEqual(offObservation.totals);
    for (const resident of defaultObservation.residents) {
      expect("drives" in resident).toBe(false);
      expect("skills" in resident).toBe(false);
      expect("reaction" in resident).toBe(false);
      expect("lastDecisionTrace" in resident).toBe(false);
    }
    expect(defaultRun.residents[0]!.drives).toBeUndefined();
    expect(defaultRun.fieldState).toBeUndefined();
  });

  it("preserves hearth advertisements, field emissions and regrowth metadata", () => {
    const hearth = createHearthSiteDefinition({
      id: "hearth",
      nodeIds: ["hearth-node"],
      label: "Shared Hearth",
    });
    const layout: VillageLayout = {
      graph: {
        nodes: nodeList(["home", "hearth-node"]),
        edges: [pathEdge("home-hearth", "home", "hearth-node")],
      },
      sites: [
        {
          id: "home-site",
          kind: "home",
          nodeIds: ["home"],
          rule: createHomeRule(2),
        },
        hearth,
      ],
    };
    const normalized = normalizeVillageLayout(layout);
    const normalizedHearth = normalized.sites.find(
      (site) => site.id === "hearth"
    )!;
    expect(normalizedHearth.advertisements).toEqual(hearth.advertisements);
    expect(normalizedHearth.fieldEmissions).toEqual(hearth.fieldEmissions);
    expect(normalizedHearth.advertisements).not.toBe(hearth.advertisements);
    expect(normalizedHearth.fieldEmissions).not.toBe(hearth.fieldEmissions);

    const state = createVillageSimState({
      seed: 1,
      layout,
      residents: [],
    });
    const stateHearth = state.sites.find((site) => site.id === "hearth")!;
    expect(stateHearth.advertisements).toHaveLength(2);
    expect(
      stateHearth.advertisements?.map((ad) => ad.actionKind)
    ).toEqual(["warm", "socialize"]);
    expect(stateHearth.fieldEmissions).toEqual(hearth.fieldEmissions);
  });

  it("lets a utility-AI resident obtain food and records a decision trace", () => {
    let state = createVillageSimState({
      seed: 5,
      layout: simpleFoodLayout(),
      residents: [
        {
          id: "r1",
          nodeId: "home",
          homeNodeId: "home",
          capacity: 1,
          hunger: 0.95,
        },
      ],
      storeCargo: { food: 2 },
      config: baseConfig({
        hungerPerSecond: 0,
        hungerSeekThreshold: 0.9,
        initialHunger: 0.95,
        targetStock: { food: 0 },
        emergence: { utilityAi: true },
      }),
    });
    state = runSteps(state, 20);
    const observation = observeVillageSim(state);
    const resident = observation.residents[0]!;
    expect(resident.hunger).toBeLessThan(0.95);
    expect(observation.ledger.consumed.food).toBe(1);
    expect(resident.lastDecisionTrace).toBeTruthy();
    expect(resident.lastDecisionTrace!.candidates.length).toBeGreaterThan(0);
    expect(resident.drives).toBeDefined();
  });

  it("wears a desire path multiplier below 1 and lets route choice prefer it", () => {
    const initialLayout: VillageLayout = {
      graph: {
        nodes: nodeList(["home", "store"]),
        edges: [pathEdge("direct", "home", "store", 1.5)],
      },
      sites: [
        {
          id: "home-site",
          kind: "home",
          nodeIds: ["home"],
          rule: createHomeRule(1),
        },
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["store"],
          rule: createStoreRule(),
        },
      ],
    };
    let state = createVillageSimState({
      seed: 9,
      layout: initialLayout,
      landscape: true,
      residents: [
        {
          id: "r1",
          nodeId: "home",
          homeNodeId: "home",
          capacity: 1,
          hunger: 0.8,
        },
      ],
      storeCargo: { food: 20 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        hungerPerSecond: 1,
        hungerSeekThreshold: 0.5,
        initialHunger: 0.8,
        targetStock: { food: 0 },
        emergence: { desirePathCost: true },
      }),
    });
    state = runSteps(state, 240);
    expect(state.landHistory?.trails["direct"]?.passages).toBeGreaterThan(3);
    const wornOptions = villageRouteOptions(state);
    expect(wornOptions).toBeDefined();
    const wornMultiplier = wornOptions!.edgeMultipliers["direct"];
    expect(wornMultiplier).toBeDefined();
    expect(wornMultiplier!).toBeLessThan(1);

    const alternateLayout: VillageLayout = {
      graph: {
        nodes: nodeList(["home", "middle", "store"]),
        edges: [
          pathEdge("direct", "home", "store", 1.5),
          pathEdge("leg-a", "home", "middle", 0.7),
          pathEdge("leg-b", "middle", "store", 0.7),
        ],
      },
      sites: initialLayout.sites,
    };
    state = applyEnvironmentLayout(state, alternateLayout);
    const options = villageRouteOptions(state);
    expect(options).toBeDefined();
    const baseRoute = findVillageRoute(state.graph, "home", "store");
    const wornRoute = findVillageRoute(
      state.graph,
      "home",
      "store",
      options
    );
    expect(baseRoute?.edgeIds).toEqual(["leg-a", "leg-b"]);
    expect(wornRoute?.edgeIds).toEqual(["direct"]);
  });

  it("filters unseen distant sites until local memory discovers them by gossip", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: nodeList([
          "home",
          "store",
          "n1",
          "n2",
          "n3",
          "garden-node",
        ]),
        edges: [
          pathEdge("home-store", "home", "store"),
          pathEdge("home-n1", "home", "n1"),
          pathEdge("n1-n2", "n1", "n2"),
          pathEdge("n2-n3", "n2", "n3"),
          pathEdge("n3-garden", "n3", "garden-node"),
        ],
      },
      sites: [
        {
          id: "home-site",
          kind: "home",
          nodeIds: ["home"],
          rule: createHomeRule(1),
        },
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["store"],
          rule: createStoreRule(),
        },
        {
          id: "far-garden",
          kind: "garden",
          nodeIds: ["garden-node"],
          rule: createProduceRule({
            workSeconds: 1,
            inputs: {},
            outputs: { food: 1 },
          }),
          advertisements: [
            {
              id: "far-garden:work",
              siteId: "far-garden",
              nodeIds: ["garden-node"],
              actionKind: "work",
              driveEffects: { hunger: -1 },
              skillId: "garden",
              skillXp: 1,
              durationSeconds: 1,
              inputs: {},
              outputs: { food: 1 },
              maxConcurrentUsers: 1,
            },
          ],
        },
      ],
    };
    let state = createVillageSimState({
      seed: 13,
      layout,
      residents: [
        {
          id: "r1",
          nodeId: "home",
          homeNodeId: "home",
          capacity: 1,
          hunger: 0.9,
        },
      ],
      storeCargo: { food: 0 },
      config: baseConfig({
        hungerPerSecond: 0,
        hungerSeekThreshold: 0.55,
        initialHunger: 0.9,
        targetStock: { food: 5 },
        emergence: { utilityAi: true, localMemory: true, smartObjects: true },
        pacing: { sightHops: 2 },
      }),
    });
    const resident = state.residents[0]!;
    resident.drives = {
      ...createDefaultDrives(resident.hunger),
      hunger: 0.9,
      energy: 0.05,
      curiosity: 0.3,
    };
    expect(resident.memory?.knownSites["far-garden"]).toBeUndefined();

    state = runSteps(state, 10);
    expect(state.residents[0]!.memory?.knownSites["far-garden"]).toBeUndefined();
    expect(
      state.residents[0]!.task.kind === "work" &&
        state.residents[0]!.task.siteId === "far-garden"
    ).toBe(false);

    // A distant site is discovered directly by a partner and shared by gossip.
    const scoutMemory = createResidentMemory(
      state.graph,
      state.sites,
      "garden-node",
      1,
      state.elapsedSeconds
    );
    const current = state.residents[0]!;
    const exchanged = exchangeResidentMemory(
      current.memory!,
      current.id,
      scoutMemory,
      "scout",
      state.elapsedSeconds
    );
    expect(exchanged.memoryA.knownSites["far-garden"]).toBeDefined();
    current.memory = exchanged.memoryA;
    current.drives = {
      ...createDefaultDrives(current.hunger),
      hunger: 0.9,
      energy: 0.05,
      curiosity: 0.3,
    };
    current.nextDecisionTick = state.tick;
    current.lastDecisionEventId = null;
    state = stepVillageSim(state);
    expect(state.residents[0]!.task.kind).toBe("work");
    expect(
      state.residents[0]!.task.kind === "work" &&
        state.residents[0]!.task.siteId
    ).toBe("far-garden");

    // Direct sight also discovers the site after arriving near it.
    const direct = observeNeighborhood(
      current.memory,
      state.graph,
      state.sites,
      "garden-node",
      state.elapsedSeconds,
      1
    );
    expect(direct.memory.knownSites["far-garden"]).toBeDefined();
  });

  it("prefers food gardens over material groves while the store is understocked", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: nodeList(["home", "store", "garden", "grove"]),
        edges: [
          pathEdge("home-store", "home", "store"),
          pathEdge("store-garden", "store", "garden"),
          pathEdge("store-grove", "store", "grove"),
        ],
      },
      sites: [
        {
          id: "home-site",
          kind: "home",
          nodeIds: ["home"],
          rule: createHomeRule(2),
        },
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["store"],
          rule: createStoreRule(),
        },
        {
          id: "garden",
          kind: "garden",
          nodeIds: ["garden"],
          rule: createProduceRule({
            workSeconds: 0.4,
            outputs: { food: 1 },
          }),
        },
        {
          id: "grove",
          kind: "grove",
          nodeIds: ["grove"],
          rule: createProduceRule({
            workSeconds: 0.4,
            outputs: { materials: 1 },
          }),
        },
      ],
    };
    let state = createVillageSimState({
      seed: 17,
      layout,
      residents: [
        {
          id: "r1",
          nodeId: "store",
          homeNodeId: "home",
          capacity: 1,
          hunger: 0.2,
        },
      ],
      storeCargo: { food: 0, materials: 8 },
      config: baseConfig({
        hungerPerSecond: 0,
        targetStock: { food: 8, materials: 3 },
        emergence: { utilityAi: true, smartObjects: true },
      }),
    });
    state = runSteps(state, 4);
    expect(state.residents[0]!.lastDecisionTrace?.chosenAdvertisementId).toBe(
      "garden:work"
    );
  });

  it("does not count a Hearth smart object as housing capacity", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: nodeList(["home", "market", "project", "hearth-node"]),
        edges: [
          pathEdge("home-market", "home", "market"),
          pathEdge("home-project", "home", "project"),
          pathEdge("home-hearth", "home", "hearth-node"),
        ],
      },
      sites: [
        {
          id: "market-store",
          kind: "storehouse",
          nodeIds: ["market"],
          rule: createStoreRule(),
        },
        {
          id: "home-site",
          kind: "home",
          nodeIds: ["home"],
          rule: createHomeRule(1),
        },
        createHearthSiteDefinition({
          id: "hearth",
          nodeIds: ["hearth-node"],
        }),
        {
          id: "housing-project",
          kind: "community-home",
          nodeIds: ["project"],
          rule: createProjectRule({
            workSeconds: 0.2,
            inputs: {},
            completion: { kind: "place_change", changeId: "add-home-room" },
            community: { kind: "housing" },
          }),
        },
      ],
    };
    let state = createVillageSimState({
      seed: 11,
      layout,
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
        { id: "r2", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      storeCargo: { food: 4, materials: 50 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        targetStock: { food: 0 },
        communityEvaluationSeconds: 0.1,
        communityEvidenceTtlSeconds: 10,
        communityHousingSustainSeconds: 0.2,
      }),
    });
    let sawHousingEvidence = false;
    for (let step = 0; step < 200; step += 1) {
      state = stepVillageSim(state);
      if (
        observeVillageSim(state).community.evidence.some(
          (entry) => entry.needKind === "housing"
        )
      ) {
        sawHousingEvidence = true;
        break;
      }
    }
    expect(sawHousingEvidence).toBe(true);
  });

  it("produces a notice_edit reaction on graph replacement that later expires", () => {
    const layout: VillageLayout = {
      graph: { nodes: nodeList(["home"]), edges: [] },
      sites: [],
    };
    let state = createVillageSimState({
      seed: 17,
      layout,
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      config: baseConfig({
        emergence: { microReactions: true },
        pacing: { ...DEFAULT_VILLAGE_PACING_CONFIG, reactionDurationSeconds: 0.2 },
      }),
    });
    const nextLayout: VillageLayout = {
      graph: {
        nodes: nodeList(["home", "annex"]),
        edges: [pathEdge("home-annex", "home", "annex")],
      },
      sites: [],
    };
    state = applyEnvironmentLayout(state, nextLayout);
    expect(state.residents[0]!.reaction?.kind).toBe("notice_edit");
    const observation = observeVillageSim(state);
    expect(observation.residents[0]!.reaction?.kind).toBe("notice_edit");
    expect(
      state.fieldState?.noveltySpikes.some((spike) => spike.nodeId === "annex")
    ).toBe(true);

    state = runSteps(state, secondsToSteps(0.4));
    expect(state.residents[0]!.reaction).toBeNull();
    expect(observeVillageSim(state).residents[0]!.reaction).toBeNull();
  });

  it("does not choose a selected repair the resident cannot supply", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: nodeList(["home", "store", "near", "far"]),
        edges: [
          pathEdge("home-store", "home", "store"),
          pathEdge("store-near", "store", "near"),
          {
            id: "broken-bridge",
            from: "near",
            to: "far",
            kind: "bridge",
            passable: false,
          },
        ],
      },
      sites: [
        {
          id: "home-site",
          kind: "home",
          nodeIds: ["home"],
          rule: createHomeRule(1),
        },
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["store"],
          rule: createStoreRule(),
        },
        {
          id: "bridge-repair",
          kind: "bridge",
          nodeIds: ["near", "far"],
          rule: createRepairEdgeRule({
            edgeId: "broken-bridge",
            workSeconds: 0.4,
            inputs: { materials: 1 },
          }),
        },
      ],
    };
    let state = createVillageSimState({
      seed: 19,
      layout,
      residents: [
        {
          id: "r1",
          nodeId: "home",
          homeNodeId: "home",
          capacity: 1,
          hunger: 0.2,
        },
      ],
      storeCargo: { food: 2 },
      config: baseConfig({
        hungerPerSecond: 0,
        targetStock: { food: 0 },
        emergence: { utilityAi: true, smartObjects: true },
      }),
    });
    state = runSteps(state, 8);
    expect(state.projects["bridge-repair"]?.selected).toBe(true);
    expect(
      state.residents[0]!.task.kind === "work" &&
        state.residents[0]!.task.siteId === "bridge-repair"
    ).toBe(false);
    expect(
      state.residents[0]!.lastDecisionTrace?.chosenAdvertisementId
    ).not.toBe("bridge-repair:project");
  });

  it("does not choose a repair after the bridge is already open", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: nodeList(["home", "store", "near", "far"]),
        edges: [
          pathEdge("home-store", "home", "store"),
          pathEdge("store-near", "store", "near"),
          {
            id: "open-bridge",
            from: "near",
            to: "far",
            kind: "bridge",
            passable: true,
          },
        ],
      },
      sites: [
        {
          id: "home-site",
          kind: "home",
          nodeIds: ["home"],
          rule: createHomeRule(1),
        },
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["store"],
          rule: createStoreRule(),
        },
        {
          id: "bridge-repair",
          kind: "bridge",
          nodeIds: ["near", "far"],
          rule: createRepairEdgeRule({
            edgeId: "open-bridge",
            workSeconds: 0.4,
            inputs: { materials: 1 },
          }),
        },
      ],
    };
    let state = createVillageSimState({
      seed: 23,
      layout,
      residents: [
        {
          id: "r1",
          nodeId: "home",
          homeNodeId: "home",
          capacity: 1,
          hunger: 0.2,
        },
      ],
      storeCargo: { food: 2, materials: 2 },
      config: baseConfig({
        hungerPerSecond: 0,
        targetStock: { food: 0 },
        emergence: { utilityAi: true, smartObjects: true },
      }),
    });
    state = runSteps(state, 8);
    expect(
      state.residents[0]!.lastDecisionTrace?.chosenAdvertisementId
    ).not.toBe("bridge-repair:project");
    expect(
      state.residents[0]!.task.kind === "work" &&
        state.residents[0]!.task.siteId === "bridge-repair"
    ).toBe(false);
  });
});
