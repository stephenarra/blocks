import { z } from "zod";
import type { BehaviorInstance } from "./behaviors";
import type { MaterialId } from "./materials";
import type { OccupancyClass } from "./proportion";
import { createRegistry } from "./registry";

export type PartCategory = "shape" | "functional" | "circuit" | "decor";
export type PartColliderKind = "box" | "convex_hull" | "cylinder" | "sphere";
export type PartPortKind =
  | "structural"
  | "mount"
  | "exhaust"
  | "muzzle"
  | "signal_in"
  | "signal_out"
  | "power"
  | "axle"
  | "pin";

export interface PartPort {
  id: string;
  /** Optional human-readable pin label (e.g. "A", "B", "OUT", "CLK") */
  label?: string;
  /** Outward cardinal normal in local part space (e.g. [0, 0, -1] = forward) */
  normal: readonly [number, number, number];
  /** Optional local offset from part center for multi-pin parts & breadboards */
  offset?: readonly [number, number, number];
  kind: PartPortKind;
  /** Port kinds this port can mate with face-to-face or wire to */
  accepts?: readonly PartPortKind[];
}

export interface PartShipStats {
  isCore?: boolean;
  /** Forward thrust force along the part's local -Z axis (opposite +Z exhaust) */
  thrust?: number;
  /** Rotational steering authority (Nm) */
  turnTorque?: number;
  /** Forward laser firepower per shot */
  firepower?: number;
  /** Structural hit points before the part breaks off */
  hp?: number;
  /** Default Shipyard accent color */
  defaultColor?: string;
  /** Default Shipyard surface material */
  defaultMaterial?: MaterialId;
  /** Short one-line role hint for the Shipyard dock */
  hint?: string;
}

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
  "sphere",
  "capsule",
  "wedge",
  "corner_wedge",
  "pyramid",
  "cone",
  "cylinder",
  "chute",
  "arch",
  "dome",
  "plate",
  "stairs",
  "ring",
] as const;

export type ShapedPartKind = (typeof SHAPED_PART_KINDS)[number];

export const CIRCUIT_PART_KINDS = [
  "and_gate",
  "or_gate",
  "not_gate",
  "xor_gate",
  "clock",
  "delay",
  "piston",
  "motor",
] as const;

export type CircuitPartKind = (typeof CIRCUIT_PART_KINDS)[number];

/** Composable factory-automation parts simulated by the Engineering Lab engine. */
export const ENGINEERING_PART_KINDS = [
  "feeder",
  "conveyor",
  "sensor",
  "pusher",
  "collector",
] as const;

export type EngineeringPartKind = (typeof ENGINEERING_PART_KINDS)[number];

export const INTERACTIVE_PART_KINDS = [
  "bumper",
  "patrol_bot",
  "turret",
  "proximity_eye",
  "touch_bumper",
  "tilt_sensor",
  "timer_pulse",
  "altitude_sensor",
  "pressure_plate",
  "switch",
  "lamp",
  "launcher",
  "spawner",
] as const;

export type InteractivePartKind = (typeof INTERACTIVE_PART_KINDS)[number];

export const SHIP_PART_KINDS = [
  "cockpit",
  "hull",
  "wing",
  "thruster",
  "gyro",
  "blaster",
  "shield",
] as const;

export type ShipPartKind = (typeof SHIP_PART_KINDS)[number];

export const CREATURE_PART_KINDS = [
  "dorsal_fin",
  "eye",
  "fang",
  "horn",
  "tail_fin",
  "canopy",
  "exhaust_pipe",
] as const;

export type CreaturePartKind = (typeof CREATURE_PART_KINDS)[number];

export const MECHANICAL_PART_KINDS = [
  "sawblade",
  "flipper_arm",
  "drill_cone",
  "booster_xl",
] as const;

export type MechanicalPartKind = (typeof MECHANICAL_PART_KINDS)[number];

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
  /**
   * How the part claims space. Arches are `"shell"` so the doorway stays open.
   * Omitted definitions are solid.
   */
  occupancy?: OccupancyClass;
  physics: PartPhysicsDefaults;
  /** Typed snap sockets / clearance faces in local part space */
  ports?: readonly PartPort[];
  /** Optional contraption / ship functional properties */
  ship?: PartShipStats;
  /** Default composable runtime behaviors attached to instances of this part */
  defaultBehaviors?: readonly BehaviorInstance[];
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

const ALL_SIX_STRUCTURAL_PORTS: readonly PartPort[] = [
  { id: "front", normal: [0, 0, -1], kind: "structural", accepts: ["structural", "mount"] },
  { id: "back", normal: [0, 0, 1], kind: "structural", accepts: ["structural", "mount"] },
  { id: "right", normal: [1, 0, 0], kind: "structural", accepts: ["structural", "mount"] },
  { id: "left", normal: [-1, 0, 0], kind: "structural", accepts: ["structural", "mount"] },
  { id: "top", normal: [0, 1, 0], kind: "structural", accepts: ["structural", "mount"] },
  { id: "bottom", normal: [0, -1, 0], kind: "structural", accepts: ["structural", "mount"] },
];

