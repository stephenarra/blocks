/**
 * Fresh 3-tier Greenhouse geometry (Herbs & Apothecary) for the live village
 * builder and Hero Studio previews.
 *
 * Palette: weathered timber + pale window glass + terracotta pots + dark soil.
 * - Tier 1 (Herb Bed): raised timber planter box, dark soil/stone edging,
 *   clustered herb mounds, small terracotta pots, and a wooden trellis stake.
 * - Tier 2 (Glasshouse): low stone foundation wall, timber/dark glazing frame
 *   mullions with pale window-tinted glass bays, pitched glass roof with ridge
 *   beam, interior raised planter beds, and warm lantern.
 * - Tier 3 (Apothecary Conservatory): additive small timber cottage annex with
 *   stone chimney, elevated central glass lantern/cupola, extra potted herb
 *   shelf, and hanging herb bundles.
 */

import * as THREE from "three";

import type {
  ProceduralCivicTools,
  ProceduralVillageMaterials,
} from "./proceduralCivicCompose";

export interface GreenhouseTierTools {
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
  unitSphere: THREE.BufferGeometry;
}

function addTerracottaPot(
  parent: THREE.Object3D,
  tools: Pick<GreenhouseTierTools, "makeBox" | "makeCylinder" | "addMesh" | "unitSphere">,
  mats: Pick<ProceduralVillageMaterials, "terracotta" | "stoneDark" | "thatch">,
  x: number,
  y: number,
  z: number,
  scale = 1
): void {
  const rTop = 0.045 * scale;
  const rBot = 0.032 * scale;
  const h = 0.068 * scale;
  if (tools.makeCylinder) {
    tools.makeCylinder(parent, rTop, rBot, h, 8, mats.terracotta, x, y + h / 2, z, {
      outline: false,
    });
    tools.makeCylinder(
      parent,
      rTop * 1.12,
      rTop * 1.05,
      0.016 * scale,
      8,
      mats.terracotta,
      x,
      y + h,
      z,
      { outline: false }
    );
  } else {
    tools.makeBox(parent, rTop * 1.8, h, rTop * 1.8, mats.terracotta, x, y + h / 2, z, {
      outline: false,
      batter: 0.08,
    });
  }
  tools.addMesh(parent, tools.unitSphere, mats.thatch, {
    position: [x, y + h + 0.02 * scale, z],
    scale: [0.036 * scale, 0.028 * scale, 0.034 * scale],
    outline: false,
  });
  tools.addMesh(parent, tools.unitSphere, mats.stoneDark, {
    position: [x, y + h - 0.004 * scale, z],
    scale: [0.03 * scale, 0.01 * scale, 0.03 * scale],
    outline: false,
  });
}

/**
 * Tier 1 — Herb Bed:
 * Raised timber planter box with dark soil/stone edging, clustered herb
 * mounds, small terracotta pots, and a wooden trellis stake.
 */
