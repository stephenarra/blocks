import { describe, expect, it } from "vitest";
import {
  VILLAGE_EVENT_HISTORY_LIMIT,
  applyVillageSimCommand,
  benchmarkVillageChunks,
  createVillageHarness,
  createVillageMetricValue,
  createVillageSimState,
  deriveVillageLayout,
  findVillageRoute,
  observeVillageSim,
  runVillagePair,
  villageLayoutFingerprint,
  villageReachableNodes,
  stepVillageSim,
  summarizeVillageActivityMetrics,
  summarizeVillageEffects,
  summarizeVillageSiteShares,
  type VillageEvent,
  type VillageLayout,
  type VillagePlaceInput,
} from "..";
import {
  applyEnvironmentLayout,
  assertCausalEvents,
  baseConfig,
  checkCargoConservation,
  environmentDeltaForLayout,
  findEventChain,
  makePlace,
} from "./helpers";

describe("village bounded history and opt-in harness trace", () => {
  it("bounds retained events, keeps deterministic IDs and collects full causal trace", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: [
          { id: "store-node" },
          { id: "fishing-node" },
          { id: "garden-node" },
        ],
        edges: [
          {
            id: "store-fishing",
            from: "store-node",
            to: "fishing-node",
            kind: "path",
            passable: true,
          },
          {
            id: "fishing-garden",
            from: "fishing-node",
            to: "garden-node",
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
          rule: { type: "store" },
        },
        {
          id: "fishing",
          kind: "fishing",
          nodeIds: ["fishing-node"],
          rule: {
            type: "produce",
            workSeconds: 0.05,
            inputs: {},
            outputs: { food: 1 },
          },
        },
        {
          id: "garden",
          kind: "garden",
          nodeIds: ["garden-node"],
          rule: {
            type: "produce",
            workSeconds: 10,
            inputs: {},
            outputs: { food: 1 },
          },
        },
      ],
    };
    const options = {
      layout,
      residents: [
        {
          id: "r-garden",
          nodeId: "garden-node",
          homeNodeId: "garden-node",
          capacity: 1,
        },
        {
          id: "r-fishing",
          nodeId: "fishing-node",
          homeNodeId: "fishing-node",
          capacity: 1,
        },
      ],
      storeCargo: { food: 0 },
      config: {
        edgeTravelSeconds: 0.02,
        hungerPerSecond: 0,
        targetStock: { food: 100 },
      },
    };

    const harness = createVillageHarness({ ...options, seed: 42 });
    for (let step = 0; step < 520; step += 1) harness.step();
    const state = harness.getState();
    const events = harness.getEvents();

    expect(events.length).toBeGreaterThan(VILLAGE_EVENT_HISTORY_LIMIT);
    expect(state.events.length).toBe(VILLAGE_EVENT_HISTORY_LIMIT);
    const observed = observeVillageSim(state);
    expect(observed.events.length).toBe(VILLAGE_EVENT_HISTORY_LIMIT);
    expect(state.lastEventId).toBe(events[events.length - 1]!.id);
    expect(state.events[0]!.id).toBe(
      events[events.length - VILLAGE_EVENT_HISTORY_LIMIT]!.id
    );
    expect(state.events.every((event) => /^evt:\d+:\d+$/.test(event.id))).toBe(
      true
    );
    expect(new Set(events.map((event) => event.id)).size).toBe(events.length);

    const retainedIds = new Set(state.events.map((event) => event.id));
    const fullById = new Map(events.map((event) => [event.id, event]));
    const completedGarden = events.find(
      (event) => event.kind === "work_completed" && event.siteId === "garden"
    );
    expect(completedGarden).toBeDefined();
    expect(completedGarden!.causeId).not.toBeNull();
    expect(fullById.has(completedGarden!.causeId!)).toBe(true);
    expect(retainedIds.has(completedGarden!.causeId!)).toBe(false);

    const fullObservation = harness.observe();
    expect(fullObservation.events).toHaveLength(events.length);
    expect(fullObservation.events).toEqual(events);
    assertCausalEvents(fullObservation);
    expect(findEventChain(fullObservation, completedGarden!.id)).toEqual(
      expect.arrayContaining(["work_completed", "work_started"])
    );
    checkCargoConservation(fullObservation);

    const replay = createVillageHarness({ ...options, seed: 42 });
    for (let step = 0; step < 520; step += 1) replay.step();
    expect(replay.getEvents()).toEqual(events);
    expect(observeVillageSim(replay.getState())).toEqual(observeVillageSim(state));
    expect(summarizeVillageEffects(state, state.events).retainedEventCount).toBe(
      VILLAGE_EVENT_HISTORY_LIMIT
    );
  });
});

