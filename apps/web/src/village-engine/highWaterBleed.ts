/**
 * High Water Watercolor Pigment Bleed for the clean village engine.
 *
 * Plain Three.js, zero React. `evaluateHighWater` from `@blocks/core` reads the
 * island as a damp field: exposed low banks take pooled feathered slate-blue /
 * umber washes with a darker wet pigment rim, unguarded bridge decks take a
 * subtle damp sheen, and rises, walls, stone traces and sheltered doorsteps
 * stay crisp and dry.
 *
 * One shared plane geometry and fixed wash/sheen material pools are allocated
 * once. `rebuild` only updates transforms, uniforms and metadata; `update`
 * mutates uniforms and scales with zero allocations; `dispose` is idempotent.
 */

import * as THREE from "three";

import {
  HIGH_WATER_DEFAULT_TIDE,
  evaluateHighWater,
  gridToWorldXZ,
  tileKey,
  type HighWaterReading,
  type VillageBuilding as CoreVillageBuilding,
  type VillageBuildingKind as CoreBuildingKind,
  type VillageTerrain,
  type VillageTile as CoreVillageTile,
  type VillageWorld as CoreVillageWorld,
} from "@blocks/core";

import {
  resolveWorld,
  type BuildingKind as EngineBuildingKind,
} from "./resolve";
import type {
  VillageWorld as EngineVillageWorld,
  VillageWorldState,
  TerrainKind,
} from "./world";

export const HIGH_WATER_BLEED_MIN = 0.12;
export const HIGH_WATER_BLEED_POOL = 48;
export const HIGH_WATER_CROSSING_POOL = 16;

// Deep cool slate-blue / wet umber pools. These match the shader's
// vec3(0.24, 0.34, 0.42) core and vec3(0.18, 0.26, 0.34) wet-edge rim in sRGB.
export const HIGH_WATER_BLEED_COLOR = "#3d576b";
export const HIGH_WATER_BLEED_UMBER_COLOR = "#3f5560";
export const HIGH_WATER_BLEED_RIM_COLOR = "#2e4257";
export const HIGH_WATER_CROSSING_COLOR = "#4a5d68";
export const HIGH_WATER_CROSSING_RIM_COLOR = "#33485a";

const WASH_LIFT = 0.012;
const CROSSING_LIFT = 0.018;
const BREATHE_SPEED = 0.42;
const BREATHE_AMOUNT = 0.018;

/** A world-space ground height, or a sampler for sculpted terrain. */
export type HighWaterSurfaceY =
  | number
  | ((gx: number, gz: number) => number);

/** The clean-engine world shapes this layer can read. */
export type HighWaterWorldSource =
  | CoreVillageWorld
  | VillageWorldState
  | EngineVillageWorld;

export interface HighWaterBleedWash {
  key: string;
  gx: number;
  gz: number;
  x: number;
  z: number;
  wetBleed: number;
  opacity: number;
  scale: number;
  feather: number;
  seed: number;
  colorHex: string;
  rimColorHex: string;
  crossing: boolean;
  lowBank: boolean;
  buildingId?: string;
}

export interface HighWaterBleedLayer {
  readonly group: THREE.Group;
  rebuild(
    world: HighWaterWorldSource,
    surfaceY: HighWaterSurfaceY,
    tideLevel?: number
  ): void;
  update(dt: number, elapsed: number): void;
  /** Scales wash/sheen opacity for seasonal wetness (1 = authored look). */
  setWetness(multiplier: number): void;
  dispose(): void;
}

const round3 = (value: number): number => Math.round(value * 1000) / 1000;
const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));
const fract = (value: number): number => value - Math.floor(value);

const washSeed = (
  gx: number,
  gz: number,
  index: number,
  tideLevel: number
): number =>
  round3(
    fract(gx * 0.371 + gz * 0.613 + index * 0.239 + tideLevel * 0.17) * 7
  );

