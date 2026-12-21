/**
 * Pen-and-ink + watercolor paper post-processing composer for the clean
 * village engine.
 *
 * Zero-dependency Three.js module: renders the scene into a color + depth
 * render target, then draws a full-screen quad that gathers noisy surface
 * detail into a depth-guided soft Kuwahara / bilateral watercolor wash,
 * settles pigment into the cotton paper with mid-tone granulation, detects
 * silhouettes with a linearized-depth Sobel and luminance creases with a
 * perceptual Sobel, lays dark walnut dip-pen ink along them with a slight
 * hand-inked wobble, grades the pigment with warm highlights and cool
 * slate-umber shadows, and multiplies cold-press paper tooth + a warm
 * parchment vignette over the whole frame.
 */

import * as THREE from "three";

import { setInkViewportHeight } from "./sketchGeometry";

export interface WatercolorComposer {
  render(duskFactor: number, elapsed: number): void;
  setSize(width: number, height: number, pixelRatio: number): void;
  dispose(): void;
}

const PAPER_TEXTURE_URL = "/textures/village/watercolor-paper.jpg";

/** Mean luminance (0..1) of the scanned paper texture, used to recentre grain. */
const PAPER_TEXTURE_MEAN = 0.952;

const VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tPaper;
uniform vec2 uResolution;
uniform vec2 uTexel;
uniform float uNear;
uniform float uFar;
uniform float uDusk;
uniform float uTime;
uniform float uPaperReady;
uniform float uPaperMean;
uniform mat4 uInvViewProj;

varying vec2 vUv;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

// ---- Look tuning ----
// Light depth-guided soft Kuwahara wash finish (broader on unlined ground,
// finer on pencilled buildings). Kept low so pencil/ink detail survives.
const float WASH_FLATTEN_STRENGTH = 0.34;
// Pigment granulation amplitude: peaks in mid-tone washes, absent on bare paper.
const float GRANULATION_STRENGTH = 0.26;
// Cold-press paper tooth contrast multiplied over the finished frame.
const float PAPER_TOOTH_STRENGTH = 0.22;
// Overall dip-pen ink weight along silhouettes and luminance creases.
const float INK_STRENGTH = 1.0;
// Darker pigment pooling just inside silhouettes.
const float WET_EDGE_STRENGTH = 0.44;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float proceduralPaper(vec2 p) {
  float coarse = valueNoise(p * 19.0) * 0.42
    + valueNoise(p * 43.0 + vec2(7.3, 11.9)) * 0.3;
  float fine = valueNoise(p * 131.0 + vec2(3.7, 19.1)) * 0.28;
  return clamp(coarse + fine, 0.0, 1.0);
}

// The scene renders into a linear working-space target; this perceptual proxy
// gives shadow creases enough weight for the luminance Sobel.
float lumaAt(vec2 uv) {
  vec3 c = max(texture2D(tColor, uv).rgb, vec3(0.0));
  return sqrt(dot(c, LUMA));
}

float linearizeDepth(float rawDepth) {
  float z = rawDepth * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(uFar + uNear - z * (uFar - uNear), 0.0001);
}

float depthAt(vec2 uv) {
  return linearizeDepth(texture2D(tDepth, uv).x);
}

vec3 worldFromDepth(vec2 uv, float rawDepth) {
  vec4 clip = vec4(uv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
  vec4 world = uInvViewProj * clip;
  return world.xyz / max(abs(world.w), 1e-5);
}

vec3 linearToSrgb(vec3 c) {
  vec3 clamped = max(c, vec3(0.0));
  vec3 lo = clamped * 12.92;
  vec3 hi = 1.055 * pow(clamped, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), clamped));
}

float lumaSobel(vec2 centerUv, vec2 stepUv) {
  vec2 o = stepUv;
  float tl = lumaAt(centerUv + vec2(-1.0, 1.0) * o);
  float tc = lumaAt(centerUv + vec2(0.0, 1.0) * o);
  float tr = lumaAt(centerUv + vec2(1.0, 1.0) * o);
  float ml = lumaAt(centerUv + vec2(-1.0, 0.0) * o);
  float mr = lumaAt(centerUv + vec2(1.0, 0.0) * o);
  float bl = lumaAt(centerUv + vec2(-1.0, -1.0) * o);
  float bc = lumaAt(centerUv + vec2(0.0, -1.0) * o);
  float br = lumaAt(centerUv + vec2(1.0, -1.0) * o);
  float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
  float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
  return sqrt(gx * gx + gy * gy) * 0.25;
}

