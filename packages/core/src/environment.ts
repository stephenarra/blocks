import { z } from "zod";
import type { Position } from "./schema";

export interface TrialUpdraftZone {
  center: Position;
  radius: number;
  height: number;
  lift: number;
}

export interface TrialEnvironment {
  /** Vertical gravity acceleration in m/s² (negative = downward, e.g. -9.8 Earth, -4.5 Moon, -16 Heavy) */
  gravity: number;
  /** 3D wind velocity vector in m/s (e.g. [9, 0, 0] = strong crosswind blowing +X) */
  wind: Position;
  /** Atmospheric air density multiplier (0.1 = Vacuum/Mars, 1.0 = Earth, 2.6 = Thick/Parachute) */
  airDensity: number;
  /** Arena surface friction (0.12 = Ice, 0.65 = Standard, 0.95 = High-Grip) */
  surfaceFriction: number;
  /** Optional water plane elevation Y (null/undefined = dry course) */
  waterLevel?: number | null;
  /** Optional water current velocity [vx, 0, vz] when waterLevel is active */
  waterCurrent?: Position;
  /** Optional vertical thermal updraft columns */
  updrafts?: readonly TrialUpdraftZone[];
}

/**
 * Formalized 3D EnvironmentField & localized EnvironmentZones.
 *
 * Designed to be zero-UI, serializable in SceneState v3 (optional field,
 * 100% backward-compatible), and directly sampled by both SimulationRuntime
 * and Daily Physics Gauntlet arenas.
 */

export const ENVIRONMENT_ZONE_KINDS = [
  "wind_tunnel",
  "updraft",
  "ice_patch",
  "water_plane",
  "low_gravity",
] as const;

export const EnvironmentZoneKindSchema = z.enum(ENVIRONMENT_ZONE_KINDS);
export type EnvironmentZoneKind = z.infer<typeof EnvironmentZoneKindSchema>;

const Vec3Schema = z.tuple([z.number(), z.number(), z.number()]);

export const EnvironmentZoneSchema = z.object({
  id: z.string().min(1),
  kind: EnvironmentZoneKindSchema,
  label: z.string().optional(),
  center: Vec3Schema,
  /** Half-extents [hx, hy, hz] in world grid units */
  halfExtents: z.tuple([
    z.number().positive(),
    z.number().positive(),
    z.number().positive(),
  ]),
  /** Directional velocity/force vector (used by wind_tunnel, updraft, water_plane current) */
  vector: Vec3Schema.optional(),
  /** Scalar intensity / multiplier (e.g. friction for ice_patch, gravityScale for low_gravity, lift for updraft) */
  intensity: z.number().optional(),
});

export type EnvironmentZone = z.infer<typeof EnvironmentZoneSchema>;

export const EnvironmentFieldSchema = z.object({
  /** Vertical gravity acceleration in m/s² (negative = downward, default -10.5) */
  gravity: z.number().default(-10.5),
  /** Global 3D wind velocity vector in m/s */
  wind: Vec3Schema.default([0, 0, 0]),
  /** Atmospheric air density multiplier (0.1 = Thin, 1.0 = Normal, 2.5 = Thick) */
  airDensity: z.number().positive().default(1.0),
  /** Default ground surface friction (0.08 = Ice, 0.65 = Standard, 0.95 = High Grip) */
  surfaceFriction: z.number().min(0).max(2).default(0.65),
  /** Optional global water surface Y elevation */
  waterLevel: z.number().nullable().optional(),
  /** Optional global water current velocity [vx, 0, vz] */
  waterCurrent: Vec3Schema.optional(),
  /** Localized volumetric force/surface zones */
  zones: z.array(EnvironmentZoneSchema).default([]),
});

export type EnvironmentField = z.infer<typeof EnvironmentFieldSchema>;

export const DEFAULT_ENVIRONMENT_FIELD: EnvironmentField = {
  gravity: -10.5,
  wind: [0, 0, 0],
  airDensity: 1.0,
  surfaceFriction: 0.65,
  waterLevel: null,
  zones: [],
};

export const createDefaultEnvironmentField = (
  overrides: Partial<EnvironmentField> = {}
): EnvironmentField => ({
  gravity: overrides.gravity ?? DEFAULT_ENVIRONMENT_FIELD.gravity,
  wind: overrides.wind ? [...overrides.wind] : [0, 0, 0],
  airDensity: overrides.airDensity ?? DEFAULT_ENVIRONMENT_FIELD.airDensity,
  surfaceFriction:
    overrides.surfaceFriction ?? DEFAULT_ENVIRONMENT_FIELD.surfaceFriction,
  ...(overrides.waterLevel !== undefined
    ? { waterLevel: overrides.waterLevel }
    : { waterLevel: null }),
  ...(overrides.waterCurrent ? { waterCurrent: [...overrides.waterCurrent] } : {}),
  zones: overrides.zones
    ? overrides.zones.map((z) => ({
        ...z,
        center: [...z.center],
        halfExtents: [...z.halfExtents],
        ...(z.vector ? { vector: [...z.vector] } : {}),
      }))
    : [],
});

