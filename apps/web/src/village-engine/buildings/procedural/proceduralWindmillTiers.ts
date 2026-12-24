/**
 * Fresh 3-tier Windmill geometry for the live village builder and Hero Studio
 * previews.
 *
 * Palette: battered cream/warmStone tower, stone base collar, thatched cap,
 * and weathered timber spinning sails.
 * - Tier 1 (Post Mill): crossed timber trestle base on stone pads, pivot post,
 *   compact wooden buck box with small pitched cap, miniature 4-blade sails.
 * - Tier 2 (Tower Mill): battered cylindrical cream/warmStone tower on a stone
 *   base collar, arched dark doorway, small window slits, thatched/wood conical
 *   cap, and prominent 4-blade wooden lattice sail assembly.
 * - Tier 3 (Grand Windmill): additive layer adding an elevated timber gallery
 *   ring balcony with railing posts around the mid-tower, side grain sack stack,
 *   stone curb ring, and rear tail-pole fan frame.
 */

import * as THREE from "three";

import type {
  ProceduralCivicTools,
  ProceduralVillageMaterials,
} from "./proceduralCivicCompose";

export interface WindmillTierTools {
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

function buildSailAssembly(
  parent: THREE.Object3D,
  tools: Pick<WindmillTierTools, "makeBox" | "makeCylinder">,
  mats: Pick<ProceduralVillageMaterials, "wood" | "woodDark" | "woodLight" | "cream">,
  options: {
    x: number;
    y: number;
    z: number;
    bladeLength: number;
    bladeWidth: number;
    hubRadius: number;
    lattice: boolean;
  }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const sails = new THREE.Group();
  sails.name = "windmill-sails";
  sails.position.set(options.x, options.y, options.z);
  parent.add(sails);

  // Horizontal shaft nose + iron-dark hub cap
  makeCylinder(
    sails,
    options.hubRadius,
    options.hubRadius * 1.15,
    0.1,
    8,
    mats.woodDark,
    0,
    0,
    -0.02,
    {
      outline: true,
      rotation: [Math.PI / 2, 0, 0],
    }
  );
  makeCylinder(
    sails,
    options.hubRadius * 0.55,
    options.hubRadius * 0.65,
    0.04,
    8,
    mats.woodLight,
    0,
    0,
    0.04,
    {
      outline: false,
      rotation: [Math.PI / 2, 0, 0],
    }
  );

  // 4 radiating blades around Z axis
  for (let i = 0; i < 4; i += 1) {
    const blade = new THREE.Group();
    blade.rotation.z = (i * Math.PI) / 2 + Math.PI / 4;
    sails.add(blade);

    const stockLen = options.bladeLength;
    const stockThickness = options.lattice ? 0.028 : 0.024;
    // Main wooden stock spar
    makeBox(
      blade,
      stockThickness,
      stockLen,
      stockThickness,
      mats.woodDark,
      0,
      stockLen * 0.5,
      0.015,
      { outline: true }
    );

    if (options.lattice) {
      // Offset sail frame + cream canvas vane panels
      const panelOffset = options.bladeWidth * 0.56;
      const panelStart = stockLen * 0.24;
      const panelLen = stockLen * 0.72;
      makeBox(
        blade,
        options.bladeWidth,
        panelLen,
        0.012,
        mats.cream,
        panelOffset,
        panelStart + panelLen * 0.5,
        0.012,
        { outline: true }
      );
      // Outer rail
      makeBox(
        blade,
        0.016,
        panelLen + 0.02,
        0.018,
        mats.wood,
        options.bladeWidth + 0.008,
        panelStart + panelLen * 0.5,
        0.016,
        { outline: false }
      );
      // Cross lattice rungs
      const rungCount = 4;
      for (let r = 0; r <= rungCount; r += 1) {
        const ry = panelStart + (r / rungCount) * panelLen;
        makeBox(
          blade,
          options.bladeWidth + 0.018,
          0.014,
          0.016,
          mats.wood,
          panelOffset,
          ry,
          0.02,
          { outline: false }
        );
      }
    } else {
      // Compact Tier 1 solid wooden paddle vane
      const vaneLen = stockLen * 0.62;
      const vaneStart = stockLen * 0.3;
      makeBox(
        blade,
        options.bladeWidth,
        vaneLen,
        0.014,
        mats.woodLight,
        options.bladeWidth * 0.52,
        vaneStart + vaneLen * 0.5,
        0.014,
        { outline: true }
      );
    }
  }

  return sails;
}

/**
 * Tier 1 — Post Mill:
 * Crossed timber trestle base on stone pads, sturdy vertical pivot post,
 * compact wooden buck box with a small pitched cap, and miniature 4-blade
 * wooden sails named "windmill-sails".
 */
export function appendWindmillPost(
  parent: THREE.Group,
  tools: Pick<WindmillTierTools, "makeBox" | "makeCylinder">,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "wood" | "woodDark" | "woodLight" | "thatch" | "cream"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const post = new THREE.Group();
  post.name = "windmill-tier1-post";
  if (charm) {
    post.rotation.y = charm.yawSkew;
    post.position.y = charm.plinthSink;
  }
  parent.add(post);

  // 4 corner stone pads grounding the trestle
  for (const sx of [-0.32, 0.32]) {
    for (const sz of [-0.32, 0.32]) {
      makeBox(post, 0.13, 0.06, 0.13, mats.stoneDark, sx, 0.03, sz, {
        outline: false,
      });
    }
  }

  // Crossed timber sill beams
  makeBox(post, 0.72, 0.07, 0.08, mats.woodDark, 0, 0.085, 0, {
    outline: true,
    rotation: [0, Math.PI / 4, 0],
  });
  makeBox(post, 0.72, 0.07, 0.08, mats.woodDark, 0, 0.085, 0, {
    outline: true,
    rotation: [0, -Math.PI / 4, 0],
  });

  // Central vertical pivot post
  makeCylinder(post, 0.075, 0.095, 0.56, 8, mats.woodDark, 0, 0.36, 0, {
    outline: true,
  });

  // 4 diagonal quarter-bar braces supporting the pivot post
  for (let i = 0; i < 4; i += 1) {
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    const bx = Math.cos(angle) * 0.14;
    const bz = Math.sin(angle) * 0.14;
    makeBox(post, 0.048, 0.36, 0.048, mats.wood, bx, 0.24, bz, {
      outline: true,
      rotation: [Math.sin(angle) * -0.58, 0, Math.cos(angle) * 0.58],
    });
  }

  // Compact wooden buck box perched on the pivot
  makeBox(post, 0.38, 0.42, 0.34, mats.wood, 0, 0.76, 0, {
    outline: true,
    batter: 0.04,
  });
  // Vertical corner trim battens
  for (const sx of [-0.18, 0.18]) {
    makeBox(post, 0.032, 0.41, 0.032, mats.woodDark, sx, 0.76, 0.16, {
      outline: false,
    });
    makeBox(post, 0.032, 0.41, 0.032, mats.woodDark, sx, 0.76, -0.16, {
      outline: false,
    });
  }

  // Small pitched wooden/thatch cap
  makeBox(post, 0.46, 0.055, 0.26, mats.thatch, 0, 1.02, 0.08, {
    outline: true,
    rotation: [0.46, 0, 0],
  });
  makeBox(post, 0.46, 0.055, 0.26, mats.thatch, 0, 1.02, -0.08, {
    outline: true,
    rotation: [-0.46, 0, 0],
  });
  makeBox(post, 0.48, 0.04, 0.045, mats.woodDark, 0, 1.09, 0, {
    outline: false,
  });

  // Short rear tail-pole brace
  makeBox(post, 0.042, 0.042, 0.28, mats.woodDark, 0, 0.62, -0.26, {
    outline: false,
    rotation: [-0.42, 0, 0],
  });

  // Miniature 4-blade wooden sail hub on the front face
  buildSailAssembly(post, tools, mats, {
    x: 0,
    y: 0.84,
    z: 0.23,
    bladeLength: 0.34,
    bladeWidth: 0.085,
    hubRadius: 0.048,
    lattice: false,
  });

  return post;
}

/**
 * Tier 2 — Tower Mill:
 * Battered cylindrical cream/warmStone tower on a stone base collar, arched
 * dark doorway, small window slits, thatched/wood conical cap (gated by
 * showRoof), and prominent 4-blade wooden lattice sail assembly named
 * "windmill-sails".
 */
export function appendWindmillTower(
  parent: THREE.Group,
  tools: Pick<WindmillTierTools, "makeBox" | "makeCylinder">,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "cream"
    | "warmStone"
    | "wood"
    | "woodDark"
    | "woodLight"
    | "thatch"
    | "ochre"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const tower = new THREE.Group();
  tower.name = "windmill-tier2-tower";
  if (charm) {
    tower.rotation.y = charm.yawSkew;
    tower.position.y = charm.plinthSink;
  }
  parent.add(tower);

  // Heavy circular stone base collar
  makeCylinder(tower, 0.37, 0.41, 0.24, 12, mats.stone, 0, 0.12, 0, {
    outline: true,
    belly: 0.015,
  });
  // Dark stone drip rim
  makeCylinder(tower, 0.345, 0.38, 0.045, 12, mats.stoneDark, 0, 0.25, 0, {
    outline: false,
  });

  // Lower battered warmStone tower drum
  makeCylinder(tower, 0.285, 0.345, 0.56, 12, mats.warmStone, 0, 0.54, 0, {
    outline: true,
  });
  // Upper battered cream plastered tower drum
  makeCylinder(tower, 0.23, 0.285, 0.52, 12, mats.cream, 0, 1.07, 0, {
    outline: true,
  });

  // Arched dark doorway facing front (+Z)
  makeBox(tower, 0.18, 0.28, 0.07, mats.stoneDark, 0, 0.16, 0.37, {
    outline: true,
  });
  makeBox(tower, 0.13, 0.24, 0.05, mats.woodDark, 0, 0.14, 0.395, {
    outline: false,
  });
  // Stone door lintel
  makeBox(tower, 0.22, 0.045, 0.085, mats.stone, 0, 0.32, 0.375, {
    outline: false,
  });

  // Small window slits around the upper drum
  const slits: readonly { x: number; y: number; z: number; yaw: number }[] = [
    { x: 0.29, y: 0.72, z: 0.0, yaw: Math.PI / 2 },
    { x: -0.29, y: 0.72, z: 0.0, yaw: -Math.PI / 2 },
    { x: 0.0, y: 0.98, z: -0.26, yaw: Math.PI },
    { x: 0.24, y: 1.08, z: 0.1, yaw: Math.PI / 2 - 0.35 },
  ];
  for (const s of slits) {
    makeBox(tower, 0.055, 0.11, 0.04, mats.stoneDark, s.x, s.y, s.z, {
      outline: false,
      rotation: [0, s.yaw, 0],
    });
    makeBox(tower, 0.036, 0.082, 0.044, mats.ochre, s.x, s.y, s.z, {
      outline: false,
      rotation: [0, s.yaw, 0],
    });
  }

  // Timber curb ring beneath the rotating cap
  makeCylinder(tower, 0.255, 0.255, 0.06, 12, mats.woodDark, 0, 1.34, 0, {
    outline: true,
  });

  // Thatched conical cap (gated by showRoof)
  if (showRoof) {
    const cap = new THREE.Group();
    cap.name = "windmill-cap";
    cap.position.set(0, 1.37, 0);
    tower.add(cap);

    makeCylinder(cap, 0.03, 0.31, 0.38, 12, mats.thatch, 0, 0.19, 0, {
      outline: true,
      belly: 0.02,
    });
    // Small wooden finial knob at the peak
    makeCylinder(cap, 0.028, 0.042, 0.07, 8, mats.woodDark, 0, 0.4, 0, {
      outline: false,
    });
  }

  // Prominent 4-blade wooden lattice sail assembly (named "windmill-sails")
  buildSailAssembly(tower, tools, mats, {
    x: 0,
    y: 1.34,
    z: 0.31,
    bladeLength: 0.62,
    bladeWidth: 0.13,
    hubRadius: 0.058,
    lattice: true,
  });

  return tower;
}

/**
 * Tier 3 — Grand Windmill:
 * Additive layer over the Tower Mill adding an elevated timber gallery ring
 * balcony with railing posts around the mid-tower, side grain sack stack,
 * stone curb ring, and rear tail-pole fan frame (gated by showRoof).
 */
export function appendWindmillGrand(
  parent: THREE.Group,
  tools: Pick<WindmillTierTools, "makeBox" | "makeCylinder" | "addMesh" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "wood" | "woodDark" | "woodLight" | "cream" | "ochre"
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, makeCylinder, addMesh, unitSphere } = tools;
  const grand = new THREE.Group();
  grand.name = "windmill-tier3-grand";
  parent.add(grand);