/** Exposed damp land becomes bounded feathered watercolor washes. */
export function highWaterBleedWashes(
  reading: HighWaterReading,
  width: number,
  height: number
): HighWaterBleedWash[] {
  const sheltered = new Set(
    reading.shelteredDoorsteps.map((entry) => entry.key)
  );
  const tiles = Object.values(reading.tiles).filter(
    (tile) =>
      !tile.crossing &&
      tile.wetBleed > HIGH_WATER_BLEED_MIN &&
      !tile.rise &&
      !tile.wall &&
      !tile.stoneTrace &&
      !tile.hallLee &&
      !sheltered.has(tile.key)
  );
  tiles.sort(
    (a, b) => b.wetBleed - a.wetBleed || a.gz - b.gz || a.gx - b.gx
  );
  return tiles.slice(0, HIGH_WATER_BLEED_POOL).map((tile, index) => {
    const strength = clamp(tile.wetBleed, 0, 1);
    const [x, z] = gridToWorldXZ(tile.gx, tile.gz, width, height);
    const lowBank = tile.lowBank;
    return {
      key: tile.key,
      gx: tile.gx,
      gz: tile.gz,
      x: round3(x),
      z: round3(z),
      wetBleed: round3(strength),
      opacity: round3(clamp(0.22 + strength * 0.14, 0.22, 0.36)),
      scale: round3(1.22 + strength * 0.8),
      feather: 0.72,
      seed: washSeed(tile.gx, tile.gz, index, reading.tideLevel),
      colorHex: lowBank
        ? HIGH_WATER_BLEED_COLOR
        : HIGH_WATER_BLEED_UMBER_COLOR,
      rimColorHex: HIGH_WATER_BLEED_RIM_COLOR,
      crossing: false,
      lowBank,
      ...(tile.buildingId ? { buildingId: tile.buildingId } : {}),
    };
  });
}

/** Flooded bridge decks take a subtle damp sheen, not a ground wash. */
export function highWaterCrossingSheens(
  reading: HighWaterReading,
  width: number,
  height: number
): HighWaterBleedWash[] {
  return reading.floodedCrossings
    .slice(0, HIGH_WATER_CROSSING_POOL)
    .map((crossing, index) => {
      const strength = clamp(crossing.wetBleed, 0, 1);
      const [x, z] = gridToWorldXZ(crossing.gx, crossing.gz, width, height);
      return {
        key: crossing.key,
        gx: crossing.gx,
        gz: crossing.gz,
        x: round3(x),
        z: round3(z),
        wetBleed: round3(strength),
        opacity: round3(clamp(0.08 + strength * 0.2, 0, 0.3)),
        scale: round3(1.05 + strength * 0.25),
        feather: 0.85,
        seed: washSeed(crossing.gx, crossing.gz, index, reading.tideLevel),
        colorHex: HIGH_WATER_CROSSING_COLOR,
        rimColorHex: HIGH_WATER_CROSSING_RIM_COLOR,
        crossing: true,
        lowBank: false,
      };
    });
}

const ENGINE_BUILDING_KIND: Record<
  EngineBuildingKind,
  CoreBuildingKind | null
> = {
  cottage: "cottage",
  bakery: "cottage",
  inn: "tower",
  lighthouse: "tower",
  chapel: "town_center",
  tower: "tower",
  windmill: "mill",
  market: "market",
  bridge: null,
  dock: null,
};

const ENGINE_TERRAIN: Record<TerrainKind, VillageTerrain> = {
  water: "water",
  bank: "meadow",
  meadow: "meadow",
  hill: "hill",
};

function readEngineState(
  source: VillageWorldState | EngineVillageWorld
): VillageWorldState {
  if ("getState" in source && typeof source.getState === "function") {
    return source.getState();
  }
  return source as VillageWorldState;
}

function isCoreWorld(source: HighWaterWorldSource): source is CoreVillageWorld {
  return (
    "tiles" in source &&
    typeof source.tiles === "object" &&
    source.tiles !== null &&
    "buildings" in source &&
    typeof source.buildings === "object" &&
    source.buildings !== null
  );
}

