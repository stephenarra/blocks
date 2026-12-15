import * as T from "three";

export interface StaticPlacement {
  geometry: T.BufferGeometry;
  matrix: T.Matrix4;
}

/**
 * Bake many placements of vertex-colored Paint geometries into one static
 * BufferGeometry so the whole batch renders in one draw call. All source
 * geometries are expected to be non-indexed with position, normal & color.
 */
export function mergeStaticPlacements(
  placements: readonly StaticPlacement[]
): T.BufferGeometry | null {
  if (placements.length === 0) return null;

  let total = 0;
  const converted = new Map<T.BufferGeometry, T.BufferGeometry>();
  const sources: T.BufferGeometry[] = [];

  for (const placement of placements) {
    let source = placement.geometry;
    if (source.index) {
      let flattened = converted.get(source);
      if (!flattened) {
        flattened = source.toNonIndexed();
        converted.set(source, flattened);
      }
      source = flattened;
    }
    sources.push(source);
    total += source.getAttribute("position").count;
  }

  const positions = new Float32Array(total * 3);
  const normals = new Float32Array(total * 3);
  const colors = new Float32Array(total * 3);

  const vertex = new T.Vector3();
  const normal = new T.Vector3();
  const normalMatrix = new T.Matrix3();
  let offset = 0;

  for (let p = 0; p < placements.length; p++) {
    const source = sources[p]!;
    const matrix = placements[p]!.matrix;
    const pos = source.getAttribute("position");
    const norm = source.getAttribute("normal");
    const color = source.getAttribute("color");
    const count = pos.count;
    normalMatrix.getNormalMatrix(matrix);

    for (let i = 0; i < count; i++, offset += 3) {
      vertex.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      positions[offset] = vertex.x;
      positions[offset + 1] = vertex.y;
      positions[offset + 2] = vertex.z;

      if (norm) {
        normal.fromBufferAttribute(norm, i).applyMatrix3(normalMatrix).normalize();
        normals[offset] = normal.x;
        normals[offset + 1] = normal.y;
        normals[offset + 2] = normal.z;
      } else {
        normals[offset + 1] = 1;
      }

      if (color) {
        colors[offset] = color.getX(i);
        colors[offset + 1] = color.getY(i);
        colors[offset + 2] = color.getZ(i);
      } else {
        colors[offset] = colors[offset + 1] = colors[offset + 2] = 1;
      }
    }
  }

  for (const geometry of converted.values()) geometry.dispose();

  const merged = new T.BufferGeometry();
  merged.setAttribute("position", new T.BufferAttribute(positions, 3));
  merged.setAttribute("normal", new T.BufferAttribute(normals, 3));
  merged.setAttribute("color", new T.BufferAttribute(colors, 3));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}
