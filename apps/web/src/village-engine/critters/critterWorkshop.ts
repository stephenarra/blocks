/**
 * Pure animation-workshop math for Hero Studio and live critters.
 *
 * All functions are deterministic scalar transforms that write into reusable
 * output objects (zero per-frame allocations in the render loop). They cover:
 * - blended locomotion (speed/gait/weight)
 * - hand/foot contact settlement
 * - weight lean/dip
 * - additive gaze (yaw/pitch)
 * - prop-lift arcs (ground -> hand -> hoisted)
 * - expressive gesture poses shared by studio and live choreography
 */

export type CritterGesture =
  | "none"
  | "tug"
  | "stumble"
  | "inspect"
  | "water"
  | "plant"
  | "offer"
  | "accept"
  | "wave"
  | "bow"
  | "rest"
  | "cheer"
  | "wary"
  | "trade";

export const CRITTER_GESTURES: readonly CritterGesture[] = [
  "none",
  "tug",
  "stumble",
  "inspect",
  "water",
  "plant",
  "offer",
  "accept",
  "wave",
  "bow",
  "rest",
  "cheer",
  "wary",
  "trade",
];

export interface CritterWorkshopControls {
  playing: boolean;
  /** Playback speed multiplier for skeletal clips + micro motion (0.25..2). */
  speed: number;
  /** 0 = light unloaded gait, 1 = heavy loaded gait. */
  weight: number;
  /** Gaze target offsets -1..1 (negative = left / down). */
  gazeX: number;
  gazeY: number;
  /** Additional prop hoist 0..1 above the carried pose. */
  propLift: number;
  /** When true keeps the lowest foot flush on the ground plane. */
  contact: boolean;
}

export interface CritterWorkshopFrame {
  speedScale: number;
  strideScale: number;
  weightDip: number;
  lean: number;
  counterSquash: number;
  contactOffset: number;
  plantedFoot: number;
  gazeYaw: number;
  gazePitch: number;
  propGroundOffset: number;
  propHoist: number;
  propTilt: number;
  liftBodyDip: number;
  /** 0 = prop resting on the ground, 1 = prop settled in the hand. */
  propGroundBlend: number;
  /** Vertical arc bump 0..1 during the ground-to-hand lift. */
  propArc: number;
}

export interface CritterGesturePose {
  pitch: number;
  roll: number;
  bob: number;
  squash: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  armLift: number;
  armSpread: number;
  lean: number;
}

const clamp = (value: number, min: number, max: number): number => {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
};

const clamp01 = (value: number): number => clamp(value, 0, 1);

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  const t = clamp01((value - edge0) / Math.max(0.0001, edge1 - edge0));
  return t * t * (3 - 2 * t);
};

export function createCritterWorkshopControls(
  overrides: Partial<CritterWorkshopControls> = {}
): CritterWorkshopControls {
  return {
    playing: overrides.playing ?? true,
    speed: clamp(overrides.speed ?? 1, 0.25, 2),
    weight: clamp01(overrides.weight ?? 0.25),
    gazeX: clamp(overrides.gazeX ?? 0, -1, 1),
    gazeY: clamp(overrides.gazeY ?? 0, -1, 1),
    propLift: clamp01(overrides.propLift ?? 0),
    contact: overrides.contact ?? true,
  };
}

export function normalizeCritterWorkshopControls(
  controls: Partial<CritterWorkshopControls>,
  target: CritterWorkshopControls
): CritterWorkshopControls {
  if (typeof controls.playing === "boolean") target.playing = controls.playing;
  if (typeof controls.speed === "number") {
    target.speed = clamp(controls.speed, 0.25, 2);
  }
  if (typeof controls.weight === "number") {
    target.weight = clamp01(controls.weight);
  }
  if (typeof controls.gazeX === "number") {
    target.gazeX = clamp(controls.gazeX, -1, 1);
  }
  if (typeof controls.gazeY === "number") {
    target.gazeY = clamp(controls.gazeY, -1, 1);
  }
  if (typeof controls.propLift === "number") {
    target.propLift = clamp01(controls.propLift);
  }
  if (typeof controls.contact === "boolean") target.contact = controls.contact;
  return target;
}

