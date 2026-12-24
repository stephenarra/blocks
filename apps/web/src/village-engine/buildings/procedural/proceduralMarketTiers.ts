/**
 * Fresh 3-tier Market geometry (warm timber stalls, striped cloth awnings,
 * produce crates, market hall) for the live village builder and Hero Studio
 * previews.
 *
 * Palette: warm timber + striped terracotta/cream cloth + cobblestone pad +
 * ochre lantern glow.
 * - Tier 1 (Market Cart): two-wheeled wooden handcart with handles, tilted
 *   cloth awning posts, produce/bread baskets, small wooden crate.
 * - Tier 2 (Market Stall): cobblestone base pad, timber four-post stall frame
 *   with counter, striped terracotta/cream pitched awning roof (gated by
 *   showRoof), stacked produce crates, barrels, warm hanging lantern.
 * - Tier 3 (Market Hall): additive layer adding a wider timber upper truss
 *   frame, pitched slate/terracotta central gable canopy (gated by showRoof),
 *   twin side awning wings, hanging market sign/banner, extra display barrels
 *   and sacks.
 */

import * as THREE from "three";

import type {
  ProceduralCivicTools,
  ProceduralVillageMaterials,
} from "./proceduralCivicCompose";

export interface MarketTierTools {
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

function addProduceBasket(
  parent: THREE.Object3D,
  tools: Pick<MarketTierTools, "makeCylinder" | "addMesh" | "unitSphere">,
  mats: Pick<ProceduralVillageMaterials, "wood" | "bread" | "terracotta" | "ochre" | "cream">,
  x: number,
  y: number,
  z: number,
  radius: number,
  fill: "bread" | "produce"
): void {
  const { makeCylinder, addMesh, unitSphere } = tools;
  // Woven basket body
  makeCylinder(parent, radius, radius * 0.82, 0.08, 8, mats.wood, x, y + 0.04, z, {
    outline: true,
  });
  // Piled goods inside using unitSphere
  const offsets: readonly (readonly [number, number, number, number])[] = [
    [-radius * 0.28, 0.085, 0.01, radius * 0.42],
    [radius * 0.26, 0.082, -radius * 0.14, radius * 0.38],
    [0.01, 0.092, radius * 0.22, radius * 0.36],
    [0.0, 0.105, -0.02, radius * 0.34],
  ];
  for (let i = 0; i < offsets.length; i += 1) {
    const [ox, oy, oz, r] = offsets[i]!;
    const mat =
      fill === "bread"
        ? i % 2 === 0
          ? mats.bread
          : mats.ochre
        : i % 3 === 0
          ? mats.terracotta
          : i % 3 === 1
            ? mats.ochre
            : mats.cream;
    addMesh(parent, unitSphere, mat, {
      position: [x + ox, y + oy, z + oz],
      scale: [r, r * 0.72, r * 0.92],
      outline: false,
    });
  }
}

function addCrate(
  parent: THREE.Object3D,
  makeBox: MarketTierTools["makeBox"],
  mats: Pick<ProceduralVillageMaterials, "wood" | "woodLight" | "woodDark">,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  yaw = 0
): void {
  makeBox(parent, w, h, d, mats.wood, x, y + h / 2, z, {
    outline: true,
    rotation: [0, yaw, 0],
  });
  // Simple corner slat accents
  makeBox(parent, w * 1.03, 0.018, d * 1.03, mats.woodDark, x, y + h * 0.85, z, {
    outline: false,
    rotation: [0, yaw, 0],
  });
  makeBox(parent, w * 0.92, 0.016, d * 0.92, mats.woodLight, x, y + h + 0.004, z, {
    outline: false,
    rotation: [0, yaw, 0],
  });
}

function addBarrel(
  parent: THREE.Object3D,
  makeCylinder: MarketTierTools["makeCylinder"],
  mats: Pick<ProceduralVillageMaterials, "wood" | "woodDark" | "stoneDark">,
  x: number,
  y: number,
  z: number,
  radius = 0.075,
  height = 0.19
): void {
  makeCylinder(parent, radius * 0.92, radius * 0.92, height, 8, mats.wood, x, y + height / 2, z, {
    outline: true,
    belly: 0.018,
  });
  // Iron hoops
  for (const hy of [height * 0.22, height * 0.78]) {
    makeCylinder(parent, radius * 1.02, radius * 1.02, 0.018, 8, mats.stoneDark, x, y + hy, z, {
      outline: false,
    });
  }
  // Recessed lid accent
  makeCylinder(parent, radius * 0.8, radius * 0.8, 0.014, 8, mats.woodDark, x, y + height, z, {
    outline: false,
  });
}

function addStripedAwning(
  parent: THREE.Object3D,
  makeBox: MarketTierTools["makeBox"],
  mats: Pick<ProceduralVillageMaterials, "roofTerracotta" | "cream" | "woodDark">,
  width: number,
  depth: number,
  stripes: number,
  y: number,
  z: number,
  tiltX: number,
  x = 0
): THREE.Group {
  const awning = new THREE.Group();
  awning.position.set(x, y, z);
  awning.rotation.x = tiltX;
  parent.add(awning);

  const stripeW = width / stripes;
  for (let i = 0; i < stripes; i += 1) {
    const sx = -width / 2 + stripeW * (i + 0.5);
    const mat = i % 2 === 0 ? mats.roofTerracotta : mats.cream;
    makeBox(awning, stripeW * 0.98, 0.028, depth, mat, sx, 0, 0, {
      outline: true,
    });
    // Scalloped valance flap along the front edge
    makeBox(awning, stripeW * 0.94, 0.055, 0.02, mat, sx, -0.028, depth / 2, {
      outline: false,
    });
  }

  // Timber front & back edge rails
  makeBox(awning, width + 0.02, 0.028, 0.032, mats.woodDark, 0, -0.012, -depth / 2 + 0.016, {
    outline: false,
  });
  makeBox(awning, width + 0.02, 0.024, 0.026, mats.woodDark, 0, -0.012, depth / 2 - 0.016, {
    outline: false,
  });

  return awning;
}

/**
 * Tier 1 — Market Cart:
 * Two-wheeled wooden handcart with handles, tilted cloth awning posts,
 * produce/bread baskets using unitSphere, and a small wooden crate.
 */
export function appendMarketCart(
  parent: THREE.Group,
  tools: MarketTierTools,
  mats: Pick<
    ProceduralVillageMaterials,
    "wood" | "woodLight" | "woodDark" | "stoneDark" | "roofTerracotta" | "cream" | "ochre" | "bread" | "terracotta"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const cart = new THREE.Group();
  cart.name = "market-tier1-cart";
  if (charm) {
    cart.rotation.y = charm.yawSkew;
    cart.position.y = charm.plinthSink;
  }
  parent.add(cart);

  // Two spoked wooden wheels
  for (const wx of [-0.28, 0.28]) {
    const wheel = new THREE.Group();
    wheel.position.set(wx, 0.14, 0.0);
    wheel.rotation.z = Math.PI / 2;
    cart.add(wheel);
    makeCylinder(wheel, 0.13, 0.13, 0.04, 10, mats.woodDark, 0, 0, 0, {
      outline: true,
    });
    makeCylinder(wheel, 0.045, 0.045, 0.056, 8, mats.stoneDark, 0, 0, 0, {
      outline: false,
    });
  }

  // Axle & front rest legs
  makeBox(cart, 0.62, 0.042, 0.045, mats.woodDark, 0, 0.14, 0.0, {
    outline: true,
  });
  for (const lx of [-0.18, 0.18]) {
    makeBox(cart, 0.036, 0.18, 0.036, mats.woodDark, lx, 0.09, 0.24, {
      outline: true,
    });
  }

  // Cart bed + low side rails
  makeBox(cart, 0.48, 0.045, 0.56, mats.wood, 0, 0.2, 0.02, {
    outline: true,
  });
  makeBox(cart, 0.036, 0.11, 0.56, mats.woodLight, -0.225, 0.27, 0.02, {
    outline: true,
  });
  makeBox(cart, 0.036, 0.11, 0.56, mats.woodLight, 0.225, 0.27, 0.02, {
    outline: true,
  });
  makeBox(cart, 0.48, 0.11, 0.036, mats.woodLight, 0, 0.27, -0.245, {
    outline: true,
  });
  makeBox(cart, 0.48, 0.09, 0.036, mats.woodLight, 0, 0.26, 0.285, {
    outline: true,
  });

  // Handcart pull handles extending forward (kept within -0.48..0.48)
  for (const hx of [-0.18, 0.18]) {
    makeBox(cart, 0.034, 0.034, 0.2, mats.woodDark, hx, 0.2, 0.37, {
      outline: false,
      rotation: [0.12, 0, 0],
    });
  }

  // Tilted cloth awning posts + striped canopy
  for (const px of [-0.22, 0.22]) {
    makeBox(cart, 0.034, 0.46, 0.034, mats.woodDark, px, 0.44, -0.21, {
      outline: true,
    });
    makeBox(cart, 0.034, 0.38, 0.034, mats.woodDark, px, 0.4, 0.22, {
      outline: true,
    });
  }
  addStripedAwning(cart, makeBox, mats, 0.56, 0.56, 5, 0.63, 0.01, 0.2);

  // Produce & bread baskets inside the cart bed
  addProduceBasket(cart, tools, mats, -0.1, 0.225, -0.08, 0.095, "bread");
  addProduceBasket(cart, tools, mats, 0.11, 0.225, 0.08, 0.092, "produce");

  // Small wooden crate beside the cart
  addCrate(cart, makeBox, mats, -0.34, 0.0, 0.26, 0.15, 0.13, 0.14, 0.14);

  return cart;
}

/**
 * Tier 2 — Market Stall:
 * Cobblestone base pad, timber four-post stall frame with counter, striped
 * terracotta/cream pitched awning roof (gated by showRoof), stacked produce
 * crates, barrels, and a warm hanging lantern (mats.ochre).
 */
export function appendMarketStall(
  parent: THREE.Group,
  tools: MarketTierTools,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "wood"
    | "woodLight"
    | "woodDark"
    | "roofTerracotta"
    | "cream"
    | "ochre"
    | "bread"
    | "terracotta"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const stall = new THREE.Group();
  stall.name = "market-tier2-stall";
  if (charm) {
    stall.rotation.y = charm.yawSkew;
    stall.position.y = charm.plinthSink;
  }
  parent.add(stall);

  // Cobblestone base pad (within -0.48..0.48)
  makeBox(stall, 0.88, 0.07, 0.78, mats.stone, 0, 0.035, 0, {
    outline: true,
    batter: 0.05,
    belly: 0.014,
  });
  for (const [cx, cz] of [
    [-0.26, 0.2],
    [0.24, 0.22],
    [-0.1, -0.2],
    [0.28, -0.16],
  ] as const) {
    makeBox(stall, 0.14, 0.016, 0.12, mats.stoneDark, cx, 0.074, cz, {
      outline: false,
      rotation: [0, 0.12, 0],
    });
  }

  // Four-post timber stall frame
  const frontTop = 0.78;
  const backTop = 0.92;
  for (const px of [-0.36, 0.36]) {
    makeBox(stall, 0.062, frontTop - 0.06, 0.062, mats.woodDark, px, 0.06 + (frontTop - 0.06) / 2, 0.24, {
      outline: true,
    });
    makeBox(stall, 0.062, backTop - 0.06, 0.062, mats.woodDark, px, 0.06 + (backTop - 0.06) / 2, -0.26, {
      outline: true,
    });
  }

  // Top lintels & side crossbeams
  makeBox(stall, 0.78, 0.055, 0.065, mats.woodDark, 0, frontTop, 0.24, {
    outline: true,
  });
  makeBox(stall, 0.78, 0.055, 0.065, mats.woodDark, 0, backTop, -0.26, {
    outline: true,
  });
  for (const px of [-0.36, 0.36]) {
    makeBox(stall, 0.05, 0.05, 0.54, mats.woodDark, px, (frontTop + backTop) / 2 - 0.02, -0.01, {
      outline: false,
      rotation: [-0.26, 0, 0],
    });
  }

  // Stall front counter with apron board & top plank
  makeBox(stall, 0.7, 0.26, 0.24, mats.wood, 0, 0.2, 0.14, {
    outline: true,
  });
  makeBox(stall, 0.76, 0.044, 0.3, mats.woodLight, 0, 0.34, 0.14, {
    outline: true,
  });
  // Counter display baskets
  addProduceBasket(stall, tools, mats, -0.2, 0.36, 0.14, 0.088, "bread");
  addProduceBasket(stall, tools, mats, 0.02, 0.36, 0.12, 0.09, "produce");
  addProduceBasket(stall, tools, mats, 0.23, 0.36, 0.15, 0.082, "bread");

  // Striped terracotta/cream pitched awning roof (gated by showRoof)
  if (showRoof) {
    addStripedAwning(stall, makeBox, mats, 0.9, 0.72, 7, 0.87, 0.01, 0.28);

    // Warm hanging lantern beneath the front lintel
    makeBox(stall, 0.018, 0.075, 0.018, mats.stoneDark, -0.28, frontTop - 0.055, 0.28, {
      outline: false,
    });
    makeBox(stall, 0.064, 0.08, 0.064, mats.ochre, -0.28, frontTop - 0.125, 0.28, {
      outline: false,
    });
    makeBox(stall, 0.08, 0.022, 0.08, mats.stoneDark, -0.28, frontTop - 0.082, 0.28, {
      outline: false,
    });
  }

  // Stacked produce crates (rear-left)
  addCrate(stall, makeBox, mats, -0.25, 0.07, -0.16, 0.18, 0.15, 0.16, 0.08);
  addCrate(stall, makeBox, mats, -0.23, 0.22, -0.15, 0.15, 0.13, 0.14, -0.1);

  // Market barrels (rear-right)
  addBarrel(stall, makeCylinder, mats, 0.26, 0.07, -0.16, 0.076, 0.2);
  addBarrel(stall, makeCylinder, mats, 0.11, 0.07, -0.2, 0.066, 0.17);

  return stall;
}

/**
 * Tier 3 — Market Hall:
 * Additive layer adding a wider timber upper truss frame, pitched
 * slate/terracotta central gable canopy (gated by showRoof), twin side awning
 * wings, hanging market sign/banner, and extra display barrels and sacks.
 */
export function appendMarketHall(
  parent: THREE.Group,
  tools: MarketTierTools,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stoneDark"
    | "wood"
    | "woodLight"
    | "woodDark"
    | "slate"
    | "roofTerracotta"
    | "cream"
    | "ochre"
    | "bread"
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, makeCylinder, addMesh, unitSphere } = tools;
  const hall = new THREE.Group();
  hall.name = "market-tier3-hall";
  parent.add(hall);

