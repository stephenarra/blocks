import { findVillageRoute } from "@blocks/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveWorld } from "../resolve";
import { createVillageRuntime } from "../runtime";
import {
  MAX_VILLAGE_RESTORE_SIM_STEPS,
  VILLAGE_SAVE_VERSION,
  VILLAGE_STORAGE_KEY,
  parseVillageSave,
  serializeVillageSave,
  serializeVillagePlaceSnapshot,
  villageStorageKeyFor,
  type VillageSaveV2,
} from "../save";
import { createVillageWorld } from "../world";

function step(runtime: ReturnType<typeof createVillageRuntime>, seconds: number): void {
  const steps = Math.round(seconds / 0.02);
  for (let i = 0; i < steps; i += 1) runtime.advance(0.02);
}

function placementAt(
  runtime: ReturnType<typeof createVillageRuntime>,
  x: number,
  z: number
) {
  return (runtime.getWorldState().placements ?? []).find(
    (placement): placement is Extract<
      NonNullable<ReturnType<ReturnType<typeof createVillageRuntime>["getWorldState"]>["placements"]>[number],
      { kind: "bridge" }
    > =>
      placement.kind === "bridge" &&
      placement.cells[0]?.x === x &&
      placement.cells[0]?.z === z
  );
}

function stepUntilBridgeOpen(
  runtime: ReturnType<typeof createVillageRuntime>,
  x: number,
  z: number,
  maxSeconds = 40
): ReturnType<ReturnType<typeof createVillageRuntime>["getObservation"]> {
  const maxSteps = Math.round(maxSeconds / 0.02);
  for (let i = 0; i < maxSteps; i += 1) {
    if (placementAt(runtime, x, z)?.status === "open") {
      return runtime.getObservation();
    }
    runtime.advance(0.02);
  }
  return runtime.getObservation();
}

function siteNodeId(
  observation: ReturnType<ReturnType<typeof createVillageRuntime>["getObservation"]>,
  siteId: string
): string | null {
  const core = observation.core as {
    sites?: Array<{ id: string; nodeIds: string[] }>;
  };
  return core.sites?.find((site) => site.id === siteId)?.nodeIds[0] ?? null;
}

function routeEdgeCount(
  observation: ReturnType<ReturnType<typeof createVillageRuntime>["getObservation"]>,
  from: string,
  to: string
): number | null {
  const core = observation.core as {
    graph: {
      nodes: string[];
      edges: Array<{
        id: string;
        from: string;
        to: string;
        kind: "path" | "bridge";
        passable: boolean;
      }>;
    };
  };
  const graph = {
    nodes: core.graph.nodes.map((id) => ({ id })),
    edges: core.graph.edges,
  };
  return findVillageRoute(graph, from, to)?.edgeIds.length ?? null;
}

