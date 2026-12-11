import { resolveSolid, unrotateVectorByQuarterTurn, type Part, type Position } from "@blocks/core";
import { Euler, Quaternion, Vector3 } from "three";
import { getPartGeometry, quarterTurnToRadians } from "../components/editor/parts/geometries";
import { getArchColliderPieces } from "./rapierCore";
import { loadRapier, type RapierModule } from "./rapier";

export const RUNNER_RADIUS = 0.34;
export const RUNNER_HEIGHT = 1.4;
const HALF_HEIGHT = RUNNER_HEIGHT / 2;
const GRAVITY = 24;
const JUMP_SPEED = 9.4;
const GROUND_PROBE = 0.05;

/** Kinds whose visible mesh is not a box, so the runner needs that surface. */
const TRIMESH_KINDS = new Set(["stairs"]);
const HULL_KINDS = new Set(["wedge", "corner_wedge", "pyramid"]);

export type RunnerTerrainPart = Pick<Part, "position" | "kind" | "scale" | "rotation"> & {
  id: string;
};

export interface RunnerPose {
  position: Position;
  velocity: Position;
  grounded: boolean;
}

const scaledGeometry = (kind: string, scale: readonly [number, number, number]) => {
  const source = getPartGeometry(kind).getAttribute("position");
  const vertices = new Float32Array(source.count * 3);
  for (let i = 0; i < source.count; i++) {
    vertices[i * 3] = source.getX(i) * scale[0];
    vertices[i * 3 + 1] = source.getY(i) * scale[1];
    vertices[i * 3 + 2] = source.getZ(i) * scale[2];
  }
  return vertices;
};

interface ColliderPlacement {
  desc: InstanceType<RapierModule["ColliderDesc"]>;
  offset: Vector3;
}

const solidFrame = (part: RunnerTerrainPart) => {
  const solid = resolveSolid({
    position: [part.position[0], part.position[1], part.position[2]],
    kind: part.kind,
    scale: part.scale,
    rotation: part.rotation,
  });
  const scale = part.scale ?? [1, 1, 1];
  const localSize: [number, number, number] = solid.isLegacyPlate
    ? [1, 0.5, 1]
    : [scale[0], scale[1], scale[2]];
  const shift = unrotateVectorByQuarterTurn(
    [
      solid.center[0] - part.position[0],
      solid.center[1] - part.position[1],
      solid.center[2] - part.position[2],
    ],
    part.rotation
  );
  return {
    localSize,
    offset: new Vector3(shift[0], shift[1], shift[2]),
  };
};

const collidersFor = (
  rapier: RapierModule,
  part: RunnerTerrainPart
): ColliderPlacement[] => {
  const { localSize, offset } = solidFrame(part);
  const [sx, sy, sz] = localSize;

  if (part.kind === "arch") {
    return getArchColliderPieces(localSize).map((piece) => ({
      desc: rapier.ColliderDesc.cuboid(
        piece.halfExtents[0],
        piece.halfExtents[1],
        piece.halfExtents[2]
      ),
      offset: new Vector3(
        piece.localOffset[0] + offset.x,
        piece.localOffset[1] + offset.y,
        piece.localOffset[2] + offset.z
      ),
    }));
  }
  if (part.kind === "sphere" || part.kind === "dome") {
    return [{ desc: rapier.ColliderDesc.ball(Math.max(sx, sy, sz) / 2), offset }];
  }
  if (part.kind === "cylinder" || part.kind === "capsule" || part.kind === "cone") {
    return [{ desc: rapier.ColliderDesc.cylinder(sy / 2, Math.max(sx, sz) / 2), offset }];
  }
  if (HULL_KINDS.has(part.kind)) {
    const hull = rapier.ColliderDesc.convexHull(scaledGeometry(part.kind, localSize));
    if (hull) return [{ desc: hull, offset }];
  }
  if (TRIMESH_KINDS.has(part.kind)) {
    const geometry = getPartGeometry(part.kind);
    const vertices = scaledGeometry(part.kind, localSize);
    const index = geometry.getIndex();
    const indices = index
      ? new Uint32Array(index.array)
      : Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i);
    const flags =
      rapier.TriMeshFlags.MERGE_DUPLICATE_VERTICES |
      rapier.TriMeshFlags.DELETE_DEGENERATE_TRIANGLES |
      rapier.TriMeshFlags.FIX_INTERNAL_EDGES;
    return [{ desc: rapier.ColliderDesc.trimesh(vertices, indices, flags), offset }];
  }
  return [{ desc: rapier.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2), offset }];
};

/**
 * Kinematic Rapier character controller for the arena runner.
 * Gravity and jumping stay in this step so ramps, half-height plates, and
 * narrow ledges use real colliders instead of the voxel AABB.
 */
