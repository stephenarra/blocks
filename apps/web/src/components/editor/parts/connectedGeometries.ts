import * as THREE from "three";
import type { Part } from "@blocks/core";
import { resolveConnectedAppearance } from "./connectedAppearance";

import { quarterTurnToRadians } from "./geometries";

const wingSegments = new Map<string, THREE.BufferGeometry>();
const mountedGeometries = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

function wingSegment(
  index: number,
  length: number,
  reversed: boolean,
  joinFront: boolean,
  joinBack: boolean,
  horizontalRotation?: Part["rotation"]
) {
  const key = [index, length, reversed, joinFront, joinBack, horizontalRotation?.join(",")].join(":");
  const cached = wingSegments.get(key);
  if (cached) return cached;

  const left = (reversed ? length - index : index) / length;
  const right = (reversed ? length - index - 1 : index + 1) / length;
  const leading = (span: number) => joinFront ? 0.5 : 0.46 - 0.68 * span;
  const trailing = (span: number) => joinBack ? -0.5 : -0.5 + 0.08 * span;
  const shape = new THREE.Shape()
    .moveTo(-0.5, leading(left))
    .lineTo(0.5, leading(right))
    .lineTo(0.5, trailing(right))
    .lineTo(-0.5, trailing(left))
    .closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.36, bevelEnabled: false });
  geometry.translate(0, 0, -0.18);
  geometry.rotateX(-Math.PI / 2);
  if (horizontalRotation) {
    const rotation = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(...quarterTurnToRadians(horizontalRotation))
    );
    geometry.applyQuaternion(rotation.invert());
  }
  wingSegments.set(key, geometry);
  return geometry;
}

function mountedGeometry(base: THREE.BufferGeometry, bumper: boolean) {
  const cached = mountedGeometries.get(base);
  if (cached) return cached;

  const geometry = base.clone();
  const positions = geometry.getAttribute("position");
  for (let i = 0; i < positions.count; i++) {
    const y = positions.getY(i);
    const z = positions.getZ(i);
    if (bumper && y < -0.4) {
      positions.setXYZ(i, positions.getX(i) * 1.32, y - 0.13, z * 1.32);
    } else if (!bumper && z > 0.3) {
      positions.setZ(i, z + 0.12 * (z - 0.3) / 0.2);
    }
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  mountedGeometries.set(base, geometry);
  return geometry;
}

export function getConnectedGeometries(
  parts: Readonly<Record<string, Part>>,
  getBaseGeometry: (kind: string) => THREE.BufferGeometry
) {
  const geometries = new Map<string, THREE.BufferGeometry>();
  for (const [id, appearance] of resolveConnectedAppearance(parts)) {
    if (appearance.kind === "wing_panel") {
      const { index, length, reversed, joinFront, joinBack, horizontalRotation } = appearance;
      geometries.set(id, wingSegment(index, length, reversed, joinFront, joinBack, horizontalRotation));
    } else {
      const bumper = appearance.kind === "bumper_mount";
      geometries.set(id, mountedGeometry(getBaseGeometry(bumper ? "bumper" : "shield"), bumper));
    }
  }
  return geometries;
}