float depthSobel(
  vec2 centerUv,
  vec2 stepUv,
  out float centerDepth,
  out float skyInvolved,
  out float innerMask
) {
  vec2 o = stepUv;
  float rTl = texture2D(tDepth, centerUv + vec2(-1.0, 1.0) * o).x;
  float rTc = texture2D(tDepth, centerUv + vec2(0.0, 1.0) * o).x;
  float rTr = texture2D(tDepth, centerUv + vec2(1.0, 1.0) * o).x;
  float rMl = texture2D(tDepth, centerUv + vec2(-1.0, 0.0) * o).x;
  float rC = texture2D(tDepth, centerUv).x;
  float rMr = texture2D(tDepth, centerUv + vec2(1.0, 0.0) * o).x;
  float rBl = texture2D(tDepth, centerUv + vec2(-1.0, -1.0) * o).x;
  float rBc = texture2D(tDepth, centerUv + vec2(0.0, -1.0) * o).x;
  float rBr = texture2D(tDepth, centerUv + vec2(1.0, -1.0) * o).x;

  float tl = linearizeDepth(rTl);
  float tc = linearizeDepth(rTc);
  float tr = linearizeDepth(rTr);
  float ml = linearizeDepth(rMl);
  float mr = linearizeDepth(rMr);
  float bl = linearizeDepth(rBl);
  float bc = linearizeDepth(rBc);
  float br = linearizeDepth(rBr);
  centerDepth = linearizeDepth(rC);
  float neighborAvg = (tl + tc + tr + ml + mr + bl + bc + br) * 0.125;
  innerMask = smoothstep(
    0.0,
    0.035,
    (neighborAvg - centerDepth) / max(centerDepth, 0.001)
  );

  float maxRaw = max(
    max(max(rTl, rTc), max(rTr, rMl)),
    max(max(rMr, rBl), max(rBc, rBr))
  );
  maxRaw = max(maxRaw, rC);
  skyInvolved = step(0.9995, maxRaw);

  float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
  float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
  return sqrt(gx * gx + gy * gy) * 0.25;
}

