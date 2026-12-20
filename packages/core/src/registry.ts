/**
 * Generic typed Registry primitive shared across @blocks/core and plugins
 * (parts, materials, stamps, and future game modes / behaviors).
 *
 * Scoped registration lets a plugin or declarative content pack own a group
 * of entries as one unit. Scoped entries are visible through the root
 * registry and through every scope view, and `scope.clear()` removes all
 * entries contributed by that scope without touching the base catalog or
 * other scopes.
 */
export interface RegistryScope<T> {
  readonly scopeId: string;
  /** Returns the active item for `id`, preferring this scope, then the root registry. */
  get: (id?: string) => T;
  /** Returns true if an item is registered under `id` in this scope or the root registry. */
  has: (id: string) => boolean;
  list: (predicate?: (item: T) => boolean) => T[];
  keys: () => string[];
  /**
   * Registers (or overrides) an item inside this scope and returns an unregister
   * disposer that restores the previous scoped entry (or removes it).
   */
  register: (item: T) => () => void;
  /** Keys contributed by this scope. */
  ownedKeys: () => string[];
  /** Removes every entry contributed by this scope. */
  clear: () => void;
}

export interface Registry<T> {
  /** Returns the item for `id`, or falls back to the registry's default item. */
  get: (id?: string) => T;
  /** Returns true if an item is explicitly registered under `id`. */
  has: (id: string) => boolean;
  /** Returns all registered items, optionally filtered by predicate. */
  list: (predicate?: (item: T) => boolean) => T[];
  /** Returns all registered keys. */
  keys: () => string[];
  /**
   * Registers (or overrides) an item and returns an unregister disposer
   * that restores the previous entry (or deletes it if none existed).
   */
  register: (item: T) => () => void;
  /** Returns a named overlay scope for grouped, atomically removable entries. */
  scope: (scopeId: string) => RegistryScope<T>;
  /** Returns the ids of scopes that currently contribute at least one entry. */
  activeScopes: () => string[];
  /** Direct readonly record view for convenience / backwards compatibility. */
  readonly items: Record<string, T>;
}

export function createRegistry<T>(
  initialItems: readonly T[],
  getKey: (item: T) => string,
  defaultKey: string
): Registry<T> {
  const baseItems: Record<string, T> = {};
  for (const item of initialItems) {
    baseItems[getKey(item)] = item;
  }

  if (!baseItems[defaultKey]) {
    throw new Error(
      `Registry default key "${defaultKey}" must be present in initialItems`
    );
  }

  const items: Record<string, T> = {};
  const scopeEntries = new Map<string, Record<string, T>>();
  const scopeOrder: string[] = [];
  const scopes = new Map<string, RegistryScope<T>>();

  const syncItems = () => {
    for (const key of Object.keys(items)) {
      delete items[key];
    }
    for (const [key, item] of Object.entries(baseItems)) {
      items[key] = item;
    }
    for (const scopeId of scopeOrder) {
      const entries = scopeEntries.get(scopeId);
      if (!entries) continue;
      for (const [key, item] of Object.entries(entries)) {
        items[key] = item;
      }
    }
  };
  syncItems();

  const registry: Registry<T> = {
    items,
    get: (id?: string) => (id ? items[id] : undefined) ?? items[defaultKey]!,
    has: (id: string) => Object.prototype.hasOwnProperty.call(items, id),
    list: (predicate?: (item: T) => boolean) => {
      const all = Object.values(items);
      return predicate ? all.filter(predicate) : all;
    },
    keys: () => Object.keys(items),
    register: (item: T) => {
      const key = getKey(item);
      const previous = Object.prototype.hasOwnProperty.call(baseItems, key)
        ? baseItems[key]
        : undefined;
      baseItems[key] = item;
      syncItems();
      return () => {
        if (previous !== undefined) {
          baseItems[key] = previous;
        } else {
          delete baseItems[key];
        }
        syncItems();
      };
    },
    activeScopes: () =>
      scopeOrder.filter(
        (id) => Object.keys(scopeEntries.get(id) ?? {}).length > 0
      ),
    scope: (scopeId: string) => {
      const existing = scopes.get(scopeId);
      if (existing) return existing;

      const scope: RegistryScope<T> = {
        scopeId,
        get: (id?: string) => {
          if (id) {
            const own = scopeEntries.get(scopeId);
            if (own && Object.prototype.hasOwnProperty.call(own, id)) {
              return own[id]!;
            }
          }
          return registry.get(id);
        },
        has: (id: string) => {
          const own = scopeEntries.get(scopeId);
          return Boolean(
            (own && Object.prototype.hasOwnProperty.call(own, id)) ||
              registry.has(id)
          );
        },
        list: (predicate?: (item: T) => boolean) => registry.list(predicate),
        keys: () => {
          const merged = new Set<string>(registry.keys());
          const own = scopeEntries.get(scopeId);
          if (own) {
            for (const key of Object.keys(own)) merged.add(key);
          }
          return [...merged];
        },
        register: (item: T) => {
          let entries = scopeEntries.get(scopeId);
          if (!entries) {
            entries = {};
            scopeEntries.set(scopeId, entries);
          }
          if (!scopeOrder.includes(scopeId)) {
            scopeOrder.push(scopeId);
          }
          const key = getKey(item);
          const previous = Object.prototype.hasOwnProperty.call(entries, key)
            ? entries[key]
            : undefined;
          entries[key] = item;
          syncItems();
          return () => {
            const current = scopeEntries.get(scopeId);
            if (!current) return;
            if (previous !== undefined) {
              current[key] = previous;
            } else {
              delete current[key];
            }
            if (Object.keys(current).length === 0) {
              const index = scopeOrder.indexOf(scopeId);
              if (index >= 0) scopeOrder.splice(index, 1);
            }
            syncItems();
          };
        },
        ownedKeys: () => Object.keys(scopeEntries.get(scopeId) ?? {}),
        clear: () => {
          const entries = scopeEntries.get(scopeId);
          if (entries) {
            for (const key of Object.keys(entries)) {
              delete entries[key];
            }
          }
          const index = scopeOrder.indexOf(scopeId);
          if (index >= 0) scopeOrder.splice(index, 1);
          syncItems();
        },
      };
      scopes.set(scopeId, scope);
      return scope;
    },
  };

  return registry;
}
