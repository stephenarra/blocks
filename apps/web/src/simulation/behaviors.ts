import * as THREE from "three";
import {
  createRegistry,
  DEFAULT_PART_KIND,
  getPartSensorConfig,
  rotateVectorByQuarterTurn,
  type QuarterTurn,
} from "@blocks/core";
import type { PartBehavior, SimulationPartContext } from "./types";

const readParam = (
  ctx: SimulationPartContext,
  key: string,
  fallback: unknown
): unknown => {
  if (ctx.config && key in ctx.config && ctx.config[key] !== undefined) {
    return ctx.config[key];
  }
  if (
    ctx.part.props &&
    key in ctx.part.props &&
    ctx.part.props[key] !== undefined
  ) {
    return ctx.part.props[key];
  }
  return fallback;
};

interface PatrolState {
  heading: number;
  elapsed: number;
  stuckTime: number;
}

const createPatrolBehavior = (): PartBehavior => {
  const states = new WeakMap<object, PatrolState>();

  const getState = (part: object, indexSeed: number): PatrolState => {
    let st = states.get(part);
    if (!st) {
      st = {
        heading: ((indexSeed * 1.618) % 1) * Math.PI * 2,
        elapsed: 0,
        stuckTime: 0,
      };
      states.set(part, st);
    }
    return st;
  };

  return {
    kind: "patrol",
    onTick: (dt, _input, ctx) => {
      const seed =
        Math.abs(ctx.part.position[0] * 13 + ctx.part.position[2] * 31) + 1;
      const st = getState(ctx.part, seed);
      const speed = Number(readParam(ctx, "speed", 4.5)) || 4.5;
      const turnInterval = Number(readParam(ctx, "turnInterval", 2.4)) || 2.4;

      st.elapsed += dt;
      const [vx, vy, vz] = ctx.getLinvel();
      const horizSpeed = Math.hypot(vx, vz);

      if (horizSpeed < speed * 0.25) {
        st.stuckTime += dt;
      } else {
        st.stuckTime = 0;
      }

      if (st.elapsed >= turnInterval || st.stuckTime > 0.35) {
        st.elapsed = 0;
        st.stuckTime = 0;
        // Turn by ~110 degrees so the bot explores the arena organically
        st.heading = (st.heading + Math.PI * 0.62) % (Math.PI * 2);
      }

      const targetVx = Math.cos(st.heading) * speed;
      const targetVz = Math.sin(st.heading) * speed;
      ctx.setLinvel([targetVx, vy, targetVz]);
    },
  };
};

const createBumperBehavior = (): PartBehavior => {
  const cooldowns = new WeakMap<object, Map<string, number>>();

  return {
    kind: "bumper",
    onTick: (dt, _input, ctx) => {
      let map = cooldowns.get(ctx.part);
      if (!map) {
        map = new Map<string, number>();
        cooldowns.set(ctx.part, map);
      }
      for (const [id, remaining] of map.entries()) {
        if (remaining <= dt) {
          map.delete(id);
        } else {
          map.set(id, remaining - dt);
        }
      }

      const boost = Number(readParam(ctx, "bounceBoost", 12)) || 12;
      const radius = Number(readParam(ctx, "radius", 1.45)) || 1.45;
      const [bx, by, bz] = ctx.getTranslation();
      const nearby = ctx.queryNearbyBodies(radius);

      for (const other of nearby) {
        if (other.physicsMode !== "dynamic" || map.has(other.id)) continue;
        const dx = other.position[0] - bx;
        const dy = Math.max(0.25, other.position[1] - by);
        const dz = other.position[2] - bz;
        const len = Math.hypot(dx, dy, dz) || 1;
        other.applyImpulse([
          (dx / len) * boost,
          (dy / len) * boost * 0.5 + 2.5,
          (dz / len) * boost,
        ]);
        map.set(other.id, 0.28);
      }
    },
  };
};

