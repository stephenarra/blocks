/**
 * Spring-driven secondary motion for village characters.
 *
 * Cloaks, scarves, ears, and carried equipment are driven by pure damped
 * harmonic oscillators so the layer reads as weight and follow-through without
 * adding animation clips or per-frame allocations. The solver mutates state in
 * place and integrates analytically, which keeps it stable across the large
 * frame deltas that happen after tab switches or first-frame hitching.
 */

export interface SpringScalarState {
  value: number;
  velocity: number;
}

/** Framerate-independent integration guard for uneven `useFrame` deltas. */
export const MAX_SECONDARY_SPRING_DT = 0.05;

export interface SpringTuning {
  stiffness: number;
  damping: number;
}

export interface BodyBuildSpringProfile {
  cloak: SpringTuning;
  scarf: SpringTuning;
  ear: SpringTuning;
  equipment: SpringTuning;
  /** Scales how strongly gusts push cloth and fur (roughly 0.75 .. 1.25). */
  windResponsiveness: number;
}

export const BODY_BUILD_SPRINGS = Object.freeze({
  tall_hare: Object.freeze({
    cloak: Object.freeze({ stiffness: 72, damping: 10 }),
    scarf: Object.freeze({ stiffness: 86, damping: 8.5 }),
    ear: Object.freeze({ stiffness: 148, damping: 10 }),
    equipment: Object.freeze({ stiffness: 108, damping: 15 }),
    windResponsiveness: 1.22,
  }),
  stout_badger: Object.freeze({
    cloak: Object.freeze({ stiffness: 114, damping: 22 }),
    scarf: Object.freeze({ stiffness: 126, damping: 18 }),
    ear: Object.freeze({ stiffness: 132, damping: 19 }),
    equipment: Object.freeze({ stiffness: 192, damping: 25 }),
    windResponsiveness: 0.78,
  }),
  small_kit: Object.freeze({
    cloak: Object.freeze({ stiffness: 142, damping: 13 }),
    scarf: Object.freeze({ stiffness: 164, damping: 11.5 }),
    ear: Object.freeze({ stiffness: 212, damping: 9.5 }),
    equipment: Object.freeze({ stiffness: 168, damping: 13 }),
    windResponsiveness: 1.06,
  }),
  sleek_otter: Object.freeze({
    cloak: Object.freeze({ stiffness: 88, damping: 15 }),
    scarf: Object.freeze({ stiffness: 102, damping: 12 }),
    ear: Object.freeze({ stiffness: 174, damping: 15.5 }),
    equipment: Object.freeze({ stiffness: 144, damping: 18 }),
    windResponsiveness: 1.14,
  }),
  solitary_fox: Object.freeze({
    cloak: Object.freeze({ stiffness: 80, damping: 18 }),
    scarf: Object.freeze({ stiffness: 94, damping: 14 }),
    ear: Object.freeze({ stiffness: 162, damping: 17 }),
    equipment: Object.freeze({ stiffness: 134, damping: 21 }),
    windResponsiveness: 0.94,
  }),
} satisfies Record<string, BodyBuildSpringProfile>);

export type CharacterBodyBuild = keyof typeof BODY_BUILD_SPRINGS;

export interface SecondaryMotionSpringState {
  cloakPitch: SpringScalarState;
  lateralFlutter: SpringScalarState;
  earLag: SpringScalarState;
}

export interface CloakAndEquipmentSway {
  /** Fore/aft cloak and carried-gear pitch in radians. */
  cloakPitch: number;
  /** Side-to-side scarf/cloak flutter in radians. */
  lateralFlutter: number;
  /** Trailing ear/hair lag in radians. */
  earLag: number;
}

export function createSecondaryMotionSpringState(): SecondaryMotionSpringState {
  return {
    cloakPitch: { value: 0, velocity: 0 },
    lateralFlutter: { value: 0, velocity: 0 },
    earLag: { value: 0, velocity: 0 },
  };
}

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

const finiteOr = (value: number, fallback: number): number =>
  Number.isFinite(value) ? value : fallback;

/**
 * Advance one damped harmonic spring toward `target`, mutating `state` in
 * place so `useFrame` callers do zero allocations.
 *
 * The closed-form solution is evaluated over a clamped timestep, so any
 * stiffness/damping pair stays finite for huge or negative `dt`. Reduced
 * motion snaps immediately to the target with zero stored velocity.
 */
