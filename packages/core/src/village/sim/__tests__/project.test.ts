import { describe, expect, it } from "vitest";
import {
  applyVillageSimCommand,
  createProduceRule,
  createProjectRule,
  createVillageHarness,
  createVillageSimState,
  createStoreRule,
  observeVillageSim,
  stepVillageSim,
  type VillageLayout,
} from "..";
import {
  assertCausalEvents,
  baseConfig,
  checkCargoConservation,
  environmentDeltaForLayout,
} from "./helpers";

function crossingLayout(options: {
  readonly existingCrossing?: boolean;
  readonly includeProject?: boolean;
} = {}): VillageLayout {
  const edges: VillageLayout["graph"]["edges"][number][] = [
    { id: "home-market", from: "home", to: "market", kind: "path", passable: true },
    { id: "west-market", from: "market", to: "west-landing", kind: "path", passable: true },
    { id: "east-garden", from: "east-landing", to: "garden", kind: "path", passable: true },
    { id: "crossing", from: "west-landing", to: "east-landing", kind: "path", passable: false },
  ];
  if (options.existingCrossing) {
    edges.push({
      id: "old-crossing",
      from: "west-landing",
      to: "east-landing",
      kind: "path",
      passable: true,
    });
  }
  const sites: VillageLayout["sites"][number][] = [
    {
      id: "market-store",
      kind: "storehouse",
      nodeIds: ["market"],
      rule: createStoreRule(),
    },
    {
      id: "garden-plot",
      kind: "garden",
      nodeIds: ["garden"],
      rule: createProduceRule({ workSeconds: 0.2, inputs: {}, outputs: { food: 1 } }),
    },
  ];
  if (options.includeProject !== false) {
    sites.push({
      id: "crossing-project",
      kind: "crossing",
      nodeIds: ["west-landing", "east-landing"],
      rule: createProjectRule({
        edgeId: "crossing",
        workSeconds: 0.2,
        inputs: { materials: 1 },
      }),
    });
  }
  return {
    graph: {
      nodes: [
        { id: "home" },
        { id: "market" },
        { id: "west-landing" },
        { id: "east-landing" },
        { id: "garden" },
      ],
      edges,
    },
    sites,
  };
}

function layoutWithCrossingOpen(layout: VillageLayout): VillageLayout {
  return {
    ...layout,
    graph: {
      ...layout.graph,
      edges: layout.graph.edges.map((edge) =>
        edge.id === "crossing" ? { ...edge, passable: true } : edge
      ),
    },
  };
}

