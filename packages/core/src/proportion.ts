import type { Part } from "./schema";
import {
  rotateVectorByQuarterTurn,
  unrotateVectorByQuarterTurn,
  type QuarterTurn,
} from "./parts";

/** World-space quantum. Occupancy, snapping, and face alignment all use this lattice. */
export const PROPORTION_QUANTUM = 0.25;

export type OccupancyClass = "solid" | "shell";

export type ProportionPresetId =
  | "brick"
  | "plate"
  | "slab"
  | "panel"
  | "post"
  | "beam"
  | "arch"
  | "slope";

export interface ProportionPreset {
  id: ProportionPresetId;
  label: string;
  kind: string;
  /** Omitted scale means the unit cube `[1, 1, 1]`. */
  scale?: readonly [number, number, number];
  occupancy: OccupancyClass;
}

export const PROPORTION_PRESETS: readonly ProportionPreset[] = [
  { id: "brick", label: "Brick", kind: "cube", occupancy: "solid" },
  {
    id: "plate",
    label: "Plate",
    kind: "plate",
    scale: [1, 0.25, 1],
    occupancy: "solid",
  },
  {
    id: "slab",
    label: "Slab",
    kind: "plate",
    scale: [1, 0.5, 1],
    occupancy: "solid",
  },
  {
    id: "panel",
    label: "Panel",
    kind: "cube",
    scale: [0.25, 1, 1],
    occupancy: "solid",
  },
  {
    id: "post",
    label: "Post",
    kind: "cylinder",
    scale: [0.25, 1, 0.25],
    occupancy: "solid",
  },
  {
    id: "beam",
    label: "Beam",
    kind: "cube",
    scale: [1, 0.25, 0.25],
    occupancy: "solid",
  },
  { id: "arch", label: "Arch", kind: "arch", occupancy: "shell" },
  { id: "slope", label: "Slope", kind: "wedge", occupancy: "solid" },
];

const PRESET_BY_ID = new Map<string, ProportionPreset>(
  PROPORTION_PRESETS.map((preset) => [preset.id, preset])
);

export const getProportionPreset = (id: string): ProportionPreset | undefined =>
  PRESET_BY_ID.get(id);

const UNIT_SCALE: readonly [number, number, number] = [1, 1, 1];

/**
 * Maps a local `[sx, sy, sz]` onto world axes for a quarter-turn.
 * Uses the same XYZ Euler order as `rotateVectorByQuarterTurn` (Z, then Y, then X).
 */
export const rotateScale = (
  scale: readonly [number, number, number],
  rotation?: QuarterTurn
): [number, number, number] => {
  const world: [number, number, number] = [0, 0, 0];
  const axes: readonly (readonly [number, number, number])[] = [
    [scale[0], 0, 0],
    [0, scale[1], 0],
    [0, 0, scale[2]],
  ];
  for (const axis of axes) {
    const rotated = rotateVectorByQuarterTurn(axis, rotation);
    world[0] += Math.abs(rotated[0]);
    world[1] += Math.abs(rotated[1]);
    world[2] += Math.abs(rotated[2]);
  }
  return world;
};

export interface ResolvedSolid {
  center: [number, number, number];
  size: [number, number, number];
  halfExtents: [number, number, number];
  occupancy: OccupancyClass;
  isLegacyPlate: boolean;
}

export type SolidInput = Pick<Part, "position" | "kind" | "scale" | "rotation">;

/**
 * Legacy unit plates bake a half-height box translated by -0.25 on local Y
 * (see `createPlateGeometry` and the Rapier plate offset). Explicit scales,
 * including plates, stay centered on `position`.
 */
export const resolveSolid = (part: SolidInput): ResolvedSolid => {
  const isLegacyPlate = part.kind === "plate" && !part.scale;
  const localSize: readonly [number, number, number] = isLegacyPlate
    ? [1, 0.5, 1]
    : part.scale ?? UNIT_SCALE;
  const size = rotateScale(localSize, part.rotation);
  const shift = isLegacyPlate
    ? rotateVectorByQuarterTurn([0, -0.25, 0], part.rotation)
    : [0, 0, 0];
  const center: [number, number, number] = [
    part.position[0] + shift[0],
    part.position[1] + shift[1],
    part.position[2] + shift[2],
  ];
  return {
    center,
    size,
    halfExtents: [size[0] / 2, size[1] / 2, size[2] / 2],
    occupancy: part.kind === "arch" ? "shell" : "solid",
    isLegacyPlate,
  };
};

