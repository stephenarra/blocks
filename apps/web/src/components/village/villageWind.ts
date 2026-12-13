/**
 * Shared global wind field for the Village diorama.
 *
 * A single gentle prevailing breeze + rolling spatial gust wave so oaks,
 * pines, meadow grass, reeds, chimney smoke, windmill sails, and floating
 * pollen/fireflies all move in harmonious unison.
 */

export interface VillageWindSample {
  /** Normalized-ish horizontal X push (world units). */
  dx: number;
  /** Normalized-ish horizontal Z push (world units). */
  dz: number;
  /** Overall breeze strength (~0.35 calm .. ~1.35 gusting). */
  strength: number;
  /** 0..1 rolling gust factor for sails, chimes, and foliage lean. */
  gust: number;
}

/** Prevailing warm afternoon breeze direction (roughly WSW -> ENE). */
const BASE_DIR_X = 0.86;
const BASE_DIR_Z = 0.51;

/**
 * Sample the unified village breeze at `(time, wx, wz)`.
 * Pure and allocation-free when writing into an optional `out` object.
 */
export function sampleVillageWind(
  time: number,
  wx: number,
  wz: number,
  out?: VillageWindSample,
): VillageWindSample {
  // Primary slow rolling gust sweeping across the diorama
  const sweep = wx * 0.22 + wz * 0.14 - time * 0.85;
  const waveA = 0.5 + 0.5 * Math.sin(sweep);
  // Secondary gentle cross-eddy for organic variation
  const eddy = wx * 0.37 - wz * 0.29 - time * 1.32;
  const waveB = 0.5 + 0.5 * Math.sin(eddy);

  const gust = waveA * 0.7 + waveB * 0.3;
  const strength = 0.42 + gust * 0.92;

  // Subtle directional sway during gusts
  const swayAngle = (waveB - 0.5) * 0.28;
  const cosA = Math.cos(swayAngle);
  const sinA = Math.sin(swayAngle);
  const dx = (BASE_DIR_X * cosA - BASE_DIR_Z * sinA) * strength;
  const dz = (BASE_DIR_X * sinA + BASE_DIR_Z * cosA) * strength;

  if (out) {
    out.dx = dx;
    out.dz = dz;
    out.strength = strength;
    out.gust = gust;
    return out;
  }

  return { dx, dz, strength, gust };
}
