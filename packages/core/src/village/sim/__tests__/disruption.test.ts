import { describe, expect, it } from "vitest";
import {
  applyVillageSimCommand,
  createVillageSimState,
  deriveVillageLayout,
  findVillageRoute,
  observeVillageSim,
  stepVillageSim,
  type VillagePlaceInput,
  type VillageSimState,
} from "..";
import {
  applyEnvironmentLayout,
  assertCausalEvents,
  baseConfig,
  checkCargoConservation,
  findEventChain,
  makePlace,
  runSteps,
} from "./helpers";

describe("village bridge disruption and recovery", () => {
  it("repairs a damaged bridge from the reachable endpoint, then resumes production", () => {
    let state = createVillageSimState({
      place: makePlace({ damaged: true }),
      residents: [
        { id: "r1", nodeId: "cell:1,1", homeNodeId: "cell:1,1", capacity: 1 },
      ],
      storeCargo: { food: 0, materials: 1 },
      config: baseConfig({ targetStock: { food: 1 } }),
    });
    let endpointWhileWorking: string | null = null;
    let sawRepairStart = false;
    let sawRepaired = false;
    for (let step = 0; step < 400 && !sawRepaired; step += 1) {
      state = stepVillageSim(state);
      const observation = observeVillageSim(state);
      if (sawRepairStart && endpointWhileWorking === null) {
        const resident = observation.residents[0];
        if (
          resident?.task.kind === "work" &&
          resident.task.siteId === "garden-bridge" &&
          resident.task.phase === "working"
        ) {
          endpointWhileWorking = resident.task.workNodeId;
          expect(
            observation.sites.find((site) => site.id === "garden-bridge")
              ?.passable
          ).toBe(false);
        }
      }
      if (
        observation.events.some(
          (event) =>
            event.kind === "work_started" && event.siteId === "garden-bridge"
        )
      ) {
        sawRepairStart = true;
      }
      if (
        observation.events.some(
          (event) =>
            event.kind === "bridge_repaired" && event.actorId === "r1"
        )
      ) {
        sawRepaired = true;
      }
    }
    expect(sawRepaired).toBe(true);
    // Only the home-side endpoint is reachable before repair; the garden side
    // is disconnected, so work is anchored there.
    expect(endpointWhileWorking).toBe("cell:1,1");
    const beforeAck = observeVillageSim(state);
    const completion = beforeAck.pendingCompletions[0]!;
    expect(completion).toMatchObject({
      kind: "bridge_open",
      siteId: "garden-bridge",
      edgeId: "edge:garden-bridge",
    });
    expect(
      beforeAck.graph.edges.find((edge) => edge.id === "edge:garden-bridge")
        ?.passable
    ).toBe(false);

    state = applyEnvironmentLayout(
      state,
      deriveVillageLayout(makePlace()),
      {
        causeId: completion.id,
        appliedCompletionIds: [completion.id],
      }
    );
    expect(
      observeVillageSim(state).pendingCompletions
    ).toEqual([]);
    state = runSteps(state, 220);
    const observation = observeVillageSim(state);
    expect(observation.graph.edges.find((edge) => edge.id === "edge:garden-bridge")?.passable).toBe(true);
    expect(observation.ledger).toMatchObject({
      initialStored: { materials: 1 },
      produced: { food: 1 },
      delivered: { food: 1 },
      withdrawn: { materials: 1 },
      consumed: { materials: 1 },
      lost: {},
    });
    expect(observation.totals.stored).toEqual({ food: 1 });
    expect(observation.residents[0]?.task).toEqual({
      kind: "idle",
      reason: "store_satisfied",
    });
    assertCausalEvents(observation);
    checkCargoConservation(observation);

    const repaired = observation.events.find(
      (event) => event.kind === "bridge_repaired"
    )!;
    expect(repaired.causeId).not.toBeNull();
    expect(findEventChain(observation, repaired.id)).toEqual(
      expect.arrayContaining([
        "bridge_repaired",
        "work_completed",
        "work_started",
        "commitment_fulfilled",
        "task_assigned",
      ])
    );
    const reserved = observation.events.find(
      (event) => event.kind === "commitment_reserved"
    );
    expect(reserved).toBeDefined();
    expect(
      observation.events.find((event) => event.kind === "task_assigned" && event.siteId === "garden-bridge")
        ?.id
    ).toBe(reserved?.causeId);
    // After repair, the same resident is assigned the newly reachable garden.
    const afterRepair = observation.events.filter((event) =>
      event.kind === "task_assigned" && event.siteId === "garden"
    );
    expect(afterRepair.length).toBeGreaterThan(0);
  });


  it("keeps a completed repair pending across an unrelated environment update and acknowledges it explicitly", () => {
    let state = createVillageSimState({
      place: makePlace({ damaged: true }),
      residents: [
        { id: "r1", nodeId: "cell:1,1", homeNodeId: "cell:1,1", capacity: 1 },
      ],
      storeCargo: { food: 0, materials: 1 },
      config: baseConfig({ targetStock: { food: 1 } }),
    });
    for (let step = 0; step < 400; step += 1) {
      state = stepVillageSim(state);
      if (
        observeVillageSim(state).events.some(
          (event) => event.kind === "bridge_repaired" && event.actorId === "r1"
        )
      ) {
        break;
      }
    }
    const completed = observeVillageSim(state);
    expect(
      completed.events.some(
        (event) => event.kind === "bridge_repaired" && event.actorId === "r1"
      )
    ).toBe(true);
    const completion = completed.pendingCompletions[0]!;
    expect(completion).toBeDefined();
    expect(
      completed.graph.edges.find(
        (edge) => edge.id === "edge:garden-bridge"
      )?.passable
    ).toBe(false);

    // An unrelated authoritative update carries a still-damaged crossing: it
    // does not silently preserve or reopen the edge while the completion is
    // pending acknowledgement.
    const damagedWithFishing = deriveVillageLayout(
      makePlace({ damaged: true, fishing: true })
    );
    state = applyEnvironmentLayout(state, damagedWithFishing, {
      commandId: "unrelated-edit",
    });
    const afterUnrelated = observeVillageSim(state);
    expect(
      afterUnrelated.graph.edges.find(
        (edge) => edge.id === "edge:garden-bridge"
      )?.passable
    ).toBe(false);
    expect(afterUnrelated.pendingCompletions).toEqual([completion]);
    expect(
      afterUnrelated.events.filter(
        (event) => event.kind === "bridge_repaired"
      )
    ).toHaveLength(1);
    expect(
      afterUnrelated.events.filter(
        (event) => event.kind === "site_removed"
      )
    ).toHaveLength(0);

    // Acknowledging the completion with the open layout opens it once.
    const openWithFishing = deriveVillageLayout(
      makePlace({ fishing: true })
    );
    state = applyEnvironmentLayout(state, openWithFishing, {
      causeId: completion.id,
      appliedCompletionIds: [completion.id],
    });
    const afterAck = observeVillageSim(state);
    expect(afterAck.pendingCompletions).toEqual([]);
    expect(
      afterAck.graph.edges.find(
        (edge) => edge.id === "edge:garden-bridge"
      )?.passable
    ).toBe(true);
    expect(
      afterAck.events.filter((event) => event.kind === "bridge_repaired")
    ).toHaveLength(1);
    expect(afterAck.ledger.consumed).toEqual({ materials: 1 });

    // A later authoritative damaged snapshot closes it; the acked completion
    // does not act as a second authority.
    state = applyEnvironmentLayout(state, damagedWithFishing, {
      commandId: "damage-again",
    });
    const afterDamage = observeVillageSim(state);
    expect(
      afterDamage.graph.edges.find(
        (edge) => edge.id === "edge:garden-bridge"
      )?.passable
    ).toBe(false);
    expect(
      afterDamage.events.filter((event) => event.kind === "bridge_repaired")
    ).toHaveLength(1);
    expect(afterDamage.pendingCompletions).toEqual([]);
    assertCausalEvents(afterDamage);
    checkCargoConservation(afterDamage);
  });

  it("chooses the reachable endpoint even when it is not the first endpoint node", () => {
    const mirrorPlace = (damaged: boolean): VillagePlaceInput => ({
      terrain: [
        ["meadow", "meadow", "water", "meadow", "meadow"],
        ["meadow", "bank", "water", "bank", "meadow"],
        ["meadow", "meadow", "water", "meadow", "meadow"],
      ],
      structures: [
        { id: "store", kind: "storehouse", x: 4, z: 1 },
        { id: "garden", kind: "garden", x: 0, z: 1, workSeconds: 0.2 },
        {
          id: "garden-bridge",
          kind: "bridge",
          x: 2,
          z: 1,
          endpoints: [
            { x: 1, z: 1 },
            { x: 3, z: 1 },
          ],
          state: damaged ? ("damaged" as const) : ("open" as const),
          workSeconds: 0.2,
          inputs: { materials: 1 },
        },
      ],
    });
    let state = createVillageSimState({
      place: mirrorPlace(true),
      residents: [
        { id: "r1", nodeId: "cell:3,1", homeNodeId: "cell:3,1", capacity: 1 },
      ],
      storeCargo: { materials: 1 },
      config: baseConfig({ targetStock: { food: 1 } }),
    });
    let workingNode: string | null = null;
    for (let step = 0; step < 200; step += 1) {
      state = stepVillageSim(state);
      const observation = observeVillageSim(state);
      const site = observation.sites.find((entry) => entry.id === "garden-bridge");
      expect(site?.nodeIds).toEqual(["cell:1,1", "cell:3,1"]);
      const resident = observation.residents[0];
      if (resident?.task.kind === "work" && resident.task.phase === "working") {
        workingNode = resident.task.workNodeId;
      }
      if (
        observation.events.some(
          (event) =>
            event.kind === "bridge_repaired" && event.actorId === "r1"
        )
      ) {
        break;
      }
    }
    expect(workingNode).toBe("cell:3,1");
    const completion = observeVillageSim(state).pendingCompletions[0]!;
    state = applyEnvironmentLayout(
      state,
      deriveVillageLayout(mirrorPlace(false)),
      {
        causeId: completion.id,
        appliedCompletionIds: [completion.id],
      }
    );
    state = runSteps(state, 200);
    const observation = observeVillageSim(state);
    expect(observation.totals.stored.food).toBe(1);
    expect(observation.residents[0]?.homeNodeId).toBe("cell:3,1");
    assertCausalEvents(observation);
    checkCargoConservation(observation);
  });

  it("does not repair without materials; uses a reachable fishing alternative instead", () => {
    let state = createVillageSimState({
      place: makePlace({ damaged: false }),
      residents: [
        { id: "r1", nodeId: "cell:1,1", homeNodeId: "cell:1,1", capacity: 2 },
      ],
      storeCargo: { food: 0, materials: 0 },
      config: baseConfig({ targetStock: { food: 2 } }),
    });
    state = runSteps(state, 2);
    expect(observeVillageSim(state).residents[0]?.travel?.targetNodeId).toBe(
      "cell:4,1"
    );
    state = applyEnvironmentLayout(
      state,
      deriveVillageLayout(makePlace({ damaged: true, fishing: true })),
      { commandId: "bridge-damaged" }
    );
    const disrupted = observeVillageSim(state);
    expect(disrupted.graphVersion).toBe(1);
    expect(
      disrupted.graph.edges.find((edge) => edge.id === "edge:garden-bridge")
        ?.passable
    ).toBe(false);
    const graphEvent = disrupted.events.find(
      (event) => event.kind === "graph_replaced"
    );
    expect(graphEvent).toMatchObject({
      actorId: "player",
      commandId: "bridge-damaged",
      causeId: null,
    });
    const invalidated = disrupted.events.find(
      (event) => event.kind === "route_invalidated"
    );
    expect(invalidated?.causeId).toBe(graphEvent?.id);
    const canceled = disrupted.events.find(
      (event) => event.kind === "task_canceled"
    );
    expect(canceled?.causeId).toBe(invalidated?.id);
    expect(disrupted.residents[0]?.travel).toBeNull();
    expect(disrupted.residents[0]?.task.kind).toBe("idle");
    assertCausalEvents(disrupted);

    state = runSteps(state, 300);
    const recovered = observeVillageSim(state);
    expect(recovered.totals.stored.food ?? 0).toBeGreaterThanOrEqual(1);
    expect(
      recovered.events.some((event) => event.kind === "bridge_repaired")
    ).toBe(false);
    expect(
      recovered.graph.edges.find((edge) => edge.id === "edge:garden-bridge")
        ?.passable
    ).toBe(false);
    expect(
      recovered.events.some(
        (event) =>
          event.kind === "work_completed" && event.siteId === "fishing"
      )
    ).toBe(true);
    expect(
      recovered.events.some(
        (event) =>
          event.kind === "task_assigned" &&
          event.siteId === "garden" &&
          event.tick > canceled!.tick
      )
    ).toBe(false);
    assertCausalEvents(recovered);
    checkCargoConservation(recovered);
  });

  it("cancels disconnected production work while preserving site progress", () => {
    let state = createVillageSimState({
      place: makePlace({ gardenWorkSeconds: 0.6 }),
      residents: [
        { id: "r1", nodeId: "cell:1,1", homeNodeId: "cell:1,1", capacity: 1 },
      ],
      storeCargo: { food: 0, materials: 0 },
      config: baseConfig(),
    });
    // Move to garden and start working.
    let working = false;
    for (let step = 0; step < 100 && !working; step += 1) {
      state = stepVillageSim(state);
      const resident = observeVillageSim(state).residents[0];
      working =
        resident?.task.kind === "work" &&
        resident.task.siteId === "garden" &&
        resident.task.phase === "working";
    }
    expect(working).toBe(true);
    const beforeDisruption = observeVillageSim(state);
    const progressBefore =
      beforeDisruption.sites.find((site) => site.id === "garden")
        ?.progressSeconds ?? 0;
    expect(progressBefore).toBeGreaterThanOrEqual(0);

    state = applyEnvironmentLayout(
      state,
      deriveVillageLayout(
        makePlace({ damaged: true, gardenWorkSeconds: 0.6 })
      ),
      { commandId: "cut-garden" }
    );
    const after = observeVillageSim(state);
    expect(
      after.sites.find((site) => site.id === "garden")?.progressSeconds
    ).toBeCloseTo(progressBefore, 6);
    expect(after.residents[0]?.task.kind).toBe("idle");
    expect(after.residents[0]?.travel).toBeNull();
    expect(
      after.events.some(
        (event) =>
          event.kind === "task_canceled" &&
          event.siteId === "garden" &&
          event.summary.includes("store_unreachable")
      )
    ).toBe(true);
    const beforeProduced = beforeDisruption.ledger.produced.food ?? 0;
    const later = runSteps(state, 120);
    const laterObservation = observeVillageSim(later);
    expect(laterObservation.ledger.produced.food ?? 0).toBe(beforeProduced);
  });

  it("releases store commitments when disruption severs the pickup route", () => {
    let state = createVillageSimState({
      place: makePlace(),
      residents: [
        {
          id: "r1",
          nodeId: "cell:4,1",
          homeNodeId: "cell:4,1",
          capacity: 2,
          hunger: 0.6,
        },
      ],
      storeCargo: { food: 1, materials: 0 },
      config: baseConfig({
        hungerPerSecond: 0,
        targetStock: { food: 0 },
      }),
    });
    state = stepVillageSim(state);
    const before = observeVillageSim(state);
    expect(before.residents[0]?.task.kind).toBe("eat");
    expect(before.commitments).toHaveLength(1);
    expect(before.stores[0]?.committed).toEqual({ food: 1 });
    expect(before.stores[0]?.available).toEqual({});

    state = applyEnvironmentLayout(
      state,
      deriveVillageLayout(makePlace({ damaged: true })),
      { commandId: "cut-pickup" }
    );
    const after = observeVillageSim(state);
    expect(after.commitments).toHaveLength(0);
    expect(after.stores[0]?.committed).toEqual({});
    expect(after.stores[0]?.available).toEqual({ food: 1 });
    const released = after.events.find(
      (event) => event.kind === "commitment_released"
    );
    expect(released).toBeDefined();
    const canceled = after.events.find(
      (event) => event.kind === "task_canceled"
    );
    expect(released?.causeId).toBe(canceled?.id);
    expect(after.ledger).toMatchObject({
      initialStored: { food: 1 },
      withdrawn: {},
      consumed: {},
      delivered: {},
    });
    assertCausalEvents(after);
    checkCargoConservation(after);

    // The resident cannot reach the store and does not create new claims.
    const later = runSteps(state, 20);
    const laterObservation = observeVillageSim(later);
    expect(laterObservation.commitments).toHaveLength(0);
    expect(laterObservation.ledger.consumed).toEqual({});
    expect(laterObservation.stores[0]?.available).toEqual({ food: 1 });
  });
});