void main() {
  float dusk = clamp(uDusk, 0.0, 1.0);
  vec2 aspectUv = vUv * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);

  // Sample the crisp scene pigment first so the wash pass can flatten it
  // before ink, grading, and paper finish are applied.
  vec3 rawLinear = max(texture2D(tColor, vUv).rgb, vec3(0.0));
  vec3 centerColor = linearToSrgb(rawLinear);
  float centerRawDepth = texture2D(tDepth, vUv).x;
  // Render-target alpha carries the material mask: 0 = unlined natural
  // ground/foliage (broad wash, almost no ink), 0.6 = pencilled architecture
  // and props (finer wash, readable dip-pen contour).
  float surfaceMask = clamp(texture2D(tColor, vUv).a, 0.0, 1.0);
  float pencilled = smoothstep(0.15, 0.55, surfaceMask);
  // Detect untouched cream paper/sky so wash effects stay off the sheet.
  float paperByColor = 1.0 - smoothstep(
    0.05,
    0.14,
    distance(centerColor, vec3(0.965, 0.933, 0.859))
  );
  float creamPaper = centerRawDepth >= 0.9995
    ? paperByColor
    : paperByColor * (1.0 - pencilled);

  // Paper tooth stays locked to the sheet on bare cream, and to the world
  // on painted surfaces so orbiting the island does not swim the grain.
  vec3 worldPos = worldFromDepth(vUv, centerRawDepth);
  vec2 sheetUv = aspectUv * 2.35;
  vec2 worldUv = worldPos.xz * 0.46 + vec2(worldPos.y * 0.23, worldPos.y * 0.17);
  vec2 paperUv = mix(worldUv, sheetUv, creamPaper);
  float procedural = proceduralPaper(mix(worldUv * 1.35, aspectUv * 3.2, creamPaper));
  float paperTooth = procedural;
  if (uPaperReady > 0.5) {
    float scanned = clamp(texture2D(tPaper, paperUv).r, 0.0, 1.0);
    // The scan is bright and low-contrast; recentre around its mean and lift
    // the tooth so the grain reads like textured cotton paper.
    paperTooth = clamp(0.5 + (scanned - uPaperMean) * 5.0, 0.0, 1.0);
    paperTooth = mix(paperTooth, procedural, 0.2);
  }

  // Depth-guided soft Kuwahara / bilateral watercolor wash. A compact 8-tap
  // ring (two taps per quadrant, alternating inner/outer radii) gathers noisy
  // polygon, grass and foliage flecks into broad translucent washes. Taps are
  // gated by linear depth so buildings and critters stay crisp and pale washes
  // never bleed across silhouettes; untouched cream paper skips the ring.
  vec3 washLinear = rawLinear;
  if (centerRawDepth < 0.9995) {
    float centerLinearDepth = linearizeDepth(centerRawDepth);
    float broadRadius = clamp(
      min(uResolution.x, uResolution.y) / 62.0,
      3.5,
      9.0
    );
    float fineRadius = clamp(
      min(uResolution.x, uResolution.y) / 150.0,
      1.8,
      4.2
    );
    float washRadius = mix(broadRadius, fineRadius, pencilled);
    float flattenStrength =
      WASH_FLATTEN_STRENGTH * mix(1.12, 0.78, pencilled);
    vec3 washSum = rawLinear * 2.0;
    float washWeight = 2.0;
    // Seed each quadrant lightly with center pigment so a silhouette keeps its
    // own hue when every surrounding tap is depth-gated away.
    vec3 sectorSum0 = rawLinear * 0.05;
    vec3 sectorSum1 = rawLinear * 0.05;
    vec3 sectorSum2 = rawLinear * 0.05;
    vec3 sectorSum3 = rawLinear * 0.05;
    float sectorW0 = 0.05;
    float sectorW1 = 0.05;
    float sectorW2 = 0.05;
    float sectorW3 = 0.05;
    float sectorQ0 = dot(rawLinear, rawLinear) * 0.05;
    float sectorQ1 = dot(rawLinear, rawLinear) * 0.05;
    float sectorQ2 = dot(rawLinear, rawLinear) * 0.05;
    float sectorQ3 = dot(rawLinear, rawLinear) * 0.05;

    for (int n = 0; n < 8; ++n) {
      float angle = float(n) * 0.78539816 + 0.39269908;
      vec2 dir = vec2(cos(angle), sin(angle));
      float radius = washRadius * (mod(float(n), 2.0) < 0.5 ? 0.62 : 1.0);
      vec2 tapUv = clamp(vUv + uTexel * dir * radius, vec2(0.0), vec2(1.0));
      vec3 pigment = max(texture2D(tColor, tapUv).rgb, vec3(0.0));
      float dz = depthAt(tapUv) - centerLinearDepth;
      vec3 delta = pigment - rawLinear;

      float depthGate = exp(-dz * dz * 2.6);
      float colorGate = 0.14 + 0.86 * exp(-dot(delta, delta) * 1.35);
      float washW = depthGate * colorGate;
      washSum += pigment * washW;
      washWeight += washW;

      float sectorQ = dot(pigment, pigment);
      if (dir.x >= 0.0) {
        if (dir.y >= 0.0) {
          sectorSum0 += pigment * washW;
          sectorW0 += washW;
          sectorQ0 += sectorQ * washW;
        } else {
          sectorSum1 += pigment * washW;
          sectorW1 += washW;
          sectorQ1 += sectorQ * washW;
        }
      } else {
        if (dir.y >= 0.0) {
          sectorSum2 += pigment * washW;
          sectorW2 += washW;
          sectorQ2 += sectorQ * washW;
        } else {
          sectorSum3 += pigment * washW;
          sectorW3 += washW;
          sectorQ3 += sectorQ * washW;
        }
      }
    }

    vec3 wash = washSum / max(washWeight, 1e-4);
    vec3 sectorMean0 = sectorSum0 / max(sectorW0, 1e-4);
    vec3 sectorMean1 = sectorSum1 / max(sectorW1, 1e-4);
    vec3 sectorMean2 = sectorSum2 / max(sectorW2, 1e-4);
    vec3 sectorMean3 = sectorSum3 / max(sectorW3, 1e-4);
    float sectorVar0 = max(
      sectorQ0 / max(sectorW0, 1e-4) - dot(sectorMean0, sectorMean0),
      0.0
    );
    float sectorVar1 = max(
      sectorQ1 / max(sectorW1, 1e-4) - dot(sectorMean1, sectorMean1),
      0.0
    );
    float sectorVar2 = max(
      sectorQ2 / max(sectorW2, 1e-4) - dot(sectorMean2, sectorMean2),
      0.0
    );
    float sectorVar3 = max(
      sectorQ3 / max(sectorW3, 1e-4) - dot(sectorMean3, sectorMean3),
      0.0
    );
    // Soft Kuwahara: prefer the flattest quadrant so nearby edges stay crisp
    // while busy interior texture dissolves into one uniform pool of pigment.
    float sectorK = 105.0;
    float sectorE0 = exp(-sectorVar0 * sectorK);
    float sectorE1 = exp(-sectorVar1 * sectorK);
    float sectorE2 = exp(-sectorVar2 * sectorK);
    float sectorE3 = exp(-sectorVar3 * sectorK);
    vec3 sectorWash = (sectorMean0 * sectorE0 + sectorMean1 * sectorE1
      + sectorMean2 * sectorE2 + sectorMean3 * sectorE3)
      / max(sectorE0 + sectorE1 + sectorE2 + sectorE3, 1e-4);

    vec3 softLinear = mix(wash, sectorWash, 0.82);
    float washGate = (1.0 - creamPaper) * flattenStrength;
    washLinear = mix(rawLinear, softLinear, washGate);
  }

  // Pigment: grade the washed color in perceptual space.
  vec3 color = linearToSrgb(washLinear);
  float luma = dot(color, LUMA);

  // Two-frequency dip-pen nib wobble: a coarse organic drift plus a fine nib
  // tremor keeps long silhouettes gently wavering like hand-drawn pen lines.
  vec2 driftSeed = vUv * 28.0;
  vec2 drift = vec2(
    valueNoise(driftSeed),
    valueNoise(driftSeed + vec2(17.3, 29.1))
  ) - 0.5;
  vec2 tremorSeed = vUv * 115.0;
  vec2 tremor = vec2(
    valueNoise(tremorSeed),
    valueNoise(tremorSeed + vec2(41.7, 23.9))
  ) - 0.5;
  vec2 wobble = (drift * 1.05 + tremor * 0.45) * uTexel;
  vec2 inkUv = vUv + wobble;

  float lumaGrad = lumaSobel(inkUv, uTexel);
  float centerDepth = 10.0;
  float skyInvolved = 0.0;
  float innerSilhouette = 0.0;
  float depthGrad = depthSobel(
    inkUv,
    uTexel,
    centerDepth,
    skyInvolved,
    innerSilhouette
  );
  float relGrad = depthGrad / max(centerDepth, 1.0);

  // Fade ink on distant terrain so the horizon stays airy instead of blobby.
  float proximity = 1.0 - smoothstep(34.0, 98.0, min(centerDepth, 120.0));
  float depthAtten = mix(0.18, 1.0, proximity);

  // Where terrain has dissolved into the paper background (same color as the
  // sky), suppress the depth outline so the island rim never shows a grid edge.
  float colorGate = skyInvolved > 0.5
    ? smoothstep(0.004, 0.035, lumaGrad)
    : mix(0.6, 1.0, smoothstep(0.003, 0.03, lumaGrad));

  // Grass, leaves and far hills carry the unlined material mask (0), so ink is
  // nearly absent there while pencilled architecture keeps readable contour.
  float inkSurface = mix(0.06, 1.0, pencilled);
  float innerInk = mix(0.12, 1.0, innerSilhouette);
  float depthInk = smoothstep(0.025, 0.22, relGrad)
    * depthAtten
    * colorGate
    * innerInk
    * inkSurface;
  float lumaInk = smoothstep(0.055, 0.22, lumaGrad)
    * mix(0.40, 1.0, proximity)
    * inkSurface;

  // Low-frequency nib pressure: outlines taper and swell organically like a
  // dip pen instead of holding one uniform computer stroke weight.
  float nibVariation = 0.72 + 0.38 * valueNoise(vUv * 18.0);
  float lineVariation = (0.86 + 0.28 * paperTooth) * nibVariation;
  float inkAmount = max(depthInk * 0.62, lumaInk * 0.24) * lineVariation;
  // Pool ink at silhouette peaks and sharp corners, gated entirely by the
  // gradients above so clean cream paper never picks up any tint.
  float inkPool = smoothstep(0.42, 0.95, max(depthInk, lumaInk));
  inkAmount *= 1.0 + inkPool * 0.22;
  // Paper tooth very slightly breaks up the ink so it sits absorbed into the
  // cotton sheet rather than pasted on top of pixels.
  inkAmount *= mix(0.84, 1.0, paperTooth);
  inkAmount = clamp(inkAmount * INK_STRENGTH, 0.0, 0.92);

  // Warm sunlit highlight lift, kept close to bare cream paper.
  float highlight = smoothstep(0.55, 0.98, luma);
  vec3 warmLift = vec3(1.022, 1.004, 0.955);
  vec3 sunlit = color * warmLift + vec3(0.007, 0.005, 0.0);
  color = mix(color, sunlit, highlight * (0.34 - dusk * 0.14));

  // Cool slate-umber shadows.
  float shadow = smoothstep(0.50, 0.06, luma);
  vec3 coolShadow = mix(vec3(0.90, 0.94, 1.0), vec3(0.76, 0.82, 1.0), dusk);
  vec3 umberLift = vec3(0.009, 0.008, 0.013) * (0.4 + 0.6 * dusk);
  color = mix(
    color,
    color * coolShadow + umberLift,
    shadow * (0.22 + dusk * 0.12)
  );

  // Wet-edge pigment pooling: real watercolor dries darker and more chromatic
  // just inside silhouettes, while two washes meeting leave a darker seam.
  float seamGradColor =
    length(
      linearToSrgb(max(texture2D(tColor, vUv + vec2(uTexel.x * 2.2, 0.0)).rgb, vec3(0.0)))
      - linearToSrgb(max(texture2D(tColor, vUv - vec2(uTexel.x * 2.2, 0.0)).rgb, vec3(0.0)))
    )
    + length(
      linearToSrgb(max(texture2D(tColor, vUv + vec2(0.0, uTexel.y * 2.2)).rgb, vec3(0.0)))
      - linearToSrgb(max(texture2D(tColor, vUv - vec2(0.0, uTexel.y * 2.2)).rgb, vec3(0.0)))
    );
  float innerPool = smoothstep(0.05, 0.62, innerSilhouette)
    * (1.0 - creamPaper)
    * (centerRawDepth < 0.9995 ? 1.0 : 0.0);
  float seamPool = smoothstep(0.10, 0.42, seamGradColor)
    * (1.0 - creamPaper)
    * (centerRawDepth < 0.9995 ? 1.0 : 0.18)
    * (1.0 - smoothstep(0.025, 0.16, relGrad));
  float poolLuma = dot(color, LUMA);
  vec3 innerPigment = mix(vec3(poolLuma), color, 1.18)
    * vec3(0.81, 0.82, 0.80);
  color = mix(
    color,
    innerPigment,
    clamp(innerPool * WET_EDGE_STRENGTH, 0.0, 0.50)
  );
  vec3 seamPigment = mix(vec3(poolLuma), color, 1.20)
    * vec3(0.80, 0.79, 0.76);
  color = mix(color, seamPigment, clamp(seamPool * 0.26, 0.0, 0.34));

  // Pigment granulation: paper valleys settle darker, ridges catch a touch
  // more light. The pigment*(1-pigment) and mid-tone terms make the grain
  // strongest in half-tone washes and vanish on pure whites/tones, while the
  // cream-paper gate keeps untouched sheet completely clean.
  float postLuma = dot(color, LUMA);
  float midTone = clamp(4.0 * postLuma * (1.0 - postLuma), 0.0, 1.0);
  float granule = (paperTooth - 0.5) * 2.0;
  vec3 pigment = clamp(color, 0.0, 1.0);
  color += granule * GRANULATION_STRENGTH * (1.0 - creamPaper)
    * mix(0.25, 1.0, midTone) * pigment * (1.0 - pigment);
  color = max(color, vec3(0.0));

  // Dark walnut dip-pen ink over silhouettes and creases.
  vec3 inkColor = mix(vec3(0.173, 0.133, 0.106), vec3(0.115, 0.095, 0.115), dusk * 0.6);
  color = mix(color, inkColor, inkAmount);

  // Cold-press paper tooth across the whole frame.
  color *= 1.0 + (paperTooth - 0.5) * PAPER_TOOTH_STRENGTH;

  // Warm parchment edge vignette.
  vec2 edge = (vUv - 0.5) * vec2(1.08, 1.18);
  float vignette = smoothstep(0.38, 0.86, length(edge));
  vec3 parchment = mix(vec3(0.9, 0.84, 0.72), vec3(0.7, 0.68, 0.76), dusk);
  color = mix(color, color * parchment, vignette * 0.34);

  // Tiny dither to keep sky/parchment gradients free of banding.
  color += (hash12(vUv * uResolution) - 0.5) / 255.0;

  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

