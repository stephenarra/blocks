import type { ZodIssue } from "zod";
import { z } from "zod";

export interface SettingsEnvelope {
  schemaVersion: number;
  values: unknown;
}

export interface SettingsParseIssue {
  code:
    | "invalid_json"
    | "invalid_envelope"
    | "future_version"
    | "missing_migration"
    | "invalid_migration"
    | "migration_failed"
    | "invalid_values"
    | "missing";
  message: string;
  path?: string;
}

export type SettingsParseResult<T> =
  | {
      ok: true;
      value: T;
      migratedFrom?: number;
    }
  | {
      ok: false;
      value: T;
      issues: SettingsParseIssue[];
      migratedFrom?: number;
    };

export interface SettingsMigration {
  from: number;
  to: number;
  migrate: (values: unknown) => unknown;
}

export interface SettingsDefinitionConfig<T> {
  id: string;
  version: number;
  schema: z.ZodType<T>;
  defaults: T;
  migrations?: readonly SettingsMigration[];
  /** Defaults to `blocks:settings:${id}`. */
  storageKey?: string;
}

export interface SettingsDefinition<T> {
  readonly id: string;
  readonly version: number;
  readonly schema: z.ZodType<T>;
  readonly defaults: Readonly<T>;
  readonly storageKey: string;
  /** These settings are personal, device-local preferences. */
  readonly scope: "personal";
  parse: (raw: unknown) => SettingsParseResult<T>;
  validate: (value: unknown) => T;
  encode: (value: T) => SettingsEnvelope;
  cloneDefaults: () => T;
}

export class SettingsValidationError extends Error {
  readonly issues: readonly SettingsParseIssue[];

  constructor(issues: readonly SettingsParseIssue[]) {
    super(issues[0]?.message ?? "Invalid settings");
    this.name = "SettingsValidationError";
    this.issues = issues;
  }
}

const cloneValue = <T>(value: T): T => {
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const copy: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      copy[key] = cloneValue(item);
    }
    return copy as T;
  }
  return value;
};

const zodPath = (path: readonly (string | number)[]): string | undefined =>
  path.length > 0 ? path.join(".") : undefined;

const issueFromZod = (issue: ZodIssue, prefix = "values"): SettingsParseIssue => ({
  code: "invalid_values",
  message: issue.message,
  path: issue.path.length > 0 ? `${prefix}.${issue.path.join(".")}` : prefix,
});

const extractEnvelope = (
  raw: unknown
): { schemaVersion: number; values: unknown } | { issue: SettingsParseIssue } => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      issue: {
        code: "invalid_envelope",
        message: "Stored settings must be an object",
      },
    };
  }
  const record = raw as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(record, "schemaVersion")) {
    return { schemaVersion: 0, values: raw };
  }
  const version = record.schemaVersion;
  if (
    typeof version !== "number" ||
    !Number.isInteger(version) ||
    version < 0
  ) {
    return {
      issue: {
        code: "invalid_envelope",
        message: "Settings schemaVersion must be a non-negative integer",
        path: "schemaVersion",
      },
    };
  }
  if (!Object.prototype.hasOwnProperty.call(record, "values")) {
    return {
      issue: {
        code: "invalid_envelope",
        message: "Stored settings envelope is missing values",
        path: "values",
      },
    };
  }
  return { schemaVersion: version, values: record.values };
};