function installFakeStorage(seed?: Record<string, string>): Map<string, string> {
  const store = new Map<string, string>(Object.entries(seed ?? {}));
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("village runtime integration", () => {
  it("steps core simulation at 1x and renders authoritative work, movement and cargo", () => {
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    const initial = runtime.getObservation();

    expect(initial.timeSeconds).toBe(0);
    expect(initial.residents).toHaveLength(8);
    expect(initial.workSites.filter((site) => site.kind === "garden")).toHaveLength(3);
    expect(initial.workSites.filter((site) => site.kind === "fishing")).toHaveLength(2);
    expect(initial.graph.bridgeOpen).toBe(true);
    expect(initial.graph.bridges.map((bridge) => bridge.id)).toEqual([
      "bridge:10,6",
      "bridge:10,15",
    ]);

    step(runtime, 12);
    const working = runtime.getObservation();
    expect(working.timeSeconds).toBeCloseTo(12, 5);
    expect(working.deliveries).toBeGreaterThan(0);
    expect(working.production.produced_food).toBeGreaterThan(0);
    expect(working.production.delivered_food).toBeGreaterThan(0);
    expect(working.residents.some((resident) => resident.moving)).toBe(true);
    expect(working.residents.some((resident) => resident.activity === "working")).toBe(true);
    expect(working.residents.some((resident) => resident.cargoAmount > 0)).toBe(true);
    expect(working.residents.every((resident) => Number.isFinite(resident.x))).toBe(true);
  });

  it("damages and repairs a real bridge placement, updating graph, routes and core state", () => {
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    step(runtime, 8);
    const before = runtime.getObservation();
    const activeGardenWorker = before.residents.find(
      (resident) =>
        resident.activity === "working" &&
        resident.workSiteId !== null &&
        resident.workSiteId.startsWith("garden:") &&
        resident.workProgress !== null &&
        resident.workProgress > 0
    );
    expect(activeGardenWorker).toBeTruthy();
    const trackedSiteId = activeGardenWorker!.workSiteId!;
    const trackedProgress =
      before.workSites.find((site) => site.id === trackedSiteId)?.progress ?? 0;
    expect(trackedProgress).toBeGreaterThan(0);
    const coreBefore = before.core as {
      graphVersion: number;
      graph: { edges: Array<{ id: string; passable: boolean }> };
      events: Array<{ kind: string }>;
    };
    expect(
      coreBefore.graph.edges.some(
        (edge) => edge.id === "edge:bridge:10,15" && edge.passable
      )
    ).toBe(true);

    expect(runtime.damageBridgeAt(10, 15)).toBe(true);
    expect(runtime.damageBridgeAt(10, 6)).toBe(true);
    const closed = runtime.getObservation();
    const coreClosed = closed.core as typeof coreBefore;
    expect(closed.graph.bridgeOpen).toBe(false);
    expect(closed.graph.connected).toBe(false);
    expect(
      closed.graph.bridges.find((bridge) => bridge.id === "bridge:10,15")
        ?.open
    ).toBe(false);
    expect(coreClosed.graphVersion).toBeGreaterThan(coreBefore.graphVersion);
    expect(
      coreClosed.graph.edges.some((edge) => edge.id === "edge:bridge:10,15")
    ).toBe(true);
    expect(
      coreClosed.graph.edges.some(
        (edge) => edge.id === "edge:bridge:10,15" && edge.passable
      )
    ).toBe(false);
    expect(coreClosed.events.some((event) => event.kind === "graph_replaced")).toBe(true);

    step(runtime, 2);
    const whileClosed = runtime.getObservation();
    const trackedClosed = whileClosed.residents.find(
      (resident) => resident.id === activeGardenWorker!.id
    );
    expect(trackedClosed?.activity).toBe("resting");
    expect(trackedClosed?.waiting).toBe(false);
    expect(trackedClosed?.gesture).toBe("rest");
    expect(trackedClosed?.occupancy.purpose).toBe("rest");
    expect(trackedClosed?.workSiteId).toBeNull();
    expect(
      whileClosed.workSites
        .filter((site) => site.kind === "garden")
        .every((site) => site.waiting)
    ).toBe(true);
    const progressWhileClosed =
      whileClosed.workSites.find((site) => site.id === trackedSiteId)
        ?.progress ?? 0;
    step(runtime, 2);
    const stillClosed = runtime.getObservation();
    expect(stillClosed.graph.bridgeOpen).toBe(false);
    expect(
      stillClosed.workSites.find((site) => site.id === trackedSiteId)
        ?.progress ?? 0
    ).toBeCloseTo(progressWhileClosed, 6);

    // Repair completes through the deterministic completion transaction; the
    // damaged crossing opens without a manual place edit.
    const repaired = stepUntilBridgeOpen(runtime, 10, 15);
    expect(placementAt(runtime, 10, 15)?.status).toBe("open");
    const coreReopened = repaired.core as typeof coreBefore;
    expect(repaired.graph.bridgeOpen).toBe(false);
    expect(
      repaired.graph.bridges.find((bridge) => bridge.id === "bridge:10,15")
        ?.open
    ).toBe(true);
    expect(coreReopened.graphVersion).toBeGreaterThan(coreClosed.graphVersion);
    expect(
      coreReopened.graph.edges.some(
        (edge) => edge.id === "edge:bridge:10,15" && edge.passable
      )
    ).toBe(true);
    const fullyRepaired = stepUntilBridgeOpen(runtime, 10, 6);
    expect(fullyRepaired.graph.bridgeOpen).toBe(true);

    step(runtime, 10);
    const after = runtime.getObservation();
    expect(after.production.produced_food ?? 0).toBeGreaterThan(
      whileClosed.production.produced_food ?? 0
    );
    expect(
      after.residents.some((resident) => resident.workSiteId !== null)
    ).toBe(true);
  });

  it("undo/redo replay place edits through the same graph compilation", () => {
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    expect(runtime.damageBridgeAt(10, 15)).toBe(true);
    expect(runtime.getObservation().graph.bridgeOpen).toBe(false);
    expect(runtime.undo()).toBe(true);
    expect(runtime.getObservation().graph.bridgeOpen).toBe(true);
    expect(runtime.redo()).toBe(true);
    expect(runtime.getObservation().graph.bridgeOpen).toBe(false);
  });

  it("paints Land to open a legal detour and persists the terrain edit across reload", () => {
    const store = installFakeStorage({
      "blocks.village.v1": "legacy-place-sentinel",
      "blocks.village.v1.sim": "legacy-sim-sentinel",
    });
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    expect(runtime.getWorld().getTerrain(10, 19)?.kind).toBe("water");

    expect(runtime.paintTerrainAt(10, 19, "meadow")).toBe(true);
    expect(runtime.getWorld().getTerrain(10, 19)?.kind).toBe("meadow");
    expect(
      parseVillageSave(store.get(VILLAGE_STORAGE_KEY))?.edits.at(-1)
    ).toMatchObject({ type: "paint", x: 10, z: 19, kind: "meadow" });

    expect(runtime.damageBridgeAt(10, 15)).toBe(true);
    const damaged = runtime.getObservation();
    expect(damaged.graph.bridgeOpen).toBe(false);
    expect(damaged.graph.connected).toBe(true);
    const route = routeEdgeCount(
      damaged,
      siteNodeId(damaged, "garden:8,16")!,
      siteNodeId(damaged, "store:13,14")!
    );
    expect(route).not.toBeNull();
    expect(
      (
        damaged.core as {
          graph: { nodes: string[] };
        }
      ).graph.nodes
    ).toContain("cell:10,19");
    step(runtime, 2);
    const active = runtime.getObservation();
    expect(
      active.residents.some(
        (resident) => resident.moving || resident.activity === "working"
      )
    ).toBe(true);

    const beforeReload = runtime.getObservation();
    const beforeCore = beforeReload.core as { tick: number; residents: unknown };
    const reloaded = createVillageRuntime({ seed: 999, simProfile: "logistics-only" });
    expect(reloaded.getWorld().getTerrain(10, 19)?.kind).toBe("meadow");
    const afterReload = reloaded.getObservation();
    expect(afterReload.graph.bridgeOpen).toBe(false);
    expect(afterReload.graph.connected).toBe(true);
    expect(afterReload.timeSeconds).toBeCloseTo(beforeReload.timeSeconds, 6);
    expect((afterReload.core as { tick: number }).tick).toBe(beforeCore.tick);
    expect(
      (afterReload.core as { residents: unknown }).residents
    ).toEqual(beforeCore.residents);
    expect(store.get("blocks.village.v1")).toBe("legacy-place-sentinel");
    expect(store.get("blocks.village.v1.sim")).toBe("legacy-sim-sentinel");
  });



  it("records terrain paint edits through undo/redo and keeps them replayable", () => {
    const store = installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    const before = runtime.getWorld().getTerrain(13, 13)?.kind;
    expect(before).toBe("meadow");

    expect(runtime.paintTerrainAt(13, 13, "hill")).toBe(true);
    expect(runtime.getWorld().getTerrain(13, 13)?.kind).toBe("hill");
    expect(runtime.paintTerrainAt(13, 13, "water")).toBe(true);
    expect(runtime.getWorld().getTerrain(13, 13)?.kind).toBe("water");
    expect(runtime.undo()).toBe(true);
    expect(runtime.getWorld().getTerrain(13, 13)?.kind).toBe("hill");
    expect(runtime.undo()).toBe(true);
    expect(runtime.getWorld().getTerrain(13, 13)?.kind).toBe("meadow");
    expect(runtime.redo()).toBe(true);
    expect(runtime.getWorld().getTerrain(13, 13)?.kind).toBe("hill");
    expect(
      parseVillageSave(store.get(VILLAGE_STORAGE_KEY))?.edits.map(
        (edit) => edit.type
      )
    ).toEqual(["paint", "paint", "undo", "undo", "redo"]);

    const reloaded = createVillageRuntime({ seed: 999, simProfile: "logistics-only" });
    expect(reloaded.getWorld().getTerrain(13, 13)?.kind).toBe("hill");
    const reloadedCore = reloaded.getObservation().core as {
      tick: number;
      residents: unknown;
    };
    expect(reloadedCore.tick).toBe(
      (runtime.getObservation().core as { tick: number }).tick
    );
  });

  it("keeps residents and work sites on walkable approaches outside occupied footprints", () => {
    for (const layout of ["cliffside-harbor"] as const) {
      const runtime = createVillageRuntime({
        seed: 42,
        layout,
        simProfile: "logistics-only",
      });
      const plan = resolveWorld(runtime.getWorldState());
      const occupied = new Set<string>([
        ...plan.buildings.map((building) => `${building.x},${building.z}`),
        ...plan.gardens.map((garden) => `${garden.x},${garden.z}`),
      ]);
      const observation = runtime.getObservation();
      const core = observation.core as {
        residents: Array<{ nodeId: string; homeNodeId: string }>;
        sites: Array<{ kind: string; nodeIds: string[] }>;
      };
      for (const resident of core.residents) {
        expect(occupied.has(resident.nodeId.replace(/^cell:/, ""))).toBe(false);
        expect(occupied.has(resident.homeNodeId.replace(/^cell:/, ""))).toBe(false);
      }
      for (const site of core.sites) {
        if (site.kind === "bridge") continue;
        for (const nodeId of site.nodeIds) {
          expect(occupied.has(nodeId.replace(/^cell:/, ""))).toBe(false);
        }
      }
    }
  });

  it("proves autonomous costed repair survives an unrelated edit and isolated reload", () => {
    const store = installFakeStorage({
      "blocks.village.v1": "legacy-place-sentinel",
      "blocks.village.v1.sim": "legacy-sim-sentinel",
    });
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    step(runtime, 8);
    expect(runtime.damageBridgeAt(10, 15)).toBe(true);
    const damaged = runtime.getObservation();
    const damagedCore = damaged.core as {
      elapsedSeconds: number;
      events: Array<{ kind: string; actorId: string | null; siteId: string | null }>;
      ledger: { withdrawn: Record<string, number>; consumed: Record<string, number> };
      stores: Array<{ cargo: Record<string, number> }>;
      graph: { edges: Array<{ id: string; passable: boolean }> };
      sites: Array<{ id: string; kind: string; passable: boolean | null }>;
    };
    expect(damaged.graph.bridgeOpen).toBe(false);
    expect(
      damaged.graph.bridges.find((bridge) => bridge.id === "bridge:10,15")
        ?.open
    ).toBe(false);
    expect(
      damagedCore.graph.edges.find((edge) => edge.id === "edge:bridge:10,15")
        ?.passable
    ).toBe(false);
    expect(
      damagedCore.sites.some(
        (site) => site.id === "bridge:10,15" && site.kind === "bridge"
      )
    ).toBe(true);
    // No free completion: the crossing is closed and materials untouched.
    expect(damagedCore.ledger.withdrawn.materials ?? 0).toBe(0);
    expect(damagedCore.ledger.consumed.materials ?? 0).toBe(0);
    expect(
      damagedCore.events.some((event) => event.kind === "bridge_repaired")
    ).toBe(false);

    const damagedAt = damagedCore.elapsedSeconds;
    let repairedEvent:
      | { kind: string; actorId: string | null; time: number; tick: number }
      | null = null;
    for (let index = 0; index < 1200 && !repairedEvent; index += 1) {
      runtime.advance(0.02);
      const observation = runtime.getObservation();
      const core = observation.core as {
        elapsedSeconds: number;
        events: Array<{
          kind: string;
          actorId: string | null;
          time: number;
          tick: number;
          siteId: string | null;
          actor?: string | null;
        }>;
      };
      const found = core.events.find(
        (event) => event.kind === "bridge_repaired"
      );
      if (found) {
        repairedEvent = {
          kind: found.kind,
          actorId: found.actorId,
          time: core.elapsedSeconds,
          tick: found.tick,
        };
      }
    }
    expect(repairedEvent).not.toBeNull();
    expect(repairedEvent!.actorId).not.toBe("player");
    // Ordinary work took real simulated time (travel + 6s repair work).
    expect(repairedEvent!.time - damagedAt).toBeGreaterThanOrEqual(6);
    const repaired = runtime.getObservation();
    const repairedCore = repaired.core as {
      graph: { edges: Array<{ id: string; passable: boolean }> };
      ledger: {
        withdrawn: Record<string, number>;
        consumed: Record<string, number>;
        lost: Record<string, number>;
      };
      events: Array<{ kind: string; actorId: string | null; siteId: string | null }>;
    };
    expect(repaired.graph.bridgeOpen).toBe(true);
    expect(
      repairedCore.graph.edges.find((edge) => edge.id === "edge:bridge:10,15")
        ?.passable
    ).toBe(true);
    expect(repairedCore.ledger.withdrawn.materials).toBe(1);
    expect(repairedCore.ledger.consumed.materials).toBe(1);
    expect(repairedCore.ledger.lost).toEqual({});
    expect(
      repairedCore.events.some(
        (event) =>
          event.kind === "work_started" &&
          event.siteId === "bridge:10,15" &&
          event.actorId !== "player"
      )
    ).toBe(true);
    expect(
      repairedCore.events.some(
        (event) =>
          event.kind === "work_completed" &&
          event.siteId === "bridge:10,15" &&
          event.actorId !== "player"
      )
    ).toBe(true);
    expect(placementAt(runtime, 10, 15)?.status).toBe("open");
    expect(runtime.getWorldState().appliedCompletionIds?.length).toBeGreaterThan(0);

    // Unrelated graph edit: raise a block elsewhere while the bridge is open.
    expect(runtime.placeAt(9, 19)).toBe(true);
    const afterEdit = runtime.getObservation();
    expect(afterEdit.graph.bridgeOpen).toBe(true);
    expect(afterEdit.graph.connected).toBe(true);
    expect(
      afterEdit.graph.bridges.find((bridge) => bridge.id === "bridge:10,15")
        ?.open
    ).toBe(true);
    expect(
      (afterEdit.core as typeof repairedCore).graph.edges.find(
        (edge) => edge.id === "edge:bridge:10,15"
      )?.passable
    ).toBe(true);

    expect(store.has(VILLAGE_STORAGE_KEY)).toBe(true);
    const rawSave = store.get(VILLAGE_STORAGE_KEY);
    expect(rawSave).toBeTruthy();
    const parsedSave = parseVillageSave(rawSave);
    expect(parsedSave).not.toBeNull();
    expect(parsedSave!.v).toBe(VILLAGE_SAVE_VERSION);
    expect(parsedSave!.seed).toBe(42);
    expect(parsedSave!.place.appliedCompletionIds?.length).toBeGreaterThan(0);
    const savedMain = parsedSave!.place.placements?.find(
      (placement) => placement.id === "bridge:10,15"
    );
    expect(savedMain?.kind === "bridge" ? savedMain.status : null).toBe(
      "open"
    );
    expect(parsedSave!.edits.map((edit) => edit.type)).toEqual([
      "damageBridge",
      "place",
    ]);

    const beforeReload = afterEdit;
    const beforeReloadCore = beforeReload.core as {
      residents: Array<{ id: string; nodeId: string; task: unknown; carried: unknown }>;
      ledger: unknown;
      stores: unknown;
      graphVersion: number;
      tick: number;
    };
    const reloaded = createVillageRuntime({ seed: 999, simProfile: "logistics-only" });
    const afterReload = reloaded.getObservation();
    expect(afterReload.timeSeconds).toBeCloseTo(beforeReload.timeSeconds, 6);
    expect(afterReload.graph.bridgeOpen).toBe(true);
    expect(afterReload.graph.connected).toBe(true);
    expect(
      afterReload.graph.bridges.find((bridge) => bridge.id === "bridge:10,15")
        ?.open
    ).toBe(true);
    expect(
      afterReload.graph.bridges.some((bridge) => bridge.id === "bridge:10,6")
    ).toBe(true);
    expect(placementAt(reloaded, 10, 15)?.status).toBe("open");
    expect(reloaded.getWorldState().heights.get("10,15")).toBe(1);
    expect(
      (afterReload.core as { graphVersion: number }).graphVersion
    ).toBe(beforeReloadCore.graphVersion);
    expect(
      (afterReload.core as { residents: unknown }).residents
    ).toEqual(beforeReloadCore.residents);
    expect((afterReload.core as { ledger: unknown }).ledger).toEqual(
      beforeReloadCore.ledger
    );
    expect((afterReload.core as { stores: unknown }).stores).toEqual(
      beforeReloadCore.stores
    );
    expect((afterReload.core as { tick: number }).tick).toBe(
      beforeReloadCore.tick
    );

    // Continued deterministic stepping matches the uninterrupted runtime.
    step(runtime, 4);
    step(reloaded, 4);
    const continued = runtime.getObservation();
    const continuedReloaded = reloaded.getObservation();
    expect(continuedReloaded.timeSeconds).toBeCloseTo(
      continued.timeSeconds,
      6
    );
    expect(
      (continuedReloaded.core as { residents: unknown }).residents
    ).toEqual((continued.core as { residents: unknown }).residents);
    expect(
      (continuedReloaded.core as { ledger: unknown }).ledger
    ).toEqual((continued.core as { ledger: unknown }).ledger);

    // Isolated save never touches legacy storage keys.
    expect(store.get("blocks.village.v1")).toBe("legacy-place-sentinel");
    expect(store.get("blocks.village.v1.sim")).toBe("legacy-sim-sentinel");
    expect([...store.keys()].sort()).toEqual([
      "blocks.village.v1",
      "blocks.village.v1.sim",
      "blocks.village.v2",
    ]);
  });

  it("keeps the ordered edit log when a restored runtime is immediately disposed and recreated", () => {
    const store = installFakeStorage({
      "blocks.village.v1": "legacy-place-sentinel",
      "blocks.village.v1.sim": "legacy-sim-sentinel",
    });
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    step(runtime, 8);
    expect(runtime.damageBridgeAt(10, 15)).toBe(true);
    let repaired = false;
    for (let index = 0; index < 1200 && !repaired; index += 1) {
      runtime.advance(0.02);
      const core = runtime.getObservation().core as {
        events: Array<{ kind: string }>;
      };
      repaired = core.events.some((event) => event.kind === "bridge_repaired");
    }
    expect(repaired).toBe(true);
    expect(runtime.placeAt(16, 6)).toBe(true);
    const beforeDispose = runtime.getObservation();
    const beforeCore = beforeDispose.core as {
      tick: number;
      residents: unknown;
      ledger: unknown;
      stores: unknown;
    };
    expect(beforeDispose.graph.bridgeOpen).toBe(true);
    expect(
      beforeDispose.graph.bridges.find((bridge) => bridge.id === "bridge:10,15")
        ?.open
    ).toBe(true);
    expect(runtime.getWorld().getHeight(16, 6)).toBe(1);

    const savedBefore = parseVillageSave(store.get(VILLAGE_STORAGE_KEY));
    expect(savedBefore?.edits.map((edit) => edit.type)).toEqual([
      "damageBridge",
      "place",
    ]);

    // React StrictMode mounts, disposes, then remounts the restored runtime.
    const restored = createVillageRuntime({ seed: 999, simProfile: "logistics-only" });
    restored.dispose();
    const savedAfterDispose = parseVillageSave(
      store.get(VILLAGE_STORAGE_KEY)
    );
    expect(savedAfterDispose).not.toBeNull();
    expect(savedAfterDispose!.edits).toEqual(savedBefore!.edits);
    expect(savedAfterDispose!.tick).toBe(savedBefore!.tick);
    expect(savedAfterDispose!.place.appliedCompletionIds).toEqual(
      savedBefore!.place.appliedCompletionIds
    );

    const recreated = createVillageRuntime({ seed: 999, simProfile: "logistics-only" });
    const afterRecreate = recreated.getObservation();
    expect(afterRecreate.timeSeconds).toBeCloseTo(
      beforeDispose.timeSeconds,
      6
    );
    expect(afterRecreate.graph.bridgeOpen).toBe(true);
    expect(afterRecreate.graph.connected).toBe(true);
    expect(
      afterRecreate.graph.bridges.find((bridge) => bridge.id === "bridge:10,15")
        ?.open
    ).toBe(true);
    expect(recreated.getWorld().getHeight(16, 6)).toBe(1);
    const afterCore = afterRecreate.core as typeof beforeCore;
    expect(afterCore.tick).toBe(beforeCore.tick);
    expect(afterCore.residents).toEqual(beforeCore.residents);
    expect(afterCore.ledger).toEqual(beforeCore.ledger);
    expect(afterCore.stores).toEqual(beforeCore.stores);

    recreated.dispose();
    expect(
      parseVillageSave(store.get(VILLAGE_STORAGE_KEY))!.edits
    ).toEqual(savedBefore!.edits);
    expect(store.get("blocks.village.v1")).toBe("legacy-place-sentinel");
    expect(store.get("blocks.village.v1.sim")).toBe("legacy-sim-sentinel");
  });

  it("keeps a restored demolition edit across immediate dispose and recreation", () => {
    const store = installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    expect(runtime.demolishBridgeAt(10, 15)).toBe(true);
    const beforeDispose = runtime.getObservation();
    const savedBefore = parseVillageSave(store.get(VILLAGE_STORAGE_KEY));
    expect(savedBefore?.edits.map((edit) => edit.type)).toEqual([
      "demolishBridge",
    ]);

    const restored = createVillageRuntime({ seed: 999, simProfile: "logistics-only" });
    expect(
      restored.getObservation().graph.bridges.some(
        (bridge) => bridge.id === "bridge:10,15"
      )
    ).toBe(false);
    restored.dispose();
    const savedAfterDispose = parseVillageSave(
      store.get(VILLAGE_STORAGE_KEY)
    );
    expect(savedAfterDispose?.edits).toEqual(savedBefore!.edits);
    expect(savedAfterDispose?.tick).toBe(savedBefore!.tick);

    const recreated = createVillageRuntime({ seed: 999, simProfile: "logistics-only" });
    const afterRecreate = recreated.getObservation();
    expect(afterRecreate.timeSeconds).toBeCloseTo(
      beforeDispose.timeSeconds,
      6
    );
    expect(
      afterRecreate.graph.bridges.some(
        (bridge) => bridge.id === "bridge:10,15"
      )
    ).toBe(false);
    expect(
      (afterRecreate.core as { sites: Array<{ id: string; kind: string }> }).sites.some(
        (site) => site.id === "bridge:10,15"
      )
    ).toBe(false);
    expect(
      (afterRecreate.core as { sites: Array<{ id: string; kind: string }> }).sites.some(
        (site) => site.id === "bridge:10,6" && site.kind === "bridge"
      )
    ).toBe(true);
    expect(recreated.getWorld().getHeight(10, 15)).toBe(0);
    expect(
      parseVillageSave(store.get(VILLAGE_STORAGE_KEY))!.edits.map(
        (edit) => edit.type
      )
    ).toEqual(["demolishBridge"]);
  });

  it("falls back to a clean fresh runtime and empty edit log when replay fails", () => {
    const store = installFakeStorage({
      [VILLAGE_STORAGE_KEY]: JSON.stringify({
        v: 2,
        seed: 42,
        tick: 12,
        pendingSeconds: 0,
        place: JSON.parse(
          JSON.stringify({
            v: 1,
            seed: 42,
            heights: [],
            terrainOverrides: [],
            trees: [],
          })
        ),
        edits: [
          {
            atTick: 4,
            type: "damageBridge",
            placementId: "bridge:does-not-exist",
          },
        ],
      }),
    });
    const runtime = createVillageRuntime({ seed: 999, simProfile: "logistics-only" });
    const observation = runtime.getObservation();
    expect(observation.timeSeconds).toBe(0);
    expect(observation.graph.bridgeOpen).toBe(true);
    expect(observation.graph.connected).toBe(true);
    expect(runtime.getWorld().getHeight(16, 6)).toBe(0);
    expect((observation.core as { tick: number }).tick).toBe(0);
    runtime.dispose();
    const fallbackSave = parseVillageSave(
      store.get(VILLAGE_STORAGE_KEY)
    );
    expect(fallbackSave).not.toBeNull();
    expect(fallbackSave!.edits).toEqual([]);
    expect(fallbackSave!.tick).toBe(0);
    expect(fallbackSave!.seed).toBe(999);

    const recreated = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    const recreatedObservation = recreated.getObservation();
    expect(recreatedObservation.timeSeconds).toBe(0);
    expect(recreatedObservation.graph.bridgeOpen).toBe(true);
    expect(
      (recreatedObservation.core as { tick: number }).tick
    ).toBe(0);
  });

  it("restores very long sessions from the place snapshot without replay-stepping the full clock", () => {
    const store = installFakeStorage();
    const highTick = MAX_VILLAGE_RESTORE_SIM_STEPS + 50_000;
    const baseRuntime = createVillageRuntime({ seed: 42, simWorker: false });
    baseRuntime.persist();
    const baseSim = parseVillageSave(store.get(VILLAGE_STORAGE_KEY)!)!.sim!;
    baseRuntime.dispose({ persist: false });
    const save: VillageSaveV2 = {
      v: VILLAGE_SAVE_VERSION,
      seed: 42,
      layout: "cliffside-harbor",
      tick: highTick,
      pendingSeconds: 0,
      edits: [],
      place: serializeVillagePlaceSnapshot(createVillageWorld(42).getState()),
      sim: { ...baseSim, tick: highTick, elapsedSeconds: highTick * 0.02 },
    };
    store.set(VILLAGE_STORAGE_KEY, serializeVillageSave(save));
    const started = performance.now();
    const runtime = createVillageRuntime({
      seed: 42,
      replayEditsOnLoad: false,
    });
    expect(performance.now() - started).toBeLessThan(2_500);
    const core = runtime.getObservation().core as { tick: number };
    expect(core.tick).toBe(highTick);
    expect(runtime.getObservation().timeSeconds).toBeCloseTo(
      highTick * 0.02,
      5
    );
    runtime.dispose();
  });

  it("keeps damage and demolition distinct, and reload never re-elects the upper crossing", () => {
    const store = installFakeStorage({
      "blocks.village.v1": "legacy-place-sentinel",
    });
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    expect(runtime.damageBridgeAt(10, 15)).toBe(true);
    const damaged = runtime.getObservation();
    expect(
      (damaged.core as { sites: Array<{ id: string; kind: string }> }).sites.some(
        (site) => site.id === "bridge:10,15" && site.kind === "bridge"
      )
    ).toBe(true);
    expect(runtime.demolishBridgeAt(10, 15)).toBe(true);
    const demolished = runtime.getObservation();
    expect(
      demolished.graph.bridges.some(
        (bridge) => bridge.id === "bridge:10,15"
      )
    ).toBe(false);
    expect(
      (demolished.core as { sites: Array<{ id: string }> }).sites.some(
        (site) => site.id === "bridge:10,15"
      )
    ).toBe(false);
    expect(
      (
        demolished.core as {
          graph: { edges: Array<{ kind: string; id: string }> };
        }
      ).graph.edges.some((edge) => edge.id === "edge:bridge:10,15")
    ).toBe(false);
    expect(
      demolished.graph.bridges.some((bridge) => bridge.id === "bridge:10,6")
    ).toBe(true);

    const reloaded = createVillageRuntime({ seed: 999, simProfile: "logistics-only" });
    const afterReload = reloaded.getObservation();
    expect(
      afterReload.graph.bridges.some(
        (bridge) => bridge.id === "bridge:10,15"
      )
    ).toBe(false);
    expect(
      (afterReload.core as { sites: Array<{ id: string }> }).sites.some(
        (site) => site.id === "bridge:10,15"
      )
    ).toBe(false);
    expect(
      afterReload.graph.bridges.some((bridge) => bridge.id === "bridge:10,6")
    ).toBe(true);
    expect(store.has(VILLAGE_STORAGE_KEY)).toBe(true);
    expect(store.get("blocks.village.v1")).toBe("legacy-place-sentinel");
  });

  it("runs emergent smart objects, drives and land history in the default living profile", () => {
    const store = installFakeStorage({
      "blocks.village.v1": "legacy-place-sentinel",
    });

    const baseline = createVillageRuntime({
      seed: 42,
      simProfile: "logistics-only",
    });
    const baselineObservation = baseline.getObservation();
    expect(baseline.getEmergentEnabled?.()).toBe(false);
    expect(
      baselineObservation.residents.every(
        (resident) => resident.drives === undefined
      )
    ).toBe(true);
    const baselineSites = (
      baselineObservation.core as {
        sites: Array<{ id: string; kind: string; nodeIds: string[] }>;
      }
    ).sites;
    expect(
      baselineSites.some(
        (site) => site.kind === "hearth" || site.kind === "berry_grove"
      )
    ).toBe(false);

    const living = createVillageRuntime({ seed: 42 });
    expect(living.getEmergentEnabled?.()).toBe(true);
    expect(living.getEcosystemEnabled?.()).toBe(true);
    expect(living.getLandscapeEnabled?.()).toBe(true);

    const emergentObservation = living.getObservation();
    const emergentCore = emergentObservation.core as {
      sites: Array<{ id: string; kind: string; nodeIds: string[] }>;
      graph: { nodes: string[] };
      landHistory?: unknown;
      residents: Array<{ drives?: Record<string, number> }>;
    };
    expect(emergentCore.landHistory).toBeTruthy();
    expect(
      emergentCore.residents.every(
        (resident) =>
          resident.drives !== undefined &&
          typeof resident.drives.hunger === "number"
      )
    ).toBe(true);
    expect(
      emergentObservation.residents.every(
        (resident) =>
          resident.drives !== undefined &&
          typeof resident.drives.hunger === "number"
      )
    ).toBe(true);

    const graphNodes = new Set(emergentCore.graph.nodes);
    const hearth = emergentCore.sites.find((site) => site.kind === "hearth");
    const berryGrove = emergentCore.sites.find(
      (site) => site.kind === "berry_grove"
    );
    expect(hearth).toBeTruthy();
    expect(berryGrove).toBeTruthy();
    expect(graphNodes.has(hearth!.nodeIds[0]!)).toBe(true);
    expect(graphNodes.has(berryGrove!.nodeIds[0]!)).toBe(true);
    const berrySite = emergentObservation.workSites.find(
      (site) => site.kind === "berry_grove"
    );
    const storeSite = emergentObservation.workSites.find(
      (site) => site.kind === "storehouse" || site.kind === "store"
    );
    expect(berrySite).toBeTruthy();
    expect(storeSite).toBeTruthy();
    const berryDistance =
      Math.abs(berrySite!.cell.x - storeSite!.cell.x) +
      Math.abs(berrySite!.cell.z - storeSite!.cell.z);
    expect(berryDistance).toBeGreaterThanOrEqual(4);
    expect(berryDistance).toBeLessThanOrEqual(12);
    expect(
      emergentObservation.workSites.some((site) => site.kind === "hearth")
    ).toBe(true);
    expect(
      emergentObservation.workSites.some(
        (site) => site.kind === "berry_grove"
      )
    ).toBe(true);
    // Deterministic injection from the same layout/seed.
    const repeated = createVillageRuntime({ seed: 42 });
    const repeatedSites = (
      repeated.getObservation().core as {
        sites: Array<{ id: string; kind: string; nodeIds: string[] }>;
      }
    ).sites;
    expect(
      repeatedSites.find((site) => site.kind === "hearth")?.nodeIds
    ).toEqual(hearth!.nodeIds);
    expect(
      repeatedSites.find((site) => site.kind === "berry_grove")?.nodeIds
    ).toEqual(berryGrove!.nodeIds);

    living.persist();
    expect(store.has(VILLAGE_STORAGE_KEY)).toBe(true);
    const saved = parseVillageSave(store.get(VILLAGE_STORAGE_KEY));
    expect(saved?.emergent).toBe(true);
    expect(saved?.landscape).toBe(true);
    expect(store.get("blocks.village.v1")).toBe("legacy-place-sentinel");
  });
});
