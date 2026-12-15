import { waterfallSheet, waterfallSpray, sprayVertex, sprayFragment, fallDrop } from "./waterfall";
import { beacon } from "./towerKit";
import {bridgeHalfLength, bridgeHeight, spanScale, fishingSpots, fisherScale, surfaceY, type FishingSpot} from "./waterfront";
import { millHub } from "./millKit";
import { cottageWear } from "./cottageWear";
import { KitchenGarden3D } from "./KitchenGarden3D";
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import * as T from "three";
import {
  VILLAGE_CARDINAL_BITS,
  HANDOFF_SECONDS,
  hashCritterSeed,
  marketVendor,
  type CritterPersonality,
  type CritterSpecies,
  type KitchenGarden,
  planGardens,
  pedestrianSpace,
  getTileAt,
  gridToWorldXZ,
  parseTileKey,
  tileKey,
  type DerivedVillageFeatures,
  type VillageBuilding,
  type VillageSimState,
  type VillageWorld,
} from "@blocks/core";
import { buildRiverBridge } from "./riverBridge";
import { createDetailKit } from "./detailKit";
import { planVillageDetails } from "./detailPlacement";
import { buildingPose, buildDoorsteps, wallExposure } from "./doorsteps";
import { Paint, seeded } from "./crossing/paint";
import {
  collectIslandRimSamples,
  collectRimWaterfalls,
  floatingIslandUnderside,
  groundFragment,
  groundVertex,
  meadowInk,
  meadowInkVertex,
  meadowInkFragment,
  meadowMarks,
  meadowSurface,
  treeWidth,
  watercourse,
  type RimWaterfallSpec,
} from "./paintedMeadow";
import {
  BrookCurrent3D,
  MeadowWildlife3D,
  WindGustRibbons3D,
  sampleWindGust,
} from "./LivingNature3D";
import {
  APPLE_BLOSSOM_CARD_TEXTURE_URL,
  CLIFF_OVERHANG_CARD_TEXTURE_URL,
  CLIFF_WATERCOLOR_TEXTURE_URL,
  WILLOW_CARD_TEXTURE_URL,
  buildAppleBlossomCardCanopyGeometry,
  buildIslandRimOverhangGeometry,
  buildWillowCardCanopyGeometry,
  createWillowCardMaterial,
  type WillowCardMaterialHandle,
} from "./willowCards";
import {
  createStorybook3DKit,
  marketLamp,
  townHallLamp,
  townHallSmokeOrigin,
  type Storybook3DKit,
} from "./storybook3DKit";
import type { VillageField } from "./villageField";
import {
  buildCritterGeometryKit,
  createCritter3D,
  type CritterGeometryKit,
  type CritterRole,
} from "./critters";
import { createCritterFromGLB } from "./critters/critterGlbRig";
import { CritterBatch } from "./critters/critterBatch";
import {
  createInkHullMaterial,
  createTexturedWatercolorMaterial,
  createWatercolorMaterial,
  type ArchWatercolorTextures,
} from "./watercolor3D";
import {
  createCrossedCardGeometry,
  createWatercolorCardMaterial,
  getContactShadowTexture,
  getDaisyCardTexture,
  getGrassTuftCardTexture,
  getWatercolorCloudTexture,
} from "./watercolorFlora";
import {
  useHeroGLB,
  updateCottageView,
  useVillageAnimatedModel,
  useVillageGeometry,
  useVillageModel,
  useVillageRockGeometry,
  type AnimatedVillageModel,
} from "./VillageModelKit";
import { TexturedStudyLOD, type StudyLODSet } from "./TexturedStudyMesh";
import { InstancedStudy, type StudyInstance } from "./InstancedStudy";
import { InstancedDetails } from "./InstancedDetails";
import { StaticInstances } from "./StaticInstances";
import { AppleGrove3D, BatchedReeds3D, type AppleTreePlacement } from "./BatchedFlora";

const WASH_PATH = "/textures/village/paint/wash.webp";

type Props = {
  world: VillageWorld;
  features: DerivedVillageFeatures;
  field: VillageField;
  simStateRef: MutableRefObject<VillageSimState>;
};

type FloraItem = {
  kind: "willow" | "apple" | "boulder" | "reeds" | "daisies";
  key: string;
  x: number;
  z: number;
  scale: number;
  rotY: number;
};

type StationedWorker =
  | FishingSpot
  | {
      key: string;
      role: "vendor";
      x: number;
      z: number;
      rotY: number;
    }
  | {
      key: string;
      role: "watchtower";
      buildingId: string;
      x: number;
      z: number;
      lift: number;
      rotY: number;
    };

const ignore = () => null;

const backdropVertex = `varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,1.,1.);}`;
const backdropFragment = `varying vec2 coord;uniform float dusk;
float hash21(vec2 p){
 p=fract(p*vec2(127.1,311.7));
 p+=dot(p,p+34.5);
 return fract(p.x*p.y);
}
float vnoise(vec2 p){
 vec2 i=floor(p),f=fract(p);
 vec2 u=f*f*(3.-2.*f);
 return mix(
  mix(hash21(i),hash21(i+vec2(1.,0.)),u.x),
  mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),u.x),
  u.y
 );
}
float fbm(vec2 p){
 float s=0.,a=.5;
 mat2 rot=mat2(.8,-.6,.6,.8);
 for(int i=0;i<3;i++){
  s+=a*vnoise(p);
  p=rot*p*2.03+vec2(9.1,4.7);
  a*=.5;
 }
 return s;
}
void main(){
 // Unified cold-press cotton watercolor paper wash (matches meadow & 3D models!)
 vec2 paperPx=gl_FragCoord.xy*.24;
 float paperGrain=vnoise(paperPx)*.65+vnoise(paperPx*2.7+vec2(5.1,8.3))*.35;
 float wash=(fbm(coord*4.2)-.5)*.072;
 float tooth=(paperGrain-.5)*.065;
 vec3 dayTop=vec3(.944,.892,.875);
 vec3 dayMid=vec3(.995,.967,.886);
 vec3 dayBot=vec3(.873,.868,.906);
 vec3 daySky=mix(dayBot,dayMid,smoothstep(0.,.52,coord.y));
 daySky=mix(daySky,dayTop,smoothstep(.52,1.,coord.y));
 vec3 duskTop=vec3(.28,.31,.50);
 vec3 duskBot=vec3(.46,.47,.67);
 // Leave the upper page quiet. Pool lavender pigment below the cloud edges.
 float clouds=fbm(coord*vec2(6.,8.))+.28*fbm(coord*vec2(14.,18.));
 float bank=clouds-.95*coord.y;
 daySky=mix(daySky,vec3(.81,.78,.82),.4*smoothstep(.21,.36,bank));
 daySky=mix(daySky,vec3(.998,.971,.909),.90*smoothstep(.34,.41,bank));
 vec3 sky=mix(daySky,mix(duskBot,duskTop,coord.y),dusk);
 gl_FragColor=vec4(sky+wash+tooth,1.);
}`;

