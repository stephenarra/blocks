/**
 * Procedural watercolor village meshes: island terrain, ink-and-wash
 * buildings, wildflower gardens and soft cobble paths.
 *
 * Everything is generated from the deterministic world state + resolved plan,
 * so a fresh seed rebuilds the island, while incremental edits simply sync the
 * affected buildings / gardens / paths.
 */

import * as THREE from "three";

import { mulberry32 } from "./rng";
import { mergeStaticGroup, mergeStaticRoots } from "./batch";
import {
  BUILDING_DEFINITIONS,
  composeBuilding,
  compositionHasAttachment,
  type BuildingComposition,
  type BuildingLiveBuilderId,
} from "./buildingRegistry";
import {
  resolvePlaceBackdrop,
  villageBackdropSignature,
} from "./villageEnvironment";
import { createVillageMaterialKit } from "./kit";
import { createHalfTimberHouse } from "./halfTimberHouse";
import {
  collectVillagePaintMarks,
  createPaintMarkLayer,
  createPaintMarkQuery,
  type PaintMarkLayer,
  type WillowMarkSite,
} from "./paintMarks";
import { PAINTED_PALETTE, mixPaintedHex } from "./palette";
import { villageSeaBob, VILLAGE_WATER_PLANE_Y } from "./sea";
import {
  createWashMaterial,
  SEPIA_INK_COLOR,
  washUniforms,
} from "./paint";
import type { WashMaterialOptions } from "./paint";
import type {
  BuildingKind,
  PathCell,
  ResolvedBuilding,
  ResolvedGarden,
  VillagePlan,
} from "./resolve";
import {
  DEFAULT_VILLAGE_SEASON,
  SEASON_SWAY_SCALE,
  SEASON_TERRAIN_TINT,
  SEASON_WATER_FLOW_SPEED,
  SEASON_WATER_OPACITY_OFFSET,
  SEASON_WATER_TINT,
  createSeasonBlend,
  seasonValue,
  stepSeasonBlend,
  type SeasonBlend,
  type VillageSeason,
} from "./seasonVisuals";
import {
  createInkEdges,
  createInkStrokeMaterial,
  createSketchBox,
  createSketchCylinder,
  createSketchPlank,
  createSketchRoof,
  wobbleGeometry,
} from "./sketchGeometry";
import {
  blendWearWithCharm,
  defaultCharmBounds,
  resolveBuildingCharm,
} from "./buildings/procedural/proceduralCharm";
import { appendBakeryTradeSilhouette } from "./buildings/procedural/proceduralBakeryDressing";
import {
  appendBakeryShopfront,
  appendBakeryStand,
} from "./buildings/procedural/proceduralBakeryTiers";
import {
  appendBoathouseShed,
  appendBoathouseShipyard,
  appendBoathouseSlip,
} from "./buildings/procedural/proceduralBoathouseTiers";
import {
  appendChapelHall,
  appendChapelShrine,
  appendChapelSteeple,
} from "./buildings/procedural/proceduralChapelTiers";
import {
  appendKilnBottle,
  appendKilnBrick,
  appendKilnPit,
} from "./buildings/procedural/proceduralKilnTiers";
import {
  appendMarketCart,
  appendMarketHall,
  appendMarketStall,
} from "./buildings/procedural/proceduralMarketTiers";
import {
  appendMillGranary,
  appendMillGreat,
  appendMillWatermill,
} from "./buildings/procedural/proceduralMillTiers";
import {
  appendSmokehouseRack,
  appendSmokehouseShed,
  appendSmokehouseTower,
} from "./buildings/procedural/proceduralSmokehouseTiers";
import {
  appendTowerLighthouseCap,
  appendTowerWatchPost,
  appendTowerWatchtower,
} from "./buildings/procedural/proceduralTowerTiers";
import {
  appendWindmillGrand,
  appendWindmillPost,
  appendWindmillTower,
} from "./buildings/procedural/proceduralWindmillTiers";
import {
  appendWorkshopBay,
  appendWorkshopForge,
  appendWorkshopStand,
  WORKSHOP_FORGE_SMOKE_ORIGIN,
} from "./buildings/procedural/proceduralWorkshopTiers";
import {
  appendGatehouseArch,
  appendGatehouseBarrier,
  appendGatehouseKeep,
} from "./buildings/procedural/proceduralGatehouseTiers";
import {
  appendGreenhouseBed,
  appendGreenhouseConservatory,
  appendGreenhouseGlass,
} from "./buildings/procedural/proceduralGreenhouseTiers";
import {
  appendObservatoryDome,
  appendObservatorySundial,
  appendObservatoryTower,
} from "./buildings/procedural/proceduralObservatoryTiers";
import {
  appendTownHallClocktower,
  appendTownHallGuildhall,
  appendTownHallPost,
} from "./buildings/procedural/proceduralTownHallTiers";
import {
  appendWeaverDyeShed,
  appendWeaverGuild,
  appendWeaverLoom,
} from "./buildings/procedural/proceduralWeaverTiers";
import {
  appendWellBathhouse,
  appendWellHouse,
  appendWellStone,
} from "./buildings/procedural/proceduralWellTiers";
import { appendProceduralCharmDressing } from "./buildings/procedural/proceduralCharmDressing";
import {
  buildCivicFromRecipe,
  type ProceduralCivicDeps,
} from "./buildings/procedural/proceduralCivicCompose";
import { tickProceduralSway, type ProceduralSwayPiece } from "./buildings/procedural/proceduralSway";
import {
  mountGableRoof,
  type GableRoofCraftOptions,
} from "./gableRoofAssembly";
import { dispatchRecipeSockets } from "./buildings/procedural/proceduralSocketDispatch";
import {
  HARBOR_BAKERY_RECIPE,
  HARBOR_BOATHOUSE_RECIPE,
  HARBOR_KILN_RECIPE,
  HARBOR_MILL_RECIPE,
  HARBOR_SMOKEHOUSE_RECIPE,
  HARBOR_TOWER_RECIPE,
  HARBOR_WORKSHOP_RECIPE,
} from "./buildings/procedural/proceduralRecipe";
import {
  addRubbleAndOvergrowth,
  addScaffolding,
  addWearDressing,
  createFireOverlay,
} from "./stateParts";
import type {
  BuildingLifecycleState,
  BuildingWear,
  FireOverlayInstance,
  StateBounds,
} from "./stateParts";
import { markVillageShadowProxy } from "./shadowProxy";
import { createVillageTextures } from "./textures";
import {
  NEUTRAL_LIVING_PAINT_EFFECTS,
  applyLivingPaintUniforms,
  createLiveVisualState,
  resolveLiveVisualState,
  type LiveVisualState,
  type LiveVisualStateInput,
} from "./visualContract";
import type {
  TerrainCell,
  TerrainKind,
  VillageWorldState,
} from "./world";

import {
  MEADOW_CELL_HEIGHT,
  SHORE_SAMPLE_RADIUS_SQ,
  SHORE_SAMPLE_SIGMA,
  TERRAIN_MESH_SEGMENTS_PER_TILE,
  TERRAIN_SAMPLE_RADIUS,
  TERRAIN_SAMPLE_SIGMA,
  TILE_SIZE,
  createTerrainHeightSampler,
  evaluateTerrainVertexHeight,
  getTerrainHeightField,
  gridToWorld,
  sampleTerrainHeight,
  sampleTerrainHeightFromField,
  sampleTerrainMeshVertexHeight,
  terrainCellHeight,
  terrainPhase,
  terrainProfileFor,
  warpHorizontal,
  type TerrainHeightSampler,
} from "./terrainHeight";

export {
  TILE_SIZE,
  TERRAIN_MESH_SEGMENTS_PER_TILE,
  sampleTerrainMeshVertexHeight,
  createTerrainHeightSampler,
  sampleTerrainHeight,
  gridToWorld,
  type TerrainHeightSampler,
};

type VillageWorldStateWithTrees = VillageWorldState & {
  trees?: Set<string>;
};

const WATER_PLANE_Y = VILLAGE_WATER_PLANE_Y;
const WATER_PLANE_OPACITY = 0.86;
/** Mixed painted-water wash used as the brook surface base pigment. */
const WATER_WASH_COLOR = mixPaintedHex(
  PAINTED_PALETTE.water.lit,
  PAINTED_PALETTE.water.shade,
  0.5
);
/** Water-coverage iso-value matching the rendered water plane's land crossing. */
const SHORE_FOAM_COVERAGE = 0.45;

interface ShoreContourPoint {
  x: number;
  z: number;
}

/**
 * Marching-squares iso-contour over the terrain water-coverage lattice.
 * Returns world-space polylines so shoreline foam hugs the same smooth painted
 * bank curve the sculpted terrain renders instead of raw cell edges.
 */
function extractShoreContours(
  values: Float32Array,
  cols: number,
  threshold: number,
  originWorld: number,
  step: number
): Array<Array<ShoreContourPoint>> {
  const rows = cols;
  const edgePoint = new Map<number, ShoreContourPoint>();
  const segments: Array<readonly [number, number]> = [];
  const pointForEdge = (edgeId: number): ShoreContourPoint => {
    const cached = edgePoint.get(edgeId);
    if (cached) return cached;
    const horizontal = (edgeId & 1) === 0;
    const idx = horizontal ? edgeId / 2 : (edgeId - 1) / 2;
    const k = idx % cols;
    const j = Math.floor(idx / cols);
    const va = values[j * cols + k] ?? 0;
    const vb = horizontal
      ? (values[j * cols + k + 1] ?? va)
      : (values[(j + 1) * cols + k] ?? va);
    const denom = vb - va;
    const t = Math.abs(denom) > 1e-6 ? (threshold - va) / denom : 0.5;
    const point: ShoreContourPoint = horizontal
      ? {
          x: originWorld + (k + t) * step,
          z: originWorld + j * step,
        }
      : {
          x: originWorld + k * step,
          z: originWorld + (j + t) * step,
        };
    edgePoint.set(edgeId, point);
    return point;
  };
  const horizontalEdge = (k: number, j: number): number => (j * cols + k) * 2;
  const verticalEdge = (k: number, j: number): number =>
    (j * cols + k) * 2 + 1;

  for (let j = 0; j < rows - 1; j += 1) {
    for (let k = 0; k < cols - 1; k += 1) {
      const va = values[j * cols + k]!;
      const vb = values[j * cols + k + 1]!;
      const vc = values[(j + 1) * cols + k + 1]!;
      const vd = values[(j + 1) * cols + k]!;
      const mask =
        (va > threshold ? 1 : 0) |
        (vb > threshold ? 2 : 0) |
        (vc > threshold ? 4 : 0) |
        (vd > threshold ? 8 : 0);
      if (mask === 0 || mask === 15) continue;
      const top = horizontalEdge(k, j);
      const bottom = horizontalEdge(k, j + 1);
      const left = verticalEdge(k, j);
      const right = verticalEdge(k + 1, j);
      switch (mask) {
        case 1:
        case 14:
          segments.push([top, left]);
          break;
        case 2:
        case 13:
          segments.push([top, right]);
          break;
        case 3:
        case 12:
          segments.push([left, right]);
          break;
        case 4:
        case 11:
          segments.push([right, bottom]);
          break;
        case 6:
        case 9:
          segments.push([top, bottom]);
          break;
        case 7:
        case 8:
          segments.push([left, bottom]);
          break;
        case 5:
          segments.push([top, right], [left, bottom]);
          break;
        case 10:
          segments.push([top, left], [right, bottom]);
          break;
        default:
          break;
      }
    }
  }

  const adjacency = new Map<number, number[]>();
  for (let s = 0; s < segments.length; s += 1) {
    const [a, b] = segments[s]!;
    const aList = adjacency.get(a);
    if (aList) aList.push(s);
    else adjacency.set(a, [s]);
    const bList = adjacency.get(b);
    if (bList) bList.push(s);
    else adjacency.set(b, [s]);
  }
  const visited = new Uint8Array(segments.length);
  const polylines: Array<Array<ShoreContourPoint>> = [];
  const edgeList = (edge: number): number[] => adjacency.get(edge) ?? [];
  for (let start = 0; start < segments.length; start += 1) {
    if (visited[start]) continue;
    visited[start] = 1;
    const firstSeg = segments[start]!;
    const chain: number[] = [firstSeg[0], firstSeg[1]];
    let cursor = firstSeg[1];
    for (;;) {
      let nextSeg = -1;
      for (const candidate of edgeList(cursor)) {
        if (!visited[candidate]) {
          nextSeg = candidate;
          break;
        }
      }
      if (nextSeg < 0) break;
      visited[nextSeg] = 1;
      const [sa, sb] = segments[nextSeg]!;
      cursor = sa === cursor ? sb : sa;
      chain.push(cursor);
    }
    cursor = firstSeg[0];
    for (;;) {
      let nextSeg = -1;
      for (const candidate of edgeList(cursor)) {
        if (!visited[candidate]) {
          nextSeg = candidate;
          break;
        }
      }
      if (nextSeg < 0) break;
      visited[nextSeg] = 1;
      const [sa, sb] = segments[nextSeg]!;
      cursor = sa === cursor ? sb : sa;
      chain.unshift(cursor);
    }
    if (chain.length >= 2) {
      polylines.push(chain.map((edge) => pointForEdge(edge)));
    }
  }
  return polylines;
}

/** Where structures / trees sit on the sculpted surface (bridges at water level). */
function structureHeightAt(
  state: VillageWorldState,
  x: number,
  z: number,
  sampleHeight: TerrainHeightSampler = (gx, gz) =>
    sampleTerrainHeight(state, gx, gz)
): number {
  const cell = state.terrain[z]?.[x];
  if (!cell) return 0;
  if (cell.kind === "water") return 0;
  return sampleHeight(x, z);
}

function terrainSignature(state: VillageWorldState): string {
  const size = state.size;
  let signature = `${villageBackdropSignature(resolvePlaceBackdrop(state))}:${state.seed}:${size}:`;
  for (let z = 0; z < size; z += 1) {
    const row = state.terrain[z];
    for (let x = 0; x < size; x += 1) {
      const cell = row?.[x];
      signature += cell ? `${cell.kind}${cell.elevation}` : "-";
    }
  }
  const trees = (state as VillageWorldStateWithTrees).trees;
  if (trees && trees.size > 0) {
    signature += `|t:${[...trees].sort().join(";")}`;
  }
  return signature;
}

interface GridWorldPoint {
  x: number;
  y: number;
  z: number;
}

function gridPoint(
  x: number,
  z: number,
  size: number,
  elevation = 0
): GridWorldPoint {
  const [wx, wy, wz] = gridToWorld(x, z, size, elevation);
  return { x: wx, y: wy, z: wz };
}

export interface SimBuildingVisual {
  lifecycle: BuildingLifecycleState;
  wear?: BuildingWear;
  season?: VillageSeason;
  /** Optional continuous living-paint inputs (normalized 0..1). */
  prosperity?: number;
  tension?: number;
  moisture?: number;
  cold?: number;
}

export interface VillageMeshLayer {
  group: THREE.Group;
  sync(world: VillageWorldState, plan: VillagePlan): void;
  /** Applies live village lifecycle/wear overrides keyed by `"x,z"` cell. */
  setSimBuildingVisuals(
    visuals: ReadonlyMap<string, SimBuildingVisual> | null
  ): void;
  /** Eases the terrain/foliage/water season treatment toward sim season. */
  setSeason(season: VillageSeason): void;
  /** On-demand snapshot of the resolved living-paint visual state. */
  getLiveVisualState(): LiveVisualState;
  update(
    dt: number,
    elapsed: number,
    dusk: boolean,
    cameraDistance?: number
  ): void;
  dispose(): void;
}

const POP_DURATION = 0.3;

const normalizedWear = (value: number | undefined): number =>
  Number.isFinite(value)
    ? Math.min(1, Math.max(0, value as number))
    : 0;

/**
 * Deterministic 32-bit spatial hash for a grid cell + world seed + salt.
 * Uses a Murmur3-style finalizer so nearby cells/seeds decorrelate cleanly.
 */
function hashCellInt(x: number, z: number, seed: number, salt = 0): number {
  let h =
    Math.imul((x | 0) + 0x9e3779b9, 0x85ebca6b) ^
    Math.imul((z | 0) + 0x7f4a7c15, 0xc2b2ae35) ^
    Math.imul((seed | 0) + 0x165667b1, 0x27d4eb2f) ^
    Math.imul((salt | 0) + 0x3c6ef372, 0x9e3779b1);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Uniform deterministic pseudo-random value in [0, 1) for one cell. */
function hashCell(x: number, z: number, seed: number, salt = 0): number {
  return hashCellInt(x, z, seed, salt) / 4294967296;
}

/** Smooth value-noise sample in [0, 1] for organic watercolor ground washes. */
function terrainWashNoise(
  x: number,
  z: number,
  seed: number,
  salt: number
): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hashCell(ix, iz, seed, salt);
  const b = hashCell(ix + 1, iz, seed, salt);
  const c = hashCell(ix, iz + 1, seed, salt);
  const d = hashCell(ix + 1, iz + 1, seed, salt);
  return (a * (1 - ux) + b * ux) * (1 - uz) + (c * (1 - ux) + d * ux) * uz;
}

/** Multi-octave organic fbm used for meadow clearings, hollows and hill washes. */
function terrainWashFbm(
  x: number,
  z: number,
  seed: number,
  salt: number
): number {
  const coarse = terrainWashNoise(x, z, seed, salt);
  const mid = terrainWashNoise(x * 2.07 + 13.7, z * 2.07 - 8.3, seed, salt + 17);
  const fine = terrainWashNoise(x * 4.11 - 5.9, z * 4.11 + 21.4, seed, salt + 31);
  return coarse * 0.55 + mid * 0.3 + fine * 0.15;
}

/**
 * Independent per-cell RNG stream. Each cell gets its own seeded generator,
 * so edits to any other cell never shift this cell's sequence of rolls.
 */
function cellRand(x: number, z: number, seed: number, salt = 0): () => number {
  return mulberry32(hashCellInt(x, z, seed, salt));
}

function stringHash(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const clamped = Math.min(Math.max(t, 0), 1);
  return 1 + c3 * Math.pow(clamped - 1, 3) + c1 * Math.pow(clamped - 1, 2);
}

interface MeshOptions {
  position?: readonly [number, number, number];
  rotation?: readonly [number, number, number];
  scale?: readonly [number, number, number] | number;
  outline?: boolean;
  edgeThreshold?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

interface SmokePuff {
  mesh: THREE.Mesh;
  phase: number;
}

interface LaundryPiece {
  object: THREE.Object3D;
  phase: number;
  speed: number;
  amp: number;
  baseRotX: number;
  baseRotZ: number;
}

interface SeasonalInstanceRecord {
  cx: number;
  cy: number;
  cz: number;
  lx: number;
  ly: number;
  lz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  sx: number;
  sy: number;
  sz: number;
}

interface SeasonalBatchBuilder {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  renderOrder: number;
  castShadow: boolean;
  receiveShadow: boolean;
  instances: SeasonalInstanceRecord[];
}

interface SeasonalMeshBatch {
  mesh: THREE.InstancedMesh;
  instances: SeasonalInstanceRecord[];
  lastWeight: number;
}

function addSeasonalInstance(
  builders: Map<string, SeasonalBatchBuilder>,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  center: THREE.Vector3,
  localPosition: THREE.Vector3,
  quaternion: THREE.Quaternion,
  scale: THREE.Vector3,
  renderOrder: number,
  castShadow: boolean,
  receiveShadow: boolean
): void {
  const key = `${geometry.uuid}|${material.uuid}|${renderOrder}|${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}`;
  let builder = builders.get(key);
  if (!builder) {
    builder = {
      geometry,
      material,
      renderOrder,
      castShadow,
      receiveShadow,
      instances: [],
    };
    builders.set(key, builder);
  }
  builder.instances.push({
    cx: center.x,
    cy: center.y,
    cz: center.z,
    lx: localPosition.x,
    ly: localPosition.y,
    lz: localPosition.z,
    qx: quaternion.x,
    qy: quaternion.y,
    qz: quaternion.z,
    qw: quaternion.w,
    sx: scale.x,
    sy: scale.y,
    sz: scale.z,
  });
}

/** Collapse a decor cluster into instanced records centered on its origin. */
function recordSeasonalCluster(
  builders: Map<string, SeasonalBatchBuilder>,
  cluster: THREE.Group
): void {
  cluster.updateMatrixWorld(true);
  const center = cluster.position.clone();
  const invCluster = cluster.matrixWorld.clone().invert();
  const localMatrix = new THREE.Matrix4();
  const localPosition = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  cluster.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh !== true) return;
    localMatrix.multiplyMatrices(invCluster, mesh.matrixWorld);
    localMatrix.decompose(localPosition, quaternion, scale);
    addSeasonalInstance(
      builders,
      mesh.geometry,
      mesh.material as THREE.Material,
      center,
      localPosition,
      quaternion,
      scale,
      mesh.renderOrder,
      mesh.castShadow,
      mesh.receiveShadow
    );
  });
}

function recordSeasonalMesh(
  builders: Map<string, SeasonalBatchBuilder>,
  mesh: THREE.Mesh
): void {
  addSeasonalInstance(
    builders,
    mesh.geometry,
    mesh.material as THREE.Material,
    mesh.position.clone(),
    new THREE.Vector3(),
    mesh.quaternion.clone(),
    mesh.scale.clone(),
    mesh.renderOrder,
    mesh.castShadow,
    mesh.receiveShadow
  );
}

