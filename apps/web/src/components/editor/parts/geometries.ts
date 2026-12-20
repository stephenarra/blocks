import * as THREE from "three";
import { DEFAULT_PART_KIND, type QuarterTurn } from "@blocks/core";

export type GeometryFactory = () => THREE.BufferGeometry;

const HALF_PI = Math.PI / 2;

/** Outer silhouette of a unit part. Slightly under 1 so neighbors don't z-fight. */
const BEVEL = 0.035;
const OUTER = 0.98;
const INNER = OUTER - BEVEL * 2;
const HALF_INNER = INNER / 2;

const extrudeBeveled = (
  shape: THREE.Shape,
  depth: number,
  curveSegments: number
): THREE.BufferGeometry => {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: BEVEL,
    bevelSize: BEVEL,
    bevelSegments: 1,
    steps: 1,
    curveSegments,
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
};

const fitSilhouette = (geo: THREE.BufferGeometry, half = OUTER / 2) => {
  geo.computeBoundingBox();
  const box = geo.boundingBox;
  if (!box) return;
  const maxAbs = Math.max(
    Math.abs(box.min.x),
    Math.abs(box.max.x),
    Math.abs(box.min.y),
    Math.abs(box.max.y),
    Math.abs(box.min.z),
    Math.abs(box.max.z)
  );
  if (maxAbs > half + 1e-4) {
    geo.scale(half / maxAbs, half / maxAbs, half / maxAbs);
  }
};

/** Flat faces stay 1. Bevel and crevice normals (about 0.7–0.9) fall in 0.86–0.92. */
const applyBevelVertexColors = (geo: THREE.BufferGeometry) => {
  const normal = geo.getAttribute("normal");
  const position = geo.getAttribute("position");
  if (!normal || !position) return;
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const axis = Math.max(
      Math.abs(normal.getX(i)),
      Math.abs(normal.getY(i)),
      Math.abs(normal.getZ(i))
    );
    const shade =
      axis >= 0.96 ? 1 : 0.86 + Math.min(1, Math.max(0, (axis - 0.65) / 0.31)) * 0.06;
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
};

const finishBeveled = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
  fitSilhouette(geo);
  geo.computeVertexNormals();
  applyBevelVertexColors(geo);
  const position = geo.getAttribute("position");
  const uv = geo.getAttribute("uv");
  if (position && (!uv || uv.count !== position.count)) {
    geo.computeBoundingBox();
    const box = geo.boundingBox;
    const uvs = new Float32Array(position.count * 2);
    const sizeX = Math.max((box?.max.x ?? 1) - (box?.min.x ?? 0), 1e-6);
    const sizeY = Math.max((box?.max.y ?? 1) - (box?.min.y ?? 0), 1e-6);
    const minX = box?.min.x ?? 0;
    const minY = box?.min.y ?? 0;
    for (let i = 0; i < position.count; i++) {
      uvs[i * 2] = (position.getX(i) - minX) / sizeX;
      uvs[i * 2 + 1] = (position.getY(i) - minY) / sizeY;
    }
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  }
  return geo;
};

const createBeveledUnitBox = (): THREE.BufferGeometry => {
  const shape = new THREE.Shape();
  shape.moveTo(-HALF_INNER, -HALF_INNER);
  shape.lineTo(HALF_INNER, -HALF_INNER);
  shape.lineTo(HALF_INNER, HALF_INNER);
  shape.lineTo(-HALF_INNER, HALF_INNER);
  shape.closePath();
  return finishBeveled(extrudeBeveled(shape, INNER, 1));
};

const createCubeGeometry = (): THREE.BufferGeometry => createBeveledUnitBox();

const createSphereGeometry = (): THREE.BufferGeometry =>
  new THREE.SphereGeometry(0.5, 24, 18);

const createCapsuleGeometry = (): THREE.BufferGeometry =>
  new THREE.CapsuleGeometry(0.32, 0.36, 8, 16);