const createTurretBehavior = (): PartBehavior => {
  const timers = new WeakMap<object, number>();

  return {
    kind: "turret",
    onTick: (dt, _input, ctx) => {
      const needsSignal = readParam(ctx, "needsSignal", false) === true;
      if (needsSignal && !ctx.isSignaled()) return;

      const rawFireRate = Number(readParam(ctx, "fireRate", 0.9));
      const fireRate = rawFireRate > 0 ? rawFireRate : 0.9;
      const interval = 1 / fireRate;

      const nextTimer = (timers.get(ctx.part) ?? 0) + dt;
      if (nextTimer < interval) {
        timers.set(ctx.part, nextTimer);
        return;
      }

      const radius = Number(readParam(ctx, "pulseRadius", 7)) || 7;
      const force = Number(readParam(ctx, "pulseForce", 11)) || 11;

      const [tx, ty, tz] = ctx.getTranslation();
      const nearby = ctx
        .queryNearbyBodies(radius)
        .filter((b) => b.physicsMode === "dynamic");
      if (nearby.length === 0) return;

      // Target the closest dynamic body and fire a defensive kinetic pulse
      nearby.sort((a, b) => {
        const da =
          (a.position[0] - tx) ** 2 +
          (a.position[1] - ty) ** 2 +
          (a.position[2] - tz) ** 2;
        const db =
          (b.position[0] - tx) ** 2 +
          (b.position[1] - ty) ** 2 +
          (b.position[2] - tz) ** 2;
        return da - db;
      });

      const target = nearby[0]!;
      const dx = target.position[0] - tx;
      const dy = Math.max(0.2, target.position[1] - ty);
      const dz = target.position[2] - tz;
      const len = Math.hypot(dx, dy, dz) || 1;

      target.applyImpulse([
        (dx / len) * force,
        (dy / len) * force * 0.45 + 2,
        (dz / len) * force,
      ]);
      timers.set(ctx.part, 0);
    },
  };
};

const createThrusterBehavior = (): PartBehavior => ({
  kind: "thruster",
  onTick: (dt, _input, ctx) => {
    // Switch-powered by default so rockets wait on the pad until activated via a Switch/Wire
    const needsSignal = readParam(ctx, "needsSignal", true) !== false;
    if (needsSignal && !ctx.isSignaled()) return;

    const thrustForce = Number(readParam(ctx, "thrustForce", 22)) || 22;
    const rawDir = readParam(ctx, "thrustDir", [0, 1, 0]);
    const dirArr = Array.isArray(rawDir) ? (rawDir as number[]) : [0, 1, 0];
    const dx = Number(dirArr[0]) || 0;
    const dy = Number(dirArr[1]) || 0;
    const dz = Number(dirArr[2]) || 0;
    const len = Math.hypot(dx, dy, dz) || 1;
    const nx = dx / len;
    const ny = dy / len;
    const nz = dz / len;

    // For mostly-horizontal vehicle boosters, drive target velocity cleanly past Rapier's
    // floor static-friction threshold so multi-part cars launch smoothly on frame 1.
    if (Math.hypot(nx, nz) > 0.5) {
      const [vx, vy, vz] = ctx.getLinvel();
      const maxSpeed = Math.min(18, Math.max(6, thrustForce * 0.04));
      const alongDir = vx * nx + vz * nz;
      const nextSpeed = Math.min(
        maxSpeed,
        Math.max(4.5, alongDir) + 14 * dt
      );
      ctx.setLinvel([nx * nextSpeed, vy, nz * nextSpeed]);
    } else {
      ctx.applyImpulse([
        nx * thrustForce * dt,
        ny * thrustForce * dt,
        nz * thrustForce * dt,
      ]);
    }
  },
});

const createWheelBehavior = (): PartBehavior => ({
  kind: "wheel",
  onTick: (dt, input, ctx) => {
    if (Math.abs(input.moveY) < 0.05 && Math.abs(input.moveX) < 0.05) return;
    const driveSpeed = Number(readParam(ctx, "driveSpeed", 10)) || 10;
    const [vx, vy, vz] = ctx.getLinvel();
    const targetVx = vx + input.moveX * driveSpeed * dt * 2.5;
    const targetVz = vz - input.moveY * driveSpeed * dt * 2.5;
    const clampedVx = Math.max(-driveSpeed, Math.min(driveSpeed, targetVx));
    const clampedVz = Math.max(-driveSpeed, Math.min(driveSpeed, targetVz));
    ctx.setLinvel([clampedVx, vy, clampedVz]);
  },
});

