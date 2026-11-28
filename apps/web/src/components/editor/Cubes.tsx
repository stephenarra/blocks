import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import {
  DEFAULT_MATERIAL_ID,
  MATERIALS,
  type MaterialId,
} from "@blocks/core";
import { useVisibleCubes } from "@/stores/editor/useStore";

export interface CubeRenderItem {
  position: readonly [x: number, y: number, z: number];
  color: string;
  id: string;
  material?: MaterialId;
}

const dummy = new THREE.Object3D();
const tempColor = new THREE.Color();

const MaterialInstancedGroup = ({
  materialId,
  cubes,
}: {
  materialId: MaterialId;
  cubes: CubeRenderItem[];
}) => {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const mat = MATERIALS[materialId] ?? MATERIALS[DEFAULT_MATERIAL_ID];

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;

    for (let i = 0; i < cubes.length; i++) {
      const cube = cubes[i]!;
      dummy.position.set(cube.position[0], cube.position[1], cube.position[2]);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      tempColor.set(cube.color);
      mesh.setColorAt(i, tempColor);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
  }, [cubes]);

  if (cubes.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      key={`${materialId}-${cubes.length}`}
      name="cube"
      args={[undefined, undefined, cubes.length]}
      castShadow
      receiveShadow
      frustumCulled={false}
      userData={{ cubes, materialId }}
    >
      <boxGeometry />
      <meshStandardMaterial
        roughness={mat.roughness}
        metalness={mat.metalness}
        transparent={mat.transparent}
        opacity={mat.opacity}
        emissive={mat.emissiveIntensity > 0 ? "#ffffff" : "#000000"}
        emissiveIntensity={mat.emissiveIntensity}
      />
    </instancedMesh>
  );
};

export const CubesRenderer = ({ data }: { data: CubeRenderItem[] }) => {
  const grouped = useMemo(() => {
    const map = new Map<MaterialId, CubeRenderItem[]>();
    for (const item of data) {
      const matId = item.material ?? DEFAULT_MATERIAL_ID;
      const list = map.get(matId);
      if (list) {
        list.push(item);
      } else {
        map.set(matId, [item]);
      }
    }
    return Array.from(map.entries());
  }, [data]);

  return (
    <>
      {grouped.map(([materialId, cubes]) => (
        <MaterialInstancedGroup
          key={materialId}
          materialId={materialId}
          cubes={cubes}
        />
      ))}
    </>
  );
};

const Cubes = () => {
  const data = useVisibleCubes();
  return <CubesRenderer data={data} />;
};

export default Cubes;
