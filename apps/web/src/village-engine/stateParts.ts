/**
 * Reusable building lifecycle state parts.
 *
 * Composable construction, ruin and fire overlays shared by every hero
 * building so a building can be inspected in its `blueprint`, `building`,
 * `complete`, `burning` and `ruined` states without duplicating geometry.
 *
 * All static parts consume the scene-wide `VillageMaterialKit` (zero extra
 * materials/textures) and attach `kit.inkLine` edges. Dynamic fire effects mark
 * their root `userData.dynamic = true` so static batching leaves them alone.
 */

import * as THREE from "three";

import type { VillageMaterialKit } from "./kit";
import {
  createInkEdges,
  createSketchBox,
  createSketchCylinder,
  createSketchPlank,
  wobbleGeometry,
} from "./sketchGeometry";

export type BuildingLifecycleState =
  | "blueprint"
  | "building"
  | "complete"
  | "burning"
  | "ruined";

export interface StateBounds {
  width: number;
  depth: number;
  groundHeight: number;
  totalHeight: number;
}

export interface FireOverlayInstance {
  group: THREE.Group;
  update(elapsed: number): void;
  dispose(): void;
}

const INK_THRESHOLD = 22;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Deterministic 32-bit LCG producing values in [0, 1). */
function createRng(seed: number): () => number {
  let cursor = ((Math.imul(seed | 0, 2654435761) >>> 0) % 900000) + 17;
  return () => {
    cursor = (Math.imul(cursor, 1103515245) + 12345) & 0x7fffffff;
    return (cursor || 1) / 0x7fffffff;
  };
}

function range(rng: () => number, min: number, max: number): number {
  return min + (max - min) * rng();
}

/** Attaches hand-inked edges using the shared kit ink material. */
function attachInk(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  kit: VillageMaterialKit,
  seed: number,
  thresholdAngle = INK_THRESHOLD
): THREE.LineSegments {
  const ink = createInkEdges(geometry, {
    seed,
    color: kit.inkLine.color.getHex(),
    opacity: kit.inkLine.opacity,
    thresholdAngle,
  });
  const tempMaterial = ink.material as THREE.LineBasicMaterial;
  tempMaterial.dispose();
  ink.material = kit.inkLine;
  ink.castShadow = false;
  ink.receiveShadow = false;
  parent.add(ink);
  return ink;
}

function addSketchMesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  rot?: readonly [number, number, number]
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addCylinderBetween(
  parent: THREE.Object3D,
  kit: VillageMaterialKit,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  material: THREE.Material,
  seed: number
): THREE.Mesh | null {
  const direction = new THREE.Vector3().subVectors(b, a);
  const length = direction.length();
  if (length <= 1e-4) return null;
  const geometry = createSketchCylinder(
    radius,
    radius * 1.08,
    length,
    6,
    2,
    {
      seed,
      amplitude: 0.004,
      frequency: 6,
    }
  );
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    direction.normalize()
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  attachInk(mesh, geometry, kit, seed + 19);
  return mesh;
}

/** Small stacked sawn-lumber pile shared by blueprint + scaffolding states. */
function addLumberPile(
  parent: THREE.Group,
  kit: VillageMaterialKit,
  seed: number,
  x: number,
  z: number,
  scale = 1
): THREE.Group {
  const rng = createRng(seed);
  const pile = new THREE.Group();
  pile.name = "lumber-pile";
  pile.position.set(x, 0, z);
  pile.scale.setScalar(scale);
  parent.add(pile);

  const rows: Array<{ count: number; y: number; alongX: boolean }> = [
    { count: 3, y: 0.017, alongX: true },
    { count: 2, y: 0.05, alongX: false },
    { count: 2, y: 0.083, alongX: true },
  ];

  let geomSeed = seed + 37;
  rows.forEach((row, rowIndex) => {
    for (let i = 0; i < row.count; i += 1) {
      const offset = (i - (row.count - 1) / 2) * 0.095;
      const length = 0.34 + range(rng, -0.025, 0.025);
      const width = 0.082;
      const thickness = 0.03;
      const geometry = createSketchPlank(
        row.alongX ? length : width,
        thickness,
        row.alongX ? width : length,
        (geomSeed += 13)
      );
      const material = (i + rowIndex) % 2 === 0 ? kit.oak : kit.darkTimber;
      const px = row.alongX ? offset * 0.25 : offset;
      const pz = row.alongX ? offset : offset * 0.25;
      const mesh = addSketchMesh(
        pile,
        geometry,
        material,
        px,
        row.y,
        pz,
        [
          0,
          range(rng, -0.06, 0.06) + (row.alongX ? 0 : 0.015),
          range(rng, -0.015, 0.015),
        ]
      );
      attachInk(mesh, geometry, kit, (geomSeed += 7));
    }
  });

  return pile;
}