const createChuteGeometry = (): THREE.BufferGeometry => {
  // U-shaped marble track channel running along X (walls on -Z and +Z, low floor at -Y)
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, -0.5);
  shape.lineTo(0.5, -0.5);
  shape.lineTo(0.5, 0.12);
  shape.lineTo(0.34, 0.12);
  shape.lineTo(0.34, -0.26);
  shape.lineTo(-0.34, -0.26);
  shape.lineTo(-0.34, 0.12);
  shape.lineTo(-0.5, 0.12);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1,
    bevelEnabled: false,
    steps: 1,
  });
  geo.translate(0, 0, -0.5);
  // Extrude depth is along Z; rotate 90° around Y so the channel runs along X
  geo.rotateY(HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

const createBumperGeometry = (): THREE.BufferGeometry => {
  // Flared pinball bumper cap with narrow base & cushioned ring
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.5),
    new THREE.Vector2(0.28, -0.5),
    new THREE.Vector2(0.24, -0.15),
    new THREE.Vector2(0.48, -0.05),
    new THREE.Vector2(0.5, 0.18),
    new THREE.Vector2(0.42, 0.42),
    new THREE.Vector2(0.22, 0.5),
    new THREE.Vector2(0.01, 0.5),
  ];
  const geo = new THREE.LatheGeometry(points, 20);
  geo.computeVertexNormals();
  return geo;
};

const createPatrolBotGeometry = (): THREE.BufferGeometry => {
  // Friendly droid / autonomous rover silhouette: rounded base + dome head + visor crest
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.5),
    new THREE.Vector2(0.36, -0.5),
    new THREE.Vector2(0.44, -0.32),
    new THREE.Vector2(0.38, -0.05),
    new THREE.Vector2(0.26, 0.02),
    new THREE.Vector2(0.38, 0.14),
    new THREE.Vector2(0.36, 0.34),
    new THREE.Vector2(0.2, 0.48),
    new THREE.Vector2(0.01, 0.5),
  ];
  const geo = new THREE.LatheGeometry(points, 18);
  geo.computeVertexNormals();
  return geo;
};

const createTurretGeometry = (): THREE.BufferGeometry => {
  // Pedestal defense turret with octagonal base & raised emitter head
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.5),
    new THREE.Vector2(0.48, -0.5),
    new THREE.Vector2(0.44, -0.25),
    new THREE.Vector2(0.24, -0.15),
    new THREE.Vector2(0.28, 0.08),
    new THREE.Vector2(0.46, 0.16),
    new THREE.Vector2(0.46, 0.38),
    new THREE.Vector2(0.3, 0.5),
    new THREE.Vector2(0.01, 0.5),
  ];
  const geo = new THREE.LatheGeometry(points, 8);
  geo.computeVertexNormals();
  return geo;
};

const createPressurePlateGeometry = (): THREE.BufferGeometry => {
  // Tactile octagonal sensor pad with recessed rim and raised trigger disc
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.5),
    new THREE.Vector2(0.49, -0.5),
    new THREE.Vector2(0.46, -0.34),
    new THREE.Vector2(0.36, -0.34),
    new THREE.Vector2(0.36, -0.22),
    new THREE.Vector2(0.3, -0.18),
    new THREE.Vector2(0.01, -0.18),
  ];
  const geo = new THREE.LatheGeometry(points, 8);
  geo.computeVertexNormals();
  return geo;
};

const createSwitchGeometry = (): THREE.BufferGeometry => {
  // Chunky arcade console plinth with dome push-button cap
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.5),
    new THREE.Vector2(0.46, -0.5),
    new THREE.Vector2(0.42, -0.1),
    new THREE.Vector2(0.32, -0.02),
    new THREE.Vector2(0.28, 0.24),
    new THREE.Vector2(0.18, 0.42),
    new THREE.Vector2(0.01, 0.46),
  ];
  const geo = new THREE.LatheGeometry(points, 12);
  geo.computeVertexNormals();
  return geo;
};

