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

import type {
  BuildingLifecycleState,
  BuildingWear,
} from "./buildingRegistry";

export type {
  BuildingLifecycleState,
  BuildingWear,
} from "./buildingRegistry";

export interface StateBounds {
  width: number;
  depth: number;
  groundHeight: number;
  totalHeight: number;
}

export interface WearDressingOptions {
  season?: "bloom" | "high_water" | "winter";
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
): THREE.Mesh {
  const ink = createInkEdges(geometry, {
    seed,
    thresholdAngle,
  });
  const tempMaterial = ink.material as THREE.Material;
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
/** Lifecycle dressing is temporary and fine-grained; keep it out of the shadow pass. */
function disableOverlayCastShadows(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh === true) mesh.castShadow = false;
  });
}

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

  disableOverlayCastShadows(group);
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

  disableOverlayCastShadows(group);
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

/**
 * Deterministic wear dressing driven by simulation state: moss/ivy and
 * wildflowers for overgrowth, fallen chips for age, and soot patches after
 * fire history. All parts reuse the shared kit materials and create no meshes
 * when wear values are near zero so fresh buildings keep the current look.
 */
export function addWearDressing(
  parent: THREE.Group,
  kit: VillageMaterialKit,
  bounds: StateBounds,
  wear: BuildingWear,
  seed: number,
  options: WearDressingOptions = {}
): THREE.Group {
  const group = new THREE.Group();
  group.name = "building-wear";
  parent.add(group);

  const age = clamp01(wear.age ?? 0);
  const scorch = clamp01(wear.scorch ?? 0);
  const overgrowth = clamp01(wear.overgrowth ?? 0);
  const season = options.season ?? "bloom";
  if (age < 0.08 && scorch < 0.06 && overgrowth < 0.06) return group;

  const rng = createRng(seed ^ 0x51e7);
  const halfW = bounds.width / 2;
  const halfD = bounds.depth / 2;
  const baseY = 0.008;

  // --- Overgrowth: mossy sage tufts, creeping ivy and wildflower dots ------
  if (overgrowth >= 0.06) {
    const tuftCount = Math.max(1, Math.min(7, Math.round(overgrowth * 7)));
    const leafGeo = wobbleGeometry(new THREE.IcosahedronGeometry(0.03, 1), {
      amplitude: 0.004,
      frequency: 8,
      seed: seed + 401,
    });
    const blossomGeo = new THREE.IcosahedronGeometry(0.014, 1);
    const leafOffsets: Array<[number, number, number, number]> = [
      [0, 0.04, 0, 1.0],
      [0.038, 0.028, 0.014, 0.82],
      [-0.036, 0.03, -0.01, 0.86],
      [0.01, 0.034, -0.038, 0.78],
      [-0.008, 0.03, 0.036, 0.8],
      [0.026, 0.046, 0.024, 0.66],
      [-0.024, 0.045, -0.02, 0.62],
    ];
    const blossomCount =
      season === "winter"
        ? 0
        : Math.max(0, Math.round(overgrowth * (season === "high_water" ? 2 : 4)));
    for (let i = 0; i < tuftCount; i += 1) {
      const angle =
        (i / tuftCount) * Math.PI * 2 + (rng() - 0.5) * 0.7 + overgrowth * 0.4;
      const radialX = halfW + 0.03 + rng() * 0.06;
      const radialZ = halfD + 0.03 + rng() * 0.06;
      const tuft = new THREE.Group();
      tuft.name = "wear-tuft";
      tuft.position.set(
        Math.cos(angle) * radialX,
        baseY,
        Math.sin(angle) * radialZ
      );
      tuft.scale.setScalar(
        0.62 + overgrowth * 0.62 + rng() * 0.18
      );
      group.add(tuft);
      for (const [ox, oy, oz, sc] of leafOffsets) {
        const leaf = new THREE.Mesh(
          leafGeo,
          i % 3 === 0 ? kit.grass : kit.sage
        );
        leaf.position.set(ox, oy, oz);
        leaf.scale.set(sc, sc * 1.12, sc);
        leaf.castShadow = true;
        leaf.receiveShadow = true;
        tuft.add(leaf);
      }
      if (blossomCount > 0) {
        const blossomOffsets: Array<[number, number, number]> = [
          [0.012, 0.088, 0.01],
          [-0.034, 0.068, 0.02],
          [0.032, 0.066, -0.02],
        ];
        const count = 1 + ((i + Math.floor(rng() * 2)) % blossomCount);
        for (let b = 0; b < count; b += 1) {
          const [fx, fy, fz] =
            blossomOffsets[(i + b) % blossomOffsets.length]!;
          const blossom = new THREE.Mesh(
            blossomGeo,
            (i + b) % 2 === 0 ? kit.thatchRoof : kit.ridge
          );
          blossom.position.set(fx, fy, fz);
          tuft.add(blossom);
        }
      }
    }

    // Creeping ivy patches climbing the lower wall faces.
    if (overgrowth >= 0.45) {
      const ivyCount = 2 + Math.floor(overgrowth * 3);
      const ivyGeo = wobbleGeometry(new THREE.IcosahedronGeometry(0.05, 1), {
        amplitude: 0.01,
        frequency: 6,
        seed: seed + 419,
      });
      for (let i = 0; i < ivyCount; i += 1) {
        const angle = (i / ivyCount) * Math.PI * 2 + rng() * 0.8;
        const height =
          bounds.groundHeight +
          0.08 +
          rng() * Math.max(0.08, bounds.totalHeight * 0.3);
        const ivy = new THREE.Mesh(ivyGeo, kit.sage);
        ivy.name = "wear-ivy";
        ivy.position.set(
          Math.cos(angle) * (halfW + 0.012),
          height,
          Math.sin(angle) * (halfD + 0.012)
        );
        ivy.rotation.set(
          (rng() - 0.5) * 0.4,
          angle,
          (rng() - 0.5) * 0.4
        );
        ivy.scale.set(
          0.85 + overgrowth * 0.5,
          0.6 + rng() * 0.7,
          0.28
        );
        ivy.castShadow = true;
        ivy.receiveShadow = true;
        group.add(ivy);
      }
    }
  }

  // --- Age: fallen roof chips / weathered stone debris at the foot ---------
  if (age >= 0.3) {
    const chipCount = Math.max(1, Math.min(4, Math.round(age * 4)));
    for (let i = 0; i < chipCount; i += 1) {
      const angle = i * 2.399963 + rng() * 0.9;
      const chip = new THREE.Mesh(
        createSketchBox(
          0.09 + rng() * 0.07,
          0.026,
          0.07 + rng() * 0.05,
          {
            seed: seed + 521 + i * 13,
            amplitude: 0.006,
            frequency: 6,
            lockBottom: false,
          }
        ),
        i % 2 === 0 ? kit.terracottaRoof : kit.stone
      );
      chip.name = "wear-chip";
      chip.position.set(
        Math.cos(angle) * (halfW + 0.1 + rng() * 0.16),
        0.02 + rng() * 0.012,
        Math.sin(angle) * (halfD + 0.1 + rng() * 0.16)
      );
      chip.rotation.set(
        (rng() - 0.5) * 0.3,
        rng() * Math.PI,
        (rng() - 0.5) * 0.25
      );
      chip.castShadow = true;
      chip.receiveShadow = true;
      group.add(chip);
    }
  }

  // --- Scorch/soot: dark charred patches smeared over roof and upper walls --
  if (scorch >= 0.08) {
    const sootCount = Math.max(1, Math.min(5, Math.ceil(scorch * 5)));
    const sootGeo = wobbleGeometry(new THREE.IcosahedronGeometry(0.05, 1), {
      amplitude: 0.012,
      frequency: 5,
      seed: seed + 601,
    });
    for (let i = 0; i < sootCount; i += 1) {
      const angle = (i / sootCount) * Math.PI * 2 + rng() * 1.1;
      const height =
        bounds.groundHeight +
        bounds.totalHeight *
          (0.42 + (i % 3) * 0.16 + rng() * 0.08);
      const soot = new THREE.Mesh(sootGeo, kit.iron);
      soot.name = "wear-soot";
      soot.position.set(
        Math.cos(angle) * (halfW + 0.006),
        Math.min(
          bounds.totalHeight * 0.94,
          Math.max(bounds.groundHeight + 0.12, height)
        ),
        Math.sin(angle) * (halfD + 0.006)
      );
      soot.rotation.set(
        (rng() - 0.5) * 0.35,
        angle,
        (rng() - 0.5) * 0.35
      );
      const spread = 0.85 + scorch * 0.75 + rng() * 0.35;
      soot.scale.set(spread * 1.35, spread * 1.05, 0.28);
      soot.castShadow = false;
      soot.receiveShadow = false;
      group.add(soot);
    }
  }

  disableOverlayCastShadows(group);
  return group;
}