export function createCritterWorkshopFrame(): CritterWorkshopFrame {
  return {
    speedScale: 1,
    strideScale: 1,
    weightDip: 0,
    lean: 0,
    counterSquash: 0,
    contactOffset: 0,
    plantedFoot: 0,
    gazeYaw: 0,
    gazePitch: 0,
    propGroundOffset: 0,
    propHoist: 0,
    propTilt: 0,
    liftBodyDip: 0,
    propGroundBlend: 1,
    propArc: 0,
  };
}

export const DEFAULT_CRITTER_WORKSHOP_CONTROLS: Readonly<CritterWorkshopControls> =
  Object.freeze(createCritterWorkshopControls());

/** Frame-rate independent exponential blend used for gait/workshop easing. */
export function dampTowards(
  current: number,
  target: number,
  dt: number,
  rate = 10
): number {
  const c = Number.isFinite(current) ? current : 0;
  const t = Number.isFinite(target) ? target : c;
  const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
  const k = Number.isFinite(rate) ? Math.max(0, rate) : 10;
  return c + (t - c) * (1 - Math.exp(-step * k));
}

/**
 * Blended locomotion: speed drives cadence, weight dampens stride bounce,
 * adds a forward lean and a settling dip, and contact eases the body down to
 * the planted foot.
 */
export function evaluateLocomotionWorkshop(
  controls: CritterWorkshopControls,
  moving: boolean,
  phase: number,
  lowestFootY: number,
  out: CritterWorkshopFrame
): CritterWorkshopFrame {
  const speed = clamp(controls.speed, 0.25, 2);
  const weight = clamp01(controls.weight);
  const safePhase = Number.isFinite(phase) ? phase : 0;
  const footY = Number.isFinite(lowestFootY) ? lowestFootY : 0;
  const stride = moving ? Math.sin(safePhase) : 0;
  const bounce = moving ? Math.abs(stride) : 0;
  out.speedScale = speed;
  out.strideScale = 1 - weight * 0.22;
  out.weightDip = -weight * (0.012 + bounce * 0.014);
  out.lean = (moving ? 1 : 0.25) * weight * 0.16 + (moving ? 0.02 : 0);
  out.counterSquash = weight * (0.02 - bounce * 0.012);
  out.plantedFoot = Math.abs(stride) < 0.35 ? 1 : 0;
  const rawContact = controls.contact ? footY : 0;
  // Smooth, bounded contact correction (never snaps more than a cm-scale dip).
  out.contactOffset =
    controls.contact && rawContact !== 0
      ? clamp(-rawContact, -0.08, 0.08)
      : 0;
  out.propGroundOffset = 0;
  out.propHoist = 0;
  out.propTilt = 0;
  out.liftBodyDip = 0;
  out.propGroundBlend = 1;
  out.propArc = 0;
  return out;
}

export function evaluateGaze(
  controls: Pick<CritterWorkshopControls, "gazeX" | "gazeY">,
  blend: number,
  out: CritterWorkshopFrame
): CritterWorkshopFrame {
  const amount = clamp01(blend);
  // Inlined scalar math keeps per-frame gaze updates allocation-free.
  const x = clamp(controls.gazeX, -1, 1);
  const y = clamp(controls.gazeY, -1, 1);
  out.gazeYaw = x * 0.42 * amount;
  out.gazePitch = clamp(y * 0.24, -0.24, 0.24) * amount;
  return out;
}

/** Independent scalar helper used by both head-bone and body hints. */
export function evaluateGazeScalars(
  gazeX: number,
  gazeY: number
): { yaw: number; pitch: number } {
  const x = clamp(gazeX, -1, 1);
  const y = clamp(gazeY, -1, 1);
  return {
    yaw: x * 0.42,
    pitch: clamp(y * 0.24, -0.24, 0.24),
  };
}

/**
 * Prop-lift curve. `transition` 0 = resting on the ground, 1 = settled in
 * hand; `hoist` 0..1 raises the prop above the carried pose with an arcing
 * tilt and a small counter-dip in the critter's body.
 */
