/**
 * Fresh 3-tier Smokehouse geometry for the live village builder and Hero
 * Studio previews.
 *
 * Palette: weathered dark timber + slate roof + stone plinth/chimney + warm
 * ember/lantern accents.
 * - Tier 1 (Drying Rack): stone pad, timber A-frame legs, crossbar, hanging
 *   fish shapes, low stone brazier with ember & smoke puff.
 * - Tier 2 (Smoke Shed): tall narrow dark timber smoking house on stone
 *   plinth, pitched slate roof with ridge cap, front banded timber door, side
 *   firewood stack, warm hanging lantern.
 * - Tier 3 (Smokehouse Tower): additive layer with a louvered dark timber
 *   cupola vent cap, side hanging rack with fish, and a small stone chimney.
 */

import * as THREE from "three";

import type {
  ProceduralCivicTools,
  ProceduralVillageMaterials,
} from "./proceduralCivicCompose";
import type { ProceduralSketchTools } from "./proceduralCompose";

export interface SmokehouseTierTools {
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
  addChimneyCrown: ProceduralSketchTools["addChimneyCrown"];
  unitSphere: THREE.BufferGeometry;
}

function addHangingFish(
  parent: THREE.Object3D,
  tools: Pick<SmokehouseTierTools, "makeBox" | "addMesh" | "unitSphere">,
  mats: Pick<ProceduralVillageMaterials, "woodLight" | "slate">,
  x: number,
  barY: number,
  z: number,
  dropLen: number,
  yaw: number
): void {
  const { makeBox, addMesh, unitSphere } = tools;
  // Hanging twine.
  makeBox(parent, 0.012, dropLen, 0.012, mats.woodLight, x, barY - dropLen / 2, z, {
    outline: false,
  });
  const bodyY = barY - dropLen - 0.05;
  // Fish body.
  addMesh(parent, unitSphere, mats.slate, {
    position: [x, bodyY, z],
    scale: [0.026, 0.064, 0.017],
    rotation: [0, yaw, 0],
    outline: false,
  });
  // Tail fin.
  makeBox(parent, 0.03, 0.026, 0.01, mats.slate, x, bodyY - 0.062, z, {
    outline: false,
    rotation: [0, yaw, 0.78],
  });
}

/**
 * Tier 1 — Drying Rack:
 * Open stone pad, timber A-frame legs, horizontal crossbar, hanging fish
 * shapes, and a low stone brazier with ember glow and smoke puff.
 */
