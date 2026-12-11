import {
  Bounds3,
  DEFAULT_WORLD_BOUNDS,
  Position,
  SymmetryAxes,
  WorldBounds,
} from "./schema";

export const FACE_DIRECTIONS: readonly Position[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
] as const;

const roundCoord = (v: number): number => {
  const rounded = Math.round(v * 10000) / 10000;
  return Object.is(rounded, -0) ? 0 : rounded;
};

export const coordKey = (pos: readonly [number, number, number]): string =>
  `${roundCoord(pos[0])},${roundCoord(pos[1])},${roundCoord(pos[2])}`;

export const parseCoordKey = (key: string): Position => {
  const parts = key.split(",").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    throw new Error(`Invalid coordinate key: "${key}"`);
  }
  return [parts[0]!, parts[1]!, parts[2]!];
};

/**
 * Clamps a position to optional WorldBounds.
 * When `bounds === null` (infinite sandbox), only floors Y at 0 so parts stay above ground.
 */
export const clampPosition = (
  pos: readonly [number, number, number],
  bounds: WorldBounds = DEFAULT_WORLD_BOUNDS,
  step = 1
): Position => {
  const minY = (step - 1) / 2;
  if (!bounds) {
    return [
      roundCoord(pos[0]),
      roundCoord(Math.max(minY, pos[1])),
      roundCoord(pos[2]),
    ];
  }
  const pad = (1 - step) / 2;
  return [
    roundCoord(Math.max(bounds.min[0] - pad, Math.min(bounds.max[0] + pad, pos[0]))),
    roundCoord(Math.max(bounds.min[1] + minY, Math.min(bounds.max[1] + pad, pos[1]))),
    roundCoord(Math.max(bounds.min[2] - pad, Math.min(bounds.max[2] + pad, pos[2]))),
  ];
};

export const snapPosition = (
  pos: readonly [number, number, number],
  bounds: WorldBounds = DEFAULT_WORLD_BOUNDS,
  step = 1
): Position => {
  if (step === 1) {
    return clampPosition(
      [Math.round(pos[0]), Math.round(pos[1]), Math.round(pos[2])],
      bounds,
      1
    );
  }
  // Sub-grid cells sit flush inside unit cells: centers are offset by (step - 1) / 2
  const offset = (step - 1) / 2;
  const snapAxis = (v: number) =>
    roundCoord(Math.round((v - offset) / step) * step + offset);
  return clampPosition(
    [snapAxis(pos[0]), snapAxis(pos[1]), snapAxis(pos[2])],
    bounds,
    step
  );
};

export const getFaceDirection = (faceIndex: number): Position | null => {
  const directionIndex = Math.floor(faceIndex / 2);
  const offset = FACE_DIRECTIONS[directionIndex];
  return offset ? [offset[0], offset[1], offset[2]] : null;
};

export const getAdjacentPosition = (
  pos: readonly [number, number, number],
  faceIndex: number
): Position | null => {
  const offset = getFaceDirection(faceIndex);
  if (!offset) return null;
  return [pos[0] + offset[0], pos[1] + offset[1], pos[2] + offset[2]];
};

export const getBoundingBoxFromPoints = (
  start: readonly [number, number, number],
  end: readonly [number, number, number]
): Bounds3 => ({
  min: [
    Math.min(start[0], end[0]) - 0.5,
    Math.min(start[1], end[1]) - 0.5,
    Math.min(start[2], end[2]) - 0.5,
  ],
  max: [
    Math.max(start[0], end[0]) + 0.5,
    Math.max(start[1], end[1]) + 0.5,
    Math.max(start[2], end[2]) + 0.5,
  ],
});

export const isPositionInBounds = (
  pos: readonly [number, number, number],
  bounds: Bounds3
): boolean =>
  pos[0] >= bounds.min[0] &&
  pos[0] <= bounds.max[0] &&
  pos[1] >= bounds.min[1] &&
  pos[1] <= bounds.max[1] &&
  pos[2] >= bounds.min[2] &&
  pos[2] <= bounds.max[2];

