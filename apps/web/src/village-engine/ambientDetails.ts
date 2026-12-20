/**
 * Pooled ambient details for the clean watercolor village engine: darting
 * brook fish, riverbank frogs, passing V-formation bird flocks, lantern moths
 * circling warm buildings, and a 48-slot ring buffer of material-specific
 * ground footprints left behind by moving actors.
 *
 * Plain Three.js, zero React. Every geometry, material, and instance pool is
 * allocated once (or on world rebuild) and disposed together in `dispose()`.
 * Per-frame updates avoid allocations.
 */

import * as THREE from "three";

import { TILE_SIZE, gridToWorld, sampleTerrainHeight } from "./buildings";
import { resolveWorld, type VillagePlan } from "./resolve";
import {
  coordKey,
  type TerrainKind,
  type VillageWorld,
  type VillageWorldState,
} from "./world";

/** Bounded pools shared across the whole scene. */
export const AMBIENT_FISH_POOL = 12;
export const AMBIENT_FROG_POOL = 8;
export const AMBIENT_FLOCK_MAX = 3;
export const AMBIENT_BIRDS_PER_FLOCK = 5;
export const AMBIENT_BIRD_POOL = AMBIENT_FLOCK_MAX * AMBIENT_BIRDS_PER_FLOCK;
export const AMBIENT_MOTH_POOL = 16;
export const MAX_FOOTPRINTS = 48;
export const MOTION_POSE_FPS = 12;

export const AMBIENT_FISH_COLOR = "#34586a";
export const AMBIENT_FROG_COLOR = "#6f8c56";
export const AMBIENT_BIRD_COLOR = "#3f3a36";
export const AMBIENT_MOTH_COLOR = "#ffe3a4";
export const FOOTPRINT_MUD_COLOR = "#5a4636";
export const FOOTPRINT_GRASS_COLOR = "#6f8254";
export const FOOTPRINT_COBBLE_COLOR = "#b8aa96";

const FISH_SURFACE_Y = -0.038;
const BRIDGE_DECK_Y = 0.16;
const FROG_HOP_WINDOW = 0.26;
const FLOCK_DUTY = 0.62;
const FLOCK_SPACING_BACK = 0.46;
const FLOCK_SPACING_SIDE = 0.36;
const FOOTPRINT_STEP_DISTANCE = 0.36;
const FOOTPRINT_SIDE_OFFSET = 0.052;
const FOOTPRINT_FADE_START = 0.55;
const FOOTPRINT_GROUND_LIFT = 0.02;
const AGENT_TRACK_POOL = 64;
const TAU = Math.PI * 2;

const CARDINAL_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const clamp01 = (value: number): number =>
  value <= 0 ? 0 : value >= 1 ? 1 : Number.isFinite(value) ? value : 0;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function onTwos(
  seconds: number,
  phase = 0,
  fps: number = MOTION_POSE_FPS
): number {
  const safeFps = fps > 0 ? fps : MOTION_POSE_FPS;
  const safeTime = Number.isFinite(seconds) ? seconds : 0;
  return Math.floor(safeTime * safeFps + phase) / safeFps;
}

// --- Footprint materials, ring buffer & fade curve -------------------------

export type FootprintSurface = "mud" | "grass" | "cobble";

export interface FootprintSurfaceStyle {
  readonly surface: FootprintSurface;
  readonly colorHex: string;
  /** Seconds before the decal has completely faded. */
  readonly lifetime: number;
  readonly opacity: number;
  readonly scale: number;
  readonly wet: boolean;
}

const MUD_STYLE: FootprintSurfaceStyle = Object.freeze({
  surface: "mud",
  colorHex: FOOTPRINT_MUD_COLOR,
  lifetime: 8.5,
  opacity: 0.5,
  scale: 1.16,
  wet: true,
});

const GRASS_STYLE: FootprintSurfaceStyle = Object.freeze({
  surface: "grass",
  colorHex: FOOTPRINT_GRASS_COLOR,
  lifetime: 4.2,
  opacity: 0.34,
  scale: 1.0,
  wet: false,
});

const COBBLE_STYLE: FootprintSurfaceStyle = Object.freeze({
  surface: "cobble",
  colorHex: FOOTPRINT_COBBLE_COLOR,
  lifetime: 2.1,
  opacity: 0.3,
  scale: 0.92,
  wet: false,
});

/**
 * Classifies a cell into its watercolor footprint material. Paths read as dry
 * cobble/dust, cells near water or sandy banks as damp umber mud, and dry
 * meadow/hill as soft pressed grass. Returns a frozen style constant so
 * callers allocate nothing.
 */
export function classifyFootprintSurface(
  terrain: TerrainKind,
  hasPath: boolean,
  nearWater: boolean
): FootprintSurfaceStyle {
  if (hasPath) return COBBLE_STYLE;
  if (terrain === "water" || terrain === "bank" || nearWater) return MUD_STYLE;
  return GRASS_STYLE;
}

export interface FootprintSpawn {
  x: number;
  y: number;
  z: number;
  yaw: number;
  terrain: TerrainKind;
  hasPath: boolean;
  nearWater: boolean;
  bornAt: number;
  scale?: number;
  side?: 1 | -1;
}

export interface FootprintSlot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  surface: FootprintSurface;
  colorHex: string;
  bornAt: number;
  lifetime: number;
  baseOpacity: number;
  scale: number;
  side: 1 | -1;
  seed: number;
  generation: number;
}

export interface FootprintBuffer {
  readonly max: number;
  readonly slots: FootprintSlot[];
  cursor: number;
  count: number;
  pushes: number;
}

