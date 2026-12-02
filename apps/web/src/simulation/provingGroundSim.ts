import {
  analyzeContraption,
  getProvingTrial,
  getThrusterForceDirection,
  LITE_PART_SPECS,
  THRUSTER_BASE_FORCE,
  THRUSTER_BOOST_FORCE,
  type LitePartKind,
  type Part,
  type PartDetachedEvent,
  type Position,
  type ProvingTrialId,
  type Quaternion,
  type TrialEnvironment,
  type TrialFailureTelemetry,
} from "@blocks/core";
import * as THREE from "three";

import { loadRapier, type RapierModule } from "./rapier";

export interface ProvingBodyPose {
  position: Position;
  quaternion: Quaternion;
}

export interface PilotControls {
  boost: boolean;
  /** -1 = left, +1 = right */
  steer: number;
  /** -1 = nose down / backward, +1 = nose up / forward */
  pitch: number;
}

export interface WindmillPose {
  position: Position;
  angle: number;
  length: number;
}

export interface ProvingSimSnapshot {
  trialId: ProvingTrialId;
  elapsed: number;
  durationSec: number;
  status: "running" | "won" | "failed";
  outcomeReason: string | null;
  contraption: ProvingBodyPose;
  rival: ProvingBodyPose | null;
  boulder: ProvingBodyPose | null;
  wreckingBall: {
    pivot: Position;
    position: Position;
    radius: number;
  } | null;
  windmills: readonly WindmillPose[];
  clearedHoopIds: readonly string[];
  thrustersFiring: boolean;
  firingThrusterIds: readonly string[];
  detachments: readonly PartDetachedEvent[];
  debris: Array<ProvingBodyPose & { id: string }>;
  landing: { elapsed: number; position: Position; impactG: number } | null;
  speed: number;
  coreY: number;
  peakImpactG: number;
  settleProgress: number;
  telemetry?: TrialFailureTelemetry;
}

export interface ProvingSimPart {
  id: string;
  part: Part;
  localOffset: Position;
}

interface InternalThruster {
  id: string;
  localOffset: THREE.Vector3;
  localForceDir: THREE.Vector3;
}

const tempVec = new THREE.Vector3();
const tempVec2 = new THREE.Vector3();
const tempQuat = new THREE.Quaternion();
const tempEuler = new THREE.Euler();

const FIXED_DT = 1 / 60;
const BREAK_IMPULSE_PER_KG = 6;
const MIN_CRASH_DELTA_SPEED = 6.5;
const BUMPER_BREAK_IMPULSE_PER_KG = 12;

export class ProvingGroundSimulation {
  private RAPIER: RapierModule;
  private world: InstanceType<RapierModule["World"]>;
  private trialId: ProvingTrialId;
  private environment: TrialEnvironment;
  private durationSec: number;
  private contraptionBody: InstanceType<RapierModule["RigidBody"]>;
  private rivalBody: InstanceType<RapierModule["RigidBody"]> | null = null;
  private boulderBody: InstanceType<RapierModule["RigidBody"]> | null = null;
  private wreckingBody: InstanceType<RapierModule["RigidBody"]> | null = null;
  private windmillEntries: Array<{
    body: InstanceType<RapierModule["RigidBody"]>;
    position: Position;
    speed: number;
    phase: number;
    length: number;
  }> = [];
  private clearedHoops = new Set<string>();

  private coreLocalOffset: THREE.Vector3;
  private wheelOffsets: THREE.Vector3[] = [];
  private wingOffsets: THREE.Vector3[] = [];
  private floatOffsets: THREE.Vector3[] = [];
  private thrusters: InternalThruster[] = [];
  private bumperCount = 0;
  private totalMass = 1;
  private areaX = 1;
  private areaY = 1;
  private areaZ = 1;

  private elapsed = 0;
  private accumulator = 0;
  private status: "running" | "won" | "failed" = "running";
  private outcomeReason: string | null = null;
  private prevCoreVy = 0;
  private peakImpactG = 0;
  private settleTime = 0;
  private canyonLandTime = 0;
  private firingThrusterIds: string[] = [];
  private landing: ProvingSimSnapshot["landing"] = null;
  private breakEvents?: InstanceType<RapierModule["EventQueue"]>;
  private mounts = new Map<number, string>();
  private detachments: PartDetachedEvent[] = [];
  private debris = new Map<string, InstanceType<RapierModule["RigidBody"]>>();
  private spawnPosition: Position = [0, 0, 0];
  private initialPartKinds = new Map<string, string>();
  private firstDetachedPartId: string | null = null;
  private firstDetachedPartKind: string | null = null;
  private peakPitchTorque = 0;
  private dominantPitchDir: -1 | 0 | 1 = 0;
  private peakRollTorque = 0;
  private dominantRollDir: -1 | 0 | 1 = 0;
  private comThrustMisalignmentY = 0;
  private comThrustMisalignmentX = 0;
  private peakWindDrag = 0;
  private maxForwardDistance = 0;
  private maxLateralDrift = 0;
  private disposed = false;

  public readonly simParts: ProvingSimPart[];

