/**
 * Fresh 3-tier Boathouse geometry (Fishing & Harbor) for the live village
 * builder and Hero Studio previews.
 *
 * Palette: weathered harbor timber + slate gabled roof + warm ochre lantern.
 * - Tier 1 (Slipway / Mooring): low wooden pier planks on pilings, mooring
 *   bollard posts, drying net poles with hanging net panels, rope coil accent.
 * - Tier 2 (Boat Shed): weathered timber shed on pilings, wide open front boat
 *   doorway, low-pitched gabled slate roof with bargeboards and exposed rafters,
 *   side dock walkway, hanging warm lantern.
 * - Tier 3 (Shipyard): additive layer on Tier 2 with a tall timber framing
 *   gantry arch, boat hull keel & ribs under construction, harbor crane jib with
 *   cable & hook block, stacked planks, and corner lantern post.
 */

import * as THREE from "three";

import type {
  ProceduralCivicTools,
  ProceduralVillageMaterials,
} from "./proceduralCivicCompose";

export interface BoathouseTierTools {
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

function addPilingCluster(
  parent: THREE.Object3D,
  makeCylinder: BoathouseTierTools["makeCylinder"],
  mats: Pick<ProceduralVillageMaterials, "woodDark" | "stoneDark">,
  positions: readonly (readonly [number, number])[],
  height: number,
  radius = 0.036
): void {
  for (const [px, pz] of positions) {
    makeCylinder(
      parent,
      radius * 0.92,
      radius,
      height,
      7,
      mats.woodDark,
      px,
      height / 2,
      pz,
      { outline: true, batter: 0.03 }
    );
    makeCylinder(
      parent,
      radius * 1.12,
      radius * 1.18,
      0.032,
      7,
      mats.stoneDark,
      px,
      0.016,
      pz,
      { outline: false }
    );
  }
}

function addMooringBollard(
  parent: THREE.Object3D,
  makeCylinder: BoathouseTierTools["makeCylinder"],
  mats: Pick<ProceduralVillageMaterials, "woodDark" | "stoneDark">,
  x: number,
  y: number,
  z: number
): void {
  makeCylinder(parent, 0.032, 0.038, 0.16, 7, mats.woodDark, x, y + 0.08, z, {
    outline: true,
    batter: 0.04,
  });
  makeCylinder(parent, 0.044, 0.044, 0.026, 7, mats.stoneDark, x, y + 0.16, z, {
    outline: false,
  });
}

function addRopeCoil(
  parent: THREE.Object3D,
  makeCylinder: BoathouseTierTools["makeCylinder"],
  mats: Pick<ProceduralVillageMaterials, "cream" | "woodLight">,
  x: number,
  y: number,
  z: number
): void {
  makeCylinder(parent, 0.056, 0.06, 0.024, 8, mats.cream, x, y + 0.012, z, {
    outline: false,
  });
  makeCylinder(parent, 0.036, 0.04, 0.034, 8, mats.woodLight, x, y + 0.02, z, {
    outline: false,
  });
}

function addStackedPlanks(
  parent: THREE.Object3D,
  makeBox: BoathouseTierTools["makeBox"],
  mats: Pick<ProceduralVillageMaterials, "wood" | "woodLight" | "woodDark">,
  x: number,
  y: number,
  z: number
): void {
  const planks: readonly (readonly [number, number, number, "wood" | "woodLight" | "woodDark"])[] = [
    [0.34, 0.028, 0.095, "wood"],
    [0.32, 0.026, 0.09, "woodLight"],
    [0.28, 0.024, 0.082, "wood"],
    [0.24, 0.022, 0.074, "woodLight"],
  ];
  let py = y;
  for (let i = 0; i < planks.length; i += 1) {
    const [w, h, d, matKey] = planks[i]!;
    const yaw = i % 2 === 0 ? 0.05 : -0.04;
    makeBox(parent, w, h, d, mats[matKey], x, py + h / 2, z, {
      outline: i < 2,
      rotation: [0, yaw, 0],
    });
    py += h + 0.002;
  }
}

/**
 * Tier 1 — Slipway / Mooring:
 * Low wooden pier planks on pilings, mooring bollard posts, drying net poles
 * with hanging cloth/net panels, and a small rope coil accent.
 */
export function appendBoathouseSlip(
  parent: THREE.Group,
  tools: Pick<BoathouseTierTools, "makeBox" | "makeCylinder" | "addMesh" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    "wood" | "woodLight" | "woodDark" | "stoneDark" | "cream" | "ochre"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const slip = new THREE.Group();
  slip.name = "boathouse-slip-tier1";
  if (charm) {
    slip.rotation.y = charm.yawSkew;
    slip.position.y = charm.plinthSink;
  }
  parent.add(slip);

  const deckY = 0.14;

  // Support pilings under the pier
  addPilingCluster(
    slip,
    makeCylinder,
    mats,
    [
      [-0.38, -0.3],
      [0.38, -0.3],
      [-0.38, 0.0],
      [0.38, 0.0],
      [-0.38, 0.3],
      [0.38, 0.3],
    ],
    deckY,
    0.036
  );

  // Longitudinal stringer beams
  for (const sx of [-0.28, 0.0, 0.28]) {
    makeBox(slip, 0.05, 0.045, 0.72, mats.woodDark, sx, deckY - 0.01, 0, {
      outline: false,
    });
  }

  // Pier deck base + individual weathered plank strips
  makeBox(slip, 0.86, 0.034, 0.72, mats.wood, 0, deckY + 0.017, 0, {
    outline: true,
    batter: 0.03,
  });
  for (let i = 0; i < 6; i += 1) {
    const pz = -0.28 + i * 0.112;
    const mat = i % 2 === 0 ? mats.woodLight : mats.wood;
    makeBox(slip, 0.84, 0.014, 0.088, mat, 0, deckY + 0.04, pz, {
      outline: false,
    });
  }

  // Mooring bollard posts along the front harbor edge
  addMooringBollard(slip, makeCylinder, mats, -0.34, deckY + 0.034, 0.3);
  addMooringBollard(slip, makeCylinder, mats, 0.34, deckY + 0.034, 0.3);
  addMooringBollard(slip, makeCylinder, mats, 0.0, deckY + 0.034, 0.31);

  // Drying net poles (rear-left) with crossbar and hanging cloth/net panels
  const identity = new THREE.Group();
  identity.name = "boathouse-identity";
  identity.userData["dynamic"] = true;
  slip.add(identity);
  const poleTop = 0.68;
  for (const px of [-0.34, -0.02]) {
    makeCylinder(
      identity,
      0.022,
      0.028,
      poleTop - deckY,
      6,
      mats.woodDark,
      px,
      deckY + (poleTop - deckY) / 2,
      -0.22,
      { outline: true }
    );
  }
  const crossbar = makeBox(identity, 0.4, 0.028, 0.028, mats.woodDark, -0.18, poleTop - 0.02, -0.22, {
    outline: true,
  });
  crossbar.name = "boathouse-ridge-beam";
  crossbar.userData["dynamic"] = true;
  // Two draped net/cloth panels
  makeBox(identity, 0.12, 0.28, 0.018, mats.cream, -0.25, 0.5, -0.21, {
    outline: true,
    rotation: [0.06, 0, -0.03],
  });
  makeBox(identity, 0.11, 0.24, 0.018, mats.woodLight, -0.1, 0.52, -0.21, {
    outline: true,
    rotation: [0.08, 0, 0.04],
  });

  // Small rope coil accent on the front-right deck
  addRopeCoil(slip, makeCylinder, mats, 0.24, deckY + 0.046, 0.14);

  // Small low marker lantern stub on rear-right corner
  makeBox(slip, 0.045, 0.22, 0.045, mats.woodDark, 0.34, deckY + 0.14, -0.24, {
    outline: false,
  });
  makeBox(slip, 0.055, 0.065, 0.055, mats.ochre, 0.34, deckY + 0.275, -0.24, {
    outline: false,
  });

  return slip;
}

/**
 * Tier 2 — Boat Shed:
 * Weathered timber shed on pilings, wide open front boat doorway, low-pitched
 * gabled slate roof with bargeboards and exposed rafters (gated by showRoof),
 * side dock walkway, and hanging warm lantern.
 */
export function appendBoathouseShed(
  parent: THREE.Group,
  tools: Pick<BoathouseTierTools, "makeBox" | "makeCylinder" | "addMesh" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "wood" | "woodLight" | "woodDark" | "slate" | "ochre" | "cream"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const shed = new THREE.Group();
  shed.name = "boathouse-tier2-shed";
  if (charm) {
    shed.rotation.y = charm.yawSkew;
    shed.position.y = charm.plinthSink;
  }
  parent.add(shed);

  const deckY = 0.16;

  // Pilings supporting both the shed and the side dock walkway
  addPilingCluster(
    shed,
    makeCylinder,
    mats,
    [
      [-0.4, -0.34],
      [-0.02, -0.34],
      [0.36, -0.34],
      [-0.4, 0.0],
      [0.36, 0.0],
      [-0.4, 0.34],
      [-0.02, 0.34],
      [0.36, 0.34],
    ],
    deckY,
    0.036
  );

  // Full timber pier deck beneath shed + side walkway
  makeBox(shed, 0.9, 0.04, 0.84, mats.wood, 0, deckY + 0.02, 0, {
    outline: true,
    batter: 0.03,
  });

  // Side dock walkway planks on the right (+X) side
  for (let i = 0; i < 6; i += 1) {
    const pz = -0.32 + i * 0.128;
    makeBox(shed, 0.24, 0.015, 0.095, i % 2 === 0 ? mats.woodLight : mats.wood, 0.32, deckY + 0.045, pz, {
      outline: false,
    });
  }
  addMooringBollard(shed, makeCylinder, mats, 0.38, deckY + 0.04, 0.34);
  addRopeCoil(shed, makeCylinder, mats, 0.31, deckY + 0.052, 0.16);

  // Shed body sits left-of-center so the side dock walkway reads clearly
  const cx = -0.11;
  const shedW = 0.56;
  const shedD = 0.62;
  const wallBottom = deckY + 0.04;
  const wallH = 0.44;
  const wallTop = wallBottom + wallH;

  // Back wall
  makeBox(shed, shedW, wallH, 0.05, mats.woodDark, cx, wallBottom + wallH / 2, -shedD / 2 + 0.025, {
    outline: true,
  });
  // Left & right side walls
  for (const side of [-1, 1]) {
    makeBox(
      shed,
      0.05,
      wallH,
      shedD,
      mats.wood,
      cx + side * (shedW / 2 - 0.025),
      wallBottom + wallH / 2,
      0,
      { outline: true }
    );
  }
  // Wide open front boat doorway: corner jambs + top header beam
  for (const side of [-1, 1]) {
    makeBox(
      shed,
      0.085,
      wallH,
      0.06,
      mats.woodDark,
      cx + side * (shedW / 2 - 0.042),
      wallBottom + wallH / 2,
      shedD / 2 - 0.03,
      { outline: true }
    );
  }
  makeBox(shed, shedW, 0.065, 0.065, mats.woodDark, cx, wallTop - 0.032, shedD / 2 - 0.03, {
    outline: true,
  });

  // Low interior gable walls (triangular approximation via stepped planks)
  makeBox(shed, shedW - 0.04, 0.08, 0.045, mats.wood, cx, wallTop + 0.04, -shedD / 2 + 0.025, {
    outline: false,
  });
  makeBox(shed, shedW * 0.62, 0.075, 0.045, mats.wood, cx, wallTop + 0.11, -shedD / 2 + 0.025, {
    outline: false,
  });
  makeBox(shed, shedW * 0.28, 0.06, 0.045, mats.wood, cx, wallTop + 0.17, -shedD / 2 + 0.025, {
    outline: false,
  });

  // Low-pitched gabled slate roof with bargeboards and exposed rafters
  if (showRoof) {
    const roofGroup = new THREE.Group();
    roofGroup.name = "boathouse-gable-roof";
    roofGroup.position.set(cx, wallTop + 0.02, 0);
    shed.add(roofGroup);

    const roofD = shedD + 0.14;
    const slopeLen = 0.39;
    const pitch = 0.42;

    for (const side of [-1, 1]) {
      const panel = new THREE.Group();
      panel.position.set(side * 0.165, 0.11, 0);
      panel.rotation.z = -side * pitch;
      roofGroup.add(panel);

      // Slate roof slope
      makeBox(panel, slopeLen, 0.048, roofD, mats.slate, 0, 0.02, 0, {
        outline: true,
        batter: 0.02,
      });
      // Front & back bargeboards
      for (const bz of [-roofD / 2 + 0.018, roofD / 2 - 0.018]) {
        makeBox(panel, slopeLen + 0.02, 0.046, 0.028, mats.woodDark, 0, 0.005, bz, {
          outline: true,
        });
      }
      // Exposed rafters underneath
      for (const rz of [-0.24, -0.08, 0.08, 0.24]) {
        makeBox(panel, slopeLen - 0.02, 0.032, 0.032, mats.woodDark, 0, -0.016, rz, {
          outline: false,
        });
      }
    }
    // Ridge beam cap (named for skyline landmark tests)
    const ridgeBeam = makeBox(roofGroup, 0.055, 0.05, roofD + 0.02, mats.stoneDark, 0, 0.198, 0, {
      outline: true,
    });
    ridgeBeam.name = "boathouse-ridge-beam";
    ridgeBeam.userData["dynamic"] = true;
  }

  // Hanging warm lantern beside the open front doorway (identity landmark)
  if (showRoof) {
    const identity = new THREE.Group();
    identity.name = "boathouse-identity";
    identity.userData["dynamic"] = true;
    shed.add(identity);
    const lx = cx + shedW / 2 - 0.06;
    const lz = shedD / 2 + 0.05;
    makeBox(identity, 0.018, 0.075, 0.018, mats.stoneDark, lx, wallTop - 0.055, lz, {
      outline: false,
    });
    makeBox(identity, 0.062, 0.08, 0.062, mats.ochre, lx, wallTop - 0.125, lz, {
      outline: false,
    });
    makeBox(identity, 0.076, 0.022, 0.076, mats.stoneDark, lx, wallTop - 0.082, lz, {
      outline: false,
    });
  }

  return shed;
}

/**
 * Tier 3 — Shipyard:
 * Additive layer on Tier 2 with a tall timber framing gantry arch, boat hull
 * keel & ribs under construction, harbor crane jib with cable & hook block,
 * stacked planks, and a corner lantern post.
 */
export function appendBoathouseShipyard(
  parent: THREE.Group,
  tools: Pick<BoathouseTierTools, "makeBox" | "makeCylinder" | "addMesh" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "wood" | "woodLight" | "woodDark" | "ochre" | "cream"
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, makeCylinder } = tools;
  const shipyard = new THREE.Group();
  shipyard.name = "boathouse-tier3-shipyard";
  parent.add(shipyard);

