import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  createSettingsDefinition,
  createSettingsStore,
  SettingsValidationError,
  villageSettingsDefinition,
  VILLAGE_SETTINGS_DEFAULTS,
  VILLAGE_SETTINGS_STORAGE_KEY,
  VILLAGE_SETTINGS_VERSION,
  VillageSettingsSchema,
  type SettingsStorage,
} from "../settings";

const createMemoryStorage = (): SettingsStorage & {
  data: Map<string, string>;
} => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
};

describe("experience settings definitions", () => {
  it("validates Village settings defaults", () => {
    expect(VILLAGE_SETTINGS_STORAGE_KEY).toBe("blocks:settings:village");
    expect(VILLAGE_SETTINGS_VERSION).toBe(3);
    expect(VILLAGE_SETTINGS_DEFAULTS).toEqual({
      soundEnabled: true,
      cameraPace: "gentle",
      simWorker: true,
    });
    expect(
      VillageSettingsSchema.safeParse(VILLAGE_SETTINGS_DEFAULTS).success
    ).toBe(true);
    expect(villageSettingsDefinition.defaults).toEqual(VILLAGE_SETTINGS_DEFAULTS);
    expect(villageSettingsDefinition.scope).toBe("personal");
  });

  it("rejects invalid values and unknown keys", () => {
    expect(
      VillageSettingsSchema.safeParse({
        ...VILLAGE_SETTINGS_DEFAULTS,
        artStyle: "storybook",
      }).success
    ).toBe(false);
    expect(
      VillageSettingsSchema.safeParse({
        ...VILLAGE_SETTINGS_DEFAULTS,
        extra: true,
      }).success
    ).toBe(false);
    expect(
      VillageSettingsSchema.safeParse({
        ...VILLAGE_SETTINGS_DEFAULTS,
        cameraPace: "fast",
      }).success
    ).toBe(false);
    const parsed = villageSettingsDefinition.parse({
      schemaVersion: 3,
      values: { ...VILLAGE_SETTINGS_DEFAULTS, cameraPace: "fast" },
    });
    expect(parsed.ok).toBe(false);
    expect(parsed.value).toEqual(VILLAGE_SETTINGS_DEFAULTS);
  });

  it("migrates legacy plain-object settings and validates the result", () => {
    const village = villageSettingsDefinition.parse({
      painted: false,
      muted: true,
      cameraPace: "brisk",
    });
    expect(village).toEqual({
      ok: true,
      migratedFrom: 0,
      value: {
        soundEnabled: false,
        cameraPace: "brisk",
        simWorker: true,
      },
    });
  });

  it("migrates v1 envelopes by dropping the art style", () => {
    const village = villageSettingsDefinition.parse({
      schemaVersion: 1,
      values: {
        artStyle: "classic",
        soundEnabled: false,
        cameraPace: "brisk",
      },
    });
    expect(village).toEqual({
      ok: true,
      migratedFrom: 1,
      value: {
        soundEnabled: false,
        cameraPace: "brisk",
        simWorker: true,
      },
    });
  });

  it("migrates v2 envelopes by enabling the sim worker by default", () => {
    const village = villageSettingsDefinition.parse({
      schemaVersion: 2,
      values: {
        soundEnabled: true,
        cameraPace: "gentle",
      },
    });
    expect(village).toEqual({
      ok: true,
      migratedFrom: 2,
      value: {
        soundEnabled: true,
        cameraPace: "gentle",
        simWorker: true,
      },
    });
  });

  it("rejects future versions, missing migrations and malformed envelopes", () => {
    const future = villageSettingsDefinition.parse({
      schemaVersion: 99,
      values: VILLAGE_SETTINGS_DEFAULTS,
    });
    expect(future.ok).toBe(false);
    if (future.ok) throw new Error("expected future parse to fail");
    expect(future.issues[0]?.code).toBe("future_version");
    expect(future.value).toEqual(VILLAGE_SETTINGS_DEFAULTS);

    const malformed = villageSettingsDefinition.parse([]);
    expect(malformed.ok).toBe(false);
    if (malformed.ok) throw new Error("expected malformed parse to fail");
    expect(malformed.issues[0]?.code).toBe("invalid_envelope");

    const v2 = createSettingsDefinition({
      id: "legacy",
      version: 2,
      schema: z.object({ enabled: z.boolean() }).strict(),
      defaults: { enabled: true },
      migrations: [{ from: 0, to: 1, migrate: (value) => value }],
    });
    const missing = v2.parse({ schemaVersion: 1, values: { enabled: false } });
    expect(missing.ok).toBe(false);
    if (missing.ok) throw new Error("expected missing migration to fail");
    expect(missing.issues[0]?.code).toBe("missing_migration");
  });

  it("fails fast when defaults do not satisfy the schema", () => {
    expect(() =>
      createSettingsDefinition({
        id: "broken",
        version: 1,
        schema: z.object({ count: z.number() }).strict(),
        defaults: { count: "not-a-number" } as never,
      })
    ).toThrow(/defaults/i);
  });
});

