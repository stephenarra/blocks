import { describe, expect, it } from "vitest";
import {
  createProduceRule,
  createVillageHarness,
  createStoreRule,
  observeVillageSim,
  runVillagePair,
  type VillageLayout,
} from "..";
import {
  assertCausalEvents,
  baseConfig,
  checkCargoConservation,
  environmentDeltaForLayout,
  findEventChain,
} from "./helpers";

const FAR_STORE_NODE = "store-node";
const NEAR_STORE_NODE = "p1";

/**
 * One producer site with a five-edge store path and a two-resident helper
 * branch off the site. Residents are ordered so a-worker takes the site first;
 * b-helper is one edge away and c-helper is two edges away.
 */
function coordinationLayout(options: {
  readonly storeNode: string;
  readonly helperEdge?: boolean;
}): VillageLayout {
  const nodes = ["site", "h1", "h2", "p1", "p2", "p3", "p4", "store-node"].map(
    (id) => ({ id })
  );
  const edges: VillageLayout["graph"]["edges"][number][] = [
    { id: "e:h1-h2", from: "h1", to: "h2", kind: "path", passable: true },
    { id: "e:site-p1", from: "site", to: "p1", kind: "path", passable: true },
    { id: "e:p1-p2", from: "p1", to: "p2", kind: "path", passable: true },
    { id: "e:p2-p3", from: "p2", to: "p3", kind: "path", passable: true },
    { id: "e:p3-p4", from: "p3", to: "p4", kind: "path", passable: true },
    { id: "e:p4-store", from: "p4", to: "store-node", kind: "path", passable: true },
  ];
  if (options.helperEdge !== false) {
    edges.push({
      id: "e:site-h1",
      from: "site",
      to: "h1",
      kind: "path",
      passable: true,
    });
  }
  return {
    graph: { nodes, edges },
    sites: [
      {
        id: "store",
        kind: "store",
        nodeIds: [options.storeNode],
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
}

const WORKER = {
  id: "a-worker",
  nodeId: "site",
  homeNodeId: "site",
  capacity: 1,
} as const;
const NEAR_HELPER = {
  id: "b-helper",
  nodeId: "h1",
  homeNodeId: "h1",
  capacity: 1,
} as const;
const FAR_HELPER = {
  id: "c-helper",
  nodeId: "h2",
  homeNodeId: "h2",
  capacity: 1,
} as const;

function coordinationConfig() {
  return baseConfig({
    edgeTravelSeconds: 0.1,
    handoffSeconds: 0.2,
    targetStock: { food: 10 },
  });
}

function runFor(
  layout: VillageLayout,
  residents: readonly (typeof WORKER | typeof NEAR_HELPER | typeof FAR_HELPER)[],
  ticks: number
) {
  const harness = createVillageHarness({
    seed: 42,
    layout,
    residents,
    storeCargo: { food: 0 },
    config: coordinationConfig(),
  });
  for (let step = 0; step < ticks; step += 1) harness.step();
  return harness;
}

describe("village emergent coordination handoff", () => {
  it("cooperates only when a reachable idle partner beats the solo store round trip", () => {
    const far = coordinationLayout({ storeNode: FAR_STORE_NODE });
    const solo = runFor(far, [WORKER], 100);
    const shared = runFor(far, [WORKER, NEAR_HELPER, FAR_HELPER], 100);
    const soloObservation = solo.observe();
    const sharedObservation = shared.observe();

    const offered = shared
      .getEvents()
      .find((event) => event.kind === "handoff_offered");
    expect(offered).toMatchObject({
      actorId: "a-worker",
      counterpartyId: "b-helper",
      siteId: "garden",
      nodeId: "site",
      cargo: { food: 1 },
    });
    const completed = shared
      .getEvents()
      .find((event) => event.kind === "handoff_completed");
    expect(completed).toMatchObject({
      actorId: "b-helper",
      counterpartyId: "a-worker",
      siteId: "garden",
      nodeId: "site",
      cargo: { food: 1 },
    });
    expect(
      shared
        .getEvents()
        .filter((event) => event.kind === "handoff_offered").length
    ).toBeGreaterThanOrEqual(2);
    expect(
      shared
        .getEvents()
        .filter((event) => event.kind === "handoff_completed").length
    ).toBeGreaterThanOrEqual(1);
    expect(
      findEventChain(sharedObservation, completed!.id)
    ).toEqual(
      expect.arrayContaining([
        "handoff_completed",
        "handoff_started",
        "travel_arrived",
        "travel_started",
        "task_assigned",
        "handoff_offered",
        "work_completed",
        "work_started",
      ])
    );
    expect(sharedObservation.ledger.produced.food ?? 0).toBeGreaterThan(
      soloObservation.ledger.produced.food ?? 0
    );
    expect(sharedObservation.ledger.delivered.food ?? 0).toBeGreaterThanOrEqual(
      soloObservation.ledger.delivered.food ?? 0
    );
    expect(sharedObservation.totals.stored.food ?? 0).toBeGreaterThanOrEqual(
      soloObservation.totals.stored.food ?? 0
    );
    assertCausalEvents(sharedObservation);
    checkCargoConservation(sharedObservation);
  });

  it("transfers cargo once at the site and lets the producer resume while the partner delivers", () => {
    const far = coordinationLayout({ storeNode: FAR_STORE_NODE });
    const harness = createVillageHarness({
      seed: 42,
      layout: far,
      residents: [WORKER, NEAR_HELPER, FAR_HELPER],
      storeCargo: { food: 0 },
      config: coordinationConfig(),
    });

    let transferring: ReturnType<typeof observeVillageSim> | null = null;
    let completed: ReturnType<typeof observeVillageSim> | null = null;
    for (let step = 0; step < 100; step += 1) {
      harness.step();
      const observation = harness.observe();
      const helper = observation.residents.find(
        (resident) => resident.id === "b-helper"
      );
      const worker = observation.residents.find(
        (resident) => resident.id === "a-worker"
      );
      if (helper?.task.kind === "handoff" && helper.task.phase === "transferring") {
        transferring = observation;
        expect(helper.task).toMatchObject({
          fromResidentId: "a-worker",
          siteId: "garden",
          storeId: "store",
        });
        expect(worker?.task.kind).toBe("work");
        expect(worker?.task.kind === "work" && worker.task.phase).toBe(
          "awaiting_handoff"
        );
        expect(worker?.carried).toEqual({ food: 1 });
        expect(helper.carried).toEqual({});
        expect(helper.activity).toBe("waiting");
        expect(helper.occupancy).toMatchObject({
          purpose: "service",
          nodeId: "site",
          present: true,
        });
        expect(worker?.occupancy).toMatchObject({
          purpose: "work",
          nodeId: "site",
          present: true,
        });
        checkCargoConservation(observation);
      }
      if (
        observation.events.some(
          (event) => event.kind === "handoff_completed"
        )
      ) {
        completed = observation;
        break;
      }
    }
    expect(transferring).not.toBeNull();
    expect(completed).not.toBeNull();
    const completedHelper = completed!.residents.find(
      (resident) => resident.id === "b-helper"
    )!;
    const completedWorker = completed!.residents.find(
      (resident) => resident.id === "a-worker"
    )!;
    expect(completedHelper.carried).toEqual({ food: 1 });
    expect(completedWorker.carried).toEqual({});
    expect(completedHelper.task.kind).toBe("deliver");
    expect(completedWorker.task.kind).toBe("work");
    expect(completedWorker.task.kind === "work" && completedWorker.task.phase).toBe(
      "working"
    );
    const handoffCompleted = harness
      .getEvents()
      .filter((event) => event.kind === "handoff_completed");
    expect(handoffCompleted).toHaveLength(1);
    expect(
      harness
        .getEvents()
        .filter(
          (event) =>
            event.kind === "work_started" && event.actorId === "a-worker"
        ).length
    ).toBeGreaterThanOrEqual(2);
    expect(
      completedWorker.task.kind === "work" &&
        completedWorker.task.workEventId
    ).toBe(
      harness.getEvents().find(
        (event) =>
          event.kind === "work_started" &&
          event.actorId === "a-worker" &&
          event.causeId === handoffCompleted[0]!.id
      )?.id
    );
    assertCausalEvents(completed!);
    checkCargoConservation(completed!);
  });

  it("does not hand off when an idle helper is unreachable or the store is closer", () => {
    const unreachableLayout = coordinationLayout({
      storeNode: FAR_STORE_NODE,
      helperEdge: false,
    });
    const unreachable = runFor(
      unreachableLayout,
      [WORKER, NEAR_HELPER, FAR_HELPER],
      100
    );
    const unreachableObservation = unreachable.observe();
    expect(
      unreachable
        .getEvents()
        .some((event) => event.kind === "handoff_offered")
    ).toBe(false);
    expect(unreachableObservation.ledger.delivered.food ?? 0).toBeGreaterThan(
      0
    );
    assertCausalEvents(unreachableObservation);
    checkCargoConservation(unreachableObservation);

    const closeLayout = coordinationLayout({ storeNode: NEAR_STORE_NODE });
    const close = runFor(
      closeLayout,
      [WORKER, NEAR_HELPER, FAR_HELPER],
      100
    );
    const closeObservation = close.observe();
    expect(
      close.getEvents().some((event) => event.kind === "handoff_offered")
    ).toBe(false);
    expect(
      close.getEvents().some((event) => event.kind === "handoff_completed")
    ).toBe(false);
    expect(closeObservation.ledger.delivered.food ?? 0).toBeGreaterThan(0);
    expect(closeObservation.ledger.produced.food ?? 0).toBeGreaterThan(0);
    assertCausalEvents(closeObservation);
    checkCargoConservation(closeObservation);
  });

  it("switches to the next available partner when the nearer helper is already delivering", () => {
    const far = coordinationLayout({ storeNode: FAR_STORE_NODE });
    const shared = runFor(far, [WORKER, NEAR_HELPER, FAR_HELPER], 120);
    const offers = shared
      .getEvents()
      .filter((event) => event.kind === "handoff_offered");
    expect(offers[0]).toMatchObject({
      actorId: "a-worker",
      counterpartyId: "b-helper",
    });
    expect(offers[1]).toMatchObject({
      actorId: "a-worker",
      counterpartyId: "c-helper",
    });
    const observation = shared.observe();
    const nearHelperAssigned = shared
      .getEvents()
      .filter(
        (event) =>
          event.kind === "task_assigned" && event.actorId === "b-helper"
      );
    expect(nearHelperAssigned.some((event) => event.siteId === "store")).toBe(
      true
    );
    expect(
      shared
        .getEvents()
        .filter((event) => event.kind === "handoff_completed").length
    ).toBeGreaterThanOrEqual(2);
    assertCausalEvents(observation);
    checkCargoConservation(observation);
  });

  it("cancels an in-flight handoff when the helper route is cut, keeps cargo with the producer, and resumes solo work", () => {
    const far = coordinationLayout({ storeNode: FAR_STORE_NODE });
    const cut = coordinationLayout({
      storeNode: FAR_STORE_NODE,
      helperEdge: false,
    });
    const harness = createVillageHarness({
      seed: 42,
      layout: far,
      residents: [WORKER, NEAR_HELPER, FAR_HELPER],
      storeCargo: { food: 0 },
      config: coordinationConfig(),
    });

    let cutApplied = false;
    for (let step = 0; step < 20; step += 1) {
      harness.step();
      const offered = harness
        .getEvents()
        .some((event) => event.kind === "handoff_offered");
      const completed = harness
        .getEvents()
        .some((event) => event.kind === "handoff_completed");
      if (offered && !completed) {
        const state = harness.getState();
        harness.applyCommand({
          type: "apply_environment",
          delta: environmentDeltaForLayout(state, cut, {
            commandId: "cut-helper-route",
          }),
        });
        cutApplied = true;
        break;
      }
    }
    expect(cutApplied).toBe(true);
    const afterCut = harness.observe();
    expect(
      afterCut.events.some(
        (event) => event.kind === "route_invalidated" && event.actorId === "b-helper"
      )
    ).toBe(true);
    const helperCancel = afterCut.events.find(
      (event) =>
        event.kind === "task_canceled" && event.actorId === "b-helper"
    );
    expect(helperCancel?.summary).toContain("route_lost");
    const workerCancel = afterCut.events.find(
      (event) => event.kind === "task_canceled" && event.actorId === "a-worker"
    );
    expect(workerCancel?.summary).toContain("handoff_canceled");
    expect(workerCancel?.causeId).toBe(helperCancel?.id);
    expect(
      afterCut.events.some((event) => event.kind === "handoff_completed")
    ).toBe(false);
    const workerAfterCut = afterCut.residents.find(
      (resident) => resident.id === "a-worker"
    )!;
    expect(workerAfterCut.carried).toEqual({ food: 1 });
    expect(workerAfterCut.task.kind).toBe("idle");
    checkCargoConservation(afterCut);

    for (let step = 0; step < 200; step += 1) harness.step();
    const finalObservation = harness.observe();
    expect(
      harness
        .getEvents()
        .some(
          (event) =>
            event.kind === "cargo_delivered" &&
            event.actorId === "a-worker" &&
            event.cargo.food === 1
        )
    ).toBe(true);
    expect(
      harness
        .getEvents()
        .some(
          (event) =>
            event.kind === "work_completed" &&
            event.actorId === "a-worker" &&
            event.tick > helperCancel!.tick
        )
    ).toBe(true);
    expect(
      harness
        .getEvents()
        .some((event) => event.kind === "handoff_completed")
    ).toBe(false);
    expect(finalObservation.totals.stored.food ?? 0).toBeGreaterThanOrEqual(1);
    expect(finalObservation.ledger.delivered.food ?? 0).toBeGreaterThanOrEqual(
      1
    );
    assertCausalEvents(finalObservation);
    checkCargoConservation(finalObservation);
  });

  it("keeps the same-seed paired harness deterministic when an edit cancels the handoff", () => {
    const far = coordinationLayout({ storeNode: FAR_STORE_NODE });
    const cut = coordinationLayout({
      storeNode: FAR_STORE_NODE,
      helperEdge: false,
    });
    const options = {
      seed: 42,
      environment: { revision: 0, layout: far, factors: {} },
      residents: [WORKER, NEAR_HELPER, FAR_HELPER],
      storeCargo: { food: 0 },
      config: coordinationConfig(),
      durationSeconds: 2,
      sampleSeconds: 0.5,
      windows: {
        early: { startSeconds: 0, endSeconds: 1 },
        late: { startSeconds: 1, endSeconds: 2 },
      },
      commands: [
        {
          atSeconds: 0.25,
          branch: "treatment" as const,
          label: "cut helper route",
          command: {
            type: "apply_environment" as const,
            delta: {
              baseRevision: 0,
              revision: 1,
              causeId: "cut-helper-route",
              commandId: "cut-helper-route",
              layout: cut,
            },
          },
        },
      ],
    };
    const first = runVillagePair(options);
    const second = runVillagePair(options);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));

    expect(first.branches.control.metrics.activity.handoffsOffered.value).toBeGreaterThanOrEqual(2);
    expect(first.branches.control.metrics.activity.handoffsCompleted.value).toBeGreaterThanOrEqual(1);
    expect(first.branches.treatment.metrics.activity.handoffsOffered.value).toBe(1);
    expect(first.branches.treatment.metrics.activity.handoffsCompleted.value).toBe(0);
    expect(first.branches.treatment.metrics.activity.taskCanceled.value).toBeGreaterThanOrEqual(2);
    expect(first.branches.treatment.metrics.activity.workCompleted.value).toBeGreaterThan(0);
    expect(first.branches.treatment.metrics.activity.cargoDelivered.value).toBeGreaterThan(0);
    expect(
      first.branches.treatment.events.some(
        (event) =>
          event.kind === "handoff_offered" &&
          event.time > 0.25
      )
    ).toBe(false);
    expect(
      first.branches.treatment.events.some(
        (event) =>
          event.kind === "cargo_delivered" &&
          event.actorId === "a-worker" &&
          event.time > 0.25
      )
    ).toBe(true);
    expect(first.metrics.macro.windows.late.treatment.work.total.value).not.toBeNull();
    expect(first.metrics.macro.windows.late.control.work.total.value).not.toBeNull();
    expect(first.metrics.subjectFraming.status).toBe("unavailable");
  });
});