export async function createRunnerPhysics(spawn: Position) {
  const rapier = await loadRapier();
  const world = new rapier.World({ x: 0, y: 0, z: 0 });
  const body = world.createRigidBody(
    rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(
      spawn[0],
      spawn[1] + HALF_HEIGHT,
      spawn[2]
    )
  );
  const capsule = world.createCollider(
    rapier.ColliderDesc.capsule(HALF_HEIGHT - RUNNER_RADIUS, RUNNER_RADIUS),
    body
  );
  const controller = world.createCharacterController(0.02);
  controller.setUp({ x: 0, y: 1, z: 0 });
  controller.setSlideEnabled(true);
  controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
  controller.setMinSlopeSlideAngle((55 * Math.PI) / 180);
  controller.enableAutostep(0.56, 0.2, false);
  controller.enableSnapToGround(0.35);

  const terrain: ReturnType<typeof world.createCollider>[] = [];
  const dropColliders = new Map<string, ReturnType<typeof world.createCollider>>();
  let previousParts: readonly RunnerTerrainPart[] | undefined;
  let previousDrops = new Map<string, Position>();
  let refresh = true;
  let verticalSpeed = 0;
  let grounded = false;

  const place = (
    desc: InstanceType<RapierModule["ColliderDesc"]>,
    position: Position,
    offset = new Vector3()
  ) =>
    world.createCollider(
      desc.setTranslation(position[0] + offset.x, position[1] + offset.y, position[2] + offset.z)
    );

  return {
    setParts(parts: readonly RunnerTerrainPart[]) {
      if (parts === previousParts) return;
      for (const collider of terrain) world.removeCollider(collider, false);
      terrain.length = 0;
      for (const part of parts) {
        const rotation = new Quaternion().setFromEuler(
          new Euler(...quarterTurnToRadians(part.rotation), "XYZ")
        );
        for (const placement of collidersFor(rapier, part)) {
          placement.offset.applyQuaternion(rotation);
          terrain.push(
            place(placement.desc.setRotation(rotation), part.position, placement.offset)
          );
        }
      }
      previousParts = parts;
      refresh = true;
    },
    setLandedDrops(drops: ReadonlyMap<string, Position>) {
      for (const [id, position] of previousDrops) {
        const next = drops.get(id);
        if (next && next.every((value, axis) => value === position[axis])) continue;
        const collider = dropColliders.get(id);
        if (collider) world.removeCollider(collider, false);
        dropColliders.delete(id);
        refresh = true;
      }
      for (const [id, position] of drops) {
        if (dropColliders.has(id)) continue;
        dropColliders.set(id, place(rapier.ColliderDesc.cuboid(0.5, 0.5, 0.5), position));
        refresh = true;
      }
      previousDrops = new Map(drops);
    },
    reset(position: Position) {
      const translation = { x: position[0], y: position[1] + HALF_HEIGHT, z: position[2] };
      body.setTranslation(translation, false);
      body.setNextKinematicTranslation(translation);
      verticalSpeed = 0;
      grounded = false;
      refresh = true;
    },
    step(dt: number, vx: number, vz: number, jump: boolean): RunnerPose {
      const count = Math.max(1, Math.ceil(dt * 60));
      const step = dt / count;
      world.timestep = step;
      if (refresh) {
        world.step();
        refresh = false;
      }

      const start = body.translation();
      for (let i = 0; i < count; i++) {
        if (jump && grounded) verticalSpeed = JUMP_SPEED;
        verticalSpeed -= GRAVITY * step;

        const fallDelta = verticalSpeed * step;
        const desiredY = grounded && verticalSpeed <= 0 ? Math.min(fallDelta, -GROUND_PROBE) : fallDelta;
        controller.computeColliderMovement(capsule, { x: vx * step, y: desiredY, z: vz * step });
        const move = controller.computedMovement();
        const current = body.translation();
        body.setNextKinematicTranslation({
          x: current.x + move.x,
          y: current.y + move.y,
          z: current.z + move.z,
        });
        world.step();

        let hitCeiling = false;
        if (verticalSpeed > 0 && move.y < desiredY - 0.001) {
          for (let index = 0; index < controller.numComputedCollisions(); index++) {
            if ((controller.computedCollision(index)?.normal1.y ?? 0) < -0.5) {
              hitCeiling = true;
              break;
            }
          }
        }
        grounded = controller.computedGrounded() && verticalSpeed <= 0;
        if (grounded || hitCeiling) verticalSpeed = 0;
      }

      const current = body.translation();
      const position: Position = [current.x, current.y - HALF_HEIGHT, current.z];
      const velocity: Position = [
        (current.x - start.x) / dt,
        verticalSpeed,
        (current.z - start.z) / dt,
      ];
      return { position, velocity, grounded };
    },
    dispose() {
      world.free();
    },
  };
}

export type RunnerPhysics = Awaited<ReturnType<typeof createRunnerPhysics>>;
