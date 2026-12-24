import { afterEach, describe, expect, it, vi } from "vitest";

import { createVillageRuntime } from "../runtime";
import { VILLAGE_STORAGE_KEY } from "../save";

function installFakeStorage(): Map<string, string> {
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
    },
  });
  return store;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function enclosedResident(
  runtime: ReturnType<typeof createVillageRuntime>
): {
  readonly id: string;
  readonly x: number;
  readonly z: number;
} | null {
  const initial = runtime.getObservation();
  for (const resident of initial.residents) {
    const cell = { x: Math.round(resident.x), z: Math.round(resident.z) };
    const neighbors = [
      { x: cell.x + 1, z: cell.z },
      { x: cell.x - 1, z: cell.z },
      { x: cell.x, z: cell.z + 1 },
      { x: cell.x, z: cell.z - 1 },
    ];
    const placeable = neighbors.every(
      (neighbor) =>
        runtime.previewStructure("cottage", neighbor).errors.length === 0
    );
    if (placeable) {
      return { id: resident.id, x: cell.x, z: cell.z };
    }
  }
  return null;
}

describe("resident enclosure", () => {
  it("moves a resident out when four new cottages close every exit around them", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({
      seed: 42,
      replayEditsOnLoad: false,
    });
    const trapped = enclosedResident(runtime);
    expect(trapped).not.toBeNull();
    const target = trapped!;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      expect(
        runtime.placeStructure("cottage", {
          x: target.x + dx,
          z: target.z + dz,
        })
      ).toBe(true);
    }

    const after = runtime.getObservation();
    const resident = after.residents.find((entry) => entry.id === target.id)!;
    expect(
      Math.round(resident.x) === target.x &&
        Math.round(resident.z) === target.z
    ).toBe(false);
    const core = after.core as {
      events?: Array<{ kind: string; actorId?: string | null }>;
    };
    expect(
      core.events?.some(
        (event) =>
          event.kind === "resident_relocated" && event.actorId === target.id
      )
    ).toBe(true);

    let resumed = false;
    for (let step = 0; step < 500; step += 1) {
      runtime.advance(0.02);
      const current = runtime
        .getObservation()
        .residents.find((entry) => entry.id === target.id)!;
      if (current.moving || current.taskKind !== "idle") {
        resumed = true;
        break;
      }
    }
    expect(resumed).toBe(true);
  });

  it("heals a pre-existing saved simulation where a resident is already sealed in", () => {
    const storage = installFakeStorage();
    const runtime = createVillageRuntime({
      seed: 42,
      replayEditsOnLoad: false,
    });
    const trapped = enclosedResident(runtime);
    expect(trapped).not.toBeNull();
    const target = trapped!;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      expect(
        runtime.placeStructure("cottage", {
          x: target.x + dx,
          z: target.z + dz,
        })
      ).toBe(true);
    }
    const saved = JSON.parse(
      storage.get(VILLAGE_STORAGE_KEY) ?? "{}"
    ) as {
      sim?: {
        residents?: Array<{
          id: string;
          nodeId: string;
          homeNodeId: string;
          task?: unknown;
          travel?: unknown;
          pendingCauseEventId?: unknown;
        }>;
      };
    };
    const savedResident = saved.sim?.residents?.find(
      (resident) => resident.id === target.id
    );
    expect(savedResident).toBeDefined();
    savedResident!.nodeId = `cell:${target.x},${target.z}`;
    savedResident!.homeNodeId = `cell:${target.x},${target.z}`;
    savedResident!.task = { kind: "idle", reason: "no_food_available" };
    savedResident!.travel = null;
    savedResident!.pendingCauseEventId = null;
    storage.set(VILLAGE_STORAGE_KEY, JSON.stringify(saved));

    const reloaded = createVillageRuntime({
      seed: 42,
      replayEditsOnLoad: false,
    });
    const resident = reloaded
      .getObservation()
      .residents.find((entry) => entry.id === target.id)!;
    expect(
      Math.round(resident.x) === target.x &&
        Math.round(resident.z) === target.z
    ).toBe(false);
    let resumed = false;
    for (let step = 0; step < 500; step += 1) {
      reloaded.advance(0.02);
      const current = reloaded
        .getObservation()
        .residents.find((entry) => entry.id === target.id)!;
      if (current.moving || current.taskKind !== "idle") {
        resumed = true;
        break;
      }
    }
    expect(resumed).toBe(true);
  });
});
