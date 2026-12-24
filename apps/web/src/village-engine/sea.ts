/**
 * Shared drawn-sea clock for the village water plane, coast sheet, and boats.
 *
 * One CPU height function drives the visible water bob and the hulls that sit
 * on it, so pitch and roll follow the same swell the player sees.
 */

export const VILLAGE_WATER_PLANE_Y = -0.05;
export const VILLAGE_SEA_BOB_AMPLITUDE = 0.012;
export const VILLAGE_SEA_BOB_RATE = 1.1;

export interface VillageSeaPose {
  y: number;
  pitch: number;
  roll: number;
}

const finite = (value: number, fallback = 0): number =>
  Number.isFinite(value) ? value : fallback;

/** Whole-sheet bob used by the classic water plane and the coast sea. */
export function villageSeaBob(elapsed: number): number {
  return Math.sin(finite(elapsed) * VILLAGE_SEA_BOB_RATE) * VILLAGE_SEA_BOB_AMPLITUDE;
}

/**
 * Local sea height. Spatial ripples stay small so a boat still reads as
 * sitting on the painted sheet rather than hopping on a separate oscillator.
 */
export function villageSeaHeight(
  x: number,
  z: number,
  elapsed: number,
  baseY = VILLAGE_WATER_PLANE_Y
): number {
  const t = finite(elapsed);
  const px = finite(x);
  const pz = finite(z);
  return (
    finite(baseY, VILLAGE_WATER_PLANE_Y) +
    villageSeaBob(t) +
    Math.sin(px * 0.85 + t * 1.35) * 0.0055 +
    Math.sin(pz * 0.72 + t * 1.05) * 0.0045
  );
}

export function createVillageSeaPose(): VillageSeaPose {
  return { y: VILLAGE_WATER_PLANE_Y, pitch: 0, roll: 0 };
}

/** Sample bow/stern and beam so a hull lies on the drawn swell. */
export function villageSeaPose(
  x: number,
  z: number,
  yaw: number,
  length: number,
  beam: number,
  elapsed: number,
  baseY: number,
  out: VillageSeaPose = createVillageSeaPose()
): VillageSeaPose {
  const c = Math.cos(finite(yaw));
  const s = Math.sin(finite(yaw));
  const halfL = Math.max(0.08, finite(length, 0.28) * 0.5);
  const halfB = Math.max(0.05, finite(beam, 0.14) * 0.5);
  const sample = (along: number, side: number): number =>
    villageSeaHeight(x + c * along - s * side, z + s * along + c * side, elapsed, baseY);
  const bow = sample(halfL, 0);
  const stern = sample(-halfL, 0);
  const port = sample(0, -halfB);
  const starboard = sample(0, halfB);
  out.y = (bow + stern + port + starboard) * 0.25;
  out.pitch = Math.atan2(bow - stern, halfL * 2);
  out.roll = Math.atan2(port - starboard, halfB * 2);
  return out;
}