  private constructor(
    RAPIER: RapierModule,
    trialId: ProvingTrialId,
    parts: Record<string, Part>,
    environmentOverride?: Partial<TrialEnvironment>
  ) {
    this.RAPIER = RAPIER;
    this.trialId = trialId;
    const trial = getProvingTrial(trialId);
    this.durationSec = trial.durationSec;
    this.environment = {
      ...trial.environment,
      ...environmentOverride,
    };

    const diag = analyzeContraption(parts, this.environment);
    this.areaX = diag.areaX;
    this.areaY = diag.areaY;
    this.areaZ = diag.areaZ;

    this.world = new RAPIER.World({
      x: 0,
      y: this.environment.gravity,
      z: 0,
    });

    if (trialId === "canyon_jump") this.breakEvents = new RAPIER.EventQueue(true);

    // Build trial arena static & dynamic obstacles
    this.buildArena(trialId);

    // Normalize contraption vertical bounds so bottom sits at local y = 0.5
    const entries = Object.entries(parts);
    let minY = Infinity;
    for (const [, p] of entries) {
      if (p.position[1] < minY) minY = p.position[1];
    }
    if (!Number.isFinite(minY)) minY = 0;

    this.simParts = entries.map(([id, part]) => ({
      id,
      part,
      localOffset: [
        part.position[0],
        part.position[1] - minY + 0.5,
        part.position[2],
      ],
    }));

    // Create single compound dynamic rigid body for the player's contraption
    const [sx, sy, sz] = trial.spawnPosition;
    this.spawnPosition = [sx, sy, sz];
    for (const [id, part] of entries) {
      this.initialPartKinds.set(id, part.kind);
    }
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(sx, sy, sz)
      .setLinearDamping(0.08)
      .setAngularDamping(0.32)
      .setCcdEnabled(true);
    this.contraptionBody = this.world.createRigidBody(bodyDesc);

    let coreOffset = new THREE.Vector3(0, 0.5, 0);
    let massSum = 0;

    for (const sp of this.simParts) {
      const kind = sp.part.kind as LitePartKind;
      const spec = LITE_PART_SPECS[kind] ?? LITE_PART_SPECS.cube;
      massSum += spec.mass;

      const [lx, ly, lz] = sp.localOffset;
      let colDesc: InstanceType<RapierModule["ColliderDesc"]>;

      if (kind === "wheel") {
        colDesc = RAPIER.ColliderDesc.ball(0.48);
        this.wheelOffsets.push(new THREE.Vector3(lx, ly, lz));
      } else if (kind === "bumper") {
        colDesc = RAPIER.ColliderDesc.ball(0.52);
        this.bumperCount++;
      } else if (kind === "wing") {
        colDesc = RAPIER.ColliderDesc.cuboid(0.5, 0.16, 0.5);
        this.wingOffsets.push(new THREE.Vector3(lx, ly, lz));
      } else if (kind === "pontoon") {
        colDesc = RAPIER.ColliderDesc.cuboid(0.42, 0.42, 0.52);
        this.floatOffsets.push(new THREE.Vector3(lx, ly, lz));
      } else {
        colDesc = RAPIER.ColliderDesc.cuboid(0.49, 0.49, 0.49);
      }

      // Armor is still a unit cube collider, so its slope rotation would only
      // shuffle identical contact points and throw tuned courses off line.
      if (sp.part.rotation && kind !== "wedge") {
        tempEuler.set(
          sp.part.rotation[0] * (Math.PI / 2),
          sp.part.rotation[1] * (Math.PI / 2),
          sp.part.rotation[2] * (Math.PI / 2),
          "XYZ"
        );
        tempQuat.setFromEuler(tempEuler);
        colDesc.setRotation({
          x: tempQuat.x,
          y: tempQuat.y,
          z: tempQuat.z,
          w: tempQuat.w,
        });
      }

      colDesc
        .setTranslation(lx, ly, lz)
        .setMass(spec.mass)
        .setFriction(spec.friction)
        .setRestitution(spec.restitution);

      if (this.breakEvents && kind !== "cockpit") {
        const breakSpeed = kind === "bumper" ? BUMPER_BREAK_IMPULSE_PER_KG : BREAK_IMPULSE_PER_KG;
        colDesc.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
          .setContactForceEventThreshold(spec.mass * breakSpeed / FIXED_DT);
      }
      const collider = this.world.createCollider(colDesc, this.contraptionBody);
      if (this.breakEvents && kind !== "cockpit") this.mounts.set(collider.handle, sp.id);

      if (kind === "cockpit") {
        coreOffset = new THREE.Vector3(lx, ly, lz);
      }
      if (kind === "thruster" || sp.part.kind === "booster_xl") {
        const dir = getThrusterForceDirection(sp.part.rotation);
        this.thrusters.push({
          id: sp.id,
          localOffset: new THREE.Vector3(lx, ly, lz),
          localForceDir: new THREE.Vector3(dir[0], dir[1], dir[2]).normalize(),
        });
      }
    }

    this.coreLocalOffset = coreOffset;
    this.totalMass = Math.max(1, massSum);

    // Compute static CoM vs. thruster line misalignment for Physics Coach telemetry
    if (this.thrusters.length > 0) {
      const avgThrusterY =
        this.thrusters.reduce((acc, th) => acc + th.localOffset.y, 0) /
        this.thrusters.length;
      const avgThrusterX =
        this.thrusters.reduce((acc, th) => acc + th.localOffset.x, 0) /
        this.thrusters.length;
      const comY = diag.centerOfMass[1] - minY + 0.5;
      const comX = diag.centerOfMass[0];
      this.comThrustMisalignmentY = Number((avgThrusterY - comY).toFixed(3));
      this.comThrustMisalignmentX = Number((avgThrusterX - comX).toFixed(3));
    }
  }

  static async create(
    trialId: ProvingTrialId,
    parts: Record<string, Part>,
    environmentOverride?: Partial<TrialEnvironment>
  ): Promise<ProvingGroundSimulation> {
    const RAPIER = await loadRapier();
    return new ProvingGroundSimulation(
      RAPIER,
      trialId,
      parts,
      environmentOverride
    );
  }

