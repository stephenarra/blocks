import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createBridgePlacement,
  type BridgePlacement,
} from "../placements";
import {
  createVillageWorldFromState,
  type VillageWorldState,
} from "../world";
import {
  previewBridgeEndpoints,
  previewBridgePlacement,
  resolveVillageEnvironment,
  type VillagePlace,
} from "../environment";
import { compileVillagePlace } from "../place";
import { createVillageRuntime } from "../runtime";
import { resolveVillageScenePlan } from "../scenePlan";
import {
  parseVillageSave,
  serializeVillagePlaceSnapshot,
  VILLAGE_STORAGE_KEY,
} from "../save";
import { desktopFixtureState } from "./testFixtures";
import { deserializeVillageState, serializeVillageState } from "../storage";

function installFakeStorage(): Map<string, string> {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  vi.stubGlobal("window", { localStorage: storage });
  return store;
}

function step(
  runtime: ReturnType<typeof createVillageRuntime>,
  seconds: number
): void {
  const steps = Math.round(seconds / 0.02);
  for (let index = 0; index < steps; index += 1) runtime.advance(0.02);
}

interface CoreObservationShape {
  tick: number;
  pendingCompletions: Array<{ id: string; kind: string; siteId: string; edgeId: string }>;
  events: Array<{
    kind: string;
    actorId: string | null;
    siteId: string | null;
    edgeId: string | null;
  }>;
  graph: {
    nodes: string[];
    edges: Array<{
      id: string;
      from: string;
      to: string;
      kind: string;
      passable: boolean;
    }>;
  };
  sites: Array<{
    id: string;
    kind: string;
    nodeIds: string[];
    rule: { type: string; edgeId?: string; workSeconds?: number };
  }>;
  projects: Array<{
    siteId: string;
    rule: { type: string };
    completion: { kind: string; edgeId: string };
    demand: number;
    demandThreshold: number;
    selected: boolean;
    progressSeconds: number;
    workerId: string | null;
    completed: number;
  }>;
  residents: unknown;
  ledger: {
    initialStored: Record<string, number>;
    produced: Record<string, number>;
    delivered: Record<string, number>;
    consumed: Record<string, number>;
    withdrawn: Record<string, number>;
    lost: Record<string, number>;
  };
  totals: {
    stored: Record<string, number>;
    carried: Record<string, number>;
    committed: Record<string, number>;
    available: Record<string, number>;
  };
  stores: unknown;
}

function coreOf(
  runtime: ReturnType<typeof createVillageRuntime>
): CoreObservationShape {
  return runtime.getObservation().core as CoreObservationShape;
}

