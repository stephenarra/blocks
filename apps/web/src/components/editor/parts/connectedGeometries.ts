import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Part, Position } from "@blocks/core";
import { resolveConnectedAppearance } from "./connectedAppearance";

import { quarterTurnToRadians } from "./geometries";

const wingSegments = new Map<string, THREE.BufferGeometry>();
const armorPlates = new Map<string, THREE.BufferGeometry>();
const derivedGeometries = new WeakMap<
  THREE.BufferGeometry,
  Map<string, THREE.BufferGeometry>
>();

function getDerivedCache(base: THREE.BufferGeometry) {
  let cache = derivedGeometries.get(base);
  if (!cache) {
    cache = new Map();
    derivedGeometries.set(base, cache);
  }
  return cache;
}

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

function armorPlate(t0: number, t1: number) {
  const key = `${t0.toFixed(4)}:${t1.toFixed(4)}`;
  const cached = armorPlates.get(key);
  if (cached) return cached;

  const lip = (t: number) => 0.5 - t * 0.92;
  const shape = new THREE.Shape()
    .moveTo(-0.5, -0.5)
    .lineTo(0.5, -0.5)
    .lineTo(0.5, lip(t1))
    .lineTo(-0.5, lip(t0))
    .closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
  geometry.translate(0, 0, -0.5);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  armorPlates.set(key, geometry);
  return geometry;
}

function wheelHub(base: THREE.BufferGeometry, toward: Position) {
  const cache = getDerivedCache(base);
  const key = `wheel_hub:${toward.join(",")}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const length = Math.hypot(...toward);
  const reach = Math.max(0.45, length - 0.2);
  const axle = new THREE.CylinderGeometry(0.11, 0.13, reach, 8);
  const dir = new THREE.Vector3(...toward).multiplyScalar(1 / length);
  axle.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
  );
  axle.translate(...dir.multiplyScalar(reach / 2).toArray());
  if (base.hasAttribute("color")) {
    const colors = new Float32Array(axle.getAttribute("position").count * 3);
    const color = new THREE.Color(0x8d879c);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    axle.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }
  const copy = base.clone();
  const geometry = mergeGeometries([copy, axle]) ?? base;
  copy.dispose();
  axle.dispose();
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  cache.set(key, geometry);
  return geometry;
}

function mountedGeometry(
  base: THREE.BufferGeometry,
  bumper: boolean,
  mounted: boolean,
  joinLeft: boolean,
  joinRight: boolean
) {
  const cache = getDerivedCache(base);
  const key = `mounted:${bumper}:${mounted}:${joinLeft}:${joinRight}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const geometry = base.clone();
  const positions = geometry.getAttribute("position");
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    let nextX = x;
    let nextY = y;
    let nextZ = z;
    if (bumper && y < -0.4) {
      nextX = x * 1.32;
      nextY = y - 0.13;
      nextZ = z * 1.32;
    } else if (!bumper && mounted && z > 0.3) {
      nextZ = z + 0.12 * (z - 0.3) / 0.2;
    }
    if (!bumper && joinRight && x > 0.35) nextX = 0.5;
    if (!bumper && joinLeft && x < -0.35) nextX = -0.5;
    positions.setXYZ(i, nextX, nextY, nextZ);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  cache.set(key, geometry);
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
    } else if (appearance.kind === "armor_plate") {
      geometries.set(id, armorPlate(appearance.t0, appearance.t1));
    } else if (appearance.kind === "wheel_hub") {
      geometries.set(id, wheelHub(getBaseGeometry("wheel"), appearance.toward));
    } else if (appearance.kind === "bumper_mount") {
      geometries.set(id, mountedGeometry(getBaseGeometry("bumper"), true, true, false, false));
    } else {
      geometries.set(id, mountedGeometry(
        getBaseGeometry("shield"),
        false,
        appearance.mounted,
        appearance.joinLeft,
        appearance.joinRight
      ));
    }
  }
  return geometries;
}
