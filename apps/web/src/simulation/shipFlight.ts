import {
  analyzeShip,
  getPartDefinition,
  rotateVectorByQuarterTurn,
  type AssemblyAttachment,
  type Part,
  type PartDetachedEvent,
  type Position,
  type ShipDiagnostics,
} from "@blocks/core";
import { Euler, Quaternion } from "three";

import type { PlayRunner } from "./scenario";

export interface FlightInput {
  /** -1 (steer left) to +1 (steer right) */
  steer: number;
  /** 0..1 forward boost throttle */
  boost: number;
  /** True while firing blasters */
  fire: boolean;
}

export const EMPTY_FLIGHT_INPUT: FlightInput = {
  steer: 0,
  boost: 0,
  fire: false,
};

export interface LiveShipPart {
  id: string;
  part: Part;
  hp: number;
  maxHp: number;
  /** Local offset relative to the cockpit core [0,0,0] */
  localPos: Position;
  hitFlash: number;
}

export interface LaserBolt {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  ttl: number;
}

export interface Asteroid {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  hp: number;
  maxHp: number;
  rotX: number;
  rotY: number;
  spinX: number;
  spinY: number;
  hitFlash: number;
}

export interface DebrisChunk {
  id: number;
  kind: string;
  color: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  scale: number;
  ttl: number;
}

export interface FlightEvents {
  onLaser?: () => void;
  onAsteroidDestroy?: () => void;
  onPartHit?: () => void;
  onPartsDetached?: (events: readonly PartDetachedEvent[]) => void;
  onShipDestroyed?: () => void;
}

export type FlightStatus = "flying" | "destroyed";

export interface ShipFlightSnapshot {
  status: FlightStatus;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  angularVelocity: number;
  visualRoll: number;
  boosting: boolean;
  distance: number;
  score: number;
  asteroidsDestroyed: number;
  partsLost: number;
  elapsed: number;
  cameraShake: number;
  livePartCount: number;
}

const CORRIDOR_HALF_WIDTH = 24;
const LASER_COOLDOWN = 0.22;
const LASER_SPEED = 56;
const MAX_ASTEROIDS = 28;

/**
 * Pure, deterministic 2.5D Angled-Chase Space Flight Engine.
 * Driven directly by `@blocks/core` `analyzeShip` diagnostics so ship mass,
 * thrust imbalance, blaster clearance, and breakable wings all obey the exact
 * blueprint built in the Shipyard.
 */
