import { z } from "zod";
import { createRegistry } from "./registry";

/**
 * Composable Runtime Behaviors (Unity Component / MonoBehaviour equivalent).
 *
 * A `Behavior` defines what a `Part` or `Assembly` DOES during Play / Simulation
 * (e.g. `patrol`, `spinner`, `thruster`, `wheel`, `turret`, `bumper`, `logic_gate`).
 *
 * Unlike workspace/engine `Capability` flags (which live in `experiences.ts`),
 * `Behavior`s attach directly to 3D objects — either via `PartDefinition.defaultBehaviors`
 * or explicitly on any `Part.behaviors` / `Assembly.behaviors` array so players and
 * AI agents can turn any custom build into an active game piece.
 */

export const OBJECT_BEHAVIOR_CATEGORIES = [
  "motion",
  "combat",
  "circuit",
  "actuator",
] as const;

export type ObjectBehaviorCategory =
  (typeof OBJECT_BEHAVIOR_CATEGORIES)[number];

export const BUILTIN_BEHAVIOR_TYPES = [
  // Motion
  "patrol",
  "spinner",
  "thruster",
  "wheel",
  "wing",
  "float",
  "fan",
  "path_follow",
  // Combat / Toybox interaction
  "bumper",
  "turret",
  "launcher",
  "health",
  "sawblade",
  "flipper",
  "drill",
  // Circuit / Signal logic
  "sensor",
  "switch",
  "logic_gate",
  "clock",
  "delay",
  // Actuators / Spawners
  "piston",
  "spawner",
  // Engineering Lab automation
  "feeder",
  "conveyor",
  "pusher",
  "collector",
] as const;

export type BuiltinBehaviorType = (typeof BUILTIN_BEHAVIOR_TYPES)[number];

export const BehaviorInstanceSchema = z.object({
  /** Registered behavior type (e.g. "patrol", "spinner", "thruster", "turret") */
  type: z.string().min(1),
  /** Optional enabled toggle (defaults to true) */
  enabled: z.boolean().optional(),
  /** Optional per-instance parameter overrides */
  config: z.record(z.string(), z.unknown()).optional(),
});
export type BehaviorInstance = z.infer<typeof BehaviorInstanceSchema>;

export interface BehaviorDefinition {
  type: string;
  category: ObjectBehaviorCategory;
  label: string;
  description: string;
  /** Whether a grid part carrying this behavior defaults to a static body */
  defaultStaticBody?: boolean;
  /** Whether a dynamic body carrying this behavior stays upright (locks X/Z tilt) */
  lockUpright?: boolean;
  defaultConfig?: Record<string, unknown>;
}

