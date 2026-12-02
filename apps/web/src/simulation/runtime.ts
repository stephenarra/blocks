import {
  createWireSignalState,
  DEFAULT_GRID_SIZE,
  evaluateWireMode,
  getBehaviorDefinition,
  getPartDefinition,
  getVisibleParts,
  resolveActiveBehaviors,
  sampleEnvironmentFieldAt,
  type Assembly,
  type BehaviorInstance,
  type EnvironmentField,
  type PartDetachedEvent,
  type PhysicsMode,
  type Part,
  type Position,
  type QuarterTurn,
  type Quaternion,
  type SalvagePickup,
  type SceneState,
  type WireSignalState,
} from "@blocks/core";
import * as THREE from "three";
import { getPartBehavior, partBehaviorRegistry } from "./behaviors";
import { partitionConnectedComponents } from "./components";
import {
  EMPTY_PLAYER_INPUT,
  type AttachPartResult,
  type LiveSalvageBody,
  type NearbyBodyHandle,
  type PartBehavior,
  type PlayerInputState,
  type SimBodyPose,
  type SimRuntimeSnapshot,
  type SimulatedBody,
  type SimulatedPart,
  type SimulationPartContext,
  type SimulationRuntime,
  type SpawnSalvageOptions,
} from "./types";

import { loadRapier, type RapierModule } from "./rapier";

const STATIC_ARENA_PART_KINDS = new Set([
  "chute",
  "bumper",
  "turret",
  "pressure_plate",
  "switch",
  "lamp",
  "launcher",
  "spawner",
  "and_gate",
  "or_gate",
  "not_gate",
  "xor_gate",
  "clock",
  "delay",
  "piston",
  "motor",
]);

export const isPartStatic = (part: Pick<SimulatedPart, "kind" | "props">): boolean => {
  if (typeof part.props?.staticBody === "boolean") {
    return part.props.staticBody;
  }
  return STATIC_ARENA_PART_KINDS.has(part.kind);
};

const tempEuler = new THREE.Euler();
const tempQuat = new THREE.Quaternion();

const createColliderDescs = (
  RAPIER: RapierModule,
  part: SimulatedPart,
  assemblyScale: number
) => {
  const def = getPartDefinition(part.kind);
  const [psx, psy, psz] = part.scale ?? [1, 1, 1];
  const hx = 0.5 * assemblyScale * psx;
  const hy = 0.5 * assemblyScale * psy;
  const hz = 0.5 * assemblyScale * psz;

  let rot: { x: number; y: number; z: number; w: number } | null = null;
  if (part.rotation) {
    tempEuler.set(
      part.rotation[0] * (Math.PI / 2),
      part.rotation[1] * (Math.PI / 2),
      part.rotation[2] * (Math.PI / 2),
      "XYZ"
    );
    tempQuat.setFromEuler(tempEuler);
    rot = { x: tempQuat.x, y: tempQuat.y, z: tempQuat.z, w: tempQuat.w };
  }

  const volumeScale = psx * psy * psz;
  const configuredMass =
    typeof part.props?.mass === "number" && part.props.mass > 0
      ? part.props.mass
      : def.physics.mass;
  const configuredRestitution =
    typeof part.props?.restitution === "number"
      ? part.props.restitution
      : def.physics.restitution;
  const baseMass = Math.max(0.05, configuredMass * volumeScale);

  // U-shaped marble track chute: floor + 2 side rails so balls roll inside cleanly
  if (part.kind === "chute") {
    const floor = RAPIER.ColliderDesc.cuboid(hx, hy * 0.24, hz)
      .setTranslation(
        part.localPosition[0] * assemblyScale,
        part.localPosition[1] * assemblyScale - 0.38 * assemblyScale * psy,
        part.localPosition[2] * assemblyScale
      )
      .setFriction(def.physics.friction)
      .setRestitution(def.physics.restitution);
    const railThickness = Math.max(0.08, hz * 0.16);
    const railOffsetZ = hz - railThickness;
    const leftRail = RAPIER.ColliderDesc.cuboid(hx, hy * 0.38, railThickness)
      .setTranslation(
        part.localPosition[0] * assemblyScale,
        part.localPosition[1] * assemblyScale - 0.12 * assemblyScale * psy,
        part.localPosition[2] * assemblyScale - railOffsetZ
      )
      .setFriction(def.physics.friction)
      .setRestitution(def.physics.restitution);
    const rightRail = RAPIER.ColliderDesc.cuboid(hx, hy * 0.38, railThickness)
      .setTranslation(
        part.localPosition[0] * assemblyScale,
        part.localPosition[1] * assemblyScale - 0.12 * assemblyScale * psy,
        part.localPosition[2] * assemblyScale + railOffsetZ
      )
      .setFriction(def.physics.friction)
      .setRestitution(def.physics.restitution);

    if (rot) {
      floor.setRotation(rot);
      leftRail.setRotation(rot);
      rightRail.setRotation(rot);
    }
    return [floor, leftRail, rightRail];
  }

  let desc;
  if (def.physics.collider === "sphere") {
    desc = RAPIER.ColliderDesc.ball(Math.max(hx, hy, hz));
  } else if (def.physics.collider === "cylinder") {
    desc = RAPIER.ColliderDesc.cylinder(hy, Math.max(hx, hz));
  } else {
    const halfY = part.kind === "plate" ? hy * 0.5 : hy;
    desc = RAPIER.ColliderDesc.cuboid(hx, halfY, hz);
  }

  const offsetY = part.kind === "plate" ? -0.25 * assemblyScale * psy : 0;
  desc.setTranslation(
    part.localPosition[0] * assemblyScale,
    part.localPosition[1] * assemblyScale + offsetY,
    part.localPosition[2] * assemblyScale
  );
  if (rot) {
    desc.setRotation(rot);
  }
  desc.setMass(baseMass);
  desc.setFriction(def.physics.friction);
  desc.setRestitution(configuredRestitution);
  return [desc];
};

interface InternalBodyEntry {
  body: SimulatedBody;
  rigidBody: import("@dimforge/rapier3d-compat").RigidBody;
  collidersByPartId: Map<string, import("@dimforge/rapier3d-compat").Collider[]>;
  behaviors: Array<{
    partId: string;
    behavior: PartBehavior;
    ctx: SimulationPartContext;
  }>;
}

export interface WindZoneConfig {
  center: Position;
  halfExtents: Position;
  velocity: Position;
}

export interface SimulationRuntimeOptions {
  gravity?: Position;
  groundY?: number;
  wind?: Position;
  airDensity?: number;
  waterLevel?: number | null;
  waterCurrent?: Position;
  windZones?: readonly WindZoneConfig[];
  environmentField?: EnvironmentField | null;
}

/**
 * Boots an ephemeral Rapier WASM physics world from a SceneState snapshot.
 * Never mutates the source SceneState or Y.Doc; call `dispose()` on Stop.
 */