export function appendGreenhouseBed(
  parent: THREE.Group,
  tools: Pick<
    GreenhouseTierTools,
    "makeBox" | "makeCylinder" | "addMesh" | "unitSphere"
  >,
  mats: Pick<
    ProceduralVillageMaterials,
    "wood" | "woodLight" | "woodDark" | "stone" | "stoneDark" | "terracotta" | "thatch"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, addMesh, unitSphere } = tools;
  const bed = new THREE.Group();
  bed.name = "greenhouse-tier1-bed";
  if (charm) {
    bed.rotation.y = charm.yawSkew;
    bed.position.y = charm.plinthSink;
  }
  parent.add(bed);

  // Corner stone edging pads grounding the bed
  for (const sx of [-0.34, 0.34]) {
    for (const sz of [-0.24, 0.24]) {
      makeBox(bed, 0.1, 0.055, 0.1, mats.stoneDark, sx, 0.028, sz, {
        outline: false,
      });
    }
  }

  // Low stone edging border along front and sides
  makeBox(bed, 0.82, 0.06, 0.62, mats.stone, 0, 0.03, 0, {
    outline: true,
    batter: 0.05,
    belly: 0.014,
  });

  // Raised timber planter box walls
  makeBox(bed, 0.72, 0.2, 0.5, mats.wood, 0, 0.15, -0.02, {
    outline: true,
    batter: 0.04,
    belly: 0.016,
  });
  // Top timber rim boards
  makeBox(bed, 0.76, 0.038, 0.055, mats.woodLight, 0, 0.26, 0.22, {
    outline: false,
  });
  makeBox(bed, 0.76, 0.038, 0.055, mats.woodLight, 0, 0.26, -0.26, {
    outline: false,
  });
  makeBox(bed, 0.055, 0.038, 0.52, mats.woodLight, -0.35, 0.26, -0.02, {
    outline: false,
  });
  makeBox(bed, 0.055, 0.038, 0.52, mats.woodLight, 0.35, 0.26, -0.02, {
    outline: false,
  });

  // Dark soil bed recessed inside the rim
  makeBox(bed, 0.64, 0.04, 0.42, mats.stoneDark, 0, 0.245, -0.02, {
    outline: false,
  });

  // Clustered herb mounds using unitSphere
  const mounds: ReadonlyArray<readonly [number, number, number, number]> = [
    [-0.2, 0.29, -0.09, 0.09],
    [-0.08, 0.3, 0.04, 0.075],
    [0.04, 0.295, -0.08, 0.085],
    [0.16, 0.285, 0.03, 0.07],
    [0.24, 0.29, -0.1, 0.068],
    [-0.14, 0.285, 0.1, 0.06],
  ];
  for (let i = 0; i < mounds.length; i += 1) {
    const [mx, my, mz, mr] = mounds[i]!;
    addMesh(bed, unitSphere, i % 2 === 0 ? mats.thatch : mats.woodLight, {
      position: [mx, my, mz],
      scale: [mr * 1.15, mr * 0.68, mr],
      outline: false,
    });
  }

  // Wooden trellis stake with crossbars along the back edge
  for (const tx of [-0.22, 0.0, 0.22]) {
    makeBox(bed, 0.028, 0.48, 0.028, mats.woodDark, tx, 0.42, -0.2, {
      outline: true,
    });
  }
  for (const ty of [0.38, 0.52, 0.62]) {
    makeBox(bed, 0.52, 0.02, 0.022, mats.woodLight, 0, ty, -0.19, {
      outline: false,
    });
  }

  // Small terracotta pots flanking the front edge
  addTerracottaPot(bed, tools, mats, -0.24, 0.06, 0.32, 1.05);
  addTerracottaPot(bed, tools, mats, 0.18, 0.06, 0.31, 0.9);
  addTerracottaPot(bed, tools, mats, 0.31, 0.06, 0.24, 0.8);

  return bed;
}

/**
 * Tier 2 — Glasshouse:
 * Low stone foundation wall, timber/dark glazing frame mullions with bright
 * pale/window-tinted glass bays, pitched glass roof with ridge beam gated by
 * `showRoof`, interior raised planter beds, and warm lantern.
 */
