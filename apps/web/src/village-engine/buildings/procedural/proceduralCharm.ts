/**
 * Deterministic per-building "charm" — silhouette jitter, ambient age and detail
 * density. Drives procedural variation without an authoring editor.
 */

import type { BuildingKind } from "../../buildingRegistry";
import { mulberry32 } from "../../rng";
import type { StateBounds } from "../../stateParts";

export interface BuildingCharm {
  readonly seed: number;
  /** Multiplier on sketch wobble amplitude (~0.9–1.22). */
  readonly wobbleScale: number;
  readonly batterBoost: number;
  readonly bellyBoost: number;
  readonly roofSagBoost: number;
  /** Subtle whole-structure yaw (radians). */
  readonly yawSkew: number;
  readonly chimneyTilt: readonly [number, number, number];
  readonly plinthSink: number;
  /** Baseline weathering when sim wear is still low (0.14–0.42). */
  readonly ambientAge: number;
  readonly ambientOvergrowth: number;
  /** Extra moss chips, splinters and props (0–1). */
  readonly detailDensity: number;
}

function hashString(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function range(rng: () => number, min: number, max: number): number {
  return min + (max - min) * rng();
}

const KIND_CHARM_BIAS: Partial<
  Record<
    BuildingKind,
    { age: number; wobble: number; detail: number; overgrowth: number }
  >
> = {
  cottage: { age: 0.08, wobble: 1, detail: 0.55, overgrowth: 0.12 },
  workshop: { age: 0.12, wobble: 1.06, detail: 0.78, overgrowth: 0.06 },
  boathouse: { age: 0.18, wobble: 1.04, detail: 0.72, overgrowth: 0.1 },
  mill: { age: 0.1, wobble: 0.96, detail: 0.5, overgrowth: 0.08 },
  smokehouse: { age: 0.22, wobble: 1.02, detail: 0.65, overgrowth: 0.05 },
  kiln: { age: 0.15, wobble: 0.98, detail: 0.48, overgrowth: 0.04 },
  bakery: { age: 0.14, wobble: 1.02, detail: 0.68, overgrowth: 0.07 },
  inn: { age: 0.06, wobble: 1, detail: 0.62, overgrowth: 0.14 },
};

export function resolveBuildingCharm(
  buildingId: string,
  kind: BuildingKind,
  paletteIndex: number
): BuildingCharm {
  const bias = KIND_CHARM_BIAS[kind] ?? {
    age: 0.1,
    wobble: 1,
    detail: 0.5,
    overgrowth: 0.08,
  };
  const rng = mulberry32(
    (hashString(buildingId) ^ Math.imul(paletteIndex + 1, 0x9e3779b1)) >>> 0
  );
  const wobbleScale = bias.wobble * range(rng, 0.92, 1.18);
  return {
    seed: hashString(`${buildingId}:${kind}`),
    wobbleScale,
    batterBoost: range(rng, 0.008, 0.028) * wobbleScale,
    bellyBoost: range(rng, 0.006, 0.022),
    roofSagBoost: range(rng, 0.01, 0.04),
    yawSkew: range(rng, -0.045, 0.045),
    chimneyTilt: [
      range(rng, -0.04, 0.04),
      range(rng, -0.02, 0.02),
      range(rng, -0.065, 0.065),
    ],
    plinthSink: range(rng, -0.012, 0.018),
    ambientAge: Math.min(
      0.48,
      bias.age + range(rng, 0.06, 0.22) + paletteIndex * 0.012
    ),
    ambientOvergrowth: Math.min(
      0.38,
      bias.overgrowth + range(rng, 0.04, 0.16)
    ),
    detailDensity: Math.min(1, bias.detail + range(rng, -0.12, 0.22)),
  };
}

export function charmSketchOptions<T extends Record<string, unknown>>(
  charm: BuildingCharm,
  base: T = {} as T
): T & { batter?: number; belly?: number; amplitude?: number; seed?: number } {
  const amp = ((base.amplitude as number | undefined) ?? 0.006) * charm.wobbleScale;
  return {
    ...base,
    batter: ((base.batter as number | undefined) ?? 0.055) + charm.batterBoost,
    belly: ((base.belly as number | undefined) ?? 0.025) + charm.bellyBoost,
    amplitude: amp,
    seed: (base.seed as number | undefined) ?? charm.seed,
  };
}

/** Blends sim wear with procedural ambient age so villages never look factory-new. */
export function blendWearWithCharm(
  wear:
    | { age?: number; scorch?: number; overgrowth?: number }
    | undefined,
  charm: BuildingCharm
): { age: number; scorch: number; overgrowth: number } {
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return {
    age: clamp(Math.max(wear?.age ?? 0, charm.ambientAge)),
    scorch: clamp(wear?.scorch ?? 0),
    overgrowth: clamp(
      Math.max(wear?.overgrowth ?? 0, charm.ambientOvergrowth)
    ),
  };
}

export function defaultCharmBounds(kind: BuildingKind): StateBounds {
  switch (kind) {
    case "workshop":
      return { width: 1.02, depth: 0.88, groundHeight: 0.52, totalHeight: 1.02 };
    case "boathouse":
      return { width: 1.08, depth: 0.92, groundHeight: 0.5, totalHeight: 0.9 };
    case "mill":
      return { width: 0.78, depth: 0.78, groundHeight: 0.4, totalHeight: 1.62 };
    case "smokehouse":
      return { width: 1.02, depth: 0.84, groundHeight: 0.32, totalHeight: 1.28 };
    case "kiln":
      return { width: 0.58, depth: 0.58, groundHeight: 0.38, totalHeight: 1.35 };
    case "bakery":
      return { width: 0.82, depth: 0.72, groundHeight: 0.48, totalHeight: 1.22 };
    case "cottage":
    default:
      return { width: 0.74, depth: 0.68, groundHeight: 0.42, totalHeight: 0.88 };
  }
}