describe("village graph indexes and resident scheduling", () => {
  it("shares immutable graph identity across steps and refreshes cached routes on topology changes", () => {
    const state = createVillageSimState({
      place: makePlace(),
      residents: [
        { id: "r1", nodeId: "cell:0,1", homeNodeId: "cell:0,1", capacity: 1 },
      ],
      storeCargo: { food: 2 },
      config: baseConfig({ targetStock: { food: 2 } }),
    });
    const graph = state.graph;
    expect(Object.isFrozen(graph)).toBe(true);
    const route = findVillageRoute(graph, "cell:0,1", "cell:4,1");
    expect(route?.nodeIds).toEqual(["cell:1,1", "cell:3,1", "cell:4,1"]);
    expect(villageReachableNodes(graph, "cell:0,1")).toContain("cell:4,1");

    let stepped = state;
    for (let step = 0; step < 20; step += 1) {
      stepped = stepVillageSim(stepped);
    }
    expect(stepped.graph).toBe(graph);
    expect(findVillageRoute(stepped.graph, "cell:0,1", "cell:4,1")).toEqual(
      route
    );

    const swapped = applyEnvironmentLayout(
      stepped,
      deriveVillageLayout(makePlace({ damaged: true })),
      { commandId: "close-bridge" }
    );
    expect(swapped.graph).not.toBe(graph);
    expect(findVillageRoute(swapped.graph, "cell:0,1", "cell:4,1")).toBeNull();
    // The old graph object and its cached route remain valid and unchanged.
    expect(findVillageRoute(graph, "cell:0,1", "cell:4,1")).toEqual(route);

    const opened = applyEnvironmentLayout(
      swapped,
      deriveVillageLayout(makePlace()),
      { commandId: "open-bridge" }
    );
    expect(opened.graph).not.toBe(swapped.graph);
    expect(findVillageRoute(opened.graph, "cell:0,1", "cell:4,1")).toEqual(
      route
    );
  });

  it("preserves physical walking while reconsidering idle work on events or deterministic cadence", () => {
    const linearPlace: VillagePlaceInput = {
      terrain: [["meadow", "meadow", "meadow", "meadow"]],
      structures: [
        { id: "store", kind: "storehouse", x: 0, z: 0 },
        { id: "garden", kind: "garden", x: 3, z: 0, workSeconds: 0.2 },
      ],
    };
    let walking = createVillageSimState({
      place: linearPlace,
      residents: [
        { id: "r1", nodeId: "cell:0,0", homeNodeId: "cell:0,0", capacity: 1 },
      ],
      storeCargo: { food: 0 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        hungerPerSecond: 0,
        targetStock: { food: 1 },
      }),
    });
    walking = stepVillageSim(walking);
    expect(walking.residents[0]?.travel?.path).toEqual([
      "cell:1,0",
      "cell:2,0",
      "cell:3,0",
    ]);
    expect(walking.residents[0]?.travel?.legRemainingSeconds).toBeCloseTo(0.1, 6);
    for (let step = 0; step < 4; step += 1) {
      walking = stepVillageSim(walking);
      expect(walking.residents[0]?.nodeId).toBe("cell:0,0");
    }
    expect(
      walking.residents[0]?.travel?.legRemainingSeconds ?? 0
    ).toBeCloseTo(0.02, 6);
    walking = stepVillageSim(walking);
    expect(walking.residents[0]?.nodeId).toBe("cell:1,0");

    const idlePlace: VillagePlaceInput = {
      terrain: [["meadow", "meadow", "meadow"]],
      structures: [{ id: "store", kind: "storehouse", x: 0, z: 0 }],
    };
    const harness = createVillageHarness({
      place: idlePlace,
      residents: [
        { id: "r1", nodeId: "cell:1,0", homeNodeId: "cell:1,0", capacity: 1 },
      ],
      storeCargo: { food: 0 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        hungerPerSecond: 0,
        targetStock: { food: 1 },
      }),
    });
    harness.step();
    expect(harness.getState().residents[0]?.task).toEqual({
      kind: "idle",
      reason: "no_reachable_work",
    });
    const idleEventCount = harness.getEvents().length;
    for (let step = 0; step < 40; step += 1) harness.step();
    // No relevant state changed: redundant idle reconsideration emits nothing.
    expect(harness.getEvents().length).toBe(idleEventCount);

    const tickBefore = harness.getState().tick;
    harness.applyCommand({
      type: "apply_environment",
      delta: environmentDeltaForLayout(
        harness.getState(),
        deriveVillageLayout({
          terrain: [["meadow", "meadow", "meadow"]],
          structures: [
            { id: "store", kind: "storehouse", x: 0, z: 0 },
            { id: "garden", kind: "garden", x: 2, z: 0, workSeconds: 0.2 },
          ],
        }),
        { commandId: "add-garden" }
      ),
    });
    harness.step();
    expect(harness.getState().tick).toBe(tickBefore + 1);
    // A relevant graph event wakes the idle decision immediately (not at the
    // next 0.5 s cadence tick).
    expect(
      harness
        .getEvents()
        .some(
          (event) =>
            event.kind === "task_assigned" && event.tick === tickBefore + 1
        )
    ).toBe(true);
  });
});

