import { memo, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  buildRigTree,
  DEFAULT_MATERIAL_ID,
  evaluateRigPose,
  getMaterialDefinition,
  type MaterialId,
  type QuarterTurn,
  type RigDefinition,
  type RigTreeNode,
} from "@blocks/core";
import { getPartGeometry, quarterTurnToRadians } from "./parts/geometries";

export interface RigMotionState {
  /** Horizontal speed in world units/sec */
  speed: number;
  /** Target heading yaw in radians (where +Z is 0, atan2(vx, vz)) */
  heading?: number;
  /** Whether the host part is currently receiving a wire signal */
  signaled?: boolean;
}

interface RiggedPartProps {
  rig: RigDefinition;
  position: readonly [number, number, number];
  rotation?: readonly [number, number, number] | QuarterTurn;
  scale?: readonly [number, number, number];
  color: string;
  material?: MaterialId;
  /** Live velocity/heading driver (provided during PlaySimulation; idles gently when omitted) */
  motionRef?: React.MutableRefObject<RigMotionState>;
  /** Seed to desynchronize idle cycles between multiple rigs */
  phaseSeed?: number;
}

const RigNodeMesh = memo(
  ({
    treeNode,
    hostColor,
    hostMaterial,
    registerBone,
  }: {
    treeNode: RigTreeNode;
    hostColor: string;
    hostMaterial: MaterialId;
    registerBone: (id: string, group: THREE.Group | null) => void;
  }) => {
    const { node, children } = treeNode;
    const geometry = useMemo(
      () => getPartGeometry(node.partKind),
      [node.partKind]
    );
    const matDef = getMaterialDefinition(node.material ?? hostMaterial);
    const color = node.color ?? hostColor;
    const offset = node.offset ?? [0, 0, 0];

    return (
      <group
        ref={(el) => registerBone(node.id, el)}
        name={`rig_bone:${node.id}`}
        position={node.pivot}
        rotation={node.rotation ?? [0, 0, 0]}
      >
        <mesh
          geometry={geometry}
          position={offset}
          scale={node.scale}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial
            color={color}
            roughness={matDef.roughness}
            metalness={matDef.metalness}
            transparent={matDef.transparent}
            opacity={matDef.opacity}
            emissive={matDef.emissiveIntensity > 0 ? color : "#000000"}
            emissiveIntensity={matDef.emissiveIntensity}
          />
        </mesh>
        {children.map((child) => (
          <RigNodeMesh
            key={child.node.id}
            treeNode={child}
            hostColor={hostColor}
            hostMaterial={hostMaterial}
            registerBone={registerBone}
          />
        ))}
      </group>
    );
  }
);
RigNodeMesh.displayName = "RigNodeMesh";

const normalizeAngleDelta = (delta: number): number => {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/**
 * Hierarchical 3D runtime renderer for any @blocks/core RigDefinition.
 * Evaluates procedural joint motions at 60fps directly on Three.js bone groups (zero React re-renders).
 */
export const RiggedPart = memo(
  ({
    rig,
    position,
    rotation,
    scale,
    color,
    material = DEFAULT_MATERIAL_ID,
    motionRef,
    phaseSeed = 0,
  }: RiggedPartProps) => {
    const rootRef = useRef<THREE.Group>(null);
    const boneRefs = useRef<Map<string, THREE.Group>>(new Map());
    const currentYawRef = useRef<number>(
      rotation ? quarterTurnToRadians(rotation)[1] : 0
    );
    const timeRef = useRef<number>(phaseSeed);

    const tree = useMemo(() => buildRigTree(rig), [rig]);
    const restEuler = useMemo<[number, number, number]>(
      () => (rotation ? quarterTurnToRadians(rotation) : [0, 0, 0]),
      [rotation]
    );

    const registerBone = (id: string, group: THREE.Group | null) => {
      if (group) {
        boneRefs.current.set(id, group);
      } else {
        boneRefs.current.delete(id);
      }
    };

    useFrame((_, rawDelta) => {
      const dt = Math.min(rawDelta, 0.05);
      timeRef.current += dt;

      const motion = motionRef?.current;
      const speed = motion?.speed ?? 0;
      const poses = evaluateRigPose(rig, {
        timeSec: timeRef.current,
        speed,
        signaled: motion?.signaled,
      });

      for (const [boneId, pose] of Object.entries(poses)) {
        const group = boneRefs.current.get(boneId);
        if (!group) continue;
        group.position.set(
          pose.position[0],
          pose.position[1],
          pose.position[2]
        );
        group.rotation.set(
          pose.rotation[0],
          pose.rotation[1],
          pose.rotation[2]
        );
      }

      // Smoothly turn the rig to face its horizontal travel velocity when moving
      if (
        rig.faceVelocity &&
        rootRef.current &&
        motion &&
        motion.speed > 0.3 &&
        typeof motion.heading === "number"
      ) {
        const diff = normalizeAngleDelta(motion.heading - currentYawRef.current);
        currentYawRef.current += diff * Math.min(1, dt * 10);
        rootRef.current.rotation.set(
          restEuler[0],
          currentYawRef.current,
          restEuler[2]
        );
      }
    });

    return (
      <group
        ref={rootRef}
        name={`rig_root:${rig.id}`}
        position={[position[0], position[1], position[2]]}
        rotation={restEuler}
        scale={scale ? [scale[0], scale[1], scale[2]] : [1, 1, 1]}
      >
        {tree.map((rootNode) => (
          <RigNodeMesh
            key={rootNode.node.id}
            treeNode={rootNode}
            hostColor={color}
            hostMaterial={material}
            registerBone={registerBone}
          />
        ))}
      </group>
    );
  }
);
RiggedPart.displayName = "RiggedPart";
