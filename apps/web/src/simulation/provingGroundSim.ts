import {
  analyzeContraption,
  getProvingTrial,
  getThrusterForceDirection,
  LITE_PART_SPECS,
  THRUSTER_BASE_FORCE,
  THRUSTER_BOOST_FORCE,
  type LitePartKind,
  type Part,
  type Position,
  type ProvingTrialId,
  type Quaternion,
  type TrialEnvironment,
} from "@blocks/core";
import * as THREE from "three";

type RapierModule = typeof import("@dimforge/rapier3d-compat");

let rapierPromise: Promise<RapierModule> | null = null;

const loadRapier = async (): Promise<RapierModule> => {
  if (!rapierPromise) {
    rapierPromise = import("@dimforge/rapier3d-compat").then(async (mod) => {
      const rapier = (mod.default ?? mod) as RapierModule;
      await rapier.init();
      return rapier;
    });
  }
  return rapierPromise;
};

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
  boulder: ProvingBodyPose | null;
  wreckingBall: {
    pivot: Position;
    position: Position;
    radius: number;
  } | null;
  windmills: readonly WindmillPose[];
  clearedHoopIds: readonly string[];
  thrustersFiring: boolean;
  speed: number;
  coreY: number;
  peakImpactG: number;
  settleProgress: number;
}

export interface ProvingSimPart {
  id: string;
  part: Part;
  localOffset: Position;
}

interface InternalThruster {
  localOffset: THREE.Vector3;
  localForceDir: THREE.Vector3;
}

const tempVec = new THREE.Vector3();
const tempVec2 = new THREE.Vector3();
const tempQuat = new THREE.Quaternion();
const tempEuler = new THREE.Euler();

const FIXED_DT = 1 / 60;

export class ProvingGroundSimulation {
  private RAPIER: RapierModule;
  private world: InstanceType<RapierModule["World"]>;
  private trialId: ProvingTrialId;
  private environment: TrialEnvironment;
  private durationSec: number;
  private contraptionBody: InstanceType<RapierModule["RigidBody"]>;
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
  private thrustersFiring = false;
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

      if (sp.part.rotation) {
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

      this.world.createCollider(colDesc, this.contraptionBody);

      if (kind === "cockpit") {
        coreOffset = new THREE.Vector3(lx, ly, lz);
      }
      if (kind === "thruster") {
        const dir = getThrusterForceDirection(sp.part.rotation);
        this.thrusters.push({
          localOffset: new THREE.Vector3(lx, ly, lz),
          localForceDir: new THREE.Vector3(dir[0], dir[1], dir[2]).normalize(),
        });
      }
    }