describe("village harness effect separation and chunk benchmark", () => {
  it("reports separated effects and deterministic identical long-run chunks", () => {
    const options = { seeds: [42, 7], chunkSeconds: 5, chunks: 4 };
    const first = benchmarkVillageChunks(options);
    const second = benchmarkVillageChunks(options);

    expect(first.seeds).toEqual([42, 7]);
    expect(first.results).toHaveLength(2);
    for (const result of first.results) {
      expect(result.chunks).toHaveLength(4);
      expect(result.retainedEvents).toBeLessThanOrEqual(
        VILLAGE_EVENT_HISTORY_LIMIT
      );
      expect(result.fullTraceEvents).toBeGreaterThan(
        VILLAGE_EVENT_HISTORY_LIMIT
      );
      expect(result.finalEffects.eventCount).toBe(result.fullTraceEvents);
      expect(result.finalEffects.travel.started).toBeGreaterThan(0);
      expect(result.finalEffects.travel.arrived).toBeGreaterThan(0);
      expect(result.finalEffects.work.started).toBeGreaterThan(0);
      expect(result.finalEffects.work.completed).toBeGreaterThan(0);
      expect(result.finalEffects.delivered.deliveries).toBeGreaterThan(0);
      expect(result.finalEffects.settlement.ledger.produced.food).toBeGreaterThan(
        0
      );
      let eventTotal = 0;
      for (const chunk of result.chunks) {
        eventTotal += chunk.eventCount;
        expect(chunk.retainedEvents).toBeLessThanOrEqual(
          VILLAGE_EVENT_HISTORY_LIMIT
        );
        const { byCategory } = chunk.effects;
        expect(
          byCategory.decision +
            byCategory.travel +
            byCategory.work +
            byCategory.delivered +
            byCategory.settlement
        ).toBe(chunk.eventCount);
      }
      expect(eventTotal).toBe(result.fullTraceEvents);
      const repeated = second.results.find((entry) => entry.seed === result.seed);
      expect(repeated?.outcomeSignature).toBe(result.outcomeSignature);
      expect(repeated?.fullTraceEvents).toBe(result.fullTraceEvents);
      expect(repeated?.finalEffects).toEqual(result.finalEffects);
      expect(repeated?.chunks.map((chunk) => chunk.effects)).toEqual(
        result.chunks.map((chunk) => chunk.effects)
      );
    }
  });
});


