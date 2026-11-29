import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import {
  DEFAULT_MATERIAL_ID,
  DEFAULT_PART_KIND,
  MATERIALS,
  type MaterialId,
  type QuarterTurn,
} from "@blocks/core";
import { useVisibleCubes } from "@/stores/editor/useStore";
import { getPartGeometry, quarterTurnToRadians } from "./parts/geometries";

export interface CubeRenderItem {
  position: readonly [x: number, y: number, z: number];
  color: string;
  id: string;
  material?: MaterialId;
  kind?: string;
  rotation?: readonly [number, number, number] | QuarterTurn;
}

const dummy = new THREE.Object3D();
const tempColor = new THREE.Color();

const PartMaterialInstancedGroup = ({
  kind,
  materialId,
  cubes,
}: {
  kind: string;
  materialId: MaterialId;
  cubes: CubeRenderItem[];
}) => {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const mat = MATERIALS[materialId] ?? MATERIALS[DEFAULT_MATERIAL_ID];
  const geometry = useMemo(() => getPartGeometry(kind), [kind]);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;

    for (let i = 0; i < cubes.length; i++) {
      const cube = cubes[i]!;
      dummy.position.set(cube.position[0], cube.position[1], cube.position[2]);
      const [rx, ry, rz] = quarterTurnToRadians(cube.rotation);
      dummy.rotation.set(rx, ry, rz, "XYZ");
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
      key={`${kind}-${materialId}-${cubes.length}`}
      name="cube"
      args={[geometry, undefined, cubes.length]}
      castShadow
      receiveShadow
      frustumCulled={false}
      userData={{ cubes, materialId, kind }}
    >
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
    const map = new Map<
      string,
      { kind: string; materialId: MaterialId; cubes: CubeRenderItem[] }
    >();
    for (const item of data) {
      const kind = item.kind ?? DEFAULT_PART_KIND;
      const materialId = item.material ?? DEFAULT_MATERIAL_ID;
      const key = `${kind}:${materialId}`;
      const existing = map.get(key);
      if (existing) {
        existing.cubes.push(item);
      } else {
        map.set(key, { kind, materialId, cubes: [item] });
      }
    }
    return Array.from(map.values());
  }, [data]);

  return (
    <>
      {grouped.map(({ kind, materialId, cubes }) => (
        <PartMaterialInstancedGroup
          key={`${kind}:${materialId}`}
          kind={kind}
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