function createFootprintSlot(): FootprintSlot {
  return {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    surface: "grass",
    colorHex: FOOTPRINT_GRASS_COLOR,
    bornAt: -Infinity,
    lifetime: 0,
    baseOpacity: 0,
    scale: 1,
    side: 1,
    seed: 0,
    generation: 0,
  };
}

export function createFootprintBuffer(
  max: number = MAX_FOOTPRINTS
): FootprintBuffer {
  const capacity = Math.max(
    1,
    Math.min(
      MAX_FOOTPRINTS,
      Number.isFinite(max) ? Math.floor(max) : MAX_FOOTPRINTS
    )
  );
  return {
    max: capacity,
    slots: Array.from({ length: capacity }, createFootprintSlot),
    cursor: 0,
    count: 0,
    pushes: 0,
  };
}

/**
 * Writes a footprint into the next ring-buffer slot (evicting the oldest slot
 * when full) and returns that reused slot. Performs zero allocation.
 */
export function pushFootprint(
  buffer: FootprintBuffer,
  spawn: FootprintSpawn
): FootprintSlot {
  const style = classifyFootprintSurface(
    spawn.terrain,
    spawn.hasPath,
    spawn.nearWater
  );
  const slot = buffer.slots[buffer.cursor]!;
  buffer.cursor += 1;
  if (buffer.cursor >= buffer.max) buffer.cursor = 0;
  buffer.pushes += 1;
  if (buffer.count < buffer.max) buffer.count += 1;

  const x = Number.isFinite(spawn.x) ? spawn.x : 0;
  const y = Number.isFinite(spawn.y) ? spawn.y : 0;
  const z = Number.isFinite(spawn.z) ? spawn.z : 0;
  const yaw = Number.isFinite(spawn.yaw) ? spawn.yaw : 0;
  const bornAt = Number.isFinite(spawn.bornAt) ? spawn.bornAt : 0;
  const scale =
    spawn.scale !== undefined &&
    Number.isFinite(spawn.scale) &&
    spawn.scale > 0
      ? spawn.scale
      : 1;

  slot.x = x;
  slot.y = y;
  slot.z = z;
  slot.yaw = yaw;
  slot.surface = style.surface;
  slot.colorHex = style.colorHex;
  slot.bornAt = bornAt;
  slot.lifetime = style.lifetime;
  slot.baseOpacity = style.opacity;
  slot.scale = style.scale * scale;
  slot.side = spawn.side === -1 ? -1 : 1;
  slot.generation = buffer.pushes;
  const hash =
    Math.sin(x * 12.9898 + z * 78.233 + buffer.pushes * 37.719) * 43758.5453;
  slot.seed = hash - Math.floor(hash);
  return slot;
}

/**
 * Pure fade curve for one footprint decal at simulation `time`: full base
 * opacity until `FOOTPRINT_FADE_START`, then a smooth fade to zero at
 * `lifetime`. Expired, unborn, and non-finite samples return 0.
 */
export function footprintOpacity(slot: FootprintSlot, time: number): number {
  if (!Number.isFinite(time) || slot.lifetime <= 0) return 0;
  const age = time - slot.bornAt;
  if (!Number.isFinite(age) || age < 0) return 0;
  if (age >= slot.lifetime) return 0;
  const fadeStart = slot.lifetime * FOOTPRINT_FADE_START;
  if (age <= fadeStart) return slot.baseOpacity;
  const t = (age - fadeStart) / (slot.lifetime - fadeStart);
  const fade = 1 - t * t * (3 - 2 * t);
  return slot.baseOpacity * fade;
}

// --- Fish & flock motion helpers -------------------------------------------

export interface FishOrbit {
  centerX: number;
  centerZ: number;
  depth: number;
  radiusX: number;
  radiusZ: number;
  speed: number;
  phase: number;
  dartPhase: number;
  scale: number;
}

export interface FishPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scaleX: number;
  scaleZ: number;
}

/**
 * Advances one darting fish orbit into `out` without allocating. Output stays
 * inside the orbit ellipse around `(centerX, centerZ)`.
 */
export function stepFishOrbit(
  orbit: FishOrbit,
  time: number,
  dampness: number,
  out: FishPose
): FishPose {
  const wet = clamp01(dampness);
  const safeTime = Number.isFinite(time) ? time : 0;
  const t = safeTime * orbit.speed * (0.75 + wet * 0.55);
  const angle = orbit.phase + t;
  const dart = 0.5 + 0.5 * Math.sin(t * 2.35 + orbit.dartPhase);
  const dartBoost = dart * dart;
  const rx = orbit.radiusX * (0.62 + dartBoost * 0.38);
  const rz = orbit.radiusZ * (0.7 + (1 - dart) * 0.3);
  out.x = orbit.centerX + Math.cos(angle) * rx;
  out.y = orbit.depth + Math.sin(angle * 2 + orbit.dartPhase) * 0.012;
  out.z = orbit.centerZ + Math.sin(angle) * rz;
  out.yaw = Math.atan2(-Math.sin(angle) * rx, Math.cos(angle) * rz);
  out.scaleX = orbit.scale * (0.86 + dartBoost * 0.3);
  out.scaleZ = orbit.scale * (0.92 + dart * 0.16);
  return out;
}

export interface FlockFlightConfig {
  seed: number;
  /** Seconds for one full pass + hidden gap. */
  period?: number;
  /** World-space span across the sky. */
  span?: number;
  /** Base sky height. */
  altitude?: number;
  reducedMotion?: boolean;
}

export interface FlockPose {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** 0..1 wing extension, stepped on twos at 12 fps. */
  wing: number;
  scale: number;
}

