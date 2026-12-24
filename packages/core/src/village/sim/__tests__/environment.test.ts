import { describe, expect, it } from "vitest";
import {
  applyVillageSimCommand,
  applyVillageEnvironment,
  createVillageSimState,
  observeVillageSim,
  stepVillageSim,
  type VillageEnvironmentDelta,
  type VillageEnvironmentSnapshot,
  type VillageLayout,
  type VillageSimState,
} from "..";
import {
  assertCausalEvents,
  baseConfig,
  checkCargoConservation,
  makePlace,
  runSteps,
} from "./helpers";

/**
 * Deliberately non-island, non-grid fixture: opaque node/site/edge IDs and
 * two independent bridges. No coordinate, preset, or asset policy is needed
 * by the simulation.
 */
const BASE_LAYOUT: VillageLayout = {
  graph: {
    nodes: [
      { id: "hub" },
      { id: "home" },
      { id: "garden-east" },
      { id: "terrace-north" },
    ],
    edges: [
      { id: "path-hub-home", from: "hub", to: "home", kind: "path", passable: true },
      {
        id: "link-east",
        from: "home",
        to: "garden-east",
        kind: "bridge",
        passable: false,
      },
      {
        id: "link-north",
        from: "hub",
        to: "terrace-north",
        kind: "bridge",
        passable: true,
      },
    ],
  },
  sites: [
    {
      id: "hub-store",
      kind: "store",
      nodeIds: ["hub"],
      rule: { type: "store" },
    },
    {
      id: "east-garden",
      kind: "produce",
      nodeIds: ["garden-east"],
      rule: {
        type: "produce",
        workSeconds: 0.3,
        inputs: {},
        outputs: { food: 1 },
      },
    },
    {
      id: "north-garden",
      kind: "produce",
      nodeIds: ["terrace-north"],
      rule: {
        type: "produce",
        workSeconds: 0.3,
        inputs: {},
        outputs: { food: 1 },
      },
    },
    {
      id: "repair-east",
      kind: "bridge",
      nodeIds: ["garden-east", "home"],
      rule: {
        type: "repair_edge",
        edgeId: "link-east",
        workSeconds: 0.4,
        inputs: { materials: 1 },
      },
    },
    {
      id: "repair-north",
      kind: "bridge",
      nodeIds: ["hub", "terrace-north"],
      rule: {
        type: "repair_edge",
        edgeId: "link-north",
        workSeconds: 0.4,
        inputs: { materials: 1 },
      },
    },
  ],
};

function layoutWithEast(open: boolean): VillageLayout {
  return {
    ...BASE_LAYOUT,
    graph: {
      ...BASE_LAYOUT.graph,
      edges: BASE_LAYOUT.graph.edges.map((edge) =>
        edge.id === "link-east" ? { ...edge, passable: open } : edge
      ),
    },
  };
}

function layoutWithUnrelatedEdit(open: boolean): VillageLayout {
  const base = layoutWithEast(open);
  return {
    graph: {
      nodes: [...base.graph.nodes, { id: "annex" }],
      edges: [
        ...base.graph.edges,
        {
          id: "path-hub-annex",
          from: "hub",
          to: "annex",
          kind: "path",
          passable: true,
        },
      ],
    },
    sites: base.sites.map((site) =>
      site.id === "repair-north" ? { ...site, label: "North bridge" } : site
    ),
  };
}

const INITIAL_REVISION = 7;
const INITIAL_SNAPSHOT: VillageEnvironmentSnapshot = {
  revision: INITIAL_REVISION,
  layout: BASE_LAYOUT,
  factors: {},
};

function createState(
  snapshot: VillageEnvironmentSnapshot = INITIAL_SNAPSHOT
): VillageSimState {
  return createVillageSimState({
    seed: 42,
    environment: snapshot,
    residents: [
      { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 2 },
    ],
    storeCargo: { materials: 1, food: 0 },
    config: baseConfig({ targetStock: { food: 2 } }),
  });
}

function runToFirstCompletion(
  snapshot: VillageEnvironmentSnapshot = INITIAL_SNAPSHOT
): VillageSimState {
  let state = createState(snapshot);
  for (let step = 0; step < 400; step += 1) {
    state = stepVillageSim(state);
    if (observeVillageSim(state).pendingCompletions.length > 0) return state;
  }
  throw new Error("resident did not complete a bridge repair");
}