export const quantumKey = (qx: number, qy: number, qz: number): string =>
  `${qx},${qy},${qz}`;

/** Shrink AABBs so parts that only share a face never claim the same quantum. */
const OCCUPANCY_INSET = 1e-4;

/**
 * Doorway of `createArchGeometry`: semicircle radius 0.32 centered at the
 * bottom face `(0, -0.5)`, running through the full local Z depth.
 */
const ARCH_DOOR_RADIUS = 0.32;
const ARCH_DOOR_CENTER_Y = -0.5;

const boundsOf = (
  solid: ResolvedSolid
): {
  min: [number, number, number];
  max: [number, number, number];
} => ({
  min: [
    solid.center[0] - solid.halfExtents[0],
    solid.center[1] - solid.halfExtents[1],
    solid.center[2] - solid.halfExtents[2],
  ],
  max: [
    solid.center[0] + solid.halfExtents[0],
    solid.center[1] + solid.halfExtents[1],
    solid.center[2] + solid.halfExtents[2],
  ],
});

const quantumRange = (min: number, max: number): [number, number] | null => {
  if (!(max > min) || !Number.isFinite(min) || !Number.isFinite(max)) return null;
  const start = Math.floor(min / PROPORTION_QUANTUM);
  const end = Math.ceil(max / PROPORTION_QUANTUM) - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return [start, end];
};

const isArchDoorwayCell = (
  part: SolidInput,
  center: readonly [number, number, number],
  qx: number,
  qy: number,
  qz: number
): boolean => {
  const scale = part.scale ?? UNIT_SCALE;
  const local = unrotateVectorByQuarterTurn(
    [
      (qx + 0.5) * PROPORTION_QUANTUM - center[0],
      (qy + 0.5) * PROPORTION_QUANTUM - center[1],
      (qz + 0.5) * PROPORTION_QUANTUM - center[2],
    ],
    part.rotation
  );
  return (
    Math.abs(local[0]) < ARCH_DOOR_RADIUS * scale[0] &&
    local[1] < (ARCH_DOOR_CENTER_Y + ARCH_DOOR_RADIUS) * scale[1]
  );
};

/**
 * Quantum cells strictly inside the solid's AABB. Shells (arches) drop cells
 * whose centers sit in the doorway, so a part can occupy the opening.
 */
export const getOccupancyCells = (part: SolidInput): string[] => {
  const solid = resolveSolid(part);
  const bounds = boundsOf(solid);
  const ranges = [0, 1, 2].map((axis) =>
    quantumRange(
      bounds.min[axis]! + OCCUPANCY_INSET,
      bounds.max[axis]! - OCCUPANCY_INSET
    )
  );
  if (ranges.some((range) => range === null)) return [];
  const [xRange, yRange, zRange] = ranges as [
    [number, number],
    [number, number],
    [number, number],
  ];
  const shell = solid.occupancy === "shell";
  const keys: string[] = [];
  for (let qx = xRange[0]; qx <= xRange[1]; qx++) {
    for (let qy = yRange[0]; qy <= yRange[1]; qy++) {
      for (let qz = zRange[0]; qz <= zRange[1]; qz++) {
        if (shell && isArchDoorwayCell(part, solid.center, qx, qy, qz)) continue;
        keys.push(quantumKey(qx, qy, qz));
      }
    }
  }
  return keys;
};

const intervalsOverlap = (
  a0: number,
  a1: number,
  b0: number,
  b1: number,
  eps: number
): boolean => a0 < b1 - eps && b0 < a1 - eps;

const intervalsTouch = (
  a0: number,
  a1: number,
  b0: number,
  b1: number,
  eps: number
): boolean => Math.abs(a1 - b0) <= eps || Math.abs(b1 - a0) <= eps;

