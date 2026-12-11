import * as THREE from "three";
import {
  CHUNK_SIZE,
  DEFAULT_PART_KIND,
  resolveSolid,
  type ChunkCoords,
  type MaterialId,
  type QuarterTurn,
} from "@blocks/core";
import { createPartMaterial } from "./partMaterial";
import { applyPartColorJitter } from "./parts/colorJitter";
import { getPartGeometry, quarterTurnToRadians } from "./parts/geometries";

export interface MaterialBatchCube {
  id: string;
  position: readonly [number, number, number];
  color: string;
  rotation?: readonly [number, number, number];
  scale?: readonly [number, number, number];
}

const CHUNK_BOUNDING_RADIUS = Math.sqrt(3) * (CHUNK_SIZE * 0.5 + 0.5);
const dummy = new THREE.Object3D();
const tempColor = new THREE.Color();

/**
 * BatchedMesh requires every geometry to share one index style and the same
 * attributes. Part geometries differ (indexed boxes, unindexed wedges, missing
 * UVs), so each kind is copied into a non-indexed position/normal/uv/color mesh.
 * The copy is discarded after BatchedMesh copies the buffers.
 */
const BATCH_ATTRIBUTES = new Set(["position", "normal", "uv", "color"]);

const toBatchGeometry = (source: THREE.BufferGeometry): THREE.BufferGeometry => {
  const geometry = source.getIndex() ? source.toNonIndexed() : source.clone();
  const position = geometry.getAttribute("position");
  if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
  if (!geometry.getAttribute("uv")) {
    geometry.setAttribute(
      "uv",
      new THREE.BufferAttribute(new Float32Array(position.count * 2), 2)
    );
  }
  if (!geometry.getAttribute("color")) {
    const colors = new Float32Array(position.count * 3);
    colors.fill(1);
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }
  for (const name of Object.keys(geometry.attributes)) {
    if (!BATCH_ATTRIBUTES.has(name)) geometry.deleteAttribute(name);
  }
  geometry.setIndex(null);
  return geometry;
};

export const placePartInstance = (
  target: THREE.Object3D,
  part: {
    position: readonly [number, number, number];
    kind?: string;
    rotation?: readonly [number, number, number] | null;
    scale?: readonly [number, number, number] | null;
  },
  popScale = 1
): void => {
  const rotation: QuarterTurn = part.rotation
    ? [part.rotation[0], part.rotation[1], part.rotation[2]]
    : [0, 0, 0];
  const scale = part.scale
    ? ([part.scale[0], part.scale[1], part.scale[2]] as [number, number, number])
    : undefined;
  const solid = resolveSolid({
    position: [part.position[0], part.position[1], part.position[2]],
    kind: part.kind ?? DEFAULT_PART_KIND,
    scale,
    rotation,
  });
  const localSize: readonly [number, number, number] = solid.isLegacyPlate
    ? [1, 0.5, 1]
    : scale ?? [1, 1, 1];
  target.position.set(solid.center[0], solid.center[1], solid.center[2]);
  const [rx, ry, rz] = quarterTurnToRadians(rotation);
  target.rotation.set(rx, ry, rz, "XYZ");
  target.scale.set(
    localSize[0] * popScale,
    localSize[1] * popScale,
    localSize[2] * popScale
  );
  target.updateMatrix();
};

export const createMaterialBatch = ({
  materialId,
  groups,
  chunkCoords,
}: {
  materialId: MaterialId;
  groups: ReadonlyArray<{ kind: string; cubes: readonly MaterialBatchCube[] }>;
  chunkCoords?: ChunkCoords;
}): THREE.BatchedMesh => {
  const prepared = groups.map((group) => ({
    kind: group.kind,
    cubes: group.cubes,
    geometry: toBatchGeometry(getPartGeometry(group.kind)),
  }));
  const instanceCount = prepared.reduce((sum, group) => sum + group.cubes.length, 0);
  const vertexCount = prepared.reduce(
    (sum, group) => sum + group.geometry.getAttribute("position").count,
    0
  );
  const sampleHex = groups[0]?.cubes[0]?.color;
  const material = createPartMaterial({
    materialId,
    hex: sampleHex,
    instanced: true,
  });
  const mesh = new THREE.BatchedMesh(instanceCount, vertexCount, 0, material);
  const cubes: MaterialBatchCube[] = [];

  try {
    for (const group of prepared) {
      const geometryId = mesh.addGeometry(group.geometry);
      for (const cube of group.cubes) {
        const instanceId = mesh.addInstance(geometryId);
        placePartInstance(dummy, { ...cube, kind: group.kind });
        mesh.setMatrixAt(instanceId, dummy.matrix);
        mesh.setColorAt(
          instanceId,
          applyPartColorJitter(cube.color, cube.id, tempColor)
        );
        cubes[instanceId] = cube;
      }
    }
  } catch (error) {
    mesh.dispose();
    material.dispose();
    throw error;
  } finally {
    for (const group of prepared) group.geometry.dispose();
  }

  mesh.name = "cube";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // Match instanced chunks: cull the whole 16³ cell, not every instance.
  mesh.perObjectFrustumCulled = false;
  mesh.sortObjects = false;
  mesh.frustumCulled = Boolean(chunkCoords);
  mesh.userData = { cubes, materialId, chunkCoords, batched: true };
  if (chunkCoords) {
    const [cx, cy, cz] = chunkCoords;
    mesh.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(
        cx * CHUNK_SIZE + (CHUNK_SIZE - 1) * 0.5,
        cy * CHUNK_SIZE + (CHUNK_SIZE - 1) * 0.5,
        cz * CHUNK_SIZE + (CHUNK_SIZE - 1) * 0.5
      ),
      CHUNK_BOUNDING_RADIUS
    );
  }
  return mesh;
};
