/**
 * Live territorial expansion overlay for the clean village engine.
 *
 * Maps the 12x8 two-species territory grid from `@blocks/core` onto the
 * sculpted island as soft watercolor ground washes. West inks a river-teal
 * wash, east a warm sunlit ochre/sienna wash; sketched tiles stay faint and
 * desaturated, colored tiles keep their pigment, and fog-erased tiles fade
 * cleanly back to blank paper.
 *
 * The mesh pool, geometry, materials and uniform colors are allocated once.
 * `update(simState, dt)` mutates uniforms and per-tile visuals with zero
 * per-frame allocations; `syncTerrain` resamples the terrain mesh height only
 * when the terrain itself changes. `dispose` is idempotent.
 */

import * as THREE from "three";
import {
  TERRITORY_SKETCH_THRESHOLD,
  applyPlayerIntervention,
  stepTerritorySim,
  type PlayerInfluenceKind,
  type TerritoryFaction,
  type TerritorySimState,
  type WorldSimAction,
} from "@blocks/core";

import { TILE_SIZE, sampleTerrainHeight } from "./buildings";
import type { BuildingKind } from "./resolve";
import { GRID_SIZE, type VillageWorldState } from "./world";

// ---------------------------------------------------------------------------
// Public constants & pure helpers
// ---------------------------------------------------------------------------

export type SimSpeed = 0 | 1 | 2 | 4;

export const SIM_SPEEDS: readonly SimSpeed[] = [0, 1, 2, 4];

/** Seconds between `stepTerritorySim` ticks at 1x speed. */
export const TERRITORY_BASE_STEP_SECONDS = 2.2;

/** Cap on catch-up steps in a single frame so a stalled tab cannot spiral. */
export const TERRITORY_MAX_STEPS_PER_ADVANCE = 6;

export const TERRITORY_WASH_LIFT = 0.04;
export const TERRITORY_WASH_SEGMENTS_PER_UNIT = 2;

export const WEST_WASH_COLOR = "#5c9c97";
export const WEST_WASH_RIM_COLOR = "#3d7c82";
export const EAST_WASH_COLOR = "#c98a45";
export const EAST_WASH_RIM_COLOR = "#a45f32";

export interface TerritoryMapOptions {
  /** Island world extent (meters). Defaults to 24 for the 24x24 grid. */
  worldSize?: number;
  /** Territory grid width. Defaults to 12. */
  width?: number;
  /** Territory grid height. Defaults to 8. */
  height?: number;
}

export interface TerritoryTileCoord {
  x: number;
  y: number;
}

export type TerritoryPlacementKind =
  | BuildingKind
  | "garden"
  | "lantern"
  | "wall"
  | "building";

export interface TerritoryAdvanceResult {
  state: TerritorySimState;
  clock: number;
  steps: number;
}

/**
 * Structural tile view shared by `TerritorySimState` and `WorldSimState` so
 * the overlay renders either simulation without adapters.
 */
export interface TerritoryOverlayTile {
  owner: null | TerritoryFaction;
  strength: number;
  fogDepth: number;
  erasedRecently: boolean;
  playerInfluence: PlayerInfluenceKind;
}

export interface TerritoryOverlayState {
  width: number;
  height: number;
  tiles: ReadonlyArray<TerritoryOverlayTile>;
}

const clamp = (value: number, min: number, max: number): number => {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
};

const clamp01 = (value: number): number => clamp(value, 0, 1);

export function isSimSpeed(value: unknown): value is SimSpeed {
  return value === 0 || value === 1 || value === 2 || value === 4;
}

/** Cadence (seconds) between simulation ticks for a speed multiplier. */
export function territoryStepInterval(speed: SimSpeed): number {
  if (speed <= 0) return Number.POSITIVE_INFINITY;
  return TERRITORY_BASE_STEP_SECONDS / speed;
}

/**
 * Gentle villager pace multiplier. Walking and blueprint expansion speed up
 * a little at 2x and 4x while staying calm at 1x (and paused territory speed
 * leaves ambient villagers at their normal pace).
 */
export function territoryVillagerPace(speed: SimSpeed): number {
  if (speed >= 4) return 1.3;
  if (speed >= 2) return 1.15;
  return 1;
}

