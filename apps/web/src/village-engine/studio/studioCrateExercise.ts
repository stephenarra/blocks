/**
 * Pure deterministic timeline for Hero Studio's replayable crate exercise.
 *
 * The sequence is purpose-built for the Phase 1 carry benchmark:
 *   approach crate -> anticipate/crouch -> grip -> lift -> weighted carry ->
 *   turn -> lower -> release -> step away empty-handed, crate left grounded.
 *
 * All math writes into a reusable pose object (zero per-frame allocations in
 * the render loop). Three.js staging, skeletal hand contact solving and the
 * actual slatted crate live in `studioCrateProp.ts` / `studioCritterStage.ts`.
 */

import type { CritterGesture } from "../critters/critterWorkshop";
import type { CritterAnimState } from "../critters/heroCritter";

export type CrateExercisePhase =
  | "ready"
  | "approach"
  | "anticipate"
  | "grip"
  | "lift"
  | "carry"
  | "turn"
  | "lower"
  | "release"
  | "depart"
  | "settled";

export interface CrateExercisePhaseDefinition {
  phase: CrateExercisePhase;
  label: string;
  duration: number;
}

export const CRATE_EXERCISE_PHASES: readonly CrateExercisePhaseDefinition[] = [
  { phase: "ready", label: "Ready", duration: 0.6 },
  { phase: "approach", label: "Approaching crate", duration: 1.3 },
  { phase: "anticipate", label: "Anticipating grip", duration: 0.6 },
  { phase: "grip", label: "Bent grip", duration: 0.55 },
  { phase: "lift", label: "Lifting crate", duration: 1.0 },
  { phase: "carry", label: "Weighted carry", duration: 1.9 },
  { phase: "turn", label: "Turning with crate", duration: 1.0 },
  { phase: "lower", label: "Setting down", duration: 0.95 },
  { phase: "release", label: "Releasing crate", duration: 0.55 },
  { phase: "depart", label: "Stepping away empty-handed", duration: 1.8 },
  { phase: "settled", label: "Crate grounded", duration: 0.7 },
] as const;

export const CRATE_EXERCISE_PHASE_STARTS: readonly number[] =
  CRATE_EXERCISE_PHASES.reduce<number[]>((starts, _phase, index) => {
    const previousEnd =
      index === 0 ? 0 : starts[index - 1]! + CRATE_EXERCISE_PHASES[index - 1]!.duration;
    starts.push(previousEnd);
    return starts;
  }, []);

export const CRATE_EXERCISE_DURATION = CRATE_EXERCISE_PHASES.reduce(
  (sum, phase) => sum + phase.duration,
  0
);

/** Real slatted crate proportions (metres, matching studio critter scale). */
export const CRATE_DIMENSIONS = Object.freeze({
  width: 0.3,
  height: 0.22,
  depth: 0.24,
});

/**
 * Center of the crate's hand-grip band above its base. The stage positions
 * the crate bottom so this band sits at the solved hand midpoint.
 */
export const CRATE_GRIP_HEIGHT = 0.13;

const SQRT1_2 = Math.SQRT1_2;

function stagePoint(u: number, v: number): { x: number; z: number } {
  // Orthonormal ground basis: +u is screen-right, +v is toward the studio camera.
  return {
    x: (u + v) * SQRT1_2,
    z: (-u + v) * SQRT1_2,
  };
}

const APPROACH_YAW = (Math.PI * 3) / 4;
const TURN_YAW = Math.PI / 4;
const DEPART_YAW = -Math.PI / 4;

const GRIP_REACH = 0.25;

export const CRATE_EXERCISE_LAYOUT = Object.freeze({
  approachYaw: APPROACH_YAW,
  turnYaw: TURN_YAW,
  departYaw: DEPART_YAW,
  gripReach: GRIP_REACH,
  actorStart: Object.freeze(stagePoint(-0.39, 0)),
  actorGrip: Object.freeze(stagePoint(0.03 - GRIP_REACH, 0)),
  actorCarryEnd: Object.freeze(stagePoint(0.02, 0)),
  actorFinal: Object.freeze(stagePoint(-0.28, -0.04)),
  crateStart: Object.freeze(stagePoint(0.03, 0)),
  crateFinal: Object.freeze(stagePoint(0.02, GRIP_REACH)),
  /** Displayed while the crate is carried at full hold (studio rig solves the real hand height). */
  holdCrateY: 0.17,
});

export interface CrateExercisePose {
  time: number;
  duration: number;
  normalizedTime: number;
  phase: CrateExercisePhase;
  phaseIndex: number;
  phaseProgress: number;
  phaseLabel: string;
  completed: boolean;

