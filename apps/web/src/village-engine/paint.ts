/**
 * Pen & wash watercolor paint system for the clean village engine.
 *
 * Zero-dependency Three.js module: every standard material is folded through a
 * shared "wash" shader that adds soft tonal banding, cold-press paper grain,
 * an airy sunlit warmth bloom around placed buildings, and an organic
 * noise-warped wash-out rim that dissolves the island into the cotton paper.
 */

import * as THREE from "three";

/** Warm cream cotton paper. */
export const PAPER_COLOR = 0xf6eedb;

/** Dark walnut / sepia dip-pen ink. */
export const SEPIA_INK_COLOR = 0x3a2d24;

/** Maximum number of bloom anchors uploaded to the shared shader uniform. */
export const WASH_MAX_PAINT_CENTERS = 32;

export interface WashUniforms {
  [uniform: string]: THREE.IUniform;
  uPaperColor: { value: THREE.Color };
  uInkColor: { value: THREE.Color };
  uIslandRadius: { value: number };
  /** Explicit radial rim dissolve start/end; 0 falls back to uIslandRadius ratios. */
  uRimStart: { value: number };
  uRimEnd: { value: number };
  /** Each anchor is (world x, world z, bloom radius). */
  uPaintCenters: { value: THREE.Vector3[] };
  uPaintCount: { value: number };
  uDusk: { value: number };
  uTime: { value: number };
}

export type WashSurfaceStyle =
  | "default"
  | "stone"
  | "plaster"
  | "thatch"
  | "timber"
  | "cliff"
  | "water";

const WASH_SURFACE_STYLE_IDS: Record<WashSurfaceStyle, number> = {
  default: 0,
  stone: 1,
  plaster: 2,
  thatch: 3,
  timber: 4,
  cliff: 5,
  water: 6,
};

export interface WashMaterialOptions
  extends Partial<THREE.MeshStandardMaterialParameters> {
  /** How strongly placed buildings bloom an airy warmth into surrounding pigment. */
  sketchStrength?: number;
  /** How strongly the island rim dissolves to paper. */
  rimStrength?: number;
  /** Watercolor tonal banding / pigment pooling strength. */
  washStrength?: number;
  /** Cold-press paper grain strength. */
  grainStrength?: number;
  /** Multiplier on the bloom radius around each placed anchor. */
  bloomRadius?: number;
  /** Procedural surface ink & weathering pattern. */
  surfaceStyle?: WashSurfaceStyle;
  /** Shadow cross-hatching strength; set to 0 to disable on water/sky/etc. */
  hatchStrength?: number;
  /** Fresnel wet-edge pigment pooling strength; 0 disables the effect. */
  wetEdgeStrength?: number;
}

export function createWashUniforms(): WashUniforms {
  return {
    uPaperColor: { value: new THREE.Color(PAPER_COLOR) },
    uInkColor: { value: new THREE.Color(SEPIA_INK_COLOR) },
    uIslandRadius: { value: 12.5 },
    uRimStart: { value: 0 },
    uRimEnd: { value: 0 },
    uPaintCenters: {
      value: Array.from(
        { length: WASH_MAX_PAINT_CENTERS },
        () => new THREE.Vector3(),
      ),
    },
    uPaintCount: { value: 0 },
    uDusk: { value: 0 },
    uTime: { value: 0 },
  };
}

/**
 * Shared uniform set wired into every wash material created by the engine.
 * `scene.ts` updates these whenever the world plan or Dusk state changes.
 */
export const washUniforms: WashUniforms = createWashUniforms();

const VERTEX_PRELUDE = /* glsl */ `
varying vec3 vWashWorldPos;
varying vec3 vWashWorldNormal;
`;

const VERTEX_WORLD = /* glsl */ `
vec4 washWorld = vec4( transformed, 1.0 );
vec3 washLocalNormal = normal;
#ifdef USE_BATCHING
	washWorld = batchingMatrix * washWorld;
	washLocalNormal = mat3( batchingMatrix ) * washLocalNormal;
#endif
#ifdef USE_INSTANCING
	washWorld = instanceMatrix * washWorld;
	washLocalNormal = mat3( instanceMatrix ) * washLocalNormal;
#endif
vWashWorldPos = ( modelMatrix * washWorld ).xyz;
vWashWorldNormal = normalize( mat3( modelMatrix ) * washLocalNormal );
`;