  // Outer ground stone curb ring reinforcing the base
  makeCylinder(grand, 0.45, 0.47, 0.07, 16, mats.stoneDark, 0, 0.035, 0, {
    outline: true,
  });

  // Elevated timber gallery ring balcony around the mid-tower
  const galleryY = 0.62;
  makeCylinder(grand, 0.41, 0.41, 0.045, 16, mats.wood, 0, galleryY, 0, {
    outline: true,
  });

  // Underside knee struts + perimeter railing posts
  const postCount = 10;
  for (let i = 0; i < postCount; i += 1) {
    const angle = (i / postCount) * Math.PI * 2;
    const px = Math.cos(angle) * 0.38;
    const pz = Math.sin(angle) * 0.38;
    // Railing post
    makeBox(grand, 0.028, 0.16, 0.028, mats.woodDark, px, galleryY + 0.095, pz, {
      outline: false,
      rotation: [0, -angle, 0],
    });
    // Diagonal brace beneath gallery deck
    if (i % 2 === 0) {
      const bx = Math.cos(angle) * 0.33;
      const bz = Math.sin(angle) * 0.33;
      makeBox(grand, 0.032, 0.19, 0.032, mats.woodDark, bx, galleryY - 0.08, bz, {
        outline: false,
        rotation: [Math.sin(angle) * 0.55, 0, Math.cos(angle) * -0.55],
      });
    }
  }

