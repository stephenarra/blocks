/**
 * Emergent Road Wear (Desire Paths) for the clean village engine.
 *
 * A fine-grained wear grid overlays the walkable island. Villager footsteps
 * increment cell wear (with a soft orthogonal bleed so trails look organic),
 * untrodden cells slowly regrow toward grass, and worn lanes gently speed up
 * villagers. `createRoadWearOverlay` renders the pooled watercolor ground
 * patches that hug the sculpted terrain: faint trampled earth -> warm packed
 * ochre footpath -> pale cobble-flecked village lane.
 *
 * The overlay allocates its geometry, material, texture and buffers once.
 * `update(dt)` mutates the existing texture data with zero allocations, and
 * `dispose()` is idempotent.
 */

import * as THREE from "three";

import { TILE_SIZE, sampleTerrainHeight } from "./buildings";
import {
  DEFAULT_VILLAGE_SEASON,
  SEASON_ROAD_WEAR_OPACITY,
  SEASON_ROAD_WEAR_TINT,
  createSeasonBlend,
  seasonValue,
  stepSeasonBlend,
  type SeasonBlend,
  type VillageSeason,
} from "./seasonVisuals";
import { GRID_SIZE, type VillageWorldState } from "./world";

// ---------------------------------------------------------------------------
// Wear grid tuning
// ---------------------------------------------------------------------------

export const ROAD_WEAR_COLS = GRID_SIZE;
export const ROAD_WEAR_ROWS = GRID_SIZE;
export const ROAD_WEAR_WORLD_SIZE = GRID_SIZE * TILE_SIZE;
export const ROAD_WEAR_CELL_SIZE = ROAD_WEAR_WORLD_SIZE / ROAD_WEAR_COLS;

/** Orthogonal neighbor bleed as a fraction of the center foot-traffic amount. */
export const ROAD_WEAR_BLEED = 0.18;

/** Wear lost per second on untrodden ground (very slow regrowth). */
export const ROAD_WEAR_DECAY_PER_SECOND = 0.01;

/** Maximum walking speed bonus on fully worn road-like lanes. */
export const ROAD_WEAR_SPEED_BONUS = 0.32;

export const ROAD_WEAR_MIN_VISIBLE = 0.15;
export const ROAD_WEAR_VISIBLE_THRESHOLD = 0.08;
export const ROAD_WEAR_PATH_THRESHOLD = 0.45;
export const ROAD_WEAR_LANE_THRESHOLD = 0.75;

export const ROAD_WEAR_PATCH_LIFT = 0.025;

export const ROAD_WEAR_EARTH_COLOR = "#8f7a5c";
export const ROAD_WEAR_OCHRE_COLOR = "#c4965a";
export const ROAD_WEAR_LANE_COLOR = "#d9ccae";

export interface RoadWearGrid {
  readonly cols: number;
  readonly rows: number;
  readonly worldSize: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  /** Row-major wear values, each clamped to 0..1. */
  readonly wear: Float32Array;
}

/** Structural view of `@blocks/core`'s `WorldSimState` tile wear. */
export interface RoadWearTileSource {
  readonly width: number;
  readonly height: number;
  readonly tiles: ReadonlyArray<{ readonly roadWear: number }>;
}

const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

export function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge1 === edge0) return value < edge0 ? 0 : 1;
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function createRoadWearGrid(
  cols: number = ROAD_WEAR_COLS,
  rows: number = ROAD_WEAR_ROWS,
  worldSize: number = ROAD_WEAR_WORLD_SIZE
): RoadWearGrid {
  const safeCols = Math.max(1, Math.floor(cols));
  const safeRows = Math.max(1, Math.floor(rows));
  const safeWorldSize =
    Number.isFinite(worldSize) && worldSize > 0
      ? worldSize
      : ROAD_WEAR_WORLD_SIZE;
  return {
    cols: safeCols,
    rows: safeRows,
    worldSize: safeWorldSize,
    cellWidth: safeWorldSize / safeCols,
    cellHeight: safeWorldSize / safeRows,
    wear: new Float32Array(safeCols * safeRows),
  };
}

const defaultGrid: RoadWearGrid = createRoadWearGrid();

function cellCoord(
  grid: RoadWearGrid,
  x: number,
  z: number
): { gx: number; gz: number } {
  const half = grid.worldSize / 2;
  const nx = Number.isFinite(x) ? (x + half) / grid.worldSize : 0.5;
  const nz = Number.isFinite(z) ? (z + half) / grid.worldSize : 0.5;
  const gx = Math.min(
    grid.cols - 1,
    Math.max(0, Math.floor(nx * grid.cols))
  );
  const gz = Math.min(
    grid.rows - 1,
    Math.max(0, Math.floor(nz * grid.rows))
  );
  return { gx, gz };
}