const FRAGMENT_PRELUDE = /* glsl */ `
uniform vec3 uPaperColor;
uniform vec3 uInkColor;
uniform float uIslandRadius;
uniform float uRimStart;
uniform float uRimEnd;
uniform vec3 uPaintCenters[${WASH_MAX_PAINT_CENTERS}];
uniform int uPaintCount;
uniform float uDusk;
uniform float uTime;
uniform float uWashSketch;
uniform float uWashRim;
uniform float uWashTone;
uniform float uWashGrain;
uniform float uWashBloomRadius;
uniform float uWashStyle;
uniform float uWashHatch;
uniform float uWashWetEdge;
varying vec3 vWashWorldPos;
varying vec3 vWashWorldNormal;

float washHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float washNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = washHash(i);
  float b = washHash(i + vec2(1.0, 0.0));
  float c = washHash(i + vec2(0.0, 1.0));
  float d = washHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float washFbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    sum += amp * washNoise(p);
    p = rot * p * 2.03 + vec2(5.3, 3.1);
    amp *= 0.5;
  }
  return sum;
}

float washPaperGrainAt(vec3 pos) {
  float coarse = washNoise(pos.xz * 2.2) * 0.42
    + washNoise(pos.xy * 2.2 + vec2(11.3, 4.7)) * 0.26
    + washNoise(pos.zy * 2.2 + vec2(3.1, 19.4)) * 0.26;
  float fine = washNoise(pos.xz * 10.5)
    + washNoise(pos.xy * 10.5 + vec2(7.1, 2.3)) * 0.5;
  return coarse * 0.74 + fine * 0.13;
}

float washNearestPaint(vec2 p) {
  float nearest = 1000.0;
  for (int i = 0; i < ${WASH_MAX_PAINT_CENTERS}; i++) {
    if (i >= uPaintCount) continue;
    vec3 center = uPaintCenters[i];
    float d = length(p - center.xy) - center.z * uWashBloomRadius;
    nearest = min(nearest, d);
  }
  return nearest;
}

`;

const GRAIN_APPLY = /* glsl */ `
float washGrainSample = washPaperGrainAt(vWashWorldPos);
diffuseColor.rgb *= 1.0 + (washGrainSample - 0.5) * 0.10 * uWashGrain;
`;

const WASH_OUTGOING_LIGHT =
  "vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;";

