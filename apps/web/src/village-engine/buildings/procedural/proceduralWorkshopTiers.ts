/**
 * Fresh 3-tier Workshop geometry (Tools & Tech) for the live village builder
 * and Hero Studio previews.
 *
 * Palette: weathered dark timber + slate shed roof + terracotta brick forge.
 * - Tier 1 (Bench / Sawhorse): open timber platform, sawhorse, anvil block.
 * - Tier 2 (Carpenter Bay): open-front timber shed, pitched shed roof, lumber rack.
 * - Tier 3 (Blacksmith Forge): heavy brick hearth hood, glowing embers, tall
 *   square chimney, bellows, anvil on stump, tool rack, quenching trough.
 */

import * as THREE from "three";

import type {
  ProceduralCivicTools,
  ProceduralVillageMaterials,
} from "./proceduralCivicCompose";
import type { ProceduralSketchTools } from "./proceduralCompose";

export interface WorkshopTierTools {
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

export const WORKSHOP_FORGE_SMOKE_ORIGIN: readonly [number, number, number] = [
  0.22, 1.56, -0.14,
];

function addAnvilOnStump(
  parent: THREE.Object3D,
  makeBox: WorkshopTierTools["makeBox"],
  mats: Pick<ProceduralVillageMaterials, "woodDark" | "stoneDark" | "stone">,
  x: number,
  y: number,
  z: number
): void {
  // Heavy wooden chopping stump
  makeBox(parent, 0.17, 0.18, 0.17, mats.woodDark, x, y + 0.09, z, {
    outline: true,
    batter: 0.06,
    belly: 0.018,
  });
  // Iron anvil waist + face
  makeBox(parent, 0.13, 0.04, 0.09, mats.stoneDark, x, y + 0.195, z, {
    outline: true,
  });
  makeBox(parent, 0.2, 0.055, 0.105, mats.stoneDark, x, y + 0.24, z, {
    outline: true,
  });
  // Tapered anvil horn pointing forward-right
  makeBox(parent, 0.085, 0.036, 0.05, mats.stone, x + 0.125, y + 0.248, z, {
    outline: false,
    batter: 0.08,
  });
}

function addLumberRack(
  parent: THREE.Object3D,
  makeBox: WorkshopTierTools["makeBox"],
  mats: Pick<ProceduralVillageMaterials, "wood" | "woodLight" | "woodDark">,
  x: number,
  y: number,
  z: number
): THREE.Group {
  const rack = new THREE.Group();
  rack.name = "workshop-lumber-rack";
  rack.position.set(x, y, z);
  parent.add(rack);

  // Two vertical rack uprights
  for (const sz of [-0.21, 0.21]) {
    makeBox(rack, 0.055, 0.62, 0.055, mats.woodDark, 0, 0.31, sz, {
      outline: true,
      batter: 0.03,
    });
  }
  // Cross arms holding the timber stack
  for (const armY of [0.16, 0.34, 0.52]) {
    makeBox(rack, 0.16, 0.035, 0.045, mats.woodDark, 0.03, armY, -0.21, {
      outline: false,
    });
    makeBox(rack, 0.16, 0.035, 0.045, mats.woodDark, 0.03, armY, 0.21, {
      outline: false,
    });
  }
  // Stacked horizontal planks
  const lengths = [0.64, 0.58, 0.62, 0.54, 0.48];
  for (let i = 0; i < lengths.length; i += 1) {
    const py = 0.2 + i * 0.082;
    const mat = i % 2 === 0 ? mats.woodLight : mats.wood;
    const yaw = i % 2 === 0 ? 0.04 : -0.03;
    makeBox(rack, 0.095, 0.045, lengths[i]!, mat, 0.045, py, 0, {
      outline: true,
      rotation: [0, yaw, 0],
    });
  }

  return rack;
}

/**
 * Tier 1 — Bench / Sawhorse:
 * Open timber platform, classic crossed sawhorse, compact workbench, anvil
 * block, and a low stack of cut planks.
 */
export function appendWorkshopStand(
  parent: THREE.Group,
  tools: Pick<WorkshopTierTools, "makeBox">,
  mats: Pick<
    ProceduralVillageMaterials,
    "wood" | "woodLight" | "woodDark" | "stone" | "stoneDark"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox } = tools;
  const stand = new THREE.Group();
  stand.name = "workshop-stand";
  if (charm) {
    stand.rotation.y = charm.yawSkew;
    stand.position.y = charm.plinthSink;
  }
  parent.add(stand);

  // Corner stone pads so the platform reads grounded on uneven ground
  for (const sx of [-0.36, 0.36]) {
    for (const sz of [-0.26, 0.26]) {
      makeBox(stand, 0.11, 0.05, 0.11, mats.stoneDark, sx, 0.025, sz, {
        outline: false,
      });
    }
  }

