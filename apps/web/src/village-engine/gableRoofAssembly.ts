/**
 * Gable roof shell + harbor trim in one transform (sketch local +Y-up, ridge +X),
 * then π/2 Y so gable faces ±Z in the village. Replaces post-hoc `roof-craft` siblings.
 */

import * as THREE from "three";

import type { BuildingCharm } from "./buildings/procedural/proceduralCharm";
import type { VillageMaterialKit } from "./kit";
import {
  createInkEdges,
  createSketchBox,
  createSketchCylinder,
  createSketchRoof,
  wobbleGeometry,
} from "./sketchGeometry";

export const GABLE_ROOF_SAG = 0.045;
export const GABLE_ROOF_FLARE = 0.045;
const ROOF_WOBBLE_AMPLITUDE = 0.018;
const ROOF_WOBBLE_FREQUENCY = 4;
const INK_THRESHOLD = 24;

export interface GableRoofCraftOptions {
  /** When true (default if `kit` is set), mount hero-style bargeboards and rafter tails. */
  harborTrim?: boolean;
  /** Plaster triangle + oak framing on gable ends (harbor cottage read). */
  gableFraming?: boolean;
  /** Half-depth of gable triangle along the ridge (meters in roof local space). */
  gableHalfDepth?: number;
  seed?: number;
  charm?: BuildingCharm;
  /** Separate seed for roof wobble (defaults to `seed`). */
  roofSeed?: number;
}

export interface MountGableRoofOptions {
  parent: THREE.Object3D;
  /** Eave span in parent space (matches legacy `makeGableRoof` `width`). */
  width: number;
  height: number;
  /** Ridge run (matches legacy `makeGableRoof` `depth`). */
  depth: number;
  material: THREE.Material;
  /** Eave-line Y in parent space. */
  eaveY: number;
  x?: number;
  z?: number;
  kit?: VillageMaterialKit;
  craft?: GableRoofCraftOptions;
}

function attachInk(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  kit: VillageMaterialKit,
  seed: number,
  thresholdAngle = INK_THRESHOLD
): void {
  const ink = createInkEdges(geometry, { seed, thresholdAngle });
  const temporaryMaterial = ink.material as THREE.Material;
  temporaryMaterial.dispose();
  ink.material = kit.inkLine;
  ink.castShadow = false;
  ink.receiveShadow = false;
  parent.add(ink);
}