interface FlameStroke {
  mesh: THREE.Mesh;
  baseY: number;
  baseX: number;
  baseZ: number;
  baseRotZ: number;
  baseRotX: number;
  baseScaleX: number;
  baseScaleY: number;
  phase: number;
  speed: number;
}

interface FlameBlob {
  group: THREE.Group;
  baseX: number;
  baseY: number;
  baseZ: number;
  baseScale: number;
  phase: number;
  swaySpeed: number;
  flickerSpeed: number;
  strokes: FlameStroke[];
}

interface FireSmokePuff {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  lateral: number;
  sway: number;
}

const FIRE_MODE_BLOB = 0;
const FIRE_MODE_STROKE = 1;
const FIRE_MODE_GLOW = 2;
const FIRE_MODE_SMOKE = 3;

const FIRE_VERTEX_SHADER = /* glsl */ `
varying vec2 vFireUv;
varying vec3 vFireNormal;
varying vec3 vFireView;

void main() {
  vFireUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vFireNormal = normalize(normalMatrix * normal);
  vFireView = normalize(-mvPosition.xyz);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const FIRE_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uSeed;
uniform float uSoftness;
uniform float uMode;

varying vec2 vFireUv;
varying vec3 vFireNormal;
varying vec3 vFireView;

float fireHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float fireNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = fireHash(i);
  float b = fireHash(i + vec2(1.0, 0.0));
  float c = fireHash(i + vec2(0.0, 1.0));
  float d = fireHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void main() {
  float alpha;
  if (uMode > 1.5 && uMode < 2.5) {
    // Soft radial warm ground wash: feathered edge with a hint of pooled
    // watercolor pigment rather than a hard painted disc.
    vec2 p = vFireUv * 2.0 - 1.0;
    float radial = length(p);
    float grain = fireNoise(vFireUv * 3.5 + vec2(uSeed, uSeed * 0.7)) - 0.5;
    alpha = 1.0 - smoothstep(0.08, 0.86, radial + grain * 0.14);
    alpha *= alpha;
  } else {
    // Feather every flame/smoke silhouette toward the camera-facing edge so
    // unlit shapes read as translucent watercolor washes, not graphic ovals.
    float facing = abs(dot(normalize(vFireNormal), normalize(vFireView)));
    float edge = smoothstep(-0.05, uSoftness, facing);
    vec2 noiseUv = vFireUv * vec2(4.5, 6.5) + vec2(uSeed, uSeed * 0.37);
    noiseUv.y += uTime * 0.06;
    float wash = fireNoise(noiseUv) * 0.62 + fireNoise(noiseUv * 2.1 + 3.1) * 0.38;
    alpha = edge * (0.62 + wash * 0.38);
    if (uMode > 0.5 && uMode < 1.5) {
      // Upward brush stroke: fuller at the base, feathered into the rising tip.
      float body = mix(0.6, 1.0, smoothstep(0.04, 0.42, vFireUv.y));
      float tip = 1.0 - smoothstep(0.72, 1.0, vFireUv.y) * 0.72;
      alpha *= body * tip;
    }
  }
  if (alpha < 0.012) discard;
  gl_FragColor = vec4(uColor, alpha * uOpacity);
}
`;

