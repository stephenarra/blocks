/**
 * Lightweight ambient life: seven woodland critters wandering village paths,
 * carrying little loads, pausing to chat, and celebrating new buildings.
 */

import * as THREE from "three";
import {
  COHORT_PRESETS,
  generateVillagerCohort,
  simulatePersonalityCity,
  type CitySimulationResult,
  type CohortPresetId,
  type PopulationTrend,
  type ProceduralVillager,
  type SpeciesGroup,
  type VillageDistrict,
  type VillagerSpecies,
  type WorldSimAgent,
  type WorldSimIntent,
  type WorldSimState,
} from "@blocks/core";

import {
  BODY_BUILD_SPRINGS,
  stepDampedSpring,
  type CharacterBodyBuild,
  type SpringScalarState,
} from "./springSecondary";

import { TILE_SIZE, gridToWorld, sampleTerrainHeight } from "./buildings";
import {
  createCritterRig,
  type CritterLoad,
  type CritterSpecies,
} from "./critters";
import { findPath, isWalkableCell } from "./nav";
import { getSpeedMultiplierAt, recordFootTraffic } from "./roadWear";
import type { BuildingKind, VillagePlan } from "./resolve";
import type { VillageWorldState } from "./world";

/** Compact summary of the live procedural cohort and its emergent trends. */
export interface VillagePersonalitySummary {
  preset: CohortPresetId;
  label: string;
  description: string;
  seed: number;
  days: number;
  whisper: string;
  villagers: ProceduralVillager[];
  speciesGroups: SpeciesGroup[];
  trends: PopulationTrend[];
}

export interface VillageLifeOptions {
  /** Called when critters finish timbering a blueprint; scene places the block. */
  onCommitBlueprint?: (x: number, z: number) => void;
  /** Initial procedural cohort preset. Defaults to "balanced_storybook". */
  preset?: CohortPresetId;
}

export interface VillageLife {
  group: THREE.Group;
  sync(world: VillageWorldState, plan: VillagePlan): void;
  syncWorldSimAgents(sim: WorldSimState): void;
  notifyPlacement(x: number, z: number): void;
  update(dt: number, elapsed: number, dusk: boolean | number): void;
  cancelBlueprintAt(x: number, z: number): boolean;
  cancelActiveBlueprint(): boolean;
  setPersonalityPreset(preset: CohortPresetId): VillagePersonalitySummary;
  getPersonalitySummary(): VillagePersonalitySummary;
  getVillagerProfiles(): ProceduralVillager[];
  dispose(): void;
}

export type VillageLifeLayer = VillageLife;

type CritterRig = ReturnType<typeof createCritterRig>;
type CritterState = "wander" | "inspect" | "chat" | "idle" | "build";

interface Point3 {
  x: number;
  y: number;
  z: number;
}

interface Waypoint {
  x: number;
  z: number;
}

interface Critter {
  id: number;
  simAgentId: string | null;
  species: CritterSpecies;
  profile: ProceduralVillager;
  speciesGroup: SpeciesGroup | null;
  rigSeed: number;
  rig: CritterRig;
  root: THREE.Group;
  rand: () => number;
  position: THREE.Vector3;
  waypoints: Waypoint[];
  waypointRef: Waypoint | null;
  waypointNear: boolean;
  roamTarget: Waypoint | null;
  targetPos: THREE.Vector3;
  state: CritterState;
  stateTimer: number;
  chatCooldown: number;
  chatDuration: number;
  inspectPoint: THREE.Vector3 | null;
  inspectCell: Waypoint | null;
  heading: number;
  speed: number;
  walkPhase: number;
  hop: number;
  moving: boolean;
  yieldTimer: number;
  yieldDir: { x: number; z: number };
  yieldSpeed: number;
  load: CritterLoad;
  loadTimer: number;
  idleTimer: number;
  inspectCount: number;
  working: boolean;
  buildSlot: number;
  placementTimer: number;
  placementX: number;
  placementZ: number;
  secondarySway: SpringScalarState;
  swayBody: THREE.Object3D | null;
  swayHead: THREE.Object3D | null;
  swayHeadSearchTimer: number;
  swayPhase: number;
  swayStiffness: number;
  swayDamping: number;
  windResponsiveness: number;
}

interface ActiveBlueprint {
  x: number;
  z: number;
  progress: number;
  world: Point3;
  group: THREE.Group;
  posts: THREE.Mesh[];
  beams: THREE.Mesh[];
}

const SPRING_BUILD_BY_SPECIES: Record<CritterSpecies, CharacterBodyBuild> = {
  rabbit: "tall_hare",
  badger: "stout_badger",
  fox: "solitary_fox",
  otter: "sleek_otter",
  mouse: "small_kit",
  hedgehog: "small_kit",
};

const SWAY_BODY_NAMES: ReadonlyArray<string> = [
  "cloak",
  "coatTail",
  "torso",
  "FigurineBodyPivot",
];

const SWAY_HEAD_NAMES: ReadonlyArray<string> = [
  "head",
  "headPivot",
  "mixamorig:Head",
  "mixamorigHead",
  "Head",
];

function findFirstNamedChild(
  root: THREE.Object3D,
  names: ReadonlyArray<string>
): THREE.Object3D | null {
  for (let i = 0; i < names.length; i += 1) {
    const found = root.getObjectByName(names[i]!);
    if (found) return found;
  }
  return null;
}

const CRITTER_COUNT = 7;
const COHORT_SIM_DAYS = 6;
const CHAT_DISTANCE = 0.65;
const ARRIVE_EPS = 0.12;
const ARRIVE_HYSTERESIS = 0.3;
const BRIDGE_WALK_LIFT = 0.16;
/** Tiny foot clearance so paws sit on the rendered terrain without z-fighting. */
const TERRAIN_FOOT_CLEARANCE = 0.006;
const KEEP_RIGHT_DISTANCE = 0.65;
const KEEP_RIGHT_DISTANCE_SQ = KEEP_RIGHT_DISTANCE * KEEP_RIGHT_DISTANCE;
const YAW_DEADZONE = 0.08;
const MAX_TURN_RATE = 5.0;
const YIELD_STEP_DISTANCE = 0.2;
const YIELD_DURATION_MIN = 0.6;
const YIELD_DURATION_MAX = 0.9;
const PAIR_COOLDOWN = 2.5;
const PLACEMENT_REACTION_RADIUS = 4.5;
const PLACEMENT_REACTION_TIME = 0.42;
/** Footprint wear deposited per second while a critter walks. */
const FOOT_TRAFFIC_PER_SECOND = 0.4;

/** Ground speed multiplier per WorldSim intent while travelling. */
const INTENT_SPEED_MULTIPLIERS: Record<WorldSimIntent, number> = {
  explore: 1.35,
  harvest: 1.25,
  return_home: 1.7,
  claim: 1.5,
  socialize: 1.15,
  rest: 1.1,
};

const BUILDING_ROUTINE_WEIGHTS: Record<BuildingKind, number> = {
  bakery: 6,
  market: 6,
  windmill: 4,
  dock: 4,
  inn: 4,
  chapel: 4,
  lighthouse: 4,
  cottage: 1.5,
  tower: 1,
  bridge: 0,
};

const BLUEPRINT_INK = 0x5b4636;
const BLUEPRINT_STAKE = 0x7a5a3d;
const BLUEPRINT_TIMBER = 0x9a7a56;
const BLUEPRINT_FIRST_DELAY = 14;
const BLUEPRINT_COOLDOWN = 14;
const BLUEPRINT_RETRY_DELAY = 3;
/** Maximum share of flat buildable land autonomous blueprints may occupy. */
const BLUEPRINT_MAX_DENSITY = 0.35;
const BLUEPRINT_WORK_SECONDS = 6;
const BLUEPRINT_WORK_FPS = 12;
const BLUEPRINT_HALF = TILE_SIZE * 0.44;
const BLUEPRINT_INNER_HALF = TILE_SIZE * 0.3;
const BLUEPRINT_FRAME_SPAN = TILE_SIZE * 0.32;
const BUILD_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-0.44, 0.3],
  [0.44, 0.3],
];
const ORTHOGONAL_STEPS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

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

function keyOf(x: number, z: number): string {
  return `${x},${z}`;
}

const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

const clampSigned = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(-1, value)) : 0;

const SPECIES_PLURAL: Record<VillagerSpecies, string> = {
  rabbit: "Rabbits",
  badger: "Badgers",
  hedgehog: "Hedgehogs",
  otter: "Otters",
  fox: "Foxes",
};

const DISTRICT_PHRASE: Record<VillageDistrict, string> = {
  brook: "by the brook",
  meadow: "in the meadow",
  hill: "up on the hill",
  crossroads: "at the crossroads",
};

const resolvePresetId = (preset: CohortPresetId): CohortPresetId =>
  COHORT_PRESETS[preset] ? preset : "balanced_storybook";

/** Concise storybook whisper derived from the top emergent trend/group. */
function buildPersonalityWhisper(
  simulation: Pick<CitySimulationResult, "trends" | "speciesGroups">
): string {
  const topGroup = simulation.speciesGroups[0];
  const speciesLine = topGroup
    ? `${SPECIES_PLURAL[topGroup.species]} are gathering ${DISTRICT_PHRASE[topGroup.district]}`
    : null;
  const topTrend = simulation.trends[0];
  if (topTrend) {
    switch (topTrend.kind) {
      case "species_enclave":
        return speciesLine ?? "Species families are gathering in their own pockets";
      case "hoarding_enclosure":
        return "Fences are creeping across the meadow";
      case "market_boom":
        return "Awnings are spilling across the crossroads";
      case "bridge_clique":
        return "Bridge-keepers are gathering at the crossing";
      case "dawn_dusk_split":
        return "Early risers and night owls keep separate hours";
      case "quiet_commons":
        return "Shared hearths glow late across the commons";
      default:
        break;
    }
  }
  if (speciesLine) return speciesLine;
  return "A gentle mix of neighbors settles in";
}

interface DistrictPlan {
  anchors: Record<VillageDistrict, Waypoint>;
  neighborhoods: Record<VillageDistrict, Waypoint[]>;
  cellDistrict: Map<string, VillageDistrict>;
}

