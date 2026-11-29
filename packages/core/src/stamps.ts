import { z } from "zod";
import { MaterialIdSchema } from "./materials";
import { QuarterTurnSchema, rotateQuarterTurn, type QuarterTurn } from "./parts";
import { createRegistry } from "./registry";

export const StampPartSchema = z.object({
  offset: z.tuple([z.number(), z.number(), z.number()]),
  color: z.string().optional(),
  kind: z.string().optional(),
  rotation: QuarterTurnSchema.optional(),
  material: MaterialIdSchema.optional(),
  /** If true, inherits the user's currently selected color */
  useActiveColor: z.boolean().optional(),
});
export type StampPart = z.infer<typeof StampPartSchema>;

export type StampCategory =
  | "nature"
  | "vehicle"
  | "character"
  | "structure"
  | "chassis";

export interface StampDefinition {
  id: string;
  label: string;
  category: StampCategory;
  parts: readonly StampPart[];
}

export const BUILTIN_STAMPS: readonly StampDefinition[] = [
  {
    id: "tree",
    label: "Tree",
    category: "nature",
    parts: [
      { offset: [0, 0, 0], color: "#854D0E", kind: "cylinder" },
      { offset: [0, 1, 0], color: "#854D0E", kind: "cylinder" },
      { offset: [0, 2, 0], color: "#22C55E", kind: "cube" },
      { offset: [1, 2, 0], color: "#22C55E", kind: "cube" },
      { offset: [-1, 2, 0], color: "#22C55E", kind: "cube" },
      { offset: [0, 2, 1], color: "#22C55E", kind: "cube" },
      { offset: [0, 2, -1], color: "#22C55E", kind: "cube" },
      { offset: [0, 3, 0], color: "#15803D", kind: "dome" },
    ],
  },
  {
    id: "rocket",
    label: "Rocket",
    category: "vehicle",
    parts: [
      { offset: [0, 0, 0], color: "#F97316", kind: "cylinder", material: "emissive" },
      { offset: [1, 0, 0], color: "#EF4444", kind: "wedge", rotation: [0, 0, 0] },
      { offset: [-1, 0, 0], color: "#EF4444", kind: "wedge", rotation: [0, 2, 0] },
      { offset: [0, 0, 1], color: "#EF4444", kind: "wedge", rotation: [0, 3, 0] },
      { offset: [0, 0, -1], color: "#EF4444", kind: "wedge", rotation: [0, 1, 0] },
      { offset: [0, 1, 0], color: "#FFFFFF", kind: "cylinder", material: "glossy" },
      { offset: [0, 2, 0], color: "#38BDF8", kind: "cylinder", material: "glass" },
      { offset: [0, 3, 0], color: "#EF4444", kind: "dome", material: "glossy" },
    ],
  },
  {
    id: "car",
    label: "Mini Car",
    category: "vehicle",
    parts: [
      // 4 wheels
      { offset: [-1, 0, -1], color: "#1E293B", kind: "cylinder", rotation: [1, 0, 0] },
      { offset: [1, 0, -1], color: "#1E293B", kind: "cylinder", rotation: [1, 0, 0] },
      { offset: [-1, 0, 1], color: "#1E293B", kind: "cylinder", rotation: [1, 0, 0] },
      { offset: [1, 0, 1], color: "#1E293B", kind: "cylinder", rotation: [1, 0, 0] },
      // Chassis
      { offset: [-1, 0, 0], useActiveColor: true, kind: "plate", material: "glossy" },
      { offset: [0, 0, 0], useActiveColor: true, kind: "plate", material: "glossy" },
      { offset: [1, 0, 0], useActiveColor: true, kind: "plate", material: "glossy" },
      // Cabin & windshield
      { offset: [0, 1, 0], color: "#7DD3FC", kind: "wedge", rotation: [0, 0, 0], material: "glass" },
      { offset: [-1, 1, 0], useActiveColor: true, kind: "cube", material: "glossy" },
    ],
  },
  {
    id: "eyes",
    label: "Eyes",
    category: "character",
    parts: [
      { offset: [-1, 0, 0], color: "#FFFFFF", kind: "dome", rotation: [1, 0, 0], material: "glossy" },
      { offset: [1, 0, 0], color: "#FFFFFF", kind: "dome", rotation: [1, 0, 0], material: "glossy" },
    ],
  },
  {
    id: "archway",
    label: "Archway",
    category: "structure",
    parts: [
      { offset: [-1, 0, 0], useActiveColor: true, kind: "cube" },
      { offset: [1, 0, 0], useActiveColor: true, kind: "cube" },
      { offset: [-1, 1, 0], useActiveColor: true, kind: "cube" },
      { offset: [0, 1, 0], useActiveColor: true, kind: "arch" },
      { offset: [1, 1, 0], useActiveColor: true, kind: "cube" },
    ],
  },
  {
    id: "tower",
    label: "Turret",
    category: "structure",
    parts: [
      { offset: [0, 0, 0], useActiveColor: true, kind: "cylinder" },
      { offset: [0, 1, 0], useActiveColor: true, kind: "cylinder" },
      { offset: [0, 2, 0], useActiveColor: true, kind: "cube" },
      { offset: [0, 3, 0], color: "#EF4444", kind: "dome" },
    ],
  },
  {
    id: "chair",
    label: "Chair",
    category: "structure",
    parts: [
      { offset: [0, 0, 0], useActiveColor: true, kind: "stairs" },
      { offset: [0, 1, 0], useActiveColor: true, kind: "plate", rotation: [0, 0, 3] },
    ],
  },
  {
    id: "flower",
    label: "Flower",
    category: "nature",
    parts: [
      { offset: [0, 0, 0], color: "#22C55E", kind: "cylinder" },
      { offset: [0, 1, 0], color: "#FACC15", kind: "dome" },
      { offset: [1, 1, 0], color: "#EC4899", kind: "plate" },
      { offset: [-1, 1, 0], color: "#EC4899", kind: "plate" },
      { offset: [0, 1, 1], color: "#EC4899", kind: "plate" },
      { offset: [0, 1, -1], color: "#EC4899", kind: "plate" },
    ],
  },
  // Starter Chassis Templates — fast starting silhouettes for Toybox & Party Rush
  {
    id: "chassis_car",
    label: "Car Chassis",
    category: "chassis",
    parts: [
      // 4 wide wheels
      { offset: [-2, 0, -2], color: "#1E293B", kind: "cylinder", rotation: [1, 0, 0] },
      { offset: [2, 0, -2], color: "#1E293B", kind: "cylinder", rotation: [1, 0, 0] },
      { offset: [-2, 0, 2], color: "#1E293B", kind: "cylinder", rotation: [1, 0, 0] },
      { offset: [2, 0, 2], color: "#1E293B", kind: "cylinder", rotation: [1, 0, 0] },
      // Floor pan & axles
      { offset: [-2, 0, -1], color: "#475569", kind: "plate", material: "metallic" },
      { offset: [-2, 0, 0], color: "#475569", kind: "plate", material: "metallic" },
      { offset: [-2, 0, 1], color: "#475569", kind: "plate", material: "metallic" },
      { offset: [-1, 0, -1], useActiveColor: true, kind: "plate", material: "glossy" },
      { offset: [-1, 0, 0], useActiveColor: true, kind: "plate", material: "glossy" },
      { offset: [-1, 0, 1], useActiveColor: true, kind: "plate", material: "glossy" },
      { offset: [0, 0, -1], useActiveColor: true, kind: "plate", material: "glossy" },
      { offset: [0, 0, 0], useActiveColor: true, kind: "plate", material: "glossy" },
      { offset: [0, 0, 1], useActiveColor: true, kind: "plate", material: "glossy" },
      { offset: [1, 0, -1], useActiveColor: true, kind: "plate", material: "glossy" },
      { offset: [1, 0, 0], useActiveColor: true, kind: "plate", material: "glossy" },
      { offset: [1, 0, 1], useActiveColor: true, kind: "plate", material: "glossy" },
      { offset: [2, 0, -1], color: "#475569", kind: "plate", material: "metallic" },
      { offset: [2, 0, 0], color: "#475569", kind: "plate", material: "metallic" },
      { offset: [2, 0, 1], color: "#475569", kind: "plate", material: "metallic" },
      // Sloped nose & rear deck
      { offset: [3, 0, -1], useActiveColor: true, kind: "wedge", rotation: [0, 0, 0], material: "glossy" },
      { offset: [3, 0, 0], useActiveColor: true, kind: "wedge", rotation: [0, 0, 0], material: "glossy" },
      { offset: [3, 0, 1], useActiveColor: true, kind: "wedge", rotation: [0, 0, 0], material: "glossy" },
      // Windshield
      { offset: [1, 1, -1], color: "#7DD3FC", kind: "wedge", rotation: [0, 0, 0], material: "glass" },
      { offset: [1, 1, 0], color: "#7DD3FC", kind: "wedge", rotation: [0, 0, 0], material: "glass" },
      { offset: [1, 1, 1], color: "#7DD3FC", kind: "wedge", rotation: [0, 0, 0], material: "glass" },
    ],
  },
  {
    id: "chassis_rocket",
    label: "Rocket Base",
    category: "chassis",
    parts: [
      // Glowing engine nozzle
      { offset: [0, 0, 0], color: "#F97316", kind: "cylinder", material: "emissive" },
      // 4 stabilizer fins
      { offset: [2, 0, 0], color: "#EF4444", kind: "wedge", rotation: [0, 0, 0], material: "glossy" },
      { offset: [-2, 0, 0], color: "#EF4444", kind: "wedge", rotation: [0, 2, 0], material: "glossy" },
      { offset: [0, 0, 2], color: "#EF4444", kind: "wedge", rotation: [0, 3, 0], material: "glossy" },
      { offset: [0, 0, -2], color: "#EF4444", kind: "wedge", rotation: [0, 1, 0], material: "glossy" },
      { offset: [1, 0, 0], color: "#CBD5E1", kind: "cube", material: "metallic" },
      { offset: [-1, 0, 0], color: "#CBD5E1", kind: "cube", material: "metallic" },
      { offset: [0, 0, 1], color: "#CBD5E1", kind: "cube", material: "metallic" },
      { offset: [0, 0, -1], color: "#CBD5E1", kind: "cube", material: "metallic" },
      // Fuselage core
      { offset: [0, 1, 0], useActiveColor: true, kind: "cylinder", material: "glossy" },
      { offset: [0, 2, 0], useActiveColor: true, kind: "cylinder", material: "glossy" },
      { offset: [0, 3, 0], color: "#38BDF8", kind: "cylinder", material: "glass" },
      { offset: [0, 4, 0], color: "#EF4444", kind: "dome", material: "glossy" },
    ],
  },
  {
    id: "chassis_mech",
    label: "Mech Frame",
    category: "chassis",
    parts: [
      // Feet & legs
      { offset: [-1, 0, 0], color: "#334155", kind: "cube", material: "metallic" },
      { offset: [1, 0, 0], color: "#334155", kind: "cube", material: "metallic" },
      { offset: [-1, 1, 0], color: "#64748B", kind: "cylinder", material: "metallic" },
      { offset: [1, 1, 0], color: "#64748B", kind: "cylinder", material: "metallic" },
      // Pelvis & Torso
      { offset: [0, 2, 0], color: "#475569", kind: "cube", material: "metallic" },
      { offset: [-1, 3, 0], useActiveColor: true, kind: "cube", material: "glossy" },
      { offset: [0, 3, 0], useActiveColor: true, kind: "cube", material: "glossy" },
      { offset: [1, 3, 0], useActiveColor: true, kind: "cube", material: "glossy" },
      // Shoulder mounts & visor
      { offset: [-2, 3, 0], color: "#94A3B8", kind: "dome", rotation: [0, 0, 1], material: "metallic" },
      { offset: [2, 3, 0], color: "#94A3B8", kind: "dome", rotation: [0, 0, 3], material: "metallic" },
      { offset: [0, 4, 0], color: "#38BDF8", kind: "cube", material: "emissive" },
    ],
  },
  {
    id: "chassis_house",
    label: "Cottage Base",
    category: "chassis",
    parts: [
      // Corners & walls (3x3 footprint with open front arch)
      { offset: [-2, 0, -2], useActiveColor: true, kind: "cube" },
      { offset: [-1, 0, -2], useActiveColor: true, kind: "cube" },
      { offset: [0, 0, -2], useActiveColor: true, kind: "cube" },
      { offset: [1, 0, -2], useActiveColor: true, kind: "cube" },
      { offset: [2, 0, -2], useActiveColor: true, kind: "cube" },
      { offset: [-2, 0, -1], useActiveColor: true, kind: "cube" },
      { offset: [2, 0, -1], useActiveColor: true, kind: "cube" },
      { offset: [-2, 0, 0], useActiveColor: true, kind: "cube" },
      { offset: [2, 0, 0], useActiveColor: true, kind: "cube" },
      { offset: [-2, 0, 1], useActiveColor: true, kind: "cube" },
      { offset: [2, 0, 1], useActiveColor: true, kind: "cube" },
      { offset: [-2, 0, 2], useActiveColor: true, kind: "cube" },
      { offset: [-1, 0, 2], useActiveColor: true, kind: "cube" },
      { offset: [1, 0, 2], useActiveColor: true, kind: "cube" },
      { offset: [2, 0, 2], useActiveColor: true, kind: "cube" },
      // Doorway arch
      { offset: [-1, 1, 2], useActiveColor: true, kind: "cube" },
      { offset: [0, 1, 2], useActiveColor: true, kind: "arch" },
      { offset: [1, 1, 2], useActiveColor: true, kind: "cube" },
    ],
  },
];

