/**
 * Fresh 3-tier Mill geometry (Food Storage & Grain / Watermill) for the live
 * village builder and Hero Studio previews.
 *
 * Palette: weathered stone base + warm timber & dark framing + thatch cap.
 * - Tier 1 (Stilt Granary): 4 stilt posts on stone pads, elevated planked deck,
 *   timber storehouse box, pitched thatch/timber cap, front wooden ladder,
 *   clustered grain sacks.
 * - Tier 2 (Watermill): solid stone lower base, timber upper storey, pitched
 *   weathered wood/thatch gable roof (gated by showRoof), prominent side
 *   waterwheel ("mill-waterwheel"), front loading door, grain sacks.
 * - Tier 3 (Great Mill): additive layer on Tier 2 with an elevated wooden
 *   sluice flume on trestle posts feeding the wheel side, extra stacked grain
 *   sacks at the base, and (when showRoof is true) a protruding upper hoist
 *   crane jib with pulley, rope, and hanging crate.
 */

import * as THREE from "three";

import type {
  ProceduralCivicTools,
  ProceduralVillageMaterials,
} from "./proceduralCivicCompose";

export interface MillTierTools {
  makeBox: ProceduralCivicTools["makeBox"];
  makeCylinder: ProceduralCivicTools["makeCylinder"];
  addMesh: (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    options?: {
      position?: readonly [number, number, number];
      scale?: number | readonly [number, number, number];
      rotation?: readonly [number, number, number];
      outline?: boolean;
    }
  ) => THREE.Mesh;
  unitSphere: THREE.BufferGeometry;
}

function addGrainSack(
  parent: THREE.Object3D,
  tools: Pick<MillTierTools, "addMesh" | "unitSphere">,
  material: THREE.Material,
  position: readonly [number, number, number],
  scale: readonly [number, number, number],
  rotation: readonly [number, number, number]
): void {
  tools.addMesh(parent, tools.unitSphere, material, {
    position,
    scale,
    rotation,
    outline: false,
  });
}

function addPitchedThatchRoof(
  parent: THREE.Object3D,
  makeBox: MillTierTools["makeBox"],
  mats: Pick<ProceduralVillageMaterials, "thatch" | "woodDark" | "wood">,
  yBase: number,
  width: number,
  halfSpanZ: number,
  pitch: number
): THREE.Group {
  const roof = new THREE.Group();
  roof.name = "mill-pitched-roof";
  roof.position.set(0, yBase, 0);
  parent.add(roof);

  const panelDepth = halfSpanZ / Math.cos(pitch) + 0.08;
  const centerY = Math.sin(pitch) * (halfSpanZ * 0.5) + 0.025;
  const centerZ = halfSpanZ * 0.52;

  makeBox(roof, width, 0.048, panelDepth, mats.thatch, 0, centerY, centerZ, {
    outline: true,
    rotation: [pitch, 0, 0],
    batter: 0.03,
  });
  makeBox(roof, width, 0.048, panelDepth, mats.thatch, 0, centerY, -centerZ, {
    outline: true,
    rotation: [-pitch, 0, 0],
    batter: 0.03,
  });

  // Timber ridge beam
  makeBox(
    roof,
    width + 0.03,
    0.048,
    0.065,
    mats.woodDark,
    0,
    centerY + Math.sin(pitch) * (panelDepth * 0.5) + 0.015,
    0,
    { outline: true }
  );

  // Subtle fascia strips along the eaves
  for (const sz of [-1, 1]) {
    makeBox(roof, width + 0.01, 0.032, 0.025, mats.wood, 0, -0.01, sz * (halfSpanZ + 0.04), {
      outline: false,
    });
  }

  return roof;
}

/**
 * Tier 1 — Stilt Granary:
 * 4 stilt posts on stone pads, elevated planked deck & timber storehouse box,
 * pitched thatch/timber cap, front wooden ladder, clustered grain sacks.
 */