/**
 * Adapts the clean engine's terrain / stack state to the core VillageWorld
 * shape read by `evaluateHighWater`: brook cells with a stack become bridge
 * crossings, hills become Rises, and resolved buildings keep their stone work.
 */
function toCoreWorld(source: VillageWorldState | EngineVillageWorld): CoreVillageWorld {
  const state = readEngineState(source);
  const size = state.size;
  const tiles: Record<string, CoreVillageTile> = {};
  const buildings: Record<string, CoreVillageBuilding> = {};
  const plan = resolveWorld(state);
  const buildingByCell = new Map<
    string,
    { id: string; kind: EngineBuildingKind }
  >();
  for (const building of plan.buildings) {
    buildingByCell.set(tileKey(building.x, building.z), {
      id: building.id,
      kind: building.kind,
    });
  }

  for (let gz = 0; gz < size; gz += 1) {
    const row = state.terrain[gz];
    for (let gx = 0; gx < size; gx += 1) {
      const cell = row?.[gx];
      if (!cell) continue;
      const key = tileKey(gx, gz);
      const height = state.heights.get(key) ?? 0;
      const isWater = cell.kind === "water";
      const isBridge = isWater && height >= 1;
      tiles[key] = {
        terrain: ENGINE_TERRAIN[cell.kind],
        elevation: isWater ? 0 : cell.kind === "hill" ? 2 : 1,
        hasPath: isBridge,
        hasWall: false,
        foliage: state.trees?.has(key) ? "trees" : "none",
      };
      if (isWater) continue;
      const resolved = buildingByCell.get(key);
      if (!resolved) continue;
      const kind = ENGINE_BUILDING_KIND[resolved.kind];
      if (!kind) continue;
      buildings[resolved.id] = {
        id: resolved.id,
        gx,
        gz,
        kind,
        color: "terracotta",
        floors: 1,
        roofStyle: "gable",
        rotation: 0,
      };
    }
  }

  return {
    version: 1,
    width: size,
    height: size,
    seed: state.seed,
    timeOfDay: "day",
    mode: "flow",
    tiles,
    buildings,
  };
}

function toCoreSource(world: HighWaterWorldSource): CoreVillageWorld {
  return isCoreWorld(world) ? world : toCoreWorld(world);
}

const WASH_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec2 vWorldXZ;
  void main() {
    vUv = uv;
    vec4 washWorld = modelMatrix * vec4(position, 1.0);
    vWorldXZ = washWorld.xz;
    gl_Position = projectionMatrix * viewMatrix * washWorld;
  }
`;

const WASH_FRAGMENT_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec2 vWorldXZ;
  uniform vec3 uColor;
  uniform vec3 uRimColor;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uFeather;
  uniform float uSeed;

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
      u.y);
  }
  float fbm(vec2 p){
    float s=0.;
    float a=.5;
    mat2 rot=mat2(.8,-.6,.6,.8);
    for(int i=0;i<4;i++){
      s+=a*vnoise(p);
      p=rot*p*2.03+vec2(5.3,3.1);
      a*=.5;
    }
    return s;
  }

  void main(){
    // Circular-masked organic tide mark well inside the quad. The quad is a
    // flat 1x1 plane laid over sloped banks, so alpha must never reach the
    // border: mask everything to zero far before any quad edge to avoid
    // square seams poking out of slopes.
    vec2 uv=vUv;
    float radialMask=1.-smoothstep(.22,.44,
      length(uv-.5)+fbm(vWorldXZ*1.15+vec2(uSeed*5.3,-uSeed*2.7))*0.12);

    // Shared world-space FBM field: overlapping cells sample the same organic
    // drift, so the washes blend seamlessly along the brook. The seed only
    // phases the slow breathing drift.
    vec2 p=vWorldXZ;
    float driftPhase=uTime*.03+uSeed*.37;
    float n1=fbm(p*.58+vec2(1.7,-2.3)+vec2(0.,-driftPhase));
    float n2=fbm(p*1.55-vec2(4.2,1.9)+vec2(driftPhase*.6,0.));
    float n3=fbm(p*3.10+vec2(6.4,3.8));

    float dist=length(uv-.5)+(n1-.5)*.10+(n2-.5)*.05;
    float body=1.-smoothstep(.24,.38,dist);
    float breakup=smoothstep(.22,.82,n3*.62+n2*.38);
    // Dried-pigment "backrun" rim: crisp coffee-ring edge where the tide
    // mark dried, darkening the pigment right at the puddle boundary.
    float rim=exp(-abs(dist-.34)*26.0);
    float density=clamp(body*(.34+.24*breakup)+rim*.55,0.,1.);
    float alpha=density*radialMask*uOpacity;
    if(alpha<.004)discard;

    // Deep cool slate-blue / wet umber pigment: core vec3(0.24, 0.34, 0.42),
    // drying rim vec3(0.18, 0.26, 0.34). Never white or pale.
    float grain=vnoise(p*12.5+vec2(7.3,-2.1));
    float rimMix=clamp(rim*1.25,0.,1.);
    vec3 pigment=mix(uColor,uRimColor,rimMix);
    pigment*=1.+(grain-.5)*.08;
    gl_FragColor=vec4(pigment,alpha);
    #include <colorspace_fragment>
  }
`;

