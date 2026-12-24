import { describe, expect, it } from "vitest";
import {
  createHomeRule,
  createProduceRule,
  createProjectRule,
  createVillageHarness,
  createVillageSimState,
  createStoreRule,
  normalizeVillageLayout,
  observeVillageSim,
  type VillageLayout,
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

// ---------------------------------------------------------------------------
// Haul fixtures
// ---------------------------------------------------------------------------

function haulLayout(options: {
  readonly projectIds?: readonly string[];
  readonly threshold?: number;
} = {}): VillageLayout {
  const projectIds = options.projectIds ?? ["depot-project"];
  return {
    graph: {
      nodes: nodeList(["home", "garden", "depot", "market"]),
      edges: [
        pathEdge("home-garden", "home", "garden"),
        pathEdge("garden-depot", "garden", "depot"),
        pathEdge("depot-market", "depot", "market"),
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
        rule: createProduceRule({
          workSeconds: 0.2,
          inputs: {},
          outputs: { food: 1 },
        }),
      },
      ...projectIds.map((id) => ({
        id,
        kind: "community-depot",
        nodeIds: ["depot"],
        rule: createProjectRule({
          workSeconds: 0.2,
          inputs: {},
          completion: { kind: "place_change", changeId: `build-${id}` },
          community: {
            kind: "haul" as const,
            siteId: "garden-plot",
            minimumSecondsSaved: options.threshold ?? 0.05,
          },
        }),
      })),
    ],
  };
}

function haulLayoutResolved(layout: VillageLayout, completionId: string): VillageLayout {
  return {
    graph: layout.graph,
    sites: [
      ...layout.sites.filter(
        (site) => site.kind !== "community-depot"
      ),
      // Built local depot becomes a real store after the authoritative ack.
      {
        id: "local-depot-store",
        kind: "storehouse",
        nodeIds: ["depot"],
        rule: createStoreRule(),
      },
    ],
  };
}

function createHaulHarness(layout: VillageLayout) {
  return createVillageHarness({
    seed: 42,
    layout,
    residents: [
      { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      { id: "r2", nodeId: "home", homeNodeId: "home", capacity: 1 },
    ],
    storeCargo: { food: 0, materials: 0 },
    config: baseConfig({
      edgeTravelSeconds: 0.1,
      targetStock: { food: 4 },
      communityEvaluationSeconds: 0.1,
      communityEvidenceTtlSeconds: 30,
      communityCancelCooldownSeconds: 1,
    }),
  });
}

describe("village community projects: graph and rule contract", () => {
  it("validates place_change, community needs, home rules and unique change ids", () => {
    const base = haulLayout({ projectIds: [] });
    expect(() =>
      createProjectRule({
        edgeId: "home-garden",
        completion: { kind: "place_change", changeId: "x" },
      })
    ).toThrow(/does not use edgeId/);
    expect(() =>
      createProjectRule({
        edgeId: "home-garden",
        workSeconds: 1,
        inputs: {},
        completion: { kind: "open_edge", edgeId: "home-garden" },
        community: { kind: "housing" },
      })
    ).toThrow(/place_change/);
    expect(() =>
      normalizeVillageLayout({
        ...base,
        sites: [
          ...base.sites,
          {
            id: "home-site",
            kind: "home",
            nodeIds: ["home"],
            rule: createHomeRule(0),
          },
        ],
      })
    ).toThrow(/home capacity must be positive/);
    expect(() =>
      normalizeVillageLayout({
        ...base,
        sites: [
          ...base.sites,
          {
            id: "bad-housing",
            kind: "community",
            nodeIds: ["depot"],
            rule: createProjectRule({
              workSeconds: 1,
              inputs: {},
              completion: { kind: "open_edge", edgeId: "home-garden" },
              community: { kind: "housing" },
            }),
          },
        ],
      })
    ).toThrow(/place_change/);
    expect(() =>
      normalizeVillageLayout({
        ...base,
        sites: [
          ...base.sites,
          {
            id: "orphan-community",
            kind: "community",
            nodeIds: ["depot"],
            rule: createProjectRule({
              workSeconds: 1,
              inputs: {},
              completion: { kind: "place_change", changeId: "orphan" },
              community: { kind: "haul", siteId: "missing", minimumSecondsSaved: 1 },
            }),
          },
        ],
      })
    ).toThrow(/unknown subject site/);
    expect(() =>
      normalizeVillageLayout({
        ...base,
        sites: [
          ...base.sites,
          {
            id: "self-community",
            kind: "community",
            nodeIds: ["depot"],
            rule: createProjectRule({
              workSeconds: 1,
              inputs: {},
              completion: { kind: "place_change", changeId: "self" },
              community: { kind: "retire", siteId: "self-community" },
            }),
          },
        ],
      })
    ).toThrow(/must not be the project itself/);
    expect(() =>
      normalizeVillageLayout({
        ...base,
        sites: [
          ...base.sites,
          {
            id: "dup-a",
            kind: "community",
            nodeIds: ["depot"],
            rule: createProjectRule({
              workSeconds: 1,
              inputs: {},
              completion: { kind: "place_change", changeId: "same-change" },
            }),
          },
          {
            id: "dup-b",
            kind: "community",
            nodeIds: ["depot"],
            rule: createProjectRule({
              workSeconds: 1,
              inputs: {},
              completion: { kind: "place_change", changeId: "same-change" },
            }),
          },
        ],
      })
    ).toThrow(/change same-change already completed/);
  });
});

describe("village community projects: lifecycles", () => {
  it("proposes, supports, selects and completes a haul project from two residents' real delivery trips", () => {
    const layout = haulLayout();
    const harness = createHaulHarness(layout);
    let sawHaulEvidence = false;
    let observedNeeds: ReturnType<typeof observeVillageSim>["projects"][number]["needs"] | null = null;
    let observedSupporters: number | null = null;
    for (let step = 0; step < 1200; step += 1) {
      harness.step();
      const current = observeVillageSim(harness.getState());
      if (
        !sawHaulEvidence &&
        current.community.evidence.some(
          (entry) =>
            entry.needKind === "haul" &&
            entry.subjectSiteId === "garden-plot" &&
            entry.projectSiteId === "depot-project"
        )
      ) {
        sawHaulEvidence = true;
      }
      const project = current.projects.find(
        (entry) => entry.siteId === "depot-project"
      );
      if (project?.selected && project.needs[0]?.satisfied) {
        observedNeeds = project.needs;
        observedSupporters = project.supporters.length;
      }
      if (current.pendingCompletions.length > 0) {
        break;
      }
    }
    const observation = observeVillageSim(harness.getState());
    const events = harness.getEvents();
    const completion = observation.pendingCompletions[0]!;
    expect(completion).toMatchObject({
      kind: "place_change",
      changeId: "build-depot-project",
      siteId: "depot-project",
    });
    expect("edgeId" in completion).toBe(false);

    const proposed = events.find((event) => event.kind === "project_proposed")!;
    const supported = events.find((event) => event.kind === "project_supported")!;
    const selected = events.find((event) => event.kind === "project_selected")!;
    expect(proposed).toBeDefined();
    expect(supported).toBeDefined();
    expect(selected).toBeDefined();
    expect(proposed.actorId).toBeTruthy();
    expect(supported.actorId).toBeTruthy();
    expect(supported.actorId).not.toBe(proposed.actorId);
    expect(selected.actorId).toBe(proposed.actorId);
    expect(proposed.causeId).toMatch(/^evt:/);
    expect(selected.causeId).toBe(supported.id);
    expect(selected.summary).toContain("haul");
    expect(
      events.filter((event) => event.kind === "project_selected")
    ).toHaveLength(1);
    expect(
      events.some((event) => event.kind === "project_canceled")
    ).toBe(false);
    expect(sawHaulEvidence).toBe(true);
    expect(observedNeeds).not.toBeNull();
    expect(observedNeeds![0]).toMatchObject({
      kind: "haul",
      subjectSiteId: "garden-plot",
      satisfied: true,
      reason: "ok",
    });
    expect(observedNeeds![0]!.contributors.map((entry) => entry.residentId)).toEqual([
      "r1",
      "r2",
    ]);
    expect(observedSupporters).toBeGreaterThanOrEqual(2);

    const ackLayout = haulLayoutResolved(layout, completion.id);
    harness.applyCommand({
      type: "apply_environment",
      delta: environmentDeltaForLayout(harness.getState(), ackLayout, {
        causeId: completion.id,
        appliedCompletionIds: [completion.id],
      }),
    });
    const afterAck = observeVillageSim(harness.getState());
    expect(afterAck.pendingCompletions).toEqual([]);
    expect(
      afterAck.sites.some((site) => site.id === "local-depot-store")
    ).toBe(true);
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("preserves productive origin through a coordination handoff delivery", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: nodeList(["garden", "helper-home", "w1", "w2", "w3", "w4", "market"]),
        edges: [
          pathEdge("garden-w1", "garden", "w1"),
          pathEdge("w1-w2", "w1", "w2"),
          pathEdge("w2-w3", "w2", "w3"),
          pathEdge("w3-w4", "w3", "w4"),
          pathEdge("w4-market", "w4", "market"),
          pathEdge("helper-garden", "helper-home", "garden"),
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
          rule: createProduceRule({
            workSeconds: 0.2,
            inputs: {},
            outputs: { food: 1 },
          }),
        },
        {
          id: "depot-project",
          kind: "community-depot",
          nodeIds: ["garden"],
          rule: createProjectRule({
            workSeconds: 0.2,
            inputs: {},
            completion: { kind: "place_change", changeId: "build-depot" },
            community: {
              kind: "haul",
              siteId: "garden-plot",
              minimumSecondsSaved: 0.05,
            },
          }),
        },
      ],
    };
    const harness = createVillageHarness({
      seed: 7,
      layout,
      residents: [
        { id: "producer", nodeId: "garden", homeNodeId: "garden", capacity: 1 },
        { id: "helper", nodeId: "helper-home", homeNodeId: "helper-home", capacity: 1 },
      ],
      storeCargo: { food: 0, materials: 0 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        handoffSeconds: 0.2,
        targetStock: { food: 2 },
        communityEvaluationSeconds: 0.1,
        communityEvidenceTtlSeconds: 30,
      }),
    });
    let sawHandoff = false;
    for (let step = 0; step < 600; step += 1) {
      harness.step();
      if (harness.getEvents().some((event) => event.kind === "handoff_completed")) {
        sawHandoff = true;
      }
      if (
        observeVillageSim(harness.getState()).community.evidence.some(
          (entry) => entry.residentId === "helper"
        )
      ) {
        break;
      }
    }
    expect(sawHandoff).toBe(true);
    const observation = observeVillageSim(harness.getState());
    const helperEvidence = observation.community.evidence.find(
      (entry) =>
        entry.residentId === "helper" &&
        entry.needKind === "haul" &&
        entry.subjectSiteId === "garden-plot" &&
        entry.projectSiteId === "depot-project"
    );
    expect(helperEvidence).toBeDefined();
    expect(helperEvidence!.amount).toBeGreaterThan(0.4);
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("dedupes competing supported proposals deterministically", () => {
    const layout = haulLayout({
      projectIds: ["b-depot-project", "a-depot-project"],
    });
    const harness = createHaulHarness(layout);
    for (let step = 0; step < 800; step += 1) {
      harness.step();
      const events = harness.getEvents();
      if (events.some((event) => event.kind === "project_selected")) {
        break;
      }
    }
    const events = harness.getEvents();
    const selected = events.filter((event) => event.kind === "project_selected");
    expect(selected).toHaveLength(1);
    expect(selected[0]!.siteId).toBe("a-depot-project");
    const canceled = events.find(
      (event) =>
        event.kind === "project_canceled" && event.siteId === "b-depot-project"
    );
    expect(canceled).toBeDefined();
    expect(canceled!.summary).toContain("competing_project_selected");
    const observation = observeVillageSim(harness.getState());
    expect(
      observation.projects.find((entry) => entry.siteId === "b-depot-project")
        ?.phase
    ).toBe("cancelled");
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("builds housing from sustained food adequacy and occupancy with two resident observations", () => {
    const housingBase = (homeCapacity: number): VillageLayout => ({
      graph: {
        nodes: nodeList(["home", "market", "project"]),
        edges: [
          pathEdge("home-market", "home", "market"),
          pathEdge("home-project", "home", "project"),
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
          rule: createHomeRule(homeCapacity),
        },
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
    });
    const create = (layout: VillageLayout, food: number) =>
      createVillageHarness({
        seed: 11,
        layout,
        residents: [
          { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
          { id: "r2", nodeId: "home", homeNodeId: "home", capacity: 1 },
        ],
        storeCargo: { food, materials: 50 },
        config: baseConfig({
          edgeTravelSeconds: 0.1,
          targetStock: { food: 0 },
          communityEvaluationSeconds: 0.1,
          communityEvidenceTtlSeconds: 10,
          communityHousingSustainSeconds: 0.2,
        }),
      });

    const starving = create(housingBase(1), 0);
    for (let step = 0; step < 200; step += 1) starving.step();
    const starvingObservation = observeVillageSim(starving.getState());
    expect(
      starvingObservation.community.evidence.some(
        (entry) => entry.needKind === "housing"
      )
    ).toBe(false);
    expect(
      starving
        .getEvents()
        .some((event) => event.kind === "project_proposed")
    ).toBe(false);

    const layout = housingBase(1);
    const harness = create(layout, 4);
    let sawProposed: ReturnType<typeof observeVillageSim> | null = null;
    for (let step = 0; step < 400; step += 1) {
      harness.step();
      const observation = observeVillageSim(harness.getState());
      if (!sawProposed) {
        const project = observation.projects.find(
          (entry) => entry.siteId === "housing-project"
        );
        if (project?.phase === "proposed") sawProposed = observation;
      }
      if (observation.pendingCompletions.length > 0) break;
    }
    expect(sawProposed).not.toBeNull();
    const proposedProject = sawProposed!.projects.find(
      (entry) => entry.siteId === "housing-project"
    )!;
    expect(proposedProject.phase).toBe("proposed");
    expect(proposedProject.proposerId).toBeTruthy();
    expect(proposedProject.needs[0]).toMatchObject({
      kind: "housing",
      subjectSiteId: null,
      satisfied: true,
    });
    expect(proposedProject.needs[0]!.contributors).toHaveLength(2);

    const beforeAck = observeVillageSim(harness.getState());
    const completion = beforeAck.pendingCompletions[0]!;
    expect(completion).toMatchObject({
      kind: "place_change",
      changeId: "add-home-room",
    });
    expect(
      beforeAck.residents.map((resident) => resident.homeNodeId)
    ).toEqual(["home", "home"]);
    const events = harness.getEvents();
    const proposed = events.find((event) => event.kind === "project_proposed")!;
    const supported = events.find((event) => event.kind === "project_supported")!;
    expect(proposed.actorId).not.toBe(supported.actorId);

    harness.applyCommand({
      type: "apply_environment",
      delta: environmentDeltaForLayout(harness.getState(), housingBase(2), {
        causeId: completion.id,
        appliedCompletionIds: [completion.id],
      }),
    });
    for (let step = 0; step < 150; step += 1) harness.step();
    const after = observeVillageSim(harness.getState());
    expect(after.residents.map((resident) => resident.homeNodeId)).toEqual([
      "home",
      "home",
    ]);
    expect(
      harness
        .getEvents()
        .filter(
          (event) =>
            event.kind === "project_selected" &&
            event.siteId === "housing-project"
        )
    ).toHaveLength(1);
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("cancels a community proposal when sustained need evidence disappears", () => {
    const layoutFor = (capacity: number): VillageLayout => ({
      graph: {
        nodes: nodeList(["home", "market"]),
        edges: [pathEdge("home-market", "home", "market")],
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
          rule: createHomeRule(capacity),
        },
        {
          id: "housing-project",
          kind: "community-home",
          nodeIds: ["home"],
          rule: createProjectRule({
            workSeconds: 1,
            inputs: {},
            completion: { kind: "place_change", changeId: "add-home-room" },
            community: { kind: "housing" },
          }),
        },
      ],
    });
    const harness = createVillageHarness({
      seed: 3,
      layout: layoutFor(1),
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
        { id: "r2", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      storeCargo: { food: 4 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        targetStock: { food: 0 },
        communityEvaluationSeconds: 0.1,
        communityEvidenceTtlSeconds: 10,
        communityCancelCooldownSeconds: 1,
        communityHousingSustainSeconds: 0.2,
      }),
    });
    for (let step = 0; step < 200; step += 1) {
      harness.step();
      const project = observeVillageSim(harness.getState()).projects.find(
        (entry) => entry.siteId === "housing-project"
      );
      if (project?.phase === "proposed") break;
    }
    const before = observeVillageSim(harness.getState());
    const proposedProject = before.projects.find(
      (entry) => entry.siteId === "housing-project"
    )!;
    expect(proposedProject.phase).toBe("proposed");

    harness.applyCommand({
      type: "apply_environment",
      delta: environmentDeltaForLayout(harness.getState(), layoutFor(5), {
        commandId: "expand-home",
      }),
    });
    for (let step = 0; step < 20; step += 1) harness.step();
    const after = observeVillageSim(harness.getState());
    const project = after.projects.find(
      (entry) => entry.siteId === "housing-project"
    )!;
    expect(project.phase).toBe("cancelled");
    expect(project.selected).toBe(false);
    const canceled = harness
      .getEvents()
      .find((event) => event.kind === "project_canceled");
    expect(canceled).toBeDefined();
    expect(canceled!.actorId).toBe(proposedProject.proposerId);
    expect(canceled!.causeId).toBe(proposedProject.proposalEventId);
    expect(canceled!.summary).toContain("housing_not_sustained");
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("records protection evidence only from actual service disruption on an exposed site", () => {
    const layoutFor = (
      exposed: boolean,
      connected: boolean
    ): VillageLayout => ({
      graph: {
        nodes: nodeList(["safe", "far"]),
        edges: [pathEdge("crossing", "safe", "far", connected)],
      },
      sites: [
        {
          id: "market-store",
          kind: "storehouse",
          nodeIds: ["far"],
          rule: createStoreRule(),
          ...(exposed ? { exposure: true } : { exposure: false }),
        },
        {
          id: "protection-project",
          kind: "community-protection",
          nodeIds: ["safe"],
          rule: createProjectRule({
            workSeconds: 0.2,
            inputs: {},
            completion: { kind: "place_change", changeId: "protect-market" },
            community: {
              kind: "protection",
              siteId: "market-store",
              minimumDisruptions: 2,
            },
          }),
        },
      ],
    });
    const create = (exposed: boolean) =>
      createVillageHarness({
        seed: 5,
        layout: layoutFor(exposed, true),
        residents: [
          {
            id: "r1",
            nodeId: "safe",
            homeNodeId: "safe",
            capacity: 1,
            carried: { food: 1 },
          },
          {
            id: "r2",
            nodeId: "safe",
            homeNodeId: "safe",
            capacity: 1,
            carried: { food: 1 },
          },
        ],
        storeCargo: { food: 0 },
        config: baseConfig({
          edgeTravelSeconds: 0.1,
          targetStock: { food: 0 },
          communityEvaluationSeconds: 0.1,
          communityEvidenceTtlSeconds: 10,
        }),
      });

    const notExposed = create(false);
    notExposed.step();
    notExposed.applyCommand({
      type: "apply_environment",
      delta: environmentDeltaForLayout(notExposed.getState(), layoutFor(false, false), {
        commandId: "cut-bridge",
      }),
    });
    for (let step = 0; step < 50; step += 1) notExposed.step();
    const notExposedObservation = observeVillageSim(notExposed.getState());
    expect(
      notExposedObservation.community.evidence.some(
        (entry) => entry.needKind === "protection"
      )
    ).toBe(false);
    expect(
      notExposed.getEvents().some((event) => event.kind === "project_proposed")
    ).toBe(false);

    const harness = create(true);
    harness.step();
    expect(
      observeVillageSim(harness.getState()).residents.every(
        (resident) => resident.task.kind === "deliver"
      )
    ).toBe(true);
    harness.applyCommand({
      type: "apply_environment",
      delta: environmentDeltaForLayout(harness.getState(), layoutFor(true, false), {
        commandId: "cut-bridge",
      }),
    });
    const observedProtectionResidents = observeVillageSim(harness.getState())
      .community.evidence.filter((entry) => entry.needKind === "protection")
      .map((entry) => entry.residentId);
    for (let step = 0; step < 400; step += 1) {
      harness.step();
      if (observeVillageSim(harness.getState()).pendingCompletions.length > 0) {
        break;
      }
    }
    const observation = observeVillageSim(harness.getState());
    const events = harness.getEvents();
    expect(observedProtectionResidents).toEqual(["r1", "r2"]);
    expect(
      events.some(
        (event) =>
          event.kind === "task_canceled" && event.summary.includes("route_lost")
      )
    ).toBe(true);
    const proposed = events.find((event) => event.kind === "project_proposed")!;
    const supported = events.find((event) => event.kind === "project_supported")!;
    expect(proposed).toBeDefined();
    expect(supported).toBeDefined();
    expect(proposed.actorId).not.toBe(supported.actorId);
    expect(observation.pendingCompletions[0]).toMatchObject({
      kind: "place_change",
      changeId: "protect-market",
    });
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("retires only an inactive surplus site without deleting resources or oscillating", () => {
    const layoutFor = (includeOldStore: boolean): VillageLayout => ({
      graph: {
        nodes: nodeList(["home", "old"]),
        edges: [pathEdge("home-old", "home", "old")],
      },
      sites: [
        {
          id: "main-store",
          kind: "storehouse",
          nodeIds: ["home"],
          rule: createStoreRule(),
        },
        ...(includeOldStore
          ? [
              {
                id: "old-store",
                kind: "storehouse",
                nodeIds: ["old"],
                rule: createStoreRule(),
              },
              {
                id: "retire-project",
                kind: "community-retire",
                nodeIds: ["home"],
                rule: createProjectRule({
                  workSeconds: 0.2,
                  inputs: {},
                  completion: {
                    kind: "place_change",
                    changeId: "remove-old-store",
                  },
                  community: { kind: "retire", siteId: "old-store" },
                }),
              },
            ]
          : []),
      ],
    });
    const create = (initialStores?: Record<string, Record<string, number>>) =>
      createVillageHarness({
        seed: 9,
        layout: layoutFor(true),
        residents: [
          { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
          { id: "r2", nodeId: "home", homeNodeId: "home", capacity: 1 },
        ],
        initialStores: initialStores ?? { "main-store": { food: 4 } },
        config: baseConfig({
          edgeTravelSeconds: 0.1,
          targetStock: { food: 0 },
          communityEvaluationSeconds: 0.1,
          communityEvidenceTtlSeconds: 10,
        }),
      });

    const stocked = create({
      "main-store": { food: 4 },
      "old-store": { food: 1 },
    });
    for (let step = 0; step < 400; step += 1) stocked.step();
    expect(
      stocked
        .getEvents()
        .some((event) => event.kind === "project_proposed")
    ).toBe(false);
    const stockedObservation = observeVillageSim(stocked.getState());
    expect(
      stockedObservation.community.evidence.some(
        (entry) =>
          entry.needKind === "retire" && entry.subjectSiteId === "old-store"
      )
    ).toBe(false);
    expect(
      stockedObservation.projects.find(
        (entry) => entry.siteId === "retire-project"
      )?.needs[0]
    ).toMatchObject({ satisfied: false });

    const harness = create();
    for (let step = 0; step < 900; step += 1) harness.step();
    expect(harness.getEvents().some((event) => event.kind === "project_proposed")).toBe(false);
    for (let step = 0; step < 300; step += 1) {
      harness.step();
      if (observeVillageSim(harness.getState()).pendingCompletions.length > 0) {
        break;
      }
    }
    const observation = observeVillageSim(harness.getState());
    const completion = observation.pendingCompletions[0]!;
    expect(completion).toMatchObject({
      kind: "place_change",
      changeId: "remove-old-store",
      siteId: "retire-project",
    });
    expect(observation.community.retiredSubjects).toContain("old-store");
    expect(
      harness
        .getEvents()
        .some(
          (event) =>
            event.kind === "project_proposed" &&
            event.siteId === "retire-project" &&
            event.actorId
        )
    ).toBe(true);
    const eventsBeforeAck = harness.getEvents().length;
    harness.applyCommand({
      type: "apply_environment",
      delta: environmentDeltaForLayout(harness.getState(), layoutFor(false), {
        causeId: completion.id,
        appliedCompletionIds: [completion.id],
      }),
    });
    const acked = observeVillageSim(harness.getState());
    expect(acked.pendingCompletions).toEqual([]);
    expect(acked.community.retiredSubjects).toContain("old-store");
    expect(acked.ledger.lost).toEqual({});
    expect(acked.totals.stored).toEqual({ food: 4 });
    expect(acked.residents.map((resident) => resident.homeNodeId)).toEqual([
      "home",
      "home",
    ]);
    for (let step = 0; step < 300; step += 1) harness.step();
    expect(harness.getEvents().length).toBeGreaterThan(eventsBeforeAck);
    expect(
      harness
        .getEvents()
        .filter(
          (event) =>
            event.kind === "project_selected" &&
            event.siteId === "retire-project"
        )
    ).toHaveLength(1);
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });

  it("uses housing lookahead 2 and allows two cottage crews only when overcrowded", () => {
    const layoutFor = (capacity: number): VillageLayout => ({
      graph: {
        nodes: nodeList(["home", "market", "a", "b", "c"]),
        edges: [
          pathEdge("home-market", "home", "market"),
          pathEdge("home-a", "home", "a"),
          pathEdge("home-b", "home", "b"),
          pathEdge("home-c", "home", "c"),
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
          rule: createHomeRule(capacity),
        },
        ...(["a", "b", "c"] as const).map((id) => ({
          id: `${id}-housing`,
          kind: "community-home",
          nodeIds: [id],
          rule: createProjectRule({
            workSeconds: 100,
            inputs: {},
            completion: { kind: "place_change" as const, changeId: `add-${id}` },
            community: { kind: "housing" as const },
          }),
        })),
      ],
    });
    const create = (capacity: number) =>
      createVillageHarness({
        seed: 17,
        layout: layoutFor(capacity),
        residents: [
          { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
          { id: "r2", nodeId: "home", homeNodeId: "home", capacity: 1 },
        ],
        storeCargo: { food: 6, materials: 50 },
        config: baseConfig({
          edgeTravelSeconds: 0.1,
          targetStock: { food: 0 },
          communityEvaluationSeconds: 0.1,
          communityEvidenceTtlSeconds: 10,
          communityHousingSustainSeconds: 0.2,
        }),
      });

    // With spare capacity, census + 2 >= 4 still triggers lookahead pressure,
    // but only one new cottage crew may be selected.
    const spare = create(4);
    for (let step = 0; step < 400; step += 1) spare.step();
    const spareSelected = observeVillageSim(spare.getState()).projects.filter(
      (entry) => entry.selected && entry.siteId.endsWith("-housing")
    );
    expect(spareSelected).toHaveLength(1);

    // Overcrowded census >= capacity allows two selected/pending cottage crews,
    // still capped at two.
    const crowded = create(2);
    for (let step = 0; step < 400; step += 1) crowded.step();
    const crowdedProjects = observeVillageSim(crowded.getState()).projects;
    const crowdedSelected = crowdedProjects.filter(
      (entry) => entry.selected && entry.siteId.endsWith("-housing")
    );
    expect(crowdedSelected).toHaveLength(2);
    expect(
      crowdedProjects.find((entry) => entry.siteId === "c-housing")?.selected
    ).toBe(false);
    expect(
      crowded
        .getEvents()
        .filter((event) => event.kind === "project_selected")
    ).toHaveLength(2);
  });

  it("uses census population for the food gap and its building cue", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: nodeList(["home", "farm", "market"]),
        edges: [
          pathEdge("home-farm", "home", "farm"),
          pathEdge("home-market", "home", "market"),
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
          id: "farm-plot",
          kind: "garden",
          nodeIds: ["farm"],
          rule: createProduceRule({
            workSeconds: 5,
            inputs: {},
            outputs: { food: 1 },
          }),
        },
        {
          id: "food-project",
          kind: "community-food",
          nodeIds: ["home"],
          rule: createProjectRule({
            workSeconds: 0.2,
            inputs: {},
            completion: { kind: "place_change", changeId: "expand-food" },
            community: { kind: "food" },
          }),
        },
      ],
    };
    const state = createVillageSimState({
      seed: 19,
      layout,
      populationGrowth: true,
      residents: [
        { id: "r1", nodeId: "farm", homeNodeId: "farm", capacity: 1 },
        { id: "r2", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      storeCargo: { food: 2, materials: 50 },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        targetStock: { food: 10 },
        communityEvaluationSeconds: 0.1,
        communityEvidenceTtlSeconds: 10,
        communityFoodSustainSeconds: 0.2,
      }),
    });
    state.population!.census = 4;
    const harness = createVillageHarness({ state });
    let sawGap = false;
    let sawFoodCue = false;
    for (let step = 0; step < 600; step += 1) {
      harness.step();
      const observation = observeVillageSim(harness.getState());
      if (observation.community.foodGapSustainedSeconds > 0) sawGap = true;
      if (
        observation.projects.find((entry) => entry.siteId === "food-project")
          ?.needs[0]?.satisfied
      ) {
        sawFoodCue = true;
        break;
      }
    }
    expect(sawGap).toBe(true);
    expect(sawFoodCue).toBe(true);
    const observation = observeVillageSim(harness.getState());
    expect(observation.community.foodGapSustainedSeconds).toBeGreaterThan(0);
  });

  it("builds food capacity only for a sustained per-capita gap with active producers and spare access", () => {
    const layoutFor = (includeProject: boolean): VillageLayout => ({
      graph: {
        nodes: nodeList(["home", "farm", "market"]),
        edges: [
          pathEdge("home-farm", "home", "farm"),
          pathEdge("home-market", "home", "market"),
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
          id: "farm-plot",
          kind: "garden",
          nodeIds: ["farm"],
          rule: createProduceRule({
            workSeconds: 5,
            inputs: {},
            outputs: { food: 1 },
          }),
        },
        ...(includeProject
          ? [
              {
                id: "food-project",
                kind: "community-food",
                nodeIds: ["home"],
                rule: createProjectRule({
                  workSeconds: 0.2,
                  inputs: {},
                  completion: {
                    kind: "place_change" as const,
                    changeId: "expand-food",
                  },
                  community: { kind: "food" as const },
                }),
              },
            ]
          : []),
      ],
    });
    const create = (food: number, includeProject = true) =>
      createVillageHarness({
        seed: 13,
        layout: layoutFor(includeProject),
        residents: [
          { id: "r1", nodeId: "farm", homeNodeId: "farm", capacity: 1 },
          { id: "r2", nodeId: "home", homeNodeId: "home", capacity: 1 },
        ],
        storeCargo: { food, materials: 50 },
        config: baseConfig({
          edgeTravelSeconds: 0.1,
          targetStock: { food: 10 },
          communityEvaluationSeconds: 0.1,
          communityEvidenceTtlSeconds: 10,
          communityFoodSustainSeconds: 0.2,
        }),
      });

    const adequate = create(4, false);
    for (let step = 0; step < 150; step += 1) adequate.step();
    expect(
      adequate
        .getEvents()
        .some((event) => event.kind === "project_proposed")
    ).toBe(false);

    const harness = create(0);
    let sawSustainedGap = false;
    let sawFoodNeeds: ReturnType<typeof observeVillageSim>["projects"][number]["needs"] | null = null;
    for (let step = 0; step < 500; step += 1) {
      harness.step();
      const observation = observeVillageSim(harness.getState());
      if (observation.community.foodGapSustainedSeconds > 0) {
        sawSustainedGap = true;
      }
      const project = observation.projects.find(
        (entry) => entry.siteId === "food-project"
      );
      if (project?.selected && project.needs[0]?.satisfied) {
        sawFoodNeeds = project.needs;
      }
      if (observation.pendingCompletions.length > 0) break;
    }
    expect(sawSustainedGap).toBe(true);
    expect(sawFoodNeeds).not.toBeNull();
    expect(sawFoodNeeds![0]).toMatchObject({
      kind: "food",
      subjectSiteId: null,
      satisfied: true,
      reason: "ok",
      threshold: 2,
    });
    expect(sawFoodNeeds![0]!.contributors.map((entry) => entry.residentId)).toEqual([
      "r1",
      "r2",
    ]);
    const observation = observeVillageSim(harness.getState());
    const completion = observation.pendingCompletions[0]!;
    expect(completion).toMatchObject({
      kind: "place_change",
      changeId: "expand-food",
      siteId: "food-project",
    });
    const events = harness.getEvents();
    const proposed = events.find((event) => event.kind === "project_proposed")!;
    const supported = events.find((event) => event.kind === "project_supported")!;
    expect(proposed.actorId).not.toBe(supported.actorId);
    expect(observation.residents.map((resident) => resident.homeNodeId)).toEqual([
      "farm",
      "home",
    ]);
    harness.applyCommand({
      type: "apply_environment",
      delta: environmentDeltaForLayout(harness.getState(), layoutFor(false), {
        causeId: completion.id,
        appliedCompletionIds: [completion.id],
      }),
    });
    expect(observeVillageSim(harness.getState()).pendingCompletions).toEqual([]);
    assertCausalEvents(harness.observe());
    checkCargoConservation(harness.observe());
  });
});

