/**
 * Fresh 3-tier Well geometry (Water & Civic Gathering) for the live village
 * builder and Hero Studio previews.
 *
 * Palette: weathered stone + warm dark timber + slate roof + steam cream/smoke.
 * - Tier 1 (Stone Well): circular stone curb ring on a cobblestone apron,
 *   recessed dark water disc, wooden bucket resting on the rim, low timber posts.
 * - Tier 2 (Covered Wellhouse): taller stone well ring, sturdy timber posts
 *   with windlass crank axle and hanging bucket, small stone trough beside it,
 *   and pitched slate/thatch roof cap gated by `showRoof`.
 * - Tier 3 (Village Bathhouse): additive low stone courtyard rim, timber-framed
 *   side pavilion wings, warm lantern posts, steam puffs, and elevated louvered
 *   lantern roof cap gated by `showRoof`.
 */

import * as THREE from "three";

import type {
  ProceduralCivicTools,
  ProceduralVillageMaterials,
} from "./proceduralCivicCompose";

export interface WellTierTools {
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
 * Tier 1 — Stone Well:
 * Circular stone curb ring on a cobblestone apron, recessed dark water disc,
 * wooden bucket resting on the rim, and low timber posts.
 */
export function appendWellStone(
  parent: THREE.Group,
  tools: Pick<WellTierTools, "makeBox" | "makeCylinder">,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "warmStone" | "wood" | "woodDark" | "woodLight"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const well = new THREE.Group();
  well.name = "well-tier1-stone";
  if (charm) {
    well.rotation.y = charm.yawSkew;
    well.position.y = charm.plinthSink;
  }
  parent.add(well);

  // Cobblestone apron base
  makeCylinder(well, 0.42, 0.45, 0.06, 12, mats.warmStone, 0, 0.03, 0, {
    outline: true,
    batter: 0.03,
  });
  // Small accent cobbles around the apron edge
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 + 0.28;
    makeBox(
      well,
      0.085,
      0.03,
      0.075,
      i % 2 === 0 ? mats.stone : mats.stoneDark,
      Math.cos(a) * 0.34,
      0.062,
      Math.sin(a) * 0.34,
      { outline: false, rotation: [0, a, 0] }
    );
  }

  // Circular stone curb ring
  makeCylinder(well, 0.26, 0.28, 0.24, 12, mats.stone, 0, 0.17, 0, {
    outline: true,
    batter: 0.04,
  });
  // Coping stone rim lip
  makeCylinder(well, 0.285, 0.27, 0.055, 12, mats.warmStone, 0, 0.3, 0, {
    outline: true,
  });

  // Recessed dark water disc
  makeCylinder(well, 0.195, 0.195, 0.03, 12, mats.stoneDark, 0, 0.28, 0, {
    outline: false,
  });

  // Low timber posts flanking the curb
  for (const sx of [-0.26, 0.26]) {
    makeBox(well, 0.055, 0.38, 0.055, mats.woodDark, sx, 0.24, 0, {
      outline: true,
      batter: 0.03,
    });
  }
  // Low cross rail cap
  makeBox(well, 0.58, 0.04, 0.05, mats.wood, 0, 0.43, 0, {
    outline: true,
  });

  // Wooden bucket resting on the rim
  makeCylinder(well, 0.06, 0.048, 0.1, 8, mats.wood, 0.14, 0.37, 0.15, {
    outline: true,
  });
  makeCylinder(well, 0.052, 0.052, 0.018, 8, mats.stoneDark, 0.14, 0.415, 0.15, {
    outline: false,
  });
  // Small bucket handle bar
  makeBox(well, 0.11, 0.012, 0.012, mats.woodDark, 0.14, 0.45, 0.15, {
    outline: false,
    rotation: [0, 0.4, 0],
  });

  return well;
}

/**
 * Tier 2 — Covered Wellhouse:
 * Taller stone well ring, sturdy timber posts with windlass crank axle and
 * hanging bucket, small stone trough beside it, and pitched slate/thatch roof
 * cap gated by `showRoof`.
 */