const CROSSING_FRAGMENT_SHADER = /* glsl */ `
  varying vec2 vUv;
  uniform vec3 uColor;
  uniform vec3 uRimColor;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uFeather;
  uniform float uSeed;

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
      u.y);
  }
  float fbm(vec2 p){
    float s=0.;
    float a=.5;
    mat2 rot=mat2(.8,-.6,.6,.8);
    for(int i=0;i<3;i++){
      s+=a*vnoise(p);
      p=rot*p*2.03+vec2(5.3,3.1);
      a*=.5;
    }
    return s;
  }

  void main(){
    vec2 d=(vUv-.5)*2.;
    float r=length(vec2(d.x*.9,d.y*1.15));
    if(r>1.04)discard;
    float feather=clamp(uFeather,0.,1.);
    float drift=fbm(vec2(d.x*3.4+uSeed,d.y*5.6-uTime*.11))-.5;
    float rr=r+drift*(.16+.14*feather);
    float body=1.-smoothstep(.24,.96,rr);
    float glint=smoothstep(.32,.82,fbm(vec2(d.x*4.6+uSeed*1.7+uTime*.03,d.y*7.4-uSeed*.6)));
    float alpha=body*(.2+.52*glint)*uOpacity;
    if(alpha<.006)discard;

    float paperGrain=vnoise(d*12.+vec2(uSeed*3.4,-uSeed*2.2));
    vec3 color=mix(uColor,uRimColor,smoothstep(.5,.92,rr));
    color*=1.+(paperGrain-.5)*.1;
    gl_FragColor=vec4(color,alpha);
    #include <colorspace_fragment>
  }
`;

function createBleedMaterial(
  fragmentShader: string,
  colorHex: string,
  rimColorHex: string,
  offsetFactor: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: offsetFactor,
    polygonOffsetUnits: offsetFactor,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uRimColor: { value: new THREE.Color(rimColorHex) },
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uFeather: { value: 0.72 },
      uSeed: { value: 0 },
    },
    vertexShader: WASH_VERTEX_SHADER,
    fragmentShader,
  });
}

/**
 * Creates the pooled High Water layer and mounts its group on `scene`.
 * `world` can be a core `VillageWorld` or a clean-engine world/state.
 */
