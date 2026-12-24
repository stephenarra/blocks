/**
 * Pen & wash watercolor paint system for the clean village engine.
 *
 * Zero-dependency Three.js module: every standard material is folded through a
 * shared "wash" shader that adds soft tonal banding, cold-press paper grain,
 * an airy sunlit warmth bloom around placed buildings, and an organic
 * noise-warped wash-out rim that dissolves the island into the cotton paper.
 */

import * as THREE from "three";

import { PAINTED_PALETTE } from "./palette";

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
  /** Shared directional sun used by foliage clumps and cel critters. */
  uSunDir: { value: THREE.Vector3 };
  /** wash-living-paint: resolved visualContract effects (neutral = authored look). */
  uLiveSaturation: { value: number };
  uLiveContrast: { value: number };
  uLiveMoss: { value: number };
  uLiveFrost: { value: number };
  uLiveEaves: { value: number };
  uLiveInk: { value: number };
  /** Drawn water height used for underside bounce. */
  uWaterY: { value: number };
  /** Golden-hour mix from the shared mood table. */
  uGold: { value: number };
}

export type WashSurfaceStyle =
  | "default"
  | "stone"
  | "plaster"
  | "thatch"
  | "timber"
  | "cliff"
  | "water"
  | "tile"
  | "shutter"
  | "foliage"
  | "meadow"
  | "rock";

const WASH_SURFACE_STYLE_IDS: Record<WashSurfaceStyle, number> = {
  default: 0,
  stone: 1,
  plaster: 2,
  thatch: 3,
  timber: 4,
  cliff: 5,
  water: 6,
  tile: 7,
  shutter: 8,
  foliage: 9,
  meadow: 10,
  rock: 11,
};

const DEFAULT_SUN_DIR = new THREE.Vector3(16, 26, 12).normalize();

