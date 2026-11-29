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

// ── Functional Ship Part Geometries (Forward = -Z, Aft = +Z) ──────────────────

const createCockpitGeometry = (): THREE.BufferGeometry => {
  // Sleek tapered nose fuselage pointing toward -Z
  const shape = new THREE.Shape();
  shape.moveTo(-0.46, -0.46);
  shape.lineTo(0.46, -0.46);
  shape.lineTo(0.46, 0.08);
  shape.lineTo(0.24, 0.46);
  shape.lineTo(-0.24, 0.46);
  shape.lineTo(-0.46, 0.08);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.78,
    bevelEnabled: true,
    bevelThickness: 0.11,
    bevelSize: 0.08,
    bevelSegments: 2,
    steps: 1,
  });
  geo.translate(0, 0, -0.39);
  geo.computeVertexNormals();
  return geo;
};

const createHullGeometry = (): THREE.BufferGeometry => {
  // Chamfered sci-fi armor block
  const c = 0.36;
  const s = 0.48;
  const shape = new THREE.Shape();
  shape.moveTo(-c, -s);
  shape.lineTo(c, -s);
  shape.lineTo(s, -c);
  shape.lineTo(s, c);
  shape.lineTo(c, s);
  shape.lineTo(-c, s);
  shape.lineTo(-s, c);
  shape.lineTo(-s, -c);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.84,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.04,
    bevelSegments: 1,
    steps: 1,
  });
  geo.translate(0, 0, -0.42);
  geo.computeVertexNormals();
  return geo;
};

const createWingGeometry = (): THREE.BufferGeometry => {
  // Swept-back delta fin: root on -X, sweeps back toward +Z, tip at +X
  // Built in XY (where Y maps to -Z after rotateX(-PI/2))
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, 0.42); // front-inner root (-X, -Z)
  shape.lineTo(0.48, -0.22); // swept wingtip (+X, slightly aft)
  shape.lineTo(0.48, -0.48); // trailing tip (+X, +Z)
  shape.lineTo(-0.5, -0.48); // trailing root (-X, +Z)
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.3,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.04,
    bevelSegments: 1,
    steps: 1,
  });
  geo.translate(0, 0, -0.15);
  geo.rotateX(-HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

const createThrusterGeometry = (): THREE.BufferGeometry => {
  // Rocket bell nozzle: collar at -Z (-0.5), flared exhaust bell at +Z (+0.5)
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.5),
    new THREE.Vector2(0.36, -0.5),
    new THREE.Vector2(0.36, -0.25),
    new THREE.Vector2(0.24, -0.1),
    new THREE.Vector2(0.34, 0.15),
    new THREE.Vector2(0.46, 0.48),
    new THREE.Vector2(0.34, 0.48),
    new THREE.Vector2(0.2, 0.12),
    new THREE.Vector2(0.01, 0.12),
  ];
  const geo = new THREE.LatheGeometry(points, 18);
  // Lathe is along +Y; rotate +90° around X so +Y -> +Z (exhaust aft)
  geo.rotateX(HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

const createGyroGeometry = (): THREE.BufferGeometry => {
  const geo = new THREE.CylinderGeometry(0.44, 0.44, 0.72, 8);
  geo.computeVertexNormals();
  return geo;
};

const createBlasterGeometry = (): THREE.BufferGeometry => {
  // Forward-pointing laser cannon: breech at +Z (+0.5), muzzle tip at -Z (-0.5)
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.5),
    new THREE.Vector2(0.11, -0.5),
    new THREE.Vector2(0.14, -0.15),
    new THREE.Vector2(0.24, -0.05),
    new THREE.Vector2(0.28, 0.18),
    new THREE.Vector2(0.36, 0.25),
    new THREE.Vector2(0.36, 0.5),
    new THREE.Vector2(0.01, 0.5),
  ];
  const geo = new THREE.LatheGeometry(points, 14);
  // +Y -> +Z, -Y -> -Z (muzzle points forward along -Z)
  geo.rotateX(HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

const createShieldGeometry = (): THREE.BufferGeometry => {
  // Curved forward deflector chevron bowing toward -Z
  const shape = new THREE.Shape();
  shape.moveTo(-0.48, -0.46);
  shape.lineTo(0.48, -0.46);
  shape.lineTo(0.48, -0.1);
  shape.lineTo(0.22, 0.46);
  shape.lineTo(-0.22, 0.46);
  shape.lineTo(-0.48, -0.1);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.68,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.05,
    bevelSegments: 2,
    steps: 1,
  });
  geo.translate(0, 0, -0.34);
  geo.rotateX(-HALF_PI);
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
  ["cockpit", createCockpitGeometry],
  ["hull", createHullGeometry],
  ["wing", createWingGeometry],
  ["thruster", createThrusterGeometry],
  ["gyro", createGyroGeometry],
  ["blaster", createBlasterGeometry],
  ["shield", createShieldGeometry],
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