function createFallbackDistrictPlan(roamPoints: Waypoint[]): DistrictPlan {
  const fallbackPoint = roamPoints[0] ?? { x: 0, z: 0 };
  const fallbackPool = roamPoints.length > 0 ? roamPoints.slice(0, 12) : [fallbackPoint];
  const anchors: Record<VillageDistrict, Waypoint> = {
    brook: { ...fallbackPoint },
    meadow: { ...fallbackPoint },
    hill: { ...fallbackPoint },
    crossroads: { ...fallbackPoint },
  };
  const neighborhoods: Record<VillageDistrict, Waypoint[]> = {
    brook: fallbackPool,
    meadow: fallbackPool,
    hill: fallbackPool,
    crossroads: fallbackPool,
  };
  return { anchors, neighborhoods, cellDistrict: new Map() };
}

/**
 * Maps the walkable roam network into four storybook districts so species
 * groups have distinct places to gather: waterside bank/bridge cells for the
 * brook, hill cells for the hill, building/path-dense hubs for the crossroads,
 * and open meadow for the meadow.
 */
function buildDistrictPlan(
  world: VillageWorldState,
  plan: VillagePlan,
  roamPoints: Waypoint[]
): DistrictPlan {
  if (roamPoints.length === 0) return createFallbackDistrictPlan(roamPoints);
  const size = world.size;
  const INF = Number.POSITIVE_INFINITY;

  const distanceField = (
    isSource: (x: number, z: number) => boolean
  ): number[][] => {
    const dist: number[][] = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => INF)
    );
    const queue: Array<[number, number]> = [];
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        if (isSource(x, z)) {
          dist[z]![x] = 0;
          queue.push([x, z]);
        }
      }
    }
    let head = 0;
    const steps: ReadonlyArray<readonly [number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    while (head < queue.length) {
      const [x, z] = queue[head]!;
      head += 1;
      const base = dist[z]![x]!;
      for (const [dx, dz] of steps) {
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
        if (dist[nz]![nx]! <= base + 1) continue;
        dist[nz]![nx] = base + 1;
        queue.push([nx, nz]);
      }
    }
    return dist;
  };

  const waterDist = distanceField(
    (x, z) => world.terrain[z]?.[x]?.kind === "water"
  );
  const hillDist = distanceField(
    (x, z) => world.terrain[z]?.[x]?.kind === "hill"
  );

  const pathKeys = new Set(plan.paths.map((path) => keyOf(path.x, path.z)));
  const buildingKeys = new Set(
    plan.buildings.map((building) => keyOf(building.x, building.z))
  );
  const center = (size - 1) / 2;

  const scoresFor = (point: Waypoint): Record<VillageDistrict, number> => {
    const cell = world.terrain[point.z]?.[point.x];
    const kind = cell?.kind ?? "meadow";
    const wd = Number.isFinite(waterDist[point.z]?.[point.x])
      ? waterDist[point.z]![point.x]!
      : 8;
    const hd = Number.isFinite(hillDist[point.z]?.[point.x])
      ? hillDist[point.z]![point.x]!
      : 8;
    let density = 0;
    for (let dz = -3; dz <= 3; dz += 1) {
      for (let dx = -3; dx <= 3; dx += 1) {
        if (Math.abs(dx) + Math.abs(dz) > 4) continue;
        const key = keyOf(point.x + dx, point.z + dz);
        if (pathKeys.has(key)) density += 1;
        if (buildingKeys.has(key)) density += 2.4;
      }
    }
    const centerBias = Math.hypot(point.x - center, point.z - center) * 0.015;
    return {
      brook:
        kind === "water" ? -4 : kind === "bank" ? -2.6 : Math.min(3, wd * 0.4),
      hill:
        kind === "hill" ? -4 : Math.min(3, hd * 0.4),
      meadow:
        kind === "meadow" ? -1.5 : kind === "bank" ? 0.25 : kind === "hill" ? 0.6 : 3,
      crossroads: -Math.min(2.3, density * 0.12) + centerBias,
    };
  };

  const scored = roamPoints.map((point) => ({
    point,
    scores: scoresFor(point),
  }));
  const pools: Record<VillageDistrict, Waypoint[]> = {
    brook: [],
    meadow: [],
    hill: [],
    crossroads: [],
  };
  const cellDistrict = new Map<string, VillageDistrict>();
  const districtOrder: readonly VillageDistrict[] = [
    "brook",
    "meadow",
    "hill",
    "crossroads",
  ];

  for (const entry of scored) {
    let best: VillageDistrict = "meadow";
    let bestScore = Number.POSITIVE_INFINITY;
    for (const district of districtOrder) {
      const score = entry.scores[district];
      if (score < bestScore - 1e-9) {
        bestScore = score;
        best = district;
      }
    }
    pools[best].push(entry.point);
    cellDistrict.set(keyOf(entry.point.x, entry.point.z), best);
  }

  const anchors = {} as Record<VillageDistrict, Waypoint>;
  const neighborhoods = {} as Record<VillageDistrict, Waypoint[]>;
  for (const district of districtOrder) {
    const ranked = [...scored].sort(
      (a, b) =>
        a.scores[district] - b.scores[district] ||
        a.point.z - b.point.z ||
        a.point.x - b.point.x
    );
    if (pools[district].length === 0) {
      for (const entry of ranked.slice(0, Math.min(3, ranked.length))) {
        pools[district].push(entry.point);
      }
    }
    const anchor = ranked[0]?.point ?? roamPoints[0]!;
    anchors[district] = { x: anchor.x, z: anchor.z };
    pools[district].sort(
      (a, b) =>
        Math.hypot(a.x - anchor.x, a.z - anchor.z) -
          Math.hypot(b.x - anchor.x, b.z - anchor.z) ||
        a.z - b.z ||
        a.x - b.x
    );
    neighborhoods[district] = pools[district].slice(0, 14);
  }

  return { anchors, neighborhoods, cellDistrict };
}

function readWorldPos(result: unknown): Point3 {
  if (Array.isArray(result)) {
    if (result.length >= 3) {
      return {
        x: Number(result[0]) || 0,
        y: Number(result[1]) || 0,
        z: Number(result[2]) || 0,
      };
    }
    return {
      x: Number(result[0]) || 0,
      y: 0,
      z: Number(result[1]) || 0,
    };
  }
  if (result && typeof result === "object") {
    const obj = result as { x?: unknown; y?: unknown; z?: unknown };
    if (typeof obj.x === "number" && typeof obj.z === "number") {
      return {
        x: obj.x,
        y: typeof obj.y === "number" ? obj.y : 0,
        z: obj.z,
      };
    }
  }
  return { x: 0, y: 0, z: 0 };
}

function gridWorld(
  x: number,
  z: number,
  size: number,
  elevation: number
): Point3 {
  return readWorldPos(gridToWorld(x, z, size, elevation));
}

function gridToWorldCoords(
  x: number,
  z: number,
  size: number
): { wx: number; wz: number } {
  const p = gridWorld(x, z, size, 0);
  return { wx: p.x, wz: p.z };
}

function pickLoad(rand: () => number, dusk: boolean): CritterLoad {
  const roll = rand();
  if (dusk && roll < 0.4) return "lantern";
  if (roll < 0.34) return "bread";
  if (roll < 0.56) return "timber";
  return "none";
}

function buildRoamPoints(
  world: VillageWorldState,
  plan: VillagePlan
): Waypoint[] {
  const points = new Map<string, Waypoint>();
  const add = (x: number, z: number): void => {
    if (!isWalkableCell(world, plan, x, z)) return;
    const key = keyOf(x, z);
    if (!points.has(key)) points.set(key, { x, z });
  };

  // Village paths and bridges form the main walkway network.
  for (const path of plan.paths) {
    add(path.x, path.z);
  }

  // Open walkable cells next to buildings give critters room to mill about.
  for (const building of plan.buildings) {
    for (const [dx, dz] of ORTHOGONAL_STEPS) {
      add(building.x + dx, building.z + dz);
    }
  }

  // Fallback: any walkable cell on the island.
  if (points.size === 0) {
    for (let z = 0; z < world.size; z += 1) {
      for (let x = 0; x < world.size; x += 1) {
        add(x, z);
      }
    }
  }

  return [...points.values()];
}

function disposeObject(root: THREE.Object3D): void {
  const disposedMaterials = new Set<THREE.Material>();
  const disposedGeometries = new Set<THREE.BufferGeometry>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !disposedGeometries.has(mesh.geometry)) {
      disposedGeometries.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const material = mesh.material;
    if (Array.isArray(material)) {
      for (const mat of material) {
        if (!disposedMaterials.has(mat)) {
          disposedMaterials.add(mat);
          mat.dispose();
        }
      }
    } else if (material && !disposedMaterials.has(material)) {
      disposedMaterials.add(material);
      material.dispose();
    }
  });
}

function squareOutlinePoints(half: number): THREE.Vector3[] {
  return [
    new THREE.Vector3(-half, 0.02, -half),
    new THREE.Vector3(half, 0.02, -half),
    new THREE.Vector3(half, 0.02, half),
    new THREE.Vector3(-half, 0.02, half),
  ];
}

