/**
 * Fresh 3-tier Tower / Lighthouse geometry (Defense & Expansion) for the live
 * village builder and Hero Studio previews.
 *
 * Palette: pale coastal stone + weathered timber + terracotta lantern dome.
 * - Tier 1 (Watch Post): low stone plinth, corner timber posts, elevated wooden
 *   lookout platform with low parapet rails, short front ladder, corner stone
 *   brazier with ochre ember accent.
 * - Tier 2 (Watchtower): battered cylindrical pale stone shaft on a stone base
 *   collar, arched dark doorway, narrow vertical window slits, corbelled
 *   timber/stone parapet walkway with merlons/crenelations (when showRoof).
 * - Tier 3 (Lighthouse): additive layer on Tier 2 with an elevated stone
 *   lantern gallery ring, parapet posts, glowing lantern core, thin vertical
 *   mullions, side balcony landing with diagonal braces, terracotta collar,
 *   domed roofTerracotta cap, and finial spike (when showRoof).
 */

import * as THREE from "three";

import type {
  ProceduralCivicTools,
  ProceduralVillageMaterials,
} from "./proceduralCivicCompose";

export interface TowerTierTools {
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
 * Tier 1 — Watch Post:
 * Low stone plinth, corner timber posts, elevated wooden lookout platform with
 * low parapet rails, short front ladder, and corner stone brazier with ochre
 * ember accent.
 */
export function appendTowerWatchPost(
  parent: THREE.Group,
  tools: TowerTierTools,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "warmStone" | "wood" | "woodLight" | "woodDark" | "ochre"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder, addMesh, unitSphere } = tools;
  const post = new THREE.Group();
  post.name = "tower-watch-post";
  if (charm) {
    post.rotation.y = charm.yawSkew;
    post.position.y = charm.plinthSink;
  }
  parent.add(post);

  // Low stone plinth anchored inside the 1x1 cell footprint.
  makeBox(post, 0.74, 0.12, 0.74, mats.stone, 0, 0.06, 0, {
    outline: true,
    batter: 0.05,
    belly: 0.015,
  });
  makeBox(post, 0.8, 0.04, 0.8, mats.warmStone, 0, 0.14, 0, {
    outline: true,
  });

  // Four corner timber posts supporting the lookout platform.
  for (const sx of [-0.26, 0.26]) {
    for (const sz of [-0.26, 0.26]) {
      makeBox(post, 0.062, 0.54, 0.062, mats.woodDark, sx, 0.43, sz, {
        outline: true,
      });
    }
  }

  // Cross-bracing accents beneath the platform.
  for (const sz of [-0.26, 0.26]) {
    makeBox(post, 0.5, 0.036, 0.036, mats.woodDark, 0, 0.34, sz, {
      outline: false,
      rotation: [0, 0, sz > 0 ? 0.18 : -0.18],
    });
  }

  // Elevated wooden lookout platform.
  makeBox(post, 0.68, 0.055, 0.68, mats.woodLight, 0, 0.69, 0, {
    outline: true,
    batter: 0.03,
  });

  // Low parapet rails framing the lookout deck.
  makeBox(post, 0.68, 0.11, 0.045, mats.wood, 0, 0.77, 0.315, {
    outline: true,
  });
  makeBox(post, 0.68, 0.11, 0.045, mats.wood, 0, 0.77, -0.315, {
    outline: true,
  });
  makeBox(post, 0.045, 0.11, 0.59, mats.wood, -0.315, 0.77, 0, {
    outline: true,
  });
  makeBox(post, 0.045, 0.11, 0.59, mats.wood, 0.315, 0.77, 0, {
    outline: true,
  });

  // Short access ladder on the front edge.
  for (const lx of [-0.1, 0.1]) {
    makeBox(post, 0.03, 0.56, 0.03, mats.woodDark, lx, 0.42, 0.35, {
      outline: false,
      rotation: [-0.08, 0, 0],
    });
  }
  for (const ry of [0.24, 0.38, 0.52]) {
    makeBox(post, 0.22, 0.024, 0.024, mats.woodLight, 0, ry, 0.36, {
      outline: false,
    });
  }

  // Corner stone brazier with ochre ember accent.
  makeCylinder(post, 0.075, 0.09, 0.12, 6, mats.stoneDark, 0.25, 0.22, 0.25, {
    outline: true,
  });
  addMesh(post, unitSphere, mats.ochre, {
    position: [0.25, 0.3, 0.25],
    scale: [0.055, 0.04, 0.055],
    outline: false,
  });