describe("settings persistence stores", () => {
  it("saves, updates, validates and resets values per domain key", () => {
    const storage = createMemoryStorage();
    const villageStore = createSettingsStore(villageSettingsDefinition, {
      storage,
    });

    expect(villageStore.get()).toEqual(VILLAGE_SETTINGS_DEFAULTS);

    villageStore.set({
      soundEnabled: false,
      cameraPace: "brisk",
      simWorker: false,
    });
    expect(JSON.parse(storage.data.get(VILLAGE_SETTINGS_STORAGE_KEY)!)).toEqual({
      schemaVersion: 3,
      values: {
        soundEnabled: false,
        cameraPace: "brisk",
        simWorker: false,
      },
    });

    expect(() =>
      villageStore.update({ cameraPace: "fast" as never })
    ).toThrow(SettingsValidationError);
    expect(villageStore.get().cameraPace).toBe("brisk");

    villageStore.reset();
    expect(villageStore.get()).toEqual(VILLAGE_SETTINGS_DEFAULTS);
    expect(storage.data.has(VILLAGE_SETTINGS_STORAGE_KEY)).toBe(false);
  });

  it("loads persisted values and rewrites migrated envelopes", () => {
    const storage = createMemoryStorage();
    storage.setItem(
      VILLAGE_SETTINGS_STORAGE_KEY,
      JSON.stringify({ painted: false, muted: true })
    );
    const store = createSettingsStore(villageSettingsDefinition, { storage });
    expect(store.get()).toEqual({
      soundEnabled: false,
      cameraPace: "gentle",
      simWorker: true,
    });
    expect(JSON.parse(storage.data.get(VILLAGE_SETTINGS_STORAGE_KEY)!)).toEqual({
      schemaVersion: 3,
      values: {
        soundEnabled: false,
        cameraPace: "gentle",
        simWorker: true,
      },
    });

    storage.setItem(
      VILLAGE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        values: {
          artStyle: "classic",
          soundEnabled: false,
          cameraPace: "brisk",
        },
      })
    );
    const migrated = createSettingsStore(villageSettingsDefinition, { storage });
    expect(migrated.get()).toEqual({
      soundEnabled: false,
      cameraPace: "brisk",
      simWorker: true,
    });
    expect(JSON.parse(storage.data.get(VILLAGE_SETTINGS_STORAGE_KEY)!)).toEqual({
      schemaVersion: 3,
      values: {
        soundEnabled: false,
        cameraPace: "brisk",
        simWorker: true,
      },
    });
  });

  it("falls back to defaults for corrupt storage and notifies subscribers", () => {
    const storage = createMemoryStorage();
    storage.setItem(VILLAGE_SETTINGS_STORAGE_KEY, "{ not json");
    const store = createSettingsStore(villageSettingsDefinition, { storage });
    expect(store.get()).toEqual(VILLAGE_SETTINGS_DEFAULTS);

    const notifications: number[] = [];
    const unsubscribe = store.subscribe(() => notifications.push(1));
    store.update({ soundEnabled: false });
    expect(notifications).toHaveLength(1);
    store.reload();
    expect(notifications).toHaveLength(2);
    unsubscribe();
    store.update({ soundEnabled: true });
    expect(notifications).toHaveLength(2);
  });

  it("works in memory without storage", () => {
    const store = createSettingsStore(villageSettingsDefinition, {
      storage: null,
    });
    store.update({ cameraPace: "brisk" });
    expect(store.get().cameraPace).toBe("brisk");
    expect(store.reload().cameraPace).toBe("gentle");
  });
});
