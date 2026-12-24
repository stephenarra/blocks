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
  color: Float32Array | null;
  colorSize: number;
}

interface PreparedLine {
  count: number;
  position: Float32Array;
}

export interface MergeStaticGroupOptions {
  /**
   * Return false to leave a source geometry undisposed (e.g. shared geometry
   * owned by the caller). Defaults to disposing every replaced geometry.
   */
  shouldDisposeGeometry?: (geometry: THREE.BufferGeometry) => boolean;
  /**
   * When true, source mesh castShadow/receiveShadow flags are preserved by
   * grouping each material into separate flag batches (mixed casters and
   * non-casters never share a shadow pass batch). Defaults to the material-level
   * `userData` flags for backwards compatibility.
   */
  respectMeshShadowFlags?: boolean;
  /**
   * Optional fallback RGB vertex color for source meshes that do not carry a
   * color attribute (used to bake material-role tints into a shared material).
   */
  meshVertexColor?: (mesh: THREE.Mesh) => readonly [number, number, number] | null;
  /**
   * Return true to leave a mesh (and its subtree) untouched by this merge pass,
   * e.g. individually named craft meshes or groups merged separately.
   */
  shouldSkipMesh?: (mesh: THREE.Mesh) => boolean;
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
  invRootMatrix: THREE.Matrix4,
  fallbackColor: readonly [number, number, number] | null = null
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

  const colorAttr = working.getAttribute("color");
  let color: Float32Array | null = null;
  let colorSize = 0;
  if (colorAttr) {
    colorSize = colorAttr.itemSize;
    color = extractFloatAttribute(colorAttr, count, colorSize);
  } else if (fallbackColor) {
    colorSize = 3;
    color = new Float32Array(count * colorSize);
    for (let i = 0; i < count; i += 1) {
      const base = i * colorSize;
      color[base] = fallbackColor[0];
      color[base + 1] = fallbackColor[1];
      color[base + 2] = fallbackColor[2];
    }
  }

  const position = extractFloatAttribute(positionAttr, count, 3);
  working.dispose();