  const deckY = 0.2;

  // Tall timber framing gantry arch over the slipway / side yard
  const archTop = 1.06;
  const archZ = 0.18;
  for (const ax of [-0.4, 0.4]) {
    makeBox(
      shipyard,
      0.058,
      archTop - deckY,
      0.058,
      mats.woodDark,
      ax,
      deckY + (archTop - deckY) / 2,
      archZ,
      { outline: true }
    );
  }
  makeBox(shipyard, 0.88, 0.062, 0.064, mats.woodDark, 0, archTop, archZ, {
    outline: true,
  });
  // Diagonal knee braces on the gantry arch
  for (const [bx, rotZ] of [
    [-0.31, -0.72],
    [0.31, 0.72],
  ] as const) {
    makeBox(shipyard, 0.19, 0.036, 0.036, mats.woodDark, bx, archTop - 0.1, archZ, {
      outline: false,
      rotation: [0, 0, rotZ],
    });
  }

  // Boat hull keel & ribs under construction on the front deck apron
  const hullX = -0.11;
  const hullZ = 0.28;
  makeBox(shipyard, 0.42, 0.04, 0.048, mats.woodDark, hullX, deckY + 0.045, hullZ, {
    outline: true,
  });
  // Curved stem & stern posts
  makeBox(shipyard, 0.04, 0.15, 0.045, mats.woodDark, hullX - 0.2, deckY + 0.11, hullZ, {
    outline: true,
    rotation: [0, 0, 0.28],
  });
  makeBox(shipyard, 0.04, 0.13, 0.045, mats.woodDark, hullX + 0.2, deckY + 0.1, hullZ, {
    outline: true,
    rotation: [0, 0, -0.22],
  });
  // Hull ribs straddling the keel
  for (const rx of [-0.12, -0.04, 0.04, 0.12]) {
    makeBox(shipyard, 0.026, 0.022, 0.2, mats.woodLight, hullX + rx, deckY + 0.068, hullZ, {
      outline: false,
    });
    for (const side of [-1, 1]) {
      makeBox(
        shipyard,
        0.024,
        0.12,
        0.024,
        mats.woodLight,
        hullX + rx,
        deckY + 0.12,
        hullZ + side * 0.095,
        { outline: false, rotation: [side * 0.28, 0, 0] }
      );
    }
  }

