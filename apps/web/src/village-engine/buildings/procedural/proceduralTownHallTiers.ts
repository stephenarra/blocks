/**
 * Fresh 3-tier Town Hall geometry (Civic & Governance) for the live village
 * builder and Hero Studio previews.
 *
 * Palette: warm stone & cream plaster + dark half-timber framing + terracotta
 * gable roof + slate clocktower spire.
 * - Tier 1 (Notice Post): stone pad, timber notice board with pinned parchment
 *   notices, small pitched slate cap, bench, and lantern post.
 * - Tier 2 (Guildhall): half-timbered civic hall on stone plinth with front
 *   colonnade porch, wide arched doorway, timber balcony rail, warm ochre
 *   windows, and pitched terracotta gable roof with ridge beam.
 * - Tier 3 (Clocktower): additive tall square central clocktower rising above
 *   the hall, cream clock faces on front & back with dark hands, open belfry
 *   arch, and steep pointed slate spire with finial.
 */

import * as THREE from "three";

import type {
  ProceduralCivicTools,
  ProceduralVillageMaterials,
} from "./proceduralCivicCompose";

export interface TownHallTierTools {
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

/**
 * Tier 1 — Bulletin Board / Notice Post:
 * Stone pad, timber notice board frame with pinned parchment notices,
 * small pitched thatch/slate cap, wooden bench, and lantern post.
 */
export function appendTownHallPost(
  parent: THREE.Group,
  tools: Pick<TownHallTierTools, "makeBox" | "makeCylinder" | "addMesh" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "wood"
    | "woodLight"
    | "woodDark"
    | "cream"
    | "slate"
    | "ochre"
    | "terracotta"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder, addMesh, unitSphere } = tools;
  const post = new THREE.Group();
  post.name = "townhall-tier1-post";
  if (charm) {
    post.rotation.y = charm.yawSkew;
    post.position.y = charm.plinthSink;
  }
  parent.add(post);

  // Grounded stone pad within 1x1 footprint
  makeBox(post, 0.84, 0.08, 0.72, mats.stone, 0, 0.04, 0, {
    outline: true,
    batter: 0.05,
    belly: 0.015,
  });
  makeBox(post, 0.74, 0.025, 0.62, mats.stoneDark, 0, 0.088, 0, {
    outline: false,
  });

  // Two heavy timber notice board uprights
  for (const sx of [-0.24, 0.24]) {
    makeBox(post, 0.065, 0.72, 0.065, mats.woodDark, sx, 0.45, -0.1, {
      outline: true,
      batter: 0.03,
    });
    // Diagonal foot braces
    makeBox(post, 0.045, 0.18, 0.045, mats.woodDark, sx, 0.18, -0.04, {
      outline: false,
      rotation: [-0.45, 0, 0],
    });
  }

  // Timber notice board backing & frame
  makeBox(post, 0.46, 0.34, 0.045, mats.wood, 0, 0.56, -0.1, {
    outline: true,
  });
  makeBox(post, 0.5, 0.042, 0.065, mats.woodDark, 0, 0.74, -0.1, {
    outline: true,
  });
  makeBox(post, 0.5, 0.042, 0.065, mats.woodDark, 0, 0.38, -0.1, {
    outline: true,
  });

  // Pinned cream parchment notices (front face)
  makeBox(post, 0.14, 0.18, 0.012, mats.cream, -0.12, 0.58, -0.072, {
    outline: false,
    rotation: [0, 0, 0.05],
  });
  makeBox(post, 0.12, 0.14, 0.012, mats.cream, 0.06, 0.6, -0.072, {
    outline: false,
    rotation: [0, 0, -0.06],
  });
  makeBox(post, 0.11, 0.09, 0.012, mats.cream, 0.12, 0.46, -0.072, {
    outline: false,
    rotation: [0, 0, 0.04],
  });
  // Tiny terracotta wax pins
  for (const [px, py] of [
    [-0.12, 0.65],
    [0.06, 0.65],
    [0.12, 0.49],
  ] as const) {
    addMesh(post, unitSphere, mats.terracotta, {
      position: [px, py, -0.062],
      scale: [0.014, 0.014, 0.01],
      outline: false,
    });
  }