export const createSimulationRuntime = async (
  sceneState: SceneState,
  options: SimulationRuntimeOptions = {}
): Promise<SimulationRuntime> => {
  const RAPIER = await loadRapier();
  let environmentField: EnvironmentField | null =
    options.environmentField ?? sceneState.environmentField ?? null;
  const [gx, gy, gz] =
    options.gravity ??
    (environmentField ? [0, environmentField.gravity, 0] : [0, -14, 0]);
  const world = new RAPIER.World({ x: gx, y: gy, z: gz });
  const globalWind = options.wind ?? environmentField?.wind ?? [0, 0, 0];
  const airDensity = options.airDensity ?? environmentField?.airDensity ?? 1.0;
  const waterLevel = options.waterLevel ?? environmentField?.waterLevel ?? null;
  const waterCurrent =
    options.waterCurrent ?? environmentField?.waterCurrent ?? [0, 0, 0];
  const windZones = options.windZones ?? [];

  // Static ground plane matching the centered editor floor (y = -0.5)
  const groundY = options.groundY ?? -0.5;
  const floorHalfSize = DEFAULT_GRID_SIZE * 8;
  const floorCollider = RAPIER.ColliderDesc.cuboid(
    floorHalfSize,
    0.5,
    floorHalfSize
  )
    .setTranslation(0, groundY - 0.5, 0)
    .setFriction(0.8)
    .setRestitution(0.2);
  world.createCollider(floorCollider);

  const entries = new Map<string, InternalBodyEntry>();
  /** Tracks which rigid body owns each blueprint part ID for live hot-syncing */
  const partToBodyId = new Map<string, string>();
  const emittedSignals = new Set<string>();
  const incomingSignals = new Set<string>();
  const activeWires = new Set<string>();
  const wireSignalStates = new Map<string, WireSignalState>();
  const incomingWireStats = new Map<
    string,
    { total: number; active: number; byPort: Record<string, boolean> }
  >();
  const toggledParts = new Set<string>();
  let wires = Object.values(sceneState.wires ?? {});
  let liveSpawnSeq = 0;
  const ephemeralLiveBodyIds = new Set<string>();
  const looseParts = new Map<string, Part>();
  const salvagePickups = new Map<string, SalvagePickup>();
  const salvageBodyIds = new Set<string>();
  const salvageBodyIdFor = (salvageId: string) => `salvage_${salvageId}`;
  const assemblySignatures = new Map<
    string,
    {
      physicsMode: PhysicsMode;
      position: Position;
      quaternion: Quaternion;
      scale: number;
      partsKey: string;
    }
  >();
  let bodiesVersion = 1;

  const resolveBehaviorsForPart = (part: SimulatedPart): BehaviorInstance[] => {
    const def = getPartDefinition(part.kind);
    const list = resolveActiveBehaviors(part.behaviors, def.defaultBehaviors);
    if (list.length === 0 && partBehaviorRegistry.has(part.kind)) {
      return [{ type: part.kind } as BehaviorInstance];
    }
    return list;
  };

  const buildPartContext = (
    bodyId: string,
    rigidBody: import("@dimforge/rapier3d-compat").RigidBody,
    part: SimulatedPart,
    config?: Record<string, unknown>
  ): SimulationPartContext => ({
    bodyId,
    part,
    config,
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
    getLinvel: () => {
      const v = rigidBody.linvel();
      return [v.x, v.y, v.z];
    },
    setLinvel: (vel) => {
      rigidBody.setLinvel({ x: vel[0], y: vel[1], z: vel[2] }, true);
    },
    queryNearbyBodies: (radius): NearbyBodyHandle[] => {
      const origin = rigidBody.translation();
      const rSq = radius * radius;
      const results: NearbyBodyHandle[] = [];
      for (const [otherId, other] of entries.entries()) {
        if (otherId === bodyId) continue;
        const ot = other.rigidBody.translation();
        const dx = ot.x - origin.x;
        const dy = ot.y - origin.y;
        const dz = ot.z - origin.z;
        if (dx * dx + dy * dy + dz * dz <= rSq) {
          results.push({
            id: otherId,
            position: [ot.x, ot.y, ot.z],
            physicsMode: other.body.physicsMode,
            applyImpulse: (imp) => {
              other.rigidBody.applyImpulse(
                { x: imp[0], y: imp[1], z: imp[2] },
                true
              );
            },
          });
        }
      }
      return results;
    },
    emitSignal: (active) => {
      if (active) {
        emittedSignals.add(part.id);
      } else {
        emittedSignals.delete(part.id);
      }
    },
    isSignaled: () => incomingSignals.has(part.id),
    getInputSignals: () =>
      incomingWireStats.get(part.id) ?? {
        total: 0,
        active: 0,
        byPort: {},
      },
    isToggled: () => toggledParts.has(part.id),
    spawnLiveBody,
  });

  const spawnLiveBody = (
    kind: "sphere" | "patrol_bot",
    position: Position,
    color = kind === "sphere" ? "#F97316" : "#22C55E"
  ) => {
    liveSpawnSeq += 1;
    const id = `live_${kind}_${liveSpawnSeq}`;
    ephemeralLiveBodyIds.add(id);
    const part: SimulatedPart = {
      id: `${id}_part`,
      position: [...position],
      localPosition: [0, 0, 0],
      color,
      layer: "layer_1",
      kind,
      material: "glossy",
      rotation: [0, 0, 0],
    };
    spawnBody(id, id, "dynamic", position, [0, 0, 0, 1], 1, [part]);
    bodiesVersion += 1;
  };

  const spawnBody = (
    id: string,
    name: string,
    physicsMode: PhysicsMode,
    position: Position,
    quaternion: Quaternion,
    scale: number,
    parts: SimulatedPart[],
    assemblyBehaviors?: readonly BehaviorInstance[]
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

    const activeAssemblyBehaviors = resolveActiveBehaviors(assemblyBehaviors);
    const resolvedPartBehaviors = parts.map((part) => resolveBehaviorsForPart(part));

    // Keep autonomous patrol / path-following bodies upright so they glide cleanly
    const shouldLockUpright =
      physicsMode === "dynamic" &&
      (activeAssemblyBehaviors.some(
        (b) => getBehaviorDefinition(b.type).lockUpright
      ) ||
        resolvedPartBehaviors.some((list) =>
          list.some((b) => getBehaviorDefinition(b.type).lockUpright)
        ));
    if (shouldLockUpright) {
      rigidBody.setEnabledRotations(false, true, false, true);
    }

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
    const collidersByPartId = new Map<
      string,
      import("@dimforge/rapier3d-compat").Collider[]
    >();

    // For dense art sculptures (> 96 blocks), bake the entire connected object into ONE
    // compound AABB collider so 5k-50k voxel models behave as a single solid object at 60fps.
    const bakeSingleObjectCollider = parts.length > 96;
    if (bakeSingleObjectCollider) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const p of parts) {
        const [lx, ly, lz] = p.localPosition;
        const psx = p.scale?.[0] ?? 1;
        const psy = p.scale?.[1] ?? 1;
        const psz = p.scale?.[2] ?? 1;
        minX = Math.min(minX, (lx - psx * 0.5) * scale);
        maxX = Math.max(maxX, (lx + psx * 0.5) * scale);
        minY = Math.min(minY, (ly - psy * 0.5) * scale);
        maxY = Math.max(maxY, (ly + psy * 0.5) * scale);
        minZ = Math.min(minZ, (lz - psz * 0.5) * scale);
        maxZ = Math.max(maxZ, (lz + psz * 0.5) * scale);
      }
      const hx = Math.max(0.25, (maxX - minX) * 0.5);
      const hy = Math.max(0.25, (maxY - minY) * 0.5);
      const hz = Math.max(0.25, (maxZ - minZ) * 0.5);
      const bakedDesc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setTranslation(
          (minX + maxX) * 0.5,
          (minY + maxY) * 0.5,
          (minZ + maxZ) * 0.5
        )
        .setMass(Math.min(120, Math.max(2, parts.length * 0.25)))
        .setFriction(0.6)
        .setRestitution(0.15);
      world.createCollider(bakedDesc, rigidBody);
    }

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      if (!bakeSingleObjectCollider) {
        const colDescs = createColliderDescs(RAPIER, part, scale);
        const created: import("@dimforge/rapier3d-compat").Collider[] = [];
        for (const colDesc of colDescs) {
          created.push(world.createCollider(colDesc, rigidBody));
        }
        collidersByPartId.set(part.id, created);
      }

      const partBehaviorInstances = resolvedPartBehaviors[i] ?? [];
      for (const instance of partBehaviorInstances) {
        const behavior = getPartBehavior(instance.type);
        const ctx = buildPartContext(id, rigidBody, part, instance.config);
        behavior.onAttach?.(ctx);
        if (behavior.onTick || behavior.onCollision) {
          behaviors.push({ partId: part.id, behavior, ctx });
        }
      }
    }

    // Attach assembly-level composable behaviors to the assembly's root part
    if (activeAssemblyBehaviors.length > 0 && parts[0]) {
      const rootPart = parts[0];
      for (const instance of activeAssemblyBehaviors) {
        const behavior = getPartBehavior(instance.type);
        const ctx = buildPartContext(id, rigidBody, rootPart, instance.config);
        behavior.onAttach?.(ctx);
        if (behavior.onTick || behavior.onCollision) {
          behaviors.push({ partId: rootPart.id, behavior, ctx });
        }
      }
    }

    entries.set(id, { body, rigidBody, collidersByPartId, behaviors });
    for (const part of parts) {
      partToBodyId.set(part.id, id);
    }
  };

  // 1. Spawn connected components from visible grid parts
  //    Arena/track components (chute, bumper, turret, or staticBody prop) stay fixed so balls & bots can interact with them.
  const visibleParts = getVisibleParts(sceneState);
  const gridGroups = partitionConnectedComponents(visibleParts);
  for (const group of gridGroups) {
    const isStaticArenaGroup = group.parts.some((p) => isPartStatic(p));
    spawnBody(
      group.id,
      group.id,
      isStaticArenaGroup ? "static" : "dynamic",
      group.centroid,
      [0, 0, 0, 1],
      1,
      group.parts
    );
  }

  // 2. Spawn explicit Assemblies with their configured physicsMode and transforms
  const getAssemblyPartsKey = (assembly: Assembly): string =>
    JSON.stringify({
      parts: assembly.parts,
      behaviors: assembly.behaviors ?? null,
    });

  const spawnAssemblyBody = (assembly: Assembly) => {
    const parts: SimulatedPart[] = Object.entries(assembly.parts).map(
      ([partId, part]) => ({
        ...part,
        id: partId,
        localPosition: [part.position[0], part.position[1], part.position[2]],
      })
    );
    if (parts.length === 0) return;
    spawnBody(
      assembly.id,
      assembly.name,
      assembly.physicsMode,
      assembly.transform.position,
      assembly.transform.quaternion,
      assembly.transform.scale,
      parts,
      assembly.behaviors
    );
    assemblySignatures.set(assembly.id, {
      physicsMode: assembly.physicsMode,
      position: [...assembly.transform.position],
      quaternion: [...assembly.transform.quaternion],
      scale: assembly.transform.scale,
      partsKey: getAssemblyPartsKey(assembly),
    });
  };

  const removeAssemblyBody = (assemblyId: string) => {
    const entry = entries.get(assemblyId);
    if (entry) {
      world.removeRigidBody(entry.rigidBody);
      for (const part of entry.body.parts) {
        partToBodyId.delete(part.id);
        emittedSignals.delete(part.id);
        incomingSignals.delete(part.id);
        toggledParts.delete(part.id);
      }
      entries.delete(assemblyId);
    }
    assemblySignatures.delete(assemblyId);
  };

  for (const assembly of Object.values(sceneState.assemblies)) {
    spawnAssemblyBody(assembly);
  }

  const removeLoosePart = (id: string): boolean => {
    const entry = entries.get(id);
    if (!entry || !looseParts.delete(id)) return false;
    world.removeRigidBody(entry.rigidBody);
    for (const part of entry.body.parts) partToBodyId.delete(part.id);
    entries.delete(id);
    bodiesVersion += 1;
    return true;
  };

  const spawnLoosePart = (id: string, part: Part) => {
    if (disposed || entries.has(id)) return;
    looseParts.set(id, part);
    spawnBody(id, id, "dynamic", part.position, [0, 0, 0, 1], 1, [
      { ...part, id: `${id}_part`, localPosition: [0, 0, 0] },
    ]);
    bodiesVersion += 1;
  };

  let salvageSeq = 0;

  const spawnSalvagePickup = (pickup: SalvagePickup) => {
    if (disposed) return;
    const bodyId = salvageBodyIdFor(pickup.id);
    if (entries.has(bodyId)) return;

    salvagePickups.set(pickup.id, pickup);
    salvageBodyIds.add(bodyId);

    const simPart: SimulatedPart = {
      ...pickup.part,
      id: `${bodyId}_part`,
      position: [0, 0, 0],
      localPosition: [0, 0, 0],
      // Live salvage items stay passive until snapped onto an assembly
      behaviors: [],
    };
    spawnBody(
      bodyId,
      `Salvage:${pickup.part.kind}`,
      "dynamic",
      pickup.position,
      pickup.quaternion,
      0.7,
      [simPart]
    );
    const entry = entries.get(bodyId);
    if (entry) {
      // Clear default behaviors on the loose salvage pickup so it doesn't fire/thruster while loose
      entry.behaviors.length = 0;
      const [vx, vy, vz] = pickup.velocity;
      if (vx !== 0 || vy !== 0 || vz !== 0) {
        entry.rigidBody.setLinvel({ x: vx, y: vy, z: vz }, true);
      }
      entry.rigidBody.setAngvel(
        { x: (Math.random() - 0.5) * 3, y: 2.2, z: (Math.random() - 0.5) * 3 },
        true
      );
    }
    bodiesVersion += 1;
  };

  const spawnSalvageFromDetachment = (
    event: PartDetachedEvent,
    part: Part,
    options: SpawnSalvageOptions = {}
  ): SalvagePickup => {
    salvageSeq += 1;
    const now = options.now ?? Date.now();
    const id = options.salvageId ?? `slv_${now}_${salvageSeq}`;
    const ownerCooldownMs = options.ownerCooldownMs ?? 1500;
    const initialVel: Position = options.initialVelocity ?? [
      (Math.random() - 0.5) * 4,
      3.5,
      (Math.random() - 0.5) * 4,
    ];
    const pickup: SalvagePickup = {
      id,
      part: {
        ...part,
        position: [0, 0, 0],
        rotation: [...part.rotation],
      },
      position: [...event.position],
      quaternion: [...event.quaternion],
      velocity: [...initialVel],
      sourceAssemblyId: options.sourceAssemblyId ?? null,
      ownerId: options.ownerId ?? null,
      ownerPickupCooldownUntil: options.ownerId ? now + ownerCooldownMs : 0,
      spawnedAt: now,
      cause: event.cause,
    };
    spawnSalvagePickup(pickup);
    return pickup;
  };

  const removeSalvagePickup = (salvageId: string): boolean => {
    if (!salvagePickups.delete(salvageId)) return false;
    const bodyId = salvageBodyIdFor(salvageId);
    salvageBodyIds.delete(bodyId);
    const entry = entries.get(bodyId);
    if (entry) {
      world.removeRigidBody(entry.rigidBody);
      for (const part of entry.body.parts) {
        partToBodyId.delete(part.id);
      }
      entries.delete(bodyId);
    }
    bodiesVersion += 1;
    return true;
  };

  const getSalvagePickups = (): LiveSalvageBody[] => {
    const out: LiveSalvageBody[] = [];
    for (const [salvageId, pickup] of salvagePickups.entries()) {
      const bodyId = salvageBodyIdFor(salvageId);
      const entry = entries.get(bodyId);
      if (!entry) continue;
      const t = entry.rigidBody.translation();
      const r = entry.rigidBody.rotation();
      out.push({
        pickup,
        bodyId,
        position: [t.x, t.y, t.z],
        quaternion: [r.x, r.y, r.z, r.w],
      });
    }
    return out;
  };

  const isSalvageEligible = (
    pickup: SalvagePickup,
    claimerId: string | null | undefined,
    now: number
  ): boolean => {
    if (
      claimerId &&
      pickup.ownerId === claimerId &&
      now < pickup.ownerPickupCooldownUntil
    ) {
      return false;
    }
    return true;
  };

  const applyMagnetAttraction = (
    targetBodyId: string,
    radius: number,
    strength: number,
    dt: number,
    now = Date.now(),
    claimerId?: string | null
  ): LiveSalvageBody[] => {
    if (disposed) return [];
    const target = entries.get(targetBodyId);
    if (!target) return [];
    const origin = target.rigidBody.translation();
    const rSq = radius * radius;
    const inRange: LiveSalvageBody[] = [];

    for (const [salvageId, pickup] of salvagePickups.entries()) {
      if (!isSalvageEligible(pickup, claimerId, now)) continue;
      const bodyId = salvageBodyIdFor(salvageId);
      const entry = entries.get(bodyId);
      if (!entry) continue;
      const pos = entry.rigidBody.translation();
      const dx = origin.x - pos.x;
      const dy = origin.y + 0.35 - pos.y;
      const dz = origin.z - pos.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq > rSq) continue;

      const dist = Math.sqrt(distSq) || 0.001;
      const falloff = Math.max(0.25, 1 - dist / Math.max(0.5, radius));
      const mass = Math.max(0.2, entry.rigidBody.mass());
      const impulseMag = strength * falloff * mass * Math.min(0.05, Math.max(0.001, dt));
      entry.rigidBody.applyImpulse(
        {
          x: (dx / dist) * impulseMag,
          y: (dy / dist) * impulseMag + 0.6 * mass * dt,
          z: (dz / dist) * impulseMag,
        },
        true
      );
      const r = entry.rigidBody.rotation();
      inRange.push({
        pickup,
        bodyId,
        position: [pos.x, pos.y, pos.z],
        quaternion: [r.x, r.y, r.z, r.w],
      });
    }

    return inRange;
  };

  const applyMagnetPulse = (
    origin: Position,
    radius: number,
    strength: number,
    now = Date.now(),
    claimerId?: string | null
  ): LiveSalvageBody[] => {
    if (disposed) return [];
    const rSq = radius * radius;
    const affected: LiveSalvageBody[] = [];

    for (const [salvageId, pickup] of salvagePickups.entries()) {
      if (!isSalvageEligible(pickup, claimerId, now)) continue;
      const bodyId = salvageBodyIdFor(salvageId);
      const entry = entries.get(bodyId);
      if (!entry) continue;
      const pos = entry.rigidBody.translation();
      const dx = origin[0] - pos.x;
      const dy = origin[1] + 0.5 - pos.y;
      const dz = origin[2] - pos.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq > rSq) continue;

      const dist = Math.sqrt(distSq) || 0.001;
      const falloff = Math.max(0.35, 1 - dist / Math.max(0.5, radius));
      const mass = Math.max(0.2, entry.rigidBody.mass());
      const impulseMag = strength * falloff * mass;
      entry.rigidBody.applyImpulse(
        {
          x: (dx / dist) * impulseMag,
          y: (dy / dist) * impulseMag + 2.2 * mass,
          z: (dz / dist) * impulseMag,
        },
        true
      );
      const r = entry.rigidBody.rotation();
      affected.push({
        pickup,
        bodyId,
        position: [pos.x, pos.y, pos.z],
        quaternion: [r.x, r.y, r.z, r.w],
      });
    }

    return affected;
  };

  const attachPartToLiveAssembly = (
    bodyId: string,
    partId: string,
    part: Part,
    localPosition: Position,
    rotation?: QuarterTurn
  ): AttachPartResult | null => {
    if (disposed) return null;
    const entry = entries.get(bodyId);
    if (!entry) return null;

    const finalRot: QuarterTurn = rotation
      ? [...rotation]
      : [...part.rotation];
    const simPart: SimulatedPart = {
      ...part,
      id: partId,
      position: [...localPosition],
      localPosition: [...localPosition],
      rotation: finalRot,
    };

    // 1. Dynamically attach collider(s) to the existing running Rapier RigidBody
    const colDescs = createColliderDescs(RAPIER, simPart, entry.body.scale);
    const created: import("@dimforge/rapier3d-compat").Collider[] = [];
    for (const colDesc of colDescs) {
      created.push(world.createCollider(colDesc, entry.rigidBody));
    }
    entry.collidersByPartId.set(partId, created);

    // 2. Recompute compound mass & center of mass in place (preserving velocity & pose)
    const rbWithRecompute = entry.rigidBody as import("@dimforge/rapier3d-compat").RigidBody & {
      recomputeMassPropertiesFromColliders?: () => void;
    };
    if (typeof rbWithRecompute.recomputeMassPropertiesFromColliders === "function") {
      rbWithRecompute.recomputeMassPropertiesFromColliders();
    }

    // 3. Register part & attach its live PartBehaviors
    entry.body.parts.push(simPart);
    partToBodyId.set(partId, bodyId);

    const attachedBehaviors: string[] = [];
    const behaviorInstances = resolveBehaviorsForPart(simPart);
    for (const instance of behaviorInstances) {
      const behavior = getPartBehavior(instance.type);
      const ctx = buildPartContext(bodyId, entry.rigidBody, simPart, instance.config);
      behavior.onAttach?.(ctx);
      attachedBehaviors.push(behavior.kind);
      if (behavior.onTick || behavior.onCollision) {
        entry.behaviors.push({ partId, behavior, ctx });
      }
    }

    bodiesVersion += 1;

    const com = entry.rigidBody.localCom();
    return {
      bodyId,
      partId,
      mass: entry.rigidBody.mass(),
      localCom: [com.x, com.y, com.z],
      attachedBehaviors,
    };
  };

  const detachPartFromLiveAssembly = (
    bodyId: string,
    partId: string,
    cause: PartDetachedEvent["cause"] = "damage"
  ): { event: PartDetachedEvent; part: Part } | null => {
    if (disposed) return null;
    const entry = entries.get(bodyId);
    if (!entry) return null;

    const idx = entry.body.parts.findIndex((p) => p.id === partId);
    if (idx === -1) return null;
    const [removed] = entry.body.parts.splice(idx, 1);
    if (!removed) return null;

    // Remove collider(s) belonging to this part without resetting the rigid body
    const cols = entry.collidersByPartId.get(partId);
    if (cols) {
      for (const col of cols) {
        world.removeCollider(col, true);
      }
      entry.collidersByPartId.delete(partId);
    }

    // Remove behaviors belonging to this part
    for (let i = entry.behaviors.length - 1; i >= 0; i -= 1) {
      if (entry.behaviors[i]?.partId === partId) {
        entry.behaviors.splice(i, 1);
      }
    }
    partToBodyId.delete(partId);
    emittedSignals.delete(partId);
    incomingSignals.delete(partId);
    toggledParts.delete(partId);

    const t = entry.rigidBody.translation();
    const r = entry.rigidBody.rotation();
    const bodyQuat = new THREE.Quaternion(r.x, r.y, r.z, r.w);
    const localVec = new THREE.Vector3(
      removed.localPosition[0] * entry.body.scale,
      removed.localPosition[1] * entry.body.scale,
      removed.localPosition[2] * entry.body.scale
    ).applyQuaternion(bodyQuat);

    const event: PartDetachedEvent = {
      type: "partDetached",
      partId,
      cause,
      position: [t.x + localVec.x, t.y + localVec.y, t.z + localVec.z],
      quaternion: [r.x, r.y, r.z, r.w],
    };

    const plainPart: Part = {
      position: [...removed.localPosition],
      color: removed.color,
      layer: removed.layer,
      kind: removed.kind,
      material: removed.material,
      rotation: [...removed.rotation],
      ...(removed.scale ? { scale: [...removed.scale] } : {}),
      ...(removed.props ? { props: { ...removed.props } } : {}),
      ...(removed.behaviors ? { behaviors: [...removed.behaviors] } : {}),
    };

    bodiesVersion += 1;
    return { event, part: plainPart };
  };

  let disposed = false;

  return {
    get bodies() {
      return Array.from(entries.values()).map((e) => e.body);
    },

    get activeSignals() {
      const combined = new Set<string>(emittedSignals);
      for (const id of incomingSignals) combined.add(id);
      return combined;
    },

    get activeWires() {
      return activeWires;
    },

    get bodiesVersion() {
      return bodiesVersion;
    },

    step: (dt: number, input: PlayerInputState = EMPTY_PLAYER_INPUT) => {
      if (disposed) return;
      const clampedDt = Math.min(0.05, Math.max(0.001, dt));
      world.timestep = clampedDt;

      // Propagate signals along all wires (evaluating while_active / pulse / toggle / invert modes)
      incomingSignals.clear();
      activeWires.clear();
      incomingWireStats.clear();
      for (const wire of wires) {
        const rawHigh = emittedSignals.has(wire.fromPartId);
        let wireState = wireSignalStates.get(wire.id);
        if (!wireState) {
          wireState = createWireSignalState();
          wireSignalStates.set(wire.id, wireState);
        }
        const isHigh = evaluateWireMode(
          rawHigh,
          wire.condition?.mode,
          wireState,
          clampedDt,
          wire.condition?.pulseDurationSec ?? 1.0
        );
        let stat = incomingWireStats.get(wire.toPartId);
        if (!stat) {
          stat = { total: 0, active: 0, byPort: {} };
          incomingWireStats.set(wire.toPartId, stat);
        }
        stat.total += 1;
        const portKey = wire.toPort ?? "default";
        if (isHigh) {
          activeWires.add(wire.id);
          incomingSignals.add(wire.toPartId);
          stat.active += 1;
          stat.byPort[portKey] = true;
        } else if (stat.byPort[portKey] === undefined) {
          stat.byPort[portKey] = false;
        }
      }

      for (const entry of entries.values()) {
        for (const { behavior, ctx } of entry.behaviors) {
          behavior.onTick?.(clampedDt, input, ctx);
        }

        // Unified Environment Fields (global wind, localized EnvironmentZones, water buoyancy & low-G)
        if (entry.body.physicsMode === "dynamic") {
          const rb = entry.rigidBody;
          const pos = rb.translation();
          const vel = rb.linvel();
          const mass = Math.max(0.5, rb.mass());

          const sampled = environmentField
            ? sampleEnvironmentFieldAt(environmentField, [pos.x, pos.y, pos.z])
            : null;

          let wx = sampled ? sampled.wind[0] : globalWind[0];
          let wy = sampled ? sampled.wind[1] : globalWind[1];
          let wz = sampled ? sampled.wind[2] : globalWind[2];
          const localAirDensity = sampled ? sampled.airDensity : airDensity;
          const localWaterLevel = sampled ? sampled.waterLevel : waterLevel;
          const localInWater = sampled
            ? sampled.inWater
            : localWaterLevel !== null && pos.y < localWaterLevel + 0.6;
          const localWaterCurrent = sampled ? sampled.waterCurrent : waterCurrent;

          for (const zone of windZones) {
            if (
              Math.abs(pos.x - zone.center[0]) <= zone.halfExtents[0] &&
              Math.abs(pos.y - zone.center[1]) <= zone.halfExtents[1] &&
              Math.abs(pos.z - zone.center[2]) <= zone.halfExtents[2]
            ) {
              wx += zone.velocity[0];
              wy += zone.velocity[1];
              wz += zone.velocity[2];
            }
          }

          // Localized low-gravity counter-force
          if (sampled && Math.abs(sampled.gravity - gy) > 0.25) {
            const deltaG = sampled.gravity - gy;
            rb.applyImpulse({ x: 0, y: deltaG * mass * clampedDt, z: 0 }, true);
          }

          // Localized thermal updraft lift
          if (sampled && sampled.updraftLift > 0) {
            rb.applyImpulse(
              { x: 0, y: sampled.updraftLift * mass * 0.45 * clampedDt, z: 0 },
              true
            );
          }

          // Localized ice patch glide preservation
          if (sampled && sampled.activeZoneKinds.includes("ice_patch") && pos.y < groundY + 1.4) {
            rb.applyImpulse(
              {
                x: vel.x * mass * 0.35 * clampedDt,
                y: 0,
                z: vel.z * mass * 0.35 * clampedDt,
              },
              true
            );
          }

          if (wx !== 0 || wy !== 0 || wz !== 0 || localAirDensity !== 1) {
            const dragCoeff =
              0.08 * localAirDensity * Math.max(1, entry.body.parts.length * 0.35);
            rb.applyImpulse(
              {
                x: (wx - vel.x) * dragCoeff * clampedDt,
                y: (wy - vel.y) * dragCoeff * clampedDt,
                z: (wz - vel.z) * dragCoeff * clampedDt,
              },
              true
            );
          }

          if (localInWater && localWaterLevel !== null) {
            const depth = Math.min(2.5, Math.max(0, localWaterLevel + 0.6 - pos.y));
            let floatFactor = 0;
            for (const p of entry.body.parts) {
              floatFactor +=
                p.kind === "pontoon" ? 3.2 : p.kind === "wedge" ? 0.35 : 0.75;
            }
            const buoyancyImpulse =
              floatFactor * depth * Math.abs(gy) * 0.42 * clampedDt;
            const waterDrag = 2.6 * clampedDt;
            rb.applyImpulse(
              {
                x: (localWaterCurrent[0] - vel.x) * waterDrag,
                y: buoyancyImpulse - vel.y * waterDrag * 1.4,
                z: (localWaterCurrent[2] - vel.z) * waterDrag,
              },
              true
            );
          }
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

    toggleBodySwitches: (bodyId: string): boolean => {
      if (disposed) return false;
      const entry = entries.get(bodyId);
      if (!entry) return false;
      let toggledAny = false;
      for (const part of entry.body.parts) {
        if (part.kind === "switch") {
          if (toggledParts.has(part.id)) {
            toggledParts.delete(part.id);
          } else {
            toggledParts.add(part.id);
          }
          toggledAny = true;
        }
      }
      return toggledAny;
    },

    activateBodyControl: (bodyId: string, worldPoint?: Position): boolean => {
      if (disposed) return false;
      const entry = entries.get(bodyId);
      if (!entry) return false;
      let activated = false;
      const t = entry.rigidBody.translation();

      // If the user clicked a specific point on a multi-control body (e.g. two switches on one PCB),
      // target only the closest interactive control part so SW_A and SW_B toggle independently.
      let targetParts = entry.body.parts.filter(
        (p) =>
          p.kind === "switch" || p.kind === "spawner" || p.kind === "launcher"
      );
      if (worldPoint && targetParts.length > 1) {
        let best = targetParts[0]!;
        let bestDist = Infinity;
        for (const p of targetParts) {
          const wx = t.x + p.localPosition[0];
          const wy = t.y + p.localPosition[1];
          const wz = t.z + p.localPosition[2];
          const d =
            (wx - worldPoint[0]) ** 2 +
            (wy - worldPoint[1]) ** 2 +
            (wz - worldPoint[2]) ** 2;
          if (d < bestDist) {
            bestDist = d;
            best = p;
          }
        }
        targetParts = [best];
      }

      for (const part of targetParts) {
        if (part.kind === "switch") {
          if (toggledParts.has(part.id)) {
            toggledParts.delete(part.id);
          } else {
            toggledParts.add(part.id);
          }
          activated = true;
        } else if (part.kind === "spawner") {
          const spawnKind =
            part.props?.spawnKind === "patrol_bot" ? "patrol_bot" : "sphere";
          const color =
            typeof part.props?.spawnColor === "string"
              ? part.props.spawnColor
              : "#F97316";
          spawnLiveBody(
            spawnKind,
            [
              t.x + part.localPosition[0],
              t.y + part.localPosition[1] + 1.2,
              t.z + part.localPosition[2],
            ],
            color
          );
          activated = true;
        } else if (part.kind === "launcher") {
          const launchForce =
            typeof part.props?.launchForce === "number"
              ? part.props.launchForce
              : 15;
          const cx = t.x + part.localPosition[0];
          const cy = t.y + part.localPosition[1];
          const cz = t.z + part.localPosition[2];
          for (const other of entries.values()) {
            if (other.body.id === bodyId || other.body.physicsMode !== "dynamic") {
              continue;
            }
            const ot = other.rigidBody.translation();
            const dx = ot.x - cx;
            const dy = ot.y - cy;
            const dz = ot.z - cz;
            if (dx * dx + dy * dy + dz * dz <= 3.24) {
              const mass = Math.max(1, other.rigidBody.mass());
              other.rigidBody.applyImpulse(
                { x: 0, y: launchForce * mass, z: 0 },
                true
              );
            }
          }
          activated = true;
        }
      }
      return activated;
    },

    spawnLiveBody: (kind, position, color) => {
      if (disposed) return;
      spawnLiveBody(kind, position, color);
    },

    spawnLoosePart,
    removeLoosePart,
    spawnSalvageFromDetachment,
    spawnSalvagePickup,
    removeSalvagePickup,
    getSalvagePickups,
    applyMagnetAttraction,
    applyMagnetPulse,
    attachPartToLiveAssembly,
    detachPartFromLiveAssembly,

    applyBodyImpulse: (
      bodyId: string,
      impulse: Position,
      localOffset?: Position
    ) => {
      if (disposed) return;
      const entry = entries.get(bodyId);
      if (!entry || entry.body.physicsMode !== "dynamic") return;
      if (localOffset) {
        const t = entry.rigidBody.translation();
        entry.rigidBody.applyImpulseAtPoint(
          { x: impulse[0], y: impulse[1], z: impulse[2] },
          {
            x: t.x + localOffset[0],
            y: t.y + localOffset[1],
            z: t.z + localOffset[2],
          },
          true
        );
      } else {
        entry.rigidBody.applyImpulse(
          { x: impulse[0], y: impulse[1], z: impulse[2] },
          true
        );
      }
    },

    applyBodyTorque: (bodyId: string, torque: Position) => {
      if (disposed) return;
      const entry = entries.get(bodyId);
      if (!entry || entry.body.physicsMode !== "dynamic") return;
      entry.rigidBody.applyTorqueImpulse(
        { x: torque[0], y: torque[1], z: torque[2] },
        true
      );
    },

    getBodyMassProperties: (bodyId: string) => {
      if (disposed) return null;
      const entry = entries.get(bodyId);
      if (!entry) return null;
      const com = entry.rigidBody.localCom();
      const vel = entry.rigidBody.linvel();
      return {
        mass: entry.rigidBody.mass(),
        localCom: [com.x, com.y, com.z],
        linvel: [vel.x, vel.y, vel.z],
      };
    },

    syncBlueprint: (nextState: SceneState) => {
      if (disposed) return;

      // 1. Always hot-swap wires & environmentField so newly wired circuits fire on the very next frame
      wires = Object.values(nextState.wires ?? {});
      if (nextState.environmentField !== undefined) {
        environmentField = nextState.environmentField;
      }

      const nextVisible = getVisibleParts(nextState);
      const nextById = new Map(nextVisible.map((p) => [p.id, p]));
      let mutated = false;

      // 2. Remove deleted blueprint parts from the live world
      for (const [partId, bodyId] of Array.from(partToBodyId.entries())) {
        if (
          ephemeralLiveBodyIds.has(bodyId) ||
          looseParts.has(bodyId) ||
          salvageBodyIds.has(bodyId) ||
          assemblySignatures.has(bodyId)
        ) {
          continue;
        }
        if (nextById.has(partId)) continue;

        partToBodyId.delete(partId);
        emittedSignals.delete(partId);
        incomingSignals.delete(partId);
        toggledParts.delete(partId);

        const entry = entries.get(bodyId);
        if (!entry) continue;

        const remaining = entry.body.parts.filter((p) => p.id !== partId);
        if (remaining.length === 0) {
          world.removeRigidBody(entry.rigidBody);
          entries.delete(bodyId);
          mutated = true;
        } else {
          // Rebuild this body cleanly at its current pose without the deleted part
          const t = entry.rigidBody.translation();
          const r = entry.rigidBody.rotation();
          const mode = entry.body.physicsMode;
          const name = entry.body.name;
          const scale = entry.body.scale;
          world.removeRigidBody(entry.rigidBody);
          entries.delete(bodyId);
          spawnBody(
            bodyId,
            name,
            mode,
            [t.x, t.y, t.z],
            [r.x, r.y, r.z, r.w],
            scale,
            remaining
          );
          mutated = true;
        }
      }

      // 3. Collect newly added grid parts & update visual/static edits on existing parts
      const addedParts: Array<Part & { id: string }> = [];
      for (const part of nextVisible) {
        const existingBodyId = partToBodyId.get(part.id);
        if (!existingBodyId) {
          addedParts.push(part);
          continue;
        }

        const entry = entries.get(existingBodyId);
        if (!entry) continue;
        const simPart = entry.body.parts.find((p) => p.id === part.id);
        if (!simPart) continue;

        const nextPropsJson = JSON.stringify(part.props ?? {});
        const prevPropsJson = JSON.stringify(simPart.props ?? {});
        const propsChanged = nextPropsJson !== prevPropsJson;
        const desiredMode: PhysicsMode = entry.body.parts.some((p) =>
          p.id === part.id ? isPartStatic(part) : isPartStatic(p)
        )
          ? "static"
          : "dynamic";
        const modeOrColliderChanged =
          desiredMode !== entry.body.physicsMode ||
          (propsChanged &&
            (part.props?.mass !== simPart.props?.mass ||
              part.props?.restitution !== simPart.props?.restitution));

        if (propsChanged) {
          simPart.props = part.props ? { ...part.props } : undefined;
        }

        if (modeOrColliderChanged) {
          const t = entry.rigidBody.translation();
          const r = entry.rigidBody.rotation();
          const name = entry.body.name;
          const scale = entry.body.scale;
          const partsCopy = entry.body.parts.map((p) =>
            p.id === part.id
              ? {
                  ...p,
                  color: part.color,
                  material: part.material,
                  kind: part.kind,
                  props: part.props ? { ...part.props } : undefined,
                }
              : p
          );
          world.removeRigidBody(entry.rigidBody);
          entries.delete(existingBodyId);
          spawnBody(
            existingBodyId,
            name,
            desiredMode,
            [t.x, t.y, t.z],
            [r.x, r.y, r.z, r.w],
            scale,
            partsCopy
          );
          mutated = true;
          continue;
        }

        if (
          simPart.color !== part.color ||
          simPart.material !== part.material ||
          simPart.kind !== part.kind
        ) {
          simPart.color = part.color;
          simPart.material = part.material;
          simPart.kind = part.kind;
          mutated = true;
        }

        // If a single-part body (static or dynamic) was nudged, move it live in Rapier
        if (
          entry.body.parts.length === 1 &&
          (simPart.position[0] !== part.position[0] ||
            simPart.position[1] !== part.position[1] ||
            simPart.position[2] !== part.position[2])
        ) {
          simPart.position = [
            part.position[0],
            part.position[1],
            part.position[2],
          ];
          entry.rigidBody.setTranslation(
            {
              x: part.position[0],
              y: part.position[1],
              z: part.position[2],
            },
            true
          );
          if (entry.body.physicsMode === "dynamic") {
            entry.rigidBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
            entry.rigidBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
          }
          entry.body.position = [
            part.position[0],
            part.position[1],
            part.position[2],
          ];
          mutated = true;
        }
      }

      if (addedParts.length > 0) {
        const addedGroups = partitionConnectedComponents(addedParts);
        for (const group of addedGroups) {
          liveSpawnSeq += 1;
          const newBodyId = `live_grp_${liveSpawnSeq}`;
          const isStaticGroup = group.parts.some((p) => isPartStatic(p));
          spawnBody(
            newBodyId,
            newBodyId,
            isStaticGroup ? "static" : "dynamic",
            group.centroid,
            [0, 0, 0, 1],
            1,
            group.parts
          );
          mutated = true;
        }
      }

      // 4. Sync Assemblies (spawn new, remove deleted, rebuild modified)
      for (const assemblyId of Array.from(assemblySignatures.keys())) {
        if (!nextState.assemblies[assemblyId]) {
          removeAssemblyBody(assemblyId);
          mutated = true;
        }
      }

      for (const assembly of Object.values(nextState.assemblies)) {
        const prevSig = assemblySignatures.get(assembly.id);
        if (!prevSig) {
          if (Object.keys(assembly.parts).length > 0) {
            spawnAssemblyBody(assembly);
            mutated = true;
          }
          continue;
        }
        const nextPartsKey = getAssemblyPartsKey(assembly);
        const transformChanged =
          prevSig.position[0] !== assembly.transform.position[0] ||
          prevSig.position[1] !== assembly.transform.position[1] ||
          prevSig.position[2] !== assembly.transform.position[2] ||
          prevSig.quaternion[0] !== assembly.transform.quaternion[0] ||
          prevSig.quaternion[1] !== assembly.transform.quaternion[1] ||
          prevSig.quaternion[2] !== assembly.transform.quaternion[2] ||
          prevSig.quaternion[3] !== assembly.transform.quaternion[3] ||
          prevSig.scale !== assembly.transform.scale;
        if (
          prevSig.physicsMode !== assembly.physicsMode ||
          prevSig.partsKey !== nextPartsKey ||
          transformChanged
        ) {
          removeAssemblyBody(assembly.id);
          spawnAssemblyBody(assembly);
          mutated = true;
        }
      }

      if (mutated) {
        bodiesVersion += 1;
      }
    },

    exportSnapshot: (): SimRuntimeSnapshot => {
      const bodies: Record<string, SimBodyPose> = {};
      const round3 = (n: number) => Math.round(n * 1000) / 1000;
      for (const entry of entries.values()) {
        // Only need to broadcast dynamic bodies (static bodies come from Yjs)
        if (entry.body.physicsMode !== "dynamic") continue;
        const pose: SimBodyPose = {
          p: [
            round3(entry.body.position[0]),
            round3(entry.body.position[1]),
            round3(entry.body.position[2]),
          ],
          q: [
            round3(entry.body.quaternion[0]),
            round3(entry.body.quaternion[1]),
            round3(entry.body.quaternion[2]),
            round3(entry.body.quaternion[3]),
          ],
        };
        const loosePart = looseParts.get(entry.body.id);
        if (loosePart) {
          const velocity = entry.rigidBody.linvel();
          const spin = entry.rigidBody.angvel();
          pose.loosePart = loosePart;
          pose.velocity = [round3(velocity.x), round3(velocity.y), round3(velocity.z)];
          pose.angularVelocity = [round3(spin.x), round3(spin.y), round3(spin.z)];
        }
        bodies[entry.body.id] = pose;
      }
      const signals: string[] = [];
      for (const id of emittedSignals) signals.push(id);
      for (const id of incomingSignals) {
        if (!emittedSignals.has(id)) signals.push(id);
      }
      return { bodies, signals };
    },

    applyRemoteSnapshot: (snapshot: SimRuntimeSnapshot) => {
      if (disposed) return;
      for (const id of looseParts.keys()) {
        if (Object.prototype.hasOwnProperty.call(snapshot.bodies, id)) continue;
        removeLoosePart(id);
      }
      for (const [bodyId, pose] of Object.entries(snapshot.bodies)) {
        if (pose.loosePart) spawnLoosePart(bodyId, pose.loosePart);
        const entry = entries.get(bodyId);
        if (!entry) continue;
        if (pose.velocity) {
          const [x, y, z] = pose.velocity;
          entry.rigidBody.setLinvel({ x, y, z }, false);
        }
        if (pose.angularVelocity) {
          const [x, y, z] = pose.angularVelocity;
          entry.rigidBody.setAngvel({ x, y, z }, false);
        }
        entry.body.position = [pose.p[0], pose.p[1], pose.p[2]];
        entry.body.quaternion = [pose.q[0], pose.q[1], pose.q[2], pose.q[3]];
        entry.rigidBody.setTranslation(
          { x: pose.p[0], y: pose.p[1], z: pose.p[2] },
          false
        );
        entry.rigidBody.setRotation(
          { x: pose.q[0], y: pose.q[1], z: pose.q[2], w: pose.q[3] },
          false
        );
      }
      emittedSignals.clear();
      incomingSignals.clear();
      for (const id of snapshot.signals) {
        emittedSignals.add(id);
        incomingSignals.add(id);
      }
    },

    captureLiveSceneState: (baseState: SceneState): SceneState => {
      const snap = (n: number) => Math.round(n * 4) / 4;
      const nextParts: SceneState["parts"] = {};
      for (const [partId, part] of Object.entries(baseState.parts)) {
        const bodyId = partToBodyId.get(partId);
        const entry = bodyId ? entries.get(bodyId) : undefined;
        if (entry && entry.body.physicsMode === "dynamic") {
          const simPart = entry.body.parts.find((p) => p.id === partId);
          const lx = simPart ? simPart.localPosition[0] : 0;
          const ly = simPart ? simPart.localPosition[1] : 0;
          const lz = simPart ? simPart.localPosition[2] : 0;
          const t = entry.rigidBody.translation();
          nextParts[partId] = {
            ...part,
            position: [
              snap(t.x + lx),
              Math.max(0, snap(t.y + ly)),
              snap(t.z + lz),
            ],
            rotation: [...part.rotation],
            ...(part.scale ? { scale: [...part.scale] } : {}),
            ...(part.props ? { props: { ...part.props } } : {}),
          };
        } else {
          nextParts[partId] = {
            ...part,
            position: [...part.position],
            rotation: [...part.rotation],
            ...(part.scale ? { scale: [...part.scale] } : {}),
            ...(part.props ? { props: { ...part.props } } : {}),
          };
        }
      }
      return {
        ...baseState,
        bounds: baseState.bounds
          ? { min: [...baseState.bounds.min], max: [...baseState.bounds.max] }
          : null,
        parts: nextParts,
        wires: { ...(baseState.wires ?? {}) },
        assemblies: { ...baseState.assemblies },
        layers: Object.fromEntries(
          Object.entries(baseState.layers).map(([id, l]) => [id, { ...l }])
        ),
        layerOrder: [...baseState.layerOrder],
      };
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
      salvagePickups.clear();
      salvageBodyIds.clear();
      entries.clear();
      world.free();
    },
  };
};

/**
 * Convenience wrapper around `runtime.attachPartToLiveAssembly` for dynamically
 * adding a collider, recomputing compound mass/CoM, and attaching PartBehaviors
 * onto a running Rapier rigid body without resetting the simulation.
 */
export const attachPartToLiveAssembly = (
  runtime: SimulationRuntime,
  bodyId: string,
  partId: string,
  part: Part,
  localPosition: Position,
  rotation?: QuarterTurn
): AttachPartResult | null =>
  runtime.attachPartToLiveAssembly(bodyId, partId, part, localPosition, rotation);