export const DEFAULT_STAMP_ID = "tree";

export const stampRegistry = createRegistry(
  BUILTIN_STAMPS,
  (stamp) => stamp.id,
  DEFAULT_STAMP_ID
);

export const STAMP_REGISTRY: Record<string, StampDefinition> =
  stampRegistry.items;

export const registerStamp = (definition: StampDefinition): (() => void) =>
  stampRegistry.register(definition);

export const getStampDefinition = (id?: string): StampDefinition =>
  stampRegistry.get(id);

export const listStampDefinitions = (
  category?: StampCategory
): StampDefinition[] => {
  const all = stampRegistry.list();
  return category ? all.filter((stamp) => stamp.category === category) : all;
};

/**
 * Rotates a stamp's local offsets and part rotations around the Y axis by `quarterTurns` (0..3).
 */
export const rotateStampParts = (
  parts: readonly StampPart[],
  quarterTurns = 0
): StampPart[] => {
  const steps = ((Math.round(quarterTurns) % 4) + 4) % 4;
  if (steps === 0) return parts.map((p) => ({ ...p }));

  return parts.map((part) => {
    let [x, y, z] = part.offset;
    for (let i = 0; i < steps; i++) {
      // +90° around Y: (x, y, z) -> (z, y, -x)
      const nx = z;
      const nz = -x;
      x = nx;
      z = nz;
    }
    const nextRotation: QuarterTurn = rotateQuarterTurn(
      part.rotation,
      "y",
      steps
    );
    return {
      ...part,
      offset: [x, y, z],
      rotation: nextRotation,
    };
  });
};