/**
 * Advances the simulation clock by `dt` and fires a deterministic tick each
 * time the speed's cadence elapses. Returns the same state reference when no
 * tick occurred. Paused speed freezes both state and accumulated clock.
 */
export function advanceTerritorySim(
  state: TerritorySimState,
  clock: number,
  dt: number,
  simSpeed: SimSpeed,
  maxSteps: number = TERRITORY_MAX_STEPS_PER_ADVANCE
): TerritoryAdvanceResult {
  const safeClock = Number.isFinite(clock) && clock > 0 ? clock : 0;
  if (simSpeed <= 0) {
    return { state, clock: safeClock, steps: 0 };
  }
  const interval = territoryStepInterval(simSpeed);
  if (!Number.isFinite(interval) || interval <= 0) {
    return { state, clock: safeClock, steps: 0 };
  }
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  let nextClock = safeClock + safeDt;
  const rawSteps = Math.floor((nextClock + 1e-9) / interval);
  if (rawSteps <= 0) {
    return { state, clock: nextClock, steps: 0 };
  }
  const cap = Number.isFinite(maxSteps)
    ? Math.max(1, Math.floor(maxSteps))
    : TERRITORY_MAX_STEPS_PER_ADVANCE;
  const steps = Math.min(rawSteps, cap);
  nextClock =
    rawSteps > cap
      ? nextClock % interval
      : Math.max(0, nextClock - steps * interval);
  return { state: stepTerritorySim(state, steps), clock: nextClock, steps };
}

/** Map an island world position to the nearest territory grid tile. */
export function worldToTerritoryTile(
  worldX: number,
  worldZ: number,
  options: TerritoryMapOptions = {}
): TerritoryTileCoord {
  const worldSize = options.worldSize ?? GRID_SIZE * TILE_SIZE;
  const width = Math.max(1, Math.floor(options.width ?? 12));
  const height = Math.max(1, Math.floor(options.height ?? 8));
  const half = worldSize / 2;
  const nx = clamp01((worldX + half) / worldSize);
  const nz = clamp01((worldZ + half) / worldSize);
  const x = Math.min(width - 1, Math.max(0, Math.floor(nx * width)));
  const y = Math.min(height - 1, Math.max(0, Math.floor(nz * height)));
  return { x, y };
}

/** World-space center of a territory tile on the island ground plane. */
export function territoryTileCenterWorld(
  x: number,
  y: number,
  options: TerritoryMapOptions = {}
): { x: number; z: number } {
  const worldSize = options.worldSize ?? GRID_SIZE * TILE_SIZE;
  const width = Math.max(1, Math.floor(options.width ?? 12));
  const height = Math.max(1, Math.floor(options.height ?? 8));
  const half = worldSize / 2;
  return {
    x: -half + (x + 0.5) * (worldSize / width),
    z: -half + (y + 0.5) * (worldSize / height),
  };
}

/** Translate a player placement into the matching territory influence. */
export function influenceForPlacement(
  kind: TerritoryPlacementKind
): PlayerInfluenceKind {
  switch (kind) {
    case "bridge":
    case "dock":
      return "bridge";
    case "wall":
    case "tower":
    case "inn":
    case "chapel":
      return "wall";
    case "garden":
    case "windmill":
    case "market":
      return "garden";
    case "lantern":
    case "lighthouse":
    case "cottage":
    case "bakery":
    case "building":
      return "lantern";
    default:
      return "none";
  }
}

/**
 * Applies a placed building/bridge/wall/garden/lantern to the nearest
 * territory tile using the core `applyPlayerIntervention` rules.
 */
export function applyPlacementInfluence(
  state: TerritorySimState,
  kind: TerritoryPlacementKind,
  worldX: number,
  worldZ: number,
  options: TerritoryMapOptions = {}
): TerritorySimState {
  const tile = worldToTerritoryTile(worldX, worldZ, {
    worldSize: options.worldSize,
    width: state.width,
    height: state.height,
  });
  return applyPlayerIntervention(
    state,
    tile.x,
    tile.y,
    influenceForPlacement(kind)
  );
}