const sensorTempQuat = new THREE.Quaternion();
const sensorTempVec = new THREE.Vector3();

const createSensorBehavior = (): PartBehavior => ({
  kind: "sensor",
  onTick: (_dt, _input, ctx) => {
    const cfg = getPartSensorConfig(ctx.part);
    const sensorKind = String(readParam(ctx, "sensorKind", ctx.part.kind));
    const [bx, by, bz] = ctx.getTranslation();
    const [qx, qy, qz, qw] = ctx.getRotation();
    sensorTempQuat.set(qx, qy, qz, qw);

    // Tilt sensor: triggers when body up-vector tilts beyond tiltAngleDeg from world +Y
    if (sensorKind === "tilt_sensor") {
      const thresholdDeg = Number(readParam(ctx, "tiltAngleDeg", cfg.tiltAngleDeg)) || 25;
      sensorTempVec.set(0, 1, 0).applyQuaternion(sensorTempQuat).normalize();
      const cosAngle = Math.max(-1, Math.min(1, sensorTempVec.y));
      const tiltDeg = (Math.acos(cosAngle) * 180) / Math.PI;
      ctx.emitSignal(tiltDeg >= thresholdDeg);
      return;
    }

    // Altitude sensor: triggers when world Y >= altitudeY
    if (sensorKind === "altitude_sensor") {
      const altitudeY = Number(readParam(ctx, "altitudeY", cfg.altitudeY));
      const worldY = by + ctx.part.localPosition[1];
      ctx.emitSignal(worldY >= altitudeY);
      return;
    }

    // Proximity / Touch / Pressure Plate detection with target & FOV cone filtering
    const range =
      Number(readParam(ctx, "range", readParam(ctx, "triggerRadius", cfg.range))) ||
      cfg.range;
    const fov = Number(readParam(ctx, "fov", cfg.fov)) || cfg.fov;
    const target = String(readParam(ctx, "target", cfg.target));

    if (target === "ground") {
      const worldY = by + ctx.part.localPosition[1];
      ctx.emitSignal(worldY <= range - 0.5);
      return;
    }

    const localForward = rotateVectorByQuarterTurn(
      [0, 0, -1],
      ctx.part.rotation as QuarterTurn
    );
    sensorTempVec
      .set(localForward[0], localForward[1], localForward[2])
      .applyQuaternion(sensorTempQuat)
      .normalize();
    const fx = sensorTempVec.x;
    const fy = sensorTempVec.y;
    const fz = sensorTempVec.z;

    const halfFovCos =
      fov >= 355 ? -1 : Math.cos(((fov * 0.5) * Math.PI) / 180);

    const nearby = ctx.queryNearbyBodies(range);
    const detected = nearby.some((b) => {
      if (target === "rival" && b.physicsMode !== "dynamic") return false;
      if (target === "wall" && b.physicsMode !== "static") return false;
      if (target === "any" && b.physicsMode !== "dynamic") {
        // Preserve backward compatibility: pressure_plate / touch_bumper detect dynamic bodies
        if (sensorKind === "pressure_plate") return false;
      }

      if (halfFovCos <= -0.99) return true;
      const dx = b.position[0] - bx;
      const dy = b.position[1] - by;
      const dz = b.position[2] - bz;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 0.001) return true;
      const dot = (dx * fx + dy * fy + dz * fz) / dist;
      return dot >= halfFovCos;
    });

    ctx.emitSignal(detected);
  },
});

const createSwitchBehavior = (): PartBehavior => ({
  kind: "switch",
  onTick: (_dt, _input, ctx) => {
    ctx.emitSignal(ctx.isToggled());
  },
});

const createLauncherBehavior = (): PartBehavior => {
  const cooldowns = new WeakMap<object, number>();
  return {
    kind: "launcher",
    onTick: (dt, _input, ctx) => {
      const cd = Math.max(0, (cooldowns.get(ctx.part) ?? 0) - dt);
      cooldowns.set(ctx.part, cd);
      if (cd > 0 || !ctx.isSignaled()) return;

      const force = Number(readParam(ctx, "launchForce", 15)) || 15;
      const nearby = ctx
        .queryNearbyBodies(2.6)
        .filter((b) => b.physicsMode === "dynamic");
      if (nearby.length === 0) return;

      for (const other of nearby) {
        other.applyImpulse([force * 0.6, force * 0.85, 0]);
      }
      cooldowns.set(ctx.part, 0.45);
    },
  };
};

