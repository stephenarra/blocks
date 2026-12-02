import { z } from "zod";
import { DecalIdSchema } from "./decals";
import { MaterialIdSchema } from "./materials";
import { QuarterTurnSchema, rotateQuarterTurn, type QuarterTurn } from "./parts";
import { createRegistry } from "./registry";

export const StampPartSchema = z.object({
  offset: z.tuple([z.number(), z.number(), z.number()]),
  color: z.string().optional(),
  kind: z.string().optional(),
  rotation: QuarterTurnSchema.optional(),
  scale: z
    .tuple([
      z.number().positive(),
      z.number().positive(),
      z.number().positive(),
    ])
    .optional(),
  material: MaterialIdSchema.optional(),
  label: z.string().optional(),
  studs: z.boolean().optional(),
  decal: DecalIdSchema.optional(),
  props: z.record(z.string(), z.unknown()).optional(),
  /** If true, inherits the user's currently selected color */
  useActiveColor: z.boolean().optional(),
});
export type StampPart = z.infer<typeof StampPartSchema>;

export type StampCategory =
  | "nature"
  | "vehicle"
  | "character"
  | "structure"
  | "chassis"
  | "custom";

export interface StampWireSpec {
  fromIndex: number;
  toIndex: number;
  fromPort?: string;
  toPort?: string;
  kind?: "signal" | "power" | "mechanical";
  label?: string;
  color?: string;
}

