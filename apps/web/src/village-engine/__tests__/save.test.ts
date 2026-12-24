import { afterEach, describe, expect, it, vi } from "vitest";

import {
  MAX_VILLAGE_SAVE_TICK,
  VILLAGE_SAVE_VERSION,
  VILLAGE_STORAGE_KEY,
  beginVillageFreshStart,
  loadVillageSave,
  parseVillageSave,
  serializeVillagePlaceSnapshot,
  serializeVillageSave,
  villageStorageKeyFor,
  type VillageSaveV2,
} from "../save";
import { createVillageRuntime } from "../runtime";
import { createBridgePlacement } from "../placements";
import { createVillageWorld } from "../world";
import type { VillageSimState } from "@blocks/core";

function placeSnapshot(
  seed = 42,
  layout: "cliffside-harbor" | "open-water" = "cliffside-harbor"
) {
  return serializeVillagePlaceSnapshot(
    createVillageWorld(seed, layout).getState()
  );
}

function simSnapshot(
  seed = 42,
  layout: "cliffside-harbor" | "open-water" = "cliffside-harbor",
  tick = 0
): VillageSimState {
  const prevWindow = (globalThis as { window?: unknown }).window;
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
    sessionStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
  });
  try {
    const runtime = createVillageRuntime({ seed, layout, simWorker: false });
    try {
      for (let i = 0; i < tick; i += 1) {
        runtime.advance(0.02);
      }
      runtime.persist();
      const loaded = loadVillageSave(layout);
      if (!loaded?.sim) throw new Error("expected persisted sim snapshot");
      return loaded.sim;
    } finally {
      runtime.dispose({ persist: false });
    }
  } finally {
    if (prevWindow === undefined) {
      vi.unstubAllGlobals();
    } else {
      vi.stubGlobal("window", prevWindow);
    }
  }
}

