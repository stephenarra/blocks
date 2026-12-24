/**
 * Shared 3-tier bakery trade ladder geometry for the live village builder and
 * Hero Studio previews:
 * - Tier 1 (`appendBakeryStand`): Clay Oven
 * - Tier 2 (`appendBakeryHouse`): Bakehouse
 * - Tier 3 (`appendBakeryShopfront`): Grand Bakery additive upgrade
 */

import * as THREE from "three";

import type { ProceduralCivicTools, ProceduralVillageMaterials } from "./proceduralCivicCompose";
import type { ProceduralSketchTools } from "./proceduralCompose";

export interface BakeryTierTools {
  makeBox: ProceduralCivicTools["makeBox"];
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
  addCrate: (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    scale?: number,
    seed?: number
  ) => THREE.Object3D;
  addChimneyCrown: ProceduralSketchTools["addChimneyCrown"];
  unitSphere: THREE.BufferGeometry;
}

export function appendBakeryStand(
  parent: THREE.Group,
  tools: BakeryTierTools,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "terracotta"
    | "ochre"
    | "wood"
    | "woodLight"
    | "woodDark"
    | "bread"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, addMesh, unitSphere } = tools;
  const stand = new THREE.Group();
  stand.name = "bakery-stand";
  if (charm) {
    stand.rotation.y = charm.yawSkew;
    stand.position.y = charm.plinthSink;
  }
  parent.add(stand);

  // Low stone hearth pad.
  makeBox(stand, 0.72, 0.06, 0.52, mats.stone, 0, 0.03, 0, {
    outline: true,
    batter: 0.04,
    belly: 0.012,
  });
  makeBox(stand, 0.42, 0.05, 0.36, mats.stoneDark, -0.1, 0.08, -0.04, {
    outline: true,
    batter: 0.03,
  });

  // Small rounded terracotta beehive dome oven (half-dome sitting on hearth).
  addMesh(stand, unitSphere, mats.terracotta, {
    position: [-0.1, 0.105, -0.05],
    scale: [0.19, 0.21, 0.18],
    outline: true,
  });
  // Mud-stone lip around the dome base.
  makeBox(stand, 0.34, 0.035, 0.3, mats.stone, -0.1, 0.11, -0.05, {
    outline: false,
  });

  // Recessed dark arched firebox opening with glowing ochre embers.
  makeBox(stand, 0.13, 0.11, 0.06, mats.stoneDark, -0.1, 0.155, 0.095, {
    outline: true,
  });
  addMesh(stand, unitSphere, mats.stoneDark, {
    position: [-0.1, 0.21, 0.095],
    scale: [0.065, 0.045, 0.03],
    outline: false,
  });
  // Glowing ember bed inside firebox.
  makeBox(stand, 0.09, 0.025, 0.04, mats.ochre, -0.1, 0.12, 0.11, {
    outline: false,
  });
  addMesh(stand, unitSphere, mats.ochre, {
    position: [-0.12, 0.135, 0.115],
    scale: [0.028, 0.018, 0.02],
    outline: false,
  });
  addMesh(stand, unitSphere, mats.ochre, {
    position: [-0.075, 0.132, 0.118],
    scale: [0.022, 0.016, 0.018],
    outline: false,
  });

  // Stubby stone/terracotta flue chimney.
  makeBox(stand, 0.09, 0.14, 0.09, mats.stone, -0.1, 0.33, -0.13, {
    outline: true,
    batter: 0.05,
  });
  makeBox(stand, 0.105, 0.035, 0.105, mats.terracotta, -0.1, 0.41, -0.13, {
    outline: true,
  });

  // Side timber plank resting on two low blocks with 3 bread loaves.
  makeBox(stand, 0.05, 0.11, 0.22, mats.woodDark, 0.14, 0.115, 0.04, {
    outline: true,
  });
  makeBox(stand, 0.05, 0.11, 0.22, mats.woodDark, 0.3, 0.115, 0.04, {
    outline: true,
  });
  makeBox(stand, 0.26, 0.03, 0.28, mats.woodLight, 0.22, 0.185, 0.04, {
    outline: true,
  });
  addMesh(stand, unitSphere, mats.bread, {
    position: [0.16, 0.22, 0.0],
    scale: [0.06, 0.032, 0.045],
    outline: false,
  });
  addMesh(stand, unitSphere, mats.bread, {
    position: [0.27, 0.22, 0.02],
    scale: [0.055, 0.03, 0.042],
    outline: false,
  });
  addMesh(stand, unitSphere, mats.bread, {
    position: [0.21, 0.218, 0.11],
    scale: [0.05, 0.028, 0.038],
    outline: false,
  });

  // Wooden bread peel / paddle leaning beside the clay oven.
  const peel = new THREE.Group();
  peel.name = "bakery-bread-peel";
  peel.position.set(-0.33, 0.06, 0.08);
  peel.rotation.set(-0.1, 0.18, -0.22);
  stand.add(peel);
  makeBox(peel, 0.024, 0.42, 0.022, mats.wood, 0, 0.21, 0, {
    outline: false,
  });
  makeBox(peel, 0.095, 0.11, 0.016, mats.woodLight, 0, 0.055, 0, {
    outline: false,
  });

  return stand;
}

