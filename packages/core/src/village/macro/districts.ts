/**
 * Emergent district detection derived dynamically from building clusters.
 * Zero-UI, deterministic, no hardcoded coordinates.
 */

import type { MacroBuilding, MacroDistrict, MacroDistrictKind } from "./types";

export const MACRO_DISTRICT_RADIUS = 3.4;

const DISTRICT_LABELS: Record<MacroDistrictKind, string> = {
  hamlet: "Hamlet",
  market_terrace: "Market Terrace",
  harbor_quarter: "Harbor Quarter",
  lantern_walk: "Lantern Walk",
  cliff_lookout: "Cliff Lookout",
};

function centroid(buildings: readonly MacroBuilding[]): { x: number; z: number } {
  let sx = 0;
  let sz = 0;
  for (const b of buildings) {
    sx += b.x;
    sz += b.z;
  }
  const n = buildings.length || 1;
  return { x: sx / n, z: sz / n };
}

function withinRadius(
  buildings: readonly MacroBuilding[],
  cx: number,
  cz: number,
  radius: number,
): MacroBuilding[] {
  return buildings.filter((b) => Math.hypot(b.x - cx, b.z - cz) <= radius);
}

function isCliffTile(
  x: number,
  z: number,
  buildableMask?: Uint8Array,
  gridSize?: number,
): boolean {
  if (!buildableMask || !gridSize || gridSize <= 0) return false;
  const tx = Math.round(x);
  const tz = Math.round(z);
  if (tx < 0 || tz < 0 || tx >= gridSize || tz >= gridSize) return false;
  return buildableMask[tz * gridSize + tx] === 2;
}

/**
 * Dynamically detect emergent districts from the current building layout.
 * Deduplicates overlapping districts of the same kind (keeping at most one per kind).
 */
export function detectMacroDistricts(
  buildings: readonly MacroBuilding[],
  buildableMask?: Uint8Array,
  gridSize?: number,
): MacroDistrict[] {
  if (buildings.length < 2) return [];

  const found = new Map<MacroDistrictKind, MacroDistrict>();

  const register = (
    kind: MacroDistrictKind,
    members: MacroBuilding[],
  ): void => {
    if (found.has(kind)) return;
    const center = centroid(members);
    found.set(kind, {
      id: `district-${kind}-${members.map((m) => m.id).sort()[0] ?? "0"}`,
      kind,
      label: DISTRICT_LABELS[kind],
      x: center.x,
      z: center.z,
      radius: MACRO_DISTRICT_RADIUS,
      buildingIds: members.map((m) => m.id),
    });
  };

  for (const anchor of buildings) {
    const cluster = withinRadius(buildings, anchor.x, anchor.z, MACRO_DISTRICT_RADIUS);

    if (!found.has("cliff_lookout") && buildableMask && gridSize && cluster.length >= 2) {
      const center = centroid(cluster);
      let cliffCount = 0;
      for (const b of cluster) {
        if (isCliffTile(b.x, b.z, buildableMask, gridSize)) cliffCount++;
      }
      if (isCliffTile(center.x, center.z, buildableMask, gridSize) || cliffCount > cluster.length / 2) {
        register("cliff_lookout", cluster);
      }
    }

    if (!found.has("hamlet")) {
      const homes = cluster.filter((b) => b.kind === "cottage" || b.kind === "hearth");
      if (homes.length >= 3) {
        register("hamlet", homes);
      }
    }

    if (!found.has("market_terrace")) {
      const gardens = cluster.filter((b) => b.kind === "garden");
      const stalls = cluster.filter((b) => b.kind === "store" || b.kind === "workshop");
      if (gardens.length >= 1 && stalls.length >= 1) {
        register("market_terrace", [...gardens, ...stalls]);
      }
    }

    if (!found.has("harbor_quarter") && anchor.kind === "dock" && cluster.length >= 2) {
      register("harbor_quarter", cluster);
    }

    if (!found.has("lantern_walk")) {
      const lanterns = cluster.filter((b) => b.kind === "lantern");
      if (lanterns.length >= 2) {
        register("lantern_walk", lanterns);
      }
    }

    if (found.size === 5) break;
  }

  return Array.from(found.values());
}