function addWear(grid: RoadWearGrid, gx: number, gz: number, amount: number): void {
  if (gx < 0 || gz < 0 || gx >= grid.cols || gz >= grid.rows) return;
  const index = gz * grid.cols + gx;
  const next = (grid.wear[index] ?? 0) + amount;
  grid.wear[index] = next >= 1 ? 1 : next;
}

/** Restores the shared module-level wear grid to fresh grass. */
export function resetRoadWear(): void {
  defaultGrid.wear.fill(0);
}

/** Read-only view into the shared wear grid (used by the overlay). */
export function getRoadWearGrid(): RoadWearGrid {
  return defaultGrid;
}

/**
 * Records villager footsteps at a world position. The addressed cell gains
 * `amount` wear and its orthogonal neighbors receive a tiny soft bleed so
 * desire paths widen organically instead of staying blocky.
 */
export function recordFootTraffic(
  x: number,
  z: number,
  amount: number = 1
): void {
  if (!Number.isFinite(amount) || amount <= 0) return;
  const { gx, gz } = cellCoord(defaultGrid, x, z);
  addWear(defaultGrid, gx, gz, amount);
  const bleed = amount * ROAD_WEAR_BLEED;
  addWear(defaultGrid, gx + 1, gz, bleed);
  addWear(defaultGrid, gx - 1, gz, bleed);
  addWear(defaultGrid, gx, gz + 1, bleed);
  addWear(defaultGrid, gx, gz - 1, bleed);
}

/**
 * Very slow natural decay on untrodden cells so abandoned paths gradually
 * regrow into grass. Actively walked routes re-add wear every frame and stay
 * worn, deepening into road-like lanes.
 */
export function stepWearDecay(dt: number): void {
  if (!Number.isFinite(dt) || dt <= 0) return;
  const decay = ROAD_WEAR_DECAY_PER_SECOND * dt;
  const wear = defaultGrid.wear;
  for (let i = 0; i < wear.length; i += 1) {
    const value = wear[i]!;
    if (value <= 0) continue;
    const next = value - decay;
    wear[i] = next > 0 ? next : 0;
  }
}

export function getWearAt(x: number, z: number): number {
  const { gx, gz } = cellCoord(defaultGrid, x, z);
  return defaultGrid.wear[gz * defaultGrid.cols + gx] ?? 0;
}

/** Walking speed multiplier: 1.0 on grass up to ~1.32 on worn lanes. */
export function getSpeedMultiplierAt(x: number, z: number): number {
  const wear = getWearAt(x, z);
  return (
    1 +
    ROAD_WEAR_SPEED_BONUS *
      smoothstep(ROAD_WEAR_MIN_VISIBLE, 0.85, wear)
  );
}

// ---------------------------------------------------------------------------
// Watercolor ground overlay
// ---------------------------------------------------------------------------

