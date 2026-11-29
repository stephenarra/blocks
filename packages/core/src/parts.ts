import { z } from "zod";
import { createRegistry } from "./registry";

export type PartCategory = "shape" | "functional" | "decor";
export type PartColliderKind = "box" | "convex_hull" | "cylinder" | "sphere";

export const QuarterTurnSchema = z.tuple([
  z.number().int().min(0).max(3),
  z.number().int().min(0).max(3),
  z.number().int().min(0).max(3),
]);
export type QuarterTurn = z.infer<typeof QuarterTurnSchema>;

export const DEFAULT_PART_KIND = "cube" as const;
export const DEFAULT_ROTATION: QuarterTurn = [0, 0, 0];

export const SHAPED_PART_KINDS = [
  "cube",
  "wedge",
  "corner_wedge",
  "cylinder",
  "arch",
  "dome",
  "plate",
  "stairs",
] as const;

export type ShapedPartKind = (typeof SHAPED_PART_KINDS)[number];

export interface PartPhysicsDefaults {
  mass: number;
  friction: number;
  restitution: number;
  collider: PartColliderKind;
}

export interface PartDefinition {
  kind: string;
  label: string;
  category: PartCategory;
  /** Grid footprint in cells (default [1, 1, 1]) */
  footprint?: [number, number, number];
  physics: PartPhysicsDefaults;
  defaultProps?: Record<string, unknown>;
  /** Cost in budget-limited party games (default 1) */
  budgetCost?: number;
}

const DEFAULT_PHYSICS: PartPhysicsDefaults = {
  mass: 1,
  friction: 0.6,
  restitution: 0.1,
  collider: "box",
};

export const BUILTIN_PARTS: readonly PartDefinition[] = [
  {
    kind: "cube",
    label: "Block",
    category: "shape",
    physics: { ...DEFAULT_PHYSICS },
    budgetCost: 1,
  },
  {
    kind: "wedge",
    label: "Slope",
    category: "shape",
    physics: { ...DEFAULT_PHYSICS, mass: 0.5, collider: "convex_hull" },
    budgetCost: 1,
  },
  {
    kind: "corner_wedge",
    label: "Corner",
    category: "shape",
    physics: { ...DEFAULT_PHYSICS, mass: 0.35, collider: "convex_hull" },
    budgetCost: 1,
  },
  {
    kind: "cylinder",
    label: "Cylinder",
    category: "shape",
    physics: { ...DEFAULT_PHYSICS, mass: 0.8, collider: "cylinder" },
    budgetCost: 1,
  },
  {
    kind: "arch",
    label: "Arch",
    category: "shape",
    physics: { ...DEFAULT_PHYSICS, mass: 0.75, collider: "box" },
    budgetCost: 1,
  },
  {
    kind: "dome",
    label: "Dome",
    category: "shape",
    physics: { ...DEFAULT_PHYSICS, mass: 0.6, collider: "sphere" },
    budgetCost: 1,
  },
  {
    kind: "plate",
    label: "Plate",
    category: "shape",
    physics: { ...DEFAULT_PHYSICS, mass: 0.5, collider: "box" },
    budgetCost: 1,
  },
  {
    kind: "stairs",
    label: "Stairs",
    category: "shape",
    physics: { ...DEFAULT_PHYSICS, mass: 0.7, collider: "convex_hull" },
    budgetCost: 1,
  },
];

export const partRegistry = createRegistry(
  BUILTIN_PARTS,
  (def) => def.kind,
  DEFAULT_PART_KIND
);

export const PART_REGISTRY: Record<string, PartDefinition> = partRegistry.items;

/**
 * Registers a custom PartDefinition into the shared registry.
 * Returns an unregister disposer for clean plugin/test lifecycles.
 */
export const registerPart = (definition: PartDefinition): (() => void) =>
  partRegistry.register(definition);

export const getPartDefinition = (kind?: string): PartDefinition =>
  partRegistry.get(kind);

export const listPartDefinitions = (
  category?: PartCategory
): PartDefinition[] =>
  partRegistry.list(category ? (def) => def.category === category : undefined);

export const isZeroRotation = (rotation?: QuarterTurn | null): boolean =>
  !rotation || (rotation[0] === 0 && rotation[1] === 0 && rotation[2] === 0);

export const normalizeRotation = (
  rotation?: QuarterTurn | null
): QuarterTurn | undefined => {
  if (!rotation) return undefined;
  const rx = ((Math.round(rotation[0]) % 4) + 4) % 4;
  const ry = ((Math.round(rotation[1]) % 4) + 4) % 4;
  const rz = ((Math.round(rotation[2]) % 4) + 4) % 4;
  if (rx === 0 && ry === 0 && rz === 0) return undefined;
  return [rx, ry, rz];
};

export const rotateQuarterTurn = (
  rotation: QuarterTurn | undefined | null,
  axis: "x" | "y" | "z" = "y",
  delta = 1
): QuarterTurn => {
  const [rx, ry, rz] = rotation ?? DEFAULT_ROTATION;
  const wrap = (v: number) => ((v % 4) + 4) % 4;
  if (axis === "x") return [wrap(rx + delta), ry, rz];
  if (axis === "z") return [rx, ry, wrap(rz + delta)];
  return [rx, wrap(ry + delta), rz];
};

/**
 * Magnetic Auto-Orient: computes an intuitive 90° QuarterTurn so directional parts
 * automatically flare/point outward along the hovered surface normal.
 */
export const getAutoRotationForNormal = (
  kind: string,
  normal?: readonly [number, number, number] | null
): QuarterTurn => {
  if (!normal || kind === DEFAULT_PART_KIND) {
    return [...DEFAULT_ROTATION];
  }
  const [nx, ny, nz] = normal;

  // Wedges flare outward like rocket fins / car spoilers on side faces
  if (kind === "wedge") {
    if (nx > 0.5) return [0, 0, 0];
    if (nx < -0.5) return [0, 2, 0];
    if (nz > 0.5) return [0, 3, 0];
    if (nz < -0.5) return [0, 1, 0];
    if (ny < -0.5) return [2, 0, 0];
    return [0, 0, 0];
  }

  // Align local +Y axis with the hit face normal (domes, cylinders, plates, arches, etc.)
  if (ny > 0.5) return [0, 0, 0];
  if (ny < -0.5) return [2, 0, 0];
  if (nx > 0.5) return [0, 0, 3];
  if (nx < -0.5) return [0, 0, 1];
  if (nz > 0.5) return [1, 0, 0];
  if (nz < -0.5) return [3, 0, 0];
  return [...DEFAULT_ROTATION];
};