export function evaluatePropLift(
  transition: number,
  hoist: number,
  out: CritterWorkshopFrame,
  weight = 0
): CritterWorkshopFrame {
  const rawTransition = clamp01(transition);
  const lifted = smoothstep(0, 1, rawTransition);
  const h = smoothstep(0, 1, clamp01(hoist));
  const w = clamp01(weight);
  const ease = 1 - lifted;
  const arc =
    lifted <= 0 || lifted >= 1 ? 0 : Math.sin(lifted * Math.PI);
  // Heavier loads lift a little lower, tilt a touch more and dip the body
  // deeper while the prop settles into the hand.
  const weightLift = 1 - w * 0.35;
  out.propGroundOffset = ease === 0 ? 0 : -ease * 0.3;
  out.propHoist = h * 0.18 * weightLift;
  out.propTilt = arc * (0.26 + w * 0.06) + h * 0.14 * weightLift;
  const dip = arc * 0.016 + h * (0.012 + w * 0.03);
  out.liftBodyDip = dip === 0 ? 0 : -dip;
  out.propGroundBlend = lifted;
  out.propArc = arc;
  return out;
}

export interface FootContactResult {
  bodyOffset: number;
  planted: boolean;
}

/** Allocation-free variant used by render loops with a reused result object. */
export function computeFootContactInto(
  lowestFootY: number,
  soleClearance: number,
  contactEnabled: boolean,
  out: FootContactResult,
  maxCorrection = 0.1
): FootContactResult {
  if (
    !contactEnabled ||
    !Number.isFinite(lowestFootY) ||
    !Number.isFinite(soleClearance)
  ) {
    out.bodyOffset = 0;
    out.planted = false;
    return out;
  }
  const limit = Number.isFinite(maxCorrection)
    ? Math.max(0, maxCorrection)
    : 0.1;
  const delta = soleClearance - lowestFootY;
  const clamped = clamp(delta, -limit, limit);
  out.bodyOffset = clamped === 0 ? 0 : clamped;
  out.planted = Math.abs(delta) < 0.25;
  return out;
}

/** Contact helper returning the exact body offset so the lowest foot lands. */
export function computeFootContact(
  lowestFootY: number,
  soleClearance: number,
  contactEnabled: boolean,
  maxCorrection = 0.1
): FootContactResult {
  return computeFootContactInto(
    lowestFootY,
    soleClearance,
    contactEnabled,
    { bodyOffset: 0, planted: false },
    maxCorrection
  );
}

export function createCritterGesturePose(): CritterGesturePose {
  return {
    pitch: 0,
    roll: 0,
    bob: 0,
    squash: 0,
    headPitch: 0,
    headYaw: 0,
    headRoll: 0,
    armLift: 0,
    armSpread: 0,
    lean: 0,
  };
}

/**
 * Expressive gesture poses layered additively over locomotion/skeletal clips.
 * `progress` is 0..1 across the gesture's active beat where meaningful;
 * `time` is a continuous local clock for rhythmic gestures. Allocation-free.
 */