export function appendBakeryHouse(
  parent: THREE.Group,
  tools: Pick<BakeryTierTools, "makeBox" | "addMesh" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    | "cream"
    | "stone"
    | "stoneDark"
    | "warmStone"
    | "terracotta"
    | "slate"
    | "wood"
    | "woodLight"
    | "woodDark"
    | "window"
    | "ochre"
    | "bread"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, addMesh, unitSphere } = tools;
  const house = new THREE.Group();
  house.name = "bakery-tier2-bakehouse";
  if (charm) {
    house.rotation.y = charm.yawSkew;
    house.position.y = charm.plinthSink;
  }
  parent.add(house);

  // Stone plinth foundation.
  makeBox(house, 0.64, 0.08, 0.54, mats.stone, -0.04, 0.04, -0.02, {
    outline: true,
    batter: 0.03,
    belly: 0.01,
  });

  // Cream/stone rectangular cottage body.
  makeBox(house, 0.58, 0.36, 0.48, mats.cream, -0.04, 0.26, -0.02, {
    outline: true,
    batter: 0.02,
    belly: 0.012,
  });
  // Corner stone quoins accenting the bakehouse walls.
  for (const sx of [-0.32, 0.24]) {
    makeBox(house, 0.05, 0.36, 0.05, mats.warmStone, sx, 0.26, 0.21, {
      outline: false,
    });
    makeBox(house, 0.05, 0.36, 0.05, mats.warmStone, sx, 0.26, -0.25, {
      outline: false,
    });
  }

  // Front wood step.
  makeBox(house, 0.26, 0.05, 0.14, mats.woodDark, -0.06, 0.025, 0.3, {
    outline: true,
  });
  makeBox(house, 0.22, 0.03, 0.1, mats.woodLight, -0.06, 0.065, 0.28, {
    outline: false,
  });

  // Recessed serving window with sill and small striped terracotta/cream awning.
  makeBox(house, 0.24, 0.16, 0.04, mats.woodDark, -0.06, 0.26, 0.215, {
    outline: true,
  });
  makeBox(house, 0.19, 0.12, 0.025, mats.window, -0.06, 0.26, 0.225, {
    outline: false,
  });
  makeBox(house, 0.28, 0.03, 0.09, mats.woodLight, -0.06, 0.175, 0.25, {
    outline: true,
  });
  addMesh(house, unitSphere, mats.bread, {
    position: [-0.11, 0.205, 0.255],
    scale: [0.048, 0.026, 0.032],
    outline: false,
  });
  addMesh(house, unitSphere, mats.bread, {
    position: [-0.01, 0.205, 0.255],
    scale: [0.044, 0.024, 0.03],
    outline: false,
  });

  const awningWidth = 0.34;
  const stripeCount = 5;
  const stripeW = awningWidth / stripeCount;
  for (let i = 0; i < stripeCount; i += 1) {
    makeBox(
      house,
      stripeW * 0.96,
      0.022,
      0.16,
      i % 2 === 0 ? mats.terracotta : mats.cream,
      -0.06 - awningWidth / 2 + (i + 0.5) * stripeW,
      0.385,
      0.29,
      {
        outline: false,
        rotation: [0.38, 0, 0],
      }
    );
  }
  makeBox(house, awningWidth + 0.02, 0.025, 0.03, mats.woodDark, -0.06, 0.415, 0.22, {
    outline: true,
  });

  // Side-attached domed brick oven on the +X side.
  makeBox(house, 0.2, 0.12, 0.26, mats.stone, 0.33, 0.06, -0.02, {
    outline: true,
    batter: 0.03,
  });
  addMesh(house, unitSphere, mats.terracotta, {
    position: [0.33, 0.12, -0.02],
    scale: [0.13, 0.15, 0.135],
    outline: true,
  });
  makeBox(house, 0.07, 0.075, 0.04, mats.stoneDark, 0.33, 0.15, 0.1, {
    outline: false,
  });
  makeBox(house, 0.05, 0.02, 0.025, mats.ochre, 0.33, 0.13, 0.112, {
    outline: false,
  });
  // Tapered stone flue stack rising from the side oven.
  makeBox(house, 0.095, 0.18, 0.095, mats.stone, 0.33, 0.33, -0.08, {
    outline: true,
    batter: 0.1,
  });
  makeBox(house, 0.105, 0.03, 0.105, mats.stoneDark, 0.33, 0.43, -0.08, {
    outline: true,
  });

  // Low-pitched slate gable roof gated by showRoof.
  if (showRoof) {
    const roof = new THREE.Group();
    roof.name = "bakery-tier2-roof";
    roof.position.set(-0.04, 0.44, -0.02);
    house.add(roof);

    // Gable end triangles approximated cleanly with stepped cream blocks.
    makeBox(roof, 0.56, 0.07, 0.4, mats.cream, 0, 0.035, 0, {
      outline: false,
    });
    makeBox(roof, 0.54, 0.06, 0.24, mats.cream, 0, 0.09, 0, {
      outline: false,
    });
    // Two low-pitched slate roof slopes.
    makeBox(roof, 0.66, 0.04, 0.34, mats.slate, 0, 0.085, 0.155, {
      outline: true,
      rotation: [0.36, 0, 0],
    });
    makeBox(roof, 0.66, 0.04, 0.34, mats.slate, 0, 0.085, -0.155, {
      outline: true,
      rotation: [-0.36, 0, 0],
    });
    // Ridge beam.
    makeBox(roof, 0.67, 0.035, 0.055, mats.stoneDark, 0, 0.155, 0, {
      outline: true,
    });
  }

  return house;
}