const WASH_GRADE = /* glsl */ `
vec3 washPaper = uPaperColor;
vec3 washInk = uInkColor;
float washDusk = clamp(uDusk, 0.0, 1.0);
float washTone = clamp(uWashTone, 0.0, 1.5);
float washGrain = washPaperGrainAt(vWashWorldPos);
float washRimMask = 0.0;

vec3 washColor = totalDiffuse;
float washLuma = max(dot(washColor, vec3(0.2126, 0.7152, 0.0722)), 0.0001);

// Soft watercolor tonal banding: gentle quantised value steps blended lightly
// so planar washes pool and break up without looking posterised.
float washBandCoord = washLuma * 4.0;
float washBand =
  (floor(washBandCoord) + smoothstep(0.34, 0.66, fract(washBandCoord))) / 4.0;
float washBandRatio = mix(1.0, clamp(washBand / washLuma, 0.72, 1.28), 0.22 * clamp(washTone, 0.0, 1.0));
washColor *= washBandRatio;

// Keep watercolor pigment vibrant; only a whisper of tonal cohesion.
washColor = mix(vec3(washLuma), washColor, 0.96);

// Warm cream highlights.
float washHighlight = smoothstep(0.44, 0.98, washLuma);
vec3 washCream = mix(vec3(1.0), vec3(1.07, 1.03, 0.92), 1.0 - washDusk * 0.35);
washColor *= mix(vec3(1.0), washCream, washHighlight * 0.42 * washTone);

// Cool slate / umber shadows that deepen slightly at dusk.
float washShadow = smoothstep(0.44, 0.04, washLuma);
vec3 washCool = mix(vec3(0.79, 0.84, 1.0), vec3(0.72, 0.78, 1.0), washDusk);
if (uWashWetEdge > 0.001) {
  // Translucent watercolor washes keep shadows luminous periwinkle-slate
  // instead of muddy grey-brown, as though cotton paper glows through.
  vec3 wetShadowTint = vec3(0.84, 0.88, 1.04);
  washCool = mix(washCool, wetShadowTint, clamp(uWashWetEdge, 0.0, 1.0));
}
washColor = mix(
  washColor,
  washColor * washCool + vec3(0.010, 0.015, 0.026),
  washShadow * 0.38 * washTone
);
// Lift deep shadow darkness slightly on watercolor washes so pigment stays
// airy and translucent against sunlit white cotton paper.
washColor = mix(
  washColor,
  max(washColor, washPaper * 0.42),
  washShadow * 0.28 * uWashWetEdge
);

// Pigment pooling + cold-press paper tooth.
float washPool = smoothstep(0.62, 0.24, washGrain);
washColor *= 1.0 + (washGrain - 0.5) * 0.15 * uWashGrain;
washColor *= mix(1.0, 0.90, washPool * 0.34 * clamp(washTone, 0.0, 1.0));

// Airy bloom: placed buildings gently warm and lift the surrounding pigment
// toward sunlit watercolor; untouched terrain keeps its full vibrant color.
float washSketch = clamp(uWashSketch, 0.0, 1.0);
if (washSketch > 0.001 && uPaintCount > 0) {
  float bloomDist = washNearestPaint(vWashWorldPos.xz);
  float bloomWobble = (washNoise(vWashWorldPos.xz * 0.5) - 0.5) * 1.7;
  float bloom = smoothstep(1.7, -0.9, bloomDist + bloomWobble);
  if (bloom > 0.001) {
    float air = washNoise(vWashWorldPos.xz * 1.1 + vec2(4.3, 9.1));
    vec3 sunlit = washColor * vec3(1.08, 1.04, 0.93)
      + vec3(0.018, 0.014, 0.004);
    washColor = mix(
      washColor,
      sunlit,
      bloom * washSketch * (0.15 + air * 0.07)
    );
  }
}

// Directional shadow cross-hatching: subtle diagonal dip-pen strokes over
// shadowed normals, with a second perpendicular pass in deeper shade. Strokes
// break up with paper grain so they stay delicate and never muddy.
float washHatchStrength = clamp(uWashHatch, 0.0, 1.0);
if (washHatchStrength > 0.001) {
  vec3 washWorldNormal = normalize(vWashWorldNormal);
  float sunDot = dot(washWorldNormal, normalize(vec3(0.55, 0.78, 0.32)));
  vec2 hp = vWashWorldPos.xz
    + vec2(vWashWorldPos.y * 1.15, -vWashWorldPos.y * 0.85);
  float hatch = 0.0;
  if (sunDot < 0.42) {
    float hatchStroke = sin((hp.x + hp.y) * 34.0 + washNoise(hp * 4.5) * 2.2);
    float hatchLine = smoothstep(0.28, 0.88, hatchStroke);
    float hatchBreak = smoothstep(0.2, 0.62, washNoise(hp * 13.0 + vec2(2.7, 8.1)));
    float hatchFade = smoothstep(0.42, 0.05, sunDot);
    hatch += hatchLine * hatchBreak * hatchFade;
  }
  if (sunDot < 0.14) {
    float crossStroke = sin((hp.x - hp.y) * 29.0 + washNoise(hp * 5.5 + vec2(5.2, 1.7)) * 2.0);
    float crossLine = smoothstep(0.34, 0.9, crossStroke);
    float crossBreak = smoothstep(0.24, 0.66, washNoise(hp * 15.0 + vec2(9.4, 3.3)));
    float crossFade = smoothstep(0.14, 0.0, sunDot);
    hatch += crossLine * crossBreak * crossFade * 0.55;
  }
  float hatchGrain = mix(0.55, 1.0, smoothstep(0.24, 0.76, washGrain));
  washColor = mix(
    washColor,
    washInk,
    clamp(hatch * washHatchStrength * 0.38 * hatchGrain, 0.0, 1.0)
  );
}

// Procedural surface ink & weathering per material style.
float washStyle = floor(uWashStyle + 0.5);
if (washStyle > 0.5) {
  vec3 washNormal = normalize(vWashWorldNormal);
  float washWallCoord = abs(washNormal.x) > abs(washNormal.z)
    ? vWashWorldPos.z
    : vWashWorldPos.x;

  if (washStyle < 1.5) {
    // Stone: irregular hand-inked masonry courses, staggered mortar joints,
    // and damp moss-umber weathering near the base.
    float course = vWashWorldPos.y * 7.5
      + (washNoise(vec2(washWallCoord * 2.6, vWashWorldPos.y * 1.4)) - 0.5) * 0.55;
    float courseEdge = min(fract(course), 1.0 - fract(course));
    float courseLine = 1.0 - smoothstep(0.0, 0.085, courseEdge);
    float row = floor(course);
    float joint = washWallCoord * 1.9
      + mod(row, 2.0) * 0.5
      + (washNoise(vec2(washWallCoord * 1.7, row * 3.1)) - 0.5) * 0.22;
    float jointEdge = min(fract(joint), 1.0 - fract(joint));
    float jointLine = 1.0 - smoothstep(0.0, 0.06, jointEdge);
    float stoneWear = smoothstep(
      0.2,
      0.78,
      washNoise(vec2(washWallCoord * 3.2, vWashWorldPos.y * 3.2) + vec2(1.3, 4.1))
    );
    float stoneInk = (courseLine * 0.7 + jointLine * 0.42) * stoneWear;
    washColor = mix(washColor, washInk, clamp(stoneInk, 0.0, 1.0) * 0.17);

    float stoneDamp = smoothstep(2.2, -0.4, vWashWorldPos.y)
      * (0.55 + 0.45 * washNoise(vWashWorldPos.xz * 2.1 + vec2(3.4, 7.8)));
    washColor = mix(
      washColor,
      washColor * vec3(0.78, 0.82, 0.68) + vec3(0.012, 0.016, 0.006),
      stoneDamp * 0.28
    );
  } else if (washStyle < 2.5) {
    // Plaster: warm aged watercolor blotches with ochre dampness near the base.
    float plasterNoise = washNoise(
      vWashWorldPos.xz * 2.4 + vec2(vWashWorldPos.y * 1.8)
    );
    float plasterFine = washNoise(vWashWorldPos.xy * 1.35 + vec2(7.2, 2.9));
    float plasterBlotch = smoothstep(
      0.48,
      0.84,
      plasterNoise * 0.68 + plasterFine * 0.32
    );
    washColor = mix(
      washColor,
      washColor * vec3(1.05, 0.94, 0.80) + vec3(0.012, 0.008, 0.0),
      plasterBlotch * 0.24
    );
    float plasterDamp = smoothstep(1.6, -0.4, vWashWorldPos.y)
      * (0.6 + 0.4 * washNoise(vWashWorldPos.xz * 1.8 + vec2(1.7, 5.3)));
    washColor = mix(
      washColor,
      washColor * vec3(0.92, 0.85, 0.70) + vec3(0.014, 0.009, 0.002),
      plasterDamp * 0.25
    );
  } else if (washStyle < 3.5) {
    // Thatch: directional tufted straw / shingle ink strokes and a faint
    // mossy-olive weathering tint on ridge-facing slopes.
    float thatchWobble = washNoise(
      vec2(washWallCoord * 4.0, vWashWorldPos.y * 1.7)
    );
    float thatchStroke = sin(
      washWallCoord * 11.5 + sin(vWashWorldPos.y * 3.1 + thatchWobble * 2.4) * 1.6
    );
    float thatchLine = smoothstep(0.54, 0.96, thatchStroke);
    float thatchTuft = smoothstep(
      0.36,
      0.72,
      washNoise(vec2(washWallCoord * 7.5, vWashWorldPos.y * 5.0) + vec2(4.2, 1.1))
    );
    float thatchRows = smoothstep(
      0.6,
      0.95,
      sin(vWashWorldPos.y * 39.0 + thatchWobble * 3.2) * 0.5 + 0.5
    );
    float thatchInk = (thatchLine * thatchTuft + thatchRows * 0.35)
      * (0.5 + 0.5 * thatchTuft);
    washColor = mix(washColor, washInk, clamp(thatchInk, 0.0, 1.0) * 0.16);

    float thatchMoss = smoothstep(
      0.42,
      0.82,
      washNoise(vWashWorldPos.xz * 2.8 + vec2(6.1, 2.4))
    ) * mix(0.35, 1.0, smoothstep(0.1, 0.78, washNormal.y));
    washColor = mix(
      washColor,
      washColor * vec3(0.80, 0.88, 0.62) + vec3(0.012, 0.018, 0.004),
      thatchMoss * 0.22
    );
  } else if (washStyle < 4.5) {
    // Timber: elongated walnut woodgrain ink lines running along the post.
    float grainWarp = washNoise(
      vec2(washWallCoord * 3.0, vWashWorldPos.y * 0.9)
    );
    float grainStroke = sin(washWallCoord * 22.0 + grainWarp * 3.4);
    float grainLine = smoothstep(0.54, 0.95, grainStroke);
    float grainBreak = smoothstep(
      0.24,
      0.66,
      washNoise(vec2(washWallCoord * 8.0, vWashWorldPos.y * 1.2) + vec2(2.2, 6.3))
    );
    washColor = mix(washColor, washInk, grainLine * grainBreak * 0.19);
    washColor = mix(
      washColor,
      washColor * vec3(0.86, 0.76, 0.66) + vec3(0.016, 0.010, 0.004),
      0.18
    );
  } else if (washStyle < 5.5) {
    // Cliff: sedimentary strata lines, jagged vertical fissure cracks, and
    // lush moss-sage tint on upward-facing ledges. All rock linework is gated
    // strictly to steep cliff slopes so flat meadow stays clean painted grass.
    float cliffMask = smoothstep(0.78, 0.48, washNormal.y);
    float strata = vWashWorldPos.y * 3.4
      + (vWashWorldPos.x + vWashWorldPos.z) * 0.55
      + washNoise(
        vec2(vWashWorldPos.x * 1.4 + vWashWorldPos.z * 1.1, vWashWorldPos.y * 1.6)
      ) * 1.1;
    float strataEdge = min(fract(strata), 1.0 - fract(strata));
    float strataLine = 1.0 - smoothstep(0.0, 0.12, strataEdge);
    float strataBreak = smoothstep(
      0.22,
      0.68,
      washNoise(vec2(vWashWorldPos.x * 2.2 + vWashWorldPos.z * 1.7, strata * 2.3) + vec2(3.1, 7.4))
    );
    washColor = mix(
      washColor,
      washInk,
      strataLine * strataBreak * 0.16 * cliffMask
    );

    float fissureCoord = (vWashWorldPos.x + vWashWorldPos.z * 0.7) * 1.6
      + washNoise(vec2(vWashWorldPos.x * 2.0, vWashWorldPos.y * 1.2)) * 0.9;
    float fissureEdge = min(fract(fissureCoord), 1.0 - fract(fissureCoord));
    float fissureLine = 1.0 - smoothstep(0.0, 0.035, fissureEdge);
    float fissureJag = smoothstep(
      0.5,
      0.82,
      washNoise(vec2(vWashWorldPos.y * 2.4, fissureCoord * 0.7))
    );
    float fissureMask = fissureLine * fissureJag * smoothstep(
      0.18,
      0.62,
      washNoise(
        vec2((vWashWorldPos.x + vWashWorldPos.z) * 0.8, vWashWorldPos.y * 0.6) + vec2(5.1, 2.2)
      )
    );
    washColor = mix(
      washColor,
      washInk,
      clamp(fissureMask, 0.0, 1.0) * 0.22 * cliffMask
    );

    float cliffMoss = smoothstep(0.62, 0.84, washNormal.y)
      * (0.45 + 0.55 * washNoise(vWashWorldPos.xz * 1.9 + vec2(4.6, 8.2)));
    washColor = mix(
      washColor,
      washColor * vec3(0.68, 0.82, 0.54) + vec3(0.03, 0.055, 0.012),
      cliffMoss * 0.42
    );

    // Flat / gentle meadow: clean, crisp watercolor brushwork in world space
    // instead of broad muddy blotches. The palette stays harmonised with the
    // warm Beatrix Potter meadow tones (#8ea45c mid, #78904c sage shadow,
    // #a8b56c sunlit tip): directional dry-brush grass strokes, dappled
    // sunlit clover/ochre highlights, and cool sage shadow mottling.
    float meadowMask = smoothstep(0.48, 0.78, washNormal.y);
    vec2 groundP = vWashWorldPos.xz;
    float groundWarp = washNoise(groundP * 0.52 + vec2(1.7, 4.2)) - 0.5;
    vec2 warpVec = vec2(groundWarp, -groundWarp * 0.65);

    // Layered watercolor terrain washes: three overlapping domain-warped FBM
    // fields cut into crisp-edged translucent pigment puddles with darkened
    // dried "coffee-ring" backrun rims and cold-press granulation. Smooth FBM
    // mix() reads airbrushed; hard puddle edges + backruns read watercolor.
    float washWarpX = washNoise(groundP * 0.45 + vec2(2.7, 5.1)) - 0.5;
    float washWarpZ = washNoise(groundP * 0.45 + vec2(8.3, 1.4)) - 0.5;
    vec2 terrainWarp = vec2(washWarpX, washWarpZ) * 0.9;
    vec3 terrainWash = washColor;

    // 1) Warm Yellow-Ochre / Sunlit Wash
    vec3 ochreWash = vec3(0.94, 0.89, 0.64);
    float ochreField = washFbm((groundP + terrainWarp * 0.7) * 0.28 + vec2(4.1, 9.2));
    float ochreMask = smoothstep(0.47, 0.53, ochreField);
    float ochreRim = smoothstep(0.06, 0.0, abs(ochreField - 0.50));
    terrainWash = mix(
      terrainWash,
      terrainWash * ochreWash + ochreWash * 0.045,
      ochreMask * 0.24
    );
    terrainWash = mix(
      terrainWash,
      terrainWash * (0.70 + ochreWash * 0.22),
      ochreRim * 0.28
    );

    // 2) Cool Viridian / Sap-Green Wash
    vec3 viridianWash = vec3(0.46, 0.62, 0.44);
    float viridianField = washFbm((groundP - terrainWarp * 0.6) * 0.42 + vec2(11.4, 3.7));
    float viridianMask = smoothstep(0.47, 0.53, viridianField);
    float viridianRim = smoothstep(0.06, 0.0, abs(viridianField - 0.50));
    terrainWash = mix(
      terrainWash,
      terrainWash * viridianWash + viridianWash * 0.035,
      viridianMask * 0.26
    );
    terrainWash = mix(
      terrainWash,
      terrainWash * (0.68 + viridianWash * 0.24),
      viridianRim * 0.30
    );

    // 3) Soft Slate-Umber / Damp Bank Wash
    vec3 slateWash = vec3(0.48, 0.50, 0.46);
    float slateField = washFbm((groundP + terrainWarp * 0.5) * 0.65 + vec2(7.8, 14.3));
    float slateMask = smoothstep(0.47, 0.53, slateField);
    float slateRim = smoothstep(0.06, 0.0, abs(slateField - 0.50));
    terrainWash = mix(
      terrainWash,
      terrainWash * slateWash + slateWash * 0.025,
      slateMask * 0.20
    );
    terrainWash = mix(
      terrainWash,
      terrainWash * (0.70 + slateWash * 0.22),
      slateRim * 0.24
    );

    // Cold-press cotton-paper granulation settled into mid-tone wash valleys
    // and puddle pigment so the ground has the same hand-painted tooth as the
    // roofs.
    float terrainPuddle = clamp(ochreMask + viridianMask + slateMask, 0.0, 1.0);
    float paperValley = smoothstep(0.78, 0.40, washGrain);
    terrainWash *= 1.0 + (washGrain - 0.5) * 0.14 * terrainPuddle;
    terrainWash *= mix(1.0, 0.92, paperValley * 0.45 * terrainPuddle);
    washColor = mix(washColor, terrainWash, meadowMask);

    // Directional dry-brush grass strokes: crisp wind-drawn bristle marks,
    // warped organically and broken along their length so they stay airy.
    vec2 strokeDir = normalize(vec2(0.82, 0.57));
    vec2 strokeAcross = vec2(-strokeDir.y, strokeDir.x);
    float sAlong = dot(groundP, strokeDir);
    float sAcross = dot(groundP, strokeAcross);
    float sWobble = washNoise(vec2(sAlong * 0.55, sAcross * 0.9) + vec2(2.3, 6.7)) - 0.5;
    float sAcrossWarp = sAcross + sWobble * 0.55;
    float strokeWave = sin(
      sAcrossWarp * 27.0
      + washNoise(vec2(sAlong * 1.8, sAcrossWarp * 2.4)) * 2.6
    );
    float strokeLine = smoothstep(0.58, 0.86, strokeWave);
    float strokeBreak = smoothstep(
      0.32,
      0.68,
      washNoise(vec2(sAlong * 1.15, sAcrossWarp * 3.1) + vec2(4.6, 1.9)) * 0.62
      + washNoise(vec2(sAlong * 0.42, sAcrossWarp * 1.3) + vec2(8.2, 3.7)) * 0.38
    );
    vec3 dryStrokeTint = washColor * vec3(0.86, 0.96, 0.82) + vec3(0.002, 0.008, 0.002);
    washColor = mix(
      washColor,
      dryStrokeTint,
      strokeLine * strokeBreak * meadowMask * 0.16
    );

    // A finer sunlit bristle pass catches warm light on grass tips.
    float tipWave = sin(
      sAcrossWarp * 41.0
      + washNoise(vec2(sAlong * 2.4, sAcrossWarp * 3.0) + vec2(6.1, 4.4)) * 3.1
    );
    float tipLine = smoothstep(0.66, 0.90, tipWave);
    float tipBreak = smoothstep(
      0.42,
      0.72,
      washNoise(vec2(sAlong * 1.6, sAcrossWarp * 4.0) + vec2(1.3, 7.8))
    );
    vec3 sunlitTip = washColor * vec3(1.13, 1.09, 0.88) + vec3(0.018, 0.020, 0.006);
    washColor = mix(
      washColor,
      sunlitTip,
      tipLine * tipBreak * meadowMask * 0.14
    );

    // Dappled sunlit clover / warm-ochre highlights in small crisp dabs.
    float cloverField = washNoise((groundP + warpVec * 0.5) * 1.45 + vec2(5.2, 8.8)) * 0.58
      + washNoise(groundP * 3.35 + vec2(2.1, 4.9)) * 0.42;
    float cloverDapple = smoothstep(0.60, 0.78, cloverField);
    vec3 cloverWarm = washColor * vec3(1.14, 1.09, 0.84) + vec3(0.026, 0.023, 0.006);
    washColor = mix(washColor, cloverWarm, cloverDapple * meadowMask * 0.18);

    // Tiny sunlit clover flecks: short warm dabs, never grainy noise.
    float fleck = smoothstep(
      0.70,
      0.84,
      washNoise(groundP * 4.6 + vec2(7.3, 1.8)) * 0.55
      + washNoise(groundP * 7.9 + vec2(2.7, 9.4)) * 0.45
    );
    vec3 cloverFleck = washColor * vec3(1.18, 1.13, 0.90) + vec3(0.035, 0.032, 0.012);
    washColor = mix(washColor, cloverFleck, fleck * meadowMask * 0.12);

    // Warm sun-baked grass across the high hill crowns.
    float hilltopDry = smoothstep(0.78, 1.05, vWashWorldPos.y) * meadowMask;
    washColor = mix(
      washColor,
      washColor * vec3(1.09, 1.04, 0.83) + vec3(0.018, 0.014, 0.004),
      hilltopDry * (0.28 + 0.26 * smoothstep(0.35, 0.72, cloverField))
    );
  } else {
    // Water: layered watercolor current streaks and soft cream foam ripples
    // scrolling downstream along the brook's +Z course, driven by uTime so the
    // whole surface flows with zero per-frame geometry allocation.
    vec2 waterP = vWashWorldPos.xz;
    vec2 flowDir = normalize(vec2(0.18, 1.0));
    float along = dot(waterP, flowDir);
    float across = dot(waterP, vec2(-flowDir.y, flowDir.x));
    float flowPhase = uTime * 0.42;

    // Gently meandering streamlines so the current bends organically.
    float meander = (washNoise(vec2(across * 0.7, along * 0.45 - flowPhase * 0.35)) - 0.5) * 0.9
      + (washNoise(vec2(along * 0.9 - flowPhase * 0.2, across * 1.4) + vec2(3.1, 7.4)) - 0.5) * 0.4;
    float crossWarped = across + meander;

    // Three parallax layers stretched along the flow and scrolled downstream.
    float layerSlow = washNoise(vec2(crossWarped * 2.6, along * 0.55 - uTime * 0.28));
    float layerMid = washNoise(vec2(crossWarped * 5.2 + 5.7, along * 0.95 - uTime * 0.52));
    float layerFast = washNoise(vec2(crossWarped * 8.8 + 1.3, along * 1.65 - uTime * 0.86));

    float currentBand = smoothstep(0.34, 0.78, layerSlow * 0.55 + layerMid * 0.45);
    float currentStreak = smoothstep(0.52, 0.84, layerMid * 0.58 + layerFast * 0.42);
    float fineRipple = smoothstep(0.60, 0.88, layerFast);

    // Troughs pool deeper teal pigment; crests lift toward warm sunlit wash.
    vec3 waterDeep = washColor * vec3(0.80, 0.90, 0.98);
    vec3 waterCrest = washColor * vec3(1.10, 1.06, 0.99) + vec3(0.020, 0.026, 0.020);
    washColor = mix(washColor, waterDeep, (1.0 - currentBand) * 0.30);
    washColor = mix(
      washColor,
      washColor * vec3(0.86, 0.93, 1.0),
      currentBand * (1.0 - currentStreak) * 0.18
    );
    washColor = mix(washColor, waterCrest, currentStreak * 0.38);

    // Soft cream watercolor foam flecks and elongated ripples riding crests.
    vec3 waterFoam = mix(vec3(0.98, 0.97, 0.92), uPaperColor, 0.35);
    float foamRipple = smoothstep(0.64, 0.90, layerMid * 0.4 + layerFast * 0.6)
      * smoothstep(0.35, 0.75, currentBand);
    washColor = mix(
      washColor,
      waterFoam,
      clamp(currentStreak * 0.20 + fineRipple * 0.14 + foamRipple * 0.26, 0.0, 0.52)
    );
  }
}

// Fresnel watercolor "wet-edge" pigment pooling: curved silhouettes pool
// richer, more saturated pigment along the drying rim with a whisper of warm
// sepia backrun, like translucent watercolor pooling on cotton paper.
if (uWashWetEdge > 0.001) {
  vec3 wetWorldNormal = normalize(vWashWorldNormal);
  vec3 wetViewDir = normalize(cameraPosition - vWashWorldPos);
  float rimDot = clamp(abs(dot(wetWorldNormal, wetViewDir)), 0.0, 1.0);
  float wetRim = pow(1.0 - rimDot, 2.2) * (0.65 + 0.35 * washGrain);
  float wetLuma = max(dot(washColor, vec3(0.2126, 0.7152, 0.0722)), 0.0001);
  vec3 wetSaturated = mix(vec3(wetLuma), washColor, 1.28)
    * vec3(0.91, 0.94, 1.00);
  washColor = mix(
    washColor,
    wetSaturated,
    clamp(wetRim * uWashWetEdge * 0.46, 0.0, 0.50)
  );
  vec3 warmSepiaBackrun = mix(washInk, vec3(0.46, 0.33, 0.23), 0.35);
  washColor = mix(
    washColor,
    warmSepiaBackrun,
    clamp(pow(1.0 - rimDot, 3.6) * uWashWetEdge * 0.16, 0.0, 0.20)
  );
}

// Organic wash-out rim: noise-warped radial fade that dissolves outer terrain
// and water into the cotton paper so the square grid never shows a hard edge.
float washRim = clamp(uWashRim, 0.0, 1.0);
if (washRim > 0.001 && uIslandRadius > 0.001) {
  vec2 washXZ = vWashWorldPos.xz;
  float rimRadius = length(washXZ)
    + (washNoise(washXZ * 0.35) - 0.5) * 3.2
    + (washNoise(washXZ * 0.9) - 0.5) * 1.4;
  float rimStart = uRimStart > 0.001 ? uRimStart : uIslandRadius * 0.55;
  float rimEnd = uRimEnd > 0.001 ? uRimEnd : uIslandRadius * 0.72;
  float rimFade = smoothstep(rimStart, rimEnd, rimRadius);
  washRimMask = rimFade * washRim;
  // Subtle pooled pigment edge just before the paper takes over.
  float backrun = rimFade * (1.0 - smoothstep(rimStart, rimEnd + 0.6, rimRadius));
  washColor = mix(washColor, washInk, backrun * 0.035);
  washColor = mix(washColor, washPaper, rimFade * washRim);
}

totalDiffuse = washColor;
totalSpecular *= 1.0 - washRimMask * 0.86;
totalEmissiveRadiance *= 1.0 - washRimMask * 0.82;
`;