const createSpawnerBehavior = (): PartBehavior => {
  const prevSignaled = new WeakMap<object, boolean>();
  const cooldowns = new WeakMap<object, number>();
  const colors = ["#F97316", "#A855F7", "#22C55E", "#38BDF8", "#F43F5E"];
  let colorIdx = 0;

  return {
    kind: "spawner",
    onTick: (dt, _input, ctx) => {
      const cd = Math.max(0, (cooldowns.get(ctx.part) ?? 0) - dt);
      cooldowns.set(ctx.part, cd);

      const signaled = ctx.isSignaled();
      const wasSignaled = prevSignaled.get(ctx.part) ?? false;
      prevSignaled.set(ctx.part, signaled);

      if (signaled && !wasSignaled && cd <= 0) {
        const [x, y, z] = ctx.getTranslation();
        const color = colors[colorIdx % colors.length]!;
        colorIdx += 1;
        const spawnKind =
          readParam(ctx, "spawnKind", "sphere") === "patrol_bot"
            ? "patrol_bot"
            : "sphere";
        ctx.spawnLiveBody(spawnKind, [x, Math.max(0.5, y - 0.9), z], color);
        cooldowns.set(ctx.part, 0.4);
      }
    },
  };
};

const createLogicGateBehavior = (): PartBehavior => ({
  kind: "logic_gate",
  onTick: (_dt, _input, ctx) => {
    const gate = String(readParam(ctx, "gate", "and")).toLowerCase();
    if (gate === "or") {
      ctx.emitSignal(ctx.getInputSignals().active > 0);
      return;
    }
    if (gate === "not") {
      ctx.emitSignal(!ctx.isSignaled());
      return;
    }
    if (gate === "xor") {
      ctx.emitSignal(ctx.getInputSignals().active % 2 === 1);
      return;
    }
    // Default: AND — HIGH when all connected inputs are HIGH (and at least 2 inputs)
    const sig = ctx.getInputSignals();
    const required = Math.max(2, sig.total);
    ctx.emitSignal(sig.total > 0 && sig.active >= required);
  },
});

const createClockBehavior = (): PartBehavior => {
  const clocks = new WeakMap<object, number>();
  return {
    kind: "clock",
    onTick: (dt, _input, ctx) => {
      const rawFreq = Number(readParam(ctx, "frequency", 1));
      const freq = rawFreq > 0 ? rawFreq : 1;
      const period = 1 / freq;
      const elapsed = ((clocks.get(ctx.part) ?? 0) + dt) % period;
      clocks.set(ctx.part, elapsed);
      ctx.emitSignal(elapsed < period * 0.5);
    },
  };
};

const createDelayBehavior = (): PartBehavior => {
  const queues = new WeakMap<
    object,
    {
      time: number;
      events: Array<{ at: number; value: boolean }>;
      lastIn: boolean;
      out: boolean;
    }
  >();
  return {
    kind: "delay",
    onTick: (dt, _input, ctx) => {
      const rawDelay = Number(readParam(ctx, "delaySec", 0.5));
      const delaySec = rawDelay >= 0 ? rawDelay : 0.5;
      let st = queues.get(ctx.part);
      if (!st) {
        st = { time: 0, events: [], lastIn: false, out: false };
        queues.set(ctx.part, st);
      }
      st.time += dt;
      const currentIn = ctx.isSignaled();
      if (currentIn !== st.lastIn) {
        st.lastIn = currentIn;
        st.events.push({ at: st.time + delaySec, value: currentIn });
      }
      while (st.events.length > 0 && st.events[0]!.at <= st.time) {
        st.out = st.events.shift()!.value;
      }
      ctx.emitSignal(st.out);
    },
  };
};