const aabbInteriorsOverlap = (
  a: ResolvedSolid,
  b: ResolvedSolid,
  eps = OCCUPANCY_INSET
): boolean => {
  const ab = boundsOf(a);
  const bb = boundsOf(b);
  for (let axis = 0; axis < 3; axis++) {
    if (
      !intervalsOverlap(
        ab.min[axis]!,
        ab.max[axis]!,
        bb.min[axis]!,
        bb.max[axis]!,
        eps
      )
    ) {
      return false;
    }
  }
  return true;
};

const shareOccupancyCell = (a: SolidInput, b: SolidInput): boolean => {
  const cellsA = getOccupancyCells(a);
  const cellsB = getOccupancyCells(b);
  const [smaller, larger] =
    cellsA.length <= cellsB.length ? [cellsA, cellsB] : [cellsB, cellsA];
  const set = new Set(smaller);
  return larger.some((key) => set.has(key));
};

/**
 * True when the solids claim the same space. Solid parts use a strict AABB
 * test; if either part is a shell, doorway cells are ignored via quantum keys.
 */
export const solidsOverlap = (a: SolidInput, b: SolidInput): boolean => {
  const solidA = resolveSolid(a);
  const solidB = resolveSolid(b);
  if (!aabbInteriorsOverlap(solidA, solidB)) return false;
  if (solidA.occupancy !== "shell" && solidB.occupancy !== "shell") return true;
  return shareOccupancyCell(a, b);
};

/**
 * Face contact: two axes have a positive overlap and the third pair of faces
 * meet within `eps`. Edge and corner contacts are not faces.
 */
export const areSolidsFaceAdjacent = (
  a: ResolvedSolid,
  b: ResolvedSolid,
  eps = OCCUPANCY_INSET
): boolean => {
  const ab = boundsOf(a);
  const bb = boundsOf(b);
  let overlapping = 0;
  let touching = 0;
  for (let axis = 0; axis < 3; axis++) {
    const a0 = ab.min[axis]!;
    const a1 = ab.max[axis]!;
    const b0 = bb.min[axis]!;
    const b1 = bb.max[axis]!;
    if (intervalsOverlap(a0, a1, b0, b1, eps)) overlapping += 1;
    else if (intervalsTouch(a0, a1, b0, b1, eps)) touching += 1;
    else return false;
  }
  return overlapping === 2 && touching === 1;
};

const LATTICE_EXTENT_EPS = 1e-6;

const isLatticeExtent = (extent: number): 1 | 0.5 | 0.25 | null => {
  if (Math.abs(extent - 1) < LATTICE_EXTENT_EPS) return 1;
  if (Math.abs(extent - 0.5) < LATTICE_EXTENT_EPS) return 0.5;
  if (Math.abs(extent - PROPORTION_QUANTUM) < LATTICE_EXTENT_EPS) {
    return PROPORTION_QUANTUM;
  }
  return null;
};

/** Step used to snap one axis. Lattice heights use themselves; other extents use Q. */
export const snapStepForExtent = (extent: number): number =>
  isLatticeExtent(extent) ?? PROPORTION_QUANTUM;

const roundSnap = (value: number): number => {
  const rounded = Math.round(value * 10000) / 10000;
  return Object.is(rounded, -0) ? 0 : rounded;
};

/**
 * Snaps a center so the part's faces land on the 0.25 lattice.
 * Extents 1, 0.5, and 0.25 nest flush inside unit cells (same offset rule as
 * `snapPosition`). Any other positive extent snaps its min face onto a quantum plane.
 */
export const snapCenterForAxis = (value: number, extent: number): number => {
  const safeExtent = extent > 0 ? extent : PROPORTION_QUANTUM;
  const lattice = isLatticeExtent(safeExtent);
  if (lattice !== null) {
    const offset = (lattice - 1) / 2;
    return roundSnap(Math.round((value - offset) / lattice) * lattice + offset);
  }
  const minFace =
    Math.round((value - safeExtent / 2) / PROPORTION_QUANTUM) * PROPORTION_QUANTUM;
  return roundSnap(minFace + safeExtent / 2);
};

export const snapPositionForScale = (
  position: readonly [number, number, number],
  worldSize: readonly [number, number, number]
): [number, number, number] => [
  snapCenterForAxis(position[0], worldSize[0]),
  snapCenterForAxis(position[1], worldSize[1]),
  snapCenterForAxis(position[2], worldSize[2]),
];
