import * as THREE from "three";
import {
  createWireSignalState,
  evaluateWireMode,
  getPartDefinition,
  getPartSensorConfig,
  rotateVectorByQuarterTurn,
  sampleEnvironmentFieldAt,
  type Assembly,
  type DailyGauntletChallenge,
  type Part,
  type Position,
  type QuarterTurn,
  type Quaternion,
  type Wire,
  type WireSignalState,
} from "@blocks/core";
import { loadRapier, type RapierModule } from "./rapier";

export type GauntletOutcome =
  | "fighting"
  | "challenger_win"
  | "opponent_win"
  | "draw";

export interface GauntletBodyPose {
  position: Position;
  quaternion: Quaternion;
}

export interface GauntletSimSnapshot {
  elapsed: number;
  durationSec: number;
  status: GauntletOutcome;
  reason: string;
  challengerPose: GauntletBodyPose;
  opponentPose: GauntletBodyPose;
  boulderPose?: GauntletBodyPose | null;
  deckPose?: GauntletBodyPose | null;
  challengerSignals: string[];
  opponentSignals: string[];
  challengerActiveWires: string[];
  opponentActiveWires: string[];
  challengerScore: number;
  opponentScore: number;
}

export interface GauntletFighterInput {
  id: string;
  name: string;
  assembly: Assembly;
  wires: Record<string, Wire>;
}

export interface GauntletSimulation {
  readonly snapshot: GauntletSimSnapshot;
  step: (dt: number, timeScale?: number) => GauntletSimSnapshot;
  dispose: () => void;
}

interface FighterInternal {
  side: "challenger" | "opponent";
  body: import("@dimforge/rapier3d-compat").RigidBody;
  parts: Array<Part & { id: string }>;
  wires: Wire[];
  wireStates: Map<string, WireSignalState>;
  emittedSignals: Set<string>;
  incomingSignals: Set<string>;
  activeWires: Set<string>;
  clockTimers: Map<string, number>;
  cooldowns: Map<string, number>;
}

const tempQuat = new THREE.Quaternion();
const tempVec = new THREE.Vector3();
const tempEuler = new THREE.Euler();

const attachAssemblyColliders = (
  RAPIER: RapierModule,
  world: import("@dimforge/rapier3d-compat").World,
  rb: import("@dimforge/rapier3d-compat").RigidBody,
  parts: Array<Part & { id: string }>
) => {
  for (const part of parts) {
    const def = getPartDefinition(part.kind);
    const [sx, sy, sz] = part.scale ?? [1, 1, 1];
    const hx = 0.5 * sx;
    const hy = 0.5 * sy;
    const hz = 0.5 * sz;

    const desc =
      def.physics.collider === "sphere"
        ? RAPIER.ColliderDesc.ball(Math.max(hx, hy, hz))
        : def.physics.collider === "cylinder"
          ? RAPIER.ColliderDesc.cylinder(hy, Math.max(hx, hz))
          : RAPIER.ColliderDesc.cuboid(hx, hy, hz);

    desc.setTranslation(part.position[0], part.position[1], part.position[2]);
    if (part.rotation) {
      tempEuler.set(
        part.rotation[0] * (Math.PI / 2),
        part.rotation[1] * (Math.PI / 2),
        part.rotation[2] * (Math.PI / 2),
        "XYZ"
      );
      tempQuat.setFromEuler(tempEuler);
      desc.setRotation({
        x: tempQuat.x,
        y: tempQuat.y,
        z: tempQuat.z,
        w: tempQuat.w,
      });
    }
    const mass =
      typeof part.props?.mass === "number" && part.props.mass > 0
        ? part.props.mass
        : def.physics.mass;
    desc.setMass(Math.max(0.25, mass));
    desc.setFriction(part.kind === "wheel" ? 0.14 : def.physics.friction);
    desc.setRestitution(def.physics.restitution);
    world.createCollider(desc, rb);
  }
};

const readBodyPose = (
  rb: import("@dimforge/rapier3d-compat").RigidBody
): GauntletBodyPose => {
  const t = rb.translation();
  const r = rb.rotation();
  return {
    position: [t.x, t.y, t.z],
    quaternion: [r.x, r.y, r.z, r.w],
  };
};

/**
 * Boots a local Rapier WASM simultaneous 1v1 Gauntlet duel between two contraptions
 * inside a DailyGauntletChallenge arena with full Trigger -> Action wire evaluation
 * and EnvironmentField zone forces.
 */