/**
 * Blueprint state dressing: four staked timber corner pegs strung with twine
 * plus a small stacked lumber pile beside the foundation.
 */
export function addBlueprintStakes(
  parent: THREE.Group,
  kit: VillageMaterialKit,
  bounds: StateBounds,
  seed: number
): THREE.Group {
  const rng = createRng(seed);
  const group = new THREE.Group();
  group.name = "blueprint-stakes";
  parent.add(group);

  const halfW = bounds.width / 2 + 0.13;
  const halfD = bounds.depth / 2 + 0.13;
  const pegHeight = 0.44;
  const corners: Array<[number, number]> = [
    [-halfW, -halfD],
    [halfW, -halfD],
    [halfW, halfD],
    [-halfW, halfD],
  ];

  let geomSeed = seed + 53;
  const pegTops: THREE.Vector3[] = [];
  for (const [cx, cz] of corners) {
    const leanX = range(rng, -0.055, 0.055);
    const leanZ = range(rng, -0.055, 0.055);
    const geometry = createSketchCylinder(
      0.016,
      0.024,
      pegHeight,
      6,
      3,
      {
        seed: (geomSeed += 17),
        amplitude: 0.005,
        frequency: 6,
      }
    );
    const mesh = addSketchMesh(
      group,
      geometry,
      kit.oak,
      cx,
      pegHeight / 2,
      cz,
      [leanZ, 0, leanX]
    );
    attachInk(mesh, geometry, kit, (geomSeed += 9));

    // Chiseled pale timber cap on each stake.
    const capGeo = createSketchBox(0.05, 0.026, 0.05, {
      seed: (geomSeed += 11),
      amplitude: 0.004,
      frequency: 7,
      lockBottom: false,
      widthSegments: 2,
      heightSegments: 1,
      depthSegments: 2,
    });
    const cap = addSketchMesh(
      group,
      capGeo,
      kit.quoin,
      cx + Math.sin(leanX) * pegHeight,
      pegHeight + 0.004,
      cz - Math.sin(leanZ) * pegHeight,
      [0, range(rng, -0.3, 0.3), 0]
    );
    attachInk(cap, capGeo, kit, (geomSeed += 5));
    pegTops.push(
      new THREE.Vector3(
        cx + Math.sin(leanX) * pegHeight * 0.82,
        pegHeight * 0.82,
        cz - Math.sin(leanZ) * pegHeight * 0.82
      )
    );
  }

  // Twine line looped around the four corner stakes.
  for (let i = 0; i < pegTops.length; i += 1) {
    const a = pegTops[i]!;
    const b = pegTops[(i + 1) % pegTops.length]!;
    addCylinderBetween(
      group,
      kit,
      a,
      b,
      0.006,
      kit.darkTimber,
      (geomSeed += 23)
    );
  }

  // Stacked lumber waiting beside the foundation.
  addLumberPile(
    group,
    kit,
    seed + 211,
    -bounds.width / 2 - 0.14,
    bounds.depth / 2 + 0.2,
    0.92
  );

  return group;
}

/**
 * Mid-construction scaffolding: crooked timber poles, ledger rails, two plank
 * walkways along the front/right facades, a leaning ladder and a lumber pile.
 */