const waterfallVertex = `
varying vec2 vUv;
void main(){
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const waterfallFragment = `
varying vec2 vUv;
uniform float seconds;
uniform float dusk;
float hash21(vec2 p){
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
void main(){
  // Flight time runs from zero at the lip to one in the spray.
  float t = 1.-vUv.y;
  float x = vUv.x + .009*sin(12.*t) + .012*sin(t*7.+vUv.x*15.);
  float run = t - seconds*.68;
  float pool = vnoise(vec2(x*8.,run*4.));
  float nib = vnoise(vec2(x*31.+pool*.66,run*7.));
  float thread = vnoise(vec2(x*63.,run*2.3));
  float edge = min(x,1.-x) + .035*(nib-.5);
  float haze = smoothstep(.77,1.,t+.16*(pool-.5));
  float sheet = smoothstep(.015,.088,edge);
  float rim = 1.-smoothstep(.01,.029,abs(edge-.065));
  float striae = smoothstep(.41,.67,nib*.59+thread*.27+pool*.14);
  float crest = 1.-smoothstep(.04,.22,t);
  vec3 col = mix(vec3(.43,.55,.64),vec3(.84,.89,.89),pool);
  col = mix(col,vec3(.97,.97,.93),max(rim,max(striae,.48*crest))*.94);
  col *= 1.-.22*(1.-smoothstep(.14,.33,thread));
  col *= mix(vec3(1.),vec3(.58,.67,.87),dusk);
  float alpha = max(sheet,rim)*(1.-haze)*(.89+.11*nib);
  if(alpha<.015) discard;
  gl_FragColor = vec4(col,alpha);
}`;

/** Animated watercolor waterfalls & rising mist wisps where the brook spills off the floating island */
const FloatingWaterfalls3D = memo(function FloatingWaterfalls3D({
  waterfalls,
  dusk,
  simStateRef,
}: {
  waterfalls: RimWaterfallSpec[];
  dusk: boolean;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const ribbonGeo = useMemo(waterfallSheet, []);
  const spray = useMemo(waterfallSpray, []);
  // Both passes share one live clock. R3F copies scalar uniform props
  // into a material, so mutating a JSX props object would leave time frozen.
  const water = useMemo(() => {
    const uniforms = { seconds: { value: 0 }, dusk: { value: 0 } };
    const common = { uniforms, transparent: true, depthWrite: false };
    return {
      uniforms,
      fall: new T.ShaderMaterial({
        ...common,
        vertexShader: waterfallVertex,
        fragmentShader: waterfallFragment,
        side: T.DoubleSide,
      }),
      spray: new T.ShaderMaterial({
        ...common,
        vertexShader: sprayVertex,
        fragmentShader: sprayFragment,
        vertexColors: true,
      }),
    };
  }, []);
  const mistMat = useMemo(
    () =>
      new T.SpriteMaterial({
        map: getWatercolorCloudTexture(),
        color: dusk ? "#b9c2de" : "#fffdf8",
        transparent: true,
        opacity: dusk ? 0.46 : 0.72,
        depthWrite: false,
      }),
    [dusk]
  );

  useEffect(() => () => {
    ribbonGeo.dispose();
    spray.dispose();
    water.fall.dispose();
    water.spray.dispose();
  }, [ribbonGeo, spray, water]);
  useEffect(() => () => mistMat.dispose(), [mistMat]);

  const mistRefs = useRef<(T.Sprite | null)[]>([]);
  const mistCount = 6;

  useFrame(() => {
    const t = simStateRef.current.elapsed;
    water.uniforms.seconds.value = t;
    water.uniforms.dusk.value = dusk ? 1 : 0;
    for (let wIdx = 0; wIdx < waterfalls.length; wIdx++) {
      const wf = waterfalls[wIdx]!;
      for (let k = 0; k < mistCount; k++) {
        const mesh = mistRefs.current[wIdx * mistCount + k];
        if (!mesh) continue;
        const life = ((t * 0.28 + k / mistCount + wIdx * 0.37) % 1 + 1) % 1;
        const spread = (k - (mistCount - 1) / 2) * 0.24;
        const perpX = -wf.outZ;
        const perpZ = wf.outX;
        mesh.position.set(
          wf.x + wf.outX * (.88 + life * .42) + perpX * spread,
          wf.y - fallDrop + .18 - life * .65 + Math.sin(t * 1.2 + k) * 0.14,
          wf.z + wf.outZ * (.88 + life * .42) + perpZ * spread
        );
        const s = Math.sin(life * Math.PI) * 2.65;
        mesh.scale.set(s * 0.88, s * 0.54, 1);
      }
    }
  });

  if (waterfalls.length === 0) return null;

  return (
    <group>
      {waterfalls.map((wf, wIdx) => {
        const yaw = Math.atan2(wf.outX, wf.outZ);
        return (
          <group key={wf.key}>
            <mesh
              name="brook-fall"
              geometry={ribbonGeo}
              scale-x={wf.width}
              position={[wf.x, wf.y + 0.02, wf.z]}
              rotation-y={yaw}
              raycast={ignore}
              renderOrder={2}
              material={water.fall}
            />
            <mesh
              name="brook-spray"
              geometry={spray}
              position={[wf.x + wf.outX * .94, wf.y - fallDrop, wf.z + wf.outZ * .94]}
              rotation-y={yaw}
              raycast={ignore}
              renderOrder={3}
              frustumCulled={false}
              material={water.spray}
            />
            {Array.from({ length: mistCount }, (_, k) => (
              <sprite
                key={k}
                ref={(el) => {
                  mistRefs.current[wIdx * mistCount + k] = el;
                }}
                material={mistMat}
                raycast={ignore}
              />
            ))}
          </group>
        );
      })}
    </group>
  );
});

/** 3 small sculpted mossy limestone rock shards gently bobbing near the lower keel */
const FloatingClods3D = memo(function FloatingClods3D({
  seed,
  sharedMat,
  inkMaterial,
  shardGeo,
  simStateRef,
}: {
  seed: number;
  sharedMat: T.Material;
  inkMaterial: T.Material;
  shardGeo: T.BufferGeometry;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const clods = useMemo(() => {
    const r = seeded(seed + 7321);
    const specs = [
      { angle: 1.02, dist: 5.4, y: -3.25, scale: 1.45 },
      { angle: 0.82, dist: 6.1, y: -2.72, scale: 0.72 },
      { angle: 2.38, dist: 6.4, y: -2.95, scale: 0.86 },
    ];
    return specs.map((sp, i) => ({
      key: `clod-${i}`,
      x: Math.cos(sp.angle) * sp.dist,
      y: sp.y,
      z: Math.sin(sp.angle) * sp.dist,
      scale: sp.scale,
      phase: r() * Math.PI * 2,
      speed: 0.5 + r() * 0.3,
    }));
  }, [seed]);

  const washRef = useRef<T.InstancedMesh>(null);
  const inkRef = useRef<T.InstancedMesh>(null);
  const dummy = useMemo(() => new T.Object3D(), []);

  useFrame(() => {
    const wash = washRef.current;
    const ink = inkRef.current;
    if (!wash || !ink) return;
    const t = simStateRef.current.elapsed;
    for (let i = 0; i < clods.length; i++) {
      const c = clods[i]!;
      dummy.position.set(c.x, c.y + Math.sin(t * c.speed + c.phase) * 0.14, c.z);
      dummy.rotation.set(0, c.phase + Math.sin(t * 0.25 + c.phase) * 0.08, 0);
      dummy.scale.setScalar(c.scale);
      dummy.updateMatrix();
      wash.setMatrixAt(i, dummy.matrix);
      ink.setMatrixAt(i, dummy.matrix);
    }
    wash.instanceMatrix.needsUpdate = true;
    ink.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      <instancedMesh
        ref={washRef}
        args={[shardGeo, sharedMat, clods.length]}
        frustumCulled={false}
        raycast={ignore}
      />
      <instancedMesh
        ref={inkRef}
        args={[shardGeo, inkMaterial, clods.length]}
        frustumCulled={false}
        raycast={ignore}
      />
    </group>
  );
});

/** Dreamy hand-painted watercolor cloud wisps drifting below the floating island */
const SkyCloudsBelow3D = memo(function SkyCloudsBelow3D({
  dusk,
  simStateRef,
}: {
  dusk: boolean;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const mat = useMemo(
    () =>
      new T.SpriteMaterial({
        map: getWatercolorCloudTexture(),
        color: dusk ? "#8b93ba" : "#fffcf6",
        transparent: true,
        opacity: dusk ? 0.38 : 0.72,
        depthWrite: false,
      }),
    [dusk]
  );

  useEffect(() => {
    return () => {
      mat.dispose();
    };
  }, [mat]);

  const clouds = useMemo(() => {
    const r = seeded(3089);
    return Array.from({ length: 8 }, (_, i) => {
      const angle = (i / 8) * Math.PI * 2 + 0.35;
      const radius = 8.2 + r() * 6.8;
      return {
        key: `cloud-${i}`,
        x0: Math.cos(angle) * radius,
        y: -4.0 - r() * 2.4,
        z0: Math.sin(angle) * radius,
        scale: 3.6 + r() * 2.8,
        speed: 0.14 + r() * 0.12,
        phase: r() * Math.PI * 2,
      };
    });
  }, []);

  const refs = useRef<(T.Sprite | null)[]>([]);

  useFrame(() => {
    const t = simStateRef.current.elapsed;
    for (let i = 0; i < clouds.length; i++) {
      const sp = refs.current[i];
      const c = clouds[i]!;
      if (!sp) continue;
      const drift = ((c.x0 + t * c.speed + 18) % 36 + 36) % 36 - 18;
      sp.position.set(drift, c.y + Math.sin(t * 0.3 + c.phase) * 0.12, c.z0);
    }
  });

  return (
    <group>
      {clouds.map((c, i) => (
        <sprite
          key={c.key}
          ref={(el) => {
            refs.current[i] = el;
          }}
          position={[c.x0, c.y, c.z0]}
          scale={[c.scale * 1.65, c.scale * 0.92, 1]}
          material={mat}
          raycast={ignore}
        />
      ))}
    </group>
  );
});

const BUILDING_TINTS: Record<VillageBuilding["color"], string> = {
  sage: "#f2f8ef",
  terracotta: "#ffffff",
  harbor: "#edf3ff",
  ochre: "#fff7e2",
};

/** Build deterministic 3D flora, gardens & stationed community workers from the editable grid */
function collectFloraAndGardens(world: VillageWorld, spots: FishingSpot[], terrain: T.PlaneGeometry): {
  flora: FloraItem[];
  gardens: KitchenGarden[];
  workers: StationedWorker[];
} {
  const flora: FloraItem[] = [];
  const gardens = planGardens(world, pedestrianSpace(world));
  const workers: StationedWorker[] = [...spots];
  const river = watercourse(world);
  let willowCount = 0;

  for (let gz = 0; gz < world.height; gz++) {
    for (let gx = 0; gx < world.width; gx++) {
      const random = seeded(world.seed + gx * 7919 + gz * 2311);
      const tile = getTileAt(world, gx, gz);
      const [x, z] = gridToWorldXZ(gx, gz, world.width, world.height);

      if (tile.foliage === "trees") {
        const w = treeWidth(world, gx, gz);
        if (w > 3 && willowCount === 0) {
          willowCount += 1;
          flora.push({
            kind: "willow",
            key: `willow:${gx}:${gz}`,
            x,
            z,
            scale: 0.76,
            rotY: Math.PI / 4,
          });
        } else {
          flora.push({
            kind: "apple",
            key: `apple:${gx}:${gz}`,
            x,
            z,
            scale: 0.56 + random() * 0.18,
            rotY: random() * Math.PI * 2,
          });
        }
      }

      if (tile.foliage === "flowers" && river(gx, gz, 1) > 0.62 &&
          !gardens.some(plot => Math.hypot(x-plot.x,z-plot.z)<.94)) {
        flora.push({
          kind: "daisies",
          key: `daisies:${gx}:${gz}`,
          x: x + (random() - 0.5) * 0.35,
          z: z + (random() - 0.5) * 0.35,
          scale: 0.72 + random() * 0.36,
          rotY: random() * Math.PI * 2,
        });
      }

      if (tile.terrain !== "water" || tile.hasPath || Math.hypot(x, z) > 8.62) {
        continue;
      }

      for (const [dx, dz] of [[-1,0],[1,0],[0,-1],[0,1]] as const) {
        const near = getTileAt(world, gx + dx, gz + dz);
        if (near.terrain === "water" || near.hasPath || near.hasWall || random() < 0.14) continue;
        const side = dx + 2 * dz;
        const offset = random() * 0.72 - 0.36;
        if ([1,-1].some(k => getTileAt(world, gx - dz*k, gz + dx*k).hasPath &&
          Math.abs(k - offset) < 1.14)) continue;

        // Follow the actual curved bank, including east-west channels.
        let bx = x - dz * offset, bz = z + dx * offset;
        if (surfaceY(terrain, bx, bz) > 0.04) continue;
        for (let step = 0; step < 35 && surfaceY(terrain, bx, bz) < 0.07; step++) {
          bx += dx * 0.04;
          bz += dz * 0.04;
        }
        if (surfaceY(terrain, bx, bz) < 0.07) continue;
        // Tuck mossy river boulders along the shoreline
        flora.push({
          kind: "boulder",
          key: `bank-rock:${gx}:${gz}:${side}`,
          x: bx,
          z: bz,
          scale: 0.72 + random() * 0.52,
          rotY: random() * Math.PI * 2,
        });
        // Pair many boulders with delicate riverbank reed tufts
        if (random() < 0.65) {
          flora.push({
            kind: "reeds",
            key: `bank-reed:${gx}:${gz}:${side}`,
            x: bx + dx * 0.12 + (random() - 0.5) * 0.18,
            z: bz + dz * 0.12 + (random() - 0.5) * 0.24,
            scale: 0.8 + random() * 0.45,
            rotY: random() * Math.PI * 2,
          });
        }
      }
    }
  }

  for (const b of Object.values(world.buildings)) {
    if (b.kind === "market") {
      const pose = buildingPose(b, world.width, world.height);
      const [vendorX, vendorZ] = pose.project(...marketVendor);
      workers.push({
        key: `vendor:${b.id}`,
        role: "vendor",
        x: vendorX,
        z: vendorZ,
        rotY: pose.yaw + Math.PI / 2,
      });
    } else if (b.kind === "tower") {
      const pose = buildingPose(b, world.width, world.height);
      const [wardenX, wardenZ] = pose.project(0, 0.24);
      workers.push({
        key: `watchtower:${b.id}`,
        role: "watchtower",
        buildingId: b.id,
        x: wardenX,
        z: wardenZ,
        lift: 1.61 * pose.scale,
        rotY: pose.yaw,
      });
    }
  }

  // Reserve the seat and the line of the cast when dressing the bank.
  const clear = flora.filter(item => !spots.some(spot => {
    const dx = item.x - spot.x, dz = item.z - spot.z;
    const along = dx * Math.sin(spot.rotY) + dz * Math.cos(spot.rotY);
    const across = dx * Math.cos(spot.rotY) - dz * Math.sin(spot.rotY);
    return along > -0.35 && along < 1.12 && Math.abs(across) < 0.32;
  }));
  return { flora: clear, gardens, workers };
}

/** Soft 3D curling watercolor chimney smoke wisps clearly visible against pastel sky */
const ChimneySmoke3D = memo(function ChimneySmoke3D({
  position,
  simStateRef,
  seedOffset,
}: {
  position: [number, number, number];
  simStateRef: MutableRefObject<VillageSimState>;
  seedOffset: number;
}) {
  const count = 7;
  const meshRef = useRef<T.InstancedMesh>(null);
  const dummy = useMemo(() => new T.Object3D(), []);
  const tint = useMemo(() => new T.Color(1, 1, 1), []);
  const geo = useMemo(() => new T.IcosahedronGeometry(0.145, 2), []);
  const mat = useMemo(
    () =>
      new T.ShaderMaterial({
        uniforms: {
          uColor: { value: new T.Color("#f6f5fa") },
          uOpacity: { value: 0.72 },
        },
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
          varying float vAlpha;
          void main() {
            #ifdef USE_INSTANCING_COLOR
              vAlpha = instanceColor.r;
            #else
              vAlpha = 1.0;
            #endif
            vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uOpacity;
          varying float vAlpha;
          void main() {
            gl_FragColor = vec4(uColor, uOpacity * vAlpha);
            #include <colorspace_fragment>
          }
        `,
      }),
    []
  );

  useEffect(() => {
    return () => {
      geo.dispose();
      mat.dispose();
    };
  }, [geo, mat]);

  useFrame(() => {
    const inst = meshRef.current;
    if (!inst) return;
    const t = simStateRef.current.elapsed;
    for (let i = 0; i < count; i++) {
      const life = ((t * 0.22 + i / count + seedOffset) % 1 + 1) % 1;
      const curl = Math.sin(t * 1.1 + i * 1.4 + seedOffset * 6) * 0.11 * life;
      const windDrift = life * life * 0.62 + curl;
      dummy.position.set(
        position[0] + windDrift,
        position[1] + life * 1.38,
        position[2] - life * 0.26 + Math.cos(t * 0.8 + i) * 0.06 * life
      );
      const s = 0.55 + life * 1.45;
      dummy.scale.set(s * 1.18, s * 0.88, s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      const fadeIn = Math.min(1, life * 5.0);
      const fadeOut = Math.pow(1 - life, 1.25);
      tint.setScalar(fadeIn * fadeOut);
      inst.setColorAt(i, tint);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[geo, mat, count]}
      frustumCulled={false}
      raycast={ignore}
    />
  );
});

