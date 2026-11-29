import { z } from "zod";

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

export const PART_REGISTRY: Record<string, PartDefinition> = Object.fromEntries(
  BUILTIN_PARTS.map((def) => [def.kind, def])
);

/**
 * Registers a custom PartDefinition into the shared registry.
 * Enables modular extensions (functional toy parts, community packs, game modes).
 */
export const registerPart = (definition: PartDefinition): PartDefinition => {
  PART_REGISTRY[definition.kind] = definition;
  return definition;
};

export const getPartDefinition = (kind?: string): PartDefinition =>
  (kind ? PART_REGISTRY[kind] : undefined) ?? PART_REGISTRY[DEFAULT_PART_KIND]!;

export const listPartDefinitions = (
  category?: PartCategory
): PartDefinition[] => {
  const all = Object.values(PART_REGISTRY);
  return category ? all.filter((def) => def.category === category) : all;
};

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