function addTrimBox(
  parent: THREE.Object3D,
  kit: VillageMaterialKit,
  width: number,
  height: number,
  depth: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  seed: number,
  rotation?: readonly [number, number, number]
): void {
  const geometry = createSketchBox(width, height, depth, {
    seed,
    amplitude: 0.004,
    frequency: 5,
    lockBottom: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  attachInk(mesh, geometry, kit, seed + 1, 22);
}

/** Matches `createSketchRoof(depth, height, width)` local axes. */
function roofEavePoint(
  depth: number,
  height: number,
  width: number,
  flare: number,
  side: 1 | -1,
  u: number
): THREE.Vector3 {
  const halfW = depth / 2;
  const halfD = width / 2;
  const halfH = height / 2;
  const x = u * halfW;
  const y = -halfH + flare * 0.35;
  const z = side * halfD + side * flare;
  return new THREE.Vector3(x, y, z);
}

function appendGableEndFramingLocal(
  trimRoot: THREE.Group,
  kit: VillageMaterialKit,
  halfW: number,
  halfH: number,
  height: number,
  gableHalfDepth: number,
  seed: number,
  nextSeed: () => number
): void {
  const gableRoot = new THREE.Group();
  gableRoot.name = "gable-ends";
  trimRoot.add(gableRoot);

  const gableBaseY = -halfH + 0.02;
  const gableHeight = height * 0.92 - GABLE_ROOF_FLARE * 0.35;
  const halfD = gableHalfDepth;

  for (const gx of [-1, 1]) {
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-halfD + 0.03, 0);
    gableShape.lineTo(halfD - 0.03, 0);
    gableShape.lineTo(0, gableHeight);
    gableShape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(gableShape, {
      depth: 0.055,
      bevelEnabled: false,
      steps: 1,
    });
    gableGeo.translate(0, 0, -0.0275);
    gableGeo.rotateY(Math.PI / 2);
    wobbleGeometry(gableGeo, {
      amplitude: 0.006,
      frequency: 4.2,
      seed: nextSeed(),
    });
    const gableMesh = new THREE.Mesh(gableGeo, kit.plaster);
    gableMesh.position.set(gx * (halfW + 0.004), gableBaseY, 0);
    gableMesh.castShadow = true;
    gableMesh.receiveShadow = true;
    gableRoot.add(gableMesh);
    attachInk(gableMesh, gableGeo, kit, nextSeed(), INK_THRESHOLD);

    const frameX = gx * (halfW + 0.04);
    addTrimBox(
      gableRoot,
      kit,
      0.036,
      0.052,
      depthSpan(halfD),
      kit.oak,
      frameX,
      gableBaseY + 0.022,
      0,
      nextSeed()
    );
    addTrimBox(
      gableRoot,
      kit,
      0.036,
      0.2,
      0.05,
      kit.oak,
      frameX,
      gableBaseY + 0.14,
      0,
      nextSeed()
    );
    for (const sz of [-1, 1]) {
      const midZ = sz * Math.min(0.22, halfD * 0.55);
      addTrimBox(
        gableRoot,
        kit,
        0.034,
        0.044,
        0.43,
        kit.darkTimber,
        frameX,
        gableBaseY + 0.135,
        midZ,
        nextSeed(),
        [sz * 0.515, 0, 0]
      );
    }
    addTrimBox(
      gableRoot,
      kit,
      0.034,
      0.04,
      0.25,
      kit.oak,
      frameX,
      gableBaseY + 0.245,
      0,
      nextSeed()
    );
  }
}

function depthSpan(halfD: number): number {
  return halfD * 2 - 0.06;
}

function appendHarborTrimLocal(
  assembly: THREE.Group,
  kit: VillageMaterialKit,
  width: number,
  height: number,
  depth: number,
  seed: number,
  craft?: GableRoofCraftOptions
): void {
  const charm = craft?.charm;
  const trimRoot = new THREE.Group();
  trimRoot.name = "roof-craft";
  assembly.add(trimRoot);

  const halfW = depth / 2;
  const halfD = width / 2;
  const halfH = height / 2;
  const flare = GABLE_ROOF_FLARE;
  const sag = GABLE_ROOF_SAG + (charm?.roofSagBoost ?? 0) * 0.02;
  const ridgeBaseY = halfH - 0.04;
  const bargeRun = halfD + flare;
  const bargeRise = height - flare * 0.35;
  const bargeLength = Math.hypot(bargeRun, bargeRise) + 0.035;
  const bargeAngle = Math.atan2(bargeRise, bargeRun);
  const eavePitch = Math.atan2(
    height - flare * 0.35,
    halfD + flare
  );

  let seedCursor = seed;
  const nextSeed = () => {
    seedCursor = (Math.imul(seedCursor, 1103515245) + 12345) & 0x7fffffff;
    return seedCursor;
  };

  for (const gx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addTrimBox(
        trimRoot,
        kit,
        0.038,
        0.085,
        bargeLength,
        kit.darkTimber,
        gx * (halfW + 0.07),
        ridgeBaseY - bargeRise / 2 + 0.012,
        sz * (bargeRun / 2),
        nextSeed(),
        [sz * bargeAngle, 0, 0]
      );
    }
    addTrimBox(
      trimRoot,
      kit,
      0.045,
      0.12,
      0.05,
      kit.darkTimber,
      gx * (halfW + 0.072),
      ridgeBaseY - 0.01,
      0,
      nextSeed()
    );
  }

  const rafterCount = depth > 0.9 ? 7 : 5;
  const rafterDepth = 0.21;
  for (const sz of [-1, 1] as const) {
    for (let i = 0; i < rafterCount; i += 1) {
      const t = i / Math.max(rafterCount - 1, 1);
      const u = t * 2 - 1;
      const eave = roofEavePoint(depth, height, width, flare, sz, u);
      addTrimBox(
        trimRoot,
        kit,
        0.046,
        0.038,
        rafterDepth,
        kit.darkTimber,
        eave.x,
        eave.y + 0.012,
        eave.z + sz * 0.055,
        nextSeed(),
        [sz * eavePitch, 0, 0]
      );
    }
    addTrimBox(
      trimRoot,
      kit,
      depth - 0.06,
      0.032,
      0.055,
      kit.darkTimber,
      0,
      -halfH + flare * 0.22,
      sz * (halfD + flare * 0.65),
      nextSeed(),
      [sz * eavePitch * 0.15, 0, 0]
    );
  }

  const gableFraming = craft?.gableFraming !== false;
  const gableHalfDepth =
    craft?.gableHalfDepth ?? Math.min(width * 0.42, depth * 0.38);
  if (gableFraming && gableHalfDepth > 0.12) {
    appendGableEndFramingLocal(
      trimRoot,
      kit,
      halfW,
      halfH,
      height,
      gableHalfDepth,
      seed,
      nextSeed
    );
  }

  const ridgePieces = Math.max(3, Math.round(depth / 0.22));
  for (let i = 0; i < ridgePieces; i += 1) {
    const t = ridgePieces === 1 ? 0.5 : i / (ridgePieces - 1);
    const rx = -halfW + 0.08 + (depth - 0.16) * t;
    const u = halfW > 0 ? rx / halfW : 0;
    const across = 1 - u * u;
    const ry = ridgeBaseY - sag * across;
    const geometry = createSketchCylinder(
      0.026,
      0.026,
      0.2,
      8,
      1,
      { seed: nextSeed(), amplitude: 0.003 }
    );
    const mesh = new THREE.Mesh(geometry, kit.ridge);
    mesh.position.set(rx, ry + 0.006, 0);
    mesh.rotation.set(Math.PI / 2, Math.PI / 2, 0);
    mesh.castShadow = true;
    trimRoot.add(mesh);
    attachInk(mesh, geometry, kit, nextSeed());
  }

  for (const gx of [-1, 1]) {
    const finial = new THREE.Mesh(
      new THREE.SphereGeometry(0.028, 8, 6),
      kit.ridge
    );
    finial.position.set(gx * (halfW + 0.02), ridgeBaseY + 0.01, 0);
    finial.castShadow = true;
    trimRoot.add(finial);
  }
}

