import * as THREE from "three";

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const hash32 = (input: string): number => {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const unit = (hash: number): number => (hash >>> 0) / 4294967296;

const linearToOklab = (
  r: number,
  g: number,
  b: number
): [number, number, number] => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};

const oklabToLinear = (
  L: number,
  a: number,
  b: number
): [number, number, number] => {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
};

/**
 * Deterministic per-part tint. Shifts Oklab lightness by ±0.02 and chroma
 * slightly, then writes linear sRGB into `target` (or a new Color).
 * Does not read or write scene data.
 */
export const applyPartColorJitter = (
  hex: string,
  partId: string,
  target?: THREE.Color
): THREE.Color => {
  const color = target ?? new THREE.Color();
  try {
    color.set(hex);
  } catch {
    color.set("#808080");
  }

  const [lightness, chromaA, chromaB] = linearToOklab(color.r, color.g, color.b);
  const hash = hash32(partId);
  const lightnessJitter = (unit(hash) * 2 - 1) * 0.02;
  const aJitter = (unit(Math.imul(hash, 2246822519) >>> 0) * 2 - 1) * 0.01;
  const bJitter = (unit(Math.imul(hash, 3266489917) >>> 0) * 2 - 1) * 0.01;
  const [red, green, blue] = oklabToLinear(
    clamp01(lightness + lightnessJitter),
    chromaA + aJitter,
    chromaB + bJitter
  );
  color.setRGB(clamp01(red), clamp01(green), clamp01(blue));
  return color;
};