export const createGauntletSimulation = async (
  challenge: DailyGauntletChallenge,
  challengerInput: GauntletFighterInput,
  opponentInput: GauntletFighterInput
): Promise<GauntletSimulation> => {
  const RAPIER = await loadRapier();
  const field = challenge.environmentField;
  const world = new RAPIER.World({ x: 0, y: field.gravity, z: 0 });

  // Build Arena Colliders
  let deckBody: import("@dimforge/rapier3d-compat").RigidBody | null = null;
  let boulderBody: import("@dimforge/rapier3d-compat").RigidBody | null = null;

  const [dhx, dhy, dhz] = challenge.arena.deckHalfExtents;

  if (challenge.arenaId === "sumo_ring") {
    const ringRadius = challenge.arena.ringRadius ?? 9;
    const floor = RAPIER.ColliderDesc.cylinder(0.5, ringRadius)
      .setTranslation(0, -0.5, 0)
      .setFriction(field.surfaceFriction)
      .setRestitution(0.15);
    world.createCollider(floor);
  } else if (challenge.arenaId === "tilting_deck") {
    // Dynamic seesaw deck centered at origin that tips around X under weight imbalance
    const deckDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, -0.4, 0)
      .setLinearDamping(8)
      .setAngularDamping(2.2);
    deckBody = world.createRigidBody(deckDesc);
    deckBody.setEnabledTranslations(false, false, false, true);
    deckBody.setEnabledRotations(true, false, true, true);
    const deckCol = RAPIER.ColliderDesc.cuboid(dhx, dhy, dhz)
      .setMass(42)
      .setFriction(field.surfaceFriction)
      .setRestitution(0.1);
    world.createCollider(deckCol, deckBody);
  } else {
    // boulder_shove: rectangular bridge + central heavy dynamic boulder
    const floor = RAPIER.ColliderDesc.cuboid(dhx, dhy, dhz)
      .setTranslation(0, -0.5, 0)
      .setFriction(field.surfaceFriction)
      .setRestitution(0.15);
    world.createCollider(floor);

    const bDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, 1.5, 0)
      .setLinearDamping(0.45)
      .setAngularDamping(0.35);
    boulderBody = world.createRigidBody(bDesc);
    const bCol = RAPIER.ColliderDesc.ball(1.35)
      .setMass(16)
      .setFriction(0.35)
      .setRestitution(0.3);
    world.createCollider(bCol, boulderBody);
  }

  // Spawn Challenger (Blue) at +Z facing -Z, Opponent (Red) at -Z facing +Z (rotated 180° Y)
  const spawnZ = challenge.arenaId === "boulder_shove" ? 6.2 : 4.8;

  const createFighter = (
    side: "challenger" | "opponent",
    input: GauntletFighterInput,
    startZ: number,
    rotY: number
  ): FighterInternal => {
    const q = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      rotY
    );
    const rbDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, 1.15, startZ)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinearDamping(0.25)
      .setAngularDamping(0.5);
    const body = world.createRigidBody(rbDesc);
    const parts = Object.entries(input.assembly.parts).map(([id, part]) => ({
      ...part,
      id,
    }));
    attachAssemblyColliders(RAPIER, world, body, parts);

    return {
      side,
      body,
      parts,
      wires: Object.values(input.wires ?? {}),
      wireStates: new Map(),
      emittedSignals: new Set(),
      incomingSignals: new Set(),
      activeWires: new Set(),
      clockTimers: new Map(),
      cooldowns: new Map(),
    };
  };

  const challenger = createFighter("challenger", challengerInput, spawnZ, 0);
  const opponent = createFighter("opponent", opponentInput, -spawnZ, Math.PI);

  let elapsed = 0;
  let status: GauntletOutcome = "fighting";
  let reason = "Clash in progress…";
  let disposed = false;

  const tickFighter = (
    fighter: FighterInternal,
    rival: FighterInternal,
    dt: number
  ) => {
    const rb = fighter.body;
    const pos = rb.translation();
    const rot = rb.rotation();
    const vel = rb.linvel();
    const rivalPos = rival.body.translation();
    const mass = Math.max(1, rb.mass());

    tempQuat.set(rot.x, rot.y, rot.z, rot.w);

    // 1. Evaluate Trigger/Sensor parts on this contraption
    fighter.emittedSignals.clear();
    for (const part of fighter.parts) {
      if (part.kind === "timer_pulse" || part.kind === "clock") {
        const freq =
          typeof part.props?.frequency === "number" && part.props.frequency > 0
            ? part.props.frequency
            : 0.6;
        const period = 1 / freq;
        const nextT = ((fighter.clockTimers.get(part.id) ?? 0) + dt) % period;
        fighter.clockTimers.set(part.id, nextT);
        if (nextT < period * 0.55) {
          fighter.emittedSignals.add(part.id);
        }
      } else if (
        part.kind === "proximity_eye" ||
        part.kind === "touch_bumper" ||
        part.kind === "pressure_plate"
      ) {
        const cfg = getPartSensorConfig(part);
        const dx = rivalPos.x - pos.x;
        const dy = rivalPos.y - pos.y;
        const dz = rivalPos.z - pos.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist <= cfg.range) {
          if (cfg.fov >= 355) {
            fighter.emittedSignals.add(part.id);
          } else {
            const localFwd = rotateVectorByQuarterTurn(
              [0, 0, -1],
              part.rotation as QuarterTurn
            );
            tempVec
              .set(localFwd[0], localFwd[1], localFwd[2])
              .applyQuaternion(tempQuat)
              .normalize();
            const dot =
              dist > 0.001
                ? (dx * tempVec.x + dy * tempVec.y + dz * tempVec.z) / dist
                : 1;
            const halfFovCos = Math.cos(((cfg.fov * 0.5) * Math.PI) / 180);
            if (dot >= halfFovCos) {
              fighter.emittedSignals.add(part.id);
            }
          }
        }
      } else if (part.kind === "tilt_sensor") {
        const cfg = getPartSensorConfig(part);
        tempVec.set(0, 1, 0).applyQuaternion(tempQuat).normalize();
        const tiltDeg =
          (Math.acos(Math.max(-1, Math.min(1, tempVec.y))) * 180) / Math.PI;
        if (tiltDeg >= cfg.tiltAngleDeg) {
          fighter.emittedSignals.add(part.id);
        }
      } else if (part.kind === "altitude_sensor") {
        const cfg = getPartSensorConfig(part);
        if (pos.y + part.position[1] >= cfg.altitudeY) {
          fighter.emittedSignals.add(part.id);
        }
      } else if (part.kind === "switch") {
        fighter.emittedSignals.add(part.id);
      }
    }

    // 2. Propagate Trigger -> Action wires with while_active / pulse / toggle / invert modes
    fighter.incomingSignals.clear();
    fighter.activeWires.clear();
    for (const wire of fighter.wires) {
      const rawHigh = fighter.emittedSignals.has(wire.fromPartId);
      let ws = fighter.wireStates.get(wire.id);
      if (!ws) {
        ws = createWireSignalState();
        fighter.wireStates.set(wire.id, ws);
      }
      const isHigh = evaluateWireMode(
        rawHigh,
        wire.condition?.mode,
        ws,
        dt,
        wire.condition?.pulseDurationSec ?? 1.0
      );
      if (isHigh) {
        fighter.activeWires.add(wire.id);
        fighter.incomingSignals.add(wire.toPartId);
      }
    }

    // 3. Execute Actuators & Drive parts
    // Compute world forward (-Z in local contraption space)
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(tempQuat).normalize();
    let wheelCount = 0;

    for (const part of fighter.parts) {
      const hasIncomingWire = fighter.wires.some((w) => w.toPartId === part.id);
      const isSignaled = fighter.incomingSignals.has(part.id);

      if (part.kind === "wheel") {
        wheelCount += 1;
      } else if (part.kind === "thruster") {
        const needsSignal =
          hasIncomingWire || part.props?.needsSignal === true;
        if (!needsSignal || isSignaled) {
          const force =
            typeof part.props?.thrustForce === "number"
              ? part.props.thrustForce
              : 32;
          const localDir = rotateVectorByQuarterTurn(
            [0, 0, -1],
            part.rotation as QuarterTurn
          );
          tempVec
            .set(localDir[0], localDir[1], localDir[2])
            .applyQuaternion(tempQuat)
            .normalize();
          rb.applyImpulse(
            {
              x: tempVec.x * force * dt,
              y: tempVec.y * force * dt,
              z: tempVec.z * force * dt,
            },
            true
          );
        }
      } else if (part.kind === "piston" || part.kind === "launcher") {
        const cd = Math.max(0, (fighter.cooldowns.get(part.id) ?? 0) - dt);
        fighter.cooldowns.set(part.id, cd);
        if (cd <= 0 && (!hasIncomingWire || isSignaled)) {
          const dx = rivalPos.x - pos.x;
          const dy = rivalPos.y - pos.y;
          const dz = rivalPos.z - pos.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist < 4.2) {
            const push =
              typeof part.props?.pushForce === "number"
                ? part.props.pushForce
                : 20;
            const len = Math.max(0.1, dist);
            rival.body.applyImpulse(
              {
                x: (dx / len) * push,
                y: part.kind === "launcher" ? push * 0.7 : push * 0.25,
                z: (dz / len) * push,
              },
              true
            );
            fighter.cooldowns.set(part.id, 0.7);
          }
        }
      } else if (part.kind === "turret") {
        const cd = Math.max(0, (fighter.cooldowns.get(part.id) ?? 0) - dt);
        fighter.cooldowns.set(part.id, cd);
        if (cd <= 0 && (!hasIncomingWire || isSignaled)) {
          const dx = rivalPos.x - pos.x;
          const dy = rivalPos.y - pos.y;
          const dz = rivalPos.z - pos.z;
          const dist = Math.hypot(dx, dy, dz);
          const range =
            typeof part.props?.pulseRadius === "number"
              ? part.props.pulseRadius
              : 10;
          if (dist <= range) {
            const pulse =
              typeof part.props?.pulseForce === "number"
                ? part.props.pulseForce
                : 15;
            const len = Math.max(0.1, dist);
            rival.body.applyImpulse(
              {
                x: (dx / len) * pulse,
                y: pulse * 0.28,
                z: (dz / len) * pulse,
              },
              true
            );
            fighter.cooldowns.set(part.id, 0.85);
          }
        }
      } else if (part.kind === "bumper") {
        const dx = rivalPos.x - pos.x;
        const dz = rivalPos.z - pos.z;
        const dist = Math.hypot(dx, dz);
        const cd = Math.max(0, (fighter.cooldowns.get(part.id) ?? 0) - dt);
        fighter.cooldowns.set(part.id, cd);
        if (cd <= 0 && dist < 2.2) {
          const len = Math.max(0.1, dist);
          rival.body.applyImpulse(
            { x: (dx / len) * 14, y: 3.5, z: (dz / len) * 14 },
            true
          );
          fighter.cooldowns.set(part.id, 0.45);
        }
      }
    }

    // Autonomous wheel drive forward toward rival/center
    if (wheelCount > 0 && pos.y > -0.2 && pos.y < 3.5) {
      const driveForce = Math.min(4, wheelCount) * 8.5 * mass * dt;
      rb.applyImpulse({ x: fwd.x * driveForce, y: 0, z: fwd.z * driveForce }, true);
    }

    // 4. Apply seeded EnvironmentField (wind_tunnel, updraft, ice_patch, water_plane, low_gravity)
    const sampled = sampleEnvironmentFieldAt(field, [pos.x, pos.y, pos.z]);
    if (Math.abs(sampled.gravity - field.gravity) > 0.25) {
      rb.applyImpulse(
        { x: 0, y: (sampled.gravity - field.gravity) * mass * dt, z: 0 },
        true
      );
    }
    if (sampled.updraftLift > 0) {
      rb.applyImpulse(
        { x: 0, y: sampled.updraftLift * mass * 0.35 * dt, z: 0 },
        true
      );
    }
    const [wx, wy, wz] = sampled.wind;
    if (wx !== 0 || wy !== 0 || wz !== 0) {
      const drag = 0.08 * sampled.airDensity * Math.max(1, fighter.parts.length * 0.3);
      rb.applyImpulse(
        {
          x: (wx - vel.x) * drag * dt,
          y: (wy - vel.y) * drag * dt,
          z: (wz - vel.z) * drag * dt,
        },
        true
      );
    }
    if (sampled.inWater && sampled.waterLevel !== null) {
      const depth = Math.min(2, Math.max(0, sampled.waterLevel + 0.6 - pos.y));
      rb.applyImpulse(
        {
          x: (sampled.waterCurrent[0] - vel.x) * 2.2 * dt,
          y: depth * Math.abs(field.gravity) * mass * 0.65 * dt - vel.y * 2.2 * dt,
          z: (sampled.waterCurrent[2] - vel.z) * 2.2 * dt,
        },
        true
      );
    }
  };

  const buildSnapshot = (): GauntletSimSnapshot => {
    const cPose = readBodyPose(challenger.body);
    const oPose = readBodyPose(opponent.body);
    const bPose = boulderBody ? readBodyPose(boulderBody) : null;
    const dPose = deckBody ? readBodyPose(deckBody) : null;

    let challengerScore = 0;
    let opponentScore = 0;
    if (challenge.arenaId === "boulder_shove" && bPose) {
      // Negative Z is opponent's endzone (Blue wants boulder at -Z)
      challengerScore = Math.max(0, Math.round(-bPose.position[2] * 10));
      opponentScore = Math.max(0, Math.round(bPose.position[2] * 10));
    } else {
      const cDist = Math.hypot(cPose.position[0], cPose.position[2]);
      const oDist = Math.hypot(oPose.position[0], oPose.position[2]);
      challengerScore = cPose.position[1] < -1.5 ? 0 : Math.max(0, Math.round((10 - cDist) * 10));
      opponentScore = oPose.position[1] < -1.5 ? 0 : Math.max(0, Math.round((10 - oDist) * 10));
    }

    return {
      elapsed,
      durationSec: challenge.durationSec,
      status,
      reason,
      challengerPose: cPose,
      opponentPose: oPose,
      boulderPose: bPose,
      deckPose: dPose,
      challengerSignals: Array.from(challenger.emittedSignals),
      opponentSignals: Array.from(opponent.emittedSignals),
      challengerActiveWires: Array.from(challenger.activeWires),
      opponentActiveWires: Array.from(opponent.activeWires),
      challengerScore,
      opponentScore,
    };
  };

  let latestSnapshot = buildSnapshot();

  return {
    get snapshot() {
      return latestSnapshot;
    },

    step: (dt: number, timeScale = 1.0): GauntletSimSnapshot => {
      if (disposed) return latestSnapshot;
      if (status !== "fighting") return latestSnapshot;

      const scaledDt = Math.min(0.05, Math.max(0.001, dt * timeScale));
      world.timestep = scaledDt;
      elapsed += scaledDt;

      tickFighter(challenger, opponent, scaledDt);
      tickFighter(opponent, challenger, scaledDt);

      // Gentle restoring torque on tilting deck so it rocks dramatically without flipping upside down
      if (deckBody) {
        const r = deckBody.rotation();
        deckBody.applyTorqueImpulse(
          { x: -r.x * 160 * scaledDt, y: 0, z: -r.z * 160 * scaledDt },
          true
        );
      }

      world.step();

      // Check win conditions
      const cPos = challenger.body.translation();
      const oPos = opponent.body.translation();
      const cOut = cPos.y < -2.2;
      const oOut = oPos.y < -2.2;

      if (challenge.arenaId === "boulder_shove" && boulderBody) {
        const bPos = boulderBody.translation();
        if (bPos.z < -9.5 || (bPos.y < -1.8 && bPos.z < 0)) {
          status = "challenger_win";
          reason = `${challengerInput.name} shoved the boulder into the rival's endzone!`;
        } else if (bPos.z > 9.5 || (bPos.y < -1.8 && bPos.z >= 0)) {
          status = "opponent_win";
          reason = `${opponentInput.name} shoved the boulder past your goal line!`;
        }
      }

      if (status === "fighting") {
        if (oOut && !cOut) {
          status = "challenger_win";
          reason = `${challengerInput.name} knocked ${opponentInput.name} off the arena!`;
        } else if (cOut && !oOut) {
          status = "opponent_win";
          reason = `${opponentInput.name} knocked ${challengerInput.name} off the arena!`;
        } else if (cOut && oOut) {
          status = "draw";
          reason = "Double ring-out! Both contraptions went over the edge.";
        } else if (elapsed >= challenge.durationSec) {
          const snap = buildSnapshot();
          if (snap.challengerScore > snap.opponentScore) {
            status = "challenger_win";
            reason = `Time! ${challengerInput.name} held the advantage (${snap.challengerScore}–${snap.opponentScore}).`;
          } else if (snap.opponentScore > snap.challengerScore) {
            status = "opponent_win";
            reason = `Time! ${opponentInput.name} held the advantage (${snap.opponentScore}–${snap.challengerScore}).`;
          } else {
            status = "draw";
            reason = "Time! Dead heat on the arena.";
          }
        }
      }

      latestSnapshot = buildSnapshot();
      return latestSnapshot;
    },

    dispose: () => {
      if (disposed) return;
      disposed = true;
      world.free();
    },
  };
};