export function appendSmokehouseRack(
  parent: THREE.Group,
  tools: Pick<SmokehouseTierTools, "makeBox" | "addMesh" | "unitSphere">,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "wood"
    | "woodLight"
    | "woodDark"
    | "slate"
    | "ochre"
    | "smoke"
  >,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox, addMesh, unitSphere } = tools;
  const rack = new THREE.Group();
  rack.name = "smokehouse-rack";
  if (charm) {
    rack.rotation.y = charm.yawSkew;
    rack.position.y = charm.plinthSink;
  }
  parent.add(rack);

  // Low weathered stone work pad.
  makeBox(rack, 0.76, 0.055, 0.62, mats.stone, 0, 0.0275, 0, {
    outline: true,
    batter: 0.05,
    belly: 0.014,
  });
  // Corner stone chocks.
  for (const sx of [-0.32, 0.32]) {
    makeBox(rack, 0.08, 0.03, 0.08, mats.stoneDark, sx, 0.045, -0.06, {
      outline: false,
    });
  }

  // Timber A-frame rack legs (left and right pairs).
  for (const sx of [-0.29, 0.29]) {
    makeBox(rack, 0.046, 0.58, 0.046, mats.woodDark, sx, 0.31, -0.17, {
      outline: true,
      rotation: [0.22, 0, 0],
    });
    makeBox(rack, 0.046, 0.58, 0.046, mats.woodDark, sx, 0.31, 0.05, {
      outline: true,
      rotation: [-0.22, 0, 0],
    });
    // Cross tie halfway up each A-frame.
    makeBox(rack, 0.034, 0.034, 0.17, mats.wood, sx, 0.28, -0.06, {
      outline: false,
    });
  }

  // Horizontal drying crossbar.
  makeBox(rack, 0.74, 0.042, 0.042, mats.woodLight, 0, 0.57, -0.06, {
    outline: true,
  });

  // Hanging fish suspended from the crossbar.
  const fishXs = [-0.2, -0.07, 0.07, 0.2];
  for (let i = 0; i < fishXs.length; i += 1) {
    const fx = fishXs[i]!;
    const dropLen = i % 2 === 0 ? 0.1 : 0.13;
    const yaw = i % 2 === 0 ? 0.18 : -0.18;
    addHangingFish(rack, tools, mats, fx, 0.55, -0.06, dropLen, yaw);
  }

  // Low stone brazier tucked under the rack edge.
  makeBox(rack, 0.25, 0.1, 0.22, mats.stoneDark, 0.02, 0.095, 0.17, {
    outline: true,
    batter: 0.06,
    belly: 0.02,
  });
  makeBox(rack, 0.19, 0.028, 0.16, mats.stone, 0.02, 0.15, 0.17, {
    outline: false,
  });
  // Ember bed + glowing coal accent.
  makeBox(rack, 0.12, 0.022, 0.1, mats.ochre, 0.02, 0.168, 0.17, {
    outline: false,
  });
  // Smoke puff drifting upward from the brazier.
  addMesh(rack, unitSphere, mats.smoke, {
    position: [0.02, 0.22, 0.17],
    scale: [0.058, 0.036, 0.058],
    outline: false,
  });

  return rack;
}

/**
 * Tier 2 — Smoke Shed:
 * Tall narrow dark timber smoking house on a stone plinth, pitched slate roof
 * with ridge cap (gated by showRoof), front banded timber door, side firewood
 * stack, and a warm hanging lantern.
 */
