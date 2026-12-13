import { beacon } from "./towerKit";
import {bridgeHeight, spanScale, fishingSpots, fisherScale, surfaceY, type FishingSpot} from "./waterfront";
import { millHub } from "./millKit";
import { cottageWear } from "./cottageWear";
import { KitchenGarden3D } from "./KitchenGarden3D";
import {
  memo,
  useEffect,
  useMemo,
  useRef,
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
import { buildingPose, buildDoorsteps, wallExposure } from "./doorsteps";
import { Paint, seeded } from "./crossing/paint";
import {
  collectRimWaterfalls,
  floatingIslandUnderside,
  groundFragment,
  groundVertex,
  meadowInk,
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
import {
  createInkHullMaterial,
  createWatercolorMaterial,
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
  useVillageGeometry,
  useVillageRockGeometry,
} from "./VillageModelKit";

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
 vec3 dayTop=vec3(.845,.872,.968);
 vec3 dayMid=vec3(.952,.942,.955);
 vec3 dayBot=vec3(.868,.876,.958);
 vec3 daySky=mix(dayBot,dayMid,smoothstep(0.,.52,coord.y));
 daySky=mix(daySky,dayTop,smoothstep(.52,1.,coord.y));
 vec3 duskTop=vec3(.28,.31,.50);
 vec3 duskBot=vec3(.46,.47,.67);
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
  // vUv.y = 1 at top lip, 0 at bottom mist fade
  float fall = vUv.y;
  float edge = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
  float topLip = smoothstep(1.0, 0.92, fall);
  float botFade = smoothstep(0.0, 0.42, fall);

  float flowA = vnoise(vec2(vUv.x * 7.5, fall * 4.5 + seconds * 2.15));
  float flowB = vnoise(vec2(vUv.x * 15.0 + 3.1, fall * 8.5 + seconds * 3.1));
  float foam = smoothstep(0.54, 0.84, flowA * 0.58 + flowB * 0.42);
  float lipFoam = smoothstep(0.82, 0.97, fall) * (0.55 + 0.45 * flowB);

  vec3 deepCol = vec3(0.53, 0.62, 0.74);
  vec3 lightCol = vec3(0.75, 0.82, 0.89);
  vec3 foamCol = vec3(0.97, 0.96, 0.94);

  vec3 col = mix(deepCol, lightCol, 0.35 + 0.65 * flowA);
  col = mix(col, foamCol, clamp(foam * 0.55 + lipFoam * 0.65, 0.0, 1.0));
  col *= mix(vec3(1.0), vec3(0.58, 0.62, 0.82), dusk);

  float alpha = edge * botFade * (0.72 + 0.22 * foam) * mix(0.88, 1.0, topLip);
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(col, alpha);
}`;

/** Builds a curved waterfall ribbon that arches over the island rim and drops into the sky */
function createWaterfallRibbonGeo(width: number, drop: number): T.BufferGeometry {
  const segX = 10;
  const segY = 20;
  const geo = new T.PlaneGeometry(width, drop, segX, segY);
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // t = 0 at top lip, 1 at bottom fade
    const t = 0.5 - y / drop;
    // Gentle parabolic arch outward (+Z) before falling straight down
    const archOut = Math.sin(Math.min(1, t * 2.4) * (Math.PI * 0.5)) * 0.52;
    const flutter = Math.sin(x * 3.2 + t * 5.0) * 0.04 * t;
    const widen = 1 + t * 0.24;
    pos.setXYZ(i, x * widen, -t * drop, archOut + flutter);
  }
  geo.computeVertexNormals();
  return geo;
}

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
  const ribbonGeo = useMemo(() => createWaterfallRibbonGeo(1.38, 4.35), []);
  const uniforms = useMemo(
    () => ({
      seconds: { value: 0 },
      dusk: { value: dusk ? 1 : 0 },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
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

  useEffect(() => {
    uniforms.dusk.value = dusk ? 1 : 0;
  }, [dusk, uniforms]);

  useEffect(() => {
    return () => {
      ribbonGeo.dispose();
      mistMat.dispose();
    };
  }, [ribbonGeo, mistMat]);

  const mistRefs = useRef<(T.Sprite | null)[]>([]);
  const mistCount = 6;

  useFrame(() => {
    const t = simStateRef.current.elapsed;
    uniforms.seconds.value = t;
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
          wf.x + wf.outX * (0.56 + life * 0.42) + perpX * spread,
          wf.y - 2.35 - life * 1.45 + Math.sin(t * 1.2 + k) * 0.14,
          wf.z + wf.outZ * (0.56 + life * 0.42) + perpZ * spread
        );
        const s = 0.85 + life * 1.85;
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
              geometry={ribbonGeo}
              position={[wf.x, wf.y + 0.02, wf.z]}
              rotation-y={yaw}
              raycast={ignore}
              renderOrder={2}
            >
              <shaderMaterial
                uniforms={uniforms}
                vertexShader={waterfallVertex}
                fragmentShader={waterfallFragment}
                transparent
                depthWrite={false}
                side={T.DoubleSide}
              />
            </mesh>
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

  const groupRefs = useRef<(T.Group | null)[]>([]);

  useFrame(() => {
    const t = simStateRef.current.elapsed;
    for (let i = 0; i < clods.length; i++) {
      const g = groupRefs.current[i];
      const c = clods[i]!;
      if (!g) continue;
      g.position.y = c.y + Math.sin(t * c.speed + c.phase) * 0.14;
      g.rotation.y = c.phase + Math.sin(t * 0.25 + c.phase) * 0.08;
    }
  });

  return (
    <group>
      {clods.map((c, i) => (
        <group
          key={c.key}
          ref={(el) => {
            groupRefs.current[i] = el;
          }}
          position={[c.x, c.y, c.z]}
          scale={c.scale}
        >
          <mesh geometry={shardGeo} material={sharedMat} raycast={ignore} />
          <mesh geometry={shardGeo} material={inkMaterial} raycast={ignore} />
        </group>
      ))}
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
            rotY: random() * Math.PI * 2,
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
          scale: 0.9 + random() * 0.55,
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
  const puffs = useRef<(T.Mesh | null)[]>([]);
  const geo = useMemo(() => new T.IcosahedronGeometry(0.145, 2), []);
  const mats = useMemo(
    () =>
      Array.from(
        { length: count },
        () =>
          new T.MeshBasicMaterial({
            color: "#f6f5fa",
            transparent: true,
            opacity: 0.72,
            depthWrite: false,
          })
      ),
    []
  );

  useEffect(() => {
    return () => {
      geo.dispose();
      mats.forEach((m) => m.dispose());
    };
  }, [geo, mats]);

  useFrame(() => {
    const t = simStateRef.current.elapsed;
    for (let i = 0; i < count; i++) {
      const mesh = puffs.current[i];
      if (!mesh) continue;
      const life = ((t * 0.22 + i / count + seedOffset) % 1 + 1) % 1;
      const curl = Math.sin(t * 1.1 + i * 1.4 + seedOffset * 6) * 0.11 * life;
      const windDrift = life * life * 0.62 + curl;
      mesh.position.set(
        position[0] + windDrift,
        position[1] + life * 1.38,
        position[2] - life * 0.26 + Math.cos(t * 0.8 + i) * 0.06 * life
      );
      const s = 0.55 + life * 1.45;
      mesh.scale.set(s * 1.18, s * 0.88, s);
      const fadeIn = Math.min(1, life * 5.0);
      const fadeOut = Math.pow(1 - life, 1.25);
      mats[i]!.opacity = fadeIn * fadeOut * 0.72;
    }
  });

  return (
    <group>
      {mats.map((mat, i) => (
        <mesh
          key={i}
          ref={(el) => {
            puffs.current[i] = el;
          }}
          geometry={geo}
          material={mat}
          raycast={ignore}
        />
      ))}
    </group>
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
  field,
  paper,
  dusk,
  inkMaterial,
  simStateRef,
}: {
  building: VillageBuilding;
  kit: Storybook3DKit;
  cottageHeroGeo: T.BufferGeometry;
  stockGeometry: T.BufferGeometry;
  shadowGeo: T.BufferGeometry;
  shadowMat: T.Material;
  field: VillageField;
  paper: T.Texture;
  dusk: boolean;
  inkMaterial: T.ShaderMaterial;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const sailsRef = useRef<T.Mesh>(null);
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
    [paper, building.id, building.color, dusk, variant]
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
  });

  const exposure = useMemo(
    () => building.kind === "cottage" ? wallExposure(building, field) : undefined,
    [building, field]
  );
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
      ? [...townHallSmokeOrigin]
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
        {activeHeroCottage ? (
          <>
            <primitive object={activeHeroCottage} />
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
  simStateRef,
}: {
  bridgeKey: string;
  position: [number, number, number];
  rotationY: number;
  span: T.BufferGeometry;
  collapsed: T.BufferGeometry;
  material: T.ShaderMaterial;
  inkMaterial: T.ShaderMaterial;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const intactRef = useRef<T.Group>(null);
  const brokenRef = useRef<T.Group>(null);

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
        <mesh
          geometry={span}
          material={material}
          castShadow
          receiveShadow
          raycast={ignore}
        />
        <mesh geometry={span} material={inkMaterial} raycast={ignore} />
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
  crown,
  material,
  inkMaterial,
  simStateRef,
}: {
  item: FloraItem;
  trunk: T.BufferGeometry;
  crown: T.BufferGeometry;
  material: T.ShaderMaterial;
  inkMaterial: T.ShaderMaterial;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const crownRef = useRef<T.Group>(null);
  const phase = item.x * 0.38 + item.z * 0.27;
  const swayAmp = item.kind === "willow" ? 0.048 : 0.032;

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
  });

  return (
    <group
      position={[item.x, 0, item.z]}
      rotation={[0, item.rotY, 0]}
      scale={item.scale}
    >
      <mesh
        geometry={trunk}
        material={material}
        castShadow
        receiveShadow
        raycast={ignore}
      />
      <mesh geometry={trunk} material={inkMaterial} raycast={ignore} />
      <group ref={crownRef}>
        <mesh
          geometry={crown}
          material={material}
          castShadow
          receiveShadow
          raycast={ignore}
        />
      </group>
    </group>
  );
});

/** Riverbank reeds that sway softly when wind gusts sweep across the brook */
const SwayingReed3D = memo(function SwayingReed3D({
  item,
  y,
  geometry,
  material,
  simStateRef,
}: {
  item: FloraItem;
  y: number;
  geometry: T.BufferGeometry;
  material: T.Material;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const ref = useRef<T.Mesh>(null);
  const phase = item.x * 0.71 + item.z * 0.53;

  useFrame(() => {
    const m = ref.current;
    if (!m) return;
    const t = simStateRef.current.elapsed;
    const gust = sampleWindGust(item.x, item.z, t);
    const bend = Math.sin(t * 1.9 + phase) * 0.045 + gust * 0.14;
    m.rotation.set(bend * 0.45, item.rotY, -bend);
  });

  return (
    <mesh
      ref={ref}
      position={[item.x, y, item.z]}
      rotation={[0, item.rotY, 0]}
      scale={item.scale}
      geometry={geometry}
      material={material}
      receiveShadow
      raycast={ignore}
    />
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
  material,
  inkMaterial,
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
  material: T.ShaderMaterial;
  inkMaterial: T.ShaderMaterial;
  field: VillageField;
  features: DerivedVillageFeatures;
  dusk: boolean;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const prevPosRef = useRef<{ x: number; z: number } | null>(null);
  const distanceRef = useRef(0);

  const actorModel = useMemo(
    () =>
      createCritter3D({
        kit: critterKit,
        species,
        role,
        traitSeed,
        personality,
        material,
        inkMaterial,
      }),
    [critterKit, species, role, traitSeed, personality, material, inkMaterial]
  );

  useEffect(() => () => actorModel.dispose(), [actorModel]);

  useFrame(() => {
    const sim = simStateRef.current;
    const actor = sim.agents.find((a) => a.id === agentId);
    actorModel.root.visible = Boolean(actor);
    if (!actor) return;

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
      if (Math.abs(across) < 0.48 && Math.abs(along) < 1.35) {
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

    for (let n = 0; n < 540; n++) {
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
      if (!nearBank && scatter() > 0.24) continue;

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
  material,
  inkMaterial,
  shadowGeo,
  shadowMat,
  field,
  dusk,
  simStateRef,
}: {
  worker: StationedWorker;
  worldSeed: number;
  critterKit: CritterGeometryKit;
  material: T.ShaderMaterial;
  inkMaterial: T.ShaderMaterial;
  shadowGeo: T.BufferGeometry;
  shadowMat: T.Material;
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
      createCritter3D({
        kit: critterKit,
        species,
        role: worker.role,
        traitSeed,
        personality,
        material,
        inkMaterial,
        waterDrop: drop,
      }),
    [critterKit, species, worker.role, traitSeed, personality, material, inkMaterial, drop]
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
      if (hp <= 0) return;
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

  return (
    <group>
      {worker.role !== "watchtower" ? (
        <mesh
          position={[worker.x, y + 0.014, worker.z]}
          scale={worker.role === "fisher" ? [0.58, 1, 0.52] : [0.42, 1, 0.42]}
          geometry={shadowGeo}
          material={shadowMat}
          raycast={ignore}
        />
      ) : null}
      <primitive object={model.root} scale={actorScale} />
    </group>
  );
});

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
  const waterfalls = useMemo(() => collectRimWaterfalls(world, field), [world, field]);
  const marks = useMemo(() => meadowMarks(world), [world]);
  const ink = useMemo(() => meadowInk(world, field), [world, field]);
  const span = useMemo(() => buildRiverBridge(), []);
  const critterKit = useMemo(() => buildCritterGeometryKit(), []);

  useEffect(() => () => terrain.dispose(), [terrain]);
  useEffect(() => () => underside.dispose(), [underside]);
  useEffect(() => () => marks.dispose(), [marks]);
  useEffect(() => () => ink.dispose(), [ink]);
  useEffect(() => () => span.dispose(), [span]);
  useEffect(() => () => critterKit.dispose(), [critterKit]);

  const { material: sharedMat, uniforms: sharedUniforms } = useMemo(
    () =>
      createWatercolorMaterial({
        paper,
        dusk,
        edgeInk: 0.62,
        creaseInk: 0.72,
        hatchStrength: 0.26,
      }),
    [paper, dusk]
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

  // Hand-painted watercolor + sepia-ink botanical cards for daisies
  const daisyCardGeo = useMemo(() => createCrossedCardGeometry(0.56, 0.46, 3), []);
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

  const terrainUniforms = useMemo(
    () => ({
      paper: { value: paper },
      marks: { value: marks },
      dusk: { value: dusk ? 1 : 0 },
      current: { value: field.waterTexture },
      seconds: { value: 0 },
    }),
    [paper, marks, dusk, field]
  );

  useFrame(() => {
    const t = simStateRef.current.elapsed;
    terrainUniforms.seconds.value = t;
    daisyCardUniforms.uTime.value = t;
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

      {/* 3D Sculpted Beatrix Potter Watercolor Floating Island Underside (turf lip, ochre loam, limestone crags & dangling roots) */}
      <mesh
        geometry={underside}
        material={sharedMat}
        receiveShadow
        raycast={ignore}
        name="floating-island-underside"
      />
      <mesh geometry={underside} material={inkMaterial} raycast={ignore} />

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
          uniforms={terrainUniforms}
          vertexShader={groundVertex}
          fragmentShader={groundFragment}
        />
      </mesh>

      {/* Organic hand-inked island contour */}
      <mesh geometry={ink} raycast={ignore}>
        <meshBasicMaterial
          vertexColors
          side={T.DoubleSide}
          toneMapped={false}
          color={dusk ? "#8c92bc" : "white"}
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
            simStateRef={simStateRef}
          />
        );
      })}

      <mesh geometry={doorsteps} material={sharedMat} raycast={ignore} />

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
          field={field}
          paper={paper}
          dusk={dusk}
          inkMaterial={inkMaterial}
          simStateRef={simStateRef}
        />
      ))}

      {/* 3D Watercolor Dry-Stone Meadow Walls */}
      {wallEntries.map((w) => (
        <group key={`wall:${w.key}`} position={[w.x, w.y - 0.02, w.z]}>
          <mesh
            rotation-y={w.postYaw}
            geometry={kit.wallPost}
            material={sharedMat}
            castShadow
            receiveShadow
            raycast={ignore}
          />
          <mesh rotation-y={w.postYaw} geometry={kit.wallPost} material={inkMaterial} raycast={ignore} />
          {w.mask & VILLAGE_CARDINAL_BITS.E ? (
            <group rotation-y={0}>
              <mesh
                geometry={kit.wallSegment}
                material={sharedMat}
                castShadow
                receiveShadow
                raycast={ignore}
              />
              <mesh geometry={kit.wallSegment} material={inkMaterial} raycast={ignore} />
            </group>
          ) : null}
          {w.mask & VILLAGE_CARDINAL_BITS.N ? (
            <group rotation-y={Math.PI / 2}>
              <mesh
                geometry={kit.wallSegment}
                material={sharedMat}
                castShadow
                receiveShadow
                raycast={ignore}
              />
              <mesh geometry={kit.wallSegment} material={inkMaterial} raycast={ignore} />
            </group>
          ) : null}
          {w.mask & VILLAGE_CARDINAL_BITS.W ? (
            <group rotation-y={Math.PI}>
              <mesh
                geometry={kit.wallSegment}
                material={sharedMat}
                castShadow
                receiveShadow
                raycast={ignore}
              />
              <mesh geometry={kit.wallSegment} material={inkMaterial} raycast={ignore} />
            </group>
          ) : null}
          {w.mask & VILLAGE_CARDINAL_BITS.S ? (
            <group rotation-y={-Math.PI / 2}>
              <mesh
                geometry={kit.wallSegment}
                material={sharedMat}
                castShadow
                receiveShadow
                raycast={ignore}
              />
              <mesh geometry={kit.wallSegment} material={inkMaterial} raycast={ignore} />
            </group>
          ) : null}
        </group>
      ))}

      {/* 3D Watercolor Arched Stone Garden Gates */}
      {features.gates.map((gate) => {
        const [x, z] = gridToWorldXZ(gate.gx, gate.gz, world.width, world.height);
        const y = field.sampleHeight(x, z);
        return (
          <group
            key={`gate:${tileKey(gate.gx, gate.gz)}`}
            position={[x, y - 0.02, z]}
            rotation-y={gate.orientation === "ew" ? 0 : Math.PI / 2}
          >
            <mesh
              geometry={kit.wallGate}
              material={sharedMat}
              castShadow
              receiveShadow
              raycast={ignore}
            />
            <mesh geometry={kit.wallGate} material={inkMaterial} raycast={ignore} />
          </group>
        );
      })}

      {/* 3D Market Kitchen Gardens */}
      {gardens.map(plot => (
        <KitchenGarden3D key={plot.marketId} plot={plot} kit={kit} critterKit={critterKit} field={field}
          material={critterMat} ink={inkMaterial} dusk={dusk} simStateRef={simStateRef} />
      ))}

      {/* 3D Willows, Spring Blossom Trees, River Boulders, Reeds & Daisies */}
      {flora.map((item, floraIdx) => {
        const y =
          item.kind === "reeds" || item.kind === "boulder"
            ? surfaceY(terrain, item.x, item.z)
            : field.sampleHeight(item.x, item.z);

        if (item.kind === "willow" || item.kind === "apple") {
          return (
            <group key={item.key} position={[0, y - 0.03, 0]}>
              <Tree3D
                item={item}
                trunk={
                  item.kind === "willow" ? willowTrunkGeo : blossomTrunkGeo
                }
                crown={
                  item.kind === "willow" ? willowCrownGeo : blossomCrownGeo
                }
                material={sharedMat}
                inkMaterial={inkMaterial}
                simStateRef={simStateRef}
              />
            </group>
          );
        }

        if (item.kind === "reeds") {
          return (
            <group key={item.key}>
              <mesh
                position={[item.x, y + 0.01, item.z]}
                scale={[0.46 * item.scale, 1, 0.46 * item.scale]}
                geometry={shadowGeo}
                material={shadowMat}
                raycast={ignore}
              />
              <SwayingReed3D
                item={item}
                y={y}
                geometry={kit.reeds[Math.floor(item.rotY * 3 / (2 * Math.PI))]!}
                material={sharedMat}
                simStateRef={simStateRef}
              />
            </group>
          );
        }

        if (item.kind === "boulder") {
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

        return (
          <group
            key={item.key}
            position={[item.x, y - 0.02, item.z]}
            rotation={[0, item.rotY, 0]}
            scale={item.scale}
          >
            <mesh
              position={[0, 0.03, 0]}
              scale={[0.46, 1, 0.46]}
              geometry={shadowGeo}
              material={shadowMat}
              raycast={ignore}
            />
            <mesh
              geometry={daisyCardGeo}
              material={daisyCardMat}
              raycast={ignore}
            />
          </group>
        );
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

      {/* Ambient 3D watercolor meadow wildlife (rabbits, brook ducks, butterflies, songbirds) */}
      <MeadowWildlife3D
        spots={spots}
        terrain={terrain}
        world={world}
        field={field}
        dusk={dusk}
        sharedMat={critterMat}
        inkMaterial={inkMaterial}
        simStateRef={simStateRef}
      />

      {/* Stationed 3D Woodland Critters (Hedgehog Vendors, Otter Fishers & Watchtower Badgers) */}
      {workers.map((worker) => (
        <StationedCritter3D
          key={worker.key}
          worker={worker}
          worldSeed={world.seed}
          critterKit={critterKit}
          material={critterMat}
          inkMaterial={inkMaterial}
          shadowGeo={shadowGeo}
          shadowMat={shadowMat}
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
            material={critterMat}
            inkMaterial={inkMaterial}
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
