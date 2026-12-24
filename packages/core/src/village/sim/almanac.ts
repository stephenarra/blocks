/**
 * Capped Almanac ring buffer helper for notable village events.
 * Pure, immutable, zero-UI core helper.
 */

export const VILLAGE_ALMANAC_MAX_ENTRIES = 50;

export interface VillageAlmanacEntry {
  readonly tick: number;
  readonly kind: string;
  readonly targetId: string | null;
  readonly summary: string;
}

export interface VillageAlmanacBuffer {
  readonly maxEntries: number;
  readonly entries: readonly VillageAlmanacEntry[];
}

export function createVillageAlmanacBuffer(
  maxEntries = VILLAGE_ALMANAC_MAX_ENTRIES
): VillageAlmanacBuffer {
  const normalizedMax = Math.max(1, Math.floor(maxEntries));
  return {
    maxEntries: normalizedMax,
    entries: [],
  };
}

export function appendVillageAlmanacEntry(
  buffer: VillageAlmanacBuffer,
  entry: VillageAlmanacEntry
): VillageAlmanacBuffer {
  const maxEntries = Math.max(1, Math.floor(buffer.maxEntries));
  const next = [...buffer.entries, entry];
  const entries =
    next.length > maxEntries ? next.slice(next.length - maxEntries) : next;
  return {
    maxEntries,
    entries,
  };
}
