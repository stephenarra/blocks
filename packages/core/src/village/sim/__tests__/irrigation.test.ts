import { describe, expect, it } from "vitest";
import {
  applyVillageSimCommand,
  createProduceRule,
  createProjectRule,
  createVillageHarness,
  createVillageSimState,
  createStoreRule,
  normalizeVillageLayout,
  observeVillageSim,
  type VillageLayout,
  type VillageProduceRule,
} from "..";
import {
  assertCausalEvents,
  baseConfig,
  checkCargoConservation,
  environmentDeltaForLayout,
} from "./helpers";

function nodeList(ids: readonly string[]) {
  return ids.map((id) => ({ id }));
}

function pathEdge(id: string, from: string, to: string, passable = true) {
  return { id, from, to, kind: "path" as const, passable };
}

function waterGardenRule(
  options: {
    readonly irrigated?: boolean;
    readonly sources?: readonly string[];
    readonly workSeconds?: number;
    readonly outputs?: Readonly<Record<string, number>>;
  } = {}
): VillageProduceRule {
  return createProduceRule({
    workSeconds: options.workSeconds ?? 0.2,
    inputs: {},
    outputs: options.outputs ?? { food: 1 },
    water: {
      sourceNodeIds: options.sources ?? ["well"],
      irrigated: options.irrigated ?? false,
    },
  });
}

function waterLayout(
  options: {
    readonly irrigated?: boolean;
    readonly includeProject?: boolean;
    readonly breakWellEdge?: boolean;
    readonly sources?: readonly string[];
    readonly projectIds?: readonly string[];
    readonly threshold?: number;
  } = {}
): VillageLayout {
  const projectIds = options.projectIds ?? ["irrigation-project"];
  return {
    graph: {
      nodes: nodeList(["home", "garden", "well", "store"]),
      edges: [
        pathEdge("home-garden", "home", "garden"),
        pathEdge("garden-well", "garden", "well", !options.breakWellEdge),
        pathEdge("garden-store", "garden", "store"),
      ],
    },
    sites: [
      {
        id: "store",
        kind: "storehouse",
        nodeIds: ["store"],
        rule: createStoreRule(),
      },
      {
        id: "garden-plot",
        kind: "garden",
        nodeIds: ["garden"],
        rule: waterGardenRule({
          irrigated: options.irrigated,
          sources: options.sources,
        }),
      },
      ...(options.includeProject === false
        ? []
        : projectIds.map((id) => ({
            id,
            kind: "community-irrigation",
            nodeIds: ["garden"],
            rule: createProjectRule({
              workSeconds: 0.2,
              inputs: {},
              completion: { kind: "place_change" as const, changeId: `build-${id}` },
              community: {
                kind: "water" as const,
                siteId: "garden-plot",
                minimumSecondsSaved: options.threshold ?? 0.05,
              },
            }),
          }))),
    ],
  };
}

