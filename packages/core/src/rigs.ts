import { z } from "zod";
import { MaterialIdSchema } from "./materials";
import { createRegistry } from "./registry";
import { PositionSchema, Scale3Schema, type Position } from "./schema";

// ---------------------------------------------------------------------------
// Hierarchical Rig & Procedural Joint Motion Primitives
// ---------------------------------------------------------------------------

export const RigAxisSchema = z.enum(["x", "y", "z"]);
export type RigAxis = z.infer<typeof RigAxisSchema>;

export const RigJointMotionSchema = z.discriminatedUnion("type", [
  /** Continuous rotation around an axis (wheels, radar dishes, propellers) */
  z.object({
    type: z.literal("spin"),
    axis: RigAxisSchema,
    /** Base angular velocity in radians/sec */
    rate: z.number().finite(),
    /** Optional extra radians/sec per unit of horizontal speed */
    speedFactor: z.number().finite().optional(),
  }),
  /** Sinusoidal pendulum rotation around an axis (walking legs, swinging arms, scanning head) */
  z.object({
    type: z.literal("swing"),
    axis: RigAxisSchema,
    /** Peak angle in radians */
    amplitude: z.number().finite(),
    /** Cycles per second (Hz) */
    frequency: z.number().finite(),
    /** Phase offset in radians (e.g. Math.PI for opposite limb) */
    phase: z.number().finite().optional(),
    /** When true, amplitude scales smoothly from idleFactor..1 based on movement speed */
    speedScaled: z.boolean().optional(),
    /** Minimum amplitude multiplier while stationary (defaults to 0.08 when speedScaled) */
    idleFactor: z.number().min(0).max(1).optional(),
  }),
  /** Sinusoidal linear translation along an axis (bouncy walk bob, hovering) */
  z.object({
    type: z.literal("bob"),
    axis: RigAxisSchema,
    /** Peak offset in world units */
    amplitude: z.number().finite(),
    /** Cycles per second (Hz) */
    frequency: z.number().finite(),
    phase: z.number().finite().optional(),
    speedScaled: z.boolean().optional(),
    idleFactor: z.number().min(0).max(1).optional(),
  }),
  /** Velocity-proportional pitch/roll lean into motion */
  z.object({
    type: z.literal("tilt"),
    axis: RigAxisSchema,
    /** Radians per unit of speed */
    factor: z.number().finite(),
    /** Clamp ceiling in radians */
    maxAngle: z.number().positive(),
  }),
]);
export type RigJointMotion = z.infer<typeof RigJointMotionSchema>;

export const RigNodeSchema = z.object({
  id: z.string().min(1),
  /** Parent node id; null denotes a root node of the rig */
  parentId: z.string().nullable(),
  /** Joint pivot origin relative to parent's pivot */
  pivot: PositionSchema,
  /** Mesh center offset relative to this node's pivot (defaults to [0,0,0]) */
  offset: PositionSchema.optional(),
  /** Any registered PartKind ("cube", "cylinder", "dome", "sphere", ...) */
  partKind: z.string(),
  /** Explicit override color; when omitted, inherits the host Part's color */
  color: z.string().optional(),
  /** Explicit override material; when omitted, inherits the host Part's material */
  material: MaterialIdSchema.optional(),
  /** Non-uniform scale [sx, sy, sz] */
  scale: Scale3Schema,
  /** Rest Euler XYZ rotation in radians */
  rotation: PositionSchema.optional(),
  /** Optional procedural joint animation driver */
  motion: RigJointMotionSchema.optional(),
});
export type RigNode = z.infer<typeof RigNodeSchema>;

export const RigDefinitionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  /** Nominal reference speed (units/sec) at which speedScaled animations reach 100% amplitude */
  referenceSpeed: z.number().positive().default(4.5),
  /** When true, the runtime rotates the rig root around Y to face horizontal velocity */
  faceVelocity: z.boolean().default(true),
  nodes: z.array(RigNodeSchema).min(1),
});
export type RigDefinition = z.infer<typeof RigDefinitionSchema>;

export interface RigEvalInput {
  /** Elapsed time in seconds */
  timeSec: number;
  /** Current horizontal speed in world units/sec */
  speed: number;
  /** True when the host part is receiving a live wire signal */
  signaled?: boolean;
}

export interface EvaluatedRigNodePose {
  position: Position;
  rotation: [number, number, number];
}

export interface RigTreeNode {
  node: RigNode;
  children: RigTreeNode[];
}

const AXIS_INDEX: Record<RigAxis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };

/**
 * Pure, deterministic evaluation of every bone's local transform (relative to its parent pivot).
 */