export function appendGreenhouseGlass(
  parent: THREE.Group,
  tools: Pick<
    GreenhouseTierTools,
    "makeBox" | "makeCylinder" | "addMesh" | "unitSphere"
  >,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "wood"
    | "woodLight"
    | "woodDark"
    | "window"
    | "cream"
    | "terracotta"
    | "thatch"
    | "ochre"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, addMesh, unitSphere } = tools;
  const house = new THREE.Group();
  house.name = "greenhouse-tier2-glass";
  if (charm) {
    house.rotation.y = charm.yawSkew;
    house.position.y = charm.plinthSink;
  }
  parent.add(house);

  // Low stone foundation wall
  makeBox(house, 0.88, 0.12, 0.78, mats.stone, 0, 0.06, 0, {
    outline: true,
    batter: 0.04,
    belly: 0.015,
  });
  // Perimeter dwarf wall sill
  const wallH = 0.16;
  const wallY = 0.12 + wallH / 2;
  makeBox(house, 0.84, wallH, 0.055, mats.stone, 0, wallY, -0.35, {
    outline: true,
  });
  makeBox(house, 0.055, wallH, 0.74, mats.stone, -0.39, wallY, 0, {
    outline: true,
  });
  makeBox(house, 0.055, wallH, 0.74, mats.stone, 0.39, wallY, 0, {
    outline: true,
  });
  // Front dwarf walls flanking doorway opening
  makeBox(house, 0.25, wallH, 0.055, mats.stone, -0.295, wallY, 0.35, {
    outline: true,
  });
  makeBox(house, 0.25, wallH, 0.055, mats.stone, 0.295, wallY, 0.35, {
    outline: true,
  });

  // Glazing frame posts and top plate
  const eaveY = 0.74;
  const postH = eaveY - 0.28;
  const postY = 0.28 + postH / 2;
  for (const px of [-0.39, -0.13, 0.13, 0.39]) {
    makeBox(house, 0.042, postH, 0.042, mats.woodDark, px, postY, -0.35, {
      outline: true,
    });
    makeBox(house, 0.042, postH, 0.042, mats.woodDark, px, postY, 0.35, {
      outline: true,
    });
  }
  for (const pz of [-0.12, 0.12]) {
    makeBox(house, 0.042, postH, 0.042, mats.woodDark, -0.39, postY, pz, {
      outline: true,
    });
    makeBox(house, 0.042, postH, 0.042, mats.woodDark, 0.39, postY, pz, {
      outline: true,
    });
  }

  // Horizontal glazing mullions + top beams
  makeBox(house, 0.84, 0.045, 0.05, mats.woodDark, 0, eaveY, -0.35, {
    outline: true,
  });
  makeBox(house, 0.84, 0.045, 0.05, mats.woodDark, 0, eaveY, 0.35, {
    outline: true,
  });
  makeBox(house, 0.05, 0.045, 0.74, mats.woodDark, -0.39, eaveY, 0, {
    outline: true,
  });
  makeBox(house, 0.05, 0.045, 0.74, mats.woodDark, 0.39, eaveY, 0, {
    outline: true,
  });
  makeBox(house, 0.82, 0.024, 0.032, mats.woodLight, 0, 0.51, -0.35, {
    outline: false,
  });
  makeBox(house, 0.032, 0.024, 0.72, mats.woodLight, -0.39, 0.51, 0, {
    outline: false,
  });
  makeBox(house, 0.032, 0.024, 0.72, mats.woodLight, 0.39, 0.51, 0, {
    outline: false,
  });

  // Bright pale / window-tinted glass bays
  makeBox(house, 0.74, postH - 0.04, 0.02, mats.window, 0, postY, -0.35, {
    outline: false,
  });
  makeBox(house, 0.02, postH - 0.04, 0.66, mats.window, -0.39, postY, 0, {
    outline: false,
  });
  makeBox(house, 0.02, postH - 0.04, 0.66, mats.window, 0.39, postY, 0, {
    outline: false,
  });
  // Front glass bays flanking doorway
  makeBox(house, 0.22, postH - 0.04, 0.02, mats.window, -0.26, postY, 0.35, {
    outline: false,
  });
  makeBox(house, 0.22, postH - 0.04, 0.02, mats.window, 0.26, postY, 0.35, {
    outline: false,
  });
  // Bright pale transom accent above doorway
  makeBox(house, 0.22, 0.14, 0.022, mats.cream, 0, 0.65, 0.35, {
    outline: false,
  });

  // Interior raised planter beds
  for (const bx of [-0.21, 0.21]) {
    makeBox(house, 0.22, 0.18, 0.46, mats.wood, bx, 0.21, -0.04, {
      outline: true,
    });
    makeBox(house, 0.18, 0.03, 0.42, mats.stoneDark, bx, 0.3, -0.04, {
      outline: false,
    });
    for (const mz of [-0.17, -0.04, 0.09]) {
      addMesh(house, unitSphere, mats.thatch, {
        position: [bx, 0.34, mz],
        scale: [0.068, 0.042, 0.064],
        outline: false,
      });
    }
  }

  // Pitched glass roof with ridge beam gated by showRoof
  if (showRoof) {
    const roofGroup = new THREE.Group();
    roofGroup.name = "greenhouse-glass-roof";
    house.add(roofGroup);

    const ridgeY = 1.04;
    // Left and right pitched glass panels
    makeBox(roofGroup, 0.52, 0.032, 0.8, mats.window, -0.21, 0.89, 0, {
      outline: true,
      rotation: [0, 0, 0.62],
    });
    makeBox(roofGroup, 0.52, 0.032, 0.8, mats.window, 0.21, 0.89, 0, {
      outline: true,
      rotation: [0, 0, -0.62],
    });
    // Timber ridge beam
    makeBox(roofGroup, 0.06, 0.06, 0.82, mats.woodDark, 0, ridgeY, 0, {
      outline: true,
    });
    // Roof rafters / glazing bars
    for (const rz of [-0.34, -0.12, 0.12, 0.34]) {
      makeBox(roofGroup, 0.52, 0.024, 0.032, mats.woodDark, -0.21, 0.89, rz, {
        outline: false,
        rotation: [0, 0, 0.62],
      });
      makeBox(roofGroup, 0.52, 0.024, 0.032, mats.woodDark, 0.21, 0.89, rz, {
        outline: false,
        rotation: [0, 0, -0.62],
      });
    }
  }

  // Warm hanging lantern by the doorway
  makeBox(house, 0.02, 0.08, 0.02, mats.stoneDark, 0.12, eaveY - 0.06, 0.39, {
    outline: false,
  });
  makeBox(house, 0.065, 0.082, 0.065, mats.ochre, 0.12, eaveY - 0.135, 0.39, {
    outline: false,
  });
  makeBox(house, 0.078, 0.022, 0.078, mats.stoneDark, 0.12, eaveY - 0.09, 0.39, {
    outline: false,
  });

  // Small terracotta pot by front entrance
  addTerracottaPot(house, tools, mats, -0.19, 0.12, 0.4, 0.9);

  return house;
}

