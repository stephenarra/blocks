import { afterEach, describe, expect, it, vi } from "vitest";

import type { VillageBridgePreview } from "../sceneTypes";
import { createVillageRuntime } from "../runtime";
import { resolveVillageScenePlan } from "../scenePlan";
import { findVillageRoute } from "@blocks/core";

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

function sceneBridgeAt(
  runtime: ReturnType<typeof createVillageRuntime>,
  x: number,
  z: number
) {
  const plan = resolveVillageScenePlan(
    runtime.getWorldState(),
    runtime.getEnvironment()
  );
  return plan.buildings.find(
    (building) => building.kind === "bridge" && building.x === x && building.z === z
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("village environment placement runtime", () => {
  it("previews, validates and commits a fresh bridge over new water with shared scene/graph geometry", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    const preview: VillageBridgePreview = runtime.previewBridge(
      { x: 10, z: 19 },
      { variant: "stone" }
    );
    expect(preview.errors).toEqual([]);
    expect(preview.placement).not.toBeNull();
    expect(preview.endpoints).not.toBeNull();
    expect(preview.placement?.variant).toBe("stone");
    expect(preview.placement?.visualAssetId).toBe("bridge-stone");
    expect(preview.placement?.span).toBeCloseTo(1.22, 9);
    expect(preview.placement?.endpointNodeIds).toEqual(
      [...preview.placement!.endpointNodeIds].sort()
    );

    expect(
      runtime.placeBridge(
        { x: 10, z: 19 },
        { variant: "stone", endpoints: preview.endpoints! }
      )
    ).toBe(true);
    const placement = placementAt(runtime, 10, 19);
    expect(placement).toMatchObject({
      id: "bridge:10,19",
      kind: "bridge",
      variant: "stone",
      status: "open",
    });
    expect(placement?.endpoints).toEqual(preview.placement?.endpointCells);
    expect(runtime.getWorld().getHeight(10, 19)).toBe(1);

    const observation = runtime.getObservation();
    const bridgeView = observation.graph.bridges.find(
      (bridge) => bridge.id === "bridge:10,19"
    );
    expect(bridgeView).toMatchObject({
      placementId: "bridge:10,19",
      variant: "stone",
      visualAssetId: "bridge-stone",
      status: "open",
      open: true,
    });
    expect(bridgeView?.yaw).toBeCloseTo(preview.placement!.yaw, 9);
    expect(bridgeView?.span).toBeCloseTo(preview.placement!.span, 9);
    expect(bridgeView?.endpointCells).toEqual(
      preview.placement!.endpointCells
    );

    const core = observation.core as {
      graph: { edges: Array<{ id: string; kind: string; passable: boolean }> };
      sites: Array<{ id: string; kind: string; rule: { type: string } }>;
    };
    expect(
      core.graph.edges.find((edge) => edge.id === "edge:bridge:10,19")
    ).toMatchObject({ kind: "bridge", passable: true });
    expect(
      core.sites.find((site) => site.id === "bridge:10,19")
    ).toMatchObject({ kind: "bridge", rule: { type: "repair_edge" } });

    const sceneBridge = sceneBridgeAt(runtime, 10, 19);
    expect(sceneBridge?.bridge).toMatchObject({
      placementId: "bridge:10,19",
      variant: "stone",
      visualAssetId: preview.placement!.visualAssetId,
      status: "open",
    });
    expect(sceneBridge?.bridge?.yaw).toBeCloseTo(preview.placement!.yaw, 9);
    expect(sceneBridge?.bridge?.span).toBeCloseTo(preview.placement!.span, 9);
  });

  it("rejects invalid preview/commit candidates and never turns block edits into bridges", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    const initialBridgeCount = runtime.getObservation().graph.bridges.length;

    const landPreview = runtime.previewBridge({ x: 9, z: 15 });
    expect(landPreview.placement).toBeNull();
    expect(landPreview.errors.length).toBeGreaterThan(0);
    expect(runtime.placeBridge({ x: 9, z: 15 })).toBe(false);

    const sameEndpoint = runtime.previewBridge(
      { x: 10, z: 19 },
      {
        variant: "rope",
        endpoints: [
          { x: 9, z: 19 },
          { x: 9, z: 19 },
        ],
      }
    );
    expect(sameEndpoint.placement).toBeNull();
    expect(sameEndpoint.errors.map((error) => error.code)).toContain(
      "duplicate_endpoints"
    );
    expect(
      runtime.placeBridge(
        { x: 10, z: 19 },
        {
          variant: "rope",
          endpoints: [
            { x: 9, z: 19 },
            { x: 9, z: 19 },
          ],
        }
      )
    ).toBe(false);

    // A generic block stack on water is not a bridge placement and adds no edge.
    expect(runtime.placeAt(10, 19)).toBe(true);
    expect(placementAt(runtime, 10, 19)).toBeUndefined();
    expect(runtime.getObservation().graph.bridges).toHaveLength(
      initialBridgeCount
    );
    const core = runtime.getObservation().core as {
      graph: { edges: Array<{ id: string }> };
    };
    expect(
      core.graph.edges.some((edge) => edge.id === "edge:bridge:10,19")
    ).toBe(false);
    // No scene bridge is drawn from the water-cell height stack either.
    expect(sceneBridgeAt(runtime, 10, 19)).toBeUndefined();
  });

  it("supports multiple bridge placements as ordinary graph topology with independent damage/demolition", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    const preview = runtime.previewBridge(
      { x: 10, z: 19 },
      { variant: "stone" }
    );
    expect(
      runtime.placeBridge(
        { x: 10, z: 19 },
        { variant: "stone", endpoints: preview.endpoints! }
      )
    ).toBe(true);

    let observation = runtime.getObservation();
    expect(observation.graph.bridges.map((bridge) => bridge.id)).toEqual([
      "bridge:10,6",
      "bridge:10,15",
      "bridge:10,19",
    ]);

    expect(runtime.damageBridgeAt(10, 15)).toBe(true);
    observation = runtime.getObservation();
    expect(
      observation.graph.bridges.map((bridge) => ({
        id: bridge.id,
        open: bridge.open,
      }))
    ).toEqual([
      { id: "bridge:10,6", open: true },
      { id: "bridge:10,15", open: false },
      { id: "bridge:10,19", open: true },
    ]);
    expect(observation.graph.bridgeOpen).toBe(false);

    expect(runtime.demolishBridgeAt(10, 6)).toBe(true);
    observation = runtime.getObservation();
    expect(observation.graph.bridges.map((bridge) => bridge.id)).toEqual([
      "bridge:10,15",
      "bridge:10,19",
    ]);
    const core = observation.core as {
      graph: { edges: Array<{ id: string; passable: boolean }> };
      sites: Array<{ id: string }>;
    };
    expect(core.sites.some((site) => site.id === "bridge:10,6")).toBe(false);
    expect(
      core.graph.edges.some((edge) => edge.id === "edge:bridge:10,6")
    ).toBe(false);
    expect(
      core.graph.edges.find((edge) => edge.id === "edge:bridge:10,15")
        ?.passable
    ).toBe(false);
    expect(
      core.graph.edges.find((edge) => edge.id === "edge:bridge:10,19")
        ?.passable
    ).toBe(true);
  });

  it("consumes a repair completion once, acknowledges it to core, and reloads idempotently", () => {
    const store = installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    step(runtime, 8);
    expect(runtime.damageBridgeAt(10, 15)).toBe(true);
    const damagedObservation = runtime.getObservation();
    const damagedCore = damagedObservation.core as {
      pendingCompletions: unknown[];
      environmentRevision: number;
    };
    expect(damagedCore.pendingCompletions).toEqual([]);
    const revisionAfterDamage = damagedCore.environmentRevision;

    let observation = runtime.getObservation();
    let completionId: string | null = null;
    for (let index = 0; index < 2000; index += 1) {
      runtime.advance(0.02);
      observation = runtime.getObservation();
      const applied = runtime.getWorldState().appliedCompletionIds ?? [];
      if (placementAt(runtime, 10, 15)?.status === "open") {
        completionId = applied[0] ?? null;
        break;
      }
    }
    expect(completionId).toBeTruthy();
    expect(completionId!.startsWith("completion:")).toBe(true);
    expect(placementAt(runtime, 10, 15)?.status).toBe("open");
    const repairedCore = observation.core as {
      pendingCompletions: unknown[];
      environmentRevision: number;
      ledger: {
        withdrawn: Record<string, number>;
        consumed: Record<string, number>;
      };
    };
    expect(repairedCore.pendingCompletions).toEqual([]);
    expect(repairedCore.environmentRevision).toBeGreaterThan(
      revisionAfterDamage
    );
    expect(repairedCore.ledger.withdrawn.materials).toBe(1);
    expect(repairedCore.ledger.consumed.materials).toBe(1);
    expect(runtime.getWorldState().appliedCompletionIds).toEqual([completionId]);

    // Further stepping never re-applies or double-credits the completion.
    step(runtime, 20);
    const afterStepping = runtime.getWorldState();
    expect(afterStepping.appliedCompletionIds).toEqual([completionId]);
    expect(
      (runtime.getObservation().core as typeof repairedCore).ledger.consumed
        .materials
    ).toBe(1);

    const saved = JSON.parse(store.values().next().value as string) as {
      v: number;
      place: {
        placements?: Array<{ id: string; status: string }>;
        revision?: number;
        appliedCompletionIds?: string[];
      };
      edits: Array<{ type: string }>;
    };
    expect(saved.v).toBe(3);
    expect(saved.place.appliedCompletionIds).toEqual([completionId]);
    expect(saved.place.revision).toBe(afterStepping.revision);
    expect(saved.edits.map((edit) => edit.type)).toEqual(["damageBridge"]);

    const beforeReloadCore = runtime.getObservation().core as {
      tick: number;
      residents: unknown;
      ledger: unknown;
      stores: unknown;
      environmentRevision: number;
    };
    const reloaded = createVillageRuntime({ seed: 999, simProfile: "logistics-only" });
    const reloadedObservation = reloaded.getObservation();
    expect(reloadedObservation.timeSeconds).toBeCloseTo(
      runtime.getObservation().timeSeconds,
      6
    );
    expect(reloaded.getWorldState().appliedCompletionIds).toEqual([
      completionId,
    ]);
    expect(reloaded.getWorldState().revision).toBe(afterStepping.revision);
    expect(placementAt(reloaded, 10, 15)?.status).toBe("open");
    const reloadedCore = reloadedObservation.core as typeof beforeReloadCore;
    expect(reloadedCore.tick).toBe(beforeReloadCore.tick);
    expect(reloadedCore.environmentRevision).toBe(
      beforeReloadCore.environmentRevision
    );
    expect(reloadedCore.residents).toEqual(beforeReloadCore.residents);
    expect(reloadedCore.ledger).toEqual(beforeReloadCore.ledger);
    expect(reloadedCore.stores).toEqual(beforeReloadCore.stores);

    step(runtime, 4);
    step(reloaded, 4);
    expect((reloaded.getObservation().core as typeof beforeReloadCore).residents).toEqual(
      (runtime.getObservation().core as typeof beforeReloadCore).residents
    );
    expect(reloaded.getWorldState().appliedCompletionIds).toEqual([
      completionId,
    ]);
  });

  it("persists fresh placement, style, damage and rebuild geometry across isolated save/reload", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    const preview = runtime.previewBridge(
      { x: 10, z: 19 },
      { variant: "stone" }
    );
    expect(
      runtime.placeBridge(
        { x: 10, z: 19 },
        { variant: "stone", endpoints: preview.endpoints! }
      )
    ).toBe(true);
    expect(runtime.damageBridgeAt(10, 19)).toBe(true);
    step(runtime, 2);
    const beforeReload = runtime.getObservation();
    const beforeCore = beforeReload.core as {
      tick: number;
      residents: unknown;
      environmentRevision: number;
      graph: { edges: Array<{ id: string }> };
    };
    expect(
      beforeCore.graph.edges.some((edge) => edge.id === "edge:bridge:10,19")
    ).toBe(true);
    expect(
      placementAt(runtime, 10, 19)?.variant
    ).toBe("stone");
    expect(placementAt(runtime, 10, 19)?.status).toBe("damaged");
    expect(
      beforeReload.graph.bridges.find(
        (bridge) => bridge.id === "bridge:10,19"
      )
    ).toMatchObject({
      variant: "stone",
      visualAssetId: "bridge-stone",
      status: "damaged",
      open: false,
      yaw: preview.placement!.yaw,
      span: preview.placement!.span,
      endpointCells: preview.placement!.endpointCells,
    });

    const reloaded = createVillageRuntime({ seed: 999, simProfile: "logistics-only" });
    const afterReload = reloaded.getObservation();
    expect(afterReload.timeSeconds).toBeCloseTo(beforeReload.timeSeconds, 6);
    expect(placementAt(reloaded, 10, 19)).toEqual(
      placementAt(runtime, 10, 19)
    );
    expect(reloaded.getWorldState().revision).toBe(
      runtime.getWorldState().revision
    );
    expect(
      afterReload.graph.bridges.find(
        (bridge) => bridge.id === "bridge:10,19"
      )
    ).toEqual(
      beforeReload.graph.bridges.find(
        (bridge) => bridge.id === "bridge:10,19"
      )
    );
    const afterCore = afterReload.core as typeof beforeCore;
    expect(afterCore.tick).toBe(beforeCore.tick);
    expect(afterCore.environmentRevision).toBe(beforeCore.environmentRevision);
    expect(afterCore.residents).toEqual(beforeCore.residents);

    // Route through the reloaded fresh crossing exists and rebuild restores it.
    const coreGraph = afterCore as unknown as {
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
    const route = findVillageRoute(
      {
        nodes: coreGraph.graph.nodes.map((id) => ({ id })),
        edges: coreGraph.graph.edges,
      },
      preview.placement!.endpointNodeIds[0],
      preview.placement!.endpointNodeIds[1]
    );
    // Damaged crossing is not passable via its closed bridge edge.
    expect(route?.edgeIds).not.toContain("edge:bridge:10,19");

    let repaired = false;
    for (let index = 0; index < 2000 && !repaired; index += 1) {
      reloaded.advance(0.02);
      repaired = placementAt(reloaded, 10, 19)?.status === "open";
    }
    expect(repaired).toBe(true);
    expect(
      (reloaded.getWorldState().appliedCompletionIds ?? []).length
    ).toBeGreaterThan(0);
    expect(
      reloaded.getObservation().graph.bridges.find(
        (bridge) => bridge.id === "bridge:10,19"
      )
    ).toMatchObject({ variant: "stone", status: "open", open: true });
    const reloadedAgain = createVillageRuntime({ seed: 999, simProfile: "logistics-only" });
    expect(placementAt(reloadedAgain, 10, 19)?.status).toBe("open");
    expect(reloadedAgain.getWorldState().appliedCompletionIds).toEqual(
      reloaded.getWorldState().appliedCompletionIds
    );
  });
});