describe("village project opportunity lifecycle", () => {
  it("validates project access, material, work and typed completion", () => {
    expect(() =>
      createProjectRule({
        edgeId: "crossing",
        completion: { kind: "open_edge", edgeId: "other" },
      })
    ).toThrow(/completion edgeId must match/);

    const base = crossingLayout();
    const withProjectRule = (
      rule: VillageLayout["sites"][number]["rule"]
    ): VillageLayout => ({
      ...base,
      sites: base.sites.map((site) =>
        site.id === "crossing-project" ? { ...site, rule } : site
      ),
    });
    expect(() =>
      createVillageSimState({
        layout: {
          ...base,
          sites: base.sites.map((site) =>
            site.id === "crossing-project" ? { ...site, nodeIds: [] } : site
          ),
        },
      })
    ).toThrow(/access node/);
    expect(() =>
      createVillageSimState({
        layout: {
          ...base,
          sites: [
            ...base.sites,
            {
              id: "second-project",
              kind: "crossing",
              nodeIds: ["west-landing"],
              rule: createProjectRule({ edgeId: "crossing" }),
            },
          ],
        },
      })
    ).toThrow(/already completed by site crossing-project/);
    expect(() =>
      createVillageSimState({
        layout: withProjectRule({
          type: "project",
          workSeconds: 0,
          inputs: { materials: 1 },
          completion: { kind: "open_edge", edgeId: "crossing" },
        }),
      })
    ).toThrow(/workSeconds must be positive/);
    expect(() =>
      createVillageSimState({
        layout: withProjectRule({
          type: "project",
          workSeconds: 1,
          inputs: { materials: 1 },
          completion: { kind: "open_edge", edgeId: "missing-edge" },
        }),
      })
    ).toThrow(/unknown edge/);
    expect(() =>
      createVillageSimState({
        layout: withProjectRule({
          type: "project",
          workSeconds: 1,
          inputs: { materials: 1 },
          completion: { kind: "digest_tunnel", edgeId: "crossing" } as never,
        }),
      })
    ).toThrow(/unsupported project completion/);
  });

  it("selects, pays for and works a useful crossing proposal after recurring failed useful journeys, then acknowledges completion once", () => {
    const layout = crossingLayout();
    const harness = createVillageHarness({
      seed: 42,
      layout,
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      storeCargo: { materials: 1, food: 0 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        targetStock: { food: 1 },
      }),
    });

    for (let step = 0; step < 400; step += 1) {
      harness.step();
      if (observeVillageSim(harness.getState()).pendingCompletions.length > 0) {
        break;
      }
    }
    const observation = observeVillageSim(harness.getState());
    const events = harness.getEvents();
    const project = observation.projects.find(
      (entry) => entry.siteId === "crossing-project"
    )!;
    expect(project.completion).toEqual({ kind: "open_edge", edgeId: "crossing" });
    expect(project.demandThreshold).toBe(2);
    expect(project.demand).toBeLessThanOrEqual(project.demandThreshold);
    expect(
      events.filter((event) => event.kind === "project_demand")
    ).toHaveLength(2);
    const selected = events.find((event) => event.kind === "project_selected")!;
    expect(selected).toMatchObject({
      siteId: "crossing-project",
      edgeId: "crossing",
      actorId: "r1",
    });
    expect(
      events.filter(
        (event) =>
          event.kind === "task_assigned" && event.siteId === "crossing-project"
      )
    ).toHaveLength(1);
    expect(
      events.some(
        (event) => event.kind === "commitment_reserved" && event.siteId === "market-store"
      )
    ).toBe(true);
    expect(
      events.some(
        (event) =>
          event.kind === "commitment_fulfilled" &&
          event.siteId === "market-store"
      )
    ).toBe(true);
    expect(
      events.some(
        (event) =>
          event.kind === "work_started" && event.siteId === "crossing-project"
      )
    ).toBe(true);
    expect(
      events.some(
        (event) =>
          event.kind === "work_completed" && event.siteId === "crossing-project"
      )
    ).toBe(true);
    expect(
      events.filter((event) => event.kind === "project_completed")
    ).toHaveLength(1);

    expect(observation.ledger).toMatchObject({
      initialStored: { materials: 1 },
      withdrawn: { materials: 1 },
      consumed: { materials: 1 },
      lost: {},
    });
    expect(observation.pendingCompletions).toHaveLength(1);
    const completion = observation.pendingCompletions[0]!;
    expect(completion).toMatchObject({
      kind: "open_edge",
      siteId: "crossing-project",
      edgeId: "crossing",
      causeEventId: events.find((event) => event.kind === "project_completed")!.id,
    });
    expect(completion.id).toBe(`completion:${completion.causeEventId}`);
    expect(
      observation.graph.edges.find((edge) => edge.id === "crossing")?.passable
    ).toBe(false);

    const openLayout = layoutWithCrossingOpen(layout);
    const delta = environmentDeltaForLayout(harness.getState(), openLayout, {
      causeId: completion.id,
      appliedCompletionIds: [completion.id],
    });
    harness.applyCommand({ type: "apply_environment", delta });
    const afterAck = observeVillageSim(harness.getState());
    expect(afterAck.pendingCompletions).toEqual([]);
    expect(
      afterAck.graph.edges.find((edge) => edge.id === "crossing")?.passable
    ).toBe(true);
    expect(
      harness.getEvents().filter((event) => event.kind === "project_completed")
    ).toHaveLength(1);

    const eventsAfterAck = harness.getEvents().length;
    const duplicate = applyVillageSimCommand(harness.getState(), {
      type: "apply_environment",
      delta,
    });
    expect(observeVillageSim(duplicate).pendingCompletions).toEqual([]);
    expect(duplicate.events).toHaveLength(harness.getState().events.length);
    expect(harness.getEvents().length).toBe(eventsAfterAck);

    for (let step = 0; step < 300; step += 1) harness.step();
    const finalObservation = observeVillageSim(harness.getState());
    expect(finalObservation.totals.stored.food).toBe(1);
    expect(
      harness
        .getEvents()
        .some(
          (event) =>
            event.kind === "work_completed" && event.siteId === "garden-plot"
        )
    ).toBe(true);
    expect(
      harness.getEvents().filter((event) => event.kind === "project_completed")
    ).toHaveLength(1);
    expect(finalObservation.pendingCompletions).toEqual([]);
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("selects a useful crossing proposal from recurring actual detours", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: [
          { id: "store-node" },
          { id: "west-landing" },
          { id: "north-bend" },
          { id: "east-landing" },
          { id: "garden-node" },
        ],
        edges: [
          { id: "store-west", from: "store-node", to: "west-landing", kind: "path", passable: true },
          { id: "west-north", from: "west-landing", to: "north-bend", kind: "path", passable: true },
          { id: "north-east", from: "north-bend", to: "east-landing", kind: "path", passable: true },
          { id: "east-garden", from: "east-landing", to: "garden-node", kind: "path", passable: true },
          { id: "crossing", from: "west-landing", to: "east-landing", kind: "path", passable: false },
        ],
      },
      sites: [
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["store-node"],
          rule: createStoreRule(),
        },
        {
          id: "garden",
          kind: "garden",
          nodeIds: ["garden-node"],
          rule: createProduceRule({ workSeconds: 0.2, inputs: {}, outputs: { food: 1 } }),
        },
        {
          id: "short-cut-project",
          kind: "crossing",
          nodeIds: ["west-landing", "east-landing"],
          rule: createProjectRule({
            edgeId: "crossing",
            workSeconds: 0.2,
            inputs: { materials: 1 },
          }),
        },
      ],
    };
    const harness = createVillageHarness({
      seed: 7,
      layout,
      residents: [
        { id: "r1", nodeId: "store-node", homeNodeId: "store-node", capacity: 1 },
      ],
      storeCargo: { materials: 1, food: 0 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        targetStock: { food: 1 },
      }),
    });
    for (let step = 0; step < 500; step += 1) {
      harness.step();
      if (observeVillageSim(harness.getState()).pendingCompletions.length > 0) {
        break;
      }
    }
    const events = harness.getEvents();
    const demandEvents = events.filter((event) => event.kind === "project_demand");
    expect(demandEvents.length).toBeGreaterThanOrEqual(2);
    const travelEventIds = new Set(
      events
        .filter((event) => event.kind === "travel_started")
        .map((event) => event.id)
    );
    for (const demand of demandEvents.slice(0, 2)) {
      expect(travelEventIds.has(demand.causeId!)).toBe(true);
    }
    expect(
      events.some(
        (event) =>
          event.kind === "project_selected" &&
          event.siteId === "short-cut-project"
      )
    ).toBe(true);
    expect(
      events.some(
        (event) =>
          event.kind === "work_completed" && event.siteId === "short-cut-project"
      )
    ).toBe(true);
    const observation = observeVillageSim(harness.getState());
    expect(observation.pendingCompletions).toHaveLength(1);
    expect(observation.pendingCompletions[0]).toMatchObject({
      kind: "open_edge",
      siteId: "short-cut-project",
      edgeId: "crossing",
    });
    expect(observation.ledger.consumed).toEqual({ materials: 1 });
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("leaves a low-benefit control crossing unstarted while ordinary work continues", () => {
    const layout = crossingLayout({ existingCrossing: true });
    const harness = createVillageHarness({
      seed: 42,
      layout,
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      storeCargo: { materials: 1, food: 0 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        targetStock: { food: 1 },
      }),
    });
    for (let step = 0; step < 500; step += 1) harness.step();
    const observation = observeVillageSim(harness.getState());
    const events = harness.getEvents();
    const project = observation.projects.find(
      (entry) => entry.siteId === "crossing-project"
    )!;
    expect(project.demand).toBe(0);
    expect(project.selected).toBe(false);
    expect(project.progressSeconds).toBe(0);
    expect(project.completed).toBe(0);
    expect(project.workerId).toBeNull();
    expect(
      events.filter(
        (event) =>
          event.kind === "task_assigned" && event.siteId === "crossing-project"
      )
    ).toHaveLength(0);
    expect(events.some((event) => event.kind === "project_demand")).toBe(false);
    expect(events.some((event) => event.kind === "project_selected")).toBe(false);
    expect(observation.pendingCompletions).toEqual([]);
    expect(observation.ledger.withdrawn).toEqual({});
    expect(observation.ledger.consumed).toEqual({});
    expect(observation.stores[0]?.cargo.materials).toBe(1);
    expect(observation.totals.stored.food).toBe(1);
    expect(
      events.some(
        (event) => event.kind === "work_completed" && event.siteId === "garden-plot"
      )
    ).toBe(true);
    expect(
      events.some(
        (event) => event.kind === "cargo_delivered" && event.cargo.food === 1
      )
    ).toBe(true);
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("releases reserved material before pickup when a project is invalidated", () => {
    const layout = crossingLayout();
    const harness = createVillageHarness({
      seed: 42,
      layout,
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      storeCargo: { materials: 1, food: 0 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        targetStock: { food: 1 },
      }),
    });
    for (let step = 0; step < 200; step += 1) {
      harness.step();
      if (
        harness
          .getEvents()
          .some((event) => event.kind === "commitment_reserved")
      ) {
        break;
      }
    }
    const before = observeVillageSim(harness.getState());
    expect(before.commitments).toHaveLength(1);
    expect(before.commitments[0]).toMatchObject({
      storeId: "market-store",
      item: "materials",
      quantity: 1,
      purpose: "site_input",
    });
    expect(before.stores[0]?.committed).toEqual({ materials: 1 });
    expect(before.stores[0]?.available).toEqual({});
    expect(before.ledger.withdrawn).toEqual({});

    const canceledLayout = crossingLayout({ includeProject: false });
    harness.applyCommand({
      type: "apply_environment",
      delta: environmentDeltaForLayout(harness.getState(), canceledLayout, {
        commandId: "cancel-project",
      }),
    });
    const after = observeVillageSim(harness.getState());
    expect(after.commitments).toEqual([]);
    expect(after.stores[0]?.committed).toEqual({});
    expect(after.stores[0]?.available).toEqual({ materials: 1 });
    expect(after.ledger).toMatchObject({
      initialStored: { materials: 1 },
      withdrawn: {},
      consumed: {},
      lost: {},
    });
    expect(after.totals).toMatchObject({
      stored: { materials: 1 },
      carried: {},
      committed: {},
      available: { materials: 1 },
    });
    expect(
      harness
        .getEvents()
        .some((event) => event.kind === "commitment_released")
    ).toBe(true);
    expect(
      harness
        .getEvents()
        .some((event) => event.kind === "project_completed")
    ).toBe(false);
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("returns carried material to the store when a project is invalidated after pickup", () => {
    const layout = crossingLayout();
    const harness = createVillageHarness({
      seed: 42,
      layout,
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      storeCargo: { materials: 1, food: 0 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        targetStock: { food: 1 },
      }),
    });
    for (let step = 0; step < 400; step += 1) {
      harness.step();
      if (
        harness
          .getEvents()
          .some((event) => event.kind === "commitment_fulfilled")
      ) {
        break;
      }
    }
    const carrying = observeVillageSim(harness.getState());
    expect(carrying.ledger.withdrawn).toEqual({ materials: 1 });
    expect(carrying.ledger.consumed).toEqual({});
    expect(carrying.totals.carried).toEqual({ materials: 1 });
    expect(carrying.residents[0]?.task.kind).toBe("work");

    const canceledLayout = crossingLayout({ includeProject: false });
    harness.applyCommand({
      type: "apply_environment",
      delta: environmentDeltaForLayout(harness.getState(), canceledLayout, {
        commandId: "cancel-project",
      }),
    });
    const afterCancel = observeVillageSim(harness.getState());
    expect(afterCancel.residents[0]?.task.kind).toBe("idle");
    expect(afterCancel.totals.carried).toEqual({ materials: 1 });
    expect(afterCancel.ledger.consumed).toEqual({});
    expect(afterCancel.pendingCompletions).toEqual([]);

    for (let step = 0; step < 200; step += 1) harness.step();
    const returned = observeVillageSim(harness.getState());
    expect(returned.totals.carried).toEqual({});
    expect(returned.stores[0]?.cargo.materials).toBe(1);
    expect(returned.ledger).toMatchObject({
      initialStored: { materials: 1 },
      produced: {},
      delivered: { materials: 1 },
      withdrawn: { materials: 1 },
      consumed: {},
      lost: {},
    });
    expect(returned.pendingCompletions).toEqual([]);
    expect(
      harness
        .getEvents()
        .some((event) => event.kind === "project_completed")
    ).toBe(false);
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("replays project demand, material invalidation and completion acknowledgement deterministically", () => {
    const run = () => {
      const layout = crossingLayout();
      const harness = createVillageHarness({
        seed: 9,
        layout,
        residents: [
          { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
        ],
        storeCargo: { materials: 1, food: 0 },
        config: baseConfig({
          edgeTravelSeconds: 0.1,
          targetStock: { food: 1 },
        }),
      });
      for (let step = 0; step < 400; step += 1) {
        harness.step();
        if (
          observeVillageSim(harness.getState()).pendingCompletions.length > 0
        ) {
          break;
        }
      }
      const completion = observeVillageSim(harness.getState()).pendingCompletions[0]!;
      harness.applyCommand({
        type: "apply_environment",
        delta: environmentDeltaForLayout(harness.getState(), layoutWithCrossingOpen(layout), {
          causeId: completion.id,
          appliedCompletionIds: [completion.id],
        }),
      });
      for (let step = 0; step < 120; step += 1) harness.step();
      const observation = harness.observe();
      assertCausalEvents(observation);
      checkCargoConservation(observation);
      return JSON.parse(JSON.stringify(observation));
    };
    const first = run();
    const second = run();
    expect(second).toEqual(first);
    expect(first.pendingCompletions).toEqual([]);
    expect(first.ledger.consumed).toEqual({ materials: 1 });
    expect(first.totals.stored.food).toBe(1);
  });

  it("attributes a useful journey to one best crossing instead of selecting equivalent opportunities", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: [
          { id: "home" },
          { id: "market" },
          { id: "west" },
          { id: "east" },
          { id: "garden" },
        ],
        edges: [
          { id: "home-market", from: "home", to: "market", kind: "path", passable: true },
          { id: "market-west", from: "market", to: "west", kind: "path", passable: true },
          { id: "crossing-a", from: "west", to: "east", kind: "path", passable: false },
          { id: "crossing-b", from: "west", to: "east", kind: "path", passable: false },
          { id: "east-garden", from: "east", to: "garden", kind: "path", passable: true },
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
          id: "garden-plot",
          kind: "garden",
          nodeIds: ["garden"],
          rule: createProduceRule({ workSeconds: 0.2, inputs: {}, outputs: { food: 1 } }),
        },
        {
          id: "a-crossing-project",
          kind: "crossing",
          nodeIds: ["west", "east"],
          rule: createProjectRule({
            edgeId: "crossing-a",
            workSeconds: 0.2,
            inputs: { materials: 1 },
          }),
        },
        {
          id: "b-crossing-project",
          kind: "crossing",
          nodeIds: ["west", "east"],
          rule: createProjectRule({
            edgeId: "crossing-b",
            workSeconds: 0.2,
            inputs: { materials: 1 },
          }),
        },
      ],
    };
    const harness = createVillageHarness({
      seed: 42,
      layout,
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      storeCargo: { materials: 2, food: 0 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        targetStock: { food: 1 },
      }),
    });
    for (let step = 0; step < 500; step += 1) {
      harness.step();
      if (observeVillageSim(harness.getState()).pendingCompletions.length > 0) {
        break;
      }
    }
    const observation = observeVillageSim(harness.getState());
    const events = harness.getEvents();
    const selected = events.filter((event) => event.kind === "project_selected");
    expect(selected).toHaveLength(1);
    expect(selected[0]?.siteId).toBe("a-crossing-project");
    expect(
      events.filter((event) => event.kind === "project_demand").every(
        (event) => event.siteId === "a-crossing-project"
      )
    ).toBe(true);
    const other = observation.projects.find(
      (project) => project.siteId === "b-crossing-project"
    )!;
    expect(other.demand).toBe(0);
    expect(other.selected).toBe(false);
    expect(other.progressSeconds).toBe(0);
    expect(other.completed).toBe(0);
    expect(observation.ledger.consumed).toEqual({ materials: 1 });
    expect(observation.stores[0]?.cargo.materials).toBe(1);
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("keeps an unrelated project valid while a damaged repair competes and conserves explicit materials", () => {
    const layoutWithOldBridge = (open: boolean): VillageLayout => ({
      graph: {
        nodes: [
          { id: "home" },
          { id: "market" },
          { id: "a" },
          { id: "b" },
          { id: "east" },
          { id: "garden" },
          { id: "west" },
        ],
        edges: [
          { id: "home-market", from: "home", to: "market", kind: "path", passable: true },
          { id: "market-a", from: "market", to: "a", kind: "path", passable: true },
          { id: "a-b", from: "a", to: "b", kind: "path", passable: true },
          { id: "old-bridge", from: "b", to: "east", kind: "bridge", passable: open },
          { id: "east-garden", from: "east", to: "garden", kind: "path", passable: true },
          { id: "market-west", from: "market", to: "west", kind: "path", passable: true },
          { id: "project-crossing", from: "west", to: "east", kind: "path", passable: false },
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
          id: "garden-plot",
          kind: "garden",
          nodeIds: ["garden"],
          rule: createProduceRule({ workSeconds: 0.2, inputs: {}, outputs: { food: 1 } }),
        },
        {
          id: "old-bridge",
          kind: "bridge",
          nodeIds: ["b", "east"],
          rule: {
            type: "repair_edge",
            edgeId: "old-bridge",
            workSeconds: 0.4,
            inputs: { materials: 1 },
          },
        },
        {
          id: "short-crossing",
          kind: "crossing",
          nodeIds: ["west", "east"],
          rule: createProjectRule({
            edgeId: "project-crossing",
            workSeconds: 0.4,
            inputs: { materials: 1 },
          }),
        },
      ],
    });
    let state = createVillageSimState({
      seed: 42,
      layout: layoutWithOldBridge(true),
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      storeCargo: { materials: 2, food: 0 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        targetStock: { food: 1 },
      }),
    });
    let progressBeforeDamage = 0;
    for (let step = 0; step < 500; step += 1) {
      state = stepVillageSim(state);
      const project = observeVillageSim(state).projects.find(
        (entry) => entry.siteId === "short-crossing"
      )!;
      if (project.selected && project.progressSeconds > 0 && project.workerId) {
        progressBeforeDamage = project.progressSeconds;
        break;
      }
    }
    expect(progressBeforeDamage).toBeGreaterThan(0);

    const damagedState = applyVillageSimCommand(state, {
      type: "apply_environment",
      delta: environmentDeltaForLayout(
        state,
        layoutWithOldBridge(false),
        { commandId: "damage-old-bridge" }
      ),
    });
    const afterDamage = observeVillageSim(damagedState);
    const projectAfterDamage = afterDamage.projects.find(
      (entry) => entry.siteId === "short-crossing"
    )!;
    expect(projectAfterDamage.selected).toBe(true);
    expect(projectAfterDamage.progressSeconds).toBe(progressBeforeDamage);
    expect(projectAfterDamage.workerId).toBe("r1");
    expect(
      afterDamage.projects.find((entry) => entry.siteId === "old-bridge")
    ).toMatchObject({
      selected: true,
      progressSeconds: 0,
      completed: 0,
    });
    expect(
      afterDamage.sites.some((site) => site.id === "short-crossing")
    ).toBe(true);
    expect(
      afterDamage.events.some(
        (event) =>
          event.kind === "site_removed" && event.siteId === "short-crossing"
      )
    ).toBe(false);

    state = damagedState;
    let sawProjectCompleted = false;
    let sawRepairCompleted = false;
    for (let step = 0; step < 800; step += 1) {
      state = stepVillageSim(state);
      const observation = observeVillageSim(state);
      if (
        observation.events.some(
          (event) =>
            event.kind === "project_completed" &&
            event.siteId === "short-crossing"
        )
      ) {
        sawProjectCompleted = true;
      }
      if (
        observation.events.some(
          (event) =>
            event.kind === "bridge_repaired" && event.siteId === "old-bridge"
        )
      ) {
        sawRepairCompleted = true;
      }
      if (sawProjectCompleted && sawRepairCompleted) break;
    }
    expect(sawProjectCompleted).toBe(true);
    expect(sawRepairCompleted).toBe(true);
    const finalObservation = observeVillageSim(state);
    expect(finalObservation.ledger).toMatchObject({
      initialStored: { materials: 2 },
      withdrawn: { materials: 2 },
      consumed: { materials: 2 },
      lost: {},
    });
    expect(finalObservation.totals.stored.materials ?? 0).toBe(0);
    expect(finalObservation.totals.carried.materials ?? 0).toBe(0);
    assertCausalEvents(finalObservation);
    checkCargoConservation(finalObservation);
  });

  it("clears project.selected for repair_edge sites when the bridge edge is passable", () => {
    const layoutFor = (passable: boolean): VillageLayout => ({
      graph: {
        nodes: [
          { id: "home", kind: "home", label: "Home" },
          { id: "west", kind: "crossing", label: "West" },
          { id: "east", kind: "crossing", label: "East" },
        ],
        edges: [
          { id: "home-west", from: "home", to: "west", kind: "path", passable: true },
          { id: "bridge:10,6", from: "west", to: "east", kind: "bridge", passable },
        ],
      },
      sites: [
        {
          id: "bridge-repair",
          kind: "bridge",
          nodeIds: ["west", "east"],
          rule: {
            type: "repair_edge",
            edgeId: "bridge:10,6",
            inputs: { materials: 1 },
            workSeconds: 1,
          },
        },
      ],
      stores: [],
      residents: [
        {
          id: "r1",
          homeNodeId: "home",
          nodeId: "home",
          needs: { food: 1, rest: 1 },
          carried: {},
        },
      ],
    });

    // Starts unselected when the bridge is already passable.
    const initiallyOpen = createVillageSimState({
      seed: 1,
      config: baseConfig(),
      layout: layoutFor(true),
    });
    expect(
      observeVillageSim(initiallyOpen).projects.find(
        (entry) => entry.siteId === "bridge-repair"
      )
    ).toMatchObject({
      selected: false,
      phase: "gathering",
    });

    // Starts selected when the bridge is impassable.
    const initiallyClosed = createVillageSimState({
      seed: 1,
      config: baseConfig(),
      layout: layoutFor(false),
    });
    expect(
      observeVillageSim(initiallyClosed).projects.find(
        (entry) => entry.siteId === "bridge-repair"
      )
    ).toMatchObject({
      selected: true,
      phase: "selected",
    });

    // Clears selected once the bridge becomes passable via environment delta.
    const reopened = applyVillageSimCommand(initiallyClosed, {
      type: "apply_environment",
      delta: environmentDeltaForLayout(initiallyClosed, layoutFor(true), {
        commandId: "open-bridge",
      }),
    });
    expect(
      observeVillageSim(reopened).projects.find(
        (entry) => entry.siteId === "bridge-repair"
      )
    ).toMatchObject({
      selected: false,
      phase: "gathering",
    });

    // Becomes selected again if the bridge later turns impassable.
    const damagedAgain = applyVillageSimCommand(reopened, {
      type: "apply_environment",
      delta: environmentDeltaForLayout(reopened, layoutFor(false), {
        commandId: "damage-bridge",
      }),
    });
    expect(
      observeVillageSim(damagedAgain).projects.find(
        (entry) => entry.siteId === "bridge-repair"
      )
    ).toMatchObject({
      selected: true,
      phase: "selected",
    });
  });
});
