import { oakPigment, cottagePigment, type CottageWear } from "./cottageWear";
import * as T from "three";

// Both imported and procedural buildings receive a local lantern wash.
const lanternWash = `
  vec3 lanternWash(vec3 pigment, vec3 offset) {
    float falloff = 1.0 - smoothstep(0.06, 0.87, length(offset));
    return falloff * (0.12 + pigment) * vec3(1.4, 0.68, 0.18);
  }
`;

export interface WatercolorMaterialUniforms {
  [uniform: string]: T.IUniform;
  uSunDir: { value: T.Vector3 };
  uDusk: { value: number };
  uTint: { value: T.Color };
  uPaper: { value: T.Texture | null };
  uEdgeInk: { value: number };
  uCreaseInk: { value: number };
  uHatchStrength: { value: number };
}

/**
 * Hand-drawn Beatrix Potter dip-pen + transparent watercolor 3D material.
 *
 * Combines:
 *  - Interior sepia dip-pen crease & material-seam linework (via screen-space
 *    normal + pigment derivatives) so every roof course, door arch, window frame,
 *    stone block, bridge voussoir, and critter coat has crisp hand-inked lines
 *    from every 360° angle!
 *  - Wet-on-wet watercolor pigment blooms, backrun drying rings & paper-white lifts
 *  - Cold-press cotton paper granulation unified with the meadow & sky
 *  - Ground-hugging mossy foundation wash near y = 0 on buildings & stones
 *  - Delicate sepia cross-hatching in deep shadow crevices
 */