export const BUILTIN_BEHAVIOR_DEFINITIONS: readonly BehaviorDefinition[] = [
  {
    type: "patrol",
    category: "motion",
    label: "Patrol",
    description:
      "Autonomously roams the arena and turns when blocked or on a timer.",
    lockUpright: true,
    defaultConfig: { speed: 5, turnInterval: 2.4 },
  },
  {
    type: "spinner",
    category: "motion",
    label: "Spinner",
    description:
      "Applies continuous rotational torque around an axis (motors, windmills, hazards).",
    defaultStaticBody: true,
    defaultConfig: { spinTorque: 12, axis: "y", needsSignal: true },
  },
  {
    type: "thruster",
    category: "motion",
    label: "Thruster",
    description:
      "Applies directional thrust along a configured local vector (rockets, boosters).",
    defaultConfig: { thrustForce: 22, thrustDir: [0, 1, 0], needsSignal: true },
  },
  {
    type: "wheel",
    category: "motion",
    label: "Drive Wheel",
    description:
      "Provides rolling traction and forward drive force for ground vehicles.",
    defaultConfig: { driveSpeed: 10, grip: 1.0 },
  },
  {
    type: "wing",
    category: "motion",
    label: "Aero Wing",
    description:
      "Generates aerodynamic lift and glide stability proportional to forward airspeed and air density.",
    defaultConfig: { liftCoeff: 1.8, stallSpeed: 2.0 },
  },
  {
    type: "float",
    category: "motion",
    label: "Buoyancy Float",
    description:
      "Generates upward buoyancy in water volumes to float boats, pontoons, and amphibious rigs.",
    defaultConfig: { buoyancy: 3.4 },
  },
  {
    type: "fan",
    category: "motion",
    label: "Air Fan",
    description:
      "Blows a directional wind jet that lifts or deflects nearby dynamic bodies and marbles.",
    defaultStaticBody: true,
    defaultConfig: { force: 22, range: 9 },
  },
  {
    type: "path_follow",
    category: "motion",
    label: "Path Follow",
    description:
      "Follows an ordered waypoint path at a steady speed (Tower Defense creeps, convoys).",
    lockUpright: true,
    defaultConfig: { speed: 2.5, loop: false },
  },
  {
    type: "bumper",
    category: "combat",
    label: "Bumper",
    description:
      "Launches nearby dynamic bodies outward on contact like a pinball bumper.",
    defaultStaticBody: true,
    defaultConfig: { bounceBoost: 14, radius: 1.45 },
  },
  {
    type: "turret",
    category: "combat",
    label: "Turret",
    description:
      "Detects the nearest dynamic target in range and fires kinetic pulses or bolts.",
    defaultStaticBody: true,
    defaultConfig: {
      pulseRadius: 7,
      pulseForce: 11,
      fireRate: 0.9,
      needsSignal: false,
    },
  },
  {
    type: "launcher",
    category: "combat",
    label: "Launcher",
    description:
      "When signaled, catapults nearby dynamic bodies upward and forward.",
    defaultStaticBody: true,
    defaultConfig: { launchForce: 15 },
  },
  {
    type: "health",
    category: "combat",
    label: "Health",
    description:
      "Tracks hit points and destruction/break-off thresholds for ships, towers, and enemies.",
    defaultConfig: { maxHp: 4 },
  },
  {
    type: "sawblade",
    category: "combat",
    label: "Spinning Sawblade",
    description:
      "Spins at high RPM and deals tangential shear + knockback impulse to nearby dynamic bodies.",
    defaultConfig: { shearForce: 18, knockback: 12, radius: 1.55, spinRate: 14 },
  },
  {
    type: "flipper",
    category: "actuator",
    label: "Flipper Arm",
    description:
      "Actuates a rapid upward-and-forward wedge flip to toss rivals or obstacles skyward.",
    defaultConfig: { flipForce: 19, radius: 1.8, cooldownSec: 0.9, needsSignal: false },
  },
  {
    type: "drill",
    category: "combat",
    label: "Drill Cone",
    description:
      "Spins a forward boring auger that drives through obstacles and shoves targets away.",
    defaultConfig: { drillForce: 15, radius: 1.5, spinRate: 16 },
  },
  {
    type: "sensor",
    category: "circuit",
    label: "Proximity Sensor",
    description:
      "Emits a HIGH signal whenever a dynamic body enters its trigger radius.",
    defaultStaticBody: true,
    defaultConfig: { triggerRadius: 1.35 },
  },
  {
    type: "switch",
    category: "circuit",
    label: "Toggle Switch",
    description: "Emits a HIGH or LOW signal controlled by player interaction.",
    defaultStaticBody: true,
  },
  {
    type: "logic_gate",
    category: "circuit",
    label: "Logic Gate",
    description:
      "Evaluates boolean AND / OR / NOT / XOR logic over incoming wired signals.",
    defaultStaticBody: true,
    defaultConfig: { gate: "and" },
  },
  {
    type: "clock",
    category: "circuit",
    label: "Clock Pulse",
    description: "Emits a periodic square-wave HIGH/LOW signal at `frequency` Hz.",
    defaultStaticBody: true,
    defaultConfig: { frequency: 1 },
  },
  {
    type: "delay",
    category: "circuit",
    label: "Signal Delay",
    description: "Delays incoming signal transitions by `delaySec` seconds.",
    defaultStaticBody: true,
    defaultConfig: { delaySec: 0.5 },
  },
  {
    type: "piston",
    category: "actuator",
    label: "Piston",
    description:
      "When signaled, delivers a directional impulse to nearby dynamic bodies.",
    defaultStaticBody: true,
    defaultConfig: { pushForce: 14, pushDir: [0, 1, 0] },
  },
  {
    type: "spawner",
    category: "actuator",
    label: "Spawner",
    description:
      "On a rising signal edge, spawns a live dynamic toy body (sphere or patrol bot).",
    defaultStaticBody: true,
    defaultConfig: { spawnKind: "sphere" },
  },
  {
    type: "feeder",
    category: "actuator",
    label: "Feeder",
    description:
      "Spawns work items onto the cell in front of it at a steady interval.",
    defaultStaticBody: true,
    defaultConfig: { intervalSec: 1.25, powerDraw: 2 },
  },
  {
    type: "conveyor",
    category: "actuator",
    label: "Conveyor",
    description:
      "Carries work items one cell at a time along its facing direction.",
    defaultStaticBody: true,
    defaultConfig: { speed: 1.5, powerDraw: 1 },
  },
  {
    type: "pusher",
    category: "actuator",
    label: "Pusher",
    description:
      "Transfers items forward on demand, optionally gated by a wired sensor signal.",
    defaultStaticBody: true,
    defaultConfig: { speed: 2.5, powerDraw: 2 },
  },
  {
    type: "collector",
    category: "actuator",
    label: "Collector",
    description:
      "Receives delivered work items and reports throughput for the lab.",
    defaultStaticBody: true,
    defaultConfig: { powerDraw: 1 },
  },
];

export const behaviorRegistry = createRegistry<BehaviorDefinition>(
  BUILTIN_BEHAVIOR_DEFINITIONS,
  (def) => def.type,
  "patrol"
);

export const getBehaviorDefinition = (type?: string): BehaviorDefinition =>
  behaviorRegistry.get(type);

export const listBehaviorDefinitions = (
  category?: ObjectBehaviorCategory
): BehaviorDefinition[] =>
  behaviorRegistry.list(
    category ? (def) => def.category === category : undefined
  );

export const registerBehaviorDefinition = (
  definition: BehaviorDefinition
): (() => void) => behaviorRegistry.register(definition);

/**
 * Resolves the active `BehaviorInstance`s for a part or assembly, merging explicit
 * instance behaviors with fallback `defaultBehaviors` from its `PartDefinition`.
 */
export const resolveActiveBehaviors = (
  explicitBehaviors?: readonly BehaviorInstance[] | null,
  defaultBehaviors?: readonly BehaviorInstance[] | null
): BehaviorInstance[] => {
  const source =
    explicitBehaviors && explicitBehaviors.length > 0
      ? explicitBehaviors
      : defaultBehaviors ?? [];
  return source.filter((b) => b.enabled !== false);
};
