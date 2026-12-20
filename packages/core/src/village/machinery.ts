/**
 * Sluice & Waterwheel Machinery.
 *
 * Pure, deterministic state for a wooden mill sluice gate and its overshot
 * wheel. Closing the gate lowers the board, drains the raceway smoothly,
 * lets the foam subside, and lets the wheel coast down under its own
 * rotational inertia. Opening it lifts the gate, fills the raceway in
 * proportion to the tide, raises foam with the flow, and spins the wheel up
 * toward its target RPM.
 *
 * All stepping uses frame-rate-independent exponential response so the same
 * elapsed time produces the same result regardless of tick size. The input
 * state is never mutated.
 */

export const MILL_DEFAULT_TIDE_LEVEL = 1;

/** Gate lift/lower speed (1/s). */
export const MILL_GATE_RATE = 4;
/** Raceway fill speed (1/s). */
export const MILL_WATER_FILL_RATE = 1.5;
/** Raceway drain speed (1/s). */
export const MILL_WATER_DRAIN_RATE = 1.1;
/** Foam rise speed with flow (1/s). */
export const MILL_FOAM_RISE_RATE = 2.4;
/** Foam subsidence speed once flow stops (1/s). */
export const MILL_FOAM_SUBSIDE_RATE = 1.5;

/** Smooth wheel acceleration toward target (1/s). */
export const MILL_WHEEL_ACCEL_RATE = 0.9;
/** Natural rotational drag while the wheel coasts (1/s). */
export const MILL_WHEEL_COAST_RATE = 0.45;
/** Target wheel speed while the sluice runs. */
export const MILL_WHEEL_TARGET_RPM = 24;
/** Target angular velocity in radians per second. */
export const MILL_WHEEL_TARGET_VELOCITY =
  (MILL_WHEEL_TARGET_RPM * Math.PI * 2) / 60;
/** Settled foam intensity per unit of flowing water. */
export const MILL_FOAM_TARGET_RATIO = 0.75;

const EPSILON = 1e-3;

export interface MillMachineryState {
  sluiceOpen: boolean;
  /** 0 closed (lowered) .. 1 open (lifted). */
  gateHeight: number;
  /** 0 dry raceway .. 1 full, scaled by tide when open. */
  waterLevel: number;
  /** 0 calm glassy water .. 1 churning white foam. */
  foamIntensity: number;
  /** Wheel angular velocity in radians per second. */
  wheelVelocity: number;
  /** Accumulated wheel rotation in radians. */
  wheelAngle: number;
}

export interface MillMachineryStepOptions {
  /** Tide contribution 0..1 (defaults to full). */
  tideLevel?: number;
  /** Snap directly to settled equilibrium values. */
  reducedMotion?: boolean;
}

const clamp01 = (value: number): number =>
  Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

const clampTide = (value: number | undefined): number => {
  if (value === undefined) return MILL_DEFAULT_TIDE_LEVEL;
  if (!Number.isFinite(value)) return MILL_DEFAULT_TIDE_LEVEL;
  return clamp01(value);
};

const approach = (
  value: number,
  target: number,
  rate: number,
  dt: number
): number => target + (value - target) * Math.exp(-rate * dt);

/** Exact integral of a first-order exponential approach over `dt`. */
const approachIntegral = (
  value: number,
  target: number,
  rate: number,
  dt: number
): number => {
  if (rate <= 0 || dt <= 0) return value * dt;
  return (
    target * dt +
    ((value - target) * (1 - Math.exp(-rate * dt))) / rate
  );
};

const snap = (value: number, target: number): number =>
  Math.abs(value - target) <= EPSILON ? target : value;

const settle = (
  value: number,
  target: number,
  rate: number,
  dt: number
): number => snap(approach(value, target, rate, dt), target);

/** Settled operating values for a gate and tide regime. */
export interface MillMachineryEquilibrium {
  gateHeight: number;
  waterLevel: number;
  foamIntensity: number;
  wheelVelocity: number;
}

export function millMachineryEquilibrium(
  sluiceOpen: boolean,
  tideLevel: number = MILL_DEFAULT_TIDE_LEVEL
): MillMachineryEquilibrium {
  const tide = clampTide(tideLevel);
  if (!sluiceOpen) {
    return {
      gateHeight: 0,
      waterLevel: 0,
      foamIntensity: 0,
      wheelVelocity: 0,
    };
  }
  return {
    gateHeight: 1,
    waterLevel: tide,
    foamIntensity: tide * MILL_FOAM_TARGET_RATIO,
    wheelVelocity: MILL_WHEEL_TARGET_VELOCITY,
  };
}