  // Small pitched slate cap roof over the notice board
  const capY = 0.84;
  makeBox(post, 0.66, 0.045, 0.24, mats.slate, 0, capY, -0.02, {
    outline: true,
    rotation: [0.42, 0, 0],
  });
  makeBox(post, 0.66, 0.045, 0.24, mats.slate, 0, capY, -0.18, {
    outline: true,
    rotation: [-0.42, 0, 0],
  });
  makeBox(post, 0.68, 0.042, 0.05, mats.woodDark, 0, capY + 0.055, -0.1, {
    outline: true,
  });

  // Wooden bench in front-left
  makeBox(post, 0.42, 0.042, 0.16, mats.woodLight, -0.12, 0.26, 0.18, {
    outline: true,
  });
  for (const bx of [-0.27, 0.03]) {
    makeBox(post, 0.045, 0.16, 0.13, mats.woodDark, bx, 0.17, 0.18, {
      outline: true,
    });
  }

  // Lantern post on right edge
  makeCylinder(post, 0.022, 0.028, 0.68, 6, mats.woodDark, 0.32, 0.43, 0.16, {
    outline: true,
  });
  makeBox(post, 0.14, 0.03, 0.03, mats.woodDark, 0.26, 0.74, 0.16, {
    outline: false,
  });
  makeBox(post, 0.068, 0.088, 0.068, mats.ochre, 0.21, 0.67, 0.16, {
    outline: false,
  });
  makeBox(post, 0.082, 0.025, 0.082, mats.stoneDark, 0.21, 0.72, 0.16, {
    outline: false,
  });

  return post;
}

/**
 * Tier 2 — Guildhall:
 * Half-timbered civic hall on a stone plinth with a front colonnade porch,
 * wide arched doorway, timber balcony rail, warm ochre windows, and pitched
 * terracotta gable roof with ridge beam gated by `showRoof`.
 */
