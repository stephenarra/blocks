import {
  cloneVillageSimState,
  createProduceRule,
  createVillageHarness,
  createVillageSimState,
  createStoreRule,
  observeVillageSim,
  stepVillageSim,
  type VillageLayout,
  type VillageSimState,
} from "@blocks/core";
import { describe, expect, it } from "vitest";

import type { CompiledVillageBridge } from "../place";
import { projectVillageView } from "../view";

function layoutWithBridge(passable: boolean): VillageLayout {
  return {
    graph: {
      nodes: [
        { id: "cell:0,0" },
        { id: "cell:1,0" },
        { id: "cell:2,0" },
      ],
      edges: [
        {
          id: "edge:cell:0,0~cell:1,0",
          from: "cell:0,0",
          to: "cell:1,0",
          kind: "path",
          passable: true,
        },
        {
          id: "edge:lane",
          from: "cell:1,0",
          to: "cell:2,0",
          kind: "bridge",
          passable,
        },
      ],
    },
    sites: [
      {
        id: "store",
        kind: "store",
        nodeIds: ["cell:0,0"],
        rule: createStoreRule(),
      },
      {
        id: "orchard",
        kind: "orchard",
        nodeIds: ["cell:2,0"],
        rule: createProduceRule({
          workSeconds: 4,
          inputs: {},
          outputs: { apples: 1 },
        }),
      },
    ],
  };
}

function bridgeRecord(passable: boolean): CompiledVillageBridge {
  return {
    id: "bridge:1,0",
    placementId: "bridge:1,0",
    cell: { x: 1, z: 0 },
    cells: [{ x: 1, z: 0 }],
    from: { x: 2, z: 0 },
    to: { x: 0, z: 0 },
    endpointCells: [
      { x: 2, z: 0 },
      { x: 0, z: 0 },
    ],
    endpointNodeIds: ["cell:2,0", "cell:0,0"],
    edgeId: "edge:lane",
    variant: "rope",
    visualAssetId: "bridge-rope",
    yaw: Math.atan2(-2, 0),
    span: 1.22,
    status: passable ? "open" : "damaged",
    open: passable,
  };
}

function project(passable: boolean) {
  const layout = layoutWithBridge(passable);
  const observation = observeVillageSim(
    createVillageSimState({
      seed: 42,
      layout,
      residents: [
        { id: "r1", nodeId: "cell:0,0", homeNodeId: "cell:0,0", capacity: 1 },
      ],
      storeCargo: { apples: 0 },
    })
  );
  const before = JSON.stringify(observation);
  const view = projectVillageView({
    observation,
    layout,
    nodeCells: new Map([
      ["cell:0,0", { x: 0, z: 0 }],
      ["cell:1,0", { x: 1, z: 0 }],
      ["cell:2,0", { x: 2, z: 0 }],
    ]),
    bridges: [bridgeRecord(passable)],
    edgeTravelSeconds: 0.5,
  });
  expect(JSON.stringify(observation)).toBe(before);
  expect(layout.graph.edges[1]?.passable).toBe(passable);
  return view;
}

