/**
 * Fresh 3-tier Gatehouse geometry for the live village builder and Hero Studio
 * previews.
 *
 * Palette: weathered stone piers + dark timber framing + terracotta turret caps.
 * - Tier 1 (Wooden Barrier): two low stone boundary cairns, timber gate posts
 *   with hinged wooden cross-bar beam, lantern hook, and small signpost.
 * - Tier 2 (Stone Archway): twin thick stone piers flanking a clear central
 *   passage, stepped stone voussoir arch header, crenelated walkway bridge
 *   gated by `showRoof`, and warm gate lanterns.
 * - Tier 3 (Twin-Tower Gatehouse): additive elevated timber-framed guardhouse
 *   bridge over the arch, two corner stone watch turrets with hipped
 *   terracotta caps gated by `showRoof`, and hanging village banner.
 */

import * as THREE from "three";

import type {
  ProceduralCivicTools,
  ProceduralVillageMaterials,
} from "./proceduralCivicCompose";

export interface GatehouseTierTools {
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
 * Tier 1 — Wooden Barrier:
 * Two low stone boundary cairns, heavy timber gate posts flanking the path,
 * a hinged wooden cross-bar beam, lantern hook with warm glow, and a small
 * roadside signpost.
 */
export function appendGatehouseBarrier(
  parent: THREE.Group,
  tools: Pick<GatehouseTierTools, "makeBox" | "addMesh" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "warmStone" | "wood" | "woodLight" | "woodDark" | "ochre"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, addMesh, unitSphere } = tools;
  const barrier = new THREE.Group();
  barrier.name = "gatehouse-tier1-barrier";
  if (charm) {
    barrier.rotation.y = charm.yawSkew;
    barrier.position.y = charm.plinthSink;
  }
  parent.add(barrier);

  // Two low stone boundary cairns anchoring the posts
  for (const sx of [-0.36, 0.36]) {
    makeBox(barrier, 0.2, 0.14, 0.2, mats.stone, sx, 0.07, 0, {
      outline: true,
      batter: 0.08,
      belly: 0.02,
    });
    makeBox(barrier, 0.15, 0.09, 0.15, mats.warmStone, sx, 0.175, 0, {
      outline: true,
      batter: 0.06,
    });
    // Small stacked pebbles beside each cairn
    addMesh(barrier, unitSphere, mats.stoneDark, {
      position: [sx * 0.72, 0.04, 0.12],
      scale: [0.05, 0.036, 0.045],
      outline: false,
    });
  }

  // Timber gate posts rising out of the cairns
  for (const sx of [-0.36, 0.36]) {
    makeBox(barrier, 0.09, 0.56, 0.09, mats.woodDark, sx, 0.44, 0, {
      outline: true,
      batter: 0.03,
    });
    makeBox(barrier, 0.12, 0.04, 0.12, mats.wood, sx, 0.72, 0, {
      outline: true,
    });
  }

  // Hinged wooden cross-bar beam spanning the passage (slightly ajar angle)
  makeBox(barrier, 0.68, 0.065, 0.05, mats.woodLight, 0, 0.44, 0.04, {
    outline: true,
    rotation: [0, 0, 0.06],
  });
  // Iron hinge straps on left post
  makeBox(barrier, 0.07, 0.08, 0.065, mats.stoneDark, -0.32, 0.42, 0.03, {
    outline: false,
  });
  // Catch bracket on right post
  makeBox(barrier, 0.06, 0.07, 0.06, mats.stoneDark, 0.32, 0.46, 0.03, {
    outline: false,
  });

  // Lantern hook + warm hanging lantern on the left post
  makeBox(barrier, 0.12, 0.025, 0.025, mats.stoneDark, -0.31, 0.65, 0.06, {
    outline: false,
  });
  makeBox(barrier, 0.018, 0.06, 0.018, mats.stoneDark, -0.26, 0.61, 0.06, {
    outline: false,
  });
  makeBox(barrier, 0.06, 0.075, 0.06, mats.ochre, -0.26, 0.555, 0.06, {
    outline: false,
  });
  makeBox(barrier, 0.075, 0.022, 0.075, mats.stoneDark, -0.26, 0.595, 0.06, {
    outline: false,
  });

