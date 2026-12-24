/**
 * Shared hour-and-season colour table for the live village.
 *
 * Day, gold, and dusk mix on one clock so sky, sun, hemisphere fill, paper,
 * and wash stay in the same key. Season weather tints the daytime key first;
 * dusk then pulls the mixed hour toward lamplit slate. Pure numbers, no
 * Three.js, so the scene and tests can sample without allocating.
 */

import type { SeasonWeights } from "./seasonVisuals";

export interface VillageMoodSample {
  bg: string;
  sun: string;
  hemiSky: string;
  hemiGround: string;
  sunIntensity: number;
  hemiIntensity: number;
  /** Mid-transition golden hour, 0..1. */
  gold: number;
  dusk: number;
}

const DAY = {
  bg: "#f3eee3",
  sun: "#fff2dc",
  hemiSky: "#faf6ee",
  hemiGround: "#cdd3be",
} as const;

const GOLD = {
  bg: "#f3e0c4",
  sun: "#ffd7a0",
  hemiSky: "#ffe8c8",
  hemiGround: "#e0c49a",
} as const;

const DUSK = {
  bg: "#2c2732",
  sun: "#b7b6e6",
  hemiSky: "#7d84b5",
  hemiGround: "#3b3d57",
} as const;

const HIGH_WATER = {
  bg: "#e6eeeb",
  sun: "#e8f1f5",
  hemiSky: "#dfe9e4",
} as const;

const WINTER = {
  bg: "#eef3f8",
  sun: "#dfeaf8",
  hemiSky: "#e3ecf7",
} as const;

const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

const hexToRgb = (hex: string): [number, number, number] => {
  const raw = hex.startsWith("#") ? hex.slice(1) : hex;
  const value = Number.parseInt(raw, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};

const rgbToHex = (r: number, g: number, b: number): string => {
  const toByte = (channel: number): string =>
    Math.round(Math.min(255, Math.max(0, channel)))
      .toString(16)
      .padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
};

const mixHex = (a: string, b: string, t: number): string => {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const k = clamp01(t);
  return rgbToHex(ar + (br - ar) * k, ag + (bg - ag) * k, ab + (bb - ab) * k);
};

/** Golden hour peaks while dusk is still climbing, then yields to night. */
export function villageGoldAmount(dusk: number): number {
  const amount = clamp01(dusk);
  return smoothstep(0.04, 0.36, amount) * (1 - smoothstep(0.52, 0.9, amount));
}

export function createVillageMoodSample(): VillageMoodSample {
  return {
    bg: DAY.bg,
    sun: DAY.sun,
    hemiSky: DAY.hemiSky,
    hemiGround: DAY.hemiGround,
    sunIntensity: 1.55,
    hemiIntensity: 1.15,
    gold: 0,
    dusk: 0,
  };
}

export function sampleVillageMood(
  duskInput: number,
  season: SeasonWeights,
  out: VillageMoodSample = createVillageMoodSample()
): VillageMoodSample {
  const dusk = clamp01(duskInput);
  const gold = villageGoldAmount(dusk);
  const highWater = clamp01(season.highWater);
  const winter = clamp01(season.winter);

  let bg = mixHex(DAY.bg, HIGH_WATER.bg, highWater);
  let sun = mixHex(DAY.sun, HIGH_WATER.sun, highWater);
  let hemiSky = mixHex(DAY.hemiSky, HIGH_WATER.hemiSky, highWater);
  bg = mixHex(bg, WINTER.bg, winter);
  sun = mixHex(sun, WINTER.sun, winter);
  hemiSky = mixHex(hemiSky, WINTER.hemiSky, winter);

  bg = mixHex(bg, GOLD.bg, gold);
  sun = mixHex(sun, GOLD.sun, gold);
  hemiSky = mixHex(hemiSky, GOLD.hemiSky, gold);
  const hemiGround = mixHex(DAY.hemiGround, GOLD.hemiGround, gold);

  // Keep the paper warm through golden hour; night arrives after the gold peak.
  const duskMix = smoothstep(0.34, 1, dusk);
  out.bg = mixHex(bg, DUSK.bg, duskMix);
  out.sun = mixHex(sun, DUSK.sun, dusk);
  out.hemiSky = mixHex(hemiSky, DUSK.hemiSky, duskMix);
  out.hemiGround = mixHex(hemiGround, DUSK.hemiGround, duskMix);
  out.sunIntensity = 1.55 + gold * 0.12 - dusk * 0.93;
  out.hemiIntensity = 1.15 + gold * 0.04 - dusk * 0.55;
  out.gold = gold;
  out.dusk = dusk;
  return out;
}