const ROAD_WEAR_VERTEX_SHADER = /* glsl */ `
  varying vec2 vGridUv;
  varying vec3 vWorldPos;
  uniform float uWorldSize;
  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    vGridUv = worldPosition.xz / uWorldSize + 0.5;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const ROAD_WEAR_FRAGMENT_SHADER = /* glsl */ `
  varying vec2 vGridUv;
  varying vec3 vWorldPos;
  uniform sampler2D uWear;
  uniform vec3 uEarthColor;
  uniform vec3 uOchreColor;
  uniform vec3 uLaneColor;
  uniform float uTime;
  uniform float uSeasonOpacity;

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
    float wear=clamp(texture2D(uWear,vGridUv).r,0.,1.);
    vec2 p=vWorldPos.xz;

    // Break the blocky wear grid into meandering trodden patches: zero-wear
    // grass stays clean, light wear opens small footpath cores (>= ~0.16), and
    // heavy lanes pool richer packed-earth pigment without carpeting a tile.
    float patchField=fbm(p*2.15+vec2(-1.7,3.4))-.5;
    float edge=fbm(p*1.35+vec2(2.7,-1.9))-.5;
    float breath=sin(uTime*.28+edge*4.)*.006;
    float wearPatch=wear*(1.+patchField*.6)+edge*.06+breath;
    float mask=smoothstep(.15,.34,wearPatch);
    if(mask<=.002)discard;

    float grain=fbm(p*2.1+vec2(-3.4,1.6));
    float breakup=smoothstep(.18,.85,grain);
    float density=mask*(.72+.28*breakup);

    // Wear-level transition: warm earthy footpath -> packed-earth lane with
    // sparse pale flecks only on the deepest lanes.
    float earthMix=smoothstep(.12,.42,wear);
    float ochreMix=smoothstep(.26,.62,wear);
    float laneMix=smoothstep(.62,.94,wear);
    vec3 color=mix(uEarthColor,uOchreColor,ochreMix);
    color=mix(color,uLaneColor,laneMix);
    color=mix(vec3(dot(color,vec3(.299,.587,.114))),color,clamp(earthMix+.25,0.,1.));

    // Subtle sepia edge definition along the worn footprint boundary.
    float sepiaEdge=smoothstep(.10,.22,wear)*(1.-smoothstep(.22,.40,wear));
    vec3 sepia=vec3(.46,.34,.22);
    color=mix(color,sepia,clamp(sepiaEdge*(.35+abs(edge)*.9),0.,.38));

    // Cobble flecks appear only on well-worn lanes.
    vec2 cobbleUv=p*7.5;
    vec2 cobbleCell=floor(cobbleUv);
    float cobbleJitter=vnoise(cobbleCell*1.31+vec2(3.7,9.2))*.22;
    vec2 cobbleF=fract(cobbleUv)+cobbleJitter-.11;
    float cobble=smoothstep(.58,.82,vnoise(cobbleF*.9+cobbleCell*.17));
    float fleck=cobble*laneMix*smoothstep(.66,.96,wear);
    color=mix(color,vec3(.93,.89,.79),fleck*.55);
    color*=1.+(grain-.5)*.1;
    color*=1.+(vnoise(p*11.5)-.5)*.05;

    float opacity=mix(.30,.40,earthMix);
    opacity=mix(opacity,.46,laneMix);
    float alpha=density*opacity*clamp(uSeasonOpacity,0.,1.);
    if(alpha<.004)discard;

    gl_FragColor=vec4(color,alpha);
    #include <colorspace_fragment>
  }
