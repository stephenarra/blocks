import * as THREE from "three";

const PAPER_SIZE = 256;

export interface StorybookWatercolorOptions {
  inkRimStrength?: number;
  pigmentPooling?: number;
  warmCoolShift?: number;
  grainStrength?: number;
  cacheKey?: string;
}

type StoryShader = {
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, { value: unknown }>;
};

let paperTexture: THREE.CanvasTexture | null | undefined;
let neutralPaper: THREE.DataTexture | null = null;

const wrapIndex = (value: number, period: number): number => {
  const wrapped = value % period;
  return wrapped < 0 ? wrapped + period : wrapped;
};

const hash2 = (ix: number, iy: number, period: number): number => {
  const x = wrapIndex(ix, period);
  const y = wrapIndex(iy, period);
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

/** Value noise whose lattice period tiles, so the canvas can repeat without a seam. */
const valueNoise = (x: number, y: number, period: number): number => {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0, period);
  const b = hash2(x0 + 1, y0, period);
  const c = hash2(x0, y0 + 1, period);
  const d = hash2(x0 + 1, y0 + 1, period);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
};

const sampleTiled = (px: number, py: number, cycles: number): number =>
  valueNoise((px / PAPER_SIZE) * cycles, (py / PAPER_SIZE) * cycles, cycles);

const clampUnit = (value: number | undefined, fallback: number): number => {
  const next = value ?? fallback;
  if (!Number.isFinite(next)) return fallback;
  return Math.min(1, Math.max(0, next));
};

const hashSource = (value: string): string => {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 33) ^ value.charCodeAt(i);
  }
  return (hash >>> 0).toString(36);
};

const neutralPaperTexture = (): THREE.DataTexture => {
  if (neutralPaper) return neutralPaper;
  neutralPaper = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
  neutralPaper.colorSpace = THREE.NoColorSpace;
  neutralPaper.wrapS = THREE.RepeatWrapping;
  neutralPaper.wrapT = THREE.RepeatWrapping;
  neutralPaper.magFilter = THREE.NearestFilter;
  neutralPaper.minFilter = THREE.NearestFilter;
  neutralPaper.generateMipmaps = false;
  neutralPaper.needsUpdate = true;
  neutralPaper.name = "storybook-paper-fallback";
  return neutralPaper;
};

const paperSampler = (): { texture: THREE.Texture; hasPaper: number } => {
  const painted = getWatercolorPaperTexture();
  if (painted) return { texture: painted, hasPaper: 1 };
  return { texture: neutralPaperTexture(), hasPaper: 0 };
};

const VERTEX_PRELUDE = /* glsl */ `
varying vec3 vStoryWorldPos;
varying vec3 vStoryWorldNormal;
`;

const VERTEX_WORLD = /* glsl */ `
vec4 storyWorld = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
	storyWorld = batchingMatrix * storyWorld;
#endif
#ifdef USE_INSTANCING
	storyWorld = instanceMatrix * storyWorld;
#endif
vStoryWorldPos = ( modelMatrix * storyWorld ).xyz;
vec3 storyObjNormal = objectNormal;
#ifdef USE_BATCHING
	mat3 storyBatch = mat3( batchingMatrix );
	storyObjNormal /= vec3( dot( storyBatch[ 0 ], storyBatch[ 0 ] ), dot( storyBatch[ 1 ], storyBatch[ 1 ] ), dot( storyBatch[ 2 ], storyBatch[ 2 ] ) );
	storyObjNormal = storyBatch * storyObjNormal;
#endif
#ifdef USE_INSTANCING
	mat3 storyInstance = mat3( instanceMatrix );
	storyObjNormal /= vec3( dot( storyInstance[ 0 ], storyInstance[ 0 ] ), dot( storyInstance[ 1 ], storyInstance[ 1 ] ), dot( storyInstance[ 2 ], storyInstance[ 2 ] ) );
	storyObjNormal = storyInstance * storyObjNormal;
#endif
vStoryWorldNormal = normalize( mat3( modelMatrix ) * storyObjNormal );
`;