const createLampGeometry = (): THREE.BufferGeometry => {
  // Industrial beacon lantern with ribbed collar and faceted dome
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.5),
    new THREE.Vector2(0.38, -0.5),
    new THREE.Vector2(0.34, -0.32),
    new THREE.Vector2(0.24, -0.24),
    new THREE.Vector2(0.36, -0.12),
    new THREE.Vector2(0.44, 0.08),
    new THREE.Vector2(0.4, 0.32),
    new THREE.Vector2(0.22, 0.48),
    new THREE.Vector2(0.01, 0.5),
  ];
  const geo = new THREE.LatheGeometry(points, 12);
  geo.computeVertexNormals();
  return geo;
};

const createLauncherGeometry = (): THREE.BufferGeometry => {
  // Spring-loaded catapult pad with coiled pedestal and flared launch deck
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.5),
    new THREE.Vector2(0.46, -0.5),
    new THREE.Vector2(0.42, -0.36),
    new THREE.Vector2(0.22, -0.28),
    new THREE.Vector2(0.3, -0.16),
    new THREE.Vector2(0.2, -0.06),
    new THREE.Vector2(0.48, 0.06),
    new THREE.Vector2(0.48, 0.2),
    new THREE.Vector2(0.36, 0.24),
    new THREE.Vector2(0.01, 0.24),
  ];
  const geo = new THREE.LatheGeometry(points, 8);
  geo.computeVertexNormals();
  return geo;
};

const createSpawnerGeometry = (): THREE.BufferGeometry => {
  // Tapered hopper dispenser with flared top rim and drop nozzle
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.5),
    new THREE.Vector2(0.22, -0.5),
    new THREE.Vector2(0.24, -0.25),
    new THREE.Vector2(0.44, 0.18),
    new THREE.Vector2(0.48, 0.42),
    new THREE.Vector2(0.38, 0.5),
    new THREE.Vector2(0.01, 0.5),
  ];
  const geo = new THREE.LatheGeometry(points, 14);
  geo.computeVertexNormals();
  return geo;
};

const createWedgeGeometry = (): THREE.BufferGeometry => {
  // Pull the hypotenuse in so the bevel stays inside the 0.98 silhouette.
  const hh = HALF_INNER - 0.012;
  const shape = new THREE.Shape();
  shape.moveTo(-hh, -hh);
  shape.lineTo(hh, -hh);
  shape.lineTo(-hh, hh);
  shape.closePath();
  return finishBeveled(extrudeBeveled(shape, INNER, 1));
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

const createCylinderGeometry = (): THREE.BufferGeometry => {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, HALF_INNER, 0, Math.PI * 2, false);
  const geo = extrudeBeveled(shape, INNER, 16);
  geo.rotateX(HALF_PI);
  return finishBeveled(geo);
};

