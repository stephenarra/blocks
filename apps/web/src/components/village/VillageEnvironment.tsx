import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { VillageTimeOfDay } from "@blocks/core";
import { StorybookPostStack } from "@/components/village/StorybookPostStack";
import { applyStorybookWatercolor } from "@/components/village/storybookShader";
import { sampleVillageWind } from "@/components/village/villageWind";

const DAY_SUN = new THREE.Color("#fff1d4");
const DUSK_SUN = new THREE.Color("#a8c8f5");
const GOLDEN_SUN = new THREE.Color("#ffd08a");
/** Sky blend at the end of golden hour, just before Dusk takes over. */
const GOLDEN_BLEND = 0.28;
/** Sun leads the sky along the day→dusk path so it sits lower on the horizon. */
const GOLDEN_SUN_LEAD = 0.85;
const DAY_SKY = new THREE.Color("#d4e6f8");
const DUSK_SKY = new THREE.Color("#5b7cb5");
const DAY_GROUND = new THREE.Color("#8ca47a");
const DUSK_GROUND = new THREE.Color("#2c3d5c");
const DAY_BACKGROUND = new THREE.Color("#d8e6ee");
const DUSK_BACKGROUND = new THREE.Color("#1e2f4f");
const DAY_FOG = new THREE.Color("#dfeae8");
const DUSK_FOG = new THREE.Color("#23375a");
const DAY_RIM = new THREE.Color("#f6e7cc");
const DUSK_RIM = new THREE.Color("#f2a86e");
const DAY_WATER = new THREE.Color("#5ca2ad");
const DUSK_WATER = new THREE.Color("#264568");
const DAY_SEABED = new THREE.Color("#346f85");
const DUSK_SEABED = new THREE.Color("#152b47");

const DAY_SUN_POS = new THREE.Vector3(17, 14, 11);
const DUSK_SUN_POS = new THREE.Vector3(-7, 16, -13);
const DAY_RIM_POS = new THREE.Vector3(-14, 11, -16);
const DUSK_RIM_POS = new THREE.Vector3(1.5, 2.6, -18);
const DAY_SUN_TUPLE: [number, number, number] = [17, 14, 11];
const DUSK_SUN_TUPLE: [number, number, number] = [-7, 16, -13];
const DAY_RIM_TUPLE: [number, number, number] = [-14, 11, -16];
const DUSK_RIM_TUPLE: [number, number, number] = [1.5, 2.6, -18];
const DAY_CLOUD = new THREE.Color("#faf6ee");
const DUSK_CLOUD = new THREE.Color("#5b6e94");
const DAY_FOG_ARGS: [string, number, number] = ["#dfeae8", 50, 135];
const DUSK_FOG_ARGS: [string, number, number] = ["#23375a", 42, 115];
const CLOUD_COUNT = 22;
const CLOUD_HEX = ["#f7f1e4", "#f4e7d6", "#e7d6ee", "#f3e4c8", "#efe2f3", "#f8f3ea"];

const scratch = new THREE.Color();
const scratchSun = new THREE.Vector3();
const scratchRim = new THREE.Vector3();
const cloudDummy = new THREE.Object3D();
const cloudWind = { dx: 0, dz: 0, strength: 0, gust: 0 };

const MAX_LANTERNS = 16;

const ignoreRaycast: THREE.Object3D["raycast"] = () => undefined;

const WATER_VERTEX_HEADER = /* glsl */ `
uniform float uTime;
uniform sampler2D uWaterField;
uniform float uHasField;
varying vec3 vWaterWorld;
varying float vInField;
varying float vShore;
varying vec2 vFlow;
varying float vDepth;
`;

const WATER_FRAGMENT_HEADER = /* glsl */ `
uniform float uTime;
uniform float uDusk;
uniform float uLanternCount;
uniform vec3 uLanterns[${MAX_LANTERNS}];
varying vec3 vWaterWorld;
varying float vInField;
varying float vShore;
varying vec2 vFlow;
varying float vDepth;

float basinRim(vec2 xz) {
  float n = sin(xz.x * 0.72 + xz.y * 0.55) * 0.045;
  n += sin(xz.y * 1.15 - xz.x * 0.62) * 0.03;
  return length(xz / vec2(7.65, 7.65)) + n;
}
`;

const LANTERN_GLOW = Array.from({ length: MAX_LANTERNS }, (_, index) => {
  const phase = (index * 1.73).toFixed(2);
  return `{
  float live = step(${index}.5, uLanternCount);
  vec2 delta = vWaterWorld.xz - uLanterns[${index}].xz;
  float dist = length(delta);
  float pool = smoothstep(6.2, 0.25, dist);
  float flick = 0.84 + 0.16 * sin(uTime * 2.5 + ${phase});
  float streak = exp(-abs(delta.x) * 1.35) * exp(-delta.y * delta.y * 0.22);
  lantern += live * pool * flick * (0.55 + 0.85 * streak);
}`;
}).join("\n");

