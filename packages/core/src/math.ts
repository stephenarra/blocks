import { Bounds3, DEFAULT_GRID_SIZE, Position } from "./schema";

export const FACE_DIRECTIONS: readonly Position[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
] as const;

export const coordKey = (pos: readonly [number, number, number]): string =>
  `${pos[0]},${pos[1]},${pos[2]}`;

export const parseCoordKey = (key: string): Position => {
  const parts = key.split(",").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    throw new Error(`Invalid coordinate key: "${key}"`);
  }
  return [parts[0], parts[1], parts[2]];
};

export const clampPosition = (
  pos: readonly [number, number, number],
  gridSize = DEFAULT_GRID_SIZE
): Position => [
  Math.max(0, Math.min(gridSize, pos[0])),
  Math.max(0, Math.min(gridSize, pos[1])),
  Math.max(0, Math.min(gridSize, pos[2])),
];

export const snapPosition = (
  pos: readonly [number, number, number],
  gridSize = DEFAULT_GRID_SIZE
): Position =>
  clampPosition([Math.round(pos[0]), Math.round(pos[1]), Math.round(pos[2])], gridSize);

export const getAdjacentPosition = (
  pos: readonly [number, number, number],
  faceIndex: number
): Position | null => {
  const directionIndex = Math.floor(faceIndex / 2);
  const offset = FACE_DIRECTIONS[directionIndex];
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