function makePaintedFireMaterial(
  color: string,
  opacity: number,
  mode: number,
  softness: number,
  seed: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
      uSeed: { value: seed },
      uSoftness: { value: softness },
      uMode: { value: mode },
    },
    vertexShader: FIRE_VERTEX_SHADER,
    fragmentShader: FIRE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

/**
 * Unit-height watercolor flame tongue: bulbous at the base and tapering to a
 * curving painted tip, with an asymmetric bend so repeated flames never read
 * as symmetric ovals.
 */
function createFlameTongueGeometry(seed: number): THREE.BufferGeometry {
  const rng = createRng(seed);
  const profile: Array<[number, number]> = [
    [0.0, 0.0],
    [0.18, 0.05],
    [0.26, 0.16],
    [0.24, 0.32],
    [0.185, 0.5],
    [0.12, 0.68],
    [0.062, 0.84],
    [0.018, 0.95],
    [0.0, 1.0],
  ];
  const points = profile.map(
    ([radius, y]) => new THREE.Vector2(radius, y)
  );
  const geo = new THREE.LatheGeometry(points, 10);
  const bendX = range(rng, -0.26, 0.26);
  const bendZ = range(rng, -0.18, 0.18);
  const phase = range(rng, 0, Math.PI * 2);
  const position = geo.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const t = clamp01(y);
    const tip = t * t;
    const lean = Math.sin(t * 2.4 + phase) * 0.05 * t;
    const widthScale = 1 - t * 0.16;
    position.setXYZ(
      i,
      x * widthScale + bendX * tip + lean,
      y,
      z * (0.78 - t * 0.16) + bendZ * tip
    );
  }
  position.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Dynamic fire overlay for the `burning` state: feathered unlit watercolor
 * flame shapes, upward painted brush strokes, a soft warm ground wash, and
 * low-opacity drifting smoke wisps. No dynamic lights.
 */
