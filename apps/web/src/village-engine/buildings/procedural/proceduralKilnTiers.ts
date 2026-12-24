/**
 * Fresh 3-tier Kiln geometry (brick pottery kiln & tall tapered bottle kiln)
 * for the live village builder and Hero Studio previews.
 *
 * Palette: terracotta brick + weathered stone + ochre embers + timber racks.
 * - Tier 1 (Firing Pit): low stone hearth ring with ember bed, stacked clay
 *   pots, timber drying rack with planks and drying bowls.
 * - Tier 2 (Brick Kiln): domed terracotta brick kiln chamber on a stone pad,
 *   recessed dark arched firing mouth with glowing ochre embers, short stone
 *   flue cap, stacked cordwood, side pottery shelf with jars.
 * - Tier 3 (Bottle Kiln): additive layer with a tall tapered brick/terracotta
 *   bottle kiln stack and stone collar rings, extra pottery drying shelves with
 *   rounded jars, and a larger cordwood stack.
 */

import * as THREE from "three";

import type {
  ProceduralCivicTools,
  ProceduralVillageMaterials,
} from "./proceduralCivicCompose";
import type { ProceduralSketchTools } from "./proceduralCompose";

export interface KilnTierTools {
  makeBox: ProceduralCivicTools["makeBox"];
  makeCylinder?: ProceduralCivicTools["makeCylinder"];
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
  addChimneyCrown: ProceduralSketchTools["addChimneyCrown"];
  unitSphere: THREE.BufferGeometry;
}

function addCordwoodRow(
  parent: THREE.Object3D,
  makeBox: KilnTierTools["makeBox"],
  mats: Pick<ProceduralVillageMaterials, "wood" | "woodDark" | "woodLight">,
  x: number,
  y: number,
  z: number,
  rows: number,
  cols: number,
  logLength: number
): void {
  const stepZ = 0.068;
  const stepY = 0.056;
  for (let row = 0; row < rows; row += 1) {
    const count = Math.max(1, cols - (row === rows - 1 && cols > 2 ? 1 : 0));
    for (let i = 0; i < count; i += 1) {
      const zOff = (i - (count - 1) / 2) * stepZ;
      const mat =
        (row + i) % 3 === 0
          ? mats.woodDark
          : row % 2 === 0
            ? mats.wood
            : mats.woodLight;
      makeBox(
        parent,
        logLength,
        0.048,
        0.054,
        mat,
        x,
        y + row * stepY,
        z + zOff,
        {
          outline: row === 0 || i === 0 || i === count - 1,
          batter: 0.04,
        }
      );
    }
  }
}

function addPotteryShelf(
  parent: THREE.Object3D,
  tools: Pick<KilnTierTools, "makeBox" | "addMesh" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    "wood" | "woodLight" | "woodDark" | "terracotta" | "ochre" | "cream"
  >,
  x: number,
  y: number,
  z: number,
  width: number,
  depth: number,
  height: number,
  name: string
): THREE.Group {
  const { makeBox, addMesh, unitSphere } = tools;
  const shelf = new THREE.Group();
  shelf.name = name;
  shelf.position.set(x, y, z);
  parent.add(shelf);

  const postX = width * 0.42;
  const postZ = depth * 0.38;
  for (const sx of [-postX, postX]) {
    for (const sz of [-postZ, postZ]) {
      makeBox(shelf, 0.036, height, 0.036, mats.woodDark, sx, height / 2, sz, {
        outline: true,
      });
    }
  }

  const shelfLevels = [height * 0.36, height * 0.72];
  for (const sy of shelfLevels) {
    makeBox(shelf, width, 0.028, depth, mats.woodLight, 0, sy, 0, {
      outline: true,
    });
  }
  // Top weather plank
  makeBox(shelf, width + 0.02, 0.026, depth + 0.02, mats.wood, 0, height, 0, {
    outline: true,
  });

  // Rounded clay jars on lower shelf
  addMesh(shelf, unitSphere, mats.terracotta, {
    position: [0, shelfLevels[0]! + 0.056, -depth * 0.2],
    scale: [0.048, 0.044, 0.048],
    outline: false,
  });
  addMesh(shelf, unitSphere, mats.ochre, {
    position: [0, shelfLevels[0]! + 0.05, depth * 0.2],
    scale: [0.044, 0.038, 0.044],
    outline: false,
  });

  // Rounded clay jars on upper shelf
  addMesh(shelf, unitSphere, mats.cream, {
    position: [0, shelfLevels[1]! + 0.052, -depth * 0.16],
    scale: [0.042, 0.038, 0.042],
    outline: false,
  });
  addMesh(shelf, unitSphere, mats.terracotta, {
    position: [0, shelfLevels[1]! + 0.058, depth * 0.18],
    scale: [0.046, 0.044, 0.046],
    outline: false,
  });

  return shelf;
}

