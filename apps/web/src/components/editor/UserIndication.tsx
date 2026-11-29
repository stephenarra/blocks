import { useMemo } from "react";
import * as THREE from "three";
import {
  expandSymmetryPositions,
  getStampDefinition,
  rotateStampParts,
} from "@blocks/core";
import {
  type AwarenessProps,
  COLOR_MODE,
  DRAW_MODE,
  STAMP_MODE,
} from "@/stores/editor/store";
import {
  useLocalState,
  useSharedState,
  useStore,
  useUsers,
} from "@/stores/editor/useStore";
import { getPartGeometry, quarterTurnToRadians } from "./parts/geometries";

const NO_RAYCAST = () => null;

const arr = [DRAW_MODE, COLOR_MODE] as string[];
const getColor = (data: AwarenessProps) => {
  if (arr.includes(data.mode)) return data.color;
  return "white";
};

/**
 * Crisp glowing rim + center pull-dot on the exact targeted block face so the user
 * immediately sees which face will receive a click or Push/Pull extrude.
 */
const TargetFaceHighlight = ({
  cubePosition,
  faceDirection,
  scale,
}: {
  cubePosition: readonly [number, number, number];
  faceDirection: readonly [number, number, number];
  scale: number;
}) => {
  const { position, quaternion, borderGeometry } = useMemo(() => {
    const normal = new THREE.Vector3(
      faceDirection[0],
      faceDirection[1],
      faceDirection[2]
    ).normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      normal
    );
    const offset = scale * 0.508;
    const pos: [number, number, number] = [
      cubePosition[0] + normal.x * offset,
      cubePosition[1] + normal.y * offset,
      cubePosition[2] + normal.z * offset,
    ];
    const half = scale * 0.48;
    const pts = [
      new THREE.Vector3(-half, -half, 0),
      new THREE.Vector3(half, -half, 0),
      new THREE.Vector3(half, half, 0),
      new THREE.Vector3(-half, half, 0),
    ];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    return { position: pos, quaternion: quat, borderGeometry: geo };
  }, [cubePosition, faceDirection, scale]);

  return (
    <group position={position} quaternion={quaternion}>
      <lineLoop geometry={borderGeometry} raycast={NO_RAYCAST}>
        <lineBasicMaterial color="#38BDF8" transparent opacity={0.95} />
      </lineLoop>
      <mesh raycast={NO_RAYCAST}>
        <circleGeometry args={[scale * 0.11, 16]} />
        <meshBasicMaterial
          color="#38BDF8"
          transparent
          opacity={0.8}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
};

/**
 * Vertical "Height Pin" dropped straight from a floating hover ghost down to the floor/workplane
 * so the user's eye instantaneously reads exact (X, Y, Z) 3D depth.
 */