export const createSettingsDefinition = <T>(
  config: SettingsDefinitionConfig<T>
): SettingsDefinition<T> => {
  const { id, version, schema } = config;
  if (!id || typeof id !== "string") {
    throw new Error("Settings definition requires an id");
  }
  if (!Number.isInteger(version) || version < 0) {
    throw new Error(`Settings "${id}" version must be a non-negative integer`);
  }
  const defaults = cloneValue(config.defaults);
  const parsedDefaults = schema.safeParse(defaults);
  if (!parsedDefaults.success) {
    throw new Error(
      `Settings defaults for "${id}" are invalid: ${parsedDefaults.error.issues
        .map((issue) => issue.message)
        .join("; ")}`
    );
  }

  const migrations = new Map<number, SettingsMigration>();
  for (const migration of config.migrations ?? []) {
    if (
      !Number.isInteger(migration.from) ||
      !Number.isInteger(migration.to) ||
      migration.from < 0 ||
      migration.to <= migration.from
    ) {
      throw new Error(
        `Settings "${id}" migration ${migration.from} -> ${migration.to} is invalid`
      );
    }
    if (migrations.has(migration.from)) {
      throw new Error(
        `Settings "${id}" has more than one migration from version ${migration.from}`
      );
    }
    migrations.set(migration.from, migration);
  }

  const storageKey =
    config.storageKey ??
    `blocks:settings:${id}`;

  const validate = (value: unknown): T => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) {
      throw new SettingsValidationError(
        parsed.error.issues.map((issue) => issueFromZod(issue))
      );
    }
    return cloneValue(parsed.data);
  };

  const parse = (raw: unknown): SettingsParseResult<T> => {
    const envelope = extractEnvelope(raw);
    if ("issue" in envelope) {
      return { ok: false, value: cloneValue(parsedDefaults.data), issues: [envelope.issue] };
    }
    const startVersion = envelope.schemaVersion;
    if (startVersion > version) {
      return {
        ok: false,
        value: cloneValue(parsedDefaults.data),
        issues: [
          {
            code: "future_version",
            message: `Settings "${id}" was saved by a newer version (${startVersion} > ${version})`,
            path: "schemaVersion",
          },
        ],
      };
    }

    let currentVersion = startVersion;
    let values = envelope.values;
    let steps = 0;
    while (currentVersion < version) {
      steps += 1;
      if (steps > 64) {
        return {
          ok: false,
          value: cloneValue(parsedDefaults.data),
          issues: [
            {
              code: "invalid_migration",
              message: `Settings "${id}" migration chain did not terminate`,
            },
          ],
        };
      }
      const migration = migrations.get(currentVersion);
      if (!migration) {
        return {
          ok: false,
          value: cloneValue(parsedDefaults.data),
          issues: [
            {
              code: "missing_migration",
              message: `No settings migration from version ${currentVersion} to ${version} for "${id}"`,
              path: "schemaVersion",
            },
          ],
        };
      }
      if (migration.to > version) {
        return {
          ok: false,
          value: cloneValue(parsedDefaults.data),
          issues: [
            {
              code: "invalid_migration",
              message: `Settings migration ${migration.from} -> ${migration.to} overshoots version ${version} for "${id}"`,
              path: "schemaVersion",
            },
          ],
        };
      }
      try {
        values = migration.migrate(values);
      } catch (error) {
        return {
          ok: false,
          value: cloneValue(parsedDefaults.data),
          issues: [
            {
              code: "migration_failed",
              message: error instanceof Error ? error.message : String(error),
              path: "values",
            },
          ],
        };
      }
      currentVersion = migration.to;
    }

    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      return {
        ok: false,
        value: cloneValue(parsedDefaults.data),
        issues: parsed.error.issues.map((issue) => issueFromZod(issue)),
      };
    }
    return {
      ok: true,
      value: cloneValue(parsed.data),
      ...(startVersion !== version ? { migratedFrom: startVersion } : {}),
    };
  };

  return {
    id,
    version,
    schema,
    defaults: Object.freeze(parsedDefaults.data),
    storageKey,
    scope: "personal",
    parse,
    validate,
    encode: (value: T) => ({
      schemaVersion: version,
      values: validate(value),
    }),
    cloneDefaults: () => cloneValue(parsedDefaults.data),
  };
};

export interface SettingsStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface SettingsStoreOptions {
  /** Pass null to keep settings in memory only (SSR/tests). */
  storage?: SettingsStorage | null;
  storageKey?: string;
}

export interface SettingsStore<T> {
  readonly definition: SettingsDefinition<T>;
  readonly storageKey: string;
  get: () => T;
  getDefaults: () => T;
  set: (next: T | ((current: T) => T)) => T;
  update: (patch: Partial<T>) => T;
  reset: () => T;
  reload: () => T;
  subscribe: (listener: () => void) => () => void;
}

export const resolveDefaultSettingsStorage = (): SettingsStorage | null => {
  try {
    const candidate = (
      globalThis as { localStorage?: SettingsStorage }
    ).localStorage;
    return candidate ?? null;
  } catch {
    return null;
  }
};

export const createSettingsStore = <T>(
  definition: SettingsDefinition<T>,
  options: SettingsStoreOptions = {}
): SettingsStore<T> => {
  const storageKey = options.storageKey ?? definition.storageKey;
  const storage =
    options.storage === undefined
      ? resolveDefaultSettingsStorage()
      : options.storage;
  const listeners = new Set<() => void>();

  const loadFromStorage = (): T => {
    if (!storage) return definition.cloneDefaults();
    let rawText: string | null;
    try {
      rawText = storage.getItem(storageKey);
    } catch {
      return definition.cloneDefaults();
    }
    if (rawText === null) return definition.cloneDefaults();
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return definition.cloneDefaults();
    }
    const result = definition.parse(parsedJson);
    if (!result.ok) return result.value;
    if (result.migratedFrom !== undefined) {
      try {
        storage.setItem(
          storageKey,
          JSON.stringify(definition.encode(result.value))
        );
      } catch {
        // A read-only storage still yields usable migrated values.
      }
    }
    return result.value;
  };

  let snapshot = loadFromStorage();

  const notify = () => {
    for (const listener of listeners) listener();
  };

  const persist = (value: T) => {
    if (!storage) return;
    try {
      storage.setItem(storageKey, JSON.stringify(definition.encode(value)));
    } catch {
      // Keep the in-memory value when browser storage is unavailable.
    }
  };

  const store: SettingsStore<T> = {
    definition,
    storageKey,
    get: () => snapshot,
    getDefaults: () => definition.cloneDefaults(),
    set: (next) => {
      const candidate =
        typeof next === "function"
          ? (next as (current: T) => T)(snapshot)
          : next;
      const validated = definition.validate(candidate);
      snapshot = validated;
      persist(validated);
      notify();
      return snapshot;
    },
    update: (patch) => {
      const validated = definition.validate({ ...snapshot, ...patch });
      snapshot = validated;
      persist(validated);
      notify();
      return snapshot;
    },
    reset: () => {
      snapshot = definition.cloneDefaults();
      if (storage) {
        try {
          storage.removeItem(storageKey);
        } catch {
          // Ignore storage failures; reset still applies in memory.
        }
      }
      notify();
      return snapshot;
    },
    reload: () => {
      snapshot = loadFromStorage();
      notify();
      return snapshot;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  return store;
};