  // Open timber plank platform
  makeBox(stand, 0.86, 0.05, 0.66, mats.wood, 0, 0.06, 0, {
    outline: true,
    batter: 0.04,
    belly: 0.012,
  });
  for (const pz of [-0.22, -0.07, 0.08, 0.23]) {
    makeBox(stand, 0.84, 0.016, 0.11, mats.woodLight, 0, 0.09, pz, {
      outline: false,
    });
  }

  // Classic crossed-leg sawhorse (rear-left)
  for (const sx of [-0.28, -0.02]) {
    makeBox(stand, 0.045, 0.33, 0.045, mats.woodDark, sx, 0.22, -0.06, {
      outline: true,
      rotation: [0.22, 0, 0],
    });
    makeBox(stand, 0.045, 0.33, 0.045, mats.woodDark, sx, 0.22, -0.2, {
      outline: true,
      rotation: [-0.22, 0, 0],
    });
  }
  makeBox(stand, 0.42, 0.05, 0.085, mats.woodDark, -0.15, 0.36, -0.13, {
    outline: true,
  });
  // Freshly sawn plank resting across the sawhorse
  makeBox(stand, 0.48, 0.032, 0.11, mats.woodLight, -0.14, 0.4, -0.12, {
    outline: true,
    rotation: [0, 0.18, 0.03],
  });

  // Compact workbench table (front-left)
  makeBox(stand, 0.38, 0.045, 0.22, mats.wood, -0.16, 0.31, 0.16, {
    outline: true,
  });
  for (const sx of [-0.31, -0.01]) {
    for (const sz of [0.08, 0.24]) {
      makeBox(stand, 0.04, 0.22, 0.04, mats.woodDark, sx, 0.19, sz, {
        outline: true,
      });
    }
  }
  // Small wooden mallet on the bench
  makeBox(stand, 0.11, 0.02, 0.02, mats.woodLight, -0.21, 0.345, 0.15, {
    outline: false,
    rotation: [0, 0.35, 0],
  });
  makeBox(stand, 0.045, 0.04, 0.038, mats.woodDark, -0.16, 0.35, 0.165, {
    outline: false,
    rotation: [0, 0.35, 0],
  });

  // Anvil block (right-front)
  addAnvilOnStump(stand, makeBox, mats, 0.21, 0.085, 0.11);

  // Small neat lumber stack (right-rear)
  makeBox(stand, 0.28, 0.04, 0.13, mats.wood, 0.22, 0.115, -0.17, {
    outline: true,
  });
  makeBox(stand, 0.26, 0.038, 0.12, mats.woodLight, 0.21, 0.154, -0.16, {
    outline: true,
    rotation: [0, 0.06, 0],
  });
  makeBox(stand, 0.22, 0.035, 0.1, mats.wood, 0.23, 0.19, -0.17, {
    outline: false,
    rotation: [0, -0.05, 0],
  });

  return stand;
}

/**
 * Tier 2 — Carpenter Bay:
 * Open-front weathered dark timber shed with stone foundation, pitched shed
 * roof (high in front, sloping down toward the rear), side lumber rack,
 * workbench, and back tool board.
 */
