import * as THREE from "three";
import {
  CHUNK_SIZE,
  getMaterialDefinition,
  type ChunkCoords,
  type MaterialId,
} from "@blocks/core";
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
 * UVs), so each kind is copied into a non-indexed position/normal/uv mesh.
 * The copy is discarded after BatchedMesh copies the buffers.
 */
const toBatchGeometry = (source: THREE.BufferGeometry): THREE.BufferGeometry => {
  const geometry = source.getIndex() ? source.toNonIndexed() : source.clone();
  if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
  if (!geometry.getAttribute("uv")) {
    const count = geometry.getAttribute("position").count;
    geometry.setAttribute(
      "uv",
      new THREE.BufferAttribute(new Float32Array(count * 2), 2)
    );
  }
  for (const name of Object.keys(geometry.attributes)) {
    if (name !== "position" && name !== "normal" && name !== "uv") {
      geometry.deleteAttribute(name);
    }
  }
  geometry.setIndex(null);
  return geometry;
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
  const mat = getMaterialDefinition(materialId);
  const material = new THREE.MeshStandardMaterial({
    roughness: mat.roughness,
    metalness: mat.metalness,
    transparent: mat.transparent,
    opacity: mat.opacity,
    emissive: mat.emissiveIntensity > 0 ? "#ffffff" : "#000000",
    emissiveIntensity: mat.emissiveIntensity,
  });
  const mesh = new THREE.BatchedMesh(instanceCount, vertexCount, 0, material);
  const cubes: MaterialBatchCube[] = [];

  try {
    for (const group of prepared) {
      const geometryId = mesh.addGeometry(group.geometry);
      for (const cube of group.cubes) {
        const instanceId = mesh.addInstance(geometryId);
        dummy.position.set(cube.position[0], cube.position[1], cube.position[2]);
        const [rx, ry, rz] = quarterTurnToRadians(cube.rotation);
        dummy.rotation.set(rx, ry, rz, "XYZ");
        const [sx, sy, sz] = cube.scale ?? [1, 1, 1];
        dummy.scale.set(sx, sy, sz);
        dummy.updateMatrix();
        mesh.setMatrixAt(instanceId, dummy.matrix);
        mesh.setColorAt(instanceId, tempColor.set(cube.color));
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