  actorX: number;
  actorY: number;
  actorZ: number;
  actorYaw: number;
  actorCrouch: number;
  actorWeight: number;
  actorAnim: CritterAnimState;
  actorGesture: CritterGesture;
  actorGestureProgress: number;

  crateX: number;
  crateY: number;
  crateZ: number;
  crateYaw: number;
  crateTilt: number;

  crateGrounded: boolean;
  crateHeld: boolean;
  crateHoldBlend: number;
  crateContactWeight: number;
  handContact: boolean;
  leftHandContact: boolean;
  rightHandContact: boolean;
  groundHold: boolean;
  released: boolean;
  emptyHanded: boolean;
  separation: number;

  /** 0..1 clarity beats used by tests/HUD proof. */
  anticipation: number;
  weightTransfer: number;
  release: number;
}

export function createCrateExercisePose(): CrateExercisePose {
  return {
    time: 0,
    duration: CRATE_EXERCISE_DURATION,
    normalizedTime: 0,
    phase: "ready",
    phaseIndex: 0,
    phaseProgress: 0,
    phaseLabel: CRATE_EXERCISE_PHASES[0]!.label,
    completed: false,
    actorX: CRATE_EXERCISE_LAYOUT.actorStart.x,
    actorY: 0,
    actorZ: CRATE_EXERCISE_LAYOUT.actorStart.z,
    actorYaw: APPROACH_YAW,
    actorCrouch: 0,
    actorWeight: 0.05,
    actorAnim: "idle",
    actorGesture: "none",
    actorGestureProgress: 0.5,
    crateX: CRATE_EXERCISE_LAYOUT.crateStart.x,
    crateY: 0,
    crateZ: CRATE_EXERCISE_LAYOUT.crateStart.z,
    crateYaw: APPROACH_YAW,
    crateTilt: 0,
    crateGrounded: true,
    crateHeld: false,
    crateHoldBlend: 0,
    crateContactWeight: 0,
    handContact: false,
    leftHandContact: false,
    rightHandContact: false,
    groundHold: true,
    released: false,
    emptyHanded: false,
    separation: Math.hypot(
      CRATE_EXERCISE_LAYOUT.actorStart.x - CRATE_EXERCISE_LAYOUT.crateStart.x,
      CRATE_EXERCISE_LAYOUT.actorStart.z - CRATE_EXERCISE_LAYOUT.crateStart.z
    ),
    anticipation: 0,
    weightTransfer: 0,
    release: 0,
  };
}

const clamp01 = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
};

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  const t = clamp01((value - edge0) / Math.max(0.0001, edge1 - edge0));
  return t * t * (3 - 2 * t);
};

const lerpAngle = (from: number, to: number, t: number): number => {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta * t;
};

function phaseAt(
  time: number
): {
  index: number;
  definition: CrateExercisePhaseDefinition;
  progress: number;
} {
  for (let index = 0; index < CRATE_EXERCISE_PHASES.length; index += 1) {
    const definition = CRATE_EXERCISE_PHASES[index]!;
    const start = CRATE_EXERCISE_PHASE_STARTS[index]!;
    const end = start + definition.duration;
    if (time < end || index === CRATE_EXERCISE_PHASES.length - 1) {
      return {
        index,
        definition,
        progress: clamp01((time - start) / Math.max(0.0001, definition.duration)),
      };
    }
  }
  const index = CRATE_EXERCISE_PHASES.length - 1;
  return {
    index,
    definition: CRATE_EXERCISE_PHASES[index]!,
    progress: 1,
  };
}

/**
 * Evaluate the crate exercise at `time` (seconds, speed-scaled by the caller).
 * Out is mutated and returned; safe for per-frame reuse.
 */