export function appendBakeryShopfront(
  parent: THREE.Group,
  tools: Pick<BakeryTierTools, "makeBox" | "addMesh" | "addChimneyCrown" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    | "cream"
    | "ochre"
    | "wood"
    | "woodDark"
    | "woodLight"
    | "bread"
    | "terracotta"
    | "slate"
    | "stone"
    | "stoneDark"
    | "window"
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, addMesh, addChimneyCrown, unitSphere } = tools;
  const shopfront = new THREE.Group();
  shopfront.name = "bakery-shopfront";
  parent.add(shopfront);

  // Wider striped serving awning across the storefront.
  const awningWidth = 0.72;
  const awningStripes = 7;
  const awningStripeWidth = awningWidth / awningStripes;
  for (let i = 0; i < awningStripes; i += 1) {
    makeBox(
      shopfront,
      awningStripeWidth * 0.96,
      0.028,
      0.24,
      i % 2 === 0 ? mats.terracotta : mats.cream,
      -awningWidth / 2 + (i + 0.5) * awningStripeWidth,
      0.44,
      0.34,
      {
        outline: false,
        rotation: [0.4, 0, 0],
      }
    );
  }
  makeBox(
    shopfront,
    awningWidth + 0.04,
    0.032,
    0.04,
    mats.woodDark,
    0,
    0.49,
    0.25,
    { outline: true }
  );

  // Wider serving counter with stacked loaves.
  makeBox(shopfront, 0.62, 0.032, 0.14, mats.woodLight, -0.02, 0.21, 0.36, {
    outline: true,
  });
  for (const sx of [-0.28, 0.24]) {
    makeBox(shopfront, 0.04, 0.2, 0.04, mats.woodDark, sx, 0.1, 0.38, {
      outline: true,
    });
  }
  addMesh(shopfront, unitSphere, mats.bread, {
    position: [-0.18, 0.245, 0.36],
    scale: [0.055, 0.028, 0.038],
    outline: false,
  });
  addMesh(shopfront, unitSphere, mats.bread, {
    position: [-0.07, 0.245, 0.36],
    scale: [0.052, 0.026, 0.036],
    outline: false,
  });
  addMesh(shopfront, unitSphere, mats.bread, {
    position: [-0.125, 0.28, 0.355],
    scale: [0.046, 0.024, 0.032],
    outline: false,
  });
  addMesh(shopfront, unitSphere, mats.bread, {
    position: [0.08, 0.245, 0.36],
    scale: [0.058, 0.03, 0.038],
    outline: false,
  });
  addMesh(shopfront, unitSphere, mats.bread, {
    position: [0.19, 0.242, 0.36],
    scale: [0.048, 0.025, 0.034],
    outline: false,
  });

  // Stacked firewood rack on the left side.
  const rack = new THREE.Group();
  rack.name = "bakery-firewood-rack";
  rack.position.set(-0.37, 0, -0.02);
  shopfront.add(rack);
  makeBox(rack, 0.1, 0.025, 0.28, mats.woodDark, 0, 0.0125, 0, {
    outline: true,
  });
  for (const lz of [-0.12, 0.12]) {
    makeBox(rack, 0.03, 0.2, 0.03, mats.woodDark, 0, 0.1, lz, {
      outline: false,
    });
  }
  const logRows = [
    { y: 0.048, zs: [-0.07, 0, 0.07] },
    { y: 0.095, zs: [-0.04, 0.04] },
    { y: 0.14, zs: [0] },
  ];
  for (const row of logRows) {
    for (const lz of row.zs) {
      makeBox(rack, 0.09, 0.04, 0.05, mats.wood, 0, row.y, lz, {
        outline: false,
      });
    }
  }

  // Flour sacks (cream) tucked beside the counter.
  addMesh(shopfront, unitSphere, mats.cream, {
    position: [0.34, 0.085, 0.27],
    scale: [0.068, 0.085, 0.062],
    outline: true,
  });
  addMesh(shopfront, unitSphere, mats.cream, {
    position: [0.4, 0.07, 0.16],
    scale: [0.058, 0.07, 0.055],
    outline: false,
  });

  // Warm hanging lantern (ochre) suspended from the awning bar.
  makeBox(shopfront, 0.016, 0.06, 0.016, mats.woodDark, 0.28, 0.43, 0.41, {
    outline: false,
  });
  addMesh(shopfront, unitSphere, mats.ochre, {
    position: [0.28, 0.375, 0.41],
    scale: [0.036, 0.045, 0.036],
    outline: false,
  });

  // Upper flour-loft gable dormer and taller brick main chimney gated by showRoof.
  if (showRoof) {
    const dormer = new THREE.Group();
    dormer.name = "bakery-flour-dormer";
    dormer.position.set(-0.08, 0.56, 0.16);
    shopfront.add(dormer);
    makeBox(dormer, 0.24, 0.16, 0.2, mats.cream, 0, 0.08, 0, {
      outline: true,
    });
    makeBox(dormer, 0.12, 0.1, 0.03, mats.window, 0, 0.085, 0.1, {
      outline: false,
    });
    makeBox(dormer, 0.16, 0.03, 0.24, mats.slate, -0.065, 0.18, 0, {
      outline: true,
      rotation: [0, 0, 0.45],
    });
    makeBox(dormer, 0.16, 0.03, 0.24, mats.slate, 0.065, 0.18, 0, {
      outline: true,
      rotation: [0, 0, -0.45],
    });

    const stack = new THREE.Group();
    stack.name = "bakery-shop-chimney";
    stack.position.set(0.28, 0.44, -0.1);
    stack.rotation.set(-0.02, 0, 0.03);
    shopfront.add(stack);
    makeBox(stack, 0.12, 0.42, 0.12, mats.terracotta, 0, 0.21, 0, {
      outline: true,
      batter: 0.05,
      belly: 0.02,
    });
    makeBox(stack, 0.135, 0.025, 0.135, mats.stone, 0, 0.14, 0, {
      outline: false,
    });
    addChimneyCrown(stack, 0.42, 1.2, mats.stoneDark, mats.stone);
  }

  return shopfront;
}
