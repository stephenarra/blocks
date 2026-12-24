/**
 * Fresh 3-tier Chapel geometry for the live village builder and Hero Studio
 * previews.
 *
 * Palette: pale cut stone + cream masonry + slate pitched roof + warm ochre
 * candlelight and brass bell accents.
 * - Tier 1 (Roadside Shrine): low stone plinth, carved stone pillar/arch alcove
 *   with warm ochre candle glow, tiny pitched slate cap, stone bench.
 * - Tier 2 (Stone Chapel): rectangular pale stone/cream nave on battered stone
 *   base, pitched slate gable roof (gated by showRoof), arched front woodDark
 *   door, tall narrow window lancets on sides, circular rose window accent on
 *   front gable.
 * - Tier 3 (Bell Chapel): additive layer adding a square stone belfry tower at
 *   rear, open bell arches with hanging ochre/dark bell, steep pointed slate
 *   spire & cross finial (gated by showRoof), low stone courtyard wall accent.
 */

import * as THREE from "three";

import type {
  ProceduralCivicTools,
  ProceduralVillageMaterials,
} from "./proceduralCivicCompose";

export interface ChapelTierTools {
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
 * Tier 1 — Roadside Shrine:
 * Low stone plinth, carved stone pillar/arch alcove with warm ochre candle
 * glow, tiny pitched slate cap, and a simple flanking stone bench.
 */
export function appendChapelShrine(
  parent: THREE.Group,
  tools: Pick<ChapelTierTools, "makeBox" | "makeCylinder" | "addMesh" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "cream" | "warmStone" | "slate" | "ochre"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder, addMesh, unitSphere } = tools;
  const shrine = new THREE.Group();
  shrine.name = "chapel-tier1-shrine";
  if (charm) {
    shrine.rotation.y = charm.yawSkew;
    shrine.position.y = charm.plinthSink;
  }
  parent.add(shrine);

  // Low stepped stone plinth
  makeBox(shrine, 0.78, 0.07, 0.66, mats.stoneDark, 0, 0.035, 0, {
    outline: true,
    batter: 0.05,
  });
  makeBox(shrine, 0.68, 0.05, 0.56, mats.stone, 0, 0.095, 0, {
    outline: true,
    batter: 0.04,
  });

  // Carved stone shrine base pedestal
  makeBox(shrine, 0.34, 0.22, 0.28, mats.warmStone, 0, 0.23, -0.06, {
    outline: true,
    batter: 0.04,
  });

  // Pillar/arch alcove backing and side cheeks
  makeBox(shrine, 0.3, 0.34, 0.06, mats.stone, 0, 0.51, -0.15, {
    outline: true,
  });
  for (const sx of [-0.125, 0.125]) {
    makeBox(shrine, 0.055, 0.32, 0.18, mats.cream, sx, 0.5, -0.06, {
      outline: true,
    });
    // Tiny pillar capital
    makeBox(shrine, 0.07, 0.03, 0.2, mats.stoneDark, sx, 0.665, -0.06, {
      outline: false,
    });
  }
  // Arch lintel over the alcove
  makeBox(shrine, 0.34, 0.055, 0.22, mats.stone, 0, 0.7, -0.06, {
    outline: true,
  });

  // Warm ochre candle glow inside the alcove
  makeCylinder(shrine, 0.022, 0.026, 0.085, 8, mats.cream, 0, 0.382, -0.06, {
    outline: false,
  });
  addMesh(shrine, unitSphere, mats.ochre, {
    position: [0, 0.45, -0.06],
    scale: [0.036, 0.052, 0.036],
    outline: false,
  });
  makeBox(shrine, 0.1, 0.015, 0.08, mats.stoneDark, 0, 0.342, -0.06, {
    outline: false,
  });

  // Tiny pitched slate cap
  for (const side of [-1, 1] as const) {
    makeBox(
      shrine,
      0.24,
      0.038,
      0.32,
      mats.slate,
      side * 0.1,
      0.77,
      -0.06,
      {
        outline: true,
        rotation: [0, 0, -side * 0.55],
      }
    );
  }
  // Slate ridge strip + small stone finial
  makeBox(shrine, 0.04, 0.04, 0.33, mats.stoneDark, 0, 0.835, -0.06, {
    outline: false,
  });
  makeBox(shrine, 0.03, 0.08, 0.03, mats.stone, 0, 0.895, -0.06, {
    outline: false,
  });
  makeBox(shrine, 0.065, 0.022, 0.026, mats.stone, 0, 0.91, -0.06, {
    outline: false,
  });