export function evaluateCrateExercise(
  time: number,
  out: CrateExercisePose
): CrateExercisePose {
  const rawTime = Number.isFinite(time) ? time : 0;
  const clampedTime = Math.max(0, Math.min(CRATE_EXERCISE_DURATION, rawTime));
  const { index, definition, progress } = phaseAt(clampedTime);
  const phase = definition.phase;
  const p = progress;

  out.time = clampedTime;
  out.duration = CRATE_EXERCISE_DURATION;
  out.normalizedTime = clampedTime / CRATE_EXERCISE_DURATION;
  out.phase = phase;
  out.phaseIndex = index;
  out.phaseProgress = p;
  out.phaseLabel = definition.label;
  out.completed = clampedTime >= CRATE_EXERCISE_DURATION - 1e-6;

  // Reset phase-local beats; each case sets exactly what it needs.
  out.actorY = 0;
  out.actorCrouch = 0;
  out.actorWeight = 0.05;
  out.actorAnim = "idle";
  out.actorGesture = "none";
  out.actorGestureProgress = 0.5;
  out.crateHoldBlend = 0;
  out.crateContactWeight = 0;
  out.anticipation = 0;
  out.weightTransfer = 0;
  out.release = 0;

  switch (phase) {
    case "ready": {
      out.actorX = CRATE_EXERCISE_LAYOUT.actorStart.x;
      out.actorZ = CRATE_EXERCISE_LAYOUT.actorStart.z;
      out.actorYaw = APPROACH_YAW;
      out.actorWeight = 0.05;
      break;
    }
    case "approach": {
      const move = smoothstep(0, 1, p);
      out.actorX = lerp(
        CRATE_EXERCISE_LAYOUT.actorStart.x,
        CRATE_EXERCISE_LAYOUT.actorGrip.x,
        move
      );
      out.actorZ = lerp(
        CRATE_EXERCISE_LAYOUT.actorStart.z,
        CRATE_EXERCISE_LAYOUT.actorGrip.z,
        move
      );
      out.actorYaw = APPROACH_YAW;
      out.actorAnim = "walk";
      out.actorWeight = 0.08;
      break;
    }
    case "anticipate": {
      out.actorX = CRATE_EXERCISE_LAYOUT.actorGrip.x;
      out.actorZ = CRATE_EXERCISE_LAYOUT.actorGrip.z;
      out.actorYaw = APPROACH_YAW;
      out.actorAnim = "idle";
      out.actorCrouch = smoothstep(0.08, 0.88, p);
      out.anticipation = smoothstep(0.05, 0.7, p);
      out.actorWeight = 0.15 + out.actorCrouch * 0.2;
      out.actorGesture = p < 0.2 ? "none" : "offer";
      out.crateContactWeight = smoothstep(0.35, 0.95, p);
      break;
    }
    case "grip": {
      out.actorX = CRATE_EXERCISE_LAYOUT.actorGrip.x;
      out.actorZ = CRATE_EXERCISE_LAYOUT.actorGrip.z;
      out.actorYaw = APPROACH_YAW;
      out.actorAnim = "idle";
      out.actorCrouch = 1 - 0.06 * Math.sin(p * Math.PI);
      out.anticipation = 1;
      out.actorWeight = 0.35;
      out.actorGesture = "offer";
      out.crateContactWeight = 1;
      break;
    }
    case "lift": {
      out.actorX = CRATE_EXERCISE_LAYOUT.actorGrip.x;
      out.actorZ = CRATE_EXERCISE_LAYOUT.actorGrip.z;
      out.actorYaw = APPROACH_YAW;
      out.actorAnim = "carry";
      out.actorCrouch = 1 - smoothstep(0.05, 0.85, p);
      out.weightTransfer = smoothstep(0.05, 0.7, p);
      out.actorWeight = 0.35 + out.weightTransfer * 0.65;
      out.actorGesture = "offer";
      out.crateContactWeight = 1;
      out.crateHoldBlend = smoothstep(0.08, 0.9, p);
      break;
    }
    case "carry": {
      out.actorX = lerp(
        CRATE_EXERCISE_LAYOUT.actorGrip.x,
        CRATE_EXERCISE_LAYOUT.actorCarryEnd.x,
        p
      );
      out.actorZ = lerp(
        CRATE_EXERCISE_LAYOUT.actorGrip.z,
        CRATE_EXERCISE_LAYOUT.actorCarryEnd.z,
        p
      );
      out.actorYaw = APPROACH_YAW;
      out.actorAnim = "walk";
      out.actorWeight = 1;
      out.weightTransfer = 1;
      out.actorGesture = "offer";
      out.crateContactWeight = 1;
      out.crateHoldBlend = 1;
      break;
    }
    case "turn": {
      out.actorX = CRATE_EXERCISE_LAYOUT.actorCarryEnd.x;
      out.actorZ = CRATE_EXERCISE_LAYOUT.actorCarryEnd.z;
      out.actorYaw = lerpAngle(APPROACH_YAW, TURN_YAW, smoothstep(0, 1, p));
      out.actorAnim = "carry";
      out.actorWeight = 1;
      out.weightTransfer = 1;
      out.actorGesture = "offer";
      out.crateContactWeight = 1;
      out.crateHoldBlend = 1;
      break;
    }
    case "lower": {
      out.actorX = CRATE_EXERCISE_LAYOUT.actorCarryEnd.x;
      out.actorZ = CRATE_EXERCISE_LAYOUT.actorCarryEnd.z;
      out.actorYaw = TURN_YAW;
      out.actorAnim = "carry";
      out.actorCrouch = smoothstep(0.05, 0.9, p);
      out.actorWeight = 1 - 0.45 * smoothstep(0, 1, p);
      out.weightTransfer = 1 - 0.5 * smoothstep(0.1, 0.9, p);
      out.actorGesture = "offer";
      out.crateContactWeight = 1;
      out.crateHoldBlend = 1 - smoothstep(0.05, 0.95, p);
      break;
    }
    case "release": {
      out.actorX = CRATE_EXERCISE_LAYOUT.actorCarryEnd.x;
      out.actorZ = CRATE_EXERCISE_LAYOUT.actorCarryEnd.z;
      out.actorYaw = TURN_YAW;
      out.actorAnim = "idle";
      out.actorCrouch = 1 - smoothstep(0, 0.95, p);
      out.actorWeight = 0.55 - 0.35 * smoothstep(0, 1, p);
      out.weightTransfer = 0.5 * (1 - smoothstep(0, 1, p));
      out.actorGesture = p < 0.55 ? "offer" : "none";
      out.crateContactWeight = 1 - smoothstep(0.15, 0.6, p);
      out.release = smoothstep(0, 0.6, p);
      break;
    }
    case "depart": {
      const turnBlend = smoothstep(0, 0.22, p);
      out.actorYaw = lerpAngle(TURN_YAW, DEPART_YAW, turnBlend);
      const walkProgress = smoothstep(0, 1, clamp01((p - 0.18) / 0.82));
      out.actorX = lerp(
        CRATE_EXERCISE_LAYOUT.actorCarryEnd.x,
        CRATE_EXERCISE_LAYOUT.actorFinal.x,
        walkProgress
      );
      out.actorZ = lerp(
        CRATE_EXERCISE_LAYOUT.actorCarryEnd.z,
        CRATE_EXERCISE_LAYOUT.actorFinal.z,
        walkProgress
      );
      out.actorAnim = p < 0.08 ? "idle" : "walk";
      out.actorWeight = 0.05;
      out.release = 1;
      break;
    }
    case "settled": {
      out.actorX = CRATE_EXERCISE_LAYOUT.actorFinal.x;
      out.actorZ = CRATE_EXERCISE_LAYOUT.actorFinal.z;
      out.actorYaw = DEPART_YAW;
      out.actorAnim = "idle";
      out.actorWeight = 0;
      out.release = 1;
      break;
    }
  }

  const hold = out.crateHoldBlend;
  const contact = out.crateContactWeight;
  const forwardX = Math.sin(out.actorYaw);
  const forwardZ = Math.cos(out.actorYaw);
  const heldX = out.actorX + forwardX * GRIP_REACH;
  const heldZ = out.actorZ + forwardZ * GRIP_REACH;
  const heldY = CRATE_EXERCISE_LAYOUT.holdCrateY;

  if (
    phase === "ready" ||
    phase === "approach" ||
    phase === "anticipate" ||
    phase === "grip"
  ) {
    out.crateX = CRATE_EXERCISE_LAYOUT.crateStart.x;
    out.crateY = 0;
    out.crateZ = CRATE_EXERCISE_LAYOUT.crateStart.z;
    out.crateYaw = APPROACH_YAW;
  } else if (phase === "lift") {
    out.crateX = lerp(CRATE_EXERCISE_LAYOUT.crateStart.x, heldX, hold);
    out.crateY = heldY * hold;
    out.crateZ = lerp(CRATE_EXERCISE_LAYOUT.crateStart.z, heldZ, hold);
    out.crateYaw = lerpAngle(APPROACH_YAW, out.actorYaw, hold);
  } else if (phase === "carry" || phase === "turn") {
    out.crateX = heldX;
    out.crateY = heldY * hold;
    out.crateZ = heldZ;
    out.crateYaw = out.actorYaw;
  } else if (phase === "lower") {
    out.crateX = lerp(CRATE_EXERCISE_LAYOUT.crateFinal.x, heldX, hold);
    out.crateY = heldY * hold;
    out.crateZ = lerp(CRATE_EXERCISE_LAYOUT.crateFinal.z, heldZ, hold);
    out.crateYaw = lerpAngle(TURN_YAW, out.actorYaw, hold);
  } else {
    out.crateX = CRATE_EXERCISE_LAYOUT.crateFinal.x;
    out.crateY = 0;
    out.crateZ = CRATE_EXERCISE_LAYOUT.crateFinal.z;
    out.crateYaw = TURN_YAW;
  }

  out.crateTilt = Math.sin(Math.PI * hold) * 0.04;
  out.crateGrounded = out.crateY <= 1e-5;
  out.crateHeld = hold >= 0.999;
  out.handContact = contact >= 0.65;
  out.leftHandContact = out.handContact;
  out.rightHandContact = out.handContact;
  out.groundHold = out.crateGrounded && hold <= 1e-5;
  out.released = out.release >= 0.999;
  out.emptyHanded = out.released && !out.crateHeld && !out.handContact;
  out.separation = Math.hypot(out.actorX - out.crateX, out.actorZ - out.crateZ);
  return out;
}