  // Wider timber upper truss frame rising above the Tier 2 stall
  for (const px of [-0.41, 0.41]) {
    makeBox(hall, 0.056, 0.96, 0.056, mats.woodDark, px, 0.55, 0.28, {
      outline: true,
    });
    makeBox(hall, 0.056, 0.96, 0.056, mats.woodDark, px, 0.55, -0.28, {
      outline: true,
    });
    // Side tie beam
    makeBox(hall, 0.048, 0.05, 0.62, mats.woodDark, px, 1.0, 0, {
      outline: true,
    });
  }
  // Upper front & rear collar beams
  for (const pz of [-0.28, 0.28]) {
    makeBox(hall, 0.88, 0.055, 0.056, mats.woodDark, 0, 1.0, pz, {
      outline: true,
    });
    // King post + diagonal truss braces
    makeBox(hall, 0.046, 0.26, 0.046, mats.woodDark, 0, 1.13, pz, {
      outline: false,
    });
    makeBox(hall, 0.24, 0.036, 0.038, mats.woodDark, -0.14, 1.09, pz, {
      outline: false,
      rotation: [0, 0, 0.52],
    });
    makeBox(hall, 0.24, 0.036, 0.038, mats.woodDark, 0.14, 1.09, pz, {
      outline: false,
      rotation: [0, 0, -0.52],
    });
  }

