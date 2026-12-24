/**
 * Small secondary critter motion layered on top of skeletal/nav animation:
 * idle breathing + ear twitch, walk lag, carry heaviness, chat nods and a
 * celebrate bounce. Pure scalar math written into a reused state object so
 * render loops allocate nothing.
 */

export type CritterMicroAnim =
  | "idle"
  | "walk"
  | "carry"
  | "chat"
  | "celebrate"
  | "harvest";

export interface CritterMicroState {
  breathe: number;
  sway: number;
  nod: number;
  bob: number;
  earLeftX: number;
  earLeftZ: number;
  earRightX: number;
  earRightZ: number;
  /** Idle look-about, radians. */
  lookYaw: number;
  /** Weight shift from one foot to the other, world units. */
  weightShift: number;
}

export function createCritterMicroState(): CritterMicroState {
  return {
    breathe: 0,
    sway: 0,
    nod: 0,
    bob: 0,
    earLeftX: 0,
    earLeftZ: 0,
    earRightX: 0,
    earRightZ: 0,
    lookYaw: 0,
    weightShift: 0,
  };
}

const clampTime = (time: number): number =>
  Number.isFinite(time) ? time : 0;

export function evaluateCritterMicro(
  anim: CritterMicroAnim,
  time: number,
  out: CritterMicroState
): CritterMicroState {
  const t = clampTime(time);
  out.breathe = 0;
  out.sway = 0;
  out.nod = 0;
  out.bob = 0;
  out.earLeftX = 0;
  out.earLeftZ = 0;
  out.earRightX = 0;
  out.earRightZ = 0;
  out.lookYaw = 0;
  out.weightShift = 0;

  if (anim === "idle") {
    out.breathe = Math.sin(t * 2.1) * 0.85 + Math.sin(t * 0.65) * 0.15;
    out.sway = Math.sin(t * 1.05);
    out.nod = Math.sin(t * 0.72 + 0.4) * 0.018;
    const twitchL = Math.pow(Math.max(0, Math.sin(t * 1.05 + 0.35)), 18) * 0.26;
    const twitchR = Math.pow(Math.max(0, Math.sin(t * 0.95 + 2.45)), 18) * 0.22;
    out.earLeftX = Math.sin(t * 1.4 + 0.3) * 0.016 - twitchL * 0.12;
    out.earLeftZ = Math.sin(t * 1.1) * 0.012 + twitchL * 0.2;
    out.earRightX = -twitchR * 0.1;
    out.earRightZ = -Math.sin(t * 1.2 + 0.5) * 0.012 - twitchR * 0.17;
    out.lookYaw = Math.sin(t * 0.37) * 0.11 + Math.sin(t * 0.91 + 1.2) * 0.04;
    out.weightShift = Math.sin(t * 0.8) * 0.006;
    return out;
  }

  if (anim === "walk") {
    const phase = t * 6;
    const stride = Math.sin(phase);
    out.breathe = Math.abs(stride) * 0.45;
    out.sway = stride * 0.55;
    out.nod = Math.sin(phase * 2 + 0.5) * 0.014;
    out.bob = Math.abs(stride) * 0.006;
    const lag = phase - 0.65;
    out.earLeftX = Math.sin(lag * 2) * 0.075;
    out.earLeftZ = Math.sin(lag) * 0.045;
    out.earRightX = Math.sin(lag * 2 + 0.3) * 0.07;
    out.earRightZ = Math.sin(lag + 0.2) * 0.04;
    return out;
  }

  if (anim === "carry") {
    const phase = t * 5.2;
    const stride = Math.sin(phase);
    out.breathe = Math.abs(stride) * 0.35;
    out.sway = stride * 0.4;
    out.nod = Math.sin(phase * 2 + 0.3) * 0.015;
    out.bob = -Math.abs(stride) * 0.003;
    out.earLeftX = Math.sin(phase * 2 - 0.5) * 0.03;
    out.earLeftZ = Math.sin(phase - 0.4) * 0.024;
    out.earRightX = Math.sin(phase * 2 - 0.2) * 0.028;
    out.earRightZ = Math.sin(phase - 0.1) * 0.022;
    return out;
  }

  if (anim === "chat") {
    out.breathe = Math.sin(t * 1.5) * 0.55;
    out.sway = Math.sin(t * 0.9);
    out.nod = Math.sin(t * 2.9) * 0.055 + Math.sin(t * 4.3 + 0.7) * 0.02;
    out.bob = Math.max(0, Math.sin(t * 2.6)) * 0.003;
    const perk = 0.5 + 0.5 * Math.sin(t * 1.4);
    out.earLeftX = -0.04 * perk + Math.sin(t * 3.1) * 0.025;
    out.earLeftZ = -0.055 * perk + Math.sin(t * 2.2 + 0.2) * 0.018;
    out.earRightX = -0.035 * perk + Math.sin(t * 3.4 + 0.5) * 0.02;
    out.earRightZ = 0.07 * perk - Math.sin(t * 2.5) * 0.02;
    return out;
  }

  if (anim === "harvest") {
    const phase = t * 2.6;
    const dig = 0.5 + 0.5 * Math.sin(phase);
    out.breathe = Math.sin(t * 1.9) * 0.65;
    out.sway = Math.sin(t * 1.15) * 0.55;
    out.nod = Math.sin(phase) * 0.03;
    out.bob = -dig * 0.004;
    out.earLeftX = Math.sin(phase + 0.4) * 0.045;
    out.earLeftZ = Math.sin(phase * 0.8) * 0.03;
    out.earRightX = Math.sin(phase + 0.9) * 0.04;
    out.earRightZ = -Math.sin(phase * 0.8 + 0.3) * 0.028;
    out.lookYaw = Math.sin(t * 0.8) * 0.05;
    out.weightShift = Math.sin(t * 0.9) * 0.004;
    return out;
  }

  // celebrate
  const phase = t * 3.2;
  const hopWave = Math.max(0, Math.sin(phase));
  out.breathe = Math.sin(phase * 2) * 0.55;
  out.sway = Math.sin(phase) * 0.75;
  out.nod = -0.045 + Math.sin(phase * 2) * 0.02;
  out.bob = hopWave * hopWave * 0.026;
  out.earLeftX = -0.06 + Math.sin(phase * 2) * 0.05;
  out.earLeftZ = -0.065 + Math.sin(phase) * 0.04;
  out.earRightX = -0.05 + Math.sin(phase * 2 + 0.4) * 0.05;
  out.earRightZ = 0.095 + Math.sin(phase + 0.3) * 0.04;
  return out;
}
