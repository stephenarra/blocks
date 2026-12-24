/**
 * Fresh 3-tier Observatory geometry (Sky & Navigation) for the live village
 * builder and Hero Studio previews.
 *
 * Palette: cream/warmStone tower + dark stone plinth + timber gallery +
 * terracotta/copper dome with brass/ochre accents.
 * - Tier 1 (Sundial Post): stepped circular stone plinth, carved sundial table
 *   with angled ochre gnomon, low stone bench, and chart stand.
 * - Tier 2 (Stargazer Tower): battered cylindrical cream/warmStone tower on
 *   dark stone base, arched woodDark doorway, narrow vertical window slits,
 *   wrap-around timber gallery balcony with railing posts gated by `showRoof`.
 * - Tier 3 (Grand Observatory): additive hemispherical terracotta dome
 *   (`unitSphere` half-dome) gated by `showRoof`, angled protruding telescope
 *   tube, small side study annex with pitched roof, and glowing ochre beacon.
 */

import * as THREE from "three";

import type {
  ProceduralCivicTools,
  ProceduralVillageMaterials,
} from "./proceduralCivicCompose";

export interface ObservatoryTierTools {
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
 * Tier 1 — Sundial Post:
 * Stepped circular stone plinth, carved sundial table with angled ochre
 * gnomon, low stone bench, and angled star-chart stand.
 */
export function appendObservatorySundial(
  parent: THREE.Group,
  tools: Pick<ObservatoryTierTools, "makeBox" | "makeCylinder">,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "cream" | "warmStone" | "wood" | "woodDark" | "ochre"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const sundial = new THREE.Group();
  sundial.name = "observatory-tier1-sundial";
  if (charm) {
    sundial.rotation.y = charm.yawSkew;
    sundial.position.y = charm.plinthSink;
  }
  parent.add(sundial);

  // Stepped circular stone plinth
  makeCylinder(sundial, 0.36, 0.4, 0.06, 12, mats.stoneDark, 0, 0.03, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  makeCylinder(sundial, 0.28, 0.31, 0.05, 12, mats.stone, 0, 0.085, 0, {
    outline: true,
    edgeThreshold: 40,
  });

  // Carved sundial pedestal and dial table
  makeCylinder(sundial, 0.075, 0.095, 0.32, 8, mats.warmStone, 0, 0.27, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  makeCylinder(sundial, 0.14, 0.125, 0.045, 10, mats.cream, 0, 0.45, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  // Recessed dial face
  makeCylinder(sundial, 0.115, 0.115, 0.012, 10, mats.stoneDark, 0, 0.478, 0, {
    outline: false,
  });
  // Angled ochre gnomon blade
  makeBox(sundial, 0.016, 0.13, 0.09, mats.ochre, 0, 0.535, -0.01, {
    outline: false,
    rotation: [-0.48, 0, 0],
  });
  // Tiny brass collar ring at pedestal cap
  makeCylinder(sundial, 0.09, 0.09, 0.018, 8, mats.ochre, 0, 0.422, 0, {
    outline: false,
  });

  // Low stone bench (left-front)
  makeBox(sundial, 0.24, 0.045, 0.11, mats.stone, -0.22, 0.2, 0.22, {
    outline: true,
    rotation: [0, 0.55, 0],
  });
  for (const offset of [-0.07, 0.07]) {
    makeBox(
      sundial,
      0.045,
      0.11,
      0.085,
      mats.stoneDark,
      -0.22 + offset * Math.cos(0.55),
      0.12,
      0.22 - offset * Math.sin(0.55),
      { outline: true, rotation: [0, 0.55, 0] }
    );
  }

  // Timber star-chart stand (right-rear)
  const standX = 0.24;
  const standZ = -0.14;
  makeBox(sundial, 0.045, 0.36, 0.045, mats.woodDark, standX, 0.25, standZ, {
    outline: true,
  });
  makeBox(sundial, 0.11, 0.03, 0.11, mats.woodDark, standX, 0.095, standZ, {
    outline: false,
  });
  makeBox(sundial, 0.2, 0.15, 0.024, mats.wood, standX, 0.43, standZ, {
    outline: true,
    rotation: [-0.55, -0.45, 0],
  });
  // Parchment chart sheet on the lectern
  makeBox(
    sundial,
    0.16,
    0.115,
    0.012,
    mats.cream,
    standX - 0.008,
    0.442,
    standZ + 0.01,
    { outline: false, rotation: [-0.55, -0.45, 0] }
  );

  return sundial;
}

/**
 * Tier 2 — Stargazer Tower:
 * Battered cylindrical cream/warmStone tower on dark stone base, arched
 * woodDark doorway, narrow vertical window slits, and wrap-around timber
 * gallery balcony with railing posts gated by `showRoof`.
 */
export function appendObservatoryTower(
  parent: THREE.Group,
  tools: Pick<ObservatoryTierTools, "makeBox" | "makeCylinder">,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "cream"
    | "warmStone"
    | "wood"
    | "woodDark"
    | "window"
    | "ochre"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const tower = new THREE.Group();
  tower.name = "observatory-tier2-tower";
  if (charm) {
    tower.rotation.y = charm.yawSkew;
    tower.position.y = charm.plinthSink;
  }
  parent.add(tower);

  // Dark stone base plinth
  makeCylinder(tower, 0.34, 0.38, 0.14, 12, mats.stoneDark, 0, 0.07, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  makeCylinder(tower, 0.3, 0.32, 0.06, 12, mats.stone, 0, 0.17, 0, {
    outline: true,
    edgeThreshold: 40,
  });

  // Battered cylindrical tower shaft (cream lower, warmStone mid/upper collar)
  makeCylinder(tower, 0.245, 0.285, 0.56, 12, mats.cream, 0, 0.48, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  makeCylinder(tower, 0.23, 0.25, 0.34, 12, mats.warmStone, 0, 0.93, 0, {
    outline: true,
    edgeThreshold: 40,
  });
  // Subtle stone stringcourse band between courses
  makeCylinder(tower, 0.262, 0.262, 0.036, 12, mats.stone, 0, 0.755, 0, {
    outline: false,
  });

  // Arched woodDark doorway (front +Z)
  makeBox(tower, 0.16, 0.24, 0.055, mats.stoneDark, 0, 0.3, 0.268, {
    outline: true,
  });
  makeBox(tower, 0.12, 0.2, 0.035, mats.woodDark, 0, 0.285, 0.286, {
    outline: true,
  });
  makeCylinder(tower, 0.06, 0.06, 0.036, 8, mats.woodDark, 0, 0.385, 0.286, {
    outline: false,
    rotation: [Math.PI / 2, 0, 0],
  });
  // Small doorway step
  makeBox(tower, 0.22, 0.045, 0.1, mats.stone, 0, 0.16, 0.34, {
    outline: true,
  });

  // Narrow vertical window slits around the upper shaft
  const slitAngles = [0.65, -0.65, Math.PI - 0.55, Math.PI + 0.55];
  for (const angle of slitAngles) {
    const r = 0.248;
    makeBox(
      tower,
      0.042,
      0.16,
      0.028,
      mats.window,
      Math.sin(angle) * r,
      0.64,
      Math.cos(angle) * r,
      { outline: false, rotation: [0, angle, 0] }
    );
    makeBox(
      tower,
      0.062,
      0.024,
      0.04,
      mats.stoneDark,
      Math.sin(angle) * (r + 0.008),
      0.555,
      Math.cos(angle) * (r + 0.008),
      { outline: false, rotation: [0, angle, 0] }
    );
  }

  // Wrap-around timber gallery balcony with railing posts (gated by showRoof)
  if (showRoof) {
    const galleryY = 1.08;
    const gallery = new THREE.Group();
    gallery.name = "observatory-gallery";
    tower.add(gallery);

    // Balcony deck ring
    makeCylinder(gallery, 0.35, 0.32, 0.055, 12, mats.wood, 0, galleryY, 0, {
      outline: true,
      edgeThreshold: 40,
    });
    // Under-deck timber brackets
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      makeBox(
        gallery,
        0.04,
        0.09,
        0.09,
        mats.woodDark,
        Math.sin(a) * 0.27,
        galleryY - 0.06,
        Math.cos(a) * 0.27,
        { outline: false, rotation: [0, a, 0] }
      );
    }
    // Railing posts + top handrail segments
    const postCount = 10;
    const railR = 0.325;
    for (let i = 0; i < postCount; i += 1) {
      const a = (i / postCount) * Math.PI * 2;
      makeBox(
        gallery,
        0.028,
        0.15,
        0.028,
        mats.woodDark,
        Math.sin(a) * railR,
        galleryY + 0.1,
        Math.cos(a) * railR,
        { outline: false }
      );
      const nextA = ((i + 1) / postCount) * Math.PI * 2;
      const midA = (a + nextA) / 2;
      const segLen = 2 * railR * Math.sin(Math.PI / postCount);
      makeBox(
        gallery,
        segLen + 0.015,
        0.028,
        0.028,
        mats.woodDark,
        Math.sin(midA) * railR * Math.cos(Math.PI / postCount),
        galleryY + 0.175,
        Math.cos(midA) * railR * Math.cos(Math.PI / postCount),
        { outline: false, rotation: [0, midA, 0] }
      );
    }
    // Warm hanging lantern at the front gallery post
    makeBox(gallery, 0.042, 0.056, 0.042, mats.ochre, 0, galleryY + 0.21, railR, {
      outline: false,
    });
  }

  return tower;
}

/**
 * Tier 3 — Additive Grand Observatory:
 * Hemispherical terracotta/copper-toned dome (`unitSphere` half-dome) gated
 * by `showRoof`, angled protruding telescope tube, small side study annex
 * with pitched roof, and glowing brass/ochre beacon accent.
 */
export function appendObservatoryDome(
  parent: THREE.Group,
  tools: ObservatoryTierTools,
  mats: Pick<
    ProceduralVillageMaterials,
    | "terracotta"
    | "roofTerracotta"
    | "stone"
    | "stoneDark"
    | "cream"
    | "woodDark"
    | "window"
    | "ochre"
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, makeCylinder, addMesh, unitSphere } = tools;
  const domeGroup = new THREE.Group();
  domeGroup.name = "observatory-tier3-dome";
  parent.add(domeGroup);

  // Small side study annex (right-rear) keeping within -0.48..0.48
  const annex = new THREE.Group();
  annex.name = "observatory-study-annex";
  annex.position.set(0.28, 0, -0.06);
  domeGroup.add(annex);

  makeBox(annex, 0.26, 0.1, 0.28, mats.stoneDark, 0, 0.05, 0, {
    outline: true,
  });
  makeBox(annex, 0.24, 0.34, 0.26, mats.cream, 0, 0.27, 0, {
    outline: true,
  });
  makeBox(annex, 0.075, 0.11, 0.025, mats.window, 0.12, 0.29, 0.02, {
    outline: false,
  });
  if (showRoof) {
    // Simple pitched terracotta roof on the study annex
    makeBox(annex, 0.17, 0.045, 0.3, mats.roofTerracotta, -0.055, 0.48, 0, {
      outline: true,
      rotation: [0, 0, 0.48],
    });
    makeBox(annex, 0.17, 0.045, 0.3, mats.roofTerracotta, 0.055, 0.48, 0, {
      outline: true,
      rotation: [0, 0, -0.48],
    });
  }

  // Grand dome & telescope (gated by showRoof)
  if (showRoof) {
    const domeBaseY = 1.1;

    // Stone drum collar supporting the dome
    makeCylinder(domeGroup, 0.26, 0.27, 0.1, 12, mats.stone, 0, domeBaseY + 0.04, 0, {
      outline: true,
      edgeThreshold: 40,
    });

    // Hemispherical terracotta/copper-toned dome using unitSphere half-dome
    addMesh(domeGroup, unitSphere, mats.terracotta, {
      position: [0, domeBaseY + 0.09, 0],
      scale: [0.275, 0.275, 0.275],
      outline: true,
    });

    // Vertical shutter seam ribs
    makeBox(domeGroup, 0.022, 0.26, 0.52, mats.stoneDark, 0, domeBaseY + 0.22, 0, {
      outline: false,
    });

    // Angled protruding telescope tube emerging toward front-left sky
    const scope = new THREE.Group();
    scope.name = "observatory-telescope";
    scope.position.set(-0.04, domeBaseY + 0.24, 0.1);
    scope.rotation.set(-0.78, -0.25, 0);
    domeGroup.add(scope);

    makeCylinder(scope, 0.042, 0.058, 0.34, 8, mats.stoneDark, 0, 0.14, 0, {
      outline: true,
      edgeThreshold: 40,
    });
    // Brass/ochre lens rim collar
    makeCylinder(scope, 0.048, 0.048, 0.032, 8, mats.ochre, 0, 0.305, 0, {
      outline: false,
    });

    // Glowing brass/ochre beacon finial at the dome apex
    makeCylinder(domeGroup, 0.022, 0.036, 0.08, 6, mats.ochre, 0, domeBaseY + 0.39, 0, {
      outline: false,
    });
    addMesh(domeGroup, unitSphere, mats.ochre, {
      position: [0, domeBaseY + 0.455, 0],
      scale: 0.042,
      outline: false,
    });
  }

  return domeGroup;
}