/** On-demand JSON-friendly snapshot of the exercise timing/beats. */
export interface CrateExerciseSnapshot {
  time: number;
  duration: number;
  phase: CrateExercisePhase;
  phaseIndex: number;
  phaseProgress: number;
  phaseLabel: string;
  completed: boolean;
  actorCrouch: number;
  actorWeight: number;
  crateGrounded: boolean;
  crateHeld: boolean;
  handContact: boolean;
  groundHold: boolean;
  released: boolean;
  emptyHanded: boolean;
  separation: number;
  anticipation: number;
  weightTransfer: number;
  release: number;
}

export interface CrateExerciseOptions {
  active?: boolean;
  replay?: boolean;
  time?: number;
  completed?: boolean;
}

export interface CrateExerciseStatus {
  active: boolean;
  playing: boolean;
  time: number;
  duration: number;
  completed: boolean;
  phase: CrateExercisePhase;
  phaseIndex: number;
  phaseLabel: string;
  phaseProgress: number;
  actorX: number;
  actorY: number;
  actorZ: number;
  actorYaw: number;
  actorCrouch: number;
  actorWeight: number;
  crateX: number;
  crateY: number;
  crateZ: number;
  crateYaw: number;
  crateGrounded: boolean;
  crateHeld: boolean;
  handContact: boolean;
  leftHandContact: boolean;
  rightHandContact: boolean;
  handContactDistance: number | null;
  groundHold: boolean;
  released: boolean;
  emptyHanded: boolean;
  actorPropVisible: boolean;
  separation: number;
  anticipation: number;
  weightTransfer: number;
  release: number;
  contactWeight: number;
  holdBlend: number;
}

