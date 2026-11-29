import * as THREE from "three";
import { DEFAULT_PART_KIND, type QuarterTurn } from "@blocks/core";

export type GeometryFactory = () => THREE.BufferGeometry;

const HALF_PI = Math.PI / 2;

const createCubeGeometry = (): THREE.BufferGeometry =>
  new THREE.BoxGeometry(1, 1, 1);

const createWedgeGeometry = (): THREE.BufferGeometry => {
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, -0.5);
  shape.lineTo(0.5, -0.5);
  shape.lineTo(-0.5, 0.5);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1,
    bevelEnabled: false,
    steps: 1,
  });
  geo.translate(0, 0, -0.5);
  geo.computeVertexNormals();
  return geo;
};

const createCornerWedgeGeometry = (): THREE.BufferGeometry => {
  // Right-angle corner ramp fitting flush in [-0.5, 0.5]^3
  const p0: [number, number, number] = [-0.5, -0.5, -0.5]; // back-left bottom
  const p1: [number, number, number] = [0.5, -0.5, -0.5]; // back-right bottom
  const p2: [number, number, number] = [-0.5, -0.5, 0.5]; // front-left bottom
  const p3: [number, number, number] = [-0.5, 0.5, -0.5]; // back-left top

  // 4 outward-facing triangles (counter-clockwise when viewed from outside)
  const positions = new Float32Array([
    // Bottom face (-Y)
    ...p0, ...p1, ...p2,
    // Back face (-Z)
    ...p0, ...p3, ...p1,
    // Left face (-X)
    ...p0, ...p2, ...p3,
    // Sloped hypotenuse face (+X/+Y/+Z)
    ...p1, ...p3, ...p2,
  ]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
};

const createCylinderGeometry = (): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(0.5, 0.5, 1, 20);

const createArchGeometry = (): THREE.BufferGeometry => {
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, -0.5);
  shape.lineTo(-0.32, -0.5);
  shape.absarc(0, -0.5, 0.32, Math.PI, 0, true);
  shape.lineTo(0.5, -0.5);
  shape.lineTo(0.5, 0.5);
  shape.lineTo(-0.5, 0.5);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1,
    bevelEnabled: false,
    curveSegments: 16,
    steps: 1,
  });
  geo.translate(0, 0, -0.5);
  geo.computeVertexNormals();
  return geo;
};

const createDomeGeometry = (): THREE.BufferGeometry => {
  // Watertight hemisphere resting flush at y = -0.5, rising to y = 0.5
  const points: THREE.Vector2[] = [new THREE.Vector2(0, -0.5)];
  const segments = 12;
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * (Math.PI / 2);
    const r = Math.cos(theta) * 0.5;
    const y = -0.5 + Math.sin(theta) * 1.0;
    points.push(new THREE.Vector2(r, y));
  }
  const geo = new THREE.LatheGeometry(points, 20);
  geo.computeVertexNormals();
  return geo;
};

const createPlateGeometry = (): THREE.BufferGeometry => {
  const geo = new THREE.BoxGeometry(1, 0.5, 1);
  geo.translate(0, -0.25, 0);
  return geo;
};

const createStairsGeometry = (): THREE.BufferGeometry => {
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, -0.5);
  shape.lineTo(0.5, -0.5);
  shape.lineTo(0.5, 0);
  shape.lineTo(0, 0);
  shape.lineTo(0, 0.5);
  shape.lineTo(-0.5, 0.5);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1,
    bevelEnabled: false,
    steps: 1,
  });
  geo.translate(0, 0, -0.5);
  geo.computeVertexNormals();
  return geo;
};

const geometryFactories = new Map<string, GeometryFactory>([
  ["cube", createCubeGeometry],
  ["wedge", createWedgeGeometry],
  ["corner_wedge", createCornerWedgeGeometry],
  ["cylinder", createCylinderGeometry],
  ["arch", createArchGeometry],
  ["dome", createDomeGeometry],
  ["plate", createPlateGeometry],
  ["stairs", createStairsGeometry],
]);

const geometryCache = new Map<string, THREE.BufferGeometry>();

/**
 * Registers a custom geometry factory for a Part kind.
 */
export const registerPartGeometry = (
  kind: string,
  factory: GeometryFactory
) => {
  geometryFactories.set(kind, factory);
  const existing = geometryCache.get(kind);
  if (existing) {
    existing.dispose();
    geometryCache.delete(kind);
  }
};

/**
 * Returns a shared, cached BufferGeometry for the given Part kind.
 */
export const getPartGeometry = (kind?: string): THREE.BufferGeometry => {
  const key = kind && geometryFactories.has(kind) ? kind : DEFAULT_PART_KIND;
  let geo = geometryCache.get(key);
  if (!geo) {
    const factory = geometryFactories.get(key) ?? createCubeGeometry;
    geo = factory();
    geometryCache.set(key, geo);
  }
  return geo;
};

export const quarterTurnToRadians = (
  rotation?: readonly [number, number, number] | QuarterTurn | null
): [number, number, number] => {
  if (!rotation) return [0, 0, 0];
  return [
    rotation[0] * HALF_PI,
    rotation[1] * HALF_PI,
    rotation[2] * HALF_PI,
  ];
};