export const getPositionsFromBounds = (bounds: Bounds3): Position[] => {
  const positions: Position[] = [];
  for (let x = bounds.min[0]; x < bounds.max[0]; x++) {
    for (let y = bounds.min[1]; y < bounds.max[1]; y++) {
      for (let z = bounds.min[2]; z < bounds.max[2]; z++) {
        positions.push([x + 0.5, y + 0.5, z + 0.5]);
      }
    }
  }
  return positions;
};

/**
 * Resolves either inclusive integer `[from, to]` corners or an explicit `bounds` AABB
 * into a `Bounds3` suitable for `getPositionsFromBounds` / `getPartIdsInBounds`.
 * Inclusive `[from, to]` expands by ±0.5 so integer grid centers align with `add_parts`.
 */
export const resolveBoxBounds = (box: {
  bounds?: Bounds3;
  from?: Position;
  to?: Position;
}): Bounds3 | null => {
  if (box.from && box.to) {
    return getBoundingBoxFromPoints(
      [
        Math.round(box.from[0]),
        Math.round(box.from[1]),
        Math.round(box.from[2]),
      ],
      [Math.round(box.to[0]), Math.round(box.to[1]), Math.round(box.to[2])]
    );
  }
  return box.bounds ?? null;
};

/**
 * Mirrors positions across the centered origin (x = 0, z = 0) along enabled symmetry axes.
 */
export const expandSymmetryPositions = (
  positions: readonly Position[],
  axes: SymmetryAxes,
  bounds: WorldBounds = DEFAULT_WORLD_BOUNDS,
  step = 1
): Position[] => {
  let current: Position[] = positions.map((p) => [p[0], p[1], p[2]]);

  if (axes.radial4) {
    const radial: Position[] = [];
    for (const [x, y, z] of current) {
      radial.push(
        [x, y, z],
        [-z, y, x],
        [-x, y, -z],
        [z, y, -x]
      );
    }
    current = radial;
  }

  if (axes.x) {
    current = [
      ...current,
      ...current.map((p): Position => [-p[0], p[1], p[2]]),
    ];
  }
  if (axes.y) {
    const mirrorY = bounds ? bounds.min[1] + bounds.max[1] : 0;
    current = [
      ...current,
      ...current.map((p): Position => [p[0], mirrorY - p[1], p[2]]),
    ];
  }
  if (axes.z) {
    current = [
      ...current,
      ...current.map((p): Position => [p[0], p[1], -p[2]]),
    ];
  }

  const seen = new Set<string>();
  const unique: Position[] = [];
  for (const p of current) {
    const clamped = clampPosition(p, bounds, step);
    const key = coordKey(clamped);
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(clamped);
    }
  }
  return unique;
};

/**
 * Generates integer voxel positions forming a solid or hollow sphere.
 */
export const getSpherePositions = (
  center: Position,
  radius: number,
  options: { hollow?: boolean; bounds?: WorldBounds } = {}
): Position[] => {
  const { hollow = false, bounds = DEFAULT_WORLD_BOUNDS } = options;
  const r = Math.max(0, Math.round(radius));
  const r2 = (r + 0.25) * (r + 0.25);
  const innerR2 = hollow ? Math.max(0, r - 0.85) * Math.max(0, r - 0.85) : -1;

  const positions: Position[] = [];
  for (let dx = -r; dx <= r; dx++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dz = -r; dz <= r; dz++) {
        const dist2 = dx * dx + dy * dy + dz * dz;
        if (dist2 <= r2 && dist2 >= innerR2) {
          const x = Math.round(center[0] + dx);
          const y = Math.round(center[1] + dy);
          const z = Math.round(center[2] + dz);
          if (y < 0) continue;
          if (bounds && !isPositionInBounds([x, y, z], bounds)) continue;
          positions.push([x, y, z]);
        }
      }
    }
  }
  return positions;
};