  // Small roadside signpost outside the right cairn
  makeBox(barrier, 0.035, 0.44, 0.035, mats.woodDark, 0.42, 0.22, 0.22, {
    outline: true,
  });
  makeBox(barrier, 0.14, 0.085, 0.022, mats.woodLight, 0.38, 0.37, 0.24, {
    outline: true,
    rotation: [0, -0.18, 0.04],
  });

  return barrier;
}

/**
 * Tier 2 — Stone Archway:
 * Twin thick stone piers flanking a clear central passage, stepped stone
 * voussoir arch header, crenelated walkway bridge across the top gated by
 * `showRoof`, and warm gate lanterns.
 */
export function appendGatehouseArch(
  parent: THREE.Group,
  tools: Pick<GatehouseTierTools, "makeBox">,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "warmStone" | "wood" | "woodDark" | "ochre"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox } = tools;
  const arch = new THREE.Group();
  arch.name = "gatehouse-tier2-arch";
  if (charm) {
    arch.rotation.y = charm.yawSkew;
    arch.position.y = charm.plinthSink;
  }
  parent.add(arch);

  // Twin thick stone piers flanking a clear central passage (~0.42 wide)
  for (const sx of [-0.33, 0.33]) {
    // Grounded plinth base
    makeBox(arch, 0.28, 0.14, 0.42, mats.stoneDark, sx, 0.07, 0, {
      outline: true,
      batter: 0.06,
    });
    // Main pier shaft
    makeBox(arch, 0.24, 0.62, 0.36, mats.stone, sx, 0.44, 0, {
      outline: true,
      batter: 0.03,
      belly: 0.014,
    });
    // Stone impost cap where the arch springs
    makeBox(arch, 0.28, 0.06, 0.4, mats.warmStone, sx, 0.76, 0, {
      outline: true,
    });
    // Warm wall-mounted gate lantern facing forward
    makeBox(arch, 0.025, 0.025, 0.06, mats.stoneDark, sx * 0.72, 0.56, 0.2, {
      outline: false,
    });
    makeBox(arch, 0.06, 0.08, 0.06, mats.ochre, sx * 0.72, 0.51, 0.22, {
      outline: false,
    });
    makeBox(arch, 0.078, 0.022, 0.078, mats.stoneDark, sx * 0.72, 0.555, 0.22, {
      outline: false,
    });
  }

  // Stepped stone voussoir arch header spanning the central passage
  const voussoirs: readonly {
    x: number;
    y: number;
    w: number;
    h: number;
    rotZ: number;
    mat: THREE.Material;
  }[] = [
    { x: -0.2, y: 0.81, w: 0.12, h: 0.12, rotZ: -0.32, mat: mats.warmStone },
    { x: -0.11, y: 0.87, w: 0.12, h: 0.12, rotZ: -0.14, mat: mats.stone },
    { x: 0, y: 0.895, w: 0.14, h: 0.14, rotZ: 0, mat: mats.warmStone },
    { x: 0.11, y: 0.87, w: 0.12, h: 0.12, rotZ: 0.14, mat: mats.stone },
    { x: 0.2, y: 0.81, w: 0.12, h: 0.12, rotZ: 0.32, mat: mats.warmStone },
  ];
  for (const v of voussoirs) {
    makeBox(arch, v.w, v.h, 0.38, v.mat, v.x, v.y, 0, {
      outline: true,
      rotation: [0, 0, v.rotZ],
    });
  }

  // Upper spandrel masonry course tying the arch into the bridge deck
  makeBox(arch, 0.9, 0.12, 0.38, mats.stone, 0, 0.94, 0, {
    outline: true,
  });

  // Crenelated walkway bridge across the top, gated by showRoof
  if (showRoof) {
    makeBox(arch, 0.94, 0.06, 0.44, mats.stoneDark, 0, 1.02, 0, {
      outline: true,
    });
    // Timber walkway decking tucked inside the parapet
    makeBox(arch, 0.84, 0.025, 0.28, mats.wood, 0, 1.055, 0, {
      outline: false,
    });
    // Front and rear battlements (merlons)
    for (const sz of [-0.19, 0.19]) {
      for (const mx of [-0.36, -0.12, 0.12, 0.36]) {
        makeBox(arch, 0.14, 0.13, 0.065, mats.warmStone, mx, 1.11, sz, {
          outline: true,
        });
      }
    }
  }

  return arch;
}