export function evaluateCritterGesture(
  gesture: CritterGesture,
  progress: number,
  time: number,
  out: CritterGesturePose
): CritterGesturePose {
  out.pitch = 0;
  out.roll = 0;
  out.bob = 0;
  out.squash = 0;
  out.headPitch = 0;
  out.headYaw = 0;
  out.headRoll = 0;
  out.armLift = 0;
  out.armSpread = 0;
  out.lean = 0;
  const p = clamp01(progress);
  const envelope = Math.sin(p * Math.PI);
  const t = Number.isFinite(time) ? time : 0;

  switch (gesture) {
    case "none":
      return out;
    case "tug": {
      const pull = Math.sin(p * Math.PI * 4);
      out.pitch = -0.22 * pull - 0.05;
      out.bob = -0.012 * Math.abs(pull);
      out.squash = -0.03 * Math.max(0, pull);
      out.headPitch = 0.12;
      out.armLift = 0.62 + pull * 0.08;
      out.lean = -0.12 * pull;
      return out;
    }
    case "stumble": {
      out.pitch = 0.52 * envelope;
      out.roll = 0.34 * Math.sin(p * Math.PI * 2) * envelope;
      out.bob = -0.045 * envelope;
      out.squash = 0.04 * envelope;
      out.headPitch = 0.22 * envelope;
      out.armLift = 0.35 * envelope;
      return out;
    }
    case "inspect": {
      out.bob = -0.018;
      out.pitch = 0.08;
      out.squash = 0.028;
      out.headPitch = 0.26 + Math.sin(t * 3.4) * 0.03;
      out.headYaw = Math.sin(t * 1.7) * 0.1;
      out.armLift = 0.48;
      return out;
    }
    case "water": {
      out.pitch = 0.12 + Math.sin(t * 5.2) * 0.025;
      out.roll = Math.sin(t * 2.6) * 0.06;
      out.headPitch = 0.16;
      out.armLift = 0.5 + Math.sin(t * 5.2) * 0.04;
      out.armSpread = 0.32;
      return out;
    }
    case "plant": {
      const press = Math.abs(Math.sin(t * 4.4));
      out.bob = -0.024 * press;
      out.pitch = 0.11 * press;
      out.squash = 0.02 * press;
      out.headPitch = 0.2;
      out.armLift = 0.42 * press + 0.12;
      return out;
    }
    case "offer": {
      out.pitch = 0.1 * (0.4 + envelope);
      out.bob = 0.008 * envelope;
      out.headPitch = 0.08;
      out.armLift = 0.56;
      out.armSpread = 0.2;
      return out;
    }
    case "accept": {
      out.pitch = 0.07;
      out.headPitch = 0.11 + Math.sin(t * 4) * 0.025;
      out.roll = Math.sin(t * 2.2) * 0.035;
      out.armLift = 0.5;
      return out;
    }
    case "wave": {
      out.roll = Math.sin(t * 5.4) * 0.07;
      out.headYaw = Math.sin(t * 2.2) * 0.09;
      out.armLift = 0.68;
      out.armSpread = 0.25;
      out.bob = Math.max(0, Math.sin(t * 3)) * 0.01;
      return out;
    }
    case "bow": {
      out.pitch = 0.3 * envelope;
      out.bob = -0.02 * envelope;
      out.headPitch = 0.18 * envelope;
      out.armSpread = 0.14 * envelope;
      return out;
    }
    case "rest": {
      out.bob = -0.034 + Math.sin(t * 1.3) * 0.006;
      out.squash = 0.05;
      out.pitch = 0.06;
      out.headPitch = 0.14 + Math.sin(t * 1.3) * 0.03;
      out.headYaw = Math.sin(t * 0.7) * 0.06;
      out.armLift = 0.08;
      return out;
    }
    case "cheer": {
      const hop = Math.abs(Math.sin(p * Math.PI * 2));
      out.bob = hop * 0.065;
      out.pitch = -0.08;
      out.headPitch = -0.1;
      out.armLift = 0.78;
      out.armSpread = 0.32;
      out.roll = Math.sin(t * 5.6) * 0.09;
      return out;
    }
    case "wary": {
      out.pitch = -0.1;
      out.roll = Math.sin(t * 2.1) * 0.035;
      out.headYaw = Math.sin(t * 2.4) * 0.12;
      out.headPitch = -0.04;
      out.armLift = 0.12;
      return out;
    }
    case "trade": {
      const swap = Math.sin(t * 4.4);
      out.pitch = 0.08;
      out.armLift = 0.5 + swap * 0.06;
      out.armSpread = 0.18;
      out.headPitch = 0.08;
      out.headYaw = Math.sin(t * 2.2) * 0.08;
      return out;
    }
    default:
      return out;
  }
}

/** Deterministic gesture progress helper for segmented live beats. */
export function gestureProgress(
  elapsedInBeat: number,
  duration: number
): number {
  if (!Number.isFinite(elapsedInBeat) || !Number.isFinite(duration)) return 0;
  return clamp01(elapsedInBeat / Math.max(0.001, duration));
}

/** Convenience check used by tests and Studio UI labels. */
export function isCritterGesture(value: unknown): value is CritterGesture {
  return (
    typeof value === "string" &&
    (CRITTER_GESTURES as readonly string[]).includes(value)
  );
}