function buildBlueprintVisual(worldPos: Point3): {
  group: THREE.Group;
  posts: THREE.Mesh[];
  beams: THREE.Mesh[];
} {
  const root = new THREE.Group();
  root.position.set(worldPos.x, worldPos.y + 0.01, worldPos.z);

  const outlineMat = new THREE.LineBasicMaterial({
    color: BLUEPRINT_INK,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  const outline = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(squareOutlinePoints(BLUEPRINT_HALF)),
    outlineMat
  );
  root.add(outline);

  const innerMat = new THREE.LineBasicMaterial({
    color: BLUEPRINT_INK,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const inner = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(
      squareOutlinePoints(BLUEPRINT_INNER_HALF)
    ),
    innerMat
  );
  root.add(inner);

  const corners: ReadonlyArray<readonly [number, number]> = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  // Four tiny wooden stakes pinning the sepia drawing to the meadow.
  const stakeGeo = new THREE.BoxGeometry(0.045, 0.15, 0.045);
  const stakeMat = new THREE.MeshStandardMaterial({
    color: BLUEPRINT_STAKE,
    roughness: 0.92,
    metalness: 0.02,
  });
  for (const [sx, sz] of corners) {
    const stake = new THREE.Mesh(stakeGeo, stakeMat);
    stake.position.set(sx * BLUEPRINT_HALF, 0.075, sz * BLUEPRINT_HALF);
    stake.castShadow = true;
    root.add(stake);
  }

  // Timber frame/scaffold that rises smoothly with work progress.
  const postGeo = new THREE.BoxGeometry(0.055, 1, 0.055);
  postGeo.translate(0, 0.5, 0);
  const frameMat = new THREE.MeshStandardMaterial({
    color: BLUEPRINT_TIMBER,
    roughness: 0.9,
    metalness: 0.02,
  });
  const posts: THREE.Mesh[] = [];
  for (const [sx, sz] of corners) {
    const post = new THREE.Mesh(postGeo, frameMat);
    post.position.set(sx * BLUEPRINT_FRAME_SPAN, 0, sz * BLUEPRINT_FRAME_SPAN);
    post.scale.y = 0.06;
    post.castShadow = true;
    posts.push(post);
    root.add(post);
  }

  const beamGeo = new THREE.BoxGeometry(1, 0.045, 0.045);
  const beamSpecs: ReadonlyArray<readonly [number, number, number]> = [
    [0, BLUEPRINT_FRAME_SPAN, 0],
    [0, -BLUEPRINT_FRAME_SPAN, 0],
    [BLUEPRINT_FRAME_SPAN, 0, Math.PI / 2],
    [-BLUEPRINT_FRAME_SPAN, 0, Math.PI / 2],
  ];
  const beams: THREE.Mesh[] = [];
  for (const [bx, bz, rotY] of beamSpecs) {
    const beam = new THREE.Mesh(beamGeo, frameMat);
    beam.position.set(bx, 0.06, bz);
    beam.rotation.y = rotY;
    beam.scale.x = BLUEPRINT_FRAME_SPAN * 2;
    beam.castShadow = true;
    beams.push(beam);
    root.add(beam);
  }

  return { group: root, posts, beams };
}

function updateBlueprintVisual(bp: ActiveBlueprint): void {
  const smooth = bp.progress * bp.progress * (3 - 2 * bp.progress);
  const height = 0.06 + smooth * 0.78;
  for (const post of bp.posts) {
    post.scale.y = height;
  }
  const beamSpan = BLUEPRINT_FRAME_SPAN * 2 * (0.25 + 0.75 * smooth);
  for (const beam of bp.beams) {
    beam.position.y = height;
    beam.scale.x = beamSpan;
  }
}

export function createVillageLife(
  seed: number,
  options: VillageLifeOptions = {}
): VillageLife {
  const group = new THREE.Group();
  group.name = "village-life";

  const buildPersonalitySummary = (
    preset: CohortPresetId
  ): VillagePersonalitySummary => {
    const resolved = resolvePresetId(preset);
    const cohort = generateVillagerCohort(seed, CRITTER_COUNT, resolved);
    const simulation = simulatePersonalityCity(
      cohort,
      COHORT_SIM_DAYS,
      seed,
      resolved
    );
    const presetDef = COHORT_PRESETS[resolved];
    return {
      preset: resolved,
      label: presetDef.label,
      description: presetDef.description,
      seed,
      days: COHORT_SIM_DAYS,
      whisper: buildPersonalityWhisper(simulation),
      villagers: simulation.villagers,
      speciesGroups: simulation.speciesGroups,
      trends: simulation.trends,
    };
  };

  const indexSpeciesGroups = (
    summary: VillagePersonalitySummary
  ): Map<string, SpeciesGroup> => {
    const map = new Map<string, SpeciesGroup>();
    for (const speciesGroup of summary.speciesGroups) {
      for (const memberId of speciesGroup.memberIds) {
        map.set(memberId, speciesGroup);
      }
    }
    return map;
  };

  let currentPreset = resolvePresetId(options.preset ?? "balanced_storybook");
  let personalitySummary = buildPersonalitySummary(currentPreset);
  let speciesGroupByVillagerId = indexSpeciesGroups(personalitySummary);

  const masterRand = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const critters: Critter[] = [];
  const pairCooldowns = new Map<string, number>();
  let roamPoints: Waypoint[] = [];
  let districtPlan: DistrictPlan = createFallbackDistrictPlan(roamPoints);
  let worldSize = 24;
  let lastDusk = false;
  let lastDuskFactor = 0;
  let latestState: VillageWorldState | null = null;
  let latestPlan: VillagePlan | null = null;
  let boundWorldSimAgents: WorldSimAgent[] = [];
  const boundWorldSimAgentsById = new Map<string, WorldSimAgent>();
  let boundWorldSimWidth = 12;
  let boundWorldSimHeight = 8;
  let activeBlueprint: ActiveBlueprint | null = null;
  let blueprintTimer = BLUEPRINT_FIRST_DELAY;

  const groundHeightAtWorld = (wx: number, wz: number): number => {
    if (!latestState) return 0;
    const offset = ((worldSize - 1) * TILE_SIZE) / 2;
    const gx = Math.min(Math.max((wx + offset) / TILE_SIZE, 0), worldSize - 1);
    const gz = Math.min(Math.max((wz + offset) / TILE_SIZE, 0), worldSize - 1);
    const ix = Math.round(gx);
    const iz = Math.round(gz);
    const isBridge = latestPlan?.buildings.some(
      (building) =>
        building.kind === "bridge" && building.x === ix && building.z === iz
    );
    if (isBridge) {
      return BRIDGE_WALK_LIFT;
    }
    return sampleTerrainHeight(latestState, gx, gz) + TERRAIN_FOOT_CLEARANCE;
  };

  const waypointWorld = (x: number, z: number): Point3 => {
    const elevation = latestState?.terrain[z]?.[x]?.elevation ?? 0;
    const point = gridWorld(x, z, worldSize, elevation);
    point.y = groundHeightAtWorld(point.x, point.z);
    return point;
  };

  const worldToGrid = (wx: number, wz: number): Waypoint => {
    const offset = ((worldSize - 1) * TILE_SIZE) / 2;
    const x = Math.round((wx + offset) / TILE_SIZE);
    const z = Math.round((wz + offset) / TILE_SIZE);
    return {
      x: Math.min(Math.max(x, 0), worldSize - 1),
      z: Math.min(Math.max(z, 0), worldSize - 1),
    };
  };

  const critterGrid = (critter: Critter): Waypoint =>
    worldToGrid(critter.position.x, critter.position.z);

  const isDuskNow = (): boolean => lastDusk || lastDuskFactor > 0.45;

  const setCritterLoad = (critter: Critter, load: CritterLoad): void => {
    if (critter.load === load) {
      critter.rig.setLoad(load);
      return;
    }
    critter.load = load;
    critter.rig.setLoad(load);
    if (load !== "none") {
      critter.loadTimer = 7 + critter.rand() * 8;
    }
  };

  const buildingKindForPoint = (point: Waypoint | null): BuildingKind | null => {
    const plan = latestPlan;
    if (!plan || !point) return null;
    for (const building of plan.buildings) {
      if (building.x === point.x && building.z === point.z) return building.kind;
    }
    for (const building of plan.buildings) {
      const dx = building.x - point.x;
      const dz = building.z - point.z;
      if (Math.abs(dx) + Math.abs(dz) === 1) return building.kind;
    }
    return null;
  };

  const applyRoutineLoad = (
    critter: Critter,
    destinationKind: BuildingKind | null,
    leavingKind: BuildingKind | null
  ): void => {
    if (critter.state === "build") return;
    if (destinationKind === "windmill" || destinationKind === "dock") {
      setCritterLoad(critter, "timber");
      return;
    }
    if (destinationKind === "bakery" || destinationKind === "market") {
      setCritterLoad(critter, "bread");
      return;
    }
    if (leavingKind === "bakery" || leavingKind === "market") {
      setCritterLoad(critter, "bread");
      return;
    }
    if (isDuskNow() && critter.load !== "timber") {
      setCritterLoad(critter, "lantern");
    }
  };

  const assignWanderPath = (
    critter: Critter,
    preserveTarget = false
  ): boolean => {
    const state = latestState;
    const plan = latestPlan;
    critter.waypoints = [];
    if (!state || !plan || roamPoints.length === 0) {
      critter.roamTarget = null;
      return false;
    }

    const from = critterGrid(critter);
    const applyDestination = (destination: Waypoint): boolean => {
      const path = findPath(
        state,
        plan,
        from.x,
        from.z,
        destination.x,
        destination.z
      );
      if (path.length === 0) return false;
      critter.roamTarget = { x: destination.x, z: destination.z };
      critter.waypoints = path;
      const final = path[path.length - 1]!;
      const world = waypointWorld(final.x, final.z);
      critter.targetPos.set(world.x, world.y, world.z);
      return true;
    };

    if (preserveTarget && critter.roamTarget) {
      if (applyDestination(critter.roamTarget)) return true;
    }

    const leavingKind =
      buildingKindForPoint(critter.roamTarget) ??
      buildingKindForPoint(from);
    const applyWithRoutineLoad = (destination: Waypoint): boolean => {
      if (!applyDestination(destination)) return false;
      applyRoutineLoad(
        critter,
        buildingKindForPoint(destination),
        leavingKind
      );
      return true;
    };

    const profile = critter.profile;
    const sociability = clampSigned(profile.temperament.sociability);
    const generosity = clampSigned(profile.temperament.generosity);
    const socialPull = clamp01((sociability + generosity + 2) / 4);
    const preferredDistrict =
      critter.speciesGroup?.district ?? profile.district;

    const applyFresh = (destination: Waypoint | null): boolean => {
      if (!destination) return false;
      if (destination.x === from.x && destination.z === from.z) return false;
      return applyWithRoutineLoad(destination);
    };

    const nearestRoamPointTo = (
      target: Critter,
      pool: Waypoint[] = roamPoints
    ): Waypoint | null => {
      const targetGrid = critterGrid(target);
      let best: Waypoint | null = null;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const point of pool) {
        const dx = point.x - targetGrid.x;
        const dz = point.z - targetGrid.z;
        const dist = dx * dx + dz * dz;
        if (dist < bestDist) {
          bestDist = dist;
          best = point;
        }
      }
      return best;
    };

    // Purposeful routines: social and generous villagers are more likely to
    // visit lively doorsteps and shared hearths (inn, chapel, market, bakery).
    const routineChance = 0.18 + 0.6 * socialPull;
    if (critter.rand() < routineChance) {
      const routineWeightFor = (kind: BuildingKind): number => {
        const base = BUILDING_ROUTINE_WEIGHTS[kind] ?? 0;
        if (base <= 0) return 0;
        if (kind === "inn" || kind === "chapel") {
          return (
            base *
            (1 +
              Math.max(0, generosity) * 1.15 +
              Math.max(0, sociability) * 0.5)
          );
        }
        if (kind === "market" || kind === "bakery") {
          return (
            base *
            (1 +
              Math.max(0, sociability) * 0.45 +
              Math.max(0, generosity) * 0.3)
          );
        }
        return base;
      };
      let totalWeight = 0;
      for (const building of plan.buildings) {
        totalWeight += routineWeightFor(building.kind);
      }
      if (totalWeight > 0) {
        for (let attempt = 0; attempt < 4; attempt += 1) {
          let roll = critter.rand() * totalWeight;
          let chosen: Waypoint | null = null;
          for (const building of plan.buildings) {
            const weight = routineWeightFor(building.kind);
            if (weight <= 0) continue;
            roll -= weight;
            if (roll <= 0) {
              const stepsFrom =
                Math.abs(building.x - from.x) + Math.abs(building.z - from.z);
              if (stepsFrom > 1) {
                chosen = { x: building.x, z: building.z };
              }
              break;
            }
          }
          if (chosen && applyWithRoutineLoad(chosen)) return true;
        }
      }
    }

    // Sociable, generous neighbors still cross bridges and mingle at shared
    // hearths with other species instead of staying locked in their enclave.
    const crossChance = 0.08 + 0.42 * socialPull;
    if (critter.rand() < crossChance) {
      const others = critters.filter(
        (other) =>
          other.id !== critter.id && other.profile.species !== profile.species
      );
      if (others.length > 0) {
        const start = Math.floor(critter.rand() * others.length);
        for (let i = 0; i < others.length; i += 1) {
          const other = others[(start + i) % others.length]!;
          if (applyFresh(nearestRoamPointTo(other))) return true;
        }
      }
      const communal = plan.buildings.filter(
        (building) =>
          building.kind === "inn" ||
          building.kind === "chapel" ||
          building.kind === "market" ||
          building.kind === "bakery"
      );
      const hearthPool = communal.length > 0 ? communal : plan.buildings;
      if (hearthPool.length > 0) {
        const start = Math.floor(critter.rand() * hearthPool.length);
        for (let i = 0; i < hearthPool.length; i += 1) {
          const building = hearthPool[(start + i) % hearthPool.length]!;
          if (
            applyWithRoutineLoad({ x: building.x, z: building.z })
          ) {
            return true;
          }
        }
      }
    }

    // Species-group pull: gravitate toward same-species neighbors in the
    // group and the group's storybook district.
    const groupPeers = critter.speciesGroup
      ? critters.filter(
          (other) =>
            other.id !== critter.id &&
            critter.speciesGroup!.memberIds.includes(other.profile.id)
        )
      : [];
    const speciesPeers =
      groupPeers.length > 0
        ? groupPeers
        : critters.filter(
            (other) =>
              other.id !== critter.id &&
              other.profile.species === profile.species
          );
    const peerChance = 0.42 + 0.12 * Math.max(0, -sociability);
    if (speciesPeers.length > 0 && critter.rand() < peerChance) {
      const start = Math.floor(critter.rand() * speciesPeers.length);
      for (let i = 0; i < speciesPeers.length; i += 1) {
        const peer = speciesPeers[(start + i) % speciesPeers.length]!;
        const peerPoint = nearestRoamPointTo(peer);
        if (!peerPoint) continue;
        if (
          !critter.simAgentId &&
          peerPoint.x === from.x &&
          peerPoint.z === from.z
        ) {
          // Already sharing a spot with a species peer: linger together
          // instead of drifting off to a distant district cell.
          critter.roamTarget = { x: from.x, z: from.z };
          critter.waypoints = [];
          const world = waypointWorld(from.x, from.z);
          critter.targetPos.set(world.x, world.y, world.z);
          critter.state = "idle";
          critter.stateTimer = 0.8 + critter.rand() * 1.6;
          critter.idleTimer = 0;
          return true;
        }
        if (applyFresh(peerPoint)) return true;
      }
    }

    const neighborhood =
      districtPlan.neighborhoods[preferredDistrict] ?? roamPoints;
    if (neighborhood.length > 0) {
      const start = Math.floor(critter.rand() * neighborhood.length);
      for (let i = 0; i < neighborhood.length; i += 1) {
        const destination = neighborhood[(start + i) % neighborhood.length]!;
        if (applyFresh(destination)) return true;
      }
    }

    const start = Math.floor(critter.rand() * roamPoints.length);
    let sameCell: Waypoint | null = null;
    for (let i = 0; i < roamPoints.length; i += 1) {
      const destination = roamPoints[(start + i) % roamPoints.length]!;
      if (destination.x === from.x && destination.z === from.z) {
        if (!sameCell) sameCell = destination;
        continue;
      }
      if (applyWithRoutineLoad(destination)) return true;
    }
    if (sameCell && applyWithRoutineLoad(sameCell)) return true;

    // Isolated from the village network (e.g. a wall was built around the
    // critter): fall back to any wanderable cell reachable on its own side.
    const size = state.size;
    const totalCells = size * size;
    const offset = Math.floor(critter.rand() * totalCells);
    for (let i = 0; i < totalCells; i += 1) {
      const index = (offset + i) % totalCells;
      const destination = { x: index % size, z: Math.floor(index / size) };
      if (!isWalkableCell(state, plan, destination.x, destination.z)) continue;
      if (destination.x === from.x && destination.z === from.z) continue;
      if (applyWithRoutineLoad(destination)) return true;
    }

    critter.roamTarget = null;
    critter.waypoints = [];
    return false;
  };

  const makeCritter = (
    index: number,
    speciesOverride?: CritterSpecies
  ): Critter => {
    const critterSeed = Math.floor(masterRand() * 0xffffffff);
    const rand = mulberry32((critterSeed + index * 977) >>> 0);
    const profile =
      personalitySummary.villagers[
        index % Math.max(1, personalitySummary.villagers.length)
      ]!;
    const species: CritterSpecies = speciesOverride ?? profile.species;
    const rig = createCritterRig(species, critterSeed);
    const root = new THREE.Group();
    root.name = `critter-${species}-${index}`;
    root.add(rig.group);
    group.add(root);
    const springProfile =
      BODY_BUILD_SPRINGS[SPRING_BUILD_BY_SPECIES[species]];

    const critter: Critter = {
      id: index,
      simAgentId: null,
      species,
      profile,
      speciesGroup: speciesGroupByVillagerId.get(profile.id) ?? null,
      rigSeed: critterSeed,
      rig,
      root,
      rand,
      position: new THREE.Vector3(),
      waypoints: [],
      waypointRef: null,
      waypointNear: false,
      roamTarget: null,
      targetPos: new THREE.Vector3(),
      state: "wander",
      stateTimer: 0,
      chatCooldown: rand() * 3,
      chatDuration: 0,
      inspectPoint: null,
      inspectCell: null,
      heading: rand() * Math.PI * 2,
      speed: TILE_SIZE * (0.42 + rand() * 0.24),
      walkPhase: rand() * Math.PI * 2,
      hop: 0,
      moving: false,
      yieldTimer: 0,
      yieldDir: { x: 0, z: 0 },
      yieldSpeed: 0,
      load: "none",
      loadTimer: 4 + rand() * 8,
      idleTimer: rand() * 1.5,
      inspectCount: 0,
      working: false,
      buildSlot: -1,
      placementTimer: 0,
      placementX: 0,
      placementZ: 0,
      secondarySway: { value: 0, velocity: 0 },
      swayBody: findFirstNamedChild(rig.group, SWAY_BODY_NAMES),
      swayHead: findFirstNamedChild(rig.group, SWAY_HEAD_NAMES),
      swayHeadSearchTimer: 0,
      swayPhase: ((critterSeed % 6283) / 1000) * Math.PI,
      swayStiffness: springProfile.cloak.stiffness,
      swayDamping: springProfile.cloak.damping,
      windResponsiveness: springProfile.windResponsiveness,
    };
    rig.setLoad("none");
    rig.setPose(critter.walkPhase, 0, false, false);
    root.rotation.y = critter.heading;
    return critter;
  };

  for (let i = 0; i < CRITTER_COUNT; i += 1) {
    critters.push(makeCritter(i));
  }

  const initialLoads: CritterLoad[] = ["bread", "timber", "none", "bread", "none", "timber", "none"];
  critters.forEach((critter, index) => {
    critter.load = initialLoads[index % initialLoads.length]!;
    critter.rig.setLoad(critter.load);
    critter.loadTimer = 6 + critter.rand() * 8;
  });

  const applyPersonalityProfile = (
    critter: Critter,
    profile: ProceduralVillager
  ): void => {
    critter.profile = profile;
    critter.speciesGroup =
      speciesGroupByVillagerId.get(profile.id) ?? null;
    if (critter.species === profile.species) return;

    const species: VillagerSpecies = profile.species;
    const oldRig = critter.rig;
    critter.root.remove(oldRig.group);
    oldRig.dispose();
    const rig = createCritterRig(species, critter.rigSeed);
    critter.rig = rig;
    critter.species = species;
    critter.root.name = `critter-${species}-${critter.id}`;
    critter.root.add(rig.group);
    const springProfile =
      BODY_BUILD_SPRINGS[SPRING_BUILD_BY_SPECIES[species]];
    critter.swayBody = findFirstNamedChild(rig.group, SWAY_BODY_NAMES);
    critter.swayHead = findFirstNamedChild(rig.group, SWAY_HEAD_NAMES);
    critter.swayStiffness = springProfile.cloak.stiffness;
    critter.swayDamping = springProfile.cloak.damping;
    critter.windResponsiveness = springProfile.windResponsiveness;
    rig.setLoad(critter.load);
    rig.setPose(
      critter.walkPhase,
      critter.hop,
      critter.moving,
      lastDusk,
      0.016,
      critter.state === "chat",
      0
    );
  };

  const setPersonalityPreset = (
    preset: CohortPresetId
  ): VillagePersonalitySummary => {
    currentPreset = resolvePresetId(preset);
    personalitySummary = buildPersonalitySummary(currentPreset);
    speciesGroupByVillagerId = indexSpeciesGroups(personalitySummary);
    const villagers = personalitySummary.villagers;
    if (villagers.length > 0) {
      for (const critter of critters) {
        const profile = villagers[critter.id % villagers.length]!;
        applyPersonalityProfile(critter, profile);
      }
    }
    if (latestState && latestPlan && roamPoints.length > 0) {
      for (const critter of critters) {
        if (critter.state === "wander" || critter.state === "idle") {
          critter.state = "wander";
          critter.stateTimer = 0;
          assignWanderPath(critter);
        }
      }
    }
    return personalitySummary;
  };

  const getPersonalitySummary = (): VillagePersonalitySummary =>
    personalitySummary;

  const getVillagerProfiles = (): ProceduralVillager[] =>
    critters.map((critter) => critter.profile);

  const placeCrittersOnRoamPoints = (): void => {
    if (roamPoints.length === 0) return;
    critters.forEach((critter, index) => {
      const pointIndex = Math.min(
        roamPoints.length - 1,
        Math.floor((index / CRITTER_COUNT) * roamPoints.length)
      );
      const point = roamPoints[pointIndex]!;
      const world = waypointWorld(point.x, point.z);
      critter.position.set(world.x, world.y, world.z);
      critter.root.position.copy(critter.position);
      critter.waypoints = [];
      critter.waypointRef = null;
      critter.waypointNear = false;
      critter.roamTarget = null;
      critter.yieldTimer = 0;
      critter.yieldDir.x = 0;
      critter.yieldDir.z = 0;
      critter.yieldSpeed = 0;
      critter.state = "wander";
      assignWanderPath(critter);
    });
  };

  const findNearestWalkablePoint = (wx: number, wz: number): Point3 | null => {
    const state = latestState;
    const plan = latestPlan;
    if (!state || !plan) return null;
    let best: Point3 | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let z = 0; z < state.size; z += 1) {
      for (let x = 0; x < state.size; x += 1) {
        if (!isWalkableCell(state, plan, x, z)) continue;
        const world = waypointWorld(x, z);
        const dx = world.x - wx;
        const dz = world.z - wz;
        const dist = dx * dx + dz * dz;
        if (dist < bestDist) {
          bestDist = dist;
          best = world;
        }
      }
    }
    return best;
  };

  const releaseBuilder = (critter: Critter): void => {
    critter.state = "wander";
    critter.working = false;
    critter.buildSlot = -1;
    critter.stateTimer = 0;
    critter.inspectPoint = null;
    critter.inspectCell = null;
    critter.hop = 0;
    critter.yieldTimer = 0;
    critter.load = "none";
    critter.rig.setLoad("none");
    critter.loadTimer = 5 + critter.rand() * 6;
    assignWanderPath(critter);
  };

  const clearActiveBlueprint = (nextCooldown: number): void => {
    const blueprint = activeBlueprint;
    if (!blueprint) return;
    activeBlueprint = null;
    group.remove(blueprint.group);
    disposeObject(blueprint.group);
    for (const critter of critters) {
      if (critter.state === "build") releaseBuilder(critter);
    }
    blueprintTimer = Math.max(blueprintTimer, nextCooldown);
  };

  const findBlueprintSite = (): { x: number; z: number } | null => {
    const state = latestState;
    const plan = latestPlan;
    if (!state || !plan) return null;

    let buildableTileCount = 0;
    for (let z = 0; z < state.size; z += 1) {
      for (let x = 0; x < state.size; x += 1) {
        const cell = state.terrain[z]?.[x];
        if (!cell) continue;
        if (cell.kind !== "meadow" && cell.kind !== "bank") continue;
        if ((state.heights.get(keyOf(x, z)) ?? 0) !== 0) continue;
        buildableTileCount += 1;
      }
    }
    const maxBuildingsForTerrain = Math.floor(
      buildableTileCount * BLUEPRINT_MAX_DENSITY
    );
    if (plan.buildings.length >= maxBuildingsForTerrain) return null;

    const pathKeys = new Set(plan.paths.map((path) => keyOf(path.x, path.z)));
    const buildingKeys = new Set(
      plan.buildings.map((building) => keyOf(building.x, building.z))
    );
    const gardenKeys = new Set(
      plan.gardens.map((garden) => keyOf(garden.x, garden.z))
    );

    const preferred: Array<{ x: number; z: number }> = [];
    const fallback: Array<{ x: number; z: number }> = [];

    for (let z = 0; z < state.size; z += 1) {
      for (let x = 0; x < state.size; x += 1) {
        const cell = state.terrain[z]?.[x];
        if (!cell) continue;
        if (cell.kind !== "meadow" && cell.kind !== "bank") continue;
        const key = keyOf(x, z);
        if ((state.heights.get(key) ?? 0) !== 0) continue;
        if (buildingKeys.has(key)) continue;

        let adjacent = false;
        for (const [dx, dz] of ORTHOGONAL_STEPS) {
          const neighborKey = keyOf(x + dx, z + dz);
          if (pathKeys.has(neighborKey) || buildingKeys.has(neighborKey)) {
            adjacent = true;
            break;
          }
        }
        if (!adjacent) continue;

        if (pathKeys.has(key) || gardenKeys.has(key)) {
          fallback.push({ x, z });
        } else {
          preferred.push({ x, z });
        }
      }
    }

    const pool = preferred.length > 0 ? preferred : fallback;
    if (pool.length === 0) return null;
    return pool[Math.floor(masterRand() * pool.length)] ?? null;
  };

  const tryStakeBlueprint = (): boolean => {
    if (activeBlueprint) return false;
    const site = findBlueprintSite();
    if (!site) return false;
    const state = latestState;
    const plan = latestPlan;
    const size = state?.size ?? worldSize;
    const elevation = state?.terrain[site.z]?.[site.x]?.elevation ?? 0;
    const worldPos = gridWorld(site.x, site.z, size, elevation);

    // Hire the nearest one or two reachable idle/wandering neighbours.
    const preferred = critters.filter(
      (critter) => critter.state === "wander" || critter.state === "idle"
    );
    const pool = preferred.length > 0 ? preferred : critters.slice();
    pool.sort(
      (a, b) =>
        Math.hypot(a.position.x - worldPos.x, a.position.z - worldPos.z) -
        Math.hypot(b.position.x - worldPos.x, b.position.z - worldPos.z)
    );
    const workers: Array<{ critter: Critter; path: Waypoint[] }> = [];
    if (state && plan) {
      for (const critter of pool) {
        if (workers.length >= 2) break;
        const from = critterGrid(critter);
        const path = findPath(state, plan, from.x, from.z, site.x, site.z);
        if (path.length === 0) continue;
        workers.push({ critter, path });
      }
    }
    if (workers.length === 0) return false;

    const visual = buildBlueprintVisual(worldPos);
    group.add(visual.group);

    const blueprint: ActiveBlueprint = {
      x: site.x,
      z: site.z,
      progress: 0,
      world: worldPos,
      group: visual.group,
      posts: visual.posts,
      beams: visual.beams,
    };
    activeBlueprint = blueprint;
    updateBlueprintVisual(blueprint);

    workers.forEach(({ critter, path }, index) => {
      critter.state = "build";
      critter.working = false;
      critter.buildSlot = index;
      critter.stateTimer = 0;
      critter.inspectPoint = null;
      critter.inspectCell = null;
      critter.waypoints = path;
      critter.roamTarget = { x: site.x, z: site.z };
      const final = path[path.length - 1]!;
      const finalWorld = waypointWorld(final.x, final.z);
      critter.targetPos.set(finalWorld.x, finalWorld.y, finalWorld.z);
      critter.chatCooldown = Math.max(critter.chatCooldown, 2);
      critter.load = "timber";
      critter.rig.setLoad("timber");
      critter.loadTimer = 12;
    });
    return true;
  };

  const sync = (world: VillageWorldState, plan: VillagePlan): void => {
    worldSize = world.size;
    latestState = world;
    latestPlan = plan;
    if (activeBlueprint) {
      const cell = world.terrain[activeBlueprint.z]?.[activeBlueprint.x];
      const height = world.heights.get(keyOf(activeBlueprint.x, activeBlueprint.z)) ?? 0;
      if (
        !cell ||
        (cell.kind !== "meadow" && cell.kind !== "bank") ||
        height !== 0
      ) {
        clearActiveBlueprint(BLUEPRINT_COOLDOWN);
      }
    }
    const nextRoamPoints = buildRoamPoints(world, plan);
    const hadRoamPoints = roamPoints.length > 0;
    roamPoints = nextRoamPoints;
    districtPlan = buildDistrictPlan(world, plan, roamPoints);

    if (roamPoints.length === 0) return;
    if (!hadRoamPoints) {
      placeCrittersOnRoamPoints();
      return;
    }

    // Keep every critter on walkable ground and re-route around edits.
    for (const critter of critters) {
      const grid = critterGrid(critter);
      if (!isWalkableCell(world, plan, grid.x, grid.z)) {
        const snapped = findNearestWalkablePoint(
          critter.position.x,
          critter.position.z
        );
        if (snapped) {
          critter.position.set(snapped.x, snapped.y, snapped.z);
          critter.root.position.copy(critter.position);
          critter.waypoints = [];
        }
      }

      if (critter.state === "wander") {
        assignWanderPath(critter, true);
      } else if (critter.state === "build" && activeBlueprint) {
        const from = critterGrid(critter);
        const path = findPath(
          world,
          plan,
          from.x,
          from.z,
          activeBlueprint.x,
          activeBlueprint.z
        );
        if (path.length > 0) {
          critter.waypoints = path;
          const final = path[path.length - 1]!;
          const finalWorld = waypointWorld(final.x, final.z);
          critter.targetPos.set(finalWorld.x, finalWorld.y, finalWorld.z);
        } else {
          releaseBuilder(critter);
        }
      } else if (critter.state === "inspect" && critter.inspectCell) {
        const from = critterGrid(critter);
        const path = findPath(
          world,
          plan,
          from.x,
          from.z,
          critter.inspectCell.x,
          critter.inspectCell.z
        );
        if (path.length > 0) {
          critter.waypoints = path;
          const final = path[path.length - 1]!;
          const finalWorld = waypointWorld(final.x, final.z);
          critter.targetPos.set(finalWorld.x, finalWorld.y, finalWorld.z);
        } else {
          critter.state = "wander";
          critter.inspectPoint = null;
          critter.inspectCell = null;
          assignWanderPath(critter);
        }
      }
    }
  };

  const notifyPlacement = (x: number, z: number): void => {
    const { wx, wz } = gridToWorldCoords(x, z, worldSize);
    const byDistance = critters
      .map((critter) => ({
        critter,
        dist: Math.hypot(critter.position.x - wx, critter.position.z - wz),
      }))
      .sort((a, b) => a.dist - b.dist);

    let inspectors = 0;
    for (const { critter, dist } of byDistance) {
      const celebrate = dist <= 7.5;
      if (celebrate) {
        critter.hop = 1;
        if (critter.state === "idle") critter.stateTimer = Math.max(critter.stateTimer, 0.35);
      }
      if (dist <= PLACEMENT_REACTION_RADIUS) {
        // Nearby critters joyfully hop and turn toward the new block.
        critter.hop = Math.max(critter.hop, 0.92);
        critter.placementTimer = Math.max(
          critter.placementTimer,
          PLACEMENT_REACTION_TIME
        );
        critter.placementX = wx;
        critter.placementZ = wz;
      }
      if (
        inspectors < 2 &&
        dist <= 16 &&
        (critter.state === "wander" || critter.state === "idle")
      ) {
        const state = latestState;
        const plan = latestPlan;
        if (state && plan) {
          // Route to the doorstep of the new building if it is reachable.
          const from = critterGrid(critter);
          const path = findPath(state, plan, from.x, from.z, x, z);
          if (path.length > 0) {
            critter.inspectCell = { x, z };
            critter.inspectPoint = new THREE.Vector3(wx, critter.position.y, wz);
            critter.waypoints = path;
            const final = path[path.length - 1]!;
            const finalWorld = waypointWorld(final.x, final.z);
            critter.targetPos.set(finalWorld.x, finalWorld.y, finalWorld.z);
            critter.state = "inspect";
            critter.inspectCount = 0;
            critter.stateTimer = 0;
            inspectors += 1;
          }
        }
      }
    }
  };

  const startChat = (a: Critter, b: Critter): void => {
    const duration = 1.3 + Math.min(a.rand(), b.rand()) * 1.1;
    a.state = "chat";
    b.state = "chat";
    a.stateTimer = duration;
    b.stateTimer = duration;
    a.chatDuration = duration;
    b.chatDuration = duration;
    a.chatCooldown = 5 + a.rand() * 4;
    b.chatCooldown = 5 + b.rand() * 4;
    a.targetPos.copy(b.position);
    b.targetPos.copy(a.position);
    a.yieldTimer = 0;
    b.yieldTimer = 0;
    a.loadTimer = Math.max(a.loadTimer, duration);
    b.loadTimer = Math.max(b.loadTimer, duration);
  };

  const moveAlongWaypoints = (
    critter: Critter,
    dt: number,
    speedMultiplier: number
  ): { moving: boolean; arrived: boolean; desiredHeading: number } => {
    let moving = false;
    let desiredHeading = critter.heading;
    while (critter.waypoints.length > 0) {
      const waypoint = critter.waypoints[0]!;
      if (critter.waypointRef !== waypoint) {
        critter.waypointRef = waypoint;
        critter.waypointNear = false;
      }
      const world = waypointWorld(waypoint.x, waypoint.z);
      const dx = world.x - critter.position.x;
      const dz = world.z - critter.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= ARRIVE_EPS) {
        critter.waypoints.shift();
        critter.waypointRef = null;
        critter.waypointNear = false;
        continue;
      }
      if (dist <= ARRIVE_HYSTERESIS) {
        critter.waypointNear = true;
      } else if (critter.waypointNear) {
        // Arrival hysteresis: if the critter already crossed into the
        // arrival zone and then got nudged back outside, advance cleanly
        // instead of turning around to re-enter the waypoint.
        critter.waypoints.shift();
        critter.waypointRef = null;
        critter.waypointNear = false;
        continue;
      }
      const wearSpeed = getSpeedMultiplierAt(
        critter.position.x,
        critter.position.z
      );
      const speed = critter.speed * speedMultiplier * wearSpeed;
      if (speed <= 0.0001) {
        return { moving: false, arrived: false, desiredHeading };
      }
      moving = true;
      desiredHeading = Math.atan2(dx, dz);
      const step = speed * dt;
      const travel = Math.min(step, dist);
      critter.position.x += (dx / dist) * travel;
      critter.position.z += (dz / dist) * travel;
      return { moving, arrived: false, desiredHeading };
    }
    return { moving, arrived: true, desiredHeading };
  };

  const update = (
    dt: number,
    elapsed: number,
    dusk: boolean | number
  ): void => {
    const clampedDt = Math.min(Math.max(dt, 0), 0.05);
    if (clampedDt <= 0) return;
    const swayTime = Number.isFinite(elapsed) ? elapsed : 0;
    lastDuskFactor =
      typeof dusk === "number" ? Math.min(Math.max(dusk, 0), 1) : dusk ? 1 : 0;
    lastDusk = typeof dusk === "boolean" ? dusk : lastDuskFactor > 0.45;
    const isDusk = lastDusk;

    // Calm autonomous building: stake at most one blueprint at a time.
    if (!activeBlueprint) {
      blueprintTimer = Math.max(0, blueprintTimer - clampedDt);
      if (blueprintTimer <= 0) {
        if (!tryStakeBlueprint()) {
          blueprintTimer = BLUEPRINT_RETRY_DELAY;
        }
      }
    }

    // Decay pair cooldowns so a yielded pair never deadlocks or orbits.
    for (const [key, remaining] of pairCooldowns) {
      const next = remaining - clampedDt;
      if (next <= 0) pairCooldowns.delete(key);
      else pairCooldowns.set(key, next);
    }

    const isWalkingCritter = (critter: Critter): boolean =>
      (critter.state === "wander" ||
        critter.state === "inspect" ||
        critter.state === "build") &&
      !critter.working;

    // Clean yield/step-aside: when two walking critters approach head-on,
    // the lower-ID critter steps briefly to its right while the higher-ID
    // critter passes unimpeded. The pair then gets a short cooldown.
    for (let i = 0; i < critters.length; i += 1) {
      const a = critters[i]!;
      if (
        !a.moving ||
        a.yieldTimer > 0 ||
        !isWalkingCritter(a)
      ) {
        continue;
      }
      for (let j = i + 1; j < critters.length; j += 1) {
        const b = critters[j]!;
        if (
          !b.moving ||
          b.yieldTimer > 0 ||
          !isWalkingCritter(b)
        ) {
          continue;
        }
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const distSq = dx * dx + dz * dz;
        if (distSq <= 0.000001 || distSq >= KEEP_RIGHT_DISTANCE_SQ) {
          continue;
        }
        const aFx = Math.sin(a.heading);
        const aFz = Math.cos(a.heading);
        const bFx = Math.sin(b.heading);
        const bFz = Math.cos(b.heading);
        const headingDot = aFx * bFx + aFz * bFz;
        if (headingDot >= 0) continue;
        // Both must actually be moving toward each other.
        const aTowardB = aFx * dx + aFz * dz;
        const bTowardA = -(bFx * dx + bFz * dz);
        if (aTowardB <= 0 || bTowardA <= 0) continue;
        const key = `${Math.min(a.id, b.id)}:${Math.max(a.id, b.id)}`;
        if ((pairCooldowns.get(key) ?? 0) > 0) continue;
        const yielder = a.id < b.id ? a : b;
        const duration =
          YIELD_DURATION_MIN +
          yielder.rand() * (YIELD_DURATION_MAX - YIELD_DURATION_MIN);
        yielder.yieldTimer = duration;
        // Character right vector for forward = (sin(heading), cos(heading)).
        yielder.yieldDir.x = -Math.cos(yielder.heading);
        yielder.yieldDir.z = Math.sin(yielder.heading);
        yielder.yieldSpeed = YIELD_STEP_DISTANCE / duration;
        pairCooldowns.set(key, PAIR_COOLDOWN);
      }
    }

    // Handle chats between wandering neighbours.
    for (let i = 0; i < critters.length; i += 1) {
      const a = critters[i]!;
      if (
        a.state !== "wander" ||
        a.chatCooldown > 0 ||
        a.yieldTimer > 0
      ) {
        continue;
      }
      for (let j = i + 1; j < critters.length; j += 1) {
        const b = critters[j]!;
        if (
          b.state !== "wander" ||
          b.chatCooldown > 0 ||
          b.yieldTimer > 0
        ) {
          continue;
        }
        const key = `${Math.min(a.id, b.id)}:${Math.max(a.id, b.id)}`;
        if (pairCooldowns.has(key)) continue;
        const dx = a.position.x - b.position.x;
        const dz = a.position.z - b.position.z;
        if (Math.hypot(dx, dz) < CHAT_DISTANCE) {
          startChat(a, b);
          break;
        }
      }
    }

    for (const critter of critters) {
      critter.chatCooldown = Math.max(0, critter.chatCooldown - clampedDt);
      critter.hop = Math.max(0, critter.hop - clampedDt * 2.2);
      critter.placementTimer = Math.max(0, critter.placementTimer - clampedDt);
      const yielding = critter.yieldTimer > 0;

      // Loads come and go over time; lanterns only appear at dusk.
      if (critter.state !== "build") {
        critter.loadTimer -= clampedDt;
        if (critter.loadTimer <= 0) {
          if (critter.load === "none") {
            const nextLoad = pickLoad(critter.rand, isDusk);
            critter.load = nextLoad === "lantern" && !isDusk ? "bread" : nextLoad;
            critter.rig.setLoad(critter.load);
            critter.loadTimer = 7 + critter.rand() * 10;
          } else {
            critter.load = "none";
            critter.rig.setLoad("none");
            critter.loadTimer = 5 + critter.rand() * 11;
          }
        } else if (isDusk && critter.load !== "lantern" && critter.load === "none" && critter.rand() < clampedDt * 0.25) {
          critter.load = "lantern";
          critter.rig.setLoad("lantern");
        } else if (!isDusk && critter.load === "lantern" && critter.rand() < clampedDt * 0.5) {
          critter.load = "none";
          critter.rig.setLoad("none");
        }
      }

      let moving = false;
      let moveSpeed = 0;
      let desiredHeading = critter.heading;
      let nodPitch = 0;
      let chatBob = 0;

      if (critter.state === "build") {
        const blueprint = activeBlueprint;
        if (!blueprint) {
          releaseBuilder(critter);
        } else {
          const site = blueprint.world;
          const offset = BUILD_OFFSETS[critter.buildSlot] ?? BUILD_OFFSETS[0]!;
          const targetX = site.x + offset[0] * TILE_SIZE;
          const targetZ = site.z + offset[1] * TILE_SIZE;
          const targetY = site.y;
          if (critter.waypoints.length > 0) {
            const speedMult = yielding ? 0 : 1.1;
            const move = moveAlongWaypoints(critter, clampedDt, speedMult);
            moving = move.moving;
            if (move.moving) {
              desiredHeading = move.desiredHeading;
              moveSpeed = critter.speed * speedMult;
            }
            critter.working = false;
          } else {
            const dx = targetX - critter.position.x;
            const dz = targetZ - critter.position.z;
            const dist = Math.hypot(dx, dz);
            if (dist <= ARRIVE_EPS * 1.5) {
              critter.working = true;
              const cdx = site.x - critter.position.x;
              const cdz = site.z - critter.position.z;
              if (Math.hypot(cdx, cdz) > 0.001) {
                desiredHeading = Math.atan2(cdx, cdz);
              }
              // 12fps work-bob while timbering the blueprint.
              const frame = Math.floor(elapsed * BLUEPRINT_WORK_FPS);
              critter.hop = frame % 2 === 0 ? 0.17 : 0.02;
              critter.walkPhase = (frame % 4) * 0.85;
              critter.position.y +=
                (targetY - critter.position.y) * Math.min(1, clampedDt * 5);
            } else if (yielding) {
              critter.working = false;
              desiredHeading = Math.atan2(dx, dz);
            } else {
              critter.working = false;
              moving = true;
              const wearSpeed = getSpeedMultiplierAt(
                critter.position.x,
                critter.position.z
              );
              const walkSpeed = critter.speed * 1.1 * wearSpeed;
              moveSpeed = walkSpeed;
              desiredHeading = Math.atan2(dx, dz);
              const step = walkSpeed * clampedDt;
              critter.position.x += (dx / dist) * Math.min(step, dist);
              critter.position.z += (dz / dist) * Math.min(step, dist);
              critter.position.y +=
                (targetY - critter.position.y) * Math.min(1, clampedDt * 5);
            }
          }
        }
      } else if (critter.state === "idle") {
        critter.stateTimer -= clampedDt;
        if (critter.stateTimer <= 0) {
          critter.state = "wander";
          assignWanderPath(critter);
        }
      } else if (critter.state === "inspect") {
        const point = critter.inspectPoint;
        if (!point) {
          critter.state = "wander";
          critter.inspectCell = null;
          assignWanderPath(critter);
        } else if (critter.waypoints.length > 0) {
          const speedMult = yielding ? 0 : 1.15;
          const move = moveAlongWaypoints(critter, clampedDt, speedMult);
          moving = move.moving;
          if (move.moving) {
            desiredHeading = move.desiredHeading;
            moveSpeed = critter.speed * speedMult;
          }
          if (move.arrived) {
            critter.inspectCount = 1;
            critter.stateTimer = 1.4 + critter.rand() * 1.2;
            critter.hop = Math.max(critter.hop, 0.6);
          }
        } else if (critter.inspectCount === 0) {
          critter.inspectCount = 1;
          critter.stateTimer = 1.4 + critter.rand() * 1.2;
          critter.hop = Math.max(critter.hop, 0.6);
        } else {
          critter.stateTimer -= clampedDt;
          const dx = point.x - critter.position.x;
          const dz = point.z - critter.position.z;
          if (Math.hypot(dx, dz) > 0.001) desiredHeading = Math.atan2(dx, dz);
          if (critter.stateTimer <= 0) {
            critter.state = "wander";
            critter.stateTimer = 0;
            critter.inspectPoint = null;
            critter.inspectCell = null;
            assignWanderPath(critter);
          }
        }
      } else if (critter.state === "chat") {
        critter.stateTimer -= clampedDt;
        // Face chat partner smoothly; gentle head-bob/nod before resuming.
        const dx = critter.targetPos.x - critter.position.x;
        const dz = critter.targetPos.z - critter.position.z;
        if (Math.hypot(dx, dz) > 0.001) desiredHeading = Math.atan2(dx, dz);
        const duration = Math.max(0.001, critter.chatDuration);
        const progress = Math.min(
          1,
          Math.max(0, 1 - critter.stateTimer / duration)
        );
        const envelope = Math.sin(progress * Math.PI);
        nodPitch =
          Math.sin(progress * Math.PI * 6 + critter.walkPhase) *
          0.06 *
          envelope;
        chatBob = Math.abs(Math.sin(progress * Math.PI * 3)) * 0.012 * envelope;
        if (critter.stateTimer <= 0) {
          critter.state = "wander";
          assignWanderPath(critter);
        }
      } else if (
        (critter.simAgentId && boundWorldSimAgentsById.has(critter.simAgentId)) ||
        boundWorldSimAgents[critter.id]
      ) {
        // 1:1 visual binding to @blocks/core WorldSimAgent.
        // Map the sim grid directly onto the full island and route via BFS
        // waypoints so critters never walk across water.
        const simAgent =
          (critter.simAgentId
            ? boundWorldSimAgentsById.get(critter.simAgentId)
            : undefined) ?? boundWorldSimAgents[critter.id]!;
        const worldSpan = Math.max(1, worldSize * TILE_SIZE);
        const halfSpan = worldSpan * 0.5;
        // Prefer the agent's intent target so critters visibly walk toward
        // where the sim is heading; fall back to its current position when
        // the target is missing or out of bounds.
        const intentTargetValid =
          Number.isFinite(simAgent.targetX) &&
          Number.isFinite(simAgent.targetY) &&
          simAgent.targetX >= 0 &&
          simAgent.targetY >= 0 &&
          simAgent.targetX <= Math.max(0, boundWorldSimWidth - 1) &&
          simAgent.targetY <= Math.max(0, boundWorldSimHeight - 1);
        const simX = intentTargetValid ? simAgent.targetX : simAgent.x;
        const simY = intentTargetValid ? simAgent.targetY : simAgent.y;
        const targetX =
          ((simX + 0.5) / Math.max(1, boundWorldSimWidth)) * worldSpan -
          halfSpan;
        const targetZ =
          ((simY + 0.5) / Math.max(1, boundWorldSimHeight)) * worldSpan -
          halfSpan;
        if (latestState && latestPlan) {
          const offset = ((worldSize - 1) * TILE_SIZE) / 2;
          let goalX = Math.max(
            0,
            Math.min(worldSize - 1, Math.round((targetX + offset) / TILE_SIZE))
          );
          let goalZ = Math.max(
            0,
            Math.min(worldSize - 1, Math.round((targetZ + offset) / TILE_SIZE))
          );
          if (!isWalkableCell(latestState, latestPlan, goalX, goalZ) && roamPoints.length > 0) {
            let bestPoint = roamPoints[0]!;
            let bestDist = Number.POSITIVE_INFINITY;
            for (const pt of roamPoints) {
              const d = Math.hypot(pt.x - goalX, pt.z - goalZ);
              if (d < bestDist) {
                bestDist = d;
                bestPoint = pt;
              }
            }
            goalX = bestPoint.x;
            goalZ = bestPoint.z;
          }
          const currentGoal = critter.roamTarget;
          if (
            !currentGoal ||
            currentGoal.x !== goalX ||
            currentGoal.z !== goalZ
          ) {
            const start = critterGrid(critter);
            const path = findPath(
              latestState,
              latestPlan,
              start.x,
              start.z,
              goalX,
              goalZ
            );
            critter.roamTarget = { x: goalX, z: goalZ };
            if (path.length > 1) {
              critter.waypoints = path.slice(1);
            } else if (
              critter.waypoints.length === 0 &&
              (start.x !== goalX || start.z !== goalZ)
            ) {
              // Goal is across unbridged water: pick a local wander path on
              // this bank while preserving roamTarget so we don't thrash.
              assignWanderPath(critter);
              critter.roamTarget = { x: goalX, z: goalZ };
            }
          } else if (critter.waypoints.length === 0) {
            // Arrived at the intent target: pose and linger by intent.
            switch (simAgent.intent) {
              case "rest":
                // Settled with a slow breathing dip.
                nodPitch = Math.sin(elapsed * 1.4 + critter.id) * 0.03;
                break;
              case "harvest":
                // Gentle foraging/harvesting bob while gathering on the tile.
                nodPitch = Math.sin(elapsed * 5 + critter.id) * 0.08;
                break;
              case "socialize":
                // Friendly greeting nod while lingering near neighbours.
                nodPitch = Math.sin(elapsed * 3 + critter.id) * 0.05;
                break;
              case "claim":
                // Slowly survey the claimed ground.
                nodPitch = Math.sin(elapsed * 2.2 + critter.id * 0.5) * 0.06;
                break;
              case "return_home":
                // Drop-off done: head back out toward the village.
                assignWanderPath(critter);
                critter.roamTarget = { x: goalX, z: goalZ };
                break;
              case "explore":
              default:
                // Keep bustling nearby the explored area.
                assignWanderPath(critter);
                critter.roamTarget = { x: goalX, z: goalZ };
                break;
            }
          }
          const restingAtTarget =
            simAgent.intent === "rest" && critter.waypoints.length === 0;
          const speedMult =
            yielding || restingAtTarget
              ? 0
              : INTENT_SPEED_MULTIPLIERS[simAgent.intent] ?? 1.35;
          const move = moveAlongWaypoints(critter, clampedDt, speedMult);
          moving = move.moving;
          if (move.moving) {
            desiredHeading = move.desiredHeading;
            moveSpeed = critter.speed * speedMult;
            if (simAgent.intent === "return_home") {
              // Slight urgent forward lean while hurrying home with a load.
              nodPitch = 0.05;
            }
          }
        } else {
          moving = false;
        }
      } else {
        // Wander along BFS waypoints, never crossing unbridged water.
        const speedMult = yielding ? 0 : 1;
        const move = moveAlongWaypoints(critter, clampedDt, speedMult);
        moving = move.moving;
        if (move.moving) {
          desiredHeading = move.desiredHeading;
          moveSpeed = critter.speed * speedMult;
        }
        if (move.arrived) {
          if (critter.idleTimer > 0) {
            critter.idleTimer -= clampedDt;
          } else {
            const grid = critterGrid(critter);
            const preferredDistrict =
              critter.speciesGroup?.district ?? critter.profile.district;
            const inPreferredDistrict =
              districtPlan.cellDistrict.get(keyOf(grid.x, grid.z)) ===
              preferredDistrict;
            const peersNear = critters.some(
              (other) =>
                other.id !== critter.id &&
                other.profile.species === critter.profile.species &&
                Math.hypot(
                  other.position.x - critter.position.x,
                  other.position.z - critter.position.z
                ) < 2.4
            );
            const idleChance =
              0.3 + (inPreferredDistrict ? 0.18 : 0) + (peersNear ? 0.18 : 0);
            if (critter.rand() < idleChance) {
              critter.state = "idle";
              critter.stateTimer = 0.8 + critter.rand() * 2.4;
              critter.idleTimer = 0;
              critter.waypoints = [];
            } else {
              assignWanderPath(critter);
            }
          }
        }
      }

      // Footsteps wear grass into desire paths, which in turn let walkers
      // travel a little faster along well-trodden lanes.
      if (moving) {
        recordFootTraffic(
          critter.position.x,
          critter.position.z,
          clampedDt * FOOT_TRAFFIC_PER_SECOND
        );
      }

      // Yield step-aside: slide slightly right while pausing forward travel.
      if (yielding) {
        const yieldDt = Math.min(clampedDt, critter.yieldTimer);
        critter.yieldTimer = Math.max(0, critter.yieldTimer - clampedDt);
        critter.position.x +=
          critter.yieldDir.x * critter.yieldSpeed * yieldDt;
        critter.position.z +=
          critter.yieldDir.z * critter.yieldSpeed * yieldDt;
      }

      // Joyful placement reaction: turn gently toward the newly placed tile.
      if (critter.placementTimer > 0) {
        const pdx = critter.placementX - critter.position.x;
        const pdz = critter.placementZ - critter.position.z;
        if (pdx * pdx + pdz * pdz > 0.000001) {
          desiredHeading = Math.atan2(pdx, pdz);
        }
      }

      // Yaw rotation: movement-driven facing is ignored below the velocity
      // dead-zone (prevents jitter/spinning in place at low speed). Intentional
      // stationary facing (chat, inspecting, placement, building) is allowed
      // but always clamped to a smooth angular rate.
      const stationaryFacing =
        critter.state === "chat" ||
        critter.placementTimer > 0 ||
        (critter.state === "inspect" && critter.inspectCount > 0) ||
        (critter.state === "build" && critter.working);
      const canRotate =
        (moveSpeed >= YAW_DEADZONE && !yielding) || stationaryFacing;
      if (canRotate) {
        let diff = desiredHeading - critter.heading;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        const blend = diff * Math.min(1, clampedDt * 8);
        const maxTurn = MAX_TURN_RATE * clampedDt;
        critter.heading += Math.max(-maxTurn, Math.min(maxTurn, blend));
      }

      // Follow the sculpted terrain surface (and bridge decks) directly at
      // the critter's exact world (x, z) so feet stay glued on hills.
      critter.position.y = groundHeightAtWorld(
        critter.position.x,
        critter.position.z
      );

      if (moving || yielding) {
        critter.walkPhase += clampedDt * (5.2 + critter.speed * 2);
      }

      critter.moving = moving;
      critter.root.position.copy(critter.position);
      if (chatBob > 0) critter.root.position.y += chatBob;
      // Rigs likely face +Z; our heading is atan2(dx, dz).
      critter.root.rotation.y = critter.heading;
      critter.root.rotation.x = nodPitch;
      critter.rig.setPose(
        critter.walkPhase,
        critter.hop,
        moving || yielding,
        isDusk,
        clampedDt,
        critter.state === "chat",
        yielding ? critter.yieldSpeed : moveSpeed
      );

      // Spring-driven cloak/scarf/ear secondary lean reacts to live travel
      // speed and the coastal breeze. State mutates in place (zero alloc).
      let liveSpeed = 0;
      if (yielding) {
        liveSpeed = critter.yieldSpeed;
      } else if (moving) {
        liveSpeed = moveSpeed;
      }
      const breeze =
        Math.sin(swayTime * 1.7 + critter.swayPhase) * 0.55 +
        Math.sin(swayTime * 0.63 + critter.swayPhase * 1.7) * 0.25;
      const swayTarget =
        Math.min(liveSpeed, 2) * 0.32 +
        breeze * critter.windResponsiveness * 0.22;
      stepDampedSpring(
        critter.secondarySway,
        swayTarget,
        critter.swayStiffness,
        critter.swayDamping,
        clampedDt
      );
      const sway = critter.secondarySway.value;
      const flutter =
        Math.sin(swayTime * 2.35 + critter.swayPhase * 0.7) *
        (0.25 + Math.min(liveSpeed, 2) * 0.2);

      if (critter.swayBody) {
        critter.swayBody.rotation.x += sway * 0.065 + flutter * 0.012;
        critter.swayBody.rotation.z += flutter * 0.03;
      }
      if (critter.swayHead === null && critter.swayHeadSearchTimer <= 0) {
        critter.swayHead = findFirstNamedChild(critter.root, SWAY_HEAD_NAMES);
        if (critter.swayHead === null) critter.swayHeadSearchTimer = 1;
      }
      if (critter.swayHead === null && critter.swayHeadSearchTimer > 0) {
        critter.swayHeadSearchTimer = Math.max(
          0,
          critter.swayHeadSearchTimer - clampedDt
        );
      }
      if (critter.swayHead) {
        critter.swayHead.rotation.x += sway * 0.03 + flutter * 0.01;
        critter.swayHead.rotation.z += flutter * 0.045;
      }
    }

    // Advance the sepia blueprint while neighbouring critters timber it.
    if (activeBlueprint) {
      const blueprint = activeBlueprint;
      let workingCount = 0;
      for (const critter of critters) {
        if (critter.state === "build" && critter.working) workingCount += 1;
      }
      if (workingCount > 0) {
        blueprint.progress = Math.min(
          1,
          blueprint.progress + clampedDt / BLUEPRINT_WORK_SECONDS
        );
      }
      updateBlueprintVisual(blueprint);
      if (blueprint.progress >= 1) {
        const bx = blueprint.x;
        const bz = blueprint.z;
        clearActiveBlueprint(BLUEPRINT_COOLDOWN);
        options.onCommitBlueprint?.(bx, bz);
      }
    }
  };

  const cancelActiveBlueprint = (): boolean => {
    if (!activeBlueprint) return false;
    clearActiveBlueprint(BLUEPRINT_COOLDOWN);
    return true;
  };

  const cancelBlueprintAt = (x: number, z: number): boolean => {
    if (!activeBlueprint) return false;
    if (activeBlueprint.x !== x || activeBlueprint.z !== z) return false;
    clearActiveBlueprint(BLUEPRINT_COOLDOWN);
    return true;
  };

  const dispose = (): void => {
    if (activeBlueprint) {
      group.remove(activeBlueprint.group);
      disposeObject(activeBlueprint.group);
      activeBlueprint = null;
    }
    for (const critter of critters) {
      critter.rig.dispose();
      group.remove(critter.root);
    }
    critters.length = 0;
    pairCooldowns.clear();
    group.clear();
  };

  const syncWorldSimAgents = (sim: WorldSimState): void => {
    boundWorldSimAgents = sim.agents;
    boundWorldSimAgentsById.clear();
    for (let i = 0; i < sim.agents.length; i += 1) {
      const agent = sim.agents[i]!;
      boundWorldSimAgentsById.set(agent.id, agent);
    }
    boundWorldSimWidth = sim.width;
    boundWorldSimHeight = sim.height;

    // Newborn immigrants visibly join the island, matching their species rig,
    // bounded only by available non-water land on the map.
    let landTiles = 0;
    for (let i = 0; i < sim.tiles.length; i += 1) {
      if (sim.tiles[i]!.resource !== "water") landTiles += 1;
    }
    const visibleCount = Math.min(sim.agents.length, Math.max(8, landTiles));

    const critterByAgentId = new Map<string, Critter>();
    const freeCritters: Critter[] = [];
    for (let i = 0; i < critters.length; i += 1) {
      const critter = critters[i]!;
      if (critter.simAgentId && boundWorldSimAgentsById.has(critter.simAgentId)) {
        critterByAgentId.set(critter.simAgentId, critter);
      } else {
        critter.simAgentId = null;
        critter.root.visible = false;
        freeCritters.push(critter);
      }
    }

    for (let i = 0; i < visibleCount; i += 1) {
      const agent = sim.agents[i]!;
      let critter = critterByAgentId.get(agent.id);
      if (!critter) {
        const reusableIdx = freeCritters.findIndex(
          (candidate) => candidate.species === agent.species
        );
        if (reusableIdx >= 0) {
          critter = freeCritters.splice(reusableIdx, 1)[0]!;
        } else {
          critter = makeCritter(critters.length, agent.species);
          if (roamPoints.length > 0) {
            const point = roamPoints[critter.id % roamPoints.length]!;
            const world = waypointWorld(point.x, point.z);
            critter.position.set(world.x, world.y, world.z);
            critter.root.position.copy(critter.position);
            critter.state = "wander";
            assignWanderPath(critter);
          }
          critters.push(critter);
        }
        critter.simAgentId = agent.id;
        critterByAgentId.set(agent.id, critter);
      }
      critter.root.visible = true;
      const mappedLoad: CritterLoad =
        agent.carriedResource === "timber" || agent.carriedResource === "stone"
          ? "timber"
          : agent.carriedResource === "meadow" ||
              agent.carriedResource === "water"
            ? "bread"
            : "none";
      if (critter.load !== mappedLoad) {
        critter.load = mappedLoad;
        critter.rig.setLoad(mappedLoad);
      }
    }

    // Remove and dispose any unbound critters that weren't reused for the
    // current agent roster so dead/replaced species don't linger in memory.
    if (freeCritters.length > 0) {
      const toRemove = new Set(freeCritters);
      for (let i = critters.length - 1; i >= 0; i -= 1) {
        const unused = critters[i]!;
        if (!toRemove.has(unused)) continue;
        unused.rig.dispose();
        group.remove(unused.root);
        critters.splice(i, 1);
      }
    }
  };

  return {
    group,
    sync,
    syncWorldSimAgents,
    notifyPlacement,
    update,
    cancelBlueprintAt,
    cancelActiveBlueprint,
    setPersonalityPreset,
    getPersonalitySummary,
    getVillagerProfiles,
    dispose,
  };
}

export const createVillageLifeLayer = createVillageLife;