const createPistonBehavior = (): PartBehavior => {
  const cooldowns = new WeakMap<object, number>();
  return {
    kind: "piston",
    onTick: (dt, _input, ctx) => {
      const cd = Math.max(0, (cooldowns.get(ctx.part) ?? 0) - dt);
      cooldowns.set(ctx.part, cd);
      if (cd > 0 || !ctx.isSignaled()) return;

      const pushForce = Number(readParam(ctx, "pushForce", 14)) || 14;
      const rawDir = readParam(ctx, "pushDir", [0, 1, 0]);
      const dirArr = Array.isArray(rawDir) ? (rawDir as number[]) : [0, 1, 0];
      const dx = Number(dirArr[0]) || 0;
      const dy = Number(dirArr[1]) || 0;
      const dz = Number(dirArr[2]) || 0;
      const len = Math.hypot(dx, dy, dz) || 1;
      const nearby = ctx
        .queryNearbyBodies(2.4)
        .filter((b) => b.physicsMode === "dynamic");
      if (nearby.length === 0) return;

      for (const other of nearby) {
        other.applyImpulse([
          (dx / len) * pushForce,
          (dy / len) * pushForce,
          (dz / len) * pushForce,
        ]);
      }
      cooldowns.set(ctx.part, 0.35);
    },
  };
};

const createSpinnerBehavior = (): PartBehavior => ({
  kind: "spinner",
  onTick: (dt, _input, ctx) => {
    const needsSignal = readParam(ctx, "needsSignal", true) !== false;
    if (needsSignal && !ctx.isSignaled()) return;

    const spinTorque = Number(readParam(ctx, "spinTorque", 12)) || 12;
    const axis = String(readParam(ctx, "axis", "y")).toLowerCase();

    // Spin own rigid body if dynamic, and impart tangential swirl to nearby dynamic bodies
    if (axis === "x") {
      ctx.applyTorqueImpulse([spinTorque * dt, 0, 0]);
    } else if (axis === "z") {
      ctx.applyTorqueImpulse([0, 0, spinTorque * dt]);
    } else {
      ctx.applyTorqueImpulse([0, spinTorque * dt, 0]);
    }

    const [mx, , mz] = ctx.getTranslation();
    const nearby = ctx
      .queryNearbyBodies(2.4)
      .filter((b) => b.physicsMode === "dynamic");
    for (const other of nearby) {
      const dx = other.position[0] - mx;
      const dz = other.position[2] - mz;
      const dist = Math.hypot(dx, dz) || 1;
      // Tangential impulse around Y axis
      other.applyImpulse([
        (-dz / dist) * spinTorque * dt * 1.4,
        0,
        (dx / dist) * spinTorque * dt * 1.4,
      ]);
    }
  },
});

const createWingBehavior = (): PartBehavior => ({
  kind: "wing",
  onTick: (dt, input, ctx) => {
    const liftCoeff = Number(readParam(ctx, "liftCoeff", 1.8)) || 1.8;
    const [vx, vy, vz] = ctx.getLinvel();
    const horizSpeed = Math.hypot(vx, vz);
    if (horizSpeed < 0.8) return;
    // Aerodynamic lift proportional to forward airspeed + gentle glide damping
    const lift = Math.min(28, horizSpeed * liftCoeff) - vy * 1.4;
    ctx.applyImpulse([0, lift * dt, 0]);
    if (input.moveX !== 0) {
      ctx.applyTorqueImpulse([0, -input.moveX * 6 * dt, 0]);
    }
  },
});

const createFloatBehavior = (): PartBehavior => ({
  kind: "float",
  onTick: () => {
    // Buoyancy force is applied cleanly per-part in SimulationRuntime's water-plane pass
  },
});

