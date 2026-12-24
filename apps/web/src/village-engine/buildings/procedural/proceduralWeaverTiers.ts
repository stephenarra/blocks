/**
 * Fresh 3-tier Weaver geometry (Cloth & Dye) for the live village builder
 * and Hero Studio previews.
 *
 * Palette: weathered dark timber + warm cream cloth + terracotta, ochre, and
 * slate dyed textiles on a stone-grounded shed.
 * - Tier 1 (Loom Frame): low timber platform, upright wooden A-frame weaving
 *   loom with stretched cream cloth panel, small dye bucket, rolled fabric bundle.
 * - Tier 2 (Dye Shed): open-front weathered timber shed, colorful hanging cloth
 *   bolts, pitched timber/slate shed roof, row of dye vats on stone pads, and
 *   spinning wheel silhouette.
 * - Tier 3 (Weaver's Guild): additive upper loft drying gallery, strung
 *   banner/pennant line with colorful cloth strips, stacked dyed fabric bolts,
 *   and roof ridge finial.
 */

import * as THREE from "three";

import type {
  ProceduralCivicTools,
  ProceduralVillageMaterials,
} from "./proceduralCivicCompose";

export interface WeaverTierTools {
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

/**
 * Tier 1 — Loom Frame:
 * Low timber platform, upright wooden A-frame weaving loom with stretched
 * cream cloth panel, small dye bucket (`stoneDark`), and rolled fabric bundle.
 */
export function appendWeaverLoom(
  parent: THREE.Group,
  tools: Pick<WeaverTierTools, "makeBox" | "makeCylinder">,
  mats: Pick<
    ProceduralVillageMaterials,
    | "wood"
    | "woodLight"
    | "woodDark"
    | "stoneDark"
    | "cream"
    | "terracotta"
    | "ochre"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const loom = new THREE.Group();
  loom.name = "weaver-tier1-loom";
  if (charm) {
    loom.rotation.y = charm.yawSkew;
    loom.position.y = charm.plinthSink;
  }
  parent.add(loom);

  // Corner stone pads so the platform reads grounded on uneven ground
  for (const sx of [-0.36, 0.36]) {
    for (const sz of [-0.26, 0.26]) {
      makeBox(loom, 0.1, 0.045, 0.1, mats.stoneDark, sx, 0.022, sz, {
        outline: false,
      });
    }
  }

  // Low timber plank platform
  makeBox(loom, 0.86, 0.05, 0.66, mats.wood, 0, 0.06, 0, {
    outline: true,
    batter: 0.04,
    belly: 0.012,
  });
  for (const pz of [-0.22, -0.07, 0.08, 0.23]) {
    makeBox(loom, 0.84, 0.016, 0.11, mats.woodLight, 0, 0.09, pz, {
      outline: false,
    });
  }

  // Upright wooden A-frame weaving loom (center-back)
  const loomX = -0.08;
  const loomZ = -0.06;
  for (const sideX of [-0.2, 0.2]) {
    makeBox(
      loom,
      0.045,
      0.66,
      0.045,
      mats.woodDark,
      loomX + sideX,
      0.4,
      loomZ + 0.06,
      {
        outline: true,
        rotation: [-0.2, 0, 0],
      }
    );
    makeBox(
      loom,
      0.045,
      0.66,
      0.045,
      mats.woodDark,
      loomX + sideX,
      0.4,
      loomZ - 0.1,
      {
        outline: true,
        rotation: [0.2, 0, 0],
      }
    );
  }
  // Top ridge beam, cloth roller, and lower warp beam
  makeBox(loom, 0.5, 0.05, 0.055, mats.woodDark, loomX, 0.7, loomZ - 0.02, {
    outline: true,
  });
  makeBox(loom, 0.46, 0.04, 0.04, mats.woodLight, loomX, 0.24, loomZ + 0.02, {
    outline: false,
  });
  makeBox(loom, 0.46, 0.032, 0.036, mats.wood, loomX, 0.48, loomZ, {
    outline: false,
  });

  // Stretched cream cloth panel between the beams
  makeBox(loom, 0.34, 0.4, 0.02, mats.cream, loomX, 0.45, loomZ, {
    outline: true,
  });
  // Thin warp yarn accents along the top of the panel
  for (let i = -2; i <= 2; i += 1) {
    makeBox(
      loom,
      0.012,
      0.09,
      0.012,
      mats.woodLight,
      loomX + i * 0.065,
      0.64,
      loomZ - 0.01,
      { outline: false }
    );
  }

  // Small stoneDark dye bucket (front-right)
  if (makeCylinder) {
    makeCylinder(loom, 0.085, 0.07, 0.15, 10, mats.stoneDark, 0.27, 0.16, 0.14, {
      outline: true,
    });
    makeCylinder(loom, 0.068, 0.068, 0.02, 8, mats.terracotta, 0.27, 0.225, 0.14, {
      outline: false,
    });
  } else {
    makeBox(loom, 0.15, 0.15, 0.15, mats.stoneDark, 0.27, 0.16, 0.14, {
      outline: true,
      batter: 0.08,
    });
    makeBox(loom, 0.11, 0.02, 0.11, mats.terracotta, 0.27, 0.23, 0.14, {
      outline: false,
    });
  }

  // Rolled fabric bundle resting at front-left
  makeBox(loom, 0.26, 0.08, 0.08, mats.ochre, -0.26, 0.13, 0.19, {
    outline: true,
    rotation: [0, 0.22, 0],
  });
  makeBox(loom, 0.22, 0.07, 0.07, mats.cream, -0.24, 0.19, 0.16, {
    outline: true,
    rotation: [0, -0.14, 0],
  });

  // Small weaver's stool in front of the loom
  makeBox(loom, 0.18, 0.032, 0.12, mats.wood, loomX, 0.2, loomZ + 0.2, {
    outline: false,
  });
  for (const sx of [-0.065, 0.065]) {
    makeBox(
      loom,
      0.03,
      0.11,
      0.09,
      mats.woodDark,
      loomX + sx,
      0.135,
      loomZ + 0.2,
      { outline: false }
    );
  }

  return loom;
}

/**
 * Tier 2 — Dye Shed:
 * Open-front weathered timber shed, colorful hanging cloth bolts (`terracotta`,
 * `ochre`, `cream`, `slate`), pitched timber/slate shed roof gated by
 * `showRoof`, row of dye vats on stone pads, and spinning wheel silhouette.
 */
export function appendWeaverDyeShed(
  parent: THREE.Group,
  tools: Pick<WeaverTierTools, "makeBox" | "makeCylinder">,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "wood"
    | "woodLight"
    | "woodDark"
    | "slate"
    | "cream"
    | "terracotta"
    | "ochre"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const shed = new THREE.Group();
  shed.name = "weaver-tier2-dyeshed";
  if (charm) {
    shed.rotation.y = charm.yawSkew;
    shed.position.y = charm.plinthSink;
  }
  parent.add(shed);

  // Low weathered stone foundation slab
  makeBox(shed, 0.9, 0.09, 0.78, mats.stone, 0, 0.045, -0.02, {
    outline: true,
    batter: 0.06,
    belly: 0.02,
  });

  // Back wall (dark weathered timber) + side half-walls for open-front read
  makeBox(shed, 0.78, 0.6, 0.06, mats.woodDark, 0, 0.39, -0.34, {
    outline: true,
    batter: 0.04,
  });
  makeBox(shed, 0.06, 0.42, 0.42, mats.wood, -0.38, 0.3, -0.12, {
    outline: true,
  });
  makeBox(shed, 0.06, 0.34, 0.36, mats.wood, 0.38, 0.26, -0.15, {
    outline: true,
  });

  // 4 heavy dark timber corner posts (taller in front for shed pitch)
  const frontTop = 0.88;
  const backTop = 0.68;
  for (const px of [-0.38, 0.38]) {
    makeBox(
      shed,
      0.075,
      frontTop - 0.08,
      0.075,
      mats.woodDark,
      px,
      0.08 + (frontTop - 0.08) / 2,
      0.28,
      { outline: true }
    );
    makeBox(
      shed,
      0.075,
      backTop - 0.08,
      0.075,
      mats.woodDark,
      px,
      0.08 + (backTop - 0.08) / 2,
      -0.34,
      { outline: true }
    );
  }

  // Front top lintel beam + rear plate + knee braces
  makeBox(shed, 0.84, 0.068, 0.08, mats.woodDark, 0, frontTop, 0.28, {
    outline: true,
  });
  makeBox(shed, 0.84, 0.06, 0.075, mats.woodDark, 0, backTop, -0.34, {
    outline: true,
  });
  for (const [bx, rotZ] of [
    [-0.31, -0.68],
    [0.31, 0.68],
  ] as const) {
    makeBox(shed, 0.18, 0.042, 0.042, mats.woodDark, bx, frontTop - 0.1, 0.28, {
      outline: false,
      rotation: [0, 0, rotZ],
    });
  }

  // Hanging cloth bolts draped across the open front rail
  const boltColors: readonly THREE.Material[] = [
    mats.terracotta,
    mats.ochre,
    mats.cream,
    mats.slate,
  ];
  const boltXPositions = [-0.24, -0.08, 0.08, 0.24];
  const boltLengths = [0.34, 0.28, 0.38, 0.31];
  for (let i = 0; i < boltColors.length; i += 1) {
    const bx = boltXPositions[i]!;
    const bl = boltLengths[i]!;
    makeBox(shed, 0.11, bl, 0.032, boltColors[i]!, bx, frontTop - 0.06 - bl / 2, 0.26, {
      outline: true,
    });
  }

  // Pitched timber/slate shed roof (high front → low back)
  if (showRoof) {
    const roofGroup = new THREE.Group();
    roofGroup.name = "weaver-shed-roof";
    roofGroup.position.set(0, (frontTop + backTop) / 2 + 0.04, -0.03);
    roofGroup.rotation.x = -0.3;
    shed.add(roofGroup);

    makeBox(roofGroup, 0.94, 0.06, 0.86, mats.slate, 0, 0.03, 0, {
      outline: true,
      batter: 0.03,
      belly: 0.014,
    });
    makeBox(roofGroup, 0.96, 0.052, 0.04, mats.woodDark, 0, 0.015, 0.43, {
      outline: true,
    });
    makeBox(roofGroup, 0.96, 0.048, 0.04, mats.woodDark, 0, 0.015, -0.43, {
      outline: true,
    });
    for (const rx of [-0.32, -0.11, 0.11, 0.32]) {
      makeBox(roofGroup, 0.042, 0.038, 0.82, mats.woodDark, rx, -0.015, 0, {
        outline: false,
      });
    }
  }

  // Row of dye vats on stone pads inside/front-left
  const vatLiquids: readonly THREE.Material[] = [
    mats.terracotta,
    mats.ochre,
    mats.slate,
  ];
  for (let i = 0; i < 3; i += 1) {
    const vx = -0.22 + i * 0.19;
    const vz = -0.14;
    makeBox(shed, 0.16, 0.035, 0.16, mats.stoneDark, vx, 0.105, vz, {
      outline: false,
    });
    if (makeCylinder) {
      makeCylinder(shed, 0.072, 0.062, 0.16, 10, mats.woodDark, vx, 0.2, vz, {
        outline: true,
      });
      makeCylinder(shed, 0.058, 0.058, 0.018, 8, vatLiquids[i]!, vx, 0.275, vz, {
        outline: false,
      });
    } else {
      makeBox(shed, 0.13, 0.16, 0.13, mats.woodDark, vx, 0.2, vz, {
        outline: true,
        batter: 0.06,
      });
      makeBox(shed, 0.1, 0.02, 0.1, vatLiquids[i]!, vx, 0.28, vz, {
        outline: false,
      });
    }
  }

  // Spinning wheel silhouette (interior right)
  const wheelX = 0.25;
  const wheelZ = 0.06;
  makeBox(shed, 0.18, 0.03, 0.09, mats.wood, wheelX, 0.12, wheelZ, {
    outline: false,
  });
  makeBox(shed, 0.03, 0.16, 0.03, mats.woodDark, wheelX - 0.04, 0.2, wheelZ, {
    outline: false,
  });
  makeBox(shed, 0.03, 0.12, 0.03, mats.woodDark, wheelX + 0.05, 0.18, wheelZ, {
    outline: false,
  });
  if (makeCylinder) {
    makeCylinder(shed, 0.095, 0.095, 0.026, 12, mats.woodLight, wheelX - 0.04, 0.31, wheelZ, {
      outline: true,
      rotation: [Math.PI / 2, 0, 0],
    });
  } else {
    makeBox(shed, 0.17, 0.17, 0.03, mats.woodLight, wheelX - 0.04, 0.31, wheelZ, {
      outline: true,
    });
  }

  return shed;
}

/**
 * Tier 3 — Weaver's Guild (additive):
 * Upper loft drying gallery, strung banner/pennant line with colorful cloth
 * strips, stacked dyed fabric bolts, and roof ridge finial gated by `showRoof`.
 */
export function appendWeaverGuild(
  parent: THREE.Group,
  tools: Pick<WeaverTierTools, "makeBox" | "addMesh" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    | "wood"
    | "woodLight"
    | "woodDark"
    | "stone"
    | "stoneDark"
    | "cream"
    | "terracotta"
    | "ochre"
    | "slate"
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, addMesh, unitSphere } = tools;
  const guild = new THREE.Group();
  guild.name = "weaver-tier3-guild";
  parent.add(guild);