export function appendWorkshopBay(
  parent: THREE.Group,
  tools: Pick<WorkshopTierTools, "makeBox">,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "wood" | "woodLight" | "woodDark" | "slate" | "ochre"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox } = tools;
  const bay = new THREE.Group();
  bay.name = "workshop-open-bay";
  if (charm) {
    bay.rotation.y = charm.yawSkew;
    bay.position.y = charm.plinthSink;
  }
  parent.add(bay);

  // Low weathered stone foundation slab
  makeBox(bay, 0.9, 0.09, 0.78, mats.stone, 0, 0.045, -0.02, {
    outline: true,
    batter: 0.06,
    belly: 0.02,
  });

  // Back wall (dark weathered timber) + side half-walls for open-bay read
  makeBox(bay, 0.74, 0.58, 0.06, mats.woodDark, -0.04, 0.38, -0.34, {
    outline: true,
    batter: 0.04,
  });
  makeBox(bay, 0.06, 0.38, 0.42, mats.wood, -0.38, 0.28, -0.12, {
    outline: true,
  });
  makeBox(bay, 0.06, 0.3, 0.32, mats.wood, 0.3, 0.24, -0.18, {
    outline: true,
  });

  // 4 heavy dark timber corner posts (taller in front for shed pitch)
  const frontTop = 0.88;
  const backTop = 0.68;
  for (const px of [-0.38, 0.3]) {
    makeBox(bay, 0.08, frontTop - 0.08, 0.08, mats.woodDark, px, 0.08 + (frontTop - 0.08) / 2, 0.28, {
      outline: true,
    });
    makeBox(bay, 0.075, backTop - 0.08, 0.075, mats.woodDark, px, 0.08 + (backTop - 0.08) / 2, -0.34, {
      outline: true,
    });
  }

  // Front top lintel beam + diagonal timber knee braces
  makeBox(bay, 0.8, 0.07, 0.085, mats.woodDark, -0.04, frontTop, 0.28, {
    outline: true,
  });
  makeBox(bay, 0.78, 0.065, 0.075, mats.woodDark, -0.04, backTop, -0.34, {
    outline: true,
  });
  for (const [bx, rotZ] of [
    [-0.31, -0.68],
    [0.23, 0.68],
  ] as const) {
    makeBox(bay, 0.19, 0.045, 0.045, mats.woodDark, bx, frontTop - 0.11, 0.28, {
      outline: false,
      rotation: [0, 0, rotZ],
    });
  }

  // Pitched shed roof (high front → low back)
  if (showRoof) {
    const roofGroup = new THREE.Group();
    roofGroup.name = "workshop-shed-roof";
    roofGroup.position.set(-0.04, (frontTop + backTop) / 2 + 0.04, -0.03);
    roofGroup.rotation.x = -0.3;
    bay.add(roofGroup);

    // Slate shingle slab with generous overhang
    makeBox(roofGroup, 0.96, 0.065, 0.86, mats.slate, 0, 0.03, 0, {
      outline: true,
      batter: 0.03,
      belly: 0.014,
    });
    // Timber fascia / bargeboards
    makeBox(roofGroup, 0.98, 0.055, 0.04, mats.woodDark, 0, 0.015, 0.43, {
      outline: true,
    });
    makeBox(roofGroup, 0.98, 0.05, 0.04, mats.woodDark, 0, 0.015, -0.43, {
      outline: true,
    });
    // Exposed rafters underneath
    for (const rx of [-0.34, -0.12, 0.1, 0.32]) {
      makeBox(roofGroup, 0.045, 0.04, 0.82, mats.woodDark, rx, -0.015, 0, {
        outline: false,
      });
    }
  }

  // Exterior right-side lumber rack
  addLumberRack(bay, makeBox, mats, 0.39, 0.08, -0.04);

  // Interior wide carpenter workbench
  makeBox(bay, 0.5, 0.048, 0.22, mats.woodLight, -0.1, 0.32, 0.1, {
    outline: true,
  });
  for (const sx of [-0.3, 0.1]) {
    makeBox(bay, 0.048, 0.22, 0.18, mats.woodDark, sx, 0.19, 0.1, {
      outline: true,
    });
  }
  // Small vice block on bench front edge
  makeBox(bay, 0.06, 0.06, 0.05, mats.stoneDark, -0.26, 0.31, 0.22, {
    outline: false,
  });

  // Warm hanging workshop lantern beneath the front lintel
  if (showRoof) {
    makeBox(bay, 0.02, 0.08, 0.02, mats.stoneDark, -0.31, frontTop - 0.07, 0.33, {
      outline: false,
    });
    makeBox(bay, 0.065, 0.085, 0.065, mats.ochre, -0.31, frontTop - 0.145, 0.33, {
      outline: false,
    });
    makeBox(bay, 0.08, 0.025, 0.08, mats.stoneDark, -0.31, frontTop - 0.098, 0.33, {
      outline: false,
    });
  }

  // Back wall tool board with simple hanging tool silhouettes
  makeBox(bay, 0.38, 0.24, 0.03, mats.wood, -0.06, 0.48, -0.295, {
    outline: true,
  });
  makeBox(bay, 0.025, 0.18, 0.02, mats.woodLight, -0.16, 0.46, -0.275, {
    outline: false,
  });
  makeBox(bay, 0.06, 0.038, 0.024, mats.stoneDark, -0.16, 0.54, -0.275, {
    outline: false,
  });
  makeBox(bay, 0.2, 0.048, 0.016, mats.stoneDark, 0.02, 0.49, -0.275, {
    outline: false,
    rotation: [0, 0, 0.24],
  });

  return bay;
}

/**
 * Tier 3 — Blacksmith Forge:
 * Builds on the open-front Carpenter Bay with a heavy terracotta brick hearth
 * hood, glowing ember firebox, tall square brick chimney with stone collars,
 * angled bellows, anvil on stump, tool rack, and quenching trough.
 */