const WATER_VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
vec3 waterBase = (modelMatrix * vec4(position, 1.0)).xyz;
vec2 fieldUv = (waterBase.xz + vec2(10.0)) / 20.0;
float inside = uHasField;
inside *= step(0.0, fieldUv.x) * step(fieldUv.x, 1.0);
inside *= step(0.0, fieldUv.y) * step(fieldUv.y, 1.0);
vec4 field = texture2D(uWaterField, clamp(fieldUv, 0.0, 1.0));
float shore = (field.r - 0.5) * 10.0;
vec2 flow = (field.gb - 0.5) * 2.0;
float depth = field.a;
vWaterWorld = waterBase;
vInField = inside;
vShore = shore;
vFlow = flow;
vDepth = depth;
float oceanRipple = sin(position.x * 0.42 + uTime * 0.8) * cos(position.y * 0.36 - uTime * 0.55);
float swell = sin((position.x + position.y) * 0.16 + uTime * 0.32);
float phase0 = fract(uTime * 0.12);
float phase1 = fract(phase0 + 0.5);
float flowLen = length(flow);
vec2 flowDir = flow / max(flowLen, 0.0001);
float along0 = dot(waterBase.xz, flowDir) * 1.7 + phase0 * 6.28318;
float along1 = dot(waterBase.xz, flowDir) * 1.7 + phase1 * 6.28318;
float flowWave = mix(sin(along1), sin(along0), abs(phase0 * 2.0 - 1.0));
float oceanDisp = (oceanRipple * 0.45 + swell * 0.28) * 0.004;
float creekDisp = flowWave * (0.003 + flowLen * 0.002);
transformed.z += mix(oceanDisp, creekDisp, inside);
`;

const WATER_FRAGMENT_BODY = /* glsl */ `
#include <opaque_fragment>
vec3 shallow = mix(vec3(0.420, 0.690, 0.735), vec3(0.165, 0.295, 0.435), uDusk);
vec3 deep = mix(vec3(0.245, 0.495, 0.585), vec3(0.088, 0.175, 0.295), uDusk);
float wash = sin(vWaterWorld.x * 0.35 + vWaterWorld.z * 0.28 + uTime * 0.18) * 0.5
           + sin(vWaterWorld.z * 0.52 - vWaterWorld.x * 0.31 - uTime * 0.14) * 0.5;
float depthWash = smoothstep(0.05, 0.88, clamp(vDepth, 0.0, 1.0));
vec3 waterBaseColor = mix(shallow, deep, clamp(depthWash * 0.72 + 0.18 + wash * 0.06, 0.0, 1.0));
vec3 creek = mix(gl_FragColor.rgb, waterBaseColor, 0.88);
// Whisper-thin calm shoreline foam right where water meets the bank
float shoreDist = abs(vShore);
float shoreEdge = 1.0 - smoothstep(0.015, 0.13, shoreDist);
float lace = 0.8 + 0.2 * sin(vWaterWorld.x * 2.4 + vWaterWorld.z * 1.9 + uTime * 0.5);
vec3 cream = mix(vec3(0.97, 0.96, 0.92), vec3(0.68, 0.76, 0.84), uDusk);
creek = mix(creek, cream, shoreEdge * lace * 0.46);
// Gentle slow sunlit shimmer by day
float glint = pow(max(0.0, sin(vWaterWorld.x * 1.6 + vWaterWorld.z * 1.2 - uTime * 0.65)
                             * cos(vWaterWorld.x * 1.1 - vWaterWorld.z * 1.8 + uTime * 0.42)), 5.0);
