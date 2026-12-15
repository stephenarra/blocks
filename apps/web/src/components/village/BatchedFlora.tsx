import { memo, useLayoutEffect, useMemo, useRef, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as T from "three";
import type { VillageSimState } from "@blocks/core";
import type { WillowCardMaterialHandle } from "./willowCards";
import { sampleWindGust } from "./LivingNature3D";
import { StaticInstances } from "./StaticInstances";

const ignore = () => null;
const UP = new T.Vector3(0, 1, 0);

export interface AppleTreePlacement {
  key: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
}

/**
 * Draws every spring blossom tree with two instanced trunk calls and one
 * instanced canopy card call. Per-tree wind sway is applied by updating the
 * canopy instance matrices once per frame.
 */
export const AppleGrove3D = memo(function AppleGrove3D({
  trees,
  trunkGeo,
  cardGeo,
  cardMaterial,
  material,
  inkMaterial,
  simStateRef,
}: {
  trees: readonly AppleTreePlacement[];
  trunkGeo: T.BufferGeometry;
  cardGeo: T.BufferGeometry;
  cardMaterial: WillowCardMaterialHandle;
  material: T.Material;
  inkMaterial: T.Material;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const canopyRef = useRef<T.InstancedMesh>(null);

  const roots = useMemo(
    () =>
      trees.map((tree) =>
        new T.Matrix4().compose(
          new T.Vector3(tree.x, tree.y - 0.03, tree.z),
          new T.Quaternion().setFromAxisAngle(UP, tree.rotY),
          new T.Vector3(tree.scale, tree.scale, tree.scale)
        )
      ),
    [trees]
  );

  const scratch = useMemo(
    () => ({
      matrix: new T.Matrix4(),
      local: new T.Matrix4(),
      quaternion: new T.Quaternion(),
      euler: new T.Euler(),
      zero: new T.Vector3(),
      one: new T.Vector3(1, 1, 1),
    }),
    []
  );

  const updateCanopy = (time: number) => {
    const mesh = canopyRef.current;
    if (!mesh) return;
    for (let i = 0; i < trees.length; i++) {
      const tree = trees[i]!;
      const phase = tree.x * 0.38 + tree.z * 0.27;
      const gustWave = sampleWindGust(tree.x, tree.z, time);
      const breeze =
        Math.sin(time * 1.15 + phase) * 0.55 +
        Math.sin(time * 2.25 + phase * 1.7) * 0.28 +
        gustWave * 1.35;
      scratch.euler.set(
        (Math.cos(time * 0.85 + phase) * 0.45 + gustWave * 0.55) * 0.032,
        0,
        -breeze * 0.032
      );
      scratch.quaternion.setFromEuler(scratch.euler);
      scratch.local.compose(scratch.zero, scratch.quaternion, scratch.one);
      scratch.matrix.multiplyMatrices(roots[i]!, scratch.local);
      mesh.setMatrixAt(i, scratch.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  const updateUniforms = (time: number) => {
    const last = trees[trees.length - 1];
    cardMaterial.material.uniforms.uTime!.value = time;
    if (last) {
      cardMaterial.material.uniforms.uGust!.value = sampleWindGust(
        last.x,
        last.z,
        time
      );
    }
  };

  useLayoutEffect(() => {
    const time = simStateRef.current.elapsed;
    updateUniforms(time);
    updateCanopy(time);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roots, cardMaterial, simStateRef]);

  useFrame(() => {
    const time = simStateRef.current.elapsed;
    updateUniforms(time);
    updateCanopy(time);
  });

  if (trees.length === 0) return null;

  return (
    <group name="village-apple-grove">
      <StaticInstances
        geometry={trunkGeo}
        material={material}
        matrices={roots}
        castShadow
        receiveShadow
      />
      <StaticInstances
        geometry={trunkGeo}
        material={inkMaterial}
        matrices={roots}
      />
      <instancedMesh
        ref={canopyRef}
        args={[cardGeo, cardMaterial.material, trees.length]}
        customDepthMaterial={cardMaterial.depthMaterial}
        castShadow
        receiveShadow
        raycast={ignore}
        frustumCulled={false}
      />
    </group>
  );
});

export interface ReedPlacement {
  key: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
}

/**
 * Draws all riverbank reed tufts in three instanced batches (one per geometry
 * variant) while keeping each tuft's individual wind sway.
 */
export const BatchedReeds3D = memo(function BatchedReeds3D({
  reeds,
  geometries,
  material,
  simStateRef,
}: {
  reeds: readonly ReedPlacement[];
  geometries: readonly [T.BufferGeometry, T.BufferGeometry, T.BufferGeometry];
  material: T.Material;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const refs = useRef<Array<T.InstancedMesh | null>>([]);
  const batches = useMemo(() => {
    const groups: ReedPlacement[][] = [[], [], []];
    for (const reed of reeds) {
      const index = Math.min(
        geometries.length - 1,
        Math.max(0, Math.floor((reed.rotY * geometries.length) / (2 * Math.PI)))
      );
      groups[index]!.push(reed);
    }
    return groups;
  }, [reeds, geometries]);
  const dummy = useMemo(() => new T.Object3D(), []);

  const update = (time: number) => {
    for (let g = 0; g < batches.length; g++) {
      const mesh = refs.current[g];
      if (!mesh) continue;
      const group = batches[g]!;
      for (let i = 0; i < group.length; i++) {
        const reed = group[i]!;
        const phase = reed.x * 0.71 + reed.z * 0.53;
        const gust = sampleWindGust(reed.x, reed.z, time);
        const bend = Math.sin(time * 1.9 + phase) * 0.045 + gust * 0.14;
        dummy.position.set(reed.x, reed.y, reed.z);
        dummy.rotation.set(bend * 0.45, reed.rotY, -bend);
        dummy.scale.setScalar(reed.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  };

  useLayoutEffect(() => {
    update(simStateRef.current.elapsed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batches, simStateRef]);

  useFrame(() => {
    update(simStateRef.current.elapsed);
  });

  return (
    <group name="village-reeds">
      {batches.map((group, i) =>
        group.length > 0 ? (
          <instancedMesh
            key={i}
            ref={(el) => {
              refs.current[i] = el;
            }}
            args={[geometries[i]!, material, group.length]}
            receiveShadow
            raycast={ignore}
            frustumCulled={false}
          />
        ) : null
      )}
    </group>
  );
});