export const evaluateRigPose = (
  rig: RigDefinition,
  input: RigEvalInput
): Record<string, EvaluatedRigNodePose> => {
  const result: Record<string, EvaluatedRigNodePose> = {};
  const t = input.timeSec;
  const speed = Math.max(0, input.speed);
  const speedRatio = Math.min(1.35, speed / Math.max(0.1, rig.referenceSpeed));
  const twoPi = Math.PI * 2;

  for (const node of rig.nodes) {
    const pos: Position = [node.pivot[0], node.pivot[1], node.pivot[2]];
    const rot: [number, number, number] = node.rotation
      ? [node.rotation[0], node.rotation[1], node.rotation[2]]
      : [0, 0, 0];

    const motion = node.motion;
    if (motion) {
      const idx = AXIS_INDEX[motion.axis];
      switch (motion.type) {
        case "spin": {
          const omega = motion.rate + (motion.speedFactor ?? 0) * speed;
          rot[idx] += omega * t;
          break;
        }
        case "swing": {
          const idle = motion.idleFactor ?? 0.08;
          const ampScale = motion.speedScaled
            ? idle + (1 - idle) * Math.min(1, speedRatio)
            : 1;
          const freq = motion.speedScaled
            ? motion.frequency * (0.55 + 0.65 * Math.min(1.2, speedRatio))
            : motion.frequency;
          const phase = motion.phase ?? 0;
          rot[idx] += Math.sin(t * twoPi * freq + phase) * motion.amplitude * ampScale;
          break;
        }
        case "bob": {
          const idle = motion.idleFactor ?? 0.25;
          const ampScale = motion.speedScaled
            ? idle + (1 - idle) * Math.min(1, speedRatio)
            : 1;
          const freq = motion.speedScaled
            ? motion.frequency * (0.65 + 0.55 * Math.min(1.2, speedRatio))
            : motion.frequency;
          const phase = motion.phase ?? 0;
          pos[idx] += Math.sin(t * twoPi * freq + phase) * motion.amplitude * ampScale;
          break;
        }
        case "tilt": {
          const angle = Math.max(
            -motion.maxAngle,
            Math.min(motion.maxAngle, speed * motion.factor)
          );
          rot[idx] += angle;
          break;
        }
      }
    }

    result[node.id] = { position: pos, rotation: rot };
  }

  return result;
};

/**
 * Builds a cycle-safe parent-child hierarchy from a RigDefinition's flat node list.
 */
export const buildRigTree = (rig: RigDefinition): RigTreeNode[] => {
  const byId = new Map<string, RigTreeNode>();
  for (const node of rig.nodes) {
    byId.set(node.id, { node, children: [] });
  }

  const roots: RigTreeNode[] = [];
  for (const node of rig.nodes) {
    const entry = byId.get(node.id)!;
    if (node.parentId && node.parentId !== node.id && byId.has(node.parentId)) {
      byId.get(node.parentId)!.children.push(entry);
    } else {
      roots.push(entry);
    }
  }
  return roots;
};

// ---------------------------------------------------------------------------
// Built-in Rigs (Proving the Abstraction on Patrol Bot)
// ---------------------------------------------------------------------------

