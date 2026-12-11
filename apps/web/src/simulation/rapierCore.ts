import {
  createWireSignalState,
  evaluateWireMode,
  getPartDefinition,
  resolveSolid,
  rotateVectorByQuarterTurn,
  type Part,
  type Position,
  type QuarterTurn,
  type Quaternion,
  type Wire,
  type WireSignalState,
} from "@blocks/core";
import * as THREE from "three";

import type { RapierModule } from "./rapier";
import type { InputSignalSummary } from "./types";

export interface RapierQuaternion {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface RapierBodyPose {
  position: Position;
  quaternion: Quaternion;
}

export interface PartColliderOptions {
  /** Uniform assembly scale multiplier (default: 1) */
  assemblyScale?: number;
  /** Explicit collider translation in rigid-body local space (overrides part.localPosition/position) */
  translation?: Position;
  /** Explicit collider mass (overrides part.props.mass and PartDefinition.physics.mass) */
  mass?: number;
  /** Explicit collider friction (overrides PartDefinition.physics.friction) */
  friction?: number;
  /** Explicit collider restitution (overrides part.props.restitution and PartDefinition.physics.restitution) */
  restitution?: number;
  /** Marks collider as a trigger sensor when true */
  sensor?: boolean;
  /** Enables collision and contact-force events when true */
  activeEvents?: boolean;
  /** Optional custom convex-hull vertices when part collider kind is "convex_hull" */
  convexHullPoints?: Float32Array;
  /** Skip applying part.rotation when true (e.g. unit-cube armor slopes) */
  ignoreRotation?: boolean;
}

export type ColliderPartInput = Pick<
  Part,
  "kind" | "scale" | "rotation" | "props"
> & {
  position?: Position;
  localPosition?: Position;
};

export interface WireSignalGraphInput {
  wires: readonly Wire[];
  emittedSignals: ReadonlySet<string>;
  wireStates: Map<string, WireSignalState>;
  dt: number;
  /** Output set cleared and populated with part IDs receiving at least one HIGH wire */
  incomingSignals: Set<string>;
  /** Output set cleared and populated with wire IDs currently HIGH */
  activeWires: Set<string>;
  /** Optional per-target-part wire stats map cleared and populated in place */
  incomingWireStats?: Map<string, InputSignalSummary>;
}

const tempEuler = new THREE.Euler();
const tempQuat = new THREE.Quaternion();
const tempAxis = new THREE.Vector3();

/**
 * Converts an axis-angle rotation into a Rapier quaternion.
 */
export const axisAngleToRapierRotation = (
  axis: Position,
  angleRad: number
): RapierQuaternion => {
  tempAxis.set(axis[0], axis[1], axis[2]);
  tempQuat.setFromAxisAngle(tempAxis, angleRad);
  return { x: tempQuat.x, y: tempQuat.y, z: tempQuat.z, w: tempQuat.w };
};

/**
 * Converts a discrete XYZ quarter-turn tuple `[rx, ry, rz]` into a Rapier quaternion.
 * Returns `null` when `rotation` is omitted.
 */
export const quarterTurnToRapierRotation = (
  rotation?: QuarterTurn
): RapierQuaternion | null => {
  if (!rotation) return null;
  tempEuler.set(
    rotation[0] * (Math.PI / 2),
    rotation[1] * (Math.PI / 2),
    rotation[2] * (Math.PI / 2),
    "XYZ"
  );
  tempQuat.setFromEuler(tempEuler);
  return { x: tempQuat.x, y: tempQuat.y, z: tempQuat.z, w: tempQuat.w };
};

/**
 * Creates a Rapier `World` initialized with the given 3D gravity vector.
 */
export const createWorldWithGravity = (
  RAPIER: RapierModule,
  gravity: Position
): InstanceType<RapierModule["World"]> =>
  new RAPIER.World({ x: gravity[0], y: gravity[1], z: gravity[2] });

/**
 * Reads a Rapier rigid body's world position and quaternion as plain tuples.
 */
export const readRigidBodyPose = (
  body: InstanceType<RapierModule["RigidBody"]>
): RapierBodyPose => {
  const t = body.translation();
  const r = body.rotation();
  return {
    position: [t.x, t.y, t.z],
    quaternion: [r.x, r.y, r.z, r.w],
  };
};

/** Doorway of `createArchGeometry`: semicircle radius 0.32 on the bottom face. */
const ARCH_DOOR_RADIUS = 0.32;
const ARCH_HALF = 0.5;

export interface ArchColliderPiece {
  halfExtents: [number, number, number];
  /** Center of the cuboid in the part's unrotated local frame. */
  localOffset: [number, number, number];
}

/**
 * Left pillar, right pillar, and top lintel around the arch doorway.
 * Local offsets are scaled by `scale` and stay unrotated.
 */
export const getArchColliderPieces = (
  scale: readonly [number, number, number] = [1, 1, 1]
): ArchColliderPiece[] => {
  const [sx, sy, sz] = scale;
  const doorTop = -ARCH_HALF + ARCH_DOOR_RADIUS;
  const pillarHalfX = ((ARCH_HALF - ARCH_DOOR_RADIUS) / 2) * sx;
  const pillarCenterX = ((ARCH_HALF + ARCH_DOOR_RADIUS) / 2) * sx;
  const halfY = ARCH_HALF * sy;
  const halfZ = ARCH_HALF * sz;
  const lintelHalfY = ((ARCH_HALF - doorTop) / 2) * sy;
  const lintelCenterY = ((ARCH_HALF + doorTop) / 2) * sy;
  return [
    {
      halfExtents: [pillarHalfX, halfY, halfZ],
      localOffset: [-pillarCenterX, 0, 0],
    },
    {
      halfExtents: [pillarHalfX, halfY, halfZ],
      localOffset: [pillarCenterX, 0, 0],
    },
    {
      halfExtents: [ARCH_DOOR_RADIUS * sx, lintelHalfY, halfZ],
      localOffset: [0, lintelCenterY, 0],
    },
  ];
};

const localSolidSize = (
  part: ColliderPartInput,
  isLegacyPlate: boolean
): [number, number, number] =>
  isLegacyPlate
    ? [1, 0.5, 1]
    : [part.scale?.[0] ?? 1, part.scale?.[1] ?? 1, part.scale?.[2] ?? 1];

const partMass = (part: ColliderPartInput, explicitMass?: number): number => {
  if (explicitMass !== undefined) return explicitMass;
  const def = getPartDefinition(part.kind);
  const [sx, sy, sz] = part.scale ?? [1, 1, 1];
  const configuredMass =
    typeof part.props?.mass === "number" && part.props.mass > 0
      ? part.props.mass
      : def.physics.mass;
  return Math.max(0.05, configuredMass * sx * sy * sz);
};

const applyColliderSettings = (
  desc: InstanceType<RapierModule["ColliderDesc"]>,
  RAPIER: RapierModule,
  part: ColliderPartInput,
  options: PartColliderOptions,
  mass: number
) => {
  const def = getPartDefinition(part.kind);
  desc.setMass(mass);
  desc.setFriction(options.friction ?? def.physics.friction);
  const configuredRestitution =
    options.restitution ??
    (typeof part.props?.restitution === "number"
      ? part.props.restitution
      : def.physics.restitution);
  desc.setRestitution(configuredRestitution);
  if (options.sensor !== undefined) desc.setSensor(options.sensor);
  if (options.activeEvents) {
    desc.setActiveEvents(
      RAPIER.ActiveEvents.COLLISION_EVENTS |
        RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS
    );
  }
};

const solidCenter = (
  part: ColliderPartInput,
  options: PartColliderOptions,
  assemblyScale: number
): [number, number, number] => {
  if (options.translation) {
    return [options.translation[0], options.translation[1], options.translation[2]];
  }
  const anchor = part.localPosition ?? part.position ?? [0, 0, 0];
  const solid = resolveSolid({
    position: [anchor[0], anchor[1], anchor[2]],
    kind: part.kind,
    scale: part.scale,
    rotation: options.ignoreRotation ? [0, 0, 0] : part.rotation,
  });
  return [
    solid.center[0] * assemblyScale,
    solid.center[1] * assemblyScale,
    solid.center[2] * assemblyScale,
  ];
};

const createArchColliderDescs = (
  RAPIER: RapierModule,
  part: ColliderPartInput,
  options: PartColliderOptions
): Array<InstanceType<RapierModule["ColliderDesc"]>> => {
  const assemblyScale = options.assemblyScale ?? 1;
  const pieces = getArchColliderPieces(part.scale ?? [1, 1, 1]);
  const center = solidCenter(part, options, assemblyScale);
  const rotation = options.ignoreRotation ? undefined : part.rotation;
  const rot = rotation ? quarterTurnToRapierRotation(rotation) : null;
  const volumes = pieces.map((piece) => {
    const [hx, hy, hz] = piece.halfExtents;
    return Math.max(hx * hy * hz, 1e-8);
  });
  const volumeSum = volumes.reduce((sum, volume) => sum + volume, 0);
  const totalMass = partMass(part, options.mass);

  return pieces.map((piece, index) => {
    const worldOffset = rotateVectorByQuarterTurn(
      [
        piece.localOffset[0] * assemblyScale,
        piece.localOffset[1] * assemblyScale,
        piece.localOffset[2] * assemblyScale,
      ],
      rotation
    );
    const desc = RAPIER.ColliderDesc.cuboid(
      piece.halfExtents[0] * assemblyScale,
      piece.halfExtents[1] * assemblyScale,
      piece.halfExtents[2] * assemblyScale
    );
    desc.setTranslation(
      center[0] + worldOffset[0],
      center[1] + worldOffset[1],
      center[2] + worldOffset[2]
    );
    if (rot) desc.setRotation(rot);
    applyColliderSettings(
      desc,
      RAPIER,
      part,
      options,
      totalMass * ((volumes[index] ?? 0) / volumeSum)
    );
    return desc;
  });
};

/**
 * Builds Rapier collider descriptors for a part. Arches return a 3-cuboid
 * compound (pillars + lintel) so the doorway stays open. Other parts return
 * one descriptor. Legacy plates use `resolveSolid` (half height, shifted
 * center) instead of a second shrink.
 */
export const createPartColliderDescs = (
  RAPIER: RapierModule,
  part: ColliderPartInput,
  options: PartColliderOptions = {}
): Array<InstanceType<RapierModule["ColliderDesc"]>> => {
  if (part.kind === "arch") return createArchColliderDescs(RAPIER, part, options);
  return [createPartColliderDesc(RAPIER, part, options)];
};

/**
 * Builds a single Rapier `ColliderDesc` for a part definition, handling
 * `box`, `sphere`, `cylinder`, and `convex_hull` (with cuboid fallback),
 * plus scale, quarter-turn rotation, translation, mass, friction, restitution,
 * sensor flag, and active events. Size and center come from `resolveSolid`.
 */
export const createPartColliderDesc = (
  RAPIER: RapierModule,
  part: ColliderPartInput,
  options: PartColliderOptions = {}
): InstanceType<RapierModule["ColliderDesc"]> => {
  const def = getPartDefinition(part.kind);
  const assemblyScale = options.assemblyScale ?? 1;
  const anchor = part.localPosition ?? part.position ?? [0, 0, 0];
  const solid = resolveSolid({
    position: [anchor[0], anchor[1], anchor[2]],
    kind: part.kind,
    scale: part.scale,
    rotation: part.rotation,
  });
  const size = localSolidSize(part, solid.isLegacyPlate);
  const hx = 0.5 * assemblyScale * size[0];
  const hy = 0.5 * assemblyScale * size[1];
  const hz = 0.5 * assemblyScale * size[2];

  let desc: InstanceType<RapierModule["ColliderDesc"]> | null = null;
  if (def.physics.collider === "sphere") {
    desc = RAPIER.ColliderDesc.ball(Math.max(hx, hy, hz));
  } else if (def.physics.collider === "cylinder") {
    desc = RAPIER.ColliderDesc.cylinder(hy, Math.max(hx, hz));
  } else if (def.physics.collider === "convex_hull") {
    if (options.convexHullPoints && options.convexHullPoints.length >= 12) {
      desc = RAPIER.ColliderDesc.convexHull(options.convexHullPoints);
    }
    if (!desc) {
      desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz);
    }
  } else {
    desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz);
  }

  const center = solidCenter(part, options, assemblyScale);
  desc.setTranslation(center[0], center[1], center[2]);

  if (!options.ignoreRotation) {
    const rot = quarterTurnToRapierRotation(part.rotation);
    if (rot) desc.setRotation(rot);
  }

  applyColliderSettings(desc, RAPIER, part, options, partMass(part, options.mass));
  return desc;
};

