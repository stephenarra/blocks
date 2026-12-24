/**
 * Baked procedural weathering and character details (static, batched with base).
 */

import * as THREE from "three";

import type { BuildingCharm } from "./proceduralCharm";
import type { ProceduralVillageMaterials } from "./proceduralCivicCompose";
import type { SketchPartOptions } from "./proceduralCompose";
import { charmSketchOptions } from "./proceduralCharm";
import { mulberry32 } from "../../rng";
import type { StateBounds } from "../../stateParts";

type CharmDressingTools = {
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
  makePlank: (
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
};

export function appendProceduralCharmDressing(
  parent: THREE.Group,
  tools: CharmDressingTools,
  mats: ProceduralVillageMaterials,
  charm: BuildingCharm,
  bounds: StateBounds
): void {
  if (charm.detailDensity < 0.2 && charm.ambientAge < 0.16) return;

  const root = new THREE.Group();
  root.name = "procedural-charm";
  parent.add(root);
  const rng = mulberry32(charm.seed ^ 0xa24b_a9ce);
  const { makeBox, makePlank } = tools;
  const halfW = bounds.width / 2;
  const halfD = bounds.depth / 2;

  const chipCount = Math.round(
    charm.detailDensity * (3 + charm.ambientAge * 5)
  );
  for (let i = 0; i < chipCount; i += 1) {
    const angle = rng() * Math.PI * 2;
    const radial = 0.78 + rng() * 0.22;
    const x = Math.cos(angle) * halfW * radial;
    const z = Math.sin(angle) * halfD * radial;
    const y = 0.08 + rng() * bounds.groundHeight * 0.85;
    const w = 0.04 + rng() * 0.07;
    const h = 0.025 + rng() * 0.04;
    makeBox(
      root,
      w,
      h,
      w * (0.7 + rng() * 0.5),
      rng() > 0.55 ? mats.stoneDark : mats.woodDark,
      x,
      y,
      z,
      charmSketchOptions(charm, {
        batter: 0.04,
        belly: 0.02,
        outline: false,
        rotation: [rng() * 0.08, rng() * 0.5, rng() * 0.12] as const,
        seed: charm.seed + i * 17,
      })
    );
  }

  if (charm.ambientOvergrowth > 0.08) {
    const tufts = Math.round(charm.ambientOvergrowth * 4 + charm.detailDensity * 2);
    for (let i = 0; i < tufts; i += 1) {
      const angle = (i / Math.max(1, tufts)) * Math.PI * 2 + rng() * 0.5;
      makeBox(
        root,
        0.05 + rng() * 0.04,
        0.035 + rng() * 0.03,
        0.05 + rng() * 0.03,
        mats.woodLight,
        Math.cos(angle) * (halfW + 0.04),
        0.04 + rng() * 0.06,
        Math.sin(angle) * (halfD + 0.04),
        {
          outline: false,
          castShadow: false,
          seed: charm.seed + 200 + i,
        }
      );
    }
  }

  if (charm.ambientAge > 0.2) {
    for (let i = 0; i < 2; i += 1) {
      makePlank(
        root,
        0.12 + rng() * 0.08,
        0.018,
        0.04,
        mats.woodDark,
        (rng() - 0.5) * bounds.width * 0.7,
        0.14 + rng() * bounds.groundHeight * 0.5,
        halfD * (0.85 + rng() * 0.1),
        charmSketchOptions(charm, {
          rotation: [0, (rng() - 0.5) * 0.2, (rng() - 0.5) * 0.25] as const,
          outline: true,
          seed: charm.seed + 90 + i,
        })
      );
    }
  }
}