export function addScaffolding(
  parent: THREE.Group,
  kit: VillageMaterialKit,
  bounds: StateBounds,
  seed: number
): THREE.Group {
  const rng = createRng(seed);
  const group = new THREE.Group();
  group.name = "scaffolding";
  parent.add(group);

  const halfW = bounds.width / 2;
  const halfD = bounds.depth / 2;
  const poleTop = Math.max(
    bounds.groundHeight + 0.55,
    bounds.totalHeight * 0.86
  );
  const frontZ = halfD + 0.19;
  const rightX = halfW + 0.19;

  let geomSeed = seed + 71;

  const addPole = (x: number, z: number, height: number): void => {
    const geometry = createSketchCylinder(
      range(rng, 0.02, 0.027),
      range(rng, 0.031, 0.039),
      height,
      7,
      4,
      {
        seed: (geomSeed += 19),
        amplitude: 0.008,
        frequency: 5,
      }
    );
    const mesh = addSketchMesh(
      group,
      geometry,
      kit.oak,
      x,
      height / 2,
      z,
      [range(rng, -0.028, 0.028), 0, range(rng, -0.028, 0.028)]
    );
    attachInk(mesh, geometry, kit, (geomSeed += 7));
  };

  // Front facade poles.
  const frontPoleXs = [-halfW - 0.07, 0, halfW + 0.07];
  for (const px of frontPoleXs) {
    addPole(px, frontZ, poleTop + range(rng, -0.08, 0.05));
  }
  // Right facade poles.
  const rightPoleZs = [-halfD - 0.06, 0.02, halfD + 0.06];
  for (const pz of rightPoleZs) {
    addPole(rightX, pz, poleTop + range(rng, -0.07, 0.06));
  }

  // Horizontal ledger rails tying the poles together.
  const frontRailLevels = [0.34, poleTop * 0.58, poleTop * 0.86];
  for (const level of frontRailLevels) {
    const beamGeo = createSketchBox(
      bounds.width + 0.32,
      0.042,
      0.058,
      {
        seed: (geomSeed += 13),
        amplitude: 0.006,
        frequency: 5,
        lockBottom: false,
        widthSegments: 4,
        heightSegments: 1,
        depthSegments: 1,
      }
    );
    const beam = addSketchMesh(
      group,
      beamGeo,
      kit.darkTimber,
      0,
      level,
      frontZ + 0.04,
      [0, range(rng, -0.02, 0.02), range(rng, -0.025, 0.025)]
    );
    attachInk(beam, beamGeo, kit, (geomSeed += 9));
  }
  const sideRailLevels = [0.44, poleTop * 0.64, poleTop * 0.9];
  for (const level of sideRailLevels) {
    const beamGeo = createSketchBox(
      0.058,
      0.042,
      bounds.depth + 0.26,
      {
        seed: (geomSeed += 13),
        amplitude: 0.006,
        frequency: 5,
        lockBottom: false,
        widthSegments: 1,
        heightSegments: 1,
        depthSegments: 4,
      }
    );
    const beam = addSketchMesh(
      group,
      beamGeo,
      kit.darkTimber,
      rightX + 0.04,
      level,
      0,
      [range(rng, -0.025, 0.025), 0, range(rng, -0.02, 0.02)]
    );
    attachInk(beam, beamGeo, kit, (geomSeed += 9));
  }

  // Two plank walkways: front facade at lower stage, right facade slightly higher.
  const frontDeckY = Math.min(poleTop - 0.2, bounds.groundHeight + 0.26);
  const frontDeckGeo = createSketchPlank(
    bounds.width + 0.27,
    0.036,
    0.17,
    (geomSeed += 29)
  );
  const frontDeck = addSketchMesh(
    group,
    frontDeckGeo,
    kit.oak,
    0,
    frontDeckY,
    halfD + 0.1,
    [0, range(rng, -0.015, 0.015), 0]
  );
  attachInk(frontDeck, frontDeckGeo, kit, (geomSeed += 11));

  const rightDeckY = Math.min(poleTop - 0.16, bounds.groundHeight + 0.44);
  const rightDeckGeo = createSketchPlank(
    bounds.depth + 0.24,
    0.036,
    0.16,
    (geomSeed += 31)
  );
  const rightDeck = addSketchMesh(
    group,
    rightDeckGeo,
    kit.oak,
    halfW + 0.1,
    rightDeckY,
    0,
    [0, Math.PI / 2 + range(rng, -0.02, 0.02), 0]
  );
  attachInk(rightDeck, rightDeckGeo, kit, (geomSeed += 11));

  // Leaning timber ladder propped against the front-right facade.
  const ladderHeight = Math.max(0.85, poleTop * 0.88);
  const ladder = new THREE.Group();
  ladder.name = "scaffolding-ladder";
  ladder.position.set(halfW - 0.24, 0, halfD + 0.43);
  ladder.rotation.x = -0.3;
  ladder.rotation.z = 0.025;
  group.add(ladder);

  for (const side of [-1, 1]) {
    const railGeo = createSketchBox(0.036, ladderHeight, 0.045, {
      seed: (geomSeed += 17),
      amplitude: 0.005,
      frequency: 5,
      lockBottom: false,
      widthSegments: 1,
      heightSegments: 4,
      depthSegments: 1,
    });
    const rail = addSketchMesh(
      ladder,
      railGeo,
      kit.oak,
      side * 0.088,
      ladderHeight / 2,
      0
    );
    attachInk(rail, railGeo, kit, (geomSeed += 7));
  }
  const rungCount = 6;
  for (let i = 0; i < rungCount; i += 1) {
    const ry = 0.16 + (i * (ladderHeight - 0.28)) / (rungCount - 1);
    const rungGeo = createSketchCylinder(0.014, 0.016, 0.24, 6, 1, {
      seed: (geomSeed += 7),
      amplitude: 0.003,
      frequency: 7,
    });
    const rung = addSketchMesh(
      ladder,
      rungGeo,
      kit.darkTimber,
      0,
      ry,
      0,
      [0, 0, Math.PI / 2]
    );
    attachInk(rung, rungGeo, kit, (geomSeed += 5));
  }

  // Small stacked lumber pile beside the base.
  addLumberPile(
    group,
    kit,
    seed + 307,
    -halfW - 0.3,
    0.04,
    0.82
  );

  return group;
}

