/**
 * Generic typed Registry primitive shared across @blocks/core and plugins
 * (parts, materials, stamps, and future game modes / behaviors).
 */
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
  /** Direct readonly record view for convenience / backwards compatibility. */
  readonly items: Record<string, T>;
}

export function createRegistry<T>(
  initialItems: readonly T[],
  getKey: (item: T) => string,
  defaultKey: string
): Registry<T> {
  const items: Record<string, T> = {};
  for (const item of initialItems) {
    items[getKey(item)] = item;
  }

  if (!items[defaultKey]) {
    throw new Error(
      `Registry default key "${defaultKey}" must be present in initialItems`
    );
  }

  return {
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
      const previous = items[key];
      items[key] = item;
      return () => {
        if (previous !== undefined) {
          items[key] = previous;
        } else {
          delete items[key];
        }
      };
    },
  };
}