function ackDelta(
  completionId: string,
  baseRevision = INITIAL_REVISION,
  revision = INITIAL_REVISION + 1,
  layout = layoutWithEast(true)
): VillageEnvironmentDelta {
  return {
    baseRevision,
    revision,
    causeId: completionId,
    layout,
    appliedCompletionIds: [completionId],
  };
}

describe("village explicit environment snapshots and completion effects", () => {
  it("wraps fixture layout and place convenience as explicit revision-0 environments with one authority", () => {
    const environmentSnapshot: VillageEnvironmentSnapshot = {
      revision: 0,
      layout: BASE_LAYOUT,
      factors: {},
    };
    const common = {
      seed: 42,
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 2 },
      ],
      storeCargo: { materials: 1, food: 0 },
      config: baseConfig({ targetStock: { food: 2 } }),
    };
    const fromEnvironment = createVillageSimState({
      ...common,
      environment: environmentSnapshot,
    });
    const fromLayout = createVillageSimState({
      ...common,
      layout: BASE_LAYOUT,
    });
    expect(observeVillageSim(fromLayout)).toEqual(
      observeVillageSim(fromEnvironment)
    );
    expect(observeVillageSim(fromLayout).environmentRevision).toBe(0);
    const fromPlace = createVillageSimState({
      seed: 42,
      place: makePlace({ damaged: true }),
      residents: [
        { id: "r1", nodeId: "cell:1,1", homeNodeId: "cell:1,1", capacity: 2 },
      ],
      storeCargo: { materials: 1, food: 0 },
      config: baseConfig({ targetStock: { food: 2 } }),
    });
    expect(observeVillageSim(fromPlace).environmentRevision).toBe(0);
    expect(observeVillageSim(fromPlace).environmentFactors).toEqual({});

    // The place convenience uses the same completion contract: repair work
    // leaves the edge closed and completion pending until acknowledged.
    let repaired = fromPlace;
    for (let step = 0; step < 400; step += 1) {
      repaired = stepVillageSim(repaired);
      if (observeVillageSim(repaired).pendingCompletions.length > 0) break;
    }
    const observation = observeVillageSim(repaired);
    expect(observation.pendingCompletions).toHaveLength(1);
    expect(
      observation.graph.edges.find(
        (edge) => edge.id === "edge:garden-bridge"
      )?.passable
    ).toBe(false);
  });

  it("accepts an opaque arbitrary layout snapshot with multiple bridges and stable revision", () => {
    const state = createState();
    const observation = observeVillageSim(state);
    expect(observation.environmentRevision).toBe(INITIAL_REVISION);
    expect(observation.environmentFactors).toEqual({});
    expect(observation.pendingCompletions).toEqual([]);
    expect(observation.graph.nodes).toEqual([
      "garden-east",
      "home",
      "hub",
      "terrace-north",
    ]);
    expect(observation.graph.nodes.some((node) => node.includes("cell:"))).toBe(false);
    expect(
      observation.graph.edges.filter((edge) => edge.kind === "bridge")
    ).toHaveLength(2);
    expect(
      observation.sites.filter((site) => site.rule.type === "repair_edge")
    ).toHaveLength(2);
  });

  it("emits deterministic pending repair completion until acknowledged by an authoritative delta", () => {
    const completed = runToFirstCompletion();
    const beforeAck = observeVillageSim(completed);
    expect(beforeAck.pendingCompletions).toHaveLength(1);
    const completion = beforeAck.pendingCompletions[0]!;
    expect(completion).toMatchObject({
      kind: "bridge_open",
      siteId: "repair-east",
      edgeId: "link-east",
      tick: beforeAck.events.find(
        (event) => event.kind === "bridge_repaired"
      )?.tick,
    });
    expect(completion.id).toBe(`completion:${completion.causeEventId}`);
    expect(completion.id).toMatch(/^completion:evt:\d+:\d+$/);
    expect(
      beforeAck.events.find((event) => event.id === completion.causeEventId)
    ).toMatchObject({ kind: "bridge_repaired", edgeId: "link-east" });
    expect(beforeAck.ledger.consumed).toEqual({ materials: 1 });
    // In the authoritative environment path the edge stays closed until the
    // runtime applies the completion to the place and sends the open delta.
    expect(
      beforeAck.graph.edges.find((edge) => edge.id === "link-east")?.passable
    ).toBe(false);
    expect(
      beforeAck.graph.edges.find((edge) => edge.id === "link-north")?.passable
    ).toBe(true);

    // The effect remains pending while no authoritative acknowledgement arrives.
    const later = runSteps(completed, 15);
    const laterObservation = observeVillageSim(later);
    expect(laterObservation.pendingCompletions).toEqual([completion]);
    expect(laterObservation.ledger.consumed).toEqual({ materials: 1 });
    expect(
      laterObservation.events.filter((event) => event.kind === "bridge_repaired")
    ).toHaveLength(1);

    const delta = ackDelta(completion.id);
    const acked = applyVillageSimCommand(later, {
      type: "apply_environment",
      delta,
    });
    const afterAck = observeVillageSim(acked);
    expect(afterAck.environmentRevision).toBe(INITIAL_REVISION + 1);
    expect(afterAck.pendingCompletions).toEqual([]);
    expect(afterAck.graphVersion).toBe(laterObservation.graphVersion + 1);
    expect(
      afterAck.events.filter((event) => event.kind === "graph_replaced")
    ).toHaveLength(1);
    expect(
      afterAck.events.find((event) => event.kind === "graph_replaced")
    ).toMatchObject({
      causeId: completion.causeEventId,
      commandId: null,
      actorId: null,
    });
    expect(afterAck.ledger).toEqual(laterObservation.ledger);
    expect(
      afterAck.events.filter((event) => event.kind === "bridge_repaired")
    ).toHaveLength(1);
    expect(
      afterAck.graph.edges.find((edge) => edge.id === "link-east")?.passable
    ).toBe(true);
    assertCausalEvents(afterAck);
    checkCargoConservation(afterAck);

    // Duplicate acknowledgement is an idempotent no-op.
    const duplicate = applyVillageSimCommand(acked, {
      type: "apply_environment",
      delta,
    });
    expect(observeVillageSim(duplicate)).toEqual(afterAck);
    expect(duplicate.graphVersion).toBe(acked.graphVersion);
    expect(duplicate.events).toHaveLength(acked.events.length);
  });

  it("does not assign another repair while a completion awaits acknowledgement", () => {
    let state = createVillageSimState({
      seed: 42,
      environment: INITIAL_SNAPSHOT,
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 2 },
        { id: "r2", nodeId: "home", homeNodeId: "home", capacity: 2 },
      ],
      storeCargo: { materials: 2, food: 0 },
      config: baseConfig({ targetStock: { food: 2 } }),
    });
    for (let step = 0; step < 400; step += 1) {
      state = stepVillageSim(state);
      if (observeVillageSim(state).pendingCompletions.length > 0) break;
    }
    const completed = observeVillageSim(state);
    expect(completed.pendingCompletions).toHaveLength(1);
    const completion = completed.pendingCompletions[0]!;
    const later = runSteps(state, 200);
    const laterObservation = observeVillageSim(later);
    expect(laterObservation.pendingCompletions).toEqual([completion]);
    expect(laterObservation.ledger.consumed).toEqual({ materials: 1 });
    expect(laterObservation.ledger.withdrawn).toEqual({ materials: 1 });
    expect(
      laterObservation.events.filter((event) => event.kind === "bridge_repaired")
    ).toHaveLength(1);
  });

  it("keeps pending completion through an unrelated update and still applies its open layout", () => {
    const completed = runToFirstCompletion();
    const completion = observeVillageSim(completed).pendingCompletions[0]!;
    const unrelated = applyVillageSimCommand(completed, {
      type: "apply_environment",
      delta: {
        baseRevision: INITIAL_REVISION,
        revision: INITIAL_REVISION + 1,
        causeId: "unrelated-edit",
        commandId: "unrelated-edit",
        layout: layoutWithUnrelatedEdit(false),
      },
    });
    const afterUnrelated = observeVillageSim(unrelated);
    expect(afterUnrelated.environmentRevision).toBe(INITIAL_REVISION + 1);
    expect(afterUnrelated.pendingCompletions).toEqual([completion]);
    expect(afterUnrelated.ledger.consumed).toEqual({ materials: 1 });
    expect(
      afterUnrelated.graph.edges.find((edge) => edge.id === "link-east")
        ?.passable
    ).toBe(false);
    expect(
      afterUnrelated.events.filter((event) => event.kind === "bridge_repaired")
    ).toHaveLength(1);
    expect(
      afterUnrelated.events.filter((event) => event.kind === "work_completed")
    ).toHaveLength(1);

    const acked = applyVillageSimCommand(unrelated, {
      type: "apply_environment",
      delta: {
        baseRevision: INITIAL_REVISION + 1,
        revision: INITIAL_REVISION + 2,
        causeId: completion.id,
        layout: layoutWithUnrelatedEdit(true),
        appliedCompletionIds: [completion.id],
      },
    });
    const afterAck = observeVillageSim(acked);
    expect(afterAck.environmentRevision).toBe(INITIAL_REVISION + 2);
    expect(afterAck.pendingCompletions).toEqual([]);
    expect(
      afterAck.graph.edges.find((edge) => edge.id === "link-east")?.passable
    ).toBe(true);
    expect(
      afterAck.events.filter((event) => event.kind === "bridge_repaired")
    ).toHaveLength(1);
    expect(
      afterAck.events.filter((event) => event.kind === "work_completed")
    ).toHaveLength(1);
    expect(afterAck.ledger.consumed).toEqual({ materials: 1 });
    assertCausalEvents(afterAck);
  });

  it("consumes an unchanged-revision ad hoc acknowledgement once when the environment is already open", () => {
    const completed = runToFirstCompletion();
    const completion = observeVillageSim(completed).pendingCompletions[0]!;
    const opened = applyVillageEnvironment(completed, {
      baseRevision: INITIAL_REVISION,
      revision: INITIAL_REVISION + 1,
      causeId: "open-bridge-edit",
      layout: layoutWithEast(true),
    });
    const openedObservation = observeVillageSim(opened);
    expect(openedObservation.environmentRevision).toBe(INITIAL_REVISION + 1);
    expect(openedObservation.pendingCompletions).toEqual([completion]);
    expect(openedObservation.graphVersion).toBe(1);

    const ack = {
      baseRevision: INITIAL_REVISION + 1,
      revision: INITIAL_REVISION + 1,
      causeId: completion.id,
      layout: layoutWithEast(true),
      appliedCompletionIds: [completion.id],
    };
    const acknowledged = applyVillageSimCommand(opened, {
      type: "apply_environment",
      delta: ack,
    });
    const acknowledgedObservation = observeVillageSim(acknowledged);
    expect(acknowledgedObservation.pendingCompletions).toEqual([]);
    expect(acknowledgedObservation.environmentRevision).toBe(
      INITIAL_REVISION + 1
    );
    expect(acknowledgedObservation.graphVersion).toBe(
      openedObservation.graphVersion
    );
    expect(acknowledgedObservation.events).toEqual(openedObservation.events);
    expect(acknowledgedObservation.ledger).toEqual(openedObservation.ledger);

    const duplicate = applyVillageSimCommand(acknowledged, {
      type: "apply_environment",
      delta: ack,
    });
    expect(observeVillageSim(duplicate)).toEqual(acknowledgedObservation);
  });

  it("treats delta layout as authoritative across unrelated updates and rejecting stale revisions", () => {
    const completed = runToFirstCompletion();
    const completion = observeVillageSim(completed).pendingCompletions[0]!;
    let state = applyVillageSimCommand(completed, {
      type: "apply_environment",
      delta: ackDelta(completion.id),
    });
    state = runSteps(state, 5);
    const beforeUnrelated = observeVillageSim(state);
    const repairedEventsBefore = beforeUnrelated.events.filter(
      (event) => event.kind === "bridge_repaired"
    ).length;
    const consumedBefore = beforeUnrelated.ledger.consumed;

    const unrelatedLayout = layoutWithUnrelatedEdit(true);
    const unrelated = applyVillageSimCommand(state, {
      type: "apply_environment",
      delta: {
        baseRevision: INITIAL_REVISION + 1,
        revision: INITIAL_REVISION + 2,
        causeId: "unrelated-edit",
        commandId: "unrelated-edit",
        layout: unrelatedLayout,
      },
    });
    const afterUnrelated = observeVillageSim(unrelated);
    expect(afterUnrelated.environmentRevision).toBe(INITIAL_REVISION + 2);
    expect(afterUnrelated.graphVersion).toBe(
      beforeUnrelated.graphVersion + 1
    );
    expect(afterUnrelated.graph.nodes).toContain("annex");
    expect(
      afterUnrelated.graph.edges.find((edge) => edge.id === "link-east")
        ?.passable
    ).toBe(true);
    expect(
      afterUnrelated.graph.edges.find((edge) => edge.id === "link-north")
        ?.passable
    ).toBe(true);
    expect(
      afterUnrelated.events.find(
        (event) =>
          event.kind === "graph_replaced" &&
          event.commandId === "unrelated-edit"
      )
    ).toMatchObject({ actorId: "player", causeId: null });
    expect(
      afterUnrelated.events.filter((event) => event.kind === "bridge_repaired")
    ).toHaveLength(repairedEventsBefore);
    expect(afterUnrelated.ledger.consumed).toEqual(consumedBefore);
    expect(afterUnrelated.pendingCompletions).toEqual([]);

    // A later authoritative damaged snapshot closes the bridge: the delta
    // layout is the only topology authority.
    const damagedAgain = applyVillageSimCommand(unrelated, {
      type: "apply_environment",
      delta: {
        baseRevision: INITIAL_REVISION + 2,
        revision: INITIAL_REVISION + 3,
        causeId: "damage-edit",
        commandId: "damage-edit",
        layout: layoutWithUnrelatedEdit(false),
      },
    });
    const afterDamage = observeVillageSim(damagedAgain);
    expect(afterDamage.environmentRevision).toBe(INITIAL_REVISION + 3);
    expect(
      afterDamage.graph.edges.find((edge) => edge.id === "link-east")?.passable
    ).toBe(false);
    expect(
      afterDamage.events.filter((event) => event.kind === "bridge_repaired")
    ).toHaveLength(repairedEventsBefore);
    expect(afterDamage.pendingCompletions).toEqual([]);
    expect(afterDamage.graphVersion).toBe(afterUnrelated.graphVersion + 1);

    const beforeStale = observeVillageSim(damagedAgain);
    expect(() =>
      applyVillageSimCommand(damagedAgain, {
        type: "apply_environment",
        delta: {
          baseRevision: INITIAL_REVISION + 2,
          revision: INITIAL_REVISION + 4,
          causeId: "stale-base",
          layout: layoutWithUnrelatedEdit(true),
        },
      })
    ).toThrow(/stale village environment baseRevision/);
    expect(() =>
      applyVillageSimCommand(damagedAgain, {
        type: "apply_environment",
        delta: {
          baseRevision: INITIAL_REVISION + 2,
          revision: INITIAL_REVISION + 2,
          causeId: "stale-revision",
          layout: layoutWithUnrelatedEdit(true),
        },
      })
    ).toThrow(/stale village environment revision/);
    expect(observeVillageSim(damagedAgain)).toEqual(beforeStale);
  });

  it("replays the completion -> apply -> duplicate-ack loop deterministically", () => {
    const script = (): ReturnType<typeof observeVillageSim> => {
      let state = runToFirstCompletion();
      const completion = observeVillageSim(state).pendingCompletions[0]!;
      const delta = ackDelta(completion.id);
      state = applyVillageSimCommand(state, {
        type: "apply_environment",
        delta,
      });
      state = applyVillageSimCommand(state, {
        type: "apply_environment",
        delta,
      });
      state = runSteps(state, 40);
      return observeVillageSim(state);
    };
    const first = script();
    const second = script();
    expect(JSON.parse(JSON.stringify(first))).toEqual(second);
    expect(first.environmentRevision).toBe(INITIAL_REVISION + 1);
    expect(first.pendingCompletions).toEqual([]);
    assertCausalEvents(first);
    checkCargoConservation(first);
  });
});