/** Drifting spring apple-blossom petals by day / warm golden firefly motes at dusk */
const DriftingPetals3D = memo(function DriftingPetals3D({
  dusk,
  simStateRef,
}: {
  dusk: boolean;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const count = 28;
  const meshRef = useRef<T.InstancedMesh>(null);
  const dummy = useMemo(() => new T.Object3D(), []);
  const seeds = useMemo(() => {
    const r = seeded(2029);
    return Array.from({ length: count }, () => ({
      x0: (r() - 0.5) * 14,
      z0: (r() - 0.5) * 13,
      y0: 0.7 + r() * 2.8,
      speed: 0.32 + r() * 0.35,
      phase: r() * Math.PI * 2,
      scale: 0.7 + r() * 0.65,
    }));
  }, []);

  const geo = useMemo(() => new T.CircleGeometry(0.042, 5), []);
  const mat = useMemo(
    () =>
      new T.MeshBasicMaterial({
        color: dusk ? "#ffe28a" : "#fff7f2",
        side: T.DoubleSide,
        transparent: true,
        opacity: dusk ? 0.85 : 0.78,
        depthWrite: false,
      }),
    [dusk]
  );

  useEffect(() => {
    return () => {
      geo.dispose();
      mat.dispose();
    };
  }, [geo, mat]);

  useFrame(() => {
    const inst = meshRef.current;
    if (!inst) return;
    const t = simStateRef.current.elapsed;
    for (let i = 0; i < count; i++) {
      const s = seeds[i]!;
      const driftX = ((s.x0 + t * s.speed + 8) % 16 + 16) % 16 - 8;
      const driftZ = s.z0 + Math.sin(t * 0.55 + s.phase) * 0.9;
      const y = dusk
        ? 0.65 + (s.y0 * 0.5) + Math.sin(t * 1.4 + s.phase) * 0.25
        : ((s.y0 - t * 0.16 + 3.2) % 3.2) + 0.35;
      dummy.position.set(driftX, y, driftZ);
      dummy.rotation.set(
        t * 1.2 + s.phase,
        t * 0.9 + s.phase,
        Math.sin(t * 1.8 + s.phase) * 0.8
      );
      const pulse = dusk ? 0.75 + 0.45 * Math.sin(t * 2.6 + s.phase) : 1;
      dummy.scale.setScalar(s.scale * pulse);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[geo, mat, count]}
      raycast={ignore}
      frustumCulled={false}
    />
  );
});

/** Single 3D building with watercolor shader, sepia ink hull, rotating sails or chimney smoke */
const Building3D = memo(function Building3D({
  building,
  kit,
  cottageHeroGeo,
  stockGeometry,
  shadowGeo,
  shadowMat,
  doorMaterial,
  field,
  paper,
  archTextures,
  dusk,
  inkMaterial,
  simStateRef,
}: {
  building: VillageBuilding;
  kit: Storybook3DKit;
  cottageHeroGeo: T.BufferGeometry;
  stockGeometry: T.BufferGeometry;
  doorMaterial: T.Material;
  shadowGeo: T.BufferGeometry;
  shadowMat: T.Material;
  field: VillageField;
  paper: T.Texture;
  archTextures: ArchWatercolorTextures | null;
  dusk: boolean;
  inkMaterial: T.ShaderMaterial;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const sailsRef = useRef<T.Mesh>(null);
  const doorRef = useRef<T.Group>(null);
  const towerMesh = useRef<T.Mesh>(null);
  const towerInk = useRef<T.Mesh>(null);
  const stockRef = useRef<T.Mesh>(null);
  const intactRef = useRef<T.Group>(null);
  const ruinRef = useRef<T.Group>(null);
  const { x, z, yaw: rotY, scale } = buildingPose(building);
  const ground = field.sampleHeight(x, z);
  const variant = building.kind === "cottage" ? "hearth" : building.kind;

  const geometry =
    variant === "hearth"
      ? cottageHeroGeo
      : variant === "town_center"
        ? kit.townHall
        : variant === "market"
          ? kit.market
          : variant === "tower"
            ? kit.watchtower
            : kit.mill;

  const { material, uniforms } = useMemo(
    () =>
      createWatercolorMaterial({
        paper,
        archTextures,
        dusk,
        tint: BUILDING_TINTS[building.color],
        edgeInk: 0.52,
        oak: variant === "market" ? {...cottageWear(building.id),surface:"market"} : undefined,
        tower: variant === "tower" ? cottageWear(building.id) : undefined,
        lamp:
          variant === "tower"
            ? new T.Vector3(...beacon)
            : variant === "market"
              ? new T.Vector3(...marketLamp)
              : variant === "town_center"
                ? new T.Vector3(...townHallLamp)
                : undefined,
      }),
    [paper, archTextures, building.id, building.color, dusk, variant]
  );

  useEffect(() => {
    uniforms.uDusk.value = dusk ? 1 : 0;
  }, [dusk, uniforms]);

  useEffect(() => () => material.dispose(), [material]);

  useFrame(() => {
    const ruined = (simStateRef.current.combat.buildingHp[building.id] ?? 1) <= 0;
    if (intactRef.current) intactRef.current.visible = !ruined;
    if (ruinRef.current) ruinRef.current.visible = ruined;
    if (ruined) return;

    if (stockRef.current) {
      const count = simStateRef.current.gardens[building.id]?.harvests ?? 0;
      stockRef.current.visible=count>0;
      stockRef.current.scale.y=.54+.15*Math.min(3,count);
    }
    if (sailsRef.current) {
      sailsRef.current.rotation.z = 0.78 - simStateRef.current.elapsed * 0.32;
    }
    if (doorRef.current) {
      const open = simStateRef.current.doors?.[building.id]?.open ?? 0;
      doorRef.current.rotation.y = -open * 1.5;
    }
  });

  const exposure = useMemo(
    () => building.kind === "cottage" ? wallExposure(building, field) : undefined,
    [building, field]
  );
  const hall = useHeroGLB("hall", {
    enabled: variant === "town_center",
    dusk,
    tint: BUILDING_TINTS[building.color],
  });
  const heroMarket = useHeroGLB("market", {
    enabled: variant === "market",
    dusk,
    tint: BUILDING_TINTS[building.color],
  });
  const activeHeroCottage = useHeroGLB("cottage", {
    enabled: variant === "hearth",
    appearanceId: building.id,
    exposure,
    dusk,
    inkMaterial,
    tint: BUILDING_TINTS[building.color],
  });
  useFrame(({ camera, size }) => {
    if (variant === "tower" && towerMesh.current && towerInk.current) {
      const mesh = towerMesh.current;
      const distance = Math.hypot(camera.position.x-x,camera.position.z-z,camera.position.y-ground-scale*1.4);
      const pixels = scale * size.height * camera.projectionMatrix.elements[5] * .64 / Math.max(.1,distance);
      const near = pixels > (mesh.geometry === kit.watchtower ? 65 : 84);
      mesh.geometry = near ? kit.watchtower : kit.distantTower;
      towerInk.current.visible = near;
    }
    if (activeHeroCottage) {
      updateCottageView(activeHeroCottage, camera, size.height, simStateRef.current.elapsed, simStateRef.current.doorstepTrips[building.id] ?? 0);
    }
  });
  const flue = activeHeroCottage?.getObjectByName("Flue");
  const chimneyPos: [number, number, number] | null =
    variant === "town_center"
      ? hall?.getObjectByName("Flue")?.position.toArray() ?? [...townHallSmokeOrigin]
      : variant !== "hearth"
        ? null
        : flue
          ? flue.position.toArray()
          : [0.33, 2.02, -0.1];

  return (
    <group
      name={`village-${building.kind}`}
      position={[x, ground - 0.03, z]}
      rotation={[0, rotY, 0]}
      scale={scale}
    >
      <group ref={intactRef}>
        {hall ? <primitive object={hall} /> : heroMarket ? <primitive object={heroMarket} /> : activeHeroCottage ? (
          <>
            <primitive object={activeHeroCottage} />
            <mesh
              geometry={kit.cottageDoorway}
              material={doorMaterial}
              position={[0.425, 0.4525, 0.618]}
              raycast={ignore}
            />
            <group
              ref={doorRef}
              name={`village-door-${building.id}`}
              position={[0.265, 0.4525, 0.636]}
            >
              <mesh
                geometry={kit.cottageDoor}
                material={doorMaterial}
                castShadow
                raycast={ignore}
              />
            </group>
            {(["Seat", "Threshold"] as const).map((name) => {
              const point = activeHeroCottage.getObjectByName(name)?.position;
              if (!point) return null;
              return (
                <mesh
                  key={name}
                  position={[point.x, 0.042 / scale, point.z]}
                  scale={name === "Seat" ? [0.68, 1, 0.42] : [1.04, 1, 0.7]}
                  geometry={shadowGeo}
                  material={shadowMat}
                  raycast={ignore}
                />
              );
            })}
          </>
        ) : (
          <>
            <mesh
              ref={towerMesh}
              geometry={geometry}
              material={material}
              castShadow
              receiveShadow
              raycast={ignore}
            />
            <mesh ref={towerInk} geometry={geometry} material={inkMaterial} raycast={ignore} />
          </>
        )}

        {variant === "market" && (
          <mesh name="garden-produce" ref={stockRef} geometry={stockGeometry}
            position={[.36,.31,.54]} material={material} raycast={ignore}/>
        )}
        {variant === "mill" && (
          <mesh
            ref={sailsRef}
            position={millHub}
            geometry={kit.millSails}
            material={material}
            castShadow
            raycast={ignore}
          >
            <mesh
              geometry={kit.millSails}
              material={inkMaterial}
              raycast={ignore}
            />
          </mesh>
        )}

        {chimneyPos && (
          <ChimneySmoke3D
            position={chimneyPos}
            simStateRef={simStateRef}
            seedOffset={(building.gx * 0.37 + building.gz * 0.23) % 1}
          />
        )}
      </group>

      <group ref={ruinRef} visible={false} name={`village-${building.kind}-ruin`}>
        <mesh
          geometry={kit.ruinedBuilding}
          material={material}
          castShadow
          receiveShadow
          raycast={ignore}
        />
        <mesh geometry={kit.ruinedBuilding} material={inkMaterial} raycast={ignore} />
      </group>
    </group>
  );
});

/** Single arched stone bridge that collapses to broken abutments at 0 HP and restores at Dawn */
const BrookBridge3D = memo(function BrookBridge3D({
  bridgeKey,
  position,
  rotationY,
  span,
  collapsed,
  material,
  inkMaterial,
  dusk,
  simStateRef,
}: {
  bridgeKey: string;
  position: [number, number, number];
  rotationY: number;
  span: T.BufferGeometry;
  collapsed: T.BufferGeometry;
  material: T.ShaderMaterial;
  inkMaterial: T.ShaderMaterial;
  dusk: boolean;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const intactRef = useRef<T.Group>(null);
  const brokenRef = useRef<T.Group>(null);
  const heroBridge = useHeroGLB("bridge", { dusk });

  useFrame(() => {
    const isBroken = (simStateRef.current.combat.bridgeHp[bridgeKey] ?? 1) <= 0;
    if (intactRef.current) intactRef.current.visible = !isBroken;
    if (brokenRef.current) brokenRef.current.visible = isBroken;
  });

  return (
    <group
      name="brook-bridge"
      position={position}
      scale={spanScale}
      rotation-y={rotationY}
    >
      <group ref={intactRef}>
        {heroBridge ? (
          <primitive object={heroBridge} />
        ) : (
          <>
            <mesh
              geometry={span}
              material={material}
              castShadow
              receiveShadow
              raycast={ignore}
            />
            <mesh geometry={span} material={inkMaterial} raycast={ignore} />
          </>
        )}
      </group>
      <group ref={brokenRef} visible={false} name="brook-bridge-collapsed">
        <mesh
          geometry={collapsed}
          material={material}
          castShadow
          receiveShadow
          raycast={ignore}
        />
        <mesh geometry={collapsed} material={inkMaterial} raycast={ignore} />
      </group>
    </group>
  );
});

/** Single 3D swaying willow or spring blossom tree with sepia-inked trunk */
const Tree3D = memo(function Tree3D({
  item,
  trunk,
  trunkLods,
  boughs,
  crown,
  cardCrown,
  cardMaterial,
  material,
  inkMaterial,
  dusk,
  simStateRef,
}: {
  item: FloraItem;
  trunk: T.BufferGeometry;
  trunkLods?: StudyLODSet;
  boughs?: T.BufferGeometry;
  crown: T.BufferGeometry;
  cardCrown?: T.BufferGeometry;
  cardMaterial?: WillowCardMaterialHandle | null;
  material: T.ShaderMaterial;
  inkMaterial: T.ShaderMaterial;
  dusk: boolean;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const crownRef = useRef<T.Group>(null);
  const phase = item.x * 0.38 + item.z * 0.27;
  const swayAmp = item.kind === "willow" ? 0.032 : 0.032;

  useFrame(() => {
    const g = crownRef.current;
    if (!g) return;
    const t = simStateRef.current.elapsed;
    const gustWave = sampleWindGust(item.x, item.z, t);
    const breeze =
      Math.sin(t * 1.15 + phase) * 0.55 +
      Math.sin(t * 2.25 + phase * 1.7) * 0.28 +
      gustWave * 1.35;
    g.rotation.z = -breeze * swayAmp;
    g.rotation.x =
      (Math.cos(t * 0.85 + phase) * 0.45 + gustWave * 0.55) * swayAmp;
    if (cardMaterial) {
      cardMaterial.material.uniforms.uTime!.value = t;
      cardMaterial.material.uniforms.uGust!.value = gustWave;
    }
  });

  const useStudyTrunk = Boolean(trunkLods?.near);
  const useCardCrown = Boolean(cardCrown && cardMaterial);

  return (
    <group
      position={[item.x, 0, item.z]}
      rotation={[0, item.rotY, 0]}
      scale={item.scale}
    >
      {useStudyTrunk && trunkLods ? (
        // TRELLIS willow_near.glb is normalized to height = 1.0 (0.83 x 1.00 x 0.93);
        // keep a slender trunk width (0.92) and 1.92 height so mossy roots flare cleanly
        // at y = 0 while upper forks tuck inside the painted watercolor leaf-card canopy.
        <TexturedStudyLOD
          lods={trunkLods}
          profile="bark"
          instanceId={item.key}
          dusk={dusk}
          inkMaterial={inkMaterial}
          referenceHeight={1.92 * item.scale}
          scale={[0.92, 1.92, 0.92]}
        />
      ) : (
        <>
          <mesh
            geometry={trunk}
            material={material}
            castShadow
            receiveShadow
            raycast={ignore}
          />
          <mesh geometry={trunk} material={inkMaterial} raycast={ignore} />
        </>
      )}
      {useStudyTrunk && boughs && (
        <mesh geometry={boughs} material={material} raycast={ignore} />
      )}
      <group ref={crownRef}>
        {useCardCrown && cardCrown && cardMaterial ? (
          <mesh
            geometry={cardCrown}
            material={cardMaterial.material}
            customDepthMaterial={cardMaterial.depthMaterial}
            castShadow
            receiveShadow
            raycast={ignore}
          />
        ) : (
          <mesh
            geometry={crown}
            material={material}
            castShadow
            receiveShadow
            raycast={ignore}
          />
        )}
      </group>
    </group>
  );
});

/** Articulated 3D Beatrix Potter / Redwall woodland critter villager */
const CritterWalker3D = memo(function CritterWalker3D({
  agentId,
  world,
  species,
  role,
  traitSeed,
  personality,
  critterKit,
  heroGlb,
  material,
  inkMaterial,
  batch,
  field,
  features,
  dusk,
  simStateRef,
}: {
  agentId: string;
  world: VillageWorld;
  species: CritterSpecies;
  role: CritterRole;
  traitSeed: number;
  personality: CritterPersonality;
  critterKit: CritterGeometryKit;
  heroGlb?: AnimatedVillageModel | null;
  material: T.ShaderMaterial;
  inkMaterial: T.ShaderMaterial;
  batch?: CritterBatch;
  field: VillageField;
  features: DerivedVillageFeatures;
  dusk: boolean;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const prevPosRef = useRef<{ x: number; z: number } | null>(null);
  const distanceRef = useRef(0);

  const actorModel = useMemo(
    () =>
      heroGlb
        ? createCritterFromGLB({
            glb: heroGlb.scene,
            animations: heroGlb.animations,
            kit: critterKit,
            species,
            role,
            traitSeed,
            personality,
            dusk,
            material,
            inkMaterial,
          })
        : createCritter3D({
            kit: critterKit,
            species,
            role,
            traitSeed,
            personality,
            material,
            inkMaterial,
            batch,
          }),
    [heroGlb, critterKit, species, role, traitSeed, personality, dusk, material, inkMaterial, batch]
  );

  useEffect(() => () => actorModel.dispose(), [actorModel]);

  useFrame(() => {
    const sim = simStateRef.current;
    const actor = sim.agents.find((a) => a.id === agentId);
    actorModel.root.visible = Boolean(actor);
    if (!actor) {
      actorModel.sync();
      return;
    }

    const dx = Math.sin(actor.heading);
    const dz = Math.cos(actor.heading);
    const ax = actor.worldX;
    const az = actor.worldZ;

    let y = field.sampleHeight(ax, az);
    let slope = 0;
    for (const b of features.bridges) {
      const [bx, bz] = gridToWorldXZ(b.gx, b.gz, world.width, world.height);
      const along = b.orientation === "ew" ? ax - bx : az - bz;
      const across = b.orientation === "ew" ? az - bz : ax - bx;
      if (Math.abs(across) < 0.48 && Math.abs(along) < bridgeHalfLength) {
        const deckY = b.deckY + bridgeHeight(along) + 0.03;
        if (deckY > y) {
          y = deckY;
          const step = 0.08;
          const nextDeck =
            b.deckY +
            bridgeHeight(along + step * (b.orientation === "ew" ? dx : dz)) +
            0.03;
          slope = T.MathUtils.clamp((nextDeck - deckY) / step, -0.35, 0.35);
        }
      }
    }

    const prev = prevPosRef.current;
    let moved = 0;
    if (prev) {
      moved = Math.hypot(ax - prev.x, az - prev.z);
      distanceRef.current += moved;
    }
    prevPosRef.current = { x: ax, z: az };

    actorModel.root.position.set(ax, y + (actor.lift ?? 0), az);
    actorModel.root.rotation.y = actor.heading;
    actorModel.pose({
      time: sim.elapsed,
      distance: distanceRef.current,
      moving: moved > 0.0004,
      slope,
      dusk,
      activity: actor.activity,
      exchange:
        actor.visit?.stage === "handoff"
          ? actor.visit.distance / HANDOFF_SECONDS
          : 0,
      loaded: actor.cargo === "coins",
    });
  });

  return <primitive object={actorModel.root} scale={0.52} />;
});

/** Instanced painted watercolor grass & wildflower tufts hugging the brook banks & open meadow */
const BankGrassTufts3D = memo(function BankGrassTufts3D({
  world,
  field,
  dusk,
  simStateRef,
}: {
  world: VillageWorld;
  field: VillageField;
  dusk: boolean;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const meshRef = useRef<T.InstancedMesh>(null);
  const geo = useMemo(() => createCrossedCardGeometry(0.42, 0.34, 2), []);
  const { material, uniforms } = useMemo(
    () =>
      createWatercolorCardMaterial({
        map: getGrassTuftCardTexture(),
        dusk,
        sway: 0.036,
      }),
    [dusk]
  );

  useEffect(() => {
    uniforms.uDusk.value = dusk ? 1 : 0;
  }, [dusk, uniforms]);

  useEffect(() => {
    return () => {
      geo.dispose();
      material.dispose();
    };
  }, [geo, material]);

  const placements = useMemo(() => {
    const out: Array<{ x: number; y: number; z: number; rotY: number; scale: number }> = [];
    const scatter = seeded(world.seed + 7129);
    const river = watercourse(world);
    const [ox, oz] = gridToWorldXZ(0, 0, world.width, world.height);
    const buildings = new Set(
      Object.values(world.buildings).map((b) => tileKey(b.gx, b.gz))
    );

    for (let n = 0; n < 435; n++) {
      const x = scatter() * world.width - world.width / 2;
      const z = scatter() * world.height - world.height / 2;
      const radius = Math.hypot(x, z);
      if (radius > 8.65) continue;
      const u = x - ox;
      const v = z - oz;
      const gx = Math.round(u);
      const gz = Math.round(v);
      const tile = getTileAt(world, gx, gz);
      if (tile.hasPath || tile.hasWall || buildings.has(tileKey(gx, gz))) continue;

      const cover = river(u, v, tile.terrain === "water" ? 0 : 1);
      if (cover < 0.54) continue;
      const nearBank = cover < 0.88 || radius > 8.1;
      // Concentrate painted grass tufts along the brook edge & island rim, with lighter meadow scatter
      if (!nearBank && scatter() > 0.13) continue;

      const y = Math.max(0.18, field.sampleHeight(x, z));
      out.push({
        x,
        y: y - 0.03,
        z,
        rotY: scatter() * Math.PI * 2,
        scale: (nearBank ? 0.85 : 0.68) + scatter() * 0.45,
      });
    }
    return out;
  }, [world, field]);

  useEffect(() => {
    const inst = meshRef.current;
    if (!inst) return;
    const dummy = new T.Object3D();
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i]!;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rotY, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
  }, [placements]);

  useFrame(() => {
    uniforms.uTime.value = simStateRef.current.elapsed;
  });

  if (placements.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[geo, material, placements.length]}
      raycast={ignore}
      frustumCulled={false}
    />
  );
});

/** Stationed 3D woodland critter worker (Hedgehog Vendor, Otter Fisher, or Watchtower Badger) */
const StationedCritter3D = memo(function StationedCritter3D({
  worker,
  worldSeed,
  critterKit,
  heroGlb,
  material,
  inkMaterial,
  batch,
  field,
  dusk,
  simStateRef,
}: {
  worker: StationedWorker;
  worldSeed: number;
  critterKit: CritterGeometryKit;
  heroGlb?: AnimatedVillageModel | null;
  material: T.ShaderMaterial;
  inkMaterial: T.ShaderMaterial;
  batch?: CritterBatch;
  field: VillageField;
  dusk: boolean;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const drop = worker.role === "fisher" ? worker.seatY - worker.waterY : undefined;
  const species: CritterSpecies =
    worker.role === "fisher"
      ? "otter"
      : worker.role === "watchtower"
        ? "badger"
        : "hedgehog";
  const traitSeed = useMemo(
    () => hashCritterSeed(worldSeed, 19, worker.key, worker.role),
    [worldSeed, worker.key, worker.role]
  );
  const personality: CritterPersonality =
    worker.role === "watchtower"
      ? "cautious"
      : worker.role === "fisher"
        ? "curious"
        : "jolly";

  const model = useMemo(
    () =>
      heroGlb
        ? createCritterFromGLB({
            glb: heroGlb.scene,
            animations: heroGlb.animations,
            kit: critterKit,
            species,
            role: worker.role,
            traitSeed,
            personality,
            dusk,
            material,
            inkMaterial,
            waterDrop: drop,
          })
        : createCritter3D({
            kit: critterKit,
            species,
            role: worker.role,
            traitSeed,
            personality,
            material,
            inkMaterial,
            waterDrop: drop,
            batch,
          }),
    [heroGlb, critterKit, species, worker.role, traitSeed, personality, dusk, material, inkMaterial, drop, batch]
  );

  useEffect(() => () => model.dispose(), [model]);

  const y =
    worker.role === "fisher"
      ? worker.seatY
      : worker.role === "watchtower"
        ? field.sampleHeight(worker.x, worker.z) + worker.lift
        : field.sampleHeight(worker.x, worker.z);

  useEffect(() => {
    model.root.position.set(worker.x, y, worker.z);
    model.root.rotation.y = worker.rotY;
  }, [model, worker.x, y, worker.z, worker.rotY]);

  useFrame(() => {
    const sim = simStateRef.current;
    if (worker.role === "watchtower") {
      const hp = sim.combat.buildingHp[worker.buildingId] ?? 1;
      model.root.visible = hp > 0;
      if (hp <= 0) {
        model.sync();
        return;
      }
    }
    let exchange = 0;
    if (worker.role === "vendor") {
      const marketId = worker.key.slice(7);
      const garden = sim.gardens[marketId];
      const visitor = sim.agents.find(
        (a) => a.visit?.stage === "handoff" && a.targetId === marketId
      );
      exchange =
        garden?.phase === "handoff"
          ? garden.progress
          : visitor?.visit
            ? visitor.visit.distance / HANDOFF_SECONDS
            : 0;
    }
    model.pose({
      time: sim.elapsed + worker.x * 0.7 + worker.z * 0.37,
      distance: 0,
      moving: false,
      slope: 0,
      dusk,
      activity:
        worker.role === "fisher"
          ? "fish"
          : worker.role === "watchtower"
            ? "ward"
            : exchange > 0
              ? "handoff"
              : "idle",
      exchange,
    });
  });

  const actorScale =
    worker.role === "fisher"
      ? fisherScale
      : worker.role === "watchtower"
        ? 0.42
        : 0.52;

  return <primitive object={model.root} scale={actorScale} />;
});

function useOptionalTexture(url: string, repeat = false): T.Texture | null {
  const [tex, setTex] = useState<T.Texture | null>(null);
  useEffect(() => {
    let active = true;
    let loaded: T.Texture | null = null;
    const loader = new T.TextureLoader();
    loader.load(
      url,
      (t) => {
        if (!active) {
          t.dispose();
          return;
        }
        t.colorSpace = T.SRGBColorSpace;
        t.anisotropy = 4;
        if (repeat) {
          t.wrapS = T.RepeatWrapping;
          t.wrapT = T.RepeatWrapping;
        }
        t.needsUpdate = true;
        loaded = t;
        setTex(t);
      },
      undefined,
      () => {
        // Fall back cleanly to procedural rendering if texture unavailable
      },
    );
    return () => {
      active = false;
      loaded?.dispose();
    };
  }, [url, repeat]);
  return tex;
}

const Landscape3D = memo(function Landscape3D({
  world,
  field,
  features,
  simStateRef,
  paper,
  agents,
}: Props & {
  paper: T.Texture;
  agents: VillageSimState["agents"];
}) {
  const { size } = useThree();
  const dusk = world.timeOfDay === "dusk";

  const kit = useMemo(() => createStorybook3DKit(), []);
  const stockGeometry=useMemo(()=>{
    const p=new Paint();
    for(let i=0;i<7;i++){
      const a=i*Math.PI/3;
      const r=i===6?0:.081;
      p.oval(i%2?"#c84c31":"#dc733f",[r*Math.cos(a),i===6?.116:.06,r*Math.sin(a)],[.046,.044,.043],undefined,7);
    }
    return p.finish();
  },[]);
  useEffect(()=>()=>stockGeometry.dispose(),[stockGeometry]);
  useEffect(() => () => kit.dispose(), [kit]);

  // Sculpted Blender Beatrix Potter hero GLBs (non-suspending, clean procedural fallback)
  const boulderAGeo = useVillageRockGeometry("boulderA", kit.boulder);
  const boulderBGeo = useVillageRockGeometry("boulderB", kit.boulderB);
  const boulderCGeo = useVillageRockGeometry("boulderC", kit.boulderC);
  const cliffShardGeo = useVillageRockGeometry("cliffShard", kit.boulderB);
  const willowTrunkGeo = kit.willowTrunk;
  const willowCrownGeo = kit.willowCrown;
  const willowCardGeo = useMemo(() => buildWillowCardCanopyGeometry(), []);
  useEffect(() => () => willowCardGeo.dispose(), [willowCardGeo]);
  const willowCardTex = useOptionalTexture(WILLOW_CARD_TEXTURE_URL);
  const willowCardMat = useMemo(
    () => (willowCardTex ? createWillowCardMaterial(willowCardTex, dusk) : null),
    [willowCardTex, dusk],
  );
  useEffect(() => () => willowCardMat?.dispose(), [willowCardMat]);

  const appleCardGeo = useMemo(() => buildAppleBlossomCardCanopyGeometry(), []);
  useEffect(() => () => appleCardGeo.dispose(), [appleCardGeo]);
  const appleCardTex = useOptionalTexture(APPLE_BLOSSOM_CARD_TEXTURE_URL);
  const appleCardMat = useMemo(
    () => (appleCardTex ? createWillowCardMaterial(appleCardTex, dusk) : null),
    [appleCardTex, dusk],
  );
  useEffect(() => () => appleCardMat?.dispose(), [appleCardMat]);

  const rimOverhangTex = useOptionalTexture(CLIFF_OVERHANG_CARD_TEXTURE_URL);
  const rimOverhangMat = useMemo(
    () => (rimOverhangTex ? createWillowCardMaterial(rimOverhangTex, dusk) : null),
    [rimOverhangTex, dusk],
  );
  useEffect(() => () => rimOverhangMat?.dispose(), [rimOverhangMat]);

  const cliffTex = useOptionalTexture(CLIFF_WATERCOLOR_TEXTURE_URL, true);
  const cliffMat = useMemo(
    () =>
      cliffTex
        ? createTexturedWatercolorMaterial({
            map: cliffTex,
            dusk,
            limestone: true,
            vertexColors: true,
            edgeInk: 0.25,
          }).material
        : null,
    [cliffTex, dusk],
  );
  useEffect(() => () => cliffMat?.dispose(), [cliffMat]);

  const archStoneTex = useOptionalTexture("/textures/village/arch-stone.webp", true);
  const archThatchTex = useOptionalTexture("/textures/village/arch-thatch.webp", true);
  const archPlasterTex = useOptionalTexture("/textures/village/arch-plaster.webp", true);
  const archTextures = useMemo<ArchWatercolorTextures | null>(
    () =>
      archStoneTex && archThatchTex && archPlasterTex
        ? { stone: archStoneTex, thatch: archThatchTex, plaster: archPlasterTex }
        : null,
    [archStoneTex, archThatchTex, archPlasterTex],
  );

  const blossomTrunkGeo = kit.appleTrunk;
  const blossomCrownGeo = kit.appleCrown;
  const cottageHeroGeo = kit.hearth;
  const boulderVariants = useMemo(
    () => [boulderAGeo, boulderBGeo, boulderCGeo] as const,
    [boulderAGeo, boulderBGeo, boulderCGeo]
  );

  const terrain = useMemo(() => meadowSurface(world, field, features.bridges), [world, field, features.bridges]);
  const spots = useMemo(() => fishingSpots(world, features, terrain), [world, features, terrain]);
  const { flora, gardens, workers } = useMemo(
    () => collectFloraAndGardens(world, spots, terrain), [world, spots, terrain]
  );

  const underside = useMemo(() => floatingIslandUnderside(world, field), [world, field]);
  const rimOverhangGeo = useMemo(
    () =>
      buildIslandRimOverhangGeometry(
        collectIslandRimSamples(world, field, 54),
        world.seed,
      ),
    [world, field],
  );
  const waterfalls = useMemo(() => collectRimWaterfalls(world), [world]);
  const marks = useMemo(() => meadowMarks(world), [world]);
  const ink = useMemo(() => meadowInk(world, field, terrain), [world, field, terrain]);
  const span = useMemo(() => buildRiverBridge(), []);
  const detailKit = useMemo(() => createDetailKit(), []);
  const critterKit = useMemo(() => buildCritterGeometryKit(), []);
  const details = useMemo(() => {
    const trees = flora
      .filter((item): item is FloraItem & { kind: "willow" | "apple" } =>
        item.kind === "willow" || item.kind === "apple"
      )
      .map((t) => ({ key: t.key, kind: t.kind, x: t.x, z: t.z, scale: t.scale }));
    const bankRocks = flora
      .filter((item) => item.kind === "boulder")
      .map((r) => ({ key: r.key, x: r.x, z: r.z, scale: r.scale, rotY: r.rotY }));
    return planVillageDetails({
      world,
      field,
      bridges: features.bridges,
      gardens,
      trees,
      bankRocks,
      fishingSpots: spots,
    });
  }, [world, field, features.bridges, gardens, flora, spots]);
  const rabbitHeroGlb = useVillageAnimatedModel("rabbitVillagerHero");
  const badgerHeroGlb = useVillageAnimatedModel("badgerHero");
  const hedgehogHeroGlb = useVillageAnimatedModel("hedgehogHero");
  const otterHeroGlb = useVillageAnimatedModel("otterHero");

  // Staged TRELLIS.2 runtime study LODs (mossy focal rock + gnarled willow trunk)
  const studyRockNear = useVillageModel("studyRockNear");
  const studyRockFar = useVillageModel("studyRockFar");
  const studyRockTiny = useVillageModel("studyRockTiny");
  const studyWillowNear = useVillageModel("studyWillowNear");
  const studyWillowFar = useVillageModel("studyWillowFar");
  const studyWillowTiny = useVillageModel("studyWillowTiny");

  const rockStudyLods = useMemo<StudyLODSet>(
    () => ({ near: studyRockNear, far: studyRockFar, tiny: studyRockTiny }),
    [studyRockNear, studyRockFar, studyRockTiny]
  );
  const willowStudyLods = useMemo<StudyLODSet>(
    () => ({ near: studyWillowNear, far: studyWillowFar, tiny: studyWillowTiny }),
    [studyWillowNear, studyWillowFar, studyWillowTiny]
  );
  // Every riverbank boulder shares one instanced draw per LOD level.
  // TRELLIS rock_near.glb is normalized to height 1.0; 0.23 matches the
  // 0.61 m x 0.23 m riverbank baseline, and 0.62 m is its visible span.
  const rockInstances = useMemo<StudyInstance[]>(() => {
    const out: StudyInstance[] = [];
    const q = new T.Quaternion();
    const up = new T.Vector3(0, 1, 0);
    for (const item of flora) {
      if (item.kind !== "boulder") continue;
      const y = surfaceY(terrain, item.x, item.z);
      const s = item.scale * 0.23;
      out.push({
        key: item.key,
        matrix: new T.Matrix4().compose(
          new T.Vector3(item.x, y - 0.02, item.z),
          q.setFromAxisAngle(up, item.rotY),
          new T.Vector3(s, s, s)
        ),
        height: 0.62 * item.scale,
      });
    }
    return out;
  }, [flora, terrain]);

  // Contact shadows for reeds and instanced boulders, plus the two small
  // pebbles each boulder carries, all batched by geometry variant.
  const rockStudyActive = Boolean(rockStudyLods.near);
  const floraExtras = useMemo(() => {
    const shadows: T.Matrix4[] = [];
    const pebbles: T.Matrix4[][] = [[], [], []];
    const reeds: Array<{
      key: string;
      x: number;
      y: number;
      z: number;
      rotY: number;
      scale: number;
    }> = [];
    const daisies: T.Matrix4[] = [];
    const q = new T.Quaternion();
    const euler = new T.Euler();
    const shadowLocal = new T.Matrix4();
    const pebbleLocal = new T.Matrix4();
    const scratch = new T.Matrix4();
    for (let floraIdx = 0; floraIdx < flora.length; floraIdx++) {
      const item = flora[floraIdx]!;
      if (item.kind === "reeds") {
        const y = surfaceY(terrain, item.x, item.z);
        reeds.push({
          key: item.key,
          x: item.x,
          y,
          z: item.z,
          rotY: item.rotY,
          scale: item.scale,
        });
        shadows.push(
          new T.Matrix4().compose(
            new T.Vector3(item.x, y + 0.01, item.z),
            new T.Quaternion(),
            new T.Vector3(0.46 * item.scale, 1, 0.46 * item.scale)
          )
        );
        continue;
      }
      if (item.kind === "daisies") {
        const y = surfaceY(terrain, item.x, item.z);
        daisies.push(
          new T.Matrix4().compose(
            new T.Vector3(item.x, y - 0.02, item.z),
            q.setFromAxisAngle(new T.Vector3(0, 1, 0), item.rotY),
            new T.Vector3(item.scale, item.scale, item.scale)
          )
        );
        continue;
      }
      if (item.kind !== "boulder" || !rockStudyActive) continue;
      const y = surfaceY(terrain, item.x, item.z);
      const root = new T.Matrix4().compose(
        new T.Vector3(item.x, y - 0.02, item.z),
        q.setFromAxisAngle(new T.Vector3(0, 1, 0), item.rotY),
        new T.Vector3(item.scale, item.scale, item.scale)
      );
      shadowLocal.compose(
        new T.Vector3(0, 0.032, 0.04),
        new T.Quaternion(),
        new T.Vector3(0.78, 1, 0.68)
      );
      shadows.push(new T.Matrix4().multiplyMatrices(root, shadowLocal));

      const a = (floraIdx + 1) % 3;
      scratch.multiplyMatrices(
        root,
        pebbleLocal.compose(
          new T.Vector3(0.31, -0.005, 0.14),
          q.setFromEuler(euler.set(0.08, floraIdx * 1.1, -0.05)),
          new T.Vector3(0.26, 0.26, 0.26)
        )
      );
      pebbles[a]!.push(scratch.clone());

      const b = (floraIdx + 2) % 3;
      scratch.multiplyMatrices(
        root,
        pebbleLocal.compose(
          new T.Vector3(-0.27, -0.008, -0.18),
          q.setFromEuler(euler.set(-0.06, floraIdx * 2.3, 0.04)),
          new T.Vector3(0.2, 0.2, 0.2)
        )
      );
      pebbles[b]!.push(scratch.clone());
    }
    return { shadows, pebbles, reeds, daisies };
  }, [flora, terrain, rockStudyActive]);

  const appleTrees = useMemo<AppleTreePlacement[]>(
    () =>
      flora
        .filter((item) => item.kind === "apple")
        .map((item) => ({
          key: item.key,
          x: item.x,
          y: field.sampleHeight(item.x, item.z),
          z: item.z,
          rotY: item.rotY,
          scale: item.scale,
        })),
    [flora, field]
  );

  useEffect(() => () => terrain.dispose(), [terrain]);
  useEffect(() => () => underside.dispose(), [underside]);
  useEffect(() => () => rimOverhangGeo.dispose(), [rimOverhangGeo]);
  useEffect(() => () => marks.dispose(), [marks]);
  useEffect(() => () => ink.dispose(), [ink]);
  useEffect(() => () => span.dispose(), [span]);
  useEffect(() => () => critterKit.dispose(), [critterKit]);
  useEffect(() => () => detailKit.dispose(), [detailKit]);

  const { material: sharedMat, uniforms: sharedUniforms } = useMemo(
    () =>
      createWatercolorMaterial({
        paper,
        archTextures,
        dusk,
        edgeInk: 0.62,
        creaseInk: 0.72,
        hatchStrength: 0.26,
      }),
    [paper, archTextures, dusk]
  );
  const { material: critterMat, uniforms: critterUniforms } = useMemo(
    () =>
      createWatercolorMaterial({
        paper,
        dusk,
        edgeInk: 0.74,
        creaseInk: 0.48,
        hatchStrength: 0.22,
      }),
    [paper, dusk]
  );
  const { material: inkMaterial, uniforms: inkUniforms } = useMemo(
    () => createInkHullMaterial({ dusk, thickness: 1.22 }),
    [dusk]
  );
  const critterBatch = useMemo(
    () => new CritterBatch(critterKit, critterMat, inkMaterial),
    [critterKit, critterMat, inkMaterial]
  );
  useEffect(() => {
    critterBatch.retain();
    return () => critterBatch.release();
  }, [critterBatch]);

  // Hand-painted watercolor + sepia-ink botanical cards for daisies
  const daisyCardGeo = useMemo(() => createCrossedCardGeometry(0.4, 0.31, 3), []);
  const { material: daisyCardMat, uniforms: daisyCardUniforms } = useMemo(
    () =>
      createWatercolorCardMaterial({
        map: getDaisyCardTexture(),
        dusk,
        sway: 0.028,
      }),
    [dusk]
  );
  // Grounded watercolor contact shadow decal shared across boulders, workers & flora
  const shadowGeo = useMemo(() => {
    const g = new T.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const lanternHaloGeo = useMemo(() => new T.SphereGeometry(0.11, 8, 8), []);
  const lanternHaloMat = useMemo(
    () =>
      new T.MeshBasicMaterial({
        color: "#ffdc85",
        transparent: true,
        opacity: 0.46,
        depthWrite: false,
      }),
    []
  );
  useEffect(() => {
    return () => {
      lanternHaloGeo.dispose();
      lanternHaloMat.dispose();
    };
  }, [lanternHaloGeo, lanternHaloMat]);
  const shadowMat = useMemo(() => {
    const tex = getContactShadowTexture();
    return new T.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: dusk ? 0.36 : 0.52,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
  }, [dusk]);

  useEffect(() => {
    sharedUniforms.uDusk.value = dusk ? 1 : 0;
    critterUniforms.uDusk.value = dusk ? 1 : 0;
    inkUniforms.uDusk.value = dusk ? 1 : 0;
    daisyCardUniforms.uDusk.value = dusk ? 1 : 0;
  }, [dusk, sharedUniforms, critterUniforms, inkUniforms, daisyCardUniforms]);

  useEffect(() => {
    inkUniforms.uPixel.value.set(
      2.2 / Math.max(1, size.width),
      2.2 / Math.max(1, size.height)
    );
  }, [size.width, size.height, inkUniforms]);

  useEffect(() => {
    return () => {
      sharedMat.dispose();
      critterMat.dispose();
      inkMaterial.dispose();
      daisyCardGeo.dispose();
      daisyCardMat.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
    };
  }, [
    sharedMat,
    critterMat,
    inkMaterial,
    daisyCardGeo,
    daisyCardMat,
    shadowGeo,
    shadowMat,
  ]);

  const meadow = useOptionalTexture("/textures/village/meadow-watercolor.jpg", true);
  const groundMaterial = useRef<T.ShaderMaterial>(null);
  const terrainUniforms = useMemo(
    () => ({
      paper: { value: paper },
      marks: { value: marks },
      meadow: { value: meadow ?? paper },
      meadowStrength: { value: meadow ? 1 : 0 },
      dusk: { value: dusk ? 1 : 0 },
      current: { value: field.waterTexture },
      seconds: { value: 0 },
    }),
    [paper, marks, meadow, dusk, field]
  );

  useFrame(() => {
    const t = simStateRef.current.elapsed;
    if (groundMaterial.current) groundMaterial.current.uniforms.seconds!.value = t;
    daisyCardUniforms.uTime.value = t;
    if (rimOverhangMat) {
      rimOverhangMat.material.uniforms.uTime!.value = t;
    }
  });

  const buildings = useMemo(
    () => Object.values(world.buildings),
    [world.buildings]
  );

  const doorsteps = useMemo(() => buildDoorsteps(buildings, field), [buildings, field]);
  useEffect(() => () => doorsteps.dispose(), [doorsteps]);

  const gateKeys = useMemo(
    () => new Set(features.gates.map((g) => tileKey(g.gx, g.gz))),
    [features.gates]
  );

  const wallEntries = useMemo(() => {
    const out: { key: string; x: number; z: number; y: number; mask: number; postYaw: number }[] = [];
    for (const [key, mask] of Object.entries(features.wallMasks)) {
      if (gateKeys.has(key)) continue;
      const parsed = parseTileKey(key);
      if (!parsed) continue;
      const [x, z] = gridToWorldXZ(parsed.gx, parsed.gz, world.width, world.height);
      out.push({
        key,
        x,
        z,
        y: field.sampleHeight(x, z),
        mask,
        // Turn the square post without rotating the connecting wall spans.
        postYaw: Math.floor(seeded(world.seed + parsed.gx * 7919 + parsed.gz * 2311)() * 4) * Math.PI / 2,
      });
    }
    return out;
  }, [features.wallMasks, gateKeys, field, world.width, world.height, world.seed]);

  const wallBatches = useMemo(() => {
    const posts: T.Matrix4[] = [];
    const segments: T.Matrix4[] = [];
    const gates: T.Matrix4[] = [];
    const root = new T.Matrix4();
    const local = new T.Matrix4();
    const identity = new T.Quaternion();
    const one = new T.Vector3(1, 1, 1);
    for (const w of wallEntries) {
      root.compose(new T.Vector3(w.x, w.y - 0.02, w.z), identity, one);
      local.makeRotationY(w.postYaw);
      posts.push(new T.Matrix4().multiplyMatrices(root, local));
      for (const [bit, angle] of [
        [VILLAGE_CARDINAL_BITS.E, 0],
        [VILLAGE_CARDINAL_BITS.N, Math.PI / 2],
        [VILLAGE_CARDINAL_BITS.W, Math.PI],
        [VILLAGE_CARDINAL_BITS.S, -Math.PI / 2],
      ] as const) {
        if (!(w.mask & bit)) continue;
        local.makeRotationY(angle);
        segments.push(new T.Matrix4().multiplyMatrices(root, local));
      }
    }
    for (const gate of features.gates) {
      const [x, z] = gridToWorldXZ(gate.gx, gate.gz, world.width, world.height);
      const y = field.sampleHeight(x, z);
      const yaw = gate.orientation === "ew" ? 0 : Math.PI / 2;
      local.makeRotationY(yaw);
      root.compose(new T.Vector3(x, y - 0.02, z), identity, one);
      gates.push(new T.Matrix4().multiplyMatrices(root, local));
    }
    return { posts, segments, gates };
  }, [wallEntries, features.gates, field, world.width, world.height]);

  return (
    <>
      <hemisphereLight args={["#fff4e3", "#d7d4ed", dusk ? 0.88 : 2.1]} />
      <directionalLight
        position={[7, 11, 5]}
        intensity={dusk ? 0.45 : 1.45}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-12}
        shadow-camera-right={12}
        shadow-camera-top={12}
        shadow-camera-bottom={-12}
        shadow-bias={-0.0005}
      />

      {/* Watercolor paper sky backdrop */}
      <mesh frustumCulled={false} renderOrder={-100} raycast={ignore}>
        <planeGeometry args={[2, 2]} />
        <shaderMaterial
          uniforms={terrainUniforms}
          depthTest={false}
          depthWrite={false}
          vertexShader={backdropVertex}
          fragmentShader={backdropFragment}
        />
      </mesh>

      {/* Soft drifting watercolor cloud wisps below the floating island */}
      <SkyCloudsBelow3D dusk={dusk} simStateRef={simStateRef} />

      {/* 3D Sculpted Beatrix Potter Watercolor Floating Island Underside (painted Cotswold cliff strata + overhanging grass, ivy & roots) */}
      <mesh
        geometry={underside}
        material={cliffMat ?? sharedMat}
        receiveShadow
        raycast={ignore}
        name="floating-island-underside"
      />
      <mesh geometry={underside} material={inkMaterial} raycast={ignore} />
      {rimOverhangMat ? (
        <mesh
          geometry={rimOverhangGeo}
          material={rimOverhangMat.material}
          receiveShadow
          raycast={ignore}
          name="floating-island-rim-overhang"
        />
      ) : null}

      {/* Detached bobbing mossy limestone clods around the lower rim */}
      <FloatingClods3D
        seed={world.seed}
        sharedMat={sharedMat}
        inkMaterial={inkMaterial}
        shardGeo={cliffShardGeo}
        simStateRef={simStateRef}
      />

      {/* Animated watercolor waterfalls where the brook spills off the island rim */}
      <FloatingWaterfalls3D
        waterfalls={waterfalls}
        dusk={dusk}
        simStateRef={simStateRef}
      />

      {/* 3D Watercolor meadow, winding river & painted paths */}
      <mesh
        geometry={terrain}
        receiveShadow
        raycast={ignore}
        name="painted-meadow"
      >
        <shaderMaterial
          ref={groundMaterial}
          uniforms={terrainUniforms}
          vertexShader={groundVertex}
          fragmentShader={groundFragment}
        />
      </mesh>

      {/* Organic hand-inked island contour */}
      <mesh geometry={ink} raycast={ignore}>
        <shaderMaterial
          uniforms={terrainUniforms}
          vertexShader={meadowInkVertex}
          fragmentShader={meadowInkFragment}
          vertexColors
          side={T.DoubleSide}
          toneMapped={false}
        />
      </mesh>

      {/* 3D Arched Lake District Dry-Stone Bridges (collapse at 0 HP, auto-repair at Dawn) */}
      {features.bridges.map((b) => {
        const [x, z] = gridToWorldXZ(b.gx, b.gz, world.width, world.height);
        const key = tileKey(b.gx, b.gz);
        return (
          <BrookBridge3D
            key={key}
            bridgeKey={key}
            position={[x, b.deckY, z]}
            rotationY={b.orientation === "ew" ? 0 : Math.PI / 2}
            span={span}
            collapsed={kit.collapsedBridge}
            material={sharedMat}
            inkMaterial={inkMaterial}
            dusk={dusk}
            simStateRef={simStateRef}
          />
        );
      })}

      <mesh geometry={doorsteps} material={sharedMat} raycast={ignore} />

      {/* 3D Environmental Details: stepping stones, rustic fences, botanicals & domestic props */}
      <InstancedDetails
        details={details}
        kit={detailKit}
        material={sharedMat}
        inkMaterial={inkMaterial}
        shadowGeo={shadowGeo}
        shadowMat={shadowMat}
        lanternHaloGeo={lanternHaloGeo}
        lanternHaloMat={lanternHaloMat}
        dusk={dusk}
      />

      {/* 3D Storybook Buildings (Cottages, Markets, Windmills & Watchtowers) */}
      {buildings.map((b) => (
        <Building3D
          key={b.id}
          building={b}
          kit={kit}
          cottageHeroGeo={cottageHeroGeo}
          stockGeometry={stockGeometry}
          shadowGeo={shadowGeo}
          shadowMat={shadowMat}
          doorMaterial={sharedMat}
          field={field}
          paper={paper}
          archTextures={archTextures}
          dusk={dusk}
          inkMaterial={inkMaterial}
          simStateRef={simStateRef}
        />
      ))}

      {/* 3D Watercolor Dry-Stone Meadow Walls & Arched Stone Garden Gates */}
      <group name="village-walls">
        <StaticInstances
          geometry={kit.wallPost}
          material={sharedMat}
          matrices={wallBatches.posts}
          castShadow
          receiveShadow
        />
        <StaticInstances
          geometry={kit.wallPost}
          material={inkMaterial}
          matrices={wallBatches.posts}
        />
        <StaticInstances
          geometry={kit.wallSegment}
          material={sharedMat}
          matrices={wallBatches.segments}
          castShadow
          receiveShadow
        />
        <StaticInstances
          geometry={kit.wallSegment}
          material={inkMaterial}
          matrices={wallBatches.segments}
        />
        <StaticInstances
          geometry={kit.wallGate}
          material={sharedMat}
          matrices={wallBatches.gates}
          castShadow
          receiveShadow
        />
        <StaticInstances
          geometry={kit.wallGate}
          material={inkMaterial}
          matrices={wallBatches.gates}
        />
      </group>

      {/* 3D Market Kitchen Gardens */}
      {gardens.map(plot => (
        <KitchenGarden3D key={plot.marketId} plot={plot} kit={kit} critterKit={critterKit} field={field}
          material={critterMat} ink={inkMaterial} batch={critterBatch} dusk={dusk} simStateRef={simStateRef} />
      ))}

      {rockStudyLods.near && rockInstances.length > 0 ? (
        <>
          <InstancedStudy
            lods={rockStudyLods}
            profile="stone"
            dusk={dusk}
            inkMaterial={inkMaterial}
            instances={rockInstances}
          />
          {kit.pebbles.map((geometry, i) => (
            <StaticInstances
              key={`pebbles:${i}`}
              geometry={geometry}
              material={sharedMat}
              matrices={floraExtras.pebbles[i]!}
              receiveShadow
            />
          ))}
        </>
      ) : null}
      <StaticInstances
        geometry={shadowGeo}
        material={shadowMat}
        matrices={floraExtras.shadows}
      />

      {appleCardMat ? (
        <AppleGrove3D
          trees={appleTrees}
          trunkGeo={blossomTrunkGeo}
          cardGeo={appleCardGeo}
          cardMaterial={appleCardMat}
          material={sharedMat}
          inkMaterial={inkMaterial}
          simStateRef={simStateRef}
        />
      ) : null}

      <BatchedReeds3D
        reeds={floraExtras.reeds}
        geometries={kit.reeds}
        material={sharedMat}
        simStateRef={simStateRef}
      />

      <StaticInstances
        geometry={daisyCardGeo}
        material={daisyCardMat}
        matrices={floraExtras.daisies}
      />

      {/* 3D Willows, Spring Blossom Trees, River Boulders, Reeds & Daisies */}
      {flora.map((item, floraIdx) => {
        const y =
          item.kind === "reeds" || item.kind === "boulder"
            ? surfaceY(terrain, item.x, item.z)
            : field.sampleHeight(item.x, item.z);

        if (item.kind === "apple" && appleCardMat) return null;
        if (item.kind === "reeds") return null;
        if (item.kind === "daisies") return null;

        if (item.kind === "willow" || item.kind === "apple") {
          return (
            <group key={item.key} position={[0, y - 0.03, 0]}>
              <Tree3D
                item={item}
                trunk={
                  item.kind === "willow" ? willowTrunkGeo : blossomTrunkGeo
                }
                boughs={item.kind === "willow" ? kit.willowBoughs : undefined}
                trunkLods={
                  item.kind === "willow" ? willowStudyLods : undefined
                }
                crown={
                  item.kind === "willow" ? willowCrownGeo : blossomCrownGeo
                }
                cardCrown={
                  item.kind === "willow" ? willowCardGeo : appleCardGeo
                }
                cardMaterial={
                  item.kind === "willow" ? willowCardMat : appleCardMat
                }
                material={sharedMat}
                inkMaterial={inkMaterial}
                dusk={dusk}
                simStateRef={simStateRef}
              />
            </group>
          );
        }

        if (item.kind === "boulder") {
          // With TRELLIS LODs, the rocks, pebbles and contact shadows are all
          // drawn by instanced batches above.
          if (rockStudyActive) return null;
          const bGeo = boulderVariants[floraIdx % boulderVariants.length]!;
          return (
            <group
              key={item.key}
              position={[item.x, y - 0.02, item.z]}
              rotation={[0, item.rotY, 0]}
              scale={item.scale}
            >
              <mesh
                position={[0, 0.032, 0.04]}
                scale={[0.78, 1, 0.68]}
                geometry={shadowGeo}
                material={shadowMat}
                raycast={ignore}
              />
              <mesh
                geometry={bGeo}
                material={sharedMat}
                castShadow
                receiveShadow
                raycast={ignore}
              />
              <mesh
                geometry={bGeo}
                material={inkMaterial}
                raycast={ignore}
              />
            </group>
          );
        }

        return null;
      })}

      {/* Instanced painted watercolor grass & wildflower tufts hugging the brook banks & meadow */}
      <BankGrassTufts3D
        world={world}
        field={field}
        dusk={dusk}
        simStateRef={simStateRef}
      />

      {/* Flowing watercolor current streamlines & fallen willow leaves along the winding brook */}
      <BrookCurrent3D world={world} dusk={dusk} simStateRef={simStateRef} />

      {/* Drifting spring blossom petals (or warm dusk fireflies) */}
      <DriftingPetals3D dusk={dusk} simStateRef={simStateRef} />

      {/* Delicate translucent watercolor wind-gust ribbons sweeping across the meadow */}
      <WindGustRibbons3D dusk={dusk} simStateRef={simStateRef} />

      {/* Ambient 3D watercolor meadow butterflies */}
      <MeadowWildlife3D
        world={world}
        field={field}
        dusk={dusk}
        simStateRef={simStateRef}
      />

      {/* Shared batched draw buffers for every procedural critter */}
      <primitive object={critterBatch.group} />

      {/* Stationed 3D Woodland Critters (Hedgehog Vendors, Otter Fishers & Watchtower Badgers) */}
      {workers.map((worker) => (
        <StationedCritter3D
          key={worker.key}
          worker={worker}
          worldSeed={world.seed}
          critterKit={critterKit}
          heroGlb={
            worker.role === "watchtower"
              ? badgerHeroGlb
              : worker.role === "fisher"
                ? otterHeroGlb
                : hedgehogHeroGlb
          }
          material={critterMat}
          inkMaterial={inkMaterial}
          batch={critterBatch}
          field={field}
          dusk={dusk}
          simStateRef={simStateRef}
        />
      ))}

      {/* Articulated 3D Walking Woodland Critters (Rabbits, Badgers, Hedgehogs & Otters) */}
      {agents.map((a) => {
        const role: CritterRole =
          a.species === "badger" || a.cargo === "ammo"
            ? "warden"
            : a.species === "hedgehog" && !a.visit && a.traitSeed % 2 === 0
              ? "carter"
              : a.visit
                ? "courier"
                : "miller";
        return (
          <CritterWalker3D
            key={a.id}
            agentId={a.id}
            world={world}
            species={a.species}
            role={role}
            traitSeed={a.traitSeed}
            personality={a.personality}
            critterKit={critterKit}
            heroGlb={
              a.species === "rabbit"
                ? rabbitHeroGlb
                : a.species === "badger"
                  ? badgerHeroGlb
                  : a.species === "hedgehog"
                    ? hedgehogHeroGlb
                    : otterHeroGlb
            }
            material={critterMat}
            inkMaterial={inkMaterial}
            batch={critterBatch}
            field={field}
            features={features}
            dusk={dusk}
            simStateRef={simStateRef}
          />
        );
      })}
    </>
  );
});

export function PaintedVillage({
  agents,
  ...props
}: Props & { agents: VillageSimState["agents"] }) {
  const paper = useLoader(T.TextureLoader, WASH_PATH);
  useEffect(() => {
    paper.wrapS = paper.wrapT = T.MirroredRepeatWrapping;
    paper.anisotropy = 4;
  }, [paper]);

  return <Landscape3D {...props} paper={paper} agents={agents} />;
}