  private addStaticBox(
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    rotX = 0,
    friction = this.environment.surfaceFriction,
    restitution = 0.15
  ) {
    const body = this.world.createRigidBody(
      this.RAPIER.RigidBodyDesc.fixed().setTranslation(cx, cy, cz)
    );
    const col = this.RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setFriction(friction)
      .setRestitution(restitution);
    if (rotX !== 0) {
      tempQuat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), rotX);
      col.setRotation({
        x: tempQuat.x,
        y: tempQuat.y,
        z: tempQuat.z,
        w: tempQuat.w,
      });
    }
    this.world.createCollider(col, body);
  }

  private buildArena(trialId: ProvingTrialId) {
    const f = this.environment.surfaceFriction;
    switch (trialId) {
      case "battle_bots": {
        // Raised 18x18 BattleBots Sumo Ring with 4 bouncy corner bollards
        this.addStaticBox(0, -1, 0, 9.0, 1.0, 9.0, 0, f, 0.14);
        const corners: Position[] = [
          [-7.6, 0.7, -7.6],
          [7.6, 0.7, -7.6],
          [-7.6, 0.7, 7.6],
          [7.6, 0.7, 7.6],
        ];
        for (const [cx, cy, cz] of corners) {
          this.addStaticBox(cx, cy, cz, 0.75, 0.7, 0.75, 0, 0.2, 0.9);
        }

        // Spawn AI Rival BattleBot at [0, 0.8, -6.0] facing +Z (toward the player!)
        const rDesc = this.RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(0, 0.85, -6.0)
          .setLinearDamping(0.25)
          .setAngularDamping(0.65)
          .setCcdEnabled(true);
        this.rivalBody = this.world.createRigidBody(rDesc);
        // Compound chassis + front plow + wide wheelbase
        this.world.createCollider(
          this.RAPIER.ColliderDesc.cuboid(1.35, 0.65, 1.85)
            .setTranslation(0, 0.8, 0)
            .setMass(13.5)
            .setFriction(Math.max(0.25, f * 0.75))
            .setRestitution(0.45),
          this.rivalBody
        );
        // Front ramming wedge bumper facing +Z
        this.world.createCollider(
          this.RAPIER.ColliderDesc.cuboid(1.45, 0.35, 0.55)
            .setTranslation(0, 0.45, 2.0)
            .setMass(3.2)
            .setFriction(0.22)
            .setRestitution(0.65),
          this.rivalBody
        );
        break;
      }

      case "sky_hoops": {
        // High cliff takeoff runway at y = 8 + distant landing mesa
        this.addStaticBox(0, 7.0, 10.5, 4.5, 1, 6.5, 0, f, 0.1);
        this.addStaticBox(0, 7.4, 2.5, 4.5, 0.7, 2.4, 0.16, f * 0.85, 0.1);
        this.addStaticBox(-2.0, 4.5, -45, 7.5, 1, 7.5, 0, f, 0.15);
        break;
      }

      case "harbor_crossing": {
        // Start dock at z = 12, sloped launch apron into water (y = 0), rock hazards, and sloped island ramp at z = -18
        this.addStaticBox(0, 0.2, 12.5, 5.0, 1.0, 4.5, 0, f, 0.12);
        this.addStaticBox(0, -0.45, 6.6, 5.0, 0.6, 2.6, -0.24, f, 0.12);
        // Seafloor so sinking builds hit bottom clearly
        this.addStaticBox(0, -4.5, -5, 24, 0.6, 26, 0, 0.7, 0.1);
        // Two rocky harbor pillars to steer around
        this.addStaticBox(-3.5, 0.5, -2.5, 1.5, 2.5, 1.5, 0, 0.5, 0.3);
        this.addStaticBox(4.2, 0.5, -9.0, 1.6, 2.5, 1.6, 0, 0.5, 0.3);
        // Gentler sloped beach ramp leading up onto the green target island
        this.addStaticBox(0, -0.35, -15.0, 7.5, 0.6, 3.8, 0.18, f * 0.65, 0.12);
        this.addStaticBox(0, 0.45, -22.0, 8.0, 1.0, 5.0, 0, f, 0.12);
        break;
      }

      case "windmill_gauntlet": {
        // Elevated track with two staggered kinematic spinning windmill sweepers & navigable lanes
        this.addStaticBox(0, -1, 13.5, 6.2, 1, 4.5, 0, f, 0.1);
        this.addStaticBox(0, -1, 0.0, 6.2, 1, 9.5, 0, f, 0.1);
        this.addStaticBox(0, -1, -15.5, 6.5, 1, 6.5, 0, f, 0.1);
        // Two staggered spinning windmill blade bars sweeping across the track
        const defs: Array<{ pos: Position; speed: number; phase: number; length: number }> = [
          { pos: [-2.2, 1.4, 4.5], speed: 1.15, phase: 0, length: 5.8 },
          { pos: [2.2, 1.4, -5.5], speed: -1.3, phase: 1.1, length: 5.8 },
        ];
        for (const d of defs) {
          const wb = this.world.createRigidBody(
            this.RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
              d.pos[0],
              d.pos[1],
              d.pos[2]
            )
          );
          this.world.createCollider(
            this.RAPIER.ColliderDesc.cuboid(d.length * 0.5, 0.55, 0.45)
              .setFriction(0.25)
              .setRestitution(0.32),
            wb
          );
          this.windmillEntries.push({
            body: wb,
            position: d.pos,
            speed: d.speed,
            phase: d.phase,
            length: d.length,
          });
        }
        break;
      }

      case "orbital_pad": {
        // Start launch pad at [0, 0, 8] + elevated floating landing pad at [6, 9, -20]
        this.addStaticBox(0, -1, 8, 4.5, 1, 4.5, 0, f, 0.15);
        this.addStaticBox(6, 8.0, -20, 5.5, 1, 5.5, 0, f, 0.18);
        break;
      }

      case "canyon_jump": {
        this.addStaticBox(0, -1, 6.5, 4.5, 1, 5.5, 0, f, 0.1);
        this.addStaticBox(-4.6, 0.35, 6.5, 0.25, 0.35, 5.5, 0, 0.2, 0.3);
        this.addStaticBox(4.6, 0.35, 6.5, 0.25, 0.35, 5.5, 0, 0.2, 0.3);
        this.addStaticBox(0, 0.15, -1.6, 4.5, 0.85, 3.2, 0.34, f * 0.85, 0.1);
        this.addStaticBox(0, -1, -19, 6.0, 1, 7.0, 0, f, 0.12);
        break;
      }

      case "wrecking_ball": {
        this.addStaticBox(0, -1, 0, 3.75, 1, 3.75, 0, f, 0.12);
        // Dynamic steel pendulum ball (finite mass so heavy armored builds can physically resist it!)
        const wbDesc = this.RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(-6.2, 2.2, 0)
          .setGravityScale(0)
          .setLinearDamping(0.35)
          .setAngularDamping(0.5)
          .setCcdEnabled(true);
        this.wreckingBody = this.world.createRigidBody(wbDesc);
        this.world.createCollider(
          this.RAPIER.ColliderDesc.ball(1.45)
            .setMass(16.0)
            .setFriction(0.35)
            .setRestitution(0.45),
          this.wreckingBody
        );
        break;
      }

      case "egg_drop": {
        this.addStaticBox(0, -1, 0, 7, 1, 7, 0, f, 0.2);
        this.addStaticBox(-1.8, 0.15, 0, 0.45, 0.15, 6.5, 0, f, 0.25);
        this.addStaticBox(1.8, 0.15, 0, 0.45, 0.15, 6.5, 0, f, 0.25);
        break;
      }

      case "boulder_push": {
        this.addStaticBox(0, -1, 0.5, 5.5, 1, 8.0, 0, f, 0.12);
        const bDesc = this.RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(0, 1.55, -1.5)
          .setLinearDamping(0.22)
          .setAngularDamping(0.28)
          .setCcdEnabled(true);
        this.boulderBody = this.world.createRigidBody(bDesc);
        this.world.createCollider(
          this.RAPIER.ColliderDesc.ball(1.55)
            .setMass(10.5)
            .setFriction(Math.max(0.12, f * 0.5))
            .setRestitution(0.3),
          this.boulderBody
        );
        break;
      }
    }
  }

  private getCoreWorldPosition(): THREE.Vector3 {
    const t = this.contraptionBody.translation();
    const r = this.contraptionBody.rotation();
    tempQuat.set(r.x, r.y, r.z, r.w);
    return this.coreLocalOffset
      .clone()
      .applyQuaternion(tempQuat)
      .add(new THREE.Vector3(t.x, t.y, t.z));
  }

  public step(
    deltaSec: number,
    controlsOrBoost: boolean | PilotControls = false
  ): ProvingSimSnapshot {
    if (this.disposed) return this.getSnapshot();

    const controls: PilotControls =
      typeof controlsOrBoost === "boolean"
        ? { boost: controlsOrBoost, steer: 0, pitch: 0 }
        : controlsOrBoost;

    const clamped = Math.min(0.05, Math.max(0, deltaSec));
    this.accumulator += clamped;

    while (this.accumulator >= FIXED_DT) {
      this.stepFixed(FIXED_DT, controls);
      this.accumulator -= FIXED_DT;
    }

    return this.getSnapshot();
  }

  private stepFixed(dt: number, controls: PilotControls) {
    const boostHeld = controls.boost;
    if (this.status !== "running") {
      const before = this.contraptionBody.linvel();
      this.world.step(this.breakEvents);
      const after = this.contraptionBody.linvel();
      this.detectLanding(before.y, after.y, dt);
      this.breakOnImpact(Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z));
      return;
    }

    this.elapsed += dt;

    // 1. Update wrecking ball pendulum (spring-driven dynamic mass) & spinning windmill sweepers
    if (this.wreckingBody) {
      const pivotY = 9.5;
      const ropeLen = 8.0;
      const phase = this.elapsed * 2.25 - Math.PI / 2;
      const angle = Math.sin(phase) * 0.92;
      const targetX = Math.sin(angle) * ropeLen;
      const targetY = pivotY - Math.cos(angle) * ropeLen;
      const wPos = this.wreckingBody.translation();
      const wVel = this.wreckingBody.linvel();
      const kp = 58;
      const kd = 12;
      this.wreckingBody.applyImpulse(
        {
          x: ((targetX - wPos.x) * kp - wVel.x * kd) * dt,
          y: ((targetY - wPos.y) * kp - wVel.y * kd) * dt,
          z: ((0 - wPos.z) * kp - wVel.z * kd) * dt,
        },
        true
      );
    }

    for (const wm of this.windmillEntries) {
      const angle = wm.phase + this.elapsed * wm.speed;
      tempQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle);
      wm.body.setNextKinematicRotation({
        x: tempQuat.x,
        y: tempQuat.y,
        z: tempQuat.z,
        w: tempQuat.w,
      });
    }

    // 1b. Update AI Rival BattleBot hunting & ramming behavior
    if (this.rivalBody) {
      const rPos = this.rivalBody.translation();
      const rVel = this.rivalBody.linvel();
      const pPos = this.contraptionBody.translation();
      if (rPos.y > -0.8) {
        // Steer toward player unless dangerously close to the ring edge, in which case pull back toward center
        const nearEdge = Math.abs(rPos.x) > 7.4 || Math.abs(rPos.z) > 7.4;
        const targetX = nearEdge ? 0 : pPos.x;
        const targetZ = nearEdge ? 0 : pPos.z;
        const dx = targetX - rPos.x;
        const dz = targetZ - rPos.z;
        const dist = Math.hypot(dx, dz) || 1;
        const dirX = dx / dist;
        const dirZ = dz / dist;

        // Smoothly orient rival's +Z nose toward target
        const desiredYaw = Math.atan2(dirX, dirZ);
        const rRot = this.rivalBody.rotation();
        tempQuat.set(rRot.x, rRot.y, rRot.z, rRot.w);
        const currentForward = tempVec.set(0, 0, 1).applyQuaternion(tempQuat);
        const currentYaw = Math.atan2(currentForward.x, currentForward.z);
        let yawErr = desiredYaw - currentYaw;
        while (yawErr > Math.PI) yawErr -= Math.PI * 2;
        while (yawErr < -Math.PI) yawErr += Math.PI * 2;
        this.rivalBody.applyTorqueImpulse(
          { x: 0, y: Math.max(-18, Math.min(18, yawErr * 22)) * dt, z: 0 },
          true
        );

        // Charge toward player with burst ramming when within 8m
        const targetSpeed = dist < 7.5 ? 10.5 : 8.2;
        const curSpeedAlong = rVel.x * dirX + rVel.z * dirZ;
        if (curSpeedAlong < targetSpeed) {
          const push = Math.min(targetSpeed - curSpeedAlong, 4.5) * 4.2 * dt;
          this.rivalBody.applyImpulse(
            { x: dirX * push * 5.2, y: 0, z: dirZ * push * 5.2 },
            true
          );
        }
      }
    }

    const pos = this.contraptionBody.translation();
    const rot = this.contraptionBody.rotation();
    const linvel = this.contraptionBody.linvel();
    tempQuat.set(rot.x, rot.y, rot.z, rot.w);

    // 2. Real 3D Aerodynamic Drag, Wind, Thermal Updrafts, Wings & Water Buoyancy
    const { airDensity, wind, waterLevel, waterCurrent, updrafts } = this.environment;
    let localWindX = wind[0];
    let localWindY = wind[1];
    let localWindZ = wind[2];

    if (updrafts && updrafts.length > 0) {
      for (const up of updrafts) {
        const horizDist = Math.hypot(pos.x - up.center[0], pos.z - up.center[2]);
        if (
          horizDist <= up.radius &&
          pos.y >= up.center[1] - up.height * 0.5 &&
          pos.y <= up.center[1] + up.height * 0.5
        ) {
          localWindY += up.lift;
        }
      }
    }

    if (airDensity > 0.01) {
      const relVx = linvel.x - localWindX;
      const relVy = linvel.y - localWindY;
      const relVz = linvel.z - localWindZ;
      const dragK = 0.055 * airDensity;
      const fx = Math.max(-160, Math.min(160, -dragK * this.areaX * relVx * Math.abs(relVx)));
      const fy = Math.max(-220, Math.min(220, -dragK * 1.25 * this.areaY * relVy * Math.abs(relVy)));
      const fz = Math.max(-160, Math.min(160, -dragK * this.areaZ * relVz * Math.abs(relVz)));
      this.contraptionBody.applyImpulse(
        { x: fx * dt, y: fy * dt, z: fz * dt },
        true
      );
    }

    // 2b. Aerodynamic Wing Lift + Self-Leveling Flight Stability + Pitch/Bank Control
    if (this.wingOffsets.length > 0 && airDensity > 0.05) {
      const forward = tempVec.set(0, 0, -1).applyQuaternion(tempQuat);
      const up = tempVec2.set(0, 1, 0).applyQuaternion(tempQuat);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(tempQuat);
      const forwardAirspeed = Math.max(
        0,
        (linvel.x - localWindX) * forward.x +
          (linvel.y - localWindY) * forward.y +
          (linvel.z - localWindZ) * forward.z
      );
      const liftPerWing = Math.min(28, forwardAirspeed * 2.15 * airDensity);
      const pitchLiftBonus = controls.pitch * 9.5 * this.wingOffsets.length * airDensity;
      const totalLift = liftPerWing * this.wingOffsets.length + pitchLiftBonus;
      const glideDamp = -linvel.y * 0.95 * this.wingOffsets.length * airDensity;
      this.contraptionBody.applyImpulse(
        {
          x: up.x * totalLift * dt,
          y: (up.y * totalLift + glideDamp) * dt,
          z: up.z * totalLift * dt,
        },
        true
      );

      // Aerodynamic self-leveling + weathervane yaw damping (prevents uncontrolled spirals)
      // Bank wings INTO the turn (+steer -> lift tilts +X right)
      const desiredUp = new THREE.Vector3(
        controls.steer * 0.22,
        1,
        controls.pitch * 0.16
      ).normalize();
      const alignTorque = up.clone().cross(desiredUp);
      const angVel = this.contraptionBody.angvel();
      const stabK = 28 * this.totalMass * 0.25;
      const dampK = 5.5 * this.totalMass * 0.25;
      // Weathervane gently aligns nose toward desired flight heading (-Z ± gentle bank angle)
      const desiredHeading = -controls.steer * 0.22;
      const currentHeading = -Math.atan2(forward.x, -forward.z);
      const headingErr = desiredHeading - currentHeading;
      const weathervaneYaw = headingErr * 22;
      const yawDamp = -angVel.y * 10.5;
      this.contraptionBody.applyTorqueImpulse(
        {
          x: (alignTorque.x * stabK - angVel.x * dampK) * dt,
          y: (weathervaneYaw + yawDamp) * dt,
          z: (alignTorque.z * stabK - angVel.z * dampK) * dt,
        },
        true
      );

      // Gentle sideslip damping so aircraft track where they point
      const sideSpeed = linvel.x * right.x + linvel.y * right.y + linvel.z * right.z;
      const sideDamp = -sideSpeed * 0.65 * this.totalMass * dt;
      this.contraptionBody.applyImpulse(
        { x: right.x * sideDamp, y: 0, z: right.z * sideDamp },
        true
      );
    }

    // 2c. Per-part Water Buoyancy, Hydrodynamic Keel & Harbor Current
    if (typeof waterLevel === "number") {
      const cur = waterCurrent ?? [0, 0, 0];
      const partDragScale = 1 / Math.max(1, this.simParts.length * 0.35);
      let submergedCount = 0;
      for (const sp of this.simParts) {
        const worldPt = tempVec
          .set(sp.localOffset[0], sp.localOffset[1], sp.localOffset[2])
          .applyQuaternion(tempQuat)
          .add(new THREE.Vector3(pos.x, pos.y, pos.z));
        if (worldPt.y < waterLevel + 0.45) {
          submergedCount++;
          const submersion = Math.min(1.6, Math.max(0, waterLevel + 0.45 - worldPt.y));
          const kind = sp.part.kind as LitePartKind;
          const buoyCoeff =
            kind === "pontoon"
              ? 30.0
              : kind === "bumper"
                ? 11.5
                : kind === "wedge"
                  ? 4.5
                  : 8.5;
          const buoyForceY = buoyCoeff * submersion;
          const dragX = (cur[0] - linvel.x) * 1.45 * submersion * partDragScale;
          const dragY = -linvel.y * 3.6 * submersion * partDragScale;
          const dragZ = (cur[2] - linvel.z) * 1.15 * submersion * partDragScale;
          this.contraptionBody.applyImpulseAtPoint(
            {
              x: dragX * dt,
              y: (buoyForceY + dragY) * dt,
              z: dragZ * dt,
            },
            { x: worldPt.x, y: worldPt.y, z: worldPt.z },
            true
          );
        }
      }
      // Hydrodynamic keel tracking + gentle upright buoyancy stabilization in water
      if (submergedCount > 0) {
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(tempQuat);
        const sideSpeed = linvel.x * right.x + linvel.z * right.z;
        const keelDamp = -sideSpeed * 1.9 * this.totalMass * dt;
        this.contraptionBody.applyImpulse(
          { x: right.x * keelDamp, y: 0, z: right.z * keelDamp },
          true
        );
        if (this.floatOffsets.length > 0) {
          const up = tempVec2.set(0, 1, 0).applyQuaternion(tempQuat);
          const righting = up.clone().cross(new THREE.Vector3(0, 1, 0));
          const angVel = this.contraptionBody.angvel();
          this.contraptionBody.applyTorqueImpulse(
            {
              x: (righting.x * 16 - angVel.x * 4) * dt,
              y: -angVel.y * 6.5 * dt,
              z: (righting.z * 16 - angVel.z * 4) * dt,
            },
            true
          );
        }
        // Gentle rudder lateral authority in water when steering
        if (controls.steer !== 0) {
          this.contraptionBody.applyImpulse(
            {
              x: right.x * controls.steer * this.totalMass * 4.5 * dt,
              y: 0,
              z: right.z * controls.steer * this.totalMass * 4.5 * dt,
            },
            true
          );
        }
      }
    }

    // 2d. Active Pilot Steering / Attitude Torque + Orbital SAS Stabilization
    if (this.trialId === "orbital_pad") {
      // Active SAS keeps lunar lander upright so bottom thrusters push cleanly upward
      const up = tempVec2.set(0, 1, 0).applyQuaternion(tempQuat);
      const desiredUp = new THREE.Vector3(
        controls.steer * 0.14,
        1,
        -controls.pitch * 0.14
      ).normalize();
      const align = up.clone().cross(desiredUp);
      const angVel = this.contraptionBody.angvel();
      this.contraptionBody.applyTorqueImpulse(
        {
          x: (align.x * 26 - angVel.x * 6) * dt,
          y: -angVel.y * 4 * dt,
          z: (align.z * 26 - angVel.z * 6) * dt,
        },
        true
      );
      if (controls.steer !== 0 || controls.pitch !== 0) {
        this.contraptionBody.applyImpulse(
          {
            x: controls.steer * this.totalMass * 9.5 * dt,
            y: 0,
            z: -controls.pitch * this.totalMass * 9.5 * dt,
          },
          true
        );
      } else {
        // Gentle RCS horizontal hover damping so landing on the elevated pad feels crisp
        this.contraptionBody.applyImpulse(
          {
            x: -linvel.x * this.totalMass * 1.1 * dt,
            y: 0,
            z: -linvel.z * this.totalMass * 1.1 * dt,
          },
          true
        );
      }
    } else if (controls.steer !== 0) {
      if (this.trialId === "sky_hoops") {
        // Crisp lateral bank assist in Sky Hoops (heading is smoothly guided by weathervane above)
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(tempQuat);
        this.contraptionBody.applyImpulse(
          {
            x: right.x * controls.steer * this.totalMass * 5.5 * dt,
            y: 0,
            z: right.z * controls.steer * this.totalMass * 5.5 * dt,
          },
          true
        );
      } else {
        const yawStrength =
          this.trialId === "windmill_gauntlet"
            ? 10 + this.totalMass * 0.85
            : 16 + this.totalMass * 1.5;
        const yawTorque = -controls.steer * yawStrength * dt;
        this.contraptionBody.applyTorqueImpulse({ x: 0, y: yawTorque, z: 0 }, true);
      }
    }

    // 3. Real 3D Thruster Forces (applied at each thruster's actual local offset!)
    const firingThrusterIds: string[] = [];
    const isAutoThrusterTrial =
      this.trialId === "canyon_jump" ||
      this.trialId === "boulder_push" ||
      this.trialId === "wrecking_ball" ||
      this.trialId === "sky_hoops" ||
      this.trialId === "harbor_crossing" ||
      this.trialId === "windmill_gauntlet";

    // In Drop Test, bottom retro-thrusters automatically fire a smooth landing burn below y = 13m
    // whenever falling faster than -1.2 m/s (and holding BOOST always fires full thrust to climb/hover!).
    const retroBurnActive =
      this.trialId === "egg_drop" &&
      (boostHeld || (pos.y < 13.5 && linvel.y < -1.1));

    for (const thruster of this.thrusters) {
      const isLiftThruster = thruster.localForceDir.y > 0.5;
      const shouldFire =
        boostHeld ||
        (isAutoThrusterTrial && (!isLiftThruster || pos.z < -0.5)) ||
        (retroBurnActive && isLiftThruster);

      if (!shouldFire) continue;
      firingThrusterIds.push(thruster.id);

      const worldDir = tempVec
        .copy(thruster.localForceDir)
        .applyQuaternion(tempQuat);
      const worldPoint = tempVec2
        .copy(thruster.localOffset)
        .applyQuaternion(tempQuat)
        .add(new THREE.Vector3(pos.x, pos.y, pos.z));

      const thrustStrength = boostHeld
        ? THRUSTER_BOOST_FORCE
        : THRUSTER_BASE_FORCE;
      const impulseMag = thrustStrength * dt;

      this.contraptionBody.applyImpulseAtPoint(
        {
          x: worldDir.x * impulseMag,
          y: worldDir.y * impulseMag,
          z: worldDir.z * impulseMag,
        },
        { x: worldPoint.x, y: worldPoint.y, z: worldPoint.z },
        true
      );
    }
    this.firingThrusterIds = firingThrusterIds;

    // 4. Real Wheel Ground Drive (scales with surface grip; supports active WASD in BattleBots!)
    if (
      this.wheelOffsets.length > 0 &&
      (this.trialId === "battle_bots" ||
        this.trialId === "canyon_jump" ||
        this.trialId === "boulder_push" ||
        this.trialId === "sky_hoops" ||
        this.trialId === "harbor_crossing" ||
        this.trialId === "windmill_gauntlet")
    ) {
      let groundedWheels = 0;
      for (const wOff of this.wheelOffsets) {
        const wWorld = tempVec
          .copy(wOff)
          .applyQuaternion(tempQuat)
          .add(new THREE.Vector3(pos.x, pos.y, pos.z));
        if (wWorld.y > -0.2 && wWorld.y < 2.8) {
          groundedWheels++;
        }
      }
      if (groundedWheels > 0) {
        const forward = tempVec.set(0, 0, -1).applyQuaternion(tempQuat);
        const speedForward =
          linvel.x * forward.x + linvel.y * forward.y + linvel.z * forward.z;
        const gripFactor = Math.max(0.2, Math.min(1.25, this.environment.surfaceFriction * 1.4));
        const throttle =
          this.trialId === "battle_bots"
            ? controls.pitch !== 0
              ? controls.pitch
              : controls.boost
                ? 1
                : 0.75
            : 1;
        const targetSpeed =
          (this.trialId === "battle_bots" ? 11.5 : 8.5 + Math.min(4, groundedWheels * 0.9)) *
          gripFactor *
          throttle;
        const deltaSpeed = targetSpeed - speedForward;
        if (Math.abs(deltaSpeed) > 0.25) {
          const driveImpulse =
            Math.max(-3.5, Math.min(3.5, deltaSpeed)) *
            this.totalMass *
            (this.trialId === "battle_bots" ? 0.32 : 0.22) *
            gripFactor *
            (groundedWheels / this.wheelOffsets.length);
          this.contraptionBody.applyImpulse(
            {
              x: forward.x * driveImpulse,
              y: 0,
              z: forward.z * driveImpulse,
            },
            true
          );
        }
        // Lateral tire grip + yaw damping so wheeled contraptions carve cleanly
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(tempQuat);
        const lateralSpeed = linvel.x * right.x + linvel.z * right.z;
        const lateralDamp = -lateralSpeed * this.totalMass * 0.28 * gripFactor;
        this.contraptionBody.applyImpulse(
          {
            x: right.x * lateralDamp,
            y: 0,
            z: right.z * lateralDamp,
          },
          true
        );
        const angVel = this.contraptionBody.angvel();
        this.contraptionBody.applyTorqueImpulse(
          { x: 0, y: -angVel.y * 8.5 * dt, z: 0 },
          true
        );
      }
    }

    // Step Rapier world
    this.world.step(this.breakEvents);

    // 5. Evaluate 3D trial win / fail conditions
    const corePos = this.getCoreWorldPosition();
    const afterVel = this.contraptionBody.linvel();
    const dvY = Math.abs(afterVel.y - this.prevCoreVy);
    const impactG = dvY / (dt * 9.81);
    if (this.elapsed > 0.15 && impactG > this.peakImpactG) {
      this.peakImpactG = impactG;
    }
    this.detectLanding(linvel.y, afterVel.y, dt);
    this.breakOnImpact(Math.hypot(afterVel.x - linvel.x, afterVel.y - linvel.y, afterVel.z - linvel.z));
    this.prevCoreVy = afterVel.y;

    // Capture lightweight Physics Coach telemetry
    const ang = this.contraptionBody.angvel();
    const absPitch = Math.abs(ang.x);
    if (absPitch > this.peakPitchTorque) {
      this.peakPitchTorque = Number(absPitch.toFixed(3));
      this.dominantPitchDir = ang.x > 0.15 ? 1 : ang.x < -0.15 ? -1 : 0;
    }
    const absRoll = Math.abs(ang.z);
    if (absRoll > this.peakRollTorque) {
      this.peakRollTorque = Number(absRoll.toFixed(3));
      this.dominantRollDir = ang.z > 0.15 ? -1 : ang.z < -0.15 ? 1 : 0;
    }
    const relWindX = this.environment.wind[0] - afterVel.x;
    const relWindZ = this.environment.wind[2] - afterVel.z;
    const windForceMag = Math.hypot(
      0.5 * this.environment.airDensity * this.areaX * relWindX * Math.abs(relWindX) * 0.12,
      0.5 * this.environment.airDensity * this.areaZ * relWindZ * Math.abs(relWindZ) * 0.12
    );
    if (windForceMag > this.peakWindDrag) {
      this.peakWindDrag = Number(windForceMag.toFixed(2));
    }
    const fwdDist = this.spawnPosition[2] - corePos.z;
    if (fwdDist > this.maxForwardDistance) {
      this.maxForwardDistance = Number(fwdDist.toFixed(2));
    }
    const latDrift = Math.abs(corePos.x - this.spawnPosition[0]);
    if (latDrift > this.maxLateralDrift) {
      this.maxLateralDrift = Number(latDrift.toFixed(2));
    }

    this.evaluateTrialRules(corePos, afterVel, dt);
  }

  private breakOnImpact(deltaSpeed: number) {
    if (!this.breakEvents || this.mounts.size === 0 || deltaSpeed < MIN_CRASH_DELTA_SPEED) return;
    const struck = new Set<string>();
    this.breakEvents.drainContactForceEvents((event) => {
      if (this.elapsed < 0.2) return;
      const id = this.mounts.get(event.collider1()) ?? this.mounts.get(event.collider2());
      if (!id) return;
      const mount = this.simParts.find((entry) => entry.id === id);
      if (!mount) return;
      // Rapier can emit an event because the other collider has a lower threshold.
      const spec = LITE_PART_SPECS[mount.part.kind as LitePartKind] ?? LITE_PART_SPECS.cube;
      const breakSpeed = mount.part.kind === "bumper" ? BUMPER_BREAK_IMPULSE_PER_KG : BREAK_IMPULSE_PER_KG;
      if (event.totalForceMagnitude() * FIXED_DT >= spec.mass * breakSpeed) struck.add(id);
    });
    if (struck.size === 0) return;

    const body = this.contraptionBody;
    const velocity = body.linvel();
    const spin = body.angvel();
    const center = body.worldCom();
    const angularVelocity = new THREE.Vector3(spin.x, spin.y, spin.z);
    for (const [handle, id] of this.mounts) {
      if (!struck.has(id)) continue;
      const collider = this.world.getCollider(handle);
      const position = collider.translation();
      const rotation = collider.rotation();
      const pointVelocity = new THREE.Vector3(
        position.x - center.x, position.y - center.y, position.z - center.z
      ).cross(angularVelocity).negate();
      const colliderDesc = new this.RAPIER.ColliderDesc(collider.shape)
        .setMass(collider.mass())
        .setFriction(collider.friction())
        .setRestitution(collider.restitution());
      this.world.removeCollider(collider, true);
      const debrisBody = this.world.createRigidBody(
        this.RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(position.x, position.y, position.z)
          .setRotation(rotation)
          .setLinvel(velocity.x + pointVelocity.x, velocity.y + pointVelocity.y, velocity.z + pointVelocity.z)
          .setAngvel(spin)
          .setCcdEnabled(true)
      );
      this.world.createCollider(colliderDesc, debrisBody);
      this.debris.set(id, debrisBody);
      this.detachments.push({
        type: "partDetached",
        partId: id,
        cause: "impact",
        position: [position.x, position.y, position.z],
        quaternion: [rotation.x, rotation.y, rotation.z, rotation.w],
      });
      if (!this.firstDetachedPartId) {
        this.firstDetachedPartId = id;
        this.firstDetachedPartKind = this.initialPartKinds.get(id) ?? null;
      }
      this.mounts.delete(handle);
    }
    body.recomputeMassPropertiesFromColliders();

    for (let i = this.simParts.length - 1; i >= 0; i--) {
      const part = this.simParts[i];
      if (part && struck.has(part.id)) this.simParts.splice(i, 1);
    }
    const offsetsFor = (kind: LitePartKind) => this.simParts
      .filter(({ part }) => part.kind === kind)
      .map(({ localOffset }) => new THREE.Vector3(...localOffset));
    this.wheelOffsets = offsetsFor("wheel");
    this.wingOffsets = offsetsFor("wing");
    this.floatOffsets = offsetsFor("pontoon");
    this.thrusters = this.thrusters.filter(({ id }) => !struck.has(id));
    this.firingThrusterIds = this.firingThrusterIds.filter((id) => !struck.has(id));
    const attached = Object.fromEntries(this.simParts.map(({ id, part }) => [id, part]));
    const diagnostics = analyzeContraption(attached, this.environment);
    this.totalMass = Math.max(1, body.mass());
    this.areaX = diagnostics.areaX;
    this.areaY = diagnostics.areaY;
    this.areaZ = diagnostics.areaZ;
  }

  private detectLanding(beforeVy: number, afterVy: number, dt: number) {
    const deceleration = afterVy - beforeVy;
    if (
      this.elapsed <= 0.15 ||
      beforeVy >= -1.5 ||
      deceleration <= 1 ||
      this.elapsed - (this.landing?.elapsed ?? -Infinity) <= 0.25
    ) return;

    const impactG = deceleration / (dt * 9.81);
    for (let i = 0; i < this.contraptionBody.numColliders(); i++) {
      const collider = this.contraptionBody.collider(i);
      this.world.contactPairsWith(collider, (other) => {
        const parent = other.parent();
        if (parent && !parent.isFixed()) return;
        this.world.contactPair(collider, other, (manifold, flipped) => {
          if (manifold.numSolverContacts() === 0) return;
          const normalY = manifold.normal().y * (flipped ? -1 : 1);
          if (normalY > -0.45) return;
          const point = manifold.solverContactPoint(0);
          if (!point) return;
          this.landing = {
            elapsed: this.elapsed,
            position: [point.x, point.y, point.z],
            impactG,
          };
        });
      });
      if (this.landing?.elapsed === this.elapsed) return;
    }
  }

  private evaluateTrialRules(
    corePos: THREE.Vector3,
    vel: { x: number; y: number; z: number },
    dt: number
  ) {
    const speed = Math.hypot(vel.x, vel.y, vel.z);
    const trialDef = getProvingTrial(this.trialId);

    // Check 3D Sky Hoops / Gates
    if (trialDef.hoops) {
      for (const hoop of trialDef.hoops) {
        if (this.clearedHoops.has(hoop.id)) continue;
        const dist = Math.hypot(
          corePos.x - hoop.position[0],
          corePos.y - hoop.position[1],
          corePos.z - hoop.position[2]
        );
        if (dist <= hoop.radius + 0.8) {
          this.clearedHoops.add(hoop.id);
        }
      }
    }

    switch (this.trialId) {
      case "battle_bots": {
        if (this.rivalBody) {
          const rPos = this.rivalBody.translation();
          if (rPos.y < -2.0) {
            this.status = "won";
            this.outcomeReason = `KNOCKOUT! You shoved the Rival Bot out of the ring in ${this.elapsed.toFixed(1)}s!`;
            return;
          }
        }
        if (corePos.y < -2.0) {
          this.status = "failed";
          this.outcomeReason =
            "Ring-Out! Add a wider front Armor plow, side Bumpers, and rear Thrusters for more ramming power.";
          return;
        }
        if (this.elapsed >= this.durationSec) {
          this.status = "failed";
          this.outcomeReason =
            "Time's up! Hold Space to Boost-Ram the Rival Bot over the red edge!";
        }
        break;
      }

      case "sky_hoops": {
        const totalHoops = trialDef.hoops?.length ?? 3;
        if (this.clearedHoops.size >= totalHoops) {
          this.status = "won";
          this.outcomeReason = `Flew through all ${totalHoops} Sky Hoops in ${this.elapsed.toFixed(1)}s!`;
          return;
        }
        if (corePos.y < -4.0) {
          this.status = "failed";
          this.outcomeReason =
            "Dropped below the canyon! Add more Wings for lift or ride the cyan thermal updraft.";
          return;
        }
        if (this.elapsed >= this.durationSec) {
          this.status = "failed";
          this.outcomeReason = `Cleared ${this.clearedHoops.size}/${totalHoops} Sky Hoops — steer with A/D and pitch with W/S!`;
        }
        break;
      }

      case "harbor_crossing": {
        if (corePos.y < -3.2) {
          this.status = "failed";
          this.outcomeReason =
            "Sank in the harbor! Add yellow Floats (Pontoons) around your hull to stay buoyant.";
          return;
        }
        if (corePos.z <= -17.0 && corePos.y >= 0.4) {
          this.canyonLandTime += dt;
          if (this.canyonLandTime >= 0.4) {
            this.status = "won";
            this.outcomeReason = `Crossed the harbor and reached the island in ${this.elapsed.toFixed(1)}s!`;
            return;
          }
        } else {
          this.canyonLandTime = 0;
        }
        if (this.elapsed >= this.durationSec) {
          this.status = "failed";
          this.outcomeReason =
            "Didn't reach the island in time — add rear Thrusters and steer against the current with A/D!";
        }
        break;
      }

      case "windmill_gauntlet": {
        if (corePos.y < -3.5) {
          this.status = "failed";
          this.outcomeReason =
            "Knocked off the course! Build a wider low wheelbase and steer around the spinning blades.";
          return;
        }
        if (corePos.z <= -10.5 && corePos.y >= -0.5) {
          this.canyonLandTime += dt;
          if (this.canyonLandTime >= 0.4) {
            this.status = "won";
            this.outcomeReason = `Conquered the Windmill Gauntlet in ${this.elapsed.toFixed(1)}s!`;
            return;
          }
        } else {
          this.canyonLandTime = 0;
        }
        if (this.elapsed >= this.durationSec) {
          this.status = "failed";
          this.outcomeReason =
            "Ran out of time in the gauntlet — add rear Thrusters and weave past the blades!";
        }
        break;
      }

      case "orbital_pad": {
        if (corePos.y < -4.0) {
          this.status = "failed";
          this.outcomeReason =
            "Lost altitude! Mount bottom lift Thrusters and hold Space to fly to the elevated pad.";
          return;
        }
        const onPad =
          Math.abs(corePos.x - 6) <= 5.5 &&
          Math.abs(corePos.z - -20) <= 5.5 &&
          corePos.y >= 8.6 &&
          corePos.y <= 13.5;
        if (onPad && speed < 3.5) {
          this.settleTime += dt;
          if (this.settleTime >= 0.7) {
            this.status = "won";
            const gateNote =
              this.clearedHoops.size > 0 ? " + Sky Gate bonus!" : "";
            this.outcomeReason = `Touched down on the elevated pad in ${this.elapsed.toFixed(1)}s${gateNote}`;
            return;
          }
        } else {
          this.settleTime = Math.max(0, this.settleTime - dt * 0.5);
        }
        if (this.elapsed >= this.durationSec) {
          this.status = "failed";
          this.outcomeReason =
            "Time's up! Use bottom Thrusters for lift, rear Thrusters + WASD to steer onto the elevated pad.";
        }
        break;
      }

      case "canyon_jump": {
        if (corePos.y < -3.5) {
          this.status = "failed";
          this.outcomeReason =
            "Fell into the canyon! Keep your profile low against the wind and add rear Thrusters.";
          return;
        }
        if (corePos.z <= -12.3 && corePos.y >= -0.5) {
          this.canyonLandTime += dt;
          if (this.canyonLandTime >= 0.45) {
            this.status = "won";
            this.outcomeReason = `Cleared the canyon in ${this.elapsed.toFixed(1)}s!`;
            return;
          }
        } else {
          this.canyonLandTime = 0;
        }
        if (this.elapsed >= this.durationSec) {
          this.status = "failed";
          this.outcomeReason =
            "Ran out of time before crossing the gap — add more rear Thrusters!";
        }
        break;
      }

      case "wrecking_ball": {
        if (corePos.y < -2.2) {
          this.status = "failed";
          this.outcomeReason =
            "Knocked off the icy deck! Widen your base with heavy Armor or add top downforce Thrusters.";
          return;
        }
        if (this.elapsed >= this.durationSec) {
          this.status = "won";
          this.outcomeReason = "Held your ground against the Wrecking Ball!";
        }
        break;
      }

      case "egg_drop": {
        if (corePos.y < 0.62 && this.elapsed > 0.4) {
          this.status = "failed";
          this.outcomeReason =
            "The Core hit the ground! Build a 3D Bumper cage underneath or add bottom retro-Thrusters.";
          return;
        }
        const maxSafeG = 28 + this.bumperCount * 14;
        if (this.peakImpactG > maxSafeG && this.elapsed > 0.5) {
          this.status = "failed";
          this.outcomeReason =
            "Too much G-force on landing! Add Bumpers underneath or bottom retro-Thrusters.";
          return;
        }
        if (
          corePos.y < 5.0 &&
          corePos.y >= 0.65 &&
          speed < 2.1 &&
          this.elapsed > 1.2
        ) {
          this.settleTime += dt;
          if (this.settleTime >= 1.2) {
            this.status = "won";
            this.outcomeReason = `Safe 16m landing! Peak ${this.peakImpactG.toFixed(1)}G.`;
            return;
          }
        } else {
          this.settleTime = Math.max(0, this.settleTime - dt * 0.5);
        }
        if (this.elapsed >= this.durationSec) {
          if (corePos.y >= 0.65) {
            this.status = "won";
            this.outcomeReason = `Core survived the 16m drop!`;
          } else {
            this.status = "failed";
            this.outcomeReason = "Core didn't stay protected after landing.";
          }
        }
        break;
      }

      case "boulder_push": {
        if (this.boulderBody) {
          const bPos = this.boulderBody.translation();
          if (bPos.y < -1.8) {
            this.status = "won";
            this.outcomeReason = `Shoved the boulder off in ${this.elapsed.toFixed(1)}s!`;
            return;
          }
        }
        if (corePos.y < -3.0) {
          this.status = "failed";
          this.outcomeReason =
            "Drove off the edge before the boulder! Widen your front Armor scoop.";
          return;
        }
        if (this.elapsed >= this.durationSec) {
          this.status = "failed";
          this.outcomeReason =
            "Boulder stayed on the arena — add a wider front Armor plow and more rear Thrusters!";
        }
        break;
      }
    }
  }

  public getSnapshot(): ProvingSimSnapshot {
    const t = this.contraptionBody.translation();
    const r = this.contraptionBody.rotation();
    const v = this.contraptionBody.linvel();
    const corePos = this.getCoreWorldPosition();

    let rival: ProvingBodyPose | null = null;
    if (this.rivalBody) {
      const rt = this.rivalBody.translation();
      const rr = this.rivalBody.rotation();
      rival = {
        position: [rt.x, rt.y, rt.z],
        quaternion: [rr.x, rr.y, rr.z, rr.w],
      };
    }

    let boulder: ProvingBodyPose | null = null;
    if (this.boulderBody) {
      const bt = this.boulderBody.translation();
      const br = this.boulderBody.rotation();
      boulder = {
        position: [bt.x, bt.y, bt.z],
        quaternion: [br.x, br.y, br.z, br.w],
      };
    }

    let wreckingBall: ProvingSimSnapshot["wreckingBall"] = null;
    if (this.wreckingBody) {
      const wt = this.wreckingBody.translation();
      wreckingBall = {
        pivot: [0, 9.5, 0],
        position: [wt.x, wt.y, wt.z],
        radius: 1.45,
      };
    }

    const settleProgress =
      this.trialId === "egg_drop"
        ? Math.min(1, this.settleTime / 1.2)
        : this.trialId === "canyon_jump"
        ? Math.min(1, this.canyonLandTime / 0.45)
        : Math.min(1, this.elapsed / this.durationSec);

    const windmills: WindmillPose[] = this.windmillEntries.map((wm) => ({
      position: wm.position,
      angle: wm.phase + this.elapsed * wm.speed,
      length: wm.length,
    }));

    return {
      trialId: this.trialId,
      elapsed: this.elapsed,
      durationSec: this.durationSec,
      status: this.status,
      outcomeReason: this.outcomeReason,
      contraption: {
        position: [t.x, t.y, t.z],
        quaternion: [r.x, r.y, r.z, r.w],
      },
      rival,
      boulder,
      wreckingBall,
      windmills,
      clearedHoopIds: Array.from(this.clearedHoops),
      thrustersFiring: this.firingThrusterIds.length > 0,
      firingThrusterIds: this.firingThrusterIds,
      landing: this.landing,
      detachments: this.detachments.slice(),
      debris: Array.from(this.debris, ([id, body]) => {
        const position = body.translation();
        const rotation = body.rotation();
        return {
          id,
          position: [position.x, position.y, position.z],
          quaternion: [rotation.x, rotation.y, rotation.z, rotation.w],
        };
      }),
      speed: Math.hypot(v.x, v.y, v.z),
      coreY: corePos.y,
      peakImpactG: this.peakImpactG,
      settleProgress,
      telemetry: {
        firstDetachedPartId: this.firstDetachedPartId,
        firstDetachedPartKind: this.firstDetachedPartKind,
        peakPitchTorque: this.peakPitchTorque,
        dominantPitchDir: this.dominantPitchDir,
        peakRollTorque: this.peakRollTorque,
        dominantRollDir: this.dominantRollDir,
        comThrustMisalignmentY: this.comThrustMisalignmentY,
        comThrustMisalignmentX: this.comThrustMisalignmentX,
        peakWindDrag: this.peakWindDrag,
        peakImpactG: Number(this.peakImpactG.toFixed(2)),
        maxForwardDistance: this.maxForwardDistance,
        maxLateralDrift: this.maxLateralDrift,
        outcome: this.status,
        outcomeReason: this.outcomeReason,
      },
    };
  }

  public dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.breakEvents?.free();
    this.world.free();
  }
}