  return post;
}

/**
 * Tier 2 — Watchtower:
 * Battered cylindrical pale stone shaft (cream/warmStone) on a stone base
 * collar, arched dark doorway, narrow vertical window slits, and a corbelled
 * timber/stone parapet walkway with merlons/crenelations when showRoof is true.
 */
export function appendTowerWatchtower(
  parent: THREE.Group,
  tools: TowerTierTools,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "cream"
    | "warmStone"
    | "wood"
    | "woodDark"
    | "woodLight"
    | "ochre"
    | "roofTerracotta"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const tower = new THREE.Group();
  tower.name = "tower-tier2-watchtower";
  if (charm) {
    tower.rotation.y = charm.yawSkew;
    tower.position.y = charm.plinthSink;
  }
  parent.add(tower);

  // Heavy stone base collar grounding the cylindrical shaft.
  makeCylinder(tower, 0.36, 0.4, 0.14, 12, mats.stone, 0, 0.07, 0, {
    outline: true,
  });
  makeCylinder(tower, 0.33, 0.36, 0.05, 12, mats.stoneDark, 0, 0.16, 0, {
    outline: false,
  });

  // Battered cylindrical pale stone shaft.
  makeCylinder(tower, 0.255, 0.315, 0.88, 12, mats.cream, 0, 0.62, 0, {
    outline: true,
  });
  // Subtle warm-stone mid-band accent.
  makeCylinder(tower, 0.292, 0.302, 0.045, 12, mats.warmStone, 0, 0.56, 0, {
    outline: false,
  });

  // Arched dark doorway facing front (+Z).
  makeBox(tower, 0.14, 0.22, 0.08, mats.woodDark, 0, 0.24, 0.29, {
    outline: true,
  });
  makeCylinder(tower, 0.07, 0.07, 0.08, 8, mats.woodDark, 0, 0.35, 0.29, {
    outline: false,
    rotation: [Math.PI / 2, 0, 0],
  });
  // Stone door lintel surround.
  makeBox(tower, 0.19, 0.04, 0.06, mats.stoneDark, 0, 0.39, 0.305, {
    outline: false,
  });
  // Warm iron-bracket watch lantern beside the doorway.
  makeBox(tower, 0.025, 0.07, 0.025, mats.stoneDark, 0.12, 0.33, 0.315, {
    outline: false,
  });
  makeBox(tower, 0.05, 0.065, 0.05, mats.ochre, 0.12, 0.275, 0.32, {
    outline: false,
  });
  // Small terracotta watch pennant pole on the rear-left rim when capped.
  if (showRoof) {
    makeCylinder(tower, 0.012, 0.016, 0.36, 6, mats.woodDark, -0.22, 1.38, -0.06, {
      outline: false,
    });
    makeBox(tower, 0.18, 0.075, 0.016, mats.roofTerracotta, -0.12, 1.5, -0.06, {
      outline: false,
      rotation: [0, 0.18, 0],
    });
  }

  // Narrow vertical window slits around the upper shaft.
  const slitAngles = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
  for (const angle of slitAngles) {
    const sx = Math.sin(angle) * 0.268;
    const sz = Math.cos(angle) * 0.268;
    makeBox(tower, 0.045, 0.16, 0.04, mats.stoneDark, sx, 0.78, sz, {
      outline: false,
      rotation: [0, angle, 0],
    });
  }

  if (showRoof) {
    // Timber corbel ring beneath the parapet walkway.
    const corbelCount = 8;
    const corbelRadius = 0.275;
    for (let i = 0; i < corbelCount; i += 1) {
      const angle = (i / corbelCount) * Math.PI * 2;
      const cx = Math.cos(angle) * corbelRadius;
      const cz = Math.sin(angle) * corbelRadius;
      makeBox(tower, 0.055, 0.07, 0.055, mats.woodDark, cx, 1.02, cz, {
        outline: false,
        rotation: [0, -angle, 0],
      });
    }

    // Corbelled stone parapet walkway floor.
    makeCylinder(tower, 0.335, 0.295, 0.075, 12, mats.warmStone, 0, 1.09, 0, {
      outline: true,
    });
    // Timber walkway rim accent.
    makeCylinder(tower, 0.34, 0.34, 0.025, 12, mats.wood, 0, 1.135, 0, {
      outline: false,
    });

    // Merlons / crenelations around the parapet rim.
    const merlonCount = 8;
    const merlonRadius = 0.305;
    for (let i = 0; i < merlonCount; i += 1) {
      const angle = (i / merlonCount) * Math.PI * 2;
      const mx = Math.cos(angle) * merlonRadius;
      const mz = Math.sin(angle) * merlonRadius;
      makeBox(tower, 0.1, 0.11, 0.055, mats.cream, mx, 1.195, mz, {
        outline: true,
        rotation: [0, -angle + Math.PI / 2, 0],
      });
    }
  }

  return tower;
}