/**
 * Mounts a gable roof on `parent`. Returns the assembly group (always named `gable-roof`).
 */
export function mountGableRoof(options: MountGableRoofOptions): THREE.Group {
  const {
    parent,
    width,
    height,
    depth,
    material,
    eaveY,
    x = 0,
    z = 0,
    kit,
    craft,
  } = options;

  const trimSeed = craft?.seed ?? 1;
  const roofSeed = craft?.roofSeed ?? trimSeed;
  const harborTrim = craft?.harborTrim === true && kit !== undefined;

  const assembly = new THREE.Group();
  assembly.name = "gable-roof";

  const geometry = createSketchRoof(depth, height, width, {
    sag: GABLE_ROOF_SAG + (craft?.charm?.roofSagBoost ?? 0) * 0.02,
    eavesFlare: GABLE_ROOF_FLARE,
    amplitude: ROOF_WOBBLE_AMPLITUDE,
    frequency: ROOF_WOBBLE_FREQUENCY,
    seed: roofSeed,
  });
  const roofMesh = new THREE.Mesh(geometry, material);
  roofMesh.castShadow = true;
  roofMesh.receiveShadow = true;
  assembly.add(roofMesh);
  if (kit) {
    attachInk(roofMesh, geometry, kit, roofSeed + 17);
  }

  if (harborTrim && kit) {
    appendHarborTrimLocal(assembly, kit, width, height, depth, trimSeed, craft);
  }

  assembly.position.set(x, eaveY + height / 2, z);
  assembly.rotation.set(0, Math.PI / 2, 0);
  parent.add(assembly);
  return assembly;
}