export function appendWellHouse(
  parent: THREE.Group,
  tools: Pick<WellTierTools, "makeBox" | "makeCylinder">,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "warmStone"
    | "wood"
    | "woodDark"
    | "woodLight"
    | "slate"
    | "thatch"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const house = new THREE.Group();
  house.name = "well-tier2-house";
  if (charm) {
    house.rotation.y = charm.yawSkew;
    house.position.y = charm.plinthSink;
  }
  parent.add(house);

  // Flagstone courtyard apron
  makeCylinder(house, 0.43, 0.46, 0.065, 12, mats.warmStone, 0, 0.032, 0, {
    outline: true,
    batter: 0.03,
  });

  // Taller stone well ring
  makeCylinder(house, 0.25, 0.275, 0.34, 12, mats.stone, -0.04, 0.22, 0, {
    outline: true,
    batter: 0.04,
  });
  makeCylinder(house, 0.275, 0.26, 0.06, 12, mats.warmStone, -0.04, 0.4, 0, {
    outline: true,
  });
  // Dark water surface
  makeCylinder(house, 0.19, 0.19, 0.03, 12, mats.stoneDark, -0.04, 0.38, 0, {
    outline: false,
  });

  // Sturdy timber posts on left/right of the well ring
  const postTop = 0.88;
  for (const sx of [-0.32, 0.24]) {
    makeBox(house, 0.065, postTop - 0.06, 0.065, mats.woodDark, sx, 0.06 + (postTop - 0.06) / 2, 0, {
      outline: true,
      batter: 0.02,
    });
    // Knee braces toward ridge beam
    makeBox(
      house,
      0.16,
      0.04,
      0.04,
      mats.woodDark,
      sx < 0 ? sx + 0.07 : sx - 0.07,
      postTop - 0.08,
      0,
      {
        outline: false,
        rotation: [0, 0, sx < 0 ? -0.68 : 0.68],
      }
    );
  }

  // Windlass crank axle & coiled rope
  makeCylinder(house, 0.028, 0.028, 0.56, 8, mats.wood, -0.04, 0.66, 0, {
    outline: true,
    rotation: [0, 0, Math.PI / 2],
  });
  makeCylinder(house, 0.048, 0.048, 0.16, 8, mats.woodLight, -0.04, 0.66, 0, {
    outline: false,
    rotation: [0, 0, Math.PI / 2],
  });
  // Crank handle on right post
  makeBox(house, 0.022, 0.09, 0.022, mats.stoneDark, 0.295, 0.695, 0, {
    outline: false,
  });
  makeBox(house, 0.06, 0.022, 0.022, mats.woodLight, 0.32, 0.73, 0, {
    outline: false,
  });

  // Hanging rope + bucket suspended above water
  makeCylinder(house, 0.01, 0.01, 0.2, 6, mats.woodLight, -0.04, 0.56, 0, {
    outline: false,
  });
  makeCylinder(house, 0.062, 0.05, 0.1, 8, mats.wood, -0.04, 0.45, 0, {
    outline: true,
  });

  // Small stone trough beside the well (right side)
  makeBox(house, 0.19, 0.13, 0.32, mats.stone, 0.34, 0.125, 0.16, {
    outline: true,
    batter: 0.04,
  });
  makeBox(house, 0.13, 0.02, 0.24, mats.stoneDark, 0.34, 0.185, 0.16, {
    outline: false,
  });

  // Pitched slate/thatch roof cap
  if (showRoof) {
    const roof = new THREE.Group();
    roof.name = "well-tier2-roof";
    roof.position.set(-0.04, postTop + 0.02, 0);
    house.add(roof);

    // Ridge beam
    makeBox(roof, 0.78, 0.06, 0.065, mats.woodDark, 0, 0.22, 0, {
      outline: true,
    });
    // Two pitched slate planes with thatch ridge cap
    for (const side of [-1, 1] as const) {
      makeBox(roof, 0.78, 0.055, 0.46, mats.slate, 0, 0.11, side * 0.18, {
        outline: true,
        rotation: [side * 0.56, 0, 0],
      });
      // Exposed timber fascia
      makeBox(roof, 0.8, 0.04, 0.03, mats.woodDark, 0, 0.01, side * 0.37, {
        outline: false,
      });
    }
    // Warm thatch ridge crest
    makeBox(roof, 0.8, 0.055, 0.11, mats.thatch, 0, 0.245, 0, {
      outline: true,
    });
  }

  return house;
}

/**
 * Tier 3 — Village Bathhouse (additive):
 * Low stone courtyard rim, timber-framed side pavilion wings, warm lantern
 * posts, steam puffs (`unitSphere` cream/smoke), and elevated louvered lantern
 * roof cap gated by `showRoof`.
 */
