import {
  createWireSignalState,
  evaluateWireMode,
  getPartDefinition,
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

/**
 * Builds a single Rapier `ColliderDesc` for a part definition, handling
 * `box`, `sphere`, `cylinder`, and `convex_hull` (with cuboid fallback),
 * plus scale, quarter-turn rotation, translation, mass, friction, restitution,
 * sensor flag, and active events.
 */
export const createPartColliderDesc = (
  RAPIER: RapierModule,
  part: ColliderPartInput,
  options: PartColliderOptions = {}
): InstanceType<RapierModule["ColliderDesc"]> => {
  const def = getPartDefinition(part.kind);
  const assemblyScale = options.assemblyScale ?? 1;
  const [psx, psy, psz] = part.scale ?? [1, 1, 1];
  const hx = 0.5 * assemblyScale * psx;
  const hy = 0.5 * assemblyScale * psy;
  const hz = 0.5 * assemblyScale * psz;
  const halfY = part.kind === "plate" ? hy * 0.5 : hy;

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
      desc = RAPIER.ColliderDesc.cuboid(hx, halfY, hz);
    }
  } else {
    desc = RAPIER.ColliderDesc.cuboid(hx, halfY, hz);
  }

  if (options.translation) {
    desc.setTranslation(
      options.translation[0],
      options.translation[1],
      options.translation[2]
    );
  } else {
    const basePos = part.localPosition ?? part.position ?? [0, 0, 0];
    const offsetY = part.kind === "plate" ? -0.25 * assemblyScale * psy : 0;
    desc.setTranslation(
      basePos[0] * assemblyScale,
      basePos[1] * assemblyScale + offsetY,
      basePos[2] * assemblyScale
    );
  }

  if (!options.ignoreRotation) {
    const rot = quarterTurnToRapierRotation(part.rotation);
    if (rot) {
      desc.setRotation(rot);
    }
  }

  if (options.mass !== undefined) {
    desc.setMass(options.mass);
  } else {
    const volumeScale = psx * psy * psz;
    const configuredMass =
      typeof part.props?.mass === "number" && part.props.mass > 0
        ? part.props.mass
        : def.physics.mass;
    desc.setMass(Math.max(0.05, configuredMass * volumeScale));
  }

  desc.setFriction(options.friction ?? def.physics.friction);

  const configuredRestitution =
    options.restitution ??
    (typeof part.props?.restitution === "number"
      ? part.props.restitution
      : def.physics.restitution);
  desc.setRestitution(configuredRestitution);

  if (options.sensor !== undefined) {
    desc.setSensor(options.sensor);
  }

  if (options.activeEvents) {
    desc.setActiveEvents(
      RAPIER.ActiveEvents.COLLISION_EVENTS |
        RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS
    );
  }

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