const DepthStem = ({
  position,
  scale,
  floorY,
  color,
}: {
  position: readonly [number, number, number];
  scale: number;
  floorY: number;
  color: string;
}) => {
  const bottomY = position[1] - scale * 0.5;
  const height = bottomY - floorY;

  const lineGeometry = useMemo(() => {
    if (height <= 0.05) return null;
    const pts = [
      new THREE.Vector3(position[0], bottomY, position[2]),
      new THREE.Vector3(position[0], floorY + 0.01, position[2]),
    ];
    return new THREE.BufferGeometry().setFromPoints(pts);
  }, [position, bottomY, floorY, height]);

  if (!lineGeometry || height <= 0.05) return null;

  return (
    <group>
      <lineSegments geometry={lineGeometry} raycast={NO_RAYCAST}>
        <lineBasicMaterial color={color} transparent opacity={0.55} />
      </lineSegments>
      <mesh
        position={[position[0], floorY + 0.015, position[2]]}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={NO_RAYCAST}
      >
        <ringGeometry args={[scale * 0.22, scale * 0.36, 20]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.5}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
};

export default function UserIndication() {
  const { clientId } = useStore();
  const {
    position: selfPosition,
    mode: selfMode,
    color: selfColor,
    partKind: selfPartKind,
    partRotation: selfPartRotation,
    activeStampId: selfActiveStampId,
    symmetry,
    detailScale,
    autoOrient,
    hoverRotation,
    hoverCubePosition,
    hoverFaceDirection,
    workplaneY,
  } = useLocalState();
  const { bounds } = useSharedState();
  const users = useUsers();

  const referenceFloorY = workplaneY > 0 ? workplaneY - 0.5 : -0.5;

  // Render local user's hover directly from localState (60fps zero-latency even when solo awareness
  // broadcasts are suppressed), and render remote peers from Yjs awareness.
  const entries: Array<[number, AwarenessProps]> = [];
  if (selfPosition) {
    entries.push([
      clientId,
      {
        name: "You",
        color: selfColor,
        mode: selfMode,
        position: [...selfPosition],
        partKind: selfPartKind,
        partRotation: [...selfPartRotation],
        detailScale,
        activeStampId: selfActiveStampId,
      },
    ]);
  }
  for (const [id, data] of users.entries()) {
    if (id !== clientId && data.position) {
      entries.push([id, data]);
    }
  }

  return (
    <>
      {entries.map(([id, data]) => {
          const isSelf = id === clientId;
          const opacity = isSelf ? 0.5 : 0.3;

          if (data.mode === STAMP_MODE) {
            const stamp = getStampDefinition(data.activeStampId);
            const rotatedParts = rotateStampParts(
              stamp.parts,
              data.partRotation?.[1] ?? 0
            );
            return (
              <group key={id}>
                <group position={data.position}>
                  {rotatedParts.map((part, idx) => (
                    <mesh
                      key={idx}
                      position={part.offset}
                      rotation={quarterTurnToRadians(part.rotation)}
                      geometry={getPartGeometry(part.kind)}
                      raycast={NO_RAYCAST}
                    >
                      <meshBasicMaterial
                        color={
                          part.useActiveColor
                            ? data.color
                            : part.color ?? data.color
                        }
                        opacity={opacity}
                        transparent={true}
                      />
                    </mesh>
                  ))}
                </group>
                {isSelf && (
                  <DepthStem
                    position={data.position}
                    scale={1}
                    floorY={referenceFloorY}
                    color="#8B5CF6"
                  />
                )}
              </group>
            );
          }

          const isDraw = data.mode === DRAW_MODE;
          const geometry = getPartGeometry(isDraw ? data.partKind : "cube");
          const activeRot =
            isSelf && isDraw && autoOrient && hoverRotation
              ? hoverRotation
              : data.partRotation;
          const rotation = isDraw
            ? quarterTurnToRadians(activeRot)
            : ([0, 0, 0] as [number, number, number]);
          const ghostScale = isDraw
            ? isSelf
              ? detailScale
              : data.detailScale ?? 1
            : 1;

          const positions =
            isSelf &&
            isDraw &&
            (symmetry.x || symmetry.y || symmetry.z || symmetry.radial4)
              ? expandSymmetryPositions(
                  [data.position],
                  symmetry,
                  bounds as never,
                  detailScale
                )
              : [data.position];

          return (
            <group key={id}>
              {positions.map((pos, idx) => (
                <mesh
                  key={idx}
                  position={pos}
                  rotation={rotation}
                  scale={[ghostScale, ghostScale, ghostScale]}
                  geometry={geometry}
                  raycast={NO_RAYCAST}
                >
                  <meshBasicMaterial
                    color={getColor(data)}
                    opacity={idx === 0 ? opacity : opacity * 0.65}
                    transparent={true}
                  />
                </mesh>
              ))}
              {isSelf && isDraw && hoverCubePosition && hoverFaceDirection && (
                <TargetFaceHighlight
                  cubePosition={hoverCubePosition}
                  faceDirection={hoverFaceDirection}
                  scale={ghostScale}
                />
              )}
              {isSelf && isDraw && (
                <DepthStem
                  position={data.position}
                  scale={ghostScale}
                  floorY={referenceFloorY}
                  color="#3B82F6"
                />
              )}
            </group>
          );
        })}
    </>
  );
}