creek += vec3(0.22, 0.25, 0.22) * glint * (1.0 - uDusk) * 0.55;
// Warm golden lantern reflections at dusk
float lantern = 0.0;
${LANTERN_GLOW}
creek += vec3(1.22, 0.84, 0.40) * lantern * uDusk * 0.65;
gl_FragColor.rgb = creek;
// Keep water strictly inside the organic floating island's river channel (no outer ocean ring!)
float rimMask = 1.0 - smoothstep(0.95, 1.01, basinRim(vWaterWorld.xz));
float channel = max(1.0 - smoothstep(0.02, 0.28, vShore), smoothstep(0.01, 0.12, vDepth));
float basinMask = rimMask * channel * vInField;
if (basinMask < 0.03) discard;
gl_FragColor.a *= basinMask;
`;

const SKY_DOME_VERTEX = /* glsl */ `
varying vec3 vSkyDir;
void main() {
  vSkyDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_DOME_FRAGMENT = /* glsl */ `
uniform float uDusk;
varying vec3 vSkyDir;
void main() {
  float h = clamp(vSkyDir.y * 0.5 + 0.5, 0.0, 1.0);
  // Day: warm sunlit cream-mist below/horizon blending smoothly to soft pastel watercolor sky blue
  vec3 dayBottom = vec3(0.91, 0.89, 0.84);
  vec3 dayHorizon = vec3(0.89, 0.92, 0.93);
  vec3 dayZenith = vec3(0.66, 0.80, 0.90);
  vec3 daySky = mix(dayBottom, dayHorizon, smoothstep(0.18, 0.48, h));
  daySky = mix(daySky, dayZenith, smoothstep(0.46, 0.88, h));

  // Dusk: soft twilight slate below/horizon blending up to velvety starry storybook indigo
  vec3 duskBottom = vec3(0.14, 0.21, 0.34);
  vec3 duskHorizon = vec3(0.20, 0.30, 0.46);
  vec3 duskZenith = vec3(0.08, 0.13, 0.24);
  vec3 duskSky = mix(duskBottom, duskHorizon, smoothstep(0.18, 0.48, h));
  duskSky = mix(duskSky, duskZenith, smoothstep(0.46, 0.88, h));

  gl_FragColor = vec4(mix(daySky, duskSky, uDusk), 1.0);
}
`;

const STAR_VERTEX = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform float uDusk;
uniform float uPixelRatio;
varying float vTwinkle;
varying float vAlpha;
void main() {
  if (uDusk < 0.02) {
    vTwinkle = 0.0;
    vAlpha = 0.0;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  float twinkle = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (0.7 + aSeed * 1.3) + aSeed * 20.0), 1.7);
  vTwinkle = twinkle;
  float distFade = smoothstep(62.0, 16.0, -mvPosition.z);
  vAlpha = twinkle * smoothstep(0.08, 0.72, uDusk) * distFade;
  gl_PointSize = clamp((1.05 + twinkle * 1.25) * uPixelRatio * (40.0 / max(-mvPosition.z, 1.0)), 1.0, 7.0);
}
`;

const STAR_FRAGMENT = /* glsl */ `
varying float vTwinkle;
varying float vAlpha;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float d = dot(q, q);
  if (d > 1.0) discard;
  float falloff = smoothstep(1.0, 0.15, d);
  vec3 color = vec3(0.8, 0.86, 1.0) * (0.5 + 0.65 * vTwinkle);
  gl_FragColor = vec4(color, falloff * vAlpha);
}
`;

const MOTE_VERTEX = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform float uDusk;
uniform float uPixelRatio;
varying float vAlpha;
varying float vWarm;
void main() {
  float drift = uTime * (0.12 + aSeed * 0.08);
  vec3 p = position;
  p.x += sin(drift + aSeed * 6.28318) * (0.7 + aSeed);
  p.y += sin(drift * 0.65 + aSeed * 3.1) * 0.28;
  p.z += cos(drift * 0.82 + aSeed * 2.2) * (0.65 + aSeed * 0.55);
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  float twinkle = 0.7 + 0.3 * sin(uTime * (1.3 + aSeed) + aSeed * 12.0);
  vWarm = uDusk;
  vAlpha = twinkle * mix(0.22, 0.78, uDusk);
  gl_PointSize = clamp(mix(2.3, 3.5, uDusk) * twinkle * uPixelRatio * (32.0 / max(-mvPosition.z, 0.8)), 1.0, 14.0);
}
`;

const MOTE_FRAGMENT = /* glsl */ `
uniform float uDusk;
varying float vAlpha;
varying float vWarm;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float d = dot(q, q);
  if (d > 1.0) discard;
  float falloff = smoothstep(1.0, 0.05, d);
  float core = smoothstep(0.42, 0.0, d);
  vec3 pollen = vec3(0.9, 0.82, 0.55);
  vec3 firefly = vec3(1.55, 0.98, 0.42);
  vec3 color = mix(pollen, firefly, vWarm);
  color += firefly * core * uDusk * 0.45;
  gl_FragColor = vec4(color, falloff * vAlpha);
}
`;

const createRng = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
};

const createPointGeometry = (positions: Float32Array, seeds: Float32Array): THREE.BufferGeometry => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  geometry.computeBoundingSphere();
  return geometry;
};