const FRAGMENT_PRELUDE = /* glsl */ `
uniform sampler2D uStoryPaper;
uniform float uHasPaper;
uniform float uInkRim;
uniform float uPigment;
uniform float uWarmCool;
uniform float uGrain;
varying vec3 vStoryWorldPos;
varying vec3 vStoryWorldNormal;

float storyHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float storyValueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = storyHash(i);
  float b = storyHash(i + vec2(1.0, 0.0));
  float c = storyHash(i + vec2(0.0, 1.0));
  float d = storyHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float storyTriplanarGrain(vec3 pos, vec3 nrm) {
  vec3 w = abs(nrm);
  w = max(w, vec3(0.0001));
  w /= (w.x + w.y + w.z);
  float coarse = storyValueNoise(pos.zy * 2.6) * w.x + storyValueNoise(pos.xz * 2.6) * w.y + storyValueNoise(pos.xy * 2.6) * w.z;
  float fine = storyValueNoise(pos.zy * 9.5) * w.x + storyValueNoise(pos.xz * 9.5) * w.y + storyValueNoise(pos.xy * 9.5) * w.z;
  float paper = texture2D(uStoryPaper, pos.zy * 0.23).r * w.x + texture2D(uStoryPaper, pos.xz * 0.23).r * w.y + texture2D(uStoryPaper, pos.xy * 0.23).r * w.z;
  return coarse * 0.62 + fine * 0.38 + (paper - 0.5) * uHasPaper;
}

float storyInkStroke(vec2 uv, float freq, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  vec2 r = vec2(c * uv.x - s * uv.y, s * uv.x + c * uv.y);
  float wob = (storyValueNoise(r * 1.7) - 0.5) * 0.16;
  float stripe = abs(fract(r.x * freq + wob) - 0.5);
  float nib = step(0.12, storyValueNoise(r.yx * freq * 0.37));
  return (1.0 - smoothstep(0.0, 0.046, stripe)) * nib;
}

float storyCrosshatch(vec3 pos, vec3 nrm, float shade) {
  vec3 w = abs(nrm);
  w = max(w, vec3(0.0001));
  w /= (w.x + w.y + w.z);
  float deep = smoothstep(0.28, 0.82, shade);
  float h = 0.0;
  h += (storyInkStroke(pos.zy, 8.0, 0.62) + storyInkStroke(pos.zy, 14.5, -0.68) * deep) * w.x;
  h += (storyInkStroke(pos.xz, 8.0, 0.62) + storyInkStroke(pos.xz, 14.5, -0.68) * deep) * w.y;
  h += (storyInkStroke(pos.xy, 8.0, 0.62) + storyInkStroke(pos.xy, 14.5, -0.68) * deep) * w.z;
  return clamp(h, 0.0, 1.0);
}
`;

const GRAIN_APPLY = /* glsl */ `
float storyGrain = storyTriplanarGrain(vStoryWorldPos, normalize(vStoryWorldNormal));
diffuseColor.rgb *= 1.0 + (storyGrain - 0.5) * uGrain * 0.45;
`;

const OUTGOING_LIGHT = "vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;";

const STORY_GRADE = /* glsl */ `
float storyLuma = dot(totalDiffuse, vec3(0.2126, 0.7152, 0.0722));
float storyLit = smoothstep(0.08, 0.58, storyLuma);
float storyShade = smoothstep(0.42, 0.05, storyLuma);
float storyGrade = clamp(uWarmCool * 1.05, 0.0, 0.52);
// Soft, luminous storybook watercolor: airy periwinkle shadows + warm sunlit cream highlights
vec3 storyCool = vec3(0.78, 0.84, 0.98);
vec3 storyWarm = vec3(1.08, 1.04, 0.96);
totalDiffuse *= mix(vec3(1.0), mix(storyCool, storyWarm, storyLit), storyGrade);
// Subtle shadow lift so twilight & shaded foliage stay readable and velvety, never pitch black
totalDiffuse += vec3(0.024, 0.026, 0.036) * storyShade;
float storyFacing = abs(dot(normalize(geometryNormal), geometryViewDir));
float storyRim = pow(clamp(1.0 - storyFacing, 0.0, 1.0), 2.2);
float storyRimAmt = clamp(storyRim * uInkRim * 0.36, 0.0, 0.20);
vec3 storySepia = vec3(0.24, 0.18, 0.14);
totalDiffuse = mix(totalDiffuse, storySepia, storyRimAmt);
float storyRing = smoothstep(0.18, 0.44, storyRim) * (1.0 - smoothstep(0.56, 0.86, storyRim));
float storyPool = smoothstep(0.68, 0.28, storyGrain);
float storyPigment = clamp(storyPool * 0.22 + storyRing * 0.34, 0.0, 1.0) * clamp(uPigment * 0.65, 0.0, 0.42);
totalDiffuse *= mix(1.0, 0.90, storyPigment);
totalSpecular *= mix(1.0, 0.45, clamp(storyRimAmt + storyShade * 0.4, 0.0, 0.75));
`;