  // Top wooden handrail ring segments
  for (let i = 0; i < postCount; i += 1) {
    const a0 = (i / postCount) * Math.PI * 2;
    const a1 = ((i + 1) / postCount) * Math.PI * 2;
    const mx = ((Math.cos(a0) + Math.cos(a1)) / 2) * 0.38;
    const mz = ((Math.sin(a0) + Math.sin(a1)) / 2) * 0.38;
    const segLen = 2 * 0.38 * Math.sin(Math.PI / postCount) + 0.02;
    makeBox(grand, segLen, 0.026, 0.028, mats.woodDark, mx, galleryY + 0.175, mz, {
      outline: false,
      rotation: [0, -(a0 + a1) / 2 + Math.PI / 2, 0],
    });
  }

  // Side grain sack stack on the right front edge
  const sacks: readonly { x: number; y: number; z: number; s: readonly [number, number, number]; m: THREE.Material }[] = [
    { x: 0.31, y: 0.11, z: 0.24, s: [0.075, 0.085, 0.068], m: mats.cream },
    { x: 0.22, y: 0.105, z: 0.3, s: [0.07, 0.08, 0.064], m: mats.ochre },
    { x: 0.26, y: 0.195, z: 0.26, s: [0.065, 0.075, 0.06], m: mats.cream },
  ];
  for (const sack of sacks) {
    addMesh(grand, unitSphere, sack.m, {
      position: [sack.x, sack.y, sack.z],
      scale: sack.s,
      outline: true,
    });
  }

  // Rear tail-pole fantail frame (gated by showRoof)
  if (showRoof) {
    const tail = new THREE.Group();
    tail.name = "windmill-tail-pole";
    tail.position.set(0, 1.38, -0.22);
    grand.add(tail);

    makeBox(tail, 0.04, 0.04, 0.24, mats.woodDark, 0, 0.02, -0.1, {
      outline: true,
      rotation: [0.22, 0, 0],
    });
    // Vertical fantail wheel hub
    makeCylinder(tail, 0.09, 0.09, 0.025, 8, mats.woodLight, 0, 0.08, -0.22, {
      outline: true,
      rotation: [0, 0, Math.PI / 2],
    });
    makeBox(tail, 0.018, 0.22, 0.026, mats.woodDark, 0, 0.08, -0.22, {
      outline: false,
    });
    makeBox(tail, 0.018, 0.026, 0.22, mats.woodDark, 0, 0.08, -0.22, {
      outline: false,
    });
  }

  return grand;
}