/**
 * Tier 3 — Apothecary Conservatory (additive):
 * Small timber cottage annex with stone chimney, elevated central glass
 * lantern/cupola gated by `showRoof`, extra potted herb shelf, and hanging
 * herb bundles.
 */
export function appendGreenhouseConservatory(
  parent: THREE.Group,
  tools: Pick<
    GreenhouseTierTools,
    "makeBox" | "makeCylinder" | "addMesh" | "unitSphere"
  >,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "cream"
    | "wood"
    | "woodLight"
    | "woodDark"
    | "window"
    | "slate"
    | "terracotta"
    | "thatch"
    | "ochre"
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, addMesh, unitSphere } = tools;
  const conservatory = new THREE.Group();
  conservatory.name = "greenhouse-tier3-conservatory";
  parent.add(conservatory);

  // Small timber cottage annex tucked against the back-right corner
  const annexX = 0.28;
  const annexZ = -0.26;
  makeBox(conservatory, 0.32, 0.5, 0.3, mats.cream, annexX, 0.37, annexZ, {
    outline: true,
    batter: 0.03,
  });
  // Timber corner trim
  makeBox(conservatory, 0.04, 0.5, 0.04, mats.woodDark, annexX - 0.15, 0.37, annexZ + 0.14, {
    outline: false,
  });
  makeBox(conservatory, 0.04, 0.5, 0.04, mats.woodDark, annexX + 0.15, 0.37, annexZ + 0.14, {
    outline: false,
  });
  if (showRoof) {
    makeBox(conservatory, 0.38, 0.07, 0.36, mats.slate, annexX, 0.65, annexZ, {
      outline: true,
      batter: 0.04,
      rotation: [0.08, 0, -0.1],
    });
  }

  // Stone chimney rising above the annex
  const chimney = new THREE.Group();
  chimney.name = "greenhouse-conservatory-chimney";
  chimney.position.set(0.39, 0.12, -0.34);
  conservatory.add(chimney);
  makeBox(chimney, 0.12, 0.92, 0.12, mats.stone, 0, 0.46, 0, {
    outline: true,
    batter: 0.04,
  });
  makeBox(chimney, 0.15, 0.04, 0.15, mats.stoneDark, 0, 0.93, 0, {
    outline: false,
  });

  // Elevated central glass lantern / cupola gated by showRoof
  if (showRoof) {
    const cupola = new THREE.Group();
    cupola.name = "greenhouse-cupola";
    cupola.position.set(0, 1.04, 0);
    conservatory.add(cupola);

    makeBox(cupola, 0.34, 0.06, 0.34, mats.woodDark, 0, 0.03, 0, {
      outline: true,
    });
    makeBox(cupola, 0.28, 0.2, 0.28, mats.window, 0, 0.16, 0, {
      outline: true,
    });
    for (const cx of [-0.14, 0.14]) {
      for (const cz of [-0.14, 0.14]) {
        makeBox(cupola, 0.032, 0.22, 0.032, mats.woodDark, cx, 0.16, cz, {
          outline: false,
        });
      }
    }
    makeBox(cupola, 0.36, 0.055, 0.36, mats.slate, 0, 0.29, 0, {
      outline: true,
      batter: 0.12,
    });
    makeBox(cupola, 0.05, 0.08, 0.05, mats.ochre, 0, 0.35, 0, {
      outline: false,
    });
  }

  // Extra potted herb shelf along the left exterior wall
  const shelfX = -0.43;
  makeBox(conservatory, 0.09, 0.03, 0.44, mats.woodLight, shelfX, 0.42, 0, {
    outline: true,
  });
  for (const sz of [-0.18, 0.18]) {
    makeBox(conservatory, 0.04, 0.26, 0.035, mats.woodDark, shelfX, 0.28, sz, {
      outline: false,
    });
  }
  addTerracottaPot(conservatory, tools, mats, shelfX, 0.435, -0.14, 0.72);
  addTerracottaPot(conservatory, tools, mats, shelfX, 0.435, 0.0, 0.65);
  addTerracottaPot(conservatory, tools, mats, shelfX, 0.435, 0.14, 0.7);

  // Hanging herb bundles under the front eaves
  for (const hx of [-0.28, -0.18, 0.22]) {
    makeBox(conservatory, 0.014, 0.07, 0.014, mats.woodDark, hx, 0.7, 0.39, {
      outline: false,
    });
    addMesh(conservatory, unitSphere, mats.thatch, {
      position: [hx, 0.635, 0.39],
      scale: [0.032, 0.055, 0.03],
      outline: false,
    });
  }

  return conservatory;
}
