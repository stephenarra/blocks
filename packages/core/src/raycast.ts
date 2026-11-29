import { coordKey } from "./math";
import { type Position, type SceneState } from "./schema";
import { getPartIdsAt, type SpatialIndex } from "./spatial";

export interface VoxelRayHit {
  kind: "part" | "plane";
  partId?: string;
  position: Position;
  faceNormal: Position;
  distance: number;
  point: Position;
}

export interface RaycastVoxelOptions {
  /** Maximum ray march distance in world units (default 160) */
  maxDistance?: number;
  /** Y elevation of the ground/workplane in grid units (default 0 -> plane at y = -0.5) */
  workplaneY?: number;
}

/**
 * Fast O(distance) 3D DDA (Amanatides & Woo) raycast against a voxel SpatialIndex.
 * Runs in microseconds regardless of whether the scene has 10 or 50,000 parts.
 *
 * Grid convention: integer cell (ix, iy, iz) occupies [ix - 0.5, ix + 0.5] on each axis,
 * and the ground/workplane sits at y = workplaneY - 0.5.
 */
export const raycastVoxelGrid = (
  origin: readonly [number, number, number],
  direction: readonly [number, number, number],
  state: Pick<SceneState, "parts" | "layers">,
  spatialIndex: SpatialIndex,
  options: RaycastVoxelOptions = {}
): VoxelRayHit | null => {
  const maxDistance = options.maxDistance ?? 160;
  const workplaneY = options.workplaneY ?? 0;

  const len = Math.hypot(direction[0], direction[1], direction[2]);
  if (len < 1e-8) return null;

  const dx = direction[0] / len;
  const dy = direction[1] / len;
  const dz = direction[2] / len;

  // Precompute ground/workplane intersection distance (plane at y = workplaneY - 0.5)
  const planeY = workplaneY - 0.5;
  let planeDist = Infinity;
  if (Math.abs(dy) > 1e-6) {
    const t = (planeY - origin[1]) / dy;
    if (t >= 0 && t <= maxDistance) {
      planeDist = t;
    }
  }

  // Shift coordinates by +0.5 so cell boundaries lie on exact integers
  const sx = origin[0] + 0.5;
  const sy = origin[1] + 0.5;
  const sz = origin[2] + 0.5;

  let ix = Math.floor(sx);
  let iy = Math.floor(sy);
  let iz = Math.floor(sz);

  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

  const tDeltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = stepY !== 0 ? Math.abs(1 / dy) : Infinity;
  const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dz) : Infinity;

  let tMaxX =
    stepX > 0
      ? (ix + 1 - sx) * tDeltaX
      : stepX < 0
        ? (sx - ix) * tDeltaX
        : Infinity;
  let tMaxY =
    stepY > 0
      ? (iy + 1 - sy) * tDeltaY
      : stepY < 0
        ? (sy - iy) * tDeltaY
        : Infinity;
  let tMaxZ =
    stepZ > 0
      ? (iz + 1 - sz) * tDeltaZ
      : stepZ < 0
        ? (sz - iz) * tDeltaZ
        : Infinity;

  let t = 0;
  let lastNormal: Position = [0, 1, 0];
  const maxSteps = Math.ceil(maxDistance * 3);

  for (let step = 0; step < maxSteps && t <= maxDistance; step++) {
    // If we crossed past the workplane before hitting a part, return the plane hit
    if (planeDist < t) {
      const px = origin[0] + dx * planeDist;
      const pz = origin[2] + dz * planeDist;
      return {
        kind: "plane",
        position: [Math.round(px), workplaneY, Math.round(pz)],
        faceNormal: [0, 1, 0],
        distance: planeDist,
        point: [px, planeY, pz],
      };
    }

    const ids = getPartIdsAt(spatialIndex, [ix, iy, iz]);
    if (ids.length > 0) {
      for (const id of ids) {
        const part = state.parts[id];
        if (!part) continue;
        if (!state.layers[part.layer]?.visible) continue;
        return {
          kind: "part",
          partId: id,
          position: [ix, iy, iz],
          faceNormal: lastNormal,
          distance: t,
          point: [origin[0] + dx * t, origin[1] + dy * t, origin[2] + dz * t],
        };
      }
    }

    // Advance to the next voxel boundary along the shortest axis
    if (tMaxX < tMaxY) {
      if (tMaxX < tMaxZ) {
        t = tMaxX;
        tMaxX += tDeltaX;
        ix += stepX;
        lastNormal = [-stepX, 0, 0];
      } else {
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        iz += stepZ;
        lastNormal = [0, 0, -stepZ];
      }
    } else if (tMaxY < tMaxZ) {
      t = tMaxY;
      tMaxY += tDeltaY;
      iy += stepY;
      lastNormal = [0, -stepY, 0];
    } else {
      t = tMaxZ;
      tMaxZ += tDeltaZ;
      iz += stepZ;
      lastNormal = [0, 0, -stepZ];
    }
  }

  if (planeDist <= maxDistance) {
    const px = origin[0] + dx * planeDist;
    const pz = origin[2] + dz * planeDist;
    return {
      kind: "plane",
      position: [Math.round(px), workplaneY, Math.round(pz)],
      faceNormal: [0, 1, 0],
      distance: planeDist,
      point: [px, planeY, pz],
    };
  }

  return null;
};

/** Helper to check if a raycast hit matches a specific coordinate key */
export const rayHitCoordKey = (hit: VoxelRayHit): string =>
  coordKey(hit.position);