const replaceFirst = (source: string, needle: string, replacement: string): string =>
  source.includes(needle) ? source.replace(needle, replacement) : source;

/**
 * Tileable cold-pressed paper: fine fiber plus softer pigment granulation.
 * Cached for the page lifetime. Returns null when no 2D canvas exists
 * (SSR, node, and headless test environments).
 */
export function getWatercolorPaperTexture(): THREE.CanvasTexture | null {
  if (paperTexture !== undefined) return paperTexture;
  if (typeof document === "undefined") {
    paperTexture = null;
    return null;
  }

  try {
    const canvas = document.createElement("canvas");
    canvas.width = PAPER_SIZE;
    canvas.height = PAPER_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      paperTexture = null;
      return null;
    }
    const image = ctx.createImageData(PAPER_SIZE, PAPER_SIZE);
    const data = image.data;
    if (!data || data.length < PAPER_SIZE * PAPER_SIZE * 4) {
      paperTexture = null;
      return null;
    }

    for (let y = 0; y < PAPER_SIZE; y += 1) {
      for (let x = 0; x < PAPER_SIZE; x += 1) {
        const fiber =
          sampleTiled(x, y, 4) * 0.22 +
          sampleTiled(x, y, 16) * 0.38 +
          sampleTiled(x, y, 48) * 0.4;
        const pigment = sampleTiled(x, y, 3) ** 1.65;
        const tone = Math.min(1, Math.max(0, 0.74 + fiber * 0.2 - pigment * 0.1));
        const index = (y * PAPER_SIZE + x) * 4;
        data[index] = Math.min(255, tone * 1.05 * 255);
        data[index + 1] = tone * 255;
        data[index + 2] = tone * 0.94 * 255;
        data[index + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);

    const texture = new THREE.CanvasTexture(canvas);
    texture.name = "storybook-watercolor-paper";
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.NoColorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    paperTexture = texture;
    return texture;
  } catch {
    paperTexture = null;
    return null;
  }
}

/**
 * Folds a hand-painted watercolor and sepia-ink grade into a standard material.
 * Grain, hatching, and pigment are sampled in world space, so orbiting the camera does not swim the paper.
 * Map, vertex colors, instance color, shadows, and emissive stay on their usual paths.
 */
export function applyStorybookWatercolor(
  material: THREE.MeshStandardMaterial,
  options?: StorybookWatercolorOptions,
): THREE.MeshStandardMaterial {
  const token = options?.cacheKey ?? "storybook-wc";
  const inkRim = clampUnit(options?.inkRimStrength, 0.34);
  const pigment = clampUnit(options?.pigmentPooling, 0.26);
  const warmCool = clampUnit(options?.warmCoolShift, 0.22);
  const grain = clampUnit(options?.grainStrength, 0.18);
  const paper = paperSampler();

  const keyOverridden =
    material.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey;
  const compileOverridden =
    material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;
  const prior = keyOverridden
    ? material.customProgramCacheKey()
    : compileOverridden
      ? hashSource(material.onBeforeCompile.toString())
      : "";

  const previousCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer);
    const storyShader = shader as StoryShader;
    if (storyShader.vertexShader.includes("vStoryWorldPos")) return;
    if (!storyShader.vertexShader.includes("#include <project_vertex>")) return;
    if (!storyShader.fragmentShader.includes(OUTGOING_LIGHT)) return;

    storyShader.uniforms.uStoryPaper = { value: paper.texture };
    storyShader.uniforms.uHasPaper = { value: paper.hasPaper };
    storyShader.uniforms.uInkRim = { value: inkRim };
    storyShader.uniforms.uPigment = { value: pigment };
    storyShader.uniforms.uWarmCool = { value: warmCool };
    storyShader.uniforms.uGrain = { value: grain };

    storyShader.vertexShader = replaceFirst(
      storyShader.vertexShader,
      "void main() {",
      `${VERTEX_PRELUDE}void main() {`,
    );
    storyShader.vertexShader = replaceFirst(
      storyShader.vertexShader,
      "#include <project_vertex>",
      `#include <project_vertex>\n${VERTEX_WORLD}`,
    );
    storyShader.fragmentShader = replaceFirst(
      storyShader.fragmentShader,
      "void main() {",
      `${FRAGMENT_PRELUDE}void main() {`,
    );
    storyShader.fragmentShader = replaceFirst(
      storyShader.fragmentShader,
      "#include <color_fragment>",
      `#include <color_fragment>\n${GRAIN_APPLY}`,
    );
    storyShader.fragmentShader = replaceFirst(
      storyShader.fragmentShader,
      OUTGOING_LIGHT,
      `${STORY_GRADE}\n${OUTGOING_LIGHT}`,
    );
  };

  material.customProgramCacheKey = () =>
    prior ? `${prior}|${token}|story-ink2` : `${token}|story-ink2`;
  material.needsUpdate = true;
  return material;
}

