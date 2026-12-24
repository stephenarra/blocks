/**
 * Shared scene-wide village material kit.
 *
 * Allocates the procedural paper textures and canonical pen-and-wash materials
 * once per scene so every hero building, prop, and critter shares the same GPU
 * resources. Colors, surface styles, and hatch strengths match the verified v3
 * Shared palette also feeds the half-timber house builder in `halfTimberHouse.ts`.
 */

import * as THREE from "three";

import { PAINTED_PALETTE, mixPaintedHex } from "./palette";
import { createWashMaterial } from "./paint";
import type { WashMaterialOptions } from "./paint";
import { createInkStrokeMaterial } from "./sketchGeometry";
import { createVillageTextures } from "./textures";
import type { VillageTextureSet } from "./textures";
import type { LivingPaintEffects } from "./visualContract";

export type VillageTextures = VillageTextureSet;

const INK_COLOR = 0x3a2d24;
const INK_OPACITY = 0.58;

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
  shutter: THREE.Material;
  windowBacking: THREE.Material;
  windowGlass: THREE.MeshStandardMaterial;
  smoke: THREE.MeshBasicMaterial;
  inkLine: THREE.ShaderMaterial;
  setDusk(duskFactor: number): void;
  /** Applies resolved Living Paint factors to kit windows/ink in place. */
  setLivingPaint(effects: LivingPaintEffects): void;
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

  // --- Shared painted palette (Look C) -------------------------------------
  const { plaster: plasterTone, timber: timberTone, thatch: thatchTone } =
    PAINTED_PALETTE;
  const stone = makeWash(PAINTED_PALETTE.stone.lit, {
    map: textures.stone,
    surfaceStyle: "stone",
    hatchStrength: 0.26,
    shadeColor: PAINTED_PALETTE.stone.shade,
  });
  const quoin = makeWash(
    mixPaintedHex(PAINTED_PALETTE.stone.lit, "#ffffff", 0.2),
    {
      map: textures.stone,
      surfaceStyle: "stone",
      hatchStrength: 0.22,
      shadeColor: PAINTED_PALETTE.stone.shade,
    }
  );
  const plaster = makeWash(plasterTone.lit, {
    map: textures.plaster,
    surfaceStyle: "plaster",
    hatchStrength: 0.2,
    shadeColor: plasterTone.shade,
  });
  const oak = makeWash(timberTone.lit, {
    map: textures.timber,
    surfaceStyle: "timber",
    hatchStrength: 0.26,
    shadeColor: timberTone.shade,
  });
  const darkTimber = makeWash(
    mixPaintedHex(timberTone.lit, timberTone.shade, 0.34),
    {
      map: textures.timber,
      surfaceStyle: "timber",
      hatchStrength: 0.24,
      shadeColor: timberTone.shade,
    }
  );
  const doorWood = makeWash(
    mixPaintedHex(timberTone.lit, timberTone.shade, 0.14),
    {
      map: textures.timber,
      surfaceStyle: "timber",
      hatchStrength: 0.24,
      shadeColor: timberTone.shade,
    }
  );
  const terracottaRoof = makeWash(PAINTED_PALETTE.tile.lit, {
    map: textures.shingle,
    surfaceStyle: "tile",
    hatchStrength: 0.22,
    shadeColor: PAINTED_PALETTE.tile.shade,
  });
  const slateRoof = makeWash(PAINTED_PALETTE.slate.lit, {
    map: textures.shingle,
    surfaceStyle: "tile",
    hatchStrength: 0.22,
    shadeColor: PAINTED_PALETTE.slate.shade,
  });
  const thatchRoof = makeWash(thatchTone.lit, {
    map: textures.thatch,
    surfaceStyle: "thatch",
    hatchStrength: 0.26,
    shadeColor: thatchTone.shade,
  });
  const ridge = makeWash(PAINTED_PALETTE.tile.shade, {
    surfaceStyle: "default",
    hatchStrength: 0.22,
  });
  const iron = makeWash("#3d342e", {
    surfaceStyle: "default",
    hatchStrength: 0.16,
    roughness: 0.72,
  });
  const grass = makeWash(PAINTED_PALETTE.meadow.lit, {
    map: textures.meadow,
    surfaceStyle: "meadow",
    hatchStrength: 0.1,
    wetEdgeStrength: 0.3,
    shadeColor: PAINTED_PALETTE.meadow.shade,
    pencilMask: 0,
  });
  const apron = makeWash(
    mixPaintedHex(PAINTED_PALETTE.stone.lit, PAINTED_PALETTE.bank.shade, 0.3),
    {
      map: textures.stone,
      surfaceStyle: "stone",
      hatchStrength: 0.22,
      shadeColor: PAINTED_PALETTE.stone.shade,
    }
  );
  const sage = makeWash(PAINTED_PALETTE.foliage.shade, {
    surfaceStyle: "default",
    hatchStrength: 0.18,
  });
  const shutter = makeWash(PAINTED_PALETTE.shutter.lit, {
    map: textures.timber,
    surfaceStyle: "shutter",
    hatchStrength: 0.22,
    shadeColor: PAINTED_PALETTE.shutter.shade,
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
    opacity: 0.28,
    depthWrite: false,
  });

  const inkLine = createInkStrokeMaterial({
    color: INK_COLOR,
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
    shutter,
    windowBacking,
    windowGlass,
    smoke,
    inkLine,
  ];

  let disposed = false;
  let lastDusk = 0;
  let windowWarmthScale = 1;

  const refreshWindowEmissive = (): void => {
    const eased = smoothstep(0, 1, lastDusk);
    windowGlass.emissiveIntensity =
      (GLASS_DAY_EMISSIVE +
        (GLASS_DUSK_EMISSIVE - GLASS_DAY_EMISSIVE) * eased) *
      windowWarmthScale;
  };

  const setDusk = (duskFactor: number): void => {
    const dusk = Number.isFinite(duskFactor) ? clamp01(duskFactor) : 0;
    lastDusk = dusk;
    refreshWindowEmissive();
  };

  const setLivingPaint = (effects: LivingPaintEffects): void => {
    const warmth = Number.isFinite(effects.windowWarmthScale)
      ? effects.windowWarmthScale
      : 1;
    windowWarmthScale = Math.min(1.4, Math.max(0.6, warmth));
    inkLine.opacity = INK_OPACITY * (Number.isFinite(effects.inkOpacityScale)
      ? Math.min(1.8, Math.max(0.6, effects.inkOpacityScale))
      : 1);
    refreshWindowEmissive();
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
    shutter,
    windowBacking,
    windowGlass,
    smoke,
    inkLine,
    setDusk,
    setLivingPaint,
    dispose,
  };
}