const createFanBehavior = (): PartBehavior => ({
  kind: "fan",
  onTick: (dt, _input, ctx) => {
    const needsSignal = readParam(ctx, "needsSignal", false) === true;
    if (needsSignal && !ctx.isSignaled()) return;
    const force = Number(readParam(ctx, "force", 22)) || 22;
    const range = Number(readParam(ctx, "range", 9)) || 9;
    const [fx, fy, fz] = ctx.getTranslation();
    // Default blow direction is local -Z rotated by the part's quarter-turn
    const ry = ((ctx.part.rotation?.[1] ?? 0) * Math.PI) / 2;
    const dirX = -Math.sin(ry);
    const dirZ = -Math.cos(ry);
    const nearby = ctx
      .queryNearbyBodies(range)
      .filter((b) => b.physicsMode === "dynamic");
    for (const other of nearby) {
      const dx = other.position[0] - fx;
      const dy = other.position[1] - fy;
      const dz = other.position[2] - fz;
      const along = dx * dirX + dz * dirZ;
      const lateral = Math.hypot(dx - dirX * along, dz - dirZ * along);
      if (along > -0.5 && along < range && lateral < 2.2 && Math.abs(dy) < 2.5) {
        const falloff = Math.max(0.2, 1 - along / range);
        other.applyImpulse([
          dirX * force * falloff * dt,
          force * 0.12 * falloff * dt,
          dirZ * force * falloff * dt,
        ]);
      }
    }
  },
});

const createSawbladeBehavior = (): PartBehavior => {
  const cooldowns = new WeakMap<object, Map<string, number>>();
  return {
    kind: "sawblade",
    onTick: (dt, _input, ctx) => {
      let map = cooldowns.get(ctx.part);
      if (!map) {
        map = new Map<string, number>();
        cooldowns.set(ctx.part, map);
      }
      for (const [id, remaining] of map.entries()) {
        if (remaining <= dt) map.delete(id);
        else map.set(id, remaining - dt);
      }

      const shearForce = Number(readParam(ctx, "shearForce", 18)) || 18;
      const knockback = Number(readParam(ctx, "knockback", 12)) || 12;
      const radius = Number(readParam(ctx, "radius", 1.55)) || 1.55;
      const [sx, sy, sz] = ctx.getTranslation();
      const nearby = ctx
        .queryNearbyBodies(radius)
        .filter((b) => b.physicsMode === "dynamic");

      for (const other of nearby) {
        if (map.has(other.id)) continue;
        const dx = other.position[0] - sx;
        const dy = Math.max(0.2, other.position[1] - sy);
        const dz = other.position[2] - sz;
        const dist = Math.hypot(dx, dy, dz) || 1;
        // Combine radial knockback with high-RPM tangential shear
        const tanX = -dz / dist;
        const tanZ = dx / dist;
        other.applyImpulse([
          (dx / dist) * knockback + tanX * shearForce,
          (dy / dist) * knockback * 0.45 + 3.0,
          (dz / dist) * knockback + tanZ * shearForce,
        ]);
        map.set(other.id, 0.25);
      }
    },
  };
};

const createFlipperBehavior = (): PartBehavior => {
  const cooldowns = new WeakMap<object, number>();
  return {
    kind: "flipper",
    onTick: (dt, input, ctx) => {
      const cd = Math.max(0, (cooldowns.get(ctx.part) ?? 0) - dt);
      cooldowns.set(ctx.part, cd);
      const needsSignal = readParam(ctx, "needsSignal", false) === true;
      if (needsSignal && !ctx.isSignaled() && !input.jump) return;
      if (cd > 0) return;

      const flipForce = Number(readParam(ctx, "flipForce", 19)) || 19;
      const radius = Number(readParam(ctx, "radius", 1.8)) || 1.8;
      const cooldownSec = Number(readParam(ctx, "cooldownSec", 0.9)) || 0.9;
      const [fx, , fz] = ctx.getTranslation();
      const ry = ((ctx.part.rotation?.[1] ?? 0) * Math.PI) / 2;
      const fwdX = -Math.sin(ry);
      const fwdZ = -Math.cos(ry);

      const nearby = ctx
        .queryNearbyBodies(radius)
        .filter((b) => b.physicsMode === "dynamic");
      if (nearby.length === 0) return;

      for (const other of nearby) {
        const dx = other.position[0] - fx;
        const dz = other.position[2] - fz;
        const len = Math.hypot(dx, dz) || 1;
        other.applyImpulse([
          (fwdX * 0.5 + (dx / len) * 0.3) * flipForce * 0.45,
          flipForce,
          (fwdZ * 0.5 + (dz / len) * 0.3) * flipForce * 0.45,
        ]);
      }
      cooldowns.set(ctx.part, cooldownSec);
    },
  };
};