export interface StampDefinition {
  id: string;
  label: string;
  category: StampCategory;
  parts: readonly StampPart[];
  /** Optional pre-wired signal links referencing indices in `parts` */
  wires?: readonly StampWireSpec[];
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
  {
    id: "chassis_marble_maze",
    label: "Marble Run",
    category: "chassis",
    parts: [
      // Elevated sloped launch ramp
      { offset: [-3, 3, 0], color: "#38BDF8", kind: "wedge", rotation: [0, 0, 0], scale: [2, 1, 2], material: "glossy" },
      { offset: [-1, 2, 0], color: "#0EA5E9", kind: "wedge", rotation: [0, 0, 0], scale: [2, 1, 2], material: "glossy" },
      // Support pillars
      { offset: [-3, 1, 0], color: "#64748B", kind: "cylinder", scale: [1, 3, 1], material: "metallic" },
      { offset: [-1, 0, 0], color: "#64748B", kind: "cylinder", scale: [1, 2, 1], material: "metallic" },
      // Flat chute runway
      { offset: [1, 1, 0], color: "#CBD5E1", kind: "chute", scale: [2, 1, 2], material: "glossy" },
      { offset: [3, 1, 0], color: "#CBD5E1", kind: "chute", scale: [2, 1, 2], material: "glossy" },
      // Bouncy pinball bumpers at the bottom
      { offset: [5, 0, -1], color: "#F43F5E", kind: "bumper", material: "emissive" },
      { offset: [5, 0, 1], color: "#F43F5E", kind: "bumper", material: "emissive" },
      { offset: [7, 0, 0], color: "#FACC15", kind: "bumper", material: "emissive" },
      // Rolling marbles poised at the top
      { offset: [-3, 5, 0], color: "#F97316", kind: "sphere", material: "glossy" },
      { offset: [-3, 6, 0], color: "#A855F7", kind: "sphere", material: "glossy" },
    ],
  },
  {
    id: "chassis_patrol_arena",
    label: "Patrol Arena",
    category: "chassis",
    parts: [
      // Corner defense bumpers
      { offset: [-4, 0, -4], color: "#F43F5E", kind: "bumper", material: "emissive" },
      { offset: [4, 0, -4], color: "#F43F5E", kind: "bumper", material: "emissive" },
      { offset: [-4, 0, 4], color: "#F43F5E", kind: "bumper", material: "emissive" },
      { offset: [4, 0, 4], color: "#F43F5E", kind: "bumper", material: "emissive" },
      // Center guard turret
      { offset: [0, 0, 0], color: "#38BDF8", kind: "turret", material: "metallic" },
      // Autonomous patrolling bots
      { offset: [-2, 0, -2], color: "#F97316", kind: "patrol_bot", material: "glossy" },
      { offset: [2, 0, 2], color: "#22C55E", kind: "patrol_bot", material: "glossy" },
      { offset: [-2, 0, 2], color: "#A855F7", kind: "patrol_bot", material: "glossy" },
      // Loose physics balls to knock around
      { offset: [2, 1, -2], color: "#FACC15", kind: "sphere", material: "glossy" },
    ],
  },
  {
    id: "chassis_chain_reaction",
    label: "Chain Reaction",
    category: "chassis",
    parts: [
      // 0: Clickable Switch console on the left
      { offset: [-4, 0, 2], color: "#06B6D4", kind: "switch", material: "glossy" },
      // 1: Elevated Ball Dropper above ramp
      { offset: [-4, 4, 0], color: "#F59E0B", kind: "spawner", material: "metallic" },
      // 2-3: Sloped runway
      { offset: [-4, 2, 0], color: "#38BDF8", kind: "wedge", rotation: [0, 0, 0], scale: [2, 1, 2], material: "glossy" },
      { offset: [-2, 1, 0], color: "#0EA5E9", kind: "wedge", rotation: [0, 0, 0], scale: [2, 1, 2], material: "glossy" },
      // 4: Sensor Pad at the bottom of the ramp
      { offset: [0, 0, 0], color: "#EC4899", kind: "pressure_plate", material: "emissive" },
      // 5: Signal Lamp beacon that lights up when Sensor Pad triggers
      { offset: [0, 2, -2], color: "#FACC15", kind: "lamp", material: "emissive" },
      // 6: Spring Launcher further along the path
      { offset: [2, 0, 0], color: "#F97316", kind: "launcher", material: "metallic" },
      // 7: Second Signal Lamp over the launcher
      { offset: [2, 2, -2], color: "#22D3EE", kind: "lamp", material: "emissive" },
      // 8: Target bumper to catch launched marbles
      { offset: [5, 1, 0], color: "#F43F5E", kind: "bumper", material: "emissive" },
      // 9: Initial marble ready to drop
      { offset: [-4, 3, 0], color: "#A855F7", kind: "sphere", material: "glossy" },
    ],
    wires: [
      // Switch -> Ball Dropper (click Switch in Play Mode to drop more balls!)
      { fromIndex: 0, toIndex: 1, color: "#06B6D4" },
      // Sensor Pad -> Lamp 1 + Launcher + Lamp 2
      { fromIndex: 4, toIndex: 5, color: "#FACC15" },
      { fromIndex: 4, toIndex: 6, color: "#EC4899" },
      { fromIndex: 4, toIndex: 7, color: "#22D3EE" },
    ],
  },
  // ── Engineering, Circuit & Motor Starter Sets ──────────────────────────────
  {
    id: "chassis_half_adder",
    label: "Logic Half-Adder",
    category: "chassis",
    parts: [
      // 0-1: Two clickable input switches (A and B)
      { offset: [-4, 1, -2], color: "#06B6D4", kind: "switch", material: "glossy", label: "SW_A" },
      { offset: [-4, 1, 2], color: "#06B6D4", kind: "switch", material: "glossy", label: "SW_B" },
      // 2-3: XOR gate (SUM) and AND gate (CARRY)
      { offset: [0, 1, -2], color: "#6366F1", kind: "xor_gate", material: "glossy", label: "U_XOR" },
      { offset: [0, 1, 2], color: "#3B82F6", kind: "and_gate", material: "glossy", label: "U_AND" },
      // 4-5: Output Signal Lamps (SUM and CARRY)
      { offset: [4, 1, -2], color: "#FACC15", kind: "lamp", material: "emissive", label: "LED_SUM" },
      { offset: [4, 1, 2], color: "#22D3EE", kind: "lamp", material: "emissive", label: "LED_CARRY" },
      // 6: NOT gate + zero-indicator lamp (lights when CARRY is LOW)
      { offset: [2, 1, 4], color: "#F59E0B", kind: "not_gate", material: "glossy", label: "U_NOT" },
      { offset: [4, 1, 4], color: "#F43F5E", kind: "lamp", material: "emissive", label: "LED_IDLE" },
      // 8: PCB green breadboard baseplate
      { offset: [0, 0, 1], color: "#15803D", kind: "plate", scale: [10, 1, 8], material: "matte" },
    ],
    wires: [
      { fromIndex: 0, toIndex: 2, fromPort: "out", toPort: "in_a", kind: "signal", label: "A", color: "#06B6D4" },
      { fromIndex: 0, toIndex: 3, fromPort: "out", toPort: "in_a", kind: "signal", label: "A", color: "#06B6D4" },
      { fromIndex: 1, toIndex: 2, fromPort: "out", toPort: "in_b", kind: "signal", label: "B", color: "#38BDF8" },
      { fromIndex: 1, toIndex: 3, fromPort: "out", toPort: "in_b", kind: "signal", label: "B", color: "#38BDF8" },
      { fromIndex: 2, toIndex: 4, fromPort: "out", toPort: "in", kind: "signal", label: "SUM", color: "#FACC15" },
      { fromIndex: 3, toIndex: 5, fromPort: "out", toPort: "in", kind: "signal", label: "CARRY", color: "#22D3EE" },
      { fromIndex: 3, toIndex: 6, fromPort: "out", toPort: "in", kind: "signal", color: "#F59E0B" },
      { fromIndex: 6, toIndex: 7, fromPort: "out", toPort: "in", kind: "signal", color: "#F43F5E" },
    ],
  },
  {
    id: "chassis_motor_spinner",
    label: "Motor Carousel",
    category: "chassis",
    parts: [
      // 0: Master power switch
      { offset: [-5, 0, 3], color: "#06B6D4", kind: "switch", material: "glossy", label: "PWR_SW" },
      // 1: Auto-pulse clock
      { offset: [-5, 0, -3], color: "#8B5CF6", kind: "clock", material: "glossy", label: "CLK1", props: { frequency: 0.7 } },
      // 2: OR gate so either Switch OR Clock drives the motors
      { offset: [-3, 0, 0], color: "#10B981", kind: "or_gate", material: "glossy", label: "OR_DRV" },
      // 3-4: Twin spinning Rotary Motors
      { offset: [0, 0, -1], color: "#F59E0B", kind: "motor", material: "metallic", label: "M1", props: { spinTorque: 16 } },
      { offset: [3, 0, 1], color: "#F59E0B", kind: "motor", material: "metallic", label: "M2", props: { spinTorque: 16 } },
      // 5: Clock-fed Ball Dropper above the carousel
      { offset: [0, 4, -1], color: "#F97316", kind: "spawner", material: "metallic", label: "DROP" },
      // 6-9: Arena pinball bumpers
      { offset: [-1, 0, -4], color: "#F43F5E", kind: "bumper", material: "emissive" },
      { offset: [4, 0, -4], color: "#F43F5E", kind: "bumper", material: "emissive" },
      { offset: [-1, 0, 4], color: "#F43F5E", kind: "bumper", material: "emissive" },
      { offset: [4, 0, 4], color: "#F43F5E", kind: "bumper", material: "emissive" },
      // 10-12: Rolling marbles ready to swirl
      { offset: [1, 1, 0], color: "#38BDF8", kind: "sphere", material: "glossy" },
      { offset: [2, 1, -1], color: "#A855F7", kind: "sphere", material: "glossy" },
      { offset: [1, 1, 2], color: "#22C55E", kind: "sphere", material: "glossy" },
      // 13-16: Perimeter arena walls so swirling marbles stay inside the carousel
      { offset: [1.5, 0, -4], color: "#CBD5E1", kind: "cube", scale: [5, 1, 1], material: "metallic", props: { staticBody: true } },
      { offset: [1.5, 0, 4], color: "#CBD5E1", kind: "cube", scale: [5, 1, 1], material: "metallic", props: { staticBody: true } },
      { offset: [-1, 0, 0], color: "#CBD5E1", kind: "cube", scale: [1, 1, 7], material: "metallic", props: { staticBody: true } },
      { offset: [4, 0, 0], color: "#CBD5E1", kind: "cube", scale: [1, 1, 7], material: "metallic", props: { staticBody: true } },
    ],
    wires: [
      { fromIndex: 0, toIndex: 2, fromPort: "out", toPort: "in_a", kind: "power", color: "#EF4444" },
      { fromIndex: 1, toIndex: 2, fromPort: "out", toPort: "in_b", kind: "signal", color: "#8B5CF6" },
      { fromIndex: 2, toIndex: 3, fromPort: "out", toPort: "in", kind: "power", color: "#F59E0B" },
      { fromIndex: 2, toIndex: 4, fromPort: "out", toPort: "in", kind: "power", color: "#F59E0B" },
      { fromIndex: 1, toIndex: 5, fromPort: "out", toPort: "in", kind: "signal", color: "#06B6D4" },
    ],
  },
  {
    id: "chassis_piston_relay",
    label: "Piston Relay",
    category: "chassis",
    parts: [
      // 0: Clock generator
      { offset: [-5, 0, 2], color: "#8B5CF6", kind: "clock", material: "glossy", label: "CLK", props: { frequency: 0.85 } },
      // 1: First reciprocating piston (pushes marbles forward + up)
      { offset: [-2, 0, 0], color: "#F97316", kind: "piston", material: "metallic", label: "P1", props: { pushForce: 11, pushDir: [0.55, 0.85, 0] } },
      // 2: Delay stage 1
      { offset: [-1, 0, 2], color: "#14B8A6", kind: "delay", material: "glossy", label: "D1", props: { delaySec: 0.45 } },
      // 3: Second reciprocating piston
      { offset: [1, 0, 0], color: "#F97316", kind: "piston", material: "metallic", label: "P2", props: { pushForce: 12, pushDir: [0.55, 0.85, 0] } },
      // 4: Delay stage 2
      { offset: [2, 0, 2], color: "#14B8A6", kind: "delay", material: "glossy", label: "D2", props: { delaySec: 0.45 } },
      // 5: End-of-line Launcher & Signal Lamp
      { offset: [4, 0, 0], color: "#EF4444", kind: "launcher", material: "metallic", label: "LAUNCH" },
      { offset: [4, 2, -2], color: "#FACC15", kind: "lamp", material: "emissive", label: "BEACON" },
      // 7-8: Side guard rails keeping marbles inside the relay lane
      { offset: [1, 0, -1], color: "#CBD5E1", kind: "cube", scale: [8, 1, 1], material: "metallic", props: { staticBody: true } },
      { offset: [1, 0, 1], color: "#CBD5E1", kind: "cube", scale: [8, 1, 1], material: "metallic", props: { staticBody: true } },
      // 9-10: Poised physics marbles
      { offset: [-2, 1.5, 0], color: "#EC4899", kind: "sphere", material: "glossy" },
      { offset: [1, 1.5, 0], color: "#22C55E", kind: "sphere", material: "glossy" },
    ],
    wires: [
      { fromIndex: 0, toIndex: 1, fromPort: "out", toPort: "in", kind: "signal", color: "#8B5CF6" },
      { fromIndex: 0, toIndex: 2, fromPort: "out", toPort: "in", kind: "signal", color: "#14B8A6" },
      { fromIndex: 2, toIndex: 3, fromPort: "out", toPort: "in", kind: "signal", color: "#F97316" },
      { fromIndex: 2, toIndex: 4, fromPort: "out", toPort: "in", kind: "signal", color: "#14B8A6" },
      { fromIndex: 4, toIndex: 5, fromPort: "out", toPort: "in", kind: "power", color: "#EF4444" },
      { fromIndex: 4, toIndex: 6, fromPort: "out", toPort: "in", kind: "signal", color: "#FACC15" },
    ],
  },
  {
    id: "chassis_brick_racer",
    label: "Studded Brick Racer",
    category: "chassis",
    parts: [
      // 0-3: Ring wheels (flush against the 6x1x2 brick chassis sides at z = ±1.5)
      { offset: [-2, 0, -1.5], color: "#1E293B", kind: "ring", rotation: [1, 0, 0], material: "matte" },
      { offset: [2, 0, -1.5], color: "#1E293B", kind: "ring", rotation: [1, 0, 0], material: "matte" },
      { offset: [-2, 0, 1.5], color: "#1E293B", kind: "ring", rotation: [1, 0, 0], material: "matte" },
      { offset: [2, 0, 1.5], color: "#1E293B", kind: "ring", rotation: [1, 0, 0], material: "matte" },
      // 4: Main studded 6x2 brick chassis
      { offset: [0, 0, 0], color: "#EF4444", kind: "cube", scale: [6, 1, 2], material: "glossy", studs: true },
      // 5: Smooth racing stripe plate on hood
      { offset: [2, 1, 0], color: "#F8FAFC", kind: "plate", scale: [2, 1, 1], material: "glossy" },
      // 6: Front aerodynamic slope (flush at x = +3.5)
      { offset: [3.5, 0, 0], color: "#EF4444", kind: "wedge", rotation: [0, 0, 0], scale: [1, 1, 2], material: "glossy" },
      // 7: Rear inverted diffuser (flipped wedge flush at x = -3.5)
      { offset: [-3.5, 0, 0], color: "#1E293B", kind: "wedge", rotation: [0, 0, 2], scale: [1, 1, 2], material: "metallic" },
      // 8: Glass cockpit canopy
      { offset: [0, 1, 0], color: "#38BDF8", kind: "dome", scale: [2, 1, 2], material: "glass" },
      // 9: Rollbar arch
      { offset: [-1.5, 1, 0], color: "#CBD5E1", kind: "arch", scale: [1, 1, 2], material: "metallic" },
      // 10: Exhaust cone
      { offset: [-3.5, 1, 0], color: "#F59E0B", kind: "cone", rotation: [0, 0, 1], material: "metallic" },
      // 11-12: Dynamic Boost Switch -> Forward-pushing Rear Thruster!
      { offset: [0, 2, 0], color: "#06B6D4", kind: "switch", material: "glossy", label: "BOOST_SW", props: { staticBody: false } },
      { offset: [-2.5, 1, 0], color: "#EF4444", kind: "thruster", material: "metallic", label: "BOOSTER", props: { thrustForce: 600, thrustDir: [1, 0.04, 0] } },
    ],
    wires: [
      { fromIndex: 11, toIndex: 12, fromPort: "out", toPort: "in", kind: "power", label: "IGNITION", color: "#EF4444" },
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
    const nextScale =
      part.scale && steps % 2 === 1
        ? ([part.scale[2], part.scale[1], part.scale[0]] as [
            number,
            number,
            number,
          ])
        : part.scale
          ? ([...part.scale] as [number, number, number])
          : undefined;
    return {
      ...part,
      offset: [x, y, z],
      rotation: nextRotation,
      ...(nextScale ? { scale: nextScale } : {}),
    };
  });
};