type WashShader = {
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, { value: unknown }>;
};

const replaceFirst = (source: string, needle: string, replacement: string): string =>
  source.includes(needle) ? source.replace(needle, replacement) : source;

const clampUnit = (value: number | undefined, fallback: number): number => {
  const next = value ?? fallback;
  if (!Number.isFinite(next)) return fallback;
  return Math.min(1, Math.max(0, next));
};

/**
 * Creates a matte watercolor MeshStandardMaterial wired into the shared wash
 * uniforms. All colors, instance colors, maps, transparency and emissive paths
 * keep working; the wash is folded in at the output lighting stage.
 */
export function createWashMaterial(
  color: THREE.ColorRepresentation,
  uniforms: WashUniforms = washUniforms,
  opts: WashMaterialOptions = {},
): THREE.MeshStandardMaterial {
  const {
    sketchStrength,
    rimStrength,
    washStrength,
    grainStrength,
    bloomRadius,
    surfaceStyle,
    hatchStrength,
    wetEdgeStrength,
    roughness,
    metalness,
    ...materialParams
  } = opts;

  const sketch = clampUnit(sketchStrength, 1);
  const rim = clampUnit(rimStrength, 1);
  const tone = clampUnit(washStrength, 1);
  const grain = clampUnit(grainStrength, 1);
  const bloom = Number.isFinite(bloomRadius)
    ? Math.max(0.1, bloomRadius ?? 1)
    : 1;
  const styleId = WASH_SURFACE_STYLE_IDS[surfaceStyle ?? "default"] ?? 0;
  const hatch =
    hatchStrength === undefined
      ? 0.32
      : Number.isFinite(hatchStrength)
        ? Math.max(0, Math.min(1, hatchStrength))
        : 0.32;
  const wetEdge = clampUnit(wetEdgeStrength, 0);

  const material = new THREE.MeshStandardMaterial({
    color,
    ...materialParams,
    roughness: Math.max(0.9, roughness ?? 0.94),
    metalness: Math.min(0.04, Math.max(0, metalness ?? 0.02)),
  });

  material.onBeforeCompile = (shader) => {
    const washShader = shader as unknown as WashShader;
    if (washShader.vertexShader.includes("vWashWorldPos")) return;
    if (!washShader.vertexShader.includes("#include <project_vertex>")) return;
    if (!washShader.fragmentShader.includes(WASH_OUTGOING_LIGHT)) return;

    washShader.uniforms.uPaperColor = uniforms.uPaperColor;
    washShader.uniforms.uInkColor = uniforms.uInkColor;
    washShader.uniforms.uIslandRadius = uniforms.uIslandRadius;
    washShader.uniforms.uRimStart = uniforms.uRimStart;
    washShader.uniforms.uRimEnd = uniforms.uRimEnd;
    washShader.uniforms.uPaintCenters = uniforms.uPaintCenters;
    washShader.uniforms.uPaintCount = uniforms.uPaintCount;
    washShader.uniforms.uDusk = uniforms.uDusk;
    washShader.uniforms.uTime = uniforms.uTime;
    washShader.uniforms.uWashSketch = { value: sketch };
    washShader.uniforms.uWashRim = { value: rim };
    washShader.uniforms.uWashTone = { value: tone };
    washShader.uniforms.uWashGrain = { value: grain };
    washShader.uniforms.uWashBloomRadius = { value: bloom };
    washShader.uniforms.uWashStyle = { value: styleId };
    washShader.uniforms.uWashHatch = { value: hatch };
    washShader.uniforms.uWashWetEdge = { value: wetEdge };

    washShader.vertexShader = replaceFirst(
      washShader.vertexShader,
      "void main() {",
      `${VERTEX_PRELUDE}void main() {`,
    );
    washShader.vertexShader = replaceFirst(
      washShader.vertexShader,
      "#include <project_vertex>",
      `#include <project_vertex>\n${VERTEX_WORLD}`,
    );
    washShader.fragmentShader = replaceFirst(
      washShader.fragmentShader,
      "void main() {",
      `${FRAGMENT_PRELUDE}void main() {`,
    );
    washShader.fragmentShader = replaceFirst(
      washShader.fragmentShader,
      "#include <color_fragment>",
      `#include <color_fragment>\n${GRAIN_APPLY}`,
    );
    washShader.fragmentShader = replaceFirst(
      washShader.fragmentShader,
      WASH_OUTGOING_LIGHT,
      `${WASH_GRADE}\n${WASH_OUTGOING_LIGHT}`,
    );
  };

  // Surface style and hatching are uniform-driven, so all wash materials share
  // one compiled shader program without per-style recompiles.
  material.customProgramCacheKey = () => "village-pen-wash-v8";
  material.needsUpdate = true;
  return material;
}

/**
 * Disposes any module-level wash resources (shared textures or caches).
 * The wash shader is fully procedural today, so this resets shared uniforms
 * cleanly for remounts and is safe to call multiple times.
 */
export function disposeWashResources(): void {
  washUniforms.uPaintCount.value = 0;
  washUniforms.uDusk.value = 0;
  washUniforms.uTime.value = 0;
  washUniforms.uPaperColor.value.setHex(PAPER_COLOR);
  washUniforms.uInkColor.value.setHex(SEPIA_INK_COLOR);
  washUniforms.uRimStart.value = 0;
  washUniforms.uRimEnd.value = 0;
  for (const center of washUniforms.uPaintCenters.value) center.set(0, 0, 0);
}