/**
 * Tier 3 — Twin-Tower Gatehouse (additive):
 * Elevated timber-framed guardhouse bridge over the archway, two corner stone
 * watch turrets with hipped terracotta caps gated by `showRoof`, and a hanging
 * village banner.
 */
export function appendGatehouseKeep(
  parent: THREE.Group,
  tools: Pick<GatehouseTierTools, "makeBox" | "makeCylinder">,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "warmStone"
    | "cream"
    | "wood"
    | "woodDark"
    | "woodLight"
    | "window"
    | "roofTerracotta"
    | "terracotta"
    | "ochre"
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const keep = new THREE.Group();
  keep.name = "gatehouse-tier3-keep";
  parent.add(keep);

  // Elevated timber-framed guardhouse bridge over the central arch
  makeBox(keep, 0.56, 0.32, 0.36, mats.cream, 0, 1.2, 0, {
    outline: true,
    batter: 0.03,
  });
  // Dark timber corner posts and mid-rails
  for (const sx of [-0.27, 0.27]) {
    for (const sz of [-0.175, 0.175]) {
      makeBox(keep, 0.045, 0.33, 0.045, mats.woodDark, sx, 1.2, sz, {
        outline: false,
      });
    }
  }
  makeBox(keep, 0.58, 0.04, 0.38, mats.woodDark, 0, 1.05, 0, {
    outline: false,
  });
  makeBox(keep, 0.58, 0.04, 0.38, mats.woodDark, 0, 1.35, 0, {
    outline: false,
  });
  // Guardhouse slit windows front & back
  for (const sz of [-0.185, 0.185]) {
    for (const wx of [-0.12, 0.12]) {
      makeBox(keep, 0.08, 0.12, 0.02, mats.window, wx, 1.21, sz, {
        outline: false,
      });
    }
  }

  // Guardhouse pitched terracotta cap
  if (showRoof) {
    makeBox(keep, 0.62, 0.07, 0.44, mats.roofTerracotta, 0, 1.4, 0, {
      outline: true,
      batter: 0.14,
    });
    makeBox(keep, 0.58, 0.045, 0.06, mats.terracotta, 0, 1.45, 0, {
      outline: false,
    });
  }

  // Twin corner stone watch turrets
  for (const sx of [-0.34, 0.34]) {
    makeBox(keep, 0.26, 0.52, 0.34, mats.stone, sx, 1.28, 0, {
      outline: true,
      batter: 0.04,
      belly: 0.014,
    });
    // Corbeled stone collar below turret cap
    makeBox(keep, 0.3, 0.06, 0.38, mats.warmStone, sx, 1.54, 0, {
      outline: true,
    });
    // Narrow arrow-slit windows
    makeBox(keep, 0.035, 0.14, 0.02, mats.window, sx, 1.32, 0.175, {
      outline: false,
    });
    makeBox(keep, 0.035, 0.14, 0.02, mats.window, sx, 1.32, -0.175, {
      outline: false,
    });

    if (showRoof) {
      // Hipped terracotta turret cap (stepped pyramid via tapered boxes)
      makeBox(keep, 0.32, 0.1, 0.4, mats.roofTerracotta, sx, 1.61, 0, {
        outline: true,
        batter: 0.18,
      });
      makeBox(keep, 0.2, 0.1, 0.24, mats.roofTerracotta, sx, 1.7, 0, {
        outline: true,
        batter: 0.22,
      });
      // Finial spike
      if (makeCylinder) {
        makeCylinder(keep, 0.008, 0.018, 0.12, 6, mats.stoneDark, sx, 1.8, 0, {
          outline: false,
        });
      } else {
        makeBox(keep, 0.024, 0.12, 0.024, mats.stoneDark, sx, 1.8, 0, {
          outline: false,
        });
      }
    }
  }

  // Hanging village banner from the front guardhouse beam
  makeBox(keep, 0.22, 0.022, 0.022, mats.woodDark, 0, 1.04, 0.22, {
    outline: false,
  });
  makeBox(keep, 0.16, 0.22, 0.018, mats.terracotta, 0, 0.92, 0.225, {
    outline: false,
  });
  makeBox(keep, 0.06, 0.06, 0.022, mats.ochre, 0, 0.94, 0.228, {
    outline: false,
  });

  return keep;
}
