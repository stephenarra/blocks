import { createRegistry, DEFAULT_PART_KIND } from "@blocks/core";
import type { PartBehavior } from "./types";

interface PatrolState {
  heading: number;
  elapsed: number;
  stuckTime: number;
}

const createPatrolBotBehavior = (): PartBehavior => {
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
    kind: "patrol_bot",
    onTick: (dt, _input, ctx) => {
      const seed =
        Math.abs(ctx.part.position[0] * 13 + ctx.part.position[2] * 31) + 1;
      const st = getState(ctx.part, seed);
      const speed =
        typeof ctx.part.props?.speed === "number" ? ctx.part.props.speed : 4.5;
      const turnInterval =
        typeof ctx.part.props?.turnInterval === "number"
          ? ctx.part.props.turnInterval
          : 2.4;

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

      const boost =
        typeof ctx.part.props?.bounceBoost === "number"
          ? ctx.part.props.bounceBoost
          : 12;
      const [bx, by, bz] = ctx.getTranslation();
      const nearby = ctx.queryNearbyBodies(1.45);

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
      const needsSignal = ctx.part.props?.needsSignal === true;
      if (needsSignal && !ctx.isSignaled()) return;

      const fireRate =
        typeof ctx.part.props?.fireRate === "number" && ctx.part.props.fireRate > 0
          ? ctx.part.props.fireRate
          : 0.9;
      const interval = 1 / fireRate;

      const nextTimer = (timers.get(ctx.part) ?? 0) + dt;
      if (nextTimer < interval) {
        timers.set(ctx.part, nextTimer);
        return;
      }

      const radius =
        typeof ctx.part.props?.pulseRadius === "number"
          ? ctx.part.props.pulseRadius
          : 7;
      const force =
        typeof ctx.part.props?.pulseForce === "number"
          ? ctx.part.props.pulseForce
          : 11;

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
    const needsSignal = ctx.part.props?.needsSignal !== false;
    if (needsSignal && !ctx.isSignaled()) return;

    const thrustForce =
      typeof ctx.part.props?.thrustForce === "number"
        ? ctx.part.props.thrustForce
        : 22;
    ctx.applyImpulse([0, thrustForce * dt, 0]);
  },
});

const createPressurePlateBehavior = (): PartBehavior => ({
  kind: "pressure_plate",
  onTick: (_dt, _input, ctx) => {
    const radius =
      typeof ctx.part.props?.triggerRadius === "number"
        ? ctx.part.props.triggerRadius
        : 1.4;
    const nearby = ctx
      .queryNearbyBodies(radius)
      .some((b) => b.physicsMode === "dynamic");
    ctx.emitSignal(nearby);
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

      const force =
        typeof ctx.part.props?.launchForce === "number"
          ? ctx.part.props.launchForce
          : 15;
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
        ctx.spawnLiveBody("sphere", [x, Math.max(0.5, y - 0.9), z], color);
        cooldowns.set(ctx.part, 0.4);
      }
    },
  };
};

const createAndGateBehavior = (): PartBehavior => ({
  kind: "and_gate",
  onTick: (_dt, _input, ctx) => {
    const sig = ctx.getInputSignals();
    // HIGH when all connected inputs are HIGH (and at least 2 inputs, or all connected inputs if 1)
    const required = Math.max(2, sig.total);
    ctx.emitSignal(sig.total > 0 && sig.active >= required);
  },
});

const createOrGateBehavior = (): PartBehavior => ({
  kind: "or_gate",
  onTick: (_dt, _input, ctx) => {
    ctx.emitSignal(ctx.getInputSignals().active > 0);
  },
});

const createNotGateBehavior = (): PartBehavior => ({
  kind: "not_gate",
  onTick: (_dt, _input, ctx) => {
    ctx.emitSignal(!ctx.isSignaled());
  },
});

const createXorGateBehavior = (): PartBehavior => ({
  kind: "xor_gate",
  onTick: (_dt, _input, ctx) => {
    const sig = ctx.getInputSignals();
    ctx.emitSignal(sig.active % 2 === 1);
  },
});

const createClockBehavior = (): PartBehavior => {
  const clocks = new WeakMap<object, number>();
  return {
    kind: "clock",
    onTick: (dt, _input, ctx) => {
      const freq =
        typeof ctx.part.props?.frequency === "number" &&
        ctx.part.props.frequency > 0
          ? ctx.part.props.frequency
          : 1;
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
    { time: number; events: Array<{ at: number; value: boolean }>; lastIn: boolean; out: boolean }
  >();
  return {
    kind: "delay",
    onTick: (dt, _input, ctx) => {
      const delaySec =
        typeof ctx.part.props?.delaySec === "number" &&
        ctx.part.props.delaySec >= 0
          ? ctx.part.props.delaySec
          : 0.5;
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

      const pushForce =
        typeof ctx.part.props?.pushForce === "number"
          ? ctx.part.props.pushForce
          : 14;
      const nearby = ctx
        .queryNearbyBodies(2.2)
        .filter((b) => b.physicsMode === "dynamic");
      if (nearby.length === 0) return;

      for (const other of nearby) {
        other.applyImpulse([0, pushForce, 0]);
      }
      cooldowns.set(ctx.part, 0.35);
    },
  };
};

const BUILTIN_BEHAVIORS: readonly PartBehavior[] = [
  {
    kind: DEFAULT_PART_KIND,
  },
  createPatrolBotBehavior(),
  createBumperBehavior(),
  createTurretBehavior(),
  createThrusterBehavior(),
  createPressurePlateBehavior(),
  createSwitchBehavior(),
  createLauncherBehavior(),
  createSpawnerBehavior(),
  createAndGateBehavior(),
  createOrGateBehavior(),
  createNotGateBehavior(),
  createXorGateBehavior(),
  createClockBehavior(),
  createDelayBehavior(),
  createPistonBehavior(),
];

export const partBehaviorRegistry = createRegistry<PartBehavior>(
  BUILTIN_BEHAVIORS,
  (b) => b.kind,
  DEFAULT_PART_KIND
);

/**
 * Registers a pluggable PartBehavior for Play Mode physics ticks and collisions.
 * Returns an unregister disposer.
 */
export const registerPartBehavior = (behavior: PartBehavior): (() => void) =>
  partBehaviorRegistry.register(behavior);

export const getPartBehavior = (kind?: string): PartBehavior =>
  partBehaviorRegistry.get(kind);