function bridgePlacements(
  state: VillageWorldState
): BridgePlacement[] {
  return (state.placements ?? []).filter(
    (placement): placement is BridgePlacement => placement.kind === "bridge"
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("village crossing project integration", () => {
  it("derives shared-validated unbuilt crossings with stable ids, closed edges, access points and no phantom placement", () => {
    const state = desktopFixtureState();
    const environment = resolveVillageEnvironment(state as VillagePlace);
    expect(environment.errors).toEqual([]);
    expect(environment.opportunities.length).toBeGreaterThan(0);

    const place = state as VillagePlace;
    const existingBridgeCells = new Set(
      bridgePlacements(state).flatMap((bridge) =>
        bridge.cells.map((cell) => `${cell.x},${cell.z}`)
      )
    );
    const opportunityCells = new Set(
      environment.opportunities.map(
        (opportunity) => `${opportunity.cell.x},${opportunity.cell.z}`
      )
    );
    // Every water cell accepted by the same geometric bridge validator is an
    // opportunity, and nothing rejected by that validator is offered.
    for (let z = 0; z < state.size; z += 1) {
      for (let x = 0; x < state.size; x += 1) {
        if (state.terrain[z]?.[x]?.kind !== "water") continue;
        const key = `${x},${z}`;
        if (existingBridgeCells.has(key)) continue;
        const endpoints = previewBridgeEndpoints(place, { x, z });
        const candidate = endpoints
          ? createBridgePlacement({
              cell: { x, z },
              endpoints,
              variant: "rope",
            })
          : null;
        const valid =
          candidate !== null &&
          previewBridgePlacement(place, candidate).errors.length === 0;
        expect(opportunityCells.has(key)).toBe(valid);
      }
    }

    // Stable ids and canonical shared geometry, independent of repeat calls.
    const repeated = resolveVillageEnvironment(state as VillagePlace);
    expect(repeated.fingerprint).toBe(environment.fingerprint);
    expect(
      repeated.opportunities.map((opportunity) => opportunity.siteId)
    ).toEqual(
      environment.opportunities.map((opportunity) => opportunity.siteId)
    );

    const scenePlan = resolveVillageScenePlan(state, environment);
    for (const opportunity of environment.opportunities) {
      expect(opportunity.placementId).toBe(
        `bridge:${opportunity.cell.x},${opportunity.cell.z}`
      );
      expect(opportunity.siteId).toBe(
        `project:${opportunity.placementId}`
      );
      expect(opportunity.edgeId).toBe(`edge:${opportunity.placementId}`);
      expect(opportunity.endpointNodeIds).toEqual(
        [...opportunity.endpointNodeIds].sort()
      );
      expect(opportunity.endpointNodeIds).toHaveLength(2);
      expect(opportunity.inputs).toMatchObject({ materials: 1 });
      expect(opportunity.workSeconds).toBeGreaterThan(0);

      const edge = environment.layout.graph.edges.find(
        (candidate) => candidate.id === opportunity.edgeId
      );
      expect(edge).toMatchObject({
        from: opportunity.endpointNodeIds[0],
        to: opportunity.endpointNodeIds[1],
        passable: false,
      });
      const site = environment.layout.sites.find(
        (candidate) => candidate.id === opportunity.siteId
      );
      expect(site).toMatchObject({
        kind: "crossing",
        nodeIds: [...opportunity.endpointNodeIds],
        rule: {
          type: "project",
          completion: { kind: "open_edge", edgeId: opportunity.edgeId },
        },
      });
      // Opportunities are not placements/bridges and draw no phantom bridge.
      expect(
        environment.placements.some(
          (placement) => placement.placementId === opportunity.placementId
        )
      ).toBe(false);
      expect(
        environment.bridges.some(
          (bridge) => bridge.placementId === opportunity.placementId
        )
      ).toBe(false);
      expect(
        scenePlan.buildings.some(
          (building) =>
            building.kind === "bridge" &&
            building.x === opportunity.cell.x &&
            building.z === opportunity.cell.z
        )
      ).toBe(false);
      for (const nodeId of opportunity.endpointNodeIds) {
        expect(
          environment.layout.graph.nodes.some((node) => node.id === nodeId)
        ).toBe(true);
      }
    }

    // Deliberate demolition is authoritative on the place state and never
    // re-derives the same crossing opportunity; serialization keeps it.
    const world = createVillageWorldFromState(desktopFixtureState());
    expect(world.demolishBridgePlacement("bridge:10,15")).toBe(true);
    const demolishedState = world.getState();
    expect(demolishedState.suppressedCrossingIds).toContain("bridge:10,15");
    const afterDemolition = compileVillagePlace(demolishedState);
    expect(
      afterDemolition.opportunities.some(
        (opportunity) => opportunity.placementId === "bridge:10,15"
      )
    ).toBe(false);
    expect(
      afterDemolition.layout.graph.edges.some(
        (edge) => edge.id === "edge:bridge:10,15"
      )
    ).toBe(false);
    const reloadedState = deserializeVillageState(
      serializeVillageState(demolishedState)
    );
    expect(reloadedState?.suppressedCrossingIds).toContain("bridge:10,15");
    expect(
      compileVillagePlace(reloadedState!).opportunities.some(
        (opportunity) => opportunity.placementId === "bridge:10,15"
      )
    ).toBe(false);
    // Undo restores the bridge without suppression; redo restores both the
    // demolition and the suppression marker atomically.
    expect(world.undo()).toBe(true);
    expect(world.getState().suppressedCrossingIds).not.toContain(
      "bridge:10,15"
    );
    expect(
      bridgePlacements(world.getState()).some(
        (placement) => placement.id === "bridge:10,15"
      )
    ).toBe(true);
    expect(world.redo()).toBe(true);
    expect(world.getState().suppressedCrossingIds).toContain("bridge:10,15");
    expect(world.getState().placements ?? []).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "bridge:10,15" }),
      ])
    );

    // Existing damaged crossings keep their repair site while unrelated
    // new-build opportunities stay valid and preserving progress.
    const beforeDamage = compileVillagePlace(world.getState());
    const opportunityIdsBeforeDamage = beforeDamage.opportunities.map(
      (opportunity) => opportunity.siteId
    );
    expect(opportunityIdsBeforeDamage.length).toBeGreaterThan(0);
    expect(world.damageBridgePlacement("bridge:10,6")).toBe(true);
    const damaged = compileVillagePlace(world.getState());
    expect(damaged.opportunities.map((opportunity) => opportunity.siteId)).toEqual(
      opportunityIdsBeforeDamage
    );
    expect(
      damaged.layout.sites.some(
        (site) =>
          site.id === "bridge:10,6" && site.rule.type === "repair_edge"
      )
    ).toBe(true);
    expect(
      damaged.layout.graph.edges.find(
        (edge) => edge.id === "edge:bridge:10,6"
      )?.passable
    ).toBe(false);
    expect(world.applyBridgeCompletion("completion:test-repair", "bridge:10,6")).toBe(
      true
    );
    expect(
      compileVillagePlace(world.getState()).opportunities.length
    ).toBeGreaterThan(0);
  });

  it("pairs an untouched low-benefit control against a useful crossing project treatment on the same seed and clock", () => {
    const store = installFakeStorage();
    const control = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    const initialControl = control.getObservation();
    const initialControlCore = coreOf(control);
    expect(initialControl.opportunities.length).toBeGreaterThan(0);
    expect(initialControl.opportunities.every((opportunity) => !opportunity.selected)).toBe(
      true
    );
    expect(initialControlCore.projects.every((project) => project.rule.type !== "project" || project.demand === 0)).toBe(
      true
    );
    step(control, 16);
    const controlAfter = control.getObservation();
    const controlCore = coreOf(control);
    expect(
      controlCore.projects
        .filter((project) => project.rule.type === "project")
        .every(
          (project) =>
            project.demand === 0 &&
            project.selected === false &&
            project.completed === 0
        )
    ).toBe(true);
    expect(controlCore.ledger.withdrawn.materials ?? 0).toBe(0);
    expect(controlCore.ledger.consumed.materials ?? 0).toBe(0);
    expect(controlAfter.graph.bridges.map((bridge) => bridge.id)).toEqual([
      "bridge:10,6",
      "bridge:10,15",
    ]);
    expect(controlAfter.deliveries).toBeGreaterThan(0);
    expect(controlAfter.production.produced_food ?? 0).toBeGreaterThan(0);

    // Treatment: same seed/clock, but the player deliberately demolishes both
    // starter crossings. The suppressed cells stay unbuilt while other valid
    // unbuilt crossing opportunities become useful and are built by residents.
    store.clear();
    const treatment = createVillageRuntime({
      seed: 42,
      simProfile: "logistics-only",
    });
    expect(treatment.demolishBridgeAt(10, 15)).toBe(true);
    expect(treatment.demolishBridgeAt(10, 6)).toBe(true);
    const afterDemolition = treatment.getObservation();
    expect(afterDemolition.opportunities.length).toBeGreaterThan(0);
    expect(
      afterDemolition.opportunities.some(
        (opportunity) =>
          opportunity.placementId === "bridge:10,15" ||
          opportunity.placementId === "bridge:10,6"
      )
    ).toBe(false);

    let selectedSeen = false;
    let progressSeen = false;
    let viewProgressSeen = false;
    let selectedWorkSiteSeen = false;
    let selectedProjectCell: { x: number; z: number } | null = null;
    let completionId: string | null = null;
    let completedProjectSiteId: string | null = null;
    let completedEventSeen = false;
    let workStartedSeen = false;
    let selectedViewSeen = false;
    for (let index = 0; index < 2500 && completionId === null; index += 1) {
      treatment.advance(0.02);
      const observation = treatment.getObservation();
      const core = coreOf(treatment);
      if (
        !selectedSeen &&
        core.projects.some(
          (project) => project.rule.type === "project" && project.selected
        )
      ) {
        selectedSeen = true;
        const selectedOpportunity = observation.opportunities.find(
          (opportunity) => opportunity.selected
        );
        selectedViewSeen = selectedOpportunity !== undefined;
        selectedProjectCell = selectedOpportunity
          ? selectedOpportunity.cell
          : null;
        selectedWorkSiteSeen = observation.workSites.some(
          (site) =>
            site.selected === true &&
            site.kind === "crossing" &&
            site.demand !== undefined &&
            site.demandThreshold !== undefined
        );
      }
      if (
        !progressSeen &&
        core.projects.some(
          (project) =>
            project.rule.type === "project" &&
            project.workerId !== null &&
            project.progressSeconds > 0
        )
      ) {
        progressSeen = true;
      }
      if (
        !viewProgressSeen &&
        observation.opportunities.some(
          (opportunity) =>
            opportunity.selected &&
            opportunity.workerIds.length > 0 &&
            opportunity.progress > 0
        )
      ) {
        viewProgressSeen = true;
      }
      if (
        !workStartedSeen &&
        core.events.some((event) => event.kind === "work_started")
      ) {
        workStartedSeen = true;
      }
      if (
        completionId === null &&
        core.pendingCompletions.length === 0 &&
        (treatment.getWorldState().appliedCompletionIds ?? []).length > 0
      ) {
        completionId =
          treatment.getWorldState().appliedCompletionIds?.[0] ?? null;
        const completedEvent = core.events.find(
          (event) => event.kind === "project_completed"
        );
        completedProjectSiteId = completedEvent?.siteId ?? null;
        completedEventSeen = Boolean(completedEvent);
      }
    }
    expect(completionId).toBeTruthy();
    expect(selectedSeen).toBe(true);
    expect(selectedViewSeen).toBe(true);
    expect(selectedWorkSiteSeen).toBe(true);
    expect(progressSeen).toBe(true);
    expect(viewProgressSeen).toBe(true);
    expect(workStartedSeen).toBe(true);
    expect(completedEventSeen).toBe(true);
    expect(completedProjectSiteId).toBeTruthy();

    const completedObservation = treatment.getObservation();
    const completedCore = coreOf(treatment);
    const newBridge = bridgePlacements(treatment.getWorldState()).find(
      (placement) =>
        placement.id !== "bridge:10,15" && placement.id !== "bridge:10,6"
    );
    expect(newBridge).toBeTruthy();
    expect(newBridge!.status).toBe("open");
    expect(newBridge!.id).toMatch(/^bridge:\d+,\d+$/);
    expect(newBridge!.id).not.toBe(completedProjectSiteId);
    expect(completedProjectSiteId).toBe(`project:${newBridge!.id}`);
    expect(selectedProjectCell).toEqual({
      x: newBridge!.cells[0]!.x,
      z: newBridge!.cells[0]!.z,
    });
    expect(completedCore.pendingCompletions).toEqual([]);
    expect(completedCore.ledger.withdrawn.materials ?? 0).toBeGreaterThanOrEqual(1);
    expect(completedCore.ledger.consumed.materials ?? 0).toBeGreaterThanOrEqual(1);
    expect(treatment.getWorldState().appliedCompletionIds).toContain(
      completionId
    );
    const newEdge = completedCore.graph.edges.find(
      (edge) => edge.id === `edge:${newBridge!.id}`
    );
    expect(newEdge).toMatchObject({ kind: "bridge", passable: true });
    expect(
      completedCore.sites.some(
        (site) =>
          site.id === newBridge!.id &&
          site.kind === "bridge" &&
          site.rule.type === "repair_edge"
      )
    ).toBe(true);
    expect(
      completedObservation.opportunities.some(
        (opportunity) => opportunity.placementId === newBridge!.id
      )
    ).toBe(false);
    const scenePlan = resolveVillageScenePlan(
      treatment.getWorldState(),
      treatment.getEnvironment()
    );
    expect(
      scenePlan.buildings.find(
        (building) =>
          building.kind === "bridge" &&
          building.x === newBridge!.cells[0]!.x &&
          building.z === newBridge!.cells[0]!.z
      )?.bridge
    ).toMatchObject({ placementId: newBridge!.id, variant: "rope" });

    // Place mutation is persisted as the authoritative open placement and
    // applied completion id; the replay log only contains the player edits.
    const saved = parseVillageSave(store.get(VILLAGE_STORAGE_KEY));
    expect(saved).not.toBeNull();
    expect(saved!.edits.map((edit) => edit.type)).toEqual([
      "demolishBridge",
      "demolishBridge",
    ]);
    const savedPlacements = saved!.place.placements ?? [];
    expect(
      savedPlacements.find(
        (placement) => placement.id === newBridge!.id
      )
    ).toMatchObject({ kind: "bridge", status: "open" });
    expect(saved!.place.appliedCompletionIds).toContain(completionId);
    expect(saved!.place.suppressedCrossingIds).toEqual(
      expect.arrayContaining(["bridge:10,15", "bridge:10,6"])
    );

    // Reloading deterministically replays the timeline and does not apply the
    // completion or consume materials a second time.
    const beforeReloadTick = completedCore.tick;
    const beforeReloadConsumed = completedCore.ledger.consumed;
    const reloaded = createVillageRuntime({ seed: 999, simProfile: "logistics-only" });
    const reloadedCore = coreOf(reloaded);
    expect(reloadedCore.tick).toBe(beforeReloadTick);
    expect(
      (reloaded.getObservation().core as CoreObservationShape).ledger.consumed
    ).toEqual(beforeReloadConsumed);
    expect(reloaded.getWorldState().appliedCompletionIds).toEqual(
      treatment.getWorldState().appliedCompletionIds
    );
    expect(
      bridgePlacements(reloaded.getWorldState()).find(
        (placement) => placement.id === newBridge!.id
      )
    ).toEqual(newBridge);
    expect(reloaded.getWorldState().suppressedCrossingIds).toEqual(
      treatment.getWorldState().suppressedCrossingIds
    );
    step(reloaded, 2);
    const afterReload = coreOf(reloaded);
    expect(afterReload.ledger.consumed.materials).toBe(
      completedCore.ledger.consumed.materials
    );
    expect(afterReload.pendingCompletions).toEqual([]);
  });

  it("restores an in-progress crossing project through replay and acknowledges its completion once", () => {
    const store = installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    expect(runtime.demolishBridgeAt(10, 15)).toBe(true);
    expect(runtime.demolishBridgeAt(10, 6)).toBe(true);

    let inProgress = false;
    for (let index = 0; index < 2500 && !inProgress; index += 1) {
      runtime.advance(0.02);
      const core = coreOf(runtime);
      inProgress =
        (runtime.getWorldState().appliedCompletionIds ?? []).length === 0 &&
        core.projects.some(
          (project) =>
            project.rule.type === "project" &&
            project.selected &&
            project.workerId !== null &&
            project.progressSeconds > 0
        );
    }
    expect(inProgress).toBe(true);
    expect(parseVillageSave(store.get(VILLAGE_STORAGE_KEY))).not.toBeNull();

    const beforeReload = runtime.getObservation();
    const beforeCore = coreOf(runtime);
    const reloaded = createVillageRuntime({ seed: 1234, simProfile: "logistics-only" });
    const reloadedAfter = reloaded.getObservation();
    const reloadedCore = coreOf(reloaded);
    expect(reloadedAfter.timeSeconds).toBeCloseTo(beforeReload.timeSeconds, 6);
    expect(reloadedCore.tick).toBe(beforeCore.tick);
    expect(reloadedCore.residents).toEqual(beforeCore.residents);
    expect(reloadedCore.ledger).toEqual(beforeCore.ledger);
    expect(reloadedCore.stores).toEqual(beforeCore.stores);
    expect(
      reloadedCore.projects
        .filter((project) => project.rule.type === "project")
        .map((project) => ({
          siteId: project.siteId,
          selected: project.selected,
          progressSeconds: project.progressSeconds,
          workerId: project.workerId,
        }))
    ).toEqual(
      beforeCore.projects
        .filter((project) => project.rule.type === "project")
        .map((project) => ({
          siteId: project.siteId,
          selected: project.selected,
          progressSeconds: project.progressSeconds,
          workerId: project.workerId,
        }))
    );
    expect(bridgePlacements(reloaded.getWorldState())).toEqual(
      bridgePlacements(runtime.getWorldState())
    );
    expect(reloaded.getWorldState().suppressedCrossingIds).toEqual(
      runtime.getWorldState().suppressedCrossingIds
    );

    let originalCompleted: string | null = null;
    let reloadedCompleted: string | null = null;
    for (let index = 0; index < 2500; index += 1) {
      runtime.advance(0.02);
      reloaded.advance(0.02);
      originalCompleted =
        runtime.getWorldState().appliedCompletionIds?.[0] ?? null;
      reloadedCompleted =
        reloaded.getWorldState().appliedCompletionIds?.[0] ?? null;
      expect(reloadedCompleted).toBe(originalCompleted);
      if (originalCompleted !== null && reloadedCompleted !== null) break;
    }
    expect(originalCompleted).toBeTruthy();
    expect(reloadedCompleted).toBe(originalCompleted);
    expect(coreOf(runtime).tick).toBe(coreOf(reloaded).tick);
    expect(coreOf(reloaded).residents).toEqual(coreOf(runtime).residents);
    expect(coreOf(reloaded).ledger).toEqual(coreOf(runtime).ledger);
    expect(bridgePlacements(reloaded.getWorldState())).toEqual(
      bridgePlacements(runtime.getWorldState())
    );
    const consumed = coreOf(reloaded).ledger.consumed.materials ?? 0;
    expect(consumed).toBeGreaterThanOrEqual(1);
    expect(coreOf(reloaded).pendingCompletions).toEqual([]);

    runtime.dispose();
    reloaded.dispose();
    const recreated = createVillageRuntime({
      seed: 555,
      simProfile: "logistics-only",
    });
    expect(recreated.getWorldState().appliedCompletionIds).toEqual(
      runtime.getWorldState().appliedCompletionIds
    );
    expect(bridgePlacements(recreated.getWorldState())).toEqual(
      bridgePlacements(runtime.getWorldState())
    );
    expect(coreOf(recreated).ledger.consumed.materials).toBe(consumed);
    expect(coreOf(recreated).pendingCompletions).toEqual([]);
  });

  it("never auto-rebuilds a deliberately demolished crossing across stepping and reload", () => {
    const store = installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    expect(runtime.demolishBridgeAt(10, 15)).toBe(true);
    const afterDemolition = runtime.getObservation();
    expect(
      afterDemolition.opportunities.some(
        (opportunity) => opportunity.placementId === "bridge:10,15"
      )
    ).toBe(false);
    const afterCore = coreOf(runtime);
    expect(
      afterCore.sites.some((site) => site.id === "project:bridge:10,15")
    ).toBe(false);
    expect(
      afterCore.graph.edges.some((edge) => edge.id === "edge:bridge:10,15")
    ).toBe(false);
    expect(
      bridgePlacements(runtime.getWorldState()).some(
        (placement) => placement.id === "bridge:10,15"
      )
    ).toBe(false);

    step(runtime, 20);
    const stepped = runtime.getObservation();
    expect(
      stepped.opportunities.some(
        (opportunity) => opportunity.placementId === "bridge:10,15"
      )
    ).toBe(false);
    expect(
      bridgePlacements(runtime.getWorldState()).some(
        (placement) => placement.id === "bridge:10,15"
      )
    ).toBe(false);
    expect(runtime.getWorldState().suppressedCrossingIds).toContain(
      "bridge:10,15"
    );
    const saved = parseVillageSave(store.get(VILLAGE_STORAGE_KEY));
    expect(saved?.place.suppressedCrossingIds).toContain("bridge:10,15");
    expect(saved?.place.placements?.some((placement) => placement.id === "bridge:10,15")).toBe(
      false
    );

    const reloaded = createVillageRuntime({ seed: 999, simProfile: "logistics-only" });
    expect(reloaded.getWorldState().suppressedCrossingIds).toContain(
      "bridge:10,15"
    );
    const reloadedObservation = reloaded.getObservation();
    expect(
      reloadedObservation.opportunities.some(
        (opportunity) => opportunity.placementId === "bridge:10,15"
      )
    ).toBe(false);
    expect(
      (reloadedObservation.core as CoreObservationShape).sites.some(
        (site) => site.id === "project:bridge:10,15"
      )
    ).toBe(false);
    step(reloaded, 4);
    expect(
      bridgePlacements(reloaded.getWorldState()).some(
        (placement) => placement.id === "bridge:10,15"
      )
    ).toBe(false);
    // The snapshot also round-trips through the village place codec.
    const snapshot = serializeVillagePlaceSnapshot(
      reloaded.getWorldState()
    );
    const restored = deserializeVillageState(JSON.stringify(snapshot));
    expect(restored?.suppressedCrossingIds).toContain("bridge:10,15");
  });

  it("keeps an unrelated project valid and progressing while a damaged bridge repair competes and conserves explicit materials", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    expect(runtime.demolishBridgeAt(10, 15)).toBe(true);

    let projectSiteId: string | null = null;
    let progressBeforeDamage = 0;
    let workerBeforeDamage: string | null = null;
    for (let index = 0; index < 3000; index += 1) {
      runtime.advance(0.02);
      const core = coreOf(runtime);
      const project = core.projects.find(
        (entry) =>
          entry.rule.type === "project" &&
          entry.selected &&
          entry.workerId !== null &&
          entry.progressSeconds > 0
      );
      if (project) {
        projectSiteId = project.siteId;
        progressBeforeDamage = project.progressSeconds;
        workerBeforeDamage = project.workerId;
        break;
      }
    }
    expect(projectSiteId).toBeTruthy();
    expect(workerBeforeDamage).toBeTruthy();
    expect(coreOf(runtime).ledger.withdrawn.materials ?? 0).toBeGreaterThanOrEqual(1);

    expect(runtime.damageBridgeAt(10, 6)).toBe(true);
    const afterDamage = runtime.getObservation();
    const afterDamageCore = coreOf(runtime);
    expect(
      afterDamage.opportunities.some(
        (opportunity) => opportunity.siteId === projectSiteId
      )
    ).toBe(true);
    expect(
      afterDamageCore.projects.find(
        (project) => project.siteId === projectSiteId
      )
    ).toMatchObject({
      selected: true,
      progressSeconds: progressBeforeDamage,
      workerId: workerBeforeDamage,
    });
    expect(
      afterDamageCore.projects.find(
        (project) =>
          project.siteId === "bridge:10,6" &&
          project.rule.type === "repair_edge"
      )
    ).toMatchObject({
      selected: true,
      progressSeconds: 0,
      completed: 0,
    });
    expect(
      afterDamageCore.sites.some(
        (site) => site.id === "bridge:10,6" && site.rule.type === "repair_edge"
      )
    ).toBe(true);
    expect(
      afterDamageCore.events.some(
        (event) =>
          event.kind === "site_removed" && event.siteId === projectSiteId
      )
    ).toBe(false);

    let projectCompleted = false;
    let repairCompleted = false;
    for (
      let index = 0;
      index < 4000 && !(projectCompleted && repairCompleted);
      index += 1
    ) {
      runtime.advance(0.02);
      const core = coreOf(runtime);
      if (
        core.events.some(
          (event) =>
            event.kind === "project_completed" &&
            event.siteId === projectSiteId
        )
      ) {
        projectCompleted = true;
      }
      if (
        core.events.some(
          (event) =>
            event.kind === "bridge_repaired" && event.siteId === "bridge:10,6"
        )
      ) {
        repairCompleted = true;
      }
    }
    expect(projectCompleted).toBe(true);
    expect(repairCompleted).toBe(true);

    const finalObservation = runtime.getObservation();
    const finalCore = coreOf(runtime);
    expect(finalCore.pendingCompletions).toEqual([]);
    expect(
      bridgePlacements(runtime.getWorldState()).find(
        (placement) => placement.id === "bridge:10,6"
      )?.status
    ).toBe("open");
    const newBridgeId = projectSiteId!.replace(/^project:/, "");
    expect(
      bridgePlacements(runtime.getWorldState()).find(
        (placement) => placement.id === newBridgeId
      )?.status
    ).toBe("open");
    expect(finalCore.ledger).toMatchObject({
      initialStored: { materials: 2 },
      withdrawn: { materials: 2 },
      consumed: { materials: 2 },
      lost: {},
    });
    expect(finalCore.totals.stored.materials ?? 0).toBe(0);
    expect(finalCore.totals.carried.materials ?? 0).toBe(0);
    expect(finalCore.totals.committed.materials ?? 0).toBe(0);
    for (const item of ["materials", "food"]) {
      const left =
        (finalCore.ledger.initialStored[item] ?? 0) +
        (finalCore.ledger.produced[item] ?? 0);
      const right =
        (finalCore.totals.stored[item] ?? 0) +
        (finalCore.totals.carried[item] ?? 0) +
        (finalCore.ledger.consumed[item] ?? 0) +
        (finalCore.ledger.lost[item] ?? 0);
      expect(right).toBe(left);
    }
    expect(finalObservation.core).toBeTruthy();
  });
});