`;

export interface RoadWearOverlay {
  readonly group: THREE.Group;
  /** Refresh the pooled wear texture and animate subtle watercolor breathing. */
  update(dt: number, season?: VillageSeason): void;
  /**
   * Drive the rendered wear texture from `@blocks/core` `WorldSimState` tiles
   * instead of the local foot-traffic grid.
   */
  syncWorldSimWear(source: RoadWearTileSource): void;
  /** Resample terrain heights so worn paths hug the sculpted slopes. */
  syncTerrain(state: VillageWorldState): void;
  /** Remove the overlay and dispose all pooled GPU resources. Idempotent. */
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
 * Creates the pooled watercolor road-wear ground overlay. Mount `overlay.group`
 * on the scene, call `syncTerrain` when terrain changes, `update(dt)` each
 * frame, and `dispose()` on teardown.
 */
export function createRoadWearOverlay(
  state: VillageWorldState
): RoadWearOverlay {
  const cols = defaultGrid.cols;
  const rows = defaultGrid.rows;
  const worldSize = defaultGrid.worldSize;

  const group = new THREE.Group();
  group.name = "road-wear-overlay";

  const segments = Math.max(2, state.size * 4);
  const geometry = new THREE.PlaneGeometry(
    worldSize,
    worldSize,
    segments,
    segments
  );
  geometry.rotateX(-Math.PI / 2);

  const textureData = new Uint8Array(cols * rows);
  const wearTexture = new THREE.DataTexture(
    textureData,
    cols,
    rows,
    THREE.RedFormat,
    THREE.UnsignedByteType
  );
  wearTexture.magFilter = THREE.LinearFilter;
  wearTexture.minFilter = THREE.LinearFilter;
  wearTexture.wrapS = THREE.ClampToEdgeWrapping;
  wearTexture.wrapT = THREE.ClampToEdgeWrapping;
  wearTexture.generateMipmaps = false;
  wearTexture.needsUpdate = true;

  const baseEarthColor = new THREE.Color(ROAD_WEAR_EARTH_COLOR);
  const baseOchreColor = new THREE.Color(ROAD_WEAR_OCHRE_COLOR);
  const baseLaneColor = new THREE.Color(ROAD_WEAR_LANE_COLOR);
  const highWaterTint = new THREE.Color(SEASON_ROAD_WEAR_TINT.high_water.color);
  const winterTint = new THREE.Color(SEASON_ROAD_WEAR_TINT.winter.color);
  const earthScratch = new THREE.Color();
  const ochreScratch = new THREE.Color();
  const laneScratch = new THREE.Color();
  const seasonBlend: SeasonBlend = createSeasonBlend();
  let seasonTarget: VillageSeason = DEFAULT_VILLAGE_SEASON;
  let seasonInitialized = false;

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    uniforms: {
      uWear: { value: wearTexture },
      uWorldSize: { value: worldSize },
      uEarthColor: { value: baseEarthColor.clone() },
      uOchreColor: { value: baseOchreColor.clone() },
      uLaneColor: { value: baseLaneColor.clone() },
      uTime: { value: 0 },
      uSeasonOpacity: { value: 1 },
    },
    vertexShader: ROAD_WEAR_VERTEX_SHADER,
    fragmentShader: ROAD_WEAR_FRAGMENT_SHADER,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "road-wear-surface";
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  group.add(mesh);

  let disposed = false;
  let elapsed = 0;
  let lastTerrainSignature = "";

  const syncWorldSimWear = (source: RoadWearTileSource): void => {
    if (disposed) return;
    const width = Math.max(1, Math.floor(source.width));
    const height = Math.max(1, Math.floor(source.height));
    for (let gz = 0; gz < rows; gz += 1) {
      const ty = Math.min(
        height - 1,
        Math.floor(((gz + 0.5) / rows) * height)
      );
      for (let gx = 0; gx < cols; gx += 1) {
        const tx = Math.min(
          width - 1,
          Math.floor(((gx + 0.5) / cols) * width)
        );
        const tile = source.tiles[ty * width + tx];
        const idx = gz * cols + gx;
        const simWear = clamp01(tile ? tile.roadWear : 0);
        if (simWear > (defaultGrid.wear[idx] ?? 0)) {
          defaultGrid.wear[idx] = simWear;
        }
      }
    }
  };

  const syncTerrain = (nextState: VillageWorldState): void => {
    if (disposed) return;
    const signature = terrainSignature(nextState);
    if (signature === lastTerrainSignature) return;
    lastTerrainSignature = signature;
    const gridOffset = ((nextState.size - 1) * TILE_SIZE) / 2;
    const position = geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < position.count; i += 1) {
      const worldX = position.getX(i);
      const worldZ = position.getZ(i);
      const gx = (worldX + gridOffset) / TILE_SIZE;
      const gz = (worldZ + gridOffset) / TILE_SIZE;
      position.setY(i, sampleTerrainHeight(nextState, gx, gz) + ROAD_WEAR_PATCH_LIFT);
    }
    position.needsUpdate = true;
  };

  const update = (dt: number, season?: VillageSeason): void => {
    if (disposed) return;
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    elapsed += safeDt;
    material.uniforms.uTime!.value = elapsed;

    if (season !== undefined) seasonTarget = season;
    if (!seasonInitialized || safeDt === 0) {
      seasonBlend.bloom = seasonTarget === "bloom" ? 1 : 0;
      seasonBlend.highWater = seasonTarget === "high_water" ? 1 : 0;
      seasonBlend.winter = seasonTarget === "winter" ? 1 : 0;
      seasonInitialized = true;
    } else {
      stepSeasonBlend(seasonBlend, seasonTarget, safeDt);
    }
    const highWaterMix =
      seasonBlend.highWater * SEASON_ROAD_WEAR_TINT.high_water.mix;
    const winterMix =
      seasonBlend.winter * SEASON_ROAD_WEAR_TINT.winter.mix;
    earthScratch.copy(baseEarthColor);
    ochreScratch.copy(baseOchreColor);
    laneScratch.copy(baseLaneColor);
    if (seasonBlend.highWater > 1e-4) {
      earthScratch.lerp(highWaterTint, highWaterMix);
      ochreScratch.lerp(highWaterTint, highWaterMix);
      laneScratch.lerp(highWaterTint, highWaterMix);
    }
    if (seasonBlend.winter > 1e-4) {
      earthScratch.lerp(winterTint, winterMix);
      ochreScratch.lerp(winterTint, winterMix);
      laneScratch.lerp(winterTint, winterMix);
    }
    material.uniforms.uEarthColor!.value.copy(earthScratch);
    material.uniforms.uOchreColor!.value.copy(ochreScratch);
    material.uniforms.uLaneColor!.value.copy(laneScratch);
    material.uniforms.uSeasonOpacity!.value = seasonValue(
      seasonBlend,
      SEASON_ROAD_WEAR_OPACITY
    );

    const wear = defaultGrid.wear;
    for (let i = 0; i < textureData.length; i += 1) {
      const value = wear[i] ?? 0;
      textureData[i] = value <= 0 ? 0 : Math.min(255, Math.round(value * 255));
    }
    wearTexture.needsUpdate = true;
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    group.remove(mesh);
    group.parent?.remove(group);
    geometry.dispose();
    material.dispose();
    wearTexture.dispose();
  };

  syncTerrain(state);
  update(0);

  return { group, update, syncWorldSimWear, syncTerrain, dispose };
}
