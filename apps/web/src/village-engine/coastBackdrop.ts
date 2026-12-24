/**
 * Cliffside Harbor coastal backdrop layer for the clean village engine.
 *
 * Plain Three.js, zero React. Active only when the map's environment
 * capabilities include `openSeaBackdrop` (for example Cliffside Harbor); the
 * classic island pays no geometry, material or draw-call cost because
 * resources are created lazily on sync.
 *
 * Draws:
 * - one continuous painterly open-sea sheet covering the whole harbor water
 *   surface (sitting a hair above the mesh layer's square water plane so the
 *   square board edge disappears), with layered currents, creamy foam lines,
 *   drifting outer haze, and an irregular dry-brush paper fade;
 * - low sea-stack rocks and painted foam arcs in the open water around the
 *   island, filtered against edited terrain so Land/Water tools stay safe.
 *   Distant decorative cliff/headland silhouettes are intentionally omitted;
 *   the only cliffs in the scene are the playable terrain shelves.
 *
 * Rock/foam geometry is merged through `mergeStaticGroup` into a handful of
 * draw calls. `update()` performs no allocations, and `dispose()` frees every
 * owned geometry and material idempotently.
 */

import * as THREE from "three";

import { mergeStaticGroup } from "./batch";
import { PAINTED_PALETTE } from "./palette";
import { createWashMaterial, washUniforms } from "./paint";
import {
  createSeasonBlend,
  stepSeasonBlend,
  type SeasonBlend,
  type VillageSeason,
} from "./seasonVisuals";
import { createSketchBox } from "./sketchGeometry";
import { TILE_SIZE } from "./buildings";
import { villageSeaBob } from "./sea";
import {
  resolvePlaceBackdrop,
  villageBackdropSignature,
} from "./villageEnvironment";
import type { VillageWorldState } from "./world";

export const COAST_BACKDROP_LAYER_NAME = "village-coast-backdrop";
export const COAST_SEA_MESH_NAME = "coast-open-sea";
export const COAST_ROCK_GROUP_NAME = "coast-sea-rocks";

/** The backdrop sea replaces the harbor's square water sheet at this height. */
export const COAST_SEA_Y = -0.048;
/** Base radius of the large open-sea sheet (well beyond the paper fade). */
export const COAST_SEA_RADIUS = 200;
/** Irregular paper fade begins/ends around this radius (world units). */
export const COAST_SEA_FADE_START = 24;
export const COAST_SEA_FADE_END = 40;
export const COAST_ROCK_SPEC_COUNT = 0;
export const COAST_BACKDROP_DRAW_BUDGET = 6;

const TAU = Math.PI * 2;
const SEA_LEVEL = COAST_SEA_Y;

export interface CoastBackdropCounts {
  active: boolean;
  rocks: number;
  foamArcs: number;
  drawables: number;
}

export interface CoastBackdropLayer {
  group: THREE.Group;
  sync(world: VillageWorldState): void;
  update(
    dt: number,
    elapsed: number,
    duskFactor?: number,
    season?: VillageSeason,
    camera?: THREE.Camera | null
  ): void;
  getCounts(): CoastBackdropCounts;
  dispose(): void;
}

const SEA_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldPosition;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPosition = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const SEA_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uDusk;
uniform float uFadeStart;
uniform float uFadeEnd;
uniform vec3 uPaperColor;
uniform vec3 uShallowColor;
uniform vec3 uMidColor;
uniform vec3 uDeepColor;
uniform vec3 uFoamColor;

varying vec3 vWorldPosition;

float seaHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float seaNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = seaHash(i);
  float b = seaHash(i + vec2(1.0, 0.0));
  float c = seaHash(i + vec2(0.0, 1.0));
  float d = seaHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void main() {
  vec2 p = vWorldPosition.xz;
  float r = length(p);
  float t = uTime;
  float dusk = clamp(uDusk, 0.0, 1.0);
  float angle = atan(p.y, p.x);

  // A compact set of noise taps keeps adaptive-quality software frames cheap.
  float nLow = seaNoise(p * 0.055 + vec2(3.1, 7.7));
  float nFine = seaNoise(p * 0.16 + vec2(9.2, 2.4));
  float nPool = seaNoise(p * 0.085 + vec2(2.1, 6.3));
  float nDry = seaNoise(p * 1.05 + vec2(1.7, 5.9));

  // Slow deterministic domain warp; no extra noise taps.
  vec2 warp = vec2(
    sin(p.y * 0.085 + t * 0.012) + cos(p.x * 0.052 - t * 0.008),
    cos(p.x * 0.095 - t * 0.01) + sin(p.y * 0.061 + t * 0.006)
  ) * 0.95;
  vec2 q = p + warp;

  // Prevailing harbor current streamlines, aligning with the village brook.
  vec2 flowDir = normalize(vec2(0.18, 1.0));
  float along = dot(q, flowDir);
  float across = dot(q, vec2(-flowDir.y, flowDir.x));
  float meander =
    (seaNoise(vec2(across * 0.32, along * 0.12 - t * 0.028)) - 0.5) * 1.75;
  float crossWarped = across + meander;

  // Broad pigment pools: light harbor teal near the island, deeper washes
  // pooling outward. Kept close to the shared watercolor water palette.
  float offshore = smoothstep(11.0, 25.0, r);
  float nearShore = 1.0 - smoothstep(7.5, 16.5, r + (nPool - 0.5) * 3.2);
  float depthMix = smoothstep(0.3, 0.76, nPool * 0.66 + offshore * 0.34);
  vec3 color = mix(uShallowColor, uMidColor, depthMix * 0.86);
  float trough = smoothstep(0.54, 0.84, nFine * 0.55 + nPool * 0.45);
  color = mix(color, uDeepColor, trough * (0.2 + offshore * 0.2));

  // Tidetown-style shallow sea-glass / turquoise wash near shores and shoals.
  vec3 seaGlass = mix(uShallowColor, vec3(0.56, 0.80, 0.78), 0.42);
  float glassPool = smoothstep(0.28, 0.82, nPool * 0.6 + nFine * 0.4);
  color = mix(color, seaGlass, nearShore * glassPool * 0.38);

  // Three parallax current layers built from one slow noise + cheap sines.
  float slow = seaNoise(vec2(crossWarped * 0.58, along * 0.16 - t * 0.065));
  float mid = 0.5 + 0.5 * sin(
    crossWarped * 1.55 + along * 0.22 + nLow * 3.4 - t * 0.12
    + seaNoise(vec2(crossWarped * 0.9 + 4.2, along * 0.28 - t * 0.07)) * 2.1
  );
  float fast = 0.5 + 0.5 * sin(
    crossWarped * 2.25 - along * 0.18 + nFine * 3.8 + nPool * 2.1 - t * 0.18
  );
  float currentBand = smoothstep(0.3, 0.78, slow * 0.62 + mid * 0.38);
  float currentStreak = smoothstep(0.62, 0.92, mid * 0.58 + fast * 0.42);
  float fineRipple = smoothstep(0.72, 0.94, fast);

  color = mix(color, uDeepColor, (1.0 - currentBand) * 0.18);
  color = mix(
    color,
    mix(color, uShallowColor, 0.62) * vec3(1.022, 1.028, 1.01),
    currentStreak * 0.1
  );

  // Fine broken creamy gouache lines on crests (thin and low-contrast so the
  // island's buildings, garden and docks stay the clear focal point).
  // Use noise-warped organic waves instead of rigid cross-sines to avoid
  // diagonal criss-cross banding across the sea.
  float swellWarp = seaNoise(q * 0.28 + vec2(-t * 0.03, t * 0.02)) * 3.6;
  float crestField =
    sin(crossWarped * 2.15 + along * 0.28 + slow * 2.4 + swellWarp - t * 0.08);
  float crestBreak =
    smoothstep(0.54, 0.86, nFine * 0.5 + nLow * 0.25 + slow * 0.25);
  float crestStroke =
    pow(max(crestField * 0.5 + 0.5, 0.0), 22.0) * crestBreak;
  float fineCrest = pow(max(fast, 0.0), 30.0)
    * smoothstep(0.48, 0.8, nFine * 0.55 + nLow * 0.45);
  float curl = smoothstep(0.68, 0.9, mid * 0.55 + slow * 0.45)
    * smoothstep(0.4, 0.72, currentBand);
  float foamAmount = clamp(
    crestStroke * 0.34 + fineCrest * 0.16 + curl * 0.06
      + currentStreak * 0.045 + fineRipple * 0.028,
    0.0,
    0.33
  );
  color = mix(color, uFoamColor, foamAmount);

  // Loose layered watercolor foam ribbons hug the cliffs and harbor cove, then
  // dissolve into directional swells farther offshore.
  float shoreFalloff = 1.0 - smoothstep(14.5, 25.0, r);
  float rippleFieldA =
    sin(r * 2.9 - t * 0.26 + (slow - 0.5) * 3.1 + angle * 2.0);
  float rippleFieldB =
    sin(r * 4.35 - t * 0.19 + (nPool - 0.5) * 2.8 - angle * 3.0);
  float rippleBreak = smoothstep(0.42, 0.76, mid * 0.5 + slow * 0.5);
  float ribbonOuter = smoothstep(0.93, 0.994, rippleFieldA * 0.5 + 0.5)
    * rippleBreak * shoreFalloff;
  float ribbonInner = smoothstep(0.945, 0.996, rippleFieldB * 0.5 + 0.5)
    * smoothstep(0.38, 0.74, nFine * 0.55 + mid * 0.45) * nearShore;
  color = mix(color, uFoamColor, ribbonOuter * 0.14 + ribbonInner * 0.12);

  // Muted, painterly sunlit dapples in the shallow sea-glass zone (noise-warped
  // pools instead of a regular sine grid so no diagonal stripes appear).
  float dappleA = seaNoise(q * 0.65 + vec2(t * 0.08, -t * 0.05) + nPool * 1.4);
  float dappleB = seaNoise(q * 1.15 - vec2(t * 0.06, t * 0.09) + nFine * 1.1);
  float causticWeb = smoothstep(0.56, 0.88, dappleA * 0.55 + dappleB * 0.45);
  vec3 sunlitTint = mix(uFoamColor, vec3(1.0, 0.98, 0.91), 0.35);
  color = mix(
    color,
    sunlitTint,
    causticWeb * nearShore * (1.0 - dusk * 0.75) * 0.085
  );

  // Airy sea-mist washes drift across the outer water for coastal depth.
  float mist = smoothstep(0.54, 0.82, nLow * 0.55 + nPool * 0.45)
    * smoothstep(15.0, 36.0, r);
  vec3 mistPigment = mix(uFoamColor, uPaperColor, 0.56);
  color = mix(color, mistPigment, mist * 0.16);

  // Watercolor pigment settle: warm paper breathes through bright washes.
  float seaLuma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(seaLuma), color, 1.03);
  color = mix(color, uPaperColor, 0.055);

  // Irregular dry-brush fade to paper: layered low-frequency noise warps the
  // boundary in fingers while finer noise erodes flecks of pigment.
  float fadeNoise =
    (nLow - 0.5) * 10.0
    + (nFine - 0.5) * 3.5
    + sin(angle * 3.0 + 1.4) * 1.5;
  float edgeReach = r + fadeNoise;
  float paperFade = smoothstep(uFadeStart, uFadeEnd, edgeReach);
  paperFade = clamp(
    paperFade + paperFade * (1.0 - paperFade) * (nDry - 0.5) * 0.9,
    0.0,
    1.0
  );

  // Dusk cool wash before the paper tint.
  vec3 duskSea = color * vec3(0.55, 0.64, 0.86) + vec3(0.012, 0.018, 0.032);
  color = mix(color, duskSea, dusk * 0.68);
  color = mix(color, uPaperColor, paperFade);

  gl_FragColor = vec4(color, 0.0);
}
`;

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : Number.isFinite(value) ? value : 0;
}

function hashInt(x: number, z: number, salt: number): number {
  let h = Math.imul(x + 374761393, 668265263) ^ Math.imul(z + 1274126177, 2246822519);
  h = Math.imul(h ^ salt, 3266489917);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

function mixColor3(
  out: THREE.Color,
  blob: SeasonBlend,
  bloom: THREE.Color,
  highWater: THREE.Color,
  winter: THREE.Color
): THREE.Color {
  out.r = bloom.r * blob.bloom + highWater.r * blob.highWater + winter.r * blob.winter;
  out.g = bloom.g * blob.bloom + highWater.g * blob.highWater + winter.g * blob.winter;
  out.b = bloom.b * blob.bloom + highWater.b * blob.highWater + winter.b * blob.winter;
  return out;
}

function makeSeasonPalette(
  shallow: Record<VillageSeason, string>,
  mid: Record<VillageSeason, string>,
  deep: Record<VillageSeason, string>
): {
  shallow: Record<VillageSeason, THREE.Color>;
  mid: Record<VillageSeason, THREE.Color>;
  deep: Record<VillageSeason, THREE.Color>;
} {
  const toColors = (source: Record<VillageSeason, string>) => ({
    bloom: new THREE.Color(source.bloom),
    high_water: new THREE.Color(source.high_water),
    winter: new THREE.Color(source.winter),
  });
  return {
    shallow: toColors(shallow),
    mid: toColors(mid),
    deep: toColors(deep),
  };
}

const SEASONAL_SEA = makeSeasonPalette(
  { bloom: "#84b5b9", high_water: "#74a2ab", winter: "#98bec5" },
  { bloom: "#6196a2", high_water: "#548898", winter: "#7ba5b4" },
  { bloom: "#478091", high_water: "#3e6f82", winter: "#5f8ca0" }
);
const FOAM_COLOR = new THREE.Color("#f8f2e4");

interface RockSpec {
  angle: number;
  radius: number;
  width: number;
  depth: number;
  height: number;
  seed: number;
}

function buildRockSpecs(): RockSpec[] {
  const specs: RockSpec[] = [];
  for (let i = 0; i < COAST_ROCK_SPEC_COUNT; i += 1) {
    const h1 = hashInt(i, 5, 0x51);
    const h2 = hashInt(i, 13, 0x67);
    const h3 = hashInt(i, 29, 0x7d);
    const h4 = hashInt(i, 43, 0x93);
    const stack = i % 4 === 0;
    specs.push({
      angle: (i / COAST_ROCK_SPEC_COUNT) * TAU + 0.26 + (h1 - 0.5) * 0.28,
      radius: 15.25 + h2 * 2.55,
      width: (stack ? 0.72 : 0.52) + h3 * 0.38,
      depth: (stack ? 0.68 : 0.48) + h4 * 0.3,
      height: (stack ? 0.72 : 0.3) + h4 * 0.32,
      seed: 7700 + i * 61,
    });
  }
  return specs;
}

const ROCK_FOAM_ARCS = 2;

function addStaticMesh(
  root: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  rotationY = 0,
  rotationX = 0,
  rotationZ = 0
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rotationX, rotationY, rotationZ);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  root.add(mesh);
  return mesh;
}

function isOpenWaterAt(
  world: VillageWorldState,
  worldX: number,
  worldZ: number,
  margin: number
): boolean {
  const size = world.size;
  const offset = ((size - 1) * TILE_SIZE) / 2;
  const samples: ReadonlyArray<readonly [number, number]> = [
    [0, 0],
    [margin, 0],
    [-margin, 0],
    [0, margin],
    [0, -margin],
  ];
  for (const [sx, sz] of samples) {
    const gx = Math.round((worldX + sx + offset) / TILE_SIZE);
    const gz = Math.round((worldZ + sz + offset) / TILE_SIZE);
    if (gx < 0 || gz < 0 || gx >= size || gz >= size) continue;
    if (world.terrain[gz]?.[gx]?.kind !== "water") return false;
  }
  return true;
}

function buildRock(
  holder: THREE.Group,
  spec: RockSpec,
  worldX: number,
  worldZ: number,
  rockSun: THREE.Material,
  rockShade: THREE.Material,
  foamMaterial: THREE.Material,
  foamCounter: { count: number }
): void {
  holder.position.set(worldX, 0, worldZ);
  holder.rotation.y = hashInt(spec.seed, 3, 0x1f) * TAU;

  const bottom = -0.2;
  const lowerTop = spec.height * 0.62;
  const lowerGeo = createSketchBox(
    spec.width,
    Math.max(0.2, lowerTop - bottom),
    spec.depth,
    {
      amplitude: 0.055,
      frequency: 3.8,
      seed: spec.seed,
      lockBottom: true,
      widthSegments: 2,
      heightSegments: 2,
      depthSegments: 2,
      batter: 0.44,
      belly: 0.16,
    }
  );
  addStaticMesh(
    holder,
    lowerGeo,
    rockShade,
    0,
    (lowerTop + bottom) * 0.5,
    0
  );

  const upperH = Math.max(0.14, spec.height * 0.44 + 0.08);
  const upperGeo = createSketchBox(
    spec.width * 0.68,
    upperH,
    spec.depth * 0.7,
    {
      amplitude: 0.05,
      frequency: 4.2,
      seed: spec.seed + 29,
      lockBottom: true,
      widthSegments: 2,
      heightSegments: 2,
      depthSegments: 2,
      batter: 0.36,
      belly: 0.14,
    }
  );
  addStaticMesh(
    holder,
    upperGeo,
    rockSun,
    spec.width * 0.08,
    lowerTop + upperH * 0.42,
    -spec.depth * 0.05,
    0.35,
    0,
    0.12
  );

  // Small companion stone breaks up the silhouette.
  const sideH = spec.height * 0.42;
  const sideGeo = createSketchBox(
    spec.width * 0.58,
    sideH + 0.14,
    spec.depth * 0.62,
    {
      amplitude: 0.045,
      frequency: 4.3,
      seed: spec.seed + 53,
      lockBottom: true,
      widthSegments: 2,
      heightSegments: 1,
      depthSegments: 2,
      batter: 0.42,
      belly: 0.16,
    }
  );
  addStaticMesh(
    holder,
    sideGeo,
    rockShade,
    spec.width * 0.55,
    -0.07 + (sideH + 0.14) * 0.5,
    spec.depth * 0.38,
    0.8
  );

  for (let w = 0; w < ROCK_FOAM_ARCS; w += 1) {
    const rw = hashInt(spec.seed + w, 71, 0xf5);
    const arcLength = 0.85 + rw * 0.7;
    const arcStart = Math.PI * (w === 0 ? -0.08 : 0.92) + (rw - 0.5) * 0.4;
    const inner = 0.72 + w * 0.08;
    const arcGeo = new THREE.RingGeometry(inner, inner + 0.055, 12, 1, arcStart, arcLength);
    arcGeo.rotateX(-Math.PI / 2);
    const arcMesh = addStaticMesh(
      holder,
      arcGeo,
      foamMaterial,
      0,
      0.014 + w * 0.001,
      0
    );
    arcMesh.scale.set(spec.width * 1.15, 1, spec.depth * 1.2);
    foamCounter.count += 1;
  }
}

export function createCoastBackdropLayer(): CoastBackdropLayer {
  const group = new THREE.Group();
  group.name = COAST_BACKDROP_LAYER_NAME;

  const counts: CoastBackdropCounts = {
    active: false,
    rocks: 0,
    foamArcs: 0,
    drawables: 0,
  };

  let disposed = false;
  let syncSignature: string | null = null;
  let seaMesh: THREE.Mesh | null = null;
  let seaMaterial: THREE.ShaderMaterial | null = null;
  let rockRoot: THREE.Group | null = null;
  let foamMaterial: THREE.MeshBasicMaterial | null = null;
  let foamOpacityBase = 0.36;
  let rockSunMaterial: THREE.MeshStandardMaterial | null = null;
  let rockShadeMaterial: THREE.MeshStandardMaterial | null = null;
  let seaMaterialResource: THREE.ShaderMaterial | null = null;
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const seasonBlend: SeasonBlend = createSeasonBlend();

  const clearContent = (): void => {
    for (const child of [...group.children]) {
      group.remove(child);
    }
    rockRoot = null;
    seaMesh = null;
    // Keep the material programs alive across world edits (painting water or
    // terrain re-syncs geometry but never forces a shader recompile).
    for (const geometry of ownedGeometries) geometry.dispose();
    ownedGeometries.length = 0;
  };

  const ensureMaterials = (): {
    rockSun: THREE.MeshStandardMaterial;
    rockShade: THREE.MeshStandardMaterial;
    foam: THREE.MeshBasicMaterial;
  } => {
    if (!rockSunMaterial) {
      rockSunMaterial = createWashMaterial("#cbc3b4", washUniforms, {
        roughness: 0.97,
        metalness: 0,
        surfaceStyle: "rock",
        strokeScale: 4.5,
        hatchStrength: 0.1,
        wetEdgeStrength: 0.2,
        sketchStrength: 0,
        rimStrength: 0,
        shadeColor: "#b6b1a4",
        pencilMask: 0,
      });
      rockShadeMaterial = createWashMaterial("#aaa9a2", washUniforms, {
        roughness: 0.97,
        metalness: 0,
        surfaceStyle: "rock",
        strokeScale: 4.5,
        hatchStrength: 0.12,
        wetEdgeStrength: 0.24,
        sketchStrength: 0,
        rimStrength: 0,
        shadeColor: "#939b98",
        pencilMask: 0,
      });
      foamMaterial = new THREE.MeshBasicMaterial({
        color: "#f6f0e1",
        transparent: true,
        opacity: foamOpacityBase,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      foamMaterial.name = "coast-foam-arcs";
      ownedMaterials.push(rockSunMaterial, rockShadeMaterial, foamMaterial);
    }
    return {
      rockSun: rockSunMaterial!,
      rockShade: rockShadeMaterial!,
      foam: foamMaterial!,
    };
  };

  const ensureSea = (): THREE.Mesh => {
    if (!seaMaterialResource) {
      const material = new THREE.ShaderMaterial({
        name: "coast-open-sea",
        uniforms: {
          uTime: { value: 0 },
          uDusk: { value: 0 },
          uFadeStart: { value: COAST_SEA_FADE_START },
          uFadeEnd: { value: COAST_SEA_FADE_END },
          uPaperColor: { value: new THREE.Color(PAINTED_PALETTE.plaster.lit) },
          uShallowColor: { value: SEASONAL_SEA.shallow.bloom.clone() },
          uMidColor: { value: SEASONAL_SEA.mid.bloom.clone() },
          uDeepColor: { value: SEASONAL_SEA.deep.bloom.clone() },
          uFoamColor: { value: FOAM_COLOR.clone() },
        },
        vertexShader: SEA_VERTEX_SHADER,
        fragmentShader: SEA_FRAGMENT_SHADER,
        transparent: false,
        depthWrite: true,
        depthTest: true,
        side: THREE.FrontSide,
        toneMapped: false,
      });
      ownedMaterials.push(material);
      seaMaterialResource = material;
    }
    seaMaterial = seaMaterialResource;
    const geometry = new THREE.CircleGeometry(COAST_SEA_RADIUS, 96);
    geometry.rotateX(-Math.PI / 2);
    ownedGeometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, seaMaterial);
    mesh.name = COAST_SEA_MESH_NAME;
    mesh.position.y = SEA_LEVEL;
    mesh.renderOrder = 0;
    mesh.frustumCulled = false;
    seaMesh = mesh;
    return mesh;
  };

  const buildActiveScene = (world: VillageWorldState): void => {
    // --- Continuous open sea ------------------------------------------------
    const sea = ensureSea();
    group.add(sea);

    counts.rocks = 0;
    counts.foamArcs = 0;

    let drawables = 0;
    group.traverse((node) => {
      if ((node as THREE.Mesh).isMesh === true) drawables += 1;
    });
    counts.drawables = drawables;
    counts.active = true;
  };

  const terrainSignature = (world: VillageWorldState): string => {
    let key = `${villageBackdropSignature(resolvePlaceBackdrop(world))}:${world.size}:`;
    for (const row of world.terrain) {
      for (const cell of row) key += cell.kind;
    }
    return key;
  };

  const sync = (world: VillageWorldState): void => {
    if (disposed) return;
    const active =
      resolvePlaceBackdrop(world).waterPresentation === "open-sea";
    const nextSignature = active ? terrainSignature(world) : "classic";
    if (nextSignature === syncSignature) return;
    syncSignature = nextSignature;

    clearContent();
    counts.active = false;
    counts.rocks = 0;
    counts.foamArcs = 0;
    counts.drawables = 0;
    if (!active) return;
    seasonBlend.bloom = 1;
    seasonBlend.highWater = 0;
    seasonBlend.winter = 0;
    buildActiveScene(world);
  };

  const update = (
    dt: number,
    elapsed: number,
    duskFactor = 0,
    season?: VillageSeason,
    _camera?: THREE.Camera | null
  ): void => {
    if (disposed || !counts.active) return;
    const safeTime = Number.isFinite(elapsed) ? elapsed : 0;
    const safeDusk = clamp01(duskFactor);
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;

    if (season) {
      stepSeasonBlend(seasonBlend, season, safeDt, 1.6);
    }

    if (seaMaterial) {
      const uniforms = seaMaterial.uniforms;
      uniforms.uTime!.value = safeTime;
      uniforms.uDusk!.value = safeDusk;
      uniforms.uPaperColor!.value.copy(washUniforms.uPaperColor.value);
      mixColor3(
        uniforms.uShallowColor!.value as THREE.Color,
        seasonBlend,
        SEASONAL_SEA.shallow.bloom,
        SEASONAL_SEA.shallow.high_water,
        SEASONAL_SEA.shallow.winter
      );
      mixColor3(
        uniforms.uMidColor!.value as THREE.Color,
        seasonBlend,
        SEASONAL_SEA.mid.bloom,
        SEASONAL_SEA.mid.high_water,
        SEASONAL_SEA.mid.winter
      );
      mixColor3(
        uniforms.uDeepColor!.value as THREE.Color,
        seasonBlend,
        SEASONAL_SEA.deep.bloom,
        SEASONAL_SEA.deep.high_water,
        SEASONAL_SEA.deep.winter
      );
    }

    if (foamMaterial) {
      foamMaterial.opacity =
        foamOpacityBase +
        Math.sin(safeTime * 0.7) * 0.045 * (1 - safeDusk * 0.4);
    }
    if (seaMesh) {
      seaMesh.position.y = SEA_LEVEL + villageSeaBob(safeTime);
    }
  };

  const getCounts = (): CoastBackdropCounts => ({ ...counts });

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    clearContent();
    seaMaterial = null;
    seaMaterialResource = null;
    rockSunMaterial = null;
    rockShadeMaterial = null;
    foamMaterial = null;
    for (const material of ownedMaterials) material.dispose();
    ownedMaterials.length = 0;
    counts.active = false;
    counts.rocks = 0;
    counts.foamArcs = 0;
    counts.drawables = 0;
    syncSignature = null;
    group.clear();
  };

  return { group, sync, update, getCounts, dispose };
}