const fract = (value: number): number => value - Math.floor(value);

/**
 * Computes one bird's pose within a periodic V-formation pass. The lead bird
 * (`birdIndex = 0`) leads the V; following birds alternate left/right behind
 * it. Wingbeats step on twos at `MOTION_POSE_FPS` (12 fps), and the whole
 * pass repeats every `period` seconds. Writes into `out` with zero allocation.
 */
export function stepFlockFlight(
  elapsed: number,
  flockIndex: number,
  birdIndex: number,
  config: FlockFlightConfig,
  out: FlockPose
): FlockPose {
  const period =
    config.period !== undefined && config.period > 0 ? config.period : 19;
  const seed = Number.isFinite(config.seed) ? config.seed : 1;
  const span =
    config.span !== undefined && config.span > 0 ? config.span : 20;
  const altitude =
    config.altitude !== undefined && Number.isFinite(config.altitude)
      ? config.altitude
      : 3.2;
  const reduced = Boolean(config.reducedMotion);
  const time = Number.isFinite(elapsed) ? elapsed : 0;
  const safeFlock = Number.isFinite(flockIndex)
    ? Math.max(0, Math.floor(flockIndex))
    : 0;
  const safeBird = Number.isFinite(birdIndex)
    ? Math.max(0, Math.floor(birdIndex))
    : 0;

  const phase = fract(seed * 0.137 + safeFlock * 0.37);
  const raw = reduced
    ? 0.16 + fract(safeFlock * 0.19 + seed * 0.07) * 0.24
    : fract(time / period + phase + safeFlock * 0.27);

  if (raw >= FLOCK_DUTY) {
    out.active = false;
    out.x = 0;
    out.y = 0;
    out.z = 0;
    out.yaw = 0;
    out.wing = 0;
    out.scale = 0;
    return out;
  }

  const pass = raw / FLOCK_DUTY;
  const dir = safeFlock % 2 === 0 ? 1 : -1;
  const leadX = dir * (pass * 2 - 1) * (span * 0.5 + 1.2);
  const zCenter = (safeFlock % 3) * 1.15 - 1.15;
  const curvePhase = pass * Math.PI * 1.15 + phase * Math.PI * 2;
  const leadZ = zCenter + Math.sin(curvePhase) * 1.55;
  const leadY =
    altitude +
    Math.sin(pass * Math.PI) * 0.42 +
    Math.sin(pass * Math.PI * 3 + seed) * 0.08;

  const slopeX = dir * (span + 2.4);
  const slopeZ = Math.cos(curvePhase) * Math.PI * 1.15 * 1.55;
  const yaw = Math.atan2(slopeX, slopeZ);

  const pair = Math.ceil(safeBird / 2);
  const side = safeBird % 2 === 1 ? 1 : -1;
  const back = safeBird <= 0 ? 0 : pair * FLOCK_SPACING_BACK;
  const lateral = safeBird <= 0 ? 0 : side * pair * FLOCK_SPACING_SIDE;

  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);

  out.active = true;
  out.x = leadX - fx * back + rx * lateral;
  out.y = leadY - (safeBird <= 0 ? 0 : pair * 0.015);
  out.z = leadZ - fz * back + rz * lateral;
  out.yaw = yaw;
  const beatTime = reduced
    ? 0
    : onTwos(time, safeFlock * 0.37 + safeBird * 0.21, MOTION_POSE_FPS);
  out.wing = reduced
    ? 0.55
    : 0.5 +
      0.5 *
        Math.sin(beatTime * Math.PI * 2 * 1.35 + safeBird * 0.4);
  out.scale = safeBird === 0 ? 1.05 : 0.88;
  return out;
}

// --- Shared Three.js resources ---------------------------------------------