export const isPointInEnvironmentZone = (
  point: readonly [number, number, number],
  zone: EnvironmentZone
): boolean =>
  Math.abs(point[0] - zone.center[0]) <= zone.halfExtents[0] &&
  Math.abs(point[1] - zone.center[1]) <= zone.halfExtents[1] &&
  Math.abs(point[2] - zone.center[2]) <= zone.halfExtents[2];

export interface SampledEnvironmentAtPoint {
  gravity: number;
  wind: Position;
  airDensity: number;
  surfaceFriction: number;
  inWater: boolean;
  waterLevel: number | null;
  waterCurrent: Position;
  updraftLift: number;
  activeZoneIds: string[];
  activeZoneKinds: EnvironmentZoneKind[];
}

/**
 * Evaluates the effective local physical forces & surface properties of an
 * `EnvironmentField` at a given 3D world position.
 */
export const sampleEnvironmentFieldAt = (
  field: EnvironmentField | null | undefined,
  point: readonly [number, number, number]
): SampledEnvironmentAtPoint => {
  const base = field ?? DEFAULT_ENVIRONMENT_FIELD;
  let gravity = base.gravity;
  let wx = base.wind[0];
  let wy = base.wind[1];
  let wz = base.wind[2];
  const airDensity = base.airDensity;
  let surfaceFriction = base.surfaceFriction;
  let waterLevel: number | null =
    typeof base.waterLevel === "number" ? base.waterLevel : null;
  let inWater = waterLevel !== null && point[1] < waterLevel + 0.6;
  let wcx = base.waterCurrent?.[0] ?? 0;
  let wcy = base.waterCurrent?.[1] ?? 0;
  let wcz = base.waterCurrent?.[2] ?? 0;
  let updraftLift = 0;

  const activeZoneIds: string[] = [];
  const activeZoneKinds: EnvironmentZoneKind[] = [];

  for (const zone of base.zones ?? []) {
    if (!isPointInEnvironmentZone(point, zone)) continue;
    activeZoneIds.push(zone.id);
    activeZoneKinds.push(zone.kind);

    switch (zone.kind) {
      case "wind_tunnel": {
        const mult = zone.intensity ?? 1;
        const v = zone.vector ?? [12, 0, 0];
        wx += v[0] * mult;
        wy += v[1] * mult;
        wz += v[2] * mult;
        break;
      }
      case "updraft": {
        const lift = zone.intensity ?? zone.vector?.[1] ?? 18;
        updraftLift += lift;
        wy += lift * 0.5;
        break;
      }
      case "ice_patch": {
        const iceFriction = zone.intensity ?? 0.08;
        surfaceFriction = Math.min(surfaceFriction, iceFriction);
        break;
      }
      case "water_plane": {
        const zoneSurfaceY = zone.center[1] + zone.halfExtents[1];
        if (waterLevel === null || zoneSurfaceY > waterLevel) {
          waterLevel = zoneSurfaceY;
        }
        inWater = true;
        if (zone.vector) {
          wcx += zone.vector[0];
          wcy += zone.vector[1];
          wcz += zone.vector[2];
        }
        break;
      }
      case "low_gravity": {
        const scale = Math.max(0.05, Math.min(1, zone.intensity ?? 0.35));
        gravity = gravity * scale;
        break;
      }
    }
  }

  return {
    gravity,
    wind: [wx, wy, wz],
    airDensity,
    surfaceFriction,
    inWater,
    waterLevel,
    waterCurrent: [wcx, wcy, wcz],
    updraftLift,
    activeZoneIds,
    activeZoneKinds,
  };
};

/**
 * Converts a legacy `TrialEnvironment` from `provingGround.ts` into a canonical `EnvironmentField`.
 */
export const trialEnvironmentToField = (
  env: TrialEnvironment
): EnvironmentField => {
  const zones: EnvironmentZone[] = [];

  if (env.updrafts) {
    env.updrafts.forEach((u, idx) => {
      zones.push({
        id: `updraft_${idx + 1}`,
        kind: "updraft",
        label: "Thermal Updraft",
        center: [u.center[0], u.center[1] + u.height * 0.5, u.center[2]],
        halfExtents: [u.radius, Math.max(0.5, u.height * 0.5), u.radius],
        vector: [0, u.lift, 0],
        intensity: u.lift,
      });
    });
  }

  return createDefaultEnvironmentField({
    gravity: env.gravity,
    wind: [...env.wind],
    airDensity: env.airDensity,
    surfaceFriction: env.surfaceFriction,
    waterLevel: env.waterLevel ?? null,
    ...(env.waterCurrent ? { waterCurrent: [...env.waterCurrent] } : {}),
    zones,
  });
};