export function createFireOverlay(
  bounds: StateBounds,
  seed: number
): FireOverlayInstance {
  const rng = createRng(seed);
  const group = new THREE.Group();
  group.name = "fire-overlay";
  group.userData.dynamic = true;

  const flameGeos = [
    createFlameTongueGeometry(seed + 11),
    createFlameTongueGeometry(seed + 113),
    createFlameTongueGeometry(seed + 239),
  ];
  const strokeGeo = new THREE.ConeGeometry(1, 1, 7, 1, false);
  const discGeo = new THREE.CircleGeometry(1, 24);
  discGeo.rotateX(-Math.PI / 2);

  const outerMaterial = makePaintedFireMaterial(
    "#c54424",
    0.82,
    FIRE_MODE_BLOB,
    0.62,
    seed * 0.013
  );
  const amberMaterial = makePaintedFireMaterial(
    "#f0802a",
    0.88,
    FIRE_MODE_BLOB,
    0.56,
    seed * 0.017 + 2.1
  );
  const goldMaterial = makePaintedFireMaterial(
    "#ffe18c",
    0.94,
    FIRE_MODE_BLOB,
    0.5,
    seed * 0.019 + 4.7
  );
  const strokeMaterial = makePaintedFireMaterial(
    "#ffc76a",
    0.78,
    FIRE_MODE_STROKE,
    0.44,
    seed * 0.011 + 1.3
  );
  const emberStrokeMaterial = makePaintedFireMaterial(
    "#df622d",
    0.68,
    FIRE_MODE_STROKE,
    0.42,
    seed * 0.023 + 6.1
  );
  const glowMaterial = makePaintedFireMaterial(
    "#f2a65a",
    0.3,
    FIRE_MODE_GLOW,
    0.82,
    seed * 0.009
  );
  const flameMaterials = [
    outerMaterial,
    amberMaterial,
    goldMaterial,
    strokeMaterial,
    emberStrokeMaterial,
    glowMaterial,
  ];

  const glow = new THREE.Mesh(discGeo, glowMaterial);
  glow.name = "fire-glow-disc";
  glow.position.y = Math.max(0.025, bounds.groundHeight * 0.12);
  glow.scale.setScalar(Math.max(bounds.width, bounds.depth) * 1.04);
  glow.castShadow = false;
  glow.receiveShadow = false;
  group.add(glow);

  const halfW = bounds.width / 2;
  const halfD = bounds.depth / 2;
  // Roofs overhang the walls, so anchor roof flames to the wider roof envelope
  // instead of the wall footprint (which would bury them inside the roof).
  const roofHalfW = Math.max(halfW, bounds.width * 0.62);
  const roofHalfD = Math.max(halfD, bounds.depth * 0.65);

  // A fire front licking up the roof ridge, front slope and eaves rather than
  // isolated embers floating over the building.
  const flameSites: Array<[number, number, number, number]> = [
    [-roofHalfW * 0.78, bounds.totalHeight * 0.92, 0.02, 0.42],
    [-roofHalfW * 0.36, bounds.totalHeight * 0.89, -0.02, 0.58],
    [0, bounds.totalHeight * 0.9, 0.04, 0.72],
    [roofHalfW * 0.36, bounds.totalHeight * 0.9, -0.03, 0.56],
    [roofHalfW * 0.76, bounds.totalHeight * 0.92, 0.02, 0.44],
    [-roofHalfW * 0.44, bounds.totalHeight * 0.7, roofHalfD * 0.78, 0.46],
    [roofHalfW * 0.26, bounds.totalHeight * 0.63, roofHalfD * 0.94, 0.4],
    [roofHalfW * 0.74, bounds.totalHeight * 0.68, -roofHalfD * 0.45, 0.38],
    [-halfW * 0.62, bounds.groundHeight + 0.14, halfD + 0.12, 0.34],
    [halfW + 0.1, bounds.groundHeight + 0.2, 0.04, 0.32],
  ];

  const flameBlobs: FlameBlob[] = [];
  flameSites.forEach((site, index) => {
    const [sx, sy, sz, siteScale] = site;
    const tongue = new THREE.Group();
    tongue.name = "flame-blob";
    tongue.position.set(sx, sy, sz);
    tongue.rotation.y = range(rng, 0, Math.PI * 2);
    const baseScale = siteScale * range(rng, 0.88, 1.12);
    tongue.scale.setScalar(baseScale);
    group.add(tongue);
    const flameGeo = flameGeos[index % flameGeos.length]!;

    const outer = new THREE.Mesh(flameGeo, outerMaterial);
    outer.castShadow = false;
    outer.receiveShadow = false;
    tongue.add(outer);

    const amber = new THREE.Mesh(flameGeo, amberMaterial);
    amber.position.set(
      range(rng, -0.07, 0.07),
      0.01,
      range(rng, -0.05, 0.05)
    );
    amber.scale.set(0.64, 0.68, 0.58);
    amber.castShadow = false;
    amber.receiveShadow = false;
    tongue.add(amber);

    const gold = new THREE.Mesh(flameGeo, goldMaterial);
    gold.position.set(
      range(rng, -0.08, 0.08),
      0.02,
      range(rng, -0.05, 0.05)
    );
    gold.scale.set(0.34, 0.38, 0.32);
    gold.castShadow = false;
    gold.receiveShadow = false;
    tongue.add(gold);

    // Upward painted licks fanning past the flame body.
    const strokes: FlameStroke[] = [];
    const strokeCount = 3;
    for (let s = 0; s < strokeCount; s += 1) {
      const material = s % 2 === 0 ? strokeMaterial : emberStrokeMaterial;
      const stroke = new THREE.Mesh(strokeGeo, material);
      const strokeX = range(rng, -0.28, 0.28);
      const strokeZ = range(rng, -0.16, 0.16);
      const baseScaleX = range(rng, 0.03, 0.052);
      const baseScaleY = range(rng, 0.5, 0.86);
      const baseY = range(rng, 0.06, 0.16) + baseScaleY * 0.5;
      const baseRotZ = range(rng, -0.3, 0.3);
      const baseRotX = range(rng, -0.2, 0.2);
      stroke.position.set(strokeX, baseY, strokeZ);
      stroke.scale.set(baseScaleX, baseScaleY, baseScaleX);
      stroke.rotation.set(baseRotX, 0, baseRotZ);
      stroke.castShadow = false;
      stroke.receiveShadow = false;
      tongue.add(stroke);
      strokes.push({
        mesh: stroke,
        baseY,
        baseX: strokeX,
        baseZ: strokeZ,
        baseRotZ,
        baseRotX,
        baseScaleX,
        baseScaleY,
        phase: s * 1.71 + index * 0.9 + rng() * 0.7,
        speed: range(rng, 5.4, 8.6),
      });
    }

    flameBlobs.push({
      group: tongue,
      baseX: sx,
      baseY: sy,
      baseZ: sz,
      baseScale,
      phase: index * 1.37 + rng() * 0.8,
      swaySpeed: range(rng, 3.4, 5.2),
      flickerSpeed: range(rng, 6.5, 10.5),
      strokes,
    });
  });

  const smokeGeo = new THREE.SphereGeometry(1, 10, 8);
  const smokeCount = 7;
  const smokePuffs: FireSmokePuff[] = [];
  for (let i = 0; i < smokeCount; i += 1) {
    const material = makePaintedFireMaterial(
      i % 2 === 0 ? "#4a4038" : "#5a4c44",
      0,
      FIRE_MODE_SMOKE,
      0.86,
      seed * 0.007 + i * 1.43
    );
    const mesh = new THREE.Mesh(smokeGeo, material);
    mesh.name = "fire-smoke-puff";
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    const baseX = range(rng, -halfW * 0.72, halfW * 0.72);
    const baseY = bounds.totalHeight * range(rng, 0.8, 0.96);
    const baseZ = range(rng, -halfD * 0.5, halfD * 0.5);
    mesh.position.set(baseX, baseY, baseZ);
    mesh.scale.set(0.05, 0.035, 0.05);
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
    for (const material of flameMaterials) {
      material.uniforms.uTime.value = time;
    }
    glowMaterial.uniforms.uOpacity.value =
      0.27 + Math.sin(time * 3.6) * 0.05;
    glow.scale.setScalar(
      Math.max(bounds.width, bounds.depth) * (0.96 + Math.sin(time * 3.1) * 0.05)
    );

    for (const tongue of flameBlobs) {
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

      for (const stroke of tongue.strokes) {
        const pulse =
          0.86 +
          Math.sin(time * stroke.speed + stroke.phase) * 0.16 +
          Math.sin(time * stroke.speed * 1.7 + stroke.phase * 1.3) * 0.08;
        stroke.mesh.scale.set(
          stroke.baseScaleX,
          stroke.baseScaleY * Math.max(0.55, pulse),
          stroke.baseScaleX
        );
        stroke.mesh.rotation.z =
          stroke.baseRotZ +
          Math.sin(time * stroke.speed * 0.58 + stroke.phase) * 0.22;
        stroke.mesh.rotation.x =
          stroke.baseRotX +
          Math.cos(time * stroke.speed * 0.47 + stroke.phase * 1.2) * 0.14;
        stroke.mesh.position.x =
          stroke.baseX +
          Math.sin(time * stroke.speed * 0.4 + stroke.phase) * 0.012;
        stroke.mesh.position.y =
          stroke.baseY + Math.sin(time * stroke.speed * 0.33) * 0.008;
        stroke.mesh.position.z = stroke.baseZ;
      }
    }

    for (const puff of smokePuffs) {
      const t = (time * 0.17 + puff.phase) % 1;
      const rise = t * riseSpan;
      const drift = Math.pow(t, 1.35);
      puff.mesh.position.set(
        puff.baseX +
          Math.sin(time * 0.7 + puff.sway) * 0.045 * t +
          puff.lateral * drift * 1.15,
        puff.baseY + rise,
        puff.baseZ +
          Math.cos(time * 0.55 + puff.sway * 1.2) * 0.03 * t -
          drift * 0.04
      );
      const scale =
        0.055 +
        Math.sin(Math.min(1, t * 1.4) * Math.PI * 0.5) * 0.09 +
        t * 0.12;
      puff.mesh.scale.set(scale * 1.35, scale * 0.86, scale * 1.2);
      const fade = smoothstep(0, 0.15, t) * (1 - smoothstep(0.55, 1, t));
      puff.material.uniforms.uOpacity.value = fade * 0.33;
      puff.material.uniforms.uTime.value = time;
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
