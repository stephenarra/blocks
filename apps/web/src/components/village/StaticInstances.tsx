import { memo, useLayoutEffect, useRef } from "react";
import * as T from "three";

const ignore = () => null;

/**
 * One static InstancedMesh for a geometry/material pair. Matrices are copied
 * once; nothing animates, so there is no per-frame work beyond the draw call.
 */
export const StaticInstances = memo(function StaticInstances({
  geometry,
  material,
  matrices,
  castShadow = false,
  receiveShadow = false,
}: {
  geometry: T.BufferGeometry;
  material: T.Material;
  matrices: T.Matrix4[];
  castShadow?: boolean;
  receiveShadow?: boolean;
}) {
  const ref = useRef<T.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    for (let i = 0; i < matrices.length; i++) mesh.setMatrixAt(i, matrices[i]!);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [matrices, geometry, material]);
  if (matrices.length === 0) return null;
  return (
    <instancedMesh
      ref={ref}
      args={[geometry, material, matrices.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      raycast={ignore}
      frustumCulled
    />
  );
});