export function appendMillGranary(
  parent: THREE.Group,
  tools: MillTierTools,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "wood" | "woodDark" | "woodLight" | "cream" | "ochre" | "thatch"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const granary = new THREE.Group();
  granary.name = "mill-granary";
  if (charm) {
    granary.rotation.y = charm.yawSkew;
    granary.position.y = charm.plinthSink;
  }
  parent.add(granary);

  // 4 stilt posts grounded on stone pads
  const postCoords: readonly [number, number][] = [
    [-0.25, -0.18],
    [0.25, -0.18],
    [-0.25, 0.18],
    [0.25, 0.18],
  ];
  for (const [px, pz] of postCoords) {
    makeBox(granary, 0.12, 0.06, 0.12, mats.stone, px, 0.03, pz, {
      outline: true,
      batter: 0.08,
    });
    makeCylinder(granary, 0.036, 0.042, 0.25, 8, mats.woodDark, px, 0.185, pz, {
      outline: true,
    });
  }

  // Elevated planked deck
  makeBox(granary, 0.66, 0.048, 0.52, mats.woodLight, 0, 0.32, 0, {
    outline: true,
    batter: 0.03,
  });
  for (const pz of [-0.17, -0.06, 0.05, 0.16]) {
    makeBox(granary, 0.64, 0.014, 0.085, mats.wood, 0, 0.348, pz, {
      outline: false,
    });
  }

  // Raised timber storehouse box
  makeBox(granary, 0.54, 0.32, 0.4, mats.wood, 0, 0.505, 0, {
    outline: true,
    batter: 0.04,
    belly: 0.015,
  });

  // Corner timber framing battens
  for (const sx of [-0.262, 0.262]) {
    for (const sz of [-0.192, 0.192]) {
      makeBox(granary, 0.036, 0.32, 0.036, mats.woodDark, sx, 0.505, sz, {
        outline: false,
      });
    }
  }

  // Front hatch door
  makeBox(granary, 0.16, 0.21, 0.024, mats.woodDark, 0, 0.47, 0.205, {
    outline: true,
  });
  makeBox(granary, 0.12, 0.17, 0.016, mats.woodLight, 0, 0.47, 0.214, {
    outline: false,
  });
  makeBox(granary, 0.02, 0.02, 0.02, mats.stoneDark, 0.04, 0.46, 0.222, {
    outline: false,
  });

  // Pitched thatch/timber cap
  addPitchedThatchRoof(granary, makeBox, mats, 0.665, 0.66, 0.24, 0.46);

  // Front wooden ladder leaning up to the deck
  const ladder = new THREE.Group();
  ladder.name = "mill-granary-ladder";
  ladder.position.set(0, 0, 0.31);
  ladder.rotation.x = -0.34;
  granary.add(ladder);
  for (const lx of [-0.075, 0.075]) {
    makeBox(ladder, 0.024, 0.35, 0.024, mats.woodDark, lx, 0.17, 0, {
      outline: true,
    });
  }
  for (const ry of [0.07, 0.15, 0.23, 0.3]) {
    makeBox(ladder, 0.15, 0.018, 0.018, mats.woodLight, 0, ry, 0, {
      outline: false,
    });
  }

  // Clustered grain sacks on the ground
  addGrainSack(granary, tools, mats.ochre, [-0.31, 0.065, 0.24], [0.068, 0.078, 0.056], [0.08, 0.2, 0.12]);
  addGrainSack(granary, tools, mats.cream, [-0.21, 0.056, 0.29], [0.056, 0.066, 0.05], [-0.06, 0.4, -0.1]);
  addGrainSack(granary, tools, mats.ochre, [0.3, 0.06, 0.14], [0.06, 0.07, 0.052], [0.05, -0.3, 0.08]);

  return granary;
}

/**
 * Tier 2 — Watermill:
 * Solid stone lower base, timber upper storey, pitched weathered wood/thatch
 * gable roof (gated by showRoof), prominent side waterwheel ("mill-waterwheel"),
 * front loading door, grain sacks.
 */