  // Pitched slate/terracotta central gable canopy (gated by showRoof)
  if (showRoof) {
    const gable = new THREE.Group();
    gable.name = "market-hall-gable";
    gable.position.set(0, 1.18, 0);
    hall.add(gable);

    // Two pitched roof planes (slate with terracotta ridge & fascia accents)
    makeBox(gable, 0.52, 0.052, 0.72, mats.slate, -0.21, 0.04, 0, {
      outline: true,
      rotation: [0, 0, 0.44],
    });
    makeBox(gable, 0.52, 0.052, 0.72, mats.slate, 0.21, 0.04, 0, {
      outline: true,
      rotation: [0, 0, -0.44],
    });
    // Terracotta ridge cap
    makeBox(gable, 0.1, 0.06, 0.74, mats.roofTerracotta, 0, 0.16, 0, {
      outline: true,
    });

    // Twin side awning wings (left & right overhangs)
    addStripedAwning(hall, makeBox, mats, 0.42, 0.62, 3, 0.96, 0, 0.0, -0.24);
    addStripedAwning(hall, makeBox, mats, 0.42, 0.62, 3, 0.96, 0, 0.0, 0.24);
  }

  // Hanging market sign / banner above the front beam
  makeBox(hall, 0.02, 0.09, 0.02, mats.stoneDark, -0.1, 0.93, 0.31, {
    outline: false,
  });
  makeBox(hall, 0.02, 0.09, 0.02, mats.stoneDark, 0.1, 0.93, 0.31, {
    outline: false,
  });
  makeBox(hall, 0.28, 0.13, 0.028, mats.cream, 0, 0.85, 0.31, {
    outline: true,
  });
  makeBox(hall, 0.22, 0.05, 0.032, mats.ochre, 0, 0.85, 0.31, {
    outline: false,
  });

  // Extra display barrels & plump grain sacks flanking the hall (within -0.48..0.48)
  addBarrel(hall, makeCylinder, mats, -0.37, 0.07, 0.34, 0.068, 0.18);
  addBarrel(hall, makeCylinder, mats, 0.37, 0.07, 0.34, 0.068, 0.18);

  for (const [sx, sz, sScale] of [
    [-0.24, 0.35, 1.0],
    [0.24, 0.36, 0.9],
    [0.36, 0.18, 0.85],
  ] as const) {
    addMesh(hall, unitSphere, mats.bread, {
      position: [sx, 0.13 * sScale, sz],
      scale: [0.068 * sScale, 0.088 * sScale, 0.062 * sScale],
      outline: true,
    });
    // Tied sack neck accent
    makeBox(hall, 0.036 * sScale, 0.028 * sScale, 0.036 * sScale, mats.woodLight, sx, 0.21 * sScale, sz, {
      outline: false,
    });
  }

  return hall;
}