export const PATROL_BOT_RIG: RigDefinition = {
  id: "patrol_bot",
  label: "Patrol Bot",
  referenceSpeed: 4.5,
  faceVelocity: true,
  nodes: [
    // Root chassis: gentle walk bob + slight forward lean into travel (+Z local forward)
    {
      id: "chassis",
      parentId: null,
      pivot: [0, -0.02, 0],
      offset: [0, 0, 0],
      partKind: "cube",
      scale: [0.54, 0.42, 0.42],
      motion: {
        type: "bob",
        axis: "y",
        amplitude: 0.045,
        frequency: 2.2,
        speedScaled: true,
        idleFactor: 0.3,
      },
    },
    // Articulated head dome scanning left/right
    {
      id: "head",
      parentId: "chassis",
      pivot: [0, 0.22, 0],
      offset: [0, 0.12, 0],
      partKind: "dome",
      scale: [0.46, 0.34, 0.44],
      motion: {
        type: "swing",
        axis: "y",
        amplitude: 0.42,
        frequency: 0.45,
        speedScaled: false,
      },
    },
    // Glowing emissive scanner visor attached to head
    {
      id: "visor",
      parentId: "head",
      pivot: [0, 0.11, 0.21],
      partKind: "cube",
      color: "#38BDF8",
      material: "emissive",
      scale: [0.3, 0.09, 0.06],
    },
    // Spinning radar antenna mast + beacon tip on top of head
    {
      id: "antenna_mast",
      parentId: "head",
      pivot: [0, 0.28, 0],
      offset: [0, 0.08, 0],
      partKind: "cylinder",
      color: "#94A3B8",
      material: "metallic",
      scale: [0.06, 0.16, 0.06],
      motion: {
        type: "spin",
        axis: "y",
        rate: 2.2,
        speedFactor: 0.8,
      },
    },
    {
      id: "antenna_tip",
      parentId: "antenna_mast",
      pivot: [0, 0.18, 0],
      partKind: "sphere",
      color: "#FACC15",
      material: "emissive",
      scale: [0.12, 0.12, 0.12],
    },
    // Left & Right Arms (swing in counter-phase to legs)
    {
      id: "left_arm",
      parentId: "chassis",
      pivot: [-0.34, 0.08, 0],
      offset: [0, -0.14, 0],
      partKind: "capsule",
      color: "#475569",
      material: "metallic",
      scale: [0.14, 0.34, 0.14],
      motion: {
        type: "swing",
        axis: "x",
        amplitude: 0.65,
        frequency: 2.2,
        phase: Math.PI,
        speedScaled: true,
        idleFactor: 0.06,
      },
    },
    {
      id: "right_arm",
      parentId: "chassis",
      pivot: [0.34, 0.08, 0],
      offset: [0, -0.14, 0],
      partKind: "capsule",
      color: "#475569",
      material: "metallic",
      scale: [0.14, 0.34, 0.14],
      motion: {
        type: "swing",
        axis: "x",
        amplitude: 0.65,
        frequency: 2.2,
        phase: 0,
        speedScaled: true,
        idleFactor: 0.06,
      },
    },
    // Left & Right Legs (stride back and forth with movement speed)
    {
      id: "left_leg",
      parentId: "chassis",
      pivot: [-0.15, -0.2, 0],
      offset: [0, -0.14, 0],
      partKind: "cube",
      color: "#1E293B",
      material: "matte",
      scale: [0.16, 0.28, 0.2],
      motion: {
        type: "swing",
        axis: "x",
        amplitude: 0.78,
        frequency: 2.2,
        phase: 0,
        speedScaled: true,
        idleFactor: 0.02,
      },
    },
    {
      id: "right_leg",
      parentId: "chassis",
      pivot: [0.15, -0.2, 0],
      offset: [0, -0.14, 0],
      partKind: "cube",
      color: "#1E293B",
      material: "matte",
      scale: [0.16, 0.28, 0.2],
      motion: {
        type: "swing",
        axis: "x",
        amplitude: 0.78,
        frequency: 2.2,
        phase: Math.PI,
        speedScaled: true,
        idleFactor: 0.02,
      },
    },
  ],
};

export const MOTOR_RIG: RigDefinition = {
  id: "motor",
  label: "Rotary Motor",
  referenceSpeed: 1,
  faceVelocity: false,
  nodes: [
    {
      id: "housing",
      parentId: null,
      pivot: [0, -0.18, 0],
      offset: [0, 0, 0],
      partKind: "cylinder",
      material: "metallic",
      scale: [0.84, 0.56, 0.84],
    },
    {
      id: "rotor_hub",
      parentId: "housing",
      pivot: [0, 0.34, 0],
      offset: [0, 0, 0],
      partKind: "cylinder",
      color: "#F59E0B",
      material: "glossy",
      scale: [0.36, 0.26, 0.36],
      motion: {
        type: "spin",
        axis: "y",
        rate: 0,
        speedFactor: 5.5,
      },
    },
    {
      id: "rotor_bar",
      parentId: "rotor_hub",
      pivot: [0, 0.08, 0],
      offset: [0, 0, 0],
      partKind: "cube",
      color: "#E2E8F0",
      material: "metallic",
      scale: [0.92, 0.12, 0.18],
    },
  ],
};

export const PISTON_RIG: RigDefinition = {
  id: "piston",
  label: "Linear Piston",
  referenceSpeed: 1,
  faceVelocity: false,
  nodes: [
    {
      id: "base",
      parentId: null,
      pivot: [0, -0.22, 0],
      offset: [0, 0, 0],
      partKind: "cube",
      material: "metallic",
      scale: [0.9, 0.52, 0.9],
    },
    {
      id: "shaft",
      parentId: "base",
      pivot: [0, 0.25, 0],
      offset: [0, 0.14, 0],
      partKind: "cylinder",
      color: "#CBD5E1",
      material: "metallic",
      scale: [0.3, 0.44, 0.3],
      motion: {
        type: "bob",
        axis: "y",
        amplitude: 0.22,
        frequency: 1.8,
        speedScaled: true,
        idleFactor: 0,
      },
    },
    {
      id: "head",
      parentId: "shaft",
      pivot: [0, 0.34, 0],
      offset: [0, 0, 0],
      partKind: "plate",
      color: "#F97316",
      material: "glossy",
      scale: [0.88, 0.45, 0.88],
    },
  ],
};

