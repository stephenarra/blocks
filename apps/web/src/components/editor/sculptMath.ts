import {
  snapCenterForAxis,
  snapPositionForScale,
  type Position,
  type WorldBounds,
} from "@blocks/core";

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface FlushSolid {
  readonly center: readonly [number, number, number];
  readonly halfExtents: readonly [number, number, number];
}

const roundCoord = (value: number): number => {
  const rounded = Math.round(value * 10000) / 10000;
  return Object.is(rounded, -0) ? 0 : rounded;
};

/** Dominant axis of an axis-aligned face normal. Ties prefer X, then Y, then Z. */
export const dominantAxis = (
  normal: readonly [number, number, number]
): 0 | 1 | 2 => {
  const ax = Math.abs(normal[0]);
  const ay = Math.abs(normal[1]);
  const az = Math.abs(normal[2]);
  if (ax >= ay && ax >= az) return 0;
  if (ay >= az) return 1;
  return 2;
};

/**
 * World-space thickness of a part along a face normal.
 * Push/pull steps by this extent so each new solid lands flush on the last.
 */
export const extentAlongNormal = (
  worldSize: readonly [number, number, number],
  normal: readonly [number, number, number]
): number => {
  const extent = Math.abs(worldSize[dominantAxis(normal)] ?? 0);
  return extent > 1e-6 ? extent : 1;
};

/**
 * Closest scalar parameter `t` along the line `L(t) = anchor + t * normal`
 * to a 3D pointer ray `R(s) = rayOrigin + s * rayDir`.
 *
 * Returns `null` when the ray is nearly parallel to `normal` (camera staring
 * straight down the face normal), preventing wild projection spikes.
 */
export const projectRayOntoAxis = (
  anchor: Position,
  normal: Position,
  rayOrigin: Vec3Like,
  rayDir: Vec3Like
): number | null => {
  const nLen = Math.hypot(normal[0], normal[1], normal[2]);
  const rLen = Math.hypot(rayDir.x, rayDir.y, rayDir.z);
  if (nLen < 1e-6 || rLen < 1e-6) return null;

  const ux = normal[0] / nLen;
  const uy = normal[1] / nLen;
  const uz = normal[2] / nLen;

  const vx = rayDir.x / rLen;
  const vy = rayDir.y / rLen;
  const vz = rayDir.z / rLen;

  const w0x = anchor[0] - rayOrigin.x;
  const w0y = anchor[1] - rayOrigin.y;
  const w0z = anchor[2] - rayOrigin.z;

  const b = ux * vx + uy * vy + uz * vz;
  const denom = 1 - b * b;
  if (denom < 0.015) {
    // Ray is within ~7 degrees of the face normal; avoid unstable jumps
    return null;
  }

  const d = ux * w0x + uy * w0y + uz * w0z;
  const e = vx * w0x + vy * w0y + vz * w0z;

  return (b * e - d) / denom;
};

/**
 * Convert a continuous pull delta `(currentT - initialT)` into discrete grid steps,
 * clamped to keep accidental horizon rays bounded.
 */
export const computePullSteps = (
  currentT: number,
  initialT: number,
  stepSize: number,
  minSteps = -12,
  maxSteps = 24
): number => {
  if (stepSize <= 0) return 0;
  const raw = Math.round((currentT - initialT) / stepSize);
  return Math.max(minSteps, Math.min(maxSteps, raw));
};

/**
 * Compute the world position at `stepIndex` increments along `normal` from `anchor`.
 */
export const stepPositionAlongNormal = (
  anchor: Position,
  normal: Position,
  stepIndex: number,
  stepSize: number
): Position => [
  anchor[0] + normal[0] * stepIndex * stepSize,
  anchor[1] + normal[1] * stepIndex * stepSize,
  anchor[2] + normal[2] * stepIndex * stepSize,
];

/**
 * Center of an incoming solid sitting flush against `hitSolid` along `normal`.
 * The contact axis is exact (zero gap, zero overlap). The two tangent axes snap
 * so the incoming part's faces land on its own lattice.
 */
export const computeFlushFaceCenter = (
  hitSolid: FlushSolid,
  normal: readonly [number, number, number],
  incomingWorldSize: readonly [number, number, number],
  hitPoint: readonly [number, number, number]
): [number, number, number] => {
  const axis = dominantAxis(normal);
  const n = normal[axis] ?? 0;
  const center: [number, number, number] = [
    snapCenterForAxis(hitPoint[0], incomingWorldSize[0]),
    snapCenterForAxis(hitPoint[1], incomingWorldSize[1]),
    snapCenterForAxis(hitPoint[2], incomingWorldSize[2]),
  ];
  const surface = hitSolid.center[axis] + n * hitSolid.halfExtents[axis];
  const incomingHalf = incomingWorldSize[axis] / 2;
  center[axis] = roundCoord(surface + n * incomingHalf);
  return center;
};

/**
 * Center of a part resting on a support plane.
 * The plane is `workplaneY - 0.5`, so a brick (`y = 1`) sits at `y = 0`,
 * a slab at `y = -0.25`, and a plate at `y = -0.375`. X/Z snap for `incomingWorldSize`.
 */
export const computeGroundPlacementCenter = (
  hitPoint: readonly [number, number, number],
  workplaneY: number,
  incomingWorldSize: readonly [number, number, number]
): [number, number, number] => {
  const [x, , z] = snapPositionForScale(hitPoint, incomingWorldSize);
  const y = workplaneY - 0.5 + incomingWorldSize[1] / 2;
  return [x, roundCoord(y), z];
};

/** Keep a flush center inside world bounds without lifting thin parts onto the unit grid. */
export const clampCenterForScale = (
  center: readonly [number, number, number],
  worldSize: readonly [number, number, number],
  bounds?: WorldBounds
): [number, number, number] => {
  const extent = (value: number) => (value > 0 ? value : 1);
  const [sx, sy, sz] = [
    extent(worldSize[0]),
    extent(worldSize[1]),
    extent(worldSize[2]),
  ];
  const pad = (size: number) => (1 - size) / 2;
  const [x, y, z] = center;
  if (!bounds) {
    return [roundCoord(x), roundCoord(Math.max(pad(sy) * -1, y)), roundCoord(z)];
  }
  return [
    roundCoord(
      Math.min(bounds.max[0] + pad(sx), Math.max(bounds.min[0] - pad(sx), x))
    ),
    roundCoord(
      Math.min(
        bounds.max[1] + pad(sy),
        Math.max(bounds.min[1] + (sy - 1) / 2, y)
      )
    ),
    roundCoord(
      Math.min(bounds.max[2] + pad(sz), Math.max(bounds.min[2] - pad(sz), z))
    ),
  ];
};