const SEABED_CLIP = /* glsl */ `
float n = sin(vBasinWorld.x * 0.72 + vBasinWorld.z * 0.55) * 0.045;
n += sin(vBasinWorld.z * 1.15 - vBasinWorld.x * 0.62) * 0.03;
float rim = length(vBasinWorld.xz / vec2(7.65, 7.65)) + n;
if (rim > 1.0) discard;
vec2 fieldUv = (vBasinWorld.xz + vec2(10.0)) / 20.0;
float inside = uHasField;
inside *= step(0.0, fieldUv.x) * step(fieldUv.x, 1.0);
inside *= step(0.0, fieldUv.y) * step(fieldUv.y, 1.0);
vec4 field = texture2D(uWaterField, clamp(fieldUv, 0.0, 1.0));
float shore = (field.r - 0.5) * 10.0;
float depth = field.a;
float channel = max(1.0 - smoothstep(0.02, 0.25, shore), smoothstep(0.02, 0.15, depth));
if (inside < 0.5 || channel < 0.08) discard;
`;

const createCloudGeometry = (): THREE.BufferGeometry => {
  const blobs: readonly (readonly [number, number, number, number, number])[] = [
    [0, 0, 0, 1, 0.46],
    [0.92, 0.05, 0.1, 0.74, 0.4],
    [-0.86, 0.03, -0.06, 0.68, 0.38],
    [0.2, 0.08, -0.72, 0.58, 0.36],
    [-0.22, 0.04, 0.74, 0.52, 0.34],
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  let offset = 0;
  for (let b = 0; b < blobs.length; b += 1) {
    const blob = blobs[b];
    if (!blob) continue;
    const [x, y, z, radius, sy] = blob;
    const sphere = new THREE.SphereGeometry(radius, 12, 8);
    const pos = sphere.getAttribute("position");
    const nrm = sphere.getAttribute("normal");
    const idx = sphere.getIndex();
    for (let i = 0; i < pos.count; i += 1) {
      positions.push(pos.getX(i) + x, pos.getY(i) * (sy / radius) + y, pos.getZ(i) + z);
      normals.push(nrm.getX(i), nrm.getY(i) * (radius / sy), nrm.getZ(i));
    }
    if (idx) {
      for (let i = 0; i < idx.count; i += 1) indices.push(idx.getX(i) + offset);
    }
    offset += pos.count;
    sphere.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.name = "village-cloud-puff";
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  geometry.normalizeNormals();
  geometry.computeBoundingSphere();
  return geometry;
};

interface CloudPuff {
  angle: number;
  radius: number;
  y: number;
  sx: number;
  sy: number;
  sz: number;
  phase: number;
  spin: number;
  hex: string;
}

export interface VillageEnvironmentProps {
  timeOfDay: VillageTimeOfDay;
  /**
   * 0..1 through the current Day while Play mode is running.
   * Leave unset in Sandbox so Day and Dusk keep their original look.
   */
  dayProgress?: number;
  enablePost?: boolean;
  /**
   * 128×128 RGBA field covering world xz [-10, 10].
   * R = 0.5 + signed shore distance * 0.1, G/B = 0.5 + flow * 0.5, A = depth 0..1.
   */
  waterFieldTexture?: THREE.DataTexture | null;
  /** World positions of lanterns and hearth lights. The first 16 drive dusk reflections. */
  lanternPositions?: readonly [number, number, number][];
}

/**
 * Day-to-dusk light, a floating storybook diorama, and a painterly river basin.
 * Colors ease in useFrame so lantern bloom and the horizon crossfade together.
 */
export function VillageEnvironment({
  timeOfDay,
  dayProgress,
  enablePost,
  waterFieldTexture = null,
  lanternPositions,
}: VillageEnvironmentProps) {
  const post = enablePost ?? true;
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const sunRef = useRef<THREE.DirectionalLight>(null);
  const rimRef = useRef<THREE.DirectionalLight>(null);
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const blend = useRef(timeOfDay === "dusk" ? 1 : 0);
  const golden = useRef(0);
  const sunLead = useRef(timeOfDay === "dusk" ? 1 : 0);
  const scripted = useRef(dayProgress !== undefined);
  const dayProgressRef = useRef(dayProgress);
  dayProgressRef.current = dayProgress;
  const bootDusk = useRef(timeOfDay === "dusk");
  const waterTime = useRef({ value: 0 });
  const waterFieldRef = useRef(waterFieldTexture);
  waterFieldRef.current = waterFieldTexture;
  const lanternPositionsRef = useRef(lanternPositions);
  lanternPositionsRef.current = lanternPositions;

  const lookTarget = useMemo(() => new THREE.Object3D(), []);
  const lanternSlots = useMemo(
    () => Array.from({ length: MAX_LANTERNS }, () => new THREE.Vector3()),
    [],
  );

  const fallbackField = useMemo(() => {
    const texture = new THREE.DataTexture(new Uint8Array([128, 128, 128, 170]), 1, 1);
    texture.colorSpace = THREE.NoColorSpace;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    texture.name = "village-water-field-fallback";
    return texture;
  }, []);

  const waterUniforms = useMemo(
    () => ({
      uTime: waterTime.current,
      uDusk: { value: bootDusk.current ? 1 : 0 },
      uHasField: { value: 0 },
      uWaterField: { value: fallbackField as THREE.Texture },
      uLanterns: { value: lanternSlots },
      uLanternCount: { value: 0 },
    }),
    [fallbackField, lanternSlots],
  );

  const waterMaterial = useMemo(() => {
    const material = new THREE.MeshStandardMaterial({
      color: bootDusk.current ? "#1a314e" : "#41788a",
      roughness: 0.42,
      metalness: 0.04,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    material.onBeforeCompile = (shader) => {
      if (!shader.fragmentShader.includes("#include <opaque_fragment>")) return;
      shader.uniforms.uTime = waterUniforms.uTime;
      shader.uniforms.uDusk = waterUniforms.uDusk;
      shader.uniforms.uHasField = waterUniforms.uHasField;
      shader.uniforms.uWaterField = waterUniforms.uWaterField;
      shader.uniforms.uLanterns = waterUniforms.uLanterns;
      shader.uniforms.uLanternCount = waterUniforms.uLanternCount;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\n${WATER_VERTEX_HEADER}`)
        .replace("#include <begin_vertex>", WATER_VERTEX_BODY);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${WATER_FRAGMENT_HEADER}`)
        .replace("#include <opaque_fragment>", WATER_FRAGMENT_BODY);
    };
    material.customProgramCacheKey = () => "village-watercolor-river";
    return applyStorybookWatercolor(material, {
      cacheKey: "storybook-water",
      grainStrength: 0.1,
      pigmentPooling: 0.16,
      warmCoolShift: 0.14,
      inkRimStrength: 0.2,
    });
  }, [waterUniforms]);

  const seabedMaterial = useMemo(() => {
    const material = new THREE.MeshStandardMaterial({
      color: bootDusk.current ? "#1f344d" : "#4b7a8c",
      roughness: 1,
      metalness: 0,
    });
    material.onBeforeCompile = (shader) => {
      if (!shader.fragmentShader.includes("#include <opaque_fragment>")) return;
      shader.uniforms.uHasField = waterUniforms.uHasField;
      shader.uniforms.uWaterField = waterUniforms.uWaterField;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\nvarying vec3 vBasinWorld;`)
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>\nvBasinWorld = (modelMatrix * vec4(position, 1.0)).xyz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>\nuniform float uHasField;\nuniform sampler2D uWaterField;\nvarying vec3 vBasinWorld;`,
        )
        .replace("#include <opaque_fragment>", `#include <opaque_fragment>\n${SEABED_CLIP}`);
    };
    material.customProgramCacheKey = () => "village-riverbed";
    return applyStorybookWatercolor(material, {
      cacheKey: "storybook-seabed",
      grainStrength: 0.32,
      pigmentPooling: 0.4,
      warmCoolShift: 0.3,
      inkRimStrength: 0.28,
    });
  }, [waterUniforms]);

  const atmosphere = useMemo(() => {
    const dusk = bootDusk.current ? 1 : 0;
    const starUniforms = {
      uTime: { value: 0 },
      uDusk: { value: dusk },
      uPixelRatio: { value: 1 },
    };
    const moteUniforms = {
      uTime: { value: 0 },
      uDusk: { value: dusk },
      uPixelRatio: { value: 1 },
    };
    const starRng = createRng(0x51a7);
    const starCount = 150;
    const starPositions = new Float32Array(starCount * 3);
    const starSeeds = new Float32Array(starCount);
    for (let i = 0; i < starCount; i += 1) {
      const angle = starRng() * Math.PI * 2;
      const radius = 14 + starRng() * 22;
      starPositions[i * 3] = Math.cos(angle) * radius;
      starPositions[i * 3 + 1] = 14 + starRng() ** 0.65 * 24;
      starPositions[i * 3 + 2] = Math.sin(angle) * radius;
      starSeeds[i] = starRng();
    }
    const moteRng = createRng(0xc0ffee);
    const moteCount = 52;
    const motePositions = new Float32Array(moteCount * 3);
    const moteSeeds = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i += 1) {
      motePositions[i * 3] = (moteRng() - 0.5) * 22;
      motePositions[i * 3 + 1] = 0.45 + moteRng() * 3.6;
      motePositions[i * 3 + 2] = (moteRng() - 0.5) * 22;
      moteSeeds[i] = moteRng();
    }
    const starMaterial = new THREE.ShaderMaterial({
      name: "village-stars",
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      uniforms: starUniforms,
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
    });
    const moteMaterial = new THREE.ShaderMaterial({
      name: "village-motes",
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      uniforms: moteUniforms,
      vertexShader: MOTE_VERTEX,
      fragmentShader: MOTE_FRAGMENT,
    });
    return {
      starUniforms,
      moteUniforms,
      starGeometry: createPointGeometry(starPositions, starSeeds),
      starMaterial,
      moteGeometry: createPointGeometry(motePositions, moteSeeds),
      moteMaterial,
    };
  }, []);

  const skyDome = useMemo(() => {
    const geometry = new THREE.SphereGeometry(125, 32, 20);
    const uniforms = { uDusk: { value: bootDusk.current ? 1 : 0 } };
    const material = new THREE.ShaderMaterial({
      name: "village-sky-dome",
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms,
      vertexShader: SKY_DOME_VERTEX,
      fragmentShader: SKY_DOME_FRAGMENT,
    });
    return { geometry, material, uniforms };
  }, []);

  const cloudGeometry = useMemo(() => createCloudGeometry(), []);
  const cloudMaterial = useMemo(() => {
    const material = new THREE.MeshStandardMaterial({
      color: bootDusk.current ? "#b7b3c9" : "#f6f0e6",
      roughness: 1,
      metalness: 0,
      transparent: true,
      opacity: bootDusk.current ? 0.62 : 0.8,
      depthWrite: false,
    });
    return applyStorybookWatercolor(material, {
      cacheKey: "storybook-clouds",
      grainStrength: 0.16,
      pigmentPooling: 0.22,
      warmCoolShift: 0.2,
      inkRimStrength: 0.08,
    });
  }, []);
  const cloudPuffs = useMemo(() => {
    const rng = createRng(0xc10d5);
    const puffs: CloudPuff[] = [];
    for (let i = 0; i < CLOUD_COUNT; i += 1) {
      puffs.push({
        angle: rng() * Math.PI * 2,
        radius: 13.5 + rng() * 28.5,
        y: -4.2 - rng() * 3.3,
        sx: 1.55 + rng() * 2.15,
        sy: 0.82 + rng() * 0.38,
        sz: 1.35 + rng() * 2.05,
        phase: rng() * Math.PI * 2,
        spin: (rng() - 0.5) * 0.12,
        hex: CLOUD_HEX[i % CLOUD_HEX.length] ?? "#f7f1e4",
      });
    }
    return puffs;
  }, []);
  const cloudRef = useRef<THREE.InstancedMesh>(null);

  useEffect(
    () => () => {
      waterMaterial.dispose();
      seabedMaterial.dispose();
      fallbackField.dispose();
      skyDome.geometry.dispose();
      skyDome.material.dispose();
      atmosphere.starGeometry.dispose();
      atmosphere.starMaterial.dispose();
      atmosphere.moteGeometry.dispose();
      atmosphere.moteMaterial.dispose();
      cloudGeometry.dispose();
      cloudMaterial.dispose();
    },
    [
      atmosphere,
      cloudGeometry,
      cloudMaterial,
      fallbackField,
      seabedMaterial,
      skyDome,
      waterMaterial,
    ],
  );

  useLayoutEffect(() => {
    const mesh = cloudRef.current;
    if (!mesh) return;
    for (let i = 0; i < cloudPuffs.length; i += 1) {
      const puff = cloudPuffs[i];
      if (!puff) continue;
      const radial = THREE.MathUtils.clamp(puff.radius, 12, 44);
      cloudDummy.position.set(
        Math.cos(puff.angle) * radial,
        puff.y,
        Math.sin(puff.angle) * radial,
      );
      cloudDummy.scale.set(puff.sx, puff.sy, puff.sz);
      cloudDummy.rotation.set(0, puff.phase, 0);
      cloudDummy.updateMatrix();
      mesh.setMatrixAt(i, cloudDummy.matrix);
      mesh.setColorAt(i, scratch.set(puff.hex));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [cloudPuffs]);

  useLayoutEffect(() => {
    const texture = waterFieldTexture;
    if (!texture) return;
    texture.colorSpace = THREE.NoColorSpace;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
  }, [waterFieldTexture]);

  useEffect(() => {
    const previousMapping = gl.toneMapping;
    const previousExposure = gl.toneMappingExposure;
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
    gl.toneMapping = post ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1;
    return () => {
      gl.toneMapping = previousMapping;
      gl.toneMappingExposure = previousExposure;
    };
  }, [gl, post]);

  useEffect(() => {
    scene.add(lookTarget);
    return () => {
      scene.remove(lookTarget);
    };
  }, [lookTarget, scene]);

  useLayoutEffect(() => {
    const shadow = sunRef.current?.shadow;
    if (!shadow) return;
    shadow.camera.updateProjectionMatrix();
    shadow.needsUpdate = true;
  }, []);

  useFrame((_, delta) => {
    const progress = dayProgressRef.current;
    if (progress !== undefined) scripted.current = true;
    else if (timeOfDay === "day") scripted.current = false;

    let goldenTarget = 0;
    if (timeOfDay === "day" && progress !== undefined && progress > 0.75) {
      goldenTarget = Math.min(1, (progress - 0.75) / 0.25);
    }
    golden.current = THREE.MathUtils.damp(golden.current, goldenTarget, 2.15, delta);
    const warm = golden.current;

    const target =
      timeOfDay === "dusk"
        ? 1
        : progress !== undefined
          ? warm * GOLDEN_BLEND
          : 0;
    blend.current = THREE.MathUtils.damp(blend.current, target, 2.15, delta);
    const t = blend.current;
    waterTime.current.value += delta;

    const sun = sunRef.current;
    const rim = rimRef.current;
    const hemi = hemiRef.current;
    if (sun) {
      scratch.copy(DAY_SUN).lerp(DUSK_SUN, t);
      if (warm > 0.0005) scratch.lerp(GOLDEN_SUN, warm);
      sun.color.copy(scratch);
      sun.intensity = THREE.MathUtils.lerp(2.35, 1.35, t);
      if (scripted.current) {
        const sunTarget = timeOfDay === "dusk" ? 1 : Math.max(t, warm * GOLDEN_SUN_LEAD);
        sunLead.current = THREE.MathUtils.damp(sunLead.current, sunTarget, 2.15, delta);
        sun.position.copy(scratchSun.copy(DAY_SUN_POS).lerp(DUSK_SUN_POS, sunLead.current));
      } else {
        sun.position.copy(scratchSun.copy(DAY_SUN_POS).lerp(DUSK_SUN_POS, t));
      }
      lookTarget.position.set(0, 0.25, 0);
      lookTarget.updateMatrixWorld();
    }
    if (rim) {
      rim.color.copy(scratch.copy(DAY_RIM).lerp(DUSK_RIM, t));
      rim.intensity = THREE.MathUtils.lerp(0.24, 0.55, t);
      rim.position.copy(scratchRim.copy(DAY_RIM_POS).lerp(DUSK_RIM_POS, t));
    }
    if (hemi) {
      hemi.color.copy(scratch.copy(DAY_SKY).lerp(DUSK_SKY, t));
      hemi.groundColor.copy(scratch.copy(DAY_GROUND).lerp(DUSK_GROUND, t));
      hemi.intensity = THREE.MathUtils.lerp(0.85, 0.68, t);
    }

    if (scene.background instanceof THREE.Color) {
      scene.background.copy(
        scratch.copy(DAY_BACKGROUND).lerp(DUSK_BACKGROUND, t)
      );
    }
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(scratch.copy(DAY_FOG).lerp(DUSK_FOG, t));
      scene.fog.near = THREE.MathUtils.lerp(50, 42, t);
      scene.fog.far = THREE.MathUtils.lerp(135, 115, t);
    }

    cloudMaterial.color.copy(scratch.copy(DAY_CLOUD).lerp(DUSK_CLOUD, t));
    cloudMaterial.opacity = THREE.MathUtils.lerp(0.76, 0.45, t);
    waterMaterial.color.copy(scratch.copy(DAY_WATER).lerp(DUSK_WATER, t));
    waterMaterial.opacity =
      THREE.MathUtils.lerp(0.86, 0.92, t) +
      Math.sin(waterTime.current.value * 0.55) * 0.02;
    seabedMaterial.color.copy(scratch.copy(DAY_SEABED).lerp(DUSK_SEABED, t));

    waterUniforms.uDusk.value = t;
    skyDome.uniforms.uDusk.value = t;
    const pixelRatio = gl.getPixelRatio();
    atmosphere.starUniforms.uDusk.value = t;
    atmosphere.starUniforms.uTime.value = waterTime.current.value;
    atmosphere.starUniforms.uPixelRatio.value = pixelRatio;
    atmosphere.moteUniforms.uDusk.value = t;
    atmosphere.moteUniforms.uTime.value = waterTime.current.value;
    atmosphere.moteUniforms.uPixelRatio.value = pixelRatio;

    const field = waterFieldRef.current;
    if (field) {
      waterUniforms.uWaterField.value = field;
      waterUniforms.uHasField.value = 1;
    } else {
      waterUniforms.uWaterField.value = fallbackField;
      waterUniforms.uHasField.value = 0;
    }
    const lanterns = lanternPositionsRef.current;
    const lanternCount = Math.min(MAX_LANTERNS, lanterns?.length ?? 0);
    for (let i = 0; i < lanternCount; i += 1) {
      const position = lanterns?.[i];
      if (!position) continue;
      lanternSlots[i]?.set(position[0], position[1], position[2]);
    }
    waterUniforms.uLanternCount.value = lanternCount;

    const clouds = cloudRef.current;
    if (clouds) {
      const time = waterTime.current.value;
      for (let i = 0; i < cloudPuffs.length; i += 1) {
        const puff = cloudPuffs[i];
        if (!puff) continue;
        const sampleX = Math.cos(puff.angle) * puff.radius;
        const sampleZ = Math.sin(puff.angle) * puff.radius;
        sampleVillageWind(time, sampleX, sampleZ, cloudWind);
        const tangent =
          -Math.sin(puff.angle) * cloudWind.dx + Math.cos(puff.angle) * cloudWind.dz;
        puff.angle += delta * (0.018 + 0.032 * tangent);
        const breathe = Math.sin(time * 0.16 + puff.phase) * 1.35;
        const radial = THREE.MathUtils.clamp(puff.radius + breathe, 12, 44);
        cloudDummy.position.set(
          Math.cos(puff.angle) * radial,
          puff.y + Math.sin(time * 0.21 + puff.phase * 1.7) * 0.28,
          Math.sin(puff.angle) * radial,
        );
        cloudDummy.scale.set(puff.sx, puff.sy, puff.sz);
        cloudDummy.rotation.set(0, puff.phase + time * puff.spin, 0);
        cloudDummy.updateMatrix();
        clouds.setMatrixAt(i, cloudDummy.matrix);
      }
      clouds.instanceMatrix.needsUpdate = true;
    }
  });

  const dusk = bootDusk.current;

  return (
    <group name="village-environment">
      <color attach="background" args={[dusk ? "#1e2f4f" : "#d8e6ee"]} />
      <fog attach="fog" args={dusk ? DUSK_FOG_ARGS : DAY_FOG_ARGS} />
      <mesh
        name="village-sky-dome"
        geometry={skyDome.geometry}
        material={skyDome.material}
        raycast={ignoreRaycast}
        renderOrder={-10}
      />

      <hemisphereLight
        ref={hemiRef}
        color={dusk ? "#5b7cb5" : "#d4e6f8"}
        groundColor={dusk ? "#2c3d5c" : "#8ca47a"}
        intensity={dusk ? 0.68 : 0.85}
      />
      <directionalLight
        ref={sunRef}
        castShadow
        target={lookTarget}
        color={dusk ? "#a8c8f5" : "#fff1d4"}
        intensity={dusk ? 1.35 : 2.35}
        position={dusk ? DUSK_SUN_TUPLE : DAY_SUN_TUPLE}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.00018}
        shadow-normalBias={0.035}
        shadow-radius={2}
        shadow-camera-near={1}
        shadow-camera-far={64}
        shadow-camera-left={-14}
        shadow-camera-right={14}
        shadow-camera-top={14}
        shadow-camera-bottom={-14}
      />
      <directionalLight
        ref={rimRef}
        color={dusk ? "#f2a86e" : "#f6e7cc"}
        intensity={dusk ? 0.55 : 0.24}
        position={dusk ? DUSK_RIM_TUPLE : DAY_RIM_TUPLE}
      />
      <primitive object={lookTarget} />

      <mesh
        name="village-seabed"
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.35, 0]}
        material={seabedMaterial}
        receiveShadow
      >
        <planeGeometry args={[19.2, 19.2, 1, 1]} />
      </mesh>

      <mesh
        name="village-water"
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.04, 0]}
        material={waterMaterial}
        renderOrder={1}
        receiveShadow
      >
        <planeGeometry args={[19.2, 19.2, 64, 64]} />
      </mesh>

      <instancedMesh
        ref={cloudRef}
        name="village-clouds"
        args={[cloudGeometry, cloudMaterial, CLOUD_COUNT]}
        raycast={ignoreRaycast}
        frustumCulled={false}
      />

      <points
        name="village-stars"
        geometry={atmosphere.starGeometry}
        material={atmosphere.starMaterial}
        raycast={ignoreRaycast}
      />
      <points
        name="village-motes"
        geometry={atmosphere.moteGeometry}
        material={atmosphere.moteMaterial}
        frustumCulled={false}
        raycast={ignoreRaycast}
      />

      <StorybookPostStack enabled={post} timeOfDay={timeOfDay} />
    </group>
  );
}