/**
 * Tier 1 — Firing Pit:
 * Low stone hearth ring with glowing ember bed, stacked clay pots using
 * unitSphere, and a timber drying rack with planks and drying bowls.
 */
export function appendKilnPit(
  parent: THREE.Group,
  tools: Pick<KilnTierTools, "makeBox" | "addMesh" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "terracotta"
    | "ochre"
    | "cream"
    | "wood"
    | "woodLight"
    | "woodDark"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, addMesh, unitSphere } = tools;
  const pit = new THREE.Group();
  pit.name = "kiln-pit";
  if (charm) {
    pit.rotation.y = charm.yawSkew;
    pit.position.y = charm.plinthSink;
  }
  parent.add(pit);

  const cx = -0.14;
  const cz = 0.02;

  // Grounded stone base pad beneath the firing ring
  makeBox(pit, 0.48, 0.045, 0.48, mats.stoneDark, cx, 0.022, cz, {
    outline: true,
    batter: 0.05,
    belly: 0.015,
  });

  // Low stone hearth ring built from 8 angled stone blocks
  const ringCount = 8;
  const ringRadius = 0.19;
  for (let i = 0; i < ringCount; i += 1) {
    const angle = (i / ringCount) * Math.PI * 2;
    const rx = cx + Math.cos(angle) * ringRadius;
    const rz = cz + Math.sin(angle) * ringRadius;
    makeBox(
      pit,
      0.11,
      0.095,
      0.08,
      i % 2 === 0 ? mats.stone : mats.stoneDark,
      rx,
      0.072,
      rz,
      {
        outline: true,
        rotation: [0, -angle + Math.PI / 2, 0],
        batter: 0.06,
        belly: 0.018,
      }
    );
  }

  // Ember/ash bed inside the hearth ring
  makeBox(pit, 0.24, 0.032, 0.24, mats.terracotta, cx, 0.055, cz, {
    outline: false,
    rotation: [0, Math.PI / 4, 0],
  });
  addMesh(pit, unitSphere, mats.ochre, {
    position: [cx - 0.04, 0.072, cz + 0.03],
    scale: [0.045, 0.026, 0.04],
    outline: false,
  });
  addMesh(pit, unitSphere, mats.ochre, {
    position: [cx + 0.05, 0.07, cz - 0.02],
    scale: [0.036, 0.022, 0.034],
    outline: false,
  });

  // Stacked clay pots near the front-left of the hearth
  addMesh(pit, unitSphere, mats.terracotta, {
    position: [-0.31, 0.065, 0.3],
    scale: [0.068, 0.06, 0.068],
    outline: false,
  });
  addMesh(pit, unitSphere, mats.ochre, {
    position: [-0.18, 0.058, 0.34],
    scale: [0.055, 0.05, 0.055],
    outline: false,
  });
  addMesh(pit, unitSphere, mats.cream, {
    position: [-0.25, 0.145, 0.31],
    scale: [0.05, 0.046, 0.05],
    outline: false,
  });

  // Timber drying rack with planks and drying bowls on the right side
  addPotteryShelf(pit, tools, mats, 0.29, 0, -0.02, 0.2, 0.44, 0.52, "kiln-pit-rack");

  return pit;
}