export function createHighWaterBleedLayer(
  scene: THREE.Object3D
): HighWaterBleedLayer {
  const group = new THREE.Group();
  group.name = "high-water-bleed";
  scene.add(group);

  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const washes: THREE.Mesh[] = [];
  const washMaterials: THREE.ShaderMaterial[] = [];
  const washBaseScale = new Float32Array(HIGH_WATER_BLEED_POOL);
  const washSeedValues = new Float32Array(HIGH_WATER_BLEED_POOL);
  const washBaseOpacity = new Float32Array(HIGH_WATER_BLEED_POOL);
  const crossings: THREE.Mesh[] = [];
  const crossingMaterials: THREE.ShaderMaterial[] = [];
  const crossingBaseScale = new Float32Array(HIGH_WATER_CROSSING_POOL);
  const crossingSeedValues = new Float32Array(HIGH_WATER_CROSSING_POOL);
  const crossingBaseOpacity = new Float32Array(HIGH_WATER_CROSSING_POOL);

  const addSlot = (
    fragmentShader: string,
    colorHex: string,
    rimColorHex: string,
    offsetFactor: number,
    name: string,
    renderOrder: number
  ): { mesh: THREE.Mesh; material: THREE.ShaderMaterial } => {
    const material = createBleedMaterial(
      fragmentShader,
      colorHex,
      rimColorHex,
      offsetFactor
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.visible = false;
    mesh.renderOrder = renderOrder;
    mesh.frustumCulled = false;
    mesh.userData.used = false;
    group.add(mesh);
    return { mesh, material };
  };

  for (let i = 0; i < HIGH_WATER_BLEED_POOL; i += 1) {
    const slot = addSlot(
      WASH_FRAGMENT_SHADER,
      HIGH_WATER_BLEED_COLOR,
      HIGH_WATER_BLEED_RIM_COLOR,
      -2,
      `high-water-wash-${i}`,
      1
    );
    washes.push(slot.mesh);
    washMaterials.push(slot.material);
  }
  for (let i = 0; i < HIGH_WATER_CROSSING_POOL; i += 1) {
    const slot = addSlot(
      CROSSING_FRAGMENT_SHADER,
      HIGH_WATER_CROSSING_COLOR,
      HIGH_WATER_CROSSING_RIM_COLOR,
      -2,
      `high-water-crossing-${i}`,
      2
    );
    crossings.push(slot.mesh);
    crossingMaterials.push(slot.material);
  }

  const surfaceColor = new THREE.Color();
  const surfaceRim = new THREE.Color();

  const readSurface = (
    surfaceY: HighWaterSurfaceY,
    gx: number,
    gz: number,
    lift: number
  ): number => {
    const raw =
      typeof surfaceY === "function" ? surfaceY(gx, gz) : surfaceY;
    const base = Number.isFinite(raw) ? raw : 0;
    return base + lift;
  };

  let wetness = 1;

  const applySlot = (
    mesh: THREE.Mesh,
    material: THREE.ShaderMaterial,
    entry: HighWaterBleedWash | undefined,
    y: number,
    baseScaleRef: Float32Array,
    seedRef: Float32Array,
    baseOpacityRef: Float32Array,
    index: number
  ): void => {
    if (!entry) {
      mesh.visible = false;
      mesh.userData.used = false;
      baseOpacityRef[index] = 0;
      return;
    }
    mesh.position.set(entry.x, y, entry.z);
    mesh.scale.set(entry.scale, 1, entry.scale);
    mesh.visible = entry.opacity > 0.001;
    mesh.userData.used = true;
    mesh.userData.key = entry.key;
    mesh.userData.gx = entry.gx;
    mesh.userData.gz = entry.gz;
    mesh.userData.wetBleed = entry.wetBleed;
    mesh.userData.crossing = entry.crossing;
    mesh.userData.lowBank = entry.lowBank;
    mesh.userData.colorHex = entry.colorHex;
    mesh.userData.rimColorHex = entry.rimColorHex;
    mesh.userData.buildingId = entry.buildingId;
    baseScaleRef[index] = entry.scale;
    seedRef[index] = entry.seed;
    baseOpacityRef[index] = entry.opacity;
    surfaceColor.set(entry.colorHex);
    surfaceRim.set(entry.rimColorHex);
    material.uniforms.uColor!.value.copy(surfaceColor);
    material.uniforms.uRimColor!.value.copy(surfaceRim);
    material.uniforms.uOpacity!.value = entry.opacity * wetness;
    material.uniforms.uFeather!.value = entry.feather;
    material.uniforms.uSeed!.value = entry.seed;
    material.uniforms.uTime!.value = 0;
  };

  let disposed = false;

  const rebuild = (
    world: HighWaterWorldSource,
    surfaceY: HighWaterSurfaceY,
    tideLevel: number = HIGH_WATER_DEFAULT_TIDE
  ): void => {
    if (disposed) return;
    const coreWorld = toCoreSource(world);
    const reading = evaluateHighWater(coreWorld, tideLevel);
    const washEntries = highWaterBleedWashes(
      reading,
      coreWorld.width,
      coreWorld.height
    );
    const crossingEntries = highWaterCrossingSheens(
      reading,
      coreWorld.width,
      coreWorld.height
    );

    for (let i = 0; i < HIGH_WATER_BLEED_POOL; i += 1) {
      const entry = washEntries[i];
      const y = entry
        ? readSurface(surfaceY, entry.gx, entry.gz, WASH_LIFT)
        : 0;
      applySlot(
        washes[i]!,
        washMaterials[i]!,
        entry,
        y,
        washBaseScale,
        washSeedValues,
        washBaseOpacity,
        i
      );
    }
    for (let i = 0; i < HIGH_WATER_CROSSING_POOL; i += 1) {
      const entry = crossingEntries[i];
      const y = entry
        ? readSurface(surfaceY, entry.gx, entry.gz, CROSSING_LIFT)
        : 0;
      applySlot(
        crossings[i]!,
        crossingMaterials[i]!,
        entry,
        y,
        crossingBaseScale,
        crossingSeedValues,
        crossingBaseOpacity,
        i
      );
    }
  };

  const update = (_dt: number, elapsed: number): void => {
    if (disposed) return;
    const t = Number.isFinite(elapsed) ? elapsed : 0;

    for (let i = 0; i < HIGH_WATER_BLEED_POOL; i += 1) {
      const mesh = washes[i]!;
      if (!mesh.visible) continue;
      const material = washMaterials[i]!;
      material.uniforms.uTime!.value = t;
      const breathe =
        1 +
        Math.sin(t * BREATHE_SPEED + washSeedValues[i]! * 1.9) *
          BREATHE_AMOUNT;
      const scale = washBaseScale[i]! * breathe;
      mesh.scale.set(scale, 1, scale);
    }
    for (let i = 0; i < HIGH_WATER_CROSSING_POOL; i += 1) {
      const mesh = crossings[i]!;
      if (!mesh.visible) continue;
      const material = crossingMaterials[i]!;
      material.uniforms.uTime!.value = t;
      const breathe =
        1 +
        Math.sin(t * BREATHE_SPEED + crossingSeedValues[i]! * 1.9) *
          BREATHE_AMOUNT;
      const scale = crossingBaseScale[i]! * breathe;
      mesh.scale.set(scale, 1, scale);
    }
  };

  const setWetness = (multiplier: number): void => {
    if (disposed) return;
    const next = Number.isFinite(multiplier)
      ? clamp(multiplier, 0, 2.5)
      : 1;
    if (Math.abs(next - wetness) < 0.0005) return;
    wetness = next;
    for (let i = 0; i < HIGH_WATER_BLEED_POOL; i += 1) {
      washMaterials[i]!.uniforms.uOpacity!.value = washBaseOpacity[i]! * wetness;
    }
    for (let i = 0; i < HIGH_WATER_CROSSING_POOL; i += 1) {
      crossingMaterials[i]!.uniforms.uOpacity!.value =
        crossingBaseOpacity[i]! * wetness;
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    scene.remove(group);
    for (let i = 0; i < washes.length; i += 1) {
      washes[i]!.visible = false;
    }
    for (let i = 0; i < crossings.length; i += 1) {
      crossings[i]!.visible = false;
    }
    geometry.dispose();
    for (let i = 0; i < washMaterials.length; i += 1) {
      washMaterials[i]!.dispose();
    }
    for (let i = 0; i < crossingMaterials.length; i += 1) {
      crossingMaterials[i]!.dispose();
    }
  };

  return { group, rebuild, update, setWetness, dispose };
}