export function appendTownHallGuildhall(
  parent: THREE.Group,
  tools: Pick<TownHallTierTools, "makeBox" | "makeCylinder">,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "cream"
    | "wood"
    | "woodLight"
    | "woodDark"
    | "ochre"
    | "roofTerracotta"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const hall = new THREE.Group();
  hall.name = "townhall-tier2-guildhall";
  if (charm) {
    hall.rotation.y = charm.yawSkew;
    hall.position.y = charm.plinthSink;
  }
  parent.add(hall);

  // Heavy stone plinth within -0.48..0.48
  makeBox(hall, 0.92, 0.14, 0.86, mats.stone, 0, 0.07, 0, {
    outline: true,
    batter: 0.05,
    belly: 0.02,
  });
  // Front stone step
  makeBox(hall, 0.42, 0.06, 0.12, mats.stoneDark, 0, 0.03, 0.41, {
    outline: true,
  });

  // Main plaster civic hall body (shifted slightly back to give room for porch)
  makeBox(hall, 0.8, 0.62, 0.58, mats.cream, 0, 0.45, -0.09, {
    outline: true,
    batter: 0.025,
    belly: 0.014,
  });

  // Half-timber corner posts & mid belt beam
  for (const sx of [-0.39, 0.39]) {
    for (const sz of [-0.37, 0.19]) {
      makeBox(hall, 0.055, 0.64, 0.055, mats.woodDark, sx, 0.45, sz, {
        outline: true,
      });
    }
  }
  // Horizontal timber belt & top plate
  makeBox(hall, 0.84, 0.05, 0.62, mats.woodDark, 0, 0.46, -0.09, {
    outline: true,
  });
  makeBox(hall, 0.84, 0.055, 0.62, mats.woodDark, 0, 0.77, -0.09, {
    outline: true,
  });

  // Vertical front upper framing studs
  for (const sx of [-0.22, 0, 0.22]) {
    makeBox(hall, 0.036, 0.28, 0.036, mats.woodDark, sx, 0.615, 0.205, {
      outline: false,
    });
  }

  // Front colonnade porch deck & 4 timber/stone columns
  makeBox(hall, 0.76, 0.06, 0.24, mats.stoneDark, 0, 0.15, 0.28, {
    outline: true,
  });
  for (const cx of [-0.32, -0.14, 0.14, 0.32]) {
    makeCylinder(hall, 0.032, 0.038, 0.3, 6, mats.woodDark, cx, 0.32, 0.35, {
      outline: true,
    });
  }
  // Porch roof slab / balcony deck
  makeBox(hall, 0.8, 0.048, 0.26, mats.wood, 0, 0.48, 0.29, {
    outline: true,
  });

  // Timber balcony rail above porch
  makeBox(hall, 0.78, 0.034, 0.036, mats.woodDark, 0, 0.6, 0.4, {
    outline: true,
  });
  for (const rx of [-0.36, -0.18, 0, 0.18, 0.36]) {
    makeBox(hall, 0.03, 0.12, 0.03, mats.woodDark, rx, 0.54, 0.4, {
      outline: false,
    });
  }

  // Wide arched doorway (recessed dark oak panel + stone arch cap)
  makeBox(hall, 0.2, 0.26, 0.04, mats.woodDark, 0, 0.28, 0.195, {
    outline: true,
  });
  makeBox(hall, 0.16, 0.06, 0.045, mats.stoneDark, 0, 0.42, 0.2, {
    outline: false,
  });
  makeBox(hall, 0.02, 0.24, 0.015, mats.woodLight, 0, 0.28, 0.22, {
    outline: false,
  });

  // Warm ochre windows (front upper + side walls)
  for (const wx of [-0.3, -0.11, 0.11, 0.3]) {
    makeBox(hall, 0.09, 0.12, 0.022, mats.ochre, wx, 0.62, 0.205, {
      outline: false,
    });
    makeBox(hall, 0.105, 0.02, 0.032, mats.woodDark, wx, 0.555, 0.21, {
      outline: false,
    });
  }
  for (const sx of [-0.405, 0.405]) {
    for (const wz of [-0.22, 0.04]) {
      makeBox(hall, 0.022, 0.13, 0.095, mats.ochre, sx, 0.61, wz, {
        outline: false,
      });
      makeBox(hall, 0.032, 0.02, 0.11, mats.woodDark, sx, 0.54, wz, {
        outline: false,
      });
    }
  }

  // Pitched terracotta gable roof with ridge beam gated by `showRoof`
  if (showRoof) {
    const roofGroup = new THREE.Group();
    roofGroup.name = "townhall-guildhall-roof";
    roofGroup.position.set(0, 0.91, -0.09);
    hall.add(roofGroup);

    // Left/right sloped planes running along X (gable facing ±X)
    makeBox(roofGroup, 0.92, 0.06, 0.44, mats.roofTerracotta, 0, 0.04, 0.16, {
      outline: true,
      rotation: [0.62, 0, 0],
    });
    makeBox(roofGroup, 0.92, 0.06, 0.44, mats.roofTerracotta, 0, 0.04, -0.16, {
      outline: true,
      rotation: [-0.62, 0, 0],
    });
    // Gable fill triangles (stepped cream + timber trims)
    for (const gx of [-0.38, 0.38]) {
      makeBox(roofGroup, 0.045, 0.14, 0.4, mats.cream, gx, -0.06, 0, {
        outline: false,
      });
      makeBox(roofGroup, 0.05, 0.1, 0.22, mats.cream, gx, 0.04, 0, {
        outline: false,
      });
    }
    // Heavy dark timber ridge beam
    makeBox(roofGroup, 0.95, 0.065, 0.075, mats.woodDark, 0, 0.18, 0, {
      outline: true,
    });
  }

  return hall;
}