  // Upper loft drying gallery deck and timber posts
  makeBox(guild, 0.84, 0.045, 0.3, mats.wood, 0, 0.94, -0.2, {
    outline: true,
  });
  for (const px of [-0.36, 0.36]) {
    makeBox(guild, 0.055, 0.38, 0.055, mats.woodDark, px, 1.13, -0.31, {
      outline: true,
    });
    makeBox(guild, 0.05, 0.34, 0.05, mats.woodDark, px, 1.11, -0.07, {
      outline: true,
    });
  }
  // Gallery railing
  makeBox(guild, 0.78, 0.032, 0.032, mats.woodLight, 0, 1.08, -0.07, {
    outline: false,
  });
  for (const rx of [-0.24, -0.08, 0.08, 0.24]) {
    makeBox(guild, 0.024, 0.14, 0.024, mats.woodDark, rx, 1.01, -0.07, {
      outline: false,
    });
  }

  // Loft drying crossbar with hanging cloth strips
  makeBox(guild, 0.78, 0.035, 0.035, mats.woodDark, 0, 1.28, -0.18, {
    outline: true,
  });
  const bannerMats: readonly THREE.Material[] = [
    mats.terracotta,
    mats.ochre,
    mats.cream,
    mats.slate,
    mats.terracotta,
  ];
  for (let i = 0; i < bannerMats.length; i += 1) {
    const sx = -0.26 + i * 0.13;
    const h = i % 2 === 0 ? 0.2 : 0.15;
    makeBox(guild, 0.075, h, 0.022, bannerMats[i]!, sx, 1.26 - h / 2, -0.18, {
      outline: false,
    });
  }