  // Low stone bench in front-left of the shrine
  makeBox(shrine, 0.36, 0.04, 0.14, mats.cream, -0.08, 0.21, 0.18, {
    outline: true,
  });
  for (const bx of [-0.21, 0.05]) {
    makeBox(shrine, 0.055, 0.08, 0.12, mats.stoneDark, bx, 0.155, 0.18, {
      outline: false,
    });
  }

  return shrine;
}

/**
 * Tier 2 — Stone Chapel:
 * Rectangular pale stone/cream nave on a battered stone base, pitched slate
 * gable roof (gated by showRoof), arched front woodDark door, tall narrow
 * window lancets on sides, and a circular rose window accent on the front gable.
 */
export function appendChapelHall(
  parent: THREE.Group,
  tools: Pick<ChapelTierTools, "makeBox" | "makeCylinder">,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "cream" | "warmStone" | "slate" | "woodDark" | "window" | "ochre"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const hall = new THREE.Group();
  hall.name = "chapel-tier2-hall";
  if (charm) {
    hall.rotation.y = charm.yawSkew;
    hall.position.y = charm.plinthSink;
  }
  parent.add(hall);

  // Battered stone base plinth
  makeBox(hall, 0.72, 0.12, 0.88, mats.stoneDark, 0, 0.06, 0, {
    outline: true,
    batter: 0.06,
    belly: 0.014,
  });

  // Front entry step
  makeBox(hall, 0.3, 0.055, 0.1, mats.stone, 0, 0.028, 0.43, {
    outline: false,
  });

  // Pale stone / cream rectangular nave
  const naveW = 0.62;
  const naveH = 0.56;
  const naveD = 0.78;
  const naveY = 0.12 + naveH / 2;
  makeBox(hall, naveW, naveH, naveD, mats.cream, 0, naveY, 0, {
    outline: true,
    batter: 0.03,
    belly: 0.01,
  });

  // Corner stone buttresses / quoins
  for (const sx of [-0.305, 0.305]) {
    for (const sz of [-0.38, 0, 0.38]) {
      makeBox(hall, 0.065, 0.5, 0.065, mats.stone, sx, 0.37, sz, {
        outline: false,
        batter: 0.04,
      });
    }
  }

  // Front gable infill triangle approximation (stepped courses)
  makeBox(hall, 0.56, 0.1, 0.06, mats.warmStone, 0, 0.72, 0.36, {
    outline: true,
  });
  makeBox(hall, 0.4, 0.1, 0.06, mats.warmStone, 0, 0.81, 0.36, {
    outline: false,
  });
  makeBox(hall, 0.22, 0.08, 0.06, mats.warmStone, 0, 0.89, 0.36, {
    outline: false,
  });

  // Rear gable infill
  makeBox(hall, 0.56, 0.1, 0.06, mats.warmStone, 0, 0.72, -0.36, {
    outline: true,
  });
  makeBox(hall, 0.4, 0.1, 0.06, mats.warmStone, 0, 0.81, -0.36, {
    outline: false,
  });
  makeBox(hall, 0.22, 0.08, 0.06, mats.warmStone, 0, 0.89, -0.36, {
    outline: false,
  });

  // Arched front woodDark door
  makeBox(hall, 0.18, 0.26, 0.045, mats.woodDark, 0, 0.25, 0.395, {
    outline: true,
  });
  makeCylinder(hall, 0.09, 0.09, 0.045, 10, mats.woodDark, 0, 0.38, 0.395, {
    outline: false,
    rotation: [Math.PI / 2, 0, 0],
  });
  // Stone door surround trim
  makeBox(hall, 0.23, 0.04, 0.055, mats.stone, 0, 0.47, 0.398, {
    outline: false,
  });
  // Small ochre door lantern
  makeBox(hall, 0.036, 0.046, 0.036, mats.ochre, 0.14, 0.41, 0.42, {
    outline: false,
  });

  // Tall narrow window lancets on both sides
  for (const sx of [-0.315, 0.315]) {
    for (const sz of [-0.19, 0.19]) {
      makeBox(hall, 0.028, 0.28, 0.08, mats.window, sx, 0.42, sz, {
        outline: false,
      });
      makeBox(hall, 0.036, 0.028, 0.11, mats.stoneDark, sx, 0.275, sz, {
        outline: false,
      });
      makeBox(hall, 0.034, 0.028, 0.1, mats.stone, sx, 0.57, sz, {
        outline: false,
      });
    }
  }

  // Circular rose window accent on front gable
  makeCylinder(hall, 0.088, 0.088, 0.032, 12, mats.stoneDark, 0, 0.72, 0.4, {
    outline: false,
    rotation: [Math.PI / 2, 0, 0],
  });
  makeCylinder(hall, 0.068, 0.068, 0.038, 12, mats.window, 0, 0.72, 0.402, {
    outline: false,
    rotation: [Math.PI / 2, 0, 0],
  });
  makeBox(hall, 0.016, 0.13, 0.044, mats.stone, 0, 0.72, 0.406, {
    outline: false,
  });
  makeBox(hall, 0.13, 0.016, 0.044, mats.stone, 0, 0.72, 0.406, {
    outline: false,
  });

  // Pitched slate gable roof
  if (showRoof) {
    const roofGroup = new THREE.Group();
    roofGroup.name = "chapel-hall-roof";
    hall.add(roofGroup);

    for (const side of [-1, 1] as const) {
      makeBox(
        roofGroup,
        0.48,
        0.055,
        0.88,
        mats.slate,
        side * 0.19,
        0.8,
        0,
        {
          outline: true,
          rotation: [0, 0, -side * 0.68],
          batter: 0.02,
        }
      );
    }
    // Ridge beam + tiny front gable cross
    makeBox(roofGroup, 0.065, 0.065, 0.9, mats.stoneDark, 0, 0.96, 0, {
      outline: true,
    });
    makeBox(roofGroup, 0.026, 0.11, 0.026, mats.stone, 0, 1.045, 0.41, {
      outline: false,
    });
    makeBox(roofGroup, 0.075, 0.024, 0.024, mats.stone, 0, 1.07, 0.41, {
      outline: false,
    });
  }

  return hall;
}