/**
 * Tier 3 — Lighthouse Cap:
 * Additive layer on Tier 2 with an elevated stone lantern gallery ring,
 * parapet posts, glowing lantern core (window/ochre), thin vertical mullions,
 * side balcony landing with diagonal braces, and (when showRoof) a terracotta
 * collar, domed roofTerracotta cap, and finial spike.
 */
export function appendTowerLighthouseCap(
  parent: THREE.Group,
  tools: TowerTierTools,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "wood"
    | "woodDark"
    | "woodLight"
    | "terracotta"
    | "roofTerracotta"
    | "window"
    | "ochre"
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, makeCylinder, addMesh, unitSphere } = tools;
  const cap = new THREE.Group();
  cap.name = "tower-lighthouse-cap";
  parent.add(cap);

  // Elevated stone lantern gallery ring.
  makeCylinder(cap, 0.345, 0.315, 0.07, 10, mats.stone, 0, 1.18, 0, {
    outline: true,
  });
  makeCylinder(cap, 0.355, 0.355, 0.03, 10, mats.stoneDark, 0, 1.23, 0, {
    outline: false,
  });

  // Low gallery parapet posts.
  const railCount = 6;
  const railRadius = 0.315;
  for (let i = 0; i < railCount; i += 1) {
    const angle = (i / railCount) * Math.PI * 2;
    const px = Math.cos(angle) * railRadius;
    const pz = Math.sin(angle) * railRadius;
    makeBox(cap, 0.03, 0.12, 0.03, mats.woodDark, px, 1.29, pz, {
      outline: false,
    });
  }

  // Glowing lantern core (warm window glass + ochre inner beacon).
  makeCylinder(cap, 0.18, 0.18, 0.28, 8, mats.window, 0, 1.38, 0, {
    outline: true,
  });
  addMesh(cap, unitSphere, mats.ochre, {
    position: [0, 1.38, 0],
    scale: [0.11, 0.11, 0.11],
    outline: false,
  });

  // Thin vertical mullions framing the lantern glass.
  const mullionCount = 4;
  const mullionRadius = 0.19;
  for (let i = 0; i < mullionCount; i += 1) {
    const angle = (i / mullionCount) * Math.PI * 2 + Math.PI / 4;
    const mx = Math.cos(angle) * mullionRadius;
    const mz = Math.sin(angle) * mullionRadius;
    makeBox(cap, 0.025, 0.3, 0.025, mats.stoneDark, mx, 1.38, mz, {
      outline: false,
    });
  }

  // Side balcony landing with diagonal braces (kept within -0.48..0.48).
  makeBox(cap, 0.18, 0.045, 0.22, mats.woodLight, 0.34, 1.14, 0, {
    outline: true,
  });
  makeBox(cap, 0.04, 0.1, 0.22, mats.wood, 0.42, 1.2, 0, {
    outline: false,
  });
  makeBox(cap, 0.04, 0.22, 0.04, mats.woodDark, 0.4, 1.01, -0.08, {
    outline: false,
    rotation: [0, 0, 0.25],
  });
  makeBox(cap, 0.04, 0.22, 0.04, mats.woodDark, 0.4, 1.01, 0.08, {
    outline: false,
    rotation: [0, 0, 0.25],
  });

  if (showRoof) {
    // Terracotta cornice collar beneath the domed cap.
    makeCylinder(cap, 0.24, 0.21, 0.045, 10, mats.terracotta, 0, 1.54, 0, {
      outline: true,
    });
    // Domed terracotta cap.
    addMesh(cap, unitSphere, mats.roofTerracotta, {
      position: [0, 1.56, 0],
      scale: [0.22, 0.17, 0.22],
      outline: true,
    });
    // Finial spike.
    makeCylinder(cap, 0.012, 0.03, 0.12, 6, mats.stoneDark, 0, 1.77, 0, {
      outline: false,
    });
  }

  return cap;
}