const paletteUniforms = {
  meadowLit: { value: new THREE.Color(PAINTED_PALETTE.meadow.lit) },
  meadowShade: { value: new THREE.Color(PAINTED_PALETTE.meadow.shade) },
  plasterLit: { value: new THREE.Color(PAINTED_PALETTE.plaster.lit) },
  plasterShade: { value: new THREE.Color(PAINTED_PALETTE.plaster.shade) },
  timberShade: { value: new THREE.Color(PAINTED_PALETTE.timber.shade) },
  foliageLit: { value: new THREE.Color(PAINTED_PALETTE.foliage.lit) },
  foliageShade: { value: new THREE.Color(PAINTED_PALETTE.foliage.shade) },
  foliageDeep: { value: new THREE.Color(PAINTED_PALETTE.foliage.deep) },
  waterLit: { value: new THREE.Color(PAINTED_PALETTE.water.lit) },
  waterShade: { value: new THREE.Color(PAINTED_PALETTE.water.shade) },
  critterLit: { value: new THREE.Color(PAINTED_PALETTE.critter.lit) },
  critterShade: { value: new THREE.Color(PAINTED_PALETTE.critter.shade) },
  critterDeep: { value: new THREE.Color(PAINTED_PALETTE.critter.deep) },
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
  /** Optional shared shade pigment mixed into surfaces turned away from the sun. */
  shadeColor?: THREE.ColorRepresentation;
  /**
   * Surface classification written to the offscreen render-target alpha:
   * 0 = unpencilled ground/foliage, 0.6 = pencilled architecture/props,
   * -1 = leave alpha untouched. Defaults to 0.6 for opaque materials.
   */
  pencilMask?: number;
  /**
   * Multiplier on geometry-anchored rock stroke frequency. Small brook stones
   * need a higher value than cliff walls so the marks stay readable.
   */
  strokeScale?: number;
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
    uSunDir: { value: DEFAULT_SUN_DIR.clone() },
    uLiveSaturation: { value: 1 },
    uLiveContrast: { value: 1 },
    uLiveMoss: { value: 0 },
    uLiveFrost: { value: 0 },
    uLiveEaves: { value: 0 },
    uLiveInk: { value: 0 },
    uWaterY: { value: -0.05 },
    uGold: { value: 0 },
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

export const FRAGMENT_PRELUDE = /* glsl */ `
uniform vec3 uPaperColor;
uniform vec3 uInkColor;
uniform float uIslandRadius;
uniform float uRimStart;
uniform float uRimEnd;
uniform vec3 uPaintCenters[${WASH_MAX_PAINT_CENTERS}];
uniform int uPaintCount;
uniform float uDusk;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uMeadowLit;
uniform vec3 uMeadowShade;
uniform vec3 uPlasterLit;
uniform vec3 uPlasterShade;
uniform vec3 uTimberShade;
uniform vec3 uFoliageLit;
uniform vec3 uFoliageShade;
uniform vec3 uFoliageDeep;
uniform vec3 uWaterLit;
uniform vec3 uWaterShade;
uniform vec3 uWashShadeColor;
uniform float uWashHasShade;
uniform float uWashSketch;
uniform float uWashRim;
uniform float uWashTone;
uniform float uWashGrain;
uniform float uWashBloomRadius;
uniform float uWashStyle;
uniform float uWashHatch;
uniform float uWashWetEdge;
uniform float uWashMask;
uniform float uWashStrokeScale;
uniform float uLiveSaturation;
uniform float uLiveContrast;
uniform float uLiveMoss;
uniform float uLiveFrost;
uniform float uLiveEaves;
uniform float uLiveInk;
uniform float uWaterY;
uniform float uGold;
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

// Fade fine material-drawn joints before they shimmer at distance.
float washLineFade(float coord) {
  return 1.0 - smoothstep(0.20, 0.50, abs(fwidth(coord)));
}

// Brush dabs stay locked to the resting surface: facing chooses the plane,
// so strokes do not swim when the camera orbits.
float washPaperGrainAt(vec3 pos, vec3 normal) {
  vec3 facing = pow(abs(normalize(normal)), vec3(5.0));
  facing /= max(facing.x + facing.y + facing.z, 0.0001);
  float coarse =
    washNoise(pos.zy * vec2(2.2, 2.6) + vec2(3.1, 19.4)) * facing.x +
    washNoise(pos.xz * 2.2) * facing.y +
    washNoise(pos.xy * vec2(2.2, 2.6) + vec2(11.3, 4.7)) * facing.z;
  float stroke =
    washNoise(pos.zy * vec2(7.4, 2.1) + vec2(5.2, 1.4)) * facing.x +
    washNoise(pos.xz * vec2(2.4, 8.1)) * facing.y +
    washNoise(pos.xy * vec2(7.1, 2.3)) * facing.z;
  float fine = washNoise((pos.xy + pos.zz * vec2(0.7, 0.4)) * 10.5);
  return coarse * 0.62 + stroke * 0.24 + fine * 0.14;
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

float washLuma3(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

// Shift a lit wash toward a shared palette pigment while preserving its
// painted value — mixes hue like a painter rather than multiplying darker.
vec3 washShiftPigment(vec3 current, vec3 pigment, float amount) {
  float curL = max(washLuma3(current), 0.0001);
  float pigL = max(washLuma3(pigment), 0.0001);
  return mix(current, pigment * (curL / pigL), clamp(amount, 0.0, 1.0));
}

// Geometry-anchored rock strokes: pebble mottling, form-following washes,
// wet-edge pooling, waterline moss and pale grain. Fine marks fade with
// camera distance so overview cliffs stay quiet planes.
vec3 washPaintRock(
  vec3 washColor,
  vec3 washInk,
  float coverage,
  float strokeScale
) {
  if (coverage < 0.001) return washColor;
  vec3 n = normalize(vWashWorldNormal);
  vec3 tangent = cross(vec3(0.0, 1.0, 0.0), n);
  float tangentLen = length(tangent);
  tangent = tangentLen > 0.08 ? tangent / tangentLen : normalize(vec3(0.97, 0.0, 0.24));
  vec3 bitangent = normalize(cross(n, tangent));

  float scale = max(strokeScale, 0.35);
  float along = dot(vWashWorldPos, tangent) * scale;
  float across = dot(vWashWorldPos, bitangent) * scale;
  // Steep cliff faces lock strokes to world height so limestone beds stay
  // horizontal instead of running as vertical grain down the wall.
  float steep = 1.0 - smoothstep(0.32, 0.70, abs(n.y));
  along = mix(along, (vWashWorldPos.x * 0.86 + vWashWorldPos.z * 0.52) * scale, steep);
  across = mix(across, vWashWorldPos.y * scale, steep);
  float dist = distance(cameraPosition, vWashWorldPos);
  float fineFade = 1.0 - smoothstep(18.0, 46.0, dist);
  float sunLit = smoothstep(-0.08, 0.52, dot(n, normalize(uSunDir)));

  // Pebble mottling: broad limestone pools so stones read as painted rock
  // instead of blank paper or tiled masonry. Contrast stays high enough to
  // survive the watercolor flatten on small brook stones.
  float mottle = washFbm(vec2(along * 0.78, across * 0.70) + vec2(1.7, 4.2));
  vec3 mottleLit = washShiftPigment(
    washColor,
    mix(washColor, uPaperColor, 0.42),
    0.86
  );
  vec3 mottleShade = washShiftPigment(
    washColor,
    mix(washColor, washInk, 0.34),
    0.74
  );
  washColor = mix(
    washColor,
    mix(mottleShade, mottleLit, mottle),
    coverage * 0.90
  );
  float underside = smoothstep(0.18, -0.35, n.y);
  washColor = mix(washColor, mix(washColor, washInk, 0.22), underside * coverage * 0.28);
  float chip = washNoise(vec2(along * 2.1, across * 1.7) + vec2(8.4, 2.1));
  float mineralCrack = 1.0 - smoothstep(0.0, 0.07, abs(chip - 0.51));
  washColor = mix(
    washColor,
    washInk,
    mineralCrack * coverage * 0.18 * mix(0.40, 1.0, fineFade)
  );

  float wideWarp = washNoise(vec2(along * 1.15, across * 0.72) + vec2(2.4, 6.1));
  float wideAcross = across + (wideWarp - 0.5) * 0.38;
  float wideWave = sin(
    wideAcross * 6.4 + washNoise(vec2(along * 0.85, wideAcross * 1.3)) * 1.8
  );
  float wideBody = smoothstep(-0.18, 0.58, wideWave);
  float wideBreak = smoothstep(
    0.22,
    0.68,
    washNoise(vec2(along * 1.7, across * 1.1) + vec2(4.8, 1.6))
  );
  float wideStroke = wideBody * wideBreak;
  vec3 wideLit = washShiftPigment(washColor, mix(washColor, uPaperColor, 0.22), 0.64);
  vec3 wideShade = washShiftPigment(washColor, mix(washColor, washInk, 0.24), 0.52);
  washColor = mix(
    washColor,
    mix(wideShade, wideLit, sunLit),
    wideStroke * coverage * 0.46
  );

  float narrowWarp = washNoise(vec2(along * 2.4, across * 1.6) + vec2(7.2, 3.3));
  float narrowWave = sin((across + (narrowWarp - 0.5) * 0.22) * 17.5 + along * 1.4);
  float narrowStroke = smoothstep(0.42, 0.92, narrowWave)
    * smoothstep(
      0.28,
      0.7,
      washNoise(vec2(along * 3.1, across * 2.2) + vec2(1.4, 8.6))
    );
  washColor = mix(
    washColor,
    mix(washColor * 0.88, washColor * vec3(1.08, 1.05, 0.97), sunLit),
    narrowStroke * coverage * 0.34 * mix(0.45, 1.0, fineFade)
  );

  float bristle = sin(
    (across + washNoise(vec2(along * 4.2, across * 3.4)) * 0.18) * 36.0
  );
  float bristleMark = smoothstep(0.62, 0.94, bristle)
    * smoothstep(
      0.3,
      0.72,
      washNoise(vec2(along * 5.4, across * 2.8) + vec2(9.1, 2.2))
    );
  vec3 bristlePig = mix(
    washShiftPigment(washColor, washInk, 0.2),
    washColor * vec3(1.08, 1.05, 0.96),
    sunLit
  );
  washColor = mix(
    washColor,
    bristlePig,
    bristleMark * coverage * 0.22 * fineFade
  );

  float fleck = smoothstep(
    0.78,
    0.94,
    washNoise(vec2(along * 9.5, across * 7.2) + vec2(3.7, 5.5))
  );
  washColor = mix(
    washColor,
    mix(washColor, uPaperColor, 0.46),
    fleck * coverage * 0.28 * fineFade
  );

  // Wet-edge pooling: pigment gathers at the waterline and on damp undersides
  // with a cool slate-teal tint so rocks feel seated in the water.
  float waterline = 1.0 - smoothstep(0.02, 0.44, abs(vWashWorldPos.y - uWaterY));
  float wetZone = smoothstep(0.42, -0.06, vWashWorldPos.y - uWaterY);
  float damp = smoothstep(1.6, -0.2, vWashWorldPos.y);
  float wetNoise = washNoise(
    vWashWorldPos.xz * 2.6 * scale + vec2(vWashWorldPos.y * 1.8, 3.4)
  );
  float wetPool = max(max(waterline, wetZone * 0.82), damp * 0.56)
    * (0.55 + 0.45 * wetNoise);
  vec3 wetPigment = mix(washColor, washInk, 0.22) * vec3(0.84, 0.91, 0.94);
  washColor = mix(washColor, wetPigment, wetPool * coverage * 0.38);

  float ledge = smoothstep(0.18, 0.62, n.y);
  float mossNoise = washNoise(
    vWashWorldPos.xz * 2.3 * scale + vec2(vWashWorldPos.y * 1.4, 4.8)
  );
  float mossPatch = smoothstep(0.48, 0.80, mossNoise)
    * max(ledge * 0.85, max(damp * 0.55, waterline * 0.92));
  washColor = washShiftPigment(
    washColor,
    uFoliageShade,
    mossPatch * coverage * 0.44
  );
  return washColor;
}

`;

const GRAIN_APPLY = /* glsl */ `
float washGrainSample = washPaperGrainAt(vWashWorldPos, vWashWorldNormal);
float washGrainApplyAmt = 0.10 * uWashGrain;
if (uWashStyle > 4.5 && uWashStyle < 5.5) {
  float cliffSteepApply = 1.0 - smoothstep(0.35, 0.72, abs(normalize(vWashWorldNormal).y));
  washGrainApplyAmt *= mix(1.0, 0.12, cliffSteepApply);
}
diffuseColor.rgb *= 1.0 + (washGrainSample - 0.5) * washGrainApplyAmt;
`;

const WASH_OUTGOING_LIGHT =
  "vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;";

export const WASH_GRADE = /* glsl */ `
vec3 washPaper = uPaperColor;
vec3 washInk = uInkColor;
float washDusk = clamp(uDusk, 0.0, 1.0);
float washTone = clamp(uWashTone, 0.0, 1.5);
float washGrain = washPaperGrainAt(vWashWorldPos, vWashWorldNormal);
float washRimMask = 0.0;

vec3 washColor = totalDiffuse;
vec3 washLumaWeights = vec3(0.2126, 0.7152, 0.0722);

// Pigment sits on the paper: recover form light from albedo, then glaze
// three values that keep the source pigment dense on sunlit faces.
vec3 washPigment = max(diffuseColor.rgb, vec3(0.03));
vec3 washLightVec = totalDiffuse / washPigment;
float washLight = clamp(dot(washLightVec, washLumaWeights), 0.0, 2.0);
float washLit = smoothstep(0.50, 0.68, washLight);
float washDeep = 1.0 - smoothstep(0.28, 0.40, washLight);
float washMid = clamp(1.0 - washLit - washDeep, 0.0, 1.0);
float washPigLuma = dot(washPigment, washLumaWeights);
float washPigDark = 1.0 - smoothstep(0.06, 0.50, washPigLuma);
vec3 washLitTone = mix(washPaper, washPigment, mix(0.78, 0.96, washPigDark))
  * vec3(1.02, 1.008, 0.972);
vec3 washMidTone = mix(washPaper, washPigment, mix(0.88, 0.98, washPigDark))
  * vec3(0.94, 0.955, 1.00);
vec3 washDeepTone = mix(washPaper * 0.42, washPigment, mix(0.94, 0.995, washPigDark))
  * vec3(0.62, 0.66, 0.90) + washInk * 0.04;
vec3 washTriTone = washLitTone * washLit + washMidTone * washMid + washDeepTone * washDeep;
washColor = mix(washColor, washTriTone, clamp(washTone, 0.0, 1.0) * 0.58);

// Shared lit/shade palette: surfaces turned away from the sun shift hue
// toward their mixed shade pigment instead of just turning grey.
if (uWashHasShade > 0.5) {
  vec3 paletteNormal = normalize(vWashWorldNormal);
  float paletteSun = dot(paletteNormal, normalize(uSunDir));
  float paletteShade = smoothstep(0.34, -0.12, paletteSun);
  float curL = max(washLuma3(washColor), 0.0001);
  float shadeL = max(washLuma3(uWashShadeColor), 0.0001);
  vec3 shadeTarget = uWashShadeColor * (curL / shadeL);
  washColor = mix(washColor, shadeTarget * 0.74, paletteShade * 0.44);
}

float washLuma = max(dot(washColor, vec3(0.2126, 0.7152, 0.0722)), 0.0001);

// Soft watercolor tonal banding: gentle quantised value steps blended lightly
// so planar washes pool and break up without looking posterised.
float washBandCoord = washLuma * 4.0;
float washBand =
  (floor(washBandCoord) + smoothstep(0.34, 0.66, fract(washBandCoord))) / 4.0;
float washBandRatio = mix(1.0, clamp(washBand / washLuma, 0.72, 1.28), 0.22 * clamp(washTone, 0.0, 1.0));
washColor *= washBandRatio;

// Keep watercolor pigment vibrant; only a whisper of tonal cohesion.
washColor = mix(vec3(washLuma), washColor, 1.08);

// Warm cream highlights stay a glaze, not a bleach.
float washHighlight = smoothstep(0.52, 0.98, washLuma);
vec3 washCream = mix(vec3(1.0), vec3(1.05, 1.02, 0.94), 1.0 - washDusk * 0.35);
washColor *= mix(vec3(1.0), washCream, washHighlight * 0.18 * washTone);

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
// Lift the deepest shadow a little so pigment stays translucent on paper.
washColor = mix(
  washColor,
  max(washColor, washPaper * 0.28),
  washShadow * 0.12 * uWashWetEdge
);

// Contact shade is a cool pigment, not black: eaves, hulls and feet keep
// violet-blue in the crease instead of collapsing to charcoal.
vec3 washContactNormal = normalize(vWashWorldNormal);
float washContact = washDeep * (0.35 + 0.65 * (1.0 - clamp(washContactNormal.y, 0.0, 1.0)));
washColor = mix(
  washColor,
  washColor * vec3(0.78, 0.80, 0.96) + vec3(0.012, 0.014, 0.028),
  washContact * 0.22 * washTone
);

// Water throws a little teal back onto undersides near the drawn sheet.
float washNearWater = 1.0 - smoothstep(0.0, 0.62, vWashWorldPos.y - uWaterY);
float washUnderside = smoothstep(0.18, -0.42, washContactNormal.y);
washColor += vec3(0.018, 0.055, 0.058) * washNearWater * washUnderside
  * (1.0 - washDusk * 0.72);

// Golden hour warms the lit wash without bleaching the paper.
float washGold = clamp(uGold, 0.0, 1.0);
washColor *= mix(vec3(1.0), vec3(1.06, 1.01, 0.90), washGold * washLit * 0.55);

// Pigment pooling + cold-press paper tooth.
float washPool = smoothstep(0.62, 0.24, washGrain);
float washGrainGradeAmt = 0.15 * uWashGrain;
if (uWashStyle > 4.5 && uWashStyle < 5.5) {
  float cliffSteepGrade = 1.0 - smoothstep(0.35, 0.72, abs(normalize(vWashWorldNormal).y));
  washGrainGradeAmt *= mix(1.0, 0.12, cliffSteepGrade);
}
washColor *= 1.0 + (washGrain - 0.5) * washGrainGradeAmt;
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
float hatchStyle = floor(uWashStyle + 0.5);
if ((hatchStyle > 4.5 && hatchStyle < 5.5) || (hatchStyle > 10.5 && hatchStyle < 11.5)) {
  // Cliff walls and brook stones keep sedimentary beds and pebble mottling;
  // diagonal dip-pen hatch reads as wood grain on those faces.
  washHatchStrength *= 0.16;
}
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
    // Cheap meadow bounce: nearby grass warms cottage bases and path stones.
    float meadowBounce = smoothstep(0.42, 0.02, vWashWorldPos.y)
      * (0.55 + 0.45 * washNoise(vWashWorldPos.xz * 1.6 + vec2(8.2, 2.4)));
    washColor = washShiftPigment(washColor, uMeadowLit, meadowBounce * 0.26);

    // Waterline grounding: cool slate-teal wet-edge darkening and a whisper of
    // moss right near uWaterY so seawalls and piers feel seated in the water.
    float stoneWetZone = 1.0 - smoothstep(-0.04, 0.48, vWashWorldPos.y - uWaterY);
    float stoneWetNoise = washNoise(
      vec2(washWallCoord * 2.4, vWashWorldPos.y * 1.9) + vec2(2.1, 6.7)
    );
    float stoneWet = stoneWetZone * (0.58 + 0.42 * stoneWetNoise);
    vec3 stoneWetPigment = mix(washColor, washInk, 0.20) * vec3(0.84, 0.91, 0.93);
    washColor = mix(washColor, stoneWetPigment, stoneWet * 0.38);
    float stoneTideMoss = smoothstep(0.46, 0.78, stoneWetNoise) * stoneWetZone;
    washColor = washShiftPigment(washColor, uFoliageShade, stoneTideMoss * 0.26);
  } else if (washStyle < 2.5) {
    // Limewash: mostly bare warm plaster with broad trowel sweeps, pooled
    // shade toward the base, and almost no speckled weathering.
    float limePanel = washNoise(
      vWashWorldPos.xz * 0.9 + vec2(vWashWorldPos.y * 2.2, 3.1)
    );
    float limeSweep = sin(
      vWashWorldPos.y * 7.5 + vWashWorldPos.x * 2.2 + limePanel * 2.4
    );
    float limeStroke = smoothstep(0.72, 0.96, limeSweep)
      * smoothstep(
        0.42,
        0.72,
        washNoise(vWashWorldPos.xz * 0.7 + vec2(6.2, 1.4))
      );
    washColor = washShiftPigment(washColor, uPlasterLit, 0.16 + limeStroke * 0.08);
    float plasterDamp = smoothstep(1.4, -0.2, vWashWorldPos.y)
      * (0.55 + 0.45 * washNoise(vWashWorldPos.xz * 1.4 + vec2(1.7, 5.3)));
    washColor = washShiftPigment(washColor, uPlasterShade, plasterDamp * 0.28);
    float plasterBounce = smoothstep(0.28, 0.0, vWashWorldPos.y);
    washColor = washShiftPigment(washColor, uMeadowShade, plasterBounce * 0.14);
  } else if (washStyle < 3.5) {
    // Thatch: stacked straw courses turning down the roof slope with sparse
    // dry-brush tuft marks and moss tucked into the weather side.
    float thatchWobble = washNoise(
      vec2(washWallCoord * 4.0, vWashWorldPos.y * 1.7)
    );
    float thatchCourse = vWashWorldPos.y * 11.0 + thatchWobble * 0.55;
    float thatchF = fract(thatchCourse);
    float thatchRowIndex = floor(thatchCourse);
    float thatchRowLip = smoothstep(0.18, 0.0, thatchF);
    float thatchStroke = sin(
      washWallCoord * 12.5
        + sin(vWashWorldPos.y * 2.7 + thatchWobble * 2.1) * 1.7
    );
    float thatchLine = smoothstep(0.66, 0.94, thatchStroke);
    float thatchTuft = smoothstep(
      0.42,
      0.74,
      washNoise(vec2(washWallCoord * 6.4, vWashWorldPos.y * 3.4) + vec2(4.2, 1.1))
    );
    float thatchInk = (thatchRowLip * 0.42 + thatchLine * thatchTuft * 0.34)
      * (0.55 + 0.45 * thatchTuft);
    washColor = mix(washColor, washInk, clamp(thatchInk, 0.0, 1.0) * 0.17);
    washColor *= mix(0.95, 1.04, mod(thatchRowIndex, 2.0));

    float thatchMoss = smoothstep(
      0.56,
      0.86,
      washNoise(vWashWorldPos.xz * 2.4 + vec2(6.1, 2.4))
    ) * mix(0.35, 1.0, smoothstep(0.15, 0.78, washNormal.y));
    washColor = washShiftPigment(washColor, uFoliageShade, thatchMoss * 0.26);
  } else if (washStyle < 4.5) {
    // Timber: long oak grain ink lines running along the post, mixed with a
    // soft shade pigment instead of muddy grey.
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
    washColor = washShiftPigment(washColor, uTimberShade, 0.18);

    // Damp waterline band on dock pilings and waterside posts near uWaterY.
    float timberWetZone = 1.0 - smoothstep(-0.04, 0.42, vWashWorldPos.y - uWaterY);
    float timberWetNoise = washNoise(
      vec2(washWallCoord * 3.1, vWashWorldPos.y * 2.2) + vec2(5.4, 1.8)
    );
    float timberWet = timberWetZone * (0.60 + 0.40 * timberWetNoise);
    vec3 timberWetPigment = mix(washColor, washInk, 0.24) * vec3(0.84, 0.90, 0.92);
    washColor = mix(washColor, timberWetPigment, timberWet * 0.42);
    float timberTideMoss = smoothstep(0.50, 0.80, timberWetNoise) * timberWetZone;
    washColor = washShiftPigment(washColor, uFoliageShade, timberTideMoss * 0.24);
  } else if (washStyle < 5.5 || (washStyle > 9.5 && washStyle < 10.5)) {
    // Cliff (style 5) and painted meadow plinth (style 10). Cliff adds
    // sedimentary strata and fissure cracks gated to steep rock slopes; both
    // styles share the pooled two-tone meadow wash + slope-following strokes.
    if (washStyle < 5.5) {
    float cliffMask = smoothstep(0.78, 0.48, washNormal.y);
    float cliffDist = distance(cameraPosition, vWashWorldPos);
    float cliffFine = 1.0 - smoothstep(22.0, 52.0, cliffDist);
    // Limestone beds: broad pale and warm courses that stay readable at
    // overview, with broken block faces and shelf lips. Cliff walls keep
    // these sedimentary bands instead of pebble brush noise.
    float strata = vWashWorldPos.y * 1.65
      + (vWashWorldPos.x + vWashWorldPos.z) * 0.08
      + washNoise(
        vec2(vWashWorldPos.x * 0.9 + vWashWorldPos.z * 0.7, vWashWorldPos.y * 0.9)
      ) * 0.42;
    float bed = fract(strata);
    float lightBed = smoothstep(0.05, 0.22, bed) * (1.0 - smoothstep(0.40, 0.58, bed));
    float darkBed = smoothstep(0.55, 0.70, bed) * (1.0 - smoothstep(0.84, 0.98, bed));
    float bedBreak = smoothstep(
      0.14,
      0.55,
      washNoise(
        vec2(vWashWorldPos.x * 1.4 + vWashWorldPos.z * 1.1, floor(strata) * 1.3) + vec2(3.1, 7.4)
      )
    );
    washColor = mix(
      washColor,
      mix(washColor, uPaperColor, 0.36),
      lightBed * mix(0.62, 1.0, bedBreak) * 0.82 * cliffMask
    );
    washColor = mix(
      washColor,
      washShiftPigment(washColor, mix(washColor, washInk, 0.26), 0.62),
      darkBed * mix(0.62, 1.0, bedBreak) * 0.76 * cliffMask
    );

    float shelf = 1.0 - smoothstep(0.0, 0.14, min(bed, 1.0 - bed));
    float shelfBreak = smoothstep(
      0.22,
      0.66,
      washNoise(
        vec2(vWashWorldPos.x * 2.1 + vWashWorldPos.z * 1.6, floor(strata) * 1.8) + vec2(6.2, 1.9)
      )
    );
    washColor = mix(
      washColor,
      washInk,
      shelf * shelfBreak * 0.28 * cliffMask
    );

    float blockFace = washNoise(
      vec2(
        (vWashWorldPos.x + vWashWorldPos.z) * 1.15,
        floor(strata) * 1.7
      ) + vec2(2.8, 5.6)
    );
    float brokenFace = smoothstep(0.52, 0.78, blockFace) * cliffMask;
    washColor = mix(
      washColor,
      washShiftPigment(washColor, mix(washColor, washInk, 0.16), 0.50),
      brokenFace * 0.32
    );

    float fissureCoord = (vWashWorldPos.x + vWashWorldPos.z * 0.7) * 1.35
      + washNoise(vec2(vWashWorldPos.x * 1.7, vWashWorldPos.y * 1.1)) * 0.9;
    float fissureEdge = min(fract(fissureCoord), 1.0 - fract(fissureCoord));
    float fissureLine = 1.0 - smoothstep(0.0, 0.04, fissureEdge);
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
      clamp(fissureMask, 0.0, 1.0) * 0.10 * cliffMask * mix(0.35, 1.0, cliffFine)
    );

    float cliffMoss = smoothstep(0.62, 0.84, washNormal.y)
      * (0.45 + 0.55 * washNoise(vWashWorldPos.xz * 1.9 + vec2(4.6, 8.2)));
    float cliffWater = 1.0 - smoothstep(0.04, 0.55, abs(vWashWorldPos.y - uWaterY));
    float cliffWetNoise = washNoise(
      vWashWorldPos.xz * 2.2 + vec2(vWashWorldPos.y * 1.6, 7.1)
    );
    float crackMoss = cliffWater * smoothstep(0.50, 0.80, cliffWetNoise);
    washColor = washShiftPigment(
      washColor,
      uMeadowShade,
      (cliffMoss * 0.46 + crackMoss * 0.34) * cliffMask
    );
    float cliffWetEdge = cliffWater * (0.58 + 0.42 * cliffWetNoise) * cliffMask;
    vec3 cliffWetPigment = mix(washColor, washInk, 0.18) * vec3(0.85, 0.91, 0.93);
    washColor = mix(washColor, cliffWetPigment, cliffWetEdge * 0.32);
    }

    // Flat / gentle meadow: only two shared palette tones pool across the
    // ground with a soft dried backrun edge. Fine patterns are limited to thin
    // slope-following brush marks that dissolve with camera distance.
    float meadowMask = smoothstep(0.48, 0.78, washNormal.y);
    vec2 groundP = vWashWorldPos.xz;
    float poolField = washFbm(groundP * 0.17 + vec2(3.4, 8.1));
    float poolEdge = abs(poolField - 0.5);
    float poolTone = smoothstep(0.42, 0.58, poolField);
    float poolRim = smoothstep(0.055, 0.0, poolEdge);
    vec3 meadowPool = mix(uMeadowShade, uMeadowLit, poolTone);
    vec3 terrainWash = washShiftPigment(washColor, meadowPool, 0.32);
    terrainWash = washShiftPigment(terrainWash, meadowPool * 0.86, poolRim * 0.26);
    float finePoolField = washFbm(groundP * 0.62 + vec2(7.3, 2.1));
    vec3 finePool = mix(uMeadowShade, uMeadowLit, smoothstep(0.40, 0.60, finePoolField));
    terrainWash = washShiftPigment(terrainWash, finePool, 0.15);
    terrainWash *= 1.0 + (washGrain - 0.5) * 0.05 * poolTone;
    washColor = mix(washColor, terrainWash, meadowMask);

    // Thin strokes follow the local terrain slope (falling back to a gentle
    // wind direction on flat ground) and fade out into the distance so far
    // ground never turns to speckle.
    vec2 slopeGrad = washNormal.xz;
    float slopeMag = length(slopeGrad);
    vec2 flatDir = normalize(vec2(0.82, 0.57));
    vec2 slopeDir = slopeMag > 0.001 ? slopeGrad / slopeMag : flatDir;
    vec2 markDir = normalize(mix(flatDir, slopeDir, smoothstep(0.03, 0.30, slopeMag)));
    vec2 markAcross = vec2(-markDir.y, markDir.x);
    float mAlong = dot(groundP, markDir);
    float mAcross = dot(groundP, markAcross);
    float mWobble = washNoise(vec2(mAlong * 0.5, mAcross * 0.95) + vec2(2.3, 6.7)) - 0.5;
    float mWarped = mAcross + mWobble * 0.42;
    float markWave = sin(
      mWarped * 31.0
      + washNoise(vec2(mAlong * 1.6, mWarped * 2.2)) * 2.4
    );
    float markLine = smoothstep(0.76, 0.94, markWave);
    float markBreak = smoothstep(
      0.36,
      0.68,
      washNoise(vec2(mAlong * 0.62, mWarped * 2.4) + vec2(4.6, 1.9)) * 0.6
      + washNoise(vec2(mAlong * 0.28, mWarped * 1.1) + vec2(8.2, 3.7)) * 0.4
    );
    float markDist = distance(cameraPosition, vWashWorldPos);
    float markFade = 1.0 - smoothstep(18.0, 46.0, markDist);
    vec3 markTint = washShiftPigment(washColor, uMeadowLit, 0.85);
    washColor = mix(
      washColor,
      markTint * 1.04,
      markLine * markBreak * markFade * meadowMask * 0.44
    );

    // A sparse cooler shade stroke pass keeps the slope readable.
    float shadeWave = sin(
      mWarped * 23.0 + 1.7
      + washNoise(vec2(mAlong * 1.2 + 3.0, mWarped * 1.8)) * 2.1
    );
    float shadeMark = smoothstep(0.80, 0.95, shadeWave) * smoothstep(
      0.48,
      0.78,
      washNoise(vec2(mAlong * 0.5 + 7.1, mWarped * 2.0) + vec2(1.3, 5.8))
    );
    vec3 shadeTint = washShiftPigment(washColor, uMeadowShade, 0.8);
    washColor = mix(
      washColor,
      shadeTint * 0.91,
      shadeMark * markFade * meadowMask * 0.32
    );
  } else if (washStyle < 6.5) {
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

    // Troughs pool the shared painted water shade; crests lift softly toward
    // the sunlit water pigment so the brook reads as one translucent wash.
    vec3 waterDeep = mix(washColor, uWaterShade, 0.36);
    vec3 waterCrest = mix(washColor, uWaterLit, 0.30)
      + vec3(0.012, 0.012, 0.008);
    washColor = mix(washColor, waterDeep, (1.0 - currentBand) * 0.34);
    washColor = mix(
      washColor,
      washColor * vec3(0.90, 0.95, 1.0),
      currentBand * (1.0 - currentStreak) * 0.16
    );
    washColor = mix(washColor, waterCrest, currentStreak * 0.26);

    // Soft cream watercolor ripple fibres riding crests (bank-hugging foam is
    // painted as separate brush strokes in buildings.ts).
    vec3 waterFoam = mix(vec3(0.93, 0.88, 0.78), uPaperColor, 0.42);
    float foamRipple = smoothstep(0.64, 0.90, layerMid * 0.4 + layerFast * 0.6)
      * smoothstep(0.35, 0.75, currentBand);
    washColor = mix(
      washColor,
      waterFoam,
      clamp(currentStreak * 0.10 + fineRipple * 0.07 + foamRipple * 0.16, 0.0, 0.28)
    );
    // Cotton paper breathes through the pooled pigment: gently mute the teal
    // and let warm paper show in the brightest crests.
    float waterPigmentLuma = dot(washColor, vec3(0.2126, 0.7152, 0.0722));
    washColor = mix(washColor, vec3(waterPigmentLuma), 0.09);
    washColor = mix(washColor, uPaperColor, 0.04 + currentBand * 0.05);
  } else if (washStyle < 7.5) {
    // Roof tiles: overlapping rows of clay tiles turning down the slope with
    // staggered joints, a soft row shadow and moss gathered in the laps.
    float tileCourse = vWashWorldPos.y * 8.5
      + washNoise(vec2(washWallCoord * 2.2, vWashWorldPos.y * 1.3)) * 0.35;
    float tileF = fract(tileCourse);
    float tileRow = floor(tileCourse);
    float tileRowShadow = smoothstep(0.18, 0.0, tileF);
    float tileJointCoord = washWallCoord * 5.2 + mod(tileRow, 2.0) * 0.5
      + washNoise(vec2(washWallCoord * 2.4, tileRow * 2.7)) * 0.22;
    float tileJointEdge = min(fract(tileJointCoord), 1.0 - fract(tileJointCoord));
    float tileJoint = 1.0 - smoothstep(0.0, 0.055, tileJointEdge);
    float tileRound = 1.0 - smoothstep(0.0, 0.5, abs(fract(tileJointCoord) - 0.5));
    float tileInk = (tileRowShadow * 0.32 + tileJoint * 0.14)
      * (0.6 + 0.4 * tileRound);
    washColor = mix(washColor, washInk, clamp(tileInk, 0.0, 1.0) * 0.10);
    washColor *= mix(0.97, 1.03, mod(tileRow, 2.0));

    float tileMoss = smoothstep(
      0.60,
      0.86,
      washNoise(vWashWorldPos.xz * 2.1 + vec2(5.1, 3.4))
    ) * mix(0.3, 1.0, smoothstep(0.15, 0.8, washNormal.y));
    washColor = washShiftPigment(washColor, uFoliageShade, tileMoss * 0.30);
  } else if (washStyle < 8.5) {
    // Painted shutters: plank seams and louver slats suggested through the
    // wash, with cool sage pigment pooling in the recessed blades.
    float shutterPlank = fract(washWallCoord * 15.0);
    float plankSeam = 1.0 - smoothstep(
      0.0,
      0.10,
      min(shutterPlank, 1.0 - shutterPlank)
    );
    float louver = sin(
      vWashWorldPos.y * 44.0
        + washNoise(vec2(washWallCoord * 4.0, vWashWorldPos.y * 3.0)) * 0.9
    );
    float louverLine = smoothstep(0.52, 0.90, louver) * 0.62;
    washColor = mix(
      washColor,
      washInk,
      clamp(plankSeam * 0.42 + louverLine * 0.26, 0.0, 1.0) * 0.19
    );
    washColor = washShiftPigment(washColor, uFoliageShade, 0.07 + louverLine * 0.06);
  } else if (washStyle > 10.5 && washStyle < 11.5) {
    // Broken rock: painted strokes follow the form instead of masonry courses.
    washColor = washPaintRock(washColor, washInk, 1.0, uWashStrokeScale);
  } else {
    // Painted foliage clump: three flat shared-palette tones — deep interior
    // fold, cool shade, sunlit crest — with a clean turn and ragged painted
    // silhouette. Material color's red channel encodes clump role:
    // 0 = inner deep mass, 0.5 = mid crown, 1 = sunward outer clump.
    vec3 foliageNormal = normalize(vWashWorldNormal);
    vec3 foliageView = normalize(cameraPosition - vWashWorldPos);
    float foliageSun = dot(foliageNormal, normalize(uSunDir));
    float foliageRole = clamp(diffuseColor.r, 0.0, 1.0);
    float sunStep = smoothstep(0.08, 0.28, foliageSun) * 0.55
      + smoothstep(0.38, 0.58, foliageSun) * 0.45;
    float foliageTone = clamp(sunStep * 0.76 + foliageRole * 0.44 - 0.10, 0.0, 1.0);

    // Dappled watercolor foliage: overlapping leaf-cluster dabs break each
    // clump into layered light and shade instead of one flat pale blob.
    float leafDapple = washNoise(
      vWashWorldPos.xz * 6.5
        + vec2(vWashWorldPos.y * 5.2, vWashWorldPos.y * -3.7)
        + vec2(foliageRole * 11.0, 3.1)
    );
    float leafFine = washNoise(
      vWashWorldPos.xz * 15.0 + vec2(vWashWorldPos.y * 11.0, 5.7)
    );
    float leafStroke = smoothstep(
      0.32,
      0.78,
      leafDapple * 0.62 + leafFine * 0.38
    );
    foliageTone = clamp(
      foliageTone + (leafStroke - 0.5) * 0.34 + (leafDapple - 0.5) * 0.12,
      0.0,
      1.0
    );
    vec3 foliagePig = mix(
      uFoliageDeep,
      uFoliageShade,
      smoothstep(0.14, 0.46, foliageTone)
    );
    foliagePig = mix(foliagePig, uFoliageLit, smoothstep(0.58, 0.86, foliageTone));
    // Dry-brush pockets keep the sunward wash from bleaching out flat.
    float foliagePocket = smoothstep(0.55, 0.9, 1.0 - leafFine);
    foliagePig = mix(
      foliagePig,
      mix(uFoliageShade, uFoliageDeep, 0.35),
      foliagePocket * 0.2
    );
    foliagePig *= mix(1.0, 0.62, clamp(uDusk, 0.0, 1.0));
    foliagePig *= 1.0 + (washGrain - 0.5) * 0.12;

    // Ragged brush edge: discard pixels near the grazing silhouette with an
    // organic noise warp plus a finer leaf-jitter fringe.
    float edgeFacing = abs(dot(foliageNormal, foliageView));
    float edgeNoise = washNoise(
      vWashWorldPos.xz * 4.1 + vec2(vWashWorldPos.y * 2.6, 1.7)
    );
    float edgeFine = washNoise(
      vWashWorldPos.xz * 9.8 + vec2(2.3, vWashWorldPos.y * 6.4)
    );
    float edgeWarp = (edgeNoise - 0.5) * 0.68 + (edgeFine - 0.5) * 0.3;
    if (edgeFacing + edgeWarp < 0.28) discard;
    washColor = foliagePig;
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

// wash-living-paint: continuous visualContract effects folded into the shared
// wash in place (neutral uniforms leave the authored palette untouched).
{
  float liveLuma = max(dot(washColor, vec3(0.2126, 0.7152, 0.0722)), 0.0001);
  washColor = mix(vec3(liveLuma), washColor, uLiveSaturation);
  washColor = max(vec3(0.0), (washColor - vec3(0.5)) * uLiveContrast + vec3(0.5));

  if (uLiveEaves > 0.001) {
    float eaveMask = smoothstep(0.15, 1.8, vWashWorldPos.y)
      * (0.35 + 0.65 * washNoise(vWashWorldPos.xz * 2.7 + vec2(1.7, 5.2)));
    washColor *= mix(1.0, 0.86, uLiveEaves * eaveMask);
  }
  if (uLiveMoss > 0.001) {
    float mossMask = (1.0 - smoothstep(0.0, 1.35, vWashWorldPos.y))
      * smoothstep(0.36, 0.72, washNoise(vWashWorldPos.xz * 1.9 + vec2(4.1, 2.3)));
    vec3 mossPigment = washColor * vec3(0.72, 0.84, 0.62) + vec3(0.012, 0.018, 0.006);
    washColor = mix(washColor, mossPigment, clamp(uLiveMoss * mossMask * 0.55, 0.0, 0.55));
  }
  if (uLiveFrost > 0.001) {
    vec3 liveNormal = normalize(vWashWorldNormal);
    float frostMask = smoothstep(0.05, 0.85, liveNormal.y)
      * (0.42 + 0.58 * washNoise(vWashWorldPos.xz * 2.4 + vec2(8.6, 1.9)));
    vec3 frostPigment = mix(washColor, vec3(0.90, 0.95, 0.97), 0.62);
    washColor = mix(washColor, frostPigment, clamp(uLiveFrost * frostMask * 0.48, 0.0, 0.48));
  }
  if (uLiveInk > 0.001) {
    float inkMask = smoothstep(0.56, 0.86, washNoise(vWashWorldPos.xy * 4.2 + vec2(2.7, 9.1)));
    washColor = mix(washColor, washInk, clamp(uLiveInk * inkMask * 0.09, 0.0, 0.09));
  }
}

// Organic wash-out rim: noise-warped radial fade that dissolves outer terrain
// and water into the cotton paper so the square grid never shows a hard edge.
float washRim = clamp(uWashRim, 0.0, 1.0);
if (washRim > 0.001 && uIslandRadius > 0.001) {
  vec2 washXZ = vWashWorldPos.xz;
  float rimRadius = length(washXZ)
    + (washNoise(washXZ * 0.38) - 0.5) * 0.9
    + (washNoise(washXZ * 0.95) - 0.5) * 0.4;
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
    shadeColor,
    pencilMask,
    strokeScale,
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
  const wetEdge = clampUnit(wetEdgeStrength, 0.55);
  const maskValue =
    pencilMask !== undefined && Number.isFinite(pencilMask)
      ? Math.min(1, Math.max(0, pencilMask))
      : -1;
  const strokeScaleValue = Number.isFinite(strokeScale)
    ? Math.max(0.35, strokeScale ?? 1)
    : surfaceStyle === "rock"
      ? 9
      : surfaceStyle === "cliff"
        ? 1.35
        : 1;
  const hasShade = shadeColor !== undefined ? 1 : 0;
  const shadeValue = new THREE.Color(shadeColor ?? "#ffffff");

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
    washShader.uniforms.uSunDir = uniforms.uSunDir;
    washShader.uniforms.uLiveSaturation = uniforms.uLiveSaturation;
    washShader.uniforms.uLiveContrast = uniforms.uLiveContrast;
    washShader.uniforms.uLiveMoss = uniforms.uLiveMoss;
    washShader.uniforms.uLiveFrost = uniforms.uLiveFrost;
    washShader.uniforms.uLiveEaves = uniforms.uLiveEaves;
    washShader.uniforms.uLiveInk = uniforms.uLiveInk;
    washShader.uniforms.uWaterY = uniforms.uWaterY;
    washShader.uniforms.uGold = uniforms.uGold;
    washShader.uniforms.uMeadowLit = paletteUniforms.meadowLit;
    washShader.uniforms.uMeadowShade = paletteUniforms.meadowShade;
    washShader.uniforms.uPlasterLit = paletteUniforms.plasterLit;
    washShader.uniforms.uPlasterShade = paletteUniforms.plasterShade;
    washShader.uniforms.uTimberShade = paletteUniforms.timberShade;
    washShader.uniforms.uFoliageLit = paletteUniforms.foliageLit;
    washShader.uniforms.uFoliageShade = paletteUniforms.foliageShade;
    washShader.uniforms.uFoliageDeep = paletteUniforms.foliageDeep;
    washShader.uniforms.uWaterLit = paletteUniforms.waterLit;
    washShader.uniforms.uWaterShade = paletteUniforms.waterShade;
    washShader.uniforms.uWashShadeColor = { value: shadeValue };
    washShader.uniforms.uWashHasShade = { value: hasShade };
    washShader.uniforms.uWashSketch = { value: sketch };
    washShader.uniforms.uWashRim = { value: rim };
    washShader.uniforms.uWashTone = { value: tone };
    washShader.uniforms.uWashGrain = { value: grain };
    washShader.uniforms.uWashBloomRadius = { value: bloom };
    washShader.uniforms.uWashStyle = { value: styleId };
    washShader.uniforms.uWashHatch = { value: hatch };
    washShader.uniforms.uWashWetEdge = { value: wetEdge };
    washShader.uniforms.uWashMask = { value: maskValue };
    washShader.uniforms.uWashStrokeScale = { value: strokeScaleValue };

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
    washShader.fragmentShader = replaceFirst(
      washShader.fragmentShader,
      "#include <opaque_fragment>",
      `#include <opaque_fragment>\nif ( uWashMask >= 0.0 ) gl_FragColor.a = uWashMask;`,
    );
  };

  // Surface style and hatching are uniform-driven, so all wash materials share
  // one compiled shader program without per-style recompiles.
  material.customProgramCacheKey = () => "village-pen-wash-v24";
  material.needsUpdate = true;
  return material;
}

