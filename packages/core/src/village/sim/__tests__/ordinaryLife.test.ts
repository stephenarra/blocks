import { describe, expect, it } from "vitest";
import {
  cloneVillageSimState,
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
} from "./helpers";

function inlineLayout(
  nodes: readonly string[],
  edges: ReadonlyArray<readonly [string, string]>,
  sites: VillageLayout["sites"]
): VillageLayout {
  return {
    graph: {
      nodes: nodes.map((id) => ({ id })),
      edges: edges.map(([from, to]) => ({
        id: `edge:${from}~${to}`,
        from,
        to,
        kind: "path" as const,
        passable: true,
      })),
    },
    sites,
  };
}

describe("village ordinary life task validity", () => {
  it("ends an invalid delivery when carried food is eaten during the journey", () => {
    const layout = inlineLayout(
      ["home", "store-node"],
      [["home", "store-node"]],
      [
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["store-node"],
          rule: createStoreRule(),
        },
      ]
    );
    const create = () =>
      createVillageSimState({
        seed: 42,
        layout,
        residents: [
          {
            id: "r1",
            nodeId: "home",
            homeNodeId: "home",
            capacity: 1,
            carried: { food: 1 },
            hunger: 0.5,
          },
        ],
        config: {
          edgeTravelSeconds: 0.5,
          hungerPerSecond: 0.5,
          hungerSeekThreshold: 0.55,
          targetStock: { food: 0 },
        },
      });

    const run = () => {
      let state = create();
      let canceledTick = -1;
      for (let step = 0; step < 30; step += 1) {
        state = stepVillageSim(state);
        if (
          state.events.some(
            (event) =>
              event.kind === "task_canceled" &&
              event.actorId === "r1" &&
              event.summary.includes("empty_load")
          )
        ) {
          canceledTick = state.tick;
          break;
        }
      }
      return { state, canceledTick };
    };

    const first = run();
    const observation = observeVillageSim(first.state);
    expect(first.canceledTick).toBe(5);

    const ate = observation.events.find(
      (event) => event.kind === "resident_ate" && event.actorId === "r1"
    );
    const canceled = observation.events.find(
      (event) => event.kind === "task_canceled" && event.actorId === "r1"
    );
    expect(ate).toBeDefined();
    expect(canceled).toBeDefined();
    expect(canceled).toMatchObject({
      tick: ate!.tick,
      causeId: ate!.id,
    });
    expect(canceled!.summary).toContain("empty_load");
    expect(
      observation.events.some((event) => event.kind === "cargo_delivered")
    ).toBe(false);
    expect(
      observation.events.some((event) => event.kind === "travel_arrived")
    ).toBe(false);
    expect(observation.residents[0]).toMatchObject({
      nodeId: "home",
      carried: {},
      travel: null,
      task: { kind: "idle", reason: "store_satisfied" },
      activity: "resting",
      occupancy: {
        purpose: "rest",
        nodeId: "home",
        present: true,
        isHome: true,
      },
    });
    expect(observation.ledger).toMatchObject({
      initialStored: { food: 1 },
      produced: {},
      delivered: {},
      withdrawn: {},
      consumed: { food: 1 },
      lost: {},
    });
    assertCausalEvents(observation);
    checkCargoConservation(observation);

    const replayed = run();
    expect(JSON.parse(JSON.stringify(observeVillageSim(replayed.state)))).toEqual(
      JSON.parse(JSON.stringify(observation))
    );
  });

  it("cancels work and releases remaining claims when a reservation disappears", () => {
    const layout = inlineLayout(
      ["home", "store-node", "site-node"],
      [
        ["home", "store-node"],
        ["store-node", "site-node"],
      ],
      [
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["store-node"],
          rule: createStoreRule(),
        },
        {
          id: "workshop",
          kind: "workshop",
          nodeIds: ["site-node"],
          rule: createProduceRule({
            workSeconds: 5,
            inputs: { materials: 1, food: 1 },
            outputs: { goods: 1 },
          }),
        },
      ]
    );
    const initial = createVillageSimState({
      seed: 7,
      layout,
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 2 },
      ],
      storeCargo: { materials: 1, food: 1 },
      config: baseConfig({
        edgeTravelSeconds: 0.2,
        targetStock: { goods: 1 },
      }),
    });
    const traveling = stepVillageSim(initial);
    const before = observeVillageSim(traveling);
    expect(before.residents[0]?.task).toMatchObject({
      kind: "work",
      phase: "to_store_inputs",
    });
    expect(before.commitments).toHaveLength(2);
    const [lost, retained] = before.commitments;
    expect(retained).toBeDefined();

    const corrupted = cloneVillageSimState(traveling);
    corrupted.commitments = corrupted.commitments.filter(
      (commitment) => commitment.id !== lost!.id
    );
    const after = stepVillageSim(corrupted);
    const observation = observeVillageSim(after);

    const canceled = observation.events.find(
      (event) => event.kind === "task_canceled" && event.actorId === "r1"
    );
    expect(canceled?.summary).toContain("commitment_missing");
    const released = observation.events.find(
      (event) =>
        event.kind === "commitment_released" &&
        event.commitmentId === retained!.id
    );
    expect(released).toBeDefined();
    expect(released?.causeId).toBe(canceled?.id);
    expect(
      observation.commitments.some(
        (commitment) => commitment.id === retained!.id
      )
    ).toBe(false);
    expect(
      observation.events.some((event) => event.kind === "commitment_fulfilled")
    ).toBe(false);
    expect(observation.ledger.withdrawn).toEqual({});
    assertCausalEvents(observation);
    checkCargoConservation(observation);
  });
});