export function appendMillWatermill(
  parent: THREE.Group,
  tools: MillTierTools,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "warmStone" | "wood" | "woodDark" | "woodLight" | "cream" | "ochre" | "thatch"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const mill = new THREE.Group();
  mill.name = "mill-tier2-watermill";
  if (charm) {
    mill.rotation.y = charm.yawSkew;
    mill.position.y = charm.plinthSink;
  }
  parent.add(mill);

  // Offset slightly left so the side waterwheel stays comfortably inside -0.48..0.48
  const bodyX = -0.05;

  // Solid stone lower base
  makeBox(mill, 0.62, 0.38, 0.56, mats.stone, bodyX, 0.19, -0.02, {
    outline: true,
    batter: 0.05,
    belly: 0.018,
  });
  // Dark stone water-line plinth trim
  makeBox(mill, 0.66, 0.055, 0.6, mats.stoneDark, bodyX, 0.028, -0.02, {
    outline: false,
    batter: 0.04,
  });
  // Warm stone belt course between lower and upper storey
  makeBox(mill, 0.64, 0.04, 0.58, mats.warmStone, bodyX, 0.39, -0.02, {
    outline: false,
  });

  // Timber upper storey (tall enough to clear the domestic skyline band)
  makeBox(mill, 0.6, 0.68, 0.54, mats.wood, bodyX, 0.74, -0.02, {
    outline: true,
    batter: 0.03,
    belly: 0.012,
  });
  // Vertical corner timber posts on upper storey
  for (const sx of [-0.29, 0.29]) {
    for (const sz of [-0.26, 0.26]) {
      makeBox(mill, 0.042, 0.68, 0.042, mats.woodDark, bodyX + sx, 0.74, -0.02 + sz, {
        outline: false,
      });
    }
  }
  // Eave collar beam
  makeBox(mill, 0.64, 0.04, 0.58, mats.woodDark, bodyX, 1.09, -0.02, {
    outline: true,
  });

  // Front loading door (lower stone storey)
  makeBox(mill, 0.2, 0.26, 0.035, mats.woodDark, bodyX - 0.04, 0.16, 0.268, {
    outline: true,
  });
  makeBox(mill, 0.15, 0.21, 0.02, mats.woodLight, bodyX - 0.04, 0.16, 0.28, {
    outline: false,
  });
  // Stone door lintel
  makeBox(mill, 0.24, 0.042, 0.05, mats.stoneDark, bodyX - 0.04, 0.305, 0.27, {
    outline: false,
  });

  // Upper grain loft loading shutter
  makeBox(mill, 0.16, 0.18, 0.028, mats.woodDark, bodyX - 0.04, 0.78, 0.258, {
    outline: true,
  });
  makeBox(mill, 0.12, 0.14, 0.016, mats.woodLight, bodyX - 0.04, 0.78, 0.268, {
    outline: false,
  });

  // Pitched weathered wood/thatch gable roof
  if (showRoof) {
    const roof = addPitchedThatchRoof(mill, makeBox, mats, 1.11, 0.72, 0.3, 0.62);
    roof.position.x = bodyX;
    roof.position.z = -0.02;
  }

  // Prominent side waterwheel (named "mill-waterwheel" so callers can spin it)
  const wheel = new THREE.Group();
  wheel.name = "mill-waterwheel";
  wheel.position.set(0.33, 0.26, -0.02);
  mill.add(wheel);

  // Horizontal axle shaft connecting wheel to mill body
  makeCylinder(wheel, 0.032, 0.032, 0.18, 8, mats.woodDark, -0.04, 0, 0, {
    outline: true,
    rotation: [0, 0, Math.PI / 2],
  });
  // Wheel hub
  makeCylinder(wheel, 0.055, 0.055, 0.11, 8, mats.stoneDark, 0, 0, 0, {
    outline: true,
    rotation: [0, 0, Math.PI / 2],
  });

  // Outer rim rings (two wooden hoops built from segments) & radial paddles
  const spokeCount = 8;
  const wheelRadius = 0.22;
  for (let i = 0; i < spokeCount; i += 1) {
    const angle = (i / spokeCount) * Math.PI * 2;
    const py = Math.cos(angle) * wheelRadius;
    const pz = Math.sin(angle) * wheelRadius;

    // Radial spoke
    makeBox(wheel, 0.028, wheelRadius * 1.9, 0.024, mats.woodDark, 0, 0, 0, {
      outline: false,
      rotation: [angle, 0, 0],
    });
    // Paddle bucket at the rim
    makeBox(wheel, 0.11, 0.026, 0.068, mats.wood, 0, py, pz, {
      outline: true,
      rotation: [angle, 0, 0],
    });
  }
  // Inner rim bands for a crisp circular silhouette
  for (const sx of [-0.042, 0.042]) {
    for (let i = 0; i < spokeCount; i += 1) {
      const a0 = ((i + 0.5) / spokeCount) * Math.PI * 2;
      const ry = Math.cos(a0) * (wheelRadius * 0.86);
      const rz = Math.sin(a0) * (wheelRadius * 0.86);
      makeBox(wheel, 0.02, 0.028, 0.15, mats.woodDark, sx, ry, rz, {
        outline: false,
        rotation: [a0, 0, 0],
      });
    }
  }

  // Front grain sacks beside the loading door
  addGrainSack(mill, tools, mats.ochre, [-0.28, 0.065, 0.31], [0.065, 0.075, 0.055], [0.06, 0.18, -0.08]);
  addGrainSack(mill, tools, mats.cream, [-0.18, 0.058, 0.35], [0.055, 0.065, 0.05], [-0.05, -0.25, 0.09]);

  return mill;
}

