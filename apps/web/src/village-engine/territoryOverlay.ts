/**
 * Live territorial expansion overlay for the clean village engine.
 *
 * Maps the 12x8 two-species territory grid from `@blocks/core` onto the
 * sculpted island as faint, feathered watercolor ground washes. West inks a
 * river-teal wash, east a warm sunlit straw wash; adjacent owned tiles blend
 * into one painted shape, outer edges feather into the meadow, sketched tiles
 * stay faint and desaturated, and fog-erased tiles fade cleanly back to paper.
 * Seasons thin and retint the washes so the meadow stays readable.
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
  type AgentTileBelief,
  type PlayerInfluenceKind,
  type TerritoryFaction,
  type TerritoryResource,
  type TerritorySimState,
  type WorldSimAction,
  type WorldSimAgent,
  type WorldSimBuildingKind,
} from "@blocks/core";

import { TILE_SIZE, sampleTerrainHeight } from "./buildings";
import type { BuildingKind } from "./resolve";
import {
  DEFAULT_VILLAGE_SEASON,
  SEASON_TERRITORY_WASH_OPACITY,
  SEASON_TERRITORY_WASH_TINT,
  createSeasonBlend,
  isVillageSeason,
  seasonValue,
  stepSeasonBlend,
  type SeasonBlend,
  type VillageSeason,
} from "./seasonVisuals";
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
/** UV-space feather width at the outer edge of a territory shape. */
export const TERRITORY_WASH_FEATHER = 0.24;

export const WEST_WASH_COLOR = "#6ea39e";
export const WEST_WASH_RIM_COLOR = "#558a8d";
export const EAST_WASH_COLOR = "#cda066";
export const EAST_WASH_RIM_COLOR = "#ad8154";

/** Agents are mapped onto the island interior with the same margin as life.ts. */
export const WORLD_SIM_AGENT_MARGIN = 0.66;
export const WORLD_SIM_AGENT_PICK_RADIUS = 0.95;

export const MIND_LENS_SECRET_COLOR = "#e0a83c";
export const MIND_LENS_BOARD_COLOR = "#7e6b4f";
export const MIND_LENS_KNOWN_COLOR = "#c7b68e";
export const MIND_LENS_FADE = 0.65;
export const MIND_LENS_LINE_COLOR = "#4f4335";

export const TRUST_LENS_HIGH_THRESHOLD = 0.25;
export const TRUST_LENS_LOW_THRESHOLD = -0.25;
export const TRUST_LENS_HIGH_COLOR = "#6ba08f";
export const TRUST_LENS_NEUTRAL_COLOR = "#9a8769";
export const TRUST_LENS_LOW_COLOR = "#b5533c";

export type TrustLensStance = "guarded" | "cautious" | "cooperative";

export const TRUST_LENS_STANCE_COLORS: Record<TrustLensStance, string> = {
  guarded: TRUST_LENS_LOW_COLOR,
  cautious: TRUST_LENS_NEUTRAL_COLOR,
  cooperative: TRUST_LENS_HIGH_COLOR,
};

export const INSTITUTION_LENS_KINDS = [
  "notice_board",
  "town_hall",
  "market",
] as const;

export type InstitutionLensKind = (typeof INSTITUTION_LENS_KINDS)[number];

export const INSTITUTION_LENS_COLORS: Record<InstitutionLensKind, string> = {
  notice_board: "#6f8c8f",
  town_hall: "#c69045",
  market: "#a97752",
};

/** Rust/charcoal bar marker for an emergent border wall. */
export const WALL_LENS_COLOR = "#5f4638";
/** Warm gold arch/ring marker for a reconciled gate. */
export const GATE_LENS_COLOR = "#d8a63c";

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

export type ResourceOverlayKind = "timber" | "stone" | "meadow";

export const RESOURCE_MARKER_COLORS: Record<ResourceOverlayKind, string> = {
  timber: "#5c8547",
  stone: "#8b8b84",
  meadow: "#c9ae56",
};

export const RESOURCE_MARKER_MIN_AMOUNT = 0.02;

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
  /** Optional so territory sims can still render without world-sim buildings. */
  building?: null | WorldSimBuildingKind;
  /** Optional world-sim resource deposit. `water` and `none` draw no marker. */
  resource?: null | TerritoryResource;
  /** Remaining richness 0..1; scales and fades the resource marker. */
  resourceAmount?: number;
}

export type TerritoryLensAgent = Pick<
  WorldSimAgent,
  | "id"
  | "x"
  | "y"
  | "targetX"
  | "targetY"
  | "outgroupTrust"
  | "beliefs"
>;

export interface TerritoryOverlayState {
  width: number;
  height: number;
  tiles: ReadonlyArray<TerritoryOverlayTile>;
  agents?: ReadonlyArray<TerritoryLensAgent>;
  /** Optional world season; weather seasons thin and retint the washes. */
  season?: VillageSeason;
}

export interface TerritoryLensOptions {
  selectedAgentId?: string | null;
  trustLensEnabled?: boolean;
}

export type MindLensBeliefKind = "secret" | "board" | "known";

