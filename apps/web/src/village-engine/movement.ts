/**
 * Bounded, presentation-only visual spacing for village residents.
 *
 * Core owns routes, arrival, work progress and completion. The scene only
 * uses these tiny local offsets to keep oncoming walkers in opposite lanes and
 * co-located stationary residents in separate slots so models do not appear to
 * pass through each other. Offsets stay far inside a single grid cell.
 */

export const VILLAGE_LANE_OFFSET = 0.18;
export const VILLAGE_LANE_SPREAD = 0.20;
export const VILLAGE_SLOT_RADIUS = 0.26;
export const VILLAGE_SLOT_MAX_RADIUS = 0.42;
export const VILLAGE_OFFSET_BLEND_RATE = 14;

export interface VillageVisualOffset {
  x: number;
  z: number;
}

/** Consistent right-hand lane perpendicular to the current travel direction. */
export function computeVillageLaneOffset(
  directionX: number,
  directionZ: number,
  out: VillageVisualOffset,
  laneIndex = 0,
  longitudinal = 0
): VillageVisualOffset {
  const length = Math.hypot(directionX, directionZ);
  if (!(length > 1e-6)) {
    out.x = 0;
    out.z = 0;
    return out;
  }
  const normalizedX = directionX / length;
  const normalizedZ = directionZ / length;
  const laneDistance =
    VILLAGE_LANE_OFFSET +
    Math.max(0, Math.floor(laneIndex)) * VILLAGE_LANE_SPREAD;
  out.x = normalizedZ * laneDistance - normalizedX * longitudinal;
  out.z = -normalizedX * laneDistance - normalizedZ * longitudinal;
  return out;
}

/** Deterministic ring slot around a cell when multiple residents share it. */
export function computeVillageSlotOffset(
  index: number,
  count: number,
  out: VillageVisualOffset
): VillageVisualOffset {
  if (count <= 1 || index < 0) {
    out.x = 0;
    out.z = 0;
    return out;
  }
  const radius = Math.min(
    VILLAGE_SLOT_MAX_RADIUS,
    VILLAGE_SLOT_RADIUS + Math.max(0, count - 3) * 0.05
  );
  const angle = (Math.PI * 2 * index) / count;
  out.x = Math.cos(angle) * radius;
  out.z = Math.sin(angle) * radius;
  return out;
}
