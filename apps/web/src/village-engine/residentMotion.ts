/**
 * Presentation-only resident grid motion: bridge deck height, travel
 * extrapolation while sim worker batches catch up, and soft grid blending so
 * discrete fixed steps do not snap critters across the map.
 */

import {
  DEFAULT_DESIRE_PATH_MULTIPLIERS,
  desirePathCostMultiplier,
  villageEdgeCost,
  type VillageGraph,
  type VillageObservation,
} from "@blocks/core";

export const VILLAGE_BRIDGE_DECK_HEIGHT = 0.22;
export const VILLAGE_GRID_POSITION_BLEND_RATE = 26;
export const VILLAGE_GRID_POSITION_CATCHUP_RATE = 58;

export interface VillageGridPoint {
  x: number;
  z: number;
}

function edgeMultipliersFromObservation(
  observation: VillageObservation
): Readonly<Record<string, number>> {
  const trails = observation.landHistory?.trails;
  if (!trails || trails.length === 0) return {};
  const result: Record<string, number> = {};
  for (const trail of trails) {
    if (typeof trail.wear !== "number" || !Number.isFinite(trail.wear)) continue;
    const multiplier = desirePathCostMultiplier(
      trail.wear,
      DEFAULT_DESIRE_PATH_MULTIPLIERS
    );
    if (multiplier < 0.999) {
      result[trail.edgeId] = multiplier;
    }
  }
  return result;
}

/** Matches core `villageEdgeDuration` for one graph edge. */
export function villageTravelLegDurationSeconds(
  graph: VillageGraph,
  edgeId: string | undefined,
  edgeTravelSeconds: number,
  observation: VillageObservation
): number {
  if (!edgeId) return Math.max(0.0001, edgeTravelSeconds);
  const edgeMultipliers = edgeMultipliersFromObservation(observation);
  const cost = villageEdgeCost(graph, edgeId, edgeMultipliers);
  return Math.max(0.0001, edgeTravelSeconds * cost);
}

export function interpolateTravelGridPosition(
  from: VillageGridPoint,
  to: VillageGridPoint,
  legRemainingSeconds: number,
  legDurationSeconds: number
): VillageGridPoint {
  const duration = Math.max(legDurationSeconds, 1e-6);
  const ratio = Math.max(
    0,
    Math.min(1, 1 - Math.max(0, legRemainingSeconds) / duration)
  );
  return {
    x: from.x + (to.x - from.x) * ratio,
    z: from.z + (to.z - from.z) * ratio,
  };
}

export function extrapolateTravelGridPosition(
  from: VillageGridPoint,
  to: VillageGridPoint,
  legRemainingSeconds: number,
  legDurationSeconds: number,
  extraSimSeconds: number
): VillageGridPoint {
  return interpolateTravelGridPosition(
    from,
    to,
    legRemainingSeconds - Math.max(0, extraSimSeconds),
    legDurationSeconds
  );
}

export interface VillageTravelGridInput {
  readonly x: number;
  readonly z: number;
  readonly moving: boolean;
  readonly travelLegRemainingSeconds?: number | null;
  readonly travelLegDurationSeconds?: number | null;
  readonly travelOriginX?: number;
  readonly travelOriginZ?: number;
  readonly travelTargetX?: number;
  readonly travelTargetZ?: number;
}

/** Grid target for a resident, advancing in-flight legs by unsimulated/pending time. */
export function movingResidentGridTarget(
  resident: VillageTravelGridInput,
  extraSimSeconds: number
): VillageGridPoint {
  if (
    resident.moving &&
    resident.travelLegDurationSeconds != null &&
    resident.travelLegRemainingSeconds != null &&
    resident.travelOriginX !== undefined &&
    resident.travelTargetX !== undefined &&
    resident.travelOriginZ !== undefined &&
    resident.travelTargetZ !== undefined &&
    extraSimSeconds > 1e-6
  ) {
    return extrapolateTravelGridPosition(
      { x: resident.travelOriginX, z: resident.travelOriginZ },
      { x: resident.travelTargetX, z: resident.travelTargetZ },
      resident.travelLegRemainingSeconds,
      resident.travelLegDurationSeconds,
      extraSimSeconds
    );
  }
  return { x: resident.x, z: resident.z };
}

export function blendVillageGridPosition(
  current: VillageGridPoint,
  target: VillageGridPoint,
  dt: number,
  simSpeed = 1
): VillageGridPoint {
  if (!(dt > 0)) return { x: target.x, z: target.z };
  const dx = target.x - current.x;
  const dz = target.z - current.z;
  const distance = Math.hypot(dx, dz);
  const speedScale = Math.max(1, Math.min(4, simSpeed));
  const rate =
    (distance > 0.28
      ? VILLAGE_GRID_POSITION_CATCHUP_RATE
      : VILLAGE_GRID_POSITION_BLEND_RATE) * speedScale;
  const blend = 1 - Math.exp(-dt * rate);
  return {
    x: current.x + dx * blend,
    z: current.z + dz * blend,
  };
}

/**
 * While walking a bridge edge, keep the critter on the deck height for the
 * whole leg instead of popping up only when the rounded cell hits the deck.
 */
export function villageResidentSurfaceHeight(
  gridX: number,
  gridZ: number,
  terrainHeightAt: (x: number, z: number) => number,
  options: { readonly onBridge: boolean }
): number {
  if (options.onBridge) {
    return VILLAGE_BRIDGE_DECK_HEIGHT;
  }
  return terrainHeightAt(gridX, gridZ);
}