/**
 * Tier 2 — Brick Kiln:
 * Domed terracotta brick kiln chamber on a stone pad, recessed dark arched
 * firing mouth with glowing ochre embers, short stone flue cap (gated by
 * showRoof), stacked cordwood, and a side pottery shelf with jars.
 */
export function appendKilnBrick(
  parent: THREE.Group,
  tools: Pick<
    KilnTierTools,
    "makeBox" | "addMesh" | "addChimneyCrown" | "unitSphere"
  >,
  mats: Pick<
    ProceduralVillageMaterials,
    | "terracotta"
    | "stone"
    | "stoneDark"
    | "wood"
    | "woodLight"
    | "woodDark"
    | "ochre"
    | "cream"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, addMesh, addChimneyCrown, unitSphere } = tools;
  const kiln = new THREE.Group();
  kiln.name = "kiln-tier2-brick";
  if (charm) {
    kiln.rotation.y = charm.yawSkew;
    kiln.position.y = charm.plinthSink;
  }
  parent.add(kiln);

  // Grounded stone foundation pad (within -0.48..0.48 footprint)
  makeBox(kiln, 0.88, 0.08, 0.8, mats.stoneDark, 0, 0.04, -0.02, {
    outline: true,
    batter: 0.05,
    belly: 0.018,
  });
  makeBox(kiln, 0.62, 0.05, 0.58, mats.stone, -0.08, 0.1, -0.06, {
    outline: true,
    batter: 0.04,
  });

  // Domed terracotta brick kiln chamber
  const kx = -0.08;
  const kz = -0.06;
  makeBox(kiln, 0.54, 0.34, 0.5, mats.terracotta, kx, 0.295, kz, {
    outline: true,
    batter: 0.06,
    belly: 0.032,
  });
  // Stepped brick dome crown
  makeBox(kiln, 0.44, 0.16, 0.4, mats.terracotta, kx, 0.535, kz, {
    outline: true,
    batter: 0.12,
    belly: 0.028,
  });
  makeBox(kiln, 0.32, 0.11, 0.28, mats.terracotta, kx, 0.655, kz, {
    outline: true,
    batter: 0.14,
    belly: 0.02,
  });

  // Subtle stone banding ring around the kiln waist
  makeBox(kiln, 0.56, 0.04, 0.52, mats.stone, kx, 0.455, kz, {
    outline: false,
  });

  // Recessed dark arched firing mouth facing forward (+Z)
  const mouthZ = kz + 0.245;
  for (const sx of [-0.11, 0.11]) {
    makeBox(kiln, 0.06, 0.22, 0.08, mats.stone, kx + sx, 0.23, mouthZ, {
      outline: true,
    });
  }
  // Stone arch lintel & keystone
  makeBox(kiln, 0.28, 0.055, 0.09, mats.stoneDark, kx, 0.345, mouthZ, {
    outline: true,
    batter: 0.08,
  });
  makeBox(kiln, 0.07, 0.075, 0.095, mats.stone, kx, 0.37, mouthZ + 0.005, {
    outline: false,
  });
  // Dark recessed mouth interior
  makeBox(kiln, 0.17, 0.2, 0.04, mats.stoneDark, kx, 0.22, mouthZ - 0.01, {
    outline: false,
  });
  // Glowing ochre embers inside the firing mouth
  makeBox(kiln, 0.13, 0.045, 0.045, mats.ochre, kx, 0.145, mouthZ + 0.005, {
    outline: false,
  });
  addMesh(kiln, unitSphere, mats.ochre, {
    position: [kx - 0.03, 0.175, mouthZ + 0.015],
    scale: [0.032, 0.024, 0.028],
    outline: false,
  });
  addMesh(kiln, unitSphere, mats.terracotta, {
    position: [kx + 0.03, 0.17, mouthZ + 0.015],
    scale: [0.028, 0.022, 0.026],
    outline: false,
  });

  // Short stone flue cap on top of the dome (gated by showRoof)
  if (showRoof) {
    const flue = new THREE.Group();
    flue.name = "kiln-brick-flue";
    flue.position.set(kx, 0.71, kz);
    kiln.add(flue);

    makeBox(flue, 0.2, 0.16, 0.2, mats.terracotta, 0, 0.08, 0, {
      outline: true,
      batter: 0.06,
    });
    addChimneyCrown(flue, 0.16, 0.9, mats.stoneDark, mats.stone);
  }

  // Stacked cordwood beside the kiln mouth (front-left)
  addCordwoodRow(kiln, makeBox, mats, -0.34, 0.105, 0.24, 3, 2, 0.16);

  // Side pottery shelf with jars (right side)
  addPotteryShelf(
    kiln,
    tools,
    mats,
    0.34,
    0.08,
    -0.02,
    0.18,
    0.42,
    0.48,
    "kiln-brick-shelf"
  );

  return kiln;
}