export const SAWBLADE_RIG: RigDefinition = {
  id: "sawblade",
  label: "Spinning Sawblade",
  referenceSpeed: 1,
  faceVelocity: false,
  nodes: [
    {
      id: "mount_housing",
      parentId: null,
      pivot: [0, 0, 0.24],
      offset: [0, 0, 0],
      partKind: "cube",
      color: "#475569",
      material: "metallic",
      scale: [0.46, 0.32, 0.44],
    },
    {
      id: "blade_disc",
      parentId: "mount_housing",
      pivot: [0, 0, -0.34],
      offset: [0, 0, 0],
      partKind: "sawblade",
      material: "metallic",
      scale: [1.05, 1.05, 1.05],
      motion: {
        type: "spin",
        axis: "y",
        rate: 12,
        speedFactor: 6,
      },
    },
    {
      id: "arbor_cap",
      parentId: "blade_disc",
      pivot: [0, 0.06, 0],
      partKind: "cylinder",
      color: "#EF4444",
      material: "glossy",
      scale: [0.22, 0.2, 0.22],
    },
  ],
};

export const FLIPPER_ARM_RIG: RigDefinition = {
  id: "flipper_arm",
  label: "Flipper Arm",
  referenceSpeed: 1,
  faceVelocity: false,
  nodes: [
    {
      id: "hinge_base",
      parentId: null,
      pivot: [0, -0.22, 0.28],
      offset: [0, 0, 0],
      partKind: "cube",
      color: "#334155",
      material: "metallic",
      scale: [0.64, 0.36, 0.38],
    },
    {
      id: "flipper_paddle",
      parentId: "hinge_base",
      pivot: [0, 0.06, -0.14],
      offset: [0, 0.04, -0.34],
      partKind: "wedge",
      material: "metallic",
      scale: [0.76, 0.26, 0.78],
      rotation: [0, Math.PI / 2, 0],
      motion: {
        type: "swing",
        axis: "x",
        amplitude: 0.62,
        frequency: 1.4,
        speedScaled: true,
        idleFactor: 0.15,
      },
    },
  ],
};

export const DRILL_CONE_RIG: RigDefinition = {
  id: "drill_cone",
  label: "Drill Cone",
  referenceSpeed: 1,
  faceVelocity: false,
  nodes: [
    {
      id: "collar",
      parentId: null,
      pivot: [0, 0, 0.3],
      offset: [0, 0, 0],
      partKind: "cylinder",
      color: "#334155",
      material: "metallic",
      scale: [0.62, 0.34, 0.62],
      rotation: [Math.PI / 2, 0, 0],
    },
    {
      id: "auger",
      parentId: "collar",
      pivot: [0, -0.12, 0],
      offset: [0, -0.32, 0],
      partKind: "drill_cone",
      material: "metallic",
      scale: [0.95, 0.95, 0.95],
      rotation: [-Math.PI / 2, 0, 0],
      motion: {
        type: "spin",
        axis: "z",
        rate: 14,
        speedFactor: 8,
      },
    },
  ],
};

export const BOOSTER_XL_RIG: RigDefinition = {
  id: "booster_xl",
  label: "Giant Booster",
  referenceSpeed: 1,
  faceVelocity: false,
  nodes: [
    {
      id: "nozzle_shell",
      parentId: null,
      pivot: [0, 0, 0],
      offset: [0, 0, 0],
      partKind: "booster_xl",
      color: "#475569",
      material: "metallic",
      scale: [1, 1, 1],
    },
    {
      id: "thrust_plume",
      parentId: "nozzle_shell",
      pivot: [0, 0, 0.66],
      offset: [0, 0, 0.2],
      partKind: "cone",
      // Omitted color inherits host part color so blue boosters get a blue emissive plume!
      material: "emissive",
      scale: [0.64, 0.92, 0.64],
      rotation: [Math.PI / 2, 0, 0],
      motion: {
        type: "bob",
        axis: "z",
        amplitude: 0.14,
        frequency: 6.5,
        speedScaled: true,
        idleFactor: 0.35,
      },
    },
  ],
};

export const BUILTIN_RIGS: readonly RigDefinition[] = [
  PATROL_BOT_RIG,
  MOTOR_RIG,
  PISTON_RIG,
  SAWBLADE_RIG,
  FLIPPER_ARM_RIG,
  DRILL_CONE_RIG,
  BOOSTER_XL_RIG,
];

export const rigRegistry = createRegistry<RigDefinition>(
  BUILTIN_RIGS,
  (rig) => rig.id,
  PATROL_BOT_RIG.id
);

export const hasRigDefinition = (id?: string): boolean =>
  Boolean(id && rigRegistry.has(id));

export const getRigDefinition = (id?: string): RigDefinition | null =>
  id && rigRegistry.has(id) ? rigRegistry.get(id) : null;

export const listRigDefinitions = (): RigDefinition[] => rigRegistry.list();
