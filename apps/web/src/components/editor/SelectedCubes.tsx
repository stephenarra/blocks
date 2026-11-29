import * as THREE from "three";
import { type Vector3 } from "@react-three/fiber";
import { Edges } from "@react-three/drei";
import { type QuarterTurn } from "@blocks/core";
import { useSelectedCubes } from "@/stores/editor/useStore";
import { getPartGeometry, quarterTurnToRadians } from "./parts/geometries";

const SelectedPart = ({
  position,
  color,
  kind,
  rotation,
}: {
  position: Vector3;
  color: string;
  kind?: string;
  rotation?: readonly [number, number, number] | QuarterTurn;
}) => {
  const geometry = getPartGeometry(kind);
  return (
    <mesh
      position={position}
      rotation={quarterTurnToRadians(rotation)}
      geometry={geometry}
    >
      <meshStandardMaterial color={color} transparent opacity={0} />
      <Edges visible={true} scale={1.01} threshold={15} renderOrder={1000}>
        <meshBasicMaterial transparent color="#333" side={THREE.DoubleSide} />
      </Edges>
    </mesh>
  );
};

const SelectedCubes = () => {
  const data = useSelectedCubes();

  return (
    <>
      {data.map((d) => (
        <SelectedPart
          key={d.id}
          position={d.position}
          color={d.color}
          kind={d.kind}
          rotation={d.rotation}
        />
      ))}
    </>
  );
};

export default SelectedCubes;