/**
 * Ruined-state dressing: jagged broken stone wall caps at `groundHeight`,
 * scattered fallen rubble and mossy sage/wildflower tufts rooted on the
 * remaining wall tops and corners.
 */
export function addRubbleAndOvergrowth(
  parent: THREE.Group,
  kit: VillageMaterialKit,
  bounds: StateBounds,
  seed: number
): THREE.Group {
  const rng = createRng(seed);
  const group = new THREE.Group();
  group.name = "rubble-overgrowth";
  parent.add(group);

  const halfW = bounds.width / 2;
  const halfD = bounds.depth / 2;
  const topY = bounds.groundHeight;
  let geomSeed = seed + 89;

  const addStoneBlock = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rot?: readonly [number, number, number]
  ): void => {
    const geometry = createSketchBox(w, h, d, {
      seed: (geomSeed += 17),
      amplitude: 0.008,
      frequency: 5.5,
      lockBottom: false,
      widthSegments: 2,
      heightSegments: 2,
      depthSegments: 2,
    });
    const material = rng() < 0.3 ? kit.quoin : kit.stone;
    const mesh = addSketchMesh(group, geometry, material, x, y, z, rot);
    attachInk(mesh, geometry, kit, (geomSeed += 11));
  };

  // Jagged, staggered broken-stone wall caps around all four ground edges.
  const capEdge = (alongX: boolean, sign: number): void => {
    const span = alongX ? bounds.width : bounds.depth;
    const fixed =
      sign * ((alongX ? halfD : halfW) - 0.025);
    let cursor = -span / 2;
    while (cursor < span / 2 - 0.02) {
      const blockLen = range(rng, 0.095, 0.195);
      const gap = rng() < 0.16 ? range(rng, 0.045, 0.09) : 0.01;
      const center = Math.min(span / 2, cursor + blockLen / 2);
      const h = rng() < 0.2 ? range(rng, 0.12, 0.17) : range(rng, 0.05, 0.105);
      const thickness = range(rng, 0.105, 0.14);
      const jitter = range(rng, -0.022, 0.022);
      const rotY = range(rng, -0.09, 0.09);
      if (alongX) {
        addStoneBlock(
          center,
          topY + h / 2 - 0.012,
          fixed + jitter,
          blockLen,
          h,
          thickness,
          [0, rotY, range(rng, -0.03, 0.03)]
        );
      } else {
        addStoneBlock(
          fixed + jitter,
          topY + h / 2 - 0.012,
          center,
          thickness,
          h,
          blockLen,
          [range(rng, -0.03, 0.03), rotY, 0]
        );
      }
      cursor += blockLen + gap;
    }
  };
  capEdge(true, 1);
  capEdge(true, -1);
  capEdge(false, 1);
  capEdge(false, -1);

  // 10-14 fallen rubble blocks scattered around the base.
  const rubbleCount = 10 + Math.floor(rng() * 5);
  for (let i = 0; i < rubbleCount; i += 1) {
    const angle = (i / rubbleCount) * Math.PI * 2 + range(rng, -0.35, 0.35);
    const radialX = halfW + range(rng, 0.18, 0.5);
    const radialZ = halfD + range(rng, 0.18, 0.5);
    const rx = Math.cos(angle) * radialX;
    const rz = Math.sin(angle) * radialZ;
    const w = range(rng, 0.06, 0.15);
    const h = range(rng, 0.045, 0.105);
    const d = range(rng, 0.055, 0.135);
    addStoneBlock(
      rx,
      h / 2 + 0.006,
      rz,
      w,
      h,
      d,
      [
        range(rng, -0.35, 0.35),
        range(rng, 0, Math.PI),
        range(rng, -0.35, 0.35),
      ]
    );
  }

  // 6-8 mossy sage + wildflower tufts growing over wall tops and corners.
  const tuftCount = 6 + Math.floor(rng() * 3);
  const leafGeo = wobbleGeometry(new THREE.IcosahedronGeometry(0.03, 1), {
    amplitude: 0.004,
    frequency: 8,
    seed: seed + 401,
  });
  const blossomGeo = new THREE.IcosahedronGeometry(0.014, 1);

  const tuftSpots: Array<{ x: number; z: number }> = [
    { x: -halfW + 0.02, z: -halfD + 0.02 },
    { x: halfW - 0.02, z: -halfD + 0.02 },
    { x: halfW - 0.02, z: halfD - 0.02 },
    { x: -halfW + 0.02, z: halfD - 0.02 },
  ];
  while (tuftSpots.length < tuftCount) {
    const edge = Math.floor(rng() * 4) % 4;
    const t = range(rng, -0.78, 0.78);
    if (edge === 0) {
      tuftSpots.push({ x: t * halfW, z: -halfD + 0.03 });
    } else if (edge === 1) {
      tuftSpots.push({ x: t * halfW, z: halfD - 0.03 });
    } else if (edge === 2) {
      tuftSpots.push({ x: -halfW + 0.03, z: t * halfD });
    } else {
      tuftSpots.push({ x: halfW - 0.03, z: t * halfD });
    }
  }

  const leafOffsets: Array<[number, number, number, number]> = [
    [0, 0.04, 0, 1.0],
    [0.038, 0.028, 0.014, 0.82],
    [-0.036, 0.03, -0.01, 0.86],
    [0.01, 0.034, -0.038, 0.78],
    [-0.008, 0.03, 0.036, 0.8],
    [0.026, 0.046, 0.024, 0.66],
    [-0.024, 0.045, -0.02, 0.62],
  ];

  for (let i = 0; i < tuftSpots.length; i += 1) {
    const spot = tuftSpots[i]!;
    const tuft = new THREE.Group();
    tuft.name = "rubble-shrub-tuft";
    tuft.position.set(
      spot.x + range(rng, -0.025, 0.025),
      topY + range(rng, 0.045, 0.085),
      spot.z + range(rng, -0.025, 0.025)
    );
    tuft.scale.setScalar(range(rng, 0.78, 1.14));
    group.add(tuft);

    for (const [ox, oy, oz, sc] of leafOffsets) {
      const leaf = new THREE.Mesh(leafGeo, kit.sage);
      leaf.position.set(ox, oy, oz);
      leaf.scale.set(sc, sc * 1.12, sc);
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      tuft.add(leaf);
    }

    const ink = attachInk(tuft, leafGeo, kit, (geomSeed += 13), 22);
    ink.position.set(0, 0.04, 0);

    if (i % 2 === 0 || rng() < 0.5) {
      const bloomMaterial = i % 2 === 0 ? kit.ridge : kit.quoin;
      const blossoms: Array<[number, number, number]> = [
        [0.012, 0.088, 0.01],
        [-0.034, 0.068, 0.02],
        [0.032, 0.066, -0.02],
      ];
      const bloomCount = 2 + (i % 2);
      for (let b = 0; b < bloomCount; b += 1) {
        const [fx, fy, fz] = blossoms[b % blossoms.length]!;
        const blossom = new THREE.Mesh(blossomGeo, bloomMaterial);
        blossom.position.set(fx, fy, fz);
        blossom.castShadow = true;
        tuft.add(blossom);
      }
    }
  }

  return group;
}