function createFallbackPaperTexture(): THREE.DataTexture {
  const texture = new THREE.DataTexture(
    new Uint8Array([255, 255, 255, 255]),
    1,
    1,
    THREE.RGBAFormat
  );
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createWatercolorComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera
): WatercolorComposer {
  const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  depthTexture.format = THREE.DepthFormat;
  depthTexture.minFilter = THREE.NearestFilter;
  depthTexture.magFilter = THREE.NearestFilter;

  const renderTarget = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
    stencilBuffer: false,
  });
  renderTarget.texture.colorSpace = THREE.NoColorSpace;
  renderTarget.depthTexture = depthTexture;

  const fallbackPaper = createFallbackPaperTexture();
  let loadedPaper: THREE.Texture | null = null;
  let disposed = false;

  const uniforms = {
    tColor: { value: renderTarget.texture },
    tDepth: { value: depthTexture },
    tPaper: { value: fallbackPaper as THREE.Texture },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTexel: { value: new THREE.Vector2(1, 1) },
    uNear: { value: camera.near },
    uFar: { value: camera.far },
    uDusk: { value: 0 },
    uTime: { value: 0 },
    uPaperReady: { value: 0 },
    uPaperMean: { value: PAPER_TEXTURE_MEAN },
    uInvViewProj: { value: new THREE.Matrix4() },
  };

  const invViewProj = uniforms.uInvViewProj.value;

  if (typeof window !== "undefined") {
    const loader = new THREE.TextureLoader();
    loader.load(
      PAPER_TEXTURE_URL,
      (texture) => {
        if (disposed) {
          texture.dispose();
          return;
        }
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.generateMipmaps = false;
        texture.colorSpace = THREE.NoColorSpace;
        texture.anisotropy = Math.min(
          4,
          renderer.capabilities.getMaxAnisotropy()
        );
        texture.needsUpdate = true;
        loadedPaper = texture;
        uniforms.tPaper.value = texture;
        uniforms.uPaperReady.value = 1;
      },
      undefined,
      () => {
        // Keep the 1x1 fallback; the shader falls back to procedural tooth.
      }
    );
  }

  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });

  const quad = new THREE.Mesh(geometry, material);
  quad.frustumCulled = false;
  const postScene = new THREE.Scene();
  postScene.add(quad);
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  return {
    render(duskFactor: number, elapsed: number): void {
      if (disposed) return;
      uniforms.uDusk.value = THREE.MathUtils.clamp(duskFactor, 0, 1);
      uniforms.uTime.value = elapsed;
      uniforms.uNear.value = camera.near;
      uniforms.uFar.value = camera.far;
      camera.updateMatrixWorld();
      invViewProj
        .copy(camera.projectionMatrix)
        .multiply(camera.matrixWorldInverse)
        .invert();

      renderer.setRenderTarget(renderTarget);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(postScene, postCamera);
    },

    setSize(width: number, height: number, pixelRatio: number): void {
      const ratio = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
      const targetWidth = Math.max(1, Math.floor(width * ratio));
      const targetHeight = Math.max(1, Math.floor(height * ratio));
      renderTarget.setSize(targetWidth, targetHeight);
      depthTexture.image.width = targetWidth;
      depthTexture.image.height = targetHeight;
      uniforms.uResolution.value.set(targetWidth, targetHeight);
      uniforms.uTexel.value.set(1 / targetWidth, 1 / targetHeight);
      setInkViewportHeight(Math.max(1, height));
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      postScene.remove(quad);
      geometry.dispose();
      material.dispose();
      renderTarget.dispose();
      depthTexture.dispose();
      fallbackPaper.dispose();
      if (loadedPaper) {
        loadedPaper.dispose();
        loadedPaper = null;
      }
      uniforms.tPaper.value = fallbackPaper;
    },
  };
}