export const BUILTIN_PARTS: readonly PartDefinition[] = [
  {
    kind: "cube",
    label: "Block",
    category: "shape",
    physics: { ...DEFAULT_PHYSICS },
    budgetCost: 1,
  },
  {
    kind: "sphere",
    label: "Ball",
    category: "shape",
    physics: { mass: 0.7, friction: 0.25, restitution: 0.65, collider: "sphere" },
    budgetCost: 1,
  },
  {
    kind: "capsule",
    label: "Capsule",
    category: "shape",
    physics: { mass: 0.9, friction: 0.4, restitution: 0.25, collider: "cylinder" },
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
    kind: "chute",
    label: "Track",
    category: "shape",
    physics: { mass: 1.0, friction: 0.12, restitution: 0.15, collider: "box" },
    budgetCost: 1,
  },
  {
    kind: "arch",
    label: "Arch",
    category: "shape",
    occupancy: "shell",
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
  {
    kind: "pyramid",
    label: "Pyramid",
    category: "shape",
    physics: { ...DEFAULT_PHYSICS, mass: 0.45, collider: "convex_hull" },
    budgetCost: 1,
  },
  {
    kind: "cone",
    label: "Cone",
    category: "shape",
    physics: { ...DEFAULT_PHYSICS, mass: 0.5, collider: "cylinder" },
    budgetCost: 1,
  },
  {
    kind: "ring",
    label: "Ring",
    category: "shape",
    physics: { ...DEFAULT_PHYSICS, mass: 0.6, friction: 0.12, collider: "cylinder" },
    ports: [
      { id: "center", normal: [0, 1, 0], kind: "axle", accepts: ["axle", "pin"] },
    ],
    budgetCost: 1,
  },
  // ── Functional Contraption / Ship Parts ────────────────────────────────────
  {
    kind: "cockpit",
    label: "Cockpit",
    category: "functional",
    physics: { ...DEFAULT_PHYSICS, mass: 2.0, collider: "box" },
    ports: ALL_SIX_STRUCTURAL_PORTS,
    ship: {
      isCore: true,
      thrust: 4,
      turnTorque: 6,
      hp: 4,
      defaultColor: "#38BDF8",
      defaultMaterial: "glossy",
      hint: "Command core — keep it protected!",
    },
    budgetCost: 0,
  },
  {
    kind: "hull",
    label: "Hull",
    category: "functional",
    physics: { ...DEFAULT_PHYSICS, mass: 1.0, collider: "box" },
    ports: ALL_SIX_STRUCTURAL_PORTS,
    ship: {
      hp: 2,
      defaultColor: "#CBD5E1",
      defaultMaterial: "matte",
      hint: "Structural frame with 6 snap ports",
    },
    budgetCost: 1,
  },
  {
    kind: "wing",
    label: "Wing",
    category: "functional",
    physics: { ...DEFAULT_PHYSICS, mass: 0.6, collider: "convex_hull" },
    ports: [
      { id: "mount_left", normal: [-1, 0, 0], kind: "structural", accepts: ["structural", "mount"] },
      { id: "mount_right", normal: [1, 0, 0], kind: "structural", accepts: ["structural", "mount"] },
      { id: "back", normal: [0, 0, 1], kind: "structural", accepts: ["structural", "mount"] },
      { id: "top", normal: [0, 1, 0], kind: "structural", accepts: ["structural", "mount"] },
      { id: "bottom", normal: [0, -1, 0], kind: "structural", accepts: ["structural", "mount"] },
    ],
    ship: {
      turnTorque: 3,
      hp: 2,
      defaultColor: "#F97316",
      defaultMaterial: "glossy",
      hint: "Light aero fin — mounts engines or blasters",
    },
    defaultBehaviors: [{ type: "wing" }],
    budgetCost: 1,
  },
  {
    kind: "pontoon",
    label: "Float",
    category: "functional",
    physics: { mass: 0.45, friction: 0.3, restitution: 0.25, collider: "cylinder" },
    ports: ALL_SIX_STRUCTURAL_PORTS,
    defaultBehaviors: [{ type: "float" }],
    budgetCost: 1,
  },
  {
    kind: "fan",
    label: "Wind Fan",
    category: "functional",
    physics: { mass: 1.4, friction: 0.5, restitution: 0.15, collider: "box" },
    ports: ALL_SIX_STRUCTURAL_PORTS,
    defaultBehaviors: [{ type: "fan" }],
    budgetCost: 2,
  },
  {
    kind: "thruster",
    label: "Thruster",
    category: "functional",
    physics: { ...DEFAULT_PHYSICS, mass: 1.2, collider: "cylinder" },
    ports: [
      { id: "mount", normal: [0, 0, -1], kind: "mount", accepts: ["structural"] },
      { id: "exhaust", normal: [0, 0, 1], kind: "exhaust" },
    ],
    ship: {
      thrust: 14,
      hp: 2,
      defaultColor: "#EF4444",
      defaultMaterial: "metallic",
      hint: "Main booster — keep rear exhaust clear",
    },
    defaultBehaviors: [{ type: "thruster" }],
    budgetCost: 2,
  },
  {
    kind: "wheel",
    label: "Wheel",
    category: "functional",
    physics: { mass: 1.1, friction: 0.12, restitution: 0.18, collider: "cylinder" },
    ports: [
      { id: "axle", normal: [1, 0, 0], kind: "axle", accepts: ["axle", "pin"] },
      { id: "axle_in", normal: [-1, 0, 0], kind: "axle", accepts: ["axle", "pin"] },
      { id: "hub_right", normal: [1, 0, 0], kind: "mount", accepts: ["structural", "axle"] },
      { id: "hub_left", normal: [-1, 0, 0], kind: "mount", accepts: ["structural", "axle"] },
      { id: "hub_up", normal: [0, 1, 0], kind: "mount", accepts: ["structural"] },
      { id: "hub_down", normal: [0, -1, 0], kind: "mount", accepts: ["structural"] },
      { id: "hub_forward", normal: [0, 0, -1], kind: "mount", accepts: ["structural"] },
      { id: "hub_back", normal: [0, 0, 1], kind: "mount", accepts: ["structural"] },
    ],
    defaultBehaviors: [{ type: "wheel" }],
    budgetCost: 2,
  },
  {
    kind: "gyro",
    label: "Gyro",
    category: "functional",
    physics: { ...DEFAULT_PHYSICS, mass: 0.9, collider: "box" },
    ports: ALL_SIX_STRUCTURAL_PORTS,
    ship: {
      thrust: 2,
      turnTorque: 12,
      hp: 2,
      defaultColor: "#A855F7",
      defaultMaterial: "emissive",
      hint: "Reaction wheel — crisp, agile steering",
    },
    budgetCost: 2,
  },
  {
    kind: "blaster",
    label: "Blaster",
    category: "functional",
    physics: { ...DEFAULT_PHYSICS, mass: 0.8, collider: "box" },
    ports: [
      { id: "mount", normal: [0, 0, 1], kind: "mount", accepts: ["structural"] },
      { id: "mount_bottom", normal: [0, -1, 0], kind: "mount", accepts: ["structural"] },
      { id: "muzzle", normal: [0, 0, -1], kind: "muzzle" },
    ],
    ship: {
      firepower: 1,
      hp: 2,
      defaultColor: "#FACC15",
      defaultMaterial: "metallic",
      hint: "Laser cannon — keep front line-of-fire clear",
    },
    budgetCost: 2,
  },
  {
    kind: "shield",
    label: "Shield",
    category: "functional",
    physics: { ...DEFAULT_PHYSICS, mass: 1.4, restitution: 0.7, collider: "box" },
    ports: [
      { id: "mount", normal: [0, 0, 1], kind: "mount", accepts: ["structural"] },
      { id: "mount_left", normal: [-1, 0, 0], kind: "mount", accepts: ["structural"] },
      { id: "mount_right", normal: [1, 0, 0], kind: "mount", accepts: ["structural"] },
      { id: "mount_top", normal: [0, 1, 0], kind: "mount", accepts: ["structural"] },
      { id: "mount_bottom", normal: [0, -1, 0], kind: "mount", accepts: ["structural"] },
    ],
    ship: {
      hp: 5,
      defaultColor: "#22D3EE",
      defaultMaterial: "emissive",
      hint: "Heavy bumper — absorbs 5 asteroid hits",
    },
    budgetCost: 2,
  },
  // ── Interactive & Autonomous Toybox / Engineering Parts ────────────────────
  {
    kind: "bumper",
    label: "Bumper",
    category: "functional",
    physics: { mass: 2.0, friction: 0.1, restitution: 1.35, collider: "cylinder" },
    defaultBehaviors: [{ type: "bumper" }],
    defaultProps: { staticBody: true, bounceBoost: 14 },
    budgetCost: 2,
  },
  {
    kind: "patrol_bot",
    label: "Patrol Bot",
    category: "functional",
    physics: { mass: 1.2, friction: 0.25, restitution: 0.3, collider: "cylinder" },
    defaultBehaviors: [{ type: "patrol" }],
    defaultProps: { speed: 5, turnInterval: 2.4 },
    budgetCost: 3,
  },
  {
    kind: "turret",
    label: "Guard Turret",
    category: "functional",
    physics: { mass: 2.5, friction: 0.6, restitution: 0.2, collider: "cylinder" },
    defaultBehaviors: [{ type: "turret" }],
    defaultProps: { staticBody: true, pulseRadius: 7, pulseForce: 11 },
    budgetCost: 3,
  },
  // ── Signal & Circuit Parts (Wireable Outputs & Inputs) ─────────────────────
  {
    kind: "proximity_eye",
    label: "Proximity Eye",
    category: "functional",
    physics: { mass: 0.7, friction: 0.4, restitution: 0.15, collider: "box" },
    ports: [
      { id: "out", label: "WHEN", normal: [0, 0, 1], offset: [0, 0, 0.42], kind: "signal_out", accepts: ["signal_in"] },
    ],
    defaultBehaviors: [
      {
        type: "sensor",
        config: { sensorKind: "proximity_eye", target: "rival", mode: "while_active", range: 6.5, fov: 70 },
      },
    ],
    defaultProps: { signalRole: "output", target: "rival", mode: "while_active", range: 6.5, fov: 70 },
    budgetCost: 2,
  },
  {
    kind: "touch_bumper",
    label: "Touch Bumper",
    category: "functional",
    physics: { mass: 0.8, friction: 0.3, restitution: 0.55, collider: "cylinder" },
    ports: [
      { id: "out", label: "WHEN", normal: [0, 0, 1], offset: [0, 0, 0.42], kind: "signal_out", accepts: ["signal_in"] },
    ],
    defaultBehaviors: [
      {
        type: "sensor",
        config: { sensorKind: "touch_bumper", target: "any", mode: "pulse", range: 1.6, fov: 360, pulseDurationSec: 1.0 },
      },
    ],
    defaultProps: { signalRole: "output", target: "any", mode: "pulse", range: 1.6, fov: 360, pulseDurationSec: 1.0 },
    budgetCost: 2,
  },
  {
    kind: "tilt_sensor",
    label: "Tilt Sensor",
    category: "functional",
    physics: { mass: 0.6, friction: 0.4, restitution: 0.15, collider: "box" },
    ports: [
      { id: "out", label: "WHEN", normal: [0, 0, 1], offset: [0, 0, 0.42], kind: "signal_out", accepts: ["signal_in"] },
    ],
    defaultBehaviors: [
      {
        type: "sensor",
        config: { sensorKind: "tilt_sensor", target: "ground", mode: "while_active", tiltAngleDeg: 25 },
      },
    ],
    defaultProps: { signalRole: "output", target: "ground", mode: "while_active", tiltAngleDeg: 25 },
    budgetCost: 2,
  },
  {
    kind: "timer_pulse",
    label: "Timer Pulse",
    category: "functional",
    physics: { mass: 0.6, friction: 0.4, restitution: 0.15, collider: "box" },
    ports: [
      { id: "out", label: "PULSE", normal: [0, 0, 1], offset: [0, 0, 0.42], kind: "signal_out", accepts: ["signal_in"] },
    ],
    defaultBehaviors: [{ type: "clock", config: { frequency: 0.5 } }],
    defaultProps: { signalRole: "output", frequency: 0.5 },
    budgetCost: 2,
  },
  {
    kind: "altitude_sensor",
    label: "Altitude Sensor",
    category: "functional",
    physics: { mass: 0.6, friction: 0.4, restitution: 0.15, collider: "box" },
    ports: [
      { id: "out", label: "WHEN", normal: [0, 0, 1], offset: [0, 0, 0.42], kind: "signal_out", accepts: ["signal_in"] },
    ],
    defaultBehaviors: [
      {
        type: "sensor",
        config: { sensorKind: "altitude_sensor", target: "ground", mode: "while_active", altitudeY: 2.5 },
      },
    ],
    defaultProps: { signalRole: "output", target: "ground", mode: "while_active", altitudeY: 2.5 },
    budgetCost: 2,
  },
  {
    kind: "pressure_plate",
    label: "Sensor Pad",
    category: "functional",
    physics: { mass: 1.0, friction: 0.3, restitution: 0.1, collider: "box" },
    ports: [
      { id: "out", label: "WHEN", normal: [0, 0, 1], offset: [0, -0.2, 0.42], kind: "signal_out", accepts: ["signal_in"] },
    ],
    defaultBehaviors: [{ type: "sensor" }],
    defaultProps: { staticBody: true, signalRole: "output", triggerRadius: 1.35 },
    budgetCost: 2,
  },
  {
    kind: "switch",
    label: "Switch",
    category: "functional",
    physics: { mass: 1.0, friction: 0.5, restitution: 0.1, collider: "box" },
    defaultBehaviors: [{ type: "switch" }],
    defaultProps: { staticBody: true, signalRole: "output" },
    budgetCost: 1,
  },
  {
    kind: "lamp",
    label: "Signal Lamp",
    category: "functional",
    physics: { mass: 0.8, friction: 0.5, restitution: 0.1, collider: "sphere" },
    defaultProps: { staticBody: true, signalRole: "input" },
    budgetCost: 1,
  },
  {
    kind: "launcher",
    label: "Launcher",
    category: "functional",
    physics: { mass: 1.5, friction: 0.2, restitution: 0.4, collider: "box" },
    defaultBehaviors: [{ type: "launcher" }],
    defaultProps: { staticBody: true, signalRole: "input", launchForce: 15 },
    budgetCost: 2,
  },
  {
    kind: "spawner",
    label: "Ball Dropper",
    category: "functional",
    physics: { mass: 1.5, friction: 0.5, restitution: 0.1, collider: "cylinder" },
    ports: [
      { id: "in", label: "TRIG", normal: [0, 0, 1], kind: "signal_in", accepts: ["signal_out"] },
    ],
    defaultBehaviors: [{ type: "spawner" }],
    defaultProps: { staticBody: true, signalRole: "input" },
    budgetCost: 2,
  },
  // ── Digital Logic & Engineering Circuit Parts ──────────────────────────────
  {
    kind: "and_gate",
    label: "AND Gate",
    category: "circuit",
    physics: { mass: 0.8, friction: 0.5, restitution: 0.1, collider: "box" },
    ports: [
      { id: "in_a", label: "A", normal: [-1, 0, 0], offset: [-0.45, 0, -0.22], kind: "signal_in", accepts: ["signal_out"] },
      { id: "in_b", label: "B", normal: [-1, 0, 0], offset: [-0.45, 0, 0.22], kind: "signal_in", accepts: ["signal_out"] },
      { id: "out", label: "OUT", normal: [1, 0, 0], offset: [0.45, 0, 0], kind: "signal_out", accepts: ["signal_in"] },
    ],
    defaultBehaviors: [{ type: "logic_gate", config: { gate: "and" } }],
    defaultProps: { staticBody: true, signalRole: "logic", gate: "and" },
    budgetCost: 1,
  },
  {
    kind: "or_gate",
    label: "OR Gate",
    category: "circuit",
    physics: { mass: 0.8, friction: 0.5, restitution: 0.1, collider: "box" },
    ports: [
      { id: "in_a", label: "A", normal: [-1, 0, 0], offset: [-0.45, 0, -0.22], kind: "signal_in", accepts: ["signal_out"] },
      { id: "in_b", label: "B", normal: [-1, 0, 0], offset: [-0.45, 0, 0.22], kind: "signal_in", accepts: ["signal_out"] },
      { id: "out", label: "OUT", normal: [1, 0, 0], offset: [0.45, 0, 0], kind: "signal_out", accepts: ["signal_in"] },
    ],
    defaultBehaviors: [{ type: "logic_gate", config: { gate: "or" } }],
    defaultProps: { staticBody: true, signalRole: "logic", gate: "or" },
    budgetCost: 1,
  },
  {
    kind: "not_gate",
    label: "NOT Gate",
    category: "circuit",
    physics: { mass: 0.7, friction: 0.5, restitution: 0.1, collider: "box" },
    ports: [
      { id: "in", label: "IN", normal: [-1, 0, 0], offset: [-0.45, 0, 0], kind: "signal_in", accepts: ["signal_out"] },
      { id: "out", label: "OUT", normal: [1, 0, 0], offset: [0.45, 0, 0], kind: "signal_out", accepts: ["signal_in"] },
    ],
    defaultBehaviors: [{ type: "logic_gate", config: { gate: "not" } }],
    defaultProps: { staticBody: true, signalRole: "logic", gate: "not" },
    budgetCost: 1,
  },
  {
    kind: "xor_gate",
    label: "XOR Gate",
    category: "circuit",
    physics: { mass: 0.8, friction: 0.5, restitution: 0.1, collider: "box" },
    ports: [
      { id: "in_a", label: "A", normal: [-1, 0, 0], offset: [-0.45, 0, -0.22], kind: "signal_in", accepts: ["signal_out"] },
      { id: "in_b", label: "B", normal: [-1, 0, 0], offset: [-0.45, 0, 0.22], kind: "signal_in", accepts: ["signal_out"] },
      { id: "out", label: "OUT", normal: [1, 0, 0], offset: [0.45, 0, 0], kind: "signal_out", accepts: ["signal_in"] },
    ],
    defaultBehaviors: [{ type: "logic_gate", config: { gate: "xor" } }],
    defaultProps: { staticBody: true, signalRole: "logic", gate: "xor" },
    budgetCost: 1,
  },
  {
    kind: "clock",
    label: "Clock Pulse",
    category: "circuit",
    physics: { mass: 0.8, friction: 0.5, restitution: 0.1, collider: "box" },
    ports: [
      { id: "out", label: "CLK", normal: [1, 0, 0], offset: [0.45, 0, 0], kind: "signal_out", accepts: ["signal_in"] },
    ],
    defaultBehaviors: [{ type: "clock" }],
    defaultProps: { staticBody: true, signalRole: "output", frequency: 1 },
    budgetCost: 1,
  },
  {
    kind: "delay",
    label: "Delay",
    category: "circuit",
    physics: { mass: 0.8, friction: 0.5, restitution: 0.1, collider: "box" },
    ports: [
      { id: "in", label: "IN", normal: [-1, 0, 0], offset: [-0.45, 0, 0], kind: "signal_in", accepts: ["signal_out"] },
      { id: "out", label: "OUT", normal: [1, 0, 0], offset: [0.45, 0, 0], kind: "signal_out", accepts: ["signal_in"] },
    ],
    defaultBehaviors: [{ type: "delay" }],
    defaultProps: { staticBody: true, signalRole: "logic", delaySec: 0.5 },
    budgetCost: 1,
  },
  {
    kind: "piston",
    label: "Piston",
    category: "circuit",
    physics: { mass: 1.5, friction: 0.4, restitution: 0.2, collider: "box" },
    ports: [
      { id: "in", label: "TRIG", normal: [0, 0, 1], kind: "signal_in", accepts: ["signal_out"] },
    ],
    defaultBehaviors: [{ type: "piston" }],
    defaultProps: { staticBody: true, signalRole: "input", pushForce: 14 },
    budgetCost: 2,
  },
  {
    kind: "motor",
    label: "Motor",
    category: "circuit",
    physics: { mass: 1.6, friction: 0.4, restitution: 0.15, collider: "cylinder" },
    ports: [
      { id: "in", label: "PWR", normal: [0, 0, 1], offset: [0, -0.1, 0.45], kind: "signal_in", accepts: ["signal_out", "power"] },
      { id: "axle", label: "AXLE", normal: [0, 1, 0], offset: [0, 0.48, 0], kind: "axle", accepts: ["axle", "pin", "structural"] },
    ],
    defaultBehaviors: [{ type: "spinner" }],
    defaultProps: { staticBody: true, signalRole: "input", spinTorque: 12 },
    budgetCost: 2,
  },
  // ── Engineering Lab Automation Parts ───────────────────────────────────────
  {
    kind: "feeder",
    label: "Feeder",
    category: "functional",
    physics: { mass: 1.4, friction: 0.55, restitution: 0.1, collider: "box" },
    ports: [
      { id: "front", label: "OUT", normal: [0, 0, -1], kind: "structural", accepts: ["structural", "mount"] },
      { id: "back", label: "IN", normal: [0, 0, 1], kind: "structural", accepts: ["structural", "mount"] },
    ],
    defaultBehaviors: [{ type: "feeder" }],
    defaultProps: { staticBody: true, intervalSec: 1.25, powerDraw: 2 },
    budgetCost: 2,
  },
  {
    kind: "conveyor",
    label: "Conveyor",
    category: "functional",
    physics: { mass: 1.0, friction: 0.2, restitution: 0.05, collider: "box" },
    ports: [
      { id: "front", label: "OUT", normal: [0, 0, -1], kind: "structural", accepts: ["structural", "mount"] },
      { id: "back", label: "IN", normal: [0, 0, 1], kind: "structural", accepts: ["structural", "mount"] },
    ],
    defaultBehaviors: [{ type: "conveyor" }],
    defaultProps: { staticBody: true, speed: 1.5, powerDraw: 1 },
    budgetCost: 1,
  },
  {
    kind: "sensor",
    label: "Sensor",
    category: "functional",
    physics: { mass: 0.7, friction: 0.45, restitution: 0.15, collider: "box" },
    ports: [
      { id: "out", label: "WHEN", normal: [0, 0, 1], offset: [0, 0, 0.42], kind: "signal_out", accepts: ["signal_in"] },
    ],
    defaultBehaviors: [
      {
        type: "sensor",
        config: { sensorKind: "sensor", target: "any", mode: "while_active", range: 1, fov: 80 },
      },
    ],
    defaultProps: { staticBody: true, signalRole: "output", range: 1, powerDraw: 1 },
    budgetCost: 1,
  },
  {
    kind: "pusher",
    label: "Pusher",
    category: "functional",
    physics: { mass: 1.5, friction: 0.5, restitution: 0.2, collider: "box" },
    ports: [
      { id: "in", label: "TRIG", normal: [0, 0, 1], offset: [0, 0, 0.42], kind: "signal_in", accepts: ["signal_out", "power"] },
      { id: "front", label: "OUT", normal: [0, 0, -1], kind: "structural", accepts: ["structural", "mount"] },
      { id: "back", label: "IN", normal: [0, 0, 1], kind: "structural", accepts: ["structural", "mount"] },
    ],
    defaultBehaviors: [{ type: "pusher" }],
    defaultProps: { staticBody: true, signalRole: "input", speed: 2.5, powerDraw: 2 },
    budgetCost: 2,
  },
  {
    kind: "collector",
    label: "Collector",
    category: "functional",
    physics: { mass: 1.6, friction: 0.6, restitution: 0.05, collider: "box" },
    ports: [
      { id: "back", label: "IN", normal: [0, 0, 1], kind: "structural", accepts: ["structural", "mount"] },
    ],
    defaultBehaviors: [{ type: "collector" }],
    defaultProps: { staticBody: true, powerDraw: 1 },
    budgetCost: 1,
  },
  // ── Expressive Creature & Character Detail Parts ───────────────────────────
  {
    kind: "dorsal_fin",
    label: "Dorsal Fin",
    category: "decor",
    physics: { mass: 0.35, friction: 0.3, restitution: 0.15, collider: "convex_hull" },
    ports: [
      { id: "mount_bottom", normal: [0, -1, 0], kind: "mount", accepts: ["structural"] },
      { id: "mount_back", normal: [0, 0, 1], kind: "mount", accepts: ["structural"] },
    ],
    ship: {
      turnTorque: 2,
      hp: 2,
      defaultColor: "#334155",
      defaultMaterial: "glossy",
      hint: "Swept shark dorsal fin — adds yaw stability & attitude",
    },
    budgetCost: 1,
  },
  {
    kind: "eye",
    label: "Eye",
    category: "decor",
    physics: { mass: 0.2, friction: 0.3, restitution: 0.25, collider: "sphere" },
    ports: [
      { id: "mount_back", normal: [0, 0, 1], kind: "mount", accepts: ["structural"] },
      { id: "mount_left", normal: [-1, 0, 0], kind: "mount", accepts: ["structural"] },
      { id: "mount_right", normal: [1, 0, 0], kind: "mount", accepts: ["structural"] },
      { id: "mount_bottom", normal: [0, -1, 0], kind: "mount", accepts: ["structural"] },
    ],
    ship: {
      hp: 1,
      defaultColor: "#F8FAFC",
      defaultMaterial: "glossy",
      hint: "Expressive creature eye — snaps onto noses & helmets",
    },
    budgetCost: 1,
  },
  {
    kind: "fang",
    label: "Fang",
    category: "decor",
    physics: { mass: 0.25, friction: 0.3, restitution: 0.2, collider: "convex_hull" },
    ports: [
      { id: "mount_back", normal: [0, 0, 1], kind: "mount", accepts: ["structural"] },
      { id: "mount_top", normal: [0, 1, 0], kind: "mount", accepts: ["structural"] },
      { id: "mount_bottom", normal: [0, -1, 0], kind: "mount", accepts: ["structural"] },
    ],
    ship: {
      hp: 2,
      defaultColor: "#F8FAFC",
      defaultMaterial: "glossy",
      hint: "Curved tooth/fang — line a bumper for fierce jaws",
    },
    budgetCost: 1,
  },
  {
    kind: "horn",
    label: "Horn",
    category: "decor",
    physics: { mass: 0.3, friction: 0.35, restitution: 0.2, collider: "convex_hull" },
    ports: [
      { id: "mount_bottom", normal: [0, -1, 0], kind: "mount", accepts: ["structural"] },
      { id: "mount_back", normal: [0, 0, 1], kind: "mount", accepts: ["structural"] },
    ],
    ship: {
      hp: 2,
      defaultColor: "#F59E0B",
      defaultMaterial: "matte",
      hint: "Swept bull/dragon horn for roof or nose crests",
    },
    budgetCost: 1,
  },
  {
    kind: "tail_fin",
    label: "Tail Fin",
    category: "decor",
    physics: { mass: 0.4, friction: 0.3, restitution: 0.15, collider: "convex_hull" },
    ports: [
      { id: "mount_front", normal: [0, 0, -1], kind: "mount", accepts: ["structural"] },
      { id: "mount_bottom", normal: [0, -1, 0], kind: "mount", accepts: ["structural"] },
    ],
    ship: {
      turnTorque: 2,
      hp: 2,
      defaultColor: "#475569",
      defaultMaterial: "glossy",
      hint: "Split shark/jet tail stabilizer for rear mounts",
    },
    budgetCost: 1,
  },
  {
    kind: "canopy",
    label: "Canopy",
    category: "decor",
    physics: { mass: 0.5, friction: 0.25, restitution: 0.15, collider: "convex_hull" },
    ports: [
      { id: "mount_bottom", normal: [0, -1, 0], kind: "mount", accepts: ["structural"] },
      { id: "mount_back", normal: [0, 0, 1], kind: "mount", accepts: ["structural"] },
    ],
    ship: {
      hp: 3,
      defaultColor: "#38BDF8",
      defaultMaterial: "glass",
      hint: "Sleek tinted cockpit canopy dome",
    },
    budgetCost: 1,
  },
  {
    kind: "exhaust_pipe",
    label: "Exhaust Pipe",
    category: "decor",
    physics: { mass: 0.45, friction: 0.4, restitution: 0.2, collider: "cylinder" },
    ports: [
      { id: "mount_front", normal: [0, 0, -1], kind: "mount", accepts: ["structural"] },
      { id: "mount_bottom", normal: [0, -1, 0], kind: "mount", accepts: ["structural"] },
      { id: "mount_left", normal: [-1, 0, 0], kind: "mount", accepts: ["structural"] },
      { id: "mount_right", normal: [1, 0, 0], kind: "mount", accepts: ["structural"] },
    ],
    ship: {
      hp: 2,
      defaultColor: "#94A3B8",
      defaultMaterial: "metallic",
      hint: "Chrome hot-rod exhaust stack",
    },
    budgetCost: 1,
  },
  // ── Mounted Mechanical Toy Parts ───────────────────────────────────────────
  {
    kind: "sawblade",
    label: "Sawblade",
    category: "functional",
    physics: { mass: 1.1, friction: 0.2, restitution: 0.45, collider: "cylinder" },
    ports: [
      { id: "mount_back", normal: [0, 0, 1], kind: "mount", accepts: ["structural", "axle"] },
      { id: "mount_bottom", normal: [0, -1, 0], kind: "mount", accepts: ["structural", "axle"] },
      { id: "mount_left", normal: [-1, 0, 0], kind: "mount", accepts: ["structural", "axle"] },
      { id: "mount_right", normal: [1, 0, 0], kind: "mount", accepts: ["structural", "axle"] },
    ],
    ship: {
      firepower: 1,
      hp: 3,
      defaultColor: "#E2E8F0",
      defaultMaterial: "metallic",
      hint: "Spinning battle saw — deals shear & knockback on contact",
    },
    defaultBehaviors: [{ type: "sawblade" }],
    defaultProps: { shearForce: 18, knockback: 12, radius: 1.55 },
    budgetCost: 2,
  },
  {
    kind: "flipper_arm",
    label: "Flipper Arm",
    category: "functional",
    physics: { mass: 1.0, friction: 0.35, restitution: 0.5, collider: "box" },
    ports: [
      { id: "mount_back", normal: [0, 0, 1], kind: "mount", accepts: ["structural"] },
      { id: "mount_bottom", normal: [0, -1, 0], kind: "mount", accepts: ["structural"] },
    ],
    ship: {
      hp: 3,
      defaultColor: "#F97316",
      defaultMaterial: "metallic",
      hint: "Pneumatic battle-bot flipper — launches rivals upward",
    },
    defaultBehaviors: [{ type: "flipper" }],
    defaultProps: { flipForce: 19, radius: 1.8, cooldownSec: 0.9 },
    budgetCost: 2,
  },
  {
    kind: "drill_cone",
    label: "Drill Cone",
    category: "functional",
    physics: { mass: 1.15, friction: 0.25, restitution: 0.35, collider: "cylinder" },
    ports: [
      { id: "mount_back", normal: [0, 0, 1], kind: "mount", accepts: ["structural", "axle"] },
      { id: "mount_bottom", normal: [0, -1, 0], kind: "mount", accepts: ["structural", "axle"] },
    ],
    ship: {
      firepower: 1,
      hp: 3,
      defaultColor: "#FACC15",
      defaultMaterial: "metallic",
      hint: "Spinning nose auger — bores through obstacles",
    },
    defaultBehaviors: [{ type: "drill" }],
    defaultProps: { drillForce: 15, radius: 1.5 },
    budgetCost: 2,
  },
  {
    kind: "booster_xl",
    label: "Giant Booster",
    category: "functional",
    physics: { mass: 1.6, friction: 0.45, restitution: 0.15, collider: "cylinder" },
    ports: [
      { id: "mount", normal: [0, 0, -1], kind: "mount", accepts: ["structural"] },
      { id: "exhaust", normal: [0, 0, 1], kind: "exhaust" },
    ],
    ship: {
      thrust: 24,
      hp: 3,
      defaultColor: "#38BDF8",
      defaultMaterial: "metallic",
      hint: "Heavy mega-booster with colorable emissive thrust plume",
    },
    defaultBehaviors: [
      {
        type: "thruster",
        config: { thrustForce: 34, thrustDir: [0, 0, -1], needsSignal: false },
      },
    ],
    defaultProps: { thrustForce: 34, plumeColor: "#38BDF8" },
    budgetCost: 3,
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

export interface PartTuningOverride {
  label?: string;
  physics?: Partial<PartPhysicsDefaults>;
  ship?: Partial<PartShipStats>;
  budgetCost?: number;
  defaultProps?: Record<string, unknown>;
}

/**
 * Returns a PartDefinition derived from `partRegistry.get(kind)` with mode-specific
 * tuning overrides merged cleanly, without mutating the canonical registry.
 */
export const getPartWithOverrides = (
  kind: string,
  overrides?: PartTuningOverride
): PartDefinition => {
  const base = partRegistry.get(kind);
  if (!overrides) return base;
  return {
    ...base,
    label: overrides.label ?? base.label,
    physics: overrides.physics
      ? { ...base.physics, ...overrides.physics }
      : base.physics,
    ship:
      overrides.ship || base.ship
        ? { ...base.ship, ...overrides.ship }
        : undefined,
    budgetCost: overrides.budgetCost ?? base.budgetCost,
    defaultProps:
      overrides.defaultProps || base.defaultProps
        ? { ...base.defaultProps, ...overrides.defaultProps }
        : undefined,
  };
};

/**
 * Creates a reusable mode-specific tuning lookup backed by `partRegistry`,
 * so modes can tune physics/visual defaults without duplicating a shadow catalog.
 */
export const createPartTuningPreset = (
  overridesByKind: Readonly<Record<string, PartTuningOverride>>
) => ({
  get: (kind: string): PartDefinition =>
    getPartWithOverrides(kind, overridesByKind[kind]),
  overrides: overridesByKind,
});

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

  // Wedge slope runs along local +X (thick face on -X). Point that lip outward.
  if (kind === "wedge") {
    if (nx > 0.5) return [0, 0, 0];
    if (nx < -0.5) return [0, 2, 0];
    if (nz > 0.5) return [0, 3, 0];
    if (nz < -0.5) return [0, 1, 0];
    if (ny > 0.5) return [0, 0, 1];
    if (ny < -0.5) return [0, 0, 3];
    return [0, 0, 0];
  }

  // Wheels always roll forward: axle stays on local X, hubs reach the host.
  if (kind === "wheel") return [0, 0, 0];

  // Forward-facing attachments (local -Z points outward from host surface)
  if (
    kind === "eye" ||
    kind === "fang" ||
    kind === "sawblade" ||
    kind === "flipper_arm" ||
    kind === "drill_cone"
  ) {
    if (nz < -0.5) return [0, 0, 0];
    if (nz > 0.5) return [0, 2, 0];
    if (nx > 0.5) return [0, 3, 0];
    if (nx < -0.5) return [0, 1, 0];
    if (ny > 0.5) return [1, 0, 0];
    if (ny < -0.5) return [3, 0, 0];
    return [0, 0, 0];
  }

  // Aft-facing attachments (local +Z exhaust/tail points outward from host surface)
  if (
    kind === "booster_xl" ||
    kind === "thruster" ||
    kind === "tail_fin" ||
    kind === "exhaust_pipe"
  ) {
    if (nz > 0.5) return [0, 0, 0];
    if (nz < -0.5) return [0, 2, 0];
    if (nx > 0.5) return [0, 1, 0];
    if (nx < -0.5) return [0, 3, 0];
    if (ny > 0.5) return [3, 0, 0];
    if (ny < -0.5) return [1, 0, 0];
    return [0, 0, 0];
  }

  // Dorsal/top-mounted creature & cockpit details stay upright on top faces
  if (kind === "dorsal_fin" || kind === "horn" || kind === "canopy") {
    if (ny > 0.5) return [0, 0, 0];
    if (ny < -0.5) return [2, 0, 0];
    if (nx > 0.5) return [0, 0, 3];
    if (nx < -0.5) return [0, 0, 1];
    if (nz > 0.5) return [1, 0, 0];
    if (nz < -0.5) return [3, 0, 0];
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

/**
 * Exact 90° integer rotation of a 3D vector by a QuarterTurn [rx, ry, rz]
 * using Three.js's default "XYZ" Euler order (Z applied first, then Y, then X).
 */
export const rotateVectorByQuarterTurn = (
  vec: readonly [number, number, number],
  rotation?: QuarterTurn | null
): [number, number, number] => {
  let [x, y, z] = vec;
  if (!rotation) return [x, y, z];
  const rx = ((rotation[0] % 4) + 4) % 4;
  const ry = ((rotation[1] % 4) + 4) % 4;
  const rz = ((rotation[2] % 4) + 4) % 4;

  // Apply Z rotation
  for (let i = 0; i < rz; i++) {
    const nx = -y;
    const ny = x;
    x = nx;
    y = ny;
  }
  // Apply Y rotation
  for (let i = 0; i < ry; i++) {
    const nx = z;
    const nz = -x;
    x = nx;
    z = nz;
  }
  // Apply X rotation
  for (let i = 0; i < rx; i++) {
    const ny = -z;
    const nz = y;
    y = ny;
    z = nz;
  }

  return [
    x === 0 ? 0 : x,
    y === 0 ? 0 : y,
    z === 0 ? 0 : z,
  ];
};

/** Inverse of `rotateVectorByQuarterTurn` (undo X, then Y, then Z). */
export const unrotateVectorByQuarterTurn = (
  vec: readonly [number, number, number],
  rotation?: QuarterTurn | null
): [number, number, number] => {
  let [x, y, z] = vec;
  if (!rotation) return [x, y, z];
  const rx = ((rotation[0] % 4) + 4) % 4;
  const ry = ((rotation[1] % 4) + 4) % 4;
  const rz = ((rotation[2] % 4) + 4) % 4;

  for (let i = 0; i < rx; i++) {
    const ny = z;
    const nz = -y;
    y = ny;
    z = nz;
  }
  for (let i = 0; i < ry; i++) {
    const nx = -z;
    const nz = x;
    x = nx;
    z = nz;
  }
  for (let i = 0; i < rz; i++) {
    const nx = y;
    const ny = -x;
    x = nx;
    y = ny;
  }

  return [
    x === 0 ? 0 : x,
    y === 0 ? 0 : y,
    z === 0 ? 0 : z,
  ];
};

/**
 * Mirrors a QuarterTurn across the X = 0 plane (useful for symmetric wings/side parts).
 */
export const mirrorQuarterTurnX = (
  rotation?: QuarterTurn | null
): QuarterTurn => {
  if (!rotation) return [0, 0, 0];
  const [rx, ry, rz] = rotation;
  const wrap = (v: number) => ((v % 4) + 4) % 4;
  return [wrap(rx), wrap(-ry), wrap(-rz)];
};