  // Harbor crane jib mounted on the right side dock
  const craneX = 0.34;
  const craneZ = -0.18;
  const mastH = 0.84;
  makeCylinder(
    shipyard,
    0.032,
    0.038,
    mastH,
    7,
    mats.woodDark,
    craneX,
    deckY + mastH / 2,
    craneZ,
    { outline: true }
  );
  // Angled jib arm reaching forward over the harbor edge
  makeBox(shipyard, 0.042, 0.044, 0.48, mats.wood, craneX, deckY + mastH - 0.04, craneZ + 0.18, {
    outline: true,
    rotation: [-0.36, 0, 0],
  });
  // Diagonal brace strut
  makeBox(shipyard, 0.03, 0.03, 0.28, mats.woodDark, craneX, deckY + mastH - 0.16, craneZ + 0.1, {
    outline: false,
    rotation: [-0.62, 0, 0],
  });
  // Hanging cable & hook block
  if (showRoof) {
    const cableZ = craneZ + 0.36;
    const cableTop = deckY + mastH + 0.04;
    makeBox(shipyard, 0.012, 0.34, 0.012, mats.stoneDark, craneX, cableTop - 0.17, cableZ, {
      outline: false,
    });
    makeBox(shipyard, 0.052, 0.052, 0.052, mats.stone, craneX, cableTop - 0.36, cableZ, {
      outline: false,
    });
    makeBox(shipyard, 0.022, 0.04, 0.022, mats.stoneDark, craneX, cableTop - 0.4, cableZ, {
      outline: false,
    });
  }

  // Stacked timber planks beside the shipyard apron
  addStackedPlanks(shipyard, makeBox, mats, 0.28, deckY, 0.26);

  // Corner lantern post at front-left
  const postX = -0.4;
  const postZ = 0.38;
  makeBox(shipyard, 0.042, 0.46, 0.042, mats.woodDark, postX, deckY + 0.23, postZ, {
    outline: true,
  });
  makeBox(shipyard, 0.068, 0.082, 0.068, mats.ochre, postX, deckY + 0.495, postZ, {
    outline: false,
  });
  makeBox(shipyard, 0.084, 0.024, 0.084, mats.stoneDark, postX, deckY + 0.545, postZ, {
    outline: false,
  });

  return shipyard;
}
