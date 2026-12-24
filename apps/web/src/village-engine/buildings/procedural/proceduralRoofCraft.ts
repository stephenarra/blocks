/** Trade / shed roof primitives (gable harbor trim lives in {@link mountGableRoof}). */

import * as THREE from "three";

export type ShedRoofTools = {
  makePlank: (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options?: {
      outline?: boolean;
      rotation?: readonly [number, number, number];
      seed?: number;
      batter?: number;
      belly?: number;
    }
  ) => THREE.Mesh;
};

/**
 * Mono-pitch shed roof — reads at village zoom unlike symmetric gables.
 * `eaveHighZ` / `eaveLowZ` are building-local Z where the eave is taller / lower.
 */
export function appendTradeShedRoof(
  parent: THREE.Object3D,
  tools: ShedRoofTools,
  material: THREE.Material,
  width: number,
  depth: number,
  eaveHighY: number,
  eaveLowY: number,
  eaveHighZ: number,
  eaveLowZ: number,
  seed = 1
): void {
  const root = new THREE.Group();
  root.name = "trade-shed-roof";
  parent.add(root);
  const pitch = Math.atan2(eaveLowY - eaveHighY, eaveLowZ - eaveHighZ);
  const strips = 6;
  const stripDepth = depth / strips;
  for (let i = 0; i < strips; i += 1) {
    const t0 = i / strips;
    const t1 = (i + 1) / strips;
    const z0 = eaveHighZ + (eaveLowZ - eaveHighZ) * t0;
    const z1 = eaveHighZ + (eaveLowZ - eaveHighZ) * t1;
    const zMid = (z0 + z1) / 2;
    const yMid = eaveHighY + (eaveLowY - eaveHighY) * ((t0 + t1) / 2);
    tools.makePlank(
      root,
      width,
      0.055,
      stripDepth + 0.015,
      material,
      0,
      yMid + 0.02,
      zMid,
      {
        outline: true,
        rotation: [pitch, 0, (i % 2 === 0 ? 0.006 : -0.005)],
        seed: seed + i * 13,
      }
    );
  }
}