/** Classifies a belief for the Agent Mind Lens tint. */
export function mindLensBeliefKind(
  belief: Pick<AgentTileBelief, "visibility" | "source">
): MindLensBeliefKind {
  if (belief.visibility === "secret") return "secret";
  if (belief.source === "board") return "board";
  return "known";
}

/** Maps personal outgroup trust (-1..1) onto a legible social stance. */
export function classifyOutgroupTrust(trust: number): TrustLensStance {
  const safe = Number.isFinite(trust) ? trust : 0;
  if (safe < TRUST_LENS_LOW_THRESHOLD) return "guarded";
  if (safe > TRUST_LENS_HIGH_THRESHOLD) return "cooperative";
  return "cautious";
}

export function outgroupTrustStanceColor(stance: TrustLensStance): string {
  return TRUST_LENS_STANCE_COLORS[stance];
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
  if (speed <= 0) return 0;
  return speed;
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

/** World-space ground position of a `WorldSimAgent` grid coordinate. */
export function worldSimAgentWorldPosition(
  x: number,
  y: number,
  options: TerritoryMapOptions = {}
): { x: number; z: number } {
  const worldSize = options.worldSize ?? GRID_SIZE * TILE_SIZE;
  const width = Math.max(1, Math.floor(options.width ?? 12));
  const height = Math.max(1, Math.floor(options.height ?? 8));
  const worldSpan = Math.max(1, worldSize);
  const halfSpan = worldSpan * 0.5;
  return {
    x: (((x + 0.5) / width) * worldSpan - halfSpan) * WORLD_SIM_AGENT_MARGIN,
    z: (((y + 0.5) / height) * worldSpan - halfSpan) * WORLD_SIM_AGENT_MARGIN,
  };
}

export interface WorldSimAgentPickOptions extends TerritoryMapOptions {
  radius?: number;
}

export interface WorldSimAgentRayPickOptions extends WorldSimAgentPickOptions {
  /** Returns the ground Y coordinate at a world-space `(x, z)` position. */
  sampleWorldHeight?: (worldX: number, worldZ: number) => number;
  /** Clickable body height above ground in world units. */
  bodyHeight?: number;
}

/** Returns the nearest visible agent id within a world-space pick radius. */
export function pickNearestWorldSimAgent(
  agents: ReadonlyArray<Pick<WorldSimAgent, "id" | "x" | "y">>,
  worldX: number,
  worldZ: number,
  options: WorldSimAgentPickOptions = {}
): string | null {
  const radius = Math.max(0, options.radius ?? WORLD_SIM_AGENT_PICK_RADIUS);
  const radiusSq = radius * radius;
  let bestId: string | null = null;
  let bestDistSq = radiusSq;
  for (const agent of agents) {
    const pos = worldSimAgentWorldPosition(agent.x, agent.y, options);
    const dx = pos.x - worldX;
    const dz = pos.z - worldZ;
    const distSq = dx * dx + dz * dz;
    if (distSq <= bestDistSq) {
      bestDistSq = distSq;
      bestId = agent.id;
    }
  }
  return bestId;
}

/**
 * Picks the nearest visible agent whose vertical body segment `[groundY, groundY + bodyHeight]`
 * passes within `radius` world units of the camera ray. This avoids the ground-plane parallax
 * miss when clicking elevated characters or clicking on a character's torso/head.
 */
export function pickNearestWorldSimAgentAlongRay(
  agents: ReadonlyArray<Pick<WorldSimAgent, "id" | "x" | "y">>,
  rayOrigin: { x: number; y: number; z: number },
  rayDir: { x: number; y: number; z: number },
  options: WorldSimAgentRayPickOptions = {}
): string | null {
  const radius = Math.max(0, options.radius ?? WORLD_SIM_AGENT_PICK_RADIUS);
  const radiusSq = radius * radius;
  const bodyHeight = Math.max(0, options.bodyHeight ?? 1.25);
  const dirLenSq =
    rayDir.x * rayDir.x + rayDir.y * rayDir.y + rayDir.z * rayDir.z;
  if (dirLenSq <= 1e-8) return null;
  const invDirLen = 1 / Math.sqrt(dirLenSq);
  const dx = rayDir.x * invDirLen;
  const dy = rayDir.y * invDirLen;
  const dz = rayDir.z * invDirLen;

  let bestId: string | null = null;
  let bestDistSq = radiusSq;
  let bestT = Infinity;

  for (const agent of agents) {
    const pos = worldSimAgentWorldPosition(agent.x, agent.y, options);
    const groundY = options.sampleWorldHeight
      ? options.sampleWorldHeight(pos.x, pos.z)
      : 0;
    const midY = groundY + bodyHeight * 0.5;

    const toX = pos.x - rayOrigin.x;
    const toY = midY - rayOrigin.y;
    const toZ = pos.z - rayOrigin.z;
    const t = Math.max(0, toX * dx + toY * dy + toZ * dz);

    const closestX = rayOrigin.x + dx * t;
    const rawClosestY = rayOrigin.y + dy * t;
    const closestZ = rayOrigin.z + dz * t;

    const clampedY = Math.min(
      groundY + bodyHeight,
      Math.max(groundY, rawClosestY)
    );
    const ex = pos.x - closestX;
    const ey = clampedY - rawClosestY;
    const ez = pos.z - closestZ;
    const distSq = ex * ex + ey * ey + ez * ez;

    if (
      distSq < bestDistSq ||
      (Math.abs(distSq - bestDistSq) <= 1e-6 && t < bestT)
    ) {
      bestDistSq = distSq;
      bestT = t;
      bestId = agent.id;
    }
  }
  return bestId;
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
  uniform vec3 uLensTint;
  uniform float uLensTintAmount;
  uniform float uLensFade;
  uniform float uOpacity;
  uniform float uStrength;
  uniform float uSketch;
  uniform float uTime;
  uniform float uFeather;
  // Fill (0..1) of the four edge neighbours and four diagonal neighbours.
  // An edge fades only where the neighbour is unowned, so adjacent owned tiles
  // join into one organic painted wash instead of a grid of separate blobs.
  uniform vec2 uNeighborX;
  uniform vec2 uNeighborY;
  uniform vec4 uDiagonal;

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
    // World-locked boundary noise keeps every spatial field continuous across
    // shared tile seams; it only varies the feather width, never lets the wash
    // spill past the mesh border.
    float nU=fbm(vWorldPos.xz*.42+vec2(1.7,4.3));
    float nV=fbm(vWorldPos.xz*.42+vec2(-3.1,2.9));
    float breath=sin(uTime*.35+vWorldPos.x*.05+vWorldPos.z*.04)*.004;
    float featherU=max(.001,uFeather*mix(.6,1.4,nU)+breath);
    float featherV=max(.001,uFeather*mix(.6,1.4,nV)+breath);
    float featherC=max(.001,uFeather*mix(.6,1.4,nU*.5+nV*.5)+breath);

    float fadeL=mix(smoothstep(0.,featherU,vUv.x),1.,clamp(uNeighborX.x,0.,1.));
    float fadeR=mix(smoothstep(0.,featherU,1.-vUv.x),1.,clamp(uNeighborX.y,0.,1.));
    float fadeV0=mix(smoothstep(0.,featherV,vUv.y),1.,clamp(uNeighborY.x,0.,1.));
    float fadeV1=mix(smoothstep(0.,featherV,1.-vUv.y),1.,clamp(uNeighborY.y,0.,1.));

    // Rounded outer corners where diagonal neighbours are unowned.
    float c00=mix(smoothstep(0.,featherC,length(vec2(vUv.x,vUv.y))),1.,clamp(uDiagonal.x,0.,1.));
    float c10=mix(smoothstep(0.,featherC,length(vec2(1.-vUv.x,vUv.y))),1.,clamp(uDiagonal.y,0.,1.));
    float c01=mix(smoothstep(0.,featherC,length(vec2(vUv.x,1.-vUv.y))),1.,clamp(uDiagonal.z,0.,1.));
    float c11=mix(smoothstep(0.,featherC,length(vec2(1.-vUv.x,1.-vUv.y))),1.,clamp(uDiagonal.w,0.,1.));
    float mask=fadeL*fadeR*fadeV0*fadeV1*c00*c10*c01*c11;
    if(mask<=.002)discard;

    float grain=fbm(vWorldPos.xz*1.7+vec2(uTime*.015,0.));
    float breakup=smoothstep(.18,.86,grain);
    // Pooled pigment only along the outer feathered boundary of the territory.
    float pooled=clamp((1.-mask)*mask*4.,0.,1.);
    float density=mask*(.62+.38*breakup);
    float alpha=density*(.78+.22*clamp(uStrength,0.,1.)) * uOpacity;
    if(alpha<.004)discard;

    vec3 pigment=mix(uColor,uRimColor,clamp(pooled*.55,0.,1.));
    float luma=dot(pigment,vec3(.299,.587,.114));
    vec3 sketchPigment=vec3(luma)*.96+vec3(.035);
    pigment=mix(pigment,sketchPigment,clamp(uSketch,0.,1.)*.72);
    pigment*=1.+(breakup-.5)*.10;
    pigment=mix(pigment,uLensTint,clamp(uLensTintAmount,0.,1.));
    alpha*=1.-clamp(uLensFade,0.,1.);
    if(alpha<.004)discard;
    gl_FragColor=vec4(pigment,alpha);
    #include <colorspace_fragment>
  }
`;

export interface TerritoryOverlayOptions extends TerritoryMapOptions {}

export interface TerritoryOverlay {
  readonly group: THREE.Group;
  readonly width: number;
  readonly height: number;
  /** Update tile visuals and optional cartographer lenses. Zero allocations. */
  update(
    simState: TerritoryOverlayState,
    dt: number,
    lenses?: TerritoryLensOptions
  ): void;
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
  const ownerCodes = new Int8Array(tileCount);
  const currentOpacity = new Float32Array(tileCount);
  const currentStrength = new Float32Array(tileCount);
  const currentSketch = new Float32Array(tileCount);
  const currentFill = new Float32Array(tileCount);

  const seasonBlend: SeasonBlend = createSeasonBlend();
  let seasonTarget: VillageSeason = DEFAULT_VILLAGE_SEASON;
  const highWaterTint = new THREE.Color(
    SEASON_TERRITORY_WASH_TINT.high_water.color
  );
  const winterTint = new THREE.Color(SEASON_TERRITORY_WASH_TINT.winter.color);
  const washScratch = new THREE.Color();
  const rimScratch = new THREE.Color();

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
          uLensTint: { value: new THREE.Color("#ffffff") },
          uLensTintAmount: { value: 0 },
          uLensFade: { value: 0 },
          uOpacity: { value: 0 },
          uStrength: { value: 0 },
          uSketch: { value: 0 },
          uTime: { value: 0 },
          uFeather: { value: TERRITORY_WASH_FEATHER },
          uNeighborX: { value: new THREE.Vector2(0, 0) },
          uNeighborY: { value: new THREE.Vector2(0, 0) },
          uDiagonal: { value: new THREE.Vector4(0, 0, 0, 0) },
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

  // --- Cartographer lenses: pooled institution/stance rings + ink mind line ---
  const lensSecretColor = new THREE.Color(MIND_LENS_SECRET_COLOR);
  const lensBoardColor = new THREE.Color(MIND_LENS_BOARD_COLOR);
  const lensKnownColor = new THREE.Color(MIND_LENS_KNOWN_COLOR);

  const lensGroup = new THREE.Group();
  lensGroup.name = "territory-lens-overlay";
  scene.add(lensGroup);

  const institutionRingGeometry = new THREE.RingGeometry(0.68, 0.86, 32);
  institutionRingGeometry.rotateX(-Math.PI / 2);
  const institutionMaterials: Record<
    InstitutionLensKind,
    THREE.MeshBasicMaterial
  > = {
    notice_board: new THREE.MeshBasicMaterial({
      color: INSTITUTION_LENS_COLORS.notice_board,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    town_hall: new THREE.MeshBasicMaterial({
      color: INSTITUTION_LENS_COLORS.town_hall,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    market: new THREE.MeshBasicMaterial({
      color: INSTITUTION_LENS_COLORS.market,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  };
  const institutionMarkerPool = Math.min(Math.max(3, tileCount), 32);
  const institutionMarkers: THREE.Mesh[] = [];
  for (let i = 0; i < institutionMarkerPool; i += 1) {
    const marker = new THREE.Mesh(
      institutionRingGeometry,
      institutionMaterials.notice_board
    );
    marker.name = `territory-institution-marker-${i}`;
    marker.visible = false;
    marker.frustumCulled = false;
    marker.renderOrder = 2;
    marker.userData = { markerIndex: i, kind: null };
    lensGroup.add(marker);
    institutionMarkers.push(marker);
  }

  // Physicalized bias seam tells: rust/charcoal bars for walls and warm gold
  // rings for reconciled gates, visible on the bird's-eye overlay.
  const wallMarkerGeometry = new THREE.PlaneGeometry(0.62, 0.18);
  wallMarkerGeometry.rotateX(-Math.PI / 2);
  const wallMarkerMaterial = new THREE.MeshBasicMaterial({
    color: WALL_LENS_COLOR,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const gateMarkerGeometry = new THREE.RingGeometry(0.16, 0.3, 18);
  gateMarkerGeometry.rotateX(-Math.PI / 2);
  const gateMarkerMaterial = new THREE.MeshBasicMaterial({
    color: GATE_LENS_COLOR,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const wallMarkerPool = Math.min(Math.max(4, tileCount), 32);
  const wallMarkers: THREE.Mesh[] = [];
  for (let i = 0; i < wallMarkerPool; i += 1) {
    const marker = new THREE.Mesh(wallMarkerGeometry, wallMarkerMaterial);
    marker.name = `territory-wall-marker-${i}`;
    marker.visible = false;
    marker.frustumCulled = false;
    marker.renderOrder = 2;
    marker.userData = { markerIndex: i, kind: "wall" };
    lensGroup.add(marker);
    wallMarkers.push(marker);
  }
  const gateMarkerPool = Math.min(Math.max(4, tileCount), 32);
  const gateMarkers: THREE.Mesh[] = [];
  for (let i = 0; i < gateMarkerPool; i += 1) {
    const marker = new THREE.Mesh(gateMarkerGeometry, gateMarkerMaterial);
    marker.name = `territory-gate-marker-${i}`;
    marker.visible = false;
    marker.frustumCulled = false;
    marker.renderOrder = 2;
    marker.userData = { markerIndex: i, kind: "gate" };
    lensGroup.add(marker);
    gateMarkers.push(marker);
  }

  const stanceRingGeometry = new THREE.RingGeometry(0.24, 0.36, 20);
  stanceRingGeometry.rotateX(-Math.PI / 2);
  const stanceMaterials: Record<TrustLensStance, THREE.MeshBasicMaterial> = {
    guarded: new THREE.MeshBasicMaterial({
      color: TRUST_LENS_STANCE_COLORS.guarded,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    cautious: new THREE.MeshBasicMaterial({
      color: TRUST_LENS_STANCE_COLORS.cautious,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    cooperative: new THREE.MeshBasicMaterial({
      color: TRUST_LENS_STANCE_COLORS.cooperative,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  };
  const stanceMarkerPool = 32;
  const stanceMarkers: THREE.Mesh[] = [];
  for (let i = 0; i < stanceMarkerPool; i += 1) {
    const marker = new THREE.Mesh(
      stanceRingGeometry,
      stanceMaterials.cautious
    );
    marker.name = `territory-stance-marker-${i}`;
    marker.visible = false;
    marker.frustumCulled = false;
    marker.renderOrder = 2;
    marker.userData = { markerIndex: i, stance: null, agentId: null };
    lensGroup.add(marker);
    stanceMarkers.push(marker);
  }

  // --- Resource deposit markers: timber / stone / meadow ---
  // Pooled flat discs scaled and faded by remaining richness so depleting
  // tiles shrink back into the meadow and regrowing tiles reappear.
  const resourceMarkerGroup = new THREE.Group();
  resourceMarkerGroup.name = "territory-resource-overlay";
  scene.add(resourceMarkerGroup);

  const resourceMarkerGeometry = new THREE.CircleGeometry(0.3, 18);
  resourceMarkerGeometry.rotateX(-Math.PI / 2);
  const resourceColors: Record<ResourceOverlayKind, THREE.Color> = {
    timber: new THREE.Color(RESOURCE_MARKER_COLORS.timber),
    stone: new THREE.Color(RESOURCE_MARKER_COLORS.stone),
    meadow: new THREE.Color(RESOURCE_MARKER_COLORS.meadow),
  };
  const resourceMarkers: THREE.Mesh<
    THREE.BufferGeometry,
    THREE.MeshBasicMaterial
  >[] = [];
  for (let i = 0; i < tileCount; i += 1) {
    const material = new THREE.MeshBasicMaterial({
      color: resourceColors.timber.getHex(),
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const marker = new THREE.Mesh(resourceMarkerGeometry, material);
    marker.name = `territory-resource-marker-${i}`;
    marker.visible = false;
    marker.frustumCulled = false;
    marker.renderOrder = 2;
    marker.userData = {
      markerIndex: i,
      resource: null,
      resourceAmount: 0,
    };
    resourceMarkerGroup.add(marker);
    resourceMarkers.push(marker);
  }

  const mindLinePositions = new Float32Array(6);
  const mindLineGeometry = new THREE.BufferGeometry();
  const mindLineAttribute = new THREE.BufferAttribute(mindLinePositions, 3);
  mindLineAttribute.setUsage(THREE.DynamicDrawUsage);
  mindLineGeometry.setAttribute("position", mindLineAttribute);
  const mindLineMaterial = new THREE.LineBasicMaterial({
    color: MIND_LENS_LINE_COLOR,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const mindLine = new THREE.Line(mindLineGeometry, mindLineMaterial);
  mindLine.name = "territory-mind-line";
  mindLine.visible = false;
  mindLine.frustumCulled = false;
  mindLine.renderOrder = 2;
  lensGroup.add(mindLine);

  let disposed = false;
  let initialized = false;
  let elapsed = 0;
  let lastTerrainSignature = "";
  let lastTerrainState: VillageWorldState | null = null;

  const sampleWorldHeight = (worldX: number, worldZ: number): number => {
    const state = lastTerrainState;
    if (!state) return 0;
    const gridOffset = ((state.size - 1) * TILE_SIZE) / 2;
    const gx = (worldX + gridOffset) / TILE_SIZE;
    const gz = (worldZ + gridOffset) / TILE_SIZE;
    return sampleTerrainHeight(state, gx, gz);
  };

  const syncTerrain = (state: VillageWorldState): void => {
    if (disposed) return;
    lastTerrainState = state;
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

  const update = (
    simState: TerritoryOverlayState,
    dt: number,
    lenses?: TerritoryLensOptions
  ): void => {
    if (disposed) return;
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    elapsed += safeDt;
    const smooth = initialized ? 1 - Math.exp(-safeDt * 6) : 1;
    const tiles = simState.tiles;
    const simWidth = simState.width;
    const simHeight = simState.height;
    const selectedAgent =
      lenses?.selectedAgentId && simState.agents
        ? simState.agents.find(
            (agent) => agent.id === lenses.selectedAgentId
          ) ?? null
        : null;
    const trustLensEnabled = Boolean(lenses?.trustLensEnabled);

    if (isVillageSeason(simState.season)) {
      seasonTarget = simState.season;
    }
    if (!initialized) {
      seasonBlend.bloom = seasonTarget === "bloom" ? 1 : 0;
      seasonBlend.highWater = seasonTarget === "high_water" ? 1 : 0;
      seasonBlend.winter = seasonTarget === "winter" ? 1 : 0;
    } else {
      stepSeasonBlend(seasonBlend, seasonTarget, safeDt);
    }
    const seasonOpacity = seasonValue(
      seasonBlend,
      SEASON_TERRITORY_WASH_OPACITY
    );
    const highWaterTintMix =
      seasonBlend.highWater * SEASON_TERRITORY_WASH_TINT.high_water.mix;
    const winterTintMix =
      seasonBlend.winter * SEASON_TERRITORY_WASH_TINT.winter.mix;

    const fillAt = (tx: number, ty: number): number => {
      if (tx < 0 || ty < 0 || tx >= width || ty >= height) return 0;
      return currentFill[ty * width + tx]!;
    };

    for (let i = 0; i < tileCount; i += 1) {
      const mesh = meshes[i]!;
      const tx = i % width;
      const ty = Math.floor(i / width);
      let tile: TerritoryOverlayTile | undefined;
      if (tx < simWidth && ty < simHeight) {
        tile = tiles[ty * simWidth + tx];
      }

      let targetOpacity = 0;
      let targetStrength = 0;
      let targetSketch = 1;
      let targetFill = 0;

      if (tile) {
        const owner = tile.owner;
        if (owner !== null) {
          ownerCodes[i] = owner === "west" ? 0 : 1;
        }
        if (owner !== null && tile.strength > 0.001) {
          targetFill = 1;
          targetStrength = clamp01(tile.strength);
          const fogRelief = 1 - clamp01(tile.fogDepth) * 0.16;
          if (tile.strength < TERRITORY_SKETCH_THRESHOLD) {
            // Sketched tile: faint, watered-down pencil tint.
            targetSketch = 1;
            targetOpacity =
              (0.04 + tile.strength * 0.12) * fogRelief * seasonOpacity;
          } else {
            // Colored tile: restrained watercolor pigment that leaves the
            // meadow grass readable underneath.
            targetSketch = 0;
            targetOpacity =
              (0.16 +
                (tile.strength - TERRITORY_SKETCH_THRESHOLD) * 0.22) *
              fogRelief *
              seasonOpacity;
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

      // Agent Mind Lens: wash known tiles by provenance, fade the unknown.
      let lensKnown = false;
      let lensKind: MindLensBeliefKind | null = null;
      let lensFade = 0;
      let lensTintAmount = 0;
      let lensColor: THREE.Color | null = null;
      if (selectedAgent) {
        if (tile) {
          const simIndex = ty * simWidth + tx;
          const belief = selectedAgent.beliefs[simIndex];
          if (belief) {
            lensKnown = true;
            lensKind = mindLensBeliefKind(belief);
            if (lensKind === "secret") {
              lensColor = lensSecretColor;
              lensTintAmount = 0.62;
              targetOpacity = Math.max(targetOpacity, 0.34);
              targetStrength = Math.max(targetStrength, 0.25);
            } else if (lensKind === "board") {
              lensColor = lensBoardColor;
              lensTintAmount = 0.5;
              targetOpacity = Math.max(targetOpacity, 0.28);
              targetStrength = Math.max(targetStrength, 0.25);
            } else {
              lensColor = lensKnownColor;
              lensTintAmount = 0.26;
              targetOpacity =
                targetOpacity > 0.003
                  ? Math.min(0.95, targetOpacity * 1.06)
                  : 0.16;
              targetStrength = Math.max(targetStrength, 0.2);
            }
          } else {
            lensFade = MIND_LENS_FADE;
          }
        } else {
          lensFade = MIND_LENS_FADE;
        }
      }
      mesh.userData.lensKnown = lensKnown;
      mesh.userData.lensKind = lensKind;
      mesh.userData.lensFade = lensFade;
      mesh.userData.lensTintAmount = lensTintAmount;

      mesh.userData.targetOpacity = targetOpacity;

      if (!initialized) {
        currentOpacity[i] = targetOpacity;
        currentStrength[i] = targetStrength;
        currentSketch[i] = targetSketch;
        currentFill[i] = targetFill;
      } else {
        currentOpacity[i] += (targetOpacity - currentOpacity[i]!) * smooth;
        currentStrength[i] += (targetStrength - currentStrength[i]!) * smooth;
        currentSketch[i] += (targetSketch - currentSketch[i]!) * smooth;
        currentFill[i] += (targetFill - currentFill[i]!) * smooth;
      }

      const opacity = currentOpacity[i]!;
      const visible = opacity > 0.003;
      mesh.visible = visible;
      mesh.userData.opacity = opacity;
      mesh.userData.sketch = currentSketch[i]! > 0.5;
    }

    // Pass 2: publish uniforms once neighbour fills are settled this frame.
    for (let i = 0; i < tileCount; i += 1) {
      const mesh = meshes[i]!;
      if (!mesh.visible) continue;
      const material = materials[i]!;
      const tx = i % width;
      const ty = Math.floor(i / width);
      const west = ownerCodes[i] === 0;

      washScratch.copy(west ? westColor : eastColor);
      rimScratch.copy(west ? westRim : eastRim);
      if (seasonBlend.highWater > 1e-4) {
        washScratch.lerp(highWaterTint, highWaterTintMix);
        rimScratch.lerp(highWaterTint, highWaterTintMix);
      }
      if (seasonBlend.winter > 1e-4) {
        washScratch.lerp(winterTint, winterTintMix);
        rimScratch.lerp(winterTint, winterTintMix);
      }

      material.uniforms.uColor!.value.copy(washScratch);
      material.uniforms.uRimColor!.value.copy(rimScratch);
      material.uniforms.uOpacity!.value = currentOpacity[i]!;
      material.uniforms.uStrength!.value = currentStrength[i]!;
      material.uniforms.uSketch!.value = currentSketch[i]!;
      material.uniforms.uTime!.value = elapsed;
      // UV v=0 sits on world +Z (tile ty + 1) after the plane's -X rotation.
      material.uniforms.uNeighborX!.value.set(
        fillAt(tx - 1, ty),
        fillAt(tx + 1, ty)
      );
      material.uniforms.uNeighborY!.value.set(
        fillAt(tx, ty + 1),
        fillAt(tx, ty - 1)
      );
      material.uniforms.uDiagonal!.value.set(
        fillAt(tx - 1, ty + 1),
        fillAt(tx + 1, ty + 1),
        fillAt(tx - 1, ty - 1),
        fillAt(tx + 1, ty - 1)
      );
      const lensTintAmount = mesh.userData.lensTintAmount as number;
      const lensFade = mesh.userData.lensFade as number;
      const lensKind = mesh.userData.lensKind as MindLensBeliefKind | null;
      if (lensKind === "secret") {
        material.uniforms.uLensTint!.value.copy(lensSecretColor);
        material.uniforms.uLensTintAmount!.value = lensTintAmount;
      } else if (lensKind === "board") {
        material.uniforms.uLensTint!.value.copy(lensBoardColor);
        material.uniforms.uLensTintAmount!.value = lensTintAmount;
      } else if (lensKind === "known") {
        material.uniforms.uLensTint!.value.copy(lensKnownColor);
        material.uniforms.uLensTintAmount!.value = lensTintAmount;
      } else {
        material.uniforms.uLensTintAmount!.value = 0;
      }
      material.uniforms.uLensFade!.value = lensFade;
    }

    // Agent Mind Lens: clean ink line from the agent to its current target.
    if (selectedAgent) {
      const dims = {
        worldSize,
        width: simWidth,
        height: simHeight,
      };
      const start = worldSimAgentWorldPosition(
        selectedAgent.x,
        selectedAgent.y,
        dims
      );
      const end = territoryTileCenterWorld(
        selectedAgent.targetX,
        selectedAgent.targetY,
        dims
      );
      const length = Math.hypot(end.x - start.x, end.z - start.z);
      if (length > 0.05) {
        mindLinePositions[0] = start.x;
        mindLinePositions[1] = sampleWorldHeight(start.x, start.z) + 0.18;
        mindLinePositions[2] = start.z;
        mindLinePositions[3] = end.x;
        mindLinePositions[4] = sampleWorldHeight(end.x, end.z) + 0.18;
        mindLinePositions[5] = end.z;
        mindLineAttribute.needsUpdate = true;
        mindLine.visible = true;
      } else {
        mindLine.visible = false;
      }
    } else {
      mindLine.visible = false;
    }

    // Gossip & Trust Lens: institution rings and stance-colored agent rings.
    let institutionCount = 0;
    if (trustLensEnabled) {
      for (
        let idx = 0;
        idx < tiles.length && institutionCount < institutionMarkers.length;
        idx += 1
      ) {
        const tile = tiles[idx];
        const building = tile?.building;
        if (
          building !== "notice_board" &&
          building !== "town_hall" &&
          building !== "market"
        ) {
          continue;
        }
        const tx = idx % simWidth;
        const ty = Math.floor(idx / simWidth);
        const center = territoryTileCenterWorld(tx, ty, {
          worldSize,
          width: simWidth,
          height: simHeight,
        });
        const marker = institutionMarkers[institutionCount]!;
        marker.material = institutionMaterials[building];
        marker.position.set(
          center.x,
          sampleWorldHeight(center.x, center.z) + 0.16,
          center.z
        );
        marker.visible = true;
        marker.userData.kind = building;
        institutionCount += 1;
      }
    }
    for (let i = 0; i < institutionMarkers.length; i += 1) {
      if (i < institutionCount) continue;
      const marker = institutionMarkers[i]!;
      marker.visible = false;
      marker.userData.kind = null;
    }

    // Physicalized bias seam tells: subtle wall bars and gate rings always
    // read on the bird's-eye overlay so spatial bias stays legible.
    let wallCount = 0;
    let gateCount = 0;
    for (let idx = 0; idx < tiles.length; idx += 1) {
      const tile = tiles[idx];
      const building = tile?.building;
      if (building !== "wall" && building !== "gate") continue;
      if (building === "wall") {
        if (wallCount >= wallMarkers.length) continue;
        const tx = idx % simWidth;
        const ty = Math.floor(idx / simWidth);
        const center = territoryTileCenterWorld(tx, ty, {
          worldSize,
          width: simWidth,
          height: simHeight,
        });
        const marker = wallMarkers[wallCount]!;
        marker.position.set(
          center.x,
          sampleWorldHeight(center.x, center.z) + 0.13,
          center.z
        );
        marker.visible = true;
        marker.userData.kind = "wall";
        wallCount += 1;
      } else {
        if (gateCount >= gateMarkers.length) continue;
        const tx = idx % simWidth;
        const ty = Math.floor(idx / simWidth);
        const center = territoryTileCenterWorld(tx, ty, {
          worldSize,
          width: simWidth,
          height: simHeight,
        });
        const marker = gateMarkers[gateCount]!;
        marker.position.set(
          center.x,
          sampleWorldHeight(center.x, center.z) + 0.13,
          center.z
        );
        marker.visible = true;
        marker.userData.kind = "gate";
        gateCount += 1;
      }
    }
    for (let i = 0; i < wallMarkers.length; i += 1) {
      if (i < wallCount) continue;
      const marker = wallMarkers[i]!;
      marker.visible = false;
      marker.userData.kind = null;
    }
    for (let i = 0; i < gateMarkers.length; i += 1) {
      if (i < gateCount) continue;
      const marker = gateMarkers[i]!;
      marker.visible = false;
      marker.userData.kind = null;
    }

    // Resource deposits: timber, stone and meadow scale/fade with richness.
    // Water is part of the terrain wash and draws no resource marker.
    let resourceCount = 0;
    for (let idx = 0; idx < tiles.length; idx += 1) {
      const tile = tiles[idx];
      const resource = tile?.resource;
      if (
        resource !== "timber" &&
        resource !== "stone" &&
        resource !== "meadow"
      ) {
        continue;
      }
      if (resourceCount >= resourceMarkers.length) continue;
      const amount = clamp01(tile?.resourceAmount ?? 1);
      const marker = resourceMarkers[resourceCount]!;
      const tx = idx % simWidth;
      const ty = Math.floor(idx / simWidth);
      const center = territoryTileCenterWorld(tx, ty, {
        worldSize,
        width: simWidth,
        height: simHeight,
      });
      const active = amount > RESOURCE_MARKER_MIN_AMOUNT;
      marker.visible = active;
      marker.userData.resource = resource;
      marker.userData.resourceAmount = amount;
      if (active) {
        const scale = 0.4 + amount * 0.75;
        marker.position.set(
          center.x,
          sampleWorldHeight(center.x, center.z) + 0.115,
          center.z
        );
        marker.scale.setScalar(scale);
        marker.material.color.copy(resourceColors[resource]);
        marker.material.opacity = 0.18 + amount * 0.52;
      }
      resourceCount += 1;
    }
    for (let i = 0; i < resourceMarkers.length; i += 1) {
      if (i < resourceCount) continue;
      const marker = resourceMarkers[i]!;
      marker.visible = false;
      marker.userData.resource = null;
      marker.userData.resourceAmount = 0;
    }

    let stanceCount = 0;
    if (trustLensEnabled && simState.agents) {
      for (
        let i = 0;
        i < simState.agents.length && i < stanceMarkers.length;
        i += 1
      ) {
        const agent = simState.agents[i]!;
        const pos = worldSimAgentWorldPosition(agent.x, agent.y, {
          worldSize,
          width: simWidth,
          height: simHeight,
        });
        const stance = classifyOutgroupTrust(agent.outgroupTrust);
        const marker = stanceMarkers[stanceCount]!;
        marker.material = stanceMaterials[stance];
        marker.position.set(
          pos.x,
          sampleWorldHeight(pos.x, pos.z) + 0.14,
          pos.z
        );
        marker.visible = true;
        marker.userData.stance = stance;
        marker.userData.agentId = agent.id;
        stanceCount += 1;
      }
    }
    for (let i = 0; i < stanceMarkers.length; i += 1) {
      if (i < stanceCount) continue;
      const marker = stanceMarkers[i]!;
      marker.visible = false;
      marker.userData.stance = null;
      marker.userData.agentId = null;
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
    scene.remove(lensGroup);
    scene.remove(resourceMarkerGroup);
    for (let i = 0; i < meshes.length; i += 1) {
      meshes[i]!.visible = false;
    }
    for (let i = 0; i < geometries.length; i += 1) {
      geometries[i]!.dispose();
    }
    for (let i = 0; i < materials.length; i += 1) {
      materials[i]!.dispose();
    }
    for (let i = 0; i < institutionMarkers.length; i += 1) {
      institutionMarkers[i]!.visible = false;
    }
    for (let i = 0; i < stanceMarkers.length; i += 1) {
      stanceMarkers[i]!.visible = false;
    }
    for (let i = 0; i < wallMarkers.length; i += 1) {
      wallMarkers[i]!.visible = false;
    }
    for (let i = 0; i < gateMarkers.length; i += 1) {
      gateMarkers[i]!.visible = false;
    }
    for (let i = 0; i < resourceMarkers.length; i += 1) {
      const marker = resourceMarkers[i]!;
      marker.visible = false;
      marker.material.dispose();
    }
    mindLine.visible = false;
    institutionRingGeometry.dispose();
    wallMarkerGeometry.dispose();
    gateMarkerGeometry.dispose();
    stanceRingGeometry.dispose();
    resourceMarkerGeometry.dispose();
    mindLineGeometry.dispose();
    mindLineMaterial.dispose();
    wallMarkerMaterial.dispose();
    gateMarkerMaterial.dispose();
    for (const material of Object.values(institutionMaterials)) {
      material.dispose();
    }
    for (const material of Object.values(stanceMaterials)) {
      material.dispose();
    }
    lensGroup.clear();
    resourceMarkerGroup.clear();
    institutionMarkers.length = 0;
    wallMarkers.length = 0;
    gateMarkers.length = 0;
    stanceMarkers.length = 0;
    resourceMarkers.length = 0;
    group.clear();
    geometries.length = 0;
    materials.length = 0;
    meshes.length = 0;
  };

  return { group, width, height, update, reset, syncTerrain, dispose };
}

/** Alias matching the other village-engine layer factories. */
export const createTerritoryOverlayLayer = createTerritoryOverlay;
