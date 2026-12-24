/**
 * Hero Woodland Critter — Impressionist watercolor diorama miniatures.
 *
 * Slender, graceful Beatrix Potter porcelain-figurine proportions (~0.64 units
 * tall with rabbit ears, facing +Z, resting at y = 0). Built from high
 * resolution smooth organic lathes, ellipsoids and tori (24–32 radial
 * segments) with a shared wet-on-wet watercolor wash CanvasTexture on
 * cold-press cotton paper, taller narrow A-line coats with soft linen folds,
 * and selective sepia ink edges on structural hems and props.
 *
 * Zero cartoon facial features: only whisper-quiet dark-sepia pinpoint eyes
 * (radius ~0.006, #3a2d24, matte) and a subtle tinted nose tip.
 *
 * World scale & rig:
 *   root -> ground shadow disc (y = 0.003)
 *        -> hips (y = 0.165)
 *            torso (tall narrow A-line coat, apron, shawl, waist ribbon)
 *              tail
 *              headPivot (y = 0.20, z = +0.012 rabbit) -> head -> ears
 *              leftShoulderPivot -> leftArm -> leftHandAnchor
 *              rightShoulderPivot -> rightArm -> rightHandAnchor
 *              carryAnchor
 *            leftHipPivot -> leftLeg (+ boot)
 *            rightHipPivot -> rightLeg (+ boot)
 */

import * as THREE from "three";

import { loadGlbCritter, type LoadedGlbCritter } from "./glbCritter";
import { createWashMaterial, washUniforms } from "../paint";
import type { WashMaterialOptions } from "../paint";
import {
  createInkEdges,
  createInkStrokeMaterial,
  wobbleGeometry,
} from "../sketchGeometry";

import {
  createCritterGesturePose,
  createCritterWorkshopControls,
  createCritterWorkshopFrame,
  evaluateCritterGesture,
  evaluateGaze,
  evaluateLocomotionWorkshop,
  evaluatePropLift,
  normalizeCritterWorkshopControls,
  type CritterGesture,
  type CritterWorkshopControls,
} from "./critterWorkshop";

import type {
  CritterAccessoryKind,
  CritterAnimState,
  CritterPropKind,
  CritterSpecies,
  HeroCritterInstance,
  HeroCritterOptions,
} from "./critterContract";

export type {
  CritterAccessoryKind,
  CritterAnimState,
  CritterPropKind,
  CritterSpecies,
  HeroCritterInstance,
  HeroCritterOptions,
} from "./critterContract";

interface EarBaseRotation {
  x: number;
  y: number;
  z: number;
}

interface SpeciesPreset {
  fur: string;
  cream: string;
  innerEar: string;
  nose: string;
  paw: string;
  coat: string;
  coatTrim: string;
  shawl: string | null;
  apron: string | null;
  boot: string;
  bootCuff: string;
  torsoScale: readonly [number, number, number];
  shoulderX: number;
  earPivot: readonly [number, number, number];
  earLeft: EarBaseRotation;
  earRight: EarBaseRotation;
  eye: readonly [number, number, number];
  /** Muzzle anchor in head-local space: [y, z, radius]. */
  muzzle: readonly [number, number, number];
}

const SPECIES_PRESETS: Record<CritterSpecies, SpeciesPreset> = {
  rabbit: {
    fur: "#d6b384",
    cream: "#f0e4cc",
    innerEar: "#ead2be",
    nose: "#8a6d5c",
    paw: "#d6b384",
    coat: "#748b63",
    coatTrim: "#5e7350",
    shawl: "#b85242",
    apron: null,
    boot: "#8c826b",
    bootCuff: "#978d75",
    torsoScale: [1, 1, 1],
    shoulderX: 0.062,
    earPivot: [0.03, 0.078, -0.004],
    earLeft: { x: 0.04, y: 0, z: 0.22 },
    earRight: { x: 0.04, y: 0, z: -0.22 },
    eye: [0.049, 0.045, 0.039],
    muzzle: [0.023, 0.086, 0.02],
  },
  badger: {
    fur: "#efe6d2",
    cream: "#f4ebd8",
    innerEar: "#d7c5b0",
    nose: "#2f2824",
    paw: "#4f4540",
    coat: "#6c8064",
    coatTrim: "#56694f",
    shawl: "#c69354",
    apron: null,
    boot: "#4a3b32",
    bootCuff: "#5c4a3e",
    torsoScale: [1.05, 1.0, 1.03],
    shoulderX: 0.055,
    earPivot: [0.052, 0.08, -0.002],
    earLeft: { x: 0.02, y: 0, z: 0.24 },
    earRight: { x: 0.02, y: 0, z: -0.24 },
    eye: [0.052, 0.045, 0.038],
    muzzle: [0.027, 0.086, 0.021],
  },
  hedgehog: {
    fur: "#dcc4a2",
    cream: "#f1e6d0",
    innerEar: "#d2b39a",
    nose: "#3a2d26",
    paw: "#8d6a4d",
    coat: "#c2844e",
    coatTrim: "#9f683b",
    shawl: null,
    apron: "#f4ebd8",
    boot: "#4c3c32",
    bootCuff: "#5f4c3f",
    torsoScale: [1.04, 0.99, 1.04],
    shoulderX: 0.052,
    earPivot: [0.048, 0.068, 0.002],
    earLeft: { x: 0.03, y: 0, z: 0.26 },
    earRight: { x: 0.03, y: 0, z: -0.26 },
    eye: [0.046, 0.042, 0.039],
    muzzle: [0.028, 0.09, 0.016],
  },
  otter: {
    fur: "#946848",
    cream: "#eee0c6",
    innerEar: "#b89578",
    nose: "#2f2622",
    paw: "#84593e",
    coat: "#647f94",
    coatTrim: "#4f687b",
    shawl: "#b36246",
    apron: null,
    boot: "#493a31",
    bootCuff: "#5c493d",
    torsoScale: [0.97, 1.02, 0.98],
    shoulderX: 0.049,
    earPivot: [0.052, 0.062, -0.002],
    earLeft: { x: 0.06, y: 0, z: 0.48 },
    earRight: { x: 0.06, y: 0, z: -0.48 },
    eye: [0.046, 0.044, 0.039],
    muzzle: [0.026, 0.082, 0.019],
  },
};

const HIPS_Y = 0.165;
const HEAD_PIVOT_Y = 0.2;
/** Center Hare proportions: hips at y = 0.235, waistcoat to 0.405, head pivot 0.415. */
const RABBIT_HIPS_Y = 0.235;
const RABBIT_HEAD_PIVOT_Y = 0.18;
const RABBIT_SHOULDER_Y = 0.153;
const CARRY_ANCHOR_X = 0;
const CARRY_ANCHOR_Y = 0.095;
const CARRY_ANCHOR_Z = 0.148;
const SHOULDER_BASE_X = 0.05;
const SHOULDER_LEFT_Z = -0.24;
const SHOULDER_RIGHT_Z = 0.24;
const EYE_RADIUS = 0.006;
const TAU = Math.PI * 2;
/** Matches the Blender `admit_critter_glb.py` default critter height. */
const HERO_CRITTER_GLB_HEIGHT = 0.68;

/** Seeded Beatrix Potter waistcoat washes for the Center Hare. */
const RABBIT_WAISTCOAT_WASHES: readonly string[] = [
  "#748b63", // sage
  "#6f8799", // slate
  "#a86454", // madder
  "#b88e52", // ochre
  "#7f6f85", // heather
];

function pickRabbitWaistcoatWash(seed: number): string {
  if (seed === 42) return RABBIT_WAISTCOAT_WASHES[0]!;
  const hash = Math.imul((seed | 0) ^ 0x7f4a7c15, 2654435761) >>> 0;
  return RABBIT_WAISTCOAT_WASHES[hash % RABBIT_WAISTCOAT_WASHES.length]!;
}

/**
 * Seeded Beatrix Potter dye washes for critter coats.
 * Seed 42 keeps the canonical hero palette; live village seeds cycle the five
 * muted watercolor dyes so villagers never look like clones.
 */
const COAT_DYE_WASHES: readonly string[] = [
  "#8aa4b8", // dusty cerulean-slate
  "#b56b5e", // madder rose
  "#788e68", // sage
  "#c49556", // ochre
  "#8a768e", // heather
];

function pickCoatDye(seed: number): string {
  const hash = Math.imul((seed | 0) ^ 0x45d9f3b, 2654435761) >>> 0;
  return COAT_DYE_WASHES[hash % COAT_DYE_WASHES.length]!;
}