    this.coreLocalOffset = coreOffset;
    this.totalMass = Math.max(1, massSum);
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
        this.addStaticBox(0, -0.45, 6.6, 5.0, 0.6, 2.6, -0.26, f, 0.12);
        // Seafloor so sinking builds hit bottom clearly
        this.addStaticBox(0, -4.5, -5, 24, 0.6, 26, 0, 0.7, 0.1);
        // Two rocky harbor pillars to steer around
        this.addStaticBox(-3.5, 0.5, -2.5, 1.5, 2.5, 1.5, 0, 0.5, 0.3);
        this.addStaticBox(4.2, 0.5, -9.0, 1.6, 2.5, 1.6, 0, 0.5, 0.3);
        // Sloped beach ramp leading up onto the green target island
        this.addStaticBox(0, -0.35, -15.0, 6.5, 0.6, 3.4, 0.25, f, 0.12);
        this.addStaticBox(0, 0.45, -22.0, 7.0, 1.0, 5.0, 0, f, 0.12);
        break;
      }

      case "windmill_gauntlet": {
        // Elevated track with two giant kinematic spinning windmill sweepers
        this.addStaticBox(0, -1, 13.5, 5.5, 1, 4.5, 0, f, 0.1);
        this.addStaticBox(0, -1, 0.0, 5.2, 1, 9.5, 0, f, 0.1);
        this.addStaticBox(0, -1, -15.5, 6.0, 1, 6.5, 0, f, 0.1);
        // Two spinning windmill blade bars sweeping across the track
        const defs: Array<{ pos: Position; speed: number; phase: number; length: number }> = [
          { pos: [0, 1.4, 3.5], speed: 1.65, phase: 0, length: 9.2 },
          { pos: [0, 1.4, -5.5], speed: -1.95, phase: 1.1, length: 9.2 },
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
              .setFriction(0.35)
              .setRestitution(0.55),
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
        const wbDesc = this.RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
          -6.2,
          2.2,
          0
        );
        this.wreckingBody = this.world.createRigidBody(wbDesc);
        this.world.createCollider(
          this.RAPIER.ColliderDesc.ball(1.45)
            .setFriction(0.4)
            .setRestitution(0.55),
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
      this.world.step();
      return;
    }

    this.elapsed += dt;

    // 1. Update wrecking ball pendulum & spinning windmill sweepers
    if (this.wreckingBody) {
      const pivotY = 9.5;
      const ropeLen = 8.0;
      const phase = this.elapsed * 2.25 - Math.PI / 2;
      const angle = Math.sin(phase) * 0.92;
      const wx = Math.sin(angle) * ropeLen;
      const wy = pivotY - Math.cos(angle) * ropeLen;
      this.wreckingBody.setNextKinematicTranslation({ x: wx, y: wy, z: 0 });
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

    // 2b. Aerodynamic Wing Lift + Pitch/Bank Control
    if (this.wingOffsets.length > 0 && airDensity > 0.05) {
      const forward = tempVec.set(0, 0, -1).applyQuaternion(tempQuat);
      const up = tempVec2.set(0, 1, 0).applyQuaternion(tempQuat);
      const forwardAirspeed = Math.max(
        0,
        (linvel.x - localWindX) * forward.x +
          (linvel.y - localWindY) * forward.y +
          (linvel.z - localWindZ) * forward.z
      );
      const liftPerWing = Math.min(19, forwardAirspeed * 1.65 * airDensity);
      const totalLift = liftPerWing * this.wingOffsets.length;
      const glideDamp = -linvel.y * 0.65 * this.wingOffsets.length * airDensity;
      this.contraptionBody.applyImpulse(
        {
          x: up.x * totalLift * dt,
          y: (up.y * totalLift + glideDamp) * dt,
          z: up.z * totalLift * dt,
        },
        true
      );
      if (controls.pitch !== 0) {
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(tempQuat);
        const pitchTorque = controls.pitch * 18 * this.totalMass * 0.25 * dt;
        this.contraptionBody.applyTorqueImpulse(
          {
            x: right.x * pitchTorque,
            y: right.y * pitchTorque,
            z: right.z * pitchTorque,
          },
          true
        );
      }
    }

    // 2c. Per-part Water Buoyancy & Harbor Current (Pontoons float strongly, wide outriggers self-right!)
    if (typeof waterLevel === "number") {
      const cur = waterCurrent ?? [0, 0, 0];
      for (const sp of this.simParts) {
        const worldPt = tempVec
          .set(sp.localOffset[0], sp.localOffset[1], sp.localOffset[2])
          .applyQuaternion(tempQuat)
          .add(new THREE.Vector3(pos.x, pos.y, pos.z));
        if (worldPt.y < waterLevel + 0.45) {
          const submersion = Math.min(1.6, Math.max(0, waterLevel + 0.45 - worldPt.y));
          const kind = sp.part.kind as LitePartKind;
          const buoyCoeff =
            kind === "pontoon"
              ? 28.5
              : kind === "bumper"
                ? 11.5
                : kind === "wedge"
                  ? 4.5
                  : 8.5;
          const buoyForceY = buoyCoeff * submersion;
          const dragX = (cur[0] - linvel.x) * 2.2 * submersion;
          const dragY = -linvel.y * 3.4 * submersion;
          const dragZ = (cur[2] - linvel.z) * 2.2 * submersion;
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
    }

    // 2d. Active Pilot Steering / Attitude Torque (A/D steer or bank, W/S rocket tilt)
    if (controls.steer !== 0) {
      const yawTorque = -controls.steer * (14 + this.totalMass * 1.4) * dt;
      this.contraptionBody.applyTorqueImpulse({ x: 0, y: yawTorque, z: 0 }, true);
      if (this.trialId === "sky_hoops" || this.trialId === "orbital_pad") {
        // Gentle lateral/bank assist so 3D flight feels crisp and controllable
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(tempQuat);
        this.contraptionBody.applyImpulse(
          {
            x: right.x * controls.steer * this.totalMass * 6.5 * dt,
            y: 0,
            z: right.z * controls.steer * this.totalMass * 6.5 * dt,
          },
          true
        );
      }
    }
    if (this.trialId === "orbital_pad" && controls.pitch !== 0) {
      const forward = tempVec.set(0, 0, -1).applyQuaternion(tempQuat);
      this.contraptionBody.applyImpulse(
        {
          x: forward.x * controls.pitch * this.totalMass * 7.5 * dt,
          y: 0,
          z: forward.z * controls.pitch * this.totalMass * 7.5 * dt,
        },
        true
      );
    }

    // 3. Real 3D Thruster Forces (applied at each thruster's actual local offset!)
    let firedAny = false;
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
      firedAny = true;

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
    this.thrustersFiring = firedAny;

    // 4. Real Wheel Ground Drive (scales with surface grip!)
    if (
      this.wheelOffsets.length > 0 &&
      (this.trialId === "canyon_jump" ||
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
        const targetSpeed = (8.5 + Math.min(4, groundedWheels * 0.9)) * gripFactor;
        if (speedForward < targetSpeed) {
          const driveImpulse =
            Math.min(targetSpeed - speedForward, 3.5) *
            this.totalMass *
            0.22 *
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
      }
    }

    // Step Rapier world
    this.world.step();

    // 5. Evaluate 3D trial win / fail conditions
    const corePos = this.getCoreWorldPosition();
    const afterVel = this.contraptionBody.linvel();
    const dvY = Math.abs(afterVel.y - this.prevCoreVy);
    const impactG = dvY / (dt * 9.81);
    if (this.elapsed > 0.15 && impactG > this.peakImpactG) {
      this.peakImpactG = impactG;
    }
    this.prevCoreVy = afterVel.y;

    this.evaluateTrialRules(corePos, afterVel, dt);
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
      boulder,
      wreckingBall,
      windmills,
      clearedHoopIds: Array.from(this.clearedHoops),
      thrustersFiring: this.thrustersFiring,
      speed: Math.hypot(v.x, v.y, v.z),
      coreY: corePos.y,
      peakImpactG: this.peakImpactG,
      settleProgress,
    };
  }

  public dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.world.free();
  }
}