export interface PaintedCritterMaterialOptions {
  map?: THREE.Texture | null;
  side?: THREE.Side;
  color?: THREE.ColorRepresentation;
}

const CRITTER_FRAGMENT_PRELUDE = /* glsl */ `
uniform vec3 uSunDir;
uniform float uDusk;
uniform vec3 uCritterLit;
uniform vec3 uCritterShade;
uniform vec3 uCritterDeep;

float critterLuma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}
`;

const CRITTER_CEL_GRADE = /* glsl */ `
vec3 critterBase = max(diffuseColor.rgb, vec3(0.001));
float critterBaseL = max(critterLuma(critterBase), 0.001);
vec3 critterNormal = normalize(normal);
vec3 critterSun = normalize((viewMatrix * vec4(normalize(uSunDir), 0.0)).xyz);
float critterDot = dot(critterNormal, critterSun);
// Clean three-tone turn: sunlit face, cool shade body, deep fold in the
// darkest turn away from the light. Crisp bands keep characters slightly
// sharper than the washed land while the post pass inks their edges.
float critterLitMask = smoothstep(0.08, 0.15, critterDot);
float critterDeepMask = 1.0 - smoothstep(-0.38, -0.26, critterDot);
vec3 critterLitPig = uCritterLit
  * (critterBaseL / max(critterLuma(uCritterLit), 0.001));
vec3 critterShadePig = uCritterShade
  * (critterBaseL / max(critterLuma(uCritterShade), 0.001));
vec3 critterDeepPig = uCritterDeep
  * (critterBaseL / max(critterLuma(uCritterDeep), 0.001));
vec3 critterLitTone = mix(critterBase, critterLitPig, 0.24) * 1.06;
vec3 critterShadeTone = mix(critterBase, critterShadePig, 0.46) * 0.70;
vec3 critterDeepTone = mix(critterBase, critterDeepPig, 0.60) * 0.48;
vec3 critterTone = mix(critterShadeTone, critterLitTone, critterLitMask);
critterTone = mix(critterTone, critterDeepTone, critterDeepMask);
critterTone *= mix(1.0, 0.55, clamp(uDusk, 0.0, 1.0));
vec3 outgoingLight = critterTone;
`;