interface FlameTongue {
  group: THREE.Group;
  baseX: number;
  baseY: number;
  baseZ: number;
  baseScale: number;
  phase: number;
  swaySpeed: number;
  flickerSpeed: number;
}

interface FireSmokePuff {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  lateral: number;
  sway: number;
}

/**
 * Dynamic fire overlay for the `burning` state: layered watercolor flame
 * tongues emerging from the roof and windows, plus rising charcoal-umber
 * smoke puffs that drift upward and fade.
 */
export function createFireOverlay(
  bounds: StateBounds,
  seed: number
): FireOverlayInstance {
  const rng = createRng(seed);
  const group = new THREE.Group();
  group.name = "fire-overlay";
  // Static batching must leave every animated descendant untouched.
  group.userData.dynamic = true;

  const coneGeo = new THREE.ConeGeometry(1, 1, 7, 1, false);
  const outerMaterial = new THREE.MeshStandardMaterial({
    color: "#d9542b",
    emissive: "#c43a1a",
    emissiveIntensity: 0.55,
    roughness: 1,
    metalness: 0,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const amberMaterial = new THREE.MeshStandardMaterial({
    color: "#f08b36",
    emissive: "#e46d1c",
    emissiveIntensity: 0.7,
    roughness: 1,
    metalness: 0,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
  });
  const goldMaterial = new THREE.MeshStandardMaterial({
    color: "#ffd36a",
    emissive: "#ffc247",
    emissiveIntensity: 0.92,
    roughness: 1,
    metalness: 0,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });

  const halfW = bounds.width / 2;
  const halfD = bounds.depth / 2;

  const flameSites: Array<[number, number, number, number]> = [
    [-halfW * 0.5, bounds.totalHeight * 0.82, halfD * 0.3, 1.05],
    [0, bounds.totalHeight * 0.95, 0, 1.25],
    [halfW * 0.52, bounds.totalHeight * 0.79, -halfD * 0.28, 1.02],
    [halfW * 0.66, bounds.totalHeight * 0.66, -halfD * 0.46, 0.84],
    [-halfW * 0.52, bounds.groundHeight + 0.2, halfD + 0.07, 0.56],
    [halfW * 0.38, bounds.groundHeight + 0.56, halfD + 0.04, 0.62],
    [halfW + 0.04, bounds.groundHeight + 0.22, 0, 0.55],
  ];

  const flameTongues: FlameTongue[] = [];
  flameSites.forEach((site, index) => {
    const [sx, sy, sz, siteScale] = site;
    const tongue = new THREE.Group();
    tongue.name = "flame-tongue";
    tongue.position.set(sx, sy, sz);
    const baseScale = siteScale * range(rng, 0.86, 1.14);
    tongue.scale.setScalar(baseScale);
    group.add(tongue);

    const layers: Array<{
      material: THREE.MeshStandardMaterial;
      r: number;
      h: number;
      y: number;
      z: number;
    }> = [
      { material: outerMaterial, r: 0.1, h: 0.37, y: 0.185, z: 0 },
      { material: amberMaterial, r: 0.066, h: 0.27, y: 0.135, z: 0.018 },
      { material: goldMaterial, r: 0.036, h: 0.165, y: 0.083, z: 0.03 },
    ];
    for (const layer of layers) {
      const mesh = new THREE.Mesh(coneGeo, layer.material);
      mesh.position.set(0, layer.y, layer.z);
      mesh.scale.set(layer.r, layer.h, layer.r);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      tongue.add(mesh);
    }

    flameTongues.push({
      group: tongue,
      baseX: sx,
      baseY: sy,
      baseZ: sz,
      baseScale,
      phase: index * 1.37 + rng() * 0.8,
      swaySpeed: range(rng, 3.4, 5.2),
      flickerSpeed: range(rng, 6.5, 10.5),
    });
  });

  // Six charcoal-umber smoke puffs rising from the burning roof.
  const smokeGeo = new THREE.SphereGeometry(1, 9, 7);
  const smokeCount = 6;
  const smokePuffs: FireSmokePuff[] = [];
  for (let i = 0; i < smokeCount; i += 1) {
    const material = new THREE.MeshStandardMaterial({
      color: i % 2 === 0 ? "#3b3430" : "#4a403a",
      emissive: "#272220",
      emissiveIntensity: 0.06,
      roughness: 1,
      metalness: 0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(smokeGeo, material);
    mesh.name = "fire-smoke-puff";
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    const baseX = range(rng, -halfW * 0.7, halfW * 0.7);
    const baseY = bounds.totalHeight * range(rng, 0.82, 0.94);
    const baseZ = range(rng, -halfD * 0.45, halfD * 0.45);
    mesh.position.set(baseX, baseY, baseZ);
    mesh.scale.setScalar(0.04);
    mesh.visible = false;
    group.add(mesh);
    smokePuffs.push({
      mesh,
      material,
      baseX,
      baseY,
      baseZ,
      phase: i / smokeCount,
      lateral: (i % 2 === 0 ? 1 : -1) * (0.055 + i * 0.014),
      sway: 0.5 + i * 0.41,
    });
  }

  const riseSpan = Math.max(0.4, bounds.totalHeight * 0.44);

  const update = (elapsed: number): void => {
    const time = Number.isFinite(elapsed) ? elapsed : 0;

    for (const tongue of flameTongues) {
      const flicker =
        1 +
        Math.sin(time * tongue.flickerSpeed + tongue.phase) * 0.17 +
        Math.sin(time * tongue.flickerSpeed * 1.9 + tongue.phase * 1.7) * 0.09;
      const widthPulse =
        0.92 + Math.sin(time * tongue.flickerSpeed * 1.3 + tongue.phase) * 0.12;
      tongue.group.scale.set(
        tongue.baseScale * widthPulse,
        tongue.baseScale * Math.max(0.55, flicker),
        tongue.baseScale * widthPulse
      );
      tongue.group.rotation.z =
        Math.sin(time * tongue.swaySpeed + tongue.phase) * 0.16;
      tongue.group.rotation.x =
        Math.cos(time * tongue.swaySpeed * 0.72 + tongue.phase * 1.3) * 0.09;
      tongue.group.position.x =
        tongue.baseX +
        Math.sin(time * tongue.swaySpeed * 0.6 + tongue.phase) * 0.012;
      tongue.group.position.y = tongue.baseY;
      tongue.group.position.z = tongue.baseZ;
    }

    for (const puff of smokePuffs) {
      const t = (time * 0.19 + puff.phase) % 1;
      const rise = t * riseSpan;
      const drift = Math.pow(t, 1.35);
      puff.mesh.position.set(
        puff.baseX +
          Math.sin(time * 0.7 + puff.sway) * 0.04 * t +
          puff.lateral * drift,
        puff.baseY + rise,
        puff.baseZ +
          Math.cos(time * 0.55 + puff.sway * 1.2) * 0.03 * t -
          drift * 0.04
      );
      const scale =
        0.04 +
        Math.sin(Math.min(1, t * 1.4) * Math.PI * 0.5) * 0.075 +
        t * 0.085;
      puff.mesh.scale.setScalar(scale);
      const fade = smoothstep(0, 0.15, t) * (1 - smoothstep(0.55, 1, t));
      puff.material.opacity = fade * 0.5;
      puff.mesh.visible = fade > 0.01;
    }
  };

  const dispose = (): void => {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    group.traverse((obj) => {
      const meshLike = obj as THREE.Mesh & {
        geometry?: THREE.BufferGeometry;
        material?: THREE.Material | THREE.Material[];
      };
      if (meshLike.geometry) geometries.add(meshLike.geometry);
      const material = meshLike.material;
      if (Array.isArray(material)) {
        for (const entry of material) materials.add(entry);
      } else if (material) {
        materials.add(material);
      }
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    group.clear();
  };

  update(0);

  return { group, update, dispose };
}