function createWaterHarness(
  layout: VillageLayout,
  residents = [
    { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
  ],
  configOverrides: Parameters<typeof baseConfig>[0] = {}
) {
  return createVillageHarness({
    seed: 42,
    layout,
    residents,
    storeCargo: { food: 0 },
    config: baseConfig({
      edgeTravelSeconds: 0.1,
      targetStock: { food: 3 },
      communityEvaluationSeconds: 0.1,
      communityEvidenceTtlSeconds: 30,
      ...configOverrides,
    }),
  });
}

function runUntil(
  harness: ReturnType<typeof createVillageHarness>,
  predicate: (events: ReturnType<typeof harness.getEvents>, observation: ReturnType<typeof observeVillageSim>) => boolean,
  maxSteps = 600
): boolean {
  for (let step = 0; step < maxSteps; step += 1) {
    harness.step();
    if (predicate(harness.getEvents(), observeVillageSim(harness.getState()))) {
      return true;
    }
  }
  return false;
}

describe("village produce watering rules", () => {
  it("normalizes and clones optional water source IDs and validates them", () => {
    const layout = waterLayout({ includeProject: false, sources: ["well", "well"] });
    const inputRule = layout.sites.find((site) => site.id === "garden-plot")!
      .rule as VillageProduceRule;
    const normalized = normalizeVillageLayout(layout);
    const rule = normalized.sites.find((site) => site.id === "garden-plot")!
      .rule as VillageProduceRule;
    expect(rule.water).toEqual({
      sourceNodeIds: ["well"],
      irrigated: false,
    });
    (inputRule.water!.sourceNodeIds as string[]).push("mutated");
    expect(rule.water?.sourceNodeIds).toEqual(["well"]);

    const invalid = waterLayout({
      includeProject: false,
      sources: ["missing-well"],
    });
    expect(() => normalizeVillageLayout(invalid)).toThrow(/unknown node missing-well/);

    const omitted = waterLayout({ includeProject: false });
    const plainSite = omitted.sites.find((site) => site.id === "garden-plot")!;
    const plainNormalized = normalizeVillageLayout({
      ...omitted,
      sites: omitted.sites.map((site) =>
        site.id === "garden-plot"
          ? {
              ...site,
              rule: createProduceRule({
                workSeconds: 0.2,
                outputs: { food: 1 },
              }),
            }
          : site
      ),
    });
    expect(
      (plainNormalized.sites.find((site) => site.id === "garden-plot")!
        .rule as VillageProduceRule).water
    ).toBeUndefined();
    expect(plainSite).toBeDefined();
  });

  it("executes an actual source trip with task-local load, watering and causal events", () => {
    const layout = waterLayout({ includeProject: false });
    const run = () => {
      const harness = createWaterHarness(layout);
      let sawToWater = false;
      let sawReturningLoad: { source: string | null; load: number; carried: Record<string, number> } | null = null;
      let watered: ReturnType<typeof observeVillageSim> | null = null;
      for (let step = 0; step < 400; step += 1) {
        harness.step();
        const observation = observeVillageSim(harness.getState());
        const resident = observation.residents[0]!;
        if (resident.task.kind === "work" && resident.task.phase === "to_water") {
          sawToWater = true;
          expect(resident.task.waterLoad).toBe(0);
        }
        if (
          resident.task.kind === "work" &&
          resident.task.phase === "to_site" &&
          (resident.task.waterLoad ?? 0) > 0
        ) {
          sawReturningLoad = {
            source: resident.task.waterSourceNodeId ?? null,
            load: resident.task.waterLoad ?? 0,
            carried: resident.carried,
          };
        }
        if (observation.events.some((event) => event.kind === "garden_watered")) {
          watered = observation;
          break;
        }
      }
      return { harness, sawToWater, sawReturningLoad, watered };
    };

    const first = run();
    const observation = observeVillageSim(first.harness.getState());
    const events = first.harness.getEvents();
    expect(first.sawToWater).toBe(true);
    expect(first.sawReturningLoad).toMatchObject({
      source: "well",
      load: 1,
      carried: {},
    });
    expect(first.watered).not.toBeNull();

    const collected = events.find((event) => event.kind === "water_collected")!;
    expect(collected).toMatchObject({
      actorId: "r1",
      siteId: "garden-plot",
      nodeId: "well",
      sourceNodeId: "well",
      cargo: { water: 1 },
    });
    expect(collected.causeId).toMatch(/^evt:/);
    const wateredEvent = events.find((event) => event.kind === "garden_watered")!;
    expect(wateredEvent).toMatchObject({
      actorId: "r1",
      siteId: "garden-plot",
      nodeId: "garden",
      sourceNodeId: "well",
      cargo: { water: 1 },
    });
    expect(wateredEvent.causeId).toMatch(/^evt:/);
    expect(
      events.some(
        (event) =>
          event.kind === "travel_started" &&
          event.actorId === "r1" &&
          event.nodeId === "well"
      )
    ).toBe(true);
    expect(
      events.some(
        (event) =>
          event.kind === "travel_started" &&
          event.actorId === "r1" &&
          event.nodeId === "garden" &&
          event.causeId === collected.id
      )
    ).toBe(true);
    expect(
      events.some(
        (event) =>
          event.kind === "work_started" &&
          event.actorId === "r1" &&
          event.siteId === "garden-plot" &&
          event.causeId === wateredEvent.id
      )
    ).toBe(true);
    expect(observation.ledger.withdrawn).toEqual({});
    expect(observation.totals.stored.water).toBeUndefined();
    expect(observation.totals.carried.water).toBeUndefined();
    assertCausalEvents(first.harness.observe());
    checkCargoConservation(first.harness.observe());

    const replay = run();
    expect(JSON.parse(JSON.stringify(observeVillageSim(replay.harness.getState())))).toEqual(
      JSON.parse(JSON.stringify(observation))
    );
  });

  it("removes watering trips when irrigation is applied and restores them when it is lost", () => {
    const layout = waterLayout();
    const harness = createWaterHarness(
      layout,
      [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
        { id: "r2", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      { targetStock: { food: 100 } }
    );
    let sawWaterEvidence = false;
    for (let step = 0; step < 1200; step += 1) {
      harness.step();
      const current = observeVillageSim(harness.getState());
      if (current.community.evidence.some((entry) => entry.needKind === "water")) {
        sawWaterEvidence = true;
      }
      if (current.pendingCompletions.length > 0) break;
    }
    expect(sawWaterEvidence).toBe(true);
    const sawCompletion =
      observeVillageSim(harness.getState()).pendingCompletions.length > 0;
    expect(sawCompletion).toBe(true);
    const completion = observeVillageSim(harness.getState()).pendingCompletions[0]!;
    expect(completion).toMatchObject({
      kind: "place_change",
      changeId: "build-irrigation-project",
      siteId: "irrigation-project",
    });
    const eventsBeforeAck = harness.getEvents();
    expect(eventsBeforeAck.filter((event) => event.kind === "water_collected").length).toBeGreaterThan(0);
    expect(eventsBeforeAck.filter((event) => event.kind === "garden_watered").length).toBeGreaterThan(0);
    const irrigatedLayout = waterLayout({ irrigated: true });
    harness.applyCommand({
      type: "apply_environment",
      delta: environmentDeltaForLayout(harness.getState(), irrigatedLayout, {
        causeId: completion.id,
        appliedCompletionIds: [completion.id],
      }),
    });
    const afterAck = observeVillageSim(harness.getState());
    expect(afterAck.pendingCompletions).toEqual([]);
    expect(
      afterAck.community.evidence.some((entry) => entry.needKind === "water")
    ).toBe(false);
    const waterEventsAtAck = harness
      .getEvents()
      .filter((event) => event.kind === "water_collected" || event.kind === "garden_watered")
      .length;
    const workEventsAtAck = harness
      .getEvents()
      .filter((event) => event.kind === "work_completed").length;
    for (let step = 0; step < 250; step += 1) harness.step();
    const whileIrrigated = harness.getEvents();
    expect(
      whileIrrigated.filter(
        (event) => event.kind === "water_collected" || event.kind === "garden_watered"
      ).length
    ).toBe(waterEventsAtAck);
    expect(
      whileIrrigated.filter((event) => event.kind === "work_completed").length
    ).toBeGreaterThan(workEventsAtAck);
    const projectWhileIrrigated = observeVillageSim(harness.getState()).projects.find(
      (entry) => entry.siteId === "irrigation-project"
    )!;
    expect(projectWhileIrrigated.needs[0]).toMatchObject({
      kind: "water",
      satisfied: false,
    });

    const waterCollectedWhileIrrigated = whileIrrigated.filter(
      (event) => event.kind === "water_collected"
    ).length;
    const wateredWhileIrrigated = whileIrrigated.filter(
      (event) => event.kind === "garden_watered"
    ).length;
    harness.applyCommand({
      type: "apply_environment",
      delta: environmentDeltaForLayout(
        harness.getState(),
        waterLayout({ irrigated: false }),
        { commandId: "cut-channel" }
      ),
    });
    const restored = runUntil(
      harness,
      (events) =>
        events.filter((event) => event.kind === "water_collected").length >
          waterCollectedWhileIrrigated &&
        events.filter((event) => event.kind === "garden_watered").length >
          wateredWhileIrrigated,
      300
    );
    expect(restored).toBe(true);
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("records watering evidence from real journeys and delivery beneficiaries, then resets it when burden goes away", () => {
    const layout = waterLayout();
    const harness = createWaterHarness(layout, [
      { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      { id: "r2", nodeId: "home", homeNodeId: "home", capacity: 1 },
    ]);
    const proposed = runUntil(
      harness,
      (_events, observation) =>
        observation.projects.some(
          (project) =>
            project.siteId === "irrigation-project" && project.phase === "proposed"
        ),
      1000
    );
    expect(proposed).toBe(true);
    const observation = observeVillageSim(harness.getState());
    const waterEvidence = observation.community.evidence.filter(
      (entry) => entry.needKind === "water"
    );
    expect(waterEvidence.length).toBeGreaterThanOrEqual(2);
    expect(new Set(waterEvidence.map((entry) => entry.residentId)).size).toBeGreaterThanOrEqual(2);
    expect(
      observation.projects.find((project) => project.siteId === "irrigation-project")!
        .needs[0]
    ).toMatchObject({
      kind: "water",
      subjectSiteId: "garden-plot",
      satisfied: true,
    });
    const proposedEvent = harness.getEvents().find((event) => event.kind === "project_proposed")!;
    const wateredEvent = harness
      .getEvents()
      .find((event) => event.kind === "garden_watered")!;
    expect(waterEvidence.every((entry) => entry.causeEventId !== null)).toBe(true);
    expect(waterEvidence.some((entry) => entry.causeEventId === wateredEvent.id)).toBe(true);
    expect(proposedEvent.actorId).toBeTruthy();

    harness.applyCommand({
      type: "apply_environment",
      delta: environmentDeltaForLayout(harness.getState(), waterLayout({ irrigated: true }), {
        commandId: "apply-irrigation",
      }),
    });
    const after = observeVillageSim(harness.getState());
    expect(after.community.evidence.some((entry) => entry.needKind === "water")).toBe(false);
    const project = after.projects.find((entry) => entry.siteId === "irrigation-project")!;
    expect(project.needs[0]).toMatchObject({
      kind: "water",
      satisfied: false,
    });
    for (let step = 0; step < 100; step += 1) harness.step();
    expect(
      observeVillageSim(harness.getState()).community.evidence.some(
        (entry) => entry.needKind === "water"
      )
    ).toBe(false);
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("does not invent water projects without actual burden or reachable water", () => {
    const irrigated = createWaterHarness(waterLayout({ irrigated: true }));
    for (let step = 0; step < 200; step += 1) irrigated.step();
    const irrigatedObservation = observeVillageSim(irrigated.getState());
    expect(
      irrigated
        .getEvents()
        .some(
          (event) =>
            event.kind === "water_collected" || event.kind === "garden_watered"
        )
    ).toBe(false);
    expect(
      irrigatedObservation.community.evidence.some(
        (entry) => entry.needKind === "water"
      )
    ).toBe(false);
    expect(
      irrigated.getEvents().some((event) => event.kind === "project_proposed")
    ).toBe(false);

    const blocked = createWaterHarness(waterLayout({ breakWellEdge: true }));
    for (let step = 0; step < 200; step += 1) blocked.step();
    const blockedObservation = observeVillageSim(blocked.getState());
    expect(
      blocked
        .getEvents()
        .some(
          (event) =>
            event.kind === "water_collected" || event.kind === "garden_watered"
        )
    ).toBe(false);
    expect(
      blockedObservation.community.evidence.some(
        (entry) => entry.needKind === "water"
      )
    ).toBe(false);
    expect(blocked.getEvents().some((event) => event.kind === "project_proposed")).toBe(false);
    expect(blockedObservation.residents[0]!.task).toMatchObject({
      kind: "idle",
      reason: "no_reachable_water",
    });
    checkCargoConservation(blocked.observe());
  });

  it("cancels a return leg cleanly on route loss and recovers when the route returns", () => {
    const layout = waterLayout({ includeProject: false });
    const harness = createWaterHarness(layout);
    const collected = runUntil(
      harness,
      (events) => events.some((event) => event.kind === "water_collected"),
      100
    );
    expect(collected).toBe(true);
    const returning = observeVillageSim(harness.getState()).residents[0]!;
    expect(returning.task).toMatchObject({
      kind: "work",
      phase: "to_site",
      waterLoad: 1,
      waterSourceNodeId: "well",
    });
    expect(returning.carried).toEqual({});

    harness.applyCommand({
      type: "apply_environment",
      delta: environmentDeltaForLayout(
        harness.getState(),
        waterLayout({ includeProject: false, breakWellEdge: true }),
        { commandId: "cut-water-access" }
      ),
    });
    const afterCut = observeVillageSim(harness.getState());
    const residentAfterCut = afterCut.residents[0]!;
    expect(residentAfterCut.task.kind).toBe("idle");
    expect(
      harness
        .getEvents()
        .some(
          (event) =>
            event.kind === "task_canceled" &&
            event.actorId === "r1" &&
            event.summary.includes("route_lost")
        )
    ).toBe(true);
    expect(
      harness.getEvents().some((event) => event.kind === "garden_watered")
    ).toBe(false);
    expect(afterCut.ledger.withdrawn).toEqual({});
    expect(afterCut.totals.carried).toEqual({});
    checkCargoConservation(harness.observe());

    harness.applyCommand({
      type: "apply_environment",
      delta: environmentDeltaForLayout(harness.getState(), layout, {
        commandId: "restore-water-access",
      }),
    });
    const recovered = runUntil(
      harness,
      (events) => events.some((event) => event.kind === "garden_watered"),
      300
    );
    expect(recovered).toBe(true);
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("includes the watering round trip in production choice so hydrated or closer-to-water gardens win", () => {
    const layoutFor = (irrigatedA: boolean): VillageLayout => ({
      graph: {
        nodes: nodeList([
          "home",
          "site-a",
          "site-b",
          "a1",
          "a2",
          "a3",
          "well-a",
          "well-b",
          "store",
        ]),
        edges: [
          pathEdge("home-a", "home", "site-a"),
          pathEdge("home-h1", "home", "a1"),
          pathEdge("a1-b", "a1", "site-b"),
          pathEdge("a-site-a1", "site-a", "a2"),
          pathEdge("a2-a3", "a2", "a3"),
          pathEdge("a3-well-a", "a3", "well-a"),
          pathEdge("b-well-b", "site-b", "well-b"),
          pathEdge("home-store", "home", "store"),
        ],
      },
      sites: [
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["store"],
          rule: createStoreRule(),
        },
        {
          id: "garden-a",
          kind: "garden",
          nodeIds: ["site-a"],
          rule: waterGardenRule({
            irrigated: irrigatedA,
            sources: ["well-a"],
          }),
        },
        {
          id: "garden-b",
          kind: "garden",
          nodeIds: ["site-b"],
          rule: waterGardenRule({
            irrigated: false,
            sources: ["well-b"],
          }),
        },
      ],
    });

    const nearWater = createWaterHarness(layoutFor(false), undefined, {
      targetStock: { food: 1 },
    });
    for (let step = 0; step < 20; step += 1) nearWater.step();
    const nearWaterAssignment = nearWater
      .getEvents()
      .find(
        (event) =>
          event.kind === "task_assigned" &&
          event.actorId === "r1" &&
          event.siteId?.startsWith("garden-")
      )!;
    expect(nearWaterAssignment.siteId).toBe("garden-b");

    const hydrated = createWaterHarness(layoutFor(true), undefined, {
      targetStock: { food: 1 },
    });
    for (let step = 0; step < 20; step += 1) hydrated.step();
    const hydratedAssignment = hydrated
      .getEvents()
      .find(
        (event) =>
          event.kind === "task_assigned" &&
          event.actorId === "r1" &&
          event.siteId?.startsWith("garden-")
      )!;
    expect(hydratedAssignment.siteId).toBe("garden-a");
    expect(
      hydrated
        .getEvents()
        .some((event) => event.kind === "water_collected" && event.siteId === "garden-a")
    ).toBe(false);
  });

  it("chooses deterministically between competing water community proposals", () => {
    const layout = waterLayout({ projectIds: ["b-channel", "a-channel"] });
    const harness = createWaterHarness(layout, [
      { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      { id: "r2", nodeId: "home", homeNodeId: "home", capacity: 1 },
    ]);
    const selected = runUntil(
      harness,
      (events) => events.some((event) => event.kind === "project_selected"),
      1200
    );
    expect(selected).toBe(true);
    const events = harness.getEvents();
    const selectedEvents = events.filter((event) => event.kind === "project_selected");
    expect(selectedEvents).toHaveLength(1);
    expect(selectedEvents[0]!.siteId).toBe("a-channel");
    const canceled = events.find(
      (event) =>
        event.kind === "project_canceled" && event.siteId === "b-channel"
    );
    expect(canceled).toBeDefined();
    expect(canceled!.summary).toContain("competing_project_selected");
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });
});