describe("village player repair/edit and cargo ledger", () => {
  it("opens a damaged bridge through an authoritative environment update without consuming materials", () => {
    let state = createVillageSimState({
      place: makePlace({ damaged: true }),
      residents: [
        { id: "r1", nodeId: "cell:1,1", homeNodeId: "cell:1,1", capacity: 1 },
      ],
      storeCargo: { food: 0, materials: 0 },
      config: baseConfig({ targetStock: { food: 1 } }),
    });
    expect(
      findVillageRoute(observeGraph(state), "cell:1,1", "cell:4,1")
    ).toBeNull();
    state = applyEnvironmentLayout(
      state,
      deriveVillageLayout(makePlace()),
      { commandId: "player-open" }
    );
    const repaired = observeVillageSim(state);
    expect(repaired.graphVersion).toBe(1);
    expect(
      repaired.graph.edges.find((edge) => edge.id === "edge:garden-bridge")
        ?.passable
    ).toBe(true);
    const event = repaired.events.find(
      (event) => event.kind === "graph_replaced"
    );
    expect(event).toMatchObject({
      actorId: "player",
      commandId: "player-open",
    });
    expect(
      repaired.events.some((entry) => entry.kind === "bridge_repaired")
    ).toBe(false);
    expect(repaired.ledger.consumed).toEqual({});
    expect(
      findVillageRoute(
        createGraphFromObservation(repaired),
        "cell:1,1",
        "cell:4,1"
      )
    ).not.toBeNull();

    const later = runSteps(state, 220);
    const recovered = observeVillageSim(later);
    expect(recovered.totals.stored.food).toBe(1);
    expect(
      recovered.events.some(
        (event) =>
          event.kind === "work_completed" && event.siteId === "garden"
      )
    ).toBe(true);
    assertCausalEvents(recovered);
    checkCargoConservation(recovered);
  });

  it("accepts environment edits that remove and restore a bridge structure", () => {
    let state = createVillageSimState({
      place: makePlace(),
      residents: [
        { id: "r1", nodeId: "cell:1,1", homeNodeId: "cell:1,1", capacity: 1 },
      ],
      storeCargo: { food: 0, materials: 0 },
      config: baseConfig({ targetStock: { food: 1 } }),
    });
    state = applyEnvironmentLayout(
      state,
      deriveVillageLayout(makePlace({ bridge: false })),
      { commandId: "remove-bridge" }
    );
    const removed = observeVillageSim(state);
    expect(removed.graph.edges.some((edge) => edge.kind === "bridge")).toBe(false);
    expect(
      removed.sites.some((site) => site.id === "garden-bridge")
    ).toBe(false);
    expect(removed.graphVersion).toBe(1);
    const removedGraph = createGraphFromObservation(removed);
    expect(findVillageRoute(removedGraph, "cell:1,1", "cell:4,1")).toBeNull();

    state = applyEnvironmentLayout(
      state,
      deriveVillageLayout(makePlace()),
      { commandId: "restore-bridge" }
    );
    const restored = observeVillageSim(state);
    expect(restored.graphVersion).toBe(2);
    expect(
      restored.graph.edges.find((edge) => edge.id === "edge:garden-bridge")
        ?.passable
    ).toBe(true);
    expect(restored.events.filter((event) => event.kind === "graph_replaced")).toHaveLength(2);
    expect(
      restored.events.some(
        (event) =>
          event.kind === "graph_replaced" && event.commandId === "restore-bridge"
      )
    ).toBe(true);

    state = runSteps(state, 200);
    const recovered = observeVillageSim(state);
    expect(recovered.totals.stored.food).toBe(1);
  });

  it("keeps an exact cargo ledger through repair inputs, production and delivery", () => {
    let state = createVillageSimState({
      place: makePlace({ damaged: true, gardenWorkSeconds: 0.2, bridgeWorkSeconds: 0.2 }),
      residents: [
        { id: "r1", nodeId: "cell:1,1", homeNodeId: "cell:1,1", capacity: 2 },
      ],
      storeCargo: { materials: 1 },
      config: baseConfig(),
    });
    const openLayout = deriveVillageLayout(
      makePlace({ gardenWorkSeconds: 0.2, bridgeWorkSeconds: 0.2 })
    );
    for (let step = 0; step < 600; step += 1) {
      state = stepVillageSim(state);
      let observation = observeVillageSim(state);
      if (observation.pendingCompletions.length > 0) {
        const completion = observation.pendingCompletions[0]!;
        state = applyEnvironmentLayout(state, openLayout, {
          causeId: completion.id,
          appliedCompletionIds: [completion.id],
        });
        observation = observeVillageSim(state);
      }
      checkCargoConservation(observation);
      const resident = state.residents[0];
      if (resident?.task.kind === "idle" && resident.task.reason === "store_satisfied") {
        break;
      }
    }
    const observation = observeVillageSim(state);
    expect(observation.residents[0]?.task).toEqual({
      kind: "idle",
      reason: "store_satisfied",
    });
    expect(observation.ledger).toEqual({
      initialStored: { materials: 1 },
      produced: { food: 2 },
      delivered: { food: 2 },
      withdrawn: { materials: 1 },
      consumed: { materials: 1 },
      lost: {},
    });
    expect(observation.stores).toEqual([
      {
        siteId: "store",
        nodeId: "cell:0,1",
        cargo: { food: 2 },
        committed: {},
        available: { food: 2 },
      },
    ]);
    expect(observation.commitments).toHaveLength(0);
    assertCausalEvents(observation);
  });

  it("fulfills a meal commitment from the shared store and conserves food", () => {
    let state = createVillageSimState({
      place: {
        terrain: [["meadow", "meadow"]],
        structures: [
          { id: "store", kind: "storehouse", x: 0, z: 0 },
          { id: "garden", kind: "garden", x: 1, z: 0 },
        ],
      },
      residents: [
        {
          id: "r1",
          nodeId: "cell:0,0",
          homeNodeId: "cell:0,0",
          capacity: 1,
          hunger: 0.6,
        },
      ],
      storeCargo: { food: 1 },
      config: baseConfig({
        hungerPerSecond: 0,
        targetStock: { food: 0 },
      }),
    });
    state = stepVillageSim(state);
    const observation = observeVillageSim(state);
    expect(observation.totals.stored).toEqual({});
    expect(observation.totals.committed).toEqual({});
    expect(observation.totals.carried).toEqual({});
    expect(observation.ledger).toMatchObject({
      initialStored: { food: 1 },
      produced: {},
      delivered: {},
      withdrawn: { food: 1 },
      consumed: { food: 1 },
      lost: {},
    });
    expect(observation.residents[0]?.hunger).toBe(0);
    expect(observation.commitments).toHaveLength(0);
    expect(
      observation.events.some((event) => event.kind === "resident_ate")
    ).toBe(true);
    expect(
      observation.events.some(
        (event) => event.kind === "commitment_fulfilled"
      )
    ).toBe(true);
    assertCausalEvents(observation);
    checkCargoConservation(observation);
  });
});

function observeGraph(state: VillageSimState) {
  return createGraphFromObservation(observeVillageSim(state));
}

function createGraphFromObservation(
  observation: ReturnType<typeof observeVillageSim>
) {
  return {
    nodes: observation.graph.nodes.map((id) => ({ id })),
    edges: observation.graph.edges,
  };
}