/** Creates a settled mill machinery state with the gate open by default. */
export function createMillMachineryState(
  sluiceOpen: boolean = true
): MillMachineryState {
  const settled = millMachineryEquilibrium(sluiceOpen, MILL_DEFAULT_TIDE_LEVEL);
  return {
    sluiceOpen,
    gateHeight: settled.gateHeight,
    waterLevel: settled.waterLevel,
    foamIntensity: settled.foamIntensity,
    wheelVelocity: settled.wheelVelocity,
    wheelAngle: 0,
  };
}

/**
 * Advances the sluice and waterwheel one deterministic step.
 *
 * The gate eases to its open/closed stop, raceway water fills to the tide or
 * drains to dry, foam tracks the flowing water and subsides when it stops,
 * and the wheel accelerates toward target speed or coasts down under drag
 * while its angle integrates exact angular displacement. Under
 * `reducedMotion`, flow quantities snap to their settled values and the wheel
 * holds its current angle without spinning.
 */
export function stepMillMachinery(
  state: MillMachineryState,
  dt: number,
  options: MillMachineryStepOptions = {}
): MillMachineryState {
  const sluiceOpen = state.sluiceOpen === true;
  const tide = clampTide(options.tideLevel);
  const gateHeight = clamp01(state.gateHeight);
  const waterLevel = clamp01(state.waterLevel);
  const foamIntensity = clamp01(state.foamIntensity);
  const wheelVelocity = Number.isFinite(state.wheelVelocity)
    ? Math.max(0, state.wheelVelocity)
    : 0;
  const wheelAngle = Number.isFinite(state.wheelAngle)
    ? state.wheelAngle
    : 0;

  if (options.reducedMotion === true) {
    const settled = millMachineryEquilibrium(sluiceOpen, tide);
    return {
      sluiceOpen,
      gateHeight: settled.gateHeight,
      waterLevel: settled.waterLevel,
      foamIntensity: settled.foamIntensity,
      wheelVelocity: settled.wheelVelocity,
      wheelAngle,
    };
  }

  if (!Number.isFinite(dt) || dt <= 0) {
    return {
      sluiceOpen,
      gateHeight,
      waterLevel,
      foamIntensity,
      wheelVelocity,
      wheelAngle,
    };
  }

  const gateTarget = sluiceOpen ? 1 : 0;
  const nextGateHeight = settle(
    gateHeight,
    gateTarget,
    MILL_GATE_RATE,
    dt
  );

  const waterTarget = sluiceOpen ? tide : 0;
  const nextWaterLevel = settle(
    waterLevel,
    waterTarget,
    sluiceOpen ? MILL_WATER_FILL_RATE : MILL_WATER_DRAIN_RATE,
    dt
  );

  // Foam follows the actual flow: lifting gate + water present. When closing
  // the target is dry so foam subsides monotonically to zero.
  const foamTarget = sluiceOpen
    ? clamp01(nextGateHeight * nextWaterLevel * MILL_FOAM_TARGET_RATIO)
    : 0;
  const nextFoamIntensity = settle(
    foamIntensity,
    foamTarget,
    sluiceOpen ? MILL_FOAM_RISE_RATE : MILL_FOAM_SUBSIDE_RATE,
    dt
  );

  const velocityTarget = sluiceOpen ? MILL_WHEEL_TARGET_VELOCITY : 0;
  const velocityRate = sluiceOpen
    ? MILL_WHEEL_ACCEL_RATE
    : MILL_WHEEL_COAST_RATE;
  const nextWheelVelocity = Math.max(
    0,
    approach(wheelVelocity, velocityTarget, velocityRate, dt)
  );
  const displacement = approachIntegral(
    wheelVelocity,
    velocityTarget,
    velocityRate,
    dt
  );

  return {
    sluiceOpen,
    gateHeight: nextGateHeight,
    waterLevel: nextWaterLevel,
    foamIntensity: nextFoamIntensity,
    wheelVelocity: snap(
      nextWheelVelocity,
      sluiceOpen ? velocityTarget : 0
    ),
    wheelAngle: wheelAngle + displacement,
  };
}