/**
 * Tier 3 — Great Mill:
 * Additive layer on Tier 2 with an elevated wooden sluice flume on trestle
 * posts feeding the wheel side, extra stacked grain sacks at the base, and
 * (when showRoof is true) a protruding upper hoist crane jib with pulley, rope,
 * and hanging crate.
 */
export function appendMillGreat(
  parent: THREE.Group,
  tools: Pick<MillTierTools, "makeBox" | "makeCylinder" | "addMesh" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    "wood" | "woodDark" | "woodLight" | "cream" | "ochre" | "stone" | "stoneDark"
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const great = new THREE.Group();
  great.name = "mill-great";
  parent.add(great);

  // Elevated wooden sluice flume along the wheel flank on trestle posts
  const flume = new THREE.Group();
  flume.name = "mill-sluice-flume";
  flume.position.set(0.35, 0.49, -0.04);
  flume.rotation.x = 0.06;
  great.add(flume);

  // Flume floor and side walls
  makeBox(flume, 0.13, 0.025, 0.56, mats.wood, 0, 0, 0, {
    outline: true,
  });
  for (const sx of [-0.055, 0.055]) {
    makeBox(flume, 0.022, 0.08, 0.56, mats.woodDark, sx, 0.045, 0, {
      outline: true,
    });
  }
  // Trestle support posts down to the ground
  for (const pz of [-0.21, 0.21]) {
    makeBox(flume, 0.036, 0.49, 0.036, mats.woodDark, 0, -0.255, pz, {
      outline: true,
    });
    makeBox(flume, 0.09, 0.04, 0.09, mats.stone, 0, -0.48, pz, {
      outline: false,
    });
  }
  // Cross brace between trestle posts
  makeBox(flume, 0.03, 0.03, 0.42, mats.woodLight, 0, -0.21, 0, {
    outline: false,
  });

  // Extra stacked grain sacks at the base
  addGrainSack(great, tools, mats.ochre, [-0.34, 0.07, 0.3], [0.075, 0.085, 0.06], [0.06, 0.2, -0.08]);
  addGrainSack(great, tools, mats.cream, [-0.22, 0.065, 0.34], [0.068, 0.075, 0.058], [-0.05, -0.15, 0.1]);
  addGrainSack(great, tools, mats.ochre, [-0.28, 0.16, 0.3], [0.062, 0.07, 0.052], [0.08, 0.35, 0.04]);
  addGrainSack(great, tools, mats.cream, [0.19, 0.06, 0.34], [0.06, 0.068, 0.055], [0.04, -0.25, -0.06]);

  // Protruding upper hoist crane jib with pulley, rope, and hanging crate
  if (showRoof) {
    const hoist = new THREE.Group();
    hoist.name = "mill-hoist-jib";
    hoist.position.set(-0.09, 0.88, 0.22);
    great.add(hoist);

    // Horizontal jib beam protruding forward
    makeBox(hoist, 0.055, 0.055, 0.28, mats.woodDark, 0, 0, 0.11, {
      outline: true,
    });
    // Diagonal brace under the jib
    makeBox(hoist, 0.036, 0.18, 0.036, mats.wood, 0, -0.075, 0.07, {
      outline: false,
      rotation: [0.72, 0, 0],
    });
    // Pulley wheel
    makeCylinder(hoist, 0.032, 0.032, 0.026, 8, mats.stoneDark, 0, -0.03, 0.22, {
      outline: false,
      rotation: [0, 0, Math.PI / 2],
    });
    // Hanging rope
    makeCylinder(hoist, 0.008, 0.008, 0.22, 6, mats.cream, 0, -0.14, 0.22, {
      outline: false,
    });
    // Suspended crate
    makeBox(hoist, 0.11, 0.1, 0.11, mats.woodLight, 0, -0.29, 0.22, {
      outline: true,
    });
    makeBox(hoist, 0.118, 0.018, 0.118, mats.woodDark, 0, -0.25, 0.22, {
      outline: false,
    });
  }

  return great;
}
