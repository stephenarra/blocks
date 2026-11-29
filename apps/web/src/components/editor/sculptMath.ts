import type { Position } from "@blocks/core";

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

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