export type VillageTextureKind = "paper" | "meadow" | "roof" | "stone" | "stucco";

const VILLAGE_TEXTURE_FILES: Record<VillageTextureKind, string> = {
  paper: "/textures/village/watercolor-paper.jpg",
  meadow: "/textures/village/meadow-watercolor.jpg",
  roof: "/textures/village/roof-shingles-watercolor.jpg",
  stone: "/textures/village/stone-masonry-watercolor.jpg",
  stucco: "/textures/village/stucco-watercolor.jpg",
};

const villageTextures = new Map<string, THREE.Texture | null>();
let villageTextureLoader: THREE.TextureLoader | null = null;

/**
 * Shared hand-painted watercolor map. Base textures are cached by kind, and
 * repeat variants are lightweight clones cached by `${kind}:${repeatX}:${repeatY}`.
 * Callers must not dispose the returned texture. Returns null without a window
 * (SSR, node, and headless tests) and if the loader fails.
 */
export function getVillageTexture(
  kind: VillageTextureKind,
  repeatX?: number,
  repeatY?: number,
): THREE.Texture | null {
  if (typeof window === "undefined") return null;

  let base = villageTextures.get(kind);
  if (base === undefined) {
    try {
      villageTextureLoader ??= new THREE.TextureLoader();
      base = villageTextureLoader.load(VILLAGE_TEXTURE_FILES[kind]);
      base.name = `village-${kind}`;
      base.wrapS = THREE.RepeatWrapping;
      base.wrapT = THREE.RepeatWrapping;
      base.colorSpace = kind === "paper" ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      base.anisotropy = 8;
      base.magFilter = THREE.LinearFilter;
      base.minFilter = THREE.LinearMipmapLinearFilter;
      villageTextures.set(kind, base);
    } catch {
      villageTextures.set(kind, null);
      return null;
    }
  }
  if (!base) return null;
  if (repeatX === undefined && repeatY === undefined) return base;

  const rx = repeatX ?? 1;
  const ry = repeatY ?? 1;
  const key = `${kind}:${rx}:${ry}`;
  const cached = villageTextures.get(key);
  if (cached !== undefined) return cached;

  const clone = base.clone();
  clone.repeat.set(rx, ry);
  clone.needsUpdate = true;
  villageTextures.set(key, clone);
  return clone;
}
