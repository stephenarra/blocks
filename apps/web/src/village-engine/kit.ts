/**
 * Shared scene-wide village material kit.
 *
 * Allocates the procedural paper textures and canonical pen-and-wash materials
 * once per scene so every hero building, prop, and critter shares the same GPU
 * resources. Colors, surface styles, and hatch strengths match the verified v3
 * Hero Cottage palette in `heroCottage.ts`.
 */

import * as THREE from "three";

import { createWashMaterial } from "./paint";
import type { WashMaterialOptions } from "./paint";
import { createVillageTextures } from "./textures";
import type { VillageTextureSet } from "./textures";

export type VillageTextures = VillageTextureSet;

const INK_COLOR = 0x2a1f18;
const INK_OPACITY = 0.72;

const GLASS_DAY_EMISSIVE = 0.18;
const GLASS_DUSK_EMISSIVE = 1.1;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export interface VillageMaterialKit {
  textures: VillageTextures;
  stone: THREE.Material;
  quoin: THREE.Material;
  plaster: THREE.Material;
  oak: THREE.Material;
  darkTimber: THREE.Material;
  doorWood: THREE.Material;
  terracottaRoof: THREE.Material;
  slateRoof: THREE.Material;
  thatchRoof: THREE.Material;
  ridge: THREE.Material;
  iron: THREE.Material;
  grass: THREE.Material;
  apron: THREE.Material;
  sage: THREE.Material;
  windowBacking: THREE.Material;
  windowGlass: THREE.MeshStandardMaterial;
  smoke: THREE.MeshBasicMaterial;
  inkLine: THREE.LineBasicMaterial;
  setDusk(duskFactor: number): void;
  dispose(): void;
}

export function createVillageMaterialKit(): VillageMaterialKit {
  const textures = createVillageTextures();

  const makeWash = (
    color: THREE.ColorRepresentation,
    opts: WashMaterialOptions = {}
  ): THREE.MeshStandardMaterial =>
    createWashMaterial(color, undefined, {
      roughness: 0.92,
      metalness: 0.02,
      ...opts,
    });

  // --- Canonical v3 Hero Cottage palette -----------------------------------
  const stone = makeWash("#e6decb", {
    map: textures.stone,
    surfaceStyle: "stone",
    hatchStrength: 0.26,
  });
  const quoin = makeWash("#efe7d5", {
    map: textures.stone,
    surfaceStyle: "stone",
    hatchStrength: 0.22,
  });
  const plaster = makeWash("#fbf4e4", {
    map: textures.plaster,
    surfaceStyle: "plaster",
    hatchStrength: 0.2,
  });
  const oak = makeWash("#d4ad82", {
    map: textures.timber,
    surfaceStyle: "timber",
    hatchStrength: 0.26,
  });
  const darkTimber = makeWash("#b58c64", {
    map: textures.timber,
    surfaceStyle: "timber",
    hatchStrength: 0.24,
  });
  const doorWood = makeWash("#c29368", {
    map: textures.timber,
    surfaceStyle: "timber",
    hatchStrength: 0.24,
  });
  const terracottaRoof = makeWash("#de825e", {
    map: textures.shingle,
    surfaceStyle: "default",
    hatchStrength: 0.22,
  });
  const slateRoof = makeWash("#9aa9b3", {
    map: textures.shingle,
    surfaceStyle: "default",
    hatchStrength: 0.22,
  });
  const thatchRoof = makeWash("#f0d79f", {
    map: textures.thatch,
    surfaceStyle: "thatch",
    hatchStrength: 0.26,
  });
  const ridge = makeWash("#c96a48", {
    surfaceStyle: "default",
    hatchStrength: 0.22,
  });
  const iron = makeWash("#3d342e", {
    surfaceStyle: "default",
    hatchStrength: 0.16,
    roughness: 0.72,
  });
  const grass = makeWash("#a9bf78", {
    surfaceStyle: "default",
    hatchStrength: 0.16,
  });
  const apron = makeWash("#c8bea8", {
    map: textures.stone,
    surfaceStyle: "stone",
    hatchStrength: 0.22,
  });
  const sage = makeWash("#8fa56b", {
    surfaceStyle: "default",
    hatchStrength: 0.18,
  });
  const windowBacking = makeWash("#3a2c23", {
    surfaceStyle: "default",
    hatchStrength: 0.14,
  });

  const windowGlass = new THREE.MeshStandardMaterial({
    color: "#e8c67c",
    emissive: "#ffbe5c",
    emissiveIntensity: GLASS_DAY_EMISSIVE,
    roughness: 0.42,
    metalness: 0.04,
  });

  const smoke = new THREE.MeshBasicMaterial({
    color: "#f4ecdc",
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });

  const inkLine = new THREE.LineBasicMaterial({
    color: INK_COLOR,
    transparent: true,
    opacity: INK_OPACITY,
  });

  const materials: THREE.Material[] = [
    stone,
    quoin,
    plaster,
    oak,
    darkTimber,
    doorWood,
    terracottaRoof,
    slateRoof,
    thatchRoof,
    ridge,
    iron,
    grass,
    apron,
    sage,
    windowBacking,
    windowGlass,
    smoke,
    inkLine,
  ];

  let disposed = false;

  const setDusk = (duskFactor: number): void => {
    const dusk = Number.isFinite(duskFactor) ? clamp01(duskFactor) : 0;
    const eased = smoothstep(0, 1, dusk);
    windowGlass.emissiveIntensity =
      GLASS_DAY_EMISSIVE + (GLASS_DUSK_EMISSIVE - GLASS_DAY_EMISSIVE) * eased;
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const material of materials) material.dispose();
    textures.dispose();
  };

  return {
    textures,
    stone,
    quoin,
    plaster,
    oak,
    darkTimber,
    doorWood,
    terracottaRoof,
    slateRoof,
    thatchRoof,
    ridge,
    iron,
    grass,
    apron,
    sage,
    windowBacking,
    windowGlass,
    smoke,
    inkLine,
    setDusk,
    dispose,
  };
}