function createTriangleGeometry(positions: readonly number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function createFishGeometry(): THREE.BufferGeometry {
  return createTriangleGeometry([
    // sleek diamond body
    0, 0, 0.12, -0.055, 0, 0.02, 0, 0, -0.05,
    0, 0, 0.12, 0, 0, -0.05, 0.055, 0, 0.02,
    // forked tail
    -0.05, 0, -0.052, 0, 0, -0.105, 0.05, 0, -0.052,
  ]);
}

function createBirdGeometry(): THREE.BufferGeometry {
  return createTriangleGeometry([
    // body
    0, 0, 0.13, -0.045, 0, 0, 0, 0, -0.12,
    0, 0, 0.13, 0, 0, -0.12, 0.045, 0, 0,
    // left wing
    -0.02, 0, 0.04, -0.36, 0.025, -0.05, -0.04, 0, -0.06,
    // right wing
    0.02, 0, 0.04, 0.04, 0, -0.06, 0.36, 0.025, -0.05,
  ]);
}

function createMothGeometry(): THREE.BufferGeometry {
  return createTriangleGeometry([
    0, 0, 0.01, -0.06, 0.004, 0.035, -0.03, 0, 0.055,
    0, 0, 0.01, 0.03, 0, 0.055, 0.06, 0.004, 0.035,
  ]);
}

export interface AmbientLifeResources {
  fishGeometry: THREE.BufferGeometry;
  frogGeometry: THREE.BufferGeometry;
  birdGeometry: THREE.BufferGeometry;
  mothGeometry: THREE.BufferGeometry;
  fishMaterial: THREE.MeshBasicMaterial;
  frogMaterial: THREE.MeshBasicMaterial;
  birdMaterial: THREE.MeshBasicMaterial;
  mothMaterial: THREE.MeshBasicMaterial;
  dispose: () => void;
}

/** Shared geometries/materials for every ambient-life pool in one scene. */
export function createAmbientLifeResources(): AmbientLifeResources {
  const fishGeometry = createFishGeometry();
  const frogGeometry = new THREE.SphereGeometry(0.042, 6, 4);
  frogGeometry.scale(1.15, 0.74, 0.95);
  const birdGeometry = createBirdGeometry();
  const mothGeometry = createMothGeometry();

  const fishMaterial = new THREE.MeshBasicMaterial({
    color: AMBIENT_FISH_COLOR,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const frogMaterial = new THREE.MeshBasicMaterial({
    color: AMBIENT_FROG_COLOR,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });
  const birdMaterial = new THREE.MeshBasicMaterial({
    color: AMBIENT_BIRD_COLOR,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mothMaterial = new THREE.MeshBasicMaterial({
    color: AMBIENT_MOTH_COLOR,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const geometries: THREE.BufferGeometry[] = [
    fishGeometry,
    frogGeometry,
    birdGeometry,
    mothGeometry,
  ];
  const materials: THREE.MeshBasicMaterial[] = [
    fishMaterial,
    frogMaterial,
    birdMaterial,
    mothMaterial,
  ];
  let disposed = false;

  return {
    fishGeometry,
    frogGeometry,
    birdGeometry,
    mothGeometry,
    fishMaterial,
    frogMaterial,
    birdMaterial,
    mothMaterial,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (let i = 0; i < geometries.length; i += 1) geometries[i]!.dispose();
      for (let i = 0; i < materials.length; i += 1) materials[i]!.dispose();
    },
  };
}

export interface FootprintResources {
  geometry: THREE.PlaneGeometry;
  materials: THREE.MeshBasicMaterial[];
  dispose: () => void;
}

/**
 * One shared ground quad + a pooled set of soft transparent materials. Each
 * slot owns its material so per-decal opacity can fade independently while
 * sharing a single geometry.
 */
export function createFootprintResources(
  max: number = MAX_FOOTPRINTS
): FootprintResources {
  const capacity = Math.max(
    1,
    Math.min(
      MAX_FOOTPRINTS,
      Number.isFinite(max) ? Math.floor(max) : MAX_FOOTPRINTS
    )
  );
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const materials = Array.from(
    { length: capacity },
    () =>
      new THREE.MeshBasicMaterial({
        color: FOOTPRINT_GRASS_COLOR,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        side: THREE.DoubleSide,
      })
  );
  let disposed = false;
  return {
    geometry,
    materials,
    dispose() {
      if (disposed) return;
      disposed = true;
      geometry.dispose();
      for (let i = 0; i < materials.length; i += 1) materials[i]!.dispose();
    },
  };
}

// --- Scene layer ------------------------------------------------------------

export type AmbientWorldSource = VillageWorldState | VillageWorld;

export interface AmbientActor {
  /** Stable identity used to track stride distance across frames. */
  id?: string | number;
  x: number;
  y?: number;
  z: number;
  heading?: number;
  /** Optional footprint size multiplier (e.g. species scale). */
  scale?: number;
}

export interface AmbientDetails {
  update(
    dt: number,
    elapsed: number,
    duskFactor: number,
    actors?: readonly AmbientActor[]
  ): void;
  rebuild(world: AmbientWorldSource): void;
  dispose(): void;
}

interface AnchorPoint {
  x: number;
  z: number;
}

interface FrogSpotSpec {
  x: number;
  y: number;
  z: number;
  axisX: number;
  axisZ: number;
  heading: number;
  patrol: number;
  phase: number;
  period: number;
  scale: number;
}

interface MothOrbitSpec {
  centerX: number;
  centerY: number;
  centerZ: number;
  radius: number;
  speed: number;
  phase: number;
  bobAmp: number;
  bobPhase: number;
  scale: number;
}

interface AmbientLayout {
  state: VillageWorldState;
  size: number;
  offset: number;
  pathGrid: Uint8Array;
  nearWaterGrid: Uint8Array;
  fishOrbits: FishOrbit[];
  frogSpots: FrogSpotSpec[];
  flockConfigs: FlockFlightConfig[];
  mothOrbits: MothOrbitSpec[];
}

interface AgentTrack {
  lastX: number;
  lastZ: number;
  accum: number;
  side: 1 | -1;
}

function readWorldState(source: AmbientWorldSource): VillageWorldState {
  if ("getState" in source && typeof source.getState === "function") {
    return source.getState();
  }
  return source as VillageWorldState;
}

function buildLayout(state: VillageWorldState): AmbientLayout {
  const size = state.size;
  const plan: VillagePlan = resolveWorld(state);
  const offset = ((size - 1) * TILE_SIZE) / 2;

  const pathGrid = new Uint8Array(size * size);
  for (let i = 0; i < plan.paths.length; i += 1) {
    const path = plan.paths[i]!;
    if (path.x < 0 || path.z < 0 || path.x >= size || path.z >= size) continue;
    pathGrid[path.z * size + path.x] = 1;
  }

  const nearWaterGrid = new Uint8Array(size * size);
  for (let z = 0; z < size; z += 1) {
    const row = state.terrain[z];
    if (!row) continue;
    for (let x = 0; x < size; x += 1) {
      const cell = row[x];
      if (!cell) continue;
      const index = z * size + x;
      let nearWater = cell.kind === "bank";
      if (!nearWater && cell.kind !== "water") {
        for (let n = 0; n < CARDINAL_OFFSETS.length; n += 1) {
          const step = CARDINAL_OFFSETS[n]!;
          const nx = x + step[0];
          const nz = z + step[1];
          if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
          if (state.terrain[nz]?.[nx]?.kind === "water") {
            nearWater = true;
            break;
          }
        }
      }
      nearWaterGrid[index] = nearWater ? 1 : 0;
    }
  }

  const brookSpots: AnchorPoint[] = [];
  const bankSpots: AnchorPoint[] = [];
  let landCells = 0;
  for (let z = 0; z < size; z += 1) {
    const row = state.terrain[z];
    if (!row) continue;
    for (let x = 0; x < size; x += 1) {
      const cell = row[x];
      if (!cell) continue;
      if (cell.kind !== "water") landCells += 1;
      const key = coordKey(x, z);
      const height = state.heights.get(key) ?? 0;

      if (cell.kind === "water" && height <= 0) {
        const position = gridToWorld(x, z, size, cell.elevation);
        brookSpots.push({ x: position[0], z: position[2] });
      } else if (cell.kind === "bank" && height === 0) {
        if (pathGrid[z * size + x] === 1) continue;
        let adjacentWater = false;
        for (let n = 0; n < CARDINAL_OFFSETS.length; n += 1) {
          const step = CARDINAL_OFFSETS[n]!;
          const nx = x + step[0];
          const nz = z + step[1];
          if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
          if (state.terrain[nz]?.[nx]?.kind === "water") {
            adjacentWater = true;
            break;
          }
        }
        if (!adjacentWater) continue;
        const position = gridToWorld(x, z, size, cell.elevation);
        bankSpots.push({ x: position[0], z: position[2] });
      }
    }
  }

  const warmSpots: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i < plan.buildings.length; i += 1) {
    const building = plan.buildings[i]!;
    if (building.kind === "bridge") continue;
    const center = gridToWorld(
      building.x,
      building.z,
      size,
      building.baseElevation
    );
    const tx = center[0] + Math.cos(building.facing) * 0.42 * TILE_SIZE;
    const tz = center[2] + Math.sin(building.facing) * 0.42 * TILE_SIZE;
    const sampleGx = (tx + offset) / TILE_SIZE;
    const sampleGz = (tz + offset) / TILE_SIZE;
    const localGround = sampleTerrainHeight(state, sampleGx, sampleGz);
    const baseY = localGround + 0.52 + Math.min(building.height, 3) * 0.16;
    warmSpots.push({ x: tx, y: baseY, z: tz });
  }

  const rand = mulberry32(((state.seed ^ 0x9e3779b9) + 4177) >>> 0);

  const fishCount =
    brookSpots.length === 0
      ? 0
      : Math.min(
          AMBIENT_FISH_POOL,
          Math.max(1, Math.round(1.5 + Math.sqrt(brookSpots.length) * 1.6))
        );
  const fishOrbits: FishOrbit[] = [];
  for (let i = 0; i < fishCount; i += 1) {
    const anchor =
      brookSpots[
        Math.min(
          brookSpots.length - 1,
          Math.floor(((i + 0.5) * brookSpots.length) / fishCount)
        )
      ] ?? brookSpots[i % brookSpots.length]!;
    const angle = rand() * TAU;
    const jitter = 0.02 + rand() * 0.05;
    fishOrbits.push({
      centerX: anchor.x + Math.cos(angle) * jitter,
      centerZ: anchor.z + Math.sin(angle) * jitter,
      depth: FISH_SURFACE_Y + (rand() - 0.5) * 0.006,
      radiusX: 0.1 + rand() * 0.09,
      radiusZ: 0.08 + rand() * 0.07,
      speed: 0.62 + rand() * 0.5,
      phase: rand() * TAU,
      dartPhase: rand() * TAU,
      scale: 0.78 + rand() * 0.34,
    });
  }

  const frogCount =
    bankSpots.length === 0
      ? 0
      : Math.min(
          AMBIENT_FROG_POOL,
          Math.max(1, Math.round(1 + bankSpots.length * 0.25))
        );
  const frogSpots: FrogSpotSpec[] = [];
  for (let i = 0; i < frogCount; i += 1) {
    const anchor =
      bankSpots[
        Math.min(
          bankSpots.length - 1,
          Math.floor(((i + 0.5) * bankSpots.length) / frogCount)
        )
      ] ?? bankSpots[i % bankSpots.length]!;
    const angle = rand() * TAU;
    const x = anchor.x + Math.cos(angle) * 0.16;
    const z = anchor.z + Math.sin(angle) * 0.16;
    const heading = rand() * TAU;
    const sampleGx = (x + offset) / TILE_SIZE;
    const sampleGz = (z + offset) / TILE_SIZE;
    frogSpots.push({
      x,
      z,
      y: sampleTerrainHeight(state, sampleGx, sampleGz),
      axisX: Math.sin(heading),
      axisZ: Math.cos(heading),
      heading,
      patrol: 0.08 + rand() * 0.08,
      phase: rand(),
      period: 3.4 + rand() * 2.8,
      scale: 0.78 + rand() * 0.34,
    });
  }

  const mothOrbits: MothOrbitSpec[] = [];
  if (warmSpots.length > 0) {
    for (let i = 0; i < AMBIENT_MOTH_POOL; i += 1) {
      const spot =
        warmSpots[
          Math.min(
            warmSpots.length - 1,
            Math.floor(((i + 0.5) * warmSpots.length) / AMBIENT_MOTH_POOL)
          )
        ] ?? warmSpots[i % warmSpots.length]!;
      mothOrbits.push({
        centerX: spot.x + (rand() - 0.5) * 0.12,
        centerZ: spot.z + (rand() - 0.5) * 0.12,
        centerY: spot.y + (rand() - 0.5) * 0.08,
        radius: 0.16 + rand() * 0.24,
        speed: 0.72 + rand() * 0.72,
        phase: rand() * TAU,
        bobAmp: 0.035 + rand() * 0.045,
        bobPhase: rand() * TAU,
        scale: 0.78 + rand() * 0.36,
      });
    }
  }

  const flockCount =
    landCells < 4
      ? 0
      : Math.min(AMBIENT_FLOCK_MAX, 1 + Math.floor((landCells - 4) / 18));
  const span = size * TILE_SIZE + 5;
  const flockConfigs: FlockFlightConfig[] = [];
  for (let i = 0; i < flockCount; i += 1) {
    flockConfigs.push({
      seed: state.seed * 0.37 + i * 1.31 + 3,
      period: 17 + i * 3.5,
      span,
      altitude: 3.05 + i * 0.34,
    });
  }

  return {
    state,
    size,
    offset,
    pathGrid,
    nearWaterGrid,
    fishOrbits,
    frogSpots,
    flockConfigs,
    mothOrbits,
  };
}

export function createAmbientDetails(
  scene: THREE.Object3D,
  worldSource: AmbientWorldSource
): AmbientDetails {
  const group = new THREE.Group();
  group.name = "village-ambient-details";
  scene.add(group);

  const fishRoot = new THREE.Group();
  fishRoot.name = "ambient-brook-fish";
  const frogRoot = new THREE.Group();
  frogRoot.name = "ambient-bank-frogs";
  const birdRoot = new THREE.Group();
  birdRoot.name = "ambient-bird-flocks";
  const mothRoot = new THREE.Group();
  mothRoot.name = "ambient-lantern-moths";
  const footprintRoot = new THREE.Group();
  footprintRoot.name = "ambient-footprints";
  group.add(fishRoot, frogRoot, birdRoot, mothRoot, footprintRoot);

  const resources = createAmbientLifeResources();
  const footprintResources = createFootprintResources(MAX_FOOTPRINTS);

  const fishMesh = new THREE.InstancedMesh(
    resources.fishGeometry,
    resources.fishMaterial,
    AMBIENT_FISH_POOL
  );
  fishMesh.name = "ambient-fish-mesh";
  fishMesh.count = 0;
  fishMesh.frustumCulled = false;
  fishMesh.renderOrder = 2;
  fishMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  fishRoot.add(fishMesh);

  const frogMesh = new THREE.InstancedMesh(
    resources.frogGeometry,
    resources.frogMaterial,
    AMBIENT_FROG_POOL
  );
  frogMesh.name = "ambient-frog-mesh";
  frogMesh.count = 0;
  frogMesh.frustumCulled = false;
  frogMesh.renderOrder = 3;
  frogMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  frogRoot.add(frogMesh);

  const birdMesh = new THREE.InstancedMesh(
    resources.birdGeometry,
    resources.birdMaterial,
    AMBIENT_BIRD_POOL
  );
  birdMesh.name = "ambient-bird-mesh";
  birdMesh.count = 0;
  birdMesh.frustumCulled = false;
  birdMesh.renderOrder = 4;
  birdMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  birdRoot.add(birdMesh);

  const mothMesh = new THREE.InstancedMesh(
    resources.mothGeometry,
    resources.mothMaterial,
    AMBIENT_MOTH_POOL
  );
  mothMesh.name = "ambient-moth-mesh";
  mothMesh.count = 0;
  mothMesh.frustumCulled = false;
  mothMesh.renderOrder = 4;
  mothMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mothRoot.add(mothMesh);

  const footprintMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < MAX_FOOTPRINTS; i += 1) {
    const mesh = new THREE.Mesh(
      footprintResources.geometry,
      footprintResources.materials[i]!
    );
    mesh.name = `ambient-footprint-${i}`;
    mesh.visible = false;
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    footprintRoot.add(mesh);
    footprintMeshes.push(mesh);
  }

  const footprintBuffer = createFootprintBuffer(MAX_FOOTPRINTS);
  const renderedGeneration = new Int32Array(MAX_FOOTPRINTS);
  const palette = {
    mud: new THREE.Color(FOOTPRINT_MUD_COLOR),
    grass: new THREE.Color(FOOTPRINT_GRASS_COLOR),
    cobble: new THREE.Color(FOOTPRINT_COBBLE_COLOR),
  };
  const tracks = new Map<string | number, AgentTrack>();
  const trackPool: AgentTrack[] = Array.from(
    { length: AGENT_TRACK_POOL },
    () => ({ lastX: 0, lastZ: 0, accum: 0, side: 1 as 1 | -1 })
  );
  let trackPoolCursor = 0;
  const spawnScratch: FootprintSpawn = {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    terrain: "meadow",
    hasPath: false,
    nearWater: false,
    bornAt: 0,
    scale: 1,
    side: 1,
  };
  const dummy = new THREE.Object3D();
  const fishScratch: FishPose = {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    scaleX: 1,
    scaleZ: 1,
  };
  const birdScratch: FlockPose = {
    active: false,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    wing: 0,
    scale: 0,
  };

  let layout: AmbientLayout | null = null;
  let disposed = false;

  const rebuild = (nextWorld: AmbientWorldSource): void => {
    if (disposed) return;
    layout = buildLayout(readWorldState(nextWorld));

    footprintBuffer.cursor = 0;
    footprintBuffer.count = 0;
    footprintBuffer.pushes = 0;
    for (let i = 0; i < MAX_FOOTPRINTS; i += 1) {
      const slot = footprintBuffer.slots[i]!;
      slot.bornAt = -Infinity;
      slot.lifetime = 0;
      slot.generation = 0;
      renderedGeneration[i] = 0;
      const mesh = footprintMeshes[i]!;
      mesh.visible = false;
      footprintResources.materials[i]!.opacity = 0;
    }
    tracks.clear();
    trackPoolCursor = 0;

    fishMesh.count = 0;
    frogMesh.count = 0;
    birdMesh.count = 0;
    mothMesh.count = 0;
  };

  const update = (
    _dt: number,
    elapsed: number,
    duskFactor: number,
    actors?: readonly AmbientActor[]
  ): void => {
    if (disposed || !layout) return;
    const time = Number.isFinite(elapsed) ? elapsed : 0;
    const dusk = clamp01(duskFactor);

    // Brook fish darting beneath water tiles.
    const fishOrbits = layout.fishOrbits;
    const fishCount = fishOrbits.length;
    fishMesh.count = fishCount;
    for (let i = 0; i < fishCount; i += 1) {
      stepFishOrbit(fishOrbits[i]!, time, dusk * 0.25, fishScratch);
      dummy.position.set(fishScratch.x, fishScratch.y, fishScratch.z);
      dummy.rotation.set(0, fishScratch.yaw, 0);
      dummy.scale.set(fishScratch.scaleX, 1, fishScratch.scaleZ);
      dummy.updateMatrix();
      fishMesh.setMatrixAt(i, dummy.matrix);
    }
    if (fishCount > 0) fishMesh.instanceMatrix.needsUpdate = true;

    // Riverbank frogs hopping subtly near water-adjacent bank tiles.
    const frogSpots = layout.frogSpots;
    const frogCount = frogSpots.length;
    frogMesh.count = frogCount;
    for (let i = 0; i < frogCount; i += 1) {
      const spot = frogSpots[i]!;
      const cyclePos = time / spot.period + spot.phase;
      const trip = Math.floor(cyclePos);
      const cycle = cyclePos - trip;
      const hopU = cycle < FROG_HOP_WINDOW ? cycle / FROG_HOP_WINDOW : 1;
      const eased = hopU * hopU * (3 - 2 * hopU);
      const dir = trip % 2 === 0 ? 1 : -1;
      const from = -spot.patrol * dir;
      const to = spot.patrol * dir;
      const along = from + (to - from) * eased;
      const hopArc = hopU < 1 ? Math.sin(hopU * Math.PI) : 0;
      const x = spot.x + spot.axisX * along;
      const z = spot.z + spot.axisZ * along;
      const y = spot.y + 0.02 + hopArc * 0.07;
      const yaw = spot.heading + (dir < 0 ? Math.PI : 0);
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(
        spot.scale * (1 - hopArc * 0.08),
        spot.scale * (0.82 + hopArc * 0.26),
        spot.scale
      );
      dummy.updateMatrix();
      frogMesh.setMatrixAt(i, dummy.matrix);
    }
    if (frogCount > 0) frogMesh.instanceMatrix.needsUpdate = true;

    // Passing V-formation bird flocks with stepped 12 fps wingbeats.
    const flockConfigs = layout.flockConfigs;
    const birdCount = flockConfigs.length * AMBIENT_BIRDS_PER_FLOCK;
    birdMesh.count = birdCount;
    for (let i = 0; i < birdCount; i += 1) {
      const flockIndex = Math.floor(i / AMBIENT_BIRDS_PER_FLOCK);
      const birdIndex = i - flockIndex * AMBIENT_BIRDS_PER_FLOCK;
      const config = flockConfigs[flockIndex]!;
      stepFlockFlight(time, flockIndex, birdIndex, config, birdScratch);
      if (!birdScratch.active) {
        dummy.position.set(0, 0, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0, 0, 0);
      } else {
        dummy.position.set(birdScratch.x, birdScratch.y, birdScratch.z);
        dummy.rotation.set(0, birdScratch.yaw, 0);
        dummy.scale.set(
          birdScratch.scale * (0.58 + birdScratch.wing * 0.62),
          birdScratch.scale,
          birdScratch.scale
        );
      }
      dummy.updateMatrix();
      birdMesh.setMatrixAt(i, dummy.matrix);
    }
    if (birdCount > 0) birdMesh.instanceMatrix.needsUpdate = true;

    // Lantern moths: more numerous, faster, and brighter as dusk rises.
    const mothOrbits = layout.mothOrbits;
    const totalMoths = mothOrbits.length;
    let activeMoths = 0;
    if (totalMoths > 0) {
      const baseMoths = Math.min(totalMoths, 2);
      activeMoths = Math.min(
        totalMoths,
        Math.max(1, Math.round(baseMoths + (totalMoths - baseMoths) * dusk))
      );
    }
    mothMesh.count = activeMoths;
    resources.mothMaterial.opacity = 0.34 + dusk * 0.56;
    const mothSpeed = 0.55 + dusk * 1.0;
    for (let i = 0; i < activeMoths; i += 1) {
      const orbit = mothOrbits[i]!;
      const angle = orbit.phase + time * orbit.speed * mothSpeed;
      const x =
        orbit.centerX +
        Math.cos(angle) * orbit.radius +
        Math.sin(angle * 2.1 + orbit.phase) * 0.045;
      const z =
        orbit.centerZ +
        Math.sin(angle) * orbit.radius +
        Math.cos(angle * 1.7 + orbit.bobPhase) * 0.038;
      const y =
        orbit.centerY + Math.sin(angle * 2.3 + orbit.bobPhase) * orbit.bobAmp;
      const yaw = angle + Math.PI * 0.5;
      const flap =
        0.55 +
        0.45 * Math.abs(Math.sin(time * (7.4 + dusk * 4) + orbit.phase * 3));
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(
        orbit.scale * flap,
        orbit.scale,
        orbit.scale * 0.86
      );
      dummy.updateMatrix();
      mothMesh.setMatrixAt(i, dummy.matrix);
    }
    if (activeMoths > 0) mothMesh.instanceMatrix.needsUpdate = true;

    // Material-specific footprints from moving actors.
    const state = layout.state;
    const size = layout.size;
    const offset = layout.offset;
    const pathGrid = layout.pathGrid;
    const nearWaterGrid = layout.nearWaterGrid;

    if (actors) {
      for (let actorIndex = 0; actorIndex < actors.length; actorIndex += 1) {
        const actor = actors[actorIndex]!;
        if (!actor) continue;
        const ax = Number.isFinite(actor.x) ? actor.x : 0;
        const az = Number.isFinite(actor.z) ? actor.z : 0;
        const key = actor.id !== undefined ? actor.id : -1 - actorIndex;
        let track = tracks.get(key);
        if (!track) {
          if (trackPoolCursor >= trackPool.length) continue;
          track = trackPool[trackPoolCursor]!;
          trackPoolCursor += 1;
          track.lastX = ax;
          track.lastZ = az;
          track.accum = 0;
          track.side = 1;
          tracks.set(key, track);
          continue;
        }

        const dx = ax - track.lastX;
        const dz = az - track.lastZ;
        const distSq = dx * dx + dz * dz;
        if (!Number.isFinite(distSq) || distSq > 2.25) {
          track.lastX = ax;
          track.lastZ = az;
          track.accum = 0;
          continue;
        }
        if (distSq < 1e-8) continue;
        const dist = Math.sqrt(distSq);
        track.lastX = ax;
        track.lastZ = az;
        track.accum += dist;
        let spawned = 0;
        const ux = dx / dist;
        const uz = dz / dist;
        while (
          track.accum >= FOOTPRINT_STEP_DISTANCE &&
          spawned < 2
        ) {
          track.accum -= FOOTPRINT_STEP_DISTANCE;
          spawned += 1;
          const side = track.side;
          track.side = side === 1 ? -1 : 1;
          const px = ax + -uz * FOOTPRINT_SIDE_OFFSET * side;
          const pz = az + ux * FOOTPRINT_SIDE_OFFSET * side;
          const gx = Math.round((px + offset) / TILE_SIZE);
          const gz = Math.round((pz + offset) / TILE_SIZE);
          if (gx < 0 || gz < 0 || gx >= size || gz >= size) continue;
          const cell = state.terrain[gz]?.[gx];
          if (!cell) continue;
          const cellIndex = gz * size + gx;
          const hasPath = pathGrid[cellIndex] === 1;
          if (cell.kind === "water" && !hasPath) continue;
          const nearWater = nearWaterGrid[cellIndex] === 1;

          // Sample the exact rendered terrain surface (same continuous
          // heightfield as the mesh and critter feet) at the footprint point.
          let ground: number;
          if (cell.kind === "water") {
            ground = BRIDGE_DECK_Y;
          } else {
            const sx = Math.min(
              Math.max((px + offset) / TILE_SIZE, 0),
              size - 1
            );
            const sz = Math.min(
              Math.max((pz + offset) / TILE_SIZE, 0),
              size - 1
            );
            ground = sampleTerrainHeight(state, sx, sz);
          }

          const actorScale =
            actor.scale !== undefined &&
            Number.isFinite(actor.scale) &&
            actor.scale > 0
              ? actor.scale
              : 1;
          spawnScratch.x = px;
          spawnScratch.y = ground + FOOTPRINT_GROUND_LIFT;
          spawnScratch.z = pz;
          spawnScratch.yaw =
            actor.heading !== undefined && Number.isFinite(actor.heading)
              ? actor.heading
              : Math.atan2(ux, uz);
          spawnScratch.terrain = cell.kind;
          spawnScratch.hasPath = hasPath;
          spawnScratch.nearWater = nearWater;
          spawnScratch.bornAt = time;
          spawnScratch.scale = actorScale;
          spawnScratch.side = side;
          pushFootprint(footprintBuffer, spawnScratch);
        }
      }
    }

    for (let i = 0; i < MAX_FOOTPRINTS; i += 1) {
      const slot = footprintBuffer.slots[i]!;
      const mesh = footprintMeshes[i]!;
      const opacity = footprintOpacity(slot, time);
      if (opacity <= 0.001) {
        if (mesh.visible) mesh.visible = false;
        continue;
      }
      const material = footprintResources.materials[i]!;
      if (renderedGeneration[i] !== slot.generation) {
        renderedGeneration[i] = slot.generation;
        material.color.copy(palette[slot.surface]);
      }
      mesh.visible = true;
      material.opacity = opacity;
      mesh.position.set(slot.x, slot.y, slot.z);
      mesh.rotation.y = slot.yaw + slot.side * 0.07;
      const spread =
        0.9 + 0.1 * (opacity / Math.max(0.001, slot.baseOpacity));
      mesh.scale.set(
        0.09 * slot.scale * spread,
        1,
        0.17 * slot.scale * spread
      );
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    group.removeFromParent();
    resources.dispose();
    footprintResources.dispose();
    fishMesh.dispose();
    frogMesh.dispose();
    birdMesh.dispose();
    mothMesh.dispose();
    footprintMeshes.length = 0;
    tracks.clear();
    fishRoot.clear();
    frogRoot.clear();
    birdRoot.clear();
    mothRoot.clear();
    footprintRoot.clear();
    group.clear();
    layout = null;
  };

  rebuild(worldSource);

  return { update, rebuild, dispose };
}