/**
 * Tier 3 — Additive Clocktower:
 * Tall square central clocktower rising above the hall (`y ~ 1.3-1.85`),
 * cream clock faces on front & back with dark clock hands, open belfry arch,
 * and steep pointed slate spire with finial gated by `showRoof`.
 */
export function appendTownHallClocktower(
  parent: THREE.Group,
  tools: Pick<TownHallTierTools, "makeBox" | "makeCylinder" | "addMesh" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "cream"
    | "woodDark"
    | "slate"
    | "ochre"
    | "roofTerracotta"
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, makeCylinder, addMesh, unitSphere } = tools;
  const tower = new THREE.Group();
  tower.name = "townhall-tier3-clocktower";
  parent.add(tower);

  const tx = 0;
  const tz = -0.09;

  // Square tower shaft rising out of the central hall roof (y ~ 0.92..1.38)
  makeBox(tower, 0.36, 0.46, 0.36, mats.stone, tx, 1.15, tz, {
    outline: true,
    batter: 0.04,
    belly: 0.015,
  });
  // Dark stone cornice collar separating clock face from belfry
  makeBox(tower, 0.41, 0.042, 0.41, mats.stoneDark, tx, 1.39, tz, {
    outline: true,
  });

  // Cream clock faces on front & back (+Z / -Z) with dark hands
  for (const dir of [1, -1] as const) {
    const fz = tz + dir * 0.185;
    // Outer wooden clock bezel
    makeCylinder(tower, 0.105, 0.105, 0.022, 12, mats.woodDark, tx, 1.24, fz, {
      outline: true,
      rotation: [Math.PI / 2, 0, 0],
    });
    // Cream dial face
    makeCylinder(tower, 0.088, 0.088, 0.026, 12, mats.cream, tx, 1.24, fz + dir * 0.004, {
      outline: false,
      rotation: [Math.PI / 2, 0, 0],
    });
    // Hour & minute hands (dark)
    makeBox(tower, 0.014, 0.055, 0.01, mats.stoneDark, tx, 1.265, fz + dir * 0.02, {
      outline: false,
    });
    makeBox(tower, 0.044, 0.012, 0.01, mats.stoneDark, tx + 0.018, 1.24, fz + dir * 0.02, {
      outline: false,
      rotation: [0, 0, -0.3],
    });
  }

  // Open belfry arch stage (4 corner piers + hanging bell accent)
  const belfryBase = 1.41;
  for (const sx of [-0.14, 0.14]) {
    for (const sz of [-0.14, 0.14]) {
      makeBox(tower, 0.065, 0.22, 0.065, mats.stone, tx + sx, belfryBase + 0.11, tz + sz, {
        outline: true,
      });
    }
  }
  // Small hanging ochre/bronze bell inside the open belfry
  makeCylinder(tower, 0.035, 0.06, 0.085, 8, mats.ochre, tx, belfryBase + 0.1, tz, {
    outline: false,
  });
  // Belfry top plate
  makeBox(tower, 0.39, 0.045, 0.39, mats.stoneDark, tx, belfryBase + 0.24, tz, {
    outline: true,
  });

  // Steep pointed slate spire with finial gated by `showRoof`
  if (showRoof) {
    const spireBase = belfryBase + 0.26;
    makeCylinder(tower, 0.012, 0.24, 0.34, 4, mats.slate, tx, spireBase + 0.17, tz, {
      outline: true,
      rotation: [0, Math.PI / 4, 0],
    });
    // Finial orb & spire tip
    makeCylinder(tower, 0.006, 0.014, 0.08, 6, mats.ochre, tx, spireBase + 0.36, tz, {
      outline: false,
    });
    addMesh(tower, unitSphere, mats.ochre, {
      position: [tx, spireBase + 0.34, tz],
      scale: [0.022, 0.022, 0.022],
      outline: false,
    });
  }

  return tower;
}