function finalizeSeasonalBatches(
  builders: Map<string, SeasonalBatchBuilder>,
  root: THREE.Group,
  dummy: THREE.Object3D
): SeasonalMeshBatch[] {
  const batches: SeasonalMeshBatch[] = [];
  for (const builder of builders.values()) {
    if (builder.instances.length === 0) continue;
    const mesh = new THREE.InstancedMesh(
      builder.geometry,
      builder.material,
      builder.instances.length
    );
    mesh.name = `${root.name}-batch`;
    mesh.frustumCulled = false;
    mesh.castShadow = builder.castShadow;
    mesh.receiveShadow = builder.receiveShadow;
    mesh.renderOrder = builder.renderOrder;
    mesh.visible = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < builder.instances.length; i += 1) {
      const instance = builder.instances[i]!;
      dummy.position.set(
        instance.cx + instance.lx,
        instance.cy + instance.ly,
        instance.cz + instance.lz
      );
      dummy.quaternion.set(
        instance.qx,
        instance.qy,
        instance.qz,
        instance.qw
      );
      dummy.scale.set(instance.sx, instance.sy, instance.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    root.add(mesh);
    batches.push({
      mesh,
      instances: builder.instances,
      lastWeight: -1,
    });
  }
  return batches;
}

function updateSeasonalBatches(
  batches: SeasonalMeshBatch[],
  weight: number,
  dummy: THREE.Object3D
): void {
  const visible = weight > 0.01;
  for (let b = 0; b < batches.length; b += 1) {
    const batch = batches[b]!;
    batch.mesh.visible = visible;
    if (!visible) {
      batch.lastWeight = weight;
      continue;
    }
    if (Math.abs(batch.lastWeight - weight) < 0.0005) continue;
    batch.lastWeight = weight;
    const instances = batch.instances;
    for (let i = 0; i < instances.length; i += 1) {
      const instance = instances[i]!;
      dummy.position.set(
        instance.cx + instance.lx * weight,
        instance.cy + instance.ly * weight,
        instance.cz + instance.lz * weight
      );
      dummy.quaternion.set(
        instance.qx,
        instance.qy,
        instance.qz,
        instance.qw
      );
      dummy.scale.set(
        instance.sx * weight,
        instance.sy * weight,
        instance.sz * weight
      );
      dummy.updateMatrix();
      batch.mesh.setMatrixAt(i, dummy.matrix);
    }
    batch.mesh.instanceMatrix.needsUpdate = true;
  }
}

interface BuiltBuilding {
  group: THREE.Group;
  spin: THREE.Object3D | null;
  spinSpeed: number;
  smoke?: SmokePuff[];
  smokeOrigin?: readonly [number, number, number];
  laundry?: LaundryPiece[];
  sway?: ProceduralSwayPiece[];
  beam?: THREE.Object3D;
  /** Per-building dynamic animation (smoke, window glow, laundry). */
  dynamicUpdate?: (elapsed: number, duskFactor: number) => void;
}

interface BuildingEntry {
  group: THREE.Group;
  /** Stable base wrapper; `baseModel` is swapped only on discrete lifecycle changes. */
  base: THREE.Group;
  baseModel: THREE.Group;
  resolvedBuilding: ResolvedBuilding;
  kind: BuildingKind;
  bounds: StateBounds;
  seed: number;
  cellX: number;
  cellZ: number;
  age: number;
  spin: THREE.Object3D | null;
  spinSpeed: number;
  smoke?: SmokePuff[];
  smokeOrigin?: readonly [number, number, number];
  laundry?: LaundryPiece[];
  sway?: ProceduralSwayPiece[];
  beam?: THREE.Object3D;
  dynamicUpdate?: (elapsed: number, duskFactor: number) => void;
  lifecycle: BuildingLifecycleState;
  batchBucket: number;
  constructionHidden: THREE.Mesh[];
  lifecycleRoot: THREE.Group | null;
  fireOverlay: FireOverlayInstance | null;
  wearRoot: THREE.Group | null;
  wearAge: number;
  wearScorch: number;
  wearOvergrowth: number;
  wearSeason: VillageSeason;
}

interface SeasonTintSpec {
  material: THREE.MeshStandardMaterial;
  base: THREE.Color;
  highWater: THREE.Color;
  winter: THREE.Color;
}

interface PopEntry {
  group: THREE.Group;
  age: number;
}

interface SwayEntry {
  object: THREE.Object3D;
  phase: number;
  speed: number;
  amount: number;
  baseX: number;
  baseZ: number;
}

interface BrookCurrentEntry {
  originX: number;
  originY: number;
  originZ: number;
  rotationY: number;
  flowX: number;
  flowZ: number;
  phase: number;
  speed: number;
  span: number;
  baseScaleX: number;
  baseScaleZ: number;
}

interface TerrainBuild {
  group: THREE.Group;
  waterMesh: THREE.Mesh | null;
  swayers: SwayEntry[];
  currents: BrookCurrentEntry[];
  currentMesh: THREE.InstancedMesh | null;
  bloomDecor: SeasonalMeshBatch[];
  highWaterDecor: SeasonalMeshBatch[];
  winterDecor: SeasonalMeshBatch[];
  willowSites: WillowMarkSite[];
  treeCells: string[];
}

export function createVillageMeshLayer(): VillageMeshLayer {
  const group = new THREE.Group();
  group.name = "village-mesh-layer";

  // Hand-painted watercolor surface pigments (created once, disposed with the layer).
  const textures = createVillageTextures();
  // Shared material kit for the live inn builder (disposed with the layer).
  const heroKit = createVillageMaterialKit();

  const terrainRoot = new THREE.Group();
  terrainRoot.name = "village-terrain-root";
  const pathsRoot = new THREE.Group();
  pathsRoot.name = "village-paths";
  const gardensRoot = new THREE.Group();
  gardensRoot.name = "village-gardens";
  const buildingsRoot = new THREE.Group();
  buildingsRoot.name = "village-buildings";
  // Cross-building static batches: settled buildings contribute their merged
  // per-material geometry to a small number of balanced buckets so shared scene
  // materials collapse across buildings while a single building change only
  // re-bakes one bucket instead of the whole settlement.
  const marksRoot = new THREE.Group();
  marksRoot.name = "village-paint-marks-root";
  group.add(terrainRoot, marksRoot, pathsRoot, gardensRoot, buildingsRoot);

  // --- Shared materials ----------------------------------------------------
  const materialCache = new Map<string, THREE.MeshStandardMaterial>();
  const makeMaterial = (
    key: string,
    color: THREE.ColorRepresentation,
    options: WashMaterialOptions = {}
  ): THREE.MeshStandardMaterial => {
    const existing = materialCache.get(key);
    if (existing) return existing;
    const created = createWashMaterial(color, washUniforms, {
      roughness: 0.92,
      metalness: 0.02,
      ...options,
    });
    materialCache.set(key, created);
    return created;
  };

  const mats = {
    cream: makeMaterial("cream", PAINTED_PALETTE.plaster.lit, {
      map: textures.plaster,
      surfaceStyle: "plaster",
      hatchStrength: 0.28,
      shadeColor: PAINTED_PALETTE.plaster.shade,
    }),
    warmStone: makeMaterial("warmStone", PAINTED_PALETTE.stone.lit, {
      map: textures.stone,
      surfaceStyle: "stone",
      hatchStrength: 0.35,
      shadeColor: PAINTED_PALETTE.stone.shade,
    }),
    thatch: makeMaterial("thatch", PAINTED_PALETTE.thatch.lit, {
      map: textures.thatch,
      surfaceStyle: "thatch",
      hatchStrength: 0.32,
      shadeColor: PAINTED_PALETTE.thatch.shade,
    }),
    terracotta: makeMaterial("terracotta", PAINTED_PALETTE.tile.lit, {
      map: textures.shingle,
      surfaceStyle: "stone",
      hatchStrength: 0.35,
      shadeColor: PAINTED_PALETTE.tile.shade,
    }),
    roofTerracotta: makeMaterial("roofTerracotta", PAINTED_PALETTE.tile.lit, {
      map: textures.shingle,
      surfaceStyle: "tile",
      hatchStrength: 0.32,
      shadeColor: PAINTED_PALETTE.tile.shade,
    }),
    roofOchre: makeMaterial("roofOchre", PAINTED_PALETTE.thatch.lit, {
      map: textures.thatch,
      surfaceStyle: "thatch",
      hatchStrength: 0.32,
      shadeColor: PAINTED_PALETTE.thatch.shade,
    }),
    sage: makeMaterial(
      "sage",
      mixPaintedHex(PAINTED_PALETTE.slate.lit, PAINTED_PALETTE.foliage.lit, 0.28),
      {
        map: textures.shingle,
        surfaceStyle: "tile",
        hatchStrength: 0.32,
        shadeColor: PAINTED_PALETTE.slate.shade,
      }
    ),
    slate: makeMaterial("slate", PAINTED_PALETTE.slate.lit, {
      map: textures.shingle,
      surfaceStyle: "tile",
      hatchStrength: 0.32,
      shadeColor: PAINTED_PALETTE.slate.shade,
    }),
    ochre: makeMaterial("ochre", mixPaintedHex(PAINTED_PALETTE.thatch.shade, PAINTED_PALETTE.tile.shade, 0.35)),
    rose: makeMaterial(
      "rose",
      mixPaintedHex(PAINTED_PALETTE.tile.lit, PAINTED_PALETTE.plaster.lit, 0.38),
      {
        map: textures.shingle,
        surfaceStyle: "tile",
        hatchStrength: 0.32,
        shadeColor: PAINTED_PALETTE.tile.shade,
      }
    ),
    wood: makeMaterial("wood", PAINTED_PALETTE.timber.lit, {
      map: textures.timber,
      surfaceStyle: "timber",
      hatchStrength: 0.30,
      shadeColor: PAINTED_PALETTE.timber.shade,
    }),
    woodLight: makeMaterial(
      "woodLight",
      mixPaintedHex(PAINTED_PALETTE.timber.lit, "#ffffff", 0.3),
      {
        map: textures.timber,
        surfaceStyle: "timber",
        hatchStrength: 0.30,
        shadeColor: PAINTED_PALETTE.timber.shade,
      }
    ),
    woodDark: makeMaterial(
      "woodDark",
      mixPaintedHex(PAINTED_PALETTE.timber.lit, PAINTED_PALETTE.timber.shade, 0.42),
      {
        map: textures.timber,
        surfaceStyle: "timber",
        hatchStrength: 0.30,
        shadeColor: PAINTED_PALETTE.timber.shade,
      }
    ),
    shutter: makeMaterial("shutter", PAINTED_PALETTE.shutter.lit, {
      map: textures.timber,
      surfaceStyle: "shutter",
      hatchStrength: 0.22,
      shadeColor: PAINTED_PALETTE.shutter.shade,
    }),
    stone: makeMaterial("stone", PAINTED_PALETTE.stone.lit, {
      map: textures.stone,
      surfaceStyle: "stone",
      hatchStrength: 0.35,
      shadeColor: PAINTED_PALETTE.stone.shade,
    }),
    stoneDark: makeMaterial(
      "stoneDark",
      mixPaintedHex(PAINTED_PALETTE.stone.lit, PAINTED_PALETTE.stone.shade, 0.38),
      {
        map: textures.stone,
        surfaceStyle: "stone",
        hatchStrength: 0.35,
        shadeColor: PAINTED_PALETTE.stone.shade,
      }
    ),
    window: makeMaterial("window", "#e9d7b4", {
      emissive: "#ffd479",
      emissiveIntensity: 0.05,
    }),
    terrain: makeMaterial("terrain", "#ffffff", {
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
      flatShading: false,
      surfaceStyle: "cliff",
      hatchStrength: 0.12,
      wetEdgeStrength: 0.42,
      pencilMask: 0,
    }),
    soil: makeMaterial(
      "soil",
      mixPaintedHex(PAINTED_PALETTE.timber.shade, PAINTED_PALETTE.bank.shade, 0.25),
      { roughness: 0.98 }
    ),
    cabbage: makeMaterial(
      "cabbage",
      mixPaintedHex(PAINTED_PALETTE.meadow.lit, PAINTED_PALETTE.foliage.lit, 0.35),
      { roughness: 0.94, pencilMask: 0 }
    ),
    carrot: makeMaterial("carrot", PAINTED_PALETTE.tile.shade, { roughness: 0.94 }),
    trunk: makeMaterial(
      "trunk",
      mixPaintedHex(PAINTED_PALETTE.timber.lit, PAINTED_PALETTE.stone.lit, 0.22),
      {
        map: textures.timber,
        surfaceStyle: "timber",
        hatchStrength: 0.30,
        shadeColor: PAINTED_PALETTE.timber.shade,
      }
    ),
    // Painted foliage clumps share one palette; per-vertex color's red channel
    // encodes clump role (0 deep inner, 0.5 shade, 1 lit) so each tree merges
    // all canopy lobes into a single draw call.
    foliage: makeMaterial("foliage", "#ffffff", {
      vertexColors: true,
      surfaceStyle: "foliage",
      hatchStrength: 0,
      wetEdgeStrength: 0,
      grainStrength: 0,
      washStrength: 0,
      roughness: 0.97,
      metalness: 0,
      pencilMask: 0,
    }),
    // Plain painterly green for garden tufts & cabbages.
    brushGreen: makeMaterial(
      "brushGreen",
      mixPaintedHex(PAINTED_PALETTE.foliage.shade, PAINTED_PALETTE.meadow.lit, 0.4),
      { roughness: 0.94, pencilMask: 0 }
    ),
    stem: makeMaterial("stem", PAINTED_PALETTE.foliage.shade, { pencilMask: 0 }),
    flowerPink: makeMaterial("flowerPink", "#e8a5a0"),
    flowerButter: makeMaterial("flowerButter", "#f0d27a"),
    flowerLilac: makeMaterial("flowerLilac", "#b7a2cc"),
    flowerCream: makeMaterial("flowerCream", "#f7f2e6"),
    cobbleA: makeMaterial(
      "cobbleA",
      mixPaintedHex(PAINTED_PALETTE.bank.lit, PAINTED_PALETTE.stone.lit, 0.35)
    ),
    cobbleB: makeMaterial(
      "cobbleB",
      mixPaintedHex(PAINTED_PALETTE.bank.shade, PAINTED_PALETTE.stone.shade, 0.35)
    ),
    cobbleC: makeMaterial(
      "cobbleC",
      mixPaintedHex(PAINTED_PALETTE.bank.lit, PAINTED_PALETTE.plaster.lit, 0.25)
    ),
    bread: makeMaterial(
      "bread",
      mixPaintedHex(PAINTED_PALETTE.thatch.shade, PAINTED_PALETTE.tile.lit, 0.45)
    ),
    fruitRed: makeMaterial("fruitRed", PAINTED_PALETTE.tile.shade),
    fruitGreen: makeMaterial("fruitGreen", PAINTED_PALETTE.foliage.shade),
    mossRock: makeMaterial(
      "mossRock",
      mixPaintedHex(PAINTED_PALETTE.stone.shade, PAINTED_PALETTE.foliage.shade, 0.35),
      {
        surfaceStyle: "rock",
        hatchStrength: 0.04,
        wetEdgeStrength: 0.72,
        strokeScale: 12,
        pencilMask: 0.3,
        shadeColor: PAINTED_PALETTE.stone.shade,
      }
    ),
    riverStone: makeMaterial(
      "riverStone",
      mixPaintedHex(PAINTED_PALETTE.stone.lit, PAINTED_PALETTE.stone.shade, 0.58),
      {
        surfaceStyle: "rock",
        hatchStrength: 0.03,
        wetEdgeStrength: 0.74,
        strokeScale: 12,
        pencilMask: 0.3,
        shadeColor: PAINTED_PALETTE.stone.shade,
      }
    ),
    riverStoneDark: makeMaterial(
      "riverStoneDark",
      mixPaintedHex(PAINTED_PALETTE.stone.lit, PAINTED_PALETTE.stone.shade, 0.68),
      {
        surfaceStyle: "rock",
        hatchStrength: 0.04,
        wetEdgeStrength: 0.70,
        strokeScale: 12,
        pencilMask: 0.3,
        shadeColor: PAINTED_PALETTE.stone.shade,
      }
    ),
    foam: makeMaterial("foam", "#fbf6e9", {
      transparent: true,
      opacity: 0.56,
      roughness: 0.92,
      emissive: "#fff6dd",
      emissiveIntensity: 0.1,
      depthWrite: false,
    }),
    foamStroke: makeMaterial("foamStroke", "#f7efdf", {
      vertexColors: true,
      transparent: true,
      opacity: 0.8,
      roughness: 0.96,
      metalness: 0,
      emissive: "#f7efdf",
      emissiveIntensity: 0.02,
      depthWrite: false,
      side: THREE.DoubleSide,
      hatchStrength: 0,
      wetEdgeStrength: 0.06,
      washStrength: 0.55,
    }),
    current: makeMaterial("current", "#f2faf7", {
      transparent: true,
      opacity: 0.16,
      roughness: 0.96,
      emissive: "#eef8f5",
      emissiveIntensity: 0.04,
      depthWrite: false,
    }),
    smoke: makeMaterial("smoke", "#efe6d6", {
      transparent: true,
      opacity: 0.28,
      roughness: 1,
      metalness: 0,
      depthWrite: false,
    }),
    lanternGlass: makeMaterial("lanternGlass", "#d3e4e4", {
      transparent: true,
      opacity: 0.5,
      roughness: 0.22,
      metalness: 0.04,
      emissive: "#ffd479",
      emissiveIntensity: 0.12,
      depthWrite: false,
    }),
    beam: makeMaterial("beam", "#ffe2a0", {
      transparent: true,
      opacity: 0.04,
      roughness: 1,
      metalness: 0,
      emissive: "#ffd27a",
      emissiveIntensity: 0.7,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  };

  const waterPlaneMaterial = createWashMaterial(
    WATER_WASH_COLOR,
    washUniforms,
    {
      transparent: true,
      opacity: WATER_PLANE_OPACITY,
      roughness: 0.92,
      metalness: 0.0,
      emissive: PAINTED_PALETTE.water.shade,
      emissiveIntensity: 0.02,
      hatchStrength: 0,
      wetEdgeStrength: 0,
      washStrength: 0.85,
      surfaceStyle: "water",
    }
  );
  materialCache.set("waterPlane", waterPlaneMaterial);

  // Seasonal palette targets. Bloom targets equal each material's captured
  // base color so the default look stays unchanged; high water deepens wet
  // greens and winter frosts foliage/blossoms cool instead of drying them to
  // cream, so the meadow stays readable in every season.
  const seasonTintSpecs: SeasonTintSpec[] = [];
  const highWaterPigment = new THREE.Color("#8fb18f");
  const winterPigment = new THREE.Color("#b3c1bd");
  const addSeasonTint = (
    material: THREE.MeshStandardMaterial,
    highWaterMix: number,
    winterMix: number
  ): void => {
    const base = material.color.clone();
    seasonTintSpecs.push({
      material,
      base,
      highWater: base.clone().lerp(highWaterPigment, highWaterMix),
      winter: base.clone().lerp(winterPigment, winterMix),
    });
  };
  addSeasonTint(mats.brushGreen, 0.12, 0.26);
  addSeasonTint(mats.flowerPink, 0.1, 0.42);
  addSeasonTint(mats.flowerButter, 0.1, 0.4);
  addSeasonTint(mats.flowerLilac, 0.1, 0.4);
  addSeasonTint(mats.flowerCream, 0.12, 0.36);
  addSeasonTint(mats.stem, 0.12, 0.28);
  addSeasonTint(mats.mossRock, 0.14, 0.24);
  const terrainBaseColor = mats.terrain.color.clone();
  const terrainHighWaterColor = new THREE.Color(
    SEASON_TERRAIN_TINT.high_water
  );
  const terrainWinterColor = new THREE.Color(SEASON_TERRAIN_TINT.winter);
  const waterBaseColor = waterPlaneMaterial.color.clone();
  const waterHighWaterColor = new THREE.Color(SEASON_WATER_TINT.high_water);
  const waterWinterColor = new THREE.Color(SEASON_WATER_TINT.winter);
  const seasonBlend: SeasonBlend = createSeasonBlend();
  let seasonTarget: VillageSeason = DEFAULT_VILLAGE_SEASON;

  // Live visual state resolution (M3): continuous wear/season/dusk inputs feed
  // the Living Paint shader uniforms and window/ink factors without rebuilding
  // geometry or allocating per frame.
  const liveVisualState = createLiveVisualState();
  const liveWear = { age: 0, scorch: 0, overgrowth: 0 };
  const liveVisualInput: LiveVisualStateInput = {
    season: DEFAULT_VILLAGE_SEASON,
    seasonWeights: seasonBlend,
    dusk: 0,
    wear: liveWear,
    lifecycle: "complete",
  };
  const aggregateSignals = {
    prosperity: Number.NaN,
    tension: Number.NaN,
    moisture: Number.NaN,
    cold: Number.NaN,
  };

  const roofMaterials = [
    mats.thatch,
    mats.roofTerracotta,
    mats.sage,
    mats.slate,
    mats.roofOchre,
    mats.rose,
  ];

  const INK_LINE_BASE_OPACITY = 0.64;
  const inkLineMat = createInkStrokeMaterial({
    color: SEPIA_INK_COLOR,
    opacity: INK_LINE_BASE_OPACITY,
  });

  // --- Shared geometries (disposed once with the layer) --------------------
  const sharedGeos = new Set<THREE.BufferGeometry>();
  const share = <T extends THREE.BufferGeometry>(geometry: T): T => {
    sharedGeos.add(geometry);
    return geometry;
  };

  const unitSphere = share(new THREE.SphereGeometry(1, 10, 8));
  const bushSphere = share(new THREE.SphereGeometry(1, 8, 6));
  const trunkGeo = share(
    createSketchCylinder(0.045, 0.085, 0.48, 7, 4, {
      amplitude: 0.022,
      frequency: 3.4,
      seed: 4103,
      lockBottom: true,
    }),
  );
  const unitCone = share(
    wobbleGeometry(new THREE.ConeGeometry(1, 1, 8, 3), {
      amplitude: 0.11,
      frequency: 2.6,
      seed: 4119,
    }),
  );
  // Open-ended 4-sided stem (bottom sits in soil, top is capped by the bloom)
  // and a compact 5x3 blossom sphere keep flower clusters light enough for the
  // instanced seasonal dressing and garden beds.
  const stemGeo = share(
    new THREE.CylinderGeometry(0.012, 0.018, 0.16, 4, 1, true)
  );
  const flowerGeo = share(new THREE.SphereGeometry(0.05, 5, 3));
  const cobbleGeo = share(new THREE.SphereGeometry(0.5, 7, 4));
  const rockGeo = share(new THREE.SphereGeometry(1, 7, 5));
  const carrotGeo = share(new THREE.ConeGeometry(0.018, 0.075, 6));
  const carrotTopGeo = share(new THREE.ConeGeometry(0.022, 0.085, 5));
  // Hand-wobbled icosahedron lobes for organic tree canopies, shrubs and
  // plump cabbage heads instead of smooth spheres / cones.
  const canopyGeos = [
    share(
      wobbleGeometry(new THREE.IcosahedronGeometry(1, 2), {
        amplitude: 0.16,
        frequency: 2.2,
        seed: 31,
      })
    ),
    share(
      wobbleGeometry(new THREE.IcosahedronGeometry(1, 2), {
        amplitude: 0.19,
        frequency: 2.6,
        seed: 47,
      })
    ),
    share(
      wobbleGeometry(new THREE.IcosahedronGeometry(1, 2), {
        amplitude: 0.14,
        frequency: 3.1,
        seed: 83,
      })
    ),
  ];
  // Coarser wobbled lobes for distant forest trees: same painted clump mass
  // language with far fewer triangles and no leaf-level detail.
  const canopyGeosLow = [
    share(
      wobbleGeometry(new THREE.IcosahedronGeometry(1, 1), {
        amplitude: 0.2,
        frequency: 2.3,
        seed: 131,
      })
    ),
    share(
      wobbleGeometry(new THREE.IcosahedronGeometry(1, 1), {
        amplitude: 0.17,
        frequency: 2.9,
        seed: 149,
      })
    ),
  ];
  // Lumpy low-poly leaf sprays that break up tree silhouettes at the rim.
  const canopySprayGeos = [
    share(
      wobbleGeometry(new THREE.IcosahedronGeometry(1, 1), {
        amplitude: 0.28,
        frequency: 3.4,
        seed: 211,
      })
    ),
    share(
      wobbleGeometry(new THREE.IcosahedronGeometry(1, 1), {
        amplitude: 0.24,
        frequency: 3.8,
        seed: 223,
      })
    ),
    share(
      wobbleGeometry(new THREE.IcosahedronGeometry(1, 1), {
        amplitude: 0.26,
        frequency: 4.2,
        seed: 239,
      })
    ),
  ];
  const cabbageGeo = share(
    wobbleGeometry(new THREE.IcosahedronGeometry(1, 1), {
      amplitude: 0.2,
      frequency: 3.4,
      seed: 113,
    })
  );
  // Slim tapered watercolor lens for brook current streaks and soft foam.
  const foamStreakShape = new THREE.Shape();
  foamStreakShape.moveTo(-1, 0);
  foamStreakShape.quadraticCurveTo(0, 2, 1, 0);
  foamStreakShape.quadraticCurveTo(0, -2, -1, 0);
  const foamStreakGeo = share(new THREE.ShapeGeometry(foamStreakShape, 8));
  foamStreakGeo.rotateX(-Math.PI / 2);

  const geometryOwner = new WeakMap<
    THREE.BufferGeometry,
    "shared" | "owned"
  >();
  for (const geometry of sharedGeos) geometryOwner.set(geometry, "shared");

  const disposeOwnedGeometries = (root: THREE.Object3D): void => {
    root.traverse((obj) => {
      const holder = obj as THREE.Mesh & { isInstancedMesh?: boolean };
      if (holder.isInstancedMesh === true) {
        (obj as THREE.InstancedMesh).dispose();
      }
      const geometry = (holder as { geometry?: THREE.BufferGeometry })
        .geometry;
      if (!geometry) return;
      if (geometryOwner.get(geometry) === "shared") return;
      if (sharedGeos.has(geometry)) return;
      geometry.dispose();
    });
  };

  const mergedVertexColor = (
    mesh: THREE.Mesh
  ): readonly [number, number, number] | null => {
    const role = mesh.userData["foliageRole"];
    return typeof role === "number" ? [role, role, role] : null;
  };

  /** Merge static meshes/ink per material without disposing shared geometry. */
  const mergeOwned = (root: THREE.Group): void => {
    mergeStaticGroup(root, {
      shouldDisposeGeometry: (geometry) =>
        geometryOwner.get(geometry) !== "shared" && !sharedGeos.has(geometry),
      respectMeshShadowFlags: true,
      meshVertexColor: mergedVertexColor,
    });
  };

  /** Mark a building's static template meshes (dynamic subtrees excluded). */
  const markBuildingStaticTemplate = (root: THREE.Group): void => {
    const visit = (node: THREE.Object3D, inheritedDynamic: boolean): void => {
      const dynamic = inheritedDynamic || node.userData["dynamic"] === true;
      if (dynamic) return;
      if (node !== root && (node as THREE.Mesh).isMesh === true) {
        node.userData["buildingTemplate"] = true;
      }
      for (const child of node.children) visit(child, false);
    };
    visit(root, false);
  };

  const setBuildingStaticTemplateVisible = (
    root: THREE.Group,
    visible: boolean
  ): void => {
    const visit = (node: THREE.Object3D, inheritedDynamic: boolean): void => {
      const dynamic = inheritedDynamic || node.userData["dynamic"] === true;
      if (dynamic) return;
      if (
        node.userData["buildingTemplate"] === true &&
        (node as THREE.Mesh).isMesh === true
      ) {
        (node as THREE.Mesh).visible = visible;
      }
      for (const child of node.children) visit(child, false);
    };
    visit(root, false);
  };
  const seasonalDummy = new THREE.Object3D();
  const currentDummy = new THREE.Object3D();
  const writeBrookCurrentMatrices = (
    mesh: THREE.InstancedMesh,
    currents: readonly BrookCurrentEntry[],
    time: number
  ): void => {
    for (let i = 0; i < currents.length; i += 1) {
      const current = currents[i]!;
      const cycle = (time * current.speed + current.phase) % 1;
      const drift = (cycle - 0.5) * current.span;
      const fade = Math.sin(Math.PI * cycle);
      currentDummy.position.set(
        current.originX + current.flowX * drift,
        current.originY,
        current.originZ + current.flowZ * drift
      );
      currentDummy.rotation.set(0, current.rotationY, 0);
      currentDummy.scale.set(
        Math.max(0.001, current.baseScaleX * fade),
        1,
        Math.max(0.001, current.baseScaleZ * (0.45 + 0.55 * fade))
      );
      currentDummy.updateMatrix();
      mesh.setMatrixAt(i, currentDummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  // --- Mesh helpers --------------------------------------------------------
  let sketchSeedCursor = 1;
  const nextSketchSeed = (): number => {
    sketchSeedCursor =
      (Math.imul(sketchSeedCursor, 1103515245) + 12345) & 0x7fffffff;
    return sketchSeedCursor || 1;
  };

  const attachInk = (
    mesh: THREE.Mesh,
    geometry: THREE.BufferGeometry,
    edgeThreshold = 28,
    wobble = 0.01,
    seed = nextSketchSeed()
  ): void => {
    const ink = createInkEdges(geometry, {
      thresholdAngle: edgeThreshold,
      wobble,
      seed,
      color: SEPIA_INK_COLOR,
      opacity: 0.82,
    });
    const temporaryMaterial = ink.material as THREE.Material;
    temporaryMaterial.dispose();
    ink.material = inkLineMat;
    geometryOwner.set(ink.geometry, "owned");
    ink.castShadow = false;
    ink.receiveShadow = false;
    mesh.add(ink);
  };

  const addMesh = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    options: MeshOptions = {}
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    if (options.position) {
      mesh.position.set(
        options.position[0],
        options.position[1],
        options.position[2]
      );
    }
    if (options.rotation) {
      mesh.rotation.set(
        options.rotation[0],
        options.rotation[1],
        options.rotation[2]
      );
    }
    if (options.scale !== undefined) {
      if (typeof options.scale === "number") {
        mesh.scale.setScalar(options.scale);
      } else {
        mesh.scale.set(
          options.scale[0],
          options.scale[1],
          options.scale[2]
        );
      }
    }
    mesh.castShadow = options.castShadow ?? true;
    mesh.receiveShadow = options.receiveShadow ?? true;
    parent.add(mesh);
    if (options.outline) {
      attachInk(mesh, geometry, options.edgeThreshold ?? 28, 0.009);
    }
    return mesh;
  };

  interface SketchMeshOptions extends Omit<MeshOptions, "position"> {
    seed?: number;
    batter?: number;
    belly?: number;
    amplitude?: number;
    frequency?: number;
    lockBottom?: boolean;
    yWeight?: number;
    heightSegments?: number;
  }

  const makeBox = (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options: SketchMeshOptions = {}
  ): THREE.Mesh => {
    const {
      seed: requestedSeed,
      batter,
      belly,
      amplitude,
      frequency,
      lockBottom,
      yWeight,
      heightSegments: _heightSegments,
      ...meshOptions
    } = options;
    const seed = requestedSeed ?? nextSketchSeed();
    const minDim = Math.min(
      Math.abs(width),
      Math.abs(height),
      Math.abs(depth)
    );
    const geometry = createSketchBox(width, height, depth, {
      batter: batter ?? 0.06,
      belly: belly ?? 0.025,
      amplitude:
        amplitude ?? Math.min(0.02, Math.max(0.002, minDim * 0.09)),
      frequency,
      seed,
      lockBottom: lockBottom ?? true,
      yWeight,
    });
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, material, {
      ...meshOptions,
      position: [x, y, z],
    });
  };

  const makeCylinder = (
    parent: THREE.Object3D,
    radiusTop: number,
    radiusBottom: number,
    height: number,
    radialSegments: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options: SketchMeshOptions = {}
  ): THREE.Mesh => {
    const {
      seed: requestedSeed,
      amplitude,
      frequency,
      lockBottom,
      yWeight,
      heightSegments,
      ...meshOptions
    } = options;
    const seed = requestedSeed ?? nextSketchSeed();
    const minDim = Math.max(
      0.001,
      Math.min(Math.abs(radiusTop), Math.abs(radiusBottom), Math.abs(height))
    );
    const geometry = createSketchCylinder(
      radiusTop,
      radiusBottom,
      height,
      radialSegments,
      heightSegments ??
        Math.max(2, Math.min(5, Math.round(Math.abs(height) / 0.18) + 2)),
      {
        amplitude: amplitude ?? Math.min(0.018, Math.max(0.002, minDim * 0.12)),
        frequency,
        seed,
        lockBottom,
        yWeight,
      }
    );
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, material, {
      ...meshOptions,
      position: [x, y, z],
    });
  };

  const makeCone = (
    parent: THREE.Object3D,
    radius: number,
    height: number,
    radialSegments: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options: SketchMeshOptions = {}
  ): THREE.Mesh => {
    const {
      seed: requestedSeed,
      amplitude,
      frequency,
      lockBottom,
      yWeight,
      heightSegments,
      ...meshOptions
    } = options;
    const seed = requestedSeed ?? nextSketchSeed();
    const geometry = createSketchCylinder(
      Math.max(0.001, radius * 0.03),
      radius,
      height,
      radialSegments,
      heightSegments ?? 4,
      {
        amplitude:
          amplitude ??
          Math.min(0.018, Math.max(0.003, Math.min(radius, height) * 0.08)),
        frequency,
        seed,
        lockBottom,
        yWeight,
      }
    );
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, material, {
      ...meshOptions,
      position: [x, y, z],
    });
  };

  const makePlank = (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options: Omit<MeshOptions, "position"> & { seed?: number } = {}
  ): THREE.Mesh => {
    const { seed: requestedSeed, ...meshOptions } = options;
    const geometry = createSketchPlank(
      width,
      height,
      depth,
      requestedSeed ?? nextSketchSeed()
    );
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, material, {
      ...meshOptions,
      position: [x, y, z],
    });
  };

  const makeGableRoof = (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    craft?: GableRoofCraftOptions
  ): THREE.Group => {
    const roofSeed = craft?.roofSeed ?? craft?.seed ?? nextSketchSeed();
    const assembly = mountGableRoof({
      parent,
      width,
      height,
      depth,
      material,
      eaveY: y,
      x,
      z,
      kit: heroKit,
      craft: {
        ...craft,
        roofSeed,
        seed: craft?.seed ?? roofSeed,
      },
    });
    const roofMesh = assembly.children.find(
      (child): child is THREE.Mesh => child instanceof THREE.Mesh
    );
    if (roofMesh) {
      geometryOwner.set(roofMesh.geometry, "owned");
    }
    return assembly;
  };

  const makeArchPanel = (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    rotationY = 0
  ): THREE.Mesh => {
    const radius = width / 2;
    const shape = new THREE.Shape();
    shape.moveTo(-radius, 0);
    shape.lineTo(radius, 0);
    shape.lineTo(radius, Math.max(0, height - radius));
    shape.absarc(0, Math.max(0, height - radius), radius, 0, Math.PI, false);
    shape.lineTo(-radius, 0);
    shape.closePath();
    const geometry = wobbleGeometry(
      new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: false,
      }),
      {
        amplitude: 0.006,
        frequency: 5,
        seed: nextSketchSeed(),
        lockBottom: true,
      }
    );
    geometry.translate(0, 0, -depth / 2);
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, material, {
      position: [x, y, z],
      rotation: [0, rotationY, 0],
      outline: true,
    });
  };

  const addRopeRail = (
    parent: THREE.Object3D,
    x: number,
    endY: number,
    halfSpan: number,
    sagDrop: number,
    radius: number
  ): THREE.Mesh => {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(x, endY, -halfSpan),
      new THREE.Vector3(x, endY - 2 * sagDrop, 0),
      new THREE.Vector3(x, endY, halfSpan)
    );
    const geometry = wobbleGeometry(
      new THREE.TubeGeometry(curve, 10, radius, 5, false),
      {
        amplitude: 0.003,
        frequency: 7,
        seed: nextSketchSeed(),
      }
    );
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, mats.woodDark, {
      outline: false,
      castShadow: false,
    });
  };

  const addBarrel = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    scale = 1,
    seed = nextSketchSeed()
  ): THREE.Group => {
    const barrel = new THREE.Group();
    barrel.position.set(x, y, z);
    barrel.scale.setScalar(scale);
    barrel.rotation.y = (seed % 97) * 0.065;
    parent.add(barrel);
    makeCylinder(
      barrel,
      0.038,
      0.043,
      0.056,
      8,
      mats.wood,
      0,
      0.045,
      0,
      { outline: true, edgeThreshold: 42, seed: seed + 1 }
    );
    makeCylinder(
      barrel,
      0.035,
      0.038,
      0.04,
      8,
      mats.woodLight,
      0,
      0.093,
      0,
      { outline: true, edgeThreshold: 42, seed: seed + 2 }
    );
    for (const hoopY of [0.02, 0.055, 0.095]) {
      makeCylinder(
        barrel,
        0.044,
        0.044,
        0.011,
        8,
        mats.woodDark,
        0,
        hoopY,
        0,
        { outline: false, seed: seed + 3 }
      );
    }
    return barrel;
  };

  const addCrate = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    scale = 1,
    seed = nextSketchSeed()
  ): THREE.Group => {
    const crate = new THREE.Group();
    crate.position.set(x, y, z);
    crate.scale.setScalar(scale);
    crate.rotation.y = ((seed % 89) - 44) * 0.004;
    parent.add(crate);
    makeBox(crate, 0.12, 0.115, 0.115, mats.woodLight, 0, 0.058, 0, {
      outline: true,
      batter: 0.04,
      belly: 0.015,
      seed: seed + 1,
    });
    makePlank(crate, 0.14, 0.02, 0.025, mats.woodDark, 0, 0.108, 0.05, {
      outline: true,
      seed: seed + 2,
    });
    makePlank(crate, 0.02, 0.13, 0.026, mats.woodDark, 0.058, 0.058, 0.045, {
      outline: true,
      rotation: [0, 0, 0.52],
      seed: seed + 3,
    });
    return crate;
  };

  const roofFor = (paletteIndex: number): THREE.MeshStandardMaterial =>
    roofMaterials[
      ((paletteIndex % roofMaterials.length) + roofMaterials.length) %
        roofMaterials.length
    ]!;

  const addChimneyCrown = (
    parent: THREE.Object3D,
    y: number,
    size: number,
    crownMaterial: THREE.Material = mats.stoneDark,
    capMaterial: THREE.Material = mats.stone
  ): void => {
    // Flared corbelled crown that bells outward toward a broad hand-cut cap.
    makeBox(
      parent,
      0.13 * size,
      0.062 * size,
      0.13 * size,
      crownMaterial,
      0,
      y + 0.031 * size,
      0,
      {
        outline: true,
        batter: -0.55,
        belly: 0,
        amplitude: 0.008,
        seed: nextSketchSeed(),
      }
    );
    makeBox(
      parent,
      0.185 * size,
      0.03 * size,
      0.185 * size,
      capMaterial,
      0,
      y + 0.075 * size,
      0,
      {
        outline: true,
        batter: -0.16,
        belly: 0,
        amplitude: 0.008,
        seed: nextSketchSeed(),
      }
    );
    // Dark flue opening so the crown reads from above.
    makeBox(
      parent,
      0.062 * size,
      0.016 * size,
      0.062 * size,
      mats.woodDark,
      0,
      y + 0.094 * size,
      0,
      { outline: false, batter: 0, belly: 0, amplitude: 0.003 }
    );
  };

  type LeanToVariant = "shed" | "awning";

  const addSideLeanTo = (
    parent: THREE.Object3D,
    side: 1 | -1,
    variant: LeanToVariant,
    options: {
      attachX: number;
      roofY: number;
      roofMaterial: THREE.Material;
      seed: number;
    }
  ): void => {
    const { attachX, roofY, roofMaterial, seed } = options;
    const root = new THREE.Group();
    root.name = "side-lean-to";
    root.position.set(side * attachX, 0, variant === "shed" ? -0.02 : 0.03);
    parent.add(root);

    const width = variant === "shed" ? 0.24 : 0.2;
    const depth = variant === "shed" ? 0.32 : 0.27;
    const tilt = variant === "shed" ? 0.36 : 0.32;
    const roofWidth = width + 0.08;
    const roofCenterX = side * (width * 0.5 + 0.03);

    // Tiny slanted shingled roof leaning down away from the wall.
    makeBox(
      root,
      roofWidth,
      0.036,
      depth + 0.08,
      roofMaterial,
      roofCenterX,
      roofY,
      0,
      {
        outline: true,
        batter: -0.1,
        belly: 0.02,
        rotation: [0, 0, -side * tilt],
        seed: seed + 1,
      }
    );

    // Crooked timber posts propping the outer eave.
    const postX = side * width * 0.82;
    const offsetFromRoofCenter = Math.abs(postX - roofCenterX);
    const roofUndersideAtPost =
      roofY -
      Math.sin(tilt) * offsetFromRoofCenter -
      Math.cos(tilt) * 0.019;
    const postHeight = Math.max(0.14, roofUndersideAtPost + 0.01);
    for (const sz of [-1, 1]) {
      makeCylinder(
        root,
        0.017,
        0.024,
        postHeight,
        6,
        sz > 0 ? mats.wood : mats.woodLight,
        postX + side * sz * 0.006,
        postHeight * 0.5 - 0.005,
        sz * (depth * 0.5 - 0.028),
        {
          outline: true,
          edgeThreshold: 44,
          rotation: [sz * 0.045, 0, side * (0.05 + sz * 0.02)],
          seed: seed + 4 + sz * 9,
        }
      );
    }

    if (variant === "shed") {
      // Plank back wall + a little stack of cut firewood under the eave.
      makePlank(
        root,
        depth * 0.84,
        0.2,
        0.03,
        mats.woodLight,
        side * width * 0.84,
        0.115,
        0,
        {
          outline: true,
          rotation: [0, Math.PI / 2, side * 0.02],
          seed: seed + 21,
        }
      );
      const logRows = [0.048, 0.09];
      for (let row = 0; row < logRows.length; row += 1) {
        for (const sz of [-1, 1]) {
          makeCylinder(
            root,
            0.02,
            0.022,
            0.2,
            6,
            (row + (sz > 0 ? 1 : 0)) % 2 === 0 ? mats.wood : mats.woodLight,
            postX - side * 0.065,
            logRows[row] as number,
            sz * 0.085 + (row % 2 === 0 ? -0.012 : 0.012),
            {
              outline: true,
              edgeThreshold: 44,
              rotation: [
                (row - 0.5) * 0.04,
                0,
                Math.PI / 2 + sz * 0.03,
              ],
              seed: seed + 31 + row * 7 + (sz > 0 ? 3 : 0),
            }
          );
        }
      }
    } else {
      // Little porch deck + low crooked handrail beneath the awning.
      makePlank(
        root,
        width * 0.92,
        0.032,
        depth * 0.9,
        mats.woodLight,
        side * width * 0.46,
        0.03,
        0,
        { outline: true, seed: seed + 40 }
      );
      makePlank(
        root,
        depth * 0.8,
        0.028,
        0.03,
        mats.wood,
        postX,
        0.16,
        0,
        {
          outline: true,
          rotation: [0, Math.PI / 2, side * 0.03],
          seed: seed + 43,
        }
      );
    }
  };

  const addDormer = (
    parent: THREE.Object3D,
    side: 1 | -1,
    options: {
      eaveY: number;
      roofHeight: number;
      roofHalfWidth: number;
      z: number;
      roofMaterial: THREE.Material;
      seed: number;
    }
  ): void => {
    const { eaveY, roofHeight, roofHalfWidth, z, roofMaterial, seed } =
      options;
    const dormer = new THREE.Group();
    dormer.name = "roof-dormer";
    const slopeX = roofHalfWidth * 0.46;
    const slopeY = eaveY + roofHeight * (1 - slopeX / roofHalfWidth);
    dormer.position.set(side * slopeX, slopeY - 0.035, z);
    dormer.rotation.y = side * Math.PI * 0.5;
    parent.add(dormer);

    // Bowed plaster dormer body jutting out from the roof slope.
    makeBox(dormer, 0.15, 0.22, 0.16, mats.cream, 0, 0.04, 0.005, {
      outline: true,
      batter: 0.06,
      belly: 0.03,
      seed: seed + 1,
    });
    // Tiny gable roof crowning the dormer.
    makeGableRoof(dormer, 0.19, 0.075, 0.19, roofMaterial, 0, 0.145, 0.01);
    // Warm amber glass set into the front face.
    makeBox(dormer, 0.082, 0.092, 0.024, mats.window, 0, 0.088, 0.09, {
      outline: true,
      batter: 0.04,
      belly: 0.02,
      seed: seed + 2,
    });
    // Tiny timber shutters flanking the glass.
    for (const sx of [-1, 1]) {
      makeBox(
        dormer,
        0.036,
        0.098,
        0.02,
        mats.shutter,
        sx * 0.058,
        0.088,
        0.088,
        {
          outline: true,
          batter: 0.04,
          belly: 0.02,
          rotation: [0, 0, sx * 0.03],
          seed: seed + 5 + sx * 3,
        }
      );
    }
    // Timber flowerbox + a couple of blossoms.
    makeBox(dormer, 0.16, 0.03, 0.05, mats.woodLight, 0, 0.032, 0.098, {
      outline: false,
      batter: 0.04,
      belly: 0.02,
      seed: seed + 9,
    });
    addMesh(dormer, flowerGeo, mats.flowerPink, {
      position: [-0.04, 0.062, 0.105],
      scale: 0.42,
      outline: false,
      castShadow: false,
    });
    addMesh(dormer, flowerGeo, mats.flowerButter, {
      position: [0.038, 0.06, 0.105],
      scale: 0.38,
      outline: false,
      castShadow: false,
    });
  };

  /** Deterministic little wash line fluttering beside lived-in buildings. */
  const addLaundryLine = (
    parent: THREE.Group,
    building: ResolvedBuilding
  ): LaundryPiece[] => {
    const roll = stringHash(`${building.id}:laundry`) % 100;
    if (roll >= 62) return [];
    const root = new THREE.Group();
    root.name = "laundry-line";
    root.userData.dynamic = true;
    parent.add(root);

    const side = roll % 2 === 0 ? 1 : -1;
    const lineZ = 0.54;
    const lineY = 0.47;
    const span = 0.28;
    const centerX = side * 0.06;
    for (const endX of [-span, span]) {
      makeCylinder(
        root,
        0.009,
        0.013,
        0.5,
        5,
        mats.woodDark,
        centerX + endX,
        0.25,
        lineZ,
        {
          outline: false,
          castShadow: false,
          receiveShadow: false,
          seed: nextSketchSeed(),
        }
      );
    }
    // Slightly sagging clothesline.
    const rope = makeCylinder(
      root,
      0.006,
      0.006,
      span * 2,
      4,
      mats.woodDark,
      centerX,
      lineY,
      lineZ,
      {
        rotation: [0, 0, Math.PI / 2],
        outline: false,
        castShadow: false,
        receiveShadow: false,
        seed: nextSketchSeed(),
      }
    );
    rope.rotation.z = Math.PI / 2 + 0.015;

    const clothMaterials = [mats.cream, mats.rose, mats.ochre, mats.woodLight];
    const pieces: LaundryPiece[] = [];
    const clothCount = 3 + (roll % 2);
    for (let i = 0; i < clothCount; i += 1) {
      const offset = -0.17 + (i / Math.max(1, clothCount - 1)) * 0.34;
      const pivot = new THREE.Group();
      pivot.name = "laundry-cloth";
      pivot.position.set(centerX + offset, lineY - 0.012, lineZ);
      root.add(pivot);
      const width = 0.062 + ((i * 13 + roll) % 5) * 0.006;
      const height = 0.105 + ((i * 7 + roll) % 4) * 0.012;
      makeBox(
        pivot,
        width,
        height,
        0.012,
        clothMaterials[(i + roll) % clothMaterials.length]!,
        0,
        -height / 2,
        0,
        {
          outline: false,
          castShadow: false,
          receiveShadow: true,
          batter: 0.03,
          belly: 0.02,
          amplitude: 0.004,
          seed: nextSketchSeed(),
        }
      );
      pieces.push({
        object: pivot,
        phase: (i / clothCount) * Math.PI * 2 + (roll % 9) * 0.17,
        speed: 1.45 + ((i + roll) % 4) * 0.22,
        amp: 0.16 + ((i + roll) % 3) * 0.035,
        baseRotX: 0,
        baseRotZ: 0,
      });
    }
    return pieces;
  };

  // --- Building builders ---------------------------------------------------
  const buildCottage = (
    building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const porchSide =
      stringHash(`${building.id}:porch`) % 2 === 0 ? "right" : "left";
    const house = createHalfTimberHouse({
      seed: stringHash(building.id),
      kit: heroKit,
      composition,
      housingTier: composition.housingTier ?? "cottage",
      roofMaterial: mats.thatch,
      porchSide,
      includeBase: false,
      lifecycleDressing: false,
      liveScale: true,
      rootName: "live-cottage",
      mergeStatic: false,
    });
    // Welcoming stone stoop / threshold step projecting toward the road (+Z)
    // so every cottage door reads clearly as an accessible entry.
    makeBox(
      house.group,
      0.24,
      0.036,
      0.16,
      mats.warmStone,
      0,
      0.018,
      0.44,
      { outline: true, edgeThreshold: 42 }
    );
    makeBox(
      house.group,
      0.16,
      0.022,
      0.09,
      mats.stone,
      0,
      0.011,
      0.54,
      { outline: false }
    );
    return {
      group: house.group,
      spin: null,
      spinSpeed: 0,
      dynamicUpdate: (elapsed, duskFactor) =>
        house.update(elapsed, duskFactor),
    };
  };

  const buildTower = (
    building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const towerGroup = new THREE.Group();
    if (compositionHasAttachment(composition, "tower-watch-post")) {
      towerGroup.name = "live-tower-tier1";
      appendTowerWatchPost(
        towerGroup,
        { makeBox, makeCylinder, addMesh, unitSphere },
        mats
      );
      return { group: towerGroup, spin: null, spinSpeed: 0 };
    }
    const roof = mats.roofTerracotta;
    const showRoof = composition.tiers.roof;
    const wall =
      building.paletteIndex % 3 === 0 ? mats.warmStone : mats.cream;

    makeCylinder(towerGroup, 0.3, 0.33, 0.24, 10, mats.stone, 0, 0.12, 0, {
      outline: true,
      edgeThreshold: 40,
    });
    makeCylinder(towerGroup, 0.22, 0.26, 1.92, 10, wall, 0, 1.2, 0, {
      outline: true,
      edgeThreshold: 40,
    });
    makeCylinder(
      towerGroup,
      0.235,
      0.25,
      0.07,
      10,
      mats.wood,
      0,
      2.12,
      0,
      { outline: true, edgeThreshold: 40 }
    );
    // Stone parapet ring supporting the crowning crenellations.
    makeCylinder(towerGroup, 0.255, 0.265, 0.07, 10, mats.stone, 0, 2.165, 0, {
      outline: true,
      edgeThreshold: 40,
    });
    if (compositionHasAttachment(composition, "tower-lighthouse-cap")) {
      appendTowerLighthouseCap(
        towerGroup,
        { makeBox, makeCylinder, addMesh, unitSphere },
        mats,
        showRoof
      );
    } else if (showRoof) {
      // Tall conical wizard-tower hat crowning the stone parapet.
      const hat = new THREE.Group();
      hat.name = "tower-hat";
      towerGroup.add(hat);
      makeCylinder(
        hat,
        0.27,
        0.255,
        0.055,
        10,
        mats.woodDark,
        0,
        2.185,
        0,
        { outline: true, edgeThreshold: 40 }
      );
      makeCone(hat, 0.245, 0.66, 10, roof, 0, 2.51, 0, {
        outline: true,
        edgeThreshold: 40,
      });
      addMesh(hat, unitSphere, mats.ochre, {
        position: [0, 2.865, 0],
        scale: 0.045,
        outline: false,
      });
    }

    const towerCharm = resolveBuildingCharm(
      building.id,
      building.kind,
      building.paletteIndex
    );
    dispatchRecipeSockets(
      towerGroup,
      heroKit,
      HARBOR_TOWER_RECIPE,
      {
        bodyWidth: 0.52,
        bodyDepth: 0.52,
        frontZ: 0.255,
        eaveY: 2.12,
        roofWidth: 0.44,
        roofHeight: 0.42,
        roofDepth: 0.44,
        chimneyX: 0,
      },
      {
        seed: stringHash(`${building.id}:tower-sockets`),
        hasLeadedWindows: true,
        showRoof,
        showUpperTimber: showRoof,
      }
    );

    // Crenellated parapet around the top, hand-set in stone.
    if (showRoof && compositionHasAttachment(composition, "tower-identity")) {
      const merlonCount = 8;
      for (let i = 0; i < merlonCount; i += 1) {
        const angle = (i / merlonCount) * Math.PI * 2;
        makeBox(
          towerGroup,
          0.075,
          0.115,
          0.058,
          i % 2 === 0 ? mats.stone : mats.warmStone,
          Math.cos(angle) * 0.262,
          2.26,
          Math.sin(angle) * 0.262,
          {
            outline: true,
            batter: 0.06,
            belly: 0.02,
            rotation: [0, Math.PI / 2 - angle, 0],
          }
        );
      }
    }

    // Wooden scaffolding poles & planks leaning against the +X side.
    const scaffoldPoles: Array<readonly [number, number, number]> = [
      [0.335, 0.76, 0.13],
      [0.335, 0.76, -0.13],
      [0.285, 0.74, 0.25],
    ];
    scaffoldPoles.forEach(([x, y, z], index) => {
      makeCylinder(
        towerGroup,
        0.02,
        0.027,
        1.52,
        6,
        index === 2 ? mats.woodLight : mats.wood,
        x,
        y,
        z,
        {
          outline: true,
          edgeThreshold: 44,
          rotation: [z * 0.16, 0, 0.11 + index * 0.015],
          seed: 4100 + index * 17,
        }
      );
    });
    makePlank(
      towerGroup,
      0.42,
      0.028,
      0.075,
      mats.woodLight,
      0.355,
      0.58,
      0,
      { outline: true, rotation: [0, Math.PI / 2, 0.03] }
    );
    makePlank(
      towerGroup,
      0.42,
      0.028,
      0.075,
      mats.wood,
      0.305,
      1.12,
      0,
      { outline: true, rotation: [0, Math.PI / 2, -0.025] }
    );
    makePlank(
      towerGroup,
      0.34,
      0.026,
      0.06,
      mats.woodLight,
      0.275,
      1.44,
      0.02,
      { outline: true, rotation: [0, Math.PI / 2, 0.12] }
    );
    // A short ladder-ish diagonal brace against the tower wall.
    makePlank(
      towerGroup,
      1.0,
      0.024,
      0.05,
      mats.wood,
      0.31,
      0.84,
      -0.02,
      { outline: true, rotation: [0.58, Math.PI / 2, 0.05] }
    );

    // Small timber hoist crane perched at the top.
    const crane = new THREE.Group();
    crane.position.set(0.215, 1.92, 0.04);
    crane.rotation.z = 0.035;
    towerGroup.add(crane);
    makeBox(crane, 0.05, 0.4, 0.05, mats.woodDark, 0, 0.2, 0, {
      outline: true,
      batter: 0.05,
      belly: 0.025,
    });
    makePlank(crane, 0.5, 0.05, 0.055, mats.wood, 0.14, 0.355, 0, {
      outline: true,
      rotation: [0, 0, 0.025],
    });
    makePlank(crane, 0.34, 0.032, 0.036, mats.woodLight, 0.13, 0.25, 0, {
      outline: true,
      rotation: [0, 0, 0.54],
    });
    makeCylinder(
      crane,
      0.032,
      0.032,
      0.036,
      8,
      mats.woodDark,
      0.37,
      0.33,
      0,
      {
        outline: true,
        edgeThreshold: 42,
        rotation: [Math.PI / 2, 0, 0],
      }
    );
    makeCylinder(
      crane,
      0.005,
      0.006,
      0.29,
      5,
      mats.woodDark,
      0.385,
      0.155,
      0,
      { outline: false }
    );
    makeBox(crane, 0.085, 0.08, 0.08, mats.woodLight, 0.385, -0.005, 0, {
      outline: true,
      batter: 0.03,
      belly: 0.012,
    });

    // Stacked height tiers (3-4) stretch the tower shaft upward while the
    // pop-in animation scales the outer wrapper uniformly.
    const extraTiers = Math.max(0, Math.min(2, (building.height ?? 2) - 2));
    if (extraTiers > 0) {
      towerGroup.scale.y = 1 + extraTiers * 0.07;
    }
    const towerOuter = new THREE.Group();
    towerOuter.add(towerGroup);
    return { group: towerOuter, spin: null, spinSpeed: 0 };
  };

  const buildWindmill = (
    building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const tools = { makeBox, makeCylinder, addMesh, unitSphere };
    const tradeTier = composition.tradeTier ?? 2;
    const spinSpeed = 0.62 + (building.paletteIndex % 3) * 0.12;
    if (tradeTier === 1) {
      const group = new THREE.Group();
      group.name = "live-windmill-tier1";
      appendWindmillPost(group, tools, mats);
      const sails = group.getObjectByName("windmill-sails") ?? null;
      if (sails) sails.userData.dynamic = true;
      return {
        group,
        spin: sails,
        spinSpeed: sails ? spinSpeed : 0,
      };
    }
    const group = new THREE.Group();
    const isGrand = tradeTier === 3;
    group.name = isGrand ? "live-windmill-tier3" : "live-windmill-tier2";
    appendWindmillTower(group, tools, mats, composition.tiers.roof);
    if (isGrand) {
      appendWindmillGrand(group, tools, mats, composition.tiers.roof);
    }
    const sails = group.getObjectByName("windmill-sails") ?? null;
    if (sails) sails.userData.dynamic = true;
    return {
      group,
      spin: sails,
      spinSpeed: sails ? spinSpeed : 0,
    };
  };

  const buildMarket = (
    _building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const tools = { makeBox, makeCylinder, addMesh, unitSphere };
    const tradeTier = composition.tradeTier ?? 2;
    if (tradeTier === 1) {
      const group = new THREE.Group();
      group.name = "live-market-tier1";
      appendMarketCart(group, tools, mats);
      return { group, spin: null, spinSpeed: 0 };
    }
    const group = new THREE.Group();
    const isHall = tradeTier === 3;
    group.name = isHall ? "live-market-tier3" : "live-market-tier2";
    const stallGroup = new THREE.Group();
    stallGroup.name = "market-canopy";
    appendMarketStall(stallGroup, tools, mats, composition.tiers.roof);
    group.add(stallGroup);
    if (isHall) {
      appendMarketHall(group, tools, mats, composition.tiers.roof);
    }
    return { group, spin: null, spinSpeed: 0 };
  };

  const buildBridge = (
    building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const bridgeGroup = new THREE.Group();
    const rand = mulberry32(
      (stringHash(building.id) ^ 0xb41d6e) >>> 0
    );
    const hasIdentity = compositionHasAttachment(
      composition,
      "bridge-identity"
    );
    const placement = building.bridge;
    const ropeStyle = placement ? placement.variant === "rope" : hasIdentity;

    // Stone abutments carry both ends of the plank span.
    for (const sz of [-1, 1]) {
      makeBox(
        bridgeGroup,
        0.88,
        0.34,
        0.22,
        mats.stone,
        0,
        -0.16,
        sz * 0.43,
        { outline: true, batter: 0.08, belly: 0.03 }
      );
    }
    // Organic stone arch ribs peeking out on both flanks.
    for (const sx of [-1, 1]) {
      const archGeo = wobbleGeometry(
        new THREE.TorusGeometry(0.25, 0.042, 6, 12, Math.PI),
        {
          amplitude: 0.012,
          frequency: 4,
          seed: nextSketchSeed(),
        }
      );
      geometryOwner.set(archGeo, "owned");
      addMesh(bridgeGroup, archGeo, mats.stoneDark, {
        position: [sx * 0.44, -0.19, 0],
        rotation: [0, Math.PI / 2, 0],
        outline: true,
        edgeThreshold: 34,
      });
    }

    // Seven individually jittered boards following a gentle downward sag.
    const boardCount = 7;
    for (let i = 0; i < boardCount; i += 1) {
      const t = i / (boardCount - 1);
      const z = -0.39 + t * 0.78;
      const sagCurve = 1 - Math.pow(2 * t - 1, 2);
      const y = 0.078 - 0.055 * sagCurve;
      makePlank(
        bridgeGroup,
        0.72 + rand() * 0.025,
        0.06,
        0.115,
        i % 2 === 0 ? mats.woodLight : mats.wood,
        (rand() - 0.5) * 0.025,
        y + (rand() - 0.5) * 0.006,
        z,
        {
          outline: true,
          rotation: [
            (rand() - 0.5) * 0.06,
            (rand() - 0.5) * 0.075,
            (rand() - 0.5) * 0.055,
          ],
          seed: 7100 + i * 13,
        }
      );
    }

    if (ropeStyle) {
      // Four crooked timber corner posts.
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          makeCylinder(
            bridgeGroup,
            0.027,
            0.037,
            0.48,
            6,
            sz > 0 ? mats.wood : mats.woodDark,
            sx * 0.41,
            0.16,
            sz * 0.43,
            {
              outline: true,
              edgeThreshold: 44,
              rotation: [
                (rand() - 0.5) * 0.08,
                rand() * Math.PI,
                (rand() - 0.5) * 0.08,
              ],
            }
          );
        }
      }

      // Sagging dark-walnut rope handrails and lower guard ropes.
      for (const sx of [-1, 1]) {
        addRopeRail(bridgeGroup, sx * 0.41, 0.355, 0.43, 0.14, 0.017);
        addRopeRail(bridgeGroup, sx * 0.41, 0.225, 0.43, 0.065, 0.012);
      }
    } else if (placement) {
      // Stone parapets distinguish the stone definition from rope spans.
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          makeBox(
            bridgeGroup,
            0.09,
            0.16,
            0.3,
            mats.stone,
            sx * 0.4,
            0.25,
            sz * 0.28,
            { outline: true, batter: 0.05, belly: 0.02 }
          );
        }
      }
    }

    if (placement) {
      bridgeGroup.scale.z = placement.span / 0.86;
      bridgeGroup.userData.placementId = placement.placementId;
      bridgeGroup.userData.visualAssetId = placement.visualAssetId;
    }
    return { group: bridgeGroup, spin: null, spinSpeed: 0 };
  };

  const buildDock = (
    building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const dockGroup = new THREE.Group();
    if (!compositionHasAttachment(composition, "dock-identity")) {
      return { group: dockGroup, spin: null, spinSpeed: 0 };
    }
    const rand = mulberry32(
      (stringHash(building.id) ^ 0xd0c4) >>> 0
    );

    // Individually jittered timber deck boards extending from the bank edge
    // (z ≈ 0.20) out over the adjacent water cell (past z = 0.50 to z ≈ 1.15).
    const plankCount = 9;
    for (let i = 0; i < plankCount; i += 1) {
      const z = 0.2 + i * 0.118;
      makePlank(
        dockGroup,
        0.46 + (rand() - 0.5) * 0.018,
        0.056,
        0.108 + rand() * 0.012,
        i % 2 === 0 ? mats.woodLight : mats.wood,
        (rand() - 0.5) * 0.026,
        0.1 + (rand() - 0.5) * 0.008,
        z,
        {
          outline: true,
          rotation: [
            (rand() - 0.5) * 0.035,
            (rand() - 0.5) * 0.1,
            (rand() - 0.5) * 0.04,
          ],
          seed: 8200 + i * 19,
        }
      );
    }
    // Gnarled stringers underneath spanning bank edge to pier head.
    for (const sx of [-1, 1]) {
      makeBox(
        dockGroup,
        0.065,
        0.07,
        1.06,
        mats.woodDark,
        sx * 0.16,
        0.035,
        0.67,
        {
          outline: true,
          batter: 0.05,
          belly: 0.03,
          rotation: [0, 0, sx * 0.015],
        }
      );
    }
    // Gnarled mooring posts reaching into the water (shore, mid-pier, pier head).
    for (const sx of [-1, 1]) {
      for (const z of [0.34, 0.74, 1.12]) {
        makeCylinder(
          dockGroup,
          0.032,
          0.041,
          z > 0.6 ? 0.68 : 0.58,
          6,
          z > 0.6 ? mats.wood : mats.woodDark,
          sx * 0.19,
          z > 0.6 ? -0.14 : -0.08,
          z,
          {
            outline: true,
            edgeThreshold: 42,
            rotation: [
              (rand() - 0.5) * 0.14,
              rand() * Math.PI,
              (rand() - 0.5) * 0.14,
            ],
          }
        );
      }
    }
    // A weathered rope coil around the shore piling.
    makeCylinder(
      dockGroup,
      0.048,
      0.048,
      0.022,
      8,
      mats.woodDark,
      0.19,
      0.19,
      0.34,
      { outline: false, rotation: [0.2, 0, 0.16], seed: 8531 }
    );
    // A weathered barrel and crate wait at the shore end.
    addCrate(dockGroup, -0.115, 0.13, 0.25, 0.86, 8510);
    addBarrel(dockGroup, 0.115, 0.13, 0.27, 0.86, 8520);

    // Subtle waterline foam/ripple rings around the outer water pilings so the
    // pier reads as anchored into the water rather than floating above it.
    const rippleMat = new THREE.MeshBasicMaterial({
      color: 0xf4f7f8,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (const sx of [-1, 1]) {
      for (const z of [0.74, 1.12]) {
        const outerRadius = z > 1.0 ? 0.135 : 0.115;
        const innerRadius = z > 1.0 ? 0.08 : 0.068;
        const ringGeo = new THREE.RingGeometry(innerRadius, outerRadius, 12);
        ringGeo.rotateX(-Math.PI / 2);
        const ring = new THREE.Mesh(ringGeo, rippleMat);
        ring.position.set(sx * 0.19, -0.02, z);
        ring.userData.dynamic = true;
        dockGroup.add(ring);
      }
    }

    return { group: dockGroup, spin: null, spinSpeed: 0 };
  };

  const buildBakery = (
    building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const bakeryGroup = new THREE.Group();
    const tradeTier = composition.tradeTier ?? 2;
    const bakeryCharm = resolveBuildingCharm(
      building.id,
      building.kind,
      building.paletteIndex
    );
    // Tier 1: open-air bread stand — low, light and cheap before masonry.
    if (tradeTier === 1) {
      appendBakeryStand(
        bakeryGroup,
        { makeBox, addMesh, addCrate, addChimneyCrown, unitSphere },
        mats,
        bakeryCharm
      );
      return { group: bakeryGroup, spin: null, spinSpeed: 0 };
    }
    const roof =
      building.paletteIndex % 2 === 0 ? mats.roofTerracotta : mats.thatch;
    const hasIdentity = compositionHasAttachment(
      composition,
      "bakery-identity"
    );
    const hasShopfront = compositionHasAttachment(
      composition,
      "bakery-shopfront"
    );
    const hasChimneySmoke = compositionHasAttachment(
      composition,
      "bakery-chimney-smoke"
    );
    const hasLaundryLine = compositionHasAttachment(
      composition,
      "bakery-laundry-line"
    );
    const hasDoorstepProp = compositionHasAttachment(
      composition,
      "bakery-doorstep-prop"
    );
    const showRoof = composition.tiers.roof;

    // Battered stone plinth + bowed warm cream plaster body.
    makeBox(bakeryGroup, 0.78, 0.1, 0.7, mats.stone, 0, 0.05, 0, {
      outline: true,
      batter: 0.08,
      belly: 0.025,
    });
    makeBox(bakeryGroup, 0.7, 0.48, 0.62, mats.cream, 0, 0.34, 0, {
      outline: true,
      batter: 0.055,
      belly: 0.025,
    });
    // Sagging shingled / thatched gable roof.
    if (showRoof) {
      makeGableRoof(bakeryGroup, 0.86, 0.42, 0.76, roof, 0, 0.58, 0, {
        harborTrim: true,
        seed: stringHash(`${building.id}:bakery-roof`),
        charm: bakeryCharm,
      });
    }
    const bakeryLayout = {
      bodyWidth: 0.7,
      bodyDepth: 0.62,
      frontZ: 0.31,
      eaveY: 0.58,
      roofWidth: 0.86,
      roofHeight: 0.42,
      roofDepth: 0.76,
      chimneyX: 0.2,
    };
    dispatchRecipeSockets(
      bakeryGroup,
      heroKit,
      HARBOR_BAKERY_RECIPE,
      bakeryLayout,
      {
        seed: stringHash(`${building.id}:bakery-sockets`),
        hasLeadedWindows: hasIdentity,
        showRoof,
        showUpperTimber: showRoof,
      }
    );
    appendBakeryTradeSilhouette(
      bakeryGroup,
      { makeBox, addChimneyCrown },
      mats,
      showRoof,
      { detailedChimney: hasIdentity }
    );

    // Storybook asymmetry: side lean-to shed / porch awning + roof dormer.
    const bakeryDetailRand = mulberry32(
      (stringHash(building.id) ^ 0x7b1a2f4d) >>> 0
    );
    const bakeryLeanToSide: 1 | -1 = bakeryDetailRand() < 0.5 ? 1 : -1;
    const bakeryLeanToVariant: LeanToVariant =
      bakeryDetailRand() < 0.55 ? "shed" : "awning";
    const bakeryDormerSide: 1 | -1 = bakeryDetailRand() < 0.5 ? 1 : -1;
    if (showRoof) {
      addSideLeanTo(bakeryGroup, bakeryLeanToSide, bakeryLeanToVariant, {
        attachX: 0.33,
        roofY: 0.43,
        roofMaterial:
          building.paletteIndex % 2 === 0 ? mats.slate : mats.roofTerracotta,
        seed: nextSketchSeed(),
      });
      addDormer(bakeryGroup, bakeryDormerSide, {
        eaveY: 0.58,
        roofHeight: 0.42,
        roofHalfWidth: 0.43,
        z: 0.12,
        roofMaterial: roof,
        seed: nextSketchSeed(),
      });
    }

    // Hanging golden loaf sign on an iron-wood bracket beside the door.
    if (hasIdentity) {
      makeBox(bakeryGroup, 0.2, 0.026, 0.026, mats.woodDark, -0.4, 0.53, 0.33, {
        outline: true,
      });
      makeBox(bakeryGroup, 0.012, 0.06, 0.012, mats.woodDark, -0.48, 0.5, 0.33, {
        outline: false,
      });
      makeBox(bakeryGroup, 0.14, 0.1, 0.025, mats.woodLight, -0.48, 0.42, 0.33, {
        outline: true,
      });
      addMesh(bakeryGroup, unitSphere, mats.bread, {
        position: [-0.48, 0.425, 0.352],
        scale: [0.05, 0.032, 0.018],
        outline: false,
      });
    }

    // Tier 3: food shop frontage + taller oven chimney.
    if (hasShopfront) {
      appendBakeryShopfront(
        bakeryGroup,
        { makeBox, addMesh, addChimneyCrown, unitSphere },
        mats,
        showRoof
      );
    }

    // Rising chimney smoke puffs (animated in update()).
    const smokeOrigin = [
      0.22,
      hasShopfront ? 1.7 : 1.24,
      -0.132,
    ] as const;
    let smoke: SmokePuff[] | undefined;
    if (hasChimneySmoke) {
      const smokeRoot = new THREE.Group();
      smokeRoot.name = "bakery-smoke";
      smokeRoot.userData.dynamic = true;
      bakeryGroup.add(smokeRoot);
      smoke = [];
      for (let i = 0; i < 4; i += 1) {
        const puff = addMesh(smokeRoot, bushSphere, mats.smoke, {
          position: [smokeOrigin[0], smokeOrigin[1], smokeOrigin[2]],
          scale: 0.001,
          outline: false,
          castShadow: false,
          receiveShadow: false,
        });
        puff.userData.dynamic = true;
        smoke.push({
          mesh: puff,
          phase: i / 4 + (building.paletteIndex % 5) * 0.06,
        });
      }
    }
    const laundry = hasLaundryLine
      ? addLaundryLine(bakeryGroup, building)
      : undefined;

    // A tiny barrel or crate beside the bakery doorstep.
    if (hasDoorstepProp) {
      const doorstepProp =
        (building.paletteIndex + building.x + building.z) % 2 === 0
          ? addCrate(bakeryGroup, -0.32, 0.015, 0.385, 0.88)
          : addBarrel(bakeryGroup, -0.32, 0.015, 0.385, 0.9);
      doorstepProp.name = "bakery-doorstep-prop";
    }

    return {
      group: bakeryGroup,
      spin: null,
      spinSpeed: 0,
      smoke,
      smokeOrigin: hasChimneySmoke ? smokeOrigin : undefined,
      laundry,
    };
  };

  const proceduralCivicDeps = (): ProceduralCivicDeps => ({
    kit: heroKit,
    tools: {
      makeBox,
      makePlank,
      makeGableRoof,
      makeCylinder,
      makeCone,
    },
    mats,
    roofFor,
    addMesh,
    addCrate,
    nextSketchSeed,
    wobbleGeometry,
    geometryOwner,
    unitSphere,
    bushSphere,
  });

  const buildWorkshop = (
    _building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const showStand = compositionHasAttachment(composition, "workshop-stand");
    if (showStand) {
      const group = new THREE.Group();
      group.name = "live-workshop-tier1";
      appendWorkshopStand(group, { makeBox }, mats);
      return { group, spin: null, spinSpeed: 0 };
    }
    const group = new THREE.Group();
    const isForge = compositionHasAttachment(composition, "workshop-forge");
    group.name = isForge ? "live-workshop-tier3" : "live-workshop-tier2";
    appendWorkshopBay(group, { makeBox }, mats, composition.tiers.roof);
    if (isForge) {
      appendWorkshopForge(
        group,
        { makeBox, addMesh, addChimneyCrown, unitSphere },
        mats,
        composition.tiers.roof
      );
      return {
        group,
        spin: null,
        spinSpeed: 0,
        smokeOrigin: WORKSHOP_FORGE_SMOKE_ORIGIN,
      };
    }
    return { group, spin: null, spinSpeed: 0 };
  };

  const buildBoathouse = (
    _building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const tools = { makeBox, makeCylinder, addMesh, unitSphere };
    const showSlip = compositionHasAttachment(
      composition,
      "boathouse-slip-tier1"
    );
    if (showSlip) {
      const group = new THREE.Group();
      group.name = "live-boathouse-tier1";
      appendBoathouseSlip(group, tools, mats);
      return { group, spin: null, spinSpeed: 0 };
    }
    const group = new THREE.Group();
    const isShipyard = compositionHasAttachment(
      composition,
      "boathouse-shipyard"
    );
    group.name = isShipyard ? "live-boathouse-tier3" : "live-boathouse-tier2";
    appendBoathouseShed(group, tools, mats, composition.tiers.roof);
    if (isShipyard) {
      appendBoathouseShipyard(group, tools, mats, composition.tiers.roof);
    }
    return { group, spin: null, spinSpeed: 0 };
  };

  const buildMill = (
    _building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const tools = { makeBox, makeCylinder, addMesh, unitSphere };
    const showGranary = compositionHasAttachment(composition, "mill-granary");
    if (showGranary) {
      const group = new THREE.Group();
      group.name = "live-mill-tier1";
      appendMillGranary(group, tools, mats);
      return { group, spin: null, spinSpeed: 0 };
    }
    const group = new THREE.Group();
    const isGreat = compositionHasAttachment(composition, "mill-great");
    group.name = isGreat ? "live-mill-tier3" : "live-mill-tier2";
    appendMillWatermill(group, tools, mats, composition.tiers.roof);
    const wheel = group.getObjectByName("mill-waterwheel") ?? null;
    if (isGreat) {
      appendMillGreat(group, tools, mats, composition.tiers.roof);
    }
    return { group, spin: wheel, spinSpeed: wheel ? 1.15 : 0 };
  };

  const buildSmokehouse = (
    _building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const tools = { makeBox, addMesh, addChimneyCrown, unitSphere };
    const showRack = compositionHasAttachment(composition, "smokehouse-rack");
    if (showRack) {
      const group = new THREE.Group();
      group.name = "live-smokehouse-tier1";
      appendSmokehouseRack(group, tools, mats);
      return { group, spin: null, spinSpeed: 0 };
    }
    const group = new THREE.Group();
    const isTower = compositionHasAttachment(composition, "smokehouse-tower");
    group.name = isTower ? "live-smokehouse-tier3" : "live-smokehouse-tier2";
    appendSmokehouseShed(group, tools, mats, composition.tiers.roof);
    if (isTower) {
      appendSmokehouseTower(group, tools, mats, composition.tiers.roof);
    }
    if (compositionHasAttachment(composition, "smokehouse-vent-smoke")) {
      const smokeRoot = new THREE.Group();
      smokeRoot.name = "smokehouse-smoke";
      smokeRoot.userData.dynamic = true;
      group.add(smokeRoot);
    }
    return { group, spin: null, spinSpeed: 0 };
  };

  const buildKiln = (
    _building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const tools = { makeBox, makeCylinder, addMesh, addChimneyCrown, unitSphere };
    const showPit = compositionHasAttachment(composition, "kiln-pit");
    if (showPit) {
      const group = new THREE.Group();
      group.name = "live-kiln-tier1";
      appendKilnPit(group, tools, mats);
      return { group, spin: null, spinSpeed: 0 };
    }
    const group = new THREE.Group();
    const isBottle = compositionHasAttachment(composition, "kiln-bottle");
    group.name = isBottle ? "live-kiln-tier3" : "live-kiln-tier2";
    appendKilnBrick(group, tools, mats, composition.tiers.roof);
    if (isBottle) {
      appendKilnBottle(group, tools, mats, composition.tiers.roof);
    }
    return { group, spin: null, spinSpeed: 0 };
  };

  const buildInn = (
    building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    // The live inn uses the same shared half-timber house as the cottage;
    // the `inn` composition adds the always-on clock/bell landmark.
    const house = createHalfTimberHouse({
      seed: stringHash(building.id),
      kit: heroKit,
      composition,
      housingTier: composition.housingTier ?? "cottage",
      roofMaterial: heroKit.terracottaRoof,
      porchSide: "right",
      includeBase: false,
      lifecycleDressing: false,
      liveScale: true,
      rootName: "live-inn",
      mergeStatic: false,
    });
    // Welcoming stone stoop / threshold step projecting toward the road (+Z)
    // so every cottage door reads clearly as an accessible entry.
    makeBox(
      house.group,
      0.24,
      0.036,
      0.16,
      mats.warmStone,
      0,
      0.018,
      0.44,
      { outline: true, edgeThreshold: 42 }
    );
    makeBox(
      house.group,
      0.16,
      0.022,
      0.09,
      mats.stone,
      0,
      0.011,
      0.54,
      { outline: false }
    );
    return {
      group: house.group,
      spin: null,
      spinSpeed: 0,
      dynamicUpdate: (elapsed, duskFactor) =>
        house.update(elapsed, duskFactor),
    };
  };
  const buildLighthouse = (
    _building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const lighthouseGroup = new THREE.Group();
    const showRoof = composition.tiers.roof;

    // Rocky stone footing.
    makeCylinder(
      lighthouseGroup,
      0.31,
      0.35,
      0.18,
      12,
      mats.stone,
      0,
      0.09,
      0,
      { outline: true, edgeThreshold: 40 }
    );
    // Tapered cream-and-terracotta banded coastal tower.
    const bands: Array<{
      radiusTop: number;
      radiusBottom: number;
      material: THREE.Material;
    }> = [
      { radiusTop: 0.245, radiusBottom: 0.275, material: mats.cream },
      { radiusTop: 0.225, radiusBottom: 0.245, material: mats.terracotta },
      { radiusTop: 0.205, radiusBottom: 0.225, material: mats.cream },
      { radiusTop: 0.185, radiusBottom: 0.205, material: mats.terracotta },
      { radiusTop: 0.165, radiusBottom: 0.185, material: mats.cream },
    ];
    bands.forEach((band, index) => {
      makeCylinder(
        lighthouseGroup,
        band.radiusTop,
        band.radiusBottom,
        0.44,
        12,
        band.material,
        0,
        0.4 + index * 0.44,
        0,
        { outline: true, edgeThreshold: 40 }
      );
    });
    // Gallery deck + railing posts.
    makeCylinder(
      lighthouseGroup,
      0.23,
      0.23,
      0.07,
      12,
      mats.stoneDark,
      0,
      2.405,
      0,
      { outline: true, edgeThreshold: 40 }
    );
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
      makeBox(
        lighthouseGroup,
        0.022,
        0.16,
        0.022,
        mats.woodDark,
        Math.cos(angle) * 0.195,
        2.515,
        Math.sin(angle) * 0.195,
        { outline: true }
      );
    }
    const lantern = new THREE.Group();
    lantern.name = "lighthouse-lantern";
    lantern.position.set(0, 2.57, 0);
    lighthouseGroup.add(lantern);
    makeCylinder(
      lantern,
      0.135,
      0.155,
      0.26,
      10,
      mats.lanternGlass,
      0,
      0,
      0,
      { outline: true, edgeThreshold: 40 }
    );
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2;
      makeBox(
        lantern,
        0.024,
        0.26,
        0.024,
        mats.woodDark,
        Math.cos(angle) * 0.152,
        0,
        Math.sin(angle) * 0.152,
        { outline: true }
      );
    }
    addMesh(lantern, unitSphere, mats.window, {
      position: [0, 0, 0],
      scale: 0.085,
      outline: false,
      castShadow: false,
    });
    // Lantern roof dome + finial.
    if (showRoof) {
      makeCone(
        lantern,
        0.26,
        0.32,
        10,
        mats.roofTerracotta,
        0,
        0.29,
        0,
        { outline: true, edgeThreshold: 40 }
      );
      addMesh(lantern, unitSphere, mats.ochre, {
        position: [0, 0.475, 0],
        scale: 0.035,
        outline: false,
      });
    }
    // Round-arched door + slit windows following the taper.
    makeBox(lighthouseGroup, 0.14, 0.32, 0.045, mats.wood, 0, 0.35, 0.262, {
      outline: true,
    });
    makeBox(lighthouseGroup, 0.085, 0.16, 0.04, mats.window, 0, 1.0, 0.228, {
      outline: true,
    });
    makeBox(lighthouseGroup, 0.04, 0.16, 0.085, mats.window, 0.226, 1.45, 0, {
      outline: true,
    });
    makeBox(lighthouseGroup, 0.04, 0.14, 0.08, mats.window, -0.193, 1.88, 0, {
      outline: true,
    });

    // Gently rotating amber beams (opacity eases up at dusk in update()).
    let beam: THREE.Object3D | undefined;
    if (compositionHasAttachment(composition, "lighthouse-beam")) {
      const beamGroup = new THREE.Group();
      beamGroup.position.set(0, 2.57, 0);
      beamGroup.name = "lighthouse-beam";
      beamGroup.userData.dynamic = true;
      lighthouseGroup.add(beamGroup);
      makeCone(beamGroup, 0.15, 1.1, 8, mats.beam, 0.55, 0, 0, {
        rotation: [0, 0, -Math.PI / 2],
        outline: false,
        castShadow: false,
        receiveShadow: false,
      });
      makeCone(beamGroup, 0.15, 1.1, 8, mats.beam, -0.55, 0, 0, {
        rotation: [0, 0, Math.PI / 2],
        outline: false,
        castShadow: false,
        receiveShadow: false,
      });
      beam = beamGroup;
    }

    return { group: lighthouseGroup, spin: null, spinSpeed: 0, beam };
  };

  const buildChapel = (
    _building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const tools = { makeBox, makeCylinder, addMesh, unitSphere };
    const tradeTier = composition.tradeTier ?? 3;
    if (tradeTier === 1) {
      const group = new THREE.Group();
      group.name = "live-chapel-tier1";
      appendChapelShrine(group, tools, mats);
      return { group, spin: null, spinSpeed: 0 };
    }
    const group = new THREE.Group();
    const isSteeple = tradeTier === 3;
    group.name = isSteeple ? "live-chapel-tier3" : "live-chapel-tier2";
    appendChapelHall(group, tools, mats, composition.tiers.roof);
    const steepleGroup = new THREE.Group();
    steepleGroup.name = "chapel-steeple";
    // Keep the steeple subtree intact across static merging so landmark bounds
    // remain measurable on the mounted chapel.
    steepleGroup.userData.dynamic = true;
    appendChapelSteeple(steepleGroup, tools, mats, composition.tiers.roof);
    group.add(steepleGroup);
    return { group, spin: null, spinSpeed: 0 };
  };

  const buildGatehouse = (
    _building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const tools = { makeBox, makeCylinder, addMesh, unitSphere };
    const tradeTier = composition.tradeTier ?? 2;
    const group = new THREE.Group();
    if (tradeTier === 1) {
      group.name = "live-gatehouse-tier1";
      appendGatehouseBarrier(group, tools, mats);
      return { group, spin: null, spinSpeed: 0 };
    }
    const isKeep = tradeTier === 3;
    group.name = isKeep ? "live-gatehouse-tier3" : "live-gatehouse-tier2";
    appendGatehouseArch(group, tools, mats, composition.tiers.roof);
    if (isKeep) {
      appendGatehouseKeep(group, tools, mats, composition.tiers.roof);
    }
    return { group, spin: null, spinSpeed: 0 };
  };

  const buildGreenhouse = (
    _building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const tools = { makeBox, makeCylinder, addMesh, unitSphere };
    const tradeTier = composition.tradeTier ?? 2;
    const group = new THREE.Group();
    if (tradeTier === 1) {
      group.name = "live-greenhouse-tier1";
      appendGreenhouseBed(group, tools, mats);
      return { group, spin: null, spinSpeed: 0 };
    }
    const isConservatory = tradeTier === 3;
    group.name = isConservatory
      ? "live-greenhouse-tier3"
      : "live-greenhouse-tier2";
    appendGreenhouseGlass(group, tools, mats, composition.tiers.roof);
    if (isConservatory) {
      appendGreenhouseConservatory(group, tools, mats, composition.tiers.roof);
    }
    return { group, spin: null, spinSpeed: 0 };
  };

  const buildObservatory = (
    _building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const tools = { makeBox, makeCylinder, addMesh, unitSphere };
    const tradeTier = composition.tradeTier ?? 2;
    const group = new THREE.Group();
    if (tradeTier === 1) {
      group.name = "live-observatory-tier1";
      appendObservatorySundial(group, tools, mats);
      return { group, spin: null, spinSpeed: 0 };
    }
    const isDome = tradeTier === 3;
    group.name = isDome ? "live-observatory-tier3" : "live-observatory-tier2";
    appendObservatoryTower(group, tools, mats, composition.tiers.roof);
    if (isDome) {
      appendObservatoryDome(group, tools, mats, composition.tiers.roof);
    }
    return { group, spin: null, spinSpeed: 0 };
  };

  const buildTownHall = (
    _building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const tools = { makeBox, makeCylinder, addMesh, unitSphere };
    const tradeTier = composition.tradeTier ?? 2;
    const group = new THREE.Group();
    if (tradeTier === 1) {
      group.name = "live-townHall-tier1";
      appendTownHallPost(group, tools, mats);
      return { group, spin: null, spinSpeed: 0 };
    }
    const isClocktower = tradeTier === 3;
    group.name = isClocktower ? "live-townHall-tier3" : "live-townHall-tier2";
    appendTownHallGuildhall(group, tools, mats, composition.tiers.roof);
    if (isClocktower) {
      appendTownHallClocktower(group, tools, mats, composition.tiers.roof);
    }
    return { group, spin: null, spinSpeed: 0 };
  };

  const buildWeaver = (
    _building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const tools = { makeBox, makeCylinder, addMesh, unitSphere };
    const tradeTier = composition.tradeTier ?? 2;
    const group = new THREE.Group();
    if (tradeTier === 1) {
      group.name = "live-weaver-tier1";
      appendWeaverLoom(group, tools, mats);
      return { group, spin: null, spinSpeed: 0 };
    }
    const isGuild = tradeTier === 3;
    group.name = isGuild ? "live-weaver-tier3" : "live-weaver-tier2";
    appendWeaverDyeShed(group, tools, mats, composition.tiers.roof);
    if (isGuild) {
      appendWeaverGuild(group, tools, mats, composition.tiers.roof);
    }
    return { group, spin: null, spinSpeed: 0 };
  };

  const buildWell = (
    _building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const tools = { makeBox, makeCylinder, addMesh, unitSphere };
    const tradeTier = composition.tradeTier ?? 2;
    const group = new THREE.Group();
    if (tradeTier === 1) {
      group.name = "live-well-tier1";
      appendWellStone(group, tools, mats);
      return { group, spin: null, spinSpeed: 0 };
    }
    const isBathhouse = tradeTier === 3;
    group.name = isBathhouse ? "live-well-tier3" : "live-well-tier2";
    appendWellHouse(group, tools, mats, composition.tiers.roof);
    if (isBathhouse) {
      appendWellBathhouse(group, tools, mats, composition.tiers.roof);
    }
    return { group, spin: null, spinSpeed: 0 };
  };

  type LiveBuildingBuilder = (
    building: ResolvedBuilding,
    composition: BuildingComposition
  ) => BuiltBuilding;

  // Exhaustive registry-owned builder table: adding a BuildingKind with a new
  // liveBuilder id fails typecheck here until its live builder is supplied.
  const liveBuildingBuilders: Record<
    BuildingLiveBuilderId,
    LiveBuildingBuilder
  > = {
    liveCottage: buildCottage,
    liveTower: buildTower,
    liveWindmill: buildWindmill,
    liveMarket: buildMarket,
    liveBridge: buildBridge,
    liveDock: buildDock,
    liveBakery: buildBakery,
    liveInn: buildInn,
    liveLighthouse: buildLighthouse,
    liveChapel: buildChapel,
    liveWorkshop: buildWorkshop,
    liveBoathouse: buildBoathouse,
    liveMill: buildMill,
    liveSmokehouse: buildSmokehouse,
    liveKiln: buildKiln,
    liveGatehouse: buildGatehouse,
    liveGreenhouse: buildGreenhouse,
    liveObservatory: buildObservatory,
    liveTownHall: buildTownHall,
    liveWeaver: buildWeaver,
    liveWell: buildWell,
  };

  const buildBuilding = (
    building: ResolvedBuilding,
    composition: BuildingComposition
  ): BuiltBuilding => {
    const definition = BUILDING_DEFINITIONS[building.kind];
    // Builders receive the actual live lifecycle/season composition (wear
    // stays on overlays/living paint) and gate identity/dressing sockets from
    // it. Discrete lifecycle changes rebuild the base; wear deltas only update
    // the overlays in applyBuildingVisual().
    const built = liveBuildingBuilders[definition.liveBuilder](
      building,
      composition
    );
    // Subtle deterministic settle/tilt so no two houses stand at attention.
    const tiltRand = mulberry32(
      (stringHash(building.id) ^ Math.imul(building.paletteIndex + 1, 2654435761)) >>>
        0
    );
    built.group.rotation.x = (tiltRand() - 0.5) * 0.044;
    built.group.rotation.z = (tiltRand() - 0.5) * 0.044;
    // Collapse static meshes/ink per shared material and mark the result as a
    // reusable template for the shared cross-building batch. Dynamic subtrees
    // (smoke, clock cage, laundry) are left intact and marked dynamic.
    mergeOwned(built.group);
    markBuildingStaticTemplate(built.group);
    return built;
  };

  // --- Tree builders -------------------------------------------------------
  const blossomMats = [mats.flowerPink, mats.flowerCream, mats.flowerButter];

  const addSketchTrunk = (
    tree: THREE.Group,
    rand: () => number,
    radiusTop: number,
    radiusBottom: number,
    height: number,
    y: number,
    rotation: readonly [number, number, number]
  ): THREE.Mesh => {
    const geometry = createSketchCylinder(
      radiusTop,
      radiusBottom,
      height,
      6,
      4,
      {
        amplitude: 0.02,
        frequency: 3,
        seed: Math.floor(rand() * 1_000_000_000) + 1,
        lockBottom: true,
      }
    );
    geometryOwner.set(geometry, "owned");
    return addMesh(tree, geometry, mats.trunk, {
      position: [0, y, 0],
      rotation,
      outline: false,
    });
  };

  const addSketchBranch = (
    tree: THREE.Group,
    rand: () => number,
    length: number,
    radius: number,
    base: readonly [number, number, number],
    rotation: readonly [number, number, number]
  ): THREE.Mesh => {
    const geometry = createSketchCylinder(
      radius * 0.55,
      radius,
      length,
      5,
      3,
      {
        amplitude: 0.016,
        frequency: 3.6,
        seed: Math.floor(rand() * 1_000_000_000) + 1,
        lockBottom: true,
      }
    );
    geometryOwner.set(geometry, "owned");
    const branchRoot = new THREE.Group();
    branchRoot.position.set(base[0], base[1], base[2]);
    branchRoot.rotation.set(rotation[0], rotation[1], rotation[2]);
    tree.add(branchRoot);
    return addMesh(branchRoot, geometry, mats.trunk, {
      position: [0, length / 2, 0],
      outline: false,
    });
  };

  type FoliageRole = 0 | 1 | 2;

  const addFoliageClump = (
    tree: THREE.Group,
    rand: () => number,
    role: FoliageRole,
    position: readonly [number, number, number],
    scale: readonly [number, number, number],
    lowDetail = false,
    useSpray = false
  ): THREE.Mesh => {
    const pool = useSpray
      ? canopySprayGeos
      : lowDetail
        ? canopyGeosLow
        : canopyGeos;
    const geometry = pool[Math.floor(rand() * pool.length) % pool.length]!;
    const mesh = addMesh(tree, geometry, mats.foliage, {
      position,
      rotation: [
        (rand() - 0.5) * 0.46,
        rand() * Math.PI * 2,
        (rand() - 0.5) * 0.46,
      ],
      scale,
      outline: false,
      // Only close, full-detail foliage casts into the shadow map; coarse
      // outer-ring clumps and feathery sprays are tiny at camera distance.
      castShadow: !lowDetail && !useSpray,
    });
    mesh.userData["foliageRole"] = role / 2;
    return mesh;
  };

  const disableCastShadow = (root: THREE.Object3D): void => {
    root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh === true) mesh.castShadow = false;
    });
  };

  /**
   * Full-detail tree canopies keep their visible hand-drawn lobes but cast
   * shadows from coarse low-poly proxies on the shadow-only layer. Each tree
   * still draws one proxy batch, inheriting its sway transform.
   */
  const installFoliageShadowProxy = (tree: THREE.Group): void => {
    const proxyGroup = new THREE.Group();
    proxyGroup.name = "tree-shadow-proxy";
    tree.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (
        mesh.isMesh !== true ||
        mesh.parent !== tree ||
        mesh.material !== mats.foliage
      ) {
        return;
      }
      const geometry: THREE.BufferGeometry = mesh.geometry;
      const canopyIndex = (
        canopyGeos as readonly THREE.BufferGeometry[]
      ).indexOf(geometry);
      let proxyGeometry: THREE.BufferGeometry | null = null;
      if (canopyIndex >= 0) {
        proxyGeometry =
          (canopyGeosLow[canopyIndex % canopyGeosLow.length] as
            | THREE.BufferGeometry
            | undefined) ?? null;
      } else if (
        (canopySprayGeos as readonly THREE.BufferGeometry[]).includes(geometry)
      ) {
        proxyGeometry =
          (canopyGeosLow[0] as THREE.BufferGeometry | undefined) ?? null;
      } else if ((geometry as THREE.BufferGeometry) === unitCone) {
        proxyGeometry = geometry;
      }
      if (!proxyGeometry) return;
      const proxy = new THREE.Mesh(proxyGeometry, mats.trunk);
      proxy.position.copy(mesh.position);
      proxy.quaternion.copy(mesh.quaternion);
      proxy.scale.copy(mesh.scale);
      proxy.castShadow = true;
      proxy.receiveShadow = false;
      proxyGroup.add(proxy);
      mesh.castShadow = false;
    });
    if (proxyGroup.children.length === 0) return;
    mergeOwned(proxyGroup);
    markVillageShadowProxy(proxyGroup);
    proxyGroup.userData.dynamic = true;
    tree.add(proxyGroup);
  };

  const buildShrub = (rand: () => number, lowDetail = false): THREE.Group => {
    const shrub = new THREE.Group();
    const scale = 0.72 + rand() * 0.48;
    shrub.scale.setScalar(scale);
    shrub.rotation.y = rand() * Math.PI * 2;
    if (!lowDetail) {
      addSketchTrunk(shrub, rand, 0.02, 0.038, 0.14, 0.07, [
        (rand() - 0.5) * 0.08,
        0,
        (rand() - 0.5) * 0.12,
      ]);
    }

    // Painted bush mass: darkest core, asymmetric cool lobes, sunlit crest.
    addFoliageClump(shrub, rand, 0, [0, 0.15, 0], [0.18, 0.14, 0.17], lowDetail);
    if (lowDetail) {
      addFoliageClump(shrub, rand, 1, [0.11, 0.2, 0.04], [0.15, 0.12, 0.14], true);
      addFoliageClump(shrub, rand, 2, [-0.04, 0.28, 0.04], [0.12, 0.1, 0.12], true);
    } else {
      addFoliageClump(shrub, rand, 1, [0.11, 0.2, 0.04], [0.15, 0.12, 0.14]);
      addFoliageClump(shrub, rand, 1, [-0.12, 0.19, -0.05], [0.14, 0.11, 0.14]);
      addFoliageClump(shrub, rand, 0, [-0.02, 0.18, 0.1], [0.12, 0.1, 0.12]);
      addFoliageClump(shrub, rand, 2, [0.03, 0.29, 0.05], [0.13, 0.1, 0.12]);
      addFoliageClump(
        shrub,
        rand,
        1,
        [0.17, 0.15, -0.06],
        [0.09, 0.07, 0.09],
        false,
        true
      );
    }

    if (!lowDetail) {
      const blossomCount = 2 + Math.floor(rand() * 3);
      for (let i = 0; i < blossomCount; i += 1) {
        const angle = (i / blossomCount) * Math.PI * 2 + rand() * 0.7;
        const radius = 0.08 + rand() * 0.12;
        addMesh(shrub, flowerGeo, blossomMats[i % blossomMats.length]!, {
          position: [
            Math.cos(angle) * radius,
            0.27 + rand() * 0.08,
            Math.sin(angle) * radius,
          ],
          scale: 0.7 + rand() * 0.35,
          outline: false,
          castShadow: false,
        });
      }
    }
    disableCastShadow(shrub);
    return shrub;
  };

  const buildWillow = (rand: () => number, lowDetail = false): THREE.Group => {
    const tree = new THREE.Group();
    const scale = 0.8 + rand() * 0.45;
    tree.scale.setScalar(scale);
    tree.rotation.y = rand() * Math.PI * 2;
    addSketchTrunk(tree, rand, 0.055, 0.085, 0.56, 0.25, [
      0.03,
      0,
      0.1 + (rand() - 0.5) * 0.08,
    ]);
    if (!lowDetail) {
      // Arching weeping limbs fanning out under the umbrella crown.
      for (let b = 0; b < 4; b += 1) {
        addSketchBranch(
          tree,
          rand,
          0.24 + rand() * 0.12,
          0.021 - b * 0.0015,
          [0, 0.32 + b * 0.045, 0],
          [
            (rand() - 0.5) * 0.3,
            b * ((Math.PI * 2) / 4) + rand() * 0.55,
            0.82 + rand() * 0.48,
          ]
        );
      }
    }

    if (lowDetail) {
      addFoliageClump(tree, rand, 0, [0, 0.69, 0], [0.34, 0.18, 0.3], true);
      addFoliageClump(tree, rand, 1, [0.17, 0.75, 0.04], [0.22, 0.14, 0.2], true);
      addFoliageClump(tree, rand, 1, [-0.15, 0.78, -0.05], [0.2, 0.13, 0.19], true);
      addFoliageClump(tree, rand, 2, [0.03, 0.88, 0.02], [0.16, 0.11, 0.15], true);
      addFoliageClump(tree, rand, 1, [0.26, 0.55, 0.08], [0.1, 0.19, 0.1], true);
      addFoliageClump(tree, rand, 1, [-0.23, 0.54, -0.08], [0.09, 0.17, 0.09], true);
      disableCastShadow(tree);
      return tree;
    }

    // Deep flattened under-canopy so the crown reads as a broad umbrella.
    addFoliageClump(tree, rand, 0, [0, 0.68, 0], [0.34, 0.17, 0.3]);
    addFoliageClump(tree, rand, 0, [0.13, 0.74, -0.06], [0.24, 0.14, 0.21]);
    // Cool shade lobes billowing asymmetrically around the rim.
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2 + rand() * 0.5;
      const radius = 0.17 + rand() * 0.09;
      addFoliageClump(
        tree,
        rand,
        1,
        [
          Math.cos(angle) * radius,
          0.73 + rand() * 0.08,
          Math.sin(angle) * radius,
        ],
        [0.21 + rand() * 0.05, 0.13 + rand() * 0.03, 0.2 + rand() * 0.05]
      );
    }
    // Sunlit crest pads riding the upper crown.
    for (let i = 0; i < 3; i += 1) {
      const angle = i * 2.399963 + rand() * 0.6;
      const radius = 0.07 + rand() * 0.13;
      addFoliageClump(
        tree,
        rand,
        2,
        [
          Math.cos(angle) * radius,
          0.86 + rand() * 0.07,
          Math.sin(angle) * radius,
        ],
        [0.16 + rand() * 0.04, 0.11 + rand() * 0.025, 0.15 + rand() * 0.04]
      );
    }
    // Weeping hanging pads draped around the outer rim.
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2 + rand() * 0.5;
      const radius = 0.24 + rand() * 0.08;
      addFoliageClump(
        tree,
        rand,
        i % 2 === 0 ? 1 : 2,
        [
          Math.cos(angle) * radius,
          0.5 + rand() * 0.08,
          Math.sin(angle) * radius,
        ],
        [0.1 + rand() * 0.035, 0.19 + rand() * 0.065, 0.1 + rand() * 0.035]
      );
    }
    // Feathery outer sprays to break the round silhouette.
    for (let i = 0; i < 2; i += 1) {
      const angle = i * 2.6 + rand() * 1.4;
      const radius = 0.29 + rand() * 0.06;
      addFoliageClump(
        tree,
        rand,
        i === 0 ? 1 : 2,
        [
          Math.cos(angle) * radius,
          0.66 + rand() * 0.12,
          Math.sin(angle) * radius,
        ],
        [0.11 + rand() * 0.04, 0.06 + rand() * 0.02, 0.08 + rand() * 0.03],
        false,
        true
      );
    }
    installFoliageShadowProxy(tree);
    return tree;
  };

  const buildPine = (rand: () => number, lowDetail = false): THREE.Group => {
    const tree = new THREE.Group();
    const scale = 0.8 + rand() * 0.45;
    tree.scale.setScalar(scale);
    tree.rotation.y = rand() * Math.PI * 2;
    addSketchTrunk(tree, rand, 0.033, 0.066, 0.64, 0.29, [
      0.025,
      0,
      (rand() - 0.5) * 0.09,
    ]);
    if (!lowDetail) {
      for (let b = 0; b < 3; b += 1) {
        addSketchBranch(
          tree,
          rand,
          0.2 - b * 0.03 + rand() * 0.04,
          0.018 - b * 0.002,
          [0, 0.36 + b * 0.13, 0],
          [
            (rand() - 0.5) * 0.25,
            b * 2.1 + rand() * 0.7,
            0.95 + rand() * 0.3,
          ]
        );
      }
    }
    // Stacked ragged conifer tiers (wobbled cones) instead of stacked balls.
    const addTier = (
      role: FoliageRole,
      y: number,
      radius: number,
      height: number,
      offsetX: number,
      offsetZ: number
    ): void => {
      const tier = addMesh(tree, unitCone, mats.foliage, {
        position: [offsetX, y, offsetZ],
        rotation: [
          (rand() - 0.5) * 0.14,
          rand() * Math.PI * 2,
          (rand() - 0.5) * 0.14,
        ],
        scale: [radius, height, radius],
        outline: false,
      });
      tier.userData["foliageRole"] = role / 2;
    };
    if (lowDetail) {
      addTier(0, 0.55, 0.23, 0.32, -0.015, 0.01);
      addTier(1, 0.8, 0.17, 0.28, 0.02, -0.015);
      addTier(2, 1.02, 0.1, 0.24, 0, 0.015);
      disableCastShadow(tree);
      return tree;
    }
    addTier(0, 0.48, 0.25, 0.32, -0.02, 0.015);
    addTier(0, 0.65, 0.22, 0.3, 0.035, -0.02);
    addTier(1, 0.82, 0.18, 0.28, -0.025, 0.025);
    addTier(1, 0.98, 0.13, 0.25, 0.02, -0.01);
    addTier(2, 1.13, 0.08, 0.2, -0.01, 0.01);
    // Asymmetric branch pads breaking the cone outline.
    addFoliageClump(tree, rand, 1, [0.17, 0.56, 0.08], [0.11, 0.07, 0.1]);
    addFoliageClump(tree, rand, 2, [-0.13, 0.74, -0.06], [0.1, 0.07, 0.09]);
    installFoliageShadowProxy(tree);
    return tree;
  };

  const buildOak = (rand: () => number, lowDetail = false): THREE.Group => {
    const tree = new THREE.Group();
    const scale = 0.8 + rand() * 0.45;
    tree.scale.setScalar(scale);
    tree.rotation.y = rand() * Math.PI * 2;
    addSketchTrunk(tree, rand, 0.055, 0.088, 0.52, 0.23, [
      (rand() - 0.5) * 0.08,
      0,
      0.06 + (rand() - 0.5) * 0.12,
    ]);
    if (!lowDetail) {
      // Crooked, wildly angled limbs reaching into the leafy crown.
      for (let b = 0; b < 4; b += 1) {
        addSketchBranch(
          tree,
          rand,
          0.26 + rand() * 0.11,
          0.024 - b * 0.0025,
          [0, 0.29 + b * 0.045, 0],
          [
            (rand() - 0.5) * 0.34,
            b * 1.75 + rand() * 0.9,
            0.62 + rand() * 0.35,
          ]
        );
      }
    }
    const crownX = (rand() - 0.5) * 0.12;
    const crownZ = (rand() - 0.5) * 0.12;
    if (lowDetail) {
      addFoliageClump(tree, rand, 0, [crownX - 0.05, 0.73, crownZ], [0.3, 0.22, 0.28], true);
      addFoliageClump(tree, rand, 1, [crownX + 0.17, 0.76, crownZ + 0.04], [0.21, 0.16, 0.2], true);
      addFoliageClump(tree, rand, 1, [crownX - 0.17, 0.8, crownZ - 0.06], [0.19, 0.15, 0.2], true);
      addFoliageClump(tree, rand, 2, [crownX + 0.07, 0.93, crownZ - 0.02], [0.17, 0.13, 0.16], true);
      addFoliageClump(tree, rand, 2, [crownX - 0.09, 0.95, crownZ + 0.06], [0.13, 0.1, 0.13], true);
      addFoliageClump(tree, rand, 1, [crownX + 0.25, 0.64, crownZ + 0.1], [0.12, 0.13, 0.12], true);
      disableCastShadow(tree);
      return tree;
    }
    // Deep inner crown mass, offset to break the lollipop symmetry.
    addFoliageClump(tree, rand, 0, [crownX - 0.04, 0.72, crownZ + 0.02], [0.31, 0.24, 0.29]);
    addFoliageClump(tree, rand, 0, [crownX + 0.13, 0.77, crownZ - 0.06], [0.23, 0.18, 0.22]);
    // Cool shade crown lobes ringing the mass asymmetrically.
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2 + rand() * 0.55;
      const radius = 0.17 + rand() * 0.08;
      addFoliageClump(
        tree,
        rand,
        1,
        [
          crownX + Math.cos(angle) * radius,
          0.78 + rand() * 0.09,
          crownZ + Math.sin(angle) * radius,
        ],
        [0.21 + rand() * 0.05, 0.16 + rand() * 0.04, 0.2 + rand() * 0.05]
      );
    }
    // Sunlit outer/top clumps clustered toward the warm side.
    for (let i = 0; i < 4; i += 1) {
      const angle = i * 2.399963 + rand() * 0.5;
      const radius = 0.08 + rand() * 0.15;
      addFoliageClump(
        tree,
        rand,
        2,
        [
          crownX + Math.cos(angle) * radius,
          0.9 + rand() * 0.1,
          crownZ + Math.sin(angle) * radius,
        ],
        [0.16 + rand() * 0.045, 0.12 + rand() * 0.035, 0.15 + rand() * 0.045]
      );
    }
    // Low skirt clumps and feathery outer sprays soften the silhouette edge.
    for (let i = 0; i < 2; i += 1) {
      const angle = rand() * Math.PI * 2;
      const radius = 0.24 + rand() * 0.06;
      addFoliageClump(
        tree,
        rand,
        i === 0 ? 0 : 1,
        [
          crownX + Math.cos(angle) * radius,
          0.56 + rand() * 0.07,
          crownZ + Math.sin(angle) * radius,
        ],
        [0.14 + rand() * 0.04, 0.11 + rand() * 0.035, 0.13 + rand() * 0.04]
      );
    }
    for (let i = 0; i < 2; i += 1) {
      const angle = i * 2.7 + rand() * 1.6;
      const radius = 0.28 + rand() * 0.06;
      addFoliageClump(
        tree,
        rand,
        i === 0 ? 1 : 2,
        [
          crownX + Math.cos(angle) * radius,
          0.7 + rand() * 0.14,
          crownZ + Math.sin(angle) * radius,
        ],
        [0.11 + rand() * 0.04, 0.065 + rand() * 0.025, 0.085 + rand() * 0.03],
        false,
        true
      );
    }
    installFoliageShadowProxy(tree);
    return tree;
  };

  // --- Terrain builder -----------------------------------------------------
  const buildTerrain = (state: VillageWorldState): TerrainBuild => {
    const terrainGroup = new THREE.Group();
    terrainGroup.name = "village-terrain";
    const size = state.size;
    const phase = terrainPhase(state.seed);
    const seed = state.seed;
    const terrainProfile = terrainProfileFor(state);
    const offset = ((size - 1) * TILE_SIZE) / 2;
    const heightField = getTerrainHeightField(state);
    const heightAt = (gx: number, gz: number): number =>
      sampleTerrainHeightFromField(heightField, state, gx, gz);

    // Per-cell target heights and colors for the smooth heightfield.
    const cellCount = size * size;
    const cellHeights = new Float32Array(cellCount);
    const cellColors = new Float32Array(cellCount * 3);
    const cellKinds = new Array<TerrainKind>(cellCount);
    const colorScratch = new THREE.Color();
    const washScratch = new THREE.Color();
    // Vertex washes read from the shared painted palette: every terrain kind
    // mixes between one lit and one shade pigment so the island stays a single
    // harmonised picture instead of many unrelated greens.
    const waterLit = new THREE.Color(PAINTED_PALETTE.water.lit);
    const waterShade = new THREE.Color(PAINTED_PALETTE.water.shade);
    const bankLit = new THREE.Color(PAINTED_PALETTE.bank.lit);
    const bankShade = new THREE.Color(PAINTED_PALETTE.bank.shade);
    const meadowLit = new THREE.Color(PAINTED_PALETTE.meadow.lit);
    const meadowShade = new THREE.Color(PAINTED_PALETTE.meadow.shade);
    const hillLit = new THREE.Color(PAINTED_PALETTE.hill.lit);
    const hillShade = new THREE.Color(PAINTED_PALETTE.hill.shade);
    const hillDryLit = new THREE.Color(
      mixPaintedHex(PAINTED_PALETTE.hill.lit, PAINTED_PALETTE.plaster.lit, 0.22)
    );
    const stoneLit = new THREE.Color(PAINTED_PALETTE.stone.lit);
    const stoneShade = new THREE.Color(PAINTED_PALETTE.stone.shade);
    // Damp wet-sand / pebble bank lip where land meets water.
    const wetSandColor = new THREE.Color(
      mixPaintedHex(PAINTED_PALETTE.bank.shade, PAINTED_PALETTE.stone.shade, 0.22)
    );
    const pebbleColor = new THREE.Color(
      mixPaintedHex(PAINTED_PALETTE.stone.shade, PAINTED_PALETTE.bank.shade, 0.28)
    );
    // Cool pooled pigment for the carved brook bed beneath the water plane.
    const waterBedColor = waterShade.clone();
    const waterBedDeepColor = new THREE.Color(
      mixPaintedHex(PAINTED_PALETTE.water.shade, PAINTED_PALETTE.slate.shade, 0.35)
    );

    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const index = z * size + x;
        const cell: TerrainCell | undefined = state.terrain[z]?.[x];
        const kind: TerrainKind = cell?.kind ?? "meadow";
        cellKinds[index] = kind;
        cellHeights[index] = terrainCellHeight(
          kind,
          x,
          z,
          phase,
          terrainProfile.hillHeight
        );
        if (kind === "water") {
          colorScratch
            .copy(waterLit)
            .lerp(
              waterShade,
              terrainWashNoise(x * 0.5, z * 0.5, seed, 0x21) * 0.42
            );
        } else if (kind === "bank") {
          const bankWash = terrainWashNoise(x * 0.35, z * 0.35, seed, 0x22);
          colorScratch
            .copy(bankLit)
            .lerp(bankShade, bankWash)
            .lerp(wetSandColor, 0.18 + bankWash * 0.12);
        } else if (kind === "hill" || kind === "cliff") {
          const hillWash = terrainWashFbm(
            x * 0.24 + 2.1,
            z * 0.24 - 1.4,
            seed,
            0x23
          );
          const hillPool = THREE.MathUtils.smoothstep(hillWash, 0.34, 0.68);
          colorScratch.copy(hillShade).lerp(hillLit, 0.2 + hillPool * 0.6);
        } else {
          const shadeField = terrainWashFbm(
            x * 0.22 + 4.3,
            z * 0.22 - 2.6,
            seed,
            0x25
          );
          colorScratch
            .copy(meadowLit)
            .lerp(meadowShade, THREE.MathUtils.smoothstep(shadeField, 0.34, 0.68));
        }
        cellColors[index * 3] = colorScratch.r;
        cellColors[index * 3 + 1] = colorScratch.g;
        cellColors[index * 3 + 2] = colorScratch.b;
      }
    }

    // Continuous sculpted island heightfield. Four samples per tile give the
    // crisp sunken brook shoreline enough resolution to read at a glance.
    const segments = size * TERRAIN_MESH_SEGMENTS_PER_TILE;
    const terrainGeo = new THREE.PlaneGeometry(
      size * TILE_SIZE,
      size * TILE_SIZE,
      segments,
      segments
    );
    terrainGeo.rotateX(-Math.PI / 2);
    geometryOwner.set(terrainGeo, "owned");
    const position = terrainGeo.attributes.position as THREE.BufferAttribute;
    const vertexColors = new Float32Array(position.count * 3);
    const landMask = new Float32Array(position.count);
    const waterMasks = new Float32Array(position.count);
    const shoreLipMasks = new Float32Array(position.count);
    const hillBlends = new Float32Array(position.count);
    const dampMasks = new Float32Array(position.count);
    const waterCoverages = new Float32Array(position.count);
    const sigmaDenom = 2 * TERRAIN_SAMPLE_SIGMA * TERRAIN_SAMPLE_SIGMA;
    const shoreSigmaDenom = 2 * SHORE_SAMPLE_SIGMA * SHORE_SAMPLE_SIGMA;

    for (let i = 0; i < position.count; i += 1) {
      const vx = position.getX(i);
      const vz = position.getZ(i);
      const [gx, gz] = warpHorizontal(
        vx / TILE_SIZE + offset,
        vz / TILE_SIZE + offset,
        phase
      );
      const minX = Math.max(0, Math.floor(gx - TERRAIN_SAMPLE_RADIUS));
      const maxX = Math.min(size - 1, Math.ceil(gx + TERRAIN_SAMPLE_RADIUS));
      const minZ = Math.max(0, Math.floor(gz - TERRAIN_SAMPLE_RADIUS));
      const maxZ = Math.min(size - 1, Math.ceil(gz + TERRAIN_SAMPLE_RADIUS));
      let weightSum = 0;
      let colorR = 0;
      let colorG = 0;
      let colorB = 0;
      let waterWeight = 0;
      let waterHeightSum = 0;
      let bankWeight = 0;
      let hillWeight = 0;
      let hillHeightSum = 0;
      let landWeightSum = 0;
      let landNonHillWeight = 0;
      let landNonHillHeightSum = 0;
      let shoreWeightTotal = 0;
      let shoreWaterWeight = 0;

      for (let cz = minZ; cz <= maxZ; cz += 1) {
        for (let cx = minX; cx <= maxX; cx += 1) {
          const dx = cx - gx;
          const dz = cz - gz;
          const distSq = dx * dx + dz * dz;
          if (distSq > TERRAIN_SAMPLE_RADIUS * TERRAIN_SAMPLE_RADIUS) continue;
          const weight = Math.exp(-distSq / sigmaDenom);
          const index = cz * size + cx;
          const kind = cellKinds[index]!;
          const cellHeight = cellHeights[index]!;
          weightSum += weight;
          colorR += weight * cellColors[index * 3]!;
          colorG += weight * cellColors[index * 3 + 1]!;
          colorB += weight * cellColors[index * 3 + 2]!;
          if (kind === "hill" || kind === "cliff") {
            hillWeight += weight;
            hillHeightSum += weight * cellHeight;
            landWeightSum += weight;
          } else if (kind === "water") {
            waterWeight += weight;
            waterHeightSum += weight * cellHeight;
          } else {
            if (kind === "bank") bankWeight += weight;
            landWeightSum += weight;
            landNonHillWeight += weight;
            landNonHillHeightSum += weight * cellHeight;
          }
          if (distSq <= SHORE_SAMPLE_RADIUS_SQ) {
            const shoreWeight = Math.exp(-distSq / shoreSigmaDenom);
            shoreWeightTotal += shoreWeight;
            if (kind === "water") shoreWaterWeight += shoreWeight;
          }
        }
      }

      let evaluatedHeight = MEADOW_CELL_HEIGHT;
      if (weightSum > 0) {
        const sample = evaluateTerrainVertexHeight(
          {
            weightSum,
            landWeightSum,
            hillWeight,
            hillHeightSum,
            waterWeight,
            waterHeightSum,
            landNonHillWeight,
            landNonHillHeightSum,
            shoreWeightTotal,
            shoreWaterWeight,
          },
          vx,
          vz,
          phase,
          terrainProfile
        );
        evaluatedHeight = sample.height;
        position.setY(i, sample.height);
        vertexColors[i * 3] = colorR / weightSum;
        vertexColors[i * 3 + 1] = colorG / weightSum;
        vertexColors[i * 3 + 2] = colorB / weightSum;
        landMask[i] = Math.max(
          0,
          1 - (waterWeight + bankWeight) / weightSum
        );
        waterMasks[i] = sample.waterMask;
        waterCoverages[i] = sample.waterCoverage;
        shoreLipMasks[i] =
          (1 - sample.waterMask) *
          THREE.MathUtils.smoothstep(sample.waterCoverage, 0.03, 0.32);
        hillBlends[i] = sample.cliffCurve;
        const nearWater = (bankWeight + waterWeight * 0.7) / weightSum;
        dampMasks[i] =
          THREE.MathUtils.smoothstep(nearWater, 0.08, 0.44) *
          (1 - sample.waterMask);
      } else {
        position.setY(i, MEADOW_CELL_HEIGHT);
        vertexColors[i * 3] = meadowLit.r;
        vertexColors[i * 3 + 1] = meadowLit.g;
        vertexColors[i * 3 + 2] = meadowLit.b;
        landMask[i] = 1;
        waterMasks[i] = 0;
        waterCoverages[i] = 0;
        shoreLipMasks[i] = 0;
        hillBlends[i] = 0;
        dampMasks[i] = 0;
      }
      // Seed the shared heightfield cache from the vertices we just evaluated
      // so ground placement / overlays never re-run the Gaussian kernel loop.
      if (!heightField.complete) {
        const ix = Math.round(
          (vx / TILE_SIZE + offset + 0.5) * TERRAIN_MESH_SEGMENTS_PER_TILE
        );
        const iz = Math.round(
          (vz / TILE_SIZE + offset + 0.5) * TERRAIN_MESH_SEGMENTS_PER_TILE
        );
        if (
          ix >= 0 &&
          iz >= 0 &&
          ix < heightField.cols &&
          iz < heightField.cols
        ) {
          heightField.heights[iz * heightField.cols + ix] = evaluatedHeight;
        }
      }
    }
    heightField.complete = true;
    position.needsUpdate = true;
    terrainGeo.computeVertexNormals();

    // Color land by kind and local slope (warm limestone cliffs), then lay a
    // distinct wet-sand / pebble lip along the water's edge and a cool pooled
    // wash into the sunken brook bed so water and land read apart instantly.
    const normalAttribute = terrainGeo.attributes
      .normal as THREE.BufferAttribute;
    for (let i = 0; i < position.count; i += 1) {
      const ny = Math.max(normalAttribute.getY(i), 0.02);
      const slope = Math.sqrt(Math.max(0, 1 - ny * ny)) / ny;
      const cliffBlend =
        THREE.MathUtils.smoothstep(slope, 0.18, 0.55) * landMask[i]!;
      const vx = position.getX(i);
      const vz = position.getZ(i);
      let r = vertexColors[i * 3]!;
      let g = vertexColors[i * 3 + 1]!;
      let b = vertexColors[i * 3 + 2]!;
      const land = landMask[i]!;
      const visibleLand = 1 - waterMasks[i]!;

      if (land > 0.001) {
        // Hill crests lift toward the shared lit hill pigment while their
        // lower slopes rest in the cool shade tone.
        const hillBlend = hillBlends[i]!;
        if (hillBlend > 0.001) {
          const crest =
            THREE.MathUtils.smoothstep(position.getY(i), 0.78, 1.06) *
            hillBlend *
            land;
          if (crest > 0.001) {
            r = THREE.MathUtils.lerp(r, hillLit.r, crest * 0.32);
            g = THREE.MathUtils.lerp(g, hillLit.g, crest * 0.32);
            b = THREE.MathUtils.lerp(b, hillLit.b, crest * 0.32);
          }
          // Broken wash: pooled cool hollows, sunlit dry-brush ridges and
          // streaked pigment so each knoll keeps painted form in every season.
          const hillPatch = terrainWashFbm(
            vx * 0.72 + 5.3,
            vz * 0.72 - 2.1,
            seed,
            0x43
          );
          const hillDry = terrainWashFbm(
            vx * 1.55 - 3.7,
            vz * 0.82 + 6.9,
            seed,
            0x47
          );
          const hillPool = THREE.MathUtils.smoothstep(hillPatch, 0.3, 0.72);
          const dryBrush = THREE.MathUtils.smoothstep(hillDry, 0.55, 0.86);
          colorScratch.copy(hillShade).lerp(hillLit, 0.18 + hillPool * 0.62);
          const hillWashWeight = hillBlend * land * 0.42;
          r = THREE.MathUtils.lerp(r, colorScratch.r, hillWashWeight);
          g = THREE.MathUtils.lerp(g, colorScratch.g, hillWashWeight);
          b = THREE.MathUtils.lerp(b, colorScratch.b, hillWashWeight);
          if (dryBrush > 0.001) {
            const streakWeight = dryBrush * hillBlend * land * 0.26;
            r = THREE.MathUtils.lerp(r, hillDryLit.r, streakWeight);
            g = THREE.MathUtils.lerp(g, hillDryLit.g, streakWeight);
            b = THREE.MathUtils.lerp(b, hillDryLit.b, streakWeight);
          }
        }
      }

      // Moisture pulls banks gently toward the shared cool bank shade.
      const damp = dampMasks[i]! * visibleLand;
      if (damp > 0.001) {
        const dampNoise = terrainWashNoise(
          vx * 0.86 + 7.7,
          vz * 0.86 - 4.1,
          seed,
          0x37
        );
        washScratch.copy(bankShade).lerp(stoneShade, dampNoise * 0.28);
        const dampStrength = damp * 0.4;
        r = THREE.MathUtils.lerp(r, washScratch.r, dampStrength);
        g = THREE.MathUtils.lerp(g, washScratch.g, dampStrength);
        b = THREE.MathUtils.lerp(b, washScratch.b, dampStrength);
      }

      if (cliffBlend > 0.001) {
        const t =
          0.5 +
          0.5 *
            Math.sin(
              vx * 0.9 +
                vz * 0.65 +
                phase * 0.7 +
                Math.sin((vx - vz) * 0.55) * 1.1
            );
        colorScratch.copy(stoneLit).lerp(stoneShade, t);
        r = THREE.MathUtils.lerp(r, colorScratch.r, cliffBlend);
        g = THREE.MathUtils.lerp(g, colorScratch.g, cliffBlend);
        b = THREE.MathUtils.lerp(b, colorScratch.b, cliffBlend);
      }

      const shoreLip = shoreLipMasks[i]!;
      if (shoreLip > 0.001) {
        const pebbleMix =
          0.5 +
          0.5 *
            Math.sin(
              vx * 13.7 +
                vz * 8.9 +
                phase * 2.1 +
                Math.sin(vx * 5.3 - vz * 6.7) * 1.4
            );
        // Fine pebble stipple breaks the damp sand lip into painted flecks.
        const pebbleSpeckle = THREE.MathUtils.smoothstep(
          terrainWashNoise(vx * 5.2 + 2.3, vz * 5.2 - 4.1, seed, 0x54),
          0.56,
          0.8
        );
        colorScratch
          .copy(wetSandColor)
          .lerp(
            pebbleColor,
            Math.min(1, pebbleMix * 0.5 + pebbleSpeckle * 0.45)
          );
        const lipBlend = Math.min(1, shoreLip * 0.98);
        r = THREE.MathUtils.lerp(r, colorScratch.r, lipBlend);
        g = THREE.MathUtils.lerp(g, colorScratch.g, lipBlend);
        b = THREE.MathUtils.lerp(b, colorScratch.b, lipBlend);
      }

      const waterMask = waterMasks[i]!;
      if (waterMask > 0.001) {
        const depthT =
          0.5 + 0.5 * Math.sin(vx * 1.35 + vz * 0.95 + phase * 0.8);
        colorScratch
          .copy(waterBedColor)
          .lerp(waterBedDeepColor, depthT * 0.45);
        r = THREE.MathUtils.lerp(r, colorScratch.r, waterMask * 0.88);
        g = THREE.MathUtils.lerp(g, colorScratch.g, waterMask * 0.88);
        b = THREE.MathUtils.lerp(b, colorScratch.b, waterMask * 0.88);
      }

      vertexColors[i * 3] = r;
      vertexColors[i * 3 + 1] = g;
      vertexColors[i * 3 + 2] = b;
    }
    terrainGeo.setAttribute(
      "color",
      new THREE.BufferAttribute(vertexColors, 3)
    );

    const terrainMesh = new THREE.Mesh(terrainGeo, mats.terrain);
    terrainMesh.name = "village-island-surface";
    // The sculpted island receives shadows from buildings/trees but does not
    // need to be drawn a second time into the shadow map: its slope shading is
    // already baked into vertex colors, and skipping the shadow pass saves the
    // single largest shadow-mesh triangle block in the scene.
    terrainMesh.castShadow = false;
    terrainMesh.receiveShadow = true;
    terrainGroup.add(terrainMesh);

    // Continuous shimmering water plane. The water look is entirely in the
    // fragment shader (no vertex displacement), so a single quad is enough.
    const waterGeo = new THREE.PlaneGeometry(
      size * TILE_SIZE * 1.02,
      size * TILE_SIZE * 1.02,
      1,
      1
    );
    waterGeo.rotateX(-Math.PI / 2);
    geometryOwner.set(waterGeo, "owned");
    const waterMesh = addMesh(terrainGroup, waterGeo, waterPlaneMaterial, {
      position: [0, WATER_PLANE_Y, 0],
      outline: false,
      castShadow: false,
      receiveShadow: true,
    });
    waterMesh.name = "village-water-plane";
    waterMesh.renderOrder = 1;
    waterMesh.userData.dynamic = true;

    // --- Organic shoreline dressing: foam, boulders, reeds ----
    const cardinals: ReadonlyArray<readonly [number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    const kindAt = (x: number, z: number): string | undefined =>
      x >= 0 && z >= 0 && x < size && z < size
        ? state.terrain[z]?.[x]?.kind
        : undefined;
    const occupiedNear = (x: number, z: number, radius: number): boolean => {
      for (let dz = -radius; dz <= radius; dz += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          if ((state.heights.get(`${x + dx},${z + dz}`) ?? 0) > 0) return true;
        }
      }
      return false;
    };
    // Interior brook water is flanked by banks on opposing sides, while open
    // coastal water only meets land on one side.
    const isBrookWaterCell = (x: number, z: number): boolean => {
      if (kindAt(x, z) !== "water") return false;
      const landOnSide = (dirX: number, dirZ: number): boolean => {
        for (let step = 1; step <= 2; step += 1) {
          for (let lateral = -1; lateral <= 1; lateral += 1) {
            const sampleX = x + dirX * step + (dirZ !== 0 ? lateral : 0);
            const sampleZ = z + dirZ * step + (dirX !== 0 ? lateral : 0);
            const kind = kindAt(sampleX, sampleZ);
            if (kind !== undefined && kind !== "water") return true;
          }
        }
        return false;
      };
      return (
        (landOnSide(-1, 0) && landOnSide(1, 0)) ||
        (landOnSide(0, -1) && landOnSide(0, 1))
      );
    };

    const hasBrookWaterNear = (x: number, z: number, radius: number): boolean => {
      for (let dz = -radius; dz <= radius; dz += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          if (isBrookWaterCell(x + dx, z + dz)) return true;
        }
      }
      return false;
    };

    const flowAngleCache = new Map<string, number>();
    /** Local brook-flow angle (world XZ) from nearby water-cell covariance. */
    const brookFlowAngle = (x: number, z: number): number => {
      const key = `${x},${z}`;
      const cached = flowAngleCache.get(key);
      if (cached !== undefined) return cached;
      let sumX = 0;
      let sumZ = 0;
      let sumXX = 0;
      let sumZZ = 0;
      let sumXZ = 0;
      let samples = 0;
      for (let dz = -2; dz <= 2; dz += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          if (dx === 0 && dz === 0) continue;
          if (!isBrookWaterCell(x + dx, z + dz)) continue;
          sumX += dx;
          sumZ += dz;
          sumXX += dx * dx;
          sumZZ += dz * dz;
          sumXZ += dx * dz;
          samples += 1;
        }
      }
      if (samples === 0) {
        flowAngleCache.set(key, Math.PI / 2);
        return Math.PI / 2;
      }
      const meanX = sumX / samples;
      const meanZ = sumZ / samples;
      const covXX = sumXX / samples - meanX * meanX;
      const covZZ = sumZZ / samples - meanZ * meanZ;
      const covXZ = sumXZ / samples - meanX * meanZ;
      const angle = 0.5 * Math.atan2(2 * covXZ, covXX - covZZ);
      flowAngleCache.set(key, angle);
      return angle;
    };

    const terrainSwayers: SwayEntry[] = [];
    const brookCurrents: BrookCurrentEntry[] = [];
    const addSway = (
      object: THREE.Object3D,
      phase: number,
      speed: number,
      amount: number
    ): void => {
      terrainSwayers.push({
        object,
        phase,
        speed,
        amount,
        baseX: object.rotation.x,
        baseZ: object.rotation.z,
      });
    };

    // --- Painted foam brush strokes (batched into one transparent mesh) ----
    // Each stroke is a soft tapered ribbon with per-vertex alpha that fades
    // across its width and ends, so shoreline foam reads as a cream wash
    // hugging the bank rather than a row of hard white dashes.
    const foamPositions: number[] = [];
    const foamColors: number[] = [];
    const foamIndices: number[] = [];
    const foamAcross = [-1, -0.35, 0.35, 1];
    const foamAcrossAlpha = [0, 0.9, 0.9, 0];
    const foamCols = foamAcross.length;
    const foamRows = 7;
    const addFoamRibbon = (
      startX: number,
      startZ: number,
      endX: number,
      endZ: number,
      controlX: number,
      controlZ: number,
      halfWidth: number,
      alpha: number,
      y: number,
      taper = 0.58
    ): void => {
      const baseVertex = foamPositions.length / 3;
      for (let row = 0; row <= foamRows; row += 1) {
        const t = row / foamRows;
        const omt = 1 - t;
        const px =
          omt * omt * startX + 2 * omt * t * controlX + t * t * endX;
        const pz =
          omt * omt * startZ + 2 * omt * t * controlZ + t * t * endZ;
        const tx =
          2 * omt * (controlX - startX) + 2 * t * (endX - controlX);
        const tz =
          2 * omt * (controlZ - startZ) + 2 * t * (endZ - controlZ);
        const tangentLength = Math.hypot(tx, tz) || 1;
        const nx = -tz / tangentLength;
        const nz = tx / tangentLength;
        const alongFade = Math.pow(Math.sin(Math.PI * t), taper);
        const width = halfWidth * (0.4 + 0.6 * alongFade);
        for (let col = 0; col < foamCols; col += 1) {
          const across = foamAcross[col]!;
          foamPositions.push(
            px + nx * across * width,
            y,
            pz + nz * across * width
          );
          const a = alpha * alongFade * foamAcrossAlpha[col]!;
          foamColors.push(1, 0.985, 0.945, a);
        }
      }
      for (let row = 0; row < foamRows; row += 1) {
        for (let col = 0; col < foamCols - 1; col += 1) {
          const a = baseVertex + row * foamCols + col;
          const b = a + 1;
          const c = a + foamCols;
          const d = c + 1;
          foamIndices.push(a, b, c, b, d, c);
        }
      }
    };

    // --- Contour-hugging painted foam along every smooth shoreline --------
    // Extract iso-contours from the same water-coverage lattice that sculpts
    // the banks, then paint tapered cream strokes just inside the water edge.
    const contourCols = segments + 1;
    const contourStep = TILE_SIZE / TERRAIN_MESH_SEGMENTS_PER_TILE;
    const contourOrigin = -(offset + 0.5 * TILE_SIZE);
    const coverageGrid = new Float32Array(contourCols * contourCols);
    for (let i = 0; i < position.count; i += 1) {
      const k = Math.round((position.getX(i) - contourOrigin) / contourStep);
      const j = Math.round((position.getZ(i) - contourOrigin) / contourStep);
      if (k >= 0 && k < contourCols && j >= 0 && j < contourCols) {
        coverageGrid[j * contourCols + k] = waterCoverages[i] ?? 0;
      }
    }
    const sampleCoverage = (wx: number, wz: number): number => {
      const fx = (wx - contourOrigin) / contourStep;
      const fz = (wz - contourOrigin) / contourStep;
      const x0 = Math.max(0, Math.min(contourCols - 1, Math.floor(fx)));
      const z0 = Math.max(0, Math.min(contourCols - 1, Math.floor(fz)));
      const x1 = Math.min(contourCols - 1, x0 + 1);
      const z1 = Math.min(contourCols - 1, z0 + 1);
      const tx = Math.max(0, Math.min(1, fx - x0));
      const tz = Math.max(0, Math.min(1, fz - z0));
      const v00 = coverageGrid[z0 * contourCols + x0] ?? 0;
      const v10 = coverageGrid[z0 * contourCols + x1] ?? 0;
      const v01 = coverageGrid[z1 * contourCols + x0] ?? 0;
      const v11 = coverageGrid[z1 * contourCols + x1] ?? 0;
      return (
        (v00 * (1 - tx) + v10 * tx) * (1 - tz) +
        (v01 * (1 - tx) + v11 * tx) * tz
      );
    };
    const waterSideNormal = (wx: number, wz: number): [number, number] => {
      const eps = contourStep;
      const dx =
        sampleCoverage(wx + eps, wz) - sampleCoverage(wx - eps, wz);
      const dz =
        sampleCoverage(wx, wz + eps) - sampleCoverage(wx, wz - eps);
      const len = Math.hypot(dx, dz);
      if (len < 1e-5) return [0, 0];
      return [dx / len, dz / len];
    };
    const shoreContours = extractShoreContours(
      coverageGrid,
      contourCols,
      SHORE_FOAM_COVERAGE,
      contourOrigin,
      contourStep
    );
    for (let contourIndex = 0; contourIndex < shoreContours.length; contourIndex += 1) {
      const contour = shoreContours[contourIndex]!;
      if (contour.length < 2) continue;
      const cumulative: number[] = [0];
      for (let i = 1; i < contour.length; i += 1) {
        const prev = contour[i - 1]!;
        const cur = contour[i]!;
        cumulative.push(
          cumulative[i - 1]! + Math.hypot(cur.x - prev.x, cur.z - prev.z)
        );
      }
      const totalLength = cumulative[cumulative.length - 1]!;
      if (totalLength < 0.32) continue;
      const pointAt = (s: number): readonly [number, number] => {
        const dist = Math.max(0, Math.min(totalLength, s));
        let lo = 0;
        let hi = cumulative.length - 1;
        while (lo + 1 < hi) {
          const mid = (lo + hi) >> 1;
          if (cumulative[mid]! <= dist) lo = mid;
          else hi = mid;
        }
        const a = contour[lo]!;
        const b = contour[hi]!;
        const span = cumulative[hi]! - cumulative[lo]!;
        const t = span > 1e-6 ? (dist - cumulative[lo]!) / span : 0;
        return [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t];
      };
      let cursor = 0.05;
      while (cursor < totalLength - 0.08) {
        const cursorPoint = pointAt(cursor);
        const strokeRand = mulberry32(
          hashCellInt(
            Math.round(cursorPoint[0] * 17),
            Math.round(cursorPoint[1] * 17),
            state.seed,
            0x5b0
          ) >>> 0
        );
        const skip = strokeRand();
        const strokeLength = Math.min(
          0.34 + strokeRand() * 0.5,
          totalLength - cursor
        );
        const gap = 0.14 + strokeRand() * 0.34;
        if (skip > 0.16 && strokeLength > 0.18) {
          const s0 = cursor;
          const sm = cursor + strokeLength * 0.5;
          const s1 = cursor + strokeLength;
          const p0 = pointAt(s0);
          const pm = pointAt(sm);
          const p1 = pointAt(s1);
          const n0 = waterSideNormal(p0[0], p0[1]);
          const nm = waterSideNormal(pm[0], pm[1]);
          const n1 = waterSideNormal(p1[0], p1[1]);
          const startX = p0[0] + n0[0] * (0.028 + strokeRand() * 0.03);
          const startZ = p0[1] + n0[1] * (0.028 + strokeRand() * 0.03);
          const midInset = 0.05 + strokeRand() * 0.06;
          const midX = pm[0] + nm[0] * midInset;
          const midZ = pm[1] + nm[1] * midInset;
          const endX = p1[0] + n1[0] * (0.028 + strokeRand() * 0.03);
          const endZ = p1[1] + n1[1] * (0.028 + strokeRand() * 0.03);
          const bulge = 0.015 + strokeRand() * 0.035;
          const bowX = midX + nm[0] * bulge * 0.5;
          const bowZ = midZ + nm[1] * bulge * 0.5;
          addFoamRibbon(
            startX,
            startZ,
            endX,
            endZ,
            2 * bowX - 0.5 * (startX + endX),
            2 * bowZ - 0.5 * (startZ + endZ),
            0.026 + strokeRand() * 0.03,
            0.5 + strokeRand() * 0.34,
            WATER_PLANE_Y + 0.02,
            0.62
          );
          if (strokeRand() < 0.3) {
            const wispStart = Math.min(
              totalLength,
              s0 + strokeLength * (0.2 + strokeRand() * 0.35)
            );
            const wispEnd = Math.min(
              totalLength,
              wispStart + strokeLength * 0.5
            );
            if (wispEnd - wispStart > 0.15) {
              const a = pointAt(wispStart);
              const b = pointAt(wispEnd);
              const ma = pointAt((wispStart + wispEnd) * 0.5);
              const na = waterSideNormal(a[0], a[1]);
              const nm2 = waterSideNormal(ma[0], ma[1]);
              const nb = waterSideNormal(b[0], b[1]);
              const inner = 0.11 + strokeRand() * 0.06;
              const ax = a[0] + na[0] * inner;
              const az = a[1] + na[1] * inner;
              const mx = ma[0] + nm2[0] * inner;
              const mz = ma[1] + nm2[1] * inner;
              const bx = b[0] + nb[0] * inner;
              const bz = b[1] + nb[1] * inner;
              addFoamRibbon(
                ax,
                az,
                bx,
                bz,
                2 * mx - 0.5 * (ax + bx),
                2 * mz - 0.5 * (az + bz),
                0.016 + strokeRand() * 0.016,
                0.3 + strokeRand() * 0.22,
                WATER_PLANE_Y + 0.014,
                0.7
              );
            }
          }
        }
        cursor += strokeLength + gap;
      }
    }

    // Painterly brook currents, river stones and reeds in the wash.
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        if (kindAt(x, z) !== "water") continue;
        const waterPoint = gridPoint(x, z, size, 0);
        const rand = cellRand(x, z, state.seed, 0x101);

        // Delicate elongated cream-white current streaks following the brook.
        if (isBrookWaterCell(x, z)) {
          const flowAngle = brookFlowAngle(x, z);
          const flowX = Math.cos(flowAngle);
          const flowZ = Math.sin(flowAngle);
          const crossX = -flowZ;
          const crossZ = flowX;
          const streakCount =
            rand() < 0.42 ? (rand() < 0.18 ? 2 : 1) : 0;
          for (let i = 0; i < streakCount; i += 1) {
            const lateral = (rand() - 0.5) * 0.42;
            const advance = (rand() - 0.5) * 0.5;
            const streakAngle = flowAngle + (rand() - 0.5) * 0.1;
            const streakX =
              waterPoint.x + flowX * advance + crossX * lateral;
            const streakZ =
              waterPoint.z + flowZ * advance + crossZ * lateral;
            const halfLength = 0.14 + rand() * 0.22;
            const halfWidth = 0.014 + rand() * 0.012;
            brookCurrents.push({
              originX: streakX,
              originY: WATER_PLANE_Y + 0.016 + i * 0.002,
              originZ: streakZ,
              rotationY: -streakAngle,
              flowX,
              flowZ,
              phase: hashCell(x, z, state.seed, 0x111 + i * 17),
              speed:
                0.16 + hashCell(x, z, state.seed, 0x112 + i * 17) * 0.12,
              span:
                0.32 + hashCell(x, z, state.seed, 0x113 + i * 17) * 0.22,
              baseScaleX: halfLength,
              baseScaleZ: halfWidth,
            });
          }
        }

        const bankNeighbors: Array<readonly [number, number]> = [];
        for (const dir of cardinals) {
          if (kindAt(x + dir[0], z + dir[1]) === "bank") bankNeighbors.push(dir);
        }
        if (bankNeighbors.length === 0) continue;
        const bankDir = bankNeighbors[Math.floor(rand() * bankNeighbors.length)]!;
        const tangentX = -bankDir[1];
        const tangentZ = bankDir[0];

        // Smooth river stone nestled in the wash, ringed by a foam crescent.
        if (rand() < 0.08) {
          const along = (rand() - 0.5) * 0.5;
          const stoneX =
            waterPoint.x + bankDir[0] * 0.32 + tangentX * along;
          const stoneZ =
            waterPoint.z + bankDir[1] * 0.32 + tangentZ * along;
          const sx = 0.045 + rand() * 0.05;
          const sy = 0.028 + rand() * 0.028;
          const sz = 0.045 + rand() * 0.045;
          const stoneRoll = rand();
          const stoneMat =
            stoneRoll < 0.35
              ? mats.mossRock
              : stoneRoll < 0.7
                ? mats.riverStoneDark
                : mats.riverStone;
          addMesh(terrainGroup, rockGeo, stoneMat, {
            position: [stoneX, WATER_PLANE_Y - sy * 0.35, stoneZ],
            rotation: [0, rand() * Math.PI * 2, 0],
            scale: [sx, sy, sz],
            outline: false,
            castShadow: false,
          });
          const arcRadius = Math.max(sx, sz) * 1.28 + 0.016;
          const arcCount = rand() < 0.45 ? 2 : 1;
          for (let arc = 0; arc < arcCount; arc += 1) {
            const arcAngle = rand() * Math.PI * 2;
            const arcHalf = 0.5 + rand() * 0.4;
            const a0 = arcAngle - arcHalf;
            const a1 = arcAngle + arcHalf;
            const arcStartX = stoneX + Math.cos(a0) * arcRadius;
            const arcStartZ = stoneZ + Math.sin(a0) * arcRadius;
            const arcEndX = stoneX + Math.cos(a1) * arcRadius;
            const arcEndZ = stoneZ + Math.sin(a1) * arcRadius;
            const controlR = arcRadius * (2 - Math.cos(arcHalf));
            addFoamRibbon(
              arcStartX,
              arcStartZ,
              arcEndX,
              arcEndZ,
              stoneX + Math.cos(arcAngle) * controlR,
              stoneZ + Math.sin(arcAngle) * controlR,
              0.02 + rand() * 0.016,
              0.5 + rand() * 0.32,
              WATER_PLANE_Y + 0.021,
              0.5
            );
          }
        }
      }
    }

    // Weathered rocky outcrops breaking the water at cliff feet.
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        if (kindAt(x, z) !== "water") continue;
        const waterPoint = gridPoint(x, z, size, 0);
        for (let dirIndex = 0; dirIndex < cardinals.length; dirIndex += 1) {
          const dir = cardinals[dirIndex]!;
          const neighborKind = kindAt(x + dir[0], z + dir[1]);
          if (neighborKind !== "cliff") continue;
          const rand = cellRand(x, z, state.seed, 0x202 + dirIndex * 17);
          const tangentX = -dir[1];
          const tangentZ = dir[0];
          // Weathered rocky outcrop breaking the water at the cliff foot.
          if (rand() < 0.34) {
            const along = (rand() - 0.5) * 0.5;
            const rockX =
              waterPoint.x + dir[0] * (0.32 + rand() * 0.1) + tangentX * along;
            const rockZ =
              waterPoint.z + dir[1] * (0.32 + rand() * 0.1) + tangentZ * along;
            const sx = 0.05 + rand() * 0.06;
            const sy = 0.03 + rand() * 0.04;
            const sz = 0.05 + rand() * 0.055;
            addMesh(
              terrainGroup,
              rockGeo,
              rand() < 0.55 ? mats.mossRock : mats.riverStoneDark,
              {
                position: [rockX, WATER_PLANE_Y + sy * 0.35, rockZ],
                rotation: [0, rand() * Math.PI * 2, 0],
                scale: [sx, sy, sz],
                outline: false,
                castShadow: false,
              }
            );
          }
        }
      }
    }

    // Rounded mossy boulders tucked along bank edges.
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        if (kindAt(x, z) !== "bank") continue;
        const waterNeighbors: Array<readonly [number, number]> = [];
        for (const dir of cardinals) {
          if (kindAt(x + dir[0], z + dir[1]) === "water") {
            waterNeighbors.push(dir);
          }
        }
        if (waterNeighbors.length === 0) continue;
        const rand = cellRand(x, z, state.seed, 0x303);
        if (rand() > 0.44) continue;
        const bankPoint = gridPoint(x, z, size, 0);
        const dir =
          waterNeighbors[Math.floor(rand() * waterNeighbors.length)]!;
        const tangentX = -dir[1];
        const tangentZ = dir[0];
        const boulderCount = 1 + Math.floor(rand() * 3);
        for (let i = 0; i < boulderCount; i += 1) {
          const along = (rand() - 0.5) * 0.58;
          const inward = 0.28 + rand() * 0.17;
          const bx =
            bankPoint.x + dir[0] * inward + tangentX * along;
          const bz =
            bankPoint.z + dir[1] * inward + tangentZ * along;
          const sx = 0.07 + rand() * 0.075;
          const sy = 0.05 + rand() * 0.05;
          const sz = 0.06 + rand() * 0.075;
          const roll = rand();
          const rockMat =
            roll < 0.38
              ? mats.mossRock
              : roll < 0.72
                ? mats.riverStoneDark
                : mats.riverStone;
          const bx0 = bx;
          const bz0 = bz;
          const boulderY = heightAt(bx0 + offset, bz0 + offset);
          addMesh(terrainGroup, rockGeo, rockMat, {
            position: [bx0, boulderY + sy * 0.45, bz0],
            rotation: [0, rand() * Math.PI * 2, 0],
            scale: [sx, sy, sz],
            outline: false,
          });
          // Soft pale foam lapping around the boulder's water side.
          if (rand() < 0.56) {
            const baseAngle = Math.atan2(dir[1], dir[0]);
            const arcRadius = Math.max(sx, sz) * 1.35 + 0.03;
            for (let side = -1; side <= 1; side += 1) {
              const centerAngle = baseAngle + side * 0.55;
              const arcHalf = 0.42;
              const a0 = centerAngle - arcHalf;
              const a1 = centerAngle + arcHalf;
              const arcStartX = bx0 + Math.cos(a0) * arcRadius;
              const arcStartZ = bz0 + Math.sin(a0) * arcRadius;
              const arcEndX = bx0 + Math.cos(a1) * arcRadius;
              const arcEndZ = bz0 + Math.sin(a1) * arcRadius;
              const controlR = arcRadius * (2 - Math.cos(arcHalf));
              addFoamRibbon(
                arcStartX,
                arcStartZ,
                arcEndX,
                arcEndZ,
                bx0 + Math.cos(centerAngle) * controlR,
                bz0 + Math.sin(centerAngle) * controlR,
                0.022 + rand() * 0.018,
                0.46 + rand() * 0.28,
                WATER_PLANE_Y + 0.018,
                0.6
              );
            }
          }
          if (rand() < 0.42) {
            addMesh(terrainGroup, bushSphere, mats.brushGreen, {
              position: [bx0, boulderY + sy * 0.95, bz0],
              rotation: [0, rand() * Math.PI, 0],
              scale: [sx * 0.62, sy * 0.28, sz * 0.62],
              outline: false,
              castShadow: false,
            });
          }
        }
      }
    }

    // Finalize the merged painted foam mesh for the whole island.
    if (foamPositions.length > 0) {
      const foamGeometry = new THREE.BufferGeometry();
      foamGeometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(foamPositions, 3)
      );
      foamGeometry.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(foamColors, 4)
      );
      const foamNormals = new Float32Array(foamPositions.length);
      for (let i = 1; i < foamNormals.length; i += 3) foamNormals[i] = 1;
      foamGeometry.setAttribute(
        "normal",
        new THREE.BufferAttribute(foamNormals, 3)
      );
      foamGeometry.setIndex(foamIndices);
      foamGeometry.computeBoundingSphere();
      geometryOwner.set(foamGeometry, "owned");
      const foamMesh = new THREE.Mesh(foamGeometry, mats.foamStroke);
      foamMesh.name = "village-brook-foam";
      foamMesh.renderOrder = 2;
      foamMesh.castShadow = false;
      foamMesh.receiveShadow = false;
      terrainGroup.add(foamMesh);
    }

    // --- Lush multi-species woodland framing the open central glade --------
    const worldTrees = (state as VillageWorldStateWithTrees).trees;
    const hasPlantedNear = (x: number, z: number, radius: number): boolean => {
      if (!worldTrees || worldTrees.size === 0) return false;
      for (let dz = -radius; dz <= radius; dz += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          if (worldTrees.has(`${x + dx},${z + dz}`)) return true;
        }
      }
      return false;
    };

    const center = (size - 1) / 2;
    const gladeRadius = 4.5;
    const forestPhase = hashCell(0, 0, state.seed, 0x400) * Math.PI * 2;

    type WildSpecies = "oak" | "pine" | "willow" | "shrub";
    interface WildCandidate {
      x: number;
      z: number;
      kind: TerrainKind;
      nearWater: boolean;
      baseScore: number;
      species: WildSpecies;
      speciesScore: number;
      probability: number;
      presenceRoll: number;
    }

    const speciesOrder: WildSpecies[] = ["oak", "pine", "willow", "shrub"];
    const speciesSalt: Record<WildSpecies, number> = {
      oak: 0x411,
      pine: 0x422,
      willow: 0x433,
      shrub: 0x444,
    };
    const speciesBonus = (
      species: WildSpecies,
      candidate: { nearWater: boolean; kind: TerrainKind }
    ): number => {
      if (species === "willow") return candidate.nearWater ? 1.9 : -2.8;
      if (species === "shrub") {
        return candidate.nearWater
          ? 1.0
          : candidate.kind === "meadow"
            ? 0.85
            : -0.1;
      }
      if (species === "pine") {
        return candidate.kind === "hill" || candidate.kind === "cliff"
          ? 1.25
          : -0.35;
      }
      return candidate.kind === "meadow" ? 0.55 : 0.35;
    };

    // Every wild tree/shrub is decided locally from its own cell hash plus
    // immediate terrain/occupancy checks, so painting one tile never reshuffles
    // the rest of the island's woodland.
    const wildCandidateMap = new Map<string, WildCandidate>();
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const cell = state.terrain[z]?.[x];
        if (!cell) continue;
        if (
          cell.kind !== "hill" &&
          cell.kind !== "cliff" &&
          cell.kind !== "meadow"
        ) {
          continue;
        }
        const centerDist = Math.hypot(x - center, z - center);
        if (centerDist <= gladeRadius) continue;
        const nearWater = hasBrookWaterNear(x, z, 2);
        // Coherent copse noise clusters trees on hill crowns and brook bends.
        const cluster =
          Math.sin(x * 0.53 + z * 0.41 + forestPhase) * 0.5 +
          Math.sin(x * 0.29 - z * 0.64 + forestPhase * 1.7) * 0.32;
        const outerFrame = Math.max(0, centerDist - 5.2) * 0.2;
        const jitter = hashCell(x, z, state.seed, 0x401);
        const baseScore =
          ((cell.kind === "hill" || cell.kind === "cliff") ? 0.55 : 0) +
          (nearWater ? 0.35 : 0) +
          cluster * 0.85 +
          outerFrame +
          jitter * 0.55;
        let species: WildSpecies = "oak";
        let speciesScore = Number.NEGATIVE_INFINITY;
        for (const candidateSpecies of speciesOrder) {
          const score =
            baseScore +
            speciesBonus(candidateSpecies, { nearWater, kind: cell.kind }) +
            hashCell(x, z, state.seed, speciesSalt[candidateSpecies]) * 0.45;
          if (score > speciesScore) {
            speciesScore = score;
            species = candidateSpecies;
          }
        }
        // Local density threshold: copses, hilltops, brook bends and outer
        // framing fill in more densely, while open glade edges stay sparse.
        const probability = THREE.MathUtils.clamp(
          (baseScore - 0.15) * 0.42,
          0,
          0.9
        );
        const presenceRoll = hashCell(x, z, state.seed, 0x402);
        wildCandidateMap.set(`${x},${z}`, {
          x,
          z,
          kind: cell.kind,
          nearWater,
          baseScore,
          species,
          speciesScore,
          probability,
          presenceRoll,
        });
      }
    }

    // Resolve neighbouring selections locally by deterministic priority so
    // wild trees never overlap or clump, without any island-wide ranking.
    const placedWild: Array<{
      species: WildSpecies;
      x: number;
      z: number;
    }> = [];
    const willowSites: WillowMarkSite[] = [];
    const treeCells: string[] = [];
    for (const candidate of wildCandidateMap.values()) {
      if (candidate.presenceRoll >= candidate.probability) continue;
      let blocked = false;
      for (let dz = -1; dz <= 1 && !blocked; dz += 1) {
        for (let dx = -1; dx <= 1 && !blocked; dx += 1) {
          if (dx === 0 && dz === 0) continue;
          const neighbor = wildCandidateMap.get(
            `${candidate.x + dx},${candidate.z + dz}`
          );
          if (!neighbor) continue;
          if (neighbor.presenceRoll >= neighbor.probability) continue;
          const neighborHigher =
            neighbor.speciesScore > candidate.speciesScore ||
            (neighbor.speciesScore === candidate.speciesScore &&
              (neighbor.x < candidate.x ||
                (neighbor.x === candidate.x && neighbor.z < candidate.z)));
          if (neighborHigher) blocked = true;
        }
      }
      if (blocked) continue;
      if (occupiedNear(candidate.x, candidate.z, 2)) continue;
      if (hasPlantedNear(candidate.x, candidate.z, 1)) continue;
      placedWild.push({
        species: candidate.species,
        x: candidate.x,
        z: candidate.z,
      });
    }
    placedWild.sort((a, b) => a.x - b.x || a.z - b.z);

    for (const item of placedWild) {
      const [px, , pz] = gridToWorld(item.x, item.z, size, 0);
      const py = heightAt(item.x, item.z);
      const propRand = cellRand(item.x, item.z, state.seed, 0x501);
      const swayRand = cellRand(item.x, item.z, state.seed, 0x502);
      // Outer-ring woodland uses fewer, coarser painted clumps.
      const lowDetail = Math.hypot(item.x - center, item.z - center) > 7.4;
      if (item.species === "shrub") {
        // Flowering wild shrub tucked along outer bends.
        const shrub = buildShrub(propRand, lowDetail);
        shrub.position.set(px, py, pz);
        mergeOwned(shrub);
        shrub.userData.dynamic = true;
        terrainGroup.add(shrub);
        addSway(
          shrub,
          swayRand() * Math.PI * 2,
          1.1 + swayRand() * 0.5,
          0.02 + swayRand() * 0.014
        );
        continue;
      }
      let tree: THREE.Group;
      if (item.species === "willow") {
        // Weeping brook willow.
        tree = buildWillow(propRand, lowDetail);
        willowSites.push({
          x: px,
          y: py,
          z: pz,
          scale: tree.scale.x,
        });
        addSway(
          tree,
          swayRand() * Math.PI * 2,
          0.85 + swayRand() * 0.25,
          0.035 + swayRand() * 0.012
        );
      } else if (item.species === "pine") {
        // Tapered hilltop pine.
        tree = buildPine(propRand, lowDetail);
        addSway(
          tree,
          swayRand() * Math.PI * 2,
          0.8 + swayRand() * 0.3,
          0.012 + swayRand() * 0.01
        );
      } else {
        // Rounded orchard / broadleaf oak in shared foliage washes.
        tree = buildOak(propRand, lowDetail);
        addSway(
          tree,
          swayRand() * Math.PI * 2,
          0.7 + swayRand() * 0.3,
          0.018 + swayRand() * 0.012
        );
      }
      tree.position.set(px, py, pz);
      mergeOwned(tree);
      tree.userData.dynamic = true;
      terrainGroup.add(tree);
      treeCells.push(`${item.x},${item.z}`);
    }

    // --- Player-planted trees from the painted world state -----------------
    if (worldTrees && worldTrees.size > 0) {
      const plantedKeys = [...worldTrees].sort();
      for (const key of plantedKeys) {
        const [xPart, zPart] = key.split(",");
        const treeX = Number(xPart);
        const treeZ = Number(zPart);
        if (!Number.isInteger(treeX) || !Number.isInteger(treeZ)) continue;
        if (treeX < 0 || treeZ < 0 || treeX >= size || treeZ >= size) continue;
        const cell = state.terrain[treeZ]?.[treeX];
        if (!cell) continue;
        const [px, , pz] = gridToWorld(treeX, treeZ, size, 0);
        const py =
          cell.kind === "water" ? 0 : heightAt(treeX, treeZ);
        const propRand = cellRand(treeX, treeZ, state.seed, 0x601);
        const swayRand = cellRand(treeX, treeZ, state.seed, 0x602);
        const plantSpeciesRoll = hashCell(treeX, treeZ, state.seed, 0x603);
        const tree =
          plantSpeciesRoll < 0.5 ? buildOak(propRand) : buildPine(propRand);
        tree.position.set(px, py, pz);
        mergeOwned(tree);
        tree.userData.dynamic = true;
        terrainGroup.add(tree);
        treeCells.push(`${treeX},${treeZ}`);
        addSway(
          tree,
          swayRand() * Math.PI * 2,
          0.7 + swayRand() * 0.3,
          0.018 + swayRand() * 0.012
        );
      }
    }

    // --- Seasonal dressing (bloom flowers, high-water reeds/wet sheen, winter frost & bare twigs) ---
    const gardenPlacementCells = new Set<string>();
    for (const placement of state.placements ?? []) {
      if (placement.kind !== "garden") continue;
      for (const cell of placement.cells) {
        gardenPlacementCells.add(`${cell.x},${cell.z}`);
      }
    }
    const reservedCropBeds =
      gardenPlacementCells.size > 0 ? gardenPlacementCells : null;
    const bloomRoot = new THREE.Group();
    bloomRoot.name = "season-bloom-dressing";
    bloomRoot.userData.dynamic = true;
    const highWaterRoot = new THREE.Group();
    highWaterRoot.name = "season-high-water-dressing";
    highWaterRoot.userData.dynamic = true;
    const winterRoot = new THREE.Group();
    winterRoot.name = "season-winter-dressing";
    winterRoot.userData.dynamic = true;
    terrainGroup.add(bloomRoot, highWaterRoot, winterRoot);

    const bloomBuilders = new Map<string, SeasonalBatchBuilder>();
    const highWaterBuilders = new Map<string, SeasonalBatchBuilder>();
    const winterBuilders = new Map<string, SeasonalBatchBuilder>();

    const cardinalDirs: ReadonlyArray<readonly [number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    const bloomFlowerMats = [
      mats.flowerPink,
      mats.flowerButter,
      mats.flowerLilac,
      mats.flowerCream,
    ];

    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const cell = state.terrain[z]?.[x];
        if (!cell) continue;
        const cellKey = `${x},${z}`;
        const planted = worldTrees?.has(cellKey) ?? false;
        const occupied = occupiedNear(x, z, 0);
        const worldPos = gridPoint(x, z, size, 0);
        const surfaceY =
          cell.kind === "water" ? WATER_PLANE_Y : heightAt(x, z);

        // Animated beds are omitted from the static garden mesh list.
        // Reserve their footprint so seasonal flowers cannot cover the crops.
        const cropBed = reservedCropBeds?.has(cellKey) ?? false;
        // Bloom wildflower clusters on open meadow and bank cells.
        if (
          !cropBed &&
          !occupied &&
          !planted &&
          (cell.kind === "meadow" || cell.kind === "bank")
        ) {
          const bloomRoll = hashCell(x, z, state.seed, 0x710);
          const centerDist = Math.hypot(x - center, z - center);
          const bloomChance =
            cell.kind === "meadow"
              ? centerDist <= gladeRadius
                ? 0.34
                : 0.2
              : 0.09;
          if (bloomRoll < bloomChance) {
            const cluster = new THREE.Group();
            cluster.name = "season-bloom-cluster";
            cluster.position.set(worldPos.x, surfaceY + 0.004, worldPos.z);
            const rand = cellRand(x, z, state.seed, 0x711);
            // Organic watercolor wildflower drift: no round cushion disc —
            // blossoms and slender angled grass blades root straight into the
            // painted meadow wash so the patch dissolves softly from afar.
            const driftAngle = rand() * Math.PI * 2;
            const driftCos = Math.cos(driftAngle);
            const driftSin = Math.sin(driftAngle);
            const bladeCount = 3 + Math.floor(rand() * 3);
            for (let i = 0; i < bladeCount; i += 1) {
              const along = (rand() - 0.5) * 0.58;
              const across = (rand() - 0.5) * 0.32;
              const bx = along * driftCos - across * driftSin;
              const bz = along * driftSin + across * driftCos;
              const bh = 0.04 + rand() * 0.035;
              addMesh(cluster, stemGeo, mats.stem, {
                position: [bx, bh * 0.42, bz],
                scale: [1.0, bh / 0.16, 1.0],
                rotation: [
                  (rand() - 0.5) * 0.48,
                  rand() * Math.PI * 2,
                  (rand() - 0.5) * 0.48,
                ],
                outline: false,
                castShadow: false,
                receiveShadow: false,
              });
            }
            // Pick one dominant and one accent hue per patch so each drift
            // reads like a cohesive watercolor wash from the overview camera.
            const primaryMat =
              bloomFlowerMats[(x * 3 + z * 5) % bloomFlowerMats.length]!;
            const accentMat =
              bloomFlowerMats[(x * 3 + z * 5 + 1) % bloomFlowerMats.length]!;
            const count = 8 + Math.floor(rand() * 6);
            for (let i = 0; i < count; i += 1) {
              // Elongated oval scatter with trailing outer blooms so there is
              // no circular boundary.
              const t = rand();
              const along = (t - 0.5) * 0.72 + (rand() - 0.5) * 0.12;
              const spread = (1 - Math.abs(t - 0.5) * 1.4) * 0.28 + 0.08;
              const across = (rand() - 0.5) * 2 * spread;
              const fx = along * driftCos - across * driftSin;
              const fz = along * driftSin + across * driftCos;
              const h = 0.045 + rand() * 0.075;
              const isFocal = i < 3;
              const flowerMat =
                i % 3 === 0 ? accentMat : primaryMat;
              addMesh(cluster, stemGeo, mats.stem, {
                position: [fx, h * 0.5, fz],
                scale: [0.9, h / 0.16, 0.9],
                rotation: [
                  (rand() - 0.5) * 0.34,
                  0,
                  (rand() - 0.5) * 0.34,
                ],
                outline: false,
                castShadow: false,
                receiveShadow: false,
              });
              addMesh(cluster, flowerGeo, flowerMat, {
                position: [fx, h + 0.014, fz],
                scale: isFocal
                  ? [
                      0.95 + rand() * 0.45,
                      0.5 + rand() * 0.22,
                      0.95 + rand() * 0.45,
                    ]
                  : [
                      0.55 + rand() * 0.35,
                      0.38 + rand() * 0.18,
                      0.55 + rand() * 0.35,
                    ],
                rotation: [
                  (rand() - 0.5) * 0.25,
                  rand() * Math.PI * 2,
                  (rand() - 0.5) * 0.25,
                ],
                outline: false,
                castShadow: false,
                receiveShadow: false,
              });
            }
            recordSeasonalCluster(bloomBuilders, cluster);
          }
        }

        // High water: extra reed/cattail tufts in shallows and along banks.
        const isHighWaterEdge =
          cell.kind === "water"
            ? cardinalDirs.some(
                (dir) => kindAt(x + dir[0], z + dir[1]) === "bank"
              )
            : cell.kind === "bank" &&
              cardinalDirs.some(
                (dir) => kindAt(x + dir[0], z + dir[1]) === "water"
              );
        if (isHighWaterEdge) {
          // Bank reeds themselves are world-locked paint marks (paintMarks.ts)
          // that swell and wetten with the high-water season weight.

          // Wet sheen streaks sliding over exposed bank lips.
          if (cell.kind === "bank") {
            const sheenRoll = hashCell(x, z, state.seed, 0x730);
            if (sheenRoll < 0.42) {
              const rand = cellRand(x, z, state.seed, 0x731);
              let waterDir: readonly [number, number] | null = null;
              for (const dir of cardinalDirs) {
                if (kindAt(x + dir[0], z + dir[1]) === "water") {
                  waterDir = dir;
                  break;
                }
              }
              const dir = waterDir ?? cardinalDirs[0]!;
              const tangentX = -dir[1];
              const tangentZ = dir[0];
              const along = (rand() - 0.5) * 0.45;
              const sheen = addMesh(
                highWaterRoot,
                foamStreakGeo,
                mats.current,
                {
                  position: [
                    worldPos.x + dir[0] * 0.18 + tangentX * along,
                    surfaceY + 0.018,
                    worldPos.z + dir[1] * 0.18 + tangentZ * along,
                  ],
                  rotation: [
                    0,
                    -Math.atan2(tangentZ, tangentX) + (rand() - 0.5) * 0.2,
                    0,
                  ],
                  scale: [0.14 + rand() * 0.12, 1, 0.035 + rand() * 0.025],
                  outline: false,
                  castShadow: false,
                  receiveShadow: false,
                }
              );
              sheen.name = "season-wet-sheen";
              sheen.renderOrder = 2;
              sheen.visible = false;
              highWaterRoot.remove(sheen);
              recordSeasonalMesh(highWaterBuilders, sheen);
            }
          }
        }

        // Winter: pale frost washes + bare twig clumps on open ground.
        if (
          !occupied &&
          !planted &&
          (cell.kind === "meadow" ||
            cell.kind === "bank" ||
            cell.kind === "hill" ||
            cell.kind === "cliff")
        ) {
          const frostRoll = hashCell(x, z, state.seed, 0x740);
          const frostChance =
            cell.kind === "hill" || cell.kind === "cliff"
              ? 0.28
              : cell.kind === "meadow"
                ? 0.17
                : 0.12;
          if (frostRoll < frostChance) {
            const rand = cellRand(x, z, state.seed, 0x741);
            const drift = new THREE.Group();
            drift.name = "season-frost-drift";
            drift.position.set(worldPos.x, surfaceY + 0.008, worldPos.z);
            const patchCount = 1 + Math.floor(rand() * 2);
            for (let i = 0; i < patchCount; i += 1) {
              const angle = rand() * Math.PI * 2;
              const radius = i === 0 ? 0 : 0.12 + rand() * 0.14;
              addMesh(
                drift,
                bushSphere,
                i === 0 ? mats.foam : mats.flowerCream,
                {
                  position: [
                    Math.cos(angle) * radius,
                    0.006 + rand() * 0.006,
                    Math.sin(angle) * radius,
                  ],
                  rotation: [0, rand() * Math.PI, 0],
                  scale:
                    i === 0
                      ? [0.17 + rand() * 0.16, 0.012, 0.11 + rand() * 0.12]
                      : [0.07 + rand() * 0.07, 0.016, 0.055 + rand() * 0.05],
                  outline: false,
                  castShadow: false,
                  receiveShadow: false,
                }
              );
            }
            recordSeasonalCluster(winterBuilders, drift);
          }

          const twigRoll = hashCell(x, z, state.seed, 0x750);
          if (twigRoll < 0.11) {
            const rand = cellRand(x, z, state.seed, 0x751);
            const twigs = new THREE.Group();
            twigs.name = "season-bare-twigs";
            twigs.position.set(worldPos.x, surfaceY + 0.006, worldPos.z);
            const twigCount = 3 + Math.floor(rand() * 3);
            for (let i = 0; i < twigCount; i += 1) {
              const angle = (i / twigCount) * Math.PI * 2 + rand() * 0.7;
              const h = 0.18 + rand() * 0.2;
              addMesh(twigs, stemGeo, mats.woodDark, {
                position: [
                  Math.cos(angle) * 0.025,
                  h * 0.5,
                  Math.sin(angle) * 0.025,
                ],
                rotation: [
                  Math.sin(angle) * 0.5 + (rand() - 0.5) * 0.2,
                  0,
                  -Math.cos(angle) * 0.5 + (rand() - 0.5) * 0.2,
                ],
                scale: [1.6, h / 0.16, 1.6],
                outline: false,
                castShadow: false,
                receiveShadow: false,
              });
            }
            recordSeasonalCluster(winterBuilders, twigs);
          }
        }
      }
    }

    const bloomDecor = finalizeSeasonalBatches(
      bloomBuilders,
      bloomRoot,
      seasonalDummy
    );
    const highWaterDecor = finalizeSeasonalBatches(
      highWaterBuilders,
      highWaterRoot,
      seasonalDummy
    );
    const winterDecor = finalizeSeasonalBatches(
      winterBuilders,
      winterRoot,
      seasonalDummy
    );
    let currentMesh: THREE.InstancedMesh | null = null;
    if (brookCurrents.length > 0) {
      currentMesh = new THREE.InstancedMesh(
        foamStreakGeo,
        mats.current,
        brookCurrents.length
      );
      currentMesh.name = "brook-currents";
      currentMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      currentMesh.renderOrder = 2;
      currentMesh.castShadow = false;
      currentMesh.receiveShadow = false;
      currentMesh.frustumCulled = false;
      currentMesh.userData.dynamic = true;
      writeBrookCurrentMatrices(currentMesh, brookCurrents, 0);
      terrainGroup.add(currentMesh);
    }
    mergeOwned(terrainGroup);
    return {
      group: terrainGroup,
      waterMesh,
      swayers: terrainSwayers,
      currents: brookCurrents,
      currentMesh,
      bloomDecor,
      highWaterDecor,
      winterDecor,
      willowSites,
      treeCells,
    };
  };

  // --- Path / garden builders ---------------------------------------------
  // Roads are rendered as continuous watercolor cobblestone lanes with earth
  // shoulders in `fabricRenderer.ts`; `buildPathCell` only keeps subtle
  // bridge-edge accents so loose stepping-stone pebbles never clutter roads.
  const buildPathCell = (
    path: PathCell,
    size: number,
    seed: number,
    surfaceY: number
  ): THREE.Group => {
    const pathGroup = new THREE.Group();
    if (!path.isBridge) return pathGroup;
    const [wx, , wz] = gridToWorld(path.x, path.z, size, 0);
    pathGroup.position.set(wx, surfaceY, wz);
    const rand = mulberry32(
      ((seed * 73856093) ^ (path.x * 19349663) ^ (path.z * 83492791)) >>> 0
    );
    const cobbleMats = [mats.cobbleA, mats.cobbleB, mats.cobbleC];
    for (let i = 0; i < 2; i += 1) {
      const angle = rand() * Math.PI * 2;
      const radius = 0.24 * rand();
      addMesh(pathGroup, cobbleGeo, cobbleMats[i % cobbleMats.length]!, {
        position: [Math.cos(angle) * radius, 0.055, Math.sin(angle) * radius],
        rotation: [0, rand() * Math.PI, 0],
        scale: [0.08, 0.04, 0.08],
        outline: false,
        castShadow: false,
      });
    }
    return pathGroup;
  };

  const buildGarden = (
    garden: ResolvedGarden,
    size: number,
    surfaceY: number
  ): THREE.Group => {
    const gardenGroup = new THREE.Group();
    const [wx, , wz] = gridToWorld(garden.x, garden.z, size, 0);
    gardenGroup.position.set(wx, surfaceY + 0.005, wz);
    const rand = mulberry32(garden.seed >>> 0);
    const flowerMats = [
      mats.flowerPink,
      mats.flowerButter,
      mats.flowerLilac,
      mats.flowerCream,
    ];

    // Soft organic green base tuft (coarse lobe: these garden blobs are tiny
    // ground-scale accents, not hero tree canopies).
    addMesh(gardenGroup, canopyGeosLow[1]!, mats.brushGreen, {
      position: [0, 0.03, 0],
      rotation: [0, rand() * Math.PI * 2, 0],
      scale: [0.3, 0.075, 0.3],
      outline: false,
      castShadow: false,
    });

    // Two tilled earthy beds: cabbages on the left, carrots on the right.
    const bedSeed = garden.seed >>> 0;
    for (const side of [-1, 1] as const) {
      makeBox(
        gardenGroup,
        0.235,
        0.05,
        0.44,
        mats.soil,
        side * 0.155,
        0.028,
        0,
        {
          outline: true,
          castShadow: false,
          batter: 0.18,
          belly: 0.07,
          amplitude: 0.018,
          lockBottom: true,
          rotation: [0, side * 0.025, side * 0.018],
          seed: (bedSeed + 31 + side * 7) >>> 0,
        }
      );
      // A darker hand-raked furrow down the middle of each bed.
      makeBox(
        gardenGroup,
        0.05,
        0.022,
        0.33,
        mats.stoneDark,
        side * 0.155 + side * 0.02,
        0.058,
        0,
        {
          outline: false,
          castShadow: false,
          batter: 0.15,
          belly: 0.05,
          amplitude: 0.01,
          rotation: [0, side * 0.02, 0],
          seed: (bedSeed + 47 + side * 11) >>> 0,
        }
      );
    }

    // Plump sage-green cabbage heads nestled into the left bed.
    const cabbageZ = [-0.135, 0.005, 0.14];
    for (let i = 0; i < cabbageZ.length; i += 1) {
      const x = -0.155 + (rand() - 0.5) * 0.035;
      const z = cabbageZ[i]! + (rand() - 0.5) * 0.03;
      // Outer wrapper leaves.
      addMesh(gardenGroup, cabbageGeo, mats.cabbage, {
        position: [x - 0.012, 0.072, z],
        rotation: [0, rand() * Math.PI * 2, 0],
        scale: [0.083, 0.045, 0.078],
        outline: false,
        castShadow: false,
      });
      // Plump sage head.
      addMesh(gardenGroup, cabbageGeo, mats.cabbage, {
        position: [x, 0.098 + rand() * 0.008, z],
        rotation: [rand() * 0.4 - 0.2, rand() * Math.PI * 2, rand() * 0.4 - 0.2],
        scale: [0.065, 0.058, 0.062],
        outline: false,
        castShadow: false,
      });
    }

    // Carrot tops (tufted greens over terracotta shoulders) in the right bed.
    const carrotZ = [-0.155, -0.055, 0.05, 0.15];
    for (let i = 0; i < carrotZ.length; i += 1) {
      const x = 0.155 + (rand() - 0.5) * 0.045;
      const z = carrotZ[i]! + (rand() - 0.5) * 0.025;
      addMesh(gardenGroup, carrotGeo, mats.carrot, {
        position: [x, 0.085, z],
        rotation: [
          (rand() - 0.5) * 0.35,
          rand() * Math.PI * 2,
          (rand() - 0.5) * 0.35,
        ],
        scale: [0.95, 0.72 + rand() * 0.2, 0.95],
        outline: false,
        castShadow: false,
      });
      for (let leaf = 0; leaf < 3; leaf += 1) {
        const leafAngle = (leaf / 3) * Math.PI * 2 + rand() * 0.6;
        addMesh(
          gardenGroup,
          carrotTopGeo,
          leaf % 2 === 0 ? mats.cabbage : mats.stem,
          {
            position: [
              x + Math.cos(leafAngle) * 0.015,
              0.145 + leaf * 0.004,
              z + Math.sin(leafAngle) * 0.015,
            ],
            rotation: [
              Math.sin(leafAngle) * 0.42,
              0,
              -Math.cos(leafAngle) * 0.42,
            ],
            scale: [0.85, 0.75 + rand() * 0.35, 0.85],
            outline: false,
            castShadow: false,
          }
        );
      }
    }

    // Wildflowers fringing the beds.
    const flowerCount = 6;
    for (let i = 0; i < flowerCount; i += 1) {
      const angle = (i / flowerCount) * Math.PI * 2 + rand() * 0.5;
      const radius = 0.26 + rand() * 0.1;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const height = 0.75 + rand() * 0.5;
      addMesh(gardenGroup, stemGeo, mats.stem, {
        position: [x, 0.08 * height, z],
        scale: [1, height, 1],
        rotation: [(rand() - 0.5) * 0.18, 0, (rand() - 0.5) * 0.18],
        outline: false,
        castShadow: false,
      });
      const flowerMat = flowerMats[i % flowerMats.length]!;
      addMesh(gardenGroup, flowerGeo, flowerMat, {
        position: [x, 0.165 * height, z],
        scale: 0.8 + rand() * 0.45,
        outline: false,
        castShadow: false,
      });
      // Leafy blob.
      addMesh(gardenGroup, canopyGeosLow[0]!, mats.brushGreen, {
        position: [x * 0.86, 0.03, z * 0.86],
        scale: [0.07, 0.032, 0.05],
        rotation: [0, angle, 0],
        outline: false,
        castShadow: false,
      });
    }
    mergeOwned(gardenGroup);
    return gardenGroup;
  };

  // --- Layer state ---------------------------------------------------------
  let currentTerrainSignature: string | null = null;
  let terrainBuild: TerrainBuild | null = null;
  let latestSimVisuals: ReadonlyMap<string, SimBuildingVisual> | null = null;
  let flowTime = 0;
  let markLayer: PaintMarkLayer | null = null;
  let currentMarkSignature: string | null = null;

  const disposeMarkLayer = (): void => {
    if (!markLayer) return;
    marksRoot.remove(markLayer.group);
    markLayer.dispose();
    markLayer = null;
    currentMarkSignature = null;
  };

  const occupiedCells = (
    world: VillageWorldState,
    plan: VillagePlan
  ): Set<string> => {
    const occupied = new Set<string>();
    for (const building of plan.buildings) {
      occupied.add(`${building.x},${building.z}`);
    }
    for (const path of plan.paths) {
      occupied.add(`${path.x},${path.z}`);
    }
    for (const garden of plan.gardens) {
      occupied.add(`${garden.x},${garden.z}`);
    }
    const trees = (world as VillageWorldStateWithTrees).trees;
    if (trees) {
      for (const key of trees) occupied.add(key);
    }
    for (const key of terrainBuild?.treeCells ?? []) occupied.add(key);
    return occupied;
  };

  const syncPaintMarks = (
    world: VillageWorldState,
    plan: VillagePlan,
    sampleHeight: TerrainHeightSampler
  ): void => {
    const occupied = occupiedCells(world, plan);
    const willowKey = (terrainBuild?.willowSites ?? [])
      .map((site) => `${site.x.toFixed(2)},${site.z.toFixed(2)}`)
      .join(";");
    const nextSignature = `${terrainSignature(world)}|${[...occupied]
      .sort()
      .join(";")}|${willowKey}`;
    if (currentMarkSignature === nextSignature && markLayer) return;
    disposeMarkLayer();
    const marks = collectVillagePaintMarks(
      createPaintMarkQuery(
        world,
        occupied,
        terrainBuild?.willowSites ?? [],
        sampleHeight
      )
    );
    markLayer = createPaintMarkLayer(marks);
    marksRoot.add(markLayer.group);
    currentMarkSignature = nextSignature;
  };

  const buildingEntries = new Map<string, BuildingEntry>();
  const gardenEntries = new Map<string, PopEntry>();
  let currentPathSignature: string | null = null;

  const BUILDING_BATCH_BUCKETS = 4;
  const buildingBatchRoots: THREE.Group[] = [];
  for (let i = 0; i < BUILDING_BATCH_BUCKETS; i += 1) {
    const bucketRoot = new THREE.Group();
    bucketRoot.name = `village-building-batch-${i}`;
    buildingsRoot.add(bucketRoot);
    buildingBatchRoots.push(bucketRoot);
  }
  const buildingBatchDirty: boolean[] = new Array(
    BUILDING_BATCH_BUCKETS
  ).fill(true);
  const buildingBatchCounts: number[] = new Array(
    BUILDING_BATCH_BUCKETS
  ).fill(0);

  const pickBuildingBatchBucket = (): number => {
    let best = 0;
    for (let i = 1; i < BUILDING_BATCH_BUCKETS; i += 1) {
      if (buildingBatchCounts[i]! < buildingBatchCounts[best]!) best = i;
    }
    return best;
  };

  const markBuildingBatchDirty = (bucket: number): void => {
    buildingBatchDirty[bucket] = true;
  };

  /**
   * Rebuild one cross-building static bucket from the settled buildings'
   * merged per-building templates. Templates stay attached (hidden) so each
   * building remains independently disposable/rebuildable, pop-in still uses
   * the isolated per-building wrapper, and lifecycle rebuilds simply swap the
   * template before re-baking that building's bucket. Ruined/popping/live-inn
   * buildings stay local.
   */
  const rebuildBuildingBucket = (bucket: number): void => {
    const root = buildingBatchRoots[bucket]!;
    disposeOwnedGeometries(root);
    root.clear();
    buildingsRoot.updateMatrixWorld(true);
    const sources: THREE.Object3D[] = [];
    for (const entry of buildingEntries.values()) {
      if (entry.batchBucket !== bucket) continue;
      const included =
        entry.lifecycle !== "ruined" &&
        entry.age >= POP_DURATION &&
        entry.base.visible;
      setBuildingStaticTemplateVisible(entry.baseModel, !included);
      if (included) sources.push(entry.baseModel);
    }
    if (sources.length > 0) {
      mergeStaticRoots(root, sources, {
        shouldDisposeGeometry: () => false,
        keepSources: true,
        cachePrepared: true,
        respectMeshShadowFlags: true,
        meshVertexColor: mergedVertexColor,
      });
    }
    buildingBatchDirty[bucket] = false;
  };

  const rebuildDirtyBuildingBatches = (): void => {
    for (let i = 0; i < BUILDING_BATCH_BUCKETS; i += 1) {
      if (buildingBatchDirty[i]) rebuildBuildingBucket(i);
    }
  };

  let glowAmount = 0;
  const windowDay = new THREE.Color("#e9d7b4");
  const windowDusk = new THREE.Color("#ffd479");

  const clearLifecycleDressing = (entry: BuildingEntry): void => {
    if (entry.fireOverlay) {
      entry.group.remove(entry.fireOverlay.group);
      entry.fireOverlay.dispose();
      entry.fireOverlay = null;
    }
    if (entry.lifecycleRoot) {
      entry.group.remove(entry.lifecycleRoot);
      disposeOwnedGeometries(entry.lifecycleRoot);
      entry.lifecycleRoot = null;
    }
  };

  const clearWearDressing = (entry: BuildingEntry): void => {
    if (entry.wearRoot) {
      entry.group.remove(entry.wearRoot);
      disposeOwnedGeometries(entry.wearRoot);
      entry.wearRoot = null;
    }
  };

  const measureBuildingBounds = (root: THREE.Group): StateBounds => {
    root.updateMatrixWorld(true);
    const localBox = new THREE.Box3().setFromObject(root);
    const boxSize = localBox.getSize(new THREE.Vector3());
    return {
      width: Math.max(0.32, boxSize.x),
      depth: Math.max(0.32, boxSize.z),
      groundHeight: Math.min(0.42, Math.max(0.16, boxSize.y * 0.2)),
      totalHeight: Math.max(0.42, boxSize.y),
    };
  };

  const rebuildBuildingBase = (
    entry: BuildingEntry,
    composition: BuildingComposition
  ): void => {
    clearLifecycleDressing(entry);
    entry.constructionHidden.length = 0;
    entry.base.remove(entry.baseModel);
    disposeOwnedGeometries(entry.baseModel);
    const built = buildBuilding(entry.resolvedBuilding, composition);
    entry.bounds = measureBuildingBounds(built.group);
    entry.baseModel = built.group;
    entry.base.add(built.group);
    entry.spin = built.spin;
    entry.spinSpeed = built.spinSpeed;
    entry.smoke = built.smoke;
    entry.smokeOrigin = built.smokeOrigin;
    entry.laundry = built.laundry;
    entry.sway = built.sway;
    entry.beam = built.beam;
    entry.dynamicUpdate = built.dynamicUpdate;
    markBuildingBatchDirty(entry.batchBucket);
  };

  const applyBuildingVisual = (
    entry: BuildingEntry,
    visual: SimBuildingVisual | undefined,
    forceBaseRebuild = false
  ): void => {
    const lifecycle = visual?.lifecycle ?? "complete";
    const wear = visual?.wear;
    const wearSeason = visual?.season ?? seasonTarget;
    const definition = BUILDING_DEFINITIONS[entry.kind];
    const housingTier = entry.resolvedBuilding.housingTier ?? "cottage";
    const tradeTier = entry.resolvedBuilding.tradeTier ?? 2;
    const charm = resolveBuildingCharm(
      entry.resolvedBuilding.id,
      entry.kind,
      entry.resolvedBuilding.paletteIndex
    );
    const composition = composeBuilding(definition, {
      state: lifecycle,
      wear: blendWearWithCharm(wear, charm),
      season: wearSeason,
      scope: "live",
      housingTier,
      tradeTier,
    });
    if (forceBaseRebuild || lifecycle !== entry.lifecycle) {
      // Base mesh construction is composed from the actual lifecycle/season
      // and rebuilt only on discrete lifecycle/housing/kind changes.
      // Continuous wear stays on overlays and living paint below.
      const baseComposition = composeBuilding(definition, {
        state: lifecycle,
        season: wearSeason,
        scope: "live",
        housingTier,
        tradeTier,
      });
      rebuildBuildingBase(entry, baseComposition);
      entry.lifecycle = lifecycle;
      entry.base.visible = composition.baseVisible;
      // Restore only meshes hidden by construction. Traversing the whole
      // base also re-enables the ruined shell and authored hidden details.
      for (const mesh of entry.constructionHidden) mesh.visible = true;
      entry.constructionHidden.length = 0;
      if (compositionHasAttachment(composition, "scaffolding")) {
        // Partial shell: builders omit roof tiers from their construction
        // composition directly, so scaffolding reads as a house still going
        // up rather than a finished cottage.
        const overlay = new THREE.Group();
        overlay.name = "state-scaffolding";
        addScaffolding(overlay, heroKit, entry.bounds, entry.seed + 17);
        mergeOwned(overlay);
        entry.group.add(overlay);
        entry.lifecycleRoot = overlay;
      } else if (
        compositionHasAttachment(composition, "ruin-rubble")
      ) {
        const overlay = new THREE.Group();
        overlay.name = "state-ruin";
        const ruinBounds: StateBounds = {
          ...entry.bounds,
          groundHeight: Math.min(
            0.42,
            Math.max(0.18, entry.bounds.totalHeight * 0.22)
          ),
        };
        addRubbleAndOvergrowth(overlay, heroKit, ruinBounds, entry.seed + 91);
        mergeOwned(overlay);
        entry.group.add(overlay);
        entry.lifecycleRoot = overlay;
      } else if (compositionHasAttachment(composition, "fire-overlay")) {
        const fire = createFireOverlay(entry.bounds, entry.seed + 137);
        entry.group.add(fire.group);
        entry.fireOverlay = fire;
      }
    }

    const nextAge = normalizedWear(wear?.age);
    const nextScorch = normalizedWear(wear?.scorch);
    const nextOvergrowth = normalizedWear(wear?.overgrowth);
    if (
      Math.abs(nextAge - entry.wearAge) > 0.04 ||
      Math.abs(nextScorch - entry.wearScorch) > 0.04 ||
      Math.abs(nextOvergrowth - entry.wearOvergrowth) > 0.04 ||
      wearSeason !== entry.wearSeason
    ) {
      clearWearDressing(entry);
      entry.wearAge = nextAge;
      entry.wearScorch = nextScorch;
      entry.wearOvergrowth = nextOvergrowth;
      entry.wearSeason = wearSeason;
      if (compositionHasAttachment(composition, "wear-dressing")) {
        const wearGroup = addWearDressing(
          entry.group,
          heroKit,
          entry.bounds,
          composition.wear,
          entry.seed + 211,
          { season: wearSeason }
        );
        if (wearGroup.children.length > 0) {
          mergeOwned(wearGroup);
          entry.wearRoot = wearGroup;
        } else {
          entry.group.remove(wearGroup);
        }
      }
    }
  };

  const disposeBuildingEntry = (entry: BuildingEntry): void => {
    clearLifecycleDressing(entry);
    clearWearDressing(entry);
    disposeOwnedGeometries(entry.base);
    buildingsRoot.remove(entry.group);
  };

  const recomputeLiveInputAggregates = (
    visuals: ReadonlyMap<string, SimBuildingVisual> | null
  ): void => {
    let total = 0;
    let ageSum = 0;
    let scorchSum = 0;
    let overgrowthSum = 0;
    let prosperitySum = 0;
    let prosperityCount = 0;
    let tensionSum = 0;
    let tensionCount = 0;
    let moistureSum = 0;
    let moistureCount = 0;
    let coldSum = 0;
    let coldCount = 0;
    if (visuals) {
      for (const visual of visuals.values()) {
        total += 1;
        const wear = visual.wear;
        ageSum += normalizedWear(wear?.age);
        scorchSum += normalizedWear(wear?.scorch);
        overgrowthSum += normalizedWear(wear?.overgrowth);
        if (Number.isFinite(visual.prosperity)) {
          prosperitySum += Math.min(1, Math.max(0, visual.prosperity as number));
          prosperityCount += 1;
        }
        if (Number.isFinite(visual.tension)) {
          tensionSum += Math.min(1, Math.max(0, visual.tension as number));
          tensionCount += 1;
        }
        if (Number.isFinite(visual.moisture)) {
          moistureSum += Math.min(1, Math.max(0, visual.moisture as number));
          moistureCount += 1;
        }
        if (Number.isFinite(visual.cold)) {
          coldSum += Math.min(1, Math.max(0, visual.cold as number));
          coldCount += 1;
        }
      }
    }
    if (total > 0) {
      liveWear.age = ageSum / total;
      liveWear.scorch = scorchSum / total;
      liveWear.overgrowth = overgrowthSum / total;
    } else {
      liveWear.age = 0;
      liveWear.scorch = 0;
      liveWear.overgrowth = 0;
    }
    aggregateSignals.prosperity =
      prosperityCount > 0 ? prosperitySum / prosperityCount : Number.NaN;
    aggregateSignals.tension =
      tensionCount > 0 ? tensionSum / tensionCount : Number.NaN;
    aggregateSignals.moisture =
      moistureCount > 0 ? moistureSum / moistureCount : Number.NaN;
    aggregateSignals.cold =
      coldCount > 0 ? coldSum / coldCount : Number.NaN;
  };

  const setSimBuildingVisuals = (
    visuals: ReadonlyMap<string, SimBuildingVisual> | null
  ): void => {
    latestSimVisuals = visuals;
    recomputeLiveInputAggregates(visuals);
    for (const entry of buildingEntries.values()) {
      const visual = visuals?.get(`${entry.cellX},${entry.cellZ}`);
      applyBuildingVisual(entry, visual);
    }
    rebuildDirtyBuildingBatches();
  };

  const setSeason = (season: VillageSeason): void => {
    seasonTarget = season;
  };

  const sync = (world: VillageWorldState, plan: VillagePlan): void => {
    const size = world.size;
    const seed = world.seed;

    // Rebuild terrain when the seed, terrain cells, or planted trees change.
    const nextTerrainSignature = terrainSignature(world);
    if (
      currentTerrainSignature !== nextTerrainSignature ||
      !terrainBuild
    ) {
      if (terrainBuild) {
        terrainRoot.remove(terrainBuild.group);
        disposeOwnedGeometries(terrainBuild.group);
      }
      terrainBuild = buildTerrain(world);
      terrainRoot.add(terrainBuild.group);
      currentTerrainSignature = nextTerrainSignature;
    }
    const heightAt = createTerrainHeightSampler(world);
    syncPaintMarks(world, plan, heightAt);

    // --- Paths (batched across all cells per material) ---------------------
    // Bridge decks are rendered from explicit bridge placements; skip path
    // cobbles on bridge cells so the span stays clean.
    const visiblePaths = plan.paths.filter((path) => !path.isBridge);
    const pathSignatureParts: string[] = [];
    for (const path of visiblePaths) {
      const surfaceY = structureHeightAt(world, path.x, path.z, heightAt);
      pathSignatureParts.push(
        `${seed}:${path.x}:${path.z}:${path.isBridge ? 1 : 0}:${surfaceY}`
      );
    }
    const nextPathSignature = pathSignatureParts.join(";");
    if (nextPathSignature !== currentPathSignature) {
      currentPathSignature = nextPathSignature;
      disposeOwnedGeometries(pathsRoot);
      pathsRoot.clear();
      if (visiblePaths.length > 0) {
        const cells = new THREE.Group();
        for (const path of visiblePaths) {
          const surfaceY = structureHeightAt(
            world,
            path.x,
            path.z,
            heightAt
          );
          cells.add(buildPathCell(path, size, seed, surfaceY));
        }
        mergeOwned(cells);
        for (const child of [...cells.children]) {
          if ((child as THREE.Group).isGroup === true) continue;
          pathsRoot.add(child);
        }
      }
    }

    // --- Gardens -----------------------------------------------------------
    const wantedGardens = new Set<string>();
    for (const garden of plan.gardens) {
      wantedGardens.add(`${seed}:${garden.x}:${garden.z}`);
    }
    for (const [key, entry] of gardenEntries) {
      if (!wantedGardens.has(key)) {
        gardensRoot.remove(entry.group);
        disposeOwnedGeometries(entry.group);
        gardenEntries.delete(key);
      }
    }
    for (const garden of plan.gardens) {
      const key = `${seed}:${garden.x}:${garden.z}`;
      const [wx, , wz] = gridToWorld(garden.x, garden.z, size, 0);
      const surfaceY = structureHeightAt(
        world,
        garden.x,
        garden.z,
        heightAt
      );
      const existing = gardenEntries.get(key);
      if (existing) {
        existing.group.position.set(wx, surfaceY + 0.005, wz);
        continue;
      }
      const gardenGroup = buildGarden(garden, size, surfaceY);
      gardenGroup.scale.setScalar(0.001);
      gardensRoot.add(gardenGroup);
      gardenEntries.set(key, { group: gardenGroup, age: 0 });
    }

    // --- Buildings ---------------------------------------------------------
    // Rope bridge spans are rendered by `cliffsideFeatures.ts`; other bridge
    // variants render through the placement-driven bridge builder here.
    const wantedBuildings = new Set<string>();
    for (const building of plan.buildings) {
      if (building.kind === "bridge" && building.bridge?.variant === "rope") {
        continue;
      }
      wantedBuildings.add(`${seed}:${building.id}`);
    }
    for (const [key, entry] of buildingEntries) {
      if (!wantedBuildings.has(key)) {
        disposeBuildingEntry(entry);
        buildingBatchCounts[entry.batchBucket]! -= 1;
        markBuildingBatchDirty(entry.batchBucket);
        buildingEntries.delete(key);
      }
    }
    for (const building of plan.buildings) {
      if (building.kind === "bridge" && building.bridge?.variant === "rope") {
        continue;
      }
      const key = `${seed}:${building.id}`;
      const [wx, , wz] = gridToWorld(building.x, building.z, size, 0);
      const wy = structureHeightAt(world, building.x, building.z, heightAt);
      const rotationY =
        building.kind === "bridge" && building.bridge
          ? building.bridge.yaw
          : Math.PI / 2 - building.facing;
      const existing = buildingEntries.get(key);
      if (existing) {
        if (
          existing.group.position.x !== wx ||
          existing.group.position.y !== wy ||
          existing.group.position.z !== wz ||
          existing.group.rotation.y !== rotationY
        ) {
          markBuildingBatchDirty(existing.batchBucket);
        }
        existing.group.position.set(wx, wy, wz);
        existing.group.rotation.y = rotationY;
        const previous = existing.resolvedBuilding;
        const nextTier = building.housingTier ?? "cottage";
        const previousTier = previous.housingTier ?? "cottage";
        const nextTradeTier = building.tradeTier ?? 2;
        const previousTradeTier = previous.tradeTier ?? 2;
        const evolutionChanged =
          previous.kind !== building.kind ||
          previousTier !== nextTier ||
          previousTradeTier !== nextTradeTier ||
          previous.facing !== building.facing ||
          previous.paletteIndex !== building.paletteIndex ||
          previous.structureKind !== building.structureKind ||
          previous.placementId !== building.placementId;
        if (evolutionChanged) {
          existing.resolvedBuilding = building;
          existing.kind = building.kind;
          existing.group.name = `building-${building.id}`;
          const visual = latestSimVisuals?.get(
            `${building.x},${building.z}`
          );
          applyBuildingVisual(existing, visual, true);
        }
        continue;
      }
      const initialVisual = latestSimVisuals?.get(`${building.x},${building.z}`);
      const initialComposition = composeBuilding(
        BUILDING_DEFINITIONS[building.kind],
        {
          state: initialVisual?.lifecycle ?? "complete",
          season: initialVisual?.season ?? seasonTarget,
          scope: "live",
          housingTier: building.housingTier ?? "cottage",
          tradeTier: building.tradeTier ?? 2,
        }
      );
      const built = buildBuilding(building, initialComposition);
      const seedForVisual = stringHash(building.id);
      const bounds = measureBuildingBounds(built.group);
      const container = new THREE.Group();
      container.name = `building-${building.id}`;
      const baseWrapper = new THREE.Group();
      baseWrapper.name = "building-base";
      baseWrapper.add(built.group);
      container.add(baseWrapper);
      container.position.set(wx, wy, wz);
      container.rotation.y = rotationY;
      container.scale.setScalar(0.001);
      buildingsRoot.add(container);
      const batchBucket = pickBuildingBatchBucket();
      buildingBatchCounts[batchBucket]! += 1;
      const entry: BuildingEntry = {
        group: container,
        base: baseWrapper,
        baseModel: built.group,
        resolvedBuilding: building,
        kind: building.kind,
        bounds,
        seed: seedForVisual,
        cellX: building.x,
        cellZ: building.z,
        age: 0,
        spin: built.spin,
        spinSpeed: built.spinSpeed,
        smoke: built.smoke,
        smokeOrigin: built.smokeOrigin,
        laundry: built.laundry,
        beam: built.beam,
        dynamicUpdate: built.dynamicUpdate,
        // The first applyBuildingVisual applies lifecycle overlays exactly
        // once (bases were already composed from the actual state).
        lifecycle: "complete",
        batchBucket,
        constructionHidden: [],
        lifecycleRoot: null,
        fireOverlay: null,
        wearRoot: null,
        wearAge: -1,
        wearScorch: -1,
        wearOvergrowth: -1,
        wearSeason: seasonTarget,
      };
      buildingEntries.set(key, entry);
      applyBuildingVisual(entry, initialVisual);
    }
    rebuildDirtyBuildingBatches();
  };

  const BUILDING_WEAR_DETAIL_DISTANCE = 14;

  const update = (
    dt: number,
    elapsed: number,
    dusk: boolean,
    cameraDistance?: number
  ): void => {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    const showWearDetail =
      cameraDistance === undefined ||
      !Number.isFinite(cameraDistance) ||
      cameraDistance <= BUILDING_WEAR_DETAIL_DISTANCE;
    for (const entry of buildingEntries.values()) {
      if (entry.wearRoot && entry.wearRoot.visible !== showWearDetail) {
        entry.wearRoot.visible = showWearDetail;
      }
    }

    // Season weights ease smoothly between bloom / high water / winter.
    stepSeasonBlend(seasonBlend, seasonTarget, safeDt);
    const swayScale = seasonValue(seasonBlend, SEASON_SWAY_SCALE);
    const flowScale = seasonValue(seasonBlend, SEASON_WATER_FLOW_SPEED);
    flowTime += safeDt * flowScale;

    // Seasonal pigments: bloom keeps the captured base colors exactly,
    // high water deepens wet greens, winter dries blossoms and foliage.
    for (const spec of seasonTintSpecs) {
      spec.material.color.copy(spec.base);
      if (seasonBlend.highWater > 1e-4) {
        spec.material.color.lerp(spec.highWater, seasonBlend.highWater);
      }
      if (seasonBlend.winter > 1e-4) {
        spec.material.color.lerp(spec.winter, seasonBlend.winter);
      }
    }
    mats.terrain.color
      .copy(terrainBaseColor)
      .lerp(terrainHighWaterColor, seasonBlend.highWater)
      .lerp(terrainWinterColor, seasonBlend.winter);
    waterPlaneMaterial.color
      .copy(waterBaseColor)
      .lerp(waterHighWaterColor, seasonBlend.highWater)
      .lerp(waterWinterColor, seasonBlend.winter);

    // Window glow eases toward dusk.
    glowAmount +=
      ((dusk ? 1 : 0) - glowAmount) * (1 - Math.exp(-safeDt * 4));

    // Resolve the live visual contract from continuous season/dusk/wear/sim
    // inputs and feed shared wash uniforms, windows and ink in place.
    liveVisualInput.season = seasonTarget;
    liveVisualInput.seasonWeights = seasonBlend;
    liveVisualInput.dusk = glowAmount;
    liveVisualInput.prosperity = Number.isFinite(aggregateSignals.prosperity)
      ? aggregateSignals.prosperity
      : undefined;
    liveVisualInput.tension = Number.isFinite(aggregateSignals.tension)
      ? aggregateSignals.tension
      : undefined;
    liveVisualInput.moisture = Number.isFinite(aggregateSignals.moisture)
      ? aggregateSignals.moisture
      : undefined;
    liveVisualInput.cold = Number.isFinite(aggregateSignals.cold)
      ? aggregateSignals.cold
      : undefined;
    resolveLiveVisualState(liveVisualInput, liveVisualState);
    const paintEffects = liveVisualState.effects;
    applyLivingPaintUniforms(paintEffects, washUniforms);
    inkLineMat.opacity = INK_LINE_BASE_OPACITY * paintEffects.inkOpacityScale;

    mats.window.emissiveIntensity =
      THREE.MathUtils.lerp(0.05, 1.65, glowAmount) *
      paintEffects.windowWarmthScale;
    mats.window.color.copy(windowDay).lerp(windowDusk, glowAmount);
    heroKit.setDusk(glowAmount);
    heroKit.setLivingPaint(paintEffects);
    mats.lanternGlass.emissiveIntensity = THREE.MathUtils.lerp(
      0.12,
      1.5,
      glowAmount
    );
    mats.beam.opacity = 0.025 + glowAmount * 0.26;

    // Gentle wind sway for trees, shrubs and brook reeds; brook current
    // streaks drift continuously downstream and fade in/out at the wrap.
    if (terrainBuild) {
      for (const sway of terrainBuild.swayers) {
        const swing =
          Math.sin(elapsed * sway.speed + sway.phase) *
          sway.amount *
          swayScale;
        sway.object.rotation.z = sway.baseZ + swing;
        sway.object.rotation.x =
          sway.baseX +
          Math.sin(elapsed * sway.speed * 0.73 + sway.phase * 1.7) *
            sway.amount *
            0.55 *
            swayScale;
      }
      if (terrainBuild.currentMesh && terrainBuild.currents.length > 0) {
        writeBrookCurrentMatrices(
          terrainBuild.currentMesh,
          terrainBuild.currents,
          flowTime
        );
      }

      // Seasonal dressing batches scale in/out per-instance around their
      // cluster origins so nothing reshuffles across seasons.
      updateSeasonalBatches(
        terrainBuild.bloomDecor,
        seasonBlend.bloom,
        seasonalDummy
      );
      updateSeasonalBatches(
        terrainBuild.highWaterDecor,
        seasonBlend.highWater,
        seasonalDummy
      );
      updateSeasonalBatches(
        terrainBuild.winterDecor,
        seasonBlend.winter,
        seasonalDummy
      );
    }

    // Shimmering continuous water plane, tinted by season wetness.
    waterPlaneMaterial.opacity =
      WATER_PLANE_OPACITY +
      seasonValue(seasonBlend, SEASON_WATER_OPACITY_OFFSET) +
      Math.sin(elapsed * 1.6) * 0.035;
    if (terrainBuild?.waterMesh) {
      terrainBuild.waterMesh.position.y = WATER_PLANE_Y + villageSeaBob(elapsed);
    }

    // Building pop-in springs + windmill sails.
    for (const entry of buildingEntries.values()) {
      if (entry.age < POP_DURATION) {
        entry.age = Math.min(POP_DURATION, entry.age + safeDt);
        const t = entry.age / POP_DURATION;
        const rise = easeOutBack(t);
        // Walls spring up from the footing; the plan stays put.
        entry.group.scale.set(1, Math.max(0.001, rise), 1);
        if (entry.age >= POP_DURATION) {
          entry.group.scale.set(1, 1, 1);
          markBuildingBatchDirty(entry.batchBucket);
        }
      }
      const attachmentsReady = entry.age >= POP_DURATION * 0.62;
      if (entry.spin) {
        entry.spin.visible = attachmentsReady;
        if (attachmentsReady) {
          entry.spin.rotation.z -= safeDt * entry.spinSpeed;
        }
      }
      // Chimney smoke drift: stretched, curling watercolor wash puffs.
      if (entry.smoke && entry.smokeOrigin) {
        const origin = entry.smokeOrigin;
        for (const puff of entry.smoke) {
          puff.mesh.visible = attachmentsReady;
          const life = (elapsed * 0.22 + puff.phase) % 1;
          const fade = Math.sin(Math.PI * life);
          const swirl = life * 5 + puff.phase * 6.283;
          puff.mesh.position.set(
            origin[0] + Math.sin(swirl) * 0.045 * life,
            origin[1] + life * 0.52,
            origin[2] + Math.cos(swirl * 0.8) * 0.035 * life
          );
          const puffScale = Math.max(0.0001, fade * (0.04 + life * 0.09));
          puff.mesh.scale.set(
            puffScale * (1.15 + life * 0.55),
            puffScale * (0.62 + life * 0.55),
            puffScale * (1.1 + life * 0.5)
          );
        }
      }
      // Laundry flutters like wet pigment on the line.
      if (entry.laundry) {
        for (const piece of entry.laundry) {
          piece.object.visible = attachmentsReady;
          const phase = elapsed * piece.speed + piece.phase;
          piece.object.rotation.x =
            piece.baseRotX + Math.sin(phase) * piece.amp * 0.55;
          piece.object.rotation.z =
            piece.baseRotZ + Math.sin(phase * 1.37 + piece.phase) * piece.amp;
          piece.object.scale.x =
            1 - Math.sin(phase * 1.9 + piece.phase) * 0.035;
          piece.object.scale.y =
            1 + Math.sin(phase * 1.6 + piece.phase * 0.6) * 0.055;
        }
      }
      if (entry.sway) {
        tickProceduralSway(entry.sway, elapsed, attachmentsReady);
      }
      // Lighthouse amber beam sweep.
      if (entry.beam) {
        entry.beam.visible = attachmentsReady;
        entry.beam.rotation.y = elapsed * 0.75;
      }
      // Burning fire overlay.
      if (entry.fireOverlay) {
        entry.fireOverlay.update(elapsed);
      }
      // Half-timber houses: curling chimney smoke, laundry flutter + window glow.
      if (entry.dynamicUpdate) {
        // Windows catch dusk a beat after the sky turns, then settle.
        const houseGlow = Math.max(0, glowAmount - 0.08) / 0.92;
        entry.dynamicUpdate(elapsed, houseGlow);
      }
    }

    rebuildDirtyBuildingBatches();

    if (markLayer) {
      markLayer.setSeasonBlend(seasonBlend);
      markLayer.update(elapsed, swayScale);
    }

    // Garden pop-in.
    for (const entry of gardenEntries.values()) {
      if (entry.age < POP_DURATION) {
        entry.age = Math.min(POP_DURATION, entry.age + safeDt);
        const t = entry.age / POP_DURATION;
        entry.group.scale.setScalar(Math.max(0.001, easeOutBack(t)));
      }
    }
  };

  const dispose = (): void => {
    for (const entry of buildingEntries.values()) {
      disposeBuildingEntry(entry);
    }
    buildingEntries.clear();
    for (const entry of gardenEntries.values()) {
      disposeOwnedGeometries(entry.group);
      gardensRoot.remove(entry.group);
    }
    gardenEntries.clear();
    disposeOwnedGeometries(pathsRoot);
    pathsRoot.clear();
    currentPathSignature = null;
    if (terrainBuild) {
      terrainRoot.remove(terrainBuild.group);
      disposeOwnedGeometries(terrainBuild.group);
      terrainBuild = null;
    }
    disposeMarkLayer();
    currentTerrainSignature = null;
    for (let i = 0; i < BUILDING_BATCH_BUCKETS; i += 1) {
      disposeOwnedGeometries(buildingBatchRoots[i]!);
      buildingBatchRoots[i]!.clear();
      buildingBatchDirty[i] = false;
      buildingBatchCounts[i] = 0;
    }
    terrainRoot.clear();
    marksRoot.clear();
    pathsRoot.clear();
    gardensRoot.clear();
    buildingsRoot.clear();
    group.clear();

    for (const geometry of sharedGeos) geometry.dispose();
    sharedGeos.clear();
    for (const material of materialCache.values()) material.dispose();
    materialCache.clear();
    inkLineMat.dispose();
    textures.dispose();
    heroKit.dispose();
    applyLivingPaintUniforms(NEUTRAL_LIVING_PAINT_EFFECTS, washUniforms);
  };

  return {
    group,
    sync,
    setSimBuildingVisuals,
    setSeason,
    getLiveVisualState: () => liveVisualState,
    update,
    dispose,
  };
}
