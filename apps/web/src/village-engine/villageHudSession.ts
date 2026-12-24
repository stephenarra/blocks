/**
 * Browser navigation helpers for the village shell: build query URLs, start a
 * fresh game and switch maps without pulling React into save/layout code.
 */

import { beginVillageFreshStart } from "./save";
import {
  DEFAULT_VILLAGE_LAYOUT_ID,
  normalizeVillageLayout,
  type VillageLayoutId,
} from "./layouts";
import type { VillageQueryRequest } from "./query";

export interface VillageNavigateOptions {
  readonly layout?: VillageLayoutId;
  readonly seed?: number | null;
  readonly hudHidden?: boolean;
}

export const ACTIVE_VILLAGE_LAYOUT_KEY = "blocks.village.active-layout";

export function readStoredVillageLayout(): VillageLayoutId | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_VILLAGE_LAYOUT_KEY);
    return raw ? normalizeVillageLayout(raw) : null;
  } catch {
    return null;
  }
}

export function writeStoredVillageLayout(layout: VillageLayoutId): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ACTIVE_VILLAGE_LAYOUT_KEY, layout);
  } catch {
    // Ignore storage errors (private mode, quota, etc.)
  }
}

export function formatVillageSearch(
  options: VillageNavigateOptions = {}
): string {
  const params = new URLSearchParams();
  const seed =
    options.seed === null || options.seed === undefined ? 42 : options.seed;
  const resolvedSeed =
    typeof seed === "number" && Number.isFinite(seed) && seed > 0 ? seed : 42;
  if (resolvedSeed !== 42) {
    params.set("seed", String(resolvedSeed));
  }
  if (options.hudHidden === true) params.set("hud", "0");
  const query = params.toString();
  return query.length > 0 ? `?${query}` : "";
}

export function villagePathFromQuery(query: VillageQueryRequest): string {
  return formatVillageSearch({
    layout: query.layout,
    seed: query.seed,
    hudHidden: query.hudHidden,
  });
}

export function reloadVillage(options: VillageNavigateOptions = {}): void {
  if (typeof window === "undefined") return;
  if (options.layout) {
    writeStoredVillageLayout(normalizeVillageLayout(options.layout));
  }
  const search = formatVillageSearch(options);
  window.location.assign(`/village${search}`);
}

export function startNewVillageGame(
  query: VillageQueryRequest,
  layout: VillageLayoutId = query.layout
): void {
  writeStoredVillageLayout(layout);
  beginVillageFreshStart(layout);
  reloadVillage({
    layout,
    seed: query.seed ?? 42,
    hudHidden: false,
  });
}

export function switchVillageLayout(
  query: VillageQueryRequest,
  layout: VillageLayoutId
): void {
  reloadVillage({
    layout,
    seed: query.seed ?? 42,
    hudHidden: query.hudHidden,
  });
}