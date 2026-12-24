import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveVillageEnvironment, type VillagePlace } from "../environment";
import {
  createStructurePlacement,
  type GridCell,
  type StructurePlacementKind,
} from "../placements";
import { createVillageRuntime } from "../runtime";

function installFakeStorage(): void {
  const store = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function findPlaceableCell(
  runtime: ReturnType<typeof createVillageRuntime>,
  kind: StructurePlacementKind,
  used: Set<string> = new Set()
): GridCell {
  const state = runtime.getWorldState();
  for (let z = 0; z < state.size; z += 1) {
    for (let x = 0; x < state.size; x += 1) {
      const key = `${x},${z}`;
      if (used.has(key)) continue;
      const terrain = state.terrain[z]?.[x];
      if (!terrain) continue;
      if (kind === "garden") {
        if (terrain.kind !== "meadow" && terrain.kind !== "bank") continue;
      } else if (terrain.kind === "water" || terrain.kind === "cliff") {
        continue;
      }
      const preview = runtime.previewStructure(kind, { x, z });
      if (preview.placement && preview.errors.length === 0) {
        return { x, z };
      }
    }
  }
  throw new Error(`No placeable cell for ${kind}`);
}

describe("buildExplicitPlan civic and housing evolution", () => {
  it("materializes every civic trade as a ResolvedBuilding with structureKind", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42 });
    const civicKinds = [
      "workshop",
      "bakery",
      "boathouse",
      "mill",
      "smokehouse",
      "kiln",
    ] as const;
    for (const kind of civicKinds) {
      const cell = findPlaceableCell(runtime, kind);
      expect(runtime.placeStructure(kind, cell), kind).toBe(true);
      const building = runtime
        .getEnvironment()
        .plan.buildings.find(
          (candidate) =>
            candidate.x === cell.x && candidate.z === cell.z
        );
      expect(building, kind).toMatchObject({
        x: cell.x,
        z: cell.z,
        kind,
        structureKind: kind,
        placementId: `${kind}:${cell.x},${cell.z}`,
        id: `${kind}-${cell.x}-${cell.z}`,
      });
    }
  });

  it("derives cottage housingTier from explicit placement upgrades", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42 });
    const used = new Set<string>();
    for (const upgrade of ["lodge", "inn"] as const) {
      const cell = findPlaceableCell(runtime, "cottage", used);
      used.add(`${cell.x},${cell.z}`);
      const preview = runtime.previewStructure("cottage", cell);
      expect(preview.errors).toEqual([]);
      const placement = createStructurePlacement({
        id: `cottage-${upgrade}`,
        kind: "cottage",
        cell,
        approach: preview.placement!.approach,
        facing: preview.placement!.facing,
        upgrade,
      });
      const state = runtime.getWorldState();
      const place: VillagePlace = {
        ...state,
        revision: (state.revision ?? 0) + 1,
        placements: [...(state.placements ?? []), placement],
      };
      const resolved = resolveVillageEnvironment(place);
      expect(resolved.errors, upgrade).toEqual([]);
      const building = resolved.plan.buildings.find(
        (candidate) => candidate.x === cell.x && candidate.z === cell.z
      );
      expect(building, upgrade).toMatchObject({
        kind: "cottage",
        structureKind: "cottage",
        placementId: `cottage-${upgrade}`,
        housingTier: upgrade,
      });
    }
  });
});
