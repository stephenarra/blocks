import {
  DEFAULT_GRID_SIZE,
  getPartDefinition,
  getVisibleParts,
  type PhysicsMode,
  type Position,
  type Quaternion,
  type SceneState,
} from "@blocks/core";
import { getPartBehavior } from "./behaviors";
import { partitionConnectedComponents } from "./components";
import {
  EMPTY_PLAYER_INPUT,
  type PartBehavior,
  type PlayerInputState,
  type SimulatedBody,
  type SimulatedPart,
  type SimulationPartContext,
  type SimulationRuntime,
} from "./types";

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

const createColliderDesc = (
  RAPIER: RapierModule,
  part: SimulatedPart,
  scale: number
) => {
  const def = getPartDefinition(part.kind);
  const half = 0.5 * scale;
  let desc;

  if (def.physics.collider === "sphere") {
    desc = RAPIER.ColliderDesc.ball(half);
  } else if (def.physics.collider === "cylinder") {
    desc = RAPIER.ColliderDesc.cylinder(half, half);
  } else {
    const halfY = part.kind === "plate" ? half * 0.5 : half;
    desc = RAPIER.ColliderDesc.cuboid(half, halfY, half);
  }

  const offsetY = part.kind === "plate" ? -0.25 * scale : 0;
  desc.setTranslation(
    part.localPosition[0] * scale,
    part.localPosition[1] * scale + offsetY,
    part.localPosition[2] * scale
  );
  desc.setMass(def.physics.mass);
  desc.setFriction(def.physics.friction);
  desc.setRestitution(def.physics.restitution);
  return desc;
};

interface InternalBodyEntry {
  body: SimulatedBody;
  rigidBody: import("@dimforge/rapier3d-compat").RigidBody;
  behaviors: Array<{
    behavior: PartBehavior;
    ctx: SimulationPartContext;
  }>;
}

/**
 * Boots an ephemeral Rapier WASM physics world from a SceneState snapshot.
 * Never mutates the source SceneState or Y.Doc; call `dispose()` on Stop.
 */
