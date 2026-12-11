import * as THREE from "three";
import { type ThreeEvent, type Vector3 } from "@react-three/fiber";
import { Edges } from "@react-three/drei";
import { type Position, type QuarterTurn, type Scale3 } from "@blocks/core";
import {
  useActions,
  useLocalState,
  useSelectedAssembly,
  useSelectedCubes,
} from "@/stores/editor/useStore";
import { getPartGeometry, quarterTurnToRadians } from "./parts/geometries";

const SelectedPart = ({
  position,
  color,
  kind,
  rotation,
  scale,
}: {
  position: Vector3;
  color: string;
  kind?: string;
  rotation?: readonly [number, number, number] | QuarterTurn;
  scale?: readonly [number, number, number] | Scale3;
}) => {
  const geometry = getPartGeometry(kind);
  const scaleTuple: [number, number, number] = scale
    ? [scale[0], scale[1], scale[2]]
    : [1, 1, 1];
  return (
    <mesh
      position={position}
      rotation={quarterTurnToRadians(rotation)}
      scale={scaleTuple}
      geometry={geometry}
    >
      <meshStandardMaterial color={color} transparent opacity={0} />
      <Edges visible={true} scale={1.02} threshold={15} renderOrder={1000}>
        <meshBasicMaterial transparent color="#2563eb" side={THREE.DoubleSide} />
      </Edges>
    </mesh>
  );
};

interface MoveHandleProps {
  center: Position;
  dir: Position;
  offset: number;
  color: string;
  rotation: [number, number, number];
  step: number;
  onNudge: (delta: Position) => void;
}

const MoveHandle = ({
  center,
  dir,
  offset,
  color,
  rotation,
  step,
  onNudge,
}: MoveHandleProps) => {
  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onNudge([dir[0] * step, dir[1] * step, dir[2] * step]);
  };

  return (
    <mesh
      position={[
        center[0] + dir[0] * offset,
        center[1] + dir[1] * offset,
        center[2] + dir[2] * offset,
      ]}
      rotation={rotation}
      onClick={handleClick}
      onPointerDown={(e) => e.stopPropagation()}
      renderOrder={1001}
    >
      <coneGeometry args={[0.22, 0.52, 12]} />
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={0.25}
        depthTest={false}
        transparent
        opacity={0.92}
      />
    </mesh>
  );
};

const SelectedCubes = () => {
  const partData = useSelectedCubes();
  const selectedAssembly = useSelectedAssembly();
  const { detailScale } = useLocalState();
  const { nudgeSelected, nudgeSelectedAssembly } = useActions();

  const data = selectedAssembly
    ? Object.entries(selectedAssembly.parts).map(([id, part]) => ({
        id,
        ...part,
        position: [
          part.position[0] + selectedAssembly.transform.position[0],
          part.position[1] + selectedAssembly.transform.position[1],
          part.position[2] + selectedAssembly.transform.position[2],
        ] as Position,
      }))
    : partData;

  const onNudge = selectedAssembly ? nudgeSelectedAssembly : nudgeSelected;

  if (data.length === 0) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const d of data) {
    const sx = (d.scale?.[0] ?? 1) * 0.5;
    const sy = (d.scale?.[1] ?? 1) * 0.5;
    const sz = (d.scale?.[2] ?? 1) * 0.5;
    minX = Math.min(minX, d.position[0] - sx);
    maxX = Math.max(maxX, d.position[0] + sx);
    minY = Math.min(minY, d.position[1] - sy);
    maxY = Math.max(maxY, d.position[1] + sy);
    minZ = Math.min(minZ, d.position[2] - sz);
    maxZ = Math.max(maxZ, d.position[2] + sz);
  }

  const center: Position = [
    (minX + maxX) / 2,
    (minY + maxY) / 2,
    (minZ + maxZ) / 2,
  ];
  const halfX = (maxX - minX) / 2 + 0.65;
  const halfY = (maxY - minY) / 2 + 0.65;
  const halfZ = (maxZ - minZ) / 2 + 0.65;

  return (
    <>
      {data.map((d) => (
        <SelectedPart
          key={d.id}
          position={d.position}
          color={d.color}
          kind={d.kind}
          rotation={d.rotation}
          scale={d.scale}
        />
      ))}

      {/* Direct 3D Move Gizmo handles around the selection */}
      <group>
        <MoveHandle
          center={center}
          dir={[1, 0, 0]}
          offset={halfX}
          color="#ef4444"
          rotation={[0, 0, -Math.PI / 2]}
          step={detailScale}
          onNudge={onNudge}
        />
        <MoveHandle
          center={center}
          dir={[-1, 0, 0]}
          offset={halfX}
          color="#ef4444"
          rotation={[0, 0, Math.PI / 2]}
          step={detailScale}
          onNudge={onNudge}
        />
        <MoveHandle
          center={center}
          dir={[0, 1, 0]}
          offset={halfY}
          color="#22c55e"
          rotation={[0, 0, 0]}
          step={detailScale}
          onNudge={onNudge}
        />
        <MoveHandle
          center={center}
          dir={[0, -1, 0]}
          offset={halfY}
          color="#22c55e"
          rotation={[Math.PI, 0, 0]}
          step={detailScale}
          onNudge={onNudge}
        />
        <MoveHandle
          center={center}
          dir={[0, 0, 1]}
          offset={halfZ}
          color="#3b82f6"
          rotation={[Math.PI / 2, 0, 0]}
          step={detailScale}
          onNudge={onNudge}
        />
        <MoveHandle
          center={center}
          dir={[0, 0, -1]}
          offset={halfZ}
          color="#3b82f6"
          rotation={[-Math.PI / 2, 0, 0]}
          step={detailScale}
          onNudge={onNudge}
        />
      </group>
    </>
  );
};

export default SelectedCubes;
