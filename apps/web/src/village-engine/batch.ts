/**
 * Bake-on-build static geometry batching.
 *
 * `mergeStaticGroup(root)` collapses all static `THREE.Mesh` descendants into one
 * merged mesh per shared material and all static `THREE.LineSegments` into one
 * merged line object per line material, in `root`-local space. Nodes marked
 * `userData.dynamic === true` (or descendants of such nodes) are left intact so
 * smoke, sails, and glow animations keep their own transforms.
 *
 * Pure Three.js — no addon or external dependencies.
 */

import * as THREE from "three";

export interface BatchStats {
  originalMeshes: number;
  mergedMeshes: number;
  originalLines: number;
  mergedLines: number;
}

interface FloatAttributeLike {
  getX(index: number): number;
  getY(index: number): number;
  getZ(index: number): number;
  getW(index: number): number;
}

interface PreparedMesh {
  count: number;
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
}

interface PreparedLine {
  count: number;
  position: Float32Array;
}

function extractFloatAttribute(
  attr: FloatAttributeLike,
  count: number,
  itemSize: number
): Float32Array {
  const out = new Float32Array(count * itemSize);
  for (let i = 0; i < count; i += 1) {
    const base = i * itemSize;
    out[base] = attr.getX(i);
    if (itemSize > 1) out[base + 1] = attr.getY(i);
    if (itemSize > 2) out[base + 2] = attr.getZ(i);
    if (itemSize > 3) out[base + 3] = attr.getW(i);
  }
  return out;
}

function localMatrixFor(
  object: THREE.Object3D,
  invRootMatrix: THREE.Matrix4
): THREE.Matrix4 {
  return new THREE.Matrix4().multiplyMatrices(
    invRootMatrix,
    object.matrixWorld
  );
}

function prepareMeshGeometry(
  mesh: THREE.Mesh,
  invRootMatrix: THREE.Matrix4
): PreparedMesh | null {
  const source = mesh.geometry;
  const working = source.index ? source.toNonIndexed() : source.clone();
  working.applyMatrix4(localMatrixFor(mesh, invRootMatrix));

  if (!working.getAttribute("normal")) {
    working.computeVertexNormals();
  }

  const positionAttr = working.getAttribute("position");
  if (!positionAttr) {
    working.dispose();
    return null;
  }
  const count = positionAttr.count;
  if (count === 0) {
    working.dispose();
    return null;
  }

  const normalAttr = working.getAttribute("normal");
  let normal: Float32Array;
  if (normalAttr) {
    normal = extractFloatAttribute(normalAttr, count, 3);
  } else {
    // Degenerate geometry with no faces: fall back to an upward normal.
    normal = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      normal[i * 3 + 1] = 1;
    }
  }

  const uvAttr = working.getAttribute("uv");
  const uv = uvAttr
    ? extractFloatAttribute(uvAttr, count, 2)
    : new Float32Array(count * 2);

  const position = extractFloatAttribute(positionAttr, count, 3);
  working.dispose();

  return { count, position, normal, uv };
}

function prepareLineGeometry(
  line: THREE.LineSegments,
  invRootMatrix: THREE.Matrix4
): PreparedLine | null {
  const source = line.geometry;
  const working = source.index ? source.toNonIndexed() : source.clone();
  working.applyMatrix4(localMatrixFor(line, invRootMatrix));

  const positionAttr = working.getAttribute("position");
  if (!positionAttr) {
    working.dispose();
    return null;
  }
  const count = positionAttr.count;
  if (count === 0) {
    working.dispose();
    return null;
  }

  const position = extractFloatAttribute(positionAttr, count, 3);
  working.dispose();
  return { count, position };
}

function collectGeometryReferences(root: THREE.Group): Set<THREE.BufferGeometry> {
  const used = new Set<THREE.BufferGeometry>();
  root.traverse((node) => {
    const candidate = node as THREE.Object3D & {
      geometry?: THREE.BufferGeometry;
    };
    if (candidate.geometry) used.add(candidate.geometry);
  });
  return used;
}