export const createSimulationRuntime = async (
  sceneState: SceneState,
  options: { gravity?: Position; groundY?: number } = {}
): Promise<SimulationRuntime> => {
  const RAPIER = await loadRapier();
  const [gx, gy, gz] = options.gravity ?? [0, -14, 0];
  const world = new RAPIER.World({ x: gx, y: gy, z: gz });

  // Static ground plane matching the editor floor (y = -0.5)
  const groundY = options.groundY ?? -0.5;
  const floorHalfSize = DEFAULT_GRID_SIZE * 4;
  const floorCollider = RAPIER.ColliderDesc.cuboid(
    floorHalfSize,
    0.5,
    floorHalfSize
  )
    .setTranslation(DEFAULT_GRID_SIZE / 2, groundY - 0.5, DEFAULT_GRID_SIZE / 2)
    .setFriction(0.8)
    .setRestitution(0.2);
  world.createCollider(floorCollider);

  const entries = new Map<string, InternalBodyEntry>();

  const spawnBody = (
    id: string,
    name: string,
    physicsMode: PhysicsMode,
    position: Position,
    quaternion: Quaternion,
    scale: number,
    parts: SimulatedPart[]
  ) => {
    if (parts.length === 0) return;

    const rbDesc =
      physicsMode === "static"
        ? RAPIER.RigidBodyDesc.fixed()
        : physicsMode === "kinematic"
          ? RAPIER.RigidBodyDesc.kinematicPositionBased()
          : RAPIER.RigidBodyDesc.dynamic();

    rbDesc
      .setTranslation(position[0], position[1], position[2])
      .setRotation({
        x: quaternion[0],
        y: quaternion[1],
        z: quaternion[2],
        w: quaternion[3],
      });

    const rigidBody = world.createRigidBody(rbDesc);

    const body: SimulatedBody = {
      id,
      name,
      physicsMode,
      parts,
      position: [...position],
      quaternion: [...quaternion],
      scale,
    };

    const behaviors: InternalBodyEntry["behaviors"] = [];

    for (const part of parts) {
      const colDesc = createColliderDesc(RAPIER, part, scale);
      world.createCollider(colDesc, rigidBody);

      const behavior = getPartBehavior(part.kind);
      const ctx: SimulationPartContext = {
        bodyId: id,
        part,
        applyImpulse: (impulse, localOffset) => {
          if (localOffset) {
            const t = rigidBody.translation();
            rigidBody.applyImpulseAtPoint(
              { x: impulse[0], y: impulse[1], z: impulse[2] },
              {
                x: t.x + localOffset[0],
                y: t.y + localOffset[1],
                z: t.z + localOffset[2],
              },
              true
            );
          } else {
            rigidBody.applyImpulse(
              { x: impulse[0], y: impulse[1], z: impulse[2] },
              true
            );
          }
        },
        applyTorqueImpulse: (torque) => {
          rigidBody.applyTorqueImpulse(
            { x: torque[0], y: torque[1], z: torque[2] },
            true
          );
        },
        getTranslation: () => {
          const t = rigidBody.translation();
          return [t.x, t.y, t.z];
        },
        getRotation: () => {
          const r = rigidBody.rotation();
          return [r.x, r.y, r.z, r.w];
        },
      };

      behavior.onAttach?.(ctx);
      if (behavior.onTick || behavior.onCollision) {
        behaviors.push({ behavior, ctx });
      }
    }

    entries.set(id, { body, rigidBody, behaviors });
  };

  // 1. Spawn connected components from visible grid parts as dynamic rigid bodies
  const visibleParts = getVisibleParts(sceneState);
  const gridGroups = partitionConnectedComponents(visibleParts);
  for (const group of gridGroups) {
    spawnBody(
      group.id,
      group.id,
      "dynamic",
      group.centroid,
      [0, 0, 0, 1],
      1,
      group.parts
    );
  }

  // 2. Spawn explicit Assemblies with their configured physicsMode and transforms
  for (const assembly of Object.values(sceneState.assemblies)) {
    const parts: SimulatedPart[] = Object.entries(assembly.parts).map(
      ([partId, part]) => ({
        ...part,
        id: partId,
        localPosition: [part.position[0], part.position[1], part.position[2]],
      })
    );
    spawnBody(
      assembly.id,
      assembly.name,
      assembly.physicsMode,
      assembly.transform.position,
      assembly.transform.quaternion,
      assembly.transform.scale,
      parts
    );
  }

  let disposed = false;

  return {
    get bodies() {
      return Array.from(entries.values()).map((e) => e.body);
    },

    step: (dt: number, input: PlayerInputState = EMPTY_PLAYER_INPUT) => {
      if (disposed) return;
      const clampedDt = Math.min(0.05, Math.max(0.001, dt));
      world.timestep = clampedDt;

      for (const entry of entries.values()) {
        for (const { behavior, ctx } of entry.behaviors) {
          behavior.onTick?.(clampedDt, input, ctx);
        }
      }

      world.step();

      for (const entry of entries.values()) {
        const t = entry.rigidBody.translation();
        const r = entry.rigidBody.rotation();
        entry.body.position[0] = t.x;
        entry.body.position[1] = t.y;
        entry.body.position[2] = t.z;
        entry.body.quaternion[0] = r.x;
        entry.body.quaternion[1] = r.y;
        entry.body.quaternion[2] = r.z;
        entry.body.quaternion[3] = r.w;
      }
    },

    pokeBody: (bodyId: string, impulse: Position = [0, 8, 0]) => {
      if (disposed) return;
      const entry = entries.get(bodyId);
      if (!entry || entry.body.physicsMode !== "dynamic") return;
      const mass = Math.max(1, entry.rigidBody.mass());
      entry.rigidBody.applyImpulse(
        {
          x: impulse[0] * mass,
          y: impulse[1] * mass,
          z: impulse[2] * mass,
        },
        true
      );
      entry.rigidBody.applyTorqueImpulse(
        {
          x: (Math.random() - 0.5) * mass * 2,
          y: (Math.random() - 0.5) * mass * 2,
          z: (Math.random() - 0.5) * mass * 2,
        },
        true
      );
    },

    dispose: () => {
      if (disposed) return;
      disposed = true;
      entries.clear();
      world.free();
    },
  };
};