/**
 * Translates a player placement into a `@blocks/core` `WorldSimAction`
 * addressed at the nearest territory tile.
 */
export function placementInfluenceAction(
  kind: TerritoryPlacementKind,
  worldX: number,
  worldZ: number,
  options: TerritoryMapOptions = {}
): WorldSimAction {
  const tile = worldToTerritoryTile(worldX, worldZ, options);
  return {
    type: "place_influence",
    x: tile.x,
    y: tile.y,
    influence: influenceForPlacement(kind),
  };
}

// ---------------------------------------------------------------------------
// Overlay shaders & factory
// ---------------------------------------------------------------------------

const WASH_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const WASH_FRAGMENT_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  uniform vec3 uColor;
  uniform vec3 uRimColor;
  uniform float uOpacity;
  uniform float uStrength;
  uniform float uSketch;
  uniform float uTime;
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
    vec2 q=(vUv-.5)*2.;
    // Organic warped-edged wash footprint inside the tile; corners feather
    // into the paper so neighbouring washes feel hand-painted.
    vec2 warp=vec2(
      fbm(vWorldPos.xz*.42+vec2(uSeed*2.3,1.7)),
      fbm(vWorldPos.xz*.42+vec2(-3.1,uSeed*1.9))
    )-.5;
    float breath=sin(uTime*.35+uSeed*6.2831)*.008;
    float box=max(abs(q.x),abs(q.y))+(warp.x+warp.y)*.34+breath;
    float mask=1.-smoothstep(.76,1.05,box);
    if(mask<=.002)discard;

    float grain=fbm(
      vWorldPos.xz*1.7+vec2(uSeed*3.7,-uSeed*1.3)+vec2(uTime*.015,0.)
    );
    float breakup=smoothstep(.18,.86,grain);
    float rim=smoothstep(.66,.98,box)*mask;
    float density=mask*(.62+.38*breakup);
    float alpha=density*(.78+.22*clamp(uStrength,0.,1.)) * uOpacity;
    if(alpha<.004)discard;

    vec3 pigment=mix(uColor,uRimColor,clamp(rim*.55,0.,1.));
    float luma=dot(pigment,vec3(.299,.587,.114));
    vec3 sketchPigment=vec3(luma)*.96+vec3(.035);
    pigment=mix(pigment,sketchPigment,clamp(uSketch,0.,1.)*.72);
    pigment*=1.+(breakup-.5)*.10;
    gl_FragColor=vec4(pigment,alpha);
    #include <colorspace_fragment>
  }