const createArchGeometry = (): THREE.BufferGeometry => {
  // Doorway matches proportion occupancy: radius 0.32 centered on the bottom face.
  const doorR = 0.32;
  const doorY = -0.5;
  const bottom = -HALF_INNER;
  const dy = bottom - doorY;
  const dx = Math.sqrt(Math.max(doorR * doorR - dy * dy, 0));
  const shape = new THREE.Shape();
  shape.moveTo(-HALF_INNER, bottom);
  shape.lineTo(-dx, bottom);
  shape.absarc(0, doorY, doorR, Math.atan2(dy, -dx), Math.atan2(dy, dx), true);
  shape.lineTo(HALF_INNER, bottom);
  shape.lineTo(HALF_INNER, HALF_INNER);
  shape.lineTo(-HALF_INNER, HALF_INNER);
  shape.closePath();
  return finishBeveled(extrudeBeveled(shape, INNER, 8));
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

const createPlateGeometry = (): THREE.BufferGeometry => createBeveledUnitBox();

const createStairsGeometry = (): THREE.BufferGeometry => {
  const shape = new THREE.Shape();
  shape.moveTo(-HALF_INNER, -HALF_INNER);
  shape.lineTo(HALF_INNER, -HALF_INNER);
  shape.lineTo(HALF_INNER, 0);
  shape.lineTo(0, 0);
  shape.lineTo(0, HALF_INNER);
  shape.lineTo(-HALF_INNER, HALF_INNER);
  shape.closePath();
  return finishBeveled(extrudeBeveled(shape, INNER, 1));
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

// ── Expanded Primitive Shapes ───────────────────────────────────────────────

const createPyramidGeometry = (): THREE.BufferGeometry => {
  const geo = new THREE.ConeGeometry(0.707, 1, 4);
  geo.rotateY(Math.PI / 4);
  geo.computeVertexNormals();
  return geo;
};

const createConeGeometry = (): THREE.BufferGeometry => {
  const geo = new THREE.ConeGeometry(0.48, 1, 20);
  geo.computeVertexNormals();
  return geo;
};

const createRingGeometry = (): THREE.BufferGeometry => {
  const geo = new THREE.TorusGeometry(0.34, 0.14, 12, 24);
  geo.rotateX(HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

// ── Digital Logic & Engineering Circuit Parts ───────────────────────────────

const createLogicChipGeometry = (notched = false): THREE.BufferGeometry => {
  const shape = new THREE.Shape();
  shape.moveTo(-0.46, -0.42);
  shape.lineTo(0.3, -0.42);
  if (notched) {
    shape.lineTo(0.48, 0);
    shape.lineTo(0.3, 0.42);
  } else {
    shape.absarc(0.18, 0, 0.42, -HALF_PI, HALF_PI, false);
  }
  shape.lineTo(-0.46, 0.42);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -0.17);
  geo.rotateX(-HALF_PI);
  geo.translate(0, -0.28, 0);
  geo.computeVertexNormals();
  return geo;
};

const createClockGeometry = (): THREE.BufferGeometry => {
  const geo = new THREE.CylinderGeometry(0.42, 0.46, 0.42, 16);
  geo.translate(0, -0.29, 0);
  geo.computeVertexNormals();
  return geo;
};

const createDelayGeometry = (): THREE.BufferGeometry => {
  const geo = new THREE.BoxGeometry(0.88, 0.36, 0.64);
  geo.translate(0, -0.32, 0);
  return geo;
};

const createPistonGeometry = (): THREE.BufferGeometry => {
  const points = [
    new THREE.Vector2(0.01, -0.5),
    new THREE.Vector2(0.46, -0.5),
    new THREE.Vector2(0.46, 0.05),
    new THREE.Vector2(0.2, 0.05),
    new THREE.Vector2(0.2, 0.35),
    new THREE.Vector2(0.44, 0.35),
    new THREE.Vector2(0.44, 0.5),
    new THREE.Vector2(0.01, 0.5),
  ];
  const geo = new THREE.LatheGeometry(points, 16);
  geo.computeVertexNormals();
  return geo;
};

const createWheelGeometry = (): THREE.BufferGeometry => {
  // Chunky off-road wheel cylinder rotated so its axle aligns with the local X axis
  const geo = new THREE.CylinderGeometry(0.46, 0.46, 0.56, 20);
  geo.rotateZ(HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

const createPontoonGeometry = (): THREE.BufferGeometry => {
  // Sleek rounded buoyant float aligned along the local Z axis
  const geo = new THREE.CapsuleGeometry(0.36, 0.42, 8, 16);
  geo.rotateX(HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

const createFanGeometry = (): THREE.BufferGeometry => {
  // Shrouded cylindrical turbine housing facing local -Z
  const geo = new THREE.CylinderGeometry(0.46, 0.46, 0.72, 16);
  geo.rotateX(HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

// ── Expressive Creature & Mechanical Toy Parts ──────────────────────────────

const createDorsalFinGeometry = (): THREE.BufferGeometry => {
  // Swept curved shark dorsal fin rising from y = -0.5 to +0.48, sweeping aft (+Z)
  const shape = new THREE.Shape();
  shape.moveTo(-0.46, -0.5);
  shape.quadraticCurveTo(-0.18, 0.16, 0.28, 0.48);
  shape.quadraticCurveTo(0.18, 0.05, 0.44, -0.5);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.025,
    bevelSegments: 2,
    steps: 1,
  });
  geo.translate(0, 0, -0.08);
  // Extrude is in XY; rotate so profile runs along Z (leading edge -Z, trailing +Z)
  geo.rotateY(-HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

const createEyeGeometry = (): THREE.BufferGeometry => {
  // Expressive bulging cartoon/creature eyeball facing -Z
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.35),
    new THREE.Vector2(0.36, -0.35),
    new THREE.Vector2(0.44, -0.1),
    new THREE.Vector2(0.42, 0.18),
    new THREE.Vector2(0.28, 0.38),
    new THREE.Vector2(0.14, 0.46),
    new THREE.Vector2(0.01, 0.48),
  ];
  const geo = new THREE.LatheGeometry(points, 18);
  geo.rotateX(-HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

const createFangGeometry = (): THREE.BufferGeometry => {
  // Curved sharp fang/tooth tapering toward local -Z / -Y
  const shape = new THREE.Shape();
  shape.moveTo(-0.24, 0.42);
  shape.lineTo(0.24, 0.42);
  shape.quadraticCurveTo(0.14, -0.05, 0.02, -0.48);
  shape.quadraticCurveTo(-0.16, -0.04, -0.24, 0.42);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -0.12);
  geo.computeVertexNormals();
  return geo;
};

const createHornGeometry = (): THREE.BufferGeometry => {
  // Swept curved bull/dragon horn rising from y = -0.5 toward -Z/+Y
  const shape = new THREE.Shape();
  shape.moveTo(-0.26, -0.5);
  shape.quadraticCurveTo(-0.34, 0.12, -0.44, 0.48);
  shape.quadraticCurveTo(-0.08, 0.26, 0.18, -0.5);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.11);
  geo.rotateY(HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

const createTailFinGeometry = (): THREE.BufferGeometry => {
  // Forked vertical shark/jet tail fin extending aft (+Z)
  const shape = new THREE.Shape();
  shape.moveTo(-0.48, -0.18);
  shape.lineTo(-0.48, 0.18);
  shape.lineTo(0.42, 0.5);
  shape.lineTo(0.18, 0.0);
  shape.lineTo(0.36, -0.44);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -0.07);
  geo.rotateY(-HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

const createCanopyGeometry = (): THREE.BufferGeometry => {
  // Sleek aerodynamic bubble canopy dome resting at y = -0.5
  const shape = new THREE.Shape();
  shape.moveTo(-0.48, -0.5);
  shape.quadraticCurveTo(-0.42, 0.34, 0.05, 0.38);
  shape.quadraticCurveTo(0.44, 0.34, 0.48, -0.5);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.76,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.38);
  geo.rotateY(-HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

const createExhaustPipeGeometry = (): THREE.BufferGeometry => {
  // Chrome hot-rod exhaust pipe stack angled slightly aft (+Z)
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.5),
    new THREE.Vector2(0.24, -0.5),
    new THREE.Vector2(0.22, -0.1),
    new THREE.Vector2(0.2, 0.34),
    new THREE.Vector2(0.28, 0.46),
    new THREE.Vector2(0.22, 0.5),
    new THREE.Vector2(0.14, 0.36),
    new THREE.Vector2(0.01, 0.32),
  ];
  const geo = new THREE.LatheGeometry(points, 14);
  geo.rotateX(0.35);
  geo.computeVertexNormals();
  return geo;
};

const createSawbladeGeometry = (): THREE.BufferGeometry => {
  // 12-tooth circular battle-bot sawblade disc flat in XZ plane
  const teeth = 12;
  const innerR = 0.32;
  const outerR = 0.5;
  const shape = new THREE.Shape();
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2;
    const a1 = ((i + 0.35) / teeth) * Math.PI * 2;
    const a2 = ((i + 0.65) / teeth) * Math.PI * 2;
    const x0 = Math.cos(a0) * innerR;
    const y0 = Math.sin(a0) * innerR;
    const x1 = Math.cos(a1) * outerR;
    const y1 = Math.sin(a1) * outerR;
    const x2 = Math.cos(a2) * innerR;
    const y2 = Math.sin(a2) * innerR;
    if (i === 0) shape.moveTo(x0, y0);
    else shape.lineTo(x0, y0);
    shape.lineTo(x1, y1);
    shape.lineTo(x2, y2);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.1,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -0.05);
  geo.rotateX(HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

const createFlipperArmGeometry = (): THREE.BufferGeometry => {
  // Low battle-bot pneumatic flipper scoop pointing forward (-Z)
  const shape = new THREE.Shape();
  shape.moveTo(-0.48, -0.44);
  shape.lineTo(0.46, -0.44);
  shape.lineTo(0.46, 0.18);
  shape.lineTo(-0.18, -0.18);
  shape.lineTo(-0.48, -0.26);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.78,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -0.39);
  geo.rotateY(-HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

const createDrillConeGeometry = (): THREE.BufferGeometry => {
  // Tiered boring drill auger pointing forward along local -Z
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.5),
    new THREE.Vector2(0.44, -0.5),
    new THREE.Vector2(0.42, -0.26),
    new THREE.Vector2(0.32, -0.2),
    new THREE.Vector2(0.35, -0.04),
    new THREE.Vector2(0.24, 0.04),
    new THREE.Vector2(0.26, 0.18),
    new THREE.Vector2(0.14, 0.28),
    new THREE.Vector2(0.01, 0.5),
  ];
  const geo = new THREE.LatheGeometry(points, 12);
  geo.rotateX(-HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

const createBoosterXlGeometry = (): THREE.BufferGeometry => {
  // Heavy oversized rocket booster bell with reinforced intake ring, exhaust facing +Z
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.5),
    new THREE.Vector2(0.46, -0.5),
    new THREE.Vector2(0.48, -0.22),
    new THREE.Vector2(0.36, -0.08),
    new THREE.Vector2(0.38, 0.12),
    new THREE.Vector2(0.5, 0.42),
    new THREE.Vector2(0.5, 0.5),
    new THREE.Vector2(0.36, 0.5),
    new THREE.Vector2(0.26, 0.22),
    new THREE.Vector2(0.01, 0.14),
  ];
  const geo = new THREE.LatheGeometry(points, 18);
  geo.rotateX(HALF_PI);
  geo.computeVertexNormals();
  return geo;
};

const createFeederGeometry = (): THREE.BufferGeometry => {
  // Hopper box with a sloped front lip (-Z) that feeds items forward.
  const shape = new THREE.Shape();
  shape.moveTo(-0.45, -0.48);
  shape.lineTo(0.42, -0.48);
  shape.lineTo(0.48, -0.14);
  shape.lineTo(0.28, 0.46);
  shape.lineTo(-0.28, 0.46);
  shape.lineTo(-0.48, -0.1);
  shape.closePath();
  return finishBeveled(extrudeBeveled(shape, 0.84, 1));
};

const createConveyorGeometry = (): THREE.BufferGeometry => {
  // Low U-channel belt running along Z with raised side guide rails.
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, -0.5);
  shape.lineTo(0.5, -0.5);
  shape.lineTo(0.5, 0.02);
  shape.lineTo(0.38, 0.02);
  shape.lineTo(0.38, -0.28);
  shape.lineTo(-0.38, -0.28);
  shape.lineTo(-0.38, 0.02);
  shape.lineTo(-0.5, 0.02);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.9,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 1,
    steps: 1,
  });
  geo.translate(0, 0, -0.45);
  geo.computeVertexNormals();
  return finishBeveled(geo);
};

const createSensorGeometry = (): THREE.BufferGeometry => {
  // Pedestal sensor with a forward-facing lens hood.
  const shape = new THREE.Shape();
  shape.moveTo(-0.4, -0.48);
  shape.lineTo(0.4, -0.48);
  shape.lineTo(0.32, -0.1);
  shape.lineTo(0.16, 0.02);
  shape.lineTo(0.22, 0.34);
  shape.lineTo(0.08, 0.48);
  shape.lineTo(-0.08, 0.48);
  shape.lineTo(-0.22, 0.34);
  shape.lineTo(-0.16, 0.02);
  shape.lineTo(-0.32, -0.1);
  shape.closePath();
  return finishBeveled(extrudeBeveled(shape, 0.56, 1));
};

const createPusherGeometry = (): THREE.BufferGeometry => {
  // Side-profile pusher arm extending forward along -Z.
  const shape = new THREE.Shape();
  shape.moveTo(-0.44, -0.5);
  shape.lineTo(0.44, -0.5);
  shape.lineTo(0.44, -0.16);
  shape.lineTo(0.12, -0.16);
  shape.lineTo(0.12, 0.14);
  shape.lineTo(-0.28, 0.14);
  shape.lineTo(-0.44, -0.12);
  shape.closePath();
  const geo = extrudeBeveled(shape, 0.72, 1);
  geo.rotateY(HALF_PI);
  return finishBeveled(geo);
};

const createCollectorGeometry = (): THREE.BufferGeometry => {
  // Wide receiving funnel bin with a tapered base.
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, 0.44);
  shape.lineTo(0.5, 0.44);
  shape.lineTo(0.34, -0.4);
  shape.lineTo(0.24, -0.5);
  shape.lineTo(-0.24, -0.5);
  shape.lineTo(-0.34, -0.4);
  shape.closePath();
  return finishBeveled(extrudeBeveled(shape, 0.86, 1));
};

const geometryFactories = new Map<string, GeometryFactory>([
  ["cube", createCubeGeometry],
  ["sphere", createSphereGeometry],
  ["capsule", createCapsuleGeometry],
  ["wedge", createWedgeGeometry],
  ["corner_wedge", createCornerWedgeGeometry],
  ["pyramid", createPyramidGeometry],
  ["cone", createConeGeometry],
  ["cylinder", createCylinderGeometry],
  ["chute", createChuteGeometry],
  ["arch", createArchGeometry],
  ["dome", createDomeGeometry],
  ["plate", createPlateGeometry],
  ["stairs", createStairsGeometry],
  ["ring", createRingGeometry],
  ["cockpit", createCockpitGeometry],
  ["hull", createHullGeometry],
  ["wing", createWingGeometry],
  ["pontoon", createPontoonGeometry],
  ["fan", createFanGeometry],
  ["thruster", createThrusterGeometry],
  ["wheel", createWheelGeometry],
  ["gyro", createGyroGeometry],
  ["blaster", createBlasterGeometry],
  ["shield", createShieldGeometry],
  ["bumper", createBumperGeometry],
  ["patrol_bot", createPatrolBotGeometry],
  ["turret", createTurretGeometry],
  ["pressure_plate", createPressurePlateGeometry],
  ["proximity_eye", createLampGeometry],
  ["touch_bumper", createBumperGeometry],
  ["tilt_sensor", createGyroGeometry],
  ["timer_pulse", createClockGeometry],
  ["altitude_sensor", createTurretGeometry],
  ["switch", createSwitchGeometry],
  ["lamp", createLampGeometry],
  ["launcher", createLauncherGeometry],
  ["spawner", createSpawnerGeometry],
  ["and_gate", () => createLogicChipGeometry(false)],
  ["or_gate", () => createLogicChipGeometry(true)],
  ["not_gate", () => createLogicChipGeometry(true)],
  ["xor_gate", () => createLogicChipGeometry(true)],
  ["clock", createClockGeometry],
  ["delay", createDelayGeometry],
  ["piston", createPistonGeometry],
  ["motor", createClockGeometry],
  ["dorsal_fin", createDorsalFinGeometry],
  ["eye", createEyeGeometry],
  ["fang", createFangGeometry],
  ["horn", createHornGeometry],
  ["tail_fin", createTailFinGeometry],
  ["canopy", createCanopyGeometry],
  ["exhaust_pipe", createExhaustPipeGeometry],
  ["sawblade", createSawbladeGeometry],
  ["flipper_arm", createFlipperArmGeometry],
  ["drill_cone", createDrillConeGeometry],
  ["booster_xl", createBoosterXlGeometry],
  ["feeder", createFeederGeometry],
  ["conveyor", createConveyorGeometry],
  ["sensor", createSensorGeometry],
  ["pusher", createPusherGeometry],
  ["collector", createCollectorGeometry],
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
    if (!geo.getAttribute("color")) {
      const count = geo.getAttribute("position")?.count ?? 0;
      if (count > 0) {
        const colors = new Float32Array(count * 3);
        colors.fill(1);
        geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      }
    }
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