function shadeHex(color: string, factor: number): string {
  const value = Number.parseInt(color.replace("#", ""), 16);
  if (!Number.isFinite(value)) return color;
  const shade = (channel: number): number =>
    Math.min(255, Math.max(0, Math.round(channel * factor)));
  const r = shade((value >> 16) & 0xff);
  const g = shade((value >> 8) & 0xff);
  const b = shade(value & 0xff);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function resolveDefaultAccessory(seed: number): CritterAccessoryKind {
  if (seed === 42) return "sunhat";
  const pool: readonly CritterAccessoryKind[] = [
    "sunhat",
    "spectacles",
    "satchel",
    "none",
  ];
  const hash = Math.imul((seed | 0) ^ 0x9e3779b9, 2654435761) >>> 0;
  return pool[hash % pool.length]!;
}

// ===========================================================================
// Shared procedural watercolor textures (cached once at module level)
// ===========================================================================

let sharedWashTexture: THREE.Texture | null = null;
let sharedShadowTexture: THREE.Texture | null = null;

function createModuleRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function paintWashCanvas(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: () => number,
): void {
  // Bright luminous warm cotton paper base.
  ctx.fillStyle = "rgb(252, 249, 242)";
  ctx.fillRect(0, 0, size, size);

  // Soft wet-on-wet pigment blooms: 26 overlapping radial washes in warm
  // ochre, cool slate and cream so pigment clouds organically across surfaces.
  const bloomTints: readonly (readonly [number, number, number])[] = [
    [216, 190, 148],
    [164, 180, 198],
    [250, 240, 220],
    [226, 204, 168],
    [190, 202, 216],
    [255, 248, 232],
  ];
  for (let i = 0; i < 26; i += 1) {
    const tint = bloomTints[Math.floor(rng() * bloomTints.length)]!;
    const x = rng() * size;
    const y = rng() * size;
    const radius = 20 + rng() * 68;
    const alpha = 0.04 + rng() * 0.05;
    const ry = radius * (0.78 + rng() * 0.44);
    for (let oy = -1; oy <= 1; oy += 1) {
      for (let ox = -1; ox <= 1; ox += 1) {
        ctx.save();
        ctx.translate(x + ox * size, y + oy * size);
        ctx.scale(1, ry / radius);
        const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
        gradient.addColorStop(
          0,
          `rgba(${tint[0]}, ${tint[1]}, ${tint[2]}, ${alpha})`,
        );
        gradient.addColorStop(
          0.55,
          `rgba(${tint[0]}, ${tint[1]}, ${tint[2]}, ${alpha * 0.52})`,
        );
        gradient.addColorStop(
          1,
          `rgba(${tint[0]}, ${tint[1]}, ${tint[2]}, 0)`,
        );
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  // Gentle vertical pigment-pooling gradient: bright airy paper at the top,
  // slightly richer pooled pigment toward the bottom hem.
  const poolingGradient = ctx.createLinearGradient(0, 0, 0, size);
  poolingGradient.addColorStop(0, "rgba(255, 254, 248, 0.22)");
  poolingGradient.addColorStop(0.42, "rgba(253, 250, 242, 0.02)");
  poolingGradient.addColorStop(0.76, "rgba(198, 181, 154, 0.045)");
  poolingGradient.addColorStop(1, "rgba(176, 158, 132, 0.095)");
  ctx.fillStyle = poolingGradient;
  ctx.fillRect(0, 0, size, size);

  // Fine isotropic cold-press cotton paper tooth: delicate stipple and
  // pigment granulation with no directional or vertical streaks.
  for (let i = 0; i < 4200; i += 1) {
    const dark = rng() < 0.52;
    const x = rng() * size;
    const y = rng() * size;
    const speck = rng() < 0.86 ? 1 : 2;
    const alpha = 0.012 + rng() * 0.038;
    ctx.fillStyle = dark
      ? `rgba(128, 114, 96, ${alpha})`
      : `rgba(255, 253, 246, ${alpha * 1.35})`;
    ctx.fillRect(x, y, speck, speck);
  }
}

function createFallbackWashTexture(): THREE.DataTexture {
  const size = 16;
  const data = new Uint8Array(size * size * 4);
  const rng = createModuleRng(0x51a7c0de);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = (y * size + x) * 4;
      const vertical = 1 - y / (size - 1);
      const jitter = (rng() - 0.5) * 8;
      const paper = 252 - vertical * 12 + jitter;
      data[index] = Math.min(255, Math.max(214, Math.round(paper)));
      data[index + 1] = Math.min(
        255,
        Math.max(214, Math.round(paper - 3 - vertical * 2)),
      );
      data[index + 2] = Math.min(
        255,
        Math.max(214, Math.round(paper - 10 - vertical * 4)),
      );
      data[index + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

/** Shared wet-on-wet watercolor wash & cold-press paper tooth texture. */
function getSharedWashTexture(): THREE.Texture {
  if (sharedWashTexture) return sharedWashTexture;

  let texture: THREE.Texture | null = null;
  try {
    if (typeof document !== "undefined") {
      const size = 256;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const rng = createModuleRng(0x51a7c0de);
        paintWashCanvas(ctx, size, rng);
        texture = new THREE.CanvasTexture(canvas);
      }
    }
  } catch {
    texture = null;
  }

  if (!texture) texture = createFallbackWashTexture();
  texture.name = "critter-watercolor-wash";
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  // Repeat horizontally for fine granulation; span the full vertical UV once
  // so the airy-top / pooled-hem gradient runs naturally down every garment.
  texture.repeat.set(2, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  sharedWashTexture = texture;
  return texture;
}

function createFallbackShadowTexture(): THREE.DataTexture {
  const size = 16;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = ((x + 0.5) / size) * 2 - 1;
      const dy = ((y + 0.5) / size) * 2 - 1;
      const dist = Math.min(1, Math.hypot(dx, dy));
      const falloff = (1 - dist) * (1 - dist);
      const index = (y * size + x) * 4;
      data[index] = 58;
      data[index + 1] = 45;
      data[index + 2] = 36;
      data[index + 3] = Math.round(falloff * 150);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

/** Shared soft radial sepia contact-shadow texture. */
function getSharedShadowTexture(): THREE.Texture {
  if (sharedShadowTexture) return sharedShadowTexture;

  let texture: THREE.Texture | null = null;
  try {
    if (typeof document !== "undefined") {
      const size = 128;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const gradient = ctx.createRadialGradient(
          size * 0.5,
          size * 0.5,
          0,
          size * 0.5,
          size * 0.5,
          size * 0.5,
        );
        gradient.addColorStop(0, "rgba(58, 45, 36, 0.62)");
        gradient.addColorStop(0.42, "rgba(58, 45, 36, 0.34)");
        gradient.addColorStop(0.76, "rgba(58, 45, 36, 0.11)");
        gradient.addColorStop(1, "rgba(58, 45, 36, 0)");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, size, size);
        texture = new THREE.CanvasTexture(canvas);
      }
    }
  } catch {
    texture = null;
  }

  if (!texture) texture = createFallbackShadowTexture();
  texture.name = "critter-contact-shadow";
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  sharedShadowTexture = texture;
  return texture;
}

let sharedGlowTexture: THREE.Texture | null = null;

function createFallbackGlowTexture(): THREE.DataTexture {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = ((x + 0.5) / size) * 2 - 1;
      const dy = ((y + 0.5) / size) * 2 - 1;
      const dist = Math.min(1, Math.hypot(dx, dy));
      const falloff = (1 - dist) * (1 - dist);
      const index = (y * size + x) * 4;
      data[index] = 255;
      data[index + 1] = 255;
      data[index + 2] = 255;
      data[index + 3] = Math.round(falloff * 255);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

/** Shared soft radial honey-gold lantern ground-glow texture. */
function getSharedGlowTexture(): THREE.Texture {
  if (sharedGlowTexture) return sharedGlowTexture;

  let texture: THREE.Texture | null = null;
  try {
    if (typeof document !== "undefined") {
      const size = 128;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const gradient = ctx.createRadialGradient(
          size * 0.5,
          size * 0.5,
          0,
          size * 0.5,
          size * 0.5,
          size * 0.5,
        );
        gradient.addColorStop(0, "rgba(255, 255, 255, 0.95)");
        gradient.addColorStop(0.42, "rgba(255, 255, 255, 0.52)");
        gradient.addColorStop(0.76, "rgba(255, 255, 255, 0.16)");
        gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, size, size);
        texture = new THREE.CanvasTexture(canvas);
      }
    }
  } catch {
    texture = null;
  }

  if (!texture) texture = createFallbackGlowTexture();
  texture.name = "critter-lantern-glow";
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  sharedGlowTexture = texture;
  return texture;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function createHeroCritter(
  species: CritterSpecies,
  seed = 1,
  options: HeroCritterOptions = {},
): HeroCritterInstance {
  const includeBase = options.includeBase === true;
  const providedKit = options.kit;
  const preset = SPECIES_PRESETS[species] ?? SPECIES_PRESETS.rabbit;
  const isRabbit = species === "rabbit";

  let seedCursor = ((Math.imul(seed | 0, 2654435761) >>> 0) % 900000) + 17;
  const nextSeed = (): number => {
    seedCursor = (Math.imul(seedCursor, 1103515245) + 12345) & 0x7fffffff;
    return seedCursor || 1;
  };

  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  const trackGeometry = <T extends THREE.BufferGeometry>(geo: T): T => {
    geometries.add(geo);
    return geo;
  };

  const washTexture = getSharedWashTexture();

  const makeMat = (
    color: THREE.ColorRepresentation,
    opts: WashMaterialOptions = {},
  ): THREE.MeshStandardMaterial => {
    const material = createWashMaterial(color, washUniforms, {
      roughness: 0.92,
      metalness: 0.02,
      hatchStrength: 0.14,
      wetEdgeStrength: 0.65,
      map: washTexture,
      ...opts,
    });
    materials.add(material);
    return material;
  };

  const inkMaterial = createInkStrokeMaterial({
    color: 0x3a2d24,
    opacity: 0.34,
  });
  materials.add(inkMaterial);

  const organicFreq = (size: number): number => {
    const clamped = Math.min(42, Math.max(9, 1.6 / Math.max(size, 0.01)));
    return clamped;
  };

  const makeEllipsoid = (
    rx: number,
    ry: number,
    rz: number,
    amplitude = 0.0014,
    widthSegments = 24,
    heightSegments = 14,
  ): THREE.SphereGeometry => {
    const geo = new THREE.SphereGeometry(1, widthSegments, heightSegments);
    geo.scale(rx, ry, rz);
    if (amplitude > 0) {
      wobbleGeometry(geo, {
        amplitude,
        frequency: organicFreq(Math.max(rx, ry, rz) * 2),
        seed: nextSeed(),
      });
    }
    return trackGeometry(geo);
  };

  const makeLathe = (
    profile: ReadonlyArray<readonly [number, number]>,
    segments = 28,
    amplitude = 0.0014,
    phiStart = 0,
    phiLength = TAU,
  ): THREE.LatheGeometry => {
    const points = profile.map(([radius, y]) => new THREE.Vector2(radius, y));
    const geo = new THREE.LatheGeometry(points, segments, phiStart, phiLength);
    if (amplitude > 0) {
      let maxRadius = 0;
      let minY = Number.POSITIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const [radius, y] of profile) {
        if (radius > maxRadius) maxRadius = radius;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      wobbleGeometry(geo, {
        amplitude,
        frequency: organicFreq(Math.max(maxRadius * 2, maxY - minY)),
        seed: nextSeed(),
      });
    }
    return trackGeometry(geo);
  };

  /** Forward (+Z) tapered muzzle built from a high-res lathe. */
  const makeMuzzle = (
    profile: ReadonlyArray<readonly [number, number]>,
    verticalScale: number,
    segments = 28,
    amplitude = 0.001,
  ): THREE.BufferGeometry => {
    const geo = makeLathe(profile, segments, amplitude);
    geo.rotateX(Math.PI / 2);
    geo.scale(1, verticalScale, 1);
    return geo;
  };

  const makeTorus = (
    radius: number,
    tube: number,
    radialSegments = 10,
    tubularSegments = 32,
    arc = TAU,
    amplitude = 0.0011,
  ): THREE.TorusGeometry => {
    const geo = new THREE.TorusGeometry(
      radius,
      tube,
      radialSegments,
      tubularSegments,
      arc,
    );
    if (amplitude > 0) {
      wobbleGeometry(geo, {
        amplitude,
        frequency: organicFreq(radius * 2),
        seed: nextSeed(),
      });
    }
    return trackGeometry(geo);
  };

  const makeCylinder = (
    radiusTop: number,
    radiusBottom: number,
    height: number,
    radialSegments = 24,
    amplitude = 0.001,
  ): THREE.CylinderGeometry => {
    const geo = new THREE.CylinderGeometry(
      radiusTop,
      radiusBottom,
      height,
      radialSegments,
      2,
    );
    if (amplitude > 0) {
      wobbleGeometry(geo, {
        amplitude,
        frequency: organicFreq(Math.max(radiusTop, radiusBottom, height / 2) * 2),
        seed: nextSeed(),
      });
    }
    return trackGeometry(geo);
  };

  const makeCone = (
    radius: number,
    height: number,
    radialSegments = 24,
    amplitude = 0.001,
  ): THREE.ConeGeometry => {
    const geo = new THREE.ConeGeometry(radius, height, radialSegments, 2);
    if (amplitude > 0) {
      wobbleGeometry(geo, {
        amplitude,
        frequency: organicFreq(Math.max(radius * 2, height)),
        seed: nextSeed(),
      });
    }
    return trackGeometry(geo);
  };

  const makeBox = (
    width: number,
    height: number,
    depth: number,
    amplitude = 0.0018,
  ): THREE.BoxGeometry => {
    const geo = new THREE.BoxGeometry(width, height, depth, 4, 2, 6);
    if (amplitude > 0) {
      wobbleGeometry(geo, {
        amplitude,
        frequency: organicFreq(Math.max(width, height, depth)),
        seed: nextSeed(),
      });
    }
    return trackGeometry(geo);
  };

  /** Subtle low-frequency draped-linen folds on the coat / cloak skirt. */
  const applyDrapeRipples = (
    geo: THREE.BufferGeometry,
    amplitude = 0.005,
    yTop = 0.15,
    yBottom = -0.06,
  ): void => {
    const position = geo.getAttribute("position") as THREE.BufferAttribute;
    const span = Math.max(1e-5, yTop - yBottom);
    for (let i = 0; i < position.count; i += 1) {
      const x = position.getX(i);
      const y = position.getY(i);
      const z = position.getZ(i);
      const radius = Math.hypot(x, z);
      if (radius < 1e-4) continue;
      const weightRaw = clamp01((yTop - y) / span);
      if (weightRaw <= 0) continue;
      const weight = Math.pow(weightRaw, 1.7);
      const theta = Math.atan2(x, z);
      const nextRadius = radius + Math.sin(theta * 3) * amplitude * weight;
      const scale = nextRadius / radius;
      position.setXYZ(i, x * scale, y, z * scale);
    }
    position.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  };

  const smoothSphereGeo = trackGeometry(
    new THREE.SphereGeometry(1, 24, 16),
  );

  const attachInk = (
    mesh: THREE.Mesh,
    geo: THREE.BufferGeometry,
    thresholdAngle = 32,
  ): THREE.Mesh => {
    const ink = createInkEdges(geo, {
      thresholdAngle,
      seed: nextSeed(),
      wobble: 0.0008,
      maxSegmentLength: 0.045,
    });
    (ink.material as THREE.Material).dispose();
    ink.material = inkMaterial;
    ink.castShadow = false;
    ink.receiveShadow = false;
    geometries.add(ink.geometry);
    mesh.add(ink);
    return ink;
  };

  const addMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    rot?: readonly [number, number, number],
    scale?: readonly [number, number, number] | number,
    castShadow = true,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    if (scale !== undefined) {
      if (typeof scale === "number") mesh.scale.setScalar(scale);
      else mesh.scale.set(scale[0], scale[1], scale[2]);
    }
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // =========================================================================
  // Palette materials (wet-on-wet watercolor wash tints)
  // =========================================================================
  const furMat = makeMat(preset.fur, { hatchStrength: 0.14 });
  const creamMat = makeMat(preset.cream, { hatchStrength: 0.12 });
  const innerEarMat = makeMat(preset.innerEar, { hatchStrength: 0.1 });
  const noseMat = makeMat(preset.nose, {
    map: null,
    roughness: 0.96,
    hatchStrength: 0.04,
  });
  const eyeMat = makeMat(isRabbit ? "#2e221b" : "#3a2d24", {
    map: null,
    roughness: 0.98,
    metalness: 0,
    hatchStrength: 0,
    washStrength: 0.4,
  });
  const canonicalCoat = isRabbit
    ? pickRabbitWaistcoatWash(seed)
    : seed === 42
      ? preset.coat
      : pickCoatDye(seed);
  const coatTrimColor =
    seed === 42 ? preset.coatTrim : shadeHex(canonicalCoat, 0.82);
  const coatMat = makeMat(canonicalCoat, { hatchStrength: 0.14 });
  const coatTrimMat = makeMat(coatTrimColor, { hatchStrength: 0.14 });
  const shawlMat = preset.shawl
    ? makeMat(preset.shawl, {
        hatchStrength: 0.14,
        side: THREE.DoubleSide,
      })
    : coatTrimMat;
  const apronMat = preset.apron
    ? makeMat(preset.apron, {
        hatchStrength: 0.12,
        side: THREE.DoubleSide,
      })
    : creamMat;
  const sashMat = makeMat("#f3ead8", { hatchStrength: 0.12 });
  const pawMat = makeMat(preset.paw, { hatchStrength: 0.14 });
  const bootMat = makeMat(preset.boot, { roughness: 0.86, hatchStrength: 0.14 });
  const bootCuffMat = makeMat(preset.bootCuff, {
    roughness: 0.86,
    hatchStrength: 0.14,
  });
  const stripeMat =
    species === "badger"
      ? makeMat("#3e3632", { hatchStrength: 0.12 })
      : null;
  const quillMat =
    species === "hedgehog"
      ? makeMat("#765540", { hatchStrength: 0.18 })
      : null;
  const quillRidgeMat =
    species === "hedgehog"
      ? makeMat("#583e2e", { hatchStrength: 0.18 })
      : null;
  const wickerMat = makeMat("#c7a26c", { hatchStrength: 0.2 });
  const carrotMat = makeMat("#e07a38", { hatchStrength: 0.12 });
  const greensMat = makeMat("#6f8f54", { hatchStrength: 0.12 });
  const lanternIronMat = makeMat("#3d342e", {
    roughness: 0.82,
    hatchStrength: 0.12,
  });
  const brassMat = makeMat("#b88c4a", { roughness: 0.8, hatchStrength: 0.14 });
  const lanternGlassMat = makeMat("#f4c869", {
    map: null,
    roughness: 0.9,
    emissive: "#ffbe5c",
    emissiveIntensity: 0.22,
    hatchStrength: 0.04,
  });
  const timberMat = makeMat("#c89b6e", { hatchStrength: 0.2 });
  const ropeMat = makeMat("#b08a5c", { hatchStrength: 0.16 });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getSharedShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
  });
  materials.add(shadowMat);
  const glowMat = new THREE.MeshBasicMaterial({
    map: getSharedGlowTexture(),
    color: 0xffcb6b,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0,
  });
  materials.add(glowMat);
  const whiskerMat = new THREE.LineBasicMaterial({
    color: 0x3a2d24,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  materials.add(whiskerMat);
  const strawMat = makeMat("#f0d99e", {
    hatchStrength: 0.14,
    side: THREE.DoubleSide,
  });
  const ribbonAccentMat = makeMat("#d4825e", { hatchStrength: 0.14 });
  const wireMat = makeMat("#3a2d24", {
    map: null,
    roughness: 0.9,
    metalness: 0,
    hatchStrength: 0,
    washStrength: 0.35,
  });
  const leatherMat = makeMat("#8f6242", {
    hatchStrength: 0.18,
    side: THREE.DoubleSide,
  });
  const leatherFlapMat = makeMat("#a1714d", { hatchStrength: 0.16 });
  const strapMat = makeMat("#74503a", { hatchStrength: 0.16 });
  // Center Hare tailored clothing palette (only allocated on the rabbit).
  const rabbitTrouserMat = isRabbit
    ? makeMat("#8c826b", { hatchStrength: 0.14 })
    : coatMat;
  const rabbitTrouserCuffMat = isRabbit
    ? makeMat("#978d75", { hatchStrength: 0.14 })
    : coatTrimMat;
  const rabbitShirtMat = isRabbit
    ? makeMat("#f3ead6", { hatchStrength: 0.12 })
    : sashMat;
  const rabbitCreamRollMat = isRabbit
    ? makeMat("#e9dfc8", { hatchStrength: 0.12 })
    : sashMat;
  const rabbitScarfMat = isRabbit
    ? makeMat("#b85242", { hatchStrength: 0.14, side: THREE.DoubleSide })
    : coatTrimMat;
  const rabbitButtonMat = isRabbit
    ? makeMat("#c9a85c", {
        roughness: 0.58,
        metalness: 0.28,
        hatchStrength: 0.08,
      })
    : brassMat;
  const rabbitEarTipMat = isRabbit
    ? makeMat("#7a624a", { hatchStrength: 0.12 })
    : furMat;
  const rabbitTailMat = isRabbit
    ? makeMat("#e8dcc4", { hatchStrength: 0.12 })
    : creamMat;

  // =========================================================================
  // Rig hierarchy
  // =========================================================================
  const root = new THREE.Group();
  root.name = `hero-critter-${species}`;

  // Procedural fallback body; hidden once an authored GLB critter resolves.
  const proceduralBody = new THREE.Group();
  proceduralBody.name = "procedural-body";
  root.add(proceduralBody);

  // Soft radial sepia contact shadow at y = 0.003.
  const shadowGeo = trackGeometry(new THREE.CircleGeometry(0.145, 32));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMesh = addMesh(
    root,
    shadowGeo,
    shadowMat,
    0,
    0.003,
    0,
    undefined,
    [1.05, 1, 1.18],
    false,
  );
  shadowMesh.name = "ground-shadow";
  shadowMesh.receiveShadow = false;
  shadowMesh.renderOrder = 1;

  // Warm honey-gold candlelight ground bounce (visible when carrying lantern).
  const glowGeo = trackGeometry(new THREE.CircleGeometry(0.24, 32));
  glowGeo.rotateX(-Math.PI / 2);
  const glowMesh = addMesh(
    root,
    glowGeo,
    glowMat,
    0,
    0.006,
    0,
    undefined,
    [1.05, 1, 1.18],
    false,
  );
  glowMesh.name = "lantern-ground-glow";
  glowMesh.receiveShadow = false;
  glowMesh.renderOrder = 2;
  glowMesh.visible = false;

  const hipsBaseY = isRabbit ? RABBIT_HIPS_Y : HIPS_Y;
  const hips = new THREE.Group();
  hips.name = "hips";
  hips.position.set(0, hipsBaseY, 0);
  proceduralBody.add(hips);

  const torso = new THREE.Group();
  torso.name = "torso";
  hips.add(torso);
  torso.scale.set(
    preset.torsoScale[0],
    preset.torsoScale[1],
    preset.torsoScale[2],
  );

  const coatTail = new THREE.Group();
  coatTail.name = "coatTail";
  torso.add(coatTail);

  // Profile used by the crossbody satchel strap (rabbit = slim waistcoat).
  const rabbitWaistProfile: ReadonlyArray<readonly [number, number]> = [
    [0.002, 0.001],
    [0.039, 0.002],
    [0.042, 0.01],
    [0.042, 0.035],
    [0.046, 0.065],
    [0.051, 0.098],
    [0.052, 0.118],
    [0.049, 0.142],
    [0.046, 0.158],
    [0.036, 0.168],
    [0.026, 0.172],
    [0.001, 0.173],
  ];

  const coatProfile: ReadonlyArray<readonly [number, number]> = [
    [0.002, -0.06],
    [0.088, -0.06],
    [0.094, -0.056],
    [0.093, -0.032],
    [0.09, -0.004],
    [0.085, 0.028],
    [0.078, 0.06],
    [0.07, 0.09],
    [0.062, 0.118],
    [0.055, 0.142],
    [0.048, 0.158],
    [0.038, 0.17],
    [0.028, 0.178],
  ];

  if (!isRabbit) {
    // --- Flowing A-line draped coat / cloak --------------------------------
    // Continuous tall, slender lathe from narrow shoulders (r ~0.048) flaring
    // gracefully to a soft bell hem (r ~0.094 at world y ~0.105).
    const coatGeo = makeLathe(coatProfile, 32, 0.0014);
    applyDrapeRipples(coatGeo, 0.005, 0.15, -0.06);
    const coatMesh = addMesh(coatTail, coatGeo, coatMat, 0, 0, 0);
    attachInk(coatMesh, coatGeo, 32);

    // Draped cream linen apron (overlapping skirt + bib partial lathes).
    if (preset.apron) {
      const apronGeo = makeLathe(
        [
          [0.0965, -0.056],
          [0.096, -0.032],
          [0.093, 0.0],
          [0.0872, 0.03],
          [0.0805, 0.06],
          [0.0728, 0.088],
        ],
        24,
        0.0007,
        -0.6,
        1.2,
      );
      applyDrapeRipples(apronGeo, 0.005, 0.15, -0.06);
      const apronMesh = addMesh(coatTail, apronGeo, apronMat, 0, 0, 0);
      attachInk(apronMesh, apronGeo, 32);

      const bibGeo = makeLathe(
        [
          [0.076, 0.08],
          [0.0705, 0.1],
          [0.064, 0.12],
          [0.057, 0.142],
        ],
        24,
        0.0006,
        -0.38,
        0.76,
      );
      applyDrapeRipples(bibGeo, 0.005, 0.15, -0.06);
      const bibMesh = addMesh(coatTail, bibGeo, apronMat, 0, 0, 0);
      attachInk(bibMesh, bibGeo, 32);
    }

    // Beatrix Potter shoulder capelet / kerchief: a softly flared lathe draped
    // loosely over the shoulders (not a tight vest bodice), open at the front
    // with two tapered kerchief ends falling cleanly over the chest.
    if (preset.shawl) {
      const shawlGeo = makeLathe(
        [
          [0.101, 0.084],
          [0.099, 0.098],
          [0.092, 0.113],
          [0.083, 0.128],
          [0.071, 0.142],
          [0.058, 0.154],
          [0.043, 0.165],
          [0.029, 0.174],
          [0.024, 0.179],
        ],
        32,
        0.001,
        0.78,
        TAU - 1.56,
      );
      applyDrapeRipples(shawlGeo, 0.004, 0.178, 0.084);
      addMesh(torso, shawlGeo, shawlMat, 0, 0, 0);

      // Small tied kerchief knot at the collarbone.
      const shawlKnotGeo = makeEllipsoid(0.0135, 0.0095, 0.0085, 0.0008, 24, 12);
      addMesh(torso, shawlKnotGeo, shawlMat, 0, 0.162, 0.049);

      // Two loose tapered kerchief ends draped over the chest, each a soft
      // teardrop lathe flattened against the coat front and splaying gently out.
      const kerchiefEndGeo = makeLathe(
        [
          [0.0015, -0.03],
          [0.005, -0.018],
          [0.0085, 0.0],
          [0.009, 0.014],
          [0.0065, 0.025],
          [0.003, 0.031],
          [0.001, 0.032],
        ],
        20,
        0.0007,
      );
      kerchiefEndGeo.scale(1, 1, 0.42);
      for (const sx of [-1, 1]) {
        const kerchiefEnd = addMesh(
          torso,
          kerchiefEndGeo,
          shawlMat,
          sx * 0.012,
          0.133,
          0.062,
          [-0.26, 0, -sx * 0.16],
        );
        attachInk(kerchiefEnd, kerchiefEndGeo, 38);
      }
    }

    // Delicate tied cream waist ribbon with a small bow at the back.
    const sashGeo = makeTorus(0.0755, 0.004, 10, 32);
    addMesh(coatTail, sashGeo, sashMat, 0, 0.075, 0, [Math.PI / 2, 0, 0]);
    const bowKnotGeo = makeEllipsoid(0.011, 0.01, 0.008, 0.0008, 24, 12);
    addMesh(coatTail, bowKnotGeo, sashMat, 0, 0.075, -0.078);
    const bowLoopGeo = makeEllipsoid(0.019, 0.009, 0.0065, 0.0008, 24, 12);
    addMesh(coatTail, bowLoopGeo, sashMat, -0.017, 0.078, -0.078, [
      0,
      0,
      0.3,
    ]);
    addMesh(coatTail, bowLoopGeo, sashMat, 0.017, 0.078, -0.078, [
      0,
      0,
      -0.3,
    ]);
    const bowTailGeo = makeEllipsoid(0.0055, 0.018, 0.0045, 0.0006, 24, 12);
    addMesh(coatTail, bowTailGeo, sashMat, -0.009, 0.056, -0.076, [
      0,
      0,
      0.14,
    ]);
    addMesh(coatTail, bowTailGeo, sashMat, 0.009, 0.056, -0.076, [
      0,
      0,
      -0.14,
    ]);
  } else {
    // --- Center Hare: slim khaki waistband + fitted sage waistcoat ---------
    // Waistband / pelvis connecting the two separate trouser legs (world y ~0.235).
    const pelvisGeo = makeEllipsoid(0.056, 0.022, 0.037, 0.001, 28, 16);
    addMesh(torso, pelvisGeo, rabbitTrouserMat, 0, -0.003, 0);
    const waistbandGeo = makeLathe(
      [
        [0.001, -0.006],
        [0.043, -0.004],
        [0.044, 0.002],
        [0.043, 0.009],
        [0.041, 0.013],
        [0.001, 0.014],
      ],
      24,
      0.0006,
    );
    addMesh(torso, waistbandGeo, rabbitTrouserMat, 0, 0.003, 0);

    // Slim athletic fitted waistcoat: waist r ~0.042, chest r ~0.052,
    // narrow shoulders r ~0.046 (world y 0.238 to 0.405).
    const waistcoatGeo = makeLathe(rabbitWaistProfile, 28, 0.0009);
    const waistcoatMesh = addMesh(torso, waistcoatGeo, coatMat, 0, 0, 0);
    attachInk(waistcoatMesh, waistcoatGeo, 38);

    // Subtle cream linen shirt inset + V-collar at the upper chest.
    const shirtInsetGeo = makeEllipsoid(0.021, 0.027, 0.007, 0.0005, 24, 14);
    addMesh(torso, shirtInsetGeo, rabbitShirtMat, 0, 0.152, 0.039);
    const collarStripGeo = makeBox(0.0085, 0.04, 0.0035, 0.0004);
    for (const sx of [-1, 1] as const) {
      addMesh(
        torso,
        collarStripGeo,
        rabbitShirtMat,
        sx * 0.011,
        0.151,
        0.042,
        [-0.1, sx * 0.22, -sx * 0.38],
      );
    }

    // Three tiny brass waistcoat buttons down the front centre.
    const buttonGeo = makeEllipsoid(0.0038, 0.0038, 0.0022, 0.0002, 16, 10);
    const buttonSpecs: ReadonlyArray<readonly [number, number]> = [
      [0.044, 0.043],
      [0.078, 0.047],
      [0.112, 0.051],
    ];
    for (const [buttonY, buttonZ] of buttonSpecs) {
      addMesh(
        torso,
        buttonGeo,
        rabbitButtonMat,
        0,
        buttonY,
        buttonZ + 0.0005,
        undefined,
        1,
        false,
      );
    }

    // Chunky double-loop madder-red neck scarf with a long asymmetric tail.
    const scarfLoopLowerGeo = makeTorus(0.032, 0.0115, 12, 36);
    addMesh(torso, scarfLoopLowerGeo, rabbitScarfMat, 0, 0.166, 0.002, [
      Math.PI / 2,
      0,
      0.04,
    ]);
    const scarfLoopUpperGeo = makeTorus(0.031, 0.0105, 12, 36);
    addMesh(torso, scarfLoopUpperGeo, rabbitScarfMat, 0, 0.177, 0.0, [
      Math.PI / 2 + 0.1,
      0.12,
      -0.05,
    ]);
    const scarfKnotGeo = makeEllipsoid(
      0.014,
      0.012,
      0.011,
      0.0006,
      24,
      14,
    );
    addMesh(torso, scarfKnotGeo, rabbitScarfMat, 0.024, 0.164, 0.034);
    const scarfTailGroup = new THREE.Group();
    scarfTailGroup.name = "scarfTail";
    scarfTailGroup.position.set(0.032, 0.155, 0.048);
    torso.add(scarfTailGroup);
    const scarfTailGeo = makeBox(0.026, 0.15, 0.008, 0.0008);
    const scarfTailMesh = addMesh(
      scarfTailGroup,
      scarfTailGeo,
      rabbitScarfMat,
      0,
      -0.075,
      0,
      [0.02, 0, 0.03],
    );
    attachInk(scarfTailMesh, scarfTailGeo, 36);
    // Delicate ink hem at the tail tip.
    const scarfHemGeo = makeTorus(0.0125, 0.0018, 6, 20);
    addMesh(
      scarfTailGroup,
      scarfHemGeo,
      wireMat,
      0,
      -0.148,
      0.001,
      [Math.PI / 2, 0, 0],
      [1, 1, 0.4],
      false,
    );
  }

  // Soft neck joining shoulders to the head, with the rabbit's gentle
  // forward poise carrying the head slightly ahead of the narrow shoulders.
  const neckGeo = isRabbit
    ? makeEllipsoid(0.022, 0.036, 0.022, 0.0008, 24, 14)
    : makeEllipsoid(0.025, 0.034, 0.025, 0.001, 24, 14);
  addMesh(torso, neckGeo, furMat, 0, isRabbit ? 0.178 : 0.176, isRabbit ? 0.008 : 0.002);
  if (species === "otter") {
    const throatGeo = makeEllipsoid(0.016, 0.022, 0.014, 0.0008, 24, 12);
    addMesh(torso, throatGeo, creamMat, 0, 0.176, 0.02);
  }

  // --- Species tail --------------------------------------------------------
  const tail = new THREE.Group();
  tail.name = "tail";
  torso.add(tail);

  if (species === "rabbit") {
    tail.position.set(0, 0.01, -0.042);
    const tailMainGeo = makeEllipsoid(0.024, 0.023, 0.024, 0.001, 24, 14);
    addMesh(tail, tailMainGeo, rabbitTailMat, 0, 0, -0.012);
    const tailPuffGeo = makeEllipsoid(0.014, 0.013, 0.014, 0.0008, 24, 12);
    addMesh(tail, tailPuffGeo, rabbitTailMat, 0.011, 0.01, -0.02);
    addMesh(tail, tailPuffGeo, rabbitTailMat, -0.011, -0.006, -0.018);
  } else if (species === "badger") {
    tail.position.set(0, 0.076, -0.076);
    const badgerTailGeo = makeEllipsoid(0.025, 0.022, 0.032, 0.001, 24, 14);
    addMesh(tail, badgerTailGeo, stripeMat ?? furMat, 0, 0, -0.018);
    const badgerTailTipGeo = makeEllipsoid(
      0.013,
      0.011,
      0.013,
      0.0008,
      24,
      12,
    );
    addMesh(tail, badgerTailTipGeo, creamMat, 0, 0.001, -0.046);
  } else if (species === "hedgehog") {
    tail.position.set(0, 0.078, -0.074);
    const hogTailGeo = makeEllipsoid(0.018, 0.016, 0.02, 0.0008, 24, 12);
    addMesh(tail, hogTailGeo, quillMat ?? furMat, 0, 0, -0.014);
  } else {
    // Otter: long graceful curved rudder tail swept back and slightly up.
    tail.position.set(0, 0.055, -0.074);
    const rudderLength = 0.345;
    const rudderGeo = makeLathe(
      [
        [0.001, 0],
        [0.03, 0.008],
        [0.034, 0.04],
        [0.031, 0.09],
        [0.026, 0.145],
        [0.021, 0.2],
        [0.015, 0.255],
        [0.009, 0.3],
        [0.003, 0.335],
        [0.001, 0.345],
      ],
      28,
      0.0012,
    );
    const rudderPos = rudderGeo.getAttribute(
      "position",
    ) as THREE.BufferAttribute;
    for (let i = 0; i < rudderPos.count; i += 1) {
      const x = rudderPos.getX(i);
      const y = rudderPos.getY(i);
      const z = rudderPos.getZ(i);
      const t = clamp01(y / rudderLength);
      const curveX = Math.sin(t * Math.PI) * 0.016;
      const curveY = -y * 0.18 + t * t * 0.13;
      rudderPos.setXYZ(
        i,
        x + curveX,
        z * 0.85 + curveY,
        -y * 0.98,
      );
    }
    rudderPos.needsUpdate = true;
    rudderGeo.computeVertexNormals();
    rudderGeo.computeBoundingSphere();
    addMesh(tail, rudderGeo, pawMat, 0, 0, 0);
  }

  // --- Head, naturalistic silhouette, eyes, ears ---------------------------
  const headPivot = new THREE.Group();
  headPivot.name = "headPivot";
  headPivot.position.set(
    0,
    isRabbit ? RABBIT_HEAD_PIVOT_Y : HEAD_PIVOT_Y,
    isRabbit ? 0.008 : 0,
  );
  torso.add(headPivot);

  const head = new THREE.Group();
  head.name = "head";
  headPivot.add(head);

  if (species === "rabbit") {
    // Center Hare: refined tapered hare head, cream chin/muzzle underside.
    const rabbitHeadGeo = makeEllipsoid(0.058, 0.062, 0.066, 0.0012, 32, 22);
    addMesh(head, rabbitHeadGeo, furMat, 0, 0.038, 0.004);
    const rabbitMuzzleGeo = makeMuzzle(
      [
        [0.001, 0],
        [0.028, 0.004],
        [0.031, 0.018],
        [0.027, 0.04],
        [0.019, 0.058],
        [0.011, 0.072],
        [0.003, 0.078],
      ],
      0.78,
    );
    addMesh(head, rabbitMuzzleGeo, furMat, 0, 0.023, 0.032);
    const rabbitMuzzleCreamGeo = makeEllipsoid(
      0.026,
      0.016,
      0.032,
      0.0008,
      28,
      16,
    );
    addMesh(head, rabbitMuzzleCreamGeo, creamMat, 0, 0.011, 0.066);
    const rabbitChinGeo = makeEllipsoid(0.025, 0.017, 0.021, 0.0008, 24, 14);
    addMesh(head, rabbitChinGeo, creamMat, 0, 0.007, 0.046);
    // Subtle brow ridges above the eyes.
    const rabbitBrowGeo = makeEllipsoid(0.016, 0.006, 0.02, 0.0005, 24, 12);
    for (const sx of [-1, 1]) {
      addMesh(
        head,
        rabbitBrowGeo,
        furMat,
        sx * 0.036,
        0.058,
        0.04,
        [-0.15, 0, -sx * 0.18],
      );
    }
    const rabbitNoseGeo = makeEllipsoid(0.0058, 0.0042, 0.005, 0, 24, 14);
    addMesh(head, rabbitNoseGeo, noseMat, 0, 0.024, 0.108, undefined, 1, false);
  } else if (species === "badger") {
    const badgerHeadGeo = makeEllipsoid(0.062, 0.062, 0.065, 0.0012, 32, 22);
    addMesh(head, badgerHeadGeo, furMat, 0, 0.036, 0.004);
    const badgerMuzzleGeo = makeMuzzle(
      [
        [0.001, 0],
        [0.031, 0.004],
        [0.034, 0.018],
        [0.03, 0.039],
        [0.022, 0.056],
        [0.012, 0.068],
        [0.003, 0.074],
      ],
      0.8,
    );
    addMesh(head, badgerMuzzleGeo, furMat, 0, 0.02, 0.032);
    const badgerNoseGeo = makeEllipsoid(0.0085, 0.0055, 0.0065, 0, 24, 14);
    addMesh(head, badgerNoseGeo, noseMat, 0, 0.024, 0.107, undefined, 1, false);

    // Clean sculpted dark-sepia stripes from muzzle over eyes to crown.
    const lowerStripeGeo = makeEllipsoid(0.012, 0.016, 0.036, 0.0007, 24, 14);
    const upperStripeGeo = makeEllipsoid(0.015, 0.042, 0.02, 0.0007, 24, 14);
    for (const sx of [-1, 1]) {
      addMesh(
        head,
        lowerStripeGeo,
        stripeMat ?? furMat,
        sx * 0.034,
        0.034,
        0.06,
        [-0.5, 0, -sx * 0.06],
      );
      addMesh(
        head,
        upperStripeGeo,
        stripeMat ?? furMat,
        sx * 0.041,
        0.066,
        0.026,
        [-0.85, 0, -sx * 0.06],
      );
    }
  } else if (species === "hedgehog") {
    const hogHeadGeo = makeEllipsoid(0.058, 0.056, 0.062, 0.0012, 32, 22);
    addMesh(head, hogHeadGeo, furMat, 0, 0.034, 0.004);
    const hogMuzzleGeo = makeMuzzle(
      [
        [0.001, 0],
        [0.024, 0.004],
        [0.027, 0.017],
        [0.021, 0.038],
        [0.014, 0.058],
        [0.007, 0.074],
        [0.0015, 0.082],
      ],
      0.86,
    );
    addMesh(head, hogMuzzleGeo, furMat, 0, 0.024, 0.036);
    const hogNoseGeo = makeEllipsoid(0.007, 0.005, 0.0055, 0, 24, 14);
    addMesh(head, hogNoseGeo, noseMat, 0, 0.025, 0.117, undefined, 1, false);

    // Refined layered chestnut-umber quill mantle over crown and nape.
    const quillCapGeo = makeEllipsoid(0.064, 0.052, 0.056, 0.0014, 28, 18);
    addMesh(head, quillCapGeo, quillMat ?? furMat, 0, 0.054, -0.026);
    const quillCapLowerGeo = makeEllipsoid(0.067, 0.04, 0.06, 0.0014, 28, 18);
    addMesh(head, quillCapLowerGeo, quillRidgeMat ?? furMat, 0, 0.04, -0.036);

    const quillGeo = makeCone(0.0105, 0.044, 24, 0.0007);
    const up = new THREE.Vector3(0, 1, 0);
    const headQuillDirs: Array<readonly [number, number, number]> = [
      [0, 1, 0.15],
      [0.4, 0.9, 0.1],
      [-0.4, 0.9, 0.1],
      [0.78, 0.55, 0],
      [-0.78, 0.55, 0],
      [0.35, 0.7, -0.5],
      [-0.35, 0.7, -0.5],
      [0, 0.55, -0.75],
      [0.6, 0.35, -0.7],
      [-0.6, 0.35, -0.7],
      [0.75, 0.05, -0.6],
      [-0.75, 0.05, -0.6],
    ];
    headQuillDirs.forEach((dirInput, index) => {
      const dir = new THREE.Vector3(
        dirInput[0],
        dirInput[1],
        dirInput[2],
      ).normalize();
      const quill = addMesh(
        head,
        quillGeo,
        index % 3 === 0 ? quillRidgeMat ?? furMat : quillMat ?? furMat,
        dir.x * 0.076,
        0.054 + dir.y * 0.064,
        -0.026 + dir.z * 0.068,
      );
      quill.quaternion.setFromUnitVectors(up, dir);
    });

    // Layered back mantle over shoulders and upper back.
    const backMantleGeo = makeEllipsoid(0.07, 0.06, 0.04, 0.0014, 28, 18);
    addMesh(torso, backMantleGeo, quillMat ?? furMat, 0, 0.14, -0.055);
    const backMantleLowerGeo = makeEllipsoid(0.074, 0.048, 0.042, 0.0014, 28, 16);
    addMesh(
      torso,
      backMantleLowerGeo,
      quillRidgeMat ?? furMat,
      0,
      0.122,
      -0.058,
    );
    const backQuillDirs: Array<readonly [number, number, number]> = [
      [0, 0.75, -0.66],
      [0.45, 0.6, -0.66],
      [-0.45, 0.6, -0.66],
      [0.75, 0.35, -0.56],
      [-0.75, 0.35, -0.56],
      [0.3, 0.2, -0.93],
      [-0.3, 0.2, -0.93],
      [0, 0.25, -0.97],
      [0.65, 0, -0.76],
      [-0.65, 0, -0.76],
      [0, -0.25, -0.97],
    ];
    backQuillDirs.forEach((dirInput, index) => {
      const dir = new THREE.Vector3(
        dirInput[0],
        dirInput[1],
        dirInput[2],
      ).normalize();
      const quill = addMesh(
        torso,
        quillGeo,
        index % 2 === 0 ? quillRidgeMat ?? furMat : quillMat ?? furMat,
        dir.x * 0.084,
        0.138 + dir.y * 0.074,
        -0.055 + dir.z * 0.053,
      );
      quill.quaternion.setFromUnitVectors(up, dir);
    });
  } else {
    // Otter: sleek chestnut head with cream muzzle and throat.
    const otterHeadGeo = makeEllipsoid(0.056, 0.057, 0.064, 0.0012, 32, 22);
    addMesh(head, otterHeadGeo, furMat, 0, 0.036, 0.004);
    const otterMuzzleGeo = makeMuzzle(
      [
        [0.001, 0],
        [0.028, 0.004],
        [0.031, 0.018],
        [0.027, 0.036],
        [0.021, 0.052],
        [0.012, 0.063],
        [0.003, 0.069],
      ],
      0.8,
    );
    addMesh(head, otterMuzzleGeo, creamMat, 0, 0.021, 0.032);
    const otterThroatGeo = makeEllipsoid(0.023, 0.027, 0.018, 0.0008, 24, 14);
    addMesh(head, otterThroatGeo, creamMat, 0, 0.002, 0.038);
    const otterNoseGeo = makeEllipsoid(0.009, 0.006, 0.007, 0, 24, 14);
    addMesh(head, otterNoseGeo, noseMat, 0, 0.025, 0.102, undefined, 1, false);
  }

  // Whisper-quiet dark-sepia pinpoint eyes on the sides of the head.
  const eyeRadius = isRabbit ? 0.0055 : EYE_RADIUS;
  for (const sx of [-1, 1]) {
    addMesh(
      head,
      smoothSphereGeo,
      eyeMat,
      sx * preset.eye[0],
      preset.eye[1],
      preset.eye[2],
      undefined,
      eyeRadius,
      false,
    );
  }

  // Species ears sharing the same articulated left/right ear pivots.
  const earLeftBase = preset.earLeft;
  const earRightBase = preset.earRight;

  const leftEarPivot = new THREE.Group();
  leftEarPivot.name = "leftEarPivot";
  leftEarPivot.position.set(
    -preset.earPivot[0],
    preset.earPivot[1],
    preset.earPivot[2],
  );
  leftEarPivot.rotation.set(
    earLeftBase.x,
    earLeftBase.y,
    earLeftBase.z,
  );
  head.add(leftEarPivot);

  const rightEarPivot = new THREE.Group();
  rightEarPivot.name = "rightEarPivot";
  rightEarPivot.position.set(
    preset.earPivot[0],
    preset.earPivot[1],
    preset.earPivot[2],
  );
  rightEarPivot.rotation.set(
    earRightBase.x,
    earRightBase.y,
    earRightBase.z,
  );
  head.add(rightEarPivot);

  if (species === "rabbit") {
    // Tall slender V-angled Center Hare ear blades (~0.19 tall), gently curved.
    const rabbitEarGeo = makeLathe(
      [
        [0.0018, 0],
        [0.008, 0.012],
        [0.014, 0.045],
        [0.0165, 0.083],
        [0.0145, 0.122],
        [0.0105, 0.156],
        [0.0055, 0.18],
        [0.0015, 0.19],
      ],
      24,
      0.0007,
    );
    rabbitEarGeo.scale(1, 1, 0.55);
    const earPos = rabbitEarGeo.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < earPos.count; i += 1) {
      const y = earPos.getY(i);
      const t = clamp01(y / 0.19);
      earPos.setZ(i, earPos.getZ(i) - t * t * 0.016);
    }
    earPos.needsUpdate = true;
    rabbitEarGeo.computeVertexNormals();
    rabbitEarGeo.computeBoundingSphere();

    // Subtle darker sepia-umber ear tip.
    const rabbitEarTipGeo = makeLathe(
      [
        [0.0102, 0.156],
        [0.009, 0.166],
        [0.0066, 0.177],
        [0.0036, 0.185],
        [0.0012, 0.19],
      ],
      18,
      0.0004,
    );
    rabbitEarTipGeo.scale(1.02, 1, 0.57);
    const earTipPos = rabbitEarTipGeo.getAttribute(
      "position",
    ) as THREE.BufferAttribute;
    for (let i = 0; i < earTipPos.count; i += 1) {
      const y = earTipPos.getY(i);
      const t = clamp01(y / 0.19);
      earTipPos.setZ(i, earTipPos.getZ(i) - t * t * 0.016);
    }
    earTipPos.needsUpdate = true;
    rabbitEarTipGeo.computeVertexNormals();
    rabbitEarTipGeo.computeBoundingSphere();

    const innerEarGeo = makeEllipsoid(0.0072, 0.056, 0.0038, 0.0004, 24, 14);
    for (const pivot of [leftEarPivot, rightEarPivot]) {
      addMesh(pivot, rabbitEarGeo, furMat, 0, 0, 0);
      addMesh(pivot, rabbitEarTipGeo, rabbitEarTipMat, 0, 0, 0);
      addMesh(
        pivot,
        innerEarGeo,
        innerEarMat,
        0,
        0.096,
        0.006,
        [-0.08, 0, 0],
        undefined,
        false,
      );
    }
  } else if (species === "badger") {
    const outerEarGeo = makeEllipsoid(0.019, 0.018, 0.011, 0.0008, 24, 14);
    const innerEarGeo = makeEllipsoid(0.009, 0.01, 0.006, 0.0005, 24, 12);
    for (const pivot of [leftEarPivot, rightEarPivot]) {
      addMesh(pivot, outerEarGeo, stripeMat ?? furMat, 0, 0.008, 0);
      addMesh(pivot, innerEarGeo, innerEarMat, 0, 0.006, 0.0065);
    }
  } else if (species === "hedgehog") {
    const outerEarGeo = makeEllipsoid(0.017, 0.016, 0.011, 0.0008, 24, 14);
    const innerEarGeo = makeEllipsoid(0.009, 0.009, 0.0055, 0.0005, 24, 12);
    for (const pivot of [leftEarPivot, rightEarPivot]) {
      addMesh(pivot, outerEarGeo, furMat, 0, 0.006, 0);
      addMesh(pivot, innerEarGeo, innerEarMat, 0, 0.005, 0.006);
    }
  } else {
    const outerEarGeo = makeEllipsoid(0.015, 0.014, 0.0095, 0.0007, 24, 14);
    const innerEarGeo = makeEllipsoid(0.007, 0.007, 0.0045, 0.0004, 24, 12);
    for (const pivot of [leftEarPivot, rightEarPivot]) {
      addMesh(pivot, outerEarGeo, furMat, 0, 0.005, 0);
      addMesh(pivot, innerEarGeo, innerEarMat, 0, 0.004, 0.0055);
    }
  }

  // --- Whisper-thin ink whiskers for rabbit & otter ----------------------
  if (species === "rabbit" || species === "otter") {
    const [muzzleY, muzzleZ, muzzleRadius] = preset.muzzle;
    const whiskerPositions: number[] = [];
    const tipX = muzzleRadius * 2.9 + 0.008;
    const whiskerLevels = [
      { rootDy: 0.0075, rootDz: 0.003, tipDy: 0.011, tipDz: -0.018 },
      { rootDy: 0.0005, rootDz: 0.006, tipDy: 0.001, tipDz: -0.013 },
      { rootDy: -0.0065, rootDz: 0.004, tipDy: -0.011, tipDz: -0.007 },
    ];
    for (const sx of [-1, 1]) {
      for (const level of whiskerLevels) {
        whiskerPositions.push(
          sx * muzzleRadius * 0.76,
          muzzleY + level.rootDy,
          muzzleZ + level.rootDz,
        );
        whiskerPositions.push(
          sx * tipX,
          muzzleY + level.tipDy,
          muzzleZ + level.tipDz,
        );
      }
    }
    const whiskerGeo = trackGeometry(new THREE.BufferGeometry());
    whiskerGeo.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(whiskerPositions, 3),
    );
    const whiskers = new THREE.LineSegments(whiskerGeo, whiskerMat);
    whiskers.name = "muzzle-whiskers";
    whiskers.castShadow = false;
    whiskers.receiveShadow = false;
    head.add(whiskers);
  }

  // =========================================================================
  // Seeded storybook accessories (sunhat / spectacles / satchel)
  // =========================================================================

  // --- Woven straw Beatrix Potter sunhat with terracotta ribbon ----------
  const hatGroup = new THREE.Group();
  hatGroup.name = "accessory-sunhat";
  hatGroup.position.set(0, 0.097, isRabbit ? -0.012 : -0.006);
  hatGroup.rotation.x = isRabbit ? -0.16 : -0.08;
  head.add(hatGroup);

  const brimShape = new THREE.Shape();
  brimShape.absarc(0, 0, 0.112, 0, TAU, false);
  if (isRabbit) {
    // Clean elliptical openings so the tall rabbit ears pass through the brim.
    for (const sx of [-1, 1]) {
      const earHole = new THREE.Path();
      earHole.absellipse(sx * 0.031, -0.008, 0.018, 0.015, 0, TAU, true);
      brimShape.holes.push(earHole);
    }
  }
  const brimGeo = trackGeometry(
    new THREE.ExtrudeGeometry(brimShape, {
      depth: 0.005,
      bevelEnabled: true,
      bevelThickness: 0.0015,
      bevelSize: 0.0015,
      bevelSegments: 2,
      curveSegments: 24,
    }),
  );
  brimGeo.rotateX(-Math.PI / 2);
  brimGeo.translate(0, -0.0025, 0);
  const brimMesh = addMesh(hatGroup, brimGeo, strawMat, 0, 0, 0);
  attachInk(brimMesh, brimGeo, 38);

  const crownGeo = makeLathe(
    [
      [0.069, 0.003],
      [0.068, 0.014],
      [0.062, 0.026],
      [0.052, 0.036],
      [0.036, 0.043],
      [0.017, 0.047],
      [0.001, 0.048],
    ],
    32,
    0.0009,
  );
  const crownMesh = addMesh(hatGroup, crownGeo, strawMat, 0, 0, 0);
  attachInk(crownMesh, crownGeo, 36);

  const ribbonBandGeo = trackGeometry(
    new THREE.TorusGeometry(0.0685, 0.005, 10, 36),
  );
  addMesh(hatGroup, ribbonBandGeo, ribbonAccentMat, 0, 0.013, 0, [
    Math.PI / 2,
    0,
    0,
  ]);
  const ribbonKnotGeo = makeEllipsoid(0.008, 0.006, 0.0045, 0.0005, 18, 10);
  addMesh(hatGroup, ribbonKnotGeo, ribbonAccentMat, -0.048, 0.013, -0.049);
  const ribbonLoopGeo = makeEllipsoid(0.012, 0.0055, 0.0035, 0.0005, 18, 10);
  addMesh(
    hatGroup,
    ribbonLoopGeo,
    ribbonAccentMat,
    -0.06,
    0.014,
    -0.044,
    [0.1, 0.5, 0.16],
  );
  addMesh(
    hatGroup,
    ribbonLoopGeo,
    ribbonAccentMat,
    -0.051,
    0.011,
    -0.061,
    [0.2, -0.5, -0.12],
  );

  // --- Tiny dark-wire round reading spectacles perched on the muzzle ------
  const spectaclesGroup = new THREE.Group();
  spectaclesGroup.name = "accessory-spectacles";
  head.add(spectaclesGroup);
  const [muzzleY, muzzleZ, muzzleRadius] = preset.muzzle;
  const lensRadius = 0.0125;
  const lensSep = Math.min(0.02, Math.max(0.015, muzzleRadius * 0.92));
  const specY = muzzleY + 0.002;
  const specZ = muzzleZ + 0.002;
  const lensGeo = trackGeometry(
    new THREE.TorusGeometry(lensRadius, 0.00125, 8, 24),
  );
  const bridgeRadius = Math.max(0.004, lensSep - lensRadius + 0.0008);
  const bridgeGeo = trackGeometry(
    new THREE.TorusGeometry(bridgeRadius, 0.00115, 8, 14, Math.PI),
  );
  addMesh(spectaclesGroup, lensGeo, wireMat, -lensSep, specY, specZ, undefined, 1, false);
  addMesh(spectaclesGroup, lensGeo, wireMat, lensSep, specY, specZ, undefined, 1, false);
  addMesh(
    spectaclesGroup,
    bridgeGeo,
    wireMat,
    0,
    specY,
    specZ,
    undefined,
    1,
    false,
  );

  // --- Small worn leather crossbody forager satchel -----------------------
  const satchelGroup = new THREE.Group();
  satchelGroup.name = "accessory-satchel";
  torso.add(satchelGroup);

  const satchelProfile = isRabbit ? rabbitWaistProfile : coatProfile;
  const coatRadiusAt = (y: number): number => {
    for (let i = 2; i < satchelProfile.length - 1; i += 1) {
      const [r0, y0] = satchelProfile[i]!;
      const [r1, y1] = satchelProfile[i + 1]!;
      if (y <= y1) {
        const span = Math.max(1e-5, y1 - y0);
        const tValue = clamp01((y - y0) / span);
        return r0 + (r1 - r0) * tValue;
      }
    }
    return satchelProfile[satchelProfile.length - 1]![0];
  };

  const strapPoints: THREE.Vector3[] = [];
  const strapSamples = 30;
  const strapCenterY = isRabbit ? 0.086 : 0.108;
  const strapSpan = isRabbit ? 0.056 : 0.057;
  for (let i = 0; i < strapSamples; i += 1) {
    const angle = (i / strapSamples) * TAU;
    const y = strapCenterY - strapSpan * Math.cos(angle - 1.22);
    const r = coatRadiusAt(y) + 0.007;
    strapPoints.push(
      new THREE.Vector3(Math.sin(angle) * r, y, Math.cos(angle) * r),
    );
  }
  const strapCurve = new THREE.CatmullRomCurve3(
    strapPoints,
    true,
    "centripetal",
  );
  const strapGeo = trackGeometry(
    new THREE.TubeGeometry(strapCurve, 64, 0.0038, 8, true),
  );
  addMesh(satchelGroup, strapGeo, strapMat, 0, 0, 0);

  const bagGroup = new THREE.Group();
  bagGroup.name = "satchel-bag";
  if (isRabbit) bagGroup.position.set(0.06, 0.016, 0.036);
  else bagGroup.position.set(0.078, 0.036, 0.052);
  bagGroup.rotation.y = 0.95;
  satchelGroup.add(bagGroup);
  const bagBodyGeo = makeBox(0.042, 0.044, 0.018, 0.0016);
  const bagBodyMesh = addMesh(bagGroup, bagBodyGeo, leatherMat, 0, 0, 0);
  attachInk(bagBodyMesh, bagBodyGeo, 34);
  const bagFlapGeo = makeBox(0.044, 0.021, 0.02, 0.0012);
  const bagFlapMesh = addMesh(
    bagGroup,
    bagFlapGeo,
    leatherFlapMat,
    0,
    0.014,
    0.002,
    [0.12, 0, 0],
  );
  attachInk(bagFlapMesh, bagFlapGeo, 34);
  const bagBuckleGeo = makeEllipsoid(0.0055, 0.0055, 0.003, 0.0004, 16, 10);
  addMesh(
    bagGroup,
    bagBuckleGeo,
    brassMat,
    0,
    0.006,
    0.014,
    undefined,
    1,
    false,
  );

  // --- Slender, slightly longer arms with tapered sleeves curving forward --
  const sleeveGeo = makeLathe(
    [
      [0.001, -0.112],
      [0.0155, -0.108],
      [0.0175, -0.08],
      [0.021, -0.046],
      [0.025, -0.018],
      [0.024, 0.002],
      [0.001, 0.004],
    ],
    24,
    0.0008,
  );
  {
    const sleevePos = sleeveGeo.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < sleevePos.count; i += 1) {
      const y = sleevePos.getY(i);
      const t = clamp01(-y / 0.112);
      sleevePos.setZ(i, sleevePos.getZ(i) + t * t * 0.013);
    }
    sleevePos.needsUpdate = true;
    sleeveGeo.computeVertexNormals();
    sleeveGeo.computeBoundingSphere();
  }
  const cuffGeo = makeTorus(0.0175, 0.0042, 10, 32);
  const pawGeo = makeEllipsoid(0.0155, 0.0145, 0.0195, 0.0008, 24, 14);

  // Center Hare arm kit: rolled cream linen sleeve, bare ochre forearm/hand.
  const rabbitArmKit = isRabbit
    ? (() => {
        const upperSleeveGeo = makeLathe(
          [
            [0.001, -0.078],
            [0.015, -0.075],
            [0.0185, -0.055],
            [0.0205, -0.03],
            [0.021, -0.006],
            [0.016, 0.004],
            [0.001, 0.006],
          ],
          24,
          0.0007,
        );
        const sleevePos = upperSleeveGeo.getAttribute(
          "position",
        ) as THREE.BufferAttribute;
        for (let i = 0; i < sleevePos.count; i += 1) {
          const y = sleevePos.getY(i);
          const t = clamp01(-y / 0.078);
          sleevePos.setZ(i, sleevePos.getZ(i) + t * t * 0.008);
        }
        sleevePos.needsUpdate = true;
        upperSleeveGeo.computeVertexNormals();
        upperSleeveGeo.computeBoundingSphere();

        const elbowCuffGeo = makeTorus(0.0175, 0.0042, 10, 32);
        const forearmGeo = makeLathe(
          [
            [0.001, -0.148],
            [0.011, -0.145],
            [0.0125, -0.124],
            [0.0138, -0.1],
            [0.015, -0.078],
            [0.014, -0.068],
            [0.001, -0.064],
          ],
          24,
          0.0006,
        );
        const forearmPos = forearmGeo.getAttribute(
          "position",
        ) as THREE.BufferAttribute;
        for (let i = 0; i < forearmPos.count; i += 1) {
          const y = forearmPos.getY(i);
          const t = clamp01(-y / 0.148);
          forearmPos.setZ(i, forearmPos.getZ(i) + t * t * 0.014);
        }
        forearmPos.needsUpdate = true;
        forearmGeo.computeVertexNormals();
        forearmGeo.computeBoundingSphere();

        const handGeo = makeEllipsoid(0.0125, 0.015, 0.0175, 0.0008, 24, 14);
        return { upperSleeveGeo, elbowCuffGeo, forearmGeo, handGeo };
      })()
    : null;

  const shoulderY = isRabbit ? RABBIT_SHOULDER_Y : 0.152;
  const shoulderLeftZ = isRabbit ? -0.16 : SHOULDER_LEFT_Z;
  const shoulderRightZ = isRabbit ? 0.16 : SHOULDER_RIGHT_Z;

  const leftShoulderPivot = new THREE.Group();
  leftShoulderPivot.name = "leftShoulderPivot";
  leftShoulderPivot.position.set(-preset.shoulderX, shoulderY, 0.004);
  leftShoulderPivot.rotation.set(SHOULDER_BASE_X, 0, shoulderLeftZ);
  torso.add(leftShoulderPivot);

  const leftArm = new THREE.Group();
  leftArm.name = "leftArm";
  leftShoulderPivot.add(leftArm);
  if (rabbitArmKit) {
    addMesh(leftArm, rabbitArmKit.upperSleeveGeo, rabbitShirtMat, 0, 0, 0);
    addMesh(
      leftArm,
      rabbitArmKit.elbowCuffGeo,
      rabbitCreamRollMat,
      0,
      -0.073,
      0.007,
      [Math.PI / 2, 0, 0],
    );
    addMesh(leftArm, rabbitArmKit.forearmGeo, pawMat, 0, 0, 0);
    addMesh(leftArm, rabbitArmKit.handGeo, pawMat, 0, -0.153, 0.016);
  } else {
    addMesh(leftArm, sleeveGeo, coatMat, 0, 0, 0);
    addMesh(
      leftArm,
      cuffGeo,
      creamMat,
      0,
      -0.105,
      0.012,
      [Math.PI / 2, 0, 0],
    );
    addMesh(leftArm, pawGeo, pawMat, 0, -0.12, 0.0155);
  }

  const leftHandAnchor = new THREE.Group();
  leftHandAnchor.name = "leftHandAnchor";
  leftHandAnchor.position.set(
    0,
    isRabbit ? -0.158 : -0.126,
    isRabbit ? 0.017 : 0.0155,
  );
  leftArm.add(leftHandAnchor);

  const rightShoulderPivot = new THREE.Group();
  rightShoulderPivot.name = "rightShoulderPivot";
  rightShoulderPivot.position.set(preset.shoulderX, shoulderY, 0.004);
  rightShoulderPivot.rotation.set(SHOULDER_BASE_X, 0, shoulderRightZ);
  torso.add(rightShoulderPivot);

  const rightArm = new THREE.Group();
  rightArm.name = "rightArm";
  rightShoulderPivot.add(rightArm);
  if (rabbitArmKit) {
    addMesh(rightArm, rabbitArmKit.upperSleeveGeo, rabbitShirtMat, 0, 0, 0);
    addMesh(
      rightArm,
      rabbitArmKit.elbowCuffGeo,
      rabbitCreamRollMat,
      0,
      -0.073,
      0.007,
      [Math.PI / 2, 0, 0],
    );
    addMesh(rightArm, rabbitArmKit.forearmGeo, pawMat, 0, 0, 0);
    addMesh(rightArm, rabbitArmKit.handGeo, pawMat, 0, -0.153, 0.016);
  } else {
    addMesh(rightArm, sleeveGeo, coatMat, 0, 0, 0);
    addMesh(
      rightArm,
      cuffGeo,
      creamMat,
      0,
      -0.105,
      0.012,
      [Math.PI / 2, 0, 0],
    );
    addMesh(rightArm, pawGeo, pawMat, 0, -0.12, 0.0155);
  }

  const rightHandAnchor = new THREE.Group();
  rightHandAnchor.name = "rightHandAnchor";
  rightHandAnchor.position.set(
    0,
    isRabbit ? -0.158 : -0.126,
    isRabbit ? 0.017 : 0.0155,
  );
  rightArm.add(rightHandAnchor);

  // --- Two-handed carry anchor --------------------------------------------
  const carryAnchor = new THREE.Group();
  carryAnchor.name = "carryAnchor";
  carryAnchor.position.set(CARRY_ANCHOR_X, CARRY_ANCHOR_Y, CARRY_ANCHOR_Z);
  torso.add(carryAnchor);

  // --- Legs: Center Hare rolled trousers + bare hind-feet / legacy boots --
  const legGeo = makeLathe(
    [
      [0.001, -0.139],
      [0.0155, -0.136],
      [0.017, -0.114],
      [0.02, -0.082],
      [0.0235, -0.048],
      [0.026, -0.016],
      [0.027, 0.004],
      [0.001, 0.01],
    ],
    24,
    0.0009,
  );
  const bootGeo = makeEllipsoid(0.024, 0.021, 0.034, 0.001, 24, 14);
  const bootCuffGeo = makeTorus(0.0185, 0.0042, 10, 32);

  const rabbitLegKit = isRabbit
    ? (() => {
        const trouserGeo = makeLathe(
          [
            [0.001, -0.167],
            [0.019, -0.167],
            [0.022, -0.165],
            [0.022, -0.145],
            [0.024, -0.116],
            [0.027, -0.083],
            [0.0305, -0.047],
            [0.0325, -0.016],
            [0.033, 0.002],
            [0.024, 0.005],
            [0.001, 0.006],
          ],
          24,
          0.0009,
        );
        const trouserCuffGeo = makeTorus(0.0215, 0.005, 10, 32);
        const ankleGeo = makeLathe(
          [
            [0.001, -0.224],
            [0.0115, -0.222],
            [0.014, -0.216],
            [0.014, -0.19],
            [0.014, -0.168],
            [0.0145, -0.158],
            [0.001, -0.15],
          ],
          24,
          0.0006,
        );
        const footGeo = makeEllipsoid(0.021, 0.017, 0.039, 0.0008, 24, 14);
        const footPos = footGeo.getAttribute(
          "position",
        ) as THREE.BufferAttribute;
        for (let i = 0; i < footPos.count; i += 1) {
          if (footPos.getY(i) < -0.013) footPos.setY(i, -0.013);
        }
        footPos.needsUpdate = true;
        footGeo.computeVertexNormals();
        footGeo.computeBoundingSphere();
        const toePadGeo = makeEllipsoid(0.0145, 0.009, 0.0145, 0.0006, 24, 12);
        const toePadPos = toePadGeo.getAttribute(
          "position",
        ) as THREE.BufferAttribute;
        for (let i = 0; i < toePadPos.count; i += 1) {
          if (toePadPos.getY(i) < -0.0082) toePadPos.setY(i, -0.0082);
        }
        toePadPos.needsUpdate = true;
        toePadGeo.computeVertexNormals();
        toePadGeo.computeBoundingSphere();
        return {
          trouserGeo,
          trouserCuffGeo,
          ankleGeo,
          footGeo,
          toePadGeo,
        };
      })()
    : null;

  const leftHipPivot = new THREE.Group();
  leftHipPivot.name = "leftHipPivot";
  leftHipPivot.position.set(
    isRabbit ? -0.038 : -0.036,
    isRabbit ? 0 : -0.005,
    0,
  );
  hips.add(leftHipPivot);
  const leftLeg = new THREE.Group();
  leftLeg.name = "leftLeg";
  leftHipPivot.add(leftLeg);
  if (rabbitLegKit) {
    addMesh(leftLeg, rabbitLegKit.trouserGeo, rabbitTrouserMat, 0, 0, 0);
    addMesh(
      leftLeg,
      rabbitLegKit.trouserCuffGeo,
      rabbitTrouserCuffMat,
      0,
      -0.163,
      0.001,
      [Math.PI / 2, 0, 0],
    );
    addMesh(leftLeg, rabbitLegKit.ankleGeo, pawMat, 0, 0, 0.004);
    addMesh(leftLeg, rabbitLegKit.footGeo, pawMat, 0, -0.222, 0.028);
    addMesh(leftLeg, rabbitLegKit.toePadGeo, pawMat, 0, -0.226, 0.052);
  } else {
    addMesh(leftLeg, legGeo, pawMat, 0, 0, 0);
    addMesh(leftLeg, bootGeo, bootMat, 0, -0.137, 0.009);
    addMesh(
      leftLeg,
      bootCuffGeo,
      bootCuffMat,
      0,
      -0.113,
      0.002,
      [Math.PI / 2, 0, 0],
    );
  }

  const rightHipPivot = new THREE.Group();
  rightHipPivot.name = "rightHipPivot";
  rightHipPivot.position.set(
    isRabbit ? 0.038 : 0.036,
    isRabbit ? 0 : -0.005,
    0,
  );
  hips.add(rightHipPivot);
  const rightLeg = new THREE.Group();
  rightLeg.name = "rightLeg";
  rightHipPivot.add(rightLeg);
  if (rabbitLegKit) {
    addMesh(rightLeg, rabbitLegKit.trouserGeo, rabbitTrouserMat, 0, 0, 0);
    addMesh(
      rightLeg,
      rabbitLegKit.trouserCuffGeo,
      rabbitTrouserCuffMat,
      0,
      -0.163,
      0.001,
      [Math.PI / 2, 0, 0],
    );
    addMesh(rightLeg, rabbitLegKit.ankleGeo, pawMat, 0, 0, 0.004);
    addMesh(rightLeg, rabbitLegKit.footGeo, pawMat, 0, -0.222, 0.028);
    addMesh(rightLeg, rabbitLegKit.toePadGeo, pawMat, 0, -0.226, 0.052);
  } else {
    addMesh(rightLeg, legGeo, pawMat, 0, 0, 0);
    addMesh(rightLeg, bootGeo, bootMat, 0, -0.137, 0.009);
    addMesh(
      rightLeg,
      bootCuffGeo,
      bootCuffMat,
      0,
      -0.113,
      0.002,
      [Math.PI / 2, 0, 0],
    );
  }

  // =========================================================================
  // Held props
  // =========================================================================

  // --- Woven wicker basket brimming with carrots --------------------------
  const basketGroup = new THREE.Group();
  basketGroup.name = "prop-basket";
  basketGroup.scale.setScalar(0.94);
  carryAnchor.add(basketGroup);

  const basketBowlGeo = makeLathe(
    [
      [0.002, -0.11],
      [0.032, -0.109],
      [0.047, -0.1],
      [0.059, -0.084],
      [0.069, -0.064],
      [0.076, -0.048],
      [0.079, -0.04],
    ],
    28,
    0.0012,
  );
  const basketBowlMesh = addMesh(
    basketGroup,
    basketBowlGeo,
    wickerMat,
    0,
    0,
    0,
  );
  attachInk(basketBowlMesh, basketBowlGeo, 32);

  const basketRimGeo = makeLathe(
    [
      [0.077, -0.046],
      [0.081, -0.043],
      [0.081, -0.038],
      [0.077, -0.035],
    ],
    28,
    0.0007,
  );
  const basketRimMesh = addMesh(
    basketGroup,
    basketRimGeo,
    wickerMat,
    0,
    0,
    0,
  );
  attachInk(basketRimMesh, basketRimGeo, 32);

  const basketBandGeo = makeTorus(0.061, 0.0045, 10, 32);
  addMesh(basketGroup, basketBandGeo, wickerMat, 0, -0.078, 0, [
    Math.PI / 2,
    0,
    0,
  ]);

  const basketHandleGeo = makeTorus(0.064, 0.0065, 10, 32, Math.PI);
  addMesh(basketGroup, basketHandleGeo, wickerMat, 0, -0.04, 0);

  const carrotGeo = makeLathe(
    [
      [0.002, 0],
      [0.007, 0.014],
      [0.011, 0.032],
      [0.014, 0.052],
      [0.015, 0.066],
      [0.011, 0.078],
    ],
    24,
    0.0008,
  );
  const leafGeo = makeEllipsoid(0.008, 0.028, 0.005, 0.0008, 24, 10);
  const carrotSpecs: Array<{
    pos: readonly [number, number, number];
    rot: readonly [number, number, number];
    scale: number;
  }> = [
    { pos: [-0.03, -0.066, -0.012], rot: [-0.12, 0, 0.18], scale: 1 },
    { pos: [0.028, -0.07, -0.01], rot: [-0.15, 0.2, -0.22], scale: 0.95 },
    { pos: [-0.006, -0.06, 0.026], rot: [0.2, -0.1, 0.1], scale: 1.05 },
    { pos: [0.034, -0.064, 0.028], rot: [0.18, 0.3, -0.26], scale: 0.92 },
  ];
  for (const spec of carrotSpecs) {
    const carrot = addMesh(
      basketGroup,
      carrotGeo,
      carrotMat,
      spec.pos[0],
      spec.pos[1],
      spec.pos[2],
      spec.rot,
      spec.scale,
    );
    addMesh(
      carrot,
      leafGeo,
      greensMat,
      0.002,
      0.088,
      0,
      [0.18, 0, 0.35],
      [0.9, 0.95, 0.9],
    );
    addMesh(
      carrot,
      leafGeo,
      greensMat,
      -0.006,
      0.084,
      0.003,
      [-0.22, 0, -0.42],
      [0.78, 0.8, 0.78],
    );
    addMesh(
      carrot,
      leafGeo,
      greensMat,
      0.006,
      0.081,
      -0.004,
      [0.3, 0.3, 0.1],
      [0.7, 0.72, 0.7],
    );
  }

  // --- Iron & brass handheld lantern with honey glass ---------------------
  const lanternGroup = new THREE.Group();
  lanternGroup.name = "prop-lantern";
  lanternGroup.position.set(0, -0.01, 0.012);
  rightHandAnchor.add(lanternGroup);

  const lanternRingGeo = makeTorus(0.016, 0.004, 10, 32);
  addMesh(lanternGroup, lanternRingGeo, lanternIronMat, 0, 0.008, 0);

  const lanternRoofGeo = makeCone(0.026, 0.024, 24, 0.0007);
  const lanternRoofMesh = addMesh(
    lanternGroup,
    lanternRoofGeo,
    brassMat,
    0,
    -0.024,
    0,
  );
  attachInk(lanternRoofMesh, lanternRoofGeo, 32);

  const lanternTopPlateGeo = makeCylinder(0.022, 0.02, 0.008, 24, 0.0007);
  const lanternTopPlateMesh = addMesh(
    lanternGroup,
    lanternTopPlateGeo,
    lanternIronMat,
    0,
    -0.038,
    0,
  );
  attachInk(lanternTopPlateMesh, lanternTopPlateGeo, 32);

  const lanternGlassGeo = makeEllipsoid(0.02, 0.027, 0.02, 0.0008, 24, 16);
  addMesh(
    lanternGroup,
    lanternGlassGeo,
    lanternGlassMat,
    0,
    -0.058,
    0,
    undefined,
    undefined,
    false,
  );

  const lanternPostGeo = makeCylinder(0.0028, 0.0028, 0.052, 24, 0.0004);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addMesh(
        lanternGroup,
        lanternPostGeo,
        lanternIronMat,
        sx * 0.018,
        -0.058,
        sz * 0.018,
        undefined,
        undefined,
        false,
      );
    }
  }

  const lanternBandGeo = makeTorus(0.021, 0.0035, 10, 32);
  addMesh(lanternGroup, lanternBandGeo, brassMat, 0, -0.058, 0, [
    Math.PI / 2,
    0,
    0,
  ]);

  const lanternBaseGeo = makeCylinder(0.022, 0.023, 0.009, 24, 0.0007);
  const lanternBaseMesh = addMesh(
    lanternGroup,
    lanternBaseGeo,
    brassMat,
    0,
    -0.086,
    0,
  );
  attachInk(lanternBaseMesh, lanternBaseGeo, 32);

  const lanternFinialGeo = makeEllipsoid(0.007, 0.006, 0.007, 0.0004, 24, 12);
  addMesh(lanternGroup, lanternFinialGeo, lanternIronMat, 0, -0.094, 0);

  // --- Two bound oak planks resting over the right shoulder ---------------
  const timberGroup = new THREE.Group();
  timberGroup.name = "prop-timber";
  timberGroup.position.set(0.088, 0.176, -0.045);
  timberGroup.rotation.set(0, 0.03, -0.08);
  torso.add(timberGroup);

  const plankOneGeo = makeBox(0.048, 0.026, 0.24, 0.002);
  const plankOneMesh = addMesh(
    timberGroup,
    plankOneGeo,
    timberMat,
    0.026,
    0.002,
    0,
    [0, 0.02, -0.03],
  );
  attachInk(plankOneMesh, plankOneGeo, 32);

  const plankTwoGeo = makeBox(0.044, 0.024, 0.21, 0.0018);
  const plankTwoMesh = addMesh(
    timberGroup,
    plankTwoGeo,
    timberMat,
    -0.024,
    0.006,
    0.015,
    [-0.02, -0.03, 0.04],
  );
  attachInk(plankTwoMesh, plankTwoGeo, 32);

  const ropeBindGeo = makeTorus(0.044, 0.0055, 10, 32);
  addMesh(
    timberGroup,
    ropeBindGeo,
    ropeMat,
    0,
    0.004,
    -0.04,
    undefined,
    [1.15, 0.52, 1],
  );
  addMesh(
    timberGroup,
    ropeBindGeo,
    ropeMat,
    0,
    0.004,
    0.04,
    undefined,
    [1.15, 0.52, 1],
  );

  // =========================================================================
  // Optional studio meadow / cobble vignette base
  // =========================================================================
  if (includeBase) {
    const baseGroup = new THREE.Group();
    baseGroup.name = "studio-base";
    root.add(baseGroup);

    const meadowMat = providedKit
      ? providedKit.grass
      : makeMat("#a9bf78", {
          hatchStrength: 0.1,
          wetEdgeStrength: 0.3,
          surfaceStyle: "meadow",
        });
    const cobbleMat = providedKit
      ? providedKit.apron
      : makeMat("#c8bea8", { hatchStrength: 0.2, surfaceStyle: "stone" });
    const tuftMat = providedKit
      ? providedKit.sage
      : makeMat("#8fa56b", { hatchStrength: 0.16 });

    const plinthGeo = trackGeometry(
      new THREE.CylinderGeometry(0.335, 0.35, 0.04, 32, 2),
    );
    wobbleGeometry(plinthGeo, {
      amplitude: 0.0022,
      frequency: organicFreq(0.7),
      seed: nextSeed(),
    });
    const plinth = addMesh(baseGroup, plinthGeo, meadowMat, 0, -0.02, 0);
    plinth.castShadow = false;

    const pebbleGeo = makeEllipsoid(0.024, 0.009, 0.017, 0.0014, 24, 12);
    const pebbleSpecs: Array<{
      pos: readonly [number, number, number];
      scale: number;
      rotY: number;
    }> = [
      { pos: [0.02, 0.006, 0.17], scale: 1.05, rotY: 0.2 },
      { pos: [-0.03, 0.006, 0.24], scale: 0.88, rotY: -0.4 },
      { pos: [0.08, 0.006, 0.27], scale: 0.72, rotY: 0.7 },
      { pos: [-0.2, 0.006, 0.14], scale: 0.82, rotY: -0.15 },
      { pos: [0.23, 0.006, -0.1], scale: 0.76, rotY: 0.55 },
      { pos: [-0.14, 0.006, -0.23], scale: 0.68, rotY: -0.6 },
    ];
    for (const spec of pebbleSpecs) {
      const pebble = addMesh(
        baseGroup,
        pebbleGeo,
        cobbleMat,
        spec.pos[0],
        spec.pos[1],
        spec.pos[2],
        [0, spec.rotY, 0],
        [spec.scale, spec.scale, spec.scale],
      );
      pebble.castShadow = false;
    }

    const bladeGeo = makeEllipsoid(0.01, 0.027, 0.006, 0.0012, 24, 12);
    const tuftCount = 8;
    for (let i = 0; i < tuftCount; i += 1) {
      const angle = (i / tuftCount) * Math.PI * 2 + nextSeed() * 0.2;
      const radius = 0.285 + ((nextSeed() % 100) / 100) * 0.032;
      const baseX = Math.cos(angle) * radius;
      const baseZ = Math.sin(angle) * radius;
      const tuft = new THREE.Group();
      tuft.position.set(baseX, 0.02, baseZ);
      tuft.rotation.y = -angle + Math.PI / 2;
      baseGroup.add(tuft);
      addMesh(
        tuft,
        bladeGeo,
        tuftMat,
        0,
        0,
        0.008,
        [0.28, 0, 0.18],
        [1, 1, 1],
        false,
      );
      addMesh(
        tuft,
        bladeGeo,
        tuftMat,
        -0.011,
        0,
        -0.004,
        [-0.2, 0.3, -0.32],
        [0.82, 0.86, 0.82],
        false,
      );
      addMesh(
        tuft,
        bladeGeo,
        tuftMat,
        0.01,
        0,
        -0.006,
        [-0.12, -0.25, 0.4],
        [0.72, 0.74, 0.72],
        false,
      );
    }
  }

  // =========================================================================
  // Animation & props
  // =========================================================================
  let currentAnim: CritterAnimState = options.initialAnim ?? "idle";
  let currentProp: CritterPropKind = options.initialProp ?? "none";
  let currentAccessory: CritterAccessoryKind =
    options.initialAccessory ?? resolveDefaultAccessory(seed);
  let earTwitchLeft = 0;
  let earTwitchRight = 0;
  let loadedGlb: LoadedGlbCritter | null = null;
  let disposed = false;
  let lastElapsed = 0;
  let lastDusk = 0;
  const breezeOffset = ((seed % 97) / 97) * TAU;

  // Animation-workshop state (blended locomotion, weight, gaze, lift, gesture).
  const workshopControls = createCritterWorkshopControls({ weight: 0.25 });
  const workshopFrame = createCritterWorkshopFrame();
  const gesturePose = createCritterGesturePose();
  let currentGesture: CritterGesture = "none";
  let gestureProgress: number | null = null;
  let propLiftTransition = currentProp === "none" ? 0 : 1;
  let animClock = 0;
  let gestureClock = 0;

  // Base local transforms of the held props so workshop lift offsets can be
  // added/removed every frame without accumulating.
  const basketBase = new THREE.Vector3();
  const lanternBase = new THREE.Vector3();
  const timberBase = new THREE.Vector3();
  let propBasesReady = false;
  const capturePropBases = (): void => {
    basketBase.copy(basketGroup.position);
    lanternBase.copy(lanternGroup.position);
    timberBase.copy(timberGroup.position);
    propBasesReady = true;
  };

  const applyPropWorkshopOffsets = (): void => {
    if (!propBasesReady) return;
    const drop = -(1 - workshopFrame.propGroundBlend) * 0.04;
    const lift =
      workshopFrame.propHoist * 0.55 +
      workshopFrame.propArc * 0.025 +
      drop;
    const tilt = workshopFrame.propTilt * 0.45;
    basketGroup.position.copy(basketBase);
    lanternGroup.position.copy(lanternBase);
    timberGroup.position.copy(timberBase);
    basketGroup.rotation.x = 0;
    timberGroup.rotation.x = 0;
    if (currentProp === "basket") {
      basketGroup.position.y += lift;
      basketGroup.rotation.x = tilt;
    } else if (currentProp === "lantern") {
      lanternGroup.position.y += workshopFrame.propHoist * 0.35 + drop;
      lanternGroup.rotation.x += tilt * 0.4;
      lanternGroup.rotation.z += -tilt * 0.2;
    } else if (currentProp === "timber") {
      timberGroup.position.y += lift;
      timberGroup.rotation.x = tilt;
    }
  };

  const setAnim = (state: CritterAnimState): void => {
    currentAnim = state;
  };

  const setProp = (prop: CritterPropKind): void => {
    if (prop !== currentProp) {
      propLiftTransition = 0;
    }
    currentProp = prop;
    basketGroup.visible = prop === "basket";
    lanternGroup.visible = prop === "lantern";
    timberGroup.visible = prop === "timber";
    glowMesh.visible = prop === "lantern";
  };

  const setAccessory = (accessory: CritterAccessoryKind): void => {
    currentAccessory = accessory;
    hatGroup.visible = accessory === "sunhat";
    spectaclesGroup.visible = accessory === "spectacles";
    satchelGroup.visible = accessory === "satchel";
  };

  const setWorkshop = (controls: Partial<CritterWorkshopControls>): void => {
    normalizeCritterWorkshopControls(controls, workshopControls);
    loadedGlb?.setWorkshop?.(controls);
  };

  const getWorkshop = (): Readonly<CritterWorkshopControls> =>
    workshopControls;

  const setGesture = (
    gesture: CritterGesture,
    progress?: number,
  ): void => {
    currentGesture = gesture;
    gestureProgress =
      typeof progress === "number" && Number.isFinite(progress)
        ? clamp01(progress)
        : null;
    loadedGlb?.setGesture?.(gesture, progress);
  };

  const getGesture = (): CritterGesture => currentGesture;

  setProp(currentProp);
  setAnim(currentAnim);
  setAccessory(currentAccessory);
  capturePropBases();

  const updateLanternGlow = (t: number, dusk: number): void => {
    // Honey glass glow responds to dusk, with a soft candle flicker.
    const flicker = 1 + Math.sin(t * 2.1) * 0.04;
    lanternGlassMat.emissiveIntensity = (0.22 + dusk * 2.55) * flicker;

    // Warm candlelight ground bounce brightens smoothly as dusk deepens.
    if (currentProp === "lantern") {
      const glowPulse = 1 + Math.sin(t * 1.7 + 0.6) * 0.06;
      glowMat.opacity = (0.1 + dusk * 0.62) * glowPulse;
      const glowScale = 0.92 + dusk * 0.24;
      glowMesh.scale.set(1.05 * glowScale, 1, 1.18 * glowScale);
    } else {
      glowMat.opacity = 0;
    }
  };

  const update = (
    elapsedInput: number,
    dtInput: number,
    duskFactorInput: number,
  ): void => {
    const rawT = Number.isFinite(elapsedInput) ? elapsedInput : 0;
    const dt = Number.isFinite(dtInput)
      ? Math.min(Math.max(dtInput, 0), 0.1)
      : 0;
    const dusk = Number.isFinite(duskFactorInput)
      ? clamp01(duskFactorInput)
      : 0;
    const effectiveSpeed = workshopControls.playing
      ? workshopControls.speed
      : 0;
    const animDt = dt * effectiveSpeed;
    animClock += animDt;
    gestureClock += animDt;
    const t = animClock;

    lastElapsed = rawT;
    lastDusk = dusk;

    if (currentProp !== "none") {
      const liftRate = 2.2 - workshopControls.weight * 0.9;
      propLiftTransition = Math.min(
        1,
        propLiftTransition + animDt * liftRate,
      );
    } else {
      propLiftTransition = 0;
    }
    evaluateLocomotionWorkshop(
      workshopControls,
      currentAnim === "walk" ||
        currentAnim === "carry" ||
        currentAnim === "celebrate",
      t * 6,
      0,
      workshopFrame,
    );
    evaluateGaze(workshopControls, 1, workshopFrame);
    evaluatePropLift(
      propLiftTransition,
      workshopControls.propLift,
      workshopFrame,
      workshopControls.weight,
    );
    const autoProgress =
      gestureProgress ?? 0.5 + 0.5 * Math.sin(gestureClock * 1.55);
    evaluateCritterGesture(
      currentGesture,
      autoProgress,
      gestureClock,
      gesturePose,
    );

    if (loadedGlb) {
      loadedGlb.updatePose(currentAnim, currentProp, rawT, dusk);
      lanternGroup.rotation.set(0, 0, 0);
      applyPropWorkshopOffsets();
      updateLanternGlow(t, dusk);
      return;
    }

    // Reset all animated pivots to their neutral bind pose (no allocations).
    hips.position.set(0, hipsBaseY, 0);
    hips.rotation.set(0, 0, 0);
    torso.position.set(0, 0, 0);
    torso.rotation.set(0, 0, 0);
    headPivot.rotation.set(0, 0, 0);
    head.rotation.set(0, 0, 0);
    leftEarPivot.rotation.set(
      earLeftBase.x,
      earLeftBase.y,
      earLeftBase.z,
    );
    rightEarPivot.rotation.set(
      earRightBase.x,
      earRightBase.y,
      earRightBase.z,
    );
    leftShoulderPivot.rotation.set(
      SHOULDER_BASE_X,
      0,
      shoulderLeftZ,
    );
    rightShoulderPivot.rotation.set(
      SHOULDER_BASE_X,
      0,
      shoulderRightZ,
    );
    coatTail.rotation.set(0, 0, 0);
    tail.rotation.set(0, 0, 0);
    leftHipPivot.rotation.set(0, 0, 0);
    rightHipPivot.rotation.set(0, 0, 0);
    carryAnchor.position.set(CARRY_ANCHOR_X, CARRY_ANCHOR_Y, CARRY_ANCHOR_Z);
    carryAnchor.rotation.set(0, 0, 0);
    lanternGroup.rotation.set(0, 0, 0);

    if (currentAnim === "idle") {
      const breath = Math.sin(t * 1.5) * 0.0022 + Math.sin(t * 0.65) * 0.0008;
      torso.position.y = breath;
      hips.position.y = hipsBaseY + Math.sin(t * 0.7) * 0.0012;
      torso.rotation.x = Math.sin(t * 0.8) * 0.012;
      torso.rotation.z = Math.sin(t * 0.5) * 0.008;

      headPivot.rotation.x = Math.sin(t * 0.72 + 0.4) * 0.028;
      headPivot.rotation.y =
        Math.sin(t * 0.48) * 0.15 + Math.sin(t * 0.21 + 1.1) * 0.05;
      headPivot.rotation.z = Math.sin(t * 0.38) * 0.02;
      head.rotation.y = Math.sin(t * 0.35 + 0.6) * 0.04;

      const twitchTargetLeft =
        Math.pow(Math.max(0, Math.sin(t * 1.05 + 0.35)), 18) * 0.28;
      const twitchTargetRight =
        Math.pow(Math.max(0, Math.sin(t * 0.95 + 2.45)), 18) * 0.24;
      const ease = 1 - Math.exp(-dt * 14);
      earTwitchLeft += (twitchTargetLeft - earTwitchLeft) * ease;
      earTwitchRight += (twitchTargetRight - earTwitchRight) * ease;

      leftEarPivot.rotation.x =
        earLeftBase.x + Math.sin(t * 1.4 + 0.3) * 0.015 - earTwitchLeft * 0.12;
      leftEarPivot.rotation.z =
        earLeftBase.z + Math.sin(t * 1.1) * 0.01 + earTwitchLeft * 0.22;
      rightEarPivot.rotation.x =
        earRightBase.x + earTwitchRight * 0.14;
      rightEarPivot.rotation.z =
        earRightBase.z -
        Math.sin(t * 1.2 + 0.5) * 0.012 -
        earTwitchRight * 0.18;

      coatTail.rotation.x = Math.sin(t * 1.0) * 0.02;
      coatTail.rotation.z = Math.sin(t * 1.25) * 0.018;
      tail.rotation.y = Math.sin(t * 1.9) * 0.14;
      tail.rotation.x = Math.sin(t * 0.9) * 0.04;

      if (currentProp === "basket") {
        const cradle = Math.sin(t * 1.5) * 0.02;
        leftShoulderPivot.rotation.x = -1.08 + cradle;
        rightShoulderPivot.rotation.x = -1.08 - cradle;
        leftShoulderPivot.rotation.z = 0.4;
        rightShoulderPivot.rotation.z = -0.4;
      } else if (currentProp === "lantern") {
        leftShoulderPivot.rotation.x = 0.05 + Math.sin(t * 1.5) * 0.025;
        leftShoulderPivot.rotation.z = shoulderLeftZ;
        rightShoulderPivot.rotation.x = -0.72 + Math.sin(t * 1.5) * 0.03;
        rightShoulderPivot.rotation.z = 0.16;
      } else {
        const sway = Math.sin(t * 1.2) * 0.03;
        leftShoulderPivot.rotation.x = 0.05 + sway;
        rightShoulderPivot.rotation.x = 0.05 - sway;
      }
    } else if (currentAnim === "walk") {
      const phase = t * 6.0;
      const stride = Math.sin(phase);
      const bounce = Math.abs(Math.sin(phase));

      hips.position.y = hipsBaseY + bounce * 0.018;
      hips.rotation.z = stride * 0.045;
      hips.rotation.y = stride * 0.055;
      hips.rotation.x = 0.015;
      torso.position.y = Math.sin(phase * 2) * 0.003;
      torso.rotation.x = 0.085 + Math.sin(phase * 2) * 0.014;
      torso.rotation.z = -stride * 0.03;

      leftHipPivot.rotation.x = stride * 0.62;
      rightHipPivot.rotation.x = -stride * 0.62;

      headPivot.rotation.x = -0.03 + Math.sin(phase * 2 + 0.5) * 0.03;
      headPivot.rotation.y = Math.sin(phase) * 0.04;
      headPivot.rotation.z = -stride * 0.025;
      head.rotation.z = stride * 0.02;

      const lag = phase - 0.65;
      leftEarPivot.rotation.x =
        earLeftBase.x + Math.sin(lag * 2) * 0.11;
      leftEarPivot.rotation.z =
        earLeftBase.z + Math.sin(lag) * 0.06;
      rightEarPivot.rotation.x =
        earRightBase.x + Math.sin(lag * 2 + 0.3) * 0.1;
      rightEarPivot.rotation.z =
        earRightBase.z + Math.sin(lag + 0.2) * 0.05;

      coatTail.rotation.x = 0.06 + Math.sin(phase * 2 - 0.6) * 0.07;
      coatTail.rotation.z = Math.sin(phase - 0.3) * 0.05;
      tail.rotation.y = Math.sin(phase * 2) * 0.22;
      tail.rotation.x = Math.sin(phase) * 0.06;

      if (currentProp === "basket") {
        const cradle = Math.sin(phase * 2) * 0.04;
        leftShoulderPivot.rotation.x = -1.05 + cradle;
        rightShoulderPivot.rotation.x = -1.05 - cradle;
        leftShoulderPivot.rotation.z = 0.4;
        rightShoulderPivot.rotation.z = -0.4;
      } else if (currentProp === "lantern") {
        leftShoulderPivot.rotation.x = 0.05 - stride * 0.5;
        rightShoulderPivot.rotation.x =
          -0.75 + Math.sin(phase * 2) * 0.025;
        rightShoulderPivot.rotation.z = 0.16;
      } else if (currentProp === "timber") {
        leftShoulderPivot.rotation.x = 0.05 - stride * 0.52;
        rightShoulderPivot.rotation.x = 0.05 + stride * 0.28;
        rightShoulderPivot.rotation.z = 0.2;
      } else {
        leftShoulderPivot.rotation.x = 0.05 - stride * 0.52;
        rightShoulderPivot.rotation.x = 0.05 + stride * 0.52;
        leftShoulderPivot.rotation.z = shoulderLeftZ;
        rightShoulderPivot.rotation.z = shoulderRightZ;
      }
    } else if (currentAnim === "carry") {
      const phase = t * 5.2;
      const stride = Math.sin(phase);
      const bounce = Math.abs(Math.sin(phase));

      hips.position.y = hipsBaseY + bounce * 0.01;
      hips.rotation.z = stride * 0.025;
      hips.rotation.y = stride * 0.03;
      torso.rotation.x = 0.055 + bounce * 0.01;
      torso.rotation.z = -stride * 0.018;

      leftHipPivot.rotation.x = stride * 0.42;
      rightHipPivot.rotation.x = -stride * 0.42;

      headPivot.rotation.x = Math.sin(phase * 2 + 0.3) * 0.022;
      headPivot.rotation.y = Math.sin(phase) * 0.025;
      leftEarPivot.rotation.x =
        earLeftBase.x + Math.sin(phase * 2 - 0.5) * 0.03;
      leftEarPivot.rotation.z =
        earLeftBase.z + Math.sin(phase - 0.4) * 0.025;
      rightEarPivot.rotation.x =
        earRightBase.x + Math.sin(phase * 2 - 0.2) * 0.028;
      rightEarPivot.rotation.z =
        earRightBase.z + Math.sin(phase - 0.1) * 0.022;

      coatTail.rotation.x = 0.03 + Math.sin(phase * 2 - 0.5) * 0.04;
      coatTail.rotation.z = Math.sin(phase) * 0.03;
      tail.rotation.y = Math.sin(phase) * 0.12;
      tail.rotation.x = Math.sin(phase * 2) * 0.03;

      if (currentProp === "lantern") {
        leftShoulderPivot.rotation.x = 0.05 - stride * 0.26;
        leftShoulderPivot.rotation.z = shoulderLeftZ;
        rightShoulderPivot.rotation.x = -2.05 + Math.sin(phase * 2) * 0.03;
        rightShoulderPivot.rotation.z = 0.12;
      } else if (currentProp === "timber") {
        leftShoulderPivot.rotation.x = 0.05 - stride * 0.28;
        leftShoulderPivot.rotation.z = shoulderLeftZ;
        rightShoulderPivot.rotation.x = -1.25 + Math.sin(phase * 2) * 0.03;
        rightShoulderPivot.rotation.z = -0.3;
      } else {
        const cradle = Math.sin(phase * 2) * 0.025;
        leftShoulderPivot.rotation.x = -1.06 + cradle;
        rightShoulderPivot.rotation.x = -1.06 - cradle;
        leftShoulderPivot.rotation.z = 0.4;
        rightShoulderPivot.rotation.z = -0.4;
      }
    } else if (currentAnim === "chat") {
      const nod = Math.sin(t * 2.9) * 0.055 + Math.sin(t * 4.3 + 0.7) * 0.02;
      torso.position.y = Math.sin(t * 1.5) * 0.002;
      torso.rotation.x = Math.sin(t * 1.4) * 0.02;
      torso.rotation.z = Math.sin(t * 0.9) * 0.035;
      hips.position.y = hipsBaseY + Math.sin(t * 1.2) * 0.003;

      headPivot.rotation.x = nod;
      headPivot.rotation.y =
        Math.sin(t * 1.1) * 0.13 + Math.sin(t * 2.3 + 0.4) * 0.03;
      headPivot.rotation.z = Math.sin(t * 1.7 + 0.5) * 0.05;
      head.rotation.x = Math.sin(t * 2.9 + 0.3) * 0.02;

      const earPerk = 0.5 + 0.5 * Math.sin(t * 1.4);
      leftEarPivot.rotation.x =
        earLeftBase.x - 0.05 * earPerk + Math.sin(t * 3.1) * 0.025;
      leftEarPivot.rotation.z =
        earLeftBase.z - 0.06 * earPerk + Math.sin(t * 2.2 + 0.2) * 0.02;
      rightEarPivot.rotation.x =
        earRightBase.x - 0.04 * earPerk + Math.sin(t * 3.4 + 0.5) * 0.02;
      rightEarPivot.rotation.z =
        earRightBase.z + 0.08 * earPerk - Math.sin(t * 2.5) * 0.02;

      coatTail.rotation.x = Math.sin(t * 1.25) * 0.025;
      coatTail.rotation.z = Math.sin(t * 1.05) * 0.03;
      tail.rotation.y = Math.sin(t * 2.4) * 0.18;

      // Expressive open-handed gesture with the left arm.
      leftShoulderPivot.rotation.x = -0.55 + Math.sin(t * 2.6) * 0.28;
      leftShoulderPivot.rotation.z = -0.8 + Math.sin(t * 2.1) * 0.2;

      if (currentProp === "basket") {
        rightShoulderPivot.rotation.x =
          -0.98 - Math.sin(t * 2.6) * 0.025;
        rightShoulderPivot.rotation.z = -0.4;
      } else if (currentProp === "lantern") {
        rightShoulderPivot.rotation.x = -0.78 + Math.sin(t * 1.5) * 0.03;
        rightShoulderPivot.rotation.z = 0.18;
      } else {
        rightShoulderPivot.rotation.x = 0.05 + Math.sin(t * 2.0 + 0.6) * 0.08;
        rightShoulderPivot.rotation.z = 0.24 + Math.sin(t * 1.6) * 0.03;
      }
    } else if (currentAnim === "harvest") {
      const phase = t * 2.6;
      const dig = Math.abs(Math.sin(phase));

      hips.position.y = hipsBaseY - dig * 0.012;
      hips.rotation.z = Math.sin(phase * 0.5) * 0.02;
      torso.rotation.x = 0.2 + dig * 0.2;
      torso.rotation.z = Math.sin(phase * 0.5) * 0.03;

      headPivot.rotation.x = 0.12 + dig * 0.12;
      headPivot.rotation.y = Math.sin(t * 0.8) * 0.06;
      headPivot.rotation.z = Math.sin(phase * 0.7) * 0.03;

      leftHipPivot.rotation.x = -0.16 - dig * 0.08;
      rightHipPivot.rotation.x = -0.16 - dig * 0.08;

      leftEarPivot.rotation.x =
        earLeftBase.x + Math.sin(phase + 0.4) * 0.055;
      leftEarPivot.rotation.z =
        earLeftBase.z + Math.sin(phase * 0.8) * 0.035;
      rightEarPivot.rotation.x =
        earRightBase.x + Math.sin(phase + 0.9) * 0.05;
      rightEarPivot.rotation.z =
        earRightBase.z - Math.sin(phase * 0.8 + 0.3) * 0.03;

      coatTail.rotation.x = 0.12 + dig * 0.08;
      coatTail.rotation.z = Math.sin(phase * 0.6) * 0.03;
      tail.rotation.y = Math.sin(phase) * 0.12;

      leftShoulderPivot.rotation.x = -0.35 - dig * 0.38;
      leftShoulderPivot.rotation.z = shoulderLeftZ - 0.1;
      rightShoulderPivot.rotation.x = -0.35 - dig * 0.38;
      rightShoulderPivot.rotation.z = shoulderRightZ + 0.1;
    } else {
      // celebrate
      const phase = t * 3.2;
      const hopWave = Math.max(0, Math.sin(phase));
      const hop = hopWave * hopWave;

      hips.position.y = hipsBaseY + hop * 0.048;
      hips.rotation.z = Math.sin(phase) * 0.03;
      hips.rotation.y = Math.sin(phase * 0.5) * 0.04;
      torso.rotation.x = -0.04 - hop * 0.03;
      torso.rotation.z = Math.sin(phase * 2) * 0.02;

      headPivot.rotation.x = -0.09 - hop * 0.03 + Math.sin(phase * 2) * 0.02;
      headPivot.rotation.z = Math.sin(phase) * 0.06;
      headPivot.rotation.y = Math.sin(phase * 0.5) * 0.06;

      leftHipPivot.rotation.x = -hop * 0.24;
      rightHipPivot.rotation.x = hop * 0.18;

      leftEarPivot.rotation.x =
        earLeftBase.x - 0.08 + Math.sin(phase * 2) * 0.05;
      leftEarPivot.rotation.z =
        earLeftBase.z - 0.08 + Math.sin(phase) * 0.04;
      rightEarPivot.rotation.x =
        earRightBase.x - 0.06 + Math.sin(phase * 2 + 0.4) * 0.05;
      rightEarPivot.rotation.z =
        earRightBase.z + 0.12 + Math.sin(phase + 0.3) * 0.04;

      coatTail.rotation.x = -hop * 0.1 + Math.sin(phase * 2) * 0.03;
      coatTail.rotation.z = Math.sin(phase) * 0.05;
      tail.rotation.y = Math.sin(phase * 3) * 0.3;

      leftShoulderPivot.rotation.x = -2.55 + Math.sin(phase) * 0.09;
      leftShoulderPivot.rotation.z = -0.34;
      rightShoulderPivot.rotation.x = -2.55 - Math.sin(phase) * 0.09;
      rightShoulderPivot.rotation.z = 0.34;
    }

    // Animation-workshop pose overlay: weighted lean/dip, additive head gaze,
    // gesture beats, and prop lift arcs layered over the base clip.
    hips.position.y +=
      workshopFrame.weightDip +
      workshopFrame.liftBodyDip +
      gesturePose.bob;
    torso.rotation.x += workshopFrame.lean * 0.55 + gesturePose.pitch;
    torso.rotation.y += workshopFrame.gazeYaw * 0.12 + gesturePose.lean * 0.35;
    torso.rotation.z += gesturePose.roll;
    headPivot.rotation.x +=
      workshopFrame.gazePitch + gesturePose.headPitch;
    headPivot.rotation.y +=
      workshopFrame.gazeYaw + gesturePose.headYaw;
    headPivot.rotation.z += gesturePose.headRoll;
    const squashY = gesturePose.squash - workshopFrame.counterSquash * 0.5;
    const squashXZ =
      -Math.abs(gesturePose.squash) * 0.35 +
      workshopFrame.counterSquash * 0.35;
    torso.scale.set(
      preset.torsoScale[0] * (1 + squashXZ),
      preset.torsoScale[1] * (1 + squashY),
      preset.torsoScale[2] * (1 + squashXZ),
    );
    leftShoulderPivot.rotation.x -= gesturePose.armLift * 0.35;
    rightShoulderPivot.rotation.x -= gesturePose.armLift * 0.35;
    leftShoulderPivot.rotation.z -= gesturePose.armSpread * 0.25;
    rightShoulderPivot.rotation.z += gesturePose.armSpread * 0.25;

    // Subtle coastal breeze sway through ear tips and the coat hem.
    const breeze = Math.sin(t * 1.9 + breezeOffset);
    const breezeLag = Math.sin(t * 1.9 + breezeOffset + 0.85);
    leftEarPivot.rotation.z += breeze * 0.016;
    leftEarPivot.rotation.x += breezeLag * 0.008;
    rightEarPivot.rotation.z += Math.sin(t * 1.9 + breezeOffset + 0.55) * 0.014;
    rightEarPivot.rotation.x += Math.sin(t * 1.9 + breezeOffset + 1.3) * 0.007;
    coatTail.rotation.z += breezeLag * 0.014;
    coatTail.rotation.x += breeze * 0.007;

    // Let the lantern hang approximately upright beneath the hand.
    if (currentProp === "lantern") {
      lanternGroup.rotation.x = -rightShoulderPivot.rotation.x * 0.85;
      lanternGroup.rotation.z = -rightShoulderPivot.rotation.z * 0.5;
    }
    applyPropWorkshopOffsets();

    updateLanternGlow(t, dusk);
  };

  const attachToSocket = (
    group: THREE.Object3D,
    socket: THREE.Object3D | undefined,
  ): void => {
    if (!socket) return;
    const socketScale = socket.getWorldScale(new THREE.Vector3());
    const rootScale = root.getWorldScale(new THREE.Vector3());
    const sx = socketScale.x / (rootScale.x || 1) || 1;
    const sy = socketScale.y / (rootScale.y || 1) || 1;
    const sz = socketScale.z / (rootScale.z || 1) || 1;
    // Keep modular props at their authored size relative to the hero root even
    // when the socket inherits a non-unit armature scale.
    if (
      Math.abs(sx - 1) > 1e-5 ||
      Math.abs(sy - 1) > 1e-5 ||
      Math.abs(sz - 1) > 1e-5
    ) {
      group.position.set(
        group.position.x / sx,
        group.position.y / sy,
        group.position.z / sz,
      );
      group.scale.set(
        group.scale.x / sx,
        group.scale.y / sy,
        group.scale.z / sz,
      );
    }
    socket.add(group);
  };

  const dispose = (): void => {
    disposed = true;
    if (loadedGlb) {
      loadedGlb.dispose();
      loadedGlb = null;
    }
    for (const geometry of geometries) geometry.dispose();
    geometries.clear();
    for (const material of materials) material.dispose();
    materials.clear();
    root.clear();
  };

  update(0, 0, 0);

  // Seamless upgrade path: if an authored TRELLIS.2 + UniRig GLB exists for
  // this species, swap out the procedural body once it resolves cleanly.
  if (typeof window !== "undefined") {
    try {
      void loadGlbCritter(species, seed, HERO_CRITTER_GLB_HEIGHT)
        .then((loaded) => {
          if (!loaded) return;
          if (disposed) {
            loaded.dispose();
            return;
          }
          loadedGlb = loaded;
          proceduralBody.visible = false;
          root.add(loaded.root);
          root.updateMatrixWorld(true);
          attachToSocket(basketGroup, loaded.sockets.carry);
          attachToSocket(lanternGroup, loaded.sockets.handR);
          attachToSocket(timberGroup, loaded.sockets.back);
          attachToSocket(hatGroup, loaded.sockets.hat);
          attachToSocket(spectaclesGroup, loaded.sockets.face);
          attachToSocket(satchelGroup, loaded.sockets.back);
          capturePropBases();
          loaded.setWorkshop?.(workshopControls);
          loaded.setGesture?.(currentGesture, gestureProgress ?? undefined);
          loaded.updatePose(currentAnim, currentProp, lastElapsed, lastDusk);
        })
        .catch(() => {
          // Procedural critter stays visible as the fallback.
        });
    } catch {
      // Procedural critter stays visible as the fallback.
    }
  }

  return {
    group: root,
    setAnim,
    setProp,
    setAccessory,
    setWorkshop,
    getWorkshop,
    setGesture,
    getGesture,
    update,
    dispose,
  };
}