describe("village paired metrics and explicit missing/zero semantics", () => {
  it("excludes idle trace churn and separates work/delivery site shares", () => {
    const layout = deriveVillageLayout(makePlace());
    const events: VillageEvent[] = [
      {
        id: "evt:1:0",
        tick: 1,
        time: 0.02,
        kind: "work_completed",
        causeId: null,
        actorId: "r1",
        siteId: "garden",
        nodeId: "cell:4,1",
        edgeId: null,
        commitmentId: null,
        commandId: null,
        cargo: { food: 1 },
        summary: "r1 completes garden batch",
      },
      {
        id: "evt:2:0",
        tick: 2,
        time: 0.04,
        kind: "cargo_delivered",
        causeId: null,
        actorId: "r1",
        siteId: "store",
        nodeId: "cell:0,1",
        edgeId: null,
        commitmentId: null,
        commandId: null,
        cargo: { food: 1 },
        summary: "r1 delivers food",
      },
      {
        id: "evt:3:0",
        tick: 3,
        time: 0.06,
        kind: "resident_idle",
        causeId: null,
        actorId: "r1",
        siteId: null,
        nodeId: "cell:4,1",
        edgeId: null,
        commitmentId: null,
        commandId: null,
        cargo: {},
        summary: "r1 idle (no_reachable_work)",
      },
      {
        id: "evt:4:0",
        tick: 4,
        time: 0.08,
        kind: "resident_hungry",
        causeId: null,
        actorId: "r1",
        siteId: null,
        nodeId: "cell:4,1",
        edgeId: null,
        commitmentId: null,
        commandId: null,
        cargo: {},
        summary: "r1 hungry",
      },
      {
        id: "evt:5:0",
        tick: 5,
        time: 0.1,
        kind: "route_changed",
        causeId: null,
        actorId: "r1",
        siteId: null,
        nodeId: "cell:1,1",
        edgeId: null,
        commitmentId: null,
        commandId: null,
        cargo: {},
        summary: "r1 reroutes",
      },
    ];
    const activity = summarizeVillageActivityMetrics(events);
    expect(activity.eventCount.value).toBe(3);
    expect(activity.excludedIdleEvents.value).toBe(2);
    expect(activity.workCompleted.value).toBe(1);
    expect(activity.routeChanged.value).toBe(1);
    expect(activity.routeEvents).toHaveLength(1);
    expect(activity.routeEvents[0]?.actorId).toBe("r1");

    const work = summarizeVillageSiteShares(events, layout, {
      metric: "work",
    });
    expect(work.total.value).toBe(1);
    expect(work.sites).toHaveLength(1);
    expect(work.sites[0]).toMatchObject({
      siteId: "garden",
      siteKind: "garden",
    });
    expect(work.sites[0]?.share).toMatchObject({
      value: 1,
      numerator: 1,
      denominator: 1,
    });
    expect(work.topSiteShare.value).toBe(1);

    const noEvents = summarizeVillageSiteShares([], layout, {
      metric: "work",
    });
    expect(noEvents.total).toMatchObject({ value: 0, unit: "events" });
    expect(noEvents.sites).toEqual([]);
    expect(noEvents.topSiteShare).toMatchObject({
      value: null,
      unavailableReason: "no_work_completed_events",
    });
    const missing = createVillageMetricValue(null, "share", {
      unavailableReason: "no_observed_sample",
    });
    expect(missing.value).toBeNull();
    expect(missing.unavailableReason).toBe("no_observed_sample");
  });

  it("runs the same seed/layout control against a real map-edit schedule deterministically", () => {
    const initialLayout = deriveVillageLayout(
      makePlace({ bridgeWorkSeconds: 30 })
    );
    const damagedLayout = deriveVillageLayout(
      makePlace({ damaged: true, bridgeWorkSeconds: 30 })
    );
    const options = {
      seed: 42,
      environment: {
        revision: 0,
        layout: initialLayout,
        factors: {},
      },
      residents: [
        { id: "r1", nodeId: "cell:0,1", homeNodeId: "cell:0,1", capacity: 1 },
        { id: "r2", nodeId: "cell:0,1", homeNodeId: "cell:0,1", capacity: 1 },
      ],
      storeCargo: { food: 0, materials: 2 },
      config: baseConfig({ targetStock: { food: 2 } }),
      durationSeconds: 8,
      sampleSeconds: 0.5,
      windows: {
        early: { startSeconds: 0, endSeconds: 2 },
        late: { startSeconds: 5, endSeconds: 8 },
      },
      commands: [
        {
          atSeconds: 1,
          branch: "treatment" as const,
          command: {
            type: "apply_environment" as const,
            delta: {
              baseRevision: 0,
              revision: 1,
              causeId: null,
              commandId: "damage-bridge",
              layout: damagedLayout,
            },
          },
        },
      ],
    };
    const first = runVillagePair(options);
    const second = runVillagePair(options);

    expect(first.kind).toBe("village-paired-run");
    expect(first.inputs.seed).toBe(42);
    expect(first.inputs.layoutFingerprint).toBe(
      villageLayoutFingerprint(initialLayout)
    );
    expect(first.inputs.commands).toHaveLength(1);
    expect(first.inputs.commands[0]).toMatchObject({
      atSeconds: 1,
      branch: "treatment",
      commandId: "damage-bridge",
      layoutFingerprint: villageLayoutFingerprint(damagedLayout),
    });
    expect(first.excluded.idleTraceKinds).toEqual([
      "resident_idle",
      "resident_hungry",
    ]);
    expect(first.branches.control.metrics.activity.graphReplaced.value).toBe(0);
    expect(first.branches.treatment.metrics.activity.graphReplaced.value).toBe(
      1
    );
    expect(first.metrics.macro.windows.early.startSeconds).toBe(0);
    expect(first.metrics.macro.windows.early.endSeconds).toBe(2);
    expect(first.metrics.macro.windows.late.startSeconds).toBe(5);
    expect(first.metrics.macro.windows.late.endSeconds).toBe(8);
    expect(first.metrics.macro.windows.early.treatment.work.total.value).not.toBeNull();
    expect(first.metrics.macro.windows.early.control.work.total.value).not.toBeNull();
    expect(first.metrics.macro.windows.late.difference.workCompleted).toHaveProperty(
      "value"
    );
    expect(
      first.metrics.macro.windows.late.treatment.availability.connected
    ).toBe(false);
    expect(
      first.metrics.macro.windows.late.control.availability.connected
    ).toBe(true);
    expect(
      first.metrics.macro.windows.late.treatment.availability.reachableProduceSites.value
    ).toBe(0);
    expect(
      first.metrics.macro.windows.late.control.availability.reachableProduceSites.value
    ).toBe(1);
    expect(
      first.metrics.macro.windows.late.treatment.actualJourneys.travelStarted.value
    ).not.toBeNull();
    expect(
      first.metrics.macro.windows.late.control.actualJourneys.travelStarted.value
    ).not.toBeNull();
    expect(first.metrics.adaptation.differences.workSiteShares).toBeInstanceOf(
      Array
    );
    expect(first.metrics.subjectFraming).toMatchObject({
      status: "unavailable",
      liveEvidenceRequired: true,
      unavailableReason:
        "headless_paired_harness_has_no_renderer_camera_or_hud",
    });
    expect(
      first.metrics.subjectFraming.metrics.trackedCaptureCount.value
    ).toBeNull();
    expect("compositeScore" in first).toBe(false);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it("reports observed zero work and null shares in a short paired window", () => {
    const result = runVillagePair({
      seed: 7,
      environment: {
        revision: 0,
        layout: deriveVillageLayout(makePlace()),
        factors: {},
      },
      residents: [{ id: "r1", nodeId: "cell:0,1", homeNodeId: "cell:0,1", capacity: 1 }],
      storeCargo: { food: 2, materials: 1 },
      config: baseConfig({ targetStock: { food: 2 } }),
      durationSeconds: 0.2,
      sampleSeconds: 0.1,
      windows: {
        early: { startSeconds: 0, endSeconds: 0.1 },
        late: { startSeconds: 0.1, endSeconds: 0.2 },
      },
    });
    const window = result.metrics.macro.windows.early.treatment;
    expect(window.work.total).toMatchObject({ value: 0, unit: "events" });
    expect(window.work.topSiteShare.value).toBeNull();
    expect(window.work.topSiteShare.unavailableReason).toBe(
      "no_work_completed_events"
    );
    expect(window.stock.storedTotal.value).toBe(3);
  });
});
