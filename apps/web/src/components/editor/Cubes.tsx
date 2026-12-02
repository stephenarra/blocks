import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  CHUNK_SIZE,
  cullOccludedParts,
  DEFAULT_MATERIAL_ID,
  DEFAULT_PART_KIND,
  getMaterialDefinition,
  getRigDefinition,
  partitionPartsIntoChunks,
  type ChunkCoords,
  type DecalId,
  type MaterialId,
  type QuarterTurn,
  type RigDefinition,
} from "@blocks/core";
import { useAssemblies, useVisibleParts } from "@/stores/editor/useStore";
import { planMaterialBatch } from "./batchPlan";
import { createMaterialBatch } from "./materialBatch";
import { getDecalTexture } from "./parts/decals";
import { getPartGeometry, quarterTurnToRadians } from "./parts/geometries";
import { RiggedPart, type RigMotionState } from "./RiggedPart";

export interface CubeRenderItem {
  position: readonly [x: number, y: number, z: number];
  color: string;
  id: string;
  material?: MaterialId;
  kind?: string;
  rotation?: readonly [number, number, number] | QuarterTurn;
  scale?: readonly [number, number, number];
  studs?: boolean;
  decal?: DecalId;
}

const dummy = new THREE.Object3D();
const tempColor = new THREE.Color();
const POP_DURATION_MS = 180;
const MIN_CAPACITY = 64;
const CHUNK_BOUNDING_RADIUS = Math.sqrt(3) * (CHUNK_SIZE * 0.5 + 0.5);

const nextCapacity = (count: number): number => {
  let cap = MIN_CAPACITY;
  while (cap < count) cap *= 2;
  return cap;
};

/** Snappy overshoot spring curve: 0.25 -> ~1.08 -> 1.0 */
const easeOutBack = (t: number): number => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