export function appendWellBathhouse(
  parent: THREE.Group,
  tools: Pick<WellTierTools, "makeBox" | "makeCylinder" | "addMesh" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "warmStone"
    | "cream"
    | "wood"
    | "woodDark"
    | "woodLight"
    | "slate"
    | "ochre"
    | "smoke"
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, makeCylinder, addMesh, unitSphere } = tools;
  const bath = new THREE.Group();
  bath.name = "well-tier3-bathhouse";
  parent.add(bath);

  // Low stone courtyard rim around the 1x1 perimeter
  makeBox(bath, 0.92, 0.1, 0.06, mats.stone, 0, 0.06, 0.43, {
    outline: true,
    batter: 0.04,
  });
  makeBox(bath, 0.92, 0.1, 0.06, mats.stone, 0, 0.06, -0.43, {
    outline: true,
    batter: 0.04,
  });
  makeBox(bath, 0.06, 0.1, 0.8, mats.stone, -0.43, 0.06, 0, {
    outline: true,
  });
  makeBox(bath, 0.06, 0.1, 0.8, mats.stone, 0.43, 0.06, 0, {
    outline: true,
  });

  // Timber-framed side pavilion wings (left & right)
  for (const side of [-1, 1] as const) {
    const wx = side * 0.36;
    // Half-height cream plaster wall panel
    makeBox(bath, 0.055, 0.42, 0.56, mats.cream, wx, 0.31, -0.02, {
      outline: true,
    });
    // Timber frame vertical posts & top plate
    for (const pz of [-0.3, 0.26]) {
      makeBox(bath, 0.065, 0.72, 0.065, mats.woodDark, wx, 0.46, pz, {
        outline: true,
      });
    }
    makeBox(bath, 0.08, 0.055, 0.64, mats.woodDark, wx, 0.83, -0.02, {
      outline: true,
    });
    // Mid horizontal rail
    makeBox(bath, 0.065, 0.035, 0.58, mats.wood, wx, 0.52, -0.02, {
      outline: false,
    });
  }

  // Warm lantern posts at the front courtyard corners
  for (const sx of [-0.36, 0.36]) {
    makeBox(bath, 0.045, 0.46, 0.045, mats.woodDark, sx, 0.3, 0.38, {
      outline: true,
    });
    makeBox(bath, 0.075, 0.09, 0.075, mats.ochre, sx, 0.56, 0.38, {
      outline: false,
    });
    makeBox(bath, 0.1, 0.03, 0.1, mats.stoneDark, sx, 0.615, 0.38, {
      outline: false,
    });
  }

  // Soft steam puffs rising from the central bath court
  addMesh(bath, unitSphere, mats.smoke, {
    position: [-0.05, 0.62, 0.02],
    scale: [0.11, 0.08, 0.1],
    outline: false,
  });
  addMesh(bath, unitSphere, mats.cream, {
    position: [0.06, 0.72, -0.04],
    scale: [0.09, 0.07, 0.085],
    outline: false,
  });
  addMesh(bath, unitSphere, mats.smoke, {
    position: [-0.01, 0.84, 0.0],
    scale: [0.07, 0.055, 0.07],
    outline: false,
  });

  // Elevated louvered lantern roof cap
  if (showRoof) {
    const cupola = new THREE.Group();
    cupola.name = "well-tier3-lantern-roof";
    cupola.position.set(0, 1.18, 0);
    bath.add(cupola);

    // Louvered wooden lantern neck
    makeBox(cupola, 0.38, 0.14, 0.34, mats.wood, 0, 0.05, 0, {
      outline: true,
    });
    for (const ly of [0.02, 0.06, 0.1]) {
      makeBox(cupola, 0.4, 0.016, 0.36, mats.woodDark, 0, ly, 0, {
        outline: false,
      });
    }
    // Warm glow slit inside louvers
    makeBox(cupola, 0.32, 0.06, 0.28, mats.ochre, 0, 0.05, 0, {
      outline: false,
    });

    // Shallow slate lantern cap
    makeCylinder(cupola, 0.05, 0.32, 0.18, 4, mats.slate, 0, 0.2, 0, {
      outline: true,
      rotation: [0, Math.PI / 4, 0],
    });
    // Finial stone bead
    makeCylinder(cupola, 0.022, 0.036, 0.06, 6, mats.warmStone, 0, 0.3, 0, {
      outline: false,
    });
  }

  return bath;
}