  // Strung front pennant line between the upper corners
  makeBox(guild, 0.76, 0.016, 0.016, mats.stoneDark, 0, 1.02, 0.31, {
    outline: false,
  });
  for (let i = 0; i < 5; i += 1) {
    const px = -0.24 + i * 0.12;
    makeBox(
      guild,
      0.06,
      0.095,
      0.018,
      bannerMats[i]!,
      px,
      0.96,
      0.31,
      { outline: false, rotation: [0, 0, 0.06 * (i % 2 === 0 ? 1 : -1)] }
    );
  }

  // Stacked dyed fabric bolts on the side ground pad
  makeBox(guild, 0.26, 0.075, 0.12, mats.terracotta, -0.29, 0.13, 0.32, {
    outline: true,
  });
  makeBox(guild, 0.24, 0.07, 0.11, mats.ochre, -0.28, 0.2, 0.31, {
    outline: true,
    rotation: [0, 0.08, 0],
  });
  makeBox(guild, 0.22, 0.065, 0.1, mats.slate, -0.29, 0.265, 0.32, {
    outline: false,
    rotation: [0, -0.06, 0],
  });

  // Roof ridge finial / weathervane spire gated by showRoof
  if (showRoof) {
    makeBox(guild, 0.04, 0.22, 0.04, mats.stoneDark, 0, 1.4, -0.2, {
      outline: true,
    });
    addMesh(guild, unitSphere, mats.ochre, {
      position: [0, 1.52, -0.2],
      scale: [0.05, 0.05, 0.05],
      outline: false,
    });
    makeBox(guild, 0.14, 0.032, 0.02, mats.terracotta, 0.07, 1.46, -0.2, {
      outline: false,
    });
  }

  return guild;
}