/**
 * Creates a flat three-tone cel material for 3D village characters (GLB
 * critters and Hero Studio actors). Preserves texture maps and skinning via
 * MeshStandardMaterial while replacing lighting with a clean lit / shade /
 * deep-fold turn mixed from the shared critter palette pigments.
 */
export function createPaintedCritterMaterial(
  options: PaintedCritterMaterialOptions = {},
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    map: options.map ?? null,
    color: options.color ?? "#ffffff",
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.15,
    side: options.side ?? THREE.DoubleSide,
  });

  material.onBeforeCompile = (shader) => {
    const celShader = shader as unknown as WashShader;
    if (celShader.fragmentShader.includes("critterLuma")) return;
    if (!celShader.fragmentShader.includes(WASH_OUTGOING_LIGHT)) return;

    celShader.uniforms.uSunDir = washUniforms.uSunDir;
    celShader.uniforms.uDusk = washUniforms.uDusk;
    celShader.uniforms.uCritterLit = paletteUniforms.critterLit;
    celShader.uniforms.uCritterShade = paletteUniforms.critterShade;
    celShader.uniforms.uCritterDeep = paletteUniforms.critterDeep;

    celShader.fragmentShader = replaceFirst(
      celShader.fragmentShader,
      "void main() {",
      `${CRITTER_FRAGMENT_PRELUDE}void main() {`,
    );
    celShader.fragmentShader = replaceFirst(
      celShader.fragmentShader,
      WASH_OUTGOING_LIGHT,
      CRITTER_CEL_GRADE,
    );
  };

  material.customProgramCacheKey = () => "village-critter-cel-v1";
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
  washUniforms.uSunDir.value.copy(DEFAULT_SUN_DIR);
  washUniforms.uLiveSaturation.value = 1;
  washUniforms.uLiveContrast.value = 1;
  washUniforms.uLiveMoss.value = 0;
  washUniforms.uLiveFrost.value = 0;
  washUniforms.uLiveEaves.value = 0;
  washUniforms.uLiveInk.value = 0;
  washUniforms.uWaterY.value = -0.05;
  washUniforms.uGold.value = 0;
  for (const center of washUniforms.uPaintCenters.value) center.set(0, 0, 0);
}
