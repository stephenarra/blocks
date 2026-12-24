/**
 * Bakery trade reads that must show at village zoom (chimney + striped awning).
 */

import * as THREE from "three";

import type { SketchPartOptions } from "./proceduralCompose";

type BakerySilhouetteTools = {
  makeBox: (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options?: SketchPartOptions
  ) => THREE.Mesh;
  addChimneyCrown: (
    parent: THREE.Object3D,
    y: number,
    size: number,
    crownMaterial?: THREE.Material,
    capMaterial?: THREE.Material
  ) => void;
};

export interface BakerySilhouetteMaterials {
  terracotta: THREE.Material;
  stone: THREE.Material;
  stoneDark: THREE.Material;
  cream: THREE.Material;
  ochre: THREE.Material;
}

/** Oven chimney and front awning — always on for complete/burning reads. */
export function appendBakeryTradeSilhouette(
  parent: THREE.Group,
  tools: BakerySilhouetteTools,
  mats: BakerySilhouetteMaterials,
  showRoof: boolean,
  options?: { detailedChimney?: boolean }
): void {
  if (!showRoof) return;

  const bakeryChimney = new THREE.Group();
  bakeryChimney.name = "bakery-oven-chimney";
  bakeryChimney.position.set(0.22, 0.64, -0.12);
  bakeryChimney.rotation.set(-0.02, 0, 0.045);
  parent.add(bakeryChimney);
  makeChimneyStack(bakeryChimney, tools, mats, Boolean(options?.detailedChimney));

  const awning = new THREE.Group();
  awning.name = "bakery-trade-awning";
  parent.add(awning);
  const stripeCount = 5;
  const stripeWidth = 0.36 / stripeCount;
  for (let i = 0; i < stripeCount; i += 1) {
    const sx = (i + 0.5) * stripeWidth - 0.18;
    tools.makeBox(
      awning,
      stripeWidth * 0.96,
      0.028,
      0.2,
      i % 2 === 0 ? mats.ochre : mats.cream,
      sx + (i % 2 === 0 ? 0.006 : -0.006),
      0.52 - i * 0.003,
      0.38,
      {
        rotation: [0.44 + (i % 2 === 0 ? 0.04 : -0.035), 0, 0],
        outline: false,
      }
    );
  }

  tools.makeBox(parent, 0.22, 0.14, 0.08, mats.terracotta, 0.08, 0.22, 0.34, {
    outline: true,
    batter: 0.12,
    belly: 0.04,
  });
}

function makeChimneyStack(
  parent: THREE.Group,
  tools: BakerySilhouetteTools,
  mats: BakerySilhouetteMaterials,
  detailed: boolean
): void {
  tools.makeBox(parent, 0.15, 0.58, 0.15, mats.terracotta, 0, 0.29, 0, {
    outline: true,
    batter: 0.08,
    belly: 0.035,
  });
  if (detailed) {
    tools.makeBox(parent, 0.165, 0.028, 0.165, mats.stone, 0, 0.14, 0, {
      outline: false,
      batter: 0.04,
      belly: 0.015,
    });
    tools.makeBox(parent, 0.165, 0.028, 0.165, mats.stone, 0, 0.36, 0, {
      outline: false,
      batter: 0.04,
      belly: 0.015,
    });
  }
  tools.addChimneyCrown(parent, 0.52, 1.18, mats.stoneDark, mats.stone);
}