`;

export interface TerritoryOverlayOptions extends TerritoryMapOptions {}

export interface TerritoryOverlay {
  readonly group: THREE.Group;
  readonly width: number;
  readonly height: number;
  /** Update tile visuals from either core simulation state. Zero allocations. */
  update(simState: TerritoryOverlayState, dt: number): void;
  /** Snap visuals immediately to a freshly reset simulation state. */
  reset(simState: TerritoryOverlayState): void;
  /** Resample terrain heights so washes hug the island's slopes. */
  syncTerrain(state: VillageWorldState): void;
  dispose(): void;
}

const terrainSignature = (state: VillageWorldState): string => {
  let signature = `${state.seed}:${state.size}:`;
  for (let z = 0; z < state.size; z += 1) {
    const row = state.terrain[z];
    for (let x = 0; x < state.size; x += 1) {
      const cell = row?.[x];
      signature += cell ? `${cell.kind[0]}${cell.elevation}` : "-";
    }
  }
  return signature;
};

/**
 * Creates the pooled territory wash overlay and mounts its group on `scene`.
 */
export function createTerritoryOverlay(
  scene: THREE.Object3D,
  options: TerritoryOverlayOptions = {}
): TerritoryOverlay {
  const width = Math.max(1, Math.floor(options.width ?? 12));
  const height = Math.max(1, Math.floor(options.height ?? 8));
  const worldSize = options.worldSize ?? GRID_SIZE * TILE_SIZE;
  const tileCount = width * height;
  const cellWidth = worldSize / width;
  const cellHeight = worldSize / height;
  const segmentsX = Math.max(
    2,
    Math.ceil(cellWidth * TERRITORY_WASH_SEGMENTS_PER_UNIT)
  );
  const segmentsZ = Math.max(
    2,
    Math.ceil(cellHeight * TERRITORY_WASH_SEGMENTS_PER_UNIT)
  );

  const group = new THREE.Group();
  group.name = "territory-overlay";
  scene.add(group);

  const westColor = new THREE.Color(WEST_WASH_COLOR);
  const westRim = new THREE.Color(WEST_WASH_RIM_COLOR);
  const eastColor = new THREE.Color(EAST_WASH_COLOR);
  const eastRim = new THREE.Color(EAST_WASH_RIM_COLOR);

  const centerX = new Float32Array(tileCount);
  const centerZ = new Float32Array(tileCount);
  const seeds = new Float32Array(tileCount);
  const ownerCodes = new Int8Array(tileCount);
  const currentOpacity = new Float32Array(tileCount);
  const currentStrength = new Float32Array(tileCount);
  const currentSketch = new Float32Array(tileCount);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.ShaderMaterial[] = [];
  const meshes: THREE.Mesh[] = [];

  for (let ty = 0; ty < height; ty += 1) {
    for (let tx = 0; tx < width; tx += 1) {
      const index = ty * width + tx;
      const center = territoryTileCenterWorld(tx, ty, {
        worldSize,
        width,
        height,
      });
      centerX[index] = center.x;
      centerZ[index] = center.z;
      seeds[index] =
        (((tx * 0.371 + ty * 0.613 + index * 0.239) % 1) + 1) % 1;

      const geometry = new THREE.PlaneGeometry(
        cellWidth,
        cellHeight,
        segmentsX,
        segmentsZ
      );
      geometry.rotateX(-Math.PI / 2);
      const position = geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let v = 0; v < position.count; v += 1) {
        position.setY(v, TERRITORY_WASH_LIFT);
      }
      position.needsUpdate = true;

      const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: true,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        uniforms: {
          uColor: { value: westColor.clone() },
          uRimColor: { value: westRim.clone() },
          uOpacity: { value: 0 },
          uStrength: { value: 0 },
          uSketch: { value: 0 },
          uTime: { value: 0 },
          uSeed: { value: seeds[index] },
        },
        vertexShader: WASH_VERTEX_SHADER,
        fragmentShader: WASH_FRAGMENT_SHADER,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `territory-tile-${tx}-${ty}`;
      mesh.position.set(center.x, 0, center.z);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      mesh.userData = {
        tileIndex: index,
        tx,
        ty,
        owner: null,
        strength: 0,
        fogDepth: 0,
        opacity: 0,
        targetOpacity: 0,
        sketch: false,
        erasedRecently: false,
        playerInfluence: "none",
      };

      group.add(mesh);
      geometries.push(geometry);
      materials.push(material);
      meshes.push(mesh);
    }
  }

  let disposed = false;
  let initialized = false;
  let elapsed = 0;
  let lastTerrainSignature = "";

  const syncTerrain = (state: VillageWorldState): void => {
    if (disposed) return;
    const signature = terrainSignature(state);
    if (signature === lastTerrainSignature) return;
    lastTerrainSignature = signature;
    const gridOffset = ((state.size - 1) * TILE_SIZE) / 2;

    for (let i = 0; i < tileCount; i += 1) {
      const geometry = geometries[i]!;
      const position = geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let v = 0; v < position.count; v += 1) {
        const localX = position.getX(v);
        const localZ = position.getZ(v);
        const worldX = centerX[i]! + localX;
        const worldZ = centerZ[i]! + localZ;
        const gx = (worldX + gridOffset) / TILE_SIZE;
        const gz = (worldZ + gridOffset) / TILE_SIZE;
        position.setY(
          v,
          sampleTerrainHeight(state, gx, gz) + TERRITORY_WASH_LIFT
        );
      }
      position.needsUpdate = true;
    }
  };

  const update = (simState: TerritoryOverlayState, dt: number): void => {
    if (disposed) return;
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    elapsed += safeDt;
    const smooth = initialized ? 1 - Math.exp(-safeDt * 6) : 1;
    const tiles = simState.tiles;
    const simWidth = simState.width;
    const simHeight = simState.height;

    for (let i = 0; i < tileCount; i += 1) {
      const mesh = meshes[i]!;
      const material = materials[i]!;
      const tx = i % width;
      const ty = Math.floor(i / width);
      let tile: TerritoryOverlayTile | undefined;
      if (tx < simWidth && ty < simHeight) {
        tile = tiles[ty * simWidth + tx];
      }

      let targetOpacity = 0;
      let targetStrength = 0;
      let targetSketch = 1;

      if (tile) {
        const owner = tile.owner;
        if (owner !== null) {
          ownerCodes[i] = owner === "west" ? 0 : 1;
        }
        if (owner !== null && tile.strength > 0.001) {
          targetStrength = clamp01(tile.strength);
          const fogRelief = 1 - clamp01(tile.fogDepth) * 0.16;
          if (tile.strength < TERRITORY_SKETCH_THRESHOLD) {
            // Sketched tile: faint, watered-down pencil tint.
            targetSketch = 1;
            targetOpacity = (0.12 + tile.strength * 0.35) * fogRelief;
          } else {
            // Colored tile: richer watercolor pigment.
            targetSketch = 0;
            targetOpacity =
              (0.48 +
                (tile.strength - TERRITORY_SKETCH_THRESHOLD) * 0.55) *
              fogRelief;
          }
        } else {
          // Blank or fog-erased: fade the remnant pigment back to paper.
          targetSketch = 1;
          targetOpacity = 0;
        }
        mesh.userData.owner = tile.owner;
        mesh.userData.strength = tile.strength;
        mesh.userData.fogDepth = tile.fogDepth;
        mesh.userData.erasedRecently = tile.erasedRecently;
        mesh.userData.playerInfluence = tile.playerInfluence;
      } else {
        mesh.userData.owner = null;
        mesh.userData.strength = 0;
        mesh.userData.fogDepth = 0;
        mesh.userData.erasedRecently = false;
        mesh.userData.playerInfluence = "none";
      }

      mesh.userData.targetOpacity = targetOpacity;

      if (!initialized) {
        currentOpacity[i] = targetOpacity;
        currentStrength[i] = targetStrength;
        currentSketch[i] = targetSketch;
      } else {
        currentOpacity[i] += (targetOpacity - currentOpacity[i]!) * smooth;
        currentStrength[i] += (targetStrength - currentStrength[i]!) * smooth;
        currentSketch[i] += (targetSketch - currentSketch[i]!) * smooth;
      }

      const opacity = currentOpacity[i]!;
      const visible = opacity > 0.003;
      mesh.visible = visible;
      mesh.userData.opacity = opacity;
      mesh.userData.sketch = currentSketch[i]! > 0.5;

      if (!visible) continue;

      const west = ownerCodes[i] === 0;
      material.uniforms.uColor!.value.copy(west ? westColor : eastColor);
      material.uniforms.uRimColor!.value.copy(west ? westRim : eastRim);
      material.uniforms.uOpacity!.value = opacity;
      material.uniforms.uStrength!.value = currentStrength[i]!;
      material.uniforms.uSketch!.value = currentSketch[i]!;
      material.uniforms.uTime!.value = elapsed;
      material.uniforms.uSeed!.value = seeds[i]!;
    }

    initialized = true;
  };

  const reset = (simState: TerritoryOverlayState): void => {
    if (disposed) return;
    initialized = false;
    elapsed = 0;
    update(simState, 1);
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    scene.remove(group);
    for (let i = 0; i < meshes.length; i += 1) {
      meshes[i]!.visible = false;
    }
    for (let i = 0; i < geometries.length; i += 1) {
      geometries[i]!.dispose();
    }
    for (let i = 0; i < materials.length; i += 1) {
      materials[i]!.dispose();
    }
    group.clear();
    geometries.length = 0;
    materials.length = 0;
    meshes.length = 0;
  };

  return { group, width, height, update, reset, syncTerrain, dispose };
}

/** Alias matching the other village-engine layer factories. */
export const createTerritoryOverlayLayer = createTerritoryOverlay;