export function createCrateExerciseStatus(): CrateExerciseStatus {
  const pose = createCrateExercisePose();
  evaluateCrateExercise(0, pose);
  return {
    active: false,
    playing: true,
    time: 0,
    duration: CRATE_EXERCISE_DURATION,
    completed: false,
    phase: pose.phase,
    phaseIndex: pose.phaseIndex,
    phaseLabel: pose.phaseLabel,
    phaseProgress: pose.phaseProgress,
    actorX: pose.actorX,
    actorY: pose.actorY,
    actorZ: pose.actorZ,
    actorYaw: pose.actorYaw,
    actorCrouch: pose.actorCrouch,
    actorWeight: pose.actorWeight,
    crateX: pose.crateX,
    crateY: pose.crateY,
    crateZ: pose.crateZ,
    crateYaw: pose.crateYaw,
    crateGrounded: pose.crateGrounded,
    crateHeld: pose.crateHeld,
    handContact: pose.handContact,
    leftHandContact: pose.leftHandContact,
    rightHandContact: pose.rightHandContact,
    handContactDistance: null,
    groundHold: pose.groundHold,
    released: pose.released,
    emptyHanded: pose.emptyHanded,
    actorPropVisible: false,
    separation: pose.separation,
    anticipation: pose.anticipation,
    weightTransfer: pose.weightTransfer,
    release: pose.release,
    contactWeight: pose.crateContactWeight,
    holdBlend: pose.crateHoldBlend,
  };
}

export function snapshotCrateExercise(
  pose: CrateExercisePose
): CrateExerciseSnapshot {
  return {
    time: pose.time,
    duration: pose.duration,
    phase: pose.phase,
    phaseIndex: pose.phaseIndex,
    phaseProgress: pose.phaseProgress,
    phaseLabel: pose.phaseLabel,
    completed: pose.completed,
    actorCrouch: pose.actorCrouch,
    actorWeight: pose.actorWeight,
    crateGrounded: pose.crateGrounded,
    crateHeld: pose.crateHeld,
    handContact: pose.handContact,
    groundHold: pose.groundHold,
    released: pose.released,
    emptyHanded: pose.emptyHanded,
    separation: pose.separation,
    anticipation: pose.anticipation,
    weightTransfer: pose.weightTransfer,
    release: pose.release,
  };
}