export class ShipFlightEngine
  implements PlayRunner<ShipFlightSnapshot, FlightInput>
{
  status: FlightStatus = "flying";
  x = 0;
  z = 0;
  vx = 0;
  vz = -6;
  /** Yaw in radians: 0 = facing -Z (forward), +yaw = turned left, -yaw = turned right */
  yaw = 0;
  angularVelocity = 0;
  visualRoll = 0;
  boosting = false;

  distance = 0;
  score = 0;
  asteroidsDestroyed = 0;
  partsLost = 0;
  elapsed = 0;
  cameraShake = 0;

  liveParts: Map<string, LiveShipPart> = new Map();
  diagnostics: ShipDiagnostics;
  lasers: LaserBolt[] = [];
  asteroids: Asteroid[] = [];
  debris: DebrisChunk[] = [];

  private nextEntityId = 1;
  private laserCooldown = 0;
  private spawnTimer = 0.35;
  private coreOrigin: Position = [0, 0, 0];
  private rngState = 1337;
  private events: FlightEvents;

  constructor(
    blueprintParts: Record<string, Part>,
    events: FlightEvents = {},
    seed = 1337,
    private readonly attachment: AssemblyAttachment = "ports"
  ) {
    this.events = events;
    this.rngState = seed;

    const initialDiag = analyzeShip(blueprintParts, attachment);
    this.diagnostics = initialDiag;

    const corePart = initialDiag.coreId
      ? blueprintParts[initialDiag.coreId]
      : undefined;
    if (corePart) {
      this.coreOrigin = [...corePart.position];
    }

    // Only attached parts launch with the ship; disconnected parts immediately drift off as debris
    for (const id of initialDiag.attachedIds) {
      const part = blueprintParts[id];
      if (!part) continue;
      const def = getPartDefinition(part.kind);
      const hp = def.ship?.hp ?? 2;
      this.liveParts.set(id, {
        id,
        part: {
          ...part,
          position: [...part.position],
          rotation: [...part.rotation],
        },
        hp,
        maxHp: hp,
        localPos: [
          part.position[0] - this.coreOrigin[0],
          part.position[1] - this.coreOrigin[1],
          part.position[2] - this.coreOrigin[2],
        ],
        hitFlash: 0,
      });
    }

    for (const id of initialDiag.detachedIds) {
      const part = blueprintParts[id];
      if (!part) continue;
      this.spawnPartDebris(part, [
        part.position[0] - this.coreOrigin[0],
        part.position[1] - this.coreOrigin[1],
        part.position[2] - this.coreOrigin[2],
      ]);
    }

    // Seed initial asteroid field ahead of the launchpad
    for (let i = 0; i < 12; i++) {
      this.spawnAsteroid(-28 - i * 7.5);
    }
  }

  private rand(): number {
    // Mulberry32-style deterministic PRNG
    this.rngState = (this.rngState + 0x6d2b79f5) | 0;
    let t = Math.imul(this.rngState ^ (this.rngState >>> 15), 1 | this.rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Converts a local ship offset [lx, ly, lz] into world [wx, wy, wz] */
  localToWorld(local: readonly [number, number, number]): [number, number, number] {
    const cos = Math.cos(this.yaw);
    const sin = Math.sin(this.yaw);
    // Rotation around Y by yaw: x' = x*cos + z*sin, z' = -x*sin + z*cos
    const wx = this.x + local[0] * cos + local[2] * sin;
    const wz = this.z - local[0] * sin + local[2] * cos;
    return [wx, local[1], wz];
  }

  private recomputeDiagnostics() {
    const record: Record<string, Part> = {};
    for (const [id, live] of this.liveParts.entries()) {
      record[id] = live.part;
    }
    this.diagnostics = analyzeShip(record, this.attachment);
  }

  private spawnPartDebris(part: Part, localPos: Position) {
    const [wx, wy, wz] = this.localToWorld(localPos);
    const chunk: DebrisChunk = {
      id: this.nextEntityId++,
      kind: part.kind,
      color: part.color,
      x: wx,
      y: wy,
      z: wz,
      vx: this.vx * 0.4 + (this.rand() - 0.5) * 10,
      vy: (this.rand() - 0.3) * 6,
      vz: this.vz * 0.4 + (this.rand() - 0.5) * 10,
      rotX: this.rand() * Math.PI,
      rotY: this.rand() * Math.PI,
      rotZ: this.rand() * Math.PI,
      spinX: (this.rand() - 0.5) * 8,
      spinY: (this.rand() - 0.5) * 8,
      spinZ: (this.rand() - 0.5) * 8,
      scale: 0.9,
      ttl: 2.6,
    };
    this.debris.push(chunk);
    return chunk;
  }

  private spawnSparks(x: number, y: number, z: number, color: string, count: number) {
    for (let i = 0; i < count; i++) {
      this.debris.push({
        id: this.nextEntityId++,
        kind: "cube",
        color,
        x,
        y,
        z,
        vx: (this.rand() - 0.5) * 18,
        vy: (this.rand() - 0.5) * 10,
        vz: (this.rand() - 0.5) * 18,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        spinX: (this.rand() - 0.5) * 12,
        spinY: (this.rand() - 0.5) * 12,
        spinZ: (this.rand() - 0.5) * 12,
        scale: 0.25 + this.rand() * 0.25,
        ttl: 0.55 + this.rand() * 0.4,
      });
    }
  }

  private spawnAsteroid(zOffset?: number) {
    if (this.asteroids.length >= MAX_ASTEROIDS) return;
    const radius = 0.85 + this.rand() * 1.25;
    const hp = radius > 1.55 ? 3 : radius > 1.15 ? 2 : 1;
    const spawnZ =
      zOffset !== undefined ? this.z + zOffset : this.z - 62 - this.rand() * 26;
    const spawnX = (this.rand() - 0.5) * CORRIDOR_HALF_WIDTH * 1.9;
    this.asteroids.push({
      id: this.nextEntityId++,
      x: spawnX,
      y: (this.rand() - 0.5) * 0.4,
      z: spawnZ,
      vx: (this.rand() - 0.5) * 3.5,
      vz: 2.5 + this.rand() * 5.5,
      radius,
      hp,
      maxHp: hp,
      rotX: this.rand() * Math.PI * 2,
      rotY: this.rand() * Math.PI * 2,
      spinX: (this.rand() - 0.5) * 2.2,
      spinY: (this.rand() - 0.5) * 2.2,
      hitFlash: 0,
    });
  }

  /**
   * Damages a specific live part on the ship; if destroyed, shears off any
   * newly disconnected wings/modules via `@blocks/core`'s `analyzeShip`.
   */
  damagePart(partId: string, amount = 1) {
    const live = this.liveParts.get(partId);
    if (!live || this.status !== "flying") return;

    live.hp -= amount;
    live.hitFlash = 0.22;
    this.cameraShake = Math.min(1, this.cameraShake + 0.35);

    if (live.hp > 0) {
      this.events.onPartHit?.();
      return;
    }

    const detachments: PartDetachedEvent[] = [];
    const detach = (piece: LiveShipPart, cause: PartDetachedEvent["cause"]) => {
      this.liveParts.delete(piece.id);
      const chunk = this.spawnPartDebris(piece.part, piece.localPos);
      detachments.push({
        type: "partDetached",
        partId: piece.id,
        cause,
        position: [chunk.x, chunk.y, chunk.z],
        quaternion: new Quaternion().setFromEuler(new Euler(chunk.rotX, chunk.rotY, chunk.rotZ)).toArray(),
      });
    };

    detach(live, "damage");
    const [wx, wy, wz] = this.localToWorld(live.localPos);
    this.spawnSparks(wx, wy, wz, "#F97316", 6);

    // Re-run core connectivity graph to shear off orphaned wings/thrusters!
    this.recomputeDiagnostics();

    if (!this.diagnostics.hasCore) {
      // Cockpit destroyed — explode remaining parts
      for (const remaining of this.liveParts.values()) {
        detach(remaining, "loss_of_support");
      }
      this.partsLost += detachments.length;
      this.status = "destroyed";
      this.cameraShake = 1;
      this.events.onPartsDetached?.(detachments);
      this.events.onShipDestroyed?.();
      return;
    }

    for (const detachedId of this.diagnostics.detachedIds) {
      const detached = this.liveParts.get(detachedId);
      if (!detached) continue;
      detach(detached, "loss_of_support");
    }

    this.partsLost += detachments.length;
    this.recomputeDiagnostics();
    this.events.onPartsDetached?.(detachments);
  }

  private fireBlasters() {
    const blocked = new Set(this.diagnostics.blockedMuzzleIds);
    let fired = false;

    for (const live of this.liveParts.values()) {
      const def = getPartDefinition(live.part.kind);
      if (!def.ship?.firepower || blocked.has(live.id)) continue;

      const muzzleLocalDir = rotateVectorByQuarterTurn(
        [0, 0, -1],
        live.part.rotation
      );
      const muzzlePos: Position = [
        live.localPos[0] + muzzleLocalDir[0] * 0.75,
        live.localPos[1] + muzzleLocalDir[1] * 0.75,
        live.localPos[2] + muzzleLocalDir[2] * 0.75,
      ];
      const [wx, wy, wz] = this.localToWorld(muzzlePos);

      // Rotate local muzzle direction into world XZ
      const cos = Math.cos(this.yaw);
      const sin = Math.sin(this.yaw);
      const dirX = muzzleLocalDir[0] * cos + muzzleLocalDir[2] * sin;
      const dirZ = -muzzleLocalDir[0] * sin + muzzleLocalDir[2] * cos;

      this.lasers.push({
        id: this.nextEntityId++,
        x: wx,
        y: wy,
        z: wz,
        vx: dirX * LASER_SPEED + this.vx * 0.35,
        vz: dirZ * LASER_SPEED + this.vz * 0.35,
        yaw: this.yaw,
        ttl: 1.5,
      });
      fired = true;
    }

    if (fired) {
      this.laserCooldown = LASER_COOLDOWN;
      this.events.onLaser?.();
    }
  }

  get snapshot(): ShipFlightSnapshot {
    return {
      status: this.status,
      x: this.x,
      z: this.z,
      vx: this.vx,
      vz: this.vz,
      yaw: this.yaw,
      angularVelocity: this.angularVelocity,
      visualRoll: this.visualRoll,
      boosting: this.boosting,
      distance: this.distance,
      score: this.score,
      asteroidsDestroyed: this.asteroidsDestroyed,
      partsLost: this.partsLost,
      elapsed: this.elapsed,
      cameraShake: this.cameraShake,
      livePartCount: this.liveParts.size,
    };
  }

  dispose(): void {
    this.lasers.length = 0;
    this.asteroids.length = 0;
    this.debris.length = 0;
  }

  step(
    rawDt: number,
    input: FlightInput = EMPTY_FLIGHT_INPUT
  ): ShipFlightSnapshot {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.elapsed += dt;
    this.cameraShake = Math.max(0, this.cameraShake - dt * 2.8);

    // Update debris even after destruction
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]!;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.rotX += d.spinX * dt;
      d.rotY += d.spinY * dt;
      d.rotZ += d.spinZ * dt;
      d.ttl -= dt;
      if (d.ttl <= 0) {
        this.debris.splice(i, 1);
      }
    }

    if (this.status === "flying") {
      const mass = Math.max(1, this.diagnostics.totalMass);
      const thrust = this.diagnostics.totalThrust;
      const turnTorque = Math.max(4, this.diagnostics.totalTurnTorque);

      const throttle = Math.min(1, Math.max(0, input.boost));
      this.boosting = throttle > 0.1 && thrust > 0;

      // Forward unit vector along ship yaw (-Z at yaw=0)
      const fwdX = -Math.sin(this.yaw);
      const fwdZ = -Math.cos(this.yaw);

      // Gentle auto-cruise + strong boost acceleration
      const baseCruiseAccel = 4.5 + Math.min(6, thrust * 0.18);
      const boostAccel = (thrust / mass) * 1.9 * throttle;
      const totalAccel = baseCruiseAccel + boostAccel;

      this.vx += fwdX * totalAccel * dt;
      this.vz += fwdZ * totalAccel * dt;

      // Steering torque + real off-center thruster imbalance torque!
      const steerInput = Math.max(-1, Math.min(1, input.steer));
      const turnRate = (turnTorque / Math.sqrt(mass)) * 0.42;
      const imbalanceTorque =
        this.diagnostics.thrustImbalance * (0.28 + throttle * 0.75) * 0.45;
      const targetAngVel = -steerInput * turnRate + imbalanceTorque;
      this.angularVelocity += (targetAngVel - this.angularVelocity) * Math.min(1, dt * 8);
      this.yaw += this.angularVelocity * dt;
      // Keep yaw within a comfortable forward cone (-75°..+75°) so chase cam stays intuitive
      this.yaw = Math.max(-1.25, Math.min(1.25, this.yaw));

      // Juicy banking roll
      const targetRoll = -steerInput * 0.38;
      this.visualRoll += (targetRoll - this.visualRoll) * Math.min(1, dt * 9);

      // Smooth arcade space drag
      const drag = Math.exp(-1.25 * dt);
      this.vx *= drag;
      this.vz *= drag;

      // Clamp max speed
      const speed = Math.hypot(this.vx, this.vz);
      const maxSpeed = 14 + Math.min(26, (thrust / mass) * 2.4);
      if (speed > maxSpeed) {
        this.vx = (this.vx / speed) * maxSpeed;
        this.vz = (this.vz / speed) * maxSpeed;
      }

      const prevZ = this.z;
      this.x += this.vx * dt;
      this.z += this.vz * dt;

      // Soft corridor edges
      if (this.x < -CORRIDOR_HALF_WIDTH) {
        this.x = -CORRIDOR_HALF_WIDTH;
        this.vx = Math.abs(this.vx) * 0.4;
      } else if (this.x > CORRIDOR_HALF_WIDTH) {
        this.x = CORRIDOR_HALF_WIDTH;
        this.vx = -Math.abs(this.vx) * 0.4;
      }

      if (this.z < prevZ) {
        const dz = prevZ - this.z;
        this.distance += dz;
        this.score += dz * 2;
      }

      // Decay hit flashes
      for (const live of this.liveParts.values()) {
        if (live.hitFlash > 0) {
          live.hitFlash = Math.max(0, live.hitFlash - dt);
        }
      }

      // Fire blasters
      this.laserCooldown = Math.max(0, this.laserCooldown - dt);
      if (input.fire && this.laserCooldown <= 0) {
        this.fireBlasters();
      }
    }

    // Update lasers
    for (let i = this.lasers.length - 1; i >= 0; i--) {
      const bolt = this.lasers[i]!;
      bolt.x += bolt.vx * dt;
      bolt.z += bolt.vz * dt;
      bolt.ttl -= dt;
      if (bolt.ttl <= 0) {
        this.lasers.splice(i, 1);
      }
    }

    // Spawn incoming asteroids
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.status === "flying") {
      this.spawnAsteroid();
      // Gently ramp intensity with distance
      const difficulty = Math.min(0.45, this.distance / 1800);
      this.spawnTimer = Math.max(0.24, 0.72 - difficulty);
    }

    // Update asteroids & resolve collisions
    for (let i = this.asteroids.length - 1; i >= 0; i--) {
      const ast = this.asteroids[i]!;
      ast.x += ast.vx * dt;
      ast.z += ast.vz * dt;
      ast.rotX += ast.spinX * dt;
      ast.rotY += ast.spinY * dt;
      if (ast.hitFlash > 0) ast.hitFlash = Math.max(0, ast.hitFlash - dt);

      // Cull asteroids far behind the ship
      if (ast.z > this.z + 24) {
        this.asteroids.splice(i, 1);
        continue;
      }

      // 1) Laser vs Asteroid
      let destroyed = false;
      for (let j = this.lasers.length - 1; j >= 0; j--) {
        const bolt = this.lasers[j]!;
        const dx = bolt.x - ast.x;
        const dz = bolt.z - ast.z;
        const hitR = ast.radius + 0.45;
        if (dx * dx + dz * dz <= hitR * hitR) {
          this.lasers.splice(j, 1);
          ast.hp -= 1;
          ast.hitFlash = 0.14;
          this.spawnSparks(bolt.x, bolt.y, bolt.z, "#FACC15", 4);
          if (ast.hp <= 0) {
            this.spawnSparks(ast.x, ast.y, ast.z, "#94A3B8", 8);
            this.asteroids.splice(i, 1);
            this.asteroidsDestroyed += 1;
            this.score += 100;
            this.events.onAsteroidDestroy?.();
            destroyed = true;
          }
          break;
        }
      }
      if (destroyed) continue;

      // 2) Ship Parts vs Asteroid
      if (this.status === "flying") {
        let hitPartId: string | null = null;
        let hitPartKind = "";
        for (const live of this.liveParts.values()) {
          const [wx, , wz] = this.localToWorld(live.localPos);
          const dx = wx - ast.x;
          const dz = wz - ast.z;
          const hitR = ast.radius + 0.55;
          if (dx * dx + dz * dz <= hitR * hitR) {
            hitPartId = live.id;
            hitPartKind = live.part.kind;
            break;
          }
        }

        if (hitPartId) {
          const damage = ast.radius > 1.5 ? 2 : 1;
          this.damagePart(hitPartId, damage);

          // Bounce/shatter the asteroid
          this.spawnSparks(
            ast.x,
            ast.y,
            ast.z,
            hitPartKind === "shield" ? "#22D3EE" : "#94A3B8",
            7
          );
          this.asteroids.splice(i, 1);

          // Knockback impulse on ship
          const pushX = this.x - ast.x;
          const norm = Math.max(0.5, Math.abs(pushX));
          this.vx += (pushX / norm) * 6.5;
          this.vz = Math.min(this.vz + 4, -2);
        }
      }
    }

    return this.snapshot;
  }
}