/**
 * Evaluates a wire signal graph for a single simulation step, supporting
 * `while_active`, `pulse`, `toggle`, and `invert` wire modes.
 */
export const stepWireSignalGraph = ({
  wires,
  emittedSignals,
  wireStates,
  dt,
  incomingSignals,
  activeWires,
  incomingWireStats,
}: WireSignalGraphInput): void => {
  incomingSignals.clear();
  activeWires.clear();
  incomingWireStats?.clear();

  for (const wire of wires) {
    const rawHigh = emittedSignals.has(wire.fromPartId);
    let wireState = wireStates.get(wire.id);
    if (!wireState) {
      wireState = createWireSignalState();
      wireStates.set(wire.id, wireState);
    }
    const isHigh = evaluateWireMode(
      rawHigh,
      wire.condition?.mode,
      wireState,
      dt,
      wire.condition?.pulseDurationSec ?? 1.0
    );

    if (incomingWireStats) {
      let stat = incomingWireStats.get(wire.toPartId);
      if (!stat) {
        stat = { total: 0, active: 0, byPort: {} };
        incomingWireStats.set(wire.toPartId, stat);
      }
      stat.total += 1;
      const portKey = wire.toPort ?? "default";
      if (isHigh) {
        stat.active += 1;
        stat.byPort[portKey] = true;
      } else if (stat.byPort[portKey] === undefined) {
        stat.byPort[portKey] = false;
      }
    }

    if (isHigh) {
      activeWires.add(wire.id);
      incomingSignals.add(wire.toPartId);
    }
  }
};