describe("village isolated save", () => {
  it("uses a key distinct from legacy village storage and round-trips v2", () => {
    expect(VILLAGE_STORAGE_KEY).not.toBe("blocks.village.v1");
    expect(VILLAGE_STORAGE_KEY).not.toBe("blocks.village.v1.sim");
    const placement = createBridgePlacement({
      cell: { x: 10, z: 15 },
      endpoints: [
        { x: 9, z: 15 },
        { x: 11, z: 15 },
      ],
      variant: "rope",
      status: "damaged",
    });
    const save: VillageSaveV2 = {
      v: VILLAGE_SAVE_VERSION,
      seed: 42,
      layout: "cliffside-harbor",
      tick: 400,
      pendingSeconds: 0.01,
      edits: [
        { atTick: 100, type: "damageBridge", placementId: "bridge:10,15" },
        { atTick: 200, type: "undo" },
        {
          atTick: 300,
          type: "placeBridge",
          placement,
        },
        { atTick: 350, type: "demolishBridge", placementId: "bridge:10,6" },
        {
          atTick: 360,
          type: "paint",
          x: 10,
          z: 19,
          kind: "meadow",
        },
      ],
      place: placeSnapshot(),
      sim: simSnapshot(42, "cliffside-harbor", 400),
    };
    const raw = serializeVillageSave(save);
    const parsed = parseVillageSave(raw);
    expect(parsed).toEqual(save);
    expect(parsed?.place.placements?.length).toBeGreaterThan(0);
    expect(parsed?.place.revision).toBe(0);
    expect(parsed?.place.appliedCompletionIds).toEqual([]);
  });

  it("fresh start prevents dispose from rewriting a cleared save on reload", () => {
    const save: VillageSaveV2 = {
      v: VILLAGE_SAVE_VERSION,
      seed: 42,
      layout: "cliffside-harbor",
      tick: 500,
      pendingSeconds: 0,
      edits: [],
      place: placeSnapshot(),
      sim: simSnapshot(42, "cliffside-harbor", 500),
    };
    const store = new Map([
      [VILLAGE_STORAGE_KEY, serializeVillageSave(save)],
    ]);
    const sessionStore = new Map<string, string>();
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
      sessionStorage: {
        getItem: (key: string) => sessionStore.get(key) ?? null,
        setItem: (key: string, value: string) => {
          sessionStore.set(key, value);
        },
        removeItem: (key: string) => {
          sessionStore.delete(key);
        },
      },
    });
    try {
      const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
      for (let index = 0; index < 20; index += 1) {
        runtime.advance(1);
      }
      runtime.persist();
      expect(loadVillageSave("cliffside-harbor")?.tick).toBeGreaterThan(0);
      beginVillageFreshStart("cliffside-harbor");
      expect(store.has(VILLAGE_STORAGE_KEY)).toBe(false);
      runtime.dispose();
      expect(store.has(VILLAGE_STORAGE_KEY)).toBe(false);
      const reloaded = createVillageRuntime({
        seed: 42,
        simProfile: "logistics-only",
      });
      reloaded.persist();
      const after = loadVillageSave("cliffside-harbor");
      expect(after?.tick ?? 0).toBeLessThan(5);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps durable layout identity and distinct isolated storage keys", () => {
    expect(villageStorageKeyFor()).toBe(VILLAGE_STORAGE_KEY);
    expect(villageStorageKeyFor("cliffside-harbor")).toBe(VILLAGE_STORAGE_KEY);
    const waterKey = villageStorageKeyFor("open-water");
    expect(waterKey).not.toBe(VILLAGE_STORAGE_KEY);
    expect(waterKey).not.toBe("blocks.village.v1");
    expect(waterKey).not.toBe("blocks.village.v1.sim");
    expect(villageStorageKeyFor("atlantis")).toBe(VILLAGE_STORAGE_KEY);

    const save: VillageSaveV2 = {
      v: VILLAGE_SAVE_VERSION,
      seed: 42,
      layout: "open-water",
      tick: 0,
      pendingSeconds: 0,
      edits: [],
      place: placeSnapshot(42, "open-water"),
      sim: simSnapshot(42, "open-water", 0),
    };
    expect(parseVillageSave(serializeVillageSave(save))).toEqual(save);
    expect(
      parseVillageSave({ ...save, layout: "atlantis" } as unknown)
    ).toBeNull();
  });

  it("persists v3 saves with the simulation sidecar and restores census on reload", () => {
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
      sessionStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
      },
    });
    try {
      const runtime = createVillageRuntime({ seed: 42, simWorker: false });
      for (let index = 0; index < 2_500; index += 1) {
        runtime.advance(0.02);
      }
      const before = runtime.getObservation();
      const beforePopulation =
        (before.core as { population?: { census?: number } }).population
          ?.census ?? before.residents.length;
      expect(beforePopulation).toBeGreaterThan(8);
      runtime.persist();
      const raw = store.get(VILLAGE_STORAGE_KEY);
      expect(raw).toBeTruthy();
      const parsed = parseVillageSave(raw);
      expect(parsed?.v).toBe(VILLAGE_SAVE_VERSION);
      expect(parsed?.sim?.residents.length).toBe(before.residents.length);
      expect(parsed?.sim?.population?.census).toBe(beforePopulation);
      expect(loadVillageSave("cliffside-harbor")?.sim?.population?.census).toBe(
        beforePopulation
      );
      runtime.dispose({ persist: false });
      expect(loadVillageSave("cliffside-harbor")?.sim?.population?.census).toBe(
        beforePopulation
      );
      const reloaded = createVillageRuntime({
        seed: 99,
        replayEditsOnLoad: false,
        simWorker: false,
      });
      const after = reloaded.getObservation();
      const afterCore = after.core as {
        tick: number;
        population?: { census?: number };
      };
      expect(afterCore.tick).toBe(parsed!.tick);
      const afterPopulation =
        afterCore.population?.census ?? after.residents.length;
      expect(afterPopulation).toBe(beforePopulation);
      expect(after.residents.length).toBe(before.residents.length);
      reloaded.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects other versions, malformed edits, and legacy-shaped payloads", () => {
    const valid: VillageSaveV2 = {
      v: VILLAGE_SAVE_VERSION,
      seed: 42,
      tick: 0,
      pendingSeconds: 0,
      edits: [],
      place: placeSnapshot(),
      sim: simSnapshot(42, "cliffside-harbor", 0),
    };
    const invalid: unknown[] = [
      "",
      "not json",
      null,
      [],
      { ...valid, v: 1 },
      { ...valid, v: 2 },
      { ...valid, v: 4 },
      {
        v: VILLAGE_SAVE_VERSION,
        seed: 42,
        tick: 0,
        pendingSeconds: 0,
        edits: [],
        place: placeSnapshot(),
      },
      { ...valid, seed: "42" },
      { ...valid, tick: -1 },
      { ...valid, tick: MAX_VILLAGE_SAVE_TICK + 1 },
      { ...valid, pendingSeconds: -1 },
      { ...valid, place: null },
      { ...valid, place: { v: 1, seed: 42 } },
      { ...valid, edits: [{ atTick: 1, type: "erase", x: 0, z: 0 }] },
      {
        ...valid,
        edits: [{ atTick: 1, type: "damageBridge", placementId: "" }],
      },
      { ...valid, edits: [{ atTick: 1, type: "unknown" }] },
      {
        ...valid,
        edits: [{ atTick: 1, type: "paint", x: 0, z: 0, kind: "lava" }],
      },
      { ...valid, edits: [{ atTick: 5, type: "undo" }], tick: 4 },
    ];
    for (const payload of invalid) {
      expect(parseVillageSave(payload)).toBeNull();
    }
    expect(parseVillageSave({ v: 1, seed: 42, heights: [] })).toBeNull();
  });

  it("rejects a place snapshot whose seed or layout disagrees with the save header", () => {
    const place = placeSnapshot();
    expect(
      parseVillageSave({
        v: VILLAGE_SAVE_VERSION,
        seed: 7,
        layout: "cliffside-harbor",
        tick: 0,
        pendingSeconds: 0,
        edits: [],
        place,
        sim: simSnapshot(7, "cliffside-harbor", 0),
      })
    ).toBeNull();
    expect(
      parseVillageSave({
        v: VILLAGE_SAVE_VERSION,
        seed: 42,
        layout: "open-water",
        tick: 0,
        pendingSeconds: 0,
        edits: [],
        place,
        sim: simSnapshot(42, "open-water", 0),
      })
    ).toBeNull();
  });
});