export function stepDampedSpring(
  state: SpringScalarState,
  target: number,
  stiffness: number,
  damping: number,
  dt: number,
  reducedMotion = false
): SpringScalarState {
  const resolvedTarget = finiteOr(target, 0);

  if (reducedMotion) {
    state.value = resolvedTarget;
    state.velocity = 0;
    return state;
  }

  if (!Number.isFinite(state.value)) state.value = resolvedTarget;
  if (!Number.isFinite(state.velocity)) state.velocity = 0;

  if (!Number.isFinite(dt) || dt <= 0) return state;
  const step = Math.min(dt, MAX_SECONDARY_SPRING_DT);
  const k = Math.max(0, finiteOr(stiffness, 0));
  const c = Math.max(0, finiteOr(damping, 0));

  const x0 = state.value - resolvedTarget;
  const v0 = state.velocity;
  if (Math.abs(x0) < 1e-9 && Math.abs(v0) < 1e-9) {
    state.value = resolvedTarget;
    state.velocity = 0;
    return state;
  }

  if (k <= 1e-9) {
    // No restoring force: only viscous damping remains.
    const decay = Math.exp(-c * step);
    state.value = resolvedTarget + x0 + (v0 / Math.max(c, 1e-9)) * (1 - decay);
    state.velocity = v0 * decay;
    if (!Number.isFinite(state.value) || !Number.isFinite(state.velocity)) {
      state.value = resolvedTarget;
      state.velocity = 0;
    }
    return state;
  }

  const omega0 = Math.sqrt(k);
  const zeta = c / (2 * omega0);

  let x: number;
  let v: number;

  if (Math.abs(zeta - 1) < 1e-4) {
    // Critically damped.
    const e = Math.exp(-omega0 * step);
    const b = v0 + omega0 * x0;
    x = (x0 + b * step) * e;
    v = (v0 - omega0 * b * step) * e;
  } else if (zeta < 1) {
    // Underdamped: the decay envelope keeps the oscillation bounded.
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const e = Math.exp(-zeta * omega0 * step);
    const cos = Math.cos(omegaD * step);
    const sin = Math.sin(omegaD * step);
    const a = x0;
    const b = (v0 + zeta * omega0 * x0) / omegaD;
    x = e * (a * cos + b * sin);
    v =
      e *
      ((-zeta * omega0 * a + omegaD * b) * cos +
        (-zeta * omega0 * b - omegaD * a) * sin);
  } else {
    // Overdamped: two real decaying exponentials.
    const root = omega0 * Math.sqrt(zeta * zeta - 1);
    const r1 = -zeta * omega0 + root;
    const r2 = -zeta * omega0 - root;
    const e1 = Math.exp(r1 * step);
    const e2 = Math.exp(r2 * step);
    const a = (v0 - r2 * x0) / (r1 - r2);
    const b = x0 - a;
    x = a * e1 + b * e2;
    v = a * r1 * e1 + b * r2 * e2;
  }

  if (!Number.isFinite(x) || !Number.isFinite(v)) {
    state.value = resolvedTarget;
    state.velocity = 0;
    return state;
  }

  state.value = resolvedTarget + x;
  state.velocity = v;
  return state;
}

/**
 * Drive cloak pitch, lateral flutter, and ear/hair lag for one character
 * frame. Pure and deterministic for the same state + inputs + build.
 */
export function computeCloakAndEquipmentSway(
  springState: SecondaryMotionSpringState,
  moveSpeed: number,
  windGust: number,
  dt: number,
  build: CharacterBodyBuild,
  reducedMotion = false
): CloakAndEquipmentSway {
  const profile = BODY_BUILD_SPRINGS[build] ?? BODY_BUILD_SPRINGS.sleek_otter;
  const speed = clamp(finiteOr(moveSpeed, 0), 0, 4);
  const gust = clamp(finiteOr(windGust, 0), 0, 1);
  const wind = profile.windResponsiveness;
  const clampedDt = Math.max(0, finiteOr(dt, 0));

  // Softer/heavier carried gear trails the torso a little more than light kit.
  const equipmentDrag =
    clamp(1 - profile.equipment.stiffness / 260, 0, 1) * 0.12;

  const cloakTarget =
    speed * (0.16 + equipmentDrag) +
    gust * wind * 0.3 +
    speed * gust * wind * 0.12;
  const lateralTarget = (gust * 0.85 - speed * 0.12) * wind * 0.24;
  const earTarget = speed * 0.14 + gust * wind * 0.2;

  if (reducedMotion) {
    springState.cloakPitch.value = cloakTarget;
    springState.cloakPitch.velocity = 0;
    springState.lateralFlutter.value = lateralTarget;
    springState.lateralFlutter.velocity = 0;
    springState.earLag.value = earTarget;
    springState.earLag.velocity = 0;
    return {
      cloakPitch: cloakTarget,
      lateralFlutter: lateralTarget,
      earLag: earTarget,
    };
  }

  stepDampedSpring(
    springState.cloakPitch,
    cloakTarget,
    profile.cloak.stiffness,
    profile.cloak.damping,
    clampedDt,
    false
  );
  stepDampedSpring(
    springState.lateralFlutter,
    lateralTarget,
    profile.scarf.stiffness,
    profile.scarf.damping,
    clampedDt,
    false
  );
  stepDampedSpring(
    springState.earLag,
    earTarget,
    profile.ear.stiffness,
    profile.ear.damping,
    clampedDt,
    false
  );

  return {
    cloakPitch: springState.cloakPitch.value,
    lateralFlutter: springState.lateralFlutter.value,
    earLag: springState.earLag.value,
  };
}