describe("pure village view projection", () => {
  const nodeCells = new Map([
    ["home", { x: 0, z: 0 }],
    ["store-node", { x: 1, z: 0 }],
    ["site-node", { x: 2, z: 0 }],
  ]);

  function lifeLayout(includeWork = true): VillageLayout {
    const nodes = [{ id: "home" }, { id: "store-node" }];
    const edges = [
      {
        id: "edge:home~store",
        from: "home",
        to: "store-node",
        kind: "path" as const,
        passable: true,
      },
    ];
    const sites: Array<VillageLayout["sites"][number]> = [
      {
        id: "store",
        kind: "store",
        nodeIds: ["store-node"],
        rule: createStoreRule(),
      },
    ];
    if (includeWork) {
      nodes.push({ id: "site-node" });
      edges.push({
        id: "edge:store~site",
        from: "store-node",
        to: "site-node",
        kind: "path",
        passable: true,
      });
      sites.push({
        id: "garden",
        kind: "garden",
        nodeIds: ["site-node"],
        rule: createProduceRule({
          workSeconds: 0.2,
          inputs: {},
          outputs: { food: 1 },
        }),
      });
    }
    return { graph: { nodes, edges }, sites };
  }

  function projectStateState(
    state: VillageSimState,
    layout: VillageLayout,
    travelSeconds = 0.5
  ) {
    const observation = observeVillageSim(state);
    return {
      observation,
      view: projectVillageView({
        observation,
        layout,
        nodeCells,
        bridges: [],
        edgeTravelSeconds: travelSeconds,
      }),
    };
  }

  it("projects connected reachability from core graph state without mutating observation", () => {
    const open = project(true);
    expect(open.graph).toMatchObject({
      bridgeOpen: true,
      connected: true,
    });
    expect(open.graph.bridges[0]).toMatchObject({
      id: "bridge:1,0",
      placementId: "bridge:1,0",
      variant: "rope",
      visualAssetId: "bridge-rope",
      status: "open",
      open: true,
      span: 1.22,
    });
    expect(open.workSites.find((site) => site.id === "orchard")).toMatchObject(
      {
        kind: "orchard",
        waiting: false,
        blockedReason: null,
      }
    );

    const closed = project(false);
    expect(closed.graph).toMatchObject({
      bridgeOpen: false,
      connected: false,
    });
    expect(closed.graph.bridges[0]).toMatchObject({
      status: "damaged",
      open: false,
    });
    expect(
      closed.workSites.find((site) => site.id === "orchard")
    ).toMatchObject({
      waiting: true,
      blockedReason: "route disconnected",
    });
  });

  it("uses authoritative core activity and occupancy for working, transit, resting and waiting", () => {
    const layout = lifeLayout(true);
    let state = createVillageSimState({
      seed: 42,
      layout,
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      storeCargo: { food: 0 },
      config: {
        edgeTravelSeconds: 0.5,
        targetStock: { food: 1 },
        hungerPerSecond: 0,
      },
    });

    let workingProjection: ReturnType<typeof projectStateState> | null = null;
    let transitProjection: ReturnType<typeof projectStateState> | null = null;
    for (let step = 0; step < 120; step += 1) {
      state = stepVillageSim(state);
      const projection = projectStateState(state, layout);
      const coreResident = projection.observation.residents[0]!;
      const viewResident = projection.view.residents[0]!;
      if (
        transitProjection === null &&
        coreResident.activity === "transit"
      ) {
        transitProjection = projection;
        expect(viewResident).toMatchObject({
          activity: "transit",
          moving: true,
          waiting: false,
          gesture: "none",
          occupancy: coreResident.occupancy,
        });
      }
      if (coreResident.activity === "working") {
        workingProjection = projection;
        expect(viewResident).toMatchObject({
          activity: "working",
          moving: false,
          waiting: false,
          gesture: "plant",
          workSiteId: "garden",
          occupancy: coreResident.occupancy,
        });
        expect(viewResident.occupancy).toMatchObject({
          purpose: "work",
          nodeId: "site-node",
          present: true,
        });
        expect(viewResident.workProgress).not.toBeNull();
        break;
      }
    }
    expect(transitProjection).not.toBeNull();
    expect(workingProjection).not.toBeNull();

    // Idle reasons are never regex-classified into "waiting": core says this
    // resident is resting at home, so the view renders rest and stays truthful.
    const unreachableLayout: VillageLayout = {
      graph: {
        nodes: [
          { id: "home" },
          { id: "store-node" },
          { id: "isolated-site" },
        ],
        edges: [
          {
            id: "edge:home~store",
            from: "home",
            to: "store-node",
            kind: "path",
            passable: true,
          },
        ],
      },
      sites: [
        {
          id: "store",
          kind: "store",
          nodeIds: ["store-node"],
          rule: createStoreRule(),
        },
        {
          id: "isolated-garden",
          kind: "garden",
          nodeIds: ["isolated-site"],
          rule: createProduceRule({
            workSeconds: 1,
            inputs: {},
            outputs: { food: 1 },
          }),
        },
      ],
    };
    let restingState = createVillageSimState({
      seed: 42,
      layout: unreachableLayout,
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      storeCargo: { food: 0 },
      config: {
        targetStock: { food: 1 },
        hungerPerSecond: 0,
      },
    });
    for (let step = 0; step < 10; step += 1) {
      restingState = stepVillageSim(restingState);
    }
    const resting = projectStateState(restingState, unreachableLayout);
    expect(resting.observation.residents[0]).toMatchObject({
      activity: "resting",
      task: { kind: "idle", reason: "no_reachable_work" },
      occupancy: {
        purpose: "rest",
        nodeId: "home",
        present: true,
        isHome: true,
      },
    });
    expect(resting.view.residents[0]).toMatchObject({
      activity: "resting",
      waiting: false,
      gesture: "rest",
      occupancy: {
        purpose: "rest",
        nodeId: "home",
        present: true,
        isHome: true,
      },
    });

    // An active delivery waiting at the store entrance is authoritative
    // service occupancy; it offers its carried load instead of inventing idle.
    const waitingState = cloneVillageSimState(
      createVillageSimState({
        seed: 42,
        layout,
        residents: [
          {
            id: "r1",
            nodeId: "store-node",
            homeNodeId: "home",
            capacity: 1,
            carried: { food: 1 },
          },
        ],
        storeCargo: { food: 0 },
        config: {
          targetStock: { food: 0 },
          hungerPerSecond: 0,
        },
      })
    );
    waitingState.residents[0]!.travel = null;
    waitingState.residents[0]!.task = {
      kind: "deliver",
      storeId: "store",
      phase: "to_store",
    };
    const waiting = projectStateState(waitingState, layout);
    expect(waiting.observation.residents[0]).toMatchObject({
      activity: "waiting",
      occupancy: {
        purpose: "service",
        nodeId: "store-node",
        present: true,
        isHome: false,
      },
    });
    expect(waiting.view.residents[0]).toMatchObject({
      activity: "waiting",
      waiting: true,
      gesture: "offer",
      workSiteId: "store",
      workAction: "deliver",
      cargo: "bread",
      cargoLabel: "food",
      cargoAmount: 1,
      occupancy: {
        purpose: "service",
        nodeId: "store-node",
        present: true,
        isHome: false,
      },
    });
  });

  it("projects handoff waiting/transfer and carried cargo from core tasks", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: ["site", "h1", "p1", "p2", "p3", "store-node"].map((id) => ({
          id,
        })),
        edges: [
          {
            id: "e:site-h1",
            from: "site",
            to: "h1",
            kind: "path",
            passable: true,
          },
          {
            id: "e:site-p1",
            from: "site",
            to: "p1",
            kind: "path",
            passable: true,
          },
          {
            id: "e:p1-p2",
            from: "p1",
            to: "p2",
            kind: "path",
            passable: true,
          },
          {
            id: "e:p2-p3",
            from: "p2",
            to: "p3",
            kind: "path",
            passable: true,
          },
          {
            id: "e:p3-store",
            from: "p3",
            to: "store-node",
            kind: "path",
            passable: true,
          },
        ],
      },
      sites: [
        {
          id: "store",
          kind: "store",
          nodeIds: ["store-node"],
          rule: createStoreRule(),
        },
        {
          id: "garden",
          kind: "garden",
          nodeIds: ["site"],
          rule: createProduceRule({
            workSeconds: 0.2,
            inputs: {},
            outputs: { food: 1 },
          }),
        },
      ],
    };
    const cells = new Map([
      ["site", { x: 0, z: 0 }],
      ["h1", { x: 1, z: 0 }],
      ["p1", { x: 0, z: 1 }],
      ["p2", { x: 0, z: 2 }],
      ["p3", { x: 0, z: 3 }],
      ["store-node", { x: 0, z: 4 }],
    ]);
    const harness = createVillageHarness({
      seed: 42,
      layout,
      residents: [
        {
          id: "a-worker",
          nodeId: "site",
          homeNodeId: "site",
          capacity: 1,
        },
        {
          id: "b-helper",
          nodeId: "h1",
          homeNodeId: "h1",
          capacity: 1,
        },
      ],
      storeCargo: { food: 0 },
      config: {
        edgeTravelSeconds: 0.1,
        handoffSeconds: 0.5,
        hungerPerSecond: 0,
        targetStock: { food: 10 },
      },
    });
    const project = () =>
      projectVillageView({
        observation: harness.observe(),
        layout,
        nodeCells: cells,
        bridges: [],
        edgeTravelSeconds: 0.1,
      });

    let transferringView: ReturnType<typeof project> | null = null;
    let deliveryTransitView: ReturnType<typeof project> | null = null;
    for (let step = 0; step < 200; step += 1) {
      harness.step();
      const observation = harness.observe();
      const helperCore = observation.residents.find(
        (resident) => resident.id === "b-helper"
      );
      if (
        transferringView === null &&
        helperCore?.task.kind === "handoff" &&
        helperCore.task.phase === "transferring"
      ) {
        transferringView = project();
        const workerView = transferringView.residents.find(
          (resident) => resident.id === "a-worker"
        )!;
        const helperView = transferringView.residents.find(
          (resident) => resident.id === "b-helper"
        )!;
        expect(workerView).toMatchObject({
          activity: "waiting",
          waiting: true,
          gesture: "offer",
          cargo: "bread",
          cargoAmount: 1,
          workSiteId: "garden",
          workProgress: null,
          occupancy: {
            purpose: "work",
            nodeId: "site",
            present: true,
          },
        });
        expect(helperView).toMatchObject({
          activity: "waiting",
          waiting: true,
          gesture: "accept",
          cargo: "none",
          cargoAmount: 0,
          workSiteId: "garden",
          workAction: "handoff",
          workProgress: null,
          occupancy: {
            purpose: "service",
            nodeId: "site",
            present: true,
          },
        });
      }
      if (
        deliveryTransitView === null &&
        helperCore?.task.kind === "deliver" &&
        helperCore.activity === "transit"
      ) {
        deliveryTransitView = project();
        const helperView = deliveryTransitView.residents.find(
          (resident) => resident.id === "b-helper"
        )!;
        const workerView = deliveryTransitView.residents.find(
          (resident) => resident.id === "a-worker"
        )!;
        expect(helperView).toMatchObject({
          activity: "transit",
          moving: true,
          waiting: false,
          gesture: "none",
          cargo: "bread",
          cargoAmount: 1,
          workSiteId: "store",
          workAction: "deliver",
          occupancy: {
            purpose: "service",
            nodeId: "store-node",
            present: false,
          },
        });
        expect(workerView).toMatchObject({
          activity: "working",
          waiting: false,
          gesture: "plant",
          cargo: "none",
          cargoAmount: 0,
          workSiteId: "garden",
        });
        break;
      }
    }
    expect(transferringView).not.toBeNull();
    expect(deliveryTransitView).not.toBeNull();
  });

  it("maps each core reaction kind onto existing gestures without hiding carried cargo", () => {
    const layout = lifeLayout(false);
    let state = createVillageSimState({
      seed: 42,
      layout,
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      storeCargo: { food: 0 },
      config: {
        targetStock: { food: 0 },
        hungerPerSecond: 0,
      },
    });
    for (let step = 0; step < 20; step += 1) {
      state = stepVillageSim(state);
    }
    const resting = observeVillageSim(state);
    expect(resting.residents[0]?.activity).toBe("resting");
    const before = JSON.stringify(resting);

    const cases = [
      ["notice_edit", "inspect"],
      ["chat_share", "wave"],
      ["shiver", "wary"],
      ["stretch_rest", "rest"],
      ["celebrate", "cheer"],
    ] as const;

    for (const [kind, expectedGesture] of cases) {
      const next = cloneVillageSimState(state);
      next.residents[0]!.reaction = {
        kind,
        targetNodeId: null,
        counterpartyId: null,
        remainingSeconds: 0.8,
        causeEventId: null,
      };
      next.residents[0]!.carried = { food: 1 };
      const observation = observeVillageSim(next);
      const view = projectVillageView({
        observation,
        layout,
        nodeCells,
        bridges: [],
        edgeTravelSeconds: 0.5,
      });
      expect(view.residents[0]).toMatchObject({
        activity: "resting",
        gesture: expectedGesture,
        cargo: "bread",
        cargoAmount: 1,
        reaction: { kind },
      });
    }

    // Projection is pure: the unmodified resting observation stays untouched.
    expect(JSON.stringify(resting)).toBe(before);
    const baseView = projectVillageView({
      observation: resting,
      layout,
      nodeCells,
      bridges: [],
      edgeTravelSeconds: 0.5,
    });
    expect(baseView.residents[0]?.gesture).toBe("rest");
  });
});
