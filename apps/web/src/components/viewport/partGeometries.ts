import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { LitePartKind } from "@blocks/core";
import { getPartGeometry as getEditorPartGeometry } from "@/components/editor/parts/geometries";

const HALF_PI = Math.PI / 2;
type Profile = readonly (readonly [number, number])[];

function tint(
  geometry: THREE.BufferGeometry,
  colorAt: (x: number, y: number, z: number) => THREE.ColorRepresentation
) {
  const positions = geometry.getAttribute("position");
  const colors = new Float32Array(positions.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < positions.count; i++) {
    color.set(colorAt(positions.getX(i), positions.getY(i), positions.getZ(i)));
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function molded(profile: Profile, depth: number, bevel: number) {
  const shape = new THREE.Shape(profile.map(([x, y]) => new THREE.Vector2(x, y)));
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    steps: 1,
  });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
}

function turned(profile: Profile) {
  return new THREE.LatheGeometry(
    profile.map(([radius, axis]) => new THREE.Vector2(radius, axis)),
    16
  );
}

const factories: Record<LitePartKind, () => THREE.BufferGeometry> = {
  cockpit: () => {
    const shell = tint(
      molded([[-0.44, -0.43], [0.44, -0.43], [0.44, -0.17],
        [0.3, 0.06], [-0.3, 0.06], [-0.44, -0.17]], 0.88, 0.05),
      () => 0xffffff
    );
    const canopy = tint(
      molded([[-0.39, -0.22], [0.38, -0.22], [0.22, 0.39],
        [-0.14, 0.39], [-0.39, 0.09]], 0.55, 0.05).rotateY(HALF_PI),
      (_, y, z) => y > 0.3 ? 0x8bb9d4 : z < 0 ? 0x5387ae : 0x668da6
    );
    const geometry = mergeGeometries([shell, canopy]);
    shell.dispose();
    canopy.dispose();
    return geometry;
  },
  cube: () => tint(
    molded([[-0.45, -0.45], [0.45, -0.45], [0.45, 0.45], [-0.45, 0.45]], 0.9, 0.04),
    (_, y, z) => y < -0.46 ? 0xb6afc3 : Math.abs(z) > 0.46 ? 0xf5edf9 : 0xffffff
  ),
  wedge: () => tint(
    molded([[-0.45, -0.45], [0.44, -0.45], [0.44, -0.28],
      [-0.28, 0.44], [-0.45, 0.44]], 0.88, 0.045),
    (x, y) => x + y > -0.04 ? 0xffffff : 0xc0bcc5
  ),
  wheel: () => {
    const geometry = turned([
      [0, -0.23], [0.25, -0.23], [0.39, -0.29], [0.48, -0.18],
      [0.48, 0.18], [0.39, 0.29], [0.25, 0.23], [0, 0.23],
    ]).rotateZ(-HALF_PI);
    return tint(geometry, (x, y, z) => {
      const radius = Math.hypot(y, z);
      if (radius <= 0.26) return 0xc9c4d4;
      if (radius < 0.4) return 0x716b83;
      return 0x292637;
    });
  },
  wing: () => tint(
    molded([[-0.48, 0.39], [-0.31, 0.43], [0.46, -0.17],
      [0.46, -0.4], [0.35, -0.45], [-0.48, -0.45]], 0.22, 0.04).rotateX(-HALF_PI),
    (x, y) => x > 0.35 ? 0xa9abcd : y > 0 ? 0xffffff : 0xc2c6d5
  ),
  pontoon: () => {
    const geometry = turned([
      [0, -0.56], [0.22, -0.51], [0.35, -0.29], [0.37, -0.12],
      [0.37, 0.22], [0.27, 0.47], [0, 0.56],
    ]).rotateX(HALF_PI);
    return tint(geometry, (_, y) => y < -0.1 ? 0xc19676 : 0xffffff);
  },
  thruster: () => {
    const geometry = turned([
      [0, -0.49], [0.35, -0.49], [0.36, -0.32], [0.29, -0.2],
      [0.31, 0.08], [0.44, 0.35], [0.44, 0.49], [0.3, 0.49],
      [0.22, 0.27], [0, 0.16],
    ]).rotateX(HALF_PI);
    return tint(geometry, (x, y, z) => {
      if (z > 0.15 && Math.hypot(x, y) < 0.33) return 0x443246;
      return z > 0.3 ? 0xad8d9f : 0xffffff;
    });
  },
  bumper: () => tint(turned([
    [0, -0.47], [0.28, -0.47], [0.26, -0.22], [0.45, -0.13],
    [0.49, 0.02], [0.47, 0.29], [0.36, 0.46], [0, 0.49],
  ]), (_, y) => y < -0.17 ? 0xa27c97 : y > 0.25 ? 0xffffff : 0xddafc9),
};

const cache = new Map<LitePartKind, THREE.BufferGeometry>();

export function getPartGeometry(kind: string) {
  if (!Object.hasOwn(factories, kind)) return getEditorPartGeometry(kind);

  const partKind = kind as LitePartKind;
  let geometry = cache.get(partKind);
  if (!geometry) {
    geometry = factories[partKind]();
    cache.set(partKind, geometry);
  }
  return geometry;
}

export const getLitePartGeometry = getPartGeometry;