export function appendSmokehouseShed(
  parent: THREE.Group,
  tools: Pick<SmokehouseTierTools, "makeBox">,
  mats: Pick<
    ProceduralVillageMaterials,
    "stone" | "stoneDark" | "wood" | "woodLight" | "woodDark" | "slate" | "ochre"
  >,
  showRoof: boolean,
  charm?: { readonly yawSkew: number; readonly plinthSink: number }
): THREE.Group {
  const { makeBox } = tools;
  const shed = new THREE.Group();
  shed.name = "smokehouse-tier2-shed";
  if (charm) {
    shed.rotation.y = charm.yawSkew;
    shed.position.y = charm.plinthSink;
  }
  parent.add(shed);

  // Heavy weathered stone plinth.
  makeBox(shed, 0.68, 0.12, 0.62, mats.stone, -0.02, 0.06, -0.02, {
    outline: true,
    batter: 0.05,
    belly: 0.02,
  });
  makeBox(shed, 0.72, 0.03, 0.66, mats.stoneDark, -0.02, 0.12, -0.02, {
    outline: false,
  });

  // Tall narrow dark timber smoking house body.
  makeBox(shed, 0.56, 0.84, 0.52, mats.woodDark, -0.02, 0.55, -0.02, {
    outline: true,
    batter: 0.035,
    belly: 0.016,
  });

  // Vertical corner timber posts for crisp silhouette.
  for (const sx of [-0.29, 0.25]) {
    for (const sz of [-0.27, 0.23]) {
      makeBox(shed, 0.055, 0.86, 0.055, mats.wood, sx, 0.55, sz, {
        outline: false,
      });
    }
  }

  // Horizontal timber tie beams wrapping the shed walls.
  makeBox(shed, 0.6, 0.04, 0.56, mats.wood, -0.02, 0.54, -0.02, {
    outline: false,
  });
  makeBox(shed, 0.61, 0.045, 0.57, mats.wood, -0.02, 0.96, -0.02, {
    outline: false,
  });

  // Front banded timber door (recessed slightly proud on +Z face).
  makeBox(shed, 0.26, 0.44, 0.045, mats.wood, -0.02, 0.35, 0.255, {
    outline: true,
  });
  // Door frame posts & lintel.
  makeBox(shed, 0.035, 0.47, 0.055, mats.woodDark, -0.155, 0.36, 0.26, {
    outline: false,
  });
  makeBox(shed, 0.035, 0.47, 0.055, mats.woodDark, 0.115, 0.36, 0.26, {
    outline: false,
  });
  makeBox(shed, 0.31, 0.04, 0.06, mats.woodDark, -0.02, 0.59, 0.26, {
    outline: false,
  });
  // Horizontal iron/dark-timber strap bands across the door.
  for (const by of [0.24, 0.46]) {
    makeBox(shed, 0.24, 0.026, 0.022, mats.stoneDark, -0.02, by, 0.28, {
      outline: false,
    });
  }
  // Small door latch.
  makeBox(shed, 0.028, 0.032, 0.024, mats.stoneDark, 0.065, 0.34, 0.285, {
    outline: false,
  });

  // Front stone entry step.
  makeBox(shed, 0.34, 0.06, 0.14, mats.stone, -0.02, 0.03, 0.32, {
    outline: true,
    batter: 0.04,
  });

  // Small shuttered smoke-vent window on the left flank.
  makeBox(shed, 0.04, 0.16, 0.16, mats.stoneDark, -0.305, 0.68, -0.02, {
    outline: false,
  });
  makeBox(shed, 0.025, 0.022, 0.18, mats.woodLight, -0.32, 0.72, -0.02, {
    outline: false,
  });
  makeBox(shed, 0.025, 0.022, 0.18, mats.woodLight, -0.32, 0.64, -0.02, {
    outline: false,
  });

  // Warm hanging lantern beside the front door.
  makeBox(shed, 0.02, 0.08, 0.02, mats.stoneDark, 0.19, 0.62, 0.275, {
    outline: false,
  });
  makeBox(shed, 0.06, 0.075, 0.06, mats.ochre, 0.19, 0.545, 0.275, {
    outline: false,
  });
  makeBox(shed, 0.076, 0.022, 0.076, mats.stoneDark, 0.19, 0.59, 0.275, {
    outline: false,
  });

  // Side firewood stack tucked against the right flank.
  const stackX = 0.35;
  makeBox(shed, 0.14, 0.035, 0.38, mats.stoneDark, stackX, 0.02, -0.02, {
    outline: false,
  });
  for (let row = 0; row < 3; row += 1) {
    const ly = 0.065 + row * 0.058;
    const count = row === 2 ? 3 : 4;
    for (let i = 0; i < count; i += 1) {
      const lz = -0.14 + i * 0.088 + (row === 2 ? 0.044 : 0);
      const mat = (row + i) % 2 === 0 ? mats.woodLight : mats.wood;
      makeBox(shed, 0.13, 0.048, 0.068, mat, stackX, ly, lz, {
        outline: row < 2,
        rotation: [0, (i % 2 === 0 ? 1 : -1) * 0.04, 0],
      });
    }
  }

  // Pitched slate roof with ridge cap.
  if (showRoof) {
    // Left and right gable roof slopes.
    makeBox(shed, 0.42, 0.055, 0.68, mats.slate, -0.18, 1.07, -0.02, {
      outline: true,
      rotation: [0, 0, 0.52],
    });
    makeBox(shed, 0.42, 0.055, 0.68, mats.slate, 0.14, 1.07, -0.02, {
      outline: true,
      rotation: [0, 0, -0.52],
    });
    // Timber ridge cap beam.
    makeBox(shed, 0.075, 0.065, 0.72, mats.woodDark, -0.02, 1.18, -0.02, {
      outline: true,
    });
  }

  return shed;
}

