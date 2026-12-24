/**
 * Live-safe URL query detection for the live village.
 *
 * Plain `/village` opens the single living-village simulation. Pure helpers
 * only: no React, Three.js or core imports.
 */

import {
  DEFAULT_VILLAGE_LAYOUT_ID,
  normalizeVillageLayout,
  type VillageLayoutId,
} from "./layouts";
import { parseVillageSeasonOverride } from "./presentationCalendar";
import type { VillageSeason } from "./seasonVisuals";

export interface VillageQueryRequest {
  /** Always true for the live village. */
  requested: boolean;
  /** True when the HUD starts hidden (`hud=0` or `hideHud=1`). */
  hudHidden: boolean;
  /** Deterministic seed captured from `seed=<int>`; defaults to the village baseline (42). */
  seed: number | null;
  /** Durable layout identity (`layout=<id>`, default cliffside-harbor). */
  layout: VillageLayoutId;
  /** Dev/capture override (`season=bloom|high_water|winter`). */
  seasonOverride: VillageSeason | null;
  /** Raw location search string, or "" when unavailable. */
  search: string;
}

const TRUE_FLAGS = new Set(["1", "true", "yes", "on"]);
const FALSE_FLAGS = new Set(["0", "false", "no", "off"]);
const DEFAULT_VILLAGE_SEED = 42;

function readBoolFlag(
  params: URLSearchParams,
  names: readonly string[]
): boolean | null {
  for (const name of names) {
    const raw = params.get(name);
    if (raw === null) continue;
    const value = raw.trim().toLowerCase();
    if (TRUE_FLAGS.has(value)) return true;
    if (FALSE_FLAGS.has(value)) return false;
  }
  return null;
}

export function parseVillageQuery(search: string): VillageQueryRequest {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return {
      requested: true,
      hudHidden: false,
      seed: DEFAULT_VILLAGE_SEED,
      layout: DEFAULT_VILLAGE_LAYOUT_ID,
      seasonOverride: null,
      search,
    };
  }
  const requested = true;
  const requestedHudHidden = readBoolFlag(params, ["hudHidden", "hideHud"]);
  const hudParam = readBoolFlag(params, ["hud"]);
  const hudHidden = requestedHudHidden ?? (hudParam === null ? false : !hudParam);
  const rawSeed = params.get("seed");
  let seed: number | null = DEFAULT_VILLAGE_SEED;
  if (rawSeed !== null && rawSeed.trim().length > 0) {
    seed = null;
    const parsed = Number.parseInt(rawSeed, 10);
    if (Number.isFinite(parsed) && parsed > 0) seed = parsed;
  }
  const layout = normalizeVillageLayout(params.get("layout"));
  const seasonOverride = parseVillageSeasonOverride(params.get("season"));
  return {
    requested,
    hudHidden,
    seed,
    layout,
    seasonOverride,
    search,
  };
}

export function readVillageSearchFromLocation(): string {
  return typeof window === "undefined" ? "" : window.location.search;
}