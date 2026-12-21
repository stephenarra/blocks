/**
 * Pooled ambient details for the clean watercolor village engine: darting
 * brook fish, riverbank frogs, passing V-formation bird flocks, and lantern
 * moths circling warm buildings.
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
export const MOTION_POSE_FPS = 12;

export const AMBIENT_FISH_COLOR = "#34586a";
export const AMBIENT_FROG_COLOR = "#6f8c56";
export const AMBIENT_BIRD_COLOR = "#3f3a36";
export const AMBIENT_MOTH_COLOR = "#ffe3a4";

const FISH_SURFACE_Y = -0.038;
const FROG_HOP_WINDOW = 0.26;
const FLOCK_DUTY = 0.62;
const FLOCK_SPACING_BACK = 0.46;
const FLOCK_SPACING_SIDE = 0.36;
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

// --- Scene layer ------------------------------------------------------------

export type AmbientWorldSource = VillageWorldState | VillageWorld;

export interface AmbientDetails {
  update(dt: number, elapsed: number, duskFactor: number): void;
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
  fishOrbits: FishOrbit[];
  frogSpots: FrogSpotSpec[];
  flockConfigs: FlockFlightConfig[];
  mothOrbits: MothOrbitSpec[];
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
  group.add(fishRoot, frogRoot, birdRoot, mothRoot);

  const resources = createAmbientLifeResources();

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

    fishMesh.count = 0;
    frogMesh.count = 0;
    birdMesh.count = 0;
    mothMesh.count = 0;
  };

  const update = (
    _dt: number,
    elapsed: number,
    duskFactor: number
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
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    group.removeFromParent();
    resources.dispose();
    fishMesh.dispose();
    frogMesh.dispose();
    birdMesh.dispose();
    mothMesh.dispose();
    fishRoot.clear();
    frogRoot.clear();
    birdRoot.clear();
    mothRoot.clear();
    group.clear();
    layout = null;
  };

  rebuild(worldSource);

  return { update, rebuild, dispose };
}