export function mergeStaticGroup(root: THREE.Group): BatchStats {
  root.updateMatrixWorld(true);

  const staticMeshes: THREE.Mesh[] = [];
  const staticLines: THREE.LineSegments[] = [];

  const visit = (node: THREE.Object3D, inheritedDynamic: boolean): void => {
    const dynamic = inheritedDynamic || node.userData["dynamic"] === true;
    if (dynamic) return;

    if (node !== root) {
      const candidate = node as THREE.Object3D & {
        isMesh?: boolean;
        isLineSegments?: boolean;
      };
      if (candidate.isMesh === true) {
        const mesh = node as THREE.Mesh;
        if (
          mesh.geometry &&
          mesh.geometry.getAttribute("position")?.count &&
          !Array.isArray(mesh.material)
        ) {
          staticMeshes.push(mesh);
        }
      } else if (candidate.isLineSegments === true) {
        const line = node as THREE.LineSegments;
        if (
          line.geometry &&
          line.geometry.getAttribute("position")?.count &&
          !Array.isArray(line.material)
        ) {
          staticLines.push(line);
        }
      }
    }

    for (const child of node.children) visit(child, false);
  };

  visit(root, false);

  const invRootMatrix = root.matrixWorld.clone().invert();

  const meshGroups = new Map<THREE.Material, THREE.Mesh[]>();
  for (const mesh of staticMeshes) {
    const material = mesh.material as THREE.Material;
    const group = meshGroups.get(material);
    if (group) group.push(mesh);
    else meshGroups.set(material, [mesh]);
  }

  let mergedMeshes = 0;
  for (const [material, group] of meshGroups) {
    const prepared: PreparedMesh[] = [];
    let total = 0;
    for (const mesh of group) {
      const item = prepareMeshGeometry(mesh, invRootMatrix);
      if (!item) continue;
      prepared.push(item);
      total += item.count;
    }
    if (total === 0) continue;

    const positions = new Float32Array(total * 3);
    const normals = new Float32Array(total * 3);
    const uvs = new Float32Array(total * 2);
    let vertexOffset = 0;
    for (const item of prepared) {
      positions.set(item.position, vertexOffset * 3);
      normals.set(item.normal, vertexOffset * 3);
      uvs.set(item.uv, vertexOffset * 2);
      vertexOffset += item.count;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(positions, 3)
    );
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geometry.computeBoundingSphere();

    const merged = new THREE.Mesh(geometry, material);
    merged.name = "merged-static";
    merged.castShadow = material.userData["castShadow"] !== false;
    merged.receiveShadow = material.userData["receiveShadow"] !== false;
    root.add(merged);
    mergedMeshes += 1;
  }

  const lineGroups = new Map<THREE.Material, THREE.LineSegments[]>();
  for (const line of staticLines) {
    const material = line.material as THREE.Material;
    const group = lineGroups.get(material);
    if (group) group.push(line);
    else lineGroups.set(material, [line]);
  }

  let mergedLines = 0;
  for (const [material, group] of lineGroups) {
    const prepared: PreparedLine[] = [];
    let total = 0;
    for (const line of group) {
      const item = prepareLineGeometry(line, invRootMatrix);
      if (!item) continue;
      prepared.push(item);
      total += item.count;
    }
    if (total === 0) continue;

    const positions = new Float32Array(total * 3);
    let vertexOffset = 0;
    for (const item of prepared) {
      positions.set(item.position, vertexOffset * 3);
      vertexOffset += item.count;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(positions, 3)
    );
    geometry.computeBoundingSphere();

    const merged = new THREE.LineSegments(geometry, material);
    merged.name = "merged-ink";
    root.add(merged);
    mergedLines += 1;
  }

  // Remove original static leaves, then dispose their geometries unless a
  // remaining (e.g. dynamic) node still references the same geometry.
  for (const mesh of staticMeshes) mesh.parent?.remove(mesh);
  for (const line of staticLines) line.parent?.remove(line);

  const stillUsed = collectGeometryReferences(root);
  const originalGeometries = new Set<THREE.BufferGeometry>();
  for (const mesh of staticMeshes) originalGeometries.add(mesh.geometry);
  for (const line of staticLines) originalGeometries.add(line.geometry);
  for (const geometry of originalGeometries) {
    if (!stillUsed.has(geometry)) geometry.dispose();
  }

  return {
    originalMeshes: staticMeshes.length,
    mergedMeshes,
    originalLines: staticLines.length,
    mergedLines,
  };
}