describe("village grounded rest and occupancy contract", () => {
  it("returns to an existing home with edge-timed travel after handoff", () => {
    const layout = inlineLayout(
      ["home-a", "hub", "garden-node"],
      [
        ["home-a", "hub"],
        ["hub", "garden-node"],
      ],
      [
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["hub"],
          rule: createStoreRule(),
        },
        {
          id: "garden",
          kind: "garden",
          nodeIds: ["garden-node"],
          rule: createProduceRule({
            workSeconds: 0.2,
            outputs: { food: 1 },
          }),
        },
      ]
    );
    const harness = createVillageHarness({
      seed: 42,
      layout,
      residents: [
        { id: "r1", nodeId: "home-a", homeNodeId: "home-a", capacity: 1 },
      ],
      storeCargo: { food: 0 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        targetStock: { food: 1 },
      }),
    });

    let sawWorking = false;
    let sawDeliveryTransit = false;
    let deliveryObservation: ReturnType<typeof observeVillageSim> | null = null;
    let restDepartureId: string | null = null;
    let arrivalEventId: string | null = null;

    for (let step = 0; step < 160; step += 1) {
      const beforeCount = harness.observe().events.length;
      harness.step();
      const observation = harness.observe();
      const newEvents = observation.events.slice(beforeCount);
      const resident = observation.residents[0];
      if (resident?.task.kind === "work" && resident.task.phase === "working") {
        sawWorking = true;
        expect(resident.activity).toBe("working");
        expect(resident.occupancy).toMatchObject({
          purpose: "work",
          nodeId: "garden-node",
          present: true,
        });
      }
      if (
        resident?.task.kind === "deliver" &&
        resident.travel?.targetNodeId === "hub"
      ) {
        sawDeliveryTransit = true;
        expect(resident.activity).toBe("transit");
        expect(resident.occupancy).toEqual({
          purpose: "service",
          nodeId: "hub",
          present: false,
          isHome: false,
        });
      }
      if (newEvents.some((event) => event.kind === "cargo_delivered")) {
        deliveryObservation = observation;
        const restDeparture = newEvents.find(
          (event) =>
            event.kind === "travel_started" &&
            event.actorId === "r1" &&
            event.nodeId === "home-a"
        );
        expect(restDeparture).toBeDefined();
        restDepartureId = restDeparture!.id;
        expect(resident?.nodeId).toBe("hub");
        expect(resident?.task).toEqual({
          kind: "idle",
          reason: "store_satisfied",
        });
        expect(resident?.travel?.targetNodeId).toBe("home-a");
        expect(resident?.activity).toBe("transit");
        expect(resident?.occupancy).toEqual({
          purpose: "rest",
          nodeId: "home-a",
          present: false,
          isHome: true,
        });
      }
      if (restDepartureId !== null) {
        const restArrival = newEvents.find(
          (event) =>
            event.kind === "travel_arrived" &&
            event.actorId === "r1" &&
            event.nodeId === "home-a"
        );
        if (restArrival) {
          arrivalEventId = restArrival.id;
          const departure = observation.events.find(
            (event) => event.id === restDepartureId
          )!;
          expect(restArrival.tick - departure.tick).toBe(5);
          expect(restArrival.time - departure.time).toBeCloseTo(0.1, 6);
          expect(observation.residents[0]).toMatchObject({
            nodeId: "home-a",
            travel: null,
            task: { kind: "idle", reason: "store_satisfied" },
            activity: "resting",
            occupancy: {
              purpose: "rest",
              nodeId: "home-a",
              present: true,
              isHome: true,
            },
          });
          break;
        }
      }
    }

    expect(sawWorking).toBe(true);
    expect(sawDeliveryTransit).toBe(true);
    expect(deliveryObservation).not.toBeNull();
    expect(restDepartureId).not.toBeNull();
    expect(arrivalEventId).not.toBeNull();
    const full = harness.observe();
    assertCausalEvents(full);
    checkCargoConservation(full);
    expect(full.totals.stored).toEqual({ food: 1 });
  });

  it("disperses a shared service approach to distinct existing homes", () => {
    const layout = inlineLayout(
      ["home-a", "hub", "home-b"],
      [
        ["home-a", "hub"],
        ["hub", "home-b"],
      ],
      [
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["hub"],
          rule: createStoreRule(),
        },
      ]
    );
    const create = () =>
      createVillageSimState({
        seed: 42,
        layout,
        residents: [
          {
            id: "r1",
            nodeId: "hub",
            homeNodeId: "home-a",
            capacity: 1,
            carried: { food: 1 },
          },
          {
            id: "r2",
            nodeId: "hub",
            homeNodeId: "home-b",
            capacity: 1,
            carried: { food: 1 },
          },
        ],
        storeCargo: { food: 0 },
        config: baseConfig({
          edgeTravelSeconds: 0.1,
          targetStock: { food: 2 },
        }),
      });
    const run = () => {
      let state = create();
      let deliveredObservation: ReturnType<typeof observeVillageSim> | null =
        null;
      for (let step = 0; step < 20; step += 1) {
        state = stepVillageSim(state);
        const observation = observeVillageSim(state);
        if (
          deliveredObservation === null &&
          observation.stores[0]?.cargo.food === 2
        ) {
          deliveredObservation = observation;
        }
        if (
          observation.residents.every(
            (resident) => resident.travel === null
          )
        ) {
          return { state, deliveredObservation, finalObservation: observation };
        }
      }
      return {
        state,
        deliveredObservation,
        finalObservation: observeVillageSim(state),
      };
    };

    const first = run();
    expect(first.deliveredObservation).not.toBeNull();
    for (const resident of first.deliveredObservation!.residents) {
      expect(resident.nodeId).toBe("hub");
      expect(resident.travel?.targetNodeId).toBe(resident.homeNodeId);
      expect(resident.activity).toBe("transit");
      expect(resident.occupancy).toEqual({
        purpose: "rest",
        nodeId: resident.homeNodeId,
        present: false,
        isHome: true,
      });
    }
    expect(
      first.finalObservation.residents
        .map((resident) => resident.nodeId)
        .sort()
    ).toEqual(["home-a", "home-b"]);
    for (const resident of first.finalObservation.residents) {
      expect(resident.task).toEqual({ kind: "idle", reason: "store_satisfied" });
      expect(resident.activity).toBe("resting");
      expect(resident.occupancy).toEqual({
        purpose: "rest",
        nodeId: resident.homeNodeId,
        present: true,
        isHome: true,
      });
    }
    expect(
      first.finalObservation.residents.some(
        (resident) => resident.nodeId === "hub"
      )
    ).toBe(false);
    expect(first.finalObservation.totals.stored).toEqual({ food: 2 });
    expect(first.finalObservation.ledger.initialStored).toEqual({ food: 2 });
    assertCausalEvents(first.finalObservation);
    checkCargoConservation(first.finalObservation);

    const second = run();
    expect(
      JSON.parse(JSON.stringify(observeVillageSim(second.state)))
    ).toEqual(JSON.parse(JSON.stringify(observeVillageSim(first.state))));
  });

  it("keeps a deliberate fallback node when the existing home is cut off", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: [
          { id: "home" },
          { id: "home-bank" },
          { id: "work" },
          { id: "store-node" },
        ],
        edges: [
          {
            id: "edge:home-bank",
            from: "home",
            to: "home-bank",
            kind: "path",
            passable: true,
          },
          {
            id: "edge:store-work",
            from: "store-node",
            to: "work",
            kind: "path",
            passable: true,
          },
          {
            id: "edge:cut",
            from: "home-bank",
            to: "work",
            kind: "bridge",
            passable: false,
          },
        ],
      },
      sites: [
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["store-node"],
          rule: createStoreRule(),
        },
      ],
    };
    let state = createVillageSimState({
      seed: 42,
      layout,
      residents: [
        { id: "r1", nodeId: "work", homeNodeId: "home", capacity: 1 },
      ],
      config: baseConfig({
        targetStock: { food: 0 },
      }),
    });
    for (let step = 0; step < 30; step += 1) {
      state = stepVillageSim(state);
    }
    const observation = observeVillageSim(state);
    expect(observation.residents[0]).toMatchObject({
      nodeId: "work",
      travel: null,
      task: { kind: "idle", reason: "store_satisfied" },
      activity: "resting",
      occupancy: {
        purpose: "rest",
        nodeId: "work",
        present: true,
        isHome: false,
      },
    });
    expect(
      observation.events.some((event) => event.kind === "travel_started")
    ).toBe(false);
    assertCausalEvents(observation);
    checkCargoConservation(observation);
  });

  it("records project demand for unreachable duty targets without sending obstructed idle residents home", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: [{ id: "home" }, { id: "lane" }, { id: "garden" }],
        edges: [
          {
            id: "home-lane",
            from: "home",
            to: "lane",
            kind: "path",
            passable: true,
          },
          {
            id: "crossing",
            from: "lane",
            to: "garden",
            kind: "path",
            passable: false,
          },
        ],
      },
      sites: [
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["lane"],
          rule: createStoreRule(),
        },
        {
          id: "garden",
          kind: "garden",
          nodeIds: ["garden"],
          rule: createProduceRule({
            workSeconds: 0.2,
            outputs: { food: 1 },
          }),
        },
        {
          id: "crossing-project",
          kind: "crossing",
          nodeIds: ["lane", "garden"],
          rule: createProjectRule({
            edgeId: "crossing",
            workSeconds: 0.2,
            inputs: { materials: 1 },
          }),
        },
      ],
    };
    let state = createVillageSimState({
      seed: 42,
      layout,
      residents: [
        { id: "r1", nodeId: "lane", homeNodeId: "home", capacity: 1 },
      ],
      storeCargo: { food: 0, materials: 0 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        targetStock: { food: 1 },
        projectDemandThreshold: 10,
      }),
    });
    state = stepVillageSim(state);
    const observation = observeVillageSim(state);
    expect(observation.residents[0]).toMatchObject({
      nodeId: "lane",
      travel: null,
      task: { kind: "idle", reason: "no_reachable_work" },
    });
    expect(
      observation.events.some(
        (event) =>
          event.kind === "travel_started" && event.actorId === "r1"
      )
    ).toBe(false);
    expect(
      observation.projects.find(
        (project) => project.siteId === "crossing-project"
      )?.demand
    ).toBeGreaterThan(0);
    expect(
      observation.events.some(
        (event) =>
          event.kind === "project_demand" &&
          event.siteId === "crossing-project"
      )
    ).toBe(true);
    assertCausalEvents(observation);
    checkCargoConservation(observation);
  });
});