/**
 * Tier 3 — Smokehouse Tower:
 * Additive upgrade layer with a louvered dark timber cupola vent cap (gated by
 * showRoof), a side hanging rack with hanging fish, and a small stone chimney
 * using addChimneyCrown.
 */
export function appendSmokehouseTower(
  parent: THREE.Group,
  tools: Pick<
    SmokehouseTierTools,
    "makeBox" | "addMesh" | "addChimneyCrown" | "unitSphere"
  >,
  mats: Pick<
    ProceduralVillageMaterials,
    | "stone"
    | "stoneDark"
    | "wood"
    | "woodLight"
    | "woodDark"
    | "slate"
    | "roofTerracotta"
  >,
  showRoof: boolean
): THREE.Group {
  const { makeBox, addChimneyCrown } = tools;
  const tower = new THREE.Group();
  tower.name = "smokehouse-tower";
  parent.add(tower);

  // Upper louvered dark timber cupola body.
  makeBox(tower, 0.42, 0.34, 0.42, mats.woodDark, 0, 1.12, -0.04, {
    outline: true,
    batter: 0.04,
    belly: 0.015,
  });

  // Corner timber posts framing the cupola.
  for (const sx of [-0.2, 0.2]) {
    for (const sz of [-0.24, 0.16]) {
      makeBox(tower, 0.045, 0.38, 0.045, mats.wood, sx, 1.13, sz, {
        outline: false,
      });
    }
  }

  // Louvered slats on front and back faces.
  for (const ly of [1.04, 1.12, 1.2]) {
    makeBox(tower, 0.3, 0.024, 0.03, mats.woodLight, 0, ly, 0.175, {
      outline: false,
      rotation: [0.35, 0, 0],
    });
    makeBox(tower, 0.3, 0.024, 0.03, mats.woodLight, 0, ly, -0.255, {
      outline: false,
      rotation: [-0.35, 0, 0],
    });
  }

  if (showRoof) {
    // Gabled slate vent cap over the cupola.
    makeBox(tower, 0.54, 0.045, 0.3, mats.slate, 0, 1.35, -0.15, {
      outline: true,
      rotation: [-0.46, 0, 0],
    });
    makeBox(tower, 0.54, 0.045, 0.3, mats.slate, 0, 1.35, 0.07, {
      outline: true,
      rotation: [0.46, 0, 0],
    });
    makeBox(tower, 0.56, 0.04, 0.055, mats.woodDark, 0, 1.42, -0.04, {
      outline: false,
    });

    // Small stone chimney with crown beside the cupola.
    const stack = new THREE.Group();
    stack.name = "smokehouse-tower-chimney";
    stack.position.set(-0.24, 1.06, -0.14);
    stack.rotation.set(-0.02, 0, -0.04);
    tower.add(stack);
    makeBox(stack, 0.12, 0.32, 0.12, mats.stone, 0, 0.16, 0, {
      outline: true,
      batter: 0.06,
      belly: 0.025,
    });
    makeBox(stack, 0.135, 0.025, 0.135, mats.stoneDark, 0, 0.08, 0, {
      outline: false,
    });
    addChimneyCrown(stack, 0.32, 1.25, mats.stoneDark, mats.roofTerracotta);
  }

  // Side hanging rack extending from the right flank.
  makeBox(tower, 0.04, 0.42, 0.04, mats.woodDark, 0.36, 0.38, -0.02, {
    outline: true,
  });
  makeBox(tower, 0.04, 0.42, 0.04, mats.woodDark, 0.36, 0.38, 0.22, {
    outline: true,
  });
  makeBox(tower, 0.04, 0.04, 0.3, mats.woodLight, 0.36, 0.57, 0.1, {
    outline: true,
  });
  for (const fz of [0.04, 0.16]) {
    addHangingFish(tower, tools, mats, 0.36, 0.55, fz, 0.09, Math.PI / 2);
  }

  return tower;
}