  return { count, position, normal, uv, color, colorSize };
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

export interface MergeStaticRootsOptions extends MergeStaticGroupOptions {
  /**
   * Leave source meshes and lines in place (and undisposed) while writing the
   * merged output into `destRoot`. Used to bake several independently
   * rebuildable roots into one cross-root batch while retaining per-root
   * templates for lifecycle rebuilds. Defaults to false.
   */
  keepSources?: boolean;
  /**
   * Reuse prepared vertex arrays for unchanged source meshes across repeated
   * cross-root bakes (keyed by mesh + resulting relative matrix). Useful when
   * a batch is re-baked on discrete lifecycle changes.
   */
  cachePrepared?: boolean;
}

interface CachedPreparedMesh {
  matrix: number[];
  fallbackColor: readonly [number, number, number] | null;
  item: PreparedMesh;
}

const preparedMeshCache = new WeakMap<THREE.Mesh, CachedPreparedMesh>();

function sameFallbackColor(
  a: readonly [number, number, number] | null,
  b: readonly [number, number, number] | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

function prepareMeshGeometryCached(
  mesh: THREE.Mesh,
  invRootMatrix: THREE.Matrix4,
  fallbackColor: readonly [number, number, number] | null
): PreparedMesh | null {
  const relative = new THREE.Matrix4().multiplyMatrices(
    invRootMatrix,
    mesh.matrixWorld
  );
  const elements = relative.elements;
  const cached = preparedMeshCache.get(mesh);
  if (
    cached &&
    sameFallbackColor(cached.fallbackColor, fallbackColor) &&
    cached.matrix.every((value, index) => value === elements[index])
  ) {
    return cached.item;
  }
  const item = prepareMeshGeometry(mesh, invRootMatrix, fallbackColor);
  if (item) {
    preparedMeshCache.set(mesh, {
      matrix: Array.from(elements),
      fallbackColor,
      item,
    });
  }
  return item;
}

function mergeStaticSources(
  destRoot: THREE.Group,
  sources: readonly THREE.Object3D[],
  options: MergeStaticRootsOptions,
  removeSources: boolean
): BatchStats {
  destRoot.updateWorldMatrix(true, true);

  const staticMeshes: THREE.Mesh[] = [];
  const staticLines: THREE.LineSegments[] = [];

  for (const source of sources) {
    if (source !== destRoot) source.updateWorldMatrix(true, true);
    const visit = (node: THREE.Object3D, inheritedDynamic: boolean): void => {
      const dynamic = inheritedDynamic || node.userData["dynamic"] === true;
      if (dynamic) return;

      if (node !== destRoot) {
        const candidate = node as THREE.Object3D & {
          isMesh?: boolean;
          isLineSegments?: boolean;
        };
        if (candidate.isMesh === true) {
          const mesh = node as THREE.Mesh;
          if (
            mesh.geometry &&
            mesh.geometry.getAttribute("position")?.count &&
            !Array.isArray(mesh.material) &&
            !options.shouldSkipMesh?.(mesh)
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
    visit(source, false);
  }

  const invRootMatrix = destRoot.matrixWorld.clone().invert();

  interface MeshBatch {
    material: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    meshes: THREE.Mesh[];
  }
  // Group by material, and when mesh shadow flags are respected, also by the
  // effective cast/receive flags. Splitting only mixed material batches keeps
  // homogeneous batches at one draw call while preventing a casting mesh from
  // pulling non-casting siblings into the shadow pass.
  const meshGroups = new Map<THREE.Material, Map<string, MeshBatch>>();
  for (const mesh of staticMeshes) {
    const material = mesh.material as THREE.Material;
    const materialCasts = material.userData["castShadow"] !== false;
    const materialReceives = material.userData["receiveShadow"] !== false;
    const castShadow = options.respectMeshShadowFlags
      ? materialCasts && mesh.castShadow
      : materialCasts;
    const receiveShadow = options.respectMeshShadowFlags
      ? materialReceives && mesh.receiveShadow
      : materialReceives;
    const flagKey = `${castShadow ? 1 : 0}:${receiveShadow ? 1 : 0}`;
    let variants = meshGroups.get(material);
    if (!variants) {
      variants = new Map();
      meshGroups.set(material, variants);
    }
    const batch = variants.get(flagKey);
    if (batch) {
      batch.meshes.push(mesh);
    } else {
      variants.set(flagKey, {
        material,
        castShadow,
        receiveShadow,
        meshes: [mesh],
      });
    }
  }

  let mergedMeshes = 0;
  for (const variants of meshGroups.values()) {
    let primary: THREE.Mesh | null = null;
    for (const batch of variants.values()) {
      const material = batch.material;
      const group = batch.meshes;
      const prepared: PreparedMesh[] = [];
      let total = 0;
      for (const mesh of group) {
        const fallbackColor = options.meshVertexColor?.(mesh) ?? null;
        const item = options.cachePrepared
          ? prepareMeshGeometryCached(mesh, invRootMatrix, fallbackColor)
          : prepareMeshGeometry(mesh, invRootMatrix, fallbackColor);
        if (!item) continue;
        prepared.push(item);
        total += item.count;
      }
      if (total === 0) continue;

      const positions = new Float32Array(total * 3);
      const normals = new Float32Array(total * 3);
      const uvs = new Float32Array(total * 2);
      let colorSize = 0;
      for (const item of prepared) {
        if (item.color && item.colorSize > colorSize) {
          colorSize = item.colorSize;
        }
      }
      const colors =
        colorSize > 0 ? new Float32Array(total * colorSize) : null;
      if (colors) colors.fill(1);
      let vertexOffset = 0;
      for (const item of prepared) {
        positions.set(item.position, vertexOffset * 3);
        normals.set(item.normal, vertexOffset * 3);
        uvs.set(item.uv, vertexOffset * 2);
        if (colors && item.color) {
          const copySize = Math.min(colorSize, item.colorSize);
          if (copySize === colorSize) {
            colors.set(item.color, vertexOffset * colorSize);
          } else {
            for (let i = 0; i < item.count; i += 1) {
              const dst = (vertexOffset + i) * colorSize;
              const src = i * item.colorSize;
              for (let c = 0; c < copySize; c += 1) {
                colors[dst + c] = item.color[src + c]!;
              }
            }
          }
        }
        vertexOffset += item.count;
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.BufferAttribute(positions, 3)
      );
      geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
      geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
      if (colors) {
        geometry.setAttribute(
          "color",
          new THREE.BufferAttribute(colors, colorSize)
        );
      }
      geometry.computeBoundingSphere();

      const merged = new THREE.Mesh(geometry, material);
      merged.name = "merged-static";
      merged.castShadow = batch.castShadow;
      merged.receiveShadow = batch.receiveShadow;
      // Extra flag variants hang off the material's primary batch instead of
      // adding another root child, so per-material batching counts stay stable
      // while every shadow-flag combination remains its own draw.
      if (primary) primary.add(merged);
      else {
        destRoot.add(merged);
        primary = merged;
      }
      mergedMeshes += 1;
    }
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
    destRoot.add(merged);
    mergedLines += 1;
  }

  if (removeSources) {
    // Remove original static leaves, then dispose their geometries unless a
    // remaining (e.g. dynamic) node still references the same geometry.
    for (const mesh of staticMeshes) mesh.parent?.remove(mesh);
    for (const line of staticLines) line.parent?.remove(line);

    const stillUsed = collectGeometryReferences(destRoot);
    const originalGeometries = new Set<THREE.BufferGeometry>();
    for (const mesh of staticMeshes) originalGeometries.add(mesh.geometry);
    for (const line of staticLines) originalGeometries.add(line.geometry);
    for (const geometry of originalGeometries) {
      if (stillUsed.has(geometry)) continue;
      if (
        options.shouldDisposeGeometry &&
        !options.shouldDisposeGeometry(geometry)
      ) {
        continue;
      }
      geometry.dispose();
    }
  }

  return {
    originalMeshes: staticMeshes.length,
    mergedMeshes,
    originalLines: staticLines.length,
    mergedLines,
  };
}

export function mergeStaticGroup(
  root: THREE.Group,
  options: MergeStaticGroupOptions = {}
): BatchStats {
  return mergeStaticSources(root, [root], options, true);
}

/**
 * Bake several independently-owned roots into `destRoot` in world space while
 * leaving the source roots intact as reusable templates. Extra flag variants
 * still nest under each material's primary batch. Callers own/dispose the
 * merged output geometry; source geometry is never disposed here.
 */
export function mergeStaticRoots(
  destRoot: THREE.Group,
  sources: readonly THREE.Object3D[],
  options: MergeStaticRootsOptions = {}
): BatchStats {
  const { keepSources = false, ...groupOptions } = options;
  return mergeStaticSources(destRoot, sources, groupOptions, !keepSources);
}