export function appendWorkshopForge(
  parent: THREE.Group,
  tools: Pick<
    WorkshopTierTools,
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
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, addMesh, addChimneyCrown, unitSphere } = tools;
  const forge = new THREE.Group();
  forge.name = "workshop-forge";
  parent.add(forge);

  // Heavy brick hearth base anchored on the right side
  makeBox(forge, 0.36, 0.3, 0.32, mats.terracotta, 0.22, 0.22, -0.14, {
    outline: true,
    batter: 0.045,
    belly: 0.02,
  });
  // Stone hearth slab
  makeBox(forge, 0.4, 0.042, 0.36, mats.stone, 0.22, 0.385, -0.14, {
    outline: true,
  });

  // Recessed firebox cheeks + dark lintel
  for (const sx of [-0.12, 0.12]) {
    makeBox(forge, 0.09, 0.18, 0.26, mats.terracotta, 0.22 + sx, 0.49, -0.15, {
      outline: true,
    });
  }
  makeBox(forge, 0.36, 0.065, 0.3, mats.stoneDark, 0.22, 0.6, -0.14, {
    outline: true,
  });

  // Glowing ember bed inside the hearth
  makeBox(forge, 0.2, 0.06, 0.19, mats.ochre, 0.22, 0.425, -0.12, {
    outline: false,
  });
  addMesh(forge, unitSphere, mats.ochre, {
    position: [0.18, 0.465, -0.11],
    scale: [0.05, 0.036, 0.045],
    outline: false,
  });
  addMesh(forge, unitSphere, mats.terracotta, {
    position: [0.26, 0.46, -0.13],
    scale: [0.045, 0.032, 0.04],
    outline: false,
  });

  // Heavy tapered brick hearth hood
  makeBox(forge, 0.34, 0.22, 0.28, mats.terracotta, 0.22, 0.74, -0.14, {
    outline: true,
    batter: 0.1,
    belly: 0.02,
  });

  // Tall square brick chimney stack piercing above the shed roof
  if (showRoof) {
    const stack = new THREE.Group();
    stack.name = "workshop-forge-chimney";
    stack.position.set(0.22, 0.84, -0.14);
    stack.rotation.set(-0.01, 0, -0.02);
    forge.add(stack);

    makeBox(stack, 0.19, 0.66, 0.19, mats.terracotta, 0, 0.33, 0, {
      outline: true,
      batter: 0.05,
      belly: 0.02,
    });
    // Stone mortar collar bands
    makeBox(stack, 0.22, 0.035, 0.22, mats.stone, 0, 0.2, 0, {
      outline: false,
    });
    makeBox(stack, 0.215, 0.035, 0.215, mats.stone, 0, 0.48, 0, {
      outline: false,
    });
    addChimneyCrown(stack, 0.66, 1.45, mats.stoneDark, mats.stone);
  }

  // Bellows beside the hearth (angled wooden paddle + iron nozzle)
  makeBox(forge, 0.15, 0.065, 0.21, mats.wood, 0.0, 0.31, -0.14, {
    outline: true,
    rotation: [0, 0.25, -0.2],
  });
  makeBox(forge, 0.16, 0.024, 0.22, mats.woodDark, 0.0, 0.348, -0.14, {
    outline: false,
    rotation: [0, 0.25, -0.26],
  });
  makeBox(forge, 0.09, 0.032, 0.032, mats.stoneDark, 0.08, 0.35, -0.14, {
    outline: false,
  });

  // Anvil on heavy stump in the open working zone
  addAnvilOnStump(forge, makeBox, mats, 0.02, 0.085, 0.18);

  // Exterior left-side tool rack with 4 hanging tools
  const rackX = -0.34;
  makeBox(forge, 0.04, 0.04, 0.4, mats.woodDark, rackX, 0.56, -0.12, {
    outline: true,
  });
  for (const sz of [-0.3, 0.06]) {
    makeBox(forge, 0.035, 0.44, 0.035, mats.woodDark, rackX, 0.34, sz, {
      outline: true,
    });
  }
  for (let i = 0; i < 4; i += 1) {
    const tz = -0.24 + i * 0.08;
    makeBox(forge, 0.02, 0.2, 0.02, mats.woodLight, rackX + 0.02, 0.44, tz, {
      outline: false,
    });
    makeBox(forge, 0.028, 0.04, 0.048, mats.stoneDark, rackX + 0.02, 0.34, tz, {
      outline: false,
    });
  }

  // Small wooden quenching trough at front-left
  makeBox(forge, 0.18, 0.14, 0.14, mats.woodDark, -0.28, 0.155, 0.22, {
    outline: true,
    batter: 0.04,
  });
  makeBox(forge, 0.14, 0.02, 0.1, mats.stoneDark, -0.28, 0.22, 0.22, {
    outline: false,
  });

  return forge;
}
