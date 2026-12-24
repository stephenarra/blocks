/**
 * Shared sketch-tool and layout contracts for recipe-driven building
 * composition. The cottage/inn itself lives in `halfTimberHouse.ts`; civic
 * recipes use `proceduralCivicCompose.ts` with these tool signatures.
 */

import type * as THREE from "three";

import type { GableRoofCraftOptions } from "../../gableRoofAssembly";

export type SketchPartOptions = {
  outline?: boolean;
  batter?: number;
  belly?: number;
  rotation?: readonly [number, number, number];
  seed?: number;
  edgeThreshold?: number;
  amplitude?: number;
  lockBottom?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
};

export interface ProceduralSketchTools {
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
  makeGableRoof: (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    craft?: GableRoofCraftOptions
  ) => THREE.Group;
  addChimneyCrown: (
    parent: THREE.Object3D,
    y: number,
    size: number,
    crownMaterial?: THREE.Material,
    capMaterial?: THREE.Material
  ) => void;
}

/** Layout metrics shared by recipe socket dispatch and civic composer bounds. */
export interface HarborCottageLayout {
  bodyWidth: number;
  bodyDepth: number;
  frontZ: number;
  eaveY: number;
  roofWidth: number;
  roofHeight: number;
  roofDepth: number;
  chimneyX: number;
}