/**
 * Tier 3 — Bottle Kiln:
 * Additive layer with a tall tapered brick/terracotta bottle kiln stack and
 * stone collar rings (gated by showRoof), extra pottery drying shelves with
 * rounded jars, and a larger cordwood stack.
 */
export function appendKilnBottle(
  parent: THREE.Group,
  tools: Pick<
    KilnTierTools,
    "makeBox" | "addMesh" | "addChimneyCrown" | "unitSphere"
  >,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "terracotta"
    | "ochre"
    | "cream"
    | "wood"
    | "woodLight"
    | "woodDark"
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, addChimneyCrown } = tools;
  const bottle = new THREE.Group();
  bottle.name = "kiln-bottle";
  parent.add(bottle);

  const sx = -0.08;
  const sz = -0.06;

  // Tall tapered brick/terracotta bottle kiln stack with stone collar rings
  if (showRoof) {
    const stack = new THREE.Group();
    stack.name = "kiln-bottle-stack";
    stack.position.set(sx, 0.68, sz);
    bottle.add(stack);

    // Lower bulbous shoulder of the bottle stack
    makeBox(stack, 0.36, 0.28, 0.36, mats.terracotta, 0, 0.14, 0, {
      outline: true,
      batter: 0.14,
      belly: 0.032,
    });
    makeBox(stack, 0.39, 0.04, 0.39, mats.stone, 0, 0.06, 0, {
      outline: false,
    });
    makeBox(stack, 0.3, 0.038, 0.3, mats.stoneDark, 0, 0.28, 0, {
      outline: false,
    });

    // Mid tapered bottle waist
    makeBox(stack, 0.26, 0.34, 0.26, mats.terracotta, 0, 0.46, 0, {
      outline: true,
      batter: 0.14,
      belly: 0.02,
    });
    makeBox(stack, 0.25, 0.036, 0.25, mats.stone, 0, 0.56, 0, {
      outline: false,
    });

    // Upper neck and stone collar crown
    makeBox(stack, 0.19, 0.26, 0.19, mats.terracotta, 0, 0.75, 0, {
      outline: true,
      batter: 0.1,
    });
    addChimneyCrown(stack, 0.88, 1.35, mats.stoneDark, mats.stone);
  }

  // Extra pottery drying shelf along the rear-right edge
  addPotteryShelf(
    bottle,
    tools,
    mats,
    0.34,
    0.08,
    -0.28,
    0.18,
    0.26,
    0.58,
    "kiln-bottle-shelf-rear"
  );

  // Larger cordwood stack tucked on the left side
  addCordwoodRow(bottle, makeBox, mats, -0.36, 0.105, -0.04, 4, 3, 0.18);

  return bottle;
}