export function createWatercolorMaterial(options?: {
  paper?: T.Texture | null;
  crop?: boolean;
  tower?: CottageWear;
  oak?: { age:number; phase:number; surface:"market"|"garden" };
  lamp?: T.Vector3;
  dusk?: boolean;
  tint?: string;
  edgeInk?: number;
  creaseInk?: number;
  hatchStrength?: number;
  side?: T.Side;
}): {
  material: T.ShaderMaterial;
  uniforms: WatercolorMaterialUniforms;
} {
  const uniforms: WatercolorMaterialUniforms = {
    uSunDir: { value: new T.Vector3(0.58, 0.72, 0.38).normalize() },
    uDusk: { value: options?.dusk ? 1 : 0 },
    uTint: { value: new T.Color(options?.tint ?? "#ffffff") },
    uLamp: { value: options?.lamp ?? null },
    uRipeness:{value:1},
    uOak: { value: new T.Vector2(options?.tower?.phase ?? options?.oak?.phase,options?.tower?.age ?? options?.oak?.age) },
    uTowerDoor: { value: new T.Color(options?.tower?.door ?? "#456d60") },
    uPaper: { value: options?.paper ?? null },
    uEdgeInk: { value: options?.edgeInk ?? 0.62 },
    uCreaseInk: { value: options?.creaseInk ?? 0.68 },
    uHatchStrength: { value: options?.hatchStrength ?? 0.26 },
  };

  const material = new T.ShaderMaterial({
    uniforms,
    defines: { TOWER:!!options?.tower, CROP:!!options?.crop,LANTERN: !!options?.lamp, MARKET_OAK:options?.oak?.surface==="market", BED_OAK:options?.oak?.surface==="garden" },
    side: options?.side ?? T.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 color;
      varying vec3 vColor;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;

      void main() {
        vColor = color;
        vLocalPos = position;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uDusk;
      uniform vec3 uTint;
      uniform float uEdgeInk;
      uniform float uCreaseInk;
      uniform float uHatchStrength;
      uniform float uRipeness;
      #ifdef LANTERN
        uniform vec3 uLamp;
        ${lanternWash}
      #endif

      varying vec3 vColor;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      #ifdef TOWER
        uniform vec3 uTowerDoor;
      #endif
      #if defined(MARKET_OAK) || defined(BED_OAK) || defined(TOWER)
        uniform vec2 uOak;
        ${oakPigment}
      #endif
      float fbm(vec2 p) {
        float s = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          s += a * vnoise(p);
          p = rot * p * 2.04 + vec2(11.3, 5.7);
          a *= 0.5;
        }
        return s;
      }

      void main() {
        vec3 N = normalize(vNormalW);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Wrapped half-Lambert so shadows stay airy and translucent
        float ndl = dot(N, normalize(uSunDir));
        float lightBand = smoothstep(-0.32, 0.74, ndl);
        float skyBounce = N.y * 0.5 + 0.5;

        // Detect warm glowing window/lantern pigment
        float isWarmGlow = smoothstep(0.76, 0.96, vColor.r)
          * smoothstep(0.56, 0.84, vColor.g)
          * (1.0 - smoothstep(0.55, 0.74, vColor.b));

        #ifdef TOWER
          // Only the panes and oil lamps emit light. Limewash stays cool at dusk.
          isWarmGlow *= 1.0-smoothstep(.37,.53,vColor.b);
        #endif
        // Triplanar world-anchored wet-on-wet watercolor blooms (zero orbit swim or banding)
        vec2 pXY = vLocalPos.xy * 3.2 + vWorldPos.xz * 0.35;
        vec2 pZY = vLocalPos.zy * 3.2 + vWorldPos.xz * 0.35;
        vec2 pXZ = vLocalPos.xz * 3.2 + vWorldPos.xz * 0.35;
        vec3 blend = abs(N);
        blend = blend / max(blend.x + blend.y + blend.z, 0.001);

        float bloom = fbm(pXY) * blend.z + fbm(pZY) * blend.x + fbm(pXZ) * blend.y;
        float drift = fbm(pXY * 1.55 + vec2(3.7, -2.1)) * blend.z
          + fbm(pZY * 1.55 + vec2(3.7, -2.1)) * blend.x
          + fbm(pXZ * 1.55 + vec2(3.7, -2.1)) * blend.y;

        // Fine hand-drawn brushwork streaks (gives plaster, thatch & bark painterly texture)
        float brushFine = sin(vLocalPos.x * 38.0 + bloom * 6.5) * sin(vLocalPos.y * 44.0 + drift * 5.2);
        float backrun = exp(-pow((bloom - 0.52) * 7.5, 2.0)) * 0.14;

        // Unified screen-space cold-press cotton paper tooth
        vec2 paperPx = gl_FragCoord.xy * 0.24;
        float paperGrain = vnoise(paperPx) * 0.65 + vnoise(paperPx * 2.7 + vec2(5.1, 8.3)) * 0.35;
        float fineTooth = (paperGrain - 0.5) * 0.11;

        // Transparent watercolor pigment density: sunlit spots lift toward cream cotton paper
        vec3 paperCream = mix(vec3(0.985, 0.965, 0.915), vec3(0.62, 0.64, 0.80), uDusk);
        vec3 basePigment = vColor * uTint;
        #ifdef TOWER
          vec3 q=vLocalPos;
          float wear=vnoise(q.xz*7.+q.y*2.+uOak.x);
          float fine=1.-smoothstep(.009,.03,length(fwidth(q)));
          bool door=q.z>.448 && q.z<.47 && abs(q.x)<.168 && q.y<.77 && vColor.g>vColor.r;
          if(door) basePigment=uTowerDoor*(.79+vColor.g*2.);
          if(door || (vColor.r>vColor.g*1.3 && vColor.g>vColor.b && vColor.r<.55)){
            basePigment=mix(basePigment,agedOak(basePigment,vec2(q.x+q.z,q.y),q.y,uOak.x,uOak.y),fine);
          }
          if(q.y>2. && vColor.b>vColor.r){
            float moss=smoothstep(.58,.78,wear+.14*uOak.y+.24*(drift-.5));
            basePigment=mix(basePigment,vec3(.21,.257,.107),moss*.76);
          }
          if(q.y<1.55){
            float stain=1.-smoothstep(.10,.47,q.y-.16*wear);
            basePigment*=1.-stain*vec3(.32,.24,.39);
            basePigment*=1.-.31*smoothstep(1.25,1.5,q.y+.04*wear);
          }
        #endif
        #ifdef CROP
          // Fruit pigment starts green and ripens unevenly across the stems.
          if(vColor.r>vColor.g){
            float blush=smoothstep(.26,.85,uRipeness+.12*vLocalPos.x+.16*(bloom-.5));
            basePigment=mix(vec3(.26,.37,.065),basePigment,blush);
          }
        #endif
        #if defined(MARKET_OAK) || defined(BED_OAK)
          vec3 q=vLocalPos;
          float fine = 1.-smoothstep(.007,.018,length(fwidth(q)));
          #ifdef MARKET_OAK
            bool oak = abs(abs(q.x)-.60)<.042 && q.z>.69 && q.y<.64;
            vec2 along = vec2(q.x+q.z,q.y);
          #else
            bool oak = q.y<.19 && vColor.r>vColor.g;
            vec2 along = vec2(q.y,q.x+q.z);
          #endif
          if(oak && fine>0.) basePigment=mix(basePigment,
            agedOak(basePigment,along,q.y,uOak.x,uOak.y),fine);
        #endif

        float paperLift = smoothstep(0.55, 0.95, lightBand) * smoothstep(0.44, 0.78, bloom) * (1.0 - isWarmGlow);
        vec3 pigment = mix(basePigment, mix(basePigment, paperCream, 0.42), paperLift * 0.52);

        // Subtle warm-ochre <-> cool-slate wet-on-wet pigment bleed
        vec3 warmBleed = vec3(1.04, 0.99, 0.92);
        vec3 coolBleed = vec3(0.92, 0.96, 1.05);
        pigment *= mix(coolBleed, warmBleed, smoothstep(0.32, 0.72, drift));

        // Ground-hugging soft moss & damp-earth watercolor stain near base of walls/stones
        float baseDamp = (1.0 - smoothstep(0.0, 0.26, vLocalPos.y)) * (1.0 - isWarmGlow) * smoothstep(0.28, 0.68, drift);
        pigment = mix(pigment, pigment * vec3(0.84, 0.90, 0.76), baseDamp * 0.55);

        // Day: warm sunlit highlight -> transparent cerulean-lavender shadow glaze
        vec3 dayLit = vec3(1.03, 1.01, 0.96);
        vec3 dayShade = vec3(0.73, 0.77, 0.92);
        vec3 dayLight = mix(dayShade, dayLit, clamp(lightBand * 0.74 + skyBounce * 0.26, 0.0, 1.0));

        // Dusk: velvety pastel indigo watercolor glaze
        vec3 duskLit = vec3(0.75, 0.74, 0.89);
        vec3 duskShade = vec3(0.45, 0.49, 0.70);
        vec3 duskLight = mix(duskShade, duskLit, clamp(lightBand * 0.70 + skyBounce * 0.30, 0.0, 1.0));

        vec3 lighting = mix(dayLight, duskLight, uDusk);
        vec3 col = pigment * lighting;

        // Granulation + fine brush variation + wet-edge backrun
        float granulate = (0.5 - paperGrain) * (0.14 + (1.0 - lightBand) * 0.12);
        col *= 1.0 + (bloom - 0.5) * 0.16 + brushFine * 0.025 - backrun + fineTooth - granulate;

        // Delicate warm-sepia dip-pen hatching in the shaded half
        vec3 sepiaInk = mix(vec3(0.25, 0.18, 0.13), vec3(0.18, 0.16, 0.29), uDusk);
        float shadeMask = (1.0 - lightBand) * (1.0 - isWarmGlow);
        vec2 hatchCoord = (vLocalPos.xy + vLocalPos.zy * 0.75) * 26.0;
        float wobble = (bloom - 0.5) * 2.6;
        float hLine1 = smoothstep(0.74, 0.94, sin((hatchCoord.x + hatchCoord.y) + wobble));
        float hLine2 = smoothstep(0.84, 0.97, sin((hatchCoord.x - hatchCoord.y * 0.8) - wobble));
        float hatch = (hLine1 * 0.72 + hLine2 * 0.46 * smoothstep(0.35, 0.85, shadeMask)) * shadeMask;
        col = mix(col, sepiaInk, hatch * uHatchStrength);

        // INTERIOR DIP-PEN CREASE & SEAM LINEWORK!
        // Detects sharp normal bends (roof ledges, stone blocks, boulder facets, mullions, door arches)
        // AND pigment boundaries between adjacent materials (shingles, stone mortar, trims).
        float normalDelta = length(fwidth(N));
        float colorDelta = length(fwidth(vColor));
        float nibMod = 0.76 + 0.32 * sin(vWorldPos.x * 15.0 + vWorldPos.y * 19.0 + vWorldPos.z * 13.0);
        float normalInk = smoothstep(0.18, 0.68, normalDelta);
        float seamInk = smoothstep(0.07, 0.32, colorDelta);
        float interiorInk = max(normalInk * 0.88, seamInk * 0.70) * uCreaseInk * nibMod * (1.0 - isWarmGlow * 0.72);
        col = mix(col, sepiaInk, clamp(interiorInk, 0.0, 0.76));

        // Wet-edge pigment pooling along the shadow terminator & silhouette graze
        float terminator = exp(-pow((ndl - 0.05) * 3.4, 2.0));
        col *= 1.0 - terminator * 0.085;

        float ndv = abs(dot(N, V));
        float graze = 1.0 - smoothstep(0.06, 0.32, ndv);
        col = mix(col, sepiaInk, graze * uEdgeInk * (0.34 + backrun * 1.4));

        #ifdef LANTERN
          #ifdef TOWER
            col += (.14+.86*uDusk)*lanternWash(col, uLamp-vLocalPos);
            col += (.20+.8*uDusk)*lanternWash(col, (vec3(-.306,.708,.423)-vLocalPos)*1.85);
          #else
            col += uDusk * lanternWash(col, uLamp - vLocalPos);
          #endif
        #endif

        // Luminous warm windows & brass lanterns
        vec3 glowCol = vec3(1.0, 0.87, 0.50) * (1.04 + uDusk * 0.38);
        col = mix(col, glowCol, isWarmGlow * (0.50 + uDusk * 0.50));

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });

  return { material, uniforms };
}

/**
 * Hand-inked dip-pen silhouette outline for hero 3D models.
 * Varies organically in line weight & warm-sepia ink density so edges feel
 * drawn with a fine nib rather than a uniform computer stroke.
 */
export function createInkHullMaterial(options?: {
  dusk?: boolean;
  thickness?: number;
}) {
  const uniforms = {
    uPixel: { value: new T.Vector2(2 / 1280, 2 / 720) },
    uThickness: { value: options?.thickness ?? 0.92 },
    uDusk: { value: options?.dusk ? 1 : 0 },
  };
  const material = new T.ShaderMaterial({
    side: T.BackSide,
    transparent: true,
    uniforms,
    vertexShader: /* glsl */ `
      uniform vec2 uPixel;
      uniform float uThickness;
      varying float vPressure;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vec4 clip = projectionMatrix * viewMatrix * worldPos;
        vec3 n = normalize(normalMatrix * normal);
        float nib = 0.72 + 0.48 * sin(worldPos.x * 13.7 + worldPos.y * 17.3 + worldPos.z * 11.1);
        vPressure = clamp(nib, 0.45, 1.18);
        float distScale = clamp(12.0 / max(clip.w, 1.0), 0.54, 1.18);
        float w = uThickness * vPressure * (1.04 - 0.30 * n.y) * distScale;
        clip.xy += n.xy * uPixel * w * clip.w;
        clip.z += 0.00018 * clip.w;
        gl_Position = clip;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDusk;
      varying float vPressure;
      void main() {
        vec3 sepia = mix(vec3(0.25, 0.18, 0.13), vec3(0.18, 0.16, 0.28), uDusk);
        float alpha = smoothstep(0.20, 0.78, vPressure) * 0.88;
        gl_FragColor = vec4(sepia, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
  return { material, uniforms };
}

export interface TexturedWatercolorUniforms {
  [uniform: string]: T.IUniform;
  uMap: { value: T.Texture };
  uSunDir: { value: T.Vector3 };
  uDusk: { value: number };
  uTint: { value: T.Color };
  uEdgeInk: { value: number };
}

/**
 * Unified Beatrix Potter watercolor shader for UV-textured 3D GLB assets
 * (e.g. Tripo3D / Meshy / Rodin Image-to-3D models generated from Nano Banana art).
 *
 * Preserves the asset's hand-painted UV watercolor texture while unifying it with
 * the scene's screen-space cold-press cotton paper tooth, warm sunlit/periwinkle
 * dusk glaze, and delicate sepia dip-pen rim graze.
 */
export function createTexturedWatercolorMaterial(options: {
  map: T.Texture;
  wear?: CottageWear;
  distant?: boolean;
  flame?: { value: number };
  polish?: { value: number };
  exposure?: T.Vector4;
  vertexColors?: boolean;
  litGlass?: boolean;
  thatch?: boolean;
  lamp?: T.Vector3;
  windows?: [T.Vector3, T.Vector3];
  dusk?: boolean;
  tint?: T.Color | string;
  edgeInk?: number;
  side?: T.Side;
}): {
  material: T.ShaderMaterial;
  uniforms: TexturedWatercolorUniforms;
} {
  const wear = options.wear;
  const uniforms: TexturedWatercolorUniforms = {
    ...(wear && {
      uPhase: { value: wear.phase },
      uAge: { value: wear.age },
      uRoof: { value: wear.roof },
      uCrack: { value: wear.crack },
      uChecks: { value: wear.checkSize },
      uMended: { value: wear.condition === "mended" },
      uDoorDye: { value: new T.Color(wear.door) },
      uThrowDye: { value: new T.Color(wear.blanket) },
      uCurtainDye: { value: new T.Color(wear.curtains) },
      uHem: { value: new T.Vector2(wear.tearAt, wear.tearDepth) },
    }),
    uMap: { value: options.map },
    uExposure: { value: options.exposure ?? null },
    uPolish: options.polish ?? { value: 0 },
    uFlame: options.flame ?? { value: 1 },
    uLamp: { value: options.lamp ?? null },
    uWindows: { value: options.windows ?? null },
    uSunDir: { value: new T.Vector3(0.58, 0.72, 0.38).normalize() },
    uDusk: { value: options.dusk ? 1 : 0 },
    uTint: {
      value:
        options.tint instanceof T.Color
          ? options.tint.clone()
          : new T.Color(options.tint ?? "#ffffff"),
    },
    uEdgeInk: { value: options.edgeInk ?? 0.42 },
  };

  const material = new T.ShaderMaterial({
    uniforms,
    vertexColors: options.vertexColors ?? false,
    defines: {
      DISTANT_HOUSE: !!options.distant,
      COTTAGE_WEAR: !!wear && !options.thatch && !options.litGlass,
      AGED_STRAW: !!wear && !!options.thatch,
      LIT_GLASS: !!options.litGlass,
      THATCH: !!options.thatch,
      WINDOW_WASH: !!options.windows,
      PORCH_LIGHT: !!options.lamp && !options.thatch && !options.litGlass,
    },
    side: options.side ?? T.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vPigment;
      #if defined(WINDOW_WASH) || defined(COTTAGE_WEAR)
        varying vec3 vLocal;
      #endif
      #ifdef PORCH_LIGHT
        uniform vec3 uLamp;
        varying vec3 vToLamp;
      #endif
      varying vec3 vNormalW;
      varying vec3 vWorldPos;

      #ifdef COTTAGE_WEAR
        attribute float _patina;
        varying float vRole;
      #endif
      void main() {
        vUv = uv;
        #ifdef COTTAGE_WEAR
          vRole = _patina;
        #endif
        #if defined(WINDOW_WASH) || defined(COTTAGE_WEAR)
          vLocal = position;
        #endif
        #ifdef PORCH_LIGHT
          vToLamp = uLamp - position;
        #endif
        #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
          vPigment = color.rgb;
        #else
          vPigment = vec3(1.0);
        #endif
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uFlame;
      #ifdef PORCH_LIGHT
        ${lanternWash}
      #endif
      #ifdef WINDOW_WASH
        uniform vec3 uWindows[2];
      #endif
      uniform vec3 uSunDir;
      uniform float uDusk;
      uniform vec3 uTint;
      uniform float uEdgeInk;

      varying vec2 vUv;
      varying vec3 vPigment;
      #if defined(WINDOW_WASH) || defined(COTTAGE_WEAR)
        varying vec3 vLocal;
      #endif
      #ifdef PORCH_LIGHT
        uniform vec3 uLamp;
        varying vec3 vToLamp;
      #endif
      varying vec3 vNormalW;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      #if defined(COTTAGE_WEAR) || defined(AGED_STRAW)
        uniform float uAge, uPhase, uRoof;
      #endif
      #ifdef COTTAGE_WEAR
        ${cottagePigment}
      #endif
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < 0.25) discard;

        vec3 N = normalize(vNormalW);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Soft wrapped half-Lambert so baked watercolor washes stay luminous and never muddy
        float ndl = dot(N, normalize(uSunDir));
        float lightBand = smoothstep(-0.45, 0.78, ndl);
        float skyBounce = N.y * 0.5 + 0.5;

        // Unified screen-space cold-press cotton paper tooth matching meadow & sky
        vec2 paperPx = gl_FragCoord.xy * 0.24;
        float paperGrain = vnoise(paperPx) * 0.65 + vnoise(paperPx * 2.7 + vec2(5.1, 8.3)) * 0.35;
        float tooth = (paperGrain - 0.5) * 0.085;

        vec3 dayLit = vec3(1.03, 1.01, 0.97);
        vec3 dayShade = vec3(0.80, 0.83, 0.94);
        vec3 dayLight = mix(dayShade, dayLit, clamp(lightBand * 0.68 + skyBounce * 0.32, 0.0, 1.0));

        vec3 duskLit = vec3(0.76, 0.75, 0.90);
        vec3 duskShade = vec3(0.47, 0.50, 0.71);
        vec3 duskLight = mix(duskShade, duskLit, clamp(lightBand * 0.65 + skyBounce * 0.35, 0.0, 1.0));

        #ifdef THATCH
          // Let broad washes dominate. Keep individual stalks at the cut lip.
          vec2 field = vUv * vec2(17.0, 9.0);
          float wash = vnoise(field) * 0.66 + vnoise(field * 2.8) * 0.34;
          // glTF UV origin is at the top. Straw runs from .025 to .475.
          float lip = smoothstep(.397, .475, vUv.y);
          vec3 straw = vec3(0.86, 0.58, 0.29) * (0.74 + 0.4 * wash);
          tex.rgb = mix(straw, tex.rgb, 0.23 + 0.24 * lip);
          tex.rgb *= .85 - .19 * lip;
        #endif
        vec3 pigment = vPigment;
        #ifdef AGED_STRAW
          float patchiness = vnoise(field * .68 + uPhase);
          pigment *= mix(vec3(.79,.73,.69), vec3(1.12,1.05,.93),uRoof);
          pigment *= 1. - uAge * smoothstep(.33,.87,patchiness) * vec3(.43,.34,.41);
          #ifndef DISTANT_HOUSE
          // Roof coordinates run along the ridge and down to the gutter.
          // Keep the wet edge ragged and let dry, bleached timber show through.
          vec2 roofUV = (vUv-.025)/.45;
          float fleck = vnoise(roofUV*vec2(63.,36.)+uPhase);
          float runoff = exp(-pow(abs(roofUV.x-.075)*8.,2.));
          float wet = .42*runoff + .27*lip + .52*patchiness + .31*fleck;
          float moss = smoothstep(.72,.96,wet+.12*uAge);
          float bleached = smoothstep(.54,.83,patchiness+.22*fleck);
          tex.rgb = mix(tex.rgb,vec3(.58,.50,.41),bleached*.76);
          tex.rgb = mix(tex.rgb,mix(vec3(.13,.16,.065),vec3(.45,.48,.17),fleck),moss*.91);
          // Short broken dry-brush marks along the split cedar. Fade the
          // strokes before a single strand gets smaller than a pixel.
          vec2 fibres = vec2(field.x * 24., field.y * 2.6) + uPhase;
          float visible = 1. - smoothstep(.28, .82, fwidth(fibres.x));
          float nib = vnoise(fibres + vec2(wash, 0.));
          pigment *= 1. + (nib - .5) * (.12 + .33 * lip) * visible;
          #endif
        #endif
        #ifdef COTTAGE_WEAR
          pigment = weather(pigment);
        #endif
        vec3 col = tex.rgb * pigment * uTint * mix(dayLight, duskLight, uDusk);
        #ifdef LIT_GLASS
          col = mix(col, vec3(1.0, 0.68, 0.24), uDusk * 0.94);
        #elif defined(PORCH_LIGHT) || defined(THATCH)
          // Match the cool meadow before adding the small pool of lantern light.
          col *= mix(vec3(1.0), vec3(0.49, 0.60, 0.82), uDusk);
        #endif
        #ifdef PORCH_LIGHT
          col += uFlame * mix(.26, 1., uDusk) * lanternWash(col, vToLamp);
        #endif
        #ifdef WINDOW_WASH
          // A diffuse pool on the reveal, plaster and ivy. Evaluate in the
          // cottage frame so lighting stays attached through rotation.
          vec3 fromPane = vLocal - (vLocal.z > 0.0 ? uWindows[0] : uWindows[1]);
          #ifdef LIT_GLASS
            // A broken line of reflected foliage across cool, wavy glass.
            float sky = smoothstep(-.06,.04,fromPane.y + .064*vnoise(fromPane.xy*21.)-.032);
            float glint = 1. - smoothstep(.001,.009,abs(fromPane.x-.47*fromPane.y+.044));
            col *= mix(vec3(.56,.68,.52),vec3(1.11,1.16,1.26),sky);
            col += vec3(.15,.16,.17) * glint * sky;
            float center = 1.0 - smoothstep(0.03, 0.25, length(fromPane.xy));
            col = mix(col, vec3(1.0, 0.62, 0.14) + center * vec3(0.0, 0.32, 0.51),
                      mix(.62, 1., uDusk) * (1.0 - smoothstep(0.08, 0.21, abs(fromPane.z))));
          #else
            vec3 reach = fromPane * vec3(3.1, 2.9, 4.0);
            float glow = exp(-dot(reach, reach) * 1.6);
            col += vec3(1.0, 0.51, 0.12) * glow * mix(.22, 1., uDusk) * (0.43 + col);
          #endif
        #endif
        col *= 1.0 + tooth;

        // Subtle warm-sepia dip-pen rim graze to tie silhouette into the illustration
        vec3 sepiaInk = mix(vec3(0.25, 0.18, 0.13), vec3(0.18, 0.16, 0.29), uDusk);
        float ndv = abs(dot(N, V));
        float graze = 1.0 - smoothstep(0.05, 0.28, ndv);
        col = mix(col, sepiaInk, graze * uEdgeInk * 0.28);

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });

  return { material, uniforms };
}