const createDrillBehavior = (): PartBehavior => {
  const cooldowns = new WeakMap<object, Map<string, number>>();
  return {
    kind: "drill",
    onTick: (dt, _input, ctx) => {
      let map = cooldowns.get(ctx.part);
      if (!map) {
        map = new Map<string, number>();
        cooldowns.set(ctx.part, map);
      }
      for (const [id, remaining] of map.entries()) {
        if (remaining <= dt) map.delete(id);
        else map.set(id, remaining - dt);
      }

      const drillForce = Number(readParam(ctx, "drillForce", 15)) || 15;
      const radius = Number(readParam(ctx, "radius", 1.5)) || 1.5;
      const [dx0, dy0, dz0] = ctx.getTranslation();
      const ry = ((ctx.part.rotation?.[1] ?? 0) * Math.PI) / 2;
      const fwdX = -Math.sin(ry);
      const fwdZ = -Math.cos(ry);

      const nearby = ctx
        .queryNearbyBodies(radius)
        .filter((b) => b.physicsMode === "dynamic");
      for (const other of nearby) {
        if (map.has(other.id)) continue;
        const rx = other.position[0] - dx0;
        const ryDiff = Math.max(0.15, other.position[1] - dy0);
        const rz = other.position[2] - dz0;
        const len = Math.hypot(rx, ryDiff, rz) || 1;
        other.applyImpulse([
          (fwdX * 0.65 + (rx / len) * 0.55) * drillForce,
          2.2,
          (fwdZ * 0.65 + (rz / len) * 0.55) * drillForce,
        ]);
        map.set(other.id, 0.22);
      }
    },
  };
};

const BUILTIN_BEHAVIOR_EXECUTORS: readonly PartBehavior[] = [
  { kind: DEFAULT_PART_KIND },
  createPatrolBehavior(),
  createSpinnerBehavior(),
  createThrusterBehavior(),
  createWheelBehavior(),
  createWingBehavior(),
  createFloatBehavior(),
  createFanBehavior(),
  createBumperBehavior(),
  createTurretBehavior(),
  createSawbladeBehavior(),
  createFlipperBehavior(),
  createDrillBehavior(),
  createSensorBehavior(),
  createSwitchBehavior(),
  createLauncherBehavior(),
  createSpawnerBehavior(),
  createLogicGateBehavior(),
  createClockBehavior(),
  createDelayBehavior(),
  createPistonBehavior(),
];

/** Maps legacy PartKind identifiers to their canonical composable Behavior type */
const LEGACY_PART_KIND_BEHAVIOR_ALIAS: Record<string, string> = {
  patrol_bot: "patrol",
  motor: "spinner",
  pressure_plate: "sensor",
  proximity_eye: "sensor",
  touch_bumper: "sensor",
  tilt_sensor: "sensor",
  altitude_sensor: "sensor",
  timer_pulse: "clock",
  and_gate: "logic_gate",
  or_gate: "logic_gate",
  not_gate: "logic_gate",
  xor_gate: "logic_gate",
  flipper_arm: "flipper",
  drill_cone: "drill",
  booster_xl: "thruster",
};

export const partBehaviorRegistry = createRegistry<PartBehavior>(
  BUILTIN_BEHAVIOR_EXECUTORS,
  (b) => b.kind,
  DEFAULT_PART_KIND
);

/**
 * Registers a pluggable Behavior executor for Play Mode physics ticks and collisions.
 * Returns an unregister disposer.
 */
export const registerPartBehavior = (behavior: PartBehavior): (() => void) =>
  partBehaviorRegistry.register(behavior);

export const getPartBehavior = (typeOrPartKind?: string): PartBehavior => {
  if (!typeOrPartKind) return partBehaviorRegistry.get(DEFAULT_PART_KIND);
  if (partBehaviorRegistry.has(typeOrPartKind)) {
    return partBehaviorRegistry.get(typeOrPartKind);
  }
  const alias = LEGACY_PART_KIND_BEHAVIOR_ALIAS[typeOrPartKind];
  if (alias && partBehaviorRegistry.has(alias)) {
    return partBehaviorRegistry.get(alias);
  }
  return partBehaviorRegistry.get(DEFAULT_PART_KIND);
};