/**
 * Tier 3 — Bell Chapel:
 * Additive layer adding a square stone belfry tower at the rear, open bell
 * arches with hanging ochre/dark bell, steep pointed slate spire & cross finial
 * (gated by showRoof), and a low stone courtyard wall accent.
 */
export function appendChapelSteeple(
  parent: THREE.Group,
  tools: Pick<ChapelTierTools, "makeBox" | "makeCylinder">,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "cream" | "warmStone" | "slate" | "ochre"
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const steeple = new THREE.Group();
  steeple.name = "chapel-tier3-steeple";
  parent.add(steeple);

  const towerZ = -0.26;
  const towerW = 0.28;

  // Lower square stone tower shaft anchored into rear of the nave
  makeBox(steeple, towerW, 0.92, towerW, mats.cream, 0, 0.56, towerZ, {
    outline: true,
    batter: 0.03,
  });
  // Stone string-course molding at belfry floor
  makeBox(steeple, 0.32, 0.045, 0.32, mats.stone, 0, 1.02, towerZ, {
    outline: true,
  });

  // Open belfry corner piers (creating open bell arches on all 4 sides)
  for (const sx of [-0.105, 0.105]) {
    for (const sz of [-0.105, 0.105]) {
      makeBox(
        steeple,
        0.07,
        0.3,
        0.07,
        mats.warmStone,
        sx,
        1.19,
        towerZ + sz,
        {
          outline: true,
        }
      );
    }
  }
  // Belfry cornice cap
  makeBox(steeple, 0.33, 0.055, 0.33, mats.stoneDark, 0, 1.36, towerZ, {
    outline: true,
  });

  // Hanging ochre/dark bell inside the open belfry
  makeBox(steeple, 0.03, 0.08, 0.03, mats.stoneDark, 0, 1.29, towerZ, {
    outline: false,
  });
  makeCylinder(steeple, 0.042, 0.072, 0.11, 10, mats.ochre, 0, 1.2, towerZ, {
    outline: false,
  });
  makeCylinder(steeple, 0.018, 0.018, 0.03, 8, mats.stoneDark, 0, 1.135, towerZ, {
    outline: false,
  });

  // Steep pointed slate spire & cross finial
  if (showRoof) {
    makeCylinder(steeple, 0.015, 0.21, 0.56, 4, mats.slate, 0, 1.66, towerZ, {
      outline: true,
      rotation: [0, Math.PI / 4, 0],
    });
    // Cross finial atop the spire
    makeBox(steeple, 0.024, 0.16, 0.024, mats.stoneDark, 0, 2.0, towerZ, {
      outline: false,
    });
    makeBox(steeple, 0.1, 0.024, 0.024, mats.stoneDark, 0, 2.04, towerZ, {
      outline: false,
    });
  }

  // Low stone courtyard wall accent framing the front-left and front-right
  for (const sx of [-0.36, 0.36]) {
    makeBox(steeple, 0.07, 0.16, 0.24, mats.stone, sx, 0.08, 0.34, {
      outline: true,
      batter: 0.04,
    });
    makeBox(steeple, 0.09, 0.032, 0.26, mats.stoneDark, sx, 0.17, 0.34, {
      outline: false,
    });
    // Corner gate post
    makeBox(steeple, 0.09, 0.22, 0.09, mats.warmStone, sx, 0.11, 0.43, {
      outline: true,
    });
  }

  return steeple;
}