const PartMaterialInstancedGroup = memo(
  ({
    kind,
    materialId,
    cubes,
    chunkCoords,
  }: {
    kind: string;
    materialId: MaterialId;
    cubes: CubeRenderItem[];
    chunkCoords?: ChunkCoords;
  }) => {
    const meshRef = useRef<THREE.InstancedMesh>(null);
    const seenIdsRef = useRef<Set<string> | null>(null);
    const spawnTimesRef = useRef<Map<string, number>>(new Map());
    const mat = getMaterialDefinition(materialId);
    const geometry = useMemo(() => getPartGeometry(kind), [kind]);
    const capacity = nextCapacity(cubes.length);

    useLayoutEffect(() => {
      const mesh = meshRef.current;
      if (!mesh) return;

      mesh.count = cubes.length;

      // Assign exact per-chunk bounding sphere for Three.js frustum culling
      if (chunkCoords) {
        const [cx, cy, cz] = chunkCoords;
        const center = new THREE.Vector3(
          cx * CHUNK_SIZE + (CHUNK_SIZE - 1) * 0.5,
          cy * CHUNK_SIZE + (CHUNK_SIZE - 1) * 0.5,
          cz * CHUNK_SIZE + (CHUNK_SIZE - 1) * 0.5
        );
        if (!mesh.boundingSphere) {
          mesh.boundingSphere = new THREE.Sphere(center, CHUNK_BOUNDING_RADIUS);
        } else {
          mesh.boundingSphere.set(center, CHUNK_BOUNDING_RADIUS);
        }
      }

      const now = typeof performance !== "undefined" ? performance.now() : 0;
      const isInitialMount = seenIdsRef.current === null;
      const prevSeen = seenIdsRef.current ?? new Set<string>();
      const nextSeen = new Set<string>();

      for (let i = 0; i < cubes.length; i++) {
        const cube = cubes[i]!;
        nextSeen.add(cube.id);

        let scale = 1;
        if (!isInitialMount && !prevSeen.has(cube.id)) {
          spawnTimesRef.current.set(cube.id, now);
          scale = 0.25;
        } else {
          const startedAt = spawnTimesRef.current.get(cube.id);
          if (startedAt !== undefined) {
            const t = Math.min(1, (now - startedAt) / POP_DURATION_MS);
            if (t >= 1) {
              spawnTimesRef.current.delete(cube.id);
              scale = 1;
            } else {
              scale = 0.25 + 0.75 * easeOutBack(t);
            }
          }
        }

        dummy.position.set(
          cube.position[0],
          cube.position[1],
          cube.position[2]
        );
        const [rx, ry, rz] = quarterTurnToRadians(cube.rotation);
        dummy.rotation.set(rx, ry, rz, "XYZ");
        const [sx, sy, sz] = cube.scale ?? [1, 1, 1];
        dummy.scale.set(sx * scale, sy * scale, sz * scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        tempColor.set(cube.color);
        mesh.setColorAt(i, tempColor);
      }

      seenIdsRef.current = nextSeen;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
    }, [cubes, capacity, chunkCoords]);

    useFrame(() => {
      if (spawnTimesRef.current.size === 0) return;
      const mesh = meshRef.current;
      if (!mesh) return;

      const now = typeof performance !== "undefined" ? performance.now() : 0;
      let updated = false;

      for (let i = 0; i < cubes.length; i++) {
        const cube = cubes[i]!;
        const startedAt = spawnTimesRef.current.get(cube.id);
        if (startedAt === undefined) continue;

        const t = Math.min(1, (now - startedAt) / POP_DURATION_MS);
        const scale = t >= 1 ? 1 : 0.25 + 0.75 * easeOutBack(t);
        if (t >= 1) {
          spawnTimesRef.current.delete(cube.id);
        }

        dummy.position.set(
          cube.position[0],
          cube.position[1],
          cube.position[2]
        );
        const [rx, ry, rz] = quarterTurnToRadians(cube.rotation);
        dummy.rotation.set(rx, ry, rz, "XYZ");
        const [sx, sy, sz] = cube.scale ?? [1, 1, 1];
        dummy.scale.set(sx * scale, sy * scale, sz * scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        updated = true;
      }

      if (updated) {
        mesh.instanceMatrix.needsUpdate = true;
      }
    });

    if (cubes.length === 0) return null;

    return (
      <instancedMesh
        ref={meshRef}
        key={`${kind}-${materialId}-${capacity}`}
        name="cube"
        args={[geometry, undefined, capacity]}
        count={cubes.length}
        castShadow
        receiveShadow
        frustumCulled={Boolean(chunkCoords)}
        userData={{ cubes, materialId, kind, chunkCoords }}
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
  }
);

PartMaterialInstancedGroup.displayName = "PartMaterialInstancedGroup";

const MaterialBatch = memo(
  ({
    materialId,
    groups,
    chunkCoords,
  }: {
    materialId: MaterialId;
    groups: ReadonlyArray<{ kind: string; cubes: readonly CubeRenderItem[] }>;
    chunkCoords?: ChunkCoords;
  }) => {
    const mesh = useMemo(() => {
      try {
        return createMaterialBatch({ materialId, groups, chunkCoords });
      } catch (error) {
        console.warn("[perf] BatchedMesh prototype fell back to instancing", error);
        return null;
      }
    }, [chunkCoords, groups, materialId]);

    useEffect(() => {
      if (!mesh) return;
      return () => {
        const material = mesh.material;
        mesh.dispose();
        if (!Array.isArray(material)) material.dispose();
      };
    }, [mesh]);

    if (!mesh) {
      return (
        <>
          {groups.map((group) => (
            <PartMaterialInstancedGroup
              key={group.kind}
              kind={group.kind}
              materialId={materialId}
              cubes={[...group.cubes]}
              chunkCoords={chunkCoords}
            />
          ))}
        </>
      );
    }

    return <primitive object={mesh} />;
  }
);

MaterialBatch.displayName = "MaterialBatch";

const studGeometry = new THREE.CylinderGeometry(0.28, 0.28, 0.16, 12);

const StudsInstancedOverlay = memo(
  ({ items }: { items: CubeRenderItem[] }) => {
    const meshRef = useRef<THREE.InstancedMesh>(null);

    const studInstances = useMemo(() => {
      const list: Array<{ x: number; y: number; z: number; color: string }> = [];
      for (const item of items) {
        if (!item.studs) continue;
        const sx = Math.max(1, Math.round(item.scale?.[0] ?? 1));
        const sy = item.scale?.[1] ?? 1;
        const sz = Math.max(1, Math.round(item.scale?.[2] ?? 1));
        const topOffset = item.kind === "plate" ? -0.17 : sy * 0.5 + 0.08;
        const startX = -(sx - 1) * 0.5;
        const startZ = -(sz - 1) * 0.5;
        for (let ix = 0; ix < sx; ix++) {
          for (let iz = 0; iz < sz; iz++) {
            list.push({
              x: item.position[0] + startX + ix,
              y: item.position[1] + topOffset,
              z: item.position[2] + startZ + iz,
              color: item.color,
            });
          }
        }
      }
      return list;
    }, [items]);

    const capacity = nextCapacity(studInstances.length);

    useLayoutEffect(() => {
      const mesh = meshRef.current;
      if (!mesh) return;
      mesh.count = studInstances.length;
      for (let i = 0; i < studInstances.length; i++) {
        const s = studInstances[i]!;
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        tempColor.set(s.color);
        mesh.setColorAt(i, tempColor);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }, [studInstances, capacity]);

    if (studInstances.length === 0) return null;

    return (
      <instancedMesh
        ref={meshRef}
        key={`studs-${capacity}`}
        args={[studGeometry, undefined, capacity]}
        castShadow
        receiveShadow
        raycast={() => null}
      >
        <meshStandardMaterial roughness={0.2} metalness={0.05} />
      </instancedMesh>
    );
  }
);

StudsInstancedOverlay.displayName = "StudsInstancedOverlay";

const decalBoxGeometry = new THREE.BoxGeometry(1.016, 1.016, 1.016);

const DecalsOverlay = memo(({ items }: { items: CubeRenderItem[] }) => {
  const decalItems = useMemo(
    () => items.filter((item): item is CubeRenderItem & { decal: DecalId } => Boolean(item.decal)),
    [items]
  );

  if (decalItems.length === 0) return null;

  return (
    <>
      {decalItems.map((item) => {
        const texture = getDecalTexture(item.decal);
        if (!texture) return null;
        const [rx, ry, rz] = quarterTurnToRadians(item.rotation);
        const [sx, sy, sz] = item.scale ?? [1, 1, 1];
        return (
          <mesh
            key={`decal:${item.id}`}
            geometry={decalBoxGeometry}
            position={[item.position[0], item.position[1], item.position[2]]}
            rotation={[rx, ry, rz]}
            scale={[sx, sy, sz]}
            raycast={() => null}
          >
            <meshStandardMaterial
              map={texture}
              transparent
              alphaTest={0.05}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-1}
              roughness={0.35}
            />
          </mesh>
        );
      })}
    </>
  );
});

DecalsOverlay.displayName = "DecalsOverlay";

export const CubesRenderer = ({
  data,
  chunkCoords,
  rigMotionRef,
  batchByMaterial = false,
}: {
  data: CubeRenderItem[];
  chunkCoords?: ChunkCoords;
  rigMotionRef?: React.MutableRefObject<RigMotionState>;
  /** Collapse every shape that shares a material into one BatchedMesh. */
  batchByMaterial?: boolean;
}) => {
  const { grouped, riggedItems, batched } = useMemo(() => {
    const map = new Map<
      string,
      { kind: string; materialId: MaterialId; cubes: CubeRenderItem[] }
    >();
    const rigged: Array<{ item: CubeRenderItem; rig: RigDefinition }> = [];

    for (const item of data) {
      const kind = item.kind ?? DEFAULT_PART_KIND;
      const rig = getRigDefinition(kind);
      if (rig) {
        rigged.push({ item, rig });
        continue;
      }
      const materialId = item.material ?? DEFAULT_MATERIAL_ID;
      const key = `${kind}:${materialId}`;
      const existing = map.get(key);
      if (existing) {
        existing.cubes.push(item);
      } else {
        map.set(key, { kind, materialId, cubes: [item] });
      }
    }
    const grouped = Array.from(map.values());
    if (!batchByMaterial) {
      return { grouped, riggedItems: rigged, batched: [] as Array<{
        materialId: MaterialId;
        groups: Array<{ kind: string; cubes: CubeRenderItem[] }>;
      }> };
    }

    const byMaterial = new Map<
      MaterialId,
      Array<{ kind: string; cubes: CubeRenderItem[] }>
    >();
    for (const group of grouped) {
      const list = byMaterial.get(group.materialId) ?? [];
      list.push({ kind: group.kind, cubes: group.cubes });
      byMaterial.set(group.materialId, list);
    }
    const batchedGroups: Array<{
      materialId: MaterialId;
      groups: Array<{ kind: string; cubes: CubeRenderItem[] }>;
    }> = [];
    const remaining: typeof grouped = [];
    for (const [materialId, kindGroups] of byMaterial) {
      if (kindGroups.length > 1) {
        batchedGroups.push({ materialId, groups: kindGroups });
      } else {
        const only = kindGroups[0]!;
        remaining.push({ kind: only.kind, materialId, cubes: only.cubes });
      }
    }
    return { grouped: remaining, riggedItems: rigged, batched: batchedGroups };
  }, [batchByMaterial, data]);

  return (
    <>
      {batched.map(({ materialId, groups: kindGroups }) => (
        <MaterialBatch
          key={`batch:${materialId}`}
          materialId={materialId}
          groups={kindGroups}
          chunkCoords={chunkCoords}
        />
      ))}
      {grouped.map(({ kind, materialId, cubes }) => (
        <PartMaterialInstancedGroup
          key={`${kind}:${materialId}`}
          kind={kind}
          materialId={materialId}
          cubes={cubes}
          chunkCoords={chunkCoords}
        />
      ))}
      {riggedItems.map(({ item, rig }, idx) => (
        <RiggedPart
          key={item.id}
          rig={rig}
          position={item.position}
          rotation={item.rotation}
          scale={item.scale}
          color={item.color}
          material={item.material}
          motionRef={rigMotionRef}
          phaseSeed={idx * 1.37}
        />
      ))}
      <StudsInstancedOverlay items={data} />
      <DecalsOverlay items={data} />
    </>
  );
};

const Cubes = ({ batchOneChunk = false }: { batchOneChunk?: boolean }) => {
  const visibleParts = useVisibleParts();
  const assemblies = useAssemblies();

  // Cull 100%-enclosed interior opaque cubes and partition into 16×16×16 frustum-culled chunks
  const chunks = useMemo(() => {
    const culled = cullOccludedParts(visibleParts);
    return partitionPartsIntoChunks(culled);
  }, [visibleParts]);
  const batchKey = useMemo(
    () => (batchOneChunk ? planMaterialBatch(chunks).chunkKey : null),
    [batchOneChunk, chunks]
  );

  return (
    <>
      {chunks.map((chunk) => (
        <CubesRenderer
          key={chunk.key}
          data={chunk.parts}
          chunkCoords={chunk.coords}
          batchByMaterial={chunk.key === batchKey}
        />
      ))}
      {assemblies.map((assembly) => {
        const assemblyParts: CubeRenderItem[] = Object.entries(
          assembly.parts
        ).map(([id, part]) => ({ id, ...part }));
        return (
          <group
            key={assembly.id}
            name={`assembly:${assembly.id}`}
            position={assembly.transform.position}
            quaternion={assembly.transform.quaternion}
            scale={assembly.transform.scale}
          >
            <CubesRenderer data={assemblyParts} />
          </group>
        );
      })}
    </>
  );
};

export default Cubes;
